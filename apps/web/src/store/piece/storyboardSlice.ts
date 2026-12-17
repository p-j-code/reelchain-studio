// apps/web/src/store/piece/storyboardSlice.ts
//
// v0.38-phaseD1 — extracted from the monolithic store/piece.ts.
//
// Storyboard scene mutations: composition, panes, list items,
// blueprint apply, planner apply (v26 and v27 paths), and the
// system-driven setStoryboardScenes replacement used by the
// master-change orchestrator.
//
// All per-piece mutations go through mutateCurrent. Direct set() is
// forbidden in this file. The two `apply*PlanEntryToScene` helpers
// live in ./storyboardHelpers.js so this slice stays under the
// 700-line cap.

import type { StateCreator } from "zustand";

import {
  expandTemplate,
  generateSceneId,
  REEL_TEMPLATE_BLUEPRINTS,
  buildPromptForSlot,
  type AssetKind,
  type CompositionPlanEntry,
  type ReelTemplateName,
  type Scene,
  type SceneTreatment,
  type SoundEffectEvent,
  type TransitionSpec,
  type V27ParsedPlanEntry,
  type VisualSource,
} from "@reelchain/shared";
import { useProfileStore } from "../profile.js";

import { mutateCurrent, stampScene } from "./mutateHelpers.js";
import {
  applyPlanEntryToScene,
  applyV27PlanEntryToScene,
} from "./storyboardHelpers.js";
import type { PieceStore } from "./index.js";

/**
 * Pure factory — builds the Scene object for a new "Generate next from this"
 * child scene. Extracted so smoke tests can call it without the Zustand store.
 */
export function buildLinkedSceneSpec(
  parentSlotKey: string,
  imagePrompt: string,
  existingSceneCount: number,
): Scene {
  return {
    id: generateSceneId(),
    index: existingSceneCount,
    composition: "solo",
    primary: {
      kind: "ai_image",
      parentAssetId: parentSlotKey,
      imagePrompt,
      imagePromptSource: "heuristic" as const,
    },
    voice: "",
    visualBrief: "",
    durationSec: 5,
    treatment: "" as SceneTreatment,
    assetKind: "ai_image" as AssetKind,
  };
}

export interface StoryboardSlice {
  setScenes: (scenes: Scene[]) => void;
  /**
   * v0.27.6 — Replace `piece.storyboard.scenes` with a fresh batch
   * derived from the current `piece.script.lines`, and stamp
   * `storyboard.seededFromScriptAt` so the StoryboardStep staleness
   * banner clears.
   */
  seedScenesFromScript: (scenes: Scene[]) => void;
  /**
   * v0.9.1 — Patch any subset of {captionPosition, fontSizeScale,
   * animationOverride, handX, handY, statusMood, sizeBucket} for a
   * single scene. Passing undefined for a key clears that override.
   */
  patchScene: (
    sceneId: string,
    patch: Partial<
      Pick<
        Scene,
        | "captionPosition"
        | "fontSizeScale"
        | "animationOverride"
        | "handX"
        | "handY"
        | "statusMood"
        | "sizeBucket"
      >
    >,
  ) => void;
  /** Patch a scene's composition shape AND/OR per-pane VisualSources. */
  patchSceneComposition: (
    sceneId: string,
    patch: Partial<
      Pick<Scene, "composition" | "primary" | "secondary" | "tertiary">
    >,
  ) => void;
  /** v0.27.6d — Clear a scene's `planRationale` annotation. */
  clearScenePlanRationale: (sceneId: string) => void;
  /** Patch a single pane's VisualSource. */
  patchScenePane: (
    sceneId: string,
    pane: "primary" | "secondary" | "tertiary",
    patch: Partial<VisualSource>,
  ) => void;
  /** Apply an AI-returned composition plan (v26 path). */
  applyCompositionPlan: (plan: CompositionPlanEntry[]) => void;
  /** v0.27.6b — Apply a v27 template-first composition plan. */
  applyV27CompositionPlan: (plan: V27ParsedPlanEntry[]) => void;
  /** v0.31.0p — Apply a cookbook reel-template blueprint. */
  applyReelTemplateBlueprint: (templateName: ReelTemplateName) => void;
  /** v0.38-phase-3 — Set the out-transition on a scene. Passing null
   *  resets it to the default hard cut. Invalidates assembledReel. */
  setSceneTransition: (sceneId: string, transition: TransitionSpec | null) => void;
  setSceneListItems: (sceneId: string, items: string[]) => void;
  setSceneCaption: (sceneId: string, captionText: string) => void;
  /** v0.17 — Replace the storyboard scenes for the CURRENT piece in
   *  one shot. Used by `runFullDerivation` after a merge. */
  setStoryboardScenes: (scenes: Scene[]) => void;
  /**
   * v0.38-phase-5 (req #33) — Attach an SFX event to the current
   * piece, anchored to absolute reel time (`event.startSec`). These
   * are piece-level mutations (not scene-level): they push/filter
   * `piece.sfx`. Deliberately does NOT invalidate `assembledReel` —
   * SFX are NOT encoded into the baked HTML; the preview audio engine
   * (sfxScheduler) plays them externally, and export mixing happens
   * in phase 6 at mux time. Re-baking the iframe on every attach would
   * be a needless, jarring re-render.
   */
  addSfxEvent: (event: SoundEffectEvent) => void;
  /** v0.38-phase-5 — Remove an attached SFX event by its id. Same
   *  no-`assembledReel`-invalidation rule as addSfxEvent. */
  removeSfxEvent: (eventId: string) => void;
  /**
   * v0.38-phase-7 — Appends a new scene whose primary pane is a linked
   * ai_image child of the given parent slot. Used by the "Generate next
   * from this" affordance in AssetsStep. Does NOT set imageRef — the pane
   * is intentionally empty so the user can upload the generated image.
   * Invalidates assembledReel (new scene changes the baked HTML).
   */
  scaffoldLinkedImageScene: (
    parentSlotKey: string,
    imagePrompt: string,
  ) => void;
}

export const createStoryboardSlice: StateCreator<
  PieceStore,
  [],
  [],
  StoryboardSlice
> = (set) => ({
  // v0.18 — user-driven (manual reorder / delete / replace from
  // StoryboardStep). Stamp every scene so a follow-up auto
  // policy correctly defers. Note: distinct from
  // setStoryboardScenes which is system-driven (orchestrator
  // merge) and deliberately does NOT stamp.
  setScenes: (scenes) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        storyboard: {
          ...p.storyboard,
          scenes: scenes.map(stampScene),
        },
      })),
    ),

  // v0.27.6 — Discard-and-rebuild from script. Stamps
  // seededFromScriptAt to the current script.lastEditedAt so
  // the StoryboardStep banner clears. Does NOT stamp per-scene
  // lastEditedAt (the scenes are freshly seeded, so the
  // "lastEditedAt is recent" auto-policy gates work correctly).
  // Invalidates assembledReel — the new scene composition
  // produces different HTML.
  seedScenesFromScript: (scenes) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        const seedTimestamp =
          p.script.lastEditedAt ?? new Date().toISOString();
        return {
          ...p,
          storyboard: {
            ...p.storyboard,
            scenes,
            seededFromScriptAt: seedTimestamp,
          },
          assembledReel: undefined,
        };
      }),
    ),

  // v0.9.1 — patch one scene's per-scene fine controls. The
  // ...patch spread handles SET (concrete value) and CLEAR
  // (undefined) in the same path. Invalidates assembledReel so
  // the user is prompted to regenerate — same UX rule as the
  // piece-level setPieceVisualIdentity action.
  // v0.18 — user-driven (slider/toggle in scene tweak panel).
  // Stamp.
  patchScene: (sceneId, patch) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        storyboard: {
          ...p.storyboard,
          scenes: p.storyboard.scenes.map((sc) =>
            sc.id === sceneId
              ? stampScene({ ...sc, ...patch })
              : sc,
          ),
        },
        assembledReel: undefined,
      })),
    ),

  // v0.38-phase-3 — Set per-scene out-transition. Follows patchScene
  // pattern exactly: mutateCurrent + stampScene + assembledReel clear.
  setSceneTransition: (sceneId, transition) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        storyboard: {
          ...p.storyboard,
          scenes: p.storyboard.scenes.map((sc) =>
            sc.id === sceneId
              ? stampScene({ ...sc, outTransition: transition ?? undefined })
              : sc,
          ),
        },
        assembledReel: undefined,
      })),
    ),

  // ── v0.15 actions (composition + visual sources) ─────────

  patchSceneComposition: (
    sceneId: string,
    patch: Partial<
      Pick<Scene, "composition" | "primary" | "secondary" | "tertiary">
    >,
  ) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        const scenes = p.storyboard.scenes.map((sc) => {
          if (sc.id !== sceneId) return sc;
          // v0.18 — user-driven (composition / pane kind
          // picker in StoryboardStep). Stamp.
          return stampScene({ ...sc, ...patch });
        });
        return {
          ...p,
          storyboard: { ...p.storyboard, scenes },
          // Invalidate the assembled reel — composition changes
          // demand a re-render. Same UX rule as
          // setPieceVisualIdentity / patchScene.
          assembledReel: undefined,
        };
      }),
    ),

  // v0.27.6d — Clear AI plan rationale on one scene. Used by
  // the StoryboardStep "Override" affordance: when the user
  // intends to change the scene, the AI's reasoning becomes
  // misleading next to the new (human-picked) editorial state.
  // Pure annotation clear — no composition / pane / asset
  // mutation. assembledReel is left intact because no visual
  // field changed; an Override click that doesn't follow up
  // with a picker change shouldn't trigger a re-render.
  clearScenePlanRationale: (sceneId: string) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        const scenes = p.storyboard.scenes.map((sc) => {
          if (sc.id !== sceneId) return sc;
          if (sc.planRationale === undefined) return sc;
          const next = { ...sc };
          delete next.planRationale;
          return next;
        });
        return {
          ...p,
          storyboard: { ...p.storyboard, scenes },
        };
      }),
    ),

  patchScenePane: (
    sceneId: string,
    pane: "primary" | "secondary" | "tertiary",
    patch: Partial<VisualSource>,
  ) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        // v0.29.0p — Hoist profile read OUT of scenes.map. Used by
        // the heuristic-prompt seeder below; reading once per
        // action call is cheaper than once per scene, and the
        // profile snapshot is stable across the loop.
        const profile = useProfileStore.getState().profile;
        const scenes = p.storyboard.scenes.map((sc) => {
          if (sc.id !== sceneId) return sc;
          const existing: VisualSource =
            (sc[pane] as VisualSource | undefined) ?? { kind: "none" };
          const next: VisualSource = { ...existing, ...patch };
          // v0.29.0p — Heuristic prompt seed on kind change.
          //
          // When the user picks ai_image / stock_image / ai_video
          // / stock_video from the kind picker (SceneCard's
          // PaneControls), patchScenePane is the entry point.
          // Pre-v0.29.0p we did a plain spread merge, so the new
          // pane shipped with no imagePrompt / videoPrompt /
          // stockSearchQuery — which silently hid the "Or
          // generate externally" block in PaneAssetUpload's
          // empty state. Users saw a kind picker that "did
          // nothing visible".
          //
          // Fix: when patch.kind is one of the four asset kinds
          // AND the corresponding prompt field is still empty
          // on `next`, seed it via buildPromptForSlot (the same
          // dispatch addAssetSlot uses). Stamps *Source =
          // "heuristic" so the badge in PaneAssetUpload reads
          // "Default", and Stage 2's asset-prompt planner can
          // later upgrade to "ai" via applyAssetPrompts.
          //
          // We deliberately DO NOT overwrite an existing prompt:
          // toggling kind back-and-forth keeps the user's
          // hand-edited or AI-tuned prompt intact (the
          // !next.imagePrompt etc. guards). We also don't seed
          // for unrelated patches (file uploads, fitFocus, etc.)
          // because those leave patch.kind undefined.
          if (
            patch.kind === "ai_image"
            || patch.kind === "ai_video"
            || patch.kind === "stock_image"
            || patch.kind === "stock_video"
          ) {
            // Match addAssetSlot's collapse: stock_image /
            // stock_video both dispatch through "stock".
            const seedKind: "ai_image" | "ai_video" | "stock" =
              patch.kind === "stock_image"
                || patch.kind === "stock_video"
                ? "stock"
                : patch.kind;
            if (
              (patch.kind === "ai_image" && !next.imagePrompt)
              || (patch.kind === "ai_video" && !next.videoPrompt)
              || ((patch.kind === "stock_image"
                || patch.kind === "stock_video")
                && !next.stockSearchQuery)
            ) {
              const heuristicPrompt = buildPromptForSlot(
                { kind: seedKind } as {
                  kind: "ai_image" | "ai_video" | "stock";
                },
                {
                  visualBrief: sc.visualBrief,
                  voice: sc.voice,
                  treatment: sc.treatment,
                },
                profile ?? undefined,
              );
              if (patch.kind === "ai_image") {
                next.imagePrompt = heuristicPrompt;
                next.imagePromptSource = "heuristic";
              } else if (patch.kind === "ai_video") {
                next.videoPrompt = heuristicPrompt;
                next.videoPromptSource = "heuristic";
              } else {
                // stock_image | stock_video → stockSearchQuery
                next.stockSearchQuery = heuristicPrompt;
                next.stockSearchQuerySource = "heuristic";
              }
            }
          }
          // v0.18 — user-driven (pane kind change, file upload
          // finished, manual prompt edit, orphan re-attach via
          // DnD). Stamp. The orphan-attach path also routes
          // through this action — re-attaching an orphan
          // legitimately counts as a manual edit.
          return stampScene({ ...sc, [pane]: next });
        });
        return {
          ...p,
          storyboard: { ...p.storyboard, scenes },
          assembledReel: undefined,
        };
      }),
    ),

  applyCompositionPlan: (plan: CompositionPlanEntry[]) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        const planById = new Map<string, CompositionPlanEntry>();
        for (const entry of plan) planById.set(entry.sceneId, entry);
        const scenes = p.storyboard.scenes.map((sc) => {
          const entry = planById.get(sc.id);
          if (!entry) return sc;
          return applyPlanEntryToScene(sc, entry);
        });
        return {
          ...p,
          storyboard: { ...p.storyboard, scenes },
          // applyCompositionPlan does NOT invalidate the
          // assembledReel — the AssembleStep flow calls this
          // immediately before the renderer rebuilds the HTML
          // and saves a fresh assembledReel in the same tick.
        };
      }),
    ),

  // v0.27.6b — Template-first plan application. The parser
  // (`parseV27Plan`) has already expanded each entry into the
  // partial Scene shape; this action merges the expanded
  // fields onto each matching scene while preserving user-
  // uploaded asset refs (same preservation contract as
  // applyCompositionPlan). Decision 1 = B: no template name
  // persists on Scene — only the expansion's
  // composition / primary / secondary / mood / captionPosition
  // plus the optional planRationale.
  applyV27CompositionPlan: (plan: V27ParsedPlanEntry[]) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        const planById = new Map<string, V27ParsedPlanEntry>();
        for (const entry of plan) planById.set(entry.sceneId, entry);
        const scenes = p.storyboard.scenes.map((sc) => {
          const entry = planById.get(sc.id);
          if (!entry) return sc;
          return applyV27PlanEntryToScene(sc, entry);
        });
        return {
          ...p,
          storyboard: { ...p.storyboard, scenes },
          // Same no-invalidation rationale as
          // applyCompositionPlan — AssembleStep re-renders
          // in the same tick.
        };
      }),
    ),

  // v0.31.0p — Apply a cookbook reel-template blueprint.
  //
  // Replaces piece.storyboard.scenes with one fresh Scene per
  // blueprint beat. Each scene uses the named SceneTemplate's
  // default props (via expandTemplate(name, {})) and gets a
  // fresh generateSceneId() so the existing rebuild loop
  // treats it as a brand-new scene.
  //
  // No merge — wholesale replacement. The caller in IdeationStep
  // owns the confirm gate when the storyboard is non-empty.
  //
  // Stamping mirrors deriveScenesFromScript exactly:
  //   - id, index (1-based)
  //   - treatment / assetKind legacy fields (v0.14 back-compat)
  //   - voice / visualBrief left empty — the blueprint seeds
  //     STRUCTURE only; the user authors content per scene
  //     after apply
  //   - durationSec defaults to 4 (cookbook beat baseline; the
  //     spec calls out "two sides, one verdict, done in 4s")
  //   - composition / primary / secondary / tertiary / mood /
  //     captionPosition / statusMood / handX / handY spread
  //     from expandTemplate's ExpandedSceneFields output
  //
  // Unknown templateName silently no-ops (defensive — typed
  // surface should never let this happen, but a runtime guard
  // protects against a hand-edited store).
  applyReelTemplateBlueprint: (templateName) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        const blueprint = REEL_TEMPLATE_BLUEPRINTS[templateName];
        if (!blueprint || blueprint.length === 0) return p;

        const newScenes: Scene[] = blueprint.map((beat, i) => {
          const expanded = expandTemplate(beat.template, {});
          const scene: Scene = {
            id: generateSceneId() ?? `scene-${templateName}-${i}`,
            index: i + 1,
            // Legacy v0.14 back-compat fields — same shape as
            // deriveScenesFromScript / refreshPieceToV27 stamp.
            // The renderer ignores these on v15+ scenes.
            treatment: "talking_head_full",
            assetKind: "talking_head",
            // Blueprint apply has no script context — voice and
            // visualBrief are empty. The user authors content
            // via the inline editor after apply (per spec, the
            // blueprint seeds STRUCTURE; CONTENT comes from
            // cookbook defaults + user edits).
            voice: "",
            visualBrief: "",
            // 4s is the cookbook-aligned baseline beat length.
            // Per-scene tweaks come through the existing
            // duration controls in StoryboardStep.
            durationSec: 4,
            // Composition + panes + scene-level mood/caption/
            // statusMood/anchor coords from the template's
            // expand-with-defaults output. Spreads are gated so
            // undefined fields don't linger in persisted JSON.
            composition: expanded.composition,
            ...(expanded.primary ? { primary: expanded.primary } : {}),
            ...(expanded.secondary
              ? { secondary: expanded.secondary }
              : {}),
            ...(expanded.tertiary
              ? { tertiary: expanded.tertiary }
              : {}),
            ...(expanded.mood ? { mood: expanded.mood } : {}),
            ...(expanded.captionPosition
              ? { captionPosition: expanded.captionPosition }
              : {}),
            ...(expanded.statusMood
              ? { statusMood: expanded.statusMood }
              : {}),
            ...(typeof expanded.handX === "number"
              ? { handX: expanded.handX }
              : {}),
            ...(typeof expanded.handY === "number"
              ? { handY: expanded.handY }
              : {}),
            // v0.18 — stamp lastEditedAt so the existing
            // rebuild loop treats this as a user-driven edit
            // (the blueprint apply IS user-driven — they
            // clicked the button).
            lastEditedAt: new Date().toISOString(),
          };
          return scene;
        });

        return {
          ...p,
          storyboard: {
            ...p.storyboard,
            scenes: newScenes,
            // Mirror seedScenesFromScript: stamp the seed
            // timestamp so the script-storyboard staleness
            // banner doesn't immediately re-fire. The
            // blueprint is an explicit user reset; treat it
            // as the new baseline.
            seededFromScriptAt: new Date().toISOString(),
          },
          // No assembledReel invalidation — same rationale as
          // applyV27CompositionPlan. If the user follows up
          // with assemble, the renderer rebuilds in the next
          // tick.
        };
      }),
    ),

  setSceneListItems: (sceneId, items) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        storyboard: {
          ...p.storyboard,
          scenes: p.storyboard.scenes.map((sc) =>
            // v0.18 — user-driven (list items in numbered_list
            // scenes). Stamp.
            sc.id === sceneId
              ? stampScene({ ...sc, listItems: items })
              : sc,
          ),
        },
        assembledReel: undefined,
      })),
    ),

  setSceneCaption: (sceneId, captionText) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        storyboard: {
          ...p.storyboard,
          scenes: p.storyboard.scenes.map((sc) =>
            // v0.18 — user-driven (manual caption rewrite). Stamp.
            sc.id === sceneId
              ? stampScene({ ...sc, captionText })
              : sc,
          ),
        },
        assembledReel: undefined,
      })),
    ),

  // ── v0.17 actions (Phase-4) ──────────────────────────────────

  setStoryboardScenes: (scenes: Scene[]) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        storyboard: { ...p.storyboard, scenes },
        // v0.17 — replacing scenes wholesale invalidates the
        // assembledReel. The orchestrator (runFullDerivation)
        // calls this and then rebuildAssembledReel in the same
        // tick, so the iframe still updates without a flicker.
        assembledReel: undefined,
      })),
    ),

  // ── v0.38-phase-5 actions (piece-level SFX) ──────────────────
  //
  // Unlike the scene mutations above, these are PIECE-level: they
  // operate on `p.sfx`, not `p.storyboard.scenes`, and do NOT stamp
  // a scene (there is no scene to stamp) nor invalidate
  // `assembledReel`. SFX live outside the baked HTML; the preview
  // audio engine plays them and phase-6 mux encodes them. Both use
  // the `p.sfx ?? []` guard so legacy pieces (created before the
  // field existed) mutate cleanly.

  addSfxEvent: (event: SoundEffectEvent) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        sfx: [...(p.sfx ?? []), event],
      })),
    ),

  removeSfxEvent: (eventId: string) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        sfx: (p.sfx ?? []).filter((e) => e.id !== eventId),
      })),
    ),

  scaffoldLinkedImageScene: (parentSlotKey, imagePrompt) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        const newScene = buildLinkedSceneSpec(
          parentSlotKey,
          imagePrompt,
          p.storyboard.scenes.length,
        );
        return {
          ...p,
          storyboard: {
            ...p.storyboard,
            scenes: [...p.storyboard.scenes, stampScene(newScene)],
          },
          assembledReel: undefined,
        };
      }),
    ),
});
