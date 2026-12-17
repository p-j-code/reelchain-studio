// tests/previewMasterTiming.smoke.mjs
//
// v0.38-phase-1 (req #32) — Master-video preview timing.
//
// Root cause (see internal investigation notes
// report.md): the preview's jump-to-scene seek, the baked player
// script's SCENES boundaries, and the export's scenesMeta computed
// cumulative scene starts from the RAW planned `durationSec`, while the
// master <video>'s currentTime (and the caption track) live on the REAL
// master-footage timeline produced by `fitScenesToDuration`. When the
// recorded master length differs from the planned scene total the two
// timelines diverge by a multiplicative scale, so seeking to a scene
// landed the master on the wrong segment — the error grows with scene
// index ("a little off" near scale 1, "wrong segment" as it diverges).
//
// The fix routes every scene-boundary computation through the pure
// `computeFittedSceneTimeline` / `computeSeekSecForScene` /
// `masterSeekSecForReelTime` helpers (packages/shared/src/utils/
// sceneTimeline.js). This test pins their behaviour. Pure logic, no DOM,
// no browser — runnable under plain `node`.

import assert from "node:assert/strict";
import {
  computeFittedSceneTimeline,
  computeSeekSecForScene,
  masterSeekSecForReelTime,
  normalizeMasterDurationSec,
} from "../packages/shared/src/utils/sceneTimeline.js";

let pass = 0;
function ok(name, cond) {
  assert.ok(cond, name);
  console.log(`PASS: ${name}`);
  pass++;
}
const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;
const scenesOf = (...durs) => durs.map((d) => ({ durationSec: d }));

// ── Case 1 — basic cumulative (no master ⇒ raw planned timeline) ──────
{
  const scenes = scenesOf(3.0, 5.0, 4.0);
  const { startSecs, totalSec } = computeFittedSceneTimeline(scenes, null);
  ok("C1: scene starts = [0,3,8]",
    near(startSecs[0], 0) && near(startSecs[1], 3) && near(startSecs[2], 8));
  ok("C1: total = 12", near(totalSec, 12));
  ok("C1: computeSeekSecForScene(scene 3 / idx 2) = 8.0",
    near(computeSeekSecForScene(scenes, 2, null), 8.0));
  ok("C1: computeSeekSecForScene(scene 1 / idx 0) = 0",
    near(computeSeekSecForScene(scenes, 0, null), 0));
}

// ── Case 3 — multi-scene cumulative with fractional durations ─────────
// No master ⇒ raw cumulative; verify float-precision behaviour of the
// accumulator at each boundary is within 1ms of the exact sum.
{
  const scenes = scenesOf(4.9333, 5.0667, 3.9333);
  const { startSecs, totalSec } = computeFittedSceneTimeline(scenes, null);
  ok("C3: start[0] ≈ 0", near(startSecs[0], 0, 1e-9));
  ok("C3: start[1] ≈ 4.9333", near(startSecs[1], 4.9333, 1e-3));
  ok("C3: start[2] ≈ 10.0000", near(startSecs[2], 10.0, 1e-3));
  ok("C3: total ≈ 13.9333", near(totalSec, 13.9333, 1e-3));
}

// ── Case (fit-scale) — the actual root-cause fix ──────────────────────
// Planned scenes sum to 15s; recorded master is 12s. The seek must land
// on where the scene begins in the FOOTAGE (scaled), not its planned
// position. scale = 12/15 = 0.8 ⇒ starts [0,4,8], and the whole reel
// timeline is anchored to the master length (total = 12, last scene
// pinned).
{
  const scenes = scenesOf(5.0, 5.0, 5.0);
  const { startSecs, durationSecs, totalSec } = computeFittedSceneTimeline(
    scenes,
    12,
  );
  ok("FIT: starts scaled to [0,4,8] (raw would be [0,5,10])",
    near(startSecs[0], 0) && near(startSecs[1], 4) && near(startSecs[2], 8));
  ok("FIT: durations scaled to ~4s each", durationSecs.every((d) => near(d, 4)));
  ok("FIT: total pinned to master duration 12", near(totalSec, 12));
  ok("FIT: seek to scene 3 (idx 2) = 8.0, not the raw 10.0",
    near(computeSeekSecForScene(scenes, 2, 12), 8.0));
}

// ── Case — within-tolerance: no scaling, last scene pinned to master ──
// fitScenesToDuration treats |master − planned| < 250ms as a no-op for
// the SCALE, so the cumulative starts stay raw ([0,5,10]). But — exactly
// like buildLocalCaptionTrack — the reel end is pinned to the real
// master duration, so TOTAL becomes the master length and the final
// scene absorbs the small residue. This keeps the player TOTAL, the
// export frame count, and the caption track all anchored to the footage.
{
  const scenes = scenesOf(5.0, 5.0, 5.0); // planned total 15
  const { startSecs, durationSecs, totalSec } = computeFittedSceneTimeline(
    scenes,
    15.1,
  );
  ok("TOL: within 250ms ⇒ scaling is a no-op, starts stay raw [0,5,10]",
    near(startSecs[1], 5) && near(startSecs[2], 10));
  ok("TOL: total pinned to master 15.1 (last scene absorbs residue)",
    near(totalSec, 15.1) && near(durationSecs[2], 5.1));
}

// ── Case — masterSeekSecForReelTime mapping ───────────────────────────
{
  ok("MAP: planned 10s @ plannedTotal 15, master 12 ⇒ 8.0",
    near(masterSeekSecForReelTime(10, 15, 12), 8.0));
  ok("MAP: within tolerance ⇒ unchanged",
    near(masterSeekSecForReelTime(10, 15, 15.1), 10));
  ok("MAP: no master ⇒ unchanged",
    near(masterSeekSecForReelTime(10, 15, null), 10));
  ok("MAP: t=0 maps to 0", near(masterSeekSecForReelTime(0, 15, 12), 0));
}

// ── Case — arrays stay 1:1 with input even on degenerate drops ────────
// The renderer emits one .scene-N per input scene and the player SCENES
// must match; verify length is preserved when the master is too short
// to hold every scene at the per-scene minimum (fitScenesToDuration
// drops trailing scenes internally, but our timeline must not).
{
  const scenes = scenesOf(5, 5, 5, 5, 5, 5); // 6 scenes
  const { startSecs, durationSecs } = computeFittedSceneTimeline(scenes, 1.0);
  ok("DROP: startSecs length matches input (6)", startSecs.length === 6);
  ok("DROP: durationSecs length matches input (6)", durationSecs.length === 6);
  ok("DROP: all starts are finite & non-decreasing",
    startSecs.every((s, i) => Number.isFinite(s) && (i === 0 || s >= startSecs[i - 1])));
}

// ── Case — input guards / normalization ───────────────────────────────
{
  ok("GUARD: empty scenes ⇒ empty timeline, total 0",
    (() => { const r = computeFittedSceneTimeline([], 12); return r.startSecs.length === 0 && r.totalSec === 0; })());
  ok("GUARD: computeSeekSecForScene on empty ⇒ 0",
    near(computeSeekSecForScene([], 3, 12), 0));
  ok("GUARD: index past end clamps to last start",
    near(computeSeekSecForScene(scenesOf(3, 5, 4), 99, null), 8));
  ok("GUARD: normalizeMasterDurationSec rejects 0/neg/NaN/undefined",
    normalizeMasterDurationSec(0) === null &&
    normalizeMasterDurationSec(-5) === null &&
    normalizeMasterDurationSec(NaN) === null &&
    normalizeMasterDurationSec(undefined) === null &&
    normalizeMasterDurationSec(12) === 12);
}

console.log(`\nAll ${pass} preview-master-timing smoke tests passed.`);
