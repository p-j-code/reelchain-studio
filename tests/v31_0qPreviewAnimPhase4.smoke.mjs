// tests/v31_0qPreviewAnimPhase4.smoke.mjs
//
// v0.31.0-q-preview-anim-phase4 — runtime + static guards for the
// PIP entrance gate (Block A) and v28 anchored cascade (Block B).
//
// Phase 4 adds TWO rule groups to baseStyles.ts:
//
//   Block A — PIP entrance gate, scoped to v27/v28/v29 (v26 excluded
//   by the byte-identical contract):
//
//     .scene[data-fv="v27"][data-comp^="pip_"] > .pane.pane-secondary,
//     .scene[data-fv="v28"][data-comp^="pip_"] > .pane.pane-secondary,
//     .scene[data-fv="v29"][data-comp^="pip_"] > .pane.pane-secondary {
//       animation-play-state: paused;
//     }
//     .scene[data-fv="v27"][data-comp^="pip_"].active > .pane.pane-secondary,
//     … (active variants) … {
//       animation-play-state: running;
//     }
//     /* news-variant override with !important — handles the
//        equal-specificity-later-source-order trap from
//        pip-secondary-in-news at line ~1730 */
//     .scene[data-fv="v27"][data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"],
//     … {
//       animation-play-state: paused !important;
//     }
//     … (active news variants) … {
//       animation-play-state: running !important;
//     }
//
//   Block B — v28 anchored cascade, scoped to v28 only (v26 has no
//   anchored_overlay, v27 ships no anchored templates today, v29 is
//   already covered by Phase 3):
//
//     .scene[data-fv="v28"] [data-anim-id] * { animation-play-state: paused; }
//     .scene[data-fv="v28"].active [data-anim-id] * { animation-play-state: running; }
//     /* nth-child stagger override with !important — handles the
//        equal-specificity-later-source-order trap from
//        .ovr-infocard .ic-bar:nth-child(N) and
//        .ovr-coinstack .coin:nth-child(N) in cssAnimationLibrary.ts */
//     .scene[data-fv="v28"] [data-anim-id] .ovr-infocard .ic-bar,
//     .scene[data-fv="v28"] [data-anim-id] .ovr-coinstack .coin {
//       animation-play-state: paused !important;
//     }
//     … (active variants) … {
//       animation-play-state: running !important;
//     }
//
// This smoke has FIVE parts:
//
//   1) STATIC checks against baseStyles.ts — Phase 4 tags present, all
//      eight Block A selector groups + four Block B selector groups
//      present and well-formed, Phase 1+2+3 selectors still intact, no
//      v26 widening, no v27 anchored widening.
//
//   2A) RUNTIME — Block A coverage. Three PIP variants
//       (pip_bottom_right base, pip_badge_top_left base, pip_top_right
//       with data-pip-context="news") × three format versions
//       (v27/v28/v29) = 9 scenarios. Each verifies pause/resume.
//
//   2B) RUNTIME — Block B coverage. Eight anchored card variants on
//       v28 pieces (statbadge, sticker, stampimpr/stamp, polaroid,
//       infocard, miniphone, coinstack, scroll). Each verifies pause/
//       resume across all animated descendants (host + stagger children).
//
//   3) Cascade boundary tests. v26 PIP: still bugged (running, byte-
//      identical contract preserved). v27 PIP in scene 1: gate doesn't
//      affect already-active scenes. v28 anchored_statbadge in scene 1:
//      same. v29 anchored on a v29 piece: Phase 3 cascade catches it
//      (cross-phase sanity check).
//
//   4) Regression guards. Phase 1 (pull-quote), Phase 2 (data-reveal),
//      Phase 3 (v29 cookbook) representative scenarios remain green.
//
//   5) Companion artifacts. Changelog exists and contains the required
//      keywords.
//
// Like Phases 1–3 smokes, this test does NOT call renderPieceHtml.
// It constructs HTML inline whose structure mirrors what the renderer
// emits, and inlines the relevant CSS approximately byte-aligned with
// baseStyles.ts and cssAnimationLibrary.ts. Static checks against
// baseStyles.ts confirm the source-of-truth hasn't drifted.
//
// Run: node tests/v31_0qPreviewAnimPhase4.smoke.mjs
// Exit 0 on all PASS, 1 on any FAIL.

import { readFileSync, existsSync, globSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

// ── Tiny harness ─────────────────────────────────────────────────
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

// Comment-stripped view, so prose mentions of selectors inside
// explanatory comments don't false-trip the counters below.
const baseStylesNoComments = baseStylesSource.replace(
  /\/\*[\s\S]*?\*\//g,
  (m) => m.replace(/[^\n]/g, " "),
);

// 1.1 — Phase 4 tag (block A + block B) is present.
assertContains(
  "baseStyles: v0.31.0-q-preview-anim-phase4 tag in source",
  baseStylesSource,
  "v0.31.0-q-preview-anim-phase4",
);
assertContains(
  "baseStyles: Phase 4 Block A marker present",
  baseStylesSource,
  "v0.31.0-q-preview-anim-phase4 (Block A)",
);
assertContains(
  "baseStyles: Phase 4 Block B marker present",
  baseStylesSource,
  "v0.31.0-q-preview-anim-phase4 (Block B)",
);

// 1.2 — Phase 1, 2, 3 tags STILL present (no accidental delete).
assertContains(
  "baseStyles: v0.31.0-q-preview-anim-phase1 tag still in source",
  baseStylesSource,
  "v0.31.0-q-preview-anim-phase1",
);
assertContains(
  "baseStyles: v0.31.0-q-preview-anim-phase2 tag still in source",
  baseStylesSource,
  "v0.31.0-q-preview-anim-phase2",
);
assertContains(
  "baseStyles: v0.31.0-q-preview-anim-phase3 tag still in source",
  baseStylesSource,
  "v0.31.0-q-preview-anim-phase3",
);

// 1.3 — Phase 1+2+3 selectors still intact.
assertContains(
  "baseStyles: Phase 1 pull-quote paused selector still present",
  baseStylesSource,
  '.scene [data-anim-id="pull-quote"] .card-pull-text,',
);
assertContains(
  "baseStyles: Phase 2 data-reveal paused selector still present",
  baseStylesSource,
  '.scene [data-anim-id="data-reveal"] .card-data-row {',
);
assertContains(
  "baseStyles: Phase 2 enumeration paused selector still present",
  baseStylesSource,
  '.scene [data-anim-id="enumeration"] .card-enum-row {',
);
assertContains(
  "baseStyles: Phase 3 v29 cascade paused selector still present",
  baseStylesSource,
  '.scene[data-fv="v29"] [data-anim-id] * {',
);
assertContains(
  "baseStyles: Phase 3 v29 cascade running selector still present",
  baseStylesSource,
  '.scene[data-fv="v29"].active [data-anim-id] * {',
);

// 1.4 — Block A selectors present, verbatim (each one a separate
// assertion so a botched merge is easy to spot).
//   - 3 base paused selectors (v27/v28/v29) — combined into one rule
//   - 3 base running selectors (v27/v28/v29 .active)
//   - 3 news paused selectors (v27/v28/v29 + [data-pip-context="news"])
//   - 3 news running selectors (v27/v28/v29 .active + news)
assertContains(
  "baseStyles: Block A v27 base paused selector present",
  baseStylesSource,
  '.scene[data-fv="v27"][data-comp^="pip_"] > .pane.pane-secondary,',
);
assertContains(
  "baseStyles: Block A v28 base paused selector present",
  baseStylesSource,
  '.scene[data-fv="v28"][data-comp^="pip_"] > .pane.pane-secondary,',
);
assertContains(
  "baseStyles: Block A v29 base paused selector present",
  baseStylesSource,
  '.scene[data-fv="v29"][data-comp^="pip_"] > .pane.pane-secondary {',
);
assertContains(
  "baseStyles: Block A v27 base running selector present",
  baseStylesSource,
  '.scene[data-fv="v27"][data-comp^="pip_"].active > .pane.pane-secondary,',
);
assertContains(
  "baseStyles: Block A v28 base running selector present",
  baseStylesSource,
  '.scene[data-fv="v28"][data-comp^="pip_"].active > .pane.pane-secondary,',
);
assertContains(
  "baseStyles: Block A v29 base running selector present",
  baseStylesSource,
  '.scene[data-fv="v29"][data-comp^="pip_"].active > .pane.pane-secondary {',
);
assertContains(
  "baseStyles: Block A v27 news paused selector present",
  baseStylesSource,
  '.scene[data-fv="v27"][data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"],',
);
assertContains(
  "baseStyles: Block A v28 news paused selector present",
  baseStylesSource,
  '.scene[data-fv="v28"][data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"],',
);
assertContains(
  "baseStyles: Block A v29 news paused selector present",
  baseStylesSource,
  '.scene[data-fv="v29"][data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"] {',
);
assertContains(
  "baseStyles: Block A news paused declaration uses !important",
  baseStylesSource,
  "animation-play-state: paused !important",
);
assertContains(
  "baseStyles: Block A news running declaration uses !important",
  baseStylesSource,
  "animation-play-state: running !important",
);

// 1.5 — Block B selectors present.
assertContains(
  "baseStyles: Block B v28 base cascade paused selector present",
  baseStylesSource,
  '.scene[data-fv="v28"] [data-anim-id] * {',
);
assertContains(
  "baseStyles: Block B v28 base cascade running selector present",
  baseStylesSource,
  '.scene[data-fv="v28"].active [data-anim-id] * {',
);
assertContains(
  "baseStyles: Block B v28 nth-child stagger paused override present (infocard)",
  baseStylesSource,
  '.scene[data-fv="v28"] [data-anim-id] .ovr-infocard .ic-bar,',
);
assertContains(
  "baseStyles: Block B v28 nth-child stagger paused override present (coinstack)",
  baseStylesSource,
  '.scene[data-fv="v28"] [data-anim-id] .ovr-coinstack .coin {',
);
assertContains(
  "baseStyles: Block B v28 nth-child stagger running override present (infocard)",
  baseStylesSource,
  '.scene[data-fv="v28"].active [data-anim-id] .ovr-infocard .ic-bar,',
);
assertContains(
  "baseStyles: Block B v28 nth-child stagger running override present (coinstack)",
  baseStylesSource,
  '.scene[data-fv="v28"].active [data-anim-id] .ovr-coinstack .coin {',
);

// 1.6 — Block A scope is exactly v27+v28+v29, NOT v26.
{
  const lines = baseStylesNoComments.split("\n");
  let selectorBuffer = "";
  let blockAv26Hits = 0;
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
      const isPipGate = selectorBuffer.includes('[data-comp^="pip_"]');
      const isV26 = selectorBuffer.includes('[data-fv="v26"]');
      if (isPipGate && isV26) blockAv26Hits += 1;
    }
  }
  assertEq(
    "baseStyles: Block A scope excludes v26 (byte-identical contract preserved)",
    blockAv26Hits,
    0,
  );
}

// 1.7 — Block B scope is exactly v28 (no v26, no v27 anchored
// widening per the Phase 4 scope decision).
{
  const lines = baseStylesNoComments.split("\n");
  let selectorBuffer = "";
  let v27CascadeHits = 0;
  let v26CascadeHits = 0;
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
      // "cascade-style" = matches a [data-anim-id] *-style descendant
      // OR a [data-anim-id] .ovr-… descendant; either shape is a
      // Phase 3/4 cascade artefact.
      const isCascadeShape =
        /\[data-anim-id\]\s*\*/.test(selectorBuffer) ||
        /\[data-anim-id\]\s+\.ovr-/.test(selectorBuffer);
      if (isCascadeShape) {
        if (selectorBuffer.includes('[data-fv="v27"]')) v27CascadeHits += 1;
        if (selectorBuffer.includes('[data-fv="v26"]')) v26CascadeHits += 1;
      }
    }
  }
  assertEq(
    "baseStyles: NO v27-scoped cascade-style declarations (Phase 4 explicitly excludes v27 anchored)",
    v27CascadeHits,
    0,
  );
  assertEq(
    "baseStyles: NO v26-scoped cascade-style declarations (byte-identical contract preserved)",
    v26CascadeHits,
    0,
  );
}

// 1.8 — Phase 4 base gate declarations (the non-!important ones) do
// NOT use !important. The architectural intent: !important is reserved
// for the targeted overrides (news, nth-child) that fight equal-
// specificity-later-source-order traps. The base gate plays the
// cascade cleanly.
{
  const lines = baseStylesNoComments.split("\n");
  // Look for the exact Block A base paused selector line and check
  // the next 1-3 lines.
  const phase4BlockABaseStart = lines.findIndex((line) =>
    /\.scene\[data-fv="v27"\]\[data-comp\^="pip_"\]\s*>\s*\.pane\.pane-secondary,?\s*$/.test(
      line,
    ),
  );
  assertTrue(
    "baseStyles: located Block A base gate (v27 paused first row)",
    phase4BlockABaseStart >= 0,
    `searched ${lines.length} lines`,
  );
  if (phase4BlockABaseStart >= 0) {
    // Look forward up to 6 lines for the animation-play-state declaration.
    let decl = null;
    for (
      let j = phase4BlockABaseStart;
      j < Math.min(phase4BlockABaseStart + 6, lines.length);
      j++
    ) {
      if (lines[j].includes("animation-play-state")) {
        decl = lines[j];
        break;
      }
    }
    assertTrue(
      "baseStyles: Block A base paused declaration found",
      decl !== null,
    );
    if (decl) {
      assertTrue(
        "baseStyles: Block A base paused declaration does NOT use !important",
        !decl.includes("!important"),
        `decl was: ${decl.trim().slice(0, 140)}`,
      );
    }
  }
  // Same for Block B base cascade.
  const phase4BlockBBaseStart = lines.findIndex((line) =>
    /^\.scene\[data-fv="v28"\]\s+\[data-anim-id\]\s*\*\s*\{/.test(line.trim()),
  );
  assertTrue(
    "baseStyles: located Block B base cascade (v28 paused)",
    phase4BlockBBaseStart >= 0,
  );
  if (phase4BlockBBaseStart >= 0) {
    // The very next line should be the animation-play-state declaration.
    const decl = lines[phase4BlockBBaseStart + 1] ?? "";
    assertTrue(
      "baseStyles: Block B base cascade declaration does NOT use !important",
      !decl.includes("!important"),
      `decl was: ${decl.trim().slice(0, 140)}`,
    );
  }
}

// 1.9 — Phase 4 targeted overrides (news + nth-child) DO use !important.
{
  // News override paused selector.
  const newsPausedMatch =
    /\.scene\[data-fv="v27"\]\[data-comp\^="pip_"\]\s*>\s*\.pane\.pane-secondary\[data-pip-context="news"\],[\s\S]{0,400}?animation-play-state:\s*paused\s*!important/.test(
      baseStylesNoComments,
    );
  assertTrue(
    "baseStyles: Block A news paused override uses !important",
    newsPausedMatch,
  );
  const newsRunningMatch =
    /\.scene\[data-fv="v27"\]\[data-comp\^="pip_"\]\.active\s*>\s*\.pane\.pane-secondary\[data-pip-context="news"\],[\s\S]{0,400}?animation-play-state:\s*running\s*!important/.test(
      baseStylesNoComments,
    );
  assertTrue(
    "baseStyles: Block A news running override uses !important",
    newsRunningMatch,
  );
  // nth-child override paused selector.
  const ncPausedMatch =
    /\.scene\[data-fv="v28"\]\s+\[data-anim-id\]\s+\.ovr-infocard\s+\.ic-bar,[\s\S]{0,200}?animation-play-state:\s*paused\s*!important/.test(
      baseStylesNoComments,
    );
  assertTrue(
    "baseStyles: Block B nth-child paused override uses !important",
    ncPausedMatch,
  );
  const ncRunningMatch =
    /\.scene\[data-fv="v28"\]\.active\s+\[data-anim-id\]\s+\.ovr-infocard\s+\.ic-bar,[\s\S]{0,200}?animation-play-state:\s*running\s*!important/.test(
      baseStylesNoComments,
    );
  assertTrue(
    "baseStyles: Block B nth-child running override uses !important",
    ncRunningMatch,
  );
}

// 1.10 — animation-play-state declaration audit, widened for Phase 4.
// Every declaration must be on an allowlisted selector:
//   pull-quote, sequence, data-reveal, enumeration, v29-cascade,
//   pip-gate, v28-cascade.
{
  const lines = baseStylesNoComments.split("\n");
  let selectorBuffer = "";
  let seenAnimationPlayStateBlocks = 0;
  let pipGateHits = 0;
  let v28CascadeHits = 0;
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
      const isPipGate = selectorBuffer.includes('[data-comp^="pip_"]');
      const isV28Cascade =
        selectorBuffer.includes('[data-fv="v28"]') &&
        selectorBuffer.includes("[data-anim-id]");
      assertTrue(
        `baseStyles: animation-play-state at line ~${i + 1} is on an allowlisted selector`,
        isPullQuote ||
          isSequence ||
          isDataReveal ||
          isEnumeration ||
          isV29Cascade ||
          isPipGate ||
          isV28Cascade,
        `selector was: ${selectorBuffer.replace(/\s+/g, " ").trim().slice(0, 140)}`,
      );
      if (isPipGate) pipGateHits += 1;
      if (isV28Cascade) v28CascadeHits += 1;
    }
  }
  // Block A: 2 base (paused + running) + 2 news (paused + running) = 4
  // declarations on pip-gate selectors.
  assertEq(
    "baseStyles: exactly 4 animation-play-state declarations on Block A PIP gate selectors (base paused/running + news paused/running)",
    pipGateHits,
    4,
  );
  // Block B: 2 base (paused + running) + 2 nth-child (paused + running)
  // = 4 declarations on v28-cascade selectors.
  assertEq(
    "baseStyles: exactly 4 animation-play-state declarations on Block B v28-cascade selectors (base paused/running + nth-child paused/running)",
    v28CascadeHits,
    4,
  );
  // Total after Phase 4: at least 15 (Phase 1+2 = 8, Phase 3 = 2,
  // Phase 4 = 8, sequence ≥ 1 → 19+; lower bound 15 is conservative).
  assertTrue(
    `baseStyles: total animation-play-state declarations >= 15 (Phase 1+2+3+4 + sequence) (saw ${seenAnimationPlayStateBlocks})`,
    seenAnimationPlayStateBlocks >= 15,
  );
}

// 1.11 — Block A and Block B comment anchors are SEPARATE (the prompt
// requires them as two distinct rule blocks, not a combined cascade).
{
  const blockAIdx = baseStylesSource.indexOf(
    "v0.31.0-q-preview-anim-phase4 (Block A)",
  );
  const blockBIdx = baseStylesSource.indexOf(
    "v0.31.0-q-preview-anim-phase4 (Block B)",
  );
  assertTrue(
    "baseStyles: Block A anchor occurs before Block B anchor (separate blocks, A first)",
    blockAIdx >= 0 && blockBIdx >= 0 && blockAIdx < blockBIdx,
  );
}

// ════════════════════════════════════════════════════════════════
// PART 2 — RUNTIME checks via puppeteer-core
// ════════════════════════════════════════════════════════════════

function findChromium() {
  const candidates = [
    ...globSync(
      "/home/*/.cache/puppeteer/chrome/linux-*/chrome-linux64/chrome",
    ),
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
// Order rule: baseStyles appears BEFORE cssAnimationLibrary in the
// rendered HTML's <style> output. The news / nth-child specificity
// traps depend on it; mirror that order below.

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

  /* ── baseStyles Phase 2 rules ── */
  .scene [data-anim-id="data-reveal"] .card-data-row {
    animation-play-state: paused;
  }
  .scene.active [data-anim-id="data-reveal"] .card-data-row {
    animation-play-state: running;
  }
  .scene [data-anim-id="enumeration"] .card-enum-row {
    animation-play-state: paused;
  }
  .scene.active [data-anim-id="enumeration"] .card-enum-row {
    animation-play-state: running;
  }

  /* ── baseStyles Phase 3 rule ── */
  .scene[data-fv="v29"] [data-anim-id] * {
    animation-play-state: paused;
  }
  .scene[data-fv="v29"].active [data-anim-id] * {
    animation-play-state: running;
  }

  /* ── baseStyles Phase 4 Block A — PIP entrance gate (UNDER TEST) ── */
  .scene[data-fv="v27"][data-comp^="pip_"] > .pane.pane-secondary,
  .scene[data-fv="v28"][data-comp^="pip_"] > .pane.pane-secondary,
  .scene[data-fv="v29"][data-comp^="pip_"] > .pane.pane-secondary {
    animation-play-state: paused;
  }
  .scene[data-fv="v27"][data-comp^="pip_"].active > .pane.pane-secondary,
  .scene[data-fv="v28"][data-comp^="pip_"].active > .pane.pane-secondary,
  .scene[data-fv="v29"][data-comp^="pip_"].active > .pane.pane-secondary {
    animation-play-state: running;
  }
  .scene[data-fv="v27"][data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"],
  .scene[data-fv="v28"][data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"],
  .scene[data-fv="v29"][data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"] {
    animation-play-state: paused !important;
  }
  .scene[data-fv="v27"][data-comp^="pip_"].active > .pane.pane-secondary[data-pip-context="news"],
  .scene[data-fv="v28"][data-comp^="pip_"].active > .pane.pane-secondary[data-pip-context="news"],
  .scene[data-fv="v29"][data-comp^="pip_"].active > .pane.pane-secondary[data-pip-context="news"] {
    animation-play-state: running !important;
  }

  /* ── baseStyles Phase 4 Block B — v28 anchored cascade (UNDER TEST) ── */
  .scene[data-fv="v28"] [data-anim-id] * {
    animation-play-state: paused;
  }
  .scene[data-fv="v28"].active [data-anim-id] * {
    animation-play-state: running;
  }
  .scene[data-fv="v28"] [data-anim-id] .ovr-infocard .ic-bar,
  .scene[data-fv="v28"] [data-anim-id] .ovr-coinstack .coin {
    animation-play-state: paused !important;
  }
  .scene[data-fv="v28"].active [data-anim-id] .ovr-infocard .ic-bar,
  .scene[data-fv="v28"].active [data-anim-id] .ovr-coinstack .coin {
    animation-play-state: running !important;
  }

  /* ── baseStyles: .ovr base + anchored composition supports ── */
  .ovr {
    position: absolute;
    top: 70%; left: 50%;
    transform: translate(-50%, -50%);
    opacity: 0;
  }

  /* ── baseStyles: ovr-* entrance keyframes (verbatim shape) ── */
  @keyframes ovr-drop {
    0%   { transform: translate(-50%, -260%) rotate(-8deg); opacity: 0; }
    60%  { transform: translate(-50%, -42%) rotate(2deg); opacity: 1; }
    80%  { transform: translate(-50%, -53%) rotate(-1deg); }
    100% { transform: translate(-50%, -50%) rotate(0); opacity: 1; }
  }
  @keyframes ovr-pop {
    0%   { transform: translate(-50%, -50%) scale(0); opacity: 0; }
    60%  { transform: translate(-50%, -50%) scale(1.15); opacity: 1; }
    100% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
  }
  @keyframes ovr-stamp {
    0%   { opacity: 0; transform: translate(-50%, -50%) rotate(-25deg) scale(2); }
    60%  { transform: translate(-50%, -50%) rotate(-3deg) scale(1.1); opacity: 1; }
    100% { transform: translate(-50%, -50%) rotate(-3deg) scale(1); opacity: 1; }
  }
  @keyframes ovr-mat {
    0%   { transform: translate(-50%, -50%) scale(0.85); opacity: 0; filter: blur(8px); }
    100% { transform: translate(-50%, -50%) scale(1); opacity: 1; filter: blur(0); }
  }
  @keyframes ovr-slideUp {
    0%   { transform: translate(-50%, 30%) scale(0.6); opacity: 0; }
    100% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
  }
  @keyframes ovr-unfold {
    0%   { transform: translate(-50%, -50%) perspective(400px) rotateX(-90deg); opacity: 0; }
    100% { transform: translate(-50%, -50%) perspective(400px) rotateX(0deg); opacity: 1; }
  }
  @keyframes ovr-safety-net { to { opacity: 1; } }
  @keyframes ic-grow { to { transform: scaleY(1); } }
  @keyframes coin-drop {
    0%   { transform: translateX(-50%) translateY(-180%); opacity: 0; }
    60%  { opacity: 1; }
    100% { transform: translateX(-50%) translateY(0); opacity: 1; }
  }
  @keyframes coin-lab {
    to { opacity: 1; transform: translateX(-50%) translateY(-4px); }
  }
  @keyframes sc-stmp {
    0%   { opacity: 0; transform: rotate(40deg) scale(2); }
    100% { opacity: 1; transform: rotate(8deg) scale(1); }
  }

  /* ── baseStyles: PIP composition (verbatim selector shape) ── */
  .scene[data-comp^="pip_"] > .pane.pane-primary {
    position: absolute; inset: 0;
  }
  .scene[data-comp^="pip_"] > .pane.pane-secondary {
    position: absolute;
    width: 25%;
    aspect-ratio: 1 / 1;
    background: #888;
    bottom: 24px; right: 24px;
    transform-origin: bottom right;
    animation: pip-secondary-in 0.45s cubic-bezier(0.2, 1.4, 0.4, 1) 100ms both;
  }
  @keyframes pip-secondary-in {
    from { transform: scale(0.35); opacity: 0; }
    to   { transform: scale(1);    opacity: 1; }
  }

  /* News-variant override (the rule that breaks the gate without
     !important — see baseStyles Phase 4 Block A comment block). */
  .scene[data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"] {
    border: 0.4cqw solid #1a1410;
    border-radius: 2px;
    filter: sepia(0.65) saturate(0.7) contrast(1.05);
    animation: pip-secondary-in-news 0.45s cubic-bezier(0.2, 1.4, 0.4, 1) 100ms both;
  }
  @keyframes pip-secondary-in-news {
    from { transform: scale(0.35) rotate(-1.5deg); opacity: 0; }
    to   { transform: scale(1)    rotate(-1.5deg); opacity: 1; }
  }

  /* ── cssAnimationLibrary rules — appended AFTER baseStyles in the
        rendered HTML. The nth-child specificity trap depends on this
        ordering. Mirror it here. ── */

  /* anchored_statbadge → ovr-drop */
  .ovr-statbadge {
    animation: ovr-drop 0.7s cubic-bezier(0.25,1.5,0.5,1) 0.3s forwards,
               ovr-safety-net 0.1s linear 2s forwards;
  }
  /* anchored_sticker → ovr-pop */
  .ovr-sticker {
    animation: ovr-pop 0.6s cubic-bezier(0.25,1.8,0.4,1) 0.3s forwards,
               ovr-safety-net 0.1s linear 2s forwards;
  }
  /* anchored_stamp → ovr-stamp (class is .ovr-stampimpr, not .ovr-stamp) */
  .ovr-stampimpr {
    animation: ovr-stamp 0.5s cubic-bezier(0.25,1.8,0.5,1) 0.3s forwards,
               ovr-safety-net 0.1s linear 2s forwards;
  }
  /* anchored_polaroid → ovr-mat */
  .ovr-polaroid {
    animation: ovr-mat 0.7s cubic-bezier(0.5,0.5,0.5,1) 0.3s forwards,
               ovr-safety-net 0.1s linear 2s forwards;
  }
  /* anchored_miniphone → ovr-slideUp */
  .ovr-miniphone {
    animation: ovr-slideUp 0.7s cubic-bezier(0.25,1.5,0.5,1) 0.3s forwards,
               ovr-safety-net 0.1s linear 2s forwards;
  }
  /* anchored_scroll → ovr-unfold + sc-stmp child */
  .ovr-scroll {
    animation: ovr-unfold 0.7s cubic-bezier(0.25,1.3,0.5,1) 0.3s forwards,
               ovr-safety-net 0.1s linear 2s forwards;
  }
  .ovr-scroll .sc-stamp {
    animation: sc-stmp 0.4s cubic-bezier(0.25,1.8,0.5,1) 1.2s forwards;
  }
  /* anchored_infocard → ovr-pop + ic-grow staggered children */
  .ovr-infocard {
    animation: ovr-pop 0.6s cubic-bezier(0.25,1.7,0.4,1) 0.3s forwards,
               ovr-safety-net 0.1s linear 2s forwards;
  }
  .ovr-infocard .ic-bar { transform: scaleY(0); transform-origin: left; }
  .ovr-infocard .ic-bar:nth-child(1) { animation: ic-grow 0.3s ease 0.9s forwards; }
  .ovr-infocard .ic-bar:nth-child(2) { animation: ic-grow 0.3s ease 1.0s forwards; }
  .ovr-infocard .ic-bar:nth-child(3) { animation: ic-grow 0.3s ease 1.1s forwards; }
  /* anchored_coinstack → coin-drop staggered children + coin-lab label */
  .ovr-coinstack { /* host: no entrance animation in cssLib for the
                     coinstack — the coins themselves animate */ }
  .ovr-coinstack .coin:nth-child(2) { animation: coin-drop 0.5s cubic-bezier(0.5,1.4,0.5,1) 0.3s forwards; }
  .ovr-coinstack .coin:nth-child(3) { animation: coin-drop 0.5s cubic-bezier(0.5,1.4,0.5,1) 0.5s forwards; }
  .ovr-coinstack .coin:nth-child(4) { animation: coin-drop 0.5s cubic-bezier(0.5,1.4,0.5,1) 0.7s forwards; }
  .ovr-coinstack .coin-label { animation: coin-lab 0.4s ease 1.4s forwards; }
`;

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

// Build HTML for a PIP scenario.
function buildPipHtml({ fv, comp, sceneClass, pipContext }) {
  const ctxAttr = pipContext ? ` data-pip-context="${pipContext}"` : "";
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${sharedCss}</style></head>
<body>
  <section class="${sceneClass}" data-fv="${fv}" data-comp="${comp}">
    <div class="pane pane-primary"></div>
    <div class="pane pane-secondary"${ctxAttr}></div>
  </section>
</body></html>`;
}

// Build HTML for a v28 anchored scenario.
function buildAnchoredHtml({ fv, sceneClass, animId, cardClass, innerHtml }) {
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${sharedCss}</style></head>
<body>
  <section class="${sceneClass}" data-fv="${fv}" data-comp="anchored_overlay">
    <div class="pane pane-primary" data-anim-id="${animId}">
      <div class="ovr ${cardClass}">${innerHtml ?? ""}</div>
    </div>
  </section>
</body></html>`;
}

try {
  // ══════════════════════════════════════════════════════════════
  // Part 2A — Block A coverage: PIP entrance gate on v27/v28/v29
  // ══════════════════════════════════════════════════════════════

  const pipScenarios = [
    {
      label: "pip_bottom_right (base)",
      comp: "pip_bottom_right",
      pipContext: null,
      expectedAnimName: "pip-secondary-in",
    },
    {
      label: "pip_badge_top_left (badge variant, base)",
      comp: "pip_badge_top_left",
      pipContext: null,
      expectedAnimName: "pip-secondary-in",
    },
    {
      label: "pip_top_right (news variant)",
      comp: "pip_top_right",
      pipContext: "news",
      expectedAnimName: "pip-secondary-in-news",
    },
  ];

  for (const fv of ["v27", "v28", "v29"]) {
    for (const sc of pipScenarios) {
      console.log(
        `\n── Part 2A — Block A: fv=${fv}, ${sc.label} ──`,
      );
      const page = await browser.newPage();
      await attachRequestBlocker(page);
      await page.setContent(
        buildPipHtml({
          fv,
          comp: sc.comp,
          sceneClass: "scene scene-4",
          pipContext: sc.pipContext,
        }),
        { waitUntil: "load" },
      );

      // T+1500ms dormancy: well past 100ms delay + 450ms duration.
      await new Promise((r) => setTimeout(r, 1500));
      const dormant = await page.evaluate(() => {
        const el = document.querySelector(".pane-secondary");
        const cs = getComputedStyle(el);
        const anims = el.getAnimations();
        return {
          computedPlayState: cs.animationPlayState,
          animationName: cs.animationName,
          opacity: parseFloat(cs.opacity),
          transform: cs.transform,
          anims: anims.map((a) => ({
            animationName: a.animationName,
            playState: a.playState,
            currentTime: a.currentTime,
          })),
        };
      });

      assertEq(
        `2A) ${fv} ${sc.label} dormant: animation-name === "${sc.expectedAnimName}" (proves the right rule is being gated)`,
        dormant.animationName,
        sc.expectedAnimName,
      );
      assertEq(
        `2A) ${fv} ${sc.label} dormant: computedPlayState === 'paused'`,
        dormant.computedPlayState,
        "paused",
      );
      assertTrue(
        `2A) ${fv} ${sc.label} dormant: exactly one animation on .pane-secondary`,
        dormant.anims.length === 1,
        `got ${dormant.anims.length}`,
      );
      if (dormant.anims[0]) {
        assertEq(
          `2A) ${fv} ${sc.label} dormant: getAnimations()[0].playState === 'paused'`,
          dormant.anims[0].playState,
          "paused",
        );
        assertInRange(
          `2A) ${fv} ${sc.label} dormant: getAnimations()[0].currentTime ~0`,
          dormant.anims[0].currentTime ?? -1,
          -1,
          10,
        );
      }
      // Dormancy at t=1500ms — animation has been "paused" the whole
      // time. With fill-mode 'both' applied during the 100ms delay,
      // the from-state values are showing. Expect opacity ~0.
      assertInRange(
        `2A) ${fv} ${sc.label} dormant: opacity ~0 (from-state of paused animation)`,
        dormant.opacity,
        0,
        0.05,
      );

      // Activate.
      const tActivate = Date.now();
      await page.evaluate(() => {
        document.querySelector(".scene-4").classList.add("active");
      });

      await new Promise((r) => setTimeout(r, 50));
      const postAct = await page.evaluate(() => {
        const el = document.querySelector(".pane-secondary");
        const cs = getComputedStyle(el);
        const anims = el.getAnimations();
        return {
          computedPlayState: cs.animationPlayState,
          opacity: parseFloat(cs.opacity),
          anims: anims.map((a) => ({
            playState: a.playState,
            currentTime: a.currentTime,
          })),
        };
      });
      const elapsedPostAct = Date.now() - tActivate;
      assertEq(
        `2A) ${fv} ${sc.label} ~${elapsedPostAct}ms post-activate: computedPlayState === 'running'`,
        postAct.computedPlayState,
        "running",
      );
      if (postAct.anims[0]) {
        assertEq(
          `2A) ${fv} ${sc.label} ~${elapsedPostAct}ms post-activate: playState === 'running'`,
          postAct.anims[0].playState,
          "running",
        );
        assertInRange(
          `2A) ${fv} ${sc.label} ~${elapsedPostAct}ms post-activate: currentTime < 100 (fresh from 0)`,
          postAct.anims[0].currentTime ?? -1,
          0,
          100,
        );
      }

      // T+600ms post-activate: animation done (450ms duration + 100ms delay).
      await new Promise((r) => setTimeout(r, 600 - 50));
      const done = await page.evaluate(() => {
        const el = document.querySelector(".pane-secondary");
        const cs = getComputedStyle(el);
        const anims = el.getAnimations();
        return {
          opacity: parseFloat(cs.opacity),
          transform: cs.transform,
          playStates: anims.map((a) => a.playState),
        };
      });
      assertInRange(
        `2A) ${fv} ${sc.label} ~600ms post-activate: opacity ~1 (entrance complete)`,
        done.opacity,
        0.95,
        1.0001,
      );
      for (const ps of done.playStates) {
        assertEq(
          `2A) ${fv} ${sc.label} ~600ms post-activate: animation finished`,
          ps,
          "finished",
        );
      }

      await page.close();
    }
  }

  // ══════════════════════════════════════════════════════════════
  // Part 2B — Block B coverage: v28 anchored cascade
  // ══════════════════════════════════════════════════════════════

  const anchoredScenarios = [
    {
      label: "anchored_statbadge",
      animId: "anchored_statbadge",
      cardClass: "ovr-statbadge",
      innerHtml: `<span class="num">+15%</span>`,
      expectedHostAnims: ["ovr-drop", "ovr-safety-net"],
      expectedChildSelectors: [],
    },
    {
      label: "anchored_sticker",
      animId: "anchored_sticker",
      cardClass: "ovr-sticker",
      innerHtml: `<span class="stk-text">Best Pick</span>`,
      expectedHostAnims: ["ovr-pop", "ovr-safety-net"],
      expectedChildSelectors: [],
    },
    {
      label: "anchored_stamp (class .ovr-stampimpr)",
      animId: "anchored_stamp",
      cardClass: "ovr-stampimpr",
      innerHtml: `<span class="stamp-text">CERTIFIED</span>`,
      expectedHostAnims: ["ovr-stamp", "ovr-safety-net"],
      expectedChildSelectors: [],
    },
    {
      label: "anchored_polaroid",
      animId: "anchored_polaroid",
      cardClass: "ovr-polaroid",
      innerHtml: `<div class="pl-img"></div>`,
      expectedHostAnims: ["ovr-mat", "ovr-safety-net"],
      expectedChildSelectors: [],
    },
    {
      label: "anchored_miniphone",
      animId: "anchored_miniphone",
      cardClass: "ovr-miniphone",
      innerHtml: `<div class="mp-screen"></div>`,
      expectedHostAnims: ["ovr-slideUp", "ovr-safety-net"],
      expectedChildSelectors: [],
    },
    {
      label: "anchored_scroll (with sc-stamp child)",
      animId: "anchored_scroll",
      cardClass: "ovr-scroll",
      innerHtml: `<div class="sc-body">…</div><div class="sc-stamp">SEAL</div>`,
      expectedHostAnims: ["ovr-unfold", "ovr-safety-net"],
      expectedChildSelectors: [".sc-stamp"],
    },
    {
      label: "anchored_infocard (ic-bar staggered)",
      animId: "anchored_infocard",
      cardClass: "ovr-infocard",
      innerHtml: `<div class="ic-bars"><div class="ic-bar"></div><div class="ic-bar"></div><div class="ic-bar"></div></div>`,
      expectedHostAnims: ["ovr-pop", "ovr-safety-net"],
      expectedChildSelectors: [".ic-bar"],
    },
    {
      label: "anchored_coinstack (coin staggered + coin-label)",
      animId: "anchored_coinstack",
      cardClass: "ovr-coinstack",
      // First .coin (nth-child 1) intentionally has no animation,
      // mirroring the production cssLib (coins 2..6 animate). Place
      // 5 coins so we have 4 animated ones.
      innerHtml: `<div class="coin"></div><div class="coin"></div><div class="coin"></div><div class="coin"></div><div class="coin"></div><div class="coin-label">₹ Saved</div>`,
      expectedHostAnims: [], // .ovr-coinstack has no host-level animation in cssLib
      expectedChildSelectors: [".coin", ".coin-label"],
    },
  ];

  for (const sc of anchoredScenarios) {
    console.log(`\n── Part 2B — Block B: v28 ${sc.label} ──`);
    const page = await browser.newPage();
    await attachRequestBlocker(page);
    await page.setContent(
      buildAnchoredHtml({
        fv: "v28",
        sceneClass: "scene scene-4",
        animId: sc.animId,
        cardClass: sc.cardClass,
        innerHtml: sc.innerHtml,
      }),
      { waitUntil: "load" },
    );

    // T+2500ms dormancy: well past the 0.3s delay + 0.7s longest
    // entrance + 2s safety-net delay window.
    await new Promise((r) => setTimeout(r, 2500));
    const dormant = await page.evaluate(() => {
      const pane = document.querySelector("[data-anim-id]");
      const all = Array.from(pane.querySelectorAll("*"));
      const animated = all.filter(
        (el) => getComputedStyle(el).animationName !== "none",
      );
      return animated.map((el) => {
        const cs = getComputedStyle(el);
        const anims = el.getAnimations();
        return {
          tag: el.tagName.toLowerCase(),
          cls:
            typeof el.className === "string" ? el.className : "",
          animationName: cs.animationName,
          computedPlayState: cs.animationPlayState,
          opacity: parseFloat(cs.opacity),
          anims: anims.map((a) => ({
            animationName: a.animationName,
            playState: a.playState,
            currentTime: a.currentTime,
          })),
        };
      });
    });

    assertTrue(
      `2B) v28 ${sc.label} dormant: at least one animated descendant of the pane`,
      dormant.length >= 1,
      `found ${dormant.length}`,
    );
    // Every animated descendant must be paused at currentTime ~0.
    for (const el of dormant) {
      assertEq(
        `2B) v28 ${sc.label} dormant: ${el.tag}.${el.cls} — computedPlayState === 'paused'`,
        el.computedPlayState,
        "paused",
      );
      for (const a of el.anims) {
        assertEq(
          `2B) v28 ${sc.label} dormant: ${el.tag}.${el.cls} anim ${a.animationName} playState === 'paused'`,
          a.playState,
          "paused",
        );
        assertInRange(
          `2B) v28 ${sc.label} dormant: ${el.tag}.${el.cls} anim ${a.animationName} currentTime ~0`,
          a.currentTime ?? -1,
          -1,
          10,
        );
      }
    }
    // Host opacity (where the host has an animation) should be ~0
    // during dormancy (.ovr base opacity, animation not advanced).
    // Pick the .ovr-* host explicitly.
    const host = dormant.find((el) => el.cls.includes(sc.cardClass));
    if (host && sc.expectedHostAnims.length > 0) {
      assertInRange(
        `2B) v28 ${sc.label} dormant: ${sc.cardClass} opacity ~0 (.ovr base, no anim advance)`,
        host.opacity,
        0,
        0.05,
      );
    }

    // Activate.
    const tActivate = Date.now();
    await page.evaluate(() => {
      document.querySelector(".scene-4").classList.add("active");
    });

    await new Promise((r) => setTimeout(r, 50));
    const postAct = await page.evaluate(() => {
      const pane = document.querySelector("[data-anim-id]");
      const all = Array.from(pane.querySelectorAll("*"));
      const animated = all.filter(
        (el) => getComputedStyle(el).animationName !== "none",
      );
      return animated.map((el) => {
        const anims = el.getAnimations();
        return {
          tag: el.tagName.toLowerCase(),
          cls:
            typeof el.className === "string" ? el.className : "",
          anims: anims.map((a) => ({
            animationName: a.animationName,
            playState: a.playState,
            currentTime: a.currentTime,
          })),
        };
      });
    });
    const elapsedPostAct = Date.now() - tActivate;
    for (const el of postAct) {
      for (const a of el.anims) {
        assertEq(
          `2B) v28 ${sc.label} ~${elapsedPostAct}ms post-activate: ${el.tag}.${el.cls} anim ${a.animationName} playState === 'running'`,
          a.playState,
          "running",
        );
        assertInRange(
          `2B) v28 ${sc.label} ~${elapsedPostAct}ms post-activate: ${el.tag}.${el.cls} anim ${a.animationName} currentTime < 100 (fresh from 0)`,
          a.currentTime ?? -1,
          0,
          100,
        );
      }
    }

    // T+2500ms post-activate: every forwards animation finished.
    await new Promise((r) => setTimeout(r, 2500 - 50));
    const done = await page.evaluate(() => {
      const pane = document.querySelector("[data-anim-id]");
      const all = Array.from(pane.querySelectorAll("*"));
      const animated = all.filter(
        (el) => getComputedStyle(el).animationName !== "none",
      );
      return animated.map((el) => {
        const cs = getComputedStyle(el);
        const anims = el.getAnimations();
        return {
          tag: el.tagName.toLowerCase(),
          cls:
            typeof el.className === "string" ? el.className : "",
          opacity: parseFloat(cs.opacity),
          playStates: anims.map((a) => a.playState),
        };
      });
    });
    for (const el of done) {
      for (const ps of el.playStates) {
        assertEq(
          `2B) v28 ${sc.label} ~2500ms post-activate: ${el.tag}.${el.cls} animation finished`,
          ps,
          "finished",
        );
      }
    }
    // Host opacity should be ~1 post-activate.
    const hostDone = done.find((el) => el.cls.includes(sc.cardClass));
    if (hostDone && sc.expectedHostAnims.length > 0) {
      assertInRange(
        `2B) v28 ${sc.label} ~2500ms post-activate: ${sc.cardClass} opacity ~1 (entrance complete)`,
        hostDone.opacity,
        0.95,
        1.0001,
      );
    }

    await page.close();
  }

  // ══════════════════════════════════════════════════════════════
  // Part 3 — Cascade boundary tests
  // ══════════════════════════════════════════════════════════════

  // 3A) v26 piece with pip_bottom_right: gate must NOT apply. v26
  // PIPs in scenes 2+ stay bugged in preview (byte-identical contract).
  {
    console.log(
      "\n── Part 3A — Cascade boundary: v26 PIP unaffected (byte-identical) ──",
    );
    const page = await browser.newPage();
    await attachRequestBlocker(page);
    await page.setContent(
      buildPipHtml({
        fv: "v26",
        comp: "pip_bottom_right",
        sceneClass: "scene scene-4",
        pipContext: null,
      }),
      { waitUntil: "load" },
    );
    await new Promise((r) => setTimeout(r, 1500));
    const state = await page.evaluate(() => {
      const el = document.querySelector(".pane-secondary");
      const cs = getComputedStyle(el);
      const anims = el.getAnimations();
      return {
        computedPlayState: cs.animationPlayState,
        opacity: parseFloat(cs.opacity),
        playStates: anims.map((a) => a.playState),
      };
    });
    assertEq(
      "3A) v26 PIP dormant: computedPlayState === 'running' (gate excluded by data-fv)",
      state.computedPlayState,
      "running",
    );
    for (const ps of state.playStates) {
      assertEq(
        "3A) v26 PIP dormant: animation reached 'finished' during dormancy (today's bug, NOT fixed by Phase 4)",
        ps,
        "finished",
      );
    }
    assertInRange(
      "3A) v26 PIP dormant: opacity ~1 (animation ran to end during dormancy; v26 byte-identical preserved)",
      state.opacity,
      0.95,
      1.0001,
    );
    await page.close();
  }

  // 3B) v27 PIP with scene already .active from load (scene 1
  // semantics): gate doesn't pause it; animation runs immediately.
  {
    console.log(
      "\n── Part 3B — Cascade boundary: v27 PIP in scene 1 (already .active) runs from load ──",
    );
    const page = await browser.newPage();
    await attachRequestBlocker(page);
    await page.setContent(
      buildPipHtml({
        fv: "v27",
        comp: "pip_bottom_right",
        sceneClass: "scene scene-1 active",
        pipContext: null,
      }),
      { waitUntil: "load" },
    );
    // Just past the 100ms delay; expect 'running'.
    await new Promise((r) => setTimeout(r, 200));
    const state = await page.evaluate(() => {
      const el = document.querySelector(".pane-secondary");
      const cs = getComputedStyle(el);
      const anims = el.getAnimations();
      return {
        computedPlayState: cs.animationPlayState,
        playState: anims[0]?.playState ?? null,
        currentTime: anims[0]?.currentTime ?? null,
      };
    });
    assertEq(
      "3B) v27 PIP scene 1 active: computedPlayState === 'running' (gate doesn't pause already-active scenes)",
      state.computedPlayState,
      "running",
    );
    assertEq(
      "3B) v27 PIP scene 1 active: getAnimations playState === 'running'",
      state.playState,
      "running",
    );
    await page.close();
  }

  // 3C) v28 anchored_statbadge with scene already .active from load.
  {
    console.log(
      "\n── Part 3C — Cascade boundary: v28 anchored in scene 1 (already .active) runs from load ──",
    );
    const page = await browser.newPage();
    await attachRequestBlocker(page);
    await page.setContent(
      buildAnchoredHtml({
        fv: "v28",
        sceneClass: "scene scene-1 active",
        animId: "anchored_statbadge",
        cardClass: "ovr-statbadge",
        innerHtml: `<span>+15%</span>`,
      }),
      { waitUntil: "load" },
    );
    await new Promise((r) => setTimeout(r, 400));
    const state = await page.evaluate(() => {
      const el = document.querySelector(".ovr-statbadge");
      const cs = getComputedStyle(el);
      const anims = el.getAnimations();
      return {
        computedPlayState: cs.animationPlayState,
        playStates: anims.map((a) => a.playState),
      };
    });
    assertEq(
      "3C) v28 anchored scene 1 active: computedPlayState === 'running' (gate doesn't pause already-active scenes)",
      state.computedPlayState,
      "running",
    );
    for (const ps of state.playStates) {
      assertTrue(
        `3C) v28 anchored scene 1 active: animation is running or finished (got ${ps})`,
        ps === "running" || ps === "finished",
      );
    }
    await page.close();
  }

  // 3D) v29 anchored_statbadge in scene 4: Phase 3 cascade catches it.
  // Cross-phase sanity — proves Phase 4 doesn't break Phase 3's coverage
  // of v29 anchored cards (which works via Phase 3's v29 cascade).
  {
    console.log(
      "\n── Part 3D — Cascade boundary: v29 anchored in scene 4 caught by Phase 3 cascade ──",
    );
    const page = await browser.newPage();
    await attachRequestBlocker(page);
    await page.setContent(
      buildAnchoredHtml({
        fv: "v29",
        sceneClass: "scene scene-4",
        animId: "anchored_statbadge",
        cardClass: "ovr-statbadge",
        innerHtml: `<span>+15%</span>`,
      }),
      { waitUntil: "load" },
    );
    await new Promise((r) => setTimeout(r, 1500));
    const state = await page.evaluate(() => {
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
      "3D) v29 anchored scene 4: computedPlayState === 'paused' (Phase 3 v29 cascade catches it)",
      state.computedPlayState,
      "paused",
    );
    for (const ps of state.playStates) {
      assertEq(
        "3D) v29 anchored scene 4: getAnimations playState === 'paused'",
        ps,
        "paused",
      );
    }
    assertInRange(
      "3D) v29 anchored scene 4: opacity ~0 during dormancy",
      state.opacity,
      0,
      0.05,
    );
    await page.close();
  }

  // ══════════════════════════════════════════════════════════════
  // Part 4 — Regression guards (Phase 1+2+3 still work)
  // ══════════════════════════════════════════════════════════════

  // 4A) Phase 1 — pull-quote in a v27 scene.
  {
    console.log(
      "\n── Part 4A — Regression: Phase 1 pull-quote in v27 piece ──",
    );
    const page = await browser.newPage();
    await attachRequestBlocker(page);
    await page.setContent(
      `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${sharedCss}
  /* minimal pull-quote animation declarations */
  [data-anim-id="pull-quote"] .card-pull-text {
    opacity: 0; transform: translateY(12px);
    animation: card-pull-text-in 600ms cubic-bezier(0.25, 1.0, 0.3, 1) 200ms forwards;
  }
  @keyframes card-pull-text-in { to { opacity: 1; transform: translateY(0); } }
</style></head>
<body>
  <section class="scene scene-3" data-fv="v27" data-comp="solo">
    <div class="pane pane-primary" data-anim-id="pull-quote">
      <div class="card-pull-text">A pull-quote in v27.</div>
    </div>
  </section>
</body></html>`,
      { waitUntil: "load" },
    );
    await new Promise((r) => setTimeout(r, 1500));
    const state = await page.evaluate(() => {
      const el = document.querySelector(".card-pull-text");
      const cs = getComputedStyle(el);
      return {
        computedPlayState: cs.animationPlayState,
        opacity: parseFloat(cs.opacity),
      };
    });
    assertEq(
      "4A) Phase 1 pull-quote v27: paused during dormancy",
      state.computedPlayState,
      "paused",
    );
    assertInRange(
      "4A) Phase 1 pull-quote v27: opacity ~0 during dormancy",
      state.opacity,
      0,
      0.05,
    );
    await page.close();
  }

  // 4B) Phase 2 — data-reveal in a v28 scene (non-v29).
  {
    console.log(
      "\n── Part 4B — Regression: Phase 2 data-reveal in v28 piece ──",
    );
    const page = await browser.newPage();
    await attachRequestBlocker(page);
    await page.setContent(
      `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${sharedCss}
  [data-anim-id="data-reveal"] .card-data-row {
    opacity: 0;
    animation: card-data-row-in 400ms cubic-bezier(0.25, 1.0, 0.3, 1) forwards;
    animation-delay: calc(200ms + var(--i) * 80ms);
  }
  @keyframes card-data-row-in { to { opacity: 1; } }
</style></head>
<body>
  <section class="scene scene-3" data-fv="v28" data-comp="solo">
    <div class="pane pane-primary" data-anim-id="data-reveal">
      <div class="card-data-row" style="--i:0">A</div>
      <div class="card-data-row" style="--i:1">B</div>
    </div>
  </section>
</body></html>`,
      { waitUntil: "load" },
    );
    await new Promise((r) => setTimeout(r, 1500));
    const states = await page.evaluate(() => {
      return Array.from(document.querySelectorAll(".card-data-row")).map(
        (el) => {
          const cs = getComputedStyle(el);
          return {
            computedPlayState: cs.animationPlayState,
            opacity: parseFloat(cs.opacity),
          };
        },
      );
    });
    for (let i = 0; i < states.length; i++) {
      assertEq(
        `4B) Phase 2 data-reveal v28 row ${i}: paused`,
        states[i].computedPlayState,
        "paused",
      );
      assertInRange(
        `4B) Phase 2 data-reveal v28 row ${i}: opacity ~0`,
        states[i].opacity,
        0,
        0.05,
      );
    }
    await page.close();
  }

  // 4C) Phase 3 — v29 cookbook card (bigstat-takeover) in a v29 piece.
  {
    console.log(
      "\n── Part 4C — Regression: Phase 3 v29 cookbook card ──",
    );
    const page = await browser.newPage();
    await attachRequestBlocker(page);
    await page.setContent(
      `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${sharedCss}
  [data-anim-id="bigstat-takeover"] .bst-stat {
    opacity: 0;
    animation: v29-fadeUp 600ms ease-out forwards;
  }
  @keyframes v29-fadeUp {
    from { opacity: 0; transform: translateY(12px); }
    to   { opacity: 1; transform: translateY(0); }
  }
</style></head>
<body>
  <section class="scene scene-4" data-fv="v29" data-comp="solo">
    <div class="pane pane-primary" data-anim-id="bigstat-takeover">
      <div class="bst-stat">42%</div>
    </div>
  </section>
</body></html>`,
      { waitUntil: "load" },
    );
    await new Promise((r) => setTimeout(r, 1500));
    const state = await page.evaluate(() => {
      const el = document.querySelector(".bst-stat");
      const cs = getComputedStyle(el);
      return {
        computedPlayState: cs.animationPlayState,
        opacity: parseFloat(cs.opacity),
      };
    });
    assertEq(
      "4C) Phase 3 v29 bigstat-takeover: paused (Phase 3 v29 cascade still works)",
      state.computedPlayState,
      "paused",
    );
    assertInRange(
      "4C) Phase 3 v29 bigstat-takeover: opacity ~0",
      state.opacity,
      0,
      0.05,
    );
    await page.close();
  }
} finally {
  await browser.close();
}

// ════════════════════════════════════════════════════════════════
// PART 5 — Companion artifacts
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 5: companion artifacts ────────────────────────────");

const changelogPath = join(
  repoRoot,
  "CHANGELOG-v0.31.0-q-preview-anim-phase4.md",
);
assertTrue(
  "CHANGELOG-v0.31.0-q-preview-anim-phase4.md exists",
  existsSync(changelogPath),
);
if (existsSync(changelogPath)) {
  const changelog = readFileSync(changelogPath, "utf8");
  assertContains(
    "changelog: mentions PIP entrance",
    changelog,
    "PIP",
  );
  assertContains(
    "changelog: mentions pip-secondary-in",
    changelog,
    "pip-secondary-in",
  );
  assertContains(
    "changelog: mentions pip-secondary-in-news",
    changelog,
    "pip-secondary-in-news",
  );
  assertContains(
    "changelog: mentions v28 anchored",
    changelog,
    "v28",
  );
  assertContains(
    "changelog: mentions Block A",
    changelog,
    "Block A",
  );
  assertContains(
    "changelog: mentions Block B",
    changelog,
    "Block B",
  );
  assertContains(
    "changelog: explains v26 byte-identical exclusion",
    changelog,
    "byte-identical",
  );
  assertContains(
    "changelog: explains v27 anchored exclusion (no v27 template ships anchored)",
    changelog,
    "v27",
  );
  assertContains(
    "changelog: mentions !important",
    changelog,
    "!important",
  );
  assertContains(
    "changelog: mentions news variant override",
    changelog,
    "news",
  );
  assertContains(
    "changelog: mentions nth-child stagger trap (infocard/coinstack)",
    changelog,
    "nth-child",
  );
  assertContains(
    "changelog: mentions fill-mode 'both' interaction (PIP)",
    changelog,
    "fill-mode",
  );
  assertContains(
    "changelog: documents Phase 1+2+3 stanza preservation",
    changelog,
    "Phase 1",
  );
  assertContains(
    "changelog: mentions Phase 5 as next scope (or future / TBD)",
    changelog,
    "Phase 5",
  );
}

// ════════════════════════════════════════════════════════════════
// Report
// ════════════════════════════════════════════════════════════════
console.log(`\n──────────────────────────────────────────────────────────────`);
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
process.exit(0);
