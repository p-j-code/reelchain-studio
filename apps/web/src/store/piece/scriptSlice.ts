// apps/web/src/store/piece/scriptSlice.ts
//
// v0.38-phaseD1 — extracted from the monolithic store/piece.ts.
//
// All per-piece mutations go through mutateCurrent. Direct set() is
// forbidden in this file.

import type { StateCreator } from "zustand";

import type { ScriptLine } from "@reelchain/shared";

import { mutateCurrent } from "./mutateHelpers.js";
import type { PieceStore } from "./index.js";

export interface ScriptSlice {
  setScriptLines: (lines: ScriptLine[]) => void;
  /**
   * v0.27.6 — Dismiss the staleness banner without regenerating.
   * Stamps `storyboard.seededFromScriptAt` to the current
   * `script.lastEditedAt` (or now() if that's unset). The user's
   * scene customizations are preserved as-is.
   */
  dismissScriptStoryboardStaleness: () => void;
}

export const createScriptSlice: StateCreator<
  PieceStore,
  [],
  [],
  ScriptSlice
> = (set) => ({
  setScriptLines: (lines) => {
    const totalDurationSec = lines.reduce(
      (acc, l) => acc + (l.durationSec ?? 0),
      0,
    );
    // v0.27.6 — stamp script.lastEditedAt for the storyboard
    // staleness check, and invalidate assembledReel (every
    // other piece-mutating action in this file already does
    // this; the omission here was a v0.27.4-and-earlier bug
    // where editing the script silently left the cached
    // assembled HTML running on the prior script's lines).
    const lastEditedAt = new Date().toISOString();
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        script: { lines, totalDurationSec, lastEditedAt },
        assembledReel: undefined,
      })),
    );
  },

  // v0.27.6 — "Keep as-is" path on the staleness banner.
  // Stamps seededFromScriptAt to script.lastEditedAt without
  // touching scenes. The next time setScriptLines fires, the
  // banner will reappear (because lastEditedAt advances). No
  // assembledReel invalidation here — the user is asserting
  // the script change is inconsequential and they want to
  // keep working with the current storyboard / assembled
  // output as-is.
  dismissScriptStoryboardStaleness: () =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        storyboard: {
          ...p.storyboard,
          seededFromScriptAt:
            p.script.lastEditedAt ?? new Date().toISOString(),
        },
      })),
    ),
});
