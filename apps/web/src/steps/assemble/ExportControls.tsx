// apps/web/src/steps/assemble/ExportControls.tsx
//
// v0.38-phaseD2 step 2.17 — extracted from AssembleStep.tsx JSX
// L2293–2447 (the export-control row + progress + cancel + error +
// explainer + MP4/WebM FAQ details). Calls useExportProgress,
// useInAppExport, useWorkerExport to obtain its action callbacks.

import { Link } from "react-router-dom";
import { Button } from "../../components/ui/Button.tsx";
import { usePieceStore } from "../../store/piece.ts";
import type { ReelPreviewHandle } from "../../components/ui/ReelPreview.tsx";
import type { ExportProgressHandle } from "./hooks/useExportProgress.ts";
import { useInAppExport } from "./hooks/useInAppExport.ts";
import { useWorkerExport } from "./hooks/useWorkerExport.ts";

interface ExportControlsProps {
  exportProgress: ExportProgressHandle;
  previewHandleRef: React.RefObject<ReelPreviewHandle | null>;
}

const WORKER_AVAILABLE =
  import.meta.env.DEV || !!import.meta.env.VITE_EXPORT_WORKER_URL;

export function ExportControls({
  exportProgress,
  previewHandleRef,
}: ExportControlsProps) {
  const pieceId = usePieceStore((s) => s.piece.id);
  const hasMaster = usePieceStore((s) => !!s.piece.masterFootage);

  const { downloadReel } = useInAppExport({ exportProgress, previewHandleRef });
  const { downloadReelViaWorker } = useWorkerExport({ exportProgress });

  const {
    exporting,
    exportProgress: exportProgressValue,
    exportStatus,
    exportError,
    exportRecentlyDone,
    cancelExport,
  } = exportProgress;

  return (
    // v0.29.0o — Export controls, full-width section below
    // the iframe row. The `max-w-3xl` cap on the inner content keeps
    // the explainer paragraph readable on wide cards.
    <div className="mt-6 pt-6 border-t-2 border-ink/10 space-y-4 max-w-3xl">
      {!hasMaster ? (
        <div className="border-2 border-ink/20 bg-gold-glow/40 p-3 font-mono text-xs text-ink/80">
          Upload master footage in{" "}
          <Link
            to={`/piece/${pieceId}/assets`}
            className="text-gold-deep underline underline-offset-2"
          >
            Step 07
          </Link>{" "}
          to enable video export.
        </div>
      ) : null}

      {exporting === "none" ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="ink"
            onClick={() => void downloadReel("mp4")}
            disabled={!hasMaster}
            title={
              !hasMaster
                ? "Master footage required for video export"
                : "Frame-by-frame deterministic MP4 export. Plays everywhere — Instagram, YouTube, X, every device."
            }
          >
            ⤓ Download MP4
          </Button>
          <Button
            variant="bone"
            onClick={() => void downloadReel("webm")}
            disabled={!hasMaster}
            title={
              !hasMaster
                ? "Master footage required for video export"
                : "WebM (VP9/Opus) — smaller files, modern-browser playback only."
            }
          >
            ⤓ Download WebM
          </Button>
          {/* v0.31.0-phase4 — Headless export worker (β). Dedicated
              button that always routes through the worker regardless
              of the ?exporter=worker feature flag. Use this to
              visually A/B against the in-app "Download MP4" output
              while validating animation parity across the 18 v0.29
              card types. A hosted copy has no worker unless one was
              configured at build time, so the button stays hidden there. */}
          {WORKER_AVAILABLE ? <Button
            variant="gold"
            onClick={() => void downloadReelViaWorker()}
            disabled={!hasMaster}
            title={
              !hasMaster
                ? "Master footage required for video export"
                : "Export via headless-Chrome worker (β). Renders frames in a real Chrome for byte-exact preview parity. Requires the export-worker container running at VITE_EXPORT_WORKER_URL (default localhost:8080)."
            }
          >
            ⤓ MP4 via Worker (β)
          </Button> : null}
          {exportRecentlyDone ? (
            <span className="bg-ink text-bone px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest border-2 border-ink">
              ✓ Downloaded
            </span>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3 font-mono text-xs">
            <span className="text-ink/80">
              {exporting === "mp4" ? "MP4 · " : "WebM · "}
              {exportStatus}
            </span>
            <span className="tabular-nums text-ink/60">
              {Math.round(exportProgressValue * 100)}%
            </span>
          </div>
          <div className="h-2 bg-ink/10 border border-ink relative overflow-hidden">
            <div
              className="absolute inset-y-0 left-0 bg-gold-deep transition-[width] duration-150"
              style={{ width: `${exportProgressValue * 100}%` }}
            />
          </div>
          <button
            onClick={cancelExport}
            className="font-mono text-[11px] uppercase tracking-widest text-ink/60 hover:text-alert underline underline-offset-2"
          >
            Cancel export
          </button>
        </div>
      )}

      {exportError ? (
        <div className="px-3 py-2 bg-alert/10 border-2 border-alert/40 font-mono text-xs text-alert">
          {exportError}
        </div>
      ) : null}

      <div className="border-2 border-ink/10 bg-gold-glow/30 p-3 font-editorial italic text-xs text-ink/80 leading-relaxed">
        ⚠{" "}
        <strong className="not-italic font-display">
          Pixel-perfect, frame-by-frame
        </strong>{" "}
        — v0.20's deterministic exporter renders every frame at exactly 30
        fps with audio synced to your master video. CSS animations now
        actually animate in the export (not just frozen at their final
        state). Pick{" "}
        <strong className="not-italic font-display">MP4</strong> for
        universal compatibility — Instagram, YouTube, X, iMessage, every
        device. Pick{" "}
        <strong className="not-italic font-display">WebM</strong> only if
        you need a smaller file and your destination accepts it.
      </div>

      <details className="border-2 border-ink/10 bg-ink/[0.02] p-3">
        <summary className="cursor-pointer font-mono text-xs uppercase tracking-widest text-ink/70 hover:text-ink">
          What's the difference between MP4 and WebM?
        </summary>
        <ul className="mt-3 space-y-1.5 font-editorial italic text-sm text-ink/80 leading-relaxed">
          <li className="border-l-2 border-gold-deep pl-3">
            <strong className="not-italic font-display text-ink">
              MP4 (H.264 + AAC)
            </strong>{" "}
            — universal compatibility. Plays on every device and every
            social platform. The default choice. Encoded directly via
            WebCodecs in Chrome / Edge / Firefox 130+ / Safari 16.4+ — no
            transcode step, no extra download.
          </li>
          <li className="border-l-2 border-ink/20 pl-3 text-ink/70">
            <strong className="not-italic font-display text-ink/80">
              WebM (VP9 + Opus)
            </strong>{" "}
            — smaller files at the same quality. Chrome / Firefox / Edge
            play natively; Safari and older mobile may not. Use only if
            your destination explicitly accepts WebM.
          </li>
          <li className="border-l-2 border-ink/20 pl-3 text-ink/60 not-italic font-mono text-xs">
            Some older browsers may need a one-time ~25 MB FFmpeg download
            for MP4 export. Modern browsers encode natively (instant).
          </li>
        </ul>
      </details>
    </div>
  );
}
