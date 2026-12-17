// tests/v36_phaseB7_workerExportTiming.smoke.mjs
//
// v0.36-phase-B7 — worker export wall-clock instrumentation static
// guard.
//
// The patch landed in apps/export-worker/src/exportReel.ts and
// apps/export-worker/src/mux.ts as an instrumentation-only diff:
// when process.env.EXPORT_TIMING_LOG is unset the path is
// byte-identical (modulo a tiny added boolean check); when set to
// "1" the worker emits per-phase wall-clock timing and a unified
// `[summary]` log line at the end of the export.
//
// This smoke does NOT spin up a real worker (no Playwright, no
// Redis, no browser). It performs STATIC checks against the patched
// source files to enforce the four contract invariants from §7 of
// CHANGELOG-v0.36-phase-B7-...md:
//
//   1) The TIMING_ENABLED gate exists in BOTH exportReel.ts and
//      mux.ts and reads from process.env.EXPORT_TIMING_LOG.
//   2) Every measurement write is downstream of a TIMING_ENABLED
//      (TS-side) or timingEnabled() (page-side) check — no
//      unconditional `performance.now()` accumulation.
//   3) The [summary] emit covers the field set §3.5 enumerates.
//      Missing any field is a test failure.
//   4) The pane-seek `seekTo` timeout fallback still resolves the
//      Promise. The instrumentation MUST NOT change the
//      externally-visible behaviour of seekTo (i.e. resolves at
//      either the seeked event OR the 500 ms fallback, whichever
//      comes first). Regression here would silently re-introduce
//      the H1 source of confusion.
//
// Run: node tests/v36_phaseB7_workerExportTiming.smoke.mjs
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

// ── Tiny harness, matching the style of v31_0qPreviewAnimPhase1.smoke.mjs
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
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected to contain ${JSON.stringify(needle).slice(0, 200)}, got ${typeof str === "string" ? str.slice(0, 200) + "…" : JSON.stringify(str)}`,
    );
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? " — " + hint : ""}`);
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected NOT to contain ${JSON.stringify(needle).slice(0, 200)}`,
    );
}
function assertMatches(name, str, re) {
  if (typeof str === "string" && re.test(str)) pass(name);
  else fail(`${name}: did not match ${re}`);
}
function countMatches(str, re) {
  // Build a global version of re; assume re isn't already global.
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  let n = 0;
  let m;
  while ((m = g.exec(str)) !== null) {
    n++;
    if (m.index === g.lastIndex) g.lastIndex++; // empty-match safety
  }
  return n;
}

// ════════════════════════════════════════════════════════════════
// Read the patched source files. If the files don't exist (e.g.
// running against an unpatched tree), the smoke test fails early
// with a clear message — the contract is "patch applied" so absence
// of patch IS a contract violation.
// ════════════════════════════════════════════════════════════════

const exportReelPath = join(
  repoRoot,
  "apps",
  "export-worker",
  "src",
  "exportReel.ts",
);
const muxPath = join(repoRoot, "apps", "export-worker", "src", "mux.ts");

assertTrue("apps/export-worker/src/exportReel.ts exists", existsSync(exportReelPath));
assertTrue("apps/export-worker/src/mux.ts exists", existsSync(muxPath));
if (!existsSync(exportReelPath) || !existsSync(muxPath)) {
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(1);
}

const exportReel = __c1ReadWorker(exportReelPath);
const mux = readFileSync(muxPath, "utf8");

// ════════════════════════════════════════════════════════════════
// PART 1 — TIMING_ENABLED gate exists in both files
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 1: TIMING_ENABLED gate ───────────────────────────");

assertContains(
  "exportReel.ts: TIMING_ENABLED constant exists",
  exportReel,
  "const TIMING_ENABLED",
);
assertContains(
  "exportReel.ts: TIMING_ENABLED reads from EXPORT_TIMING_LOG env",
  exportReel,
  'process.env.EXPORT_TIMING_LOG === "1"',
);
assertContains(
  "mux.ts: TIMING_ENABLED constant exists",
  mux,
  "const TIMING_ENABLED",
);
assertContains(
  "mux.ts: TIMING_ENABLED reads from EXPORT_TIMING_LOG env",
  mux,
  'process.env.EXPORT_TIMING_LOG === "1"',
);

// ════════════════════════════════════════════════════════════════
// PART 2 — Every measurement write is gated
//
// We grep for `performance.now()` calls and confirm each one is
// either (a) inside a `TIMING_ENABLED ?` ternary, (b) inside a
// `if (TIMING_ENABLED)` block, (c) inside `timingEnabled()`
// (page-hook side), or (d) inside the `tick()` helper which is
// gated AT CALL SITES rather than in its body. The structural
// scan reads ±5 lines around each match so single-line `if`
// gates on the previous line are recognised.
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 2: gated accumulation ─────────────────────────────");

/**
 * Return the ±N source lines around a character offset.
 * Used for gate-proximity heuristics that need to see the
 * surrounding control-flow block, not just adjacent text.
 */
function lineWindowAround(source, charOffset, linesBefore, linesAfter) {
  const before = source.slice(0, charOffset);
  const after = source.slice(charOffset);
  const beforeLines = before.split("\n");
  const afterLines = after.split("\n");
  const startIdx = Math.max(0, beforeLines.length - linesBefore - 1);
  const endIdx = Math.min(afterLines.length, linesAfter + 1);
  return (
    beforeLines.slice(startIdx).join("\n") +
    afterLines.slice(0, endIdx).join("\n")
  );
}

/**
 * Is this `performance.now()` match acceptably gated? Acceptable means:
 *   - within 5 lines of `TIMING_ENABLED` (TS-side)
 *   - within 5 lines of `timingEnabled()` (page-hook side)
 *   - inside the `function tick()` body (gated at call sites)
 */
function isPerfNowGated(source, charOffset) {
  const window = lineWindowAround(source, charOffset, 5, 2);
  if (window.includes("TIMING_ENABLED")) return true;
  if (window.includes("timingEnabled()")) return true;
  // tick() body — explicit narrow check. The whole point of tick is
  // it's a thin helper around performance.now() gated AT CALLERS.
  if (/function tick\(\)\s*\{\s*return performance\.now\(\)/.test(window)) {
    return true;
  }
  return false;
}

const perfNowMatches = [...exportReel.matchAll(/performance\.now\(\)/g)];
let ungatedFound = 0;
for (const m of perfNowMatches) {
  if (!isPerfNowGated(exportReel, m.index)) ungatedFound++;
}
assertTrue(
  `exportReel.ts: all ${perfNowMatches.length} performance.now() calls are gated`,
  ungatedFound === 0,
  `${ungatedFound} ungated occurrences found`,
);

const muxPerfNow = [...mux.matchAll(/performance\.now\(\)/g)];
let muxUngated = 0;
for (const m of muxPerfNow) {
  // mux.ts has no page hook so timingEnabled() doesn't apply; only
  // TIMING_ENABLED counts. Structural ±5-line scan.
  const window = lineWindowAround(mux, m.index, 5, 2);
  if (!window.includes("TIMING_ENABLED")) muxUngated++;
}
assertTrue(
  `mux.ts: all ${muxPerfNow.length} performance.now() calls are gated`,
  muxUngated === 0,
  `${muxUngated} ungated occurrences found`,
);

// PAGE_HOOK_SCRIPT side: snap() writes should all be downstream of
// timingEnabled() — exception is the one-time WebGL probe (gated
// on _webglRendererProbed instead) and the initial structure
// zero-init.
const snapWrites = [
  ...exportReel.matchAll(/snap\(\)\.\w+\s*(?:\+=|=|\+\+|--)/g),
];
assertTrue(
  "exportReel.ts: page hook has snap() writes (instrumentation surface present)",
  snapWrites.length >= 4,
  `expected ≥4 snap() writes inside PAGE_HOOK_SCRIPT, found ${snapWrites.length}`,
);
let snapUngated = 0;
for (const m of snapWrites) {
  // 15 lines back is enough to catch the WebGL-probe outer gate
  // (`if (timingEnabled() && !snap()._webglRendererProbed)`) for
  // the `snap().webglRenderer = ...` writes inside its nested
  // if/else branches.
  const window = lineWindowAround(exportReel, m.index, 15, 2);
  if (
    !window.includes("timingEnabled()") &&
    !window.includes("_webglRendererProbed")
  ) {
    snapUngated++;
  }
}
assertTrue(
  `exportReel.ts: all ${snapWrites.length} snap() writes are gated on timingEnabled()`,
  snapUngated === 0,
  `${snapUngated} ungated snap() writes found`,
);

// ════════════════════════════════════════════════════════════════
// PART 3 — [summary] line covers the §3.5 field set
//
// The emit lives in `emitSummaryLine`. We grep the source for each
// expected field token. Adding a new field requires adding it here
// — the test enforces the schema.
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 3: [summary] field set ────────────────────────────");

const requiredFields = [
  "reel=",
  "dur=",
  "frames=",
  "wall=",
  "capture.total=",
  "setTime.avg=",
  "screenshot.avg=",
  "master.avg=",
  // v0.36-phase-B9.1 — master.timeouts counter added alongside
  // panes.timeouts so master-seek timeout regressions surface in
  // the [summary] line instead of being silent.
  "master.timeouts=",
  "anims.avg=",
  "panes.avg=",
  "panes.timeouts=",
  "raf.avg=",
  "mux.extractAudioMs=",
  "mux.encodeMs=",
  "mux.ffmpegFps=",
  "chromeMaxRSS=",
  "workDirPeak=",
  "swapCachedDelta=",
  "frameBytes.avg=",
  "gpuPath=",
  "webglRendererLen=",
];
for (const field of requiredFields) {
  assertContains(`[summary] field "${field}" present`, exportReel, field);
}

// The emit must live inside `function emitSummaryLine`. Otherwise a
// developer could move the emit outside and lose the gate.
assertContains(
  "exportReel.ts: emitSummaryLine function exists",
  exportReel,
  "function emitSummaryLine",
);
assertContains(
  "exportReel.ts: [summary] log lives inside emitSummaryLine",
  exportReel,
  "[summary] reel=",
);

// Call-site gate. emitSummaryLine is called from exportReel and
// MUST be inside an `if (TIMING_ENABLED)` block (not just inside
// the function body — the call site too). Use a bounded any-char
// match — the gap between `if (TIMING_ENABLED) {` and the
// `emitSummaryLine(` call can include a destructuring pattern
// whose `}` would otherwise break `[^}]*`.
const emitCallMatch = exportReel.match(
  /if\s*\(\s*TIMING_ENABLED\s*\)\s*\{[\s\S]{0,1000}?emitSummaryLine\s*\(/,
);
assertTrue(
  "exportReel.ts: emitSummaryLine call is gated on TIMING_ENABLED",
  emitCallMatch !== null,
);

// ════════════════════════════════════════════════════════════════
// PART 4 — seekTo behavioural invariant
//
// The pane-seek `seekTo` must still resolve via either the seeked
// event OR the 500 ms fallback — Phase 0 doesn't change behaviour.
// We verify by structural checks:
//   - the `addEventListener("seeked", done, { once: true })` is
//     still present
//   - the `setTimeout(..., 500)` is still present
//   - the `resolved` flag (added by us) is set in both code paths
//     (seeked handler AND timeout handler), so neither path can
//     fail to resolve the Promise.
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 4: seekTo behavioural invariant ──────────────────");

// Find the function seekTo body — there are TWO seekTo definitions in
// the file (master Phase 1 inline + pane Phase 4 inline). The pane one
// is the H1-instrumented one (with `resolved` flag and panesTimeouts
// counter). Anchor by content (the `var resolved = false` line, which
// is unique to the pane seekTo body) rather than by what follows the
// closing brace — the structure between seekTo and clonePromises was
// restructured in B8 (fix-A2 added intervening cache logic). Updated
// for B8/B8.1 — see CHANGELOG-v0.36-phase-B8.md and B8.1.md.
const paneSeekToMatch = exportReel.match(
  /function seekTo\(v, targetTime\)\s*\{[\s\S]*?var resolved = false;[\s\S]*?\},\s*\d+\);[\s\S]*?\}\);\s*\n\s*\}/,
);
assertTrue(
  "exportReel.ts: pane seekTo function body locatable",
  paneSeekToMatch !== null,
);
if (paneSeekToMatch) {
  const seekToBody = paneSeekToMatch[0];
  assertContains(
    "seekTo: still attaches 'seeked' listener",
    seekToBody,
    'v.addEventListener("seeked"',
  );
  // Updated for B8: pane setTimeout dropped from 500 → 100 ms (fix-A1).
  // The B7 invariant of "still has a setTimeout fallback" is preserved;
  // only the ceiling value changed.
  assertContains(
    "seekTo: still has setTimeout fallback (now 100 ms post-B8 fix-A1)",
    seekToBody,
    "}, 100)",
  );
  assertContains(
    "seekTo: has resolved-flag idempotence (B7 addition)",
    seekToBody,
    "var resolved = false",
  );
  assertContains(
    "seekTo: increments panesTimeouts on the timeout path",
    seekToBody,
    "snap().panesTimeouts++",
  );
  // Verify the timeout-path counter is gated on timingEnabled() AND
  // on !resolved — both gates matter:
  //   - !resolved: don't double-count if seeked already fired
  //   - timingEnabled(): no-op when disabled
  assertMatches(
    "seekTo: panesTimeouts increment is gated on !resolved AND timingEnabled()",
    seekToBody,
    /if\s*\(\s*!resolved\s*&&\s*timingEnabled\(\)\s*\)\s*\{\s*snap\(\)\.panesTimeouts\+\+/,
  );
}

// ════════════════════════════════════════════════════════════════
// PART 5 — phase-bracket coverage
//
// All four phases inside setTime must have their wall-clock
// captured into snap() accumulators. Each accumulator name appears
// at least once on the LHS of an += operator.
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 5: phase-bracket coverage ─────────────────────────");

const accumulators = [
  "snap().masterSeekMs +=",
  "snap().animsFreezeMs +=",
  "snap().panesSeekMs +=",
  "snap().rafWaitMs +=",
];
for (const acc of accumulators) {
  assertContains(`[phase] accumulator "${acc}" present`, exportReel, acc);
}

// rafWaitMs must be incremented in TWO places (Phase 2 and Phase 5).
// If a future refactor collapses both to one, we want a deliberate
// signal not silent drift.
const rafIncrements = countMatches(
  exportReel,
  /snap\(\)\.rafWaitMs\s*\+=/g,
);
assertTrue(
  `[phase] rafWaitMs has 2 accumulation sites (Phase 2 + Phase 5), found ${rafIncrements}`,
  rafIncrements === 2,
);

// ════════════════════════════════════════════════════════════════
// PART 6 — resource snapshot helper present
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 6: resource snapshot helper ───────────────────────");

assertContains(
  "exportReel.ts: takeResourceSnapshot helper exists",
  exportReel,
  "async function takeResourceSnapshot",
);
assertContains(
  "exportReel.ts: takeResourceSnapshot reads /proc/meminfo",
  exportReel,
  '"/proc/meminfo"',
);
assertContains(
  "exportReel.ts: takeResourceSnapshot reads chrome RSS via /proc/<pid>/status",
  exportReel,
  "/status",
);
assertContains(
  "exportReel.ts: resolveChromePid walks /proc",
  exportReel,
  'readdir("/proc")',
);
// The snapshot is called at start, periodically in the loop, and at end.
const snapshotCallSites = countMatches(
  exportReel,
  /takeResourceSnapshot\s*\(/g,
);
assertTrue(
  `[resource] takeResourceSnapshot called ≥3 times (start + periodic + end), found ${snapshotCallSites}`,
  snapshotCallSites >= 3,
);

// ════════════════════════════════════════════════════════════════
// PART 7 — mux.ts timing surface
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 7: mux.ts timing surface ──────────────────────────");

assertContains(
  "mux.ts: MuxTimingSnapshot interface exported",
  mux,
  "export interface MuxTimingSnapshot",
);
assertContains(
  "mux.ts: MuxArgs has optional timingOut field",
  mux,
  "timingOut?: MuxTimingSnapshot",
);
assertContains(
  "mux.ts: parseFfmpegFpsFromProgress helper exists",
  mux,
  "function parseFfmpegFpsFromProgress",
);
assertContains(
  "mux.ts: runFfmpeg accepts optional progressOut",
  mux,
  "progressOut?: { lastProgressLine: string }",
);
assertContains(
  "mux.ts: [timing] mux line emitted on completion when timing enabled",
  mux,
  "[timing] mux extractAudioMs=",
);

// ════════════════════════════════════════════════════════════════
// PART 8 — Companion artifacts
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 8: companion artifacts ────────────────────────────");

const changelogPath = join(
  repoRoot,
  "CHANGELOG-v0.36-phase-B7-worker-export-walltime-instrumentation.md",
);
if (existsSync(changelogPath)) {
  const changelog = readFileSync(changelogPath, "utf8");
  assertContains(
    "changelog: mentions EXPORT_TIMING_LOG env",
    changelog,
    "EXPORT_TIMING_LOG",
  );
  assertContains(
    "changelog: mentions Phase 0.5 hand-off",
    changelog,
    "Phase 0.5",
  );
  assertContains(
    "changelog: references the v0.36-phase-B6 diagnostic predecessor",
    changelog,
    "v0.36-phase-B6",
  );
  assertContains(
    "changelog: documents H1 (master clone pane-seek timeout)",
    changelog,
    "H1",
  );
}

// ════════════════════════════════════════════════════════════════
// Report
// ════════════════════════════════════════════════════════════════
console.log(`\n──────────────────────────────────────────────────────────────`);
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
process.exit(0);
