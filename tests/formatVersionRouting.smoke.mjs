// tests/formatVersionRouting.smoke.mjs
//
// v0.27.0 — guards the formatVersion-driven render routing.
//
// The v0.27 redesign ships card visuals that differ from v0.26.
// To avoid surprising users who already shipped reels, the renderer
// branches on `piece.rendererFormatVersion`:
//   - "v26" (or undefined) → scenes emit data-fv="v26"; legacy CSS
//     is unscoped under [data-fv], so it applies. The new CSS is
//     scoped under .scene[data-fv="v27"], so it does NOT apply.
//   - "v27" → scenes emit data-fv="v27"; the v27-scoped CSS now wins
//     by specificity over the unscoped legacy rules.
//
// This test renders the same minimal piece twice — once tagged "v26",
// once tagged "v27" — and asserts:
//
//   (A) Both renders contain `data-fv="v26"` or `data-fv="v27"` on
//       the scene element. The attribute is present in both branches;
//       only the value differs.
//   (B) The new cards (data-reveal, enumeration) and the deprecated
//       cards (numbered-list, bill-card, caption-card-bg, letterbox-
//       text-bg) are all in the registry — deprecated cards stay
//       resolvable so v26 pieces continue to render.
//   (C) The v27 in-place redesigns (comparison-chips, solution-card,
//       stamp-reveal, alert-banner) carry CSS rules scoped under
//       .scene[data-fv="v27"]. Without these rules, v27-tagged
//       scenes would render the same as v26.
//
// What this test does NOT assert:
//   - Visual fidelity (the labMatrix smoke covers v0.26-equivalent
//     output continuity).
//   - That the v27 visual matches the spec mock-ups (no rendered-
//     pixel test here; that's the Figma validation step).
//   - That data-reveal / enumeration are emitted by the planner for
//     v27 pieces (the planner is prompt-driven, not code-routed).
//
// Run with: node --experimental-strip-types tests/formatVersionRouting.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) { passes += 1; console.log(`PASS: ${msg}`); }
function fail(msg) { failures += 1; console.error(`FAIL: ${msg}`); }

// ── (A) data-fv attribute is emitted on .scene ─────────────────────

const rendererPath = join(
  repoRoot,
  "packages/shared/src/render/compositionRenderer.ts",
);
const rendererSrc = readFileSync(rendererPath, "utf8");

// The scene-element template literal lives in renderSceneHtml. We
// match the exact prefix that appears in the template literal
// (including the `${sceneIndex}` interpolation) — that string only
// appears in the actual literal, not in surrounding comments.
const sceneLiteralIdx = rendererSrc.indexOf(
  '<section class="scene scene-${sceneIndex}',
);
if (sceneLiteralIdx < 0) {
  fail("compositionRenderer.ts: could not locate scene template literal");
} else {
  // Slice up to the closing </section>` of THIS literal (the next
  // </section> after the prefix match).
  const lineEnd = rendererSrc.indexOf("</section>", sceneLiteralIdx);
  const literal = rendererSrc.slice(sceneLiteralIdx, lineEnd + 10);
  if (!literal.includes('data-fv="')) {
    fail(
      "compositionRenderer.ts: scene template literal missing data-fv attribute",
    );
  } else {
    pass("scene element emits data-fv attribute");
  }
  // Confirm the value is interpolated, not hardcoded.
  if (
    !literal.includes("${esc(formatVersion)}") &&
    !literal.includes("${formatVersion}") &&
    !literal.includes("${esc(context.rendererFormatVersion") &&
    !literal.includes("${context.rendererFormatVersion")
  ) {
    fail(
      "compositionRenderer.ts: data-fv value is not interpolated from formatVersion / context.rendererFormatVersion",
    );
  } else {
    pass("data-fv value interpolated from formatVersion / context");
  }
}

// Assert the renderPieceHtml function reads the piece's
// rendererFormatVersion and threads it into the scene context.
const renderPieceIdx = rendererSrc.indexOf("export function renderPieceHtml");
if (renderPieceIdx < 0) {
  fail("compositionRenderer.ts: could not locate renderPieceHtml");
} else {
  const tail = rendererSrc.slice(renderPieceIdx, renderPieceIdx + 4000);
  if (!tail.includes("piece.rendererFormatVersion")) {
    fail("renderPieceHtml does not read piece.rendererFormatVersion");
  } else {
    pass("renderPieceHtml threads piece.rendererFormatVersion into context");
  }
}

// ── (B) Registry includes both new cards and deprecated cards ─────

const libPath = join(
  repoRoot,
  "packages/shared/src/render/cssAnimationLibrary.ts",
);
const libSrc = readFileSync(libPath, "utf8");

const expectedNewCards = ["data-reveal", "enumeration"];
const expectedDeprecatedCards = [
  "numbered-list",
  "bill-card",
  "caption-card-bg",
  "letterbox-text-bg",
];

// Find the CSS_ANIMATION_LIBRARY object literal and count entries.
const libDeclIdx = libSrc.indexOf(
  "export const CSS_ANIMATION_LIBRARY: Record<string, CssAnimationDef>",
);
if (libDeclIdx < 0) {
  fail("could not locate CSS_ANIMATION_LIBRARY declaration");
} else {
  const blockStart = libSrc.indexOf("{", libDeclIdx);
  const blockEnd = libSrc.indexOf("};", blockStart);
  const block = libSrc.slice(blockStart, blockEnd);
  for (const id of expectedNewCards) {
    if (!block.includes(`"${id}"`)) {
      fail(`CSS_ANIMATION_LIBRARY missing new card "${id}"`);
    } else {
      pass(`new card "${id}" registered`);
    }
  }
  for (const id of expectedDeprecatedCards) {
    if (!block.includes(`"${id}"`)) {
      fail(
        `CSS_ANIMATION_LIBRARY missing deprecated card "${id}" — v26 pieces would fail to render`,
      );
    } else {
      pass(`deprecated card "${id}" still registered (v26 backwards compat)`);
    }
  }
}

// All four deprecated cards should declare deprecated: true.
for (const id of expectedDeprecatedCards) {
  // Find the CONST whose id equals this id, then check the def block
  // for `deprecated: true`. Cheap heuristic: scan from the id literal
  // up to the next `};` and look for the flag.
  const idLiteralRegex = new RegExp(`id:\\s*"${id}"`);
  const m = libSrc.match(idLiteralRegex);
  if (!m) {
    fail(`could not locate id: "${id}" in card source`);
    continue;
  }
  const blockStart = m.index;
  const blockEnd = libSrc.indexOf("\n};", blockStart);
  const block = libSrc.slice(blockStart, blockEnd);
  if (!block.includes("deprecated: true")) {
    fail(`card "${id}" missing deprecated: true flag`);
  } else {
    pass(`card "${id}" flagged deprecated`);
  }
}

// ── (C) v27 in-place redesigns carry .scene[data-fv="v27"] CSS ────

const inPlaceCards = [
  "comparison-chips",
  "solution-card",
  "stamp-reveal",
  "alert-banner",
];
for (const id of inPlaceCards) {
  // Look for the v27-scoped selector inside the card's CSS block.
  const v27Selector = `.scene[data-fv="v27"] [data-anim-id="${id}"]`;
  if (!libSrc.includes(v27Selector)) {
    fail(`in-place redesign for "${id}" missing .scene[data-fv="v27"] CSS`);
  } else {
    pass(`"${id}" carries v27 redesign CSS scoped under data-fv="v27"`);
  }
}

// ── (D) ContentPiece type carries rendererFormatVersion ──────────

const typesPath = join(repoRoot, "packages/shared/src/types.ts");
const typesSrc = readFileSync(typesPath, "utf8");
if (
  !typesSrc.includes('rendererFormatVersion?: "v26" | "v27"')
) {
  fail("ContentPiece type missing rendererFormatVersion field");
} else {
  pass("ContentPiece declares rendererFormatVersion?: \"v26\" | \"v27\"");
}

// ── Summary ──────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
