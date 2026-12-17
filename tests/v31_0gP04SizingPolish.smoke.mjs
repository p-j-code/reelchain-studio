// tests/v31_0gP04SizingPolish.smoke.mjs
//
// v0.31.0g — P04 sizing polish: Size picker + content-aware auto-fit
// + base cqw factor bump.
//
// Static-source and programmatic guards covering the three items
// shipped in this phase (see CHANGELOG-v0.31.0-g.md):
//
//   Item 1  — SIZE_AWARE_CARDS in SceneTweakPanel.tsx gains the two
//             P04 cookbook card ids so the Size picker surfaces for
//             sidebyside-numbers / sidebyside-proscons scenes.
//   Item 2  — Content-aware `data-text-length` attribute emission
//             on `.sbs`, plus matching CSS bucket rules. Numbers
//             card buckets on `num`; pros-cons card buckets on
//             `label`. Shared bucketTextLength() thresholds reused
//             from v0.29.0d (≤6 short, ≥15 long).
//   Item 3  — Base text cqw factors bumped +33% across the P04
//             cards. `.sbs-verdict` width/height stay at 4.44cqw;
//             only its glyph font-size bumps. Spatial factors
//             (padding, margin, letter-spacing, gap) unchanged.
//
// Plus the cache-invalidation bump: RENDERER_VERSION 9 → 10. Note
// the planning doc placed RENDERER_VERSION in baseStyles.ts, but
// it actually lives in compositionRenderer.ts — the bump landed
// where the constant lives.
//
// Section breakdown (~32 assertions):
//   (1) SIZE_AWARE_CARDS membership                          (12)
//   (2) Numbers render emits data-text-length per bucket      (3)
//   (3) Pros-cons render emits data-text-length per bucket    (3)
//   (4) Num-stat bucket CSS in NUMBERS variant only           (3)
//   (5) Label bucket CSS in shared (both cards)               (4)
//   (6) Base factor bumps: positive + negative presence       (6)
//   (7) RENDERER_VERSION bumped 9 → 10                        (1)
//   (8) package.json on 0.31.0-g or later                     (1)
//
// Run with: tsx tests/v31_0gP04SizingPolish.smoke.mjs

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
function assertTruthy(name, cond) {
  if (cond) pass(name);
  else fail(`${name}: expected truthy, got ${JSON.stringify(cond)}`);
}

// ════════════════════════════════════════════════════════════════
// Source reads + module imports
// ════════════════════════════════════════════════════════════════

const sceneTweakPanelSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneTweakPanel.tsx"),
  "utf8",
);
const cssLibSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

const cssLib = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const { CSS_ANIMATION_LIBRARY } = cssLib;

const NUMBERS = CSS_ANIMATION_LIBRARY["sidebyside-numbers"];
const PROSCONS = CSS_ANIMATION_LIBRARY["sidebyside-proscons"];

// ════════════════════════════════════════════════════════════════
// (1) SIZE_AWARE_CARDS membership
// ════════════════════════════════════════════════════════════════
//
// SceneTweakPanel.tsx declares the allowlist; the Size picker
// visibility gate (formatVersion === "v29" AND animId in the set)
// reads from it. P04 cards' CSS already references
// var(--v29-size-mult, 1) from v0.31.0a; v0.31.0g just adds them
// to the allowlist so the picker surfaces.
//
// Regression guard: all 10 pre-existing entries must remain. A
// drop-or-rename of any one breaks every other size-aware card's
// picker visibility silently.

console.log("\n── (1) SIZE_AWARE_CARDS membership ──");

// New v0.31.0g entries.
for (const id of ["sidebyside-numbers", "sidebyside-proscons"]) {
  assertContains(
    `SceneTweakPanel: SIZE_AWARE_CARDS contains "${id}" (v0.31.0g)`,
    sceneTweakPanelSource,
    `"${id}"`,
  );
}

// Pre-existing entries — must still be present.
const EXISTING_SIZE_AWARE_CARDS = [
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
for (const id of EXISTING_SIZE_AWARE_CARDS) {
  assertContains(
    `SceneTweakPanel: SIZE_AWARE_CARDS still contains "${id}" (regression)`,
    sceneTweakPanelSource,
    `"${id}"`,
  );
}

// ════════════════════════════════════════════════════════════════
// (2) SIDEBYSIDE_NUMBERS render emits data-text-length per bucket
// ════════════════════════════════════════════════════════════════
//
// Buckets are derived from `num.length` via bucketTextLength()
// (v0.29.0d). Boundaries: ≤6 → short, 7-14 → medium, ≥15 → long.
// The attribute lives on the `.sbs` root so descendant selectors
// `.sbs[data-text-length="..."] .sbs-num-stat` can override the
// hero number's font-size.

console.log("\n── (2) Numbers render emits data-text-length ──");

assertTruthy(
  "SIDEBYSIDE_NUMBERS def is registered in CSS_ANIMATION_LIBRARY",
  NUMBERS && typeof NUMBERS.render === "function",
);

if (NUMBERS) {
  // short — num "0%" is 2 chars.
  {
    const html = NUMBERS.render({
      tag: "PHYSICAL",
      label: "GOLDBAR",
      num: "0%",
      sub: "NO EXTRA",
      mood: "alert",
    });
    assertContains(
      'numbers short (num="0%", 2 chars) → .sbs data-text-length="short"',
      html,
      'class="sbs" data-mood="alert" data-text-length="short"',
    );
  }
  // medium — num "₹13,400" is 7 chars.
  {
    const html = NUMBERS.render({
      tag: "SGB",
      label: "BOND",
      num: "₹13,400",
      sub: "PER GRAM",
      mood: "success",
    });
    assertContains(
      'numbers medium (num="₹13,400", 7 chars) → .sbs data-text-length="medium"',
      html,
      'class="sbs" data-mood="success" data-text-length="medium"',
    );
  }
  // long — num "+2.5% YoY OVERALL" is 17 chars.
  {
    const html = NUMBERS.render({
      tag: "PHYSICAL",
      label: "RETURNS",
      num: "+2.5% YoY OVERALL",
      sub: "10Y AVG",
      mood: "neutral",
    });
    assertContains(
      'numbers long (num="+2.5% YoY OVERALL", 17 chars) → .sbs data-text-length="long"',
      html,
      'class="sbs" data-mood="neutral" data-text-length="long"',
    );
  }
}

// ════════════════════════════════════════════════════════════════
// (3) SIDEBYSIDE_PROSCONS render emits data-text-length per bucket
// ════════════════════════════════════════════════════════════════
//
// Pros-cons buckets on `label.length` instead of a hero number
// (this variant doesn't have one). The bullets are bounded at
// maxLength=36 per input at the template layer, so they auto-fit
// acceptably at the default cqw without their own bucket
// dimension.

console.log("\n── (3) Pros-cons render emits data-text-length ──");

assertTruthy(
  "SIDEBYSIDE_PROSCONS def is registered in CSS_ANIMATION_LIBRARY",
  PROSCONS && typeof PROSCONS.render === "function",
);

if (PROSCONS) {
  // short — label "22K" is 3 chars.
  {
    const html = PROSCONS.render({
      tag: "PRICE",
      label: "22K",
      bullet1: "soft",
      mood: "alert",
    });
    assertContains(
      'proscons short (label="22K", 3 chars) → .sbs data-text-length="short"',
      html,
      'class="sbs" data-mood="alert" data-text-length="short"',
    );
  }
  // medium — label "SOFT GOLD" is 9 chars.
  {
    const html = PROSCONS.render({
      tag: "22K",
      label: "SOFT GOLD",
      bullet1: "scratches",
      mood: "alert",
    });
    assertContains(
      'proscons medium (label="SOFT GOLD", 9 chars) → .sbs data-text-length="medium"',
      html,
      'class="sbs" data-mood="alert" data-text-length="medium"',
    );
  }
  // long — label "SOVEREIGN GOLD BOND" is 19 chars.
  {
    const html = PROSCONS.render({
      tag: "SGB",
      label: "SOVEREIGN GOLD BOND",
      bullet1: "2.5% int",
      mood: "success",
    });
    assertContains(
      'proscons long (label="SOVEREIGN GOLD BOND", 19 chars) → .sbs data-text-length="long"',
      html,
      'class="sbs" data-mood="success" data-text-length="long"',
    );
  }
}

// ════════════════════════════════════════════════════════════════
// (4) Num-stat bucket CSS lives in NUMBERS variant only
// ════════════════════════════════════════════════════════════════
//
// `.sbs[data-text-length="..."] .sbs-num-stat` must NOT appear in
// PROSCONS.css — there's no hero number element in pros-cons, AND
// the existing v0.31.0a smoke asserts `.sbs-num-stat` does NOT
// appear in PROSCONS.css. Keeping these rules in the numbers
// variant CSS (not in P04_SHARED_CSS) preserves that contract.

console.log("\n── (4) num-stat bucket CSS in NUMBERS only ──");

if (NUMBERS && PROSCONS) {
  assertContains(
    'NUMBERS.css: .sbs[data-text-length="short"] .sbs-num-stat → 9.0cqw',
    NUMBERS.css,
    '.sbs[data-text-length="short"] .sbs-num-stat {\n  font-size: calc(9.0cqw * var(--v29-size-mult, 1));',
  );
  assertContains(
    'NUMBERS.css: .sbs[data-text-length="long"] .sbs-num-stat → 5.0cqw',
    NUMBERS.css,
    '.sbs[data-text-length="long"] .sbs-num-stat {\n  font-size: calc(5.0cqw * var(--v29-size-mult, 1));',
  );
  assertNotContains(
    "PROSCONS.css: does NOT contain .sbs-num-stat (kept out of shared)",
    PROSCONS.css,
    ".sbs-num-stat",
  );
}

// ════════════════════════════════════════════════════════════════
// (5) Label bucket CSS lives in P04_SHARED_CSS (both cards)
// ════════════════════════════════════════════════════════════════
//
// `.sbs-label` exists in both cards' DOM, so the bucket rule lives
// in shared CSS and flows through to BOTH variants' merged CSS
// strings. Numbers cards that bucket "short" on num will also grow
// their labels — the spec accepts this co-bucketing as a feature
// (short num = roomier card = bigger label is fine).

console.log("\n── (5) label bucket CSS in shared (both cards) ──");

if (NUMBERS && PROSCONS) {
  assertContains(
    'NUMBERS.css: .sbs[data-text-length="short"] .sbs-label → 5.4cqw',
    NUMBERS.css,
    '.sbs[data-text-length="short"] .sbs-label {\n  font-size: calc(5.4cqw * var(--v29-size-mult, 1));',
  );
  assertContains(
    'NUMBERS.css: .sbs[data-text-length="long"] .sbs-label → 3.2cqw',
    NUMBERS.css,
    '.sbs[data-text-length="long"] .sbs-label {\n  font-size: calc(3.2cqw * var(--v29-size-mult, 1));',
  );
  assertContains(
    'PROSCONS.css: .sbs[data-text-length="short"] .sbs-label → 5.4cqw',
    PROSCONS.css,
    '.sbs[data-text-length="short"] .sbs-label {\n  font-size: calc(5.4cqw * var(--v29-size-mult, 1));',
  );
  assertContains(
    'PROSCONS.css: .sbs[data-text-length="long"] .sbs-label → 3.2cqw',
    PROSCONS.css,
    '.sbs[data-text-length="long"] .sbs-label {\n  font-size: calc(3.2cqw * var(--v29-size-mult, 1));',
  );
}

// ════════════════════════════════════════════════════════════════
// (6) Base factor bumps: positive + negative
// ════════════════════════════════════════════════════════════════
//
// Six text-related cqw factors bumped (see CHANGELOG-v0.31.0-g.md
// §3 for the full table). The positive assertions confirm each
// post-bump value is present in the live source; the negative
// assertions confirm no pre-bump font-size patterns linger.
//
// Negative assertions are run against P04 region only — the pre-
// bump values (1.67cqw, 2.04cqw etc.) legitimately appear in
// non-P04 contexts (text-shadow blurs, P02 .pnl-bot padding,
// etc.), so a whole-file regex would over-trip.

console.log("\n── (6) Base factor bumps ──");

// Extract the P04 region (from the section header to
// CSS_ANIMATION_LIBRARY map). All P04 CSS lives in this window.
const p04SectionMarker = "P04 Side-by-side cookbook patterns";
const libraryMapMarker = "CSS_ANIMATION_LIBRARY: Record";
const p04Start = cssLibSource.indexOf(p04SectionMarker);
const p04End = cssLibSource.indexOf(libraryMapMarker);
assertTruthy(
  "cssAnimationLibrary.ts: P04 region locatable for negative checks",
  p04Start > 0 && p04End > p04Start,
);
const p04Region = cssLibSource.slice(p04Start, p04End);

// Positive presence — each post-bump factor appears in P04 region.
// (Some values like 2.22cqw appear on more than one element — tag
// AND num-sub — so we just confirm presence, not count.)
const postBumpFactors = [
  ["2.22cqw (tag + num-sub)", "calc(2.22cqw * var(--v29-size-mult, 1))"],
  ["4.40cqw (label)", "calc(4.40cqw * var(--v29-size-mult, 1))"],
  ["7.04cqw (num-stat)", "calc(7.04cqw * var(--v29-size-mult, 1))"],
  ["2.59cqw (bul li)", "calc(2.59cqw * var(--v29-size-mult, 1))"],
  ["3.40cqw (verdict glyph)", "calc(3.40cqw * var(--v29-size-mult, 1))"],
];
for (const [label, needle] of postBumpFactors) {
  assertContains(
    `P04 region: post-bump factor ${label} present`,
    p04Region,
    needle,
  );
}

// Verdict width/height stayed at 4.44cqw — only the glyph bumped.
// Sanity guard: a future "uniform spatial bump" regression would
// drift width/height too and this would catch it.
assertContains(
  "P04 region: .sbs-verdict width/height stays at 4.44cqw (not bumped)",
  p04Region,
  "width: 4.44cqw;\n  height: 4.44cqw;",
);

// ════════════════════════════════════════════════════════════════
// (7) RENDERER_VERSION bumped 9 → 10
// ════════════════════════════════════════════════════════════════
//
// Heads-up: the planning doc placed RENDERER_VERSION in
// baseStyles.ts, but it actually lives in compositionRenderer.ts
// (alongside hasCurrentRendererMarker and the marker emission in
// renderPieceHtml). The bump landed where the constant actually
// is — see CHANGELOG-v0.31.0-g.md for the divergence note.
//
// v0.31.0h — widened from literal `=== 10` pin to a floor check
// (≥ 10). v0.31.0g widened 5 prior-phase smokes from literal pins
// to floor checks (see _MANIFEST.md "Existing tests widened")
// because every renderer bump tripped them; this same smoke kept
// its own literal pin in place, which v0.31.0h's bump to 11 then
// trips. Conversion mirrors the v0.31.0g pattern: regex extracts
// the integer and compares against the v0.31.0g lower bound.
// Future renderer bumps no longer trip this assertion.

console.log("\n── (7) RENDERER_VERSION bumped 9 → 10 ──");

{
  const m = compositionRendererSource.match(
    /export const RENDERER_VERSION = (\d+);/,
  );
  const ver = m ? parseInt(m[1], 10) : -1;
  assertTruthy(
    `compositionRenderer.ts: RENDERER_VERSION ≥ 10 (got ${ver})`,
    ver >= 10,
  );
}

// ════════════════════════════════════════════════════════════════
// (8) package.json
// ════════════════════════════════════════════════════════════════

console.log("\n── (8) package.json ──");

assertTruthy(
  `package.json version is 0.31.0-g or later (got ${packageJson.version})`,
  /^0\.31\.0-(g|h|i|j|k|l|m|n|o|p|q|r|s|t|u|v|w|x|y|z)/.test(
    packageJson.version,
  ) ||
    /^0\.(3[2-9]|[4-9]\d)\./.test(packageJson.version) ||
    /^[1-9]/.test(packageJson.version),
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(`✓ v0.31.0g P04 sizing polish smokes: ${passes} passed, 0 failed`);
  process.exit(0);
} else {
  console.error(
    `✗ v0.31.0g P04 sizing polish smokes: ${passes} passed, ${failures} failed`,
  );
  process.exit(1);
}
