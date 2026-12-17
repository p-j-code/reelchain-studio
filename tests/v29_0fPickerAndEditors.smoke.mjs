// tests/v29_0fPickerAndEditors.smoke.mjs
//
// v0.29.0f — Picker correctness + editor coverage hardening.
//
// Static-fixture and programmatic guards covering the three
// implementation surfaces in CHANGELOG-v0.29.0f.md:
//
//   1. Task 1a — formatVersions propagated to CSS_ANIMATION_OPTIONS.
//   2. Task 1b — picker filter rewrite. Reproduce the filter logic
//      here and assert the SHOW/HIDE table from the spec across
//      4 piece-fv columns × representative cards (incl. all 4 v29
//      cookbook cards from v0.29.0c + v0.29.0e).
//   3. Task 2 — bill-card inline editor source presence.
//   4. Task 3 — defensive warning source presence.
//   5. package.json + RENDERER_VERSION pins.
//
// Run with: tsx tests/v29_0fPickerAndEditors.smoke.mjs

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
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertTruthy(name, cond) {
  if (cond) pass(name);
  else fail(`${name}: expected truthy, got ${JSON.stringify(cond)}`);
}

// ════════════════════════════════════════════════════════════════
// Source reads + module imports
// ════════════════════════════════════════════════════════════════

const cssLibSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const sceneCardSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

const cssLib = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const renderer = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);
const { CSS_ANIMATION_OPTIONS } = cssLib;
const { RENDERER_VERSION } = renderer;

// ════════════════════════════════════════════════════════════════
// (1a) CSS_ANIMATION_OPTIONS includes formatVersions
// ════════════════════════════════════════════════════════════════

console.log("\n── (1a) formatVersions on CSS_ANIMATION_OPTIONS ──");

// Source-text check on the mapping function.
assertContains(
  "cssAnimationLibrary.ts: option mapping reads def.formatVersions",
  cssLibSource,
  "formatVersions: def.formatVersions",
);

// Programmatic — every option whose source def has formatVersions
// set has the same value on the option (deep-equal).
{
  const lib = cssLib.CSS_ANIMATION_LIBRARY;
  let mismatches = 0;
  for (const def of Object.values(lib)) {
    if (!def.formatVersions) continue;
    const opt = CSS_ANIMATION_OPTIONS.find((o) => o.id === def.id);
    const optFV = JSON.stringify(opt?.formatVersions);
    const defFV = JSON.stringify(def.formatVersions);
    if (optFV !== defFV) mismatches += 1;
  }
  assertEq(
    "every def.formatVersions matches CSS_ANIMATION_OPTIONS entry",
    mismatches,
    0,
  );
}

// Spot-check the four v29 cookbook cards + v28 anchored example.
const optById = (id) => CSS_ANIMATION_OPTIONS.find((o) => o.id === id);
assertEq(
  "bigstat-takeover option formatVersions = ['v29']",
  JSON.stringify(optById("bigstat-takeover")?.formatVersions),
  '["v29"]',
);
assertEq(
  "stamp-verdict option formatVersions = ['v29']",
  JSON.stringify(optById("stamp-verdict")?.formatVersions),
  '["v29"]',
);
assertEq(
  "bottom-panel-math option formatVersions = ['v29']",
  JSON.stringify(optById("bottom-panel-math")?.formatVersions),
  '["v29"]',
);
assertEq(
  "bottom-panel-bullets option formatVersions = ['v29']",
  JSON.stringify(optById("bottom-panel-bullets")?.formatVersions),
  '["v29"]',
);
// v0.29.0g — anchored cards' formatVersions widened from ["v28"]
// to ["v28", "v29"] so they remain picker-eligible in v29 pieces.
// Original v0.29.0f pin was strict equality on ["v28"]; widened to
// "includes v28" so the v28 inclusion (the original guarded
// contract) is still enforced.
assertEq(
  "anchored_statbadge option formatVersions includes 'v28'",
  optById("anchored_statbadge")?.formatVersions?.includes("v28"),
  true,
);
assertEq(
  "anchored_statbadge option formatVersions includes 'v29' (v0.29.0g widening)",
  optById("anchored_statbadge")?.formatVersions?.includes("v29"),
  true,
);

// ════════════════════════════════════════════════════════════════
// (1b) Picker filter behavior — reproduce + assert table
// ════════════════════════════════════════════════════════════════

console.log("\n── (1b) Picker filter table ──");

// Reproduce the filter logic from SceneCard.tsx so we can drive it
// programmatically. Mirrors the JSX IIFE filter callback exactly;
// the implementation is small enough that reproducing here is
// cleaner than exporting it from the React component.
function pickerShouldShow(opt, formatVersion, activeId) {
  if (opt.id === activeId) return true;
  if (opt.formatVersions && opt.formatVersions.length > 0) {
    return opt.formatVersions.includes(formatVersion);
  }
  if (formatVersion === "v26") {
    return opt.minFormatVersion !== "v27";
  }
  return !opt.deprecated;
}

// Sanity — function produces same output as a quick re-grep of the
// SceneCard source (rough character-by-character match against the
// inlined logic).
assertContains(
  "SceneCard.tsx: filter consults formatVersions allow-list",
  sceneCardSource,
  "opt.formatVersions.includes(formatVersion)",
);
assertContains(
  "SceneCard.tsx: filter falls back to minFormatVersion for v26",
  sceneCardSource,
  'opt.minFormatVersion !== "v27"',
);
assertContains(
  "SceneCard.tsx: filter hides deprecated for v27/v28/v29",
  sceneCardSource,
  "return !opt.deprecated",
);

// Cases from the spec table. activeId = "" so the ensureActive
// short-circuit doesn't fire (we want pure filter behavior).
const activeId = "__none__";
const cases = [
  // v26
  ["v26", "numbered-list", true,  "v26 + numbered-list (deprecated, no minFV) → SHOW (v26 vocab)"],
  ["v26", "data-reveal",   false, "v26 + data-reveal (minFV: v27) → HIDE"],
  ["v26", "anchored_statbadge", false, "v26 + anchored_statbadge (fV: ['v28']) → HIDE"],
  ["v26", "bigstat-takeover", false, "v26 + bigstat-takeover (fV: ['v29']) → HIDE"],
  ["v26", "bottom-panel-math", false, "v26 + bottom-panel-math (fV: ['v29']) → HIDE"],
  // v27
  ["v27", "numbered-list", false, "v27 + numbered-list (deprecated) → HIDE"],
  ["v27", "data-reveal",   true,  "v27 + data-reveal → SHOW"],
  ["v27", "anchored_statbadge", false, "v27 + anchored_statbadge (fV: ['v28']) → HIDE"],
  ["v27", "bigstat-takeover", false, "v27 + bigstat-takeover (fV: ['v29']) → HIDE"],
  ["v27", "bottom-panel-bullets", false, "v27 + bottom-panel-bullets (fV: ['v29']) → HIDE"],
  // v28
  ["v28", "numbered-list", false, "v28 + numbered-list (deprecated) → HIDE"],
  ["v28", "data-reveal",   true,  "v28 + data-reveal → SHOW"],
  ["v28", "anchored_statbadge", true, "v28 + anchored_statbadge (fV: ['v28']) → SHOW"],
  ["v28", "bigstat-takeover", false, "v28 + bigstat-takeover (fV: ['v29']) → HIDE"],
  ["v28", "bottom-panel-math", false, "v28 + bottom-panel-math (fV: ['v29']) → HIDE"],
  // v29
  ["v29", "numbered-list", false, "v29 + numbered-list (deprecated) → HIDE"],
  ["v29", "data-reveal",   true,  "v29 + data-reveal → SHOW"],
  // v0.29.0g — anchored cards' formatVersions widened to ["v28", "v29"].
  // Pre-v0.29.0g this row asserted HIDE because formatVersions was
  // ["v28"] only; post-widening the picker filter SHOWs the card on
  // v29 pieces (Rule 2: opt.formatVersions.includes("v29") is true).
  ["v29", "anchored_statbadge", true, "v29 + anchored_statbadge (fV: ['v28','v29']) → SHOW (v0.29.0g widening)"],
  ["v29", "bigstat-takeover", true, "v29 + bigstat-takeover (fV: ['v29']) → SHOW"],
  ["v29", "stamp-verdict", true, "v29 + stamp-verdict (fV: ['v29']) → SHOW"],
  ["v29", "bottom-panel-math", true, "v29 + bottom-panel-math (fV: ['v29']) → SHOW"],
  ["v29", "bottom-panel-bullets", true, "v29 + bottom-panel-bullets (fV: ['v29']) → SHOW"],
];

for (const [fv, id, expected, label] of cases) {
  const opt = optById(id);
  if (!opt) {
    fail(`${label}: option '${id}' not found in CSS_ANIMATION_OPTIONS`);
    continue;
  }
  const actual = pickerShouldShow(opt, fv, activeId);
  assertEq(label, actual, expected);
}

// Active-card override — even an "incompatible" card stays
// inspectable when it's the active selection.
{
  const opt = optById("bigstat-takeover");
  const actualActive = pickerShouldShow(opt, "v28", "bigstat-takeover");
  assertEq(
    "active card always shows (v28 + bigstat-takeover when active) → SHOW",
    actualActive,
    true,
  );
}

// ════════════════════════════════════════════════════════════════
// (2) bill-card inline editor source presence
// ════════════════════════════════════════════════════════════════

console.log("\n── (2) bill-card inline editor ──");

assertContains(
  "SceneCard.tsx: branch for animId === 'bill-card'",
  sceneCardSource,
  'animId === "bill-card"',
);

// The branch body should reference props.lines and the same
// {label, amount} shape as data-reveal. The smoke can't render the
// JSX, so we slice from the bill-card marker forward to the next
// inline-editor branch (or a reasonable cap if no next branch),
// then substring-match within that window. Slicing all the way to
// `return null;` would capture every subsequent branch's text.
{
  // Match the branch form `if (animId === "bill-card") {` rather
  // than the bare expression — the vestigial `isLinesShape` const
  // earlier in the file also contains `animId === "bill-card"` and
  // would otherwise be the first match.
  const startIdx = sceneCardSource.indexOf(
    'if (animId === "bill-card") {',
  );
  const nextBranchIdx = sceneCardSource.indexOf(
    '  if (animId ===',
    startIdx + 1,
  );
  const branchBody = startIdx >= 0 && nextBranchIdx > startIdx
    ? sceneCardSource.slice(startIdx, nextBranchIdx)
    : "";
  assertContains(
    "bill-card branch body: reads props.lines",
    branchBody,
    "props.lines",
  );
  assertContains(
    "bill-card branch body: has Label input",
    branchBody,
    'placeholder="Label"',
  );
  assertContains(
    "bill-card branch body: has Amount input",
    branchBody,
    'placeholder="Amount"',
  );
  // bill-card must NOT have eyebrow / heroIndex (those are v0.27
  // redesign fields data-reveal carries; bill-card is the v0.26
  // legacy with only `lines`).
  if (!branchBody.includes("Eyebrow") && !branchBody.includes("Hero row index")) {
    pass("bill-card branch body: no Eyebrow / Hero row index (v0.26 shape)");
  } else {
    fail(
      "bill-card branch body: should NOT contain Eyebrow / Hero row index — it's the v0.26 lines-only shape",
    );
  }
}

// The previous combined-with-data-reveal gate is gone — the new
// data-reveal branch should NOT contain `&& animId === "data-reveal"`
// (because it now uses the standalone if shape).
assertContains(
  "SceneCard.tsx: data-reveal branch is now standalone",
  sceneCardSource,
  'if (animId === "data-reveal") {',
);

// ════════════════════════════════════════════════════════════════
// (3) Defensive warning source presence
// ════════════════════════════════════════════════════════════════

console.log("\n── (3) Defensive warning ──");

assertContains(
  "SceneCard.tsx: declares _warnedNoEditorIds Set",
  sceneCardSource,
  "_warnedNoEditorIds = new Set<string>()",
);
assertContains(
  "SceneCard.tsx: console.warn references the form by name",
  sceneCardSource,
  "[reelchain] CssAnimPropsForm has no editor",
);
assertContains(
  "SceneCard.tsx: caption-card-bg exclusion present",
  sceneCardSource,
  'animId !== "caption-card-bg"',
);
assertContains(
  "SceneCard.tsx: letterbox-text-bg exclusion present",
  sceneCardSource,
  'animId !== "letterbox-text-bg"',
);

// ════════════════════════════════════════════════════════════════
// (4) package.json + RENDERER_VERSION pins
// ════════════════════════════════════════════════════════════════

console.log("\n── (4) Version + renderer pins ──");

assertTruthy(
  `package.json version is 0.29.0-f or later (got ${packageJson.version})`,
  packageJson.version === "0.29.0-f" || packageJson.version > "0.29.0-f",
);
// v0.29.0g — RENDERER_VERSION bumped 6 → 7 for SizePicker. Widening
// from `=== 6` to `>= 6` so the v0.29.0f contract (renderer wasn't
// touched IN THAT PHASE) is still enforceable while later phase
// bumps (v0.29.0g and beyond) don't break this smoke.
if (typeof RENDERER_VERSION === "number" && RENDERER_VERSION >= 6) {
  pass(`RENDERER_VERSION ${RENDERER_VERSION} >= 6 (v0.29.0f contract preserved)`);
} else {
  fail(`RENDERER_VERSION expected >= 6, got ${RENDERER_VERSION}`);
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n${failures === 0 ? "✓" : "✗"} v0.29.0f picker + editors smokes: ${passes} passed, ${failures} failed`,
);
process.exit(failures === 0 ? 0 : 1);
