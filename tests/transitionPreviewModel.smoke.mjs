// tests/transitionPreviewModel.smoke.mjs
//
// v0.38-phase-3 — Transition preview model unit tests.
//
// Tests the pure logic of computeTransitionAttrs and the store
// round-trip for setSceneTransition. No DOM, no browser, no build step.
//
// computeTransitionAttrs is re-implemented here rather than imported
// from the compiled package, following the pattern of
// captionScaleMigration.smoke.mjs (re-implement the math, lock it
// independently). Any future change to the clamping formula must be
// reflected here in lockstep.
//
// Run: node tests/transitionPreviewModel.smoke.mjs

import assert from "node:assert/strict";

// ── Re-implementation of computeTransitionAttrs ────────────────────
//
// Keep in sync with packages/shared/src/render/compositionRenderer.ts.
// Formula: maxMs = floor(min(scene.durationSec, nextScene.durationSec)
//                        * 1000 / 2)
//          effectiveMs = min(outTransition.durationMs, maxMs)

function computeTransitionAttrs(scene, nextScene) {
  const ot = scene.outTransition;
  if (!ot || ot.type === "cut" || !nextScene) {
    return { transType: "cut", transMs: 0 };
  }
  const maxMs = Math.floor(
    Math.min(scene.durationSec, nextScene.durationSec) * 1000 / 2,
  );
  const transMs = Math.min(ot.durationMs, maxMs);
  return { transType: ot.type, transMs: transMs > 0 ? transMs : 0 };
}

// ── Re-implementation of setSceneTransition reducer ───────────────
//
// Tests the pure reducer logic without wiring Zustand / React.

function applySetSceneTransition(scenes, sceneId, transition) {
  return scenes.map((sc) =>
    sc.id === sceneId
      ? { ...sc, outTransition: transition ?? undefined }
      : sc,
  );
}

// ── Assertions ─────────────────────────────────────────────────────

let pass = 0;
let fail = 0;

function check(name, cond) {
  if (cond) {
    console.log("PASS:", name);
    pass++;
  } else {
    console.error("FAIL:", name);
    fail++;
  }
}

// Case 1 — Cut (null transition)
{
  const scene = { id: "s1", durationSec: 5, outTransition: null };
  const next  = { id: "s2", durationSec: 4 };
  const result = computeTransitionAttrs(scene, next);
  check("case1: transType is cut",  result.transType === "cut");
  check("case1: transMs is 0",      result.transMs === 0);
}

// Case 2 — Dissolve, no clamp fires
{
  const scene = { id: "s1", durationSec: 5, outTransition: { type: "dissolve", durationMs: 500 } };
  const next  = { id: "s2", durationSec: 4 };
  // maxMs = floor(min(5,4)*1000/2) = floor(2000) = 2000
  const result = computeTransitionAttrs(scene, next);
  check("case2: transType is dissolve", result.transType === "dissolve");
  check("case2: transMs is 500 (no clamp)", result.transMs === 500);
}

// Case 3 — Dissolve, clamp fires
{
  const scene = { id: "s1", durationSec: 0.4, outTransition: { type: "dissolve", durationMs: 750 } };
  const next  = { id: "s2", durationSec: 0.6 };
  // maxMs = floor(min(0.4,0.6)*1000/2) = floor(200) = 200
  const result = computeTransitionAttrs(scene, next);
  check("case3: transType is dissolve", result.transType === "dissolve");
  check("case3: transMs is 200 (clamped from 750)", result.transMs === 200);
}

// Case 4 — Last scene (nextScene undefined)
{
  const scene = { id: "s3", durationSec: 3, outTransition: { type: "dissolve", durationMs: 500 } };
  const result = computeTransitionAttrs(scene, undefined);
  check("case4: transType is cut (last scene)", result.transType === "cut");
  check("case4: transMs is 0 (last scene)",     result.transMs === 0);
}

// Case 5 — Fade type
{
  const scene = { id: "s1", durationSec: 3, outTransition: { type: "fade", durationMs: 250 } };
  const next  = { id: "s2", durationSec: 3 };
  // maxMs = floor(min(3,3)*1000/2) = 1500
  const result = computeTransitionAttrs(scene, next);
  check("case5: transType is fade", result.transType === "fade");
  check("case5: transMs is 250",    result.transMs === 250);
}

// Case 6 — Duration picker → store round-trip (pure reducer)
{
  const initialScenes = [
    { id: "s1", durationSec: 2 },
    { id: "s2", durationSec: 2 },
  ];
  const afterSet = applySetSceneTransition(
    initialScenes,
    "s1",
    { type: "dissolve", durationMs: 500 },
  );
  check(
    "case6: scene[0].outTransition.type is dissolve",
    afterSet[0].outTransition?.type === "dissolve",
  );
  check(
    "case6: scene[0].outTransition.durationMs is 500",
    afterSet[0].outTransition?.durationMs === 500,
  );
  check(
    "case6: scene[1] is unchanged",
    afterSet[1].outTransition === undefined,
  );
  // Clearing via null
  const afterClear = applySetSceneTransition(afterSet, "s1", null);
  check(
    "case6: after clear, scene[0].outTransition is undefined",
    afterClear[0].outTransition === undefined,
  );
}

// Case 7 — Exact clamp boundary (equal durations)
{
  const scene = { id: "s1", durationSec: 1, outTransition: { type: "dissolve", durationMs: 500 } };
  const next  = { id: "s2", durationSec: 1 };
  // maxMs = floor(min(1,1)*1000/2) = floor(500) = 500
  const result = computeTransitionAttrs(scene, next);
  check("case7: transMs is 500 (at clamp boundary, not over)", result.transMs === 500);
}

// Case 8 — Undefined outTransition (not null, but absent)
{
  const scene = { id: "s1", durationSec: 3 };
  const next  = { id: "s2", durationSec: 3 };
  const result = computeTransitionAttrs(scene, next);
  check("case8: undefined outTransition → cut", result.transType === "cut");
  check("case8: undefined outTransition → transMs 0", result.transMs === 0);
}

// ── fix-r1-3: consumer-side fitted-clamp helper (Case 9) ──────────
//
// computeTransitionAttrs itself is unchanged (it uses planned durations
// for the initial HTML emission). The re-clamp is applied by each of
// the three ramp consumers: bakePlayerScript.ts, pageHook.js, and
// deterministicExport.ts. This helper encodes that shared formula.
function applyFittedClamp(transMs, fittedSceneDurSec, nextFittedSceneDurSec) {
  if (transMs <= 0 || nextFittedSceneDurSec == null) return transMs;
  const fittedMaxMs = Math.floor(Math.min(fittedSceneDurSec, nextFittedSceneDurSec) * 500);
  return Math.min(transMs, fittedMaxMs);
}

// Case 9 — fitted clamp
{
  check(
    "case9: 750ms on 1s fitted scene → clamped to 500ms",
    applyFittedClamp(750, 1.0, 1.0) === 500,
  );
  check(
    "case9b: 250ms on 1s fitted scene → no clamp fires",
    applyFittedClamp(250, 1.0, 1.0) === 250,
  );
  check(
    "case9c: no-master / planned==fitted → same result as today (750ms on 3s stays 750ms)",
    applyFittedClamp(750, 3.0, 3.0) === 750, // fittedMaxMs=1500, no clamp
  );
  check(
    "case9d: last scene (null next) → transMs unchanged",
    applyFittedClamp(750, 1.0, null) === 750,
  );
  check(
    "case9e: transMs=0 → 0 unchanged",
    applyFittedClamp(0, 1.0, 1.0) === 0,
  );
}

// ── Summary ────────────────────────────────────────────────────────

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
