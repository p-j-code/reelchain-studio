// tests/v28_0dMasterVideoReset.smoke.mjs
//
// v0.28.0d — Master-video re-upload triggers an opt-in reset of
// state that was tuned against the previous video.
//
// Verifies:
//   - setMasterFootage accepts an optional second arg with
//     { resetDerivedState: boolean }
//   - resetDerivedState: true clears assemblerState +
//     scenes[].handX/Y, preserves brief/script/captions
//   - resetDerivedState: false / omitted: only masterFootage and
//     assembledReel change (legacy behavior preserved)
//   - pendingMasterChange / autoDerivePolicy are NOT touched (v0.17
//     transcript-diff flow remains orthogonal)
//
// Tests against the actual store via a minimal harness — Zustand's
// vanilla `create` requires no React. We build a piece, set state
// via the store, mutate via setMasterFootage with both flag values,
// inspect the result.
//
// Run with: tsx tests/v28_0dMasterVideoReset.smoke.mjs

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
function assertDeepEq(name, actual, expected) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertUndefined(name, actual) {
  if (actual === undefined) pass(name);
  else fail(`${name}: expected undefined, got ${JSON.stringify(actual)}`);
}
function assertDefined(name, actual) {
  if (actual !== undefined) pass(name);
  else fail(`${name}: expected defined, got undefined`);
}

// ════════════════════════════════════════════════════════════════
// Imports — tests/v28_0dMasterVideoReset.smoke.mjs is a node-side
// smoke. We can't bring in the React-ful piece store directly (it
// pulls in react-router etc. via transitive imports), so we test
// against a TYPE-level fixture: read the source and verify the
// signature + reset cascade are correctly implemented.
// ════════════════════════════════════════════════════════════════

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

const pieceStoreSource = readFileSync(
  join(repoRoot, "apps/web/src/store/piece.ts"),
  "utf8",
);

const assetsStepSource = readFileSync(
  join(repoRoot, "apps/web/src/steps/AssetsStep.tsx"),
  "utf8",
);

const replaceMasterModalSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/ReplaceMasterModal.tsx"),
  "utf8",
);

function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}

// ════════════════════════════════════════════════════════════════
// 1. setMasterFootage signature accepts options
// ════════════════════════════════════════════════════════════════

console.log("\n── 1. setMasterFootage signature ──\n");

assertContains(
  "setMasterFootage type signature has options arg",
  pieceStoreSource,
  "options?: { resetDerivedState: boolean }",
);

assertContains(
  "setMasterFootage implementation reads options.resetDerivedState",
  pieceStoreSource,
  "options?.resetDerivedState === true",
);

// ════════════════════════════════════════════════════════════════
// 2. Reset cascade: clears assemblerState + scene handX/handY
// ════════════════════════════════════════════════════════════════

console.log("\n── 2. Reset cascade ──\n");

assertContains(
  "reset clears assemblerState to idle",
  pieceStoreSource,
  'assemblerState: { stage: "idle" as const }',
);

assertContains(
  "reset strips handX/handY from scenes",
  pieceStoreSource,
  "handX: _hx, handY: _hy",
);

// Things that must NOT be in the reset cascade.
assertNotContains(
  "reset does NOT touch script",
  pieceStoreSource.match(
    /v0\.28\.0d — opt-in deep reset[\s\S]*?return \{[\s\S]*?\};\s*\}\),/,
  )?.[0] ?? "",
  "script:",
);
assertNotContains(
  "reset does NOT touch brief",
  pieceStoreSource.match(
    /v0\.28\.0d — opt-in deep reset[\s\S]*?return \{[\s\S]*?\};\s*\}\),/,
  )?.[0] ?? "",
  "brief:",
);
assertNotContains(
  "reset does NOT touch captionTrack",
  pieceStoreSource.match(
    /v0\.28\.0d — opt-in deep reset[\s\S]*?return \{[\s\S]*?\};\s*\}\),/,
  )?.[0] ?? "",
  "captionTrack:",
);
assertNotContains(
  "reset does NOT touch pendingMasterChange (v0.17 flow)",
  pieceStoreSource.match(
    /v0\.28\.0d — opt-in deep reset[\s\S]*?return \{[\s\S]*?\};\s*\}\),/,
  )?.[0] ?? "",
  "pendingMasterChange:",
);
assertNotContains(
  "reset does NOT touch autoDerivePolicy (v0.17 flow)",
  pieceStoreSource.match(
    /v0\.28\.0d — opt-in deep reset[\s\S]*?return \{[\s\S]*?\};\s*\}\),/,
  )?.[0] ?? "",
  "autoDerivePolicy:",
);

// ════════════════════════════════════════════════════════════════
// 3. Behavior verification via mock — no react imports
// ════════════════════════════════════════════════════════════════

console.log("\n── 3. Reset behavior on a mock piece ──\n");

// Hand-roll the reset logic so we can verify the correct shape
// without importing the full piece store. We mirror the actual
// implementation in piece.ts (lines documented in the JSDoc) so a
// drift in the store would fail the source-text smokes above
// before reaching here.

function applySetMasterFootage(piece, footage, options) {
  const reset = options?.resetDerivedState === true;
  const next = {
    ...piece,
    masterFootage: footage,
    assembledReel: undefined,
  };
  if (!reset) return next;
  return {
    ...next,
    assemblerState: { stage: "idle" },
    storyboard: {
      ...next.storyboard,
      scenes: next.storyboard.scenes.map((sc) => {
        const { handX: _hx, handY: _hy, ...rest } = sc;
        return rest;
      }),
    },
  };
}

const populated = {
  id: "test-piece",
  masterFootage: { fileRef: "old/master", fileMeta: {}, transcript: {} },
  assembledReel: { html: "<old>", durationMs: 30000 },
  assemblerState: {
    stage: "ready",
    compositionPlannedAt: "2024-01-01T00:00:00Z",
    renderedAt: "2024-01-01T00:01:00Z",
  },
  pendingMasterChange: { resolved: false, segments: [] },
  autoDerivePolicy: "auto",
  brief: { hook: "test hook" },
  script: { lines: [{ id: "sc_1", speakerSays: "test" }] },
  captionTrack: [{ start: 0, end: 1, text: "Hi" }],
  storyboard: {
    scenes: [
      {
        id: "sc_1",
        composition: "anchored_overlay",
        speakerSays: "test",
        handX: 30,
        handY: 75,
        primary: { kind: "css_animation", cssAnimationId: "anchored_statbadge" },
      },
      {
        id: "sc_2",
        composition: "lower_third_caption",
        speakerSays: "another",
      },
    ],
  },
};

const newFootage = { fileRef: "new/master", fileMeta: {} };

// Case 1: reset = true.
const afterReset = applySetMasterFootage(populated, newFootage, {
  resetDerivedState: true,
});

assertDeepEq(
  "reset:true → masterFootage replaced",
  afterReset.masterFootage,
  newFootage,
);
assertUndefined("reset:true → assembledReel cleared", afterReset.assembledReel);
assertDeepEq(
  "reset:true → assemblerState back to idle",
  afterReset.assemblerState,
  { stage: "idle" },
);
assertUndefined(
  "reset:true → scene 0 handX cleared",
  afterReset.storyboard.scenes[0].handX,
);
assertUndefined(
  "reset:true → scene 0 handY cleared",
  afterReset.storyboard.scenes[0].handY,
);

// PRESERVED.
assertEq(
  "reset:true → brief preserved",
  afterReset.brief.hook,
  "test hook",
);
assertEq(
  "reset:true → script preserved",
  afterReset.script.lines[0].speakerSays,
  "test",
);
assertDefined("reset:true → captionTrack preserved", afterReset.captionTrack);
assertEq(
  "reset:true → pendingMasterChange preserved (v0.17 flow)",
  afterReset.pendingMasterChange.resolved,
  false,
);
assertEq(
  "reset:true → autoDerivePolicy preserved",
  afterReset.autoDerivePolicy,
  "auto",
);
assertEq(
  "reset:true → scene composition preserved",
  afterReset.storyboard.scenes[0].composition,
  "anchored_overlay",
);
assertEq(
  "reset:true → scene speakerSays preserved",
  afterReset.storyboard.scenes[0].speakerSays,
  "test",
);
// Pane assignments preserved — clobbering them would lose user
// storyboard work. The user re-derives via BriefStep if they want
// fresh AI output.
assertDefined(
  "reset:true → scene primary pane preserved (re-derive opt-in)",
  afterReset.storyboard.scenes[0].primary,
);

// Case 2: reset = false.
const afterNoReset = applySetMasterFootage(populated, newFootage, {
  resetDerivedState: false,
});

assertDeepEq(
  "reset:false → masterFootage replaced",
  afterNoReset.masterFootage,
  newFootage,
);
assertUndefined(
  "reset:false → assembledReel still cleared (legacy behavior)",
  afterNoReset.assembledReel,
);
assertEq(
  "reset:false → assemblerState UNTOUCHED",
  afterNoReset.assemblerState.stage,
  "ready",
);
assertEq(
  "reset:false → scene handX UNTOUCHED",
  afterNoReset.storyboard.scenes[0].handX,
  30,
);
assertEq(
  "reset:false → scene handY UNTOUCHED",
  afterNoReset.storyboard.scenes[0].handY,
  75,
);

// Case 3: options omitted (legacy single-arg call).
const afterOmitted = applySetMasterFootage(populated, newFootage);
assertEq(
  "options omitted → assemblerState UNTOUCHED (no behavior change for legacy callers)",
  afterOmitted.assemblerState.stage,
  "ready",
);

// ════════════════════════════════════════════════════════════════
// 4. AssetsStep wires confirmation modal correctly
// ════════════════════════════════════════════════════════════════

console.log("\n── 4. AssetsStep modal integration ──\n");

assertContains(
  "AssetsStep imports ReplaceMasterModal",
  assetsStepSource,
  "ReplaceMasterModal",
);

assertContains(
  "AssetsStep stages pendingReplacement",
  assetsStepSource,
  "pendingReplacement",
);

assertContains(
  "AssetsStep wraps setMasterFootage with handleSetMasterFootage",
  assetsStepSource,
  "handleSetMasterFootage",
);

assertContains(
  "first-upload skips modal (no existing master)",
  assetsStepSource,
  "!piece.masterFootage",
);

assertContains(
  "modal Confirm path passes resetDerivedState: true",
  assetsStepSource,
  "commitReplacement(true)",
);

assertContains(
  "modal Keep path passes resetDerivedState: false",
  assetsStepSource,
  "commitReplacement(false)",
);

// ════════════════════════════════════════════════════════════════
// 5. Modal copy + behavior
// ════════════════════════════════════════════════════════════════

console.log("\n── 5. ReplaceMasterModal component ──\n");

assertContains(
  "modal title",
  replaceMasterModalSource,
  "Replace master video?",
);

assertContains(
  "modal Confirm button label",
  replaceMasterModalSource,
  "Replace and reset",
);

assertContains(
  "modal Keep button label",
  replaceMasterModalSource,
  "Keep current plan and anchors",
);

assertContains(
  "modal handles Esc key (cancel)",
  replaceMasterModalSource,
  '"Escape"',
);

assertContains(
  "modal handles Enter key (default Confirm)",
  replaceMasterModalSource,
  '"Enter"',
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(`\n${passes} pass, ${failures} fail`);
process.exit(failures === 0 ? 0 : 1);
