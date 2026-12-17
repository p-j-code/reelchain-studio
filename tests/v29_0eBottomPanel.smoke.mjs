// tests/v29_0eBottomPanel.smoke.mjs
//
// v0.29.0e — P02 Speaker + Bottom Panel.
//
// Static-fixture and programmatic guards covering the eight
// implementation surfaces in CHANGELOG-v0.29.0e.md:
//
//   1. Card definitions — bottom-panel-math + bottom-panel-bullets
//      registered, both gated to formatVersions: ["v29"], CSS
//      shape consistent with the cookbook P02 spec.
//   2. Shared CSS — P02_SHARED_CSS constant declared, both cards
//      concatenate it into their css string, contains the
//      .pnl-bot panel-container rule and the v29-slideUp /
//      v29-fadeUp motion-verb references (no new keyframes).
//   3. Renderer untouched — RENDERER_VERSION still 6 (no bump in
//      this phase).
//   4. SUPPORTED_LOOKS_BY_ANIMATION — both cards listed (required
//      by lookCoverage smoke).
//   5. TemplateInputs — `tab` and `bullets` fields added.
//   6. SceneTemplateName — bottom_panel_math + bottom_panel_bullets
//      in the union; both registered in SCENE_TEMPLATES; both
//      appended to TEMPLATE_ORDER.
//   7. expandToScene programmatic test — flat row1Num/row1Lab/
//      row1Win + bullet1/bullet2/bullet3 props, split_horizontal
//      composition, master_video primary.
//   8. Planner block — header updated to "four landed", both new
//      template names appear, "Don't" line redirected from
//      data_reveal to bottom_panel_math, new "Don't stack" rule
//      present, v28 prompt body still does NOT contain the new
//      template names (v29-only gate).
//   9. Inline editor branches present in SceneCard.tsx — both ids
//      handled, both reference their expected props.
//  10. package.json on 0.29.0-e or later.
//
// Run with: tsx tests/v29_0eBottomPanel.smoke.mjs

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

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

const cssLibSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const parserSource = readFileSync(
  join(repoRoot, "packages/shared/src/data/compositionPlanParser.ts"),
  "utf8",
);
const sceneTemplatesSource = readFileSync(
  join(repoRoot, "packages/shared/src/data/sceneTemplates.ts"),
  "utf8",
);
const plannerSource = readFileSync(
  join(repoRoot, "packages/shared/src/data/compositionPlannerPrompt.js"),
  "utf8",
);
const sceneCardSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);
const baseStylesSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);
const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// ════════════════════════════════════════════════════════════════
// Module imports
// ════════════════════════════════════════════════════════════════

const cssLib = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const sceneTemplatesModule = await import(
  "../packages/shared/src/data/sceneTemplates.ts"
);
const plannerModule = await import(
  "../packages/shared/src/data/compositionPlannerPrompt.js"
);
const renderer = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);

const { CSS_ANIMATION_LIBRARY } = cssLib;
const { SCENE_TEMPLATES, expandTemplate } = sceneTemplatesModule;
const { buildAssemblerPrompt } = plannerModule;
const { RENDERER_VERSION } = renderer;

// ════════════════════════════════════════════════════════════════
// (1) Card registration
// ════════════════════════════════════════════════════════════════

console.log("\n── (1) Card registration ──");

const mathDef = CSS_ANIMATION_LIBRARY["bottom-panel-math"];
const bulletsDef = CSS_ANIMATION_LIBRARY["bottom-panel-bullets"];

assertTruthy(
  "CSS_ANIMATION_LIBRARY contains 'bottom-panel-math'",
  !!mathDef,
);
assertTruthy(
  "CSS_ANIMATION_LIBRARY contains 'bottom-panel-bullets'",
  !!bulletsDef,
);
assertDeepEq(
  "bottom-panel-math gated to formatVersions: ['v29']",
  mathDef?.formatVersions,
  ["v29"],
);
assertDeepEq(
  "bottom-panel-bullets gated to formatVersions: ['v29']",
  bulletsDef?.formatVersions,
  ["v29"],
);
assertDeepEq(
  "bottom-panel-math supportedLooks: ['editorial']",
  mathDef?.supportedLooks,
  ["editorial"],
);
assertDeepEq(
  "bottom-panel-bullets supportedLooks: ['editorial']",
  bulletsDef?.supportedLooks,
  ["editorial"],
);

// ════════════════════════════════════════════════════════════════
// (2) Card render — math
// ════════════════════════════════════════════════════════════════

console.log("\n── (2) Card render — math ──");

// Empty / minimal props
const mathEmpty = mathDef.render({});
// v0.29.0i — .pnl-bot root carries a content-density bucket class
// (tight | normal | roomy) emitted by contentDensityClass. Empty
// props → title.length = 0 → roomy under 0i cutoffs. Loosened the
// pin to accept any of the three buckets — the actual emission of
// the .pnl-bot container is what matters here, not the bucket name.
if (
  /<div class="pnl-bot (tight|normal|roomy)" data-mode="math">/.test(
    mathEmpty,
  )
) {
  pass(
    "math render(empty): renders .pnl-bot container with density bucket class",
  );
} else {
  fail(
    `math render(empty): expected .pnl-bot + density-bucket class, got: ${mathEmpty.slice(0, 200)}`,
  );
}
assertNotContains(
  "math render(empty): omits any .pnl-row",
  mathEmpty,
  "pnl-row",
);

// 1 row
const math1 = mathDef.render({
  tab: "TAB",
  title: "T",
  row1Num: "100",
  row1Lab: "x",
});
assertEq(
  "math render(1 row): exactly 1 .pnl-row in output",
  (math1.match(/class="pnl-row"/g) || []).length,
  1,
);

// 2 rows
const math2 = mathDef.render({
  row1Num: "1",
  row1Lab: "a",
  row2Num: "2",
  row2Lab: "b",
});
assertEq(
  "math render(2 rows): exactly 2 .pnl-row in output",
  (math2.match(/class="pnl-row"/g) || []).length,
  2,
);

// 3 rows + win flag
const math3 = mathDef.render({
  row1Num: "1",
  row1Lab: "a",
  row2Num: "2",
  row2Lab: "b",
  row2Win: true,
  row3Num: "3",
  row3Lab: "c",
  row3Win: true,
});
assertEq(
  "math render(3 rows): exactly 3 .pnl-row in output",
  (math3.match(/class="pnl-row"/g) || []).length,
  3,
);
assertContains(
  "math render: win:true row carries class='num win'",
  math3,
  '<span class="num win">2</span>',
);
assertContains(
  "math render: win:false row carries class='num' only (no win)",
  math3,
  '<span class="num">1</span>',
);

// Missing lab → empty <span class="lab">
const mathMissingLab = mathDef.render({ row1Num: "X" });
assertContains(
  "math render: missing lab yields empty <span class='lab'></span>",
  mathMissingLab,
  '<span class="lab"></span>',
);

// HTML escape applied to text content (not title — title accepts <br>)
const mathEsc = mathDef.render({
  tab: "<bad>",
  row1Num: "<num>",
  row1Lab: "&amp",
});
assertContains(
  "math render: tab content HTML-escaped",
  mathEsc,
  "&lt;bad&gt;",
);
assertContains(
  "math render: row num content HTML-escaped",
  mathEsc,
  "&lt;num&gt;",
);

// Title preserves <br> verbatim (cookbook precedent)
const mathTitle = mathDef.render({
  title: "LINE 1<br>LINE 2",
  row1Num: "x",
});
assertContains(
  "math render: title <br> preserved literally (not escaped)",
  mathTitle,
  '<h4 class="pnl-title">LINE 1<br>LINE 2</h4>',
);

// data-mode attribute
assertContains(
  "math render: data-mode='math' attribute on .pnl-bot",
  mathEmpty,
  'data-mode="math"',
);

// ════════════════════════════════════════════════════════════════
// (3) Card render — bullets
// ════════════════════════════════════════════════════════════════

console.log("\n── (3) Card render — bullets ──");

const bulletsEmpty = bulletsDef.render({});
// v0.29.0i — same loosening as the math case above. Empty bullets →
// bulletCount = 0 ≤ 2 → roomy under 0i cutoffs.
if (
  /<div class="pnl-bot (tight|normal|roomy)" data-mode="bullets">/.test(
    bulletsEmpty,
  )
) {
  pass(
    "bullets render(empty): renders .pnl-bot container with density bucket class",
  );
} else {
  fail(
    `bullets render(empty): expected .pnl-bot + density-bucket class, got: ${bulletsEmpty.slice(0, 200)}`,
  );
}
assertNotContains(
  "bullets render(empty): omits any .pnl-bul",
  bulletsEmpty,
  "pnl-bul",
);

// 1 / 2 / 3 bullets
const b1 = bulletsDef.render({ bullet1: "first" });
assertEq(
  "bullets render(1): exactly 1 .pnl-bul in output",
  (b1.match(/class="pnl-bul"/g) || []).length,
  1,
);
const b2 = bulletsDef.render({ bullet1: "a", bullet2: "b" });
assertEq(
  "bullets render(2): exactly 2 .pnl-bul in output",
  (b2.match(/class="pnl-bul"/g) || []).length,
  2,
);
const b3 = bulletsDef.render({
  bullet1: "a",
  bullet2: "b",
  bullet3: "c",
});
assertEq(
  "bullets render(3): exactly 3 .pnl-bul in output",
  (b3.match(/class="pnl-bul"/g) || []).length,
  3,
);

// Numbered prefix in output
assertContains(
  "bullets render: '1.' prefix on first bullet",
  b3,
  '<span class="b-num">1.</span>',
);
assertContains(
  "bullets render: '2.' prefix on second bullet",
  b3,
  '<span class="b-num">2.</span>',
);
assertContains(
  "bullets render: '3.' prefix on third bullet",
  b3,
  '<span class="b-num">3.</span>',
);

// HTML escape on bullet text
const bEsc = bulletsDef.render({ bullet1: "<x>" });
assertContains(
  "bullets render: bullet content HTML-escaped",
  bEsc,
  "&lt;x&gt;",
);

// data-mode attribute
assertContains(
  "bullets render: data-mode='bullets' attribute on .pnl-bot",
  bulletsEmpty,
  'data-mode="bullets"',
);

// ════════════════════════════════════════════════════════════════
// (4) Shared CSS constant
// ════════════════════════════════════════════════════════════════

console.log("\n── (4) Shared CSS constant ──");

assertContains(
  "cssAnimationLibrary.ts: declares P02_SHARED_CSS constant",
  cssLibSource,
  "const P02_SHARED_CSS",
);

// Both cards' css contains the shared panel-container rule.
assertContains(
  "math card.css: contains shared .pnl-bot rule",
  mathDef.css,
  ".pnl-bot {",
);
assertContains(
  "bullets card.css: contains shared .pnl-bot rule",
  bulletsDef.css,
  ".pnl-bot {",
);

// Both cards' css references the shared tab + title styles.
assertContains(
  "math card.css: contains .pnl-tab rule (shared)",
  mathDef.css,
  ".pnl-tab {",
);
assertContains(
  "bullets card.css: contains .pnl-title rule (shared)",
  bulletsDef.css,
  ".pnl-title {",
);

// Motion verbs reused — no new keyframes.
assertContains(
  "math card.css: panel uses v29-slideUp (reused, not new keyframe)",
  mathDef.css,
  "animation: v29-slideUp",
);
assertContains(
  "bullets card.css: panel uses v29-slideUp",
  bulletsDef.css,
  "animation: v29-slideUp",
);
assertContains(
  "math card.css: rows stagger via v29-fadeUp",
  mathDef.css,
  "animation: v29-fadeUp",
);
assertContains(
  "bullets card.css: bullets stagger via v29-fadeUp",
  bulletsDef.css,
  "animation: v29-fadeUp",
);

// Variant-specific markers.
assertContains(
  "math card.css: contains .pnl-row.num.win green-flag rule",
  mathDef.css,
  ".pnl-row .num.win",
);
assertContains(
  "bullets card.css: contains .pnl-bul::before gold-dot rule",
  bulletsDef.css,
  ".pnl-bul::before",
);
assertContains(
  "bullets card.css: contains .pnl-bul .b-num numbered-prefix rule",
  bulletsDef.css,
  ".pnl-bul .b-num",
);

// ════════════════════════════════════════════════════════════════
// (5) No new keyframes / RENDERER_VERSION unchanged
// ════════════════════════════════════════════════════════════════

console.log("\n── (5) No new keyframes / renderer untouched ──");

assertNotContains(
  "baseStyles.ts: does NOT declare @keyframes pnl- (no new motion verb)",
  baseStylesSource,
  "@keyframes pnl-",
);
assertNotContains(
  "baseStyles.ts: does NOT declare @keyframes p02- (no new motion verb)",
  baseStylesSource,
  "@keyframes p02-",
);
// v0.29.0g — RENDERER_VERSION bumped 6 → 7 for SizePicker. Widening
// from `=== 6` to `>= 6` so the v0.29.0e contract (renderer wasn't
// touched IN THAT PHASE) is still enforceable while later phase
// bumps (v0.29.0g and beyond) don't break this smoke. Standard
// widening pattern; mirrors the v29_0d widening for the same field.
if (typeof RENDERER_VERSION === "number" && RENDERER_VERSION >= 6) {
  pass(`RENDERER_VERSION ${RENDERER_VERSION} >= 6 (v0.29.0e contract preserved)`);
} else {
  fail(`RENDERER_VERSION expected >= 6, got ${RENDERER_VERSION}`);
}
assertContains(
  "compositionRenderer.ts: marker still <!--rcrenderer:v${RENDERER_VERSION}-->",
  compositionRendererSource,
  "<!--rcrenderer:v${RENDERER_VERSION}-->",
);

// ════════════════════════════════════════════════════════════════
// (6) SUPPORTED_LOOKS_BY_ANIMATION (parser/library agreement)
// ════════════════════════════════════════════════════════════════

console.log("\n── (6) Parser SUPPORTED_LOOKS_BY_ANIMATION ──");

assertContains(
  "parser SUPPORTED_LOOKS_BY_ANIMATION: bottom-panel-math listed",
  parserSource,
  '"bottom-panel-math": ["editorial"]',
);
assertContains(
  "parser SUPPORTED_LOOKS_BY_ANIMATION: bottom-panel-bullets listed",
  parserSource,
  '"bottom-panel-bullets": ["editorial"]',
);

// ════════════════════════════════════════════════════════════════
// (7) Templates — type union, registry, order, TemplateInputs
// ════════════════════════════════════════════════════════════════

console.log("\n── (7) Templates ──");

// SceneTemplateName union widening.
assertContains(
  'sceneTemplates.ts: SceneTemplateName union includes "bottom_panel_math"',
  sceneTemplatesSource,
  '| "bottom_panel_math"',
);
assertContains(
  'sceneTemplates.ts: SceneTemplateName union includes "bottom_panel_bullets"',
  sceneTemplatesSource,
  '| "bottom_panel_bullets"',
);

// TemplateInputs additions.
assertContains(
  "sceneTemplates.ts: TemplateInputs has 'tab?' field",
  sceneTemplatesSource,
  "tab?:",
);
assertContains(
  "sceneTemplates.ts: TemplateInputs has 'bullets?' field",
  sceneTemplatesSource,
  "bullets?:",
);

// SCENE_TEMPLATES registry.
assertTruthy(
  "SCENE_TEMPLATES contains 'bottom_panel_math'",
  "bottom_panel_math" in SCENE_TEMPLATES,
);
assertTruthy(
  "SCENE_TEMPLATES contains 'bottom_panel_bullets'",
  "bottom_panel_bullets" in SCENE_TEMPLATES,
);

// TEMPLATE_ORDER allow-list.
assertContains(
  'sceneTemplates.ts: TEMPLATE_ORDER appends "bottom_panel_math"',
  sceneTemplatesSource,
  '"bottom_panel_math",',
);
assertContains(
  'sceneTemplates.ts: TEMPLATE_ORDER appends "bottom_panel_bullets"',
  sceneTemplatesSource,
  '"bottom_panel_bullets",',
);

// expandToScene programmatic — math.
const expandedMath = expandTemplate("bottom_panel_math", {
  tab: "FACT 01",
  title: "8 SAAL MEIN<br>4.7X RETURN",
  rows: [
    { num: "₹2,800", lab: "2017 issue" },
    { num: "₹13,400", lab: "today", win: true },
    { num: "= 4.7X", lab: "tax-free", win: true },
  ],
});
assertEq(
  "math expand: composition === split_horizontal",
  expandedMath.composition,
  "split_horizontal",
);
assertEq(
  "math expand: primary.kind === master_video",
  expandedMath.primary?.kind,
  "master_video",
);
assertEq(
  "math expand: secondary.cssAnimationId === bottom-panel-math",
  expandedMath.secondary?.cssAnimationId,
  "bottom-panel-math",
);
assertEq(
  "math expand: secondary.props.row1Num === '₹2,800'",
  expandedMath.secondary?.cssAnimationProps?.row1Num,
  "₹2,800",
);
assertEq(
  "math expand: secondary.props.row1Lab === '2017 issue'",
  expandedMath.secondary?.cssAnimationProps?.row1Lab,
  "2017 issue",
);
assertEq(
  "math expand: secondary.props.row1Win === false",
  expandedMath.secondary?.cssAnimationProps?.row1Win,
  false,
);
assertEq(
  "math expand: secondary.props.row2Win === true",
  expandedMath.secondary?.cssAnimationProps?.row2Win,
  true,
);
assertEq(
  "math expand: secondary.props.row3Num === '= 4.7X'",
  expandedMath.secondary?.cssAnimationProps?.row3Num,
  "= 4.7X",
);
assertEq(
  "math expand: mood === editorial",
  expandedMath.mood,
  "editorial",
);

// expandToScene programmatic — bullets.
const expandedBullets = expandTemplate("bottom_panel_bullets", {
  tab: "3 RULES",
  title: "HALLMARK<br>KAISE CHECK",
  bullets: ["BIS logo dekho", "HUID number scan", "Caratage stamp confirm"],
});
assertEq(
  "bullets expand: composition === split_horizontal",
  expandedBullets.composition,
  "split_horizontal",
);
assertEq(
  "bullets expand: primary.kind === master_video",
  expandedBullets.primary?.kind,
  "master_video",
);
assertEq(
  "bullets expand: secondary.cssAnimationId === bottom-panel-bullets",
  expandedBullets.secondary?.cssAnimationId,
  "bottom-panel-bullets",
);
assertEq(
  "bullets expand: secondary.props.bullet1 === 'BIS logo dekho'",
  expandedBullets.secondary?.cssAnimationProps?.bullet1,
  "BIS logo dekho",
);
assertEq(
  "bullets expand: secondary.props.bullet2 === 'HUID number scan'",
  expandedBullets.secondary?.cssAnimationProps?.bullet2,
  "HUID number scan",
);
assertEq(
  "bullets expand: secondary.props.bullet3 === 'Caratage stamp confirm'",
  expandedBullets.secondary?.cssAnimationProps?.bullet3,
  "Caratage stamp confirm",
);
assertEq(
  "bullets expand: mood === editorial",
  expandedBullets.mood,
  "editorial",
);

// expandToScene determinism — same inputs → same output.
const expandedMath2 = expandTemplate("bottom_panel_math", {
  tab: "FACT 01",
  title: "8 SAAL MEIN<br>4.7X RETURN",
  rows: [
    { num: "₹2,800", lab: "2017 issue" },
    { num: "₹13,400", lab: "today", win: true },
    { num: "= 4.7X", lab: "tax-free", win: true },
  ],
});
assertDeepEq(
  "math expand: deterministic (same input → same output)",
  expandedMath,
  expandedMath2,
);

// expandToScene clamps at 3 rows / 3 bullets.
const expandedMathOverflow = expandTemplate("bottom_panel_math", {
  rows: [
    { num: "1", lab: "a" },
    { num: "2", lab: "b" },
    { num: "3", lab: "c" },
    { num: "4", lab: "d" },
  ],
});
assertEq(
  "math expand: clamps at 3 rows (4th row ignored, no row4Num)",
  expandedMathOverflow.secondary?.cssAnimationProps?.row4Num,
  undefined,
);
assertEq(
  "math expand: 3rd row preserved at clamp boundary",
  expandedMathOverflow.secondary?.cssAnimationProps?.row3Num,
  "3",
);

// ════════════════════════════════════════════════════════════════
// (8) Inline editor branches in SceneCard.tsx
// ════════════════════════════════════════════════════════════════

console.log("\n── (8) Inline editor branches ──");

assertContains(
  "SceneCard.tsx: branch for animId === 'bottom-panel-math'",
  sceneCardSource,
  'animId === "bottom-panel-math"',
);
assertContains(
  "SceneCard.tsx: branch for animId === 'bottom-panel-bullets'",
  sceneCardSource,
  'animId === "bottom-panel-bullets"',
);
// math editor references row${i}Num / row${i}Lab / row${i}Win
assertContains(
  "SceneCard.tsx: math editor references row${i}Num key shape",
  sceneCardSource,
  "`row${i}Num`",
);
assertContains(
  "SceneCard.tsx: math editor references row${i}Win key shape",
  sceneCardSource,
  "`row${i}Win`",
);
// bullets editor references bullet${i}
assertContains(
  "SceneCard.tsx: bullets editor references bullet${i} key shape",
  sceneCardSource,
  "`bullet${i}`",
);

// ════════════════════════════════════════════════════════════════
// (9) Planner block — extension
// ════════════════════════════════════════════════════════════════

console.log("\n── (9) Planner block extension ──");

// v0.31.0a — Widened from "four landed" to a count-agnostic check.
// The v0.29.0e phase set the header to "four landed"; v0.31.0a
// extends to "six landed" as P04 ships. Future cookbook phases
// will keep advancing the count, so this assertion now checks for
// the stable prefix ("Cookbook patterns (v29 —") and the
// "more pending" suffix instead of pinning the exact word. The
// v29_0eBottomPanel-specific contract this assertion was guarding
// (that the v29 cookbook block exists and is open-ended) survives
// the widening; the count itself is locked by the dedicated phase
// smoke (v0.31.0a does this in v31_0aSidebySide.smoke.mjs).
assertContains(
  "compositionPlannerPrompt.js: v29 cookbook header present and open-ended",
  plannerSource,
  "Cookbook patterns (v29 —",
);
assertContains(
  "compositionPlannerPrompt.js: v29 cookbook header still ends with 'more pending'",
  plannerSource,
  "more pending)",
);
assertNotContains(
  "compositionPlannerPrompt.js: NO longer says 'first two'",
  plannerSource,
  "v29 — first two",
);

// New "Don't" line wires multi-row data redirect to bottom_panel_math.
// (planner file is a JS template literal; backticks inside it are
//  written as `\`` on disk, so needles include the backslash.)
assertContains(
  "compositionPlannerPrompt.js: 'Don't' redirect points to bottom_panel_math",
  plannerSource,
  "successor to v28's \\`data_reveal\\`",
);
// New "Don't stack back-to-back" rule.
assertContains(
  "compositionPlannerPrompt.js: 'Don't stack' rule for P02 pair",
  plannerSource,
  "Don't** stack \\`bottom_panel_math\\` and \\`bottom_panel_bullets\\`",
);

// Programmatic — v29 prompt body contains both new templates.
const v29Prompt = buildAssemblerPrompt({
  rendererFormatVersion: "v29",
  brief: { masterVideoHasSpeakerHand: true },
  storyboard: {
    scenes: [
      { id: "s1", durationSec: 4, voice: "₹13,400 per gram." },
      { id: "s2", durationSec: 5, voice: "BIS hallmarked." },
    ],
  },
});
assertContains(
  "v29 prompt body: names bottom_panel_math template",
  v29Prompt,
  "bottom_panel_math",
);
assertContains(
  "v29 prompt body: names bottom_panel_bullets template",
  v29Prompt,
  "bottom_panel_bullets",
);
assertContains(
  "v29 prompt body: still names bigstat_takeover (existing)",
  v29Prompt,
  "bigstat_takeover",
);
assertContains(
  "v29 prompt body: still names stamp_verdict (existing)",
  v29Prompt,
  "stamp_verdict",
);

// v28 prompt body must NOT contain the new templates (v29-only gate).
const v28Prompt = buildAssemblerPrompt({
  rendererFormatVersion: "v28",
  brief: { masterVideoHasSpeakerHand: true },
  storyboard: {
    scenes: [{ id: "s1", durationSec: 4, voice: "₹13,400 per gram." }],
  },
});
assertNotContains(
  "v28 prompt body: does NOT name bottom_panel_math (v29-only)",
  v28Prompt,
  "bottom_panel_math",
);
assertNotContains(
  "v28 prompt body: does NOT name bottom_panel_bullets (v29-only)",
  v28Prompt,
  "bottom_panel_bullets",
);

// ════════════════════════════════════════════════════════════════
// (10) package.json
// ════════════════════════════════════════════════════════════════

console.log("\n── (10) package.json ──");

assertTruthy(
  `package.json version is 0.29.0-e or later (got ${packageJson.version})`,
  packageJson.version === "0.29.0-e" || packageJson.version > "0.29.0-e",
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n${failures === 0 ? "✓" : "✗"} v0.29.0e bottom-panel smokes: ${passes} passed, ${failures} failed`,
);
process.exit(failures === 0 ? 0 : 1);
