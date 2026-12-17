// PieceCard — the visual atom of the library.
//
// Used in two places:
//   1. /pieces (library) — full-size, with ⋯ menu (rename, dup, archive, delete)
//   2. / (home) — compact variant in the "Recent reels" rail, no ⋯ menu
//
// Click → deep-links the user back to where they left off (see
// `deepLinkPath` in store/piece.ts), not always to research.

import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ContentPiece, PipelineStage } from "@reelchain/shared";
import { HOOK_SCORE_THRESHOLD } from "@reelchain/shared";
import { deepLinkPath, usePieceStore } from "../../store/piece.ts";
import { relativeTime } from "../../lib/relativeTime.ts";

interface Props {
  piece: ContentPiece;
  /** Compact = home rail; full = library grid. Default: full. */
  variant?: "full" | "compact";
}

export function PieceCard({ piece, variant = "full" }: Props) {
  const navigate = useNavigate();
  const renamePiece = usePieceStore((s) => s.renamePiece);
  const duplicatePiece = usePieceStore((s) => s.duplicatePiece);
  const deletePiece = usePieceStore((s) => s.deletePiece);
  const setStage = usePieceStore((s) => s.setStage);

  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draftLabel, setDraftLabel] = useState(displayName(piece));
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Click-outside to close ⋯ menu.
  useEffect(() => {
    if (!menuOpen) return;
    function onClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [menuOpen]);

  const angle = piece.ideation.selectedAngleId
    ? piece.ideation.angles.find((a) => a.id === piece.ideation.selectedAngleId)
    : null;

  const sceneCount = piece.storyboard.scenes.length;
  const hookReady = piece.hook.scoreReady && piece.hook.score >= HOOK_SCORE_THRESHOLD;

  function go() {
    if (renaming) return; // don't navigate while editing
    navigate(deepLinkPath(piece));
  }

  function commitRename() {
    const next = draftLabel.trim();
    if (next && next !== displayName(piece)) {
      renamePiece(piece.id, next);
    }
    setRenaming(false);
  }

  // ── Compact variant for the home rail ───────────────────────────
  if (variant === "compact") {
    return (
      <button
        onClick={go}
        className="text-left bg-bone border-2 border-ink p-4 shadow-hard-sm hover:shadow-hard hover:-translate-x-0.5 hover:-translate-y-0.5 transition-all duration-200 ease-slam group min-w-0"
      >
        <div className="flex items-start justify-between gap-2 mb-2">
          <StagePill stage={piece.pipelineStage} compact />
          <span className="font-mono text-[10px] text-ink/50 uppercase tracking-wider whitespace-nowrap">
            {relativeTime(piece.updatedAt)}
          </span>
        </div>
        <div className="font-display uppercase tracking-tight text-base leading-tight line-clamp-2 group-hover:text-gold-deep transition-colors">
          {displayName(piece)}
        </div>
        {angle ? (
          <div className="font-editorial italic text-xs text-ink/60 mt-2 line-clamp-1">
            {angle.title}
          </div>
        ) : null}
      </button>
    );
  }

  // ── Full variant for the library ────────────────────────────────
  return (
    <div className="relative bg-bone border-2 border-ink shadow-hard-sm hover:shadow-hard hover:-translate-x-0.5 hover:-translate-y-0.5 transition-all duration-200 ease-slam group">
      {/* Body — clickable to navigate */}
      <button onClick={go} className="block w-full text-left p-5 min-w-0">
        <div className="flex items-start justify-between gap-2 mb-3">
          <StagePill stage={piece.pipelineStage} />
          <span className="font-mono text-[10px] text-ink/50 uppercase tracking-wider whitespace-nowrap">
            {relativeTime(piece.updatedAt)}
          </span>
        </div>

        {renaming ? (
          <input
            value={draftLabel}
            onChange={(e) => setDraftLabel(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitRename();
              } else if (e.key === "Escape") {
                setDraftLabel(displayName(piece));
                setRenaming(false);
              }
            }}
            onBlur={commitRename}
            autoFocus
            className="w-full font-display uppercase tracking-tight text-lg leading-tight bg-gold-glow/40 border-2 border-ink px-2 py-1 focus:outline-none focus:bg-gold-glow"
          />
        ) : (
          <div className="font-display uppercase tracking-tight text-lg leading-tight line-clamp-2 group-hover:text-gold-deep transition-colors">
            {displayName(piece)}
          </div>
        )}

        {angle ? (
          <div className="font-editorial italic text-xs text-ink/70 mt-2 line-clamp-2">
            <span className="not-italic font-mono text-[10px] uppercase tracking-widest text-gold-deep mr-1">
              angle
            </span>
            {angle.title}
          </div>
        ) : (
          <div className="font-editorial italic text-xs text-ink/40 mt-2">
            no angle picked yet
          </div>
        )}

        {/* Tiny stat row at the bottom */}
        <div className="flex items-center gap-3 mt-4 pt-3 border-t border-ink/10 font-mono text-[10px] uppercase tracking-widest text-ink/60">
          {sceneCount > 0 ? (
            <span>
              <span className="text-ink">{sceneCount}</span> scn
            </span>
          ) : null}
          {hookReady ? (
            <span className="text-gold-deep">
              hook <span className="text-ink">{piece.hook.score}</span>
            </span>
          ) : null}
          {piece.shotListSlug ? <span>★ shot list</span> : null}
        </div>
      </button>

      {/* ⋯ menu — overlays the top-right, doesn't trigger card navigation. */}
      <div ref={menuRef} className="absolute top-2 right-2">
        <button
          onClick={(e) => {
            e.stopPropagation();
            setMenuOpen((v) => !v);
          }}
          aria-label="Piece actions"
          className={`w-7 h-7 flex items-center justify-center font-display text-lg leading-none border-2 border-ink bg-bone transition-opacity ${
            menuOpen
              ? "opacity-100 bg-gold"
              : "opacity-0 group-hover:opacity-100 hover:bg-gold-glow"
          }`}
        >
          ⋯
        </button>
        {menuOpen ? (
          <div className="absolute top-9 right-0 z-10 bg-bone border-2 border-ink shadow-hard-sm w-48 py-1 animate-fade-in-up">
            <MenuItem
              label="Rename"
              onClick={() => {
                setMenuOpen(false);
                setDraftLabel(displayName(piece));
                setRenaming(true);
              }}
            />
            <MenuItem
              label="Duplicate"
              onClick={() => {
                setMenuOpen(false);
                duplicatePiece(piece.id);
              }}
            />
            <MenuDivider />
            <MenuLabel>Mark as…</MenuLabel>
            {(["idea", "draft", "shooting", "editing", "posted", "done"] as PipelineStage[]).map(
              (stage) => (
                <MenuItem
                  key={stage}
                  label={stage}
                  active={piece.pipelineStage === stage}
                  onClick={() => {
                    setMenuOpen(false);
                    setStage(piece.id, stage);
                  }}
                />
              ),
            )}
            <MenuDivider />
            <MenuItem
              label="Delete"
              destructive
              onClick={() => {
                if (
                  confirm(
                    `Delete "${displayName(piece)}"? This cannot be undone.`,
                  )
                ) {
                  setMenuOpen(false);
                  deletePiece(piece.id);
                }
              }}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ── Public helpers (also used by AppShell + Home) ───────────────────

export function displayName(p: ContentPiece): string {
  return (
    (p.label && p.label.trim()) ||
    (p.research.topic && p.research.topic.trim()) ||
    "Untitled reel"
  );
}

// ── Stage pill ──────────────────────────────────────────────────────

const STAGE_STYLES: Record<PipelineStage, { bg: string; text: string }> = {
  idea: { bg: "bg-bone", text: "text-ink" },
  draft: { bg: "bg-gold-glow", text: "text-ink" },
  shooting: { bg: "bg-gold", text: "text-ink" },
  editing: { bg: "bg-gold-deep", text: "text-bone" },
  ready: { bg: "bg-ink", text: "text-bone" },
  posted: { bg: "bg-ink", text: "text-bone" },
  analyzing: { bg: "bg-bone", text: "text-ink" },
  done: { bg: "bg-ink", text: "text-bone" },
};

const STAGE_PREFIX: Partial<Record<PipelineStage, string>> = {
  posted: "✓ ",
};

export function StagePill({
  stage,
  compact = false,
}: {
  stage: PipelineStage;
  compact?: boolean;
}) {
  const s = STAGE_STYLES[stage];
  const prefix = STAGE_PREFIX[stage] ?? "";
  const sizeCls = compact ? "px-1.5 py-0.5 text-[9px]" : "px-2 py-1 text-[10px]";
  const lineThrough = stage === "done" ? "line-through opacity-50" : "";
  return (
    <span
      className={`${s.bg} ${s.text} ${sizeCls} ${lineThrough} font-mono uppercase tracking-widest border-2 border-ink whitespace-nowrap`}
    >
      {prefix}
      {stage}
    </span>
  );
}

// ── Menu primitives (kept inline — only used here) ──────────────────

function MenuItem({
  label,
  onClick,
  destructive = false,
  active = false,
}: {
  label: string;
  onClick: () => void;
  destructive?: boolean;
  active?: boolean;
}) {
  const cls = destructive
    ? "text-alert hover:bg-alert hover:text-bone"
    : active
      ? "bg-gold/30 text-ink hover:bg-gold"
      : "text-ink hover:bg-gold-glow";
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`block w-full text-left px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider transition-colors ${cls}`}
    >
      {label}
    </button>
  );
}

function MenuLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-3 pt-2 pb-1 font-editorial italic text-[10px] text-gold-deep tracking-wider">
      {children}
    </div>
  );
}

function MenuDivider() {
  return <div className="my-1 border-t border-ink/15" />;
}
