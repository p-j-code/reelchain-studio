// apps/web/src/steps/assemble/hooks/useSfxScheduler.ts
//
// v0.38-phase-5 (req #33, part 1) — React lifecycle wrapper around
// createSfxScheduler.
//
// Mounts the scheduler and re-mounts it whenever the events list
// changes (a new attachment or a removal produces a fresh `sfx` array
// reference from the store's mutateCurrent). The `onFire` callback is
// held in a ref so changing it does NOT force a scheduler re-mount —
// only the events list does, which keeps the `fired` Set's lifetime
// tied to the meaningful input.

import { useEffect, useRef } from "react";
import { createSfxScheduler } from "../../../lib/sfxScheduler.ts";
import type { SoundEffectEvent } from "@reelchain/shared";

/**
 * Mounts and remounts the SFX scheduler whenever the events list
 * changes. Cleans up on unmount or events change.
 */
export function useSfxScheduler(
  events: readonly SoundEffectEvent[],
  onFire?: (eventId: string) => void,
): void {
  const onFireRef = useRef(onFire);
  onFireRef.current = onFire;

  useEffect(() => {
    const cleanup = createSfxScheduler({
      events,
      onFire: (id) => onFireRef.current?.(id),
    });
    return cleanup;
  }, [events]); // re-mount when events list changes (attachment / removal)
}
