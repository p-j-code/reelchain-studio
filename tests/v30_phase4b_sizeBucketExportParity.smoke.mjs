// tests/v30_phase4b_sizeBucketExportParity.smoke.mjs
//
// v0.30 Phase 4b — "Large" bucket + canvas-fallback export parity.
//
// Two bugs closed in one phase, captured here in one smoke. The phase
// extends v0.29.0g's SizePicker work in two directions:
//
//   1. SCHEMA — sizeBucket union widens from {small,medium,big} to
//      {small,medium,big,large}. The new top bucket maps to a 1.55x
//      multiplier in the v29 cascade, +0.25 above the "big" default
//      (vs the +0.30 step from medium to big — the top of the ladder
//      compresses because per-card cqwClamp / max() upper bounds
//      start to bite around this scale).
//
//   2. EXPORT PARITY — pre-Phase-4b the SizePicker affected the live
//      preview ONLY. The canvas-fallback export path
//      (cssAnimationCanvasFallback.ts) computed dimensions via
//      cqwClamp() with no knowledge of --v29-size-mult, so tainted
//      MP4 exports painted every size-aware anchored card at 1.0x
//      regardless of picker state. Reported by Prem as "size Big
//      looks big in preview but not in the exported video."
//
//      The fix forwards `_sizeMult` from the scene root's data-size
//      attribute into renderer props (deterministicExport.ts), and
//      adds a `cqwClampSized` helper that multiplies the clamp
//      result by sizeMult. The 6 size-aware anchored canvas
//      renderers (statbadge / polaroid / sticker / infocard / stamp /
//      miniphone) use cqwClampSized in place of cqwClamp for every
//      dimension and font size — mirroring the CSS
//      `calc(... * var(--v29-size-mult, 1))` pattern.
//
// Coverage (~30 assertions):
//   Section 1. Schema widening                            (3 asserts)
//   Section 2. v29 cascade — "large" selector             (3 asserts)
//   Section 3. SceneTweakPanel — "Large" option           (4 asserts)
//   Section 4. Renderer — data-size="large" emission      (2 asserts)
//   Section 5. RENDERER_VERSION bump to 9                 (1 assert)
//   Section 6. deterministicExport — _sizeMult dispatch   (5 asserts)
//   Section 7. canvas fallback — cqwClampSized helper     (3 asserts)
//   Section 8. canvas fallback — anchored renderers wired (7 asserts)
//   Section 9. cqwClampSized runtime behaviour            (3 asserts)
//
// The canvas-fallback runtime test (Section 9) imports the helper
// directly and exercises it with concrete inputs. The dispatch logic
// itself (Section 6) is source-level only — wiring it through the
// full deterministicExport pipeline requires a DOM iframe + a stage
// element + an active scene, which is the kind of high-fixture-cost
// integration check that v29_0g's smoke explicitly deferred. Source-
// level checks here cover the bug's narrowest failure mode (the
// dispatcher forgetting to read data-size and forward it).
//
// Run with: tsx tests/v30_phase4b_sizeBucketExportParity.smoke.mjs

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
function assertRegex(name, str, re) {
  if (typeof str === "string" && re.test(str)) pass(name);
  else
    fail(
      `${name}: expected to match ${re}, got ${typeof str === "string" ? str.slice(0, 200) + "…" : JSON.stringify(str)}`,
    );
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function assertNear(name, actual, expected, tolerance) {
  if (
    typeof actual === "number" &&
    Number.isFinite(actual) &&
    Math.abs(actual - expected) <= tolerance
  ) {
    pass(name);
  } else {
    fail(
      `${name}: expected ${expected} ± ${tolerance}, got ${actual}`,
    );
  }
}

const typesSource = readFileSync(
  join(repoRoot, "packages/shared/src/types.ts"),
  "utf8",
);
const baseStylesSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);
const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const tweakPanelSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneTweakPanel.tsx"),
  "utf8",
);
const deterministicExportSource = readFileSync(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts"),
  "utf8",
);
const canvasFallbackSource = readFileSync(
  join(repoRoot, "apps/web/src/lib/cssAnimationCanvasFallback.ts"),
  "utf8",
);

// ════════════════════════════════════════════════════════════════
// Section 1 — Schema widening
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 1: sizeBucket union widened to 4 buckets ───────");

assertContains(
  'types.ts: sizeBucket?: "small" | "medium" | "big" | "large"',
  typesSource,
  'sizeBucket?: "small" | "medium" | "big" | "large"',
);
assertRegex(
  "types.ts: 4 buckets in canonical ascending order",
  typesSource,
  /sizeBucket\?\s*:\s*"small"\s*\|\s*"medium"\s*\|\s*"big"\s*\|\s*"large"/,
);
// Doc comment names all 4 buckets explicitly so future readers don't
// have to dig for the multipliers.
assertContains(
  'types.ts: "large" bucket documented with 1.55x multiplier',
  typesSource,
  '"large"  → 1.55x',
);

// ════════════════════════════════════════════════════════════════
// Section 2 — v29 cascade has the "large" selector
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 2: v29 cascade — [data-size=\"large\"] ──────────");

assertContains(
  'baseStyles.ts: .scene[data-fv="v29"][data-size="large"] selector',
  baseStylesSource,
  '.scene[data-fv="v29"][data-size="large"]',
);
assertContains(
  'baseStyles.ts: --v29-size-mult: 1.55 for "large"',
  baseStylesSource,
  "--v29-size-mult: 1.55;",
);
// All 3 pre-existing selectors still present (regression guard).
assertRegex(
  "baseStyles.ts: 4 [data-size] selectors total (small/medium/big/large)",
  baseStylesSource,
  /\[data-size="small"\][\s\S]+\[data-size="medium"\][\s\S]+\[data-size="big"\][\s\S]+\[data-size="large"\]/,
);

// ════════════════════════════════════════════════════════════════
// Section 3 — SceneTweakPanel exposes the "Large" option
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 3: SceneTweakPanel — \"Large\" option ───────────");

// SIZE_BUCKET_OPTIONS union now includes "large".
assertContains(
  'SceneTweakPanel.tsx: SIZE_BUCKET_OPTIONS value type includes "large"',
  tweakPanelSource,
  '"small" | "medium" | "big" | "large"',
);
// The 4 entries appear in ascending order.
assertRegex(
  "SceneTweakPanel.tsx: Small/Medium/Big/Large options in order",
  tweakPanelSource,
  /value:\s*"small".*\n.*\{\s*value:\s*"medium".*\n.*\{\s*value:\s*"big".*\n.*\{\s*value:\s*"large"/s,
);
// "Big" button still clears the field (the v0.29.0g convention) —
// regression guard so adding "large" didn't accidentally re-target
// the clear behaviour.
assertContains(
  'SceneTweakPanel.tsx: "big" button still clears the field',
  tweakPanelSource,
  'sizeBucket: opt.value === "big" ? undefined : opt.value',
);
// Help text mentions the new Large step.
assertContains(
  "SceneTweakPanel.tsx: help text mentions Large",
  tweakPanelSource,
  "Large is the new top step",
);

// ════════════════════════════════════════════════════════════════
// Section 4 — Renderer emits data-size="large"
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 4: renderer data-size=\"large\" emission ────────");

const rendererModule = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);
const { renderPieceHtml, RENDERER_VERSION } = rendererModule;

function buildPiece(formatVersion, sizeBucket) {
  const scene = {
    id: "s1",
    durationSec: 4,
    composition: "solo",
    primary: { kind: "css_animation", cssAnimationId: "data-reveal" },
  };
  if (sizeBucket !== undefined) {
    scene.sizeBucket = sizeBucket;
  }
  return {
    id: "p1",
    createdAt: "2026-05-11T00:00:00Z",
    updatedAt: "2026-05-11T00:00:00Z",
    title: "test",
    rendererFormatVersion: formatVersion,
    storyboard: { scenes: [scene] },
  };
}

function extractSceneRootTag(html) {
  // The renderer emits `<section class="scene scene-N" ...>` where N
  // is the scene index. Anchor on the `scene-N` token so we don't
  // false-positive on the doc-comment text `<section class="scene">`
  // that appears inside the inlined baseStyles.ts CSS commentary.
  const idx = html.indexOf('<section class="scene scene-');
  if (idx === -1) return "";
  const close = html.indexOf(">", idx);
  if (close === -1) return "";
  return html.slice(idx, close + 1);
}

const renderCtx = {
  assetUrls: {},
  masterVideoUrl: "./footage.mp4",
  theme: {
    id: "gold-on-ink",
    name: "Gold on Ink",
    ink: "#0a0a0a",
    bone: "#faf7f0",
    accent: "#e8b41b",
    accentDeep: "#b8860b",
    accentGlow: "#ffd96b",
    captionText: "#0a0a0a",
    captionBg: "#faf7f0",
  },
  style: {
    id: "brutalist",
    displayFont: "Anton",
    bodyFont: "Manrope",
    monoFont: "JetBrains Mono",
    serifFont: "Fraunces",
  },
  displayFontId: "anton",
  bodyFontId: "manrope",
};

// v29 + sizeBucket "large" → data-size="large" appears in the
// rendered HTML. We check the whole HTML rather than extracting a
// `<section ...>` tag because the inlined baseStyles.ts CSS contains
// doc-comment text like '<section class="scene">' that confuses
// naive tag-extraction regexes. Asserting on the substring in the
// full HTML is unambiguous: the only place data-size="large" can
// appear is the actual scene-root attribute (the CSS uses
// `[data-size="large"]` selectors, not the verbatim string).
{
  const html = renderPieceHtml(buildPiece("v29", "large"), renderCtx);
  assertContains(
    'v29 scene with sizeBucket "large" → data-size="large"',
    html,
    ' data-size="large"',
  );
}
// v28 + sizeBucket "large" should STILL not emit data-size — even if
// a user somehow gets the field set on a v28 piece, the byte-identical
// guarantee for v26/v27/v28 holds (the renderer gates emission on
// formatVersion === "v29"). Regression guard.
{
  const html = renderPieceHtml(buildPiece("v28", "large"), renderCtx);
  const tag = extractSceneRootTag(html);
  if (tag && !tag.includes("data-size=")) {
    pass('v28 + sizeBucket "large" still emits no data-size (gate holds)');
  } else if (!tag) {
    fail("v28 + large: could not locate scene root tag at all");
  } else {
    fail(`v28 + "large" leaked data-size on scene root: ${tag}`);
  }
}

// ════════════════════════════════════════════════════════════════
// Section 5 — RENDERER_VERSION bumped to 9
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 5: RENDERER_VERSION >= 9 ───────────────────────");

if (typeof RENDERER_VERSION === "number" && RENDERER_VERSION >= 9) {
  pass(`RENDERER_VERSION >= 9 (got ${RENDERER_VERSION})`);
} else {
  fail(`RENDERER_VERSION expected >= 9, got ${RENDERER_VERSION}`);
}

// ════════════════════════════════════════════════════════════════
// Section 6 — deterministicExport dispatcher forwards _sizeMult
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 6: deterministicExport — _sizeMult dispatch ────");

// The dispatcher reads sceneEl.dataset.size.
assertContains(
  "deterministicExport.ts: reads sceneEl.dataset.size",
  deterministicExportSource,
  "sceneEl.dataset.size",
);
// _sizeMult is written onto props for the canvas renderer.
assertContains(
  "deterministicExport.ts: writes props._sizeMult",
  deterministicExportSource,
  "props._sizeMult = sizeMult",
);
// The 4 bucket-to-multiplier mappings appear in the source. Match the
// exact literals so accidental tweaks (e.g. 1.30 → 1.35) trip the
// guard — multipliers are load-bearing for visual parity.
assertContains(
  "deterministicExport.ts: small → 0.85",
  deterministicExportSource,
  '"small"\n        ? 0.85',
);
assertContains(
  "deterministicExport.ts: large → 1.55",
  deterministicExportSource,
  '"large"\n            ? 1.55',
);
assertContains(
  "deterministicExport.ts: big → 1.3",
  deterministicExportSource,
  '"big"\n              ? 1.3',
);

// ════════════════════════════════════════════════════════════════
// Section 7 — canvas fallback exports cqwClampSized + readSizeMult
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 7: cqwClampSized + readSizeMult helpers ────────");

// Signature with sizeMult as the 5th positional arg.
assertContains(
  "cssAnimationCanvasFallback.ts: cqwClampSized signature includes sizeMult",
  canvasFallbackSource,
  "function cqwClampSized(",
);
assertRegex(
  "cssAnimationCanvasFallback.ts: cqwClampSized takes (min,factor,max,paneWidth,sizeMult)",
  canvasFallbackSource,
  /function cqwClampSized\(\s*min:\s*number,\s*factorCqw:\s*number,\s*max:\s*number,\s*paneWidth:\s*number,\s*sizeMult:\s*number,?\s*\):\s*number/,
);
// readSizeMult helper that defaults to 1 when missing.
assertContains(
  "cssAnimationCanvasFallback.ts: readSizeMult helper exists",
  canvasFallbackSource,
  "function readSizeMult(props",
);

// ════════════════════════════════════════════════════════════════
// Section 8 — 6 anchored renderers all wired
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 8: anchored renderers wired to sizeMult ────────");

// Each of the 6 size-aware anchored canvas renderers must:
//   (a) extract sizeMult once at the top of its body via readSizeMult, AND
//   (b) use ONLY cqwClampSized (not plain cqwClamp) for size calls.
//
// The pre-Phase-4b code had a `const cardW = cqwClamp(...)` per
// renderer; this section guards that none of those leaked back as
// plain cqwClamp during a future edit, since plain cqwClamp would
// silently revert the SizePicker→export wiring.
const anchoredRenderers = [
  "anchoredStatbadgeRenderer",
  "anchoredPolaroidRenderer",
  "anchoredStickerRenderer",
  "anchoredInfocardRenderer",
  "anchoredStampRenderer",
  "anchoredMiniphoneRenderer",
];

function extractRendererBody(src, name) {
  const startRe = new RegExp(`const ${name}: AnimationRenderer = \\(`);
  const startMatch = startRe.exec(src);
  if (!startMatch) return "";
  // Find the closing `};` at column 0 after the start.
  const slice = src.slice(startMatch.index);
  const endIdx = slice.indexOf("\n};");
  if (endIdx === -1) return "";
  return slice.slice(0, endIdx + 3);
}

let anchoredHits = 0;
for (const name of anchoredRenderers) {
  const body = extractRendererBody(canvasFallbackSource, name);
  if (!body) {
    fail(`Section 8: could not locate ${name} body`);
    continue;
  }
  const readsSizeMult = body.includes("const sizeMult = readSizeMult(props);");
  // Count plain cqwClamp(...) vs cqwClampSized(...). Plain occurrences
  // must be ZERO since every size-affected dimension must scale.
  const plainCount = (body.match(/\bcqwClamp\(/g) || []).length;
  const sizedCount = (body.match(/\bcqwClampSized\(/g) || []).length;
  if (readsSizeMult && plainCount === 0 && sizedCount > 0) {
    anchoredHits++;
    pass(
      `${name}: reads sizeMult; ${sizedCount} cqwClampSized; 0 plain cqwClamp`,
    );
  } else {
    fail(
      `${name}: readsSizeMult=${readsSizeMult}, plain cqwClamp=${plainCount}, cqwClampSized=${sizedCount}`,
    );
  }
}
// Roll-up assertion: all 6 anchored renderers must be fully wired.
// This is the test that catches a half-migration (e.g. adding the
// helper but forgetting to migrate one renderer).
assertEq(
  "Section 8: all 6 anchored renderers fully wired to sizeMult",
  anchoredHits,
  6,
);

// ════════════════════════════════════════════════════════════════
// Section 9 — cqwClampSized runtime behaviour
// ════════════════════════════════════════════════════════════════
//
// Imports the canvas-fallback module and pokes a renderer with
// known inputs to confirm sizeMult actually scales the output. We
// can't exercise the canvas drawing directly without a DOM, but we
// CAN run a renderer with a mocked ctx and confirm the dimensions
// it emits scale linearly with sizeMult.
//
// Approach: collect every fillRect / arc / fillText call into a log
// and inspect the geometry. Statbadge is the simplest victim — it
// draws a circle whose radius derives directly from cqwClampSized.

console.log("\n── Section 9: cqwClampSized runtime behaviour ─────────────");

const fallbackModule = await import(
  "../apps/web/src/lib/cssAnimationCanvasFallback.ts"
);
const { ANIMATION_CANVAS_RENDERERS } = fallbackModule;

function makeMockCtx() {
  const log = [];
  const ctx = {
    canvas: { width: 1080, height: 1920 },
    save: () => log.push(["save"]),
    restore: () => log.push(["restore"]),
    beginPath: () => log.push(["beginPath"]),
    closePath: () => log.push(["closePath"]),
    arc: (...args) => log.push(["arc", ...args]),
    rect: (...args) => log.push(["rect", ...args]),
    fillRect: (...args) => log.push(["fillRect", ...args]),
    strokeRect: (...args) => log.push(["strokeRect", ...args]),
    fillText: (...args) => log.push(["fillText", ...args]),
    strokeText: (...args) => log.push(["strokeText", ...args]),
    fill: () => log.push(["fill"]),
    stroke: () => log.push(["stroke"]),
    clip: () => log.push(["clip"]),
    moveTo: (...args) => log.push(["moveTo", ...args]),
    lineTo: (...args) => log.push(["lineTo", ...args]),
    quadraticCurveTo: (...args) => log.push(["quadraticCurveTo", ...args]),
    bezierCurveTo: (...args) => log.push(["bezierCurveTo", ...args]),
    translate: (...args) => log.push(["translate", ...args]),
    rotate: (...args) => log.push(["rotate", ...args]),
    scale: (...args) => log.push(["scale", ...args]),
    setTransform: (...args) => log.push(["setTransform", ...args]),
    measureText: () => ({ width: 50 }),
    drawImage: (...args) => log.push(["drawImage", ...args]),
    clearRect: () => log.push(["clearRect"]),
  };
  // Setters tracked but not asserted on — we only care about geometry.
  Object.defineProperty(ctx, "font", { set() {}, configurable: true });
  Object.defineProperty(ctx, "fillStyle", { set() {}, configurable: true });
  Object.defineProperty(ctx, "strokeStyle", { set() {}, configurable: true });
  Object.defineProperty(ctx, "lineWidth", { set() {}, configurable: true });
  Object.defineProperty(ctx, "textAlign", { set() {}, configurable: true });
  Object.defineProperty(ctx, "textBaseline", { set() {}, configurable: true });
  Object.defineProperty(ctx, "globalAlpha", {
    set() {},
    get() {
      return 1;
    },
    configurable: true,
  });
  Object.defineProperty(ctx, "shadowColor", { set() {}, configurable: true });
  Object.defineProperty(ctx, "shadowBlur", { set() {}, configurable: true });
  Object.defineProperty(ctx, "shadowOffsetX", { set() {}, configurable: true });
  Object.defineProperty(ctx, "shadowOffsetY", { set() {}, configurable: true });
  Object.defineProperty(ctx, "letterSpacing", { set() {}, configurable: true });
  return { ctx, log };
}

const statbadgeRenderer = ANIMATION_CANVAS_RENDERERS["anchored_statbadge"];
const themeStub = {
  ink: "#000",
  bone: "#fff",
  gold: "#c9a23b",
  fontDisplay: "Anton",
  fontMono: "JetBrains Mono",
  fontEditorial: "Fraunces",
  fontBody: "Manrope",
  inkSoft: "#1A1A1A",
  inkCard: "#131313",
  boneMid: "#B8B5AB",
  goldDeep: "#B8860B",
  goldGlow: "#FFD96B",
  alert: "#E63946",
  alertGlow: "#FF6B72",
  success: "#2D6A4F",
  successGlow: "#52B788",
};
const rect = { x: 0, y: 0, w: 1080, h: 1920 };
// sceneElapsed = 2.0s — well past the 0.3s delay + 0.7s entrance so
// the card is at its final size (no transient scale interpolation).
const sceneElapsedSettled = 2.0;

function renderRadius(sizeMult) {
  const { ctx, log } = makeMockCtx();
  statbadgeRenderer(
    ctx,
    rect,
    {
      label: "STAT",
      num: "42",
      sub: "PCT",
      _handX: 0.5,
      _handY: 0.5,
      _sizeMult: sizeMult,
    },
    sceneElapsedSettled,
    themeStub,
  );
  // The first arc call is the filled ink circle (radius = cardW/2 -
  // borderW/2). The card itself is `cqwClampSized(40, 18.2, 200,
  // 1080, sizeMult)` = clamp[40, 196.56 * sizeMult, 200]. At
  // sizeMult=1.0 the inner term lands inside the clamp window:
  // 196.56. Half = 98.28. Subtract borderW/2 = 2.5 (borderW =
  // cqwClampSized(1, 0.52, 5, 1080, sizeMult), inner 5.616 → clamped
  // to upper bound 5 at sizeMult=1.0, /2 = 2.5).
  // → arc radius at sizeMult=1.0 ≈ 98.28 − 2.5 = 95.78.
  //
  // v0.30 Phase 4c — factors re-baselined ×1.30 (14 → 18.2 for the
  // cardW factor, 0.4 → 0.52 for borderW) to match the v0.28.2 CSS
  // upsizing. Pre-Phase-4c the expected radius at sizeMult=1.0 was
  // 73.44; Phase 4c brings the canvas-side factor in line with the
  // CSS-side cqw value. The sizeMult ratio checks below are
  // factor-independent and still hold.
  const arc = log.find(([op]) => op === "arc");
  if (!arc) return null;
  // arc signature: ["arc", cx, cy, radius, startAngle, endAngle]
  return arc[3];
}

const radius1 = renderRadius(1.0);
const radius130 = renderRadius(1.3);
const radius155 = renderRadius(1.55);
const radius85 = renderRadius(0.85);

// medium (1.0x) → ~95.78px radius (v0.30 Phase 4c re-baseline).
assertNear(
  "statbadge runtime: sizeMult=1.0 → radius ≈ 95.78px",
  radius1,
  95.78,
  0.5,
);
// big (1.30x) → 1.3 × radius1.
assertNear(
  "statbadge runtime: sizeMult=1.3 scales radius linearly",
  radius130 / radius1,
  1.3,
  0.01,
);
// large (1.55x) → 1.55 × radius1.
assertNear(
  "statbadge runtime: sizeMult=1.55 scales radius linearly",
  radius155 / radius1,
  1.55,
  0.01,
);

// ════════════════════════════════════════════════════════════════
// Section 10 — Caption line-height honours per-line max font size
// ════════════════════════════════════════════════════════════════
//
// v0.30 Phase 4b (second bug folded into the phase): when an
// emphasis word's emphasisScale pushes its rendered font-size above
// the base, the canvas-fallback caption renderer must give that
// line enough vertical room to contain the scaled glyphs. Pre-Phase-
// 4b the renderer used ONE scalar lineHeight derived from the BASE
// font size and placed baselines at uniform `lineIdx × lineHeight`
// intervals — so a 1.8× scaled emphasis word's TOP edge ended up
// ABOVE the descender of the line above, producing the overlap Prem
// reported:
//
//   "USSE ACHHA ETFS LO IS"   ← descender of this line crashes into…
//   "MAKING CHARGES NAHI"     ← top of the 1.4× scaled CHARGES
//
// CSS-side preview was always fine because CSS line-boxes auto-grow
// to contain the tallest inline element. The canvas had no such
// auto-grow — the fix derives per-line max font sizes, computes
// lineHeights from those, and walks a cumulativeTop down the block.
//
// The test exercises the `word-stack` preset (fontSizePx 50,
// lineHeight 1.15, emphasisScale 1.8, emphasisDisplay "block") with
// the middle word emphasized. That gives 3 lines: small / scaled /
// small. We extract the 3 fillText baseline Y values and assert
// that the TOP of the emphasis line (line 2) sits below the BOTTOM
// (descender region) of the line above (line 1). This is the
// overlap geometry the user saw — pre-Phase-4b, line 2's top was
// ABOVE line 1's descender by ~25 px; post-Phase-4b they're
// cleanly separated.

console.log("\n── Section 10: caption line-height with emphasisScale ─────");

const exportMod = await import(
  "../apps/web/src/lib/deterministicExport.ts"
);
const sharedCaptions = await import(
  "../packages/shared/src/data/captionTemplates.js"
);
const wordStack = sharedCaptions.CAPTION_TEMPLATES["word-stack"];

if (!wordStack) {
  fail("Section 10: word-stack preset not found in CAPTION_TEMPLATES");
} else {
  // Minimal canvas mock — captures fillText ops with their baselines.
  // measureText returns a font-size-proportional advance so the
  // wrap math behaves sensibly without a real glyph database.
  function makeCtx() {
    const ops = [];
    let _font = "16px sans-serif";
    let _fill = "#000";
    const ctx = {
      canvas: { width: 1080, height: 1920 },
      save() {}, restore() {},
      beginPath() {}, closePath() {},
      moveTo() {}, lineTo() {},
      quadraticCurveTo() {}, bezierCurveTo() {},
      rect() {}, arc() {},
      clip() {}, fill() {}, stroke() {},
      fillRect() {}, strokeRect() {},
      translate() {}, rotate() {}, scale() {},
      setTransform() {},
      fillText(text, x, y) {
        ops.push({ text, x, y, font: _font, fill: _fill });
      },
      strokeText() {},
      measureText(text) {
        const m = /(\d+(?:\.\d+)?)px/.exec(_font);
        const sz = m ? parseFloat(m[1]) : 16;
        return { width: sz * 0.55 * text.length };
      },
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; },
    };
    Object.defineProperty(ctx, "font", {
      get() { return _font; },
      set(v) { _font = v; },
    });
    Object.defineProperty(ctx, "fillStyle", {
      get() { return _fill; },
      set(v) { _fill = v; },
    });
    Object.defineProperty(ctx, "strokeStyle", { set() {} });
    Object.defineProperty(ctx, "lineWidth", { set() {} });
    Object.defineProperty(ctx, "lineJoin", { set() {} });
    Object.defineProperty(ctx, "textAlign", { set() {} });
    Object.defineProperty(ctx, "textBaseline", { set() {} });
    Object.defineProperty(ctx, "globalAlpha", { set() {}, get() { return 1; } });
    Object.defineProperty(ctx, "letterSpacing", { set() {} });
    return { ctx, ops };
  }

  // 3-word block, middle emphasized.
  const block = {
    sceneIndex: 1,
    treatment: "default",
    words: [
      { text: "hello", startSec: 0, endSec: 1, emphasis: false },
      { text: "WORLD", startSec: 1, endSec: 2, emphasis: true },
      { text: "here",  startSec: 2, endSec: 3, emphasis: false },
    ],
  };
  const scenesMeta = [{ index: 1, startSec: 0, endSec: 3 }];
  const inputs = {
    track: { blocks: [block] },
    template: wordStack,
    themeAccent: "#E8B41B",
    themeCaptionBg: "#0a0a0a",
    themeCaptionText: "#ffffff",
  };

  const { ctx, ops } = makeCtx();
  exportMod.renderCaptionsToCanvas(ctx, 1080, 1920, 2.5, scenesMeta, inputs);

  // Group fillText ops by rounded baseline Y. word-stack has no
  // dropShadow so every fillText is a body fill, one per piece.
  const baselineGroups = new Map();
  for (const op of ops) {
    const y = Math.round(op.y);
    if (!baselineGroups.has(y)) baselineGroups.set(y, []);
    baselineGroups.get(y).push(op);
  }
  const sortedYs = [...baselineGroups.keys()].sort((a, b) => a - b);

  // word-stack with emphasisDisplay:"block" + middle emphasis → 3
  // visual lines (regression guard mirroring v30_phase4 smoke).
  assertEq(
    "word-stack: 3-word emphasis-middle block produces 3 distinct baselines",
    sortedYs.length,
    3,
  );

  if (sortedYs.length === 3) {
    const [y1, y2, y3] = sortedYs;
    // Each line carries exactly one fillText with the matching text.
    // Identify which baseline holds the emphasis word ("WORLD") so we
    // pick the right font size for the overlap math regardless of
    // future re-ordering. Pieces are upper-cased on the React side
    // for textTransform "uppercase" only; word-stack uses "none" so
    // text stays as-is.
    const findOp = (y) => baselineGroups.get(y).find((o) => o.text.length > 0);
    const op1 = findOp(y1);
    const op2 = findOp(y2);
    const op3 = findOp(y3);
    // Extract per-line font px from the font shorthand.
    const fontPx = (op) => {
      const m = /(\d+(?:\.\d+)?)px/.exec(op.font);
      return m ? parseFloat(m[1]) : 0;
    };
    const px1 = fontPx(op1);
    const px2 = fontPx(op2);
    const px3 = fontPx(op3);

    // The middle line MUST be the emphasis-scaled one (1.8× of 50 = 90px).
    assertNear(
      "word-stack: middle line renders at scaled px (50 × 1.8 = 90)",
      px2,
      90,
      1.5,
    );
    // Outer lines stay at base 50px.
    assertNear("word-stack: line 1 renders at base px 50", px1, 50, 1.5);
    assertNear("word-stack: line 3 renders at base px 50", px3, 50, 1.5);

    // ── THE OVERLAP TEST ─────────────────────────────────────────
    //
    // textBaseline:"alphabetic" puts the baseline at the bottom of
    // the ascent. Approximations used by the renderer:
    //   ascent ratio = 0.82 of font-size
    //   descent     = 0.18 of font-size (the residual)
    //
    // Top of line N's glyphs ≈ baselineN − fontPxN × 0.82
    // Bottom of line N (descender) ≈ baselineN + fontPxN × 0.18
    //
    // Pre-Phase-4b for word-stack with these inputs:
    //   y1 ≈ padY + 50 × 0.82 = padY + 41
    //   y2 ≈ padY + 57.5 + 41 = padY + 98.5      (uniform spacing!)
    // → top of line 2 ≈ 98.5 − 90 × 0.82 = 24.7
    // → bottom of line 1 ≈ 41 + 50 × 0.18 = 50
    // → top(line2) 24.7 < bottom(line1) 50 → OVERLAP of ~25 px.
    //
    // Post-Phase-4b:
    //   y1 ≈ padY + 41
    //   y2 ≈ padY + 57.5 + 90 × 0.82 = padY + 131.3
    // → top of line 2 ≈ 131.3 − 73.8 = 57.5
    // → bottom of line 1 ≈ 50
    // → top(line2) 57.5 > bottom(line1) 50 → no overlap.
    //
    // The assertion: top of line 2 > bottom of line 1.
    const topLine2 = y2 - px2 * 0.82;
    const bottomLine1 = y1 + px1 * 0.18;
    if (topLine2 >= bottomLine1) {
      pass(
        `word-stack: scaled line 2 top (${topLine2.toFixed(1)}) clears line 1 descender (${bottomLine1.toFixed(1)})`,
      );
    } else {
      fail(
        `word-stack: scaled line 2 top (${topLine2.toFixed(1)}) overlaps line 1 descender (${bottomLine1.toFixed(1)}) — emphasis-line height not honoured`,
      );
    }

    // Same check on the bottom side: top of line 3 > bottom of
    // line 2's scaled descender.
    const topLine3 = y3 - px3 * 0.82;
    const bottomLine2 = y2 + px2 * 0.18;
    if (topLine3 >= bottomLine2) {
      pass(
        `word-stack: line 3 top (${topLine3.toFixed(1)}) clears scaled line 2 descender (${bottomLine2.toFixed(1)})`,
      );
    } else {
      fail(
        `word-stack: line 3 top (${topLine3.toFixed(1)}) overlaps scaled line 2 descender (${bottomLine2.toFixed(1)})`,
      );
    }

    // The gap from baseline 1 → 2 must reflect the scaled line's
    // height contribution. Expected ≈ lineHeight × base + ascent
    // delta = 57.5 + (90 − 50) × 0.82 = 90.3 px. Pre-Phase-4b it
    // was 57.5 — the regression guard catches that exact value if
    // someone reverts the per-line math.
    const gap12 = y2 - y1;
    assertNear(
      "word-stack: baseline gap line1→line2 reflects scaled line height (~90)",
      gap12,
      90.3,
      3,
    );
  }
}


// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n──────────────────────────────────────────────────────────────\n${passes} passed, ${failures} failed\n`,
);
if (failures > 0) process.exit(1);
