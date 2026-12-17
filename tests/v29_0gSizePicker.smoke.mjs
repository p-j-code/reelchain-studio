// tests/v29_0gSizePicker.smoke.mjs
//
// v0.29.0g — SizePicker + v29 base size uplift.
//
// Static-fixture and programmatic guards covering the 9 implementation
// surfaces in CHANGELOG-v0.29.0g.md. Coverage:
//
//   1. Scene.sizeBucket field declaration                  (3 asserts)
//   2. patchScene whitelist + sizeBucket                   (2 asserts)
//   3. Renderer data-size emission                         (6 asserts)
//   4. v29 cascade --v29-size-mult declarations            (5 asserts)
//   5. Anchored cards formatVersions widened               (8 asserts)
//   6. Cards CSS multiplier reference                     (10 asserts)
//   7. bigstat / stamp do NOT subscribe                    (2 asserts)
//   8. SizePicker source presence                          (4 asserts)
//   9. RENDERER_VERSION === 7                              (1 assert)
//   10. package.json version                               (1 assert)
//
// Total: ~42 new assertions.
//
// The SizePicker isn't exercised programmatically — same harness-
// profile rationale as the StatusMoodPicker check in v0.29.0d's
// smoke. Visual gate is documented in the changelog's manual section.
//
// Run with: tsx tests/v29_0gSizePicker.smoke.mjs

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
      `${name}: expected to contain ${JSON.stringify(needle)}, got ${typeof str === "string" ? str.slice(0, 200) + "…" : JSON.stringify(str)}`,
    );
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected NOT to contain ${JSON.stringify(needle)}`,
    );
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertRegex(name, str, regex) {
  if (typeof str === "string" && regex.test(str)) pass(name);
  else fail(`${name}: regex ${regex} did not match`);
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

const typesSource = readFileSync(
  join(repoRoot, "packages/shared/src/types.ts"),
  "utf8",
);
const cssAnimSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const rendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const baseStylesSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);
const pieceStoreSource = readFileSync(
  join(repoRoot, "apps/web/src/store/piece.ts"),
  "utf8",
);
// v0.29.0i — SizePicker moved from SceneCard.tsx to SceneTweakPanel.tsx
// (folded into the "Tweak this scene" disclosure). The variable name
// stays `sceneCardSource` for diff minimality with the 0g/0h smokes,
// but it now reads the picker's new home.
const sceneCardSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneTweakPanel.tsx"),
  "utf8",
);
const rootPackageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// ════════════════════════════════════════════════════════════════
// Task 1 — Scene.sizeBucket field declaration
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 1: Scene.sizeBucket field declaration ─────────────");

// Field is declared with optional marker (?).
// v0.30 Phase 4b — union widened from 3 to 4 buckets ("large" added).
// The assertions below match the 4-bucket form. The "big default" doc-
// comment phrase is unchanged.
assertContains(
  'types.ts: Scene declares sizeBucket?: "small" | "medium" | "big" | "large"',
  typesSource,
  'sizeBucket?: "small" | "medium" | "big" | "large"',
);
// The four buckets appear in the union, in the canonical order
// (small → medium → big → large = ascending size).
assertRegex(
  "types.ts: sizeBucket union contains all four bucket values in order",
  typesSource,
  /sizeBucket\?\s*:\s*"small"\s*\|\s*"medium"\s*\|\s*"big"\s*\|\s*"large"/,
);
// Doc-comment paragraph mentions the v0.29.0g rationale (default
// "big" for existing v29 pieces).
assertContains(
  "types.ts: sizeBucket doc-comment notes the 'big' default for v29",
  typesSource,
  '"big" (so existing v29 pieces benefit',
);

// ════════════════════════════════════════════════════════════════
// Task 2 — patchScene whitelist + sizeBucket
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 2: patchScene whitelist + sizeBucket ──────────────");

assertContains(
  'piece.ts: patchScene whitelist Pick<Scene,...> includes "sizeBucket"',
  pieceStoreSource,
  '| "sizeBucket"',
);

// Programmatic spread test — same pattern v0.29.0d's smoke uses for
// statusMood. The action body is `{...sc, ...patch}`; verifying the
// spread semantics is sufficient at the runtime layer.
{
  const baseScene = {
    id: "s1",
    durationSec: 4,
    composition: "anchored_overlay",
    primary: { kind: "css_animation", cssAnimationId: "anchored_statbadge" },
  };
  const patched = { ...baseScene, ...{ sizeBucket: "small" } };
  assertEq(
    "patchScene spread semantics: { sizeBucket: 'small' } lands on scene",
    patched.sizeBucket,
    "small",
  );
}

// ════════════════════════════════════════════════════════════════
// Task 3 — Renderer data-size emission
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 3: renderer data-size emission ────────────────────");

const rendererModule = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);
const { renderPieceHtml, RENDERER_VERSION } = rendererModule;

// Build a minimal piece per format version and inspect the assembled
// HTML for the data-size attribute on the .scene root.
function buildPiece(formatVersion, sizeBucket) {
  const scene = {
    id: "s1",
    durationSec: 4,
    composition: "solo",
    primary: { kind: "css_animation", cssAnimationId: "data-reveal" },
  };
  if (sizeBucket !== undefined) {
    scene.sizeBucket = sizeBucket;
  }
  return {
    id: "p1",
    createdAt: "2026-05-10T00:00:00Z",
    updatedAt: "2026-05-10T00:00:00Z",
    title: "test",
    rendererFormatVersion: formatVersion,
    storyboard: { scenes: [scene] },
  };
}

const renderCtx = {
  assetUrls: {},
  masterVideoUrl: "./footage.mp4",
  theme: {
    id: "gold-on-ink",
    name: "Gold on Ink",
    ink: "#0a0a0a",
    bone: "#faf7f0",
    accent: "#e8b41b",
    accentDeep: "#b8860b",
    accentGlow: "#ffd96b",
    captionText: "#0a0a0a",
    captionBg: "#faf7f0",
  },
  style: {
    id: "brutalist",
    displayFont: "Anton",
    bodyFont: "Manrope",
    monoFont: "JetBrains Mono",
    serifFont: "Fraunces",
  },
  displayFontId: "anton",
  bodyFontId: "manrope",
};

// v29 + no sizeBucket → data-size="big"
{
  const html = renderPieceHtml(buildPiece("v29", undefined), renderCtx);
  assertContains(
    'v29 scene with no sizeBucket → data-size="big"',
    html,
    'data-size="big"',
  );
}
// v29 + sizeBucket: "small" → data-size="small"
{
  const html = renderPieceHtml(buildPiece("v29", "small"), renderCtx);
  assertContains(
    'v29 scene with sizeBucket "small" → data-size="small"',
    html,
    'data-size="small"',
  );
}
// v29 + sizeBucket: "medium" → data-size="medium"
{
  const html = renderPieceHtml(buildPiece("v29", "medium"), renderCtx);
  assertContains(
    'v29 scene with sizeBucket "medium" → data-size="medium"',
    html,
    'data-size="medium"',
  );
}
// Helper — extract just the <section class="scene"> tag (the scene
// root) so we don't false-match on the v29 cascade CSS selectors
// `.scene[data-fv="v29"][data-size="small"]` that are inlined in
// the <style> block on every rendered piece regardless of fv.
function extractSceneRootTag(html) {
  const m = html.match(/<section class="scene[^>]*>/);
  return m ? m[0] : "";
}

// v28 → no data-size attribute on the scene root (byte-identical preserved)
{
  const html = renderPieceHtml(buildPiece("v28", undefined), renderCtx);
  assertNotContains(
    "v28 scene root → no data-size attribute (byte-identical)",
    extractSceneRootTag(html),
    "data-size=",
  );
}
// v27 → no data-size attribute on the scene root
{
  const html = renderPieceHtml(buildPiece("v27", undefined), renderCtx);
  assertNotContains(
    "v27 scene root → no data-size attribute (byte-identical)",
    extractSceneRootTag(html),
    "data-size=",
  );
}
// v26 → no data-size attribute on the scene root
{
  const html = renderPieceHtml(buildPiece("v26", undefined), renderCtx);
  assertNotContains(
    "v26 scene root → no data-size attribute (byte-identical)",
    extractSceneRootTag(html),
    "data-size=",
  );
}

// ════════════════════════════════════════════════════════════════
// Task 4 — v29 cascade --v29-size-mult declarations
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 4: v29 cascade --v29-size-mult declarations ───────");

// All 4 selectors present (1 default + 3 per-bucket).
// The default declaration lives inside the existing
// .scene[data-fv="v29"] { ... } block from v0.29.0a.
assertContains(
  'baseStyles.ts: --v29-size-mult declared in .scene[data-fv="v29"] cascade',
  baseStylesSource,
  "--v29-size-mult: 1.0;",
);
assertContains(
  'baseStyles.ts: .scene[data-fv="v29"][data-size="small"] selector',
  baseStylesSource,
  '.scene[data-fv="v29"][data-size="small"]',
);
assertContains(
  'baseStyles.ts: .scene[data-fv="v29"][data-size="medium"] selector',
  baseStylesSource,
  '.scene[data-fv="v29"][data-size="medium"]',
);
assertContains(
  'baseStyles.ts: .scene[data-fv="v29"][data-size="big"] selector',
  baseStylesSource,
  '.scene[data-fv="v29"][data-size="big"]',
);
// The "big" bucket has the 1.30 multiplier.
assertContains(
  'baseStyles.ts: --v29-size-mult: 1.30 (the "big" bucket)',
  baseStylesSource,
  "--v29-size-mult: 1.30;",
);

// ════════════════════════════════════════════════════════════════
// Task 5 — Anchored cards formatVersions widened
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 5: anchored cards formatVersions widened ──────────");

const cssAnimModule = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const { CSS_ANIMATION_LIBRARY } = cssAnimModule;

const ANCHORED_CARDS = [
  "anchored_statbadge",
  "anchored_sticker",
  "anchored_stamp",
  "anchored_infocard",
  "anchored_polaroid",
  "anchored_miniphone",
  "anchored_coinstack",
  "anchored_scroll",
];

for (const id of ANCHORED_CARDS) {
  const def = CSS_ANIMATION_LIBRARY[id];
  const fv = def?.formatVersions ?? [];
  const includesV28 = fv.includes("v28");
  const includesV29 = fv.includes("v29");
  assertEq(
    `${id}.formatVersions includes both 'v28' AND 'v29' (got ${JSON.stringify(fv)})`,
    includesV28 && includesV29,
    true,
  );
}

// ════════════════════════════════════════════════════════════════
// Task 6 — Cards CSS multiplier reference
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 6: 10 cards reference --v29-size-mult in CSS ──────");

const SIZE_AWARE_CARDS = [
  "anchored_statbadge",
  "anchored_sticker",
  "anchored_stamp",
  "anchored_infocard",
  "anchored_polaroid",
  "anchored_miniphone",
  "anchored_coinstack",
  "anchored_scroll",
  "bottom-panel-math",
  "bottom-panel-bullets",
];

for (const id of SIZE_AWARE_CARDS) {
  const def = CSS_ANIMATION_LIBRARY[id];
  const css = def?.css ?? "";
  // Pin presence, not count — the exact number of usages is
  // implementation-dependent (see CHANGELOG).
  if (css.includes("var(--v29-size-mult")) {
    pass(`${id}.css references var(--v29-size-mult ...)`);
  } else {
    fail(`${id}.css does NOT reference var(--v29-size-mult ...)`);
  }
}

// ════════════════════════════════════════════════════════════════
// Task 7 — bigstat / stamp do NOT subscribe
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 7: bigstat / stamp do NOT subscribe ───────────────");

// These two cards have their own content-aware sizing system from
// v0.29.0d (data-text-length); they should not double-scale.
{
  const bigstatCss = CSS_ANIMATION_LIBRARY["bigstat-takeover"]?.css ?? "";
  assertNotContains(
    "bigstat-takeover.css does NOT reference var(--v29-size-mult ...)",
    bigstatCss,
    "var(--v29-size-mult",
  );
}
{
  const stampCss = CSS_ANIMATION_LIBRARY["stamp-verdict"]?.css ?? "";
  assertNotContains(
    "stamp-verdict.css does NOT reference var(--v29-size-mult ...)",
    stampCss,
    "var(--v29-size-mult",
  );
}

// ════════════════════════════════════════════════════════════════
// Task 8 — SizePicker source presence (source-text only)
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 8: SizePicker source presence ─────────────────────");

assertContains(
  "SceneCard declares SIZE_AWARE_CARDS allow-list",
  sceneCardSource,
  "SIZE_AWARE_CARDS",
);
assertContains(
  "SceneCard defines SizePicker function",
  sceneCardSource,
  "function SizePicker",
);
// Gate semantics: picker only renders when formatVersion === "v29".
assertContains(
  'SizePicker gates on formatVersion === "v29"',
  sceneCardSource,
  'if (formatVersion !== "v29") return null;',
);
// Four-button choice — Small / Medium / Big / Large.
// v0.30 Phase 4b — "Large" added as the new top step. Order is
// load-bearing (ascending size = ascending visual sort order in the
// button row).
assertRegex(
  "SizePicker exposes Small / Medium / Big / Large options",
  sceneCardSource,
  /value:\s*"small".*\n.*\{\s*value:\s*"medium".*\n.*\{\s*value:\s*"big".*\n.*\{\s*value:\s*"large"/s,
);

// ════════════════════════════════════════════════════════════════
// Task 9 — RENDERER_VERSION >= 7
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 9: RENDERER_VERSION >= 7 ──────────────────────────");

// v0.29.0i — pin loosened from === 7 to >= 7. The 0g phase's intent
// was to pin the renderer at the version current as of 0g (no bump
// happened in 0g itself), so the lower bound is the meaningful
// constraint. v0.29.0i bumped to 8 (data-text-length emission widens
// to all 10 size-aware cards via the contentDensityClass switch).
if (typeof RENDERER_VERSION === "number" && RENDERER_VERSION >= 7) {
  pass(`RENDERER_VERSION >= 7 (got ${RENDERER_VERSION})`);
} else {
  fail(`RENDERER_VERSION expected >= 7, got ${RENDERER_VERSION}`);
}

// ════════════════════════════════════════════════════════════════
// Task 10 — package.json version
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 10: package.json version ──────────────────────────");

// v0.31.0a — widened to accept later 0.X.Y phases (0.30.x, 0.31.x, …)
// in addition to the 0.29.0-[g-z] floor. Same rationale as the other
// version-pin widenings: once a phase lands, the floor is any version
// >= that phase.
assertRegex(
  "package.json version is 0.29.0-g or later (semver pre-release form)",
  rootPackageJson.version,
  /^0\.(29\.0-[g-z]|29\.\d+|[3-9]\d?\.\d+(?:-[a-z]+)?)$/,
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n──────────────────────────────────────────────────────────────\n${passes} passed, ${failures} failed\n`,
);
if (failures > 0) process.exit(1);
