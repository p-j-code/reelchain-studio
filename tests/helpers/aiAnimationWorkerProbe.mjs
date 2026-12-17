// tests/helpers/aiAnimationWorkerProbe.mjs
//
// v0.32 Phase A6 — ffprobe + frame extraction helper.
//
// Pulls metadata + samples mean luminance from a worker-exported
// MP4. Two purposes:
//
//   1. ffprobe sanity (duration / frame count / dimensions).
//      Encoder drift / muxer truncation / wrong fps would surface
//      here BEFORE we even bother pixel-diffing.
//
//   2. Mean luminance at sampled times. The "no surprise black
//      frame" heuristic: every scene start should have SOMETHING
//      visible. If mean luminance is near zero, the most likely
//      causes are (a) missing animation-fill-mode (animation ends,
//      reverts to opacity:0 base state, frame is black), (b)
//      worker freeze-timing drift (scene didn't activate),
//      (c) catastrophic render failure. Threshold (8/255) is
//      deliberately generous; we're catching "everything is
//      black", not calibrating brightness.
//
// Also exposes `extractFrameAt` for the smoke's multi-frame parity
// check — one MP4 export per row, extract 3 frames at different
// scene offsets, pixel-diff each against a preview frame at the
// same offset.
//
// All three functions are pure wrappers around the system `ffmpeg`
// and `ffprobe` binaries. No dependence on the node ffmpeg
// bindings — the worker already requires these binaries in its
// docker image, and the smokes run in the same environment.
//
// Filename `.mjs` per the smoke convention (see A5 helper headers
// for the rationale).

import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { PNG } from "pngjs";

const execFileP = promisify(execFile);

/**
 * @typedef {Object} LuminanceSample
 * @property {number} tSec           Absolute time in seconds within the MP4.
 * @property {number} meanLuminance  Mean luminance in [0..255], computed
 *                                   as 0.299·R + 0.587·G + 0.114·B over
 *                                   every pixel of the extracted frame.
 */

/**
 * @typedef {Object} ProbeResult
 * @property {number}            durationSec        Container duration from ffprobe.
 * @property {number}            frameCount         Counted-not-claimed frame count
 *                                                  (nb_read_frames, not nb_frames —
 *                                                  the latter is unreliable across
 *                                                  containers per the brief).
 * @property {number}            width
 * @property {number}            height
 * @property {LuminanceSample[]} luminanceAtSamples
 */

/**
 * Run ffprobe + per-sample ffmpeg seek + luminance computation.
 *
 * @param {Object} opts
 * @param {string}   opts.mp4Path
 * @param {number[]} opts.luminanceSampleTimes  Times (seconds) to sample at.
 * @param {string}   opts.tmpDir                Intermediate PNG dir.
 * @returns {Promise<ProbeResult>}
 */
export async function probeMp4(opts) {
  const { mp4Path, luminanceSampleTimes, tmpDir } = opts;
  if (!fs.existsSync(mp4Path)) {
    throw new Error(`probeMp4: input MP4 does not exist: ${mp4Path}`);
  }
  fs.mkdirSync(tmpDir, { recursive: true });

  // ── Duration (format-level) ───────────────────────────────────
  const { stdout: durOut } = await execFileP("ffprobe", [
    "-v",
    "quiet",
    "-of",
    "csv=p=0",
    "-show_entries",
    "format=duration",
    mp4Path,
  ]);
  const durationSec = parseFloat(durOut.trim());
  if (!isFinite(durationSec)) {
    throw new Error(
      `probeMp4: ffprobe returned non-finite duration: "${durOut.trim()}"`,
    );
  }

  // ── Frame count (counted, not claimed) ────────────────────────
  // The brief calls out: nb_frames is unreliable across containers,
  // -count_frames + nb_read_frames is the truth. We follow that.
  const { stdout: framesOut } = await execFileP("ffprobe", [
    "-v",
    "quiet",
    "-of",
    "csv=p=0",
    "-count_frames",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=nb_read_frames",
    mp4Path,
  ]);
  const frameCount = parseInt(framesOut.trim(), 10);
  if (!Number.isFinite(frameCount)) {
    throw new Error(
      `probeMp4: ffprobe returned non-numeric frame count: "${framesOut.trim()}"`,
    );
  }

  // ── Dimensions ────────────────────────────────────────────────
  const { stdout: dimOut } = await execFileP("ffprobe", [
    "-v",
    "quiet",
    "-of",
    "csv=p=0",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height",
    mp4Path,
  ]);
  const dimParts = dimOut.trim().split(",");
  const width = parseInt(dimParts[0], 10);
  const height = parseInt(dimParts[1], 10);
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    throw new Error(
      `probeMp4: ffprobe returned non-numeric dimensions: "${dimOut.trim()}"`,
    );
  }

  // ── Luminance samples ─────────────────────────────────────────
  // For each requested time, extract a single frame with ffmpeg
  // and compute mean Y from the PNG bytes. -ss BEFORE -i is the
  // fast keyframe-snap seek; the brief acknowledges this is fine
  // for 30fps clips of our length. Accurate seek (-ss after -i)
  // gives identical results on these test clips and is much
  // slower.
  const luminanceAtSamples = [];
  for (const tSec of luminanceSampleTimes) {
    const framePath = path.join(
      tmpDir,
      `lum-${tSec.toFixed(3).replace(".", "_")}.png`,
    );
    await execFileP("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-ss",
      tSec.toFixed(3),
      "-i",
      mp4Path,
      "-vframes",
      "1",
      "-f",
      "image2",
      framePath,
    ]);
    luminanceAtSamples.push({
      tSec,
      meanLuminance: computeMeanLuminance(framePath),
    });
  }

  return {
    durationSec,
    frameCount,
    width,
    height,
    luminanceAtSamples,
  };
}

/**
 * Extract a single frame at the given absolute time.
 *
 * The smoke calls this 3× per matrix row (one MP4, three offsets)
 * for the multi-frame parity check — far cheaper than re-running
 * the worker export 3× per row.
 *
 * @param {Object} opts
 * @param {string} opts.mp4Path
 * @param {number} opts.tSec
 * @param {string} opts.outPath  Where to write the extracted PNG.
 * @returns {Promise<void>}
 */
export async function extractFrameAt(opts) {
  const { mp4Path, tSec, outPath } = opts;
  if (!fs.existsSync(mp4Path)) {
    throw new Error(`extractFrameAt: input MP4 does not exist: ${mp4Path}`);
  }
  await execFileP("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-ss",
    tSec.toFixed(3),
    "-i",
    mp4Path,
    "-vframes",
    "1",
    "-f",
    "image2",
    outPath,
  ]);
}

/**
 * Compute the mean of (0.299·R + 0.587·G + 0.114·B) across every
 * pixel of a PNG. Returns a value in [0..255].
 *
 * Used inside probeMp4. Exposed for tests that need to sample a
 * single PNG outside the probe pipeline.
 *
 * @param {string} pngPath
 * @returns {number}
 */
export function computeMeanLuminance(pngPath) {
  const png = PNG.sync.read(fs.readFileSync(pngPath));
  const data = png.data; // RGBA, 4 bytes/pixel
  const pixelCount = png.width * png.height;
  if (pixelCount === 0) return 0;
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    // Y = 0.299·R + 0.587·G + 0.114·B (Rec.601 luma; same
    // weighting used by ffmpeg's `signalstats` filter, matches
    // perceptual brightness well enough for an all-black-frame
    // sniff test).
    total += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  return total / pixelCount;
}
