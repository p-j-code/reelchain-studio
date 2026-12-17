// v0.38-phase-1 (req #32) — Single source of truth for scene-boundary
// timing on the REAL master-footage timeline.
//
// Why this exists
// ───────────────
// Scenes are PLANNED in Step 5 (script) with `durationSec` summing to a
// planned total. The user then shoots + uploads a master video in
// Step 7 (assets) whose recorded length almost never matches the plan.
// `fitScenesToDuration` (v0.13.2) reconciles the two: it scales the
// planned scene durations onto the master's real duration and pins the
// final scene's end exactly to it.
//
// The caption track already consumes the FITTED durations
// (renderPiece.ts `buildLocalCaptionTrack` → `fitScenesToDuration`), so
// captions line up with the actual spoken words in the recording. But
// the preview's jump-to-scene seek (`buildSceneNavigatorEntries`), the
// baked player script's `SCENES` boundaries (`bakePlayerScript.ts`
// `buildCanonicalScript`), and the export's `scenesMeta` were still
// computing cumulative starts from the RAW planned `durationSec`.
//
// The master `<video>`'s `currentTime` IS the real footage timeline,
// and the canonical player script treats `currentTime` AS reel-time.
// When recorded ≠ planned, the raw cumulative starts no longer point at
// where each scene's content actually sits in the footage, so:
//   - jumping to a scene seeks the footage to its PLANNED position
//     instead of where that scene begins in the recording, and
//   - the overlay/caption/audio (fitted) drift away from the master
//     pixels (raw).
// The error is MULTIPLICATIVE in scene index (a scale, not a constant
// offset): negligible when recorded ≈ planned ("a little off"), large
// when they diverge ("wrong segment"). See
// `internal investigation notes
//
// This module turns `Scene[]` + the master's real duration into ONE
// cumulative timeline that every consumer shares. Pure, no DOM, no
// React — importable by the web app, the shared renderer, and smoke
// tests under plain `node` (sibling to the .js `fitScenesToDuration`).

import { fitScenesToDuration } from "./fitScenesToDuration.js";

/**
 * Normalize a master-duration input to a usable positive number or null.
 * `null` ⇒ no master uploaded yet ⇒ fit is a no-op and the raw planned
 * durations are used verbatim (byte-identical to legacy behaviour).
 *
 * @param {number|null|undefined} masterDurationSec
 * @returns {number|null}
 */
export function normalizeMasterDurationSec(masterDurationSec) {
  return typeof masterDurationSec === "number" &&
    Number.isFinite(masterDurationSec) &&
    masterDurationSec > 0
    ? masterDurationSec
    : null;
}

/**
 * Compute the cumulative scene timeline anchored to the real master
 * duration. The returned arrays are ALWAYS 1:1 with the input scenes
 * (the renderer emits one `.scene-N` section per input scene, and the
 * player script's `SCENES` array must match), even when
 * `fitScenesToDuration` drops trailing scenes — dropped scenes collapse
 * to zero duration at the reel's end.
 *
 * @param {ReadonlyArray<{durationSec:number}>} scenes
 * @param {number|null|undefined} masterDurationSec  fileMeta.durationMs / 1000
 * @returns {{startSecs:number[], durationSecs:number[], totalSec:number}}
 */
export function computeFittedSceneTimeline(scenes, masterDurationSec) {
  const list = Array.isArray(scenes) ? scenes : [];
  const md = normalizeMasterDurationSec(masterDurationSec);
  const fitted = fitScenesToDuration(list, md).scenes;
  // `fitScenesToDuration` only ever returns FEWER scenes than the input
  // when the master is too short to hold them all at the per-scene
  // minimum (a degenerate case). In every non-degenerate case the
  // lengths match and we can pin the last scene's end exactly to the
  // master duration — mirroring `buildLocalCaptionTrack` so captions and
  // the player timeline agree to the millisecond.
  const allKept = fitted.length === list.length;
  const startSecs = [];
  const durationSecs = [];
  let cursor = 0;
  for (let i = 0; i < list.length; i++) {
    const fdur = i < fitted.length ? Number(fitted[i].durationSec) || 0 : 0;
    const startSec = cursor;
    const endSec =
      allKept && i === list.length - 1 && md !== null ? md : startSec + fdur;
    startSecs.push(startSec);
    durationSecs.push(Math.max(0, endSec - startSec));
    cursor = endSec;
  }
  return { startSecs, durationSecs, totalSec: cursor };
}

/**
 * Seek target (seconds, on the master-footage timeline) for the START
 * of a scene. `sceneIndex` is 0-based. This is the pure mapping the
 * preview's jump-to-scene navigator uses so the master <video> lands on
 * the scene's actual in-point in the recording rather than its planned
 * position.
 *
 * @param {ReadonlyArray<{durationSec:number}>} scenes
 * @param {number} sceneIndex  0-based
 * @param {number|null|undefined} masterDurationSec
 * @returns {number}
 */
export function computeSeekSecForScene(scenes, sceneIndex, masterDurationSec) {
  const { startSecs } = computeFittedSceneTimeline(scenes, masterDurationSec);
  if (startSecs.length === 0) return 0;
  if (sceneIndex <= 0) return startSecs[0];
  if (sceneIndex >= startSecs.length) return startSecs[startSecs.length - 1];
  return startSecs[sceneIndex];
}

/**
 * Map an arbitrary reel-time on the PLANNED timeline to the equivalent
 * time on the master-footage timeline. Used where a planned-time value
 * (e.g. a resume position captured from the old raw player) needs to be
 * re-expressed against the fitted master timeline. Linear within the
 * single global scale `fit` applied across the reel.
 *
 * Returns `plannedSec` unchanged when there is no usable master duration
 * or the planned total is non-positive (fit is a no-op in those cases).
 *
 * @param {number} plannedSec
 * @param {number} plannedTotalSec  sum of raw planned durations
 * @param {number|null|undefined} masterDurationSec
 * @returns {number}
 */
export function masterSeekSecForReelTime(
  plannedSec,
  plannedTotalSec,
  masterDurationSec,
) {
  const md = normalizeMasterDurationSec(masterDurationSec);
  if (md === null || !(plannedTotalSec > 0)) return plannedSec;
  // Within `fitScenesToDuration`'s 250ms tolerance the fit is a no-op,
  // so keep the planned value to stay byte-identical with that path.
  if (Math.abs(md - plannedTotalSec) < 0.25) return plannedSec;
  return plannedSec * (md / plannedTotalSec);
}
