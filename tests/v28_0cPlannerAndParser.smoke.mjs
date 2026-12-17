// tests/v28_0cPlannerAndParser.smoke.mjs
//
// v0.28.0c — AI planner integration for v28 anchored variants.
//
// Covers:
//   - The v28 prompt branch in compositionPlannerPrompt.js (presence,
//     all 8 anchored template names mentioned, all 5 v27 names
//     carried over, masterVideoHasSpeakerHand instruction, handX/
//     handY guidance, default values, prompt-size sanity).
//   - The parser's v28 path (handX/handY validation + clamping +
//     defaults, anchored-template stripping for non-anchored
//     entries, unknown-template fallback to hero_statement,
//     end-to-end shape).
//   - The exported helpers (ANCHORED_TEMPLATES set + isAnchoredTemplate).
//
// Run with: tsx tests/v28_0cPlannerAndParser.smoke.mjs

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
function assertTruthy(name, actual) {
  if (actual) pass(name);
  else fail(`${name}: expected truthy, got ${JSON.stringify(actual)}`);
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected to contain ${JSON.stringify(needle)}; got ${typeof str === "string" ? str.slice(0, 200) + "…" : JSON.stringify(str)}`,
    );
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}

// ════════════════════════════════════════════════════════════════
// Imports
// ════════════════════════════════════════════════════════════════

const promptModule = await import(
  "../packages/shared/src/data/compositionPlannerPrompt.js"
);
const { buildCompositionPlannerPrompt } = promptModule;

const parserModule = await import(
  "../packages/shared/src/data/compositionPlanParser.ts"
);
const {
  parseV27Plan,
  parseV28Plan,
  ANCHORED_TEMPLATES,
  isAnchoredTemplate,
} = parserModule;

// Minimal piece factory — three scenes, valid brief shape.
function makePiece(formatVersion, briefOverrides = {}) {
  return {
    id: "test-piece",
    rendererFormatVersion: formatVersion,
    brief: {
      targetDurationSec: 30,
      primaryPlatform: "instagram",
      pillarId: "ai-x-gold",
      audienceNote: "indian gold buyers",
      toneNote: "trust-first, educational, hinglish OK",
      ...briefOverrides,
    },
    storyboard: {
      scenes: [
        { id: "sc_1", durationSec: 3, voice: "Hook line — face on screen.", visualBrief: "" },
        { id: "sc_2", durationSec: 3, voice: "Aaj rate ₹13,400 hai.", visualBrief: "" },
        { id: "sc_3", durationSec: 4, voice: "Follow for more.", visualBrief: "" },
      ],
    },
    masterFootage: { fileRef: "ref://test-master" },
  };
}

// ════════════════════════════════════════════════════════════════
// Task 1 — v28 prompt branch presence + content
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 1: v28 prompt branch ───────────────────────────────");

const v27Prompt = buildCompositionPlannerPrompt(makePiece("v27"), {});
const v28Prompt = buildCompositionPlannerPrompt(makePiece("v28"), {});

assertTruthy(
  "v27 vs v28 prompt: contents differ (v28 branch fires)",
  v27Prompt !== v28Prompt,
);

assertContains(
  "v28 prompt: identifies as v28 format",
  v28Prompt,
  "Reelchain v28 format",
);
assertContains(
  "v28 prompt: mentions in-hand overlay variants",
  v28Prompt,
  "in-hand overlay",
);

// All 8 anchored template names must appear in the prompt.
const anchoredNames = [
  "anchored_statbadge",
  "anchored_infocard",
  "anchored_polaroid",
  "anchored_sticker",
  "anchored_miniphone",
  "anchored_coinstack",
  "anchored_scroll",
  "anchored_stamp",
];
for (const name of anchoredNames) {
  assertContains(`v28 prompt mentions ${name}`, v28Prompt, name);
}

// All 5 v27 templates carried over.
const v27Names = [
  "hero_statement",
  "data_reveal",
  "comparison",
  "lower_third_caption",
  "cinematic_quote",
];
for (const name of v27Names) {
  assertContains(`v28 prompt carries over ${name}`, v28Prompt, name);
}

// Master-video awareness.
assertContains(
  "v28 prompt: mentions masterVideoHasSpeakerHand flag",
  v28Prompt,
  "masterVideoHasSpeakerHand",
);
assertContains(
  "v28 prompt: instructs AI to AVOID anchored when flag false",
  v28Prompt,
  "AVOID",
);

// handX / handY guidance + defaults.
assertContains("v28 prompt: mentions handX", v28Prompt, "handX");
assertContains("v28 prompt: mentions handY", v28Prompt, "handY");
assertContains(
  "v28 prompt: mentions default handX 50",
  v28Prompt,
  "handX: 50",
);
assertContains(
  "v28 prompt: mentions default handY 70",
  v28Prompt,
  "handY: 70",
);

// Prompt size sanity. v27 is ~16KB (worked examples); v28 should be
// larger than 8KB (8 templates need real content) but smaller than
// the ceiling (catch runaway growth). Ceiling bumped 25KB → 28KB in
// v0.30 (Phase 3): the caption-template-selection block + meta-JSON
// output schema instructions add ~1.5 KB of intentional content so
// the planner can recommend a caption preset by script tone.
assertTruthy(
  `v28 prompt size > 8KB (got ${v28Prompt.length} bytes)`,
  v28Prompt.length > 8000,
);
assertTruthy(
  `v28 prompt size < 28KB (got ${v28Prompt.length} bytes)`,
  v28Prompt.length < 28000,
);

// masterVideoHasSpeakerHand flag interpolation — when false, the
// prompt should reflect the value in the brief block AND change
// the final reminder from "mix anchored and non-anchored" to
// "avoid anchored_*".
const v28PromptNoHand = buildCompositionPlannerPrompt(
  makePiece("v28", { masterVideoHasSpeakerHand: false }),
  {},
);
assertContains(
  "v28 prompt (hand=false): brief reads 'masterVideoHasSpeakerHand: false'",
  v28PromptNoHand,
  "masterVideoHasSpeakerHand: false",
);
assertContains(
  "v28 prompt (hand=false): final reminder tells AI to avoid anchored",
  v28PromptNoHand,
  "Avoid anchored_* templates",
);
assertContains(
  "v28 prompt (hand=true): brief reads 'masterVideoHasSpeakerHand: true'",
  v28Prompt,
  "masterVideoHasSpeakerHand: true",
);

// Output schema example shows handX/handY inside templateInputs.
assertContains(
  "v28 prompt: schema example includes handX inside templateInputs",
  v28Prompt,
  '"handX": 50',
);

// ════════════════════════════════════════════════════════════════
// Task 2 — Parser: anchor coordinate handling (v28 only)
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 2: parser anchor coords ────────────────────────────");

function makePlanJson(entries) {
  return JSON.stringify(entries);
}

// Valid anchor coords pass through.
{
  const raw = makePlanJson([
    {
      sceneId: "sc_1",
      template: "anchored_statbadge",
      templateInputs: {
        label: "RATE",
        num: "₹13,400",
        sub: "PER GRAM",
        handX: 30,
        handY: 70,
      },
      rationale: "Test",
    },
  ]);
  const { plan, warnings } = parseV28Plan(raw);
  assertEq("valid handX threads to Scene", plan[0].handX, 30);
  assertEq("valid handY threads to Scene", plan[0].handY, 70);
  assertEq(
    "valid coords: no warnings about clamping",
    warnings.filter((w) => w.includes("handX") || w.includes("handY"))
      .length,
    0,
  );
}

// Out of range clamps to default.
{
  const raw = makePlanJson([
    {
      sceneId: "sc_1",
      template: "anchored_statbadge",
      templateInputs: {
        label: "RATE",
        num: "₹13,400",
        handX: 200,
        handY: -5,
      },
      rationale: "Test",
    },
  ]);
  const { plan, warnings } = parseV28Plan(raw);
  assertEq("handX 200 (out of range) → default 50", plan[0].handX, 50);
  assertEq("handY -5 (out of range) → default 70", plan[0].handY, 70);
  assertTruthy(
    "out-of-range clamps emit warnings",
    warnings.some((w) => w.includes("clamped")),
  );
}

// Wrong type defaults.
{
  const raw = makePlanJson([
    {
      sceneId: "sc_1",
      template: "anchored_statbadge",
      templateInputs: {
        label: "RATE",
        num: "₹13,400",
        handX: "left",
        handY: null,
      },
      rationale: "Test",
    },
  ]);
  const { plan } = parseV28Plan(raw);
  assertEq("handX 'left' (string) → default 50", plan[0].handX, 50);
  assertEq("handY null → default 70", plan[0].handY, 70);
}

// Missing → defaults.
{
  const raw = makePlanJson([
    {
      sceneId: "sc_1",
      template: "anchored_statbadge",
      templateInputs: { label: "RATE", num: "₹13,400" },
      rationale: "Test",
    },
  ]);
  const { plan, warnings } = parseV28Plan(raw);
  assertEq("missing handX → default 50", plan[0].handX, 50);
  assertEq("missing handY → default 70", plan[0].handY, 70);
  // No warnings — defaults are the expected path.
  assertEq(
    "missing coords: no clamping warnings",
    warnings.filter((w) => w.includes("clamped")).length,
    0,
  );
}

// Float rounds to integer.
{
  const raw = makePlanJson([
    {
      sceneId: "sc_1",
      template: "anchored_statbadge",
      templateInputs: { label: "RATE", num: "₹13,400", handX: 33.7, handY: 66.4 },
      rationale: "Test",
    },
  ]);
  const { plan } = parseV28Plan(raw);
  assertEq("handX 33.7 → rounds to 34", plan[0].handX, 34);
  assertEq("handY 66.4 → rounds to 66", plan[0].handY, 66);
}

// NaN falls to default.
{
  const raw = makePlanJson([
    {
      sceneId: "sc_1",
      template: "anchored_statbadge",
      templateInputs: { label: "RATE", num: "₹13,400", handX: Number.NaN },
      rationale: "Test",
    },
  ]);
  // JSON.stringify of NaN becomes null, so this tests the null path.
  // The clampPct helper's NaN guard fires when the string-to-number
  // round trip preserves NaN (which it doesn't via JSON), but we can
  // simulate by injecting NaN-as-null and verifying the fallback.
  const { plan } = parseV28Plan(raw);
  assertEq("NaN-derived handX → default 50", plan[0].handX, 50);
}

// templateInputs DOES NOT contain handX/handY when passed to expandToScene
// (we verify by checking the resulting Scene doesn't carry them as card
// props — the secondary VisualSource's cssAnimationProps shouldn't include
// handX/handY).
{
  const raw = makePlanJson([
    {
      sceneId: "sc_1",
      template: "anchored_statbadge",
      templateInputs: { label: "RATE", num: "₹13,400", handX: 30, handY: 60 },
      rationale: "Test",
    },
  ]);
  const { plan } = parseV28Plan(raw);
  const cssProps = plan[0].secondary?.cssAnimationProps ?? {};
  assertEq(
    "anchor coords stripped from cssAnimationProps (handX absent)",
    cssProps.handX,
    undefined,
  );
  assertEq(
    "anchor coords stripped from cssAnimationProps (handY absent)",
    cssProps.handY,
    undefined,
  );
}

// ════════════════════════════════════════════════════════════════
// Task 3 — Parser: non-anchored templates strip handX/handY
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 3: non-anchored stripping ──────────────────────────");

{
  const raw = makePlanJson([
    {
      sceneId: "sc_1",
      template: "hero_statement",
      templateInputs: { hero: "₹13,400", handX: 50, handY: 70 },
      rationale: "Test",
    },
  ]);
  const { plan, warnings } = parseV28Plan(raw);
  assertEq(
    "non-anchored hero_statement: Scene.handX undefined",
    plan[0].handX,
    undefined,
  );
  assertEq(
    "non-anchored hero_statement: Scene.handY undefined",
    plan[0].handY,
    undefined,
  );
  assertTruthy(
    "non-anchored coord-strip: warning logged",
    warnings.some((w) =>
      w.includes("handX/handY for non-anchored template"),
    ),
  );
}

// ════════════════════════════════════════════════════════════════
// Task 4 — Parser: unknown template falls back to hero_statement (v28)
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 4: unknown template fallback (v28) ─────────────────");

{
  const raw = makePlanJson([
    {
      sceneId: "sc_1",
      template: "made_up_template",
      templateInputs: { hero: "₹13,400" },
      rationale: "Test",
    },
  ]);
  const { plan, warnings } = parseV28Plan(raw);
  assertEq(
    "unknown template (v28): plan still produced (1 entry)",
    plan.length,
    1,
  );
  assertTruthy(
    "unknown template (v28): warning logged about fallback",
    warnings.some(
      (w) =>
        w.includes("unknown template") && w.includes("hero_statement"),
    ),
  );
  // The fallback ran hero_statement's expandToScene with the
  // hero input that was already present. So the Scene should
  // have a composition matching hero_statement's output.
  assertTruthy(
    "unknown template (v28): expanded to hero_statement shape",
    plan[0].composition === "solo",
  );
}

// v27 regression — unknown template still THROWS (existing contract).
{
  const raw = makePlanJson([
    {
      sceneId: "sc_1",
      template: "made_up_template",
      templateInputs: { hero: "Test" },
      rationale: "Test",
    },
  ]);
  let threw = false;
  try {
    parseV27Plan(raw);
  } catch (err) {
    threw = true;
    assertContains(
      "v27 regression: unknown template error mentions made_up_template",
      err.message,
      "made_up_template",
    );
  }
  assertTruthy("v27 regression: unknown template throws", threw);
}

// ════════════════════════════════════════════════════════════════
// Task 5 — End-to-end: mixed anchored + non-anchored plan
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 5: end-to-end mixed plan ───────────────────────────");

{
  const raw = makePlanJson([
    {
      sceneId: "sc_1",
      template: "lower_third_caption",
      templateInputs: {},
      rationale: "Hook — face on screen.",
    },
    {
      sceneId: "sc_2",
      template: "anchored_statbadge",
      templateInputs: {
        label: "— RATE —",
        num: "₹13,400",
        sub: "PER GRAM",
        handX: 50,
        handY: 70,
      },
      rationale: "Today's price held in the speaker's hand.",
    },
    {
      sceneId: "sc_3",
      template: "anchored_coinstack",
      templateInputs: {
        label: "+ ₹47,000",
        count: 5,
        handX: 50,
        handY: 75,
      },
      rationale: "Money flow accumulating over years.",
    },
    {
      sceneId: "sc_4",
      template: "cinematic_quote",
      templateInputs: { hero: "Save this for next time you walk into a showroom." },
      rationale: "Closing CTA.",
    },
  ]);
  const { plan, warnings } = parseV28Plan(raw);
  assertEq("end-to-end: 4 scenes parsed", plan.length, 4);
  // Anchored scenes carry handX/handY; non-anchored don't.
  assertEq("e2e sc_1 (lower_third): no handX", plan[0].handX, undefined);
  assertEq("e2e sc_2 (statbadge): handX=50", plan[1].handX, 50);
  assertEq("e2e sc_2 (statbadge): handY=70", plan[1].handY, 70);
  assertEq("e2e sc_3 (coinstack): handY=75", plan[2].handY, 75);
  assertEq("e2e sc_4 (quote): no handX", plan[3].handX, undefined);
  // No surprise warnings on a clean plan.
  const stripWarnings = warnings.filter((w) =>
    w.includes("handX/handY for non-anchored"),
  );
  assertEq("e2e clean plan: no non-anchored strip warnings", stripWarnings.length, 0);
  // Plan rationale survives.
  assertEq(
    "e2e: planRationale carried through",
    plan[1].planRationale,
    "Today's price held in the speaker's hand.",
  );
}

// v27 regression — same logic still parses a v27 plan correctly.
{
  const raw = makePlanJson([
    {
      sceneId: "sc_1",
      template: "lower_third_caption",
      templateInputs: {},
      rationale: "Hook.",
    },
    {
      sceneId: "sc_2",
      template: "hero_statement",
      templateInputs: { hero: "₹13,400" },
      rationale: "Price stamp.",
    },
    {
      sceneId: "sc_3",
      template: "cinematic_quote",
      templateInputs: { hero: "Follow for more." },
      rationale: "Close.",
    },
  ]);
  const { plan } = parseV27Plan(raw);
  assertEq("v27 regression: 3 scenes parsed", plan.length, 3);
}

// ════════════════════════════════════════════════════════════════
// Task 6 — Exports: ANCHORED_TEMPLATES + isAnchoredTemplate
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 6: anchored-template exports ───────────────────────");

assertEq("ANCHORED_TEMPLATES.size === 8", ANCHORED_TEMPLATES.size, 8);
assertTruthy(
  "isAnchoredTemplate('anchored_statbadge') === true",
  isAnchoredTemplate("anchored_statbadge"),
);
assertTruthy(
  "isAnchoredTemplate('anchored_scroll') === true",
  isAnchoredTemplate("anchored_scroll"),
);
assertEq(
  "isAnchoredTemplate('hero_statement') === false",
  isAnchoredTemplate("hero_statement"),
  false,
);
assertEq(
  "isAnchoredTemplate('made_up') === false",
  isAnchoredTemplate("made_up"),
  false,
);

// All 8 v28 templates are members.
for (const name of anchoredNames) {
  assertTruthy(
    `ANCHORED_TEMPLATES contains ${name}`,
    ANCHORED_TEMPLATES.has(name),
  );
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(`\n──────────────────────────────────────────────────────────`);
console.log(`Total: ${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
