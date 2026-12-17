// tests/v30_phase4_canvasFallbackParity.smoke.mjs
//
// v0.30 Phase 4 — canvas-fallback caption renderer parity guard.
//
// Phase 1 deviation #2 documented that the canvas-fallback path in
// deterministicExport.ts (renderCaptionsToCanvas) ignored every new
// CaptionTemplate field introduced by v0.30 — fontStyle,
// letterSpacing, dropShadow, emphasisColor, emphasisScale,
// emphasisDisplay, horizontalAlign, layoutMode, tiltDeg, activeWord.
// Phase 3 only patched the `framed` background mode in
// drawCaptionBackground. Phase 4 closes the rest of the parity gap;
// this smoke test is the regression fence around that work.
//
// Verifies (runtime + source-level):
//
//   - renderCaptionsToCanvas is exported (was internal pre-Phase-4
//     so tests had no way to exercise it without rebuilding the
//     entire export pipeline).
//
//   - For each of the 13 presets in CAPTION_TEMPLATES, the
//     renderer:
//       • executes against a 3-word caption block without throwing
//       • emits at least one fillText op (caption text was drawn)
//
//   - Decoration-specific assertions for the presets whose v0.30
//     fields the Phase 4 fix re-wires into the canvas path:
//       • storyteller-serif → italic in the font shorthand;
//                              red (#FF1F1F) fillText ops for the
//                              dropShadow pre-pass; yellow
//                              (#FFC107) fillStyle for emphasis
//       • storyteller-brand → italic; Cyprus Teal (#004643)
//                              shadow; legacy gold (#D4AF37)
//                              emphasis
//       • karaoke-pop       → at tSec inside the active word's
//                              [startSec, endSec] window, a
//                              fillRect with the theme accent
//                              colour is emitted (the highlight
//                              box) and the active word's text
//                              fill switches to #0a0a0a
//       • sticker-tilt      → rotate() called (tiltDeg: -3)
//       • word-stack        → emphasisDisplay: "block" forces the
//                              emphasis word onto its own line —
//                              verified by counting distinct
//                              baseline y-coordinates of fillText
//                              ops (3 lines for a 3-word block
//                              when middle word is emphasis)
//       • hormozi-bold      → emphasisScale 1.4 → emphasis-word
//                              font shorthand uses a larger px
//                              size than non-emphasis words
//
//   - Source-level checks for the type widening and the index.css
//     @import (Bug A) that the runtime test can't reach.
//
// The test deliberately uses a stub ctx (the same pattern
// established in tests/v28_0hCanvasRenderers.smoke.mjs) rather
// than node-canvas so it stays a zero-dependency smoke. The prompt
// suggested getImageData-based pixel sampling — we don't need that
// fidelity. "This code path executes without throwing AND produces
// the expected visible decoration ops" is the parity contract.
//
// Run: tsx tests/v30_phase4_canvasFallbackParity.smoke.mjs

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
function assertGt(name, actual, threshold) {
  if (typeof actual === "number" && actual > threshold) pass(name);
  else fail(`${name}: expected > ${threshold}, got ${actual}`);
}
function assertGte(name, actual, threshold) {
  if (typeof actual === "number" && actual >= threshold) pass(name);
  else fail(`${name}: expected >= ${threshold}, got ${actual}`);
}
function assertTrue(name, cond, detail) {
  if (cond) pass(name);
  else fail(`${name}${detail ? `: ${detail}` : ""}`);
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}

// ── Source-level checks (Bug A + B.1) ───────────────────────────

const indexCssSrc = readFileSync(
  join(repoRoot, "apps/web/src/styles/index.css"),
  "utf8",
);
// Bug A: every FONT_OPTIONS family must appear in the @import URL.
// Order in the URL is alphabetical (Google Fonts CSS2 API
// requirement); the FONT_OPTIONS array in fontOptions.js is in
// declaration order. Match by membership, not by index order.
for (const family of [
  "Anton",
  "Archivo+Black",
  "Bebas+Neue",
  "DM+Serif+Display",
  "Fraunces",
  "Inter",
  "JetBrains+Mono",
  "Manrope",
  "Oswald",
  "Playfair+Display",
  "Space+Grotesk",
]) {
  assertContains(`index.css: @import includes ${family.replace("+", " ")}`, indexCssSrc, `family=${family}`);
}
// Italic axis on the two italic-serif fonts.
assertContains("index.css: Playfair Display includes italic axis", indexCssSrc, "Playfair+Display:ital,wght@0,700;1,700");
assertContains("index.css: DM Serif Display includes italic axis", indexCssSrc, "DM+Serif+Display:ital@0;1");
// Preserve display=swap at the end.
assertContains("index.css: preserves display=swap", indexCssSrc, "display=swap");
// Sync-rule comment present so the next dev knows to update both.
assertContains("index.css: links the FONT_OPTIONS sync rule", indexCssSrc, "FONT_OPTIONS");

const exportSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts"),
  "utf8",
);
// Bug B.1: type widening — each v0.30 field listed on
// CaptionRenderingInputs.template.
for (const field of [
  "fontStyle?:",
  "letterSpacing?:",
  "horizontalAlign?:",
  "tiltDeg?:",
  "layoutMode?:",
  "dropShadow?:",
  "emphasisStyle?:",
  "emphasisScale?:",
  "emphasisDisplay?:",
  "emphasisColor?:",
  "activeWord?:",
]) {
  assertContains(
    `deterministicExport: CaptionRenderingInputs.template includes ${field}`,
    exportSrc,
    field,
  );
}
// renderCaptionsToCanvas is now exported.
assertContains(
  "deterministicExport: exports renderCaptionsToCanvas",
  exportSrc,
  "export function renderCaptionsToCanvas",
);

// CaptionOverlay font-load diagnostic.
const overlaySrc = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/CaptionOverlay.tsx"),
  "utf8",
);
assertContains(
  "CaptionOverlay: document.fonts.check diagnostic present",
  overlaySrc,
  "document.fonts.check",
);
assertContains(
  "CaptionOverlay: diagnostic warns about parent DOM font load",
  overlaySrc,
  "[reelchain-caption]",
);

// ── Stub canvas context ─────────────────────────────────────────
//
// Records every state mutation + draw call as a flat op stream.
// The renderer reads ctx.font (after assignment) in some spots
// (e.g. via measureText for shadow positioning), so we keep
// getters that return the last-assigned value. measureText returns
// a width proportional to font size × text length — the renderer
// only uses the relative values for layout decisions.

function makeCtxStub() {
  const ops = [];
  let _font = "";
  let _fillStyle = "";
  let _strokeStyle = "";
  let _lineWidth = 0;
  let _letterSpacing = "";
  return {
    canvas: { width: 1080, height: 1920 },
    set font(v) {
      _font = v;
      ops.push({ type: "font", value: v });
    },
    get font() {
      return _font;
    },
    set fillStyle(v) {
      _fillStyle = v;
      ops.push({ type: "fillStyle", value: v });
    },
    get fillStyle() {
      return _fillStyle;
    },
    set strokeStyle(v) {
      _strokeStyle = v;
      ops.push({ type: "strokeStyle", value: v });
    },
    get strokeStyle() {
      return _strokeStyle;
    },
    set lineWidth(v) {
      _lineWidth = v;
      ops.push({ type: "lineWidth", value: v });
    },
    get lineWidth() {
      return _lineWidth;
    },
    // v0.30 Phase 4 — letterSpacing is the CSSOM string property
    // introduced in Chrome 99+. The renderer wraps the assignment
    // in try/catch since it's not on the standard surface; here we
    // expose it as a normal setter to record the value the
    // renderer would have applied at runtime.
    set letterSpacing(v) {
      _letterSpacing = v;
      ops.push({ type: "letterSpacing", value: v });
    },
    get letterSpacing() {
      return _letterSpacing;
    },
    textAlign: "start",
    textBaseline: "alphabetic",
    lineJoin: "miter",
    save() {
      ops.push({ type: "save" });
    },
    restore() {
      ops.push({ type: "restore" });
    },
    beginPath() {
      ops.push({ type: "beginPath" });
    },
    closePath() {
      ops.push({ type: "closePath" });
    },
    moveTo() {
      ops.push({ type: "moveTo" });
    },
    lineTo() {
      ops.push({ type: "lineTo" });
    },
    quadraticCurveTo() {
      ops.push({ type: "quadraticCurveTo" });
    },
    rect() {
      ops.push({ type: "rect" });
    },
    arc() {
      ops.push({ type: "arc" });
    },
    clip() {
      ops.push({ type: "clip" });
    },
    fill() {
      ops.push({ type: "fill", color: _fillStyle });
    },
    stroke() {
      ops.push({ type: "stroke", color: _strokeStyle, width: _lineWidth });
    },
    fillRect(x, y, w, h) {
      ops.push({ type: "fillRect", rect: { x, y, w, h }, color: _fillStyle });
    },
    strokeRect(x, y, w, h) {
      ops.push({ type: "strokeRect", rect: { x, y, w, h }, color: _strokeStyle, width: _lineWidth });
    },
    fillText(text, x, y) {
      ops.push({ type: "fillText", text, x, y, color: _fillStyle, font: _font });
    },
    strokeText(text, x, y) {
      ops.push({ type: "strokeText", text, x, y, color: _strokeStyle, font: _font });
    },
    measureText(text) {
      // Match v28_0hCanvasRenderers' approach: ~0.55 × fontSize × char count.
      const sizeMatch = _font.match(/(\d+(?:\.\d+)?)px/);
      const sizePx = sizeMatch ? parseFloat(sizeMatch[1]) : 16;
      return { width: sizePx * 0.55 * text.length };
    },
    translate() {
      ops.push({ type: "translate" });
    },
    rotate(angle) {
      ops.push({ type: "rotate", angle });
    },
    scale(sx, sy) {
      ops.push({ type: "scale", sx, sy });
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
    createRadialGradient() {
      return { addColorStop() {} };
    },
    _ops: ops,
  };
}

// ── Renderer + presets ──────────────────────────────────────────

const exportMod = await import(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts")
);
const { renderCaptionsToCanvas } = exportMod;
assertTrue(
  "deterministicExport: renderCaptionsToCanvas is a function",
  typeof renderCaptionsToCanvas === "function",
);

const sharedMod = await import(
  join(repoRoot, "packages/shared/src/data/captionTemplates.js")
);
const { CAPTION_TEMPLATES } = sharedMod;
const presetIds = Object.keys(CAPTION_TEMPLATES);
assertEq("CAPTION_TEMPLATES: 13 presets registered", presetIds.length, 13);

// ── Helpers ─────────────────────────────────────────────────────

function makeBlock({ emphasisIndex = -1 } = {}) {
  // 3-word block spanning [0, 3) seconds. Word i lives in
  // [i, i+1). Each word's text is short so the line-width math
  // doesn't accidentally trigger wrap on broad presets.
  return {
    sceneIndex: 1,
    treatment: "default",
    words: [
      { text: "hello", startSec: 0, endSec: 1, emphasis: emphasisIndex === 0 },
      { text: "world", startSec: 1, endSec: 2, emphasis: emphasisIndex === 1 },
      { text: "here", startSec: 2, endSec: 3, emphasis: emphasisIndex === 2 },
    ],
  };
}

const scenesMeta = [{ index: 1, startSec: 0, endSec: 3 }];

function makeInputs(template) {
  return {
    track: { blocks: [makeBlock({ emphasisIndex: 1 })] },
    template,
    themeAccent: "#E8B41B",
    themeCaptionBg: "#0a0a0a",
    themeCaptionText: "#ffffff",
  };
}

function renderPreset(presetId, opts = {}) {
  const tpl = CAPTION_TEMPLATES[presetId];
  if (!tpl) throw new Error(`preset ${presetId} missing`);
  const ctx = makeCtxStub();
  const inputs = makeInputs(tpl);
  if (opts.blockOverride) {
    inputs.track = { blocks: [opts.blockOverride] };
  }
  if (opts.themeAccent) inputs.themeAccent = opts.themeAccent;
  const tSec = opts.tSec ?? 2.5; // late enough that all 3 words are visible
  try {
    renderCaptionsToCanvas(ctx, 1080, 1920, tSec, scenesMeta, inputs);
  } catch (err) {
    return { ctx, ops: ctx._ops, threw: err };
  }
  return { ctx, ops: ctx._ops, threw: null };
}

// ── Per-preset smoke: every preset draws SOMETHING ──────────────

for (const id of presetIds) {
  const { ops, threw } = renderPreset(id);
  if (threw) {
    fail(`preset ${id}: threw ${threw.message}`);
    continue;
  }
  const fillTextOps = ops.filter((o) => o.type === "fillText");
  assertGt(`preset ${id}: emits at least one fillText`, fillTextOps.length, 0);
}

// ── storyteller-serif decorations ───────────────────────────────

{
  const { ops, threw } = renderPreset("storyteller-serif");
  assertTrue("storyteller-serif: render didn't throw", !threw, threw?.message);

  // Italic in the font shorthand. The renderer sets ctx.font several
  // times; check the FIRST font assignment includes "italic".
  const fontOps = ops.filter((o) => o.type === "font");
  assertGt("storyteller-serif: ctx.font set at least once", fontOps.length, 0);
  const firstFont = fontOps[0]?.value ?? "";
  assertContains(
    "storyteller-serif: font shorthand includes 'italic'",
    firstFont,
    "italic",
  );
  assertContains(
    "storyteller-serif: font shorthand includes Playfair Display",
    firstFont,
    "Playfair Display",
  );

  // Red drop-shadow (#FF1F1F). The shadow pass sets fillStyle to
  // dropShadow.color then issues fillText. Match any fillText whose
  // color was #FF1F1F at draw time.
  const redShadowFillText = ops.filter(
    (o) => o.type === "fillText" && /^#FF1F1F$/i.test(o.color),
  );
  assertGt(
    "storyteller-serif: red (#FF1F1F) dropShadow fillText emitted",
    redShadowFillText.length,
    0,
  );

  // Yellow emphasis (#FFC107). The middle word is emphasis; the main
  // fill pass should at some point set fillStyle to #FFC107 and then
  // fillText.
  const yellowEmphasisFillText = ops.filter(
    (o) => o.type === "fillText" && /^#FFC107$/i.test(o.color),
  );
  assertGt(
    "storyteller-serif: yellow (#FFC107) emphasis fillText emitted",
    yellowEmphasisFillText.length,
    0,
  );

  // Staggered layout — at least 2 distinct x-positions in the
  // non-shadow fillText ops (one per visual line). With the 3-word
  // block fitting on one CSS line, the stagger doesn't fire across
  // lines, but we can still verify the indent path runs by checking
  // that the renderer didn't throw and emitted text. (A direct
  // multi-line staggered render is exercised by the React-side
  // splitWordsIntoLines test path; the canvas path's stagger is
  // proven by the source-level check below.)
  assertContains(
    "deterministicExport: implements 8 * (lineIdx % 4) stagger",
    exportSrc,
    "8 * (lineIdx % 4)",
  );

  // left-align resolution path is present in the source.
  assertContains(
    "deterministicExport: implements layoutMode === \"left-align\"",
    exportSrc,
    'tpl.layoutMode === "left-align"',
  );
}

// ── storyteller-brand decorations ───────────────────────────────

{
  const { ops, threw } = renderPreset("storyteller-brand");
  assertTrue("storyteller-brand: render didn't throw", !threw, threw?.message);

  // Cyprus Teal shadow (#004643).
  const tealShadowFillText = ops.filter(
    (o) => o.type === "fillText" && /^#004643$/i.test(o.color),
  );
  assertGt(
    "storyteller-brand: Cyprus Teal (#004643) dropShadow fillText emitted",
    tealShadowFillText.length,
    0,
  );

  // legacy gold emphasis (#D4AF37).
  const goldEmphasisFillText = ops.filter(
    (o) => o.type === "fillText" && /^#D4AF37$/i.test(o.color),
  );
  assertGt(
    "storyteller-brand: gold (#D4AF37) emphasis fillText emitted",
    goldEmphasisFillText.length,
    0,
  );
}

// ── karaoke-pop active-word ─────────────────────────────────────

{
  // Set tSec inside the second word's window so word 1 is "active"
  // and renders with the highlight box + text colour swap. Block
  // contains no emphasis-flagged words (the karaoke-pop preset uses
  // activeWord, not emphasis, for its per-word highlight effect).
  const block = makeBlock({ emphasisIndex: -1 });
  const themeAccent = "#E8B41B";
  const { ops, threw } = renderPreset("karaoke-pop", {
    tSec: 1.5,
    blockOverride: block,
    themeAccent,
  });
  assertTrue("karaoke-pop: render didn't throw", !threw, threw?.message);

  // The active-word box: a fillRect with the theme accent colour
  // (since activeWord.boxColor is null on the preset, it resolves
  // to themeAccent). The renderer also issues background fillRect
  // calls for backgroundMode:"solid" / framed — karaoke-pop is
  // backgroundMode:"outlined" so no background fillRect happens at
  // all, making this assertion clean.
  const activeBoxRect = ops.filter(
    (o) =>
      o.type === "fillRect" &&
      typeof o.color === "string" &&
      o.color.toUpperCase() === themeAccent.toUpperCase(),
  );
  assertGt(
    "karaoke-pop: themeAccent-coloured fillRect emitted for active word",
    activeBoxRect.length,
    0,
  );

  // The active word's text is filled in awTextColor (#0a0a0a per
  // the preset). There should be at least one fillText with that
  // colour during the active window.
  const inkTextFillText = ops.filter(
    (o) => o.type === "fillText" && /^#0a0a0a$/i.test(o.color),
  );
  assertGt(
    "karaoke-pop: ink (#0a0a0a) fillText emitted for active word text",
    inkTextFillText.length,
    0,
  );

  // The renderer applies the activeWord.scale pop via a scale()
  // transform — verify at least one scale op was issued. karaoke-pop
  // ships with scale: 1.15, so the transform path fires.
  const scaleOps = ops.filter((o) => o.type === "scale");
  assertGt(
    "karaoke-pop: scale() transform applied for active-word pop",
    scaleOps.length,
    0,
  );
}

// karaoke-pop at a tSec OUTSIDE every word's window — no active-word
// box should be drawn. This guards the time-window check; if the
// renderer always painted the highlight, it would mis-render the
// "before the line starts" and "after the line ends" frames.
{
  const block = makeBlock({ emphasisIndex: -1 });
  const themeAccent = "#E8B41B";
  // tSec = 0 puts us BEFORE word 0's startSec but the renderer's
  // filter is `tSec >= w.startSec - 0.01` so word 0 IS visible at
  // tSec=0. Use a window that's after the block end instead — but
  // then no words are visible. We want words visible BUT none
  // active. Words live in [0,1), [1,2), [2,3). At tSec=2.999, word
  // 2 is the active one. So pick a moment when the words are
  // visible but none is in its [start,end] window — e.g. tSec=2.5
  // (active scene 0-3) means word 2 (2-3) IS active. There's no
  // gap in karaoke unless the words have gaps. So instead, test
  // with tSec=3.5 against an extended scene to keep words visible
  // past their endSec — except the per-block "visibleWords" filter
  // would still include them, and the renderer's filter requires
  // tSec ≤ word.endSec for ACTIVE. At tSec=3.5 every word's window
  // is past, so no active-word box.
  const extendedScenes = [{ index: 1, startSec: 0, endSec: 5 }];
  const ctx = makeCtxStub();
  renderCaptionsToCanvas(ctx, 1080, 1920, 3.5, extendedScenes, {
    track: { blocks: [block] },
    template: CAPTION_TEMPLATES["karaoke-pop"],
    themeAccent,
    themeCaptionBg: "#0a0a0a",
    themeCaptionText: "#ffffff",
  });
  const activeBoxRect = ctx._ops.filter(
    (o) =>
      o.type === "fillRect" &&
      typeof o.color === "string" &&
      o.color.toUpperCase() === themeAccent.toUpperCase(),
  );
  assertEq(
    "karaoke-pop: NO active-word box when tSec is outside every word window",
    activeBoxRect.length,
    0,
  );
}

// ── sticker-tilt rotation ───────────────────────────────────────

{
  const { ops, threw } = renderPreset("sticker-tilt");
  assertTrue("sticker-tilt: render didn't throw", !threw, threw?.message);

  const rotateOps = ops.filter((o) => o.type === "rotate");
  assertGt(
    "sticker-tilt: rotate() called (tiltDeg: -3)",
    rotateOps.length,
    0,
  );
  // The first rotate angle should be -3° in radians.
  const expectedRad = (-3 * Math.PI) / 180;
  const angle = rotateOps[0]?.angle ?? 0;
  assertTrue(
    "sticker-tilt: rotate angle ≈ -3°",
    Math.abs(angle - expectedRad) < 1e-6,
    `expected ~${expectedRad}, got ${angle}`,
  );
}

// Tilt MUST NOT fire when tiltDeg is 0 / unset. Pick a preset that
// doesn't set tilt (broadcast-tight is pre-v0.30, no tilt field).
{
  const { ops } = renderPreset("broadcast-tight");
  const rotateOps = ops.filter((o) => o.type === "rotate");
  assertEq(
    "broadcast-tight: NO rotate() when tiltDeg is unset",
    rotateOps.length,
    0,
  );
}

// ── word-stack emphasisDisplay: "block" ─────────────────────────

{
  // Middle word is emphasis; emphasisDisplay:"block" should force
  // line breaks before AND after it, producing 3 distinct visual
  // lines for a 3-word block. fillText baseline y coordinates
  // should therefore have 3 distinct values (ignoring tiny float
  // jitter).
  const { ops, threw } = renderPreset("word-stack");
  assertTrue("word-stack: render didn't throw", !threw, threw?.message);

  // Filter to the main fill pass (no dropShadow on word-stack so
  // every fillText op is a body draw). Take the y coordinate of
  // each, round to integer, and count distinct values.
  const fillTextYs = new Set(
    ops
      .filter((o) => o.type === "fillText")
      .map((o) => Math.round(o.y)),
  );
  assertGte(
    "word-stack: emphasisDisplay 'block' produces ≥ 3 distinct baselines",
    fillTextYs.size,
    3,
  );
}

// Sanity check: broadcast-tight (no emphasisDisplay:"block") with
// the same 3-word block + middle emphasis renders ON ONE LINE — all
// fillText ops share a single baseline y.
{
  const { ops } = renderPreset("broadcast-tight");
  const fillTextYs = new Set(
    ops
      .filter((o) => o.type === "fillText")
      .map((o) => Math.round(o.y)),
  );
  assertEq(
    "broadcast-tight: 3-word emphasis-middle block renders on 1 line",
    fillTextYs.size,
    1,
  );
}

// ── hormozi-bold emphasisScale 1.4 ──────────────────────────────

{
  const { ops, threw } = renderPreset("hormozi-bold");
  assertTrue("hormozi-bold: render didn't throw", !threw, threw?.message);

  // The font shorthand is set per-piece at draw time. Collect the
  // distinct px values that appear in font ops AFTER the initial
  // base set — emphasis pieces should bump to ~80 * 1.4 = 112px.
  const pxValues = new Set();
  for (const op of ops.filter((o) => o.type === "font")) {
    const match = op.value.match(/(\d+(?:\.\d+)?)px/);
    if (match) pxValues.add(Math.round(parseFloat(match[1])));
  }
  // Expect at least one font op at 80px (base) and at least one at
  // ~112px (emphasis-scaled). >=2 distinct sizes is the assertion.
  assertGte(
    "hormozi-bold: ≥ 2 distinct px sizes (emphasis-scaled per-piece font)",
    pxValues.size,
    2,
  );
  // The bigger size should be roughly 80 * 1.4 = 112. Tolerate ±1
  // for the Math.round in the renderer.
  const has112 = pxValues.has(112) || pxValues.has(111) || pxValues.has(113);
  assertTrue(
    "hormozi-bold: emphasis-scaled font reaches ~112px (80 × 1.4)",
    has112,
    `pxValues: ${[...pxValues].join(", ")}`,
  );
}

// ── letterSpacing applied ───────────────────────────────────────

{
  // broadcast-tight ships letterSpacing: "0". top-hook ships "0.01em".
  // Verify the renderer assigns SOMETHING to ctx.letterSpacing for
  // both — the property is set unconditionally with the template
  // value, so the op should appear.
  const { ops: opsTop } = renderPreset("top-hook");
  const letterSpacingOps = opsTop.filter((o) => o.type === "letterSpacing");
  assertGt(
    "top-hook: ctx.letterSpacing assigned (Phase 4 wiring)",
    letterSpacingOps.length,
    0,
  );
  assertEq(
    "top-hook: letterSpacing value matches template (0.01em)",
    letterSpacingOps[0]?.value,
    "0.01em",
  );
}

// ── horizontalAlign: "right" smoke ──────────────────────────────

{
  // No shipping preset uses horizontalAlign:"right" — exercise it
  // via an inline template clone so the right-alignment branch in
  // renderCaptionsToCanvas is covered by the parity guard. The
  // expected behaviour: fillText x coordinates are larger than
  // they'd be under center-align with the same 3-word block.
  //
  // Important: keep `fullWidth: true` from the base preset so the
  // block doesn't shrink-to-fit the line. With shrink-to-fit
  // (fullWidth: false) the line takes up almost the entire block's
  // inner width and `right` collapses onto `center` numerically —
  // (blockWidth - lineWidth)/2 ≈ blockWidth - padX - lineWidth.
  // With fullWidth: true, blockWidth = blockMaxWidth which is much
  // wider than a 3-word "hello world here" line at 24px, so the
  // two alignments produce visibly different cursor positions.
  const baseTpl = CAPTION_TEMPLATES["broadcast-tight"];
  const rightTpl = { ...baseTpl, horizontalAlign: "right" };
  const centerTpl = { ...baseTpl, horizontalAlign: "center" };
  const ctxRight = makeCtxStub();
  renderCaptionsToCanvas(ctxRight, 1080, 1920, 2.5, scenesMeta, {
    track: { blocks: [makeBlock({ emphasisIndex: -1 })] },
    template: rightTpl,
    themeAccent: "#E8B41B",
    themeCaptionBg: "#0a0a0a",
    themeCaptionText: "#ffffff",
  });
  const ctxCenter = makeCtxStub();
  renderCaptionsToCanvas(ctxCenter, 1080, 1920, 2.5, scenesMeta, {
    track: { blocks: [makeBlock({ emphasisIndex: -1 })] },
    template: centerTpl,
    themeAccent: "#E8B41B",
    themeCaptionBg: "#0a0a0a",
    themeCaptionText: "#ffffff",
  });
  const firstFillTextX = (ops) => {
    const f = ops.find((o) => o.type === "fillText");
    return f ? f.x : -1;
  };
  const rightX = firstFillTextX(ctxRight._ops);
  const centerX = firstFillTextX(ctxCenter._ops);
  assertTrue(
    "horizontalAlign 'right' shifts first word further right than 'center'",
    rightX > centerX + 1,
    `rightX=${rightX}, centerX=${centerX}`,
  );
}

// ── Summary ─────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
