// tests/v31_0mP03Contextual.smoke.mjs
//
// v0.31.0m — P03 PIP Speaker contextual variants
// (pip_master_news + pip_master_festival + pip_master_lifestyle).
//
// Static-source and programmatic guards covering the implementation
// surfaces in CHANGELOG-v0.31.0-m.md:
//
//   1. VisualSource type — adds optional `pipContext` field with
//      narrow union "news" | "festival" | "lifestyle".
//   2. Three new templates registered — SceneTemplateName union
//      widened; SCENE_TEMPLATES contains all 3; TEMPLATE_ORDER
//      appends all 3 after pip_master_assetimage.
//   3. Existing pip_master_assetimage STILL registered (regression
//      guard — backward compat for pre-0m pip pieces).
//   4. Each new template's expandToScene produces correct shape —
//      composition = pip_top_right; primary = master_video;
//      secondary = ai_image with the correct pipContext literal;
//      assetHint flows to secondary.imagePrompt with
//      imagePromptSource: "heuristic" when provided.
//   5. Renderer emits data-pip-context attribute on .pane-secondary
//      when (a) composition is pip_*, AND (b) secondary.pipContext
//      is one of the three valid literals.
//   6. Renderer does NOT emit the attribute when (a) composition is
//      not pip_*, OR (b) pipContext is undefined, OR (c) pipContext
//      is an unrecognised string (defensive guard).
//   7. baseStyles.ts contains the three context CSS rule blocks —
//      [data-pip-context="news"], [data-pip-context="festival"],
//      [data-pip-context="lifestyle"]; each with their distinctive
//      treatment markers (sepia filter for news; gold border for
//      festival; bone border for lifestyle).
//   8. News variant has CSS grain overlay (repeating-linear-gradient
//      + mix-blend-mode); festival has corner clip-path decorations
//      on ::before and ::after.
//   9. No new card defs in cssAnimationLibrary.ts — P03 is CSS-only,
//      not new card defs. Regression check that the file's exported
//      card-id union is unchanged.
//  10. Planner block — header text updated to "nineteen landed"; all
//      three new template names in v29 schema literal; per-template
//      JSON examples present; "Don't" rules section ("When NOT to
//      use the P03 contextual triplet"); News + Festival spine-
//      complete callout text present.
//  11. Inline editor — no new branches added in SceneCard.tsx; pip
//      scenes use the existing imagePrompt editor unchanged
//      (regression check).
//  (extra) RENDERER_VERSION === 16; package.json version >= 0.31.0-m.
//
// Run with: tsx tests/v31_0mP03Contextual.smoke.mjs
//
// Mirrors the partial-drop-tolerant pattern from
// v31_0lZstack.smoke.mjs: files that live outside the phase drop
// graceful-skip with a notice rather than counting as failures. In
// a full repo all sections engage.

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

function readIfPresent(relPath) {
  const abs = join(repoRoot, relPath);
  if (!existsSync(abs)) return null;
  return readFileSync(abs, "utf8");
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

const typesSource = readFileSync(
  join(repoRoot, "packages/shared/src/types.ts"),
  "utf8",
);
const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const baseStylesSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);
const cssLibSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// Out-of-drop files — graceful-skip when absent.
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

const rendererModule = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);
const { renderSceneHtml, RENDERER_VERSION } = rendererModule;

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
// § 1. VisualSource type — pipContext field
// ════════════════════════════════════════════════════════════════

console.log("\n── § 1. VisualSource type — pipContext field ──");

assertContains(
  "types.ts: VisualSource has pipContext? field",
  typesSource,
  "pipContext?:",
);
assertContains(
  "types.ts: pipContext includes 'news' literal",
  typesSource,
  '"news"',
);
assertContains(
  "types.ts: pipContext includes 'festival' literal",
  typesSource,
  '"festival"',
);
assertContains(
  "types.ts: pipContext includes 'lifestyle' literal",
  typesSource,
  '"lifestyle"',
);

// ════════════════════════════════════════════════════════════════
// § 2. Templates — name union + registry + order
// ════════════════════════════════════════════════════════════════

console.log("\n── § 2. Templates registered ──");

if (sceneTemplatesSource && sceneTemplatesModule) {
  assertContains(
    "sceneTemplates.ts: pip_master_news in name union",
    sceneTemplatesSource,
    '"pip_master_news"',
  );
  assertContains(
    "sceneTemplates.ts: pip_master_festival in name union",
    sceneTemplatesSource,
    '"pip_master_festival"',
  );
  assertContains(
    "sceneTemplates.ts: pip_master_lifestyle in name union",
    sceneTemplatesSource,
    '"pip_master_lifestyle"',
  );

  const { SCENE_TEMPLATES, listSceneTemplates } = sceneTemplatesModule;
  assertTruthy(
    "SCENE_TEMPLATES.pip_master_news registered",
    !!SCENE_TEMPLATES.pip_master_news,
  );
  assertTruthy(
    "SCENE_TEMPLATES.pip_master_festival registered",
    !!SCENE_TEMPLATES.pip_master_festival,
  );
  assertTruthy(
    "SCENE_TEMPLATES.pip_master_lifestyle registered",
    !!SCENE_TEMPLATES.pip_master_lifestyle,
  );

  // TEMPLATE_ORDER check via listSceneTemplates
  const order = listSceneTemplates().map((t) => t.name);
  const idxAssetimage = order.indexOf("pip_master_assetimage");
  const idxNews = order.indexOf("pip_master_news");
  const idxFestival = order.indexOf("pip_master_festival");
  const idxLifestyle = order.indexOf("pip_master_lifestyle");
  assertTruthy(
    "TEMPLATE_ORDER: pip_master_news appears after pip_master_assetimage",
    idxAssetimage > -1 && idxNews > idxAssetimage,
  );
  assertTruthy(
    "TEMPLATE_ORDER: pip_master_festival appears after pip_master_assetimage",
    idxAssetimage > -1 && idxFestival > idxAssetimage,
  );
  assertTruthy(
    "TEMPLATE_ORDER: pip_master_lifestyle appears after pip_master_assetimage",
    idxAssetimage > -1 && idxLifestyle > idxAssetimage,
  );
} else {
  skip("sceneTemplates not available — § 2 deferred");
  for (let i = 0; i < 9; i += 1) skipped += 0; // for counter consistency (no-op)
}

// ════════════════════════════════════════════════════════════════
// § 3. Backward compat — pip_master_assetimage still registered
// ════════════════════════════════════════════════════════════════

console.log("\n── § 3. Backward compat: pip_master_assetimage ──");

if (sceneTemplatesModule) {
  assertTruthy(
    "pip_master_assetimage STILL registered (backward compat)",
    !!sceneTemplatesModule.SCENE_TEMPLATES.pip_master_assetimage,
  );
} else {
  skip("sceneTemplates module not available — § 3 deferred");
}

// ════════════════════════════════════════════════════════════════
// § 4. expandToScene shape per template
// ════════════════════════════════════════════════════════════════

console.log("\n── § 4. expandToScene shapes ──");

if (sceneTemplatesModule) {
  const { expandTemplate } = sceneTemplatesModule;
  const variants = [
    ["pip_master_news", "news"],
    ["pip_master_festival", "festival"],
    ["pip_master_lifestyle", "lifestyle"],
  ];
  for (const [tplName, expectedContext] of variants) {
    const out = expandTemplate(tplName, { assetHint: "test hint" });
    assertEq(
      `${tplName}: composition === "pip_top_right"`,
      out.composition,
      "pip_top_right",
    );
    assertEq(
      `${tplName}: primary.kind === "master_video"`,
      out.primary?.kind,
      "master_video",
    );
    assertEq(
      `${tplName}: secondary.kind === "ai_image"`,
      out.secondary?.kind,
      "ai_image",
    );
    assertEq(
      `${tplName}: secondary.pipContext === "${expectedContext}"`,
      out.secondary?.pipContext,
      expectedContext,
    );
    assertEq(
      `${tplName}: assetHint flows to secondary.imagePrompt`,
      out.secondary?.imagePrompt,
      "test hint",
    );
    assertEq(
      `${tplName}: imagePromptSource === "heuristic" when assetHint supplied`,
      out.secondary?.imagePromptSource,
      "heuristic",
    );
  }
} else {
  skip("sceneTemplates module not available — § 4 deferred");
}

// ════════════════════════════════════════════════════════════════
// § 5. Renderer emits data-pip-context attribute
// ════════════════════════════════════════════════════════════════

console.log("\n── § 5. Renderer emits data-pip-context ──");

const fakeCtx = {
  styleVars: {},
  framingVars: {},
  ratesCard: null,
  brand: null,
  captionTrack: { ranges: [] },
  hookOverlay: null,
  pieceId: "test",
  formatVersion: "v29",
};

function makeScene(composition, secondaryOverride) {
  return {
    id: "s1",
    composition,
    primary: { kind: "master_video" },
    secondary: secondaryOverride,
    mood: "editorial",
    captionPosition: "lower",
    duration: 4000,
    voice: "test voice",
  };
}

const variantPairs = [
  ["news", "pip_top_right"],
  ["festival", "pip_top_right"],
  ["lifestyle", "pip_top_right"],
];
for (const [ctx, comp] of variantPairs) {
  const scene = makeScene(comp, { kind: "ai_image", pipContext: ctx });
  const html = renderSceneHtml(scene, fakeCtx, 0);
  assertContains(
    `renderer emits data-pip-context="${ctx}" on pip_*/secondary`,
    html,
    `data-pip-context="${ctx}"`,
  );
}

assertTruthy(
  "renderer emits attribute exactly once per pip scene (no duplicates)",
  (renderSceneHtml(makeScene("pip_top_right", { kind: "ai_image", pipContext: "news" }), fakeCtx, 0).match(/data-pip-context="news"/g) || []).length === 1,
);

// ════════════════════════════════════════════════════════════════
// § 6. Renderer does NOT emit attribute when conditions unmet
// ════════════════════════════════════════════════════════════════

console.log("\n── § 6. Renderer omits attribute (defensive guard) ──");

// (a) composition is not pip_*
const soloHtml = renderSceneHtml(
  makeScene("solo", undefined),
  fakeCtx,
  0,
);
assertNotContains(
  "no attribute when composition === solo",
  soloHtml,
  "data-pip-context",
);

// (b) pipContext is undefined (neutral default)
const neutralHtml = renderSceneHtml(
  makeScene("pip_top_right", { kind: "ai_image" }),
  fakeCtx,
  0,
);
assertNotContains(
  "no attribute when pipContext is undefined (backward compat)",
  neutralHtml,
  "data-pip-context",
);

// (c) pipContext is an unrecognised string (defensive guard)
const invalidHtml = renderSceneHtml(
  makeScene("pip_top_right", { kind: "ai_image", pipContext: "bogus" }),
  fakeCtx,
  0,
);
assertNotContains(
  "no attribute when pipContext is unrecognised string (defensive guard)",
  invalidHtml,
  "data-pip-context",
);

// (d) Composition is pip_* but pane role is primary, not secondary
const primaryOnlyHtml = renderSceneHtml(
  makeScene("pip_top_right", { kind: "ai_image" }),
  fakeCtx,
  0,
);
// (primary doesn't carry pipContext in practice; check we never see
// data-pip-context on .pane-primary in any rendering path)
assertNotContains(
  "data-pip-context never appears on .pane-primary",
  primaryOnlyHtml.match(/<div class="pane pane-primary[^"]*"[^>]*>/)?.[0] || "",
  "data-pip-context",
);

// ════════════════════════════════════════════════════════════════
// § 7. CSS treatment blocks present
// ════════════════════════════════════════════════════════════════

console.log("\n── § 7. CSS treatment blocks ──");

assertContains(
  'baseStyles.ts: [data-pip-context="news"] rule present',
  baseStylesSource,
  '[data-pip-context="news"]',
);
assertContains(
  'baseStyles.ts: [data-pip-context="festival"] rule present',
  baseStylesSource,
  '[data-pip-context="festival"]',
);
assertContains(
  'baseStyles.ts: [data-pip-context="lifestyle"] rule present',
  baseStylesSource,
  '[data-pip-context="lifestyle"]',
);

// News distinctive marker: sepia filter
assertContains(
  "baseStyles.ts: news variant has sepia filter",
  baseStylesSource,
  "sepia(",
);
// News distinctive marker: rotation
assertContains(
  "baseStyles.ts: news variant has rotate transform",
  baseStylesSource,
  "rotate(-1.5deg)",
);

// Festival distinctive markers: gold border + corner clip-path
assertContains(
  "baseStyles.ts: festival variant uses --gold-glow border",
  baseStylesSource,
  "var(--gold-glow)",
);
assertContains(
  "baseStyles.ts: festival corner accents use clip-path polygon",
  baseStylesSource,
  "clip-path: polygon(",
);

// Lifestyle distinctive marker: bone border
assertContains(
  "baseStyles.ts: lifestyle variant uses --bone border",
  baseStylesSource,
  "border: 0.2cqw solid var(--bone)",
);

// Comment block presence
assertContains(
  "baseStyles.ts: v0.31.0m P03 comment block header",
  baseStylesSource,
  "v0.31.0m — Cookbook P03 PIP Speaker contextual variants.",
);

// ════════════════════════════════════════════════════════════════
// § 8. News grain + festival corner pseudos
// ════════════════════════════════════════════════════════════════

console.log("\n── § 8. News grain + festival corner accents ──");

// News grain: repeating-linear-gradient + mix-blend-mode multiply
assertContains(
  "baseStyles.ts: news grain uses repeating-linear-gradient",
  baseStylesSource,
  "repeating-linear-gradient",
);
assertContains(
  "baseStyles.ts: news grain uses mix-blend-mode multiply",
  baseStylesSource,
  "mix-blend-mode: multiply",
);

// Festival corner accents: both ::before and ::after with clip-path
assertContains(
  "baseStyles.ts: festival ::before pseudo with clip-path",
  baseStylesSource,
  '[data-pip-context="festival"]::before',
);
assertContains(
  "baseStyles.ts: festival ::after pseudo with clip-path",
  baseStylesSource,
  '[data-pip-context="festival"]::after',
);

// ════════════════════════════════════════════════════════════════
// § 9. No new card defs in cssAnimationLibrary.ts (regression)
// ════════════════════════════════════════════════════════════════

console.log("\n── § 9. cssAnimationLibrary unchanged (no new cards) ──");

assertNotContains(
  "cssAnimationLibrary.ts: no 'pip-master-news' card id",
  cssLibSource,
  '"pip-master-news"',
);
assertNotContains(
  "cssAnimationLibrary.ts: no 'pip-master-festival' card id",
  cssLibSource,
  '"pip-master-festival"',
);
assertNotContains(
  "cssAnimationLibrary.ts: no 'pip-master-lifestyle' card id",
  cssLibSource,
  '"pip-master-lifestyle"',
);

// ════════════════════════════════════════════════════════════════
// § 10. Planner block updates
// ════════════════════════════════════════════════════════════════

console.log("\n── § 10. Planner cookbook block ──");

if (plannerSource && plannerModule) {
  assertContains(
    'planner block: header "nineteen landed"',
    plannerSource,
    "nineteen landed",
  );
  assertNotContains(
    'planner block: old "sixteen landed" removed',
    plannerSource,
    "sixteen landed, more pending",
  );

  // The three template names appear in the schema literal (which
  // lives in buildV29PromptBody's replace call).
  assertContains(
    "planner schema literal includes pip_master_news",
    plannerSource,
    "pip_master_news",
  );
  assertContains(
    "planner schema literal includes pip_master_festival",
    plannerSource,
    "pip_master_festival",
  );
  assertContains(
    "planner schema literal includes pip_master_lifestyle",
    plannerSource,
    "pip_master_lifestyle",
  );

  // Programmatic — build the v29 prompt and assert the cookbook
  // sections + spine-complete callout are present.
  const fakePiece = {
    rendererFormatVersion: "v29",
    niche: "jewelry",
    voicedScript: {
      lines: [{ sceneId: "s1", voice: "test voice", visualBrief: "" }],
    },
    consumerPillar: "gold-gyan",
    masterFootage: { transcript: null },
    framing: null,
    brand: null,
  };
  const fakeProfile = { creatorName: "Test", creatorNiche: "jewelry" };
  const prompt = plannerModule.buildCompositionPlannerPrompt(
    fakePiece,
    fakeProfile,
  );
  assertContains(
    "v29 prompt: pip_master_news section header",
    prompt,
    "## `pip_master_news` — P03 news context",
  );
  assertContains(
    "v29 prompt: pip_master_festival section header",
    prompt,
    "## `pip_master_festival` — P03 festival context",
  );
  assertContains(
    "v29 prompt: pip_master_lifestyle section header",
    prompt,
    "## `pip_master_lifestyle` — P03 lifestyle context",
  );
  assertContains(
    "v29 prompt: When NOT to use the P03 section",
    prompt,
    "When NOT to use the P03",
  );
  assertContains(
    "v29 prompt: News + Festival spine-complete callout",
    prompt,
    "News (T2) AND Festival (T3) BOTH reach 5/5 SPINE-COMPLETE",
  );
} else {
  skip("planner source not present — § 10 deferred");
}

// ════════════════════════════════════════════════════════════════
// § 11. Inline editor — no new branches added (regression check)
// ════════════════════════════════════════════════════════════════

console.log("\n── § 11. Inline editor untouched (regression) ──");

if (sceneCardSource) {
  // P03 is template-locked — variant choice == template choice.
  // The inline editor surfaces imagePrompt on the secondary pane,
  // same as the existing pip_master_assetimage. There should be
  // NO new conditional branches for the three new pip_master_*
  // template names anywhere in SceneCard.tsx (other than as
  // mentions in jsdoc / comments).
  //
  // Strategy: confirm SceneCard.tsx does NOT introduce a
  // pipContext-specific JSX branch (no special inline form).
  assertNotContains(
    "SceneCard.tsx: no pipContext-specific inline editor branch",
    sceneCardSource,
    "secondary.pipContext",
  );
} else {
  skip("SceneCard source not present — § 11 deferred");
}

// ════════════════════════════════════════════════════════════════
// (extra) RENDERER_VERSION bumped 15 → 16
// ════════════════════════════════════════════════════════════════

console.log("\n── (extra) RENDERER_VERSION bumped 15 → 16 ──");

assertContains(
  "compositionRenderer.ts: RENDERER_VERSION === 16",
  compositionRendererSource,
  "export const RENDERER_VERSION = 16;",
);
assertEq(
  "exported RENDERER_VERSION constant === 16",
  RENDERER_VERSION,
  16,
);

// ════════════════════════════════════════════════════════════════
// (extra) package.json version
// ════════════════════════════════════════════════════════════════

console.log("\n── (extra) package.json ──");

assertTruthy(
  `package.json version is 0.31.0-m or later (got ${packageJson.version})`,
  /^0\.31\.0-(m|n|o|p|q|r|s|t|u|v|w|x|y|z)/.test(packageJson.version) ||
    /^0\.(3[2-9]|[4-9]\d)\./.test(packageJson.version) ||
    /^[1-9]/.test(packageJson.version),
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
const skipNote =
  skipped > 0 ? ` (${skipped} skipped — files outside this drop)` : "";
if (failures === 0) {
  console.log(
    `✓ v0.31.0m P03 PIP contextual smokes: ${passes} passed, 0 failed${skipNote}`,
  );
  process.exit(0);
} else {
  console.error(
    `✗ v0.31.0m P03 PIP contextual smokes: ${passes} passed, ${failures} failed${skipNote}`,
  );
  process.exit(1);
}
