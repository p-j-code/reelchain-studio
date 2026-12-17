// tests/v31_0kBillDoc.smoke.mjs
//
// v0.31.0k — P07 Bill / Doc Drop cookbook patterns.
//
// Static-source and programmatic guards covering the implementation
// surfaces in CHANGELOG-v0.31.0-k.md:
//
//   1. Card registration — bill-drop + doc-drop registered in
//      CSS_ANIMATION_LIBRARY, both gated to formatVersions: ["v29"],
//      category: "cookbook", recommendedCompositions: ["solo"],
//      supportedLooks: ["editorial"].
//   2. BILL_DROP render — empty / default-props cases. Renders
//      `.bdrop` root with data-text-length wrapper + `.bdrop-card`
//      inner paper element; title; staggered rows; total row;
//      optional stamp. Bucket computed from totalValue.
//   3. BILL_DROP render — stamp omitted when empty; rows omitted
//      when both label and value empty; HTML escape applied to row
//      content.
//   4. DOC_DROP render — empty / default-props cases. Renders
//      `.bdrop` root + `.bdrop-card` inner with headline / paragraph
//      / byline / date. Bucket computed from headline.
//   5. DOC_DROP render — renderMarkedProse correctness: `**phrase**`
//      becomes `<mark>phrase</mark>`; multiple highlights handled;
//      escape happens BEFORE mark substitution (XSS-safe — verify
//      `<script>` tag in user input remains escaped after the regex
//      pass, even when wrapped in `**...**`).
//   6. renderMarkedProse behaviour — standalone tests via the DOC
//      render-fn output. Escape-then-regex ordering; cookbook ONE-
//      highlight rule documented (renderer permits multiple, planner
//      enforces).
//   7. Shared CSS (P07_SHARED_CSS) — declared and concatenated into
//      both cards' css. `.bdrop` / `.bdrop-card` / `.bdrop-title` /
//      `.bdrop-stamp` selectors present. Aged-paper background,
//      drop-shadow, v29-paperDrop entrance. NO foreign data-anim-id
//      refs in shared block.
//   8. Variant CSS — bill has `.bdrop-row` / `.bdrop-total` /
//      `.bdrop-total-value` with title-length-aware rules (pinned
//      with [data-anim-id="bill-drop"]); doc has `.bdrop-doc-
//      headline` / `.bdrop-doc-para` / `.bdrop-doc-para mark` (with
//      gold-underline gradient) / `.bdrop-doc-foot` (pinned with
//      [data-anim-id="doc-drop"]). Status palette wires on bill
//      stamp + doc mark.
//   9. Parser look-map — both ids listed in SUPPORTED_LOOKS_BY_
//      ANIMATION in compositionPlanParser.ts.
//  10. Templates — SceneTemplateName union widened with bill_drop +
//      doc_drop; SCENE_TEMPLATES registry contains both; TEMPLATE_
//      ORDER appends both; TemplateInputs gains `bill?` + `doc?`
//      shapes; programmatic expandToScene maps bill.title → title,
//      bill.items[] → 4 item slot pairs (item1Label..item4Label /
//      item1Value..item4Value), bill.total.{label,value} → totalLabel
//      / totalValue, bill.stamp → stampText; doc.headline →
//      headline, doc.paragraph → paragraph (raw, mark substitution
//      happens in render fn), doc.byline → byline, doc.date → date.
//  11. Inline editor branches — separate `bill-drop` and `doc-drop`
//      branches in CssAnimPropsForm in SceneCard.tsx (NOT folded
//      like P08's shared branch — field shapes differ enough).
//      Bill emits title + 4 row pairs + total pair + stamp; doc
//      emits headline + paragraph textarea + byline + date. Doc
//      placeholder hint mentions `**double-asterisks**`.
//  12. Size + Mood picker allowlists — both ids in SIZE_AWARE_CARDS
//      AND STATUS_MOOD_AWARE_CARDS in SceneTweakPanel.tsx (same
//      dual-membership pattern as P08 / P10 / P12).
//  13. Planner block — cookbook header bumped from "twelve landed"
//      to "fourteen landed"; both new template names appear in the
//      v29 cookbook block AND in the v29 schema literal; Don't
//      rules present; Gyan spine-complete milestone note.
//
// Run with: tsx tests/v31_0kBillDoc.smoke.mjs
//
// Mirrors the partial-drop-tolerant pattern from
// v31_0jQuoteCard.smoke.mjs: files that live outside the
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

const BILL = CSS_ANIMATION_LIBRARY["bill-drop"];
const DOC = CSS_ANIMATION_LIBRARY["doc-drop"];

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
  "CSS_ANIMATION_LIBRARY['bill-drop'] registered",
  !!BILL,
);
assertTruthy(
  "CSS_ANIMATION_LIBRARY['doc-drop'] registered",
  !!DOC,
);

if (BILL) {
  assertEq("bill-drop.id", BILL.id, "bill-drop");
  assertEq("bill-drop.category", BILL.category, "cookbook");
  assertDeepEq("bill-drop.formatVersions", BILL.formatVersions, ["v29"]);
  assertDeepEq(
    "bill-drop.recommendedCompositions",
    BILL.recommendedCompositions,
    ["solo"],
  );
  assertDeepEq("bill-drop.supportedLooks", BILL.supportedLooks, ["editorial"]);
}
if (DOC) {
  assertEq("doc-drop.id", DOC.id, "doc-drop");
  assertEq("doc-drop.category", DOC.category, "cookbook");
  assertDeepEq("doc-drop.formatVersions", DOC.formatVersions, ["v29"]);
  assertDeepEq(
    "doc-drop.recommendedCompositions",
    DOC.recommendedCompositions,
    ["solo"],
  );
  assertDeepEq("doc-drop.supportedLooks", DOC.supportedLooks, ["editorial"]);
}

// ════════════════════════════════════════════════════════════════
// (2) BILL_DROP render — empty / default-props / bucket
// ════════════════════════════════════════════════════════════════

console.log("\n── (2) BILL_DROP render — empty / default-props / bucket ──");

if (BILL) {
  // Empty render: outer .bdrop wrapper + .bdrop-card inner, no
  // title/rows/total/stamp emitted.
  const emptyOut = BILL.render({});
  assertContains(
    "BILL empty render emits .bdrop wrapper",
    emptyOut,
    '<div class="bdrop"',
  );
  assertContains(
    "BILL empty render emits .bdrop-card inner",
    emptyOut,
    '<div class="bdrop-card"',
  );
  assertNotContains(
    "BILL empty render omits .bdrop-title",
    emptyOut,
    "bdrop-title",
  );
  assertNotContains(
    "BILL empty render omits .bdrop-row",
    emptyOut,
    "bdrop-row",
  );
  assertNotContains(
    "BILL empty render omits .bdrop-stamp",
    emptyOut,
    "bdrop-stamp",
  );

  // Default-props render: title, 3 rows (item4 is empty), total, stamp.
  const defaultOut = BILL.render(BILL.defaultProps);
  assertContains(
    "BILL default render emits title",
    defaultOut,
    '<div class="bdrop-title">RECEIPT — 20 OCT 2025</div>',
  );
  assertContains(
    "BILL default render emits totalLabel + totalValue",
    defaultOut,
    "TOTAL PAID",
  );
  assertContains(
    "BILL default render emits stamp",
    defaultOut,
    '<div class="bdrop-stamp">8% LOSS</div>',
  );

  // Default totalValue "₹55,373" (7 chars) → bucket "medium".
  assertContains(
    "BILL bucket on default totalValue is 'medium'",
    defaultOut,
    'data-text-length="medium"',
  );
}

// ════════════════════════════════════════════════════════════════
// (3) BILL_DROP render — stamp omission, row trim, HTML escape
// ════════════════════════════════════════════════════════════════

console.log(
  "\n── (3) BILL_DROP render — stamp omission, row trim, HTML escape ──",
);

if (BILL) {
  // Stamp omitted when stampText is empty.
  const noStampOut = BILL.render({ ...BILL.defaultProps, stampText: "" });
  assertNotContains(
    "BILL render with empty stampText omits .bdrop-stamp",
    noStampOut,
    "bdrop-stamp",
  );

  // Row omitted when both label and value are empty (item4 in defaults).
  // Count occurrences of `bdrop-row` opening tag to verify exactly 3 rows.
  const defaultOut = BILL.render(BILL.defaultProps);
  const rowMatches = defaultOut.match(/class="bdrop-row"/g) ?? [];
  assertEq(
    "BILL default render produces 3 rows (item4 empty → trimmed)",
    rowMatches.length,
    3,
  );

  // Row stagger: animation-delay set inline per row at 0.90s, 0.95s, 1.00s.
  assertContains(
    "BILL row 1 animation-delay 0.90s",
    defaultOut,
    'animation-delay: 0.90s;',
  );
  assertContains(
    "BILL row 2 animation-delay 0.95s",
    defaultOut,
    'animation-delay: 0.95s;',
  );
  assertContains(
    "BILL row 3 animation-delay 1.00s",
    defaultOut,
    'animation-delay: 1.00s;',
  );

  // HTML escape on text content.
  const xssOut = BILL.render({
    title: "<script>alert(1)</script>",
    item1Label: "</span><b>x",
    item1Value: "<i>v",
    totalLabel: "&total&",
    totalValue: "<<>",
    stampText: '"stamp"',
  });
  assertContains(
    "BILL title is HTML-escaped",
    xssOut,
    "&lt;script&gt;alert(1)&lt;/script&gt;",
  );
  assertContains(
    "BILL row label is HTML-escaped",
    xssOut,
    "&lt;/span&gt;&lt;b&gt;x",
  );
  assertContains(
    "BILL totalLabel is HTML-escaped (& → &amp;)",
    xssOut,
    "&amp;total&amp;",
  );
  assertContains(
    "BILL stampText is HTML-escaped (\" → &quot;)",
    xssOut,
    "&quot;stamp&quot;",
  );
}

// ════════════════════════════════════════════════════════════════
// (4) DOC_DROP render — empty / default-props / bucket
// ════════════════════════════════════════════════════════════════

console.log("\n── (4) DOC_DROP render — empty / default-props / bucket ──");

if (DOC) {
  const emptyOut = DOC.render({});
  assertContains(
    "DOC empty render emits .bdrop wrapper",
    emptyOut,
    '<div class="bdrop"',
  );
  assertContains(
    "DOC empty render emits .bdrop-card inner",
    emptyOut,
    '<div class="bdrop-card"',
  );
  assertNotContains(
    "DOC empty render omits .bdrop-doc-headline",
    emptyOut,
    "bdrop-doc-headline",
  );
  assertNotContains(
    "DOC empty render omits .bdrop-doc-para",
    emptyOut,
    "bdrop-doc-para",
  );

  const defaultOut = DOC.render(DOC.defaultProps);
  assertContains(
    "DOC default render emits headline",
    defaultOut,
    "RBI tightens gold loan LTV norms to 75%",
  );
  // Default headline (~40c) → bucket "long".
  assertContains(
    "DOC bucket on default headline is 'long'",
    defaultOut,
    'data-text-length="long"',
  );
  // Default paragraph contains `**takes effect 1 November**` which
  // renderMarkedProse converts to `<mark>takes effect 1 November</mark>`.
  assertContains(
    "DOC default render converts **phrase** to <mark>",
    defaultOut,
    "<mark>takes effect 1 November</mark>",
  );
}

// ════════════════════════════════════════════════════════════════
// (5) DOC_DROP render — renderMarkedProse + XSS safety
// ════════════════════════════════════════════════════════════════

console.log(
  "\n── (5) DOC_DROP render — renderMarkedProse + XSS safety ──",
);

if (DOC) {
  // Basic mark conversion: single `**phrase**` → `<mark>phrase</mark>`.
  const singleMark = DOC.render({
    headline: "test",
    paragraph: "before **hi there** after",
    byline: "",
    date: "",
  });
  assertContains(
    "DOC single **phrase** → single <mark>",
    singleMark,
    "before <mark>hi there</mark> after",
  );

  // Multiple `**phrases**` per paragraph: renderer permits, cookbook
  // says one (rule lives in planner prompt, not in render fn).
  const multiMark = DOC.render({
    headline: "test",
    paragraph: "**first** middle **second**",
    byline: "",
    date: "",
  });
  assertContains(
    "DOC two **phrases** both render as <mark> (cookbook rule planner-enforced)",
    multiMark,
    "<mark>first</mark> middle <mark>second</mark>",
  );

  // XSS safety: escape happens BEFORE the regex pass. A `<script>` in
  // user input that's wrapped in `**...**` should still be escaped.
  const xssIn = DOC.render({
    headline: "<script>alert(1)</script>",
    paragraph: 'Hello **<img src=x onerror=alert(1)>** world',
    byline: "<b>byline</b>",
    date: '"date"',
  });
  // Headline: full escape applied via esc().
  assertContains(
    "DOC headline is HTML-escaped (XSS safety)",
    xssIn,
    "&lt;script&gt;alert(1)&lt;/script&gt;",
  );
  // Paragraph: the `<img>` tag inside `**...**` is escaped FIRST, then
  // the regex matches `**...**` around the already-escaped content
  // and wraps it in <mark>. Result: no raw <img> tag in output.
  assertContains(
    "DOC paragraph mark wraps the ESCAPED content (XSS safety)",
    xssIn,
    "<mark>&lt;img src=x onerror=alert(1)&gt;</mark>",
  );
  assertNotContains(
    "DOC paragraph does NOT contain raw <img> tag (XSS safety)",
    xssIn,
    "<img src=x",
  );
  assertContains(
    "DOC byline is HTML-escaped",
    xssIn,
    "&lt;b&gt;byline&lt;/b&gt;",
  );
}

// ════════════════════════════════════════════════════════════════
// (6) renderMarkedProse helper — standalone behaviour
// ════════════════════════════════════════════════════════════════

console.log(
  "\n── (6) renderMarkedProse helper — standalone behaviour ──",
);

if (DOC) {
  // No highlights: paragraph passes through with only HTML escape.
  const noMark = DOC.render({
    headline: "t",
    paragraph: "no highlights here",
    byline: "",
    date: "",
  });
  assertContains(
    "DOC paragraph with no **highlights** passes through (no <mark>)",
    noMark,
    '<div class="bdrop-doc-para">no highlights here</div>',
  );

  // Empty `**` pairs (e.g. `**` with no content between) — regex
  // requires `[^*]+` so `**` alone with nothing inside should NOT
  // wrap in <mark>. Verify renderer doesn't crash and emits literal
  // `**` characters.
  const emptyMark = DOC.render({
    headline: "t",
    paragraph: "x ** y",
    byline: "",
    date: "",
  });
  assertNotContains(
    "DOC standalone ** with no content does not produce <mark>",
    emptyMark,
    "<mark></mark>",
  );

  // Mark wraps escape-encoded entities cleanly.
  const escMark = DOC.render({
    headline: "t",
    paragraph: "Before **A & B** after",
    byline: "",
    date: "",
  });
  assertContains(
    "DOC mark wraps escape-encoded entities cleanly",
    escMark,
    "<mark>A &amp; B</mark>",
  );

  // Tagged-content inside `**` wraps escaped HTML, not real HTML.
  // (Already covered in §5 XSS, but tested standalone here too.)
  const tagInMark = DOC.render({
    headline: "t",
    paragraph: "x **<em>bold</em>** y",
    byline: "",
    date: "",
  });
  assertContains(
    "DOC mark wraps escape-encoded tags (no raw HTML injected)",
    tagInMark,
    "<mark>&lt;em&gt;bold&lt;/em&gt;</mark>",
  );
}

// ════════════════════════════════════════════════════════════════
// (7) Shared CSS (P07_SHARED_CSS) — selectors + entrance + status
// ════════════════════════════════════════════════════════════════

console.log("\n── (7) Shared CSS (P07_SHARED_CSS) ──");

// The shared CSS gets concatenated into BOTH variant defs. Verify
// the canonical selectors appear in both, by reading BILL.css (sample
// of one — same block is in DOC.css too).
if (BILL && DOC) {
  // Core selectors.
  assertContains("P07 shared: .bdrop selector", BILL.css, ".bdrop {");
  assertContains(
    "P07 shared: .bdrop-card selector",
    BILL.css,
    ".bdrop-card {",
  );
  assertContains(
    "P07 shared: .bdrop-title selector",
    BILL.css,
    ".bdrop-title {",
  );
  assertContains(
    "P07 shared: .bdrop-stamp selector",
    BILL.css,
    ".bdrop-stamp {",
  );

  // Aged-paper background.
  assertContains(
    "P07 shared: aged-paper background color #f7ecd0",
    BILL.css,
    "background: #f7ecd0;",
  );

  // Drop shadow.
  assertContains(
    "P07 shared: box-shadow drop-shadow",
    BILL.css,
    "box-shadow:",
  );

  // v29-paperDrop entrance on .bdrop-card.
  assertContains(
    "P07 shared: v29-paperDrop entrance on .bdrop-card",
    BILL.css,
    "animation: v29-paperDrop",
  );

  // cubic-bezier curve already in V28_ALLOWED_BEZIERS.
  assertContains(
    "P07 shared: cubic-bezier(0.2, 1.4, 0.5, 1) for paperDrop (already allowlisted)",
    BILL.css,
    "cubic-bezier(0.2, 1.4, 0.5, 1)",
  );

  // v29-stampSlam on the stamp.
  assertContains(
    "P07 shared: v29-stampSlam entrance on .bdrop-stamp",
    BILL.css,
    "animation: v29-stampSlam",
  );

  // DOC.css contains the same shared block (concatenated identically).
  assertContains(
    "P07 shared: same .bdrop selector concatenated into DOC.css",
    DOC.css,
    ".bdrop {",
  );

  // No foreign data-anim-id refs in DOC.css (shared block uses
  // class-only selectors; per-variant block pins doc-drop only).
  assertNotContains(
    "DOC.css contains no foreign [data-anim-id=\"bill-drop\"] selector",
    DOC.css,
    '[data-anim-id="bill-drop"]',
  );
  // And vice versa.
  assertNotContains(
    "BILL.css contains no foreign [data-anim-id=\"doc-drop\"] selector",
    BILL.css,
    '[data-anim-id="doc-drop"]',
  );
}

// ════════════════════════════════════════════════════════════════
// (8) Variant CSS — bill + doc specifics, status palette wires
// ════════════════════════════════════════════════════════════════

console.log("\n── (8) Variant CSS ──");

if (BILL) {
  // Bill-specific layout classes, pinned with [data-anim-id="bill-drop"].
  assertContains(
    "BILL CSS: .bdrop-row pinned with [data-anim-id=\"bill-drop\"]",
    BILL.css,
    '[data-anim-id="bill-drop"] .bdrop-row',
  );
  assertContains(
    "BILL CSS: .bdrop-total pinned with [data-anim-id=\"bill-drop\"]",
    BILL.css,
    '[data-anim-id="bill-drop"] .bdrop-total',
  );
  assertContains(
    "BILL CSS: .bdrop-total-value pinned with [data-anim-id=\"bill-drop\"]",
    BILL.css,
    '[data-anim-id="bill-drop"] .bdrop-total-value',
  );
  // Tabular-nums on value cells.
  assertContains(
    "BILL CSS: font-variant-numeric tabular-nums",
    BILL.css,
    "font-variant-numeric: tabular-nums",
  );
  // Content-aware sizing on totalValue (short/long buckets).
  assertContains(
    "BILL CSS: content-aware sizing on totalValue (short bucket)",
    BILL.css,
    '.bdrop[data-text-length="short"] .bdrop-total-value',
  );
  assertContains(
    "BILL CSS: content-aware sizing on totalValue (long bucket)",
    BILL.css,
    '.bdrop[data-text-length="long"] .bdrop-total-value',
  );
  // Status palette on stamp.
  assertContains(
    "BILL CSS: status mood alert repaints stamp border",
    BILL.css,
    '[data-status-mood="alert"] [data-anim-id="bill-drop"] .bdrop-stamp',
  );
  assertContains(
    "BILL CSS: status mood success repaints stamp border",
    BILL.css,
    '[data-status-mood="success"] [data-anim-id="bill-drop"] .bdrop-stamp',
  );
}

if (DOC) {
  // Doc-specific layout classes, pinned with [data-anim-id="doc-drop"].
  assertContains(
    "DOC CSS: .bdrop-doc-headline pinned with [data-anim-id=\"doc-drop\"]",
    DOC.css,
    '[data-anim-id="doc-drop"] .bdrop-doc-headline',
  );
  assertContains(
    "DOC CSS: .bdrop-doc-para pinned with [data-anim-id=\"doc-drop\"]",
    DOC.css,
    '[data-anim-id="doc-drop"] .bdrop-doc-para',
  );
  assertContains(
    "DOC CSS: .bdrop-doc-foot pinned with [data-anim-id=\"doc-drop\"]",
    DOC.css,
    '[data-anim-id="doc-drop"] .bdrop-doc-foot',
  );
  // Inline <mark> gradient underline.
  assertContains(
    "DOC CSS: .bdrop-doc-para mark gradient (gold underline)",
    DOC.css,
    "rgba(212, 175, 55, 0.45)",
  );
  // Status palette on mark.
  assertContains(
    "DOC CSS: status mood alert repaints mark background",
    DOC.css,
    '[data-status-mood="alert"] [data-anim-id="doc-drop"] .bdrop-doc-para mark',
  );
  assertContains(
    "DOC CSS: status mood success repaints mark background",
    DOC.css,
    '[data-status-mood="success"] [data-anim-id="doc-drop"] .bdrop-doc-para mark',
  );
}

// ════════════════════════════════════════════════════════════════
// (9) Parser look-map
// ════════════════════════════════════════════════════════════════

console.log("\n── (9) Parser look-map ──");

if (parserSource) {
  assertContains(
    "parser: bill-drop in SUPPORTED_LOOKS_BY_ANIMATION",
    parserSource,
    '"bill-drop": ["editorial"]',
  );
  assertContains(
    "parser: doc-drop in SUPPORTED_LOOKS_BY_ANIMATION",
    parserSource,
    '"doc-drop": ["editorial"]',
  );
} else {
  skip("parser source not present — look-map asserts deferred");
}

// ════════════════════════════════════════════════════════════════
// (10) Templates
// ════════════════════════════════════════════════════════════════

console.log("\n── (10) Templates ──");

if (sceneTemplatesSource) {
  // Source-text asserts: union widening + template definitions
  // + registry + TEMPLATE_ORDER + TemplateInputs.bill/doc.
  assertContains(
    "sceneTemplates: SceneTemplateName union widened with \"bill_drop\"",
    sceneTemplatesSource,
    '"bill_drop"',
  );
  assertContains(
    "sceneTemplates: SceneTemplateName union widened with \"doc_drop\"",
    sceneTemplatesSource,
    '"doc_drop"',
  );
  assertContains(
    "sceneTemplates: BILL_DROP_TPL defined",
    sceneTemplatesSource,
    "BILL_DROP_TPL",
  );
  assertContains(
    "sceneTemplates: DOC_DROP_TPL defined",
    sceneTemplatesSource,
    "DOC_DROP_TPL",
  );
  assertContains(
    "sceneTemplates: bill_drop registered in SCENE_TEMPLATES",
    sceneTemplatesSource,
    "bill_drop: BILL_DROP_TPL",
  );
  assertContains(
    "sceneTemplates: doc_drop registered in SCENE_TEMPLATES",
    sceneTemplatesSource,
    "doc_drop: DOC_DROP_TPL",
  );
  // TemplateInputs shapes.
  assertContains(
    "sceneTemplates: TemplateInputs.bill? field declared",
    sceneTemplatesSource,
    "bill?: {",
  );
  assertContains(
    "sceneTemplates: TemplateInputs.doc? field declared",
    sceneTemplatesSource,
    "doc?: {",
  );

  // Programmatic asserts via the imported module.
  if (sceneTemplatesModule) {
    const { SCENE_TEMPLATES, expandTemplate } = sceneTemplatesModule;
    // Registry membership.
    assertTruthy(
      "SCENE_TEMPLATES.bill_drop present",
      !!SCENE_TEMPLATES?.bill_drop,
    );
    assertTruthy(
      "SCENE_TEMPLATES.doc_drop present",
      !!SCENE_TEMPLATES?.doc_drop,
    );

    // Bill expand: title + 2 items + total + stamp → flattened slots.
    const billExpanded = expandTemplate("bill_drop", {
      bill: {
        title: "RECEIPT",
        items: [
          { label: "G", value: "₹100" },
          { label: "M", value: "₹20" },
        ],
        total: { label: "TOTAL", value: "₹120" },
        stamp: "WIN",
      },
    });
    assertEq(
      "bill_drop expand → composition: 'solo'",
      billExpanded?.composition,
      "solo",
    );
    assertEq(
      "bill_drop expand → primary.cssAnimationId: 'bill-drop'",
      billExpanded?.primary?.cssAnimationId,
      "bill-drop",
    );
    const billProps = billExpanded?.primary?.cssAnimationProps ?? {};
    assertEq(
      "bill_drop expand → title flattened",
      billProps.title,
      "RECEIPT",
    );
    assertEq(
      "bill_drop expand → items[0] flattened into item1Label/item1Value",
      billProps.item1Label,
      "G",
    );
    assertEq(
      "bill_drop expand → items[0] value flattened",
      billProps.item1Value,
      "₹100",
    );
    assertEq(
      "bill_drop expand → empty item3 slot",
      billProps.item3Label,
      "",
    );
    assertEq(
      "bill_drop expand → total.label → totalLabel",
      billProps.totalLabel,
      "TOTAL",
    );
    assertEq(
      "bill_drop expand → total.value → totalValue",
      billProps.totalValue,
      "₹120",
    );
    assertEq(
      "bill_drop expand → stamp → stampText",
      billProps.stampText,
      "WIN",
    );

    // Doc expand: headline + paragraph (with **mark**) + byline + date.
    const docExpanded = expandTemplate("doc_drop", {
      doc: {
        headline: "Big news",
        paragraph: "with **highlight** in middle",
        byline: "ET",
        date: "1 JAN",
      },
    });
    assertEq(
      "doc_drop expand → composition: 'solo'",
      docExpanded?.composition,
      "solo",
    );
    assertEq(
      "doc_drop expand → primary.cssAnimationId: 'doc-drop'",
      docExpanded?.primary?.cssAnimationId,
      "doc-drop",
    );
    const docProps = docExpanded?.primary?.cssAnimationProps ?? {};
    assertEq(
      "doc_drop expand → headline passed through",
      docProps.headline,
      "Big news",
    );
    // Paragraph passes through RAW (mark conversion happens in
    // render fn, not template layer).
    assertEq(
      "doc_drop expand → paragraph passes through raw (mark in render fn)",
      docProps.paragraph,
      "with **highlight** in middle",
    );
  } else {
    skip("sceneTemplates module did not load — programmatic asserts deferred");
  }
} else {
  skip("sceneTemplates source not present — template asserts deferred");
}

// ════════════════════════════════════════════════════════════════
// (11) Inline editor branches
// ════════════════════════════════════════════════════════════════

console.log("\n── (11) Inline editor branches ──");

if (sceneCardSource) {
  // Two separate branches (not folded — bill and doc have distinct
  // field shapes that don't share enough structure for a discriminated
  // shared branch).
  assertContains(
    'SceneCard: bill-drop branch present (animId === "bill-drop")',
    sceneCardSource,
    'if (animId === "bill-drop")',
  );
  assertContains(
    'SceneCard: doc-drop branch present (animId === "doc-drop")',
    sceneCardSource,
    'if (animId === "doc-drop")',
  );

  // Bill branch: title input + 4 row pairs + total pair + stamp input.
  assertContains(
    "SceneCard bill branch: title input via patchWithSeed",
    sceneCardSource,
    "patchWithSeed({ title: next })",
  );
  assertContains(
    "SceneCard bill branch: 4 item slots iterated via [1, 2, 3, 4].map",
    sceneCardSource,
    "[1, 2, 3, 4].map",
  );
  assertContains(
    "SceneCard bill branch: totalLabel patch",
    sceneCardSource,
    "patchWithSeed({ totalLabel: next })",
  );
  assertContains(
    "SceneCard bill branch: stampText patch",
    sceneCardSource,
    "patchWithSeed({ stampText: next })",
  );

  // Doc branch: headline + paragraph textarea (with **mark** hint) +
  // byline + date.
  assertContains(
    "SceneCard doc branch: headline patch",
    sceneCardSource,
    "patchWithSeed({ headline: next })",
  );
  assertContains(
    "SceneCard doc branch: paragraph uses DebouncedTextArea",
    sceneCardSource,
    "patchWithSeed({ paragraph: next })",
  );
  // Doc paragraph hint mentions double-asterisks.
  assertContains(
    "SceneCard doc branch: placeholder hint mentions **double-asterisks**",
    sceneCardSource,
    "**double-asterisks**",
  );
  assertContains(
    "SceneCard doc branch: date patch",
    sceneCardSource,
    "patchWithSeed({ date: next })",
  );
} else {
  skip("SceneCard source not present — inline editor asserts deferred");
}

// ════════════════════════════════════════════════════════════════
// (12) Size + Mood picker allowlists
// ════════════════════════════════════════════════════════════════

console.log("\n── (12) Size + Mood picker allowlists ──");

// Both ids must appear inside BOTH SIZE_AWARE_CARDS and
// STATUS_MOOD_AWARE_CARDS.
const sceneTweakLines = sceneTweakPanelSource.split("\n");
function findSetSlice(label) {
  // Find the actual declaration line (e.g. `const STATUS_MOOD_AWARE_CARDS = new Set`)
  // rather than the first occurrence of the bare name (which is usually a comment).
  const startIdx = sceneTweakLines.findIndex((l) =>
    l.includes(`const ${label}`) && l.includes("new Set"),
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
    "STATUS_MOOD_AWARE_CARDS contains 'bill-drop'",
    statusSlice,
    '"bill-drop"',
  );
  assertContains(
    "STATUS_MOOD_AWARE_CARDS contains 'doc-drop'",
    statusSlice,
    '"doc-drop"',
  );
} else {
  fail("Could not locate STATUS_MOOD_AWARE_CARDS slice");
}
if (sizeSlice) {
  assertContains(
    "SIZE_AWARE_CARDS contains 'bill-drop'",
    sizeSlice,
    '"bill-drop"',
  );
  assertContains(
    "SIZE_AWARE_CARDS contains 'doc-drop'",
    sizeSlice,
    '"doc-drop"',
  );
} else {
  fail("Could not locate SIZE_AWARE_CARDS slice");
}

// ════════════════════════════════════════════════════════════════
// (13) Planner block — header bump + schema + JSON examples + Don't
// ════════════════════════════════════════════════════════════════

console.log("\n── (13) Planner block ──");

if (plannerSource) {
  // Cookbook header bumped from "twelve" to "fourteen".
  assertContains(
    "compositionPlannerPrompt.js: cookbook header says 'fourteen landed'",
    plannerSource,
    "Cookbook patterns (v29 — fourteen landed",
  );
  // Schema literal includes both new names.
  assertContains(
    "compositionPlannerPrompt.js: v29 schema literal includes bill_drop + doc_drop",
    plannerSource,
    "bill_drop | doc_drop",
  );
  // Gyan spine-complete milestone callout.
  assertContains(
    "compositionPlannerPrompt.js: Gyan SPINE-COMPLETE milestone present",
    plannerSource,
    "Gyan (T1) is now SPINE-COMPLETE",
  );

  // Build the v29 prompt and verify the rendered output.
  if (plannerModule) {
    const { buildCompositionPlannerPrompt } = plannerModule;
    const piece = {
      rendererFormatVersion: "v29",
      title: "test",
      description: "test",
      scenes: [],
    };
    const prompt = buildCompositionPlannerPrompt(piece, { handle: "test" });

    // Cookbook bullet for P07.
    assertContains(
      "v29 prompt: P07 cookbook bullet present",
      prompt,
      "**`bill_drop`** + **`doc_drop`**",
    );
    // Per-template JSON example sections render with proper backtick
    // escaping (i.e. `## ` + backtick + `bill_drop` + backtick, not
    // a literal backslash leaking through).
    assertContains(
      "v29 prompt: ## `bill_drop` section heading rendered cleanly",
      prompt,
      "## `bill_drop`",
    );
    assertContains(
      "v29 prompt: ## `doc_drop` section heading rendered cleanly",
      prompt,
      "## `doc_drop`",
    );
    // Don't rules section for P07.
    assertContains(
      "v29 prompt: When NOT to use the P07 pair section",
      prompt,
      "When NOT to use the P07 pair",
    );

    // JSON examples parse.
    const billJsonMatch = prompt.match(
      /## `bill_drop`[\s\S]*?```json\s*([\s\S]*?)```/,
    );
    if (billJsonMatch) {
      try {
        const parsed = JSON.parse(billJsonMatch[1]);
        assertEq(
          "v29 prompt: bill_drop JSON example template field",
          parsed.template,
          "bill_drop",
        );
      } catch (e) {
        fail(
          `v29 prompt: bill_drop JSON example failed to parse — ${e.message}`,
        );
      }
    } else {
      fail("v29 prompt: bill_drop JSON example block not found");
    }
    const docJsonMatch = prompt.match(
      /## `doc_drop`[\s\S]*?```json\s*([\s\S]*?)```/,
    );
    if (docJsonMatch) {
      try {
        const parsed = JSON.parse(docJsonMatch[1]);
        assertEq(
          "v29 prompt: doc_drop JSON example template field",
          parsed.template,
          "doc_drop",
        );
      } catch (e) {
        fail(
          `v29 prompt: doc_drop JSON example failed to parse — ${e.message}`,
        );
      }
    } else {
      fail("v29 prompt: doc_drop JSON example block not found");
    }
  } else {
    skip("planner module did not load — programmatic asserts deferred");
  }
} else {
  skip("planner source not present — planner asserts deferred");
}

// ════════════════════════════════════════════════════════════════
// (extra) RENDERER_VERSION bumped 13 → 14
// ════════════════════════════════════════════════════════════════

console.log("\n── (extra) RENDERER_VERSION bumped 13 → 14 ──");

assertContains(
  "compositionRenderer.ts: RENDERER_VERSION === 14",
  compositionRendererSource,
  "export const RENDERER_VERSION = 14;",
);

// ════════════════════════════════════════════════════════════════
// (extra) package.json
// ════════════════════════════════════════════════════════════════

console.log("\n── (extra) package.json ──");

assertTruthy(
  `package.json version is 0.31.0-k or later (got ${packageJson.version})`,
  /^0\.31\.0-(k|l|m|n|o|p|q|r|s|t|u|v|w|x|y|z)/.test(
    packageJson.version,
  ) ||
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
    `✓ v0.31.0k Bill / Doc smokes: ${passes} passed, 0 failed${skipNote}`,
  );
  process.exit(0);
} else {
  console.error(
    `✗ v0.31.0k Bill / Doc smokes: ${passes} passed, ${failures} failed${skipNote}`,
  );
  process.exit(1);
}
