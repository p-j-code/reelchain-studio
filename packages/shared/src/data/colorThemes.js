// v0.9 — Color themes. Each theme defines the semantic color tokens
// used by every treatment (ink = primary text/border, bone = card
// background, accent = highlight). Themes preserve the role of each
// token so style presets work across all themes.
//
// The "neon" theme intentionally inverts: bone (the "card background"
// role) is dark navy, captionBg defaults to ink, captionText defaults
// to accent green. This is what gives it the terminal-on-dark-OS feel
// without needing per-theme style overrides.

export const COLOR_THEMES = {
  "gold-on-ink": {
    id: "gold-on-ink",
    name: "Gold on Ink",
    description: "The Reelchain default. Luxurious, jewelry, premium.",
    ink: "#0a0a0a",
    bone: "#faf7f0",
    accent: "#e8b41b",
    accentDeep: "#b8860b",
    accentGlow: "#ffd96b",
    captionText: "#0a0a0a", // text color INSIDE caption cards
    captionBg: "#faf7f0",
  },

  monochrome: {
    id: "monochrome",
    name: "Monochrome",
    description:
      "Pure black-on-white editorial. Minimalist, fashion, photography.",
    ink: "#000000",
    bone: "#ffffff",
    accent: "#666666", // medium grey for accents
    accentDeep: "#222222",
    accentGlow: "#aaaaaa",
    captionText: "#000000",
    captionBg: "#ffffff",
  },

  sunset: {
    id: "sunset",
    name: "Sunset",
    description: "Warm coral and cream. Hospitality, food, lifestyle.",
    ink: "#3d2817",
    bone: "#fff3e0",
    accent: "#ff7847",
    accentDeep: "#c1573f",
    accentGlow: "#ffb088",
    captionText: "#3d2817",
    captionBg: "#fff3e0",
  },

  neon: {
    id: "neon",
    name: "Neon Terminal",
    description: "Bright green on dark navy. Tech, gaming, cyberpunk.",
    ink: "#0a0a14",
    bone: "#1a1a2e", // dark navy — replaces "light" bone
    accent: "#00ff88",
    accentDeep: "#00cc66",
    accentGlow: "#88ffaa",
    captionText: "#00ff88", // bright green text — terminal feel
    captionBg: "#0a0a14", // ink fills caption — this theme inverts
  },

  "brand-pastel": {
    id: "brand-pastel",
    name: "Pastel Lifestyle",
    description: "Soft pink + dusty navy. Beauty, wellness, lifestyle.",
    ink: "#2c2c54",
    bone: "#fff0f5",
    accent: "#ff6b9d",
    accentDeep: "#c2649f",
    accentGlow: "#ffb3cc",
    captionText: "#2c2c54",
    captionBg: "#fff0f5",
  },
};

/**
 * Lookup a theme by id with safe fallback to gold-on-ink (the v0.8.0
 * hardcoded default).
 *
 * @param {string|undefined} id
 * @returns {object} resolved theme
 */
export function getColorTheme(id) {
  return COLOR_THEMES[id] ?? COLOR_THEMES["gold-on-ink"];
}

export function listColorThemes() {
  return Object.values(COLOR_THEMES);
}

/**
 * Resolve a piece's theme id with full fallback chain:
 *   piece.themeId → profile.defaultThemeId → "gold-on-ink"
 */
export function resolvePieceThemeId(piece, profile) {
  const candidate =
    piece?.themeId || profile?.defaultThemeId || "gold-on-ink";
  return COLOR_THEMES[candidate] ? candidate : "gold-on-ink";
}

/**
 * Resolves caption colors based on style preset (which may override
 * the theme defaults — e.g. glitch preset uses ink-bg/bone-text).
 *
 * Returns concrete CSS color strings. Used by both the assembler
 * prompt's CSS emission and the canvas exporter's drawCaptionCard.
 */
export function resolveCaptionColors(style, theme) {
  if (style?.caption?.backgroundIsInk) {
    return {
      bg: theme.ink,
      text: theme.bone,
      border: theme.bone,
      shadow: theme.bone,
    };
  }
  // Honor the per-style borderColor token (ink | bone | accent) by
  // mapping it back into the theme. Default = ink.
  const borderToken = style?.caption?.borderColor || "ink";
  const borderColor =
    borderToken === "bone" ? theme.bone
    : borderToken === "accent" ? theme.accent
    : theme.ink;

  return {
    bg: theme.captionBg,
    text: theme.captionText,
    border: borderColor,
    shadow: theme.ink,
  };
}
