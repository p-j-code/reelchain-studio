// tests/v28_0vEditorialStampInk.smoke.mjs
//
// v0.28.0-v — Editorial-look stamp-reveal: 80% ink wrapper.
//
// THE PROBLEM:
//
//   v0.28.0-u shipped with editorial-look stamp-reveal panes
//   painted as solid #000 (the .pane base background), while
//   poster-look panes painted at 80% gold over master and dark-
//   frame at 80% ink over master. In split layouts where editorial
//   sat next to poster (user-reported scene 3: split_vertical with
//   LONG CHAIN editorial on the left, 14" COLLAR poster on the
//   right), the asymmetric paint read as a layout bug — the eye
//   expected matching transparency on both sides of the bordered
//   text marks.
//
//   The user submitted a screenshot and asked: "why both are not
//   same transparent like 80 80?"
//
// THE FIX (per user direction):
//
//   Editorial stamp-reveal now paints an 80% ink wrapper
//   (rgba(10,10,10,0.8) fallback + color-mix ink) so master
//   shows through at 20% — the same "panel over master" feel as
//   poster + dark-frame, in a colour that matches the editorial
//   mood (ink, not gold).
//
//   This required two coordinated CSS changes:
//
//     1. The pane-transparent rule extended its selector list
//        with `.pane[data-anim-id="stamp-reveal"]:not([data-look])`
//        so editorial-look panes (which carry no data-look
//        attribute because the renderer omits the attribute when
//        the resolved look equals the card's defaultLook, and
//        stamp-reveal's defaultLook is "editorial") become
//        transparent. Without this, the .pane base #000 covers
//        master and the 80% wrapper has nothing to mix with.
//
//     2. A new rule
//          [data-anim-id="stamp-reveal"]:not([data-look]) .anim-stamp
//        paints the 80% ink wrapper. Cascade: rgba(10,10,10,0.8)
//        first as the safe fallback, color-mix(in srgb, ink 80%,
//        transparent) second to override when the parser supports
//        color-mix. Specificity (0,0,1,0) matches the base
//        `[data-anim-id="stamp-reveal"] .anim-stamp` rule (which
//        sets background:transparent for ALL stamp panes); source
//        order wins so this rule's paint takes effect for editorial.
//        Poster + dark-frame have higher specificity (0,0,2,0 —
//        two attribute selectors) and continue to override.
//
//   And RENDERER_VERSION bumped 1 → 2 so users on v0.28.0-u
//   caches get fresh assembled HTML on next AssembleStep visit.
//
// What this smoke pins:
//
//   1. Pane-transparent rule includes the :not([data-look])
//      selector alongside the poster / dark-frame selectors.
//   2. New `.anim-stamp` paint rule for editorial exists.
//   3. Cascade order: rgba precedes color-mix in source.
//   4. Cascade rule appears AFTER the base
//      `[data-anim-id="stamp-reveal"] .anim-stamp` rule (so
//      source-order wins for equal-specificity).
//   5. Poster + dark-frame paint rules unchanged (byte-identical
//      under their selectors).
//   6. RENDERER_VERSION is 2.
//   7. Compile check: a v28 piece with editorial stamp-reveal in
//      its inlined CSS contains the new rule and rgba fallback.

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
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected to contain ${JSON.stringify(needle).slice(0, 200)}`,
    );
}

const libSrc = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);

// ── 1. Pane-transparent rule includes :not([data-look]) ─────────

assertContains(
  "v0.28.0-v: pane-transparent rule selector list includes :not([data-look])",
  libSrc,
  '.pane[data-anim-id="stamp-reveal"][data-look="poster"],\n.pane[data-anim-id="stamp-reveal"][data-look="dark-frame"],\n.pane[data-anim-id="stamp-reveal"]:not([data-look]) {\n  background: transparent;\n}',
);

// ── 2. New :not([data-look]) .anim-stamp paint rule ─────────────

assertContains(
  "v0.28.0-v: editorial .anim-stamp wrapper has rgba ink fallback",
  libSrc,
  '[data-anim-id="stamp-reveal"]:not([data-look]) .anim-stamp {\n  background: rgba(10, 10, 10, 0.8);',
);
assertContains(
  "v0.28.0-v: editorial .anim-stamp wrapper has color-mix ink",
  libSrc,
  '[data-anim-id="stamp-reveal"]:not([data-look]) .anim-stamp {\n  background: rgba(10, 10, 10, 0.8);\n  background: color-mix(in srgb, var(--ink, #111) 80%, transparent);\n}',
);

// ── 3. Cascade order: rgba before color-mix in source ───────────

{
  const blockStart = libSrc.indexOf(
    '[data-anim-id="stamp-reveal"]:not([data-look]) .anim-stamp {',
  );
  if (blockStart < 0) {
    fail(
      "v0.28.0-v cascade: editorial .anim-stamp opening not found",
    );
  } else {
    const block = libSrc.slice(blockStart, blockStart + 400);
    const rgbaIdx = block.indexOf("rgba(10, 10, 10, 0.8)");
    const colorMixIdx = block.indexOf(
      "color-mix(in srgb, var(--ink, #111) 80%, transparent)",
    );
    if (rgbaIdx > 0 && colorMixIdx > 0 && rgbaIdx < colorMixIdx) {
      pass(
        "v0.28.0-v cascade: rgba ink precedes color-mix ink in source order",
      );
    } else {
      fail(
        `v0.28.0-v cascade: order wrong (rgba=${rgbaIdx}, color-mix=${colorMixIdx})`,
      );
    }
  }
}

// ── 4. Source-order: editorial paint AFTER base rule ────────────

{
  // The base rule [data-anim-id="stamp-reveal"] .anim-stamp { ... }
  // sets background:transparent. Equal specificity to our new
  // :not([data-look]) rule, so the source order matters.
  const baseIdx = libSrc.indexOf(
    '[data-anim-id="stamp-reveal"] .anim-stamp {',
  );
  const editorialIdx = libSrc.indexOf(
    '[data-anim-id="stamp-reveal"]:not([data-look]) .anim-stamp {',
  );
  if (baseIdx > 0 && editorialIdx > 0 && editorialIdx > baseIdx) {
    pass(
      "v0.28.0-v source order: editorial :not([data-look]) rule appears AFTER base rule (cascade wins for equal specificity)",
    );
  } else {
    fail(
      `v0.28.0-v source order wrong: base=${baseIdx}, editorial=${editorialIdx}`,
    );
  }
}

// ── 5. Poster + dark-frame rules unchanged ──────────────────────

assertContains(
  "v0.28.0-v: poster .anim-stamp paint rule still uses gold rgba + color-mix",
  libSrc,
  '[data-anim-id="stamp-reveal"][data-look="poster"] .anim-stamp {',
);
assertContains(
  "v0.28.0-v: dark-frame .anim-stamp paint rule still uses ink rgba + color-mix",
  libSrc,
  '[data-anim-id="stamp-reveal"][data-look="dark-frame"] .anim-stamp {\n  /* v0.28.0t — rgba fallback before color-mix.',
);
{
  const goldRgbaCount = (libSrc.match(/rgba\(232, 180, 27, 0\.8\)/g) ?? []).length;
  if (goldRgbaCount === 1) {
    pass("v0.28.0-v: gold rgba fallback count unchanged (1, in poster rule)");
  } else {
    fail(
      `v0.28.0-v: gold rgba fallback count expected 1, got ${goldRgbaCount}`,
    );
  }
}
{
  // ink rgba count expected: 4 = (a) dark-frame .anim-stamp,
  // (b) data-reveal dark-frame override, (c) pull-quote dark-frame
  // override, (d) the new editorial .anim-stamp rule.
  const inkRgbaCount = (libSrc.match(/rgba\(10, 10, 10, 0\.8\)/g) ?? []).length;
  if (inkRgbaCount === 4) {
    pass(
      "v0.28.0-v: ink rgba fallback count grew to 4 (was 3 in v0.28.0-t/u; new editorial rule added 1)",
    );
  } else {
    fail(
      `v0.28.0-v: ink rgba fallback count expected 4, got ${inkRgbaCount}`,
    );
  }
}

// ── 6. RENDERER_VERSION bumped to >= 2 ─────────────────────────

const rendererSrc = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
// v0.28.0-v bumped 1 → 2; later patches may bump further (v0.28.1
// bumped to 3 for the safety-net animation invalidation). Accept
// any value >= 2.
{
  const match = rendererSrc.match(/export const RENDERER_VERSION = (\d+);/);
  const ver = match ? parseInt(match[1], 10) : 0;
  if (ver >= 2) {
    pass(`v0.28.0-v: RENDERER_VERSION is ${ver} (>= 2)`);
  } else {
    fail(
      `v0.28.0-v: RENDERER_VERSION expected >= 2, got ${match?.[0] ?? "(no match)"}`,
    );
  }
}

// ── 7. Compile check via renderPieceHtml ────────────────────────

const renderer = await import(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts")
);
const { renderPieceHtml, RENDERER_VERSION } = renderer;

const piece = {
  id: "v0.28.0v-test",
  rendererFormatVersion: "v28",
  storyboard: {
    scenes: [
      {
        // Editorial-look stamp (mood unset → defaultLook → no data-look)
        id: "editorial",
        composition: "split_vertical",
        primary: {
          kind: "css_animation",
          cssAnimationId: "stamp-reveal",
          cssAnimationProps: { text: "LONG CHAIN" },
        },
        secondary: {
          kind: "css_animation",
          cssAnimationId: "stamp-reveal",
          cssAnimationProps: { text: "14 COLLAR" },
          cssAnimationLook: "poster",
        },
        durationSec: 3,
        mood: "editorial",
      },
    ],
  },
};

const ctx = {
  assetUrls: {},
  masterVideoUrl: "./footage.mp4",
  rendererFormatVersion: "v28",
  theme: {
    id: "gold-on-ink",
    name: "Gold on Ink",
    ink: "#0a0a0a",
    bone: "#faf7f0",
    accent: "#e8b41b",
    accentDeep: "#b8860b",
    accentGlow: "#ffd96b",
    captionText: "#0a0a0a",
    captionBg: "#faf7f0",
  },
  style: {
    id: "brutalist",
    displayFont: "Anton",
    bodyFont: "Manrope",
    monoFont: "JetBrains Mono",
    serifFont: "Fraunces",
  },
};

const html = renderPieceHtml(piece, ctx);

if (html.includes(`<!--rcrenderer:v${RENDERER_VERSION}-->`)) {
  pass(
    `renderer output contains v${RENDERER_VERSION} marker (cache invalidation will fire)`,
  );
} else {
  fail(
    `renderer output marker mismatch: RENDERER_VERSION=${RENDERER_VERSION}, html includes v${RENDERER_VERSION} marker = false`,
  );
}

assertContains(
  "renderer output: editorial pane-transparent rule reaches inlined CSS",
  html,
  '.pane[data-anim-id="stamp-reveal"]:not([data-look]) {',
);
assertContains(
  "renderer output: editorial 80% ink rgba fallback reaches inlined CSS",
  html,
  '[data-anim-id="stamp-reveal"]:not([data-look]) .anim-stamp {\n  background: rgba(10, 10, 10, 0.8);',
);
assertContains(
  "renderer output: editorial 80% ink color-mix reaches inlined CSS",
  html,
  '[data-anim-id="stamp-reveal"]:not([data-look]) .anim-stamp {\n  background: rgba(10, 10, 10, 0.8);\n  background: color-mix(in srgb, var(--ink, #111) 80%, transparent);\n}',
);

// Verify scene 3 markup specifically: primary pane (editorial) has
// NO data-look attribute; secondary pane (poster) has data-look=
// "poster". The :not([data-look]) selector targets the primary; the
// [data-look="poster"] selector targets the secondary.
{
  const headEnd = html.indexOf("</head>");
  const body = headEnd > 0 ? html.slice(headEnd) : html;
  const sceneMatch = body.match(/<section class="scene scene-1"[\s\S]*?<\/section>/);
  if (!sceneMatch) {
    fail("renderer output: scene 1 markup not found in body");
  } else {
    const scene = sceneMatch[0];
    const panes = [...scene.matchAll(/<div class="pane[^>]*>/g)].map(m => m[0]);
    const primary = panes[0] ?? "";
    const secondary = panes[1] ?? "";
    const primaryHasDataLook = primary.includes("data-look=");
    const secondaryHasPosterLook = secondary.includes('data-look="poster"');
    if (!primaryHasDataLook && secondaryHasPosterLook) {
      pass(
        "renderer output: scene primary (editorial) has NO data-look; secondary has data-look=\"poster\"",
      );
    } else {
      fail(
        `renderer output: pane attributes wrong. primary data-look = ${primaryHasDataLook}, secondary poster = ${secondaryHasPosterLook}`,
      );
    }
  }
}

// ── Summary ────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
