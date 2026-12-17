// apps/web/src/steps/assemble/CaptionGenerationSection.tsx
//
// v0.38-phaseD2 step 2.18 — extracted from AssembleStep.tsx JSX
// L2397–2402 (the CaptionGeneratePanel wrapper).
//
// v0.35.0 — Caption + Hashtag Generator. Ephemeral component state
// (no persistence to piece). Renders an "Add a transcript first"
// placeholder when the piece has no transcript, so the AI never
// produces a generic caption from title alone.

import { CaptionGeneratePanel } from "../../components/ui/CaptionGeneratePanel.tsx";
import { usePieceStore } from "../../store/piece.ts";

export function CaptionGenerationSection() {
  const piece = usePieceStore((s) => s.piece);
  return <CaptionGeneratePanel piece={piece} />;
}
