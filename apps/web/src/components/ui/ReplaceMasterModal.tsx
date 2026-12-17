// v0.28.0d — Replace-master-video confirmation modal.
//
// Surfaces when the user uploads a new master video on top of an
// existing one. The two videos are likely tuned to different
// framings, take positions, and hand placements; AI-derived state
// (assemblerState pipeline timestamps + per-scene anchored coords)
// was tuned against the PREVIOUS video and is now stale.
//
// Two outcomes:
//
//   - [Replace and reset] (default, Enter)
//     setMasterFootage(newFootage, { resetDerivedState: true })
//     The safer outcome. assemblerState resets to idle; per-scene
//     handX/handY clear so renderer falls back to (50, 70).
//     Brief, script, captions, scene compositions stay intact.
//
//   - [Keep current plan and anchors]
//     setMasterFootage(newFootage, { resetDerivedState: false })
//     User asserts the new video is similar enough to the old that
//     the existing plan / anchors still apply (e.g. a re-edited
//     cut of the same take). Only the masterFootage URL changes.
//
//   - [Esc] / [Cancel]
//     Discard the new upload entirely. Original master stays.
//     Treat as "I clicked the wrong file."
//
// This modal is parallel to v0.17's MasterChangeReviewModal — that
// one handles transcript-diff on RE-TRANSCRIBE; this one handles
// full video swap. They don't fire together.

import { useEffect } from "react";
import { Button } from "./Button.tsx";

interface Props {
  onConfirmReset: () => void;
  onKeepDerived: () => void;
  onCancel: () => void;
}

export function ReplaceMasterModal({
  onConfirmReset,
  onKeepDerived,
  onCancel,
}: Props) {
  // Esc closes the modal and discards the new upload (per spec).
  // Enter triggers the default "Replace and reset" action.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      } else if (e.key === "Enter") {
        e.preventDefault();
        onConfirmReset();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel, onConfirmReset]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="replace-master-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 backdrop-blur-sm"
      onClick={onCancel}
    >
      <div
        className="bg-bone border-2 border-ink shadow-hard max-w-lg w-full mx-4 p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="label-eyebrow">Master video</div>
        <h2 id="replace-master-title" className="text-3xl mt-1">
          Replace master video?
        </h2>
        <p className="font-editorial italic text-ink/80 mt-3 leading-relaxed">
          The new video will replace the current one. Because the AI
          plan and per-scene anchor positions were tuned for the
          previous video, they'll be reset. Your script, brief, and
          caption text stay intact.
        </p>
        <div className="mt-5 space-y-2 text-sm font-mono text-ink/70">
          <div>
            <span className="text-emerald-700">✓ Preserved:</span>{" "}
            brief, script, captions, scene composition shapes
          </div>
          <div>
            <span className="text-amber-700">↺ Reset:</span>{" "}
            assembled reel, AI pipeline timestamps, per-scene hand
            anchors
          </div>
        </div>
        <div className="mt-6 flex flex-wrap gap-3 justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="text-sm font-mono uppercase tracking-widest text-ink/60 hover:text-ink underline underline-offset-4"
          >
            Cancel
          </button>
          <Button variant="bone" onClick={onKeepDerived}>
            Keep current plan and anchors
          </Button>
          <Button variant="ink" onClick={onConfirmReset} autoFocus>
            Replace and reset
          </Button>
        </div>
      </div>
    </div>
  );
}
