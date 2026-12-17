// Reel export — thin wrapper around iframeCaptureExport (v0.11).
//
// What used to live here:
//   ~474 lines of canvas setup, audio capture, asset preload,
//   13-treatment dispatch, per-frame caption math, font preload, and
//   cancel handling. All of that has moved into iframeCaptureExport.ts
//   OR been deleted entirely (asset preload, caption math, treatment
//   dispatch, font preload — all unnecessary now that we photograph
//   the live iframe DOM instead of redrawing scenes onto canvas).
//
// What this file is now:
//   A re-export shell. The function name `exportReelToWebm` and the
//   `ExportCancelledError` class survive so callers don't have to
//   change their imports. Internally we just delegate to the new
//   iframe-capture pipeline.
//
// Net change: ~474 → ~30 lines.

export { exportReelToWebmViaIframe as exportReelToWebm } from "./iframeCaptureExport.ts";
export { ExportCancelledError } from "./iframeCaptureExport.ts";
export type { ExportArgs } from "./iframeCaptureExport.ts";
