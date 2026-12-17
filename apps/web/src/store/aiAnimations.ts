// apps/web/src/store/aiAnimations.ts
//
// v0.32 Phase A1 — AI animations zustand store.
// v0.32 Phase A7 — added updateDefault + usedIds (additive — no
// behaviour change to A1 callers).
//
// Holds AI-generated CSS animation definitions (AiCssAnimationV1
// records). These are functionally indistinguishable from the
// hand-authored CssAnimationDef cards once Phase A1's adapter
// (packages/shared/src/render/aiAnimationAdapter.ts) wraps them —
// the renderer's getCssAnimation() returns the adapted def for
// any id beginning with "ai_", so AI cards flow through the same
// data-anim-id / inlined-<style> / pane-emission pipeline as
// built-ins.
//
// This store IS the source of truth. The shared package's runtime
// registry (packages/shared/src/render/aiAnimationsRegistry.ts) is
// a MIRROR: apps/web/src/main.tsx subscribes here, adapts every
// entry, and publishes the resulting map via setAiAnimations() on
// every state change. The renderer never imports zustand — the
// indirection keeps @reelchain/shared zustand-free, which matters
// for the export-worker (which links shared but not the web app).
//
// What this store does NOT do (yet):
//   - Sanitise inputs. The Phase A3 sanitiser is THE security
//     boundary; until A3 ships, `add()` trusts its caller. Today
//     the only writer is the dev-DevTools paste flow, which is
//     trusted. Phase A4's "✨ Generate" button MUST route through
//     the sanitiser before invoking `add()`.
//   - Validate against AiCssAnimationV1 at runtime. Phase A3 wraps
//     a zod (or zod-equivalent) validator around `add()`. The
//     TypeScript type is the only gate today.
//   - Track generation history / favourites / hide-list semantics.
//     Phase A4 / A7 layer those over the store; A1 keeps it bare.
//
// Persistence: localStorage under reelchain.aiAnimations.v1, version
// 1. The migrate hook is a stub — future contract versions add
// fromVersion < N branches here, matching usePieceStore's pattern.
// Stays empty on first launch; existing tests that snapshot the
// localStorage key set should NOT see this new key appear unless
// they explicitly write to this store.

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { AiCssAnimationV1, ContentPiece } from "@reelchain/shared";

/** v0.32 Phase A7 — minimal slice of usePieceStore that `usedIds`
 *  needs. Defined as a structural type (not an import) so the store
 *  remains decoupled from the piece store implementation; either
 *  store could move under the other without a circular dep. The
 *  library page passes `usePieceStore.getState()` straight in. */
export interface PieceStateSlice {
  pieces: Record<string, ContentPiece>;
}

/** v0.32 Phase A7 — one piece reference for usedIds() output. */
export interface PieceUsageRef {
  pieceId: string;
  pieceTitle: string;
}

interface AiAnimationsState {
  /** Keyed by id (which already begins with "ai_"). */
  animations: Record<string, AiCssAnimationV1>;

  /** Add or replace. Caller is responsible for sanitisation
   *  (which lands in Phase A3 — this store is the bare data layer). */
  add: (def: AiCssAnimationV1) => void;

  /** Remove by id. No-op if absent. */
  remove: (id: string) => void;

  /** Rename (label only — id is immutable). */
  rename: (id: string, newLabel: string) => void;

  /** v0.32 Phase A7 — Replace the default props for an animation.
   *  Used by the "save current props as default" affordance in
   *  SceneCard. No-op if `id` is missing. Callers are responsible
   *  for ensuring `newDefault` satisfies the animation's
   *  `props.schema`; this store does not re-validate (matches the
   *  trust model of `add`). */
  updateDefault: (id: string, newDefault: Record<string, unknown>) => void;

  /** Lookup; returns null if absent. */
  get: (id: string) => AiCssAnimationV1 | null;

  /** All animations as an array, stable iteration order. */
  list: () => AiCssAnimationV1[];

  /** v0.32 Phase A7 — Which pieces reference each AI animation?
   *  Pure read across the piece store. Returns a Map keyed by
   *  animation id; entries with zero references are EXCLUDED (the
   *  library page renders "Not currently used" for animations
   *  whose id is missing from the map).
   *
   *  Dedup semantics: an animation used twice in one piece (e.g.
   *  same id on both primary and secondary, or across two scenes)
   *  shows the piece ONCE. Pieces are sorted by displayed title
   *  (case-insensitive) for stable rendering.
   *
   *  The caller supplies the piece state slice so the AI store
   *  doesn't import the piece store — keeping the two stores
   *  decoupled is the same architectural principle that keeps the
   *  shared package zustand-free. */
  usedIds: (pieces: PieceStateSlice) => Map<string, PieceUsageRef[]>;
}

/** v0.36 Phase B1 — Exported persist version, mirrored on line 218
 *  below in the persist config. The vault backup writer reads this
 *  to stamp manifest.client.aiAnimationsStoreVersion. Keep in sync
 *  with the `version: N` literal below; the const + the literal are
 *  redundant only until the next refactor — at which point the
 *  literal references the const. */
export const AI_ANIMATIONS_STORE_VERSION = 1 as const;

export const useAiAnimationsStore = create<AiAnimationsState>()(
  persist(
    (set, get) => ({
      animations: {},

      add: (def) =>
        set((s) => ({
          animations: { ...s.animations, [def.id]: def },
        })),

      remove: (id) =>
        set((s) => {
          if (!(id in s.animations)) return s;
          const next = { ...s.animations };
          delete next[id];
          return { animations: next };
        }),

      rename: (id, newLabel) =>
        set((s) => {
          const existing = s.animations[id];
          if (!existing) return s;
          return {
            animations: {
              ...s.animations,
              [id]: { ...existing, label: newLabel },
            },
          };
        }),

      updateDefault: (id, newDefault) =>
        set((s) => {
          const existing = s.animations[id];
          if (!existing) return s;
          return {
            animations: {
              ...s.animations,
              [id]: {
                ...existing,
                props: {
                  ...existing.props,
                  default: newDefault,
                },
              },
            },
          };
        }),

      get: (id) => get().animations[id] ?? null,

      list: () => Object.values(get().animations),

      usedIds: (pieceState) => {
        const result = new Map<string, PieceUsageRef[]>();
        // Track which (animId, pieceId) pairs we've already
        // counted, so two uses of the same animation in one piece
        // collapse to a single piece reference.
        const seen = new Set<string>();

        for (const pieceId of Object.keys(pieceState.pieces)) {
          const piece = pieceState.pieces[pieceId];
          const scenes = piece?.storyboard?.scenes ?? [];
          // Piece label fallback chain mirrors PieceCard.displayName:
          // explicit label → research topic → "Untitled". Avoid
          // depending on displayName() to keep this store free of
          // React/component imports.
          const title =
            (typeof piece.label === "string" && piece.label.trim()) ||
            (typeof piece.research?.topic === "string" &&
              piece.research.topic.trim()) ||
            "Untitled";

          for (const scene of scenes) {
            const panes = [scene.primary, scene.secondary, scene.tertiary];
            for (const pane of panes) {
              const animId = pane?.cssAnimationId;
              if (!animId || !animId.startsWith("ai_")) continue;
              const seenKey = `${animId}::${pieceId}`;
              if (seen.has(seenKey)) continue;
              seen.add(seenKey);

              const list = result.get(animId) ?? [];
              list.push({ pieceId, pieceTitle: title });
              result.set(animId, list);
            }
          }
        }

        // Sort each per-animation list by title (case-insensitive)
        // for stable UI rendering. Stable inputs → stable output.
        for (const refs of result.values()) {
          refs.sort((a, b) =>
            a.pieceTitle.localeCompare(b.pieceTitle, undefined, {
              sensitivity: "base",
            }),
          );
        }

        return result;
      },
    }),
    {
      // The `.v1` suffix mirrors useProfileStore + useCardSettingsStore.
      // Persist version is independent of the AiCssAnimationV1
      // schemaVersion — the latter governs the on-disk SHAPE of each
      // stored animation; this number governs the persisted STORE
      // shape (e.g. if the store ever grows a `favorites: string[]`
      // field, that's a version bump here, not a contract bump).
      name: "reelchain.aiAnimations.v1",
      storage: createJSONStorage(() => localStorage),
      // v0.36 Phase B1: the literal is also exported as
      // AI_ANIMATIONS_STORE_VERSION above (single source of truth).
      version: AI_ANIMATIONS_STORE_VERSION,
      // Only persist the data field. Actions are recreated on hydrate.
      partialize: (s) => ({ animations: s.animations }),
      // Migrate stub. Version 1 is the only shape today, so this is
      // an identity function. When the store shape evolves (e.g. v2
      // adds `favorites: string[]`), add a `fromVersion < 2` branch
      // here mirroring the usePieceStore migrate pattern. Returning
      // the input unchanged is correct for fromVersion === 1.
      migrate: (persistedUnknown, _fromVersion) => {
        // (Future migration branches go here.)
        return persistedUnknown;
      },
    },
  ),
);
