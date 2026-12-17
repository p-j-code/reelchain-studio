// apps/web/src/steps/assemble/hooks/useInAppExport.ts
//
// v0.38-phaseD2 step 2.16 — extracted `downloadReel` from
// AssembleStep.tsx L1351–1570 into a custom hook. Function body
// lifted verbatim; state mutations go through `exportProgress`.
//
// v0.20 — Phase 8: deterministic frame-by-frame export. The
// orchestrator (`exportReelDeterministic`) owns the whole pipeline:
// seek master, force CSS animation state, rasterize iframe +
// overlay, encode via WebCodecs (preferred) or ffmpeg.wasm
// (fallback). Progress is one continuous 0..1 scale.

import { useCallback, useMemo, type RefObject } from "react";
import {
  computeFittedSceneTimeline,
  resolveCaptionTemplate,
  resolveSceneCaption,
  type CaptionTemplate,
  type CaptionTrack,
} from "@reelchain/shared";
import { buildLocalCaptionTrack } from "../../../lib/renderPiece.ts";
import {
  ExportCancelledError,
  exportReelDeterministic,
  type SceneMetaEntry,
} from "../../../lib/deterministicExport.ts";
import {
  buildDiagnosticsReport,
  hasNoteworthyExportEvents,
} from "../../../lib/exportTrace.ts";
import type { ReelPreviewHandle } from "../../../components/ui/ReelPreview.tsx";
import { usePieceStore } from "../../../store/piece.ts";
import { triggerDownload } from "../utils.ts";
import { useResolvedVisualIdentity } from "./useResolvedVisualIdentity.ts";
import type { ExportProgressHandle } from "./useExportProgress.ts";
import { useWorkerExport } from "./useWorkerExport.ts";

interface UseInAppExportArgs {
  exportProgress: ExportProgressHandle;
  previewHandleRef: RefObject<ReelPreviewHandle | null>;
}

export function useInAppExport({
  exportProgress,
  previewHandleRef,
}: UseInAppExportArgs): {
  downloadReel: (format: "webm" | "mp4") => Promise<void>;
} {
  const piece = usePieceStore((s) => s.piece);
  const { theme: resolvedTheme } = useResolvedVisualIdentity();

  // v0.14 — Resolved CaptionTemplate (preset + piece overrides).
  const resolvedCaptionTemplate = useMemo(
    () => resolveCaptionTemplate(piece) as unknown as CaptionTemplate,
    [piece],
  );

  // v0.14 — Caption track. Live value (transcript first with script
  // fallback) so the in-app export matches the overlay byte-for-byte.
  const captionTrack = useMemo<CaptionTrack | null>(() => {
    return buildLocalCaptionTrack(piece);
  }, [piece]);

  const { downloadReelViaWorker } = useWorkerExport({ exportProgress });

  const downloadReel = useCallback(
    async (format: "webm" | "mp4"): Promise<void> => {
      const {
        setExporting,
        setExportProgress,
        setExportStatus,
        setExportError,
        setExportRecentlyDone,
        setExportFrameTime,
        exportCancelRef,
        recentExportTimerRef,
      } = exportProgress;

      // v0.31.0-phase4 — feature-flagged worker path. For MP4 with
      // ?exporter=worker or localStorage.reelchain.exporter="worker",
      // route through the headless-Chrome worker. Otherwise falls
      // through to the in-app deterministic path.
      const useWorker =
        format === "mp4" &&
        piece.assembledReel != null &&
        (new URLSearchParams(window.location.search).get("exporter") ===
          "worker" ||
          localStorage.getItem("reelchain.exporter") === "worker");

      if (useWorker) {
        await downloadReelViaWorker();
        return;
      }

      const handle = previewHandleRef.current;
      if (!handle || !handle.iframe || !handle.masterVideo) {
        setExportError(
          "Preview not ready yet. Wait for the iframe to load (or click Play once), then try again.",
        );
        return;
      }
      if (!piece.assembledReel) return;

      // Reset state.
      setExportError(null);
      setExportProgress(0);
      setExportStatus("Setting up…");
      setExporting(format);
      exportCancelRef.current = { cancelled: false };

      // Park playback at 0 before the deterministic loop takes over.
      try {
        handle.pause();
        handle.seekTo(0);
      } catch {
        /* ignore — orchestrator will re-seek anyway */
      }

      // Build per-scene timing metadata for animation freezing (§1.D).
      // v0.25.28 — `composition` is read by the canvas-fallback
      // caption renderer for split_horizontal anchor snap.
      //
      // v0.38-phase-1 (req #32) — fitted onto the real master-footage
      // timeline (matching the baked player SCENES, the worker export,
      // and the caption track). The deterministic exporter seeks the
      // master <video> to tSec and freezes animations at (tSec -
      // startSec); fitted starts keep those aligned with the master
      // pixels. No master / within tolerance ⇒ identical to the raw
      // cumulative this replaced.
      const masterDurationSec =
        typeof piece.masterFootage?.fileMeta?.durationMs === "number"
          ? piece.masterFootage.fileMeta.durationMs / 1000
          : null;
      const { startSecs: sceneStartSecs, durationSecs: sceneDurationSecs } =
        computeFittedSceneTimeline(
          piece.storyboard.scenes as { durationSec: number }[],
          masterDurationSec,
        );
      const scenesMeta: SceneMetaEntry[] = piece.storyboard.scenes.map(
        (sc, i) => ({
          index: i + 1,
          startSec: sceneStartSecs[i] ?? 0,
          endSec: (sceneStartSecs[i] ?? 0) + (sceneDurationSecs[i] ?? 0),
          composition: sc.composition ?? "solo",
        }),
      );

      try {
        const result = await exportReelDeterministic({
          iframe: handle.iframe,
          masterVideo: handle.masterVideo,
          durationSec: piece.assembledReel.totalDurationSec,
          width: 1080,
          height: 1920,
          fps: 30,
          format,
          onProgress: (p) => setExportProgress(p),
          onStatus: (s) => setExportStatus(s),
          cancelToken: exportCancelRef.current,
          setExportFrameTime,
          scenesMeta,
          // v0.25.12 — caption data for the canvas-based fallback
          // (when parent-DOM overlay rasterize taints, captions are
          // drawn directly on the export canvas).
          captionRendering: captionTrack
            ? {
                track: captionTrack,
                template: resolvedCaptionTemplate,
                // v0.25.26 Bug #6 — per-scene template resolver.
                // Block sceneIndex is 1-based; scenes array 0-indexed.
                resolveSceneTemplate: (block) => {
                  const scene =
                    piece.storyboard.scenes[block.sceneIndex - 1] ?? null;
                  if (!scene) return resolvedCaptionTemplate;
                  return resolveSceneCaption(piece, scene) as CaptionTemplate;
                },
                themeAccent: resolvedTheme.accent,
                themeCaptionBg: resolvedTheme.captionBg,
                themeCaptionText: resolvedTheme.captionText,
              }
            : undefined,
        });

        // Trigger download — mime type tells us the actual container
        // (could differ from `format` if MP4 paths failed and we fell
        // through to WebM).
        const extension = result.mimeType.includes("mp4") ? "mp4" : "webm";
        const fileName =
          (piece.label ?? piece.research.topic ?? "reel")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 50) || "reel";
        const url = URL.createObjectURL(result.blob);
        triggerDownload(url, `${fileName}.${extension}`);
        URL.revokeObjectURL(url);

        // v0.28.0m — Sibling diagnostics .txt download. ALWAYS-ON.
        // When the export had anything diagnostically interesting
        // (taint events, dropped renderers, cross-origin / blob
        // asset refs), emit a `<filename>-diagnostics.txt`. Quiet
        // on clean exports.
        try {
          if (hasNoteworthyExportEvents()) {
            const reportText = buildDiagnosticsReport({
              pageUrl: window.location.href,
              appVersion: "0.28.0-m",
              timestamp: new Date().toISOString(),
              exportFilename: `${fileName}.${extension}`,
            });
            const txtBlob = new Blob([reportText], {
              type: "text/plain;charset=utf-8",
            });
            const txtUrl = URL.createObjectURL(txtBlob);
            triggerDownload(txtUrl, `${fileName}-diagnostics.txt`);
            URL.revokeObjectURL(txtUrl);
            // eslint-disable-next-line no-console
            console.warn(
              `[reelchain] Export diagnostics .txt was downloaded ` +
                `alongside the MP4 (filename: ${fileName}-diagnostics.txt).`,
            );
          }
        } catch (diagErr) {
          // Diagnostics download must never break the export UX.
          // eslint-disable-next-line no-console
          console.warn(
            "[reelchain] diagnostics .txt build failed (non-fatal):",
            diagErr,
          );
        }

        // eslint-disable-next-line no-console
        console.info(`[reelchain] Export complete via ${result.path}`);

        setExportStatus("Ready, downloading");
        setExportRecentlyDone(true);
        if (recentExportTimerRef.current != null) {
          window.clearTimeout(recentExportTimerRef.current);
        }
        recentExportTimerRef.current = window.setTimeout(() => {
          setExportRecentlyDone(false);
          recentExportTimerRef.current = null;
        }, 5000);
      } catch (e) {
        if (e instanceof ExportCancelledError) {
          setExportStatus("");
        } else {
          setExportError(
            e instanceof Error ? e.message : "Export failed unexpectedly.",
          );
        }
      } finally {
        setExporting("none");
        setExportProgress(0);
        // Restore CaptionOverlay to live-master-time mode (orchestrator's
        // finally block also calls this; double-call is safe). Reset
        // playback for the user.
        setExportFrameTime(null);
        try {
          previewHandleRef.current?.seekTo(0);
          previewHandleRef.current?.pause();
        } catch {
          /* ignore */
        }
      }
    },
    [
      piece,
      exportProgress,
      previewHandleRef,
      captionTrack,
      resolvedCaptionTemplate,
      resolvedTheme,
      downloadReelViaWorker,
    ],
  );

  return { downloadReel };
}
