// apps/web/src/steps/assemble/hooks/useCurrentTimeRaf.ts
//
// v0.38-phaseD2 step 2.19 — extracted from AssembleStep.tsx L804–828.
//
// Single rAF loop that drives the module-level `currentTimeStore`.
// Reads from a forwarded preview-handle ref each frame; honours the
// export-frame-time override when an export is in flight.
//
// Per the inventory's "Effect dependency graph": this hook is
// parent-level. There can only be ONE rAF loop driving the store —
// duplicating it across subcomponents would multiply CPU cost
// linearly with the number of consumers.
//
// v0.19 — Phase-7 §5: removed iframe-rect tracking from this loop.
// The overlay's geometry is now structural (absolute; inset:0
// inside a relative wrapper) instead of viewport-fixed, so it
// doesn't need a per-frame rect read.
//
// v0.20 — Phase 8 §1.E: while an export is in flight,
// exportFrameTimeRef.current holds the orchestrator's chosen
// logical time for the frame currently being captured. The
// CaptionOverlay reads `currentTime` from the store; we override
// the source here so each frame's overlay renders at the right
// caption-track position, not at the (paused) master video's
// currentTime.
//
// v0.25.26 — Bugs #1 + #2. Write to currentTimeStore instead
// of calling setCurrentTime. The store handles the 5ms
// bailout internally and notifies listeners only on
// meaningful change. AssembleStep no longer re-renders on
// every rAF tick — only LiveCaptionOverlay does.

import { useEffect, type RefObject } from "react";
import type { ReelPreviewHandle } from "../../../components/ui/ReelPreview.tsx";
import { currentTimeStore } from "../currentTimeStore.ts";

interface UseCurrentTimeRafArgs {
  previewHandleRef: RefObject<ReelPreviewHandle | null>;
  exportFrameTimeRef: RefObject<number | null>;
}

export function useCurrentTimeRaf({
  previewHandleRef,
  exportFrameTimeRef,
}: UseCurrentTimeRafArgs): void {
  useEffect(() => {
    let raf = 0;
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      const handle = previewHandleRef.current;
      const override = exportFrameTimeRef.current;
      if (override !== null) {
        currentTimeStore.set(override);
      } else if (handle) {
        currentTimeStore.set(handle.getCurrentTimeSec());
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
    // Refs are stable — empty dep array preserves the single-mount
    // semantics of the original effect at L804.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
