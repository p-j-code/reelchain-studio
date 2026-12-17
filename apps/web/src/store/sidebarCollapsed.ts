// apps/web/src/store/sidebarCollapsed.ts
//
// v0.29.0m — User-managed sidebar collapse state.
//
// Holds a single boolean — whether the AppShell's left Stepper
// sidebar is in compact (icon-only, 56px) or full (260px, label-
// visible) mode. AppShell reads `collapsed` to swap the grid
// template; the toggle button (rendered above the Stepper inside
// AppShell on `lg:`+) calls `toggle()` to flip between the two.
//
// Why a Zustand store rather than raw localStorage:
//   - Reactive subscription. AppShell + Stepper re-render the
//     instant the user clicks toggle, no synthetic event plumbing.
//   - Typed action surface (`toggle`, `setCollapsed`). Callers
//     don't have to know the storage key or shape.
//   - Mirrors the v0.29.0k useCardSettingsStore precedent — same
//     persist + createJSONStorage pattern, same `.v1` naming, so
//     future per-creator UI prefs (theme, density, etc.) can grow
//     into a shared "uiPrefs" store with a clean migration path.
//
// Persisted under a dedicated key so a piece-store or
// card-settings reset doesn't clobber the sidebar mode.

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

interface SidebarCollapsedStore {
  /** True = compact (56px, icon-only). False = full (260px). */
  collapsed: boolean;
  /** Set the collapsed flag explicitly. Useful for prop-driven
   *  UIs that want to force one mode. */
  setCollapsed: (v: boolean) => void;
  /** Flip between collapsed and expanded. The toggle button uses
   *  this; it's a one-liner that doesn't need to read state. */
  toggle: () => void;
}

export const useSidebarCollapsedStore = create<SidebarCollapsedStore>()(
  persist(
    (set) => ({
      // Default: expanded. New users see labels on first load —
      // the compact mode is a power-user opt-in, not the default
      // (otherwise step labels would feel hidden behind a discovery
      // problem).
      collapsed: false,

      setCollapsed: (v) => set({ collapsed: v }),

      toggle: () => set((s) => ({ collapsed: !s.collapsed })),
    }),
    {
      // The `.v1` suffix mirrors useCardSettingsStore — leaves
      // headroom if the prefs shape needs to grow (per-route
      // collapse, animation toggle, etc.).
      name: "reelchain.sidebarCollapsed.v1",
      storage: createJSONStorage(() => localStorage),
      // Only persist the boolean — actions are recreated on
      // hydrate.
      partialize: (s) => ({ collapsed: s.collapsed }),
    },
  ),
);
