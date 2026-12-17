// tests/v27_7DiversityValidator.smoke.mjs
//
// v0.27.7 — guards the composition diversity validator.
//
// What v0.27.7 ships:
//
//   1. validateCompositionDiversity(plan) — pure function returning
//      a DiversityReport with violations across three rules:
//      family overuse (>35% share), consecutive-run cap (>2),
//      and missing/wrong CTA on last scene.
//
//   2. buildDiversityRevisionPrompt(report, plan) — prompt addendum
//      builder for the one-shot revision pass; null when no
//      violations.
//
//   3. compositionFamily(composition) — classifier that groups
//      compositions into editorial families (solo, split, pip,
//      pip_badge, overlay, sequence, lower_third).
//
//   4. runFullDerivation Stage 1 wires the validator and runs ONE
//      revision pass when violations exist. Falls back to original
//      plan if revision parses to fewer-than-or-equal violations
//      (guards against AI making things worse).
//
//   5. compositionPlannerPrompt.js editorial-guidance section
//      strengthened with concrete rules matching the validator —
//      so the AI plans correctly the first time, not just on
//      revision.
//
// Locked test inputs intentionally include the production reel
// that motivated the release: 26 scenes, 12 pip_badge_*, which
// the v0.27.6 system planned without flagging.
//
// Run with: node --experimental-strip-types tests/v27_7DiversityValidator.smoke.mjs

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

// Import from shared via the parser source. The package isn't
// built in CI smokes, so reach into the .ts source directly.
const {
  compositionFamily,
  validateCompositionDiversity,
  buildDiversityRevisionPrompt,
} = await import(
  "../packages/shared/src/data/compositionPlanParser.ts"
);

// ════════════════════════════════════════════════════════════════
// compositionFamily
// ════════════════════════════════════════════════════════════════

console.log("\n── compositionFamily classifier ──────────────────────────");

assertEq("solo → solo", compositionFamily("solo"), "solo");
assertEq("split_horizontal → split", compositionFamily("split_horizontal"), "split");
assertEq("split_vertical → split", compositionFamily("split_vertical"), "split");
assertEq("split_thirds → split", compositionFamily("split_thirds"), "split");
assertEq("pip_top_left → pip", compositionFamily("pip_top_left"), "pip");
assertEq("pip_bottom_right → pip", compositionFamily("pip_bottom_right"), "pip");
assertEq("pip_badge_top_left → pip_badge", compositionFamily("pip_badge_top_left"), "pip_badge");
assertEq("pip_badge_bottom_right → pip_badge", compositionFamily("pip_badge_bottom_right"), "pip_badge");
assertEq("overlay → overlay", compositionFamily("overlay"), "overlay");
assertEq("sequence → sequence", compositionFamily("sequence"), "sequence");
assertEq("lower_third → lower_third", compositionFamily("lower_third"), "lower_third");
assertEq("unknown_future_comp → unknown_future_comp (defensive)", compositionFamily("unknown_future_comp"), "unknown_future_comp");

// pip_badge_* must NOT be classified as pip (the prefix overlap is
// the trickiest part of this classifier — pip_badge_X starts with
// "pip_" but is editorially a different family).
if (compositionFamily("pip_badge_top_right") === "pip") {
  fail("pip_badge_top_right misclassified as pip family — order of prefix checks is wrong");
} else {
  pass("pip_badge_* is NOT classified as pip family (correct prefix priority)");
}

// ════════════════════════════════════════════════════════════════
// Family overuse rule
// ════════════════════════════════════════════════════════════════

console.log("\n── Family overuse rule (>35% cap) ────────────────────────");

// The motivating production case: 26 scenes, 12 pip_badge_*. This
// MUST flag the family-overuse violation. If this assertion ever
// fails, the validator is no longer catching the case the release
// was built for.
const productionReel = (() => {
  // Reconstructed from the Stage 1 output the user surfaced:
  // sc_mos9vadk_3o9sox … sc_mosttsi2_aa5jbt
  const compositions = [
    "solo",                  // 1
    "pip_badge_top_right",   // 2
    "solo",                  // 3
    "pip_top_right",         // 4
    "solo",                  // 5
    "lower_third",           // 6
    "pip_badge_top_right",   // 7
    "pip_badge_bottom_right",// 8
    "solo",                  // 9
    "solo",                  // 10
    "pip_badge_bottom_left", // 11
    "solo",                  // 12
    "solo",                  // 13
    "solo",                  // 14
    "pip_badge_top_right",   // 15
    "solo",                  // 16
    "pip_badge_top_right",   // 17
    "pip_badge_bottom_right",// 18
    "pip_top_right",         // 19
    "solo",                  // 20
    "pip_badge_top_right",   // 21
    "solo",                  // 22
    "solo",                  // 23
    "pip_badge_top_left",    // 24
    "pip_badge_bottom_right",// 25
    "solo",                  // 26 — last scene is solo + css_anim
  ];
  return compositions.map((c, i) => {
    const isLast = i === compositions.length - 1;
    return {
      sceneId: `sc_${i + 1}`,
      composition: c,
      primaryKind: isLast ? "css_animation" : "master_video",
      ...(isLast ? { primaryAnimation: "stamp-reveal" } : {}),
    };
  });
})();

const productionReport = validateCompositionDiversity(productionReel);
const overuseViolation = productionReport.violations.find(
  (v) => v.code === "family_overuse",
);
if (!overuseViolation) {
  fail("Production reel (12/26 pip_badge) NOT flagged for family overuse — validator broken");
} else {
  pass("Production reel (12/26 pip_badge) flagged for family overuse");
  if (overuseViolation.message.includes("pip_badge")) {
    pass("Overuse message names the offending family (pip_badge)");
  } else {
    fail(`Overuse message doesn't name pip_badge: ${overuseViolation.message}`);
  }
  // Should mention the redistribute action (the AI prompt
  // depends on this verbatim).
  if (/[Rr]edistribute/.test(overuseViolation.message)) {
    pass("Overuse message contains the 'Redistribute' instruction for revision pass");
  } else {
    fail("Overuse message missing redistribute instruction");
  }
}

assertEq("productionReport.totalScenes === 26", productionReport.totalScenes, 26);
// Recount of the production reel array above:
//   2:pip_badge_top_right, 7:pip_badge_top_right,
//   8:pip_badge_bottom_right, 11:pip_badge_bottom_left,
//   15:pip_badge_top_right, 17:pip_badge_top_right,
//   18:pip_badge_bottom_right, 21:pip_badge_top_right,
//   24:pip_badge_top_left, 25:pip_badge_bottom_right
// = 10 pip_badge. (My early prose said "12"; that figure
// counted pip_top_right scenes 4 + 19 too, which are family
// pip, not pip_badge. The validator is correct; the prose
// was loose.) 10/26 = 38.5% > 35% cap → trips overuse. ✓
assertEq("productionReport familyCounts.pip_badge === 10", productionReport.familyCounts.pip_badge, 10);

// Solo is NOT flagged for overuse (no cap).
const solo10 = Array.from({ length: 10 }, (_, i) => ({
  sceneId: `s${i}`,
  composition: "solo",
  primaryKind: i === 9 ? "css_animation" : "master_video",
  ...(i === 9 ? { primaryAnimation: "stamp-reveal" } : {}),
}));
const solo10Report = validateCompositionDiversity(solo10);
const soloOveruse = solo10Report.violations.find((v) => v.code === "family_overuse");
if (soloOveruse) {
  fail("Solo-only plan flagged for overuse — solo should be exempt");
} else {
  pass("Solo-only plan is NOT flagged for overuse (solo has no cap)");
}

// Boundary: exactly 35% should NOT trip; 36%+ should.
// 20 scenes, 7 pip_* = 35.0% — no violation.
const at35 = Array.from({ length: 20 }, (_, i) => ({
  sceneId: `s${i}`,
  composition: i < 7 ? "pip_top_right" : "solo",
  primaryKind: i === 19 ? "css_animation" : "master_video",
  ...(i === 19 ? { primaryAnimation: "stamp-reveal" } : {}),
}));
const at35Report = validateCompositionDiversity(at35);
if (at35Report.violations.find((v) => v.code === "family_overuse")) {
  fail("35% share trips overuse — should be at the boundary, not over");
} else {
  pass("35% share is at the cap, not over (no overuse violation)");
}
// 20 scenes, 8 pip_* = 40.0% — violation.
const at40 = at35.map((e, i) => ({
  ...e,
  composition: i < 8 ? "pip_top_right" : e.composition,
}));
const at40Report = validateCompositionDiversity(at40);
if (!at40Report.violations.find((v) => v.code === "family_overuse")) {
  fail("40% share didn't trip overuse — validator threshold wrong");
} else {
  pass("40% share trips overuse (above the 35% cap)");
}

// ════════════════════════════════════════════════════════════════
// Consecutive-run rule (>2)
// ════════════════════════════════════════════════════════════════

console.log("\n── Consecutive-run rule (max 2 in a row) ─────────────────");

// 4 pip_badge in a row → violation. Plan needs solo padding to
// keep the family share under 35% so we can isolate the
// consecutive-run rule from the overuse rule.
const fourInARow = [
  ...Array.from({ length: 6 }, (_, i) => ({
    sceneId: `s_pre${i}`,
    composition: "solo",
    primaryKind: "master_video",
  })),
  { sceneId: "s_run1", composition: "pip_badge_top_right", primaryKind: "master_video" },
  { sceneId: "s_run2", composition: "pip_badge_bottom_right", primaryKind: "master_video" },
  { sceneId: "s_run3", composition: "pip_badge_top_left", primaryKind: "master_video" },
  { sceneId: "s_run4", composition: "pip_badge_bottom_left", primaryKind: "master_video" },
  ...Array.from({ length: 9 }, (_, i) => ({
    sceneId: `s_post${i}`,
    composition: "solo",
    primaryKind: i === 8 ? "css_animation" : "master_video",
    ...(i === 8 ? { primaryAnimation: "stamp-reveal" } : {}),
  })),
];
const runReport = validateCompositionDiversity(fourInARow);
const runViolation = runReport.violations.find((v) => v.code === "consecutive_run");
if (!runViolation) {
  fail("4 pip_badge_* in a row NOT flagged for consecutive run");
} else {
  pass("4 pip_badge_* in a row flagged for consecutive run");
  // Should name all 4 implicated scenes.
  if (runViolation.sceneIndices.length === 4) {
    pass("Consecutive-run violation names all 4 implicated scenes");
  } else {
    fail(`Run violation names ${runViolation.sceneIndices.length} scenes, expected 4`);
  }
}

// 2 in a row → fine (at the cap).
const twoInARow = [
  { sceneId: "s1", composition: "pip_badge_top_right", primaryKind: "master_video" },
  { sceneId: "s2", composition: "pip_badge_bottom_right", primaryKind: "master_video" },
  ...Array.from({ length: 8 }, (_, i) => ({
    sceneId: `s${i + 3}`,
    composition: "solo",
    primaryKind: i === 7 ? "css_animation" : "master_video",
    ...(i === 7 ? { primaryAnimation: "stamp-reveal" } : {}),
  })),
];
const twoReport = validateCompositionDiversity(twoInARow);
if (twoReport.violations.find((v) => v.code === "consecutive_run")) {
  fail("2 in a row flagged — should be at the cap, not over");
} else {
  pass("2 pip_badge_* in a row is OK (at the cap, not over)");
}

// Solo runs are exempt — 8 solos in a row is fine.
const eightSolos = Array.from({ length: 10 }, (_, i) => ({
  sceneId: `s${i}`,
  composition: "solo",
  primaryKind: i === 9 ? "css_animation" : "master_video",
  ...(i === 9 ? { primaryAnimation: "stamp-reveal" } : {}),
}));
const soloRunReport = validateCompositionDiversity(eightSolos);
if (soloRunReport.violations.find((v) => v.code === "consecutive_run")) {
  fail("Solo run flagged — solo should be exempt");
} else {
  pass("Long solo run is exempt from consecutive-run cap");
}

// ════════════════════════════════════════════════════════════════
// Last-scene CTA rule
// ════════════════════════════════════════════════════════════════

console.log("\n── Last-scene CTA rule ────────────────────────────────────");

// Solo + css_animation last scene → no violation.
const goodCtaSolo = [
  { sceneId: "s1", composition: "solo", primaryKind: "master_video" },
  {
    sceneId: "s2",
    composition: "solo",
    primaryKind: "css_animation",
    primaryAnimation: "stamp-reveal",
  },
];
const goodCtaReport = validateCompositionDiversity(goodCtaSolo);
if (goodCtaReport.violations.find((v) => v.code === "missing_cta" || v.code === "wrong_cta_kind")) {
  fail("Solo + css_animation last scene flagged — should be the canonical CTA");
} else {
  pass("Solo + css_animation last scene → no CTA violation (canonical close)");
}

// lower_third + secondary css_animation last scene → no violation.
const goodCtaLowerThird = [
  { sceneId: "s1", composition: "solo", primaryKind: "master_video" },
  {
    sceneId: "s2",
    composition: "lower_third",
    primaryKind: "master_video",
    secondaryKind: "css_animation",
    secondaryAnimation: "stamp-reveal",
  },
];
const goodLtReport = validateCompositionDiversity(goodCtaLowerThird);
if (goodLtReport.violations.find((v) => v.code === "missing_cta" || v.code === "wrong_cta_kind")) {
  fail("lower_third + secondary css_animation flagged — should be the v0.27.1 CTA");
} else {
  pass("lower_third + secondary css_animation last scene → no CTA violation");
}

// Solo + master_video last scene → missing_cta.
const faceCloseSolo = [
  { sceneId: "s1", composition: "solo", primaryKind: "master_video" },
  { sceneId: "s2", composition: "solo", primaryKind: "master_video" },
];
const faceCloseReport = validateCompositionDiversity(faceCloseSolo);
const faceCtaViolation = faceCloseReport.violations.find((v) => v.code === "missing_cta");
if (!faceCtaViolation) {
  fail("Solo + master_video last scene NOT flagged for missing CTA");
} else {
  pass("Solo + master_video last scene flagged for missing CTA");
  // Last scene index should be in sceneIndices.
  if (faceCtaViolation.sceneIndices.includes(2)) {
    pass("missing_cta violation references the last scene index (1-based)");
  } else {
    fail(`missing_cta sceneIndices ${faceCtaViolation.sceneIndices} doesn't include 2`);
  }
}

// pip_badge last scene → missing_cta (neither solo nor lower_third).
const pipBadgeClose = [
  { sceneId: "s1", composition: "solo", primaryKind: "master_video" },
  {
    sceneId: "s2",
    composition: "pip_badge_top_right",
    primaryKind: "master_video",
    secondaryKind: "css_animation",
    secondaryAnimation: "stamp-reveal",
  },
];
const pipCloseReport = validateCompositionDiversity(pipBadgeClose);
if (!pipCloseReport.violations.find((v) => v.code === "missing_cta")) {
  fail("pip_badge last scene NOT flagged — only solo + css_anim or lower_third + secondary count as CTA");
} else {
  pass("pip_badge last scene flagged for missing_cta");
}

// lower_third without css_animation in secondary → wrong_cta_kind.
const lowerThirdWrongKind = [
  { sceneId: "s1", composition: "solo", primaryKind: "master_video" },
  {
    sceneId: "s2",
    composition: "lower_third",
    primaryKind: "master_video",
    secondaryKind: "ai_image",
  },
];
const wrongKindReport = validateCompositionDiversity(lowerThirdWrongKind);
if (!wrongKindReport.violations.find((v) => v.code === "wrong_cta_kind")) {
  fail("lower_third + ai_image secondary NOT flagged for wrong_cta_kind");
} else {
  pass("lower_third with non-css_animation secondary flagged for wrong_cta_kind");
}

// ════════════════════════════════════════════════════════════════
// Edge cases
// ════════════════════════════════════════════════════════════════

console.log("\n── Edge cases ─────────────────────────────────────────────");

// Empty plan → empty report (no crashes).
const emptyReport = validateCompositionDiversity([]);
assertEq("empty plan → 0 violations", emptyReport.violations.length, 0);
assertEq("empty plan → 0 totalScenes", emptyReport.totalScenes, 0);

// Single-scene plan → only the CTA rule can apply (no overuse, no
// consecutive runs possible).
const oneScene = [
  {
    sceneId: "only",
    composition: "solo",
    primaryKind: "css_animation",
    primaryAnimation: "stamp-reveal",
  },
];
const oneSceneReport = validateCompositionDiversity(oneScene);
assertEq("1-scene CTA-correct plan → 0 violations", oneSceneReport.violations.length, 0);

// ════════════════════════════════════════════════════════════════
// Revision-pass prompt builder
// ════════════════════════════════════════════════════════════════

console.log("\n── buildDiversityRevisionPrompt ───────────────────────────");

const noViolations = validateCompositionDiversity(oneScene);
const noPrompt = buildDiversityRevisionPrompt(noViolations, oneScene);
if (noPrompt !== null) {
  fail(`buildDiversityRevisionPrompt returned non-null for clean plan: ${typeof noPrompt}`);
} else {
  pass("buildDiversityRevisionPrompt returns null when no violations (no revision needed)");
}

const revisionText = buildDiversityRevisionPrompt(productionReport, productionReel);
if (typeof revisionText !== "string" || revisionText.length === 0) {
  fail("buildDiversityRevisionPrompt didn't return a non-empty string for the production reel");
} else {
  pass("buildDiversityRevisionPrompt returns a string for plans with violations");
  // Must include the violation messages verbatim.
  if (revisionText.includes("pip_badge")) {
    pass("Revision prompt mentions the offending family (pip_badge)");
  } else {
    fail("Revision prompt doesn't name pip_badge");
  }
  // Must include the original plan as JSON for the AI to edit.
  if (/```json[\s\S]+sceneId[\s\S]+```/.test(revisionText)) {
    pass("Revision prompt includes the original plan in a json fence (for surgical editing)");
  } else {
    fail("Revision prompt doesn't include the original plan");
  }
  // Must instruct returning the FULL revised plan.
  if (/FULL revised plan|every scene/i.test(revisionText)) {
    pass("Revision prompt instructs returning the FULL plan, not just diffs");
  } else {
    fail("Revision prompt doesn't instruct returning the full plan");
  }
  // Must reference the same fence the parser looks for.
  if (revisionText.includes("===COMPOSITION_PLAN_JSON===")) {
    pass("Revision prompt references the canonical fence for the parser");
  } else {
    fail("Revision prompt missing the ===COMPOSITION_PLAN_JSON=== fence reference");
  }
}

// ════════════════════════════════════════════════════════════════
// Stage 1 wiring (runFullDerivation)
// ════════════════════════════════════════════════════════════════

console.log("\n── runFullDerivation Stage 1 wiring ──────────────────────");

const dervPath = join(repoRoot, "apps/web/src/lib/runFullDerivation.ts");
const dervSrc = readFileSync(dervPath, "utf8");

if (!/import\s*\{[\s\S]*?validateCompositionDiversity[\s\S]*?\}\s*from\s*"@reelchain\/shared"/.test(dervSrc)) {
  fail("runFullDerivation doesn't import validateCompositionDiversity from @reelchain/shared");
} else {
  pass("runFullDerivation imports validateCompositionDiversity");
}
if (!/buildDiversityRevisionPrompt/.test(dervSrc)) {
  fail("runFullDerivation doesn't import buildDiversityRevisionPrompt");
} else {
  pass("runFullDerivation imports buildDiversityRevisionPrompt");
}

// Stage 1 dispatch must call validate after parse.
const stage1Block = (() => {
  const start = dervSrc.indexOf("// Stage 1 — composition plan.");
  if (start < 0) return "";
  const end = dervSrc.indexOf("// Stage 2", start);
  return end > 0 ? dervSrc.slice(start, end) : dervSrc.slice(start, start + 5000);
})();
if (!stage1Block) {
  fail("Stage 1 block not found in runFullDerivation");
} else {
  if (/validateCompositionDiversity\(plan\)/.test(stage1Block)) {
    pass("Stage 1 calls validateCompositionDiversity on the parsed plan");
  } else {
    fail("Stage 1 doesn't validate the parsed plan");
  }
  if (/buildDiversityRevisionPrompt/.test(stage1Block)) {
    pass("Stage 1 builds a revision prompt when violations exist");
  } else {
    fail("Stage 1 doesn't build a revision prompt");
  }
  // Revision must be ONE pass, not a loop.
  if (/while\s*\(.*violation/i.test(stage1Block)) {
    fail("Stage 1 loops on revisions — should be a single revision pass (cost + latency)");
  } else {
    pass("Stage 1 revision is a single pass (no loop)");
  }
  // Must compare violation counts so revision can lose to original
  // if the AI made things worse.
  if (/\.violations\.length\s*<\s*initialReport\.violations\.length/.test(stage1Block)) {
    pass("Stage 1 prefers revised plan ONLY when it has fewer violations than original");
  } else {
    fail("Stage 1 doesn't compare violation counts — could make things worse than original");
  }
}

// ════════════════════════════════════════════════════════════════
// Prompt strengthening
// ════════════════════════════════════════════════════════════════

console.log("\n── Composition planner prompt strengthening ──────────────");

const promptPath = join(repoRoot, "packages/shared/src/data/compositionPlannerPrompt.js");
const promptSrc = readFileSync(promptPath, "utf8");

if (!/COMPOSITION DIVERSITY \(HARD RULES/.test(promptSrc)) {
  fail("Editorial guidance missing COMPOSITION DIVERSITY HARD RULES section");
} else {
  pass("Editorial guidance has explicit COMPOSITION DIVERSITY HARD RULES section");
}
if (!/MAX 9 scenes|35%/.test(promptSrc)) {
  fail("Editorial guidance doesn't reference the 35% / max 9 cap");
} else {
  pass("Editorial guidance references the 35% / max-N cap");
}
if (!/2\s+consecutive\s+scenes/.test(promptSrc)) {
  fail("Editorial guidance doesn't reference the 2-consecutive cap");
} else {
  pass("Editorial guidance references the 2-consecutive cap");
}
if (!/LAST scene MUST/.test(promptSrc)) {
  fail("Editorial guidance doesn't make the last-scene CTA mandatory");
} else {
  pass("Editorial guidance makes the last-scene CTA mandatory (matches validator)");
}
if (!/REJECTED in the diversity validator/.test(promptSrc)) {
  fail("Editorial guidance doesn't warn that the validator will reject violations");
} else {
  pass("Editorial guidance warns AI that validator will reject violations");
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(`All ${passes} v0.27.7 diversity-validator smoke tests passed.`);
  process.exit(0);
} else {
  console.error(`${failures} of ${passes + failures} test(s) failed.`);
  process.exit(1);
}
