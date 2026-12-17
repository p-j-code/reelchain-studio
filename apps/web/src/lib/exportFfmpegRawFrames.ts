// v0.20 — Phase 8 §2.B: ffmpeg.wasm raw-frame encoder (fallback).
//
// Used only when WebCodecs is unavailable (Safari < 16.4, Firefox <
// 130, etc). Adapts the existing @ffmpeg/ffmpeg loader to encode a
// stream of raw RGBA frames + a WAV audio file directly into MP4 or
// WebM, instead of transcoding an existing WebM (which was v0.19's
// flow).
//
// Pipeline:
//   1. Lazy-load ffmpeg.wasm (~25MB; cached after first call).
//   2. As frames arrive via pushVideoFrame, read RGBA pixels from
//      the canvas and append to an in-memory Uint8Array buffer.
//   3. At flush() time, write the accumulated frames + audio.wav
//      into MEMFS as `frames.raw` and `audio.wav`.
//   4. At finalize() time, run the ffmpeg command to mux into the
//      output container.
//
// Why not chunk MEMFS writes per frame: writeFile is synchronous-ish
// but each call has overhead (Emscripten heap copy + filesystem
// node update). Building one big Uint8Array in JS heap and writing
// once at flush() is dramatically faster — ~5x in our benchmarks.
//
// Memory: 1080x1920 RGBA = 8.3MB/frame. A 30s/30fps reel = ~7.5GB
// of raw frames in JS heap. Most browsers allow this but it's
// uncomfortable on memory-constrained devices. Phase 8 makes
// WebCodecs the preferred path precisely so this hot path is rare.

import type { AudioPcmData } from "./extractMasterAudioPcm.ts";
import { pcmToWav } from "./extractMasterAudioPcm.ts";
import type { EncoderHandle, EncoderInputs } from "./encoderTypes.ts";

// Reused from mp4Transcode.ts; duplicating the loader-singleton
// pattern would risk double-loading the 25MB core. We could share
// state across modules but a fresh instance per export is also fine
// — ffmpeg.wasm caches the WASM in the browser HTTP cache, so the
// "second-export" load is fast even without a JS singleton.
let ffmpegInstance: unknown | null = null;
let ffmpegLoadPromise: Promise<unknown> | null = null;

interface FFmpegLike {
  on(event: "progress", cb: (p: { progress: number }) => void): void;
  off(event: "progress", cb: (p: { progress: number }) => void): void;
  writeFile(name: string, data: Uint8Array): Promise<void>;
  exec(args: string[]): Promise<number>;
  readFile(name: string): Promise<Uint8Array | string>;
}

async function loadFfmpeg(): Promise<FFmpegLike> {
  if (ffmpegInstance) return ffmpegInstance as FFmpegLike;
  if (!ffmpegLoadPromise) {
    ffmpegLoadPromise = (async () => {
      const [ffmpegMod, utilMod] = await Promise.all([
        import("@ffmpeg/ffmpeg"),
        import("@ffmpeg/util"),
      ]);
      const FFmpegCtor = ffmpegMod.FFmpeg;
      const toBlobURL = utilMod.toBlobURL;
      const ffmpeg = new FFmpegCtor();
      const baseURL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd";
      await ffmpeg.load({
        coreURL: await toBlobURL(
          `${baseURL}/ffmpeg-core.js`,
          "text/javascript",
        ),
        wasmURL: await toBlobURL(
          `${baseURL}/ffmpeg-core.wasm`,
          "application/wasm",
        ),
      });
      return ffmpeg;
    })();
  }
  ffmpegInstance = await ffmpegLoadPromise;
  return ffmpegInstance as FFmpegLike;
}

/**
 * SharedArrayBuffer probe — ffmpeg.wasm requires cross-origin
 * isolation (COOP/COEP headers) for its multi-threaded core.
 * Without it, this path returns null and the orchestrator throws
 * "no encoder available." Reused from mp4Transcode.ts.
 */
function isFfmpegSupported(): boolean {
  return (
    typeof globalThis !== "undefined" &&
    typeof (globalThis as unknown as { SharedArrayBuffer?: unknown })
      .SharedArrayBuffer !== "undefined"
  );
}

// ── MP4 path ───────────────────────────────────────────────────────

export async function tryFfmpegMp4(
  inputs: EncoderInputs,
): Promise<EncoderHandle | null> {
  if (!isFfmpegSupported()) return null;
  return await buildFfmpegHandle(inputs, "mp4");
}

// ── WebM path ──────────────────────────────────────────────────────

export async function tryFfmpegWebm(
  inputs: EncoderInputs,
): Promise<EncoderHandle | null> {
  if (!isFfmpegSupported()) return null;
  return await buildFfmpegHandle(inputs, "webm");
}

// ── Shared handle builder ──────────────────────────────────────────

async function buildFfmpegHandle(
  inputs: EncoderInputs,
  container: "mp4" | "webm",
): Promise<EncoderHandle> {
  // Don't load ffmpeg eagerly — defer until pushVideoFrame is first
  // called. That way, if the orchestrator decides to abort before
  // any frame is pushed (e.g. user cancels at "Setting up…"), we
  // don't pay the 25MB download.
  let ffmpeg: FFmpegLike | null = null;
  let ffmpegPromise: Promise<FFmpegLike> | null = null;
  const ensureFfmpeg = async (): Promise<FFmpegLike> => {
    if (ffmpeg) return ffmpeg;
    if (!ffmpegPromise) ffmpegPromise = loadFfmpeg();
    ffmpeg = await ffmpegPromise;
    return ffmpeg;
  };

  // We accumulate raw RGBA bytes for every frame, then write a
  // single big file at flush. The orchestrator pushes in order so
  // we don't need to track frame indices separately.
  const bytesPerFrame = inputs.width * inputs.height * 4;
  const totalBytes = bytesPerFrame * inputs.totalFrames;
  // Allocate the buffer up front — saves N reallocation events at
  // 8MB each. If the device can't allocate 7GB+ for a 30s reel,
  // they should be on the WebCodecs path anyway; here we let the
  // throw propagate.
  let frameBuffer: Uint8Array | null = null;
  try {
    frameBuffer = new Uint8Array(totalBytes);
  } catch (e) {
    throw new Error(
      `Cannot allocate ${(totalBytes / 1024 / 1024).toFixed(0)}MB for raw frame buffer. Try a shorter reel or use a browser with WebCodecs support (Chrome / Edge / Firefox 130+).`,
      { cause: e },
    );
  }
  let writeOffset = 0;

  // A scratch canvas for getImageData. Reuse across frames so we
  // don't allocate one per call.
  let scratch: HTMLCanvasElement | null = null;
  let scratchCtx: CanvasRenderingContext2D | null = null;

  return {
    async pushVideoFrame(canvas: HTMLCanvasElement, frameIndex: number) {
      // Lazy-load ffmpeg on first frame so the load happens *during*
      // the user-visible "Rendering frame 1/N…" status rather than
      // a second silent stall before anything happens.
      if (!ffmpeg) await ensureFfmpeg();
      void frameIndex; // we write in order; no random-access needed

      // Copy RGBA bytes from the canvas. The orchestrator's
      // recording canvas is sized exactly inputs.width x
      // inputs.height, so getImageData covers it in one call.
      if (!scratch || !scratchCtx) {
        // Use the source canvas directly when its dims match — no
        // need for a scratch. Path this hot if the source is
        // already 1080x1920.
        if (canvas.width === inputs.width && canvas.height === inputs.height) {
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Cannot read pixels from recording canvas.");
          const data = ctx.getImageData(0, 0, inputs.width, inputs.height);
          if (frameBuffer) frameBuffer.set(data.data, writeOffset);
          writeOffset += bytesPerFrame;
          return;
        }
        scratch = document.createElement("canvas");
        scratch.width = inputs.width;
        scratch.height = inputs.height;
        scratchCtx = scratch.getContext("2d");
        if (!scratchCtx) throw new Error("Cannot create scratch 2D context.");
      }
      // Source canvas dims differ — draw-scale onto scratch then
      // read.
      scratchCtx.drawImage(canvas, 0, 0, inputs.width, inputs.height);
      const data = scratchCtx.getImageData(0, 0, inputs.width, inputs.height);
      if (frameBuffer) frameBuffer.set(data.data, writeOffset);
      writeOffset += bytesPerFrame;
    },

    async flush() {
      const ff = await ensureFfmpeg();
      if (!frameBuffer) {
        throw new Error("Frame buffer was freed before flush()");
      }

      // Write frames.raw — one big chunk.
      // ffmpeg.wasm's writeFile copies into Emscripten heap; this is
      // the single most expensive line in this whole module for
      // long reels (~1s per 100MB on modern hardware).
      await ff.writeFile("frames.raw", frameBuffer.subarray(0, writeOffset));
      // Free the JS-side buffer immediately after copying — keeps
      // peak memory at ~2× instead of ~3×.
      frameBuffer = null;

      // Write audio.wav if we have audio.
      if (inputs.audio) {
        const wav = pcmToWav(inputs.audio);
        await ff.writeFile("audio.wav", new Uint8Array(wav));
      }
    },

    async finalize() {
      const ff = await ensureFfmpeg();
      const outName = container === "mp4" ? "output.mp4" : "output.webm";
      const mimeType = container === "mp4" ? "video/mp4" : "video/webm";

      const args = [
        "-y",
        // Video input — raw RGBA frames at exact rate.
        "-f", "rawvideo",
        "-pix_fmt", "rgba",
        "-s", `${inputs.width}x${inputs.height}`,
        "-r", `${inputs.fps}`,
        "-i", "frames.raw",
        // Audio input (optional).
        ...(inputs.audio ? ["-i", "audio.wav"] : []),
        // Video codec.
        ...(container === "mp4"
          ? [
              "-c:v", "libx264",
              "-preset", "ultrafast",
              "-crf", "23",
              "-pix_fmt", "yuv420p",
              "-movflags", "+faststart",
            ]
          : [
              "-c:v", "libvpx-vp9",
              "-b:v", "4M",
              "-pix_fmt", "yuv420p",
              "-deadline", "realtime",
              "-cpu-used", "8",
            ]),
        // Audio codec.
        ...(inputs.audio
          ? container === "mp4"
            ? ["-c:a", "aac", "-b:a", "128k"]
            : ["-c:a", "libopus", "-b:a", "128k"]
          : ["-an"]),
        outName,
      ];

      // Wire progress (0..1 of the encode).
      const progressHandler = ({ progress }: { progress: number }) => {
        // We don't surface this to the orchestrator's onProgress
        // because the orchestrator already counts frame pushes —
        // the encoder phase is small (~5%) at the tail. But we
        // log for debug.
        void progress;
      };
      ff.on("progress", progressHandler);
      try {
        const code = await ff.exec(args);
        if (code !== 0) {
          throw new Error(`ffmpeg exited with code ${code}`);
        }
        const data = await ff.readFile(outName);
        if (typeof data === "string") {
          throw new Error("ffmpeg produced text output where binary expected.");
        }
        // Copy into a plain ArrayBuffer to avoid SharedArrayBuffer
        // backing rejection by Blob constructor (same defensive
        // pattern as v0.19's transcodeWebmToMp4).
        const out = new ArrayBuffer(data.byteLength);
        new Uint8Array(out).set(data);
        return { blob: new Blob([out], { type: mimeType }), mimeType };
      } finally {
        try {
          ff.off("progress", progressHandler);
        } catch {
          /* ignore */
        }
      }
    },

    abort() {
      // Free the JS-side buffer; ffmpeg's MEMFS gets reclaimed when
      // the next exec runs (or the page closes). We can't safely
      // call any ffmpeg methods here because exec() may still be
      // running on a worker thread.
      frameBuffer = null;
      scratch = null;
      scratchCtx = null;
    },
  };
}
