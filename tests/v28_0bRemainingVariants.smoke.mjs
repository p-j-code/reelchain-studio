// tests/v28_0bRemainingVariants.smoke.mjs
//
// v0.28.0b — remaining 5 in-hand overlay variants + classifier
// extensions + lab fixtures.
//
// Static-fixture guards covering the 5 new cards (infocard,
// polaroid, miniphone, coinstack, scroll), the 5 new keyframes
// (ovr-mat, ovr-slideUp, ovr-unfold, ic-grow, coin-drop, coin-lab,
// sc-stmp = 7 total but 2 from v0.28.0a stay as part of the same
// keyframe family), the 5 new classifier rules (polaroid →
// coinstack → miniphone → infocard → scroll, all gated on specific
// content shapes), and the 8-variant lab fixture set.
//
// Same fingerprint approach as v0.28.0a: substring-match
// distinctive CSS values that, if silently changed, would shift
// the spec-fidelity diff but might not surface in any other
// guard. v0.28.0b adds multi-element animation determinism
// (infocard's 5 bars, coinstack's 5 coins) — each :nth-child
// rule gets its own substring fingerprint.
//
// Run with: tsx tests/v28_0bRemainingVariants.smoke.mjs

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
function assertTruthy(name, actual) {
  if (actual) pass(name);
  else fail(`${name}: expected truthy, got ${JSON.stringify(actual)}`);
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
// v0.29.0g — added so the widened pins below can match either the
// v0.28.0d raw cqw form or the v0.29.0g calc()-wrapped form.
function assertRegex(name, str, regex) {
  if (typeof str === "string" && regex.test(str)) pass(name);
  else fail(`${name}: regex ${regex} did not match`);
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
const { CSS_ANIMATION_LIBRARY } = cssAnimModule;

const sceneTemplatesModule = await import(
  "../packages/shared/src/data/sceneTemplates.ts"
);
const { SCENE_TEMPLATES, listSceneTemplates } = sceneTemplatesModule;

const classifierModule = await import(
  "../packages/shared/src/data/templateClassifier.ts"
);
const { classifyTemplate } = classifierModule;

const labFixturesModule = await import("../apps/web/src/lib/labFixtures.ts");
const { LAB_CELLS } = labFixturesModule;

function buildFixtureBaseStyles() {
  return buildBaseStyles({
    style: { id: "brutalist", fonts: { display: "Anton", body: "Manrope" } },
    theme: {
      id: "gold-on-ink",
      ink: "#111",
      bone: "#f4ede4",
      accent: "#e8b41b",
      accentDeep: "#b8860b",
      accentGlow: "#ffd96b",
    },
    displayFontId: "Anton",
    bodyFontId: "Manrope",
  });
}

// ════════════════════════════════════════════════════════════════
// Task 1 — Fraunces in iframe font URL
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 1: Fraunces font in iframe ─────────────────────────");

const styles = buildFixtureBaseStyles();
assertContains(
  "baseStyles iframe font URL: includes Fraunces family",
  styles,
  "Fraunces",
);

// ════════════════════════════════════════════════════════════════
// Task 2 — 7 new keyframes in baseStyles
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 2: keyframes ───────────────────────────────────────");

// Entrance keyframes — fingerprinted via 0% and 100% stop transforms.
assertContains(
  "baseStyles: @keyframes ovr-mat declared",
  styles,
  "@keyframes ovr-mat",
);
assertContains(
  "ovr-mat 0% stop: scale(0.85) + blur(8px)",
  styles,
  "scale(0.85); opacity: 0; filter: blur(8px)",
);

assertContains(
  "baseStyles: @keyframes ovr-slideUp declared",
  styles,
  "@keyframes ovr-slideUp",
);
assertContains(
  "ovr-slideUp 0% stop: translate(-50%, 30%) scale(0.6)",
  styles,
  "translate(-50%, 30%) scale(0.6)",
);

assertContains(
  "baseStyles: @keyframes ovr-unfold declared",
  styles,
  "@keyframes ovr-unfold",
);
assertContains(
  "ovr-unfold 0% stop: rotateX(-90deg)",
  styles,
  "rotateX(-90deg)",
);

// Card-specific keyframes
assertContains(
  "baseStyles: @keyframes ic-grow declared",
  styles,
  "@keyframes ic-grow",
);
assertContains("ic-grow keyframe: scaleY end-state", styles, "scaleY(1)");

assertContains(
  "baseStyles: @keyframes coin-drop declared",
  styles,
  "@keyframes coin-drop",
);
assertContains(
  "coin-drop 0% stop: translateY(-180%)",
  styles,
  "translateY(-180%)",
);

assertContains(
  "baseStyles: @keyframes coin-lab declared",
  styles,
  "@keyframes coin-lab",
);

assertContains(
  "baseStyles: @keyframes sc-stmp declared",
  styles,
  "@keyframes sc-stmp",
);
assertContains(
  "sc-stmp 0% stop: rotate(40deg) scale(2)",
  styles,
  "rotate(40deg) scale(2)",
);

// ════════════════════════════════════════════════════════════════
// Task 3 — 5 new card defs in CSS_ANIMATION_LIBRARY
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 3: card defs ───────────────────────────────────────");

const expectedV28bCards = [
  "anchored_infocard",
  "anchored_polaroid",
  "anchored_miniphone",
  "anchored_coinstack",
  "anchored_scroll",
];

for (const key of expectedV28bCards) {
  const def = CSS_ANIMATION_LIBRARY[key];
  assertTruthy(`CSS_ANIMATION_LIBRARY contains key '${key}'`, !!def);
  if (def) {
    assertEq(
      `${key}.composition === 'anchored_overlay'`,
      def.composition,
      "anchored_overlay",
    );
    // v0.29.0g — formatVersions widened from ["v28"] to ["v28", "v29"]
    // so anchored cards remain available in v29 piece pickers. The
    // pin here is now "includes v28" rather than strict equality on
    // ["v28"]; the v28 inclusion is what this v0.28.0b smoke
    // originally guarded and that contract still holds.
    assertEq(
      `${key}.formatVersions includes 'v28'`,
      def.formatVersions?.includes("v28"),
      true,
    );
  }
}

// 3a — anchored_infocard fingerprints (v0.28.0d cqw migration)
const infocardCss = CSS_ANIMATION_LIBRARY["anchored_infocard"]?.css ?? "";
// v0.29.0g — anchored cards' size declarations use
// calc(<orig> * var(--v29-size-mult, 1)). Pin widened to accept
// either form; the cqw value is still what's enforced.
assertRegex(
  "infocard: width: 22.1cqw (v0.28.0d cqw, v0.29.0g calc() wrapper allowed)",
  infocardCss,
  /width:\s*(?:22\.1cqw|calc\(22\.1cqw\s*\*\s*var\(--v29-size-mult)/,
);
assertContains(
  "infocard: 0.33cqw solid var(--gold) border (v0.28.0d cqw)",
  infocardCss,
  "border: 0.33cqw solid var(--gold)",
);
assertContains(
  "infocard: card animation cubic-bezier(0.25,1.7,0.4,1)",
  infocardCss,
  "cubic-bezier(0.25,1.7,0.4,1)",
);
assertContains(
  "infocard: bar transform-origin: bottom",
  infocardCss,
  "transform-origin: bottom",
);
assertContains(
  "infocard: bar(1) animation 0.9s delay",
  infocardCss,
  "animation: ic-grow 0.3s ease 0.9s forwards",
);
assertContains(
  "infocard: bar(5) animation 1.3s delay",
  infocardCss,
  "animation: ic-grow 0.3s ease 1.3s forwards",
);
assertContains(
  "infocard: cap font Fraunces italic",
  infocardCss,
  "font-family: 'Fraunces', serif",
);

// Render fingerprint — 5 bars emitted
{
  const html = CSS_ANIMATION_LIBRARY["anchored_infocard"]?.render(
    CSS_ANIMATION_LIBRARY["anchored_infocard"].defaultProps,
  );
  const barCount = (html.match(/class="ic-bar"/g) ?? []).length;
  assertEq(
    "infocard render: emits exactly 5 ic-bar elements",
    barCount,
    5,
  );
  assertContains("infocard render: contains '14%' num", html, "14%");
  assertContains(
    "infocard render: contains 'p.a.' numSub in span",
    html,
    "<span> p.a.</span>",
  );
}

// 3b — anchored_polaroid fingerprints (v0.28.0d cqw migration)
const polaroidCss = CSS_ANIMATION_LIBRARY["anchored_polaroid"]?.css ?? "";
// v0.29.0g — see infocard widening above.
assertRegex(
  "polaroid: width: 20.8cqw (v0.28.0d cqw, v0.29.0g calc() wrapper allowed)",
  polaroidCss,
  /width:\s*(?:20\.8cqw|calc\(20\.8cqw\s*\*\s*var\(--v29-size-mult)/,
);
assertContains(
  "polaroid: background #FAF7F0 (cream)",
  polaroidCss,
  "background: #FAF7F0",
);
assertContains(
  "polaroid: pl-img aspect-ratio: 1",
  polaroidCss,
  "aspect-ratio: 1",
);
assertContains(
  "polaroid: animation cubic-bezier(0.5,0.5,0.5,1)",
  polaroidCss,
  "cubic-bezier(0.5,0.5,0.5,1)",
);
assertContains(
  "polaroid: .has-image suppresses ::after silhouette",
  polaroidCss,
  ".has-image .pl-img::after",
);

// Render mode tests — placeholder vs has-image
{
  const placeholder =
    CSS_ANIMATION_LIBRARY["anchored_polaroid"]?.render({
      caption: "Test caption",
    }) ?? "";
  // v0.28.0d: content-length class ('normal' default at 0d) is emitted
  // on every anchored card root. Polaroid placeholder mode no longer
  // ends with bare "ovr-polaroid>" — the class string is
  // "ovr-polaroid <bucket>".
  // v0.29.0i: contentDensityClass switch widened to return measured
  // buckets for polaroid (caption.length > 28 → tight, ≤ 14 → roomy).
  // The fixture above uses caption "Test caption" (12 chars ≤ 14) so
  // it now buckets as "roomy". Loosened the pin to accept any of the
  // three buckets on the card root — what we actually care about here
  // is that the bucket class IS emitted, not which specific bucket.
  if (
    /class="ovr ovr-polaroid (tight|normal|roomy)"/.test(placeholder)
  ) {
    pass(
      "polaroid placeholder mode: ovr-polaroid + density-bucket class (tight|normal|roomy)",
    );
  } else {
    fail(
      `polaroid placeholder mode: expected ovr-polaroid + density-bucket class, got: ${placeholder.slice(0, 200)}`,
    );
  }
  assertNotContains(
    "polaroid placeholder mode: .has-image NOT applied",
    placeholder,
    "has-image",
  );

  const withImage =
    CSS_ANIMATION_LIBRARY["anchored_polaroid"]?.render({
      caption: "Test",
      image: "https://example.com/photo.jpg",
    }) ?? "";
  assertContains(
    "polaroid image mode: .has-image class applied",
    withImage,
    "ovr-polaroid has-image",
  );
  assertContains(
    "polaroid image mode: background-image style set",
    withImage,
    "background-image: url('https://example.com/photo.jpg')",
  );
}

// 3c — anchored_miniphone fingerprints (v0.28.0d cqw migration)
const miniphoneCss = CSS_ANIMATION_LIBRARY["anchored_miniphone"]?.css ?? "";
// v0.29.0g — see infocard widening above.
assertRegex(
  "miniphone: width: 13cqw (v0.28.0d cqw, v0.29.0g calc() wrapper allowed)",
  miniphoneCss,
  /width:\s*(?:13cqw|calc\(13cqw\s*\*\s*var\(--v29-size-mult)/,
);
assertContains(
  "miniphone: aspect-ratio: 9/19",
  miniphoneCss,
  "aspect-ratio: 9/19",
);
assertContains(
  "miniphone: screen inset 2.21cqw 0.72cqw 0.72cqw (v0.28.0d cqw)",
  miniphoneCss,
  "inset: 2.21cqw 0.72cqw 0.72cqw",
);
assertContains(
  "miniphone: screen gradient #161616 → #0a0a0a",
  miniphoneCss,
  "background: linear-gradient(180deg, #161616, #0a0a0a)",
);
assertContains(
  "miniphone: animation cubic-bezier(0.25,1.5,0.5,1)",
  miniphoneCss,
  "cubic-bezier(0.25,1.5,0.5,1)",
);

// Render fingerprint — 6 chart bars (NOT 5)
{
  const html = CSS_ANIMATION_LIBRARY["anchored_miniphone"]?.render(
    CSS_ANIMATION_LIBRARY["anchored_miniphone"].defaultProps,
  );
  // Count <span style="height: ...%"> elements inside .mp-chart.
  const chartMatch = html.match(/<div class="mp-chart">([\s\S]*?)<\/div>/);
  const barCount = chartMatch
    ? (chartMatch[1].match(/<span style="height/g) ?? []).length
    : 0;
  assertEq("miniphone render: emits exactly 6 chart bars", barCount, 6);
}

// 3d — anchored_coinstack fingerprints (v0.28.0d cqw migration)
const coinstackCss = CSS_ANIMATION_LIBRARY["anchored_coinstack"]?.css ?? "";
// v0.29.0g — see infocard widening above.
assertRegex(
  "coinstack: width: 11.7cqw (v0.28.0d cqw, v0.29.0g calc() wrapper allowed)",
  coinstackCss,
  /width:\s*(?:11\.7cqw|calc\(11\.7cqw\s*\*\s*var\(--v29-size-mult)/,
);
assertContains(
  "coinstack: coin radial gradient",
  coinstackCss,
  "radial-gradient(ellipse at 50% 30%, var(--gold-glow)",
);
assertContains(
  "coinstack: coin shadow stack inset (v0.28.0d cqw)",
  coinstackCss,
  "inset 0 -0.52cqw 0.65cqw rgba(0,0,0,0.3)",
);
assertContains(
  "coinstack: drop animation cubic-bezier(0.5,1.4,0.5,1)",
  coinstackCss,
  "cubic-bezier(0.5,1.4,0.5,1)",
);

// CRITICAL: :nth-child indices — must be (2)–(6), NOT (1)–(5)
// (the v0.28.0b spec-bug fix per CHANGELOG). Position values are
// now in cqw (v0.28.0d migration); the index sequence is preserved.
assertContains(
  "coinstack: :nth-child(2) bottom: 0 (lowest coin, v0.28.0b index shift)",
  coinstackCss,
  ":nth-child(2) { bottom: 0; }",
);
assertContains(
  "coinstack: :nth-child(6) bottom: 7.35cqw (highest coin, v0.28.0d cqw)",
  coinstackCss,
  ":nth-child(6) { bottom: 7.35cqw; }",
);
// Negative guard — verify the buggy spec :nth-child(1) → coin
// pattern was NOT preserved (label is :nth-child(1), not a coin)
assertNotContains(
  "coinstack: :nth-child(1) is NOT a coin position rule (the spec bug)",
  coinstackCss,
  ":nth-child(1) { bottom:",
);

// Render: count argument honoured
{
  const html = CSS_ANIMATION_LIBRARY["anchored_coinstack"]?.render({
    count: 5,
    label: "+ ₹47,000",
  });
  const coinCount = (html.match(/<div class="coin"><\/div>/g) ?? []).length;
  assertEq("coinstack render: emits 5 coins for count=5", coinCount, 5);
}
{
  const html = CSS_ANIMATION_LIBRARY["anchored_coinstack"]?.render({
    count: 3,
    label: "₹6 lakh",
  });
  const coinCount = (html.match(/<div class="coin"><\/div>/g) ?? []).length;
  assertEq("coinstack render: emits 3 coins for count=3", coinCount, 3);
}
{
  const html = CSS_ANIMATION_LIBRARY["anchored_coinstack"]?.render({
    count: 99,
    label: "many",
  });
  const coinCount = (html.match(/<div class="coin"><\/div>/g) ?? []).length;
  assertEq(
    "coinstack render: clamps count=99 to 5 coins",
    coinCount,
    5,
  );
}

// 3e — anchored_scroll fingerprints
const scrollCss = CSS_ANIMATION_LIBRARY["anchored_scroll"]?.css ?? "";
assertContains(
  "scroll: cream gradient #faf2dc → #e8d5a0",
  scrollCss,
  "background: linear-gradient(180deg, #faf2dc, #e8d5a0)",
);
assertContains(
  "scroll: .hl highlight rgba(230,57,70,0.25)",
  scrollCss,
  "rgba(230,57,70,0.25)",
);
assertContains(
  "scroll: stamp transform: rotate(8deg)",
  scrollCss,
  "transform: rotate(8deg)",
);
assertContains(
  "scroll: unfold animation cubic-bezier(0.25,1.3,0.5,1)",
  scrollCss,
  "cubic-bezier(0.25,1.3,0.5,1)",
);
assertContains(
  "scroll: stamp animation 1.2s delay",
  scrollCss,
  "animation: sc-stmp 0.4s cubic-bezier(0.25,1.8,0.5,1) 1.2s forwards",
);

// Render: body is RAW HTML (not escaped — trust boundary)
{
  const html = CSS_ANIMATION_LIBRARY["anchored_scroll"]?.render({
    title: "RBI NOTICE",
    body: 'SGB <span class="hl">discontinued</span> notice',
    stamp: "BAND",
  });
  // Verify <span class="hl"> stays as raw markup (not escaped to &lt;span&gt;).
  assertContains(
    "scroll: body's <span class=\"hl\"> renders as raw HTML",
    html,
    '<span class="hl">discontinued</span>',
  );
  assertNotContains(
    "scroll: body's < / > NOT escaped to &lt; / &gt;",
    html,
    "&lt;span",
  );
}

// Render: stamp omitted when missing
{
  const html = CSS_ANIMATION_LIBRARY["anchored_scroll"]?.render({
    title: "RBI",
    body: "...",
  });
  assertNotContains(
    "scroll: omits <div class=\"sc-stamp\"> when stamp prop missing",
    html,
    "sc-stamp",
  );
}

// ════════════════════════════════════════════════════════════════
// Task 4 — 5 new templates in SCENE_TEMPLATES
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 4: scene templates ─────────────────────────────────");

const expectedV28bTemplates = [
  "anchored_infocard",
  "anchored_polaroid",
  "anchored_miniphone",
  "anchored_coinstack",
  "anchored_scroll",
];
for (const n of expectedV28bTemplates) {
  assertTruthy(
    `SCENE_TEMPLATES contains key '${n}'`,
    !!SCENE_TEMPLATES[n],
  );
}

// Total registry: 5 (v27) + 3 (v28a) + 5 (v28b) = 13 at v0.28.0b
// shipping. Loosened to >= 13 in v0.29.0e — newer phases (v0.29.0c
// adds 2 cookbook templates → 15; v0.29.0e adds 2 more → 17) keep
// extending the registry, but this smoke's concern is the v28b
// floor. Pinning the exact count couples this smoke to every
// future phase that adds a template; >= keeps the v28b guarantee
// intact without that coupling.
{
  const total = Object.keys(SCENE_TEMPLATES).length;
  if (total >= 13) {
    pass(`SCENE_TEMPLATES has >= 13 entries (5 v27 + 3 v28a + 5 v28b floor; got ${total})`);
  } else {
    fail(`SCENE_TEMPLATES has >= 13 entries: expected >= 13, got ${total}`);
  }
}
{
  const len = listSceneTemplates().length;
  if (len >= 13) {
    pass(`listSceneTemplates length >= 13 (got ${len})`);
  } else {
    fail(`listSceneTemplates length >= 13: expected >= 13, got ${len}`);
  }
}

// Sample expansion — coinstack uses handY=75 default
{
  const expanded = SCENE_TEMPLATES["anchored_coinstack"].expandToScene({
    count: 5,
    label: "+ ₹47,000",
  });
  assertEq(
    "coinstack template: composition === 'anchored_overlay'",
    expanded.composition,
    "anchored_overlay",
  );
  assertEq(
    "coinstack template: secondary.cssAnimationId === 'anchored_coinstack'",
    expanded.secondary?.cssAnimationId,
    "anchored_coinstack",
  );
  assertEq("coinstack template: handY default === 75", expanded.handY, 75);
}

// Sample expansion — scroll keeps body raw (not escaped at template layer)
{
  const expanded = SCENE_TEMPLATES["anchored_scroll"].expandToScene({
    title: "RBI",
    body: 'foo <span class="hl">bar</span>',
  });
  assertEq(
    "scroll template: secondary props.body preserves raw HTML",
    expanded.secondary?.cssAnimationProps?.body,
    'foo <span class="hl">bar</span>',
  );
}

// Sample expansion — polaroid passes image prop only when present
{
  const noImage = SCENE_TEMPLATES["anchored_polaroid"].expandToScene({
    caption: "test",
  });
  assertEq(
    "polaroid template (no image): props.image is absent",
    noImage.secondary?.cssAnimationProps?.image,
    undefined,
  );
  const withImage = SCENE_TEMPLATES["anchored_polaroid"].expandToScene({
    caption: "test",
    image: "https://x.com/pic.jpg",
  });
  assertEq(
    "polaroid template (image): props.image threads through",
    withImage.secondary?.cssAnimationProps?.image,
    "https://x.com/pic.jpg",
  );
}

// ════════════════════════════════════════════════════════════════
// Task 5 — Classifier extended routing
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 5: classifier v0.28.0b routing ─────────────────────");

// 5a — image asset → polaroid (highest priority)
{
  const r = classifyTemplate(
    "ye photo dekho",
    "middle",
    "v28",
    { hasImageAsset: true },
  );
  assertEq(
    "classifier: image asset → anchored_polaroid",
    r.template,
    "anchored_polaroid",
  );
  assertEq(
    "polaroid input: caption derived from voice",
    r.inputs.caption,
    "ye photo dekho",
  );
}
{
  // Image asset wins over numeric — voice has both number and image
  const r = classifyTemplate(
    "₹13,400 wala photo",
    "middle",
    "v28",
    { hasImageAsset: true },
  );
  assertEq(
    "classifier: image asset wins over numeric content",
    r.template,
    "anchored_polaroid",
  );
}

// 5b — multi-row money flow → coinstack
{
  const r = classifyTemplate(
    "Har month ₹5,000 invest karo",
    "middle",
    "v28",
  );
  assertEq(
    "classifier: monthly investment → anchored_coinstack",
    r.template,
    "anchored_coinstack",
  );
  assertContains(
    "coinstack input: label contains '₹5,000'",
    r.inputs.label,
    "₹5,000",
  );
  assertEq("coinstack input: handY === 75", r.inputs.handY, 75);
}
{
  const r = classifyTemplate(
    "10 saal mein ₹10 lakh",
    "middle",
    "v28",
  );
  assertEq(
    "classifier: '10 saal' money flow → anchored_coinstack",
    r.template,
    "anchored_coinstack",
  );
}

// 5c — number + trend → infocard
{
  const r = classifyTemplate(
    "5 saal mein 14% CAGR",
    "middle",
    "v28",
  );
  assertEq(
    "classifier: number + CAGR → anchored_infocard",
    r.template,
    "anchored_infocard",
  );
  assertEq("infocard input: num === '14%'", r.inputs.num, "14%");
  assertEq("infocard input: icon === '↑'", r.inputs.icon, "↑");
  assertContains(
    "infocard input: label contains 'CAGR'",
    r.inputs.label,
    "CAGR",
  );
  assertContains(
    "infocard input: label has time-frame '5YR'",
    r.inputs.label,
    "5YR",
  );
}
{
  const r = classifyTemplate(
    "8% loss hua last month",
    "middle",
    "v28",
  );
  assertEq(
    "classifier: number + loss → infocard",
    r.template,
    "anchored_infocard",
  );
  assertEq("infocard input: icon === '↓' for loss", r.inputs.icon, "↓");
}

// 5d — authority → scroll
{
  const r = classifyTemplate(
    "RBI ne SGB band kar diya 21 Feb se",
    "middle",
    "v28",
  );
  assertEq(
    "classifier: RBI authority → anchored_scroll",
    r.template,
    "anchored_scroll",
  );
  assertContains(
    "scroll input: title contains 'RBI'",
    r.inputs.title,
    "RBI",
  );
  // 'banned' / 'band' in voice → auto-stamp 'BAND'
  assertEq(
    "scroll input: stamp === 'BAND' for banned content",
    r.inputs.stamp,
    "BAND",
  );
}
{
  const r = classifyTemplate(
    "Government notification jari hua hai",
    "middle",
    "v28",
  );
  assertEq(
    "classifier: government notification → scroll",
    r.template,
    "anchored_scroll",
  );
}

// 5e — app + numeric → miniphone
{
  const r = classifyTemplate(
    "Zerodha app pe rate ₹13,400 dikha raha hai",
    "middle",
    "v28",
  );
  assertEq(
    "classifier: Zerodha app + numeric → anchored_miniphone",
    r.template,
    "anchored_miniphone",
  );
  assertEq(
    "miniphone input: appLabel === 'ZERODHA'",
    r.inputs.appLabel,
    "ZERODHA",
  );
  assertEq(
    "miniphone input: rate === '₹13,400'",
    r.inputs.rate,
    "₹13,400",
  );
}

// Regression — v0.28.0a routes still work
{
  const r = classifyTemplate("ASLI", "middle", "v28");
  assertEq(
    "regression: bare verdict 'ASLI' → anchored_sticker",
    r.template,
    "anchored_sticker",
  );
}
{
  const r = classifyTemplate(
    "Aaj rate hai ₹13,400 per gram",
    "middle",
    "v28",
  );
  // "per gram" doesn't match V28_MONEY_FLOW (which expects "per
  // month" / "monthly" / "saal" / "year" — recurring/accumulating
  // contexts). It DOES match V28_NUMERIC. With no money-flow / app /
  // trend / authority gating fired, falls through to statbadge.
  assertEq(
    "regression: plain rate (no flow/trend/app) → statbadge",
    r.template,
    "anchored_statbadge",
  );
}
{
  const r = classifyTemplate(
    "BIS hallmark certified",
    "middle",
    "v28",
  );
  assertEq(
    "regression: cert mention → anchored_stamp",
    r.template,
    "anchored_stamp",
  );
}

// v27 regression — same voices route to v27 templates
{
  const r = classifyTemplate(
    "Aaj rate hai ₹13,400 per gram",
    "middle",
    "v27",
  );
  assertEq(
    "v27 regression: rate → hero_statement",
    r.template,
    "hero_statement",
  );
}

// SGB-style 3-numeric reel: at least 2 different variants across
// the three numeric beats. This is the actual product win of
// v0.28.0b — the SGB monotony from v0.28.0a should be gone.
{
  const lines = [
    "Aaj rate hai ₹13,400 per gram", // → statbadge (plain numeric)
    "5 saal mein 14% CAGR", // → infocard (number + trend)
    "Har month ₹5,000 daal do to ₹47,000 banta hai", // → coinstack (money flow)
  ];
  const templates = lines.map(
    (v) => classifyTemplate(v, "middle", "v28").template,
  );
  const unique = new Set(templates);
  assertTruthy(
    `SGB-shape reel: at least 2 different v28 variants (got ${JSON.stringify(templates)})`,
    unique.size >= 2,
  );
  assertTruthy(
    "SGB-shape reel: includes anchored_infocard",
    templates.includes("anchored_infocard"),
  );
  assertTruthy(
    "SGB-shape reel: includes anchored_coinstack",
    templates.includes("anchored_coinstack"),
  );
}

// ════════════════════════════════════════════════════════════════
// Task 6 — Lab fixtures
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 6: lab fixtures ────────────────────────────────────");

const v28LabIds = [
  "v28_anchored_statbadge_demo",
  "v28_anchored_infocard_demo",
  "v28_anchored_polaroid_demo",
  "v28_anchored_sticker_demo",
  "v28_anchored_miniphone_demo",
  "v28_anchored_coinstack_demo",
  "v28_anchored_scroll_demo",
  "v28_anchored_stamp_demo",
];

for (const id of v28LabIds) {
  const cell = LAB_CELLS.find((c) => c.id === id);
  assertTruthy(`LAB_CELLS contains v28 fixture '${id}'`, !!cell);
  if (cell) {
    assertEq(
      `${id}: composition === 'anchored_overlay'`,
      cell.composition,
      "anchored_overlay",
    );
    assertEq(
      `${id}: rendererFormatVersion === 'v28'`,
      cell.rendererFormatVersion,
      "v28",
    );
  }
}

// Coinstack uses handY=75 per spec demo
{
  const cell = LAB_CELLS.find(
    (c) => c.id === "v28_anchored_coinstack_demo",
  );
  assertEq(
    "coinstack lab fixture: handY === 75 (spec deviation from default 70)",
    cell?.handY,
    75,
  );
}

// Spec demo content fingerprints
{
  const cell = LAB_CELLS.find(
    (c) => c.id === "v28_anchored_statbadge_demo",
  );
  // The expanded scene's secondary.cssAnimationProps contains the
  // actual content the card renders. We pull from there.
  const props = cell?.secondary?.cssAnimationProps;
  assertEq("statbadge fixture: num === '₹13,400'", props?.num, "₹13,400");
  assertEq("statbadge fixture: sub === 'PER GRAM'", props?.sub, "PER GRAM");
}
{
  const cell = LAB_CELLS.find(
    (c) => c.id === "v28_anchored_infocard_demo",
  );
  const props = cell?.secondary?.cssAnimationProps;
  assertEq("infocard fixture: num === '14%'", props?.num, "14%");
  assertEq(
    "infocard fixture: cap === 'Gold beat Nifty 5 saal'",
    props?.cap,
    "Gold beat Nifty 5 saal",
  );
}
{
  const cell = LAB_CELLS.find(
    (c) => c.id === "v28_anchored_scroll_demo",
  );
  const props = cell?.secondary?.cssAnimationProps;
  assertContains(
    "scroll fixture: body contains <span class=\"hl\">discontinued</span>",
    props?.body,
    '<span class="hl">discontinued</span>',
  );
  assertEq("scroll fixture: stamp === 'BAND'", props?.stamp, "BAND");
}

// ════════════════════════════════════════════════════════════════
// Task 7 — Determinism (multi-element animations)
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 7: deterministic render ────────────────────────────");

// Render each v28b card twice — outputs must be byte-identical.
for (const key of expectedV28bCards) {
  const def = CSS_ANIMATION_LIBRARY[key];
  if (!def) continue;
  const a = def.render(def.defaultProps);
  const b = def.render(def.defaultProps);
  assertEq(`${key}: render is deterministic`, a, b);
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(`\n──────────────────────────────────────────────────────────`);
console.log(`Total: ${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
