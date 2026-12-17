// tests/v28_0gAssetsStepVisibility.smoke.mjs
//
// v0.28.0g — AssetsStep visibility:
//   - Inline PolaroidImageEditor for anchored_polaroid scenes (no
//     more StoryboardStep round-trip just to drop the photo in).
//   - MasterOnlySceneSuggestion with one-click +AI image / +Stock
//     image / +AI video / +Stock video buttons on master-only
//     scenes (composition solo|lower_third + primary master_video +
//     no secondary).
//   - addAssetSlot store action wires the click → flips composition
//     to pip_top_right + sets pane kind + seeds heuristic prompt.
//
// Verifies (substring + structure):
//   - AssetsStep imports PolaroidImageEditor and MasterOnlySceneSuggestion
//   - AssetsStep PaneRenderer dispatches anchored_polaroid → editor
//   - AssetsStep wraps the polaroid onChange to merge into
//     cssAnimationProps (preserves siblings)
//   - SceneAssetsCard accepts onAddSlot prop
//   - SceneAssetsCard renders MasterOnlySceneSuggestion only when
//     composition is master-only AND primary is master_video AND no
//     secondary
//   - MasterOnlySceneSuggestion has 4 buttons mapped to the 4 kinds
//   - piece store interface declares addAssetSlot
//   - piece store implementation: flips composition for solo/
//     lower_third, sets vs.kind, seeds heuristic prompt with
//     imagePromptSource = "heuristic" (or videoPromptSource, etc.)
//   - piece store: stock_image / stock_video collapse to "stock"
//     dispatch when calling buildPromptForSlot
//
// Run: tsx tests/v28_0gAssetsStepVisibility.smoke.mjs

import { readFileSync, existsSync } from "node:fs";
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

// ── MasterOnlySceneSuggestion exists and is well-formed ─────────
const mosPath = join(
  repoRoot,
  "apps/web/src/components/ui/MasterOnlySceneSuggestion.tsx",
);
if (!existsSync(mosPath)) {
  fail("MasterOnlySceneSuggestion.tsx exists");
} else {
  pass("MasterOnlySceneSuggestion.tsx exists");
  const mosSrc = readFileSync(mosPath, "utf8");
  assertContains(
    "MasterOnlySceneSuggestion: exports component",
    mosSrc,
    "export function MasterOnlySceneSuggestion",
  );
  // 4 button kinds.
  assertContains(
    "MasterOnlySceneSuggestion: ai_image button",
    mosSrc,
    'kind: "ai_image"',
  );
  assertContains(
    "MasterOnlySceneSuggestion: stock_image button",
    mosSrc,
    'kind: "stock_image"',
  );
  assertContains(
    "MasterOnlySceneSuggestion: ai_video button",
    mosSrc,
    'kind: "ai_video"',
  );
  assertContains(
    "MasterOnlySceneSuggestion: stock_video button",
    mosSrc,
    'kind: "stock_video"',
  );
  // 4 labels.
  assertContains(
    "MasterOnlySceneSuggestion: + AI image label",
    mosSrc,
    "+ AI image",
  );
  assertContains(
    "MasterOnlySceneSuggestion: + Stock image label",
    mosSrc,
    "+ Stock image",
  );
  assertContains(
    "MasterOnlySceneSuggestion: + AI video label",
    mosSrc,
    "+ AI video",
  );
  assertContains(
    "MasterOnlySceneSuggestion: + Stock video label",
    mosSrc,
    "+ Stock video",
  );
  // testid for runtime selectors.
  assertContains(
    "MasterOnlySceneSuggestion: data-testid present",
    mosSrc,
    'data-testid="master-only-suggestion"',
  );
  // BUTTONS array maps onClick to onAdd(scene.id, b.kind).
  assertContains(
    "MasterOnlySceneSuggestion: dispatches onAdd with scene id + kind",
    mosSrc,
    "onAdd(scene.id, b.kind)",
  );
}

// ── AssetsStep wiring ──────────────────────────────────────────
const stepSrc = readFileSync(
  join(repoRoot, "apps/web/src/steps/AssetsStep.tsx"),
  "utf8",
);
assertContains(
  "AssetsStep: imports PolaroidImageEditor",
  stepSrc,
  'from "../components/ui/PolaroidImageEditor.tsx"',
);
assertContains(
  "AssetsStep: imports MasterOnlySceneSuggestion",
  stepSrc,
  'from "../components/ui/MasterOnlySceneSuggestion.tsx"',
);
assertContains(
  "AssetsStep: hooks addAssetSlot from store",
  stepSrc,
  "s.addAssetSlot",
);
assertContains(
  "AssetsStep: passes onAddSlot to SceneAssetsCard",
  stepSrc,
  "onAddSlot={addAssetSlot}",
);
// Renderer dispatch.
assertContains(
  "AssetsStep: dispatches anchored_polaroid case",
  stepSrc,
  'id === "anchored_polaroid"',
);
assertContains(
  "AssetsStep: anchored_polaroid renders PolaroidImageEditor",
  stepSrc,
  "<PolaroidImageEditor",
);
assertContains(
  "AssetsStep: polaroid onChange merges into cssAnimationProps",
  stepSrc,
  "onPatch({ cssAnimationProps: next });",
);
assertContains(
  "AssetsStep: polaroid onChange deletes image when undefined",
  stepSrc,
  "delete next.image",
);
// Suggestion gating.
assertContains(
  "AssetsStep: suggestion gated by composition solo|lower_third",
  stepSrc,
  'composition === "solo" || composition === "lower_third"',
);
assertContains(
  "AssetsStep: suggestion gated by primary master_video",
  stepSrc,
  'scene.primary?.kind === "master_video"',
);
assertContains(
  "AssetsStep: suggestion gated by no secondary",
  stepSrc,
  '!scene.secondary || scene.secondary.kind === "none"',
);
assertContains(
  "AssetsStep: suggestion onAdd targets secondary slot",
  stepSrc,
  'onAddSlot(sceneId, "secondary", kind)',
);

// ── piece store: addAssetSlot interface + impl ──────────────────
const storeSrc = readFileSync(
  join(repoRoot, "apps/web/src/store/piece.ts"),
  "utf8",
);
assertContains(
  "piece store interface declares addAssetSlot",
  storeSrc,
  "addAssetSlot: (",
);
assertContains(
  "piece store implementation: addAssetSlot present",
  storeSrc,
  "addAssetSlot: (sceneId, paneSlot, kind) =>",
);
assertContains(
  "piece store: imports buildPromptForSlot",
  storeSrc,
  "buildPromptForSlot",
);
assertContains(
  "piece store: addAssetSlot flips solo composition",
  storeSrc,
  'sc.composition === "solo"',
);
assertContains(
  "piece store: addAssetSlot flips lower_third composition",
  storeSrc,
  'sc.composition === "lower_third"',
);
assertContains(
  "piece store: addAssetSlot writes pip_top_right",
  storeSrc,
  '"pip_top_right"',
);
assertContains(
  "piece store: addAssetSlot writes imagePrompt for ai_image",
  storeSrc,
  'kind === "ai_image"',
);
assertContains(
  "piece store: addAssetSlot writes videoPrompt for ai_video",
  storeSrc,
  'kind === "ai_video"',
);
assertContains(
  "piece store: addAssetSlot writes stockSearchQuery for stock_*",
  storeSrc,
  "stockSearchQuery",
);
assertContains(
  "piece store: addAssetSlot stamps heuristic source",
  storeSrc,
  '"heuristic"',
);
assertContains(
  "piece store: addAssetSlot collapses stock_* to 'stock' for dispatch",
  storeSrc,
  '"stock"',
);

// ── Sanity: the existing PolaroidImageEditor still expects the
//    same props the AssetsStep dispatch passes ──────────────────
const polaroidSrc = readFileSync(
  join(
    repoRoot,
    "apps/web/src/components/ui/PolaroidImageEditor.tsx",
  ),
  "utf8",
);
assertContains(
  "PolaroidImageEditor: still accepts sceneId + currentValue + onChange",
  polaroidSrc,
  "sceneId,\n  currentValue,\n  onChange,",
);
assertContains(
  "PolaroidImageEditor: still accepts imagePrompt + imagePromptSource",
  polaroidSrc,
  "imagePrompt?: string;",
);

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures > 0 ? 1 : 0);
