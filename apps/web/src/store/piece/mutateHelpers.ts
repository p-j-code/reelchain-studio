// apps/web/src/store/piece/mutateHelpers.ts
//
// v0.38-phaseD1 — extracted from the monolithic store/piece.ts.
//
// THE INVARIANT: every per-piece mutation in every slice goes
// through mutateCurrent. This is what keeps pieces[currentPieceId]
// and the `piece` mirror in lockstep across every set() call. The
// mirror exists so step components can call
// usePieceStore((s) => s.piece) without needing to know the multi-
// piece structure. Every action that updates pieces[id] also
// updates `piece` in the same set() so they never diverge.
//
// Signature note: this is the ACTUAL signature shipped in pre-
// phaseD1 piece.ts (not the alternate spec-template form that
// passes (set, get, mutator) and returns void). The action wraps
// the call:
//
//   setTopic: (topic) =>
//     set((s) => mutateCurrent(s, (p) => ({
//       ...p, research: { ...p.research, topic },
//     }))),
//
// Why this form: each action site receives Zustand's functional
// `set` and forwards its `s` snapshot into mutateCurrent. The
// helper returns a Partial<PieceStore> and Zustand applies it as
// the next state. This is a load-bearing detail of the original
// store and changing it would force rewrites of every action body.
//
// Self-healing fallback: if `currentPieceId` is stale (impossible
// in normal flow — PieceLoader gates step routes behind a valid
// piece — but defensive against a brief gap during piece
// switching), mutateCurrent creates a fresh piece via newPiece()
// and writes BOTH the new piece AND a corrected currentPieceId.
// This is the v0.4-era safety net; pre-phaseD1 piece.ts shipped it
// and removing it would be a behaviour change.

import type { ContentPiece, Scene } from "@reelchain/shared";

import { newPiece } from "./pieceFactory.js";
import type { PieceStore } from "./index.js";

/**
 * Helper for actions that mutate the CURRENT piece. Updates both the
 * `pieces` map and the `piece` mirror in one set() call so they stay
 * synced. If there is no current piece (impossible in normal flow,
 * but safe), falls back to creating one on the fly.
 */
export function mutateCurrent(
  s: PieceStore,
  fn: (p: ContentPiece) => ContentPiece,
): Partial<PieceStore> {
  const id = s.currentPieceId;
  // Defensive: if currentPieceId is stale, fall through to fresh.
  const current = s.pieces[id] ?? newPiece();
  const updated = touched(fn(current));
  return {
    pieces: { ...s.pieces, [updated.id]: updated },
    piece: updated,
    currentPieceId: updated.id,
  };
}

/** `touched` bumps updatedAt — useful for "saved 2s ago" UX.
 *  Used by mutateCurrent (every per-piece mutation) and by
 *  coreSlice's renamePiece / setStage (which update a piece by id
 *  rather than the current piece). */
export function touched(p: ContentPiece): ContentPiece {
  return { ...p, updatedAt: new Date().toISOString() };
}

/**
 * v0.18 — Stamp a scene as user-edited. Centralized so user-driven
 * scene mutations (composition picker, pane patches, caption
 * tweaks, etc.) all read the same timestamp shape, and so the
 * stamp call site can be audited in one place.
 *
 * Distinct from system-driven mutations (orchestrator merge,
 * applyCompositionPlan, applyAssetPrompts, applyCaptionEnhancements,
 * applyTranscriptToScenes) which deliberately do NOT stamp — they
 * preserve whatever lastEditedAt the scene already had so
 * hasManualEditsSince() correctly defers to genuine user intent.
 */
export function stampScene(sc: Scene): Scene {
  return { ...sc, lastEditedAt: new Date().toISOString() };
}
