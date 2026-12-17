// Step 06 — Storyboard.
//
// v0.15 — Replaces the v0.14 22-button "treatment" grid with a clean
// 3-control composition editor:
//   1. Composition picker (10 buttons → 8 logical compositions, with
//      4 PIP corners exposed as separate options)
//   2. Primary visual kind picker (master_video, ai_image, stock_image,
//      ai_video, stock_video, css_animation, none) + CSS-animation
//      sub-picker + props editor when applicable
//   3. Secondary / tertiary (only when composition demands them)
//
// Each scene card also gets a tiny inline schematic preview so the
// user can see the layout shape change as they toggle controls.
//
// The seed flow stays the same (script lines → scenes), but defaults
// now produce v0.15-shaped scenes (composition + primary + secondary?)
// instead of v0.14 treatments.

import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  generateSceneId,
  isSceneAssetReady,
  getStylePreset,
  getColorTheme,
  resolvePieceStyleId,
  resolvePieceThemeId,
  resolveCaptionTemplate,
  // v0.27.6a — template-first auto-derive for v27 pieces. The
  // classifier maps a script line + position to one of five
  // templates; SCENE_TEMPLATES[name].expandToScene(inputs) returns
  // the partial Scene shape (composition + primary [+ secondary] +
  // mood + captionPosition).
  SCENE_TEMPLATES,
  classifyTemplate,
  positionFromIndex,
} from "@reelchain/shared";
import type {
  Scene,
  Composition,
  VisualSource,
  VisualSourceKind,
  CaptionTemplate,
} from "@reelchain/shared";
import { usePieceStore } from "../store/piece.ts";
import { useProfileStore } from "../store/profile.ts";
import { Button } from "../components/ui/Button.tsx";
import { Card } from "../components/ui/Card.tsx";
// v0.28.0r — SceneCard + its picker tables / composition predicates
// extracted into a shared component file so AssembleStep's edit-in-
// place card can render the same complete editor. StoryboardStep's
// rendered output is byte-identical to v0.28.0p; only the file that
// owns the component definition has changed.
import {
  SceneCard,
  COMPOSITION_OPTIONS,
  KIND_OPTIONS,
  needsSecondary,
  needsTertiary,
} from "../components/ui/SceneCard.tsx";

// ── Editorial defaults (replaces pickTreatmentForScene) ─────────────

/**
 * v0.15 — Editorial seed for one scene. Returns a Scene-shaped object
 * with composition + primary + secondary?.
 *
 * Pattern: open with master, vary middle, close with a CSS animation
 * card so the reel ends on a CTA-friendly beat. Mirrors the v0.14
 * intent (talking_head_caption open → caption_card / text_letterbox
 * close) without the bundled treatments.
 *
 * v0.27.4 — formatVersion parameter added. v26-format pieces emit
 * the legacy card ids exactly as they did before (byte-identical
 * output for v26 paths). v27-format pieces emit:
 *   - last-scene CTA → pull-quote (Template E, the v0.27.1
 *     replacement for closing CTAs)
 *   - list-y voice → enumeration (the v0.27.0 rename of numbered-list)
 *   - middle rotation → lower_third + master_video instead of
 *     caption-card-bg solo; pip_top_right + stamp-reveal instead
 *     of letterbox-text-bg solo
 *
 * The default value is "v26" so any caller that hasn't been updated
 * yet still gets the legacy behaviour. New callers must pass the
 * piece's rendererFormatVersion explicitly.
 *
 * v0.27.6a — v27 path is now template-first. Each script line is
 * run through `classifyTemplate(voice, position)` which picks one
 * of the five Visual System 1.0 templates (hero_statement,
 * data_reveal, comparison, lower_third_caption, cinematic_quote);
 * the chosen template's `expandToScene(inputs)` returns the partial
 * Scene shape (composition + primary [+ secondary] + mood +
 * captionPosition).
 *
 * The v26 path is UNCHANGED — same isFirst / isLast / looksLikeList
 * branches, same cycleNoAssetsV26 / cycleWithAssets rotation. v26
 * pieces continue to seed byte-identically to the v0.27.4 baseline
 * (the byte-identical contract holds).
 */
function pickCompositionForScene(
  index: number,
  totalScenes: number,
  scriptLine: { voice?: string },
  hasAssets: boolean,
  formatVersion: "v26" | "v27" | "v28" | "v29" = "v26",
): Pick<
  Scene,
  | "composition"
  | "primary"
  | "secondary"
  | "tertiary"
  | "mood"
  | "captionPosition"
  // v0.28.0a — anchored_overlay scenes also seed handX / handY.
  | "handX"
  | "handY"
> {
  // v0.27.6a — v27 / v28 pieces route through the template classifier.
  // hasAssets is intentionally NOT consulted here: templates encode
  // editorial intent independent of which assets the user has
  // uploaded. The v26 cycleWithAssets rotation stays in place for
  // v26 pieces; for v27 / v28, asset attachment is per-scene
  // afterwards.
  // v0.29.0d — v29 pieces also route through the classifier (same
  // path as v28 above). v29 inherits all v28-era templates plus
  // the cookbook templates added in v0.29.0c (bigstat_takeover,
  // stamp_verdict). The classifier itself doesn't yet emit v29-only
  // templates from voice keywords (cookbook templates are reached
  // via planner output, not the regex classifier), but routing v29
  // through this branch preserves the v28 anchored_overlay coverage
  // for v29 pieces and keeps the v26 fallback isolated to v26.
  if (
    formatVersion === "v27" ||
    formatVersion === "v28" ||
    formatVersion === "v29"
  ) {
    const position = positionFromIndex(index, totalScenes);
    const { template, inputs } = classifyTemplate(
      scriptLine.voice ?? "",
      position,
      // v0.28.0a — thread formatVersion to the classifier so v28
      // pieces pick up anchored_overlay templates for matching
      // shapes (numeric / verdict / cert).
      formatVersion,
    );
    return SCENE_TEMPLATES[template].expandToScene(inputs);
  }

  // ─── v26 path — byte-identical to v0.27.4 baseline ───
  const isFirst = index === 0;
  const isLast = index === totalScenes - 1;
  // Flag preserved for code-shape parity with the v0.27.4 baseline;
  // always false on this branch (the v27 early-return is above).
  // Existing `isV27 ? X : Y` ternaries below resolve to Y at runtime.
  const isV27 = false;

  // Open strong: master video, full-bleed.
  if (isFirst) {
    return {
      composition: "solo",
      primary: { kind: "master_video" },
    };
  }

  // Close on a caption card so the user has room for a CTA.
  if (isLast) {
    if (isV27) {
      // v27: pull-quote for the closing line. The `text` prop is
      // empty so the picker / inline editor can fill it with the
      // creator's CTA copy. Default attribution stays empty
      // (creators add their handle in-app).
      return {
        composition: "solo",
        primary: {
          kind: "css_animation",
          cssAnimationId: "pull-quote",
          cssAnimationProps: { text: "", attribution: "" },
        },
      };
    }
    return {
      composition: "solo",
      primary: {
        kind: "css_animation",
        cssAnimationId: totalScenes <= 3 ? "caption-card-bg" : "letterbox-text-bg",
      },
    };
  }

  // List-y voice → enumeration in v27 / numbered-list in v26.
  if (looksLikeList(scriptLine.voice)) {
    return {
      composition: "solo",
      primary: {
        kind: "css_animation",
        cssAnimationId: isV27 ? "enumeration" : "numbered-list",
        cssAnimationProps: { items: extractListItems(scriptLine.voice ?? "") },
      },
    };
  }

  // Middle: rotate between visual variety.
  // v0.27.4 — v27 swaps caption-card-bg/letterbox-text-bg solo
  // entries for lower_third (composition zone) and pip_top_right +
  // stamp-reveal (text accent over master). The pattern stays the
  // same — open with master, vary the middle — but the variety now
  // uses v27 vocabulary.
  const cycleNoAssetsV26: Array<
    Pick<Scene, "composition" | "primary" | "secondary" | "tertiary">
  > = [
    {
      composition: "solo",
      primary: { kind: "css_animation", cssAnimationId: "caption-card-bg" },
    },
    {
      composition: "solo",
      primary: { kind: "master_video" },
    },
    {
      composition: "solo",
      primary: { kind: "css_animation", cssAnimationId: "letterbox-text-bg" },
    },
    {
      composition: "solo",
      primary: { kind: "master_video" },
    },
  ];
  const cycleNoAssetsV27: Array<
    Pick<Scene, "composition" | "primary" | "secondary" | "tertiary">
  > = [
    // lower_third: master video upper 75%, caption strip lower 25%.
    // The strip is a composition zone, not a card; the React
    // caption overlay positions on it (after Bug 3's selector fix).
    {
      composition: "lower_third",
      primary: { kind: "master_video" },
    },
    {
      composition: "solo",
      primary: { kind: "master_video" },
    },
    // pip_top_right + stamp-reveal: text accent in the corner over
    // the talking head. Empty `text` so the inline editor / planner
    // fills it with the scene's emphasised word.
    {
      composition: "pip_top_right",
      primary: { kind: "master_video" },
      secondary: {
        kind: "css_animation",
        cssAnimationId: "stamp-reveal",
        cssAnimationProps: { text: "" },
      },
    },
    {
      composition: "solo",
      primary: { kind: "master_video" },
    },
  ];
  const cycleNoAssets = isV27 ? cycleNoAssetsV27 : cycleNoAssetsV26;
  const cycleWithAssets: Array<
    Pick<Scene, "composition" | "primary" | "secondary" | "tertiary">
  > = [
    {
      composition: "solo",
      primary: { kind: "ai_image" },
    },
    {
      composition: "solo",
      primary: { kind: "master_video" },
    },
    {
      composition: "split_horizontal",
      primary: { kind: "master_video" },
      secondary: { kind: "ai_image" },
    },
    {
      composition: "solo",
      primary: { kind: "master_video" },
    },
    {
      composition: "overlay",
      primary: { kind: "master_video" },
      secondary: { kind: "ai_image" },
    },
  ];
  const cycle = hasAssets ? cycleWithAssets : cycleNoAssets;
  return cycle[(index - 1) % cycle.length];
}

function pieceHasAssets(piece: {
  masterFootage?: { fileRef: string } | undefined;
  storyboard: { scenes: Scene[] };
}): boolean {
  if (piece.masterFootage?.fileRef) return true;
  return piece.storyboard.scenes.some((s) => {
    for (const vs of [s.primary, s.secondary, s.tertiary]) {
      if (vs && (vs.imageRef || vs.videoRef)) return true;
    }
    return false;
  });
}

function looksLikeList(voiceText?: string): boolean {
  if (!voiceText) return false;
  const commas = (voiceText.match(/,/g) || []).length;
  if (commas >= 3) return true;
  if (
    /\b(first|second|third|fourth|pehla|doosra|teesra|chautha)\b/i.test(
      voiceText,
    )
  ) {
    return true;
  }
  if (/\b1\.\s.+\b2\.\s.+\b3\./.test(voiceText)) return true;
  return false;
}

function extractListItems(voiceText: string): string[] {
  if (!voiceText) return [];
  const numbered = voiceText.match(/\d+[.)\s]+([^\d]+?)(?=\s*\d+[.)\s]|$)/g);
  if (numbered && numbered.length >= 2) {
    return numbered
      .map((s) => s.replace(/^\s*\d+[.)\s]+/, "").trim())
      .filter((s) => s.length > 2)
      .slice(0, 5);
  }
  const ordinalSplit = voiceText.split(
    /\b(?:first|second|third|fourth|fifth|pehla|doosra|teesra|chautha|paanchwa)\b/i,
  );
  if (ordinalSplit.length >= 3) {
    return ordinalSplit
      .slice(1)
      .map((s) =>
        s.replace(/^[\s—–-]+/, "").replace(/[.,!?]+\s*$/, "").trim(),
      )
      .filter((s) => s.length > 2)
      .slice(0, 5);
  }
  const commaItems = voiceText
    .split(/,/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);
  if (commaItems.length >= 3) return commaItems.slice(0, 5);
  return [];
}

// ── Main component ────────────────────────────────────────────────

export function StoryboardStep() {
  const navigate = useNavigate();
  const piece = usePieceStore((s) => s.piece);
  const setScenes = usePieceStore((s) => s.setScenes);
  // v0.27.6 — explicit "regenerate from script" path (used by both
  // the auto-seed effect and the staleness banner's Regenerate
  // button). Distinct from setScenes — this stamps
  // storyboard.seededFromScriptAt so the banner clears.
  const seedScenesFromScript = usePieceStore((s) => s.seedScenesFromScript);
  // v0.27.6 — "Keep as-is" dismissal for the staleness banner.
  const dismissScriptStoryboardStaleness = usePieceStore(
    (s) => s.dismissScriptStoryboardStaleness,
  );
  const patchScenePerScene = usePieceStore((s) => s.patchScene);
  const patchSceneCaptionOverrides = usePieceStore(
    (s) => s.patchSceneCaptionOverrides,
  );
  const patchSceneComposition = usePieceStore((s) => s.patchSceneComposition);
  const patchScenePane = usePieceStore((s) => s.patchScenePane);
  // v0.27.4 — opt-in v26 → v27 piece refresh action. Wired to a
  // small button below the at-a-glance row, gated to v26 pieces
  // only (no-op for v27 pieces; idempotent in the store either way).
  const refreshPieceToV27 = usePieceStore((s) => s.refreshPieceToV27);

  const profile = useProfileStore((s) => s.profile);
  const resolvedStyle = useMemo(
    () =>
      getStylePreset(resolvePieceStyleId(piece, profile)) as unknown as {
        caption?: { defaultPosition?: string };
        animation?: { entrance?: string };
      },
    [piece, profile],
  );
  const pieceCaptionTemplate = useMemo(
    () => resolveCaptionTemplate(piece) as unknown as CaptionTemplate,
    [piece],
  );

  const [seeded, setSeeded] = useState(false);

  // v0.27.6 — Pure helper: derive a fresh Scene[] from the current
  // piece.script.lines. Used by the auto-seed effect and the
  // explicit "Regenerate from script" button (banner + dropdown).
  // Mirrors the v0.27.4 auto-seed logic exactly — same composition
  // picker, same legacy field stamping, same v27/v26 branch.
  function deriveScenesFromScript(): Scene[] {
    const hasAssets = pieceHasAssets(piece);
    const formatVersion = piece.rendererFormatVersion ?? "v26";
    return piece.script.lines.map((line, i) => {
      const editorial = pickCompositionForScene(
        i,
        piece.script.lines.length,
        line,
        hasAssets,
        formatVersion,
      );
      const scene: Scene = {
        id: generateSceneId() ?? `scene-${i}`,
        index: i + 1,
        // Legacy fields kept for back-compat with v0.14 readers;
        // post-migration the renderer reads composition + primary.
        treatment: "talking_head_full",
        assetKind: "talking_head",
        voice: line.voice,
        visualBrief: line.visual,
        durationSec: line.durationSec,
        composition: editorial.composition,
        primary: editorial.primary,
        ...(editorial.secondary ? { secondary: editorial.secondary } : {}),
        ...(editorial.tertiary ? { tertiary: editorial.tertiary } : {}),
        // v0.27.6a — propagate scene-level mood + captionPosition
        // when the picker emits them (v27 path through templates).
        // v26 pickCompositionForScene never sets these so the
        // spreads are no-ops on v26 — the byte-identical contract
        // for v26 pieces holds.
        ...(editorial.mood ? { mood: editorial.mood } : {}),
        ...(editorial.captionPosition
          ? { captionPosition: editorial.captionPosition }
          : {}),
      };
      return scene;
    });
  }

  // v0.27.6 — Detect "script changed since storyboard was built".
  // Both timestamps must be set for the check to fire; pieces
  // created before v0.27.6 (no timestamps) never trip this banner.
  // The store's setScriptLines stamps script.lastEditedAt;
  // seedScenesFromScript and dismissScriptStoryboardStaleness
  // stamp storyboard.seededFromScriptAt. Per-scene edits
  // (composition, voice override, asset attach) deliberately don't
  // touch either field — those refinements aren't a stale signal.
  const scriptStoryboardStale =
    !!piece.script.lastEditedAt &&
    !!piece.storyboard.seededFromScriptAt &&
    piece.script.lastEditedAt > piece.storyboard.seededFromScriptAt &&
    piece.storyboard.scenes.length > 0;

  // Auto-seed scenes from script lines on first visit.
  useEffect(() => {
    if (seeded) return;
    if (
      piece.script.lines.length > 0 &&
      piece.storyboard.scenes.length === 0
    ) {
      // v0.27.6 — switched from setScenes to seedScenesFromScript so
      // the staleness banner gates correctly on subsequent script
      // edits. Behaviourally identical for the empty-scenes case.
      seedScenesFromScript(deriveScenesFromScript());
    }
    setSeeded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // v0.27.6 — Discard scenes & re-seed from current script. Wiped
  // state includes per-scene composition choices, asset
  // attachments, voice/visual overrides, list-item splits,
  // caption overrides — anything that diverged from the script.
  // Confirm dialog is intentionally specific so the user knows
  // what they're losing.
  function regenerateFromScript() {
    if (
      !confirm(
        "Regenerate every scene from the current script?\n\n" +
          "This DISCARDS:\n" +
          "  • per-scene composition choices\n" +
          "  • uploaded assets attached to scenes\n" +
          "  • voice/visual/caption overrides made in storyboard\n\n" +
          "The script's voice / visual / duration become the new scene defaults.",
      )
    ) {
      return;
    }
    seedScenesFromScript(deriveScenesFromScript());
  }

  function reseedCompositions() {
    if (
      !confirm(
        "Re-pick compositions for every scene? Voice / visual / duration are kept; uploaded assets stay attached.",
      )
    ) {
      return;
    }
    const total = piece.storyboard.scenes.length;
    const hasAssets = pieceHasAssets(piece);
    const formatVersion = piece.rendererFormatVersion ?? "v26";
    const updated: Scene[] = piece.storyboard.scenes.map((scene, i) => {
      const editorial = pickCompositionForScene(
        i,
        total,
        { voice: scene.voice },
        hasAssets,
        formatVersion,
      );
      // Preserve uploaded assets — only swap composition + KIND, not refs.
      const next: Scene = {
        ...scene,
        composition: editorial.composition,
      };
      // Primary: keep existing imageRef/videoRef if kind matches.
      if (
        scene.primary &&
        editorial.primary &&
        scene.primary.kind === editorial.primary.kind &&
        (scene.primary.imageRef || scene.primary.videoRef)
      ) {
        next.primary = scene.primary;
      } else {
        next.primary = editorial.primary;
      }
      // Secondary: same.
      if (editorial.secondary) {
        if (
          scene.secondary &&
          scene.secondary.kind === editorial.secondary.kind &&
          (scene.secondary.imageRef || scene.secondary.videoRef)
        ) {
          next.secondary = scene.secondary;
        } else {
          next.secondary = editorial.secondary;
        }
      } else {
        delete next.secondary;
      }
      if (editorial.tertiary) {
        next.tertiary = editorial.tertiary;
      } else {
        delete next.tertiary;
      }
      // v0.27.6a — re-pick replaces the scene's mood / captionPosition
      // when the picker emits them (v27 templates do; v26 path
      // doesn't). Reseed is a "swap composition + KIND" action;
      // the mood is tied to the composition family the picker just
      // chose, so it moves WITH the composition. Existing user
      // overrides on assets stay intact (handled above for primary
      // and secondary refs); mood is a per-scene editorial choice
      // that the user can re-edit afterwards in the per-scene panel.
      if (editorial.mood !== undefined) {
        next.mood = editorial.mood;
      }
      if (editorial.captionPosition !== undefined) {
        next.captionPosition = editorial.captionPosition;
      }
      return next;
    });
    setScenes(updated);
  }

  const ready = piece.storyboard.scenes.length > 0;

  // Asset-coverage gap detection (mirrors v0.14 behaviour but reads
  // VisualSources, not assetSlots).
  const assetGaps = useMemo(() => {
    const gaps: { sceneIndex: number; composition: string; voice: string }[] = [];
    piece.storyboard.scenes.forEach((scene, i) => {
      if (isSceneAssetReady(scene)) return;
      gaps.push({
        sceneIndex: i + 1,
        composition: scene.composition ?? "solo",
        voice: scene.voice ?? "",
      });
    });
    return gaps;
  }, [piece.storyboard.scenes]);

  return (
    <div className="animate-fade-in-up space-y-8">
      <header>
        <div className="label-eyebrow">Step 06</div>
        <h1 className="text-5xl mt-1">Segment into scenes.</h1>
        <p className="font-editorial italic text-ink/70 mt-3 max-w-2xl">
          Each script line becomes one scene. Pick a composition (the
          layout) and what fills each pane. Splits, picture-in-picture,
          and overlays render deterministically — no AI involved.
        </p>
      </header>

      <VisualStyleBreadcrumb pieceId={piece.id} />

      {piece.script.lines.length === 0 ? (
        <div className="border-2 border-alert p-4 font-mono text-sm text-alert">
          ⚠ No script lines yet — go back to step 05 and draft the script first.
        </div>
      ) : null}

      {/* v0.27.6 — Staleness banner. Appears when the user re-drafted
          the script after the storyboard was already seeded (auto or
          via Regenerate). The two actions cover both intents: discard
          downstream work and re-derive ([Regenerate]); or keep the
          current storyboard and dismiss the prompt ([Keep as-is]).
          See store.ts seedScenesFromScript /
          dismissScriptStoryboardStaleness for the action contracts. */}
      {scriptStoryboardStale ? (
        <div className="border-2 border-ink bg-gold-glow shadow-hard-sm p-4">
          <div className="flex items-start gap-3">
            <span className="font-display text-2xl leading-none mt-0.5">⟲</span>
            <div className="flex-1 min-w-0">
              <div className="font-display uppercase tracking-tight text-lg leading-tight">
                Script changed since storyboard was built
              </div>
              <p className="mt-2 font-mono text-[11px] text-ink/80 leading-relaxed">
                {piece.script.lines.length} script line
                {piece.script.lines.length === 1 ? "" : "s"} now,
                {" "}{piece.storyboard.scenes.length} scene
                {piece.storyboard.scenes.length === 1 ? "" : "s"} in
                storyboard. Regenerating discards composition / asset
                choices; Keep as-is preserves the storyboard but the
                exported reel will use the OLD voice / visual /
                duration values until you re-derive.
              </p>
              <div className="mt-3 flex gap-2">
                <Button variant="ink" onClick={regenerateFromScript}>
                  Regenerate from script
                </Button>
                <Button
                  variant="bone"
                  onClick={dismissScriptStoryboardStaleness}
                >
                  Keep as-is
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {assetGaps.length > 0 ? (
        <div className="border-2 border-ink bg-bone shadow-hard-sm p-4">
          <div className="flex items-start gap-3">
            <span className="font-display text-2xl leading-none mt-0.5">📸</span>
            <div className="flex-1 min-w-0">
              <div className="font-display uppercase tracking-tight text-lg leading-tight">
                {assetGaps.length} scene{assetGaps.length === 1 ? "" : "s"}
                {" "}need{assetGaps.length === 1 ? "s" : ""} an upload
              </div>
              <ul className="mt-2 space-y-1 font-mono text-[11px] text-ink/80">
                {assetGaps.slice(0, 4).map((g) => (
                  <li key={g.sceneIndex} className="border-l-2 border-gold pl-3 py-0.5">
                    <span className="text-ink/40">Scene {g.sceneIndex}</span>
                    {" · "}
                    <span className="text-gold-deep">{g.composition}</span>
                    {g.voice ? (
                      <span className="text-ink/50 italic font-sans text-xs ml-2">
                        "{g.voice.slice(0, 50)}{g.voice.length > 50 ? "…" : ""}"
                      </span>
                    ) : null}
                  </li>
                ))}
                {assetGaps.length > 4 ? (
                  <li className="text-ink/50">
                    … and {assetGaps.length - 4} more.
                  </li>
                ) : null}
              </ul>
              <Link
                to={`/piece/${piece.id}/assets`}
                className="inline-block mt-3 font-mono text-xs uppercase tracking-widest border-2 border-ink bg-gold px-3 py-1.5 hover:bg-ink hover:text-bone transition-colors shadow-hard-sm"
              >
                Open Assets step →
              </Link>
            </div>
          </div>
        </div>
      ) : null}

      {ready ? (
        <Card eyebrow="At a glance">
          <div className="flex flex-wrap gap-6 font-mono text-sm">
            <div>
              <span className="opacity-60">Scenes · </span>
              <span className="font-display text-2xl">
                {piece.storyboard.scenes.length}
              </span>
            </div>
            <div>
              <span className="opacity-60">Total · </span>
              <span className="font-display text-2xl">
                {piece.storyboard.scenes.reduce(
                  (a, s) => a + (s.durationSec ?? 0),
                  0,
                )}s
              </span>
            </div>
            <div className="ml-auto flex items-center gap-2">
              {/*
                v0.27.4 — opt-in v26 → v27 refresh button. Visible
                ONLY for v26-format pieces (the action is idempotent
                for v27, but a button that does nothing isn't worth
                showing). The confirm dialog gives the user a chance
                to back out — the action is a non-trivial visual
                change, even if reversible by manual store edit.
              */}
              {(piece.rendererFormatVersion ?? "v26") === "v26" ? (
                <button
                  onClick={() => {
                    const ok = confirm(
                      `Refresh "${piece.research?.topic || "this piece"}" to v0.27 design?\n\n` +
                        `This swaps deprecated cards (bill-card → data-reveal, numbered-list → enumeration) and converts solo caption-card scenes to lower_third compositions.\n\n` +
                        `The change applies a new visual identity (brand gold, redesigned cards, motion arc). Reversible by setting rendererFormatVersion back to "v26" in dev tools.`,
                    );
                    if (!ok) return;
                    refreshPieceToV27();
                  }}
                  title="Migrate this piece to the v0.27 visual design"
                  className="font-mono text-xs uppercase tracking-widest border-2 border-ink bg-gold px-3 py-1 hover:bg-ink hover:text-bone transition-colors shadow-hard-sm"
                >
                  ✦ Refresh to v0.27 design
                </button>
              ) : null}
              <button
                onClick={reseedCompositions}
                title="Re-pick compositions per scene without losing uploads"
                className="font-mono text-xs uppercase tracking-widest border-2 border-ink px-3 py-1 hover:bg-gold-glow transition-colors"
              >
                ↻ re-pick compositions
              </button>
              <button
                onClick={regenerateFromScript}
                title="Discard scenes and rebuild from current script lines (loses composition / asset choices)"
                className="font-mono text-xs uppercase tracking-widest border-2 border-ink px-3 py-1 hover:bg-gold-glow transition-colors"
              >
                ⟲ regenerate from script
              </button>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Scene rows */}
      <div className="space-y-4">
        {piece.storyboard.scenes.map((scene, i) => (
          <SceneCard
            key={scene.id}
            scene={scene}
            index={i}
            onPatchComposition={(patch) =>
              patchSceneComposition(scene.id, patch)
            }
            onPatchPane={(pane, patch) =>
              patchScenePane(scene.id, pane, patch)
            }
            onTweakPatch={(patch) => patchScenePerScene(scene.id, patch)}
            onCaptionOverridePatch={(patch) =>
              patchSceneCaptionOverrides(scene.id, patch)
            }
            resolvedStyle={resolvedStyle}
            pieceCaptionTemplate={pieceCaptionTemplate}
            formatVersion={piece.rendererFormatVersion ?? "v26"}
          />
        ))}
      </div>

      <div className="flex justify-end pt-4 border-t-2 border-ink/10">
        <Button
          variant="gold"
          disabled={!ready}
          onClick={() => navigate(`/piece/${piece.id}/shotlist`)}
        >
          ★ Generate Shot List →
        </Button>
      </div>
    </div>
  );
}

// ── Scene card ─────────────────────────────────────────────────────


// ── Visual style breadcrumb (renamed + simplified in v0.30 Phase 4d) ─
// Was a 2-segment chip ("Visual style · {style.name} · {theme.name}")
// linking back to AssembleStep's identity controls. v0.30 Phase 4d
// renames the eyebrow to "Colors & fonts" and drops the style segment
// — the v0.9 brutalist/cinematic/broadcast/glitch presets no longer
// have a live UI surface anywhere. The chip now reads "Colors & fonts
// · {theme.name}". `resolvePieceStyleId` / `getStylePreset` are not
// imported here anymore; the other `resolvedStyle` resolution in this
// file (line ~374, feeding the SceneCard prop) keeps its imports.

function VisualStyleBreadcrumb({ pieceId }: { pieceId: string }) {
  const piece = usePieceStore((s) => s.piece);
  const profile = useProfileStore((s) => s.profile);
  const themeId = resolvePieceThemeId(piece, profile);
  const theme = getColorTheme(themeId) as { name: string };
  return (
    <Link
      to={`/piece/${pieceId}/assemble`}
      className="block border-2 border-ink/20 hover:border-ink bg-bone px-4 py-2 font-mono text-xs text-ink/70 hover:text-ink transition-colors"
    >
      <span className="label-eyebrow mr-2">Colors &amp; fonts</span>
      <span className="font-display uppercase tracking-tight text-ink">
        {theme.name}
      </span>
      <span className="float-right text-ink/50">change →</span>
    </Link>
  );
}
