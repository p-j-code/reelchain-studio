// apps/web/src/store/piece/index.ts
//
// v0.38-phaseD1 — composition root for the previously monolithic
// store/piece.ts. The single `create<PieceStore>()(persist(...))`
// call lives here; all action bodies are imported as slice
// creators from the per-concern *Slice.ts files.
//
// Boot order — load-bearing
// -------------------------
// migrateLegacyPieceStore() runs at module load BEFORE create().
// This is the v0.4 → v0.5 cross-key migration (it moves data
// from the old single-piece localStorage key to the new pieces-
// map key). It must run before Zustand reads the new key,
// otherwise the persist middleware sees an empty store and the
// user's data appears lost until they restart. Same module-load
// side effect as the pre-phaseD1 file (line 112 there).
//
// Persist config — verbatim
// -------------------------
// All four persist keys (name, version, partialize, migrate,
// merge, storage) shipped pre-phaseD1 are preserved here byte-
// for-byte. The vault backup writer and v0.4-key migration both
// depend on these being stable; changing them is a separate
// follow-up requiring its own version bump.

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { migrateLegacyPieceStore } from "../migrate.js";

import {
  PIECES_STORE_VERSION,
  createCoreSlice,
  type CoreSlice,
} from "./coreSlice.js";
import { createResearchSlice, type ResearchSlice } from "./researchSlice.js";
import {
  createBriefHookSlice,
  type BriefHookSlice,
} from "./briefHookSlice.js";
import { createScriptSlice, type ScriptSlice } from "./scriptSlice.js";
import {
  createStoryboardSlice,
  type StoryboardSlice,
} from "./storyboardSlice.js";
import { createAssetsSlice, type AssetsSlice } from "./assetsSlice.js";
import {
  createAssemblerSlice,
  type AssemblerSlice,
} from "./assemblerSlice.js";
import {
  createDerivationSlice,
  type DerivationSlice,
} from "./derivationSlice.js";
import {
  mergeStoreState,
  runStoreMigration,
} from "./migrationCallback.js";

/** Composed store type. Each slice contributes its surface; the
 *  intersection is what every action body sees as `s` inside set()
 *  and what consumer components see via usePieceStore.
 *
 *  Type-only export — at runtime there is no `PieceStore` value,
 *  just `usePieceStore` (the hook). Other slice files import this
 *  type via `import type { PieceStore } from "./index.js"`. Since
 *  the imports are erased at compile time, no runtime circular
 *  dependency is created between this file and the slice files. */
export type PieceStore =
  & CoreSlice
  & ResearchSlice
  & BriefHookSlice
  & ScriptSlice
  & StoryboardSlice
  & AssetsSlice
  & AssemblerSlice
  & DerivationSlice;

// Run the v0.4 → v0.5 cross-key migration BEFORE Zustand reads
// localStorage. This is a side effect at module load — the import
// order matters: any file that imports this module triggers it.
// Idempotent and safe.
migrateLegacyPieceStore();

export const usePieceStore = create<PieceStore>()(
  persist(
    (...args) => ({
      ...createCoreSlice(...args),
      ...createResearchSlice(...args),
      ...createBriefHookSlice(...args),
      ...createScriptSlice(...args),
      ...createStoryboardSlice(...args),
      ...createAssetsSlice(...args),
      ...createAssemblerSlice(...args),
      ...createDerivationSlice(...args),
    }),
    {
      name: "reelchain.pieces.v1",
      storage: createJSONStorage(() => localStorage),
      // v0.14: bumped from implicit 0 → 1 for CaptionTemplate rollout.
      // v0.15: bumped 1 → 2 for the (Composition × VisualSource) data
      // model. The migrate hook below runs migratePieceScenesToV15 on
      // every persisted piece, populating scene.composition + primary
      // (+ secondary / tertiary as needed) from each scene's legacy
      // treatment + assetSlots. Idempotent; safe to re-run.
      // v0.16: bumped 2 → 3 for the Phase-3 AssemblerState default.
      // Existing pieces with assembledReel get { stage: "ready" };
      // pieces without get { stage: "idle" }. Idempotent.
      // v0.17: bumped 3 → 4 for the Phase-4 master-change machinery.
      // Adds autoDerivePolicy = "auto" to every piece if absent. Does
      // NOT touch pendingMasterChange (undefined on existing pieces;
      // populated on next re-transcribe) or orphanedAssets (no
      // historical orphans to backfill). Idempotent.
      // v0.18: bumped 4 → 5 for the Phase-5 polish pass. Purely
      // additive: existing scenes get no `lastEditedAt`, existing
      // pieces get no `diffThresholds`, existing AssemblerStates
      // get no `progress` — the next auto-derivation populates it.
      //
      // v0.25: bumped 5 → 6 for Phase 13's caption preset-default
      // refresh. See migrationCallback.ts for the fromVersion<6 logic.
      // v0.25.21: bumped 6 → 7 for Phase 2d's caption-scale migration.
      // v0.26.3: bumped 7 → 8 to backfill rendererFormatVersion =
      // "v26" on every existing piece.
      // v0.30 (Phase 1): bumped 8 → 9 for the caption engine v2
      // marker. See migrationCallback.ts for the fromVersion<9 logic.
      //
      // v0.36 Phase B1: the literal is also exported as
      // PIECES_STORE_VERSION (single source of truth lives in
      // coreSlice.ts).
      version: PIECES_STORE_VERSION,
      // Persist the source of truth only. The `piece` mirror is
      // rebuilt by `merge` below from pieces[currentPieceId].
      partialize: (s) => ({
        pieces: s.pieces,
        currentPieceId: s.currentPieceId,
      }),
      migrate: runStoreMigration,
      merge: mergeStoreState,
    },
  ),
);
