// v0.30 (Phase 3) — Caption Studio control primitives.
//
// Extracted from CaptionStudioPanel.tsx so SceneCaptionTweakPanel
// can reuse the same building blocks without forking them. Phase 2
// shipped these inline inside CaptionStudioPanel; Phase 3 surfaces
// the same v0.30 fields per-scene, so the helpers live in their own
// file and both panels import from here.
//
// Exported helpers:
//   - Section          — native <details>/<summary> wrapper
//   - Slider           — labelled numeric range input
//   - Dropdown         — labelled <select>
//   - Toggle           — labelled checkbox with hint
//   - ColorPicker      — native color input + hex readout + optional reset
//   - Segmented<T>     — generic radio-pill row
//   - LetterSpacingSlider — em-hundredths ↔ "0.02em" string adapter
//
// Visual language: neobrutalist-bone — `label-eyebrow` mono caps
// headers, `border-2 border-ink/30` bordered boxes, `bg-ink text-bone`
// active state with `3px 3px 0 var(--gold)` shadow, mono labels on
// sliders. Matches the rest of the app verbatim.

import * as React from "react";
// v0.31.0e — Debounced wrappers: Slider routes range drags through
// DebouncedSlider (commit on pointer-up / arrow-key-up / idle), and
// ColorPicker routes hex changes through DebouncedColorInput (commit
// on blur / idle). Before v0.31.0e, dragging a range fired onChange
// continuously and writing the per-pixel hex on the native color
// picker drag dragged the whole AssembleStep tree along for the ride.
// The wrappers stop the store thrash; this module's public API
// (Slider, ColorPicker, etc.) is unchanged.
import { DebouncedSlider } from "./DebouncedSlider.tsx";
import { DebouncedColorInput } from "./DebouncedColorInput.tsx";

// ── Section wrapper (native <details>) ──────────────────────────────
//
// One thin wrapper so every collapsible section in the panel renders
// identically. Native <details>/<summary> means no React state, no
// useEffect, and full accessibility for free.

export function Section({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details open={defaultOpen} className="border-2 border-ink/30 bg-bone">
      <summary className="cursor-pointer select-none px-3 py-2 font-mono text-xs uppercase tracking-wide hover:bg-ink/5 transition-colors">
        {title}
      </summary>
      <div className="px-3 pb-3 pt-1 space-y-3">{children}</div>
    </details>
  );
}

// ── Slider ──────────────────────────────────────────────────────────

export function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  hint,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  hint?: string;
  onChange: (n: number) => void;
}) {
  return (
    <label className="block">
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="label-eyebrow text-[10px]">{label}</span>
        <span className="font-mono text-xs text-ink/80">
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
      {hint ? (
        <div className="mt-1 text-[10px] text-ink/55 font-editorial italic leading-tight">
          {hint}
        </div>
      ) : null}
    </label>
  );
}

// ── Letter-spacing slider (unit-conversion variant) ─────────────────
//
// CaptionTemplate stores letterSpacing as a CSS string ("0.02em" or
// "0"). The user-facing control is a numeric slider in em-hundredths:
// slider value 2 ↔ stored "0.02em". The display unit reads "em/100"
// so the user understands what the integer means.
//
// Conversion:
//   read:  parseFloat("0.02em") * 100 = 2
//   write: `${v / 100}em` (e.g. `${2/100}em` = "0.02em")

export function LetterSpacingSlider({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const sliderValue = (parseFloat(value) || 0) * 100;
  return (
    <Slider
      label="Letter spacing"
      value={sliderValue}
      min={-5}
      max={30}
      step={0.5}
      unit="em/100"
      onChange={(v) => onChange(`${v / 100}em`)}
    />
  );
}

// ── Dropdown ────────────────────────────────────────────────────────

interface DropdownOption {
  value: string;
  label: string;
  hint?: string;
}

export function Dropdown({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: DropdownOption[];
  onChange: (v: string) => void;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <label className="block">
      <div className="label-eyebrow mb-1.5 text-[10px]">{label}</div>
      <select
        className="w-full border-2 border-ink bg-bone px-2 py-1.5 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-gold"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {current?.hint ? (
        <div className="mt-1 text-[10px] text-ink/55 font-editorial italic leading-tight">
          {current.hint}
        </div>
      ) : null}
    </label>
  );
}

// ── Toggle ──────────────────────────────────────────────────────────

export function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 cursor-pointer select-none border-2 border-ink/30 hover:border-ink bg-bone px-3 py-2 transition-colors">
      <input
        type="checkbox"
        className="mt-0.5 accent-gold-deep"
        checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      <span className="block">
        <span className="label-eyebrow text-[10px] block">{label}</span>
        {hint ? (
          <span className="mt-0.5 text-[10px] text-ink/55 font-editorial italic leading-tight block">
            {hint}
          </span>
        ) : null}
      </span>
    </label>
  );
}

// ── ColorPicker ─────────────────────────────────────────────────────
//
// Native <input type="color"> swatch + hex readout + optional "Reset"
// link. When `defaultLabel` is provided AND `value` is undefined, the
// readout shows "Using {defaultLabel}" — communicating that no
// explicit color is set and the render path will fall back. When
// `value` is set AND `defaultLabel` is provided, a "Reset" link
// appears to clear back to that fallback.
//
// onChange writes undefined when the user clicks Reset; otherwise
// the user-picked hex. Call sites that need null instead of undefined
// (e.g. activeWord.boxColor) translate at the binding site.

export interface ColorPickerProps {
  label: string;
  value: string | undefined;
  defaultLabel?: string;
  onChange: (next: string | undefined) => void;
  hint?: string;
}

export function ColorPicker({
  label,
  value,
  defaultLabel,
  onChange,
  hint,
}: ColorPickerProps) {
  // Native <input type="color"> requires a valid hex even when the
  // model is "unset". Show black as a neutral placeholder swatch
  // when value is undefined — the readout text + Reset link
  // communicate the unset state textually.
  const swatchValue = value ?? "#000000";
  const readout = value
    ? value.toUpperCase()
    : defaultLabel
      ? `Using ${defaultLabel}`
      : "—";
  const showReset = value !== undefined && !!defaultLabel;
  return (
    <label className="block">
      <div className="label-eyebrow mb-1.5 text-[10px]">{label}</div>
      <div className="flex items-center gap-2 border-2 border-ink/30 bg-bone px-2 py-1.5">
        <DebouncedColorInput
          value={swatchValue}
          onCommit={onChange}
          className="w-8 h-8 cursor-pointer border-0 bg-transparent p-0"
          aria-label={label}
        />
        <span className="font-mono text-xs text-ink/80 flex-1 truncate">
          {readout}
        </span>
        {showReset ? (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="text-[10px] underline text-ink/60 hover:text-ink font-mono"
          >
            Reset
          </button>
        ) : null}
      </div>
      {hint ? (
        <div className="mt-1 text-[10px] text-ink/55 font-editorial italic leading-tight">
          {hint}
        </div>
      ) : null}
    </label>
  );
}

// ── Segmented ───────────────────────────────────────────────────────
//
// Radio-group rendered as a row of bordered pills. Active option gets
// the same bone-ink + gold-3px-shadow treatment as the preset picker
// buttons; inactive options get the bordered hover state. The pills
// don't visually connect (the gap-2 separation matches the rest of
// the panel); connecting them would create the wrong visual hierarchy
// (would compete with the preset picker for visual priority).
//
// Generic over the value type so each call site infers a literal
// union and TypeScript flags typos in the options list. Examples:
//   Segmented<"normal" | "italic">  for fontStyle
//   Segmented<CaptionVerticalAnchor> for anchors

export interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string; hint?: string }[];
  onChange: (next: T) => void;
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: SegmentedProps<T>) {
  const activeHint = options.find((o) => o.value === value)?.hint;
  return (
    <label className="block">
      <div className="label-eyebrow mb-1.5 text-[10px]">{label}</div>
      <div className="flex flex-wrap gap-2">
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              className={
                "px-3 py-1.5 border-2 font-mono text-xs uppercase tracking-wide transition-colors " +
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
              {opt.label}
            </button>
          );
        })}
      </div>
      {activeHint ? (
        <div className="mt-1 text-[10px] text-ink/55 font-editorial italic leading-tight">
          {activeHint}
        </div>
      ) : null}
    </label>
  );
}
