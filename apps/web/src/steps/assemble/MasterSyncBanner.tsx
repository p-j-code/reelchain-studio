// apps/web/src/steps/assemble/MasterSyncBanner.tsx
//
// v0.38-phaseD2 step 2.8a — file move from AssembleStep.tsx L2995–3124.
// Component body, props, and imports preserved verbatim.
//
// v0.13 — Master video sync banner
//
// Shows the user whether the planned scene timing matches the actual
// uploaded master video. Three states:
//
//   1. No master uploaded yet → renders nothing.
//   2. Master uploaded, durations within 1s → small ✓ confirmation.
//   3. Master uploaded, durations diverge by >1s → loud warning with
//      one-click "Re-time from transcript" if a transcript exists, or
//      a deep link to Step 7 to record a transcript if not.
//
// The prompt builder ALSO clamps to master duration as a backstop —
// so even if the user ignores this banner, the assembled reel won't
// run past the master video. This banner is the user-visible
// surface so they understand what's happening.

import { useState } from "react";
import { type ContentPiece } from "@reelchain/shared";
import { Card } from "../../components/ui/Card.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { usePieceStore } from "../../store/piece.ts";

interface MasterSyncBannerProps {
  piece: ContentPiece;
  plannedTotalSec: number;
  onNavigateAssets: () => void;
}

export function MasterSyncBanner({
  piece,
  plannedTotalSec,
  onNavigateAssets,
}: MasterSyncBannerProps) {
  const applyTranscriptToScenes = usePieceStore(
    (s) => s.applyTranscriptToScenes,
  );
  const [applyMessage, setApplyMessage] = useState<string | null>(null);

  const master = piece.masterFootage;
  if (!master) {
    return (
      <Card eyebrow="Master video">
        <p className="font-editorial italic text-ink/70">
          No master video uploaded yet. Planned reel duration is{" "}
          <strong className="not-italic font-mono">
            {plannedTotalSec.toFixed(1)}s
          </strong>{" "}
          based on Step 5 script timing. Upload a master in{" "}
          <button
            onClick={onNavigateAssets}
            className="text-gold-deep underline underline-offset-2 hover:no-underline"
          >
            Step 07 · Assets
          </button>{" "}
          for accurate playback.
        </p>
      </Card>
    );
  }

  const masterDurSec = master.fileMeta.durationMs / 1000;
  const delta = masterDurSec - plannedTotalSec;
  const inSync = Math.abs(delta) < 1;
  const hasTranscript = !!master.transcript;
  const isStale =
    hasTranscript && master.transcript!.sourceFileRef !== master.fileRef;

  function handleRetimeClick() {
    setApplyMessage(null);
    const warnings = applyTranscriptToScenes("auto", true);
    setApplyMessage(
      warnings.length === 0
        ? "✓ Re-timed scenes from transcript. Generate the reel below."
        : "Done with warnings: " + warnings.join("; "),
    );
  }

  if (inSync) {
    return (
      <Card eyebrow="Master video sync">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="font-mono text-sm text-ink/80">
            Master {masterDurSec.toFixed(1)}s · Planned scenes{" "}
            {plannedTotalSec.toFixed(1)}s · Δ {Math.abs(delta).toFixed(1)}s
          </div>
          <span className="bg-ink text-bone px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest border-2 border-ink">
            ✓ in sync
          </span>
        </div>
      </Card>
    );
  }

  // Mismatch path — loud, actionable.
  return (
    <Card eyebrow="⚠ Master video sync — mismatch">
      <div className="font-mono text-sm text-ink/80 mb-3">
        Master{" "}
        <strong className="not-italic">{masterDurSec.toFixed(1)}s</strong> ·
        Planned scenes{" "}
        <strong className="not-italic">{plannedTotalSec.toFixed(1)}s</strong> ·
        Δ{" "}
        <span className="text-alert">
          {delta > 0 ? "+" : ""}
          {delta.toFixed(1)}s
        </span>
      </div>
      <p className="font-editorial italic text-ink/80 mb-4">
        The reel will be clamped to the master's real duration in the prompt,
        but per-scene boundaries may still feel off because they came from Step
        5's planned timing.{" "}
        {hasTranscript && !isStale
          ? "Re-time scenes from the transcript for accurate boundaries."
          : "Transcribe the master in Step 7 to get accurate scene boundaries."}
      </p>
      <div className="flex flex-wrap gap-2">
        {hasTranscript && !isStale ? (
          <Button variant="gold" onClick={handleRetimeClick}>
            Re-time scenes from transcript
          </Button>
        ) : (
          <Button variant="gold" onClick={onNavigateAssets}>
            ← Open Step 07 (transcribe master)
          </Button>
        )}
        {applyMessage && (
          <span className="self-center text-sm text-green-700">
            {applyMessage}
          </span>
        )}
      </div>
    </Card>
  );
}
