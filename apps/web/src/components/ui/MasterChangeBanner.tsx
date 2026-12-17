// v0.17 — Phase-4 master change banner.
//
// Renders at the top of AssetsStep AND AssembleStep when
// `piece.pendingMasterChange?.resolved === false`. Three actions:
//
//   - "Apply automatically" — invokes runFullDerivation with
//     force=true; greys out when no AI key is configured (offers
//     manual route through AssembleStep instead).
//
//   - "Review changes →" — opens the side-by-side diff modal so the
//     user can see exactly what the diff classified before applying.
//
//   - "Keep current" — marks the diff resolved without applying;
//     leaves the existing storyboard intact. Used when the user
//     re-transcribed but actually doesn't want to re-derive.
//
// Also surfaces orphaned-asset count when present, with a link out
// to dismiss the lot.

import { memo, useState } from "react";
import {
  summarizeDiff,
  type ContentPiece,
} from "@reelchain/shared";
import { listConfiguredProviders } from "../../lib/ai.ts";
import {
  getManuallyEditedSceneIndices,
  runFullDerivation,
} from "../../lib/runFullDerivation.ts";
import { Button } from "./Button.tsx";
import { MasterChangeReviewModal } from "./MasterChangeReviewModal.tsx";
import { usePieceStore } from "../../store/piece.ts";

interface Props {
  piece: ContentPiece;
}

// v0.31.0f-a — `memo` wrap. Reads `piece` directly as a prop and
// only renders when `piece.pendingMasterChange` is non-resolved
// (early-returns null otherwise). Pre-0f-a a parent re-render
// cascaded into this component even when it would short-circuit
// to null on the second render. The memo's shallow-prop equality
// short-circuits earlier — when the parent's `piece` reference
// hasn't changed (which it does change on every store mutation,
// pre-v0.31.0f's piece-subscription narrowing), the wrap saves
// the short-circuit work.
export const MasterChangeBanner = memo(function MasterChangeBanner({
  piece,
}: Props) {
  const [reviewOpen, setReviewOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resolveMasterChange = usePieceStore((s) => s.resolveMasterChange);

  const diff = piece.pendingMasterChange;
  if (!diff || diff.resolved) return null;

  const summary = summarizeDiff(diff);
  const totalChanges =
    summary.kept + summary.moved + summary.modified + summary.added;
  if (totalChanges === 0 && summary.removed === 0) return null;

  const transcript = piece.masterFootage?.transcript;
  const hasApiKey = listConfiguredProviders().length > 0;
  const orphanCount = piece.orphanedAssets?.length ?? 0;

  // v0.18 — Phase-5: when the auto policy deferred because the user
  // has manual edits since last derivation, surface the list of
  // dirty scenes and reword the apply button to make the
  // overwrite consequence explicit. Computed live from the piece —
  // no new state plumbing needed.
  const dirtySceneIndices = getManuallyEditedSceneIndices(piece);
  const hasManualEdits = dirtySceneIndices.length > 0;

  async function handleApply() {
    if (!transcript) return;
    setApplying(true);
    setError(null);
    try {
      const result = await runFullDerivation({
        pieceId: piece.id,
        newTranscript: transcript,
        force: true,
      });
      if (result.failedStage) {
        setError(
          `${result.failedStage} failed: ${result.failedError ?? "unknown error"}`,
        );
      }
      // The orchestrator already calls resolveMasterChange on
      // commit; close the modal regardless of outcome.
      setReviewOpen(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
    } finally {
      setApplying(false);
    }
  }

  function handleKeepCurrent() {
    // No mutations — just stamp resolved=true so the banner hides.
    resolveMasterChange();
  }

  return (
    <>
      <div className="border-2 border-amber-600 bg-amber-50 p-4 shadow-hard-sm">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[10px] uppercase tracking-widest text-amber-900">
              {hasManualEdits
                ? "v0.18 · Master changed · manual edits pending"
                : "v0.17 · Master changed"}
            </div>
            <p className="font-display text-xl uppercase tracking-tight text-ink mt-0.5">
              {summary.kept} kept · {summary.modified} modified ·{" "}
              {summary.added} added · {summary.removed} removed
              {summary.moved > 0 ? ` · ${summary.moved} moved` : ""}
            </p>
            {hasManualEdits ? (
              // v0.18 — Phase-5 manual-edits-pending copy. The list of
              // dirty scene indices comes from
              // getManuallyEditedSceneIndices(piece) and tells the
              // user exactly what they'd be overwriting. The apply
              // button below reads "Apply (overwrite my edits)"
              // instead of the silent "Apply automatically."
              <p className="font-editorial italic text-sm text-ink/85 mt-1">
                Master changed, but you have manual edits to{" "}
                {dirtySceneIndices.length === 1 ? "scene" : "scenes"}{" "}
                <strong className="not-italic font-mono">
                  {dirtySceneIndices.join(", ")}
                </strong>
                . Applying will overwrite those edits with whatever the
                AI returns. Review the diff first if you want to see
                what's changing.
              </p>
            ) : (
              <p className="font-editorial italic text-sm text-ink/75 mt-1">
                Your master video changed since the last derivation.
                Review the diff or apply the full pipeline to refresh
                compositions, asset prompts, and captions. Uploaded
                files are preserved on every kept and modified scene.
              </p>
            )}
            {orphanCount > 0 ? (
              <p className="font-mono text-xs text-amber-900 mt-2">
                ⚠ {orphanCount} asset{orphanCount === 1 ? "" : "s"} from
                removed scenes — drag onto another scene below or
                dismiss in the orphans tray.
              </p>
            ) : null}
            {!hasApiKey ? (
              <p className="font-mono text-xs text-ink/70 mt-2">
                No AI provider key configured — auto-apply is unavailable.
                Use "Keep current" to dismiss, or run the pipeline
                manually in AssembleStep.
              </p>
            ) : null}
            {error ? (
              <p className="font-mono text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2 mt-2">
                {error}
              </p>
            ) : null}
          </div>
          <div className="flex gap-2 flex-shrink-0">
            <Button variant="bone" onClick={() => setReviewOpen(true)}>
              Review changes →
            </Button>
            <Button
              variant="gold"
              onClick={handleApply}
              disabled={applying || !hasApiKey || !transcript}
            >
              {applying
                ? "Applying…"
                : hasManualEdits
                  ? "Apply (overwrite my edits)"
                  : "Apply automatically"}
            </Button>
            <Button variant="bone" onClick={handleKeepCurrent} disabled={applying}>
              Keep current
            </Button>
          </div>
        </div>
      </div>
      {reviewOpen ? (
        <MasterChangeReviewModal
          piece={piece}
          diff={diff}
          onApply={handleApply}
          onClose={() => setReviewOpen(false)}
        />
      ) : null}
    </>
  );
});
