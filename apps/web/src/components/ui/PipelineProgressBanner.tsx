// v0.18 — Phase-5 pipeline progress banner.
//
// Live progress for an in-flight (or just-finished) auto-derivation.
// Reads piece.assemblerState.{stage, progress} and renders:
//
//   ┌────────────────────────────────────────────────────┐
//   │ ⚡ Step 2 of 3 · Tuning asset prompts… · 4s elapsed  │
//   │ ████████████░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │  (animated bar)
//   └────────────────────────────────────────────────────┘
//
// State machine:
//   - stage in {planning_composition, planning_assets, enhancing_captions,
//     rendering}: ribbon visible, blue border, elapsed timer ticking.
//   - stage === "ready":            ribbon shows "Done" briefly, then
//                                   self-hides after AUTO_HIDE_MS.
//   - stage === "error":            ribbon stays visible with a red ring
//                                   and the failure label until the
//                                   user dismisses it (× button).
//
// Two timers, both managed locally:
//   1. A 1s setInterval that bumps a `tick` state so the elapsed
//      counter re-renders. Cleaned up on unmount.
//   2. A setTimeout that fires AUTO_HIDE_MS after stage flips to
//      "ready", flipping a local `hidden` flag. Cleared on stage
//      change so a second run resets the hide.
//
// The orchestrator never has to clear progress itself — this
// component is purely presentational and re-runs from store state.

import { memo, useEffect, useState } from "react";
import type { ContentPiece } from "@reelchain/shared";

interface Props {
  piece: ContentPiece;
}

/**
 * v0.18 — How long the banner lingers on "Done" before auto-hiding.
 * 5 seconds matches the spec's documented default. Long enough that
 * the user can read it; short enough not to feel sticky.
 */
const AUTO_HIDE_MS = 5000;

// v0.31.0f-a — `memo` wrap. Same once-per-second internal tick as
// AssembleStatusRibbon; same reasoning. Pre-0f-a, parent ticks
// caused the banner to re-run its visibility / auto-hide logic
// even when assemblerState hadn't changed. With memo the banner
// re-renders only on its own tick, on `piece` reference change,
// or when assemblerState actually moves to a new stage.
export const PipelineProgressBanner = memo(function PipelineProgressBanner({
  piece,
}: Props) {
  const state = piece.assemblerState;
  const stage = state?.stage ?? "idle";
  const progress = state?.progress;

  // Live elapsed counter — kept cheap with one setInterval.
  // Increments a tick value to force re-render once per second.
  const [tick, setTick] = useState(0);

  // Auto-hide flag for the "Done" terminal state. Reset to false on
  // every stage change so a second derivation reuses this banner.
  const [hidden, setHidden] = useState(false);

  // Manual dismiss flag for the error terminal state. Cleared on the
  // next run (when stage flips back to a working state).
  const [errorDismissed, setErrorDismissed] = useState(false);

  // Reset hide/dismiss whenever we enter a non-terminal stage.
  useEffect(() => {
    if (
      stage === "planning_composition" ||
      stage === "planning_assets" ||
      stage === "enhancing_captions" ||
      stage === "rendering"
    ) {
      setHidden(false);
      setErrorDismissed(false);
    }
  }, [stage]);

  // 1s tick — only runs when the banner is "active" (not idle / not
  // hidden / not dismissed). Avoids burning CPU on idle pieces.
  useEffect(() => {
    if (stage === "idle") return;
    if (hidden) return;
    if (stage === "error" && errorDismissed) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [stage, hidden, errorDismissed]);

  // Auto-hide timer for the terminal "ready" state.
  useEffect(() => {
    if (stage !== "ready") return;
    if (!progress) return;
    const id = window.setTimeout(() => setHidden(true), AUTO_HIDE_MS);
    return () => window.clearTimeout(id);
  }, [stage, progress]);

  // Visibility gates ─────────────────────────────────────────────
  if (stage === "idle") return null;
  if (!progress) return null;
  if (stage === "ready" && hidden) return null;
  if (stage === "error" && errorDismissed) return null;

  const isError = stage === "error";
  const isDone = stage === "ready";
  const elapsedSec = Math.max(
    0,
    Math.floor((Date.now() - progress.stepStartedAt) / 1000),
  );
  // tick is only here to force a re-render; reference it so the
  // linter doesn't strip it on tree-shake builds.
  void tick;

  // Progress bar fill: completed steps / total. While running step N,
  // we show (N - 1) / total complete plus a half-step "running" tint
  // for step N. Done state shows full bar.
  const completedSteps = isDone
    ? progress.totalSteps
    : Math.max(0, progress.step - 1);
  const fillPct = isDone
    ? 100
    : Math.min(
        100,
        ((completedSteps + 0.5) / progress.totalSteps) * 100,
      );

  // Color tone:
  //   error → red border + bg
  //   done  → green border + bg
  //   running → gold border + bg (matches existing brand affordances)
  const tone = isError
    ? "border-red-600 bg-red-50"
    : isDone
      ? "border-green-700 bg-green-50"
      : "border-gold-deep bg-gold-glow/40";
  const barTone = isError
    ? "bg-red-600"
    : isDone
      ? "bg-green-700"
      : "bg-gold-deep";

  const headLabel = isDone
    ? `✓ Step ${progress.totalSteps} of ${progress.totalSteps} · Done`
    : isError
      ? `⚠ Step ${progress.step} of ${progress.totalSteps} · ${progress.label} · click to retry`
      : `⚡ Step ${progress.step} of ${progress.totalSteps} · ${progress.label} · ${elapsedSec}s elapsed`;

  return (
    <div
      className={`border-2 ${tone} p-3 mb-3 transition-colors`}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="font-mono text-xs text-ink/85 truncate">
          {headLabel}
        </div>
        {isError ? (
          <button
            type="button"
            onClick={() => setErrorDismissed(true)}
            className="font-mono text-[11px] uppercase tracking-widest text-ink/60 hover:text-ink shrink-0"
            aria-label="Dismiss"
            title="Dismiss"
          >
            ×
          </button>
        ) : null}
      </div>
      <div
        className="mt-2 h-1.5 w-full bg-ink/10 overflow-hidden border border-ink/15"
        aria-hidden="true"
      >
        <div
          className={`h-full ${barTone} transition-[width] duration-500 ease-out`}
          style={{ width: `${fillPct}%` }}
        />
      </div>
    </div>
  );
});
