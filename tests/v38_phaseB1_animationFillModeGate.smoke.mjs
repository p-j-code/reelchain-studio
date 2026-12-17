// tests/v38_phaseB1_animationFillModeGate.smoke.mjs
//
// Locks the v0.38-phase-B1 animation-fill-mode-and-gate contract.
//
// Background: in v0.36-phase-B12 we fixed caption animations in
// worker exports by switching the bake's per-word/per-char/karaoke
// declarations from fill-mode:backwards to fill-mode:both, and
// pairing each with animation-play-state:paused gated by a
// .scene.active running override. The same root cause applies to
// every CSS animation in the renderer pipeline whose fill-mode is
// backwards (or unspecified) AND whose total duration is short
// enough to finish during a dormant scene's opacity:0 window: such
// animations get evicted from document.getAnimations(), the worker's
// Phase 3 freeze can't scrub them, and the visible result is a
// snap-to-default rather than a played entrance.
//
// Phase B1 audited cssAnimationLibrary.ts and baseStyles.ts for the
// at-risk fill-mode profile. Zero declarations match — the team's
// authoring convention (always-forwards for entrance-and-hold) has
// held — and the v0.31.0-q-preview-anim phases 1-4 already shipped a
// comprehensive pause/run cascade infrastructure in baseStyles.ts.
// See docs/animation-fillmode-audit.md for the full inventory.
//
// This smoke locks the contract going forward:
//   PART A — fill-mode invariants across both files:
//     A1: zero matches for `fill-mode:\s*backwards` in cssAnimationLibrary.ts
//     A2: zero matches for `fill-mode:\s*backwards` in baseStyles.ts
//     A3: every `animation:` shorthand in cssAnimationLibrary.ts that
//         names an explicit fill-mode token uses `both` or `forwards`
//         (or is an `infinite`-iteration animation, for which a
//         fill-mode is moot)
//     A4: same check for baseStyles.ts
//   PART B — cascade gate invariants in baseStyles.ts (the v0.31.0-q
//         Phase 1-4 infrastructure must remain intact):
//     B1: v29 universal cascade — paused
//     B2: v29 universal cascade — running
//     B3: v28 anchored cascade — paused
//     B4: v28 anchored cascade — running
//     B5: PIP secondary-pane gate — paused (v27+v28+v29)
//     B6: PIP secondary-pane gate — running
//     B7: PIP news-variant override — !important paused
//     B8: PIP news-variant override — !important running
//     B9: per-card pull-quote gate — paused
//     B10: per-card pull-quote gate — running
//     B11: v27-hero pull-quote override — !important paused
//     B12: v27-hero pull-quote override — !important running
//     B13: per-card data-reveal gate — paused
//     B14: per-card data-reveal gate — running
//     B15: data-reveal hero override — !important paused
//     B16: data-reveal hero override — !important running
//     B17: per-card enumeration gate — paused
//     B18: per-card enumeration gate — running
//     B19: sequence pane longhand self-gate — paused
//     B20: sequence pane longhand self-gate — running
//   PART C — audit document:
//     C1: docs/animation-fillmode-audit.md exists
//     C2: it contains a "Migrations applied" section
//     C3: it contains a coverage matrix
//
// Expected output: PART_A 4/4, PART_B 20/20, PART_C 3/3 passed.
//
// Run via: `npx tsx tests/v38_phaseB1_animationFillModeGate.smoke.mjs`

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");

let passed = 0;
let failed = 0;

function assert(cond, label) {
  if (cond) {
    passed++;
    console.log(`  ok  ${label}`);
  } else {
    failed++;
    console.log(`  FAIL  ${label}`);
  }
}

const libPath = resolve(
  repoRoot,
  "packages/shared/src/render/cssAnimationLibrary.ts",
);
const basePath = resolve(
  repoRoot,
  "packages/shared/src/render/baseStyles.ts",
);
const auditPath = resolve(repoRoot, "docs/animation-fillmode-audit.md");

const lib = readFileSync(libPath, "utf8");
const base = readFileSync(basePath, "utf8");

// ── PART A — fill-mode invariants ─────────────────────────────────
//
// The B12 root cause is fill-mode:backwards (or unspecified-defaulting-
// to-none) on animations whose total duration is short enough to
// complete during a dormant scene's opacity:0 window. Once they
// complete, Chrome evicts them from document.getAnimations() and the
// worker's Phase 3 freeze can't scrub them. The invariant we lock is:
//   - The string `fill-mode: backwards` never appears in either file.
//   - Every `animation:` shorthand that has an explicit fill-mode
//     token uses `both` or `forwards`. Animations using `infinite`
//     iteration are exempt (they never finish, so the eviction
//     mechanism doesn't apply; fill-mode is moot).
//
// To be robust against future declarations that omit the fill-mode
// entirely (defaulting to `none` → evictable), part A4 additionally
// flags any `animation:` shorthand that names a known keyframe but
// neither a known fill-mode nor `infinite`. Today every shorthand
// in both files names one of {forwards, both, infinite}, so this
// check passes; the smoke is forward-looking insurance.

console.log("PART A — fill-mode invariants");

// A1, A2 — backwards is banned.
{
  const libBackwardsMatches = lib.match(/fill-mode:\s*backwards/g) || [];
  // Also catch the inline `backwards` token at the end of an
  // `animation:` shorthand, which is the more common authoring form.
  const libBackwardsShorthand = lib.match(
    /animation:\s*[^;}]*\bbackwards\b/g,
  ) || [];
  assert(
    libBackwardsMatches.length === 0 && libBackwardsShorthand.length === 0,
    "A1: cssAnimationLibrary.ts contains zero `backwards` fill-mode declarations",
  );

  const baseBackwardsMatches = base.match(/fill-mode:\s*backwards/g) || [];
  const baseBackwardsShorthand = base.match(
    /animation:\s*[^;}]*\bbackwards\b/g,
  ) || [];
  assert(
    baseBackwardsMatches.length === 0 && baseBackwardsShorthand.length === 0,
    "A2: baseStyles.ts contains zero `backwards` fill-mode declarations",
  );
}

// A3, A4 — every `animation:` shorthand carries an explicit
// `forwards`, `both`, or `infinite` token. We scan line-by-line so
// the error message can point at the offending source line if a
// future declaration violates the invariant.
function findOffendingShorthands(src, fname) {
  const lines = src.split("\n");
  const offenders = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Strip line comments. Block comments containing `animation:` as
    // documentation are handled by requiring the line to be a real
    // CSS declaration (starts with whitespace + animation:).
    if (/^\s*\/\//.test(line)) continue;
    if (/^\s*\*/.test(line)) continue;
    const m = line.match(/^(\s*)animation:\s*([a-z])/);
    if (!m) continue;
    // Assemble the full shorthand. CSS allows multi-line shorthand
    // with comma-separated animations; concatenate continuation lines
    // until we see a semicolon or a brace.
    let assembled = line;
    let j = i + 1;
    while (
      j < lines.length &&
      !/;|\}/.test(assembled) &&
      j < i + 10 // safety cap
    ) {
      assembled += " " + lines[j];
      j++;
    }
    // The shorthand should name one of the four legal tokens. We
    // accept `infinite` because an animation that never finishes is
    // not subject to the eviction failure mode. We also accept
    // `alternate` (companion to `infinite` for ping-pong).
    const hasForwards = /\bforwards\b/.test(assembled);
    const hasBoth = /\bboth\b/.test(assembled);
    const hasInfinite = /\binfinite\b/.test(assembled);
    if (!hasForwards && !hasBoth && !hasInfinite) {
      offenders.push({
        file: fname,
        line: i + 1,
        text: assembled.replace(/\s+/g, " ").trim().slice(0, 120),
      });
    }
  }
  return offenders;
}

{
  const libOffenders = findOffendingShorthands(
    lib,
    "cssAnimationLibrary.ts",
  );
  if (libOffenders.length > 0) {
    console.log("  A3 — offending declarations in cssAnimationLibrary.ts:");
    for (const o of libOffenders) {
      console.log(`       ${o.file}:${o.line}  ${o.text}`);
    }
  }
  assert(
    libOffenders.length === 0,
    "A3: every `animation:` shorthand in cssAnimationLibrary.ts names forwards/both/infinite",
  );

  const baseOffenders = findOffendingShorthands(base, "baseStyles.ts");
  if (baseOffenders.length > 0) {
    console.log("  A4 — offending declarations in baseStyles.ts:");
    for (const o of baseOffenders) {
      console.log(`       ${o.file}:${o.line}  ${o.text}`);
    }
  }
  assert(
    baseOffenders.length === 0,
    "A4: every `animation:` shorthand in baseStyles.ts names forwards/both/infinite",
  );
}

// ── PART B — cascade gate invariants ──────────────────────────────
//
// The v0.31.0-q-preview-anim phases 1-4 shipped a layered gate
// infrastructure in baseStyles.ts:
//   - Phase 1: per-card pull-quote
//   - Phase 2: per-card data-reveal + enumeration
//   - Phase 3: v29 universal-descendant cascade
//   - Phase 4 Block A: PIP secondary-pane (v27/v28/v29)
//   - Phase 4 Block B: v28 anchored cascade
// Each pause rule is paired with a `.scene.active`-scoped running
// rule. Trap fixes for shorthand-reset and nth-child-stagger
// specificity battles use `!important` (a deliberate, contained
// choice; rationale at the rule sites).
//
// This smoke pins the selectors so a future refactor can't silently
// remove a gate. The assertions are intentionally narrow text-match
// — a structural change that preserves the gate but moves the
// selector around will need to update the smoke alongside; that's
// the contract.

console.log("PART B — cascade gate invariants");

// B1, B2 — Phase 3 v29 universal cascade.
assert(
  /\.scene\[data-fv="v29"\]\s+\[data-anim-id\]\s+\*\s*\{[^}]*animation-play-state:\s*paused/m
    .test(base),
  "B1: v29 universal cascade — paused rule present",
);
assert(
  /\.scene\[data-fv="v29"\]\.active\s+\[data-anim-id\]\s+\*\s*\{[^}]*animation-play-state:\s*running/m
    .test(base),
  "B2: v29 universal cascade — running rule present",
);

// B3, B4 — Phase 4 Block B v28 anchored cascade.
assert(
  /\.scene\[data-fv="v28"\]\s+\[data-anim-id\]\s+\*\s*\{[^}]*animation-play-state:\s*paused/m
    .test(base),
  "B3: v28 anchored cascade — paused rule present",
);
assert(
  /\.scene\[data-fv="v28"\]\.active\s+\[data-anim-id\]\s+\*\s*\{[^}]*animation-play-state:\s*running/m
    .test(base),
  "B4: v28 anchored cascade — running rule present",
);

// B5, B6 — Phase 4 Block A PIP secondary-pane gate.
// The selector union covers v27 + v28 + v29 in three comma-joined
// clauses. Match the v29 clause as the canary; if any of the three
// were removed they'd all need to be re-added to satisfy the test.
assert(
  /\.scene\[data-fv="v29"\]\[data-comp\^="pip_"\]\s*>\s*\.pane\.pane-secondary\s*(?:,|\{)/
    .test(base),
  "B5: PIP secondary-pane gate — v29 selector clause present (paused side)",
);
assert(
  /\.scene\[data-fv="v29"\]\[data-comp\^="pip_"\]\.active\s*>\s*\.pane\.pane-secondary\s*(?:,|\{)/
    .test(base),
  "B6: PIP secondary-pane gate — v29 selector clause present (running side)",
);

// B7, B8 — PIP news-variant !important override.
assert(
  /data-pip-context="news"[^{]*\{[^}]*animation-play-state:\s*paused\s*!important/m
    .test(base),
  "B7: PIP news-variant override — !important paused",
);
assert(
  /\.active[^{]*data-pip-context="news"[^{]*\{[^}]*animation-play-state:\s*running\s*!important/m
    .test(base),
  "B8: PIP news-variant override — !important running",
);

// B9, B10 — Phase 1 per-card pull-quote gate.
assert(
  /\.scene\s+\[data-anim-id="pull-quote"\]\s+\.card-pull-text[^{]*\{[^}]*animation-play-state:\s*paused/m
    .test(base),
  "B9: per-card pull-quote gate — paused rule present",
);
assert(
  /\.scene\.active\s+\[data-anim-id="pull-quote"\]\s+\.card-pull-text[^{]*\{[^}]*animation-play-state:\s*running/m
    .test(base),
  "B10: per-card pull-quote gate — running rule present",
);

// B11, B12 — Phase 1 v27-hero pull-quote !important override.
assert(
  /\.scene\[data-fv="v27"\]\s+\[data-anim-id="pull-quote"\]\s+\.card-pull-text\.is-hero[^{]*\{[^}]*animation-play-state:\s*paused\s*!important/m
    .test(base),
  "B11: v27-hero pull-quote override — !important paused",
);
assert(
  /\.scene\.active\[data-fv="v27"\]\s+\[data-anim-id="pull-quote"\]\s+\.card-pull-text\.is-hero[^{]*\{[^}]*animation-play-state:\s*running\s*!important/m
    .test(base),
  "B12: v27-hero pull-quote override — !important running",
);

// B13, B14 — Phase 2 per-card data-reveal gate.
assert(
  /\.scene\s+\[data-anim-id="data-reveal"\]\s+\.card-data-row\s*\{[^}]*animation-play-state:\s*paused/m
    .test(base),
  "B13: per-card data-reveal gate — paused rule present",
);
assert(
  /\.scene\.active\s+\[data-anim-id="data-reveal"\]\s+\.card-data-row\s*\{[^}]*animation-play-state:\s*running/m
    .test(base),
  "B14: per-card data-reveal gate — running rule present",
);

// B15, B16 — Phase 2 data-reveal hero !important override.
assert(
  /\[data-anim-id="data-reveal"\]\s+\.card-data-row\.is-hero[^{]*\{[^}]*animation-play-state:\s*paused\s*!important/m
    .test(base),
  "B15: data-reveal hero override — !important paused",
);
assert(
  /\.active\s+\[data-anim-id="data-reveal"\]\s+\.card-data-row\.is-hero[^{]*\{[^}]*animation-play-state:\s*running\s*!important/m
    .test(base),
  "B16: data-reveal hero override — !important running",
);

// B17, B18 — Phase 2 per-card enumeration gate.
assert(
  /\.scene\s+\[data-anim-id="enumeration"\]\s+\.card-enum-row\s*\{[^}]*animation-play-state:\s*paused/m
    .test(base),
  "B17: per-card enumeration gate — paused rule present",
);
assert(
  /\.scene\.active\s+\[data-anim-id="enumeration"\]\s+\.card-enum-row\s*\{[^}]*animation-play-state:\s*running/m
    .test(base),
  "B18: per-card enumeration gate — running rule present",
);

// B19, B20 — sequence pane longhand self-gate.
// The primary/secondary panes use longhand declarations including
// animation-fill-mode:forwards AND animation-play-state:paused. The
// running rule is on .scene.active[data-comp="sequence"] > .pane.
assert(
  /\.scene\[data-comp="sequence"\]\s*>\s*\.pane\.pane-primary\s*\{[^}]*animation-fill-mode:\s*forwards[^}]*animation-play-state:\s*paused/m
    .test(base),
  "B19: sequence pane longhand self-gate — primary paused + forwards",
);
assert(
  /\.scene\.active\[data-comp="sequence"\]\s*>\s*\.pane\s*\{[^}]*animation-play-state:\s*running/m
    .test(base),
  "B20: sequence pane longhand self-gate — .active running rule",
);

// ── PART C — audit document ───────────────────────────────────────
//
// The audit doc captures the inventory that produced this contract
// and the rationale for the (no-)migration decision. Keeping it in
// the repo means future contributors can find the reasoning without
// archaeology through PR descriptions.

console.log("PART C — audit document");

assert(
  existsSync(auditPath),
  "C1: docs/animation-fillmode-audit.md exists",
);

if (existsSync(auditPath)) {
  const audit = readFileSync(auditPath, "utf8");
  assert(
    /##\s+Migrations applied/.test(audit),
    "C2: audit contains a `Migrations applied` section",
  );
  assert(
    /##\s+Coverage matrix/.test(audit),
    "C3: audit contains a `Coverage matrix` section",
  );
} else {
  // Surface as failures so the summary count reflects reality.
  assert(false, "C2: audit contains a `Migrations applied` section");
  assert(false, "C3: audit contains a `Coverage matrix` section");
}

// ── Summary ──────────────────────────────────────────────────────

console.log("");
console.log(`Results: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
