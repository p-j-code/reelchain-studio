// tests/v27_1Primitives.smoke.mjs
//
// v0.27.1 — guards the composition + card primitives that the
// (still-pending) Phase 3 template architecture will sit on top of.
//
// What v0.27.1 ships:
//   - 4 new pip_badge_* compositions (small-text BADGE corners)
//   - 1 new lower_third composition (caption strip in lower 25%)
//   - 1 new pull-quote card (Template E content)
//
// What v0.27.1 does NOT ship (deferred until the three architectural
// decisions in docs/architecture-decisions.md are answered):
//   - The SceneTemplate type / the template-as-Scene-field path
//   - Deletion of caption-card-bg / letterbox-text-bg from the
//     registry (those stay registered for v26 backwards compat)
//   - The planner's "template-first" rewrite
//   - StoryboardStep picker UI changes
//
// This test asserts that the primitives are correctly wired:
//
//   (A) The Composition type union in types.ts includes all 5 new
//       composition strings.
//   (B) The parser's VALID_COMPOSITIONS Set accepts all 5.
//   (C) baseStyles.ts emits CSS for each of the 5 new compositions
//       (a simple substring search is enough — the labMatrix smoke
//       walks the rendered output and would catch silent failures).
//   (D) The renderer's renderSceneHtml dispatches pip_badge_* and
//       lower_third correctly (i.e. these strings appear in the
//       composition === "..." checks). This is a structural guard —
//       if someone collapses the dispatch in a refactor, the new
//       compositions would silently fall through to the
//       exhaustiveness branch and render as solo.
//   (E) The pull-quote card is registered in CSS_ANIMATION_LIBRARY.
//   (F) The pull-quote card supports its declared looks
//       (editorial, dark-frame).
//   (G) The planner prompt's COMPOSITIONS_V27 list contains the new
//       strings, so v27 pieces actually see them in the prompt.
//
// Run with: node --experimental-strip-types tests/v27_1Primitives.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) { passes += 1; console.log(`PASS: ${msg}`); }
function fail(msg) { failures += 1; console.error(`FAIL: ${msg}`); }

const NEW_COMPOSITIONS = [
  "pip_badge_top_left",
  "pip_badge_top_right",
  "pip_badge_bottom_left",
  "pip_badge_bottom_right",
  "lower_third",
];

// ── (A) Composition union in types.ts ─────────────────────────────

const typesPath = join(repoRoot, "packages/shared/src/types.ts");
const typesSrc = readFileSync(typesPath, "utf8");
for (const c of NEW_COMPOSITIONS) {
  if (!typesSrc.includes(`"${c}"`)) {
    fail(`Composition union missing "${c}"`);
  } else {
    pass(`Composition union includes "${c}"`);
  }
}

// ── (B) Parser VALID_COMPOSITIONS ─────────────────────────────────

const parserPath = join(
  repoRoot,
  "packages/shared/src/data/compositionPlanParser.ts",
);
const parserSrc = readFileSync(parserPath, "utf8");
for (const c of NEW_COMPOSITIONS) {
  // Match the entry inside the VALID_COMPOSITIONS Set declaration.
  if (!parserSrc.includes(`"${c}",`)) {
    fail(`parser VALID_COMPOSITIONS missing "${c}"`);
  } else {
    pass(`parser accepts "${c}"`);
  }
}

// ── (C) baseStyles.ts emits CSS for each new composition ──────────

const baseStylesPath = join(
  repoRoot,
  "packages/shared/src/render/baseStyles.ts",
);
const baseStylesSrc = readFileSync(baseStylesPath, "utf8");
for (const c of NEW_COMPOSITIONS) {
  // Match either the explicit selector or a prefix selector that
  // would catch the composition (e.g. .scene[data-comp^="pip_badge_"]).
  const explicitSelector = `.scene[data-comp="${c}"]`;
  const prefixSelector = `.scene[data-comp^="pip_badge_"]`;
  if (
    !baseStylesSrc.includes(explicitSelector) &&
    !(c.startsWith("pip_badge_") && baseStylesSrc.includes(prefixSelector))
  ) {
    fail(`baseStyles.ts missing CSS for composition "${c}"`);
  } else {
    pass(`baseStyles.ts emits CSS for "${c}"`);
  }
}

// ── (D) Renderer dispatch for new compositions ───────────────────

const rendererPath = join(
  repoRoot,
  "packages/shared/src/render/compositionRenderer.ts",
);
const rendererSrc = readFileSync(rendererPath, "utf8");
for (const c of NEW_COMPOSITIONS) {
  // The dispatch tests for `composition === "..."` literals. The
  // pip_badge_* group shares a branch with pip_*; lower_third is
  // its own branch.
  if (c === "lower_third") {
    if (!rendererSrc.includes(`composition === "lower_third"`)) {
      fail(`renderSceneHtml missing dispatch for "lower_third"`);
    } else {
      pass(`renderSceneHtml dispatches "lower_third"`);
    }
  } else {
    if (!rendererSrc.includes(`composition === "${c}"`)) {
      fail(`renderSceneHtml missing dispatch for "${c}"`);
    } else {
      pass(`renderSceneHtml dispatches "${c}"`);
    }
  }
}

// ── (E) pull-quote registered ────────────────────────────────────

const libPath = join(
  repoRoot,
  "packages/shared/src/render/cssAnimationLibrary.ts",
);
const libSrc = readFileSync(libPath, "utf8");

const libDeclIdx = libSrc.indexOf(
  "export const CSS_ANIMATION_LIBRARY: Record<string, CssAnimationDef>",
);
if (libDeclIdx < 0) {
  fail("CSS_ANIMATION_LIBRARY declaration not found");
} else {
  const blockStart = libSrc.indexOf("{", libDeclIdx);
  const blockEnd = libSrc.indexOf("};", blockStart);
  const block = libSrc.slice(blockStart, blockEnd);
  if (!block.includes(`"pull-quote": PULL_QUOTE`)) {
    fail(`CSS_ANIMATION_LIBRARY missing pull-quote registration`);
  } else {
    pass(`pull-quote registered in CSS_ANIMATION_LIBRARY`);
  }
}

// pull-quote should have a render fn that produces non-empty output
// for its default props. Cheap structural check: the const definition
// declares defaultProps with `text` and `attribution` keys, and the
// render function references both classes.
const pullQuoteIdx = libSrc.indexOf("const PULL_QUOTE: CssAnimationDef");
if (pullQuoteIdx < 0) {
  fail("PULL_QUOTE definition not found");
} else {
  const defEnd = libSrc.indexOf("\n};", pullQuoteIdx);
  const defBlock = libSrc.slice(pullQuoteIdx, defEnd);
  // v0.27.2 — pull-quote text now carries `is-hero` for the
  // hero-emphasize composite. The class match is a substring
  // search; we don't require it to be a sole class name.
  for (const required of ["card-pull", "card-pull-text"]) {
    if (!defBlock.includes(required)) {
      fail(`PULL_QUOTE definition missing class ${required}`);
    } else {
      pass(`PULL_QUOTE renders class ${required}`);
    }
  }
  // CSS block uses tokens (not raw clamps).
  if (!defBlock.includes("var(--type-display)")) {
    fail(`PULL_QUOTE CSS does not reference var(--type-display)`);
  } else {
    pass(`PULL_QUOTE typesets via var(--type-display)`);
  }
  if (!defBlock.includes("var(--mood-surface")) {
    fail(`PULL_QUOTE CSS does not reference var(--mood-surface)`);
  } else {
    pass(`PULL_QUOTE paints via var(--mood-surface)`);
  }
}

// ── (F) Parser SUPPORTED_LOOKS_BY_ANIMATION includes pull-quote ──

if (!parserSrc.includes(`"pull-quote": ["editorial", "dark-frame"]`)) {
  fail(
    `parser SUPPORTED_LOOKS_BY_ANIMATION missing or wrong entry for pull-quote`,
  );
} else {
  pass(`parser supports pull-quote with [editorial, dark-frame]`);
}

// ── (G) Planner prompt COMPOSITIONS_V27 ──────────────────────────

const promptPath = join(
  repoRoot,
  "packages/shared/src/data/compositionPlannerPrompt.js",
);
const promptSrc = readFileSync(promptPath, "utf8");

// COMPOSITIONS_V27 should be declared and contain every new id.
const v27Idx = promptSrc.indexOf("const COMPOSITIONS_V27");
if (v27Idx < 0) {
  fail("compositionPlannerPrompt.js: COMPOSITIONS_V27 not declared");
} else {
  const blockEnd = promptSrc.indexOf("];", v27Idx);
  const block = promptSrc.slice(v27Idx, blockEnd);
  for (const c of NEW_COMPOSITIONS) {
    if (!block.includes(`"${c}"`)) {
      fail(`COMPOSITIONS_V27 missing "${c}"`);
    } else {
      pass(`COMPOSITIONS_V27 contains "${c}"`);
    }
  }
}

// And the prompt body should interpolate COMPOSITIONS_V27 conditionally
// on isV27 — guard against the prompt forgetting to surface the new
// compositions to the AI even though they're declared.
if (!promptSrc.includes("...(isV27 ? COMPOSITIONS_V27 : [])")) {
  fail(
    "planner prompt does not conditionally interpolate COMPOSITIONS_V27 (v27 pieces wouldn't see new compositions)",
  );
} else {
  pass(
    "planner prompt interpolates COMPOSITIONS_V27 conditionally on isV27",
  );
}

// ── Summary ──────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
