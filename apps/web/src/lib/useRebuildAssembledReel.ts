// v0.19 — Hoisted rebuild hook (Phase 7 §1).
//
// Returns a stable callback any component can invoke after a mutation
// that should refresh the cached `assembledReel` + `captionTrack` on
// the active piece. This lifts the closure that previously lived
// inside AssembleStep so AssetsStep (and any future caller) can
// trigger an identical rebuild from outside the assembler page.
//
// Reads the piece, profile, style, theme, and fonts FRESH from the
// store on every call so the hook stays correct across mutations
// between calls. The previous AssembleStep closure already used
// `usePieceStore.getState()` for the piece — this module extends the
// same pattern to profile/style/theme so callers don't need to
// re-derive any of that.
//
// Used by:
//   - AssembleStep's PipelineRunner onRebuild (existing behavior, hoisted)
//   - AssembleStep's auto-rebuild-on-mount-when-stale effect (Phase 7 §2)
//   - AssetsStep's upload-finished + orphan-attach handlers (Phase 7 §3)
//
// Pure wrapper: no UI, no toasts. The caller owns user feedback.
//
// Resilience: if the renderer throws (very unlikely — Phases 1–2
// invariants), the hook swallows + console.error. assembledReel is
// left unchanged so the consumer's stale-state UI still has cache to
// display, and the user's data is never lost.

import { useCallback } from "react";
import {
  computeFittedSceneTimeline,
  getColorTheme,
  getStylePreset,
  resolvePieceBodyFont,
  resolvePieceDisplayFont,
  resolvePieceStyleId,
  resolvePieceThemeId,
} from "@reelchain/shared";
import { usePieceStore } from "../store/piece.ts";
import { useProfileStore } from "../store/profile.ts";
import {
  buildAssembledHtml,
  buildLocalCaptionTrack,
} from "./renderPiece.ts";

/**
 * Hoisted v0.16 rebuild semantics — the deterministic
 * compositionRenderer + caption-track derivation, reading the latest
 * piece/profile from their stores. The returned callback is stable
 * across renders.
 */
export function useRebuildAssembledReel(): () => void {
  const setAssembledReel = usePieceStore((s) => s.setAssembledReel);
  const setCaptionTrack = usePieceStore((s) => s.setCaptionTrack);
  return useCallback(() => {
    try {
      const piece = usePieceStore.getState().piece;
      if (!piece) return;
      // Empty piece — no scenes, nothing to render. Don't write a
      // bogus assembledReel; let the consumer's empty-state UI
      // handle the case explicitly.
      if (!piece.storyboard || piece.storyboard.scenes.length === 0) return;
      const profile = useProfileStore.getState().profile;

      // Resolve visual identity using the same fallback chain
      // AssembleStep used in v0.18: piece → profile → preset default.
      // The casts mirror AssembleStep's because the resolvers come
      // from .js source whose JSDoc declares `@returns {object}`.
      const resolvedStyle = getStylePreset(
        resolvePieceStyleId(piece, profile),
      ) as unknown as {
        id: string;
        name: string;
        description: string;
        caption: Record<string, unknown>;
        animation: { entrance: string; emphasis: string };
        fonts: { display: string; body: string };
      };
      const resolvedTheme = getColorTheme(
        resolvePieceThemeId(piece, profile),
      ) as unknown as {
        id: string;
        name: string;
        description: string;
        ink: string;
        bone: string;
        accent: string;
        accentDeep: string;
        accentGlow: string;
        captionText: string;
        captionBg: string;
      };
      const displayFont = resolvePieceDisplayFont(
        piece,
        profile,
        resolvedStyle,
      ) as string;
      const bodyFont = resolvePieceBodyFont(
        piece,
        profile,
        resolvedStyle,
      ) as string;

      const html = buildAssembledHtml(
        piece,
        resolvedStyle,
        resolvedTheme,
        displayFont,
        bodyFont,
      );
      // v0.38-phase-1 (req #32) — store the reel duration on the real
      // master-footage timeline so it matches the baked player TOTAL and
      // the per-frame export (which reads this for its frame count) and
      // the pre-extracted master frame span. computeFittedSceneTimeline
      // returns the raw planned sum when there's no master / the
      // recorded length is within tolerance, so legacy pieces and the
      // existing fixtures are unaffected.
      const masterDurationSec =
        typeof piece.masterFootage?.fileMeta?.durationMs === "number"
          ? piece.masterFootage.fileMeta.durationMs / 1000
          : null;
      const { totalSec: fittedTotalSec } = computeFittedSceneTimeline(
        piece.storyboard.scenes as { durationSec: number }[],
        masterDurationSec,
      );
      const totalDurationSec =
        Number.isFinite(fittedTotalSec) && fittedTotalSec > 0
          ? fittedTotalSec
          : piece.storyboard.scenes.reduce(
              (acc, s) => acc + (Number(s.durationSec) || 0),
              0,
            );
      setAssembledReel({
        html,
        generatedAt: new Date().toISOString(),
        sceneCount: piece.storyboard.scenes.length,
        totalDurationSec,
      });
      // buildLocalCaptionTrack returns null when neither transcript
      // nor script lines exist. CaptionOverlay treats undefined and
      // null identically — we coalesce to undefined for store-shape
      // parity with AssembleStep's previous closure.
      const newTrack = buildLocalCaptionTrack(piece);
      setCaptionTrack(newTrack ?? undefined);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error(
        "[useRebuildAssembledReel] rebuild failed; leaving previous cache",
        e,
      );
    }
  }, [setAssembledReel, setCaptionTrack]);
}
