// apps/web/src/store/piece/coreSlice.ts
//
// v0.38-phaseD1 — extracted from the monolithic store/piece.ts.
//
// Owns the multi-piece structural surface:
//   - state: pieces map, currentPieceId pointer, derived piece mirror
//   - cross-piece actions: selectPiece, createPiece, duplicatePiece,
//     deletePiece, renamePiece, setStage, reset
//
// This slice is the ONE place direct set({ ... }) calls are
// legitimate. Every action here operates on the pieces map
// STRUCTURE (adding/removing entries, switching pointers) rather
// than on a single piece's contents — mutateCurrent is the wrong
// tool for those operations because the helper assumes one current
// piece and updates the mirror with it. Pieces-map ops by-id can't
// route through mutateCurrent; they go through set() directly with
// explicit mirror-update branches that check currentPieceId.
//
// Two by-id actions (renamePiece, setStage) inline the
// mirror-sync logic with a defensive `s.currentPieceId === id`
// guard. The pre-phaseD1 file used this exact pattern; no
// mutateById helper exists in the actual code, so none is
// introduced here (introducing one would diverge from "verbatim
// move" and risk behaviour drift in the by-id branches).
//
// Also re-homes the library-side selectors and the version
// constant so consumers of `store/piece.ts` keep their existing
// imports working (the shim file re-exports these).

import type { StateCreator } from "zustand";

import {
  generatePieceId,
  type ContentPiece,
  type PipelineStage,
} from "@reelchain/shared";
import { deleteAllForPiece } from "../../lib/blobStore.js";
import { useProfileStore } from "../profile.js";

import { newPiece, visualDefaultsFromProfile } from "./pieceFactory.js";
import { touched } from "./mutateHelpers.js";
import type { PieceStore } from "./index.js";

// ─── Slice interface ───────────────────────────────────────────────

export interface CoreSlice {
  // ── State ──────────────────────────────────────────────────────
  pieces: Record<string, ContentPiece>;
  currentPieceId: string;
  /** Mirror of pieces[currentPieceId]. Always in sync; do not write directly. */
  piece: ContentPiece;

  // ── Cross-piece actions ────────────────────────────────────────
  /** Switch which piece is current. No-op if id doesn't exist. */
  selectPiece: (id: string) => void;
  /** Create a fresh empty piece, make it current. Returns the new id. */
  createPiece: () => string;
  /** Deep-clone a piece with a fresh id and "(copy)" label suffix. Returns new id. */
  duplicatePiece: (sourceId: string) => string | null;
  /** Hard delete. If it was current, switches to most-recent or creates a fresh one.
   *  Also fire-and-forget cleans up any IndexedDB blobs for this piece. */
  deletePiece: (id: string) => void;
  /** Set the user-facing label (overrides research.topic in the library). */
  renamePiece: (id: string, label: string) => void;
  /** Manual pipeline stage override (used by ⋯ menu actions in the library). */
  setStage: (id: string, stage: PipelineStage) => void;
  /** Resets the CURRENT piece to a blank one (preserves the id slot). */
  reset: () => void;
}

// ─── Constants & selectors (re-exported through piece.ts shim) ─────

/** v0.36 Phase B1 — Exported persist version, mirrored in the
 *  persist config below in migrationCallback.ts. The vault backup
 *  writer reads this to stamp manifest.client.piecesStoreVersion;
 *  future restorers consult it when deciding whether to run the
 *  store's migrate function on a restored piece.json payload. Keep
 *  this in sync with the literal in `version: N` below — if they
 *  drift, the manifest lies.
 *  v10: adds parentAssetId (VisualSource), sfx (ContentPiece), outTransition (Scene). */
export const PIECES_STORE_VERSION = 10 as const;

/** Most-recently-updated piece in the map, or undefined if empty.
 *  Shared between deletePiece (next-piece fallback) and the persist
 *  merge callback (healing a stale currentPieceId pointer). */
export function mostRecentlyUpdated(
  pieces: Record<string, ContentPiece>,
): ContentPiece | undefined {
  const list = Object.values(pieces);
  if (list.length === 0) return undefined;
  return list.reduce((acc, p) => (p.updatedAt > acc.updatedAt ? p : acc));
}

/** Sorted-by-updatedAt list, freshest first. Use in library + home. */
export function sortPiecesByRecency(
  pieces: Record<string, ContentPiece>,
): ContentPiece[] {
  return Object.values(pieces).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
}

/**
 * Pick the best route to deep-link into for a given piece, based on
 * how far the user has progressed. Used when clicking a library card —
 * sends the user back to where they left off, not always to research.
 */
export function deepLinkPath(piece: ContentPiece): string {
  const base = `/piece/${piece.id}`;
  if (piece.shotListSlug) return `${base}/shotlist`;
  if (piece.storyboard.scenes.length > 0) return `${base}/storyboard`;
  if (piece.script.lines.length > 0) return `${base}/script`;
  if (piece.hook.text) return `${base}/hook`;
  if (piece.brief.pillarId) return `${base}/brief`;
  if (piece.ideation.selectedAngleId) return `${base}/ideation`;
  if (piece.ideation.angles.length > 0) return `${base}/ideation`;
  return `${base}/research`;
}

// ─── Slice creator ─────────────────────────────────────────────────

export const createCoreSlice: StateCreator<
  PieceStore,
  [],
  [],
  CoreSlice
> = (set, get) => {
  // Placeholder for the `piece` mirror when no piece is selected.
  // Step routes are gated by PieceLoader so this is never user-visible.
  const placeholder = newPiece();

  return {
    pieces: {},
    currentPieceId: "",
    piece: placeholder,

    selectPiece: (id) => {
      const target = get().pieces[id];
      if (!target) return; // silent no-op on stale id
      set({ currentPieceId: id, piece: target });
    },

    createPiece: () => {
      // v0.9 — inherit visual identity defaults from the creator
      // profile. profile store has no inverse import so this is a
      // clean one-way read at creation time. If the profile happens
      // to be reset between two createPiece() calls, the second
      // piece picks up the new defaults — this matches user intent.
      const profile = useProfileStore.getState().profile;
      const visualDefaults = visualDefaultsFromProfile(profile);
      const fresh = newPiece(visualDefaults);
      set((s) => ({
        pieces: { ...s.pieces, [fresh.id]: fresh },
        currentPieceId: fresh.id,
        piece: fresh,
      }));
      return fresh.id;
    },

    duplicatePiece: (sourceId) => {
      const source = get().pieces[sourceId];
      if (!source) return null;
      const now = new Date().toISOString();
      // Build a derived label: prefer the source label, fall back to
      // research topic. Cap at 50 chars to keep "(copy)" readable.
      const baseName = (source.label ?? source.research.topic ?? "Untitled")
        .slice(0, 50)
        .trim();
      const copy: ContentPiece = {
        ...structuredClone(source),
        id: generatePieceId(),
        createdAt: now,
        updatedAt: now,
        // Shot-list slug is per-piece; cloning would conflict on share.
        shotListSlug: undefined,
        // v0.6: drop blob references — the new piece's id won't match
        // the IndexedDB key prefix, so the refs would be dangling.
        // The user re-uploads in the copy. Cleaner than blob-copying
        // (which would double storage) and matches "copy is a fresh
        // template" mental model.
        masterFootage: undefined,
        assembledReel: undefined,
        label: `${baseName} (copy)`,
      };
      // Strip per-scene asset slot fileRefs too (same dangling-key reason).
      copy.storyboard = {
        scenes: copy.storyboard.scenes.map((sc) => ({
          ...sc,
          assetSlots: sc.assetSlots?.map((sl) => ({
            ...sl,
            fileRef: undefined,
            fileMeta: undefined,
          })),
        })),
      };
      set((s) => ({
        pieces: { ...s.pieces, [copy.id]: copy },
        currentPieceId: copy.id,
        piece: copy,
      }));
      return copy.id;
    },

    deletePiece: (id) => {
      // Fire-and-forget IndexedDB cleanup. We don't await because:
      //   1. Errors here shouldn't block UI state changes
      //   2. Orphaned blobs are leakage (cosmetic), not breakage
      //   3. The user shouldn't wait on disk I/O for a delete click
      // The .catch swallow keeps unhandled rejections out of devtools.
      deleteAllForPiece(id).catch(() => {
        /* swallowed — orphan blobs are recoverable via DevTools */
      });

      set((s) => {
        if (!s.pieces[id]) return s;
        const { [id]: _drop, ...rest } = s.pieces;
        void _drop;

        // If we just nuked the current piece, fall back to the most
        // recently updated remaining piece. If nothing remains, leave
        // currentPieceId empty — callers (Home, Pieces) handle that.
        if (s.currentPieceId === id) {
          const next = mostRecentlyUpdated(rest);
          return {
            pieces: rest,
            currentPieceId: next?.id ?? "",
            piece: next ?? newPiece(),
          };
        }
        return { pieces: rest };
      });
    },

    renamePiece: (id, label) => {
      set((s) => {
        const target = s.pieces[id];
        if (!target) return s;
        const updated = touched({ ...target, label });
        return {
          pieces: { ...s.pieces, [id]: updated },
          // Keep mirror in sync if we renamed the current piece.
          piece: s.currentPieceId === id ? updated : s.piece,
        };
      });
    },

    setStage: (id, stage) => {
      set((s) => {
        const target = s.pieces[id];
        if (!target) return s;
        const updated = touched({ ...target, pipelineStage: stage });
        return {
          pieces: { ...s.pieces, [id]: updated },
          piece: s.currentPieceId === id ? updated : s.piece,
        };
      });
    },

    reset: () =>
      set((s) => {
        // v0.4 semantics: blow away the current piece and create a
        // fresh blank one. In v0.5, prefer createPiece() — but kept
        // for backward-compat in case any step uses reset().
        const fresh = newPiece();
        const { [s.currentPieceId]: _drop, ...rest } = s.pieces;
        void _drop;
        return {
          pieces: { ...rest, [fresh.id]: fresh },
          currentPieceId: fresh.id,
          piece: fresh,
        };
      }),
  };
};
