// v0.19 — AssembleStep status ribbon (Phase 7 §6).
//
// Top-of-page one-line summary that tells the user where their piece
// stands in the pipeline. Always present at the very top of
// AssembleStep, above the existing PipelineProgressBanner +
// MasterChangeBanner.
//
// State machine (mutually exclusive, top-to-bottom priority):
//   1. assemblerState.progress.step ≥ 1 AND step < totalSteps:
//      defer to PipelineProgressBanner (return null).
//   2. piece.storyboard.scenes.length === 0:
//      "No scenes yet — start in Storyboard"
//   3. assemblerState.lastError:
//      "⚠ Last AI run failed at {stage} — retry below"
//   4. !piece.assembledReel:
//      "⚡ Rendering preview…"
//   5. otherwise (steady state):
//      "✓ Reel ready · {N} scenes · {duration}s · regenerated {timeAgo}"
//
// Pure visual; no actions. The ribbon lets the user glance at the top
// of the page and immediately know "where am I in this pipeline" —
// the affordance the user reported was missing.

import { memo, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { ContentPiece } from "@reelchain/shared";
import { relativeTime } from "../../lib/relativeTime.ts";

interface Props {
  piece: ContentPiece;
}

// v0.31.0f-a — `memo` wrap. Internal `useState` tick (~once per
// second) drives the "regenerated 5s ago" relative-time label;
// that's the only state that legitimately needs to re-render this
// component. Pre-0f-a, every AssembleStep parent render also
// re-rendered the ribbon and reset the relativeTime() call. With
// memo, the ribbon only re-renders on its own tick or when `piece`
// reference actually changes.
export const AssembleStatusRibbon = memo(function AssembleStatusRibbon({
  piece,
}: Props) {
  // Live timer — once-per-second tick so "regenerated 5s ago" stays
  // honest while the user is looking at the page. Cheap; only runs
  // when the ribbon is mounted.
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  const state = piece.assemblerState;
  const stage = state?.stage ?? "idle";
  const progress = state?.progress;

  // (1) Defer to PipelineProgressBanner when an active run is in
  // flight. The progress banner already owns this real estate during
  // a stage; the ribbon should not double up. We only defer while a
  // step is actively running — once the orchestrator flips to
  // "ready"/"error", we take back over.
  const inFlight =
    stage === "planning_composition" ||
    stage === "planning_assets" ||
    stage === "enhancing_captions" ||
    stage === "rendering";
  if (
    inFlight &&
    progress &&
    progress.step >= 1 &&
    progress.step < progress.totalSteps + 1
  ) {
    return null;
  }

  // (2) Genuinely empty piece — no scenes yet. Direct the user to
  // Storyboard. The Preview Card's State A also shows this; the
  // ribbon is the at-a-glance version.
  if (piece.storyboard.scenes.length === 0) {
    return (
      <div
        className="border-2 border-ink/30 bg-bone p-3"
        role="status"
        aria-live="polite"
      >
        <div className="font-mono text-xs text-ink/85 truncate">
          <span className="mr-2">○</span>
          No scenes yet —{" "}
          <Link
            to={`/piece/${piece.id}/storyboard`}
            className="underline underline-offset-2 hover:text-gold-deep"
          >
            start in Storyboard
          </Link>
        </div>
      </div>
    );
  }

  // (3) Last AI run failed — surface the failure summary so the user
  // knows the retry-below button exists. We do not pre-empt the
  // PipelineProgressBanner's error state visually — that one stays
  // dismissable. This is just the at-a-glance line.
  if (state?.lastError) {
    const failedStage = state.lastErrorStage ?? "the last stage";
    return (
      <div
        className="border-2 border-red-600 bg-red-50 p-3"
        role="status"
        aria-live="polite"
      >
        <div className="font-mono text-xs text-red-900 truncate">
          ⚠ Last AI run failed at {failedStage} — retry below
        </div>
      </div>
    );
  }

  // (4) Scenes exist but no cached HTML. The §2 mount-effect should
  // populate this within ~100ms; if the user is looking at this state
  // for any meaningful time, the §4 Preview Card's fallback timer
  // will offer them a manual "Render now" button.
  if (!piece.assembledReel) {
    return (
      <div
        className="border-2 border-gold-deep bg-gold-glow/40 p-3"
        role="status"
        aria-live="polite"
      >
        <div className="font-mono text-xs text-ink/85 truncate">
          ⚡ Rendering preview…
        </div>
      </div>
    );
  }

  // (5) Steady state — the happy path. Show the headline counts +
  // when the cached reel was last regenerated. relativeTime updates
  // each tick.
  const sceneCount = piece.assembledReel.sceneCount;
  const durationSec = Math.round(piece.assembledReel.totalDurationSec);
  const ago = relativeTime(piece.assembledReel.generatedAt);
  return (
    <div
      className="border-2 border-ink/20 bg-bone p-3"
      role="status"
      aria-live="polite"
    >
      <div className="font-mono text-xs text-ink/85 truncate">
        ✓ Reel ready · {sceneCount} scene{sceneCount === 1 ? "" : "s"} ·{" "}
        {durationSec}s · regenerated {ago}
      </div>
    </div>
  );
});
