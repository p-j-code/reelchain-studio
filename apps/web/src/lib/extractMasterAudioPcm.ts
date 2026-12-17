// v0.20 — Phase 8 §3: master-audio PCM extraction.
//
// The Phase-7 export pipeline used `masterVideo.captureStream()` to
// pipe live audio into MediaRecorder. That only worked while the
// video was actually playing — incompatible with the new
// deterministic frame-by-frame approach where the master is paused
// and seeked frame-by-frame.
//
// This module decodes the master video's audio offline:
//   1. Re-fetch the master blob from its `blob:` URL.
//   2. Hand the ArrayBuffer to AudioContext.decodeAudioData.
//   3. Walk the AudioBuffer, copy each channel into a Float32Array.
//
// The returned `AudioPcmData` is a plain JS structure that both
// encoder paths (WebCodecs AudioEncoder + ffmpeg.wasm WAV pipe)
// consume.
//
// If the master has no audio track (some tools strip audio during
// cropping), this module returns `null` and the export still
// produces a valid video-only file.

export interface AudioPcmData {
  /** Sample rate in Hz — typically 48000 or 44100 depending on source. */
  sampleRate: number;
  /** 1 = mono, 2 = stereo. We don't downmix higher-channel sources;
   *  if a master is 5.1 we keep all channels and let the encoder
   *  decide. In practice browser sources are mono/stereo. */
  channels: number;
  /** One Float32Array per channel, samples in [-1, 1]. */
  data: Float32Array[];
  /** Total duration in seconds (frames / sampleRate). */
  durationSec: number;
}

/**
 * Extract PCM audio data from an HTMLVideoElement playing a `blob:`
 * URL master. Returns `null` if no audio track is present or
 * extraction fails — the caller treats null as "video-only export"
 * rather than as an error.
 */
export async function extractMasterAudioPcm(
  masterVideo: HTMLVideoElement,
): Promise<AudioPcmData | null> {
  const src = masterVideo.currentSrc || masterVideo.src;
  if (!src) {
    // eslint-disable-next-line no-console
    console.warn(
      "[extractMasterAudioPcm] master video has no src — skipping audio",
    );
    return null;
  }

  // Step 1 — fetch the underlying bytes. blob: URLs created by
  // `URL.createObjectURL` are fetchable in the same window that
  // created them; that's our case (blobUrlForReel mounted them).
  let bytes: ArrayBuffer;
  try {
    const res = await fetch(src);
    if (!res.ok) {
      // eslint-disable-next-line no-console
      console.warn(
        "[extractMasterAudioPcm] master fetch returned non-OK; skipping audio",
        res.status,
      );
      return null;
    }
    bytes = await res.arrayBuffer();
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn(
      "[extractMasterAudioPcm] failed to fetch master blob; skipping audio",
      e,
    );
    return null;
  }

  // Step 2 — decode via AudioContext. The factory cast handles
  // Safari's prefixed constructor; both expose decodeAudioData with
  // the same signature.
  type AudioCtxCtor = typeof AudioContext;
  const Ctx: AudioCtxCtor =
    (globalThis as unknown as { webkitAudioContext?: AudioCtxCtor })
      .webkitAudioContext ?? AudioContext;
  const audioCtx = new Ctx();
  let audioBuffer: AudioBuffer;
  try {
    audioBuffer = await audioCtx.decodeAudioData(bytes);
  } catch (e) {
    // Master has no decodable audio (video-only file, codec
    // mismatch, corrupt). Non-fatal — return null and let the
    // export proceed as video-only.
    // eslint-disable-next-line no-console
    console.info(
      "[extractMasterAudioPcm] master has no decodable audio; export will be silent",
      e,
    );
    try {
      await audioCtx.close();
    } catch {
      /* ignore */
    }
    return null;
  }

  // Step 3 — copy channels out into our own Float32Arrays. We can't
  // hold a reference to the AudioBuffer's internal storage past
  // audioCtx.close(), so explicit copies via getChannelData + set.
  const channels = audioBuffer.numberOfChannels;
  const data: Float32Array[] = [];
  for (let ch = 0; ch < channels; ch++) {
    const src = audioBuffer.getChannelData(ch);
    const copy = new Float32Array(src.length);
    copy.set(src);
    data.push(copy);
  }

  const result: AudioPcmData = {
    sampleRate: audioBuffer.sampleRate,
    channels,
    data,
    durationSec: audioBuffer.duration,
  };

  try {
    await audioCtx.close();
  } catch {
    /* ignore */
  }

  return result;
}

/**
 * Encode AudioPcmData as a 16-bit PCM WAV ArrayBuffer. Used by the
 * ffmpeg.wasm fallback path which pipes WAV in via `-i audio.wav`.
 *
 * Why 16-bit PCM: matches what AAC encoders inside ffmpeg expect on
 * the input side; lossless for our purposes since the source decoded
 * to Float32 and we down-quantize once at the very end.
 */
export function pcmToWav(audio: AudioPcmData): ArrayBuffer {
  const { sampleRate, channels, data } = audio;
  const numFrames = data[0]?.length ?? 0;
  const bytesPerSample = 2;
  const blockAlign = channels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  // RIFF header.
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true); // file size − 8
  writeAscii(view, 8, "WAVE");

  // fmt chunk.
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample

  // data chunk.
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);

  // Interleave + quantize to 16-bit signed little-endian.
  let off = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < channels; ch++) {
      const sample = Math.max(-1, Math.min(1, data[ch][i] ?? 0));
      // Asymmetric mapping — negative scale to -32768, positive to 32767.
      const int16 = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      view.setInt16(off, int16, true);
      off += 2;
    }
  }

  return buffer;
}

function writeAscii(view: DataView, offset: number, s: string): void {
  for (let i = 0; i < s.length; i++) {
    view.setUint8(offset + i, s.charCodeAt(i));
  }
}
