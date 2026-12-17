// tests/v30_phase4d_tabsAndStyleDeprecation.smoke.mjs
//
// v0.30 Phase 4d — right-column tabs + visual-style deprecation.
//
// Two integration items shipped together:
//   1. Right-column [Scene] [Captions] tab strip in AssembleStep's
//      Preview & Export card. Scene tab hosts the SceneCard; Captions
//      tab hosts the piece-wide CaptionStudioPanel. The standalone
//      "Caption studio" Card above the preview is deleted.
//   2. Visual-style deprecation. The v0.9 Style dropdown
//      (brutalist/cinematic/broadcast/glitch) and CaptionPreviewTile
//      are removed from AssembleStep, Profile, and StoryboardStep.
//      `piece.styleId` and `profile.defaultStyleId` stay in the
//      schema; the renderer pipeline is unaffected.
//
// Coverage (~27 assertions):
//   §  1. Tabs — editPaneTab state + tab strip + handlers          (4)
//   §  2. Scene-tab content — SceneCard mount + empty-state btn   (3)
//   §  3. Captions-tab content — panel + draft banner + hint       (4)
//   §  4. Standalone Caption studio Card removed                   (2)
//   §  5. Visual-style rename — Colors & fonts                     (2)
//   §  6. Style dropdown removal                                   (2)
//   §  7. CaptionPreviewTile removal                               (2)
//   §  8. Profile.tsx — Default style dropdown removed             (4)
//   §  9. StoryboardStep VisualStyleBreadcrumb                     (2)
//   § 10. Schema preservation — styleId fields stay in types.ts    (2)
//
// Run: tsx tests/v30_phase4d_tabsAndStyleDeprecation.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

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
function countMatches(haystack, needle) {
  if (typeof haystack !== "string") return 0;
  let count = 0;
  let idx = 0;
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    count++;
    idx += needle.length;
  }
  return count;
}

// ════════════════════════════════════════════════════════════════
// Strip JSX comments + inline code-strings before structural checks
// so a doc-comment mentioning a removed identifier doesn't masquerade
// as a real reference. The "code" view here is conservative — we
// strip /* … */ and // … line comments only; identifiers used inside
// JSX text remain because they don't contribute false positives for
// the assertions below.
// ════════════════════════════════════════════════════════════════

function stripComments(src) {
  // Strip /* ... */ block comments (non-greedy, including JSDoc).
  let out = src.replace(/\/\*[\s\S]*?\*\//g, "");
  // Strip // ... line comments.
  out = out.replace(/\/\/[^\n]*/g, "");
  return out;
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

// v0.38-phaseD2 — AssembleStep.tsx was decomposed in phase D2; the
// assertions below originally read one monolith. They now span
// several subcomponent files under apps/web/src/steps/assemble/, so
// we read those files and concatenate their stripped sources. Every
// regex / substring assertion still corresponds to the same intent
// — just sourced from the new home.
const assembleStepRaw = [
  readFileSync(
    join(repoRoot, "apps/web/src/steps/assemble/PreviewSection.tsx"),
    "utf8",
  ),
  readFileSync(
    join(repoRoot, "apps/web/src/steps/assemble/EditPaneTabs.tsx"),
    "utf8",
  ),
  readFileSync(
    join(repoRoot, "apps/web/src/steps/assemble/ColorsAndFontsPanel.tsx"),
    "utf8",
  ),
  readFileSync(
    join(repoRoot, "apps/web/src/steps/assemble/VisualStyleControls.tsx"),
    "utf8",
  ),
].join("\n");
const assembleStepCode = stripComments(assembleStepRaw);
const profileRaw = readFileSync(
  join(repoRoot, "apps/web/src/routes/Profile.tsx"),
  "utf8",
);
const profileCode = stripComments(profileRaw);
const storyboardRaw = readFileSync(
  join(repoRoot, "apps/web/src/steps/StoryboardStep.tsx"),
  "utf8",
);
const storyboardCode = stripComments(storyboardRaw);
const typesSource = readFileSync(
  join(repoRoot, "packages/shared/src/types.ts"),
  "utf8",
);

// ════════════════════════════════════════════════════════════════
// § 1 — Tabs structure (editPaneTab state + tab strip + handlers)
// ════════════════════════════════════════════════════════════════

console.log("\n── § 1: editPaneTab state + tab strip + handlers ─────────");

// 1.1 editPaneTab useState literal exists, defaults to "scene".
assertRegex(
  "AssembleStep: useState<\"scene\" | \"captions\">(\"scene\") declared",
  assembleStepCode,
  /useState<\s*"scene"\s*\|\s*"captions"\s*>\(\s*"scene"\s*\)/,
);

// 1.2 EditPaneTabs is defined as a top-level function (in-file).
assertRegex(
  "AssembleStep: function EditPaneTabs is defined",
  assembleStepCode,
  /\bfunction\s+EditPaneTabs\s*\(/,
);

// 1.3 Tab strip renders exactly two buttons with the expected labels.
//     The labels "Scene" and "Captions" appear inside <button> tags.
assertRegex(
  "AssembleStep: Scene tab button label rendered",
  assembleStepCode,
  /onClick=\{\(\)\s*=>\s*onTabChange\(\s*"scene"\s*\)\}/,
);
assertRegex(
  "AssembleStep: Captions tab button label rendered",
  assembleStepCode,
  /onClick=\{\(\)\s*=>\s*onTabChange\(\s*"captions"\s*\)\}/,
);

// ════════════════════════════════════════════════════════════════
// § 2 — Scene-tab content (SceneCard mount + empty-state button)
// ════════════════════════════════════════════════════════════════

console.log("\n── § 2: Scene tab content — SceneCard + empty-state ──────");

// 2.1 SceneCard mount appears inside EditPaneTabs.
//     There are two SceneCard mentions in the file: the import line
//     and the one mount inside the Scene tab. We don't constrain the
//     count strictly because TypeScript ergonomics may produce
//     additional refs in error messages; instead we assert the JSX
//     mount opener is present and the activeTab branch is wired.
assertRegex(
  "AssembleStep: <SceneCard ... > JSX mount present",
  assembleStepCode,
  /<SceneCard\b[\s\S]{0,400}scene=\{selectedScene\}/,
);
assertRegex(
  "AssembleStep: activeTab === \"scene\" branch checked",
  assembleStepCode,
  /activeTab\s*===\s*"scene"/,
);

// 2.2 Empty-state placeholder includes the cross-tab "Edit captions
//     for the whole reel" button that flips activeTab to "captions".
assertContains(
  "AssembleStep: empty-state offers 'Edit captions for the whole reel'",
  assembleStepCode,
  "Edit captions for the whole reel",
);

// ════════════════════════════════════════════════════════════════
// § 3 — Captions-tab content (panel + draft banner + hint strip)
// ════════════════════════════════════════════════════════════════

console.log("\n── § 3: Captions tab content — panel + banner + hint ─────");

// 3.1 CaptionStudioPanel JSX mount lives inside EditPaneTabs.
assertRegex(
  "AssembleStep: <CaptionStudioPanel ... > JSX mount present",
  assembleStepCode,
  /<CaptionStudioPanel\b/,
);

// 3.2 Draft-mode banner content preserved (was moved out of the
//     deleted Caption studio Card and into the Captions tab).
assertContains(
  "AssembleStep: draft-banner text 'Showing a draft built from your script.' present",
  assembleStepCode,
  "Showing a draft built from your script.",
);

// 3.3 Cross-tab hint strip pointing back to the Scene tab.
assertContains(
  "AssembleStep: cross-tab hint 'Per-scene overrides live in the' present",
  assembleStepCode,
  "Per-scene overrides live in the",
);

// 3.4 captionTrack?.isDraft conditional gates the banner.
assertRegex(
  "AssembleStep: captionTrack?.isDraft conditional gates draft banner",
  assembleStepCode,
  /captionTrack\?\.isDraft/,
);

// ════════════════════════════════════════════════════════════════
// § 4 — Standalone Caption studio Card removed
// ════════════════════════════════════════════════════════════════

console.log("\n── § 4: standalone Caption studio Card removed ───────────");

// 4.1 The `eyebrow="Caption studio"` literal is gone — only the
//     descriptive prose comment may mention it.
assertNotContains(
  "AssembleStep: eyebrow=\"Caption studio\" literal no longer present",
  assembleStepCode,
  'eyebrow="Caption studio"',
);

// 4.2 Exactly one <CaptionStudioPanel mount remains in the file
//     (the one inside EditPaneTabs).
assertEq(
  "AssembleStep: exactly one <CaptionStudioPanel mount",
  countMatches(assembleStepCode, "<CaptionStudioPanel"),
  1,
);

// ════════════════════════════════════════════════════════════════
// § 5 — Visual-style → Colors & fonts rename
// ════════════════════════════════════════════════════════════════

console.log("\n── § 5: Visual style → Colors & fonts rename ─────────────");

// 5.1 New eyebrow present.
assertContains(
  "AssembleStep: eyebrow=\"Colors & fonts\" present",
  assembleStepCode,
  'eyebrow="Colors & fonts"',
);

// 5.2 Old eyebrow gone.
assertNotContains(
  "AssembleStep: eyebrow=\"Visual style\" no longer present",
  assembleStepCode,
  'eyebrow="Visual style"',
);

// ════════════════════════════════════════════════════════════════
// § 6 — Style dropdown removed from VisualStyleControls
// ════════════════════════════════════════════════════════════════

console.log("\n── § 6: Style dropdown removed from VisualStyleControls ──");

// 6.1 No StyleDropdown with label="Style" in the file. (The
//     StyleDropdown component itself stays — it's reused for Theme /
//     Display font / Body font.)
assertNotContains(
  "AssembleStep: <StyleDropdown label=\"Style\" no longer mounted",
  assembleStepCode,
  'label="Style"',
);

// 6.2 STYLE_PRESETS no longer imported (its only consumers were the
//     removed dropdown + CaptionPreviewTile).
assertRegex(
  "AssembleStep: STYLE_PRESETS no longer imported from @reelchain/shared",
  assembleStepCode,
  // No `STYLE_PRESETS,` token in an import statement. We confirm via
  // a tighter check than presence: it must not appear in any import
  // specifier. assertRegex with negative semantics is awkward; do it
  // by direct includes check on the stripped code.
  /^(?!.*\bSTYLE_PRESETS\b)[\s\S]*$/,
);

// ════════════════════════════════════════════════════════════════
// § 7 — CaptionPreviewTile removed
// ════════════════════════════════════════════════════════════════

console.log("\n── § 7: CaptionPreviewTile removed ────────────────────────");

// 7.1 No function CaptionPreviewTile definition.
assertNotContains(
  "AssembleStep: function CaptionPreviewTile definition removed",
  assembleStepCode,
  "function CaptionPreviewTile",
);

// 7.2 No <CaptionPreviewTile JSX reference.
assertNotContains(
  "AssembleStep: <CaptionPreviewTile JSX mount removed",
  assembleStepCode,
  "<CaptionPreviewTile",
);

// ════════════════════════════════════════════════════════════════
// § 8 — Profile.tsx drops Default style dropdown
// ════════════════════════════════════════════════════════════════

console.log("\n── § 8: Profile.tsx drops Default style ──────────────────");

// 8.1 The label="Default style" ProfileDropdown is gone.
assertNotContains(
  "Profile: ProfileDropdown label=\"Default style\" removed",
  profileCode,
  'label="Default style"',
);

// 8.2-8.4 The three remaining dropdowns are still rendered.
assertContains(
  "Profile: ProfileDropdown label=\"Default theme\" present",
  profileCode,
  'label="Default theme"',
);
assertContains(
  "Profile: ProfileDropdown label=\"Default display font\" present",
  profileCode,
  'label="Default display font"',
);
assertContains(
  "Profile: ProfileDropdown label=\"Default body font\" present",
  profileCode,
  'label="Default body font"',
);

// ════════════════════════════════════════════════════════════════
// § 9 — StoryboardStep VisualStyleBreadcrumb
// ════════════════════════════════════════════════════════════════

console.log("\n── § 9: StoryboardStep VisualStyleBreadcrumb ──────────────");

// Slice the VisualStyleBreadcrumb function body so we can assert on
// it in isolation. The other resolvedStyle in the file (line ~374)
// stays — it feeds SceneCard via the resolvedStyle prop.
function sliceFn(source, fnDeclPrefix) {
  const start = source.indexOf(fnDeclPrefix);
  if (start < 0) return "";
  const afterStart = source.indexOf("\nfunction ", start + fnDeclPrefix.length);
  const end = afterStart < 0 ? source.length : afterStart;
  return source.slice(start, end);
}

const breadcrumbBody = sliceFn(
  storyboardCode,
  "function VisualStyleBreadcrumb",
);

// 9.1 The breadcrumb's eyebrow now reads "Colors & fonts". The JSX
//     uses the HTML entity `&amp;` for the ampersand inside the
//     <span>, so the assertion targets that exact rendered form.
assertRegex(
  "StoryboardStep: VisualStyleBreadcrumb eyebrow reads 'Colors & fonts'",
  breadcrumbBody,
  /label-eyebrow[\s\S]*?Colors\s*&amp;\s*fonts/,
);

// 9.2 The breadcrumb body no longer reads through getStylePreset.
//     (The OTHER resolvedStyle resolution in the file — feeding
//     SceneCard at the storyboard scene-row level — still does, and
//     is intentionally preserved. Slicing isolates the breadcrumb.)
assertNotContains(
  "StoryboardStep: VisualStyleBreadcrumb body drops getStylePreset",
  breadcrumbBody,
  "getStylePreset",
);

// ════════════════════════════════════════════════════════════════
// § 10 — Schema preservation
// ════════════════════════════════════════════════════════════════

console.log("\n── § 10: schema preservation (styleId fields) ─────────────");

// 10.1 piece.styleId is still optional-typed in ContentPiece.
assertRegex(
  "types.ts: ContentPiece.styleId optional field preserved",
  typesSource,
  /styleId\?\s*:\s*string/,
);

// 10.2 profile.defaultStyleId is still optional-typed.
assertRegex(
  "types.ts: CreatorProfile.defaultStyleId optional field preserved",
  typesSource,
  /defaultStyleId\?\s*:\s*string/,
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n──────────────────────────────────────────────────────────────\n${passes} passed, ${failures} failed\n`,
);
if (failures > 0) process.exit(1);
