// /pieces — the library view.
//
// Layout:
//   Header: "Your reels" + "+ New idea" button
//   Stage filter pills: All | Idea | Draft | Shooting | Editing | Posted | Done
//   Grid of PieceCard (full variant), 1-3 cols responsive
//
// Sort: most-recently-updated first.
// Empty state: prompt to start the first reel.
//
// Per-piece actions (rename, duplicate, delete, mark-as-stage) live in the
// ⋯ menu inside PieceCard — no controller logic here.

import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { PipelineStage } from "@reelchain/shared";
import { sortPiecesByRecency, usePieceStore } from "../store/piece.ts";
import { useProfileStore } from "../store/profile.ts";
import { PieceCard } from "../components/ui/PieceCard.tsx";
import { SampleReelButton } from "../components/ui/SampleReelButton.tsx";

type StageFilter = "all" | PipelineStage;

const FILTERS: { id: StageFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "idea", label: "Idea" },
  { id: "draft", label: "Draft" },
  { id: "shooting", label: "Shooting" },
  { id: "editing", label: "Editing" },
  { id: "posted", label: "Posted" },
  { id: "done", label: "Done" },
];

export function PiecesRoute() {
  const navigate = useNavigate();
  const pieces = usePieceStore((s) => s.pieces);
  const createPiece = usePieceStore((s) => s.createPiece);
  // v0.27.6d — bulk-redrive of v26 pieces. Surfaced as a small
  // header action when at least one v26 piece is in the library.
  // The user is the gatekeeper here (see confirm dialog before
  // calling) — destructive action, can't be undone.
  const bulkRederiveV26ToV27 = usePieceStore((s) => s.bulkRederiveV26ToV27);
  const isProfileSetUp = useProfileStore((s) => s.isSetUp());
  const [filter, setFilter] = useState<StageFilter>("all");

  const allSorted = useMemo(() => sortPiecesByRecency(pieces), [pieces]);
  const visible = useMemo(
    () => (filter === "all" ? allSorted : allSorted.filter((p) => p.pipelineStage === filter)),
    [allSorted, filter],
  );

  const totalCount = allSorted.length;
  const isEmpty = totalCount === 0;
  // v0.27.6d — count v26 pieces. The button below is rendered only
  // when this is > 0; counter shown in the button label so the
  // user knows how many pieces a click will affect.
  const v26Count = useMemo(
    () => allSorted.filter((p) => (p.rendererFormatVersion ?? "v26") === "v26").length,
    [allSorted],
  );

  function handleNewIdea() {
    if (!isProfileSetUp) {
      navigate("/profile?return=research");
      return;
    }
    const id = createPiece();
    navigate(`/piece/${id}/research`);
  }

  // v0.27.6d — Bulk-redrive handler. Confirms before mutating;
  // logs structured summary; alerts on completion. The action
  // itself is store-only — no async work, no API.
  function handleBulkRederive() {
    const confirmed = window.confirm(
      `Convert ${v26Count} v26 ${v26Count === 1 ? "piece" : "pieces"} to v27?\n\nStoryboards will be re-derived from scripts using the v27 auto-derive. Existing AI plans will be cleared. Cannot be undone.`,
    );
    if (!confirmed) return;
    const summary = bulkRederiveV26ToV27();
    // eslint-disable-next-line no-console
    console.info(`[v27-bulk-redrive] converted ${summary.length} pieces`, summary);
    window.alert(
      `Converted ${summary.length} ${summary.length === 1 ? "piece" : "pieces"} to v27.\n\nOpen each piece's storyboard to review the auto-derived scenes; run the AI plan stage if you want template-driven outputs from the planner.`,
    );
  }

  return (
    <div className="animate-fade-in-up space-y-8">
      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <div className="label-eyebrow">Library</div>
          <h1 className="text-5xl mt-1">Your reels.</h1>
          <p className="font-editorial italic text-ink/70 mt-2">
            {isEmpty
              ? "Nothing here yet. Start your first one."
              : `${totalCount} ${totalCount === 1 ? "reel" : "reels"} in flight. Pick up where you left off, or start a new one.`}
          </p>
        </div>
        {!isEmpty ? (
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            {v26Count > 0 ? (
              <button
                onClick={handleBulkRederive}
                className="btn-slam bg-bone text-ink border-2 border-ink/40 whitespace-nowrap text-xs"
                title="Convert all v26 pieces to v27 by re-deriving storyboards from scripts"
              >
                Convert {v26Count} v26 → v27
              </button>
            ) : null}
            <button
              onClick={handleNewIdea}
              className="btn-slam bg-ink text-bone whitespace-nowrap"
            >
              + New idea
            </button>
          </div>
        ) : null}
      </header>

      {isEmpty ? (
        <EmptyState onStart={handleNewIdea} isProfileSetUp={isProfileSetUp} />
      ) : (
        <>
          {/* Stage filter pills. Counts on each so the user knows there's
              something behind the filter before clicking. */}
          <div className="flex flex-wrap gap-2 border-b-2 border-ink/10 pb-4">
            {FILTERS.map((f) => {
              const count =
                f.id === "all"
                  ? totalCount
                  : allSorted.filter((p) => p.pipelineStage === f.id).length;
              const isActive = filter === f.id;
              const isMuted = count === 0 && f.id !== "all";
              return (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id)}
                  disabled={isMuted}
                  className={[
                    "border-2 border-ink px-3 py-1.5 font-mono text-[11px] uppercase tracking-widest transition-all duration-200 ease-slam",
                    isActive
                      ? "bg-ink text-bone shadow-hard-sm"
                      : isMuted
                        ? "bg-bone text-ink/30 cursor-not-allowed"
                        : "bg-bone text-ink hover:bg-gold-glow",
                  ].join(" ")}
                >
                  {f.label} <span className="opacity-60">({count})</span>
                </button>
              );
            })}
          </div>

          {visible.length === 0 ? (
            <div className="text-center py-16 font-editorial italic text-ink/60">
              No reels in this stage yet.{" "}
              <button
                onClick={() => setFilter("all")}
                className="text-gold-deep hover:underline"
              >
                Show all
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {visible.map((piece) => (
                <PieceCard key={piece.id} piece={piece} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function EmptyState({
  onStart,
  isProfileSetUp,
}: {
  onStart: () => void;
  isProfileSetUp: boolean;
}) {
  return (
    <div className="border-2 border-dashed border-ink/30 bg-bone/40 p-12 text-center">
      <div className="font-display text-6xl text-ink/20 mb-4">∅</div>
      <h2 className="font-display uppercase text-3xl tracking-tight">
        No reels yet
      </h2>
      <p className="font-editorial italic text-ink/70 mt-3 max-w-md mx-auto">
        {isProfileSetUp
          ? "Start a reel and it will live here. Plan a few in parallel — shoot when you're ready."
          : "First-time setup takes ~60 seconds. Then start planning."}
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button onClick={onStart} className="btn-slam bg-ink text-bone">
          {isProfileSetUp ? "+ Start your first reel" : "+ Set up & start"}
        </button>
        <SampleReelButton />
        {!isProfileSetUp ? (
          <Link to="/profile" className="btn-slam bg-bone text-ink">
            Profile
          </Link>
        ) : null}
      </div>
    </div>
  );
}
