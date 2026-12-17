// v0.14 — Caption template presets.
//
// Each is a complete CaptionTemplate. Users start with one of these
// and can tweak via the Caption Studio panel; tweaks are stored as
// captionTemplateOverrides on the piece.
//
// The CaptionOverlay component reads the resolved template (preset +
// piece overrides + per-scene overrides) on every render, so changes
// to overrides propagate within one frame — no AI re-run, no bake step.
//
// v0.25 (Phase 13) — preset DEFAULTS changed for the lower-third
// group: broadcast-tight, cinematic, bold-lower-third now ship with
// `verticalAnchor: "bottom"` (Phase 11 feature, opt-in until now)
// and `fullWidth: true` (also Phase 11). Default `paddingX` reduced
// to 6 and default `maxWidthPct` raised to 96 so out-of-the-box
// captions reach the screen edges and grow upward as lines are
// added — no more bottom overflow on multi-line captions, no more
// excessive side padding on mobile widths.
//
// `letterbox-hero` (middle-anchored hero treatment) and `minimal`
// (deliberate compact aesthetic) deliberately preserve their
// pre-v0.25 values — both have design intents that the new defaults
// would violate. The two CaptionStudioPanel toggles still let users
// opt out of the new behavior on any preset.
//
// Migration in `apps/web/src/store/piece.ts` (v5 → v6) clears stale
// overrides that exactly match the OLD defaults, so existing pieces
// that never had genuine custom values pick up the new defaults
// automatically.

export const CAPTION_TEMPLATES = Object.freeze({
  "broadcast-tight": {
    id: "broadcast-tight",
    label: "Broadcast (tight)",
    fontFamily: "Inter",
    fontWeight: 700,
    fontSizePx: 24,
    // v0.25: 78 → 96. Wider block; old default left ~22% of frame
    // width as side margin, which on a 393px mobile viewport meant
    // type only used ~76% of the screen. 96% is full-bleed-ish
    // with a ~4% safety strip for rounded device corners.
    maxWidthPct: 96,
    // v0.25: 16 → 6. Old default was generous for a desktop preview
    // but pushed mobile type inward by ~30px on each side after
    // the maxWidthPct expansion. 6 is a mobile-friendly minimum:
    // negligible at 1080px logical width but prevents type clipping
    // on rounded screen corners.
    paddingX: 6,
    paddingY: 10,
    // v0.25: "lower-third" → "bottom". Phase 11's bottom-anchor
    // pins the BLOCK'S BOTTOM EDGE at 95% of frame and grows the
    // block upward as lines are added — bottom overflow becomes
    // structurally impossible. The previous "lower-third" anchored
    // the TOP of the block at 64%, so a 2-line caption at the
    // wrong scene timing could push past 100%.
    verticalAnchor: "bottom",
    verticalOffsetPct: 0,
    backgroundMode: "ink-blur",
    textTransform: "none",
    letterSpacing: "0",
    lineHeight: 1.2,
    wordReveal: "fade",
    wordRevealMs: 60,
    emphasisStyle: "underline",
    // v0.25: new default. Zeros the block's own padding-left /
    // padding-right so type reaches the iframe edges. Combined
    // with maxWidthPct: 96, the block is genuinely edge-to-edge
    // on mobile widths. Toggle off in CaptionStudioPanel to
    // restore inner block padding.
    fullWidth: true,
  },
  "cinematic": {
    id: "cinematic",
    label: "Cinematic",
    fontFamily: "Fraunces",
    fontWeight: 500,
    fontSizePx: 26,
    // v0.25: 82 → 96. Same rationale as broadcast-tight; cinematic's
    // serif type benefits even more from edge-to-edge breathing room.
    maxWidthPct: 96,
    paddingX: 6,         // v0.25: 12 → 6
    paddingY: 8,
    // v0.25: "lower" → "bottom". A cinematic preset that overflows
    // into the platform UI strip stops feeling cinematic.
    verticalAnchor: "bottom",
    verticalOffsetPct: 0,
    backgroundMode: "transparent",
    textTransform: "none",
    letterSpacing: "0",
    lineHeight: 1.3,
    wordReveal: "fade",
    wordRevealMs: 80,
    emphasisStyle: "color-swap",
    fullWidth: true,     // v0.25: new default
  },
  "bold-lower-third": {
    id: "bold-lower-third",
    label: "Bold Lower-Third",
    fontFamily: "Anton",
    fontWeight: 400,
    fontSizePx: 28,
    maxWidthPct: 96,     // v0.25: 86 → 96
    paddingX: 6,         // v0.25: 18 → 6
    paddingY: 12,
    // v0.25: "lower-third" → "bottom". Bold lower-third is the
    // closest to the user's brand-mark / educational reel use case;
    // bottom-anchor was specifically designed for this.
    verticalAnchor: "bottom",
    verticalOffsetPct: 2,
    backgroundMode: "solid",
    textTransform: "uppercase",
    letterSpacing: "0.01em",
    lineHeight: 1.05,
    wordReveal: "slam",
    wordRevealMs: 50,
    emphasisStyle: "highlight",
    fullWidth: true,     // v0.25: new default
  },
  "letterbox-hero": {
    id: "letterbox-hero",
    label: "Letterbox Hero",
    // v0.25 (Phase 13) — INTENTIONALLY UNCHANGED. Letterbox-hero is
    // a middle-anchored hero treatment; bottom-anchor would violate
    // its design intent (the type is supposed to sit visually
    // centered between black bars, not pinned to the bottom edge).
    // Same logic for fullWidth: the wide block + generous paddingX
    // produces the "frame inside a frame" hero look. Users who
    // want bottom-anchored hero text can opt in via the studio
    // toggles, but the preset baseline preserves the design.
    fontFamily: "Anton",
    fontWeight: 400,
    fontSizePx: 38,
    maxWidthPct: 90,
    paddingX: 20,
    paddingY: 16,
    verticalAnchor: "middle",
    verticalOffsetPct: 0,
    backgroundMode: "solid",
    textTransform: "uppercase",
    letterSpacing: "0.02em",
    lineHeight: 1.0,
    wordReveal: "slam",
    wordRevealMs: 40,
    emphasisStyle: "highlight",
  },
  "minimal": {
    id: "minimal",
    label: "Minimal",
    // v0.25 (Phase 13) — INTENTIONALLY UNCHANGED. The minimal
    // preset is a deliberately compact aesthetic — narrow block,
    // small type, medium-bottom anchor with breathing room. The
    // new wide-edge-to-edge defaults would make it look like a
    // less-tight broadcast-tight, defeating the purpose of having
    // a "minimal" picker option. Users can still opt into
    // bottom-anchor / fullWidth via the studio toggles.
    fontFamily: "Manrope",
    fontWeight: 600,
    fontSizePx: 20,
    maxWidthPct: 72,
    paddingX: 12,
    paddingY: 6,
    verticalAnchor: "lower",
    verticalOffsetPct: 0,
    backgroundMode: "transparent",
    textTransform: "none",
    letterSpacing: "0",
    lineHeight: 1.25,
    wordReveal: "instant",
    wordRevealMs: 0,
    emphasisStyle: "none",
  },

  // ── New v0.30 (Phase 1) presets ─────────────────────────────────────
  //
  // Eight additional presets covering the most-used reel caption
  // styles of 2025–26: hook openers, value-prop slams, hero moments,
  // karaoke active-word highlighting, sticker-style decorative cards,
  // and the Hinglish-storytime italic-serif look popularised by
  // narrative-POV creators. None of these change existing-piece
  // rendering — they're new entries in the picker, opted into by
  // user selection. All new schema fields they reference (fontStyle,
  // tiltDeg, layoutMode, horizontalAlign, emphasisScale/Display/Color,
  // dropShadow, activeWord) are OPTIONAL on CaptionTemplate; the
  // CaptionOverlay's `?? default` fallbacks preserve byte-identical
  // rendering for every existing preset.
  //
  // Why these eight specifically: a sweep of top-performing 2025
  // Hinglish reels (jewelry, food, finance) shows roughly 70% of
  // caption-as-design moments fall into the patterns below:
  //   - top-hook         : "hook" reels — bold open at the top edge
  //   - hormozi-bold     : value-prop / educational slams
  //   - center-hero      : single-statement hero moment, dead centre
  //   - word-stack       : punchline with emphasis word DROPPING in
  //   - karaoke-pop      : sing-along / lyric / story narration
  //   - sticker-tilt     : meme-stamp / "POV" labels
  //   - storyteller-serif: italic-serif narrative voice-overs
  //   - storyteller-brand: same, but using brand palette

  "top-hook": {
    id: "top-hook",
    label: "Top hook",
    // Inter 800 at 75px sits visually as "shouting" but readable;
    // the outlined background mode (1px stroke shadow per edge) is
    // what makes white text legible on every master video frame
    // without needing a card background — the cleanest hook look
    // on Indian reels right now. Anchored to top (12% from frame
    // top) with a +2% verticalOffsetPct nudge so the caption clears
    // the IG safe-zone notch on most phones.
    fontFamily: "Inter",
    fontWeight: 800,
    fontStyle: "normal",
    fontSizePx: 75,
    maxWidthPct: 90,
    paddingX: 8,
    paddingY: 8,
    fullWidth: true,
    verticalAnchor: "top",
    verticalOffsetPct: 2,
    horizontalAlign: "center",
    tiltDeg: 0,
    layoutMode: "centered",
    backgroundMode: "outlined",
    letterSpacing: "0.01em",
    lineHeight: 1.1,
    textTransform: "none",
    wordReveal: "fade",
    wordRevealMs: 50,
    emphasisStyle: "color-swap",
    emphasisScale: 1.0,
    emphasisDisplay: "inline",
  },

  "hormozi-bold": {
    id: "hormozi-bold",
    label: "Hormozi bold",
    // Anton 80px ALL-UPPERCASE with `slam` reveal — the Alex-Hormozi
    // value-prop style that's now ubiquitous in business / education
    // reels. Anton is condensed-display by design, so 80px reads as
    // roughly equivalent to Inter 65 in horizontal weight — the
    // big number is intentional. emphasisScale 1.4 lets the
    // call-out word jump out from the all-caps baseline (where
    // bold/italic emphasis don't visually register inside an
    // already-uppercase line) without breaking the rhythm.
    fontFamily: "Anton",
    fontWeight: 400,
    fontStyle: "normal",
    fontSizePx: 80,
    maxWidthPct: 96,
    paddingX: 6,
    paddingY: 12,
    fullWidth: true,
    verticalAnchor: "lower-third",
    verticalOffsetPct: 0,
    horizontalAlign: "center",
    tiltDeg: 0,
    layoutMode: "centered",
    backgroundMode: "outlined",
    letterSpacing: "0.02em",
    lineHeight: 1.0,
    textTransform: "uppercase",
    wordReveal: "slam",
    wordRevealMs: 50,
    emphasisStyle: "color-swap",
    emphasisScale: 1.4,
    emphasisDisplay: "inline",
  },

  "center-hero": {
    id: "center-hero",
    label: "Center hero",
    // Inter 900 at 140px — the absolute maximum the new 14-150 range
    // allows. Designed for SINGLE-statement hero moments (an
    // anchor word, a price, a year) where the whole frame is the
    // caption. Middle-anchored + slam reveal so the word lands
    // emphatically. emphasisScale stays 1.0 because at 140px the
    // text IS the emphasis; scaling it further would push it off
    // the safe area on every aspect ratio.
    fontFamily: "Inter",
    fontWeight: 900,
    fontStyle: "normal",
    fontSizePx: 140,
    maxWidthPct: 90,
    paddingX: 8,
    paddingY: 8,
    verticalAnchor: "middle",
    verticalOffsetPct: 0,
    horizontalAlign: "center",
    tiltDeg: 0,
    layoutMode: "centered",
    backgroundMode: "outlined",
    letterSpacing: "0.05em",
    lineHeight: 1.0,
    textTransform: "uppercase",
    wordReveal: "slam",
    wordRevealMs: 60,
    emphasisStyle: "color-swap",
    emphasisScale: 1.0,
  },

  "word-stack": {
    id: "word-stack",
    label: "Word-stack drop",
    // The "punchline drops on its own line" preset. Body words
    // render at 50px in a tight column (maxWidthPct 80, centered);
    // the emphasis word renders at 50*1.8 = 90px AND breaks to its
    // own line via emphasisDisplay: "block". Combined with `fade`
    // reveal at 70ms, the eye reads the setup, then the punch
    // visibly "drops" below it. lineHeight 1.15 gives the column
    // breathing room without making it feel sparse.
    fontFamily: "Inter",
    fontWeight: 700,
    fontStyle: "normal",
    fontSizePx: 50,
    maxWidthPct: 80,
    paddingX: 12,
    paddingY: 12,
    verticalAnchor: "middle",
    verticalOffsetPct: 0,
    horizontalAlign: "center",
    tiltDeg: 0,
    layoutMode: "centered",
    backgroundMode: "outlined",
    letterSpacing: "0",
    lineHeight: 1.15,
    textTransform: "none",
    wordReveal: "fade",
    wordRevealMs: 70,
    emphasisStyle: "color-swap",
    emphasisScale: 1.8,
    emphasisDisplay: "block",
  },

  "karaoke-pop": {
    id: "karaoke-pop",
    label: "Karaoke pop",
    // Per-word lyric / story-narration style. `instant` reveal
    // (all words visible at once) PLUS `activeWord.highlight: true`
    // means each word lights up as the master video reaches its
    // [startSec, endSec] window — the canonical TikTok-karaoke
    // experience. boxColor: null resolves to themeAccent so the
    // highlight tracks the active theme; textColor: #0a0a0a is
    // forced ink because accent palettes are warm by default and
    // need dark text for contrast. scale: 1.15 + popDurationMs:
    // 120 is the proven "feels alive" pop on Indian short-form
    // (timed against 24fps perception, not 60fps animation tuning).
    fontFamily: "Inter",
    fontWeight: 800,
    fontStyle: "normal",
    fontSizePx: 56,
    maxWidthPct: 90,
    paddingX: 10,
    paddingY: 10,
    fullWidth: true,
    verticalAnchor: "lower-third",
    verticalOffsetPct: 0,
    horizontalAlign: "center",
    tiltDeg: 0,
    layoutMode: "centered",
    backgroundMode: "outlined",
    letterSpacing: "0.01em",
    lineHeight: 1.1,
    textTransform: "none",
    wordReveal: "instant",
    wordRevealMs: 0,
    emphasisStyle: "none",
    emphasisScale: 1.0,
    activeWord: {
      highlight: true,
      boxColor: null,
      textColor: "#0a0a0a",
      scale: 1.15,
      popDurationMs: 120,
    },
  },

  "sticker-tilt": {
    id: "sticker-tilt",
    label: "Sticker tilt",
    // The "meme stamp" preset. Small (36px), narrow (60% width),
    // anchored lower with a -5% nudge upward, and rotated -3° —
    // reads as a paper sticker decal pasted on the video. Uses
    // the new "framed" background mode (bone fill + 2px ink
    // border) which is theme-INDEPENDENT — the sticker keeps its
    // bone+ink character regardless of theme. Useful for POV
    // labels ("POV: you found the perfect ring"), info stamps,
    // and quick-callout reels where the caption is supposed to
    // feel like a separate object, not part of the master video.
    fontFamily: "Inter",
    fontWeight: 800,
    fontStyle: "normal",
    fontSizePx: 36,
    maxWidthPct: 60,
    paddingX: 16,
    paddingY: 12,
    verticalAnchor: "lower",
    verticalOffsetPct: -5,
    horizontalAlign: "center",
    tiltDeg: -3,
    layoutMode: "centered",
    backgroundMode: "framed",
    letterSpacing: "0",
    lineHeight: 1.1,
    textTransform: "none",
    wordReveal: "fade",
    wordRevealMs: 50,
    emphasisStyle: "none",
    emphasisScale: 1.0,
  },

  "storyteller-serif": {
    id: "storyteller-serif",
    label: "Storyteller (italic)",
    // The narrative-POV preset. Playfair Display italic at 72px,
    // white text + warm-yellow emphasis (#FFC107) + red 5/5/0
    // hard-edged drop shadow. The combination produces a hand-
    // poster / scrapbook caption look that's exploded in 2025
    // Hinglish storytelling reels (the "main aapko ek kahaani
    // sunaata hoon" voice-over style). Layout is staggered + left-
    // aligned: each visual line marginLeft's by 8 * (lineIndex % 4)
    // px, producing a deliberate cascade-indented poetry-broken-
    // line look. emphasisColor decouples the call-out yellow from
    // the theme accent (which might be gold or teal on a given
    // piece) — this preset wants a specific contrast pair, not a
    // theme-tracked one.
    fontFamily: "Playfair Display",
    fontWeight: 700,
    fontStyle: "italic",
    fontSizePx: 72,
    maxWidthPct: 82,
    paddingX: 12,
    paddingY: 8,
    verticalAnchor: "middle",
    verticalOffsetPct: 0,
    horizontalAlign: "left",
    tiltDeg: 0,
    layoutMode: "staggered",
    backgroundMode: "transparent",
    letterSpacing: "0",
    lineHeight: 1.18,
    textTransform: "none",
    wordReveal: "fade",
    wordRevealMs: 80,
    emphasisStyle: "color-swap",
    emphasisScale: 1.15,
    emphasisDisplay: "inline",
    emphasisColor: "#FFC107",
    dropShadow: {
      color: "#FF1F1F",
      offsetX: 5,
      offsetY: 5,
      blur: 0,
    },
  },

  "storyteller-brand": {
    id: "storyteller-brand",
    label: "Storyteller (brand)",
    // Same structure as storyteller-serif but using the brand
    // brand pair: Cyprus Teal #004643 shadow + gold #D4AF37
    // emphasis. Identical aesthetic, brand-aligned colors. Kept as
    // a separate preset (rather than a captionTemplateOverrides
    // tweak on the italic version) so brand users can pick it
    // directly from the picker without going through the studio
    // panel. Phase 3 may collapse these into a single preset with
    // a theme-aware color resolver, but for v0.30 they stay
    // distinct so each is independently authorable.
    fontFamily: "Playfair Display",
    fontWeight: 700,
    fontStyle: "italic",
    fontSizePx: 72,
    maxWidthPct: 82,
    paddingX: 12,
    paddingY: 8,
    verticalAnchor: "middle",
    verticalOffsetPct: 0,
    horizontalAlign: "left",
    tiltDeg: 0,
    layoutMode: "staggered",
    backgroundMode: "transparent",
    letterSpacing: "0",
    lineHeight: 1.18,
    textTransform: "none",
    wordReveal: "fade",
    wordRevealMs: 80,
    emphasisStyle: "color-swap",
    emphasisScale: 1.15,
    emphasisDisplay: "inline",
    emphasisColor: "#D4AF37",
    dropShadow: {
      color: "#004643",
      offsetX: 5,
      offsetY: 5,
      blur: 0,
    },
  },
});

/** Default preset id — used by migration and by fresh pieces. */
export const DEFAULT_CAPTION_TEMPLATE_ID = "broadcast-tight";

/** List form for UI pickers. Preserves declaration order. */
export const CAPTION_TEMPLATE_LIST = Object.freeze(
  Object.values(CAPTION_TEMPLATES),
);

/**
 * Look up a CaptionTemplate by id. Falls back to "broadcast-tight" for
 * unknown ids (older persisted pieces, hand-edited storage, etc.).
 *
 * @param {string | undefined} id
 * @returns {import("../types.js").CaptionTemplate}
 */
export function getCaptionTemplate(id) {
  return CAPTION_TEMPLATES[id] || CAPTION_TEMPLATES[DEFAULT_CAPTION_TEMPLATE_ID];
}

/**
 * Resolve a piece's CaptionTemplate by merging the preset with any
 * piece-level overrides. Pure function — same input always produces
 * the same output (referentially fresh object).
 *
 * @param {object | undefined} piece
 * @returns {import("../types.js").CaptionTemplate}
 */
export function resolveCaptionTemplate(piece) {
  const base = getCaptionTemplate(piece?.captionTemplateId);
  const overrides = piece?.captionTemplateOverrides || {};
  return { ...base, ...overrides };
}

/**
 * Resolve a scene's effective CaptionTemplate — preset + piece
 * overrides + per-scene overrides, applied in that order.
 *
 * @param {object | undefined} piece
 * @param {object | undefined} scene
 * @returns {import("../types.js").CaptionTemplate}
 */
export function resolveSceneCaption(piece, scene) {
  const template = resolveCaptionTemplate(piece);
  const sceneOverrides = scene?.captionOverrides || {};
  return { ...template, ...sceneOverrides };
}

// ── UI option lists for the Caption Studio panel ────────────────────
//
// These are exported as { id, label, hint? } records so dropdowns can
// render them without each consuming component reimplementing the
// list. Keeping the order stable matters: it's what users see top-to-
// bottom in the picker.

export const CAPTION_BACKGROUND_MODES = Object.freeze([
  { id: "ink-blur", label: "Ink + blur", hint: "Translucent dark card behind text" },
  { id: "solid", label: "Solid", hint: "Filled card matching the theme" },
  { id: "transparent", label: "Transparent", hint: "Text floats on the frame" },
  { id: "outlined", label: "Outlined", hint: "Stroked text, no card" },
  // v0.30 (Phase 1) — new "framed" mode. Bone fill + 2px ink
  // border, theme-independent. Used by the `sticker-tilt` preset
  // and surfaced here so users can opt any other preset into the
  // sticker look from the dropdown.
  { id: "framed", label: "Framed", hint: "Bone card with ink border (sticker-like)" },
]);

export const CAPTION_TEXT_TRANSFORMS = Object.freeze([
  { id: "none", label: "Sentence case" },
  { id: "uppercase", label: "UPPERCASE" },
]);

export const CAPTION_WORD_REVEALS = Object.freeze([
  { id: "fade", label: "Fade", hint: "Soft per-word opacity rise" },
  { id: "slam", label: "Slam", hint: "Hard scale-down + fade" },
  { id: "typewriter", label: "Typewriter", hint: "Per-character reveal" },
  { id: "instant", label: "Instant", hint: "All words appear at once" },
]);

export const CAPTION_EMPHASIS_STYLES = Object.freeze([
  { id: "underline", label: "Underline", hint: "Accent-color bar under the word" },
  { id: "highlight", label: "Highlight", hint: "Accent-color block behind the word" },
  { id: "color-swap", label: "Color swap", hint: "Word changes to the accent color" },
  { id: "none", label: "None", hint: "No emphasis treatment" },
]);

export const CAPTION_VERTICAL_ANCHORS = Object.freeze([
  { id: "top", label: "Top", hint: "12% from top" },
  { id: "middle", label: "Middle", hint: "Vertically centered" },
  { id: "lower-third", label: "Lower third", hint: "64% from top" },
  { id: "lower", label: "Lower", hint: "78% from top — closer to the edge" },
  // v0.25 (Phase 13) — bottom-anchor option exposed to the per-scene
  // override picker (SceneCaptionTweakPanel). The lower-third group
  // of presets uses this as default; surfacing it here lets users
  // override per-scene on presets that don't (e.g. flip a single
  // hero scene of letterbox-hero to bottom-anchor without changing
  // the whole piece's preset).
  {
    id: "bottom",
    label: "Bottom",
    hint: "Block bottom pinned at 95% — grows upward, never overflows",
  },
]);

// ── v0.30 (Phase 2) — preset groups for the Caption Studio picker ──
//
// Buckets the 13 presets into five intent-led groups. The Phase 2
// CaptionStudioPanel renders one labeled row per group instead of one
// long flat list of buttons, so the picker scans in seconds even as
// the catalog grows. Group ordering and member ordering both surface
// in the UI verbatim — declaration order = render order.
//
// Why the constant lives here (rather than hardcoded in the panel):
//   - Single source of truth: Phase 3 wants AI script-tone → preset
//     suggestions, and "suggest a preset from the hooks bucket" is
//     a natural unit. Encoding the buckets in shared data means the
//     planner module can import the same list without dragging the
//     React component into the prompt pipeline.
//   - Adding a new preset later means appending its id to one
//     existing group (or adding a new group), not editing two
//     places.
//
// Membership rules of thumb (not enforced, but consistent with
// every preset's design intent comment in CAPTION_TEMPLATES above):
//   - standard:   neutral, daily-driver captions; no opinionated
//                 emphasis or layout
//   - hooks:      first-3-second open frames; loud, can't-miss type
//   - emphasis:   the emphasis treatment IS the design (drop word,
//                 karaoke active-word)
//   - decorative: caption reads as a separate object on top of the
//                 video (sticker, badge, stamp)
//   - editorial:  narrative-POV / italic-serif voice-over styles
//
// Every preset id appearing in CAPTION_TEMPLATES MUST appear in
// exactly one group; the panel's group renderer asserts coverage
// at render time and lists orphans inline (visible in dev), but
// shouldn't ever fire in production builds. Re-running the spec
// after adding a preset: add it to the appropriate group below.
export const CAPTION_TEMPLATE_GROUPS = Object.freeze([
  {
    id: "standard",
    label: "Standard",
    memberIds: ["broadcast-tight", "cinematic", "minimal"],
  },
  {
    id: "hooks",
    label: "Hooks",
    memberIds: [
      "letterbox-hero",
      "bold-lower-third",
      "top-hook",
      "hormozi-bold",
      "center-hero",
    ],
  },
  {
    id: "emphasis",
    label: "Emphasis",
    memberIds: ["word-stack", "karaoke-pop"],
  },
  {
    id: "decorative",
    label: "Decorative",
    memberIds: ["sticker-tilt"],
  },
  {
    id: "editorial",
    label: "Editorial",
    memberIds: ["storyteller-serif", "storyteller-brand"],
  },
]);
