// tests/v28_2AnchoredSceneSizingAndScale.smoke.mjs
//
// v0.28.2 — anchored_overlay scene-height fix + +30% card scaling.
//
// What changed:
//   1. baseStyles.ts: removed `position: relative` from
//      .scene[data-composition="anchored_overlay"]. The .scene
//      base rule's `position: absolute; inset: 0` now sizes the
//      scene to the stage; relative positioning collapsed it to
//      0px tall and every anchored card's `top: 70%` resolved as
//      0px (cards rendered at the top edge of the stage instead
//      of at hand position).
//   2. cssAnimationLibrary.ts: every anchored_* card's `css:`
//      block had its cqw values multiplied by 1.30. Cards are
//      now ~30% bigger; the px floors inside max() patterns
//      scaled in lockstep.
//   3. compositionRenderer.ts: RENDERER_VERSION 3 → 4 to
//      invalidate v0.28.1 caches that bake the smaller cards at
//      the broken y=0 position.
//   4. package.json: 0.28.1 → 0.28.2.
//
// Run: tsx tests/v28_2AnchoredSceneSizingAndScale.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) { passes += 1; console.log(`PASS: ${msg}`); }
function fail(msg) { failures += 1; console.error(`FAIL: ${msg}`); }
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}

// ── Setup: load source files ─────────────────────────────────────
const baseStylesSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);

const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);

const cssAnimSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);

const pkgSource = readFileSync(join(repoRoot, "package.json"), "utf8");

// ── 1. Position fix: anchored composition does NOT carry position: relative ──

console.log("\n── 1. Anchored scene height fix ──\n");

// Locate the .scene[data-composition="anchored_overlay"] block in baseStyles.
const anchoredBlockMatch = baseStylesSource.match(
  /\.scene\[data-composition="anchored_overlay"\]\s*\{([\s\S]*?)\n\}/,
);
if (!anchoredBlockMatch) {
  fail("could not locate .scene[data-composition='anchored_overlay'] block in baseStyles");
} else {
  // Strip CSS /* ... */ comments before the assertion — the prose
  // inside the v0.28.2 explanatory comment legitimately uses the
  // word "position:" while describing the bug.
  const block = anchoredBlockMatch[1].replace(/\/\*[\s\S]*?\*\//g, "");
  // The fix removes position: relative. The block must NOT contain
  // a position declaration that overrides the .scene base
  // (which is position: absolute).
  assertNotContains(
    "anchored composition block does NOT redeclare position (was the v0.28.0d bug)",
    block,
    "position:",
  );
  // It MUST keep the container-type for cqw resolution.
  assertContains(
    "anchored composition block keeps container-type: inline-size",
    block,
    "container-type: inline-size",
  );
}

// The .scene base rule must stay position: absolute with inset: 0
// — the anchored fix relies on the base sizing the scene to the stage.
const sceneBaseMatch = baseStylesSource.match(
  /\.scene\s*\{\s*([\s\S]*?)\n\}/,
);
if (!sceneBaseMatch) {
  fail("could not locate .scene base rule");
} else {
  assertContains(
    ".scene base: position: absolute (sizes the scene to the stage)",
    sceneBaseMatch[1],
    "position: absolute",
  );
  assertContains(
    ".scene base: inset: 0 (stretches to containing block)",
    sceneBaseMatch[1],
    "inset: 0",
  );
}

// ── 2. Card sizing scale: outer widths reflect +30% bump ──

console.log("\n── 2. Anchored card +30% size bump ──\n");

// Card name → expected outer width (cqw). 1.30x of the v0.28.0d spec
// values (originally 14, 13, 17, 16, 10, 9 cqw).
const EXPECTED_WIDTHS = [
  ["ovr-statbadge", "18.2cqw"], // 14 × 1.30
  ["ovr-sticker",   "16.9cqw"], // 13 × 1.30
  ["ovr-stampimpr", "18.2cqw"], // 14 × 1.30
  ["ovr-infocard",  "22.1cqw"], // 17 × 1.30
  ["ovr-polaroid",  "20.8cqw"], // 16 × 1.30
  ["ovr-miniphone", "13cqw"],   // 10 × 1.30
  ["ovr-coinstack", "11.7cqw"], // 9 × 1.30
  ["ovr-scroll",    "22.1cqw"], // 17 × 1.30
];

for (const [card, width] of EXPECTED_WIDTHS) {
  // The card's first declaration is its outer rule with width.
  // v0.29.0g — anchored cards now wrap size in
  // `calc(<orig> * var(--v29-size-mult, 1))`. Regex widened to
  // accept either the raw `width: NNcqw;` form (still used in
  // every cqw-converted decl that doesn't subscribe to the
  // multiplier) or the calc() wrapper. The cqw value itself is
  // still the enforced fingerprint.
  const wEsc = width.replace(".", "\\.");
  const re = new RegExp(
    `\\.${card}\\s*\\{[\\s\\S]*?width:\\s*(?:${wEsc}\\s*;|calc\\(${wEsc}\\s*\\*\\s*var\\(--v29-size-mult)`,
  );
  if (re.test(cssAnimSource)) pass(`${card}: width = ${width} (+30% scaled, calc() wrapper allowed)`);
  else fail(`${card}: width = ${width} not found in source`);
}

// Pre-v0.28.2 widths must NOT appear in the scaled card definitions.
// (We can't blanket-search the whole file since 14cqw etc. appear in
// non-anchored contexts like --type-hero. So check inside each
// anchored_* card's css block.)
const ANCHORED_IDS = [
  "anchored_statbadge", "anchored_sticker", "anchored_stamp",
  "anchored_infocard", "anchored_polaroid", "anchored_miniphone",
  "anchored_coinstack", "anchored_scroll",
];
const PRE_SCALE_OUTER_WIDTHS = ["14cqw", "13cqw", "17cqw", "16cqw", "10cqw", "9cqw"];

for (const id of ANCHORED_IDS) {
  // Extract css: `…` for this id.
  const idIdx = cssAnimSource.indexOf(`id: "${id}"`);
  if (idIdx < 0) { fail(`${id}: not found in source`); continue; }
  const cssStart = cssAnimSource.indexOf("css: `", idIdx);
  const cssEnd = cssAnimSource.indexOf("`.trim()", cssStart);
  if (cssStart < 0 || cssEnd < 0) { fail(`${id}: css template literal not found`); continue; }
  const block = cssAnimSource.slice(cssStart, cssEnd);

  // The OUTER width regex: match `.${cardClass} { ... width: Ncqw`
  // We don't know the class without the lookup; check that none of
  // the pre-scale outer widths appears as a TOP-LEVEL `width:` in
  // the block. (Children like .mp-screen / .ic-bar may have unrelated
  // small cqw values; the outer width assertion above already pins
  // the post-scale value.)
  // Simplification: assert pre-scale widths don't appear as
  // `width: Ncqw;` at the top level of the card's first declaration
  // (the line right after the opening `{`).
  // Note: 10×1.30 = 13 collides with sticker's old value of 13cqw,
  // so for miniphone we skip the "13cqw" check — the post-scale
  // value coincidentally matches a pre-scale value of a different
  // card. The dedicated "+30% scaled" assertions above catch any
  // real regression.
  const POST_SCALE_WIDTHS_FOR_THIS_ID =
    id === "anchored_miniphone" ? new Set(["13cqw"]) : new Set();
  const firstDeclMatch = block.match(/css:\s*`\s*\n?\s*\.[\w-]+\s*\{([\s\S]*?)\n\}/);
  if (!firstDeclMatch) continue;
  const firstDecl = firstDeclMatch[1];
  let regressed = false;
  for (const w of PRE_SCALE_OUTER_WIDTHS) {
    if (POST_SCALE_WIDTHS_FOR_THIS_ID.has(w)) continue;
    if (firstDecl.includes(`width: ${w}`)) {
      fail(`${id}: pre-scale width ${w} still present in outer rule`);
      regressed = true;
    }
  }
  if (!regressed) pass(`${id}: outer rule does not retain any pre-scale width literal`);
}

// ── 3. Renderer version bump ──

console.log("\n── 3. RENDERER_VERSION bumped for cache invalidation ──\n");

const rendererVerMatch = compositionRendererSource.match(
  /export const RENDERER_VERSION = (\d+);/,
);
if (!rendererVerMatch) {
  fail("RENDERER_VERSION declaration not found");
} else {
  const v = Number(rendererVerMatch[1]);
  if (v >= 4) pass(`RENDERER_VERSION is ${v} (>= 4)`);
  else fail(`RENDERER_VERSION is ${v}, expected >= 4`);
}

// Bump-history comment must include a v4 entry referencing the v0.28.2 fix.
assertContains(
  "RENDERER_VERSION bump history documents v4 / v0.28.2",
  compositionRendererSource,
  "v4 — v0.28.2",
);

// ── 4. Package version ──

console.log("\n── 4. Version metadata ──\n");

const versionMatch = pkgSource.match(/"version":\s*"([^"]+)"/);
if (!versionMatch) {
  fail("package.json version not found");
} else {
  const v = versionMatch[1];
  // Accept 0.28.2 or any later 0.28.N; reject anything earlier.
  // v0.29.0a — also accept 0.29+ as "newer phase" (the bump from
  // 0.28.x to 0.29.x is unconditionally past 0.28.2).
  const m = v.match(/^0\.28\.(\d+)$/);
  const newerPhase = /^0\.(29|[3-9]\d?)\./.test(v);
  if (newerPhase || (m && Number(m[1]) >= 2))
    pass(`package.json version is ${v} (>= 0.28.2)`);
  else fail(`package.json version is ${v}, expected 0.28.2 or later`);
}

// ── 5. Annotation comments tie the change to the bug ──

console.log("\n── 5. Documentation trail ──\n");

assertContains(
  "baseStyles annotates the v0.28.2 root-cause discovery",
  baseStylesSource,
  "v0.28.2 — bug fix",
);

// ── Summary ──

console.log(`\n${passes} pass, ${failures} fail`);
process.exit(failures === 0 ? 0 : 1);
