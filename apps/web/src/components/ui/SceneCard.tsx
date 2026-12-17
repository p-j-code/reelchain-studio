// apps/web/src/components/ui/SceneCard.tsx
//
// v0.28.0r — Shared scene editor card.
//
// Extracted verbatim from StoryboardStep.tsx so AssembleStep can
// host the same complete editing UI (composition + pane kinds +
// look variants + per-card props + anchor coords + mood / caption
// overrides + plan rationale override) as Storyboard, instead of
// the v0.28.0q compact subset.
//
// Storyboard's rendered output is byte-identical to v0.28.0p — this
// file holds the same components Storyboard previously defined
// inline; StoryboardStep.tsx now imports them. Three smoke tests
// lock the parity contract:
//
//   - tests/v28_0qAssemblyEditor.smoke.mjs (v0.28.0q legacy, still
//     green) checks that AssemblyScene*Navigator helpers and the
//     compact-editor-era picker option sets match Storyboard's.
//   - tests/v28_0rSharedSceneCard.smoke.mjs (v0.28.0r, new) checks
//     that the v0.28.0p inline definitions of SceneCard +
//     PaneControls + helpers were extracted unchanged (string-
//     length + identifier-list invariants on the moved code).
//   - tests/v28_0pCombinationMatrix.smoke.mjs (renderer-level,
//     unaffected — proves the underlying rendering surface didn't
//     drift).
//
// The exports here are everything StoryboardStep used to declare
// locally:
//   - SceneCard (default consumer-facing editor)
//   - COMPOSITION_OPTIONS, KIND_OPTIONS (picker tables)
//   - needsSecondary, needsTertiary (composition predicates)

import { Fragment, memo, useCallback, useMemo, useState } from "react";
import type * as React from "react";
import {
  CSS_ANIMATION_OPTIONS,
  // v0.28.0e — schema-driven anchored card prop editors.
  // v0.29.0d — registry renamed to CARD_PROP_SCHEMAS now that v29
  // cookbook cards (bigstat-takeover, stamp-verdict) join the
  // anchored cards in the registry. The deprecated alias
  // ANCHORED_CARD_PROP_SCHEMAS still works (same object reference)
  // but new SceneCard code reads through the new name.
  CARD_PROP_SCHEMAS,
  // v0.29.0k — Display labels for the 4 picker grouping categories.
  // Drives the collapsible <details> headers below.
  CATEGORY_LABELS,
  // v0.31.0b — defaultProps lookup for the inline editor seed. When
  // a card is freshly picked via the kind picker, cssAnimationProps
  // is undefined; the renderer falls back to def.defaultProps for
  // the whole-object case. The first user edit (one input, one
  // mood button) used to write { oneField: value } and bypass that
  // fallback, wiping every other default. CssAnimPropsForm now
  // looks the def up here and seeds its defaultProps into the
  // patch on the first edit. See the patchWithSeed helper below.
  getCssAnimation,
} from "@reelchain/shared";
import type {
  Scene,
  Composition,
  VisualSource,
  VisualSourceKind,
  CaptionTemplate,
  EditableCardId,
  AnchoredPropField,
  CssAnimationDef,
} from "@reelchain/shared";
import { usePieceStore } from "../../store/piece.ts";
// v0.29.0k — User-managed card visibility config + collapsible
// category state.
import { useCardSettingsStore } from "../../store/cardSettings.ts";
// v0.32 Phase A4 — AI-generated CSS animations store. The picker
// renders an "AI-generated" group below the built-in groups when
// any AI cards are present, and the Generate panel above the
// built-in groups when the feature flag is on.
import { useAiAnimationsStore } from "../../store/aiAnimations.ts";
import {
  isCategoryOpen,
  setCategoryOpen,
} from "../../lib/cardCategoryUiState.ts";
import { CardVisibilityModal } from "./CardVisibilityModal.tsx";
import { SceneTweakPanel, findCssAnimationId } from "./SceneTweakPanel.tsx";
import { SceneCaptionTweakPanel } from "./SceneCaptionTweakPanel.tsx";
import { PolaroidImageEditor } from "./PolaroidImageEditor.tsx";
// v0.28.0s — Inline pane asset upload (renders below the kind picker
// when SceneCard's caller supplies assetUploadContext).
import { InlinePaneAssetSlot } from "./InlinePaneAssetSlot.tsx";
// v0.32 Phase A4 — "✨ Generate new" panel. Feature-flag gated;
// when the flag is off the component returns null and the picker
// looks v0.31-identical.
import { AiAnimationGeneratePanel } from "./AiAnimationGeneratePanel.tsx";
// v0.32 Phase A7 — "Save props as new default" affordance for AI
// animations. Visible only when the active css_animation is an AI
// card AND the user's pane props differ from the animation's stored
// default. Clicking it promotes the current pane props into the
// animation's default record via useAiAnimationsStore.updateDefault.
import { AiAnimationSaveDefaultButton } from "./AiAnimationSaveDefaultButton.tsx";
// v0.32 Phase A4 — Feature flag for the AI animation surfaces in
// the picker. Read at render time (not memoised) — the flag is
// module-level and immutable in production; reading it inline keeps
// the gate visible at the call site.
import { FEATURE_FLAGS } from "../../lib/featureFlags.ts";
// v0.31.0c — Debounced commit wrappers for the inline editor inputs.
// CssAnimPropsForm uses these in place of native <input type="text">
// / <textarea> so typing doesn't mutate the store per-keystroke.
// Each input holds its own local state; the store commit only fires
// after 250ms of idle (or on blur), so AssembleStep + the wider
// React tree only re-render once per typing burst. See the module
// header in DebouncedTextInput.tsx for the full design rationale.
import {
  DebouncedTextInput,
  DebouncedTextArea,
} from "./DebouncedTextInput.tsx";

// v0.29.0i — re-export findCssAnimationId so external imports of
// `from "./SceneCard"` keep working after the helper moved to
// SceneTweakPanel alongside the pickers. Internal SceneCard code
// also reads through this import (single source of truth).
export { findCssAnimationId };

// ── Picker option lists ────────────────────────────────────────────

export const COMPOSITION_OPTIONS: {
  id: Composition;
  label: string;
  hint: string;
}[] = [
  { id: "solo", label: "Solo", hint: "One full-bleed pane" },
  { id: "split_horizontal", label: "Split ▤", hint: "Top / bottom 50/50" },
  { id: "split_vertical", label: "Split ▥", hint: "Left / right 50/50" },
  { id: "split_thirds", label: "Thirds", hint: "Three stacked panes" },
  { id: "pip_top_left", label: "PIP ◤", hint: "Picture-in-picture, top-left" },
  {
    id: "pip_top_right",
    label: "PIP ◥",
    hint: "Picture-in-picture, top-right",
  },
  {
    id: "pip_bottom_left",
    label: "PIP ◣",
    hint: "Picture-in-picture, bottom-left",
  },
  {
    id: "pip_bottom_right",
    label: "PIP ◢",
    hint: "Picture-in-picture, bottom-right",
  },
  { id: "overlay", label: "Overlay", hint: "Secondary layered at 50% opacity" },
  {
    id: "sequence",
    label: "Sequence",
    hint: "Primary first half, secondary second half",
  },
  // v0.28.0a — anchored overlay (master video + card positioned at hand).
  // Visible to v28 pieces only via the picker filter (PaneControls
  // logic + the formatVersion guard); v27 / v26 pieces won't see this
  // even though the option is in the canonical list, because picking
  // it would route to a card that gates `formatVersions: ["v28"]`.
  {
    id: "anchored_overlay",
    label: "Anchor",
    hint: "Overlay card anchored at user-set 2D position",
  },
];

export const KIND_OPTIONS: {
  id: VisualSourceKind;
  label: string;
  emoji: string;
}[] = [
  { id: "master_video", label: "Master video", emoji: "🎙" },
  { id: "ai_image", label: "AI image", emoji: "🖼" },
  { id: "stock_image", label: "Stock image", emoji: "📸" },
  { id: "ai_video", label: "AI video", emoji: "🎬" },
  { id: "stock_video", label: "Stock video", emoji: "🎞" },
  { id: "css_animation", label: "CSS animation", emoji: "✨" },
  { id: "none", label: "None", emoji: "—" },
];

// Compositions that require a secondary pane.
export function needsSecondary(c: Composition): boolean {
  return c !== "solo";
}
// Only split_thirds needs a tertiary pane.
export function needsTertiary(c: Composition): boolean {
  return c === "split_thirds";
}

// ── Scene card (the headline editor) ───────────────────────────────
//
// v0.31.0e — Exported via `React.memo`. The inner function is
// declared with `SceneCardImpl` so the React DevTools displayName
// stays "SceneCard" via the memo wrapper. The memo bails on
// shallow-prop equality: when AssembleStep re-renders for any reason
// OTHER than the selected scene's identity changing, none of the
// props passed in here will have changed by reference (callbacks are
// useCallback-wrapped, resolvedStyle / pieceCaptionTemplate are
// useMemo'd, scene comes from the `useScene` selector that returns a
// stable reference until THIS scene mutates). So in practice this
// memo's only legitimate re-render trigger is "scene actually
// changed" — which is exactly what we want.

function SceneCardImpl({
  scene,
  index,
  onPatchComposition,
  onPatchPane,
  onTweakPatch,
  onCaptionOverridePatch,
  resolvedStyle,
  pieceCaptionTemplate,
  formatVersion,
  assetUploadContext,
}: {
  scene: Scene;
  index: number;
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
  resolvedStyle: {
    caption?: { defaultPosition?: string };
    animation?: { entrance?: string };
  };
  pieceCaptionTemplate: CaptionTemplate;
  /** v0.27.4 — passes through to the pane picker (PaneControls) so
   *  the picker filter can branch on whether this piece is v26 or
   *  v27 format. v0.28.0a — also v28. v0.29.0d — also v29 (so the
   *  v29-only statusMood picker can render and the new cookbook
   *  cards reach the editor through CARD_PROP_SCHEMAS). */
  formatVersion: "v26" | "v27" | "v28" | "v29";
  /**
   * v0.28.0s — Optional. When provided, each pane renders an
   * InlinePaneAssetSlot below its kind picker so the user can
   * upload / replace per-pane assets without leaving this editor.
   * AssembleStep passes this so its "Edit scene in place" card has
   * the upload UX inline; StoryboardStep omits it (Storyboard's
   * upload UX has always lived in AssetsStep — keeping the views
   * separated preserves the v0.28.0p Storyboard behaviour byte-
   * identically).
   *
   * `pieceId` is needed for the blob storage key prefix (matches
   * AssetsStep's namespace) and for the "Open Step 07" cross-link
   * in the master-video branch. `hasMaster` drives whether the
   * master_video pane shows the "uses master" note or the inline
   * upload picker.
   */
  assetUploadContext?: {
    pieceId: string;
    hasMaster: boolean;
  };
}) {
  const composition: Composition = scene.composition ?? "solo";
  const primary: VisualSource = scene.primary ?? { kind: "master_video" };
  const secondary = scene.secondary;
  const tertiary = scene.tertiary;
  // v0.27.6d — Override action wired here at the per-scene scope.
  // Pulled directly via usePieceStore (not via prop) because the
  // affordance is small and parent doesn't need to know about it.
  const clearScenePlanRationale = usePieceStore(
    (s) => s.clearScenePlanRationale,
  );

  function changeComposition(next: Composition) {
    const patch: Partial<
      Pick<Scene, "composition" | "primary" | "secondary" | "tertiary">
    > = { composition: next };
    if (!needsSecondary(next)) {
      patch.secondary = undefined;
      patch.tertiary = undefined;
    } else {
      // Ensure secondary exists.
      if (!secondary) patch.secondary = { kind: "ai_image" };
      if (needsTertiary(next)) {
        if (!tertiary) patch.tertiary = { kind: "none" };
      } else {
        patch.tertiary = undefined;
      }
    }
    onPatchComposition(patch);
  }

  return (
    <div className="border-2 border-ink bg-bone shadow-hard-sm p-4 max-h-[600px] overflow-auto">
      <div className="grid grid-cols-[40px_1fr] gap-4">
        <div className="font-display text-3xl text-ink/40">
          {String(index + 1).padStart(2, "0")}
        </div>
        <div className="space-y-3 min-w-0">
          {/* Voice + visual */}
          <div className="flex items-start gap-4">
            <div className="flex-1 min-w-0">
              <div className="font-display uppercase tracking-wide text-base leading-tight">
                {scene.voice || <span className="text-ink/40">(no voice)</span>}
              </div>
              {scene.visualBrief ? (
                <div className="font-editorial italic text-sm text-ink/70 mt-1">
                  {scene.visualBrief}
                </div>
              ) : null}
              {/* v0.27.6b — AI planner rationale for the chosen
                  template. Shown under the visual brief so the user
                  can see the AI's reasoning and override per-scene
                  via the existing composition / kind pickers below.
                  Set by `applyV27CompositionPlan`; absent on
                  manually-authored scenes and on auto-derived
                  (regex classifier) scenes. The label intentionally
                  reads "why this template" — calling out that the
                  reasoning is template-level, not pixel-level. */}
              {scene.planRationale ? (
                <div className="text-xs text-ink/60 mt-1.5 leading-snug flex items-start gap-2">
                  <div className="flex-1">
                    <span className="opacity-60">why this template:</span>{" "}
                    {scene.planRationale}
                  </div>
                  {/* v0.27.6d — Override action. Clears the
                      planRationale annotation; the user then edits
                      composition / kind via the pickers below. The
                      button is intentionally lightweight (a small
                      muted link, not a heavy CTA) — Override is a
                      common case for a deliberate user, not the
                      primary action on a scene. */}
                  <button
                    type="button"
                    className="text-xs underline opacity-60 hover:opacity-100 shrink-0"
                    onClick={() => clearScenePlanRationale(scene.id)}
                    title="Clear AI rationale and edit this scene manually"
                  >
                    Override
                  </button>
                </div>
              ) : null}
            </div>
            <CompositionThumb
              composition={composition}
              primary={primary}
              secondary={secondary}
              tertiary={tertiary}
              handX={scene.handX}
              handY={scene.handY}
            />
          </div>

          {/* v0.28.0a — Anchor picker for anchored_overlay scenes.
              Sits below the heading row with the thumb on the right.
              For non-anchored compositions this block doesn't render;
              the thumb above is the only preview affordance. */}
          {composition === "anchored_overlay" ? (
            <div>
              <div className="label-eyebrow mb-1">Hand anchor</div>
              <AnchorPicker
                scene={scene}
                primary={primary}
                secondary={secondary}
                tertiary={tertiary}
              />
            </div>
          ) : null}

          {/* Composition picker */}
          <div>
            <div className="label-eyebrow mb-1">Composition</div>
            <div className="flex flex-wrap gap-1.5">
              {COMPOSITION_OPTIONS.map((c) => {
                const active = composition === c.id;
                return (
                  <button
                    key={c.id}
                    onClick={() => changeComposition(c.id)}
                    title={c.hint}
                    className={[
                      "border-2 border-ink px-2.5 py-1 transition-all duration-150 ease-slam font-mono text-[11px] uppercase tracking-wider",
                      active
                        ? "bg-ink text-bone"
                        : "bg-bone text-ink hover:bg-gold-glow",
                    ].join(" ")}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary pane controls */}
          <PaneControls
            label="Primary"
            pane="primary"
            vs={primary}
            onPatch={(patch) => onPatchPane("primary", patch)}
            formatVersion={formatVersion}
            sceneId={scene.id}
            assetUploadContext={assetUploadContext}
          />

          {/* Secondary (only when composition demands) */}
          {needsSecondary(composition) ? (
            <PaneControls
              label="Secondary"
              pane="secondary"
              vs={secondary ?? { kind: "ai_image" }}
              onPatch={(patch) => onPatchPane("secondary", patch)}
              formatVersion={formatVersion}
              sceneId={scene.id}
              assetUploadContext={assetUploadContext}
            />
          ) : null}

          {/* Tertiary (only for split_thirds) */}
          {needsTertiary(composition) ? (
            <PaneControls
              label="Tertiary"
              pane="tertiary"
              vs={tertiary ?? { kind: "none" }}
              onPatch={(patch) => onPatchPane("tertiary", patch)}
              formatVersion={formatVersion}
              sceneId={scene.id}
              assetUploadContext={assetUploadContext}
            />
          ) : null}

          <SceneTweakPanel
            scene={scene}
            style={resolvedStyle}
            formatVersion={formatVersion}
            onPatch={onTweakPatch}
          />

          <SceneCaptionTweakPanel
            scene={scene}
            pieceTemplate={pieceCaptionTemplate}
            onPatch={onCaptionOverridePatch}
          />

          {/* v0.29.0i — StatusMoodPicker + SizePicker fold into
              SceneTweakPanel above. Both self-gate on v29 +
              allow-list, so non-eligible scenes show only the
              original 3-column tweak grid. */}
        </div>
      </div>
    </div>
  );
}

// v0.31.0e — Memoised export. See SceneCardImpl's preamble for the
// rationale (most AssembleStep re-renders should NOT cascade into a
// SceneCard re-render; shallow-prop equality is the gate).
export const SceneCard = memo(SceneCardImpl);

// ── Pane controls (kind picker + CSS-anim sub-picker + props) ──────

function PaneControls({
  label,
  pane,
  vs,
  onPatch,
  formatVersion,
  sceneId,
  assetUploadContext,
}: {
  label: string;
  /** v0.28.0s — which pane this is on the scene. Only used to
   *  thread through to InlinePaneAssetSlot (which keys the blob
   *  storage namespace by scene + pane). */
  pane: "primary" | "secondary" | "tertiary";
  vs: VisualSource;
  onPatch: (patch: Partial<VisualSource>) => void;
  /** v0.27.4 — the piece's renderer format version. Drives the
   *  picker's filter (v26 pieces hide v27-only cards; v27 pieces
   *  hide deprecated cards) and the legacy label suffix.
   *  v0.28.0a — v28 added. v0.29.0d — v29 added (the picker treats
   *  v29 like v28 for filtering purposes; cookbook cards declare
   *  formatVersions: ["v29"] and surface via the picker's existing
   *  format-version filter). */
  formatVersion: "v26" | "v27" | "v28" | "v29";
  /** v0.28.0e — scene id, passed through to the anchored card
   *  prop editor. Only used by the polaroid image-upload field
   *  to compute the blob-store key (which is per-scene). Other
   *  field types ignore it. */
  sceneId: string;
  /** v0.28.0s — when present, render an InlinePaneAssetSlot below
   *  the kind picker so users can upload / replace per-pane assets
   *  without leaving the editor. AssembleStep passes this; Storyboard
   *  omits it (asset uploads have always lived in AssetsStep for
   *  Storyboard, and v0.28.0s preserves that). */
  assetUploadContext?: {
    pieceId: string;
    hasMaster: boolean;
  };
}) {
  // v0.29.0k — Manage-Card-Visibility modal local state. Replaces
  // v0.29.0j's showAllCompositions toggle (the composition-gate
  // filter is gone — cards are now grouped by category instead, and
  // user-managed hiding via useCardSettingsStore is the new
  // visibility lever).
  const [manageModalOpen, setManageModalOpen] = useState<boolean>(false);
  // v0.29.0k — Subscribe to the user-managed hide list. The store
  // hydrates from localStorage on first read; subsequent writes via
  // the modal's checkboxes flow back through the same store and
  // trigger a re-render here.
  const hiddenCardIds = useCardSettingsStore((s) => s.hiddenCardIds);
  // v0.32 Phase A4 — Subscribe to the AI animations map. Re-renders
  // when the generate flow adds a new card so the "AI-generated"
  // group surfaces it immediately. The subscriber selects the
  // animations record (not Object.values) so reference identity
  // tracks zustand's set() semantics — Object.values() would create
  // a fresh array every render and defeat shallow-equal bailouts.
  const aiAnimations = useAiAnimationsStore((s) => s.animations);
  return (
    <div className="border-l-4 border-ink/20 pl-3 py-1">
      <div className="label-eyebrow mb-1">{label}</div>
      <div className="flex flex-wrap gap-1.5">
        {KIND_OPTIONS.map((k) => {
          const active = vs.kind === k.id;
          return (
            <button
              key={k.id}
              onClick={() => onPatch({ kind: k.id })}
              className={[
                "border-2 border-ink px-2.5 py-1 transition-all duration-150 ease-slam font-mono text-[11px] uppercase tracking-wider",
                active
                  ? "bg-gold text-ink"
                  : "bg-bone text-ink hover:bg-gold-glow",
              ].join(" ")}
            >
              <span className="mr-1">{k.emoji}</span>
              {k.label}
            </button>
          );
        })}
      </div>

      {/* CSS animation sub-picker */}
      {vs.kind === "css_animation" ? (
        <div className="mt-2 space-y-2">
          {/* v0.32 Phase A4 — "✨ Generate new" panel at the top of
              the picker. Feature-flag gated inside the component;
              when off, renders null and the picker layout is
              v0.31-identical. The panel hands the new animation
              back via onPick, which reuses the same patch shape
              the built-in card buttons use below — so picking an
              AI card flows through the exact same scene-update
              path as picking a built-in card. */}
          <AiAnimationGeneratePanel
            onPick={(cssAnimationId) =>
              onPatch({
                cssAnimationId,
                cssAnimationProps: undefined,
                cssAnimationLook: undefined,
              })
            }
          />
          {(() => {
            const ensureActive = (
              opt: (typeof CSS_ANIMATION_OPTIONS)[number],
            ) => opt.id === vs.cssAnimationId;

            // v0.27.4 / v0.29.0f — format-version filter (active +
            // formatVersions allow-list + v26-legacy + deprecated).
            // The IIFE-wrapped helper preserves the three substrings
            // pinned by the v0.29.0f smoke
            // (`opt.formatVersions.includes(formatVersion)`,
            // `opt.minFormatVersion !== "v27"`, `return !opt.deprecated`)
            // verbatim.
            const formatGatePass = (
              opt: (typeof CSS_ANIMATION_OPTIONS)[number],
            ): boolean => {
              if (opt.formatVersions && opt.formatVersions.length > 0) {
                return opt.formatVersions.includes(formatVersion);
              }
              if (formatVersion === "v26") {
                return opt.minFormatVersion !== "v27";
              }
              return !opt.deprecated;
            };

            // v0.29.0k — User-managed hide gate. Layered on top of
            // formatGatePass: format correctness still wins (no
            // hide-list entry can rescue a deprecated card on a v27+
            // piece), but among format-correct cards the user can
            // hide whichever they don't want to see.
            //
            // Active-card escape (ensureActive) overrides BOTH gates,
            // so a stored scene that references a now-hidden or
            // now-format-mismatched card stays editable.
            //
            // The composition gate from v0.29.0j is GONE. The
            // `recommendedCompositions` field on card defs stays as
            // metadata (informs the planner's template selection,
            // documents intent for contributors) but doesn't gate
            // picker visibility anymore — see v0.29.0k changelog.
            const userHideGatePass = (
              opt: (typeof CSS_ANIMATION_OPTIONS)[number],
            ): boolean => !hiddenCardIds.includes(opt.id);

            const filtered = CSS_ANIMATION_OPTIONS.filter((opt) => {
              if (ensureActive(opt)) return true;
              if (!formatGatePass(opt)) return false;
              if (!userHideGatePass(opt)) return false;
              return true;
            });

            const labelFor = (opt: (typeof CSS_ANIMATION_OPTIONS)[number]) =>
              opt.deprecated && opt.supersededBy
                ? `${opt.label} (legacy)`
                : opt.label;

            const renderCardButton = (
              opt: (typeof CSS_ANIMATION_OPTIONS)[number],
            ) => {
              const active = vs.cssAnimationId === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  title={
                    opt.deprecated && opt.deprecationNote
                      ? `${opt.description}\n\n${opt.deprecationNote}`
                      : opt.description
                  }
                  onClick={() =>
                    onPatch({
                      cssAnimationId: opt.id,
                      cssAnimationProps: undefined,
                      // v0.26 (Phase 1): also clear the look. The
                      // user-authored look was tied to the previous
                      // animation; the new card may not support it.
                      // The renderer would catch this and fall back
                      // to editorial, but clearing here keeps the
                      // stored data tidy and the picker honest.
                      cssAnimationLook: undefined,
                    })
                  }
                  className={[
                    "border-2 border-ink/60 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide",
                    active
                      ? "bg-ink text-bone"
                      : opt.deprecated
                        ? "bg-bone/60 text-ink/60 hover:bg-gold-glow/40"
                        : "bg-bone hover:bg-gold-glow",
                  ].join(" ")}
                >
                  {labelFor(opt)}
                </button>
              );
            };

            // v0.29.0k — Render order for the 4 collapsible groups.
            // Distinct from CATEGORY_LABELS' Record key order
            // (alphabetical on the type union); this array is the
            // presentational sequence the user sees. General first
            // (most-used vocabulary), Anchored next (specialized but
            // common on v28/v29), Cookbook (newer v29 patterns),
            // Legacy last (v26 fallback, only visible on v26 pieces).
            const CATEGORY_ORDER: ReadonlyArray<CssAnimationDef["category"]> = [
              "general",
              "anchored",
              "cookbook",
              "legacy",
            ];

            return (
              <>
                {CATEGORY_ORDER.map((cat) => {
                  const cardsInCat = filtered.filter(
                    (opt) => opt.category === cat,
                  );
                  // v0.29.0k — Categories with zero matching cards
                  // collapse out entirely. v27/v28/v29 pieces never
                  // see "Legacy (v26)" because all 4 v26 cards fail
                  // the format gate; v26 pieces never see "Anchored"
                  // or "Cookbook (v29)" for the same reason.
                  if (cardsInCat.length === 0) return null;
                  // Read open/closed state from localStorage at
                  // render time; the <details> onToggle writes back.
                  // Multiple PaneControls share the same state via
                  // localStorage by design (collapsing General on
                  // primary collapses it on every pane on every
                  // scene — matches the user's mental model).
                  const open = isCategoryOpen(cat);
                  return (
                    <details
                      key={cat}
                      open={open}
                      onToggle={(e) => {
                        const target = e.target as HTMLDetailsElement;
                        setCategoryOpen(cat, target.open);
                      }}
                      className="border-l-2 border-ink/10 pl-2"
                    >
                      <summary className="cursor-pointer select-none label-eyebrow text-[10px] py-1 hover:text-ink/80">
                        {CATEGORY_LABELS[cat]} ({cardsInCat.length})
                      </summary>
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        {cardsInCat.map(renderCardButton)}
                      </div>
                    </details>
                  );
                })}

                {/* v0.32 Phase A4 — "AI-generated" group. Renders
                    below the built-in groups, above the Manage
                    visibility entry point. Hidden when zero AI
                    animations exist in the store (visual quiet —
                    the spec rejects an empty placeholder). Each
                    card button reuses the same onPatch shape and
                    visual style as the built-in groups so the
                    picker is uniform. Active-state highlighting
                    keys off cssAnimationId, identical to the
                    built-in path; format-version + hide-list
                    gates do NOT apply to AI cards in v0.32 (they
                    declare formatVersions: ["v29"] at minimum per
                    the prompt template and the hide-list UI is a
                    v0.32 stretch goal). */}
                {FEATURE_FLAGS.AI_ANIMATIONS &&
                Object.keys(aiAnimations).length > 0 ? (
                  <details
                    open={isCategoryOpen("ai-generated") !== false}
                    onToggle={(e) => {
                      const target = e.target as HTMLDetailsElement;
                      setCategoryOpen("ai-generated", target.open);
                    }}
                    className="border-l-2 border-gold/30 pl-2"
                  >
                    <summary className="cursor-pointer select-none label-eyebrow text-[10px] py-1 hover:text-ink/80">
                      ✨ {CATEGORY_LABELS["ai-generated"]} (
                      {Object.keys(aiAnimations).length})
                    </summary>
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {Object.values(aiAnimations).map((aiDef) => {
                        const active = vs.cssAnimationId === aiDef.id;
                        return (
                          <button
                            key={aiDef.id}
                            type="button"
                            title={aiDef.description}
                            onClick={() =>
                              onPatch({
                                cssAnimationId: aiDef.id,
                                cssAnimationProps: undefined,
                                cssAnimationLook: undefined,
                              })
                            }
                            className={[
                              "border-2 border-ink/60 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide",
                              active
                                ? "bg-ink text-bone"
                                : "bg-bone hover:bg-gold-glow",
                            ].join(" ")}
                          >
                            {aiDef.label}
                          </button>
                        );
                      })}
                    </div>
                  </details>
                ) : null}

                {/* v0.29.0k — Manage card visibility entry point.
                    Renders below the last category group regardless
                    of hide-list state (the count in the label keeps
                    the user oriented even when zero are hidden). */}
                <button
                  type="button"
                  onClick={() => setManageModalOpen(true)}
                  className="text-[11px] text-ink/60 hover:text-ink underline-offset-2 hover:underline font-mono mt-1 self-start"
                >
                  ⚙ Manage card visibility ({hiddenCardIds.length} hidden)
                </button>
              </>
            );
          })()}

          {/* v0.26 (Phase 1): Look picker. Renders only when the
              chosen animation supports more than one look — for
              letterbox-text-bg (editorial only) the dropdown would
              be a no-op single-button row, so we hide it entirely.
              Each chip writes the chosen look back via cssAnimationLook;
              the editorial chip writes undefined (the renderer reads
              undefined as "use the card's default first look", which
              is always editorial — so undefined and "editorial"
              render identically but undefined keeps stored pieces
              byte-identical to the v0.25 schema). */}
          {vs.cssAnimationId
            ? (() => {
                const opt = CSS_ANIMATION_OPTIONS.find(
                  (o) => o.id === vs.cssAnimationId,
                );
                if (!opt || opt.supportedLooks.length <= 1) return null;
                const currentLook =
                  vs.cssAnimationLook ?? opt.supportedLooks[0];
                return (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[9px] uppercase tracking-wider text-ink/60">
                      Look:
                    </span>
                    {opt.supportedLooks.map((look) => {
                      const isDefault = look === opt.supportedLooks[0];
                      const active = currentLook === look;
                      return (
                        <button
                          key={look}
                          title={isDefault ? `${look} (default)` : look}
                          onClick={() =>
                            onPatch({
                              cssAnimationLook: isDefault ? undefined : look,
                            })
                          }
                          className={[
                            "border border-ink/60 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide",
                            active
                              ? "bg-gold text-ink"
                              : "bg-bone hover:bg-gold-glow",
                          ].join(" ")}
                        >
                          {look}
                        </button>
                      );
                    })}
                  </div>
                );
              })()
            : null}

          {vs.cssAnimationId ? (
            <>
              {/* v0.32 Phase A7 — "Save props as new default" affordance.
                  Appears only for AI animations (id starts with "ai_") and
                  only when the current props differ from the animation's
                  stored default. Clicking it promotes the current pane
                  props into the animation's default via
                  useAiAnimationsStore.updateDefault. */}
              <AiAnimationSaveDefaultButton
                animId={vs.cssAnimationId}
                currentProps={vs.cssAnimationProps ?? {}}
              />
              <CssAnimPropsForm
                animId={vs.cssAnimationId}
                props={vs.cssAnimationProps ?? {}}
                onPatch={(p) => onPatch({ cssAnimationProps: p })}
                sceneId={sceneId}
              />
            </>
          ) : null}
        </div>
      ) : null}

      {/* v0.28.0s — Inline asset upload slot. Renders only when the
          parent passes assetUploadContext (AssembleStep does;
          StoryboardStep doesn't, preserving the v0.28.0p behaviour
          where uploads happen in AssetsStep). The slot itself
          decides what to render based on vs.kind:
            - ai/stock image/video → full <PaneAssetUpload>
            - master_video → "uses master" note OR inline upload picker
            - css_animation → nothing (polaroid case is in CssAnimPropsForm)
            - none → nothing */}
      {assetUploadContext ? (
        <InlinePaneAssetSlot
          pieceId={assetUploadContext.pieceId}
          sceneId={sceneId}
          pane={pane}
          vs={vs}
          onPatch={onPatch}
          hasMaster={assetUploadContext.hasMaster}
        />
      ) : null}

      {/* v0.29.0k — Manage Card Visibility modal. Mounts at the
          PaneControls scope so each pane's manage button toggles its
          own modal state. The store underneath is global, so writes
          from any open modal flow to every other pane's picker. */}
      {manageModalOpen ? (
        <CardVisibilityModal
          formatVersion={formatVersion}
          onClose={() => setManageModalOpen(false)}
        />
      ) : null}
    </div>
  );
}

// Tiny inline form per CSS animation. Rough but functional — the
// spec calls out that this should not be over-engineered.
function CssAnimPropsForm({
  animId,
  props,
  onPatch,
  sceneId,
}: {
  animId: string;
  props: Record<string, unknown>;
  onPatch: (p: Record<string, unknown>) => void;
  /** v0.28.0e — scene id; passed through only for anchored cards
   *  (specifically the polaroid image upload, which needs it to
   *  compute the per-scene blob-store key). Optional for back-
   *  compat with any unit-test call sites. */
  sceneId?: string;
}) {
  // v0.31.0b — defaultProps seed on first user edit.
  //
  // Bug B (CHANGELOG-v0.31.0-b.md): when a user picks a CSS-animation
  // card from the kind picker, SceneCard sets cssAnimationProps to
  // `undefined`, so the renderer's whole-object fallback
  //
  //   const userProps = vs.cssAnimationProps ?? def.defaultProps;
  //
  // hands defaultProps to the card's render() and the iframe shows
  // the cookbook reference content. The moment the user touches ONE
  // control — typing a character, toggling P04's mood — the inline
  // editor wrote `cssAnimationProps: { onlyField: value }`. That
  // value is truthy, the renderer's `??` fallback no longer fires,
  // and every other defaultProps field renders as undefined → the
  // card appears mostly-empty.
  //
  // The fix is local to the editor: detect the empty-props case
  // (Object.keys(props).length === 0 — props is the `vs.cssAnimationProps
  // ?? {}` fallback in the caller, so empty-keys ↔ "renderer is still
  // serving defaults"), and on the FIRST patch merge defaultProps in
  // before the user's update. Subsequent patches go through the
  // existing spread path (props is non-empty now). If the user
  // explicitly clears every field, the keys are still PRESENT (with
  // empty-string values), so the seed doesn't re-fire — the user's
  // intent of an empty card is preserved.
  //
  // The renderer-side fix (field-level merge instead of whole-object
  // `??`) is deliberately out of scope here — its blast radius covers
  // every card, and it would re-surface fields the user had explicitly
  // cleared. Seeding from the editor side keeps the change surgical
  // and reversible.
  const def = getCssAnimation(animId);
  const isFirstEdit = Object.keys(props).length === 0;
  const patchWithSeed = useCallback(
    (updates: Record<string, unknown>) => {
      const base = isFirstEdit && def?.defaultProps ? def.defaultProps : props;
      onPatch({ ...base, ...updates });
    },
    [isFirstEdit, props, def?.defaultProps, onPatch],
  );

  // v0.29.0e — P02 cookbook inline editors (bottom-panel-math,
  // bottom-panel-bullets). These cards have array-shape content
  // (3 rows / 3 bullets) flattened into row${i}* / bullet${i}
  // props. The schema-driven editor framework
  // (CARD_PROP_SCHEMAS) doesn't yet support array fields, so
  // these stay hardcoded — same approach as the v0.27 branches
  // below for data-reveal / comparison-chips. Placed BEFORE the
  // schema short-circuit so even if someone wires these ids into
  // CARD_PROP_SCHEMAS by mistake, the inline editors win and the
  // user sees the right shape. A future cleanup phase can extend
  // the schema framework with array-field support and migrate
  // these editors over.
  if (animId === "bottom-panel-math") {
    return (
      <div className="space-y-1.5">
        <DebouncedTextInput
          type="text"
          placeholder="Tab pill (e.g. FACT 01)"
          value={typeof props.tab === "string" ? props.tab : ""}
          onCommit={(next) => patchWithSeed({ tab: next })}
          maxLength={20}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <DebouncedTextArea
          placeholder="Title — 2 lines, use <br> for line break"
          value={typeof props.title === "string" ? props.title : ""}
          onCommit={(next) => patchWithSeed({ title: next })}
          maxLength={60}
          rows={2}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        {[1, 2, 3].map((i) => {
          const numKey = `row${i}Num`;
          const labKey = `row${i}Lab`;
          const winKey = `row${i}Win`;
          const numVal =
            typeof props[numKey] === "string" ? (props[numKey] as string) : "";
          const labVal =
            typeof props[labKey] === "string" ? (props[labKey] as string) : "";
          const winVal = props[winKey] === true;
          return (
            <div key={i} className="border-2 border-ink/10 p-1.5">
              <span className="label-eyebrow">Row {i}</span>
              <div className="grid grid-cols-2 gap-1.5">
                <DebouncedTextInput
                  type="text"
                  placeholder="Number"
                  value={numVal}
                  onCommit={(next) => patchWithSeed({ [numKey]: next })}
                  maxLength={18}
                  className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
                />
                <DebouncedTextInput
                  type="text"
                  placeholder="Label"
                  value={labVal}
                  onCommit={(next) => patchWithSeed({ [labKey]: next })}
                  maxLength={24}
                  className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
                />
              </div>
              <label className="mt-1 flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={winVal}
                  onChange={(e) =>
                    patchWithSeed({ [winKey]: e.target.checked })
                  }
                />
                <span>Mark as win (green number)</span>
              </label>
            </div>
          );
        })}
      </div>
    );
  }
  if (animId === "bottom-panel-bullets") {
    return (
      <div className="space-y-1.5">
        <DebouncedTextInput
          type="text"
          placeholder="Tab pill (e.g. 3 RULES)"
          value={typeof props.tab === "string" ? props.tab : ""}
          onCommit={(next) => patchWithSeed({ tab: next })}
          maxLength={20}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <DebouncedTextArea
          placeholder="Title — 2 lines, use <br> for line break"
          value={typeof props.title === "string" ? props.title : ""}
          onCommit={(next) => patchWithSeed({ title: next })}
          maxLength={60}
          rows={2}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        {[1, 2, 3].map((i) => {
          const key = `bullet${i}`;
          const val =
            typeof props[key] === "string" ? (props[key] as string) : "";
          return (
            <DebouncedTextInput
              key={i}
              type="text"
              placeholder={`Bullet ${i}${i === 1 ? " (e.g. BIS logo dekho)" : ""}`}
              value={val}
              onCommit={(next) => patchWithSeed({ [key]: next })}
              maxLength={40}
              className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
            />
          );
        })}
      </div>
    );
  }

  // v0.31.0a — P04 cookbook inline editors (sidebyside-numbers,
  // sidebyside-proscons). Each pane carries its own css_animation
  // instance with its own props, so this editor renders TWICE per
  // scene (once for primary, once for secondary) — that's the
  // existing PaneControls behaviour, no plumbing change needed.
  //
  // The mood control is a 3-option segmented control (Neutral /
  // Alert / Success) rather than a dropdown — there are exactly 3
  // mutually-exclusive values and the visual mapping
  // (gold/red/green) is at-a-glance, so buttons read clearer than
  // a select. Per-pane mood is intentionally NOT routed through
  // the scene-wide StatusMoodPicker (which would paint both panes
  // the same colour, contradicting the design). Same reason these
  // ids do NOT enter STATUS_MOOD_AWARE_CARDS.
  //
  // Winner is a checkbox (boolean → green ✓ stamp overlay). Most
  // scenes set winner on at most one pane; nothing in the UI or
  // template enforces this, so both-true would render two ✓ marks.
  if (animId === "sidebyside-numbers") {
    const mood =
      props.mood === "alert" ||
      props.mood === "success" ||
      props.mood === "neutral"
        ? (props.mood as "alert" | "success" | "neutral")
        : "neutral";
    return (
      <div className="space-y-1.5">
        <DebouncedTextInput
          type="text"
          placeholder="Tag (e.g. PHYSICAL)"
          value={typeof props.tag === "string" ? props.tag : ""}
          onCommit={(next) => patchWithSeed({ tag: next })}
          maxLength={16}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <DebouncedTextArea
          placeholder="Label — short, use <br> for line break (e.g. SOVEREIGN<br>BOND)"
          value={typeof props.label === "string" ? props.label : ""}
          onCommit={(next) => patchWithSeed({ label: next })}
          maxLength={40}
          rows={2}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <DebouncedTextInput
          type="text"
          placeholder="Number (e.g. +2.5%, 0%, ₹2,800)"
          value={typeof props.num === "string" ? props.num : ""}
          onCommit={(next) => patchWithSeed({ num: next })}
          maxLength={12}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <DebouncedTextInput
          type="text"
          placeholder="Sub (e.g. EVERY YEAR, NO EXTRA)"
          value={typeof props.sub === "string" ? props.sub : ""}
          onCommit={(next) => patchWithSeed({ sub: next })}
          maxLength={24}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div>
          <span className="label-eyebrow">Mood</span>
          <div className="grid grid-cols-3 gap-1">
            {(["neutral", "alert", "success"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => patchWithSeed({ mood: m })}
                className={`font-mono text-xs p-1.5 border-2 ${
                  mood === m
                    ? "border-ink bg-ink text-bone"
                    : "border-ink/40 bg-bone text-ink"
                }`}
              >
                {m === "neutral"
                  ? "Neutral"
                  : m === "alert"
                    ? "Alert"
                    : "Success"}
              </button>
            ))}
          </div>
        </div>
        <label className="mt-1 flex items-center gap-1.5 text-xs">
          <input
            type="checkbox"
            checked={props.winner === true}
            onChange={(e) => patchWithSeed({ winner: e.target.checked })}
          />
          <span>Mark as winner (green ✓ stamp)</span>
        </label>
      </div>
    );
  }
  if (animId === "sidebyside-proscons") {
    const mood =
      props.mood === "alert" ||
      props.mood === "success" ||
      props.mood === "neutral"
        ? (props.mood as "alert" | "success" | "neutral")
        : "neutral";
    return (
      <div className="space-y-1.5">
        <DebouncedTextInput
          type="text"
          placeholder="Tag (e.g. 22K)"
          value={typeof props.tag === "string" ? props.tag : ""}
          onCommit={(next) => patchWithSeed({ tag: next })}
          maxLength={16}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <DebouncedTextArea
          placeholder="Label — short, use <br> for line break (e.g. SOFT GOLD)"
          value={typeof props.label === "string" ? props.label : ""}
          onCommit={(next) => patchWithSeed({ label: next })}
          maxLength={40}
          rows={2}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        {[1, 2, 3].map((i) => {
          const key = `bullet${i}`;
          const val =
            typeof props[key] === "string" ? (props[key] as string) : "";
          return (
            <DebouncedTextInput
              key={i}
              type="text"
              placeholder={`Bullet ${i}${i === 1 ? " (e.g. scratches fast)" : ""}`}
              value={val}
              onCommit={(next) => patchWithSeed({ [key]: next })}
              maxLength={36}
              className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
            />
          );
        })}
        <div>
          <span className="label-eyebrow">Mood</span>
          <div className="grid grid-cols-3 gap-1">
            {(["neutral", "alert", "success"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => patchWithSeed({ mood: m })}
                className={`font-mono text-xs p-1.5 border-2 ${
                  mood === m
                    ? "border-ink bg-ink text-bone"
                    : "border-ink/40 bg-bone text-ink"
                }`}
              >
                {m === "neutral"
                  ? "Neutral"
                  : m === "alert"
                    ? "Alert"
                    : "Success"}
              </button>
            ))}
          </div>
        </div>
        <label className="mt-1 flex items-center gap-1.5 text-xs">
          <input
            type="checkbox"
            checked={props.winner === true}
            onChange={(e) => patchWithSeed({ winner: e.target.checked })}
          />
          <span>Mark as winner (green ✓ stamp)</span>
        </label>
      </div>
    );
  }

  // v0.31.0h — P12 Solution Card cookbook patterns. Two variants
  // share the same field shape (tag / hero / sub) — the variant
  // identity is the card id, not a shape difference. Branches stay
  // duplicated rather than factored because (a) the placeholders
  // differ to suggest each variant's intent (₹100 vs 28 OCT), and
  // (b) a future third variant would want its own placeholders
  // too. Both branches sit BEFORE the CARD_PROP_SCHEMAS short-
  // circuit so the schema-driven fallback editor doesn't strip
  // the variant-aware placeholders.
  if (animId === "solution-price") {
    return (
      <>
        <div className="label-eyebrow mb-1">Eyebrow</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. START WITH"
          value={typeof props.tag === "string" ? props.tag : ""}
          onCommit={(next) => patchWithSeed({ tag: next })}
          maxLength={20}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-2">Hero amount</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. ₹100"
          value={typeof props.hero === "string" ? props.hero : ""}
          onCommit={(next) => patchWithSeed({ hero: next })}
          maxLength={12}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-2">Sub-line</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. SE START · MONTHLY SIP"
          value={typeof props.sub === "string" ? props.sub : ""}
          onCommit={(next) => patchWithSeed({ sub: next })}
          maxLength={40}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
      </>
    );
  }

  if (animId === "solution-date") {
    return (
      <>
        <div className="label-eyebrow mb-1">Eyebrow</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. MUHURAT"
          value={typeof props.tag === "string" ? props.tag : ""}
          onCommit={(next) => patchWithSeed({ tag: next })}
          maxLength={20}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-2">Hero date</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. 28 OCT"
          value={typeof props.hero === "string" ? props.hero : ""}
          onCommit={(next) => patchWithSeed({ hero: next })}
          maxLength={20}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-2">Sub-line</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. AKSHAYA TRITIYA · 11:33 AM"
          value={typeof props.sub === "string" ? props.sub : ""}
          onCommit={(next) => patchWithSeed({ sub: next })}
          maxLength={40}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
      </>
    );
  }

  // v0.31.0i — P10 cookbook inline editor (chart-line, chart-bar).
  // Shared branch: both variants have identical input surface
  // (tag / title / sub / 6 label+value slots / leaderIndex). They
  // differ only in placeholder copy, which hints at variant intent.
  // The shape mirrors P02 bottom-panel-* (3 hardcoded slots
  // flattened into rowN/bulletN), scaled up to 6 slots since
  // cookbook §P10 caps line at 7 points and bar at 6.
  //
  // Value coercion: parseFloat(next) in onCommit returns NaN for
  // non-numeric input. The double-parse approach — store the raw
  // string when NaN, parse again at render time — handles
  // transient state during typing ("1." is parseable to 1 but
  // incomplete; the user's mid-keystroke value shouldn't flicker
  // the chart). The render fn's parseFloat second-pass catches
  // strings that resolve to numbers when typing finishes.
  //
  // leaderIndex: 0-based. Stored as number when parseable; falls
  // back to 0 (defensive — the card renderer's clamp also
  // protects against out-of-range indices).
  if (animId === "chart-line" || animId === "chart-bar") {
    const isLine = animId === "chart-line";
    const numPoints = 6;
    return (
      <>
        <div className="label-eyebrow mb-1">Eyebrow</div>
        <DebouncedTextInput
          type="text"
          placeholder={isLine ? "e.g. LAST 6 MONTHS" : "e.g. Q3 SALES"}
          value={typeof props.tag === "string" ? props.tag : ""}
          onCommit={(next) => patchWithSeed({ tag: next })}
          maxLength={28}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-2">Title</div>
        <DebouncedTextInput
          type="text"
          placeholder={
            isLine ? "e.g. GOLD RATE TREND" : "e.g. STORE PERFORMANCE"
          }
          value={typeof props.title === "string" ? props.title : ""}
          onCommit={(next) => patchWithSeed({ title: next })}
          maxLength={28}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-2">Sub-line</div>
        <DebouncedTextInput
          type="text"
          placeholder={
            isLine ? "e.g. +2.5% MOM · UP & RIGHT" : "e.g. MUMBAI LEADS BY 2X"
          }
          value={typeof props.sub === "string" ? props.sub : ""}
          onCommit={(next) => patchWithSeed({ sub: next })}
          maxLength={40}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-3">
          Data points (min 2 · max {numPoints})
        </div>
        {Array.from({ length: numPoints }, (_, i) => {
          const idx = i + 1;
          const labelKey = `point${idx}Label`;
          const valueKey = `point${idx}Value`;
          const labelVal =
            typeof props[labelKey] === "string"
              ? (props[labelKey] as string)
              : "";
          const valueVal =
            typeof props[valueKey] === "number"
              ? String(props[valueKey])
              : typeof props[valueKey] === "string"
                ? (props[valueKey] as string)
                : "";
          return (
            <div key={i} className="flex gap-1.5 mt-1">
              <DebouncedTextInput
                type="text"
                placeholder={`#${idx} label`}
                value={labelVal}
                onCommit={(next) => patchWithSeed({ [labelKey]: next })}
                maxLength={6}
                className="block w-2/5 font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
              />
              <DebouncedTextInput
                type="text"
                placeholder={`#${idx} value`}
                value={valueVal}
                onCommit={(next) => {
                  // parseFloat for number storage; on NaN fall back to
                  // raw string so transient typing states ("1.") don't
                  // flicker the chart between empty and parsed.
                  const num = parseFloat(next);
                  patchWithSeed({
                    [valueKey]: Number.isFinite(num) ? num : next,
                  });
                }}
                maxLength={10}
                className="block w-3/5 font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
              />
            </div>
          );
        })}
        <div className="label-eyebrow mb-1 mt-3">Leader index (0-based)</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. 5"
          value={
            typeof props.leaderIndex === "number"
              ? String(props.leaderIndex)
              : typeof props.leaderIndex === "string"
                ? (props.leaderIndex as string)
                : ""
          }
          onCommit={(next) => {
            const num = parseInt(next, 10);
            patchWithSeed({
              leaderIndex: Number.isFinite(num) ? num : 0,
            });
          }}
          maxLength={2}
          className="block w-1/3 font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
      </>
    );
  }

  // v0.31.0n — P09 cookbook inline editor (timeline-years,
  // timeline-process). Shared branch: both variants have identical
  // input surface (tag / title / sub / 3 label+sub pairs). They
  // differ only in placeholder copy + label-input maxLength
  // (10 for years' dates vs 16 for process step names), which hint
  // at variant intent. The shape mirrors P10's chart-line/-bar
  // branch (one branch, two id check, `isLine` / `isYears` discriminator);
  // scaled down to 3 slots because cookbook §P09 is strict on three
  // — unlike P10's variable 3-7 points.
  //
  // No value-coercion gymnastics like P10's parseFloat dance —
  // P09's points are pure strings (a year string like "1947" or a
  // step name like "DEPOSIT"), so the editor stores them raw and
  // the renderer reads them raw. No numeric coercion needed.
  //
  // No leaderIndex field — P09 has no leader concept. All 3 dots
  // carry equal weight; cookbook directionality is "leftmost first,
  // rightmost current/final" — implicit in reading order, not
  // signaled by an accent.
  if (animId === "timeline-years" || animId === "timeline-process") {
    const isYears = animId === "timeline-years";
    return (
      <>
        <div className="label-eyebrow mb-1">Eyebrow</div>
        <DebouncedTextInput
          type="text"
          placeholder={isYears ? "e.g. HISTORY OF GOLD" : "e.g. HOW IT WORKS"}
          value={typeof props.tag === "string" ? props.tag : ""}
          onCommit={(next) => patchWithSeed({ tag: next })}
          maxLength={28}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-2">Title</div>
        <DebouncedTextInput
          type="text"
          placeholder={
            isYears ? "e.g. THREE TURNING POINTS" : "e.g. DEPOSIT TO DELIVER"
          }
          value={typeof props.title === "string" ? props.title : ""}
          onCommit={(next) => patchWithSeed({ title: next })}
          maxLength={36}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-3">
          Three points (left to right)
        </div>
        {[1, 2, 3].map((i) => {
          const labelKey = `point${i}Label`;
          const subKey = `point${i}Sub`;
          const labelPlaceholder = isYears
            ? // e.g. "1947", "1991", "2025" — illustrative defaults
              // that step roughly evenly across recent Indian
              // economic history. Year format is free-form (user
              // can also type "Q1 2024", "OCT 2025", "FY26").
              String(1947 + (i - 1) * 44)
            : ["DEPOSIT", "MAKE", "DELIVER"][i - 1];
          const subPlaceholder = isYears ? "caption / event" : "description";
          return (
            <div key={i} className="mt-2 pt-2 border-t border-ink/10">
              <div className="label-eyebrow mb-1">Point {i}</div>
              <DebouncedTextInput
                type="text"
                placeholder={labelPlaceholder}
                value={
                  typeof props[labelKey] === "string"
                    ? (props[labelKey] as string)
                    : ""
                }
                onCommit={(next) => patchWithSeed({ [labelKey]: next })}
                maxLength={isYears ? 10 : 16}
                className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
              />
              <DebouncedTextInput
                type="text"
                placeholder={subPlaceholder}
                value={
                  typeof props[subKey] === "string"
                    ? (props[subKey] as string)
                    : ""
                }
                onCommit={(next) => patchWithSeed({ [subKey]: next })}
                maxLength={24}
                className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone mt-1"
              />
            </div>
          );
        })}
        <div className="label-eyebrow mb-1 mt-3">Sub-line</div>
        <DebouncedTextInput
          type="text"
          placeholder={
            isYears ? "e.g. FROM ANALOG TO DIGITAL" : "e.g. 30 DAYS · TRACKED"
          }
          value={typeof props.sub === "string" ? props.sub : ""}
          onCommit={(next) => patchWithSeed({ sub: next })}
          maxLength={40}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
      </>
    );
  }

  // v0.31.0o — P06 cookbook inline editors (phone-app, phone-chat).
  // Distinct branches per variant because the field shapes are
  // structurally different — app has icon/label/value row triples
  // + optional CTA; chat has sender/text/time message triples
  // (with sender = a discrete me/them pick driven by toggle
  // buttons, not a text input). Folding the two into a shared
  // branch with an `isChat` discriminator would require lots of
  // per-id conditionals on every field, mixing the two surfaces
  // confusingly. Two separate branches is cleaner — same precedent
  // P07 sets with bill-drop vs doc-drop (also distinct branches).
  //
  // The app editor surfaces: eyebrow + title + 4 row triples
  // (icon/label/value side-by-side via a 15%/55%/30% flex split)
  // + optional CTA. The chat editor surfaces: contact name + 5
  // message blocks (each = Me/Them toggle buttons + multiline
  // text + time). DebouncedTextInput/Area + patchWithSeed
  // throughout — same pattern every other v29 inline editor uses.
  if (animId === "phone-app") {
    return (
      <>
        <div className="label-eyebrow mb-1">Eyebrow</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. DASHBOARD"
          value={typeof props.eyebrow === "string" ? props.eyebrow : ""}
          onCommit={(next) => patchWithSeed({ eyebrow: next })}
          maxLength={20}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-2">Title</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. Today's Gold Rate"
          value={typeof props.title === "string" ? props.title : ""}
          onCommit={(next) => patchWithSeed({ title: next })}
          maxLength={32}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-3">Rows (up to 4)</div>
        {[1, 2, 3, 4].map((i) => {
          const iconKey = `row${i}Icon`;
          const labelKey = `row${i}Label`;
          const valueKey = `row${i}Value`;
          return (
            <div key={i} className="mt-2 pt-2 border-t border-ink/10">
              <div className="label-eyebrow mb-1">Row {i}</div>
              <div className="flex gap-1.5">
                <DebouncedTextInput
                  type="text"
                  placeholder="Icon"
                  value={
                    typeof props[iconKey] === "string"
                      ? (props[iconKey] as string)
                      : ""
                  }
                  onCommit={(next) => patchWithSeed({ [iconKey]: next })}
                  maxLength={2}
                  className="block w-[15%] font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
                />
                <DebouncedTextInput
                  type="text"
                  placeholder="Label"
                  value={
                    typeof props[labelKey] === "string"
                      ? (props[labelKey] as string)
                      : ""
                  }
                  onCommit={(next) => patchWithSeed({ [labelKey]: next })}
                  maxLength={22}
                  className="block w-[55%] font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
                />
                <DebouncedTextInput
                  type="text"
                  placeholder="Value"
                  value={
                    typeof props[valueKey] === "string"
                      ? (props[valueKey] as string)
                      : ""
                  }
                  onCommit={(next) => patchWithSeed({ [valueKey]: next })}
                  maxLength={14}
                  className="block w-[30%] font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
                />
              </div>
            </div>
          );
        })}
        <div className="label-eyebrow mb-1 mt-3">
          CTA <span className="text-ink/60 ml-1 font-normal">(optional)</span>
        </div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. BUY NOW"
          value={typeof props.ctaText === "string" ? props.ctaText : ""}
          onCommit={(next) => patchWithSeed({ ctaText: next })}
          maxLength={20}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
      </>
    );
  }

  if (animId === "phone-chat") {
    return (
      <>
        <div className="label-eyebrow mb-1">Contact name</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. Priya from Tanishq"
          value={typeof props.contactName === "string" ? props.contactName : ""}
          onCommit={(next) => patchWithSeed({ contactName: next })}
          maxLength={32}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-3">Messages (up to 5)</div>
        {[1, 2, 3, 4, 5].map((i) => {
          const senderKey = `msg${i}Sender`;
          const textKey = `msg${i}Text`;
          const timeKey = `msg${i}Time`;
          const currentSender = String(
            props[senderKey] ?? "them",
          ).toLowerCase();
          // The Me/Them toggle uses two discrete buttons rather
          // than a select dropdown. Users want to click-flip
          // rapidly between senders while drafting a chat; two
          // big targets with no dropdown delay reads better than
          // a single dropdown. Same discrete-button pattern P04
          // mood segmented buttons use. No debounce needed —
          // button clicks are discrete events, not typing.
          return (
            <div key={i} className="mt-2 pt-2 border-t border-ink/10">
              <div className="label-eyebrow mb-1">Message {i}</div>
              <div className="flex gap-1.5 mb-1">
                <button
                  type="button"
                  onClick={() => patchWithSeed({ [senderKey]: "them" })}
                  className={`px-3 py-1.5 text-sm border-2 ${
                    currentSender !== "me"
                      ? "bg-ink text-bone border-ink"
                      : "bg-bone text-ink border-ink/40"
                  }`}
                >
                  Them ←
                </button>
                <button
                  type="button"
                  onClick={() => patchWithSeed({ [senderKey]: "me" })}
                  className={`px-3 py-1.5 text-sm border-2 ${
                    currentSender === "me"
                      ? "bg-ink text-bone border-ink"
                      : "bg-bone text-ink border-ink/40"
                  }`}
                >
                  Me →
                </button>
              </div>
              <DebouncedTextArea
                placeholder="Message text"
                value={
                  typeof props[textKey] === "string"
                    ? (props[textKey] as string)
                    : ""
                }
                onCommit={(next) => patchWithSeed({ [textKey]: next })}
                maxLength={140}
                rows={2}
                className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
              />
              <DebouncedTextInput
                type="text"
                placeholder="Time (e.g. 11:34 AM)"
                value={
                  typeof props[timeKey] === "string"
                    ? (props[timeKey] as string)
                    : ""
                }
                onCommit={(next) => patchWithSeed({ [timeKey]: next })}
                maxLength={14}
                className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone mt-1"
              />
            </div>
          );
        })}
      </>
    );
  }

  // v0.31.0k — P07 cookbook inline editor (bill-drop). Distinct
  // from P08's shared branch — bill and doc have structurally
  // different field shapes (tabular row pairs + total pair + stamp
  // for bill; headline + textarea paragraph + byline + date for
  // doc), so folding into one branch would require either lots of
  // per-id conditionals or a confusingly mixed field surface. Two
  // separate branches is cleaner. The bill editor surfaces a title
  // input, 4 row pairs (label/value side-by-side via flex), a
  // total pair, and an optional stamp text input.
  if (animId === "bill-drop") {
    return (
      <>
        <div className="label-eyebrow mb-1">Title</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. RECEIPT — 20 OCT 2025"
          value={typeof props.title === "string" ? props.title : ""}
          onCommit={(next) => patchWithSeed({ title: next })}
          maxLength={36}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-3">
          Line items{" "}
          <span className="text-ink/60 ml-1 font-normal">(up to 4)</span>
        </div>
        {[1, 2, 3, 4].map((i) => {
          const labelKey = `item${i}Label`;
          const valueKey = `item${i}Value`;
          return (
            <div key={i} className="flex gap-1.5 mt-1">
              <DebouncedTextInput
                type="text"
                placeholder={`Item ${i} label`}
                value={
                  typeof props[labelKey] === "string"
                    ? (props[labelKey] as string)
                    : ""
                }
                onCommit={(next) => patchWithSeed({ [labelKey]: next })}
                maxLength={30}
                className="block w-3/5 font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
              />
              <DebouncedTextInput
                type="text"
                placeholder={`Item ${i} value`}
                value={
                  typeof props[valueKey] === "string"
                    ? (props[valueKey] as string)
                    : ""
                }
                onCommit={(next) => patchWithSeed({ [valueKey]: next })}
                maxLength={16}
                className="block w-2/5 font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
              />
            </div>
          );
        })}
        <div className="label-eyebrow mb-1 mt-3">Total</div>
        <div className="flex gap-1.5">
          <DebouncedTextInput
            type="text"
            placeholder="e.g. TOTAL PAID"
            value={typeof props.totalLabel === "string" ? props.totalLabel : ""}
            onCommit={(next) => patchWithSeed({ totalLabel: next })}
            maxLength={20}
            className="block w-3/5 font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
          />
          <DebouncedTextInput
            type="text"
            placeholder="e.g. ₹55,373"
            value={typeof props.totalValue === "string" ? props.totalValue : ""}
            onCommit={(next) => patchWithSeed({ totalValue: next })}
            maxLength={16}
            className="block w-2/5 font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
          />
        </div>
        <div className="label-eyebrow mb-1 mt-3">
          Stamp <span className="text-ink/60 ml-1 font-normal">(optional)</span>
        </div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. 8% LOSS"
          value={typeof props.stampText === "string" ? props.stampText : ""}
          onCommit={(next) => patchWithSeed({ stampText: next })}
          maxLength={20}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
      </>
    );
  }

  // v0.31.0k — P07 cookbook inline editor (doc-drop). Newspaper
  // clipping editor: headline + paragraph textarea + byline + date.
  // The paragraph hint mentions the `**double-asterisks**` syntax
  // for inline gold-highlighted phrase emphasis — the only place
  // in the editor surface where that mini-syntax appears, so it
  // gets called out explicitly. Cookbook rule "one phrase per doc"
  // is encoded only in the planner prompt, not enforced here.
  if (animId === "doc-drop") {
    return (
      <>
        <div className="label-eyebrow mb-1">Headline</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. RBI tightens gold loan LTV norms to 75%"
          value={typeof props.headline === "string" ? props.headline : ""}
          onCommit={(next) => patchWithSeed({ headline: next })}
          maxLength={80}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-2">
          Paragraph{" "}
          <span className="text-ink/60 ml-1 font-normal">
            (wrap one phrase in **double-asterisks** for gold highlight)
          </span>
        </div>
        <DebouncedTextArea
          placeholder="3–4 sentences with one **highlighted phrase**."
          value={typeof props.paragraph === "string" ? props.paragraph : ""}
          onCommit={(next) => patchWithSeed({ paragraph: next })}
          maxLength={400}
          rows={5}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-2">Byline</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. ECONOMIC TIMES"
          value={typeof props.byline === "string" ? props.byline : ""}
          onCommit={(next) => patchWithSeed({ byline: next })}
          maxLength={30}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-2">Date</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. 20 OCT 2025"
          value={typeof props.date === "string" ? props.date : ""}
          onCommit={(next) => patchWithSeed({ date: next })}
          maxLength={20}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
      </>
    );
  }

  // v0.31.0l — P05 cookbook inline editor (zstack-picks). Three
  // hardcoded pick sections separated by a divider; each section
  // carries Brand + Product + Value + Rating (1-5 integer). Slot 3
  // is labeled "(top — leader)" to make the non-obvious mapping
  // visible — human reading order (slot 1 → slot 3) inverts the
  // visual stack order (slot 3 is the LEADER at the top, slot 1 is
  // the BACK card at the bottom). The leader contract is the most
  // important thing for users + AI emission to get right; the
  // editor surfaces it via the label hint, the planner prompt
  // documents it via per-field guidance, and the cookbook section
  // comment in cssAnimationLibrary.ts spells it out for future
  // maintainers.
  //
  // Branches are NOT folded with zstack-calendar (P05 has the
  // same per-section visual but different field shape — picks has
  // 4 fields per card, calendar has 3 — so a folded branch would
  // need a runtime field-shape switch and lose the inline editor
  // clarity). Same precedent P07 set (bill-drop / doc-drop are
  // separate branches).
  if (animId === "zstack-picks") {
    return (
      <>
        <div className="label-eyebrow mb-1">Eyebrow</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. BEST 3 PICKS"
          value={typeof props.eyebrow === "string" ? props.eyebrow : ""}
          onCommit={(next) => patchWithSeed({ eyebrow: next })}
          maxLength={28}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        {[1, 2, 3].map((i) => {
          const brandKey = `pick${i}Brand`;
          const productKey = `pick${i}Product`;
          const valueKey = `pick${i}Value`;
          const ratingKey = `pick${i}Rating`;
          const isLeader = i === 3;
          return (
            <div key={i} className="mt-3 pt-2 border-t-2 border-ink/10">
              <div className="label-eyebrow mb-1">
                Pick {i}
                {isLeader ? (
                  <span className="text-ink/60 ml-1 font-normal">
                    (top — leader)
                  </span>
                ) : null}
              </div>
              <DebouncedTextInput
                type="text"
                placeholder="Brand (e.g. TANISHQ)"
                value={
                  typeof props[brandKey] === "string"
                    ? (props[brandKey] as string)
                    : ""
                }
                onCommit={(next) => patchWithSeed({ [brandKey]: next })}
                maxLength={20}
                className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
              />
              <DebouncedTextInput
                type="text"
                placeholder="Product (e.g. MIA COLLECTION)"
                value={
                  typeof props[productKey] === "string"
                    ? (props[productKey] as string)
                    : ""
                }
                onCommit={(next) => patchWithSeed({ [productKey]: next })}
                maxLength={28}
                className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone mt-1"
              />
              <div className="flex gap-1.5 mt-1">
                <DebouncedTextInput
                  type="text"
                  placeholder="Value (e.g. ₹48,000)"
                  value={
                    typeof props[valueKey] === "string"
                      ? (props[valueKey] as string)
                      : ""
                  }
                  onCommit={(next) => patchWithSeed({ [valueKey]: next })}
                  maxLength={14}
                  className="block w-3/5 font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
                />
                <DebouncedTextInput
                  type="text"
                  placeholder="Rating 1-5"
                  value={
                    typeof props[ratingKey] === "number"
                      ? String(props[ratingKey])
                      : typeof props[ratingKey] === "string"
                        ? (props[ratingKey] as string)
                        : ""
                  }
                  onCommit={(next) => {
                    // Clamp to [0, 5] integer. Empty / NaN → 0.
                    // Out-of-range → clamped at the edge. Same
                    // clamp lives in the card's render fn for
                    // defence in depth.
                    const parsed = parseInt(next, 10);
                    const clamped = Number.isFinite(parsed)
                      ? Math.max(0, Math.min(5, parsed))
                      : 0;
                    patchWithSeed({ [ratingKey]: clamped });
                  }}
                  maxLength={1}
                  className="block w-2/5 font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
                />
              </div>
            </div>
          );
        })}
      </>
    );
  }

  // v0.31.0l — P05 cookbook inline editor (zstack-calendar). Three
  // hardcoded event sections. Each: Date + Event Name + Bump %
  // (optional). Slot 3 is the leader (nearest event, top of
  // stack); same labeling pattern as zstack-picks. Bump field is
  // free-form string — user types "+3.2%" / "-1.5%" literally; no
  // auto-prefix and no validation.
  if (animId === "zstack-calendar") {
    return (
      <>
        <div className="label-eyebrow mb-1">Eyebrow</div>
        <DebouncedTextInput
          type="text"
          placeholder="e.g. NEXT 3 MUHURATS"
          value={typeof props.eyebrow === "string" ? props.eyebrow : ""}
          onCommit={(next) => patchWithSeed({ eyebrow: next })}
          maxLength={28}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        {[1, 2, 3].map((i) => {
          const nameKey = `cal${i}Name`;
          const dateKey = `cal${i}Date`;
          const bumpKey = `cal${i}Bump`;
          const isLeader = i === 3;
          return (
            <div key={i} className="mt-3 pt-2 border-t-2 border-ink/10">
              <div className="label-eyebrow mb-1">
                Event {i}
                {isLeader ? (
                  <span className="text-ink/60 ml-1 font-normal">
                    (top — leader)
                  </span>
                ) : null}
              </div>
              <DebouncedTextInput
                type="text"
                placeholder="Date (e.g. 12 NOV)"
                value={
                  typeof props[dateKey] === "string"
                    ? (props[dateKey] as string)
                    : ""
                }
                onCommit={(next) => patchWithSeed({ [dateKey]: next })}
                maxLength={14}
                className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
              />
              <DebouncedTextInput
                type="text"
                placeholder="Event name (e.g. DIWALI)"
                value={
                  typeof props[nameKey] === "string"
                    ? (props[nameKey] as string)
                    : ""
                }
                onCommit={(next) => patchWithSeed({ [nameKey]: next })}
                maxLength={24}
                className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone mt-1"
              />
              <DebouncedTextInput
                type="text"
                placeholder="Bump % (optional, e.g. +3.2%)"
                value={
                  typeof props[bumpKey] === "string"
                    ? (props[bumpKey] as string)
                    : ""
                }
                onCommit={(next) => patchWithSeed({ [bumpKey]: next })}
                maxLength={10}
                className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone mt-1"
              />
            </div>
          );
        })}
      </>
    );
  }

  // v0.31.0j — P08 cookbook inline editor (quote-self, quote-authority).
  // Shared branch — both variants have an identical input surface
  // (quote textarea + attribution name + attribution role + image URL).
  // They differ only in placeholder copy (which hints at variant
  // intent) and the URL prop name discriminator: self stores in
  // `portraitUrl`, authority stores in `sealUrl`. The render layer
  // reads the variant-specific prop name; the template layer maps
  // `quote.imageUrl` to the right prop.
  //
  // Quote uses DebouncedTextArea (3 rows, 180-char cap) because the
  // text spans up to ~25 words and a single-line input crops it
  // illegibly. Attribution name and role are single-line inputs.
  // URL is a single-line input with an explicit "(optional)" hint
  // — empty triggers the deriveInitials fallback in the render fn.
  if (animId === "quote-self" || animId === "quote-authority") {
    const isSelf = animId === "quote-self";
    const urlKey = isSelf ? "portraitUrl" : "sealUrl";
    return (
      <>
        <div className="label-eyebrow mb-1">Quote</div>
        <DebouncedTextArea
          placeholder={
            isSelf
              ? "e.g. Gold isn't an investment — it's how you keep money from disappearing."
              : "e.g. Gold loans against ornaments are subject to LTV of 75%."
          }
          value={typeof props.quote === "string" ? props.quote : ""}
          onCommit={(next) => patchWithSeed({ quote: next })}
          maxLength={180}
          rows={3}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-2">
          {isSelf ? "Attribution name" : "Institution"}
        </div>
        <DebouncedTextInput
          type="text"
          placeholder={isSelf ? "e.g. Aman Verma" : "e.g. RBI"}
          value={typeof props.attrName === "string" ? props.attrName : ""}
          onCommit={(next) => patchWithSeed({ attrName: next })}
          maxLength={40}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-2">
          {isSelf ? "Role" : "Citation"}
        </div>
        <DebouncedTextInput
          type="text"
          placeholder={
            isSelf
              ? "e.g. Founder, Acme Studio"
              : "e.g. Reserve Bank of India · Circular 2024-25/87"
          }
          value={typeof props.attrRole === "string" ? props.attrRole : ""}
          onCommit={(next) => patchWithSeed({ attrRole: next })}
          maxLength={80}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <div className="label-eyebrow mb-1 mt-2">
          {isSelf ? "Portrait URL" : "Seal / logo URL"}
          <span className="text-ink/60 ml-1 font-normal">(optional)</span>
        </div>
        <DebouncedTextInput
          type="text"
          placeholder={
            isSelf
              ? "https://… (leave blank for initials fallback)"
              : "https://… (leave blank for abbreviation fallback)"
          }
          value={
            typeof props[urlKey] === "string" ? (props[urlKey] as string) : ""
          }
          onCommit={(next) => patchWithSeed({ [urlKey]: next })}
          maxLength={500}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
      </>
    );
  }

  // v0.28.0e — anchored cards. Schema-driven editor renders the
  // right inputs from the registry without per-card hard-coding.
  // Lives at the top of CssAnimPropsForm so it short-circuits the
  // legacy branches below for any registered editable id.
  // v0.29.0d — registry renamed CARD_PROP_SCHEMAS; now also covers
  // the v29 cookbook cards bigstat-takeover + stamp-verdict, so
  // the same short-circuit reaches them too.
  //
  // v0.31.0b — Pass patchWithSeed (NOT raw onPatch) so the schema-
  // driven editor branches get the same first-edit defaultProps
  // seed as the inline branches above. AnchoredField's internal
  // patch shape spreads `...props` then sets one key; with
  // patchWithSeed substituted for onPatch, that spread runs against
  // patchWithSeed's signature, which merges base into updates.
  // When isFirstEdit fires, base = defaultProps and the merged
  // result is `{ ...defaultProps, [field.key]: value }` — exactly
  // the seed shape (props was {}, so spreading it adds nothing).
  // Once props is non-empty, patchWithSeed degenerates to
  // `{ ...props, ...updates }`, byte-identical to the prior path.
  // So this covers bigstat-takeover and stamp-verdict (both ship
  // defaultProps, both reach this branch via CARD_PROP_SCHEMAS)
  // without touching the AnchoredCardEditor / AnchoredField bodies.
  if (animId in CARD_PROP_SCHEMAS) {
    return (
      <AnchoredCardEditor
        animId={animId as EditableCardId}
        props={props}
        onPatch={patchWithSeed}
        sceneId={sceneId}
      />
    );
  }

  // v0.27.4 — inline editors recognize both legacy and v27 card ids
  // for shared prop shapes. The two cards in each pair carry the
  // same prop shape (numbered-list ↔ enumeration: { items: string[] };
  // bill-card ↔ data-reveal: { lines: [{label, amount}] } plus v27's
  // optional heroIndex + eyebrow). Without the OR, v27 pieces with
  // enumeration / data-reveal would show no inline editor and users
  // couldn't edit the content from the storyboard step.
  const isListShape = animId === "numbered-list" || animId === "enumeration";
  const isLinesShape = animId === "bill-card" || animId === "data-reveal";

  if (isListShape) {
    const items = Array.isArray(props.items) ? (props.items as string[]) : [];
    const text = items.join("\n");
    return (
      <label className="block">
        <span className="label-eyebrow mb-1 block">
          List items (one per line)
        </span>
        <DebouncedTextArea
          value={text}
          rows={3}
          onCommit={(value) => {
            const next = value
              .split("\n")
              .map((s) => s.trim())
              .filter(Boolean);
            patchWithSeed({ items: next });
          }}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone focus:outline-none focus:bg-gold-glow/30"
        />
      </label>
    );
  }
  // v0.29.0f — split into two branches. data-reveal carries eyebrow
  // + heroIndex (v0.27 redesign fields); bill-card has only the
  // lines array (v0.26 legacy shape). Both share the lines-table
  // UI. The previous combined branch had `&& animId === "data-reveal"`
  // to gate, leaving bill-card scenes editor-less — only path was
  // hand-editing JSON. The `isLinesShape` const above stays for the
  // v0.27.4 comment context (no longer load-bearing).
  if (animId === "data-reveal") {
    const lines = Array.isArray(props.lines)
      ? (props.lines as Array<{ label?: string; amount?: string }>)
      : [];
    const eyebrow =
      typeof props.eyebrow === "string" ? props.eyebrow : "Pricing";
    const heroIndex =
      typeof props.heroIndex === "number" && Number.isFinite(props.heroIndex)
        ? Math.max(
            0,
            Math.min(
              Math.floor(props.heroIndex),
              Math.max(0, lines.length - 1),
            ),
          )
        : 0;
    return (
      <div className="space-y-1.5">
        <label className="block">
          <span className="label-eyebrow mb-1 block">Eyebrow</span>
          <DebouncedTextInput
            type="text"
            placeholder="Pricing"
            value={eyebrow}
            onCommit={(next) => patchWithSeed({ eyebrow: next })}
            className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
          />
        </label>
        <div className="grid grid-cols-2 gap-1">
          {lines.map((row, i) => (
            <Fragment key={i}>
              <DebouncedTextInput
                type="text"
                placeholder="Label"
                value={row.label ?? ""}
                onCommit={(value) => {
                  const next = lines.slice();
                  next[i] = { ...row, label: value };
                  patchWithSeed({ lines: next });
                }}
                className="font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
              />
              <DebouncedTextInput
                type="text"
                placeholder="Amount"
                value={row.amount ?? ""}
                onCommit={(value) => {
                  const next = lines.slice();
                  next[i] = { ...row, amount: value };
                  patchWithSeed({ lines: next });
                }}
                className="font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
              />
            </Fragment>
          ))}
        </div>
        <label className="block">
          <span className="label-eyebrow mb-1 block">
            Hero row index (0–{Math.max(0, lines.length - 1)})
          </span>
          <input
            type="number"
            min={0}
            max={Math.max(0, lines.length - 1)}
            value={heroIndex}
            onChange={(e) => {
              const v = parseInt(e.target.value, 10);
              patchWithSeed({ heroIndex: Number.isFinite(v) ? v : 0 });
            }}
            className="block w-20 font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
          />
        </label>
      </div>
    );
  }
  if (animId === "bill-card") {
    // v0.29.0f — closes the editor coverage gap. bill-card has been
    // deprecated since v0.27.0 (superseded by data-reveal) but still
    // renders content from props.lines. Until now the only path to
    // edit those lines was hand-editing JSON in dev tools. The
    // editor mirrors the data-reveal lines table; bill-card has no
    // eyebrow or heroIndex (those are v0.27 redesign fields).
    const lines = Array.isArray(props.lines)
      ? (props.lines as Array<{ label?: string; amount?: string }>)
      : [];
    return (
      <div className="space-y-1.5">
        <div className="grid grid-cols-2 gap-1">
          {lines.map((row, i) => (
            <Fragment key={i}>
              <DebouncedTextInput
                type="text"
                placeholder="Label"
                value={row.label ?? ""}
                onCommit={(value) => {
                  const next = lines.slice();
                  next[i] = { ...row, label: value };
                  patchWithSeed({ lines: next });
                }}
                className="font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
              />
              <DebouncedTextInput
                type="text"
                placeholder="Amount"
                value={row.amount ?? ""}
                onCommit={(value) => {
                  const next = lines.slice();
                  next[i] = { ...row, amount: value };
                  patchWithSeed({ lines: next });
                }}
                className="font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
              />
            </Fragment>
          ))}
        </div>
      </div>
    );
  }
  // v0.27.4 — pull-quote inline editor. New for v27 only (the card
  // is v27-exclusive via minFormatVersion).
  if (animId === "pull-quote") {
    const text = typeof props.text === "string" ? props.text : "";
    const attribution =
      typeof props.attribution === "string" ? props.attribution : "";
    return (
      <div className="space-y-1.5">
        <label className="block">
          <span className="label-eyebrow mb-1 block">Quote text</span>
          <DebouncedTextArea
            value={text}
            rows={2}
            placeholder="Aise smart videos ke liye follow kijiye"
            onCommit={(next) => patchWithSeed({ text: next })}
            className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone focus:outline-none focus:bg-gold-glow/30"
          />
        </label>
        <label className="block">
          <span className="label-eyebrow mb-1 block">
            Attribution (optional)
          </span>
          <DebouncedTextInput
            type="text"
            placeholder="— Your name | Your niche"
            value={attribution}
            onCommit={(next) => patchWithSeed({ attribution: next })}
            className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
          />
        </label>
      </div>
    );
  }
  if (animId === "comparison-chips") {
    const before = (props.before ?? {}) as { label?: string; stat?: string };
    const after = (props.after ?? {}) as { label?: string; stat?: string };
    return (
      <div className="grid grid-cols-2 gap-2">
        <div>
          <span className="label-eyebrow">Before</span>
          <DebouncedTextInput
            type="text"
            placeholder="Label"
            value={before.label ?? ""}
            onCommit={(next) =>
              patchWithSeed({ before: { ...before, label: next } })
            }
            className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
          />
          <DebouncedTextInput
            type="text"
            placeholder="Stat"
            value={before.stat ?? ""}
            onCommit={(next) =>
              patchWithSeed({ before: { ...before, stat: next } })
            }
            className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone mt-1"
          />
        </div>
        <div>
          <span className="label-eyebrow">After</span>
          <DebouncedTextInput
            type="text"
            placeholder="Label"
            value={after.label ?? ""}
            onCommit={(next) =>
              patchWithSeed({ after: { ...after, label: next } })
            }
            className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
          />
          <DebouncedTextInput
            type="text"
            placeholder="Stat"
            value={after.stat ?? ""}
            onCommit={(next) =>
              patchWithSeed({ after: { ...after, stat: next } })
            }
            className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone mt-1"
          />
        </div>
      </div>
    );
  }
  if (animId === "alert-banner") {
    const headline = typeof props.headline === "string" ? props.headline : "";
    const severity =
      typeof props.severity === "string" ? props.severity : "info";
    return (
      <div className="space-y-1">
        <select
          value={severity}
          onChange={(e) => patchWithSeed({ severity: e.target.value })}
          className="font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        >
          <option value="info">info</option>
          <option value="warning">warning</option>
          <option value="critical">critical</option>
        </select>
        <DebouncedTextInput
          type="text"
          placeholder="Headline"
          value={headline}
          onCommit={(next) => patchWithSeed({ headline: next })}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
      </div>
    );
  }
  if (animId === "stamp-reveal") {
    const text = typeof props.text === "string" ? props.text : "";
    return (
      <DebouncedTextInput
        type="text"
        placeholder="Stamp text"
        value={text}
        onCommit={(next) => patchWithSeed({ text: next })}
        className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
      />
    );
  }
  if (animId === "solution-card") {
    const problem = typeof props.problem === "string" ? props.problem : "";
    const solution = typeof props.solution === "string" ? props.solution : "";
    return (
      <div className="space-y-1">
        <DebouncedTextInput
          type="text"
          placeholder="Problem"
          value={problem}
          onCommit={(next) => patchWithSeed({ problem: next })}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
        <DebouncedTextInput
          type="text"
          placeholder="Solution"
          value={solution}
          onCommit={(next) => patchWithSeed({ solution: next })}
          className="block w-full font-mono text-sm p-2 border-2 border-ink/60 bg-bone"
        />
      </div>
    );
  }
  // bill-card (v0.26 legacy) and the two background cards still
  // have no inline props — bill-card never had one, and caption-
  // card-bg / letterbox-text-bg have nothing to edit (their content
  // is the React caption overlay's text). v0.27.4 added inline
  // editors for enumeration, data-reveal, and pull-quote above.
  // v0.29.0f — bill-card is no longer in this set (it now has its
  // own inline editor branch above). Only caption-card-bg and
  // letterbox-text-bg legitimately reach here without an editor;
  // anything else is a bug — most likely a card was added to the
  // registry but no editor wired. Warn one-shot per id per page-
  // load (Set guards against console spam from a piece with many
  // such scenes), dev-only.
  if (
    animId !== "caption-card-bg" &&
    animId !== "letterbox-text-bg" &&
    !_warnedNoEditorIds.has(animId)
  ) {
    _warnedNoEditorIds.add(animId);
    if (
      typeof process !== "undefined" &&
      (process as unknown as { env?: { NODE_ENV?: string } })?.env?.NODE_ENV !==
        "production"
    ) {
      // eslint-disable-next-line no-console
      console.warn(
        `[reelchain] CssAnimPropsForm has no editor for animId='${animId}'. ` +
          `Add either a schema entry to CARD_PROP_SCHEMAS or an inline branch.`,
      );
    }
  }
  return null;
}

// ── v0.28.0e — Anchored card editor (schema-driven) ────────────────
//
// Renders one input per AnchoredPropField from the registry. Plain
// HTML inputs, no Form library — matches the existing CssAnimPropsForm
// branches above. Patches the full props object on every change
// (matches the `patchWithSeed({ key: value })` convention).
//
// Field-type dispatch:
//   - "text" → <input type="text"> with placeholder + maxLength
//   - "textarea" → <textarea rows={3}>
//   - "select" → <select> with options (also handles `count` numeric
//                via string→number coercion at write time)
//   - "chartHeights" → N small <input type="number"> in a row
//   - "image" → <PolaroidImageEditor> (sceneId required for blob key)
//
// `sceneId` is required only for the polaroid image field. If
// missing on a polaroid scene (shouldn't happen via PaneControls,
// only via direct unit tests), the image field is hidden but the
// rest of the editor still works — graceful degradation.

function AnchoredCardEditor({
  animId,
  props,
  onPatch,
  sceneId,
}: {
  // v0.29.0d — widened from AnchoredCardId to EditableCardId so the
  // registry lookup includes the v29 cookbook cards too. The
  // component name stays AnchoredCardEditor for diff-minimisation;
  // a future cleanup phase can rename it (the same phase that
  // removes the ANCHORED_CARD_PROP_SCHEMAS alias).
  animId: EditableCardId;
  props: Record<string, unknown>;
  onPatch: (p: Record<string, unknown>) => void;
  sceneId?: string;
}) {
  const schema = CARD_PROP_SCHEMAS[animId];
  return (
    <div className="space-y-2">
      {schema.map((field) => (
        <AnchoredField
          key={field.key}
          field={field}
          animId={animId}
          value={props[field.key]}
          onChange={(value) => {
            // Spread + replace pattern (matches enumeration / data-
            // reveal branches above). undefined values get spread in
            // as undefined; consumers (renderer, parser) treat
            // missing and undefined identically per existing convention.
            const next = { ...props, [field.key]: value };
            onPatch(next);
          }}
          sceneId={sceneId}
          // v0.28.0f — sibling-props access for the polaroid image
          // case (the editor needs imagePrompt / imagePromptSource
          // alongside image, all of which live on the same props bag).
          // Other field types ignore allProps.
          allProps={props}
        />
      ))}
    </div>
  );
}

const SHARED_INPUT_CLASS =
  "block w-full font-mono text-xs p-1.5 border-2 border-ink/60 bg-bone focus:outline-none focus:bg-gold-glow/30";

function AnchoredField({
  field,
  animId,
  value,
  onChange,
  sceneId,
  allProps,
}: {
  field: AnchoredPropField;
  // v0.29.0d — widened from AnchoredCardId to EditableCardId. The
  // only place this prop is consumed inside the function is the
  // anchored_scroll textarea-rows branch below; cookbook ids never
  // match that string check, so they pass through harmlessly.
  animId: EditableCardId;
  value: unknown;
  onChange: (newValue: unknown) => void;
  sceneId?: string;
  /** v0.28.0f — full props bag, used by the image case to read
   *  sibling fields (imagePrompt / imagePromptSource). Other
   *  field types ignore this. */
  allProps?: Record<string, unknown>;
}) {
  // Common label row. Required fields get a small * marker.
  const labelRow = (
    <span className="label-eyebrow mb-1 block">
      {field.label}
      {field.required ? <span className="text-alert ml-1">*</span> : null}
    </span>
  );
  const helpRow = field.helpText ? (
    <span className="block mt-1 font-editorial italic text-[11px] text-ink/60">
      {field.helpText}
    </span>
  ) : null;

  switch (field.type) {
    case "text": {
      const stringValue = typeof value === "string" ? value : "";
      return (
        <label className="block">
          {labelRow}
          {/* v0.31.0d — DebouncedTextInput (in place of native <input
              type="text">) so anchored / cookbook-schema card editors
              (bigstat-takeover, stamp-verdict, anchored_polaroid,
              anchored_coinstack, anchored_scroll, anchored_statbadge,
              …) stop mutating the store on every keystroke. v0.31.0c
              covered CssAnimPropsForm's inline branches only — this
              branch (the CARD_PROP_SCHEMAS path through AnchoredCardEditor)
              kept the per-keystroke thrash that the user reported as
              "still loading everything if one value or char is change".
              Passing AnchoredField's existing `onChange` prop straight
              into the wrapper's `onCommit` slot is fully contravariant
              with the `(next: string) => void` slot the wrapper exposes. SHARED_INPUT_CLASS, placeholder,
              maxLength all pass through unchanged. */}
          <DebouncedTextInput
            type="text"
            value={stringValue}
            placeholder={field.placeholder}
            maxLength={field.maxLength}
            onCommit={onChange}
            className={SHARED_INPUT_CLASS}
          />
          {helpRow}
        </label>
      );
    }
    case "textarea": {
      const stringValue = typeof value === "string" ? value : "";
      // Scroll body gets 4 rows; everything else gets 3. (Only
      // scroll uses textarea today, but keep the dispatch for
      // future fields.)
      const rows = animId === "anchored_scroll" && field.key === "body" ? 4 : 3;
      return (
        <label className="block">
          {labelRow}
          {/* v0.31.0d — DebouncedTextArea (in place of native
              <textarea>) for the same reason as the text case above:
              schema-driven editor textareas (anchored_scroll body,
              pull-quote when reached via the schema path, etc.)
              must not thrash the store on every keystroke. */}
          <DebouncedTextArea
            value={stringValue}
            placeholder={field.placeholder}
            maxLength={field.maxLength}
            rows={rows}
            onCommit={onChange}
            className={SHARED_INPUT_CLASS}
          />
          {helpRow}
        </label>
      );
    }
    case "select": {
      // Coinstack's count field is a number in the data model but
      // a string in <option> values — coerce on write for that key.
      const stringValue =
        typeof value === "string"
          ? value
          : typeof value === "number"
            ? String(value)
            : (field.options?.[0]?.value ?? "");
      const isCountField = field.key === "count";
      return (
        <label className="block">
          {labelRow}
          <select
            value={stringValue}
            onChange={(e) => {
              const v = e.target.value;
              onChange(isCountField ? Number(v) : v);
            }}
            className={SHARED_INPUT_CLASS}
          >
            {(field.options ?? []).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          {helpRow}
        </label>
      );
    }
    case "chartHeights": {
      // Editing one bar replaces only that index; the rest of the
      // array is preserved. If the array isn't yet set, seed an
      // ascending default sized to arrayLength.
      const length = field.arrayLength ?? 5;
      const defaults =
        length === 6 ? [30, 45, 38, 60, 70, 90] : [30, 50, 65, 80, 100];
      const heights = Array.isArray(value)
        ? (value as unknown[]).map((v, i) =>
            typeof v === "number" && Number.isFinite(v)
              ? Math.max(0, Math.min(100, v))
              : (defaults[i] ?? 50),
          )
        : defaults.slice(0, length);
      // Pad / truncate to length.
      const sized = Array.from(
        { length },
        (_, i) => heights[i] ?? defaults[i] ?? 50,
      );
      return (
        <div>
          {labelRow}
          <div className="flex gap-1">
            {sized.map((h, i) => (
              <input
                key={i}
                type="number"
                min={0}
                max={100}
                value={h}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  const safe = Number.isFinite(v)
                    ? Math.max(0, Math.min(100, v))
                    : 0;
                  const next = sized.map((existing, j) =>
                    j === i ? safe : existing,
                  );
                  onChange(next);
                }}
                className="w-12 font-mono text-xs p-1 border-2 border-ink/60 bg-bone text-center"
              />
            ))}
          </div>
          {helpRow}
        </div>
      );
    }
    case "image": {
      // Polaroid only. Without sceneId we can't compute the blob
      // key — render a stub and skip. (Shouldn't happen via
      // PaneControls; this is graceful degradation for tests.)
      if (!sceneId) {
        return (
          <div className="font-mono text-[11px] text-ink/40 italic">
            Image upload unavailable (no scene context)
          </div>
        );
      }
      const stringValue = typeof value === "string" ? value : undefined;
      // v0.28.0f — sibling props for the prompt panel.
      const imagePrompt =
        typeof allProps?.imagePrompt === "string"
          ? allProps.imagePrompt
          : undefined;
      const imagePromptSource =
        allProps?.imagePromptSource === "ai"
          ? "ai"
          : allProps?.imagePromptSource === "heuristic"
            ? "heuristic"
            : undefined;
      return (
        <div>
          {labelRow}
          <PolaroidImageEditor
            sceneId={sceneId}
            currentValue={stringValue}
            onChange={(v) => onChange(v)}
            imagePrompt={imagePrompt}
            imagePromptSource={imagePromptSource}
          />
          {helpRow}
        </div>
      );
    }
    default: {
      return null;
    }
  }
}

// v0.29.0i — StatusMoodPicker, SizePicker, findCssAnimationId, and
// the STATUS_MOOD_AWARE_CARDS / SIZE_AWARE_CARDS allow-lists all
// moved to SceneTweakPanel.tsx alongside the picker UI. SceneCard
// re-exports findCssAnimationId at the top of the file to keep
// `from "./SceneCard"` import paths stable; everything else lives in
// SceneTweakPanel now.

// v0.29.0f — one-shot dedup for the no-editor warning at the bottom
// of CssAnimPropsForm. Module-level Set means the warning fires at
// most once per id per page-load, even across many SceneCard
// instances or component re-renders. Wired to the defensive branch
// just before the function's `return null;` fallback — if a card
// reaches that fallback and isn't in the explicit no-editor set
// (caption-card-bg / letterbox-text-bg), we warn once. Helps
// diagnose future "I picked X but can't edit it" reports without
// users having to inspect dev tools.
const _warnedNoEditorIds = new Set<string>();

// ── v0.28.0a — Anchor picker (drag-to-anchor UI) ───────────────────
//
// Clickable wrapper around the scene thumb plus 3 preset buttons.
// Used in SceneCard when `composition === "anchored_overlay"`.
//
// Click on the thumb → calculate handX/handY from click position
// (clamped 0–100, rounded to integer) and dispatch patchScene.
//
// 3 presets: Left palm (30, 70), Center (50, 70), Right palm
// (70, 70). All three keep handY at 70 because the speaker's hand
// is almost always in the lower-third frame in jewelry vertical
// reels; the y-axis is rarely touched (and v0.28.0a doesn't ship
// a vertical preset row to keep the UI minimal-viable).
//
// The marker dot is drawn inside CompositionThumb's SVG (above) —
// visible in the preview but NOT exported to the MP4 (the renderer
// emits no anchor dot, only the card itself).
//
// What's intentionally NOT here in v0.28.0a:
//   - Drag handle / smooth motion. Click-to-set only.
//   - Magnetic zones / snap-to-grid. Continuous coords.
//   - Batch-set across all scenes. Per-scene only.
//   - Keyboard shortcuts. Click only.
// All of the above are deferred to a later phase if user feedback
// demands them.

function AnchorPicker({
  scene,
  primary,
  secondary,
  tertiary,
}: {
  scene: Scene;
  primary: VisualSource;
  secondary?: VisualSource;
  tertiary?: VisualSource;
}) {
  const patchScene = usePieceStore((s) => s.patchScene);
  const handX = typeof scene.handX === "number" ? scene.handX : 50;
  const handY = typeof scene.handY === "number" ? scene.handY : 70;

  function onThumbClick(ev: React.MouseEvent<HTMLDivElement>) {
    const rect = ev.currentTarget.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * 100;
    const y = ((ev.clientY - rect.top) / rect.height) * 100;
    const clampedX = Math.max(0, Math.min(100, Math.round(x)));
    const clampedY = Math.max(0, Math.min(100, Math.round(y)));
    patchScene(scene.id, { handX: clampedX, handY: clampedY });
  }

  function applyPreset(nextX: number, nextY: number) {
    patchScene(scene.id, { handX: nextX, handY: nextY });
  }

  return (
    <div className="flex flex-col gap-1.5">
      {/* Thumb is wrapped in a click-target div; the SVG inside has
          pointerEvents=none on the marker so clicks pass through
          and the wrapper's onClick fires for ANY pixel inside the
          thumb (including over the marker). */}
      <div
        onClick={onThumbClick}
        className="cursor-crosshair"
        title="Click to set hand anchor"
      >
        <CompositionThumb
          composition={scene.composition ?? "anchored_overlay"}
          primary={primary}
          secondary={secondary}
          tertiary={tertiary}
          handX={handX}
          handY={handY}
        />
      </div>
      {/* 3 preset buttons. Y stays at 70 across all three — see
          rationale in the component comment above. */}
      <div className="flex gap-1">
        <button
          type="button"
          onClick={() => applyPreset(30, 70)}
          title="Left palm anchor (30, 70)"
          className="flex-1 border border-ink/30 px-1 py-0.5 font-mono text-[9px] uppercase tracking-wider hover:bg-gold-glow transition-colors"
        >
          ◀ Left
        </button>
        <button
          type="button"
          onClick={() => applyPreset(50, 70)}
          title="Center anchor (50, 70)"
          className="flex-1 border border-ink/30 px-1 py-0.5 font-mono text-[9px] uppercase tracking-wider hover:bg-gold-glow transition-colors"
        >
          ● Cent
        </button>
        <button
          type="button"
          onClick={() => applyPreset(70, 70)}
          title="Right palm anchor (70, 70)"
          className="flex-1 border border-ink/30 px-1 py-0.5 font-mono text-[9px] uppercase tracking-wider hover:bg-gold-glow transition-colors"
        >
          Right ▶
        </button>
      </div>
      {/* Numeric readout — both for documentary purposes (so the
          user sees the discrete values) and because pure-marker UI
          can drift into ambiguity at small thumb sizes. */}
      <div className="font-mono text-[9px] text-ink/50 tracking-wider">
        x:{handX}% y:{handY}%
      </div>
    </div>
  );
}

// ── Composition thumbnail (SVG schematic) ──────────────────────────

/**
 * Tiny 60px-wide schematic for the active composition. Pure SVG, no
 * real assets — just colored rectangles so the user can see the
 * layout shape. Picks a fill colour per pane based on its kind.
 */
function CompositionThumb({
  composition,
  primary,
  secondary,
  tertiary,
  handX,
  handY,
}: {
  composition: Composition;
  primary: VisualSource;
  secondary?: VisualSource;
  tertiary?: VisualSource;
  // v0.28.0a — anchor coords for the schematic dot in
  // `anchored_overlay`. 0–100 percent of the thumb. Defaults
  // match the Scene field defaults: 50 / 70.
  handX?: number;
  handY?: number;
}) {
  const W = 60;
  const H = 107; // 9:16 of 60
  const fill = (vs: VisualSource | undefined) => {
    if (!vs || vs.kind === "none") return "#e8e1d6"; // bone-ish
    if (vs.kind === "master_video") return "#1a1a1a";
    if (vs.kind === "ai_image" || vs.kind === "stock_image") return "#c9a23b";
    if (vs.kind === "ai_video" || vs.kind === "stock_video") return "#7a8b6f";
    if (vs.kind === "css_animation") return "#d9c9a8";
    return "#888";
  };

  const rects: {
    x: number;
    y: number;
    w: number;
    h: number;
    fill: string;
    round?: number;
  }[] = [];
  if (composition === "solo") {
    rects.push({ x: 0, y: 0, w: W, h: H, fill: fill(primary) });
  } else if (composition === "split_horizontal") {
    rects.push({ x: 0, y: 0, w: W, h: H / 2, fill: fill(primary) });
    rects.push({ x: 0, y: H / 2, w: W, h: H / 2, fill: fill(secondary) });
  } else if (composition === "split_vertical") {
    rects.push({ x: 0, y: 0, w: W / 2, h: H, fill: fill(primary) });
    rects.push({ x: W / 2, y: 0, w: W / 2, h: H, fill: fill(secondary) });
  } else if (composition === "split_thirds") {
    const tt = !tertiary || tertiary.kind === "none";
    if (tt) {
      rects.push({ x: 0, y: 0, w: W, h: H / 2, fill: fill(primary) });
      rects.push({ x: 0, y: H / 2, w: W, h: H / 2, fill: fill(secondary) });
    } else {
      rects.push({ x: 0, y: 0, w: W, h: H / 3, fill: fill(primary) });
      rects.push({ x: 0, y: H / 3, w: W, h: H / 3, fill: fill(secondary) });
      rects.push({
        x: 0,
        y: (2 * H) / 3,
        w: W,
        h: H / 3,
        fill: fill(tertiary),
      });
    }
  } else if (composition.startsWith("pip_")) {
    rects.push({ x: 0, y: 0, w: W, h: H, fill: fill(primary) });
    const sw = W * 0.35;
    const margin = 4;
    let sx = margin,
      sy = margin;
    if (composition === "pip_top_right") sx = W - sw - margin;
    if (composition === "pip_bottom_left") sy = H - sw - margin;
    if (composition === "pip_bottom_right") {
      sx = W - sw - margin;
      sy = H - sw - margin;
    }
    rects.push({
      x: sx,
      y: sy,
      w: sw,
      h: sw,
      fill: fill(secondary),
      round: sw / 2,
    });
  } else if (composition === "overlay") {
    rects.push({ x: 0, y: 0, w: W, h: H, fill: fill(primary) });
    rects.push({ x: 0, y: 0, w: W, h: H, fill: fill(secondary) });
  } else if (composition === "sequence") {
    rects.push({ x: 0, y: 0, w: W / 2 - 1, h: H, fill: fill(primary) });
    rects.push({
      x: W / 2 + 1,
      y: 0,
      w: W / 2 - 1,
      h: H,
      fill: fill(secondary),
    });
  } else if (composition === "anchored_overlay") {
    // v0.28.0a — master video fills the frame; the anchor marker
    // (rendered separately as an SVG circle below) shows where the
    // overlay card would land.
    rects.push({ x: 0, y: 0, w: W, h: H, fill: fill(primary) });
  }

  // v0.28.0a — anchor marker for anchored_overlay scenes. Drawn as
  // a gold-ringed circle at (handX%, handY%) with a hairline crosshair
  // for clarity at thumb scale. Defaults to (50, 70) when unset.
  const showAnchorMarker = composition === "anchored_overlay";
  const cx = ((typeof handX === "number" ? handX : 50) / 100) * W;
  const cy = ((typeof handY === "number" ? handY : 70) / 100) * H;

  return (
    <svg
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      className="border-2 border-ink/30 flex-shrink-0"
      aria-label="Composition schematic"
    >
      {rects.map((r, i) => (
        <rect
          key={i}
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          rx={r.round ?? 0}
          ry={r.round ?? 0}
          fill={r.fill}
          opacity={composition === "overlay" && i === 1 ? 0.5 : 1}
        />
      ))}
      {/* v0.28.0a — anchor marker. 12px viewBox unit gold dot with a
          hairline ring. Drawn last so it sits on top of the master
          rect. */}
      {showAnchorMarker ? (
        <g pointerEvents="none">
          <circle
            cx={cx}
            cy={cy}
            r={5.5}
            fill="#E8B41B"
            stroke="#0A0A0A"
            strokeWidth={1.5}
          />
          <circle cx={cx} cy={cy} r={1.5} fill="#0A0A0A" />
        </g>
      ) : null}
    </svg>
  );
}
