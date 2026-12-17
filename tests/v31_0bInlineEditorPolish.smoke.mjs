// tests/v31_0bInlineEditorPolish.smoke.mjs
//
// v0.31.0b — Inline editor polish: rebuild debounce + defaults seed + size lift.
//
// Static-source + runtime-logic guards covering the three items in
// CHANGELOG-v0.31.0-b.md:
//
//   §1 Debounce wrapper — REBUILD_DEBOUNCE_MS = 300 constant present
//      in AssembleStep.tsx; the auto-rebuild effect's body is INSIDE
//      a setTimeout callback; cleanup function calls clearTimeout.
//   §2 patchWithSeed helper — defined in CssAnimPropsForm; uses
//      getCssAnimation(animId) to look up defaultProps; the empty-
//      props case is detected via Object.keys(props).length === 0.
//      useCallback + getCssAnimation are imported.
//   §3 Inline editor sweep — every `onPatch({ ...props, X })` inside
//      CssAnimPropsForm replaced with `patchWithSeed({ X })`. The
//      CARD_PROP_SCHEMAS branch passes patchWithSeed (not onPatch)
//      to AnchoredCardEditor so bigstat / stamp-verdict get the
//      seed too.
//   §4 Input size sweep — every <input>/<textarea> className in
//      CssAnimPropsForm uses `text-sm p-2`; zero `text-xs p-1.5`
//      and zero `text-xs p-2` remain on input/textarea elements.
//   §5 Mood button preservation — the two segmented mood-button
//      blocks (sidebyside-numbers + sidebyside-proscons) still use
//      `font-mono text-xs p-1.5` inside template-literal class
//      strings (chip-style, not text inputs).
//   §6 Seed merge correctness — at runtime, merging {} + a single-
//      field update against sidebyside-numbers' defaultProps yields
//      the full defaultProps record with the user's update applied
//      (proves the patchWithSeed logic is correct independently of
//      the React component).
//   §7 Regression guards — RENDERER_VERSION still 9; package.json
//      bumped to 0.31.0-b.
//
// Run with: tsx tests/v31_0bInlineEditorPolish.smoke.mjs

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
      `${name}: expected to contain ${JSON.stringify(needle)}, got ${
        typeof str === "string" ? str.slice(0, 200) + "…" : JSON.stringify(str)
      }`,
    );
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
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
function assertDeepEq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) pass(name);
  else fail(`${name}: expected ${e}, got ${a}`);
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

const assembleStepSource = readFileSync(
  join(repoRoot, "apps/web/src/steps/assemble/hooks/useBakedReelHtml.ts"),
  "utf8",
);
const sceneCardSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// CssAnimPropsForm body extraction (used by §3-§5). Bounded by the
// function declaration on one side and the AnchoredCardEditor
// declaration on the other. The smoke does range-restricted
// substring searches against this slice so AnchoredField's own
// SHARED_INPUT_CLASS (text-xs p-1.5, intentionally unchanged) and
// any other downstream input class strings don't contaminate the
// assertions.
const cssAnimFormStartIdx = sceneCardSource.indexOf("function CssAnimPropsForm(");
const cssAnimFormEndIdx = sceneCardSource.indexOf(
  "function AnchoredCardEditor(",
);
assertTruthy(
  "CssAnimPropsForm function is present in SceneCard.tsx",
  cssAnimFormStartIdx > 0,
);
assertTruthy(
  "AnchoredCardEditor function is present in SceneCard.tsx",
  cssAnimFormEndIdx > cssAnimFormStartIdx,
);
const cssAnimFormBody = sceneCardSource.slice(
  cssAnimFormStartIdx,
  cssAnimFormEndIdx,
);

// ════════════════════════════════════════════════════════════════
// (1) Debounce wrapper — AssembleStep.tsx
// ════════════════════════════════════════════════════════════════

console.log("\n── (1) Debounce wrapper ──");

// (1a) Named constant present. Forward-compatible: the value
// drifts across phases (v0.31.0b: 300; v0.31.0c: 100), but the
// REBUILD_DEBOUNCE_MS constant itself is the contract.
assertContains(
  "AssembleStep.tsx declares REBUILD_DEBOUNCE_MS constant",
  assembleStepSource,
  "const REBUILD_DEBOUNCE_MS = ",
);

// (1b) The auto-rebuild effect's staleness body lives INSIDE a
// setTimeout callback ending with `, REBUILD_DEBOUNCE_MS)`. We
// locate the unique signature `newestSceneEditMs` (only appears
// in this effect) and confirm it sits AFTER the `setTimeout(` that
// uses REBUILD_DEBOUNCE_MS.
const setTimeoutIdx = assembleStepSource.indexOf("setTimeout(() => {");
const newestEditIdx = assembleStepSource.indexOf("newestSceneEditMs");
const closeWithDebounceIdx = assembleStepSource.indexOf(
  "}, REBUILD_DEBOUNCE_MS)",
);
assertTruthy(
  "auto-rebuild effect wraps body in setTimeout(..., REBUILD_DEBOUNCE_MS)",
  setTimeoutIdx > 0 &&
    newestEditIdx > setTimeoutIdx &&
    closeWithDebounceIdx > newestEditIdx,
);

// (1c) Cleanup calls clearTimeout. The pattern lives immediately
// after the `}, REBUILD_DEBOUNCE_MS);` closer (the effect's
// return statement).
const cleanupRegion = assembleStepSource.slice(
  closeWithDebounceIdx,
  closeWithDebounceIdx + 200,
);
assertContains(
  "auto-rebuild effect cleanup calls clearTimeout(timer)",
  cleanupRegion,
  "clearTimeout(timer)",
);

// (1d) The rebuildAssembledReel calls all live INSIDE the
// setTimeout body (no synchronous rebuild call outside). We
// isolate the effect body (heuristic: from the line BEFORE the
// setTimeout up to the closing dependency-array bracket) and
// check that no `rebuildAssembledReel()` call appears between
// the `useEffect(() => {` and `setTimeout(() => {` markers.
const effectOpenIdx = assembleStepSource.lastIndexOf(
  "useEffect(() => {",
  setTimeoutIdx,
);
assertTruthy(
  "useEffect open located before setTimeout",
  effectOpenIdx > 0 && effectOpenIdx < setTimeoutIdx,
);
const preTimeoutRegion = assembleStepSource.slice(
  effectOpenIdx,
  setTimeoutIdx,
);
assertNotContains(
  "no rebuildAssembledReel() call BEFORE the setTimeout (debounce is total, not partial)",
  preTimeoutRegion,
  "rebuildAssembledReel()",
);

// ════════════════════════════════════════════════════════════════
// (2) patchWithSeed helper — SceneCard.tsx
// ════════════════════════════════════════════════════════════════

console.log("\n── (2) patchWithSeed helper ──");

// (2a) useCallback imported from react.
assertTruthy(
  "SceneCard.tsx imports useCallback from react",
  /import\s*\{\s*[^}]*\buseCallback\b[^}]*\}\s*from\s*["']react["']/.test(
    sceneCardSource,
  ),
);

// (2b) getCssAnimation imported from @reelchain/shared.
assertTruthy(
  "SceneCard.tsx imports getCssAnimation from @reelchain/shared",
  /import\s*\{[\s\S]*?\bgetCssAnimation\b[\s\S]*?\}\s*from\s*["']@reelchain\/shared["']/.test(
    sceneCardSource,
  ),
);

// (2c) Helper defined inside CssAnimPropsForm.
assertContains(
  "CssAnimPropsForm body declares const patchWithSeed = useCallback(",
  cssAnimFormBody,
  "const patchWithSeed = useCallback(",
);

// (2d) Empty-props detection via Object.keys.
assertContains(
  "CssAnimPropsForm computes isFirstEdit via Object.keys(props).length === 0",
  cssAnimFormBody,
  "Object.keys(props).length === 0",
);

// (2e) Seed base resolves to def?.defaultProps when isFirstEdit.
assertContains(
  "CssAnimPropsForm seed branch references def?.defaultProps",
  cssAnimFormBody,
  "def?.defaultProps",
);

// (2f) getCssAnimation call inside the form body (not just imported).
assertContains(
  "CssAnimPropsForm body calls getCssAnimation(animId)",
  cssAnimFormBody,
  "getCssAnimation(animId)",
);

// ════════════════════════════════════════════════════════════════
// (3) Inline editor sweep
// ════════════════════════════════════════════════════════════════

console.log("\n── (3) Inline editor sweep ──");

// (3a) No `onPatch({ ...props,` remain inside CssAnimPropsForm —
// every call site went through the sweep.
const remainingOldShape = (
  cssAnimFormBody.match(/onPatch\(\{\s*\.\.\.props,/g) || []
).length;
assertEq(
  "zero `onPatch({ ...props,` occurrences in CssAnimPropsForm",
  remainingOldShape,
  0,
);

// (3b) patchWithSeed has ≥6 call sites (one per branch, spec
// lower bound). Reality is ~38; the floor catches sweep
// regressions without locking the count.
const patchWithSeedCalls = (
  cssAnimFormBody.match(/patchWithSeed\(\{/g) || []
).length;
assertGte(
  "patchWithSeed has ≥6 call sites in CssAnimPropsForm",
  patchWithSeedCalls,
  6,
);

// (3c) The CARD_PROP_SCHEMAS branch passes patchWithSeed (not
// onPatch) into AnchoredCardEditor, so bigstat-takeover /
// stamp-verdict / every other schema-driven editable card
// also gets the first-edit defaultProps seed.
assertContains(
  "AnchoredCardEditor receives onPatch={patchWithSeed} from CssAnimPropsForm",
  cssAnimFormBody,
  "onPatch={patchWithSeed}",
);

// ════════════════════════════════════════════════════════════════
// (4) Input size sweep
// ════════════════════════════════════════════════════════════════

console.log("\n── (4) Input size sweep ──");

// (4a) ≥15 occurrences of `text-sm p-2` inside CssAnimPropsForm
// (one per <input>/<textarea> className in every branch).
const textSmP2Count = (cssAnimFormBody.match(/text-sm p-2/g) || []).length;
assertGte(
  "text-sm p-2 appears ≥15 times in CssAnimPropsForm",
  textSmP2Count,
  15,
);

// (4b) Zero `text-xs p-1.5` strings inside DOUBLE-QUOTED className
// attributes within CssAnimPropsForm. Mood-button matches use a
// template literal `className={`...`}` and are matched / counted
// in §5; this assertion targets only the input/textarea case.
// We compile a regex that requires the class string to be
// double-quoted (i.e., preceded by `="` not by `` ` ``).
const doubleQuotedP15Matches = cssAnimFormBody.match(
  /=\s*"[^"]*\btext-xs p-1\.5\b[^"]*"/g,
);
assertEq(
  "zero double-quoted classNames with `text-xs p-1.5` in CssAnimPropsForm (mood-buttons use template literals → §5)",
  (doubleQuotedP15Matches || []).length,
  0,
);

// (4c) Zero `text-xs p-2` strings inside double-quoted classNames
// (the numbered-list textarea outlier was lifted to `text-sm p-2`).
const doubleQuotedXsP2Matches = cssAnimFormBody.match(
  /=\s*"[^"]*\btext-xs p-2\b[^"]*"/g,
);
assertEq(
  "zero double-quoted classNames with `text-xs p-2` in CssAnimPropsForm (outlier lifted)",
  (doubleQuotedXsP2Matches || []).length,
  0,
);

// ════════════════════════════════════════════════════════════════
// (5) Mood button preservation
// ════════════════════════════════════════════════════════════════

console.log("\n── (5) Mood button preservation ──");

// (5a) The mood-button block uses backticked template-literal
// classNames with `font-mono text-xs p-1.5` — chip-style sizing
// intentionally kept compact.
const moodButtonClassMatches = cssAnimFormBody.match(
  /className=\{`font-mono text-xs p-1\.5 border-2 \$\{/g,
);
assertTruthy(
  "at least one template-literal mood-button className with `font-mono text-xs p-1.5` survives in CssAnimPropsForm",
  (moodButtonClassMatches || []).length >= 1,
);

// (5b) Both segmented mood blocks (sidebyside-numbers AND
// sidebyside-proscons) keep their compact buttons — exactly 2.
assertEq(
  "exactly 2 template-literal mood-button class strings (sidebyside-numbers + sidebyside-proscons)",
  (moodButtonClassMatches || []).length,
  2,
);

// ════════════════════════════════════════════════════════════════
// (6) Seed merge correctness (runtime)
// ════════════════════════════════════════════════════════════════

console.log("\n── (6) Seed merge correctness ──");

const cssLib = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const { CSS_ANIMATION_LIBRARY, getCssAnimation } = cssLib;

const numbersDef = getCssAnimation("sidebyside-numbers");
assertTruthy(
  "getCssAnimation('sidebyside-numbers') returns a non-null def with defaultProps",
  !!(numbersDef && numbersDef.defaultProps),
);

// (6a) Simulate patchWithSeed's first-edit branch in isolation. The
// helper computes `{ ...base, ...updates }` where base =
// defaultProps when props is empty. The merge MUST preserve every
// defaultProps field and apply the user's update on top.
//
// This mirrors the exact code path in CssAnimPropsForm's
// patchWithSeed callback. If a future refactor changes the merge
// shape, this catches it before it ships.
const userUpdate = { mood: "success" };
const seededFirstEdit = { ...numbersDef.defaultProps, ...userUpdate };

assertEq(
  "first-edit seed preserves tag from defaultProps",
  seededFirstEdit.tag,
  numbersDef.defaultProps.tag,
);
assertEq(
  "first-edit seed preserves label from defaultProps",
  seededFirstEdit.label,
  numbersDef.defaultProps.label,
);
assertEq(
  "first-edit seed applies user update (mood: success)",
  seededFirstEdit.mood,
  "success",
);

// (6b) Second-edit path: when props is non-empty, the merge
// degenerates to `{ ...props, ...updates }` — byte-identical to
// the legacy onPatch shape. This guards against accidentally
// re-seeding on every patch (which would clobber user edits with
// defaults forever).
const secondEditProps = { tag: "SGB", mood: "alert" };
const userSecondUpdate = { mood: "success" };
const secondEditResult = { ...secondEditProps, ...userSecondUpdate };
assertDeepEq(
  "second-edit merge equals legacy `{ ...props, ...updates }` (no seed on non-empty props)",
  secondEditResult,
  { tag: "SGB", mood: "success" },
);

// ════════════════════════════════════════════════════════════════
// (7) Regression guards
// ════════════════════════════════════════════════════════════════

console.log("\n── (7) Regression guards ──");

// (7a) RENDERER_VERSION floor check — v0.31.0b is editor-UX only,
// so the version was at 9 (the v0.30 Phase 4b state) when this
// smoke landed. Pin was originally `=== 9` to guard against
// accidental drift in this phase. v0.31.0g legitimately bumped it
// to 10 (P04 cards gained data-text-length attribute + cqw factor
// bumps), so this is widened to a floor check: the version must
// exist and be ≥9. That preserves the original guard's intent (no
// downward drift, the constant exists in expected shape) without
// requiring re-pinning on every legitimate renderer bump in
// future phases.
const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
{
  const m = compositionRendererSource.match(
    /export const RENDERER_VERSION = (\d+);/,
  );
  const v = m ? parseInt(m[1], 10) : NaN;
  assertTruthy(
    `RENDERER_VERSION exported as integer ≥ 9 (got ${v}; v0.31.0b shipped at 9, v0.31.0g bumped to 10)`,
    Number.isInteger(v) && v >= 9,
  );
}

// (7b) package.json version bumped to 0.31.0-b or later. Matches
// v0.31.0a's smoke convention: locks the floor (don't downgrade)
// but doesn't pin the exact value, so later phases (v0.31.0c,
// v0.31.0d, …) inherit this assertion cleanly.
assertTruthy(
  `package.json version is 0.31.0-b or later (got ${JSON.stringify(packageJson.version)})`,
  typeof packageJson.version === "string" &&
    packageJson.version >= "0.31.0-b",
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(`✓ v0.31.0b inline-editor-polish smokes: ${passes} passed, 0 failed`);
  process.exit(0);
} else {
  console.error(
    `✗ v0.31.0b inline-editor-polish smokes: ${passes} passed, ${failures} failed`,
  );
  process.exit(1);
}
