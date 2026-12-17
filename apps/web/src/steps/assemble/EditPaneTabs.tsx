// apps/web/src/steps/assemble/EditPaneTabs.tsx
//
// v0.38-phaseD2 step 2.22 — file move from AssembleStep.tsx L2556–2771.
// Component body, props, and the `tabBtnClass` helper preserved
// verbatim.
//
// EditPaneTabs (v0.30 Phase 4d)
// ─────────────────────────────
// Right-pane tab strip for the Preview & Export card. Hosts the Scene
// tab (SceneCard mount — composition + kind pickers + per-card props
// + anchor coords + caption overrides + plan rationale + per-pane
// upload affordance) and the Captions tab (piece-wide
// CaptionStudioPanel). Both mount points are passthroughs — props are
// copied verbatim from their pre-Phase-4d call sites so the diff stays
// mechanical and the components keep their original prop shapes.
//
// Tab state is owned by PreviewSection (the parent of this component
// after D2). The empty-state placeholder's "Edit captions for the
// whole reel" button and the Captions tab's "Per-scene overrides live
// in the Scene tab" hint strip flip activeTab without prop drilling.
//
// Visual treatment: matches the SizePicker / StatusMoodPicker
// segmented-button style in SceneTweakPanel — bone background with a
// 3px gold shadow when active, plain bone with an ink border when
// idle. Uppercase label-eyebrow text. Border-b-2 ink/10 separator
// below the strip ties it visually to the panel content.

import { memo } from "react";
import { Link } from "react-router-dom";
import {
  DEFAULT_CAPTION_TEMPLATE_ID,
  type CaptionTemplate,
  type CaptionTrack,
  type ContentPiece,
  type Scene,
  type SoundEffectEvent,
  type VisualSource,
} from "@reelchain/shared";
import { Button } from "../../components/ui/Button.tsx";
import { CaptionStudioPanel } from "../../components/ui/CaptionStudioPanel.tsx";
import { SceneCard } from "../../components/ui/SceneCard.tsx";
import { SfxPanel } from "./SfxPanel.tsx";

// v0.38-phase-5 — the right-pane tab union. "sfx" joins the original
// "scene" / "captions" pair from v0.30 Phase 4d.
export type EditPaneTab = "scene" | "captions" | "sfx";

interface EditPaneTabsProps {
  activeTab: EditPaneTab;
  onTabChange: (tab: EditPaneTab) => void;
  selectedScene: Scene | null;
  scenes: Scene[];
  piece: ContentPiece;
  resolvedStyle: {
    caption?: { defaultPosition?: string };
    animation?: { entrance?: string };
  };
  resolvedCaptionTemplate: CaptionTemplate;
  captionTrack: CaptionTrack | null;
  onPatchComposition: (
    patch: Partial<
      Pick<Scene, "composition" | "primary" | "secondary" | "tertiary">
    >,
  ) => void;
  onPatchPane: (
    pane: "primary" | "secondary" | "tertiary",
    patch: Partial<VisualSource>,
  ) => void;
  onTweakPatch: (patch: Partial<Scene>) => void;
  onCaptionOverridePatch: (
    patch: Partial<import("@reelchain/shared").SceneCaptionOverrides> | null,
  ) => void;
  onSelectPreset: (id: string) => void;
  onPatchCaptionOverrides: (patch: Record<string, unknown>) => void;
  onResetCaptionToPreset: () => void;
  // v0.38-phase-5 — SFX tab wiring.
  onAddSfxEvent: (event: SoundEffectEvent) => void;
  onRemoveSfxEvent: (eventId: string) => void;
  onSfxSeekTo: (sec: number) => void;
}

function tabBtnClass(active: boolean): string {
  // Same active/idle treatment used by SizePicker / StatusMoodPicker:
  // bone bg + 3px gold shadow when active, plain bone + ink border
  // when idle. label-eyebrow text scale + tracking.
  const base = "label-eyebrow px-4 py-2 border-2 bg-bone transition-shadow";
  if (active) {
    return `${base} border-ink shadow-[3px_3px_0_var(--gold,#c9a961)]`;
  }
  return `${base} border-ink/30 text-ink/60 hover:border-ink hover:text-ink`;
}

// v0.31.0e — Memoised. The piece-shaped `piece` prop is the only
// reference that changes on every store mutation (mutateCurrent
// replaces piece wholesale, so the reference flips on every write —
// even writes to unrelated state like the assembledReel cache or
// per-scene mutations the Captions tab doesn't care about). Until
// the v0.31.0f follow-up narrows the prop API to the specific fields
// this component actually reads, the memo's effective shielding is
// limited: when `piece` flips, EditPaneTabs re-renders. But when
// only the other props flip (e.g. a render that doesn't touch the
// piece reference — which is rare because mutateCurrent owns most
// of them), the memo bails. The bigger near-term win is that this
// memo prevents an unmemoised parent render that ALSO doesn't
// change `piece` from cascading into here.
export const EditPaneTabs = memo(function EditPaneTabs({
  activeTab,
  onTabChange,
  selectedScene,
  scenes,
  piece,
  resolvedStyle,
  resolvedCaptionTemplate,
  captionTrack,
  onPatchComposition,
  onPatchPane,
  onTweakPatch,
  onCaptionOverridePatch,
  onSelectPreset,
  onPatchCaptionOverrides,
  onResetCaptionToPreset,
  onAddSfxEvent,
  onRemoveSfxEvent,
  onSfxSeekTo,
}: EditPaneTabsProps) {
  return (
    <div>
      {/* Tab strip — segmented buttons mirroring the SceneTweakPanel
          picker visual language. Border-b separator ties the strip
          to the panel body below. */}
      <div className="flex gap-2 mb-4 border-b-2 border-ink/10 pb-3">
        <button
          type="button"
          onClick={() => onTabChange("scene")}
          className={tabBtnClass(activeTab === "scene")}
        >
          Scene
        </button>
        <button
          type="button"
          onClick={() => onTabChange("captions")}
          className={tabBtnClass(activeTab === "captions")}
        >
          Captions
        </button>
        <button
          type="button"
          onClick={() => onTabChange("sfx")}
          className={tabBtnClass(activeTab === "sfx")}
        >
          SFX
        </button>
      </div>

      {activeTab === "sfx" ? (
        <SfxPanel
          piece={piece}
          onAddSfxEvent={onAddSfxEvent}
          onRemoveSfxEvent={onRemoveSfxEvent}
          onSeekTo={onSfxSeekTo}
        />
      ) : activeTab === "scene" ? (
        selectedScene ? (
          <SceneCard
            scene={selectedScene}
            index={scenes.findIndex((s) => s.id === selectedScene.id)}
            onPatchComposition={onPatchComposition}
            onPatchPane={onPatchPane}
            onTweakPatch={onTweakPatch}
            onCaptionOverridePatch={onCaptionOverridePatch}
            resolvedStyle={resolvedStyle}
            pieceCaptionTemplate={resolvedCaptionTemplate}
            formatVersion={piece.rendererFormatVersion ?? "v26"}
            // v0.28.0s — Per-pane upload affordance lives inside
            // SceneCard when this context is supplied. Lets the user
            // upload AI/stock images & videos for the active scene
            // without hopping to AssetsStep, and shows an inline
            // master-footage uploader when a pane wants master_video
            // and the piece is fresh. Storyboard renders the same
            // SceneCard but does NOT pass this — its asset uploads
            // stay in AssetsStep.
            assetUploadContext={{
              pieceId: piece.id,
              hasMaster: !!piece.masterFootage,
            }}
          />
        ) : (
          // No scene selected — friendly placeholder so the right
          // pane doesn't sit empty at xl:+. Below xl the placeholder
          // stacks under the iframe; on a typical scroll it adds
          // maybe 200px of vertical, a fair price for keeping the
          // slot visible. v0.30 Phase 4d — placeholder now carries
          // an explicit "Edit captions for the whole reel" button so
          // users without a scene picked can still reach the
          // piece-level CaptionStudioPanel without first scene-
          // picking just to dismiss the empty state.
          <div className="border-2 border-dashed border-ink/15 bg-bone p-6 flex items-center justify-center text-center min-h-[200px] xl:min-h-[600px]">
            <div className="max-w-xs">
              <div className="font-display uppercase tracking-wider text-2xl text-ink/40 mb-2">
                Edit scene in place
              </div>
              <p className="font-editorial italic text-sm text-ink/60 leading-snug mb-4">
                Click a scene chip above to edit its composition, panes, and
                overrides here without leaving the preview.
              </p>
              <Button variant="bone" onClick={() => onTabChange("captions")}>
                Edit captions for the whole reel
              </Button>
            </div>
          </div>
        )
      ) : (
        // Captions tab — piece-wide CaptionStudioPanel. Above it: the
        // draft-mode banner (preserved from the deleted standalone
        // Caption studio Card — real signal for users who haven't
        // transcribed yet) and a hint strip pointing back to the
        // Scene tab for per-scene overrides.
        <div className="max-h-[600px] overflow-y-auto pr-1">
          {captionTrack?.isDraft ? (
            <div className="mb-4 px-3 py-2 border-2 border-gold-deep/30 bg-gold-glow/40 font-mono text-xs text-gold-deep">
              Showing a draft built from your script. Record + transcribe in
              <Link
                to={`/piece/${piece.id}/assets`}
                className="underline underline-offset-2 mx-1"
              >
                Step 7
              </Link>
              to caption from real audio.
            </div>
          ) : null}
          <div className="mb-4 px-3 py-2 border-2 border-ink/10 bg-ink/[0.02] font-mono text-xs text-ink/70 leading-relaxed">
            Affects every scene. Per-scene overrides live in the
            <button
              type="button"
              onClick={() => onTabChange("scene")}
              className="underline underline-offset-2 mx-1"
            >
              Scene tab
            </button>
            (open a scene to access them).
          </div>
          <CaptionStudioPanel
            presetId={piece.captionTemplateId ?? DEFAULT_CAPTION_TEMPLATE_ID}
            resolvedTemplate={resolvedCaptionTemplate}
            hasOverrides={
              !!piece.captionTemplateOverrides &&
              Object.keys(piece.captionTemplateOverrides).length > 0
            }
            recommendedCaptionTemplateId={piece.recommendedCaptionTemplateId}
            onSelectPreset={onSelectPreset}
            onPatchOverrides={onPatchCaptionOverrides}
            onResetToPreset={onResetCaptionToPreset}
          />
        </div>
      )}
    </div>
  );
});
