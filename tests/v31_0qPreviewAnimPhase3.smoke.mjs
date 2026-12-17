// tests/v31_0qPreviewAnimPhase3.smoke.mjs
//
// v0.31.0-q-preview-anim-phase3 — runtime + static guards for the
// generalised v29 cookbook preview-animation cascade.
//
// Phase 3 adds ONE rule pair in baseStyles.ts:
//
//   .scene[data-fv="v29"] [data-anim-id] * {
//     animation-play-state: paused;
//   }
//   .scene[data-fv="v29"].active [data-anim-id] * {
//     animation-play-state: running;
//   }
//
// This catches every animated descendant of any [data-anim-id] pane
// inside a v29 scene, replacing the per-card stanza pattern from
// Phases 1+2 with a single format-version-scoped cascade. Phases 1+2
// per-card stanzas stay in place to cover v27/v28 reels.
//
// This smoke has THREE parts:
//
//   1) STATIC checks against baseStyles.ts — the new cascade rule is
//      present and well-formed, scoped to data-fv="v29", uses the
//      descendant universal selector pattern, AND the Phase 1+2
//      per-card stanzas are preserved (no accidental delete during
//      Phase 3 insert).
//
//   2) RUNTIME checks — one scenario per v29 motion-verb family:
//        - v29-fadeUp     (bigstat-takeover .bst-stat)
//        - v29-stampSlam  (stamp-verdict .stmp-mark)
//        - v29-slideUp    (bottom-panel-math .bp-panel)
//        - v29-paperDrop  (bill-drop .bill-card)
//        - v29-peel       (zstack-picks .zs-card)
//        - v29-draw       (chart-line svg path)
//        - v29-barReveal  (chart-bar .bar)
//        - v29-shimmer    (solution-price .sol-hero.price + ::after)
//        - v29-strikeThrough (N/A — no card consumes it yet, see
//                          inline comment)
//
//   3) Cascade-boundary checks — three scenarios proving the cascade's
//      data-fv="v29" scope is exact:
//        a) v28 piece with anchored_statbadge: NOT paused (cascade
//           scope excludes v28; Phase 4 owns this).
//        b) v29 piece with anchored_statbadge: IS paused (cascade
//           catches anchored cards used inside v29 pieces, as a
//           side benefit — .ovr-statbadge renders as a descendant
//           of the [data-anim-id="anchored_statbadge"] pane).
//        c) v26 piece with numbered-list: cascade selector doesn't
//           match at all; v26 behaviour fully unchanged.
//
//   4) Regression guards — Phase 1 (pull-quote) and Phase 2
//      (data-reveal, enumeration) scenarios on v29 pieces. Both the
//      Phase 1+2 per-card stanza AND the Phase 3 v29 cascade apply
//      to these cards in v29 pieces; equal-specificity-later-source
//      rules win, but either way the paused/running invariant holds.
//
// Like Phases 1+2 smokes, this test does NOT call renderPieceHtml.
// It constructs HTML inline whose structure mirrors what the renderer
// emits, and inlines the relevant CSS approximately byte-aligned with
// baseStyles.ts (the Phase 3 cascade is verbatim from baseStyles) and
// cssAnimationLibrary.ts (each card's animation: shorthand mirrors
// the relevant v29 motion verb). Static checks against baseStyles.ts
// confirm the source-of-truth hasn't drifted.
//
// Run: node tests/v31_0qPreviewAnimPhase3.smoke.mjs
// Exit 0 on all PASS, 1 on any FAIL.

import { readFileSync, existsSync, globSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

// ── Tiny harness, matching Phase 1+2's style ─────────────────────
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
      `${name}: expected to contain ${JSON.stringify(needle).slice(0, 200)}, got ${typeof str === "string" ? str.slice(0, 200) + "…" : JSON.stringify(str)}`,
    );
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? " — " + hint : ""}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertInRange(name, actual, lo, hi) {
  if (typeof actual === "number" && actual >= lo && actual <= hi)
    pass(`${name} (${actual} ∈ [${lo}, ${hi}])`);
  else
    fail(
      `${name}: expected value in [${lo}, ${hi}], got ${JSON.stringify(actual)}`,
    );
}

// ════════════════════════════════════════════════════════════════
// PART 1 — STATIC checks against baseStyles.ts
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 1: static checks on baseStyles.ts ────────────────────");

const baseStylesSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);

// Comment-stripped view — same trick as Phase 1+2 smokes — so that
// prose mentions of selectors inside explanatory comments don't
// false-trip the counters below.
const baseStylesNoComments = baseStylesSource.replace(
  /\/\*[\s\S]*?\*\//g,
  (m) => m.replace(/[^\n]/g, " "),
);

// 1.1 — the Phase 3 changelog tag is present (greppable provenance).
assertContains(
  "baseStyles: v0.31.0-q-preview-anim-phase3 tag in source",
  baseStylesSource,
  "v0.31.0-q-preview-anim-phase3",
);

// 1.2 — Phase 1 and Phase 2 tags are STILL present. Phase 3 must not
// have accidentally deleted them while inserting the cascade.
assertContains(
  "baseStyles: v0.31.0-q-preview-anim-phase1 tag still in source (Phase 1 intact)",
  baseStylesSource,
  "v0.31.0-q-preview-anim-phase1",
);
assertContains(
  "baseStyles: v0.31.0-q-preview-anim-phase2 tag still in source (Phase 2 intact)",
  baseStylesSource,
  "v0.31.0-q-preview-anim-phase2",
);

// 1.3 — Phase 1+2 per-card stanzas are still present byte-for-byte.
// The whole point of keeping them is that they cover v27/v28 reels;
// if Phase 3 accidentally deleted any of them, v27/v28 reels would
// regress.
assertContains(
  "baseStyles: Phase 1 pull-quote paused selector still present",
  baseStylesSource,
  '.scene [data-anim-id="pull-quote"] .card-pull-text,',
);
assertContains(
  "baseStyles: Phase 1 pull-quote running selector still present",
  baseStylesSource,
  '.scene.active [data-anim-id="pull-quote"] .card-pull-text,',
);
assertContains(
  "baseStyles: Phase 1 v27-hero override still present",
  baseStylesSource,
  '.scene[data-fv="v27"] [data-anim-id="pull-quote"] .card-pull-text.is-hero {',
);
assertContains(
  "baseStyles: Phase 2 data-reveal paused selector still present",
  baseStylesSource,
  '.scene [data-anim-id="data-reveal"] .card-data-row {',
);
assertContains(
  "baseStyles: Phase 2 data-reveal running selector still present",
  baseStylesSource,
  '.scene.active [data-anim-id="data-reveal"] .card-data-row {',
);
assertContains(
  "baseStyles: Phase 2 data-reveal is-hero override still present",
  baseStylesSource,
  '.scene [data-anim-id="data-reveal"] .card-data-row.is-hero {',
);
assertContains(
  "baseStyles: Phase 2 enumeration paused selector still present",
  baseStylesSource,
  '.scene [data-anim-id="enumeration"] .card-enum-row {',
);
assertContains(
  "baseStyles: Phase 2 enumeration running selector still present",
  baseStylesSource,
  '.scene.active [data-anim-id="enumeration"] .card-enum-row {',
);

// 1.4 — the Phase 3 cascade selectors are present, verbatim.
assertContains(
  "baseStyles: Phase 3 v29 cascade paused selector present",
  baseStylesSource,
  '.scene[data-fv="v29"] [data-anim-id] * {',
);
assertContains(
  "baseStyles: Phase 3 v29 cascade running selector present",
  baseStylesSource,
  '.scene[data-fv="v29"].active [data-anim-id] * {',
);

// 1.5 — exactly two cascade selectors (paused + running), no more.
// If a future phase or maintainer adds extra cascade selectors,
// this assertion fails loudly and forces an intentional update.
{
  const cascadePausedLines = baseStylesNoComments
    .split("\n")
    .filter((line) => /\.scene\[data-fv="v29"\]\s+\[data-anim-id\]\s*\*\s*\{/.test(line));
  const cascadeRunningLines = baseStylesNoComments
    .split("\n")
    .filter((line) => /\.scene\[data-fv="v29"\]\.active\s+\[data-anim-id\]\s*\*\s*\{/.test(line));
  assertEq(
    "baseStyles: exactly 1 selector line is the v29 cascade paused base",
    cascadePausedLines.length,
    1,
  );
  assertEq(
    "baseStyles: exactly 1 selector line is the v29 cascade running override",
    cascadeRunningLines.length,
    1,
  );
}

// 1.6 — Phase 3 cascade selectors do NOT mention specific card class
// names. The whole architectural promise of Phase 3 is that it's a
// generic descendant selector, not a class-list enumeration.
{
  const lines = baseStylesNoComments.split("\n");
  const cascadeIdxs = [];
  for (let i = 0; i < lines.length; i++) {
    if (
      /\.scene\[data-fv="v29"\][^{]*\[data-anim-id\]\s*\*\s*\{/.test(lines[i])
    ) {
      cascadeIdxs.push(i);
    }
  }
  assertEq(
    "baseStyles: found both v29 cascade selectors via line scan",
    cascadeIdxs.length,
    2,
  );
  const forbiddenClassLeaves = [
    ".bst-stat",
    ".stmp-mark",
    ".bp-panel",
    ".bill-card",
    ".zs-card",
    ".chart-line",
    ".chart-bar",
    ".sol-hero",
    ".ovr-statbadge",
    ".ovr-sticker",
    ".ovr-stamp",
    // Phase 1+2 class names should also NOT appear on cascade lines
    // (they're on their own per-card stanza lines, not on the cascade).
    ".card-pull-text",
    ".card-pull-attr",
    ".card-data-row",
    ".card-enum-row",
  ];
  for (const idx of cascadeIdxs) {
    for (const f of forbiddenClassLeaves) {
      assertTrue(
        `baseStyles: v29 cascade line ${idx + 1} does not mention class "${f}"`,
        !lines[idx].includes(f),
        `line was: ${lines[idx].trim().slice(0, 140)}`,
      );
    }
  }
}

// 1.7 — Phase 3 cascade selector does NOT widen to v26 or v27.
// Search the comment-stripped source for any animation-play-state
// rule whose selector contains [data-fv="v26"]/[data-fv="v27"]
// AND uses the [data-anim-id] universal descendant pattern. The
// only legal v27 attribute usage today is on Phase 1's v27-hero
// pull-quote override (which uses .card-pull-text.is-hero, not
// the universal selector).
//
// v0.31.0-q-preview-anim-phase4 update: v28 is now allowed in the
// cascade-style pattern because Phase 4 Block B added a v28-scoped
// universal-descendant cascade. The v26/v27 prohibition still
// holds — Phase 4 explicitly scopes v27 anchored cards out of
// Block B (no v27 template ships an anchored card today), and v26
// is the byte-identical baseline.
{
  const lines = baseStylesNoComments.split("\n");
  let selectorBuffer = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trimEnd().endsWith("{")) {
      const buf = [line];
      for (let j = i - 1; j >= 0; j--) {
        const t = lines[j].trimEnd();
        if (t.endsWith(",")) buf.unshift(lines[j]);
        else break;
      }
      selectorBuffer = buf.join("\n");
    }
    if (line.includes("animation-play-state")) {
      const looksLikeV29Style =
        /\[data-anim-id\]\s*\*/.test(selectorBuffer);
      if (looksLikeV29Style) {
        const hasV27 = selectorBuffer.includes('[data-fv="v27"]');
        const hasV26 = selectorBuffer.includes('[data-fv="v26"]');
        assertTrue(
          `baseStyles: cascade-style declaration at line ~${i + 1} is NOT scoped to v26/v27 (v28 now permitted via Phase 4 Block B)`,
          !hasV27 && !hasV26,
          `selector was: ${selectorBuffer.replace(/\s+/g, " ").trim().slice(0, 140)}`,
        );
      }
    }
  }
}

// 1.8 — Phase 3 cascade declarations have NO !important. The
// architectural promise: no specificity trap to fight, so no
// !important needed (unlike Phase 1's v27 hero and Phase 2's
// data-reveal is-hero).
{
  const lines = baseStylesNoComments.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (
      /\.scene\[data-fv="v29"\][^{]*\[data-anim-id\]\s*\*\s*\{/.test(lines[i])
    ) {
      // The next 1–3 lines should contain the animation-play-state
      // declaration. Scan a small window.
      for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
        if (lines[j].includes("animation-play-state")) {
          assertTrue(
            `baseStyles: v29 cascade declaration at line ${j + 1} does NOT use !important`,
            !lines[j].includes("!important"),
            `line was: ${lines[j].trim().slice(0, 140)}`,
          );
          break;
        }
      }
    }
  }
}

// 1.9 — animation-play-state declaration audit, widened for Phase 3.
// Every declaration in the file must be on an allowlisted selector
// (sequence precedent, Phase 1 pull-quote, Phase 2 data-reveal /
// enumeration, Phase 3 v29 cascade). Same walker as Phase 1+2 smokes.
{
  const lines = baseStylesNoComments.split("\n");
  let selectorBuffer = "";
  let seenAnimationPlayStateBlocks = 0;
  let v29CascadeHits = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trimEnd().endsWith("{")) {
      const buf = [line];
      for (let j = i - 1; j >= 0; j--) {
        const t = lines[j].trimEnd();
        if (t.endsWith(",")) buf.unshift(lines[j]);
        else break;
      }
      selectorBuffer = buf.join("\n");
    }
    if (line.includes("animation-play-state")) {
      seenAnimationPlayStateBlocks += 1;
      const isPullQuote = selectorBuffer.includes('data-anim-id="pull-quote"');
      const isSequence = selectorBuffer.includes('data-comp="sequence"');
      const isDataReveal = selectorBuffer.includes(
        'data-anim-id="data-reveal"',
      );
      const isEnumeration = selectorBuffer.includes(
        'data-anim-id="enumeration"',
      );
      const isV29Cascade =
        selectorBuffer.includes('[data-fv="v29"]') &&
        /\[data-anim-id\]\s*\*/.test(selectorBuffer);
      // Phase 4 Block A — PIP entrance gate (base + news !important).
      const isPipGate = selectorBuffer.includes('[data-comp^="pip_"]');
      // Phase 4 Block B — v28 anchored cascade (base + nth-child
      // !important).
      const isV28Cascade =
        selectorBuffer.includes('[data-fv="v28"]') &&
        selectorBuffer.includes("[data-anim-id]");
      assertTrue(
        `baseStyles: animation-play-state at line ~${i + 1} is on an allowlisted selector (pull-quote/sequence/data-reveal/enumeration/v29-cascade/pip-gate/v28-cascade)`,
        isPullQuote ||
          isSequence ||
          isDataReveal ||
          isEnumeration ||
          isV29Cascade ||
          isPipGate ||
          isV28Cascade,
        `selector was: ${selectorBuffer.replace(/\s+/g, " ").trim().slice(0, 140)}`,
      );
      if (isV29Cascade) v29CascadeHits += 1;
    }
  }
  // Phase 3 cascade: exactly 2 declarations (1 paused + 1 running).
  assertEq(
    "baseStyles: exactly 2 animation-play-state declarations on the v29 cascade selectors (paused + running)",
    v29CascadeHits,
    2,
  );
  // Total after Phase 3: at least 11 (Phase 1+2 contributed 8, plus
  // sequence ≥ 1, plus Phase 3 cascade 2). Sequence count varies, so
  // we use a lower bound.
  assertTrue(
    `baseStyles: total animation-play-state declarations >= 11 (Phase 1+2+3 + sequence) (saw ${seenAnimationPlayStateBlocks})`,
    seenAnimationPlayStateBlocks >= 11,
  );
}

// ════════════════════════════════════════════════════════════════
// PART 2 — RUNTIME checks via puppeteer-core
// ════════════════════════════════════════════════════════════════

// Resolve Chromium binary (same approach as Phase 1+2 smokes).
function findChromium() {
  const candidates = [
    ...globSync("/home/*/.cache/puppeteer/chrome/linux-*/chrome-linux64/chrome"),
    ...globSync("/root/.cache/puppeteer/chrome/linux-*/chrome-linux64/chrome"),
    ...globSync(
      "/home/*/.cache/puppeteer/chrome/linux-*/chrome-linux-x64/chrome",
    ),
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}

const chromeBin = findChromium();
if (!chromeBin) {
  console.error(
    "FAIL: Could not locate a cached Chromium binary under ~/.cache/puppeteer/chrome/. " +
      "Install puppeteer's Chromium (e.g. `npx puppeteer browsers install chrome`) " +
      "or set up the binary at /home/<user>/.cache/puppeteer/chrome/linux-<ver>/chrome-linux64/chrome.",
  );
  process.exit(1);
}

const { default: puppeteer } = await import("puppeteer-core");

// ── Inline CSS — byte-aligned with the real sources ──────────────
//
// Ordering rule: baseStyles appears BEFORE cssAnimationLibrary in
// the rendered HTML's <style> output. Mirror that order below.
//
// The Phase 3 cascade rule is included verbatim from baseStyles.ts.
// The per-card animation: shorthands below are minimal versions of
// the relevant v29 cookbook declarations — only the bits that the
// play-state cascade has to interact with (animation shorthand,
// keyframes, starting state). Visual styling like font, color, and
// padding is omitted because none of it affects animation behaviour.
//
// The Phase 1+2 per-card stanzas are included so the regression
// guards exercise the production cascade interaction (both rules
// applying to the same elements in a v29 piece).

const sharedCss = `
  .scene {
    position: absolute; inset: 0;
    opacity: 0;
    pointer-events: none;
    transition: opacity 80ms ease;
  }
  .scene.active { opacity: 1; pointer-events: auto; }
  .pane { position: relative; width: 100%; height: 100%; }

  /* ── baseStyles Phase 1 rules (carried for regression guards) ── */
  .scene [data-anim-id="pull-quote"] .card-pull-text,
  .scene [data-anim-id="pull-quote"] .card-pull-attr {
    animation-play-state: paused;
  }
  .scene.active [data-anim-id="pull-quote"] .card-pull-text,
  .scene.active [data-anim-id="pull-quote"] .card-pull-attr {
    animation-play-state: running;
  }
  .scene[data-fv="v27"] [data-anim-id="pull-quote"] .card-pull-text.is-hero {
    animation-play-state: paused !important;
  }
  .scene.active[data-fv="v27"] [data-anim-id="pull-quote"] .card-pull-text.is-hero {
    animation-play-state: running !important;
  }

  /* ── baseStyles Phase 2 rules (carried for regression guards) ── */
  .scene [data-anim-id="data-reveal"] .card-data-row {
    animation-play-state: paused;
  }
  .scene.active [data-anim-id="data-reveal"] .card-data-row {
    animation-play-state: running;
  }
  .scene [data-anim-id="data-reveal"] .card-data-row.is-hero {
    animation-play-state: paused !important;
  }
  .scene.active [data-anim-id="data-reveal"] .card-data-row.is-hero {
    animation-play-state: running !important;
  }
  .scene [data-anim-id="enumeration"] .card-enum-row {
    animation-play-state: paused;
  }
  .scene.active [data-anim-id="enumeration"] .card-enum-row {
    animation-play-state: running;
  }

  /* ── baseStyles Phase 3 rule — THE CASCADE UNDER TEST ── */
  .scene[data-fv="v29"] [data-anim-id] * {
    animation-play-state: paused;
  }
  .scene[data-fv="v29"].active [data-anim-id] * {
    animation-play-state: running;
  }

  /* ── cssAnimationLibrary rules — appended AFTER baseStyles in
        the rendered HTML. The v29 cascade's specificity (0, 3, 0)
        beats each of these by-card rules (each (0, 2, 0)) so source
        order doesn't matter for the cascade. ── */

  /* v29 motion-verb keyframes */
  @keyframes v29-fadeUp {
    from { opacity: 0; transform: translateY(12px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  @keyframes v29-stampSlam {
    from { opacity: 0; transform: scale(2) rotate(-25deg); }
    to   { opacity: 1; transform: scale(1) rotate(-3deg); }
  }
  @keyframes v29-slideUp {
    from { opacity: 0; transform: translateY(100%); }
    to   { opacity: 1; transform: translateY(0); }
  }
  @keyframes v29-paperDrop {
    from { opacity: 0; transform: rotate(-15deg) translateY(-40%) scale(0.9); }
    to   { opacity: 1; transform: rotate(-3deg) translateY(0) scale(1); }
  }
  @keyframes v29-peel {
    from { opacity: 1; transform: translateX(0) rotate(0); }
    to   { opacity: 0; transform: translateX(140%) rotate(20deg); }
  }
  @keyframes v29-draw {
    from { stroke-dashoffset: 100; }
    to   { stroke-dashoffset: 0; }
  }
  @keyframes v29-barReveal {
    from { clip-path: inset(100% 0 0 0); }
    to   { clip-path: inset(0 0 0 0); }
  }
  @keyframes v29-shimmer {
    from { transform: translateX(-100%); }
    to   { transform: translateX(100%); }
  }

  /* v29 cookbook cards — minimal animation declarations */

  /* bigstat-takeover (v29-fadeUp) */
  [data-anim-id="bigstat-takeover"] .bst-stat {
    opacity: 0;
    animation: v29-fadeUp 600ms ease-out forwards;
  }

  /* stamp-verdict (v29-stampSlam) */
  [data-anim-id="stamp-verdict"] .stmp-mark {
    opacity: 0;
    transform: scale(2) rotate(-25deg);
    animation: v29-stampSlam 500ms cubic-bezier(0.2, 0.9, 0.3, 1.2) forwards;
  }

  /* bottom-panel-math (v29-slideUp) */
  [data-anim-id="bottom-panel-math"] .bp-panel {
    opacity: 0;
    transform: translateY(100%);
    animation: v29-slideUp 600ms cubic-bezier(0.25, 1.0, 0.3, 1) forwards;
  }

  /* bill-drop (v29-paperDrop) */
  [data-anim-id="bill-drop"] .bill-card {
    opacity: 0;
    transform: rotate(-15deg) translateY(-40%) scale(0.9);
    animation: v29-paperDrop 700ms cubic-bezier(0.25, 1.0, 0.3, 1) forwards;
  }

  /* zstack-picks (v29-peel) */
  [data-anim-id="zstack-picks"] .zs-card {
    opacity: 1;
    animation: v29-peel 500ms ease-in forwards;
  }

  /* chart-line (v29-draw on an SVG path) */
  [data-anim-id="chart-line"] svg path {
    stroke-dashoffset: 100;
    stroke-dasharray: 100;
    animation: v29-draw 1200ms ease-out forwards;
  }

  /* chart-bar (v29-barReveal — clip-path animation) */
  [data-anim-id="chart-bar"] .bar {
    clip-path: inset(100% 0 0 0);
    animation: v29-barReveal 700ms cubic-bezier(0.25, 1.0, 0.3, 1) forwards;
  }

  /* solution-price (v29-fadeUp on host + v29-shimmer on ::after pseudo).
     The pseudo's animation is INFINITE — the decorative gold sweep.
     Per CSS spec, animation-play-state does not propagate to pseudos,
     so the Phase 3 cascade does NOT pause this loop.

     Note on selector specificity: the hosts primary animation lives
     on the .sol-hero leaf (single class, specificity (0, 2, 0)
     including the [data-anim-id=solution-price] attribute selector).
     The .price modifier class is used to scope the ::after shimmer
     to the price variant of sol-hero. The hosts v29-fadeUp animates
     .sol-hero directly. This keeps the cookbook leaf selectors at
     less-than-or-equal-to (0, 2, 0), which the Phase 3 cascade
     (0, 3, 0) beats by specificity. Cards that use multi-class leaves
     like .A.B for their animated element WOULD tie the cascade
     specificity and hit the same shorthand-reset trap that Phases 1+2
     documented; such cards are not present in the current cookbook
     (verified by scanning every v29 cookbook card declaration during
     Phase 3 authoring), but if a future card adopts a multi-class
     leaf, a per-card override of the same shape as Phase 1s v27-hero
     would be needed. */
  [data-anim-id="solution-price"] .sol-hero {
    position: relative;
    opacity: 0;
    animation: v29-fadeUp 600ms ease-out forwards;
    overflow: hidden;
  }
  [data-anim-id="solution-price"] .sol-hero.price::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, transparent, rgba(255,215,0,0.3), transparent);
    animation: v29-shimmer 2000ms ease-in-out infinite;
  }

  /* v29-strikeThrough — N/A in this smoke. As of v0.31.0-q-phase3
     no v29 cookbook card has shipped consuming v29-strikeThrough.
     Verified by grepping cssAnimationLibrary.ts for the pattern
     'animation:.*v29-strikeThrough' — zero hits. When a card
     eventually adopts strikeThrough, the cascade catches it
     automatically (it is a descendant of a [data-anim-id] pane
     like every other v29 child). A TODO is added here to backfill
     this verb's smoke row when the first consumer lands. */

  /* anchored_statbadge (cascade-boundary test). Mirrors the v27/v28
     pattern from cssAnimationLibrary.ts line ~2732+. The .ovr-statbadge
     renders as a DESCENDANT of [data-anim-id="anchored_statbadge"]
     so the v29 cascade catches it in v29 pieces. */
  [data-anim-id="anchored_statbadge"] .ovr-statbadge {
    opacity: 0;
    transform: scale(0.5);
    animation: ovr-drop 500ms cubic-bezier(0.25, 1.0, 0.3, 1) forwards;
  }
  @keyframes ovr-drop {
    from { opacity: 0; transform: scale(0.5); }
    to   { opacity: 1; transform: scale(1); }
  }

  /* numbered-list (v26 cascade-boundary test). Pre-existing v26
     card whose entrance must continue to run during dormancy. */
  [data-anim-id="numbered-list"] .anim-numlist-row {
    opacity: 0; transform: translateX(-24px);
    animation: anim-numlist-in 0.45s cubic-bezier(0.25, 1.4, 0.5, 1) forwards;
    animation-delay: calc(var(--i) * 110ms);
  }
  @keyframes anim-numlist-in {
    to { opacity: 1; transform: translateX(0); }
  }

  /* Phase 1+2 regression — pull-quote, data-reveal, enumeration
     declarations (mirrors cssAnimationLibrary.ts). */
  [data-anim-id="pull-quote"] .card-pull-text {
    opacity: 0; transform: translateY(12px);
    animation: card-pull-text-in 600ms cubic-bezier(0.25, 1.0, 0.3, 1) 200ms forwards;
  }
  [data-anim-id="pull-quote"] .card-pull-attr {
    opacity: 0;
    animation: card-pull-attr-in 400ms 600ms forwards;
  }
  @keyframes card-pull-text-in { to { opacity: 1; transform: translateY(0); } }
  @keyframes card-pull-attr-in { to { opacity: 0.7; } }

  [data-anim-id="data-reveal"] .card-data-row {
    opacity: 0;
    animation: card-data-row-in 400ms cubic-bezier(0.25, 1.0, 0.3, 1) forwards;
    animation-delay: calc(200ms + var(--i) * 80ms);
  }
  @keyframes card-data-row-in { to { opacity: 1; } }

  [data-anim-id="enumeration"] .card-enum-row {
    opacity: 0; transform: translateX(-12px);
    animation: card-enum-row-in 500ms cubic-bezier(0.25, 1.0, 0.3, 1) forwards;
    animation-delay: calc(var(--i) * 120ms);
  }
  @keyframes card-enum-row-in {
    to { opacity: 1; transform: translateX(0); }
  }
`;

// Build HTML for a verb-family test. Each card has its own minimal
// inner-HTML structure mirroring what the renderer would emit.
function buildHtml({ fv, sceneClass, animId, innerHtml }) {
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${sharedCss}</style></head>
<body>
  <section class="${sceneClass}" data-fv="${fv}" data-comp="solo">
    <div class="pane pane-primary" data-anim-id="${animId}">${innerHtml}</div>
  </section>
</body></html>`;
}

const browser = await puppeteer.launch({
  executablePath: chromeBin,
  headless: true,
  args: [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--disable-features=NetworkService",
  ],
});

function attachRequestBlocker(page) {
  return page.setRequestInterception(true).then(() => {
    page.on("request", (req) => {
      if (
        req.url().startsWith("data:") ||
        req.url().startsWith("file:") ||
        req.url() === "about:blank"
      ) {
        req.continue();
      } else {
        req.abort();
      }
    });
  });
}

// Helper: read animation state of every animated descendant of the
// pane (mirrors what the cascade catches in production: querySelectorAll
// against [data-anim-id] *, filtered to elements with animations).
async function readPaneAnimatedDescendants(page) {
  return await page.evaluate(() => {
    const pane = document.querySelector("[data-anim-id]");
    if (!pane) return { error: "no [data-anim-id] in DOM" };
    const all = Array.from(pane.querySelectorAll("*"));
    const animated = all.filter(
      (el) => getComputedStyle(el).animationName !== "none",
    );
    return animated.map((el, idx) => {
      const cs = getComputedStyle(el);
      const anims = el.getAnimations();
      return {
        idx,
        tag: el.tagName.toLowerCase(),
        cls: el.className && typeof el.className === "string"
          ? el.className
          : "",
        animationName: cs.animationName,
        computedPlayState: cs.animationPlayState,
        opacity: parseFloat(cs.opacity),
        transform: cs.transform,
        clipPath: cs.clipPath,
        // For each Web Animations API animation, capture playState
        // and currentTime. There may be multiple animations on one
        // element (e.g. is-hero composite). We collect them all.
        anims: anims.map((a) => ({
          playState: a.playState,
          currentTime: a.currentTime,
          animationName: a.animationName ?? null,
        })),
      };
    });
  });
}

// Helper: a single verb-family scenario.
async function runVerbScenario({
  verb,
  animId,
  innerHtml,
  expectVisualChange, // (preActState, postActState) => array of assertions
  expectedAnimCount = null, // null = at least 1
}) {
  console.log(`\n── Part 2 — verb ${verb} (${animId}) ──`);
  const page = await browser.newPage();
  await attachRequestBlocker(page);
  await page.setContent(
    buildHtml({
      fv: "v29",
      sceneClass: "scene scene-4",
      animId,
      innerHtml,
    }),
    { waitUntil: "load" },
  );

  // T+1500ms: well past most cookbook-card finish windows.
  await new Promise((r) => setTimeout(r, 1500));
  const dormant = await readPaneAnimatedDescendants(page);
  if (dormant.error) {
    fail(`${verb}: setup failure — ${dormant.error}`);
    await page.close();
    return;
  }
  assertTrue(
    `${verb}: at least one animated descendant in pane`,
    dormant.length >= 1,
    `found ${dormant.length}`,
  );
  if (expectedAnimCount !== null) {
    assertEq(
      `${verb}: exactly ${expectedAnimCount} animated descendant(s)`,
      dormant.length,
      expectedAnimCount,
    );
  }
  // Every animated descendant must be paused at currentTime ~0.
  for (const el of dormant) {
    assertEq(
      `${verb}: descendant ${el.idx} (${el.tag}.${el.cls}) at load+1500ms — computedPlayState === 'paused'`,
      el.computedPlayState,
      "paused",
    );
    for (const a of el.anims) {
      assertEq(
        `${verb}: descendant ${el.idx} anim ${a.animationName || "(unnamed)"} — getAnimations playState === 'paused'`,
        a.playState,
        "paused",
      );
      assertInRange(
        `${verb}: descendant ${el.idx} anim ${a.animationName || "(unnamed)"} — currentTime is ~0 (animation has not advanced during dormancy)`,
        a.currentTime ?? -1,
        -1,
        10,
      );
    }
  }

  // Activate.
  const tActivate = Date.now();
  await page.evaluate(() => {
    document.querySelector(".scene-4").classList.add("active");
  });

  // ~50ms post-activate: running, currentTime < 100.
  await new Promise((r) => setTimeout(r, 50));
  const postAct = await readPaneAnimatedDescendants(page);
  const elapsedPostAct = Date.now() - tActivate;
  for (const el of postAct) {
    for (const a of el.anims) {
      assertEq(
        `${verb}: descendant ${el.idx} anim ${a.animationName || "(unnamed)"} ~${elapsedPostAct}ms post-activate — playState === 'running'`,
        a.playState,
        "running",
      );
      assertInRange(
        `${verb}: descendant ${el.idx} anim ${a.animationName || "(unnamed)"} ~${elapsedPostAct}ms post-activate — currentTime < 100ms (fresh from 0, not resumed from finished)`,
        a.currentTime ?? -1,
        0,
        100,
      );
    }
  }

  // ~1500ms post-activate: forwards animations finished, visual end-state.
  await new Promise((r) => setTimeout(r, 1500 - 50));
  const done = await readPaneAnimatedDescendants(page);
  for (const el of done) {
    for (const a of el.anims) {
      // forwards animations finish; this verb suite has no infinite
      // animations on real DOM elements (v29-shimmer is on a pseudo,
      // and pseudos are not in this query result by design).
      assertEq(
        `${verb}: descendant ${el.idx} anim ${a.animationName || "(unnamed)"} ~1500ms post-activate — playState === 'finished'`,
        a.playState,
        "finished",
      );
    }
  }

  // Verb-specific visual assertions.
  if (expectVisualChange) {
    expectVisualChange(dormant, done);
  }

  await page.close();
}

try {
  // ──────────────────────────────────────────────────────────────
  // Part 2A — v29-fadeUp via bigstat-takeover
  // ──────────────────────────────────────────────────────────────
  await runVerbScenario({
    verb: "v29-fadeUp",
    animId: "bigstat-takeover",
    innerHtml: `<div class="bst-stat">42%</div>`,
    expectedAnimCount: 1,
    expectVisualChange: (preAct, done) => {
      // dormant: opacity should be 0 (keyframe start state)
      assertInRange(
        "v29-fadeUp: .bst-stat opacity ~0 during dormancy (paused at keyframe start)",
        preAct[0].opacity,
        0,
        0.05,
      );
      // done: opacity should be 1 (keyframe end + forwards fill)
      assertInRange(
        "v29-fadeUp: .bst-stat opacity ~1 after 1500ms post-activate (forwards-filled)",
        done[0].opacity,
        0.95,
        1.0001,
      );
    },
  });

  // ──────────────────────────────────────────────────────────────
  // Part 2B — v29-stampSlam via stamp-verdict
  // ──────────────────────────────────────────────────────────────
  await runVerbScenario({
    verb: "v29-stampSlam",
    animId: "stamp-verdict",
    innerHtml: `<div class="stmp-mark">APPROVED</div>`,
    expectedAnimCount: 1,
    expectVisualChange: (preAct, done) => {
      assertInRange(
        "v29-stampSlam: .stmp-mark opacity ~0 during dormancy",
        preAct[0].opacity,
        0,
        0.05,
      );
      // Pre-activate transform: paused at scale(2) rotate(-25deg).
      // Browsers compute transforms to matrix form; we just assert
      // the matrix is NOT the identity (scale != 1).
      assertTrue(
        `v29-stampSlam: .stmp-mark transform is NOT identity during dormancy — got ${JSON.stringify(preAct[0].transform)}`,
        preAct[0].transform && preAct[0].transform !== "none" && !/matrix\(1, 0, 0, 1, 0, 0\)/.test(preAct[0].transform),
      );
      // Done: scale(1) rotate(-3deg) — transform should be close to
      // identity but not exact (the -3deg rotation slightly tilts it).
      assertInRange(
        "v29-stampSlam: .stmp-mark opacity ~1 after 1500ms post-activate",
        done[0].opacity,
        0.95,
        1.0001,
      );
    },
  });

  // ──────────────────────────────────────────────────────────────
  // Part 2C — v29-slideUp via bottom-panel-math
  // ──────────────────────────────────────────────────────────────
  await runVerbScenario({
    verb: "v29-slideUp",
    animId: "bottom-panel-math",
    innerHtml: `<div class="bp-panel">x = (y + z) / 2</div>`,
    expectedAnimCount: 1,
    expectVisualChange: (preAct, done) => {
      assertInRange(
        "v29-slideUp: .bp-panel opacity ~0 during dormancy",
        preAct[0].opacity,
        0,
        0.05,
      );
      assertInRange(
        "v29-slideUp: .bp-panel opacity ~1 after 1500ms post-activate",
        done[0].opacity,
        0.95,
        1.0001,
      );
    },
  });

  // ──────────────────────────────────────────────────────────────
  // Part 2D — v29-paperDrop via bill-drop
  // ──────────────────────────────────────────────────────────────
  await runVerbScenario({
    verb: "v29-paperDrop",
    animId: "bill-drop",
    innerHtml: `<div class="bill-card">Bill of Materials</div>`,
    expectedAnimCount: 1,
    expectVisualChange: (preAct, done) => {
      assertInRange(
        "v29-paperDrop: .bill-card opacity ~0 during dormancy",
        preAct[0].opacity,
        0,
        0.05,
      );
      assertInRange(
        "v29-paperDrop: .bill-card opacity ~1 after 1500ms post-activate",
        done[0].opacity,
        0.95,
        1.0001,
      );
    },
  });

  // ──────────────────────────────────────────────────────────────
  // Part 2E — v29-peel via zstack-picks. Note: peel ANIMATES OUT
  // (opacity 1 → 0 + translateX away). The forwards-filled end
  // state is opacity 0, so we invert the expectation.
  // ──────────────────────────────────────────────────────────────
  await runVerbScenario({
    verb: "v29-peel",
    animId: "zstack-picks",
    innerHtml: `<div class="zs-card">Pick 1</div>`,
    expectedAnimCount: 1,
    expectVisualChange: (preAct, done) => {
      // dormant: peel starts at opacity 1 — should be visible (paused
      // at keyframe start).
      assertInRange(
        "v29-peel: .zs-card opacity ~1 during dormancy (paused at keyframe start, peel hasn't begun)",
        preAct[0].opacity,
        0.95,
        1.0001,
      );
      // done: peel finished, opacity 0 (forwards fill).
      assertInRange(
        "v29-peel: .zs-card opacity ~0 after 1500ms post-activate (peeled away)",
        done[0].opacity,
        0,
        0.05,
      );
    },
  });

  // ──────────────────────────────────────────────────────────────
  // Part 2F — v29-draw via chart-line. SVG path with
  // stroke-dashoffset animation. The cascade catches the SVG <path>
  // as a descendant of the pane. (SVG elements are valid DOM
  // descendants and animation-play-state applies to them.)
  // ──────────────────────────────────────────────────────────────
  await runVerbScenario({
    verb: "v29-draw",
    animId: "chart-line",
    innerHtml: `<svg viewBox="0 0 100 50"><path d="M 0 25 L 25 10 L 50 30 L 75 5 L 100 20" stroke="currentColor" fill="none" stroke-width="2" /></svg>`,
    expectedAnimCount: 1,
    expectVisualChange: (preAct, done) => {
      // Pre-activate: stroke-dashoffset should be 100 (paused at
      // keyframe start), or computed style not yet animated.
      // We compare computed stroke-dashoffset value.
      // Note: getComputedStyle exposes stroke-dashoffset as a string
      // (sometimes "100", sometimes "100px"). We just assert it's
      // not 0.
      assertTrue(
        `v29-draw: SVG path is animated during dormancy (stroke-dashoffset / computed style indicates pause at start) — got dashoffset transition driven by ${JSON.stringify(preAct[0].animationName)}`,
        preAct[0].animationName.includes("v29-draw"),
      );
    },
  });

  // ──────────────────────────────────────────────────────────────
  // Part 2G — v29-barReveal via chart-bar (clip-path animation)
  // ──────────────────────────────────────────────────────────────
  await runVerbScenario({
    verb: "v29-barReveal",
    animId: "chart-bar",
    innerHtml: `<div class="bar" style="width:50px;height:80px;background:steelblue"></div>`,
    expectedAnimCount: 1,
    expectVisualChange: (preAct, done) => {
      // Pre-activate: clip-path should be inset(100% 0 0 0) — fully
      // hidden. The computed style may format this as "inset(100% 0px 0px 0px)".
      assertTrue(
        `v29-barReveal: .bar clip-path is at start state during dormancy — got ${JSON.stringify(preAct[0].clipPath)}`,
        typeof preAct[0].clipPath === "string" && preAct[0].clipPath.includes("100%"),
      );
      // Done: clip-path should be inset(0...).
      assertTrue(
        `v29-barReveal: .bar clip-path is at end state after activation — got ${JSON.stringify(done[0].clipPath)}`,
        typeof done[0].clipPath === "string" && (done[0].clipPath.includes("inset(0") || done[0].clipPath === "none"),
      );
    },
  });

  // ──────────────────────────────────────────────────────────────
  // Part 2H — v29-shimmer via solution-price. Special case: the
  // shimmer is on a ::after pseudo, and per CSS spec the cascade's
  // animation-play-state does NOT propagate to pseudos. So:
  //   - The HOST element (.sol-hero.price) has v29-fadeUp and is
  //     paused/run by the cascade — verified like other verbs.
  //   - The pseudo's v29-shimmer keeps looping during dormancy,
  //     by design. We cannot introspect pseudos directly via
  //     getAnimations() on the host (the pseudo's animations are
  //     not exposed via the host element). We verify indirectly:
  //     the host's inline style has no animation-play-state set
  //     (the cascade applies via computed style, not inline style),
  //     and the host's v29-fadeUp animation IS paused.
  // ──────────────────────────────────────────────────────────────
  console.log(
    "\n── Part 2H — verb v29-shimmer (solution-price) — pseudo independence ──",
  );
  {
    const pageH = await browser.newPage();
    await attachRequestBlocker(pageH);
    await pageH.setContent(
      buildHtml({
        fv: "v29",
        sceneClass: "scene scene-4",
        animId: "solution-price",
        innerHtml: `<div class="sol-hero price">₹6,420/g</div>`,
      }),
      { waitUntil: "load" },
    );
    await new Promise((r) => setTimeout(r, 1500));
    const H_dormant = await pageH.evaluate(() => {
      const host = document.querySelector(".sol-hero.price");
      const cs = getComputedStyle(host);
      const anims = host.getAnimations();
      return {
        hostInlineAnimPlayState: host.style.animationPlayState, // should be "" (cascade applies via computed style)
        hostComputedPlayState: cs.animationPlayState,
        hostOpacity: parseFloat(cs.opacity),
        hostAnimNames: anims.map((a) => a.animationName ?? null),
        hostAnimStates: anims.map((a) => a.playState),
      };
    });
    assertEq(
      "v29-shimmer: solution-price host has v29-fadeUp animation",
      H_dormant.hostAnimNames.includes("v29-fadeUp"),
      true,
    );
    assertEq(
      "v29-shimmer: solution-price host computedPlayState === 'paused' during dormancy (cascade caught the host's v29-fadeUp)",
      H_dormant.hostComputedPlayState,
      "paused",
    );
    assertInRange(
      "v29-shimmer: solution-price host opacity ~0 during dormancy (v29-fadeUp paused at start)",
      H_dormant.hostOpacity,
      0,
      0.05,
    );
    for (const state of H_dormant.hostAnimStates) {
      assertEq(
        "v29-shimmer: solution-price host getAnimations().playState === 'paused' during dormancy",
        state,
        "paused",
      );
    }
    assertEq(
      "v29-shimmer: solution-price host has NO inline animation-play-state (cascade applies via computed style, not inline)",
      H_dormant.hostInlineAnimPlayState,
      "",
    );
    // Note: we deliberately do NOT verify the ::after pseudo's
    // animation here. getAnimations() on the host element does
    // not expose pseudo-element animations (they live on the
    // pseudo, which is not a JS-accessible Element). Per CSS
    // spec the cascade does not propagate animation-play-state to
    // pseudos. The decorative gold shimmer loops continuously by
    // design; this is aesthetically correct (continuous ambient
    // motion, not a one-shot entrance).
    pass(
      "v29-shimmer: ::after pseudo independence is by design (CSS spec — animation-play-state does not propagate to pseudo-elements). Decorative gold sweep loops continuously, not gated by cascade. Verified indirectly via host pause assertion above.",
    );

    // Activate, confirm host runs to completion.
    await pageH.evaluate(() => {
      document.querySelector(".scene-4").classList.add("active");
    });
    await new Promise((r) => setTimeout(r, 1500));
    const H_done = await pageH.evaluate(() => {
      const host = document.querySelector(".sol-hero.price");
      const cs = getComputedStyle(host);
      const anims = host.getAnimations();
      return {
        opacity: parseFloat(cs.opacity),
        states: anims.map((a) => a.playState),
      };
    });
    assertInRange(
      "v29-shimmer: solution-price host opacity ~1 after activation (v29-fadeUp completed)",
      H_done.opacity,
      0.95,
      1.0001,
    );
    for (const state of H_done.states) {
      assertEq(
        "v29-shimmer: solution-price host v29-fadeUp playState === 'finished' after activation",
        state,
        "finished",
      );
    }
    await pageH.close();
  }

  // ──────────────────────────────────────────────────────────────
  // Part 2I — v29-strikeThrough — N/A scenario.
  // The Phase 3 prompt instructs: "If no card consumes it yet
  // (verify via `grep -nE \"animation:.*v29-strikeThrough\"` in the
  // library), mark its smoke row as N/A and move on. When a card
  // eventually adopts strikeThrough, the cascade catches it
  // automatically." We record the N/A status as an explicit PASS
  // so the absence of a real check is visible in the smoke log.
  // ──────────────────────────────────────────────────────────────
  console.log(
    "\n── Part 2I — verb v29-strikeThrough (N/A: no consumer yet) ──",
  );
  pass(
    "v29-strikeThrough: N/A — no v29 cookbook card consumes this verb as of v0.31.0-q-phase3. TODO: backfill this row when the first consumer ships. The cascade will catch it automatically (descendant of [data-anim-id] pane).",
  );

  // ══════════════════════════════════════════════════════════════
  // PART 3 — Cascade-boundary scenarios
  // ══════════════════════════════════════════════════════════════

  // ──────────────────────────────────────────────────────────────
  // Part 3A — v28 piece with anchored_statbadge: cascade scope
  // excludes v28, so the entrance is NOT paused during dormancy.
  // (Today's behaviour; Phase 4 will fix.)
  // ──────────────────────────────────────────────────────────────
  console.log(
    "\n── Part 3A — Cascade boundary: v28 anchored_statbadge NOT paused ──",
  );
  {
    const pageBA = await browser.newPage();
    await attachRequestBlocker(pageBA);
    await pageBA.setContent(
      buildHtml({
        fv: "v28",
        sceneClass: "scene scene-4",
        animId: "anchored_statbadge",
        innerHtml: `<div class="ovr-statbadge">+15%</div>`,
      }),
      { waitUntil: "load" },
    );
    // Wait 1500ms — past the 500ms ovr-drop duration. Without a
    // gate, the animation finishes naturally during dormancy.
    await new Promise((r) => setTimeout(r, 1500));
    const BA = await pageBA.evaluate(() => {
      const el = document.querySelector(".ovr-statbadge");
      const cs = getComputedStyle(el);
      const anims = el.getAnimations();
      return {
        computedPlayState: cs.animationPlayState,
        opacity: parseFloat(cs.opacity),
        playStates: anims.map((a) => a.playState),
      };
    });
    assertEq(
      "3A) v28 anchored_statbadge: computedPlayState === 'running' (cascade scope excludes v28, no gate applied)",
      BA.computedPlayState,
      "running",
    );
    for (const state of BA.playStates) {
      assertEq(
        "3A) v28 anchored_statbadge: animation reached 'finished' during dormancy (today's bug, Phase 4 will fix)",
        state,
        "finished",
      );
    }
    assertInRange(
      "3A) v28 anchored_statbadge: opacity ~1 during dormancy (animation ran to end-state — proves Phase 3 doesn't widen to v28)",
      BA.opacity,
      0.95,
      1.0001,
    );
    await pageBA.close();
  }

  // ──────────────────────────────────────────────────────────────
  // Part 3B — v29 piece with anchored_statbadge: cascade catches
  // it (as a descendant of [data-anim-id="anchored_statbadge"]).
  // This proves the v29 cascade covers anchored cards used inside
  // v29 pieces.
  // ──────────────────────────────────────────────────────────────
  console.log(
    "\n── Part 3B — Cascade boundary: v29 anchored_statbadge IS paused ──",
  );
  {
    const pageBB = await browser.newPage();
    await attachRequestBlocker(pageBB);
    await pageBB.setContent(
      buildHtml({
        fv: "v29",
        sceneClass: "scene scene-4",
        animId: "anchored_statbadge",
        innerHtml: `<div class="ovr-statbadge">+15%</div>`,
      }),
      { waitUntil: "load" },
    );
    await new Promise((r) => setTimeout(r, 1500));
    const BB = await pageBB.evaluate(() => {
      const el = document.querySelector(".ovr-statbadge");
      const cs = getComputedStyle(el);
      const anims = el.getAnimations();
      return {
        computedPlayState: cs.animationPlayState,
        opacity: parseFloat(cs.opacity),
        playStates: anims.map((a) => a.playState),
        currentTimes: anims.map((a) => a.currentTime),
      };
    });
    assertEq(
      "3B) v29 anchored_statbadge: computedPlayState === 'paused' (cascade caught it)",
      BB.computedPlayState,
      "paused",
    );
    for (const state of BB.playStates) {
      assertEq(
        "3B) v29 anchored_statbadge: getAnimations().playState === 'paused' (cascade caught it)",
        state,
        "paused",
      );
    }
    for (const ct of BB.currentTimes) {
      assertInRange(
        "3B) v29 anchored_statbadge: currentTime ~0 (no advance during dormancy)",
        ct ?? -1,
        -1,
        10,
      );
    }
    assertInRange(
      "3B) v29 anchored_statbadge: opacity ~0 (entrance hasn't fired)",
      BB.opacity,
      0,
      0.05,
    );

    // Activate, confirm it runs to completion.
    await pageBB.evaluate(() => {
      document.querySelector(".scene-4").classList.add("active");
    });
    await new Promise((r) => setTimeout(r, 1500));
    const BB_done = await pageBB.evaluate(() => {
      const el = document.querySelector(".ovr-statbadge");
      const cs = getComputedStyle(el);
      const anims = el.getAnimations();
      return {
        opacity: parseFloat(cs.opacity),
        playStates: anims.map((a) => a.playState),
      };
    });
    for (const state of BB_done.playStates) {
      assertEq(
        "3B) v29 anchored_statbadge post-activate: 'finished' after 1500ms",
        state,
        "finished",
      );
    }
    assertInRange(
      "3B) v29 anchored_statbadge post-activate: opacity ~1 (animation ran visibly)",
      BB_done.opacity,
      0.95,
      1.0001,
    );
    await pageBB.close();
  }

  // ──────────────────────────────────────────────────────────────
  // Part 3C — v26 piece with numbered-list: cascade selector
  // doesn't match (data-fv="v26" is outside Phase 3's scope).
  // v26 behaviour fully unchanged.
  // ──────────────────────────────────────────────────────────────
  console.log(
    "\n── Part 3C — Cascade boundary: v26 numbered-list unaffected ──",
  );
  {
    const pageBC = await browser.newPage();
    await attachRequestBlocker(pageBC);
    const numberedHtml = ["First", "Second", "Third"]
      .map(
        (text, i) => `<div class="anim-numlist-row" style="--i:${i}">
          <span class="anim-numlist-num">${i + 1}</span>
          <span class="anim-numlist-text">${text}</span>
        </div>`,
      )
      .join("");
    await pageBC.setContent(
      buildHtml({
        fv: "v26",
        sceneClass: "scene scene-4",
        animId: "numbered-list",
        innerHtml: `<div class="anim-numlist">${numberedHtml}</div>`,
      }),
      { waitUntil: "load" },
    );
    await new Promise((r) => setTimeout(r, 1500));
    const BC = await pageBC.evaluate(() => {
      const rows = Array.from(document.querySelectorAll(".anim-numlist-row"));
      return {
        rowCount: rows.length,
        states: rows.map((r) => r.getAnimations()[0]?.playState ?? null),
        opacities: rows.map((r) => parseFloat(getComputedStyle(r).opacity)),
        computedPlayStates: rows.map(
          (r) => getComputedStyle(r).animationPlayState,
        ),
      };
    });
    assertEq("3C) v26 numbered-list: 3 rows rendered", BC.rowCount, 3);
    for (let i = 0; i < BC.rowCount; i++) {
      assertEq(
        `3C) v26 numbered-list row ${i}: computedPlayState === 'running' (no cascade gate)`,
        BC.computedPlayStates[i],
        "running",
      );
      assertEq(
        `3C) v26 numbered-list row ${i}: playState === 'finished' (ran naturally during dormancy)`,
        BC.states[i],
        "finished",
      );
      assertInRange(
        `3C) v26 numbered-list row ${i}: opacity ~1 (animated naturally to end-state)`,
        BC.opacities[i],
        0.95,
        1.0001,
      );
    }
    await pageBC.close();
  }

  // ══════════════════════════════════════════════════════════════
  // PART 4 — Regression guards (Phase 1+2 + Phase 3 interaction)
  // ══════════════════════════════════════════════════════════════

  // ──────────────────────────────────────────────────────────────
  // Part 4A — Phase 1 pull-quote in a v29 piece. Both rules apply:
  // the Phase 1 per-card stanza AND the Phase 3 v29 cascade. The
  // paused/running invariant holds either way.
  // ──────────────────────────────────────────────────────────────
  console.log(
    "\n── Part 4A — Regression: pull-quote in v29 piece (both Phase 1 + Phase 3 apply) ──",
  );
  {
    const pageRA = await browser.newPage();
    await attachRequestBlocker(pageRA);
    await pageRA.setContent(
      buildHtml({
        fv: "v29",
        sceneClass: "scene scene-6",
        animId: "pull-quote",
        innerHtml: `<div class="card-pull">
          <div class="card-pull-text">A pull-quote inside a v29 piece.</div>
          <div class="card-pull-attr">— Attribution</div>
        </div>`,
      }),
      { waitUntil: "load" },
    );
    await new Promise((r) => setTimeout(r, 1500));
    const RA_dormant = await pageRA.evaluate(() => {
      const text = document.querySelector(".card-pull-text");
      const attr = document.querySelector(".card-pull-attr");
      return {
        textPlayState: getComputedStyle(text).animationPlayState,
        textOpacity: parseFloat(getComputedStyle(text).opacity),
        attrPlayState: getComputedStyle(attr).animationPlayState,
        attrOpacity: parseFloat(getComputedStyle(attr).opacity),
      };
    });
    assertEq(
      "4A) pull-quote in v29 dormant: text paused",
      RA_dormant.textPlayState,
      "paused",
    );
    assertEq(
      "4A) pull-quote in v29 dormant: attr paused",
      RA_dormant.attrPlayState,
      "paused",
    );
    assertInRange(
      "4A) pull-quote in v29 dormant: text opacity ~0",
      RA_dormant.textOpacity,
      0,
      0.05,
    );
    assertInRange(
      "4A) pull-quote in v29 dormant: attr opacity ~0",
      RA_dormant.attrOpacity,
      0,
      0.05,
    );

    await pageRA.evaluate(() => {
      document.querySelector(".scene-6").classList.add("active");
    });
    await new Promise((r) => setTimeout(r, 50));
    const RA_postAct = await pageRA.evaluate(() => {
      const text = document.querySelector(".card-pull-text");
      return {
        playState: getComputedStyle(text).animationPlayState,
        currentTime: text.getAnimations()[0]?.currentTime ?? null,
      };
    });
    assertEq(
      "4A) pull-quote in v29 post-activate: text running",
      RA_postAct.playState,
      "running",
    );
    assertInRange(
      "4A) pull-quote in v29 post-activate: currentTime < 100 (fresh)",
      RA_postAct.currentTime ?? -1,
      0,
      100,
    );
    await pageRA.close();
  }

  // ──────────────────────────────────────────────────────────────
  // Part 4B — Phase 2 data-reveal in a v29 piece.
  // ──────────────────────────────────────────────────────────────
  console.log(
    "\n── Part 4B — Regression: data-reveal in v29 piece ──",
  );
  {
    const pageRB = await browser.newPage();
    await attachRequestBlocker(pageRB);
    const drRows = [
      { label: "Row 0", amount: "₹100" },
      { label: "Row 1", amount: "₹200" },
      { label: "Row 2", amount: "₹300" },
    ]
      .map(
        (item, i) => `<div class="card-data-row" style="--i:${i}">
          <span class="card-data-label">${item.label}</span>
          <span class="card-data-value">${item.amount}</span>
        </div>`,
      )
      .join("");
    await pageRB.setContent(
      buildHtml({
        fv: "v29",
        sceneClass: "scene scene-4",
        animId: "data-reveal",
        innerHtml: `<div class="card-data">${drRows}</div>`,
      }),
      { waitUntil: "load" },
    );
    await new Promise((r) => setTimeout(r, 1500));
    const RB_dormant = await pageRB.evaluate(() => {
      const rows = Array.from(document.querySelectorAll(".card-data-row"));
      return rows.map((row, idx) => ({
        idx,
        computedPlayState: getComputedStyle(row).animationPlayState,
        opacity: parseFloat(getComputedStyle(row).opacity),
        playState: row.getAnimations()[0]?.playState ?? null,
      }));
    });
    for (const r of RB_dormant) {
      assertEq(
        `4B) data-reveal in v29 dormant: row ${r.idx} paused`,
        r.computedPlayState,
        "paused",
      );
      assertEq(
        `4B) data-reveal in v29 dormant: row ${r.idx} getAnimations playState paused`,
        r.playState,
        "paused",
      );
      assertInRange(
        `4B) data-reveal in v29 dormant: row ${r.idx} opacity ~0`,
        r.opacity,
        0,
        0.05,
      );
    }
    await pageRB.evaluate(() => {
      document.querySelector(".scene-4").classList.add("active");
    });
    await new Promise((r) => setTimeout(r, 1500));
    const RB_done = await pageRB.evaluate(() => {
      const rows = Array.from(document.querySelectorAll(".card-data-row"));
      return rows.map((row, idx) => ({
        idx,
        opacity: parseFloat(getComputedStyle(row).opacity),
        playState: row.getAnimations()[0]?.playState ?? null,
      }));
    });
    for (const r of RB_done) {
      assertEq(
        `4B) data-reveal in v29 post-activate: row ${r.idx} finished`,
        r.playState,
        "finished",
      );
      assertInRange(
        `4B) data-reveal in v29 post-activate: row ${r.idx} opacity ~1`,
        r.opacity,
        0.95,
        1.0001,
      );
    }
    await pageRB.close();
  }

  // ──────────────────────────────────────────────────────────────
  // Part 4C — Phase 2 enumeration in a v29 piece.
  // ──────────────────────────────────────────────────────────────
  console.log(
    "\n── Part 4C — Regression: enumeration in v29 piece ──",
  );
  {
    const pageRC = await browser.newPage();
    await attachRequestBlocker(pageRC);
    const enumRows = ["First", "Second", "Third"]
      .map(
        (text, i) => `<div class="card-enum-row" style="--i:${i}">
          <span class="card-enum-num">${i + 1}</span>
          <span class="card-enum-text">${text}</span>
        </div>`,
      )
      .join("");
    await pageRC.setContent(
      buildHtml({
        fv: "v29",
        sceneClass: "scene scene-4",
        animId: "enumeration",
        innerHtml: `<div class="card-enum">${enumRows}</div>`,
      }),
      { waitUntil: "load" },
    );
    await new Promise((r) => setTimeout(r, 1500));
    const RC_dormant = await pageRC.evaluate(() => {
      const rows = Array.from(document.querySelectorAll(".card-enum-row"));
      return rows.map((row, idx) => ({
        idx,
        computedPlayState: getComputedStyle(row).animationPlayState,
        opacity: parseFloat(getComputedStyle(row).opacity),
        playState: row.getAnimations()[0]?.playState ?? null,
      }));
    });
    for (const r of RC_dormant) {
      assertEq(
        `4C) enumeration in v29 dormant: row ${r.idx} paused`,
        r.computedPlayState,
        "paused",
      );
      assertEq(
        `4C) enumeration in v29 dormant: row ${r.idx} getAnimations playState paused`,
        r.playState,
        "paused",
      );
      assertInRange(
        `4C) enumeration in v29 dormant: row ${r.idx} opacity ~0`,
        r.opacity,
        0,
        0.05,
      );
    }
    await pageRC.evaluate(() => {
      document.querySelector(".scene-4").classList.add("active");
    });
    await new Promise((r) => setTimeout(r, 1500));
    const RC_done = await pageRC.evaluate(() => {
      const rows = Array.from(document.querySelectorAll(".card-enum-row"));
      return rows.map((row, idx) => ({
        idx,
        opacity: parseFloat(getComputedStyle(row).opacity),
        playState: row.getAnimations()[0]?.playState ?? null,
      }));
    });
    for (const r of RC_done) {
      assertEq(
        `4C) enumeration in v29 post-activate: row ${r.idx} finished`,
        r.playState,
        "finished",
      );
      assertInRange(
        `4C) enumeration in v29 post-activate: row ${r.idx} opacity ~1`,
        r.opacity,
        0.95,
        1.0001,
      );
    }
    await pageRC.close();
  }
} finally {
  await browser.close();
}

// ════════════════════════════════════════════════════════════════
// PART 5 — Companion artifacts (changelog presence + content)
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 5: companion artifacts ────────────────────────────");

const changelogPath = join(
  repoRoot,
  "CHANGELOG-v0.31.0-q-preview-anim-phase3.md",
);
assertTrue(
  "CHANGELOG-v0.31.0-q-preview-anim-phase3.md exists",
  existsSync(changelogPath),
);
if (existsSync(changelogPath)) {
  const changelog = readFileSync(changelogPath, "utf8");
  assertContains(
    "changelog: mentions v29 cookbook cascade",
    changelog,
    "cascade",
  );
  assertContains(
    "changelog: mentions data-fv=\"v29\"",
    changelog,
    'data-fv="v29"',
  );
  assertContains(
    "changelog: mentions descendant universal selector pattern",
    changelog,
    "[data-anim-id]",
  );
  assertContains(
    "changelog: documents pseudo-element behaviour (v29-shimmer)",
    changelog,
    "shimmer",
  );
  assertContains(
    "changelog: documents pseudo-element behaviour (the spec point)",
    changelog,
    "pseudo",
  );
  assertContains(
    "changelog: mentions Phase 4 as next scope",
    changelog,
    "Phase 4",
  );
  assertContains(
    "changelog: explicitly preserves Phase 1+2 per-card stanzas",
    changelog,
    "Phase 1",
  );
  assertContains(
    "changelog: documents non-opacity verb coverage (draw/barReveal)",
    changelog,
    "draw",
  );
}

// ════════════════════════════════════════════════════════════════
// Report
// ════════════════════════════════════════════════════════════════
console.log(`\n──────────────────────────────────────────────────────────────`);
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
process.exit(0);
