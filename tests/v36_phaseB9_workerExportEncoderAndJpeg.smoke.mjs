// tests/v36_phaseB9_workerExportEncoderAndJpeg.smoke.mjs
//
// v0.36-phase-B9 — JPEG screenshot capture (fix-B3) + platform-aware
// H.264 encoder selection (fix-B5').
//
// Scope (see CHANGELOG-v0.36-phase-B9.md):
//   - fix-B3:  page.screenshot type PNG → JPEG quality 92. Frame
//              extension flips from .png → .jpg via FRAME_EXT
//              constant. framePattern in muxFramesToMp4 call uses
//              the same constant so write-side and read-side agree.
//   - fix-B5': mux.ts no longer hardcodes `libx264 -preset medium`.
//              Instead `detectEncoder()` probes `ffmpeg -encoders`
//              once (cached), honours REELCHAIN_ENCODER env
//              override, and selects:
//                * h264_videotoolbox if available (macOS path)
//                * h264_qsv if available AND /dev/dri exists
//                * libx264 -preset veryfast as fallback
//              h264_nvenc is opt-in only (NOT auto-detected) since
//              its encoder ship-bit is set whenever ffmpeg was
//              built with --enable-nvenc regardless of whether a
//              GPU is actually present at runtime.
//
// Static-only checks (no Playwright, no Redis, no actual encoder
// probe). Runtime probe behaviour is exercised by a deploy on
// MacBook with REELCHAIN_ENCODER unset and EXPORT_TIMING_LOG=1 —
// the worker log emits a `[encoder] using ...` line that
// confirms auto-detection picked the right encoder.
//
// Run: node tests/v36_phaseB9_workerExportEncoderAndJpeg.smoke.mjs
// Exit 0 on all PASS, 1 on any FAIL.

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// v0.38-phaseC1 — the monolithic apps/export-worker/src/exportReel.ts
// was decomposed into apps/export-worker/src/exportReel/* (10 files).
// The shim at apps/export-worker/src/exportReel.ts is now ~19 lines.
// This smoke pre-dates the decomposition and reads exportReel.ts as
// one big string to grep substrings in. The helper below returns the
// concatenation of (the shim + every file under exportReel/) so all
// existing substring assertions resolve regardless of which module
// the substring landed in post-C1. Call sites switch from
// `__c1ReadWorker(exportReelPath)` to
// `__c1ReadWorker(exportReelPath)`.
import { readdirSync as __readdirSync } from "node:fs";

function __c1ReadWorker(p) {
  const isExportReel =
    typeof p === "string" &&
    (p.endsWith("/apps/export-worker/src/exportReel.ts") ||
      p.endsWith("\\apps\\export-worker\\src\\exportReel.ts"));
  if (!isExportReel) return readFileSync(p, "utf8");
  // Resolve the exportReel/ directory relative to the path the test
  // was about to read — that's the per-test repoRoot the harness
  // computed, so this works without re-deriving it.
  const dir = p.replace(/exportReel\.ts$/, "exportReel");
  const parts = [readFileSync(p, "utf8")];
  for (const name of __readdirSync(dir)) {
    parts.push(readFileSync(dir + "/" + name, "utf8"));
  }
  return parts.join("\n\n");
}


const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) { passes += 1; console.log(`PASS: ${msg}`); }
function fail(msg) { failures += 1; console.error(`FAIL: ${msg}`); }
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle).slice(0, 200)}`);
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle).slice(0, 200)}`);
}
function assertMatches(name, str, re) {
  if (typeof str === "string" && re.test(str)) pass(name);
  else fail(`${name}: did not match ${re}`);
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name); else fail(`${name}${hint ? " — " + hint : ""}`);
}
function countMatches(str, re) {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  let n = 0; let m;
  while ((m = g.exec(str)) !== null) {
    n++;
    if (m.index === g.lastIndex) g.lastIndex++;
  }
  return n;
}

const exportReelPath = join(repoRoot, "apps", "export-worker", "src", "exportReel.ts");
const muxPath = join(repoRoot, "apps", "export-worker", "src", "mux.ts");
assertTrue("apps/export-worker/src/exportReel.ts exists", existsSync(exportReelPath));
assertTrue("apps/export-worker/src/mux.ts exists", existsSync(muxPath));
if (!existsSync(exportReelPath) || !existsSync(muxPath)) {
  console.log(`\n${passes} passed, ${failures} failed`); process.exit(1);
}

const exportReel = __c1ReadWorker(exportReelPath);
const mux = readFileSync(muxPath, "utf8");

// ════════════════════════════════════════════════════════════════
// PART 1 — fix-B3: JPEG frame capture
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 1: fix-B3 (PNG → JPEG quality 92) ────────────────────");

// FRAME_EXT and FRAME_QUALITY constants exist at module scope.
assertContains(
  "fix-B3: FRAME_EXT constant set to \"jpg\"",
  exportReel,
  'const FRAME_EXT = "jpg"',
);
assertContains(
  "fix-B3: FRAME_QUALITY constant set to 92",
  exportReel,
  "const FRAME_QUALITY = 92",
);
assertContains(
  "fix-B3: SCREENSHOT_TYPE typed as union to allow future format toggle",
  exportReel,
  'SCREENSHOT_TYPE: "jpeg" | "png" = "jpeg"',
);

// page.screenshot call uses JPEG with quality.
assertMatches(
  "fix-B3: page.screenshot uses SCREENSHOT_TYPE",
  exportReel,
  /page\.screenshot\(\{[\s\S]{0,200}?type:\s*SCREENSHOT_TYPE/,
);
assertMatches(
  "fix-B3: page.screenshot passes FRAME_QUALITY",
  exportReel,
  /page\.screenshot\(\{[\s\S]{0,200}?quality:\s*FRAME_QUALITY/,
);

// page.screenshot must NOT carry omitBackground (silently ignored
// for JPEG, but cleaner to drop).
assertNotContains(
  "fix-B3: page.screenshot does NOT carry omitBackground (JPEG-irrelevant)",
  // narrow check: look inside the page.screenshot call only
  (exportReel.match(/page\.screenshot\(\{[\s\S]{0,300}?\}\)/) || [""])[0],
  "omitBackground",
);

// outPath construction uses FRAME_EXT.
assertMatches(
  "fix-B3: outPath construction uses FRAME_EXT",
  exportReel,
  /\$\{String\(i\)\.padStart\(FRAME_PAD,\s*"0"\)\}\.\$\{FRAME_EXT\}/,
);

// framePattern in muxFramesToMp4 call uses FRAME_EXT so write-side
// and read-side agree.
assertMatches(
  "fix-B3: muxFramesToMp4 framePattern uses FRAME_EXT",
  exportReel,
  /framePattern:\s*`%0\$\{FRAME_PAD\}d\.\$\{FRAME_EXT\}`/,
);

// No surviving .png file extension references in the frame-write
// or mux-call paths.
const pngFileRefs = countMatches(
  exportReel,
  /padStart\(FRAME_PAD,\s*"0"\)\}\.png/,
);
assertTrue(
  "fix-B3: no `.png` literal in outPath construction",
  pngFileRefs === 0,
  `${pngFileRefs} surviving references`,
);
const pngPatternRefs = countMatches(
  exportReel,
  /framePattern:\s*`%0\$\{FRAME_PAD\}d\.png`/,
);
assertTrue(
  "fix-B3: no `.png` literal in framePattern construction",
  pngPatternRefs === 0,
  `${pngPatternRefs} surviving references`,
);

// ════════════════════════════════════════════════════════════════
// PART 2 — fix-B5': encoder probe + selection in mux.ts
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 2: fix-B5' (platform-aware encoder selection) ────────");

// Detection infrastructure present.
assertContains(
  "fix-B5': detectEncoder function defined",
  mux,
  "async function detectEncoder(",
);
assertContains(
  "fix-B5': buildEncoderConfig helper present",
  mux,
  "function buildEncoderConfig(",
);
assertContains(
  "fix-B5': listFfmpegEncoders probe present",
  mux,
  "function listFfmpegEncoders(",
);
assertContains(
  "fix-B5': devDriExists helper present",
  mux,
  "async function devDriExists(",
);

// Cached encoder config.
assertContains(
  "fix-B5': encoder config is cached module-level",
  mux,
  "let _cachedEncoderConfig",
);

// Env override path.
assertContains(
  "fix-B5': REELCHAIN_ENCODER env var honored",
  mux,
  "process.env.REELCHAIN_ENCODER",
);

// All four encoder names handled in the switch.
const encoderNames = [
  "h264_videotoolbox",
  "h264_qsv",
  "h264_nvenc",
  "libx264",
];
for (const name of encoderNames) {
  assertContains(
    `fix-B5': buildEncoderConfig handles "${name}"`,
    mux,
    `case "${name}":`,
  );
}

// h264_nvenc is NOT auto-selected (only via override).
assertMatches(
  "fix-B5': h264_nvenc is opt-in only (no auto-detect branch)",
  mux,
  /h264_nvenc is NOT auto-selected/,
);

// /dev/dri gate is applied to h264_qsv auto-selection.
assertMatches(
  "fix-B5': h264_qsv auto-detect requires /dev/dri",
  mux,
  /available\.has\("h264_qsv"\)\s*&&\s*\(await devDriExists\(\)\)/,
);

// libx264 fallback uses veryfast preset (not medium).
assertMatches(
  "fix-B5': libx264 fallback uses -preset veryfast",
  mux,
  /case "libx264":[\s\S]{0,500}?"-preset",\s*\n?\s*"veryfast"/,
);

// libx264 preset medium is gone.
assertNotContains(
  "fix-B5': pre-B9 `-preset medium` is gone",
  mux,
  '"medium"',
);

// h264_videotoolbox config maps crf → q:v.
assertMatches(
  "fix-B5': h264_videotoolbox uses -q:v with mapped crf",
  mux,
  /case "h264_videotoolbox":[\s\S]{0,800}?"-q:v"[\s\S]{0,200}?100 - \(crf - 18\) \* 4/,
);

// h264_qsv config uses -global_quality and nv12.
assertMatches(
  "fix-B5': h264_qsv uses -global_quality with crf",
  mux,
  /case "h264_qsv":[\s\S]{0,300}?"-global_quality"[\s\S]{0,80}?String\(crf\)/,
);
assertMatches(
  "fix-B5': h264_qsv uses nv12 pixel format",
  mux,
  /case "h264_qsv":[\s\S]{0,400}?"-pix_fmt",\s*\n?\s*"nv12"/,
);

// Encoder logging: each branch emits a `[encoder] using ...` line.
const encoderLogCount = countMatches(
  mux,
  /log\(`\[encoder\] using \$\{cfg\.encoder\} \(source:/,
);
assertTrue(
  "fix-B5': all selection branches emit [encoder] log line",
  encoderLogCount >= 3,
  `expected ≥3 (override + videotoolbox + qsv + fallback), found ${encoderLogCount}`,
);

// muxFramesToMp4 awaits detectEncoder before constructing encodeArgs.
assertMatches(
  "fix-B5': muxFramesToMp4 awaits detectEncoder()",
  mux,
  /const encoderConfig = await detectEncoder\(/,
);
assertContains(
  "fix-B5': encoder args spread into encodeArgs from detected config",
  mux,
  "...encoderConfig.encoderArgs",
);

// Probe-failure path: logs warning and falls back to libx264.
assertContains(
  "fix-B5': probe failure logs warning",
  mux,
  "ffmpeg -encoders probe failed",
);
assertMatches(
  "fix-B5': probe failure falls back to libx264 with source label",
  mux,
  /buildEncoderConfig\(\s*"libx264",\s*crf,\s*"probe-failed"/,
);

// ════════════════════════════════════════════════════════════════
// PART 3 — Pre-B9 invariants preserved
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 3: pre-B9 invariants preserved ───────────────────────");

// B9.1 master-seek timeout reverted to 500 ms (B8.1's 100ms ceiling
// was too aggressive and caused slideshow-on-master output).
assertMatches(
  "preserved: master setTimeout reverted to 500ms (B9.1)",
  exportReel,
  /master\.removeEventListener\("seeked", done\);[\s\S]{0,200}?\},\s*500\);/,
);

// B8 fix-A2 cache logic intact.
assertContains(
  "preserved: fix-A2 cache declaration present (B8)",
  exportReel,
  "var _lastMasterCurrentTimeAtCloneSeek = NaN",
);

// B8 fix-C Phase 5 single rAF intact.
const rafTwiceCalls = countMatches(exportReel, /waitForRafsTwice\(\)/g);
assertTrue(
  "preserved: waitForRafsTwice() still called twice (ready + Phase 2)",
  rafTwiceCalls === 2,
  `count was ${rafTwiceCalls}`,
);

// B7 instrumentation surface intact.
assertContains(
  "preserved: TIMING_ENABLED gate in exportReel.ts",
  exportReel,
  'process.env.EXPORT_TIMING_LOG === "1"',
);
assertContains(
  "preserved: TIMING_ENABLED gate in mux.ts",
  mux,
  'process.env.EXPORT_TIMING_LOG === "1"',
);
assertContains(
  "preserved: [summary] line still emitted",
  exportReel,
  "[summary] reel=",
);

// Mux yuv420p preserved for non-qsv encoders (iPhone/QuickTime
// compatibility). videotoolbox + nvenc + libx264 all use yuv420p.
// qsv uses nv12 (Intel's preferred path).
const yuv420Count = countMatches(mux, /"yuv420p"/);
assertTrue(
  "preserved: yuv420p still used by non-qsv encoders",
  yuv420Count >= 3,
  `expected ≥3 (videotoolbox + nvenc + libx264), found ${yuv420Count}`,
);

// -movflags +faststart preserved (streamable / progressive download).
assertContains(
  "preserved: -movflags +faststart present",
  mux,
  '"+faststart"',
);

// AAC audio preserved.
assertContains(
  "preserved: AAC audio codec preserved",
  mux,
  '"-c:a", "aac"',
);

// ════════════════════════════════════════════════════════════════
// PART 4 — Companion changelog
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 4: companion changelog ───────────────────────────────");

const changelogPath = join(repoRoot, "CHANGELOG-v0.36-phase-B9.md");
assertTrue("CHANGELOG-v0.36-phase-B9.md exists", existsSync(changelogPath));
if (existsSync(changelogPath)) {
  const changelog = readFileSync(changelogPath, "utf8");
  assertContains("changelog: documents fix-B3 (JPEG)", changelog, "fix-B3");
  assertContains("changelog: documents fix-B5' (encoder)", changelog, "fix-B5");
  assertContains("changelog: mentions h264_videotoolbox", changelog, "h264_videotoolbox");
  assertContains("changelog: mentions REELCHAIN_ENCODER env override", changelog, "REELCHAIN_ENCODER");
  assertContains("changelog: references B8.1 predecessor", changelog, "B8.1");
  assertContains("changelog: hand-off mentions [encoder] log line", changelog, "[encoder]");
  assertContains("changelog: notes h264_nvenc not auto-selected", changelog, "nvenc");
}

// ════════════════════════════════════════════════════════════════
// Report
// ════════════════════════════════════════════════════════════════
console.log(`\n──────────────────────────────────────────────────────────────`);
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
process.exit(0);
