// v0.14 — CaptionStudioPanel
//
// User-facing controls for the piece-level CaptionTemplate. Lives in
// AssembleStep above the preview.
//
// v0.30 (Phase 2) — full rebuild into 8 sectioned controls behind
// native <details> disclosures (see CHANGELOG-v0.30.0-phase2.md).
//
// v0.30 (Phase 3) — two changes:
//   1. The Phase 2 helpers (Section, Slider, Dropdown, Toggle,
//      ColorPicker, Segmented, LetterSpacingSlider) moved to a
//      sibling captionStudioControls.tsx so SceneCaptionTweakPanel
//      can reuse them without forking. This file just imports.
//   2. A new prop `recommendedCaptionTemplateId` drives a soft
//      "AI suggests" row above the preset picker — shown only when
//      the recommendation differs from the current selection.
//
// Mutations go through two store actions:
//   - setPieceCaptionTemplateId(id)        applies a preset
//   - patchPieceCaptionTemplateOverrides(patch)   merges custom values
//
// Changes are LIVE — no "Apply changes" button. The CaptionOverlay
// reads the resolved template synchronously, so a slider drag updates
// the overlay within one frame.

import type {
  CaptionTemplate,
  CaptionBackgroundMode,
  CaptionVerticalAnchor,
  CaptionWordReveal,
  CaptionEmphasisStyle,
} from "@reelchain/shared";
// v0.31.0f-a — `memo` wrap on the top-level export. See the comment
// above the wrap below for the full rationale.
import { memo } from "react";
import {
  CAPTION_TEMPLATES,
  CAPTION_TEMPLATE_GROUPS,
  CAPTION_BACKGROUND_MODES,
  CAPTION_TEXT_TRANSFORMS,
  CAPTION_WORD_REVEALS,
  CAPTION_EMPHASIS_STYLES,
  CAPTION_VERTICAL_ANCHORS,
  FONT_OPTIONS,
} from "@reelchain/shared";
import {
  Section,
  Slider,
  Dropdown,
  Toggle,
  ColorPicker,
  Segmented,
  LetterSpacingSlider,
} from "./captionStudioControls.tsx";

// ── Top-level component ─────────────────────────────────────────────

interface CaptionStudioPanelProps {
  /** The currently-selected preset id (without overrides). */
  presetId: string;
  /** Resolved template (preset + piece overrides) — drives slider/dropdown defaults. */
  resolvedTemplate: CaptionTemplate;
  /** True when piece has any captionTemplateOverrides applied. */
  hasOverrides: boolean;
  /**
   * v0.30 (Phase 3) — AI-suggested preset id, persisted on the piece.
   * Undefined when the planner hasn't run yet (legacy or fresh piece);
   * the soft "AI suggests" row is hidden in that case. When set AND
   * different from `presetId`, the row offers a one-click apply.
   */
  recommendedCaptionTemplateId?: string;
  /** Apply a preset by id. Clears existing overrides. */
  onSelectPreset: (id: string) => void;
  /** Merge a partial template into captionTemplateOverrides. */
  onPatchOverrides: (patch: Partial<CaptionTemplate>) => void;
  /** Clear overrides back to the bare preset. */
  onResetToPreset: () => void;
}

// v0.31.0f-a — `memo` wrap so the Captions tab's entire control body
// doesn't re-render on every unrelated AssembleStep tick. The panel
// has ~7 nested helper sections (PresetPicker, TypeSection,
// ColorSection, …) and was the largest remaining unmemoised child
// of EditPaneTabs after v0.31.0e. Props are reference-stable from
// the parent: `presetId` is a primitive, `resolvedTemplate` is
// memo'd in AssembleStep, callbacks are useCallback-wrapped.
// Shallow-prop equality therefore holds whenever none of those
// references actually change.
export const CaptionStudioPanel = memo(function CaptionStudioPanel({
  presetId,
  resolvedTemplate,
  hasOverrides,
  recommendedCaptionTemplateId,
  onSelectPreset,
  onPatchOverrides,
  onResetToPreset,
}: CaptionStudioPanelProps) {
  return (
    <div className="space-y-3">
      {/* ── Section A — Preset (always expanded) ─────────────────── */}
      <PresetPicker
        presetId={presetId}
        hasOverrides={hasOverrides}
        recommendedCaptionTemplateId={recommendedCaptionTemplateId}
        onSelectPreset={onSelectPreset}
        onResetToPreset={onResetToPreset}
      />

      {/* ── Section B — Type ──────────────────────────────────────── */}
      <Section title="Type" defaultOpen>
        <TypeSection
          resolvedTemplate={resolvedTemplate}
          onPatchOverrides={onPatchOverrides}
        />
      </Section>

      {/* ── Section C — Color ─────────────────────────────────────── */}
      <Section title="Color">
        <ColorSection
          resolvedTemplate={resolvedTemplate}
          onPatchOverrides={onPatchOverrides}
        />
      </Section>

      {/* ── Section D — Stroke & shadow ───────────────────────────── */}
      <Section title="Stroke & shadow">
        <StrokeShadowSection
          resolvedTemplate={resolvedTemplate}
          onPatchOverrides={onPatchOverrides}
        />
      </Section>

      {/* ── Section E — Position ──────────────────────────────────── */}
      <Section title="Position">
        <PositionSection
          resolvedTemplate={resolvedTemplate}
          onPatchOverrides={onPatchOverrides}
        />
      </Section>

      {/* ── Section F — Word reveal ───────────────────────────────── */}
      <Section title="Word reveal">
        <WordRevealSection
          resolvedTemplate={resolvedTemplate}
          onPatchOverrides={onPatchOverrides}
        />
      </Section>

      {/* ── Section G — Emphasis ──────────────────────────────────── */}
      <Section title="Emphasis">
        <EmphasisSection
          resolvedTemplate={resolvedTemplate}
          onPatchOverrides={onPatchOverrides}
        />
      </Section>

      {/* ── Section H — Active word / karaoke ─────────────────────── */}
      <Section title="Active word / karaoke">
        <ActiveWordSection
          resolvedTemplate={resolvedTemplate}
          onPatchOverrides={onPatchOverrides}
        />
      </Section>
    </div>
  );
});

// ── Section A — Preset picker (grouped) ─────────────────────────────
//
// v0.30 (Phase 3) — a soft "AI suggests" row appears above the picker
// when the recommendation is set AND differs from the current
// selection. Click "Use this →" to apply. The row is hidden when
// either (a) no recommendation exists yet, or (b) the user is
// already on the recommended preset.

function PresetPicker({
  presetId,
  hasOverrides,
  recommendedCaptionTemplateId,
  onSelectPreset,
  onResetToPreset,
}: {
  presetId: string;
  hasOverrides: boolean;
  recommendedCaptionTemplateId?: string;
  onSelectPreset: (id: string) => void;
  onResetToPreset: () => void;
}) {
  // Soft surface: show only when a recommendation exists, it
  // resolves to a known preset, AND it's not already applied.
  const recommendedPreset =
    recommendedCaptionTemplateId &&
    recommendedCaptionTemplateId !== presetId
      ? (CAPTION_TEMPLATES as Readonly<Record<string, CaptionTemplate>>)[
          recommendedCaptionTemplateId
        ]
      : null;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <div className="label-eyebrow text-[11px]">Preset</div>
        {hasOverrides ? (
          <button
            type="button"
            onClick={onResetToPreset}
            className="text-xs underline text-ink/60 hover:text-ink font-mono"
          >
            ↺ Reset to preset
          </button>
        ) : null}
      </div>

      {recommendedPreset ? (
        <div className="flex items-center gap-2 mb-3 px-3 py-2 border-2 border-gold/40 bg-gold/5">
          <span className="label-eyebrow text-[10px] text-ink/60">
            AI suggests
          </span>
          <span className="font-mono text-xs text-ink/80">
            {recommendedPreset.label}
          </span>
          <button
            type="button"
            onClick={() => onSelectPreset(recommendedPreset.id)}
            className="ml-auto px-2 py-1 border-2 border-ink bg-bone text-ink font-mono text-[10px] uppercase tracking-wide hover:bg-ink hover:text-bone transition-colors"
          >
            Use this →
          </button>
        </div>
      ) : null}

      {CAPTION_TEMPLATE_GROUPS.map((group, idx) => (
        <div key={group.id}>
          <div
            className={
              "label-eyebrow text-[10px] mb-2 " + (idx === 0 ? "" : "mt-3")
            }
          >
            {group.label}
          </div>
          <div className="flex flex-wrap gap-2">
            {group.memberIds.map((id) => {
              // CAPTION_TEMPLATES's inferred type from the source
              // .js is a Readonly<{...literal keys...}>, not a
              // string-indexed Record — TypeScript refuses to
              // index it by an arbitrary string. The cast here
              // is safe because the orphan guard below catches
              // any id that doesn't resolve to a template.
              const preset = (
                CAPTION_TEMPLATES as Readonly<Record<string, CaptionTemplate>>
              )[id];
              if (!preset) {
                return (
                  <span
                    key={id}
                    className="px-3 py-2 border-2 border-red-500 font-mono text-xs text-red-500"
                  >
                    ?? {id}
                  </span>
                );
              }
              const active = preset.id === presetId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectPreset(preset.id)}
                  className={
                    "px-3 py-2 border-2 font-mono text-xs uppercase tracking-wide transition-colors " +
                    (active
                      ? "bg-ink text-bone border-ink"
                      : "bg-bone text-ink border-ink/30 hover:border-ink")
                  }
                  style={
                    active
                      ? { boxShadow: "3px 3px 0 var(--gold, #D4AF37)" }
                      : undefined
                  }
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Section B — Type ─────────────────────────────────────────────────

function TypeSection({
  resolvedTemplate,
  onPatchOverrides,
}: {
  resolvedTemplate: CaptionTemplate;
  onPatchOverrides: (patch: Partial<CaptionTemplate>) => void;
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <Dropdown
        label="Font family"
        value={resolvedTemplate.fontFamily}
        options={FONT_OPTIONS.map((f) => ({ value: f.id, label: f.name }))}
        onChange={(v) => onPatchOverrides({ fontFamily: v })}
      />
      <Dropdown
        label="Font weight"
        value={String(resolvedTemplate.fontWeight)}
        options={[400, 500, 600, 700, 800, 900].map((w) => ({
          value: String(w),
          label: String(w),
        }))}
        onChange={(v) => onPatchOverrides({ fontWeight: Number(v) })}
      />
      <Segmented<"normal" | "italic">
        label="Font style"
        value={resolvedTemplate.fontStyle ?? "normal"}
        options={[
          { value: "normal", label: "Normal" },
          { value: "italic", label: "Italic" },
        ]}
        onChange={(v) => onPatchOverrides({ fontStyle: v })}
      />
      <Slider
        label="Font size"
        value={resolvedTemplate.fontSizePx}
        min={14}
        max={150}
        step={1}
        unit="px"
        onChange={(v) => onPatchOverrides({ fontSizePx: v })}
      />
      <LetterSpacingSlider
        value={resolvedTemplate.letterSpacing}
        onChange={(next) => onPatchOverrides({ letterSpacing: next })}
      />
      <Slider
        label="Line height"
        value={resolvedTemplate.lineHeight}
        min={0.8}
        max={2.0}
        step={0.05}
        unit=""
        onChange={(v) => onPatchOverrides({ lineHeight: v })}
      />
      <Dropdown
        label="Text case"
        value={resolvedTemplate.textTransform}
        options={CAPTION_TEXT_TRANSFORMS.map((m) => ({
          value: m.id,
          label: m.label,
        }))}
        onChange={(v) =>
          onPatchOverrides({ textTransform: v as "none" | "uppercase" })
        }
      />
    </div>
  );
}

// ── Section C — Color ────────────────────────────────────────────────

function ColorSection({
  resolvedTemplate,
  onPatchOverrides,
}: {
  resolvedTemplate: CaptionTemplate;
  onPatchOverrides: (patch: Partial<CaptionTemplate>) => void;
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <Dropdown
        label="Background"
        value={resolvedTemplate.backgroundMode}
        options={CAPTION_BACKGROUND_MODES.map((m) => ({
          value: m.id,
          label: m.label,
          hint: m.hint,
        }))}
        onChange={(v) =>
          onPatchOverrides({ backgroundMode: v as CaptionBackgroundMode })
        }
      />
      {/* v0.30 Phase 4a — Body text colour. Empty = theme text
        * (ink-blur still gets its #ffffff legibility default when
        * unset). Pairs visually with "Emphasis color" on the right;
        * the two colour pickers sit next to the Background dropdown
        * so the entire Color section reads as a unit. */}
      <ColorPicker
        label="Text color"
        value={resolvedTemplate.textColor}
        defaultLabel="theme text"
        onChange={(next) => onPatchOverrides({ textColor: next })}
        hint="Body text fill colour. Empty = theme text (ink-blur cards default to white for legibility)."
      />
      <ColorPicker
        label="Emphasis color"
        value={resolvedTemplate.emphasisColor}
        defaultLabel="theme accent"
        onChange={(next) => onPatchOverrides({ emphasisColor: next })}
        hint="Used by underline / highlight / color-swap emphasis. Empty = theme accent."
      />
    </div>
  );
}

// ── Section D — Stroke & shadow ──────────────────────────────────────

const DEFAULT_DROP_SHADOW: NonNullable<CaptionTemplate["dropShadow"]> = {
  color: "#FF1F1F",
  offsetX: 5,
  offsetY: 5,
  blur: 0,
};

type ShadowMode = "none" | "outlined" | "drop";

function StrokeShadowSection({
  resolvedTemplate,
  onPatchOverrides,
}: {
  resolvedTemplate: CaptionTemplate;
  onPatchOverrides: (patch: Partial<CaptionTemplate>) => void;
}) {
  const shadowMode: ShadowMode = resolvedTemplate.dropShadow
    ? "drop"
    : resolvedTemplate.backgroundMode === "outlined"
      ? "outlined"
      : "none";

  const setMode = (next: ShadowMode) => {
    const wasOutlined = resolvedTemplate.backgroundMode === "outlined";
    if (next === "none") {
      onPatchOverrides({
        dropShadow: undefined,
        backgroundMode: wasOutlined
          ? "transparent"
          : resolvedTemplate.backgroundMode,
      });
      return;
    }
    if (next === "outlined") {
      onPatchOverrides({
        backgroundMode: "outlined",
        dropShadow: undefined,
      });
      return;
    }
    // drop
    onPatchOverrides({
      dropShadow: resolvedTemplate.dropShadow ?? DEFAULT_DROP_SHADOW,
      backgroundMode: wasOutlined
        ? "transparent"
        : resolvedTemplate.backgroundMode,
    });
  };

  const patchDropField = <
    K extends keyof NonNullable<CaptionTemplate["dropShadow"]>,
  >(
    key: K,
    value: NonNullable<CaptionTemplate["dropShadow"]>[K],
  ) => {
    const current = resolvedTemplate.dropShadow ?? DEFAULT_DROP_SHADOW;
    onPatchOverrides({ dropShadow: { ...current, [key]: value } });
  };

  const dropShadow = resolvedTemplate.dropShadow ?? DEFAULT_DROP_SHADOW;

  return (
    <div className="space-y-3">
      <div className="text-[11px] text-ink/55 font-editorial italic leading-snug">
        Outlined background and drop shadow both write to the same shadow
        channel — pick one.
      </div>
      <Segmented<ShadowMode>
        label="Mode"
        value={shadowMode}
        options={[
          { value: "none", label: "None" },
          { value: "outlined", label: "Outlined" },
          { value: "drop", label: "Drop shadow" },
        ]}
        onChange={setMode}
      />
      {shadowMode === "drop" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          <ColorPicker
            label="Color"
            value={dropShadow.color}
            onChange={(next) =>
              patchDropField("color", next ?? DEFAULT_DROP_SHADOW.color)
            }
          />
          <Slider
            label="Offset X"
            value={dropShadow.offsetX}
            min={-12}
            max={12}
            step={1}
            unit="px"
            onChange={(v) => patchDropField("offsetX", v)}
          />
          <Slider
            label="Offset Y"
            value={dropShadow.offsetY}
            min={-12}
            max={12}
            step={1}
            unit="px"
            onChange={(v) => patchDropField("offsetY", v)}
          />
          <Slider
            label="Blur"
            value={dropShadow.blur ?? 0}
            min={0}
            max={12}
            step={1}
            unit="px"
            onChange={(v) => patchDropField("blur", v)}
          />
        </div>
      ) : null}
    </div>
  );
}

// ── Section E — Position ─────────────────────────────────────────────

function PositionSection({
  resolvedTemplate,
  onPatchOverrides,
}: {
  resolvedTemplate: CaptionTemplate;
  onPatchOverrides: (patch: Partial<CaptionTemplate>) => void;
}) {
  return (
    <div className="space-y-3">
      <Segmented<CaptionVerticalAnchor>
        label="Vertical anchor"
        value={resolvedTemplate.verticalAnchor}
        options={CAPTION_VERTICAL_ANCHORS.map((a) => ({
          value: a.id as CaptionVerticalAnchor,
          label: a.label,
          hint: a.hint,
        }))}
        onChange={(v) => onPatchOverrides({ verticalAnchor: v })}
      />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Slider
          label="Vertical offset"
          value={resolvedTemplate.verticalOffsetPct}
          min={-10}
          max={10}
          step={1}
          unit="%"
          hint="Fine-tune above/below the anchor"
          onChange={(v) => onPatchOverrides({ verticalOffsetPct: v })}
        />
        <Segmented<"left" | "center" | "right">
          label="Horizontal align"
          value={resolvedTemplate.horizontalAlign ?? "center"}
          options={[
            { value: "left", label: "Left" },
            { value: "center", label: "Center" },
            { value: "right", label: "Right" },
          ]}
          onChange={(v) => onPatchOverrides({ horizontalAlign: v })}
        />
        <Slider
          label="Max width"
          value={resolvedTemplate.maxWidthPct}
          min={40}
          max={100}
          step={1}
          unit="%"
          hint="100% = edge-to-edge; lower = more side margin"
          onChange={(v) => onPatchOverrides({ maxWidthPct: v })}
        />
        <Slider
          label="Padding X"
          value={resolvedTemplate.paddingX}
          min={0}
          max={40}
          step={1}
          unit="px"
          onChange={(v) => onPatchOverrides({ paddingX: v })}
        />
        <Slider
          label="Padding Y"
          value={resolvedTemplate.paddingY}
          min={0}
          max={30}
          step={1}
          unit="px"
          onChange={(v) => onPatchOverrides({ paddingY: v })}
        />
        <Slider
          label="Tilt"
          value={resolvedTemplate.tiltDeg ?? 0}
          min={-5}
          max={5}
          step={1}
          unit="°"
          onChange={(v) => onPatchOverrides({ tiltDeg: v })}
        />
      </div>
      <Segmented<"centered" | "left-align" | "staggered">
        label="Layout mode"
        value={resolvedTemplate.layoutMode ?? "centered"}
        options={[
          { value: "centered", label: "Centered" },
          { value: "left-align", label: "Left align" },
          { value: "staggered", label: "Staggered" },
        ]}
        onChange={(v) => onPatchOverrides({ layoutMode: v })}
      />
      <div className="text-[10px] text-ink/55 font-editorial italic leading-tight">
        Staggered cascades each line&apos;s indent by 8px on a 4-cycle —
        used by the Storyteller presets.
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        <Toggle
          label="Edge-to-edge text"
          hint="ON: block has zero side padding, text reaches frame edges. OFF: keeps block's paddingX as inner margin."
          checked={resolvedTemplate.fullWidth ?? false}
          onChange={(checked) => onPatchOverrides({ fullWidth: checked })}
        />
        <Toggle
          label="Bottom-anchor block"
          hint="ON: block bottom pinned, lines grow upward — no bottom overflow. OFF: legacy top-anchored behavior at 78%."
          checked={resolvedTemplate.verticalAnchor === "bottom"}
          onChange={(checked) =>
            onPatchOverrides({
              verticalAnchor: checked ? "bottom" : "lower",
            })
          }
        />
      </div>
    </div>
  );
}

// ── Section F — Word reveal ──────────────────────────────────────────

function WordRevealSection({
  resolvedTemplate,
  onPatchOverrides,
}: {
  resolvedTemplate: CaptionTemplate;
  onPatchOverrides: (patch: Partial<CaptionTemplate>) => void;
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <Dropdown
        label="Reveal"
        value={resolvedTemplate.wordReveal}
        options={CAPTION_WORD_REVEALS.map((m) => ({
          value: m.id,
          label: m.label,
          hint: m.hint,
        }))}
        onChange={(v) => {
          const wr = v as CaptionWordReveal;
          const patch: Partial<CaptionTemplate> = { wordReveal: wr };
          if (wr === "instant") patch.wordRevealMs = 0;
          else if (resolvedTemplate.wordRevealMs === 0) patch.wordRevealMs = 60;
          onPatchOverrides(patch);
        }}
      />
      <Slider
        label="Reveal duration"
        value={resolvedTemplate.wordRevealMs}
        min={0}
        max={200}
        step={10}
        unit="ms"
        onChange={(v) => onPatchOverrides({ wordRevealMs: v })}
      />
    </div>
  );
}

// ── Section G — Emphasis ─────────────────────────────────────────────

function EmphasisSection({
  resolvedTemplate,
  onPatchOverrides,
}: {
  resolvedTemplate: CaptionTemplate;
  onPatchOverrides: (patch: Partial<CaptionTemplate>) => void;
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <Dropdown
        label="Style"
        value={resolvedTemplate.emphasisStyle}
        options={CAPTION_EMPHASIS_STYLES.map((m) => ({
          value: m.id,
          label: m.label,
          hint: m.hint,
        }))}
        onChange={(v) =>
          onPatchOverrides({ emphasisStyle: v as CaptionEmphasisStyle })
        }
      />
      <Slider
        label="Scale"
        value={resolvedTemplate.emphasisScale ?? 1}
        min={1.0}
        max={2.5}
        step={0.1}
        unit="×"
        hint="Multiplier on the body font size for emphasized words."
        onChange={(v) => onPatchOverrides({ emphasisScale: v })}
      />
      <Segmented<"inline" | "block">
        label="Display"
        value={resolvedTemplate.emphasisDisplay ?? "inline"}
        options={[
          { value: "inline", label: "Inline" },
          { value: "block", label: "Own line" },
        ]}
        onChange={(v) => onPatchOverrides({ emphasisDisplay: v })}
      />
      <ColorPicker
        label="Color"
        value={resolvedTemplate.emphasisColor}
        defaultLabel="theme accent"
        onChange={(next) => onPatchOverrides({ emphasisColor: next })}
        hint="Same control as the Color section — both write to emphasisColor."
      />
    </div>
  );
}

// ── Section H — Active word / karaoke ────────────────────────────────

const DEFAULT_ACTIVE_WORD: NonNullable<CaptionTemplate["activeWord"]> = {
  highlight: true,
  scale: 1.15,
  popDurationMs: 120,
  boxColor: null,
  textColor: "#0a0a0a",
};

function ActiveWordSection({
  resolvedTemplate,
  onPatchOverrides,
}: {
  resolvedTemplate: CaptionTemplate;
  onPatchOverrides: (patch: Partial<CaptionTemplate>) => void;
}) {
  const activeWord = resolvedTemplate.activeWord;
  const highlightOn = !!activeWord?.highlight;

  const onToggleHighlight = (checked: boolean) => {
    if (checked) {
      onPatchOverrides({
        activeWord: {
          ...DEFAULT_ACTIVE_WORD,
          ...(activeWord ?? {}),
          highlight: true,
        },
      });
    } else {
      onPatchOverrides({
        activeWord: {
          ...(activeWord ?? DEFAULT_ACTIVE_WORD),
          highlight: false,
        },
      });
    }
  };

  const patchActiveField = <
    K extends keyof NonNullable<CaptionTemplate["activeWord"]>,
  >(
    key: K,
    value: NonNullable<CaptionTemplate["activeWord"]>[K],
  ) => {
    const current = activeWord ?? DEFAULT_ACTIVE_WORD;
    onPatchOverrides({ activeWord: { ...current, [key]: value } });
  };

  return (
    <div className="space-y-3">
      <Toggle
        label="Highlight active word"
        hint="Each spoken word lights up in turn as playback crosses its time window. The karaoke-pop preset's signature behavior."
        checked={highlightOn}
        onChange={onToggleHighlight}
      />
      {highlightOn ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <ColorPicker
            label="Box color"
            value={activeWord?.boxColor ?? undefined}
            defaultLabel="theme accent"
            onChange={(next) => patchActiveField("boxColor", next ?? null)}
          />
          <ColorPicker
            label="Text color"
            value={activeWord?.textColor}
            onChange={(next) =>
              patchActiveField("textColor", next ?? DEFAULT_ACTIVE_WORD.textColor)
            }
          />
          <Slider
            label="Pop scale"
            value={activeWord?.scale ?? 1}
            min={1.0}
            max={1.3}
            step={0.05}
            unit="×"
            onChange={(v) => patchActiveField("scale", v)}
          />
          <Slider
            label="Pop duration"
            value={activeWord?.popDurationMs ?? 120}
            min={50}
            max={400}
            step={25}
            unit="ms"
            onChange={(v) => patchActiveField("popDurationMs", v)}
          />
        </div>
      ) : null}
    </div>
  );
}
