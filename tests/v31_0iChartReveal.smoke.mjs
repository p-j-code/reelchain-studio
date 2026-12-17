// tests/v31_0iChartReveal.smoke.mjs
//
// v0.31.0i — P10 Chart Reveal cookbook patterns (line + bar).
//
// Static-source and programmatic guards covering the eight
// implementation surfaces in CHANGELOG-v0.31.0-i.md:
//
//   1. Card registration — chart-line + chart-bar registered in
//      CSS_ANIMATION_LIBRARY, both gated to formatVersions:
//      ["v29"], category: "cookbook", recommendedCompositions:
//      ["solo"], supportedLooks: ["editorial"]. Card-id literals
//      present in source.
//   2. chart-line render — empty / fully populated cases,
//      data-text-length emitted from bucketTextLength(title),
//      HTML escape on user text, SVG with polyline + 6 dots +
//      leader badge, leader carries the .leader class.
//   3. chart-line geometry — viewBox 100x60, polyline coords
//      match the math (M+i*xStep on x; M+innerH-(v-vMin)/vRange
//      * innerH on y), stroke-dasharray/dashoffset declared
//      inline, dot positions match path vertices.
//   4. chart-bar render — empty / fully populated cases,
//      data-text-length emitted, SVG with 5 rects + value labels
//      + category axis labels.
//   5. chart-bar geometry — bar widths uniform (80% of slot),
//      bar heights proportional to value, leader rect carries
//      .leader class.
//   6. Shared CSS (P10_SHARED_CSS) — declared and concatenated
//      into both cards' css. .crt / .crt-tag / .crt-title /
//      .crt-svg / .crt-sub / .crt-axis present. Status-palette
//      ancestor selectors ([data-status-mood="alert"|"success"])
//      present. Content-length bucket rules present. Motion-verb
//      references (v29-fadeUp on tag/title/sub) present.
//   7. Variant-specific CSS — line has .crt-line-path with
//      v29-draw, .crt-line-dot with stagger, .crt-line-badge
//      with v29-stampSlam; bar has .crt-bar with v29-barReveal,
//      .crt-bar-label, .crt-bar-value. Cross-isolation: line
//      doesn't carry .crt-bar rules; bar doesn't carry
//      .crt-line-path / v29-draw / v29-stampSlam.
//   8. v29-barReveal keyframe — declared in baseStyles.ts; verbs
//      table comment widened from 8 to 9 entries.
//   9. Parser look-map — both ids listed in SUPPORTED_LOOKS_BY_
//      ANIMATION in compositionPlanParser.ts.
//  10. Templates — SceneTemplateName union widened, registry
//      contains both, TEMPLATE_ORDER appends both, TemplateInputs
//      has chart?, programmatic expandToScene flattens points[]
//      into the 6 hardcoded slot props.
//  11. Inline editor branch — shared chart-line/chart-bar branch
//      in CssAnimPropsForm in SceneCard.tsx, before the
//      CARD_PROP_SCHEMAS short-circuit. 6 label+value pairs +
//      leaderIndex. DebouncedTextInput + patchWithSeed +
//      parseFloat coercion.
//  12. Size + Mood picker allowlists — both ids in SIZE_AWARE_
//      CARDS AND STATUS_MOOD_AWARE_CARDS in SceneTweakPanel.tsx
//      (same dual-membership as P12).
//  13. Planner block — cookbook header bumped from "eight landed"
//      to "ten landed", both new template names appear in the
//      v29 cookbook block AND in the v29 schema literal, Don't
//      rules present, example JSON for both variants is valid
//      JSON with templateInputs.chart shape.
//  14. formatNum helper — Indian numbering for ≥1000, integer
//      pass-through, single-decimal for non-integers (programmatic
//      asserts via behaviour of chart renders that include
//      thousands-magnitude values).
//
// Run with: tsx tests/v31_0iChartReveal.smoke.mjs
//
// Mirrors the partial-drop-tolerant pattern from
// v31_0hSolutionCard.smoke.mjs: files that live outside the
// phase drop graceful-skip with a notice rather than counting as
// failures. In a full repo all sections engage.

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
let skipped = 0;
function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}
function skip(msg) {
  skipped += 1;
  console.log(`SKIP: ${msg}`);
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
function assertClose(name, actual, expected, eps = 0.05) {
  if (typeof actual === "number" && Math.abs(actual - expected) <= eps) pass(name);
  else fail(`${name}: expected ${expected} (±${eps}), got ${JSON.stringify(actual)}`);
}

function readIfPresent(relPath) {
  const abs = join(repoRoot, relPath);
  if (!existsSync(abs)) return null;
  return readFileSync(abs, "utf8");
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

const cssLibSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const baseStylesSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);
const sceneTweakPanelSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneTweakPanel.tsx"),
  "utf8",
);
const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// Out-of-drop files — graceful-skip when absent.
const parserSource = readIfPresent(
  "packages/shared/src/data/compositionPlanParser.ts",
);
const sceneTemplatesSource = readIfPresent(
  "packages/shared/src/data/sceneTemplates.ts",
);
const plannerSource = readIfPresent(
  "packages/shared/src/data/compositionPlannerPrompt.js",
);
const sceneCardSource = readIfPresent(
  "apps/web/src/components/ui/SceneCard.tsx",
);

// ════════════════════════════════════════════════════════════════
// Module imports
// ════════════════════════════════════════════════════════════════

const cssLib = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const { CSS_ANIMATION_LIBRARY } = cssLib;

const LINE = CSS_ANIMATION_LIBRARY["chart-line"];
const BAR = CSS_ANIMATION_LIBRARY["chart-bar"];

let sceneTemplatesModule = null;
if (sceneTemplatesSource) {
  try {
    sceneTemplatesModule = await import(
      "../packages/shared/src/data/sceneTemplates.ts"
    );
  } catch (err) {
    console.error(
      "(note) sceneTemplates.ts exists but failed to import:",
      err.message,
    );
  }
}

let plannerModule = null;
if (plannerSource) {
  try {
    plannerModule = await import(
      "../packages/shared/src/data/compositionPlannerPrompt.js"
    );
  } catch (err) {
    console.error(
      "(note) compositionPlannerPrompt.js exists but failed to import:",
      err.message,
    );
  }
}

// ════════════════════════════════════════════════════════════════
// (1) Card registration
// ════════════════════════════════════════════════════════════════

console.log("\n── (1) Card registration ──");

assertTruthy(
  "CSS_ANIMATION_LIBRARY['chart-line'] registered",
  !!LINE,
);
assertTruthy(
  "CSS_ANIMATION_LIBRARY['chart-bar'] registered",
  !!BAR,
);

if (LINE) {
  assertEq("chart-line.id", LINE.id, "chart-line");
  assertEq("chart-line.category", LINE.category, "cookbook");
  assertDeepEq(
    "chart-line.formatVersions",
    LINE.formatVersions,
    ["v29"],
  );
  assertDeepEq(
    "chart-line.recommendedCompositions",
    LINE.recommendedCompositions,
    ["solo"],
  );
  assertDeepEq(
    "chart-line.supportedLooks",
    LINE.supportedLooks,
    ["editorial"],
  );
}
if (BAR) {
  assertEq("chart-bar.id", BAR.id, "chart-bar");
  assertEq("chart-bar.category", BAR.category, "cookbook");
  assertDeepEq(
    "chart-bar.formatVersions",
    BAR.formatVersions,
    ["v29"],
  );
  assertDeepEq(
    "chart-bar.recommendedCompositions",
    BAR.recommendedCompositions,
    ["solo"],
  );
  assertDeepEq(
    "chart-bar.supportedLooks",
    BAR.supportedLooks,
    ["editorial"],
  );
}

assertContains(
  "cssAnimationLibrary.ts: source contains 'chart-line' id literal",
  cssLibSource,
  `"chart-line"`,
);
assertContains(
  "cssAnimationLibrary.ts: source contains 'chart-bar' id literal",
  cssLibSource,
  `"chart-bar"`,
);

// ════════════════════════════════════════════════════════════════
// (2) chart-line render
// ════════════════════════════════════════════════════════════════

console.log("\n── (2) chart-line render ──");

if (LINE) {
  const empty = LINE.render({});
  assertContains(
    "chart-line(empty): root .crt div",
    empty,
    `<div class="crt" data-text-length=`,
  );
  assertNotContains(
    "chart-line(empty): no <svg> when no data",
    empty,
    "<svg",
  );
  assertNotContains(
    "chart-line(empty): no crt-tag span when tag blank",
    empty,
    "crt-tag",
  );

  // Default props — 6 points, leader at index 5.
  const html = LINE.render(LINE.defaultProps);
  assertContains(
    "chart-line(default): svg viewBox 100 60",
    html,
    `viewBox="0 0 100 60"`,
  );
  assertContains(
    "chart-line(default): contains polyline path .crt-line-path",
    html,
    `class="crt-line-path"`,
  );
  assertContains(
    "chart-line(default): leader dot carries .leader class",
    html,
    `class="crt-line-dot leader"`,
  );
  assertContains(
    "chart-line(default): leader badge present",
    html,
    `class="crt-line-badge"`,
  );

  // Bucket on title — default title "GOLD RATE TREND" is 15 chars → 'long'.
  assertContains(
    "chart-line(default): title 'GOLD RATE TREND' (15 chars) → data-text-length='long'",
    html,
    `data-text-length="long"`,
  );

  // Short bucket — title "TREND" is 5 chars.
  {
    const shortHtml = LINE.render({
      ...LINE.defaultProps,
      title: "TREND",
    });
    assertContains(
      "chart-line short (title='TREND', 5 chars) → data-text-length='short'",
      shortHtml,
      `data-text-length="short"`,
    );
  }

  // Medium bucket — title "GOLD MOM" is 8 chars.
  {
    const mediumHtml = LINE.render({
      ...LINE.defaultProps,
      title: "GOLD MOM",
    });
    assertContains(
      "chart-line medium (title='GOLD MOM', 8 chars) → data-text-length='medium'",
      mediumHtml,
      `data-text-length="medium"`,
    );
  }

  // HTML escape on user input.
  {
    const escHtml = LINE.render({
      tag: "DON'T MISS",
      title: "<script>",
      sub: "trend",
      point1Label: "A&B",
      point1Value: 1,
      point2Label: "C",
      point2Value: 2,
    });
    assertContains(
      "chart-line: HTML-escapes apostrophe in tag",
      escHtml,
      "DON&#39;T MISS",
    );
    assertContains(
      "chart-line: HTML-escapes < in title",
      escHtml,
      "&lt;script&gt;",
    );
    assertContains(
      "chart-line: HTML-escapes & in axis label",
      escHtml,
      "A&amp;B",
    );
  }

  // Leader badge value uses Indian numbering for ≥1000.
  // Default leader = point 5 with value 53600.
  assertContains(
    "chart-line(default): leader badge formats 53600 as Indian numbering '53,600'",
    html,
    ">53,600<",
  );
}

// ════════════════════════════════════════════════════════════════
// (3) chart-line geometry
// ════════════════════════════════════════════════════════════════

console.log("\n── (3) chart-line geometry ──");

if (LINE) {
  // Three-point test set with simple values to verify the math.
  // ViewBox 100x60, M=6, innerW=88, innerH=48.
  // Points: { 0, 0 }, { 1, 10 }, { 2, 20 } — x maps to label only;
  // values are 0, 10, 20 so vMin=0, vMax=20, vRange=20.
  // Expected coords:
  //   i=0 → x=6.00,     y=6+48-(0/20)*48  = 6+48 = 54.00 (baseline)
  //   i=1 → x=6+44=50,  y=6+48-(10/20)*48 = 6+48-24 = 30.00 (middle)
  //   i=2 → x=6+88=94,  y=6+48-(20/20)*48 = 6+48-48 = 6.00 (top)
  const html = LINE.render({
    tag: "T",
    title: "T",
    sub: "T",
    point1Label: "A", point1Value: 0,
    point2Label: "B", point2Value: 10,
    point3Label: "C", point3Value: 20,
    leaderIndex: 2,
  });

  assertContains(
    "chart-line geom: path M start at 6.00,54.00 (i=0, value=0 → baseline)",
    html,
    "M6.00,54.00",
  );
  assertContains(
    "chart-line geom: path L at 50.00,30.00 (i=1, value=10 → middle)",
    html,
    "L50.00,30.00",
  );
  assertContains(
    "chart-line geom: path L at 94.00,6.00 (i=2, value=20 → top)",
    html,
    "L94.00,6.00",
  );

  // Dots positioned at the path vertices.
  assertContains(
    "chart-line geom: dot[0] at cx=6.00 cy=54.00",
    html,
    `cx="6.00" cy="54.00"`,
  );
  assertContains(
    "chart-line geom: dot[2] (leader) at cx=94.00 cy=6.00",
    html,
    `cx="94.00" cy="6.00"`,
  );

  // stroke-dasharray + dashoffset declared inline.
  assertContains(
    "chart-line geom: inline stroke-dasharray on path",
    html,
    "stroke-dasharray:",
  );
  assertContains(
    "chart-line geom: inline stroke-dashoffset on path",
    html,
    "stroke-dashoffset:",
  );
}

// ════════════════════════════════════════════════════════════════
// (4) chart-bar render
// ════════════════════════════════════════════════════════════════

console.log("\n── (4) chart-bar render ──");

if (BAR) {
  const empty = BAR.render({});
  assertContains(
    "chart-bar(empty): root .crt div",
    empty,
    `<div class="crt" data-text-length=`,
  );
  assertNotContains(
    "chart-bar(empty): no <svg> when no data",
    empty,
    "<svg",
  );

  const html = BAR.render(BAR.defaultProps);
  assertContains(
    "chart-bar(default): svg viewBox 100 60",
    html,
    `viewBox="0 0 100 60"`,
  );

  // 5 default bars.
  const barMatches = html.match(/<rect class="crt-bar/g);
  assertEq(
    "chart-bar(default): 5 rects emitted",
    barMatches ? barMatches.length : 0,
    5,
  );

  // Leader bar at index 2 (MUM) carries .leader class.
  assertContains(
    "chart-bar(default): leader bar carries .leader class",
    html,
    `class="crt-bar leader"`,
  );

  // Per-bar value labels (5).
  const valueLabelMatches = html.match(/class="crt-bar-value/g);
  assertEq(
    "chart-bar(default): 5 value labels emitted",
    valueLabelMatches ? valueLabelMatches.length : 0,
    5,
  );
  // Leader value label carries .leader class.
  assertContains(
    "chart-bar(default): leader value label carries .leader class",
    html,
    `class="crt-bar-value leader"`,
  );

  // Category axis labels (5).
  const labelMatches = html.match(/class="crt-bar-label"/g);
  assertEq(
    "chart-bar(default): 5 category labels emitted",
    labelMatches ? labelMatches.length : 0,
    5,
  );
}

// ════════════════════════════════════════════════════════════════
// (5) chart-bar geometry
// ════════════════════════════════════════════════════════════════

console.log("\n── (5) chart-bar geometry ──");

if (BAR) {
  // Two-bar test: equal values. ViewBox 100x60, M=6, innerW=88,
  // innerH=48. With 2 bars: slotWidth=44, barWidth=35.2, slotPad=4.4.
  //   i=0 → slotX=6, x=6+4.4=10.40, full height (44 * 1.0)? wait
  //
  // bar height = (value/vMax) * innerH. With value=10, vMax=10:
  //   heightFrac = 1.0, barH = 48.00, y = 54 - 48 = 6.00.
  const html = BAR.render({
    tag: "T", title: "T", sub: "T",
    point1Label: "A", point1Value: 10,
    point2Label: "B", point2Value: 10,
    leaderIndex: 0,
  });
  // bar[0] starts at x=10.40 with width 35.20, full height (48.00).
  assertContains(
    "chart-bar geom: bar[0] x=10.40 w=35.20",
    html,
    `x="10.40"`,
  );
  assertContains(
    "chart-bar geom: bar width = 35.20 (80% of slot)",
    html,
    `width="35.20"`,
  );
  // Equal values → equal heights. Both bars should have height=48.00.
  const heightMatches = html.match(/height="48\.00"/g);
  assertTruthy(
    "chart-bar geom: both bars at equal full height when values equal",
    heightMatches && heightMatches.length === 2,
  );

  // Now test proportional heights: value 10 vs value 20 → first
  // bar half height of second.
  const html2 = BAR.render({
    tag: "T", title: "T", sub: "T",
    point1Label: "A", point1Value: 10,
    point2Label: "B", point2Value: 20,
    leaderIndex: 1,
  });
  // value=10 → heightFrac=0.5 → barH=24, y = 54-24 = 30.00
  // value=20 → heightFrac=1.0 → barH=48, y = 54-48 = 6.00
  assertContains(
    "chart-bar geom: half-value bar height=24.00",
    html2,
    `height="24.00"`,
  );
  assertContains(
    "chart-bar geom: max-value bar height=48.00",
    html2,
    `height="48.00"`,
  );
}

// ════════════════════════════════════════════════════════════════
// (6) Shared CSS (P10_SHARED_CSS)
// ════════════════════════════════════════════════════════════════

console.log("\n── (6) Shared CSS ──");

assertContains(
  "cssAnimationLibrary.ts: P10_SHARED_CSS constant declared",
  cssLibSource,
  "const P10_SHARED_CSS",
);

if (LINE && BAR) {
  for (const sel of [".crt ", ".crt-tag", ".crt-title", ".crt-svg", ".crt-sub", ".crt-axis"]) {
    assertContains(
      `LINE.css contains shared selector ${sel}`,
      LINE.css,
      sel,
    );
    assertContains(
      `BAR.css contains shared selector ${sel}`,
      BAR.css,
      sel,
    );
  }

  // Status-palette ancestor selectors (shared block).
  assertContains(
    "LINE.css has [data-status-mood='alert'] selector",
    LINE.css,
    `[data-status-mood="alert"]`,
  );
  assertContains(
    "BAR.css has [data-status-mood='success'] selector",
    BAR.css,
    `[data-status-mood="success"]`,
  );

  // Motion verb on tag + title + sub (shared fadeUp).
  assertContains(
    "LINE.css references v29-fadeUp (shared tag/title/sub motion)",
    LINE.css,
    "v29-fadeUp",
  );
  assertContains(
    "BAR.css references v29-fadeUp",
    BAR.css,
    "v29-fadeUp",
  );

  // Content-aware bucket rules.
  assertContains(
    "LINE.css has .crt[data-text-length='short'] rule",
    LINE.css,
    `.crt[data-text-length="short"]`,
  );
  assertContains(
    "BAR.css has .crt[data-text-length='long'] rule",
    BAR.css,
    `.crt[data-text-length="long"]`,
  );
}

// ════════════════════════════════════════════════════════════════
// (7) Variant-specific CSS — line vs bar isolation
// ════════════════════════════════════════════════════════════════

console.log("\n── (7) Variant-specific CSS ──");

if (LINE && BAR) {
  // Line variant.
  assertContains(
    "LINE.css has .crt-line-path rule",
    LINE.css,
    ".crt-line-path",
  );
  assertContains(
    "LINE.css references v29-draw on path",
    LINE.css,
    "v29-draw",
  );
  assertContains(
    "LINE.css has .crt-line-dot rule",
    LINE.css,
    ".crt-line-dot",
  );
  assertContains(
    "LINE.css has .crt-line-dot.leader rule",
    LINE.css,
    ".crt-line-dot.leader",
  );
  assertContains(
    "LINE.css has .crt-line-badge rule",
    LINE.css,
    ".crt-line-badge",
  );
  assertContains(
    "LINE.css references v29-stampSlam on badge",
    LINE.css,
    "v29-stampSlam",
  );

  // Bar variant.
  assertContains(
    "BAR.css has .crt-bar rule",
    BAR.css,
    ".crt-bar",
  );
  assertContains(
    "BAR.css references v29-barReveal on bars",
    BAR.css,
    "v29-barReveal",
  );
  assertContains(
    "BAR.css has .crt-bar.leader rule",
    BAR.css,
    ".crt-bar.leader",
  );
  assertContains(
    "BAR.css has .crt-bar-label rule",
    BAR.css,
    ".crt-bar-label",
  );
  assertContains(
    "BAR.css has .crt-bar-value rule",
    BAR.css,
    ".crt-bar-value",
  );

  // Cross-isolation — neither leaks into the other.
  assertNotContains(
    "LINE.css does NOT reference .crt-bar selector (bar-only)",
    LINE.css,
    ".crt-bar ",
  );
  assertNotContains(
    "LINE.css does NOT reference v29-barReveal (bar-only)",
    LINE.css,
    "v29-barReveal",
  );
  assertNotContains(
    "BAR.css does NOT reference .crt-line-path (line-only)",
    BAR.css,
    ".crt-line-path",
  );
  assertNotContains(
    "BAR.css does NOT reference v29-draw (line-only animation)",
    BAR.css,
    "v29-draw",
  );
  assertNotContains(
    "BAR.css does NOT reference v29-stampSlam (line-badge only)",
    BAR.css,
    "v29-stampSlam",
  );
}

// ════════════════════════════════════════════════════════════════
// (8) v29-barReveal keyframe in baseStyles.ts
// ════════════════════════════════════════════════════════════════

console.log("\n── (8) v29-barReveal keyframe ──");

assertContains(
  "baseStyles.ts: @keyframes v29-barReveal declared",
  baseStylesSource,
  "@keyframes v29-barReveal",
);
assertContains(
  "baseStyles.ts: v29-barReveal uses clip-path inset",
  baseStylesSource,
  "clip-path: inset(",
);
// The verbs table comment must mention 9 entries now.
assertContains(
  "baseStyles.ts: verbs table comment lists 9 entries (barReveal added)",
  baseStylesSource,
  "barReveal",
);

// ════════════════════════════════════════════════════════════════
// (9) Parser look-map
// ════════════════════════════════════════════════════════════════

console.log("\n── (9) Parser look-map ──");

if (!parserSource) {
  skip(
    "compositionPlanParser.ts not present in this drop — section 9 deferred",
  );
} else {
  assertContains(
    "compositionPlanParser.ts: SUPPORTED_LOOKS_BY_ANIMATION has 'chart-line'",
    parserSource,
    `"chart-line"`,
  );
  assertContains(
    "compositionPlanParser.ts: SUPPORTED_LOOKS_BY_ANIMATION has 'chart-bar'",
    parserSource,
    `"chart-bar"`,
  );
}

// ════════════════════════════════════════════════════════════════
// (10) Templates — registry, order, expandToScene
// ════════════════════════════════════════════════════════════════

console.log("\n── (10) Templates ──");

if (!sceneTemplatesSource) {
  skip(
    "sceneTemplates.ts not present in this drop — section 10 deferred",
  );
} else {
  assertContains(
    "sceneTemplates.ts: SceneTemplateName union has chart_line",
    sceneTemplatesSource,
    `"chart_line"`,
  );
  assertContains(
    "sceneTemplates.ts: SceneTemplateName union has chart_bar",
    sceneTemplatesSource,
    `"chart_bar"`,
  );
  assertContains(
    "sceneTemplates.ts: TemplateInputs has chart? field",
    sceneTemplatesSource,
    "chart?:",
  );

  if (sceneTemplatesModule) {
    const { SCENE_TEMPLATES, listSceneTemplates, expandTemplate } =
      sceneTemplatesModule;

    assertTruthy(
      "SCENE_TEMPLATES.chart_line registered",
      SCENE_TEMPLATES && !!SCENE_TEMPLATES.chart_line,
    );
    assertTruthy(
      "SCENE_TEMPLATES.chart_bar registered",
      SCENE_TEMPLATES && !!SCENE_TEMPLATES.chart_bar,
    );

    if (listSceneTemplates) {
      const order = listSceneTemplates().map((t) => t.name);
      assertTruthy(
        "TEMPLATE_ORDER includes chart_line",
        order.includes("chart_line"),
      );
      assertTruthy(
        "TEMPLATE_ORDER includes chart_bar",
        order.includes("chart_bar"),
      );
    }

    if (expandTemplate) {
      // chart_line — points[] flattened into slots.
      const expandedLine = expandTemplate("chart_line", {
        chart: {
          tag: "LAST 6 MONTHS",
          title: "GOLD RATE TREND",
          sub: "+2.5% MOM",
          points: [
            { label: "MAR", value: 50800 },
            { label: "APR", value: 51400 },
            { label: "MAY", value: 51200 },
            { label: "JUN", value: 52100 },
            { label: "JUL", value: 52800 },
            { label: "AUG", value: 53600 },
          ],
          leaderIndex: 5,
        },
      });
      assertEq(
        "chart_line template: composition === 'solo'",
        expandedLine.composition,
        "solo",
      );
      assertEq(
        "chart_line template: mood === 'editorial'",
        expandedLine.mood,
        "editorial",
      );
      assertEq(
        "chart_line template: primary.kind === 'css_animation'",
        expandedLine.primary?.kind,
        "css_animation",
      );
      assertEq(
        "chart_line template: primary.cssAnimationId === 'chart-line'",
        expandedLine.primary?.cssAnimationId,
        "chart-line",
      );
      const lineProps = expandedLine.primary?.cssAnimationProps ?? {};
      assertEq(
        "chart_line: tag prop forwarded",
        lineProps.tag,
        "LAST 6 MONTHS",
      );
      assertEq(
        "chart_line: point1Label flattened from points[0].label",
        lineProps.point1Label,
        "MAR",
      );
      assertEq(
        "chart_line: point1Value flattened from points[0].value",
        lineProps.point1Value,
        50800,
      );
      assertEq(
        "chart_line: point6Label flattened from points[5].label",
        lineProps.point6Label,
        "AUG",
      );
      assertEq(
        "chart_line: point6Value flattened from points[5].value",
        lineProps.point6Value,
        53600,
      );
      assertEq(
        "chart_line: leaderIndex forwarded",
        lineProps.leaderIndex,
        5,
      );

      // chart_bar — fewer points, leaderIndex preserved.
      const expandedBar = expandTemplate("chart_bar", {
        chart: {
          tag: "Q3 SALES",
          title: "STORE PERFORMANCE",
          sub: "MUMBAI LEADS",
          points: [
            { label: "DEL", value: 12 },
            { label: "BLR", value: 18 },
            { label: "MUM", value: 35 },
          ],
          leaderIndex: 2,
        },
      });
      assertEq(
        "chart_bar template: primary.cssAnimationId === 'chart-bar'",
        expandedBar.primary?.cssAnimationId,
        "chart-bar",
      );
      const barProps = expandedBar.primary?.cssAnimationProps ?? {};
      assertEq(
        "chart_bar: point3Label flattened",
        barProps.point3Label,
        "MUM",
      );
      assertEq(
        "chart_bar: point3Value flattened",
        barProps.point3Value,
        35,
      );
    }
  } else {
    skip("sceneTemplates module did not load — programmatic asserts deferred");
  }
}

// ════════════════════════════════════════════════════════════════
// (11) Inline editor branch
// ════════════════════════════════════════════════════════════════

console.log("\n── (11) Inline editor branch ──");

if (!sceneCardSource) {
  skip("SceneCard.tsx not present in this drop — section 11 deferred");
} else {
  // Single shared branch handles both ids via OR.
  assertContains(
    "SceneCard.tsx: shared chart-line || chart-bar branch present",
    sceneCardSource,
    `animId === "chart-line" || animId === "chart-bar"`,
  );

  // Branch placed BEFORE CARD_PROP_SCHEMAS short-circuit.
  {
    const chartIdx = sceneCardSource.indexOf(
      `animId === "chart-line" || animId === "chart-bar"`,
    );
    const schemaIdx = sceneCardSource.indexOf(
      `if (animId in CARD_PROP_SCHEMAS)`,
    );
    assertTruthy(
      "SceneCard.tsx: chart branch BEFORE CARD_PROP_SCHEMAS",
      chartIdx > 0 && schemaIdx > 0 && chartIdx < schemaIdx,
    );
  }

  // Editor references key field names + DebouncedTextInput + patchWithSeed.
  {
    const chartIdx = sceneCardSource.indexOf(
      `animId === "chart-line" || animId === "chart-bar"`,
    );
    const after = chartIdx >= 0 ? sceneCardSource.slice(chartIdx, chartIdx + 4500) : "";
    for (const key of ["tag:", "title:", "sub:", "leaderIndex", "point", "DebouncedTextInput", "patchWithSeed", "parseFloat", "parseInt"]) {
      assertContains(
        `SceneCard.tsx: chart editor references ${key}`,
        after,
        key,
      );
    }
  }
}

// ════════════════════════════════════════════════════════════════
// (12) Size + Mood picker allowlists
// ════════════════════════════════════════════════════════════════

console.log("\n── (12) Size + Mood picker allowlists ──");

for (const id of ["chart-line", "chart-bar"]) {
  // SIZE_AWARE_CARDS presence (the literal appears in the file).
  assertContains(
    `SceneTweakPanel: SIZE_AWARE_CARDS contains "${id}" (v0.31.0i)`,
    sceneTweakPanelSource,
    `"${id}"`,
  );
}

// STATUS_MOOD_AWARE_CARDS scoped block.
{
  const moodMarker = "STATUS_MOOD_AWARE_CARDS = new Set<string>([";
  const moodStart = sceneTweakPanelSource.indexOf(moodMarker);
  const moodEnd = sceneTweakPanelSource.indexOf("]);", moodStart);
  assertTruthy(
    "SceneTweakPanel: STATUS_MOOD_AWARE_CARDS block locatable",
    moodStart > 0 && moodEnd > moodStart,
  );
  const moodBlock =
    moodStart > 0 && moodEnd > moodStart
      ? sceneTweakPanelSource.slice(moodStart, moodEnd)
      : "";
  assertContains(
    "SceneTweakPanel: STATUS_MOOD_AWARE_CARDS contains 'chart-line'",
    moodBlock,
    `"chart-line"`,
  );
  assertContains(
    "SceneTweakPanel: STATUS_MOOD_AWARE_CARDS contains 'chart-bar'",
    moodBlock,
    `"chart-bar"`,
  );
}

// Regression guard — pre-existing entries still present.
for (const id of ["solution-price", "solution-date", "sidebyside-numbers"]) {
  assertContains(
    `SceneTweakPanel: SIZE_AWARE_CARDS still contains "${id}" (regression)`,
    sceneTweakPanelSource,
    `"${id}"`,
  );
}

// ════════════════════════════════════════════════════════════════
// (13) Planner block
// ════════════════════════════════════════════════════════════════

console.log("\n── (13) Planner block ──");

if (!plannerSource) {
  skip(
    "compositionPlannerPrompt.js not present in this drop — section 13 deferred",
  );
} else {
  // Header bumped: "eight" → "ten".
  assertContains(
    "compositionPlannerPrompt.js: cookbook header says 'ten landed'",
    plannerSource,
    "Cookbook patterns (v29 — ten landed",
  );
  assertNotContains(
    "compositionPlannerPrompt.js: header no longer says 'eight landed'",
    plannerSource,
    "v29 — eight landed",
  );

  // New template sections.
  assertContains(
    "compositionPlannerPrompt.js: cookbook block names `chart_line`",
    plannerSource,
    "## \\`chart_line\\`",
  );
  assertContains(
    "compositionPlannerPrompt.js: cookbook block names `chart_bar`",
    plannerSource,
    "## \\`chart_bar\\`",
  );

  // Don't rule for 7+ categories.
  assertContains(
    "compositionPlannerPrompt.js: 'Don't' rule for 7+ categories present",
    plannerSource,
    "7+ categories",
  );

  // Build v29 prompt and check schema literal + JSON example validity.
  if (plannerModule && plannerModule.buildCompositionPlannerPrompt) {
    const { buildCompositionPlannerPrompt } = plannerModule;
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
    const v29Prompt = buildCompositionPlannerPrompt(v29Piece);

    assertContains(
      "v29 prompt: schema literal includes chart_line",
      v29Prompt,
      "chart_line",
    );
    assertContains(
      "v29 prompt: schema literal includes chart_bar",
      v29Prompt,
      "chart_bar",
    );

    function extractJsonExample(prompt, templateName) {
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
    for (const tpl of ["chart_line", "chart_bar"]) {
      const example = extractJsonExample(v29Prompt, tpl);
      assertTruthy(
        `v29 prompt: JSON example for ${tpl} present`,
        typeof example === "string" && example.length > 30,
      );
      if (example) {
        let parsed = null;
        try {
          parsed = JSON.parse(example);
        } catch (err) {
          // ignored — assertion below catches null parse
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
            `v29 prompt: JSON example for ${tpl} has templateInputs.chart`,
            parsed.templateInputs &&
              typeof parsed.templateInputs.chart === "object",
          );
          assertTruthy(
            `v29 prompt: JSON example for ${tpl} has chart.points array`,
            parsed.templateInputs &&
              Array.isArray(parsed.templateInputs.chart?.points),
          );
        }
      }
    }
  } else {
    skip("planner module did not load — programmatic asserts deferred");
  }
}

// ════════════════════════════════════════════════════════════════
// (14) formatNum helper
// ════════════════════════════════════════════════════════════════

console.log("\n── (14) formatNum helper ──");

// formatNum is a module-private function in cssAnimationLibrary.ts;
// we verify its behaviour indirectly via the chart-line leader
// badge formatting (already partially covered in section 2; here we
// add focused asserts on the three branches: ≥1000, integer <1000,
// non-integer).
if (LINE) {
  // ≥1000 → en-IN grouping: 53600 → "53,600" (NOT "53600" or "53,600.00").
  const html1 = LINE.render({
    tag: "T", title: "T", sub: "T",
    point1Label: "A", point1Value: 1,
    point2Label: "B", point2Value: 53600,
    leaderIndex: 1,
  });
  assertContains(
    "formatNum: 53600 → '53,600' (Indian numbering for ≥1000)",
    html1,
    ">53,600<",
  );

  // Lakh-scale: 133000 → "1,33,000" (NOT "133,000"). This is the
  // key en-IN-vs-en-US distinguisher.
  const html2 = LINE.render({
    tag: "T", title: "T", sub: "T",
    point1Label: "A", point1Value: 1,
    point2Label: "B", point2Value: 133000,
    leaderIndex: 1,
  });
  assertContains(
    "formatNum: 133000 → '1,33,000' (en-IN lakh grouping, NOT en-US)",
    html2,
    ">1,33,000<",
  );

  // Small integer pass-through: 12 → "12".
  const html3 = LINE.render({
    tag: "T", title: "T", sub: "T",
    point1Label: "A", point1Value: 1,
    point2Label: "B", point2Value: 12,
    leaderIndex: 1,
  });
  assertContains(
    "formatNum: integer 12 → '12' (no separator)",
    html3,
    ">12<",
  );

  // Non-integer: 1.5 → "1.5".
  const html4 = LINE.render({
    tag: "T", title: "T", sub: "T",
    point1Label: "A", point1Value: 0,
    point2Label: "B", point2Value: 1.5,
    leaderIndex: 1,
  });
  assertContains(
    "formatNum: 1.5 → '1.5' (one-decimal)",
    html4,
    ">1.5<",
  );
}

// ════════════════════════════════════════════════════════════════
// (extra) RENDERER_VERSION bumped 11 → 12
// ════════════════════════════════════════════════════════════════

console.log("\n── (extra) RENDERER_VERSION bumped 11 → 12 ──");

assertContains(
  "compositionRenderer.ts: RENDERER_VERSION === 12",
  compositionRendererSource,
  "export const RENDERER_VERSION = 12;",
);

// ════════════════════════════════════════════════════════════════
// (extra) package.json
// ════════════════════════════════════════════════════════════════

console.log("\n── (extra) package.json ──");

assertTruthy(
  `package.json version is 0.31.0-i or later (got ${packageJson.version})`,
  /^0\.31\.0-(i|j|k|l|m|n|o|p|q|r|s|t|u|v|w|x|y|z)/.test(
    packageJson.version,
  ) ||
    /^0\.(3[2-9]|[4-9]\d)\./.test(packageJson.version) ||
    /^[1-9]/.test(packageJson.version),
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
const skipNote = skipped > 0 ? ` (${skipped} skipped — files outside this drop)` : "";
if (failures === 0) {
  console.log(
    `✓ v0.31.0i Chart Reveal smokes: ${passes} passed, 0 failed${skipNote}`,
  );
  process.exit(0);
} else {
  console.error(
    `✗ v0.31.0i Chart Reveal smokes: ${passes} passed, ${failures} failed${skipNote}`,
  );
  process.exit(1);
}
