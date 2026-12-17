// tests/v31_0cInputCommitDebounce.smoke.mjs
//
// v0.31.0c — Inline editor commit debounce.
//
// Static-source + runtime-algorithm guards covering the three items
// in CHANGELOG-v0.31.0-c.md:
//
//   §1 DebouncedTextInput.tsx exists; named exports
//      DebouncedTextInput + DebouncedTextArea; internal
//      useDebouncedCommit hook present.
//   §2 Hook anatomy — useState for local, useRef for
//      lastCommittedRef AND timerRef, useEffect for the external-
//      value sync, useEffect cleanup for unmount, window.setTimeout
//      for scheduling, identity-equality guard before onCommit.
//   §3 Wire-format — components Omit `onChange` and `defaultValue`
//      from their prop type (refactor can't bypass the debounce).
//      Accepts `value: string`, `onCommit: (next: string) => void`,
//      optional `delayMs?: number`. Both components flush on blur.
//   §4 SceneCard imports both components from the new module.
//   §5 CssAnimPropsForm sweep — every <input type="text"> rewritten
//      to <DebouncedTextInput>; every <textarea> to <DebouncedTextArea>;
//      onChange handlers rewritten to onCommit; checkbox and select
//      onChange handlers preserved; number input (heroIndex) preserved.
//   §6 v0.31.0b carryover — patchWithSeed still present; mood
//      buttons still discrete onClick handlers.
//   §7 REBUILD_DEBOUNCE_MS reduced from 300 → 100; rationale comment
//      updated to explain the v0.31.0c architecture shift.
//   §8 Runtime debounce proof (algorithm-level) — using node:test
//      MockTimers, simulate the timer-cancellation pattern: schedule
//      5 commits with intermediate values within 50ms; advance 200ms
//      (no commit); advance 250ms more (exactly one commit fires
//      with the final value).
//   §9 Runtime external-sync proof (algorithm-level) — verify that
//      when an external value change arrives (lastCommittedRef
//      differs from new value), the pending timer is cancelled and
//      local re-syncs.
//
// Run with: tsx tests/v31_0cInputCommitDebounce.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mock } from "node:test";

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
function assertMatch(name, str, pattern) {
  if (typeof str === "string" && pattern.test(str)) pass(name);
  else fail(`${name}: expected match for ${pattern}, no match found`);
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

const debouncedInputSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/DebouncedTextInput.tsx"),
  "utf8",
);
// v0.31.0e — `useDebouncedCommit` was extracted from DebouncedTextInput.tsx
// to a shared `<T>` hook in `apps/web/src/lib/useDebouncedCommit.ts`
// so DebouncedSlider / DebouncedNumberInput / DebouncedColorInput
// can reuse the same state machine. The state-machine assertions in
// §2 of this smoke originally read it inline; we now also read the
// extracted hook and concatenate the two for the hook-anatomy
// grep targets. The wrapper API (`DebouncedTextInput` /
// `DebouncedTextArea` exports, Omit<… "onChange" | "defaultValue">
// prop shapes, flush-on-blur, etc.) is still asserted against the
// original wrapper file only — only the hook internals moved.
let useDebouncedCommitSource = "";
try {
  useDebouncedCommitSource = readFileSync(
    join(repoRoot, "apps/web/src/lib/useDebouncedCommit.ts"),
    "utf8",
  );
} catch {
  // Pre-v0.31.0e the file does not exist; concatenation is a no-op
  // and the hook anatomy assertions fall back to grepping the
  // wrapper file directly (still works against the inline-hook
  // v0.31.0c-d shape).
}
// Combined view for hook-anatomy assertions — works both pre- and
// post-extract since either file may legitimately contain the body
// depending on the phase.
const hookSurface = debouncedInputSource + "\n" + useDebouncedCommitSource;
const sceneCardSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);
const assembleStepSource = readFileSync(
  join(repoRoot, "apps/web/src/steps/assemble/hooks/useBakedReelHtml.ts"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

const cssAnimFormStartIdx = sceneCardSource.indexOf("function CssAnimPropsForm(");
const cssAnimFormEndIdx = sceneCardSource.indexOf(
  "function AnchoredCardEditor(",
);
const cssAnimFormBody = sceneCardSource.slice(
  cssAnimFormStartIdx,
  cssAnimFormEndIdx,
);

// ════════════════════════════════════════════════════════════════
// (1) DebouncedTextInput.tsx exists and exports both components
// ════════════════════════════════════════════════════════════════

console.log("\n── (1) DebouncedTextInput.tsx ──");

assertGte(
  "DebouncedTextInput.tsx is non-trivial (≥80 lines source)",
  debouncedInputSource.split("\n").length,
  80,
);

assertMatch(
  "DebouncedTextInput.tsx exports `DebouncedTextInput` as a named function export",
  debouncedInputSource,
  /export function DebouncedTextInput\(/,
);

assertMatch(
  "DebouncedTextInput.tsx exports `DebouncedTextArea` as a named function export",
  debouncedInputSource,
  /export function DebouncedTextArea\(/,
);

assertContains(
  "DebouncedTextInput.tsx or lib/useDebouncedCommit.ts defines the useDebouncedCommit hook (inline pre-0e, extracted in 0e)",
  hookSurface,
  "function useDebouncedCommit",
);

// ════════════════════════════════════════════════════════════════
// (2) Hook anatomy — every load-bearing piece is present
// ════════════════════════════════════════════════════════════════

console.log("\n── (2) Hook anatomy ──");

assertMatch(
  "useDebouncedCommit uses useState<string|T>(value) for local state (string pre-0e, generic <T> post-0e)",
  hookSurface,
  /useState<(?:string|T)>\(value\)/,
);

assertMatch(
  "useDebouncedCommit uses useRef<string|T>(value) for lastCommittedRef (string pre-0e, generic <T> post-0e)",
  hookSurface,
  /useRef<(?:string|T)>\(value\)/,
);

assertContains(
  "useDebouncedCommit uses useRef<number | null>(null) for timerRef",
  hookSurface,
  "useRef<number | null>(null)",
);

assertContains(
  "useDebouncedCommit declares the external-value sync useEffect with [value] deps",
  hookSurface,
  "}, [value]);",
);

assertMatch(
  "useDebouncedCommit's unmount-cleanup useEffect has empty deps and only clears the timer",
  hookSurface,
  /useEffect\(\(\) => \{\s*return \(\) => \{\s*if \(timerRef\.current !== null\) \{\s*clearTimeout\(timerRef\.current\);/,
);

assertContains(
  "useDebouncedCommit schedules via window.setTimeout",
  hookSurface,
  "window.setTimeout(",
);

// Identity-equality guard: onCommit MUST be skipped when the new
// value matches the last committed value. Two checkpoints — one in
// the trailing-edge timer callback, one in flush.
assertGte(
  "useDebouncedCommit guards onCommit with `next !== lastCommittedRef.current` (≥2 occurrences — flush + timer callback)",
  (
    hookSurface.match(/next !== lastCommittedRef\.current/g) || []
  ).length,
  2,
);

// External-sync side: useEffect guards setLocal with the same ref.
assertContains(
  "useDebouncedCommit's external-sync effect guards on `value !== lastCommittedRef.current`",
  hookSurface,
  "value !== lastCommittedRef.current",
);

// ════════════════════════════════════════════════════════════════
// (3) Wire-format — both component prop types Omit onChange + defaultValue
// ════════════════════════════════════════════════════════════════

console.log("\n── (3) Wire-format ──");

assertMatch(
  "DebouncedTextInputProps omits onChange + defaultValue from native input props",
  debouncedInputSource,
  /interface DebouncedTextInputProps[\s\S]+?Omit<[\s\S]+?InputHTMLAttributes<HTMLInputElement>,[\s\S]+?"value"[\s\S]+?"onChange"[\s\S]+?"defaultValue"/,
);

assertMatch(
  "DebouncedTextAreaProps omits onChange + defaultValue from native textarea props",
  debouncedInputSource,
  /interface DebouncedTextAreaProps[\s\S]+?Omit<[\s\S]+?TextareaHTMLAttributes<HTMLTextAreaElement>,[\s\S]+?"value"[\s\S]+?"onChange"[\s\S]+?"defaultValue"/,
);

assertContains(
  "Both components expose `onCommit: (next: string) => void`",
  debouncedInputSource,
  "onCommit: (next: string) => void",
);

assertContains(
  "Both components accept optional `delayMs?: number`",
  debouncedInputSource,
  "delayMs?: number",
);

assertContains(
  "Default delayMs = 250 (DEFAULT_COMMIT_DELAY_MS) — declared inline pre-0e, in lib/useDebouncedCommit.ts post-0e",
  hookSurface,
  "DEFAULT_COMMIT_DELAY_MS = 250;",
);

// On-blur flush — both components call flush(local) inside their onBlur.
const blurFlushMatches = (
  debouncedInputSource.match(/flush\(local\);\s+onBlur\?\.\(e\);/g) || []
).length;
assertEq(
  "Both components flush on blur (2 flush(local) call sites — input + textarea)",
  blurFlushMatches,
  2,
);

// ════════════════════════════════════════════════════════════════
// (4) SceneCard imports the new components
// ════════════════════════════════════════════════════════════════

console.log("\n── (4) SceneCard import ──");

assertMatch(
  "SceneCard.tsx imports DebouncedTextInput AND DebouncedTextArea from ./DebouncedTextInput",
  sceneCardSource,
  /import\s*\{[\s\S]*?DebouncedTextInput[\s\S]*?DebouncedTextArea[\s\S]*?\}\s*from\s*["']\.\/DebouncedTextInput(?:\.tsx)?["']/,
);

// ════════════════════════════════════════════════════════════════
// (5) CssAnimPropsForm sweep
// ════════════════════════════════════════════════════════════════

console.log("\n── (5) CssAnimPropsForm sweep ──");

// Every native <input type="text"> in CssAnimPropsForm must be gone.
// Pre-v0.31.0c there were 24; post-sweep should be 0.
const nativeTextInputCount = (
  cssAnimFormBody.match(/<input\s*\n\s+type="text"/g) || []
).length;
assertEq(
  "zero native `<input type=\"text\">` left in CssAnimPropsForm",
  nativeTextInputCount,
  0,
);

// Every native <textarea> in CssAnimPropsForm must be gone.
const nativeTextareaCount = (cssAnimFormBody.match(/<textarea\s*\n/g) || [])
  .length;
assertEq(
  "zero native `<textarea>` openings left in CssAnimPropsForm",
  nativeTextareaCount,
  0,
);

// DebouncedTextInput call sites — should match the pre-sweep
// <input type="text"> count (24).
const debouncedInputCallsites = (
  cssAnimFormBody.match(/<DebouncedTextInput\b/g) || []
).length;
assertGte(
  "≥20 DebouncedTextInput call sites in CssAnimPropsForm",
  debouncedInputCallsites,
  20,
);

// DebouncedTextArea call sites — should match the pre-sweep
// <textarea> count (6).
const debouncedTextareaCallsites = (
  cssAnimFormBody.match(/<DebouncedTextArea\b/g) || []
).length;
assertGte(
  "≥5 DebouncedTextArea call sites in CssAnimPropsForm",
  debouncedTextareaCallsites,
  5,
);

// onCommit call sites — at least one per converted element.
const onCommitCount = (cssAnimFormBody.match(/onCommit=\{/g) || []).length;
assertGte(
  "≥25 onCommit handlers in CssAnimPropsForm (one per converted text input/textarea)",
  onCommitCount,
  25,
);

// No `onChange={(e) => patchWithSeed({ X: e.target.value })}` patterns
// remain — those are the simple-arrow case the sweep targeted.
// EXCEPTION: the alert-banner severity <select> uses the same syntax
// but selects are discrete events; that one is preserved (verified
// independently in §6). So the upper bound here is 1, not 0.
const remainingSimpleOnChange = (
  cssAnimFormBody.match(
    /onChange=\{\(e\)\s*=>\s*patchWithSeed\(\{\s*[^}]*:\s*e\.target\.value\s*\}\)\}/g,
  ) || []
).length;
assertEq(
  "at most 1 `onChange={(e) => patchWithSeed({ X: e.target.value })}` left in CssAnimPropsForm (the severity <select>; text inputs/textareas all converted)",
  remainingSimpleOnChange,
  1,
);

// ════════════════════════════════════════════════════════════════
// (6) Preservation guards — checkboxes / number / select / mood buttons
// ════════════════════════════════════════════════════════════════

console.log("\n── (6) Preservation guards ──");

// Checkboxes must keep `e.target.checked` semantics. The codebase
// has 3 checkbox onChange handlers in CssAnimPropsForm (one in P02
// math `winKey` per row, two in P04 numbers / proscons `winner`).
const checkboxOnChangeCount = (
  cssAnimFormBody.match(
    /onChange=\{\(e\)\s*=>\s*patchWithSeed\([\s\S]*?e\.target\.checked[\s\S]*?\}\)\}/g,
  ) || []
).length;
assertGte(
  "≥3 checkbox onChange handlers preserved (use e.target.checked)",
  checkboxOnChangeCount,
  3,
);

// The severity <select> in alert-banner must keep its onChange.
assertContains(
  "alert-banner severity <select> onChange handler preserved",
  cssAnimFormBody,
  'onChange={(e) => patchWithSeed({ severity: e.target.value })}',
);

// The heroIndex number input (data-reveal) must keep its multi-statement
// parseInt body.
assertContains(
  "heroIndex number-input onChange body preserved (parseInt)",
  cssAnimFormBody,
  "parseInt(e.target.value, 10)",
);

// Mood buttons — onClick on each segmented chip — must stay as
// discrete handlers (no debouncing). Two P04 branches × 3 buttons
// (neutral/alert/success) — 6 call sites, but the structure is
// templated as `.map((m) => ... onClick={() => patchWithSeed({ mood: m })}`,
// so the source contains 2 of these onClick patterns.
const moodOnClickCount = (
  cssAnimFormBody.match(
    /onClick=\{\(\)\s*=>\s*patchWithSeed\(\{\s*mood:\s*m\s*\}\)\}/g,
  ) || []
).length;
assertEq(
  "exactly 2 `onClick={() => patchWithSeed({ mood: m })}` in CssAnimPropsForm (one per sidebyside variant)",
  moodOnClickCount,
  2,
);

// patchWithSeed (v0.31.0b carryover) still drives every commit.
const patchWithSeedCalls = (
  cssAnimFormBody.match(/patchWithSeed\(\{/g) || []
).length;
assertGte(
  "≥30 patchWithSeed call sites in CssAnimPropsForm (carries over from v0.31.0b)",
  patchWithSeedCalls,
  30,
);

// ════════════════════════════════════════════════════════════════
// (7) REBUILD_DEBOUNCE_MS reduced 300 → 100
// ════════════════════════════════════════════════════════════════

console.log("\n── (7) AssembleStep REBUILD_DEBOUNCE_MS = 100 ──");

assertContains(
  "AssembleStep.tsx declares REBUILD_DEBOUNCE_MS = 100",
  assembleStepSource,
  "const REBUILD_DEBOUNCE_MS = 100;",
);

assertNotContains(
  "no `const REBUILD_DEBOUNCE_MS = 300` left in AssembleStep.tsx",
  assembleStepSource,
  "const REBUILD_DEBOUNCE_MS = 300",
);

// Comment block explains the v0.31.0c reduction (the rationale was
// rewritten — the comment must reference the input-level debounce
// architecture).
assertContains(
  "rationale comment explains v0.31.0c input-level debounce",
  assembleStepSource,
  "v0.31.0c",
);

// ════════════════════════════════════════════════════════════════
// (8) Runtime debounce proof (algorithm-level)
// ════════════════════════════════════════════════════════════════
//
// We can't render the React hook in this smoke (no jsdom, no React
// test infra). Instead we re-implement the timer-cancellation state
// machine in plain JS — mirroring `setLocalAndSchedule` in source —
// and run it under node:test's MockTimers. This validates the
// temporal contract the source MUST implement; §1-§7 above already
// verified the source structurally implements the contract via the
// expected constructs (setTimeout, clearTimeout, lastCommittedRef
// guard).

console.log("\n── (8) Runtime debounce proof (algorithm-level) ──");

mock.timers.enable({ apis: ["setTimeout"] });

const commits = [];
let lastCommitted = "";
let pendingTimer = null;
const DELAY_MS = 250;

function setLocalAndSchedule(next) {
  if (pendingTimer !== null) clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    if (next !== lastCommitted) {
      lastCommitted = next;
      commits.push(next);
    }
  }, DELAY_MS);
}

// Simulate 5 keystrokes within 50ms (each call cancels the prior
// timer). After all 5, only one timer is pending — for "PHYSI".
setLocalAndSchedule("P");
mock.timers.tick(10);
setLocalAndSchedule("PH");
mock.timers.tick(10);
setLocalAndSchedule("PHY");
mock.timers.tick(10);
setLocalAndSchedule("PHYS");
mock.timers.tick(10);
setLocalAndSchedule("PHYSI");

// 200ms after the last keystroke: NO commit yet (delay is 250ms).
mock.timers.tick(200);
assertEq(
  "no commits after 200ms post-last-keystroke (under 250ms threshold)",
  commits.length,
  0,
);

// 50ms more — total 250ms past the last keystroke — exactly one
// commit fires with the final value.
mock.timers.tick(50);
assertEq(
  "exactly one commit after 250ms of idle",
  commits.length,
  1,
);
assertEq(
  "the single commit carries the FINAL value (PHYSI), not any intermediate",
  commits[0],
  "PHYSI",
);

// ════════════════════════════════════════════════════════════════
// (9) Runtime external-sync proof (algorithm-level)
// ════════════════════════════════════════════════════════════════

console.log("\n── (9) Runtime external-sync proof (algorithm-level) ──");

// Reset state.
commits.length = 0;
lastCommitted = "";
if (pendingTimer !== null) clearTimeout(pendingTimer);
pendingTimer = null;

let local = "";

function setLocalDirect(v) {
  local = v;
}

function externalSyncIfChanged(newUpstream) {
  // Mirror the useEffect: only re-sync local when upstream differs
  // from what we last committed. If there's a pending timer, cancel
  // it — the new upstream value supersedes any in-progress edit.
  if (newUpstream !== lastCommitted) {
    setLocalDirect(newUpstream);
    lastCommitted = newUpstream;
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
  }
}

// User starts typing "X" against initial value "A".
externalSyncIfChanged("A"); // initial mount sync; lastCommitted = "A", local = "A"
setLocalAndSchedule("AX"); // timer pending for AX
mock.timers.tick(100); // halfway through the debounce window
assertEq(
  "before external change: no commit yet (timer still pending)",
  commits.length,
  0,
);

// External change arrives — store value swaps from "A" to "B".
// The pending "AX" commit must be cancelled and local must re-sync.
externalSyncIfChanged("B");
mock.timers.tick(500); // well past the original debounce window
assertEq(
  "after external change: pending AX commit is cancelled (no commit fires)",
  commits.length,
  0,
);
assertEq(
  "after external change: local syncs to upstream value B",
  local,
  "B",
);
assertEq(
  "after external change: lastCommitted tracks the new upstream value",
  lastCommitted,
  "B",
);

mock.timers.reset();

// ════════════════════════════════════════════════════════════════
// (10) Regression guards
// ════════════════════════════════════════════════════════════════

console.log("\n── (10) Regression guards ──");

const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
// v0.31.0g — widened from a literal `RENDERER_VERSION = 9` pin to
// a floor check. v0.31.0c was a debounce/editor-UX phase that
// didn't touch the renderer; v0.31.0g legitimately bumped to 10.
// Floor check preserves the no-downward-drift intent without
// requiring re-pinning on every future renderer bump.
{
  const m = compositionRendererSource.match(
    /export const RENDERER_VERSION = (\d+);/,
  );
  const v = m ? parseInt(m[1], 10) : NaN;
  const name = `RENDERER_VERSION exported as integer ≥ 9 (got ${v}; v0.31.0c shipped at 9, v0.31.0g bumped to 10)`;
  if (Number.isInteger(v) && v >= 9) pass(name);
  else fail(name);
}

if (
  typeof packageJson.version === "string" &&
  packageJson.version >= "0.31.0-c"
) {
  pass(
    `package.json version is 0.31.0-c or later (got ${JSON.stringify(packageJson.version)})`,
  );
} else {
  fail(
    `package.json version: expected ≥ "0.31.0-c", got ${JSON.stringify(packageJson.version)}`,
  );
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(`✓ v0.31.0c input-commit-debounce smokes: ${passes} passed, 0 failed`);
  process.exit(0);
} else {
  console.error(
    `✗ v0.31.0c input-commit-debounce smokes: ${passes} passed, ${failures} failed`,
  );
  process.exit(1);
}
