// Resolve assembled HTML + IndexedDB blobs into iframe-loadable HTML.
//
// v0.15 — rewrites paths produced by the new compositionRenderer
// (./assets/scene-N-{primary|secondary|tertiary}.{ext}) instead of
// the v0.14 per-role paths. Master video path (./footage.mp4) is
// unchanged.
//
// v0.37.0a — Phase 1, upload-time master normalization.
// The master swap (step 1 below) now picks WHICH IndexedDB key to
// use based on `masterFootage.exportMasterStatus`:
//
//   - "ready"   → use exportMasterRef (the H.264 normalized blob)
//                 so HEVC sources play in Chromium <video>.
//   - "pending" → no swap (the iframe will 404 on ./footage.mp4);
//                 returned `previewState` flags the caller to
//                 render "Preparing preview…" placeholder UI
//                 INSTEAD of the iframe.
//   - "failed"  → fall back to fileRef and surface the truncated
//                 error in `previewWarning` so the caller can
//                 render a "preview using original — playback may
//                 be slow" banner.
//   - undefined → fall back to fileRef silently (legacy piece, or
//                 normalizer was skipped because the environment
//                 doesn't support SharedArrayBuffer).
//
// v0.37.0b — Phase 2, preview proxy.
// The master swap ALSO picks the 720p preview proxy
// (`previewProxyRef`) over the 1080p `exportMasterRef` when
// `previewProxyStatus === "ready"`. The proxy is a silent
// optimization — `previewProxyStatus === "pending"` and `"failed"`
// do NOT change `previewState` (the editor sees the same Phase 1
// "ready" state, just sourced from a smaller blob when ready or
// the Phase 1 1080p when not). Resolution order:
//
//   1. previewProxyRef   if previewProxyStatus === "ready"
//   2. exportMasterRef   if exportMasterStatus === "ready"  (Phase 1)
//   3. fileRef           on Phase 1's failed/undefined fallback paths
//
// The contract:
//   1. Read piece.assembledReel.html (deterministic markup from the
//      compositionRenderer; references relative paths).
//   2. Resolve the master ref per the v0.37.0a rules above. Read
//      that blob → createObjectURL → swap ./footage.mp4.
//   3. For each scene's VisualSources (primary / secondary / tertiary)
//      that carry an imageRef or videoRef AND have a blob in IndexedDB,
//      compute the canonical relative path (matching what the renderer
//      emitted) and swap it for a blob: URL.
//   4. Track every URL created; cleanup() revokes them all.

import {
  defaultAssetPath,
  type ContentPiece,
  type Scene,
  type VisualSource,
} from "@reelchain/shared";
import { getBlob } from "./blobStore.ts";

/**
 * v0.37.0a — Preview readiness signal surfaced to the caller
 * (ReelPreview.tsx). Three states:
 *   - "ready"    : iframe HTML has a master blob URL ready; render
 *                  the iframe normally.
 *   - "pending"  : normalize is in flight; render a placeholder
 *                  (e.g. "Preparing preview — converting your video
 *                  for browser playback. This takes ~1-3 minutes
 *                  for 4K iPhone footage.") instead of the iframe.
 *                  The returned `html` will still load — but the
 *                  master video pane will be black until normalize
 *                  finishes and the build re-runs.
 *   - "fallback" : normalize failed OR is unsupported on this
 *                  browser. Iframe is loaded with the ORIGINAL
 *                  master blob; `previewWarning` carries a short
 *                  description for the caller to render as a
 *                  non-blocking banner.
 */
export type ReelPreviewState = "ready" | "pending" | "fallback";

export interface ReelPreviewBuild {
  /** HTML with all relative asset paths rewritten to blob: URLs. */
  html: string;
  /** Revokes every object URL created during the build. Call on unmount. */
  cleanup: () => void;
  /** Paths that the HTML referenced but no blob existed for. Logged, not thrown. */
  missingAssets: string[];
  /**
   * v0.37.0a — Master normalize lifecycle signal for the caller. See
   * ReelPreviewState docs. "ready" preserves pre-v0.37.0a behaviour
   * so existing callers (lab cells, headless tests) keep working
   * unchanged — they can ignore this field entirely.
   */
  previewState: ReelPreviewState;
  /**
   * v0.37.0a — Truncated human-readable description shown by the
   * caller as a warning banner when previewState === "fallback".
   * Undefined when previewState is "ready" or "pending".
   */
  previewWarning?: string;
}

interface PaneEntry {
  scene: Scene;
  sceneIndex: number; // 1-based
  slot: "primary" | "secondary" | "tertiary";
  vs: VisualSource;
}

function collectPanes(piece: ContentPiece): PaneEntry[] {
  const out: PaneEntry[] = [];
  const scenes = piece.storyboard?.scenes ?? [];
  scenes.forEach((scene, i) => {
    const sceneIndex = i + 1;
    if (scene.primary)
      out.push({ scene, sceneIndex, slot: "primary", vs: scene.primary });
    if (scene.secondary)
      out.push({ scene, sceneIndex, slot: "secondary", vs: scene.secondary });
    if (scene.tertiary)
      out.push({ scene, sceneIndex, slot: "tertiary", vs: scene.tertiary });
  });
  return out;
}

export async function buildReelPreviewHtml(
  piece: ContentPiece,
): Promise<ReelPreviewBuild> {
  const assembled = piece.assembledReel;
  if (!assembled?.html) {
    throw new Error("No assembled reel HTML on this piece — generate first.");
  }

  const createdUrls: string[] = [];
  const missingAssets: string[] = [];

  const cleanup = (): void => {
    for (const url of createdUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // revoke after document close throws on some browsers; ignore.
      }
    }
    createdUrls.length = 0;
  };

  try {
    let html = assembled.html;

    // 1. Master footage. The renderer emits ./footage.mp4.
    //
    // v0.37.0a — Resolution rules per the upload-time normalize
    // architecture (see file header). The resolved ref drives WHICH
    // IndexedDB blob gets swapped in; the previewState + warning
    // flow back to ReelPreview which handles placeholder / banner
    // rendering.
    let previewState: ReelPreviewState = "ready";
    let previewWarning: string | undefined;
    let masterRefToUse: string | null = null;
    const mf = piece.masterFootage;
    if (mf?.fileRef) {
      const status = mf.exportMasterStatus;
      // v0.37.0b — Phase 2. Resolution order: preview proxy first
      // (smallest blob, fastest decode), then Phase 1's normalized
      // 1080p, then the original file. Adding this branch is purely
      // additive — Phase 1's three branches below are unchanged.
      // The proxy branch sets previewState = "ready" (default), so
      // callers see no behavior change beyond a smaller blob URL.
      // The proxy's "pending" and "failed" states are intentionally
      // NOT handled here — they fall through to the Phase 1 branches
      // below, which serve exportMasterRef silently. This is the
      // "silent optimization" contract: the user never sees the
      // proxy lifecycle, only its result.
      if (mf.previewProxyStatus === "ready" && mf.previewProxyRef) {
        masterRefToUse = mf.previewProxyRef;
      } else if (status === "ready" && mf.exportMasterRef) {
        // Happy path: normalize finished. Use the H.264 blob.
        masterRefToUse = mf.exportMasterRef;
      } else if (status === "pending") {
        // Normalize is in flight. Skip the master swap entirely so
        // the iframe's <video src="./footage.mp4"> 404s — the
        // caller renders a placeholder INSTEAD of the iframe, so
        // the user never sees the 404 anyway. previewState gates
        // that.
        previewState = "pending";
        masterRefToUse = null;
      } else if (status === "failed") {
        // Normalize failed. Fall back to the ORIGINAL blob (the
        // user can still see *something* — for H.264 sources the
        // original is fine; for HEVC sources Chromium will produce
        // a black video pane, but the rest of the preview still
        // works). The caller renders a non-blocking warning banner.
        masterRefToUse = mf.fileRef;
        previewState = "fallback";
        previewWarning =
          "Preview using the original master — playback may be slow or " +
          "show black video on HEVC sources. " +
          (mf.exportMasterError
            ? `Conversion failed: ${mf.exportMasterError}`
            : "Try re-uploading the master to retry conversion.");
      } else {
        // status === undefined: legacy piece OR normalize was
        // skipped because the environment lacks SharedArrayBuffer.
        // Same behaviour as pre-v0.37.0a: use the original. No
        // warning shown — silently fall back so legacy pieces
        // don't all start screaming about "fallback mode."
        masterRefToUse = mf.fileRef;
        previewState = "ready";
      }
    }

    if (masterRefToUse) {
      const blob = await getBlob(masterRefToUse);
      if (blob) {
        const url = URL.createObjectURL(blob);
        createdUrls.push(url);
        html = html.split('"./footage.mp4"').join(`"${url}"`);
        html = html.split("'./footage.mp4'").join(`'${url}'`);
      } else {
        // The resolved ref doesn't have a blob — this is a real
        // error (IndexedDB eviction? wrong piece id?). Record the
        // missing path and downgrade to fallback so the caller can
        // surface SOMETHING actionable.
        missingAssets.push("./footage.mp4");
        if (previewState === "ready") {
          previewState = "fallback";
          previewWarning =
            `Master video blob not found in browser storage at key ` +
            `"${masterRefToUse}". Try re-uploading the master.`;
        }
      }
    } else if (previewState !== "pending") {
      // No master at all (and not waiting on normalize). Behave
      // like pre-v0.37.0a: record missing and continue.
      missingAssets.push("./footage.mp4");
    }

    // 2. Per-scene VisualSources. Resolve all blobs in parallel first,
    //    then do the rewrites synchronously — keeps the rewrite
    //    deterministic and fast.
    type Resolved = { path: string; url: string | null };
    const blobJobs: Promise<Resolved>[] = [];

    for (const entry of collectPanes(piece)) {
      const { vs, sceneIndex, slot } = entry;
      if (vs.skipped) continue;
      const ref = vs.imageRef ?? vs.videoRef;
      const path = defaultAssetPath(vs, sceneIndex, slot);
      if (!ref) {
        // No upload yet; the rendered HTML still contains the relative
        // path, which will 404 inside the iframe — surface as missing.
        if (
          vs.kind === "ai_image" ||
          vs.kind === "stock_image" ||
          vs.kind === "ai_video" ||
          vs.kind === "stock_video"
        ) {
          missingAssets.push(path);
        }
        continue;
      }
      blobJobs.push(
        (async (): Promise<Resolved> => {
          const blob = await getBlob(ref);
          if (!blob) return { path, url: null };
          return { path, url: URL.createObjectURL(blob) };
        })(),
      );
    }

    const resolved = await Promise.all(blobJobs);
    for (const r of resolved) {
      if (r.url) {
        createdUrls.push(r.url);
        html = html.split(`"${r.path}"`).join(`"${r.url}"`);
        html = html.split(`'${r.path}'`).join(`'${r.url}'`);
      } else {
        missingAssets.push(r.path);
      }
    }

    // 3. v0.28.0e — Anchored polaroid `cssAnimationProps.image` blob
    //    keys. The polaroid renderer emits the image string verbatim
    //    into `style="background-image: url('${image}')"`. When the
    //    user uploads via PolaroidImageEditor we set the image prop
    //    to a blob-store key shaped `${pieceId}/scene-${sceneId}-
    //    secondary-polaroid-image`. The iframe sees that key as a
    //    relative URL and 404s; this loop substitutes it with a
    //    blob: URL the same way panes (above) do, just keyed by the
    //    arbitrary string the renderer emitted instead of the
    //    canonical defaultAssetPath.
    //
    //    Non-blob image strings (e.g., AI-emitted https:// URLs —
    //    theoretical for v0.28.0e since the planner doesn't currently
    //    emit polaroid images, but supported) are skipped: they
    //    resolve as-is in the iframe.
    type PolaroidJob = { key: string; url: string | null };
    const polaroidJobs: Promise<PolaroidJob>[] = [];
    const piecePrefix = `${piece.id}/`;
    for (const scene of piece.storyboard?.scenes ?? []) {
      const sec = scene.secondary;
      if (!sec || sec.kind !== "css_animation") continue;
      if (sec.cssAnimationId !== "anchored_polaroid") continue;
      const imageProp = (sec.cssAnimationProps as { image?: unknown } | undefined)
        ?.image;
      if (typeof imageProp !== "string" || imageProp.length === 0) continue;
      // Heuristic: blob keys for this piece start with `${pieceId}/`.
      // External URLs (http://, https://, data:, blob:) don't.
      if (!imageProp.startsWith(piecePrefix)) continue;
      polaroidJobs.push(
        (async (): Promise<PolaroidJob> => {
          const blob = await getBlob(imageProp);
          if (!blob) return { key: imageProp, url: null };
          return { key: imageProp, url: URL.createObjectURL(blob) };
        })(),
      );
    }
    const polaroidResolved = await Promise.all(polaroidJobs);
    for (const p of polaroidResolved) {
      if (p.url) {
        createdUrls.push(p.url);
        // The renderer wraps the image in single quotes (esc()
        // escapes any quote chars in the input). Replace both quote
        // styles for safety.
        html = html.split(`'${p.key}'`).join(`'${p.url}'`);
        html = html.split(`"${p.key}"`).join(`"${p.url}"`);
      } else {
        missingAssets.push(p.key);
      }
    }

    return {
      html,
      cleanup,
      missingAssets,
      // v0.37.0a — surface the master-normalize lifecycle to the
      // caller. Pre-v0.37.0a callers that don't read these fields
      // continue to work unchanged.
      previewState,
      previewWarning,
    };
  } catch (err) {
    cleanup();
    throw err;
  }
}
