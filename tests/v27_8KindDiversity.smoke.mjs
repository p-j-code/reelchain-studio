// tests/v27_8KindDiversity.smoke.mjs
//
// v0.27.8 — guards the visual-kind diversity rules.
//
// What v0.27.8 ships:
//
//   1. Two new violation codes:
//      - "kind_monoculture" — fewer than the floor of non-master_video
//        primary scenes for the reel length.
//      - "missing_broll_kind" — no scene uses ai_image / stock_image /
//        ai_video / stock_video as primary.
//
//   2. nonMasterFloor(totalScenes) — public helper. ceil(N/7) for
//      reels of 6+ scenes; 0 for shorter (exempt).
//
//   3. DiversityReport extended with kindCounts + nonMasterCount.
//
//   4. compositionPlannerPrompt.js gets a "When to pick which
//      primary visual kind" section and a "Kind diversity rule"
//      section spelling out the validator's hard rules.
//
// Locked test inputs intentionally include the v0.27.7 production
// reel (26 master_video primaries — must trip both new rules). And
// the v0.27.7 family-overuse test input has a CTA-correct last
// scene that's css_animation primary; that should pass the broll
// rule iff we count css_animation as broll, but we DON'T count it
// as broll (per the v0.27.8 design — css_animation is typographic,
// not b-roll). So that input now trips missing_broll_kind too —
// expected and asserted below.
//
// Run with: node --experimental-strip-types tests/v27_8KindDiversity.smoke.mjs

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

const {
  validateCompositionDiversity,
  buildDiversityRevisionPrompt,
  nonMasterFloor,
} = await import(
  "../packages/shared/src/data/compositionPlanParser.ts"
);

// ════════════════════════════════════════════════════════════════
// nonMasterFloor
// ════════════════════════════════════════════════════════════════

console.log("\n── nonMasterFloor ─────────────────────────────────────────");

assertEq("nonMasterFloor(0) → 0", nonMasterFloor(0), 0);
assertEq("nonMasterFloor(3) → 0 (exempt)", nonMasterFloor(3), 0);
assertEq("nonMasterFloor(5) → 0 (still exempt)", nonMasterFloor(5), 0);
assertEq("nonMasterFloor(6) → 1 (floor kicks in)", nonMasterFloor(6), 1);
assertEq("nonMasterFloor(7) → 1", nonMasterFloor(7), 1);
assertEq("nonMasterFloor(8) → 2 (ceil(8/7))", nonMasterFloor(8), 2);
assertEq("nonMasterFloor(14) → 2", nonMasterFloor(14), 2);
assertEq("nonMasterFloor(20) → 3", nonMasterFloor(20), 3);
assertEq("nonMasterFloor(26) → 4 (the production reel)", nonMasterFloor(26), 4);
assertEq("nonMasterFloor(50) → 8", nonMasterFloor(50), 8);

// ════════════════════════════════════════════════════════════════
// kind_monoculture
// ════════════════════════════════════════════════════════════════

console.log("\n── kind_monoculture rule ──────────────────────────────────");

// All-master 26 scenes (the v0.27.7 production reel, but with
// the last scene as css_animation per the actual user output).
// css_animation is non-master, so nonMasterCount = 1; floor is 4;
// must trip kind_monoculture.
function makeMonoculture26() {
  const compositions = [
    "solo", "pip_badge_top_right", "solo", "pip_top_right", "solo",
    "lower_third", "pip_badge_top_right", "pip_badge_bottom_right",
    "solo", "solo", "pip_badge_bottom_left", "solo", "solo", "solo",
    "pip_badge_top_right", "solo", "pip_badge_top_right",
    "pip_badge_bottom_right", "pip_top_right", "solo",
    "pip_badge_top_right", "solo", "solo", "pip_badge_top_left",
    "pip_badge_bottom_right", "solo",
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
}
const monocultureReel = makeMonoculture26();
const monoReport = validateCompositionDiversity(monocultureReel);
assertEq("monoculture reel nonMasterCount === 1", monoReport.nonMasterCount, 1);
const monoViolation = monoReport.violations.find((v) => v.code === "kind_monoculture");
if (!monoViolation) {
  fail("Production-shape reel (1 non-master in 26) NOT flagged for kind_monoculture");
} else {
  pass("Production-shape reel flagged for kind_monoculture (1/26 non-master, floor 4)");
  // Message must reference the floor and the gap.
  if (/floor/.test(monoViolation.message) && /4/.test(monoViolation.message)) {
    pass("Monoculture message references the floor (4)");
  } else {
    fail(`Monoculture message missing floor/4: ${monoViolation.message}`);
  }
  // Must offer concrete revision direction.
  if (/ai_image|ai_video|stock/.test(monoViolation.message)) {
    pass("Monoculture message names alternative primary kinds for the AI to pick");
  } else {
    fail("Monoculture message doesn't name alternative kinds");
  }
}

// kindCounts is populated.
assertEq(
  "monoculture reel kindCounts.master_video === 25",
  monoReport.kindCounts.master_video,
  25,
);
assertEq(
  "monoculture reel kindCounts.css_animation === 1",
  monoReport.kindCounts.css_animation,
  1,
);

// 26-scene reel WITH 4 non-master primaries → no monoculture
// violation. Mix: 4 ai_image, 22 master, last must still be a
// valid CTA so we make it solo + css_animation (counts non-master,
// = 5 non-master total).
const balanced26 = Array.from({ length: 26 }, (_, i) => {
  const isLast = i === 25;
  const isAiImage = [3, 7, 11, 15].includes(i);
  return {
    sceneId: `s${i}`,
    composition: "solo",
    primaryKind: isLast
      ? "css_animation"
      : isAiImage
        ? "ai_image"
        : "master_video",
    ...(isLast ? { primaryAnimation: "stamp-reveal" } : {}),
  };
});
const balancedReport = validateCompositionDiversity(balanced26);
if (balancedReport.violations.find((v) => v.code === "kind_monoculture")) {
  fail("Balanced 26-scene reel (4 ai_image + 1 css_anim CTA) flagged for monoculture");
} else {
  pass("Balanced 26-scene reel (5 non-master primaries) → no monoculture violation");
}

// At-the-floor check. 26 scenes, exactly 4 non-master primaries:
// must NOT trip (4 >= floor of 4). Make 3 ai_image + 1 css_anim CTA.
const atFloor26 = Array.from({ length: 26 }, (_, i) => {
  const isLast = i === 25;
  const isAiImage = [5, 11, 17].includes(i);
  return {
    sceneId: `s${i}`,
    composition: "solo",
    primaryKind: isLast
      ? "css_animation"
      : isAiImage
        ? "ai_image"
        : "master_video",
    ...(isLast ? { primaryAnimation: "stamp-reveal" } : {}),
  };
});
const atFloorReport = validateCompositionDiversity(atFloor26);
assertEq("at-floor reel nonMasterCount === 4", atFloorReport.nonMasterCount, 4);
if (atFloorReport.violations.find((v) => v.code === "kind_monoculture")) {
  fail("At-floor reel (4 non-master in 26, floor=4) flagged — should be at the cap not under");
} else {
  pass("At-floor reel (4 non-master, floor=4) → no monoculture violation (boundary)");
}

// Just-below-floor: 3 non-master in 26 must trip.
const belowFloor26 = Array.from({ length: 26 }, (_, i) => {
  const isLast = i === 25;
  const isAiImage = [5, 11].includes(i);
  return {
    sceneId: `s${i}`,
    composition: "solo",
    primaryKind: isLast
      ? "css_animation"
      : isAiImage
        ? "ai_image"
        : "master_video",
    ...(isLast ? { primaryAnimation: "stamp-reveal" } : {}),
  };
});
const belowReport = validateCompositionDiversity(belowFloor26);
assertEq("below-floor reel nonMasterCount === 3", belowReport.nonMasterCount, 3);
if (!belowReport.violations.find((v) => v.code === "kind_monoculture")) {
  fail("Below-floor reel (3 non-master in 26, floor=4) NOT flagged");
} else {
  pass("Below-floor reel (3 non-master, floor=4) → monoculture violation");
}

// Short reel (5 scenes) is exempt — floor is 0. All-master is fine.
const shortAllMaster = Array.from({ length: 5 }, (_, i) => ({
  sceneId: `s${i}`,
  composition: i === 4 ? "solo" : "solo",
  primaryKind: i === 4 ? "css_animation" : "master_video",
  ...(i === 4 ? { primaryAnimation: "stamp-reveal" } : {}),
}));
const shortReport = validateCompositionDiversity(shortAllMaster);
if (shortReport.violations.find((v) => v.code === "kind_monoculture")) {
  fail("5-scene reel flagged — should be exempt (floor returns 0)");
} else {
  pass("5-scene reel exempt from monoculture (floor returns 0)");
}

// ════════════════════════════════════════════════════════════════
// missing_broll_kind
// ════════════════════════════════════════════════════════════════

console.log("\n── missing_broll_kind rule ────────────────────────────────");

// Production-shape reel (only css_animation as non-master) →
// trips missing_broll_kind. css_animation does NOT count as
// b-roll.
const monoBrollViolation = monoReport.violations.find(
  (v) => v.code === "missing_broll_kind",
);
if (!monoBrollViolation) {
  fail("Production reel (no ai_*/stock_* primary) NOT flagged for missing_broll_kind");
} else {
  pass("Production reel (only master + 1 css_animation) flagged for missing_broll_kind");
  if (/ai_image|stock_image|ai_video|stock_video/.test(monoBrollViolation.message)) {
    pass("missing_broll_kind message names the four b-roll kinds");
  } else {
    fail("missing_broll_kind message doesn't name b-roll kinds");
  }
}

// Reel with at least one ai_image primary → no missing_broll_kind
// violation (even though it might still have other violations).
const oneAiImage = Array.from({ length: 10 }, (_, i) => ({
  sceneId: `s${i}`,
  composition: "solo",
  primaryKind: i === 4 ? "ai_image" : i === 9 ? "css_animation" : "master_video",
  ...(i === 9 ? { primaryAnimation: "stamp-reveal" } : {}),
}));
const oneAiReport = validateCompositionDiversity(oneAiImage);
if (oneAiReport.violations.find((v) => v.code === "missing_broll_kind")) {
  fail("Reel with 1 ai_image primary flagged for missing_broll_kind");
} else {
  pass("Reel with at least 1 ai_image primary → no missing_broll_kind violation");
}

// Each of the four b-roll kinds singly satisfies the rule.
for (const kind of ["ai_image", "stock_image", "ai_video", "stock_video"]) {
  const reel = Array.from({ length: 10 }, (_, i) => ({
    sceneId: `s${i}`,
    composition: "solo",
    primaryKind: i === 4 ? kind : i === 9 ? "css_animation" : "master_video",
    ...(i === 9 ? { primaryAnimation: "stamp-reveal" } : {}),
  }));
  const r = validateCompositionDiversity(reel);
  if (r.violations.find((v) => v.code === "missing_broll_kind")) {
    fail(`Reel with primaryKind=${kind} flagged for missing_broll_kind — should satisfy rule`);
  } else {
    pass(`primaryKind=${kind} satisfies the b-roll rule`);
  }
}

// css_animation alone does NOT satisfy the b-roll rule.
const cssOnly = Array.from({ length: 10 }, (_, i) => ({
  sceneId: `s${i}`,
  composition: "solo",
  primaryKind: i === 4 || i === 9 ? "css_animation" : "master_video",
  ...(i === 4 || i === 9 ? { primaryAnimation: "stamp-reveal" } : {}),
}));
const cssOnlyReport = validateCompositionDiversity(cssOnly);
if (!cssOnlyReport.violations.find((v) => v.code === "missing_broll_kind")) {
  fail("Reel with only css_animation as non-master NOT flagged — css_animation should not count as b-roll");
} else {
  pass("css_animation alone does NOT satisfy b-roll rule (correct: it's typographic, not b-roll)");
}

// Short reel exempt from missing_broll_kind.
const shortReportBroll = shortReport.violations.find(
  (v) => v.code === "missing_broll_kind",
);
if (shortReportBroll) {
  fail("5-scene reel flagged for missing_broll_kind — should be exempt");
} else {
  pass("5-scene reel exempt from missing_broll_kind");
}

// 6-scene reel is the boundary — IS subject to the rule.
const sixAllMaster = Array.from({ length: 6 }, (_, i) => ({
  sceneId: `s${i}`,
  composition: "solo",
  primaryKind: i === 5 ? "css_animation" : "master_video",
  ...(i === 5 ? { primaryAnimation: "stamp-reveal" } : {}),
}));
const sixReport = validateCompositionDiversity(sixAllMaster);
if (!sixReport.violations.find((v) => v.code === "missing_broll_kind")) {
  fail("6-scene all-master + css_animation reel NOT flagged for missing_broll_kind (boundary)");
} else {
  pass("6-scene reel (boundary) IS subject to missing_broll_kind rule");
}

// ════════════════════════════════════════════════════════════════
// Revision prompt includes the new violation codes
// ════════════════════════════════════════════════════════════════

console.log("\n── Revision prompt routes new codes ───────────────────────");

const monoRevText = buildDiversityRevisionPrompt(monoReport, monocultureReel);
if (typeof monoRevText !== "string" || monoRevText.length === 0) {
  fail("buildDiversityRevisionPrompt returned empty for production reel");
} else {
  if (/kind_monoculture/.test(monoRevText)) {
    pass("Revision prompt includes [kind_monoculture] code");
  } else {
    fail("Revision prompt missing [kind_monoculture] code");
  }
  if (/missing_broll_kind/.test(monoRevText)) {
    pass("Revision prompt includes [missing_broll_kind] code");
  } else {
    fail("Revision prompt missing [missing_broll_kind] code");
  }
  // Must include the floor mention so the AI knows the target.
  if (/floor.*4|4.*floor|floor for this reel length is 4/.test(monoRevText)) {
    pass("Revision prompt includes the explicit floor target (4)");
  } else {
    fail("Revision prompt doesn't include the explicit floor target");
  }
}

// ════════════════════════════════════════════════════════════════
// Empty plan defensive
// ════════════════════════════════════════════════════════════════

console.log("\n── Empty plan defensive ──────────────────────────────────");

const emptyReport = validateCompositionDiversity([]);
assertEq("empty plan kindCounts is {}", Object.keys(emptyReport.kindCounts).length, 0);
assertEq("empty plan nonMasterCount === 0", emptyReport.nonMasterCount, 0);
assertEq("empty plan totalScenes === 0", emptyReport.totalScenes, 0);
assertEq("empty plan violations.length === 0", emptyReport.violations.length, 0);

// ════════════════════════════════════════════════════════════════
// Composition planner prompt — kind guidance section
// ════════════════════════════════════════════════════════════════

console.log("\n── compositionPlannerPrompt.js kind guidance ─────────────");

const promptPath = join(repoRoot, "packages/shared/src/data/compositionPlannerPrompt.js");
const promptSrc = readFileSync(promptPath, "utf8");

if (!/When to pick which primary visual kind/.test(promptSrc)) {
  fail("Prompt missing 'When to pick which primary visual kind' section");
} else {
  pass("Prompt has 'When to pick which primary visual kind' section");
}
// Each kind must have an actionable description. stock_image and
// stock_video share an entry intentionally ("- stock_image /
// stock_video —") because they're the same editorial concept;
// regex permits either standalone or slash-separated form.
for (const kind of [
  "master_video",
  "ai_image",
  "ai_video",
  "stock_image",
  "stock_video",
  "css_animation",
]) {
  const re = new RegExp(`-\\s*${kind}\\s*[—/]|/\\s*${kind}\\s*—`);
  if (!re.test(promptSrc)) {
    fail(`Kind guidance for "${kind}" missing in prompt`);
  } else {
    pass(`Kind guidance for "${kind}" present in prompt`);
  }
}
// Hard-rule section.
if (!/Kind diversity rule/.test(promptSrc)) {
  fail("Prompt missing 'Kind diversity rule' hard-rule section");
} else {
  pass("Prompt has 'Kind diversity rule' hard-rule section");
}
if (!/AT LEAST one scene where[\s\S]{0,200}?ai_image/.test(promptSrc)) {
  fail("Hard rule doesn't spell out 'at least one ai_image / stock_image / ai_video / stock_video'");
} else {
  pass("Hard rule spells out the b-roll requirement");
}
if (!/ceil\(totalScenes \/ 7\)/.test(promptSrc)) {
  fail("Hard rule doesn't reference ceil(totalScenes / 7) floor");
} else {
  pass("Hard rule references the ceil(totalScenes / 7) floor formula");
}
// css_animation explicitly excluded from b-roll.
if (!/css_animation primaries DO NOT count|css_animation.*not b-roll/i.test(promptSrc)) {
  fail("Prompt doesn't tell AI that css_animation primaries don't count as b-roll");
} else {
  pass("Prompt explicitly excludes css_animation from b-roll count (matches validator)");
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(`All ${passes} v0.27.8 kind-diversity smoke tests passed.`);
  process.exit(0);
} else {
  console.error(`${failures} of ${passes + failures} test(s) failed.`);
  process.exit(1);
}
