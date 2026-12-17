// tests/pipReadability.smoke.mjs
//
// v0.26.1 — guards Bug 3 (PIP-tier type) end-to-end.
// v0.26.2 — floor raised from 14px to 18px after the PIP redesign
//           (chrome stripped from corner box, type scaled to phone-
//           arm's-length read). Also adds a structural assertion
//           that the PIP secondary box itself has no border (the
//           4px bone border was the loudest piece of chrome we
//           removed; if a future edit brings it back without
//           thinking the test should yell).
//
// The test parses every `font-size: clamp(min, val, max)` rule
// inside a `.scene[data-comp^="pip_"]` selector block in
// cssAnimationLibrary.ts and asserts the floor (first arg) >= the
// readable threshold. Plain text scan, no DOM evaluation — the
// goal is to catch regressions where someone tweaks a multiplier
// and accidentally drops the floor back into unreadable territory.
// Approximate but loud.
//
// Anything not under a PIP selector is out of scope here — the
// v0.25.16 headline-tier ceilings are correct for solo and the
// floors there are already in readable territory by default.
//
// Run with: node --experimental-strip-types tests/pipReadability.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

// v0.26.2 readable-floor thresholds (px). Two tiers because a single
// flat threshold can't capture the truth of how labels work.
//   - PRIMARY: body text, headlines, stats, glyphs. Read at arm's
//     length on a phone. Must be 18px+ at the clamp floor.
//   - CAPTION_TIER: eyebrows ('PROBLEM', 'SOLUTION', 'BEFORE'),
//     decorative connectives ('vs'). These are by-design smaller
//     than the body text they caption — making them as big as body
//     text would crumble the hierarchy. 11px is the minimum where
//     phones still display readable fine print (Twitter timestamps,
//     Instagram captions, etc).
// Selector classes carry the signal: anything with '-label', '-tag',
// or '-vs' in the class is caption-tier; everything else is primary.
const PRIMARY_FLOOR_PX = 18;
const CAPTION_FLOOR_PX = 11;
const CAPTION_TIER_HINTS = ["-label", "-tag", "-vs"];

const lib = await import(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts")
);

let passes = 0;
let failures = 0;

function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}

function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}

// ── Slice each card's CSS into "PIP-scoped blocks" ──────────────
//
// We scan for selector blocks that begin with `.scene[data-comp^="pip_"]`
// and contain at least one rule. The CSS is one big template-literal
// string per card; we split on top-level `}` to get rule blocks.
//
// Naive but reliable for the actual library shape (no nested @rules,
// no media queries, no @keyframes inside PIP scopes). If that ever
// changes, the test will need a real CSS parser — for now this is
// fine.

function* pipBlocks(css) {
  // Split on closing brace at end-of-line — each block is "selector { ... }"
  const blocks = css.split(/\}/g);
  for (let block of blocks) {
    block = block.trim();
    if (!block) continue;
    if (block.includes('.scene[data-comp^="pip_"]')) {
      yield block + "}";
    }
  }
}

function extractClampFloor(declaration) {
  // Match font-size: clamp(NN, val, NN) — capture first arg as
  // floor. The unit is always px in this library.
  const m = declaration.match(/font-size\s*:\s*clamp\(\s*(\d+(?:\.\d+)?)px/);
  return m ? parseFloat(m[1]) : null;
}

/** Pull the selector header (everything before '{') from a block. */
function blockSelector(block) {
  const idx = block.indexOf("{");
  return idx < 0 ? "" : block.slice(0, idx).trim();
}

/** Decide which floor tier to apply. Selectors targeting eyebrow
 *  classes ('-label', '-tag', '-vs') are caption-tier; everything
 *  else is primary. */
function tierForSelector(selector) {
  for (const hint of CAPTION_TIER_HINTS) {
    if (selector.includes(hint)) return { name: "caption", floor: CAPTION_FLOOR_PX };
  }
  return { name: "primary", floor: PRIMARY_FLOOR_PX };
}

console.log(`Walking PIP-scoped blocks across ${Object.keys(lib.CSS_ANIMATION_LIBRARY).length} cards...\n`);

for (const def of Object.values(lib.CSS_ANIMATION_LIBRARY)) {
  let cardHasPipBlocks = false;
  for (const block of pipBlocks(def.css)) {
    cardHasPipBlocks = true;
    const selector = blockSelector(block);
    const tier = tierForSelector(selector);
    // Pull every line that has font-size: clamp(...).
    const lines = block.split(/[;\n]/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("font-size")) continue;
      const floor = extractClampFloor(trimmed);
      if (floor === null) continue; // not a clamp rule, e.g. font-size: 14px static
      if (floor >= tier.floor) {
        pass(
          `${def.id}: PIP ${tier.name}-tier floor ${floor}px >= ${tier.floor}px`,
        );
      } else {
        fail(
          `${def.id}: PIP ${tier.name}-tier floor ${floor}px is below the ${tier.floor}px readable threshold (rule: ${trimmed})`,
        );
      }
    }
  }
  // Cards that ship in PIP (per v0.26.1 plan) MUST have at least one
  // PIP-scoped block. The list mirrors the v0.26.1 changelog scope.
  // letterbox-text-bg, caption-card-bg are explicitly out-of-scope
  // (caption-card-bg defers to per-scene caption-y resolution;
  // letterbox is too opinionated for PIP contexts in the first place).
  // stamp-reveal got its own PIP override in v0.25.27.
  const expectsPipBlock = [
    "numbered-list",
    "comparison-chips",
    "bill-card",
    "solution-card",
    "alert-banner",
    "stamp-reveal",
  ].includes(def.id);
  if (expectsPipBlock && !cardHasPipBlocks) {
    fail(
      `${def.id}: expected PIP-scoped block in card CSS (per v0.26.1 plan) but found none`,
    );
  } else if (expectsPipBlock) {
    pass(`${def.id}: ships a PIP-scoped CSS block`);
  }
}

// ── Bonus: verify the Bug 1 baseStyles rule is in place ────────
//
// The .pane bg leak fix lives in baseStyles.ts. Without it, every
// other fix here is decorative — readable type on a black background
// inside a corner box still looks broken. Assert the rule is present.

const baseStyles = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);
const bug1Selector =
  '.scene[data-comp^="pip_"] > .pane.pane-secondary[data-anim-id]';
if (baseStyles.includes(bug1Selector)) {
  pass(`baseStyles.ts: Bug 1 rule present (${bug1Selector})`);
} else {
  fail(
    `baseStyles.ts: Bug 1 fix missing — '${bug1Selector}' not found. Without this rule the PIP css_animation panes leak .pane #000 background through the wrapper-transparency gaps.`,
  );
}

// ── Bonus: verify Bug 5 stamp-derive widening ────────────────
//
// resolvePipOverlaySecondary should fire when stamp-reveal lacks a
// text prop, not only when no animationId is set at all. Static
// scan of the function source for the new branching.

const renderer = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
if (renderer.includes("stampPropsMissingText")) {
  pass("compositionRenderer.ts: Bug 5 stamp-derive widening present");
} else {
  fail(
    "compositionRenderer.ts: Bug 5 fix missing — resolvePipOverlaySecondary should also derive stamp text when cssAnimationId === 'stamp-reveal' and props.text is undefined.",
  );
}

// ── v0.26.2: PIP secondary box has no border, no padding ────────
//
// The v0.26.2 redesign stripped chrome from the corner box: 4px bone
// border → 0, 12px radius → 8px, inner padding → 0, 32% width → 40%.
// The "no border" piece is the most regression-prone — every other
// component change is internal to a single rule, but `border:` is a
// commonly-edited property and could easily creep back in via a
// well-meaning theme PR. Assert the rule explicitly says `border: 0`
// inside the PIP secondary block. Same for the inner padding.

const pipBoxBlockMatch = baseStyles.match(
  /\.scene\[data-comp\^="pip_"\]\s*>\s*\.pane\.pane-secondary\s*\{([\s\S]*?)\n\}/,
);
if (!pipBoxBlockMatch) {
  fail(
    "baseStyles.ts: could not locate the .scene[data-comp^=\"pip_\"] > .pane.pane-secondary block (regex failed — formatting change?)",
  );
} else {
  const block = pipBoxBlockMatch[1];

  // Border: must be `border: 0` (or `border: none`). Anything else is
  // a regression. We also want to reject `border: 4px ...` etc.
  const borderMatch = block.match(/\bborder\s*:\s*([^;]+);/);
  if (!borderMatch) {
    fail(
      "baseStyles.ts: PIP secondary box missing explicit `border:` declaration. v0.26.2 requires `border: 0` to assert the chrome-stripped contract — without an explicit declaration a future edit could re-introduce a border without anyone noticing.",
    );
  } else {
    const borderValue = borderMatch[1].trim();
    if (borderValue === "0" || borderValue === "none") {
      pass(`baseStyles.ts: PIP secondary box border is '${borderValue}'`);
    } else {
      fail(
        `baseStyles.ts: PIP secondary box has border '${borderValue}' — v0.26.2 requires 'border: 0' (the bone frame was the loudest piece of chrome we removed; bringing it back regresses the ambient-overlay design).`,
      );
    }
  }

  // Padding: must be `padding: 0`. The v0.25.25 'clamp(8, 1.5cqw, 28)'
  // padding existed to keep content from crowding the rounded border;
  // with the border gone, that padding is wasted space, and the per-
  // card PIP rules now own their own single-layer padding instead.
  const paddingMatch = block.match(/\bpadding\s*:\s*([^;]+);/);
  if (!paddingMatch) {
    fail(
      "baseStyles.ts: PIP secondary box missing explicit `padding:` declaration. v0.26.2 requires `padding: 0`.",
    );
  } else {
    const paddingValue = paddingMatch[1].trim();
    if (paddingValue === "0") {
      pass("baseStyles.ts: PIP secondary box padding is '0'");
    } else {
      fail(
        `baseStyles.ts: PIP secondary box has padding '${paddingValue}' — v0.26.2 requires 'padding: 0' so per-card PIP rules own a single-layer padding instead of double-padding inside a frame.`,
      );
    }
  }
}

console.log(`\n${passes} checks passed, ${failures} failed.\n`);
process.exit(failures === 0 ? 0 : 1);
