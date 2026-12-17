// tests/v31_0aSidebySide.smoke.mjs
//
// v0.31.0a — P04 Side-by-side cookbook patterns.
//
// Static-fixture and programmatic guards covering the eight
// implementation surfaces in CHANGELOG-v0.31.0-a.md:
//
//   1. Card registration — sidebyside-numbers + sidebyside-proscons
//      registered, both gated to formatVersions: ["v29"],
//      category: "cookbook", recommendedCompositions:
//      ["split_vertical"]. Card-id literals present in source.
//   2. sidebyside-numbers render — empty / fully populated cases,
//      mood cycle through alert/success/neutral, winner flag emits
//      .sbs-verdict, HTML escape on user text, sensible defaultProps.
//   3. sidebyside-proscons render — empty / 1/2/3 bullet counts,
//      no <ul> when no bullets, mood + winner branches, default props.
//   4. Shared CSS (P04_SHARED_CSS) declared and concatenated into
//      both cards' css. .sbs / .sbs-tag / .sbs-label / .sbs-verdict
//      selectors present. .pane-primary / .pane-secondary stagger
//      selectors present. v29-slideUp / v29-fadeUp / v29-stampSlam
//      motion-verb references present. Variant markers
//      (.sbs-num-stat in numbers only, .sbs-bul in proscons only).
//   5. No new keyframes — baseStyles.ts does not declare @keyframes
//      sbs- or @keyframes p04-; renderer marker unchanged.
//   6. Parser look-map — both ids listed in
//      SUPPORTED_LOOKS_BY_ANIMATION.
//   7. Templates — name union widened, registry contains both,
//      TEMPLATE_ORDER appends both, TemplateInputs has leftPane?
//      and rightPane?, programmatic expandToScene for numbers +
//      proscons returns composition: "split_vertical", primary +
//      secondary populated with the right card id, props correctly
//      built, mood "editorial", captionPosition "lower", 3-bullet
//      clamp.
//   8. Inline editor branches present in SceneCard.tsx — both ids
//      handled before CARD_PROP_SCHEMAS short-circuit, numbers
//      editor references tag/label/num/sub/mood/winner, proscons
//      editor references bullet1/bullet2/bullet3, mood segmented
//      control with 3 buttons.
//   9. Planner block — header updated to "six landed", both new
//      template names appear in the v29 cookbook block AND in the
//      v29 schema literal, legacy `comparison` does NOT appear in
//      the v29 schema literal but DOES in v28, "Don't" rules
//      present, example JSON for both variants is valid JSON.
//  10. package.json on 0.31.0-a or later.
//
// Run with: tsx tests/v31_0aSidebySide.smoke.mjs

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
function assertDeepEq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) pass(name);
  else fail(`${name}: expected ${e}, got ${a}`);
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

const cssLibSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const parserSource = readFileSync(
  join(repoRoot, "packages/shared/src/data/compositionPlanParser.ts"),
  "utf8",
);
const sceneTemplatesSource = readFileSync(
  join(repoRoot, "packages/shared/src/data/sceneTemplates.ts"),
  "utf8",
);
const plannerSource = readFileSync(
  join(repoRoot, "packages/shared/src/data/compositionPlannerPrompt.js"),
  "utf8",
);
const sceneCardSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);
const baseStylesSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// ════════════════════════════════════════════════════════════════
// Module imports
// ════════════════════════════════════════════════════════════════

const cssLib = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const sceneTemplatesModule = await import(
  "../packages/shared/src/data/sceneTemplates.ts"
);
const plannerModule = await import(
  "../packages/shared/src/data/compositionPlannerPrompt.js"
);

const { CSS_ANIMATION_LIBRARY } = cssLib;
const { SCENE_TEMPLATES, listSceneTemplates, expandTemplate } =
  sceneTemplatesModule;
const { buildCompositionPlannerPrompt } = plannerModule;

const NUMBERS = CSS_ANIMATION_LIBRARY["sidebyside-numbers"];
const PROSCONS = CSS_ANIMATION_LIBRARY["sidebyside-proscons"];

// ════════════════════════════════════════════════════════════════
// (1) Card registration
// ════════════════════════════════════════════════════════════════

console.log("\n── (1) Card registration ──");

assertTruthy("CSS_ANIMATION_LIBRARY['sidebyside-numbers'] registered", !!NUMBERS);
assertTruthy("CSS_ANIMATION_LIBRARY['sidebyside-proscons'] registered", !!PROSCONS);

if (NUMBERS) {
  assertEq("sidebyside-numbers.id", NUMBERS.id, "sidebyside-numbers");
  assertEq("sidebyside-numbers.category", NUMBERS.category, "cookbook");
  assertDeepEq(
    "sidebyside-numbers.formatVersions",
    NUMBERS.formatVersions,
    ["v29"],
  );
  assertDeepEq(
    "sidebyside-numbers.recommendedCompositions",
    NUMBERS.recommendedCompositions,
    ["split_vertical"],
  );
  assertDeepEq(
    "sidebyside-numbers.supportedLooks",
    NUMBERS.supportedLooks,
    ["editorial"],
  );
}
if (PROSCONS) {
  assertEq("sidebyside-proscons.id", PROSCONS.id, "sidebyside-proscons");
  assertEq("sidebyside-proscons.category", PROSCONS.category, "cookbook");
  assertDeepEq(
    "sidebyside-proscons.formatVersions",
    PROSCONS.formatVersions,
    ["v29"],
  );
  assertDeepEq(
    "sidebyside-proscons.recommendedCompositions",
    PROSCONS.recommendedCompositions,
    ["split_vertical"],
  );
  assertDeepEq(
    "sidebyside-proscons.supportedLooks",
    PROSCONS.supportedLooks,
    ["editorial"],
  );
}

// ════════════════════════════════════════════════════════════════
// (2) sidebyside-numbers render
// ════════════════════════════════════════════════════════════════

console.log("\n── (2) sidebyside-numbers render ──");

if (NUMBERS) {
  // Empty render — all content fields blank, defaults to neutral mood.
  const empty = NUMBERS.render({});
  // v0.31.0g — widened from the literal `<div class="sbs"
  // data-mood="neutral">` to a prefix match. v0.31.0g adds a
  // `data-text-length="..."` attribute to the same element (the
  // hero-content bucket flows through into the .sbs root for
  // content-aware sizing); the original assertion pinned the exact
  // attribute string and tripped on the new attribute. The intent
  // — that .sbs renders with data-mood="neutral" by default — is
  // preserved by the prefix check, and the new data-text-length
  // attribute is independently covered by tests/v31_0gP04SizingPolish
  // .smoke.mjs §2.
  assertContains(
    "sidebyside-numbers(empty): root .sbs div with default neutral mood",
    empty,
    `<div class="sbs" data-mood="neutral"`,
  );
  assertNotContains(
    "sidebyside-numbers(empty): no .sbs-tag when tag blank",
    empty,
    "sbs-tag",
  );
  assertNotContains(
    "sidebyside-numbers(empty): no .sbs-num-stat when num blank",
    empty,
    "sbs-num-stat",
  );
  assertNotContains(
    "sidebyside-numbers(empty): no .sbs-verdict when winner false",
    empty,
    "sbs-verdict",
  );

  // Fully populated — alert mood, winner: false (no stamp).
  const alert = NUMBERS.render({
    tag: "PHYSICAL",
    label: "GOLDBAR",
    num: "0%",
    sub: "NO EXTRA",
    mood: "alert",
    winner: false,
  });
  assertContains(
    "sidebyside-numbers(alert): data-mood='alert'",
    alert,
    `data-mood="alert"`,
  );
  assertContains(
    "sidebyside-numbers(alert): .sbs-tag has PHYSICAL",
    alert,
    `<span class="sbs-tag">PHYSICAL</span>`,
  );
  assertContains(
    "sidebyside-numbers(alert): .sbs-label has GOLDBAR",
    alert,
    `<span class="sbs-label">GOLDBAR</span>`,
  );
  assertContains(
    "sidebyside-numbers(alert): .sbs-num-stat has 0%",
    alert,
    `<span class="sbs-num-stat">0%</span>`,
  );
  assertContains(
    "sidebyside-numbers(alert): .sbs-num-sub has NO EXTRA",
    alert,
    `<span class="sbs-num-sub">NO EXTRA</span>`,
  );
  assertNotContains(
    "sidebyside-numbers(alert, winner:false): no .sbs-verdict span",
    alert,
    "sbs-verdict",
  );

  // Success mood with winner — emits the ✓ stamp.
  const success = NUMBERS.render({
    tag: "SGB",
    label: "SOVEREIGN<br>BOND",
    num: "+2.5%",
    sub: "EVERY YEAR",
    mood: "success",
    winner: true,
  });
  assertContains(
    "sidebyside-numbers(success): data-mood='success'",
    success,
    `data-mood="success"`,
  );
  assertContains(
    "sidebyside-numbers(success): .sbs-verdict ✓ stamp emitted",
    success,
    `<span class="sbs-verdict">✓</span>`,
  );
  // Label allows raw <br> for line break — NOT escaped.
  assertContains(
    "sidebyside-numbers(success): label <br> rendered verbatim",
    success,
    `<span class="sbs-label">SOVEREIGN<br>BOND</span>`,
  );

  // Neutral fallback for unknown mood string.
  const unknownMood = NUMBERS.render({ mood: "bogus" });
  assertContains(
    "sidebyside-numbers(unknown mood): falls back to neutral",
    unknownMood,
    `data-mood="neutral"`,
  );

  // HTML escape on tag/num/sub (label is intentionally NOT escaped — <br>).
  const xss = NUMBERS.render({
    tag: "<script>",
    num: "<x>",
    sub: "a&b",
  });
  assertContains(
    "sidebyside-numbers: <script> in tag is HTML-escaped",
    xss,
    "&lt;script&gt;",
  );
  assertContains(
    "sidebyside-numbers: & in sub is HTML-escaped",
    xss,
    "a&amp;b",
  );

  // Defaults are sensible — at least mood + winner are set.
  assertTruthy(
    "sidebyside-numbers.defaultProps.mood is a known value",
    NUMBERS.defaultProps.mood === "alert" ||
      NUMBERS.defaultProps.mood === "success" ||
      NUMBERS.defaultProps.mood === "neutral",
  );
  assertEq(
    "sidebyside-numbers.defaultProps.winner === false",
    NUMBERS.defaultProps.winner,
    false,
  );
}

// ════════════════════════════════════════════════════════════════
// (3) sidebyside-proscons render
// ════════════════════════════════════════════════════════════════

console.log("\n── (3) sidebyside-proscons render ──");

if (PROSCONS) {
  // Empty render — all content blank.
  const empty = PROSCONS.render({});
  // v0.31.0g — widened from the literal `<div class="sbs"
  // data-mood="neutral">` to a prefix match for the same reason as
  // the numbers card above. See that comment for rationale.
  assertContains(
    "sidebyside-proscons(empty): root .sbs neutral mood",
    empty,
    `<div class="sbs" data-mood="neutral"`,
  );
  assertNotContains(
    "sidebyside-proscons(empty): no <ul> when no bullets",
    empty,
    "<ul",
  );
  assertNotContains(
    "sidebyside-proscons(empty): no .sbs-bul class when no bullets",
    empty,
    "sbs-bul",
  );

  // One bullet.
  const oneBullet = PROSCONS.render({ bullet1: "alpha" });
  assertContains(
    "sidebyside-proscons(1 bullet): <ul class='sbs-bul'> present",
    oneBullet,
    `<ul class="sbs-bul">`,
  );
  assertContains(
    "sidebyside-proscons(1 bullet): alpha rendered as <li>",
    oneBullet,
    `<li>alpha</li>`,
  );
  // Count <li> — exactly 1.
  assertEq(
    "sidebyside-proscons(1 bullet): exactly one <li>",
    (oneBullet.match(/<li>/g) || []).length,
    1,
  );

  // Three bullets, alert mood, winner stamp.
  const three = PROSCONS.render({
    tag: "22K",
    label: "SOFT GOLD",
    bullet1: "scratches fast",
    bullet2: "no daily wear",
    bullet3: "resize hard",
    mood: "alert",
    winner: true,
  });
  assertEq(
    "sidebyside-proscons(3 bullets): exactly three <li>",
    (three.match(/<li>/g) || []).length,
    3,
  );
  assertContains(
    "sidebyside-proscons(3 bullets): tag 22K",
    three,
    `<span class="sbs-tag">22K</span>`,
  );
  assertContains(
    "sidebyside-proscons(3 bullets): .sbs-verdict ✓ emitted",
    three,
    `<span class="sbs-verdict">✓</span>`,
  );

  // Defaults
  assertTruthy(
    "sidebyside-proscons.defaultProps.mood is a known value",
    PROSCONS.defaultProps.mood === "alert" ||
      PROSCONS.defaultProps.mood === "success" ||
      PROSCONS.defaultProps.mood === "neutral",
  );
  assertEq(
    "sidebyside-proscons.defaultProps.winner === false",
    PROSCONS.defaultProps.winner,
    false,
  );
}

// ════════════════════════════════════════════════════════════════
// (4) Shared CSS (P04_SHARED_CSS) and per-card CSS
// ════════════════════════════════════════════════════════════════

console.log("\n── (4) Shared + variant CSS ──");

assertContains(
  "cssAnimationLibrary.ts: P04_SHARED_CSS constant declared",
  cssLibSource,
  "const P04_SHARED_CSS",
);

if (NUMBERS && PROSCONS) {
  // Shared selectors must appear in both card CSS strings.
  const sharedSelectors = [
    ".sbs",
    ".sbs[data-mood=\"alert\"]",
    ".sbs[data-mood=\"success\"]",
    ".sbs[data-mood=\"neutral\"]",
    ".sbs-tag",
    ".sbs-label",
    ".sbs-verdict",
    ".pane-primary .sbs",
    ".pane-secondary .sbs",
  ];
  for (const sel of sharedSelectors) {
    assertContains(
      `sidebyside-numbers.css: contains shared selector "${sel}"`,
      NUMBERS.css,
      sel,
    );
    assertContains(
      `sidebyside-proscons.css: contains shared selector "${sel}"`,
      PROSCONS.css,
      sel,
    );
  }

  // Motion verb references (no new keyframes — see section 5).
  for (const verb of ["v29-slideUp", "v29-fadeUp", "v29-stampSlam"]) {
    assertContains(
      `sidebyside-numbers.css: references ${verb}`,
      NUMBERS.css,
      verb,
    );
    assertContains(
      `sidebyside-proscons.css: references ${verb}`,
      PROSCONS.css,
      verb,
    );
  }

  // Variant-specific markers.
  assertContains(
    "sidebyside-numbers.css: contains .sbs-num-stat",
    NUMBERS.css,
    ".sbs-num-stat",
  );
  assertContains(
    "sidebyside-numbers.css: contains .sbs-num-sub",
    NUMBERS.css,
    ".sbs-num-sub",
  );
  assertNotContains(
    "sidebyside-numbers.css: does NOT contain .sbs-bul",
    NUMBERS.css,
    ".sbs-bul",
  );

  assertContains(
    "sidebyside-proscons.css: contains .sbs-bul",
    PROSCONS.css,
    ".sbs-bul",
  );
  assertNotContains(
    "sidebyside-proscons.css: does NOT contain .sbs-num-stat",
    PROSCONS.css,
    ".sbs-num-stat",
  );
}

// ════════════════════════════════════════════════════════════════
// (5) No new keyframes — renderer / baseStyles untouched
// ════════════════════════════════════════════════════════════════

console.log("\n── (5) No new keyframes ──");

assertNotContains(
  "baseStyles.ts: does NOT declare @keyframes sbs-",
  baseStylesSource,
  "@keyframes sbs-",
);
assertNotContains(
  "baseStyles.ts: does NOT declare @keyframes p04-",
  baseStylesSource,
  "@keyframes p04-",
);
// Sanity — the verbs we DO reference are present (regression guard).
assertContains(
  "baseStyles.ts: still has @keyframes v29-slideUp",
  baseStylesSource,
  "@keyframes v29-slideUp",
);

// ════════════════════════════════════════════════════════════════
// (6) Parser look-map
// ════════════════════════════════════════════════════════════════

console.log("\n── (6) Parser look-map ──");

assertContains(
  "compositionPlanParser.ts: SUPPORTED_LOOKS_BY_ANIMATION has sidebyside-numbers",
  parserSource,
  `"sidebyside-numbers": ["editorial"]`,
);
assertContains(
  "compositionPlanParser.ts: SUPPORTED_LOOKS_BY_ANIMATION has sidebyside-proscons",
  parserSource,
  `"sidebyside-proscons": ["editorial"]`,
);

// ════════════════════════════════════════════════════════════════
// (7) Templates — registry, order, expandToScene
// ════════════════════════════════════════════════════════════════

console.log("\n── (7) Templates ──");

assertContains(
  "sceneTemplates.ts: SceneTemplateName union has sidebyside_numbers",
  sceneTemplatesSource,
  `"sidebyside_numbers"`,
);
assertContains(
  "sceneTemplates.ts: SceneTemplateName union has sidebyside_proscons",
  sceneTemplatesSource,
  `"sidebyside_proscons"`,
);
assertContains(
  "sceneTemplates.ts: TemplateInputs has leftPane field",
  sceneTemplatesSource,
  "leftPane?:",
);
assertContains(
  "sceneTemplates.ts: TemplateInputs has rightPane field",
  sceneTemplatesSource,
  "rightPane?:",
);

assertTruthy(
  "SCENE_TEMPLATES.sidebyside_numbers registered",
  !!SCENE_TEMPLATES.sidebyside_numbers,
);
assertTruthy(
  "SCENE_TEMPLATES.sidebyside_proscons registered",
  !!SCENE_TEMPLATES.sidebyside_proscons,
);

const order = listSceneTemplates().map((t) => t.name);
assertTruthy(
  "TEMPLATE_ORDER includes sidebyside_numbers",
  order.includes("sidebyside_numbers"),
);
assertTruthy(
  "TEMPLATE_ORDER includes sidebyside_proscons",
  order.includes("sidebyside_proscons"),
);

// Programmatic expansion — numbers variant.
{
  const expanded = expandTemplate("sidebyside_numbers", {
    leftPane: {
      tag: "PHYSICAL",
      label: "GOLDBAR",
      num: "0%",
      sub: "NO EXTRA",
      mood: "alert",
      winner: false,
    },
    rightPane: {
      tag: "SGB",
      label: "SOVEREIGN<br>BOND",
      num: "+2.5%",
      sub: "EVERY YEAR",
      mood: "success",
      winner: true,
    },
  });
  assertEq(
    "sidebyside_numbers template: composition === split_vertical",
    expanded.composition,
    "split_vertical",
  );
  assertEq(
    "sidebyside_numbers template: mood === editorial",
    expanded.mood,
    "editorial",
  );
  assertEq(
    "sidebyside_numbers template: captionPosition === lower",
    expanded.captionPosition,
    "lower",
  );
  assertEq(
    "sidebyside_numbers template: primary.kind === css_animation",
    expanded.primary?.kind,
    "css_animation",
  );
  assertEq(
    "sidebyside_numbers template: primary.cssAnimationId",
    expanded.primary?.cssAnimationId,
    "sidebyside-numbers",
  );
  assertEq(
    "sidebyside_numbers template: secondary.kind === css_animation",
    expanded.secondary?.kind,
    "css_animation",
  );
  assertEq(
    "sidebyside_numbers template: secondary.cssAnimationId",
    expanded.secondary?.cssAnimationId,
    "sidebyside-numbers",
  );
  const leftProps = expanded.primary?.cssAnimationProps ?? {};
  const rightProps = expanded.secondary?.cssAnimationProps ?? {};
  assertEq(
    "sidebyside_numbers: left pane num === '0%'",
    leftProps.num,
    "0%",
  );
  assertEq(
    "sidebyside_numbers: left pane mood === 'alert'",
    leftProps.mood,
    "alert",
  );
  assertEq(
    "sidebyside_numbers: left pane winner === false",
    leftProps.winner,
    false,
  );
  assertEq(
    "sidebyside_numbers: right pane sub === 'EVERY YEAR'",
    rightProps.sub,
    "EVERY YEAR",
  );
  assertEq(
    "sidebyside_numbers: right pane winner === true",
    rightProps.winner,
    true,
  );
  assertEq(
    "sidebyside_numbers: right pane mood === 'success'",
    rightProps.mood,
    "success",
  );
}

// Programmatic expansion — proscons variant + 3-bullet clamp.
{
  const expanded = expandTemplate("sidebyside_proscons", {
    leftPane: {
      tag: "22K",
      label: "SOFT GOLD",
      bullets: ["a", "b", "c", "d", "e"], // 5 bullets — must clamp to 3
      mood: "alert",
      winner: false,
    },
    rightPane: {
      tag: "18K",
      label: "HARD GOLD",
      bullets: ["x"],
      mood: "success",
      winner: true,
    },
  });
  assertEq(
    "sidebyside_proscons template: composition === split_vertical",
    expanded.composition,
    "split_vertical",
  );
  assertEq(
    "sidebyside_proscons template: primary.cssAnimationId",
    expanded.primary?.cssAnimationId,
    "sidebyside-proscons",
  );
  assertEq(
    "sidebyside_proscons template: secondary.cssAnimationId",
    expanded.secondary?.cssAnimationId,
    "sidebyside-proscons",
  );
  const leftProps = expanded.primary?.cssAnimationProps ?? {};
  const rightProps = expanded.secondary?.cssAnimationProps ?? {};
  // Bullets clamp at 3 — bullet4/bullet5 should not exist.
  assertEq("sidebyside_proscons clamp: bullet1", leftProps.bullet1, "a");
  assertEq("sidebyside_proscons clamp: bullet2", leftProps.bullet2, "b");
  assertEq("sidebyside_proscons clamp: bullet3", leftProps.bullet3, "c");
  assertEq(
    "sidebyside_proscons clamp: NO bullet4 emitted",
    leftProps.bullet4,
    undefined,
  );
  assertEq(
    "sidebyside_proscons clamp: NO bullet5 emitted",
    leftProps.bullet5,
    undefined,
  );
  // Single-bullet right side — bullet2/bullet3 should be empty strings.
  assertEq(
    "sidebyside_proscons sparse: bullet1 'x'",
    rightProps.bullet1,
    "x",
  );
  assertEq(
    "sidebyside_proscons sparse: bullet2 empty",
    rightProps.bullet2,
    "",
  );
  assertEq(
    "sidebyside_proscons: right pane winner === true",
    rightProps.winner,
    true,
  );
}

// Defensive: empty inputs still produce a valid scene shape.
{
  const expanded = expandTemplate("sidebyside_numbers", {});
  assertEq(
    "sidebyside_numbers(empty inputs): composition still split_vertical",
    expanded.composition,
    "split_vertical",
  );
  const leftProps = expanded.primary?.cssAnimationProps ?? {};
  assertEq(
    "sidebyside_numbers(empty inputs): left mood defaults to 'neutral'",
    leftProps.mood,
    "neutral",
  );
  assertEq(
    "sidebyside_numbers(empty inputs): left winner defaults to false",
    leftProps.winner,
    false,
  );
}

// ════════════════════════════════════════════════════════════════
// (8) Inline editor branches
// ════════════════════════════════════════════════════════════════

console.log("\n── (8) Inline editor branches ──");

// Both branches present.
assertContains(
  "SceneCard.tsx: 'sidebyside-numbers' branch present",
  sceneCardSource,
  `if (animId === "sidebyside-numbers")`,
);
assertContains(
  "SceneCard.tsx: 'sidebyside-proscons' branch present",
  sceneCardSource,
  `if (animId === "sidebyside-proscons")`,
);

// Both branches placed BEFORE the CARD_PROP_SCHEMAS short-circuit
// — verified by their offsets in the file.
{
  const numbersIdx = sceneCardSource.indexOf(`if (animId === "sidebyside-numbers")`);
  const prosconsIdx = sceneCardSource.indexOf(`if (animId === "sidebyside-proscons")`);
  const schemaIdx = sceneCardSource.indexOf(`if (animId in CARD_PROP_SCHEMAS)`);
  assertTruthy(
    "SceneCard.tsx: sidebyside-numbers branch BEFORE CARD_PROP_SCHEMAS",
    numbersIdx > 0 && schemaIdx > 0 && numbersIdx < schemaIdx,
  );
  assertTruthy(
    "SceneCard.tsx: sidebyside-proscons branch BEFORE CARD_PROP_SCHEMAS",
    prosconsIdx > 0 && schemaIdx > 0 && prosconsIdx < schemaIdx,
  );
}

// Numbers editor surfaces all the fields the card consumes.
{
  // Find the slice of the file that is the sidebyside-numbers
  // branch (between its 'if' and the 'sidebyside-proscons' branch).
  const start = sceneCardSource.indexOf(`if (animId === "sidebyside-numbers")`);
  const end = sceneCardSource.indexOf(`if (animId === "sidebyside-proscons")`);
  const slice = start >= 0 && end > start ? sceneCardSource.slice(start, end) : "";
  for (const key of ["tag:", "label:", "num:", "sub:", "mood:", "winner:"]) {
    assertContains(
      `SceneCard.tsx: sidebyside-numbers editor references ${key}`,
      slice,
      key,
    );
  }
  // Mood segmented control — three buttons.
  assertContains(
    "SceneCard.tsx: sidebyside-numbers editor has mood options [neutral, alert, success]",
    slice,
    `"neutral", "alert", "success"`,
  );
}

// Proscons editor surfaces bullet1/bullet2/bullet3 keys.
{
  const start = sceneCardSource.indexOf(`if (animId === "sidebyside-proscons")`);
  // End at the next top-level branch — the 'anchored cards' comment.
  const end = sceneCardSource.indexOf("v0.28.0e — anchored cards", start);
  const slice = start >= 0 && end > start ? sceneCardSource.slice(start, end) : "";
  for (const key of ["bullet${i}", "mood:", "winner:"]) {
    assertContains(
      `SceneCard.tsx: sidebyside-proscons editor references ${key}`,
      slice,
      key,
    );
  }
  assertContains(
    "SceneCard.tsx: sidebyside-proscons editor has mood options [neutral, alert, success]",
    slice,
    `"neutral", "alert", "success"`,
  );
}

// ════════════════════════════════════════════════════════════════
// (9) Planner block
// ════════════════════════════════════════════════════════════════

console.log("\n── (9) Planner block extension ──");

// Header updated.
//
// v0.31.0h — widened from literal "six landed" pin to a regex
// that accepts any landed-count word (two/four/six/eight/ten/...).
// Same pattern as the v0.31.0g RENDERER_VERSION widening (see
// CHANGELOG-v0.31.0-h.md §"Existing smoke widening"). v0.31.0g
// widened 5 prior-phase smokes from literal pins to floor checks;
// v0.31.0a's own "six landed" pin slipped through that pass and
// then trips on v0.31.0h's bump to "eight landed". The regex
// accepts any small-cardinal word so future cookbook bumps no
// longer trip this assertion.
{
  const m = plannerSource.match(
    /Cookbook patterns \(v29 — (zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty) landed/,
  );
  assertTruthy(
    `compositionPlannerPrompt.js: cookbook header has a "<N> landed" tag (got: ${m ? m[1] : "no match"})`,
    !!m,
  );
}
assertNotContains(
  "compositionPlannerPrompt.js: cookbook header no longer says 'four landed'",
  plannerSource,
  "v29 — four landed",
);

// New template entries surfaced.
assertContains(
  "compositionPlannerPrompt.js: cookbook block names `sidebyside_numbers`",
  plannerSource,
  "## \\`sidebyside_numbers\\`",
);
assertContains(
  "compositionPlannerPrompt.js: cookbook block names `sidebyside_proscons`",
  plannerSource,
  "## \\`sidebyside_proscons\\`",
);

// "Don't" rules present.
assertContains(
  "compositionPlannerPrompt.js: 'Don't use for ranked lists' rule present",
  plannerSource,
  "for ranked lists",
);
assertContains(
  "compositionPlannerPrompt.js: 'Don't use for sequential walkthroughs' rule present",
  plannerSource,
  "for sequential walkthroughs",
);
assertContains(
  "compositionPlannerPrompt.js: legacy-comparison redirect line present",
  plannerSource,
  "legacy \\`comparison\\` template",
);

// Build v29 + v28 prompts to verify gating.
const v29Piece = {
  rendererFormatVersion: "v29",
  brief: {
    audienceNote: "test",
    toneNote: "test",
    primaryPlatform: "instagram",
    targetDurationSec: 30,
  },
  scenes: [
    { id: "sc_1", voice: "test", visualBrief: "test", durationSec: 5 },
  ],
};
const v28Piece = { ...v29Piece, rendererFormatVersion: "v28" };
const v29Prompt = buildCompositionPlannerPrompt(v29Piece);
const v28Prompt = buildCompositionPlannerPrompt(v28Piece);

assertContains(
  "v29 prompt: schema literal includes sidebyside_numbers",
  v29Prompt,
  "sidebyside_numbers | sidebyside_proscons",
);
assertContains(
  "v29 prompt: still includes data_reveal in schema",
  v29Prompt,
  "hero_statement | data_reveal | lower_third_caption",
);
assertNotContains(
  "v29 prompt: schema literal does NOT contain ' comparison | '",
  v29Prompt,
  " comparison | ",
);
assertContains(
  "v28 prompt: schema literal STILL contains ' comparison | '",
  v28Prompt,
  " comparison | ",
);
assertNotContains(
  "v28 prompt: does NOT mention sidebyside_numbers",
  v28Prompt,
  "sidebyside_numbers",
);
assertNotContains(
  "v28 prompt: does NOT mention sidebyside_proscons",
  v28Prompt,
  "sidebyside_proscons",
);
assertNotContains(
  "v28 prompt: does NOT mention 'six landed' (v29-only cookbook block)",
  v28Prompt,
  "six landed",
);

// JSON validity of the two cookbook examples in the planner.
function extractJsonExample(prompt, templateName) {
  // Find the fenced ```json block that follows `## \`templateName\`` in
  // the cookbook section. The block starts with ```json and ends with
  // a line containing ```. The header-anchored search avoids false
  // matches against other JSON blocks in the prompt body.
  const headerNeedle = "## `" + templateName + "`";
  const headerIdx = prompt.indexOf(headerNeedle);
  if (headerIdx < 0) return null;
  const fenceOpenIdx = prompt.indexOf("```json", headerIdx);
  if (fenceOpenIdx < 0) return null;
  const bodyStart = fenceOpenIdx + "```json\n".length;
  const fenceCloseIdx = prompt.indexOf("\n```", bodyStart);
  if (fenceCloseIdx < 0) return null;
  return prompt.slice(bodyStart, fenceCloseIdx);
}
for (const tpl of ["sidebyside_numbers", "sidebyside_proscons"]) {
  const example = extractJsonExample(v29Prompt, tpl);
  assertTruthy(
    `v29 prompt: JSON example for ${tpl} present`,
    typeof example === "string" && example.length > 50,
  );
  if (example) {
    let parsed = null;
    let parseErr = null;
    try {
      parsed = JSON.parse(example);
    } catch (err) {
      parseErr = err;
    }
    assertTruthy(
      `v29 prompt: JSON example for ${tpl} parses successfully`,
      parsed !== null,
    );
    if (parsed) {
      assertEq(
        `v29 prompt: JSON example for ${tpl} has template field`,
        parsed.template,
        tpl,
      );
      assertTruthy(
        `v29 prompt: JSON example for ${tpl} has templateInputs.leftPane`,
        parsed.templateInputs && typeof parsed.templateInputs.leftPane === "object",
      );
      assertTruthy(
        `v29 prompt: JSON example for ${tpl} has templateInputs.rightPane`,
        parsed.templateInputs && typeof parsed.templateInputs.rightPane === "object",
      );
    }
  }
}

// ════════════════════════════════════════════════════════════════
// (10) package.json
// ════════════════════════════════════════════════════════════════

console.log("\n── (10) package.json ──");

assertTruthy(
  `package.json version is 0.31.0-a or later (got ${packageJson.version})`,
  /^0\.(3[1-9]|[4-9]\d)\./.test(packageJson.version) ||
    /^[1-9]/.test(packageJson.version),
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(`✓ v0.31.0a side-by-side smokes: ${passes} passed, 0 failed`);
  process.exit(0);
} else {
  console.error(
    `✗ v0.31.0a side-by-side smokes: ${passes} passed, ${failures} failed`,
  );
  process.exit(1);
}
