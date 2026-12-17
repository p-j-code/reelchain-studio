// apps/web/src/store/piece/pieceFactory.ts
//
// v0.38-phaseD1 — extracted from the monolithic store/piece.ts.
//
// Two helpers that build / parametrise fresh ContentPiece values:
//
//   - newPiece(visualDefaults?) returns a brand-new piece with all
//     v0.5+ default fields set. Used by coreSlice (createPiece, reset,
//     deletePiece fallback) AND by mutateHelpers (mutateCurrent's
//     stale-pointer self-heal).
//   - visualDefaultsFromProfile(profile) snapshots the four visual-
//     identity fields a fresh piece should inherit from the profile.
//
// Why a standalone module rather than inlining inside coreSlice:
// mutateHelpers needs newPiece for its fallback branch (when
// currentPieceId is stale), AND coreSlice needs newPiece for its
// own actions. Putting newPiece in coreSlice and importing from
// mutateHelpers works, but creates an awkward "slice exports a
// non-slice value" surface. A tiny dedicated factory module keeps
// dependencies one-directional:
//
//   pieceFactory.ts (leaf)
//        ↑
//   mutateHelpers.ts (uses newPiece for the self-heal fallback)
//        ↑
//   coreSlice.ts (uses newPiece for createPiece/reset, touched via
//                 mutateHelpers for renamePiece/setStage)
//
// No slice file imports from another slice's *Slice.ts.

import { generatePieceId, type ContentPiece } from "@reelchain/shared";

/**
 * v0.9 — at-creation defaults snapshot. Returns the four visual-identity
 * fields a fresh piece should inherit from a profile (or undefined if
 * the profile has none — in which case the resolver chain falls through
 * to brutalist / gold-on-ink / Anton / Manrope at render time).
 *
 * Stored as a plain function (not a prop) so the piece store doesn't
 * need to import useProfileStore (which would create a Zustand circular
 * init in test). Caller pulls from useProfileStore.getState() and passes
 * the snapshot in.
 */
export function visualDefaultsFromProfile(profile: {
  defaultStyleId?: string;
  defaultThemeId?: string;
  defaultDisplayFont?: string;
  defaultBodyFont?: string;
}): Pick<ContentPiece, "styleId" | "themeId" | "displayFont" | "bodyFont"> {
  return {
    styleId: profile?.defaultStyleId,
    themeId: profile?.defaultThemeId,
    displayFont: profile?.defaultDisplayFont,
    bodyFont: profile?.defaultBodyFont,
  };
}

export const newPiece = (
  visualDefaults?: Pick<
    ContentPiece,
    "styleId" | "themeId" | "displayFont" | "bodyFont"
  >,
): ContentPiece => {
  const now = new Date().toISOString();
  return {
    id: generatePieceId(),
    createdAt: now,
    updatedAt: now,
    // v0.26.3 — every fresh piece gets the current renderer format.
    // v0.27.0 bumps fresh-piece default from "v26" to "v27" so newly
    // created pieces get the redesigned card visuals (Visual System
    // 1.0). Existing pieces created on v0.26.x keep their stored
    // "v26" tag — the v0.26.3→v0.27.0 user upgrade does NOT silently
    // change their rendered output. A "Refresh design" UI action
    // (planned Phase 2 follow-up) flips an individual stored piece
    // to "v27" on user request.
    //
    // v0.28.0a — bumps fresh-piece default from "v27" to "v28" so
    // newly created pieces get the in-hand overlay machinery (the
    // anchored_overlay composition + 3 variants). Existing v27
    // pieces keep their "v27" tag; bulk-redrive (v27 → v28) is the
    // only upgrade path. Same byte-identical contract as v26 → v27.
    //
    // v0.29.0d — bumps fresh-piece default from "v28" to "v29" so
    // newly created pieces get the cookbook design refresh (the 8
    // motion verbs from v0.29.0a, the status palette from v0.29.0b,
    // and the first two cookbook cards bigstat-takeover +
    // stamp-verdict from v0.29.0c). Existing v28 pieces keep their
    // "v28" tag; v0.29.0d does NOT ship a bulk-redrive (mirrors the
    // v27→v28 precedent). To convert an existing v28 piece, manually
    // flip its rendererFormatVersion and re-derive in BriefStep —
    // the v29 prompt body produces v29-aware plans.
    rendererFormatVersion: "v29",
    // v0.30 (Phase 1) — every fresh piece is born with the v2
    // caption-engine marker. Migration backfills the same flag on
    // every existing piece (see persist `migrate(fromVersion < 9)`),
    // so post-v0.30 every piece in the store carries the field. Used
    // as the structural-branch signal for the staggered-layout DOM
    // mode; see comment on ContentPiece.captionEngineV2 in
    // packages/shared/src/types.ts.
    captionEngineV2: true,
    pipelineStage: "idea",
    research: { topic: "", sources: [], synthesis: "" },
    ideation: { angles: [], selectedAngleId: null },
    brief: {
      targetDurationSec: 30,
      primaryPlatform: "instagram",
      pillarId: "",
      audienceNote: "",
      toneNote: "",
    },
    hook: { templateId: "", text: "", score: 0, scoreReady: false },
    script: { lines: [], totalDurationSec: 0 },
    storyboard: { scenes: [] },
    // v0.9 — visual-identity inheritance from profile. Empty object
    // spreads cleanly when no profile defaults are set.
    ...(visualDefaults ?? {}),
  };
};
