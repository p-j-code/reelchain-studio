// Creator profile store.
//
// Persists once across all reels — the user does the Q&A wizard ONE time,
// and every future reel uses these defaults. Editable from /profile any
// time.
//
// Separate from usePieceStore intentionally: piece state is per-reel,
// profile state is per-creator. Keeping them separate means clearing a
// piece doesn't blow away the profile.

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { CreatorProfile, Platform } from "@reelchain/shared";

interface ProfileStore {
  profile: CreatorProfile;
  patchProfile: (p: Partial<CreatorProfile>) => void;
  completeSetup: () => void;
  reset: () => void;
  isSetUp: () => boolean;
}

const emptyProfile = (): CreatorProfile => ({
  nicheId: "",
  subNicheId: "",
  audienceNote: "",
  voiceId: "",
  voiceNote: "",
  goalId: "",
  languageId: "",
  platformId: "instagram" as Platform,
  setupCompletedAt: null,
});

export const useProfileStore = create<ProfileStore>()(
  persist(
    (set, get) => ({
      profile: emptyProfile(),

      patchProfile: (p) =>
        set((s) => ({ profile: { ...s.profile, ...p } })),

      completeSetup: () =>
        set((s) => ({
          profile: {
            ...s.profile,
            setupCompletedAt: new Date().toISOString(),
          },
        })),

      reset: () => set({ profile: emptyProfile() }),

      isSetUp: () => {
        const p = get().profile;
        return !!p.setupCompletedAt && !!p.nicheId;
      },
    }),
    {
      name: "reelchain.profile.v1",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ profile: s.profile }),
    },
  ),
);
