// apps/web/src/components/ui/CardVisibilityModal.tsx
//
// v0.29.0k — User-facing card visibility manager.
// v0.29.0l — Sticky modal chrome (flex-column with flex-shrink-0
//            header + footer, flex-1 overflow-y-auto body) +
//            per-card availability chip showing why a card isn't
//            available on the current piece's formatVersion.
// v0.29.0m — Modal renders via React.createPortal to document.body.
//            Bypasses the SceneCard ancestor chain entirely so that
//            CSS containing-block creators upstream (transform,
//            will-change, contain, etc.) cannot turn `position:
//            fixed` into containing-block-relative absolute
//            positioning. Result: modal always opens at viewport
//            center and stays pinned during page scroll, regardless
//            of which step / which scene mount triggered it. Inner
//            JSX (the `fixed inset-0` overlay + bone panel) is
//            byte-identical — only the mount location moves.
//
// Lists every card in CSS_ANIMATION_OPTIONS grouped by category,
// each with a checkbox showing visible (checked) / hidden
// (unchecked). Toggles read/write `useCardSettingsStore` so the
// hide list persists across sessions via that store's localStorage
// backing.
//
// Design intent: the user (Prem, today) wants ONE place to decide
// "stop showing me bill-card / numbered-list / whatever I don't
// use". Per-piece overrides are out of scope (see v0.29.0k changelog
// rationale). The modal is a global-creator-level preference editor.
//
// v0.29.0l notes:
//   - Format-availability is computed via cardAvailabilityNote (a
//     pure helper exported from @reelchain/shared that mirrors the
//     picker's formatGatePass branches). Cards that aren't
//     format-correct for the current piece render with an
//     `opacity-60` fade and a small bordered chip after the label
//     (e.g. `[v29 only]`, `[v28+ only]`, `[v27+ only]`, `[v26
//     legacy]`).
//   - Checkboxes on faded rows STAY interactive — the hide list is
//     global, so a user on v28 can pre-hide a v29 card and the
//     hide carries forward when they later upgrade.
//
// Active-card escape interplay (handled in SceneCard's filter, NOT
// here): a hidden card stays visible in the picker IF it's the
// active card on the current pane. The new description copy
// mentions this alongside the hide-list and format-gate concepts.

import { useEffect } from "react";
import { createPortal } from "react-dom";
import {
  CSS_ANIMATION_OPTIONS,
  CATEGORY_LABELS,
  cardAvailabilityNote,
  type CssAnimationDef,
} from "@reelchain/shared";
import { useCardSettingsStore } from "../../store/cardSettings.ts";

type Category = CssAnimationDef["category"];

// Render order in the modal — same as the picker's CATEGORY_ORDER.
// Keeping the two in lockstep means the modal's grouping reads the
// same as the picker's, so the user's mental model carries over.
const CATEGORY_ORDER: ReadonlyArray<Category> = [
  "general",
  "anchored",
  "cookbook",
  "legacy",
];

interface Props {
  /** v0.29.0l — Active piece's renderer format version. Drives the
   *  per-card availability chip via cardAvailabilityNote. The
   *  picker filter in SceneCard already gates by this; the modal
   *  surfaces the same gate inline so the user understands why
   *  certain checked rows still don't appear in the picker. */
  formatVersion: "v26" | "v27" | "v28" | "v29";
  onClose: () => void;
}

export function CardVisibilityModal({ formatVersion, onClose }: Props) {
  const hiddenCardIds = useCardSettingsStore((s) => s.hiddenCardIds);
  const hideCard = useCardSettingsStore((s) => s.hideCard);
  const showCard = useCardSettingsStore((s) => s.showCard);
  const reset = useCardSettingsStore((s) => s.reset);

  // Esc closes (matches ReplaceMasterModal precedent).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    // v0.29.0m — Portal target: document.body. The inner JSX below
    // is byte-identical to v0.29.0l. The wrapping createPortal call
    // re-parents this subtree to <body> at the DOM level, so no
    // ancestor in React's tree (which is also a CSS ancestor) sits
    // between the `fixed inset-0` overlay and the viewport. Any
    // upstream `transform`, `filter`, `will-change: transform`,
    // `perspective`, `contain: paint|layout`, or `backdrop-filter`
    // that would otherwise create a containing block for fixed
    // descendants is bypassed unconditionally.
    //
    // Why document.body instead of a dedicated portal root: zero
    // config (no index.html change, no new convention to maintain).
    // If we ever stack ≥3 portal modals or need styling isolation
    // we can add `<div id="reelchain-modal-root">` and migrate; for
    // now body is the canonical zero-friction target. Same pattern
    // every mature design system (Radix / Headless UI / shadcn) uses.
    <div
      className="fixed inset-0 bg-ink/40 flex items-center justify-center z-50"
      onClick={onClose}
    >
      {/* v0.29.0l — Modal panel restructured as flex column.
          - max-h-[80vh] caps height; flex-col + flex-shrink-0 chrome
            + flex-1 body keeps header / footer pinned while content
            scrolls between them. (Replaces v0.29.0k's single-block
            overflow-auto wrapper, which let the chrome scroll out
            of view on tall content.)
          - Per-section padding (px-6 + py-4 on chrome, px-6 + py-4
            on body) instead of single p-6 on the wrapper, so the
            border-top / border-bottom on chrome render edge-to-edge.
          - Why flex column over CSS `position: sticky`: more
            reliable across browser engines for modal layouts;
            position: sticky has edge cases when the parent is itself
            flex with overflow. Flex column is the canonical pattern.
       */}
      <div
        className="bg-bone max-w-2xl w-full max-h-[80vh] border-2 border-ink shadow-hard-sm flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* HEADER — flex-shrink-0 */}
        <div className="flex-shrink-0 px-6 pt-6 pb-4 border-b border-ink/10">
          <div className="flex justify-between items-baseline">
            <h2 className="font-display uppercase tracking-wide text-xl">
              Manage card visibility
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="text-ink/60 hover:text-ink text-2xl leading-none"
              aria-label="Close"
            >
              ×
            </button>
          </div>
          {/* v0.29.0l — Three-point copy (was two-point in v0.29.0k):
              hide list, format gate, active-card escape. The middle
              clause directly answers Prem's "why don't I see all the
              options when nothing's hidden?" question by pointing at
              the format-availability chip rendered below. */}
          <p className="text-sm font-editorial text-ink/70 mt-2 leading-snug">
            Hidden cards don't appear in the picker. Cards faded with
            a tag (e.g. <span className="font-mono not-italic">v29 only</span>)
            aren't available for this piece's format — upgrade the
            piece or unhide for future use. The active card on a
            scene stays visible even if hidden.
          </p>
        </div>

        {/* SCROLLABLE BODY — flex-1 overflow-y-auto */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {CATEGORY_ORDER.map((cat) => {
            const cardsInCat = CSS_ANIMATION_OPTIONS.filter(
              (o) => o.category === cat,
            );
            if (cardsInCat.length === 0) return null;
            return (
              <div key={cat} className="mb-4 last:mb-0">
                <h3 className="label-eyebrow text-[10px] mb-2">
                  {CATEGORY_LABELS[cat]} ({cardsInCat.length})
                </h3>
                <div className="space-y-1">
                  {cardsInCat.map((opt) => {
                    const hidden = hiddenCardIds.includes(opt.id);
                    // v0.29.0l — Per-row availability label. Empty
                    // string means "format-correct for this piece";
                    // any other value triggers the faded row + chip.
                    const note = cardAvailabilityNote(opt, formatVersion);
                    const unavailable = note !== "";
                    return (
                      <label
                        key={opt.id}
                        className={
                          "flex items-center gap-2 cursor-pointer hover:bg-ink/5 px-2 py-1 " +
                          (unavailable ? "opacity-60" : "")
                        }
                      >
                        <input
                          type="checkbox"
                          checked={!hidden}
                          onChange={(e) =>
                            e.target.checked
                              ? showCard(opt.id)
                              : hideCard(opt.id)
                          }
                        />
                        <span className="font-mono text-xs">{opt.label}</span>
                        {/* v0.29.0l — Bordered chip rendered only
                            when there's a note. Border+uppercase
                            instead of color-only differentiation
                            so it works under any theme / a11y mode
                            and doesn't compete with the row's
                            opacity-60 fade. */}
                        {note ? (
                          <span className="text-[10px] text-ink/50 font-mono uppercase tracking-wider px-1.5 py-0.5 border border-ink/20 rounded-sm">
                            {note}
                          </span>
                        ) : null}
                        <span className="text-[10px] text-ink/50 font-editorial italic ml-auto truncate max-w-[50%]">
                          {opt.description}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* FOOTER — flex-shrink-0 */}
        <div className="flex-shrink-0 px-6 py-4 border-t border-ink/10 flex justify-between items-center bg-bone">
          <button
            type="button"
            onClick={() => reset()}
            className="text-xs text-ink/60 hover:text-ink underline"
          >
            Reset to all visible
          </button>
          <button
            type="button"
            onClick={onClose}
            className="border-2 border-ink bg-ink text-bone px-4 py-2 font-mono text-xs uppercase tracking-wider hover:bg-ink/90"
          >
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
