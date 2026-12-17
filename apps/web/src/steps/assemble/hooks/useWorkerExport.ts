// apps/web/src/steps/assemble/hooks/useWorkerExport.ts
//
// v0.38-phaseD2 step 2.15 — extracted `downloadReelViaWorker` from
// AssembleStep.tsx L1125–1349 into a custom hook. Body lifted
// verbatim; state mutations go through the `useExportProgress`
// handle threaded in via `args`.
//
// v0.31.0-phase4 — Worker-driven MP4 export. POSTs the baked reel
// HTML to the headless-Chrome worker which produces frames in a
// real Chrome instance (no html-to-image, no canvas taint, no JS
// reimplementation of CSS animations).

import { useCallback } from "react";
import { computeFittedSceneTimeline } from "@reelchain/shared";
import { collectAssetsForWorker } from "../../../lib/collectAssetsForWorker.ts";
import { bakeCaptionsForWorker } from "../../../lib/bakeCaptionsForWorker.ts";
import { exportReelViaWorker } from "../../../lib/exportViaWorker.ts";
import { getBlob } from "../../../lib/blobStore.ts";
import { usePieceStore } from "../../../store/piece.ts";
import { triggerDownload } from "../utils.ts";
import type { ExportProgressHandle } from "./useExportProgress.ts";

interface UseWorkerExportArgs {
  exportProgress: ExportProgressHandle;
}

export function useWorkerExport({ exportProgress }: UseWorkerExportArgs): {
  downloadReelViaWorker: () => Promise<void>;
} {
  const piece = usePieceStore((s) => s.piece);

  const downloadReelViaWorker = useCallback(async (): Promise<void> => {
    const {
      setExportError,
      setExportProgress,
      setExportStatus,
      setExporting,
      setExportRecentlyDone,
      exportCancelRef,
      recentExportTimerRef,
    } = exportProgress;

    if (!piece.assembledReel?.html) {
      setExportError("Reel hasn't been assembled yet.");
      return;
    }

    setExportError(null);
    setExportProgress(0);
    setExportStatus("Submitting to export worker…");
    setExporting("mp4");
    exportCancelRef.current = { cancelled: false };

    const cancel = new AbortController();
    // Bridge the existing cancelToken to AbortController so the
    // existing "Cancel" button cancels the worker poll too.
    const cancelPoll = setInterval(() => {
      if (exportCancelRef.current?.cancelled) cancel.abort();
    }, 250);

    try {
      // v0.37.0d-fix — Decouple export upload bytes from the preview
      // iframe's <video src>. Read exportMasterRef directly from
      // IndexedDB. Set the pre-normalized flag iff status === "ready"
      // AND the ref resolves to a non-empty blob; otherwise upload
      // the raw fileRef and let the worker's B10.6 normalize it.
      let masterVideoFile: Blob | null = null;
      let masterPreNormalized = false;
      try {
        setExportStatus("Reading master video…");
        const mf = piece.masterFootage;

        // First-choice path: status=ready AND blob retrievable.
        if (mf?.exportMasterStatus === "ready" && mf.exportMasterRef) {
          const normalizedBlob = await getBlob(mf.exportMasterRef);
          if (normalizedBlob && normalizedBlob.size > 0) {
            masterVideoFile = normalizedBlob;
            masterPreNormalized = true;
          } else {
            // Ref says "ready" but blob is missing/empty — likely IDB
            // eviction or vault drift. Fall through to raw upload
            // with flag=false so worker's B10.6 catches it.
            // eslint-disable-next-line no-console
            console.warn(
              "[reelchain/v0.37.0d-fix] exportMasterRef=" +
                mf.exportMasterRef +
                " resolved to a missing or empty blob; falling back to fileRef.",
            );
          }
        }

        // Fallback: raw upload. Worker's B10.6 normalizes inline.
        if (!masterVideoFile && mf?.fileRef) {
          const originalBlob = await getBlob(mf.fileRef);
          if (originalBlob && originalBlob.size > 0) {
            masterVideoFile = originalBlob;
          }
        }
      } catch (err) {
        // Don't fail the whole export if IDB reads bomb.
        // eslint-disable-next-line no-console
        console.warn(
          "[reelchain/v0.37.0d-fix] couldn't read master video blob; " +
            "export will be silent.",
          err,
        );
      }

      const workerBaseUrl =
        (import.meta.env.VITE_EXPORT_WORKER_URL as string | undefined) ??
        "http://localhost:8080";

      // Cumulative scene boundaries the worker uses to freeze each
      // animation at its correct scene-relative time. Same shape as
      // the deterministicExport path. Without this, late-scene
      // animations get pushed past their end and show as opacity:0.
      //
      // v0.38-phase-1 (req #32) — computed on the real master-footage
      // timeline (matching the baked player SCENES and the caption
      // track) via computeFittedSceneTimeline. The worker pre-extracts
      // master frames at fps and freezes animations at (t - startSec);
      // if these starts stayed on the raw planned timeline while the
      // player SCENES are fitted, the freeze + activation would disagree
      // for any reel whose recorded master length differs from the plan.
      // No master / within tolerance ⇒ identical to the previous raw
      // cumulative.
      const masterDurationSec =
        typeof piece.masterFootage?.fileMeta?.durationMs === "number"
          ? piece.masterFootage.fileMeta.durationMs / 1000
          : null;
      const { startSecs: sceneStartSecs, durationSecs: sceneDurationSecs } =
        computeFittedSceneTimeline(
          piece.storyboard.scenes as { durationSec: number }[],
          masterDurationSec,
        );
      const scenesMeta: Array<{
        index: number;
        startSec: number;
        endSec: number;
      }> = piece.storyboard.scenes.map((_sc, i) => ({
        index: i + 1,
        startSec: sceneStartSecs[i] ?? 0,
        endSec: (sceneStartSecs[i] ?? 0) + (sceneDurationSecs[i] ?? 0),
      }));

      // v0.31.0-q-preview-anim-phase4-fix-assets-and-captions —
      // Collect pane asset blobs so they can be uploaded alongside
      // the master video. Without this, headless browser sees 404s
      // for every <img src="./assets/scene-N-{slot}.jpg"> pane.
      setExportStatus("Collecting pane assets…");
      const assetsCollection = await collectAssetsForWorker(piece);
      if (assetsCollection.missing.length > 0) {
        // eslint-disable-next-line no-console
        console.warn(
          `[reelchain] ${assetsCollection.missing.length} pane asset(s) referenced ` +
            `by the storyboard have no blob in IndexedDB. They will appear missing ` +
            `in the export. Sample: ${assetsCollection.missing.slice(0, 3).join(", ")}`,
        );
      }

      // Pre-bake captions because the staged HTML contains none.
      // Returns null when the piece has no usable caption track.
      const captionBake = bakeCaptionsForWorker(piece) ?? undefined;

      const result = await exportReelViaWorker({
        workerBaseUrl,
        reelId: piece.id,
        durationSec: piece.assembledReel.totalDurationSec,
        stageHtml: piece.assembledReel.html,
        masterVideoFile,
        masterVideoUrl: null,
        // v0.37.0d-fix — flag derived alongside masterVideoFile
        // above. Set iff bytes are KNOWN to be normalized.
        masterPreNormalized,
        scenesMeta,
        assetFiles: assetsCollection.files,
        assetManifest: assetsCollection.manifest,
        polaroidPathMap: assetsCollection.polaroidPathMap,
        // v0.38-phase-6 (req #33, part 2) — SFX timing manifest so the
        // worker mixes attached effects into the export audio (parity
        // with the preview's playhead-relative SFX firing).
        sfxManifest: assetsCollection.sfxManifest,
        captionBake,
        fps: 30,
        width: 1080,
        height: 1920,
        signal: cancel.signal,
        onProgress: setExportProgress,
        onStatus: setExportStatus,
      });

      const fileName =
        (piece.label ?? piece.research.topic ?? "reel")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 50) || "reel";
      const url = URL.createObjectURL(result.blob);
      triggerDownload(url, `${fileName}.mp4`);
      URL.revokeObjectURL(url);

      // eslint-disable-next-line no-console
      console.info(
        `[reelchain] worker export complete — ${(result.bytes / 1024 / 1024).toFixed(1)} MB, ` +
          `${result.frameCount} frames, ` +
          `capture ${(result.captureMs / 1000).toFixed(1)}s, ` +
          `mux ${(result.muxMs / 1000).toFixed(1)}s`,
      );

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
      if ((e as Error).name === "AbortError") {
        setExportStatus("");
      } else {
        setExportError(
          e instanceof Error ? e.message : "Worker export failed unexpectedly.",
        );
      }
    } finally {
      clearInterval(cancelPoll);
      setExporting("none");
      setExportProgress(0);
    }
  }, [piece, exportProgress]);

  return { downloadReelViaWorker };
}
