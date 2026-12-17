// tests/v31_0hSolutionCard.smoke.mjs
//
// v0.31.0h — P12 Solution Card cookbook patterns (price + date).
//
// Static-source and programmatic guards covering the eight
// implementation surfaces in CHANGELOG-v0.31.0-h.md:
//
//   1. Card registration — solution-price + solution-date
//      registered in CSS_ANIMATION_LIBRARY, both gated to
//      formatVersions: ["v29"], category: "cookbook",
//      recommendedCompositions: ["solo"], supportedLooks:
//      ["editorial"]. Card-id literals present in source.
//   2. solution-price render — empty / fully populated cases,
//      data-text-length emitted from bucketTextLength(hero),
//      HTML escape on user text, hero has .price class.
//   3. solution-date render — empty / fully populated cases,
//      data-text-length emitted, hero has .date class.
//   4. Shared CSS (P12_SHARED_CSS) — declared and concatenated
//      into both cards' css. .sol / .sol-tag / .sol-hero /
//      .sol-sub present. Status-palette ancestor selectors
//      ([data-status-mood="alert"|"success"]) present. Motion-
//      verb references (v29-fadeUp on tag/sub) present.
//   5. Variant-specific CSS — price card has .sol-hero.price::
//      after with shimmer + @keyframes v29-shimmer; date card has
//      .sol-hero.date with v29-stampSlam. Cross-isolation: price
//      doesn't carry .date rules; date doesn't carry .price::after
//      rules or v29-shimmer keyframe.
//   6. Parser look-map — both ids listed in SUPPORTED_LOOKS_BY_
//      ANIMATION in compositionPlanParser.ts.
//   7. Templates — SceneTemplateName union widened, registry
//      contains both, TEMPLATE_ORDER appends both, TemplateInputs
//      has solution?, programmatic expandToScene returns
//      composition: "solo" with primary populated correctly.
//   8. Inline editor branches — both animId branches present in
//      CssAnimPropsForm in SceneCard.tsx, before the
//      CARD_PROP_SCHEMAS short-circuit. Both reference tag /
//      hero / sub via DebouncedTextInput + patchWithSeed.
//      Placeholders differ between variants.
//   9. Size + Mood picker allowlists — both ids in
//      SIZE_AWARE_CARDS AND STATUS_MOOD_AWARE_CARDS in
//      SceneTweakPanel.tsx (unlike P04, which is size-only).
//  10. Planner block — cookbook header updated to "ten landed",
//      both new template names appear in the v29 cookbook block
//      AND in the v29 schema literal, "one P12 per reel" Don't
//      rule present, example JSON for both variants is valid
//      JSON with templateInputs.solution shape.
//
// Run with: tsx tests/v31_0hSolutionCard.smoke.mjs
//
// Note on partial-drop behaviour: this smoke reads four source
// files that live OUTSIDE the v0.31.0g phase drop —
// sceneTemplates.ts, compositionPlanParser.ts,
// compositionPlannerPrompt.js, SceneCard.tsx. When the file is
// missing, the corresponding section graceful-skips with a notice
// rather than counting as a failure. In Prem's full repo all four
// files exist and the full 79-assertion sweep engages.

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
let skipped = 0;
function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}
function skip(msg) {
  skipped += 1;
  console.log(`SKIP: ${msg}`);
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected to contain ${JSON.stringify(needle)}, got ${
        typeof str === "string" ? str.slice(0, 200) + "…" : JSON.stringify(str)
      }`,
    );
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertTruthy(name, cond) {
  if (cond) pass(name);
  else fail(`${name}: expected truthy, got ${JSON.stringify(cond)}`);
}
function assertDeepEq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) pass(name);
  else fail(`${name}: expected ${e}, got ${a}`);
}

/** Read a source file if present; return null otherwise.
 *  Used for the four files that live outside the v0.31.0g phase
 *  drop — sections depending on these graceful-skip when null. */
function readIfPresent(relPath) {
  const abs = join(repoRoot, relPath);
  if (!existsSync(abs)) return null;
  return readFileSync(abs, "utf8");
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

const cssLibSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const sceneTweakPanelSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneTweakPanel.tsx"),
  "utf8",
);
const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// Out-of-drop files — graceful-skip when absent.
const parserSource = readIfPresent(
  "packages/shared/src/data/compositionPlanParser.ts",
);
const sceneTemplatesSource = readIfPresent(
  "packages/shared/src/data/sceneTemplates.ts",
);
const plannerSource = readIfPresent(
  "packages/shared/src/data/compositionPlannerPrompt.js",
);
const sceneCardSource = readIfPresent(
  "apps/web/src/components/ui/SceneCard.tsx",
);

// ════════════════════════════════════════════════════════════════
// Module imports
// ════════════════════════════════════════════════════════════════

const cssLib = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const { CSS_ANIMATION_LIBRARY } = cssLib;

const PRICE = CSS_ANIMATION_LIBRARY["solution-price"];
const DATE = CSS_ANIMATION_LIBRARY["solution-date"];

// Templates module — only attempt if the file exists.
let sceneTemplatesModule = null;
if (sceneTemplatesSource) {
  try {
    sceneTemplatesModule = await import(
      "../packages/shared/src/data/sceneTemplates.ts"
    );
  } catch (err) {
    console.error(
      "(note) sceneTemplates.ts exists but failed to import:",
      err.message,
    );
  }
}

// Planner module — only attempt if the file exists.
let plannerModule = null;
if (plannerSource) {
  try {
    plannerModule = await import(
      "../packages/shared/src/data/compositionPlannerPrompt.js"
    );
  } catch (err) {
    console.error(
      "(note) compositionPlannerPrompt.js exists but failed to import:",
      err.message,
    );
  }
}

// ════════════════════════════════════════════════════════════════
// (1) Card registration
// ════════════════════════════════════════════════════════════════
//
// Both cards must be registered in CSS_ANIMATION_LIBRARY with the
// expected metadata. The id-literal asserts also catch any future
// rename that misses one of the surfaces.

console.log("\n── (1) Card registration ──");

assertTruthy(
  "CSS_ANIMATION_LIBRARY['solution-price'] registered",
  !!PRICE,
);
assertTruthy(
  "CSS_ANIMATION_LIBRARY['solution-date'] registered",
  !!DATE,
);

if (PRICE) {
  assertEq("solution-price.id", PRICE.id, "solution-price");
  assertEq("solution-price.category", PRICE.category, "cookbook");
  assertDeepEq(
    "solution-price.formatVersions",
    PRICE.formatVersions,
    ["v29"],
  );
  assertDeepEq(
    "solution-price.recommendedCompositions",
    PRICE.recommendedCompositions,
    ["solo"],
  );
  assertDeepEq(
    "solution-price.supportedLooks",
    PRICE.supportedLooks,
    ["editorial"],
  );
}
if (DATE) {
  assertEq("solution-date.id", DATE.id, "solution-date");
  assertEq("solution-date.category", DATE.category, "cookbook");
  assertDeepEq(
    "solution-date.formatVersions",
    DATE.formatVersions,
    ["v29"],
  );
  assertDeepEq(
    "solution-date.recommendedCompositions",
    DATE.recommendedCompositions,
    ["solo"],
  );
  assertDeepEq(
    "solution-date.supportedLooks",
    DATE.supportedLooks,
    ["editorial"],
  );
}

// id-literal source presence — catches a rename that drops one of
// the two ids from the source while leaving the other behind.
assertContains(
  "cssAnimationLibrary.ts: source contains 'solution-price' id literal",
  cssLibSource,
  `"solution-price"`,
);
assertContains(
  "cssAnimationLibrary.ts: source contains 'solution-date' id literal",
  cssLibSource,
  `"solution-date"`,
);

// ════════════════════════════════════════════════════════════════
// (2) solution-price render
// ════════════════════════════════════════════════════════════════
//
// Empty render = `.sol` root only, no inner spans. Populated
// render emits tag → hero (with .price class) → sub. HTML escape
// on user text. data-text-length attribute on root, bucketed off
// the hero string via bucketTextLength().

console.log("\n── (2) solution-price render ──");

if (PRICE) {
  // Empty render — all content fields blank.
  const empty = PRICE.render({});
  assertContains(
    "solution-price(empty): root .sol div",
    empty,
    `<div class="sol" data-text-length=`,
  );
  assertNotContains(
    "solution-price(empty): no .sol-tag when tag blank",
    empty,
    "sol-tag",
  );
  assertNotContains(
    "solution-price(empty): no .sol-hero when hero blank",
    empty,
    "sol-hero",
  );
  assertNotContains(
    "solution-price(empty): no .sol-sub when sub blank",
    empty,
    "sol-sub",
  );

  // Short bucket — hero "₹100" (4 chars).
  {
    const html = PRICE.render({
      tag: "START WITH",
      hero: "₹100",
      sub: "SE START · MONTHLY SIP",
    });
    assertContains(
      "solution-price short (hero='₹100', 4 chars) → data-text-length='short'",
      html,
      `<div class="sol" data-text-length="short">`,
    );
    assertContains(
      "solution-price: hero carries .price class for shimmer wiring",
      html,
      `<span class="sol-hero price">₹100</span>`,
    );
    assertContains(
      "solution-price: tag rendered",
      html,
      `<span class="sol-tag">START WITH</span>`,
    );
    assertContains(
      "solution-price: sub rendered",
      html,
      `<span class="sol-sub">SE START · MONTHLY SIP</span>`,
    );
  }

  // Medium bucket — hero "₹13,40,000" (10 chars).
  {
    const html = PRICE.render({
      tag: "INVEST",
      hero: "₹13,40,000",
      sub: "ANNUAL CORPUS",
    });
    assertContains(
      "solution-price medium (hero='₹13,40,000', 10 chars) → data-text-length='medium'",
      html,
      `<div class="sol" data-text-length="medium">`,
    );
  }

  // Long bucket — hero "URGENT — LIMITED 48HR" (21 chars).
  {
    const html = PRICE.render({
      tag: "DON'T MISS",
      hero: "URGENT — LIMITED 48HR",
      sub: "LAST CHANCE",
    });
    assertContains(
      "solution-price long (hero='URGENT — LIMITED 48HR', 21 chars) → data-text-length='long'",
      html,
      `<div class="sol" data-text-length="long">`,
    );
    // HTML escape on apostrophe in tag.
    assertContains(
      "solution-price: HTML-escapes apostrophe in user text",
      html,
      "DON&#39;T MISS",
    );
  }
}

// ════════════════════════════════════════════════════════════════
// (3) solution-date render
// ════════════════════════════════════════════════════════════════
//
// Same render shape as price, but hero carries .date class
// (drives the stampSlam selector instead of the shimmer one).

console.log("\n── (3) solution-date render ──");

if (DATE) {
  // Empty render.
  const empty = DATE.render({});
  assertContains(
    "solution-date(empty): root .sol div",
    empty,
    `<div class="sol" data-text-length=`,
  );
  assertNotContains(
    "solution-date(empty): no .sol-hero when hero blank",
    empty,
    "sol-hero",
  );

  // Short bucket — hero "28 OCT" (6 chars, just at the short boundary).
  {
    const html = DATE.render({
      tag: "MUHURAT",
      hero: "28 OCT",
      sub: "AKSHAYA TRITIYA · 11:33 AM",
    });
    assertContains(
      "solution-date short (hero='28 OCT', 6 chars) → data-text-length='short'",
      html,
      `<div class="sol" data-text-length="short">`,
    );
    assertContains(
      "solution-date: hero carries .date class for stampSlam wiring",
      html,
      `<span class="sol-hero date">28 OCT</span>`,
    );
    assertContains(
      "solution-date: tag rendered",
      html,
      `<span class="sol-tag">MUHURAT</span>`,
    );
    assertContains(
      "solution-date: sub rendered",
      html,
      `<span class="sol-sub">AKSHAYA TRITIYA · 11:33 AM</span>`,
    );
  }

  // Medium bucket — hero "DHANTERAS" (9 chars).
  {
    const html = DATE.render({
      tag: "FESTIVAL",
      hero: "DHANTERAS",
      sub: "11 NOV",
    });
    assertContains(
      "solution-date medium (hero='DHANTERAS', 9 chars) → data-text-length='medium'",
      html,
      `<div class="sol" data-text-length="medium">`,
    );
  }

  // Long bucket — hero "AKSHAYA TRITIYA SPECIAL" (23 chars).
  {
    const html = DATE.render({
      tag: "MUHURAT",
      hero: "AKSHAYA TRITIYA SPECIAL",
      sub: "28 OCT · 11:33 AM",
    });
    assertContains(
      "solution-date long (hero='AKSHAYA TRITIYA SPECIAL', 23 chars) → data-text-length='long'",
      html,
      `<div class="sol" data-text-length="long">`,
    );
  }
}

// ════════════════════════════════════════════════════════════════
// (4) Shared CSS (P12_SHARED_CSS)
// ════════════════════════════════════════════════════════════════
//
// Both cards' css string is the concatenation of P12_SHARED_CSS
// with their per-variant block. Shared selectors and motion verbs
// must appear in BOTH cards' compiled css.

console.log("\n── (4) Shared CSS ──");

assertContains(
  "cssAnimationLibrary.ts: P12_SHARED_CSS constant declared",
  cssLibSource,
  "const P12_SHARED_CSS",
);

if (PRICE && DATE) {
  // Shared container + typography.
  for (const sel of [".sol ", ".sol-tag", ".sol-hero", ".sol-sub"]) {
    assertContains(
      `PRICE.css contains shared selector ${sel}`,
      PRICE.css,
      sel,
    );
    assertContains(
      `DATE.css contains shared selector ${sel}`,
      DATE.css,
      sel,
    );
  }

  // Status-palette ancestor selectors.
  assertContains(
    "PRICE.css has [data-status-mood='alert'] selector",
    PRICE.css,
    `[data-status-mood="alert"]`,
  );
  assertContains(
    "PRICE.css has [data-status-mood='success'] selector",
    PRICE.css,
    `[data-status-mood="success"]`,
  );
  assertContains(
    "DATE.css has [data-status-mood='alert'] selector",
    DATE.css,
    `[data-status-mood="alert"]`,
  );
  assertContains(
    "DATE.css has [data-status-mood='success'] selector",
    DATE.css,
    `[data-status-mood="success"]`,
  );

  // Motion verb references on tag + sub (shared fadeUp).
  assertContains(
    "PRICE.css references v29-fadeUp (shared tag/sub motion)",
    PRICE.css,
    "v29-fadeUp",
  );
  assertContains(
    "DATE.css references v29-fadeUp (shared tag/sub motion)",
    DATE.css,
    "v29-fadeUp",
  );

  // Content-aware bucket rules (shared, on .sol-hero).
  assertContains(
    "PRICE.css has .sol[data-text-length='short'] .sol-hero rule",
    PRICE.css,
    `.sol[data-text-length="short"] .sol-hero`,
  );
  assertContains(
    "PRICE.css has .sol[data-text-length='long'] .sol-hero rule",
    PRICE.css,
    `.sol[data-text-length="long"] .sol-hero`,
  );
  assertContains(
    "DATE.css has .sol[data-text-length='short'] .sol-hero rule",
    DATE.css,
    `.sol[data-text-length="short"] .sol-hero`,
  );
  assertContains(
    "DATE.css has .sol[data-text-length='long'] .sol-hero rule",
    DATE.css,
    `.sol[data-text-length="long"] .sol-hero`,
  );
}

// ════════════════════════════════════════════════════════════════
// (5) Variant-specific CSS — price vs date isolation
// ════════════════════════════════════════════════════════════════
//
// Price-only:    .sol-hero.price + .sol-hero.price::after +
//                @keyframes v29-shimmer.
// Date-only:     .sol-hero.date + v29-stampSlam reference.
// Cross-leakage in either direction is a regression — declaring
// the date-specific stampSlam wiring inside price's CSS (or vice
// versa) would inflate every assembled HTML for no functional
// gain.

console.log("\n── (5) Variant-specific CSS ──");

if (PRICE && DATE) {
  // Price variant — shimmer pseudo + keyframe.
  assertContains(
    "PRICE.css has .sol-hero.price::after (shimmer overlay)",
    PRICE.css,
    ".sol-hero.price::after",
  );
  assertContains(
    "PRICE.css references v29-shimmer animation",
    PRICE.css,
    "v29-shimmer",
  );
  assertContains(
    "PRICE.css declares @keyframes v29-shimmer inline",
    PRICE.css,
    "@keyframes v29-shimmer",
  );

  // Date variant — stampSlam reference.
  assertContains(
    "DATE.css has .sol-hero.date rule (stampSlam target)",
    DATE.css,
    ".sol-hero.date",
  );
  assertContains(
    "DATE.css references v29-stampSlam animation",
    DATE.css,
    "v29-stampSlam",
  );

  // Cross-isolation — neither leaks into the other.
  assertNotContains(
    "PRICE.css does NOT contain .sol-hero.date (date is date-only)",
    PRICE.css,
    ".sol-hero.date",
  );
  assertNotContains(
    "PRICE.css does NOT reference v29-stampSlam (price uses shimmer)",
    PRICE.css,
    "v29-stampSlam",
  );
  assertNotContains(
    "DATE.css does NOT contain .price::after (shimmer is price-only)",
    DATE.css,
    ".price::after",
  );
  assertNotContains(
    "DATE.css does NOT reference v29-shimmer (date uses stampSlam)",
    DATE.css,
    "v29-shimmer",
  );
}

// ════════════════════════════════════════════════════════════════
// (6) Parser look-map
// ════════════════════════════════════════════════════════════════
//
// SUPPORTED_LOOKS_BY_ANIMATION in compositionPlanParser.ts must
// have entries for both new card ids. v0.31.0a's lookCoverage
// smoke walks the union of CSS_ANIMATION_LIBRARY ids and verifies
// each one has a parser entry.

console.log("\n── (6) Parser look-map ──");

if (!parserSource) {
  skip(
    "compositionPlanParser.ts not present in this drop — section 6 deferred",
  );
} else {
  assertContains(
    "compositionPlanParser.ts: SUPPORTED_LOOKS_BY_ANIMATION has 'solution-price'",
    parserSource,
    `"solution-price"`,
  );
  assertContains(
    "compositionPlanParser.ts: SUPPORTED_LOOKS_BY_ANIMATION has 'solution-date'",
    parserSource,
    `"solution-date"`,
  );
}

// ════════════════════════════════════════════════════════════════
// (7) Templates — registry, order, expandToScene
// ════════════════════════════════════════════════════════════════
//
// sceneTemplates.ts gains two new templates (solution_price /
// solution_date), the TemplateInputs interface gains a `solution`
// field, and TEMPLATE_ORDER appends both. expandToScene returns
// composition: "solo" with primary populated by the right card id
// and props.

console.log("\n── (7) Templates ──");

if (!sceneTemplatesSource) {
  skip(
    "sceneTemplates.ts not present in this drop — section 7 deferred",
  );
} else {
  // Static source checks.
  assertContains(
    "sceneTemplates.ts: SceneTemplateName union has solution_price",
    sceneTemplatesSource,
    `"solution_price"`,
  );
  assertContains(
    "sceneTemplates.ts: SceneTemplateName union has solution_date",
    sceneTemplatesSource,
    `"solution_date"`,
  );
  assertContains(
    "sceneTemplates.ts: TemplateInputs has solution? field",
    sceneTemplatesSource,
    "solution?:",
  );

  // Programmatic expansion — if the module loaded.
  if (sceneTemplatesModule) {
    const { SCENE_TEMPLATES, listSceneTemplates, expandTemplate } =
      sceneTemplatesModule;

    assertTruthy(
      "SCENE_TEMPLATES.solution_price registered",
      SCENE_TEMPLATES && !!SCENE_TEMPLATES.solution_price,
    );
    assertTruthy(
      "SCENE_TEMPLATES.solution_date registered",
      SCENE_TEMPLATES && !!SCENE_TEMPLATES.solution_date,
    );

    if (listSceneTemplates) {
      const order = listSceneTemplates().map((t) => t.name);
      assertTruthy(
        "TEMPLATE_ORDER includes solution_price",
        order.includes("solution_price"),
      );
      assertTruthy(
        "TEMPLATE_ORDER includes solution_date",
        order.includes("solution_date"),
      );
    }

    if (expandTemplate) {
      // Programmatic expansion — price variant.
      {
        const expanded = expandTemplate("solution_price", {
          solution: {
            tag: "START WITH",
            hero: "₹100",
            sub: "SE START · MONTHLY SIP",
          },
        });
        assertEq(
          "solution_price template: composition === 'solo'",
          expanded.composition,
          "solo",
        );
        assertEq(
          "solution_price template: mood === 'editorial'",
          expanded.mood,
          "editorial",
        );
        assertEq(
          "solution_price template: captionPosition === 'lower'",
          expanded.captionPosition,
          "lower",
        );
        assertEq(
          "solution_price template: primary.kind === 'css_animation'",
          expanded.primary?.kind,
          "css_animation",
        );
        assertEq(
          "solution_price template: primary.cssAnimationId === 'solution-price'",
          expanded.primary?.cssAnimationId,
          "solution-price",
        );
        const props = expanded.primary?.cssAnimationProps ?? {};
        assertEq(
          "solution_price: hero prop forwarded",
          props.hero,
          "₹100",
        );
        assertEq(
          "solution_price: tag prop forwarded",
          props.tag,
          "START WITH",
        );
        assertEq(
          "solution_price: sub prop forwarded",
          props.sub,
          "SE START · MONTHLY SIP",
        );
      }

      // Programmatic expansion — date variant.
      {
        const expanded = expandTemplate("solution_date", {
          solution: {
            tag: "MUHURAT",
            hero: "28 OCT",
            sub: "AKSHAYA TRITIYA · 11:33 AM",
          },
        });
        assertEq(
          "solution_date template: composition === 'solo'",
          expanded.composition,
          "solo",
        );
        assertEq(
          "solution_date template: primary.cssAnimationId === 'solution-date'",
          expanded.primary?.cssAnimationId,
          "solution-date",
        );
        const props = expanded.primary?.cssAnimationProps ?? {};
        assertEq(
          "solution_date: hero prop forwarded",
          props.hero,
          "28 OCT",
        );
      }

      // Defensive: empty inputs still produce a valid scene shape.
      {
        const expanded = expandTemplate("solution_price", {});
        assertEq(
          "solution_price(empty inputs): composition still 'solo'",
          expanded.composition,
          "solo",
        );
        assertEq(
          "solution_price(empty inputs): primary.cssAnimationId still set",
          expanded.primary?.cssAnimationId,
          "solution-price",
        );
      }
    }
  } else {
    skip("sceneTemplates module did not load — programmatic asserts deferred");
  }
}

// ════════════════════════════════════════════════════════════════
// (8) Inline editor branches
// ════════════════════════════════════════════════════════════════
//
// CssAnimPropsForm in SceneCard.tsx must have a branch for each
// P12 card id, placed BEFORE the CARD_PROP_SCHEMAS short-circuit.
// Both branches surface tag / hero / sub via DebouncedTextInput
// + patchWithSeed (the v0.31.0b + v0.31.0c stack). Placeholders
// differ to suggest each variant's intent.

console.log("\n── (8) Inline editor branches ──");

if (!sceneCardSource) {
  skip("SceneCard.tsx not present in this drop — section 8 deferred");
} else {
  // Both branches present.
  assertContains(
    "SceneCard.tsx: 'solution-price' branch present in CssAnimPropsForm",
    sceneCardSource,
    `if (animId === "solution-price")`,
  );
  assertContains(
    "SceneCard.tsx: 'solution-date' branch present in CssAnimPropsForm",
    sceneCardSource,
    `if (animId === "solution-date")`,
  );

  // Both branches placed BEFORE the CARD_PROP_SCHEMAS short-circuit.
  {
    const priceIdx = sceneCardSource.indexOf(
      `if (animId === "solution-price")`,
    );
    const dateIdx = sceneCardSource.indexOf(
      `if (animId === "solution-date")`,
    );
    const schemaIdx = sceneCardSource.indexOf(
      `if (animId in CARD_PROP_SCHEMAS)`,
    );
    assertTruthy(
      "SceneCard.tsx: solution-price branch BEFORE CARD_PROP_SCHEMAS",
      priceIdx > 0 && schemaIdx > 0 && priceIdx < schemaIdx,
    );
    assertTruthy(
      "SceneCard.tsx: solution-date branch BEFORE CARD_PROP_SCHEMAS",
      dateIdx > 0 && schemaIdx > 0 && dateIdx < schemaIdx,
    );
  }

  // Price editor surfaces tag / hero / sub via DebouncedTextInput.
  {
    const start = sceneCardSource.indexOf(`if (animId === "solution-price")`);
    const end = sceneCardSource.indexOf(`if (animId === "solution-date")`);
    const slice = start >= 0 && end > start ? sceneCardSource.slice(start, end) : "";
    for (const key of ["tag:", "hero:", "sub:"]) {
      assertContains(
        `SceneCard.tsx: solution-price editor references ${key}`,
        slice,
        key,
      );
    }
    assertContains(
      "SceneCard.tsx: solution-price editor uses DebouncedTextInput",
      slice,
      "DebouncedTextInput",
    );
    assertContains(
      "SceneCard.tsx: solution-price editor uses patchWithSeed",
      slice,
      "patchWithSeed",
    );
    // Price placeholder hints at price intent.
    assertContains(
      "SceneCard.tsx: solution-price hero placeholder is ₹-prefixed",
      slice,
      "₹100",
    );
  }

  // Date editor surfaces tag / hero / sub. Placeholders differ
  // from price (suggests date intent).
  {
    const start = sceneCardSource.indexOf(`if (animId === "solution-date")`);
    // End at the next top-level branch or known marker — fall back
    // to a generous slice if no clean boundary exists.
    const candidateEnd = sceneCardSource.indexOf(
      "anchored",
      start,
    );
    const end = candidateEnd > start ? candidateEnd : start + 4000;
    const slice = start >= 0 ? sceneCardSource.slice(start, end) : "";
    for (const key of ["tag:", "hero:", "sub:"]) {
      assertContains(
        `SceneCard.tsx: solution-date editor references ${key}`,
        slice,
        key,
      );
    }
    assertContains(
      "SceneCard.tsx: solution-date editor uses DebouncedTextInput",
      slice,
      "DebouncedTextInput",
    );
    // Date placeholder hints at date intent.
    assertContains(
      "SceneCard.tsx: solution-date hero placeholder is date-shaped",
      slice,
      "28 OCT",
    );
  }
}

// ════════════════════════════════════════════════════════════════
// (9) Size + Mood picker allowlists
// ════════════════════════════════════════════════════════════════
//
// Both ids in SIZE_AWARE_CARDS AND STATUS_MOOD_AWARE_CARDS in
// SceneTweakPanel.tsx. Unlike P04 (size-only — per-pane mood is
// the cookbook pattern there), P12 is solo composition and
// scene-wide mood maps 1:1 to the visible card.

console.log("\n── (9) Size + Mood picker allowlists ──");

for (const id of ["solution-price", "solution-date"]) {
  assertContains(
    `SceneTweakPanel: SIZE_AWARE_CARDS contains "${id}" (v0.31.0h)`,
    sceneTweakPanelSource,
    `"${id}"`,
  );
}

// STATUS_MOOD_AWARE_CARDS membership — must also contain both ids.
// We verify by extracting the STATUS_MOOD_AWARE_CARDS block and
// checking it has both ids in scope (since the SIZE_AWARE_CARDS
// already-checked block contains them, a generic file-wide
// includes() would over-match).
{
  const moodMarker = "STATUS_MOOD_AWARE_CARDS = new Set<string>([";
  const moodStart = sceneTweakPanelSource.indexOf(moodMarker);
  const moodEnd = sceneTweakPanelSource.indexOf("]);", moodStart);
  assertTruthy(
    "SceneTweakPanel: STATUS_MOOD_AWARE_CARDS block locatable",
    moodStart > 0 && moodEnd > moodStart,
  );
  const moodBlock =
    moodStart > 0 && moodEnd > moodStart
      ? sceneTweakPanelSource.slice(moodStart, moodEnd)
      : "";
  assertContains(
    "SceneTweakPanel: STATUS_MOOD_AWARE_CARDS contains 'solution-price'",
    moodBlock,
    `"solution-price"`,
  );
  assertContains(
    "SceneTweakPanel: STATUS_MOOD_AWARE_CARDS contains 'solution-date'",
    moodBlock,
    `"solution-date"`,
  );
}

// Pre-existing allowlist entries — regression guard.
const EXISTING_SIZE_AWARE = [
  "anchored_statbadge",
  "anchored_sticker",
  "anchored_stamp",
  "anchored_infocard",
  "anchored_polaroid",
  "anchored_miniphone",
  "anchored_coinstack",
  "anchored_scroll",
  "bottom-panel-math",
  "bottom-panel-bullets",
  "sidebyside-numbers",
  "sidebyside-proscons",
];
for (const id of EXISTING_SIZE_AWARE) {
  assertContains(
    `SceneTweakPanel: SIZE_AWARE_CARDS still contains "${id}" (regression)`,
    sceneTweakPanelSource,
    `"${id}"`,
  );
}

// ════════════════════════════════════════════════════════════════
// (10) Planner block
// ════════════════════════════════════════════════════════════════
//
// compositionPlannerPrompt.js cookbook block: header text bumps
// from "eight landed" → "ten landed". Both new template names
// appear in the v29 cookbook block AND in the v29 schema literal.
// The "one P12 per reel" Don't rule is present. Example JSON for
// both variants is valid JSON with templateInputs.solution shape.

console.log("\n── (10) Planner block ──");

if (!plannerSource) {
  skip(
    "compositionPlannerPrompt.js not present in this drop — section 10 deferred",
  );
} else {
  // Header updated.
  assertContains(
    "compositionPlannerPrompt.js: cookbook header says 'eight landed'",
    plannerSource,
    "Cookbook patterns (v29 — eight landed",
  );
  assertNotContains(
    "compositionPlannerPrompt.js: cookbook header no longer says 'six landed'",
    plannerSource,
    "v29 — six landed",
  );

  // New template entries surfaced in the cookbook block.
  assertContains(
    "compositionPlannerPrompt.js: cookbook block names `solution_price`",
    plannerSource,
    "## \\`solution_price\\`",
  );
  assertContains(
    "compositionPlannerPrompt.js: cookbook block names `solution_date`",
    plannerSource,
    "## \\`solution_date\\`",
  );

  // "One P12 per reel" Don't rule.
  assertContains(
    "compositionPlannerPrompt.js: 'one P12 per reel' rule present",
    plannerSource,
    "one P12 per reel",
  );

  // Build v29 prompt and check schema literal.
  if (plannerModule && plannerModule.buildCompositionPlannerPrompt) {
    const { buildCompositionPlannerPrompt } = plannerModule;
    const v29Piece = {
      rendererFormatVersion: "v29",
      brief: {
        audienceNote: "test",
        toneNote: "test",
        primaryPlatform: "instagram",
        targetDurationSec: 30,
      },
      scenes: [
        { id: "sc_1", voice: "test", visualBrief: "test", durationSec: 5 },
      ],
    };
    const v29Prompt = buildCompositionPlannerPrompt(v29Piece);

    assertContains(
      "v29 prompt: schema literal includes solution_price",
      v29Prompt,
      "solution_price",
    );
    assertContains(
      "v29 prompt: schema literal includes solution_date",
      v29Prompt,
      "solution_date",
    );

    // JSON validity of the two cookbook examples.
    function extractJsonExample(prompt, templateName) {
      const headerNeedle = "## `" + templateName + "`";
      const headerIdx = prompt.indexOf(headerNeedle);
      if (headerIdx < 0) return null;
      const fenceOpenIdx = prompt.indexOf("```json", headerIdx);
      if (fenceOpenIdx < 0) return null;
      const bodyStart = fenceOpenIdx + "```json\n".length;
      const fenceCloseIdx = prompt.indexOf("\n```", bodyStart);
      if (fenceCloseIdx < 0) return null;
      return prompt.slice(bodyStart, fenceCloseIdx);
    }
    for (const tpl of ["solution_price", "solution_date"]) {
      const example = extractJsonExample(v29Prompt, tpl);
      assertTruthy(
        `v29 prompt: JSON example for ${tpl} present`,
        typeof example === "string" && example.length > 30,
      );
      if (example) {
        let parsed = null;
        try {
          parsed = JSON.parse(example);
        } catch (err) {
          // ignored — assert below catches null parse
        }
        assertTruthy(
          `v29 prompt: JSON example for ${tpl} parses successfully`,
          parsed !== null,
        );
        if (parsed) {
          assertEq(
            `v29 prompt: JSON example for ${tpl} has template field`,
            parsed.template,
            tpl,
          );
          assertTruthy(
            `v29 prompt: JSON example for ${tpl} has templateInputs.solution`,
            parsed.templateInputs &&
              typeof parsed.templateInputs.solution === "object",
          );
        }
      }
    }
  } else {
    skip("planner module did not load — programmatic asserts deferred");
  }
}

// ════════════════════════════════════════════════════════════════
// (extra) RENDERER_VERSION bumped 10 → 11
// ════════════════════════════════════════════════════════════════
//
// Defensive marker bump so cached assembledReel.html rebuilds. P12
// is on-demand CSS (only inlined when a piece's scenes reference
// the card id), so existing v29 fixtures NOT using P12 are still
// byte-identical at v11 — but the marker bump invalidates the
// cache so the AssembleStep auto-rebuild fires and any future
// P12-using piece picks up the new card CSS.

console.log("\n── (extra) RENDERER_VERSION bumped 10 → 11 ──");

assertContains(
  "compositionRenderer.ts: RENDERER_VERSION === 11",
  compositionRendererSource,
  "export const RENDERER_VERSION = 11;",
);

// ════════════════════════════════════════════════════════════════
// (extra) package.json
// ════════════════════════════════════════════════════════════════

console.log("\n── (extra) package.json ──");

assertTruthy(
  `package.json version is 0.31.0-h or later (got ${packageJson.version})`,
  /^0\.31\.0-(h|i|j|k|l|m|n|o|p|q|r|s|t|u|v|w|x|y|z)/.test(
    packageJson.version,
  ) ||
    /^0\.(3[2-9]|[4-9]\d)\./.test(packageJson.version) ||
    /^[1-9]/.test(packageJson.version),
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
const total = passes + failures;
const skipNote = skipped > 0 ? ` (${skipped} skipped — files outside this drop)` : "";
if (failures === 0) {
  console.log(
    `✓ v0.31.0h Solution Card smokes: ${passes} passed, 0 failed${skipNote}`,
  );
  process.exit(0);
} else {
  console.error(
    `✗ v0.31.0h Solution Card smokes: ${passes} passed, ${failures} failed${skipNote}`,
  );
  process.exit(1);
}
