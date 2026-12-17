// apps/export-worker/src/exportReel/stagingAssets.ts
//
// v0.38-phaseC1 — extracted from exportReel.ts. Concern: copy each
// pane asset from the worker's multipart-upload landing directory
// into the per-job stage dir at the relative path the staged HTML
// expects. No sibling imports.

import fs from "node:fs/promises";
import path from "node:path";
import type { InternalExportJob } from "../types.js";

export async function stageAssets(
  job: InternalExportJob,
  stageDir: string,
  log: (msg: string) => void,
): Promise<{ stagedCount: number }> {
  // ── Pane asset staging ───────────────────────────────────────────
  // v0.31.0-q-preview-anim-phase4-fix-assets-and-captions:
  //
  // The composition renderer emits each pane VisualSource with a
  // relative URL of the shape `./assets/scene-{N}-{primary|secondary|
  // tertiary}.{ext}` (`defaultAssetPath` in
  // `packages/shared/src/render/compositionRenderer.ts`). For the
  // iframe preview the client swaps these for `blob:` URLs at runtime
  // via `apps/web/src/lib/blobUrlForReel.ts`; for the worker export
  // we instead UPLOAD the blob bytes as multipart `asset` parts and
  // STAGE them on disk at the same relative path the HTML uses, so
  // the browser's <img>/<video> tags resolve through the per-job
  // stage catch-all route in index.ts.
  //
  // Inputs:
  //   - job.assetManifest:           [{ uploadIndex, stagePath, kind }]
  //   - job.assetUploadPaths:        paths the multipart handler
  //                                   wrote each `asset` part to,
  //                                   indexed by upload order.
  //
  // The two arrays line up by `uploadIndex`. We copy each upload
  // into the per-job stage dir at the stagePath relative to the
  // stage root, creating parent dirs (`./assets/`) on demand.
  const assetUploadPaths = job.assetUploadPaths ?? [];
  let stagedAssetCount = 0;
  if (job.assetManifest && job.assetManifest.length > 0) {
    for (const entry of job.assetManifest) {
      const uploadPath = assetUploadPaths[entry.uploadIndex];
      if (!uploadPath) {
        log(
          `WARNING: assetManifest[${entry.uploadIndex}] (${entry.stagePath}) has no matching uploaded file — skipped.`,
        );
        continue;
      }
      // stagePath is meant to start with "./assets/" — defensively
      // strip the leading "./" so path.join doesn't choke on it.
      const cleanRel = entry.stagePath.replace(/^\.\//, "");
      // Reject absolute paths outright before path.join absorbs them.
      if (path.isAbsolute(cleanRel)) {
        log(
          `WARNING: assetManifest entry '${entry.stagePath}' is an absolute path — skipped.`,
        );
        continue;
      }
      const dest = path.join(stageDir, cleanRel);
      // Resolve both sides to eliminate symlinks and multi-level ".."
      // sequences, then verify the destination is strictly inside stageDir.
      const resolvedStageDir = path.resolve(stageDir);
      const resolvedDest = path.resolve(dest);
      if (!resolvedDest.startsWith(resolvedStageDir + path.sep)) {
        log(
          `WARNING: assetManifest entry '${entry.stagePath}' escapes stage dir — skipped.`,
        );
        continue;
      }
      await fs.mkdir(path.dirname(dest), { recursive: true });
      try {
        await fs.copyFile(uploadPath, dest);
        stagedAssetCount++;
      } catch (err) {
        log(
          `WARNING: failed to stage asset ${entry.stagePath}: ${(err as Error).message}`,
        );
      }
    }
    log(
      `staged ${stagedAssetCount}/${job.assetManifest.length} pane asset(s)`,
    );
  }
  return { stagedCount: stagedAssetCount };
}
