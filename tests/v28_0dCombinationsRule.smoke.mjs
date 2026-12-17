// tests/v28_0dCombinationsRule.smoke.mjs
//
// v0.28.0d — Anti-monotony combinations rule + density rhythm
// guidance in the v28 composition planner prompt.
//
// Verifies the prose presence of:
//   - hard rule: no anchored variant in 3 consecutive scenes
//   - soft guidance: density rhythm
//   - final-reminders bullet (intentional duplication for emphasis)
//   - v27 prompt's anti-monotony rule still intact (regression)
//
// What this smoke does NOT verify: that the AI actually FOLLOWS the
// rule on real plans. That requires an LLM call and is the manual
// gate (re-derive a multi-numeric script, inspect for 3-in-a-row
// anchored variants).
//
// Run with: tsx tests/v28_0dCombinationsRule.smoke.mjs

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
      `${name}: expected to contain ${JSON.stringify(needle)}, got ${typeof str === "string" ? str.slice(0, 200) + "…" : JSON.stringify(str)}`,
    );
}
function assertInRange(name, n, min, max) {
  if (typeof n === "number" && n >= min && n <= max) pass(name);
  else fail(`${name}: ${n} not in [${min}, ${max}]`);
}

// ════════════════════════════════════════════════════════════════
// Build a v28 prompt and a v27 prompt
// ════════════════════════════════════════════════════════════════

const promptModule = await import(
  "../packages/shared/src/data/compositionPlannerPrompt.js"
);
const { buildCompositionPlannerPrompt } = promptModule;

// v28 piece — has masterFootage + v28-eligible style, so the v28
// branch is selected. The relevant field is `rendererFormatVersion`
// (not `formatVersion` — that's a separate piece-level field).
const v28Piece = {
  rendererFormatVersion: "v28",
  masterVideoHasSpeakerHand: true,
  research: { topic: "Test SGB script" },
  brief: { hook: "Test hook" },
  script: {
    lines: [
      { id: "sc_1", speakerSays: "Aaj baat karte hain SGB ke baare mein" },
      { id: "sc_2", speakerSays: "21 February 2024 ko RBI ne announce kiya" },
      { id: "sc_3", speakerSays: "Rate ₹13,400 per gram" },
      { id: "sc_4", speakerSays: "Yeh decision hai aapke favor mein" },
    ],
  },
  storyboard: {
    scenes: [
      { id: "sc_1", composition: "lower_third_caption" },
      { id: "sc_2", composition: "anchored_overlay" },
      { id: "sc_3", composition: "anchored_overlay" },
      { id: "sc_4", composition: "cinematic_quote" },
    ],
  },
  styleId: "brutalist",
};

const v26Piece = {
  ...v28Piece,
  rendererFormatVersion: "v26",
};

const v28Prompt = buildCompositionPlannerPrompt(v28Piece);
const v26Prompt = buildCompositionPlannerPrompt(v26Piece);

// ════════════════════════════════════════════════════════════════
// 1. Combinations rule prose in v28 prompt
// ════════════════════════════════════════════════════════════════

console.log("\n── 1. v28 prompt: hard combinations rule ──\n");

assertContains(
  "v28 prompt has '# Combinations rule' header",
  v28Prompt,
  "# Combinations rule",
);

assertContains(
  "v28 prompt declares HARD CONSTRAINT framing",
  v28Prompt,
  "HARD CONSTRAINT",
);

assertContains(
  "v28 prompt: anti-monotony prose",
  v28Prompt,
  "No anchored template may run for more than 2 consecutive scenes",
);

assertContains(
  "v28 prompt: cross-family rule reference (mirrors v27 line 443)",
  v28Prompt,
  "no composition family",
);

// ════════════════════════════════════════════════════════════════
// 2. Density rhythm soft guidance
// ════════════════════════════════════════════════════════════════

console.log("\n── 2. v28 prompt: soft density rhythm guidance ──\n");

assertContains(
  "v28 prompt has '# Density rhythm' header",
  v28Prompt,
  "# Density rhythm",
);

assertContains(
  "v28 prompt declares SOFT GUIDANCE framing",
  v28Prompt,
  "SOFT GUIDANCE",
);

assertContains(
  "v28 prompt mentions 'dense' cards",
  v28Prompt,
  "Dense cards",
);

assertContains(
  "v28 prompt mentions 'breathing' cards",
  v28Prompt,
  "Breathing cards",
);

// ════════════════════════════════════════════════════════════════
// 3. Final reminders duplicate-emphasis bullet
// ════════════════════════════════════════════════════════════════

console.log("\n── 3. Final-reminders bullet duplicates rule ──\n");

assertContains(
  "v28 prompt's final reminders has anti-monotony bullet",
  v28Prompt,
  "No anchored template appears more than twice in a row",
);

// Order: combinations rule first, then density rhythm, then final
// reminders. The duplicate bullet should appear AFTER the dedicated
// section (so the AI sees it twice as it reads through).
const combIdx = v28Prompt.indexOf("# Combinations rule");
const densityIdx = v28Prompt.indexOf("# Density rhythm");
const finalIdx = v28Prompt.indexOf("# Final reminders");
const reminderBulletIdx = v28Prompt.indexOf(
  "No anchored template appears more than twice",
);
if (combIdx > 0 && densityIdx > combIdx && finalIdx > densityIdx) {
  pass("section order: combinations → density → final reminders");
} else {
  fail(
    `section order wrong: combinations@${combIdx} density@${densityIdx} final@${finalIdx}`,
  );
}
if (reminderBulletIdx > finalIdx) {
  pass("anti-monotony reminder bullet appears within final reminders");
} else {
  fail(
    `reminder bullet @${reminderBulletIdx} not after final-reminders header @${finalIdx}`,
  );
}

// ════════════════════════════════════════════════════════════════
// 4. v26 prompt regression — line-443-style anti-monotony rule
// ════════════════════════════════════════════════════════════════

console.log("\n── 4. v26 prompt: anti-monotony rule preserved ──\n");

// The "No composition family may run for more than 2 consecutive"
// rule originates in buildV26PromptBody (line 437-445). v27/v28
// pieces use template-first prompt bodies that don't carry this
// rule directly — v0.28.0d adds a parallel HARD CONSTRAINT for v28
// (verified above) and v27 pieces are unaffected by this phase.
//
// This regression check guards the v26 path: if a future edit
// removes the rule from buildV26PromptBody, the smoke catches it.
assertContains(
  "v26 prompt still has 'No composition family may run for more than 2'",
  v26Prompt,
  "No composition family may run for more than 2 consecutive",
);

// ════════════════════════════════════════════════════════════════
// 5. Prompt size still in budget
// ════════════════════════════════════════════════════════════════

console.log("\n── 5. v28 prompt size still in budget ──\n");

const v28Size = v28Prompt.length;
console.log(`  v28 prompt size: ${v28Size} chars (~${Math.round(v28Size / 4)} tokens)`);
assertInRange("v28 prompt size 8000-25000 chars", v28Size, 8000, 25000);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(`\n${passes} pass, ${failures} fail`);
process.exit(failures === 0 ? 0 : 1);
