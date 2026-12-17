// tests/v28_0iForceCanvasFallback.smoke.mjs
//
// v0.28.0i — Force canvas-fallback debug flag.
//
// Verifies:
//   - exportTrace.ts exports isForceCanvasFallback +
//     _resetForceCanvasFallbackFlag.
//   - Flag detection: URL ?force-canvas-fallback=1 trips it true.
//     localStorage REELCHAIN_FORCE_CANVAS_FALLBACK = "1" trips it
//     true. Off otherwise. Cache reset with _resetForceCanvasFallbackFlag.
//   - Independent from the trace flag — setting one doesn't trip
//     the other.
//   - deterministicExport imports + uses isForceCanvasFallback in
//     the existing forceTaint path: the body-attribute path stays
//     working (regression check), and the flag is OR'd in.
//   - The status / console messages distinguish flag-triggered from
//     attribute-triggered fallback so the user knows which path
//     they're on.
//
// Run: tsx tests/v28_0iForceCanvasFallback.smoke.mjs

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

// ── exportTrace.ts surface ──────────────────────────────────────
const traceSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/exportTrace.ts"),
  "utf8",
);
assertContains(
  "exportTrace: exports isForceCanvasFallback",
  traceSrc,
  "export function isForceCanvasFallback",
);
assertContains(
  "exportTrace: exports _resetForceCanvasFallbackFlag",
  traceSrc,
  "export function _resetForceCanvasFallbackFlag",
);
assertContains(
  "exportTrace: localStorage key REELCHAIN_FORCE_CANVAS_FALLBACK",
  traceSrc,
  "REELCHAIN_FORCE_CANVAS_FALLBACK",
);
assertContains(
  "exportTrace: URL flag force-canvas-fallback",
  traceSrc,
  "force-canvas-fallback",
);

// ── deterministicExport wiring ──────────────────────────────────
const exportSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts"),
  "utf8",
);
assertContains(
  "deterministicExport: imports isForceCanvasFallback",
  exportSrc,
  "isForceCanvasFallback,",
);
assertContains(
  "deterministicExport: reads forceTaintFlag",
  exportSrc,
  "isForceCanvasFallback()",
);
assertContains(
  "deterministicExport: keeps body-attribute path (forceTaintAttr)",
  exportSrc,
  'dataset?.forceTaint === "true"',
);
assertContains(
  "deterministicExport: ORs both paths into forceTaint",
  exportSrc,
  "forceTaintAttr || forceTaintFlag",
);
assertContains(
  "deterministicExport: distinct status message for flag path",
  exportSrc,
  "force-canvas-fallback flag",
);
assertContains(
  "deterministicExport: cssAnimationCanvasFallback mention in flag warning",
  exportSrc,
  "cssAnimationCanvasFallback.ts",
);

// ── Runtime: flag state machine ─────────────────────────────────
const trace = await import(
  join(repoRoot, "apps/web/src/lib/exportTrace.ts")
);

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

trace._resetForceCanvasFallbackFlag();
assertEq(
  "force flag: off by default",
  trace.isForceCanvasFallback(),
  false,
);

// localStorage path.
globalThis.window.localStorage.setItem(
  "REELCHAIN_FORCE_CANVAS_FALLBACK",
  "1",
);
trace._resetForceCanvasFallbackFlag();
assertEq(
  "force flag: on after localStorage set + reset",
  trace.isForceCanvasFallback(),
  true,
);

// URL path.
globalThis.window.localStorage._data = {};
globalThis.window.location.href =
  "https://reelchain.local/?force-canvas-fallback=1";
trace._resetForceCanvasFallbackFlag();
assertEq(
  "force flag: on with URL ?force-canvas-fallback=1",
  trace.isForceCanvasFallback(),
  true,
);

// Independence from trace flag.
globalThis.window.localStorage._data = {};
globalThis.window.location.href = "https://reelchain.local/?export-trace=1";
trace._resetExportTraceFlag();
trace._resetForceCanvasFallbackFlag();
assertEq(
  "trace flag on but force flag off — flags are independent",
  trace.isForceCanvasFallback(),
  false,
);
assertEq(
  "trace flag on still detected when force flag off",
  trace.isExportTraceEnabled(),
  true,
);

// Both flags simultaneously.
globalThis.window.location.href =
  "https://reelchain.local/?export-trace=1&force-canvas-fallback=1";
trace._resetExportTraceFlag();
trace._resetForceCanvasFallbackFlag();
assertEq(
  "both flags: trace true",
  trace.isExportTraceEnabled(),
  true,
);
assertEq(
  "both flags: force-fallback true",
  trace.isForceCanvasFallback(),
  true,
);

// Wrong values don't trip.
globalThis.window.location.href =
  "https://reelchain.local/?force-canvas-fallback=true";
trace._resetForceCanvasFallbackFlag();
assertEq(
  'force flag: =true (string) does NOT trip (must be exactly "1")',
  trace.isForceCanvasFallback(),
  false,
);
globalThis.window.location.href =
  "https://reelchain.local/?force-canvas-fallback=0";
trace._resetForceCanvasFallbackFlag();
assertEq(
  "force flag: =0 does NOT trip",
  trace.isForceCanvasFallback(),
  false,
);

delete globalThis.window;

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures > 0 ? 1 : 0);
