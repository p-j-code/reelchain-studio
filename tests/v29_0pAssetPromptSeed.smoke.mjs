// tests/v29_0pAssetPromptSeed.smoke.mjs
//
// v0.29.0p — Asset-pane missing-state and prompt-seed fix.
//
// User-reported issue: "i see i have AI/Stock image and video but in
// assets it not showing missing and there is not prompt for
// generating this assets lets scan and fix this issue."
//
// Root cause was a two-part hole in the asset flow:
//
//   1. STORE: patchScenePane (the entry point for the kind picker
//      in SceneCard's PaneControls) did a plain spread merge on
//      kind change. So flipping a pane to ai_image / stock_image /
//      ai_video / stock_video left imagePrompt / videoPrompt /
//      stockSearchQuery empty — only addAssetSlot (the master-only-
//      scene affordance) was seeding heuristic prompts.
//
//   2. UI: PaneAssetUpload's empty state had only a low-key dashed
//      drop zone (no visible "missing" warning) AND its "Or generate
//      externally" prompt block was gated on the persisted promptText
//      being non-empty, so it silently disappeared whenever the
//      store path didn't seed a prompt.
//
// What this smoke test locks in:
//
//   Section 1: Store fix — patchScenePane seeds heuristic prompts.
//     a. Imports buildPromptForSlot (was already imported by
//        addAssetSlot; smoke pins it).
//     b. patchScenePane calls buildPromptForSlot and writes
//        imagePrompt / videoPrompt / stockSearchQuery on kind
//        flips to the four asset kinds.
//     c. *Source = "heuristic" stamped for each path.
//     d. stock_image / stock_video collapse to "stock" dispatch
//        (mirrors addAssetSlot's contract).
//     e. Existing prompts are preserved across kind toggles
//        (the !next.imagePrompt / !next.videoPrompt /
//        !next.stockSearchQuery guards).
//
//   Section 2: UI fix — PaneAssetUpload empty state.
//     a. Imports buildPromptForSlot.
//     b. Computes effectivePromptText with runtime fallback.
//     c. Empty state shows "⚠ Missing asset" header.
//     d. Prompt block is gated on effectivePromptText (not
//        promptText), so the runtime fallback renders too.
//     e. <pre> displays effectivePromptText (was: promptText).
//     f. handleCopyPrompt copies effectivePromptText.
//
//   Section 3: Regression guards.
//     a. addAssetSlot is unchanged — its existing seeding contract
//        is unaffected by the patchScenePane addition.
//     b. PaneAssetUpload's filled-state branch (asset uploaded)
//        is structurally unchanged.
//     c. Skipped-state branch unchanged.
//
//   Section 4: Version pin.
//     a. package.json version starts with "0.29.0-p".
//
// Run: tsx tests/v29_0pAssetPromptSeed.smoke.mjs

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let passes = 0;
let failures = 0;
function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}
function check(name, cond, detail = "") {
  if (cond) pass(name);
  else fail(`${name}${detail ? " — " + detail : ""}`);
}
function assertContains(name, str, needle) {
  check(name, typeof str === "string" && str.includes(needle));
}
function assertMatches(name, str, regex) {
  check(name, typeof str === "string" && regex.test(str));
}

// ── Section 1: Store fix — patchScenePane seeds heuristic prompts ──

const storePath = join(repoRoot, "apps/web/src/store/piece.ts");
check("piece store exists", existsSync(storePath));
const storeSrc = readFileSync(storePath, "utf8");

// 1a. buildPromptForSlot is imported (was already imported pre-v0.29.0p
//     for addAssetSlot; this pins that the import isn't dropped).
assertContains(
  "1a. piece store imports buildPromptForSlot",
  storeSrc,
  "buildPromptForSlot",
);

// Locate the patchScenePane action body so subsequent assertions are
// scoped to it (don't accidentally pick up the addAssetSlot copy of
// these strings, OR the interface declaration up top — patchScenePane
// is declared on the StoreActions interface AND implemented in the
// create() factory, so naive substring search hits the interface
// first which is empty of the seeding logic).
//
// The implementation lives at 8-space indent inside the create()
// callback — the interface lives at 2-space indent on the StoreActions
// interface. Anchor on the deeper indent.
const patchSceneStart = storeSrc.indexOf(
  "        patchScenePane: (\n          sceneId: string,",
);
check(
  "patchScenePane implementation body found in store",
  patchSceneStart !== -1,
);
const applyCompositionStart = storeSrc.indexOf(
  "applyCompositionPlan: (plan: CompositionPlanEntry[]) =>",
  patchSceneStart,
);
check(
  "applyCompositionPlan boundary found (for scoping patchScenePane body)",
  applyCompositionStart !== -1,
);
const patchSceneBody = storeSrc.slice(patchSceneStart, applyCompositionStart);

// 1b. patchScenePane seeds via buildPromptForSlot.
assertContains(
  "1b. patchScenePane calls buildPromptForSlot",
  patchSceneBody,
  "buildPromptForSlot",
);

// 1b. patchScenePane writes imagePrompt / videoPrompt / stockSearchQuery.
assertContains(
  "1b. patchScenePane writes next.imagePrompt for ai_image",
  patchSceneBody,
  "next.imagePrompt =",
);
assertContains(
  "1b. patchScenePane writes next.videoPrompt for ai_video",
  patchSceneBody,
  "next.videoPrompt =",
);
assertContains(
  "1b. patchScenePane writes next.stockSearchQuery for stock_*",
  patchSceneBody,
  "next.stockSearchQuery =",
);

// 1c. *Source = "heuristic" is stamped.
assertContains(
  "1c. patchScenePane stamps imagePromptSource = heuristic",
  patchSceneBody,
  'next.imagePromptSource = "heuristic"',
);
assertContains(
  "1c. patchScenePane stamps videoPromptSource = heuristic",
  patchSceneBody,
  'next.videoPromptSource = "heuristic"',
);
assertContains(
  "1c. patchScenePane stamps stockSearchQuerySource = heuristic",
  patchSceneBody,
  'next.stockSearchQuerySource = "heuristic"',
);

// 1d. stock_image / stock_video collapse to "stock" for dispatch.
assertMatches(
  "1d. patchScenePane collapses stock_* to 'stock' for buildPromptForSlot dispatch",
  patchSceneBody,
  /patch\.kind\s*===\s*"stock_image"[\s\S]{0,200}?patch\.kind\s*===\s*"stock_video"[\s\S]{0,200}?"stock"/,
);

// 1e. Existing prompt is preserved on toggles — guard with !next.*Prompt.
assertContains(
  "1e. patchScenePane guards seed with !next.imagePrompt",
  patchSceneBody,
  "!next.imagePrompt",
);
assertContains(
  "1e. patchScenePane guards seed with !next.videoPrompt",
  patchSceneBody,
  "!next.videoPrompt",
);
assertContains(
  "1e. patchScenePane guards seed with !next.stockSearchQuery",
  patchSceneBody,
  "!next.stockSearchQuery",
);

// Profile is read once (hoisted out of scenes.map).
assertContains(
  "1f. patchScenePane reads profile via useProfileStore.getState",
  patchSceneBody,
  "useProfileStore.getState().profile",
);

// All four asset kinds are matched in the seed gate.
for (const kind of ["ai_image", "ai_video", "stock_image", "stock_video"]) {
  assertContains(
    `1g. patchScenePane gate matches kind "${kind}"`,
    patchSceneBody,
    `patch.kind === "${kind}"`,
  );
}

// ── Section 2: UI fix — PaneAssetUpload empty state ─────────────────

const uiPath = join(
  repoRoot,
  "apps/web/src/components/ui/PaneAssetUpload.tsx",
);
check("PaneAssetUpload exists", existsSync(uiPath));
const uiSrc = readFileSync(uiPath, "utf8");

// 2a. buildPromptForSlot is imported.
assertContains(
  "2a. PaneAssetUpload imports buildPromptForSlot",
  uiSrc,
  "buildPromptForSlot",
);

// 2b. effectivePromptText computed with runtime fallback.
assertContains(
  "2b. PaneAssetUpload declares effectivePromptText",
  uiSrc,
  "effectivePromptText",
);
assertContains(
  "2b. PaneAssetUpload declares fallbackHeuristicPrompt",
  uiSrc,
  "fallbackHeuristicPrompt",
);
// Fallback chain: persisted promptText OR fallback.
assertMatches(
  "2b. effectivePromptText = promptText || fallbackHeuristicPrompt",
  uiSrc,
  /effectivePromptText\s*=\s*promptText\s*\|\|\s*fallbackHeuristicPrompt/,
);

// 2c. "⚠ Missing asset" header in empty state.
assertContains(
  "2c. PaneAssetUpload shows ⚠ Missing asset header in empty state",
  uiSrc,
  "⚠ Missing asset",
);
// The header should sit above the drop zone — the warning's wrapper
// uses the established amber-600 / amber-100 / amber-900 palette.
// (Note: in source order the className amber-* appears BEFORE the
// "⚠ Missing asset" text since the className wraps the span.)
assertMatches(
  "2c. Missing asset header uses amber palette",
  uiSrc,
  /amber-600[\s\S]{0,200}amber-100[\s\S]{0,200}amber-900[\s\S]{0,400}⚠ Missing asset/,
);

// 2d. Prompt block gated on effectivePromptText (not promptText).
assertMatches(
  "2d. Prompt block gated on {effectivePromptText ? ...}",
  uiSrc,
  /\{effectivePromptText\s*\?\s*\(/,
);

// 2e. <pre> renders effectivePromptText.
assertMatches(
  "2e. <pre> renders {effectivePromptText}",
  uiSrc,
  /<pre[^>]*>[\s\S]{0,200}\{effectivePromptText\}/,
);

// 2f. handleCopyPrompt copies effectivePromptText.
assertMatches(
  "2f. handleCopyPrompt early-return on !effectivePromptText",
  uiSrc,
  /handleCopyPrompt[\s\S]{0,400}!effectivePromptText/,
);
assertMatches(
  "2f. handleCopyPrompt calls copyToClipboard(effectivePromptText)",
  uiSrc,
  /copyToClipboard\(effectivePromptText\)/,
);

// isFallback flag exists (drives badge tooltip nuance).
assertContains(
  "2g. isFallback flag declared",
  uiSrc,
  "isFallback",
);

// The fallback path branches on the four asset kinds (defensive).
for (const kind of ["ai_image", "ai_video", "stock_image", "stock_video"]) {
  assertContains(
    `2h. fallback path recognizes vs.kind "${kind}"`,
    uiSrc,
    `vs.kind !== "${kind}"`,
  );
}

// ── Section 3: Regression guards ────────────────────────────────────

// 3a. addAssetSlot still present and unchanged in shape.
assertContains(
  "3a. addAssetSlot still present in store",
  storeSrc,
  "addAssetSlot: (sceneId, paneSlot, kind) =>",
);
// addAssetSlot still seeds the same way (not collapsed away accidentally).
assertContains(
  "3a. addAssetSlot still seeds via buildPromptForSlot",
  storeSrc,
  "const heuristicPrompt = buildPromptForSlot(",
);

// 3b. Filled state still preserved (file uploaded → preview + Replace/Remove).
assertMatches(
  "3b. PaneAssetUpload filled state still has Replace + Remove buttons",
  uiSrc,
  /Replace[\s\S]{0,400}Remove/,
);

// 3c. Skipped state still preserved.
assertContains(
  "3c. PaneAssetUpload skipped state still has Undo skip",
  uiSrc,
  "Undo skip",
);

// 3d. PaneAssetUpload still reads vs.imagePrompt / vs.videoPrompt /
//     vs.stockSearchQuery for promptText (the fallback only kicks in
//     when those are absent).
assertContains(
  "3d. promptText still reads persisted prompts",
  uiSrc,
  "vs.imagePrompt ?? vs.videoPrompt ?? vs.stockSearchQuery ?? \"\"",
);

// 3e. The provenance badge logic (AI-tuned / stale / Default) is
//     preserved.
for (const label of ["✨ AI-tuned", "⚠ Re-record changed this scene", "Default"]) {
  assertContains(
    `3e. PaneAssetUpload still renders provenance badge "${label}"`,
    uiSrc,
    label,
  );
}

// 3f. The orphan drop path is unchanged (Phase-5 contract).
assertContains(
  "3f. PaneAssetUpload still has orphan drop helpers (applyOrphanDrop)",
  uiSrc,
  "applyOrphanDrop",
);

// ── Section 4: Version pin ──────────────────────────────────────────

const pkgSrc = readFileSync(join(repoRoot, "package.json"), "utf8");
const pkg = JSON.parse(pkgSrc);
// v0.29.0q widened this to accept any v0.29.0-{letter} ≥ p, since
// successor phases (q, r, …) carry the v0.29.0p contract forward
// and shouldn't trip this regression test on version alone.
// v0.31.0a — widened again for v0.30/v0.31+ phases. Same rationale.
check(
  '4a. package.json version is v0.29.0-{letter} ≥ p (or later phase)',
  typeof pkg.version === "string"
    && /^0\.(29\.0-[p-z]|29\.\d+|[3-9]\d?\.\d+(?:-[a-z]+)?)$/.test(pkg.version),
);

// ── Summary ─────────────────────────────────────────────────────────
console.log("\n──────────── Summary ────────────");
console.log(`Total assertions: ${passes + failures}`);
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
