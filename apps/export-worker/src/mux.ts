// apps/export-worker/src/mux.ts
//
// FFmpeg wrapper: PNG sequence (+ optional master audio) → MP4.
//
// Two-pass strategy to keep things readable and resumable:
//   1. If masterVideoUrl is set, extract its audio to a temp .m4a file.
//      Done as a separate pass so encode failures don't re-download
//      audio on retry.
//   2. Encode the PNG sequence with libx264, optionally muxing the
//      extracted audio.
//
// We do NOT use ffmpeg's image2 + concat filter here because the
// per-frame seek + screenshot loop already handled all frame timing.
// The encoder just needs to read frames in order at constant fps.

import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs/promises";
import { config } from "./config.js";
import { withKillOnAbort } from "./spawn.js";

// v0.36-phase-B7 — Phase 0 wall-clock instrumentation. Gated entirely
// on process.env.EXPORT_TIMING_LOG === "1"; otherwise this whole
// surface is a no-op (the constant is read once at module load). See
// CHANGELOG-v0.36-phase-B7-worker-export-walltime-instrumentation.md
// §3.3 for the spec.
const TIMING_ENABLED = process.env.EXPORT_TIMING_LOG === "1";

// ════════════════════════════════════════════════════════════════
// v0.36-phase-B9 fix-B5' — Platform-aware H.264 encoder selection
//
// Pre-B9 the encoder was hardcoded `libx264 -preset medium`. On
// M-series MacBook this runs ~30-50 fps real-throughput for 1080p30
// content; on an Intel N5095 NAS it's ~4-6 fps. Both are
// CPU-bound — for a 2-min reel (3600 frames) that's 1-2 min of
// mux on MacBook, 10-15 min on a low-power NAS.
//
// Modern systems have hardware encoders that do the same job
// 5-10× faster:
//   - macOS: h264_videotoolbox (M-series GPU, ALWAYS available
//     when ffmpeg is built with the videotoolbox feature, which
//     Homebrew's ffmpeg is by default)
//   - Linux + Intel iGPU: h264_qsv (requires /dev/dri passthrough
//     to the container, VAAPI drivers installed; Phase B10
//     territory — not auto-enabled here)
//   - Linux + NVIDIA: h264_nvenc (same caveat)
//
// Strategy: probe `ffmpeg -encoders` once at first mux call,
// classify the host's available hardware path, choose the best
// option for the platform. Honour `REELCHAIN_ENCODER` env override
// for explicit operator control (debugging, A/B testing, forcing
// software for known-broken hardware drivers).
//
// Default fallback: `libx264 -preset veryfast` (2-3× faster than
// medium with imperceptible quality loss for video-content frames).
// Pre-B9's `medium` was overkill for the input — JPEG frames at
// quality 92 have already taken one quality hit; the encoder
// preset choice can't recover bits the JPEG already discarded, so
// medium-vs-veryfast is purely a speed knob for our content.

type EncoderName = "h264_videotoolbox" | "h264_qsv" | "h264_nvenc" | "libx264";

interface EncoderConfig {
  /** Encoder selected. Embedded in [encoder] log line so the operator
   *  can see which path the worker is on. */
  encoder: EncoderName;
  /** ffmpeg args for the -c:v {encoder} block including quality knob.
   *  Concatenated with the shared post-encoder args (-pix_fmt,
   *  -movflags, -r, -c:a, etc.). */
  encoderArgs: string[];
  /** Human-readable source of the choice for the log. */
  source: string;
}

/** Cached encoder probe result. Set lazily on first mux call. The
 *  probe is idempotent so a race between two concurrent muxes is
 *  fine — both compute the same result. */
let _cachedEncoderConfig: EncoderConfig | null = null;

/**
 * Detect available H.264 encoders by probing `ffmpeg -encoders` and
 * choose the best one for this platform. Caches the result so
 * repeated mux calls don't re-probe.
 *
 * Env override: REELCHAIN_ENCODER=h264_videotoolbox | h264_qsv |
 * h264_nvenc | libx264 forces a specific encoder. Useful for:
 *   - Forcing software encoder when hardware drivers are broken
 *   - A/B testing speed vs quality between encoders
 *   - Working around a probe false-positive (encoder listed in
 *     ffmpeg -encoders but actually fails at runtime due to driver
 *     issue, missing device, etc.)
 *
 * If override targets an encoder not actually available, the mux
 * will fail at the first runFfmpeg call. We don't catch-and-fall-
 * back here — the operator asked for a specific encoder, so a
 * specific failure is more informative than silent degradation.
 */
async function detectEncoder(
  crf: number,
  log: (msg: string) => void,
): Promise<EncoderConfig> {
  if (_cachedEncoderConfig) return _cachedEncoderConfig;

  const override = process.env.REELCHAIN_ENCODER as EncoderName | undefined;
  if (
    override === "h264_videotoolbox" ||
    override === "h264_qsv" ||
    override === "h264_nvenc" ||
    override === "libx264"
  ) {
    const cfg = buildEncoderConfig(override, crf, `REELCHAIN_ENCODER=${override}`);
    _cachedEncoderConfig = cfg;
    log(`[encoder] using ${cfg.encoder} (source: ${cfg.source})`);
    return cfg;
  }

  // Probe ffmpeg for available encoders. The output is a fixed-format
  // table; we grep names from the third column.
  let available: Set<string>;
  try {
    available = await listFfmpegEncoders();
  } catch (err) {
    // ffmpeg not on PATH or otherwise broken — but we use ffmpeg
    // for the mux itself, so this will fail loudly elsewhere too.
    // Fall back to libx264 anyway since that's the only universal
    // assumption we can make about an ffmpeg build.
    log(
      `[encoder] WARNING: ffmpeg -encoders probe failed (${(err as Error).message}); ` +
        `defaulting to libx264. Hardware acceleration disabled.`,
    );
    const cfg = buildEncoderConfig("libx264", crf, "probe-failed");
    _cachedEncoderConfig = cfg;
    return cfg;
  }

  // Selection order — most-preferred first. h264_videotoolbox first
  // because that's the Mac path; h264_qsv requires /dev/dri which
  // isn't auto-enabled (Phase B10 ships the Dockerfile changes that
  // make qsv viable). Without /dev/dri the qsv probe would succeed
  // (encoder is listed) but the encode would fail at init — same
  // failure mode as the override path's "operator asked for it,
  // operator gets the specific failure."
  if (available.has("h264_videotoolbox")) {
    // macOS path. videotoolbox availability in ffmpeg implies the
    // OS has the framework; the encode init can still fail (e.g.
    // headless macOS in CI with no GPU access), but on a normal
    // user MacBook this works.
    const cfg = buildEncoderConfig(
      "h264_videotoolbox",
      crf,
      "auto-detected (macOS GPU encoder)",
    );
    _cachedEncoderConfig = cfg;
    log(`[encoder] using ${cfg.encoder} (source: ${cfg.source})`);
    return cfg;
  }

  if (available.has("h264_qsv") && (await devDriExists())) {
    // Linux + Intel iGPU + /dev/dri passthrough. Phase B10 ships
    // the Dockerfile + docker-run changes that get this working
    // reliably on a low-power NAS. We detect both here in case a future
    // Phase B10 runtime hits this path before Phase B10's
    // changelog is even written.
    const cfg = buildEncoderConfig(
      "h264_qsv",
      crf,
      "auto-detected (Intel QuickSync)",
    );
    _cachedEncoderConfig = cfg;
    log(`[encoder] using ${cfg.encoder} (source: ${cfg.source})`);
    return cfg;
  }

  // h264_nvenc is NOT auto-selected even when listed. The encoder
  // shows up in `ffmpeg -encoders` whenever ffmpeg was compiled
  // with --enable-nvenc, regardless of whether an NVIDIA GPU is
  // actually present at runtime. Auto-selecting it on a CPU-only
  // host produces a hard mux failure at encode init ("Cannot load
  // libnvidia-encode.so.1" or similar). Operators with an actual
  // NVIDIA GPU opt in explicitly with REELCHAIN_ENCODER=h264_nvenc.

  // Universal fallback. libx264 is always available in any
  // distributable ffmpeg build.
  const cfg = buildEncoderConfig(
    "libx264",
    crf,
    "fallback (no hardware encoder detected)",
  );
  _cachedEncoderConfig = cfg;
  log(`[encoder] using ${cfg.encoder} (source: ${cfg.source})`);
  return cfg;
}

/** Build the ffmpeg args for a chosen encoder. Each encoder has its
 *  own quality knob with different semantics; we map all of them
 *  through the existing `crf` parameter so the worker's calling
 *  contract is unchanged. */
function buildEncoderConfig(
  encoder: EncoderName,
  crf: number,
  source: string,
): EncoderConfig {
  switch (encoder) {
    case "h264_videotoolbox":
      // videotoolbox uses -q:v on a 1-100 scale (higher = better).
      // crf 23 → q:v ~50 is the rough equivalence. Map crf→q
      // linearly: q = 100 - (crf - 18) * 4, clamped to [25, 90].
      // At crf=23 (default) this gives q=80 which is visually
      // transparent for video content.
      return {
        encoder,
        encoderArgs: [
          "-c:v",
          "h264_videotoolbox",
          "-b:v",
          "0",
          "-q:v",
          String(Math.max(25, Math.min(90, 100 - (crf - 18) * 4))),
          "-pix_fmt",
          "yuv420p",
        ],
        source,
      };
    case "h264_qsv":
      // qsv uses -global_quality on roughly the same scale as crf
      // (higher = worse). Direct passthrough.
      return {
        encoder,
        encoderArgs: [
          "-c:v",
          "h264_qsv",
          "-global_quality",
          String(crf),
          "-look_ahead",
          "0",
          "-pix_fmt",
          "nv12",
        ],
        source,
      };
    case "h264_nvenc":
      // nvenc uses -cq on roughly the same scale as crf.
      return {
        encoder,
        encoderArgs: [
          "-c:v",
          "h264_nvenc",
          "-cq",
          String(crf),
          "-preset",
          "p4",
          "-pix_fmt",
          "yuv420p",
        ],
        source,
      };
    case "libx264":
    default:
      // Fallback. veryfast instead of medium — substantial speed
      // win for video content where the input has already lost
      // bits via JPEG-92 capture; medium can't recover what's
      // already gone.
      return {
        encoder: "libx264",
        encoderArgs: [
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          String(crf),
          "-pix_fmt",
          "yuv420p",
        ],
        source,
      };
  }
}

/** Probe ffmpeg for the set of encoders it has compiled in. Returns
 *  a Set of encoder names (third column of `ffmpeg -encoders` table
 *  output). Throws if ffmpeg isn't available or the probe fails. */
function listFfmpegEncoders(): Promise<Set<string>> {
  return new Promise((resolve, reject) => {
    const p = spawn(
      "ffmpeg",
      ["-hide_banner", "-encoders"],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    withKillOnAbort(p, { timeoutMs: 30_000 }); // probe should never take 30s
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d: Buffer) => {
      stdout += d.toString();
    });
    p.stderr.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    p.on("close", (code) => {
      if (code !== 0) {
        return reject(
          new Error(`ffmpeg -encoders exited ${code}: ${stderr.slice(-300)}`),
        );
      }
      resolve(parseEncoderOutput(stdout));
    });
    p.on("error", reject);
  });
}

/**
 * Phase 8 (m5) — Parse the encoder-name set out of `ffmpeg -encoders`
 * stdout. Split out as a pure function so it can be unit-tested without
 * spawning ffmpeg.
 *
 * The table format is:
 *   Encoders:
 *    V..... <name>   <description>
 * The standard build prints a `------` separator between the legend and
 * the rows; some builds (certain static / older / platform-specific
 * packages) omit it. Pre-m5 the parser gated row collection on that
 * separator and returned an EMPTY set on no-separator builds, which made
 * the worker fall back to slow libx264 forever with no log.
 *
 * Two-pass strategy:
 *   1. Primary pass — separator-gated (standard output format).
 *   2. Fallback pass — if the primary pass found nothing (no separator
 *      present), match every line unconditionally.
 *
 * The flag column is exactly six chars (`V.....`, `A.....`, `S.....`),
 * so the regex pins the first char to [VAS] and the next FIVE to
 * [.A-Z] — specific enough to avoid matching header/legend lines in the
 * ungated fallback pass.
 */
export function parseEncoderOutput(stdout: string): Set<string> {
  const result = new Set<string>();
  const lines = stdout.split("\n");

  // Primary pass: separator-gated (standard ffmpeg output format).
  let inTable = false;
  for (const line of lines) {
    if (line.includes("------")) {
      inTable = true;
      continue;
    }
    if (!inTable) continue;
    // Format: ` V..... <name> <description>`. Leading space, then the
    // exact 6-char flag (1 type char + 5 capability chars), then space,
    // then encoder name.
    const m = line.match(/^\s*[VAS][.A-Z]{5}\s+(\S+)/);
    if (m) result.add(m[1]);
  }

  // Fallback pass: if no separator was found (some ffmpeg builds omit
  // it), match all lines unconditionally. The {5} quantifier on the
  // capability chars is specific enough to avoid header false-positives.
  if (result.size === 0) {
    for (const line of lines) {
      const m = line.match(/^\s*[VAS][.A-Z]{5}\s+(\S+)/);
      if (m) result.add(m[1]);
    }
  }

  return result;
}

/** Check if /dev/dri exists. Used to gate auto-selection of
 *  h264_qsv on Linux — qsv is listed in ffmpeg -encoders even when
 *  the device passthrough isn't set up, but the encode init will
 *  fail. We avoid that failure mode in auto-detection. The override
 *  path doesn't apply this check (operator asked for qsv, they get
 *  the specific failure if /dev/dri is missing). */
async function devDriExists(): Promise<boolean> {
  try {
    await fs.access("/dev/dri");
    return true;
  } catch {
    return false;
  }
}

/**
 * Captured by `muxFramesToMp4` when TIMING_ENABLED. Surfaced to the
 * caller via `MuxArgs.timingOut` (an out-param the caller passes in
 * empty and reads back after the call). Phase 0 hands these numbers
 * up to `exportReel.ts` for inclusion in the unified `[summary]`
 * line; when timing is disabled the structure stays empty.
 */
export interface MuxTimingSnapshot {
  /** Wall-clock ms for the audio-extract ffmpeg pass (Pass 1).
   *  0 when masterVideoUrl is null (no audio extract runs). */
  extractAudioMs: number;
  /** Wall-clock ms for the video-encode ffmpeg pass (Pass 2). */
  encodeMs: number;
  /** ffmpeg's self-reported `fps=` from the FINAL progress line of
   *  the encode pass. Cross-validates `encodeMs / frameCount`
   *  against the encoder's own throughput estimate. NaN if no
   *  progress line was emitted (very short reels). */
  ffmpegFps: number;
}

export interface MuxArgs {
  framesDir: string;
  /** ffmpeg-style pattern, e.g. "%06d.png". */
  framePattern: string;
  /** URL or local path of the master video to extract audio from.
   *  null/undefined means silent export. */
  masterVideoUrl: string | null;
  outputPath: string;
  fps: number;
  /** Clip audio to this many seconds (in case master is longer). */
  durationSec: number;
  /** Phase 8 (M9) — Actual number of frames captured. When provided,
   *  audio is clipped to frameCount/fps (the true video length) rather
   *  than durationSec, preventing A/V desync under frame-count
   *  undershoot. The video stream is exactly frameCount/fps long because
   *  ffmpeg encodes exactly frameCount frames; with `-shortest` an audio
   *  stream clipped to a longer durationSec would otherwise drag the cut
   *  point, or (when the capture undershoots durationSec*fps by the ~5%
   *  staging tolerance) the shorter video would trim the audio tail. */
  frameCount?: number;
  /** x264 CRF. 18-23 is the useful range; 20 is visually transparent. */
  crf: number;
  log?: (msg: string) => void;
  /** v0.36-phase-B7 — Optional out-param. When provided AND
   *  EXPORT_TIMING_LOG=1, the function populates this with phase
   *  wall-clock and ffmpeg's self-reported fps. Caller passes in a
   *  fresh `{ extractAudioMs: 0, encodeMs: 0, ffmpegFps: NaN }` and
   *  reads back after the call. When TIMING is disabled OR the
   *  caller omits this field, the function does no extra work
   *  beyond two cheap branch checks. */
  timingOut?: MuxTimingSnapshot;
  /** When provided, SIGKILL any in-flight ffmpeg spawn when this fires. */
  signal?: AbortSignal;
  /** v0.38-phase-6 (req #33, part 2) — Sound effects to mix into the
   *  final audio. Each entry's `path` is an ALREADY-VALIDATED, staged
   *  absolute path (the caller resolved it against the per-job stage
   *  dir after assertSfxManifestSafe gated the wire manifest). `startSec`
   *  is the absolute reel-time onset; `gainDb` an optional unity-relative
   *  gain. Empty / undefined ⇒ no SFX (existing audio path is unchanged,
   *  zero regression risk). */
  sfxEntries?: Array<{ path: string; startSec: number; gainDb?: number }>;
  /** Per-job id used to name the extracted audio temp file (audio-<jobId>.m4a)
   *  so concurrent jobs do not collide on the shared "audio.m4a" path. */
  jobId?: string;
  /** Overrides the internal runFfmpeg spawn for unit tests. Do NOT use in
   *  production code. Defaults to the module-internal runFfmpeg. */
  _runFfmpegFn?: (
    args: string[],
    log: (msg: string) => void,
    progressOut?: { lastProgressLine: string },
    signal?: AbortSignal,
  ) => Promise<void>;
}

/**
 * Phase 8 (M9) — Compute the duration (seconds) to clip extracted audio
 * to. The encoded video stream is exactly `frameCount / fps` long (ffmpeg
 * writes exactly `frameCount` frames at constant `fps`), so when the
 * caller knows the real captured frame count we clip audio to that same
 * length and the two streams end at the same instant. Falls back to
 * `durationSec` when `frameCount` is undefined (smoke fixtures / legacy
 * callers that never captured a frame count).
 */
export function computeAudioDurationSec(
  frameCount: number | undefined,
  fps: number,
  durationSec: number,
): number {
  return frameCount !== undefined ? frameCount / fps : durationSec;
}

/**
 * v0.38-phase-6 (req #33, part 2) — Build the `-filter_complex` graph
 * that delays each SFX to its onset and mixes it onto the final audio
 * track. PURE: strings-in / strings-out, no filesystem, no ffmpeg, no
 * async — which is exactly what lets `tests/sfxExportMix.smoke.mjs`
 * exercise it directly without spawning anything.
 *
 * Input-index contract (matches the order muxFramesToMp4 pushes `-i`):
 *   [0]   = frame sequence (video)
 *   [1]   = master audio          (present iff `haveAudio`)
 *   [2..] = SFX files, in `sfxEntries` order   (when `haveAudio`)
 *   [1..] = SFX files, in `sfxEntries` order   (when NOT `haveAudio`)
 *
 * Per SFX i (ffmpeg input index = haveAudio ? 2+i : 1+i):
 *   [<idx>:a]adelay=<ms>|<ms>[sfx<i>]                       (gain unity)
 *   [<idx>:a]volume=<g>dB,adelay=<ms>|<ms>[sfx<i>]          (gain ≠ 0)
 * where ms = round(startSec*1000). The two-channel `adelay=ms|ms` covers
 * stereo; mono SFX still delay correctly (ffmpeg ignores the extra pad).
 *
 * Mix inputs:
 *   haveAudio  → [1:a] + every [sfx<i>]
 *   !haveAudio → an explicit silence source [sil] (aevalsrc=0:d=<dur>)
 *                + every [sfx<i>]
 *
 * The silence source is NOT optional polish: with no master audio, a
 * single short SFX would otherwise make the amix output (duration=longest)
 * shorter than the video, and the outer `-shortest` would then truncate
 * the WHOLE video to that SFX's end. The silence floor pins the audio
 * track to the video length so `-shortest` clips to video, not to a SFX.
 * (Verified empirically — see the phase-6 report's A/V-length section.)
 *
 * `amix=...:duration=longest:normalize=0` keeps trailing SFX from being
 * clipped by the combiner and preserves each branch's individual gain
 * (no auto-attenuation across inputs).
 *
 * Returns `null` for an empty list so the caller keeps the pre-phase-6
 * audio path verbatim.
 */
export function buildSfxFilterGraph(
  sfxEntries: Array<{ startSec: number; gainDb?: number }>,
  haveAudio: boolean,
  durationSec: number,
): { filterComplex: string; audioMapArg: string } | null {
  if (sfxEntries.length === 0) return null;

  // Normalize every amix input to 44.1 kHz stereo so link parameters match
  // regardless of whether master footage is 48 kHz stereo and SFX are 44.1 kHz mono.
  const AFMT = "aformat=sample_rates=44100:channel_layouts=stereo";

  const chains: string[] = [];
  const mixLabels: string[] = [];

  // No master audio → an explicit silence bed the length of the video,
  // so the mixed track can never come out shorter than the frames.
  if (!haveAudio) {
    chains.push(`aevalsrc=0:channel_layout=stereo:sample_rate=44100:d=${durationSec}[sil]`);
    mixLabels.push("[sil]");
  } else {
    chains.push(`[1:a]${AFMT}[ma]`);
    mixLabels.push("[ma]");
  }

  sfxEntries.forEach((entry, i) => {
    const inputIdx = haveAudio ? 2 + i : 1 + i;
    const startMs = Math.round(entry.startSec * 1000);
    const label = `[sfx${i}]`;
    // Only apply a volume filter when a non-zero, defined gain is given.
    const hasGain =
      typeof entry.gainDb === "number" &&
      Number.isFinite(entry.gainDb) &&
      entry.gainDb !== 0;
    const head = hasGain
      ? `[${inputIdx}:a]${AFMT},volume=${entry.gainDb}dB,adelay=${startMs}|${startMs}`
      : `[${inputIdx}:a]${AFMT},adelay=${startMs}|${startMs}`;
    chains.push(`${head}${label}`);
    mixLabels.push(label);
  });

  const amixInputs = mixLabels.length;
  chains.push(
    `${mixLabels.join("")}amix=inputs=${amixInputs}:duration=longest:normalize=0[amixout]`,
  );
  chains.push(`[amixout]alimiter=limit=0.98[aout]`);

  return { filterComplex: chains.join(";"), audioMapArg: "[aout]" };
}

/** Compute the path for the per-job extracted audio temp file.
 *  When jobId is provided, the filename is audio-<jobId>.m4a so concurrent
 *  jobs do not share a path. Falls back to audio.m4a for callers that do
 *  not supply a jobId (backward compatible). */
export function audioFilename(outputPath: string, jobId?: string): string {
  const dir = path.dirname(outputPath);
  const name = jobId ? `audio-${jobId}.m4a` : "audio.m4a";
  return path.join(dir, name);
}

export async function muxFramesToMp4(args: MuxArgs): Promise<void> {
  const log = args.log ?? (() => {});
  const runFfmpegFn = args._runFfmpegFn ?? runFfmpeg;
  // The video stream is exactly frameCount/fps long. Clip audio to the
  // same duration so A/V ends are aligned; falls back to durationSec when
  // frameCount is not provided. See computeAudioDurationSec.
  const audioDurationSec = computeAudioDurationSec(
    args.frameCount,
    args.fps,
    args.durationSec,
  );
  const audioPath = audioFilename(args.outputPath, args.jobId);

  // ── Pass 1: extract audio (if any) ───────────────────────────────
  // SECURITY (M3): args.masterVideoUrl is pre-validated at the HTTP edge
  // by assertMasterVideoUrlSafe (index.ts POST /jobs). By the time it
  // reaches this ffmpeg `-i`, it is guaranteed to be either a local path
  // inside workRoot or an allowlisted http(s) origin — never file:, data:,
  // rtmp:, or an arbitrary SSRF target. Do NOT add URL validation here;
  // the boundary lives in validation.ts, not in mux.
  let haveAudio = false;
  if (args.masterVideoUrl) {
    log(`extract audio: ${args.masterVideoUrl}`);
    const tExtractStart = TIMING_ENABLED ? performance.now() : 0;
    try {
      await runFfmpegFn(
        [
          "-y",
          "-hide_banner",
          "-loglevel",
          "warning",
          "-i",
          args.masterVideoUrl,
          "-vn",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-t",
          String(audioDurationSec),
          audioPath,
        ],
        log,
        undefined,
        args.signal,
      );
      haveAudio = true;
    } catch (err) {
      // v0.36-phase-B10.3 — audio extract failure is now a loud
      // warning. Pre-B10.3 this was a single-line info log that
      // was easy to miss in the deploy output, which contributed
      // to Prem's "no audio" symptom on a 470 MB master taking a
      // full deploy + visual check to surface. The export still
      // completes (silent), but the operator now has an
      // unambiguous signal in the worker log that something is
      // wrong with master.mp4 — almost always either a truncated
      // upload (B10.3 also adds streaming + 413 on truncate to
      // prevent that) or a malformed source file.
      await fs.unlink(audioPath).catch(() => {}); // Clean up any partial audio file
      log(
        "════════════════════════════════════════════════════════════",
      );
      log(
        `AUDIO EXTRACT FAILED — export will be SILENT. ` +
          `ffmpeg error: ${(err as Error).message}`,
      );
      log(
        `Master video: ${args.masterVideoUrl}. ` +
          `Likely causes: (1) truncated upload (multipart fileSize limit hit), ` +
          `(2) master.mp4 corrupt or missing, ` +
          `(3) ffmpeg lacks AAC encoder (rare on Homebrew / official builds).`,
      );
      log(
        "════════════════════════════════════════════════════════════",
      );
      haveAudio = false;
    }
    if (TIMING_ENABLED && args.timingOut) {
      args.timingOut.extractAudioMs = Math.round(performance.now() - tExtractStart);
    }
  }

  // ── Pass 2: encode frames + audio ────────────────────────────────
  const encodeArgs: string[] = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "warning",
    // Frame input. -framerate before -i sets input fps; without this
    // ffmpeg assumes 25 and your reel comes out the wrong duration.
    "-framerate",
    String(args.fps),
    "-i",
    path.join(args.framesDir, args.framePattern),
  ];

  // v0.36-phase-B9 fix-B5' — detect best available H.264 encoder
  // for this platform. Probe runs once (cached); subsequent calls
  // return the same config. Honours REELCHAIN_ENCODER env override.
  const encoderConfig = await detectEncoder(args.crf, log);

  if (haveAudio) {
    encodeArgs.push("-i", audioPath);
  }

  // v0.38-phase-6 (req #33, part 2) — Sound-effects mixing. Add each
  // staged SFX as an additional `-i` input, in order, so the filter
  // graph's [2+i:a] / [1+i:a] references line up. The paths here are
  // pre-validated, staged absolute paths supplied by the caller
  // (exportReel resolves them against the per-job stage dir AFTER
  // assertSfxManifestSafe gated the wire manifest) — never raw
  // user-supplied strings. See the M3 security note on the Pass-1
  // `-i` above; the same boundary discipline applies here.
  const sfxEntries = args.sfxEntries ?? [];
  const sfxGraph =
    sfxEntries.length > 0
      ? buildSfxFilterGraph(
          sfxEntries.map((e) => ({ startSec: e.startSec, gainDb: e.gainDb })),
          haveAudio,
          // Pin the no-master silence bed to the true video length so
          // `-shortest` clips to video, not to a trailing SFX.
          audioDurationSec,
        )
      : null;
  if (sfxGraph) {
    for (const e of sfxEntries) {
      encodeArgs.push("-i", e.path);
    }
    log(
      `mixing ${sfxEntries.length} sfx (haveAudio=${haveAudio}) → ${sfxGraph.filterComplex}`,
    );
  }

  // v0.36-phase-B10.5 — BT.601→BT.709 matrix + PC→TV range conversion.
  //
  // Source JPEGs (page.screenshot output) are JFIF by spec: BT.601
  // matrix, full (PC) range. Pre-B10.5 the encode chain wrote these
  // samples to libx264 / videotoolbox / nvenc / qsv with only a
  // -pix_fmt yuv420p declaration. That converted the RANGE (PC→TV
  // via pix_fmt change) but left the MATRIX untouched — output mp4
  // ended up with BT.601-encoded YUV samples and NO colorspace tag.
  //
  // Downstream players (clideo, Instagram, browser <video>, every
  // major mobile player) apply a resolution heuristic when no
  // colorspace tag is present: ≥720p assumed BT.709, <720p assumed
  // BT.601. Reelchain exports at 1080×1920 → players assume BT.709
  // → apply BT.709 matrix to samples that were actually BT.601 →
  // small but visible warm-skin / over-saturated shift on skin
  // tones and primaries. Prem observed exactly this on the B10.4
  // export vs source comparison.
  //
  // The fix is two-piece, both on the OUTPUT side (NOT in the
  // master frame pre-extraction filter chain — writing BT.709 YUV
  // into a JFIF JPEG would make things worse, not better: JFIF
  // spec says decoders interpret YCbCr samples as BT.601, so the
  // matrix conversion has to happen AFTER the screenshot, here on
  // the encoder side):
  //
  //   1. -vf scale=in_color_matrix=bt601:out_color_matrix=bt709:
  //      in_range=pc:out_range=tv runs through libswscale before
  //      the encoder, converting JPEG-native BT.601-pc samples to
  //      BT.709-tv samples. Negligible CPU cost (one libswscale
  //      pass per frame, much cheaper than the libx264 encode
  //      itself).
  //
  //   2. -color_primaries bt709 -color_trc bt709 -colorspace bt709
  //      -color_range tv after the encoder args tag the output mp4
  //      with the BT.709 metadata in the 'colr' atom. Now no
  //      player has to guess: the file says BT.709-tv, and the
  //      samples ARE BT.709-tv. Consistent rendering across
  //      players.
  //
  // The transform is mathematically lossless for the colour
  // primaries that overlap (most of sRGB gamut for typical
  // content); the BT.601→BT.709 matrix differs only in the green
  // primary's exact position, so the worst-case per-channel error
  // is ≤ 3% on highly saturated greens. For phone-captured reel
  // content (skin tones, indoor lighting, jewellery, fabric)
  // perceptual difference is below the JPEG-92 quantization
  // floor — invisible.
  //
  // v0.36-phase-B10.7 — REVISED from B10.5: switched output range
  // from TV (16-235) to PC (0-255).
  //
  // B10.5's original choice of out_range=tv was standards-correct
  // (BT.709 broadcast spec is TV range). Empirically, the actual
  // playback environment for Reelchain exports — clideo, Instagram,
  // browser <video>, mobile players — does NOT apply the implicit
  // 16-235 → 0-255 range expansion that broadcast-aware players do.
  // The TV-range encoded samples display directly as 16-235 on the
  // viewer's full-range RGB screen, producing a visible fade
  // specifically on the master video portion (skin tones lose
  // saturation, contrast compresses). Other rendered content (caption
  // overlays, AI illustrations) survives the range compression
  // because their colors sit at chroma extremes — pure saturated
  // yellow, deep brand red, dark text — that don't show the ~12%
  // chroma compression visibly. Prem's 470 MB iPhone HEVC reel
  // export side-by-side with the source on clideo shows this
  // clearly: faded master, normal-saturated everything else.
  //
  // PC range output keeps the full 0-255 chroma range. Output mp4
  // tags as BT.709-pc; viewers display directly without expansion;
  // colors match the source.
  //
  // Note this runs BEFORE the encoder args because -vf is a per-
  // output-stream filter and ffmpeg's arg parser binds it to the
  // next output. The encoder args + their -pix_fmt come AFTER and
  // operate on the post-filter samples.
  encodeArgs.push(
    "-vf",
    "scale=in_color_matrix=bt601:out_color_matrix=bt709:in_range=pc:out_range=pc",
  );

  // v0.38-phase-6 (req #33, part 2) — SFX filter graph + explicit maps.
  //
  // The `-vf` above is a SIMPLE per-output-stream filter; `-filter_complex`
  // below defines a separate audio-only graph producing [aout]. They
  // operate on different output streams (video vs audio) so they coexist
  // — verified against ffmpeg 8.x. Because a complex graph forces manual
  // stream selection for the streams it feeds, we map BOTH outputs
  // explicitly: video stays input 0 (so `-vf` still applies to it), audio
  // becomes the mixed [aout]. Replacing the implicit `-map 0:a` (which
  // ffmpeg would otherwise auto-select) is exactly the point — [aout]
  // carries the master audio already.
  //
  // No SFX ⇒ this block is skipped entirely and the audio path below
  // stays on the pre-phase-6 auto-selection behaviour (zero regression).
  if (sfxGraph) {
    encodeArgs.push("-filter_complex", sfxGraph.filterComplex);
    encodeArgs.push("-map", "0:v", "-map", sfxGraph.audioMapArg);
  }

  // Encoder-specific args (includes -pix_fmt for the chosen
  // encoder — videotoolbox/nvenc want yuv420p, qsv wants nv12).
  encodeArgs.push(...encoderConfig.encoderArgs);

  // v0.36-phase-B10.7 — explicit BT.709 + PC-range colorspace tags
  // on the encoded output stream. Mirrors the -vf conversion above.
  // libx264 / hw encoders write these into the mp4's 'colr' atom
  // so downstream players don't fall back to the resolution
  // heuristic. The tags MUST match what the -vf above actually
  // produced; if you change one, change the other. (B10.5 wrote
  // -color_range tv to match its TV-range filter chain; B10.7 flips
  // both to pc.)
  encodeArgs.push(
    "-color_primaries",
    "bt709",
    "-color_trc",
    "bt709",
    "-colorspace",
    "bt709",
    "-color_range",
    "pc",
  );

  encodeArgs.push(
    // Move moov atom to the front for streamable / progressive download.
    "-movflags",
    "+faststart",
    // Explicit output fps in case input fps inference disagrees with us.
    "-r",
    String(args.fps),
  );

  // v0.38-phase-6 — encode an audio track whenever we have ANY audio:
  // master audio OR a SFX mix (which, with no master, is a silence bed
  // + the SFX). `-shortest` clips the output to the video length; the
  // SFX graph's `duration=longest` amix + silence floor guarantee the
  // mixed audio is never shorter than the video, so `-shortest` always
  // clips to video, not to a trailing/short SFX.
  const haveAudioOutput = haveAudio || sfxGraph !== null;
  if (haveAudioOutput) {
    encodeArgs.push("-c:a", "aac", "-b:a", "192k", "-shortest");
  }

  encodeArgs.push(args.outputPath);

  log(`encoding mp4 with ${encoderConfig.encoder}`);
  const tEncodeStart = TIMING_ENABLED ? performance.now() : 0;
  // v0.36-phase-B7 — Phase 0 instrumentation. Capture the LAST
  // progress line ffmpeg emits (the matching `^(frame|size|time|
  // bitrate|speed)=` pattern that the runFfmpeg log filter at line
  // ~155 suppresses by default). The fps= field in that line is
  // ffmpeg's own throughput measurement and is used as a cross-check
  // against our wall-clock numbers in the [summary] aggregation.
  //
  // We pass an out-param object into runFfmpeg so it can record
  // the line without changing the existing log-filtering behaviour.
  const encodeProgress: { lastProgressLine: string } = { lastProgressLine: "" };
  try {
    await runFfmpegFn(encodeArgs, log, TIMING_ENABLED ? encodeProgress : undefined, args.signal);
    if (TIMING_ENABLED && args.timingOut) {
      args.timingOut.encodeMs = Math.round(performance.now() - tEncodeStart);
      args.timingOut.ffmpegFps = parseFfmpegFpsFromProgress(
        encodeProgress.lastProgressLine,
      );
      log(
        `[timing] mux extractAudioMs=${args.timingOut.extractAudioMs} ` +
          `encodeMs=${args.timingOut.encodeMs} ` +
          `ffmpeg.fps=${Number.isFinite(args.timingOut.ffmpegFps) ? args.timingOut.ffmpegFps.toFixed(1) : "n/a"}`,
      );
    }
  } catch (encodeErr) {
    // Clean up the partial/empty output file before propagating the error.
    // Prevents accumulation of failed-encode artifacts in outputDir.
    await fs.unlink(args.outputPath).catch(() => {});
    throw encodeErr;
  } finally {
    // Always unlink the extracted audio temp file — whether the encode
    // succeeded or failed. Previously ran only in the success branch.
    if (haveAudio) {
      await fs.unlink(audioPath).catch(() => {});
    }
  }
}

function runFfmpeg(
  args: string[],
  log: (msg: string) => void,
  /** v0.36-phase-B7 — Optional out-param. When provided, the LAST
   *  matching `^(frame|size|time|bitrate|speed)=` line ffmpeg
   *  emitted on stderr is stored in `lastProgressLine`. The line
   *  is still suppressed from `log` as it always was — this is a
   *  parallel capture path, not a behavioural change to logging. */
  progressOut?: { lastProgressLine: string },
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    withKillOnAbort(p, { timeoutMs: config.ffmpegTimeoutMs, signal });
    let stderr = "";
    p.stderr.on("data", (d: Buffer) => {
      const s = d.toString();
      stderr += s;
      // ffmpeg writes progress + warnings to stderr; surface only lines
      // that look like genuine warnings/errors, not the per-frame spam.
      for (const line of s.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (/^(frame|size|time|bitrate|speed)=/.test(trimmed)) {
          // v0.36-phase-B7 — capture for timing aggregator, still
          // skip from the surfaced log to preserve old behaviour.
          if (progressOut) progressOut.lastProgressLine = trimmed;
          continue;
        }
        log(`[ffmpeg] ${trimmed}`);
      }
    });
    p.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-500)}`));
    });
    p.on("error", reject);
  });
}

/**
 * Parse the `fps=` field from a ffmpeg progress line. Lines look like:
 *
 *   frame= 1234 fps= 87 q=23.0 size=    5120kB time=00:00:41.13 bitrate=...
 *
 * Returns NaN if the line is empty, malformed, or has no `fps=` field.
 * Tolerant of whitespace between `fps=` and the number (ffmpeg
 * pads-aligns its output to a fixed column width, so `fps=  4` is
 * normal at slow encode rates).
 */
function parseFfmpegFpsFromProgress(line: string): number {
  if (!line) return NaN;
  const m = line.match(/\bfps\s*=\s*([\d.]+)/);
  if (!m) return NaN;
  const n = parseFloat(m[1]);
  return Number.isFinite(n) ? n : NaN;
}
