// tests/v28_0wExportCanvasLookAware.smoke.mjs
//
// v0.28.0-w — Canvas-fallback look-aware wrapper paint for
// stamp-reveal. Fixes the export side of the v0.28.0-t/u/v stamp
// fixes.
//
// THE PROBLEM:
//
//   v0.28.0-t / -u / -v shipped CSS edits to cssAnimationLibrary.ts
//   that:
//     - Added rgba fallbacks before color-mix on stamp-reveal
//       poster + dark-frame .anim-stamp wrappers
//     - Tightened the pane-transparent rule to scope by data-look
//     - Painted editorial-look stamp-reveal at 80% ink (matching
//       poster + dark-frame's 80% pattern, just at ink instead of
//       gold)
//
//   The user upgraded, re-rendered, re-exported — and reported the
//   exported MP4 looked unchanged. Frame extraction confirmed:
//     - Scene 2 (HIGH FASHION poster): small bordered text mark
//       on the speaker, NO 80% gold panel.
//     - Scene 3 (split: editorial LONG CHAIN | poster 14" COLLAR):
//       same — two small text marks, neither pane has a panel.
//
//   Diagnosis: the export pipeline doesn't use the CSS at all. It
//   uses cssAnimationCanvasFallback.ts — a 2,124-line file with
//   parallel JavaScript canvas-drawing functions for every card.
//   When the export runs, deterministicExport.ts iterates each
//   pane with a `data-anim-id` attribute and calls the matching
//   canvas renderer. The pre-v0.28.0-w stamp-reveal canvas
//   renderer:
//     - Drew only the bordered text mark (white-tint inner box +
//       gold border + gold text)
//     - Never painted a wrapper background
//     - Had NO concept of `look` — all variants drew identically
//
// THE FIX:
//
//   Two coordinated edits:
//
//   1. apps/web/src/lib/deterministicExport.ts (dispatch site):
//      Read pane.dataset.look and forward it as props._look so
//      look-aware canvas renderers can branch on the variant.
//      Mirrors the existing `_handX` / `_handY` pattern v0.28.0-h
//      added for anchored cards. Only stamp-reveal uses _look in
//      this patch; future card renderers can read the same prop.
//
//   2. apps/web/src/lib/cssAnimationCanvasFallback.ts
//      (stampRevealRenderer): Branch on props._look to determine:
//        - Wrapper bg fill (full-pane, painted axis-aligned BEFORE
//          the rotated bordered text). Poster paints rgba(232, 180,
//          27, 0.8); editorial + dark-frame paint rgba(10, 10, 10,
//          0.8). Master video shows through at 20%.
//        - Border colour (poster: ink; editorial + dark-frame:
//          gold)
//        - Text colour (poster: ink; editorial + dark-frame: gold)
//        - Inner tint (poster: black 0.06; editorial + dark-frame:
//          white 0.06)
//      Mirrors the CSS rules in cssAnimationLibrary.ts for the
//      `.anim-stamp` and `.anim-stamp-mark` selectors under each
//      data-look variant.
//
// What this smoke pins:
//
//   1. Dispatch reads pane.dataset.look and assigns to props._look.
//   2. stampRevealRenderer source contains the look branches and
//      the wrapper rgba constants.
//   3. Wrapper fill (rect.x, rect.y, rect.w, rect.h) happens
//      BEFORE ctx.rotate / ctx.scale (axis-aligned).
//   4. Functional: invoking the renderer with each look value
//      (poster, dark-frame, undefined) produces a fillRect over
//      the full pane with the expected wrapper colour.
//   5. Border + text colour change with look (functional check).
//   6. Version bumped to 0.28.0-w.
//
// What this smoke does NOT pin:
//
//   - RENDERER_VERSION is not bumped in v0.28.0-w. The fix is
//     entirely in runtime app code (deterministicExport.ts +
//     cssAnimationCanvasFallback.ts); the cached
//     assembledReel.html doesn't need to change. The v0.28.0-v
//     CSS edits that DO need the cache invalidation are already
//     covered by RENDERER_VERSION = 2 from v0.28.0-v.
//
//   - Anchored canvas renderers (scenes 9, 10, 14, 15) are NOT
//     fixed in v0.28.0-w. Those have separate symptoms (cards not
//     visible at all in the export) and need separate audit. The
//     user explicitly chose option A (smallest fix first) to
//     verify the canvas-fallback theory before committing to the
//     larger anchored-card audit.
//
//   - data-reveal layout (scene 13: rows stacked top-left instead
//     of centered column) is NOT fixed in v0.28.0-w. Same reason
//     as above.
//
// Run: tsx tests/v28_0wExportCanvasLookAware.smoke.mjs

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

const deterministicSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts"),
  "utf8",
);
const fallbackSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/cssAnimationCanvasFallback.ts"),
  "utf8",
);
const pkgSrc = readFileSync(join(repoRoot, "package.json"), "utf8");

// ── 1. Dispatch site reads data-look ────────────────────────────

assertContains(
  "deterministicExport: reads pane.dataset.look",
  deterministicSrc,
  "const look = pane.dataset.look;",
);
assertContains(
  "deterministicExport: assigns to props._look",
  deterministicSrc,
  "props._look = look;",
);
// Make sure the assignment is conditional (only when data-look
// present), so editorial panes (no attribute) keep _look undefined.
assertContains(
  "deterministicExport: data-look forwarding is conditional",
  deterministicSrc,
  "if (look) {\n      props._look = look;",
);

// ── 2. stampRevealRenderer is look-aware ────────────────────────

{
  const stampStart = fallbackSrc.indexOf(
    "const stampRevealRenderer: AnimationRenderer",
  );
  const stampEnd = fallbackSrc.indexOf("// ── 7.", stampStart);
  if (stampStart < 0 || stampEnd < 0) {
    fail("stamp-reveal renderer block not found");
  } else {
    const block = fallbackSrc.slice(stampStart, stampEnd);
    if (block.includes("props._look")) {
      pass("stampRevealRenderer: reads props._look");
    } else {
      fail("stampRevealRenderer: missing props._look read");
    }
    if (block.includes('look === "poster"')) {
      pass("stampRevealRenderer: branches on poster look");
    } else {
      fail("stampRevealRenderer: missing poster branch");
    }
    if (block.includes('look === "dark-frame"')) {
      pass("stampRevealRenderer: branches on dark-frame look");
    } else {
      fail("stampRevealRenderer: missing dark-frame branch");
    }
    if (block.includes("rgba(232, 180, 27, 0.8)")) {
      pass("stampRevealRenderer: 80% gold wrapper rgba present");
    } else {
      fail("stampRevealRenderer: missing 80% gold wrapper rgba");
    }
    if (block.includes("rgba(10, 10, 10, 0.8)")) {
      pass("stampRevealRenderer: 80% ink wrapper rgba present");
    } else {
      fail("stampRevealRenderer: missing 80% ink wrapper rgba");
    }
    if (block.includes("rgba(0, 0, 0, 0.06)")) {
      pass(
        "stampRevealRenderer: poster inner tint (black 0.06) present",
      );
    } else {
      fail(
        "stampRevealRenderer: missing poster inner tint (black 0.06)",
      );
    }
    if (block.includes("rgba(255, 255, 255, 0.06)")) {
      pass(
        "stampRevealRenderer: editorial / dark-frame inner tint (white 0.06) present",
      );
    } else {
      fail(
        "stampRevealRenderer: missing editorial / dark-frame inner tint",
      );
    }
    // ── 3. Wrapper fill BEFORE rotate/scale ────────────────────
    const wrapperFillIdx = block.indexOf(
      "ctx.fillRect(rect.x, rect.y, rect.w, rect.h)",
    );
    const rotateIdx = block.indexOf("ctx.rotate(");
    if (
      wrapperFillIdx > 0 &&
      rotateIdx > 0 &&
      wrapperFillIdx < rotateIdx
    ) {
      pass(
        "stampRevealRenderer: full-pane wrapper fill happens BEFORE rotation/scale",
      );
    } else {
      fail(
        `stampRevealRenderer: wrapper fill order wrong (wrapper=${wrapperFillIdx}, rotate=${rotateIdx})`,
      );
    }
  }
}

// ── 4. Functional: invoke renderer + verify fillRect colour ─────

const fallback = await import(
  join(repoRoot, "apps/web/src/lib/cssAnimationCanvasFallback.ts")
);
const { ANIMATION_CANVAS_RENDERERS } = fallback;
const stampRenderer = ANIMATION_CANVAS_RENDERERS["stamp-reveal"];

if (typeof stampRenderer !== "function") {
  fail("ANIMATION_CANVAS_RENDERERS['stamp-reveal'] is not a function");
}

// Stub canvas context that records every drawing call. Mirrors the
// pattern v28_0hCanvasRenderers.smoke.mjs uses.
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
    strokeRect(x, y, w, h) {
      ops.push({
        type: "strokeRect",
        rect: { x, y, w, h },
        color: _strokeStyle,
        width: _lineWidth,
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

// Helper: find the FIRST fillRect that covers the full pane rect.
// The look-aware wrapper fill is painted FIRST (before any save/
// translate/rotate), so the first fillRect with rect dims === full
// pane is the wrapper.
function firstFullPaneFill(ops, rect) {
  return ops.find(
    (op) =>
      op.type === "fillRect" &&
      op.rect.x === rect.x &&
      op.rect.y === rect.y &&
      op.rect.w === rect.w &&
      op.rect.h === rect.h,
  );
}

// Test poster look
{
  const ctx = makeCtxStub();
  stampRenderer(
    ctx,
    fullStageRect,
    { text: "HIGH FASHION", _look: "poster" },
    1.0, // sceneElapsed past the 0.6s entrance
    fakeTheme,
  );
  const wrapperFill = firstFullPaneFill(ctx._ops, fullStageRect);
  if (wrapperFill && wrapperFill.color === "rgba(232, 180, 27, 0.8)") {
    pass(
      "functional: poster look paints 80% gold full-pane wrapper",
    );
  } else {
    fail(
      `functional: poster wrapper fill missing or wrong color (got ${wrapperFill?.color ?? "(none)"})`,
    );
  }
  // Verify text colour is ink (poster override)
  const textOp = ctx._ops.find((op) => op.type === "fillText");
  if (textOp && textOp.color === fakeTheme.ink) {
    pass("functional: poster look paints text in ink");
  } else {
    fail(
      `functional: poster text colour wrong (expected ${fakeTheme.ink}, got ${textOp?.color ?? "(none)"})`,
    );
  }
  // Verify border colour is ink
  const strokeOp = ctx._ops.find((op) => op.type === "strokeRect");
  if (strokeOp && strokeOp.color === fakeTheme.ink) {
    pass("functional: poster look paints border in ink");
  } else {
    fail(
      `functional: poster border colour wrong (expected ${fakeTheme.ink}, got ${strokeOp?.color ?? "(none)"})`,
    );
  }
}

// Test dark-frame look
{
  const ctx = makeCtxStub();
  stampRenderer(
    ctx,
    fullStageRect,
    { text: "DARK", _look: "dark-frame" },
    1.0,
    fakeTheme,
  );
  const wrapperFill = firstFullPaneFill(ctx._ops, fullStageRect);
  if (wrapperFill && wrapperFill.color === "rgba(10, 10, 10, 0.8)") {
    pass(
      "functional: dark-frame look paints 80% ink full-pane wrapper",
    );
  } else {
    fail(
      `functional: dark-frame wrapper fill missing or wrong color (got ${wrapperFill?.color ?? "(none)"})`,
    );
  }
  const textOp = ctx._ops.find((op) => op.type === "fillText");
  if (textOp && textOp.color === fakeTheme.gold) {
    pass("functional: dark-frame look paints text in gold");
  } else {
    fail(
      `functional: dark-frame text colour wrong (expected ${fakeTheme.gold}, got ${textOp?.color ?? "(none)"})`,
    );
  }
}

// Test editorial (no _look prop, simulating a pane with no
// data-look attribute)
{
  const ctx = makeCtxStub();
  stampRenderer(
    ctx,
    fullStageRect,
    { text: "EDITORIAL" }, // no _look
    1.0,
    fakeTheme,
  );
  const wrapperFill = firstFullPaneFill(ctx._ops, fullStageRect);
  if (wrapperFill && wrapperFill.color === "rgba(10, 10, 10, 0.8)") {
    pass(
      "functional: editorial (no _look) paints 80% ink full-pane wrapper",
    );
  } else {
    fail(
      `functional: editorial wrapper fill missing or wrong color (got ${wrapperFill?.color ?? "(none)"})`,
    );
  }
  const textOp = ctx._ops.find((op) => op.type === "fillText");
  if (textOp && textOp.color === fakeTheme.gold) {
    pass("functional: editorial paints text in gold");
  } else {
    fail(
      `functional: editorial text colour wrong (expected ${fakeTheme.gold}, got ${textOp?.color ?? "(none)"})`,
    );
  }
}

// Test that wrapper fill happens BEFORE the bordered text in
// runtime op order (the source-level check covers the static
// case; this verifies execution order).
{
  const ctx = makeCtxStub();
  stampRenderer(
    ctx,
    fullStageRect,
    { text: "ORDER", _look: "poster" },
    1.0,
    fakeTheme,
  );
  const wrapperIdx = ctx._ops.findIndex(
    (op) =>
      op.type === "fillRect" &&
      op.rect.x === 0 &&
      op.rect.y === 0 &&
      op.rect.w === fullStageRect.w &&
      op.rect.h === fullStageRect.h,
  );
  const rotateIdx = ctx._ops.findIndex((op) => op.type === "rotate");
  if (wrapperIdx >= 0 && rotateIdx >= 0 && wrapperIdx < rotateIdx) {
    pass(
      "runtime: wrapper full-pane fill executes BEFORE ctx.rotate (axis-aligned)",
    );
  } else {
    fail(
      `runtime: op order wrong (wrapperIdx=${wrapperIdx}, rotateIdx=${rotateIdx})`,
    );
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
  if (newerPhase || minorPart !== undefined || (letterPart && letterPart >= "w")) {
    const display = minorPart !== undefined ? `0.28.${minorPart}` : verStr;
    { const letter = letterPart || "minor-bump"; void letter; }
    pass(`version is ${newerPhase ? verStr : display} (>= w, later minor, or newer phase)`);
  } else {
    fail(
      `version expected 0.28.0-w or later (or 0.28.1+ / 0.29+); got ${versionMatch?.[0] ?? "(no match)"}`,
    );
  }
}

// ── Summary ────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
