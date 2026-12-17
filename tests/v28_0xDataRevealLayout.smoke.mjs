// tests/v28_0xDataRevealLayout.smoke.mjs
//
// v0.28.0-x — Canvas-fallback dataRevealRenderer vertical
// centering. Mirrors the CSS `justify-content: center` on
// `.card-data` so exported scenes 13/etc. read like the preview.
//
// THE PROBLEM (user-reported):
//
//   Scene 13 (Gold Purchase Safety Check checklist) in the
//   exported MP4 showed:
//     - Bone background filling the full frame ✓
//     - "CHECKLIST" eyebrow at top-left
//     - "Gold Purchase / DONE" detail row beneath the eyebrow
//     - "Safety Check / HUID" hero row beneath that
//     - Then ~70% of the frame empty bone whitespace
//
//   The CSS for `.card-data` is `display: flex; flex-direction:
//   column; justify-content: center;` so the preview iframe
//   centers the content block vertically. The pre-v0.28.0-x
//   canvas fallback ignored the vertical centering and simply
//   stacked from `yCursor = rect.y + pad`, parking everything at
//   the top of the pane.
//
// THE FIX:
//
//   Pre-compute total content height (eyebrow + eyebrow gap +
//   per-row heights + per-gap rowGap) and start `yCursor` at the
//   vertical center: `rect.y + max(pad, (rect.h - totalH) / 2)`.
//   The `max(pad, …)` clamp keeps top padding when content
//   overflows the pane (long lists), matching how flex
//   `justify-content: center` falls back to overflow-from-top
//   when content height exceeds container height.
//
//   Also switches per-row textBaseline from `alphabetic` at
//   `rowMid + rowH / 4` (which biased text downward inside each
//   row) to `middle` at `rowMid` for cleaner row-by-row visual
//   centering.
//
// What this smoke pins:
//
//   1. Renderer source contains the totalContentH pre-computation
//      and the centered-yCursor expression.
//   2. Renderer source uses textBaseline = "middle" for the row
//      label / value text (eyebrow stays "top" — it sits at the
//      top of its slot).
//   3. Functional via stub canvas: with a 1080×1920 pane and
//      eyebrow + 2 rows (1 hero), the eyebrow's top y lands
//      somewhere in the middle ~25-65% of the pane (i.e., NOT
//      at the top 5% the way pre-v0.28.0-x rendered).
//   4. Functional: empty fillRect background (bone) covers the
//      entire pane (pre-existing behavior, regression guard).
//   5. Functional: large content (eyebrow + 6 rows where 3 are
//      hero, simulating an overflow case) starts yCursor at
//      `rect.y + pad` (top-aligned fallback when content > pane).
//   6. Functional: hero row fillStyle is `theme.gold` for the
//      value (regression guard for pre-existing hero gold).
//   7. Version bumped to 0.28.0-x.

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
      `${name}: expected to contain ${JSON.stringify(needle).slice(0, 200)}`,
    );
}

const fallbackSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/cssAnimationCanvasFallback.ts"),
  "utf8",
);
const pkgSrc = readFileSync(join(repoRoot, "package.json"), "utf8");

// ── 1. Source-level: vertical centering present ─────────────────

{
  const dataRevealStart = fallbackSrc.indexOf(
    "const dataRevealRenderer: AnimationRenderer",
  );
  const dataRevealEnd = fallbackSrc.indexOf("// ── 16.", dataRevealStart);
  if (dataRevealStart < 0 || dataRevealEnd < 0) {
    fail("dataRevealRenderer block boundaries not found");
  } else {
    const block = fallbackSrc.slice(dataRevealStart, dataRevealEnd);
    if (block.includes("totalContentH")) {
      pass("dataRevealRenderer: totalContentH pre-computation present");
    } else {
      fail("dataRevealRenderer: missing totalContentH pre-computation");
    }
    if (block.includes("(rect.h - totalContentH) / 2")) {
      pass("dataRevealRenderer: yCursor starts at vertical center");
    } else {
      fail(
        "dataRevealRenderer: missing centered yCursor expression",
      );
    }
    // Top padding guard for overflow case.
    if (block.includes("Math.max(pad, (rect.h - totalContentH) / 2)")) {
      pass(
        "dataRevealRenderer: yCursor clamped to top padding for overflow case",
      );
    } else {
      fail(
        "dataRevealRenderer: missing Math.max top-padding clamp",
      );
    }
    // Row textBaseline middle (not alphabetic).
    if (block.includes('ctx.textBaseline = "middle"')) {
      pass(
        "dataRevealRenderer: row text uses textBaseline = middle",
      );
    } else {
      fail(
        "dataRevealRenderer: missing textBaseline = middle for row text",
      );
    }
    // The old `rowMid + rowH / 4` placement should be GONE.
    if (block.includes("rowMid + rowH / 4")) {
      fail(
        "dataRevealRenderer: old `rowMid + rowH / 4` placement still present (should be `rowMid`)",
      );
    } else {
      pass(
        "dataRevealRenderer: old downward-biased placement removed",
      );
    }
    // Eyebrow stays at top baseline.
    if (block.includes('ctx.textBaseline = "top"')) {
      pass(
        "dataRevealRenderer: eyebrow keeps textBaseline = top (above the rows)",
      );
    } else {
      fail(
        "dataRevealRenderer: eyebrow textBaseline = top regressed",
      );
    }
  }
}

// ── 2. Functional: stub canvas + invoke renderer ────────────────

const fallback = await import(
  join(repoRoot, "apps/web/src/lib/cssAnimationCanvasFallback.ts")
);
const { ANIMATION_CANVAS_RENDERERS } = fallback;
const dataRenderer = ANIMATION_CANVAS_RENDERERS["data-reveal"];

if (typeof dataRenderer !== "function") {
  fail("ANIMATION_CANVAS_RENDERERS['data-reveal'] is not a function");
}

function makeCtxStub() {
  const ops = [];
  let _font = "";
  let _fillStyle = "";
  let _strokeStyle = "";
  let _lineWidth = 0;
  let _alpha = 1;
  let _textBaseline = "alphabetic";
  let _textAlign = "start";
  return {
    canvas: { width: 1080, height: 1920 },
    set font(v) {
      _font = v;
      ops.push({ type: "font", value: v });
    },
    get font() { return _font; },
    set fillStyle(v) {
      _fillStyle = v;
      ops.push({ type: "fillStyle", value: v });
    },
    get fillStyle() { return _fillStyle; },
    set strokeStyle(v) {
      _strokeStyle = v;
      ops.push({ type: "strokeStyle", value: v });
    },
    get strokeStyle() { return _strokeStyle; },
    set lineWidth(v) { _lineWidth = v; },
    get lineWidth() { return _lineWidth; },
    set globalAlpha(v) { _alpha = v; },
    get globalAlpha() { return _alpha; },
    set textBaseline(v) { _textBaseline = v; },
    get textBaseline() { return _textBaseline; },
    set textAlign(v) { _textAlign = v; },
    get textAlign() { return _textAlign; },
    save() { ops.push({ type: "save" }); },
    restore() { ops.push({ type: "restore" }); },
    beginPath() { ops.push({ type: "beginPath" }); },
    rect() { ops.push({ type: "rect" }); },
    clip() { ops.push({ type: "clip" }); },
    fillRect(x, y, w, h) {
      ops.push({
        type: "fillRect",
        rect: { x, y, w, h },
        color: _fillStyle,
        alpha: _alpha,
      });
    },
    fillText(text, x, y) {
      ops.push({
        type: "fillText",
        text,
        x,
        y,
        color: _fillStyle,
        font: _font,
        baseline: _textBaseline,
        align: _textAlign,
        alpha: _alpha,
      });
    },
    measureText(text) {
      const sizeMatch = _font.match(/(\d+(?:\.\d+)?)px/);
      const sizePx = sizeMatch ? parseFloat(sizeMatch[1]) : 16;
      return { width: sizePx * 0.55 * text.length };
    },
    translate() { ops.push({ type: "translate" }); },
    rotate() { ops.push({ type: "rotate" }); },
    scale() { ops.push({ type: "scale" }); },
    createLinearGradient() { return { addColorStop() {} }; },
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

const paneRect = { x: 0, y: 0, w: 1080, h: 1920 };

// ── 3. Center case (scene-13-like): eyebrow + 2 rows, hero=1 ────

{
  const ctx = makeCtxStub();
  dataRenderer(
    ctx,
    paneRect,
    {
      eyebrow: "CHECKLIST",
      heroIndex: 1,
      lines: [
        { label: "Gold Purchase", amount: "DONE" },
        { label: "Safety Check", amount: "HUID" },
      ],
    },
    2.0, // sceneElapsed past all entry animations
    fakeTheme,
  );
  // Find the bone fillRect that covers the full pane (background).
  const bgFill = ctx._ops.find(
    (op) =>
      op.type === "fillRect" &&
      op.rect.x === 0 &&
      op.rect.y === 0 &&
      op.rect.w === 1080 &&
      op.rect.h === 1920,
  );
  if (bgFill && bgFill.color === "#faf7f0") {
    pass("functional: bone background fills full pane");
  } else {
    fail(
      `functional: bone background missing or wrong color (got ${bgFill?.color ?? "(none)"})`,
    );
  }

  // Find the eyebrow fillText (uppercase "CHECKLIST"). Its y is
  // the top of the centered content block.
  const eyebrowOp = ctx._ops.find(
    (op) => op.type === "fillText" && op.text === "CHECKLIST",
  );
  if (!eyebrowOp) {
    fail("functional: eyebrow CHECKLIST fillText missing");
  } else {
    // Pre-v0.28.0-x: eyebrow y was rect.y + pad ≈ 65 (cqwClamp(20,
    // 6, 80, 1080) = 65). That's < 5% of the 1920 pane height.
    // v0.28.0-x: eyebrow y is somewhere mid-pane. Check it's
    // in [25%, 75%] of pane height — generous range that catches
    // the "stuck at top" regression but allows for content-height
    // variations.
    const yRel = eyebrowOp.y / 1920;
    if (yRel > 0.25 && yRel < 0.75) {
      pass(
        `functional: eyebrow centered (y = ${eyebrowOp.y.toFixed(0)} of 1920, ratio ${yRel.toFixed(2)})`,
      );
    } else {
      fail(
        `functional: eyebrow not centered (y = ${eyebrowOp.y.toFixed(0)} of 1920, ratio ${yRel.toFixed(2)} — expected 0.25-0.75)`,
      );
    }
  }

  // Verify hero row's value (HUID) is gold.
  const huidOp = ctx._ops.find(
    (op) => op.type === "fillText" && op.text === "HUID",
  );
  if (huidOp && huidOp.color === fakeTheme.gold) {
    pass("functional: hero row value (HUID) painted in gold");
  } else {
    fail(
      `functional: HUID color wrong (expected ${fakeTheme.gold}, got ${huidOp?.color ?? "(no op)"})`,
    );
  }

  // Verify row textBaseline middle. Find a label fillText and
  // check its baseline.
  const labelOp = ctx._ops.find(
    (op) =>
      op.type === "fillText" &&
      (op.text === "Gold Purchase" || op.text === "Safety Check"),
  );
  if (labelOp && labelOp.baseline === "middle") {
    pass("functional: row label uses textBaseline = middle");
  } else {
    fail(
      `functional: row label baseline wrong (expected "middle", got "${labelOp?.baseline ?? "(no op)"}")`,
    );
  }
}

// ── 4. Overflow case: many tall rows → top-padding fallback ─────

{
  const ctx = makeCtxStub();
  // Need totalContentH > 1920 to trigger the Math.max(pad, …)
  // clamp. eyebrow group ≈ 50, per-detail-row ≈ 32 + 8.64 ≈ 41,
  // so 50 + 50 × 41 ≈ 2100 > 1920 — comfortably overflows.
  const lines = [];
  for (let i = 0; i < 50; i++) {
    lines.push({ label: `Row ${i + 1}`, amount: `Val ${i + 1}` });
  }
  dataRenderer(
    ctx,
    paneRect,
    {
      eyebrow: "OVERFLOW",
      heroIndex: -1, // no hero, all detail rows
      lines,
    },
    5.0,
    fakeTheme,
  );
  const eyebrowOp = ctx._ops.find(
    (op) => op.type === "fillText" && op.text === "OVERFLOW",
  );
  if (!eyebrowOp) {
    fail("overflow case: OVERFLOW eyebrow not rendered");
  } else {
    // Should clamp to top pad (~65 at 1080 pane width).
    if (eyebrowOp.y < 100) {
      pass(
        `overflow case: yCursor clamped to top padding (eyebrow y = ${eyebrowOp.y.toFixed(0)})`,
      );
    } else {
      fail(
        `overflow case: yCursor not clamped (eyebrow y = ${eyebrowOp.y.toFixed(0)}, expected near pad ≈ 65)`,
      );
    }
  }
}

// ── 5. Version bumped ──────────────────────────────────────────

{
  const versionMatch = pkgSrc.match(/"version":\s*"(0\.28\.0-[a-z]|0\.28\.\d+|0\.29\.0-[a-z]|0\.29\.\d+|0\.[3-9]\d?\.\d+(?:-[a-z]+)?)"/);
  const verStr = versionMatch?.[1] ?? "";
  const letterPart = verStr.match(/^0\.28\.0-([a-z])$/)?.[1];
  const minorPart = verStr.match(/^0\.28\.(\d+)$/)?.[1];
  const newerPhase = /^0\.(29|[3-9]\d?)\./.test(verStr);
  // v0.28.1 (minor bump) accepted as "newer than any letter"; v0.28.0-X
  // accepted if X >= required letter.
  if (newerPhase || minorPart !== undefined || (letterPart && letterPart >= "x")) {
    const display = minorPart !== undefined ? `0.28.${minorPart}` : verStr;
    { const letter = letterPart || "minor-bump"; void letter; }
    pass(`version is ${newerPhase ? verStr : display} (>= x, later minor, or newer phase)`);
  } else {
    fail(
      `version expected 0.28.0-x or later (or 0.28.1+ / 0.29+); got ${versionMatch?.[0] ?? "(no match)"}`,
    );
  }
}

// ── Summary ────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
