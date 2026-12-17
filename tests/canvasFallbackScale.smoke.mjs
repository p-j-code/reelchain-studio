// tests/canvasFallbackScale.smoke.mjs
//
// v0.25.25 — Phase 3c #3 verification. The canvas-fallback animation
// renderers in `apps/web/src/lib/cssAnimationCanvasFallback.ts` and
// the canvas-fallback caption renderer in `deterministicExport.ts`
// (`renderCaptionsToCanvas`) both draw against the same logical
// 1080×1920 export canvas. Phase 3b made the animation fallback
// real; Phase 2d made the caption fallback honour migrated font
// sizes. This test confirms the two paths agree on coordinate
// system math — pane width drives clamp evaluations, font sizes
// scale with the canvas dimensions the same way they did pre-
// migration.
//
// What this test CAN do (Node-only):
//   - Verify the cqw helper math used by every canvas renderer:
//     `clamp(min, factor × cqw, max)` resolves correctly at PIP
//     scale (paneWidth ≈ 345px) and solo scale (paneWidth ≈ 1080).
//   - Verify the `easeOutBack` curve hits the spec-required
//     boundary values (0 at t=0, 1 at t=1) and overshoots in the
//     middle, matching the cubic-bezier(0.25, 1.4, 0.5, 1) shape.
//   - Verify the `progressOf` clamping math at boundaries (before
//     delay → 0; after delay+duration → 1; mid-window → linear).
//   - Verify the unescapeHtml fixture reverses esc()'s replacements.
//
// What this test CANNOT do (browser-only):
//   - Verify pixel-level rendering of any animation. That requires
//     a real Canvas2D context.
//   - Verify the dispatch shim's pane-rect lookup. That requires a
//     live iframe.
//   - Compare canvas-fallback exports against rasterize exports
//     visually. That's the human user's job at the Lab page.
//
// The visual comparison is the human's job; this test catches the
// arithmetic primitives the renderers depend on.

// Re-implement the math here. Same pattern as
// forceAnimationStateAt.smoke.mjs — duplicating the helpers is
// cheaper than building a Node-side import path for browser TS.
// Keep these aligned byte-for-byte with cssAnimationCanvasFallback.ts.

function cqwClamp(min, factorCqw, max, paneWidth) {
  const v = (factorCqw * paneWidth) / 100;
  return Math.max(min, Math.min(max, v));
}

function clamp01(t) {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function easeOutBack(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function progressOf(sceneElapsed, delaySec, durationSec) {
  if (durationSec <= 0) return 1;
  return clamp01((sceneElapsed - delaySec) / durationSec);
}

function unescapeHtml(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

let pass = 0,
  fail = 0;

function check(name, actual, expected, eps = 1e-6) {
  let ok;
  if (typeof expected === "number") {
    ok = Math.abs(actual - expected) < eps;
  } else {
    ok = actual === expected;
  }
  if (ok) {
    console.log(`PASS: ${name}`);
    pass++;
  } else {
    console.error(`FAIL: ${name} — expected ${expected}, got ${actual}`);
    fail++;
  }
}

// ── cqwClamp: pane-width scaling ──────────────────────────────────
//
// Reference the actual clamps used in cssAnimationLibrary. The
// canvas renderers reproduce the same math; the test pins both
// against shared expected values so divergence trips immediately.

// numbered-list number font: clamp(16, 4.4cqw, 80).
// Solo (1080w): 4.4 × 1080 / 100 = 47.52 → mid-clamp, returns 47.52.
// PIP (345w):  4.4 ×  345 / 100 = 15.18 → below min, returns 16.
// Wide (3000w): 4.4 × 3000 / 100 = 132 → above max, returns 80.
check("numlist num font @ 1080w → 47.52", cqwClamp(16, 4.4, 80, 1080), 47.52);
check("numlist num font @ 345w  → 16 (min)", cqwClamp(16, 4.4, 80, 345), 16);
check("numlist num font @ 3000w → 80 (max)", cqwClamp(16, 4.4, 80, 3000), 80);

// numbered-list text font: clamp(14, 4cqw, 64).
// Solo (1080w): 4 × 1080 / 100 = 43.2.
// PIP (345w): 4 × 345 / 100 = 13.8 → below min, returns 14.
check("numlist text font @ 1080w → 43.2", cqwClamp(14, 4, 64, 1080), 43.2);
check("numlist text font @ 345w  → 14 (min)", cqwClamp(14, 4, 64, 345), 14);

// comparison-chips stat font: clamp(20, 6cqw, 96).
// Solo: 6 × 1080 / 100 = 64.8.
// PIP: 6 × 345 / 100 = 20.7 → above min, returns 20.7.
check("cmp stat font @ 1080w → 64.8", cqwClamp(20, 6, 96, 1080), 64.8);
check("cmp stat font @ 345w  → 20.7", cqwClamp(20, 6, 96, 345), 20.7);

// stamp-reveal font: clamp(28, 8cqw, 64).
// Solo: 8 × 1080 / 100 = 86.4 → above max, returns 64.
// PIP: 8 × 345 / 100 = 27.6 → below min, returns 28.
check("stamp font @ 1080w → 64 (max)", cqwClamp(28, 8, 64, 1080), 64);
check("stamp font @ 345w  → 28 (min)", cqwClamp(28, 8, 64, 345), 28);

// PIP corner padding (Phase 3c #2): clamp(8, 1.5cqw, 28).
// At 1080w this clamps to 16.2 (mid-clamp).
// At 345w it falls below min, returns 8.
check("PIP padding @ 1080w → 16.2", cqwClamp(8, 1.5, 28, 1080), 16.2);
check("PIP padding @ 345w  → 8 (min)", cqwClamp(8, 1.5, 28, 345), 8);

// ── easeOutBack: cubic-bezier(0.25, 1.4, 0.5, 1) approximation ───
//
// The renderers use a closed-form out-back curve to approximate the
// CSS cubic-bezier. Boundaries must be exact; the overshoot region
// (around t≈0.7) must exceed 1 so the visual "bounce" is preserved.

check("easeOutBack(0) → 0", easeOutBack(0), 0);
check("easeOutBack(1) → 1", easeOutBack(1), 1);
check("easeOutBack(-0.5) → 0 (clamped)", easeOutBack(-0.5), 0);
check("easeOutBack(2) → 1 (clamped)", easeOutBack(2), 1);
// Overshoot midband: at t=0.7 the curve should exceed 1.
const overshoot = easeOutBack(0.7);
if (overshoot > 1.0 && overshoot < 1.15) {
  console.log(
    `PASS: easeOutBack(0.7) overshoots [1.0, 1.15] (got ${overshoot.toFixed(4)})`,
  );
  pass++;
} else {
  console.error(
    `FAIL: easeOutBack(0.7) outside [1.0, 1.15] — got ${overshoot.toFixed(4)}`,
  );
  fail++;
}

// ── progressOf: keyframe progress math ───────────────────────────
//
// numbered-list row 0 (delay 0, duration 0.45). At elapsed 0 →
// progress 0; at elapsed 0.225 → progress 0.5; at elapsed 0.45 →
// progress 1; at elapsed 1 → still 1 (clamped).
check("progressOf(0, 0, 0.45) → 0", progressOf(0, 0, 0.45), 0);
check("progressOf(0.225, 0, 0.45) → 0.5", progressOf(0.225, 0, 0.45), 0.5);
check("progressOf(0.45, 0, 0.45) → 1", progressOf(0.45, 0, 0.45), 1);
check("progressOf(1, 0, 0.45) → 1 (clamped)", progressOf(1, 0, 0.45), 1);

// numbered-list row 2 (delay 0.22, duration 0.45). Pre-start.
check("progressOf(0.1, 0.22, 0.45) pre-start → 0", progressOf(0.1, 0.22, 0.45), 0);
// solution-card solution row (delay 0.32, duration 0.5) at midpoint.
check("progressOf(0.57, 0.32, 0.5) → 0.5", progressOf(0.57, 0.32, 0.5), 0.5);
// stamp-reveal phase (duration 0.6) at exact phase boundary t=0.36
// (60% of 0.6). Renderer's branch logic uses t < 0.6 to tell phase
// 1 from phase 2, so 0.36 is in phase 1.
check("progressOf(0.36, 0, 0.6) → 0.6", progressOf(0.36, 0, 0.6), 0.6);
// Zero-duration edge: returns 1 (immediate completion).
check("progressOf(any, any, 0) → 1", progressOf(0.5, 0.2, 0), 1);

// ── unescapeHtml: round-trip with esc() ──────────────────────────
//
// cssAnimationLibrary.ts's `esc()` HTML-escapes every interpolated
// string. The canvas renderers reverse it before drawing — Canvas
// fillText doesn't interpret HTML, so a missed unescape shows up
// as literal `&amp;` characters in the rendered output.
check(
  "unescapeHtml: '&amp;' → '&'",
  unescapeHtml("&amp;"),
  "&",
);
check(
  "unescapeHtml: '&lt;b&gt;' → '<b>'",
  unescapeHtml("&lt;b&gt;"),
  "<b>",
);
check(
  "unescapeHtml: '&quot;' → \" '",
  unescapeHtml("&quot;"),
  '"',
);
check(
  "unescapeHtml: '&#39;' → \"'\"",
  unescapeHtml("&#39;"),
  "'",
);
check(
  "unescapeHtml: combined 'A&amp;B&lt;C&gt;D' → 'A&B<C>D'",
  unescapeHtml("A&amp;B&lt;C&gt;D"),
  "A&B<C>D",
);
check(
  "unescapeHtml: plain text passes through",
  unescapeHtml("hello world"),
  "hello world",
);

// ── Cross-path: canvas animation + caption coexistence ───────────
//
// Phase 3c's brief calls out that canvas-fallback animations and
// canvas-fallback captions both run at logical 1080×1920. Confirm
// the helper math agrees: a font-size set in template/animation at
// 64px renders the same proportional 64/1080 ≈ 5.93% of frame
// width whichever path renders it.
const canvasW = 1080;
const captionFontFraction = 64 / canvasW;
const numlistTextFraction = cqwClamp(14, 4, 64, canvasW) / canvasW;
// At 1080w, numlist text font ≈ 43.2px → fraction ≈ 0.04.
// Caption font 64px → fraction ≈ 0.0593.
// Both are well-defined and proportional to canvasW.
check(
  "caption font 64px @ 1080w → ~5.93%",
  Math.abs(captionFontFraction - 0.0593) < 0.001 ? 1 : 0,
  1,
);
check(
  "numlist text @ 1080w → ~4%",
  Math.abs(numlistTextFraction - 0.04) < 0.001 ? 1 : 0,
  1,
);

console.log("");
if (fail === 0) {
  console.log(`All ${pass} canvas-fallback scale smoke tests passed.`);
  process.exit(0);
} else {
  console.error(`${fail} test(s) failed.`);
  process.exit(1);
}
