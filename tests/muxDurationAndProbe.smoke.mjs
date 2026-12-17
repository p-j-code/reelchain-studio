// tests/muxDurationAndProbe.smoke.mjs
//
// v0.38-phase-8 — Mux A/V-length correctness + worker probe/log robustness.
//
// Covers three independent correctness/robustness fixes, none of which
// need to spawn ffmpeg or a browser:
//
//   Group A (M9) — audio is clipped to the TRUE video length
//     (frameCount/fps), not durationSec. Exercises the pure
//     computeAudioDurationSec(frameCount, fps, durationSec) helper.
//
//   Group B (m5) — the ffmpeg encoder probe parses the same encoder set
//     whether or not the `------` separator is present. Exercises the
//     pure parseEncoderOutput(stdout) helper.
//
//   Group C (m8) — findSceneStartForNode warns (instead of silently
//     returning 0) when a scene-N element is found in the DOM but N is
//     not present in scenesMeta. Loads pageHook.js with mocked DOM
//     globals via the window.__findSceneStartForNode_test hook.
//
// Run: tsx tests/muxDurationAndProbe.smoke.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

const { computeAudioDurationSec, parseEncoderOutput } = await import(
  join(repoRoot, "apps/export-worker/src/mux.ts")
);

// ── Harness ──────────────────────────────────────────────────────
let passCount = 0;
let failCount = 0;
function pass(name) {
  passCount++;
  console.log(`PASS: ${name}`);
}
function fail(name, msg) {
  failCount++;
  console.error(`FAIL: ${name}${msg ? ": " + msg : ""}`);
}
function assertClose(name, actual, expected, tol = 1e-9) {
  if (Math.abs(actual - expected) <= tol) {
    pass(`${name} (=${actual})`);
  } else {
    fail(name, `expected ${expected}±${tol}, got ${actual}`);
  }
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else fail(name, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function assertTrue(name, cond, msg = "") {
  if (cond) pass(name);
  else fail(name, msg);
}

// ─────────────────────────────────────────────────────────────────
// Group A — audio duration math (M9)
//
// audioDurationSec = frameCount !== undefined ? frameCount/fps : durationSec
// ─────────────────────────────────────────────────────────────────
console.log("\n── Group A: audio duration (M9) ──");

// A1: undershoot — captured 142 frames where round(5.0*30)=150 would be
//     expected; audio must clip to 142/30, NOT 5.0.
assertClose("A1 frameCount=142 fps=30 dur=5.0 → 4.7333…",
  computeAudioDurationSec(142, 30, 5.0), 142 / 30);
assertTrue("A1 differs from durationSec by the frame-count drift",
  Math.abs(computeAudioDurationSec(142, 30, 5.0) - 5.0) > 0.2,
  "expected audio to clip well short of durationSec");

// A2: exact — no drift.
assertClose("A2 frameCount=300 fps=30 dur=10.0 → 10.0",
  computeAudioDurationSec(300, 30, 10.0), 10.0);

// A3: fractional durationSec; frameCount/fps is authoritative.
assertClose("A3 frameCount=301 fps=30 dur=10.05 → 10.0333…",
  computeAudioDurationSec(301, 30, 10.05), 301 / 30);
assertTrue("A3 ignores the fractional durationSec",
  Math.abs(computeAudioDurationSec(301, 30, 10.05) - 10.05) > 1e-3,
  "should not equal durationSec");

// A4: fallback — frameCount absent → durationSec.
assertClose("A4 frameCount=undefined fps=30 dur=5.0 → 5.0 (fallback)",
  computeAudioDurationSec(undefined, 30, 5.0), 5.0);

// A5: happy path — frameCount === round(durationSec*fps) → exact.
assertClose("A5 frameCount=150 fps=30 dur=5.0 → 5.0 (happy path)",
  computeAudioDurationSec(150, 30, 5.0), 5.0);

// Invariant: in the happy path the audio clip length differs from
// durationSec by at most 0.5/fps seconds.
{
  const fps = 30;
  const dur = 5.0;
  const fc = Math.round(dur * fps);
  const drift = Math.abs(computeAudioDurationSec(fc, fps, dur) - dur);
  assertTrue("A6 happy-path drift ≤ 0.5/fps",
    drift <= 0.5 / fps + 1e-9, `drift=${drift}`);
}

// ─────────────────────────────────────────────────────────────────
// Group B — encoder row parsing (m5)
// ─────────────────────────────────────────────────────────────────
console.log("\n── Group B: encoder probe parsing (m5) ──");

const ENCODER_ROWS = [
  " V..... libx264             H.264 / AVC",
  " V..... h264_videotoolbox   VideoToolbox H.264 Encoder",
  " A..... aac                 AAC (Advanced Audio Coding)",
  " V..... hevc_videotoolbox   VideoToolbox H.265 Encoder",
];
const WITH_SEPARATOR = ["Encoders:", " ------", ...ENCODER_ROWS].join("\n");
const WITHOUT_SEPARATOR = ["Encoders:", ...ENCODER_ROWS].join("\n");

const EXPECTED = ["libx264", "h264_videotoolbox", "aac", "hevc_videotoolbox"];

{
  const withSep = parseEncoderOutput(WITH_SEPARATOR);
  for (const e of EXPECTED) {
    assertTrue(`B1 WITH separator contains ${e}`, withSep.has(e));
  }
  assertEq("B1 WITH separator set size", withSep.size, EXPECTED.length);
}

{
  const withoutSep = parseEncoderOutput(WITHOUT_SEPARATOR);
  for (const e of EXPECTED) {
    assertTrue(`B2 WITHOUT separator contains ${e}`, withoutSep.has(e));
  }
  assertEq("B2 WITHOUT separator set size", withoutSep.size, EXPECTED.length);
  // Equality of the two sets — the whole point of the fix.
  const a = parseEncoderOutput(WITH_SEPARATOR);
  assertTrue("B2 WITH == WITHOUT (same encoder set)",
    a.size === withoutSep.size && [...a].every((x) => withoutSep.has(x)));
}

{
  // B3 — the "Encoders:" header line must not be captured as an encoder.
  const withSep = parseEncoderOutput(WITH_SEPARATOR);
  assertTrue("B3 'Encoders:' header not in set", !withSep.has("Encoders:"));
  assertTrue("B3 no header-derived false positive (no ':' token)",
    ![...withSep].some((x) => x.includes(":")));
  assertTrue("B3 libx264 present in both", withSep.has("libx264"));
}

{
  // B4 — empty input → empty set, no crash.
  const empty = parseEncoderOutput("");
  assertEq("B4 empty stdout → empty set", empty.size, 0);
}

// ─────────────────────────────────────────────────────────────────
// Group C — findSceneStartForNode mismatch warn (m8)
//
// Load pageHook.js with mocked DOM globals. The IIFE exposes
// window.__findSceneStartForNode_test for this exact purpose.
// ─────────────────────────────────────────────────────────────────
console.log("\n── Group C: findSceneStartForNode warn (m8) ──");

globalThis.window = { __reelchainExportSceneMeta: [] };
globalThis.document = {
  addEventListener: () => {},
  createElement: () => ({ setAttribute: () => {}, textContent: "" }),
  head: { appendChild: () => {} },
  body: null,
  documentElement: null,
  getElementById: () => null,
  querySelectorAll: () => [],
};

const pageHookSrc = readFileSync(
  join(repoRoot, "apps/export-worker/src/exportReel/pageHook.js"),
  "utf8",
);
// eslint-disable-next-line no-new-func
new Function(pageHookSrc)();
const findSceneStartForNode = globalThis.window.__findSceneStartForNode_test;

assertTrue("C0 test hook exposed", typeof findSceneStartForNode === "function");

// C1 — scene-1 present in meta → returns its startSec, no warn.
{
  globalThis.window.__reelchainExportSceneMeta = [{ index: 1, startSec: 2.5 }];
  const node = {
    closest: () => null,
    classList: { contains: (c) => c === "scene" },
    className: "scene scene-1",
    parentNode: null,
  };
  let warned = false;
  const orig = console.warn;
  console.warn = () => { warned = true; };
  const got = findSceneStartForNode(node);
  console.warn = orig;
  assertEq("C1 returns matching startSec", got, 2.5);
  assertTrue("C1 no warn on match", !warned);
}

// C2 — scene-2 in DOM but only scene-1 in meta → returns 0 + warns.
{
  globalThis.window.__reelchainExportSceneMeta = [{ index: 1, startSec: 2.5 }];
  const node = {
    closest: () => null,
    classList: { contains: (c) => c === "scene" },
    className: "scene scene-2",
    parentNode: null,
  };
  let warnMsg = "";
  const orig = console.warn;
  console.warn = (m) => { warnMsg = String(m); };
  const got = findSceneStartForNode(node);
  console.warn = orig;
  assertEq("C2 returns 0 on index mismatch", got, 0);
  assertTrue("C2 warn fired", warnMsg.length > 0, "expected a console.warn");
  assertTrue("C2 warn names the offending scene index",
    warnMsg.includes("scene-2"), warnMsg);
  assertTrue("C2 warn reports scenesMeta indices",
    warnMsg.includes("indices=[1]"), warnMsg);
}

// C3 — node not inside any .scene → returns 0, no warn (legitimate case).
{
  globalThis.window.__reelchainExportSceneMeta = [{ index: 1, startSec: 2.5 }];
  const node = {
    closest: () => null,
    classList: { contains: () => false },
    className: "",
    parentNode: null,
  };
  let warned = false;
  const orig = console.warn;
  console.warn = () => { warned = true; };
  const got = findSceneStartForNode(node);
  console.warn = orig;
  assertEq("C3 returns 0 outside any scene", got, 0);
  assertTrue("C3 no warn outside any scene", !warned);
}

// ── Summary ──────────────────────────────────────────────────────
console.log("");
console.log(`${passCount} passed, ${failCount} failed`);
if (failCount > 0) process.exit(1);
