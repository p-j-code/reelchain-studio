// tests/v36_phaseB91_workerExportMasterSeekRevert.smoke.mjs
//
// v0.36-phase-B9.1 — correctness fix: revert B8.1's master-seek
// timeout from 100 ms back to 500 ms.
//
// Story: B8.1 dropped the Phase 1 master setTimeout from 500 → 100
// ms on the static argument that "master seeks complete in 20-60ms
// on SSD-backed master.mp4". The argument was wrong in practice:
// the user observed slideshow-on-master output (master pixels
// appeared at discrete positions instead of playing continuously)
// while captions and audio progressed correctly. Diagnosis: the
// 100 ms ceiling fired before Chrome's seek pipeline finished
// decoding the target keyframe-relative position, the setTimeout
// resolved the Promise, Phase 4 ran, and page.screenshot captured
// master at its PREVIOUS frame's pixels.
//
// B9.1 reverts the master timeout to 500 ms. Pane timeout stays at
// 100 ms (B8's fix-A1 — the pane symptom never reproduced in
// practice; if it does, that's a separate phase). All B9 wins (JPEG
// fix-B3 + platform-aware encoder fix-B5') are preserved — those
// addressed a different cost surface and aren't affected by this
// revert.
//
// Bonus surface: a new `masterTimeouts` counter analogous to
// `panesTimeouts`, surfaced in [summary]. If a future regression
// re-introduces the slideshow bug (or any condition where master
// seeks routinely time out), the counter goes non-zero and the
// failure is observable instead of silent.
//
// This smoke replaces v36_phaseB81_workerExportMasterSeekTimeout
// .smoke.mjs (deleted in B9.1 since its invariant — "master timeout
// is 100ms" — was reverted).
//
// Run: node tests/v36_phaseB91_workerExportMasterSeekRevert.smoke.mjs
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
assertTrue("apps/export-worker/src/exportReel.ts exists", existsSync(exportReelPath));
if (!existsSync(exportReelPath)) {
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(1);
}
const src = __c1ReadWorker(exportReelPath);

// ════════════════════════════════════════════════════════════════
// PART 1 — Phase 1 master setTimeout is 500 ms (reverted from 100)
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 1: master-seek timeout reverted 100 → 500 ms ──────────");

// The master-seek Promise body contains exactly one setTimeout.
// Anchor by `master.removeEventListener("seeked", done)` (unique
// to the master path), then look for the timeout literal. After
// B9.1 the literal is 500 (back to pre-B8.1).
assertMatches(
  "B9.1: Phase 1 master removeEventListener+resolve uses 500 ms timeout",
  src,
  /master\.removeEventListener\("seeked", done\);[\s\S]{0,200}?\},\s*500\);/,
);

// Defensive: master path must NOT carry the B8.1-era 100 ms timeout.
// (Search inside the master-seek Promise body specifically.)
const masterPromiseBody = src.match(
  /masterPromise = new Promise\(function \(res\)[\s\S]*?\}\);\s*\}\s*\}/,
)?.[0] || "";
assertNotContains(
  "B9.1: master-seek Promise body has no `, 100);` (B8.1 ceiling gone)",
  masterPromiseBody,
  ", 100)",
);

// File-wide: exactly one `}, 500);` (the master Phase 1 timeout —
// the only 500ms timeout in the setTime path post-B9.1).
const stale500 = countMatches(src, /\},\s*500\);/);
assertTrue(
  "B9.1: exactly one `}, 500);` pattern (master Phase 1)",
  stale500 === 1,
  `${stale500} found (expected 1)`,
);

// File-wide: exactly one `}, 100);` pattern (the pane Phase 4
// fix-A1 timeout — unchanged by B9.1).
const ms100 = countMatches(src, /\},\s*100\);/);
assertTrue(
  "B9.1: exactly one `}, 100);` pattern (pane Phase 4 fix-A1, preserved)",
  ms100 === 1,
  `count was ${ms100}`,
);

// ════════════════════════════════════════════════════════════════
// PART 2 — B9.1 rationale comment present
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 2: B9.1 rationale comment in source ──────────────────");

assertContains(
  "B9.1: source carries the v0.36-phase-B9.1 rationale comment",
  src,
  "v0.36-phase-B9.1",
);
// Comment explains the diagnosis (slideshow output)
assertMatches(
  "B9.1: comment mentions the slideshow-on-master failure mode",
  src,
  /slideshow-on-master/,
);
// Comment justifies the revert direction
assertMatches(
  "B9.1: comment justifies the revert (B8.1 over-tightened)",
  src,
  /REVERT B8\.1's 100ms ceiling/,
);

// ════════════════════════════════════════════════════════════════
// PART 3 — masterTimeouts counter surface
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 3: masterTimeouts counter surface ────────────────────");

// PageTimingSnapshot interface includes masterTimeouts.
assertMatches(
  "B9.1: PageTimingSnapshot interface declares masterTimeouts: number",
  src,
  /interface PageTimingSnapshot \{[\s\S]*?masterTimeouts: number;/,
);

// Page-side snapshot initialization includes masterTimeouts.
assertMatches(
  "B9.1: page-side snapshot init includes masterTimeouts: 0",
  src,
  /__reelchainExportTimingSnapshot = \{[\s\S]*?masterTimeouts: 0/,
);

// The master setTimeout callback increments snap().masterTimeouts
// (gated on !resolved && timingEnabled() — both gates matter for
// the same reasons as panesTimeouts: don't double-count if seeked
// already fired, no-op when timing disabled).
assertMatches(
  "B9.1: master setTimeout callback increments masterTimeouts on the timeout path",
  src,
  /if\s*\(\s*!resolved\s*&&\s*timingEnabled\(\)\s*\)\s*\{\s*snap\(\)\.masterTimeouts\+\+/,
);

// emitSummaryLine surfaces masterTimeouts in the [summary] line.
assertContains(
  "B9.1: [summary] line surfaces master.timeouts field",
  src,
  "master.timeouts=${ps.masterTimeouts}",
);

// Fallback default object (when pageSnap is null) includes
// masterTimeouts so the [summary] template never throws on
// undefined.
assertMatches(
  "B9.1: emitSummaryLine fallback object includes masterTimeouts: 0",
  src,
  /const ps = pageSnap \|\| \{[\s\S]*?masterTimeouts: 0/,
);

// ════════════════════════════════════════════════════════════════
// PART 4 — master seekTo Promise idempotence + listener cleanup
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 4: master Promise idempotence preserved ──────────────");

// The master seekTo Promise has the `resolved` flag (added in B9.1
// to support the masterTimeouts counter without double-resolution
// risk). Same pattern as the pane seekTo's resolved flag.
assertMatches(
  "B9.1: master Promise has resolved-flag idempotence",
  src,
  /masterPromise = new Promise\(function \(res\) \{\s*var resolved = false;/,
);
assertMatches(
  "B9.1: master done() function short-circuits if already resolved",
  src,
  /masterPromise[\s\S]{0,500}?var done = function \(\) \{\s*if \(resolved\) return;/,
);

// Promise-resolution invariant: both the seeked-event path and the
// timeout path call done(), and done() is idempotent.
assertMatches(
  "B9.1: master seeked listener attached with { once: true }",
  src,
  /master\.addEventListener\("seeked", done, \{ once: true \}\)/,
);

// Timeout path still removes the listener before resolving (no
// listener leak even if seeked arrives late).
assertMatches(
  "B9.1: master timeout-path removes listener before resolving",
  src,
  /setTimeout\(function \(\) \{\s*master\.removeEventListener\("seeked", done\);[\s\S]{0,200}?done\(\);/,
);

// ════════════════════════════════════════════════════════════════
// PART 5 — Phase 1 no-op short-circuit untouched
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 5: Phase 1 no-op short-circuit untouched ─────────────");

// When master.currentTime is already at target (rare during
// forward playback, common at end-of-reel hold frames), the
// synthetic 'seeked' + 'timeupdate' dispatches must still run.
assertContains(
  "B9.1: no-op short-circuit dispatches synthetic 'seeked'",
  src,
  'master.dispatchEvent(new Event("seeked"))',
);
assertContains(
  "B9.1: no-op short-circuit dispatches synthetic 'timeupdate'",
  src,
  'master.dispatchEvent(new Event("timeupdate"))',
);
assertMatches(
  "B9.1: no-op threshold remains 0.001s (unchanged)",
  src,
  /Math\.abs\(master\.currentTime - targetMaster\) < 0\.001/,
);

// ════════════════════════════════════════════════════════════════
// PART 6 — B8 + B9 invariants preserved
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 6: B8 + B9 invariants preserved ───────────────────────");

// B8 fix-A2 cache untouched.
assertContains(
  "preserved: fix-A2 IIFE-scope cache declaration (B8)",
  src,
  "var _lastMasterCurrentTimeAtCloneSeek = NaN",
);

// B8 fix-A1 pane timeout untouched (still 100 ms with panesTimeouts counter).
assertMatches(
  "preserved: pane seekTo 100ms timeout with panesTimeouts counter (B8 fix-A1)",
  src,
  /snap\(\)\.panesTimeouts\+\+;[\s\S]{0,200}?\},\s*100\);/,
);

// B8 fix-C single-rAF Phase 5 untouched.
const rafTwiceCalls = countMatches(src, /waitForRafsTwice\(\)/g);
assertTrue(
  "preserved: waitForRafsTwice() still called twice (ready + Phase 2)",
  rafTwiceCalls === 2,
  `count was ${rafTwiceCalls}`,
);

// B9 fix-B3 JPEG capture untouched.
assertContains(
  "preserved: FRAME_EXT = \"jpg\" (B9 fix-B3)",
  src,
  'const FRAME_EXT = "jpg"',
);
assertContains(
  "preserved: SCREENSHOT_TYPE typed union (B9 fix-B3)",
  src,
  'SCREENSHOT_TYPE: "jpeg" | "png" = "jpeg"',
);

// B7 instrumentation surface intact.
assertContains(
  "preserved: TIMING_ENABLED gate (B7)",
  src,
  'process.env.EXPORT_TIMING_LOG === "1"',
);

// ════════════════════════════════════════════════════════════════
// PART 7 — Companion changelog
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 7: companion changelog ───────────────────────────────");

const changelogPath = join(repoRoot, "CHANGELOG-v0.36-phase-B9.1.md");
assertTrue("CHANGELOG-v0.36-phase-B9.1.md exists", existsSync(changelogPath));
if (existsSync(changelogPath)) {
  const changelog = readFileSync(changelogPath, "utf8");
  assertContains(
    "changelog: identifies the slideshow-on-master failure mode",
    changelog,
    "slideshow",
  );
  assertContains(
    "changelog: explains the revert direction (100 → 500)",
    changelog,
    "500",
  );
  assertContains(
    "changelog: references B8.1 (the fix being reverted)",
    changelog,
    "B8.1",
  );
  assertContains(
    "changelog: documents the new masterTimeouts counter",
    changelog,
    "masterTimeouts",
  );
  assertContains(
    "changelog: notes B9 wins are preserved",
    changelog,
    "B9",
  );
  assertContains(
    "changelog: hand-off mentions master.timeouts [summary] field",
    changelog,
    "master.timeouts",
  );
}

// ════════════════════════════════════════════════════════════════
// Report
// ════════════════════════════════════════════════════════════════
console.log(`\n──────────────────────────────────────────────────────────────`);
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
process.exit(0);
