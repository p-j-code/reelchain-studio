// tests/v28_0gExportTrace.smoke.mjs
//
// v0.28.0g — Diagnostic trace mode for the export rasterize / taint /
// fallback chain.
//
// Verifies:
//   - apps/web/src/lib/exportTrace.ts exists and exports the expected
//     surface (isExportTraceEnabled, trace, resetTraceCounters,
//     recordFrame, recordRasterized, recordTaint, recordTaintModeEngaged,
//     recordAnimDrawnDirectly, recordAnimDroppedNoRenderer,
//     printTraceSummary, getTraceSummary, _resetExportTraceFlag).
//
//   - deterministicExport.ts wires the trace points at the right
//     sites — resetTraceCounters at export start, recordRasterized in
//     the cache-hit + success branches, recordTaint in the catch,
//     recordTaintModeEngaged when the threshold flips taint mode,
//     recordAnimDrawnDirectly + recordAnimDroppedNoRenderer in
//     drawCssAnimationsDirect, printTraceSummary at finalize.
//
//   - The taint warning's onStatus message changed to mention the
//     ?export-trace=1 flag so users know how to capture diagnostics.
//
//   - cssAnimationCanvasFallback.ts ANIMATION_CANVAS_RENDERERS still
//     has the exact 8 entries that have canvas implementations
//     (drift guard — when v0.28.0g2 adds renderers for v27/v28 cards,
//     this assertion is the place to update the count).
//
//   - Runtime: counters work as advertised. resetTraceCounters
//     zeros state; recordFrame increments; recordTaint stamps the
//     first taint frame + error; recordTaintModeEngaged is sticky
//     (only the first call wins); getTraceSummary reflects all of
//     the above; the summary shape matches the documented contract.
//
//   - Runtime: trace flag detection. _resetExportTraceFlag clears
//     the cache; setting localStorage.REELCHAIN_EXPORT_TRACE flips
//     isExportTraceEnabled true on the next call.
//
// Run: tsx tests/v28_0gExportTrace.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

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
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}
function assertGt(name, actual, threshold) {
  if (typeof actual === "number" && actual > threshold) pass(name);
  else fail(`${name}: expected > ${threshold}, got ${actual}`);
}

// ── exportTrace.ts existence + surface ──────────────────────────
const traceSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/exportTrace.ts"),
  "utf8",
);
assertContains(
  "exportTrace.ts exports isExportTraceEnabled",
  traceSrc,
  "export function isExportTraceEnabled",
);
assertContains(
  "exportTrace.ts exports trace",
  traceSrc,
  "export function trace",
);
assertContains(
  "exportTrace.ts exports resetTraceCounters",
  traceSrc,
  "export function resetTraceCounters",
);
assertContains(
  "exportTrace.ts exports recordFrame",
  traceSrc,
  "export function recordFrame",
);
assertContains(
  "exportTrace.ts exports recordRasterized",
  traceSrc,
  "export function recordRasterized",
);
assertContains(
  "exportTrace.ts exports recordTaint",
  traceSrc,
  "export function recordTaint",
);
assertContains(
  "exportTrace.ts exports recordTaintModeEngaged",
  traceSrc,
  "export function recordTaintModeEngaged",
);
assertContains(
  "exportTrace.ts exports recordAnimDrawnDirectly",
  traceSrc,
  "export function recordAnimDrawnDirectly",
);
assertContains(
  "exportTrace.ts exports recordAnimDroppedNoRenderer",
  traceSrc,
  "export function recordAnimDroppedNoRenderer",
);
assertContains(
  "exportTrace.ts exports printTraceSummary",
  traceSrc,
  "export function printTraceSummary",
);
assertContains(
  "exportTrace.ts exports getTraceSummary",
  traceSrc,
  "export function getTraceSummary",
);
assertContains(
  "exportTrace.ts exports _resetExportTraceFlag",
  traceSrc,
  "export function _resetExportTraceFlag",
);
assertContains(
  "exportTrace.ts: trace summary mentions DROPPED animations",
  traceSrc,
  "DROPPED",
);
assertContains(
  "exportTrace.ts: localStorage flag key",
  traceSrc,
  "REELCHAIN_EXPORT_TRACE",
);
assertContains(
  "exportTrace.ts: URL flag",
  traceSrc,
  "export-trace",
);

// ── deterministicExport.ts wiring ───────────────────────────────
const exportSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts"),
  "utf8",
);
assertContains(
  "deterministicExport: imports trace helpers",
  exportSrc,
  'from "./exportTrace.ts"',
);
assertContains(
  "deterministicExport: calls resetTraceCounters",
  exportSrc,
  "resetTraceCounters()",
);
assertContains(
  "deterministicExport: calls recordFrame in main loop",
  exportSrc,
  "recordFrame()",
);
assertContains(
  "deterministicExport: calls recordRasterized",
  exportSrc,
  "recordRasterized()",
);
assertContains(
  "deterministicExport: calls recordTaint with frame index",
  exportSrc,
  "recordTaint(",
);
assertContains(
  "deterministicExport: calls recordTaintModeEngaged",
  exportSrc,
  "recordTaintModeEngaged(",
);
assertContains(
  "deterministicExport: calls recordAnimDrawnDirectly",
  exportSrc,
  "recordAnimDrawnDirectly(",
);
assertContains(
  "deterministicExport: calls recordAnimDroppedNoRenderer",
  exportSrc,
  "recordAnimDroppedNoRenderer(",
);
assertContains(
  "deterministicExport: calls printTraceSummary at finalize",
  exportSrc,
  "printTraceSummary()",
);
assertContains(
  "deterministicExport: taint warning mentions export-trace flag",
  exportSrc,
  "export-trace=1",
);

// ── canvas-fallback registry drift guard ────────────────────────
const fallbackSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/cssAnimationCanvasFallback.ts"),
  "utf8",
);
// v0.28.0h added 8 renderers (data-reveal, pull-quote, six anchored_*
// cards). The registry currently lists exactly these 16 keys. When
// the remaining v28 cards (anchored_coinstack, anchored_scroll) get
// canvas renderers in a future phase, update this list AND the
// bullet in CHANGELOG.
const expectedKeys = [
  '"numbered-list"',
  '"comparison-chips"',
  '"bill-card"',
  '"solution-card"',
  '"alert-banner"',
  '"stamp-reveal"',
  '"caption-card-bg"',
  '"letterbox-text-bg"',
  '"data-reveal"',
  '"pull-quote"',
  '"anchored_statbadge"',
  '"anchored_polaroid"',
  '"anchored_sticker"',
  '"anchored_infocard"',
  '"anchored_stamp"',
  '"anchored_miniphone"',
];
const registryMatch = fallbackSrc.match(
  /export const ANIMATION_CANVAS_RENDERERS[^{]*\{([\s\S]*?)\};/,
);
if (!registryMatch) {
  fail("cssAnimationCanvasFallback: ANIMATION_CANVAS_RENDERERS not found");
} else {
  const registryBody = registryMatch[1];
  for (const key of expectedKeys) {
    assertContains(
      `cssAnimationCanvasFallback registry includes ${key}`,
      registryBody,
      key,
    );
  }
  // Drift assertion — count keys.
  const keyMatches = registryBody.match(/"[\w-]+"\s*:/g) ?? [];
  assertEq(
    "cssAnimationCanvasFallback registry has exactly 18 entries (drift guard)",
    keyMatches.length,
    18,
  );
  // v0.30 Phase 4c closed the v28-era deferral: anchored_coinstack
  // and anchored_scroll now have canvas renderers. This list was
  // previously `knownMissing`; the assertion is flipped so the
  // smoke fails if either renderer is REMOVED.
  const phase4cAdditions = ["anchored_coinstack", "anchored_scroll"];
  for (const id of phase4cAdditions) {
    if (registryBody.includes(`"${id}"`)) {
      pass(
        `cssAnimationCanvasFallback registry includes "${id}" (added v0.30 Phase 4c)`,
      );
    } else {
      fail(
        `cssAnimationCanvasFallback registry is missing "${id}" — Phase 4c addition was reverted`,
      );
    }
  }
}

// ── Runtime: counter state machine ──────────────────────────────
const trace = await import(
  join(repoRoot, "apps/web/src/lib/exportTrace.ts")
);

trace.resetTraceCounters();
let s0 = trace.getTraceSummary();
assertEq("counters: framesTotal starts at 0", s0.framesTotal, 0);
assertEq("counters: framesTainted starts at 0", s0.framesTainted, 0);
assertEq(
  "counters: taintModeEngaged starts false",
  s0.taintModeEngaged,
  false,
);
assertEq(
  "counters: firstTaintError starts null",
  s0.firstTaintError,
  null,
);

trace.recordFrame();
trace.recordFrame();
trace.recordFrame();
trace.recordRasterized();
trace.recordRasterized();
trace.recordTaint(2, "rendered canvas is tainted");
trace.recordAnimDrawnDirectly("stamp-reveal");
trace.recordAnimDrawnDirectly("stamp-reveal");
trace.recordAnimDroppedNoRenderer("anchored_statbadge");
trace.recordAnimDroppedNoRenderer("anchored_statbadge");
trace.recordAnimDroppedNoRenderer("anchored_polaroid");
trace.recordTaintModeEngaged(2);
// Sticky check: a second taint-mode call should not move the frame
// number (first wins).
trace.recordTaintModeEngaged(99);

const s1 = trace.getTraceSummary();
assertEq("counters: framesTotal=3", s1.framesTotal, 3);
assertEq("counters: framesRasterized=2", s1.framesRasterized, 2);
assertEq("counters: framesTainted=1", s1.framesTainted, 1);
assertEq("counters: firstTaintFrame=2", s1.firstTaintFrame, 2);
assertEq(
  "counters: firstTaintError captured",
  s1.firstTaintError,
  "rendered canvas is tainted",
);
assertEq(
  "counters: taintModeEngaged=true",
  s1.taintModeEngaged,
  true,
);
assertEq(
  "counters: taintModeEngagedAtFrame is sticky to first call",
  s1.taintModeEngagedAtFrame,
  2,
);
assertEq(
  "counters: drawnDirectly stamp-reveal=2",
  s1.drawnDirectly["stamp-reveal"],
  2,
);
assertEq(
  "counters: droppedNoRenderer anchored_statbadge=2",
  s1.droppedNoRenderer["anchored_statbadge"],
  2,
);
assertEq(
  "counters: droppedNoRenderer anchored_polaroid=1",
  s1.droppedNoRenderer["anchored_polaroid"],
  1,
);

// reset clears state.
trace.resetTraceCounters();
const s2 = trace.getTraceSummary();
assertEq("reset: framesTotal=0", s2.framesTotal, 0);
assertEq("reset: drawnDirectly empty", Object.keys(s2.drawnDirectly).length, 0);
assertEq(
  "reset: droppedNoRenderer empty",
  Object.keys(s2.droppedNoRenderer).length,
  0,
);
assertEq("reset: taintModeEngaged=false", s2.taintModeEngaged, false);
assertEq(
  "reset: firstTaintError=null",
  s2.firstTaintError,
  null,
);

// ── Runtime: flag detection via localStorage ────────────────────
// Stub a minimal window with localStorage. exportTrace caches the
// flag value; _resetExportTraceFlag forces a re-read.
globalThis.window = {
  location: { href: "https://reelchain.local/" },
  localStorage: {
    _data: {},
    getItem(k) {
      return this._data[k] ?? null;
    },
    setItem(k, v) {
      this._data[k] = v;
    },
  },
};

trace._resetExportTraceFlag();
assertEq(
  "flag: off when no localStorage and no URL param",
  trace.isExportTraceEnabled(),
  false,
);

globalThis.window.localStorage.setItem("REELCHAIN_EXPORT_TRACE", "1");
trace._resetExportTraceFlag();
assertEq(
  "flag: on after localStorage set + cache reset",
  trace.isExportTraceEnabled(),
  true,
);

// URL param path.
globalThis.window.localStorage._data = {};
globalThis.window.location.href = "https://reelchain.local/?export-trace=1";
trace._resetExportTraceFlag();
assertEq(
  "flag: on with URL param ?export-trace=1",
  trace.isExportTraceEnabled(),
  true,
);

// Cleanup.
delete globalThis.window;

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures > 0 ? 1 : 0);
