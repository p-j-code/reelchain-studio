// tests/v27_6bPlannerTemplates.smoke.mjs
//
// v0.27.6b — guards the AI planner rewrite. The planner now thinks
// in templates: prompt asks for {template, templateInputs, rationale}
// per scene; parseV27Plan expands templates to standard Scene shapes;
// applyV27CompositionPlan writes the expansion onto the storyboard.
//
// What v0.27.6b ships (verified here):
//
//   1. compositionPlannerPrompt.js — split into buildV26PromptBody
//      and buildV27PromptBody. Format-version dispatch in
//      buildAssemblerPrompt. v26 byte-identical to v0.27.6a.
//
//   2. v27 prompt body — header, 5 templates with rich descriptions,
//      pacing rule, output schema, three worked examples (SGB 26,
//      diamond 10, festival 6).
//
//   3. compositionPlanParser.ts — parseV27Plan (new). Strips fences,
//      validates template names + required inputs, expands via
//      SCENE_TEMPLATES, soft-warns on pacing.
//
//   4. types.ts — Scene.planRationale?: string.
//
//   5. piece.ts — applyV27PlanEntryToScene + applyV27CompositionPlan
//      action. Preserves user uploads when KIND matches.
//
//   6. PipelineRunner.tsx — branches on rendererFormatVersion.
//
//   7. StoryboardStep.tsx — renders scene.planRationale under
//      visualBrief.
//
// Run with: tsx tests/v27_6bPlannerTemplates.smoke.mjs
//
// (Node's --experimental-strip-types doesn't follow .js extension
// imports inside .ts files; the parser imports SCENE_TEMPLATES via
// "./sceneTemplates.js" and tsx is the runner that handles it.)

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
function assertDeepEq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) pass(name);
  else fail(`${name}: expected ${e}, got ${a}`);
}
function assertTruthy(name, actual) {
  if (actual) pass(name);
  else fail(`${name}: expected truthy, got ${JSON.stringify(actual)}`);
}
function assertThrows(name, fn, msgPattern) {
  let threw = false;
  let err;
  try { fn(); }
  catch (e) { threw = true; err = e; }
  if (!threw) {
    fail(`${name}: expected to throw`);
    return;
  }
  if (msgPattern && !msgPattern.test(err.message)) {
    fail(`${name}: error message "${err.message}" does not match ${msgPattern}`);
    return;
  }
  pass(name);
}

const promptModule = await import(
  "../packages/shared/src/data/compositionPlannerPrompt.js"
);
const { buildCompositionPlannerPrompt } = promptModule;

const parserModule = await import(
  "../packages/shared/src/data/compositionPlanParser.ts"
);
const { parseV27Plan, parseCompositionPlan } = parserModule;

// ════════════════════════════════════════════════════════════════
// 1. Prompt routes by format version
// ════════════════════════════════════════════════════════════════

console.log("\n── prompt builder routes by format version ────────────────");

function makePiece(formatVersion, scenes = []) {
  return {
    rendererFormatVersion: formatVersion,
    brief: {
      audienceNote: "jewelry buyers",
      toneNote: "expert",
      primaryPlatform: "instagram",
      targetDurationSec: 60,
    },
    storyboard: {
      scenes: scenes.length
        ? scenes
        : [
            { id: "sc_1", durationSec: 3, voice: "intro line", visualBrief: "" },
            { id: "sc_2", durationSec: 2, voice: "rate is 13400", visualBrief: "" },
            { id: "sc_3", durationSec: 3, voice: "follow karo", visualBrief: "" },
          ],
    },
    masterFootage: {},
  };
}

const v27Prompt = buildCompositionPlannerPrompt(makePiece("v27"));
const v26Prompt = buildCompositionPlannerPrompt(makePiece("v26"));

// v27 markers (template-first prompt content).
assertTruthy(
  "v27 prompt mentions 'Templates' as a top section",
  /^# Templates$/m.test(v27Prompt),
);
assertTruthy(
  "v27 prompt names hero_statement template",
  /## hero_statement/.test(v27Prompt),
);
assertTruthy(
  "v27 prompt names cinematic_quote template",
  /## cinematic_quote/.test(v27Prompt),
);
assertTruthy(
  "v27 prompt has the pacing rule (HARD CONSTRAINT)",
  /Pacing rule \(THIS IS A HARD CONSTRAINT\)/.test(v27Prompt),
);
assertTruthy(
  "v27 prompt includes SGB worked example",
  /SGB reel \(26 scenes\)/.test(v27Prompt),
);
assertTruthy(
  "v27 prompt includes diamond worked example",
  /Diamond engagement-ring reel \(10 scenes\)/.test(v27Prompt),
);
assertTruthy(
  "v27 prompt includes festival worked example",
  /Festival calendar reel \(6 scenes\)/.test(v27Prompt),
);
assertTruthy(
  "v27 prompt asks for rationale field",
  /"rationale":\s*"/.test(v27Prompt) || /rationale.*1-sentence/i.test(v27Prompt),
);
assertTruthy(
  "v27 prompt lists scene IDs the AI must use",
  v27Prompt.includes("sceneId=\"sc_1\"") && v27Prompt.includes("sceneId=\"sc_2\""),
);
assertTruthy(
  "v27 prompt ends with the JSON fence",
  v27Prompt.trimEnd().endsWith("===COMPOSITION_PLAN_JSON==="),
);

// v26 markers (legacy composition-and-card content).
assertTruthy(
  "v26 prompt mentions 'COMPOSITION (layout shape)'",
  /COMPOSITION \(layout shape\)/.test(v26Prompt),
);
assertTruthy(
  "v26 prompt mentions stamp-reveal (a card id)",
  /stamp-reveal/.test(v26Prompt),
);

// Negative checks — leakage between v26 and v27.
assertTruthy(
  "v26 prompt does NOT contain 'hero_statement'",
  !v26Prompt.includes("hero_statement"),
);
assertTruthy(
  "v26 prompt does NOT contain 'Pacing rule (THIS IS A HARD CONSTRAINT)'",
  !v26Prompt.includes("Pacing rule (THIS IS A HARD CONSTRAINT)"),
);
assertTruthy(
  "v27 prompt does NOT mention raw composition picker (the v26 framing)",
  !/Each scene has ONE composition \(the layout shape\) and per-pane visual kinds:/
    .test(v27Prompt),
);

// Default (no rendererFormatVersion) → v26 path.
const defaultPrompt = buildCompositionPlannerPrompt(
  makePiece(undefined, [
    { id: "sc_1", durationSec: 2, voice: "test" },
  ]),
);
assertTruthy(
  "no rendererFormatVersion defaults to v26 prompt",
  !defaultPrompt.includes("hero_statement"),
);

// ════════════════════════════════════════════════════════════════
// 2. parseV27Plan — happy path for each template
// ════════════════════════════════════════════════════════════════

console.log("\n── parseV27Plan happy path (all 5 templates) ──────────────");

const validPlanRaw = JSON.stringify([
  { sceneId: "sc_1", template: "lower_third_caption", templateInputs: {}, rationale: "Opening face" },
  { sceneId: "sc_2", template: "hero_statement", templateInputs: { hero: "₹13,400" }, rationale: "The number" },
  { sceneId: "sc_3", template: "data_reveal", templateInputs: { rows: [{ label: "GST", amount: "3%" }, { label: "Spread", amount: "5%" }], heroIndex: 1, eyebrow: "Costs" }, rationale: "Cost breakdown" },
  { sceneId: "sc_4", template: "comparison", templateInputs: { pair: ["SGB", "DIGITAL"] }, rationale: "Side by side" },
  { sceneId: "sc_5", template: "cinematic_quote", templateInputs: { hero: "Save this for later.", attribution: "@yourbrand" }, rationale: "Closing CTA" },
]);

const result = parseV27Plan(validPlanRaw);
assertEq("parseV27Plan returns 5 entries", result.plan.length, 5);
// Pacing warning expected: 1/5 = 20% lower_third (under 70%, OK);
// last is cinematic_quote — no warnings.
assertEq("happy-path plan has no warnings", result.warnings.length, 0);

// Per-template expansion shape checks.
{
  const sc2 = result.plan.find((p) => p.sceneId === "sc_2");
  assertEq("sc_2 (hero_statement) composition", sc2.composition, "solo");
  assertEq("sc_2 primary kind", sc2.primary.kind, "css_animation");
  assertEq("sc_2 primary cssAnimationId", sc2.primary.cssAnimationId, "stamp-reveal");
  assertDeepEq("sc_2 cssAnimationProps", sc2.primary.cssAnimationProps, { text: "₹13,400" });
  assertEq("sc_2 mood", sc2.mood, "poster");
  assertEq("sc_2 planRationale", sc2.planRationale, "The number");
}
{
  const sc3 = result.plan.find((p) => p.sceneId === "sc_3");
  assertEq("sc_3 (data_reveal) cssAnimationId", sc3.primary.cssAnimationId, "data-reveal");
  assertEq("sc_3 heroIndex propagated", sc3.primary.cssAnimationProps.heroIndex, 1);
  assertEq("sc_3 eyebrow propagated", sc3.primary.cssAnimationProps.eyebrow, "Costs");
  assertEq("sc_3 mood", sc3.mood, "editorial");
}
{
  const sc4 = result.plan.find((p) => p.sceneId === "sc_4");
  assertEq("sc_4 (comparison) composition", sc4.composition, "split_vertical");
  assertEq("sc_4 primary text (left side)", sc4.primary.cssAnimationProps.text, "SGB");
  assertEq("sc_4 secondary text (right side)", sc4.secondary.cssAnimationProps.text, "DIGITAL");
  // The comparison template hardcodes the right pane to poster look
  // (escape-hatch override above the scene mood). v0.27.6a smoke
  // already locks this; relock here through the parser path.
  assertEq("sc_4 secondary explicit cssAnimationLook", sc4.secondary.cssAnimationLook, "poster");
}
{
  const sc5 = result.plan.find((p) => p.sceneId === "sc_5");
  assertEq("sc_5 (cinematic_quote) cssAnimationId", sc5.primary.cssAnimationId, "pull-quote");
  assertEq("sc_5 mood", sc5.mood, "editorial-grain");
  assertEq("sc_5 attribution propagated", sc5.primary.cssAnimationProps.attribution, "@yourbrand");
}

// hero_statement with severity:critical → mood:darkroom.
{
  const raw = JSON.stringify([
    { sceneId: "sc_1", template: "hero_statement", templateInputs: { hero: "BANNED", severity: "critical" }, rationale: "Severity" },
    { sceneId: "sc_2", template: "cinematic_quote", templateInputs: { hero: "Done." } },
  ]);
  const r = parseV27Plan(raw);
  assertEq("severity:critical → mood:darkroom", r.plan[0].mood, "darkroom");
}

// ════════════════════════════════════════════════════════════════
// 3. parseV27Plan — fence stripping mirrors v26 parser
// ════════════════════════════════════════════════════════════════

console.log("\n── parseV27Plan fence stripping ───────────────────────────");

const fenced =
  "Here you go:\n```json\n===COMPOSITION_PLAN_JSON===\n[\n" +
  '{"sceneId":"sc_1","template":"hero_statement","templateInputs":{"hero":"X"}}\n' +
  "]\n```\nLet me know if you need adjustments.";
{
  const r = parseV27Plan(fenced);
  assertEq("fenced + chatter parses to 1 entry", r.plan.length, 1);
  assertEq("fenced entry sceneId", r.plan[0].sceneId, "sc_1");
}

// ════════════════════════════════════════════════════════════════
// 4. parseV27Plan — hard rejections
// ════════════════════════════════════════════════════════════════

console.log("\n── parseV27Plan hard rejections ───────────────────────────");

// Empty / non-string input → throws.
assertThrows(
  "empty string throws",
  () => parseV27Plan(""),
  /empty or non-string/i,
);
assertThrows(
  "non-string input throws",
  () => parseV27Plan(null),
  /empty or non-string/i,
);

// Non-array JSON → throws.
assertThrows(
  "object-not-array throws",
  () => parseV27Plan('{"foo":"bar"}'),
  /not an array/i,
);

// Malformed JSON → throws with helpful message.
assertThrows(
  "malformed JSON throws",
  () => parseV27Plan("[{this isn't json}]"),
  /JSON parse failed/i,
);

// Unknown template name → throws with sceneId + valid list.
assertThrows(
  "unknown template throws with sceneId",
  () => parseV27Plan(JSON.stringify([
    { sceneId: "sc_42", template: "make_it_pop", templateInputs: {} },
  ])),
  /sc_42.*hero_statement/i,
);

// Missing required inputs.
assertThrows(
  "hero_statement without hero throws",
  () => parseV27Plan(JSON.stringify([
    { sceneId: "sc_1", template: "hero_statement", templateInputs: {} },
  ])),
  /hero_statement requires inputs\.hero.*sc_1/i,
);
assertThrows(
  "hero_statement with empty hero throws",
  () => parseV27Plan(JSON.stringify([
    { sceneId: "sc_1", template: "hero_statement", templateInputs: { hero: "   " } },
  ])),
  /hero_statement requires inputs\.hero/i,
);
assertThrows(
  "comparison without pair throws",
  () => parseV27Plan(JSON.stringify([
    { sceneId: "sc_2", template: "comparison", templateInputs: {} },
  ])),
  /comparison requires inputs\.pair.*sc_2/i,
);
assertThrows(
  "comparison with single-element pair throws",
  () => parseV27Plan(JSON.stringify([
    { sceneId: "sc_2", template: "comparison", templateInputs: { pair: ["SGB"] } },
  ])),
  /comparison requires inputs\.pair/i,
);
assertThrows(
  "data_reveal without rows throws",
  () => parseV27Plan(JSON.stringify([
    { sceneId: "sc_3", template: "data_reveal", templateInputs: {} },
  ])),
  /data_reveal requires inputs\.rows.*sc_3/i,
);
assertThrows(
  "data_reveal with single row throws",
  () => parseV27Plan(JSON.stringify([
    { sceneId: "sc_3", template: "data_reveal", templateInputs: { rows: [{ label: "x", amount: "1" }] } },
  ])),
  /data_reveal requires inputs\.rows/i,
);
assertThrows(
  "data_reveal row missing amount throws",
  () => parseV27Plan(JSON.stringify([
    { sceneId: "sc_3", template: "data_reveal", templateInputs: { rows: [{ label: "x" }, { label: "y", amount: "2" }] } },
  ])),
  /row 0 missing label or amount.*sc_3/i,
);
assertThrows(
  "cinematic_quote without hero throws",
  () => parseV27Plan(JSON.stringify([
    { sceneId: "sc_4", template: "cinematic_quote", templateInputs: {} },
  ])),
  /cinematic_quote requires inputs\.hero.*sc_4/i,
);

// lower_third_caption with empty inputs is FINE (no required inputs).
{
  const r = parseV27Plan(JSON.stringify([
    { sceneId: "sc_1", template: "lower_third_caption", templateInputs: {} },
  ]));
  assertEq("lower_third_caption with empty inputs accepted", r.plan.length, 1);
}

// Missing sceneId throws.
assertThrows(
  "missing sceneId throws",
  () => parseV27Plan(JSON.stringify([
    { template: "hero_statement", templateInputs: { hero: "X" } },
  ])),
  /missing sceneId/i,
);

// ════════════════════════════════════════════════════════════════
// 5. parseV27Plan — soft pacing warnings
// ════════════════════════════════════════════════════════════════

console.log("\n── parseV27Plan soft pacing warnings ──────────────────────");

// > 70% lower_third_caption → warning.
{
  // 8/10 = 80% lower_third.
  const entries = [];
  for (let i = 0; i < 8; i++) {
    entries.push({ sceneId: `sc_${i + 1}`, template: "lower_third_caption", templateInputs: {} });
  }
  entries.push({ sceneId: "sc_9", template: "hero_statement", templateInputs: { hero: "X" } });
  entries.push({ sceneId: "sc_10", template: "cinematic_quote", templateInputs: { hero: "Done." } });
  const r = parseV27Plan(JSON.stringify(entries));
  assertEq("over-lower-third plan still parses", r.plan.length, 10);
  assertTruthy(
    "over-lower-third plan emits a warning",
    r.warnings.some((w) => /80%.*lower_third_caption/.test(w)),
  );
}

// Last scene is data_reveal → warning (not hero / lower_third / cinematic_quote).
{
  const entries = [
    { sceneId: "sc_1", template: "lower_third_caption", templateInputs: {} },
    { sceneId: "sc_2", template: "hero_statement", templateInputs: { hero: "X" } },
    { sceneId: "sc_3", template: "data_reveal", templateInputs: { rows: [{ label: "a", amount: "1" }, { label: "b", amount: "2" }] } },
  ];
  const r = parseV27Plan(JSON.stringify(entries));
  assertTruthy(
    "last scene = data_reveal triggers pacing warning",
    r.warnings.some((w) => /last scene is "data_reveal"/.test(w)),
  );
}

// Last scene = hero_statement → NO pacing warning (acceptable single-word CTA close).
{
  const entries = [
    { sceneId: "sc_1", template: "lower_third_caption", templateInputs: {} },
    { sceneId: "sc_2", template: "hero_statement", templateInputs: { hero: "FOLLOW" } },
  ];
  const r = parseV27Plan(JSON.stringify(entries));
  assertEq(
    "hero_statement close is acceptable (no pacing warning)",
    r.warnings.filter((w) => /last scene/.test(w)).length,
    0,
  );
}

// Empty plan → no warnings (no scenes to evaluate).
{
  const r = parseV27Plan("[]");
  assertEq("empty plan returns 0 entries", r.plan.length, 0);
  assertEq("empty plan has no warnings", r.warnings.length, 0);
}

// ════════════════════════════════════════════════════════════════
// 6. v26 plan piped through v27 parser → throws
// ════════════════════════════════════════════════════════════════

console.log("\n── v26 plan piped through parseV27Plan rejects ────────────");

const v26ShapedPlan = JSON.stringify([
  { sceneId: "sc_1", composition: "solo", primaryKind: "master_video", hint: "open" },
  { sceneId: "sc_2", composition: "solo", primaryKind: "css_animation", primaryAnimation: "stamp-reveal" },
]);
assertThrows(
  "v26-shaped plan throws when fed to parseV27Plan",
  () => parseV27Plan(v26ShapedPlan),
  /unknown template "undefined"|missing sceneId|hero_statement requires/i,
);

// And the v26 parser still accepts v26 shapes (sanity).
{
  const r = parseCompositionPlan(v26ShapedPlan);
  assertEq("v26 parser accepts v26 plan", r.plan.length, 2);
  assertEq("v26 parser sc_1 composition", r.plan[0].composition, "solo");
}

// ════════════════════════════════════════════════════════════════
// 7. Scene.planRationale carried through
// ════════════════════════════════════════════════════════════════

console.log("\n── Scene.planRationale wiring ──────────────────────────────");

const typesSrc = readFileSync(
  join(repoRoot, "packages/shared/src/types.ts"),
  "utf8",
);
assertTruthy(
  "Scene.planRationale typed in types.ts",
  /planRationale\?:\s*string/.test(typesSrc),
);
assertTruthy(
  "planRationale doc-string mentions v0.27.6b",
  /v0\.27\.6b[^\n]*[Rr]ationale|[Rr]ationale[^\n]*v0\.27\.6b/.test(typesSrc),
);

// StoryboardStep renders planRationale.
// v0.28.0r — SceneCard (which renders scene.planRationale) was
// extracted from StoryboardStep into components/ui/SceneCard.tsx.
// Read both and search the union so the assertions still pass.
const storyboardSrc =
  readFileSync(
    join(repoRoot, "apps/web/src/steps/StoryboardStep.tsx"),
    "utf8",
  ) +
  "\n" +
  readFileSync(
    join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
    "utf8",
  );
assertTruthy(
  "StoryboardStep references scene.planRationale",
  /scene\.planRationale/.test(storyboardSrc),
);
assertTruthy(
  "StoryboardStep uses 'why this template' label",
  /why this template/i.test(storyboardSrc),
);

// PipelineRunner branches on rendererFormatVersion.
const runnerSrc = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/PipelineRunner.tsx"),
  "utf8",
);
assertTruthy(
  "PipelineRunner imports parseV27Plan",
  /parseV27Plan/.test(runnerSrc),
);
// v0.28.0c — PipelineRunner branches on rendererFormatVersion to
// pick a parser. Pre-v0.28.0c: `piece.rendererFormatVersion === "v27"`.
// Post-v0.28.0c: refactored to extract the version into `fv` and
// match against either "v27" or "v28" (both use the template-first
// parser path; v28 routes through parseV28Plan which is a thin
// wrapper around parseV27Plan with the v28 flag set). Either shape
// satisfies the contract this smoke is checking — that the runner
// dispatches based on format version.
assertTruthy(
  "PipelineRunner branches on rendererFormatVersion (v27 or v28)",
  /piece\.rendererFormatVersion === "v27"/.test(runnerSrc)
    || /fv === "v27" \|\| fv === "v28"/.test(runnerSrc)
    || /rendererFormatVersion[\s\S]{0,200}===\s*"v27"/.test(runnerSrc),
);
assertTruthy(
  "PipelineRunner uses applyV27CompositionPlan",
  /applyV27CompositionPlan/.test(runnerSrc),
);
// v27 errors should be HARD failures — runner sets lastError and bails.
assertTruthy(
  "PipelineRunner surfaces v27 parse errors via setAssemblerStage",
  /lastError:.*err/.test(runnerSrc) || /lastError:.*String\(err\)/.test(runnerSrc),
);

// piece.ts wires the action.
const pieceSrc = readFileSync(
  join(repoRoot, "apps/web/src/store/piece.ts"),
  "utf8",
);
assertTruthy(
  "piece.ts imports V27ParsedPlanEntry",
  /type V27ParsedPlanEntry/.test(pieceSrc),
);
assertTruthy(
  "piece.ts exports applyV27CompositionPlan in PieceState",
  /applyV27CompositionPlan:\s*\(plan: V27ParsedPlanEntry\[\]\) => void/.test(pieceSrc),
);
assertTruthy(
  "piece.ts defines applyV27PlanEntryToScene helper",
  /function applyV27PlanEntryToScene\(/.test(pieceSrc),
);

// ════════════════════════════════════════════════════════════════
// 8. shared package re-exports the new parser surface
// ════════════════════════════════════════════════════════════════

console.log("\n── shared package re-exports ──────────────────────────────");

const indexSrc = readFileSync(
  join(repoRoot, "packages/shared/src/index.ts"),
  "utf8",
);
for (const name of [
  "parseV27Plan",
  "V27PlanEntry",
  "V27ParsedPlanEntry",
  "V27ParseResult",
]) {
  assertTruthy(
    `shared/index.ts re-exports ${name}`,
    new RegExp(`\\b${name}\\b`).test(indexSrc),
  );
}

// ════════════════════════════════════════════════════════════════
// 9. Architecture-decision invariant — no Scene.template field
// ════════════════════════════════════════════════════════════════

console.log("\n── Decision 1 = B invariant ───────────────────────────────");

// The Scene interface must NOT have grown a 'template' field. Decision 1
// = B says templates are planner-only — they expand to standard Scene
// fields before persist. A leaking `template` field would break the
// "Scene in IndexedDB looks identical to a manually-authored v27 Scene"
// guarantee.
const sceneInterfaceBlock = typesSrc.match(/export interface Scene \{[\s\S]*?^\}/m)?.[0] ?? "";
assertTruthy(
  "Scene interface present in types.ts",
  sceneInterfaceBlock.length > 0,
);
assertTruthy(
  "Scene interface does NOT have a 'template' field (Decision 1 = B)",
  !/^\s*template\?:\s/m.test(sceneInterfaceBlock),
);
// planRationale IS on Scene — that's not the template field; it's a
// free-form annotation.
assertTruthy(
  "Scene interface has planRationale (the v0.27.6b annotation)",
  /^\s*planRationale\?:\s*string/m.test(sceneInterfaceBlock),
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(`All ${passes} v0.27.6b planner-templates smoke tests passed.`);
  process.exit(0);
} else {
  console.error(`${failures} of ${passes + failures} test(s) failed.`);
  process.exit(1);
}
