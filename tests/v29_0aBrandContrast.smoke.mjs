// tests/v29_0aBrandContrast.smoke.mjs
//
// v0.29.0a — WCAG contrast guard for the v29 token palette.
//
// Three assertions, programmatic, no dependency on a contrast
// library — the relative-luminance + contrast-ratio helpers are
// inlined below (sRGB → linear → luminance, then WCAG 2.x ratio).
//
// The thresholds are the WCAG 2.x AA / AAA bands:
//   - 4.5  → AA for normal text (< 24px) / large bold (≥ 18.66px)
//   - 7.0  → AAA for normal text
//
// Cookbook tokens checked:
//   - gold      (#E8B41B) on ink (#0A0A0A) — used for hero stats,
//                                            labels, icon strokes.
//   - bone      (#FAF7F0) on ink (#0A0A0A) — body text on dark.
//   - gold-glow (#FFD96B) on ink (#0A0A0A) — emphasized stats /
//                                            CTA highlight.
//
// If any of these falls below threshold the cookbook palette has
// drifted from a token the design system promises to keep readable
// and the smoke fails before MP4 export ships unreadable text.
//
// Run with: tsx tests/v29_0aBrandContrast.smoke.mjs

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

// ════════════════════════════════════════════════════════════════
// Helpers — sRGB hex → relative luminance → WCAG contrast ratio
// ════════════════════════════════════════════════════════════════

function hexToRgb(hex) {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) throw new Error(`invalid hex: ${hex}`);
  const n = parseInt(m[1], 16);
  return {
    r: (n >> 16) & 0xff,
    g: (n >> 8) & 0xff,
    b: n & 0xff,
  };
}

// WCAG 2.x relative-luminance formula. sRGB channel → linear via
// the piecewise function, then weighted sum.
function relativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const channel = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const R = channel(r);
  const G = channel(g);
  const B = channel(b);
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

function contrastRatio(a, b) {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function assertContrastGte(name, fg, bg, threshold) {
  const ratio = contrastRatio(fg, bg);
  const formatted = ratio.toFixed(2);
  if (ratio >= threshold) {
    pass(`${name}: ${fg} on ${bg} = ${formatted}:1 (≥ ${threshold}:1)`);
  } else {
    fail(`${name}: ${fg} on ${bg} = ${formatted}:1 (< ${threshold}:1)`);
  }
}

// ════════════════════════════════════════════════════════════════
// Assertions
// ════════════════════════════════════════════════════════════════

console.log("\n── v29 token palette contrast (WCAG 2.x) ────────────────────");

assertContrastGte("gold on ink", "#E8B41B", "#0A0A0A", 4.5);
assertContrastGte("bone on ink", "#FAF7F0", "#0A0A0A", 7);
assertContrastGte("gold-glow on ink", "#FFD96B", "#0A0A0A", 4.5);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(`\n──────────────────────────────────────────────────────────`);
console.log(`Total: ${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
