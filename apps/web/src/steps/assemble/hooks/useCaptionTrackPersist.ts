// apps/web/src/steps/assemble/hooks/useCaptionTrackPersist.ts
//
// v0.38-phaseD2 step 2.20 — extracted from AssembleStep.tsx L777–789.
//
// v0.14 — Persist the freshly-derived caption track onto the piece so
// the export pipeline + downstream consumers see the same data the
// overlay shows. Trigger on transcript-or-script changes only;
// PreviewSection's live caption-track memo keeps the overlay snappy
// regardless.
//
// Per the inventory: PreviewSection's `captionTrack` memo stays where
// it is (the live overlay needs the live value). This hook does its
// own derivation (driven by transcript / script stamps) for the
// persistence write only.

import { useEffect } from "react";
import { buildLocalCaptionTrack } from "../../../lib/renderPiece.ts";
import { usePieceStore } from "../../../store/piece.ts";

export function useCaptionTrackPersist(): void {
  const piece = usePieceStore((s) => s.piece);
  const setCaptionTrack = usePieceStore((s) => s.setCaptionTrack);

  const transcriptStamp =
    piece.masterFootage?.transcript?.createdAt ??
    piece.masterFootage?.transcript?.sourceFileRef ??
    "";
  const scriptStamp = piece.script.lines
    .map((l) => `${l.id}:${l.voice.length}:${l.durationSec}`)
    .join("|");

  useEffect(() => {
    const captionTrack = buildLocalCaptionTrack(piece);
    if (!captionTrack) return;
    setCaptionTrack(captionTrack);
    // setCaptionTrack is a stable Zustand selector; piece is read
    // inside the effect for the derivation, not as a dep
    // (matching the original L777–789 semantics).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transcriptStamp, scriptStamp]);
}
