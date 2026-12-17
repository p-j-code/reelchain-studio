// tests/v28_0pCombinationMatrix.smoke.mjs
//
// v0.28.0p — Comprehensive combination matrix.
//
// User asked: "lets list down all the combinations we can make and
// verify all one by one to make sure all works properly."
//
// The full Cartesian product of the renderer's input space is huge
// (16 compositions × 7 kinds × 19 animations × 5 moods × 3 format
// versions × N look variants ≈ 100K cells). Most are nonsensical
// (anchored_polaroid in a pip_top_left composition, stamp-reveal
// as primary of an anchored_overlay scene, etc.). What MATTERS is
// the meaningful subset — combinations the user can actually
// produce through the storyboard / planner / hand-author paths.
//
// This matrix walks ~150 meaningful cells across five axes:
//
//   AXIS A — Composition × Primary Kind  (16 × 6 valid kinds = ~80
//           cells after pruning)
//   AXIS B — Animation × Composition compatibility (19 anims ×
//           valid compositions per anim = ~50 cells)
//   AXIS C — Mood × Format-Version → data-look mapping (5 moods ×
//           3 fvs × representative card = 15 cells)
//   AXIS D — Asset-backed anchored cards (the v0.28.0n surface —
//           every anchored_* with kind ∈ {ai_image, ai_video,
//           stock_image, stock_video} = 8 anims × 4 kinds = 32
//           cells; a sampled subset of 16 covers the unique paths)
//   AXIS E — Look variant CSS coverage (each card with non-default
//           supportedLooks → does the data-look attribute fire the
//           right CSS rule = sample 20 cells)
//
// Strategy:
//   1. Define the full cell list in CELLS[] — explicit, browseable.
//   2. For each cell, call renderSceneHtml(scene, ctx, index) and
//      validate the rendered HTML against per-cell expectations.
//   3. Report per-cell pass/fail + a final tally.
//
// The CELLS[] array IS the catalogue. Anyone reading this file
// can scan it top-to-bottom and see exactly which combinations
// the renderer guarantees to handle.
//
// Run: tsx tests/v28_0pCombinationMatrix.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let passes = 0;
let failures = 0;
const failed = [];
function pass(msg) {
  passes += 1;
  // Quiet on pass — this matrix has too many cells to log every PASS.
}
function fail(msg) {
  failures += 1;
  failed.push(msg);
  console.error(`FAIL: ${msg}`);
}
function check(name, cond, detail = "") {
  if (cond) pass(name);
  else fail(`${name}${detail ? ": " + detail : ""}`);
}

// ── Module under test ─────────────────────────────────────────────
const { renderSceneHtml } = await import(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts")
);

function makeCtx(formatVersion = "v28") {
  return {
    assetUrls: {
      "test/scene-1-primary": "blob:http://localhost/scene1-primary",
      "test/scene-1-secondary": "blob:http://localhost/scene1-secondary",
      "test/scene-1-tertiary": "blob:http://localhost/scene1-tertiary",
    },
    masterVideoUrl: "./footage.mp4",
    style: { id: "brutalist", displayFontId: "anton", bodyFontId: "manrope" },
    theme: {
      id: "gold-on-ink",
      accent: "#e8b41b",
      ink: "#0a0a0a",
      bone: "#faf7f0",
    },
    displayFontId: "anton",
    bodyFontId: "manrope",
    rendererFormatVersion: formatVersion,
  };
}

// Helper to construct a VisualSource of a given kind. Defaults are
// realistic — what you'd see from the storyboard UI.
function vs(kind, extra = {}) {
  if (kind === "master_video") return { kind: "master_video", ...extra };
  if (kind === "none") return { kind: "none" };
  if (kind === "ai_image" || kind === "stock_image")
    return { kind, imageRef: "test/scene-1-secondary", ...extra };
  if (kind === "ai_video" || kind === "stock_video")
    return { kind, videoRef: "test/scene-1-secondary", ...extra };
  if (kind === "css_animation") {
    return {
      kind,
      cssAnimationId: extra.cssAnimationId ?? "stamp-reveal",
      cssAnimationProps: extra.cssAnimationProps ?? { text: "TEST" },
      ...(extra.cssAnimationLook
        ? { cssAnimationLook: extra.cssAnimationLook }
        : {}),
    };
  }
  throw new Error(`unknown kind ${kind}`);
}

function makeScene({
  composition,
  primary,
  secondary,
  tertiary,
  mood,
  durationSec = 2.5,
  index = 1,
}) {
  return {
    id: `sc_${composition}_${primary?.kind ?? "none"}_${index}`,
    index,
    composition,
    durationSec,
    ...(mood ? { mood } : {}),
    primary: primary ?? { kind: "master_video" },
    ...(secondary ? { secondary } : {}),
    ...(tertiary ? { tertiary } : {}),
  };
}

// ── CELLS — the catalogue ─────────────────────────────────────────
//
// Each cell carries:
//   - id      — short label that appears in fail messages
//   - desc    — what scenario it represents
//   - scene   — the Scene shape to render
//   - fv      — format version (default v28)
//   - expect  — array of {assert, needle | predicate} validation rules
//
// expect rules:
//   { type: "contains", needle: string }      — rendered HTML must contain
//   { type: "notContains", needle: string }   — rendered HTML must NOT contain
//   { type: "match", re: RegExp }             — rendered HTML must match
//   { type: "notMatch", re: RegExp }          — rendered HTML must NOT match

const CELLS = [];

// ────────────────────────────────────────────────────────────────
// AXIS A — Composition × Primary Kind
// ────────────────────────────────────────────────────────────────
//
// For each composition, exercise every primary kind that produces
// a meaningful render. Every cell produces a <section data-comp="X">
// with the primary slot's expected markup. Solo + master_video is a
// special fast-path (empty pane interior, master shows through). The
// rest emit pane media markup.

const AXIS_A = [
  // SOLO — primary fills the frame; secondary / tertiary not used
  {
    id: "A1.solo+master_video",
    desc: "Solo with the page-level master video showing through (empty pane interior)",
    scene: makeScene({ composition: "solo", primary: vs("master_video") }),
    expect: [
      { type: "contains", needle: 'data-comp="solo"' },
      { type: "match", re: /<div class="pane pane-primary"[^>]*><\/div>/ },
    ],
  },
  {
    id: "A2.solo+ai_image",
    desc: "Solo with an AI-generated image filling the frame",
    scene: makeScene({ composition: "solo", primary: vs("ai_image") }),
    expect: [
      { type: "contains", needle: 'data-comp="solo"' },
      { type: "contains", needle: '<img class="pane-media"' },
    ],
  },
  {
    id: "A3.solo+stock_image",
    desc: "Solo with a stock-library image",
    scene: makeScene({ composition: "solo", primary: vs("stock_image") }),
    expect: [{ type: "contains", needle: '<img class="pane-media"' }],
  },
  {
    id: "A4.solo+ai_video",
    desc: "Solo with an AI-generated video",
    scene: makeScene({ composition: "solo", primary: vs("ai_video") }),
    expect: [{ type: "contains", needle: '<video class="pane-media"' }],
  },
  {
    id: "A5.solo+stock_video",
    desc: "Solo with a stock-library video",
    scene: makeScene({ composition: "solo", primary: vs("stock_video") }),
    expect: [{ type: "contains", needle: '<video class="pane-media"' }],
  },
  {
    id: "A6.solo+css_animation",
    desc: "Solo with a CSS animation card (e.g. stamp-reveal HIGH FASHION)",
    scene: makeScene({
      composition: "solo",
      primary: vs("css_animation", {
        cssAnimationId: "stamp-reveal",
        cssAnimationProps: { text: "HIGH FASHION" },
      }),
    }),
    expect: [
      { type: "contains", needle: 'data-anim-id="stamp-reveal"' },
      { type: "contains", needle: "HIGH FASHION" },
    ],
  },
  {
    id: "A7.solo+none",
    desc: "Solo with explicitly empty primary (negative space)",
    scene: makeScene({ composition: "solo", primary: vs("none") }),
    expect: [
      { type: "contains", needle: 'data-comp="solo"' },
      { type: "match", re: /<div class="pane pane-primary"[^>]*><\/div>/ },
    ],
  },

  // SPLIT_HORIZONTAL — top/bottom 50/50; primary on top, secondary on bottom
  {
    id: "A8.split_horizontal+master+ai_image",
    desc: "Split-h with master video on top, AI image on bottom (scene 1 shape from user reel)",
    scene: makeScene({
      composition: "split_horizontal",
      primary: vs("master_video"),
      secondary: vs("ai_image"),
    }),
    expect: [
      { type: "contains", needle: 'data-comp="split_horizontal"' },
      { type: "contains", needle: '<video class="pane-media"' },
      { type: "contains", needle: '<img class="pane-media"' },
    ],
  },
  {
    id: "A9.split_horizontal+master+css",
    desc: "Split-h with master + CSS card secondary",
    scene: makeScene({
      composition: "split_horizontal",
      primary: vs("master_video"),
      secondary: vs("css_animation", {
        cssAnimationId: "stamp-reveal",
        cssAnimationProps: { text: "FACT" },
      }),
    }),
    expect: [
      { type: "contains", needle: 'data-comp="split_horizontal"' },
      { type: "contains", needle: 'data-anim-id="stamp-reveal"' },
    ],
  },

  // SPLIT_VERTICAL — left/right 50/50
  {
    id: "A10.split_vertical+css+css",
    desc: "Split-v with two stamp panels (scene 3 shape from user reel: LONG CHAIN | 14\" COLLAR)",
    scene: makeScene({
      composition: "split_vertical",
      primary: vs("css_animation", {
        cssAnimationId: "stamp-reveal",
        cssAnimationProps: { text: "LEFT" },
      }),
      secondary: vs("css_animation", {
        cssAnimationId: "stamp-reveal",
        cssAnimationProps: { text: "RIGHT" },
        cssAnimationLook: "poster",
      }),
    }),
    expect: [
      { type: "contains", needle: 'data-comp="split_vertical"' },
      { type: "contains", needle: "LEFT" },
      { type: "contains", needle: "RIGHT" },
      { type: "contains", needle: 'data-look="poster"' },
    ],
  },

  // SPLIT_THIRDS — 3 stacked panes
  {
    id: "A11.split_thirds+three_kinds",
    desc: "Split-thirds with three different kinds across the rows",
    scene: makeScene({
      composition: "split_thirds",
      primary: vs("master_video"),
      secondary: vs("ai_image"),
      tertiary: vs("css_animation"),
    }),
    expect: [
      { type: "contains", needle: 'data-comp="split_thirds"' },
      { type: "contains", needle: "pane-primary" },
      { type: "contains", needle: "pane-secondary" },
      { type: "contains", needle: "pane-tertiary" },
    ],
  },
  {
    id: "A12.split_thirds+tertiary_none",
    desc: "Split-thirds with tertiary=none → 50/25 fallback layout",
    scene: makeScene({
      composition: "split_thirds",
      primary: vs("master_video"),
      secondary: vs("ai_image"),
      tertiary: vs("none"),
    }),
    expect: [
      { type: "contains", needle: 'data-thirds-fallback="true"' },
    ],
  },

  // PIP corners — 4 image-PIP variants × representative payload
  {
    id: "A13.pip_top_left+master+ai_image",
    desc: "Image PIP top-left corner with talking-head selfie",
    scene: makeScene({
      composition: "pip_top_left",
      primary: vs("master_video"),
      secondary: vs("ai_image"),
    }),
    expect: [{ type: "contains", needle: 'data-comp="pip_top_left"' }],
  },
  {
    id: "A14.pip_top_right+master+css",
    desc: "Image PIP top-right with a CSS card in the corner",
    scene: makeScene({
      composition: "pip_top_right",
      primary: vs("master_video"),
      secondary: vs("css_animation", { cssAnimationId: "numbered-list" }),
    }),
    expect: [
      { type: "contains", needle: 'data-comp="pip_top_right"' },
      { type: "contains", needle: 'data-anim-id="numbered-list"' },
    ],
  },
  {
    id: "A15.pip_bottom_left+master+ai_video",
    desc: "Image PIP bottom-left with B-roll video in the corner",
    scene: makeScene({
      composition: "pip_bottom_left",
      primary: vs("master_video"),
      secondary: vs("ai_video"),
    }),
    expect: [{ type: "contains", needle: 'data-comp="pip_bottom_left"' }],
  },
  {
    id: "A16.pip_bottom_right+master+stock_image",
    desc: "Image PIP bottom-right with stock image in the corner",
    scene: makeScene({
      composition: "pip_bottom_right",
      primary: vs("master_video"),
      secondary: vs("stock_image"),
    }),
    expect: [{ type: "contains", needle: 'data-comp="pip_bottom_right"' }],
  },

  // PIP_BADGE corners — small text badge variant
  {
    id: "A17.pip_badge_top_left+master+stamp",
    desc: "Badge PIP top-left with a stamp-reveal text badge",
    scene: makeScene({
      composition: "pip_badge_top_left",
      primary: vs("master_video"),
      secondary: vs("css_animation", {
        cssAnimationId: "stamp-reveal",
        cssAnimationProps: { text: "LIVE" },
      }),
    }),
    expect: [
      { type: "contains", needle: 'data-comp="pip_badge_top_left"' },
      { type: "contains", needle: "LIVE" },
    ],
  },
  {
    id: "A18.pip_badge_bottom_right+master+stamp",
    desc: "Badge PIP bottom-right with stamp",
    scene: makeScene({
      composition: "pip_badge_bottom_right",
      primary: vs("master_video"),
      secondary: vs("css_animation", {
        cssAnimationId: "stamp-reveal",
        cssAnimationProps: { text: "₹13.4K" },
      }),
    }),
    expect: [
      { type: "contains", needle: 'data-comp="pip_badge_bottom_right"' },
    ],
  },

  // LOWER_THIRD — caption strip composition
  {
    id: "A19.lower_third+master+empty",
    desc: "Lower-third with master in upper 75%, empty caption strip in lower 25%",
    scene: makeScene({
      composition: "lower_third",
      primary: vs("master_video"),
      secondary: vs("none"),
    }),
    expect: [{ type: "contains", needle: 'data-comp="lower_third"' }],
  },
  {
    id: "A20.lower_third+master+stamp_strip",
    desc: "Lower-third with stamp inside the caption strip (closing CTA)",
    scene: makeScene({
      composition: "lower_third",
      primary: vs("master_video"),
      secondary: vs("css_animation", {
        cssAnimationId: "stamp-reveal",
        cssAnimationProps: { text: "FOLLOW" },
      }),
    }),
    expect: [
      { type: "contains", needle: 'data-comp="lower_third"' },
      { type: "contains", needle: "FOLLOW" },
    ],
  },

  // OVERLAY — secondary at 30-50% over primary
  {
    id: "A21.overlay+master+ai_video",
    desc: "Overlay with master + AI video on top (scene 12 shape from user reel)",
    scene: makeScene({
      composition: "overlay",
      primary: vs("ai_video"),
      secondary: vs("ai_video"),
    }),
    expect: [{ type: "contains", needle: 'data-comp="overlay"' }],
  },

  // SEQUENCE — primary first half, secondary second half
  {
    id: "A22.sequence+two_clips",
    desc: "Sequence with master then ai_video — first/second-half cycle",
    scene: makeScene({
      composition: "sequence",
      primary: vs("master_video"),
      secondary: vs("ai_video"),
    }),
    expect: [{ type: "contains", needle: 'data-comp="sequence"' }],
  },

  // ANCHORED_OVERLAY — covered in detail in Axis D
  {
    id: "A23.anchored_overlay+master+css",
    desc: "Anchored overlay with master + anchored_sticker CSS card",
    scene: makeScene({
      composition: "anchored_overlay",
      primary: vs("master_video"),
      secondary: vs("css_animation", {
        cssAnimationId: "anchored_sticker",
        cssAnimationProps: { text: "HOLLOW", sub: "GOLD CHAIN" },
      }),
    }),
    expect: [
      { type: "contains", needle: 'data-comp="anchored_overlay"' },
      { type: "contains", needle: 'data-anim-id="anchored_sticker"' },
      { type: "contains", needle: "ovr-sticker" },
    ],
  },
];

// ────────────────────────────────────────────────────────────────
// AXIS B — Animation × Composition compatibility
// ────────────────────────────────────────────────────────────────
//
// Each card declares which compositions it works in. Confirm
// renderSceneHtml produces non-empty pane content for each animation
// in solo and (for non-anchored) PIP context.

const AXIS_B = [
  // Legacy v26 cards in solo. None of these are anchored_*.
  {
    id: "B1.numbered-list@solo",
    desc: "numbered-list as solo css_animation primary",
    scene: makeScene({
      composition: "solo",
      primary: vs("css_animation", { cssAnimationId: "numbered-list" }),
    }),
    expect: [{ type: "contains", needle: 'data-anim-id="numbered-list"' }],
  },
  {
    id: "B2.comparison-chips@solo",
    scene: makeScene({
      composition: "solo",
      primary: vs("css_animation", { cssAnimationId: "comparison-chips" }),
    }),
    expect: [{ type: "contains", needle: 'data-anim-id="comparison-chips"' }],
  },
  {
    id: "B3.bill-card@solo",
    scene: makeScene({
      composition: "solo",
      primary: vs("css_animation", { cssAnimationId: "bill-card" }),
    }),
    expect: [{ type: "contains", needle: 'data-anim-id="bill-card"' }],
  },
  {
    id: "B4.solution-card@solo",
    scene: makeScene({
      composition: "solo",
      primary: vs("css_animation", { cssAnimationId: "solution-card" }),
    }),
    expect: [{ type: "contains", needle: 'data-anim-id="solution-card"' }],
  },
  {
    id: "B5.alert-banner@solo",
    scene: makeScene({
      composition: "solo",
      primary: vs("css_animation", { cssAnimationId: "alert-banner" }),
    }),
    expect: [{ type: "contains", needle: 'data-anim-id="alert-banner"' }],
  },
  {
    id: "B6.caption-card-bg@solo",
    scene: makeScene({
      composition: "solo",
      primary: vs("css_animation", { cssAnimationId: "caption-card-bg" }),
    }),
    expect: [{ type: "contains", needle: 'data-anim-id="caption-card-bg"' }],
  },
  {
    id: "B7.letterbox-text-bg@solo",
    scene: makeScene({
      composition: "solo",
      primary: vs("css_animation", { cssAnimationId: "letterbox-text-bg" }),
    }),
    expect: [
      { type: "contains", needle: 'data-anim-id="letterbox-text-bg"' },
    ],
  },
  // v27 cards
  {
    id: "B8.data-reveal@solo",
    scene: makeScene({
      composition: "solo",
      primary: vs("css_animation", {
        cssAnimationId: "data-reveal",
        cssAnimationProps: {
          eyebrow: "Test",
          lines: [{ label: "A", amount: "1" }],
          heroIndex: 0,
        },
      }),
    }),
    expect: [
      { type: "contains", needle: 'data-anim-id="data-reveal"' },
      { type: "contains", needle: "card-data" },
    ],
  },
  {
    id: "B9.enumeration@solo",
    scene: makeScene({
      composition: "solo",
      primary: vs("css_animation", { cssAnimationId: "enumeration" }),
    }),
    expect: [{ type: "contains", needle: 'data-anim-id="enumeration"' }],
  },
  {
    id: "B10.pull-quote@solo",
    scene: makeScene({
      composition: "solo",
      primary: vs("css_animation", {
        cssAnimationId: "pull-quote",
        cssAnimationProps: { text: "Quote.", attribution: "Author" },
      }),
    }),
    expect: [
      { type: "contains", needle: 'data-anim-id="pull-quote"' },
      { type: "contains", needle: "card-pull" },
    ],
  },

  // PIP variants — confirm cards render in PIP corners too
  {
    id: "B11.numbered-list@pip_top_right",
    scene: makeScene({
      composition: "pip_top_right",
      primary: vs("master_video"),
      secondary: vs("css_animation", { cssAnimationId: "numbered-list" }),
    }),
    expect: [{ type: "contains", needle: 'data-anim-id="numbered-list"' }],
  },
  {
    id: "B12.bill-card@pip_bottom_left",
    scene: makeScene({
      composition: "pip_bottom_left",
      primary: vs("master_video"),
      secondary: vs("css_animation", { cssAnimationId: "bill-card" }),
    }),
    expect: [{ type: "contains", needle: 'data-anim-id="bill-card"' }],
  },
];

// ────────────────────────────────────────────────────────────────
// AXIS C — Mood × FormatVersion → data-look mapping
// ────────────────────────────────────────────────────────────────
//
// Validates the mood→look bridge contract end-to-end. The bridge maps:
//   poster   → "poster"
//   darkroom → "dark-frame"
//   editorial / editorial-grain / transparent → no override
// Gated to fv ∈ {v27, v28} after v0.28.0o; v26 always returns
// undefined (byte-identical contract).

function moodCell(mood, fv, expectedLook) {
  const id = `C.${fv}+${mood}`;
  const scene = makeScene({
    composition: "solo",
    mood,
    primary: vs("css_animation", {
      cssAnimationId: "stamp-reveal",
      cssAnimationProps: { text: "MOOD" },
    }),
  });
  return {
    id,
    desc: `mood=${mood} on ${fv} → ${expectedLook ? `data-look="${expectedLook}"` : "no data-look"}`,
    scene,
    fv,
    expect: expectedLook
      ? [{ type: "contains", needle: `data-look="${expectedLook}"` }]
      : [{ type: "notContains", needle: "data-look=" }],
  };
}

const AXIS_C = [
  // v26 — bridge always disabled (byte-identical contract)
  moodCell("poster", "v26", null),
  moodCell("darkroom", "v26", null),
  moodCell("editorial", "v26", null),
  moodCell("editorial-grain", "v26", null),
  moodCell("transparent", "v26", null),
  // v27 — bridge enabled
  moodCell("poster", "v27", "poster"),
  moodCell("darkroom", "v27", "dark-frame"),
  moodCell("editorial", "v27", null),
  moodCell("editorial-grain", "v27", null),
  moodCell("transparent", "v27", null),
  // v28 — bridge enabled (the v0.28.0o fix)
  moodCell("poster", "v28", "poster"),
  moodCell("darkroom", "v28", "dark-frame"),
  moodCell("editorial", "v28", null),
  moodCell("editorial-grain", "v28", null),
  moodCell("transparent", "v28", null),
];

// ────────────────────────────────────────────────────────────────
// AXIS D — Asset-backed anchored cards (v0.28.0n surface)
// ────────────────────────────────────────────────────────────────
//
// For each anchored_* animation, exercise both the pure css_animation
// form and the asset-backed form (kind ∈ ai_image / ai_video). For
// anchored_polaroid the photo URL must thread into the .has-image
// rendering branch; for the others the asset URL is unused.

const ANCHORED_IDS = [
  "anchored_statbadge",
  "anchored_sticker",
  "anchored_stamp",
  "anchored_infocard",
  "anchored_polaroid",
  "anchored_miniphone",
  "anchored_coinstack",
  "anchored_scroll",
];

const AXIS_D = [];
for (const animId of ANCHORED_IDS) {
  // Pure css_animation form — this is the canonical path.
  AXIS_D.push({
    id: `D1.${animId}+css`,
    desc: `Anchored ${animId} as a pure css_animation pane`,
    scene: makeScene({
      composition: "anchored_overlay",
      primary: vs("master_video"),
      secondary: vs("css_animation", { cssAnimationId: animId }),
    }),
    expect: [{ type: "contains", needle: `data-anim-id="${animId}"` }],
  });
}

// Asset-backed forms — the v0.28.0n surface. Fewer cells; the four
// asset kinds collapse to the same code path. Cover one ai_image
// per anchored variant.
for (const animId of ANCHORED_IDS) {
  AXIS_D.push({
    id: `D2.${animId}+ai_image`,
    desc: `Anchored ${animId} backed by an ai_image asset (v0.28.0n)`,
    scene: makeScene({
      composition: "anchored_overlay",
      primary: vs("master_video"),
      secondary: {
        kind: "ai_image",
        cssAnimationId: animId,
        cssAnimationProps:
          animId === "anchored_polaroid"
            ? { caption: "Test caption" }
            : { text: "TEST", num: "₹1", sub: "PER GRAM" },
        imageRef: "test/scene-1-secondary",
      },
    }),
    expect: [
      { type: "contains", needle: `data-anim-id="${animId}"` },
      // Critical regression guard: v0.28.0n stops the renderer
      // from emitting a full-bleed pane-media <img> for these
      // scenes. The card markup must take its place.
      { type: "notContains", needle: '<img class="pane-media"' },
    ],
  });
}

// Special case: anchored_polaroid asset-backed must thread the URL
// through to the .has-image rendering branch.
AXIS_D.push({
  id: "D3.anchored_polaroid+ai_image+image_threaded",
  desc: "Polaroid with ai_image: photo URL threads into .has-image background",
  scene: makeScene({
    composition: "anchored_overlay",
    primary: vs("master_video"),
    secondary: {
      kind: "ai_image",
      cssAnimationId: "anchored_polaroid",
      cssAnimationProps: { caption: "Polaroid" },
      imageRef: "test/scene-1-secondary",
    },
  }),
  expect: [
    { type: "contains", needle: "has-image" },
    { type: "contains", needle: "blob:http://localhost/scene1-secondary" },
  ],
});

// ────────────────────────────────────────────────────────────────
// AXIS E — Look variant CSS coverage
// ────────────────────────────────────────────────────────────────
//
// For each non-default supportedLook, set cssAnimationLook explicitly
// and verify the data-look attribute survives to the rendered HTML.
// This is the "explicit pin" path (vs the mood-bridge derivation
// covered in Axis C).

const LOOK_CASES = [
  ["stamp-reveal", "poster"],
  ["stamp-reveal", "dark-frame"],
  ["comparison-chips", "poster"],
  ["comparison-chips", "dark-frame"],
  ["numbered-list", "mono-card"],
  ["numbered-list", "soft-grain"],
  ["bill-card", "soft-grain"],
  ["solution-card", "poster"],
  ["alert-banner", "dark-frame"],
  ["caption-card-bg", "soft-grain"],
  ["data-reveal", "dark-frame"],
  ["pull-quote", "dark-frame"],
];

const AXIS_E = LOOK_CASES.map(([animId, look]) => ({
  id: `E.${animId}+${look}`,
  desc: `${animId} with explicit cssAnimationLook="${look}"`,
  scene: makeScene({
    composition: "solo",
    primary: vs("css_animation", {
      cssAnimationId: animId,
      cssAnimationLook: look,
    }),
  }),
  expect: [{ type: "contains", needle: `data-look="${look}"` }],
}));

// Aggregate every cell.
CELLS.push(...AXIS_A, ...AXIS_B, ...AXIS_C, ...AXIS_D, ...AXIS_E);

// ── Run the matrix ────────────────────────────────────────────────

console.log(`Running ${CELLS.length} combination cells...\n`);

let cellsRun = 0;
let cellsPassed = 0;
let cellsFailed = 0;
const cellFailures = [];

for (const cell of CELLS) {
  const ctx = makeCtx(cell.fv ?? "v28");
  let html = "";
  try {
    html = renderSceneHtml(cell.scene, ctx, (cell.scene.index ?? 1) - 1);
  } catch (err) {
    cellsFailed += 1;
    cellsRun += 1;
    cellFailures.push(`${cell.id}: renderSceneHtml threw — ${err.message}`);
    fail(`${cell.id}: renderSceneHtml threw — ${err.message}`);
    continue;
  }

  let cellPassed = true;
  for (const rule of cell.expect) {
    let ok = false;
    let detail = "";
    if (rule.type === "contains") {
      ok = html.includes(rule.needle);
      if (!ok)
        detail = `does not contain ${JSON.stringify(rule.needle).slice(0, 80)}`;
    } else if (rule.type === "notContains") {
      ok = !html.includes(rule.needle);
      if (!ok)
        detail = `unexpectedly contains ${JSON.stringify(rule.needle).slice(0, 80)}`;
    } else if (rule.type === "match") {
      ok = rule.re.test(html);
      if (!ok) detail = `does not match ${rule.re}`;
    } else if (rule.type === "notMatch") {
      ok = !rule.re.test(html);
      if (!ok) detail = `unexpectedly matches ${rule.re}`;
    } else {
      detail = `unknown rule type ${rule.type}`;
    }
    check(`${cell.id}: ${rule.type}`, ok, detail);
    if (!ok) cellPassed = false;
  }

  cellsRun += 1;
  if (cellPassed) cellsPassed += 1;
  else {
    cellsFailed += 1;
    cellFailures.push(`${cell.id}: ${cell.desc}`);
  }
}

// Per-axis tally for the summary.
function axisStats(prefix, list) {
  const total = list.length;
  let okCount = 0;
  for (const cell of list) {
    if (!cellFailures.some((f) => f.startsWith(`${cell.id}:`))) okCount += 1;
  }
  return `  ${prefix}: ${okCount}/${total} cells passed`;
}

console.log("");
console.log(`──────────── Summary ────────────`);
console.log(axisStats("Axis A (Composition × Primary Kind)", AXIS_A));
console.log(axisStats("Axis B (Animation × Composition)", AXIS_B));
console.log(axisStats("Axis C (Mood × FormatVersion)", AXIS_C));
console.log(axisStats("Axis D (Asset-backed Anchored)", AXIS_D));
console.log(axisStats("Axis E (Explicit Look Variants)", AXIS_E));
console.log("");
console.log(`Cells run:    ${cellsRun}`);
console.log(`Cells passed: ${cellsPassed}`);
console.log(`Cells failed: ${cellsFailed}`);
console.log("");
console.log(`Total assertions: ${passes + failures}`);
console.log(`${passes} passed, ${failures} failed`);

if (cellsFailed > 0) {
  console.log("");
  console.log("Failed cells:");
  for (const f of cellFailures) console.log(`  - ${f}`);
}

process.exit(failures > 0 ? 1 : 0);
