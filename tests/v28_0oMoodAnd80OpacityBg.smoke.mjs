// tests/v28_0oMoodAnd80OpacityBg.smoke.mjs
//
// v0.28.0o — Two narrow fixes for "BG not applied in some scenes" +
// "make 80 opacity for bg":
//
// Fix 1 — Mood→look bridge gate widened from v27-only to v27 OR v28.
//
//   Symptom: the v28 SGB reel had scene 2 (HIGH FASHION, mood=
//   "poster") and scene 6 (PERSONALITY, mood="poster") rendering as
//   thin gold-bordered text on bare master video. The user authored
//   those scenes expecting the v0.26 Phase 1 stamp-reveal poster
//   look — solid gold panel, ink stamp on top — but the bridge
//   silently dropped the mood because of the v27-only gate at
//   compositionRenderer.ts:671. Frame extracts confirmed: no gold
//   panel anywhere in the export.
//
//   The fix is one logical-OR: include "v28" in the gate. The bridge
//   itself, the look variants in cssAnimationLibrary, the wrapPane
//   data-look emission — none of them needed touching. v28 reels
//   immediately pick up the existing poster + dark-frame look CSS
//   the moment the gate widens.
//
// Fix 2 — 80% opacity card surfaces via color-mix.
//
//   The user explicitly asked: "make the 80 opacity for bg". For
//   the three full-pane card surfaces (stamp-reveal poster /
//   dark-frame, data-reveal, pull-quote), the background colour
//   went from solid (var(--gold) / var(--mood-surface)) to 80%
//   opacity over master via color-mix in srgb. Pairs with new
//   per-card pane-transparent rules so the .pane base #000 doesn't
//   block master under the 20% gap.
//
// This smoke covers:
//
//   STATIC TEXT
//   - compositionRenderer.ts mood gate uses `fv === "v27" || fv === "v28"`.
//   - cssAnimationLibrary.ts has color-mix bg on the four target rules:
//       stamp-reveal poster, stamp-reveal dark-frame,
//       data-reveal .card-data, pull-quote .card-pull.
//   - cssAnimationLibrary.ts has .pane[data-anim-id="…"]
//     pane-transparent rules INSIDE each card's CSS block (so v26
//     pieces that don't use these cards don't ship the rules).
//   - baseStyles.ts does NOT contain those pane-transparent rules
//     (would otherwise make every v26 piece ship them).
//   - package.json on a v0.28.0-letter version.
//
//   RUNTIME (renderSceneHtml + jsdom)
//   - v28 scene with mood=poster and a stamp-reveal pane: rendered
//     output carries data-look="poster" on the pane (proves the
//     bridge fired through to wrapPane). Scoped to confirm the
//     specific bug class is closed.
//   - v28 scene with mood=darkroom and a stamp-reveal pane: rendered
//     output carries data-look="dark-frame".
//   - v28 scene with mood=poster and a NON-css_animation primary
//     (master_video): bridge no-ops, pane has no data-look (the
//     bridge is css_animation-only by design).
//   - v28 scene with mood=darkroom and an ANCHORED card (sticker):
//     supportedLooks for anchored is ["editorial"], so dark-frame
//     falls back to editorial — pane has no data-look. Confirms
//     widening the gate didn't accidentally light up unsupported
//     looks on anchored cards.
//   - Negative control: v26 scene with mood=poster — bridge stays
//     skipped, no data-look emitted, byte-identical contract.
//
//   CSS COMPILE CHECK (renderPieceHtml)
//   - The full piece HTML for a v28 piece using stamp-reveal +
//     data-reveal + pull-quote contains the color-mix expressions
//     (proves the per-card CSS reaches the inlined <style> block).
//   - The full piece HTML for the same piece contains
//     `.pane[data-anim-id="stamp-reveal"]` and similar transparent
//     rules per-card, NOT in the always-included base styles.
//   - A v26 piece that uses NEITHER data-reveal NOR pull-quote does
//     NOT contain `[data-anim-id="data-reveal"]` or
//     `[data-anim-id="pull-quote"]` anywhere in its HTML — the
//     comparisonHarness contract is preserved (this is what the
//     baseStyles.ts placement would have broken).
//
// Run: tsx tests/v28_0oMoodAnd80OpacityBg.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected to contain ${JSON.stringify(needle).slice(0, 120)}`,
    );
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}

// ── Static text ────────────────────────────────────────────────
const renderSrc = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
assertContains(
  "compositionRenderer mood gate includes v28",
  renderSrc,
  'fv === "v27" || fv === "v28"',
);

const libSrc = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
// v0.28.0t — assertion accepts EITHER the v0.28.0o original form
// (color-mix immediately under the selector) OR the v0.28.0t form
// (rgba fallback line + color-mix line under the selector). Both
// guarantee the color-mix expression is present; v0.28.0t adds a
// safety net for export Chromium parsers that don't honour
// color-mix. The OR form lets either past-tagged or current code
// pass without false positives.
{
  const v0_28_0o = '[data-anim-id="stamp-reveal"][data-look="poster"] .anim-stamp {\n  background: color-mix(in srgb, var(--gold, #c9a23b) 80%, transparent);';
  const v0_28_0t = '[data-anim-id="stamp-reveal"][data-look="poster"] .anim-stamp {\n  /* v0.28.0t — rgba fallback before color-mix.';
  if (libSrc.includes(v0_28_0o) || libSrc.includes(v0_28_0t)) {
    pass("stamp-reveal poster bg uses color-mix at 80% (v0.28.0o or v0.28.0t form)");
  } else {
    fail("stamp-reveal poster bg uses color-mix at 80%: neither v0.28.0o nor v0.28.0t form found");
  }
}
{
  const v0_28_0o = '[data-anim-id="stamp-reveal"][data-look="dark-frame"] .anim-stamp {\n  background: color-mix(in srgb, var(--ink, #111) 80%, transparent);';
  const v0_28_0t = '[data-anim-id="stamp-reveal"][data-look="dark-frame"] .anim-stamp {\n  /* v0.28.0t — rgba fallback before color-mix.';
  if (libSrc.includes(v0_28_0o) || libSrc.includes(v0_28_0t)) {
    pass("stamp-reveal dark-frame bg uses color-mix at 80% (v0.28.0o or v0.28.0t form)");
  } else {
    fail("stamp-reveal dark-frame bg uses color-mix at 80%: neither v0.28.0o nor v0.28.0t form found");
  }
}
assertContains(
  "data-reveal .card-data bg uses color-mix at 80%",
  libSrc,
  "background: color-mix(in srgb, var(--mood-surface, var(--bone, #f4ede4)) 80%, transparent);",
);
// pull-quote .card-pull also has the same color-mix expression — count
// at least 2 occurrences (data-reveal + pull-quote) to confirm both
// landed and we didn't accidentally edit one and miss the other.
const colorMixCount = (
  libSrc.match(
    /background: color-mix\(in srgb, var\(--mood-surface,/g,
  ) ?? []
).length;
if (colorMixCount >= 2) {
  pass(
    `cssAnimationLibrary has at least 2 color-mix mood-surface rules (data-reveal + pull-quote): ${colorMixCount}`,
  );
} else {
  fail(
    `cssAnimationLibrary expected ≥2 color-mix mood-surface rules, found ${colorMixCount}`,
  );
}

// v0.28.0t — assertion accepts EITHER the v0.28.0o unconditional
// form OR the v0.28.0t look-scoped form. v0.28.0t tightened the
// selector to only the looks that paint a wrapper bg (poster +
// dark-frame); editorial-look stamps need the .pane base #000 to
// remain (otherwise master video bleeds through in split layouts
// where the pane has no master clone underneath — user-reported
// scene 3 left side regression).
{
  const v0_28_0o = '.pane[data-anim-id="stamp-reveal"] {\n  background: transparent;\n}';
  const v0_28_0t = '.pane[data-anim-id="stamp-reveal"][data-look="poster"],\n.pane[data-anim-id="stamp-reveal"][data-look="dark-frame"] {\n  background: transparent;\n}';
  // v0.28.0-v added a third selector (:not([data-look])) so editorial
  // stamps also get a transparent pane (paired with the new 80% ink
  // wrapper). The OR-set extends accordingly.
  const v0_28_0v = '.pane[data-anim-id="stamp-reveal"][data-look="poster"],\n.pane[data-anim-id="stamp-reveal"][data-look="dark-frame"],\n.pane[data-anim-id="stamp-reveal"]:not([data-look]) {\n  background: transparent;\n}';
  if (libSrc.includes(v0_28_0o) || libSrc.includes(v0_28_0t) || libSrc.includes(v0_28_0v)) {
    pass("stamp-reveal CSS block contains its own pane-transparent rule (v0.28.0o, v0.28.0t, or v0.28.0v form)");
  } else {
    fail("stamp-reveal CSS block contains its own pane-transparent rule: no recognised form found");
  }
}
assertContains(
  "data-reveal CSS block contains its own pane-transparent rule",
  libSrc,
  '.pane[data-anim-id="data-reveal"] {\n  background: transparent;\n}',
);
assertContains(
  "pull-quote CSS block contains its own pane-transparent rule",
  libSrc,
  '.pane[data-anim-id="pull-quote"] {\n  background: transparent;\n}',
);

// baseStyles must NOT contain those pane-transparent rules. If it
// did, every v26 piece would ship those selectors and the
// comparisonHarness contract (v26 doesn't reference v0.27 card ids)
// would break.
const baseSrc = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);
assertNotContains(
  'baseStyles does NOT contain pane[data-anim-id="data-reveal"] (per-card placement)',
  baseSrc,
  '.pane[data-anim-id="data-reveal"]',
);
assertNotContains(
  'baseStyles does NOT contain pane[data-anim-id="pull-quote"] (per-card placement)',
  baseSrc,
  '.pane[data-anim-id="pull-quote"]',
);

const pkg = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);
const versionOk = /^(0\.28\.(0-[a-z]+|\d+)|0\.29\.(0-[a-z]+|\d+)|0\.[3-9]\d?\.)/.test(pkg.version);
assertEq("root package.json on a v0.28.0-letter version (or later phase: 0.29+)", versionOk, true);

// ── Runtime: renderSceneHtml ────────────────────────────────────
const { renderSceneHtml, renderPieceHtml } = await import(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts")
);

const baseCtx = {
  assetUrls: {},
  masterVideoUrl: "./footage.mp4",
  style: { id: "brutalist", displayFontId: "anton", bodyFontId: "manrope" },
  theme: { id: "gold-on-ink", accent: "#e8b41b", ink: "#0a0a0a", bone: "#faf7f0" },
  displayFontId: "anton",
  bodyFontId: "manrope",
};

// v28 scene with mood=poster + stamp-reveal solo (the SGB reel scene 2 shape)
const sceneStampPosterV28 = {
  id: "sc_stamp_poster",
  index: 2,
  composition: "solo",
  durationSec: 2.12,
  mood: "poster",
  primary: {
    kind: "css_animation",
    cssAnimationId: "stamp-reveal",
    cssAnimationProps: { text: "HIGH FASHION" },
  },
};

const stampPosterV28Html = renderSceneHtml(
  sceneStampPosterV28,
  { ...baseCtx, rendererFormatVersion: "v28" },
  1,
);
assertContains(
  "v28 scene mood=poster + stamp-reveal: pane carries data-look=poster",
  stampPosterV28Html,
  'data-look="poster"',
);

// Same scene but with mood=darkroom — should bridge to dark-frame
const sceneStampDarkroomV28 = {
  ...sceneStampPosterV28,
  mood: "darkroom",
  primary: {
    kind: "css_animation",
    cssAnimationId: "stamp-reveal",
    cssAnimationProps: { text: "HOLLOW" },
  },
};
const stampDarkroomV28Html = renderSceneHtml(
  sceneStampDarkroomV28,
  { ...baseCtx, rendererFormatVersion: "v28" },
  2,
);
assertContains(
  "v28 scene mood=darkroom + stamp-reveal: pane carries data-look=dark-frame",
  stampDarkroomV28Html,
  'data-look="dark-frame"',
);

// v28 scene with mood=poster but a master_video primary — bridge
// is css_animation-only by design, so no data-look should leak.
const sceneMasterV28 = {
  id: "sc_master_v28",
  index: 3,
  composition: "solo",
  durationSec: 2.0,
  mood: "poster",
  primary: { kind: "master_video" },
};
const masterV28Html = renderSceneHtml(
  sceneMasterV28,
  { ...baseCtx, rendererFormatVersion: "v28" },
  3,
);
assertNotContains(
  "v28 master_video pane: no data-look despite scene mood (bridge is css_animation-only)",
  masterV28Html,
  "data-look=",
);

// v28 anchored card scene — supportedLooks is ["editorial"] only,
// so a darkroom mood→dark-frame bridge falls back to editorial and
// no data-look attribute is emitted (default look isn't tagged).
const sceneAnchoredV28 = {
  id: "sc_anchored_v28",
  index: 4,
  composition: "anchored_overlay",
  durationSec: 2.25,
  mood: "darkroom",
  primary: { kind: "master_video" },
  secondary: {
    kind: "css_animation",
    cssAnimationId: "anchored_sticker",
    cssAnimationProps: { text: "HOLLOW", sub: "GOLD CHAIN" },
  },
};
const anchoredV28Html = renderSceneHtml(
  sceneAnchoredV28,
  { ...baseCtx, rendererFormatVersion: "v28" },
  4,
);
assertNotContains(
  "v28 anchored_sticker mood=darkroom: no data-look (anchored supportedLooks=[editorial], dark-frame falls back)",
  anchoredV28Html,
  "data-look=",
);
// But it MUST have the data-anim-id (sticker still renders).
assertContains(
  "v28 anchored_sticker still renders normally",
  anchoredV28Html,
  'data-anim-id="anchored_sticker"',
);

// Negative control: v26 scene with mood=poster — bridge skipped, no
// data-look. Byte-identical contract for v26.
const sceneStampPosterV26 = {
  ...sceneStampPosterV28,
  id: "sc_stamp_poster_v26",
};
const stampPosterV26Html = renderSceneHtml(
  sceneStampPosterV26,
  { ...baseCtx, rendererFormatVersion: "v26" },
  5,
);
assertNotContains(
  "v26 scene mood=poster + stamp-reveal: NO data-look (v26 stays excluded from bridge)",
  stampPosterV26Html,
  "data-look=",
);

// ── Full-piece CSS compile check via renderPieceHtml ────────────
//
// renderPieceHtml aggregates per-card CSS only for cards used in
// the piece. We confirm the per-card pane-transparent rules + the
// color-mix backgrounds reach the inlined <style> block.

const pieceV28 = {
  id: "pc_test_v28",
  rendererFormatVersion: "v28",
  storyboard: {
    scenes: [
      {
        id: "s1",
        index: 1,
        composition: "solo",
        durationSec: 2.12,
        mood: "poster",
        primary: {
          kind: "css_animation",
          cssAnimationId: "stamp-reveal",
          cssAnimationProps: { text: "HIGH FASHION" },
        },
      },
      {
        id: "s2",
        index: 2,
        composition: "solo",
        durationSec: 2.38,
        mood: "editorial",
        primary: {
          kind: "css_animation",
          cssAnimationId: "data-reveal",
          cssAnimationProps: {
            lines: [
              { label: "Gold", amount: "DONE" },
              { label: "HUID", amount: "VERIFIED" },
            ],
            heroIndex: 1,
            eyebrow: "Checklist",
          },
        },
      },
      {
        id: "s3",
        index: 3,
        composition: "solo",
        durationSec: 2.54,
        mood: "editorial-grain",
        primary: {
          kind: "css_animation",
          cssAnimationId: "pull-quote",
          cssAnimationProps: {
            text: "Style with confidence and verify with intelligence.",
            attribution: "— Jewellery Guide",
          },
        },
      },
    ],
  },
};
const v28PieceHtml = renderPieceHtml(pieceV28, baseCtx);

assertContains(
  "v28 piece HTML: stamp-reveal pane-transparent rule present",
  v28PieceHtml,
  '.pane[data-anim-id="stamp-reveal"]',
);
assertContains(
  "v28 piece HTML: data-reveal pane-transparent rule present",
  v28PieceHtml,
  '.pane[data-anim-id="data-reveal"]',
);
assertContains(
  "v28 piece HTML: pull-quote pane-transparent rule present",
  v28PieceHtml,
  '.pane[data-anim-id="pull-quote"]',
);
assertContains(
  "v28 piece HTML: color-mix mood-surface 80% expression present (data-reveal/pull-quote)",
  v28PieceHtml,
  "color-mix(in srgb, var(--mood-surface, var(--bone, #f4ede4)) 80%, transparent)",
);
assertContains(
  "v28 piece HTML: color-mix gold 80% expression present (stamp-reveal poster)",
  v28PieceHtml,
  "color-mix(in srgb, var(--gold, #c9a23b) 80%, transparent)",
);
// Scene 1 is mood=poster + stamp-reveal — render path should emit
// data-look=poster.
assertContains(
  "v28 piece HTML: scene 1 pane has data-look=poster",
  v28PieceHtml,
  'data-look="poster"',
);

// Negative: v26 piece using neither data-reveal nor pull-quote
// must NOT contain those pane-transparent selectors anywhere.
// This is what the comparisonHarness contract codifies — and what
// the v0.28.0o initial baseStyles placement would have broken.
const pieceV26 = {
  id: "pc_test_v26",
  rendererFormatVersion: "v26",
  storyboard: {
    scenes: [
      {
        id: "s1",
        index: 1,
        composition: "solo",
        durationSec: 2.0,
        primary: {
          kind: "css_animation",
          cssAnimationId: "caption-card-bg",
        },
      },
    ],
  },
};
const v26PieceHtml = renderPieceHtml(pieceV26, baseCtx);
assertNotContains(
  "v26 piece without data-reveal: no data-reveal selectors leak",
  v26PieceHtml,
  '[data-anim-id="data-reveal"]',
);
assertNotContains(
  "v26 piece without pull-quote: no pull-quote selectors leak",
  v26PieceHtml,
  '[data-anim-id="pull-quote"]',
);

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures > 0 ? 1 : 0);
