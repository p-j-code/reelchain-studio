// apps/web/src/steps/assemble/VisualStyleControls.tsx
//
// v0.38-phaseD2 step 2.10 — file move from AssembleStep.tsx L2773–2982.
// `VisualStyleControls` + colocated `StyleDropdown` helper. Component
// bodies, props, and imports preserved verbatim.
//
// v0.9 (simplified in v0.30 Phase 4d) — Theme + Display font + Body
// font dropdowns, plus "save as defaults" / "reset to profile"
// actions. See the original v0.30 Phase 4d comment block in
// AssembleStep history for the rationale behind dropping the
// legacy Style dropdown.

import { COLOR_THEMES, FONT_OPTIONS } from "@reelchain/shared";
import { Button } from "../../components/ui/Button.tsx";

// Local structural type aliases — keeps this component independent of
// the deep shared types while still typecheck-clean.
type ContentPieceShape = {
  styleId?: string;
  themeId?: string;
  displayFont?: string;
  bodyFont?: string;
};
type AnyCaption = Record<string, unknown>;
type AnyAnim = { entrance?: string; emphasis?: string };
type ColorThemeShape = {
  id: string;
  name: string;
  description: string;
  ink: string;
  bone: string;
  accent: string;
  accentDeep: string;
  captionBg: string;
  captionText: string;
};

interface VisualStyleControlsProps {
  piece: ContentPieceShape;
  profile: {
    defaultStyleId?: string;
    defaultThemeId?: string;
    defaultDisplayFont?: string;
    defaultBodyFont?: string;
  };
  resolvedStyle: {
    id: string;
    name: string;
    description: string;
    caption: AnyCaption;
    animation: AnyAnim;
    fonts: { display: string; body: string };
  };
  resolvedTheme: ColorThemeShape;
  resolvedDisplayFont: string;
  resolvedBodyFont: string;
  onChange: (
    patch: Partial<{
      styleId: string;
      themeId: string;
      displayFont: string;
      bodyFont: string;
    }>,
  ) => void;
  onSaveAsDefaults: () => void;
  onResetToProfile: () => void;
}

export function VisualStyleControls({
  piece,
  profile,
  resolvedStyle: _resolvedStyle,
  resolvedTheme,
  resolvedDisplayFont,
  resolvedBodyFont,
  onChange,
  onSaveAsDefaults,
  onResetToProfile,
}: VisualStyleControlsProps) {
  // v0.30 Phase 4d — three dropdowns (Theme + Display font + Body font).
  // The grid stays md:grid-cols-2 — three children flow naturally
  // (Theme + Display font on row 1, Body font on row 2 at md+).
  // Picking a value patches the piece — when the value matches the
  // profile default, we still set it explicitly so future profile
  // changes don't silently drift this piece.
  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <StyleDropdown
          label="Theme"
          value={resolvedTheme.id}
          options={(
            Object.values(COLOR_THEMES) as Array<{
              id: string;
              name: string;
              description: string;
            }>
          ).map((t) => ({
            value: t.id,
            label: t.name,
            hint: t.description,
          }))}
          onChange={(v) => onChange({ themeId: v })}
        />
        <StyleDropdown
          label="Display font"
          value={resolvedDisplayFont}
          options={(
            FONT_OPTIONS as Array<{
              id: string;
              name: string;
              preview: string;
            }>
          ).map((f) => ({
            value: f.id,
            label: f.name,
            hint: f.preview,
          }))}
          onChange={(v) => onChange({ displayFont: v })}
        />
        <StyleDropdown
          label="Body font"
          value={resolvedBodyFont}
          options={(
            FONT_OPTIONS as Array<{
              id: string;
              name: string;
              preview: string;
            }>
          ).map((f) => ({
            value: f.id,
            label: f.name,
            hint: f.preview,
          }))}
          onChange={(v) => onChange({ bodyFont: v })}
        />
      </div>

      <div className="flex flex-wrap gap-3 items-center pt-2">
        <Button variant="bone" onClick={onResetToProfile}>
          Reset to profile defaults
        </Button>
        <Button variant="ink" onClick={onSaveAsDefaults}>
          Save as profile defaults
        </Button>
        <span className="text-xs text-ink/60 font-mono">
          {piece.themeId || piece.displayFont || piece.bodyFont
            ? "This reel has custom colour / font overrides."
            : "Using profile defaults."}
        </span>
      </div>

      {/* Tiny help line — the spec promises the user knows assembledReel
          becomes stale on a change. patchPiece's setPieceVisualIdentity
          handles the invalidation; this just surfaces it. */}
      {profile.defaultStyleId || profile.defaultThemeId ? (
        <p className="text-xs text-ink/60 font-mono leading-relaxed">
          Changing any control above invalidates the generated HTML — you'll be
          prompted to regenerate.
        </p>
      ) : null}
    </>
  );
}

interface DropdownProps {
  label: string;
  value: string;
  options: { value: string; label: string; hint: string }[];
  onChange: (v: string) => void;
}

function StyleDropdown({ label, value, options, onChange }: DropdownProps) {
  const current = options.find((o) => o.value === value);
  return (
    <label className="block">
      <div className="label-eyebrow mb-1.5">{label}</div>
      <select
        className="w-full border-2 border-ink bg-bone px-3 py-2 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-gold"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {current ? (
        <div className="mt-1 text-xs text-ink/60 font-editorial italic">
          {current.hint}
        </div>
      ) : null}
    </label>
  );
}
