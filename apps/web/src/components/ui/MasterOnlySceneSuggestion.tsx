// v0.28.0g — Master-only scene affordance for AssetsStep.
//
// When a scene's only visual is the master video (composition
// solo / lower_third + primary kind master_video), the AssetsStep
// previously rendered a quiet "no upload needed" message. Useful
// for scenes that genuinely should be talking-head — not so useful
// for scenes where the user might want to ADD a stock photo, an
// AI image, or a B-roll clip but had no obvious entrypoint to
// surface that desire.
//
// This component sits in those scenes' AssetsStep tile and offers
// four one-click actions:
//
//   + AI image    + Stock image    + AI video    + Stock video
//
// Each calls the new `addAssetSlot` store action (piece.ts), which:
//   - Sets the secondary pane's kind to the chosen value.
//   - Flips composition from solo / lower_third → pip_top_right so
//     the new asset has somewhere to live without overwriting the
//     master view.
//   - Seeds a heuristic prompt via buildPromptForSlot.
//
// After the click, AssetsStep re-renders and shows the standard
// PaneAssetUpload UI for the new pane, with the heuristic prompt
// already populated. The user can copy that prompt into Midjourney /
// Sora / etc., or run Stage 2 in AssembleStep for an AI-tuned
// version.
//
// Visual treatment: dashed-border bone tile so it reads as a "drop
// zone" / "add" affordance — distinct from a regular populated
// pane upload. Font-mono buttons match AssetsStep's existing
// button conventions.

import type { Scene } from "@reelchain/shared";

interface Props {
  scene: Scene;
  onAdd: (
    sceneId: string,
    kind: "ai_image" | "stock_image" | "ai_video" | "stock_video",
  ) => void;
}

interface ButtonSpec {
  label: string;
  kind: "ai_image" | "stock_image" | "ai_video" | "stock_video";
}

const BUTTONS: ReadonlyArray<ButtonSpec> = [
  { label: "+ AI image", kind: "ai_image" },
  { label: "+ Stock image", kind: "stock_image" },
  { label: "+ AI video", kind: "ai_video" },
  { label: "+ Stock video", kind: "stock_video" },
];

export function MasterOnlySceneSuggestion({ scene, onAdd }: Props) {
  return (
    <div
      data-testid="master-only-suggestion"
      className="border-2 border-dashed border-ink/30 bg-bone/40 p-3 space-y-2"
    >
      <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-ink/60">
        Master-only scene — add an overlay?
      </div>
      <div className="grid grid-cols-2 gap-2">
        {BUTTONS.map((b) => (
          <button
            key={b.kind}
            type="button"
            onClick={() => onAdd(scene.id, b.kind)}
            data-asset-kind={b.kind}
            className="btn-slam bg-bone text-ink hover:bg-gold-glow text-[11px] py-1.5"
          >
            {b.label}
          </button>
        ))}
      </div>
      <div className="text-[10px] text-ink/50 leading-snug">
        Composition will switch to PIP top-right; master video stays as
        the main view. You can change the prompt or fit later.
      </div>
    </div>
  );
}
