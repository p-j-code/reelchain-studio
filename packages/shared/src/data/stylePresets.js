// v0.9 — Style presets bundle caption visual treatment + animation
// defaults + font pairing. The user picks ONE per piece; the
// assembler prompt's HTML/CSS reads from this table as the single
// source of truth, and the export pipeline (post-v0.11) photographs
// that HTML directly — so this table flows into both preview and
// export through one path.
//
// Per-piece selection lives at piece.styleId; the resolver in
// reelAssemblerPrompt falls back to profile.defaultStyleId, then to
// "brutalist" (the v0.8.0 hardcoded default).
//
// Adding a new preset: add an entry below. Pre-v0.11 you also had
// to add a canvas dispatch in reelExportRenderers.ts; that file is
// deleted, so HTML/CSS is now the only place that consumes these
// fields.

export const STYLE_PRESETS = {
  brutalist: {
    id: "brutalist",
    name: "Brutalist Editorial",
    description:
      "Hard shadows, uppercase Anton, gold pulse emphasis. The default Reelchain look.",
    caption: {
      // v0.9.1 — default caption position when scene has no override.
      // v0.11.1 — superseded by treatment-aware default in
      // resolveSceneCaptionPosition for most treatments. Style-level
      // defaultPosition still drives talking_head_full and is the
      // fallback when treatment is unknown.
      defaultPosition: "lower",
      borderWidth: 3,
      borderStyle: "solid",
      borderColor: "ink", // resolves via theme
      borderTopWidth: 0,
      borderBottomWidth: 0,
      borderTopColor: "transparent",
      borderBottomColor: "transparent",
      shadowOffset: 6,
      shadowColor: "ink",
      shadowBlur: 0,
      shadowOpacity: 1,
      paddingY: 14,
      paddingX: 22,
      borderRadius: 0,
      fontWeight: 800,
      fontStyle: "normal",
      textTransform: "uppercase",
      letterSpacing: "0",
      lineHeight: 1.05,
      backdropOpacity: 1,
      backgroundIsInk: false,
      rgbSplit: false,
      // v0.11.1 — Position-aware font scale. Applied AFTER position
      // resolution: when the resolved position is "middle" (caption
      // is the hero, e.g. caption_card / text_letterbox) we use
      // `fontSizeScale`. When "lower" or "top" (caption is
      // auxiliary, master video carries the scene) we use
      // `fontSizeScaleLowerThird` — smaller, less dominant. This
      // closes the v0.11.0 bug where talking-head captions were 40%
      // of the frame instead of a proper lower-third.
      fontSizeScale: 1.0,
      fontSizeScaleLowerThird: 0.7,
    },
    animation: {
      entrance: "slam", // existing slam back-out curve
      entranceMs: 350,
      wordRevealMs: 80, // delay between successive words
      emphasis: "gold-pulse", // gold rect behind word
    },
    fonts: {
      display: "Anton",
      body: "Manrope",
    },
  },

  cinematic: {
    id: "cinematic",
    name: "Cinematic",
    description:
      "Thin lower-third captions, sharp edges, sentence case Fraunces. Premium documentary feel.",
    caption: {
      // v0.11.1 — flipped from "middle" → "lower". The original
      // "middle" default produced face-blocking captions for
      // talking-head treatments. With the v0.11.1 treatment-aware
      // resolver, this style-level default only applies as a
      // fallback for treatments outside the canonical 12, but
      // matching it to "lower" keeps the resolver unambiguous.
      defaultPosition: "lower",
      borderWidth: 0,
      borderStyle: "none",
      borderColor: "transparent",
      borderTopWidth: 0,
      borderBottomWidth: 0,
      borderTopColor: "transparent",
      borderBottomColor: "transparent",
      // v0.11.1 — small offset adds a subtle 3D feel without
      // brutalist's hard-block weight. Coupled with shadowBlur > 0
      // below this still routes through the soft-glow shadow
      // expression in buildStyleParts (offset is drawn via blur).
      shadowOffset: 4,
      shadowColor: "ink",
      shadowBlur: 12, // v0.11.1 — was 24, halved for cleaner edge
      shadowOpacity: 0.7, // v0.11.1 — was 0.55, more visible
      paddingY: 12, // v0.11.1 — was 20, tighter card
      paddingX: 20, // v0.11.1 — was 30, less horizontal mass
      borderRadius: 2, // v0.11.1 — was 4, sharper corner
      fontWeight: 700,
      fontStyle: "normal",
      textTransform: "none", // sentence case
      letterSpacing: "0.02em",
      lineHeight: 1.15,
      backdropOpacity: 0.55, // semi-transparent ink behind card
      backgroundIsInk: false,
      rgbSplit: false,
      // v0.11.1 — see brutalist comment above. Cinematic is even
      // more reserved: 0.85 for hero captions (caption_card hooks),
      // 0.6 for lower-third (talking-head, splits, etc.).
      fontSizeScale: 0.85,
      fontSizeScaleLowerThird: 0.6,
    },
    animation: {
      entrance: "fade-rise", // gentle upward fade with blur
      entranceMs: 400, // v0.11.1 — was 600, snappier
      wordRevealMs: 60, // v0.11.1 — was 100, faster reveal
      emphasis: "underline-glow", // thin gold underline animates left→right
    },
    fonts: {
      display: "Fraunces",
      body: "Inter",
    },
  },

  "soft-editorial": {
    id: "soft-editorial",
    name: "Soft Editorial",
    description:
      "Italic Fraunces, light shadows, mixed case. Magazine column feel.",
    caption: {
      // v0.9.1 — default caption position when scene has no override.
      defaultPosition: "lower",
      borderWidth: 2,
      borderStyle: "solid",
      borderColor: "ink",
      borderTopWidth: 0,
      borderBottomWidth: 0,
      borderTopColor: "transparent",
      borderBottomColor: "transparent",
      shadowOffset: 4,
      shadowColor: "ink",
      shadowBlur: 0,
      shadowOpacity: 0.2, // soft shadow alpha
      paddingY: 18,
      paddingX: 28,
      borderRadius: 2,
      fontWeight: 700,
      fontStyle: "italic", // Fraunces italic looks beautiful here
      textTransform: "none",
      letterSpacing: "0",
      lineHeight: 1.2,
      backdropOpacity: 1,
      backgroundIsInk: false,
      rgbSplit: false,
      // v0.11.1 — soft-editorial sits between cinematic and brutalist
      // in caption weight: 0.9 hero / 0.65 lower-third.
      fontSizeScale: 0.9,
      fontSizeScaleLowerThird: 0.65,
    },
    animation: {
      entrance: "slide-up", // simple translateY entrance
      entranceMs: 450,
      wordRevealMs: 75,
      emphasis: "color-swap", // emphasis word becomes accent color
    },
    fonts: {
      display: "Fraunces",
      body: "Manrope",
    },
  },

  broadcast: {
    id: "broadcast",
    name: "Broadcast Lower-Third",
    description:
      "News-style ticker with thick gold bars top + bottom of caption.",
    caption: {
      // v0.9.1 — default caption position when scene has no override.
      defaultPosition: "lower",
      borderWidth: 0,
      borderStyle: "none",
      borderColor: "transparent",
      borderTopWidth: 4, // gold bar top
      borderBottomWidth: 4, // gold bar bottom
      borderTopColor: "accent",
      borderBottomColor: "accent",
      shadowOffset: 0,
      shadowColor: "ink",
      shadowBlur: 0,
      shadowOpacity: 1,
      paddingY: 16,
      paddingX: 24,
      borderRadius: 0,
      fontWeight: 800,
      fontStyle: "normal",
      textTransform: "uppercase",
      letterSpacing: "0.05em",
      lineHeight: 1.05,
      backdropOpacity: 1,
      backgroundIsInk: false,
      rgbSplit: false,
      // v0.11.1 — broadcast matches brutalist's weight (1.0 / 0.7) —
      // both are bold display styles built around full caption mass.
      fontSizeScale: 1.0,
      fontSizeScaleLowerThird: 0.7,
    },
    animation: {
      entrance: "ticker-right", // slide in from right edge
      entranceMs: 400,
      wordRevealMs: 70,
      emphasis: "accent-bar", // bar fills under emphasis word
    },
    fonts: {
      display: "Anton",
      body: "JetBrains Mono", // mono numerals — looks "broadcast"
    },
  },

  glitch: {
    id: "glitch",
    name: "Glitch / Cyber",
    description:
      "Mono caps with subtle RGB-split shadow. Cyberpunk hackathon vibe.",
    caption: {
      // v0.9.1 — default caption position when scene has no override.
      defaultPosition: "middle",
      borderWidth: 3,
      borderStyle: "solid",
      borderColor: "bone", // INVERTED — bone border on ink fill
      borderTopWidth: 0,
      borderBottomWidth: 0,
      borderTopColor: "transparent",
      borderBottomColor: "transparent",
      shadowOffset: 0,
      shadowColor: "ink",
      shadowBlur: 0,
      shadowOpacity: 1,
      paddingY: 12,
      paddingX: 20,
      borderRadius: 0,
      fontWeight: 700,
      fontStyle: "normal",
      textTransform: "uppercase",
      letterSpacing: "0.08em",
      lineHeight: 1.05,
      backdropOpacity: 1,
      backgroundIsInk: true, // ink card with bone text — inverts default
      rgbSplit: true, // CSS adds 2px red + 2px cyan shadow offsets
      // v0.11.1 — glitch's mono caps are tighter than display fonts,
      // so it sits slightly above cinematic in lower-third weight.
      fontSizeScale: 0.95,
      fontSizeScaleLowerThird: 0.65,
    },
    animation: {
      entrance: "scramble", // text scrambles before settling (200ms)
      entranceMs: 350,
      wordRevealMs: 60, // fast — glitch is snappy
      emphasis: "rgb-pulse", // emphasis word gets RGB-split that pulses
    },
    fonts: {
      display: "JetBrains Mono",
      body: "JetBrains Mono", // all mono for the glitch feel
    },
  },
};

/**
 * Lookup a preset by id with a safe fallback to brutalist (the default
 * everywhere — matches the v0.8.0 hardcoded look).
 *
 * @param {string|undefined} id
 * @returns {object} resolved preset
 */
export function getStylePreset(id) {
  return STYLE_PRESETS[id] ?? STYLE_PRESETS.brutalist;
}

/**
 * Stable-order list for UI dropdowns. Preserves insertion order of
 * STYLE_PRESETS so brutalist always appears first.
 */
export function listStylePresets() {
  return Object.values(STYLE_PRESETS);
}

/**
 * Resolve a piece's style id with full fallback chain:
 *   piece.styleId → profile.defaultStyleId → "brutalist"
 *
 * @param {object} piece — ContentPiece (may be null/undefined)
 * @param {object} [profile] — CreatorProfile
 * @returns {string} resolved id (always present in STYLE_PRESETS)
 */
export function resolvePieceStyleId(piece, profile) {
  const candidate =
    piece?.styleId || profile?.defaultStyleId || "brutalist";
  return STYLE_PRESETS[candidate] ? candidate : "brutalist";
}
