// tests/v31_0fa_extraMemoWraps.smoke.mjs
//
// v0.31.0f-a — Extra memo wraps on AssembleStep's remaining
// unmemoised children.
//
// Why this phase
// --------------
// v0.31.0e wrapped six direct children of AssembleStep
// (ReelPreview, SceneCard, SceneTweakPanel, SceneCaptionTweakPanel,
// AssemblySceneNavigator, EditPaneTabs). The user reported the
// "everything reloads" symptom STILL appearing on the Captions tab
// after v0.31.0e shipped. Diagnosis: CaptionStudioPanel (821 lines,
// 7 nested helper sections) was the largest remaining unmemoised
// child rendered inside EditPaneTabs — and unrelated banners
// (MasterChangeBanner, AssembleStatusRibbon, PipelineProgressBanner)
// were also rendered as direct children of AssembleStep without
// memo wraps.
//
// v0.31.0f-a applies the same React.memo wrap pattern from v0.31.0e
// Item 4 to all four. Mechanical: ~30 lines of edits across four
// files. No behaviour change; props are reference-stable from the
// parent in every case.
//
// What this smoke locks
// ---------------------
//   §1 CaptionStudioPanel exported via memo(function ...)
//   §2 MasterChangeBanner exported via memo(function ...)
//   §3 AssembleStatusRibbon exported via memo(function ...)
//   §4 PipelineProgressBanner exported via memo(function ...)
//   §5 v0.31.0e wraps still in place (regression guards)
//   §6 RENDERER_VERSION === 9; package.json version is >= 0.31.0-f-a
//
// Run with: tsx tests/v31_0fa_extraMemoWraps.smoke.mjs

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
function assertMatch(name, str, re) {
  if (typeof str === "string" && re.test(str)) pass(name);
  else fail(`${name}: expected to match ${re}`);
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}

// ── Sources ────────────────────────────────────────────────────────

const captionStudioPanelSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/CaptionStudioPanel.tsx"),
  "utf8",
);
const masterChangeBannerSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/MasterChangeBanner.tsx"),
  "utf8",
);
const assembleStatusRibbonSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/AssembleStatusRibbon.tsx"),
  "utf8",
);
const pipelineProgressBannerSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/PipelineProgressBanner.tsx"),
  "utf8",
);
// v0.31.0e carryovers
const reelPreviewSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/ReelPreview.tsx"),
  "utf8",
);
const sceneCardSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);
const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// ════════════════════════════════════════════════════════════════
// (1) CaptionStudioPanel — memo wrap
// ════════════════════════════════════════════════════════════════

console.log("\n── (1) CaptionStudioPanel memo wrap ──");

assertContains(
  "CaptionStudioPanel.tsx imports memo from react (was previously a pure-type-import module)",
  captionStudioPanelSource,
  'import { memo } from "react"',
);
assertMatch(
  "CaptionStudioPanel exported via memo(function CaptionStudioPanel ...)",
  captionStudioPanelSource,
  /export\s+const\s+CaptionStudioPanel\s*=\s*memo\s*\(\s*function\s+CaptionStudioPanel/,
);

// ════════════════════════════════════════════════════════════════
// (2) MasterChangeBanner — memo wrap
// ════════════════════════════════════════════════════════════════

console.log("\n── (2) MasterChangeBanner memo wrap ──");

assertContains(
  "MasterChangeBanner.tsx imports memo alongside useState",
  masterChangeBannerSource,
  'import { memo, useState } from "react"',
);
assertMatch(
  "MasterChangeBanner exported via memo(function MasterChangeBanner ...)",
  masterChangeBannerSource,
  /export\s+const\s+MasterChangeBanner\s*=\s*memo\s*\(\s*function\s+MasterChangeBanner/,
);

// ════════════════════════════════════════════════════════════════
// (3) AssembleStatusRibbon — memo wrap
// ════════════════════════════════════════════════════════════════

console.log("\n── (3) AssembleStatusRibbon memo wrap ──");

assertContains(
  "AssembleStatusRibbon.tsx imports memo alongside useEffect+useState",
  assembleStatusRibbonSource,
  'import { memo, useEffect, useState } from "react"',
);
assertMatch(
  "AssembleStatusRibbon exported via memo(function AssembleStatusRibbon ...)",
  assembleStatusRibbonSource,
  /export\s+const\s+AssembleStatusRibbon\s*=\s*memo\s*\(\s*function\s+AssembleStatusRibbon/,
);

// ════════════════════════════════════════════════════════════════
// (4) PipelineProgressBanner — memo wrap
// ════════════════════════════════════════════════════════════════

console.log("\n── (4) PipelineProgressBanner memo wrap ──");

assertContains(
  "PipelineProgressBanner.tsx imports memo alongside useEffect+useState",
  pipelineProgressBannerSource,
  'import { memo, useEffect, useState } from "react"',
);
assertMatch(
  "PipelineProgressBanner exported via memo(function PipelineProgressBanner ...)",
  pipelineProgressBannerSource,
  /export\s+const\s+PipelineProgressBanner\s*=\s*memo\s*\(\s*function\s+PipelineProgressBanner/,
);

// ════════════════════════════════════════════════════════════════
// (5) v0.31.0e carryovers still intact
// ════════════════════════════════════════════════════════════════

console.log("\n── (5) v0.31.0e carryovers ──");

assertMatch(
  "ReelPreview still exported via memo(forwardRef(...)) — v0.31.0e carryover",
  reelPreviewSource,
  /export\s+const\s+ReelPreview\s*=\s*memo\s*\(/,
);
assertMatch(
  "SceneCard still exported via memo(SceneCardImpl) — v0.31.0e carryover",
  sceneCardSource,
  /export\s+const\s+SceneCard\s*=\s*memo\s*\(/,
);

// ════════════════════════════════════════════════════════════════
// (6) Regression guards
// ════════════════════════════════════════════════════════════════

console.log("\n── (6) Regression guards ──");

// v0.31.0g — widened from a literal `RENDERER_VERSION = 9` pin to
// a floor check. v0.31.0f-a was a memo-wrap phase that didn't
// touch the renderer; v0.31.0g legitimately bumped to 10. Floor
// check preserves the no-downward-drift intent without requiring
// re-pinning on every future renderer bump.
{
  const m = compositionRendererSource.match(
    /export const RENDERER_VERSION = (\d+);/,
  );
  const v = m ? parseInt(m[1], 10) : NaN;
  const name = `RENDERER_VERSION exported as integer ≥ 9 (got ${v}; v0.31.0f-a shipped at 9, v0.31.0g bumped to 10)`;
  if (Number.isInteger(v) && v >= 9) pass(name);
  else fail(name);
}

if (
  typeof packageJson.version === "string" &&
  packageJson.version >= "0.31.0-f-a"
) {
  pass(
    `package.json version is 0.31.0-f-a or later (got ${JSON.stringify(packageJson.version)})`,
  );
} else {
  fail(
    `package.json version: expected >= "0.31.0-f-a", got ${JSON.stringify(packageJson.version)}`,
  );
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(
    `✓ v0.31.0f-a extra-memo-wraps smokes: ${passes} passed, 0 failed`,
  );
  process.exit(0);
} else {
  console.error(
    `✗ v0.31.0f-a extra-memo-wraps smokes: ${passes} passed, ${failures} failed`,
  );
  process.exit(1);
}
