// tests/v30_phase4c_canvasFallbackCompleteness.smoke.mjs
//
// v0.30 Phase 4c — Canvas-fallback completeness.
//
// Five gaps closed between the React/CSS preview and the
// canvas-fallback export pipeline:
//
//   1. SIX anchored renderers re-baselined ×1.30 to match the
//      v0.28.2 CSS upsizing — the canvas was still painting at the
//      pre-v0.28.2 reference factors, so tainted MP4 exports of the
//      "Medium" size bucket rendered every anchored card ~23% smaller
//      than the live preview.
//
//   2. + 3. Two new canvas renderers (`anchored_coinstack`,
//      `anchored_scroll`) wired into the dispatch registry. These
//      CSS cards have shipped since v0.28.0b but the canvas pipeline
//      silently skipped them — v28_0gExportTrace.smoke.mjs's
//      `knownMissing` list explicitly flagged this as a deferred
//      gap. Registry count moves 16 → 18.
//
//   4. `dropShadow.blur > 0` now branches to native canvas shadow
//      (`ctx.shadowBlur` + `ctx.shadowColor`) rather than rendering
//      a hard-edged offset copy. blur === 0 keeps the byte-identical
//      offset-pass behaviour the storyteller presets ship with.
//
//   5. `emphasisStyle: "underline"` and `"highlight"` are now
//      painted as decoration passes around the existing colour-only
//      fill — underline via a fillRect bar below the baseline,
//      highlight via a fillRect rect behind the glyphs in the
//      emphasis colour.
//
// Coverage (~35 assertions):
//   Section 1. Factor re-baseline ×1.30                  (6 asserts)
//   Section 2. ANIMATION_CANVAS_RENDERERS — new keys     (4 asserts)
//   Section 3. anchoredCoinstackRenderer runtime         (4 asserts)
//   Section 4. anchoredScrollRenderer runtime            (5 asserts)
//   Section 5. dropShadow.blur > 0 native-shadow branch  (3 asserts)
//   Section 6. emphasisStyle: "underline" post-pass      (2 asserts)
//   Section 7. emphasisStyle: "highlight" pre-pass       (3 asserts)
//   Section 8. Anchored regression guard — all 8 draw    (8 asserts)
//
// Run: tsx tests/v30_phase4c_canvasFallbackCompleteness.smoke.mjs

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
  else fail(`${name}: expected ≥ ${threshold}, got ${actual}`);
}
function assertNear(name, actual, expected, tolerance) {
  if (
    typeof actual === "number" &&
    Number.isFinite(actual) &&
    Math.abs(actual - expected) <= tolerance
  ) {
    pass(name);
  } else {
    fail(`${name}: expected ${expected} ± ${tolerance}, got ${actual}`);
  }
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? ` (${hint})` : ""}`);
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}

// ════════════════════════════════════════════════════════════════
// Section 1 — Factor re-baseline ×1.30
// ════════════════════════════════════════════════════════════════
//
// For each of the 6 anchored renderers, regex-extract the cardW
// `cqwClampSized(min, factor, max, rect.w, sizeMult)` call from
// the renderer's body and assert the FACTOR equals the expected
// ×1.30 value within 0.01. Spec table:
//
//   statbadge   14   → 18.2
//   polaroid    16   → 20.8
//   sticker     13   → 16.9
//   infocard    17   → 22.1
//   stamp       14   → 18.2
//   miniphone   10   → 13
//
// These match the CSS cardW values in cssAnimationLibrary.ts post-
// v0.28.2 upsizing — the canvas factors had been left at the pre-
// upsizing values until Phase 4c.

console.log("\n── Section 1: cardW factor re-baseline ×1.30 ───────────────");

const fallbackSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/cssAnimationCanvasFallback.ts"),
  "utf8",
);

function extractRendererBody(src, name) {
  const startRe = new RegExp(
    `^const ${name}: AnimationRenderer = \\(`,
    "m",
  );
  const m = startRe.exec(src);
  if (!m) return "";
  const fnStart = m.index;
  const fnEnd = src.indexOf("\n};\n", fnStart);
  return fnEnd === -1 ? "" : src.slice(fnStart, fnEnd);
}

function firstCardWFactor(body) {
  // The first `cqwClampSized(min, factor, max, rect.w, sizeMult)`
  // assigned to `cardW` in the renderer body.
  const re =
    /const\s+cardW\s*=\s*cqwClampSized\(\s*-?\d+(?:\.\d+)?\s*,\s*(-?\d+(?:\.\d+)?)\s*,/;
  const m = re.exec(body);
  return m ? parseFloat(m[1]) : NaN;
}

const RENDERERS_TO_FACTOR = [
  ["anchoredStatbadgeRenderer", 18.2],
  ["anchoredPolaroidRenderer", 20.8],
  ["anchoredStickerRenderer", 16.9],
  ["anchoredInfocardRenderer", 22.1],
  ["anchoredStampRenderer", 18.2],
  ["anchoredMiniphoneRenderer", 13],
];
for (const [name, expected] of RENDERERS_TO_FACTOR) {
  const body = extractRendererBody(fallbackSrc, name);
  const factor = firstCardWFactor(body);
  assertNear(
    `${name}: cardW factor is ${expected} (×1.30 of pre-Phase-4c value)`,
    factor,
    expected,
    0.01,
  );
}

// ════════════════════════════════════════════════════════════════
// Section 2 — ANIMATION_CANVAS_RENDERERS has new keys
// ════════════════════════════════════════════════════════════════
//
// Registry size moves 16 → 18. Both new keys are present and the
// values are functions (callable from the dispatch path).

console.log("\n── Section 2: registry has anchored_coinstack + scroll ─────");

const mod = await import(
  join(repoRoot, "apps/web/src/lib/cssAnimationCanvasFallback.ts")
);
const REG = mod.ANIMATION_CANVAS_RENDERERS;

assertEq(
  "registry: exactly 18 entries (16 + Phase 4c additions)",
  Object.keys(REG).length,
  18,
);
assertTrue(
  "registry: anchored_coinstack key present",
  Object.prototype.hasOwnProperty.call(REG, "anchored_coinstack"),
);
assertTrue(
  "registry: anchored_scroll key present",
  Object.prototype.hasOwnProperty.call(REG, "anchored_scroll"),
);
assertTrue(
  "registry: both new entries are callable functions",
  typeof REG.anchored_coinstack === "function" &&
    typeof REG.anchored_scroll === "function",
);

// ════════════════════════════════════════════════════════════════
// Shared test fixtures — stub ctx + theme
// ════════════════════════════════════════════════════════════════
//
// Records every state mutation + draw call as a flat op stream
// (mirroring tests/v28_0hCanvasRenderers.smoke.mjs and Phase 4 /
// Phase 4b). measureText returns a font-size-proportional advance
// so the renderers' layout math behaves sensibly without a real
// glyph database.

function makeCtxStub() {
  const ops = [];
  let _font = "";
  let _fillStyle = "";
  let _strokeStyle = "";
  let _lineWidth = 0;
  let _alpha = 1;
  let _shadowColor = "rgba(0,0,0,0)";
  let _shadowBlur = 0;
  let _shadowOffsetX = 0;
  let _shadowOffsetY = 0;
  let _letterSpacing = "";
  const ctx = {
    canvas: { width: 1080, height: 1920 },
    textAlign: "start",
    textBaseline: "alphabetic",
    lineJoin: "miter",
    save() { ops.push({ type: "save" }); },
    restore() { ops.push({ type: "restore" }); },
    beginPath() { ops.push({ type: "beginPath" }); },
    closePath() { ops.push({ type: "closePath" }); },
    moveTo() { ops.push({ type: "moveTo" }); },
    lineTo() { ops.push({ type: "lineTo" }); },
    quadraticCurveTo() { ops.push({ type: "quadraticCurveTo" }); },
    bezierCurveTo() { ops.push({ type: "bezierCurveTo" }); },
    rect() { ops.push({ type: "rect" }); },
    arc() { ops.push({ type: "arc" }); },
    clip() { ops.push({ type: "clip" }); },
    fill() { ops.push({ type: "fill", color: _fillStyle, alpha: _alpha }); },
    stroke() {
      ops.push({ type: "stroke", color: _strokeStyle, width: _lineWidth, alpha: _alpha });
    },
    fillRect(x, y, w, h) {
      ops.push({ type: "fillRect", rect: { x, y, w, h }, color: _fillStyle, alpha: _alpha });
    },
    strokeRect(x, y, w, h) {
      ops.push({ type: "strokeRect", rect: { x, y, w, h }, color: _strokeStyle, width: _lineWidth });
    },
    fillText(text, x, y) {
      ops.push({
        type: "fillText",
        text,
        x,
        y,
        color: _fillStyle,
        font: _font,
        alpha: _alpha,
        shadowBlur: _shadowBlur,
        shadowColor: _shadowColor,
        shadowOffsetX: _shadowOffsetX,
        shadowOffsetY: _shadowOffsetY,
      });
    },
    strokeText() { ops.push({ type: "strokeText" }); },
    measureText(text) {
      const sizeMatch = _font.match(/(\d+(?:\.\d+)?)px/);
      const sizePx = sizeMatch ? parseFloat(sizeMatch[1]) : 16;
      return { width: sizePx * 0.55 * text.length };
    },
    translate() { ops.push({ type: "translate" }); },
    rotate() { ops.push({ type: "rotate" }); },
    scale(sx, sy) { ops.push({ type: "scale", sx, sy }); },
    setTransform() { ops.push({ type: "setTransform" }); },
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    _ops: ops,
  };
  // Properties with setters that need to record state.
  Object.defineProperty(ctx, "font", {
    get() { return _font; },
    set(v) { _font = v; ops.push({ type: "font", value: v }); },
  });
  Object.defineProperty(ctx, "fillStyle", {
    get() { return _fillStyle; },
    set(v) { _fillStyle = v; ops.push({ type: "fillStyle", value: v }); },
  });
  Object.defineProperty(ctx, "strokeStyle", {
    get() { return _strokeStyle; },
    set(v) { _strokeStyle = v; ops.push({ type: "strokeStyle", value: v }); },
  });
  Object.defineProperty(ctx, "lineWidth", {
    get() { return _lineWidth; },
    set(v) { _lineWidth = v; ops.push({ type: "lineWidth", value: v }); },
  });
  Object.defineProperty(ctx, "globalAlpha", {
    get() { return _alpha; },
    set(v) { _alpha = v; ops.push({ type: "globalAlpha", value: v }); },
  });
  Object.defineProperty(ctx, "shadowColor", {
    get() { return _shadowColor; },
    set(v) { _shadowColor = v; ops.push({ type: "shadowColor", value: v }); },
  });
  Object.defineProperty(ctx, "shadowBlur", {
    get() { return _shadowBlur; },
    set(v) { _shadowBlur = v; ops.push({ type: "shadowBlur", value: v }); },
  });
  Object.defineProperty(ctx, "shadowOffsetX", {
    get() { return _shadowOffsetX; },
    set(v) { _shadowOffsetX = v; ops.push({ type: "shadowOffsetX", value: v }); },
  });
  Object.defineProperty(ctx, "shadowOffsetY", {
    get() { return _shadowOffsetY; },
    set(v) { _shadowOffsetY = v; ops.push({ type: "shadowOffsetY", value: v }); },
  });
  Object.defineProperty(ctx, "letterSpacing", {
    get() { return _letterSpacing; },
    set(v) { _letterSpacing = v; ops.push({ type: "letterSpacing", value: v }); },
  });
  return ctx;
}

const fakeTheme = {
  ink: "#0a0a0a",
  bone: "#faf7f0",
  gold: "#e8b41b",
  fontDisplay: "Anton",
  fontMono: "JetBrains Mono",
  fontEditorial: "Fraunces",
  fontBody: "Manrope",
  inkSoft: "#1a1a1a",
  inkCard: "#131313",
  boneMid: "#b8b5ab",
  goldDeep: "#b8860b",
  goldGlow: "#ffd96b",
  alert: "#e63946",
  alertGlow: "#ff6b72",
  success: "#2d6a4f",
  successGlow: "#52b788",
};

const fullStageRect = { x: 0, y: 0, w: 1080, h: 1920 };

// ════════════════════════════════════════════════════════════════
// Section 3 — anchoredCoinstackRenderer runtime
// ════════════════════════════════════════════════════════════════
//
// The renderer should:
//   (a) emit ≥ 3 arc() calls (one per coin, with min coinCount=3)
//   (b) emit ≥ 1 fillText (the label / ₹ glyph)
//   (c) scale linearly with sizeMult — comparing per-coin arc
//       coordinates between sizeMult=1.0 and 1.55 isn't feasible
//       through the stub (transforms aren't applied to arc args),
//       so we infer scaling by checking the recorded ctx.font size
//       in the label fillText op.

console.log("\n── Section 3: anchoredCoinstackRenderer runtime ────────────");

function runCoinstack({ sizeMult, coinCount = 4 } = {}) {
  const ctx = makeCtxStub();
  const props = {
    label: "GOLD",
    num: "",
    coinCount,
    _handX: 0.5,
    _handY: 0.7,
  };
  if (sizeMult !== undefined) props._sizeMult = sizeMult;
  REG.anchored_coinstack(ctx, fullStageRect, props, 1.5, fakeTheme);
  return ctx._ops;
}

{
  const ops = runCoinstack({ sizeMult: 1.0, coinCount: 4 });
  const arcCount = ops.filter((o) => o.type === "arc").length;
  assertGte(
    "coinstack: emits at least 3 arc() calls (one per coin disc)",
    arcCount,
    3,
  );
  const fillTextCount = ops.filter((o) => o.type === "fillText").length;
  assertGte(
    "coinstack: emits at least 1 fillText (₹ glyph and / or label)",
    fillTextCount,
    1,
  );

  // Scaling: pull the largest font-size from any fillText op at
  // sizeMult=1.0 vs sizeMult=1.55. Ratio should be ≈ 1.55.
  function maxFontPx(opsList) {
    let max = 0;
    for (const op of opsList) {
      if (op.type !== "fillText") continue;
      const m = /(\d+(?:\.\d+)?)px/.exec(op.font);
      if (m) {
        const v = parseFloat(m[1]);
        if (v > max) max = v;
      }
    }
    return max;
  }
  const baseMax = maxFontPx(ops);
  const upMax = maxFontPx(runCoinstack({ sizeMult: 1.55, coinCount: 4 }));
  assertGt("coinstack: max fillText fontPx > 0 at sizeMult=1.0", baseMax, 0);
  if (baseMax > 0) {
    const ratio = upMax / baseMax;
    assertNear(
      "coinstack: max fontPx scales ≈ 1.55× when sizeMult goes 1.0 → 1.55",
      ratio,
      1.55,
      0.05,
    );
  } else {
    fail("coinstack: cannot test scaling — base fontPx was 0");
  }
}

// ════════════════════════════════════════════════════════════════
// Section 4 — anchoredScrollRenderer runtime
// ════════════════════════════════════════════════════════════════
//
// The renderer should:
//   (a) emit exactly 3 fillRect ops — 1 parchment + 2 rolled edges
//   (b) set ctx.font with "italic" somewhere in the shorthand
//       (the `.sc-body` / quote pass)
//   (c) scale linearly with sizeMult — comparing fillRect widths
//       between sizeMult=1.0 and 1.55 should give a ratio ≈ 1.55

console.log("\n── Section 4: anchoredScrollRenderer runtime ───────────────");

function runScroll({ sizeMult, head = "TIP", quote = "Always check HUID" } = {}) {
  const ctx = makeCtxStub();
  const props = {
    head,
    quote,
    _handX: 0.5,
    _handY: 0.7,
  };
  if (sizeMult !== undefined) props._sizeMult = sizeMult;
  REG.anchored_scroll(ctx, fullStageRect, props, 1.5, fakeTheme);
  return ctx._ops;
}

{
  const ops = runScroll({ sizeMult: 1.0 });
  const fillRects = ops.filter((o) => o.type === "fillRect");
  assertEq(
    "scroll: exactly 3 fillRect ops (1 parchment + 2 rolled edges)",
    fillRects.length,
    3,
  );
  // The parchment rect is the LARGEST by area (covers the full
  // card); the rolled edges are slim verticals.
  const sortedByArea = [...fillRects]
    .map((r) => ({ ...r, area: r.rect.w * r.rect.h }))
    .sort((a, b) => b.area - a.area);
  const parchment = sortedByArea[0];
  const rolledA = sortedByArea[1];
  const rolledB = sortedByArea[2];
  // Sanity — rolled edges are narrow (small width) vs the parchment.
  assertTrue(
    "scroll: rolled-edge fillRects are narrow vs the parchment width",
    rolledA.rect.w < parchment.rect.w * 0.2 &&
      rolledB.rect.w < parchment.rect.w * 0.2,
    `rolled widths: ${rolledA.rect.w}, ${rolledB.rect.w}; parchment: ${parchment.rect.w}`,
  );

  // Italic font: at least one font op string contains "italic".
  const hasItalicFont = ops.some(
    (o) => o.type === "font" && typeof o.value === "string" && o.value.includes("italic"),
  );
  assertTrue(
    "scroll: ctx.font set with 'italic' shorthand (quote / .sc-body pass)",
    hasItalicFont,
  );

  // Scaling: parchment rect width should ~scale with sizeMult.
  const opsUp = runScroll({ sizeMult: 1.55 });
  const fillRectsUp = opsUp.filter((o) => o.type === "fillRect");
  if (fillRectsUp.length === 3) {
    const parchmentUp = [...fillRectsUp]
      .map((r) => ({ ...r, area: r.rect.w * r.rect.h }))
      .sort((a, b) => b.area - a.area)[0];
    const ratio = parchmentUp.rect.w / parchment.rect.w;
    assertNear(
      "scroll: parchment fillRect width scales ≈ 1.55× under sizeMult",
      ratio,
      1.55,
      0.05,
    );
  } else {
    fail("scroll: sizeMult=1.55 run produced wrong number of fillRects");
  }
}

// ════════════════════════════════════════════════════════════════
// Section 5 — dropShadow.blur > 0 native-shadow branch
// ════════════════════════════════════════════════════════════════
//
// renderCaptionsToCanvas with a template carrying dropShadow.blur:8
// should set ctx.shadowBlur=8 at some point during text drawing.
// With blur:0 (or unset), shadowBlur should stay at the default 0
// — i.e., the offset-pass path runs and never touches shadowBlur.

console.log("\n── Section 5: dropShadow.blur > 0 native-shadow branch ─────");

const exportMod = await import(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts")
);
const { renderCaptionsToCanvas } = exportMod;

const scenesMeta = [{ index: 1, startSec: 0, endSec: 3 }];
function makeCaptionInputs(template) {
  return {
    track: {
      blocks: [
        {
          sceneIndex: 1,
          treatment: "default",
          words: [
            { text: "hello", startSec: 0, endSec: 1, emphasis: false },
            { text: "WORLD", startSec: 1, endSec: 2, emphasis: true },
            { text: "here", startSec: 2, endSec: 3, emphasis: false },
          ],
        },
      ],
    },
    template,
    themeAccent: "#E8B41B",
    themeCaptionBg: "#0a0a0a",
    themeCaptionText: "#ffffff",
  };
}

function baseTpl(overrides = {}) {
  // Minimal template that exercises the caption render path. Shape
  // mirrors a typical CAPTION_TEMPLATES entry — every required
  // field is populated so the layout math (blockTop, padX, etc.)
  // doesn't produce NaN. Optional Phase 4c fields (dropShadow,
  // emphasisStyle) are added by individual section overrides.
  return {
    id: "phase4c-test",
    fontFamily: "Manrope",
    fontWeight: "700",
    fontSizePx: 60,
    fontStyle: "normal",
    letterSpacing: "0",
    lineHeight: 1.2,
    textTransform: "none",
    maxWidthPct: 80,
    paddingX: 30,
    paddingY: 20,
    fullWidth: false,
    verticalAnchor: "lower",
    verticalOffsetPct: 0,
    horizontalAlign: "center",
    layoutMode: "centered",
    backgroundMode: "transparent",
    emphasisColor: "#FF1F1F",
    emphasisStyle: "color-swap",
    emphasisScale: 1,
    emphasisDisplay: "inline",
    blockYOffset: 0,
    textColor: "#ffffff",
    ...overrides,
  };
}

{
  // blur > 0 — native shadow path.
  const ctx = makeCtxStub();
  const tpl = baseTpl({
    dropShadow: { color: "#000000", offsetX: 0, offsetY: 4, blur: 8 },
  });
  renderCaptionsToCanvas(ctx, 1080, 1920, 1.5, scenesMeta, makeCaptionInputs(tpl));
  const sawBlur8 = ctx._ops.some(
    (o) => o.type === "shadowBlur" && o.value === 8,
  );
  assertTrue(
    "dropShadow blur=8: ctx.shadowBlur set to 8 at some point",
    sawBlur8,
  );
  // Specifically, the shadowBlur should be set BEFORE at least one
  // fillText op (with that shadow still active).
  const idxBlur = ctx._ops.findIndex(
    (o) => o.type === "shadowBlur" && o.value === 8,
  );
  const idxFillTextAfter = ctx._ops.findIndex(
    (o, i) => i > idxBlur && o.type === "fillText",
  );
  assertTrue(
    "dropShadow blur=8: a fillText follows the shadowBlur=8 assignment",
    idxBlur >= 0 && idxFillTextAfter > idxBlur,
  );
}

{
  // blur === 0 (offset-pass path) — shadowBlur should NEVER be
  // assigned (the offset-pass uses pure fillText with no native
  // shadow). Regression guard against accidentally running the
  // native-shadow path when the template ships with blur:0.
  const ctx = makeCtxStub();
  const tpl = baseTpl({
    dropShadow: { color: "#d4af37", offsetX: 0, offsetY: 6, blur: 0 },
  });
  renderCaptionsToCanvas(ctx, 1080, 1920, 1.5, scenesMeta, makeCaptionInputs(tpl));
  const everSetShadowBlur = ctx._ops.some(
    (o) => o.type === "shadowBlur",
  );
  assertTrue(
    "dropShadow blur=0: native shadowBlur never assigned (offset-pass kept intact)",
    !everSetShadowBlur,
  );
}

// ════════════════════════════════════════════════════════════════
// Section 6 — emphasisStyle: "underline" post-pass
// ════════════════════════════════════════════════════════════════
//
// With emphasisStyle:"underline" and one emphasis piece on the
// line, the renderer should emit a fillRect at the expected
// underline y (≈ lineBaseline + piece.fontSizePx × 0.05).

console.log("\n── Section 6: emphasisStyle 'underline' post-pass ──────────");

{
  const ctx = makeCtxStub();
  const tpl = baseTpl({
    emphasisStyle: "underline",
    emphasisColor: "#FFD700",
  });
  renderCaptionsToCanvas(ctx, 1080, 1920, 1.5, scenesMeta, makeCaptionInputs(tpl));

  // Find the foreground fillText for the emphasis piece ("WORLD").
  const emphasisFillText = ctx._ops.find(
    (o) => o.type === "fillText" && o.text === "WORLD",
  );
  assertTrue(
    "underline: foreground fillText for emphasis piece is recorded",
    !!emphasisFillText,
  );
  if (emphasisFillText) {
    // Expected underline y is just BELOW the baseline; the
    // foreground fillText's y === baseline. underlineY = baseline +
    // fontSize × 0.05. With fontSizePx=60: 0.05 × 60 = 3 px.
    const baseline = emphasisFillText.y;
    const expectedY = baseline + 60 * 0.05;
    // Find an emphasis-coloured fillRect after the foreground
    // fillText (post-pass order).
    const idxText = ctx._ops.indexOf(emphasisFillText);
    const underlineRect = ctx._ops
      .slice(idxText + 1)
      .find(
        (o) =>
          o.type === "fillRect" &&
          o.color === "#FFD700" &&
          Math.abs(o.rect.y - expectedY) <= 2,
      );
    assertTrue(
      `underline: fillRect at y ≈ baseline + fontSize×0.05 (expected ${expectedY.toFixed(1)})`,
      !!underlineRect,
      underlineRect
        ? `got y=${underlineRect.rect.y.toFixed(1)}`
        : "no matching fillRect after foreground fillText",
    );
  } else {
    fail("underline: no foreground fillText to anchor the y-position assertion");
  }
}

// ════════════════════════════════════════════════════════════════
// Section 7 — emphasisStyle: "highlight" pre-pass
// ════════════════════════════════════════════════════════════════
//
// With emphasisStyle:"highlight", the renderer should emit a
// fillRect BEFORE the foreground fillText for the emphasis piece
// (so the rect paints BEHIND the glyphs). The rect colour is the
// emphasis colour.

console.log("\n── Section 7: emphasisStyle 'highlight' pre-pass ───────────");

{
  const ctx = makeCtxStub();
  const tpl = baseTpl({
    emphasisStyle: "highlight",
    emphasisColor: "#FFFF00",
  });
  renderCaptionsToCanvas(ctx, 1080, 1920, 1.5, scenesMeta, makeCaptionInputs(tpl));

  const emphasisFillText = ctx._ops.find(
    (o) => o.type === "fillText" && o.text === "WORLD",
  );
  assertTrue(
    "highlight: foreground fillText for emphasis piece is recorded",
    !!emphasisFillText,
  );

  if (emphasisFillText) {
    const idxText = ctx._ops.indexOf(emphasisFillText);
    // Look for an emphasis-coloured fillRect BEFORE the foreground
    // fillText. We don't require an exact y match — only the
    // "fillRect comes before fillText" op-order property.
    const highlightRect = ctx._ops
      .slice(0, idxText)
      .reverse()
      .find((o) => o.type === "fillRect" && o.color === "#FFFF00");
    assertTrue(
      "highlight: emphasis-coloured fillRect precedes the foreground fillText",
      !!highlightRect,
    );

    if (highlightRect) {
      // The rect width must cover the piece text. measureText stub
      // returns 0.55 × fontSize × len, so for "WORLD" at 60px:
      // 0.55 × 60 × 5 = 165 px. With ±15% padding allowance the
      // highlight rect width is at least 150.
      const minExpectedWidth = 0.55 * 60 * 5 * 0.9;
      assertTrue(
        `highlight: rect width ≥ piece text width (≥${minExpectedWidth.toFixed(0)}px)`,
        highlightRect.rect.w >= minExpectedWidth,
        `got w=${highlightRect.rect.w}`,
      );
    } else {
      fail("highlight: no rect to check width against");
    }
  } else {
    fail("highlight: no foreground fillText to anchor the op-order assertion");
  }
}

// ════════════════════════════════════════════════════════════════
// Section 8 — All 8 anchored renderers still draw (regression)
// ════════════════════════════════════════════════════════════════
//
// Each of the 8 anchored renderers should emit at least 1 drawing
// op when invoked with a reasonable prop bag at a late enough
// sceneElapsed for the entrance ramp to be visible. Catches the
// failure mode where a renderer silently early-returns because the
// Phase 4c factor edit accidentally hit a guard condition.

console.log("\n── Section 8: anchored regression — all 8 emit draw ops ────");

function runAnchored(key, props) {
  const ctx = makeCtxStub();
  REG[key](ctx, fullStageRect, props, 1.5, fakeTheme);
  return ctx._ops;
}

const ANCHORED_FIXTURES = [
  ["anchored_statbadge", { label: "INDEX", num: "+12.4%", sub: "1Y" }],
  ["anchored_polaroid", { caption: "Necklace ‘24" }],
  ["anchored_sticker", { text: "HOT", sub: "PRICE" }],
  ["anchored_infocard", { title: "VALUATION", num: "₹68,450", sub: "/10g" }],
  ["anchored_stamp", { label: "HUID", text: "VERIFIED" }],
  ["anchored_miniphone", { head: "PRICE", rate: "₹68,450", trend: "+1.2%", cta: "BUY" }],
  ["anchored_coinstack", { label: "GOLD", coinCount: 4 }],
  ["anchored_scroll", { head: "TIP", quote: "Always check HUID" }],
];

const DRAWING_OP_TYPES = new Set([
  "fill",
  "fillRect",
  "stroke",
  "strokeRect",
  "fillText",
  "strokeText",
]);

for (const [key, props] of ANCHORED_FIXTURES) {
  const ops = runAnchored(key, { ...props, _handX: 0.5, _handY: 0.7 });
  const drawOps = ops.filter((o) => DRAWING_OP_TYPES.has(o.type));
  assertGte(
    `regression: ${key} emits ≥ 1 drawing op at sceneElapsed=1.5s`,
    drawOps.length,
    1,
  );
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n──────────────────────────────────────────────────────────────\n${passes} passed, ${failures} failed\n`,
);
if (failures > 0) process.exit(1);
