// tests/muxCleanup.smoke.mjs
//
// fix-r4-2 — Temp-file hygiene in mux.ts.
//
// Tests:
//   TC-M1: audioFilename: two distinct jobIds produce two distinct paths
//   TC-M2: audioFilename: undefined jobId falls back to "audio.m4a"
//   TC-M3: audioFilename: per-job path is in same dir as outputPath
//   TC-M4: encode failure: error propagates correctly (outputPath cleanup safe)
//   TC-M5: audio cleanup in finally: audio file deleted on encode failure
//
// Run: npx tsx tests/muxCleanup.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

const { audioFilename, muxFramesToMp4 } = await import(
  join(repoRoot, "apps/export-worker/src/mux.ts")
);

// ── Test infrastructure ─────────────────────────────────────────
let failures = 0;
let passes = 0;
function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? " (" + hint + ")" : ""}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

// ── TC-M1: two distinct jobIds produce two distinct paths ───────
{
  const p1 = audioFilename("/out/job.mp4", "123");
  const p2 = audioFilename("/out/job.mp4", "456");
  assertTrue("TC-M1 distinct paths for distinct jobIds", p1 !== p2);
  assertTrue(
    "TC-M1 path for jobId 123 contains audio-123",
    path.basename(p1).includes("audio-123"),
  );
  assertTrue(
    "TC-M1 path for jobId 456 contains audio-456",
    path.basename(p2).includes("audio-456"),
  );
  assertEq(
    "TC-M1 both paths in same dir as outputPath",
    path.dirname(p1),
    path.dirname("/out/job.mp4"),
  );
}

// ── TC-M2: undefined jobId falls back to "audio.m4a" ───────────
{
  assertEq(
    "TC-M2 basename with explicit undefined jobId",
    path.basename(audioFilename("/out/job.mp4", undefined)),
    "audio.m4a",
  );
  assertEq(
    "TC-M2 basename with no jobId argument",
    path.basename(audioFilename("/out/job.mp4")),
    "audio.m4a",
  );
}

// ── TC-M3: per-job path is in same dir as outputPath ───────────
{
  const outputPath = "/tmp/exports/abc.mp4";
  const audioPath = audioFilename(outputPath, "job42");
  assertEq(
    "TC-M3 audio dir matches output dir",
    path.dirname(audioPath),
    path.dirname(outputPath),
  );
}

// ── TC-M4: encode failure: error propagates correctly ──────────
// masterVideoUrl: null skips Pass 1 entirely. _runFfmpegFn is only
// called for the encode pass (Pass 2), which throws. Verifies the
// error propagates out of muxFramesToMp4 unchanged. The
// fs.unlink(outputPath).catch(()=>{}) in the catch branch is safe
// even when the file doesn't exist (ENOENT is suppressed).
{
  const tmpdir = os.tmpdir();
  let threw = false;
  let thrownMessage = null;
  try {
    await muxFramesToMp4({
      masterVideoUrl: null,
      outputPath: join(tmpdir, "test-job-tc-m4.mp4"),
      fps: 30,
      durationSec: 1,
      crf: 20,
      framesDir: tmpdir,
      framePattern: "%06d.jpg",
      _runFfmpegFn: async () => {
        throw new Error("encode failed (mock)");
      },
      log: () => {},
    });
  } catch (err) {
    threw = true;
    thrownMessage = err.message;
  }
  assertTrue("TC-M4 muxFramesToMp4 throws on encode failure", threw);
  assertTrue(
    "TC-M4 mock error message preserved through cleanup",
    thrownMessage === "encode failed (mock)",
  );
}

// ── TC-M5: audio file cleaned on encode failure (injectable path) ─
// Strategy:
//   1. Pre-create a real file at audioFilename(outputPath, jobId) to
//      simulate a successful Pass 1 audio extraction.
//   2. _runFfmpegFn: call 1 (Pass 1) succeeds → haveAudio = true.
//      call 2 (encode) throws → triggers the finally block.
//   3. Assert the audio file was deleted by the finally block.
//
// The existsSync check happens inside the test's catch block, which
// runs AFTER muxFramesToMp4's finally has executed (JS awaits the
// inner finally before rejecting the outer promise).
{
  const tmpDir = mkdtempSync(join(os.tmpdir(), "mux-test-"));
  const outputPath = join(tmpDir, "out.mp4");
  const jobId = "smoke-job-tc-m5";
  const audioPath = audioFilename(outputPath, jobId);

  writeFileSync(audioPath, "dummy audio content");
  assertTrue("TC-M5 audio file exists before mux call", existsSync(audioPath));

  let callCount = 0;
  const mockRunFfmpegFn = async () => {
    callCount += 1;
    if (callCount === 1) return; // Pass 1 succeeds → haveAudio = true
    throw new Error("encode failed (mock)");
  };

  let threw = false;
  let audioFileExistsAfterMux = true; // pessimistic default
  try {
    await muxFramesToMp4({
      masterVideoUrl: "dummy",
      outputPath,
      fps: 30,
      durationSec: 1,
      crf: 20,
      framesDir: tmpDir,
      framePattern: "%06d.jpg",
      jobId,
      _runFfmpegFn: mockRunFfmpegFn,
      log: () => {},
    });
  } catch {
    threw = true;
    // Check BEFORE the tmpDir cleanup below so we're testing what
    // muxFramesToMp4's finally did, not what our own cleanup did.
    audioFileExistsAfterMux = existsSync(audioPath);
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }

  assertTrue("TC-M5 muxFramesToMp4 threw on encode failure", threw);
  assertTrue(
    "TC-M5 audio file deleted by finally block before error propagated",
    !audioFileExistsAfterMux,
  );
}

// ── Summary ─────────────────────────────────────────────────────
console.log("");
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
