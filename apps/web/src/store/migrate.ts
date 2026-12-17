// One-shot localStorage migration from v0.4 (single-piece) to v0.5 (multi-piece).
//
// v0.14 NOTE: this script handles only the LEGACY v0.4 → v0.5 cross-key
// move. The v0.13 → v0.14 schema bump (adding captionTemplateId =
// "broadcast-tight" to every piece) is handled by Zustand's persist
// `migrate` callback in piece.ts (version: 0 → 1). They run at
// different times in the boot sequence and have different scopes:
// this script runs at module load and only touches localStorage keys;
// the persist `migrate` runs during store hydration and walks every
// piece in the map.
//
// Why a standalone script (not zustand's `version` + `migrate` option)?
// The localStorage *key* is changing — v0.4 wrote to "reelchain.piece.v1",
// v0.5 writes to "reelchain.pieces.v1". Zustand's built-in migration is
// keyed on a single storage name, so it can only migrate the SHAPE of one
// key, not move data across keys. This script handles the cross-key move
// before the persist middleware ever reads.
//
// Idempotency: this runs at module load. If the new key already exists,
// or the old key never did, it's a no-op. Safe to import multiple times.
//
// One-way only: there is no v0.5 → v0.4 fallback path. Once a user is on
// v0.5, they are on v0.5.

import type { ContentPiece } from "@reelchain/shared";

const OLD_KEY = "reelchain.piece.v1";
const NEW_KEY = "reelchain.pieces.v1";

interface OldShape {
  state?: { piece?: ContentPiece };
  version?: number;
}

interface NewShape {
  state: {
    pieces: Record<string, ContentPiece>;
    currentPieceId: string;
  };
  version: number;
}

export function migrateLegacyPieceStore(): void {
  // SSR / non-browser guard. Vite never SSRs this app, but defensive.
  if (typeof window === "undefined" || !window.localStorage) return;

  try {
    // 1. Already migrated? Nothing to do.
    if (localStorage.getItem(NEW_KEY)) return;

    // 2. No old data? Nothing to migrate. The store will boot empty.
    const oldRaw = localStorage.getItem(OLD_KEY);
    if (!oldRaw) return;

    // 3. Parse the v0.4 shape. Zustand's persist wraps state in
    //    { state: {...}, version: N }, so we drill in.
    const parsed: OldShape = JSON.parse(oldRaw);
    const oldPiece = parsed?.state?.piece;

    if (!oldPiece || !oldPiece.id) {
      // Malformed old data — drop it. Better than crashing the app on boot.
      localStorage.removeItem(OLD_KEY);
      return;
    }

    // 4. Write the v0.5 shape. Same wrapper — state + version.
    const newShape: NewShape = {
      state: {
        pieces: { [oldPiece.id]: oldPiece },
        currentPieceId: oldPiece.id,
      },
      version: 0,
    };

    localStorage.setItem(NEW_KEY, JSON.stringify(newShape));

    // 5. Remove the legacy key so we don't re-migrate on next boot.
    localStorage.removeItem(OLD_KEY);
  } catch (err) {
    // If anything throws (corrupt JSON, quota error, etc.), bail silently
    // and let the persist middleware initialize a fresh empty store.
    // We do NOT delete OLD_KEY in this branch — preserves data for manual
    // recovery if needed. Log to console so devtools surfaces the error.
    // eslint-disable-next-line no-console
    console.warn("[reelchain] legacy v0.4 → v0.5 migration failed:", err);
  }
}
