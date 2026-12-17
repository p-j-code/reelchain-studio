// v0.20 — Phase 8 §2.A: WebCodecs encoder paths (preferred).
//
// VideoEncoder + AudioEncoder + mp4-muxer (or webm-muxer) — produces
// MP4 (H.264 / AAC) or WebM (VP9 / Opus) directly without an
// intermediate WebM->MP4 transcode.
//
// Browser support (as of late 2025):
//   - Chromium ≥ 94 (Chrome, Edge, Brave, Opera): full support.
//   - Safari ≥ 16.4 (macOS 13.3+, iOS 16.4+): full support.
//   - Firefox ≥ 130 (Sept 2024): full support.
// Older browsers fall through to the ffmpeg.wasm path.
//
// We use mp4-muxer / webm-muxer (both pure-TS) as the muxing layer.
// They accept EncodedVideoChunk + EncodedAudioChunk objects directly
// from the encoder's `output` callback, so there's no intermediate
// buffer copy.
//
// MP4 codec choice: avc1.420028 (H.264 Baseline 4.0). Broadest
// compatibility across iOS, Android, Windows, macOS, every social
// platform. See CHANGELOG-v0.20 §"Decisions made".
//
// Bitrate: 4 Mbps. Matches v0.19's recorder target. Phase-8
// deterministic frames are cleaner than recorded-stream frames so
// this produces visually crisper output at the same bitrate.

import type { AudioPcmData } from "./extractMasterAudioPcm.ts";
import type { EncoderHandle, EncoderInputs } from "./encoderTypes.ts";

const VIDEO_BITRATE = 4_000_000; // 4 Mbps
const AUDIO_BITRATE = 128_000; // 128 kbps for AAC / Opus
const KEYFRAME_INTERVAL = 30; // every Nth frame is a keyframe (~once/sec at 30fps)

// ── MP4 path (H.264 + AAC via mp4-muxer) ──────────────────────────

export async function tryWebCodecsMp4(
  inputs: EncoderInputs,
): Promise<EncoderHandle | null> {
  if (typeof VideoEncoder === "undefined") return null;

  // Probe support for our chosen codec config. If either video or
  // audio probe fails, give up on this path entirely; the next path
  // (ffmpeg) will fire.
  const videoCodec = "avc1.420028"; // H.264 Baseline 4.0
  const videoSupport = await safeIsConfigSupported(VideoEncoder, {
    codec: videoCodec,
    width: inputs.width,
    height: inputs.height,
    bitrate: VIDEO_BITRATE,
    framerate: inputs.fps,
    avc: { format: "avc" },
  });
  if (!videoSupport) return null;

  let audioCodec: "mp4a.40.2" | null = null;
  if (inputs.audio) {
    const audioSupport = await safeIsConfigSupported(
      typeof AudioEncoder !== "undefined" ? AudioEncoder : null,
      {
        codec: "mp4a.40.2", // AAC-LC
        sampleRate: inputs.audio.sampleRate,
        numberOfChannels: inputs.audio.channels,
        bitrate: AUDIO_BITRATE,
      },
    );
    if (!audioSupport) {
      // Audio config not supported — drop audio rather than failing
      // the whole path. A silent MP4 still beats no MP4.
      // eslint-disable-next-line no-console
      console.info(
        "[exportWebCodecs] AAC config not supported; producing video-only MP4",
      );
    } else {
      audioCodec = "mp4a.40.2";
    }
  }

  // Lazy-load mp4-muxer (~30KB minified). Top-level import would
  // pull it into the eager bundle; export is opt-in.
  const { Muxer, ArrayBufferTarget } = await import("mp4-muxer");

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    fastStart: "in-memory",
    video: {
      codec: "avc",
      width: inputs.width,
      height: inputs.height,
      frameRate: inputs.fps,
    },
    audio:
      audioCodec && inputs.audio
        ? {
            codec: "aac",
            sampleRate: inputs.audio.sampleRate,
            numberOfChannels: inputs.audio.channels,
          }
        : undefined,
    firstTimestampBehavior: "strict",
  });

  return await buildMuxedHandle({
    inputs,
    muxer: muxer as MuxerLike,
    target: target as TargetLike,
    videoCodec,
    audioCodec,
    outputMime: "video/mp4",
  });
}

// ── WebM path (VP9 + Opus via webm-muxer) ─────────────────────────

export async function tryWebCodecsWebm(
  inputs: EncoderInputs,
): Promise<EncoderHandle | null> {
  if (typeof VideoEncoder === "undefined") return null;

  const videoCodec = "vp09.00.10.08"; // VP9 Profile 0, 8-bit
  const videoSupport = await safeIsConfigSupported(VideoEncoder, {
    codec: videoCodec,
    width: inputs.width,
    height: inputs.height,
    bitrate: VIDEO_BITRATE,
    framerate: inputs.fps,
  });
  if (!videoSupport) return null;

  let audioCodec: "opus" | null = null;
  if (inputs.audio) {
    const audioSupport = await safeIsConfigSupported(
      typeof AudioEncoder !== "undefined" ? AudioEncoder : null,
      {
        codec: "opus",
        sampleRate: inputs.audio.sampleRate,
        numberOfChannels: inputs.audio.channels,
        bitrate: AUDIO_BITRATE,
      },
    );
    if (audioSupport) audioCodec = "opus";
  }

  const { Muxer, ArrayBufferTarget } = await import("webm-muxer");

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: "V_VP9",
      width: inputs.width,
      height: inputs.height,
      frameRate: inputs.fps,
    },
    audio:
      audioCodec && inputs.audio
        ? {
            codec: "A_OPUS",
            sampleRate: inputs.audio.sampleRate,
            numberOfChannels: inputs.audio.channels,
          }
        : undefined,
    firstTimestampBehavior: "strict",
  });

  return await buildMuxedHandle({
    inputs,
    muxer: muxer as MuxerLike,
    target: target as TargetLike,
    videoCodec,
    audioCodec,
    outputMime: "video/webm",
  });
}

// ── Shared muxer-handle builder ───────────────────────────────────
//
// mp4-muxer and webm-muxer have effectively identical API surfaces
// for our needs (addVideoChunk / addAudioChunk / finalize), so the
// orchestration is unified here and the only path-specific bits are
// the codec strings + final MIME type.

interface MuxerLike {
  addVideoChunk(
    chunk: EncodedVideoChunk,
    meta?: EncodedVideoChunkMetadata,
  ): void;
  addAudioChunk(
    chunk: EncodedAudioChunk,
    meta?: EncodedAudioChunkMetadata,
  ): void;
  finalize(): void;
}
interface TargetLike {
  buffer: ArrayBuffer;
}

async function buildMuxedHandle(opts: {
  inputs: EncoderInputs;
  muxer: MuxerLike;
  target: TargetLike;
  videoCodec: string;
  audioCodec: "mp4a.40.2" | "opus" | null;
  outputMime: string;
}): Promise<EncoderHandle> {
  const { inputs, muxer, target, videoCodec, audioCodec, outputMime } = opts;

  // Pending error from inside the encoder callbacks. Surfaces on
  // pushVideoFrame / flush / finalize so the orchestrator can stop.
  let encoderError: Error | null = null;

  // Video encoder.
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        muxer.addVideoChunk(chunk, meta);
      } catch (e) {
        encoderError = e instanceof Error ? e : new Error(String(e));
      }
    },
    error: (e) => {
      encoderError = e instanceof Error ? e : new Error(String(e));
    },
  });
  videoEncoder.configure({
    codec: videoCodec,
    width: inputs.width,
    height: inputs.height,
    bitrate: VIDEO_BITRATE,
    framerate: inputs.fps,
    ...(videoCodec.startsWith("avc1.") ? { avc: { format: "avc" } } : {}),
  } as VideoEncoderConfig);

  // Audio encoder (optional).
  let audioEncoder: AudioEncoder | null = null;
  if (audioCodec && inputs.audio) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => {
        try {
          muxer.addAudioChunk(chunk, meta);
        } catch (e) {
          encoderError = e instanceof Error ? e : new Error(String(e));
        }
      },
      error: (e) => {
        encoderError = e instanceof Error ? e : new Error(String(e));
      },
    });
    audioEncoder.configure({
      codec: audioCodec,
      sampleRate: inputs.audio.sampleRate,
      numberOfChannels: inputs.audio.channels,
      bitrate: AUDIO_BITRATE,
    });
  }

  // Schedule audio encode immediately — the data is already in
  // memory, no reason to wait for the video to finish. Encoded
  // chunks accumulate in the muxer interleaved by their timestamps.
  if (audioEncoder && inputs.audio) {
    pushAudioPcmIntoEncoder(audioEncoder, inputs.audio);
  }

  let nextFrameIndex = 0;

  return {
    async pushVideoFrame(canvas: HTMLCanvasElement, frameIndex: number) {
      if (encoderError) throw encoderError;
      // Microseconds per frame. Math.round (not floor) keeps drift
      // sub-microsecond over a 30s reel — see CHANGELOG §Decisions.
      const tsMicros = Math.round((frameIndex * 1_000_000) / inputs.fps);
      const durMicros = Math.round(1_000_000 / inputs.fps);
      const frame = new VideoFrame(canvas, {
        timestamp: tsMicros,
        duration: durMicros,
      });
      try {
        // Keyframe every KEYFRAME_INTERVAL frames. Helps random-
        // access seeking in the output file.
        const isKey = frameIndex % KEYFRAME_INTERVAL === 0;
        videoEncoder.encode(frame, { keyFrame: isKey });
      } finally {
        frame.close();
      }
      nextFrameIndex = frameIndex + 1;

      // Backpressure — if the encoder queue grows too long the page
      // can stutter. Yield when queue > 2× fps (≈2s of video).
      if (videoEncoder.encodeQueueSize > inputs.fps * 2) {
        await waitForEncoderDrain(videoEncoder);
      }
    },

    async flush() {
      if (encoderError) throw encoderError;
      void nextFrameIndex; // referenced for clarity above
      await videoEncoder.flush();
      if (audioEncoder) await audioEncoder.flush();
      if (encoderError) throw encoderError;
    },

    async finalize() {
      if (encoderError) throw encoderError;
      muxer.finalize();
      try {
        videoEncoder.close();
      } catch {
        /* ignore */
      }
      try {
        audioEncoder?.close();
      } catch {
        /* ignore */
      }
      const blob = new Blob([target.buffer], { type: outputMime });
      return { blob, mimeType: outputMime };
    },

    abort() {
      try {
        videoEncoder.close();
      } catch {
        /* ignore */
      }
      try {
        audioEncoder?.close();
      } catch {
        /* ignore */
      }
    },
  };
}

// ── Helpers ────────────────────────────────────────────────────────

/**
 * Probe both VideoEncoder.isConfigSupported and AudioEncoder
 * .isConfigSupported in a try/catch — some browsers throw
 * InvalidStateError on unsupported codecs instead of returning
 * { supported: false }. Treats either failure mode as "unsupported".
 */
async function safeIsConfigSupported(
  Ctor:
    | typeof VideoEncoder
    | typeof AudioEncoder
    | null
    | undefined,
  config: VideoEncoderConfig | AudioEncoderConfig,
): Promise<boolean> {
  if (!Ctor) return false;
  try {
    const probe = (
      Ctor as unknown as {
        isConfigSupported: (
          c: VideoEncoderConfig | AudioEncoderConfig,
        ) => Promise<{ supported?: boolean }>;
      }
    ).isConfigSupported;
    if (typeof probe !== "function") return false;
    const result = await probe(config);
    return !!result?.supported;
  } catch {
    return false;
  }
}

/**
 * Push a full AudioPcmData object into a configured AudioEncoder.
 * AudioEncoder accepts AudioData chunks; we slice the source buffer
 * into 1024-sample chunks (matching what encoders expect internally;
 * also keeps memory pressure low for long pieces).
 */
function pushAudioPcmIntoEncoder(
  encoder: AudioEncoder,
  audio: AudioPcmData,
): void {
  const CHUNK_FRAMES = 1024;
  const totalFrames = audio.data[0]?.length ?? 0;
  // AudioEncoder's AudioData wants either f32-planar or f32 interleaved.
  // We have planar from extractMasterAudioPcm; pass through as
  // f32-planar so we don't pay an interleave pass.
  const sampleRate = audio.sampleRate;

  for (let frameStart = 0; frameStart < totalFrames; frameStart += CHUNK_FRAMES) {
    const frameCount = Math.min(CHUNK_FRAMES, totalFrames - frameStart);
    // Build a contiguous Float32Array containing every channel's
    // chunk back-to-back (planar layout).
    const planar = new Float32Array(audio.channels * frameCount);
    for (let ch = 0; ch < audio.channels; ch++) {
      planar.set(
        audio.data[ch].subarray(frameStart, frameStart + frameCount),
        ch * frameCount,
      );
    }
    const tsMicros = Math.round((frameStart * 1_000_000) / sampleRate);
    const audioData = new AudioData({
      format: "f32-planar",
      sampleRate,
      numberOfFrames: frameCount,
      numberOfChannels: audio.channels,
      timestamp: tsMicros,
      data: planar,
    });
    try {
      encoder.encode(audioData);
    } finally {
      audioData.close();
    }
  }
}

/**
 * Spin until the encoder's queue drops below half. Caps each wait at
 * 50ms to avoid stalling the orchestrator's progress reporting.
 */
async function waitForEncoderDrain(encoder: VideoEncoder): Promise<void> {
  const start = Date.now();
  while (encoder.encodeQueueSize > encoder.encodeQueueSize / 2) {
    if (Date.now() - start > 50) return;
    await new Promise<void>((r) => setTimeout(r, 5));
  }
}
