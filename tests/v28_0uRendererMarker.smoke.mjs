// tests/v28_0uRendererMarker.smoke.mjs
//
// v0.28.0-u — Renderer-version marker for cache invalidation.
//
// THE PROBLEM v0.28.0-t exposed:
//
//   v0.28.0-t shipped CSS / composition fixes (rgba fallbacks
//   before color-mix, scoped stamp-reveal pane-transparent rule,
//   anchored_overlay pane-secondary transparency) that were
//   verified at every layer the smoke harness could see:
//     - source files contain the new lines  ✓
//     - tsc clean                            ✓
//     - renderPieceHtml output contains the new CSS  ✓
//     - all existing smokes pass             ✓
//
//   The user upgraded to v0.28.0-t and reported preview AND
//   export looked identical to v0.28.0-s. Reason: the cached
//   `assembledReel.html` on the user's piece was baked with
//   v0.28.0-s code; AssembleStep's auto-rebuild effect only
//   invalidates the cache under three conditions:
//     1. Cache is missing entirely
//     2. Player-script version marker is outdated
//        (v0.25.13's `hasCurrentPlayerScript` check)
//     3. A scene's `lastEditedAt` is newer than the cache's
//        `generatedAt`
//
//   None of these conditions fires for a pure CSS / renderer
//   change. The user's preview iframe and export pipeline both
//   read `piece.assembledReel.html` directly from the persisted
//   piece store, so they kept serving v0.28.0-s output forever.
//
// THE FIX (v0.28.0-u):
//
//   Mirror the v0.25.13 player-script-marker pattern for the
//   renderer/CSS layer. The renderer bakes
//   `<!--rcrenderer:vN-->` into its output immediately after
//   <head>; the auto-rebuild effect calls `hasCurrentRenderer-
//   Marker(cached.html)` and rebuilds when the marker is missing
//   or out of date. Bumping `RENDERER_VERSION` in the shared
//   package is sufficient to invalidate every existing cache the
//   next time the user opens AssembleStep.
//
// What this smoke pins:
//
//   1. RENDERER_VERSION is exported as a number.
//   2. hasCurrentRendererMarker is exported as a function.
//   3. renderPieceHtml output contains the marker for the
//      current RENDERER_VERSION.
//   4. hasCurrentRendererMarker correctly identifies (a) HTML
//      with the current marker, (b) HTML with an older marker,
//      (c) HTML with no marker at all (legacy v0.28.0-s
//      output), (d) null/undefined inputs.
//   5. AssembleStep.tsx imports hasCurrentRendererMarker and
//      calls it in the auto-rebuild effect (so a future edit
//      that drops the call gets caught here).
//   6. The shared index.ts re-exports both symbols so consumers
//      can import them from "@reelchain/shared".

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

// ── 1. RENDERER_VERSION + hasCurrentRendererMarker exported ─────

const renderer = await import(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts")
);
const { RENDERER_VERSION, hasCurrentRendererMarker, renderPieceHtml } =
  renderer;

if (typeof RENDERER_VERSION === "number" && RENDERER_VERSION >= 1) {
  pass(
    `RENDERER_VERSION exported as number >= 1 (got ${RENDERER_VERSION})`,
  );
} else {
  fail(
    `RENDERER_VERSION expected number >= 1; got ${typeof RENDERER_VERSION} = ${RENDERER_VERSION}`,
  );
}

if (typeof hasCurrentRendererMarker === "function") {
  pass("hasCurrentRendererMarker exported as function");
} else {
  fail(
    `hasCurrentRendererMarker expected function; got ${typeof hasCurrentRendererMarker}`,
  );
}

// ── 2. Marker is baked into renderer output ─────────────────────

const piece = {
  id: "marker-test",
  rendererFormatVersion: "v28",
  storyboard: {
    scenes: [
      {
        id: "s1",
        composition: "solo",
        primary: {
          kind: "css_animation",
          cssAnimationId: "stamp-reveal",
          cssAnimationProps: { text: "MARKER" },
        },
        durationSec: 2,
        mood: "poster",
      },
    ],
  },
};

const ctx = {
  assetUrls: {},
  masterVideoUrl: "./footage.mp4",
  rendererFormatVersion: "v28",
  theme: {
    id: "gold-on-ink",
    name: "Gold on Ink",
    ink: "#0a0a0a",
    bone: "#faf7f0",
    accent: "#e8b41b",
    accentDeep: "#b8860b",
    accentGlow: "#ffd96b",
    captionText: "#0a0a0a",
    captionBg: "#faf7f0",
  },
  style: {
    id: "brutalist",
    displayFont: "Anton",
    bodyFont: "Manrope",
    monoFont: "JetBrains Mono",
    serifFont: "Fraunces",
  },
};

const html = renderPieceHtml(piece, ctx);
const expectedMarker = `<!--rcrenderer:v${RENDERER_VERSION}-->`;

assertContains(
  "renderer output contains the current marker",
  html,
  expectedMarker,
);

// Marker should be near <head>, not buried somewhere weird —
// a parser optimisation but also a sanity check the bake order
// stayed correct.
{
  const headIdx = html.indexOf("<head>");
  const markerIdx = html.indexOf(expectedMarker);
  const titleIdx = html.indexOf("<title>");
  if (headIdx < markerIdx && markerIdx < titleIdx) {
    pass("marker positioned between <head> and <title> (early in document)");
  } else {
    fail(
      `marker position wrong: <head>=${headIdx}, marker=${markerIdx}, <title>=${titleIdx}`,
    );
  }
}

// ── 3. hasCurrentRendererMarker behavior ────────────────────────

if (hasCurrentRendererMarker(html) === true) {
  pass("hasCurrentRendererMarker(currentRenderOutput) === true");
} else {
  fail("hasCurrentRendererMarker(currentRenderOutput) should be true");
}

// Older marker (simulating cache from before this version bump).
const olderMarker = `<!--rcrenderer:v${RENDERER_VERSION - 1}-->`;
const olderHtml = html.replace(expectedMarker, olderMarker);
if (hasCurrentRendererMarker(olderHtml) === false) {
  pass(
    `hasCurrentRendererMarker(htmlWithMarkerVersion=${RENDERER_VERSION - 1}) === false`,
  );
} else {
  fail(
    `hasCurrentRendererMarker(htmlWithMarkerVersion=${RENDERER_VERSION - 1}) should be false`,
  );
}

// No marker at all (simulating v0.28.0-s and earlier output).
const legacyHtml = html.replace(expectedMarker, "");
if (hasCurrentRendererMarker(legacyHtml) === false) {
  pass("hasCurrentRendererMarker(htmlWithoutAnyMarker) === false");
} else {
  fail("hasCurrentRendererMarker(htmlWithoutAnyMarker) should be false");
}

// Tolerant of null / undefined — callers pass piece.assembledReel?.html.
if (hasCurrentRendererMarker(null) === false) {
  pass("hasCurrentRendererMarker(null) === false");
} else {
  fail("hasCurrentRendererMarker(null) should be false");
}
if (hasCurrentRendererMarker(undefined) === false) {
  pass("hasCurrentRendererMarker(undefined) === false");
} else {
  fail("hasCurrentRendererMarker(undefined) should be false");
}
if (hasCurrentRendererMarker("") === false) {
  pass("hasCurrentRendererMarker('') === false");
} else {
  fail("hasCurrentRendererMarker('') should be false");
}

// ── 4. Shared index re-export ───────────────────────────────────

const sharedIndex = readFileSync(
  join(repoRoot, "packages/shared/src/index.ts"),
  "utf8",
);
assertContains(
  "shared/index.ts re-exports RENDERER_VERSION",
  sharedIndex,
  "RENDERER_VERSION,",
);
assertContains(
  "shared/index.ts re-exports hasCurrentRendererMarker",
  sharedIndex,
  "hasCurrentRendererMarker,",
);

// ── 5. AssembleStep wires the check into auto-rebuild ───────────

const assembleStep = readFileSync(
  join(repoRoot, "apps/web/src/steps/assemble/hooks/useBakedReelHtml.ts"),
  "utf8",
);

assertContains(
  "AssembleStep.tsx imports hasCurrentRendererMarker",
  assembleStep,
  "hasCurrentRendererMarker",
);

// The auto-rebuild effect must call hasCurrentRendererMarker and
// rebuild when it returns false. Check by looking for the
// idiomatic guard form alongside the existing player-script guard.
{
  const playerGuardIdx = assembleStep.indexOf(
    "if (!hasCurrentPlayerScript(cached.html)) {",
  );
  const rendererGuardIdx = assembleStep.indexOf(
    "if (!hasCurrentRendererMarker(cached.html)) {",
  );
  if (
    playerGuardIdx > 0 &&
    rendererGuardIdx > 0 &&
    rendererGuardIdx > playerGuardIdx
  ) {
    pass(
      "AssembleStep.tsx auto-rebuild effect: renderer-marker guard sits alongside the player-script guard",
    );
  } else {
    fail(
      `AssembleStep.tsx auto-rebuild effect: guard placement wrong (player=${playerGuardIdx}, renderer=${rendererGuardIdx})`,
    );
  }
  // And the body of the renderer-marker guard calls
  // rebuildAssembledReel like the player-script guard does. Look
  // for the function call within the next ~150 chars.
  if (rendererGuardIdx > 0) {
    const guardBlock = assembleStep.slice(
      rendererGuardIdx,
      rendererGuardIdx + 200,
    );
    if (guardBlock.includes("rebuildAssembledReel()")) {
      pass(
        "AssembleStep.tsx auto-rebuild effect: renderer-marker guard body calls rebuildAssembledReel()",
      );
    } else {
      fail(
        "AssembleStep.tsx auto-rebuild effect: renderer-marker guard body MISSING rebuildAssembledReel() call",
      );
    }
  }
}

// ── 6. Integration: render then reverse-check ──────────────────

// The most important end-to-end assertion: when v0.28.0-t fixes
// (rgba fallbacks, scoped pane-transparent, anchored_overlay
// transparency) are present in the renderer output, the marker
// is also present. So if a user has the marker, they have the
// fixes — the marker IS the cache-validity signal.
{
  const v28PieceWithFixes = {
    id: "fixes-test",
    rendererFormatVersion: "v28",
    storyboard: {
      scenes: [
        {
          id: "s1",
          composition: "solo",
          primary: {
            kind: "css_animation",
            cssAnimationId: "stamp-reveal",
            cssAnimationProps: { text: "POST" },
          },
          durationSec: 2,
          mood: "poster",
        },
        {
          id: "s2",
          composition: "anchored_overlay",
          primary: { kind: "master_video" },
          secondary: {
            kind: "css_animation",
            cssAnimationId: "anchored_sticker",
            cssAnimationProps: { text: "HOLLOW", sub: "CHAIN" },
          },
          durationSec: 2,
        },
      ],
    },
  };
  const rendered = renderPieceHtml(v28PieceWithFixes, ctx);
  const hasMarker = hasCurrentRendererMarker(rendered);
  const hasGoldRgba = rendered.includes("rgba(232, 180, 27, 0.8)");
  const hasScopedSelector = rendered.includes(
    '.pane[data-anim-id="stamp-reveal"][data-look="poster"]',
  );
  const hasAnchoredTransparent = rendered.includes(
    '.scene[data-composition="anchored_overlay"] .pane-secondary {',
  );
  if (hasMarker && hasGoldRgba && hasScopedSelector && hasAnchoredTransparent) {
    pass(
      "integration: marker + all v0.28.0-t fixes co-present in renderer output",
    );
  } else {
    fail(
      `integration: marker=${hasMarker}, goldRgba=${hasGoldRgba}, scopedSelector=${hasScopedSelector}, anchoredTransparent=${hasAnchoredTransparent}`,
    );
  }
}

// ── Summary ────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
