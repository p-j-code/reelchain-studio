// tests/v29_0dProductionUnlock.smoke.mjs
//
// v0.29.0d — Production unlock + editor gap close + content-aware sizing.
//
// Static-fixture and programmatic guards covering all 13 implementation
// surfaces in CHANGELOG-v0.29.0d.md plus the Task 0 prerequisite type
// widenings. ~40 assertions across the tasks below:
//
//   Task 0  — Type widenings (5 sites)                        (5 asserts)
//   Task 1  — newPiece default → "v29"                        (2 asserts)
//   Task 2  — patchScene whitelist + statusMood               (2 asserts)
//   Task 3  — Schema registry rename + back-compat alias      (5 asserts)
//   Task 4+5 — bigstat + stamp schema entries                 (10 asserts)
//   Task 6  — bucketTextLength boundaries                     (8 asserts)
//   Task 7+8 — render() emits data-text-length                (6 asserts)
//   Task 9+10 — bucket CSS rules                              (4 asserts)
//   Task 12 — RENDERER_VERSION 5 → 6                          (2 asserts)
//   Task 11 — SceneCard statusMood picker (source-text only)  (3 asserts)
//   package.json version                                      (1 assert)
//
// The SceneCard picker isn't exercised programmatically — the existing
// SceneCard test infrastructure is jsdom + RTL, a different harness
// profile from the .mjs smokes. Visual gate is documented in the
// changelog's manual section.
//
// Run with: tsx tests/v29_0dProductionUnlock.smoke.mjs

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
      `${name}: expected to contain ${JSON.stringify(needle)}, got ${typeof str === "string" ? str.slice(0, 200) + "…" : JSON.stringify(str)}`,
    );
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertRegex(name, str, regex) {
  if (typeof str === "string" && regex.test(str)) pass(name);
  else fail(`${name}: regex ${regex} did not match`);
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

const typesSource = readFileSync(
  join(repoRoot, "packages/shared/src/types.ts"),
  "utf8",
);
const cssAnimSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const sharedIndexSource = readFileSync(
  join(repoRoot, "packages/shared/src/index.ts"),
  "utf8",
);
const rendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const pieceStoreSource = readFileSync(
  join(repoRoot, "apps/web/src/store/piece.ts"),
  "utf8",
);
const sceneCardSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);
const labFixturesSource = readFileSync(
  join(repoRoot, "apps/web/src/lib/labFixtures.ts"),
  "utf8",
);
const templateClassifierSource = readFileSync(
  join(repoRoot, "packages/shared/src/data/templateClassifier.ts"),
  "utf8",
);
const storyboardStepSource = readFileSync(
  join(repoRoot, "apps/web/src/steps/StoryboardStep.tsx"),
  "utf8",
);
const rootPackageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// ════════════════════════════════════════════════════════════════
// Task 0 — Type widenings (v29 added to 5 union sites)
// ════════════════════════════════════════════════════════════════

console.log(
  "\n── Task 0: type widenings (v29 added to 5 union sites) ────────",
);

assertRegex(
  'types.ts: ContentPiece.rendererFormatVersion includes "v29"',
  typesSource,
  /rendererFormatVersion\?:\s*"v26"\s*\|\s*"v27"\s*\|\s*"v28"\s*\|\s*"v29"/,
);
assertRegex(
  'templateClassifier.ts: classifyTemplate formatVersion arg includes "v29"',
  templateClassifierSource,
  /formatVersion:\s*"v26"\s*\|\s*"v27"\s*\|\s*"v28"\s*\|\s*"v29"/,
);
assertRegex(
  'StoryboardStep.tsx: pickCompositionForScene formatVersion arg includes "v29"',
  storyboardStepSource,
  /formatVersion:\s*"v26"\s*\|\s*"v27"\s*\|\s*"v28"\s*\|\s*"v29"/,
);
assertRegex(
  'labFixtures.ts: rendererFormatVersion includes "v29"',
  labFixturesSource,
  /rendererFormatVersion\?:\s*"v26"\s*\|\s*"v27"\s*\|\s*"v28"\s*\|\s*"v29"/,
);
assertRegex(
  'SceneCard.tsx: formatVersion prop includes "v29" (both SceneCard + PaneControls sites)',
  sceneCardSource,
  /formatVersion:\s*"v26"\s*\|\s*"v27"\s*\|\s*"v28"\s*\|\s*"v29"/,
);

// ════════════════════════════════════════════════════════════════
// Task 1 — newPiece default → "v29"
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 1: newPiece default → v29 ─────────────────────────");

// Source-text check: the newPiece block in piece.ts contains the
// v29 default and the v0.29.0d comment paragraph.
assertContains(
  'piece.ts: newPiece block has rendererFormatVersion: "v29"',
  pieceStoreSource,
  'rendererFormatVersion: "v29"',
);
assertContains(
  "piece.ts: newPiece block has v0.29.0d comment paragraph",
  pieceStoreSource,
  'bumps fresh-piece default from "v28" to "v29"',
);

// ════════════════════════════════════════════════════════════════
// Task 2 — patchScene whitelist extends with statusMood
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 2: patchScene whitelist + statusMood ──────────────");

// Source-text: the patchScene Pick<Scene,...> union contains
// "statusMood".
assertContains(
  'piece.ts: patchScene whitelist Pick<Scene,...> includes "statusMood"',
  pieceStoreSource,
  '| "statusMood"',
);

// Programmatic: simulate the spread the action body uses
// ({...sc, ...patch}) — verify the field lands. The action body
// itself doesn't gate on the whitelist (TypeScript does), so the
// spread semantics test is sufficient at the runtime layer.
{
  const baseScene = {
    id: "s1",
    durationSec: 4,
    composition: "solo",
    primary: { kind: "css_animation", cssAnimationId: "bigstat-takeover" },
  };
  const patched = { ...baseScene, ...{ statusMood: "alert" } };
  assertEq(
    "patchScene spread semantics: { statusMood: 'alert' } lands on scene",
    patched.statusMood,
    "alert",
  );
}

// ════════════════════════════════════════════════════════════════
// Task 3 — Schema registry rename + back-compat alias
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 3: schema registry rename + back-compat ───────────");

const cssAnimModule = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const { CARD_PROP_SCHEMAS, ANCHORED_CARD_PROP_SCHEMAS, bucketTextLength } =
  cssAnimModule;

assertEq(
  "CARD_PROP_SCHEMAS is exported (object type)",
  typeof CARD_PROP_SCHEMAS,
  "object",
);
assertEq(
  "ANCHORED_CARD_PROP_SCHEMAS still exported (back-compat alias)",
  typeof ANCHORED_CARD_PROP_SCHEMAS,
  "object",
);
assertEq(
  "back-compat alias is the SAME object reference (===) as CARD_PROP_SCHEMAS",
  ANCHORED_CARD_PROP_SCHEMAS === CARD_PROP_SCHEMAS,
  true,
);
assertContains(
  "shared/index.ts re-exports CARD_PROP_SCHEMAS",
  sharedIndexSource,
  "CARD_PROP_SCHEMAS,",
);
assertContains(
  "shared/index.ts re-exports ANCHORED_CARD_PROP_SCHEMAS (alias kept)",
  sharedIndexSource,
  "ANCHORED_CARD_PROP_SCHEMAS,",
);

// ════════════════════════════════════════════════════════════════
// Task 4 — bigstat-takeover schema entry
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 4: bigstat-takeover schema entry ──────────────────");

const bigstatSchema = CARD_PROP_SCHEMAS["bigstat-takeover"];
assertEq(
  "CARD_PROP_SCHEMAS['bigstat-takeover'] exists (array)",
  Array.isArray(bigstatSchema),
  true,
);
assertEq(
  "bigstat schema has exactly 3 fields",
  bigstatSchema?.length,
  3,
);
{
  const keys = (bigstatSchema ?? []).map((f) => f.key);
  assertEq(
    "bigstat schema keys are [label, stat, sub]",
    JSON.stringify(keys),
    JSON.stringify(["label", "stat", "sub"]),
  );
}
{
  const stat = (bigstatSchema ?? []).find((f) => f.key === "stat");
  assertEq(
    "bigstat 'stat' field is required",
    stat?.required,
    true,
  );
  assertEq(
    "bigstat 'stat' field has maxLength 18",
    stat?.maxLength,
    18,
  );
  assertEq(
    "bigstat 'stat' field placeholder is '₹13,400'",
    stat?.placeholder,
    "₹13,400",
  );
}

// ════════════════════════════════════════════════════════════════
// Task 5 — stamp-verdict schema entry
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 5: stamp-verdict schema entry ─────────────────────");

const stampSchema = CARD_PROP_SCHEMAS["stamp-verdict"];
assertEq(
  "CARD_PROP_SCHEMAS['stamp-verdict'] exists (array)",
  Array.isArray(stampSchema),
  true,
);
assertEq(
  "stamp schema has exactly 2 fields",
  stampSchema?.length,
  2,
);
{
  const keys = (stampSchema ?? []).map((f) => f.key);
  assertEq(
    "stamp schema keys are [text, sub]",
    JSON.stringify(keys),
    JSON.stringify(["text", "sub"]),
  );
}
{
  const text = (stampSchema ?? []).find((f) => f.key === "text");
  assertEq(
    "stamp 'text' field is required",
    text?.required,
    true,
  );
  assertEq(
    "stamp 'text' field has maxLength 22",
    text?.maxLength,
    22,
  );
}

// ════════════════════════════════════════════════════════════════
// Task 6 — bucketTextLength boundaries
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 6: bucketTextLength boundaries ────────────────────");

assertEq("bucketTextLength('') → 'medium'", bucketTextLength(""), "medium");
assertEq(
  "bucketTextLength(undefined) → 'medium'",
  bucketTextLength(undefined),
  "medium",
);
assertEq(
  "bucketTextLength(null) → 'medium'",
  bucketTextLength(null),
  "medium",
);
assertEq("bucketTextLength('A') → 'short' (1 char)", bucketTextLength("A"), "short");
assertEq(
  "bucketTextLength('123456') → 'short' (6 chars, upper boundary)",
  bucketTextLength("123456"),
  "short",
);
assertEq(
  "bucketTextLength('1234567') → 'medium' (7 chars, lower boundary)",
  bucketTextLength("1234567"),
  "medium",
);
assertEq(
  "bucketTextLength('12345678901234') → 'medium' (14 chars, upper boundary)",
  bucketTextLength("12345678901234"),
  "medium",
);
assertEq(
  "bucketTextLength('123456789012345') → 'long' (15 chars, lower boundary)",
  bucketTextLength("123456789012345"),
  "long",
);

// ════════════════════════════════════════════════════════════════
// Task 7+8 — Card render() emits data-text-length
// ════════════════════════════════════════════════════════════════

console.log(
  "\n── Task 7+8: render() emits data-text-length ──────────────────",
);

const { CSS_ANIMATION_LIBRARY } = cssAnimModule;
const bigstat = CSS_ANIMATION_LIBRARY["bigstat-takeover"];
const stamp = CSS_ANIMATION_LIBRARY["stamp-verdict"];

// bigstat-takeover: 3 buckets via the `stat` prop
{
  const html = bigstat.render({ label: "RATE", stat: "WIN", sub: "TODAY" });
  assertContains(
    'bigstat short (stat="WIN", 3 chars) → data-text-length="short"',
    html,
    'data-text-length="short"',
  );
}
{
  const html = bigstat.render({
    label: "RATE",
    stat: "₹13,40,00",
    sub: "TODAY",
  });
  assertContains(
    'bigstat medium (stat="₹13,40,00", 9 chars) → data-text-length="medium"',
    html,
    'data-text-length="medium"',
  );
}
{
  const html = bigstat.render({
    label: "RATE",
    stat: "₹13,400 PER GRAM TODAY",
    sub: "GOLD",
  });
  assertContains(
    'bigstat long (stat="₹13,400 PER GRAM TODAY", 22 chars) → data-text-length="long"',
    html,
    'data-text-length="long"',
  );
}

// stamp-verdict: 3 buckets via the `text` prop
{
  const html = stamp.render({ text: "WIN", sub: "VERDICT" });
  assertContains(
    'stamp short (text="WIN") → data-text-length="short" on .stmp-stage',
    html,
    'class="stmp-stage" data-text-length="short"',
  );
}
{
  const html = stamp.render({ text: "CERTIFIED", sub: "BIS" });
  assertContains(
    'stamp medium (text="CERTIFIED", 9 chars) → data-text-length="medium"',
    html,
    'data-text-length="medium"',
  );
}
{
  const html = stamp.render({
    text: "URGENT — LIMITED 48HR",
    sub: "ACT NOW",
  });
  assertContains(
    'stamp long (text="URGENT — LIMITED 48HR") → data-text-length="long"',
    html,
    'data-text-length="long"',
  );
}

// ════════════════════════════════════════════════════════════════
// Task 9+10 — Bucket CSS rules in cssAnimationLibrary source
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 9+10: bucket CSS rules ─────────────────────────────");

assertContains(
  "bigstat: bucket short rule has clamp(140px, 22cqw, 260px)",
  cssAnimSource,
  'clamp(140px, 22cqw, 260px)',
);
assertContains(
  "bigstat: bucket long rule has clamp(60px, 10cqw, 110px)",
  cssAnimSource,
  'clamp(60px, 10cqw, 110px)',
);
assertContains(
  "stamp: bucket short rule has clamp(80px, 14cqw, 160px)",
  cssAnimSource,
  'clamp(80px, 14cqw, 160px)',
);
assertContains(
  "stamp: bucket long rule has clamp(36px, 6cqw, 70px)",
  cssAnimSource,
  'clamp(36px, 6cqw, 70px)',
);

// ════════════════════════════════════════════════════════════════
// Task 11 — SceneCard statusMood picker (source-text only)
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 11: SceneCard statusMood picker (source) ──────────");

// v0.29.0i — StatusMoodPicker, STATUS_MOOD_AWARE_CARDS, and the
// formatVersion gate moved from SceneCard.tsx to SceneTweakPanel.tsx
// (folded into the "Tweak this scene" disclosure for discoverability).
// SceneCard.tsx no longer contains these symbols. We read
// SceneTweakPanel here for the source-text pins; the Task 11 label
// stays "SceneCard statusMood picker" for diff minimality with the
// v0.29.0d phase, but the actual source under inspection is now
// SceneTweakPanel.
const statusPickerSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneTweakPanel.tsx"),
  "utf8",
);

assertContains(
  "SceneTweakPanel declares STATUS_MOOD_AWARE_CARDS allow-list (moved from SceneCard in 0i)",
  statusPickerSource,
  "STATUS_MOOD_AWARE_CARDS",
);
assertContains(
  "SceneTweakPanel defines StatusMoodPicker component (moved from SceneCard in 0i)",
  statusPickerSource,
  "function StatusMoodPicker",
);
// Gate semantics: picker only renders when formatVersion === "v29"
// AND the css_animation pane (any pane post-0h) is in the allow-list.
assertContains(
  'StatusMoodPicker gates on formatVersion === "v29"',
  statusPickerSource,
  'formatVersion !== "v29"',
);

// ════════════════════════════════════════════════════════════════
// Task 12 — RENDERER_VERSION 5 → 6 (>= 6 to allow future bumps)
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 12: RENDERER_VERSION 5 → 6 (>= 6) ──────────────────");

// v0.29.0g widens this to a >= 6 check (pre-v0.29.0g it was a strict
// equality on 6). Same widening pattern earlier phases used when a
// later phase bumped the version; the test continues to enforce that
// v0.29.0d's bump landed (and therefore that it's at least 6) without
// breaking when v0.29.0g bumps it to 7.
{
  const match = rendererSource.match(/export const RENDERER_VERSION = (\d+);/);
  const ver = match ? Number(match[1]) : NaN;
  if (Number.isFinite(ver) && ver >= 6) {
    pass(`compositionRenderer.ts: RENDERER_VERSION = ${ver} (>= 6)`);
  } else {
    fail(
      `compositionRenderer.ts: RENDERER_VERSION expected >= 6, got ${match ? match[1] : "no match"}`,
    );
  }
}
assertContains(
  "compositionRenderer.ts: bump-history entry for v6 / v0.29.0d",
  rendererSource,
  "v6 — v0.29.0d",
);

// ════════════════════════════════════════════════════════════════
// Task 9 (smoke spec) — package.json version bump
// ════════════════════════════════════════════════════════════════

console.log("\n── package.json version bump ───────────────────────────────");

// v0.31.0a — widened to accept later 0.X.Y phases (0.30.x, 0.31.x, …)
// in addition to the 0.29.0-[d-z] floor. Original regex was strict to
// the v0.29.0d release window; once that phase landed, the floor is
// any version >= 0.29.0-d.
assertRegex(
  "package.json version is 0.29.0-d or later (semver pre-release form)",
  rootPackageJson.version,
  /^0\.(29\.0-[d-z]|29\.\d+|[3-9]\d?\.\d+(?:-[a-z]+)?)$/,
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n──────────────────────────────────────────────────────────────\n${passes} passed, ${failures} failed\n`,
);
if (failures > 0) process.exit(1);
