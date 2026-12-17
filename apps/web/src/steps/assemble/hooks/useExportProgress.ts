// apps/web/src/steps/assemble/hooks/useExportProgress.ts
//
// v0.38-phaseD2 step 2.14 — extracted from AssembleStep.tsx:
//   - exporting / exportProgress / exportStatus / exportError /
//     exportRecentlyDone state (L450–454)
//   - exportFrameTime / exportFrameTimeRef (L465–476)
//   - exportCancelRef / recentExportTimerRef (L448–449)
//   - cancelExport function (L1572–1575)
//
// Pure-state hook. Returns the export-state cluster + setters +
// refs together so useInAppExport and useWorkerExport (Steps 2.15
// and 2.16) can mutate them. ExportControls (Step 2.17) reads the
// returned struct.

import { useRef, useState, useCallback } from "react";

export type ExportFormat = "none" | "webm" | "mp4";

export interface ExportProgressHandle {
  exporting: ExportFormat;
  exportProgress: number;
  exportStatus: string;
  exportError: string | null;
  exportRecentlyDone: boolean;
  exportFrameTime: number | null;
  exportFrameTimeRef: React.MutableRefObject<number | null>;
  exportCancelRef: React.MutableRefObject<{ cancelled: boolean }>;
  recentExportTimerRef: React.MutableRefObject<number | null>;
  setExporting: (v: ExportFormat) => void;
  setExportProgress: (v: number) => void;
  setExportStatus: (v: string) => void;
  setExportError: (v: string | null) => void;
  setExportRecentlyDone: (v: boolean) => void;
  setExportFrameTime: (t: number | null) => void;
  cancelExport: () => void;
}

export function useExportProgress(): ExportProgressHandle {
  const exportCancelRef = useRef<{ cancelled: boolean }>({ cancelled: false });
  const recentExportTimerRef = useRef<number | null>(null);
  const [exporting, setExporting] = useState<ExportFormat>("none");
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatus, setExportStatus] = useState<string>("");
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportRecentlyDone, setExportRecentlyDone] = useState(false);

  // v0.20 — Phase 8 §1.E: while an export is in flight, the
  // orchestrator overrides the CaptionOverlay's `currentTimeSec`
  // source frame-by-frame so the overlay renders at each chosen
  // frame's logical time instead of the (frozen, paused) master
  // video's currentTime. We hold the override in a ref AND a state
  // — ref so the rAF tick reads the latest value without a stale
  // closure, state so React commits the new value during the
  // export's `await waitOneFrame()` between setExportFrameTime and
  // rasterize.
  const exportFrameTimeRef = useRef<number | null>(null);
  const [exportFrameTime, _setExportFrameTimeState] = useState<number | null>(
    null,
  );
  const setExportFrameTime = useCallback((t: number | null): void => {
    exportFrameTimeRef.current = t;
    _setExportFrameTimeState(t);
  }, []);

  const cancelExport = useCallback((): void => {
    exportCancelRef.current.cancelled = true;
    setExportStatus("Cancelling…");
  }, []);

  return {
    exporting,
    exportProgress,
    exportStatus,
    exportError,
    exportRecentlyDone,
    exportFrameTime,
    exportFrameTimeRef,
    exportCancelRef,
    recentExportTimerRef,
    setExporting,
    setExportProgress,
    setExportStatus,
    setExportError,
    setExportRecentlyDone,
    setExportFrameTime,
    cancelExport,
  };
}
