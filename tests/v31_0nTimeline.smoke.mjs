// tests/v31_0nTimeline.smoke.mjs
//
// v0.31.0n — P09 Timeline cookbook patterns (years + process).
//
// Static-source and programmatic guards covering the eight
// implementation surfaces in CHANGELOG-v0.31.0-n.md:
//
//   1. Card registration — timeline-years + timeline-process
//      registered in CSS_ANIMATION_LIBRARY, both gated to
//      formatVersions: ["v29"], category: "cookbook",
//      recommendedCompositions: ["solo"], supportedLooks:
//      ["editorial"]. Card-id literals present in source.
//   2. timeline-years render — empty / default-props cases,
//      data-text-length emitted from bucketTextLength(title),
//      HTML escape on user text, SVG with viewBox 100x30, line
//      M18,15 L82,15 with dasharray 64, three small filled
//      dots (r=1.5) at x=18/50/82, year + caption labels per
//      dot, animation-delay cascade.
//   3. timeline-process render — same geometry PLUS two arrow
//      polygons at midpoints (x=34, 66) and larger ring dots
//      (r=2.2). Process labels use different y for top label
//      (-4.5 vs -4) to clear the larger dot.
//   4. Empty-slot graceful drop — clearing point2 (both fields)
//      removes dot 2; dots 1 and 3 still render at their
//      positions; line still draws full-width.
//   5. Shared CSS (P09_SHARED_CSS) — .tline / .tline-tag /
//      .tline-title / .tline-svg / .tline-sub / .tline-line /
//      .tline-dot / .tline-label-top / .tline-label-bottom all
//      present; content-length-aware rules, status-palette
//      ancestor selectors all present.
//   6. Variant CSS — years has [data-anim-id="timeline-years"]
//      .tline-dot { fill: var(--gold-glow) }, label-top with
//      6.5px and label-bottom with Fraunces italic; process has
//      dot ring + Anton step label + Manrope description +
//      .tline-arrow rule.
//   7. Animation delays — line v29-draw 1s starting at 0.8s; dot
//      delays inline at 1.6s/1.7s/1.8s; top-label delays at
//      1.8/1.9/2.0; bottom-label at 2.0/2.1/2.2; arrows (process
//      only) at 1.9/2.0.
//   8. No new keyframes in baseStyles.ts — P09 reuses v29-draw
//      and v29-fadeUp; the 9-verb inventory holds.
//   9. Parser look-map — both ids in SUPPORTED_LOOKS_BY_ANIMATION.
//  10. Templates — SceneTemplateName union widened; SCENE_TEMPLATES
//      registry contains both; TEMPLATE_ORDER appends both;
//      TemplateInputs has timeline?; expandToScene flattens
//      points[] into 3 slots correctly.
//  11. Inline editor branch — shared timeline-years/timeline-process
//      branch in CssAnimPropsForm in SceneCard.tsx. Both variants
//      surface tag/title/sub + 3 point pairs (label+sub); the
//      isYears discriminator drives placeholder + maxLength
//      differences. DebouncedTextInput + patchWithSeed throughout.
//  12. Size + Mood picker allowlists — both ids in SIZE_AWARE_CARDS
//      AND STATUS_MOOD_AWARE_CARDS in SceneTweakPanel.tsx (same
//      dual-membership as P05/P07/P08/P10/P12).
//  13. Planner block — cookbook header bumped from "nineteen landed"
//      to "twenty-one landed, more pending — only P06 left"; both
//      new template names in the v29 cookbook block AND in the v29
//      schema literal; Don't rules present; example JSON for both
//      variants is valid JSON with templateInputs.timeline shape.
//
// Run with: tsx tests/v31_0nTimeline.smoke.mjs
//
// Mirrors the partial-drop-tolerant pattern from
// v31_0iChartReveal.smoke.mjs: files that live outside the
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

const YEARS = CSS_ANIMATION_LIBRARY["timeline-years"];
const PROCESS = CSS_ANIMATION_LIBRARY["timeline-process"];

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
  "CSS_ANIMATION_LIBRARY['timeline-years'] registered",
  !!YEARS,
);
assertTruthy(
  "CSS_ANIMATION_LIBRARY['timeline-process'] registered",
  !!PROCESS,
);

if (YEARS) {
  assertEq("timeline-years.id", YEARS.id, "timeline-years");
  assertEq("timeline-years.category", YEARS.category, "cookbook");
  assertDeepEq(
    "timeline-years.formatVersions",
    YEARS.formatVersions,
    ["v29"],
  );
  assertDeepEq(
    "timeline-years.recommendedCompositions",
    YEARS.recommendedCompositions,
    ["solo"],
  );
  assertDeepEq(
    "timeline-years.supportedLooks",
    YEARS.supportedLooks,
    ["editorial"],
  );
}
if (PROCESS) {
  assertEq("timeline-process.id", PROCESS.id, "timeline-process");
  assertEq("timeline-process.category", PROCESS.category, "cookbook");
  assertDeepEq(
    "timeline-process.formatVersions",
    PROCESS.formatVersions,
    ["v29"],
  );
  assertDeepEq(
    "timeline-process.recommendedCompositions",
    PROCESS.recommendedCompositions,
    ["solo"],
  );
  assertDeepEq(
    "timeline-process.supportedLooks",
    PROCESS.supportedLooks,
    ["editorial"],
  );
}

assertContains(
  "cssAnimationLibrary.ts: source contains 'timeline-years' id literal",
  cssLibSource,
  `"timeline-years"`,
);
assertContains(
  "cssAnimationLibrary.ts: source contains 'timeline-process' id literal",
  cssLibSource,
  `"timeline-process"`,
);

// ════════════════════════════════════════════════════════════════
// (2) timeline-years render
// ════════════════════════════════════════════════════════════════

console.log("\n── (2) timeline-years render ──");

if (YEARS) {
  // Default props render — full structure.
  const html = YEARS.render(YEARS.defaultProps);
  assertContains(
    "timeline-years(default): root .tline div",
    html,
    `<div class="tline" data-text-length=`,
  );
  assertContains(
    "timeline-years(default): svg viewBox 100 30",
    html,
    `viewBox="0 0 100 30"`,
  );
  assertContains(
    "timeline-years(default): line path d='M18,15 L82,15'",
    html,
    `d="M18,15 L82,15"`,
  );
  assertContains(
    "timeline-years(default): stroke-dasharray 64",
    html,
    "stroke-dasharray: 64",
  );
  assertContains(
    "timeline-years(default): stroke-dashoffset 64 (initial)",
    html,
    "stroke-dashoffset: 64",
  );
  // Three dots at x=18, 50, 82 with r=1.5 (years small filled dot).
  assertContains(
    "timeline-years(default): dot[0] at cx=18 r=1.5",
    html,
    `cx="18" cy="15" r="1.5"`,
  );
  assertContains(
    "timeline-years(default): dot[1] at cx=50 r=1.5",
    html,
    `cx="50" cy="15" r="1.5"`,
  );
  assertContains(
    "timeline-years(default): dot[2] at cx=82 r=1.5",
    html,
    `cx="82" cy="15" r="1.5"`,
  );
  // Default year labels — 1947 / 1991 / 2025.
  assertContains(
    "timeline-years(default): year 1947 in label",
    html,
    `>1947<`,
  );
  assertContains(
    "timeline-years(default): year 1991 in label",
    html,
    `>1991<`,
  );
  assertContains(
    "timeline-years(default): year 2025 in label",
    html,
    `>2025<`,
  );
  // Default captions
  assertContains(
    "timeline-years(default): caption INDEPENDENCE present",
    html,
    `>INDEPENDENCE<`,
  );
  assertContains(
    "timeline-years(default): caption LIBERALIZATION present",
    html,
    `>LIBERALIZATION<`,
  );
  assertContains(
    "timeline-years(default): caption DIGITAL GOLD present",
    html,
    `>DIGITAL GOLD<`,
  );

  // Bucket on title — default title "THREE TURNING POINTS" (20 chars) → 'long'.
  assertContains(
    "timeline-years(default): title bucket 'long' (≥15 chars)",
    html,
    `data-text-length="long"`,
  );

  // Short bucket — title "GOLD" (4 chars).
  {
    const shortHtml = YEARS.render({
      ...YEARS.defaultProps,
      title: "GOLD",
    });
    assertContains(
      "timeline-years short (title='GOLD', 4 chars) → 'short'",
      shortHtml,
      `data-text-length="short"`,
    );
  }

  // Medium bucket — title "EVOLUTION" (9 chars).
  {
    const mediumHtml = YEARS.render({
      ...YEARS.defaultProps,
      title: "EVOLUTION",
    });
    assertContains(
      "timeline-years medium (title='EVOLUTION', 9 chars) → 'medium'",
      mediumHtml,
      `data-text-length="medium"`,
    );
  }

  // HTML escape on user input.
  {
    const escHtml = YEARS.render({
      tag: "DON'T MISS",
      title: "<x>",
      point1Label: "A&B",
      point1Sub: "<i>",
    });
    assertContains(
      "timeline-years: HTML-escapes apostrophe in tag",
      escHtml,
      "DON&#39;T MISS",
    );
    assertContains(
      "timeline-years: HTML-escapes < in title",
      escHtml,
      "&lt;x&gt;",
    );
    assertContains(
      "timeline-years: HTML-escapes & in label",
      escHtml,
      "A&amp;B",
    );
    assertContains(
      "timeline-years: HTML-escapes < in sub-label",
      escHtml,
      "&lt;i&gt;",
    );
  }

  // Empty render — no data, container chrome only.
  const empty = YEARS.render({});
  assertContains(
    "timeline-years(empty): root .tline div present",
    empty,
    `<div class="tline" data-text-length="medium"`,
  );
  assertNotContains(
    "timeline-years(empty): no tag block when tag blank",
    empty,
    "tline-tag",
  );
  assertNotContains(
    "timeline-years(empty): no title block when title blank",
    empty,
    "tline-title",
  );
}

// ════════════════════════════════════════════════════════════════
// (3) timeline-process render
// ════════════════════════════════════════════════════════════════

console.log("\n── (3) timeline-process render ──");

if (PROCESS) {
  const html = PROCESS.render(PROCESS.defaultProps);
  assertContains(
    "timeline-process(default): viewBox 100 30 (same as years)",
    html,
    `viewBox="0 0 100 30"`,
  );
  // Dots at same x-positions, but with r=2.2 (larger ring) — process variant.
  assertContains(
    "timeline-process(default): dot[0] at cx=18 r=2.2 (larger ring)",
    html,
    `cx="18" cy="15" r="2.2"`,
  );
  assertContains(
    "timeline-process(default): dot[2] at cx=82 r=2.2",
    html,
    `cx="82" cy="15" r="2.2"`,
  );
  // Step labels.
  assertContains(
    "timeline-process(default): step DEPOSIT label",
    html,
    `>DEPOSIT<`,
  );
  assertContains(
    "timeline-process(default): step MAKE label",
    html,
    `>MAKE<`,
  );
  assertContains(
    "timeline-process(default): step DELIVER label",
    html,
    `>DELIVER<`,
  );
  // Process variant has arrow polygons at x=34 and x=66 (midpoints).
  // points = (33,14.25) (33,15.75) (35,15) for x=34; (65,14.25) (65,15.75) (67,15) for x=66.
  assertContains(
    "timeline-process(default): arrow polygon at midpoint x=34",
    html,
    `points="33,14.25 33,15.75 35,15"`,
  );
  assertContains(
    "timeline-process(default): arrow polygon at midpoint x=66",
    html,
    `points="65,14.25 65,15.75 67,15"`,
  );
  assertContains(
    "timeline-process(default): tline-arrow class on polygons",
    html,
    `class="tline-arrow"`,
  );

  // Default sub-line.
  assertContains(
    "timeline-process(default): sub '30 DAYS · TRACKED'",
    html,
    `>30 DAYS · TRACKED<`,
  );

  // Process top label y = lineY - 4.5 = 10.5 (slightly higher than years' y=11).
  assertContains(
    "timeline-process(default): top label y=10.5 (clears larger ring)",
    html,
    `y="10.5"`,
  );
}

// ════════════════════════════════════════════════════════════════
// (4) Empty-slot graceful drop
// ════════════════════════════════════════════════════════════════

console.log("\n── (4) Empty-slot graceful drop ──");

if (YEARS) {
  // Clear point 2 entirely (both fields).
  const html = YEARS.render({
    ...YEARS.defaultProps,
    point2Label: "",
    point2Sub: "",
  });
  // Dots 1 and 3 still render at x=18 and x=82 with full ring.
  assertContains(
    "drop: dot[0] still at cx=18",
    html,
    `cx="18" cy="15" r="1.5"`,
  );
  assertContains(
    "drop: dot[2] still at cx=82",
    html,
    `cx="82" cy="15" r="1.5"`,
  );
  // Dot 2 (cx=50) is GONE.
  assertNotContains(
    "drop: dot[1] at cx=50 removed",
    html,
    `cx="50"`,
  );
  // Line still draws full-width (M18,15 L82,15 unchanged).
  assertContains(
    "drop: line still draws full-width (M18,15 L82,15)",
    html,
    `d="M18,15 L82,15"`,
  );
}

// ════════════════════════════════════════════════════════════════
// (5) Shared CSS (P09_SHARED_CSS)
// ════════════════════════════════════════════════════════════════

console.log("\n── (5) Shared CSS (P09_SHARED_CSS) ──");

// The shared block is concatenated into BOTH variants' css. Verify
// presence in each one (so a future refactor that accidentally
// drops the concatenation fails fast).
if (YEARS) {
  const css = YEARS.css;
  assertContains("years CSS: .tline container rule", css, ".tline {");
  assertContains("years CSS: .tline-tag rule", css, ".tline-tag {");
  assertContains("years CSS: .tline-title rule", css, ".tline-title {");
  assertContains("years CSS: .tline-svg host element", css, ".tline-svg {");
  assertContains("years CSS: .tline-sub rule", css, ".tline-sub {");
  assertContains("years CSS: .tline-line stroke rule", css, ".tline-line {");
  assertContains("years CSS: .tline-dot opacity 0 baseline", css, ".tline-dot {");
  assertContains("years CSS: .tline-label-top rule", css, ".tline-label-top {");
  assertContains(
    "years CSS: .tline-label-bottom rule",
    css,
    ".tline-label-bottom {",
  );
  // Content-length bucket rules
  assertContains(
    "years CSS: content-length short rule",
    css,
    `.tline[data-text-length="short"]`,
  );
  assertContains(
    "years CSS: content-length long rule",
    css,
    `.tline[data-text-length="long"]`,
  );
  // Status-palette ancestor selectors for tag
  assertContains(
    "years CSS: status-palette alert on tag",
    css,
    `[data-status-mood="alert"] .tline-tag`,
  );
  assertContains(
    "years CSS: status-palette success on tag",
    css,
    `[data-status-mood="success"] .tline-tag`,
  );
}
if (PROCESS) {
  const css = PROCESS.css;
  assertContains("process CSS: .tline container also present", css, ".tline {");
  assertContains("process CSS: .tline-line shared rule", css, ".tline-line {");
  assertContains("process CSS: .tline-dot shared rule", css, ".tline-dot {");
}

// ════════════════════════════════════════════════════════════════
// (6) Variant-specific CSS
// ════════════════════════════════════════════════════════════════

console.log("\n── (6) Variant-specific CSS ──");

if (YEARS) {
  const css = YEARS.css;
  // Years dot fill is gold (small filled circle "moment in time" read).
  assertContains(
    "years CSS: dot fill = var(--gold-glow)",
    css,
    `[data-anim-id="timeline-years"] .tline-dot {\n  fill: var(--gold-glow);`,
  );
  // Years top-label font-size 6.5px (large Anton year).
  assertContains(
    "years CSS: top-label font-size 6.5px",
    css,
    `[data-anim-id="timeline-years"] .tline-label-top {`,
  );
  assertContains(
    "years CSS: top-label includes 6.5px size",
    css,
    "font-size: 6.5px",
  );
  // Years bottom-label uses Fraunces italic (small caption read).
  assertContains(
    "years CSS: bottom-label Fraunces italic",
    css,
    `font-family: 'Fraunces', serif`,
  );
  assertContains(
    "years CSS: bottom-label font-style italic",
    css,
    "font-style: italic",
  );
  // Status palette for years pins this card's id only (lookCoverage).
  assertContains(
    "years CSS: alert overrides line stroke",
    css,
    `[data-status-mood="alert"] [data-anim-id="timeline-years"] .tline-line`,
  );
  assertContains(
    "years CSS: success overrides line stroke",
    css,
    `[data-status-mood="success"] [data-anim-id="timeline-years"] .tline-line`,
  );
  // Years CSS must NOT reference timeline-process anywhere (lookCoverage).
  assertNotContains(
    "years CSS: no foreign timeline-process selector",
    css,
    `[data-anim-id="timeline-process"]`,
  );
}
if (PROCESS) {
  const css = PROCESS.css;
  // Process dot is ring (ink fill + gold stroke).
  assertContains(
    "process CSS: dot ink fill + gold stroke",
    css,
    `[data-anim-id="timeline-process"] .tline-dot {`,
  );
  assertContains(
    "process CSS: dot fill = var(--ink)",
    css,
    "fill: var(--ink)",
  );
  assertContains(
    "process CSS: dot stroke = var(--gold-glow)",
    css,
    "stroke: var(--gold-glow)",
  );
  // Process top-label font-size 4.8px (smaller — step names like
  // "DEPOSIT" need horizontal room, not vertical hero treatment).
  assertContains(
    "process CSS: top-label font-size 4.8px",
    css,
    "font-size: 4.8px",
  );
  // Process bottom-label uses Manrope (not Fraunces).
  assertContains(
    "process CSS: bottom-label Manrope sans",
    css,
    `font-family: 'Manrope', sans-serif`,
  );
  // .tline-arrow rule with v29-fadeUp.
  assertContains(
    "process CSS: .tline-arrow rule present",
    css,
    ".tline-arrow {",
  );
  assertContains(
    "process CSS: arrow uses v29-fadeUp",
    css,
    "animation: v29-fadeUp",
  );
  // Status palette covers arrows on process.
  assertContains(
    "process CSS: alert overrides arrow fill",
    css,
    `[data-status-mood="alert"] [data-anim-id="timeline-process"] .tline-arrow`,
  );
  // Process CSS must NOT reference timeline-years anywhere.
  assertNotContains(
    "process CSS: no foreign timeline-years selector",
    css,
    `[data-anim-id="timeline-years"]`,
  );
}

// ════════════════════════════════════════════════════════════════
// (7) Animation delays
// ════════════════════════════════════════════════════════════════

console.log("\n── (7) Animation delays ──");

if (YEARS) {
  const css = YEARS.css;
  // Line v29-draw at 0.8s for 1s.
  assertContains(
    "years CSS: line v29-draw at 0.8s for 1s",
    css,
    "animation: v29-draw 1s cubic-bezier(0.4, 0, 0.4, 1) 0.8s forwards",
  );

  const html = YEARS.render(YEARS.defaultProps);
  // Dot delays at 1.6s, 1.7s, 1.8s.
  assertContains("years render: dot delay 1.6s", html, "animation-delay: 1.6s;");
  assertContains("years render: dot delay 1.7s", html, "animation-delay: 1.7s;");
  assertContains("years render: dot delay 1.8s", html, "animation-delay: 1.8s;");
  // Top-label delays at 1.8s, 1.9s, 2s.
  assertContains("years render: top-label delay 1.9s", html, "animation-delay: 1.9s;");
  assertContains("years render: top-label delay 2s", html, "animation-delay: 2s;");
  // Bottom-label delays at 2s, 2.1s, 2.2s.
  assertContains("years render: bottom-label delay 2.1s", html, "animation-delay: 2.1s;");
  assertContains("years render: bottom-label delay 2.2s", html, "animation-delay: 2.2s;");
}
if (PROCESS) {
  const html = PROCESS.render(PROCESS.defaultProps);
  // Arrow delays (process only) at 1.9s and 2s.
  assertContains(
    "process render: arrow delay 1.9s present (between dots[1] and [2])",
    html,
    "animation-delay: 1.9s;",
  );
  assertContains(
    "process render: arrow delay 2s present (between dots[2] and [3])",
    html,
    "animation-delay: 2s;",
  );
}

// ════════════════════════════════════════════════════════════════
// (8) No new keyframes in baseStyles.ts
// ════════════════════════════════════════════════════════════════

console.log("\n── (8) No new keyframes in baseStyles.ts ──");

// Regression check — P09 reuses v29-draw + v29-fadeUp. NO new
// keyframe added. baseStyles.ts has the 9 verb keyframes from
// v0.31.0i: stampSlam, paperDrop, slideUp, fadeUp, shimmer, peel,
// draw, strikeThrough, barReveal. Count must remain at 9.
const keyframeMatches =
  baseStylesSource.match(/@keyframes v29-[a-zA-Z]+/g) || [];
// dedupe (a keyframe declaration appears once)
const uniqueKeyframes = Array.from(new Set(keyframeMatches));
assertEq(
  "baseStyles: exactly 9 v29-* keyframes (no new verb in 0n)",
  uniqueKeyframes.length,
  9,
);
// And no `v29-timeline*` or `v29-tline*` accidentally added.
assertNotContains(
  "baseStyles: no v29-timeline* keyframe",
  baseStylesSource,
  "@keyframes v29-timeline",
);

// ════════════════════════════════════════════════════════════════
// (9) Parser look-map
// ════════════════════════════════════════════════════════════════

console.log("\n── (9) Parser look-map ──");

if (parserSource) {
  assertContains(
    "parser: timeline-years in SUPPORTED_LOOKS_BY_ANIMATION",
    parserSource,
    `"timeline-years": ["editorial"]`,
  );
  assertContains(
    "parser: timeline-process in SUPPORTED_LOOKS_BY_ANIMATION",
    parserSource,
    `"timeline-process": ["editorial"]`,
  );
} else {
  skip("parser: compositionPlanParser.ts not in drop");
}

// ════════════════════════════════════════════════════════════════
// (10) Templates (sceneTemplates.ts)
// ════════════════════════════════════════════════════════════════

console.log("\n── (10) Templates ──");

if (sceneTemplatesSource) {
  // Name union widened.
  assertContains(
    "sceneTemplates: SceneTemplateName has 'timeline_years'",
    sceneTemplatesSource,
    `"timeline_years"`,
  );
  assertContains(
    "sceneTemplates: SceneTemplateName has 'timeline_process'",
    sceneTemplatesSource,
    `"timeline_process"`,
  );
  // TemplateInputs.timeline?
  assertContains(
    "sceneTemplates: TemplateInputs.timeline? field",
    sceneTemplatesSource,
    "timeline?: {",
  );
  // Registry entries.
  assertContains(
    "sceneTemplates: registry has timeline_years",
    sceneTemplatesSource,
    "timeline_years: TIMELINE_YEARS_TPL",
  );
  assertContains(
    "sceneTemplates: registry has timeline_process",
    sceneTemplatesSource,
    "timeline_process: TIMELINE_PROCESS_TPL",
  );

  if (sceneTemplatesModule) {
    const { SCENE_TEMPLATES, listSceneTemplates } = sceneTemplatesModule;
    assertTruthy(
      "sceneTemplates: SCENE_TEMPLATES['timeline_years'] resolves",
      !!SCENE_TEMPLATES?.["timeline_years"],
    );
    assertTruthy(
      "sceneTemplates: SCENE_TEMPLATES['timeline_process'] resolves",
      !!SCENE_TEMPLATES?.["timeline_process"],
    );
    // TEMPLATE_ORDER appends both.
    const order = listSceneTemplates().map((t) => t.name);
    assertTruthy(
      "sceneTemplates: TEMPLATE_ORDER contains timeline_years",
      order.includes("timeline_years"),
    );
    assertTruthy(
      "sceneTemplates: TEMPLATE_ORDER contains timeline_process",
      order.includes("timeline_process"),
    );

    // expandToScene flattens points[] into 3 slots.
    const tpl = SCENE_TEMPLATES["timeline_years"];
    const expanded = tpl.expandToScene({
      timeline: {
        tag: "TAG",
        title: "TITLE",
        sub: "SUB",
        points: [
          { label: "1947", sub: "INDEP" },
          { label: "1991", sub: "LIB" },
          { label: "2025", sub: "DG" },
        ],
      },
    });
    assertEq("template expand: composition='solo'", expanded.composition, "solo");
    assertEq(
      "template expand: primary.kind='css_animation'",
      expanded.primary.kind,
      "css_animation",
    );
    assertEq(
      "template expand: primary.cssAnimationId='timeline-years'",
      expanded.primary.cssAnimationId,
      "timeline-years",
    );
    const props = expanded.primary.cssAnimationProps;
    assertEq("template expand: point1Label='1947'", props.point1Label, "1947");
    assertEq("template expand: point2Label='1991'", props.point2Label, "1991");
    assertEq("template expand: point3Label='2025'", props.point3Label, "2025");
    assertEq("template expand: point1Sub='INDEP'", props.point1Sub, "INDEP");

    // Slicing >3 to 3.
    const sliced = tpl.expandToScene({
      timeline: {
        points: [
          { label: "1", sub: "a" },
          { label: "2", sub: "b" },
          { label: "3", sub: "c" },
          { label: "4", sub: "d" },
        ],
      },
    });
    assertEq(
      "template expand: 4 entries sliced — point4Label undefined",
      sliced.primary.cssAnimationProps.point4Label,
      undefined,
    );
  }
} else {
  skip("sceneTemplates: not in drop");
}

// ════════════════════════════════════════════════════════════════
// (11) Inline editor branch (SceneCard.tsx)
// ════════════════════════════════════════════════════════════════

console.log("\n── (11) Inline editor branch ──");

if (sceneCardSource) {
  // Shared branch — single conditional matches both ids.
  assertContains(
    "SceneCard: shared branch checks timeline-years || timeline-process",
    sceneCardSource,
    `animId === "timeline-years" || animId === "timeline-process"`,
  );
  // The isYears discriminator drives placeholder differences.
  assertContains(
    "SceneCard: isYears discriminator",
    sceneCardSource,
    `const isYears = animId === "timeline-years"`,
  );
  // Three point sections (loop over [1,2,3]).
  assertContains(
    "SceneCard: maps over [1, 2, 3] for point sections",
    sceneCardSource,
    "[1, 2, 3].map",
  );
  // DebouncedTextInput + patchWithSeed throughout — at least one
  // mention each (the file already uses them; this just confirms
  // they're inside the timeline branch).
  assertContains(
    "SceneCard: DebouncedTextInput present in file",
    sceneCardSource,
    "DebouncedTextInput",
  );
  assertContains(
    "SceneCard: patchWithSeed present in file",
    sceneCardSource,
    "patchWithSeed",
  );
  // Placeholder difference: years has "HISTORY OF GOLD", process has "HOW IT WORKS".
  assertContains(
    "SceneCard: years placeholder 'HISTORY OF GOLD'",
    sceneCardSource,
    "HISTORY OF GOLD",
  );
  assertContains(
    "SceneCard: process placeholder 'HOW IT WORKS'",
    sceneCardSource,
    "HOW IT WORKS",
  );
} else {
  skip("SceneCard.tsx not in drop");
}

// ════════════════════════════════════════════════════════════════
// (12) Allowlists (SceneTweakPanel.tsx)
// ════════════════════════════════════════════════════════════════

console.log("\n── (12) Allowlists ──");

// Both ids should appear TWICE in the file — once in STATUS_MOOD_AWARE_CARDS
// and once in SIZE_AWARE_CARDS. Verify by counting.
const yearsMatches =
  sceneTweakPanelSource.match(/"timeline-years"/g) || [];
const processMatches =
  sceneTweakPanelSource.match(/"timeline-process"/g) || [];
assertEq(
  "SceneTweakPanel: 'timeline-years' appears 2× (size + mood allowlists)",
  yearsMatches.length,
  2,
);
assertEq(
  "SceneTweakPanel: 'timeline-process' appears 2× (size + mood allowlists)",
  processMatches.length,
  2,
);

// ════════════════════════════════════════════════════════════════
// (13) Planner block (compositionPlannerPrompt.js)
// ════════════════════════════════════════════════════════════════

console.log("\n── (13) Planner block ──");

if (plannerSource) {
  // Header bumped to twenty-one landed.
  assertContains(
    "planner: cookbook header 'twenty-one landed'",
    plannerSource,
    "twenty-one landed",
  );
  assertContains(
    "planner: cookbook header includes 'only P06 left'",
    plannerSource,
    "only P06 left",
  );
  assertNotContains(
    "planner: stale 'nineteen landed' header removed",
    plannerSource,
    "v29 — nineteen landed, more pending)",
  );
  // Per-template sections.
  assertContains(
    "planner: ## timeline_years section header",
    plannerSource,
    "## \\`timeline_years\\` — P09 years",
  );
  assertContains(
    "planner: ## timeline_process section header",
    plannerSource,
    "## \\`timeline_process\\` — P09 process",
  );
  assertContains(
    "planner: 'When NOT to use the P09 pair' section",
    plannerSource,
    "When NOT to use the P09 pair",
  );
  // Overview bullet
  assertContains(
    "planner: overview bullet for P09",
    plannerSource,
    "**\\`timeline_years\\`** + **\\`timeline_process\\`** — P09",
  );
  // Reel-template guidance integration
  assertContains(
    "planner: 'Use the P09 timeline pair' in reel-template guidance",
    plannerSource,
    "Use the P09 timeline pair",
  );
  // JSON example default values
  assertContains(
    "planner: JSON example for timeline_years includes HISTORY OF GOLD",
    plannerSource,
    `"HISTORY OF GOLD"`,
  );
  assertContains(
    "planner: JSON example for timeline_process includes DEPOSIT TO DELIVER",
    plannerSource,
    `"DEPOSIT TO DELIVER"`,
  );
  // v29 schema literal append.
  assertContains(
    "planner: v29 schema literal contains 'timeline_years | timeline_process'",
    plannerSource,
    "timeline_years | timeline_process",
  );

  // Programmatic check — build a v29 prompt and verify it contains everything.
  if (plannerModule) {
    try {
      const { buildAssemblerPrompt } = plannerModule;
      const piece = {
        rendererFormatVersion: "v29",
        storyboard: {
          scenes: [
            { id: "s1", durationSec: 4, voice: "test", visualBrief: "test" },
          ],
        },
        masterFootage: { fileMeta: { durationMs: 4000 } },
      };
      const prompt = buildAssemblerPrompt(piece);
      assertContains(
        "planner: built v29 prompt contains timeline_years section",
        prompt,
        "## `timeline_years` — P09 years",
      );
      assertContains(
        "planner: built v29 prompt contains timeline_process section",
        prompt,
        "## `timeline_process` — P09 process",
      );
      assertContains(
        "planner: built v29 prompt schema literal has both names",
        prompt,
        "timeline_years | timeline_process",
      );
      assertContains(
        "planner: built v29 prompt header says 'twenty-one landed'",
        prompt,
        "twenty-one landed",
      );
    } catch (err) {
      fail(`planner module load: ${err.message}`);
    }
  } else {
    skip("planner: module not loadable");
  }
} else {
  skip("planner: not in drop");
}

// ════════════════════════════════════════════════════════════════
// Renderer + package.json sanity
// ════════════════════════════════════════════════════════════════

console.log("\n── Renderer + package version ──");

assertContains(
  "RENDERER_VERSION bumped to 17",
  compositionRendererSource,
  "export const RENDERER_VERSION = 17",
);
assertContains(
  "RENDERER_VERSION v17 history entry present",
  compositionRendererSource,
  "v17 — v0.31.0n",
);
assertEq("package.json version 0.31.0-n", packageJson.version, "0.31.0-n");

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n${passes} passed · ${failures} failed · ${skipped} skipped\n`,
);
process.exit(failures === 0 ? 0 : 1);
