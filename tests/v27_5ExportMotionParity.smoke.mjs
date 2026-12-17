// tests/v27_5ExportMotionParity.smoke.mjs
//
// v0.27.5 — guards the export-pipeline motion parity changes.
//
// What v0.27.5 ships:
//
//   Part 1 — Multi-value animation parsing in deterministicExport.ts.
//     captureAnimationOriginals now stores an array of
//     {name, delaySec, durationSec} per element. forceAnimationStateAt
//     emits a comma-separated animation-delay matching the captured
//     order. Single-animation elements still produce a single token
//     with no comma — byte-identical to pre-v0.27.5.
//
//   Part 2 — Scene transition window.
//     Renderer emits data-fade-ms="400" on v27 sections.
//     Player JS (v4) writes data-scene-state alongside .active.
//     forceAnimationStateAt walks active + exiting scenes during
//     the cross-fade window, sets per-scene opacity via fadeOpacityAt
//     (cubic-bezier `ease`), with hasPredecessor / hasSuccessor
//     guards against fade-from-black at reel edges.
//     exportCloneFilter and isInActiveScene switch on
//     data-scene-state for v27 scenes; v26 scenes keep the legacy
//     .active fallback.
//
// What v0.27.5 does NOT ship (deliberate):
//   - canvas fallback (cssAnimationCanvasFallback.ts) hero-emphasize
//     parity. Taint-mode-only path; tracked as a follow-up.
//   - any change to v26 scene rendering or v26 export semantics.
//     The byte-identical contract is preserved.
//
// Run with: node --experimental-strip-types tests/v27_5ExportMotionParity.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) { passes += 1; console.log(`PASS: ${msg}`); }
function fail(msg) { failures += 1; console.error(`FAIL: ${msg}`); }
function check(name, actual, expected, eps = 1e-6) {
  const ok = Math.abs(actual - expected) < eps;
  if (ok) pass(`${name} (got ${actual.toFixed(6)})`);
  else fail(`${name} — expected ${expected}, got ${actual}`);
}

const detExportPath = join(
  repoRoot,
  "apps/web/src/lib/deterministicExport.ts",
);
const detExportSrc = readFileSync(detExportPath, "utf8");

const playerPath = join(
  repoRoot,
  "apps/web/src/lib/bakePlayerScript.ts",
);
const playerSrc = readFileSync(playerPath, "utf8");

const rendererPath = join(
  repoRoot,
  "packages/shared/src/render/compositionRenderer.ts",
);
const rendererSrc = readFileSync(rendererPath, "utf8");

const baseStylesPath = join(
  repoRoot,
  "packages/shared/src/render/baseStyles.ts",
);
const baseStylesSrc = readFileSync(baseStylesPath, "utf8");

// ════════════════════════════════════════════════════════════════
// Part 1 — Multi-value animation parsing
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 1: Multi-value animation parsing ────────────────");

// (1.A) AnimationOriginal interface uses the array shape.
if (
  !/interface AnimationOriginal\s*\{[\s\S]*?animations:\s*Array<\{\s*name:\s*string;\s*delaySec:\s*number;\s*durationSec:\s*number;\s*\}>/.test(
    detExportSrc,
  )
) {
  fail(
    "AnimationOriginal interface missing the v0.27.5 animations: Array<{name, delaySec, durationSec}> shape",
  );
} else {
  pass("AnimationOriginal carries animations: Array<{name, delaySec, durationSec}>");
}

// (1.B) parseAllTimeValues helper exists.
if (!/function parseAllTimeValues\(/.test(detExportSrc)) {
  fail("parseAllTimeValues helper not declared");
} else {
  pass("parseAllTimeValues helper declared");
}

// (1.C) parseFirstTimeValue is preserved (used internally by
// parseAllTimeValues).
if (!/function parseFirstTimeValue\(/.test(detExportSrc)) {
  fail(
    "parseFirstTimeValue removed — needed as a single-token primitive for parseAllTimeValues",
  );
} else {
  pass("parseFirstTimeValue retained for single-token parsing");
}

// (1.D) captureAnimationOriginals splits all three CSS shorthands
// on comma.
const captureBlock = (() => {
  const idx = detExportSrc.indexOf("function captureAnimationOriginals");
  if (idx < 0) return "";
  // Find function end heuristically — next "\nfunction " or next 6000 chars.
  const after = detExportSrc.slice(idx);
  const next = after.indexOf("\nfunction ", 1);
  return after.slice(0, next > 0 ? next : 6000);
})();
if (!captureBlock) {
  fail("captureAnimationOriginals function not found");
} else {
  if (captureBlock.includes("parseAllTimeValues(cs.animationDelay)")) {
    pass("captureAnimationOriginals parses animationDelay via parseAllTimeValues");
  } else {
    fail(
      "captureAnimationOriginals doesn't call parseAllTimeValues on animationDelay",
    );
  }
  if (captureBlock.includes("parseAllTimeValues(cs.animationDuration)")) {
    pass("captureAnimationOriginals parses animationDuration via parseAllTimeValues");
  } else {
    fail(
      "captureAnimationOriginals doesn't call parseAllTimeValues on animationDuration",
    );
  }
  if (captureBlock.includes("animName") && captureBlock.match(/animName[\s\S]{0,100}\.split\(","\)/)) {
    pass("captureAnimationOriginals splits animationName on comma");
  } else {
    fail("captureAnimationOriginals doesn't split animationName on comma");
  }
  // Length-mismatch defensive warning.
  if (/Math\.min\(names\.length,\s*delays\.length,\s*durations\.length\)/.test(captureBlock)) {
    pass("captureAnimationOriginals takes min(lengths) when shorthands disagree");
  } else {
    fail(
      "captureAnimationOriginals missing the min(lengths) defensive truncation",
    );
  }
}

// (1.E) forceAnimationStateAt emits comma-joined animationDelay.
const forceBlock = (() => {
  const idx = detExportSrc.indexOf("function forceAnimationStateAt");
  if (idx < 0) return "";
  const after = detExportSrc.slice(idx);
  const next = after.indexOf("\nfunction ", 1);
  return after.slice(0, next > 0 ? next : 8000);
})();
if (!forceBlock) {
  fail("forceAnimationStateAt function not found");
} else {
  if (
    forceBlock.includes("original.animations") &&
    /tokens\.join\(",\s*"\)/.test(forceBlock)
  ) {
    pass(
      "forceAnimationStateAt emits comma-joined animation-delay matching captured array order",
    );
  } else {
    fail(
      "forceAnimationStateAt missing per-animation tokenization or comma-join",
    );
  }
}

// (1.F) Math reproduction — multi-value parsing produces independent
// per-animation clamped values.
//
// Re-implement parseAllTimeValues (mirrors the source).
function parseFirstTimeValue(input) {
  if (!input) return 0;
  const first = String(input).split(",")[0].trim();
  if (first.endsWith("ms")) {
    const n = parseFloat(first.slice(0, -2));
    return Number.isFinite(n) ? n / 1000 : 0;
  }
  if (first.endsWith("s")) {
    const n = parseFloat(first.slice(0, -1));
    return Number.isFinite(n) ? n : 0;
  }
  const n = parseFloat(first);
  return Number.isFinite(n) ? n : 0;
}
function parseAllTimeValues(input) {
  if (!input) return [];
  return input
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .map(parseFirstTimeValue);
}
function computeMultiValueInlineDelay(sceneElapsed, animations) {
  return animations
    .map((a) => {
      const progress = sceneElapsed - a.delaySec;
      const clamped = Math.max(0, Math.min(a.durationSec, progress));
      return `${-clamped}s`;
    })
    .join(", ");
}

// data-reveal hero row, i=0:
//   animation-name:     card-data-row-in, hero-emphasize
//   animation-duration: 0.4s, 1.5s
//   animation-delay:    0.2s, 0.3s
const heroRowZero = {
  animations: [
    { name: "card-data-row-in", delaySec: 0.2, durationSec: 0.4 },
    { name: "hero-emphasize", delaySec: 0.3, durationSec: 1.5 },
  ],
};

// At sceneElapsed=0: both pre-delay → 0,0. (JS string-coerces -0 to "0",
// so the emitted token is "0s", not "-0s". The CSS interpretation is
// the same — animation-delay: 0s freezes at the initial keyframe of
// each animation.)
if (computeMultiValueInlineDelay(0, heroRowZero.animations) !== "0s, 0s") {
  fail(
    "multi-value at t=0: expected '0s, 0s', got " +
      computeMultiValueInlineDelay(0, heroRowZero.animations),
  );
} else {
  pass("multi-value freeze at t=0 → '0s, 0s' (both animations pre-delay, JS -0 string-coerces to 0)");
}

// At sceneElapsed=0.5:
//   anim 0: 0.5 - 0.2 = 0.3 (within [0, 0.4]) → -0.3s
//   anim 1: 0.5 - 0.3 = 0.2 (within [0, 1.5]) → -0.2s
if (computeMultiValueInlineDelay(0.5, heroRowZero.animations) !== "-0.3s, -0.2s") {
  fail(
    "multi-value at t=0.5: expected '-0.3s, -0.2s', got " +
      computeMultiValueInlineDelay(0.5, heroRowZero.animations),
  );
} else {
  pass("multi-value at t=0.5 → '-0.3s, -0.2s' (per-animation independent progress)");
}

// At sceneElapsed=2.0 (long past both):
//   anim 0: 2.0 - 0.2 = 1.8, clamped to 0.4 → -0.4s
//   anim 1: 2.0 - 0.3 = 1.7, clamped to 1.5 → -1.5s
if (computeMultiValueInlineDelay(2.0, heroRowZero.animations) !== "-0.4s, -1.5s") {
  fail(
    "multi-value at t=2.0: expected '-0.4s, -1.5s', got " +
      computeMultiValueInlineDelay(2.0, heroRowZero.animations),
  );
} else {
  pass("multi-value past-end at t=2.0 → '-0.4s, -1.5s' (each clamped at its own duration)");
}

// (1.G) Single-animation regression — must produce no comma, byte-
// identical to pre-v0.27.5 single-value path.
const singleAnim = {
  animations: [{ name: "card-data-row-in", delaySec: 0.2, durationSec: 0.4 }],
};
const singleEmit = computeMultiValueInlineDelay(0.5, singleAnim.animations);
if (singleEmit !== "-0.3s") {
  fail(
    "single-value emit: expected '-0.3s' (no comma), got '" + singleEmit + "'",
  );
} else {
  pass("single-animation freeze emits a single value with no comma (v26 byte-identical)");
}
if (singleEmit.includes(",")) {
  fail("single-value emit contains a comma — would produce different bytes than v0.27.4");
} else {
  pass("single-animation emit contains no comma — preserves v0.26 byte contract");
}

// (1.H) parseAllTimeValues splits and parses correctly.
const parsed = parseAllTimeValues("200ms, 300ms");
if (parsed.length === 2 && Math.abs(parsed[0] - 0.2) < 1e-9 && Math.abs(parsed[1] - 0.3) < 1e-9) {
  pass("parseAllTimeValues('200ms, 300ms') → [0.2, 0.3]");
} else {
  fail("parseAllTimeValues('200ms, 300ms') wrong: got " + JSON.stringify(parsed));
}
const parsedSingle = parseAllTimeValues("0.4s");
if (parsedSingle.length === 1 && Math.abs(parsedSingle[0] - 0.4) < 1e-9) {
  pass("parseAllTimeValues('0.4s') → [0.4] (single-value collapses to length-1 array)");
} else {
  fail("parseAllTimeValues('0.4s') wrong: got " + JSON.stringify(parsedSingle));
}
const parsedEmpty = parseAllTimeValues("");
if (parsedEmpty.length === 0) {
  pass("parseAllTimeValues('') → [] (empty input)");
} else {
  fail("parseAllTimeValues('') wrong: got " + JSON.stringify(parsedEmpty));
}

// ════════════════════════════════════════════════════════════════
// Part 2 — Scene transition window
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 2: Scene transition window ──────────────────────");

// (2.A) Renderer emits data-fade-ms="400" on v27 scenes only.
if (!rendererSrc.includes('data-fade-ms="400"')) {
  fail("compositionRenderer.ts does not emit data-fade-ms=\"400\"");
} else {
  pass("compositionRenderer.ts emits data-fade-ms=\"400\" (matches CSS .scene[data-fv=\"v27\"] transition)");
}
// And it must be gated on formatVersion === "v27" so v26 scenes
// don't carry it.
const v27AttrsBlock = (() => {
  const idx = rendererSrc.indexOf("v27Attrs");
  if (idx < 0) return "";
  return rendererSrc.slice(idx, idx + 600);
})();
if (
  !v27AttrsBlock.includes('formatVersion === "v27"') ||
  !v27AttrsBlock.includes('data-fade-ms="400"')
) {
  fail(
    "data-fade-ms not gated on formatVersion === \"v27\" — would pollute v26 export contract",
  );
} else {
  pass("data-fade-ms gated on formatVersion === \"v27\" (v26 scenes stay clean)");
}

// (2.B) Renderer emits initial data-scene-state="inactive" on v27.
if (!rendererSrc.includes('data-scene-state="inactive"')) {
  fail("compositionRenderer.ts missing initial data-scene-state=\"inactive\"");
} else {
  pass("compositionRenderer.ts emits initial data-scene-state=\"inactive\" on v27 scenes");
}

// (2.C) Player script bumped to v4.
if (!/PLAYER_SCRIPT_VERSION\s*=\s*4/.test(playerSrc)) {
  fail(
    "PLAYER_SCRIPT_VERSION not bumped to 4 — existing assembled-reel caches would skip the v0.27.5 4-state model",
  );
} else {
  pass("PLAYER_SCRIPT_VERSION === 4 (forces auto-rebuild of pre-v0.27.5 assembled reels)");
}

// (2.D) Player updateOnTime branches on data-fade-ms (v27 vs v26 path).
if (
  !/data-fade-ms/.test(playerSrc) ||
  !/getAttribute\("data-fade-ms"\)/.test(playerSrc)
) {
  fail("Player JS doesn't read data-fade-ms — v27/v26 branch missing");
} else {
  pass("Player JS reads data-fade-ms to switch between v27 4-state and v26 binary toggle");
}
if (!/setAttribute\("data-scene-state"/.test(playerSrc)) {
  fail("Player JS doesn't write data-scene-state — export pipeline can't track exiting scenes");
} else {
  pass("Player JS writes data-scene-state (entering / active / exiting / inactive)");
}

// (2.E) Player preserves binary toggle for v26 (the `else` branch
// of the fadeMs check uses the pre-v0.27.5 add/remove pattern).
if (
  !/fadeMs\s*>\s*0[\s\S]{0,3000}?else\s*\{[\s\S]{0,400}?classList\.add\("active"\)[\s\S]{0,400}?classList\.remove\("active"\)/.test(
    playerSrc,
  )
) {
  fail(
    "Player JS missing the v26 fallback branch with binary .active toggle (v0.26 byte-identical contract at risk)",
  );
} else {
  pass("Player JS v26 fallback branch preserves binary .active toggle");
}

// (2.F) deterministicExport.ts: exportCloneFilter rewritten for
// data-scene-state.
const filterBlock = (() => {
  const idx = detExportSrc.indexOf("function exportCloneFilter");
  if (idx < 0) return "";
  return detExportSrc.slice(idx, idx + 4000);
})();
if (!filterBlock) {
  fail("exportCloneFilter not found");
} else {
  if (filterBlock.includes('"exiting"') && filterBlock.includes("data-scene-state")) {
    pass("exportCloneFilter keeps v27 exiting scenes via data-scene-state check");
  } else {
    fail("exportCloneFilter doesn't recognise exiting scenes");
  }
  // Must still skip inactive scenes.
  if (filterBlock.includes("return false") && filterBlock.includes("active")) {
    pass("exportCloneFilter still skips inactive scenes (v26 fallback preserved)");
  } else {
    fail("exportCloneFilter no longer skips inactive scenes — would re-include all scenes");
  }
}

// (2.G) deterministicExport.ts: forceAnimationStateAt walks
// in-frame scenes plural, computes per-scene sceneElapsed.
if (
  !forceBlock.includes("inFrame") ||
  !forceBlock.includes("for (const entry of inFrame)")
) {
  fail("forceAnimationStateAt doesn't loop over an inFrame array");
} else {
  pass("forceAnimationStateAt loops over an inFrame array (active + optional exiting)");
}
// Per-scene sceneElapsed (each scene has its own startSec).
if (forceBlock.match(/sceneElapsed\s*=\s*Math\.max\(0,\s*tSec\s*-\s*meta\.startSec\)/)) {
  pass("forceAnimationStateAt computes per-scene sceneElapsed using meta.startSec");
} else {
  fail("forceAnimationStateAt doesn't anchor sceneElapsed to per-scene startSec");
}

// (2.H) fadeOpacityAt helper exists and has hasPredecessor /
// hasSuccessor parameters.
if (
  !/function fadeOpacityAt\([^)]*hasPredecessor[^)]*hasSuccessor/.test(
    detExportSrc,
  )
) {
  fail(
    "fadeOpacityAt missing or doesn't take hasPredecessor / hasSuccessor flags (first/last-scene fade-from-black risk)",
  );
} else {
  pass("fadeOpacityAt declared with hasPredecessor + hasSuccessor guards");
}

// (2.I) cssEaseAt helper exists (CSS `ease` cubic-bezier solver).
if (!/function cssEaseAt\(/.test(detExportSrc)) {
  fail(
    "cssEaseAt helper missing — would mean linear ramp instead of CSS `ease` (motion-parity regression)",
  );
} else {
  pass("cssEaseAt cubic-bezier solver declared (matches CSS `ease`)");
}

// (2.J) Math reproduction — fadeOpacityAt behaviour. Re-implement
// the helpers here to lock in the contract.
function cssEaseAt(p) {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const x1 = 0.25, y1 = 0.1, x2 = 0.25, y2 = 1.0;
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (s) => ((ax * s + bx) * s + cx) * s;
  const sampleY = (s) => ((ay * s + by) * s + cy) * s;
  const sampleDerivX = (s) => (3 * ax * s + 2 * bx) * s + cx;
  let s = p;
  for (let i = 0; i < 8; i++) {
    const x = sampleX(s) - p;
    if (Math.abs(x) < 1e-6) return sampleY(s);
    const dx = sampleDerivX(s);
    if (Math.abs(dx) < 1e-6) break;
    s -= x / dx;
  }
  let lo = 0, hi = 1;
  s = p;
  for (let i = 0; i < 32; i++) {
    const x = sampleX(s);
    if (Math.abs(x - p) < 1e-6) return sampleY(s);
    if (p > x) lo = s; else hi = s;
    s = (lo + hi) / 2;
  }
  return sampleY(s);
}
function fadeOpacityAt(t, sceneStart, sceneEnd, fadeMs, hasPred, hasSucc) {
  const fadeSec = fadeMs / 1000;
  if (fadeSec <= 0) return t >= sceneStart && t < sceneEnd ? 1 : 0;
  if (t < sceneStart) return 0;
  if (t < sceneStart + fadeSec) {
    if (!hasPred) return 1;
    return cssEaseAt((t - sceneStart) / fadeSec);
  }
  if (t < sceneEnd) return 1;
  if (!hasSucc) return 1; // Last scene: hold past sceneEnd indefinitely.
  if (t < sceneEnd + fadeSec) {
    return 1 - cssEaseAt((t - sceneEnd) / fadeSec);
  }
  return 0;
}

// Middle scene (has both predecessor and successor): full ramp on both ends.
// At sceneStart: opacity = 0.
check("fadeOpacityAt middle scene at sceneStart", fadeOpacityAt(2.0, 2.0, 5.0, 400, true, true), 0);
// At sceneStart + 0.4 (end of enter ramp): opacity = 1.
check("fadeOpacityAt middle scene at end-of-enter", fadeOpacityAt(2.4, 2.0, 5.0, 400, true, true), 1);
// At sceneStart + 1.0 (well past enter, well before exit): opacity = 1.
check("fadeOpacityAt middle scene at hold", fadeOpacityAt(3.0, 2.0, 5.0, 400, true, true), 1);
// At sceneEnd: opacity = 1 (just entering exit window).
check("fadeOpacityAt middle scene at sceneEnd", fadeOpacityAt(5.0, 2.0, 5.0, 400, true, true), 1);
// At sceneEnd + 0.4 (end of exit ramp): opacity = 0.
check("fadeOpacityAt middle scene at end-of-exit", fadeOpacityAt(5.4, 2.0, 5.0, 400, true, true), 0);

// Mid-enter at p=0.5: should be cssEaseAt(0.5) ≈ 0.802 (CSS ease at midpoint).
const midEnterOpacity = fadeOpacityAt(2.2, 2.0, 5.0, 400, true, true);
const expectedEase05 = cssEaseAt(0.5);
if (Math.abs(midEnterOpacity - expectedEase05) < 1e-6) {
  pass(`fadeOpacityAt mid-enter (p=0.5) → cssEase(0.5) ≈ ${expectedEase05.toFixed(4)} (NOT linear 0.5)`);
} else {
  fail(`fadeOpacityAt mid-enter expected ${expectedEase05}, got ${midEnterOpacity}`);
}
// Sanity — cssEaseAt(0.5) is meaningfully different from 0.5 (linear).
if (Math.abs(expectedEase05 - 0.5) < 0.05) {
  fail(`cssEaseAt(0.5) ≈ ${expectedEase05} is too close to linear 0.5 — solver may be wrong`);
} else {
  pass(`cssEaseAt(0.5) ≈ ${expectedEase05.toFixed(4)} (≠ linear 0.5 by >5%, ease curve verified)`);
}

// First scene (no predecessor): no enter ramp.
check("fadeOpacityAt first scene at sceneStart", fadeOpacityAt(0.0, 0.0, 3.0, 400, false, true), 1);
check("fadeOpacityAt first scene mid-enter", fadeOpacityAt(0.2, 0.0, 3.0, 400, false, true), 1);
check("fadeOpacityAt first scene at end-of-enter", fadeOpacityAt(0.4, 0.0, 3.0, 400, false, true), 1);
// Exit ramp still applies.
check("fadeOpacityAt first scene at end-of-exit", fadeOpacityAt(3.4, 0.0, 3.0, 400, false, true), 0);

// Last scene (no successor): no exit ramp.
check("fadeOpacityAt last scene at sceneEnd", fadeOpacityAt(5.0, 2.0, 5.0, 400, true, false), 1);
check("fadeOpacityAt last scene mid-exit", fadeOpacityAt(5.2, 2.0, 5.0, 400, true, false), 1);
check("fadeOpacityAt last scene past-exit", fadeOpacityAt(5.4, 2.0, 5.0, 400, true, false), 1);
// Enter ramp still applies.
check("fadeOpacityAt last scene at sceneStart", fadeOpacityAt(2.0, 2.0, 5.0, 400, true, false), 0);

// (2.K) v26 byte-identical: data-fade-ms is NOT in v26 attrs path.
// The renderer's v27Attrs constant is empty for v26.
//
// v0.28.0a — the conditional now also includes v28, since v28
// scenes carry the same data-fade-ms / data-scene-state attrs as
// v27 (cross-fade machinery is inherited via the cascade). The
// regex tolerates either `formatVersion === "v27" ? …` (the v0.27
// shape) or `formatVersion === "v27" || formatVersion === "v28" ? …`
// (post-v0.28.0a). The CONTRACT being checked is unchanged: the
// false branch must be `""` so v26 scene roots stay
// byte-identical to the v0.26.x baseline.
//
// v0.29.0a — extended to tolerate `… || formatVersion === "v29"`
// as a third optional alternation. v29 inherits v28's four-state
// model and emits the same data-fade-ms / data-scene-state attrs;
// this is the same kind of additive widening as the v28 step. The
// false branch is still `""`, so the v26 byte-identical contract
// remains the actual thing being guarded.
const rendererInlineBlock = rendererSrc.slice(
  rendererSrc.indexOf("const inlineStyle ="),
  rendererSrc.indexOf("return `<section"),
);
if (
  rendererInlineBlock.includes("v27Attrs") &&
  !rendererInlineBlock.match(
    /v27Attrs\s*=\s*formatVersion\s*===\s*"v27"(?:\s*\|\|\s*formatVersion\s*===\s*"v28")?(?:\s*\|\|\s*formatVersion\s*===\s*"v29")?\s*\?[\s\S]*?:\s*""/,
  )
) {
  fail(
    "v27Attrs branch isn't `formatVersion === \"v27\" [|| === \"v28\"] [|| === \"v29\"] ? <attrs> : \"\"` — v26 byte-identical contract at risk",
  );
} else {
  pass("v27Attrs is empty string for v26 (renderer byte-identical for v26)");
}

// (2.L) cleanup loop also clears style.opacity (the new mutation).
const cleanupBlock = (() => {
  const idx = detExportSrc.indexOf("Clear all forced animation overrides");
  if (idx < 0) return "";
  return detExportSrc.slice(idx, idx + 2000);
})();
if (!cleanupBlock.includes('el.style.opacity = ""')) {
  fail(
    "Cleanup loop doesn't clear style.opacity — exit-window opacity would persist into next preview",
  );
} else {
  pass("Cleanup loop clears style.opacity (defends preview after export)");
}

// (2.M) baseStyles 400ms transition is unchanged (v0.27.2 contract);
// also that the 80ms v26 rule is preserved.
if (!/\.scene\s*\{[^}]*transition:\s*opacity\s*80ms/.test(baseStylesSrc)) {
  fail(
    "v26 .scene 80ms cross-fade no longer present — would break byte-identical v26 contract",
  );
} else {
  pass("v26 .scene 80ms cross-fade preserved");
}
if (
  !/\.scene\[data-fv="v27"\]\s*\{[^}]*transition:\s*opacity\s*400ms/.test(
    baseStylesSrc,
  )
) {
  fail(
    "v27 400ms cross-fade override no longer present — data-fade-ms=\"400\" would be wrong",
  );
} else {
  pass("v27 .scene 400ms transition preserved (data-fade-ms in sync)");
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(`All ${passes} v0.27.5 export motion parity smoke tests passed.`);
  process.exit(0);
} else {
  console.error(`${failures} of ${passes + failures} test(s) failed.`);
  process.exit(1);
}
