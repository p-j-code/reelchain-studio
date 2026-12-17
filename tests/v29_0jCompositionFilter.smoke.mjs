// tests/v29_0jCompositionFilter.smoke.mjs
//
// v0.29.0j metadata pin (filter behavior moved to v0.29.0k).
//
// ── History ──────────────────────────────────────────────────
// v0.29.0j originally shipped a composition-aware kind picker:
// cards declaring `recommendedCompositions` were hidden by default
// when their list didn't include the active scene's composition,
// surfaced under a "Show N more" toggle.
//
// v0.29.0k removed that filter entirely — cards are now grouped
// by `category` into collapsible <details> sections, with user-
// managed visibility via useCardSettingsStore. The
// `recommendedCompositions` field on card defs STAYS as metadata
// (still informs future planner work, documents intent for
// contributors), but no longer gates picker visibility.
//
// This smoke is preserved (rather than deleted) to lock the
// schema-level contract:
//
//   1. The 12 specialized cards still declare
//      recommendedCompositions with the right values.
//   2. The 7 v27-era universal cards still leave it absent.
//   3. CSS_ANIMATION_OPTIONS still propagates the field.
//   4. The CssAnimationDef interface still declares it.
//
// The filter-behavior sections (3–8 in the original file) are
// removed: those assertions described picker behavior that no
// longer exists. v0.29.0k's own smoke
// (v29_0kCategoryGroupingAndConfig.smoke.mjs) covers the new
// picker behavior end-to-end.
//
// Run with: tsx tests/v29_0jCompositionFilter.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) {
  passes += 1;
  console.log(`  ✓ ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`  ✗ ${msg}`);
}
function assertEq(name, actual, expected) {
  const eq =
    JSON.stringify(actual) === JSON.stringify(expected) ||
    actual === expected;
  if (eq) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected to contain ${JSON.stringify(needle)}`,
    );
}

// ════════════════════════════════════════════════════════════════
// Module + source reads
// ════════════════════════════════════════════════════════════════

const sharedModule = await import("../packages/shared/src/index.ts");
const { CSS_ANIMATION_LIBRARY, CSS_ANIMATION_OPTIONS } = sharedModule;

const cssAnimationLibrarySource = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const renderTypesSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/renderTypes.ts"),
  "utf8",
);

// ════════════════════════════════════════════════════════════════
// Section 1 — Schema field declared on 12 specialized cards
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 1: 12 specialized cards declare recommendedCompositions ─");

const SPECIALIZED_EXPECTED = [
  // 8 anchored cards → ["anchored_overlay"]
  ["anchored_statbadge", ["anchored_overlay"]],
  ["anchored_sticker", ["anchored_overlay"]],
  ["anchored_stamp", ["anchored_overlay"]],
  ["anchored_infocard", ["anchored_overlay"]],
  ["anchored_polaroid", ["anchored_overlay"]],
  ["anchored_miniphone", ["anchored_overlay"]],
  ["anchored_coinstack", ["anchored_overlay"]],
  ["anchored_scroll", ["anchored_overlay"]],
  // 2 cookbook solo cards → ["solo"]
  ["bigstat-takeover", ["solo"]],
  ["stamp-verdict", ["solo"]],
  // 2 P02 bottom-panel cards → ["split_horizontal"]
  ["bottom-panel-math", ["split_horizontal"]],
  ["bottom-panel-bullets", ["split_horizontal"]],
];

for (const [cardId, expected] of SPECIALIZED_EXPECTED) {
  const def = CSS_ANIMATION_LIBRARY[cardId];
  if (!def) {
    fail(`CSS_ANIMATION_LIBRARY missing card '${cardId}'`);
    continue;
  }
  assertEq(
    `${cardId}.recommendedCompositions === ${JSON.stringify(expected)}`,
    def.recommendedCompositions,
    expected,
  );
}

// ════════════════════════════════════════════════════════════════
// Section 2 — Universal cards (v27-era) do NOT declare the field
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 2: 7 v27-era cards stay universal ───────────────");

const UNIVERSAL_CARDS = [
  "data-reveal",
  "enumeration",
  "comparison-chips",
  "solution-card",
  "alert-banner",
  "stamp-reveal",
  "pull-quote",
];

for (const cardId of UNIVERSAL_CARDS) {
  const def = CSS_ANIMATION_LIBRARY[cardId];
  if (!def) {
    fail(`CSS_ANIMATION_LIBRARY missing v27 card '${cardId}'`);
    continue;
  }
  assertEq(
    `${cardId}.recommendedCompositions === undefined (universal)`,
    def.recommendedCompositions,
    undefined,
  );
}

// ════════════════════════════════════════════════════════════════
// Section 3 — CSS_ANIMATION_OPTIONS propagates the field
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 3: CSS_ANIMATION_OPTIONS still propagates field ──");

{
  const opt = CSS_ANIMATION_OPTIONS.find((o) => o.id === "anchored_statbadge");
  assertEq(
    "CSS_ANIMATION_OPTIONS['anchored_statbadge'].recommendedCompositions === ['anchored_overlay']",
    opt?.recommendedCompositions,
    ["anchored_overlay"],
  );
}

// ════════════════════════════════════════════════════════════════
// Section 4 — Schema-level: interface declares the field
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 4: renderTypes.ts declares the field ─────────────");

assertContains(
  "renderTypes.ts: interface declares recommendedCompositions",
  renderTypesSource,
  "recommendedCompositions?: ReadonlyArray<Composition>",
);
// Sanity — the cssAnimationLibrary source still references the
// field name. Catches accidental renames in future phases.
assertContains(
  "cssAnimationLibrary.ts: references 'recommendedCompositions'",
  cssAnimationLibrarySource,
  "recommendedCompositions",
);

// ════════════════════════════════════════════════════════════════
// Section 5 — RENDERER_VERSION still 8 (stable since v0.29.0i)
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 5: RENDERER_VERSION === 8 ────────────────────────");

const rendererModule = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);
assertEq("RENDERER_VERSION === 8", rendererModule.RENDERER_VERSION, 8);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n──────────────────────────────────────────────────────────────\n${passes} passed, ${failures} failed\n`,
);
if (failures > 0) process.exit(1);
