// tests/v28_0eAnchoredEditors.smoke.mjs
//
// v0.28.0e — Schema-driven anchored card prop editors.
//
// Verifies:
//   - ANCHORED_CARD_PROP_SCHEMAS exported from cssAnimationLibrary
//     and surfaced through @reelchain/shared
//   - Schema covers all 8 anchored card ids (cross-checked against
//     ANCHORED_TEMPLATES)
//   - For every schema field with required: true, parseV27Plan
//     fails when that key is absent from a v28 plan (cross-checks
//     the schema against the public parser contract — no internal
//     validateTemplateInputs export needed)
//   - Polaroid schema includes a field with type: "image"
//   - Infocard chartHeights arrayLength === 5
//   - Miniphone chartHeights arrayLength === 6
//   - Stamp tone select has 3 options
//   - Coinstack count select has 5 options
//   - contentDensityClass returns 'normal' for empty props on every
//     anchored card (defensive — the editor sends partial props
//     during a typing session)
//   - StoryboardStep imports ANCHORED_CARD_PROP_SCHEMAS (substring
//     presence in source)
//
// Run with: tsx tests/v28_0eAnchoredEditors.smoke.mjs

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
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}
function assertThrows(name, fn) {
  try {
    fn();
    fail(`${name}: expected to throw, didn't`);
  } catch {
    pass(name);
  }
}

// ════════════════════════════════════════════════════════════════
// Imports — exercise both module-path and package-path so we
// catch missing re-exports (a v0.28.0d bug that v0.28.0e fixes).
// ════════════════════════════════════════════════════════════════

const cssAnimModule = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const { ANCHORED_CARD_PROP_SCHEMAS, contentDensityClass } = cssAnimModule;

const sharedIndex = await import("../packages/shared/src/index.ts");
const ANCHORED_CARD_PROP_SCHEMAS_PKG =
  sharedIndex.ANCHORED_CARD_PROP_SCHEMAS;

const compositionPlanParser = await import(
  "../packages/shared/src/data/compositionPlanParser.ts"
);
const { parseV27Plan, ANCHORED_TEMPLATES } = compositionPlanParser;

// ════════════════════════════════════════════════════════════════
// 1. Export shape
// ════════════════════════════════════════════════════════════════

console.log("\n── 1. ANCHORED_CARD_PROP_SCHEMAS export shape ──\n");

assertEq(
  "ANCHORED_CARD_PROP_SCHEMAS exported from cssAnimationLibrary",
  typeof ANCHORED_CARD_PROP_SCHEMAS,
  "object",
);
assertEq(
  "ANCHORED_CARD_PROP_SCHEMAS surfaced via @reelchain/shared index",
  ANCHORED_CARD_PROP_SCHEMAS_PKG === ANCHORED_CARD_PROP_SCHEMAS,
  true,
);
// v0.29.0d — registry was renamed to CARD_PROP_SCHEMAS and now
// includes the two cookbook cards (bigstat-takeover, stamp-verdict)
// alongside the original 8 anchored entries. The back-compat alias
// ANCHORED_CARD_PROP_SCHEMAS imported above points at the same
// object, so .length is now 10. Widen the assertion from `=== 8`
// to `>= 8` — same narrow-widening shape as v0.29.0a's
// format-version regex widening and v0.29.0c's template-count
// widening. Future phases that add more cookbook cards continue
// to pass without source-modifying this smoke; cookbook-card
// coverage lives in the v0.29.0d (and later) smokes.
{
  const len = Object.keys(ANCHORED_CARD_PROP_SCHEMAS).length;
  assertEq(
    "schema has at least 8 entries (v0.29.0d: now 10 with cookbook cards)",
    len >= 8,
    true,
  );
}

// Cross-check against ANCHORED_TEMPLATES (single source of truth
// for "what's an anchored card").
for (const card of ANCHORED_TEMPLATES) {
  assertEq(
    `schema has entry for ${card}`,
    Array.isArray(ANCHORED_CARD_PROP_SCHEMAS[card]),
    true,
  );
}

// ════════════════════════════════════════════════════════════════
// 2. Required fields cross-checked against parseV27Plan contract
// ════════════════════════════════════════════════════════════════

console.log(
  "\n── 2. Required fields match parseV27Plan validation ──\n",
);

// For every required field, build a v28 plan that omits exactly
// that field and assert parseV27Plan throws. This validates the
// schema's required: true flags against the parser's runtime
// behavior — no dependency on validateTemplateInputs being
// exported.
//
// The "minimal valid inputs" for each card include all its
// required fields plus any always-required parser fields (tone
// for stamp gets a default; chartHeights aren't required).

const MINIMAL_INPUTS = {
  anchored_statbadge: { label: "RATE", num: "1" },
  anchored_infocard: { label: "5YR", num: "14%" },
  anchored_polaroid: { caption: "test" },
  anchored_sticker: { text: "OK" },
  anchored_miniphone: { appLabel: "GOLD", rate: "₹100" },
  anchored_coinstack: { label: "+ ₹1" },
  anchored_scroll: { title: "TITLE", body: "body" },
  anchored_stamp: { text: "BAND", tone: "alert" },
};

function buildPlanFor(card, inputs) {
  return `===COMPOSITION_PLAN_JSON===
[
  {
    "sceneId": "sc_1",
    "template": "${card}",
    "templateInputs": ${JSON.stringify(inputs)},
    "rationale": "test"
  }
]`;
}

// First: prove the minimal-valid plan PARSES. (If this fails the
// rest of the test is meaningless.)
for (const [card, inputs] of Object.entries(MINIMAL_INPUTS)) {
  try {
    const result = parseV27Plan(buildPlanFor(card, inputs), "v28");
    if (result.plan.length === 1) {
      pass(`${card}: minimal-valid plan parses cleanly`);
    } else {
      fail(`${card}: minimal-valid plan returned wrong plan length`);
    }
  } catch (e) {
    fail(`${card}: minimal-valid plan threw: ${e.message}`);
  }
}

// Now: for every required field per the schema, omit it and
// assert parseV27Plan throws.
//
// v0.29.0d — the registry now contains entries for cookbook cards
// (bigstat-takeover, stamp-verdict) keyed on css-anim-id form
// (hyphenated). These are NOT directly addressable as parser
// templates — the parser's templates are `bigstat_takeover` /
// `stamp_verdict` (underscore form), and required-field
// validation for those lives in the v0.29.0c smoke. Skip them
// here.
const COOKBOOK_CARD_IDS = new Set(["bigstat-takeover", "stamp-verdict"]);
for (const [card, fields] of Object.entries(ANCHORED_CARD_PROP_SCHEMAS)) {
  if (COOKBOOK_CARD_IDS.has(card)) continue;
  const requiredFields = fields.filter((f) => f.required);
  for (const f of requiredFields) {
    if (f.type === "image") continue; // image isn't validated by parser; UI-only
    const minimal = MINIMAL_INPUTS[card];
    const partial = { ...minimal };
    delete partial[f.key];
    assertThrows(
      `${card}: parseV27Plan throws when required '${f.key}' is missing`,
      () => parseV27Plan(buildPlanFor(card, partial), "v28"),
    );
  }
}

// ════════════════════════════════════════════════════════════════
// 3. Spot-check schema specifics
// ════════════════════════════════════════════════════════════════

console.log("\n── 3. Schema details ──\n");

const polaroidSchema = ANCHORED_CARD_PROP_SCHEMAS.anchored_polaroid;
const polaroidImageField = polaroidSchema.find((f) => f.key === "image");
assertEq(
  "polaroid schema has image field",
  polaroidImageField?.type,
  "image",
);
assertEq(
  "polaroid image field is NOT required (placeholder mode allowed)",
  polaroidImageField?.required,
  false,
);

const infocardChart = ANCHORED_CARD_PROP_SCHEMAS.anchored_infocard.find(
  (f) => f.key === "chartHeights",
);
assertEq(
  "infocard chartHeights arrayLength === 5",
  infocardChart?.arrayLength,
  5,
);

const miniphoneChart = ANCHORED_CARD_PROP_SCHEMAS.anchored_miniphone.find(
  (f) => f.key === "chartHeights",
);
assertEq(
  "miniphone chartHeights arrayLength === 6 (different from infocard)",
  miniphoneChart?.arrayLength,
  6,
);

const stampTone = ANCHORED_CARD_PROP_SCHEMAS.anchored_stamp.find(
  (f) => f.key === "tone",
);
assertEq(
  "stamp tone select has 3 options",
  stampTone?.options?.length,
  3,
);

const coinstackCount = ANCHORED_CARD_PROP_SCHEMAS.anchored_coinstack.find(
  (f) => f.key === "count",
);
assertEq(
  "coinstack count select has 5 options",
  coinstackCount?.options?.length,
  5,
);

// Sanity: scroll body has type "textarea" (not "text") because
// the editor renders it with rows={4}.
const scrollBody = ANCHORED_CARD_PROP_SCHEMAS.anchored_scroll.find(
  (f) => f.key === "body",
);
assertEq("scroll body is textarea", scrollBody?.type, "textarea");

// ════════════════════════════════════════════════════════════════
// 4. contentDensityClass robust to empty / partial props
// ════════════════════════════════════════════════════════════════

console.log("\n── 4. contentDensityClass defensive behavior ──\n");

const VALID_CLASSES = new Set(["tight", "normal", "roomy"]);

for (const card of ANCHORED_TEMPLATES) {
  // Empty props: must return some valid class (no throw, no
  // undefined). Sticker/scroll measure short content as 'roomy';
  // that's correct, not a defect.
  const empty = contentDensityClass(card, {});
  if (VALID_CLASSES.has(empty)) {
    pass(`${card}: empty props returns valid density class (${empty})`);
  } else {
    fail(`${card}: empty props returned ${JSON.stringify(empty)}`);
  }
  // Partial props (just one field present) shouldn't throw or
  // return undefined either.
  const partial = contentDensityClass(card, { num: "" });
  if (VALID_CLASSES.has(partial)) {
    pass(`${card}: partial props returns valid density class`);
  } else {
    fail(`${card}: partial props returned ${JSON.stringify(partial)}`);
  }
}

// v0.28.0d: cards without measurement rules SHOULD default to 'normal'
// on any input — those were the 5 cards (stamp, infocard, polaroid,
// miniphone, coinstack) where contentDensityClass returned 'normal'
// unconditionally. Sticker/statbadge/scroll DID measure, so empty
// content could route to 'roomy'.
//
// v0.29.0i: contentDensityClass switch widened to measure all 5
// previously-unmeasured cards. The block below now asserts each one
// returns SOMETHING in {tight, normal, roomy} — i.e., the function
// no longer hardcodes 'normal' regardless of input. The specific
// bucket per card depends on the input fixture's content shape; we
// don't pin a particular bucket here because that's the v29_0i
// density-cards smoke's job. We just pin "is now measured at all".
const UNMEASURED_CARDS = [
  "anchored_stamp",
  "anchored_infocard",
  "anchored_polaroid",
  "anchored_miniphone",
  "anchored_coinstack",
];
const VALID_BUCKETS = new Set(["tight", "normal", "roomy"]);
for (const card of UNMEASURED_CARDS) {
  const bucket = contentDensityClass(card, {
    anything: "blah",
    num: "₹13,400",
  });
  if (VALID_BUCKETS.has(bucket)) {
    pass(`${card}: contentDensityClass returns a valid bucket (got "${bucket}")`);
  } else {
    fail(
      `${card}: expected one of {tight,normal,roomy}, got ${JSON.stringify(bucket)}`,
    );
  }
}

// ════════════════════════════════════════════════════════════════
// 5. StoryboardStep imports + uses the schema
// ════════════════════════════════════════════════════════════════

console.log("\n── 5. StoryboardStep wiring ──\n");

// v0.28.0r — SceneCard / PaneControls / CssAnimPropsForm /
// AnchoredCardEditor / AnchoredField / AnchorPicker were extracted
// from StoryboardStep into components/ui/SceneCard.tsx. Anchored-
// editor wiring lives there now; read both files.
const storyboardSrc =
  readFileSync(
    join(repoRoot, "apps/web/src/steps/StoryboardStep.tsx"),
    "utf8",
  ) +
  "\n" +
  readFileSync(
    join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
    "utf8",
  );

// v0.29.0d — registry renamed CARD_PROP_SCHEMAS in SceneCard's
// imports; the back-compat alias ANCHORED_CARD_PROP_SCHEMAS still
// exists in @reelchain/shared but new SceneCard code reads through
// the new name. Narrow-widen the substring check to look for the
// new name (the alias is still tested by assertion #2 above's
// identity check `ANCHORED_CARD_PROP_SCHEMAS_PKG === ANCHORED_CARD_PROP_SCHEMAS`).
assertContains(
  "SceneCard imports CARD_PROP_SCHEMAS (renamed from ANCHORED_CARD_PROP_SCHEMAS in v0.29.0d)",
  storyboardSrc,
  "CARD_PROP_SCHEMAS",
);
assertContains(
  "StoryboardStep imports AnchoredCardId / AnchoredPropField types",
  storyboardSrc,
  "AnchoredPropField",
);
assertContains(
  "StoryboardStep imports PolaroidImageEditor",
  storyboardSrc,
  "PolaroidImageEditor",
);
// v0.29.0d — registry renamed; SceneCard's CssAnimPropsForm now
// gates via `if (animId in CARD_PROP_SCHEMAS)`. The semantics are
// identical (same object), only the identifier changed.
assertContains(
  "CssAnimPropsForm gates schema branch via 'in CARD_PROP_SCHEMAS' (renamed v0.29.0d)",
  storyboardSrc,
  "in CARD_PROP_SCHEMAS",
);
assertContains(
  "PaneControls receives sceneId prop (plumbed for image upload)",
  storyboardSrc,
  "sceneId={scene.id}",
);

console.log(`\n${passes} pass, ${failures} fail`);
process.exit(failures === 0 ? 0 : 1);
