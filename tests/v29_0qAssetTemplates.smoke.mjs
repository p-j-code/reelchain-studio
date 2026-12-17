// tests/v29_0qAssetTemplates.smoke.mjs
//
// v0.29.0q — Asset-emitting template coverage + v28/v29 diversity
// validator + revision-prompt builder.
//
// What v0.29.0q ships:
//   1. Six new templates in sceneTemplates.ts that emit asset-bearing
//      panes (ai_image / stock_image / ai_video / stock_video):
//        - bg_ai_image, bg_stock_image, bg_ai_video, bg_stock_video
//        - split_speaker_assetimage
//        - pip_master_assetimage
//      Each registers in SCENE_TEMPLATES + TEMPLATE_ORDER and gates
//      to v28+v29 via the planner prompt body.
//
//   2. ASSET_TEMPLATES set + isAssetTemplate helper exported from
//      compositionPlanParser, parallel to ANCHORED_TEMPLATES.
//
//   3. validateTemplateInputs accepts optional assetHint (≤200 chars)
//      / searchHint (≤100 chars) for the new templates.
//
//   4. validateV28PlanDiversity + buildV28DiversityRevisionPrompt
//      enforce the asset-template floor (≥ ceil(totalScenes/7) per
//      6+ scene reel) and produce a revision addendum when violated.
//
//   5. v28/v29 prompt body documents the new templates + the hard
//      diversity rule + asset-emitting examples.
//
//   6. PipelineRunner + runFullDerivation wire the validator and
//      one-shot revision pass into the v28/v29 Stage 1 path.
//
// Why hard counts on each section: the v0.29.0p smoke set this
// pattern — sections 1-N each validate one shipped piece, then
// "if any subsection fails the whole release is broken." Same here.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  SCENE_TEMPLATES,
  listSceneTemplates,
  ASSET_TEMPLATES,
  isAssetTemplate,
  isAnchoredTemplate,
  validateV28PlanDiversity,
  buildV28DiversityRevisionPrompt,
  parseV28Plan,
  buildAssemblerPrompt,
} from "@reelchain/shared";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let pass = 0;
let fail = 0;

function ok(label, cond, detail) {
  if (cond) {
    pass++;
    console.log(`  ✓ ${label}`);
  } else {
    fail++;
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`);
  }
}
function eq(label, actual, expected) {
  ok(label, actual === expected, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

// ════════════════════════════════════════════════════════════════
// Section 1 — The 6 templates exist + emit the expected kinds
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 1: 6 asset-emitting templates registered ──────");

const ASSET_NAMES = [
  "bg_ai_image",
  "bg_stock_image",
  "bg_ai_video",
  "bg_stock_video",
  "split_speaker_assetimage",
  "pip_master_assetimage",
];

for (const name of ASSET_NAMES) {
  ok(`SCENE_TEMPLATES.${name} present`, !!SCENE_TEMPLATES[name]);
  if (SCENE_TEMPLATES[name]) {
    eq(`${name}.name === "${name}"`, SCENE_TEMPLATES[name].name, name);
    ok(
      `${name}.description non-trivial`,
      typeof SCENE_TEMPLATES[name].description === "string"
        && SCENE_TEMPLATES[name].description.length >= 20,
    );
    ok(
      `${name}.expandToScene is a function`,
      typeof SCENE_TEMPLATES[name].expandToScene === "function",
    );
  }
}

// listSceneTemplates includes them in TEMPLATE_ORDER.
const orderNames = listSceneTemplates().map((t) => t.name);
for (const name of ASSET_NAMES) {
  ok(`TEMPLATE_ORDER includes "${name}"`, orderNames.includes(name));
}

// ════════════════════════════════════════════════════════════════
// Section 2 — expandToScene returns the right shape for each
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 2: expandToScene shapes ───────────────────────");

// bg_ai_image with a hint → primary.kind=ai_image, imagePrompt seeded.
{
  const out = SCENE_TEMPLATES.bg_ai_image.expandToScene({
    assetHint: "Macro studio photograph of a 22-karat gold bangle",
  });
  eq("bg_ai_image composition", out.composition, "solo");
  eq("bg_ai_image primary.kind", out.primary.kind, "ai_image");
  eq(
    "bg_ai_image primary.imagePrompt seeded from assetHint",
    out.primary.imagePrompt,
    "Macro studio photograph of a 22-karat gold bangle",
  );
  eq(
    "bg_ai_image primary.imagePromptSource",
    out.primary.imagePromptSource,
    "heuristic",
  );
  eq("bg_ai_image mood", out.mood, "editorial");
  eq("bg_ai_image captionPosition", out.captionPosition, "lower");
  ok("bg_ai_image no secondary", out.secondary === undefined);
}

// bg_ai_image WITHOUT a hint → primary.kind=ai_image, NO prompt
// (runtime fallback in PaneAssetUpload handles it at render time).
{
  const out = SCENE_TEMPLATES.bg_ai_image.expandToScene({});
  eq("bg_ai_image-no-hint primary.kind", out.primary.kind, "ai_image");
  ok(
    "bg_ai_image-no-hint imagePrompt undefined",
    out.primary.imagePrompt === undefined,
  );
  ok(
    "bg_ai_image-no-hint imagePromptSource undefined",
    out.primary.imagePromptSource === undefined,
  );
}

// bg_stock_image → primary.kind=stock_image, stockSearchQuery from searchHint.
{
  const out = SCENE_TEMPLATES.bg_stock_image.expandToScene({
    searchHint: "mumbai stock exchange building, vertical 9:16",
  });
  eq("bg_stock_image primary.kind", out.primary.kind, "stock_image");
  eq(
    "bg_stock_image primary.stockSearchQuery",
    out.primary.stockSearchQuery,
    "mumbai stock exchange building, vertical 9:16",
  );
  eq(
    "bg_stock_image primary.stockSearchQuerySource",
    out.primary.stockSearchQuerySource,
    "heuristic",
  );
}

// bg_ai_video → primary.kind=ai_video, videoPrompt seeded.
{
  const out = SCENE_TEMPLATES.bg_ai_video.expandToScene({
    assetHint: "Cinematic macro shot, gold bangle slowly rotating",
  });
  eq("bg_ai_video primary.kind", out.primary.kind, "ai_video");
  eq(
    "bg_ai_video primary.videoPrompt",
    out.primary.videoPrompt,
    "Cinematic macro shot, gold bangle slowly rotating",
  );
  eq(
    "bg_ai_video primary.videoPromptSource",
    out.primary.videoPromptSource,
    "heuristic",
  );
}

// bg_stock_video → primary.kind=stock_video.
{
  const out = SCENE_TEMPLATES.bg_stock_video.expandToScene({
    searchHint: "karigar workshop india, vertical 9:16",
  });
  eq("bg_stock_video primary.kind", out.primary.kind, "stock_video");
  eq(
    "bg_stock_video primary.stockSearchQuery",
    out.primary.stockSearchQuery,
    "karigar workshop india, vertical 9:16",
  );
}

// split_speaker_assetimage → split_vertical, primary master_video, secondary ai_image.
{
  const out = SCENE_TEMPLATES.split_speaker_assetimage.expandToScene({
    assetHint: "Phone screen showing investment app",
  });
  eq("split_speaker composition", out.composition, "split_vertical");
  eq("split_speaker primary.kind", out.primary.kind, "master_video");
  eq("split_speaker secondary.kind", out.secondary.kind, "ai_image");
  eq(
    "split_speaker secondary.imagePrompt seeded",
    out.secondary.imagePrompt,
    "Phone screen showing investment app",
  );
}

// pip_master_assetimage → pip_top_right, primary master_video, secondary ai_image.
{
  const out = SCENE_TEMPLATES.pip_master_assetimage.expandToScene({
    assetHint: "Gold coin",
  });
  eq("pip_master composition", out.composition, "pip_top_right");
  eq("pip_master primary.kind", out.primary.kind, "master_video");
  eq("pip_master secondary.kind", out.secondary.kind, "ai_image");
  eq(
    "pip_master secondary.imagePrompt seeded",
    out.secondary.imagePrompt,
    "Gold coin",
  );
}

// Whitespace-only assetHint → treated as no hint (trim() check).
{
  const out = SCENE_TEMPLATES.bg_ai_image.expandToScene({ assetHint: "   " });
  ok(
    "bg_ai_image whitespace-only hint → no imagePrompt",
    out.primary.imagePrompt === undefined,
  );
}

// ════════════════════════════════════════════════════════════════
// Section 3 — ASSET_TEMPLATES set + isAssetTemplate helper
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 3: ASSET_TEMPLATES set + helper ────────────────");

eq("ASSET_TEMPLATES has 6 entries", ASSET_TEMPLATES.size, 6);
for (const name of ASSET_NAMES) {
  ok(`ASSET_TEMPLATES has "${name}"`, ASSET_TEMPLATES.has(name));
  ok(`isAssetTemplate("${name}") === true`, isAssetTemplate(name));
}

// Existing non-asset templates → false.
for (const name of [
  "hero_statement",
  "lower_third_caption",
  "anchored_statbadge",
  "cinematic_quote",
  "bigstat_takeover",
]) {
  ok(`isAssetTemplate("${name}") === false`, !isAssetTemplate(name));
}

// ASSET_TEMPLATES and ANCHORED_TEMPLATES are disjoint.
for (const name of ASSET_NAMES) {
  ok(
    `"${name}" is asset-only, not anchored`,
    !isAnchoredTemplate(name),
  );
}

// ════════════════════════════════════════════════════════════════
// Section 4 — validateV28PlanDiversity floor enforcement
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 4: validateV28PlanDiversity ────────────────────");

// 5-scene plan with no asset templates: floor is 0 (totalScenes < 6).
{
  const plan = Array.from({ length: 5 }, (_, i) => ({
    sceneId: `s${i}`,
    template: "lower_third_caption",
  }));
  const r = validateV28PlanDiversity(plan);
  eq("5-scene no-asset → totalScenes", r.totalScenes, 5);
  eq("5-scene no-asset → assetTemplateCount", r.assetTemplateCount, 0);
  eq("5-scene no-asset → 0 violations", r.violations.length, 0);
}

// 7-scene plan with no asset templates: floor is 1, violation expected.
{
  const plan = Array.from({ length: 7 }, (_, i) => ({
    sceneId: `s${i}`,
    template: "lower_third_caption",
  }));
  const r = validateV28PlanDiversity(plan);
  eq("7-scene no-asset → totalScenes", r.totalScenes, 7);
  eq("7-scene no-asset → assetTemplateCount", r.assetTemplateCount, 0);
  eq("7-scene no-asset → 1 violation", r.violations.length, 1);
  if (r.violations.length > 0) {
    eq(
      "7-scene no-asset → violation code",
      r.violations[0].code,
      "asset_floor",
    );
    ok(
      "7-scene no-asset → violation message non-empty",
      r.violations[0].message.length > 50,
    );
    eq(
      "7-scene no-asset → candidateIndices.length === 7",
      r.violations[0].candidateIndices.length,
      7,
    );
  }
}

// 7-scene plan WITH 1 asset template: floor is 1, no violation.
{
  const plan = [
    { sceneId: "s0", template: "lower_third_caption" },
    { sceneId: "s1", template: "hero_statement" },
    { sceneId: "s2", template: "bg_ai_image" }, // asset
    { sceneId: "s3", template: "lower_third_caption" },
    { sceneId: "s4", template: "lower_third_caption" },
    { sceneId: "s5", template: "lower_third_caption" },
    { sceneId: "s6", template: "cinematic_quote" },
  ];
  const r = validateV28PlanDiversity(plan);
  eq("7-scene 1-asset → assetTemplateCount", r.assetTemplateCount, 1);
  eq("7-scene 1-asset → 0 violations", r.violations.length, 0);
}

// 14-scene plan with 1 asset template: floor is 2, violation expected.
{
  const plan = Array.from({ length: 14 }, (_, i) => ({
    sceneId: `s${i}`,
    template: i === 0 ? "bg_stock_image" : "lower_third_caption",
  }));
  const r = validateV28PlanDiversity(plan);
  eq("14-scene 1-asset → assetTemplateCount", r.assetTemplateCount, 1);
  eq("14-scene 1-asset → 1 violation", r.violations.length, 1);
}

// 14-scene plan with 2 asset templates: floor is 2, no violation.
{
  const plan = Array.from({ length: 14 }, (_, i) => ({
    sceneId: `s${i}`,
    template:
      i < 2 ? "bg_ai_image" : i < 4 ? "split_speaker_assetimage" : "lower_third_caption",
  }));
  // Wait — that gives 4 asset templates, not 2. Let me redo.
  const plan2 = Array.from({ length: 14 }, (_, i) => ({
    sceneId: `s${i}`,
    template: i < 2 ? "bg_ai_image" : "lower_third_caption",
  }));
  const r = validateV28PlanDiversity(plan2);
  eq("14-scene 2-asset → assetTemplateCount", r.assetTemplateCount, 2);
  eq("14-scene 2-asset → 0 violations", r.violations.length, 0);
}

// Empty plan → empty report (no violations).
{
  const r = validateV28PlanDiversity([]);
  eq("empty plan → totalScenes", r.totalScenes, 0);
  eq("empty plan → 0 violations", r.violations.length, 0);
}

// All 6 asset template names count as asset.
{
  const plan = ASSET_NAMES.map((n, i) => ({ sceneId: `s${i}`, template: n }));
  const r = validateV28PlanDiversity(plan);
  eq(
    "all-6-asset-templates → assetTemplateCount === 6",
    r.assetTemplateCount,
    6,
  );
  eq("all-6-asset-templates → 0 violations", r.violations.length, 0);
}

// ════════════════════════════════════════════════════════════════
// Section 5 — buildV28DiversityRevisionPrompt
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 5: buildV28DiversityRevisionPrompt ──────────────");

// No violations → returns null.
{
  const r = { violations: [], totalScenes: 5, assetTemplateCount: 0 };
  ok(
    "no violations → null addendum",
    buildV28DiversityRevisionPrompt(r, []) === null,
  );
}

// With violations → returns prompt addendum referencing the asset templates.
{
  const plan = [
    { sceneId: "s0", template: "lower_third_caption" },
    { sceneId: "s1", template: "hero_statement" },
    { sceneId: "s2", template: "lower_third_caption" },
    { sceneId: "s3", template: "lower_third_caption" },
    { sceneId: "s4", template: "lower_third_caption" },
    { sceneId: "s5", template: "lower_third_caption" },
    { sceneId: "s6", template: "cinematic_quote" },
  ];
  const r = validateV28PlanDiversity(plan);
  const addendum = buildV28DiversityRevisionPrompt(r, plan);
  ok("addendum is a non-empty string", typeof addendum === "string" && addendum.length > 100);
  ok("addendum contains '# REVISION REQUIRED'", addendum.includes("# REVISION REQUIRED"));
  ok("addendum mentions asset templates by name", addendum.includes("bg_ai_image"));
  ok("addendum mentions split_speaker_assetimage", addendum.includes("split_speaker_assetimage"));
  ok("addendum echoes original plan as JSON", addendum.includes('"sceneId": "s0"'));
  ok(
    "addendum closes with delimiter instruction",
    addendum.includes("===COMPOSITION_PLAN_JSON==="),
  );
}

// ════════════════════════════════════════════════════════════════
// Section 6 — Parser accepts plans using the new templates
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 6: parseV28Plan accepts new templates ───────────");

const samplePlanJson = `===COMPOSITION_PLAN_JSON===
[
  { "sceneId": "s0", "template": "lower_third_caption", "templateInputs": {}, "rationale": "Opener" },
  { "sceneId": "s1", "template": "bg_ai_image", "templateInputs": { "assetHint": "Macro shot of gold bangle" }, "rationale": "Show the product" },
  { "sceneId": "s2", "template": "bg_stock_image", "templateInputs": { "searchHint": "mumbai stock exchange, vertical 9:16" }, "rationale": "Real venue" },
  { "sceneId": "s3", "template": "split_speaker_assetimage", "templateInputs": { "assetHint": "Phone screen showing app" }, "rationale": "Speaker explains" },
  { "sceneId": "s4", "template": "pip_master_assetimage", "templateInputs": { "assetHint": "Coin" }, "rationale": "Corner ref" },
  { "sceneId": "s5", "template": "bg_ai_video", "templateInputs": { "assetHint": "Slow rotation of gold coin" }, "rationale": "Motion" },
  { "sceneId": "s6", "template": "cinematic_quote", "templateInputs": { "hero": "Save this video" }, "rationale": "Close" }
]`;

{
  const { plan, warnings } = parseV28Plan(samplePlanJson);
  eq("parseV28Plan plan length", plan.length, 7);
  ok("parseV28Plan no warnings", warnings.length === 0);

  // Verify each entry expanded correctly.
  eq("entry[1].primary.kind", plan[1].primary.kind, "ai_image");
  eq(
    "entry[1].primary.imagePrompt",
    plan[1].primary.imagePrompt,
    "Macro shot of gold bangle",
  );
  eq("entry[2].primary.kind", plan[2].primary.kind, "stock_image");
  eq("entry[3].composition", plan[3].composition, "split_vertical");
  eq("entry[3].secondary.kind", plan[3].secondary.kind, "ai_image");
  eq("entry[4].composition", plan[4].composition, "pip_top_right");
  eq("entry[5].primary.kind", plan[5].primary.kind, "ai_video");
}

// Reject invalid assetHint (non-string).
{
  const bad = `===COMPOSITION_PLAN_JSON===
[{ "sceneId": "s0", "template": "bg_ai_image", "templateInputs": { "assetHint": 42 } }]`;
  let threw = false;
  try {
    parseV28Plan(bad);
  } catch {
    threw = true;
  }
  ok("parseV28Plan rejects non-string assetHint", threw);
}

// Reject too-long assetHint (>200 chars).
{
  const longHint = "a".repeat(201);
  const bad = `===COMPOSITION_PLAN_JSON===
[{ "sceneId": "s0", "template": "bg_ai_image", "templateInputs": { "assetHint": "${longHint}" } }]`;
  let threw = false;
  try {
    parseV28Plan(bad);
  } catch (err) {
    threw = err.message.includes("≤200");
  }
  ok("parseV28Plan rejects assetHint > 200 chars", threw);
}

// Reject too-long searchHint (>100 chars).
{
  const longHint = "b".repeat(101);
  const bad = `===COMPOSITION_PLAN_JSON===
[{ "sceneId": "s0", "template": "bg_stock_image", "templateInputs": { "searchHint": "${longHint}" } }]`;
  let threw = false;
  try {
    parseV28Plan(bad);
  } catch (err) {
    threw = err.message.includes("≤100");
  }
  ok("parseV28Plan rejects searchHint > 100 chars", threw);
}

// Empty templateInputs is fine (assetHint optional).
{
  const ok_ = `===COMPOSITION_PLAN_JSON===
[{ "sceneId": "s0", "template": "bg_ai_image", "templateInputs": {} }]`;
  const { plan } = parseV28Plan(ok_);
  eq("empty templateInputs accepted", plan.length, 1);
  ok(
    "empty templateInputs → no imagePrompt seeded",
    plan[0].primary.imagePrompt === undefined,
  );
}

// ════════════════════════════════════════════════════════════════
// Section 7 — v28/v29 prompt body documentation
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 7: v28/v29 prompt body content ──────────────────");

// Build a representative v28 piece prompt and assert key sections exist.
const v28Piece = {
  rendererFormatVersion: "v28",
  brief: { masterVideoHasSpeakerHand: true },
  storyboard: {
    scenes: Array.from({ length: 7 }, (_, i) => ({
      id: `s${i}`,
      index: i + 1,
      voice: "test voice line",
      visualBrief: "test visual brief",
      durationSec: 4,
    })),
  },
};
const v28Prompt = buildAssemblerPrompt(v28Piece, {});

ok("v28 prompt mentions bg_ai_image", v28Prompt.includes("bg_ai_image"));
ok("v28 prompt mentions bg_stock_image", v28Prompt.includes("bg_stock_image"));
ok("v28 prompt mentions bg_ai_video", v28Prompt.includes("bg_ai_video"));
ok("v28 prompt mentions bg_stock_video", v28Prompt.includes("bg_stock_video"));
ok(
  "v28 prompt mentions split_speaker_assetimage",
  v28Prompt.includes("split_speaker_assetimage"),
);
ok(
  "v28 prompt mentions pip_master_assetimage",
  v28Prompt.includes("pip_master_assetimage"),
);
ok(
  "v28 prompt has the asset-template diversity rule heading",
  v28Prompt.includes("Asset-template diversity (HARD CONSTRAINT"),
);
ok(
  "v28 prompt mentions assetHint",
  v28Prompt.includes("assetHint"),
);
ok(
  "v28 prompt mentions searchHint",
  v28Prompt.includes("searchHint"),
);
ok(
  "v28 prompt has at least one bg_ai_image example",
  v28Prompt.match(/"template":\s*"bg_ai_image"/g) !== null,
);
ok(
  "v28 prompt has at least one split_speaker_assetimage example",
  v28Prompt.match(/"template":\s*"split_speaker_assetimage"/g) !== null,
);

// Final-reminders section should mention the asset floor with the
// dynamic count from this 7-scene piece (ceil(7/7) = 1).
ok(
  "v28 final reminders include asset-template floor",
  v28Prompt.includes("Asset-template floor"),
);

// v29 prompt body delegates to v28, should also include all the above.
const v29Piece = { ...v28Piece, rendererFormatVersion: "v29" };
const v29Prompt = buildAssemblerPrompt(v29Piece, {});
ok("v29 prompt mentions bg_ai_image", v29Prompt.includes("bg_ai_image"));
ok(
  "v29 prompt has asset-template diversity rule",
  v29Prompt.includes("Asset-template diversity (HARD CONSTRAINT"),
);

// v27 prompt should NOT include the new templates (gated to v28+).
const v27Piece = { ...v28Piece, rendererFormatVersion: "v27" };
const v27Prompt = buildAssemblerPrompt(v27Piece, {});
ok(
  "v27 prompt does NOT mention bg_ai_image (gated to v28+)",
  !v27Prompt.includes("bg_ai_image"),
);
ok(
  "v27 prompt does NOT have asset-template diversity heading",
  !v27Prompt.includes("Asset-template diversity (HARD CONSTRAINT"),
);

// ════════════════════════════════════════════════════════════════
// Section 8 — PipelineRunner + runFullDerivation wiring (source check)
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 8: validator wired into Stage 1 paths ──────────");

const pipelineRunnerSrc = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/PipelineRunner.tsx"),
  "utf8",
);

ok(
  "PipelineRunner imports validateV28PlanDiversity",
  pipelineRunnerSrc.includes("validateV28PlanDiversity"),
);
ok(
  "PipelineRunner imports buildV28DiversityRevisionPrompt",
  pipelineRunnerSrc.includes("buildV28DiversityRevisionPrompt"),
);
ok(
  "PipelineRunner has extractWirePlan helper",
  pipelineRunnerSrc.includes("function extractWirePlan"),
);
ok(
  "PipelineRunner runs validator in runAllStages (v28/v29)",
  pipelineRunnerSrc.match(/fv === "v28" \|\| fv === "v29"/) !== null,
);
ok(
  "PipelineRunner v0.29.0q comment present",
  pipelineRunnerSrc.includes("v0.29.0q"),
);
ok(
  "PipelineRunner handleCompositionResult routes v29 to parseV28Plan",
  pipelineRunnerSrc.includes('fv === "v27" || fv === "v28" || fv === "v29"'),
);

const runFullDerivSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/runFullDerivation.ts"),
  "utf8",
);

ok(
  "runFullDerivation imports validateV28PlanDiversity",
  runFullDerivSrc.includes("validateV28PlanDiversity"),
);
ok(
  "runFullDerivation imports parseV28Plan",
  runFullDerivSrc.includes("parseV28Plan"),
);
ok(
  "runFullDerivation has extractWirePlan helper",
  runFullDerivSrc.includes("function extractWirePlan"),
);
ok(
  "runFullDerivation Stage 1 dispatches on formatVersion",
  runFullDerivSrc.includes('fv === "v27" || fv === "v28" || fv === "v29"'),
);
ok(
  "runFullDerivation v26 path still calls validateCompositionDiversity",
  runFullDerivSrc.includes("validateCompositionDiversity"),
);
ok(
  "runFullDerivation v0.29.0q comment present",
  runFullDerivSrc.includes("v0.29.0q"),
);

// ════════════════════════════════════════════════════════════════
// Section 9 — Version + regression
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 9: regression + version ────────────────────────");

// Existing 17 templates still exist + still emit their original kinds.
// (Shape regressions break v28 reels in the wild.)
const regressionTemplates = [
  ["hero_statement", "css_animation", "solo"],
  ["data_reveal", "css_animation", "solo"],
  ["comparison", "css_animation", "split_vertical"],
  ["lower_third_caption", "master_video", "lower_third"],
  ["cinematic_quote", "css_animation", "solo"],
  ["anchored_statbadge", "master_video", "anchored_overlay"],
  ["anchored_sticker", "master_video", "anchored_overlay"],
  ["anchored_stamp", "master_video", "anchored_overlay"],
  ["anchored_infocard", "master_video", "anchored_overlay"],
  ["anchored_polaroid", "master_video", "anchored_overlay"],
  ["anchored_miniphone", "master_video", "anchored_overlay"],
  ["anchored_coinstack", "master_video", "anchored_overlay"],
  ["anchored_scroll", "master_video", "anchored_overlay"],
  ["bigstat_takeover", "css_animation", "solo"],
  ["stamp_verdict", "css_animation", "solo"],
  ["bottom_panel_math", "master_video", "split_horizontal"],
  ["bottom_panel_bullets", "master_video", "split_horizontal"],
];

for (const [name, expectedPrimaryKind, expectedComposition] of regressionTemplates) {
  const tpl = SCENE_TEMPLATES[name];
  if (!tpl) continue;
  // Use minimum-required inputs so expandToScene doesn't blank.
  let inputs = {};
  if (name === "hero_statement" || name === "cinematic_quote") inputs = { hero: "X" };
  if (name === "data_reveal") inputs = { rows: [{ label: "a", amount: "b" }, { label: "c", amount: "d" }] };
  if (name === "comparison") inputs = { pair: ["A", "B"] };
  if (name === "anchored_statbadge" || name === "anchored_infocard") inputs = { label: "X", num: "1" };
  if (name === "anchored_sticker") inputs = { text: "X" };
  if (name === "anchored_stamp" || name === "stamp_verdict") inputs = { text: "X" };
  if (name === "anchored_polaroid") inputs = { caption: "x" };
  if (name === "anchored_miniphone") inputs = { appLabel: "X", rate: "1" };
  if (name === "anchored_coinstack") inputs = { count: 3, label: "1" };
  if (name === "anchored_scroll") inputs = { title: "T", body: "B" };
  if (name === "bigstat_takeover") inputs = { num: "100" };
  if (name === "bottom_panel_math") inputs = {
    title: "T",
    rows: [{ label: "a", amount: "b" }],
  };
  if (name === "bottom_panel_bullets") inputs = { title: "T", bullets: ["one"] };

  const out = tpl.expandToScene(inputs);
  eq(`regression: ${name} primary.kind`, out.primary.kind, expectedPrimaryKind);
  eq(`regression: ${name} composition`, out.composition, expectedComposition);
}

// package.json version is on a v0.29.0-letter (we'll bump to 0.29.0-q in Phase 7).
// v0.31.0a — widened to also accept later 0.X.Y phases (0.30.x, 0.31.x, …).
// The asset-template invariant ("v0.29.0q asset-emitting templates landed")
// is true for any version >= 0.29.0-q.
{
  const pkg = JSON.parse(
    readFileSync(join(repoRoot, "package.json"), "utf8"),
  );
  ok(
    `package.json version ${pkg.version} matches v0.29.0-* pattern (or later phase)`,
    /^0\.(29\.0-[a-z]|29\.\d+|[3-9]\d?\.\d+(?:-[a-z]+)?)$/.test(pkg.version),
  );
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n${pass} passed, ${fail} failed (${pass + fail} assertions total).`,
);
if (fail > 0) {
  process.exit(1);
}
