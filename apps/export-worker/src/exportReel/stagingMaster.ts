// apps/export-worker/src/exportReel/stagingMaster.ts
//
// v0.38-phaseC1 — extracted from exportReel.ts. Concern: every step
// that touches the staged master video — copy from upload landing
// dir, ffprobe pre-flight, codec/container normalize, JPEG frame
// pre-extract, and the HTML surgery that converts `<video id="master">`
// + master-clone panes into `<img>` elements driven by the page hook.
//
// No sibling imports. Imports node builtins, ../types.js, and uses
// a private FRAME_PAD constant (= 6) for the per-frame filename
// padding the pre-extract path emits and the URL list consumes.
//
// Public surface is the `stageMaster()` composer. The probe /
// normalize / pre-extract helpers are exported too because some
// smoke tests reach for them directly.

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { parse, serialize } from "parse5";
import type { InternalExportJob } from "../types.js";
import { config } from "../config.js";
import { withKillOnAbort } from "../spawn.js";

import {
  addClass,
  findFirstElement,
  getAttr,
  hasClass,
  makeElement,
  replaceElement,
  setAttr,
  walkElements,
  type Element,
} from "./parse5Helpers.js";

// Local copy of the frame-name pad. Same value as the orchestrator's
// FRAME_PAD; kept local here to avoid a shared-constants module just
// for one integer. Pre-extract writes %06d.jpg files; the URL list
// emitted to the page mirrors that padding. Changing this value
// without also updating frameLoop.ts's matching constant would
// produce broken master-frame URLs.
const FRAME_PAD = 6;

// ════════════════════════════════════════════════════════════════
// v0.36-phase-B10.5 — ffprobe-based pre-flight validation of the
//                     staged master.mp4
// ════════════════════════════════════════════════════════════════
//
// What this catches that B10.3 didn't:
//
// B10.3 added a multipart truncation guard (`part.file.truncated`)
// that fires when @fastify/multipart hits its `fileSize` limit and
// cuts the upload short. That guard works for the in-process case.
//
// But there are three other truncation paths it can't see:
//
//   (a) Reverse-proxy / load-balancer body-size limits that sit in
//       front of the worker (nginx `client_max_body_size`, Caddy's
//       `request_body`, AWS ALB request size cap). The proxy
//       closes the body stream cleanly at its limit; busboy reads
//       all available bytes, sees a normal EOF, never sets
//       `part.file.truncated`.
//
//   (b) Mid-upload TCP RST / client abort. The browser drops the
//       connection halfway. Node's request stream ends; busboy
//       finishes parsing whatever it has; truncated flag stays
//       false. The half-written master.mp4 sits on disk looking
//       superficially valid.
//
//   (c) Docker overlay-network MTU drops or NAS-level filesystem
//       short-writes. Rare but observed on NAS-class hardware
//       under load.
//
// In all three cases the worker proceeds with a corrupt master.mp4.
// ffmpeg pre-extract either (i) errors at the corruption point and
// the 95% frame-count assertion trips → fallback to legacy <video>
// (which also can't load the same corrupt file), or (ii) decodes
// just the first I-frame and exits 0, producing exactly 1 JPEG —
// the B10.3 95% check catches it but the fallback still can't
// recover. Either way the user sees a one-frame export.
//
// `probeStagedMaster` runs `ffprobe -show_format -show_streams` on
// the staged file BEFORE pre-extract spends any wall-clock. Three
// checks:
//
//   1. ffprobe parses the file. If the moov atom is missing or
//      corrupt, ffprobe exits non-zero — that's a hard failure
//      signal we can act on.
//
//   2. The file declares at least one video stream with codec_type
//      === "video". A 0-stream or audio-only file isn't a master.
//
//   3. ffprobe's `format.duration` matches `expectedDurationSec`
//      within a loose 50% tolerance. Loose because legitimate
//      authored cases exist where the master is shorter than the
//      reel (background music outlasts the visual), but a 470 MB
//      truncated file would typically report a duration far below
//      what its size implies. The 50% threshold catches the
//      catastrophic case without false-positiving on authored
//      shorter-master reels.
//
// On any failure: throw with a clear, operator-actionable message.
// The throw propagates OUTSIDE the per-job pre-extract fallback
// (this runs before that block) — the job fails fast with a
// failedReason the web app surfaces to the user, rather than
// running for minutes to produce a broken export.
//
// Returns a compact summary object the caller can log.
export type MasterProbeResult = {
  diskSizeBytes: number;
  formatDuration: number;
  videoCodec: string | null;
  videoWidth: number | null;
  videoHeight: number | null;
  colorRange: string | null;
  colorSpace: string | null;
  // v0.36-phase-B10.8 — HDR detection inputs. Captured from the same
  // ffprobe JSON the existing fields use; consumed by isHDRSource()
  // for the conditional tonemap branch in normalizeStagedMaster.
  colorTransfer: string | null;
  colorPrimaries: string | null;
  pixFmt: string | null;
  videoProfile: string | null;
  // v0.36-phase-B10.9 — short-circuit gate hardening inputs.
  //  - rFrameRate / avgFrameRate: parsed by parseRational() in the
  //    normalize fast-path so isCFR can reject variable-frame-rate
  //    sources (pre-extract's `-vf fps=N` assumes CFR and produces
  //    uneven master timing on VFR input).
  //  - formatName: ffprobe's authoritative container identifier
  //    (e.g. "mov,mp4,m4a,3gp,3g2,mj2"). Replaces the extension-
  //    based check that misfires when AssembleStep's multipart
  //    upload writes raw .mov bytes to a file hard-named master.mp4.
  rFrameRate: string | null;
  avgFrameRate: string | null;
  formatName: string | null;
};

// v0.36-phase-B10.8 — HDR detection. Any one of these signals is
// enough to treat the source as HDR for the tonemap branch.
//
//  - pixFmt yuv420p10le (or any *p10*) = 10-bit, almost always HDR
//    in iPhone/Android camera output
//  - colorTransfer smpte2084 = PQ (Dolby Vision, HDR10, HDR10+)
//  - colorTransfer arib-std-b67 = HLG (BBC/NHK broadcast HDR)
//  - colorPrimaries bt2020 = wide gamut (HDR always uses BT.2020)
//
// Null/unknown on all four = treat as SDR. False negative on a
// mislabeled HDR source is preferable to a false positive that
// tonemaps a correctly-tagged SDR file (which produces a different
// fade — washed-out lows). Defined at module scope so both
// probeStagedMaster's success log and normalizeStagedMaster's
// filter-chain branch can call it.
export function isHDRSource(probe: MasterProbeResult): boolean {
  if (probe.pixFmt && /p10/i.test(probe.pixFmt)) return true;
  if (probe.colorTransfer === "smpte2084") return true;
  if (probe.colorTransfer === "arib-std-b67") return true;
  if (probe.colorPrimaries === "bt2020") return true;
  return false;
}

// v0.36-phase-B10.9 — parse ffprobe's rational frame-rate strings.
// Inputs are typically "30000/1001" (NTSC 29.97), "30/1" (CFR 30),
// "60000/1001" (NTSC 59.94), or "0/0" for streams ffprobe can't
// determine the rate of. Returns the float fps, or null on any
// malformed/zero-denominator input (caller treats null as "unknown,
// assume CFR" — safe default since the alternative is to transcode
// every file with a parse-resistant rate).
export function parseRational(s: string | null): number | null {
  if (!s) return null;
  const parts = s.split("/");
  if (parts.length !== 2) return null;
  const num = Number(parts[0]);
  const den = Number(parts[1]);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
  return num / den;
}

export async function probeStagedMaster(
  masterPath: string,
  expectedDurationSec: number,
  log: (msg: string) => void,
  signal?: AbortSignal,
): Promise<MasterProbeResult> {
  // On-disk size first — independent of ffprobe, useful even when
  // ffprobe fails. Log it unconditionally so the operator can spot
  // upstream-truncation cases where the byte count itself is
  // suspicious (e.g. browser reported uploading 470 MB but the file
  // on disk is 23 MB).
  let diskSizeBytes = 0;
  try {
    const st = await fs.stat(masterPath);
    diskSizeBytes = st.size;
  } catch (err) {
    throw new Error(
      `pre-flight: cannot stat staged master at ${masterPath}: ${(err as Error).message}. ` +
        "The master upload either failed entirely or was wiped before pre-flight ran.",
    );
  }
  log(
    `B10.5 pre-flight: staged master.mp4 size=${diskSizeBytes} bytes ` +
      `(${(diskSizeBytes / (1024 * 1024)).toFixed(1)} MB)`,
  );

  // ffprobe with -print_format json gives us a structured response
  // that survives ffmpeg version drift better than parsing free-
  // form stderr. -loglevel error keeps stderr quiet on success;
  // any error message we DO get is signal, not noise.
  const probeArgs = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    masterPath,
  ];

  const probeOut = await new Promise<{ stdout: string; stderr: string; code: number }>(
    (resolve, reject) => {
      const child = spawn("ffprobe", probeArgs, { stdio: ["ignore", "pipe", "pipe"] });
      withKillOnAbort(child, { timeoutMs: config.ffmpegTimeoutMs, signal });
      let stdout = "";
      let stderr = "";
      child.stdout?.on("data", (chunk: Buffer) => {
        stdout += chunk.toString("utf8");
        // Defensive cap — a well-formed mp4 metadata JSON is small
        // (low single-digit KB even with all streams). >1 MB
        // indicates something unusual; stop accumulating to avoid
        // pathological RAM use.
        if (stdout.length > 1024 * 1024) {
          stdout = stdout.slice(0, 1024 * 1024);
        }
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
        if (stderr.length > 4096) {
          stderr = stderr.slice(-4096);
        }
      });
      child.on("error", (err) => reject(err));
      child.on("close", (code) => resolve({ stdout, stderr, code: code ?? 1 }));
    },
  );

  if (probeOut.code !== 0) {
    // Loud bracketed log so it stands out alongside the other
    // B10.x diagnostic blocks (audio-fail, frame-count-fail,
    // player-version warn).
    log("════════════════════════════════════════════════════════════");
    log(
      `B10.5 PRE-FLIGHT FAILED — ffprobe could not parse the staged master.mp4. ` +
        `exit=${probeOut.code}. stderr tail: ${probeOut.stderr.trim().slice(-512)}`,
    );
    log(
      `On-disk size: ${diskSizeBytes} bytes. ` +
        `Likely causes: (1) upstream truncation by reverse proxy / load balancer ` +
        `(check client_max_body_size on nginx or the equivalent), ` +
        `(2) browser aborted upload mid-stream (network blip / tab close), ` +
        `(3) master file genuinely corrupt at the source.`,
    );
    log("════════════════════════════════════════════════════════════");
    throw new Error(
      `pre-flight: ffprobe rejected the staged master (exit ${probeOut.code}). ` +
        `Master is corrupt or upstream-truncated. ` +
        `On-disk size ${diskSizeBytes} bytes.`,
    );
  }

  let probeJson: {
    format?: {
      duration?: string;
      size?: string;
      nb_streams?: number;
      // v0.36-phase-B10.9 — container identifier, e.g.
      // "mov,mp4,m4a,3gp,3g2,mj2" for MP4-family files. Authoritative
      // replacement for extension-based container detection.
      format_name?: string;
    };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      color_range?: string;
      color_space?: string;
      // v0.36-phase-B10.8 — capture HDR-detection fields. All four are
      // optional in ffprobe JSON output (HEVC always writes them;
      // older H.264 may omit). Null in MasterProbeResult is the safe
      // fallback the HDR detector treats as "unknown, assume SDR."
      color_transfer?: string;
      color_primaries?: string;
      pix_fmt?: string;
      profile?: string;
      // v0.36-phase-B10.9 — frame-rate rationals. Strings of the form
      // "30000/1001" or "30/1". CFR sources have r_frame_rate ≈
      // avg_frame_rate; VFR sources diverge. parseRational() handles
      // the math.
      r_frame_rate?: string;
      avg_frame_rate?: string;
    }>;
  };
  try {
    probeJson = JSON.parse(probeOut.stdout);
  } catch (err) {
    throw new Error(
      `pre-flight: ffprobe returned non-JSON output (${(err as Error).message}). ` +
        `Output head: ${probeOut.stdout.slice(0, 256)}`,
    );
  }

  const videoStream = (probeJson.streams || []).find(
    (s) => s.codec_type === "video",
  );
  if (!videoStream) {
    throw new Error(
      `pre-flight: staged master has no video stream. ` +
        `streams=${JSON.stringify(probeJson.streams || [])}. ` +
        `This is not a usable master — either the upload was audio-only or ` +
        `the multipart envelope assembled wrong on the worker.`,
    );
  }

  const formatDurationStr = probeJson.format?.duration ?? "0";
  const formatDuration = parseFloat(formatDurationStr);
  if (!Number.isFinite(formatDuration) || formatDuration <= 0) {
    throw new Error(
      `pre-flight: ffprobe reports format.duration=${formatDurationStr} ` +
        "(non-positive). Master file structure is valid enough to parse but " +
        "contains no playable timeline — almost certainly upstream truncation " +
        `that lost the moov atom mid-file. On-disk size ${diskSizeBytes} bytes.`,
    );
  }

  // Duration tolerance: ffprobe duration vs caller-supplied expected
  // (job.durationSec). Loose 50% threshold — see header comment for
  // why this isn't tighter. Catches catastrophic mismatch (1-frame
  // truncation: ffprobe reports ~0.03 s for a reel that wants 80 s,
  // ratio is 0.04%, fires). Doesn't false-positive on legitimate
  // shorter-master cases (background music outlasts visual: 30 s
  // master, 60 s reel, ratio 50%, just at the line).
  //
  // We only ENFORCE the lower bound (master shorter than expected).
  // Master LONGER than expected is fine — the export only uses the
  // first job.durationSec worth of frames; trailing master content
  // is dropped harmlessly.
  if (expectedDurationSec > 0) {
    const ratio = formatDuration / expectedDurationSec;
    if (ratio < 0.5) {
      log("════════════════════════════════════════════════════════════");
      log(
        `B10.5 PRE-FLIGHT FAILED — master duration is far below the reel duration.`,
      );
      log(
        `ffprobe-reported master duration: ${formatDuration.toFixed(2)} s. ` +
          `Reel expected duration: ${expectedDurationSec.toFixed(2)} s. ` +
          `Ratio: ${(ratio * 100).toFixed(1)}% (threshold: 50%).`,
      );
      log(
        `On-disk size: ${diskSizeBytes} bytes. ` +
          `Most likely upstream truncation that bypassed the multipart-level ` +
          `fileSize guard — check reverse-proxy / network-layer body limits.`,
      );
      log("════════════════════════════════════════════════════════════");
      throw new Error(
        `pre-flight: master duration ${formatDuration.toFixed(2)}s is less than ` +
          `50% of the reel duration ${expectedDurationSec.toFixed(2)}s (likely truncated upload).`,
      );
    }
  }

  // Format-size check (best-effort). ffprobe reports format.size in
  // bytes for container formats that carry it (mp4/mov do). If
  // present and reading lower than the on-disk size by a meaningful
  // margin, the file's structural metadata was written assuming a
  // larger payload than actually landed — another truncation
  // signature. Skip silently if format.size isn't reported.
  const formatSizeStr = probeJson.format?.size;
  if (formatSizeStr) {
    const formatSize = parseInt(formatSizeStr, 10);
    if (
      Number.isFinite(formatSize) &&
      formatSize > 0 &&
      // 5% slack to absorb mp4 header / index variations
      diskSizeBytes < formatSize * 0.95
    ) {
      log("════════════════════════════════════════════════════════════");
      log(
        `B10.5 PRE-FLIGHT FAILED — on-disk size is smaller than ffprobe expects.`,
      );
      log(
        `On-disk: ${diskSizeBytes} bytes. ffprobe format.size: ${formatSize} bytes. ` +
          `Delta: ${(((formatSize - diskSizeBytes) / formatSize) * 100).toFixed(1)}% smaller.`,
      );
      log(
        `This is a clear upstream-truncation signature — the file's index ` +
          `references payload bytes that aren't present on disk.`,
      );
      log("════════════════════════════════════════════════════════════");
      throw new Error(
        `pre-flight: on-disk master size ${diskSizeBytes} bytes is below ` +
          `ffprobe-declared format.size ${formatSize} bytes by more than 5% (truncated upload).`,
      );
    }
  }

  const result: MasterProbeResult = {
    diskSizeBytes,
    formatDuration,
    videoCodec: videoStream.codec_name ?? null,
    videoWidth: videoStream.width ?? null,
    videoHeight: videoStream.height ?? null,
    colorRange: videoStream.color_range ?? null,
    colorSpace: videoStream.color_space ?? null,
    // v0.36-phase-B10.8 — HDR detection inputs.
    colorTransfer: videoStream.color_transfer ?? null,
    colorPrimaries: videoStream.color_primaries ?? null,
    pixFmt: videoStream.pix_fmt ?? null,
    videoProfile: videoStream.profile ?? null,
    // v0.36-phase-B10.9 — short-circuit gate hardening inputs.
    rFrameRate: videoStream.r_frame_rate ?? null,
    avgFrameRate: videoStream.avg_frame_rate ?? null,
    formatName: probeJson.format?.format_name ?? null,
  };

  log(
    `B10.5 pre-flight OK: ` +
      `codec=${result.videoCodec} ` +
      `${result.videoWidth}×${result.videoHeight} ` +
      `duration=${result.formatDuration.toFixed(2)}s ` +
      `(expected ${expectedDurationSec.toFixed(2)}s, ratio ${(
        (result.formatDuration / expectedDurationSec) *
        100
      ).toFixed(0)}%) ` +
      `color_range=${result.colorRange ?? "unset"} ` +
      `color_space=${result.colorSpace ?? "unset"} ` +
      // v0.36-phase-B10.8 — HDR-detection breadcrumb. Operator sees
      // the same fields ffprobe-by-hand would surface, plus the
      // [HDR]/[SDR] verdict from isHDRSource() so future log scans
      // don't have to re-derive the detection logic.
      `pix_fmt=${result.pixFmt ?? "unset"} ` +
      `color_transfer=${result.colorTransfer ?? "unset"} ` +
      `color_primaries=${result.colorPrimaries ?? "unset"} ` +
      (isHDRSource(result) ? "[HDR]" : "[SDR]"),
  );
  return result;
}

// ════════════════════════════════════════════════════════════════
// v0.36-phase-B10.6 — codec/container normalization for the staged
//                     master.
// ════════════════════════════════════════════════════════════════
//
// What this catches that B10.5 didn't:
//
// B10.5's pre-flight validates that the staged file ISN'T truncated
// or structurally broken — but says nothing about whether Chromium
// can actually decode it. For an iPhone 15+ 4K recording (HEVC inside
// .mov, which is the default on the device unless Settings → Camera
// → Formats → Most Compatible is on), the pre-flight passes cleanly
// — ffprobe parses HEVC, reports valid duration, file size matches —
// but Chromium in a Linux container can't decode HEVC natively.
//
// Two failure paths this produces in the absence of B10.6:
//
//   (a) B10 fast path engages: pre-extract decodes HEVC via ffmpeg
//       (which has libavcodec HEVC support), surgery converts master
//       clones to <img>. The video side works because the JPEG
//       sequence is Chrome-compatible. BUT the audio extract pass
//       in mux.ts reads from the ORIGINAL upload path (job.master-
//       VideoUrl, not the staged file) and may stall or fail on the
//       4K HEVC source — Prem's reel__38_.mp4 shipped with no audio
//       stream at all (nb_streams: 1, video only).
//
//   (b) B10 fast path fails (disk pressure from 4K JPEG extract,
//       ffmpeg crash, etc.). Worker falls back to legacy <video>
//       path. Page master is still <video>, clones are still
//       <video>, both pointing at master.mov. Chrome can't decode
//       the HEVC source — every master pane renders BLACK across
//       the entire export. This is what reel__38_.mp4 shows: AI
//       illustration secondaries appear correctly, master pane is
//       solid black for all 80 seconds.
//
// The fix: between B10.5 pre-flight and B10 pre-extract, transcode
// the staged file to H.264 in MP4 with AAC audio whenever the input
// isn't already in that form. After this step the staged file is
// always master.mp4 with codecs that work in Chromium <video> AND
// are cheap for downstream ffmpeg passes. The B10 fast path benefits
// (smaller file, faster decode). The legacy fallback path becomes
// actually usable for HEVC sources. The audio extract in mux runs
// against a clean H.264+AAC file via a single ffmpeg pass with no
// HEVC decode in the audio path.
//
// Resolution cap: 1080×1920. The final export is always 1080×1920,
// so carrying 4K through the pipeline is pure waste — and actively
// harmful at pre-extract where 2160×3840 JPEGs at q:v 2 land at
// 2-4 MB each × 2400 frames = 4.8-9.6 GB of disk vs ~500 MB for the
// 1080p case. Sources at or below 1920 on the long edge are passed
// through at their original resolution (the scale filter only
// shrinks, never enlarges, via force_original_aspect_ratio=decrease).
//
// No-op shortcut: if the probe says codec=h264, container is .mp4,
// AND dimensions are within the 1080×1920 cap, the helper returns
// immediately without spawning ffmpeg. The expected zero-cost path
// for users who upload pre-normalized files.
//
// Returns the (possibly new) staged path, the matching relative URL
// for HTML rewrites, the matching extension, and a transcoded flag
// so the caller can log appropriately.

export type NormalizeResult = {
  stagedPath: string;
  relUrl: string;
  ext: string;
  transcoded: boolean;
};

export async function normalizeStagedMaster(
  currentStagedPath: string,
  currentExt: string,
  stageDir: string,
  probe: MasterProbeResult,
  log: (msg: string) => void,
  signal?: AbortSignal,
): Promise<NormalizeResult> {
  // Chromium accepts H.264 ("h264" in ffprobe) and the older container
  // variant string "avc1". Anything else — hevc, h265, vp9, av1, mpeg4,
  // etc. — needs transcode for Chromium <video> compatibility.
  const isH264 = probe.videoCodec === "h264" || probe.videoCodec === "avc1";
  // v0.36-phase-B10.9 — container detection by ffprobe format_name,
  // not by file extension. AssembleStep's multipart upload always
  // names the staged file "master.mp4" regardless of what the bytes
  // actually are (Blob fallback path uploads raw .mov bytes with
  // the hardcoded filename). The extension check is then a false
  // positive on .mov-in-.mp4-filename uploads — ffmpeg autodetects
  // by magic bytes and rescues pre-extract, but the design is
  // fragile to any consumer that decides to trust the extension.
  // format_name is the authoritative answer.
  //
  // MP4-family containers report format_name as
  // "mov,mp4,m4a,3gp,3g2,mj2" — ffmpeg uses a shared demuxer for the
  // QuickTime/MP4 family. The regex below accepts any of those tags;
  // the distinction we care about is whether the file demuxes
  // cleanly through the rest of the pipeline (ffmpeg pre-extract +
  // Chromium autodetect both handle the whole family). Truly exotic
  // containers (matroska/webm with H.264, raw H.264 ES, etc.) miss
  // the regex and are routed to transcode.
  //
  // Fallback to extension when format_name is null (older ffprobe
  // builds may omit it; the original B10.6 behaviour). The literal
  // `currentExt.toLowerCase() === ".mp4"` is preserved both for the
  // smoke-test pin AND as a meaningful runtime fallback.
  const isMp4FamilyContainer = probe.formatName
    ? /mp4|mov|m4a|3gp/i.test(probe.formatName)
    : currentExt.toLowerCase() === ".mp4";
  const isMp4Container = isMp4FamilyContainer;
  // Resolution check: 1920 on the long edge is the cap. The output is
  // 1080×1920 (vertical) for Reelchain reels; any source larger than
  // that gets scaled down. Source smaller than the cap is passed
  // through unchanged (the scale filter below only shrinks).
  const isWithinResolutionCap =
    probe.videoWidth !== null &&
    probe.videoHeight !== null &&
    probe.videoWidth <= 1920 &&
    probe.videoHeight <= 1920;
  // v0.36-phase-B10.8 — HDR sources MUST transcode for tonemap,
  // even when codec/container/dims look clean. Skipping the
  // transcode on an H.264 HDR source (rare but real: some Android
  // ML pipelines, some screen recordings) would leave the wide-
  // gamut samples untouched and reproduce the original fade. iPhone
  // HDR is HEVC and would hit the !isH264 branch anyway; this gate
  // is defensive against H.264-HDR sources from other origins.
  const isHDR = isHDRSource(probe);
  // ════════════════════════════════════════════════════════════════
  // v0.36-phase-B10.9 — short-circuit gate hardening.
  // ════════════════════════════════════════════════════════════════
  //
  // The B10.8 short-circuit was a 4-condition AND (isH264 +
  // isMp4Container + isWithinResolutionCap + !isHDR). After B10.8
  // shipped, a different .mp4 master reproduced the original "black
  // master" symptom because it matched all four gates but had some
  // OTHER property pre-extract couldn't decode cleanly:
  //
  //   - Non-standard chroma subsampling (yuv422p / yuv444p) — JPEG
  //     pre-extract output inherits the source subsampling and
  //     produces files Chromium can't decode as <img>.
  //   - 10-bit-but-not-HDR (yuv420p10le, profile=High 10) — no
  //     HDR transfer/primaries tags, so isHDR returns false, but
  //     Chromium <video> still can't decode 10-bit H.264.
  //   - High 4:4:4 / High 4:2:2 profile — too exotic for the
  //     pre-extract assumptions even with yuv420p output.
  //   - VFR (variable frame rate) — pre-extract uses `-vf fps=30`
  //     which assumes CFR; VFR sources extract jittery frames that
  //     get misaligned with the rest of the timeline.
  //
  // The transcode was the safety net for all of these. The B10.8
  // gates let too much through. B10.9 adds three additional gates
  // (pix_fmt, profile, frame-rate stability), each of which routes
  // the borderline cases to transcode (which normalizes them via
  // `-pix_fmt yuv420p` + libx264's default CFR output).
  //
  // The cost of these gates: nothing extra at runtime (they're just
  // additional `&&` conditions on the existing fast path); a few
  // bytes of probe data already returned in the same ffprobe call.
  // No new ffmpeg work, no new I/O. Tightens only — the fast path
  // still fires on the common case (Main/High profile, yuv420p,
  // CFR 30 fps, the shape that 99% of phone-recorded .mp4 takes).
  const isStandardPixFmt =
    probe.pixFmt === "yuv420p" || probe.pixFmt === "yuvj420p";
  // Accept Baseline / Constrained Baseline / Main / High. Reject the
  // rarer High 10 / Hi10P / High 4:2:2 / High 4:4:4 Predictive. null/
  // undefined → assume standard (older H.264 files commonly omit the
  // profile field; routing all of those to transcode would be needless
  // work on the well-behaved-but-untagged majority).
  const isStandardProfile =
    !probe.videoProfile ||
    probe.videoProfile === "Baseline" ||
    probe.videoProfile === "Constrained Baseline" ||
    probe.videoProfile === "Main" ||
    probe.videoProfile === "High";
  // CFR detection. If r_frame_rate (the maximum/declared rate) and
  // avg_frame_rate (the empirical mean across the actual stream) agree
  // within 5%, the source is effectively CFR for pre-extract's
  // purposes. Larger divergences indicate VFR (smartphone screen
  // captures, certain web-recorder outputs, OBS recordings with drop-
  // frame mode). null on either side → assume CFR (same rationale as
  // isStandardProfile: don't transcode the well-behaved-but-untagged
  // majority just because ffprobe didn't fill the field).
  const rFps = parseRational(probe.rFrameRate);
  const avgFps = parseRational(probe.avgFrameRate);
  const isCFR =
    rFps === null ||
    avgFps === null ||
    Math.abs(rFps - avgFps) / Math.max(rFps, 1) < 0.05;

  if (
    isH264 && isMp4Container && isWithinResolutionCap && !isHDR &&
      isStandardPixFmt &&
      isStandardProfile &&
      isCFR
  ) {
    log(
      `B10.6 normalize: master already H.264 mp4 within ` +
        `1080×1920 cap and SDR (codec=${probe.videoCodec}, ` +
        `${probe.videoWidth}×${probe.videoHeight}, ` +
        `pix_fmt=${probe.pixFmt ?? "?"}, profile=${probe.videoProfile ?? "?"}, ` +
        `r_fps=${rFps?.toFixed(2) ?? "?"}, avg_fps=${avgFps?.toFixed(2) ?? "?"}). ` +
        `Skipping transcode.`,
    );
    return {
      stagedPath: currentStagedPath,
      relUrl: `master${currentExt}`,
      ext: currentExt,
      transcoded: false,
    };
  }

  const targetPath = path.join(stageDir, "master.mp4");
  // v0.36-phase-B10.9.1 — write transcode output to an intermediate
  // filename, then rename to targetPath after ffmpeg succeeds. The
  // pre-B10.9 short-circuit always caught .mp4-named files in the
  // fast path, so transcode's input filename was always different
  // from its output ("master.mov" or "master.webm" → "master.mp4").
  // B10.9's tighter gates can now route an .mp4-named source to
  // transcode (when pix_fmt / profile / CFR fails) — at which point
  // input filename equals output filename, and ffmpeg refuses with
  // "Output ... same as Input #0 - exiting" (exit 234).
  //
  // The intermediate filename decouples the write from the input;
  // the rename is POSIX-atomic on Linux (rename(2) replaces the
  // destination in a single syscall, so the in-place case is safe
  // — no half-state where both files coexist or neither does, and
  // pre-extract / mux always see a complete master.mp4).
  const intermediatePath = path.join(stageDir, "master.normalized.mp4");
  const reasons: string[] = [];
  if (!isH264) reasons.push(`codec=${probe.videoCodec ?? "unknown"} (need h264)`);
  if (!isMp4Container) {
    reasons.push(
      `container=${probe.formatName ?? currentExt} (need MP4-family)`,
    );
  }
  if (!isWithinResolutionCap) {
    reasons.push(
      `dimensions=${probe.videoWidth}×${probe.videoHeight} (above 1080×1920 cap)`,
    );
  }
  // v0.36-phase-B10.9 — surface the new gate triggers in the failure
  // log so operators can correlate the transcode reason with the
  // Check-A diagnostic output that justified shipping B10.9.
  if (!isStandardPixFmt) {
    reasons.push(`pix_fmt=${probe.pixFmt ?? "unknown"} (need yuv420p/yuvj420p)`);
  }
  if (!isStandardProfile) {
    reasons.push(`profile=${probe.videoProfile ?? "unknown"} (need Baseline/Main/High)`);
  }
  if (!isCFR) {
    reasons.push(
      `framerate r=${rFps?.toFixed(2) ?? "?"} avg=${avgFps?.toFixed(2) ?? "?"} (need CFR ±5%)`,
    );
  }
  log(`B10.6 normalize: transcoding to H.264 mp4. Reason: ${reasons.join(", ")}`);

  // v0.36-phase-B10.8 — tonemap HDR sources to SDR BT.709 PC range
  // BEFORE the resolution cap. Order matters: tonemap operates on
  // full-resolution wide-gamut source for accurate gamut mapping;
  // resolution cap happens after, on the SDR samples.
  //
  // zscale+tonemap path (worker has full ffmpeg, libzimg available
  // in Ubuntu Jammy's apt-packaged build). Hable curve preserves
  // mid-tones well; npl=100 matches SDR display reference white;
  // desat=0 keeps highlights from perceptually blowing out.
  //
  // For SDR sources tonemapPrefix is the empty string — behavior
  // is byte-identical to B10.7 (the scale filter literal alone).
  // No regression on SDR; the change is invisible to non-HDR inputs.
  const tonemapPrefix = isHDR
    ? "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709," +
      "tonemap=tonemap=hable:desat=0," +
      "zscale=t=bt709:m=bt709:r=full,format=yuv420p,"
    : "";
  const vfArg =
    tonemapPrefix +
    "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease";

  if (isHDR) {
    log(
      "B10.8: HDR source detected (transfer=" +
        (probe.colorTransfer ?? "?") +
        " primaries=" +
        (probe.colorPrimaries ?? "?") +
        " pix_fmt=" +
        (probe.pixFmt ?? "?") +
        "). Applying zscale+tonemap=hable to SDR BT.709.",
    );
  }

  // ffmpeg arg construction.
  //
  // - -i currentStagedPath: input is the just-copied staged file.
  // - -vf <vfArg>: optional tonemap prefix + vertical-reel cap.
  //   min(1920,iw) keeps the source width if it's already ≤ 1920;
  //   for 2160-wide input it shrinks to 1920. force_original_aspect_
  //   ratio=decrease guarantees the filter only shrinks — sources
  //   already smaller than the cap are passed through at their
  //   native size. The 'min(1920,...)' on both axes lets us cap
  //   regardless of orientation (the actual Reelchain reel is
  //   1080×1920 but the master orientation is user-controlled —
  //   a horizontal-oriented master would need the 1920 cap on
  //   width and 1080 cap on height). Using 1920 on both is the
  //   safe upper bound; aspect-ratio preservation does the right
  //   thing for either orientation.
  // - -c:v libx264 -preset veryfast -crf 18: visually lossless for
  //   1080p content. Slower presets would compress better but cost
  //   wall-clock; veryfast at CRF 18 produces files that look
  //   identical to the source on phone-recorded content.
  // - -pix_fmt yuv420p: Chromium-decoder-compatible. Some HEVC
  //   sources are 10-bit (yuv420p10le); the explicit pix_fmt
  //   forces 8-bit output which the rest of the pipeline assumes.
  //   For HDR sources the tonemap chain above already ends in
  //   format=yuv420p, so this is a no-op there; for SDR sources
  //   it's the original B10.6 behavior.
  // - v0.36-phase-B10.8 — explicit output color tags so downstream
  //   pre-extract, mux, and viewers don't have to guess. The B10.5
  //   resolution heuristic for un-tagged output is bypassed when
  //   the colr atom is present. Output is always BT.709 PC after
  //   normalize, whether tonemap fired or not.
  // - -c:a aac -b:a 192k: AAC at 192 kbps. The vast majority of
  //   .mov inputs already carry AAC, but iPhone ProRes captures
  //   use PCM in QT which Chromium can't decode. Re-encoding to
  //   AAC normalizes this without quality loss for typical
  //   non-music-production sources.
  // - -movflags +faststart: moov atom at the front so the legacy
  //   <video> fallback path (if it ever engages) can start
  //   streaming before the full file is read.
  const args = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    currentStagedPath,
    "-vf",
    vfArg,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "18",
    "-pix_fmt",
    "yuv420p",
    // v0.36-phase-B10.8 — explicit output color tags.
    "-color_primaries",
    "bt709",
    "-color_trc",
    "bt709",
    "-colorspace",
    "bt709",
    "-color_range",
    "pc",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    // v0.36-phase-B10.9.1 — see comment at intermediatePath
    // declaration above. Writing to the intermediate avoids the
    // "Output same as Input" collision when source filename is
    // already master.mp4 (which B10.9's tighter gates can produce).
    intermediatePath,
  ];

  const t0 = Date.now();
  await new Promise<void>((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    withKillOnAbort(child, { timeoutMs: config.ffmpegTimeoutMs, signal });
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
      if (stderr.length > 8192) stderr = stderr.slice(-8192);
    });
    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        log("════════════════════════════════════════════════════════════");
        log(
          `B10.6 NORMALIZE FAILED — ffmpeg transcode exit ${code}. ` +
            `stderr tail: ${stderr.trim().slice(-1024)}`,
        );
        log(
          `This usually means: (1) the source codec needs a codec ` +
            `extension the worker's ffmpeg build lacks, (2) the source ` +
            `audio is in an unusual format that AAC encoding can't ` +
            `consume, or (3) the worker is out of disk during transcode.`,
        );
        log("════════════════════════════════════════════════════════════");
        const err = new Error(
          `normalize: ffmpeg transcode exit ${code}. stderr: ${stderr
            .trim()
            .slice(-500)}`,
        ) as Error & { rcFatal?: boolean };
        err.rcFatal = true;
        reject(err);
      }
    });
  });

  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);

  // v0.36-phase-B10.9.1 — promote the intermediate to the canonical
  // master.mp4 name. rename(2) on Linux atomically replaces the
  // destination if it exists, so the in-place case (source was
  // already master.mp4) collapses to a single syscall: the original
  // bytes vanish, the new bytes take the canonical name. No window
  // where both files coexist (would double our disk footprint at
  // peak) and no window where neither exists (would race with any
  // observer that touches stageDir). The non-in-place case
  // (master.mov → master.mp4) just moves the new bytes into place;
  // the original .mov is unlinked separately below.
  //
  // If the rename throws, we propagate. The job already invested
  // the transcode wall-clock; surfacing the failure here is better
  // than continuing with a stale or missing master.mp4 and letting
  // pre-extract fail in a less obvious way downstream.
  await fs.rename(intermediatePath, targetPath);

  let newSize = 0;
  try {
    const st = await fs.stat(targetPath);
    newSize = st.size;
  } catch (_e) {
    // Stat failure here is recoverable — the file exists (ffmpeg exited
    // 0); we just can't log its size. Continue.
  }
  log(
    `B10.6 normalize: transcode complete in ${elapsedSec}s. ` +
      `Output: master.mp4 ` +
      `(${(newSize / (1024 * 1024)).toFixed(1)} MB).`,
  );

  // If the source was a different filename (e.g. master.mov from a
  // QuickTime upload), delete the original to reclaim disk before
  // pre-extract starts writing 2400+ JPEG frames. For the in-place
  // master.mp4 → master.mp4 case, the rename above already replaced
  // the source bytes — no separate unlink needed (and unlinking
  // targetPath here would delete the file we just wrote).
  if (currentStagedPath !== targetPath) {
    try {
      await fs.unlink(currentStagedPath);
      log(
        `B10.6 normalize: removed pre-transcode ` +
          `${path.basename(currentStagedPath)} to reclaim disk.`,
      );
    } catch (_e) {
      // Cleanup failure isn't fatal; the workDir purge after the job
      // catches whatever we leave behind here.
    }
  }

  return {
    stagedPath: targetPath,
    relUrl: "master.mp4",
    ext: ".mp4",
    transcoded: true,
  };
}

// ════════════════════════════════════════════════════════════════
// v0.36-phase-B10 — master frame pre-extraction
// ════════════════════════════════════════════════════════════════
//
// Replaces per-frame <video>.currentTime seeking with a single
// up-front ffmpeg invocation that decodes every frame of master.mp4
// to JPEG files. The page hook then swaps an <img>'s src to the
// right frame URL per frame instead of asking Chrome to seek a
// <video> element.
//
// Cost: one extra ffmpeg pass at export start. On M-series MacBook
// for a 2-minute 30 fps 1080×1920 master.mp4 this is ~15-35 s of
// wall-clock (the input decode is what costs; the JPEG encodes
// parallelise across cores). On an Intel N5095 NAS expect ~45-90 s. Both
// are paid back many times over by what they eliminate:
//   - Chrome's video decoder cache (~28 GB observed on a 2-min reel)
//   - Per-frame setTimeout(500) fallback firings (slideshow output)
//   - The Phase 1 seekTo() Promise + addEventListener("seeked", ...)
//     machinery entirely
//
// Disk: ~400-500 MB temporary at quality :v 2 (mid-quality JPEG).
// Lives in stageDir/master-frames/, cleaned automatically when
// workDir is cleaned post-export (existing queue.ts post-job logic).
//
// Failure mode: if ffmpeg exits non-zero OR produces 0 files, the
// caller catches and falls back to the legacy <video> path — the
// export still runs (slowly, with the pre-B10 bugs), just doesn't
// get the B10 wins.
export async function preExtractMasterFrames(
  masterMp4Path: string,
  framesDir: string,
  fps: number,
  log: (msg: string) => void,
  // v0.36-phase-B10.3 — expected frame count for sanity-check.
  // Computed by caller as round(durationSec × fps). Optional for
  // backwards compatibility with any code path that doesn't have
  // a duration handy; when omitted the count check is skipped and
  // only the per-file size check (B10.2) runs.
  expectedFrameCount?: number,
  signal?: AbortSignal,
): Promise<number> {
  const tStart = Date.now();
  log(
    `B10 pre-extract: ffmpeg ${masterMp4Path} → ${framesDir}/%06d.jpg @ ${fps}fps`,
  );

  // -vf fps=N forces the output frame rate (drops/duplicates as
  // needed to match). -q:v 2 = high-quality JPEG (1-31 scale, 2 is
  // near-lossless for video content). -hide_banner -loglevel
  // warning keeps the stderr noise down so any actual error stays
  // legible in the worker log.
  //
  // v0.36-phase-B10.2 — minimal range fix (replaces B10.1's broken
  // RGB-intermediate chain).
  //
  // Background: B10 ffmpeg args were `-vf "fps=N" -q:v 2`. Symptom
  // reported by Prem: master video played smoothly (architecture
  // fix worked) but pixels looked "while and black a bit" — washed
  // out, blacks lifted into gray, whites dimmed. Diagnosis: the
  // source master.mp4 (modern phone capture) is YUV limited-range
  // (TV, luma 16-235), and ffmpeg's default JPEG output without a
  // range-expansion hint treats those values as already-full-range
  // (0-255), so YUV 16 ends up at sRGB ~6% gray instead of 0%
  // black, and YUV 235 ends up at ~92% gray instead of 100% white.
  // Net effect: reduced contrast, washed-out look. The hue / matrix
  // axis (BT.709 vs BT.601) is a smaller perceptual delta than the
  // range axis on most content and is left to default conversion;
  // the conservative fix is range-only.
  //
  // B10.1 attempted a more complete fix (RGB intermediate +
  // explicit yuvj420p encoder pix_fmt) and broke: Prem reported
  // master video was not visible at all in B10.1 output. Most
  // likely root cause was the `format=rgb24` filter + `-pix_fmt
  // yuvj420p` combo producing JPEGs Chrome's <img> decoder
  // silently rejects (or, less likely, zero-byte writes). Surgery
  // still ran, URLs still injected, but img.src loaded blank.
  //
  // B10.2 fix: add `scale=in_range=auto:out_range=pc` ONLY.
  //   - `in_range=auto` honours the source's `color_range` metadata
  //     (tv/limited or pc/full); if metadata is missing ffmpeg falls
  //     back to its tv-range default for YUV input, which is the
  //     correct guess for ~95% of phone-captured master.mp4 files.
  //   - `out_range=pc` forces full-range output. Combined with the
  //     mjpeg encoder's default yuvj420p target (full-range JFIF
  //     YUV), this gives Chrome's <img> decoder a JPEG that maps
  //     YUV→sRGB with the correct range.
  //
  // No `format=rgb24`, no `-pix_fmt` override — keeps the filter
  // chain minimal and stays on the path B10 already proved works
  // for producing decodable JPEGs.
  //
  // v0.36-phase-B10.5 — UNCHANGED here. The matrix-axis residual
  // Prem observed (warmer skin tones, more saturated shirt in the
  // export vs the source) is addressed on the OUTPUT side in
  // mux.ts by tagging the encoded mp4 with explicit BT.709 color
  // metadata + matrix conversion at libx264 input. Touching the
  // pre-extract filter chain to pin the matrix axis here looked
  // tempting but is actually wrong for JPEG output: JFIF JPEGs are
  // decoded as BT.601 by spec, so writing BT.709 YUV samples into
  // a JFIF container would make Chrome's <img> decoder apply
  // BT.601 conversion to BT.709 data → larger color shift than
  // the original problem. The safe place to do the BT.601→BT.709
  // conversion is during the final mp4 encode, where libx264 can
  // write the correct tags into the output stream.
  const args = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "warning",
    "-i",
    masterMp4Path,
    "-vf",
    `fps=${fps},scale=in_range=auto:out_range=pc`,
    "-q:v",
    "2",
    path.join(framesDir, `%0${FRAME_PAD}d.jpg`),
  ];

  await new Promise<void>((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    withKillOnAbort(child, { timeoutMs: config.ffmpegTimeoutMs, signal });
    let stderrTail = "";
    child.stdout?.on("data", () => {
      /* ffmpeg sends progress on stderr; stdout is empty for this
       * invocation but we drain it defensively. */
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      // Keep the last ~4KB of stderr for diagnostics on failure.
      stderrTail += chunk.toString("utf8");
      if (stderrTail.length > 4096) {
        stderrTail = stderrTail.slice(-4096);
      }
    });
    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `ffmpeg pre-extract exited with code ${code}. Last stderr: ${stderrTail.trim().slice(-512)}`,
          ),
        );
      }
    });
  });

  // Count the produced files. ffmpeg's %06d.jpg pattern produces
  // 000001.jpg ... NNNNNN.jpg (1-indexed). Our consumer wants
  // 000000.jpg ... NNNNNM.jpg (0-indexed) to match the per-frame
  // i / fps loop in the capture path. Re-number on disk via rename
  // — cheap relative to the extract cost (just inode metadata,
  // no bytes moved).
  const entries = await fs.readdir(framesDir);
  const jpegs = entries
    .filter((e) => /^\d+\.jpg$/.test(e))
    .sort();
  let renamed = 0;
  for (const entry of jpegs) {
    const idx = parseInt(entry.replace(/\.jpg$/, ""), 10);
    if (!Number.isFinite(idx) || idx < 1) continue;
    const newName = `${String(idx - 1).padStart(FRAME_PAD, "0")}.jpg`;
    if (newName === entry) continue;
    try {
      await fs.rename(
        path.join(framesDir, entry),
        path.join(framesDir, newName),
      );
      renamed++;
    } catch {
      /* race or permission issue; skip — count is what matters */
    }
  }
  const wallMs = Date.now() - tStart;

  // v0.36-phase-B10.2 — sanity check on first frame size. If
  // ffmpeg produced JPEGs that are unreasonably small (<1 KB),
  // they're almost certainly empty / corrupt / decoder-rejected
  // — engaging the B10 img-sequence path with broken JPEGs gives
  // Prem an "invisible master" output (the failure mode that
  // surfaced in B10.1 when the RGB-intermediate + pix_fmt combo
  // produced files Chrome's decoder rejected silently). Threshold:
  // a properly-encoded 1080×1920 JPEG at -q:v 2 is typically
  // 50-300 KB depending on content; 1 KB is well below the
  // "this is real image data" floor without false-positiving on
  // unusual content. On detection: throw so the caller's catch
  // falls back to the legacy <video> path. Slow but VISIBLE is
  // strictly better than fast but BLANK.
  if (jpegs.length > 0) {
    const sampleName = `${String(0).padStart(FRAME_PAD, "0")}.jpg`;
    try {
      const st = await fs.stat(path.join(framesDir, sampleName));
      if (st.size < 1024) {
        log(
          `B10 pre-extract sanity check FAILED: ${sampleName} is ${st.size} bytes ` +
            "(expected >= 1 KB). JPEGs are likely empty / corrupt. " +
            "Falling back to legacy <video> path.",
        );
        throw new Error(
          `pre-extract produced suspiciously small JPEGs (sample=${st.size} bytes)`,
        );
      }
    } catch (err) {
      // fs.stat failed OR our explicit throw above — propagate so
      // the caller's catch handles it as a generic extract failure.
      if ((err as Error).message?.startsWith("pre-extract produced")) {
        throw err;
      }
      // stat threw on a non-size reason (race, permission) — log
      // but don't fail the extract for it.
      log(
        `B10 pre-extract sanity check: could not stat ${sampleName}: ${(err as Error).message} (continuing)`,
      );
    }
  }

  // v0.36-phase-B10.3 — frame-count assertion.
  //
  // Diagnoses the "stuck at frame 1 + no audio" failure mode Prem
  // hit on a 470 MB master in B10.2. Root cause was an upstream
  // truncated upload that ffmpeg could decode for the first I-frame
  // before hitting corruption; pre-extract returned with
  // jpegs.length === 1, B10's clamp logic locked frameIdx to 0 for
  // every frame, audio extract failed on the same corrupt file.
  //
  // The check: compare actual frame count against expected
  // (caller computes round(durationSec × fps)). A small undershoot
  // is normal (ffmpeg may drop a duplicate trailing frame, or a
  // VFR source resolved to slightly fewer frames at the target
  // fps); we tolerate up to 5% miss. Anything worse — like the
  // 99.97% miss in Prem's 1-of-3600-frames case — throws so the
  // caller falls back to the legacy <video> path with a clear
  // diagnostic. Slow-but-correct beats fast-but-frozen.
  //
  // Threshold (95%) is intentionally loose — the goal is to catch
  // catastrophic undershoot (truncated upload, abort mid-extract),
  // not to validate frame-by-frame exactness.
  if (
    typeof expectedFrameCount === "number" &&
    expectedFrameCount > 0 &&
    jpegs.length < Math.floor(expectedFrameCount * 0.95)
  ) {
    const pct = ((jpegs.length / expectedFrameCount) * 100).toFixed(1);
    log(
      `B10 pre-extract frame-count check FAILED: got ${jpegs.length} of ${expectedFrameCount} expected frames (${pct}%). ` +
        "Most likely the master.mp4 upload was truncated or the file " +
        "is corrupt. Falling back to legacy <video> path.",
    );
    throw new Error(
      `pre-extract frame count ${jpegs.length} is well under expected ${expectedFrameCount} (truncated master?)`,
    );
  }

  log(
    `B10 pre-extract done: ${jpegs.length} frames, ` +
      `${renamed} renamed to 0-indexed, ${(wallMs / 1000).toFixed(1)}s wall`,
  );
  return jpegs.length;
}

// ════════════════════════════════════════════════════════════════
// v0.38-phaseC1 — stageMaster() composer
// ════════════════════════════════════════════════════════════════
//
// Wraps the entire master-staging sequence that pre-C1 lived inline
// in exportReel(). Composes copy → probe (with rcFatal handling) →
// normalize (with masterPreNormalized skip) → pre-extract → HTML
// surgery (master <video> → <img>, master-clone <video> → <img>).
//
// Every existing log message, error path, fallback branch, and side
// effect must be byte-identical to the pre-C1 inline path.

export interface StageMasterResult {
  /** Path to the staged (possibly normalized) master video. Null when
   *  no master was supplied or staging failed soft. Read by mux.ts
   *  for audio extract. */
  effectiveMasterPath: string | null;
  /** Pre-extracted JPEG frame URLs, relative to stage. Empty when
   *  pre-extract didn't run (no master, legacy <video> fallback). */
  masterFrameUrls: string[];
  /** fps used for pre-extract. 0 when masterFrameUrls is empty. */
  masterFrameFps: number;
  /** Stage HTML after master-related rewrites (master src, clone src,
   *  video → img surgery). Still needs caption/asset/polaroid passes
   *  in stagingHtml.ts before being written to disk. */
  stageHtml: string;
}

// ════════════════════════════════════════════════════════════════
// v0.38-phaseC2-step1 — applyMasterHtmlSurgery (extracted; regex impl)
// ════════════════════════════════════════════════════════════════
//
// Zero-behaviour-change extraction of the HTML-mutation block that
// used to live inline in `stageMaster()`. Caller passes:
//
//   stageHtml        — the in-memory stage HTML, post-asset-rewrite.
//   masterRelUrl     — the relative URL the stage server actually serves
//                      master from (e.g. "master.mp4" or "master.mov").
//   masterFrameUrls  — pre-extracted JPEG frame URLs. If non-empty, the
//                      B10 <video>→<img> surgery engages. Empty list means
//                      "pre-extract didn't run or returned 0 frames" —
//                      only the src rewrites happen, legacy <video> path
//                      stays intact.
//   log              — line logger.
//
// Returns the mutated stage HTML.
//
// Order of operations (preserved from the inline implementation):
//   1. Detect the pre-rewrite master src by reading <video id="master">
//      (defaults to "./footage.mp4" if no match).
//   2. Rewrite the master video src to masterRelUrl.
//   3. Rewrite every clone <video class="pane-media" src="${detected}">
//      to src="${masterRelUrl}".
//   4. (B10 surgery, gated on masterFrameUrls non-empty)
//      a. Rewrite <video id="master"> → <img id="master">.
//      b. Rewrite every <video class="pane-media" src="${masterRelUrl}">
//         → <img class="pane-media master-frame">.
//
// In Phase C2 step 2 the regex internals get swapped for parse5 tree
// manipulation; the function's signature and observable behaviour
// stay the same.
export function applyMasterHtmlSurgery(
  stageHtml: string,
  masterRelUrl: string,
  masterFrameUrls: string[],
  log: (msg: string) => void,
): string {
  // v0.38-phaseC2 — parse5 replaces every regex pass that used to live
  // here. The function's contract is unchanged from C2-step-1:
  //
  //   1. Detect the pre-rewrite master src by reading <video id="master">
  //      (defaults to "./footage.mp4" if no match).
  //   2. Rewrite <video id="master"> src to masterRelUrl.
  //   3. Rewrite every <video class="pane-media" src="${detected}"> clone
  //      to src="${masterRelUrl}".
  //   4. (gated on masterFrameUrls non-empty) B10 surgery:
  //      a. <video id="master"> → <img id="master" class="master-frame"
  //         data-reelchain-master-img alt="">.
  //      b. Every <video class="pane-media" src="${masterRelUrl}"> →
  //         <img class="pane-media master-frame"
  //         data-reelchain-master-clone-img alt="">.
  //
  // Why parse5: regex on HTML structure couples the worker to the
  // renderer's serialization habits (attribute order, quoting,
  // whitespace inside tags). The B10.4 player-version detector was
  // born of that coupling drifting under us; the C2 acceptance bans
  // any further regex on HTML structure inside this file precisely to
  // avoid the next drift.
  //
  // Attributes stripped during the <video>→<img> rewrite, mirroring
  // the pre-C2 list:
  //   muted, playsinline, preload, autoplay, loop, src
  // (Each is a no-op on <img>; cleaner output. `src` is dropped because
  // the page hook populates it via the master-frame swap.)
  const STRIPPED_VIDEO_ATTRS = new Set([
    "muted",
    "playsinline",
    "preload",
    "autoplay",
    "loop",
    "src",
  ]);

  const doc = parse(stageHtml);

  // Step 1 — Detect the pre-rewrite master src by reading the master
  // <video> element's src attribute. Default to "./footage.mp4" if no
  // master video exists or it has no src — that's the renderer's
  // hardcoded default (renderPiece.ts makeStoragePathContext).
  let detectedMasterUrl = "./footage.mp4";
  const masterVideo = findFirstElement(
    doc,
    (el) => el.tagName === "video" && getAttr(el, "id") === "master",
  );
  if (masterVideo) {
    const existingSrc = getAttr(masterVideo, "src");
    if (existingSrc) detectedMasterUrl = existingSrc;
  }

  // Step 2 — Rewrite master <video id="master"> src to masterRelUrl.
  // If no master <video> exists at all, log a warning (same as the
  // regex impl's WARNING on no-match) — caller likely has a malformed
  // stage HTML.
  if (masterVideo) {
    setAttr(masterVideo, "src", masterRelUrl);
    log(`master video rewritten to ${masterRelUrl}`);
  } else {
    log(
      "WARNING: master <video> src rewrite found no match. " +
        "Stage HTML may have an unexpected master video element shape — " +
        "master will not load in the export.",
    );
  }

  // Step 3 — Rewrite every <video class="pane-media"> clone whose src
  // matches the detected (pre-rewrite) master URL. Skip when the
  // detection already equals masterRelUrl (defensive against future
  // renderer changes where the storage path equals the stage path).
  //
  // The parse5 tree walk inherently handles single vs double quoting
  // and attribute order; no need for the split/join trick the regex
  // impl relied on.
  if (detectedMasterUrl !== masterRelUrl) {
    let cloneCount = 0;
    walkElements(doc, (el) => {
      if (el.tagName !== "video") return;
      if (!hasClass(el, "pane-media")) return;
      if (getAttr(el, "src") !== detectedMasterUrl) return;
      setAttr(el, "src", masterRelUrl);
      cloneCount++;
    });
    if (cloneCount > 0) {
      log(
        `rewrote ${cloneCount} clone <video> src reference(s) to ${masterRelUrl}`,
      );
    }
  }

  // Step 4 — B10 surgery. Gated on masterFrameUrls being non-empty
  // (i.e. pre-extract produced JPEG frames). Empty list = legacy
  // <video> path stays intact.
  if (masterFrameUrls.length > 0) {
    // 4a — page-level master <video> → <img>.
    if (masterVideo) {
      // Re-find: setAttr above mutated the node's attrs in place but
      // didn't move it. We can reuse the reference. (Defensive
      // re-find would be `findFirstElement(doc, ...)` again; the
      // reference is still valid because parse5 nodes are plain
      // objects and we never replaced this one.)
      const replacement = makeMasterImgReplacement(
        masterVideo,
        ["master-frame"],
        "data-reelchain-master-img",
        STRIPPED_VIDEO_ATTRS,
      );
      const ok = replaceElement(masterVideo, replacement);
      if (ok) {
        log(
          `B10 surgery: rewrote <video id="master"> → <img id="master">`,
        );
      } else {
        log(
          "WARNING: B10 surgery could not locate <video id=\"master\"> in tree. " +
            "Master img-sequence swap will not engage; export falls " +
            "back to legacy <video> path.",
        );
      }
    } else {
      log(
        "WARNING: B10 surgery could not locate <video id=\"master\">. " +
          "Master img-sequence swap will not engage; export falls " +
          "back to legacy <video> path.",
      );
    }

    // 4b — clone surgery. Every <video class="pane-media"> whose src
    // is now masterRelUrl (post-step-3) becomes an <img>. Asset-video
    // panes have a different src and are NOT touched.
    //
    // Collect targets first, then mutate. Mutating during walk would
    // leave us re-visiting children of replaced nodes (the new <img>
    // has no children, so it's safe in practice — but explicit
    // two-pass is robust against future tweaks).
    const cloneTargets: Element[] = [];
    walkElements(doc, (el) => {
      if (el.tagName !== "video") return;
      if (!hasClass(el, "pane-media")) return;
      if (getAttr(el, "src") !== masterRelUrl) return;
      cloneTargets.push(el);
    });
    let cloneSurgeryCount = 0;
    for (const cloneEl of cloneTargets) {
      const replacement = makeMasterImgReplacement(
        cloneEl,
        ["master-frame"],
        "data-reelchain-master-clone-img",
        STRIPPED_VIDEO_ATTRS,
      );
      if (replaceElement(cloneEl, replacement)) cloneSurgeryCount++;
    }
    if (cloneSurgeryCount > 0) {
      log(
        `B10 surgery: rewrote ${cloneSurgeryCount} master-clone <video> → <img>`,
      );
    }
  }

  return serialize(doc);
}

/**
 * Build the <img> replacement for a <video> being surgically rewritten.
 * Preserves every attribute the source video had EXCEPT the listed
 * stripped attrs (muted/playsinline/preload/autoplay/loop/src). Adds
 * the data marker (e.g. data-reelchain-master-img) and alt="". Merges
 * the supplied class tokens into the existing class attribute (or
 * creates one if absent).
 *
 * The attribute order from the source is preserved by construction
 * — we filter the source array rather than rebuilding from a known
 * order — so any extra attributes a future renderer emits
 * (data-*, aria-*) survive the surgery.
 */
function makeMasterImgReplacement(
  videoEl: Element,
  classesToAdd: string[],
  dataMarker: string,
  strippedAttrs: Set<string>,
): Element {
  const survivingAttrs = videoEl.attrs.filter((a) => !strippedAttrs.has(a.name));
  const newImg = makeElement("img", survivingAttrs);
  // Merge in the class tokens. addClass is a no-op when the token is
  // already present, so adding "master-frame" to an existing
  // class="pane-media" produces "pane-media master-frame".
  for (const cls of classesToAdd) addClass(newImg, cls);
  // Append the data marker (boolean attribute — empty value).
  if (!newImg.attrs.some((a) => a.name === dataMarker)) {
    newImg.attrs.push({ name: dataMarker, value: "" });
  }
  // alt="" — accessibility hint (decorative image, no caption).
  if (!newImg.attrs.some((a) => a.name === "alt")) {
    newImg.attrs.push({ name: "alt", value: "" });
  }
  return newImg;
}

export async function stageMaster(
  job: InternalExportJob,
  stageDir: string,
  initialStageHtml: string,
  log: (msg: string) => void,
  signal?: AbortSignal,
): Promise<StageMasterResult> {
  // ── Master video URL rewrite ─────────────────────────────────────
  // If the client uploaded a master video file (job.masterVideoUrl
  // now points at a local path on the worker after the multipart
  // handler in index.ts), copy it into the stage dir and rewrite
  // the stage HTML so the headless browser loads master from a URL
  // the worker actually serves.
  //
  // Without this rewrite, the stage HTML's <video id="master"
  // src="blob:http://localhost:5173/..."> never loads in the worker
  // because blob: URLs are scoped to the document that created them
  // — they don't survive the trip from the client to the worker.
  // Result: black export.
  let stageHtmlToWrite = initialStageHtml;

  // v0.36-phase-B10 — populated by the pre-extract + surgery block
  // below when master.mp4 is staged successfully. Read at the
  // addInitScript site (post-context-create) to inject
  // window.MASTER_FRAME_URLS / MASTER_FRAME_FPS before
  // PAGE_HOOK_SCRIPT runs. Default empty = "no B10, run legacy
  // <video> path" — keeps the worker functional when master video
  // is missing or pre-extract fails.
  let masterFrameUrlsForInject: string[] = [];
  let masterFrameFpsForInject = 0;
  // v0.36-phase-B10.6 — hoisted post-normalization master path, used
  // by the mux call site below to drive audio extract from the
  // normalized H.264+AAC mp4 rather than the original upload path.
  // null means "no master staged" (smoke fixtures, master-less reels,
  // or staging failed); mux falls back to job.masterVideoUrl in that
  // case (which is also null when masterVideoUrl is unset, producing
  // a silent export — the pre-B10.6 behaviour for the no-master path
  // is unchanged).
  let effectiveMasterPath: string | null = null;
  if (job.masterVideoUrl && job.masterVideoUrl.startsWith("/")) {
    // It's a local path (set by the multipart handler), not an http URL.
    //
    // v0.36-phase-B10.6 — these two were `const` pre-B10.6. They're
    // now `let` because the normalize step may transcode the staged
    // file (e.g. master.mov → master.mp4) and reassign both. The rest
    // of the staging block uses the updated values; downstream code
    // (HTML rewrites, B10 pre-extract, surgery regex) sees the
    // post-normalize state.
    let masterExt = path.extname(job.masterVideoUrl) || ".mp4";
    let stageMasterPath = path.join(stageDir, `master${masterExt}`);
    try {
      await fs.copyFile(job.masterVideoUrl, stageMasterPath);

      // v0.36-phase-B10.5 — ffprobe-based pre-flight validation.
      //
      // Sits between the upload landing on disk (B10.3's streaming
      // pipeline + multipart truncation guard) and the pre-extract
      // ffmpeg pass (B10's architectural switch). Catches the silent
      // truncation cases B10.3's `part.file.truncated` can't see —
      // reverse-proxy body limits, mid-upload TCP RST, NAS short-
      // writes — that produce a corrupt master.mp4 with the multipart
      // layer happily reporting success.
      //
      // Hard failure: throws out of the outer try block on any of:
      //   - ffprobe can't parse the file at all
      //   - no video stream present
      //   - format.duration <= 0 or < 50% of job.durationSec
      //   - on-disk size < 95% of ffprobe-declared format.size
      //
      // We do NOT want to fall back to the legacy <video> path on
      // pre-flight failure the way we fall back on pre-extract
      // failure. The legacy path also fails on a corrupt master.mp4
      // (Chrome's <video> can't load it any more reliably than
      // ffmpeg can decode it). Failing fast with a clear failedReason
      // is strictly better than spending 5-30 minutes producing a
      // one-frame export and leaving the user to figure out why.
      //
      // The fatal flag below is the mechanism by which this throw
      // bypasses the OUTER copy-try's catch block — that catch is
      // meant for "couldn't copy the file" (a soft fallback to no-
      // master export), not "the file we just copied is structurally
      // broken." The outer catch checks for `(err as any).rcFatal`
      // and re-throws so the job fails with a useful failedReason
      // rather than silently degrading.
      let probeResult: MasterProbeResult;
      try {
        probeResult = await probeStagedMaster(
          stageMasterPath,
          job.durationSec,
          log,
          signal,
        );
      } catch (preFlightErr) {
        (preFlightErr as Error & { rcFatal?: boolean }).rcFatal = true;
        throw preFlightErr;
      }

      // v0.36-phase-B10.6 — codec/container normalization.
      //
      // If the staged file isn't already H.264 in MP4 within the
      // 1080×1920 resolution cap, transcode in place. After this
      // step the staged file is guaranteed Chrome-decodable and
      // disk-efficient. See the long comment block on the
      // normalizeStagedMaster helper for the failure modes this
      // catches and why a 1080×1920 cap is the right ceiling.
      //
      // The normalize helper throws with rcFatal=true on transcode
      // failure, so the existing outer-catch rcFatal handling
      // re-throws past the soft-fallback path. A normalize failure
      // means the export can't proceed correctly (downstream will
      // fail too), so fail-fast with a clear log is the right call.
      //
      // v0.37.0a — Phase 1, upload-time master normalization.
      //
      // When the client has set `job.masterPreNormalized === true`,
      // the multipart `masterVideo` part already carries an H.264 /
      // MP4 / ≤1080×1920 / AAC file produced by the browser-side
      // normalize runner (apps/web/src/lib/normalizeMasterClient.ts).
      // The bytes are byte-equivalent (same ffmpeg args, both call
      // sites mirror this file's transcode args exactly) to what
      // `normalizeStagedMaster` would produce on the worker, so the in-job
      // transcode would just burn 60-180s of wall clock recreating
      // the same file. Skip it.
      //
      // Pre-flight (`probeStagedMaster`, above) still runs — it
      // guards against multipart truncation, NOT codec issues, and
      // that risk is independent of whether the client normalized.
      // If a 470 MB upload silently truncates to 23 MB, pre-flight
      // will catch it regardless of the masterPreNormalized flag.
      //
      // If the client lies (flag=true but bytes are raw HEVC), the
      // skip path will land in pre-extract or the <video> fallback
      // and produce a black export — same failure mode as a pre-
      // B10.6 export, no worse. The only sanctioned client is in
      // our own codebase; lying isn't a real attack surface.
      if (job.masterPreNormalized === true) {
        log(
          "B10.6 normalize: master pre-normalized at upload time, skipping in-worker transcode.",
        );
      } else {
        try {
          const normalized = await normalizeStagedMaster(
            stageMasterPath,
            masterExt,
            stageDir,
            probeResult,
            log,
            signal,
          );
          if (normalized.transcoded) {
            stageMasterPath = normalized.stagedPath;
            masterExt = normalized.ext;
          }
        } catch (normalizeErr) {
          // normalizeStagedMaster already marks transcode failures as
          // rcFatal; this catch is just to make the propagation explicit
          // and keep the call site grep-friendly. The throw escapes to
          // the outer copy-try's catch which re-throws past the soft
          // fallback.
          (normalizeErr as Error & { rcFatal?: boolean }).rcFatal = true;
          throw normalizeErr;
        }
      }

      // v0.36-phase-B10.6 — expose the (possibly normalized) staged
      // master path to the mux call site downstream. Pre-B10.6 the
      // mux pass read audio from job.masterVideoUrl (the raw upload
      // path), which for HEVC sources meant the audio extract had
      // to decode HEVC just to find audio timestamps — observed to
      // either stall or silently produce a zero-byte audio.m4a on
      // 4K iPhone .mov inputs. Reading audio from the normalized
      // H.264+AAC mp4 instead is a clean ffmpeg pass.
      effectiveMasterPath = stageMasterPath;

      // v0.38-phaseC2-step1 — HTML mutations extracted to
      // applyMasterHtmlSurgery(). Compute masterRelUrl here so the
      // pre-extract block below can use it for clone surgery filtering.
      const masterRelUrl = `master${masterExt}`;
      // ── v0.36-phase-B10 — pre-extract master frames + HTML surgery ──
      //
      // Architectural switch from <video>.currentTime seeking to
      // <img>.src swap. See PAGE_HOOK_SCRIPT Phase 1 for the runtime
      // side and CHANGELOG-v0.36-phase-B10-master-img-sequence.md
      // for the full rationale.
      //
      // Steps below run in order; each is gated on the prior one
      // succeeding so a pre-extract failure leaves the legacy <video>
      // path intact and the export still runs (slowly, with the
      // pre-B10 bugs).
      //
      //   1. ffmpeg-extract master.mp4 into stageDir/master-frames/
      //      as %06d.jpg at the export fps.
      //   2. Build MASTER_FRAME_URLS array of relative URLs
      //      ("./master-frames/000000.jpg", ...) the page sees from
      //      its origin. The catch-all stage server route at
      //      /stage/:jobId/* automatically serves these without
      //      index.ts changes.
      //   3. HTML surgery: rewrite <video id="master"> → <img id="master"
      //      class="master-frame" data-reelchain-master-img>; rewrite
      //      every <video class="pane-media" ... src="${masterRelUrl}">
      //      → <img class="pane-media master-frame" data-reelchain-
      //      master-clone-img>. ASSET videos (ai_video / stock_video
      //      pane src that is NOT masterRelUrl) are NOT touched —
      //      Phase 4 continues to handle them via <video>.currentTime
      //      seeks because they're short clips and the decoder cache
      //      problem doesn't manifest in their volume.
      //   4. MASTER_FRAME_URLS injection happens later (just before
      //      PAGE_HOOK_SCRIPT addInitScript) — see that site.
      //
      // The arrays/numbers populated here are read at the addInitScript
      // site below. Default to "no B10" so a pre-extract failure on
      // an exotic master.mp4 (corrupt, unreadable) falls back to the
      // legacy <video> path automatically.
      try {
        const masterFramesDir = path.join(stageDir, "master-frames");
        await fs.mkdir(masterFramesDir, { recursive: true });
        const preExtractFps = job.fps ?? 30;
        // v0.36-phase-B10.3 — compute expected frame count from the
        // declared reel duration. The sanity check inside
        // preExtractMasterFrames throws when the actual count is
        // <95% of this, so a truncated master.mp4 (Prem's reported
        // failure with a 470 MB master upload) trips into the
        // catch below instead of producing a stuck-on-frame-1
        // export.
        const expectedFrameCount = Math.round(
          job.durationSec * preExtractFps,
        );
        const extractedFrameCount = await preExtractMasterFrames(
          stageMasterPath,
          masterFramesDir,
          preExtractFps,
          log,
          expectedFrameCount,
          signal,
        );
        if (extractedFrameCount > 0) {
          // Build the URL list the page will see. Pad to FRAME_PAD
          // digits to match ffmpeg's %06d output.
          const urls: string[] = [];
          for (let f = 0; f < extractedFrameCount; f++) {
            urls.push(
              `./master-frames/${String(f).padStart(FRAME_PAD, "0")}.jpg`,
            );
          }
          masterFrameUrlsForInject = urls;
          masterFrameFpsForInject = preExtractFps;

          // v0.38-phaseC2-step1 — surgery moved out of pre-extract
          // try block. The applyMasterHtmlSurgery() call below the
          // try/catch handles both src rewrites (always) and the
          // <video>→<img> surgery (gated on masterFrameUrls non-empty).
        } else {
          log(
            "B10 pre-extract produced 0 frames; falling back to legacy <video> master path.",
          );
        }
      } catch (err) {
        log(
          `B10 pre-extract / surgery failed: ${(err as Error).message}. ` +
            "Falling back to legacy <video> master path.",
        );
      }

      // v0.38-phaseC2-step1 — single call site for all HTML mutations
      // tied to the staged master. Runs unconditionally (src rewrites
      // need to happen even when pre-extract failed); the function's
      // internal `if (masterFrameUrls.length > 0)` guard ensures the
      // B10 video→img surgery only fires when pre-extract succeeded.
      stageHtmlToWrite = applyMasterHtmlSurgery(
        stageHtmlToWrite,
        masterRelUrl,
        masterFrameUrlsForInject,
        log,
      );
    } catch (err) {
      // v0.36-phase-B10.5 — re-throw fatal errors past this catch.
      //
      // This catch is for soft failures during master staging
      // ("couldn't copy the file" — fall back to no-master export,
      // which produces a black video but keeps the worker functional
      // for smoke fixtures). Pre-flight failures tagged with
      // `rcFatal` are a different category: the file IS staged but
      // it's structurally broken, and continuing would produce a
      // useless one-frame export over 5-30 minutes of wall-clock.
      // Re-throw so the job fails with a clear failedReason that
      // the web app's /jobs/:id poll surfaces to the user.
      if ((err as Error & { rcFatal?: boolean }).rcFatal) {
        throw err;
      }
      log(
        `failed to copy master video into stage dir: ${(err as Error).message}`,
      );
    }
  } else if (job.masterVideoUrl && job.masterVideoUrl.startsWith("blob:")) {
    log(
      "WARNING: job.masterVideoUrl is a blob: URL — the worker can't " +
        "resolve these. Pass masterVideoFile (multipart upload) from " +
        "the client instead. Master video will not load.",
    );
  }

  return {
    effectiveMasterPath,
    masterFrameUrls: masterFrameUrlsForInject,
    masterFrameFps: masterFrameFpsForInject,
    stageHtml: stageHtmlToWrite,
  };
}
