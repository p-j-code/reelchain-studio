// v0.17 — Phase-4 master-change review modal.
//
// Displays the pending diff side-by-side: left column = old segments
// (color-coded by what happened to them), right column = new segments
// (color-coded by what they were classified as). Read-only — the user
// can either Apply the derivation in full or Cancel and come back later.
//
// Per spec §H: "This is a *display* modal — read-only diff. The user
// can't accept-some-reject-others in v0.17. That's a future
// refinement; for now, the user reviews the diff and either applies
// or cancels in full."

import {
  summarizeDiff,
  type ContentPiece,
  type MasterChangeDiff,
  type MasterTranscript,
  type TranscriptSegmentDiff,
} from "@reelchain/shared";
import { Button } from "./Button.tsx";

interface Props {
  piece: ContentPiece;
  diff: MasterChangeDiff;
  onApply: () => void;
  onClose: () => void;
}

const COLOR_BY_KIND: Record<TranscriptSegmentDiff["kind"], string> = {
  kept: "border-emerald-500 bg-emerald-50",
  moved: "border-sky-500 bg-sky-50",
  modified: "border-amber-500 bg-amber-50",
  added: "border-sky-300 bg-sky-50",
  removed: "border-red-500 bg-red-50",
};

const LABEL_BY_KIND: Record<TranscriptSegmentDiff["kind"], string> = {
  kept: "Kept",
  moved: "Moved",
  modified: "Modified",
  added: "Added",
  removed: "Removed",
};

export function MasterChangeReviewModal({
  piece,
  diff,
  onApply,
  onClose,
}: Props) {
  const summary = summarizeDiff(diff);
  const newTranscript = piece.masterFootage?.transcript;

  // Build per-old-segment diff lookup so the left column can look
  // up classification.
  const byOldIdx = new Map<number, TranscriptSegmentDiff>();
  for (const e of diff.segments) {
    if (typeof e.oldSegmentIndex === "number") {
      byOldIdx.set(e.oldSegmentIndex, e);
    }
  }

  // Old transcript text isn't stored separately on the piece (the
  // master only carries one transcript at a time — the new one).
  // The old segments' text comes from the storyboard scenes that
  // were derived from it. We render scene.voice in the left column
  // when available.
  const oldVoices = piece.storyboard.scenes.map((sc) => sc.voice ?? "");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 backdrop-blur-sm p-4">
      <div className="bg-bone border-2 border-ink shadow-hard-md max-w-5xl w-full max-h-[90vh] flex flex-col">
        <header className="flex items-start justify-between gap-4 px-6 py-4 border-b-2 border-ink">
          <div>
            <div className="label-eyebrow">v0.17 · Master change review</div>
            <h2 className="font-display text-3xl uppercase tracking-tight mt-1">
              Re-record diff
            </h2>
            <p className="font-editorial italic text-ink/70 mt-1 text-sm">
              {summary.kept} kept, {summary.moved} moved, {summary.modified}{" "}
              modified, {summary.added} added, {summary.removed} removed.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="font-mono text-xs uppercase tracking-widest border-2 border-ink px-3 py-1.5 hover:bg-gold-glow"
            aria-label="Close"
          >
            ✕
          </button>
        </header>

        <div className="flex-1 overflow-auto grid grid-cols-1 md:grid-cols-2 divide-y-2 md:divide-y-0 md:divide-x-2 divide-ink">
          {/* ── LEFT: old segments ──────────────────────────────── */}
          <section className="p-4">
            <div className="label-eyebrow mb-3">Before</div>
            {oldVoices.length === 0 ? (
              <p className="font-editorial italic text-ink/60 text-sm">
                No prior storyboard.
              </p>
            ) : (
              <ol className="space-y-2">
                {oldVoices.map((voice, oi) => {
                  const entry = byOldIdx.get(oi);
                  const kind = entry?.kind ?? "kept";
                  const colorCls = COLOR_BY_KIND[kind];
                  const label = LABEL_BY_KIND[kind];
                  return (
                    <li
                      key={oi}
                      className={`border-2 ${colorCls} p-2 text-sm`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] uppercase tracking-widest text-ink/60">
                          #{oi + 1}
                        </span>
                        <span className="font-mono text-[10px] uppercase tracking-widest text-ink">
                          {label}
                        </span>
                      </div>
                      <div className="mt-1 text-ink/85 line-clamp-3">
                        {voice || (
                          <em className="text-ink/50">(empty)</em>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          {/* ── RIGHT: new segments ─────────────────────────────── */}
          <section className="p-4">
            <div className="label-eyebrow mb-3">After</div>
            {!newTranscript || newTranscript.segments.length === 0 ? (
              <p className="font-editorial italic text-ink/60 text-sm">
                No new transcript.
              </p>
            ) : (
              <NewSegmentList
                transcript={newTranscript}
                diff={diff}
              />
            )}
          </section>
        </div>

        <footer className="flex items-center justify-between gap-3 px-6 py-4 border-t-2 border-ink">
          <p className="font-editorial italic text-xs text-ink/60 max-w-xl">
            Applying the derivation runs the full Phase-3 pipeline
            (composition + asset prompts + caption polish) on the
            merged storyboard. Your uploaded assets are preserved.
          </p>
          <div className="flex gap-2 flex-shrink-0">
            <Button variant="bone" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="gold" onClick={onApply}>
              Apply derivation
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}

function NewSegmentList({
  transcript,
  diff,
}: {
  transcript: MasterTranscript;
  diff: MasterChangeDiff;
}) {
  const byNewIdx = new Map<number, TranscriptSegmentDiff>();
  for (const e of diff.segments) {
    if (typeof e.newSegmentIndex === "number") {
      byNewIdx.set(e.newSegmentIndex, e);
    }
  }
  return (
    <ol className="space-y-2">
      {transcript.segments.map((seg, ni) => {
        const entry = byNewIdx.get(ni);
        const kind = entry?.kind ?? "added";
        const colorCls = COLOR_BY_KIND[kind];
        const label = LABEL_BY_KIND[kind];
        return (
          <li key={ni} className={`border-2 ${colorCls} p-2 text-sm`}>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-widest text-ink/60">
                #{ni + 1}
              </span>
              <span className="font-mono text-[10px] uppercase tracking-widest text-ink">
                {label}
              </span>
              {typeof entry?.similarity === "number" ? (
                <span className="font-mono text-[10px] text-ink/50">
                  · sim {entry.similarity.toFixed(2)}
                </span>
              ) : null}
            </div>
            <div className="mt-1 text-ink/85 line-clamp-3">
              {seg.text || <em className="text-ink/50">(empty)</em>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
