// tests/v28_0aAnchoredOverlay.smoke.mjs
//
// v0.28.0a — anchored overlay foundation + 3 in-hand variants.
//
// Static-fixture guards covering the 11 implementation tasks in
// CHANGELOG-v0.28.0a.md. The fingerprint substrings are
// design-fidelity guards: if a future edit silently changes a CSS
// value, font size, hex, animation curve, or SVG path point, this
// smoke fails and surfaces the regression before it ships to MP4.
//
// The smoke does NOT spin up a browser or do visual diff — that's
// the manual gate (re-export the SGB reel, watch on phone, side-
// by-side with `docs/reel-in-hand-overlays.html`). Static smokes
// alone aren't sufficient; the v0.27 line had releases that passed
// smokes but had broken exports.
//
// Run with: tsx tests/v28_0aAnchoredOverlay.smoke.mjs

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
function assertTruthy(name, actual) {
  if (actual) pass(name);
  else fail(`${name}: expected truthy, got ${JSON.stringify(actual)}`);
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
// v0.29.0g — added so the widened pins below can match either the
// v0.28.0d raw cqw form or the v0.29.0g calc()-wrapped form.
function assertRegex(name, str, regex) {
  if (typeof str === "string" && regex.test(str)) pass(name);
  else fail(`${name}: regex ${regex} did not match`);
}

// ════════════════════════════════════════════════════════════════
// Imports
// ════════════════════════════════════════════════════════════════

const typesSource = readFileSync(
  join(repoRoot, "packages/shared/src/types.ts"),
  "utf8",
);

const baseStylesModule = await import(
  "../packages/shared/src/render/baseStyles.ts"
);
const { buildBaseStyles } = baseStylesModule;

const cssAnimModule = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const { CSS_ANIMATION_LIBRARY } = cssAnimModule;

const sceneTemplatesModule = await import(
  "../packages/shared/src/data/sceneTemplates.ts"
);
const { SCENE_TEMPLATES } = sceneTemplatesModule;

const classifierModule = await import(
  "../packages/shared/src/data/templateClassifier.ts"
);
const { classifyTemplate } = classifierModule;

const compositionRendererModule = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);
const { renderSceneHtml } = compositionRendererModule;

// Build a baseStyles fixture once. We need a consistent style /
// theme / font triple — borrowed from the most-used setup.
function buildFixtureBaseStyles() {
  return buildBaseStyles({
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
  });
}

// ════════════════════════════════════════════════════════════════
// Task 3 — Type bumps
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 3: type bumps ──────────────────────────────────────");

assertContains(
  "types.ts: Composition union includes 'anchored_overlay'",
  typesSource,
  '| "anchored_overlay"',
);
assertContains(
  "types.ts: Scene has handX field",
  typesSource,
  "handX?: number;",
);
assertContains(
  "types.ts: Scene has handY field",
  typesSource,
  "handY?: number;",
);
assertContains(
  'types.ts: rendererFormatVersion union includes "v28"',
  typesSource,
  '"v26" | "v27" | "v28"',
);

// ════════════════════════════════════════════════════════════════
// Task 4 — baseStyles.ts
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 4: baseStyles ──────────────────────────────────────");

const styles = buildFixtureBaseStyles();

// 4a — v28 token block.
assertContains(
  'baseStyles: contains .scene[data-fv="v28"] selector',
  styles,
  '.scene[data-fv="v28"]',
);
assertContains(
  "baseStyles: v28 token --gold: #E8B41B (spec value)",
  styles,
  "--gold: #E8B41B",
);
assertContains(
  "baseStyles: v28 token --bone: #FAF7F0",
  styles,
  "--bone: #FAF7F0",
);
assertContains(
  "baseStyles: v28 token --gold-glow: #FFD96B",
  styles,
  "--gold-glow: #FFD96B",
);
assertContains(
  "baseStyles: v28 token --alert-glow: #FF6B72",
  styles,
  "--alert-glow: #FF6B72",
);
assertContains(
  "baseStyles: v28 token --success-glow: #52B788",
  styles,
  "--success-glow: #52B788",
);

// 4b — anchored_overlay composition CSS.
assertContains(
  "baseStyles: anchored_overlay composition selector",
  styles,
  '.scene[data-composition="anchored_overlay"]',
);
assertContains(
  "baseStyles: anchored_overlay pane-secondary is transparent passthrough (pointer-events: none)",
  styles,
  "pointer-events: none",
);

// 4c — three keyframes verbatim.
//   ovr-drop fingerprint: 0% stop translate(-50%, -260%) rotate(-8deg)
//                         60% stop translate(-50%, -42%) rotate(2deg)
assertContains(
  "baseStyles: @keyframes ovr-drop declared",
  styles,
  "@keyframes ovr-drop",
);
assertContains(
  "baseStyles: ovr-drop 0% stop transform",
  styles,
  "translate(-50%, -260%) rotate(-8deg)",
);
assertContains(
  "baseStyles: ovr-drop 60% stop transform",
  styles,
  "translate(-50%, -42%) rotate(2deg)",
);

//   ovr-pop fingerprint: 0% scale(0); 60% scale(1.15)
assertContains(
  "baseStyles: @keyframes ovr-pop declared",
  styles,
  "@keyframes ovr-pop",
);
assertContains(
  "baseStyles: ovr-pop 0% stop scale(0)",
  styles,
  "translate(-50%, -50%) scale(0)",
);
assertContains(
  "baseStyles: ovr-pop 60% stop scale(1.15)",
  styles,
  "translate(-50%, -50%) scale(1.15)",
);

//   ovr-stamp fingerprint: 0% rotate(-25deg) scale(2); 60% rotate(-3deg) scale(1.1)
assertContains(
  "baseStyles: @keyframes ovr-stamp declared",
  styles,
  "@keyframes ovr-stamp",
);
assertContains(
  "baseStyles: ovr-stamp 0% stop rotate/scale",
  styles,
  "rotate(-25deg) scale(2)",
);
assertContains(
  "baseStyles: ovr-stamp 60% stop rotate/scale",
  styles,
  "rotate(-3deg) scale(1.1)",
);

// 4d — .ovr base selector reading --hand-x / --hand-y.
assertContains("baseStyles: .ovr base selector declared", styles, ".ovr {");
assertContains(
  "baseStyles: .ovr reads --hand-y for top",
  styles,
  "top: var(--hand-y, 70%)",
);
assertContains(
  "baseStyles: .ovr reads --hand-x for left",
  styles,
  "left: var(--hand-x, 50%)",
);

// ════════════════════════════════════════════════════════════════
// Task 5 — Card defs (CSS_ANIMATION_LIBRARY)
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 5: card defs ───────────────────────────────────────");

const expectedCards = [
  "anchored_statbadge",
  "anchored_sticker",
  "anchored_stamp",
];

for (const key of expectedCards) {
  const def = CSS_ANIMATION_LIBRARY[key];
  assertTruthy(`CSS_ANIMATION_LIBRARY contains key '${key}'`, !!def);
  if (def) {
    assertEq(
      `${key}.composition === 'anchored_overlay'`,
      def.composition,
      "anchored_overlay",
    );
    // v0.29.0g — formatVersions widened from ["v28"] to ["v28", "v29"]
    // so anchored cards remain available in v29 piece pickers. The
    // pin here is now "includes v28" rather than strict equality on
    // length 1; the v28 inclusion is what this v0.28.0a smoke
    // originally guarded and that contract still holds.
    assertEq(
      `${key}.formatVersions includes 'v28'`,
      def.formatVersions?.includes("v28"),
      true,
    );
  }
}

// 5a — anchored_statbadge fingerprints.
// v0.28.0d note: outer dimensions, border, font, shadow stack are
// now in cqw (container-query units) for canvas-responsive sizing.
// See CHANGELOG-v0.28.0d.md "Breaking changes" — v28 cards no
// longer match their v0.28.0c byte-identical shape. The fingerprints
// here track the post-v0.28.0d cqw values; any drift fails the smoke.
const statbadgeCss = CSS_ANIMATION_LIBRARY["anchored_statbadge"]?.css ?? "";
// v0.29.0g — anchored cards' size declarations now use
// `calc(<orig> * var(--v29-size-mult, 1))` so v29 scenes can
// uplift via the SizePicker's --v29-size-mult multiplier. Smoke
// pins were originally `width: 18.2cqw` substrings; widened to
// also accept the calc() wrapper. The v0.28.0d cqw value is still
// what's enforced — only the wrapper is new.
assertRegex(
  "statbadge: width: 18.2cqw (v0.28.0d cqw value, v0.29.0g calc() wrapper allowed)",
  statbadgeCss,
  /width:\s*(?:18\.2cqw|calc\(18\.2cqw\s*\*\s*var\(--v29-size-mult)/,
);
assertContains(
  "statbadge: 0.52cqw solid var(--gold) border",
  statbadgeCss,
  "border: 0.52cqw solid var(--gold)",
);
assertContains(
  "statbadge: box-shadow contains rgba(255,217,107,0.3) glow",
  statbadgeCss,
  "rgba(255,217,107,0.3)",
);
assertRegex(
  "statbadge: num font-size: max(13px, 4.94cqw) (v0.28.0d cqw, v0.29.0g calc() wrapper allowed)",
  statbadgeCss,
  /font-size:\s*(?:max\(13px,\s*4\.94cqw\)|calc\(max\(13px,\s*4\.94cqw\)\s*\*\s*var\(--v29-size-mult)/,
);
assertContains(
  "statbadge: animation cubic-bezier(0.25,1.5,0.5,1)",
  statbadgeCss,
  "cubic-bezier(0.25,1.5,0.5,1)",
);
assertContains(
  "statbadge: alert modifier border-color",
  statbadgeCss,
  "border-color: var(--alert)",
);
assertContains(
  "statbadge: success modifier border-color",
  statbadgeCss,
  "border-color: var(--success)",
);

// 5b — anchored_sticker fingerprints.
// v0.28.0d: width / drop-shadow migrated to cqw.
const stickerCss = CSS_ANIMATION_LIBRARY["anchored_sticker"]?.css ?? "";
// v0.29.0g — see statbadge widening above.
assertRegex(
  "sticker: width: 16.9cqw (v0.28.0d cqw, v0.29.0g calc() wrapper allowed)",
  stickerCss,
  /width:\s*(?:16\.9cqw|calc\(16\.9cqw\s*\*\s*var\(--v29-size-mult)/,
);
assertContains(
  "sticker: place-items: center",
  stickerCss,
  "place-items: center",
);
assertContains(
  "sticker: filter: drop-shadow(0 1.04cqw 2.34cqw rgba(0,0,0,0.4)) (v0.28.0d cqw)",
  stickerCss,
  "drop-shadow(0 1.04cqw 2.34cqw rgba(0,0,0,0.4))",
);
assertContains(
  "sticker: animation cubic-bezier(0.25,1.8,0.4,1)",
  stickerCss,
  "cubic-bezier(0.25,1.8,0.4,1)",
);
assertContains(
  "sticker: SVG path uses CSS fill (var(--gold))",
  stickerCss,
  "fill: var(--gold)",
);

// SVG path fingerprint — first 4 points: M50 4 L57 14 L68 8 L70 20
// The path is in the rendered HTML, not in the CSS. Render with
// default props and check the output.
const stickerHtml = CSS_ANIMATION_LIBRARY["anchored_sticker"]?.render(
  CSS_ANIMATION_LIBRARY["anchored_sticker"].defaultProps,
);
assertContains(
  "sticker: SVG path fingerprint M50 4 L57 14 L68 8 L70 20",
  stickerHtml,
  "M50 4 L57 14 L68 8 L70 20",
);
// Spec contract: the inline fill="#E8B41B" attribute that lives on
// the spec's <path> is REMOVED in our render — fill comes from CSS.
assertNotContains(
  'sticker: SVG path has NO inline fill="#E8B41B"',
  stickerHtml,
  'fill="#E8B41B"',
);

// 5c — anchored_stamp fingerprints.
// v0.28.0d: border, shadow stack, letter-spacing migrated to cqw.
// Card uses .ovr-stampimpr selector — review fix #1 in v0.28.0d.
const stampCss = CSS_ANIMATION_LIBRARY["anchored_stamp"]?.css ?? "";
assertContains(
  "stamp: border: 0.65cqw solid var(--alert) (v0.28.0d cqw)",
  stampCss,
  "border: 0.65cqw solid var(--alert)",
);
assertContains(
  "stamp: 0.78cqw 0.78cqw 0 var(--ink) shadow stack (v0.28.0d cqw)",
  stampCss,
  "0.78cqw 0.78cqw 0 var(--ink)",
);
assertContains(
  "stamp: rgba(230,57,70,0.4) glow",
  stampCss,
  "rgba(230,57,70,0.4)",
);
assertContains(
  "stamp: stamp-text letter-spacing: 0.33cqw (v0.28.0d cqw)",
  stampCss,
  "letter-spacing: 0.33cqw",
);
assertContains(
  "stamp: animation cubic-bezier(0.25,1.8,0.5,1)",
  stampCss,
  "cubic-bezier(0.25,1.8,0.5,1)",
);
assertContains(
  "stamp: success tone border-color",
  stampCss,
  "border-color: var(--success)",
);
assertContains(
  "stamp: gold tone border-color",
  stampCss,
  "border-color: var(--gold)",
);

// ════════════════════════════════════════════════════════════════
// Task 6 — sceneTemplates
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 6: scene templates ─────────────────────────────────");

for (const key of expectedCards) {
  assertTruthy(`SCENE_TEMPLATES contains key '${key}'`, !!SCENE_TEMPLATES[key]);
}

// Spot-check expandToScene for one template — produces an
// anchored_overlay composition with master_video primary, css_animation
// secondary tagged with the matching cssAnimationId, and the default
// anchor coords (50, 70).
{
  const expanded = SCENE_TEMPLATES["anchored_statbadge"].expandToScene({
    label: "RATE",
    num: "₹13,400",
    sub: "PER GRAM",
    mood: "confident",
  });
  assertEq(
    "statbadge template: composition === 'anchored_overlay'",
    expanded.composition,
    "anchored_overlay",
  );
  assertEq(
    "statbadge template: primary.kind === 'master_video'",
    expanded.primary?.kind,
    "master_video",
  );
  assertEq(
    "statbadge template: secondary.kind === 'css_animation'",
    expanded.secondary?.kind,
    "css_animation",
  );
  assertEq(
    "statbadge template: secondary.cssAnimationId matches card key",
    expanded.secondary?.cssAnimationId,
    "anchored_statbadge",
  );
  assertEq("statbadge template: default handX === 50", expanded.handX, 50);
  assertEq("statbadge template: default handY === 70", expanded.handY, 70);
}

// Override path — user-supplied handX/handY thread through.
{
  const expanded = SCENE_TEMPLATES["anchored_sticker"].expandToScene({
    text: "FAKE!",
    sub: "HALLMARK NAHI",
    handX: 30,
    handY: 65,
  });
  assertEq("sticker template: handX threads through", expanded.handX, 30);
  assertEq("sticker template: handY threads through", expanded.handY, 65);
}

// ════════════════════════════════════════════════════════════════
// Task 7 — compositionRenderer emits anchor coords + data-composition
// ════════════════════════════════════════════════════════════════

console.log(
  "\n── Task 7: compositionRenderer anchor emission ─────────────",
);

function fixtureRenderContext() {
  return {
    assetUrls: {},
    masterVideoUrl: "footage.mp4",
    style: {
      id: "brutalist",
      fonts: { display: "Anton", body: "Manrope" },
    },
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
    rendererFormatVersion: "v28",
  };
}

// Anchored scene at (30, 70) — emits both vars in inline style.
{
  const scene = {
    id: "sc_anchor_1",
    index: 1,
    composition: "anchored_overlay",
    primary: { kind: "master_video" },
    secondary: {
      kind: "css_animation",
      cssAnimationId: "anchored_statbadge",
      cssAnimationProps: {
        label: "RATE",
        num: "₹13,400",
        sub: "PER GRAM",
        mood: "confident",
      },
    },
    handX: 30,
    handY: 70,
    durationSec: 3,
  };
  const html = renderSceneHtml(scene, fixtureRenderContext(), 0);
  assertContains(
    "renderScene: emits --hand-x: 30%",
    html,
    "--hand-x:30%",
  );
  assertContains(
    "renderScene: emits --hand-y: 70%",
    html,
    "--hand-y:70%",
  );
  assertContains(
    'renderScene: emits data-composition="anchored_overlay" attribute',
    html,
    'data-composition="anchored_overlay"',
  );
  assertContains(
    'renderScene: emits data-fv="v28"',
    html,
    'data-fv="v28"',
  );
}

// Non-anchored scene — no --hand-x / --hand-y / data-composition
// emitted. Byte-identical contract with v27.
{
  const scene = {
    id: "sc_solo_1",
    index: 1,
    composition: "solo",
    primary: { kind: "master_video" },
    durationSec: 3,
  };
  const html = renderSceneHtml(scene, fixtureRenderContext(), 0);
  assertNotContains(
    "renderScene: solo composition does NOT emit --hand-x",
    html,
    "--hand-x",
  );
  assertNotContains(
    "renderScene: solo composition does NOT emit --hand-y",
    html,
    "--hand-y",
  );
  assertNotContains(
    "renderScene: solo composition does NOT emit data-composition attr",
    html,
    "data-composition=",
  );
}

// Anchored scene with handX/handY missing — defaults to (50, 70).
{
  const scene = {
    id: "sc_anchor_default",
    index: 1,
    composition: "anchored_overlay",
    primary: { kind: "master_video" },
    secondary: {
      kind: "css_animation",
      cssAnimationId: "anchored_statbadge",
      cssAnimationProps: { label: "RATE", num: "₹13,400" },
    },
    durationSec: 3,
  };
  const html = renderSceneHtml(scene, fixtureRenderContext(), 0);
  assertContains(
    "renderScene: anchored without handX defaults to 50%",
    html,
    "--hand-x:50%",
  );
  assertContains(
    "renderScene: anchored without handY defaults to 70%",
    html,
    "--hand-y:70%",
  );
}

// ════════════════════════════════════════════════════════════════
// Task 8 — classifier auto-derive routing
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 8: classifier v28 routing ──────────────────────────");

// 8a — Numeric → anchored_statbadge (v28).
{
  const r = classifyTemplate(
    "Aaj rate hai ₹13,400 per gram",
    "middle",
    "v28",
  );
  assertEq(
    "classifier v28 numeric → anchored_statbadge",
    r.template,
    "anchored_statbadge",
  );
  assertEq(
    "classifier v28 numeric: extracted num === '₹13,400'",
    r.inputs.num,
    "₹13,400",
  );
  assertEq(
    "classifier v28 numeric: default handX === 50",
    r.inputs.handX,
    50,
  );
  assertEq(
    "classifier v28 numeric: default handY === 70",
    r.inputs.handY,
    70,
  );
}

// 8b — Single-word verdict → anchored_sticker (v28).
{
  const r = classifyTemplate("ASLI", "middle", "v28");
  assertEq(
    "classifier v28 verdict → anchored_sticker",
    r.template,
    "anchored_sticker",
  );
  assertEq(
    "classifier v28 verdict: text === 'ASLI'",
    r.inputs.text,
    "ASLI",
  );
}
{
  const r = classifyTemplate("ASLI hai!", "middle", "v28");
  // "ASLI hai!" doesn't match the strict ^WORD$ pattern; falls
  // through to numeric? No, no numeric. Falls through to v27 rules.
  // The v27 rules don't match either (no numeric, has severity-ish
  // words but extractKeyPhrase needs all-caps which "ASLI" satisfies)
  // — actually ASLI is all-caps so v27 severity branch *would* match.
  // The point of this test: bare "ASLI" alone (single trimmed word)
  // routes to sticker; "ASLI hai!" with surrounding text does not.
  assertEq(
    "classifier v28 'ASLI hai!' does NOT route to sticker (requires bare word)",
    r.template !== "anchored_sticker",
    true,
  );
}

// 8c — Cert mention → anchored_stamp (v28).
{
  const r = classifyTemplate("BIS hallmark certified", "middle", "v28");
  assertEq(
    "classifier v28 cert → anchored_stamp",
    r.template,
    "anchored_stamp",
  );
  assertEq(
    "classifier v28 cert: text uppercased to 'BIS'",
    r.inputs.text,
    "BIS",
  );
  assertEq(
    "classifier v28 cert: tone defaults to 'alert'",
    r.inputs.tone,
    "alert",
  );
}

// 8d — Regression: same numeric content under v27 still routes to
//      hero_statement. v27 path unchanged.
{
  const r = classifyTemplate(
    "Aaj rate hai ₹13,400 per gram",
    "middle",
    "v27",
  );
  assertEq(
    "classifier v27 regression: numeric → hero_statement",
    r.template,
    "hero_statement",
  );
}

// 8e — v28 narrative falls through to v27 rules.
{
  const r = classifyTemplate(
    "Yeh ek lambi explanation hai jisme koi number ya verdict nahi hai bilkul",
    "middle",
    "v28",
  );
  // No numeric, no verdict, no cert → falls through. Should not be
  // any anchored_ template.
  assertEq(
    "classifier v28 narrative falls through (not anchored)",
    r.template.startsWith("anchored_"),
    false,
  );
}

// ════════════════════════════════════════════════════════════════
// Task 10 — newPiece defaults to v28
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 10: newPiece defaults to v28 ───────────────────────");

const pieceStoreSource = readFileSync(
  join(repoRoot, "apps/web/src/store/piece.ts"),
  "utf8",
);

// The newPiece function declares `rendererFormatVersion: "v28"`.
// Pattern fingerprint: the literal line `rendererFormatVersion: "v28",`
// must appear (and the previous v27 default line must NOT appear in
// the newPiece function — the comment trail can still mention v27
// historically).
//
// v0.29.0d — newPiece default flipped "v28" → "v29". Narrow-widen
// the pin to accept v28 OR v29 OR a future v30+ via regex; the
// active-version coverage moves to the v0.29.0d smoke. Same shape
// as the v29_0c RENDERER_VERSION pin widening. The pin's purpose
// is to gate that newPiece sets SOME format version — the exact
// active value is owned by the most-recent phase smoke.
assertTruthy(
  'piece.ts: newPiece sets rendererFormatVersion (v28+ acceptable since v0.29.0d)',
  /rendererFormatVersion:\s*"v(28|29|3[0-9])"/.test(pieceStoreSource),
);

// ════════════════════════════════════════════════════════════════
// Task 11 — forceAnimationStateAt determinism (substring-level)
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 11: deterministic render ───────────────────────────");

// Render the same scene twice — output must be byte-identical.
// (Pure function, no Date.now / Math.random.)
{
  const scene = {
    id: "sc_anchor_det",
    index: 1,
    composition: "anchored_overlay",
    primary: { kind: "master_video" },
    secondary: {
      kind: "css_animation",
      cssAnimationId: "anchored_statbadge",
      cssAnimationProps: {
        label: "RATE",
        num: "₹13,400",
        sub: "PER GRAM",
        mood: "confident",
      },
    },
    handX: 50,
    handY: 70,
    durationSec: 3,
  };
  const ctx = fixtureRenderContext();
  const a = renderSceneHtml(scene, ctx, 0);
  const b = renderSceneHtml(scene, ctx, 0);
  assertEq("renderSceneHtml is deterministic for anchored scene", a, b);
}

// ════════════════════════════════════════════════════════════════
// Task 12 — Look-bridge: alarm mood → .alert modifier on statbadge
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 12: mood → modifier class ──────────────────────────");

{
  const html = CSS_ANIMATION_LIBRARY["anchored_statbadge"]?.render({
    label: "RATE",
    num: "₹13,400",
    sub: "PER GRAM",
    mood: "alarm",
  });
  // v0.28.0d: content-length class ('normal' here) sits between
  // the variant base class and the mood modifier:
  //   "ovr-statbadge normal alert"
  // The mood modifier still applies via CSS specificity. Smoke
  // checks the (variant ... modifier) combination is intact.
  assertContains(
    "statbadge: mood === 'alarm' adds .alert modifier class",
    html,
    "ovr-statbadge normal alert",
  );
}
{
  const html = CSS_ANIMATION_LIBRARY["anchored_statbadge"]?.render({
    label: "RATE",
    num: "₹13,400",
    sub: "PER GRAM",
    mood: "success",
  });
  assertContains(
    "statbadge: mood === 'success' adds .success modifier class",
    html,
    "ovr-statbadge normal success",
  );
}
{
  const html = CSS_ANIMATION_LIBRARY["anchored_statbadge"]?.render({
    label: "RATE",
    num: "₹13,400",
    sub: "PER GRAM",
    mood: "confident",
  });
  // Default mood (confident) adds NO modifier class — but v0.28.0d
  // still emits the content-length class. Result: "ovr-statbadge normal".
  assertContains(
    "statbadge: mood === 'confident' renders base + length class only (no mood modifier)",
    html,
    'class="ovr ovr-statbadge normal"',
  );
}

// Stamp tone routing. v0.28.0d: content-length class ('normal' for
// default-length text) between variant and modifier.
{
  const html = CSS_ANIMATION_LIBRARY["anchored_stamp"]?.render({
    text: "BAND!",
    sub: "RBI · 21 FEB",
    tone: "success",
  });
  assertContains(
    "stamp: tone === 'success' adds .success modifier class",
    html,
    "ovr-stampimpr normal success",
  );
}
{
  const html = CSS_ANIMATION_LIBRARY["anchored_stamp"]?.render({
    text: "BAND!",
    sub: "RBI · 21 FEB",
    tone: "gold",
  });
  assertContains(
    "stamp: tone === 'gold' adds .gold modifier class",
    html,
    "ovr-stampimpr normal gold",
  );
}

// ════════════════════════════════════════════════════════════════
// Task 13 — Sub-line omission when missing
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 13: optional sub-line omission ─────────────────────");

{
  const html = CSS_ANIMATION_LIBRARY["anchored_statbadge"]?.render({
    label: "RATE",
    num: "₹13,400",
    // no sub
  });
  assertNotContains(
    'statbadge: omits <span class="sub"> element when sub missing',
    html,
    'class="sub"',
  );
}

{
  const html = CSS_ANIMATION_LIBRARY["anchored_sticker"]?.render({
    text: "FAKE!",
    // no sub
  });
  assertNotContains(
    "sticker: omits <small> element when sub missing",
    html,
    "<small>",
  );
}

{
  const html = CSS_ANIMATION_LIBRARY["anchored_stamp"]?.render({
    text: "BAND!",
    // no sub
    tone: "alert",
  });
  assertNotContains(
    "stamp: omits <small> element when sub missing",
    html,
    "<small>",
  );
}

// ════════════════════════════════════════════════════════════════
// Task 14 — Spec content fingerprints in card render output
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 14: spec content fingerprints ──────────────────────");

// The card defaultProps echo the spec's worked example. Render and
// confirm the spec's literal text appears.
{
  const html = CSS_ANIMATION_LIBRARY["anchored_statbadge"]?.render(
    CSS_ANIMATION_LIBRARY["anchored_statbadge"].defaultProps,
  );
  assertContains(
    "statbadge defaultProps render: contains '— RATE —' label",
    html,
    "— RATE —",
  );
  assertContains(
    "statbadge defaultProps render: contains '₹13,400' num",
    html,
    "₹13,400",
  );
  assertContains(
    "statbadge defaultProps render: contains 'PER GRAM' sub",
    html,
    "PER GRAM",
  );
}

{
  const html = CSS_ANIMATION_LIBRARY["anchored_sticker"]?.render(
    CSS_ANIMATION_LIBRARY["anchored_sticker"].defaultProps,
  );
  assertContains(
    "sticker defaultProps render: contains 'FAKE!' text",
    html,
    "FAKE!",
  );
  assertContains(
    "sticker defaultProps render: contains 'HALLMARK NAHI' sub",
    html,
    "HALLMARK NAHI",
  );
}

{
  const html = CSS_ANIMATION_LIBRARY["anchored_stamp"]?.render(
    CSS_ANIMATION_LIBRARY["anchored_stamp"].defaultProps,
  );
  assertContains(
    "stamp defaultProps render: contains 'BAND!' text",
    html,
    "BAND!",
  );
  assertContains(
    "stamp defaultProps render: contains 'RBI · 21 FEB' sub",
    html,
    "RBI · 21 FEB",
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
