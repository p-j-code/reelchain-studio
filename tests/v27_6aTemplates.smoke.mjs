// tests/v27_6aTemplates.smoke.mjs
//
// v0.27.6a — guards the Visual System 1.0 templates, the auto-derive
// classifier, the Scene.mood field, the renderer's mood→look bridge,
// and the SGB-reel template-distribution outcome.
//
// What v0.27.6a ships:
//
//   1. packages/shared/src/types.ts — adds `SceneMood` typed union
//      and `Scene.mood?: SceneMood`.
//
//   2. packages/shared/src/data/sceneTemplates.ts (NEW) — five
//      templates + registry + expandTemplate + types.
//
//   3. packages/shared/src/data/templateClassifier.ts (NEW) — the
//      regex classifier and three extractor helpers.
//
//   4. packages/shared/src/render/compositionRenderer.ts — adds
//      bridgeMoodToLook(); renderSceneHtml applies it to
//      primary/secondary/tertiary for v27 scenes only.
//
//   5. apps/web/src/steps/StoryboardStep.tsx — pickCompositionForScene
//      v27 path early-returns through classifier+templates; v26
//      byte-identical. deriveScenesFromScript and reseedCompositions
//      propagate mood + captionPosition.
//
//   6. docs/architecture-decisions.md — Decisions 1, 2, 3 ratified
//      (B, B, A).
//
// Run with: node --experimental-strip-types tests/v27_6aTemplates.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) { passes += 1; console.log(`PASS: ${msg}`); }
function fail(msg) { failures += 1; console.error(`FAIL: ${msg}`); }
function assertEq(name, actual, expected) {
  if (actual === expected) pass(`${name}`);
  else fail(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function assertDeepEq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) pass(`${name}`);
  else fail(`${name}: expected ${e}, got ${a}`);
}
function assertTruthy(name, actual) {
  if (actual) pass(`${name}`);
  else fail(`${name}: expected truthy, got ${JSON.stringify(actual)}`);
}

const {
  SCENE_TEMPLATES,
  listSceneTemplates,
  expandTemplate,
} = await import("../packages/shared/src/data/sceneTemplates.ts");

const {
  classifyTemplate,
  positionFromIndex,
  extractKeyPhrase,
  extractPair,
  extractDataRows,
  deriveEyebrow,
} = await import("../packages/shared/src/data/templateClassifier.ts");

// Bridge under test — lives in its own module so this smoke can
// import it without dragging the renderer's full .js-extension
// import graph into the strip-types loader. The end-to-end render
// path is exercised separately via the v0.15+ render fixtures
// when the shared package is built; here we lock the bridge's
// pure-function contract directly.
const { bridgeMoodToLook } = await import(
  "../packages/shared/src/render/moodLookBridge.ts"
);

// ════════════════════════════════════════════════════════════════
// 1. SCENE_TEMPLATES registry
// ════════════════════════════════════════════════════════════════

console.log("\n── SCENE_TEMPLATES registry ───────────────────────────────");

const expectedNames = [
  "hero_statement",
  "data_reveal",
  "comparison",
  "lower_third_caption",
  "cinematic_quote",
];
// v0.28.0a — three anchored overlay templates appended to the
// registry. They share the SceneTemplate shape and contract, so
// the per-template assertions below run against them too.
const expectedV28Names = [
  "anchored_statbadge",
  "anchored_sticker",
  "anchored_stamp",
];
// v0.28.0b — five additional anchored overlay templates appended
// after v0.28.0a's three. All eight v28 entries are equally
// asserted against the SceneTemplate contract.
const expectedV28bNames = [
  "anchored_infocard",
  "anchored_polaroid",
  "anchored_miniphone",
  "anchored_coinstack",
  "anchored_scroll",
];
const allExpected = [
  ...expectedNames,
  ...expectedV28Names,
  ...expectedV28bNames,
];
// v0.29.0c — count widened from 13 to 15. The two new cookbook
// templates (bigstat_takeover, stamp_verdict) are NOT added to
// allExpected here — that variable is the v28-and-earlier set
// the Pillars 1-3 of this smoke care about. The cookbook templates
// have their own coverage in tests/v29_0cFirstCards.smoke.mjs.
// v0.29.0e — count widened from 15 to 17. Two more cookbook
// templates (bottom_panel_math, bottom_panel_bullets) ship in
// v0.29.0e; same separation-of-concerns — they're covered by
// tests/v29_0eBottomPanel.smoke.mjs and stay out of allExpected.
// v0.29.0q — count widened from 17 to 23. Six asset-emitting
// templates (bg_ai_image, bg_stock_image, bg_ai_video,
// bg_stock_video, split_speaker_assetimage, pip_master_assetimage)
// ship in v0.29.0q; their dedicated coverage lives in
// tests/v29_0qAssetTemplates.smoke.mjs and they stay out of
// allExpected for the same separation-of-concerns reason.
// v0.31.0a — count widened from 23 to 25. Two P04 side-by-side
// templates (sidebyside_numbers, sidebyside_proscons) ship in
// v0.31.0a; their dedicated coverage lives in
// tests/v31_0aSidebySide.smoke.mjs and they stay out of
// allExpected for the same separation-of-concerns reason.
assertEq(
  "25 templates registered (5 v27 + 3 v28a + 5 v28b + 2 v29c + 2 v29e + 6 v29q asset + 2 v31a sidebyside)",
  Object.keys(SCENE_TEMPLATES).length,
  25,
);
for (const n of allExpected) {
  assertTruthy(`SCENE_TEMPLATES.${n} present`, !!SCENE_TEMPLATES[n]);
  if (SCENE_TEMPLATES[n]) {
    assertEq(`${n}.name === "${n}"`, SCENE_TEMPLATES[n].name, n);
    assertTruthy(
      `${n} description non-trivial`,
      typeof SCENE_TEMPLATES[n].description === "string"
        && SCENE_TEMPLATES[n].description.length >= 20,
    );
    assertTruthy(
      `${n}.expandToScene is a function`,
      typeof SCENE_TEMPLATES[n].expandToScene === "function",
    );
  }
}
assertEq("listSceneTemplates length", listSceneTemplates().length, 25);
assertEq(
  "listSceneTemplates first = hero_statement",
  listSceneTemplates()[0].name,
  "hero_statement",
);
assertEq(
  "listSceneTemplates entry [4] = cinematic_quote (v27 tail)",
  listSceneTemplates()[4].name,
  "cinematic_quote",
);
// v0.28.0a — anchored_stamp is at index [7] (was the registry
// tail before v0.28.0b; the v28b templates are appended in their
// classifier-priority order: polaroid → coinstack → infocard →
// scroll → miniphone). The v0.28.0c planner prompt rewrite will
// revisit canonical ordering across all 13 entries.
assertEq(
  "listSceneTemplates entry [7] = anchored_stamp (v28a tail)",
  listSceneTemplates()[7].name,
  "anchored_stamp",
);
// v0.28.0b — anchored_miniphone is the new tail. The order chosen
// matches the classifier's priority order so iterating the prompt
// examples in order encounters the more-specific shapes first.
assertEq(
  "listSceneTemplates last = anchored_miniphone (v28b tail)",
  listSceneTemplates()[12].name,
  "anchored_miniphone",
);

// ════════════════════════════════════════════════════════════════
// 2. expandToScene canonical outputs (one assertion bundle per template)
// ════════════════════════════════════════════════════════════════

console.log("\n── expandToScene canonical shapes ─────────────────────────");

// hero_statement, default (poster mood, no severity)
{
  const out = expandTemplate("hero_statement", { hero: "₹52,000" });
  assertEq("hero_statement.composition", out.composition, "solo");
  assertEq("hero_statement.primary.kind", out.primary.kind, "css_animation");
  assertEq(
    "hero_statement.primary.cssAnimationId",
    out.primary.cssAnimationId,
    "stamp-reveal",
  );
  assertDeepEq(
    "hero_statement.primary.cssAnimationProps",
    out.primary.cssAnimationProps,
    { text: "₹52,000" },
  );
  // Crucial: NO explicit cssAnimationLook on primary — the bridge
  // derives it from mood. This is the v0.27.6a structural change
  // vs my prior v0.27.9 attempt (which baked the look in directly).
  assertEq(
    "hero_statement primary has NO cssAnimationLook (bridge handles it)",
    out.primary.cssAnimationLook,
    undefined,
  );
  assertEq("hero_statement.mood (default)", out.mood, "poster");
  assertEq("hero_statement.captionPosition", out.captionPosition, "lower");
  assertEq("hero_statement no secondary", out.secondary, undefined);
}

// hero_statement, severity: critical
{
  const out = expandTemplate("hero_statement", {
    hero: "BANNED",
    severity: "critical",
  });
  assertEq("hero_statement (critical).mood", out.mood, "darkroom");
  assertEq(
    "hero_statement (critical) primary still no explicit look",
    out.primary.cssAnimationLook,
    undefined,
  );
}

// hero_statement, severity: warning (non-critical → still poster)
{
  const out = expandTemplate("hero_statement", {
    hero: "8%",
    severity: "warning",
  });
  assertEq(
    "hero_statement (warning) → poster (only critical flips)",
    out.mood,
    "poster",
  );
}

// data_reveal
{
  const out = expandTemplate("data_reveal", {
    rows: [
      { label: "GST", amount: "3%" },
      { label: "Spread", amount: "5%" },
    ],
    heroIndex: 1,
    eyebrow: "Costs",
  });
  assertEq("data_reveal.composition", out.composition, "solo");
  assertEq(
    "data_reveal.primary.cssAnimationId",
    out.primary.cssAnimationId,
    "data-reveal",
  );
  assertDeepEq(
    "data_reveal lines",
    out.primary.cssAnimationProps.lines,
    [
      { label: "GST", amount: "3%" },
      { label: "Spread", amount: "5%" },
    ],
  );
  assertEq(
    "data_reveal heroIndex propagated",
    out.primary.cssAnimationProps.heroIndex,
    1,
  );
  assertEq(
    "data_reveal eyebrow propagated",
    out.primary.cssAnimationProps.eyebrow,
    "Costs",
  );
  assertEq("data_reveal.mood", out.mood, "editorial");
}
{
  // Default heroIndex = 0, default eyebrow = "Breakdown".
  const out = expandTemplate("data_reveal", {
    rows: [{ label: "A", amount: "1" }, { label: "B", amount: "2" }],
  });
  assertEq("data_reveal default heroIndex", out.primary.cssAnimationProps.heroIndex, 0);
  assertEq("data_reveal default eyebrow", out.primary.cssAnimationProps.eyebrow, "Breakdown");
}

// comparison
{
  const out = expandTemplate("comparison", { pair: ["SGB", "PHYSICAL"] });
  assertEq("comparison.composition", out.composition, "split_vertical");
  assertEq(
    "comparison.primary.cssAnimationId",
    out.primary.cssAnimationId,
    "stamp-reveal",
  );
  assertEq("comparison.primary.text", out.primary.cssAnimationProps.text, "SGB");
  // Primary has NO explicit look — picks up the editorial mood
  // (which the bridge maps to no-override).
  assertEq(
    "comparison.primary no explicit cssAnimationLook",
    out.primary.cssAnimationLook,
    undefined,
  );
  assertTruthy("comparison.secondary present", !!out.secondary);
  assertEq("comparison.secondary.text", out.secondary.cssAnimationProps.text, "PHYSICAL");
  // Secondary DOES have explicit poster look — that's the
  // override the spec calls out for visual contrast.
  assertEq(
    "comparison.secondary explicit cssAnimationLook = poster",
    out.secondary.cssAnimationLook,
    "poster",
  );
  assertEq("comparison.mood", out.mood, "editorial");
}

// lower_third_caption
{
  const out = expandTemplate("lower_third_caption", {});
  assertEq("lower_third_caption.composition", out.composition, "lower_third");
  assertEq(
    "lower_third_caption.primary.kind",
    out.primary.kind,
    "master_video",
  );
  assertEq(
    "lower_third_caption.primary has NO cssAnimationId",
    out.primary.cssAnimationId,
    undefined,
  );
  assertEq("lower_third_caption.mood", out.mood, "editorial");
  assertEq("lower_third_caption.captionPosition", out.captionPosition, "lower");
}

// cinematic_quote
{
  const out = expandTemplate("cinematic_quote", {
    hero: "Save this for later.",
    attribution: "@yourbrand",
  });
  assertEq("cinematic_quote.composition", out.composition, "solo");
  assertEq(
    "cinematic_quote.primary.cssAnimationId",
    out.primary.cssAnimationId,
    "pull-quote",
  );
  assertDeepEq(
    "cinematic_quote.primary.cssAnimationProps",
    out.primary.cssAnimationProps,
    { text: "Save this for later.", attribution: "@yourbrand" },
  );
  assertEq("cinematic_quote.mood", out.mood, "editorial-grain");
}

// Purity: same inputs → same outputs (spec asserts no Date.now / Math.random).
{
  const a = expandTemplate("hero_statement", { hero: "₹100" });
  const b = expandTemplate("hero_statement", { hero: "₹100" });
  assertDeepEq("expandTemplate is pure (deep-equal across two calls)", a, b);
}

// Unknown template throws.
{
  let threw = false;
  try {
    expandTemplate("nonexistent", {});
  } catch (e) {
    threw = true;
    assertTruthy(
      "expandTemplate unknown error mentions 'Unknown'",
      /Unknown template/i.test(e.message),
    );
  }
  if (!threw) fail("expandTemplate unknown did NOT throw");
}

// ════════════════════════════════════════════════════════════════
// 3. classifyTemplate decision order — spec's order verbatim
// ════════════════════════════════════════════════════════════════

console.log("\n── classifyTemplate decision order ────────────────────────");

// Rule 1 — single number, short voice → hero_statement.
{
  const r = classifyTemplate("Aaj ka rate ₹52,000 hai.", "middle");
  assertEq("'₹52,000' → hero_statement", r.template, "hero_statement");
  assertEq("inputs.hero === ₹52,000", r.inputs.hero, "₹52,000");
}
{
  const r = classifyTemplate("Yeh 18% return deta hai.", "middle");
  assertEq("'18%' → hero_statement", r.template, "hero_statement");
  assertEq("inputs.hero === 18%", r.inputs.hero, "18%");
}
{
  const r = classifyTemplate(
    "Aur isme aap 100 rupees se bhi invest kar sakte ho.",
    "middle",
  );
  assertEq(
    "'100 rupees' → hero_statement",
    r.template,
    "hero_statement",
  );
  assertEq("inputs.hero === 100", r.inputs.hero, "100");
}

// Rule 1 doesn't fire when there are 2+ numbers (multi-number → data).
{
  const r = classifyTemplate("3% GST aur 5% spread hota hai.", "middle");
  assertEq(
    "two-number line → NOT hero_statement (rule 1 requires exactly one)",
    r.template === "hero_statement",
    false,
  );
}

// Rule 2 — severity → hero_statement critical.
{
  const r = classifyTemplate("BANNED ho gaya import.", "middle");
  assertEq("'BANNED' → hero_statement", r.template, "hero_statement");
  assertEq("inputs.severity === critical", r.inputs.severity, "critical");
  assertEq("inputs.hero === BANNED", r.inputs.hero, "BANNED");
}
{
  const r = classifyTemplate(
    "Iss product mein guarantee LOSS hi LOSS hai.",
    "middle",
  );
  assertEq("'LOSS' → hero_statement critical", r.template, "hero_statement");
  assertEq("severity === critical", r.inputs.severity, "critical");
  assertEq("hero === LOSS", r.inputs.hero, "LOSS");
}
{
  const r = classifyTemplate("Stop kar do ye karna.", "middle");
  assertEq("'stop' → hero_statement critical", r.template, "hero_statement");
  assertEq("severity === critical", r.inputs.severity, "critical");
}
{
  const r = classifyTemplate("Yeh ek scam hai.", "middle");
  assertEq(
    "'scam' (added in v0.27.6a) → hero_statement",
    r.template,
    "hero_statement",
  );
  assertEq("scam → critical", r.inputs.severity, "critical");
}
{
  const r = classifyTemplate("Sab kuch fake hai bhai.", "middle");
  assertEq(
    "'fake' (added in v0.27.6a) → hero_statement",
    r.template,
    "hero_statement",
  );
}

// Rule 3 — comparison.
{
  const r = classifyTemplate("SGB versus physical gold.", "middle");
  assertEq("'X versus Y' → comparison", r.template, "comparison");
  assertTruthy(
    "comparison.inputs.pair is 2-tuple",
    Array.isArray(r.inputs.pair) && r.inputs.pair.length === 2,
  );
}

// Rule 4 — multi-row data → data_reveal.
{
  const r = classifyTemplate(
    "Total mein 3% GST aur 5% spread aur 18% premium hota hai.",
    "middle",
  );
  assertEq("multi-row → data_reveal", r.template, "data_reveal");
  assertTruthy(
    "data_reveal has ≥ 2 rows",
    Array.isArray(r.inputs.rows) && r.inputs.rows.length >= 2,
  );
  assertEq(
    "data_reveal eyebrow derives 'Costs' from voice",
    r.inputs.eyebrow,
    "Costs",
  );
}

// Rule 5 — last position + CTA → cinematic_quote.
{
  const r = classifyTemplate(
    "Aur aise hi informative videos ke liye mujhe follow kijiye.",
    "last",
  );
  assertEq(
    "last + 'follow' → cinematic_quote",
    r.template,
    "cinematic_quote",
  );
  assertEq(
    "cinematic_quote inputs.hero is full voice",
    r.inputs.hero,
    "Aur aise hi informative videos ke liye mujhe follow kijiye.",
  );
}
{
  // Spec requires this: a closing scene with a CTA verb but ALSO
  // a number — the number rule fires FIRST per spec order. So
  // "Save ₹500 today" at last → hero_statement, not cinematic_quote.
  const r = classifyTemplate("Save ₹500 today.", "last");
  assertEq(
    "last + CTA + single number → hero_statement (rule 1 wins)",
    r.template,
    "hero_statement",
  );
}
{
  // Same line at middle position → no CTA fires. Voice is short
  // with one number so rule 1 picks it up.
  const r = classifyTemplate("Save ₹500 today.", "middle");
  assertEq(
    "middle + CTA + single number → hero_statement",
    r.template,
    "hero_statement",
  );
}

// Rule 6 — default fallback.
{
  const r = classifyTemplate(
    "Aaj hum baat karenge gold investment ke baare mein.",
    "first",
  );
  assertEq(
    "narrative line → lower_third_caption (default)",
    r.template,
    "lower_third_caption",
  );
}
{
  const r = classifyTemplate("", "middle");
  assertEq("empty voice → lower_third_caption", r.template, "lower_third_caption");
}

// ════════════════════════════════════════════════════════════════
// 4. positionFromIndex
// ════════════════════════════════════════════════════════════════

console.log("\n── positionFromIndex ──────────────────────────────────────");

assertEq("(0, 26) → first", positionFromIndex(0, 26), "first");
assertEq("(13, 26) → middle", positionFromIndex(13, 26), "middle");
assertEq("(25, 26) → last", positionFromIndex(25, 26), "last");
assertEq(
  "(0, 1) → first (single-scene reel: index 0 trumps last check)",
  positionFromIndex(0, 1),
  "first",
);

// ════════════════════════════════════════════════════════════════
// 5. Extractor helpers
// ════════════════════════════════════════════════════════════════

console.log("\n── extractKeyPhrase ───────────────────────────────────────");

assertEq("ALL-CAPS in voice", extractKeyPhrase("Yeh BANNED hai."), "BANNED");
assertEq(
  "lowercase severity → uppercased",
  extractKeyPhrase("loss aapko pakka hoga"),
  "LOSS",
);
assertEq(
  "no severity → undefined",
  extractKeyPhrase("aaj ka rate kya hai"),
  undefined,
);
assertEq("undefined → undefined", extractKeyPhrase(undefined), undefined);

console.log("\n── extractPair ───────────────────────────────────────────");

{
  const p = extractPair("SGB versus physical gold.");
  assertTruthy("'X versus Y' returns 2-tuple", p && p.length === 2);
  assertTruthy("left side uppercase", p && p[0] === p[0].toUpperCase());
}
{
  const p = extractPair("Aaj hum baat karenge gold ke baare mein.");
  assertEq("no comparison framing → null", p, null);
}

console.log("\n── extractDataRows ───────────────────────────────────────");

{
  const rows = extractDataRows("3% GST aur 5% spread aur 18% premium.");
  assertTruthy("3-amount sentence → ≥ 2 rows", rows && rows.length >= 2);
}
{
  const rows = extractDataRows("Aaj ka rate 18% upar gaya hai.");
  assertEq("single-amount → null", rows, null);
}
{
  const rows = extractDataRows(undefined);
  assertEq("undefined → null", rows, null);
}

console.log("\n── deriveEyebrow ─────────────────────────────────────────");

assertEq(
  "GST line → 'Costs'",
  deriveEyebrow("3% GST aur 5% spread"),
  "Costs",
);
assertEq(
  "return line → 'Returns'",
  deriveEyebrow("Yeh 8% return deta hai"),
  "Returns",
);
assertEq("default → 'Breakdown'", deriveEyebrow("random text"), "Breakdown");
assertEq("undefined → 'Breakdown'", deriveEyebrow(undefined), "Breakdown");

// ════════════════════════════════════════════════════════════════
// 6. Renderer mood→look bridge — unit tests on bridgeMoodToLook
// ════════════════════════════════════════════════════════════════

console.log("\n── bridgeMoodToLook ────────────────────────────────────────");

// 6.1 — Only css_animation panes are bridged.
{
  const vs = { kind: "master_video" };
  const out = bridgeMoodToLook(vs, "poster");
  assertEq("master_video pane returned unchanged", out, vs);
}
{
  const vs = { kind: "ai_image", imageRef: "/img.png" };
  const out = bridgeMoodToLook(vs, "poster");
  assertEq("ai_image pane returned unchanged", out, vs);
}
{
  const out = bridgeMoodToLook(undefined, "poster");
  assertEq("undefined VisualSource returned unchanged", out, undefined);
}

// 6.2 — Explicit cssAnimationLook always wins.
{
  const vs = {
    kind: "css_animation",
    cssAnimationId: "stamp-reveal",
    cssAnimationLook: "soft-grain",
  };
  const out = bridgeMoodToLook(vs, "poster");
  assertEq(
    "explicit cssAnimationLook overrides mood (returns same instance)",
    out,
    vs,
  );
  assertEq(
    "look stays soft-grain (not poster)",
    out.cssAnimationLook,
    "soft-grain",
  );
}

// 6.3 — Mood "poster" → look "poster" on css_animation, no
//       explicit look. Returns a SHALLOW CLONE (not the same
//       reference — the caller's stored VisualSource must not be
//       mutated).
{
  const vs = {
    kind: "css_animation",
    cssAnimationId: "stamp-reveal",
    cssAnimationProps: { text: "₹52,000" },
  };
  const out = bridgeMoodToLook(vs, "poster");
  assertEq("mood:poster → cssAnimationLook = 'poster'", out.cssAnimationLook, "poster");
  // Critical: clone, not mutate.
  assertEq("input vs has NOT been mutated", vs.cssAnimationLook, undefined);
  assertTruthy("output is a different object reference", out !== vs);
  // Other fields preserved.
  assertEq("cssAnimationId preserved on clone", out.cssAnimationId, "stamp-reveal");
  assertDeepEq(
    "cssAnimationProps preserved on clone",
    out.cssAnimationProps,
    { text: "₹52,000" },
  );
}

// 6.4 — Mood "darkroom" → look "dark-frame".
{
  const vs = {
    kind: "css_animation",
    cssAnimationId: "stamp-reveal",
    cssAnimationProps: { text: "BANNED" },
  };
  const out = bridgeMoodToLook(vs, "darkroom");
  assertEq(
    "mood:darkroom → cssAnimationLook = 'dark-frame'",
    out.cssAnimationLook,
    "dark-frame",
  );
}

// 6.5 — Moods with no mapping (editorial / transparent /
//       editorial-grain / undefined) → no override.
for (const mood of ["editorial", "transparent", "editorial-grain", undefined]) {
  const vs = {
    kind: "css_animation",
    cssAnimationId: "stamp-reveal",
    cssAnimationProps: { text: "X" },
  };
  const out = bridgeMoodToLook(vs, mood);
  assertEq(
    `mood:${mood ?? "undefined"} → no cssAnimationLook (returned unchanged)`,
    out.cssAnimationLook,
    undefined,
  );
  // Same reference — no clone needed when nothing changes.
  assertEq(
    `mood:${mood ?? "undefined"} returns same reference (no clone)`,
    out,
    vs,
  );
}

// 6.6 — Pure function: same inputs → identical outputs across
//        repeated calls.
{
  const vs = {
    kind: "css_animation",
    cssAnimationId: "stamp-reveal",
    cssAnimationProps: { text: "₹100" },
  };
  const a = bridgeMoodToLook(vs, "poster");
  const b = bridgeMoodToLook(vs, "poster");
  assertDeepEq("bridgeMoodToLook is pure (deep-equal)", a, b);
}

// 6.7 — The renderer wires the bridge with v27 gating. Verify the
//        wiring is in compositionRenderer.ts (line-level smoke,
//        complement to the unit tests above).
{
  const rendererSrc = readFileSync(
    join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
    "utf8",
  );
  if (!/import \{ bridgeMoodToLook \} from "\.\/moodLookBridge\.js"/.test(rendererSrc)) {
    fail("compositionRenderer.ts does not import bridgeMoodToLook");
  } else {
    pass("compositionRenderer.ts imports bridgeMoodToLook");
  }
  if (!/bridgeMoodToLook\(scene\.primary,\s*mood\)/.test(rendererSrc)) {
    fail("renderSceneHtml does not bridge scene.primary");
  } else {
    pass("renderSceneHtml bridges scene.primary");
  }
  if (!/bridgeMoodToLook\(scene\.secondary,\s*mood\)/.test(rendererSrc)) {
    fail("renderSceneHtml does not bridge scene.secondary");
  } else {
    pass("renderSceneHtml bridges scene.secondary");
  }
  if (!/bridgeMoodToLook\(scene\.tertiary,\s*mood\)/.test(rendererSrc)) {
    fail("renderSceneHtml does not bridge scene.tertiary");
  } else {
    pass("renderSceneHtml bridges scene.tertiary");
  }
  // v26 must skip the bridge — mood is set to undefined on the v26
  // branch. v0.28.0o widened the gate to include v28 alongside v27;
  // v0.29.0a widened it again to include v29. The assertion accepts
  // any of: v27-only, v27||v28, or v27||v28||v29. v26 stays excluded
  // in all forms (the byte-identical contract that this test
  // originally codified).
  const v27OnlyGate =
    /fv === "v27"\s*\?\s*scene\.mood\s*:\s*undefined/.test(rendererSrc);
  const v27Or28Gate =
    /fv === "v27"\s*\|\|\s*fv === "v28"\s*\?\s*scene\.mood\s*:\s*undefined/.test(
      rendererSrc,
    );
  const v27Or28Or29Gate =
    /fv === "v27"\s*\|\|\s*fv === "v28"\s*\|\|\s*fv === "v29"\s*\?\s*scene\.mood\s*:\s*undefined/.test(
      rendererSrc,
    );
  if (!v27OnlyGate && !v27Or28Gate && !v27Or28Or29Gate) {
    fail("renderSceneHtml's v26 path does NOT gate mood to undefined");
  } else {
    let label;
    if (v27Or28Or29Gate) {
      label =
        "renderSceneHtml gates mood to undefined for v26 (v27 + v28 + v29 bridge; v26 byte-identical contract preserved)";
    } else if (v27Or28Gate) {
      label =
        "renderSceneHtml gates mood to undefined for v26 (v27 + v28 bridge; v26 byte-identical contract preserved)";
    } else {
      label =
        "renderSceneHtml gates mood to undefined for v26 (byte-identical contract)";
    }
    pass(label);
  }
}

// ════════════════════════════════════════════════════════════════
// 7. Scene.mood typed union surface
// ════════════════════════════════════════════════════════════════

console.log("\n── Scene.mood typed union ──────────────────────────────────");

const typesSrc = readFileSync(
  join(repoRoot, "packages/shared/src/types.ts"),
  "utf8",
);
// Union must include all five literal values.
for (const m of ["editorial", "poster", "darkroom", "transparent", "editorial-grain"]) {
  if (!new RegExp(`"${m}"`).test(typesSrc)) {
    fail(`SceneMood union missing "${m}"`);
  } else {
    pass(`SceneMood union includes "${m}"`);
  }
}
if (!/export type SceneMood\s*=/.test(typesSrc)) {
  fail("SceneMood not exported as a union type");
} else {
  pass("SceneMood exported as union type");
}
if (!/mood\?:\s*SceneMood/.test(typesSrc)) {
  fail("Scene.mood not typed as SceneMood (typed union, not string)");
} else {
  pass("Scene.mood typed as SceneMood (typed union)");
}

// ════════════════════════════════════════════════════════════════
// 8. Architecture decisions ratified
// ════════════════════════════════════════════════════════════════

console.log("\n── architecture-decisions.md ratified ─────────────────────");

const decisionsSrc = readFileSync(
  join(repoRoot, "docs/architecture-decisions.md"),
  "utf8",
);
if (/Decision:\*\*\s*`_+`/.test(decisionsSrc)) {
  fail("architecture-decisions.md still has blank Decision lines");
} else {
  pass("architecture-decisions.md has no unfilled Decision lines");
}
if (!/Decision:\*\*\s*\*\*B\s*—\s*planner-only preset/i.test(decisionsSrc)) {
  fail("Decision 1 not ratified as B");
} else {
  pass("Decision 1 ratified as B");
}
if (!/Decision:\*\*\s*\*\*B\s*—\s*`pip_badge_\*` shipped/i.test(decisionsSrc)) {
  fail("Decision 2 not ratified as B");
} else {
  pass("Decision 2 ratified as B");
}
if (!/Decision:\*\*\s*\*\*A\s*—\s*looks coexist with mood tokens/i.test(decisionsSrc)) {
  fail("Decision 3 not ratified as A");
} else {
  pass("Decision 3 ratified as A");
}

// ════════════════════════════════════════════════════════════════
// 9. shared package re-exports
// ════════════════════════════════════════════════════════════════

console.log("\n── shared package re-exports ──────────────────────────────");

const indexSrc = readFileSync(
  join(repoRoot, "packages/shared/src/index.ts"),
  "utf8",
);
for (const name of [
  "SCENE_TEMPLATES",
  "listSceneTemplates",
  "expandTemplate",
  "classifyTemplate",
  "positionFromIndex",
  "extractKeyPhrase",
  "extractPair",
  "extractDataRows",
  "deriveEyebrow",
]) {
  if (!new RegExp(`\\b${name}\\b`).test(indexSrc)) {
    fail(`shared/index.ts does not re-export ${name}`);
  } else {
    pass(`shared/index.ts re-exports ${name}`);
  }
}

// ════════════════════════════════════════════════════════════════
// 10. SGB reel — distribution + spec'd line classifications
// ════════════════════════════════════════════════════════════════
//
// 26 voice lines for the SGB topic. The user supplied 5 anchor
// lines verbatim; the rest are plausible explanatory beats fitting
// the topic (SGB rate journey 2017→today, scheme banned, GST and
// spread issues, ₹100 alternative, follow CTA at end). The
// distribution-shape assertions hold regardless of exact wording —
// the structural thing being tested is that the classifier produces
// hero scenes for hooks and the closing scene is a cinematic_quote.

console.log("\n── SGB reel template distribution ──────────────────────────");

/** @type {Array<[string, "first"|"middle"|"last"]>} */
const SGB_VOICE_LINES = [
  ["2017 mein SGB ka rate tha 2800.", "first"],                                       // 1 — number anchor
  ["Aur aaj iska rate chal raha hai 13400.", "middle"],                                // 2 — number (spec'd)
  ["Iska matlab chaar guna zyada.", "middle"],                                          // 3 — narrative
  ["But yeh scheme abhi band ho chuki hai.", "middle"],                                // 4 — severity (spec'd)
  ["Government ne 2024 mein nayi tranches issue karna stop kar diya.", "middle"],     // 5 — severity stop
  ["Aaj jo SGB chal rahe hain wo secondary market mein 8% premium pe trade ho rahe hain.", "middle"], // 6 — single number
  ["Aur agar aap aaj kharidte ho to entry price 14500 ke aas paas hai.", "middle"],   // 7 — single number
  ["Iska matlab 8% loss pehle din se.", "middle"],                                     // 8 — severity loss (spec'd)
  ["Iss situation mein physical gold ya digital gold dono options bachte hain.", "middle"], // 9 — narrative
  ["Physical mein 3% GST aur 5% spread aur 18% premium bhi lagta hai.", "middle"],    // 10 — multi-row data
  ["Digital gold mein 3% GST nahi lagta but storage charges aur platform fee bhi hota hai.", "middle"], // 11 — narrative
  ["Toh choice aapki — SGB versus physical gold ka comparison samajhna zaroori hai.", "middle"], // 12 — comparison
  ["Aur isme aap 100 rupees se bhi invest kar sakte ho.", "middle"],                   // 13 — single number (spec'd)
  ["Mahine ka 500 daal do to saal mein 6000 ka gold accumulate hota hai.", "middle"], // 14 — multi-number
  ["Long term mein gold ne 12% CAGR diya hai average.", "middle"],                     // 15 — single number
  ["Equity ne 14% diya hai isi period mein but volatility zyada thi.", "middle"],     // 16 — single number
  ["Ek crore rupees ka portfolio banane ke liye 20 saal lagte hain SGB se.", "middle"], // 17 — multi-number
  ["Tax angle bhi important hai — SGB ka interest taxable hai but maturity tax-free hai.", "middle"], // 18 — narrative
  ["Physical gold mein 3 saal baad LTCG indexation milta hai 20% rate pe.", "middle"], // 19 — multi-number
  ["Digital gold mein 3 saal ke baad LTCG 20% with indexation lagta hai.", "middle"], // 20 — multi-number
  ["So SGB ka tax structure best tha but scheme band ho gayi.", "middle"],            // 21 — severity band
  ["Mera personal opinion — SIP karte raho monthly digital gold mein.", "middle"],   // 22 — narrative
  ["Diversify karo equity, gold, debt — 60-30-10 ka split rakho portfolio mein.", "middle"], // 23 — multi-number
  ["Gold ka allocation 10% se 15% rakhna ideal hai.", "middle"],                       // 24 — multi-number
  ["Patience rakho aur compounding ko apna kaam karne do.", "middle"],                // 25 — narrative
  ["Aur aise hi informative videos ke liye mujhe follow kijiye.", "last"],            // 26 — CTA (spec'd)
];

assertEq("SGB fixture has 26 lines", SGB_VOICE_LINES.length, 26);

const distribution = { hero_statement: 0, data_reveal: 0, comparison: 0, lower_third_caption: 0, cinematic_quote: 0 };
const perLine = [];
for (const [voice, position] of SGB_VOICE_LINES) {
  const r = classifyTemplate(voice, position);
  distribution[r.template] += 1;
  perLine.push({ voice, position, template: r.template, inputs: r.inputs });
}

console.log("  Distribution:", JSON.stringify(distribution));

// Distribution gates from the spec.
assertTruthy(
  `≥ 5 hero_statement scenes (got ${distribution.hero_statement})`,
  distribution.hero_statement >= 5,
);
assertTruthy(
  `≥ 1 data_reveal scene (got ${distribution.data_reveal})`,
  distribution.data_reveal >= 1,
);
assertEq(
  "last scene is cinematic_quote",
  perLine[25].template,
  "cinematic_quote",
);
const lowerThirdRatio = distribution.lower_third_caption / SGB_VOICE_LINES.length;
assertTruthy(
  `lower_third_caption ratio ≤ 60% (got ${(lowerThirdRatio * 100).toFixed(1)}%)`,
  lowerThirdRatio <= 0.6,
);

// Spec'd specific-line classifications.
console.log("\n── SGB reel spec'd line classifications ────────────────────");
{
  const r = perLine.find((p) => p.voice === "Aur aaj iska rate chal raha hai 13400.");
  assertEq(
    "'Aur aaj iska rate chal raha hai 13400.' → hero_statement",
    r.template,
    "hero_statement",
  );
  assertEq("hero === 13400", r.inputs.hero, "13400");
}
{
  const r = perLine.find((p) => p.voice === "Iska matlab 8% loss pehle din se.");
  // Spec accepts EITHER hero "8%" OR severity-driven critical with
  // hero "LOSS". The implementation chose: severity rule fires AFTER
  // the number rule per spec order. With one number ("8%") and short
  // voice (37 chars), rule 1 wins — hero "8%". Document this
  // explicitly so future maintainers see the call.
  assertEq(
    "'Iska matlab 8% loss pehle din se.' → hero_statement",
    r.template,
    "hero_statement",
  );
  // Implementation chose: hero "8%" (rule 1 fires before severity).
  assertEq(
    "implementation chose: hero === '8%' (number rule won over severity)",
    r.inputs.hero,
    "8%",
  );
}
{
  const r = perLine.find(
    (p) => p.voice === "Aur isme aap 100 rupees se bhi invest kar sakte ho.",
  );
  assertEq(
    "'Aur isme aap 100 rupees ...' → hero_statement",
    r.template,
    "hero_statement",
  );
  assertEq("hero === 100", r.inputs.hero, "100");
}
{
  const r = perLine[25];
  assertEq(
    "'Aur aise hi informative videos ke liye mujhe follow kijiye.' (last) → cinematic_quote",
    r.template,
    "cinematic_quote",
  );
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(`All ${passes} v0.27.6a templates smoke tests passed.`);
  // Print the SGB reel distribution table for the manual-verification
  // step (the one the spec gates v0.27.6a on).
  console.log("\nSGB reel distribution (for the MP4 review gate):");
  for (const [t, n] of Object.entries(distribution)) {
    console.log(`  ${t.padEnd(22, " ")} ${n}`);
  }
  process.exit(0);
} else {
  console.error(`${failures} of ${passes + failures} test(s) failed.`);
  process.exit(1);
}
