// tests/v28_0dResponsiveSizing.smoke.mjs
//
// v0.28.0d — Responsive cqw sizing for the 8 anchored cards.
//
// Static-fixture guards covering the cqw migration in
// CHANGELOG-v0.28.0d.md task 1-2. The smoke does NOT spin up a
// browser — that's the manual gate (re-render the SGB reel and
// eyeball overlays at proper proportion). This smoke catches:
//
//   - container-type missing on anchored_overlay composition
//     (silent breaks: cqw resolves against viewport in headless
//     export, producing wildly wrong sizes)
//   - any of the 8 cards not converted to cqw (regression on
//     hardcoded `width: 110px` / etc.)
//   - tight / normal / roomy modifier classes missing
//   - min-px floor pattern (max(Npx, Mcqw)) absent
//   - contentDensityClass not exporting / behaving incorrectly
//   - renderer not emitting the modifier class
//
// Run with: tsx tests/v28_0dResponsiveSizing.smoke.mjs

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
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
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
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}

// ════════════════════════════════════════════════════════════════
// Imports
// ════════════════════════════════════════════════════════════════

const baseStylesModule = await import(
  "../packages/shared/src/render/baseStyles.ts"
);
const { buildBaseStyles } = baseStylesModule;

const cssAnimModule = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const { CSS_ANIMATION_LIBRARY, contentDensityClass } = cssAnimModule;

function buildFixtureBaseStyles() {
  return buildBaseStyles({
    style: { id: "brutalist", fonts: { display: "Anton", body: "Manrope" } },
    theme: {
      id: "gold-on-ink",
      ink: "#111",
      bone: "#fafafa",
      paper: "#fff8e7",
      gold: "#caa84a",
      alert: "#cc3333",
      success: "#2e8c57",
      mutedInk: "#666",
    },
    fontPairing: { display: "Anton", body: "Manrope", mono: "JetBrains Mono" },
  });
}

const baseStyles = buildFixtureBaseStyles();

const ANCHORED_CARDS = [
  // [id, expectedSelector, expectedCqwOuterWidth, originalPxWidth]
  ["anchored_statbadge", ".ovr-statbadge", "18.2cqw", 110],
  ["anchored_sticker", ".ovr-sticker", "16.9cqw", 100],
  ["anchored_stamp", ".ovr-stampimpr", "18.2cqw", 110], // NB: stamp uses .ovr-stampimpr
  ["anchored_infocard", ".ovr-infocard", "22.1cqw", 130],
  ["anchored_polaroid", ".ovr-polaroid", "20.8cqw", 120],
  ["anchored_miniphone", ".ovr-miniphone", "13cqw", 76],
  ["anchored_coinstack", ".ovr-coinstack", "11.7cqw", 70],
  ["anchored_scroll", ".ovr-scroll", "22.1cqw", 130],
];

// ════════════════════════════════════════════════════════════════
// 1. Container-type: inline-size on anchored_overlay
// ════════════════════════════════════════════════════════════════

console.log("\n── 1. Container-query context on anchored_overlay ──\n");

assertContains(
  "anchored_overlay composition block exists",
  baseStyles,
  '.scene[data-composition="anchored_overlay"]',
);

assertContains(
  "anchored_overlay establishes container-query context (container-type: inline-size)",
  baseStyles,
  "container-type: inline-size",
);

// ════════════════════════════════════════════════════════════════
// 2. Each card converted to cqw
// ════════════════════════════════════════════════════════════════

console.log("\n── 2. Per-card cqw conversion ──\n");

for (const [id, selector, expectedWidth, originalPx] of ANCHORED_CARDS) {
  const def = CSS_ANIMATION_LIBRARY[id];
  if (!def) {
    fail(`${id}: not in CSS_ANIMATION_LIBRARY`);
    continue;
  }
  const css = def.css;

  // Outer width converted to cqw.
  // v0.29.0g — anchored cards now wrap size declarations in
  // `calc(<orig> * var(--v29-size-mult, 1))` so the v29 cascade's
  // multiplier can scale them. Pin widened to accept either the
  // raw `width: NNcqw;` (the v0.28.0d form, still used for v28
  // pieces because v28 scenes don't carry data-size, so the calc()
  // fallback `, 1` resolves to base sizing) or the calc() form.
  // The cqw value itself is still the enforced fingerprint.
  const rawWidthOk = css.includes(`width: ${expectedWidth};`);
  const calcWidthOk = css.includes(
    `width: calc(${expectedWidth} * var(--v29-size-mult, 1));`,
  );
  if (rawWidthOk || calcWidthOk) {
    pass(`${id}: outer width converted to ${expectedWidth} (calc() wrapper allowed)`);
  } else {
    fail(
      `${id}: outer width expected ${expectedWidth} (raw or calc()-wrapped); not found`,
    );
  }

  // Regression: original absolute width not still on the card root.
  // Pattern matches `\n.SELECTOR {\n  width: NNNpx` to avoid false
  // hits on inner elements (e.g., coinstack's .coin width: 64px).
  const rootWidthRegex = new RegExp(
    `\\n\\s*\\${selector}\\s*\\{[\\s\\S]*?width:\\s*${originalPx}px`,
  );
  if (rootWidthRegex.test(css)) {
    fail(`${id}: card root still has absolute width: ${originalPx}px`);
  } else {
    pass(`${id}: no absolute outer width: ${originalPx}px on card root`);
  }

  // CSS contains cqw at all (sanity).
  assertContains(`${id}: CSS uses cqw units`, css, "cqw");

  // Tight / normal / roomy modifier classes present on the actual
  // selector. Stamp uses .ovr-stampimpr — review fix #1 means we
  // verify against the real selector, not a presumed `.ovr-stamp`.
  assertContains(
    `${id}: ${selector}.tight modifier class exists`,
    css,
    `${selector}.tight`,
  );
  assertContains(
    `${id}: ${selector}.normal modifier class exists`,
    css,
    `${selector}.normal`,
  );
  assertContains(
    `${id}: ${selector}.roomy modifier class exists`,
    css,
    `${selector}.roomy`,
  );

  // Min-floor pattern present somewhere in the card CSS — at least
  // one font-size or border uses max(Npx, Mcqw). Cards with text
  // content all have this; pure-graphic cards (none in v28) might
  // not. All 8 v28 cards have text, so all 8 have a floor.
  assertContains(`${id}: at least one max(...px, ...cqw) floor`, css, "max(");
}

// ════════════════════════════════════════════════════════════════
// 3. contentDensityClass behavior
// ════════════════════════════════════════════════════════════════

console.log("\n── 3. contentDensityClass behavior ──\n");

assertEq(
  "contentDensityClass exported from cssAnimationLibrary",
  typeof contentDensityClass,
  "function",
);

// Statbadge: 4-char num → roomy
assertEq(
  "statbadge {num: '8%'} → roomy",
  contentDensityClass("anchored_statbadge", { num: "8%" }),
  "roomy",
);
// Statbadge: 7-char num → normal
assertEq(
  "statbadge {num: '₹13,400'} → normal",
  contentDensityClass("anchored_statbadge", { num: "₹13,400" }),
  "normal",
);
// Statbadge: 11-char num → tight
assertEq(
  "statbadge {num: '₹13,40,000'} → tight",
  contentDensityClass("anchored_statbadge", { num: "₹13,40,000" }),
  "tight",
);

// Sticker: 4-char text → normal (boundary: <=3 is roomy, <=6 is normal)
assertEq(
  "sticker {text: 'FAKE'} → normal",
  contentDensityClass("anchored_sticker", { text: "FAKE" }),
  "normal",
);
// Sticker: 9-char text → tight
assertEq(
  "sticker {text: 'REJECTED!'} → tight",
  contentDensityClass("anchored_sticker", { text: "REJECTED!" }),
  "tight",
);

// Scroll: short body → roomy
assertEq(
  "scroll short body → roomy",
  contentDensityClass("anchored_scroll", {
    body: "SGB scheme discontinued.",
  }),
  "roomy",
);
// Scroll: long body → tight
assertEq(
  "scroll long body → tight",
  contentDensityClass("anchored_scroll", {
    body: "A".repeat(150),
  }),
  "tight",
);

// v0.28.0d: cards without explicit measurement → 'normal'. v0.29.0i:
// the 5 deferred cards (infocard/polaroid/miniphone/coinstack/stamp)
// now have measurement. Re-pinned each assertion below to the bucket
// the v0.29.0i switch returns for the same fixture inputs the v0.28.0d
// smoke originally used. (The fixtures aren't curated to fall in any
// specific bucket — they're just "any reasonable input" — so the
// bucket each lands in here reflects the cutoffs in
// contentDensityClass, not a deliberate bucket choice.)
//
// Cutoffs (see cssAnimationLibrary.ts contentDensityClass switch):
//   stamp:     text > 8 → tight, ≤ 4 → roomy. "BAND!" = 5 → normal.
//   infocard:  num+numSub > 24 → tight, ≤ 12 → roomy. "₹13,400" = 7
//              + missing numSub → 7 → roomy.
//   polaroid:  caption > 28 → tight, ≤ 14 → roomy. "anything" = 8
//              → roomy.
//   miniphone: rate+trend > 22 → tight, ≤ 10 → roomy. "₹13,400" = 7
//              + missing trend → 7 → roomy.
//   coinstack: count > 4 → tight, ≤ 2 → roomy. label-only fixture
//              has no count → defaults to 5 in the switch → tight.
assertEq(
  "infocard with default-shape input (num='₹13,400') → roomy under 0i cutoffs",
  contentDensityClass("anchored_infocard", { num: "₹13,400" }),
  "roomy",
);
assertEq(
  "polaroid with default-shape input (caption='anything') → roomy under 0i cutoffs",
  contentDensityClass("anchored_polaroid", { caption: "anything" }),
  "roomy",
);
assertEq(
  "miniphone with default-shape input (rate='₹13,400') → roomy under 0i cutoffs",
  contentDensityClass("anchored_miniphone", { rate: "₹13,400" }),
  "roomy",
);
assertEq(
  "coinstack with no count (label-only fixture) → tight (count defaults to 5 in switch)",
  contentDensityClass("anchored_coinstack", { label: "+ ₹47,000" }),
  "tight",
);
assertEq(
  "stamp with mid-length input (text='BAND!', 5 chars) → normal under 0i cutoffs",
  contentDensityClass("anchored_stamp", { text: "BAND!" }),
  "normal",
);

// ════════════════════════════════════════════════════════════════
// 4. Renderer emits modifier class on output HTML
// ════════════════════════════════════════════════════════════════

console.log("\n── 4. Renderer emits content-length class ──\n");

const statbadgeDef = CSS_ANIMATION_LIBRARY["anchored_statbadge"];
const stickerDef = CSS_ANIMATION_LIBRARY["anchored_sticker"];
const scrollDef = CSS_ANIMATION_LIBRARY["anchored_scroll"];
const stampDef = CSS_ANIMATION_LIBRARY["anchored_stamp"];

// Statbadge with normal-length num → 'normal' class.
const statbadgeNormal = statbadgeDef.render({
  label: "RATE",
  num: "₹13,400",
  sub: "PER GRAM",
});
assertContains(
  "statbadge render emits 'normal' class for medium-length num",
  statbadgeNormal,
  "ovr-statbadge normal",
);

// Statbadge with tight-length num.
const statbadgeTight = statbadgeDef.render({
  label: "WEALTH",
  num: "₹13,40,00,000",
  sub: "TOTAL",
});
assertContains(
  "statbadge render emits 'tight' class for very long num",
  statbadgeTight,
  "ovr-statbadge tight",
);

// Sticker with short text.
const stickerRoomy = stickerDef.render({ text: "OK", sub: "" });
assertContains(
  "sticker render emits 'roomy' class for very short text",
  stickerRoomy,
  "ovr-sticker roomy",
);

// Stamp uses .ovr-stampimpr selector — review fix #1.
const stampOut = stampDef.render({
  text: "BAND!",
  sub: "RBI",
  tone: "alert",
});
assertContains(
  "stamp render emits 'ovr-stampimpr' class (NOT 'ovr-stamp')",
  stampOut,
  "ovr-stampimpr normal",
);
assertNotContains(
  "stamp render does NOT use 'ovr-stamp ' bare class",
  stampOut,
  '"ovr-stamp ',
);

// Scroll with short body.
const scrollOut = scrollDef.render({
  title: "RBI NOTICE",
  body: "SGB scheme discontinued.",
  stamp: "BAND",
});
assertContains(
  "scroll render emits 'roomy' class for short body",
  scrollOut,
  "ovr-scroll roomy",
);

// ════════════════════════════════════════════════════════════════
// 5. Visual fingerprint — at 1080 container, .num is 35-65px range
// ════════════════════════════════════════════════════════════════
//
// v0.28.2 — bumped upper bound 50→65 after the +30% anchored card
// scaling. Pre-v0.28.2 the .num was ~41px (3.8cqw × 10.8); post-
// scaling it's ~53px (4.94cqw × 10.8). The 35-65 range is still
// tight enough to flag silent halving (would land ~25px) or
// silent doubling (~106px); the bound just shifts to track the
// new "normal" baseline.

console.log("\n── 5. Visual fingerprint at simulated 1080-wide container ──\n");

// This is a SOURCE-text check, not a computed-style check. We
// extract the .ovr-statbadge.normal .num font-size cqw value, then
// multiply by 10.8 (the cqw → px conversion at 1080-wide container).
// Result should land in 35-65px range — a sanity check that the
// migration didn't silently halve / double the size.
//
// v0.29.0g — the font-size is now wrapped in
// `calc(max(13px, NNcqw) * var(--v29-size-mult, 1))`. Regex
// widened with an optional `calc(` prefix. The cqw value capture
// stays in the same group; the px-at-1080 calculation uses the
// raw cqw extraction (the multiplier defaults to 1 for v28 pieces
// — the smoke's reference context — so the px range is unchanged
// for the v28 fingerprint).
const statbadgeCss = statbadgeDef.css;
const numFontMatch = statbadgeCss.match(
  /\.ovr-statbadge\.normal\s+\.num\s*\{\s*font-size:\s*(?:calc\(\s*)?max\(\s*\d+px\s*,\s*([\d.]+)cqw\s*\)/,
);
if (!numFontMatch) {
  fail("could not parse .ovr-statbadge.normal .num font-size from source");
} else {
  const cqwValue = parseFloat(numFontMatch[1]);
  const pxAt1080 = cqwValue * 10.8;
  const inRange = pxAt1080 >= 35 && pxAt1080 <= 65;
  if (inRange) {
    pass(
      `statbadge .num at 1080-wide container: ${pxAt1080.toFixed(1)}px (in 35-65 range)`,
    );
  } else {
    fail(
      `statbadge .num at 1080-wide container: ${pxAt1080.toFixed(1)}px OUT of 35-65 range`,
    );
  }
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(`\n${passes} pass, ${failures} fail`);
process.exit(failures === 0 ? 0 : 1);
