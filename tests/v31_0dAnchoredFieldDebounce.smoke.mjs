// tests/v31_0dAnchoredFieldDebounce.smoke.mjs
//
// v0.31.0d — Extend the v0.31.0c input-commit debounce to AnchoredField.
//
// Why this phase
// --------------
// v0.31.0c moved the debounce from the rebuild effect up to the input
// itself, but only swept CssAnimPropsForm's inline branches. The
// schema-driven editor path (CARD_PROP_SCHEMAS → AnchoredCardEditor
// → AnchoredField) still used native <input> / <textarea> with raw
// onChange. Every card reached through that path — bigstat-takeover,
// stamp-verdict, anchored_polaroid, anchored_coinstack,
// anchored_scroll, anchored_statbadge — kept the per-keystroke
// store thrash. User feedback ("still its loading everthing if one
// value or char is change") was almost certainly typed against one
// of those cards.
//
// What this smoke locks
// ---------------------
//   §1 AnchoredField's case "text" branch renders DebouncedTextInput
//      (not native <input>).
//   §2 AnchoredField's case "textarea" branch renders DebouncedTextArea
//      (not native <textarea>).
//   §3 Both pass `onCommit={onChange}` — no `(e) => onChange(e.target.value)`
//      wrapper, no native `onChange` left on those elements.
//   §4 v0.31.0c carryovers still hold — REBUILD_DEBOUNCE_MS = 100;
//      DebouncedTextInput module still exists & exports both
//      components; CssAnimPropsForm sweep still in place.
//   §5 RENDERER_VERSION still 9 (editor-UX only).
//   §6 package.json version 0.31.0-d.
//
// Run with: tsx tests/v31_0dAnchoredFieldDebounce.smoke.mjs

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

const sceneCardSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);
const assembleStepSource = readFileSync(
  join(repoRoot, "apps/web/src/steps/assemble/hooks/useBakedReelHtml.ts"),
  "utf8",
);
const debouncedInputSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/DebouncedTextInput.tsx"),
  "utf8",
);
const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// Isolate AnchoredField body. Bounded by the function declaration
// and the next module-level construct.
const anchoredFieldStart = sceneCardSource.indexOf("function AnchoredField(");
assertTruthy(
  "AnchoredField function exists in SceneCard.tsx",
  anchoredFieldStart > 0,
);
// AnchoredField is the last function in the file (followed by
// `const SHARED_INPUT_CLASS =` at module scope — declared before
// AnchoredField textually but the body extends to EOF). Take the
// rest of the file from the function start.
const anchoredFieldBody = sceneCardSource.slice(anchoredFieldStart);

// ════════════════════════════════════════════════════════════════
// (1) AnchoredField text case uses DebouncedTextInput
// ════════════════════════════════════════════════════════════════

console.log("\n── (1) AnchoredField text case ──");

assertContains(
  "AnchoredField's case \"text\" branch is present (label retained for context)",
  anchoredFieldBody,
  'case "text":',
);

assertContains(
  "AnchoredField's text branch renders <DebouncedTextInput",
  anchoredFieldBody,
  "<DebouncedTextInput",
);

// The pre-v0.31.0d shape was:
//   <input
//     type="text"
//     value={stringValue}
//     ...
//     onChange={(e) => onChange(e.target.value)}
//     className={SHARED_INPUT_CLASS}
//   />
// After v0.31.0d, no native <input type="text"> may sit immediately
// above a `className={SHARED_INPUT_CLASS}` line — the swap is total.
const nativeTextInputWithSharedClass = /<input\s*\n\s+type="text"[\s\S]{0,400}?className=\{SHARED_INPUT_CLASS\}/.test(
  anchoredFieldBody,
);
assertEq(
  "no native <input type=\"text\" ... className={SHARED_INPUT_CLASS}> survives in AnchoredField",
  nativeTextInputWithSharedClass,
  false,
);

// ════════════════════════════════════════════════════════════════
// (2) AnchoredField textarea case uses DebouncedTextArea
// ════════════════════════════════════════════════════════════════

console.log("\n── (2) AnchoredField textarea case ──");

assertContains(
  "AnchoredField's case \"textarea\" branch is present",
  anchoredFieldBody,
  'case "textarea":',
);

assertContains(
  "AnchoredField's textarea branch renders <DebouncedTextArea",
  anchoredFieldBody,
  "<DebouncedTextArea",
);

const nativeTextareaWithSharedClass = /<textarea\s*\n[\s\S]{0,400}?className=\{SHARED_INPUT_CLASS\}/.test(
  anchoredFieldBody,
);
assertEq(
  "no native <textarea ... className={SHARED_INPUT_CLASS}> survives in AnchoredField",
  nativeTextareaWithSharedClass,
  false,
);

// ════════════════════════════════════════════════════════════════
// (3) Both branches wire onCommit={onChange}
// ════════════════════════════════════════════════════════════════

console.log("\n── (3) onCommit wiring ──");

// Exactly 2 `onCommit={onChange}` occurrences inside AnchoredField:
// one for case "text", one for case "textarea". `onChange` is the
// prop accepted by AnchoredField itself, plumbed through to the
// wrapper as-is (contravariant: it accepts `unknown`, the wrapper
// requires a function accepting `string` — `unknown ⊇ string`).
const onCommitOnChangeCount = (
  anchoredFieldBody.match(/onCommit=\{onChange\}/g) || []
).length;
assertEq(
  "exactly 2 `onCommit={onChange}` occurrences in AnchoredField (one per converted branch)",
  onCommitOnChangeCount,
  2,
);

// No `onChange={(e) => onChange(e.target.value)}` wrapper survives
// on the input / textarea elements inside AnchoredField. The select,
// number, and other branches keep their own onChange handlers — we
// only assert the elimination of this exact pattern.
const oldWrapperCount = (
  anchoredFieldBody.match(/onChange=\{\(e\)\s*=>\s*onChange\(e\.target\.value\)\}/g) ||
  []
).length;
assertEq(
  "zero `onChange={(e) => onChange(e.target.value)}` wrappers left in AnchoredField (text + textarea both converted)",
  oldWrapperCount,
  0,
);

// ════════════════════════════════════════════════════════════════
// (4) v0.31.0c carryovers still intact
// ════════════════════════════════════════════════════════════════

console.log("\n── (4) v0.31.0c carryovers ──");

assertContains(
  "DebouncedTextInput module still exports DebouncedTextInput",
  debouncedInputSource,
  "export function DebouncedTextInput(",
);

assertContains(
  "DebouncedTextInput module still exports DebouncedTextArea",
  debouncedInputSource,
  "export function DebouncedTextArea(",
);

assertContains(
  "AssembleStep.tsx still declares REBUILD_DEBOUNCE_MS = 100 (v0.31.0c carryover)",
  assembleStepSource,
  "const REBUILD_DEBOUNCE_MS = 100;",
);

// CssAnimPropsForm sweep from v0.31.0c — verify it didn't regress.
const cssAnimFormStartIdx = sceneCardSource.indexOf("function CssAnimPropsForm(");
const cssAnimFormEndIdx = sceneCardSource.indexOf(
  "function AnchoredCardEditor(",
);
const cssAnimFormBody = sceneCardSource.slice(
  cssAnimFormStartIdx,
  cssAnimFormEndIdx,
);
const inlineDebouncedInputCount = (
  cssAnimFormBody.match(/<DebouncedTextInput\b/g) || []
).length;
assertGte(
  "CssAnimPropsForm still has ≥20 DebouncedTextInput call sites (v0.31.0c sweep intact)",
  inlineDebouncedInputCount,
  20,
);

const inlineDebouncedTextareaCount = (
  cssAnimFormBody.match(/<DebouncedTextArea\b/g) || []
).length;
assertGte(
  "CssAnimPropsForm still has ≥5 DebouncedTextArea call sites (v0.31.0c sweep intact)",
  inlineDebouncedTextareaCount,
  5,
);

// ════════════════════════════════════════════════════════════════
// (5) Regression guards
// ════════════════════════════════════════════════════════════════

console.log("\n── (5) Regression guards ──");

// v0.31.0g — widened from a literal `RENDERER_VERSION = 9` pin to
// a floor check. v0.31.0d was an anchored-field-debounce phase
// that didn't touch the renderer; v0.31.0g legitimately bumped to
// 10. Floor check preserves the no-downward-drift intent without
// requiring re-pinning on every future renderer bump.
{
  const m = compositionRendererSource.match(
    /export const RENDERER_VERSION = (\d+);/,
  );
  const v = m ? parseInt(m[1], 10) : NaN;
  assertTruthy(
    `RENDERER_VERSION exported as integer ≥ 9 (got ${v}; v0.31.0d shipped at 9, v0.31.0g bumped to 10)`,
    Number.isInteger(v) && v >= 9,
  );
}

// v0.31.0e — Forward-compat softening of the exact-match pin. Same
// pattern v0.31.0d itself applied to v0.31.0c's smoke during 0d.
// Now that v0.31.0e is shipping, this smoke is in the regression
// acceptance set and an exact-match pin would break the suite on
// every subsequent phase. The semantic guard is "v0.31.0d-or-later
// AnchoredField wiring still in place", which the §§1-4 assertions
// above prove; this last assertion is a generation marker, not a
// load-bearing contract.
if (
  typeof packageJson.version === "string" &&
  packageJson.version >= "0.31.0-d"
) {
  pass(
    `package.json version is 0.31.0-d or later (got ${JSON.stringify(packageJson.version)})`,
  );
} else {
  fail(
    `package.json version: expected ≥ "0.31.0-d", got ${JSON.stringify(packageJson.version)}`,
  );
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(`✓ v0.31.0d AnchoredField debounce smokes: ${passes} passed, 0 failed`);
  process.exit(0);
} else {
  console.error(
    `✗ v0.31.0d AnchoredField debounce smokes: ${passes} passed, ${failures} failed`,
  );
  process.exit(1);
}
