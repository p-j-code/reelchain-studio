// apps/web/src/lib/sfxScheduler.ts
//
// v0.38-phase-5 (req #33, part 1) — Browser preview SFX engine.
//
// The preview's master <video> is the only real audio source. SFX are
// fired on top of it as one-shot `new Audio()` instances at each
// event's absolute reel-time anchor (`startSec`).
//
// Why NOT AudioContext scheduling
// --------------------------------
// The natural instinct — `AudioBufferSourceNode.start(ctx.currentTime
// + offset)` — is wrong here because `ctx.currentTime` advances
// monotonically and independently of the video:
//   - Backward scrub: a pre-scheduled node still fires at its absolute
//     scheduled time, so the user hears an SFX at the wrong moment.
//   - Pause: `ctx.currentTime` keeps running while the video is paused,
//     so SFX scheduled past the pause point fire over a frozen frame.
//
// Correct approach: PLAYHEAD-RELATIVE FIRING. We subscribe to
// `currentTimeStore` (the rAF-driven clock that mirrors the master
// video's `currentTime`) and, on each notification, fire any event
// whose `startSec` falls in the half-open window `(prevTime,
// currentTime]`. A `fired` Set prevents double-firing. A backward jump
// (`currentTime < prevTime`) un-fires any event now in the future so
// it can re-fire when the playhead reaches it again. When the video is
// paused the store stops updating, so no new SFX fire — pause
// resilience falls out of the design for free.
//
// Timing accuracy: `currentTimeStore` notifies on any >5ms change. At
// 30fps (33ms/frame) the scheduler runs at least once per frame and at
// 60fps (16.7ms/frame) every frame, so the crossing is detected within
// one frame of `startSec` — comfortably inside the ≤33ms budget.
//
// Test-friendly: no React, no DOM in the module body. `new Audio()` is
// constructed only inside `tick()`; `computeFirings` is a pure helper
// exported for the smoke test.

import { currentTimeStore } from "../steps/assemble/currentTimeStore.ts";
import { sfxCatalogEntry, sfxPublicUrl } from "./sfxCatalog.ts";
import type { SoundEffectEvent } from "@reelchain/shared";

export interface SfxSchedulerOptions {
  /** All SFX events attached to the current piece. */
  events: readonly SoundEffectEvent[];
  /** Called when an event fires (for UI feedback, e.g. a chip flash). */
  onFire?: (eventId: string) => void;
}

/**
 * Pure: returns which events would fire in the `(prevTime,
 * currentTime]` window. Exported for the smoke test and reused by the
 * scheduler so the crossing rule has a single definition.
 */
export function computeFirings(
  events: readonly SoundEffectEvent[],
  prevTime: number,
  currentTime: number,
): SoundEffectEvent[] {
  return events.filter(
    (e) => currentTime >= e.startSec && prevTime < e.startSec,
  );
}

/**
 * Creates a scheduler that fires SFX when the preview playhead crosses
 * each event's `startSec`. Returns a cleanup function (unsubscribe).
 *
 * One `Audio` element is created per crossing (never reused) so
 * concurrent / rapid-fire events don't interfere. Gain is fixed at
 * unity here — the `gainDb` field is reserved for the phase-6 FFmpeg
 * amix pass and is intentionally NOT applied in preview.
 */
export function createSfxScheduler(opts: SfxSchedulerOptions): () => void {
  let prevTime = -Infinity;
  const fired = new Set<string>();

  // Pre-seed events that are strictly before mount time so a scheduler
  // remounted mid-playback (e.g. on SFX add/remove) does not retro-fire
  // them on the next tick. Strict `<` preserves round-1 BUG-5: an event
  // at startSec=0 is NOT pre-seeded when mounting at t=0, so
  // prevTime=-Infinity still fires it on the first crossing.
  const mountTime = currentTimeStore.get();
  for (const e of opts.events) {
    if (e.startSec < mountTime) fired.add(e.id);
  }

  const tick = () => {
    const currentTime = currentTimeStore.get();

    // Backward scrub: un-fire events that are now in the future so
    // they can re-fire when the playhead reaches them again.
    if (currentTime < prevTime) {
      for (const e of opts.events) {
        if (e.startSec > currentTime) fired.delete(e.id);
      }
    }

    // Forward crossing: fire events in (prevTime, currentTime].
    for (const e of computeFirings(opts.events, prevTime, currentTime)) {
      if (fired.has(e.id)) continue;
      const entry = sfxCatalogEntry(e.sfxId);
      if (!entry) continue; // unknown sfxId — skip rather than throw
      const audio = new Audio(sfxPublicUrl(entry.filename));
      // Autoplay can be blocked until the user has interacted with the
      // page; swallow the rejection rather than surfacing an unhandled
      // promise. The user is mid-playback in the editor, so by the time
      // SFX fire the gesture requirement is normally already satisfied.
      void audio.play().catch(() => {
        /* autoplay blocked; ignore */
      });
      fired.add(e.id);
      opts.onFire?.(e.id);
    }

    prevTime = currentTime;
  };

  const unsub = currentTimeStore.subscribe(tick);
  return unsub;
}
