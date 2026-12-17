// apps/web/src/components/ui/AiAnimationDeleteDialog.tsx
//
// v0.32 Phase A7 — Delete confirmation with usage-aware blocking.
//
// Two states, branched on `usedInPieces.length`:
//
//   State A (length === 0) — safe to delete.
//     Standard confirmation: "Delete X? This cannot be undone."
//     [Cancel] / [Delete]. Confirm fires onConfirm() → parent
//     calls useAiAnimationsStore.remove(id) → toast.
//
//   State B (length > 0) — blocked.
//     "Can't delete X — this animation is used in N pieces:"
//     followed by the piece list. The user's options are
//     [Cancel] and [Open first piece]; there is deliberately NO
//     force-delete affordance.
//
// The "no force delete" stance comes straight from the Phase A7
// anti-patterns brief: a force delete would leave referencing
// scenes with a dangling cssAnimationId that the renderer falls
// back from to an unset state, silently breaking the user's
// pieces in a way they may not discover until they re-render the
// reel and find blanks where their card used to be. Refusing the
// destructive op is the right move.
//
// "Open first piece" lets the user step into the most likely
// remediation path: swap the animation on that piece's scenes,
// then return to the library and try the delete again. The route
// is /piece/{firstId}/storyboard — the storyboard step is where
// scene-level animation pickers live.

import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import type { AiCssAnimationV1 } from "@reelchain/shared";
import { Button } from "./Button.tsx";
import type { PieceUsageRef } from "../../store/aiAnimations.ts";

export interface AiAnimationDeleteDialogProps {
  animation: AiCssAnimationV1;
  usedInPieces: PieceUsageRef[];
  onConfirm: () => void;
  onCancel: () => void;
}

export function AiAnimationDeleteDialog({
  animation,
  usedInPieces,
  onConfirm,
  onCancel,
}: AiAnimationDeleteDialogProps) {
  const navigate = useNavigate();
  const isBlocked = usedInPieces.length > 0;

  // Keyboard handling:
  //   - Esc closes either state.
  //   - Enter is the "primary action" — in safe state, that's
  //     Delete; in blocked state, that's "Open first piece"
  //     (the only forward action available).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (isBlocked) {
          if (usedInPieces[0]) {
            navigate(`/piece/${usedInPieces[0].pieceId}/storyboard`);
            onCancel();
          }
        } else {
          onConfirm();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isBlocked, usedInPieces, navigate, onCancel, onConfirm]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-anim-delete-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 backdrop-blur-sm p-4"
      onClick={onCancel}
    >
      <div
        className="bg-bone border-2 border-ink shadow-hard max-w-md w-full p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {isBlocked ? (
          <BlockedState
            animation={animation}
            usedInPieces={usedInPieces}
            onCancel={onCancel}
            onOpenFirstPiece={() => {
              if (usedInPieces[0]) {
                navigate(`/piece/${usedInPieces[0].pieceId}/storyboard`);
                onCancel();
              }
            }}
          />
        ) : (
          <SafeState
            animation={animation}
            onCancel={onCancel}
            onConfirm={onConfirm}
          />
        )}
      </div>
    </div>
  );
}

// =================================================================
// State A — safe delete
// =================================================================

function SafeState({
  animation,
  onCancel,
  onConfirm,
}: {
  animation: AiCssAnimationV1;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <>
      <div className="label-eyebrow">AI animation</div>
      <h2 id="ai-anim-delete-title" className="text-2xl mt-1 leading-tight">
        Delete "{animation.label}"?
      </h2>
      <p className="font-editorial italic text-ink/80 mt-3">
        This cannot be undone. To keep a copy you can re-import
        later, export it first.
      </p>

      <div className="mt-6 flex flex-wrap gap-3 justify-end">
        <button
          type="button"
          onClick={onCancel}
          className="text-sm font-mono uppercase tracking-widest text-ink/60 hover:text-ink underline underline-offset-4"
        >
          Cancel
        </button>
        <Button variant="ink" onClick={onConfirm} autoFocus>
          Delete
        </Button>
      </div>
    </>
  );
}

// =================================================================
// State B — blocked by usage
// =================================================================

function BlockedState({
  animation,
  usedInPieces,
  onCancel,
  onOpenFirstPiece,
}: {
  animation: AiCssAnimationV1;
  usedInPieces: PieceUsageRef[];
  onCancel: () => void;
  onOpenFirstPiece: () => void;
}) {
  return (
    <>
      <div className="label-eyebrow">Blocked — in use</div>
      <h2 id="ai-anim-delete-title" className="text-2xl mt-1 leading-tight">
        Can't delete "{animation.label}"
      </h2>
      <p className="font-editorial italic text-ink/80 mt-3">
        This animation is used in {usedInPieces.length} piece
        {usedInPieces.length === 1 ? "" : "s"}:
      </p>

      <ul className="mt-3 space-y-1 max-h-56 overflow-y-auto pr-1">
        {usedInPieces.map((p) => (
          <li
            key={p.pieceId}
            className="font-mono text-sm text-ink/80 border-l-2 border-ink/30 pl-2"
          >
            • {p.pieceTitle}
          </li>
        ))}
      </ul>

      <p className="font-editorial italic text-sm text-ink/60 mt-4 leading-relaxed">
        To delete it, first swap the animation in each piece or
        remove the scenes that use it.
      </p>

      <div className="mt-6 flex flex-wrap gap-3 justify-end">
        <button
          type="button"
          onClick={onCancel}
          className="text-sm font-mono uppercase tracking-widest text-ink/60 hover:text-ink underline underline-offset-4"
        >
          Cancel
        </button>
        <Button variant="ink" onClick={onOpenFirstPiece} autoFocus>
          Open first piece ▸
        </Button>
      </div>
    </>
  );
}
