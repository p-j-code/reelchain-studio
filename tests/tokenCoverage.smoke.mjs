// tests/tokenCoverage.smoke.mjs
//
// v0.26.3 — guards the Visual System 1.0 token foundation.
//
// Phase 1 of the v0.27 redesign declared the canonical token suite
// (type / space / radius / shadow / mood / ease) at :root in
// baseStyles.ts. v0.26.3 ALSO migrated the easing references in the
// 8 cards from raw cubic-bezier(...) to var(--ease-enter-pop) /
// var(--ease-enter-snap). The eases are byte-identical (the var()
// resolves to the same bezier values that shipped in v0.26.2) but
// the migration means a future easing change happens in one place,
// not nine.
//
// This test asserts the contract:
//
//   (A) Token declarations. Every token the spec defines exists in
//       baseStyles.ts as a CSS custom property with the expected
//       value. If a token is renamed or deleted, downstream code
//       (Phase 2 redesigns, Phase 3 templates) loses its anchor.
//
//   (B) No raw card-pop bezier in cssAnimationLibrary. Phase 1
//       migrated every cubic-bezier(0.25, 1.4, 0.5, 1) and
//       cubic-bezier(0.4, 1.8, 0.5, 1) to a var(--ease-*) reference.
//       A new card that ships with a raw bezier value is a
//       regression — it bypasses the system the migration just
//       installed.
//
//   (C) The migrated ease references all carry their original
//       bezier as the var() fallback, so any environment that
//       fails to resolve the custom property (legacy browser,
//       CSS pre-processor, etc.) still gets the v0.26.2 value.
//
// What this test does NOT assert:
//   - That cards reference type tokens (they don't yet — Phase 1's
//     intent was declaration, not migration; bespoke clamp values
//     in cards get rewritten by Phase 2's card redesigns).
//   - That cards reference space/radius/shadow tokens (same reason).
//   - That mood tokens are read by any card (no card uses them in
//     v0.26.3; they wait for Phase 2/3).
//
// Run with: node --experimental-strip-types tests/tokenCoverage.smoke.mjs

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

// ── (A) Token declarations ────────────────────────────────────────

const baseStylesPath = join(
  repoRoot,
  "packages/shared/src/render/baseStyles.ts",
);
const baseStylesSrc = readFileSync(baseStylesPath, "utf8");

const expectedTokens = [
  // Type scale (5)
  ["--type-hero", "clamp(84px, 14cqw, 180px)"],
  ["--type-display", "clamp(54px,  9cqw, 110px)"],
  ["--type-body", "clamp(30px,  5cqw,  56px)"],
  ["--type-detail", "clamp(18px,  3cqw,  32px)"],
  ["--type-eyebrow", "clamp(12px,  2cqw,  18px)"],
  // Spacing scale (8)
  ["--space-0", "0"],
  ["--space-1", "clamp(4px,  0.5cqw,  6px)"],
  ["--space-2", "clamp(8px,    1cqw, 12px)"],
  ["--space-3", "clamp(12px, 1.5cqw, 18px)"],
  ["--space-4", "clamp(20px, 2.5cqw, 32px)"],
  ["--space-5", "clamp(32px,   4cqw, 56px)"],
  ["--space-6", "clamp(48px,   6cqw, 80px)"],
  ["--space-7", "clamp(72px,   9cqw,120px)"],
  // Radius scale (4)
  ["--radius-0", "0"],
  ["--radius-1", "4px"],
  ["--radius-2", "12px"],
  ["--radius-3", "24px"],
  // Shadow scale (3)
  ["--shadow-0", "none"],
  ["--shadow-1", "0 4px 12px rgba(0, 0, 0, 0.40)"],
  ["--shadow-2", "0 8px 32px rgba(0, 0, 0, 0.55)"],
  // Mood tokens (3) — declared, default to editorial
  ["--mood-surface", "var(--bone)"],
  ["--mood-text", "var(--ink)"],
  ["--mood-accent", "var(--gold)"],
  // Easing tokens (4 — three from spec + one for v0.26 backwards compat)
  ["--ease-enter-soft", "cubic-bezier(0.2,  0.6, 0.3, 1)"],
  ["--ease-enter-snap", "cubic-bezier(0.4,  1.8, 0.5, 1)"],
  ["--ease-enter-glide", "cubic-bezier(0.25, 1.0, 0.3, 1)"],
  ["--ease-enter-pop", "cubic-bezier(0.25, 1.4, 0.5, 1)"],
];

for (const [name, expectedValue] of expectedTokens) {
  // Match `--name: value;` allowing variable whitespace around the colon.
  // We test the literal string equality of the value (with whitespace
  // collapsed) because the CSS custom-property values in Phase 1 are
  // tuned to the spec — drift here is a real regression.
  const re = new RegExp(
    `--${name.replace(/^--/, "").replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}:\\s*([^;]+);`,
  );
  const m = baseStylesSrc.match(re);
  if (!m) {
    fail(`token ${name} not declared in baseStyles.ts`);
    continue;
  }
  const actual = m[1].trim().replace(/\s+/g, " ");
  const expected = expectedValue.trim().replace(/\s+/g, " ");
  if (actual !== expected) {
    fail(
      `token ${name} mismatch:\n      expected: ${expected}\n      got:      ${actual}`,
    );
    continue;
  }
  pass(`token ${name} declared with expected value`);
}

// ── (B) No raw card-pop bezier in cssAnimationLibrary ─────────────

const libPath = join(
  repoRoot,
  "packages/shared/src/render/cssAnimationLibrary.ts",
);
const libSrc = readFileSync(libPath, "utf8");

// The two specific bezier values that were migrated:
//   - cubic-bezier(0.25, 1.4, 0.5, 1)   → var(--ease-enter-pop)
//   - cubic-bezier(0.4, 1.8, 0.5, 1)    → var(--ease-enter-snap)
//
// Both should NEVER appear standalone (i.e. NOT inside a var() call)
// inside an `animation:` shorthand. They MAY appear as the fallback
// inside var(...) (which is the migrated form). They MAY also appear
// inside CSS comments (descriptive text). v0.27.0 added more comment
// references to the migration story; the test now tracks block-
// comment depth properly so a /* */ block that mentions the bezier
// values doesn't trip the assertion.
//
// Approach: walk lines tracking inComment state; for any non-comment
// line containing "animation:" and "cubic-bezier" but NOT "var(--ease-",
// flag it.

const lines = libSrc.split("\n");

/**
 * Mark each line as in-block-comment / not-in-block-comment so the
 * checks below can ignore commentary that talks ABOUT the eases.
 * Single-line // comments are also marked. Walks /* … *\/ pairs
 * linearly; assumes no nested block comments (which CSS doesn't
 * support anyway).
 */
function classifyComments(srcLines) {
  const out = new Array(srcLines.length).fill(false);
  let inBlock = false;
  for (let i = 0; i < srcLines.length; i++) {
    const l = srcLines[i];
    const trimmed = l.trim();
    if (inBlock) {
      out[i] = true;
      if (l.includes("*/")) inBlock = false;
      continue;
    }
    if (trimmed.startsWith("//")) {
      out[i] = true;
      continue;
    }
    if (l.includes("/*")) {
      out[i] = true;
      // Block comment may close on same line.
      const closeIdx = l.indexOf("*/", l.indexOf("/*") + 2);
      if (closeIdx === -1) inBlock = true;
      continue;
    }
  }
  return out;
}

const isComment = classifyComments(lines);

// v0.28.0a / v0.28.0b — spec-mandated cubic-bezier curves used by
// the in-hand overlay cards. Per `docs/reel-in-hand-overlays.html`
// and the v0.28.0a/b prompts' "DO NOT change the cubic-bezier
// curves" rule, these are tuned to the spec and must be inline
// (whitespace stripped). They're distinct from the v0.27 ease-
// token set (--ease-enter-pop / --ease-enter-snap etc.) and are
// NOT part of the v0.27.0 ease-token migration this rule is
// enforcing — so the migration check skips them rather than
// forces a token rename. If a new v28 curve is introduced, add
// it here.
//
// v0.28.0a curves: ovr-drop, ovr-pop, ovr-stamp on the 3 cards.
// v0.28.0b curves: card entrances + multi-element animations on
//                  the 5 new cards (infocard ovr-pop variant,
//                  polaroid ovr-mat, miniphone ovr-slideUp,
//                  coinstack coin-drop, scroll ovr-unfold +
//                  sc-stmp). 8 total, 4 distinct values (some
//                  cards share curves via :nth-child rules).
//
// v0.31.0i — extended for the P10 Chart Reveal cookbook curves.
// Two new spec-mandated curves land in this phase:
//   - cubic-bezier(0.4, 0, 0.4, 1) — chart-line path's stroke-
//     draw timing. S-curve override of v29-draw's canonical
//     `ease` recipe; the cookbook §P10 line variant calls for
//     a more purposeful "drawing" feel than plain ease.
//   - cubic-bezier(0.3, 0.7, 0.4, 1) — chart-bar's v29-barReveal
//     verb canonical. NEW verb added to baseStyles.ts in
//     v0.31.0i; this bezier IS the verb's curve-locked value
//     per the v29 motion-verbs table.
// Both are documented in CHANGELOG-v0.31.0-i.md §Architectural
// decision points. As with v28's allowlist entries, future
// cookbook curves get appended here when their cards ship.
const V28_ALLOWED_BEZIERS = new Set([
  // v0.28.0a
  "cubic-bezier(0.25,1.5,0.5,1)",
  "cubic-bezier(0.25,1.8,0.4,1)",
  "cubic-bezier(0.25,1.8,0.5,1)",
  // v0.28.0b
  "cubic-bezier(0.25,1.7,0.4,1)", // infocard card entrance
  "cubic-bezier(0.5,0.5,0.5,1)", // polaroid ovr-mat
  "cubic-bezier(0.5,1.4,0.5,1)", // coinstack coin-drop (5 :nth-child rules)
  "cubic-bezier(0.25,1.3,0.5,1)", // scroll ovr-unfold
  // v0.31.0i — P10 chart-reveal curves
  "cubic-bezier(0.4,0,0.4,1)",   // chart-line path draw (S-curve)
  "cubic-bezier(0.3,0.7,0.4,1)", // chart-bar v29-barReveal canonical
  // v0.31.0j — P08 quote-card curves
  "cubic-bezier(0.2,1.4,0.5,1)", // quote-authority v29-paperDrop (seal slam-down with overshoot)
]);

let rawBezierFound = 0;
for (let i = 0; i < lines.length; i++) {
  if (isComment[i]) continue;
  const l = lines[i];
  if (!l.includes("animation:")) continue;
  if (!l.includes("cubic-bezier")) continue;
  if (l.includes("var(--ease-")) continue;
  // v0.28.0a — extract the cubic-bezier(...) substring (whitespace
  // stripped) and skip if it's one of the spec-allowed v28 curves.
  const bezierMatch = l.match(/cubic-bezier\([^)]+\)/);
  if (bezierMatch) {
    const stripped = bezierMatch[0].replace(/\s+/g, "");
    if (V28_ALLOWED_BEZIERS.has(stripped)) continue;
  }
  fail(`cssAnimationLibrary.ts:${i + 1}: raw cubic-bezier in animation:`);
  console.error(`  > ${l}`);
  rawBezierFound += 1;
}
if (rawBezierFound === 0) {
  pass("no raw cubic-bezier in animation: shorthand (all migrated to var)");
}

// ── (C) Migrated eases carry the original bezier as var() fallback ──

// For every non-comment line that uses var(--ease-enter-pop), assert
// its fallback is exactly cubic-bezier(0.25, 1.4, 0.5, 1).
// For every non-comment line that uses var(--ease-enter-snap), assert
// its fallback is exactly cubic-bezier(0.4, 1.8, 0.5, 1).

const popPattern =
  /var\(--ease-enter-pop,\s*cubic-bezier\(0\.25,\s*1\.4,\s*0\.5,\s*1\)\)/;
const snapPattern =
  /var\(--ease-enter-snap,\s*cubic-bezier\(0\.4,\s*1\.8,\s*0\.5,\s*1\)\)/;

let popCount = 0;
let snapCount = 0;
let popMissingFallback = 0;
let snapMissingFallback = 0;

for (let i = 0; i < lines.length; i++) {
  if (isComment[i]) continue;
  const l = lines[i];
  if (l.includes("var(--ease-enter-pop")) {
    popCount += 1;
    if (!popPattern.test(l)) {
      fail(
        `cssAnimationLibrary.ts:${i + 1}: var(--ease-enter-pop) missing or wrong fallback`,
      );
      console.error(`  > ${l}`);
      popMissingFallback += 1;
    }
  }
  if (l.includes("var(--ease-enter-snap")) {
    snapCount += 1;
    if (!snapPattern.test(l)) {
      fail(
        `cssAnimationLibrary.ts:${i + 1}: var(--ease-enter-snap) missing or wrong fallback`,
      );
      console.error(`  > ${l}`);
      snapMissingFallback += 1;
    }
  }
}

// v0.26.3 expectation: 8 var(--ease-enter-pop) refs (numbered-list,
// comparison-chips, bill-card, solution-card, alert-banner,
// caption-card-bg, letterbox-text-bg ×2 keyframes).
// v0.27.0 didn't add any more references in real CSS rules — the
// new cards (data-reveal, enumeration) use --ease-enter-glide. The
// expected count stays at 8.
if (popCount !== 8) {
  fail(
    `expected 8 var(--ease-enter-pop) references, found ${popCount}`,
  );
} else {
  pass(`8 var(--ease-enter-pop) references (one per migrated keyframe)`);
}

// Phase 1 expectation: 1 var(--ease-enter-snap) ref (stamp-reveal).
if (snapCount !== 1) {
  fail(
    `expected 1 var(--ease-enter-snap) reference, found ${snapCount}`,
  );
} else {
  pass(`1 var(--ease-enter-snap) reference (stamp-reveal)`);
}

if (popMissingFallback === 0 && snapMissingFallback === 0) {
  pass("every var(--ease-*) carries the v0.26.2-equivalent fallback");
}

// ── Summary ───────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
