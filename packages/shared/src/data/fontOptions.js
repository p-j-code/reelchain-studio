// v0.9 — Curated Google Fonts list. The user picks ONE display font
// + ONE body font per piece (or per profile as default). Each entry's
// `googleFont` field is the API-safe family string used in the
// stylesheet URL — buildGoogleFontsUrl combines them into a single
// <link> for the assembler HTML's <head>.
//
// Curation rules: each font is 100%-free Google-hosted, has at least
// one bold weight, and falls into one of four roles:
//   - display  : punchy headlines, big captions
//   - editorial: serif with personality (italic if available)
//   - body     : readable at small sizes
//   - mono     : terminal/broadcast feel for numerals
//
// The 10 here cover the entire surface area of the 5 style presets +
// reasonable creator override room. NEW FONTS go here ONLY — don't
// hardcode font names elsewhere.

export const FONT_OPTIONS = [
  {
    id: "Anton",
    name: "Anton",
    category: "display",
    googleFont: "Anton",
    weights: [400],
    italic: false,
    preview: "BOLD INDUSTRIAL",
  },
  {
    id: "Bebas Neue",
    name: "Bebas Neue",
    category: "display",
    googleFont: "Bebas+Neue",
    weights: [400],
    italic: false,
    preview: "TALL POSTER",
  },
  {
    id: "Oswald",
    name: "Oswald",
    category: "display",
    googleFont: "Oswald:wght@400;700",
    weights: [400, 700],
    italic: false,
    preview: "NEWS HEADLINE",
  },
  {
    id: "Fraunces",
    name: "Fraunces",
    category: "editorial",
    googleFont:
      "Fraunces:ital,opsz,wght@0,9..144,700;1,9..144,700",
    weights: [700],
    italic: true,
    preview: "Editorial Serif",
  },
  {
    id: "Playfair Display",
    name: "Playfair Display",
    category: "editorial",
    googleFont: "Playfair+Display:ital,wght@0,700;1,700",
    weights: [700],
    italic: true,
    preview: "Magazine Cover",
  },
  // v0.30 (Phase 1) — DM Serif Display added as a secondary
  // italic-serif option alongside Playfair Display. The new
  // `storyteller-serif` / `storyteller-brand` presets default to
  // Playfair, but the Caption Studio dropdown surfaces both so
  // creators can pick a slightly different italic-serif voice
  // without leaving the editorial bucket. Kept at weight 400 only
  // (DM Serif Display ships exclusively in regular) — the visual
  // weight of the typeface itself reads ~600-equivalent, so this
  // is enough for the narrative-POV use case.
  {
    id: "DM Serif Display",
    name: "DM Serif Display",
    category: "editorial",
    googleFont: "DM+Serif+Display:ital@0;1",
    weights: [400],
    italic: true,
    preview: "Story Italic",
  },
  {
    id: "Manrope",
    name: "Manrope",
    category: "body",
    googleFont: "Manrope:wght@400;700;800",
    weights: [400, 700, 800],
    italic: false,
    preview: "Modern body text",
  },
  {
    id: "Inter",
    name: "Inter",
    category: "body",
    googleFont: "Inter:wght@400;700;900",
    weights: [400, 700, 900],
    italic: false,
    preview: "UI standard body",
  },
  {
    id: "JetBrains Mono",
    name: "JetBrains Mono",
    category: "mono",
    googleFont: "JetBrains+Mono:wght@400;700",
    weights: [400, 700],
    italic: false,
    preview: "01 MONO BLOCK",
  },
  {
    id: "Space Grotesk",
    name: "Space Grotesk",
    category: "display",
    googleFont: "Space+Grotesk:wght@500;700",
    weights: [500, 700],
    italic: false,
    preview: "GEOMETRIC",
  },
  {
    id: "Archivo Black",
    name: "Archivo Black",
    category: "display",
    googleFont: "Archivo+Black",
    weights: [400],
    italic: false,
    preview: "HEAVY BLACK",
  },
];

/** Lookup a font by id; falls back to Anton (the brutalist default). */
export function getFont(id) {
  return FONT_OPTIONS.find((f) => f.id === id) ?? FONT_OPTIONS[0];
}

/**
 * Combine multiple font ids into a single Google Fonts CSS2 URL.
 * Dedupes input so passing the same font twice is harmless.
 *
 * @param {string[]} fontIds
 * @returns {string} URL ready for <link href=…>
 */
export function buildGoogleFontsUrl(fontIds) {
  const families = [...new Set(fontIds.filter(Boolean))]
    .map((id) => getFont(id).googleFont)
    .map((g) => `family=${g}`)
    .join("&");
  if (!families) {
    // Defensive: empty input returns the v0.8 default bundle so the
    // caller can still produce a valid stylesheet link.
    return (
      "https://fonts.googleapis.com/css2?family=Anton" +
      "&family=Manrope:wght@400;700;800" +
      "&family=Fraunces:ital@1" +
      "&family=JetBrains+Mono" +
      "&display=swap"
    );
  }
  return `https://fonts.googleapis.com/css2?${families}&display=swap`;
}

/**
 * Resolve a piece's display-font id with full fallback chain:
 *   piece.displayFont → profile.defaultDisplayFont → style.fonts.display
 *
 * @param {object} piece
 * @param {object} [profile]
 * @param {object} style — resolved STYLE_PRESETS entry
 * @returns {string}
 */
export function resolvePieceDisplayFont(piece, profile, style) {
  const candidate =
    piece?.displayFont ||
    profile?.defaultDisplayFont ||
    style?.fonts?.display ||
    "Anton";
  return FONT_OPTIONS.some((f) => f.id === candidate) ? candidate : "Anton";
}

/**
 * Resolve a piece's body-font id with full fallback chain.
 */
export function resolvePieceBodyFont(piece, profile, style) {
  const candidate =
    piece?.bodyFont ||
    profile?.defaultBodyFont ||
    style?.fonts?.body ||
    "Manrope";
  return FONT_OPTIONS.some((f) => f.id === candidate) ? candidate : "Manrope";
}
