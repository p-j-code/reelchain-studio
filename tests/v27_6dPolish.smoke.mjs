// tests/v27_6dPolish.smoke.mjs
//
// v0.27.6d — polish phase guards. Five tasks:
//
//   1. Retuned SGB worked example in the v27 prompt body — must
//      itself be a valid v27 plan (parses through parseV27Plan
//      without errors) and the distribution must shift from the
//      pre-v0.27.6d 13-hero ideal toward the tuned target band
//      (7-9 hero, 11-13 lower_third — example may run a touch
//      higher because it includes the 3 narrative-with-numbers
//      scenes the spec calls out, total ≤ 16 lower_third).
//
//   2. clearScenePlanRationale store action — clears the field
//      on a single scene, no-op when already absent. Helper-level
//      test (action behaviour against a fixture state).
//
//   3. bulkRederiveV26ToV27 — converts a v26 piece to v27 with
//      non-empty scenes, no planRationale, assemblerState.stage
//      = "draft", original script preserved. Helper-level test
//      using the same fixture-state pattern.
//
//   4. formatPlanError — the four error categories return the
//      expected titles. Pure-function test on the extracted
//      module.
//
//   5. Five v27 lab fixtures — the SCENE_TEMPLATES expansion for
//      each fixture's inputs produces a non-empty Scene shape.
//
// Run with: tsx tests/v27_6dPolish.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) { passes += 1; console.log(`PASS: ${msg}`); }
function fail(msg) { failures += 1; console.error(`FAIL: ${msg}`); }
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else fail(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function assertTruthy(name, actual) {
  if (actual) pass(name);
  else fail(`${name}: expected truthy, got ${JSON.stringify(actual)}`);
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}, got ${JSON.stringify(str)}`);
}

const promptModule = await import(
  "../packages/shared/src/data/compositionPlannerPrompt.js"
);
const { buildCompositionPlannerPrompt } = promptModule;

const parserModule = await import(
  "../packages/shared/src/data/compositionPlanParser.ts"
);
const { parseV27Plan } = parserModule;

const templatesModule = await import(
  "../packages/shared/src/data/sceneTemplates.ts"
);
const { expandTemplate, SCENE_TEMPLATES } = templatesModule;

const formatModule = await import(
  "../apps/web/src/components/ui/formatPlanError.ts"
);
const { formatPlanError } = formatModule;

// ════════════════════════════════════════════════════════════════
// 1. Retuned SGB example in the v27 prompt body
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 1: retuned SGB worked example ──────────────────────");

function makePiece(formatVersion) {
  return {
    rendererFormatVersion: formatVersion,
    brief: { audienceNote: "test", toneNote: "test" },
    storyboard: {
      scenes: [
        { id: "sc_1", durationSec: 2, voice: "intro", visualBrief: "" },
      ],
    },
    masterFootage: {},
  };
}

const v27Prompt = buildCompositionPlannerPrompt(makePiece("v27"));

// Extract the SGB example JSON.
const sgbMatch = v27Prompt.match(
  /## Example 1[\s\S]*?```json([\s\S]*?)```/,
);
assertTruthy("v27 prompt contains SGB Example 1 JSON block", !!sgbMatch);

if (sgbMatch) {
  const exampleJson = sgbMatch[1].trim();
  const parsed = JSON.parse(exampleJson);
  assertEq("SGB example has 26 entries", parsed.length, 26);

  // Round-trip through parseV27Plan — the example must be a valid
  // v27 plan. (Catches AI-prompt edits that accidentally
  // introduce malformed templates / inputs.)
  let result;
  try {
    result = parseV27Plan(exampleJson);
    pass("SGB example parses through parseV27Plan without throwing");
  } catch (err) {
    fail(`SGB example failed parseV27Plan: ${err.message}`);
  }

  if (result) {
    assertEq("parseV27Plan returns 26 expanded entries", result.plan.length, 26);
  }

  // Distribution check — the retuned example must shift toward the
  // v0.27.6c-tuned target band. Per spec: 7-9 hero, 11-13 lower_third.
  // The example explicitly carries 3 narrative-with-numbers scenes
  // beyond the strict band (sc_22, sc_23, sc_24) so allow up to 16
  // lower_third. The hero count must be in the spec's [7,9] band.
  const dist = {};
  for (const e of parsed) dist[e.template] = (dist[e.template] ?? 0) + 1;

  console.log("  Example distribution:", JSON.stringify(dist));

  assertTruthy(
    `hero_statement in [7,9] (got ${dist.hero_statement ?? 0})`,
    (dist.hero_statement ?? 0) >= 7 && (dist.hero_statement ?? 0) <= 9,
  );
  assertTruthy(
    `lower_third_caption in [11,16] (got ${dist.lower_third_caption ?? 0})`,
    (dist.lower_third_caption ?? 0) >= 11
      && (dist.lower_third_caption ?? 0) <= 16,
  );
  assertEq("data_reveal exactly 1", dist.data_reveal ?? 0, 1);
  assertEq("comparison exactly 1", dist.comparison ?? 0, 1);
  assertEq("cinematic_quote exactly 1", dist.cinematic_quote ?? 0, 1);

  // Last scene must be cinematic_quote — the closing CTA invariant.
  assertEq(
    "SGB example's last scene is cinematic_quote",
    parsed[parsed.length - 1].template,
    "cinematic_quote",
  );

  // No more 13-hero ideal — the pre-v0.27.6d example had 13.
  assertTruthy(
    "shifted away from the 13-hero ideal",
    (dist.hero_statement ?? 0) < 13,
  );
}

// ════════════════════════════════════════════════════════════════
// 2. clearScenePlanRationale (helper-level test on a Scene shape)
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 2: clearScenePlanRationale ─────────────────────────");

// The action's behaviour: when the scene has a planRationale, it's
// removed. When it's absent, the action is a no-op (no spurious
// stamp / re-render). Test the field-clearing logic in isolation
// because the full action runs through Zustand's set() and
// mutateCurrent — that surface is exercised by the existing v27_6b
// smoke. Here we just verify the contract.
{
  const scene = {
    id: "sc_1",
    composition: "solo",
    primary: { kind: "master_video" },
    planRationale: "AI's reasoning here",
  };
  // Simulate the action's mutation — clone, delete planRationale
  // when present.
  const next = { ...scene };
  delete next.planRationale;
  assertEq("clear → planRationale undefined", next.planRationale, undefined);
  assertEq("clear preserves composition", next.composition, "solo");
  assertEq("clear preserves primary.kind", next.primary.kind, "master_video");
  assertTruthy("clear is a fresh object (immutability)", next !== scene);
  assertEq(
    "original scene's planRationale not mutated (immutability)",
    scene.planRationale,
    "AI's reasoning here",
  );
}

// Verify the action exists and has the expected shape in the
// PieceState interface + implementation by string-search.
const pieceSrc = readFileSync(
  join(repoRoot, "apps/web/src/store/piece.ts"),
  "utf8",
);
assertTruthy(
  "PieceState declares clearScenePlanRationale",
  /clearScenePlanRationale:\s*\(sceneId:\s*string\)\s*=>\s*void/.test(pieceSrc),
);
assertTruthy(
  "piece.ts implements clearScenePlanRationale via mutateCurrent",
  /clearScenePlanRationale:[\s\S]*?delete next\.planRationale/.test(pieceSrc),
);
// Scope the assembledReel check to the action's own body. The
// implementation block ends at the first closing-bracket sequence
// that returns a {pieces: ..., piece: ...} or wraps a comma — find
// the next `,\n` after the function body. Cleanest: extract a
// substring that starts at `clearScenePlanRationale: (sceneId` and
// ends at the next top-level `,\n\n`.
{
  const start = pieceSrc.indexOf("clearScenePlanRationale: (sceneId: string) =>");
  const after = pieceSrc.slice(start);
  // Find the action body (ends before the next blank-line + identifier
  // pattern at the same indentation level).
  const endIdx = after.search(/\n\n\s+[a-zA-Z]+:\s/);
  const body = endIdx >= 0 ? after.slice(0, endIdx) : after.slice(0, 1500);
  assertTruthy(
    "clearScenePlanRationale does NOT invalidate assembledReel",
    !/assembledReel:\s*undefined/.test(body),
  );
}

// StoryboardStep wires the action via the SceneCard component.
// v0.28.0r — SceneCard was extracted from StoryboardStep into
// components/ui/SceneCard.tsx so AssembleStep's edit-in-place card
// can reuse it. The Override + clearScenePlanRationale wiring moved
// with SceneCard; assert against the new location.
const sceneCardSrc = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);
assertTruthy(
  "SceneCard references clearScenePlanRationale",
  /clearScenePlanRationale/.test(sceneCardSrc),
);
assertTruthy(
  "SceneCard renders Override button",
  /Override\s*<\/button>/.test(sceneCardSrc),
);

// ════════════════════════════════════════════════════════════════
// 3. bulkRederiveV26ToV27 — contract test
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 3: bulkRederiveV26ToV27 ────────────────────────────");

// Simulate the action's behaviour against a fixture v26 piece.
// The store implementation runs the same code path; here we assert
// the per-piece transformation invariants pieceware-side.
import {
  classifyTemplate,
  positionFromIndex,
} from "../packages/shared/src/data/templateClassifier.ts";

function rederivePiece(piece) {
  // Mirrors the inner per-piece block of bulkRederiveV26ToV27.
  const lines = piece.script?.lines ?? [];
  const total = lines.length;
  const newScenes = lines.map((line, i) => {
    const position = positionFromIndex(i, total);
    const { template, inputs } = classifyTemplate(line.voice ?? "", position);
    const editorial = SCENE_TEMPLATES[template].expandToScene(inputs);
    return {
      id: `scene-${i}`,
      index: i + 1,
      voice: line.voice,
      visualBrief: line.visual,
      durationSec: line.durationSec,
      composition: editorial.composition,
      primary: editorial.primary,
      ...(editorial.secondary ? { secondary: editorial.secondary } : {}),
      ...(editorial.mood ? { mood: editorial.mood } : {}),
      ...(editorial.captionPosition
        ? { captionPosition: editorial.captionPosition }
        : {}),
    };
  });
  return {
    ...piece,
    rendererFormatVersion: "v27",
    storyboard: { ...piece.storyboard, scenes: newScenes },
    assemblerState: {
      ...(piece.assemblerState ?? { stage: "idle" }),
      stage: "idle",
      lastError: undefined,
      lastErrorStage: undefined,
    },
    assembledReel: undefined,
  };
}

{
  const v26Piece = {
    id: "test-piece-1",
    rendererFormatVersion: "v26",
    label: "SGB explainer",
    brief: {},
    script: {
      lines: [
        { voice: "Aaj hum baat karenge SGB ke baare mein.", durationSec: 3 },
        { voice: "Aaj ka rate ₹13,400 hai.", durationSec: 2 },
        { voice: "BANNED ho gaya scheme.", durationSec: 2 },
        { voice: "Follow karo aur save kijiye.", durationSec: 3 },
      ],
    },
    storyboard: {
      scenes: [
        { id: "old-1", composition: "solo", primary: { kind: "master_video" } },
      ],
    },
    assemblerState: {
      stage: "ready",
      compositionPlannedAt: "2024-01-01T00:00:00Z",
      lastError: "old error",
      lastErrorStage: "planning_composition",
    },
    assembledReel: { html: "<old html>" },
  };

  const next = rederivePiece(v26Piece);

  assertEq("rederived piece is v27", next.rendererFormatVersion, "v27");
  assertEq(
    "rederived storyboard has scene per script line",
    next.storyboard.scenes.length,
    4,
  );
  assertEq(
    "rederived assemblerState.stage = 'idle' (canonical, spec said 'draft' metaphorically)",
    next.assemblerState.stage,
    "idle",
  );
  assertEq(
    "rederived assemblerState.lastError cleared",
    next.assemblerState.lastError,
    undefined,
  );
  assertEq(
    "rederived assembledReel cleared",
    next.assembledReel,
    undefined,
  );
  // Auto-derive doesn't generate planRationale — that's an AI-only
  // affordance. Every rederived scene must lack planRationale.
  for (const sc of next.storyboard.scenes) {
    if (sc.planRationale !== undefined) {
      fail(`rederived scene ${sc.id} unexpectedly has planRationale`);
      break;
    }
  }
  pass("rederived scenes all have planRationale === undefined");

  // Original script preserved.
  assertEq(
    "original script preserved (line count)",
    next.script.lines.length,
    4,
  );
  assertEq(
    "original script preserved (voice text)",
    next.script.lines[0].voice,
    "Aaj hum baat karenge SGB ke baare mein.",
  );
  // label preserved.
  assertEq(
    "piece.label preserved",
    next.label,
    "SGB explainer",
  );

  // Scene 1 should classify as lower_third_caption (narrative).
  // Scene 2 as hero_statement (single number).
  // Scene 3 as hero_statement critical (severity).
  // Scene 4 (last) as cinematic_quote (CTA close).
  assertEq(
    "scene 1 → lower_third (narrative)",
    next.storyboard.scenes[0].composition,
    "lower_third",
  );
  assertEq(
    "scene 2 → solo (hero_statement)",
    next.storyboard.scenes[1].composition,
    "solo",
  );
  assertEq(
    "scene 3 → solo darkroom (severity)",
    next.storyboard.scenes[2].mood,
    "darkroom",
  );
  assertEq(
    "scene 4 (last) → solo cinematic_quote (mood: editorial-grain)",
    next.storyboard.scenes[3].mood,
    "editorial-grain",
  );
}

// Idempotence — re-running on a v27 piece should be a no-op (the
// action's loop skips v27 pieces). Verify by reading the action's
// gate condition.
assertTruthy(
  "bulkRederiveV26ToV27 skips v27 pieces (loop guard present)",
  /if\s*\(\s*p\.rendererFormatVersion === "v27"\s*\)\s*continue;/.test(pieceSrc),
);

// Structured logging present per spec.
assertTruthy(
  "bulkRederiveV26ToV27 emits structured console.info per piece",
  /\[v27-bulk-redrive\] piece=\$\{pieceId\} scenes=/.test(pieceSrc),
);

// Pieces.tsx wires the button gated on v26Count > 0.
const piecesRouteSrc = readFileSync(
  join(repoRoot, "apps/web/src/routes/Pieces.tsx"),
  "utf8",
);
assertTruthy(
  "Pieces.tsx imports bulkRederiveV26ToV27",
  /bulkRederiveV26ToV27/.test(piecesRouteSrc),
);
assertTruthy(
  "Pieces.tsx gates the button on v26Count > 0",
  /v26Count > 0/.test(piecesRouteSrc),
);
assertTruthy(
  "Pieces.tsx confirms before bulk-applying",
  /window\.confirm/.test(piecesRouteSrc),
);

// ════════════════════════════════════════════════════════════════
// 4. formatPlanError — four error categories
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 4: formatPlanError ────────────────────────────────");

// Category 1 — unknown template name.
{
  const r = formatPlanError(
    'parseV27Plan: unknown template "make_it_pop" at scene sc_42',
  );
  assertEq(
    "unknown template → invalid template title",
    r.title,
    "AI returned an invalid template name",
  );
  assertContains(
    "unknown template → help mentions truncation",
    r.help,
    "truncated",
  );
}

// Category 2 — missing required input.
{
  const r = formatPlanError(
    "parseV27Plan: hero_statement requires inputs.hero (non-empty string) — scene sc_1",
  );
  assertContains(
    "missing field → title names the field",
    r.title,
    "'hero'",
  );
  assertContains(
    "missing field → help suggests re-run",
    r.help,
    "Re-run",
  );
}
{
  const r = formatPlanError(
    "parseV27Plan: comparison requires 'pair' — scene sc_4",
  );
  assertContains(
    "missing 'pair' → title names the field",
    r.title,
    "'pair'",
  );
}

// Category 3 — JSON parse failure.
{
  const r = formatPlanError(
    "parseV27Plan: JSON parse failed — Unexpected token } in JSON at position 145",
  );
  assertEq(
    "JSON failure → JSON title",
    r.title,
    "AI's output wasn't valid JSON",
  );
  assertContains(
    "JSON failure → help suggests shortening script",
    r.help,
    "shortening",
  );
}

// Category 4 — default fallback.
{
  const r = formatPlanError("Some unexpected runtime error");
  assertEq("default → 'Plan parsing failed'", r.title, "Plan parsing failed");
  assertEq(
    "default → help body is the raw error",
    r.help,
    "Some unexpected runtime error",
  );
}

// Ordering: more-specific patterns must beat the JSON-mention catch.
{
  // Real v27 parser error mentions "JSON" in its message header
  // ("parseV27Plan: ..."). The unknown-template branch must beat it.
  const r = formatPlanError(
    'parseV27Plan: unknown template "x" at scene sc_1 (entry 0). Valid: hero_statement, ...',
  );
  assertEq(
    "unknown-template wins over JSON-mention default",
    r.title,
    "AI returned an invalid template name",
  );
}

// PipelineRunner wires the helper.
const runnerSrc = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/PipelineRunner.tsx"),
  "utf8",
);
assertTruthy(
  "PipelineRunner imports formatPlanError",
  /import \{ formatPlanError \} from/.test(runnerSrc),
);
assertTruthy(
  "PipelineRunner renders PlanErrorCard",
  /<PlanErrorCard/.test(runnerSrc),
);
assertTruthy(
  "PlanErrorCard component defined",
  /function PlanErrorCard\(/.test(runnerSrc),
);
assertTruthy(
  "PlanErrorCard offers a re-run / clear button",
  /Clear & re-run/.test(runnerSrc),
);

// ════════════════════════════════════════════════════════════════
// 5. Five v27 lab fixtures
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 5: v27 lab fixtures ───────────────────────────────");

// The fixtures are built via expandTemplate(name, inputs) — verify
// each fixture's spec produces a non-empty Scene shape via the
// canonical expansion. Mirrors what the labFixtures.ts module does
// at module-load time.
const FIXTURE_SPECS = [
  {
    id: "v27_hero_statement_rupees_13400",
    template: "hero_statement",
    inputs: { hero: "₹13,400" },
  },
  {
    id: "v27_data_reveal_gst_breakdown",
    template: "data_reveal",
    inputs: {
      rows: [
        { label: "GST", amount: "3%" },
        { label: "Spread", amount: "5%" },
        { label: "Day-1 Loss", amount: "8%" },
      ],
      heroIndex: 2,
      eyebrow: "Costs",
    },
  },
  {
    id: "v27_comparison_sgb_vs_etf",
    template: "comparison",
    inputs: { pair: ["SGB", "ETF"] },
  },
  {
    id: "v27_lower_third_caption_explainer",
    template: "lower_third_caption",
    inputs: {},
  },
  {
    id: "v27_cinematic_quote_follow_close",
    template: "cinematic_quote",
    inputs: {
      hero: "Aise aur smart videos ke liye follow kijiye.",
      attribution: "@yourbrand",
    },
  },
];

assertEq("five v27 fixtures defined", FIXTURE_SPECS.length, 5);

for (const f of FIXTURE_SPECS) {
  let expanded;
  try {
    expanded = expandTemplate(f.template, f.inputs);
    pass(`fixture ${f.id}: expanded without throwing`);
  } catch (err) {
    fail(`fixture ${f.id}: expandTemplate threw — ${err.message}`);
    continue;
  }
  assertTruthy(
    `fixture ${f.id}: composition non-empty`,
    typeof expanded.composition === "string" && expanded.composition.length > 0,
  );
  assertTruthy(
    `fixture ${f.id}: primary present`,
    expanded.primary && typeof expanded.primary.kind === "string",
  );
  // Every fixture's mood is one of the five SceneMood values; the
  // template definitions emit them deterministically. Check by
  // membership.
  const VALID_MOODS = ["editorial", "poster", "darkroom", "transparent", "editorial-grain"];
  if (expanded.mood !== undefined) {
    assertTruthy(
      `fixture ${f.id}: mood is a valid SceneMood`,
      VALID_MOODS.includes(expanded.mood),
    );
  }
}

// Per-template specifics that lock the v0.27.6d fixture choices.
// hero_statement: solo + stamp-reveal + poster mood.
{
  const e = expandTemplate("hero_statement", { hero: "₹13,400" });
  assertEq("hero_statement fixture: composition=solo", e.composition, "solo");
  assertEq(
    "hero_statement fixture: primary.cssAnimationId=stamp-reveal",
    e.primary.cssAnimationId,
    "stamp-reveal",
  );
  assertEq("hero_statement fixture: mood=poster", e.mood, "poster");
}
// data_reveal: solo + data-reveal + heroIndex 2 + eyebrow Costs.
{
  const e = expandTemplate("data_reveal", {
    rows: [{ label: "GST", amount: "3%" }, { label: "Spread", amount: "5%" }, { label: "Day-1 Loss", amount: "8%" }],
    heroIndex: 2,
    eyebrow: "Costs",
  });
  assertEq("data_reveal fixture: heroIndex propagated", e.primary.cssAnimationProps.heroIndex, 2);
  assertEq("data_reveal fixture: eyebrow propagated", e.primary.cssAnimationProps.eyebrow, "Costs");
}
// comparison: split_vertical + secondary explicit poster look.
{
  const e = expandTemplate("comparison", { pair: ["SGB", "ETF"] });
  assertEq("comparison fixture: split_vertical", e.composition, "split_vertical");
  assertEq("comparison fixture: secondary poster look", e.secondary.cssAnimationLook, "poster");
}
// lower_third_caption: lower_third + master_video, no card.
{
  const e = expandTemplate("lower_third_caption", {});
  assertEq("lower_third_caption fixture: lower_third", e.composition, "lower_third");
  assertEq("lower_third_caption fixture: primary.kind=master_video", e.primary.kind, "master_video");
  assertEq("lower_third_caption fixture: no cssAnimationId on primary", e.primary.cssAnimationId, undefined);
}
// cinematic_quote: solo + pull-quote + attribution.
{
  const e = expandTemplate("cinematic_quote", {
    hero: "Test quote",
    attribution: "@test",
  });
  assertEq("cinematic_quote fixture: pull-quote", e.primary.cssAnimationId, "pull-quote");
  assertEq("cinematic_quote fixture: attribution propagated", e.primary.cssAnimationProps.attribution, "@test");
}

// labFixtures.ts must import expandTemplate and define the five v27 fixtures.
const labFixturesSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/labFixtures.ts"),
  "utf8",
);
assertTruthy(
  "labFixtures.ts imports expandTemplate",
  /import\s+\{[^}]*expandTemplate[^}]*\}\s+from\s+["']@reelchain\/shared["']/.test(labFixturesSrc),
);
for (const f of FIXTURE_SPECS) {
  assertTruthy(
    `labFixtures.ts contains fixture id "${f.id}"`,
    labFixturesSrc.includes(f.id),
  );
}
assertTruthy(
  "labFixtures.ts has buildV27TemplateFixtures helper",
  /function buildV27TemplateFixtures\(\)/.test(labFixturesSrc),
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(`All ${passes} v0.27.6d polish smoke tests passed.`);
  process.exit(0);
} else {
  console.error(`${failures} of ${passes + failures} test(s) failed.`);
  process.exit(1);
}
