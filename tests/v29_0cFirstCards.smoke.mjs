// tests/v29_0cFirstCards.smoke.mjs
//
// v0.29.0c — First cookbook cards land in v29.
//
// Static-fixture and programmatic guards covering the seven
// implementation surfaces in CHANGELOG-v0.29.0c.md:
//
//   1. Type changes — Scene.statusMood, ExpandedSceneFields,
//      formatVersions array literal, two new SceneTemplateName
//      literals, TemplateInputs.statusMood.
//   2. Renderer — RENDERER_VERSION === 5 + bump-history entry,
//      data-status-mood emission gated correctly (v29 only,
//      "alert"/"success" only).
//   3. Parser — statusMood lift on v29 + warn-and-strip on
//      v26/v27/v28.
//   4. Cards — bigstat-takeover and stamp-verdict registered,
//      both gated to formatVersions: ["v29"], CSS references
//      the v0.29.0a/b cascade tokens.
//   5. Templates — bigstat_takeover and stamp_verdict registered,
//      expandToScene returns the right card id.
//   6. Planner — # Cookbook patterns block in v29 prompt body,
//      both templates named, statusMood examples present.
//   7. package.json on 0.29.0-c or later.
//
// Run with: tsx tests/v29_0cFirstCards.smoke.mjs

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
const renderTypesSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/renderTypes.ts"),
  "utf8",
);
const sceneTemplatesSource = readFileSync(
  join(repoRoot, "packages/shared/src/data/sceneTemplates.ts"),
  "utf8",
);
const cssAnimSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const rendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const parserSource = readFileSync(
  join(repoRoot, "packages/shared/src/data/compositionPlanParser.ts"),
  "utf8",
);
const plannerSource = readFileSync(
  join(repoRoot, "packages/shared/src/data/compositionPlannerPrompt.js"),
  "utf8",
);
const rootPackageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// ════════════════════════════════════════════════════════════════
// Task 1 — Type changes
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 1: type changes ─────────────────────────────────────");

assertContains(
  "types.ts: Scene declares statusMood field",
  typesSource,
  'statusMood?: "gold" | "alert" | "success"',
);
assertContains(
  "sceneTemplates.ts: ExpandedSceneFields includes 'statusMood'",
  sceneTemplatesSource,
  '| "statusMood"',
);
assertRegex(
  "renderTypes.ts: formatVersions array literal includes \"v29\"",
  renderTypesSource,
  /formatVersions\?:\s*ReadonlyArray<\s*"v26"\s*\|\s*"v27"\s*\|\s*"v28"\s*\|\s*"v29"\s*>/,
);
assertContains(
  "sceneTemplates.ts: SceneTemplateName includes 'bigstat_takeover'",
  sceneTemplatesSource,
  '| "bigstat_takeover"',
);
assertContains(
  "sceneTemplates.ts: SceneTemplateName includes 'stamp_verdict'",
  sceneTemplatesSource,
  '| "stamp_verdict"',
);
assertContains(
  "sceneTemplates.ts: TemplateInputs declares statusMood",
  sceneTemplatesSource,
  'statusMood?: "gold" | "alert" | "success"',
);

// ════════════════════════════════════════════════════════════════
// Task 2 — Renderer: RENDERER_VERSION + data-status-mood
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 2: renderer ─────────────────────────────────────────");

// v0.29.0d — RENDERER_VERSION bumped 5 → 6. The v5 bump-history
// comment block stays in place (history is append-only); only the
// active constant value moved. Narrow-widen the pin to ">= 5" so
// this smoke continues to gate the renderer-marker mechanism's
// presence without locking the active version. Active-version
// coverage moves to the v0.29.0d smoke. Same shape as v0.29.0a's
// format-version regex widening.
//
// v0.31.0h — widened from the enum regex (5|6|7|8|9) to an
// open-ended digit regex \d+. The enum form needed an edit every
// time the version bumped (it was last refreshed for v9 in v0.30
// Phase 4b but missed v10 in v0.31.0g and v11 here). The \d+ regex
// is forward-compatible — any future bump is accepted as long as
// the constant stays a positive integer. The independent
// programmatic check below (`RENDERER_VERSION >= 5`) still pins
// the >= 5 floor. Same widening pattern v0.31.0g applied to its
// own 5 prior-phase smokes (see CHANGELOG-v0.31.0-h §"Existing
// smoke widening").
assertRegex(
  "compositionRenderer.ts: RENDERER_VERSION is at least 5 (declared as a digit, value-floored programmatically below)",
  rendererSource,
  /export const RENDERER_VERSION = \d+;/,
);
assertContains(
  "compositionRenderer.ts: bump-history entry for v5 / v0.29.0c",
  rendererSource,
  "v5 — v0.29.0c",
);
assertContains(
  "compositionRenderer.ts: emits dataStatusMoodAttr on scene root",
  rendererSource,
  "dataStatusMoodAttr",
);
assertContains(
  "compositionRenderer.ts: data-status-mood gated on v29 + alert/success",
  rendererSource,
  'isV29 && (scene.statusMood === "alert" || scene.statusMood === "success")',
);

// ────── Programmatic render check ──────
const rendererModule = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);
const { RENDERER_VERSION, renderSceneHtml } = rendererModule;
// v0.29.0d — see source-text widening note above. Programmatic
// gate is "at least 5"; the v0.29.0d smoke pins the active value.
assertEq(
  "RENDERER_VERSION exports as at least 5 (v0.29.0d bumped to 6)",
  RENDERER_VERSION >= 5,
  true,
);

// renderSceneHtml signature: (scene, context, index)
function tinyContext(fv) {
  return {
    rendererFormatVersion: fv,
    style: { id: "brutalist", fonts: { display: "Anton", body: "Manrope" } },
    theme: {
      id: "gold-on-ink",
      ink: "#111",
      bone: "#f4ede4",
      accent: "#e8b41b",
      accentDeep: "#b8860b",
      accentGlow: "#ffd96b",
    },
    displayFontId: "Anton",
    bodyFontId: "Manrope",
  };
}
function tinyScene(extra = {}) {
  return {
    id: "s1",
    durationSec: 4,
    composition: "solo",
    primary: { kind: "master_video" },
    ...extra,
  };
}

// 2.A — v29 + statusMood "alert" → emits data-status-mood="alert"
{
  const html = renderSceneHtml(
    tinyScene({ statusMood: "alert" }),
    tinyContext("v29"),
    0,
  );
  assertContains(
    "v29 + statusMood=alert → renderer emits data-status-mood=\"alert\"",
    html,
    'data-status-mood="alert"',
  );
}

// 2.B — v29 + statusMood "success" → emits data-status-mood="success"
{
  const html = renderSceneHtml(
    tinyScene({ statusMood: "success" }),
    tinyContext("v29"),
    0,
  );
  assertContains(
    "v29 + statusMood=success → renderer emits data-status-mood=\"success\"",
    html,
    'data-status-mood="success"',
  );
}

// 2.C — v29 + statusMood "gold" → NO attribute (gold is base treatment)
{
  const html = renderSceneHtml(
    tinyScene({ statusMood: "gold" }),
    tinyContext("v29"),
    0,
  );
  assertNotContains(
    "v29 + statusMood=gold → renderer does NOT emit data-status-mood (gold is base)",
    html,
    "data-status-mood",
  );
}

// 2.D — v29 + statusMood undefined → NO attribute
{
  const html = renderSceneHtml(tinyScene(), tinyContext("v29"), 0);
  assertNotContains(
    "v29 + statusMood undefined → renderer does NOT emit data-status-mood",
    html,
    "data-status-mood",
  );
}

// 2.E — v28 + statusMood "alert" → NO attribute (v29-only emission;
//       byte-identical contract for v28)
{
  const html = renderSceneHtml(
    tinyScene({ statusMood: "alert" }),
    tinyContext("v28"),
    0,
  );
  assertNotContains(
    "v28 + statusMood=alert → renderer does NOT emit data-status-mood (v29-only)",
    html,
    "data-status-mood",
  );
}

// 2.F — v26 + statusMood "alert" → NO attribute (byte-identical
//       contract for v26)
{
  const html = renderSceneHtml(
    tinyScene({ statusMood: "alert" }),
    tinyContext("v26"),
    0,
  );
  assertNotContains(
    "v26 + statusMood=alert → renderer does NOT emit data-status-mood",
    html,
    "data-status-mood",
  );
}

// ════════════════════════════════════════════════════════════════
// Task 3 — Parser: statusMood lift
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 3: parser statusMood lift ──────────────────────────");

const parserModule = await import(
  "../packages/shared/src/data/compositionPlanParser.ts"
);
const { parseV27Plan } = parserModule;

// 3.A — v29 + valid statusMood → lifted to scene-level
{
  const planJson = JSON.stringify([
    {
      sceneId: "s1",
      template: "bigstat_takeover",
      templateInputs: {
        label: "— RATE —",
        num: "₹13,400",
        sub: "PER GRAM",
        statusMood: "alert",
      },
      rationale: "test",
    },
  ]);
  const result = parseV27Plan(
    `===COMPOSITION_PLAN_JSON===\n${planJson}`,
    "v29",
  );
  const entry = result.plan?.[0];
  assertEq(
    "v29 parse: statusMood lifted to entry.statusMood",
    entry?.statusMood,
    "alert",
  );
}

// 3.B — v29 + bogus statusMood → drop with warning
{
  const planJson = JSON.stringify([
    {
      sceneId: "s1",
      template: "bigstat_takeover",
      templateInputs: { num: "₹100", statusMood: "BLUE" },
    },
  ]);
  const result = parseV27Plan(
    `===COMPOSITION_PLAN_JSON===\n${planJson}`,
    "v29",
  );
  assertEq(
    "v29 parse: bogus statusMood dropped (entry.statusMood undefined)",
    result.plan?.[0]?.statusMood,
    undefined,
  );
  const sawWarning = (result.warnings ?? []).some((w) =>
    /statusMood.*"BLUE"/.test(w),
  );
  if (sawWarning) {
    pass("v29 parse: bogus statusMood produces a warning");
  } else {
    fail(
      `v29 parse: expected warning matching /statusMood.*"BLUE"/, got ${JSON.stringify(result.warnings)}`,
    );
  }
}

// 3.C — v28 + statusMood → strip with warning, NOT applied
{
  const planJson = JSON.stringify([
    {
      sceneId: "s1",
      template: "hero_statement",
      templateInputs: { hero: "₹100", statusMood: "alert" },
    },
  ]);
  const result = parseV27Plan(
    `===COMPOSITION_PLAN_JSON===\n${planJson}`,
    "v28",
  );
  assertEq(
    "v28 parse: statusMood NOT applied to entry (v29-only field)",
    result.plan?.[0]?.statusMood,
    undefined,
  );
  const sawWarning = (result.warnings ?? []).some((w) =>
    /statusMood emitted on v28/.test(w),
  );
  if (sawWarning) {
    pass("v28 parse: statusMood produces a warn-and-strip warning");
  } else {
    fail(
      `v28 parse: expected v28-warn-strip warning, got ${JSON.stringify(result.warnings)}`,
    );
  }
}

// 3.D — v29 + statusMood "gold" → preserved (explicit gold signal)
{
  const planJson = JSON.stringify([
    {
      sceneId: "s1",
      template: "bigstat_takeover",
      templateInputs: { num: "₹100", statusMood: "gold" },
    },
  ]);
  const result = parseV27Plan(
    `===COMPOSITION_PLAN_JSON===\n${planJson}`,
    "v29",
  );
  assertEq(
    "v29 parse: explicit statusMood=gold preserved on entry",
    result.plan?.[0]?.statusMood,
    "gold",
  );
}

// ════════════════════════════════════════════════════════════════
// Task 4 — Cards: registry + CSS token references
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 4: cssAnimationLibrary cards ────────────────────────");

const cssAnimModule = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const { CSS_ANIMATION_LIBRARY } = cssAnimModule;

const bigstat = CSS_ANIMATION_LIBRARY["bigstat-takeover"];
const stmpV = CSS_ANIMATION_LIBRARY["stamp-verdict"];

if (bigstat) pass("registry: 'bigstat-takeover' present");
else fail("registry: 'bigstat-takeover' missing");
if (stmpV) pass("registry: 'stamp-verdict' present");
else fail("registry: 'stamp-verdict' missing");

if (bigstat) {
  assertEq(
    "bigstat-takeover.formatVersions === ['v29']",
    JSON.stringify(bigstat.formatVersions),
    JSON.stringify(["v29"]),
  );
  assertContains(
    "bigstat-takeover css references --bg-stat-gold",
    bigstat.css,
    "var(--bg-stat-gold)",
  );
  assertContains(
    "bigstat-takeover css references --bg-stat-alert",
    bigstat.css,
    "var(--bg-stat-alert)",
  );
  assertContains(
    "bigstat-takeover css references --bg-stat-success",
    bigstat.css,
    "var(--bg-stat-success)",
  );
  assertContains(
    "bigstat-takeover css references --glow-gold-soft (P01-style soft tier)",
    bigstat.css,
    "var(--glow-gold-soft)",
  );
  assertContains(
    "bigstat-takeover css uses v29-stampSlam keyframe",
    bigstat.css,
    "v29-stampSlam",
  );
  assertContains(
    "bigstat-takeover css uses v29-fadeUp keyframe",
    bigstat.css,
    "v29-fadeUp",
  );
  assertContains(
    "bigstat-takeover css references --font-editorial",
    bigstat.css,
    "var(--font-editorial)",
  );
  // Render fn produces expected DOM shape
  const html = bigstat.render(bigstat.defaultProps);
  assertContains(
    "bigstat-takeover defaultProps render: contains class='bst'",
    html,
    'class="bst"',
  );
  assertContains(
    "bigstat-takeover defaultProps render: contains label",
    html,
    "2026 KA RATE",
  );
  assertContains(
    "bigstat-takeover defaultProps render: contains stat",
    html,
    "₹13,400",
  );
}

if (stmpV) {
  assertEq(
    "stamp-verdict.formatVersions === ['v29']",
    JSON.stringify(stmpV.formatVersions),
    JSON.stringify(["v29"]),
  );
  assertContains(
    "stamp-verdict css references --bg-stamp-gold",
    stmpV.css,
    "var(--bg-stamp-gold)",
  );
  assertContains(
    "stamp-verdict css references --bg-stamp-alert",
    stmpV.css,
    "var(--bg-stamp-alert)",
  );
  assertContains(
    "stamp-verdict css references --bg-stamp-success",
    stmpV.css,
    "var(--bg-stamp-success)",
  );
  assertContains(
    "stamp-verdict css references --glow-gold-strong (P11-style strong tier)",
    stmpV.css,
    "var(--glow-gold-strong)",
  );
  assertContains(
    "stamp-verdict css references --shadow-hard",
    stmpV.css,
    "var(--shadow-hard)",
  );
  assertContains(
    "stamp-verdict css uses v29-stampSlam keyframe",
    stmpV.css,
    "v29-stampSlam",
  );
  // Render fn produces expected DOM shape
  const html = stmpV.render(stmpV.defaultProps);
  assertContains(
    "stamp-verdict defaultProps render: contains class='stmp-stage'",
    html,
    'class="stmp-stage"',
  );
  assertContains(
    "stamp-verdict defaultProps render: contains class='stmp-block'",
    html,
    'class="stmp-block"',
  );
  assertContains(
    "stamp-verdict defaultProps render: contains stamp text",
    html,
    "BIS HALLMARKED",
  );
}

// ════════════════════════════════════════════════════════════════
// Task 5 — Templates: registry + expandToScene
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 5: scene templates ─────────────────────────────────");

const tplModule = await import(
  "../packages/shared/src/data/sceneTemplates.ts"
);
const { SCENE_TEMPLATES } = tplModule;

const bigstatTpl = SCENE_TEMPLATES?.["bigstat_takeover"];
const stmpVTpl = SCENE_TEMPLATES?.["stamp_verdict"];

if (bigstatTpl) pass("templates: 'bigstat_takeover' present");
else fail("templates: 'bigstat_takeover' missing");
if (stmpVTpl) pass("templates: 'stamp_verdict' present");
else fail("templates: 'stamp_verdict' missing");

if (bigstatTpl) {
  const expanded = bigstatTpl.expandToScene({
    label: "— RATE —",
    num: "₹13,400",
    sub: "PER GRAM",
  });
  assertEq(
    "bigstat_takeover.expandToScene composition === 'solo'",
    expanded.composition,
    "solo",
  );
  assertEq(
    "bigstat_takeover.expandToScene primary.cssAnimationId === 'bigstat-takeover'",
    expanded.primary?.cssAnimationId,
    "bigstat-takeover",
  );
  assertEq(
    "bigstat_takeover.expandToScene primary.cssAnimationProps.stat reflects num",
    expanded.primary?.cssAnimationProps?.stat,
    "₹13,400",
  );
}

if (stmpVTpl) {
  const expanded = stmpVTpl.expandToScene({
    text: "BIS HALLMARKED",
    sub: "CERTIFIED",
  });
  assertEq(
    "stamp_verdict.expandToScene composition === 'solo'",
    expanded.composition,
    "solo",
  );
  assertEq(
    "stamp_verdict.expandToScene primary.cssAnimationId === 'stamp-verdict'",
    expanded.primary?.cssAnimationId,
    "stamp-verdict",
  );
  assertEq(
    "stamp_verdict.expandToScene primary.cssAnimationProps.text",
    expanded.primary?.cssAnimationProps?.text,
    "BIS HALLMARKED",
  );
}

// ════════════════════════════════════════════════════════════════
// Task 6 — Planner cookbook block
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 6: planner cookbook patterns block ──────────────────");

assertContains(
  "compositionPlannerPrompt: declares COOKBOOK_PATTERNS_V29_BLOCK",
  plannerSource,
  "COOKBOOK_PATTERNS_V29_BLOCK",
);

const plannerModule = await import(
  "../packages/shared/src/data/compositionPlannerPrompt.js"
);
const { buildAssemblerPrompt } = plannerModule;

const v29Prompt = buildAssemblerPrompt({
  rendererFormatVersion: "v29",
  brief: { masterVideoHasSpeakerHand: true },
  storyboard: {
    scenes: [
      { id: "s1", durationSec: 4, voice: "₹13,400 per gram." },
      { id: "s2", durationSec: 5, voice: "BIS hallmarked." },
    ],
  },
});
assertContains(
  "v29 prompt body: contains '# Cookbook patterns' header",
  v29Prompt,
  "# Cookbook patterns",
);
assertContains(
  "v29 prompt body: names bigstat_takeover template",
  v29Prompt,
  "bigstat_takeover",
);
assertContains(
  "v29 prompt body: names stamp_verdict template",
  v29Prompt,
  "stamp_verdict",
);
assertContains(
  "v29 prompt body: shows statusMood example value 'alert'",
  v29Prompt,
  '"alert"',
);

// Order check: cookbook patterns BEFORE status palette BEFORE
// voice rules BEFORE final reminders.
const ckIdx  = v29Prompt.indexOf("# Cookbook patterns");
const stIdx  = v29Prompt.indexOf("# Status palette");
const vrIdx  = v29Prompt.indexOf("# Voice rules");
const fnIdx  = v29Prompt.indexOf("# Final reminders");
if (ckIdx > 0 && stIdx > ckIdx && vrIdx > stIdx && fnIdx > vrIdx) {
  pass(
    `v29 prompt body: section order cookbook (${ckIdx}) → status (${stIdx}) → voice (${vrIdx}) → final (${fnIdx})`,
  );
} else {
  fail(
    `v29 prompt body: section order wrong — cookbook@${ckIdx}, status@${stIdx}, voice@${vrIdx}, final@${fnIdx}`,
  );
}

// v28 prompt must NOT contain the cookbook patterns block (v29-only).
const v28Prompt = buildAssemblerPrompt({
  rendererFormatVersion: "v28",
  brief: { masterVideoHasSpeakerHand: true },
  storyboard: {
    scenes: [{ id: "s1", durationSec: 4, voice: "₹13,400 per gram." }],
  },
});
assertNotContains(
  "v28 prompt body: does NOT contain '# Cookbook patterns' (v29-only)",
  v28Prompt,
  "# Cookbook patterns",
);
assertNotContains(
  "v28 prompt body: does NOT name bigstat_takeover (v29-only template)",
  v28Prompt,
  "bigstat_takeover",
);

// ════════════════════════════════════════════════════════════════
// Task 7 — package.json on 0.29.0-c or later
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 7: package.json version ─────────────────────────────");

const ver = rootPackageJson.version;
if (typeof ver === "string" && /^0\.29\.0-[c-z]$/.test(ver)) {
  pass(`package.json: version is ${ver} (≥ 0.29.0-c)`);
} else if (typeof ver === "string" && /^0\.(29\.\d+|[3-9]\d?\.)/.test(ver)) {
  pass(`package.json: version is ${ver} (later phase, ≥ 0.29.0-c)`);
} else {
  fail(
    `package.json: expected version 0.29.0-c or later, got ${JSON.stringify(ver)}`,
  );
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(`\n──────────────────────────────────────────────────────────`);
console.log(`Total: ${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
