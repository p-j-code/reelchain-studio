// v0.20 — Phase 8: shared encoder contract.
//
// Both encoder paths (WebCodecs + ffmpeg.wasm) implement this same
// interface so the deterministic-export orchestrator can swap them
// transparently. The orchestrator pushes one canvas per frame and
// optionally one PCM blob for audio; the encoder is responsible for
// producing a final Blob.

import type { AudioPcmData } from "./extractMasterAudioPcm.ts";

export interface EncoderInputs {
  width: number;
  height: number;
  fps: number;
  /** Total frames the orchestrator will push. The encoder uses this
   *  to pre-allocate buffers (mp4-muxer's expectedVideoChunks, etc). */
  totalFrames: number;
  /** Optional audio PCM. When null, encoder produces video-only. */
  audio: AudioPcmData | null;
}

export interface EncoderHandle {
  /** Push one rendered video frame onto the encoder. The frame's
   *  presentation timestamp is the orchestrator's responsibility —
   *  pass `frameIndex` and the encoder converts to microseconds at
   *  the configured fps. */
  pushVideoFrame(canvas: HTMLCanvasElement, frameIndex: number): Promise<void>;
  /** Flush any pending video work and (for ffmpeg.wasm) write the
   *  audio side. WebCodecs paths handle audio incrementally; ffmpeg
   *  needs the full PCM up front but that's already passed at
   *  construction. */
  flush(): Promise<void>;
  /** Produce the final Blob + actual MIME type. Always called once,
   *  after flush(). */
  finalize(): Promise<{ blob: Blob; mimeType: string }>;
  /** Best-effort cleanup (close encoders, free MEMFS, etc). Safe to
   *  call multiple times; safe to call without finalize() in error
   *  paths. */
  abort(): void;
}
