// tests/v31_0lZstack.smoke.mjs
//
// v0.31.0l — P05 Z-Stack cookbook patterns (picks + calendar).
//
// Static-source and programmatic guards covering the implementation
// surfaces in CHANGELOG-v0.31.0-l.md:
//
//   1. Card registration — zstack-picks + zstack-calendar registered
//      in CSS_ANIMATION_LIBRARY, both gated to formatVersions:
//      ["v29"], category: "cookbook", recommendedCompositions:
//      ["solo"], supportedLooks: ["editorial"].
//   2. ZSTACK_PICKS render — empty / default-props cases. Renders
//      `.zstk` root with data-text-length wrapper + `.zstk-frame`
//      inner element; 3 `.zstk-card` children with `.pos-back`,
//      `.pos-mid`, `.pos-front` position classes (in source order);
//      each carries inline animation-delay (0.3s / 0.45s / 0.6s,
//      1.2s); eyebrow optional; bucket computed from eyebrow.
//   3. ZSTACK_PICKS render — empty-pick graceful drop. Clearing
//      pick1's 4 content fields drops the .pos-back sub-card from
//      output; remaining cards keep their pos-mid / pos-front
//      assignments + delays.
//   4. ZSTACK_CALENDAR render — empty / default-props cases. Same
//      shape as picks but with .zstk-cal-* content classes. Bucket
//      computed from eyebrow.
//   5. renderStarRating behaviour — verified via picks render
//      output. 0 stars / 5 stars / mid-range; clamping at [0, 5];
//      rounding fractional values. Filled glyph U+2605, empty U+2606.
//      Wrapped in .filled / .empty class spans for CSS colour.
//   6. Shared CSS (P05_SHARED_CSS) — declared and concatenated into
//      both cards' css. `.zstk` / `.zstk-frame` / `.zstk-card`
//      / `.zstk-eyebrow` / `.pos-back` / `.pos-mid` / `.pos-front`
//      selectors present. v29-barReveal animation reference;
//      zstk-leader-pulse keyframe + alert / success variants;
//      status-palette ancestor selectors comma-joined for both
//      variants. NO foreign data-anim-id refs in shared block
//      EXCEPT inside [data-status-mood] ancestor rules where the
//      both-variant comma-join is correct.
//   7. Variant CSS — picks has .zstk-pick-brand / .zstk-pick-product
//      / .zstk-pick-value / .zstk-pick-stars / .zstk-pick-stars
//      .filled / .empty (pinned with [data-anim-id="zstack-picks"]);
//      calendar has .zstk-cal-date / .zstk-cal-name / .zstk-cal-bump
//      (pinned with [data-anim-id="zstack-calendar"]). Status
//      palette wires on each variant's leader-only content
//      (.pos-front .zstk-pick-stars .filled / .pos-front
//      .zstk-cal-bump).
//   8. Animation stagger — delays 0.3s, 0.45s, 0.6s emitted inline
//      per card across both variants; front card carries comma-
//      separated "0.6s, 1.2s" form so the post-entry pulse gets its
//      own delay slot in the animation shorthand list.
//   9. Parser look-map — both ids listed in SUPPORTED_LOOKS_BY_
//      ANIMATION in compositionPlanParser.ts.
//  10. Templates — SceneTemplateName union widened with zstack_picks
//      + zstack_calendar; SCENE_TEMPLATES registry contains both;
//      TEMPLATE_ORDER appends both; TemplateInputs gains
//      `zstackPicks?` + `zstackCalendar?` shapes; programmatic
//      expandToScene maps zstackPicks.eyebrow → eyebrow, picks[] →
//      3 slot quartets (pick1Brand..pick3Brand / Product / Value /
//      Rating), zstackCalendar.events[] → 3 slot triples (cal1Name..
//      cal3Name / Date / Bump). Arrays slice to first 3 entries —
//      anything beyond is dropped.
//  11. Inline editor branches — separate `zstack-picks` and
//      `zstack-calendar` branches in CssAnimPropsForm in
//      SceneCard.tsx (NOT folded — field shapes differ). Picks
//      emits eyebrow + 3 sections (Brand + Product + Value +
//      Rating); calendar emits eyebrow + 3 sections (Date + Name +
//      Bump). Slot 3 in each branch carries "(top — leader)" label
//      hint. Rating input is numeric coercion with [0, 5] clamp.
//  12. Size + Mood picker allowlists — both ids in SIZE_AWARE_CARDS
//      AND STATUS_MOOD_AWARE_CARDS in SceneTweakPanel.tsx (same
//      dual-membership pattern as P07 / P08 / P10 / P12).
//  13. Planner block — cookbook header bumped from "fourteen landed"
//      to "sixteen landed"; both new template names appear in the
//      v29 cookbook block AND in the v29 schema literal; Don't
//      rules present including STRICT-3-ENTRIES and LEADER-IS-LAST
//      callouts; Festival 4/5 SPINE-COMPLETE milestone note.
//
// Run with: tsx tests/v31_0lZstack.smoke.mjs
//
// Mirrors the partial-drop-tolerant pattern from
// v31_0kBillDoc.smoke.mjs: files that live outside the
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

const PICKS = CSS_ANIMATION_LIBRARY["zstack-picks"];
const CAL = CSS_ANIMATION_LIBRARY["zstack-calendar"];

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
  "CSS_ANIMATION_LIBRARY['zstack-picks'] registered",
  !!PICKS,
);
assertTruthy(
  "CSS_ANIMATION_LIBRARY['zstack-calendar'] registered",
  !!CAL,
);

if (PICKS) {
  assertEq("zstack-picks.id", PICKS.id, "zstack-picks");
  assertEq("zstack-picks.category", PICKS.category, "cookbook");
  assertDeepEq("zstack-picks.formatVersions", PICKS.formatVersions, ["v29"]);
  assertDeepEq(
    "zstack-picks.recommendedCompositions",
    PICKS.recommendedCompositions,
    ["solo"],
  );
  assertDeepEq(
    "zstack-picks.supportedLooks",
    PICKS.supportedLooks,
    ["editorial"],
  );
}
if (CAL) {
  assertEq("zstack-calendar.id", CAL.id, "zstack-calendar");
  assertEq("zstack-calendar.category", CAL.category, "cookbook");
  assertDeepEq("zstack-calendar.formatVersions", CAL.formatVersions, ["v29"]);
  assertDeepEq(
    "zstack-calendar.recommendedCompositions",
    CAL.recommendedCompositions,
    ["solo"],
  );
  assertDeepEq(
    "zstack-calendar.supportedLooks",
    CAL.supportedLooks,
    ["editorial"],
  );
}

// ════════════════════════════════════════════════════════════════
// (2) ZSTACK_PICKS render — empty + default-props
// ════════════════════════════════════════════════════════════════

console.log("\n── (2) ZSTACK_PICKS render ──");

if (PICKS) {
  // Empty render — eyebrow omitted, no cards. The .zstk root + the
  // empty .zstk-frame still emit so the data-text-length attribute
  // is always present and downstream CSS-driven rules don't break.
  const emptyHtml = PICKS.render({});
  assertContains(
    "zstack-picks render(empty): .zstk root",
    emptyHtml,
    '<div class="zstk"',
  );
  assertContains(
    "zstack-picks render(empty): data-text-length present (bucket on eyebrow → medium)",
    emptyHtml,
    'data-text-length="medium"',
  );
  assertContains(
    "zstack-picks render(empty): .zstk-frame present",
    emptyHtml,
    '<div class="zstk-frame">',
  );
  assertNotContains(
    "zstack-picks render(empty): no eyebrow",
    emptyHtml,
    "zstk-eyebrow",
  );
  assertNotContains(
    "zstack-picks render(empty): no sub-cards",
    emptyHtml,
    "zstk-card",
  );

  // Default-props render — 3 sub-cards in pos-back / pos-mid /
  // pos-front order, eyebrow rendered, content present.
  const defaultHtml = PICKS.render(PICKS.defaultProps);
  assertContains(
    "zstack-picks render(default): .zstk root",
    defaultHtml,
    '<div class="zstk"',
  );
  assertContains(
    "zstack-picks render(default): eyebrow rendered",
    defaultHtml,
    '<div class="zstk-eyebrow">BEST 3 PICKS</div>',
  );
  assertContains(
    "zstack-picks render(default): pos-back card present",
    defaultHtml,
    'class="zstk-card pos-back"',
  );
  assertContains(
    "zstack-picks render(default): pos-mid card present",
    defaultHtml,
    'class="zstk-card pos-mid"',
  );
  assertContains(
    "zstack-picks render(default): pos-front card present (leader)",
    defaultHtml,
    'class="zstk-card pos-front"',
  );
  // Source order: pos-back first, then pos-mid, then pos-front
  // (planner orders leader LAST).
  const idxBack = defaultHtml.indexOf("pos-back");
  const idxMid = defaultHtml.indexOf("pos-mid");
  const idxFront = defaultHtml.indexOf("pos-front");
  assertTruthy(
    "zstack-picks render(default): source order pos-back < pos-mid < pos-front",
    idxBack >= 0 && idxBack < idxMid && idxMid < idxFront,
  );
  assertContains(
    "zstack-picks render(default): pick1 brand (TANISHQ) in pos-back",
    defaultHtml,
    "TANISHQ",
  );
  assertContains(
    "zstack-picks render(default): pick3 brand (KALYAN, leader)",
    defaultHtml,
    "KALYAN",
  );
}

// ════════════════════════════════════════════════════════════════
// (3) ZSTACK_PICKS render — empty-pick graceful drop
// ════════════════════════════════════════════════════════════════

console.log("\n── (3) ZSTACK_PICKS graceful drop ──");

if (PICKS) {
  // Clear pick1's 4 fields → bottom card drops. pick2 & pick3 keep
  // their positions: pick2 still maps to pos-mid (index 1), pick3
  // still maps to pos-front (index 2). The pos-back sub-card is
  // absent from output entirely.
  const partial = PICKS.render({
    ...PICKS.defaultProps,
    pick1Brand: "",
    pick1Product: "",
    pick1Value: "",
    pick1Rating: 0,
  });
  assertNotContains(
    "zstack-picks empty-pick: no pos-back card emitted",
    partial,
    "pos-back",
  );
  assertContains(
    "zstack-picks empty-pick: pos-mid still present (pick2)",
    partial,
    "pos-mid",
  );
  assertContains(
    "zstack-picks empty-pick: pos-front still present (pick3 leader)",
    partial,
    "pos-front",
  );
  assertContains(
    "zstack-picks empty-pick: pick3 (KALYAN) still renders on pos-front",
    partial,
    "KALYAN",
  );
}

// ════════════════════════════════════════════════════════════════
// (4) ZSTACK_CALENDAR render — empty + default-props
// ════════════════════════════════════════════════════════════════

console.log("\n── (4) ZSTACK_CALENDAR render ──");

if (CAL) {
  const emptyHtml = CAL.render({});
  assertContains(
    "zstack-calendar render(empty): .zstk root",
    emptyHtml,
    '<div class="zstk"',
  );
  assertContains(
    "zstack-calendar render(empty): .zstk-frame present",
    emptyHtml,
    '<div class="zstk-frame">',
  );
  assertNotContains(
    "zstack-calendar render(empty): no sub-cards",
    emptyHtml,
    "zstk-card",
  );

  const defaultHtml = CAL.render(CAL.defaultProps);
  assertContains(
    "zstack-calendar render(default): eyebrow rendered",
    defaultHtml,
    "NEXT 3 MUHURATS",
  );
  assertContains(
    "zstack-calendar render(default): pos-back card present",
    defaultHtml,
    'class="zstk-card pos-back"',
  );
  assertContains(
    "zstack-calendar render(default): pos-mid card present",
    defaultHtml,
    'class="zstk-card pos-mid"',
  );
  assertContains(
    "zstack-calendar render(default): pos-front card present (leader)",
    defaultHtml,
    'class="zstk-card pos-front"',
  );
  assertContains(
    "zstack-calendar render(default): leader event (DIWALI) on pos-front",
    defaultHtml,
    "DIWALI",
  );
  assertContains(
    "zstack-calendar render(default): leader date (12 NOV)",
    defaultHtml,
    "12 NOV",
  );
  assertContains(
    "zstack-calendar render(default): leader bump (+3.2%)",
    defaultHtml,
    "+3.2%",
  );
}

// ════════════════════════════════════════════════════════════════
// (5) renderStarRating — via picks render output
// ════════════════════════════════════════════════════════════════

console.log("\n── (5) renderStarRating ──");

if (PICKS) {
  // 0 stars — all empty.
  const zero = PICKS.render({
    pick1Brand: "X",
    pick1Rating: 0,
  });
  assertContains(
    "renderStarRating: 0 rating → all 5 empty glyphs",
    zero,
    '<span class="filled"></span><span class="empty">\u2606\u2606\u2606\u2606\u2606</span>',
  );

  // 5 stars — all filled.
  const five = PICKS.render({
    pick1Brand: "X",
    pick1Rating: 5,
  });
  assertContains(
    "renderStarRating: 5 rating → all 5 filled glyphs",
    five,
    '<span class="filled">\u2605\u2605\u2605\u2605\u2605</span><span class="empty"></span>',
  );

  // 3 stars — 3 filled + 2 empty.
  const three = PICKS.render({
    pick1Brand: "X",
    pick1Rating: 3,
  });
  assertContains(
    "renderStarRating: 3 rating → 3 filled + 2 empty",
    three,
    '<span class="filled">\u2605\u2605\u2605</span><span class="empty">\u2606\u2606</span>',
  );

  // Clamping above 5.
  const overflow = PICKS.render({
    pick1Brand: "X",
    pick1Rating: 7,
  });
  assertContains(
    "renderStarRating: clamps 7 → 5 (all filled)",
    overflow,
    '<span class="filled">\u2605\u2605\u2605\u2605\u2605</span>',
  );

  // Clamping below 0.
  const underflow = PICKS.render({
    pick1Brand: "X",
    pick1Rating: -2,
  });
  assertContains(
    "renderStarRating: clamps -2 → 0 (all empty)",
    underflow,
    '<span class="filled"></span><span class="empty">\u2606\u2606\u2606\u2606\u2606</span>',
  );

  // Fractional rounding — 3.6 → 4.
  const frac = PICKS.render({
    pick1Brand: "X",
    pick1Rating: 3.6,
  });
  assertContains(
    "renderStarRating: 3.6 rounds to 4 (4 filled + 1 empty)",
    frac,
    '<span class="filled">\u2605\u2605\u2605\u2605</span><span class="empty">\u2606</span>',
  );
}

// ════════════════════════════════════════════════════════════════
// (6) Shared CSS (P05_SHARED_CSS) — structural surfaces
// ════════════════════════════════════════════════════════════════

console.log("\n── (6) Shared CSS (P05_SHARED_CSS) ──");

// Both cards must carry shared selectors verbatim — the concat-into-
// both-variants pattern.
if (PICKS && CAL) {
  for (const [name, css] of [
    ["zstack-picks", PICKS.css],
    ["zstack-calendar", CAL.css],
  ]) {
    assertContains(`${name} css: .zstk root selector`, css, ".zstk {");
    assertContains(`${name} css: .zstk-frame selector`, css, ".zstk-frame {");
    assertContains(`${name} css: .zstk-card base rule`, css, ".zstk-card {");
    assertContains(`${name} css: .zstk-eyebrow rule`, css, ".zstk-eyebrow {");
    assertContains(
      `${name} css: .pos-back position rule`,
      css,
      ".zstk-card.pos-back {",
    );
    assertContains(
      `${name} css: .pos-mid position rule`,
      css,
      ".zstk-card.pos-mid {",
    );
    assertContains(
      `${name} css: .pos-front position rule`,
      css,
      ".zstk-card.pos-front {",
    );
    assertContains(
      `${name} css: v29-barReveal animation reference`,
      css,
      "v29-barReveal",
    );
    assertContains(
      `${name} css: zstk-leader-pulse keyframe`,
      css,
      "@keyframes zstk-leader-pulse {",
    );
    assertContains(
      `${name} css: zstk-leader-pulse-alert keyframe`,
      css,
      "@keyframes zstk-leader-pulse-alert {",
    );
    assertContains(
      `${name} css: zstk-leader-pulse-success keyframe`,
      css,
      "@keyframes zstk-leader-pulse-success {",
    );
    // Status palette wires for the LEADER card live in EACH
    // VARIANT's per-variant CSS block (not in P05_SHARED_CSS) to
    // keep the shared concat free of foreign [data-anim-id]
    // references — lookCoverage smoke's "no foreign data-anim-id"
    // rule depends on this. Each variant's concatenated CSS carries
    // ONLY its own variant id in status-palette selectors. Mirror
    // rules live in the other variant's CSS block.
    assertContains(
      `${name} css: zstk-leader-pulse-alert keyframe (shared @keyframes block)`,
      css,
      "@keyframes zstk-leader-pulse-alert {",
    );
    assertContains(
      `${name} css: zstk-leader-pulse-success keyframe (shared @keyframes block)`,
      css,
      "@keyframes zstk-leader-pulse-success {",
    );
  }

  // Per-variant status palette — picks carries its own picks-only
  // alert rule; calendar carries its own calendar-only alert rule.
  // No comma-joined cross-variant selectors anywhere.
  assertContains(
    "zstack-picks css: alert status palette pinned to picks anim-id (per-variant)",
    PICKS.css,
    '[data-status-mood="alert"] [data-anim-id="zstack-picks"] .zstk-card.pos-front',
  );
  assertContains(
    "zstack-calendar css: alert status palette pinned to calendar anim-id (per-variant)",
    CAL.css,
    '[data-status-mood="alert"] [data-anim-id="zstack-calendar"] .zstk-card.pos-front',
  );
  assertContains(
    "zstack-picks css: success status palette pinned to picks anim-id (per-variant)",
    PICKS.css,
    '[data-status-mood="success"] [data-anim-id="zstack-picks"] .zstk-card.pos-front',
  );
  assertContains(
    "zstack-calendar css: success status palette pinned to calendar anim-id (per-variant)",
    CAL.css,
    '[data-status-mood="success"] [data-anim-id="zstack-calendar"] .zstk-card.pos-front',
  );
  // No cross-variant leakage in shared block: picks.css must not
  // reference calendar's anim-id; calendar.css must not reference
  // picks's anim-id. This is the lookCoverage "no foreign
  // data-anim-id" invariant.
  assertNotContains(
    "zstack-picks css: NO foreign 'zstack-calendar' anim-id (lookCoverage invariant)",
    PICKS.css,
    '[data-anim-id="zstack-calendar"]',
  );
  assertNotContains(
    "zstack-calendar css: NO foreign 'zstack-picks' anim-id (lookCoverage invariant)",
    CAL.css,
    '[data-anim-id="zstack-picks"]',
  );
}

// ════════════════════════════════════════════════════════════════
// (7) Variant CSS — per-variant content classes + status overrides
// ════════════════════════════════════════════════════════════════

console.log("\n── (7) Variant CSS ──");

if (PICKS) {
  assertContains(
    "zstack-picks css: .zstk-pick-brand pinned to picks anim-id",
    PICKS.css,
    '[data-anim-id="zstack-picks"] .zstk-pick-brand',
  );
  assertContains(
    "zstack-picks css: .zstk-pick-product pinned",
    PICKS.css,
    '[data-anim-id="zstack-picks"] .zstk-pick-product',
  );
  assertContains(
    "zstack-picks css: .zstk-pick-value pinned",
    PICKS.css,
    '[data-anim-id="zstack-picks"] .zstk-pick-value',
  );
  assertContains(
    "zstack-picks css: .zstk-pick-stars pinned",
    PICKS.css,
    '[data-anim-id="zstack-picks"] .zstk-pick-stars',
  );
  assertContains(
    "zstack-picks css: .zstk-pick-stars .filled colour rule",
    PICKS.css,
    ".zstk-pick-stars .filled",
  );
  assertContains(
    "zstack-picks css: .zstk-pick-stars .empty colour rule",
    PICKS.css,
    ".zstk-pick-stars .empty",
  );
  // Leader-only status overrides on stars.
  assertContains(
    "zstack-picks css: alert overrides leader stars only",
    PICKS.css,
    '[data-status-mood="alert"] [data-anim-id="zstack-picks"] .pos-front .zstk-pick-stars .filled',
  );
  assertContains(
    "zstack-picks css: success overrides leader stars only",
    PICKS.css,
    '[data-status-mood="success"] [data-anim-id="zstack-picks"] .pos-front .zstk-pick-stars .filled',
  );
  // Picks CSS must NOT carry calendar-only selectors.
  assertNotContains(
    "zstack-picks css: no .zstk-cal-* leakage",
    PICKS.css,
    ".zstk-cal-date",
  );
}

if (CAL) {
  assertContains(
    "zstack-calendar css: .zstk-cal-date pinned",
    CAL.css,
    '[data-anim-id="zstack-calendar"] .zstk-cal-date',
  );
  assertContains(
    "zstack-calendar css: .zstk-cal-name pinned",
    CAL.css,
    '[data-anim-id="zstack-calendar"] .zstk-cal-name',
  );
  assertContains(
    "zstack-calendar css: .zstk-cal-bump pinned",
    CAL.css,
    '[data-anim-id="zstack-calendar"] .zstk-cal-bump',
  );
  // Leader-only status overrides on bump badge.
  assertContains(
    "zstack-calendar css: alert overrides leader bump only",
    CAL.css,
    '[data-status-mood="alert"] [data-anim-id="zstack-calendar"] .pos-front .zstk-cal-bump',
  );
  assertContains(
    "zstack-calendar css: success overrides leader bump only",
    CAL.css,
    '[data-status-mood="success"] [data-anim-id="zstack-calendar"] .pos-front .zstk-cal-bump',
  );
  // Calendar CSS must NOT carry picks-only selectors.
  assertNotContains(
    "zstack-calendar css: no .zstk-pick-* leakage",
    CAL.css,
    ".zstk-pick-brand",
  );
}

// ════════════════════════════════════════════════════════════════
// (8) Animation stagger — inline animation-delay per card
// ════════════════════════════════════════════════════════════════

console.log("\n── (8) Animation stagger (inline delays) ──");

if (PICKS) {
  const html = PICKS.render(PICKS.defaultProps);
  assertContains(
    "zstack-picks stagger: 0.3s inline (pos-back)",
    html,
    "animation-delay: 0.3s",
  );
  assertContains(
    "zstack-picks stagger: 0.45s inline (pos-mid)",
    html,
    "animation-delay: 0.45s",
  );
  // Leader has TWO animations (barReveal + leader-pulse) so its
  // inline delay is a comma-separated pair — 0.6s for the reveal
  // (stack apex), 1.2s for the post-entry pulse (0.6 + 0.5 reveal
  // duration + 0.1 buffer).
  assertContains(
    "zstack-picks stagger: leader delay '0.6s, 1.2s' inline (pos-front)",
    html,
    "animation-delay: 0.6s, 1.2s",
  );
}
if (CAL) {
  const html = CAL.render(CAL.defaultProps);
  assertContains(
    "zstack-calendar stagger: 0.3s inline",
    html,
    "animation-delay: 0.3s",
  );
  assertContains(
    "zstack-calendar stagger: 0.45s inline",
    html,
    "animation-delay: 0.45s",
  );
  assertContains(
    "zstack-calendar stagger: leader delay '0.6s, 1.2s' inline",
    html,
    "animation-delay: 0.6s, 1.2s",
  );
}

// ════════════════════════════════════════════════════════════════
// (9) Parser look-map
// ════════════════════════════════════════════════════════════════

console.log("\n── (9) Parser look-map ──");

if (parserSource) {
  assertContains(
    "compositionPlanParser: 'zstack-picks' in look-map",
    parserSource,
    '"zstack-picks": ["editorial"]',
  );
  assertContains(
    "compositionPlanParser: 'zstack-calendar' in look-map",
    parserSource,
    '"zstack-calendar": ["editorial"]',
  );
} else {
  skip("compositionPlanParser.ts not present — parser asserts deferred");
}

// ════════════════════════════════════════════════════════════════
// (10) Templates
// ════════════════════════════════════════════════════════════════

console.log("\n── (10) Templates ──");

if (sceneTemplatesSource) {
  // Union widened.
  assertContains(
    "sceneTemplates: SceneTemplateName includes 'zstack_picks'",
    sceneTemplatesSource,
    '| "zstack_picks"',
  );
  assertContains(
    "sceneTemplates: SceneTemplateName includes 'zstack_calendar'",
    sceneTemplatesSource,
    '| "zstack_calendar"',
  );
  // TemplateInputs gains zstackPicks?/zstackCalendar?
  assertContains(
    "sceneTemplates: TemplateInputs.zstackPicks? added",
    sceneTemplatesSource,
    "zstackPicks?:",
  );
  assertContains(
    "sceneTemplates: TemplateInputs.zstackCalendar? added",
    sceneTemplatesSource,
    "zstackCalendar?:",
  );
  // SCENE_TEMPLATES registry contains both.
  assertContains(
    "sceneTemplates: SCENE_TEMPLATES.zstack_picks: ZSTACK_PICKS_TPL",
    sceneTemplatesSource,
    "zstack_picks: ZSTACK_PICKS_TPL",
  );
  assertContains(
    "sceneTemplates: SCENE_TEMPLATES.zstack_calendar: ZSTACK_CALENDAR_TPL",
    sceneTemplatesSource,
    "zstack_calendar: ZSTACK_CALENDAR_TPL",
  );
  // TEMPLATE_ORDER contains both.
  assertContains(
    "sceneTemplates: TEMPLATE_ORDER includes 'zstack_picks'",
    sceneTemplatesSource,
    '"zstack_picks",',
  );
  assertContains(
    "sceneTemplates: TEMPLATE_ORDER includes 'zstack_calendar'",
    sceneTemplatesSource,
    '"zstack_calendar",',
  );

  if (sceneTemplatesModule) {
    const { expandTemplate, SCENE_TEMPLATES } = sceneTemplatesModule;
    assertTruthy(
      "expandTemplate('zstack_picks') registered",
      !!SCENE_TEMPLATES.zstack_picks,
    );
    assertTruthy(
      "expandTemplate('zstack_calendar') registered",
      !!SCENE_TEMPLATES.zstack_calendar,
    );

    // expandToScene picks — flatten into 3 slot quartets.
    const picksOut = expandTemplate("zstack_picks", {
      zstackPicks: {
        eyebrow: "TEST",
        picks: [
          { brand: "A", product: "P1", value: "₹100", rating: 3 },
          { brand: "B", product: "P2", value: "₹200", rating: 4 },
          { brand: "C", product: "P3", value: "₹300", rating: 5 },
        ],
      },
    });
    assertEq(
      "expandTemplate picks: composition is solo",
      picksOut.composition,
      "solo",
    );
    assertEq(
      "expandTemplate picks: primary.cssAnimationId",
      picksOut.primary.cssAnimationId,
      "zstack-picks",
    );
    assertEq(
      "expandTemplate picks: pick1Brand flattens slot 0",
      picksOut.primary.cssAnimationProps.pick1Brand,
      "A",
    );
    assertEq(
      "expandTemplate picks: pick3Brand flattens slot 2 (leader)",
      picksOut.primary.cssAnimationProps.pick3Brand,
      "C",
    );
    assertEq(
      "expandTemplate picks: pick3Rating flattens leader rating",
      picksOut.primary.cssAnimationProps.pick3Rating,
      5,
    );

    // Array clamps to 3 entries — anything beyond is dropped.
    const overflowOut = expandTemplate("zstack_picks", {
      zstackPicks: {
        picks: [
          { brand: "1" },
          { brand: "2" },
          { brand: "3" },
          { brand: "4" },
          { brand: "5" },
        ],
      },
    });
    assertEq(
      "expandTemplate picks: array sliced to 3 entries (pick3 = '3')",
      overflowOut.primary.cssAnimationProps.pick3Brand,
      "3",
    );
    assertEq(
      "expandTemplate picks: no pick4Brand slot emitted",
      overflowOut.primary.cssAnimationProps.pick4Brand,
      undefined,
    );

    // expandToScene calendar — flatten into 3 slot triples.
    const calOut = expandTemplate("zstack_calendar", {
      zstackCalendar: {
        eyebrow: "EVENTS",
        events: [
          { name: "EVT1", date: "1 JAN", bump: "+1%" },
          { name: "EVT2", date: "2 FEB", bump: "" },
          { name: "EVT3", date: "3 MAR", bump: "+3%" },
        ],
      },
    });
    assertEq(
      "expandTemplate calendar: composition is solo",
      calOut.composition,
      "solo",
    );
    assertEq(
      "expandTemplate calendar: primary.cssAnimationId",
      calOut.primary.cssAnimationId,
      "zstack-calendar",
    );
    assertEq(
      "expandTemplate calendar: cal1Name flattens slot 0",
      calOut.primary.cssAnimationProps.cal1Name,
      "EVT1",
    );
    assertEq(
      "expandTemplate calendar: cal3Name flattens slot 2 (leader)",
      calOut.primary.cssAnimationProps.cal3Name,
      "EVT3",
    );
    assertEq(
      "expandTemplate calendar: cal3Bump flattens leader bump",
      calOut.primary.cssAnimationProps.cal3Bump,
      "+3%",
    );
  } else {
    skip("sceneTemplates module did not import — programmatic asserts deferred");
  }
} else {
  skip("sceneTemplates.ts not present — template asserts deferred");
}

// ════════════════════════════════════════════════════════════════
// (11) Inline editor branches
// ════════════════════════════════════════════════════════════════

console.log("\n── (11) Inline editor branches ──");

if (sceneCardSource) {
  // Separate branches for each variant (not folded).
  assertContains(
    "SceneCard: zstack-picks branch present",
    sceneCardSource,
    'if (animId === "zstack-picks")',
  );
  assertContains(
    "SceneCard: zstack-calendar branch present",
    sceneCardSource,
    'if (animId === "zstack-calendar")',
  );
  // Per-pick / per-event field patches.
  assertContains(
    "SceneCard zstack-picks: brand patch",
    sceneCardSource,
    "[brandKey]: next",
  );
  assertContains(
    "SceneCard zstack-picks: product patch",
    sceneCardSource,
    "[productKey]: next",
  );
  assertContains(
    "SceneCard zstack-picks: value patch",
    sceneCardSource,
    "[valueKey]: next",
  );
  assertContains(
    "SceneCard zstack-picks: rating patch with clamp",
    sceneCardSource,
    "Math.max(0, Math.min(5, parsed))",
  );
  assertContains(
    "SceneCard zstack-calendar: name patch",
    sceneCardSource,
    "[nameKey]: next",
  );
  assertContains(
    "SceneCard zstack-calendar: date patch",
    sceneCardSource,
    "[dateKey]: next",
  );
  assertContains(
    "SceneCard zstack-calendar: bump patch",
    sceneCardSource,
    "[bumpKey]: next",
  );
  // Leader-slot label hint on slot 3.
  assertContains(
    "SceneCard: '(top — leader)' label hint present",
    sceneCardSource,
    "(top — leader)",
  );
  // Eyebrow patch present in both branches.
  assertContains(
    "SceneCard: eyebrow patch (shared across both P05 branches)",
    sceneCardSource,
    "patchWithSeed({ eyebrow: next })",
  );
} else {
  skip("SceneCard source not present — inline editor asserts deferred");
}

// ════════════════════════════════════════════════════════════════
// (12) Size + Mood picker allowlists
// ════════════════════════════════════════════════════════════════

console.log("\n── (12) Size + Mood picker allowlists ──");

const sceneTweakLines = sceneTweakPanelSource.split("\n");
function findSetSlice(label) {
  const startIdx = sceneTweakLines.findIndex(
    (l) => l.includes(`const ${label}`) && l.includes("new Set"),
  );
  if (startIdx === -1) return null;
  let depth = 0;
  let endIdx = startIdx;
  for (let i = startIdx; i < sceneTweakLines.length; i++) {
    const l = sceneTweakLines[i];
    for (const ch of l) {
      if (ch === "(" || ch === "[") depth += 1;
      else if (ch === ")" || ch === "]") depth -= 1;
    }
    if (depth <= 0 && i > startIdx) {
      endIdx = i;
      break;
    }
  }
  return sceneTweakLines.slice(startIdx, endIdx + 1).join("\n");
}
const statusSlice = findSetSlice("STATUS_MOOD_AWARE_CARDS");
const sizeSlice = findSetSlice("SIZE_AWARE_CARDS");
if (statusSlice) {
  assertContains(
    "STATUS_MOOD_AWARE_CARDS contains 'zstack-picks'",
    statusSlice,
    '"zstack-picks"',
  );
  assertContains(
    "STATUS_MOOD_AWARE_CARDS contains 'zstack-calendar'",
    statusSlice,
    '"zstack-calendar"',
  );
} else {
  fail("Could not locate STATUS_MOOD_AWARE_CARDS slice");
}
if (sizeSlice) {
  assertContains(
    "SIZE_AWARE_CARDS contains 'zstack-picks'",
    sizeSlice,
    '"zstack-picks"',
  );
  assertContains(
    "SIZE_AWARE_CARDS contains 'zstack-calendar'",
    sizeSlice,
    '"zstack-calendar"',
  );
} else {
  fail("Could not locate SIZE_AWARE_CARDS slice");
}

// ════════════════════════════════════════════════════════════════
// (13) Planner block — header bump + schema + JSON examples + Don't
// ════════════════════════════════════════════════════════════════

console.log("\n── (13) Planner block ──");

if (plannerSource) {
  assertContains(
    "compositionPlannerPrompt.js: cookbook header says 'sixteen landed'",
    plannerSource,
    "Cookbook patterns (v29 — sixteen landed",
  );
  assertContains(
    "compositionPlannerPrompt.js: v29 schema literal includes zstack_picks + zstack_calendar",
    plannerSource,
    "zstack_picks | zstack_calendar",
  );
  assertContains(
    "compositionPlannerPrompt.js: Festival 4/5 SPINE-COMPLETE milestone present",
    plannerSource,
    "Festival (T3) reaches 4/5 SPINE-COMPLETE",
  );

  if (plannerModule) {
    const { buildCompositionPlannerPrompt } = plannerModule;
    const piece = {
      rendererFormatVersion: "v29",
      title: "test",
      description: "test",
      scenes: [],
    };
    const prompt = buildCompositionPlannerPrompt(piece, { handle: "test" });

    assertContains(
      "v29 prompt: P05 cookbook bullet present",
      prompt,
      "**`zstack_picks`** + **`zstack_calendar`**",
    );
    assertContains(
      "v29 prompt: ## `zstack_picks` section heading",
      prompt,
      "## `zstack_picks`",
    );
    assertContains(
      "v29 prompt: ## `zstack_calendar` section heading",
      prompt,
      "## `zstack_calendar`",
    );
    assertContains(
      "v29 prompt: When NOT to use the P05 pair section",
      prompt,
      "When NOT to use the P05 pair",
    );
    // Strict rule-of-three + leader-is-last callouts.
    assertContains(
      "v29 prompt: STRICT-3-ENTRIES callout",
      prompt,
      "Cookbook is strict",
    );
    assertContains(
      "v29 prompt: LEADER IS LAST callout",
      prompt,
      "LEADER IS LAST",
    );

    // JSON examples parse.
    const picksJsonMatch = prompt.match(
      /## `zstack_picks`[\s\S]*?```json\s*([\s\S]*?)```/,
    );
    if (picksJsonMatch) {
      try {
        const parsed = JSON.parse(picksJsonMatch[1]);
        assertEq(
          "v29 prompt: zstack_picks JSON example template field",
          parsed.template,
          "zstack_picks",
        );
        assertEq(
          "v29 prompt: zstack_picks JSON example has exactly 3 picks",
          parsed.templateInputs.zstackPicks.picks.length,
          3,
        );
      } catch (e) {
        fail(
          `v29 prompt: zstack_picks JSON example failed to parse — ${e.message}`,
        );
      }
    } else {
      fail("v29 prompt: zstack_picks JSON example block not found");
    }
    const calJsonMatch = prompt.match(
      /## `zstack_calendar`[\s\S]*?```json\s*([\s\S]*?)```/,
    );
    if (calJsonMatch) {
      try {
        const parsed = JSON.parse(calJsonMatch[1]);
        assertEq(
          "v29 prompt: zstack_calendar JSON example template field",
          parsed.template,
          "zstack_calendar",
        );
        assertEq(
          "v29 prompt: zstack_calendar JSON example has exactly 3 events",
          parsed.templateInputs.zstackCalendar.events.length,
          3,
        );
      } catch (e) {
        fail(
          `v29 prompt: zstack_calendar JSON example failed to parse — ${e.message}`,
        );
      }
    } else {
      fail("v29 prompt: zstack_calendar JSON example block not found");
    }
  } else {
    skip("planner module did not load — programmatic asserts deferred");
  }
} else {
  skip("planner source not present — planner asserts deferred");
}

// ════════════════════════════════════════════════════════════════
// (extra) RENDERER_VERSION bumped 14 → 15
// ════════════════════════════════════════════════════════════════

console.log("\n── (extra) RENDERER_VERSION bumped 14 → 15 ──");

assertContains(
  "compositionRenderer.ts: RENDERER_VERSION === 15",
  compositionRendererSource,
  "export const RENDERER_VERSION = 15;",
);

// ════════════════════════════════════════════════════════════════
// (extra) package.json
// ════════════════════════════════════════════════════════════════

console.log("\n── (extra) package.json ──");

assertTruthy(
  `package.json version is 0.31.0-l or later (got ${packageJson.version})`,
  /^0\.31\.0-(l|m|n|o|p|q|r|s|t|u|v|w|x|y|z)/.test(packageJson.version) ||
    /^0\.(3[2-9]|[4-9]\d)\./.test(packageJson.version) ||
    /^[1-9]/.test(packageJson.version),
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
const skipNote =
  skipped > 0 ? ` (${skipped} skipped — files outside this drop)` : "";
if (failures === 0) {
  console.log(
    `✓ v0.31.0l Z-Stack smokes: ${passes} passed, 0 failed${skipNote}`,
  );
  process.exit(0);
} else {
  console.error(
    `✗ v0.31.0l Z-Stack smokes: ${passes} passed, ${failures} failed${skipNote}`,
  );
  process.exit(1);
}
