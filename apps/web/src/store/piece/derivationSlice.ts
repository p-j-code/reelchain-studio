// apps/web/src/store/piece/derivationSlice.ts
//
// v0.38-phaseD1 — extracted from the monolithic store/piece.ts.
//
// Renderer-format-version derivation actions:
//   - refreshPieceToV27 (v0.27.4)        — current piece, mutateCurrent
//   - upgradePieceToV29 (v0.29.0i)       — current piece, mutateCurrent
//   - bulkRederiveV26ToV27 (v0.27.6d)    — ALL pieces; bypasses
//                                          mutateCurrent legitimately
//   - setPieceVisualIdentity (v0.9)      — current piece, mutateCurrent
//
// Documented exception
// --------------------
// bulkRederiveV26ToV27 walks every piece in the pieces map and
// returns a metadata summary. It cannot route through mutateCurrent
// because mutateCurrent assumes a single current-piece target.
// Instead it calls `set((s) => ({ pieces: nextPieces, piece:
// updatedCurrent }))` directly with an explicit mirror-update
// branch that refreshes state.piece if the current piece was
// included in the redrive. Functionally equivalent in spirit to
// the by-id pattern coreSlice uses for renamePiece / setStage —
// just at "all pieces" cardinality. The smoke test's
// `set\(\s*\{` literal-object grep does NOT match this site (it
// uses `set((s) => ({...}))` functional form), so the boundary
// check stays clean.

import type { StateCreator } from "zustand";

import {
  classifyTemplate,
  generateSceneId,
  positionFromIndex,
  SCENE_TEMPLATES,
  type AssemblerState,
  type ContentPiece,
  type Scene,
  type VisualSource,
} from "@reelchain/shared";

import { mutateCurrent } from "./mutateHelpers.js";
import type { PieceStore } from "./index.js";

export interface DerivationSlice {
  /** v0.27.4 — Migrate the current piece's renderer format from v26 to v27. */
  refreshPieceToV27: () => void;
  /** v0.29.0i — Flip a single piece from v28 to v29. */
  upgradePieceToV29: () => void;
  /** v0.27.6d — Convert ALL v26 pieces in the user's library to v27.
   *  Returns metadata per converted piece. */
  bulkRederiveV26ToV27: () => Array<{
    pieceId: string;
    pieceName: string;
    oldSceneCount: number;
    newSceneCount: number;
  }>;
  /** v0.9 — Patch the piece's visual identity. */
  setPieceVisualIdentity: (
    patch: Partial<
      Pick<ContentPiece, "styleId" | "themeId" | "displayFont" | "bodyFont">
    >,
  ) => void;
}

export const createDerivationSlice: StateCreator<
  PieceStore,
  [],
  [],
  DerivationSlice
> = (set) => ({
  // ── v0.27.4 — opt-in v26 → v27 piece refresh ──────────────
  // Idempotent. Walks every scene and applies:
  //   1. ID swap for the rename pairs (bill-card → data-reveal,
  //      numbered-list → enumeration). Same prop shape, so
  //      stored cssAnimationProps round-trip cleanly. The
  //      v0.27.0 data-reveal default heroIndex=0 picks up the
  //      first row of any v26-stored bill-card lines as hero,
  //      matching the v26 receipt convention.
  //   2. Composition swap for solo + caption-card-bg /
  //      letterbox-text-bg → lower_third + master_video. The
  //      old card-as-caption-surface idiom becomes the new
  //      composition-zone-as-caption-surface idiom; the React
  //      caption overlay positions on the strip after Bug 3's
  //      selector fix.
  //   3. rendererFormatVersion → "v27".
  //
  // Stored mood / look attributes pass through. The action is
  // a pure transformation of the piece — no I/O, no async, no
  // side effects beyond the store update.
  refreshPieceToV27: () =>
    set((s) =>
      mutateCurrent(s, (p) => {
        if (p.rendererFormatVersion === "v27") {
          return p; // no-op for already-v27 pieces
        }
        const ID_MIGRATION: Record<string, string> = {
          "bill-card": "data-reveal",
          "numbered-list": "enumeration",
        };
        const migrateVs = (
          vs: VisualSource | undefined,
        ): VisualSource | undefined => {
          if (!vs) return vs;
          if (vs.kind !== "css_animation" || !vs.cssAnimationId) return vs;
          const newId = ID_MIGRATION[vs.cssAnimationId];
          return newId ? { ...vs, cssAnimationId: newId } : vs;
        };
        const migratedScenes: Scene[] = p.storyboard.scenes.map((scene) => {
          const wasCaptionCard =
            scene.composition === "solo" &&
            scene.primary?.kind === "css_animation" &&
            (scene.primary.cssAnimationId === "caption-card-bg" ||
              scene.primary.cssAnimationId === "letterbox-text-bg");
          if (wasCaptionCard) {
            // Composition swap: solo + caption-card-bg/letterbox-
            // text-bg → lower_third with master_video. Drop the
            // existing primary's css_animation props (they were
            // empty anyway — those cards have no props) and
            // clear the secondary if any was set (lower_third's
            // secondary slot is the caption strip and renders
            // empty by default; the React caption overlay paints
            // on top).
            return {
              ...scene,
              composition: "lower_third",
              primary: { kind: "master_video" },
              secondary: undefined,
            };
          }
          return {
            ...scene,
            primary: migrateVs(scene.primary) ?? scene.primary,
            secondary: migrateVs(scene.secondary),
            tertiary: migrateVs(scene.tertiary),
          };
        });
        return {
          ...p,
          rendererFormatVersion: "v27",
          storyboard: { ...p.storyboard, scenes: migratedScenes },
        };
      }),
    ),

  // v0.29.0i — Flip a single piece from v28 to v29.
  //
  // Pure transformation: rendererFormatVersion field flips,
  // nothing else. Cards stay valid because the 8 anchored card
  // definitions declare formatVersions: ["v28", "v29"]
  // (post-v0.29.0g), so v28 storyboards render cleanly on v29
  // — just the --v29-size-mult cascade and data-size emission
  // kick in. The cookbook cards (bigstat-takeover, stamp-
  // verdict, bottom-panel-*) won't appear in storyboards
  // unless the user re-derives from script; that's an optional
  // follow-up surfaced by the UI but not forced, mirroring
  // v0.29.0d's no-bulk-redrive precedent.
  //
  // Storyboard preservation pin: the action does NOT touch
  // p.storyboard.scenes. Scenes keep their existing
  // composition / cssAnimationId / cssAnimationProps; only the
  // piece-level rendererFormatVersion field flips.
  //
  // No-op for pieces already on v29 or earlier-than-v28 (the
  // only supported upgrade hop is v28 → v29). Earlier versions
  // stay on their v26→v27 / v27→v28 path; v28→v29 is the new
  // step.
  upgradePieceToV29: () =>
    set((s) =>
      mutateCurrent(s, (p) => {
        if (p.rendererFormatVersion !== "v28") return p;
        return { ...p, rendererFormatVersion: "v29" };
      }),
    ),

  // v0.27.6d — Bulk-convert every v26 piece in the library to
  // v27, re-deriving each storyboard from its script via the
  // v0.27.6a templates path.
  //
  // Pure store-side action; no API calls. The UI must confirm
  // BEFORE calling this — the action is destructive (existing
  // AI plans are cleared, scenes are wholesale-replaced).
  //
  // Returns a metadata array (one entry per converted piece)
  // for the caller to log to console.info per the spec's
  // observability requirement, and to surface in a result
  // dialog if desired.
  //
  // DOCUMENTED EXCEPTION: this action does NOT use mutateCurrent.
  // It walks ALL pieces in the map, so the single-current-piece
  // contract of mutateCurrent doesn't apply. The set() call below
  // updates the pieces map directly AND refreshes state.piece
  // when the current piece was included in the redrive — same
  // mirror-sync rule the by-id actions in coreSlice use, just at
  // "all pieces" cardinality.
  bulkRederiveV26ToV27: () => {
    const summary: Array<{
      pieceId: string;
      pieceName: string;
      oldSceneCount: number;
      newSceneCount: number;
    }> = [];

    set((s) => {
      const nextPieces: Record<string, ContentPiece> = { ...s.pieces };
      for (const pieceId of Object.keys(s.pieces)) {
        const p = s.pieces[pieceId];
        if (p.rendererFormatVersion === "v27") continue;

        const lines = p.script?.lines ?? [];
        // Re-derive scenes from the script via v0.27.6a templates.
        // Mirrors StoryboardStep's deriveScenesFromScript v27
        // path — classifyTemplate + SCENE_TEMPLATES[name].expandToScene
        // — but trimmed (no hasAssets / cycleWithAssets rotation;
        // the bulk path explicitly emits v27 so v26 fallbacks
        // are dead code here).
        const total = lines.length;
        const newScenes: Scene[] = lines.map((line, i) => {
          const position = positionFromIndex(i, total);
          const { template, inputs } = classifyTemplate(
            line.voice ?? "",
            position,
            // v0.28.0a — bulk-redrive targets v27 (this is
            // the v26 → v27 path). The v27 → v28 path lives
            // in a separate redrive action (TODO follow-up).
            // Hardcoding "v27" here keeps the byte-identical
            // contract for existing v26 → v27 redrives.
            "v27",
          );
          const editorial = SCENE_TEMPLATES[template].expandToScene(inputs);
          const scene: Scene = {
            id: generateSceneId() ?? `scene-${i}`,
            index: i + 1,
            // Legacy fields — same v0.14 back-compat as
            // deriveScenesFromScript stamps.
            treatment: "talking_head_full",
            assetKind: "talking_head",
            voice: line.voice,
            visualBrief: line.visual,
            durationSec: line.durationSec,
            composition: editorial.composition,
            primary: editorial.primary,
            ...(editorial.secondary
              ? { secondary: editorial.secondary }
              : {}),
            ...(editorial.tertiary
              ? { tertiary: editorial.tertiary }
              : {}),
            ...(editorial.mood ? { mood: editorial.mood } : {}),
            ...(editorial.captionPosition
              ? { captionPosition: editorial.captionPosition }
              : {}),
            // No planRationale — auto-derive doesn't generate
            // rationales (only the AI does). The UI's "why this
            // template" line stays hidden until the user runs
            // an AI plan.
          };
          return scene;
        });

        // Reset the assembler stage to "idle" so the user
        // explicitly re-runs Stage 1 if they want a v27 AI plan.
        // (The spec said "draft" but AssemblerStage's canonical
        // "nothing has run" value is "idle"; "draft" lives on
        // ContentPiece.pipelineStage, a different field.)
        // Existing assembler errors / timestamps are cleared
        // because they referred to the now-discarded v26 plan.
        const nextAssemblerState: AssemblerState = {
          ...(p.assemblerState ?? { stage: "idle" }),
          stage: "idle",
          lastError: undefined,
          lastErrorStage: undefined,
        };

        const nextPiece: ContentPiece = {
          ...p,
          rendererFormatVersion: "v27",
          storyboard: {
            ...p.storyboard,
            scenes: newScenes,
            // Stamp seededFromScriptAt so the v0.27.6
            // script-staleness banner doesn't trip immediately.
            seededFromScriptAt: new Date().toISOString(),
          },
          assemblerState: nextAssemblerState,
          // Drop the previously-rendered HTML — it was the v26
          // composition plan's output.
          assembledReel: undefined,
        };
        nextPieces[pieceId] = nextPiece;

        summary.push({
          pieceId,
          pieceName:
            p.label
            ?? p.research?.topic
            ?? `Piece ${pieceId.slice(0, 8)}`,
          oldSceneCount: p.storyboard?.scenes?.length ?? 0,
          newSceneCount: newScenes.length,
        });

        // Structured log per spec — one line per converted piece.
        // Helpful for spot-checking an unattended bulk run.
        // eslint-disable-next-line no-console
        console.info(
          `[v27-bulk-redrive] piece=${pieceId} scenes=${p.storyboard?.scenes?.length ?? 0} → ${newScenes.length}`,
        );
      }

      // If the CURRENT piece was just rederived, surface the
      // updated reference too — UI components reading `state.piece`
      // would otherwise show stale v26 data until the next route
      // change.
      const updatedCurrent = nextPieces[s.currentPieceId] ?? s.piece;
      return {
        pieces: nextPieces,
        piece: updatedCurrent,
      };
    });

    return summary;
  },

  // v0.9 — Patch any subset of {styleId, themeId, displayFont,
  // bodyFont}. Invalidates assembledReel so the user is prompted
  // to regenerate (the existing HTML's CSS is now wrong for the
  // new identity). Passing undefined for a key clears it back to
  // profile-default fallback.
  setPieceVisualIdentity: (
    patch: Partial<
      Pick<
        ContentPiece,
        "styleId" | "themeId" | "displayFont" | "bodyFont"
      >
    >,
  ) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        ...patch,
        assembledReel: undefined,
      })),
    ),
});
