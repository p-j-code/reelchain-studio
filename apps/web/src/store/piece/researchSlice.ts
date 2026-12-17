// apps/web/src/store/piece/researchSlice.ts
//
// v0.38-phaseD1 — extracted from the monolithic store/piece.ts.
//
// All per-piece mutations go through mutateCurrent. Direct set() is
// forbidden in this file.

import type { StateCreator } from "zustand";

import type { IdeaAngle } from "@reelchain/shared";

import { mutateCurrent } from "./mutateHelpers.js";
import type { PieceStore } from "./index.js";

export interface ResearchSlice {
  setTopic: (topic: string) => void;
  setSynthesis: (synthesis: string) => void;
  setAngles: (angles: IdeaAngle[]) => void;
  selectAngle: (angleId: string) => void;
}

export const createResearchSlice: StateCreator<
  PieceStore,
  [],
  [],
  ResearchSlice
> = (set) => ({
  setTopic: (topic) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        research: { ...p.research, topic },
      })),
    ),

  setSynthesis: (synthesis) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        research: { ...p.research, synthesis },
      })),
    ),

  setAngles: (angles) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        ideation: { ...p.ideation, angles },
      })),
    ),

  selectAngle: (angleId) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        ideation: { ...p.ideation, selectedAngleId: angleId },
        // Auto-advance pipeline stage on first angle select.
        pipelineStage: p.pipelineStage === "idea" ? "draft" : p.pipelineStage,
      })),
    ),
});
