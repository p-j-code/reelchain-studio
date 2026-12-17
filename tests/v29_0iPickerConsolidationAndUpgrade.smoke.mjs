// tests/v29_0iPickerConsolidationAndUpgrade.smoke.mjs
//
// v0.29.0i — picker consolidation + v28→v29 per-piece upgrade.
//
// Sections:
//   1. findCssAnimationId + both pickers moved to SceneTweakPanel  (4)
//   2. SceneCard no longer mounts the pickers                       (2)
//   3. SceneTweakPanel mounts both pickers inside <details>         (2)
//   4. countSceneOverrides counts statusMood + sizeBucket           (4)
//   5. upgradePieceToV29 action exported from store                 (2)
//   6. Action body: no-op on non-v28; flips field on v28            (2)
//   7. Action body: does NOT touch storyboard.scenes                (1)
//   8. BriefStep upgrade button: JSX + gate + click handler         (4)
//   9. RENDERER_VERSION === 8 (same pin as 0i density smoke)        (1)
//
// Run: tsx tests/v29_0iPickerConsolidationAndUpgrade.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = join(__dirname, "..");

let passes = 0;
let failures = 0;
function pass(name) {
  passes++;
  console.log(`  ✓ ${name}`);
}
function fail(msg) {
  failures++;
  console.log(`  ✗ ${msg}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertContains(name, haystack, needle) {
  if (typeof haystack === "string" && haystack.includes(needle)) pass(name);
  else fail(`${name}: missing ${JSON.stringify(needle)}`);
}
function assertNotContains(name, haystack, needle) {
  if (typeof haystack !== "string" || !haystack.includes(needle)) pass(name);
  else fail(`${name}: should not contain ${JSON.stringify(needle)}`);
}
function assertRegex(name, str, regex) {
  if (typeof str === "string" && regex.test(str)) pass(name);
  else fail(`${name}: regex ${regex} did not match`);
}

// Slice helper from v0.29.0h smoke — extract a function body region.
function sliceFromFn(source, fnDeclPrefix) {
  const start = source.indexOf(fnDeclPrefix);
  if (start < 0) return "";
  const afterStart = source.indexOf(
    "\nfunction ",
    start + fnDeclPrefix.length,
  );
  const end = afterStart < 0 ? source.length : afterStart;
  return source.slice(start, end);
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

const sceneCardSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);
const sceneTweakPanelSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneTweakPanel.tsx"),
  "utf8",
);
const pieceStoreSource = readFileSync(
  join(repoRoot, "apps/web/src/store/piece.ts"),
  "utf8",
);
const briefStepSource = readFileSync(
  join(repoRoot, "apps/web/src/steps/BriefStep.tsx"),
  "utf8",
);
const sceneOverridesSource = readFileSync(
  join(repoRoot, "packages/shared/src/data/sceneOverrides.js"),
  "utf8",
);
const rootPackageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// ════════════════════════════════════════════════════════════════
// Section 1 — findCssAnimationId + both pickers in SceneTweakPanel
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 1: helpers + pickers live in SceneTweakPanel ─────");

assertContains(
  "SceneTweakPanel: declares 'export function findCssAnimationId'",
  sceneTweakPanelSource,
  "export function findCssAnimationId(scene: Scene)",
);
assertContains(
  "SceneTweakPanel: defines StatusMoodPicker function",
  sceneTweakPanelSource,
  "function StatusMoodPicker",
);
assertContains(
  "SceneTweakPanel: defines SizePicker function",
  sceneTweakPanelSource,
  "function SizePicker",
);
assertContains(
  "SceneTweakPanel: defines SIZE_AWARE_CARDS allow-list",
  sceneTweakPanelSource,
  "SIZE_AWARE_CARDS",
);

// ════════════════════════════════════════════════════════════════
// Section 2 — SceneCard no longer mounts the pickers
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 2: SceneCard drops picker definitions + JSX ──────");

assertNotContains(
  "SceneCard: function StatusMoodPicker definition removed",
  sceneCardSource,
  "function StatusMoodPicker",
);
assertNotContains(
  "SceneCard: function SizePicker definition removed",
  sceneCardSource,
  "function SizePicker",
);

// ════════════════════════════════════════════════════════════════
// Section 3 — SceneTweakPanel mounts both pickers inside <details>
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 3: pickers mounted inside <details> body ─────────");

// Both <StatusMoodPicker /> and <SizePicker /> JSX call sites exist
// inside SceneTweakPanel.tsx. The 0h smoke's "primary={primary}
// dropped" assertion is preserved by the picker move (the new JSX
// doesn't pass primary at all).
assertContains(
  "SceneTweakPanel: mounts <StatusMoodPicker scene={scene}",
  sceneTweakPanelSource,
  "<StatusMoodPicker scene={scene}",
);
assertContains(
  "SceneTweakPanel: mounts <SizePicker scene={scene}",
  sceneTweakPanelSource,
  "<SizePicker scene={scene}",
);

// ════════════════════════════════════════════════════════════════
// Section 4 — countSceneOverrides counts statusMood + sizeBucket
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 4: countSceneOverrides extended for v0.29.0i ─────");

const sharedModule = await import("../packages/shared/src/index.ts");
const { countSceneOverrides } = sharedModule;

// Baseline: scene with no overrides → 0.
assertEq(
  "countSceneOverrides({}) === 0",
  countSceneOverrides({}),
  0,
);
// statusMood "alert" counts as one override.
assertEq(
  'countSceneOverrides({statusMood:"alert"}) === 1',
  countSceneOverrides({ statusMood: "alert" }),
  1,
);
// sizeBucket "small" counts as one override (default Big = undefined).
assertEq(
  'countSceneOverrides({sizeBucket:"small"}) === 1',
  countSceneOverrides({ sizeBucket: "small" }),
  1,
);
// Combined Position + StatusMood + Size = 3 overrides.
assertEq(
  "countSceneOverrides({captionPosition, statusMood, sizeBucket}) === 3",
  countSceneOverrides({
    captionPosition: "top",
    statusMood: "success",
    sizeBucket: "medium",
  }),
  3,
);

// Doc-comment present in source about the undefined-as-default
// convention.
assertContains(
  "sceneOverrides.js: doc-comment mentions v0.29.0i extension",
  sceneOverridesSource,
  "v0.29.0i",
);

// ════════════════════════════════════════════════════════════════
// Section 5 — upgradePieceToV29 action exported from store
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 5: upgradePieceToV29 action exported ─────────────");

// PieceStore type declaration carries the new action.
assertRegex(
  "piece.ts: PieceStore declares upgradePieceToV29: () => void",
  pieceStoreSource,
  /upgradePieceToV29:\s*\(\)\s*=>\s*void/,
);
// Implementation present in the create() body.
assertContains(
  "piece.ts: upgradePieceToV29 implementation present",
  pieceStoreSource,
  "upgradePieceToV29: () =>",
);

// ════════════════════════════════════════════════════════════════
// Section 6 — Action body: no-op on non-v28; flips field on v28
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 6: action body semantics (source-text) ───────────");

// Slice the action body — bounded by the action's opening line and
// the next `,\n` that closes the property in the create() block.
// The first occurrence of "upgradePieceToV29: () =>" is the type
// declaration ("upgradePieceToV29: () => void;"), which doesn't
// have the action body. Anchor on the implementation's specific
// shape ("set(" follows directly inside the create() block).
const upgradeImplAnchor = "upgradePieceToV29: () =>\n          set(";
const upgradeIdx = pieceStoreSource.indexOf(upgradeImplAnchor);
const upgradeSlice =
  upgradeIdx >= 0 ? pieceStoreSource.slice(upgradeIdx, upgradeIdx + 1500) : "";

// No-op gate: returns the piece unchanged when rendererFormatVersion !== "v28".
assertContains(
  'upgradePieceToV29: gates on rendererFormatVersion !== "v28"',
  upgradeSlice,
  'p.rendererFormatVersion !== "v28"',
);
// Flips field to "v29" when the gate passes.
assertContains(
  'upgradePieceToV29: flips rendererFormatVersion to "v29"',
  upgradeSlice,
  'rendererFormatVersion: "v29"',
);

// ════════════════════════════════════════════════════════════════
// Section 7 — Action body: does NOT touch storyboard.scenes
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 7: storyboard preservation pin ───────────────────");

assertNotContains(
  "upgradePieceToV29: does NOT mutate storyboard.scenes",
  upgradeSlice,
  "storyboard.scenes",
);

// ════════════════════════════════════════════════════════════════
// Section 8 — BriefStep upgrade button
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 8: BriefStep upgrade button wiring ───────────────");

// JSX for the upgrade button is gated on rendererFormatVersion === "v28".
assertRegex(
  'BriefStep: gates upgrade banner on rendererFormatVersion === "v28"',
  briefStepSource,
  /piece\.rendererFormatVersion\s*===\s*"v28"/,
);
// Click handler defined.
assertContains(
  "BriefStep: click handler onUpgradeToV29 defined",
  briefStepSource,
  "onUpgradeToV29",
);
// Click handler invokes window.confirm (per spec).
assertContains(
  "BriefStep: handler calls window.confirm before flipping",
  briefStepSource,
  "window.confirm",
);
// Handler invokes upgradePieceToV29 from the store.
assertContains(
  "BriefStep: handler calls upgradePieceToV29",
  briefStepSource,
  "upgradePieceToV29()",
);

// ════════════════════════════════════════════════════════════════
// Section 9 — RENDERER_VERSION >= 8
// ════════════════════════════════════════════════════════════════
//
// v0.29.0i intent was to pin the renderer at version 8 (the version
// current as of 0i — density rules complete). v0.30 Phase 4b bumped
// the marker to 9 (sizeBucket export parity + Large bucket); the
// "v0.29.0i feature surface still works at version 9+" intent
// survives loosening the pin to `>= 8`. Mirrors the same loosening
// v0.29.0i applied to the v0.29.0g smoke (which had pinned === 7
// before v0.29.0i bumped to 8).

console.log("\n── Section 9: RENDERER_VERSION >= 8 ────────────────────────");

const rendererModule = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);
{
  const got = rendererModule.RENDERER_VERSION;
  if (typeof got === "number" && got >= 8) {
    pass(`RENDERER_VERSION >= 8 (got ${got})`);
  } else {
    fail(`RENDERER_VERSION expected >= 8, got ${got}`);
  }
}

// ════════════════════════════════════════════════════════════════
// Bonus — package.json carries 0.29.0-i (or later phase letter)
// ════════════════════════════════════════════════════════════════

console.log("\n── Bonus: package.json version ──────────────────────────────");

// v0.29.0j widened: the original 0i pin was strict equality on
// "0.29.0-i". Each subsequent v0.29.0-* phase needs the previous
// phase's version pin loosened (mirrors the v0.29.0h →
// v0.29.0i RENDERER_VERSION `=== 7` → `>= 7` widening). The
// meaningful invariant for this smoke is "we're somewhere in the
// 0.29.0-* line"; the exact phase letter belongs to that phase's
// own smoke.
// v0.31.0a — widened from `startsWith("0.29.0-")` to accept later
// 0.X.Y phases (0.30.x, 0.31.x, …). The picker-consolidation
// invariant is "the picker-consolidation code has landed", which is
// true for any version >= 0.29.0-i. The exact phase letter belongs
// to that phase's own smoke.
{
  const v = rootPackageJson.version;
  const VER_OK = /^0\.(29\.0-[i-z]|29\.\d+|[3-9]\d?\.\d+(?:-[a-z]+)?)$/;
  if (typeof v === "string" && VER_OK.test(v)) {
    pass(`package.json: version is >= 0.29.0-i (got '${v}')`);
  } else {
    fail(`package.json: version expected >= 0.29.0-i, got ${JSON.stringify(v)}`);
  }
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n──────────────────────────────────────────────────────────────\n${passes} passed, ${failures} failed\n`,
);
if (failures > 0) process.exit(1);
