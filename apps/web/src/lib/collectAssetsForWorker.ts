// apps/web/src/lib/collectAssetsForWorker.ts
//
// v0.31.0-q-preview-anim-phase4-fix-assets-and-captions —
//
// Build the list of pane-asset Blob uploads that should accompany a
// worker export job. Mirrors `blobUrlForReel.ts` (which converts the
// same blob references into object URLs for the iframe preview), but
// produces upload-ready material (raw `Blob`s + the relative paths
// the worker should stage them at).
//
// Why this exists:
//
//   The composition renderer emits `<img src="./assets/scene-N-{slot}.{ext}">`
//   for every VisualSource whose `imageRef` or `videoRef` exists in
//   IndexedDB (defaultAssetPath, compositionRenderer.ts line 132).
//   For the in-app preview, `blobUrlForReel.ts` rewrites these to
//   blob: URLs at render time. For the worker export, the in-flight
//   blob: URLs would be useless to the worker — they live in the
//   browser's memory and have no over-the-wire serialisation. So we
//   ship the blob BYTES instead, multipart, and have the worker
//   stage them on disk at the matching relative path.
//
// The result of `collectAssetsForWorker` is two parallel structures
// that `exportViaWorker.ts` zips together:
//
//   - `files: Blob[]`                — one Blob per upload, in order
//   - `manifest: AssetManifestEntry[]` — same length as `files`;
//     each entry's `uploadIndex` matches its position in `files`.
//     Carries the `stagePath` the worker should write each Blob to.
//
// Polaroid blob keys (v0.28.0e — anchored_polaroid
// cssAnimationProps.image) also flow through this module. They use
// the same upload mechanism but carry an additional `polaroidPathMap`
// entry so the worker can rewrite the blob-key string inside the
// staged HTML (the polaroid renderer embeds the raw key as
// `background-image: url('<key>')`).

import {
  defaultAssetPath,
  type ContentPiece,
  type Scene,
  type VisualSource,
} from "@reelchain/shared";
import { getBlob } from "./blobStore.ts";
import { sfxCatalogEntry, sfxPublicUrl } from "./sfxCatalog.ts";

export interface AssetManifestEntry {
  uploadIndex: number;
  stagePath: string;
  kind: "ai_image" | "stock_image" | "ai_video" | "stock_video" | "polaroid_image" | "other";
}

/** v0.38-phase-6 (req #33, part 2) — Parallel manifest carrying the
 *  per-SFX TIMING the worker needs to mix each effect into the export
 *  audio. The blob itself rides the same `files[]` / `manifest[]`
 *  (kind "other") upload as pane assets; this entry adds the absolute
 *  reel-time onset + optional gain. `uploadIndex` / `stagePath` mirror
 *  the matching `AssetManifestEntry`. */
export interface SfxManifestEntry {
  uploadIndex: number;
  stagePath: string;
  startSec: number;
  gainDb?: number;
}

export interface CollectedAssets {
  files: Blob[];
  manifest: AssetManifestEntry[];
  /** For polaroid blob keys only — the worker text-substitutes each
   *  key with its staged URL in the staged HTML. The staged URL is
   *  the same path as the manifest's `stagePath`, expressed without
   *  the `./` prefix (since polaroids embed it inside
   *  `background-image: url('...')`). */
  polaroidPathMap: Record<string, string>;
  /** Blobs the bake referenced but couldn't find in IndexedDB.
   *  Logged on the client, surfaced as a warning. NOT a fatal
   *  condition — the worker continues with whatever was uploaded. */
  missing: string[];
  /** v0.38-phase-6 (req #33, part 2) — SFX mix manifest, parallel-
   *  indexed into `files[]`. Empty when `piece.sfx` is empty/undefined. */
  sfxManifest: SfxManifestEntry[];
}

interface PaneRef {
  vs: VisualSource;
  sceneIndex: number; // 1-based
  slot: "primary" | "secondary" | "tertiary";
}

function visualSourceKind(vs: VisualSource): AssetManifestEntry["kind"] {
  if (vs.kind === "ai_image") return "ai_image";
  if (vs.kind === "stock_image") return "stock_image";
  if (vs.kind === "ai_video") return "ai_video";
  if (vs.kind === "stock_video") return "stock_video";
  return "other";
}

function collectPaneRefs(piece: ContentPiece): PaneRef[] {
  const out: PaneRef[] = [];
  const scenes: Scene[] = piece.storyboard?.scenes ?? [];
  scenes.forEach((scene, i) => {
    const sceneIndex = i + 1;
    if (scene.primary)
      out.push({ vs: scene.primary, sceneIndex, slot: "primary" });
    if (scene.secondary)
      out.push({ vs: scene.secondary, sceneIndex, slot: "secondary" });
    if (scene.tertiary)
      out.push({ vs: scene.tertiary, sceneIndex, slot: "tertiary" });
  });
  return out;
}

/**
 * Walk the storyboard's pane VisualSources + v0.28.0e polaroid
 * cssAnimationProps.image references, pull every backing Blob out
 * of IndexedDB, and bundle them into a manifest ready for multipart
 * upload to the export worker.
 */
export async function collectAssetsForWorker(
  piece: ContentPiece,
): Promise<CollectedAssets> {
  const files: Blob[] = [];
  const manifest: AssetManifestEntry[] = [];
  const polaroidPathMap: Record<string, string> = {};
  const missing: string[] = [];

  // ── Pass 1 — pane VisualSources ──────────────────────────────────
  // Each pane's blob key is vs.imageRef or vs.videoRef; the staged
  // relative path is `defaultAssetPath(vs, sceneIndex, slot)`, the
  // same path the composition renderer embeds in the HTML.
  for (const ref of collectPaneRefs(piece)) {
    const { vs, sceneIndex, slot } = ref;
    if (vs.skipped) continue;
    const blobKey = vs.imageRef ?? vs.videoRef;
    if (!blobKey) continue;
    // The HTML embeds AT MOST one src per (sceneIndex, slot) pair,
    // so duplicate uploads aren't possible from this pass.
    let blob: Blob | null = null;
    try {
      blob = await getBlob(blobKey);
    } catch {
      blob = null;
    }
    const stagePath = defaultAssetPath(vs, sceneIndex, slot);
    if (!blob) {
      missing.push(stagePath);
      continue;
    }
    files.push(blob);
    manifest.push({
      uploadIndex: files.length - 1,
      stagePath,
      kind: visualSourceKind(vs),
    });
  }

  // ── Pass 2 — polaroid blob keys (v0.28.0e) ────────────────────────
  // Some anchored_polaroid panes carry their image as a blob-key
  // string inside `cssAnimationProps.image`. The renderer emits the
  // key verbatim into a `background-image: url('${image}')` CSS
  // declaration. We upload the bytes and ALSO record the key →
  // staged-path mapping so the worker can text-substitute the key
  // in the staged HTML.
  const piecePrefix = `${piece.id}/`;
  const seenPolaroidKeys = new Set<string>();
  for (const scene of piece.storyboard?.scenes ?? []) {
    const sec = scene.secondary;
    if (!sec || sec.kind !== "css_animation") continue;
    if (sec.cssAnimationId !== "anchored_polaroid") continue;
    const imageProp = (sec.cssAnimationProps as { image?: unknown } | undefined)
      ?.image;
    if (typeof imageProp !== "string" || imageProp.length === 0) continue;
    if (!imageProp.startsWith(piecePrefix)) continue; // external URL, leave alone
    if (seenPolaroidKeys.has(imageProp)) continue;
    seenPolaroidKeys.add(imageProp);

    let blob: Blob | null = null;
    try {
      blob = await getBlob(imageProp);
    } catch {
      blob = null;
    }
    if (!blob) {
      missing.push(imageProp);
      continue;
    }
    // Stage polaroids under ./assets/polaroid-{hash}.ext so they sit
    // alongside the other pane assets and don't collide with the
    // canonical scene-N-{slot} naming.
    const ext = pickExt(blob.type, ".jpg");
    const safe = imageProp.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 80);
    const stagePath = `./assets/polaroid-${safe}${ext}`;
    files.push(blob);
    manifest.push({
      uploadIndex: files.length - 1,
      stagePath,
      kind: "polaroid_image",
    });
    // The worker rewrites the embedded key string with the URL it
    // serves the file at — same path, without the `./` prefix
    // (because the staged HTML's URL resolution is relative to
    // `/stage/<jobId>/index.html`, so `./assets/...` and
    // `assets/...` both work; we use the un-dotted form to be safe).
    polaroidPathMap[imageProp] = stagePath.replace(/^\.\//, "");
  }

  // ── Pass 3 — SFX files (v0.38-phase-6, req #33 part 2) ────────────
  // Sound effects attached on `piece.sfx` are mixed into the export
  // audio by the worker's amix pass (mux.ts buildSfxFilterGraph). Each
  // event's catalog file is fetched from the bundled `/sfx/<filename>`
  // path (Vite serves public/ unhashed, so the literal path is stable).
  // Files are recorded in BOTH:
  //   - `manifest[]` (kind "other") so the worker's stageAssets copies
  //     the bytes onto disk at `<stageDir>/sfx/<filename>`, and
  //   - `sfxManifest[]` so the worker knows each effect's onset + gain.
  // One upload per unique catalog filename. Multiple events sharing the
  // same file carry distinct sfxManifest entries (one per event) that
  // all reference the single shared uploadIndex. This prevents the
  // @fastify/multipart `files: 64` budget from being exhausted when the
  // same catalog file is used by many SFX events.
  const sfxManifest: SfxManifestEntry[] = [];
  const sfxUploadByFilename = new Map<string, { uploadIndex: number; stagePath: string }>();
  for (const event of piece.sfx ?? []) {
    const entry = sfxCatalogEntry(event.sfxId);
    if (!entry) {
      // Unknown catalog id — nothing to stage; the worker would have
      // no file. Surface it like a missing asset.
      missing.push(`sfx:${event.sfxId}`);
      continue;
    }
    const stagePath = `sfx/${entry.filename}`; // relative; worker resolves vs stage dir
    let cached = sfxUploadByFilename.get(entry.filename);
    if (!cached) {
      // First occurrence of this catalog file — fetch and upload.
      let blob: Blob | null = null;
      try {
        const res = await fetch(sfxPublicUrl(entry.filename));
        if (!res.ok) throw new Error(`status ${res.status}`);
        blob = await res.blob();
      } catch {
        blob = null;
      }
      if (!blob) {
        missing.push(`sfx:${entry.filename}`);
        continue;
      }
      files.push(blob);
      const uploadIndex = files.length - 1;
      manifest.push({ uploadIndex, stagePath, kind: "other" });
      cached = { uploadIndex, stagePath };
      sfxUploadByFilename.set(entry.filename, cached);
    }
    sfxManifest.push({
      uploadIndex: cached.uploadIndex,
      stagePath: cached.stagePath,
      startSec: event.startSec,
      ...(event.gainDb !== undefined ? { gainDb: event.gainDb } : {}),
    });
  }

  return { files, manifest, polaroidPathMap, missing, sfxManifest };
}

/** Lightweight blob-type → extension map. Mirrors the upstream
 *  `pickExt` in compositionRenderer.ts so the staged file extensions
 *  match what the composition's `defaultAssetPath` decided. */
function pickExt(mimeType: string | undefined, fallback: string): string {
  if (!mimeType) return fallback;
  if (mimeType.startsWith("video/")) return ".mp4";
  if (mimeType === "image/png") return ".png";
  if (mimeType === "image/webp") return ".webp";
  if (mimeType === "image/gif") return ".gif";
  if (mimeType.startsWith("image/")) return ".jpg";
  return fallback;
}
