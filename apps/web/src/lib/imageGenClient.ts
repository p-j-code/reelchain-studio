// apps/web/src/lib/imageGenClient.ts
//
// Provider-agnostic seam for in-app image generation.
//   v1 (phase 7): CopyPasteImageGenClient — throw-only placeholder.
//   v2 (phase 8): GeminiImageGenClient — real image+text → image call.
//
// Phase 8 preflight finding (see internal investigation notes for the
// full evidence):
//   • The Gemini endpoint + `gemini-2.0-flash-exp` model + the
//     `generationConfig.responseModalities` field all parse and route
//     correctly (verified live: a keyless request reaches key
//     validation, returning 400 API_KEY_INVALID rather than a 404
//     model-not-found or a 400 unknown-field error).
//   • GA `gemini-2.0-flash` does NOT emit images — image generation is
//     only available on the experimental / image-generation preview
//     models, so the default model here is `gemini-2.0-flash-exp`.
//   • We send `responseModalities: ["TEXT", "IMAGE"]` (not image-only):
//     the image-generation models reject an IMAGE-only modality list,
//     and TEXT+IMAGE is accepted by every variant. The image part is
//     extracted out of the response; any text part is ignored.
//
// Layering: `callGeminiImageApi` is PURE (fetch-only, fully injectable)
// so it is unit-testable in Node without a browser. The IndexedDB read
// (getBlob), key read (getProviderKey), and IndexedDB write (putBlob)
// live only inside GeminiImageGenClient.generateFromSeed — the browser
// APIs (FileReader, atob, Blob) are never touched at module load, so
// importing this module (and instantiating the client) is safe in Node.

import { getProviderKey } from "./ai.ts";
import { getBlob, putBlob } from "./blobStore.ts";

// ─────────────────────────────────────────────────────────────────
// Result + interface
// ─────────────────────────────────────────────────────────────────

export interface ImageGenResult {
  /** IndexedDB key where the generated image blob was stored (== targetImageRef). */
  imageRef: string;
  /** MIME type of the stored blob, e.g. "image/png". */
  mimeType: string;
  /** Byte size of the stored blob. */
  sizeBytes: number;
}

export interface ImageGenClient {
  /**
   * Generate a new image from a seed image + prompt and store the
   * result at `targetImageRef`.
   *
   * `targetImageRef` is supplied by the caller (the pane's own slot key)
   * so the generated blob stays inside the piece's key-space and is
   * swept up by `deleteAllForPiece` when the piece is deleted.
   */
  generateFromSeed(params: {
    seedImageRef: string;
    prompt: string;
    targetImageRef: string;
  }): Promise<ImageGenResult>;
}

// ─────────────────────────────────────────────────────────────────
// Typed errors — distinct `.type` per class drives the UI's
// friendlyMessage() switch (see PaneAssetUpload.tsx).
// ─────────────────────────────────────────────────────────────────

export class ImageGenUnsupportedError extends Error {
  readonly type = "unsupported";
  constructor(message: string) {
    super(message);
    this.name = "ImageGenUnsupportedError";
  }
}
export class ImageGenRateLimitError extends Error {
  readonly type = "rate_limit";
  constructor(message: string) {
    super(message);
    this.name = "ImageGenRateLimitError";
  }
}
export class ImageGenContentBlockError extends Error {
  readonly type = "content_block";
  constructor(message: string) {
    super(message);
    this.name = "ImageGenContentBlockError";
  }
}
export class ImageGenNetworkError extends Error {
  readonly type = "network";
  constructor(message: string) {
    super(message);
    this.name = "ImageGenNetworkError";
  }
}

// ─────────────────────────────────────────────────────────────────
// Pure Gemini fetch call (no IndexedDB, no getSecret, no DOM but fetch)
// ─────────────────────────────────────────────────────────────────

/**
 * Active Gemini model for image generation.
 *
 * IMPORTANT — model capability constraint:
 *   GA `gemini-2.0-flash` does NOT emit images. Image generation is only
 *   supported on experimental / image-generation preview endpoints.
 *   If this model is retired, update this constant to the successor
 *   experimental model. Do NOT switch to the GA stable model without
 *   first verifying image-generation support in the Gemini API docs.
 *
 * See: https://ai.google.dev/gemini-api/docs/imagen (verify before update)
 * Fallback candidate: see FALLBACK_IMAGE_MODEL below.
 */
export const DEFAULT_IMAGE_MODEL = "gemini-2.0-flash-exp";

/**
 * Fallback candidate if DEFAULT_IMAGE_MODEL is retired.
 *
 * WARNING — verify image-generation support before promoting this to
 * DEFAULT_IMAGE_MODEL. At the time this constant was introduced, the
 * GA `gemini-2.0-flash` endpoint did NOT support image generation.
 * Confirm support in the Gemini API changelog before using this value.
 */
export const FALLBACK_IMAGE_MODEL = "gemini-2.0-flash";

/**
 * Gemini finishReasons that indicate the response was blocked for
 * policy reasons (not a network or model error). Extend here as
 * the API adds new refusal codes; do NOT use a catch-all.
 */
const BLOCKING_FINISH_REASONS = new Set([
  "SAFETY",
  "PROHIBITED_CONTENT",
  "RECITATION",
  "IMAGE_SAFETY",
  "BLOCKLIST",
]);

/**
 * POST a seed image + prompt to Gemini's generateContent endpoint and
 * return the generated image as base64.
 *
 * Pure: every dependency (the API key, the seed bytes, fetch itself) is
 * passed in. This is what makes the smoke test runnable without a
 * browser or a network.
 */
export async function callGeminiImageApi(params: {
  apiKey: string;
  seedBase64: string; // base64 of the seed image, NO data: URL prefix
  seedMimeType: string; // e.g. "image/jpeg"
  prompt: string;
  modelId?: string; // defaults to gemini-2.0-flash-exp
  fetchFn?: typeof fetch; // injectable for tests
}): Promise<{ imageBase64: string; mimeType: string }> {
  const {
    apiKey,
    seedBase64,
    seedMimeType,
    prompt,
    modelId = DEFAULT_IMAGE_MODEL,
    fetchFn = fetch,
  } = params;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`;

  const body = {
    contents: [
      {
        parts: [
          { inlineData: { mimeType: seedMimeType, data: seedBase64 } },
          { text: prompt },
        ],
      },
    ],
    // TEXT+IMAGE, not IMAGE-only — see the module header note.
    generationConfig: {
      responseModalities: ["TEXT", "IMAGE"],
    },
  };

  let res: Response;
  try {
    res = await fetchFn(url, {
      method: "POST",
      // Mirrors authHeaders('gemini', key) in ai.ts — key as a header,
      // not a query param, so it doesn't leak into request logs.
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    // fetch rejects only on network-layer failures (DNS, CORS, offline).
    throw new ImageGenNetworkError(
      `Gemini request failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (!res.ok) {
    if (res.status === 429) {
      throw new ImageGenRateLimitError(
        "Gemini rate limit hit. Wait a moment and try again.",
      );
    }

    // Parse body for 400 and 404 — used for content-block detection
    // (400 only) and model-not-found detection (400 + 404).
    const errBody =
      res.status === 400 || res.status === 404 ? await safeJson(res) : null;

    if (res.status === 400 && looksLikeContentBlock(errBody)) {
      throw new ImageGenContentBlockError(
        "Gemini content policy block. Try a different prompt.",
      );
    }

    // Detect model-not-found: either a 404 or a 400 whose body message
    // indicates the model ID is unknown / unsupported.
    const errMsg: string = errBody?.error?.message ?? "";
    const isModelNotFound =
      res.status === 404 ||
      (res.status === 400 &&
        /not found|unsupported model|not supported/i.test(errMsg));

    if (isModelNotFound && modelId !== FALLBACK_IMAGE_MODEL) {
      // Retry once with the fallback model. This is a best-effort
      // forward-compatibility mechanism: if the fallback also lacks image
      // support, the retry will surface the same no-image / unsupported error,
      // which is still better than a misleading model-not-found failure.
      return callGeminiImageApi({ ...params, modelId: FALLBACK_IMAGE_MODEL });
    }

    throw new ImageGenNetworkError(`Gemini request failed: ${res.status}`);
  }

  const json = await safeJson(res);

  // A 200 can still be a safety refusal (finishReason SAFETY / a
  // promptFeedback.blockReason) with no image part.
  if (looksLikeContentBlock(json)) {
    throw new ImageGenContentBlockError(
      "Gemini content policy block. Try a different prompt.",
    );
  }

  const image = extractImagePart(json);
  if (!image) {
    throw new ImageGenUnsupportedError(
      "Gemini returned no image. The model may not support image generation.",
    );
  }
  return image;
}

/** Read a Response body as JSON, swallowing parse errors → null. */
async function safeJson(res: { json?: () => Promise<unknown> }): Promise<any> {
  try {
    return res.json ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * Find the first image part in a generateContent response. Tolerates
 * both camelCase (REST/v1beta) and snake_case (some proto serializers)
 * field spellings.
 */
function extractImagePart(
  json: any,
): { imageBase64: string; mimeType: string } | null {
  const parts: any[] = json?.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    const inline = part?.inlineData ?? part?.inline_data;
    const mimeType: string | undefined = inline?.mimeType ?? inline?.mime_type;
    const data: string | undefined = inline?.data;
    if (mimeType && data && mimeType.startsWith("image/")) {
      return { imageBase64: data, mimeType };
    }
  }
  return null;
}

/** True if the response shape indicates a content / safety block. */
function looksLikeContentBlock(json: any): boolean {
  if (!json) return false;
  const blockReason = json?.promptFeedback?.blockReason;
  const finishReason = json?.candidates?.[0]?.finishReason;
  const errMsg: string = json?.error?.message ?? "";
  return (
    !!blockReason ||
    BLOCKING_FINISH_REASONS.has(finishReason) ||
    /safety|blocked|block_reason|content policy/i.test(errMsg)
  );
}

// ─────────────────────────────────────────────────────────────────
// Concrete adapters
// ─────────────────────────────────────────────────────────────────

/** v1 placeholder — the copy-paste flow does NOT call this. */
export class CopyPasteImageGenClient implements ImageGenClient {
  // targetImageRef is accepted (interface compliance) and ignored.
  async generateFromSeed(_params: {
    seedImageRef: string;
    prompt: string;
    targetImageRef: string;
  }): Promise<ImageGenResult> {
    throw new Error(
      "CopyPasteImageGenClient: in-app generation not available in v1. " +
        'Use the "Generate next from this" copy-paste flow.',
    );
  }
}

/** v2 — real in-app image-to-image via the Gemini API. */
export class GeminiImageGenClient implements ImageGenClient {
  async generateFromSeed(params: {
    seedImageRef: string;
    prompt: string;
    targetImageRef: string;
  }): Promise<ImageGenResult> {
    const apiKey = getProviderKey("gemini");
    if (!apiKey) {
      throw new ImageGenUnsupportedError(
        "No Gemini API key configured. Add your AI Studio key in Settings.",
      );
    }

    const seedBlob = await getBlob(params.seedImageRef);
    if (!seedBlob) {
      throw new ImageGenUnsupportedError("Seed image not found in local storage.");
    }

    const seedBase64 = await blobToBase64(seedBlob);
    const { imageBase64, mimeType } = await callGeminiImageApi({
      apiKey,
      seedBase64,
      seedMimeType: seedBlob.type || "image/jpeg",
      prompt: params.prompt,
    });

    const resultBlob = base64ToBlob(imageBase64, mimeType);
    await putBlob(params.targetImageRef, resultBlob);

    return {
      imageRef: params.targetImageRef,
      mimeType,
      sizeBytes: resultBlob.size,
    };
  }
}

// ─────────────────────────────────────────────────────────────────
// Base64 helpers (browser-only; called only inside generateFromSeed)
// ─────────────────────────────────────────────────────────────────

/**
 * Blob → base64 (no data: URL prefix) via FileReader.readAsDataURL.
 *
 * We deliberately do NOT use `btoa(String.fromCharCode(...new
 * Uint8Array(buf)))` — spreading a multi-MB byte array into
 * String.fromCharCode overflows the call stack on real images.
 * FileReader streams the encode natively with no size ceiling.
 */
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result !== "string") {
        reject(new Error("FileReader produced no data URL"));
        return;
      }
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () =>
      reject(reader.error ?? new Error("FileReader failed to read seed image"));
    reader.readAsDataURL(blob);
  });
}

/** base64 (no prefix) → Blob of the given MIME type. */
function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

// Phase 8: replace CopyPasteImageGenClient with the real adapter.
export const defaultImageGenClient: ImageGenClient = new GeminiImageGenClient();
