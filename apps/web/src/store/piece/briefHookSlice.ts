// apps/web/src/store/piece/briefHookSlice.ts
//
// v0.38-phaseD1 — extracted from the monolithic store/piece.ts.
//
// All per-piece mutations go through mutateCurrent. Direct set() is
// forbidden in this file.

import type { StateCreator } from "zustand";

import type { ContentPiece } from "@reelchain/shared";

import { mutateCurrent } from "./mutateHelpers.js";
import type { PieceStore } from "./index.js";

export interface BriefHookSlice {
  patchBrief: (b: Partial<ContentPiece["brief"]>) => void;
  patchHook: (h: Partial<ContentPiece["hook"]>) => void;
}

export const createBriefHookSlice: StateCreator<
  PieceStore,
  [],
  [],
  BriefHookSlice
> = (set) => ({
  patchBrief: (b) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        brief: { ...p.brief, ...b },
      })),
    ),

  patchHook: (h) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        hook: { ...p.hook, ...h },
      })),
    ),
});
