// tests/v27_2MotionAndBrand.smoke.mjs
//
// v0.27.2 — guards the motion-arc + brand-alignment changes.
//
// What v0.27.2 ships:
//   1. Scene transition: 80ms → 400ms for v27 scenes only.
//      Scoped via `.scene[data-fv="v27"]` so v0.25.16's bug fix
//      (longer fade overlapping content animations) is preserved
//      for v26 pieces.
//   2. `hero-emphasize` keyframe (4% scale-up) declared globally;
//      cards opt in by tagging an element with .is-hero AND
//      declaring a composite animation: shorthand that lists
//      hero-emphasize alongside their existing entrance.
//   3. `--scene-emphasize-duration` inline style on every v27 scene,
//      computed as max(800ms, durationSec*1000 - 700ms).
//   4. Brand gold: --gold redefined to #D4AF37 inside .scene[data-fv="v27"]
//      cascade; v26 keeps its theme-source value.
//   5. --darkroom-teal token: #004643 (Cyprus Teal) declared at :root.
//
// What v0.27.2 does NOT ship (deliberate):
//   - forceAnimationStateAt boundary-window rework (export-path risk;
//     deferred to a focused phase)
//   - Per-card emphasize beyond hero-scale
//   - Theme-level gold change (would break v26 byte-identical
//     contract because colorThemes.js is shared with non-renderer
//     surfaces too).
//   - Mood machinery (Decision 3 still pending)
//
// Run with: node --experimental-strip-types tests/v27_2MotionAndBrand.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) { passes += 1; console.log(`PASS: ${msg}`); }
function fail(msg) { failures += 1; console.error(`FAIL: ${msg}`); }

const baseStylesPath = join(
  repoRoot,
  "packages/shared/src/render/baseStyles.ts",
);
const baseStylesSrc = readFileSync(baseStylesPath, "utf8");

const rendererPath = join(
  repoRoot,
  "packages/shared/src/render/compositionRenderer.ts",
);
const rendererSrc = readFileSync(rendererPath, "utf8");

const libPath = join(
  repoRoot,
  "packages/shared/src/render/cssAnimationLibrary.ts",
);
const libSrc = readFileSync(libPath, "utf8");

// ── (A) Scene transition — v26 stays 80ms; v27 gets 400ms ─────────

// The v0.25.16 80ms cross-fade on .scene must remain — removing it
// would break v26 pieces. The v0.27.2 400ms override on
// .scene[data-fv="v27"] adds onto it via cascade specificity.
//
// Look for the legacy unscoped rule first.
if (!/\.scene\s*\{[^}]*transition:\s*opacity\s*80ms/.test(baseStylesSrc)) {
  fail(
    "baseStyles.ts: legacy `.scene { transition: opacity 80ms ... }` rule missing — v26 pieces would lose their cross-fade",
  );
} else {
  pass("legacy .scene 80ms cross-fade preserved (v26 backwards compat)");
}

if (
  !/\.scene\[data-fv="v27"\]\s*\{[^}]*transition:\s*opacity\s*400ms/.test(
    baseStylesSrc,
  )
) {
  fail(
    "baseStyles.ts: v27 cross-fade override `.scene[data-fv=\"v27\"] { transition: opacity 400ms ... }` missing",
  );
} else {
  pass(".scene[data-fv=\"v27\"] declares 400ms cross-fade override");
}

// ── (B) hero-emphasize keyframe declared globally ────────────────

if (!/@keyframes hero-emphasize\s*\{/.test(baseStylesSrc)) {
  fail("baseStyles.ts: @keyframes hero-emphasize declaration missing");
} else {
  pass("@keyframes hero-emphasize declared");
}

// The keyframe must scale from 1 to 1.04. Both endpoints required —
// without `from` the animation reads as "snap to 1.04" (no ramp);
// without `to: 1.04` there's no end state.
if (
  !/@keyframes hero-emphasize\s*\{\s*from\s*\{[^}]*scale\(1\)/s.test(
    baseStylesSrc,
  )
) {
  fail("hero-emphasize from-state missing scale(1)");
} else {
  pass("hero-emphasize from-state ramps from scale(1)");
}
if (!/scale\(1\.04\)/.test(baseStylesSrc)) {
  fail("hero-emphasize to-state missing scale(1.04)");
} else {
  pass("hero-emphasize to-state ramps to scale(1.04)");
}

// ── (C) --scene-emphasize-duration piped from renderer ───────────

if (!rendererSrc.includes("--scene-emphasize-duration:")) {
  fail("compositionRenderer.ts does not emit --scene-emphasize-duration");
} else {
  pass("compositionRenderer.ts emits --scene-emphasize-duration inline");
}

// Formula check: max(800, dur*1000 - 700). v0.27.2 uses
// Math.max(800, Math.round(dur * 1000 - 700)).
if (
  !rendererSrc.includes("Math.max(800, Math.round(dur * 1000 - 700))")
) {
  fail(
    "compositionRenderer.ts emphasize formula missing or wrong (expected: Math.max(800, Math.round(dur * 1000 - 700)))",
  );
} else {
  pass("emphasize duration formula matches spec (max 800ms floor, 700ms reserved for enter+anticipate)");
}

// And the emphasize var must ONLY be emitted for v27 scenes — the
// v26 path shouldn't carry it (the keyframe is structurally inert
// without an .is-hero element, but emitting nothing is cleaner).
const inlineStyleBlock = rendererSrc.slice(
  rendererSrc.indexOf("const inlineStyle ="),
  rendererSrc.indexOf("return `<section"),
);
if (
  !inlineStyleBlock.includes('formatVersion === "v27"') ||
  !inlineStyleBlock.includes("--scene-emphasize-duration")
) {
  fail(
    "compositionRenderer.ts: inline-style branch on formatVersion missing or doesn't gate emphasize-duration on v27",
  );
} else {
  pass("inline --scene-emphasize-duration gated on formatVersion === \"v27\"");
}

// ── (D) Brand gold redefined inside v27 cascade ──────────────────

// The v0.27.2 contract: --gold and --accent are #D4AF37 inside
// .scene[data-fv="v27"], everywhere else they retain the theme's
// value. Test by looking for the cascade rule directly.
if (
  !/\.scene\[data-fv="v27"\]\s*\{[^}]*--gold:\s*#D4AF37/i.test(baseStylesSrc)
) {
  fail(
    "baseStyles.ts: .scene[data-fv=\"v27\"] does not redefine --gold to #D4AF37",
  );
} else {
  pass("v27 cascade redefines --gold: #D4AF37 (legacy brand gold)");
}
if (
  !/\.scene\[data-fv="v27"\]\s*\{[^}]*--accent:\s*#D4AF37/i.test(baseStylesSrc)
) {
  fail(
    "baseStyles.ts: .scene[data-fv=\"v27\"] does not redefine --accent to #D4AF37",
  );
} else {
  pass("v27 cascade redefines --accent: #D4AF37");
}

// ── (E) --darkroom-teal token ────────────────────────────────────

if (!/--darkroom-teal:\s*#004643/i.test(baseStylesSrc)) {
  fail(
    "baseStyles.ts: --darkroom-teal token not declared with #004643 (Cyprus Teal)",
  );
} else {
  pass("--darkroom-teal: #004643 declared (Cyprus Teal from marketing site)");
}

// ── (F) Cards that opt into hero-emphasize ──────────────────────

// data-reveal hero row should reference both card-data-row-in AND
// hero-emphasize in a multi-value animation: shorthand. v0.27.2
// adds the second animation alongside the first; both must be
// present for the row to enter AND grow.
const dataRevealHeroBlockIdx = libSrc.indexOf(
  '[data-anim-id="data-reveal"] .card-data-row.is-hero',
);
if (dataRevealHeroBlockIdx < 0) {
  fail("data-reveal .is-hero rule not found");
} else {
  const blockEnd = libSrc.indexOf("}", dataRevealHeroBlockIdx);
  const block = libSrc.slice(dataRevealHeroBlockIdx, blockEnd);
  if (!block.includes("card-data-row-in")) {
    fail(
      "data-reveal hero row: entrance animation `card-data-row-in` missing — hero would never become visible",
    );
  } else {
    pass("data-reveal hero row preserves card-data-row-in entrance");
  }
  if (!block.includes("hero-emphasize")) {
    fail(
      "data-reveal hero row: hero-emphasize composite animation missing",
    );
  } else {
    pass("data-reveal hero row composes hero-emphasize alongside entrance");
  }
}

// pull-quote text should carry .is-hero in render output AND the
// v27-scoped composite animation.
if (!libSrc.includes('class="card-pull-text is-hero"')) {
  fail(
    "pull-quote render: text element missing .is-hero class — wouldn't pick up hero-emphasize",
  );
} else {
  pass("pull-quote text element tagged .is-hero");
}
if (
  !libSrc.includes(
    '.scene[data-fv="v27"] [data-anim-id="pull-quote"] .card-pull-text.is-hero',
  )
) {
  fail(
    "pull-quote: v27-scoped composite animation rule missing — text-in + hero-emphasize wouldn't compose",
  );
} else {
  pass("pull-quote v27-scoped composite animation declared");
}

// ── (G) v0.25.16 invariant: no hero-emphasize on v26 elements ────

// Defence-in-depth: if anyone declares `.is-hero` outside a
// .scene[data-fv="v27"] selector, v26 pieces with stored .is-hero
// markup would suddenly start scaling. Check that every CSS
// reference to `.is-hero` in baseStyles.ts and the lib is either
// (a) a selector that includes .scene[data-fv="v27"], or
// (b) a sub-selector under a v27-scoped or per-card scope.
//
// Simplification for the smoke: assert that wherever an `animation:`
// shorthand mentions `hero-emphasize`, the surrounding selector
// either contains [data-fv="v27"] OR is inside a v27 block (the
// data-reveal case is .is-hero scoped to data-reveal, which is
// also fine because v26 cards' renders never emit the .is-hero
// class — confirmed by the v0.27.0 in-place redesigns).
//
// Easier: assert hero-emphasize never appears unconditionally on
// the bare class .is-hero (i.e. not as a nested selector).
const bareIsHeroPattern = /^\s*\.is-hero\s*\{/m;
if (bareIsHeroPattern.test(baseStylesSrc) || bareIsHeroPattern.test(libSrc)) {
  fail(
    "bare `.is-hero { ... }` selector found — would apply hero-emphasize to v26 elements without scope guard",
  );
} else {
  pass("no bare .is-hero CSS rule (v26 pieces stay un-emphasized)");
}

// ── Summary ──────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
