// tests/v36_phaseB8_workerExportFixA_C.smoke.mjs
//
// v0.36-phase-B8 — worker export fix-A1 + fix-A2 + fix-C static guard.
//
// Scope of B8 (see CHANGELOG-v0.36-phase-B8-worker-export-fix-A-and-C.md):
//   - fix-A1: pane-seek seekTo timeout in Phase 4 dropped 500 → 100 ms.
//             Phase 1 (master) seek timeout STAYS at 500 ms — out of
//             scope per Prem's hard constraint.
//   - fix-A2: IIFE-scope `_lastMasterCurrentTimeAtCloneSeek` cache;
//             Phase 4 short-circuits the clones.map when master hasn't
//             advanced past 0.001s of the cached value.
//   - fix-C : Phase 5 `waitForRafsTwice()` → single requestAnimationFrame.
//             Phase 2 retains the double-rAF wait; `waitForRafsTwice`
//             function still exists and is still called from `ready` and
//             Phase 2.
//
// Static-only checks. No Playwright, no Redis, no browser. Runs with
// `node tests/v36_phaseB8_workerExportFixA_C.smoke.mjs` (zero deps).
// Exit 0 on all PASS, 1 on any FAIL. Target ≥40 assertions.
//
// The smoke also re-asserts B7's contract invariants did not regress
// (every performance.now() gated, every snap() write gated, [summary]
// still emits the full §3.5 field set, etc.) so future regressions on
// the measurement surface trip THIS test, not just the B7 one.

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

// ── Tiny harness, matching B7's style ─────────────────────────────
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
      `${name}: expected to contain ${JSON.stringify(needle).slice(0, 200)}`,
    );
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected NOT to contain ${JSON.stringify(needle).slice(0, 200)}`,
    );
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? " — " + hint : ""}`);
}
function assertMatches(name, str, re) {
  if (typeof str === "string" && re.test(str)) pass(name);
  else fail(`${name}: did not match ${re}`);
}
function countMatches(str, re) {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  let n = 0;
  while (g.exec(str) !== null) n++;
  return n;
}
function assertEquals(name, actual, expected) {
  if (actual === expected) pass(name);
  else fail(`${name}: expected ${expected}, got ${actual}`);
}

// ════════════════════════════════════════════════════════════════
// Load source files once
// ════════════════════════════════════════════════════════════════

const exportReelPath = join(
  repoRoot,
  "apps",
  "export-worker",
  "src",
  "exportReel.ts",
);
const muxPath = join(repoRoot, "apps", "export-worker", "src", "mux.ts");

assertTrue("exportReel.ts exists", existsSync(exportReelPath));
assertTrue("mux.ts exists", existsSync(muxPath));

const src = __c1ReadWorker(exportReelPath);
const mux = readFileSync(muxPath, "utf8");

// ════════════════════════════════════════════════════════════════
// PART 1 — fix-A1: pane-seek setTimeout 500 → 100 ms
// (Updated for B9.1: master-seek setTimeout REVERTED to 500 ms.
// B8.1 had dropped it to 100 ms based on the static argument that
// master seeks complete in 20-60 ms on SSD-backed master.mp4. In
// practice the 100 ms ceiling fired before Chrome's seek pipeline
// actually decoded the target keyframe-relative position, and the
// rendered output showed master "slideshow"-style — discrete
// positions instead of continuous motion — while captions and
// audio progressed correctly. See CHANGELOG-v0.36-phase-B9.1.md.
// Post-B9.1: pane setTimeout is 100 ms (B8 fix-A1, unchanged);
// master setTimeout is 500 ms (B9.1 revert).)
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 1: fix-A1 (pane=100ms) + B9.1 revert (master=500ms) ─");

// The IIFE has TWO seekTo blocks in scope: Phase 1 master seek and
// Phase 4 pane seek. Post-B9.1 they have DIFFERENT timeouts:
//   - Phase 1 master: 500 ms (reverted from B8.1's 100ms)
//   - Phase 4 pane: 100 ms (fix-A1, unchanged from B8)
// The source should contain EXACTLY ONE `}, 500);` and EXACTLY ONE
// `}, 100);` in the setTime seek paths.
const count500 = countMatches(src, /\},\s*500\);/);
assertEquals(
  "B9.1: exactly one `}, 500);` (master Phase 1, reverted)",
  count500,
  1,
);

const count100 = countMatches(src, /\},\s*100\);/);
assertEquals(
  "fix-A1: exactly one `}, 100);` (pane Phase 4, unchanged)",
  count100,
  1,
);

// Phase 1 (master seek) text-anchor: the 500 ms timeout is in the
// master-seek Promise body, immediately after the `master.currentTime
// = targetMaster;` assignment.
assertMatches(
  "B9.1: Phase 1 master-seek timeout is 500 ms (reverted)",
  src,
  /master\.removeEventListener\("seeked", done\);[\s\S]{0,200}?\},\s*500\);/,
);

// Phase 4 (pane seek) text-anchor: the fix-A1 100 ms timeout is
// inside the `seekTo` function defined inside the Phase 4 `.then`
// block. The signature is the inner `setTimeout(function () {...}, 100);`
// whose callback increments snap().panesTimeouts.
assertMatches(
  "fix-A1: the 100ms pane-seek timeout increments panesTimeouts",
  src,
  /snap\(\)\.panesTimeouts\+\+;[\s\S]{0,200}?\},\s*100\);/,
);

// And it MUST still also remove the seeked listener and call done()
// to preserve B7's Promise-resolution invariant.
assertMatches(
  "fix-A1: 100ms pane fallback still removes 'seeked' listener and calls done()",
  src,
  /v\.removeEventListener\("seeked", done\);[\s\S]{0,2000}?done\(\);\s*\},\s*100\);/,
);

// Phase 1 master-seek fallback also still removes its listener and
// resolves — preserves the same Promise-resolution guarantee for the
// master path that B7 enforced for the pane path.
assertMatches(
  "B9.1: 500ms master fallback still removes 'seeked' listener and resolves",
  src,
  /master\.removeEventListener\("seeked", done\);[\s\S]{0,200}?\},\s*500\);/,
);

// Defensive: the rationale comment in the pane path should still
// mention the 500→100 drop history.
assertContains(
  "fix-A1: rationale comment in pane path mentions 500→100 drop",
  src,
  "500 ms to 100 ms",
);

// ════════════════════════════════════════════════════════════════
// PART 2 — fix-A2: clone-seek cache
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 2: fix-A2 (clone-seek cache) ────────────────────────");

// IIFE-scope declaration. Must be declared with `var` (this is the
// page-side JS the PAGE_HOOK_SCRIPT template literal injects into
// the browser, and is intentionally ES5 to avoid TDZ issues in older
// embedded contexts the canonical player script also targets).
assertContains(
  "fix-A2: _lastMasterCurrentTimeAtCloneSeek declared at IIFE scope",
  src,
  "var _lastMasterCurrentTimeAtCloneSeek = NaN;",
);

// Declaration must sit OUTSIDE setTime (so it persists across calls).
// We assert this by checking the declaration appears BEFORE the
// `setTime: function (t) {` line.
const declIdx = src.indexOf("var _lastMasterCurrentTimeAtCloneSeek = NaN;");
const setTimeDeclIdx = src.indexOf("setTime: function (t)");
assertTrue(
  "fix-A2: cache declaration is at IIFE scope (outside setTime)",
  declIdx > 0 && setTimeDeclIdx > 0 && declIdx < setTimeDeclIdx,
  `decl@${declIdx} vs setTime@${setTimeDeclIdx}`,
);

// Frame-local snapshot of master.currentTime captured ONCE at the
// top of Phase 4, so every clone in the .map sees the same baseline.
assertContains(
  "fix-A2: per-frame _masterTimeForCloneSeek captured at Phase 4 entry",
  src,
  "var _masterTimeForCloneSeek =",
);

// The cache-hit check uses Math.abs and the 0.001 threshold from
// B6 §5 fix-A spec ("delta-from-last-frame, not delta-from-target").
assertMatches(
  "fix-A2: cache-hit check uses Math.abs(... - cached) < 0.001",
  src,
  /Math\.abs\(\s*[\s\S]{0,80}?_masterTimeForCloneSeek\s*-\s*_lastMasterCurrentTimeAtCloneSeek[\s\S]{0,40}?\)\s*<\s*0\.001/,
);

// On cache hit, the clone branch must produce a no-op map (every
// clone -> Promise.resolve()). This is what cuts the wall-clock
// for hold/no-op frames.
assertMatches(
  "fix-A2: cache hit produces no-op clone map (Promise.resolve)",
  src,
  /if\s*\(\s*_cloneCacheHit\s*\)\s*\{\s*[\s\S]{0,400}?clones\.map\(function\s*\(\s*\)\s*\{\s*[\s\S]{0,80}?Promise\.resolve\(\)/,
);

// On cache miss, the clone branch must invoke the real seekTo path.
// Match against the existing fallback structure (master.currentTime
// passed to seekTo).
assertMatches(
  "fix-A2: cache miss falls through to seekTo(v, master.currentTime)",
  src,
  /else\s*\{\s*clonePromises\s*=\s*clones\.map\(function\s*\(v\)\s*\{[\s\S]{0,800}?return seekTo\(v,\s*master\.currentTime\);/,
);

// The cache write happens AFTER Promise.all resolves — not inside the
// .map — so all clones for one frame see the same baseline.
assertMatches(
  "fix-A2: cache update sits inside the post-Promise.all .then()",
  src,
  /Promise\.all\(clonePromises\.concat\(otherPromises\)\)\s*\.then\(function\s*\(\)\s*\{[\s\S]{0,1200}?_lastMasterCurrentTimeAtCloneSeek\s*=\s*_masterTimeForCloneSeek;/,
);

// Cache update is guarded by isFinite — so failed seeks (where
// master.currentTime was NaN) don't poison the cache.
assertContains(
  "fix-A2: cache update guarded by isFinite(_masterTimeForCloneSeek)",
  src,
  "if (isFinite(_masterTimeForCloneSeek)) {",
);

// First-call invariant: NaN sentinel must NOT satisfy the cache
// check (Math.abs(NaN) is NaN, NaN < 0.001 is false). We assert
// this by checking the cache check also gates on
// isFinite(_lastMasterCurrentTimeAtCloneSeek).
assertContains(
  "fix-A2: cache check gates on isFinite(cache) — first frame falls through",
  src,
  "isFinite(_lastMasterCurrentTimeAtCloneSeek)",
);

// The cache is read INSIDE the Phase 4 .then block (not in Phase 1,
// 2, 3 or 5). The clearest text-anchor for this: the cache check
// must appear between the `// ── Phase 4` marker and the `// ── Phase 5`
// marker.
const phase4Idx = src.indexOf("// ── Phase 4");
const phase5Idx = src.indexOf("// ── Phase 5");
const cacheReadIdx = src.indexOf("_cloneCacheHit =");
assertTrue(
  "fix-A2: cache-hit check is inside the Phase 4 .then block",
  phase4Idx > 0 && phase5Idx > phase4Idx && cacheReadIdx > phase4Idx && cacheReadIdx < phase5Idx,
  `phase4@${phase4Idx} cacheRead@${cacheReadIdx} phase5@${phase5Idx}`,
);

// ════════════════════════════════════════════════════════════════
// PART 3 — fix-C: Phase 5 single rAF; Phase 2 still double
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 3: fix-C (Phase 5 single rAF) ────────────────────────");

// The `waitForRafsTwice` helper itself MUST still be defined — it's
// called from `ready` (boot path) and Phase 2 (post-master-seek).
assertContains(
  "fix-C: waitForRafsTwice helper still defined",
  src,
  "function waitForRafsTwice()",
);

// Phase 2 must still call waitForRafsTwice. Match in Phase 2 block.
assertMatches(
  "fix-C: Phase 2 still uses waitForRafsTwice (paint-cycle insurance)",
  src,
  /Phase 2[\s\S]{0,800}?return waitForRafsTwice\(\)\.then/,
);

// Phase 5 must NO LONGER call waitForRafsTwice. Build the substring
// from "// ── Phase 5" to the IIFE return / closing brace and
// assert waitForRafsTwice is absent in that window.
const phase5Start = src.indexOf("// ── Phase 5");
const setTimeClose = src.indexOf("};\n  };", phase5Start);
const phase5Block = src.slice(phase5Start, setTimeClose > 0 ? setTimeClose : phase5Start + 4000);
assertNotContains(
  "fix-C: Phase 5 no longer calls waitForRafsTwice",
  phase5Block,
  "waitForRafsTwice(",
);

// Phase 5 must use a single requestAnimationFrame (one occurrence
// in the Phase 5 block).
const phase5RafCount = countMatches(phase5Block, /requestAnimationFrame\s*\(/);
assertEquals(
  "fix-C: Phase 5 block contains exactly one requestAnimationFrame call",
  phase5RafCount,
  1,
);

// The Phase 5 single-rAF must resolve a Promise (the `.then` chain
// downstream of it needs to fire); otherwise the screenshot lands
// before paint and we get black frames.
assertMatches(
  "fix-C: Phase 5 single rAF resolves a Promise",
  src,
  /Phase 5[\s\S]{0,3000}?new Promise\(function\s*\(\s*rafRes\s*\)\s*\{\s*requestAnimationFrame\(function\s*\(\)\s*\{\s*rafRes\(\);\s*\}\)/,
);

// Global rAF count across the file (page-hook IIFE only — TS-side
// has no rAF calls): the two inside waitForRafsTwice plus the
// single one in Phase 5 = 3. Anything else is a regression.
const totalRafCount = countMatches(src, /requestAnimationFrame\s*\(/);
assertEquals(
  "fix-C: total requestAnimationFrame call count is 3 (2 in waitForRafsTwice + 1 in Phase 5)",
  totalRafCount,
  3,
);

// Timing accumulator in Phase 5 (rafWaitMs) still increments — fix-C
// reduces the WAIT time but the measurement of it must survive so
// post-B8 [summary] shows the drop.
assertMatches(
  "fix-C: Phase 5 still increments snap().rafWaitMs when timing enabled",
  src,
  /Phase 5[\s\S]{0,3000}?snap\(\)\.rafWaitMs\s*\+=\s*tick\(\)\s*-\s*tRaf2/,
);

// ════════════════════════════════════════════════════════════════
// PART 4 — behavioural invariants: seekTo preserved
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 4: seekTo behavioural invariants ─────────────────────");

// All from B7 §3.5 / §6 — these MUST NOT regress.
assertContains(
  "seekTo: still attaches 'seeked' listener with { once: true }",
  src,
  'v.addEventListener("seeked", done, { once: true });',
);

assertContains(
  "seekTo: still has resolved-flag idempotence (B7 addition preserved)",
  src,
  "var resolved = false;",
);

assertMatches(
  "seekTo: done() still gates on `if (resolved) return;`",
  src,
  /var done = function\s*\(\)\s*\{\s*if\s*\(resolved\)\s*return;\s*resolved\s*=\s*true;\s*res\(\);/,
);

assertContains(
  "seekTo: panesTimeouts++ still incremented on fallback win",
  src,
  "snap().panesTimeouts++;",
);

assertMatches(
  "seekTo: panesTimeouts++ still gated on `!resolved && timingEnabled()`",
  src,
  /if\s*\(\s*!resolved\s*&&\s*timingEnabled\(\)\s*\)\s*\{\s*snap\(\)\.panesTimeouts\+\+;/,
);

// Early no-op short-circuit (delta-from-target) still present — this
// is the v0.31.0-s author's "clone already at target" intent and is
// NOT what fix-A2 replaces; fix-A2 adds a DIFFERENT layer
// (delta-from-last-frame).
assertContains(
  "seekTo: delta-from-target short-circuit retained",
  src,
  "if (Math.abs(v.currentTime - targetTime) < 0.001) {",
);

// seekTo's exception-on-assignment path still resolves the Promise.
// Otherwise the export would hang if v.currentTime throws.
assertMatches(
  "seekTo: catch-on-assignment still removes listener and resolves",
  src,
  /try\s*\{\s*v\.currentTime\s*=\s*targetTime;\s*\}\s*catch\s*\(e\)\s*\{\s*v\.removeEventListener\("seeked",\s*done\);\s*return res\(\);/,
);

// The Phase 4 partition (clones vs others) still uses the same
// isMasterClone signature: src equality OR currentSrc equality.
assertContains(
  "Phase 4: isMasterClone partition still uses src/currentSrc equality",
  src,
  "return v.src === ms || v.currentSrc === ms;",
);

// ════════════════════════════════════════════════════════════════
// PART 5 — B7 instrumentation surface preserved (regression checks)
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 5: B7 instrumentation regression checks ──────────────");

// TIMING_ENABLED gate at module level.
assertContains(
  "B7: TIMING_ENABLED constant still reads EXPORT_TIMING_LOG",
  src,
  'const TIMING_ENABLED = process.env.EXPORT_TIMING_LOG === "1";',
);

// timingEnabled() helper exists in page hook.
assertContains(
  "B7: timingEnabled() helper still in page hook",
  src,
  "function timingEnabled() {",
);

// PageTimingSnapshot interface untouched.
assertContains(
  "B7: PageTimingSnapshot interface still declares panesTimeouts",
  src,
  "panesTimeouts: number;",
);
assertContains(
  "B7: PageTimingSnapshot interface still declares webglRenderer",
  src,
  "webglRenderer: string;",
);

// Worker-side accumulators untouched.
assertContains(
  "B7: workerTiming setTimeMsTotal accumulator still exists",
  src,
  "setTimeMsTotal: 0,",
);
assertContains(
  "B7: workerTiming screenshotMsTotal accumulator still exists",
  src,
  "screenshotMsTotal: 0,",
);

// performance.now() calls inside the worker loop are still ternary-
// gated on TIMING_ENABLED — no unconditional .now() calls in hot
// paths. Defensive count: every `performance.now()` call must be
// preceded by a `TIMING_ENABLED ?` ternary, an `if (TIMING_ENABLED)`
// guard, or a `timingEnabled()` check within 120 chars upstream —
// EXCEPT the `function tick()` helper definition itself, which is a
// trivial wrapper called only behind gates throughout the codebase.
const perfNowMatches = [...src.matchAll(/performance\.now\(\)/g)];
let perfNowGated = 0;
let perfNowUngated = 0;
for (const m of perfNowMatches) {
  const before = src.slice(Math.max(0, m.index - 120), m.index);
  // Skip matches that are on a comment line (// reaches into the
  // current line from the most recent newline). B7's documentation
  // mentions `performance.now()` in a comment block, which the bare
  // regex would otherwise flag.
  const lastNewline = before.lastIndexOf("\n");
  const currentLineBefore = lastNewline >= 0 ? before.slice(lastNewline) : before;
  if (currentLineBefore.includes("//") || currentLineBefore.trim().startsWith("*")) {
    // Inside a comment — not executing code, ignore.
    continue;
  }
  // Exempt the tick() helper definition (it's the wrapper itself).
  if (/function tick\(\)\s*\{\s*return\s*$/.test(before)) {
    perfNowGated += 1;
    continue;
  }
  if (
    before.includes("TIMING_ENABLED ?") ||
    before.includes("if (TIMING_ENABLED)") ||
    before.includes("timingEnabled()")
  ) {
    perfNowGated += 1;
  } else {
    perfNowUngated += 1;
  }
}
assertTrue(
  "B7: every performance.now() in TS-side worker is gated on TIMING_ENABLED",
  perfNowUngated === 0,
  `${perfNowUngated} ungated performance.now() calls (out of ${perfNowMatches.length} total)`,
);
assertTrue(
  "B7: at least one performance.now() call is gated (sanity)",
  perfNowGated >= 2,
);

// Page-side `snap()` writes are gated on timingEnabled(). Defensive
// scan: no `snap().<field> +=` or `snap().<field> = ` (writes, not
// reads) that isn't preceded by `timingEnabled()` within 800 chars
// upstream, EXCEPT for the one-time webglRenderer probe (gated on
// `_webglRendererProbed` instead, which sits 10+ lines above the
// write inside a `if (timingEnabled() && !snap()._webglRendererProbed)`
// outer-block).
const snapWriteMatches = [...src.matchAll(/snap\(\)\.[A-Za-z_]+\s*(?:\+=|\=|\+\+)/g)];
let snapWritesUngated = [];
for (const m of snapWriteMatches) {
  const before = src.slice(Math.max(0, m.index - 800), m.index);
  if (
    before.includes("timingEnabled()") ||
    before.includes("_webglRendererProbed")
  ) {
    // gated
  } else {
    snapWritesUngated.push(m[0]);
  }
}
assertTrue(
  "B7: every snap() write is gated on timingEnabled() or _webglRendererProbed",
  snapWritesUngated.length === 0,
  `${snapWritesUngated.length} ungated snap writes: ${snapWritesUngated.join(", ")}`,
);

// The [summary] line emit must still cover the §3.5 field set. We
// re-enforce the 21-field invariant from B7 §3 contract #4.
const summaryFields = [
  "reel=",
  "dur=",
  "frames=",
  "wall=",
  "capture.total=",
  "setTime.avg=",
  "screenshot.avg=",
  "master.avg=",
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
for (const f of summaryFields) {
  assertContains(`B7: [summary] line still emits "${f}"`, src, f);
}

// emitSummaryLine call site still gated on TIMING_ENABLED. The
// pageSnap destructure sits between the gate and the call, so allow
// up to 500 chars of intervening setup.
assertMatches(
  "B7: emitSummaryLine call site is still gated on TIMING_ENABLED",
  src,
  /if\s*\(\s*TIMING_ENABLED\s*\)\s*\{[\s\S]{0,500}?emitSummaryLine\(/,
);

// takeResourceSnapshot helper still reads /proc/meminfo and /proc/<pid>/status.
assertContains(
  "B7: takeResourceSnapshot still reads /proc/meminfo",
  src,
  "/proc/meminfo",
);
assertContains(
  "B7: takeResourceSnapshot still reads /proc/${pid}/status",
  src,
  "/status",
);

// ════════════════════════════════════════════════════════════════
// PART 6 — mux.ts unchanged (B7 scope was last touch)
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 6: mux.ts unchanged from B7 ────────────────────────");

assertContains(
  "mux.ts: MuxTimingSnapshot interface still exported",
  mux,
  "export interface MuxTimingSnapshot",
);
assertContains(
  "mux.ts: MuxTimingSnapshot still includes extractAudioMs",
  mux,
  "extractAudioMs: number;",
);
assertContains(
  "mux.ts: MuxTimingSnapshot still includes encodeMs",
  mux,
  "encodeMs: number;",
);
assertContains(
  "mux.ts: MuxTimingSnapshot still includes ffmpegFps",
  mux,
  "ffmpegFps: number;",
);
assertContains(
  "mux.ts: runFfmpeg still accepts optional progressOut",
  mux,
  "progressOut?: { lastProgressLine: string }",
);
assertContains(
  "mux.ts: [timing] mux line still emitted on completion when enabled",
  mux,
  "[timing] mux extractAudioMs=",
);

// Hard scope constraint: libx264 -preset medium NOT changed.
assertContains(
  "mux.ts: still uses libx264 (no h264_qsv / h264_videotoolbox in B8)",
  mux,
  "libx264",
);
assertContains(
  "mux.ts: still uses -preset medium (no preset change in B8)",
  mux,
  "medium",
);

// ════════════════════════════════════════════════════════════════
// PART 7 — Hard-scope constraints (Dockerfile / Chrome args untouched)
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 7: hard-scope constraints ────────────────────────────");

// Chrome args must not have grown a GPU flag in this phase.
assertNotContains(
  "scope: CHROME_ARGS does not contain --enable-gpu-rasterization (B9 territory)",
  src,
  "--enable-gpu-rasterization",
);
assertNotContains(
  "scope: CHROME_ARGS does not contain --use-angle (B9 territory)",
  src,
  "--use-angle",
);
assertNotContains(
  "scope: CHROME_ARGS does not contain --ignore-gpu-blocklist (B9 territory)",
  src,
  "--ignore-gpu-blocklist",
);

// Screenshot path: was PNG in B8, switched to JPEG in B9 (fix-B3).
// We now assert the JPEG-92 contract instead of the PNG one. The
// shape of this scope check stays the same — verify the configured
// screenshot type matches the post-B9 reality.
assertContains(
  "scope: screenshot type is JPEG (B9 fix-B3 landed)",
  src,
  'SCREENSHOT_TYPE: "jpeg" | "png" = "jpeg"',
);
assertContains(
  "scope: FRAME_QUALITY constant is set to 92",
  src,
  "const FRAME_QUALITY = 92",
);
assertNotContains(
  "scope: pre-B9 hardcoded `type: \"png\"` is gone",
  src,
  'type: "png"',
);

// Phase 1 master seek logic untouched. We check three signatures:
// (a) the no-op short-circuit using `Math.abs(master.currentTime - targetMaster)`,
// (b) the synthetic seeked dispatch in the no-op path,
// (c) the 500 ms timeout in the real-seek path.
assertContains(
  "scope: Phase 1 master no-op short-circuit untouched",
  src,
  "if (Math.abs(master.currentTime - targetMaster) < 0.001) {",
);
assertContains(
  "scope: Phase 1 master synthetic seeked dispatch untouched",
  src,
  'master.dispatchEvent(new Event("seeked"))',
);

// Phase 3 anim freeze logic untouched — assert the CSS transition
// branch still calls finish().
assertContains(
  "scope: Phase 3 anim freeze CSSTransition.finish() branch untouched",
  src,
  "a.finish();",
);

// ════════════════════════════════════════════════════════════════
// PART 8 — Companion artifacts (changelog)
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 8: companion artifacts ────────────────────────────");

const changelogPath = join(
  repoRoot,
  "CHANGELOG-v0.36-phase-B8-worker-export-fix-A-and-C.md",
);
assertTrue(
  "CHANGELOG-v0.36-phase-B8-...md exists",
  existsSync(changelogPath),
);
if (existsSync(changelogPath)) {
  const changelog = readFileSync(changelogPath, "utf8");
  assertContains("changelog: mentions fix-A1", changelog, "fix-A1");
  assertContains("changelog: mentions fix-A2", changelog, "fix-A2");
  assertContains("changelog: mentions fix-C", changelog, "fix-C");
  assertContains(
    "changelog: references B6 predecessor",
    changelog,
    "v0.36-phase-B6",
  );
  assertContains(
    "changelog: references B7 predecessor",
    changelog,
    "v0.36-phase-B7",
  );
  assertContains(
    "changelog: documents H1 (master clone pane-seek timeout)",
    changelog,
    "H1",
  );
  assertContains(
    "changelog: documents the 500→100 ms drop",
    changelog,
    "500",
  );
  assertContains(
    "changelog: documents the hand-off to B9",
    changelog,
    "B9",
  );
}

// ════════════════════════════════════════════════════════════════
// Report
// ════════════════════════════════════════════════════════════════
console.log(`\n──────────────────────────────────────────────────────────────`);
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
process.exit(0);
