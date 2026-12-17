// tests/v28_0hCanvasRenderers.smoke.mjs
//
// v0.28.0h — Canvas renderers for v27 / v28 cards.
//
// Verifies (file-level + runtime):
//
//   - cssAnimationCanvasFallback.ts has exactly 18 registered
//     animations (8 v25/v26 + 8 new v27/v28 + 2 v0.30 Phase 4c
//     additions: anchored_coinstack and anchored_scroll). data-
//     reveal, pull-quote, and 6 anchored_* cards added at v0.28.0h;
//     the remaining 2 anchored cards were added at v0.30 Phase 4c
//     when the canvas pipeline caught up with the v0.28.0b CSS.
//
//   - AnimationTheme interface gained the v28 token fields
//     (inkSoft, inkCard, boneMid, goldDeep, goldGlow, alert,
//     alertGlow, success, successGlow, fontEditorial, fontBody).
//
//   - deterministicExport's drawCssAnimationsDirect dispatcher:
//       • reads the v28 tokens via readToken() with sensible
//         defaults
//       • injects _handX / _handY into props for animId.startsWith
//         ("anchored_") so anchored renderers can position themselves
//
//   - Runtime: each new renderer
//       • is exported as part of the registry
//       • is callable with the standard signature
//       • makes drawing operations on the canvas (fill/stroke/
//         fillText). Verified via a stub ctx that records calls;
//         empty render (zero ops) means the renderer silently
//         dropped its content, which is the bug we're fixing.
//       • respects sceneElapsed=0 vs late-time (some draw ops
//         skipped when sceneElapsed < delay; both cases tested
//         where applicable).
//       • uses theme tokens (specific colours found in fillStyle
//         assignments), proving custom-property values flow through
//
// Run: tsx tests/v28_0hCanvasRenderers.smoke.mjs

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
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}

// ── File-level checks ────────────────────────────────────────────
const fallbackSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/cssAnimationCanvasFallback.ts"),
  "utf8",
);
// AnimationTheme additions.
for (const field of [
  "fontEditorial",
  "fontBody",
  "inkSoft",
  "inkCard",
  "boneMid",
  "goldDeep",
  "goldGlow",
  "alert",
  "alertGlow",
  "success",
  "successGlow",
]) {
  assertContains(
    `AnimationTheme: includes ${field}`,
    fallbackSrc,
    `${field}:`,
  );
}
// Renderer functions.
for (const fn of [
  "anchoredStatbadgeRenderer",
  "anchoredPolaroidRenderer",
  "anchoredStickerRenderer",
  "anchoredInfocardRenderer",
  "anchoredStampRenderer",
  "anchoredMiniphoneRenderer",
  "dataRevealRenderer",
  "pullQuoteRenderer",
]) {
  assertContains(
    `cssAnimationCanvasFallback: defines ${fn}`,
    fallbackSrc,
    `const ${fn}: AnimationRenderer`,
  );
}
// Helpers.
assertContains(
  "cssAnimationCanvasFallback: defines anchoredCardRect helper",
  fallbackSrc,
  "function anchoredCardRect(",
);
assertContains(
  "cssAnimationCanvasFallback: defines roundedRectPath helper",
  fallbackSrc,
  "function roundedRectPath(",
);
assertContains(
  "cssAnimationCanvasFallback: defines wrapText helper",
  fallbackSrc,
  "function wrapText(",
);

// Dispatcher in deterministicExport.
const exportSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts"),
  "utf8",
);
assertContains(
  "drawCssAnimationsDirect: reads --gold-glow",
  exportSrc,
  '"--gold-glow"',
);
assertContains(
  "drawCssAnimationsDirect: reads --bone-mid",
  exportSrc,
  '"--bone-mid"',
);
assertContains(
  "drawCssAnimationsDirect: reads --alert",
  exportSrc,
  '"--alert"',
);
assertContains(
  "drawCssAnimationsDirect: reads --success",
  exportSrc,
  '"--success"',
);
assertContains(
  "drawCssAnimationsDirect: hand-x / hand-y injection block present",
  exportSrc,
  'animId.startsWith("anchored_")',
);
assertContains(
  "drawCssAnimationsDirect: writes _handX into props",
  exportSrc,
  "props._handX = handX;",
);
assertContains(
  "drawCssAnimationsDirect: writes _handY into props",
  exportSrc,
  "props._handY = handY;",
);

// ── Runtime: stub ctx + invoke each renderer ─────────────────────
//
// CanvasRenderingContext2D stub — records every drawing call so we
// can assert "renderer DID draw something" for non-empty inputs.

function makeCtxStub() {
  const ops = [];
  let _font = "";
  let _fillStyle = "";
  let _strokeStyle = "";
  let _lineWidth = 0;
  let _alpha = 1;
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
    set globalAlpha(v) {
      _alpha = v;
      ops.push({ type: "globalAlpha", value: v });
    },
    get globalAlpha() {
      return _alpha;
    },
    textAlign: "start",
    textBaseline: "alphabetic",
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
      ops.push({ type: "fill", color: _fillStyle, alpha: _alpha });
    },
    stroke() {
      ops.push({
        type: "stroke",
        color: _strokeStyle,
        width: _lineWidth,
        alpha: _alpha,
      });
    },
    fillRect(x, y, w, h) {
      ops.push({
        type: "fillRect",
        rect: { x, y, w, h },
        color: _fillStyle,
        alpha: _alpha,
      });
    },
    strokeRect() {
      ops.push({ type: "strokeRect" });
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
      });
    },
    measureText(text) {
      // Reasonable stub: ~0.55 × font size × char count. For 60px
      // Anton this overestimates a bit, but renderers only need it
      // for relative sizing.
      const sizeMatch = _font.match(/(\d+(?:\.\d+)?)px/);
      const sizePx = sizeMatch ? parseFloat(sizeMatch[1]) : 16;
      return { width: sizePx * 0.55 * text.length };
    },
    translate() {
      ops.push({ type: "translate" });
    },
    rotate() {
      ops.push({ type: "rotate" });
    },
    scale() {
      ops.push({ type: "scale" });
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

const mod = await import(
  join(repoRoot, "apps/web/src/lib/cssAnimationCanvasFallback.ts")
);
const REG = mod.ANIMATION_CANVAS_RENDERERS;
assertEq(
  "registry: exactly 18 entries",
  Object.keys(REG).length,
  18,
);
for (const key of [
  "data-reveal",
  "pull-quote",
  "anchored_statbadge",
  "anchored_polaroid",
  "anchored_sticker",
  "anchored_infocard",
  "anchored_stamp",
  "anchored_miniphone",
]) {
  if (typeof REG[key] === "function") pass(`registry: ${key} is callable`);
  else fail(`registry: ${key} missing or not a function`);
}

// ── Per-renderer call & assertion ────────────────────────────────

function countOpsOfType(ops, type) {
  return ops.filter((op) => op.type === type).length;
}
function hasFillWithColor(ops, color) {
  return ops.some(
    (op) =>
      (op.type === "fill" || op.type === "fillRect") && op.color === color,
  );
}
function hasFillTextWithSubstr(ops, sub) {
  return ops.some(
    (op) => op.type === "fillText" && op.text && op.text.includes(sub),
  );
}

// 1. data-reveal — late time so all rows visible.
{
  const ctx = makeCtxStub();
  REG["data-reveal"](
    ctx,
    fullStageRect,
    {
      eyebrow: "Checklist",
      heroIndex: 1,
      lines: [
        { label: "Gold Purchase", amount: "DONE" },
        { label: "Safety Check", amount: "HUID" },
      ],
    },
    1.5,
    fakeTheme,
  );
  assertGt(
    "data-reveal: emits drawing ops at t=1.5s",
    ctx._ops.length,
    10,
  );
  pass.last = ""; // satisfy lint
  if (
    hasFillTextWithSubstr(ctx._ops, "CHECKLIST") ||
    hasFillTextWithSubstr(ctx._ops, "Checklist")
  )
    pass("data-reveal: draws eyebrow text");
  else fail("data-reveal: eyebrow text missing");
  if (hasFillTextWithSubstr(ctx._ops, "Gold Purchase"))
    pass("data-reveal: draws non-hero label");
  else fail("data-reveal: non-hero label missing");
  if (hasFillTextWithSubstr(ctx._ops, "HUID"))
    pass("data-reveal: draws hero amount");
  else fail("data-reveal: hero amount missing");
  if (hasFillWithColor(ctx._ops, fakeTheme.bone))
    pass("data-reveal: paints bone background");
  else fail("data-reveal: bone background missing");
  if (
    ctx._ops.some(
      (op) => op.type === "fillText" && op.color === fakeTheme.gold,
    )
  )
    pass("data-reveal: hero amount uses gold");
  else fail("data-reveal: hero amount color != gold");
}

// 2. pull-quote.
{
  const ctx = makeCtxStub();
  REG["pull-quote"](
    ctx,
    fullStageRect,
    {
      text: "Style with confidence and verify with intelligence. Follow for more.",
      attribution: "— Jewellery Guide",
    },
    1.5,
    fakeTheme,
  );
  assertGt("pull-quote: emits ops", ctx._ops.length, 10);
  // Italic font set.
  if (ctx._ops.some((op) => op.type === "font" && /italic/.test(op.value)))
    pass("pull-quote: uses italic font");
  else fail("pull-quote: italic font not applied");
  if (hasFillWithColor(ctx._ops, fakeTheme.bone))
    pass("pull-quote: paints bone background");
  else fail("pull-quote: bone background missing");
  if (ctx._ops.some((op) => op.type === "fillText" && /confidence/.test(op.text)))
    pass("pull-quote: draws quote text");
  else fail("pull-quote: quote text missing");
  if (
    ctx._ops.some(
      (op) =>
        op.type === "fillText" && /JEWELLERY/i.test(op.text),
    )
  )
    pass("pull-quote: draws attribution (uppercased)");
  else fail("pull-quote: attribution missing");
}

// 3. anchored_statbadge — uses _handX/_handY.
{
  const ctx = makeCtxStub();
  REG["anchored_statbadge"](
    ctx,
    fullStageRect,
    {
      label: "— STYLE —",
      num: "14 INCH",
      sub: "COLLAR FIT",
      _handX: 0.5,
      _handY: 0.7,
    },
    1.0,
    fakeTheme,
  );
  assertGt("anchored_statbadge: emits ops at sceneElapsed 1.0s", ctx._ops.length, 5);
  if (ctx._ops.some((op) => op.type === "arc"))
    pass("anchored_statbadge: draws circle (arc op present)");
  else fail("anchored_statbadge: no arc op");
  if (hasFillTextWithSubstr(ctx._ops, "14 INCH"))
    pass("anchored_statbadge: renders num text");
  else fail("anchored_statbadge: num text missing");
  if (hasFillWithColor(ctx._ops, fakeTheme.ink))
    pass("anchored_statbadge: ink-fill body");
  else fail("anchored_statbadge: ink fill missing");
  // Variant: alert mood → red border.
  const ctx2 = makeCtxStub();
  REG["anchored_statbadge"](
    ctx2,
    fullStageRect,
    { num: "ERR", mood: "alert", _handX: 0.5, _handY: 0.7 },
    1.0,
    fakeTheme,
  );
  if (ctx2._ops.some((op) => op.type === "stroke" && op.color === fakeTheme.alert))
    pass("anchored_statbadge: alert mood → alert-coloured stroke");
  else fail("anchored_statbadge: alert variant didn't use alert colour");
}

// 4. anchored_polaroid.
{
  const ctx = makeCtxStub();
  REG["anchored_polaroid"](
    ctx,
    fullStageRect,
    {
      caption: "Sleek chain, small pendant.",
      _handX: 0.5,
      _handY: 0.7,
    },
    1.5,
    fakeTheme,
  );
  assertGt("anchored_polaroid: emits ops", ctx._ops.length, 5);
  if (hasFillWithColor(ctx._ops, "#FAF7F0"))
    pass("anchored_polaroid: draws bone polaroid backing");
  else fail("anchored_polaroid: bone backing missing");
  if (hasFillTextWithSubstr(ctx._ops, "Sleek"))
    pass("anchored_polaroid: draws caption");
  else fail("anchored_polaroid: caption missing");
}

// 5. anchored_sticker.
{
  const ctx = makeCtxStub();
  REG["anchored_sticker"](
    ctx,
    fullStageRect,
    {
      text: "HOLLOW",
      sub: "GOLD CHAIN",
      _handX: 0.5,
      _handY: 0.7,
    },
    1.5,
    fakeTheme,
  );
  assertGt("anchored_sticker: emits ops", ctx._ops.length, 5);
  if (ctx._ops.some((op) => op.type === "lineTo"))
    pass("anchored_sticker: traces star polygon (lineTo ops)");
  else fail("anchored_sticker: no polygon path");
  if (hasFillWithColor(ctx._ops, fakeTheme.gold))
    pass("anchored_sticker: gold fill");
  else fail("anchored_sticker: gold fill missing");
  if (hasFillTextWithSubstr(ctx._ops, "HOLLOW"))
    pass("anchored_sticker: text rendered");
  else fail("anchored_sticker: text missing");
}

// 6. anchored_infocard — bars at t=2.0s should be at full grow.
{
  const ctx = makeCtxStub();
  REG["anchored_infocard"](
    ctx,
    fullStageRect,
    {
      icon: "↑",
      label: "WEIGHT VS LOOK",
      num: "LIGHT",
      numSub: "WEIGHT",
      chartHeights: [20, 15, 10, 5, 2],
      cap: "Maximum volume, minimum strain.",
      _handX: 0.5,
      _handY: 0.7,
    },
    2.0,
    fakeTheme,
  );
  assertGt("anchored_infocard: emits ops", ctx._ops.length, 10);
  if (hasFillTextWithSubstr(ctx._ops, "WEIGHT VS LOOK"))
    pass("anchored_infocard: label rendered");
  else fail("anchored_infocard: label missing");
  if (hasFillTextWithSubstr(ctx._ops, "LIGHT"))
    pass("anchored_infocard: hero number rendered");
  else fail("anchored_infocard: hero num missing");
  if (hasFillTextWithSubstr(ctx._ops, "Maximum"))
    pass("anchored_infocard: caption rendered");
  else fail("anchored_infocard: caption missing");
}

// 7. anchored_stamp (stampimpr) — gold tone variant.
{
  const ctx = makeCtxStub();
  REG["anchored_stamp"](
    ctx,
    fullStageRect,
    {
      text: "HUID",
      sub: "BIS CERTIFIED",
      tone: "gold",
      _handX: 0.5,
      _handY: 0.7,
    },
    1.0,
    fakeTheme,
  );
  assertGt("anchored_stamp: emits ops", ctx._ops.length, 5);
  if (hasFillTextWithSubstr(ctx._ops, "HUID"))
    pass("anchored_stamp: main text");
  else fail("anchored_stamp: main text missing");
  if (hasFillTextWithSubstr(ctx._ops, "BIS CERTIFIED"))
    pass("anchored_stamp: subtext");
  else fail("anchored_stamp: subtext missing");
  if (
    ctx._ops.some(
      (op) => op.type === "stroke" && op.color === fakeTheme.gold,
    )
  )
    pass("anchored_stamp: gold tone → gold stroke");
  else fail("anchored_stamp: gold stroke missing");
}

// 8. anchored_miniphone.
{
  const ctx = makeCtxStub();
  REG["anchored_miniphone"](
    ctx,
    fullStageRect,
    {
      appLabel: "BIS CARE APP",
      rate: "VERIFIED",
      trend: "↑",
      chartHeights: [30, 45, 38, 60, 70, 90],
      cta: "Check HUID",
      _handX: 0.5,
      _handY: 0.7,
    },
    1.5,
    fakeTheme,
  );
  assertGt("anchored_miniphone: emits ops", ctx._ops.length, 15);
  if (hasFillTextWithSubstr(ctx._ops, "BIS CARE APP"))
    pass("anchored_miniphone: app label");
  else fail("anchored_miniphone: app label missing");
  if (hasFillTextWithSubstr(ctx._ops, "VERIFIED"))
    pass("anchored_miniphone: rate text");
  else fail("anchored_miniphone: rate missing");
  if (
    ctx._ops.some(
      (op) =>
        op.type === "fillText" &&
        /CHECK HUID/i.test(op.text),
    )
  )
    pass("anchored_miniphone: CTA rendered");
  else fail("anchored_miniphone: CTA missing");
}

// ── Pre-delay timing: opacity should be ~0 if sceneElapsed < delay ──
// Anchored cards have delay 0.3s. At sceneElapsed 0.1s, no draw.
{
  const ctx = makeCtxStub();
  REG["anchored_statbadge"](
    ctx,
    fullStageRect,
    { num: "X", _handX: 0.5, _handY: 0.7 },
    0.1,
    fakeTheme,
  );
  // Pre-delay: renderer guards on (sceneElapsed - 0.3) <= 0 → returns.
  const fillTextCount = countOpsOfType(ctx._ops, "fillText");
  assertEq(
    "anchored_statbadge: no fillText before 0.3s delay",
    fillTextCount,
    0,
  );
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures > 0 ? 1 : 0);
