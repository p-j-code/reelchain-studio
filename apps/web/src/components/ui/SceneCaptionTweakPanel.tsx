// v0.14 — Per-scene caption-template overrides.
//
// Sits inside each scene card on the storyboard step. Lets the user
// nudge ONE scene's caption — typically a quote that needs to be
// centered, or a punchline that needs the font bumped — without
// changing the piece-level CaptionTemplate.
//
// Pattern matches the existing SceneTweakPanel (collapsed disclosure,
// "N overrides" badge in gold).
//
// v0.14 — Phase-1 four-field set (fontSizePx, maxWidthPct,
// verticalAnchor, verticalOffsetPct) is always visible inside the
// "Tweak this caption" disclosure.
//
// v0.30 (Phase 3) — adds a SECOND nested disclosure "More overrides"
// (collapsed by default) that exposes the v0.30 schema additions as
// per-scene tweaks: fontStyle, tiltDeg, layoutMode, emphasisScale,
// emphasisDisplay, emphasisColor, dropShadow, activeWord. The
// compact 4-control default layout is unchanged for users who don't
// need scene-level type/emphasis/shadow tweaks.
//
// All controls reuse Phase 2's helpers from captionStudioControls.tsx —
// no per-scene fork. The patch contract differs from CaptionStudioPanel:
// SceneCaptionOverrides patches accept `undefined` to clear an override
// (returning the field to piece-template fallback). The "Default"
// option in each Segmented and the Reset link on each ColorPicker
// produce that undefined.

import type {
  Scene,
  CaptionTemplate,
  CaptionVerticalAnchor,
  SceneCaptionOverrides,
} from "@reelchain/shared";
import { CAPTION_VERTICAL_ANCHORS } from "@reelchain/shared";
import {
  Slider,
  ColorPicker,
  Segmented,
  Toggle,
} from "./captionStudioControls.tsx";
// v0.31.0e — DebouncedSlider replaces the raw `<input type="range">`
// inside the inline NumberSlider helper at the bottom of this module.
// Pre-0e: dragging a slider fired onChange continuously, mutating the
// store on every drag pixel and re-rendering AssembleStep top-to-
// bottom. Post-0e: the drag stays local, store commits on pointer-up
// / arrow-key-up / blur / 250ms-idle. See DebouncedSlider.tsx.
import { DebouncedSlider } from "./DebouncedSlider.tsx";
// v0.31.0e — memo wraps SceneCaptionTweakPanel so that AssembleStep
// re-renders (export progress, navigator tick, etc.) don't cascade
// into the caption panel's render. Props are reference-stable from
// the parent (scene reference + memoised callback).
import { memo } from "react";

interface Props {
  scene: Scene;
  /** Resolved piece-level template — used for slider defaults / hints. */
  pieceTemplate: CaptionTemplate;
  onPatch: (patch: Partial<SceneCaptionOverrides> | null) => void;
}

export const SceneCaptionTweakPanel = memo(function SceneCaptionTweakPanel({
  scene,
  pieceTemplate,
  onPatch,
}: Props) {
  const overrides = scene.captionOverrides || {};
  const overrideCount = countOverrides(overrides);
  const hasOverrides = overrideCount > 0;

  // Effective values shown in the controls — falls back to the piece
  // template when an override is unset.
  const fontSizePx = overrides.fontSizePx ?? pieceTemplate.fontSizePx;
  const maxWidthPct = overrides.maxWidthPct ?? pieceTemplate.maxWidthPct;
  const verticalOffsetPct =
    overrides.verticalOffsetPct ?? pieceTemplate.verticalOffsetPct;
  const verticalAnchor = overrides.verticalAnchor ?? pieceTemplate.verticalAnchor;

  return (
    <details className="mt-2 group">
      <summary className="cursor-pointer text-xs font-mono uppercase tracking-wide text-ink/60 hover:text-ink select-none flex items-center gap-2">
        <span className="inline-block group-open:rotate-90 transition-transform">
          ▸
        </span>
        Tweak this caption
        {hasOverrides ? (
          <span className="text-gold-deep">
            · {overrideCount} override{overrideCount === 1 ? "" : "s"}
          </span>
        ) : null}
      </summary>
      <div className="mt-3 p-3 border-2 border-ink/10 bg-bone/40 space-y-3">
        {/* ── Compact 4-control default layout (preserved from v0.14) ── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <NumberSlider
            label="Font size"
            value={fontSizePx}
            min={14}
            max={48}
            step={1}
            unit="px"
            baseHint={`Default: ${pieceTemplate.fontSizePx}px`}
            isOverridden={overrides.fontSizePx !== undefined}
            onChange={(n) =>
              onPatch({
                fontSizePx: n === pieceTemplate.fontSizePx ? undefined : n,
              })
            }
          />
          <NumberSlider
            label="Caption width"
            value={maxWidthPct}
            min={40}
            max={95}
            step={1}
            unit="%"
            baseHint={`Default: ${pieceTemplate.maxWidthPct}%`}
            isOverridden={overrides.maxWidthPct !== undefined}
            onChange={(n) =>
              onPatch({
                maxWidthPct: n === pieceTemplate.maxWidthPct ? undefined : n,
              })
            }
          />
          <label className="block">
            <div className="label-eyebrow mb-1.5 text-[10px]">Anchor</div>
            <select
              className="w-full border-2 border-ink bg-bone px-2 py-1.5 font-mono text-xs"
              value={overrides.verticalAnchor ?? ""}
              onChange={(e) => {
                const v = e.target.value;
                onPatch({
                  verticalAnchor: v ? (v as CaptionVerticalAnchor) : undefined,
                });
              }}
            >
              <option value="">Default ({verticalAnchor})</option>
              {CAPTION_VERTICAL_ANCHORS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <NumberSlider
            label="Vertical offset"
            value={verticalOffsetPct}
            min={-10}
            max={10}
            step={1}
            unit="%"
            baseHint={`Default: ${pieceTemplate.verticalOffsetPct}%`}
            isOverridden={overrides.verticalOffsetPct !== undefined}
            onChange={(n) =>
              onPatch({
                verticalOffsetPct:
                  n === pieceTemplate.verticalOffsetPct ? undefined : n,
              })
            }
          />
        </div>

        {/* ── v0.30 (Phase 3) — More overrides disclosure ── */}
        <MoreOverridesPanel
          overrides={overrides}
          pieceTemplate={pieceTemplate}
          onPatch={onPatch}
        />

        {hasOverrides ? (
          <button
            type="button"
            className="text-xs underline text-ink/60 hover:text-ink font-mono"
            onClick={() => onPatch(null)}
          >
            ↺ Reset scene caption
          </button>
        ) : null}
      </div>
    </details>
  );
});

// ── More overrides disclosure (v0.30 Phase 3) ───────────────────────
//
// Eight v0.30 fields as per-scene overrides. Each control has a
// "Default" sentinel that clears the override (patches the field to
// `undefined`), at which point the resolved value falls through to
// the piece template.
//
// Layout note (acknowledged in changelog): with all controls
// expanded the panel grows by roughly the same height as the v0.14
// default 4 controls — closed by default so the user has to opt in.
// Kept as a SINGLE disclosure rather than splitting into "type" +
// "emphasis/karaoke" because the gradient from 0 to 8 controls on
// click is a single interaction; splitting would force two clicks
// for users who only need fontStyle + emphasis tweaks together.
//
// Defaults sentinels for dropShadow / activeWord:
//   - dropShadow OFF: override is undefined → piece template's
//     dropShadow (if any) shows through. ON: stamp piece-template
//     value (if any) or a sensible default to make the toggle do
//     something visible.
//   - activeWord OFF: override clears (sub-fields all undefined).
//     ON: stamp piece-template value or DEFAULT_ACTIVE_WORD.

const DEFAULT_DROP_SHADOW: NonNullable<SceneCaptionOverrides["dropShadow"]> = {
  color: "#FF1F1F",
  offsetX: 5,
  offsetY: 5,
  blur: 0,
};

const DEFAULT_ACTIVE_WORD: NonNullable<SceneCaptionOverrides["activeWord"]> = {
  highlight: true,
  scale: 1.15,
  popDurationMs: 120,
  boxColor: null,
  textColor: "#0a0a0a",
};

type FontStyleOverride = "default" | "normal" | "italic";
type LayoutOverride = "default" | "centered" | "left-align" | "staggered";
type EmphasisDisplayOverride = "default" | "inline" | "block";

function MoreOverridesPanel({
  overrides,
  pieceTemplate,
  onPatch,
}: {
  overrides: SceneCaptionOverrides;
  pieceTemplate: CaptionTemplate;
  onPatch: (patch: Partial<SceneCaptionOverrides>) => void;
}) {
  // ── Type/position derivations ──────────────────────────────────
  const fontStyleValue: FontStyleOverride =
    overrides.fontStyle ?? "default";
  const layoutValue: LayoutOverride = overrides.layoutMode ?? "default";
  const emphasisDisplayValue: EmphasisDisplayOverride =
    overrides.emphasisDisplay ?? "default";

  // Effective tiltDeg / emphasisScale for the sliders' values — the
  // piece template's value is the "default" the slider reads at when
  // no override is set. Adding a "Clear override" link beside the
  // slider lets the user reset back to that.
  const tiltDeg = overrides.tiltDeg ?? pieceTemplate.tiltDeg ?? 0;
  const emphasisScale =
    overrides.emphasisScale ?? pieceTemplate.emphasisScale ?? 1;

  // ── dropShadow toggle state ────────────────────────────────────
  //
  // The toggle reflects "is there a scene-level dropShadow override
  // currently set?" — NOT "would the resolved scene template have a
  // dropShadow?" (which could be inherited from the piece template
  // unconditionally). When OFF, the override is undefined and the
  // piece template's dropShadow (if any) flows through. When ON,
  // the override is set to a fully-formed object (stamping the
  // piece template's value if any, otherwise DEFAULT_DROP_SHADOW).
  const dropShadowOverride = overrides.dropShadow;
  const dropShadowOn = !!dropShadowOverride;
  const onToggleDropShadow = (checked: boolean) => {
    if (!checked) {
      onPatch({ dropShadow: undefined });
      return;
    }
    onPatch({
      dropShadow:
        pieceTemplate.dropShadow ?? DEFAULT_DROP_SHADOW,
    });
  };
  const patchDropField = <
    K extends keyof NonNullable<SceneCaptionOverrides["dropShadow"]>,
  >(
    key: K,
    value: NonNullable<SceneCaptionOverrides["dropShadow"]>[K],
  ) => {
    const current = dropShadowOverride ?? pieceTemplate.dropShadow ?? DEFAULT_DROP_SHADOW;
    onPatch({ dropShadow: { ...current, [key]: value } });
  };

  // ── activeWord toggle state (mirror of dropShadow) ─────────────
  const activeWordOverride = overrides.activeWord;
  const activeWordOn = !!activeWordOverride;
  const onToggleActiveWord = (checked: boolean) => {
    if (!checked) {
      onPatch({ activeWord: undefined });
      return;
    }
    onPatch({
      activeWord:
        pieceTemplate.activeWord ?? DEFAULT_ACTIVE_WORD,
    });
  };
  const patchActiveField = <
    K extends keyof NonNullable<SceneCaptionOverrides["activeWord"]>,
  >(
    key: K,
    value: NonNullable<SceneCaptionOverrides["activeWord"]>[K],
  ) => {
    const current =
      activeWordOverride ?? pieceTemplate.activeWord ?? DEFAULT_ACTIVE_WORD;
    onPatch({ activeWord: { ...current, [key]: value } });
  };

  return (
    <details className="border-2 border-ink/10 bg-bone/40 group/more">
      <summary className="cursor-pointer text-[11px] font-mono uppercase tracking-wide text-ink/60 hover:text-ink select-none flex items-center gap-2 px-3 py-2">
        <span className="inline-block group-open/more:rotate-90 transition-transform">
          ▸
        </span>
        More overrides (font, emphasis, shadow, karaoke)
      </summary>
      <div className="p-3 pt-1 space-y-3">
        {/* Type / position */}
        <Segmented<FontStyleOverride>
          label="Font style"
          value={fontStyleValue}
          options={[
            { value: "default", label: "Default" },
            { value: "normal", label: "Normal" },
            { value: "italic", label: "Italic" },
          ]}
          onChange={(v) =>
            onPatch({ fontStyle: v === "default" ? undefined : v })
          }
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Slider
              label="Tilt"
              value={tiltDeg}
              min={-5}
              max={5}
              step={1}
              unit="°"
              onChange={(n) =>
                onPatch({
                  tiltDeg:
                    n === (pieceTemplate.tiltDeg ?? 0) ? undefined : n,
                })
              }
            />
            {overrides.tiltDeg !== undefined ? (
              <button
                type="button"
                className="mt-1 text-[10px] underline text-ink/60 hover:text-ink font-mono"
                onClick={() => onPatch({ tiltDeg: undefined })}
              >
                Clear override
              </button>
            ) : null}
          </div>
          <Segmented<LayoutOverride>
            label="Layout mode"
            value={layoutValue}
            options={[
              { value: "default", label: "Default" },
              { value: "centered", label: "Centered" },
              { value: "left-align", label: "Left" },
              { value: "staggered", label: "Staggered" },
            ]}
            onChange={(v) =>
              onPatch({ layoutMode: v === "default" ? undefined : v })
            }
          />
        </div>

        {/* Emphasis */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Slider
              label="Emphasis scale"
              value={emphasisScale}
              min={1.0}
              max={2.5}
              step={0.1}
              unit="×"
              onChange={(n) =>
                onPatch({
                  emphasisScale:
                    n === (pieceTemplate.emphasisScale ?? 1) ? undefined : n,
                })
              }
            />
            {overrides.emphasisScale !== undefined ? (
              <button
                type="button"
                className="mt-1 text-[10px] underline text-ink/60 hover:text-ink font-mono"
                onClick={() => onPatch({ emphasisScale: undefined })}
              >
                Clear override
              </button>
            ) : null}
          </div>
          <Segmented<EmphasisDisplayOverride>
            label="Emphasis display"
            value={emphasisDisplayValue}
            options={[
              { value: "default", label: "Default" },
              { value: "inline", label: "Inline" },
              { value: "block", label: "Own line" },
            ]}
            onChange={(v) =>
              onPatch({ emphasisDisplay: v === "default" ? undefined : v })
            }
          />
        </div>
        <ColorPicker
          label="Emphasis color"
          value={overrides.emphasisColor}
          defaultLabel="piece template"
          onChange={(next) => onPatch({ emphasisColor: next })}
        />
        {/* v0.30 Phase 4a — per-scene body text colour override.
          * defaultLabel "piece template" matches the rest of the
          * "More overrides" panel: unset falls back to whatever
          * the piece-level CaptionTemplate's textColor (or theme)
          * resolves to. Setting it bumps the scene's
          * `captionOverrides.textColor` and the resolver's shallow
          * merge in resolveSceneCaption picks it up. */}
        <ColorPicker
          label="Text color"
          value={overrides.textColor}
          defaultLabel="piece template"
          onChange={(next) => onPatch({ textColor: next })}
        />

        {/* Drop shadow */}
        <div className="border-t-2 border-ink/10 pt-3">
          <Toggle
            label="Drop shadow override"
            hint="ON: override piece template's shadow for this scene only. OFF: inherit."
            checked={dropShadowOn}
            onChange={onToggleDropShadow}
          />
          {dropShadowOn && dropShadowOverride ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
              <ColorPicker
                label="Color"
                value={dropShadowOverride.color}
                onChange={(next) =>
                  patchDropField("color", next ?? DEFAULT_DROP_SHADOW.color)
                }
              />
              <Slider
                label="Offset X"
                value={dropShadowOverride.offsetX}
                min={-12}
                max={12}
                step={1}
                unit="px"
                onChange={(v) => patchDropField("offsetX", v)}
              />
              <Slider
                label="Offset Y"
                value={dropShadowOverride.offsetY}
                min={-12}
                max={12}
                step={1}
                unit="px"
                onChange={(v) => patchDropField("offsetY", v)}
              />
              <Slider
                label="Blur"
                value={dropShadowOverride.blur ?? 0}
                min={0}
                max={12}
                step={1}
                unit="px"
                onChange={(v) => patchDropField("blur", v)}
              />
            </div>
          ) : null}
        </div>

        {/* Active word */}
        <div className="border-t-2 border-ink/10 pt-3">
          <Toggle
            label="Active word override"
            hint="ON: override piece template's karaoke highlight for this scene only. OFF: inherit."
            checked={activeWordOn}
            onChange={onToggleActiveWord}
          />
          {activeWordOn && activeWordOverride ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
              <ColorPicker
                label="Box color"
                value={activeWordOverride.boxColor ?? undefined}
                defaultLabel="theme accent"
                onChange={(next) => patchActiveField("boxColor", next ?? null)}
              />
              <ColorPicker
                label="Text color"
                value={activeWordOverride.textColor}
                onChange={(next) =>
                  patchActiveField(
                    "textColor",
                    next ?? DEFAULT_ACTIVE_WORD.textColor,
                  )
                }
              />
              <Slider
                label="Pop scale"
                value={activeWordOverride.scale ?? 1}
                min={1.0}
                max={1.3}
                step={0.05}
                unit="×"
                onChange={(v) => patchActiveField("scale", v)}
              />
              <Slider
                label="Pop duration"
                value={activeWordOverride.popDurationMs ?? 120}
                min={50}
                max={400}
                step={25}
                unit="ms"
                onChange={(v) => patchActiveField("popDurationMs", v)}
              />
            </div>
          ) : null}
        </div>
      </div>
    </details>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────

function countOverrides(o: SceneCaptionOverrides): number {
  let n = 0;
  if (o.fontSizePx !== undefined) n++;
  if (o.maxWidthPct !== undefined) n++;
  if (o.verticalAnchor !== undefined) n++;
  if (o.verticalOffsetPct !== undefined) n++;
  if (o.paddingX !== undefined) n++;
  if (o.paddingY !== undefined) n++;
  // v0.30 (Phase 3) — count the new override surfaces too so the
  // "N overrides" badge stays accurate when users set scene-level
  // tilt / emphasis / dropShadow / activeWord.
  if (o.fontStyle !== undefined) n++;
  if (o.tiltDeg !== undefined) n++;
  if (o.horizontalAlign !== undefined) n++;
  if (o.layoutMode !== undefined) n++;
  if (o.emphasisScale !== undefined) n++;
  if (o.emphasisDisplay !== undefined) n++;
  if (o.emphasisColor !== undefined) n++;
  // v0.30 Phase 4a — base text colour counts as an override too,
  // so the "N overrides" badge stays accurate for scene-level
  // text-colour tweaks.
  if (o.textColor !== undefined) n++;
  if (o.dropShadow !== undefined) n++;
  if (o.activeWord !== undefined) n++;
  return n;
}

// ── Local NumberSlider (preserved from v0.14) ───────────────────────
//
// Different from the captionStudioControls.tsx Slider — this variant
// shows a "Default: {value}" hint and an "isOverridden" gold dot on
// the label, which is per-scene specific (the studio panel doesn't
// have that "is this overriding a base" semantic). Kept inline here
// rather than promoted to the shared module.

function NumberSlider({
  label,
  value,
  min,
  max,
  step,
  unit,
  baseHint,
  isOverridden,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  baseHint: string;
  isOverridden: boolean;
  onChange: (n: number) => void;
}) {
  return (
    <label className="block">
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="label-eyebrow text-[10px]">
          {label}
          {isOverridden ? (
            <span className="ml-1 text-gold-deep normal-case">·</span>
          ) : null}
        </span>
        <span className="font-mono text-[11px] text-ink/80">
          {value}
          {unit}
        </span>
      </div>
      <DebouncedSlider
        min={min}
        max={max}
        step={step}
        value={value}
        onCommit={onChange}
        className="w-full accent-gold-deep"
      />
      <div className="mt-1 text-[10px] text-ink/55 font-editorial italic leading-tight">
        {baseHint}
      </div>
    </label>
  );
}
