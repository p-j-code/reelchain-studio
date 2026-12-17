// tests/v29_0kCategoryGroupingAndConfig.smoke.mjs
//
// v0.29.0k — Collapsible card groups + user-managed visibility
// config.
//
// Replaces v0.29.0j's composition-gate filter with categorical
// grouping (4 collapsible <details> sections per
// CssAnimationDef["category"]) and adds a Zustand-persisted
// hide list (useCardSettingsStore) plus a
// CardVisibilityModal for managing it.
//
// Sections:
//   1. `category` field present on every card with a valid value (24)
//   2. CATEGORY_LABELS exports the 4 expected labels             (5)
//   3. SceneCard imports useCardSettingsStore + filter applies
//      hide gate                                                 (3)
//   4. SceneCard renders one <details> per category, no flat grid (4)
//   5. v0.29.0j composition gate is gone from SceneCard          (4)
//   6. useCardSettingsStore exposes hide/show/isHidden/reset     (5)
//   7. Store persist key === reelchain.cardSettings.v1           (1)
//   8. cardCategoryUiState helper exports + storage key          (4)
//   9. CardVisibilityModal source: imports + checkbox + store
//      action calls                                              (5)
//  10. RENDERER_VERSION still 8                                  (1)
//  11. Bonus — package.json version + sanity                     (1)
//
// Total: ~37 assertions.
//
// Run with: tsx tests/v29_0kCategoryGroupingAndConfig.smoke.mjs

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
    fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: should NOT contain ${JSON.stringify(needle)}`);
}

// ════════════════════════════════════════════════════════════════
// Module + source reads
// ════════════════════════════════════════════════════════════════

const sharedModule = await import("../packages/shared/src/index.ts");
const { CSS_ANIMATION_LIBRARY, CSS_ANIMATION_OPTIONS, CATEGORY_LABELS } =
  sharedModule;

const sceneCardSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);
const renderTypesSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/renderTypes.ts"),
  "utf8",
);
const cardSettingsSource = readFileSync(
  join(repoRoot, "apps/web/src/store/cardSettings.ts"),
  "utf8",
);
const categoryUiSource = readFileSync(
  join(repoRoot, "apps/web/src/lib/cardCategoryUiState.ts"),
  "utf8",
);
const modalSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/CardVisibilityModal.tsx"),
  "utf8",
);
const rootPackageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// ════════════════════════════════════════════════════════════════
// Section 1 — category field on every card with a valid value
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 1: every card declares a valid category ──────────");

const VALID_CATEGORIES = new Set([
  "general",
  "anchored",
  "cookbook",
  "legacy",
]);

const EXPECTED_CATEGORIES = {
  // general (7)
  "data-reveal": "general",
  "enumeration": "general",
  "comparison-chips": "general",
  "solution-card": "general",
  "alert-banner": "general",
  "stamp-reveal": "general",
  "pull-quote": "general",
  // anchored (8)
  "anchored_statbadge": "anchored",
  "anchored_sticker": "anchored",
  "anchored_stamp": "anchored",
  "anchored_infocard": "anchored",
  "anchored_polaroid": "anchored",
  "anchored_miniphone": "anchored",
  "anchored_coinstack": "anchored",
  "anchored_scroll": "anchored",
  // cookbook (4)
  "bigstat-takeover": "cookbook",
  "stamp-verdict": "cookbook",
  "bottom-panel-math": "cookbook",
  "bottom-panel-bullets": "cookbook",
  // legacy (4)
  "numbered-list": "legacy",
  "bill-card": "legacy",
  "caption-card-bg": "legacy",
  "letterbox-text-bg": "legacy",
};

for (const [id, expectedCat] of Object.entries(EXPECTED_CATEGORIES)) {
  const def = CSS_ANIMATION_LIBRARY[id];
  if (!def) {
    fail(`CSS_ANIMATION_LIBRARY missing card '${id}'`);
    continue;
  }
  if (!VALID_CATEGORIES.has(def.category)) {
    fail(`${id}.category invalid: '${def.category}'`);
    continue;
  }
  assertEq(`${id}.category === '${expectedCat}'`, def.category, expectedCat);
}

// Sanity — every card in the registry has a category (no
// "uncategorized" cards slipping through). The plan declares
// `category` as a required field; this enforces it at runtime.
{
  const missing = Object.values(CSS_ANIMATION_LIBRARY).filter(
    (def) => !VALID_CATEGORIES.has(def.category),
  );
  assertEq(
    `every card in CSS_ANIMATION_LIBRARY has a valid category (missing=${missing.length})`,
    missing.length,
    0,
  );
}

// ════════════════════════════════════════════════════════════════
// Section 2 — CATEGORY_LABELS exports the 4 expected labels
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 2: CATEGORY_LABELS exports 4 labels ──────────────");

assertEq("CATEGORY_LABELS.general === 'General'", CATEGORY_LABELS.general, "General");
assertEq(
  "CATEGORY_LABELS.anchored === 'Anchored overlays'",
  CATEGORY_LABELS.anchored,
  "Anchored overlays",
);
assertEq(
  "CATEGORY_LABELS.cookbook === 'Cookbook (v29)'",
  CATEGORY_LABELS.cookbook,
  "Cookbook (v29)",
);
assertEq(
  "CATEGORY_LABELS.legacy === 'Legacy (v26)'",
  CATEGORY_LABELS.legacy,
  "Legacy (v26)",
);
// And exactly 4 keys (no extras).
assertEq(
  "CATEGORY_LABELS has exactly 4 keys",
  Object.keys(CATEGORY_LABELS).length,
  4,
);

// ════════════════════════════════════════════════════════════════
// Section 3 — SceneCard imports the store + applies hide gate
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 3: SceneCard wires the user-hide gate ────────────");

assertContains(
  "SceneCard.tsx: imports useCardSettingsStore",
  sceneCardSource,
  'from "../../store/cardSettings.ts"',
);
assertContains(
  "SceneCard.tsx: subscribes to hiddenCardIds",
  sceneCardSource,
  "useCardSettingsStore((s) => s.hiddenCardIds)",
);
assertContains(
  "SceneCard.tsx: filter consults hiddenCardIds.includes(opt.id)",
  sceneCardSource,
  "hiddenCardIds.includes(opt.id)",
);

// ════════════════════════════════════════════════════════════════
// Section 4 — SceneCard renders one <details> per category
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 4: collapsible <details> groups per category ─────");

assertContains(
  "SceneCard.tsx: declares CATEGORY_ORDER array",
  sceneCardSource,
  "CATEGORY_ORDER",
);
assertContains(
  "SceneCard.tsx: imports CATEGORY_LABELS",
  sceneCardSource,
  "CATEGORY_LABELS",
);
assertContains(
  "SceneCard.tsx: renders <details> per category",
  sceneCardSource,
  "<details",
);
assertContains(
  "SceneCard.tsx: <details onToggle calls setCategoryOpen",
  sceneCardSource,
  "setCategoryOpen(cat",
);

// ════════════════════════════════════════════════════════════════
// Section 5 — v0.29.0j composition gate is gone
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 5: v0.29.0j composition filter removed ───────────");

assertNotContains(
  "SceneCard.tsx: setShowAllCompositions setter no longer called",
  sceneCardSource,
  "setShowAllCompositions(",
);
assertNotContains(
  "SceneCard.tsx: 'Show N more' toggle text removed",
  sceneCardSource,
  "Show {otherCompositions.length} more",
);
assertNotContains(
  "SceneCard.tsx: 'Designed for other compositions' divider removed",
  sceneCardSource,
  "Designed for other compositions",
);
assertNotContains(
  "SceneCard.tsx: composition-gate filter line removed",
  sceneCardSource,
  "opt.recommendedCompositions.includes(composition)",
);

// ════════════════════════════════════════════════════════════════
// Section 6 — useCardSettingsStore exposes the four actions
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 6: useCardSettingsStore actions present ──────────");

const { useCardSettingsStore } = await import(
  "../apps/web/src/store/cardSettings.ts"
);
{
  // Reset before assertions to avoid leakage from any persisted
  // localStorage in this Node process (jsdom sets one up; tsx in
  // node doesn't, but defensive reset is cheap).
  useCardSettingsStore.getState().reset();

  // hideCard / showCard / isHidden / reset shapes.
  assertEq(
    "useCardSettingsStore initial hiddenCardIds === []",
    useCardSettingsStore.getState().hiddenCardIds,
    [],
  );
  useCardSettingsStore.getState().hideCard("data-reveal");
  assertEq(
    "after hideCard('data-reveal') hiddenCardIds includes it",
    useCardSettingsStore.getState().hiddenCardIds,
    ["data-reveal"],
  );
  assertEq(
    "isHidden('data-reveal') === true",
    useCardSettingsStore.getState().isHidden("data-reveal"),
    true,
  );
  // hideCard idempotent — second call doesn't duplicate.
  useCardSettingsStore.getState().hideCard("data-reveal");
  assertEq(
    "hideCard idempotent (no duplicate)",
    useCardSettingsStore.getState().hiddenCardIds.length,
    1,
  );
  useCardSettingsStore.getState().showCard("data-reveal");
  assertEq(
    "after showCard hiddenCardIds === []",
    useCardSettingsStore.getState().hiddenCardIds,
    [],
  );
}

// ════════════════════════════════════════════════════════════════
// Section 7 — Persist key
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 7: persist key === reelchain.cardSettings.v1 ─────");

assertContains(
  "cardSettings.ts: persist name 'reelchain.cardSettings.v1'",
  cardSettingsSource,
  '"reelchain.cardSettings.v1"',
);

// ════════════════════════════════════════════════════════════════
// Section 8 — cardCategoryUiState helper
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 8: cardCategoryUiState helper exports ────────────");

assertContains(
  "cardCategoryUiState.ts: exports isCategoryOpen",
  categoryUiSource,
  "export function isCategoryOpen",
);
assertContains(
  "cardCategoryUiState.ts: exports setCategoryOpen",
  categoryUiSource,
  "export function setCategoryOpen",
);
assertContains(
  "cardCategoryUiState.ts: storage key 'reelchain.cardCategoryOpen.v1'",
  categoryUiSource,
  '"reelchain.cardCategoryOpen.v1"',
);
// Sanity — default state has all 4 categories open by default
// (matches spec "Default state: all expanded").
assertContains(
  "cardCategoryUiState.ts: DEFAULT has general: true",
  categoryUiSource,
  "general: true",
);

// ════════════════════════════════════════════════════════════════
// Section 9 — CardVisibilityModal source shape
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 9: CardVisibilityModal wired correctly ───────────");

assertContains(
  "CardVisibilityModal.tsx: imports CSS_ANIMATION_OPTIONS",
  modalSource,
  "CSS_ANIMATION_OPTIONS",
);
assertContains(
  "CardVisibilityModal.tsx: imports CATEGORY_LABELS",
  modalSource,
  "CATEGORY_LABELS",
);
assertContains(
  "CardVisibilityModal.tsx: renders <input type=\"checkbox\">",
  modalSource,
  'type="checkbox"',
);
assertContains(
  "CardVisibilityModal.tsx: calls hideCard from store",
  modalSource,
  "hideCard(opt.id)",
);
assertContains(
  "CardVisibilityModal.tsx: calls showCard from store",
  modalSource,
  "showCard(opt.id)",
);

// ════════════════════════════════════════════════════════════════
// Section 10 — RENDERER_VERSION still 8 (no renderer change)
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 10: RENDERER_VERSION === 8 ───────────────────────");

const rendererModule = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);
assertEq("RENDERER_VERSION === 8", rendererModule.RENDERER_VERSION, 8);

// ════════════════════════════════════════════════════════════════
// Bonus — package.json carries 0.29.0-k (or later phase letter)
// ════════════════════════════════════════════════════════════════

console.log("\n── Bonus: package.json version ──────────────────────────────");

// v0.29.0l widened: the original 0k pin was strict equality on
// "0.29.0-k". Each subsequent v0.29.0-* phase loosens the previous
// phase's version pin (mirrors the v0.29.0j → v0.29.0k widening
// of the v0.29.0i pin, which mirrored the earlier
// RENDERER_VERSION `=== 7` → `>= 7` precedent). The meaningful
// invariant for this smoke is "we're somewhere in the 0.29.0-*
// line"; the exact phase letter belongs to that phase's own smoke.
// v0.31.0a — widened from `startsWith("0.29.0-")` to also accept
// later 0.X.Y phases. The k-phase invariant ("category grouping
// landed") is true for any version >= 0.29.0-k.
{
  const v = rootPackageJson.version;
  const VER_OK = /^0\.(29\.0-[k-z]|29\.\d+|[3-9]\d?\.\d+(?:-[a-z]+)?)$/;
  if (typeof v === "string" && VER_OK.test(v)) {
    pass(`package.json: version is >= 0.29.0-k (got '${v}')`);
  } else {
    fail(`package.json: version expected >= 0.29.0-k, got ${JSON.stringify(v)}`);
  }
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n──────────────────────────────────────────────────────────────\n${passes} passed, ${failures} failed\n`,
);
if (failures > 0) process.exit(1);
