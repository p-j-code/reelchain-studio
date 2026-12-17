// apps/web/src/routes/settings/AiAnimationsLibrary.tsx
//
// v0.32 Phase A7 — Settings → AI Animations Library.
//
// The "stewardship" surface: list, preview, rename, delete, export,
// and import AI animations the user has accumulated over time. Per
// the Phase A7 dev brief, this page is NOT gating for v0.32 (the
// feature works end-to-end after A6 — animations can be generated
// and used in scenes); A7 makes them MANAGEABLE.
//
// Feature flag: gated behind FEATURE_FLAGS.AI_ANIMATIONS, same as
// the SceneCard picker integration. When off, the route redirects
// to /settings/keys; navigation to it would have come from a flag-
// guarded nav link anyway, so the redirect is a defensive backstop
// for direct URL access.
//
// State shape kept deliberately small:
//   - `confirmingDelete`: which animation's delete dialog is open
//     (null = none). Two-state because the dialog itself reads
//     usedInPieces and renders the safe-vs-blocked variant.
//   - `previewing`: which animation's full preview modal is open.
//   - `renaming`: which animation is in inline-rename mode.
//   - `importOpen`: import dialog visibility.
//   - `toast`: short transient message at the bottom of the page.
//
// No URL state. The dialogs are ephemeral; deep-linking to "open
// delete dialog for animation X" isn't a use case we want to
// preserve across refreshes.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { FEATURE_FLAGS } from "../../lib/featureFlags.ts";
import { useAiAnimationsStore } from "../../store/aiAnimations.ts";
import { usePieceStore } from "../../store/piece.ts";
import type { AiCssAnimationV1 } from "@reelchain/shared";
import { AiAnimationCard } from "../../components/ui/AiAnimationCard.tsx";
import { AiAnimationPreview } from "../../components/ui/AiAnimationPreview.tsx";
import { AiAnimationDeleteDialog } from "../../components/ui/AiAnimationDeleteDialog.tsx";
import { AiAnimationImportDialog } from "../../components/ui/AiAnimationImportDialog.tsx";
import { exportAiAnimationToFile } from "../../lib/aiAnimationExportImport.ts";
import { Button } from "../../components/ui/Button.tsx";

export function AiAnimationsLibraryRoute() {
  // Feature flag — defensive backstop. Real navigation hides the
  // link, but a stale bookmark could still hit this route.
  if (!FEATURE_FLAGS.AI_ANIMATIONS) {
    return <Navigate to="/settings/keys" replace />;
  }

  return <AiAnimationsLibraryInner />;
}

function AiAnimationsLibraryInner() {
  const navigate = useNavigate();
  const animationsMap = useAiAnimationsStore((s) => s.animations);
  const pieceState = usePieceStore((s) => ({ pieces: s.pieces }));
  const removeAnimation = useAiAnimationsStore((s) => s.remove);
  const renameAnimation = useAiAnimationsStore((s) => s.rename);
  // We don't subscribe to usedIds — it's a pure read; we call it
  // once per render from a memoised slice below.
  const usedIdsFn = useAiAnimationsStore((s) => s.usedIds);

  const animations = useMemo(
    () => Object.values(animationsMap).sort(byLabel),
    [animationsMap],
  );

  const usageMap = useMemo(
    () => usedIdsFn(pieceState),
    [usedIdsFn, pieceState],
  );

  const [previewing, setPreviewing] = useState<AiCssAnimationV1 | null>(null);
  const [confirmingDelete, setConfirmingDelete] =
    useState<AiCssAnimationV1 | null>(null);
  const [renaming, setRenaming] = useState<AiCssAnimationV1 | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Auto-dismiss toasts after 2.5s.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const handlePreview = useCallback((a: AiCssAnimationV1) => {
    setPreviewing(a);
  }, []);

  const handleRename = useCallback((a: AiCssAnimationV1) => {
    setRenaming(a);
    setRenameDraft(a.label);
  }, []);

  const submitRename = useCallback(() => {
    if (!renaming) return;
    const trimmed = renameDraft.trim();
    if (!trimmed || trimmed.length > 40) {
      // Bound matches the contract's 1..40 char rule. Silently
      // ignore out-of-bound input — the user can adjust and try
      // again, no need for an error toast.
      return;
    }
    renameAnimation(renaming.id, trimmed);
    setToast(`Renamed to "${trimmed}".`);
    setRenaming(null);
    setRenameDraft("");
  }, [renaming, renameDraft, renameAnimation]);

  const handleExport = useCallback((a: AiCssAnimationV1) => {
    exportAiAnimationToFile(a);
    setToast(`Exported "${a.label}" to your downloads.`);
  }, []);

  const handleDelete = useCallback((a: AiCssAnimationV1) => {
    setConfirmingDelete(a);
  }, []);

  const confirmDelete = useCallback(() => {
    if (!confirmingDelete) return;
    const label = confirmingDelete.label;
    removeAnimation(confirmingDelete.id);
    setConfirmingDelete(null);
    setToast(`Deleted "${label}".`);
  }, [confirmingDelete, removeAnimation]);

  return (
    <div className="animate-fade-in-up space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label-eyebrow">Settings</div>
          <h1 className="text-4xl sm:text-5xl mt-1">AI Animations.</h1>
          <p className="font-editorial italic text-ink/70 mt-2 max-w-2xl">
            Animations you've generated or imported. Use them on any
            scene from the storyboard editor's animation picker.
          </p>
        </div>
        <Button variant="gold" onClick={() => setImportOpen(true)}>
          ▸ Import
        </Button>
      </header>

      {animations.length === 0 ? (
        <EmptyState onGoToPieces={() => navigate("/pieces")} />
      ) : (
        <>
          <div className="font-mono text-xs uppercase tracking-widest text-ink/60">
            Your AI-generated animations ({animations.length})
          </div>
          <div className="space-y-3">
            {animations.map((animation) => (
              <AiAnimationCard
                key={animation.id}
                animation={animation}
                usedInPieces={usageMap.get(animation.id) ?? []}
                onPreview={handlePreview}
                onRename={handleRename}
                onExport={handleExport}
                onDelete={handleDelete}
              />
            ))}
          </div>
        </>
      )}

      {/* Preview modal */}
      {previewing ? (
        <AiAnimationPreview
          animation={previewing}
          onClose={() => setPreviewing(null)}
        />
      ) : null}

      {/* Delete dialog */}
      {confirmingDelete ? (
        <AiAnimationDeleteDialog
          animation={confirmingDelete}
          usedInPieces={usageMap.get(confirmingDelete.id) ?? []}
          onConfirm={confirmDelete}
          onCancel={() => setConfirmingDelete(null)}
        />
      ) : null}

      {/* Rename modal — small, inline. No separate file because
          this is a one-off pattern: a single text input and two
          buttons, gated by escape/enter, dismissed by clicking the
          backdrop. Extracting a component for it would be
          ceremony without benefit. */}
      {renaming ? (
        <RenameDialog
          currentLabel={renaming.label}
          draft={renameDraft}
          onDraftChange={setRenameDraft}
          onConfirm={submitRename}
          onCancel={() => {
            setRenaming(null);
            setRenameDraft("");
          }}
        />
      ) : null}

      {/* Import dialog */}
      {importOpen ? (
        <AiAnimationImportDialog
          onClose={() => setImportOpen(false)}
          onImported={(animation) => {
            setImportOpen(false);
            setToast(`Imported "${animation.label}".`);
          }}
        />
      ) : null}

      {/* Toast — bottom-right, ephemeral. Position is fixed so
          dialogs that overlap it still feel non-blocking; the
          backdrop-blur on dialogs visually softens the toast
          underneath. */}
      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-40 border-2 border-ink bg-bone shadow-hard px-4 py-2 font-mono text-sm"
        >
          {toast}
        </div>
      ) : null}
    </div>
  );
}

// =================================================================
// Empty state
// =================================================================

function EmptyState({ onGoToPieces }: { onGoToPieces: () => void }) {
  return (
    <div className="border-2 border-ink/30 bg-bone p-8 text-center">
      <div className="font-display text-2xl">No AI animations yet.</div>
      <p className="font-editorial italic text-ink/70 mt-3 max-w-md mx-auto leading-relaxed">
        They'll appear here once you generate one from a scene's
        animation picker, or import a <code className="font-mono">.json</code>{" "}
        file you've exported before.
      </p>
      <div className="mt-5">
        <Button variant="ink" onClick={onGoToPieces}>
          Open my reels ▸
        </Button>
      </div>
    </div>
  );
}

// =================================================================
// Rename dialog — inline
// =================================================================

function RenameDialog({
  currentLabel,
  draft,
  onDraftChange,
  onConfirm,
  onCancel,
}: {
  currentLabel: string;
  draft: string;
  onDraftChange: (v: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      } else if (e.key === "Enter") {
        e.preventDefault();
        onConfirm();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel, onConfirm]);

  const trimmed = draft.trim();
  const tooLong = trimmed.length > 40;
  const canSubmit =
    trimmed.length > 0 && !tooLong && trimmed !== currentLabel;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 backdrop-blur-sm p-4"
      onClick={onCancel}
    >
      <div
        className="bg-bone border-2 border-ink shadow-hard max-w-md w-full p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="label-eyebrow">Rename animation</div>
        <h2 className="text-2xl mt-1 leading-tight">
          What should we call it?
        </h2>
        <input
          type="text"
          value={draft}
          maxLength={50}
          onChange={(e) => onDraftChange(e.target.value)}
          className="w-full mt-4 border-2 border-ink/60 bg-bone p-2 font-mono text-sm focus:outline-none focus:border-ink"
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
        />
        <div className="font-mono text-[11px] uppercase tracking-wider text-ink/50 mt-1">
          {trimmed.length} / 40 chars
          {tooLong ? " — too long" : ""}
        </div>

        <div className="mt-5 flex flex-wrap gap-3 justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="text-sm font-mono uppercase tracking-widest text-ink/60 hover:text-ink underline underline-offset-4"
          >
            Cancel
          </button>
          <Button variant="ink" onClick={onConfirm} disabled={!canSubmit}>
            Save
          </Button>
        </div>
      </div>
    </div>
  );
}

// =================================================================
// Utilities
// =================================================================

function byLabel(a: AiCssAnimationV1, b: AiCssAnimationV1): number {
  return a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
}
