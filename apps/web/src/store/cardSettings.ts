// apps/web/src/store/cardSettings.ts
//
// v0.29.0k — User-managed card visibility settings.
//
// Holds the creator-level set of card ids the user has chosen to
// hide from the css_animation picker. The picker filter consults
// `hiddenCardIds` after the format-correctness gates (formatVersions
// / deprecated / minFormatVersion) and before active-card escape, so
// hidden cards disappear from the new-scene flow but stay visible on
// scenes that already reference them (active-card escape preserves
// edit access).
//
// Scoping: per-creator, not per-piece. Mirrors useProfileStore — the
// hide list is a creator preference ("I don't use bill-card on this
// channel"), not a per-reel decision. Future per-piece overrides can
// layer on top without breaking this store's contract.
//
// Persisted under a dedicated localStorage key so a piece-store
// reset doesn't clobber the user's visibility prefs.

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

interface CardSettingsStore {
  /** Card ids the user has explicitly hidden. Stored as a string
   *  array for serialization simplicity (Set isn't JSON-friendly
   *  without a custom partializer). */
  hiddenCardIds: string[];
  /** Add a card id to the hide list. Idempotent. */
  hideCard: (id: string) => void;
  /** Remove a card id from the hide list. Idempotent. */
  showCard: (id: string) => void;
  /** Selector — true iff the id is currently hidden. */
  isHidden: (id: string) => boolean;
  /** Clear all hides. Surfaced via the modal's "Reset to all
   *  visible" affordance. */
  reset: () => void;
}

export const useCardSettingsStore = create<CardSettingsStore>()(
  persist(
    (set, get) => ({
      hiddenCardIds: [],

      hideCard: (id) =>
        set((s) => ({
          hiddenCardIds: s.hiddenCardIds.includes(id)
            ? s.hiddenCardIds
            : [...s.hiddenCardIds, id],
        })),

      showCard: (id) =>
        set((s) => ({
          hiddenCardIds: s.hiddenCardIds.filter((x) => x !== id),
        })),

      isHidden: (id) => get().hiddenCardIds.includes(id),

      reset: () => set({ hiddenCardIds: [] }),
    }),
    {
      // The `.v1` suffix mirrors useProfileStore — leaves room for a
      // future migration if the hide-list shape ever needs to grow
      // (e.g. per-piece overrides, per-category bulk toggles).
      name: "reelchain.cardSettings.v1",
      storage: createJSONStorage(() => localStorage),
      // Only persist the hide list — actions are recreated on hydrate.
      partialize: (s) => ({ hiddenCardIds: s.hiddenCardIds }),
    },
  ),
);
