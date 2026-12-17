// v0.20 — DEPRECATED. Phase 8 replaces the v0.19 real-time
// MediaRecorder pipeline with `deterministicExport.ts`.
//
// The v0.19 approach recorded the live page using
// `canvas.captureStream` + `MediaRecorder`. That produced four
// observable defects in exports: variable framerate / dropped
// frames, audio-video desync, frozen CSS animations, and a
// sequential WebM→MP4 transcode that was slow on every browser.
// The v0.20 deterministic path drives timestamps explicitly, seeks
// the master video frame-by-frame, freezes CSS animations into the
// correct intermediate state at each captured moment, and encodes
// MP4 directly via WebCodecs (or ffmpeg.wasm raw-frame fallback).
// See CHANGELOG-v0.20 for the full architectural rationale.
//
// This file is preserved for one release cycle (v0.20) as a thin
// compatibility shim and will be deleted in v0.21. New callers
// should import from `./deterministicExport.ts` directly.

import { exportReelDeterministic } from "./deterministicExport.ts";

export { ExportCancelledError } from "./deterministicExport.ts";

export interface ExportArgs {
  iframe: HTMLIFrameElement;
  masterVideo: HTMLVideoElement;
  durationSec: number;
  width?: number;
  height?: number;
  fps?: number;
  onProgress?: (pctZeroToOne: number) => void;
  onStatus?: (msg: string) => void;
  cancelToken?: { cancelled: boolean };
}

/**
 * @deprecated v0.20 — use `exportReelDeterministic` from
 * `deterministicExport.ts`. This shim adapts the v0.19 signature
 * (returning a WebM Blob directly) to the v0.20 API. The shim does
 * NOT support animation freezing, the export-frame-time overlay
 * override, or scene metadata — those are the entire point of the
 * new path. Callers using this shim get a degraded export.
 */
export async function exportReelToWebmViaIframe(
  args: ExportArgs,
): Promise<Blob> {
  // eslint-disable-next-line no-console
  console.warn(
    "[reelchain] exportReelToWebmViaIframe is deprecated; use exportReelDeterministic from deterministicExport.ts. This shim will be removed in v0.21.",
  );
  const result = await exportReelDeterministic({
    iframe: args.iframe,
    masterVideo: args.masterVideo,
    durationSec: args.durationSec,
    width: args.width,
    height: args.height,
    fps: args.fps,
    format: "webm",
    onProgress: args.onProgress,
    onStatus: args.onStatus,
    cancelToken: args.cancelToken,
    setExportFrameTime: () => {},
    scenesMeta: [],
  });
  return result.blob;
}
