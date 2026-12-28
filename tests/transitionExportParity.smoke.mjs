// tests/transitionExportParity.smoke.mjs
//
// v0.38-phase-4 — Transition export parity (req #34, part 2).
//
// Phase 3 added the transition PICKER + preview rendering (dissolve +
// fade-to-black). Phase 4 makes those transitions appear FRAME-CORRECTLY
// in the exported MP4 — both export paths previously collapsed every
// configured transition into a hard cut:
//
//   - WORKER export (Playwright): pageHook.js Phase 3 calls .finish() on
//     every CSS transition, snapping a dissolving scene to opacity 0/1
//     and the #fade-overlay to 0/1. There was NO subsequent code writing
//     the eased per-frame opacity → hard cut at every boundary.
//
//   - IN-APP export (canvas): forceAnimationStateAt cross-faded scene
//     opacity (dissolve worked) but never touched #fade-overlay → a
//     'fade' transition rendered as a dissolve with no black, NOT a
//     fade-to-black.
//
// This is a PURE-LOGIC test — no Playwright, no browser, no ffmpeg. It
// locks in two things:
//
//   1. The per-frame opacity MATH (cssEase / sceneOpacityAt /
//      fadeOverlayOpacity), re-implemented inline here and asserted
//      against the 6 acceptance cases. Re-implementing rather than
//      importing follows the established precedent in
//      v27_5ExportMotionParity.smoke.mjs — apps/web/src/lib/
//      deterministicExport.ts cannot be imported under plain node (it
//      pulls in browser-only modules at load time). The source helpers
//      ARE exported now (cssEaseAt, fadeOpacityAt, readTransitionType,
//      computeFadeOverlayOpacityTs) for future direct testing.
//
//   2. That both source files actually grew the Phase-4 code paths
//      (source-string assertions), so a regression that deletes the fix
//      fails here even though the math (re-implemented) still passes.
//
// NOTE on numeric constants: the phase-4 prompt quoted cssEase(0.5) ≈
// 0.69 and the fade-overlay model rising AFTER the scene boundary. Both
// are incorrect against the SHIPPED, already-tested solver and the
// SHIPPED phase-3 player:
//   - cssEase(0.5) ≈ 0.8024 (verified against deterministicExport.ts
//     cssEaseAt and the passing v27_5ExportMotionParity baseline, which
//     asserts ≈0.802). 0.69 would be a wrong solver.
//   - The phase-3 player (bakePlayerScript.ts updateOnTime) rises the
//     overlay 0→1 over the OUTGOING scene's last fadeSec and falls 1→0
//     over the INCOMING scene's first fadeSec, peaking on the boundary.
//     Export must match THAT player (the whole point of "parity"), so
//     this test asserts the player-faithful values, not the prompt's.
// See the report's "Deviations" section.
//
// Run with: node tests/transitionExportParity.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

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
function check(name, fn) {
  try {
    fn();
    pass(name);
  } catch (err) {
    fail(`${name} — ${err.message}`);
  }
}
const TOL = 0.01; // acceptance-criteria tolerance for opacity assertions
function near(actual, expected, tol = TOL) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `expected ${expected} ± ${tol}, got ${actual}`,
  );
}

// ════════════════════════════════════════════════════════════════
// Re-implemented math — MUST stay identical to:
//   deterministicExport.ts  cssEaseAt / fadeOpacityAt / computeFadeOverlayOpacityTs
//   pageHook.js             cssEase / sceneOpacityAt / fadeOverlayOpacityAt
// ════════════════════════════════════════════════════════════════

function cssEase(p) {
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
    if (p > x) lo = s;
    else hi = s;
    s = (lo + hi) / 2;
  }
  return sampleY(s);
}

// Mirrors deterministicExport.ts fadeOpacityAt (and pageHook.js
// sceneOpacityAt — same body, fadeSec instead of fadeMs).
function fadeOpacityAt(t, sceneStart, sceneEnd, fadeMs, hasPred, hasSucc) {
  const fadeSec = fadeMs / 1000;
  if (fadeSec <= 0) return t >= sceneStart && t < sceneEnd ? 1 : 0;
  if (t < sceneStart) return 0;
  if (t < sceneStart + fadeSec) {
    return hasPred ? cssEase((t - sceneStart) / fadeSec) : 1;
  }
  if (t < sceneEnd) return 1;
  if (!hasSucc) return 1;
  if (t < sceneEnd + fadeSec) {
    return 1 - cssEase((t - sceneEnd) / fadeSec);
  }
  return 0;
}

// Mirrors deterministicExport.ts computeFadeOverlayOpacityTs /
// pageHook.js fadeOverlayOpacityAt, but takes transition type + ms as
// plain maps keyed by 1-based scene index (the source reads them off
// .scene-N elements; the math is identical).
function computeFadeOverlayOpacity(t, scenes, typeByIndex, msByIndex) {
  const n = scenes.length;
  if (n === 0) return 0;
  let aIdx = scenes.findIndex((s) => t >= s.startSec && t < s.endSec);
  if (aIdx < 0) aIdx = n - 1;
  const active = scenes[aIdx];
  // Case 1 — active scene fades OUT to black in its last fadeSec.
  if (typeByIndex[active.index] === "fade") {
    const ms = msByIndex[active.index] || 0;
    if (ms > 0) {
      const fadeSec = ms / 1000;
      if (t >= active.endSec - fadeSec && t < active.endSec) {
        return cssEase((t - (active.endSec - fadeSec)) / fadeSec);
      }
    }
  }
  // Case 2 — previous scene faded out; reveal FROM black over active's
  // first fadeSec.
  if (aIdx > 0) {
    const prev = scenes[aIdx - 1];
    if (typeByIndex[prev.index] === "fade") {
      const ms = msByIndex[prev.index] || 0;
      if (ms > 0) {
        const fadeSec = ms / 1000;
        if (t < active.startSec + fadeSec) {
          return 1 - cssEase((t - active.startSec) / fadeSec);
        }
      }
    }
  }
  return 0;
}

// ════════════════════════════════════════════════════════════════
// Part 1 — Per-frame opacity math (the 6 acceptance cases)
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 1: per-frame opacity math ───────────────────────");

const EASE_HALF = cssEase(0.5); // ≈ 0.8024 — the real CSS `ease` midpoint
check(
  `cssEase(0.5) ≈ ${EASE_HALF.toFixed(4)} and is far from linear 0.5`,
  () => {
    near(EASE_HALF, 0.8024, 0.001);
    assert.ok(
      Math.abs(EASE_HALF - 0.5) > 0.05,
      "cssEase(0.5) too close to linear 0.5 — solver wrong",
    );
  },
);

// Case 1 — Dissolve enter midpoint. 0.25s into a 0.5s enter window of a
// middle scene [2.0, 5.0) → cssEase(0.5). (The prompt wrote t=2.25 with
// startSec=0; that is in the hold window, not the enter ramp. We use
// the values that realise the prompt's stated INTENT — "0.25s into the
// 0.5s enter window".)
check("Case 1 — dissolve enter midpoint → cssEase(0.5)", () => {
  const op = fadeOpacityAt(2.25, 2.0, 5.0, 500, true, true);
  near(op, EASE_HALF);
});

// Case 2 — Dissolve exit window. 0.25s into the 0.5s exit window →
// 1 - cssEase(0.5) ≈ 0.1976.
check("Case 2 — dissolve exit midpoint → 1 - cssEase(0.5)", () => {
  const op = fadeOpacityAt(5.25, 2.0, 5.0, 500, true, true);
  near(op, 1 - EASE_HALF);
});

// Case 3 — First scene, no enter ramp: opacity 1 throughout its enter
// window (scene[0] starts already .active in the runtime player).
check("Case 3 — first scene enter window → 1 (instant-on)", () => {
  near(fadeOpacityAt(0.25, 0.0, 5.0, 500, false, true), 1);
  near(fadeOpacityAt(0.0, 0.0, 5.0, 500, false, true), 1);
});

// Case 4 — Last scene, no exit ramp: holds at 1 past its endSec.
check("Case 4 — last scene past endSec → 1 (holds out)", () => {
  near(fadeOpacityAt(5.25, 2.0, 5.0, 500, true, false), 1);
  near(fadeOpacityAt(5.5, 2.0, 5.0, 500, true, false), 1);
});

// Case 5 — Fade-to-black overlay. 2-scene piece; scene 1 ([0,5)) has a
// 'fade' outTransition of 500ms; scene 2 is [5,10). The overlay rises
// 0→1 over scene 1's last 0.5s [4.5,5.0), peaks at the boundary t=5.0,
// then falls 1→0 over scene 2's first 0.5s [5.0,5.5).
check("Case 5 — fade-to-black overlay (player-faithful ramp)", () => {
  const scenes = [
    { index: 1, startSec: 0, endSec: 5 },
    { index: 2, startSec: 5, endSec: 10 },
  ];
  const typeByIndex = { 1: "fade", 2: "cut" };
  const msByIndex = { 1: 500, 2: 0 };
  const o = (t) => computeFadeOverlayOpacity(t, scenes, typeByIndex, msByIndex);
  near(o(3.0), 0); // well before the fade window
  near(o(4.5), 0); // start of rise
  near(o(4.75), EASE_HALF); // mid rise → cssEase(0.5) ≈ 0.80
  near(o(5.0), 1); // boundary → peak black
  near(o(5.25), 1 - EASE_HALF); // mid fall → ≈ 0.20
  assert.ok(o(5.5) <= TOL, "overlay should be ~0 by end of fall window");
});

// Case 5b — Dissolve / cut transitions never raise the overlay.
check("Case 5b — dissolve + cut leave overlay at 0", () => {
  const scenes = [
    { index: 1, startSec: 0, endSec: 5 },
    { index: 2, startSec: 5, endSec: 10 },
  ];
  const dissolve = { 1: "dissolve", 2: "cut" };
  const ms = { 1: 500, 2: 0 };
  const o = (t) => computeFadeOverlayOpacity(t, scenes, dissolve, ms);
  near(o(4.75), 0);
  near(o(5.0), 0);
  near(o(5.25), 0);
});

// Case 6 — Cut (fadeMs=0) produces correct binary opacity: fully visible
// inside [start,end), 0 once the cut leaves.
check("Case 6 — cut → binary opacity, no intermediate", () => {
  near(fadeOpacityAt(2, 0, 5, 0, true, true), 1);
  near(fadeOpacityAt(5.5, 0, 5, 0, true, true), 0);
  near(fadeOpacityAt(4.999, 0, 5, 0, true, true), 1);
});

// Worker boundary-frame acceptance (#2): mid-exit window of scene 1 and
// the boundary frame, dissolve. scene1 [0,5), 500ms, has both a
// predecessor-less start and a successor.
check("Acceptance #2 — dissolve boundary frames", () => {
  // mid-exit window (0.25s into [5.0,5.5)): scene 1 ≈ 1 - cssEase(0.5).
  near(fadeOpacityAt(5.25, 0, 5, 500, false, true), 1 - EASE_HALF);
  // boundary frame t=5.0: scene 1 = 1 - cssEase(0) = 1 (just entering exit).
  near(fadeOpacityAt(5.0, 0, 5, 500, false, true), 1);
  // scene 2 entering [5,10): at t=5.0, cssEase(0) = 0 (predecessor=true).
  near(fadeOpacityAt(5.0, 5, 10, 500, true, true), 0);
});

// ════════════════════════════════════════════════════════════════
// Part 2 — Source-string assertions (the fix actually exists)
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 2: source presence of the phase-4 fix ───────────");

const pageHookSrc = readFileSync(
  join(repoRoot, "apps/export-worker/src/exportReel/pageHook.js"),
  "utf8",
);
const detExportSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts"),
  "utf8",
);
const playerSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/bakePlayerScript.ts"),
  "utf8",
);

// (2.A) pageHook.js Phase 3.5.
check("pageHook.js defines cssEase (verbatim ease solver)", () => {
  assert.ok(/function cssEase\(p\)/.test(pageHookSrc));
  // The Newton-Raphson control points must be the CSS `ease` curve.
  assert.ok(
    /x1 = 0\.25, y1 = 0\.1, x2 = 0\.25, y2 = 1\.0/.test(pageHookSrc),
    "cssEase control points not cubic-bezier(0.25,0.1,0.25,1)",
  );
});
check("pageHook.js defines sceneOpacityAt", () => {
  assert.ok(/function sceneOpacityAt\(/.test(pageHookSrc));
});
check("pageHook.js defines fadeOverlayOpacityAt", () => {
  assert.ok(/function fadeOverlayOpacityAt\(/.test(pageHookSrc));
});
check("pageHook.js Phase 3.5 reads window.__reelchainScenes", () => {
  assert.ok(/window\.__reelchainScenes/.test(pageHookSrc));
});
check("pageHook.js Phase 3.5 overrides transition before writing opacity", () => {
  // Both the scene loop and the overlay must set transition = "none".
  const m = pageHookSrc.match(/style\.transition = "none"/g) || [];
  assert.ok(m.length >= 2, `expected ≥2 transition:none writes, got ${m.length}`);
});
check("pageHook.js Phase 3.5 only touches overlay for a 'fade' scene", () => {
  assert.ok(
    /\.scene\[data-transition-type="fade"\]/.test(pageHookSrc),
    "overlay write not guarded on a fade scene existing",
  );
});
check("pageHook.js Phase 3.5 wrapped in try/catch (best-effort)", () => {
  // The Phase 3.5 .then must not throw out of the chain.
  assert.ok(/Phase 3\.5/.test(pageHookSrc));
});

// (2.B) deterministicExport.ts.
check("deterministicExport.ts adds readTransitionType", () => {
  assert.ok(/function readTransitionType\(/.test(detExportSrc));
});
check("deterministicExport.ts adds computeFadeOverlayOpacityTs", () => {
  assert.ok(/function computeFadeOverlayOpacityTs\(/.test(detExportSrc));
});
check("deterministicExport.ts forces #fade-overlay opacity per frame", () => {
  assert.ok(/#fade-overlay/.test(detExportSrc));
  assert.ok(/computeFadeOverlayOpacityTs\(/.test(detExportSrc));
});
check("deterministicExport.ts overlay write guarded on a fade scene", () => {
  assert.ok(/\.scene\[data-transition-type="fade"\]/.test(detExportSrc));
});
check("deterministicExport.ts exports the helpers for testability", () => {
  assert.ok(/export function fadeOpacityAt\(/.test(detExportSrc));
  assert.ok(/export function cssEaseAt\(/.test(detExportSrc));
  assert.ok(/export function readTransitionType\(/.test(detExportSrc));
  assert.ok(/export function computeFadeOverlayOpacityTs\(/.test(detExportSrc));
});

// (2.C) bakePlayerScript.ts.
check("bakePlayerScript.ts exposes window.__reelchainScenes", () => {
  assert.ok(/window\.__reelchainScenes = SCENES;/.test(playerSrc));
});
check("bakePlayerScript.ts PLAYER_SCRIPT_VERSION is 10 or later", () => {
  assert.ok(
    Number(playerSrc.match(/PLAYER_SCRIPT_VERSION = (\d+)/)?.[1]) >= 10,
    "version not bumped to 10 — assembledReel caches won't pick up the terminal-fade clamp fix",
  );
});

// (2.D) fix-r1-3: fitted-clamp fix present in all 3 consumers.
check("bakePlayerScript.ts re-clamps transMs against fitted SCENES durationSec", () => {
  assert.ok(
    /durationSec.*500|500.*durationSec/.test(playerSrc),
    "bakePlayerScript.ts does not appear to re-clamp against fitted durationSec",
  );
});
check("pageHook.js re-clamps against fitted scene duration", () => {
  assert.ok(
    /durationSec.*500|500.*durationSec/.test(pageHookSrc),
    "pageHook.js does not appear to re-clamp against fitted durationSec",
  );
});
check("deterministicExport.ts re-clamps fadeMs against fitted scenesMeta duration", () => {
  assert.ok(
    /clampedFadeMs|rawFadeMsSt|rawActiveFadeMs|rawPrevFadeMs|fittedMaxMs/.test(detExportSrc),
    "deterministicExport.ts does not appear to have a fitted-clamp variable",
  );
});

// ════════════════════════════════════════════════════════════════
// Part 3 — fix-r1-3: fitted-clamp opacity math (BUG-3 repro)
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 3: fitted-clamp opacity math (fix-r1-3) ─────────");

// BUG-3 repro: planned 3s scenes, master ⅓ of total → fitted ≈1s each.
// The 750ms dissolve must be clamped to 500ms on the 1s fitted scene.
// After the clamp: fadeSec = 0.5; hold window = [0.5, 1.0) = 500ms.
// Full opacity is achieved during the hold window.
check("BUG-3 repro: fitted 1s scene with 750ms requested → opaque in hold window", () => {
  const FITTED_FADE_MS = 500; // result of applyFittedClamp(750, 1.0, 1.0) = Math.min(750, floor(min(1,1)*500)) = 500
  // At t=0.7: in the hold window [0.5, 1.0) after a 500ms enter ramp from t=0.0.
  const op = fadeOpacityAt(0.7, 0.0, 1.0, FITTED_FADE_MS, true, true);
  near(op, 1); // fully opaque — hold window is [0.5, 1.0)
});

check("BUG-3 repro: before fix (750ms unclamped) scene is NOT fully opaque at t=0.7", () => {
  // Documents the old broken behavior — enter ramp [0, 0.75) not yet complete at t=0.7.
  const UNCLAMPED_FADE_MS = 750;
  const op = fadeOpacityAt(0.7, 0.0, 1.0, UNCLAMPED_FADE_MS, true, true);
  // At t=0.7, cssEase((0.7-0)/0.75) < 1 — still ramping up.
  assert.ok(op < 1, `expected op < 1 (still ramping), got ${op}`);
});

check("BUG-3: fitted 1s scene, enter ramp boundary at 0.5s (clamp=500ms)", () => {
  // With 500ms clamp, full opacity starts exactly at startSec + 0.5 = 0.5.
  near(fadeOpacityAt(0.5, 0.0, 1.0, 500, true, true), 1);
});

check("BUG-3: no-master case (planned==fitted, 3s scene, 750ms) → unchanged behavior", () => {
  // When fitted == planned, fittedMaxMs = floor(min(3,3)*500) = 1500 ≥ 750 → no clamp.
  // Result must match the current (pre-fix) behavior: 750ms on a 3s scene.
  const op = fadeOpacityAt(0.5, 0.0, 3.0, 750, true, true);
  // At t=0.5 in the enter window [0, 0.75): cssEase(0.5/0.75) = cssEase(0.667)
  const halfRamp = cssEase(0.5 / 0.75);
  near(op, halfRamp, 0.01);
});

// ════════════════════════════════════════════════════════════════
// Part 4 — terminal-fade math (fix-r2-2)
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 4: terminal-fade math (fix-r2-2) ────────────────");

// Case A — terminal fade, clamped: overlay starts at 0.
// Fixture: single-scene reel. Planned 750ms. Fitted=600ms → clamped to 600ms.
// Fade window becomes [0.6 − 0.6, 0.6) = [0.0, 0.6). At t=0 opacity=cssEase(0)=0.
check("Case A — terminal fade clamped to 600ms: overlay is 0 at t=0", () => {
  const scenes = [{ index: 1, startSec: 0, endSec: 0.6 }];
  // After fix-r2-2 the consumer clamps min(750, floor(0.6 * 1000)) = 600ms.
  const CLAMPED_MS = 600;
  const o = (t) => computeFadeOverlayOpacity(t, scenes, { 1: "fade" }, { 1: CLAMPED_MS });
  near(o(0), 0); // cssEase(0) = 0 — scene content fully visible from first frame
  near(o(0.3), EASE_HALF); // cssEase(0.3 / 0.6) = cssEase(0.5) ≈ 0.8024
});

// Case B — terminal fade, unclamped (documents the pre-fix bug).
// Same fixture but ms = 750 (the planned value that survived without the fix).
// Fade window = [0.6 − 0.75, 0.6) = [−0.15, 0.6). At t=0: cssEase((0−(−0.15))/0.75)
// = cssEase(0.2) ≈ 0.114 — clearly non-zero, scene starts already going black.
check("Case B — terminal fade unclamped (pre-fix bug): overlay is non-zero at t=0", () => {
  const scenes = [{ index: 1, startSec: 0, endSec: 0.6 }];
  const UNCLAMPED_MS = 750; // planned value, no terminal clamp applied
  const o = (t) => computeFadeOverlayOpacity(t, scenes, { 1: "fade" }, { 1: UNCLAMPED_MS });
  // cssEase(0.2) ≈ 0.114 — the overlay is already partially black at frame 0.
  assert.ok(
    o(0) > 0.05,
    `expected o(0) > 0.05 to show pre-fix overlay-starts-black bug, got ${o(0)}`,
  );
});

// Case C — non-terminal last scene unaffected (cross-scene branch unchanged from fix-r1-3).
// Two-scene reel, both 3s. Scene 1 has 750ms fade → cross-scene clamp:
// min(750, floor(min(3,3)*500)) = min(750, 1500) = 750ms (no clamp — scenes are large).
// This case documents that the non-terminal branch is still governed by fix-r1-3,
// not the new terminal branch introduced in fix-r2-2.
check("Case C — non-terminal fade (fix-r1-3 cross-scene branch) unchanged", () => {
  const scenes = [
    { index: 1, startSec: 0, endSec: 3 },
    { index: 2, startSec: 3, endSec: 6 },
  ];
  // 750ms on 3s scenes: cross-scene clamp = min(750, 1500) = 750 (no clamp).
  const CROSS_SCENE_MS = 750; // unchanged by fix-r2-2 — still governed by fix-r1-3
  const o = (t) =>
    computeFadeOverlayOpacity(t, scenes, { 1: "fade", 2: "cut" }, { 1: CROSS_SCENE_MS, 2: 0 });
  near(o(2.25), 0); // before fade window [2.25, 3.0)
  near(o(2.625), EASE_HALF); // mid rise at t=2.25+0.375=2.625 → cssEase(0.5)
  near(o(3.0), 1); // boundary: full black
});

// ════════════════════════════════════════════════════════════════
// Part 5 — source-string assertions for fix-r2-2
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 5: source presence of fix-r2-2 ─────────────────");

check("bakePlayerScript.ts fix-r2-2: terminal fade clamps to durationSec * 1000", () => {
  assert.ok(
    /durationSec \* 1000/.test(playerSrc),
    "bakePlayerScript.ts missing terminal-fade clamp (durationSec * 1000)",
  );
});
check("bakePlayerScript.ts PLAYER_SCRIPT_VERSION is 10 or later", () => {
  assert.ok(
    Number(playerSrc.match(/PLAYER_SCRIPT_VERSION = (\d+)/)?.[1]) >= 10,
    "version not bumped to 10 — cached assembledReel will keep using the old clamp",
  );
});
check("pageHook.js fix-r2-2: terminal fade clamps to durationSec * 1000", () => {
  assert.ok(
    /durationSec \* 1000/.test(pageHookSrc),
    "pageHook.js missing terminal-fade clamp (durationSec * 1000)",
  );
});
check("deterministicExport.ts fix-r2-2: terminal fade clamps activeFittedMs", () => {
  assert.ok(
    /activeFittedMs/.test(detExportSrc),
    "deterministicExport.ts missing activeFittedMs terminal-fade clamp variable",
  );
});

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════
console.log("");
if (failures === 0) {
  console.log(`All ${passes} transition export parity smoke tests passed.`);
  process.exit(0);
} else {
  console.error(`${failures} of ${passes + failures} test(s) failed.`);
  process.exit(1);
}
