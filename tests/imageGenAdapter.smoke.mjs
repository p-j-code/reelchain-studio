// tests/imageGenAdapter.smoke.mjs
//
// Phase 8 — Gemini image-to-image adapter smoke test.
// Tests the PURE callGeminiImageApi (fetch-only, fully injectable) and
// the typed error classes. The IndexedDB-bound path
// (GeminiImageGenClient.generateFromSeed) is exercised by manual UI
// testing only — see the phase report for that limitation.
//
// Run: tsx tests/imageGenAdapter.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let passes = 0;
let failures = 0;

function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? " (" + hint + ")" : ""}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
async function assertThrowsAsync(name, fn, ErrClass) {
  try {
    await fn();
    fail(`${name}: expected to throw ${ErrClass.name}, but resolved`);
  } catch (err) {
    if (err instanceof ErrClass) pass(name);
    else
      fail(
        `${name}: expected ${ErrClass.name}, got ${err?.constructor?.name}: ${err?.message}`,
      );
  }
}

// ── Load module via tsx ─────────────────────────────────────────────

const {
  callGeminiImageApi,
  GeminiImageGenClient,
  ImageGenRateLimitError,
  ImageGenContentBlockError,
  ImageGenUnsupportedError,
  ImageGenNetworkError,
} = await import(join(repoRoot, "apps/web/src/lib/imageGenClient.ts"));

// ── Mock helpers ────────────────────────────────────────────────────

function imageResponse(mimeType = "image/jpeg", data = "QUJD") {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ inlineData: { mimeType, data } }] } }],
    }),
  };
}

const BASE_ARGS = {
  apiKey: "AIza-test-key",
  seedBase64: "c2VlZA==",
  seedMimeType: "image/png",
  prompt: "make it golden hour",
};

// ── TC1: success path ───────────────────────────────────────────────

{
  const fetchFn = async () => imageResponse("image/jpeg", "SGVsbG8=");
  const out = await callGeminiImageApi({ ...BASE_ARGS, fetchFn });
  assertEq("TC1 success: imageBase64", out.imageBase64, "SGVsbG8=");
  assertEq("TC1 success: mimeType", out.mimeType, "image/jpeg");
}

// ── TC2: rate limit (429) → ImageGenRateLimitError ──────────────────

await assertThrowsAsync(
  "TC2 rate limit (429) throws ImageGenRateLimitError",
  () => callGeminiImageApi({ ...BASE_ARGS, fetchFn: async () => ({ ok: false, status: 429 }) }),
  ImageGenRateLimitError,
);

// ── TC3: content block (400 + SAFETY) → ImageGenContentBlockError ───

await assertThrowsAsync(
  "TC3 content block (400 + SAFETY) throws ImageGenContentBlockError",
  () =>
    callGeminiImageApi({
      ...BASE_ARGS,
      fetchFn: async () => ({
        ok: false,
        status: 400,
        json: async () => ({ error: { message: "SAFETY" } }),
      }),
    }),
  ImageGenContentBlockError,
);

// ── TC4: network error (fetch rejects) → ImageGenNetworkError ───────

await assertThrowsAsync(
  "TC4 network error throws ImageGenNetworkError",
  () =>
    callGeminiImageApi({
      ...BASE_ARGS,
      fetchFn: async () => {
        throw new TypeError("Failed to fetch");
      },
    }),
  ImageGenNetworkError,
);

// ── TC5: no image in response → ImageGenUnsupportedError ────────────

await assertThrowsAsync(
  "TC5 no image part throws ImageGenUnsupportedError",
  () =>
    callGeminiImageApi({
      ...BASE_ARGS,
      fetchFn: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: "I cannot generate images" }] } }],
        }),
      }),
    }),
  ImageGenUnsupportedError,
);

// ── TC6: request shape check ────────────────────────────────────────

{
  let capturedUrl = null;
  let capturedInit = null;
  const fetchFn = async (url, init) => {
    capturedUrl = url;
    capturedInit = init;
    return imageResponse();
  };
  await callGeminiImageApi({ ...BASE_ARGS, fetchFn });

  assertTrue(
    "TC6 URL contains gemini-2.0-flash",
    typeof capturedUrl === "string" && capturedUrl.includes("gemini-2.0-flash"),
    capturedUrl,
  );

  const body = JSON.parse(capturedInit.body);
  const modalities = body?.generationConfig?.responseModalities ?? [];
  assertTrue(
    "TC6 body responseModalities includes IMAGE",
    Array.isArray(modalities) && modalities.includes("IMAGE"),
    JSON.stringify(modalities),
  );

  const parts = body?.contents?.[0]?.parts ?? [];
  const inlinePart = parts.find((p) => p?.inlineData);
  assertTrue(
    "TC6 body has inlineData part with matching mimeType",
    !!inlinePart && inlinePart.inlineData.mimeType === BASE_ARGS.seedMimeType,
    JSON.stringify(inlinePart),
  );
  assertEq(
    "TC6 body inlineData data == seedBase64",
    inlinePart?.inlineData?.data,
    BASE_ARGS.seedBase64,
  );

  const textPart = parts.find((p) => typeof p?.text === "string");
  assertEq("TC6 body has text part == prompt", textPart?.text, BASE_ARGS.prompt);

  assertEq(
    "TC6 x-goog-api-key header == apiKey",
    capturedInit?.headers?.["x-goog-api-key"],
    BASE_ARGS.apiKey,
  );
}

// ── TC7: error class discrimination (distinct .type) ────────────────

{
  assertEq(
    "TC7 ImageGenRateLimitError.type",
    new ImageGenRateLimitError("x").type,
    "rate_limit",
  );
  assertEq(
    "TC7 ImageGenContentBlockError.type",
    new ImageGenContentBlockError("x").type,
    "content_block",
  );
  assertEq(
    "TC7 ImageGenUnsupportedError.type",
    new ImageGenUnsupportedError("x").type,
    "unsupported",
  );
  assertEq(
    "TC7 ImageGenNetworkError.type",
    new ImageGenNetworkError("x").type,
    "network",
  );

  // Sanity: the four .type values are pairwise distinct.
  const types = new Set([
    new ImageGenRateLimitError("x").type,
    new ImageGenContentBlockError("x").type,
    new ImageGenUnsupportedError("x").type,
    new ImageGenNetworkError("x").type,
  ]);
  assertEq("TC7 four distinct .type values", types.size, 4);

  // GeminiImageGenClient is importable + instantiable in Node (its
  // browser-only deps live inside generateFromSeed, never at load).
  const client = new GeminiImageGenClient();
  assertTrue(
    "TC7 GeminiImageGenClient has generateFromSeed",
    typeof client.generateFromSeed === "function",
  );
}

// ── Summary ─────────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
