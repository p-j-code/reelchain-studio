// tests/v29_0aFoundations.smoke.mjs
//
// v0.29.0a — Cookbook foundations: v29 format-version cascade,
// 8 motion verbs, --font-editorial, --shadow-hard, voice rules.
//
// Static-fixture guards covering the 5 implementation tasks in
// CHANGELOG-v0.29.0a.md. Mirrors the harness style of
// tests/v28_0aAnchoredOverlay.smoke.mjs. The fingerprint substrings
// are design-fidelity guards: if a future edit silently changes
// a token value, keyframe transform, or curve string, this smoke
// fails before the regression ships to MP4.
//
// Run with: tsx tests/v29_0aFoundations.smoke.mjs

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
      `${name}: expected to contain ${JSON.stringify(needle)}, got ${typeof str === "string" ? str.slice(0, 200) + "…" : JSON.stringify(str)}`,
    );
}
function assertCountEq(name, str, needle, expected) {
  if (typeof str !== "string") {
    fail(`${name}: input not a string`);
    return;
  }
  // Count non-overlapping occurrences.
  let count = 0;
  let idx = 0;
  while ((idx = str.indexOf(needle, idx)) !== -1) {
    count += 1;
    idx += needle.length;
  }
  if (count === expected) pass(`${name} (found ${count})`);
  else fail(`${name}: expected ${expected} occurrences of ${JSON.stringify(needle)}, got ${count}`);
}
function assertRegex(name, str, regex) {
  if (typeof str === "string" && regex.test(str)) pass(name);
  else fail(`${name}: regex ${regex} did not match`);
}
function assertGte(name, actual, threshold) {
  if (typeof actual === "number" && actual >= threshold) pass(`${name} (${actual} ≥ ${threshold})`);
  else fail(`${name}: expected ≥ ${threshold}, got ${JSON.stringify(actual)}`);
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

const baseStylesSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);

const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);

const plannerPromptSource = readFileSync(
  join(repoRoot, "packages/shared/src/data/compositionPlannerPrompt.js"),
  "utf8",
);

const rootPackageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// ════════════════════════════════════════════════════════════════
// Task 1 — v29 cascade scope in baseStyles.ts
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 1: v29 cascade scope ────────────────────────────────");

assertCountEq(
  "baseStyles: '.scene[data-fv=\"v29\"] {' appears exactly once",
  baseStylesSource,
  '.scene[data-fv="v29"] {',
  1,
);

assertContains(
  "baseStyles: v29 declares --font-editorial: 'Fraunces'",
  baseStylesSource,
  "--font-editorial: 'Fraunces'",
);

assertContains(
  "baseStyles: v29 declares --shadow-hard: 6px 6px 0 var(--ink)",
  baseStylesSource,
  "--shadow-hard: 6px 6px 0 var(--ink)",
);

// ────── 14 color tokens at cookbook-spec values ──────
const v29ColorTokens = [
  ["--ink: #0A0A0A", "ink"],
  ["--ink-soft: #1A1A1A", "ink-soft"],
  ["--ink-card: #131313", "ink-card"],
  ["--ink-line: rgba(232,180,27,0.12)", "ink-line"],
  ["--bone: #FAF7F0", "bone"],
  ["--bone-dim: #E8E4D8", "bone-dim"],
  ["--bone-mid: #B8B5AB", "bone-mid"],
  ["--gold: #E8B41B", "gold"],
  ["--gold-deep: #B8860B", "gold-deep"],
  ["--gold-glow: #FFD96B", "gold-glow"],
  ["--alert: #E63946", "alert"],
  ["--alert-glow: #FF6B72", "alert-glow"],
  ["--success: #2D6A4F", "success"],
  ["--success-glow: #52B788", "success-glow"],
];
for (const [decl, label] of v29ColorTokens) {
  assertContains(
    `baseStyles: v29 declares ${label} at cookbook-spec value`,
    baseStylesSource,
    decl,
  );
}

// ════════════════════════════════════════════════════════════════
// Task 2 — Eight cookbook motion keyframes
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 2: 8 cookbook motion verbs ──────────────────────────");

const v29Verbs = [
  "v29-stampSlam",
  "v29-paperDrop",
  "v29-slideUp",
  "v29-fadeUp",
  "v29-shimmer",
  "v29-peel",
  "v29-draw",
  "v29-strikeThrough",
];
for (const verb of v29Verbs) {
  assertContains(
    `baseStyles: declares @keyframes ${verb}`,
    baseStylesSource,
    `@keyframes ${verb}`,
  );
}

// ────── Per-verb fingerprint guards (one distinctive declaration each) ──────
const verbFingerprints = [
  ["stampSlam: rotate(-25deg) scale(2)", "rotate(-25deg) scale(2)"],
  ["paperDrop: rotate(-15deg) translateY(-40%) scale(0.9)", "rotate(-15deg) translateY(-40%) scale(0.9)"],
  ["slideUp: translateY(100%) opening", "translateY(100%); opacity: 0;"],
  ["fadeUp: translateY(10px) opening", "opacity: 0; transform: translateY(10px);"],
  ["shimmer: translateX(-100%) → translateX(100%)", "translateX(-100%);"],
  ["peel: translateX(140%) rotate(20deg)", "translateX(140%) rotate(20deg)"],
  ["draw: stroke-dashoffset: 0", "stroke-dashoffset: 0;"],
  ["strikeThrough: width: 100%", "width: 100%; opacity: 1;"],
];
for (const [label, needle] of verbFingerprints) {
  assertContains(`baseStyles: ${label}`, baseStylesSource, needle);
}

// ════════════════════════════════════════════════════════════════
// Task 3 — compositionRenderer.ts — type union and three branches
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 3: rendererFormatVersion v29 wiring ─────────────────");

assertRegex(
  "compositionRenderer: rendererFormatVersion type union includes \"v29\"",
  compositionRendererSource,
  /rendererFormatVersion\?:\s*"v26"\s*\|\s*"v27"\s*\|\s*"v28"\s*\|\s*"v29"\s*;/,
);

// The brief: "contains formatVersion === \"v29\" at least three times".
// Two of the three occurrences are the v27Attrs / inlineStyle branches
// (use `formatVersion ===`); the third is the mood-bridge gate (uses
// `fv ===`). We count the union of both spellings and assert ≥ 3.
const formatVersionV29Matches = compositionRendererSource.match(
  /formatVersion === "v29"/g,
);
const fvV29Matches = compositionRendererSource.match(/fv === "v29"/g);
const totalV29Branches =
  (formatVersionV29Matches?.length ?? 0) + (fvV29Matches?.length ?? 0);
assertGte(
  "compositionRenderer: at least 3 v29 branch matches across (formatVersion === \"v29\" / fv === \"v29\")",
  totalV29Branches,
  3,
);

// ════════════════════════════════════════════════════════════════
// Task 4 — Planner prompt — buildV29PromptBody and dispatch
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 4: planner prompt v29 wiring ────────────────────────");

assertRegex(
  "compositionPlannerPrompt: declares buildV29PromptBody (function form)",
  plannerPromptSource,
  /function\s+buildV29PromptBody\b|buildV29PromptBody\s*=/,
);

assertContains(
  "compositionPlannerPrompt: dispatches on formatVersion === \"v29\"",
  plannerPromptSource,
  'formatVersion === "v29"',
);

assertContains(
  "compositionPlannerPrompt: declares VOICE_RULES_V29_BLOCK",
  plannerPromptSource,
  "VOICE_RULES_V29_BLOCK",
);

// ────── Programmatic dispatch + voice-rules presence ──────
const plannerModule = await import(
  "../packages/shared/src/data/compositionPlannerPrompt.js"
);
const { buildAssemblerPrompt } = plannerModule;

const v29FixturePiece = {
  rendererFormatVersion: "v29",
  brief: {
    audienceNote: "Indian retail jewelry buyers",
    toneNote: "trust-first educational",
    primaryPlatform: "instagram",
    targetDurationSec: 30,
    masterVideoHasSpeakerHand: true,
  },
  storyboard: {
    scenes: [
      { id: "s1", durationSec: 4, voice: "₹13,400 per gram.", visualBrief: "rate stat" },
      { id: "s2", durationSec: 5, voice: "Yeh number hain.", visualBrief: "explainer" },
      { id: "s3", durationSec: 4, voice: "Save karo aaj.", visualBrief: "cta" },
    ],
  },
};

let v29Prompt;
try {
  v29Prompt = buildAssemblerPrompt(v29FixturePiece);
  pass("buildAssemblerPrompt: v29 fixture renders without throw");
} catch (err) {
  fail(`buildAssemblerPrompt: v29 fixture threw: ${err?.message ?? err}`);
  v29Prompt = "";
}

assertContains(
  "v29 prompt body: contains '# Voice rules' header",
  v29Prompt,
  "# Voice rules",
);

const voiceRuleLeads = [
  "Open with a number",
  "One sentence per beat",
  "Hinglish casual",
  "End with action",
];
for (const lead of voiceRuleLeads) {
  assertContains(
    `v29 prompt body: contains voice rule lead phrase "${lead}"`,
    v29Prompt,
    lead,
  );
}

// Sanity: the v29 prompt must still inherit the v28 body shape.
// We don't assert byte-equality with v28 (the voice-rules insertion
// changes the body), but the v28 marker phrase must be present.
assertContains(
  "v29 prompt body: still inherits v28 body marker (Reelchain v28 format)",
  v29Prompt,
  "Reelchain v28 format",
);

// ════════════════════════════════════════════════════════════════
// Task 5 — package.json version bump
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 5: package.json version ─────────────────────────────");

// semver pre-release: 0.29.0-a >= 0.29.0-a is trivially true.
// Compare numerically: split major.minor.patch and verify the
// version string starts with "0.29.0".
const ver = rootPackageJson.version;
// v0.31.0a — widened from `ver.startsWith("0.29.0")` to also accept
// later 0.X.Y phases (0.30.x, 0.31.x, etc.). The original assertion
// guarded the v0.29.0a bump; once that bump landed, the floor is
// satisfied by any version >= 0.29.0-a. Match either the v29 letter
// pre-release form OR any 0.X.Y(-Z) where X >= 29.
const VER_OK = /^0\.(29\.0-[a-z]+|29\.\d+|[3-9]\d?\.\d+(?:-[a-z]+)?)$/;
if (typeof ver === "string" && VER_OK.test(ver)) {
  pass(`package.json: version is ${ver} (≥ 0.29.0-a)`);
} else {
  fail(`package.json: expected version >= 0.29.0-a, got ${JSON.stringify(ver)}`);
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(`\n──────────────────────────────────────────────────────────`);
console.log(`Total: ${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
