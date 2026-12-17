// v0.13.2 — Fit a planned scene array to a real master video duration.
//
// Why this exists
// ───────────────
// The user plans scenes with timing in Step 5 (script). They then
// shoot the video and upload it in Step 7 (assets) — the recorded
// length almost never matches the planned total.
//
// Earlier (v0.13) shipped naive proportional scaling: scaledDur =
// planned * (master / plannedTotal). That broke for short trailing
// scenes — when scaling pushed them below the perceptual minimum,
// they ended up with durationSec ≈ 0 and never played, dropping
// the END CTA and document overlay scenes from the rendered reel.
//
// This module replaces the math with a fitter that:
//
//   1. Preserves a minimum perceptual duration per scene (default 0.5s).
//   2. If proportional scaling would push any scene below the minimum,
//      redistributes the deficit from the longer scenes.
//   3. If the master is genuinely too short to hold all scenes at the
//      minimum, drops scenes from the END (not the middle — preserves
//      the script's setup → payoff structure as long as possible).
//      Drops are returned in the result so callers can warn the user.
//   4. Pins the final scene's endSec exactly to master duration.
//
// The function is pure and runs in both single-shot and chunked
// prompt builders. Returns the input unchanged when no master is
// uploaded or planned timing already matches within 250ms.

const MIN_SCENE_DURATION_SEC = 0.5;
const TOLERANCE_SEC = 0.25;

/**
 * @typedef {{durationSec: number}} PlannedScene
 *
 * @param {PlannedScene[]} planned - input scenes (only durationSec is read)
 * @param {number | null} masterDurationSec - if null, returns input unchanged
 * @returns {{scenes: PlannedScene[], droppedCount: number, scale: number}}
 */
export function fitScenesToDuration(planned, masterDurationSec) {
  if (!Array.isArray(planned) || planned.length === 0) {
    return { scenes: [], droppedCount: 0, scale: 1 };
  }
  if (masterDurationSec === null || masterDurationSec === undefined) {
    return { scenes: planned, droppedCount: 0, scale: 1 };
  }
  if (!Number.isFinite(masterDurationSec) || masterDurationSec <= 0) {
    return { scenes: planned, droppedCount: 0, scale: 1 };
  }

  const plannedTotal = planned.reduce(
    (acc, s) => acc + Math.max(0, Number(s.durationSec) || 0),
    0,
  );

  // Within tolerance — no work needed.
  if (
    plannedTotal > 0 &&
    Math.abs(masterDurationSec - plannedTotal) < TOLERANCE_SEC
  ) {
    return { scenes: planned, droppedCount: 0, scale: 1 };
  }

  // Empty / zero plan — give every scene equal share of the master.
  if (plannedTotal <= 0) {
    const each = masterDurationSec / planned.length;
    return {
      scenes: planned.map((s) => ({ ...s, durationSec: each })),
      droppedCount: 0,
      scale: 0,
    };
  }

  // ── Step 1: try a straight proportional scale.
  const scale = masterDurationSec / plannedTotal;
  const scaled = planned.map((s) => {
    const raw = Math.max(0, Number(s.durationSec) || 0) * scale;
    return { ...s, durationSec: raw };
  });

  // ── Step 2: if every scaled scene meets the minimum, we're done.
  const allMeetMin = scaled.every(
    (s) => s.durationSec >= MIN_SCENE_DURATION_SEC - 1e-6,
  );
  if (allMeetMin) {
    return { scenes: scaled, droppedCount: 0, scale };
  }

  // ── Step 3: minimum-aware fit. Worst case: master can't hold even
  //   N scenes at the minimum each — drop trailing scenes until it can.
  let usable = planned.slice();
  while (
    usable.length > 0 &&
    usable.length * MIN_SCENE_DURATION_SEC > masterDurationSec
  ) {
    usable.pop();
  }
  if (usable.length === 0) {
    // Master is shorter than 0.5s — degenerate; just give the first
    // scene the full duration so something renders.
    return {
      scenes: planned.slice(0, 1).map((s) => ({
        ...s,
        durationSec: masterDurationSec,
      })),
      droppedCount: planned.length - 1,
      scale: 0,
    };
  }
  const droppedCount = planned.length - usable.length;

  // Reserve the minimum for each kept scene; distribute the SLACK
  // (master - minimum*N) proportionally to planned durations.
  const reservedTotal = usable.length * MIN_SCENE_DURATION_SEC;
  const slack = Math.max(0, masterDurationSec - reservedTotal);
  const usablePlannedTotal = usable.reduce(
    (acc, s) => acc + Math.max(0, Number(s.durationSec) || 0),
    0,
  );

  let cursor = 0;
  const fitted = usable.map((s, i) => {
    const plannedDur = Math.max(0, Number(s.durationSec) || 0);
    const slackShare =
      usablePlannedTotal > 0 ? slack * (plannedDur / usablePlannedTotal) : 0;
    let dur = MIN_SCENE_DURATION_SEC + slackShare;
    cursor += dur;
    // Pin the last scene to absorb any rounding residue.
    if (i === usable.length - 1) {
      const residue = masterDurationSec - cursor;
      if (Math.abs(residue) < MIN_SCENE_DURATION_SEC) {
        dur += residue;
      }
    }
    return { ...s, durationSec: dur };
  });

  return {
    scenes: fitted,
    droppedCount,
    scale: usablePlannedTotal > 0 ? masterDurationSec / usablePlannedTotal : 0,
  };
}
