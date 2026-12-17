// apps/web/src/steps/assemble/currentTimeStore.ts
//
// v0.38-phaseD2 step 2.2 — extracted from AssembleStep.tsx L237–290 verbatim.
//
// v0.25.26 — Bugs #1 + #2 (audio/video desync, caption stutter)
//
// Pre-v0.25.26, AssembleStep held playback time in `useState` and a
// rAF tick wrote to it via `setCurrentTime` ~30-60 times/sec. Each
// setState triggered a re-render of the entire AssembleStep tree,
// including ReelPreview and CaptionOverlay. The render function
// itself wasn't expensive in isolation, but at 30+ Hz the cumulative
// cost competed for main-thread time with the iframe's master video
// element (HTMLVideoElement display is on main thread). Symptoms:
//   - Audio plays smoothly (audio decoding is off-main) but video
//     frames lag, producing apparent A/V desync.
//   - The setState calls back up under React 18's batching; captions
//     advance in chunks instead of smoothly → user-visible stutter.
//
// Fix: hoist `currentTime` out of React state into a module-level
// pub/sub store. The rAF tick writes to the store (no React work at
// the tick site). The CaptionOverlay subscribes via
// `useSyncExternalStore` so only the overlay subtree re-renders when
// time advances — not the whole AssembleStep tree.
//
// Threshold (5ms) is preserved INSIDE the store so listeners only
// fire when a meaningful change happens. Matches the v0.19 inline
// `Math.abs(prev - t) > 0.005` check that was previously inside the
// setState functional updater.
//
// Module-level (vs. component-local) so the store survives unmounts
// during normal route navigation. AssembleStep's rAF effect resets
// it to 0 on mount via the first tick that runs after preview is
// ready. No global side effect — the store is only consumed by
// LiveCaptionOverlay and the 250ms nav-tick reader in PreviewSection.

export const currentTimeStore = (() => {
  let value = 0;
  const listeners = new Set<() => void>();
  return {
    get(): number {
      return value;
    },
    set(v: number): void {
      // Same 5ms bailout the v0.19 setState functional updater used.
      // Listeners don't fire (no re-render) when the change is
      // smaller than this — sub-frame jitter shouldn't drive
      // re-renders.
      if (Math.abs(v - value) <= 0.005) return;
      value = v;
      for (const fn of listeners) fn();
    },
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
})();
