// apps/web/src/steps/assemble/ReadinessPanel.tsx
//
// v0.38-phaseD2 step 2.7 — extracted from AssembleStep.tsx:
//   - JSX L1796–1884 (the readiness Card)
//   - derivations at L927–933 (sceneReadyCount, missingCount,
//     allAssetsReady, hasMaster, totalDurationSec)
//
// Status panel summarising master footage + per-scene asset coverage
// + total reel duration. Read-only — no actions, just CTAs.

import { Link } from "react-router-dom";
import { formatMs, isSceneAssetReady } from "@reelchain/shared";
import { Card } from "../../components/ui/Card.tsx";
import { formatBytes } from "../../lib/blobStore.ts";
import { usePieceStore } from "../../store/piece.ts";

export function ReadinessPanel() {
  const pieceId = usePieceStore((s) => s.piece.id);
  const masterFootage = usePieceStore((s) => s.piece.masterFootage);
  const scenes = usePieceStore((s) => s.piece.storyboard.scenes);

  const hasMaster = !!masterFootage;
  const sceneReadyCount = scenes.filter((s) => isSceneAssetReady(s)).length;
  const missingCount = scenes.length - sceneReadyCount;
  const allAssetsReady = missingCount === 0 && scenes.length > 0;
  const totalDurationSec = scenes.reduce((acc, s) => acc + s.durationSec, 0);

  return (
    <Card eyebrow="Readiness">
      <ul className="space-y-2 font-mono text-sm">
        <li className="flex items-start gap-3">
          <span
            className={[
              "px-2 py-0.5 text-[10px] uppercase tracking-widest border-2 border-ink whitespace-nowrap",
              hasMaster ? "bg-ink text-bone" : "bg-gold-glow text-ink",
            ].join(" ")}
          >
            {hasMaster ? "✓ master" : "⚠ no master"}
          </span>
          <span className="text-ink/80 pt-0.5">
            {hasMaster && masterFootage ? (
              masterFootage.fileMeta ? (
                <>
                  Master footage uploaded ·{" "}
                  {formatMs(masterFootage.fileMeta.durationMs)} ·{" "}
                  {masterFootage.fileMeta.width}×
                  {masterFootage.fileMeta.height} ·{" "}
                  {formatBytes(masterFootage.fileMeta.sizeBytes)}
                </>
              ) : (
                // v0.36-phase-B10.8 — fileMeta missing recovery copy.
                // The blob is still in IDB (hasMaster true); only the
                // metadata is lost. Direct the user to the Assets step
                // where the fileMeta recovery prompt lives.
                <>
                  Master footage present, but metadata is missing.{" "}
                  <Link
                    to={`/piece/${pieceId}/assets`}
                    className="underline text-gold-deep hover:no-underline"
                  >
                    Re-upload from Assets
                  </Link>{" "}
                  to restore it.
                </>
              )
            ) : (
              <>
                No master footage yet. The HTML still assembles and looks for{" "}
                <code className="font-mono bg-ink/5 px-1">./footage.mp4</code>{" "}
                at runtime.{" "}
                <Link
                  to={`/piece/${pieceId}/assets`}
                  className="text-gold-deep underline underline-offset-2"
                >
                  Upload one →
                </Link>
              </>
            )}
          </span>
        </li>
        <li className="flex items-start gap-3">
          <span
            className={[
              "px-2 py-0.5 text-[10px] uppercase tracking-widest border-2 border-ink whitespace-nowrap",
              allAssetsReady ? "bg-ink text-bone" : "bg-gold-glow text-ink",
            ].join(" ")}
          >
            {allAssetsReady ? "✓ assets" : `⚠ ${missingCount} missing`}
          </span>
          <span className="text-ink/80 pt-0.5">
            {allAssetsReady ? (
              <>All {scenes.length} scenes have their assets ready.</>
            ) : (
              <>
                {missingCount} of {scenes.length} scenes still need assets.
                Assemble anyway to preview your script flow.{" "}
                <Link
                  to={`/piece/${pieceId}/assets`}
                  className="text-gold-deep underline underline-offset-2"
                >
                  Fix missing →
                </Link>
              </>
            )}
          </span>
        </li>
        <li className="flex items-start gap-3">
          <span className="px-2 py-0.5 text-[10px] uppercase tracking-widest border-2 border-ink whitespace-nowrap bg-bone text-ink">
            {scenes.length} scenes
          </span>
          <span className="text-ink/80 pt-0.5">
            Total reel duration: <strong>{totalDurationSec}s</strong>
          </span>
        </li>
      </ul>
    </Card>
  );
}
