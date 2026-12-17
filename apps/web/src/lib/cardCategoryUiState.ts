// apps/web/src/lib/cardCategoryUiState.ts
//
// v0.29.0k — Per-category open/closed state for the css_animation
// picker's collapsible <details> groups.
//
// Pure-function module (no React state) backed by localStorage. Each
// PaneControls' <details open={…} onToggle={…}> reads at render time
// and writes back on toggle, so the same group stays collapsed
// across scenes / panes / page reloads.
//
// Why pure functions instead of a Zustand store: the state is
// trivially small (4 booleans), changes infrequently, and doesn't
// participate in any reactive flow that needs subscribers. A Zustand
// store would over-engineer this. The <details> element re-mounts
// don't matter — every read pulls from localStorage, every write
// goes to localStorage. The "stale state across tabs" failure mode
// (browsing a second tab while the first toggles) is acceptable for
// a per-category toggle.

import type { CssAnimationDef } from "@reelchain/shared";

type Category = CssAnimationDef["category"];
type CategoryState = Record<Category, boolean>;

const STORAGE_KEY = "reelchain.cardCategoryOpen.v1";

// Default state: all 4 categories expanded. Matches the spec's
// "Default state: all expanded" requirement so a fresh user (no
// localStorage entry yet) sees every group open by default.
const DEFAULT: CategoryState = {
  general: true,
  anchored: true,
  cookbook: true,
  legacy: true,
  "ai-generated": true,
};

function readState(): CategoryState {
  // Defensive try/catch — localStorage can throw in private-browsing
  // mode and on storage-quota exceeded. Fall back to defaults rather
  // than crash the picker.
  try {
    const raw =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(STORAGE_KEY)
        : null;
    if (!raw) return { ...DEFAULT };
    const parsed = JSON.parse(raw) as Partial<CategoryState>;
    // Merge over defaults: missing keys (e.g. an old persisted state
    // from before a category was added) fall through to defaults.
    return { ...DEFAULT, ...parsed };
  } catch {
    return { ...DEFAULT };
  }
}

function writeState(state: CategoryState): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Quota / privacy mode — silent. The picker still works in-
    // memory for this session; the toggle just doesn't persist.
  }
}

/** Read whether a specific category is currently open. Used by the
 *  <details> open prop at render time. */
export function isCategoryOpen(cat: Category): boolean {
  return readState()[cat];
}

/** Write the open/closed state for a single category. Called from
 *  the <details> onToggle handler. */
export function setCategoryOpen(cat: Category, open: boolean): void {
  const next = readState();
  next[cat] = open;
  writeState(next);
}

/** v0.29.0k — Test helper. Lets the smoke verify default state
 *  without poking at localStorage internals. Not for production
 *  paths. */
export function _resetCategoryState(): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore.
  }
}

/** Storage key — exported so the smoke can verify the contract
 *  string without duplicating it. */
export const CATEGORY_STORAGE_KEY = STORAGE_KEY;
