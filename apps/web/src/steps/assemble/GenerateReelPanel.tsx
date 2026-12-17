// apps/web/src/steps/assemble/GenerateReelPanel.tsx
//
// v0.38-phaseD2 step 2.12 — extracted from AssembleStep.tsx JSX L1960–1980.
//
// Wraps PipelineRunner + AutoDerivePolicyControl +
// DiffThresholdsAdvancedDisclosure. The `promptCardRef` is forwarded
// from the parent so OutputPanel's "Re-generate HTML" button can
// scroll to this card. See inventory §"Cross-component data flow"
// §promptCardRef.

import type { RefObject } from "react";
import { Card } from "../../components/ui/Card.tsx";
import { PipelineRunner } from "../../components/ui/PipelineRunner.tsx";
import { useRebuildAssembledReel } from "../../lib/useRebuildAssembledReel.ts";
import { usePieceStore } from "../../store/piece.ts";
import { useProfileStore } from "../../store/profile.ts";
import { AutoDerivePolicyControl } from "./AutoDerivePolicyControl.tsx";
import { DiffThresholdsAdvancedDisclosure } from "./DiffThresholdsAdvancedDisclosure.tsx";

interface GenerateReelPanelProps {
  promptCardRef: RefObject<HTMLDivElement>;
}

export function GenerateReelPanel({ promptCardRef }: GenerateReelPanelProps) {
  const piece = usePieceStore((s) => s.piece);
  const profile = useProfileStore((s) => s.profile);
  const rebuildAssembledReel = useRebuildAssembledReel();

  return (
    <div ref={promptCardRef}>
      <Card eyebrow="Generate the reel">
        <p className="font-editorial italic text-sm text-ink/70 mb-4">
          v0.16 — generation runs in three small stages, each its own
          JSON-only AI prompt. The deterministic compositionRenderer turns the
          plans into HTML so splits and picture-in-picture can never drop
          assets. Each stage works on any free-tier chat (Claude / ChatGPT /
          Gemini); each is independently re-runnable.
        </p>
        {/* v0.17 — Phase-4 auto-derive policy toggle */}
        <AutoDerivePolicyControl piece={piece} />
        {/* v0.18 — Phase-5 advanced diff sensitivity disclosure */}
        <DiffThresholdsAdvancedDisclosure piece={piece} />
        <PipelineRunner
          piece={piece}
          profile={profile}
          onRebuild={rebuildAssembledReel}
        />
      </Card>
    </div>
  );
}
