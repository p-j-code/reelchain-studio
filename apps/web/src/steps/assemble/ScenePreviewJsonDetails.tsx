// apps/web/src/steps/assemble/ScenePreviewJsonDetails.tsx
//
// v0.38-phaseD2 step 2.4 — extracted from AssembleStep.tsx L2459–2479.
//
// Collapsible <details> block showing the v0.15 scene-shape JSON that
// gets sent to the AI. Debug-only; doesn't drive any production flow.

import { usePieceStore } from "../../store/piece.ts";

export function ScenePreviewJsonDetails() {
  const scenes = usePieceStore((s) => s.piece.storyboard.scenes);

  return (
    <details className="border-2 border-ink/10 bg-bone p-4">
      <summary className="cursor-pointer font-mono text-xs uppercase tracking-widest text-ink/60 hover:text-ink">
        Preview scene data sent to the AI ({scenes.length} scenes)
      </summary>
      <pre className="mt-3 bg-ink/5 border-2 border-ink p-3 font-mono text-[10px] leading-relaxed whitespace-pre-wrap break-words max-h-96 overflow-y-auto">
        {JSON.stringify(
          scenes.map((s) => ({
            id: s.id,
            composition: s.composition ?? "solo",
            primary: s.primary,
            secondary: s.secondary,
            tertiary: s.tertiary,
            voice: s.voice,
            durationSec: s.durationSec,
          })),
          null,
          2,
        )}
      </pre>
    </details>
  );
}
