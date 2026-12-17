// tests/v27_6cPlannerAndCaption.smoke.mjs
//
// v0.27.6c — guards the classifier tuning (extractDataRows now
// requires an explicit list connective; extractPair handles 1-3
// word noun phrases on each side; hero-number voice-length cap
// raised 60→70) AND the caption pane resolver extracted from
// CaptionOverlay so the lower_third / pip_badge / card-id
// resolution contract is locked against jsdom DOMs.
//
// What v0.27.6c ships:
//
//   1. packages/shared/src/data/templateClassifier.ts —
//      extractDataRows now requires `aur|and|plus|+|,` immediately
//      before a number to count as a list. Prose with multiple
//      numbers (no list connective) falls through to lower_third.
//      extractPair switched to 1-3 word NP pattern; the hero-number
//      voice-length cap raised from < 60 to ≤ 70 chars.
//
//   2. apps/web/src/components/ui/captionPaneResolver.ts (NEW) —
//      pure function `resolveCaptionPane(doc, sceneIndex)` that
//      returns the caption-anchored pane (card-id, then
//      lower_third secondary, else null).
//
//   3. apps/web/src/components/ui/CaptionOverlay.tsx —
//      pane-resolution call replaced with `resolveCaptionPane`.
//      Behavior identical; resolver is now testable in isolation.
//
// The SGB distribution under v0.27.6c is the spec target:
//   - hero_statement: 10
//   - lower_third_caption: 13
//   - data_reveal: 1
//   - comparison: 1
//   - cinematic_quote: 1
//
// Run with: tsx tests/v27_6cPlannerAndCaption.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { JSDOM } from "jsdom";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) { passes += 1; console.log(`PASS: ${msg}`); }
function fail(msg) { failures += 1; console.error(`FAIL: ${msg}`); }
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else fail(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function assertTruthy(name, actual) {
  if (actual) pass(name);
  else fail(`${name}: expected truthy, got ${JSON.stringify(actual)}`);
}

const {
  classifyTemplate,
  extractPair,
  extractDataRows,
} = await import("../packages/shared/src/data/templateClassifier.ts");

const { resolveCaptionPane } = await import(
  "../apps/web/src/components/ui/captionPaneResolver.ts"
);

// ════════════════════════════════════════════════════════════════
// 1. Tuned classifier — extractDataRows requires list connective
// ════════════════════════════════════════════════════════════════

console.log("\n── extractDataRows requires list connective ────────────────");

// The cases that should still classify as data_reveal — explicit
// "aur" / "and" / "plus" / "+" / comma between rows.
{
  const rows = extractDataRows("3% GST aur 5% spread aur 18% premium.");
  assertTruthy("'X aur Y aur Z' → 3+ rows", rows && rows.length >= 2);
}
{
  const rows = extractDataRows("₹500 making and 18% GST and ₹200 wastage.");
  assertTruthy("'X and Y and Z' (English) → rows", rows && rows.length >= 2);
}
{
  const rows = extractDataRows("3% GST plus 5% spread.");
  assertTruthy("'X plus Y' → rows", rows && rows.length >= 2);
}
{
  const rows = extractDataRows("Cost: 3% GST, 5% spread, 18% premium.");
  assertTruthy("comma-separated list → rows", rows && rows.length >= 2);
}

// The cases that v0.27.6c demotes — prose with multiple numbers
// but no list connective.
{
  const rows = extractDataRows(
    "Mahine ka 500 daal do to saal mein 6000 ka gold accumulate hota hai.",
  );
  assertEq(
    "narrative '500 ... 6000' (no connective) → null (was data_reveal in v0.27.6a)",
    rows,
    null,
  );
}
{
  const rows = extractDataRows(
    "Physical gold mein 3 saal baad LTCG indexation milta hai 20% rate pe.",
  );
  assertEq(
    "narrative '3 saal ... 20%' (no connective) → null",
    rows,
    null,
  );
}
{
  const rows = extractDataRows("Gold ka allocation 10% se 15% rakhna ideal hai.");
  assertEq(
    "range '10% se 15%' (no connective) → null",
    rows,
    null,
  );
}
{
  const rows = extractDataRows(
    "Digital gold mein 3 saal ke baad LTCG 20% with indexation lagta hai.",
  );
  assertEq(
    "narrative '3 ... 20%' with 'with' (no list connective) → null",
    rows,
    null,
  );
}

// Single value — still null (was already null pre-v0.27.6c).
{
  const rows = extractDataRows("Aaj ka rate 18% upar gaya hai.");
  assertEq("single number → null (unchanged)", rows, null);
}

// ════════════════════════════════════════════════════════════════
// 2. Tuned extractPair — 1-3 word NP on each side
// ════════════════════════════════════════════════════════════════

console.log("\n── extractPair tuned to 1-3 word noun phrases ──────────────");

// The case that now passes (was failing in v0.27.6a/b).
{
  const p = extractPair(
    "Toh choice aapki — SGB versus physical gold ka comparison samajhna zaroori hai.",
  );
  assertTruthy(
    "'SGB versus physical gold ka ...' → pair (was null in v0.27.6a)",
    p && p.length === 2,
  );
  if (p) {
    assertEq("left side tightened to 'SGB'", p[0], "SGB");
    assertEq("right side tightened to 'PHYSICAL GOLD'", p[1], "PHYSICAL GOLD");
  }
}

// Existing cases still pass.
{
  const p = extractPair("SGB versus physical gold.");
  assertTruthy("'X versus Y.' → pair (regression check)", p && p.length === 2);
}
{
  const p = extractPair("Old method vs new method works better.");
  assertTruthy("'X vs Y' → pair", p && p.length === 2);
}

// Negative — narrative without comparison framing still returns null.
{
  const p = extractPair("Aaj hum baat karenge gold investment ke baare mein.");
  assertEq("no vs/versus → null", p, null);
}

// ════════════════════════════════════════════════════════════════
// 3. Hero-number cap raised 60 → 70
// ════════════════════════════════════════════════════════════════

console.log("\n── hero-number voice-length cap (60 → 70) ──────────────────");

// Lines that were previously falling through to lower_third
// because they exceeded 60 chars but DO carry exactly one hero
// number — these now hero-stamp.
{
  // 66 chars — was lower_third in v0.27.6a, hero in v0.27.6c.
  const r = classifyTemplate(
    "Aur agar aap aaj kharidte ho to entry price 14500 ke aas paas hai.",
    "middle",
  );
  assertEq("66-char single-number line → hero_statement", r.template, "hero_statement");
  assertEq("hero === 14500", r.inputs.hero, "14500");
}
{
  // 64 chars.
  const r = classifyTemplate(
    "Equity ne 14% diya hai isi period mein but volatility zyada thi.",
    "middle",
  );
  assertEq("64-char single-number line → hero_statement", r.template, "hero_statement");
  assertEq("hero === 14%", r.inputs.hero, "14%");
}

// Above the new cap (70 chars) → still falls through.
{
  // 90 chars — too long for a hero stamp; reads as narrative.
  const r = classifyTemplate(
    "Aaj jo SGB chal rahe hain wo secondary market mein 8% premium pe trade ho rahe hain.",
    "middle",
  );
  assertEq(
    "90-char single-number line stays lower_third_caption",
    r.template,
    "lower_third_caption",
  );
}

// Short numeric lines unchanged.
{
  const r = classifyTemplate("Aaj ka rate ₹52,000 hai.", "middle");
  assertEq("short numeric line → hero_statement", r.template, "hero_statement");
}

// ════════════════════════════════════════════════════════════════
// 4. SGB reel — hits the spec's tuned distribution targets
// ════════════════════════════════════════════════════════════════

console.log("\n── SGB tuned distribution ──────────────────────────────────");

const SGB = [
  ["2017 mein SGB ka rate tha 2800.", "first"],
  ["Aur aaj iska rate chal raha hai 13400.", "middle"],
  ["Iska matlab chaar guna zyada.", "middle"],
  ["But yeh scheme abhi band ho chuki hai.", "middle"],
  ["Government ne 2024 mein nayi tranches issue karna stop kar diya.", "middle"],
  ["Aaj jo SGB chal rahe hain wo secondary market mein 8% premium pe trade ho rahe hain.", "middle"],
  ["Aur agar aap aaj kharidte ho to entry price 14500 ke aas paas hai.", "middle"],
  ["Iska matlab 8% loss pehle din se.", "middle"],
  ["Iss situation mein physical gold ya digital gold dono options bachte hain.", "middle"],
  ["Physical mein 3% GST aur 5% spread aur 18% premium bhi lagta hai.", "middle"],
  ["Digital gold mein 3% GST nahi lagta but storage charges aur platform fee bhi hota hai.", "middle"],
  ["Toh choice aapki — SGB versus physical gold ka comparison samajhna zaroori hai.", "middle"],
  ["Aur isme aap 100 rupees se bhi invest kar sakte ho.", "middle"],
  ["Mahine ka 500 daal do to saal mein 6000 ka gold accumulate hota hai.", "middle"],
  ["Long term mein gold ne 12% CAGR diya hai average.", "middle"],
  ["Equity ne 14% diya hai isi period mein but volatility zyada thi.", "middle"],
  ["Ek crore rupees ka portfolio banane ke liye 20 saal lagte hain SGB se.", "middle"],
  ["Tax angle bhi important hai — SGB ka interest taxable hai but maturity tax-free hai.", "middle"],
  ["Physical gold mein 3 saal baad LTCG indexation milta hai 20% rate pe.", "middle"],
  ["Digital gold mein 3 saal ke baad LTCG 20% with indexation lagta hai.", "middle"],
  ["So SGB ka tax structure best tha but scheme band ho gayi.", "middle"],
  ["Mera personal opinion — SIP karte raho monthly digital gold mein.", "middle"],
  ["Diversify karo equity, gold, debt — 60-30-10 ka split rakho portfolio mein.", "middle"],
  ["Gold ka allocation 10% se 15% rakhna ideal hai.", "middle"],
  ["Patience rakho aur compounding ko apna kaam karne do.", "middle"],
  ["Aur aise hi informative videos ke liye mujhe follow kijiye.", "last"],
];

const distribution = {
  hero_statement: 0,
  data_reveal: 0,
  comparison: 0,
  lower_third_caption: 0,
  cinematic_quote: 0,
};
for (const [voice, position] of SGB) {
  const r = classifyTemplate(voice, position);
  distribution[r.template] += 1;
}

console.log("  Distribution:", JSON.stringify(distribution));

// Spec gates from v0.27.6c:
//   data_reveal 1-2
//   comparison 1-2
//   lower_third_caption 12-14
assertTruthy(
  `data_reveal in [1,2] (got ${distribution.data_reveal})`,
  distribution.data_reveal >= 1 && distribution.data_reveal <= 2,
);
assertTruthy(
  `comparison in [1,2] (got ${distribution.comparison})`,
  distribution.comparison >= 1 && distribution.comparison <= 2,
);
assertTruthy(
  `lower_third_caption in [12,14] (got ${distribution.lower_third_caption})`,
  distribution.lower_third_caption >= 12 && distribution.lower_third_caption <= 14,
);
assertEq(
  "last scene is cinematic_quote",
  classifyTemplate(SGB[25][0], SGB[25][1]).template,
  "cinematic_quote",
);

// Specific lines lock the tuning.
{
  const r = classifyTemplate(
    "Toh choice aapki — SGB versus physical gold ka comparison samajhna zaroori hai.",
    "middle",
  );
  assertEq("SGB versus physical gold → comparison (the v0.27.6c fix)", r.template, "comparison");
}
{
  const r = classifyTemplate(
    "Mahine ka 500 daal do to saal mein 6000 ka gold accumulate hota hai.",
    "middle",
  );
  assertEq(
    "narrative '500 ... 6000' → lower_third (was data_reveal in v0.27.6a)",
    r.template,
    "lower_third_caption",
  );
}
{
  const r = classifyTemplate(
    "Physical mein 3% GST aur 5% spread aur 18% premium bhi lagta hai.",
    "middle",
  );
  assertEq(
    "real list '3% aur 5% aur 18%' → data_reveal (preserved)",
    r.template,
    "data_reveal",
  );
}

// ════════════════════════════════════════════════════════════════
// 5. resolveCaptionPane — caption surface resolution
// ════════════════════════════════════════════════════════════════

console.log("\n── resolveCaptionPane ──────────────────────────────────────");

function makeDoc(html) {
  const dom = new JSDOM(`<!DOCTYPE html><html><body>${html}</body></html>`);
  return dom.window.document;
}

// 5.1 — lower_third with empty pane-secondary (canonical
//        lower_third_caption template output) → returns the pane.
{
  const doc = makeDoc(`
    <section class="scene scene-1" data-comp="lower_third">
      <div class="pane pane-primary"></div>
      <div class="pane pane-secondary pane-empty"></div>
    </section>
  `);
  const pane = resolveCaptionPane(doc, 1);
  assertTruthy("lower_third + empty secondary → pane resolved", pane !== null);
  if (pane) {
    assertTruthy(
      "resolved pane has pane-secondary class",
      pane.classList.contains("pane-secondary"),
    );
  }
}

// 5.2 — lower_third with populated secondary → still returns it.
{
  const doc = makeDoc(`
    <section class="scene scene-2" data-comp="lower_third">
      <div class="pane pane-primary"></div>
      <div class="pane pane-secondary">
        <div data-anim-id="stamp-reveal"></div>
      </div>
    </section>
  `);
  const pane = resolveCaptionPane(doc, 2);
  assertTruthy("lower_third + populated secondary → pane resolved", pane !== null);
}

// 5.3 — pip_badge_top_right has its own pane-secondary (the badge)
//        but we MUST NOT relocate the caption to it. Resolver
//        returns null; caption falls back to template default.
{
  const doc = makeDoc(`
    <section class="scene scene-3" data-comp="pip_badge_top_right">
      <div class="pane pane-primary"></div>
      <div class="pane pane-secondary">
        <div data-anim-id="stamp-reveal"></div>
      </div>
    </section>
  `);
  const pane = resolveCaptionPane(doc, 3);
  assertEq("pip_badge_top_right → null (caption stays default)", pane, null);
}
// All four pip_badge_* corners.
for (const corner of [
  "pip_badge_top_left",
  "pip_badge_top_right",
  "pip_badge_bottom_left",
  "pip_badge_bottom_right",
]) {
  const doc = makeDoc(`
    <section class="scene scene-1" data-comp="${corner}">
      <div class="pane pane-primary"></div>
      <div class="pane pane-secondary"></div>
    </section>
  `);
  assertEq(`${corner} → null`, resolveCaptionPane(doc, 1), null);
}

// 5.4 — pip_top_right (the v0.15-era full-size PIP, not the
//        v0.27.1 badge variant) — also returns null.
{
  const doc = makeDoc(`
    <section class="scene scene-1" data-comp="pip_top_right">
      <div class="pane pane-primary"></div>
      <div class="pane pane-secondary"></div>
    </section>
  `);
  assertEq("pip_top_right → null", resolveCaptionPane(doc, 1), null);
}

// 5.5 — solo with caption-card-bg pane → returns the card pane.
{
  const doc = makeDoc(`
    <section class="scene scene-1" data-comp="solo">
      <div class="pane pane-primary" data-anim-id="caption-card-bg"></div>
    </section>
  `);
  const pane = resolveCaptionPane(doc, 1);
  assertTruthy("solo + caption-card-bg → resolves to card pane", pane !== null);
  if (pane) {
    assertEq(
      "resolved pane has data-anim-id=caption-card-bg",
      pane.getAttribute("data-anim-id"),
      "caption-card-bg",
    );
  }
}

// 5.6 — solo with letterbox-text-bg → returns the card pane.
{
  const doc = makeDoc(`
    <section class="scene scene-1" data-comp="solo">
      <div class="pane pane-primary" data-anim-id="letterbox-text-bg"></div>
    </section>
  `);
  const pane = resolveCaptionPane(doc, 1);
  assertTruthy("solo + letterbox-text-bg → resolves to card pane", pane !== null);
}

// 5.7 — Card-id wins over lower_third secondary (priority order).
//        Constructed scene that has both — the card pane should
//        be returned, not the lower_third strip.
{
  const doc = makeDoc(`
    <section class="scene scene-1" data-comp="lower_third">
      <div class="pane pane-primary" data-anim-id="caption-card-bg"></div>
      <div class="pane pane-secondary"></div>
    </section>
  `);
  const pane = resolveCaptionPane(doc, 1);
  assertEq(
    "card-id pane wins over lower_third strip (priority order)",
    pane?.getAttribute("data-anim-id") ?? null,
    "caption-card-bg",
  );
}

// 5.8 — Multiple lower_third scenes; sceneIndex selects the right
//        one (not the first in document order).
{
  const doc = makeDoc(`
    <section class="scene scene-1" data-comp="lower_third">
      <div class="pane pane-primary"></div>
      <div class="pane pane-secondary" data-marker="strip-1"></div>
    </section>
    <section class="scene scene-2" data-comp="lower_third">
      <div class="pane pane-primary"></div>
      <div class="pane pane-secondary" data-marker="strip-2"></div>
    </section>
    <section class="scene scene-3" data-comp="lower_third">
      <div class="pane pane-primary"></div>
      <div class="pane pane-secondary" data-marker="strip-3"></div>
    </section>
  `);
  const pane2 = resolveCaptionPane(doc, 2);
  assertEq(
    "sceneIndex=2 picks scene-2 strip (not scene-1)",
    pane2?.getAttribute("data-marker") ?? null,
    "strip-2",
  );
}

// 5.9 — Edge cases: undefined doc, missing scene, empty scene.
assertEq("undefined doc → null", resolveCaptionPane(undefined, 1), null);
assertEq("null doc → null", resolveCaptionPane(null, 1), null);
{
  const doc = makeDoc("");
  assertEq("empty body → null (no scene-1)", resolveCaptionPane(doc, 1), null);
}
{
  const doc = makeDoc(
    `<section class="scene scene-1" data-comp="solo"><div class="pane pane-primary"></div></section>`,
  );
  assertEq("solo without card-id pane → null", resolveCaptionPane(doc, 1), null);
}

// 5.10 — Other compositions that don't have a caption surface.
for (const c of [
  "split_horizontal",
  "split_vertical",
  "split_thirds",
  "overlay",
  "sequence",
]) {
  const doc = makeDoc(
    `<section class="scene scene-1" data-comp="${c}"><div class="pane pane-primary"></div><div class="pane pane-secondary"></div></section>`,
  );
  assertEq(`${c} → null (no caption surface)`, resolveCaptionPane(doc, 1), null);
}

// ════════════════════════════════════════════════════════════════
// 6. CaptionOverlay wires the resolver
// ════════════════════════════════════════════════════════════════

console.log("\n── CaptionOverlay wiring ───────────────────────────────────");

const overlaySrc = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/CaptionOverlay.tsx"),
  "utf8",
);
assertTruthy(
  "CaptionOverlay imports resolveCaptionPane",
  /import \{ resolveCaptionPane \} from/.test(overlaySrc),
);
assertTruthy(
  "CaptionOverlay calls resolveCaptionPane(doc, sceneIndex)",
  /resolveCaptionPane\(doc,\s*sceneIndex\)/.test(overlaySrc),
);
// The old inline two-step querySelector chain should be gone.
assertTruthy(
  "old inline lower_third lookup removed",
  !/sceneEl\.dataset\.comp === "lower_third"\s*\?\s*sceneEl\.querySelector/.test(
    overlaySrc,
  ),
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(`All ${passes} v0.27.6c smoke tests passed.`);
  console.log("\nTuned SGB distribution (v0.27.6c):");
  for (const [t, n] of Object.entries(distribution)) {
    console.log(`  ${t.padEnd(22, " ")} ${n}`);
  }
  process.exit(0);
} else {
  console.error(`${failures} of ${passes + failures} test(s) failed.`);
  process.exit(1);
}
