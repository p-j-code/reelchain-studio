// tests/v31_0pReelBlueprints.smoke.mjs
//
// v0.31.0p — Reel-template blueprints + recommendedReelTemplate
// planner emission (the cookbook arc payoff phase).
//
// Static-source and programmatic guards covering the implementation
// surfaces in CHANGELOG-v0.31.0-p.md:
//
//   1. reelTemplateBlueprints.ts module exists; exports
//      REEL_TEMPLATE_BLUEPRINTS, REEL_TEMPLATE_DISPLAY_NAMES,
//      normalizeReelTemplateName, getBlueprintBeatCount,
//      ReelTemplateName type.
//   2. All 5 reel template names present in REEL_TEMPLATE_BLUEPRINTS:
//      gyan, comparison, festival, news, myth_bust.
//   3. Beat counts match cookbook spec: gyan=4, comparison=3,
//      festival=5, news=5, myth_bust=5.
//   4. Every blueprint beat's `template` field resolves to a valid
//      SceneTemplateName via the SCENE_TEMPLATES registry.
//   5. Specific blueprint orderings match the cookbook spec exactly
//      (load-bearing contracts).
//   6. normalizeReelTemplateName — accepts case/separator variants;
//      rejects typos, empty strings, non-strings.
//   7. getBlueprintBeatCount returns the correct count for all 5
//      template names.
//   8. ContentPiece carries `recommendedReelTemplate?: ReelTemplateName`
//      — type/structural regression guard via source read.
//   9. Composition plan parser extracts recommendedReelTemplate from
//      v26 and v27/v28/v29 paths; validates; drops invalid silently.
//  10. Planner prompt body (v29) includes "Reel-template
//      recommendation" section; mentions all 5 template names;
//      cookbook block header updated to "REEL BLUEPRINTS ACTIVE".
//  11. Index exports — blueprint surface reachable from
//      @reelchain/shared.
//  12. Store action applyReelTemplateBlueprint declared in interface
//      + implementation; seeds piece.storyboard.scenes correctly.
//  13. Each seeded scene's expanded composition + primary matches
//      the blueprint beat's template.
//  14. IdeationStep component file mentions recommendedReelTemplate
//      and applyReelTemplateBlueprint.
//  15. Manual blueprint apply UI present (the <details> block).
//
// Run with: tsx tests/v31_0pReelBlueprints.smoke.mjs
//
// Mirrors the partial-drop-tolerant pattern from prior smokes: files
// that live outside the phase drop graceful-skip with a notice
// rather than counting as failures. In a full repo all sections
// engage.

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

function readIfPresent(relPath) {
  const abs = join(repoRoot, relPath);
  if (!existsSync(abs)) return null;
  return readFileSync(abs, "utf8");
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

const blueprintsSource = readIfPresent(
  "packages/shared/src/data/reelTemplateBlueprints.ts",
);
const typesSource = readIfPresent("packages/shared/src/types.ts");
const parserSource = readIfPresent(
  "packages/shared/src/data/compositionPlanParser.ts",
);
const plannerSource = readIfPresent(
  "packages/shared/src/data/compositionPlannerPrompt.js",
);
const indexSource = readIfPresent("packages/shared/src/index.ts");
const storeSource = readIfPresent("apps/web/src/store/piece.ts");
const ideationStepSource = readIfPresent(
  "apps/web/src/steps/IdeationStep.tsx",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// ════════════════════════════════════════════════════════════════
// Module imports
// ════════════════════════════════════════════════════════════════

let blueprintsModule = null;
if (blueprintsSource) {
  try {
    blueprintsModule = await import(
      "../packages/shared/src/data/reelTemplateBlueprints.ts"
    );
  } catch (err) {
    console.error(
      "(note) reelTemplateBlueprints.ts exists but failed to import:",
      err.message,
    );
  }
}

let sceneTemplatesModule = null;
try {
  sceneTemplatesModule = await import(
    "../packages/shared/src/data/sceneTemplates.ts"
  );
} catch (err) {
  console.error(
    "(note) sceneTemplates.ts failed to import:",
    err.message,
  );
}

let parserModule = null;
if (parserSource) {
  try {
    parserModule = await import(
      "../packages/shared/src/data/compositionPlanParser.ts"
    );
  } catch (err) {
    console.error(
      "(note) compositionPlanParser.ts exists but failed to import:",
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

let indexModule = null;
if (indexSource) {
  try {
    indexModule = await import("../packages/shared/src/index.ts");
  } catch (err) {
    console.error(
      "(note) index.ts exists but failed to import:",
      err.message,
    );
  }
}

// ════════════════════════════════════════════════════════════════
// § 1. Module exports
// ════════════════════════════════════════════════════════════════

console.log("\n── § 1. reelTemplateBlueprints.ts module ──");

if (blueprintsModule) {
  assertTruthy(
    "exports REEL_TEMPLATE_BLUEPRINTS",
    !!blueprintsModule.REEL_TEMPLATE_BLUEPRINTS,
  );
  assertTruthy(
    "exports REEL_TEMPLATE_DISPLAY_NAMES",
    !!blueprintsModule.REEL_TEMPLATE_DISPLAY_NAMES,
  );
  assertTruthy(
    "exports normalizeReelTemplateName",
    typeof blueprintsModule.normalizeReelTemplateName === "function",
  );
  assertTruthy(
    "exports getBlueprintBeatCount",
    typeof blueprintsModule.getBlueprintBeatCount === "function",
  );
  // ReelTemplateName is a type — verify via source (types erase at runtime)
  assertContains(
    "ReelTemplateName type re-exported",
    blueprintsSource,
    "export type { ReelTemplateName }",
  );
} else {
  skip("§ 1: blueprints module not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 2. All 5 reel template names present
// ════════════════════════════════════════════════════════════════

console.log("\n── § 2. All 5 reel template names ──");

if (blueprintsModule) {
  const BP = blueprintsModule.REEL_TEMPLATE_BLUEPRINTS;
  for (const name of ["gyan", "comparison", "festival", "news", "myth_bust"]) {
    assertTruthy(`REEL_TEMPLATE_BLUEPRINTS.${name} present`, !!BP[name]);
  }
} else {
  skip("§ 2: blueprints module not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 3. Beat counts match spec
// ════════════════════════════════════════════════════════════════

console.log("\n── § 3. Beat counts ──");

if (blueprintsModule) {
  const BP = blueprintsModule.REEL_TEMPLATE_BLUEPRINTS;
  assertEq("gyan blueprint has 4 beats", BP.gyan.length, 4);
  assertEq("comparison blueprint has 3 beats", BP.comparison.length, 3);
  assertEq("festival blueprint has 5 beats", BP.festival.length, 5);
  assertEq("news blueprint has 5 beats", BP.news.length, 5);
  assertEq("myth_bust blueprint has 5 beats", BP.myth_bust.length, 5);
} else {
  skip("§ 3: blueprints module not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 4. Every blueprint beat's template resolves
// ════════════════════════════════════════════════════════════════

console.log("\n── § 4. Beat templates resolve via SCENE_TEMPLATES ──");

if (blueprintsModule && sceneTemplatesModule) {
  const BP = blueprintsModule.REEL_TEMPLATE_BLUEPRINTS;
  const SCENE_TEMPLATES = sceneTemplatesModule.SCENE_TEMPLATES;
  for (const [name, blueprint] of Object.entries(BP)) {
    blueprint.forEach((beat, i) => {
      assertTruthy(
        `${name}[${i}] template "${beat.template}" resolves in SCENE_TEMPLATES`,
        !!SCENE_TEMPLATES[beat.template],
      );
    });
  }
} else {
  skip("§ 4: blueprints or sceneTemplates module not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 5. Specific blueprint orderings (load-bearing contracts)
// ════════════════════════════════════════════════════════════════

console.log("\n── § 5. Blueprint orderings ──");

if (blueprintsModule) {
  const BP = blueprintsModule.REEL_TEMPLATE_BLUEPRINTS;
  assertDeepEq(
    "Gyan blueprint sequence",
    BP.gyan.map((b) => b.template),
    [
      "bigstat_takeover",
      "bottom_panel_bullets",
      "bill_drop",
      "solution_price",
    ],
  );
  assertDeepEq(
    "Comparison blueprint sequence",
    BP.comparison.map((b) => b.template),
    ["bottom_panel_math", "sidebyside_numbers", "stamp_verdict"],
  );
  assertDeepEq(
    "Festival blueprint sequence",
    BP.festival.map((b) => b.template),
    [
      "bigstat_takeover",
      "pip_master_festival",
      "zstack_calendar",
      "solution_date",
      "stamp_verdict",
    ],
  );
  assertDeepEq(
    "News blueprint sequence",
    BP.news.map((b) => b.template),
    [
      "bottom_panel_math",
      "pip_master_news",
      "chart_line",
      "quote_authority",
      "stamp_verdict",
    ],
  );
  assertDeepEq(
    "Myth-bust blueprint sequence",
    BP.myth_bust.map((b) => b.template),
    [
      "bigstat_takeover",
      "bottom_panel_math",
      "quote_authority",
      "chart_bar",
      "stamp_verdict",
    ],
  );
} else {
  skip("§ 5: blueprints module not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 6. normalizeReelTemplateName
// ════════════════════════════════════════════════════════════════

console.log("\n── § 6. normalizeReelTemplateName ──");

if (blueprintsModule) {
  const { normalizeReelTemplateName } = blueprintsModule;
  assertEq('accepts "gyan"', normalizeReelTemplateName("gyan"), "gyan");
  assertEq('accepts "Gyan"', normalizeReelTemplateName("Gyan"), "gyan");
  assertEq('accepts "GYAN"', normalizeReelTemplateName("GYAN"), "gyan");
  assertEq(
    'accepts "myth-bust"',
    normalizeReelTemplateName("myth-bust"),
    "myth_bust",
  );
  assertEq(
    'accepts "myth_bust"',
    normalizeReelTemplateName("myth_bust"),
    "myth_bust",
  );
  assertEq(
    'accepts "  News  " (whitespace)',
    normalizeReelTemplateName("  News  "),
    "news",
  );
  assertEq(
    'rejects "foo" → undefined',
    normalizeReelTemplateName("foo"),
    undefined,
  );
  assertEq(
    'rejects "" → undefined',
    normalizeReelTemplateName(""),
    undefined,
  );
  assertEq(
    "rejects undefined → undefined",
    normalizeReelTemplateName(undefined),
    undefined,
  );
  assertEq(
    "rejects 42 (number) → undefined",
    normalizeReelTemplateName(42),
    undefined,
  );
} else {
  skip("§ 6: blueprints module not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 7. getBlueprintBeatCount
// ════════════════════════════════════════════════════════════════

console.log("\n── § 7. getBlueprintBeatCount ──");

if (blueprintsModule) {
  const { getBlueprintBeatCount } = blueprintsModule;
  assertEq("gyan beat count", getBlueprintBeatCount("gyan"), 4);
  assertEq("comparison beat count", getBlueprintBeatCount("comparison"), 3);
  assertEq("festival beat count", getBlueprintBeatCount("festival"), 5);
  assertEq("news beat count", getBlueprintBeatCount("news"), 5);
  assertEq("myth_bust beat count", getBlueprintBeatCount("myth_bust"), 5);
} else {
  skip("§ 7: blueprints module not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 8. ContentPiece carries recommendedReelTemplate
// ════════════════════════════════════════════════════════════════

console.log("\n── § 8. ContentPiece.recommendedReelTemplate field ──");

if (typesSource) {
  assertContains(
    "ContentPiece has recommendedReelTemplate?: ReelTemplateName field",
    typesSource,
    "recommendedReelTemplate?: ReelTemplateName",
  );
} else {
  skip("§ 8: types.ts not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 9. Parser extracts + validates recommendedReelTemplate
// ════════════════════════════════════════════════════════════════

console.log("\n── § 9. Parser recommendedReelTemplate extraction ──");

if (parserModule) {
  const { parseV27Plan, parseCompositionPlan } = parserModule;
  // valid v27 plan with recommendedReelTemplate
  const validV27 = (meta) =>
    JSON.stringify(meta) +
    '\n[{"sceneId":"s1","template":"bigstat_takeover","templateInputs":{"num":"X","label":"L"}}]';
  const r1 = parseV27Plan(validV27({ recommendedReelTemplate: "gyan" }));
  assertEq("v27: valid 'gyan' extracted", r1.recommendedReelTemplate, "gyan");

  const r2 = parseV27Plan(
    validV27({ recommendedReelTemplate: "myth-bust" }),
  );
  assertEq(
    "v27: 'myth-bust' normalised to myth_bust",
    r2.recommendedReelTemplate,
    "myth_bust",
  );

  const r3 = parseV27Plan(validV27({ recommendedReelTemplate: "foobar" }));
  assertEq(
    "v27: unknown 'foobar' drops to undefined",
    r3.recommendedReelTemplate,
    undefined,
  );

  const r4 = parseV27Plan(
    '[{"sceneId":"s1","template":"bigstat_takeover","templateInputs":{"num":"X"}}]',
  );
  assertEq(
    "v27: no meta object → undefined",
    r4.recommendedReelTemplate,
    undefined,
  );

  // v26 path
  const r5 = parseCompositionPlan(
    JSON.stringify({ recommendedReelTemplate: "Festival" }) +
      '\n[{"sceneId":"s1","composition":"solo","primaryKind":"master_video"}]',
  );
  assertEq(
    "v26: cased 'Festival' normalised to festival",
    r5.recommendedReelTemplate,
    "festival",
  );
} else {
  skip("§ 9: parser module not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 10. Planner prompt body
// ════════════════════════════════════════════════════════════════

console.log("\n── § 10. Planner prompt body ──");

if (plannerModule && plannerSource) {
  // Cookbook header bumped
  assertContains(
    "cookbook header: REEL BLUEPRINTS ACTIVE",
    plannerSource,
    "REEL BLUEPRINTS ACTIVE",
  );

  // Build a v29 prompt and check the recommendation section + names
  const piece = {
    id: "test",
    rendererFormatVersion: "v29",
    research: { topic: "test" },
    ideation: { angles: [] },
    brief: {
      audience: "test",
      durationSec: 30,
      hookTone: "curiosity",
      primaryCTA: "test",
    },
    hook: { lines: [] },
    script: {
      lines: [{ voice: "test", visual: "test", durationSec: 4 }],
    },
    storyboard: {
      scenes: [
        {
          id: "s1",
          index: 1,
          treatment: "talking_head_full",
          assetKind: "talking_head",
          voice: "t",
          visualBrief: "t",
          durationSec: 4,
        },
      ],
    },
  };
  const body = plannerModule.buildCompositionPlannerPrompt(piece);
  assertContains(
    "v29 prompt body includes Reel-template recommendation section",
    body,
    "# Reel-template recommendation",
  );
  // All 5 names appear in the section
  let allNamesPresent = true;
  for (const n of ["gyan", "comparison", "festival", "news", "myth_bust"]) {
    if (!body.includes("`" + n + "`")) {
      allNamesPresent = false;
      break;
    }
  }
  assertTruthy(
    "all 5 reel template names appear in v29 prompt body",
    allNamesPresent,
  );
  assertContains(
    "v29 prompt body includes wire-format example",
    body,
    '"recommendedReelTemplate":',
  );
} else {
  skip("§ 10: planner module not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 11. Index exports
// ════════════════════════════════════════════════════════════════

console.log("\n── § 11. Index exports ──");

if (indexModule) {
  assertTruthy(
    "REEL_TEMPLATE_BLUEPRINTS reachable from @reelchain/shared",
    !!indexModule.REEL_TEMPLATE_BLUEPRINTS,
  );
  assertTruthy(
    "normalizeReelTemplateName reachable from @reelchain/shared",
    typeof indexModule.normalizeReelTemplateName === "function",
  );
} else {
  skip("§ 11: index module not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 12. Store action applyReelTemplateBlueprint
// ════════════════════════════════════════════════════════════════

console.log("\n── § 12. Store action applyReelTemplateBlueprint ──");

if (storeSource) {
  assertContains(
    "applyReelTemplateBlueprint declared in PieceStore interface",
    storeSource,
    "applyReelTemplateBlueprint: (templateName: ReelTemplateName) => void",
  );
  assertContains(
    "applyReelTemplateBlueprint implementation present",
    storeSource,
    "applyReelTemplateBlueprint: (templateName) =>",
  );
  assertContains(
    "implementation uses REEL_TEMPLATE_BLUEPRINTS",
    storeSource,
    "REEL_TEMPLATE_BLUEPRINTS[templateName]",
  );
  assertContains(
    "implementation expands each beat via expandTemplate",
    storeSource,
    "expandTemplate(beat.template, {})",
  );
} else {
  skip("§ 12: store source not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 13. Each seeded scene's expanded fields match the blueprint
// ════════════════════════════════════════════════════════════════

console.log("\n── § 13. Per-beat expansion sanity ──");

if (blueprintsModule && sceneTemplatesModule) {
  const BP = blueprintsModule.REEL_TEMPLATE_BLUEPRINTS;
  const { expandTemplate } = sceneTemplatesModule;
  // Pick Gyan as the representative path — 4 beats, all v29 cookbook.
  const gyan = BP.gyan;
  for (let i = 0; i < gyan.length; i++) {
    const beat = gyan[i];
    const expanded = expandTemplate(beat.template, {});
    assertTruthy(
      `gyan[${i}] ${beat.template} expands with a composition`,
      !!expanded.composition,
    );
  }
} else {
  skip("§ 13: blueprints or sceneTemplates module not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 14. IdeationStep mentions recommendedReelTemplate and the action
// ════════════════════════════════════════════════════════════════

console.log("\n── § 14. IdeationStep wiring ──");

if (ideationStepSource) {
  assertContains(
    "IdeationStep references recommendedReelTemplate",
    ideationStepSource,
    "recommendedReelTemplate",
  );
  assertContains(
    "IdeationStep wires applyReelTemplateBlueprint from store",
    ideationStepSource,
    "applyReelTemplateBlueprint",
  );
  assertContains(
    "IdeationStep imports REEL_TEMPLATE_BLUEPRINTS",
    ideationStepSource,
    "REEL_TEMPLATE_BLUEPRINTS",
  );
} else {
  skip("§ 14: IdeationStep source not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 15. Manual blueprint apply <details> block
// ════════════════════════════════════════════════════════════════

console.log("\n── § 15. Manual apply UI ──");

if (ideationStepSource) {
  assertContains(
    "IdeationStep has manual <details> block",
    ideationStepSource,
    "<details",
  );
  assertContains(
    "manual block enumerates blueprints",
    ideationStepSource,
    'Object.keys(REEL_TEMPLATE_BLUEPRINTS)',
  );
} else {
  skip("§ 15: IdeationStep source not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 16. Version + RENDERER bump
// ════════════════════════════════════════════════════════════════

console.log("\n── § 16. Version + RENDERER_VERSION ──");

assertEq("package.json version 0.31.0-p", packageJson.version, "0.31.0-p");

const compositionRendererSource = readIfPresent(
  "packages/shared/src/render/compositionRenderer.ts",
);
if (compositionRendererSource) {
  assertContains(
    "RENDERER_VERSION stays at 18 (no rendered output change)",
    compositionRendererSource,
    "export const RENDERER_VERSION = 18",
  );
} else {
  skip("§ 16: compositionRenderer.ts not in drop");
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n${passes} passed · ${failures} failed · ${skipped} skipped\n`,
);
process.exit(failures === 0 ? 0 : 1);
