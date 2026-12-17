// apps/web/src/store/piece/assemblerSlice.ts
//
// v0.38-phaseD1 — extracted from the monolithic store/piece.ts.
//
// Assembler + captions + shot list + final reel. All actions
// funnel through mutateCurrent.
//
// What lives here
// ---------------
// - setAssembledReel: store-side cache of the rendered reel HTML.
// - Caption track operations: setCaptionTrack, patchCaptionWord,
//   patchCaptionBlock.
// - Caption template operations: setPieceCaptionTemplateId,
//   patchPieceCaptionTemplateOverrides, resetPieceCaptionOverrides,
//   setPieceRecommendedCaptionTemplateId.
// - Per-scene caption overrides: patchSceneCaptionOverrides.
// - Caption enhancements: applyCaptionEnhancements.
// - Assembler stage tracker: setAssemblerStage.
// - Shot list slug: setShotListSlug (terminal pipeline stage).

import type { StateCreator } from "zustand";

import type {
  AssemblerState,
  CaptionBlock,
  CaptionEnhancement,
  CaptionTemplate,
  CaptionTrack,
  CaptionWord,
  Scene,
  SceneCaptionOverrides,
  AssembledReel,
} from "@reelchain/shared";

import { mutateCurrent, stampScene } from "./mutateHelpers.js";
import type { PieceStore } from "./index.js";

export interface AssemblerSlice {
  setShotListSlug: (slug: string) => void;
  setAssembledReel: (reel: AssembledReel | undefined) => void;

  // ── v0.14 caption track ─────────────────────────────────────
  setCaptionTrack: (track: CaptionTrack | undefined) => void;
  patchCaptionWord: (
    blockIndex: number,
    wordIndex: number,
    patch: Partial<CaptionWord>,
  ) => void;
  patchCaptionBlock: (
    blockIndex: number,
    patch: Partial<Pick<CaptionBlock, "words">>,
  ) => void;

  // ── v0.14 caption template ──────────────────────────────────
  setPieceCaptionTemplateId: (id: string) => void;
  patchPieceCaptionTemplateOverrides: (
    patch: Partial<CaptionTemplate>,
  ) => void;
  resetPieceCaptionOverrides: () => void;
  setPieceRecommendedCaptionTemplateId: (id: string) => void;

  // ── per-scene caption overrides ─────────────────────────────
  patchSceneCaptionOverrides: (
    sceneId: string,
    patch: Partial<SceneCaptionOverrides> | null,
  ) => void;

  // ── v0.16 Phase-3 caption enhancements + stage tracker ─────
  applyCaptionEnhancements: (enhancements: CaptionEnhancement[]) => void;
  setAssemblerStage: (patch: Partial<AssemblerState>) => void;
}

export const createAssemblerSlice: StateCreator<
  PieceStore,
  [],
  [],
  AssemblerSlice
> = (set) => ({
  setShotListSlug: (slug) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        shotListSlug: slug,
        pipelineStage: "shooting",
      })),
    ),

  setAssembledReel: (reel) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        assembledReel: reel,
      })),
    ),

  // ── v0.14: caption track + caption template actions ─────
  //
  // The CaptionTrack is rebuilt from the master transcript on
  // every relevant change; mutations here exist mainly so the
  // future per-word editor can plug in cleanly. None of these
  // touch assembledReel.html — there is no bake-back path in
  // v0.14.

  setCaptionTrack: (track) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        captionTrack: track
          ? { ...track, hasPendingEdits: false }
          : undefined,
      })),
    ),

  patchCaptionWord: (blockIndex, wordIndex, patch) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        if (!p.captionTrack) return p;
        const blocks = p.captionTrack.blocks.map((b, bi) => {
          if (bi !== blockIndex) return b;
          const words = b.words.map((w, wi) =>
            wi === wordIndex ? { ...w, ...patch } : w,
          );
          return { ...b, words };
        });
        return {
          ...p,
          captionTrack: {
            ...p.captionTrack,
            blocks,
            hasPendingEdits: false, // v0.14: never gates anything
          },
        };
      }),
    ),

  patchCaptionBlock: (blockIndex, patch) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        if (!p.captionTrack) return p;
        const blocks = p.captionTrack.blocks.map((b, bi) =>
          bi === blockIndex ? { ...b, ...patch } : b,
        );
        return {
          ...p,
          captionTrack: {
            ...p.captionTrack,
            blocks,
            hasPendingEdits: false,
          },
        };
      }),
    ),

  // v0.14 — caption template actions. Mutations here are LIVE:
  // the CaptionOverlay reads the resolved template synchronously,
  // so a slider drag rerenders the overlay within 16ms.

  setPieceCaptionTemplateId: (id) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        captionTemplateId: id,
        // Selecting a fresh preset clears existing tweaks — that
        // matches the user's mental model ("I picked a new look").
        captionTemplateOverrides: undefined,
      })),
    ),

  patchPieceCaptionTemplateOverrides: (patch) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        captionTemplateOverrides: {
          ...(p.captionTemplateOverrides || {}),
          ...patch,
        },
      })),
    ),

  resetPieceCaptionOverrides: () =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        captionTemplateOverrides: undefined,
      })),
    ),

  // v0.30 (Phase 3) — persist the AI-suggested preset id. Pure
  // metadata for the soft "AI suggests" row in CaptionStudioPanel;
  // does NOT touch captionTemplateId or captionTemplateOverrides.
  // PipelineRunner.handleCompositionResult is the only caller —
  // user-driven preset selection goes through setPieceCaptionTemplateId.
  setPieceRecommendedCaptionTemplateId: (id) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        recommendedCaptionTemplateId: id,
      })),
    ),

  patchSceneCaptionOverrides: (
    sceneId: string,
    patch: Partial<SceneCaptionOverrides> | null,
  ) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        const scenes = p.storyboard.scenes.map((sc) => {
          if (sc.id !== sceneId) return sc;
          if (patch === null) {
            // Clear all overrides for this scene.
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { captionOverrides, ...rest } = sc;
            // v0.18 — user-driven (caption tweak panel). Stamp.
            return stampScene(rest as Scene);
          }
          const merged = {
            ...(sc.captionOverrides || {}),
            ...patch,
          };
          // Strip undefined keys so an "unset" override doesn't
          // linger in the JSON-persisted state.
          Object.keys(merged).forEach((k) => {
            if (merged[k as keyof typeof merged] === undefined)
              delete merged[k as keyof typeof merged];
          });
          // v0.18 — user-driven. Stamp on both the empty-merge
          // (== effective clear) and the populated-merge paths.
          return Object.keys(merged).length === 0
            ? // eslint-disable-next-line @typescript-eslint/no-unused-vars
              (() => {
                const { captionOverrides, ...rest } = sc;
                return stampScene(rest as Scene);
              })()
            : stampScene({ ...sc, captionOverrides: merged });
        });
        return {
          ...p,
          storyboard: { ...p.storyboard, scenes },
        };
      }),
    ),

  applyCaptionEnhancements: (enhancements: CaptionEnhancement[]) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        return {
          ...p,
          captionEnhancements: Array.isArray(enhancements)
            ? enhancements
            : [],
        };
      }),
    ),

  setAssemblerStage: (patch: Partial<AssemblerState>) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        const current: AssemblerState = p.assemblerState ?? {
          stage: "idle",
        };
        const next: AssemblerState = { ...current, ...patch };
        return { ...p, assemblerState: next };
      }),
    ),
});
