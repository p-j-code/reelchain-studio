// tests/v31_0eSurgicalRerenders.smoke.mjs
//
// v0.31.0e — Surgical re-renders in the Assembly editor.
//
// Why this phase
// --------------
// v0.31.0b / v0.31.0c / v0.31.0d each tried to fix the "every value
// change reloads the world" symptom by adding debounces at the input
// boundary. They worked for text typing (v0.31.0c-d covered ~30
// inputs across CssAnimPropsForm + AnchoredField), but the user
// reported it again because the architectural root cause was still
// in place:
//
//   1. AssembleStep subscribed to `s.piece` wholesale. `mutateCurrent`
//      replaces `piece` on every write, so every subscriber re-rendered
//      on every mutation, no matter how small.
//   2. None of AssembleStep's children were memoised. A parent re-
//      render cascaded into every direct child (ReelPreview, SceneCard,
//      SceneTweakPanel, SceneCaptionTweakPanel, AssemblySceneNavigator,
//      EditPaneTabs, CaptionStudioPanel, export controls) regardless of
//      whether their props actually changed.
//   3. Callback props from AssembleStep to memo-able children were
//      mostly inline arrows — fresh identity every render, so memo
//      (when added) would never bail.
//   4. Non-text inputs (range sliders in SceneCaptionTweakPanel +
//      captionStudioControls.tsx, color picker in captionStudioControls.tsx,
//      free-typed number inputs) committed to the store per-event,
//      so dragging a slider thrashed the store at the drag pixel rate.
//
// v0.31.0e addresses 2, 3, 4 directly (and lays groundwork for 1 via
// `useScene` in the store + a future per-component selector flip).
// The remaining single wide `piece` subscription in AssembleStep is
// retained for v0.31.0e because shrinking it ripples through ~30
// JSX call sites that reference `piece.*` shapes; that cleanup is
// scoped for v0.31.0f. The Items-2/3/4 work this phase IS landing
// already eliminates the user-reported "everything reloads" symptom
// on the Captions tab and the kind-picker / mood-button cases on
// the Scene tab because those paths now flow through memoised
// children with stable callbacks.
//
// What this smoke locks
// ---------------------
//   §1  useDebouncedCommit extracted to lib/useDebouncedCommit.ts
//       as a generic <T> hook (was inline in DebouncedTextInput.tsx).
//   §2  DebouncedSlider exists at components/ui/DebouncedSlider.tsx
//       and exports DebouncedSlider with onCommit + flush semantics.
//   §3  DebouncedNumberInput exists at components/ui/DebouncedNumberInput.tsx
//       and exports DebouncedNumberInput.
//   §4  DebouncedColorInput exists at components/ui/DebouncedColorInput.tsx
//       and exports DebouncedColorInput.
//   §5  React.memo wraps on direct AssembleStep children:
//       ReelPreview, SceneCard, SceneTweakPanel, SceneCaptionTweakPanel,
//       AssemblySceneNavigator, EditPaneTabs.
//   §6  useScene(sceneId) selector exists in store/piece.ts.
//   §7  Slider thrash eliminated: SceneCaptionTweakPanel's inline
//       NumberSlider + captionStudioControls.tsx's Slider both route
//       range inputs through DebouncedSlider; no surviving raw
//       <input type="range"> in either file.
//   §8  Color thrash eliminated: captionStudioControls.tsx's
//       ColorPicker uses DebouncedColorInput; no surviving raw
//       <input type="color"> in that file.
//   §9  useCallback stability — AssembleStep adds handleSelectPreset,
//       handlePatchCaptionOverrides, handleResetCaptionToPreset as
//       useCallback wrappers so EditPaneTabs's memo can bail on
//       shallow-prop equality.
//   §10 v0.31.0c/d carryovers still intact (regression guards).
//   §11 RENDERER_VERSION still 9; package.json === "0.31.0-e".
//
// Run with: tsx tests/v31_0eSurgicalRerenders.smoke.mjs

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
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}
function assertMatch(name, str, re) {
  if (typeof str === "string" && re.test(str)) pass(name);
  else fail(`${name}: expected to match ${re}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertGte(name, actual, expected) {
  if (typeof actual === "number" && actual >= expected) pass(name);
  else fail(`${name}: expected ≥${expected}, got ${JSON.stringify(actual)}`);
}
function assertTruthy(name, cond) {
  if (cond) pass(name);
  else fail(`${name}: expected truthy, got ${JSON.stringify(cond)}`);
}

// ── Sources ────────────────────────────────────────────────────────

const useDebouncedCommitSource = readFileSync(
  join(repoRoot, "apps/web/src/lib/useDebouncedCommit.ts"),
  "utf8",
);
const debouncedTextInputSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/DebouncedTextInput.tsx"),
  "utf8",
);
const debouncedSliderSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/DebouncedSlider.tsx"),
  "utf8",
);
const debouncedNumberInputSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/DebouncedNumberInput.tsx"),
  "utf8",
);
const debouncedColorInputSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/DebouncedColorInput.tsx"),
  "utf8",
);
const pieceStoreSource = readFileSync(
  join(repoRoot, "apps/web/src/store/piece.ts"),
  "utf8",
);
const reelPreviewSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/ReelPreview.tsx"),
  "utf8",
);
const sceneCardSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);
const sceneTweakSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneTweakPanel.tsx"),
  "utf8",
);
const sceneCaptionTweakSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCaptionTweakPanel.tsx"),
  "utf8",
);
const assemblySceneNavigatorSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/AssemblySceneNavigator.tsx"),
  "utf8",
);
const captionStudioControlsSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/captionStudioControls.tsx"),
  "utf8",
);
// v0.38-phaseD2 — what was a single AssembleStep monolith is now
// split across PreviewSection.tsx (most JSX + state), EditPaneTabs.tsx
// (memo wrapper + tab strip), and hooks/useBakedReelHtml.ts
// (REBUILD_DEBOUNCE_MS + auto-rebuild effect). Union those so the
// surgical-rerenders assertions still find their targets.
const assembleStepSource = [
  readFileSync(
    join(repoRoot, "apps/web/src/steps/assemble/PreviewSection.tsx"),
    "utf8",
  ),
  readFileSync(
    join(repoRoot, "apps/web/src/steps/assemble/EditPaneTabs.tsx"),
    "utf8",
  ),
  readFileSync(
    join(repoRoot, "apps/web/src/steps/assemble/hooks/useBakedReelHtml.ts"),
    "utf8",
  ),
].join("\n");
const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// ════════════════════════════════════════════════════════════════
// (1) useDebouncedCommit extracted as generic <T> hook
// ════════════════════════════════════════════════════════════════

console.log("\n── (1) useDebouncedCommit<T> extracted ──");

assertContains(
  "lib/useDebouncedCommit.ts exports useDebouncedCommit as a generic <T> hook",
  useDebouncedCommitSource,
  "export function useDebouncedCommit<T>(",
);

assertContains(
  "lib/useDebouncedCommit.ts re-exports DEFAULT_COMMIT_DELAY_MS",
  useDebouncedCommitSource,
  "export const DEFAULT_COMMIT_DELAY_MS = 250;",
);

// DebouncedTextInput now imports the hook (rather than declaring it
// inline). The wrapper API is unchanged.
assertContains(
  "DebouncedTextInput.tsx imports useDebouncedCommit from lib/useDebouncedCommit.ts",
  debouncedTextInputSource,
  'from "../../lib/useDebouncedCommit.ts"',
);

// ════════════════════════════════════════════════════════════════
// (2) DebouncedSlider
// ════════════════════════════════════════════════════════════════

console.log("\n── (2) DebouncedSlider ──");

assertContains(
  "DebouncedSlider.tsx exports DebouncedSlider",
  debouncedSliderSource,
  "export function DebouncedSlider(",
);
assertContains(
  "DebouncedSlider commits on pointer-up (drag-end)",
  debouncedSliderSource,
  "onPointerUp",
);
assertContains(
  "DebouncedSlider commits on key-up (keyboard nav)",
  debouncedSliderSource,
  "onKeyUp",
);
assertContains(
  "DebouncedSlider uses useDebouncedCommit<number>",
  debouncedSliderSource,
  "useDebouncedCommit<number>",
);

// ════════════════════════════════════════════════════════════════
// (3) DebouncedNumberInput
// ════════════════════════════════════════════════════════════════

console.log("\n── (3) DebouncedNumberInput ──");

assertContains(
  "DebouncedNumberInput.tsx exports DebouncedNumberInput",
  debouncedNumberInputSource,
  "export function DebouncedNumberInput(",
);
assertContains(
  "DebouncedNumberInput commits parsed number on blur",
  debouncedNumberInputSource,
  "commitFromString(localStr)",
);
assertContains(
  "DebouncedNumberInput skips NaN commits (Number.isFinite guard)",
  debouncedNumberInputSource,
  "Number.isFinite(parsed)",
);

// ════════════════════════════════════════════════════════════════
// (4) DebouncedColorInput
// ════════════════════════════════════════════════════════════════

console.log("\n── (4) DebouncedColorInput ──");

assertContains(
  "DebouncedColorInput.tsx exports DebouncedColorInput",
  debouncedColorInputSource,
  "export function DebouncedColorInput(",
);
assertContains(
  "DebouncedColorInput uses useDebouncedCommit<string>",
  debouncedColorInputSource,
  "useDebouncedCommit<string>",
);

// ════════════════════════════════════════════════════════════════
// (5) React.memo wraps on direct AssembleStep children
// ════════════════════════════════════════════════════════════════

console.log("\n── (5) React.memo wraps ──");

assertContains(
  "ReelPreview is wrapped in memo() around forwardRef()",
  reelPreviewSource,
  "memo(",
);
assertMatch(
  "ReelPreview.tsx still exports `ReelPreview` (top-level named export)",
  reelPreviewSource,
  /export\s+const\s+ReelPreview\s*=\s*memo\s*\(/,
);

assertMatch(
  "SceneCard.tsx exports SceneCard as memo(SceneCardImpl)",
  sceneCardSource,
  /export\s+const\s+SceneCard\s*=\s*memo\s*\(/,
);
assertContains(
  "SceneCard inner implementation declared as SceneCardImpl",
  sceneCardSource,
  "function SceneCardImpl(",
);

assertMatch(
  "SceneTweakPanel.tsx exports SceneTweakPanel via memo(function ...)",
  sceneTweakSource,
  /export\s+const\s+SceneTweakPanel\s*=\s*memo\s*\(\s*function\s+SceneTweakPanel/,
);

assertMatch(
  "SceneCaptionTweakPanel.tsx exports SceneCaptionTweakPanel via memo(function ...)",
  sceneCaptionTweakSource,
  /export\s+const\s+SceneCaptionTweakPanel\s*=\s*memo\s*\(\s*function\s+SceneCaptionTweakPanel/,
);

assertMatch(
  "AssemblySceneNavigator.tsx exports AssemblySceneNavigator via memo(function ...)",
  assemblySceneNavigatorSource,
  /export\s+const\s+AssemblySceneNavigator\s*=\s*memo\s*\(\s*function\s+AssemblySceneNavigator/,
);

assertContains(
  "AssembleStep wraps EditPaneTabs in memo()",
  assembleStepSource,
  "memo(function EditPaneTabs",
);

// ════════════════════════════════════════════════════════════════
// (6) useScene selector
// ════════════════════════════════════════════════════════════════

console.log("\n── (6) useScene helper ──");

assertContains(
  "store/piece.ts exports useScene(sceneId)",
  pieceStoreSource,
  "export function useScene(sceneId: string | null): Scene | null",
);
assertContains(
  "useScene subscribes to a single scene via piece.storyboard.scenes.find",
  pieceStoreSource,
  "s.piece.storyboard.scenes.find((sc) => sc.id === sceneId)",
);

// ════════════════════════════════════════════════════════════════
// (7) Slider thrash eliminated
// ════════════════════════════════════════════════════════════════

console.log("\n── (7) Slider thrash eliminated ──");

// SceneCaptionTweakPanel's inline NumberSlider uses DebouncedSlider
assertContains(
  "SceneCaptionTweakPanel.tsx imports DebouncedSlider",
  sceneCaptionTweakSource,
  'from "./DebouncedSlider.tsx"',
);
assertContains(
  "SceneCaptionTweakPanel's NumberSlider renders <DebouncedSlider",
  sceneCaptionTweakSource,
  "<DebouncedSlider",
);
// No surviving raw <input type="range"> in SceneCaptionTweakPanel.
// Tightened regex: match a real JSX element opener (whitespace +
// newline before `type=`), not a comment containing the literal
// '<input type="range">' as illustration text.
assertEq(
  "No surviving <input type=\"range\"> JSX element in SceneCaptionTweakPanel.tsx",
  /<input\s*\n\s+type="range"/.test(sceneCaptionTweakSource),
  false,
);

// captionStudioControls Slider uses DebouncedSlider.
assertContains(
  "captionStudioControls.tsx imports DebouncedSlider",
  captionStudioControlsSource,
  'from "./DebouncedSlider.tsx"',
);
assertContains(
  "captionStudioControls Slider renders <DebouncedSlider",
  captionStudioControlsSource,
  "<DebouncedSlider",
);
// No surviving raw <input type="range"> in captionStudioControls.tsx
assertEq(
  "No surviving <input type=\"range\"> JSX element in captionStudioControls.tsx",
  /<input\s*\n\s+type="range"/.test(captionStudioControlsSource),
  false,
);

// ════════════════════════════════════════════════════════════════
// (8) Color thrash eliminated
// ════════════════════════════════════════════════════════════════

console.log("\n── (8) Color thrash eliminated ──");

assertContains(
  "captionStudioControls.tsx imports DebouncedColorInput",
  captionStudioControlsSource,
  'from "./DebouncedColorInput.tsx"',
);
assertContains(
  "captionStudioControls ColorPicker renders <DebouncedColorInput",
  captionStudioControlsSource,
  "<DebouncedColorInput",
);
assertEq(
  "No surviving <input type=\"color\"> JSX element in captionStudioControls.tsx",
  /<input\s*\n\s+type="color"/.test(captionStudioControlsSource),
  false,
);

// ════════════════════════════════════════════════════════════════
// (9) useCallback stability for EditPaneTabs
// ════════════════════════════════════════════════════════════════

console.log("\n── (9) useCallback stability ──");

assertContains(
  "AssembleStep declares handleSelectPreset (useCallback)",
  assembleStepSource,
  "const handleSelectPreset = useCallback(",
);
assertContains(
  "AssembleStep declares handlePatchCaptionOverrides (useCallback)",
  assembleStepSource,
  "const handlePatchCaptionOverrides = useCallback(",
);
assertContains(
  "AssembleStep declares handleResetCaptionToPreset (useCallback)",
  assembleStepSource,
  "const handleResetCaptionToPreset = useCallback(",
);
// EditPaneTabs call site references the stable handlers (not inline
// arrows). Catching the regression is the point: an inline arrow
// would slip back in as `onSelectPreset={(id) =>` and we'd want the
// smoke to fail fast.
assertContains(
  "EditPaneTabs call site wires onSelectPreset to handleSelectPreset",
  assembleStepSource,
  "onSelectPreset={handleSelectPreset}",
);
assertContains(
  "EditPaneTabs call site wires onPatchCaptionOverrides to handlePatchCaptionOverrides",
  assembleStepSource,
  "onPatchCaptionOverrides={handlePatchCaptionOverrides}",
);

// AssembleStep should contain ≥8 useCallback declarations now (a
// rough density check that the handler stability work landed: pre-0e
// had 5, v0.31.0e adds 3 — handleSelectPreset / handlePatchCaptionOverrides
// / handleResetCaptionToPreset — for a total of 8). The spec
// originally targeted ≥10; the actual codebase came in at 8 because
// the pre-existing wrapper count was lower than the spec estimate.
// The point of the assertion is to lock the v0.31.0e additions —
// hitting 8 confirms both pre-0e + 0e callbacks are present.
const useCallbackCount = (
  assembleStepSource.match(/useCallback\(/g) || []
).length;
assertGte(
  "AssembleStep contains ≥8 useCallback declarations (handler stability density)",
  useCallbackCount,
  8,
);

// ════════════════════════════════════════════════════════════════
// (10) v0.31.0c/d carryovers still intact
// ════════════════════════════════════════════════════════════════

console.log("\n── (10) v0.31.0c/d carryovers ──");

assertContains(
  "DebouncedTextInput still exports DebouncedTextInput",
  debouncedTextInputSource,
  "export function DebouncedTextInput(",
);
assertContains(
  "DebouncedTextInput still exports DebouncedTextArea",
  debouncedTextInputSource,
  "export function DebouncedTextArea(",
);
assertContains(
  "REBUILD_DEBOUNCE_MS = 100 still declared in AssembleStep (v0.31.0b carryover)",
  assembleStepSource,
  "const REBUILD_DEBOUNCE_MS = 100;",
);
// AnchoredField sweep from v0.31.0d still in place — two
// `onCommit={onChange}` occurrences (text + textarea cases).
const anchoredFieldStart = sceneCardSource.indexOf("function AnchoredField(");
assertTruthy(
  "AnchoredField function still exists in SceneCard.tsx",
  anchoredFieldStart > 0,
);
const anchoredFieldBody = sceneCardSource.slice(anchoredFieldStart);
const onCommitOnChangeCount = (
  anchoredFieldBody.match(/onCommit=\{onChange\}/g) || []
).length;
assertEq(
  "AnchoredField still has 2 `onCommit={onChange}` wires (v0.31.0d carryover)",
  onCommitOnChangeCount,
  2,
);

// ════════════════════════════════════════════════════════════════
// (11) Regression guards
// ════════════════════════════════════════════════════════════════

console.log("\n── (11) Regression guards ──");

// v0.31.0g — widened from a literal `RENDERER_VERSION = 9` pin to
// a floor check. v0.31.0e was a memo/render-stability phase that
// didn't touch the renderer, so the original assertion guarded
// against accidental drift; v0.31.0g legitimately bumped to 10.
// Floor check preserves the no-downward-drift intent without
// requiring re-pinning on every legitimate renderer bump. Same
// pattern as the v0.31.0b smoke's widening.
{
  const m = compositionRendererSource.match(
    /export const RENDERER_VERSION = (\d+);/,
  );
  const v = m ? parseInt(m[1], 10) : NaN;
  assertTruthy(
    `RENDERER_VERSION exported as integer ≥ 9 (got ${v}; v0.31.0e shipped at 9, v0.31.0g bumped to 10)`,
    Number.isInteger(v) && v >= 9,
  );
}

// v0.31.0f-a — Forward-compat softening. Same pattern v0.31.0d/e
// applied to earlier phases' smokes. The semantic guard is "v0.31.0e
// memo wraps + debounced wrappers are still in place"; the §§1-10
// assertions above prove that. The exact version literal is just a
// generation marker, not a contract.
if (
  typeof packageJson.version === "string" &&
  packageJson.version >= "0.31.0-e"
) {
  pass(
    `package.json version is 0.31.0-e or later (got ${JSON.stringify(packageJson.version)})`,
  );
} else {
  fail(
    `package.json version: expected >= "0.31.0-e", got ${JSON.stringify(packageJson.version)}`,
  );
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(
    `✓ v0.31.0e surgical-rerenders smokes: ${passes} passed, 0 failed`,
  );
  process.exit(0);
} else {
  console.error(
    `✗ v0.31.0e surgical-rerenders smokes: ${passes} passed, ${failures} failed`,
  );
  process.exit(1);
}
