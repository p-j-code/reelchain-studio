// tests/v28_0yOvrInlineOpacityForce.smoke.mjs
//
// v0.28.0-y — Defensive .ovr inline-opacity force in
// forceAnimationStateAt. Fixes anchored cards (scenes 9, 10, 14,
// 15) being invisible in the user's exported MP4.
//
// THE PROBLEM:
//
//   The user's exported MP4 showed only master video on scenes 9
//   (HOLLOW sticker), 10 (WEIGHT VS LOOK infocard), 14 (HUID
//   stamp), and 15 (BIS CARE miniphone). The anchored cards
//   (`.ovr-sticker`, `.ovr-infocard`, `.ovr-stampimpr`,
//   `.ovr-miniphone`) were never visible in the export.
//
//   v0.28.0-y diagnostic confirmed that the canvas-fallback
//   renderers DO draw the cards at correct on-pane positions
//   when called with realistic props — so the bug is upstream of
//   the render call. Hypothesis: the export's html-to-image
//   rasterize path (which runs when stage isn't in taint mode) is
//   not honoring the `animationDelay + animationPlayState=paused`
//   freeze that `forceAnimationStateAt` writes onto each .ovr
//   element. The rasterized clone reads the base CSS opacity
//   (which is 0 for `.ovr`) instead of the keyframe-frozen value
//   (which would be 1 after the entrance window).
//
//   Scene 14's "text at top no styling" symptom is the same bug
//   expressing differently — the rasterizer drops both the
//   keyframe-applied opacity AND the keyframe-applied position
//   transform, so the .ovr falls back to inline-flow at the top
//   of its container.
//
// THE FIX:
//
//   In `forceAnimationStateAt`, after the existing animation-
//   delay/playState freeze pass, do a SECOND pass over `.ovr`
//   elements in the active scene. For each .ovr, look up its
//   captured first animation (the entrance), compute current
//   progress from `sceneElapsed - delaySec / durationSec`, and
//   set inline `style.opacity` directly:
//
//     - progress <= 0      → opacity 0 (pre-entrance)
//     - progress < duration → opacity = progress / duration
//                             (linear approximation of the
//                             cubic-bezier-eased keyframe ramp)
//     - progress >= duration → opacity 1 (forwards-filled)
//
//   Inline declarations are the most robust signal a rasterizer
//   can read — the cloned element's serialized style attribute
//   carries the value directly. Defensive: when the freeze works,
//   this writes the same value the keyframe would have produced
//   (no visual change). When the freeze fails, this forces the
//   right value.
//
// What this smoke pins:
//
//   1. deterministicExport.ts contains the v0.28.0-y .ovr
//      inline-opacity pass, with the right selector
//      (`.ovr`), the right progress math, and the right
//      inline-style write (`style.opacity`).
//   2. The pass sits AFTER the existing per-element freeze loop
//      (the ordering is load-bearing — the freeze runs first as
//      a "best effort" for paths that DO honor the animation,
//      and the inline opacity force is the defensive backstop).
//   3. The pass writes to `mutatedEls` so cleanup restores inline
//      opacity after export.
//   4. The opacity progress math, exercised in isolation, returns
//      0 / linear-ramp / 1 across the three time regions.
//   5. Version bumped to 0.28.0-y.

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

const exportSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts"),
  "utf8",
);
const pkgSrc = readFileSync(join(repoRoot, "package.json"), "utf8");

// ── 1. The .ovr selector + opacity-set lives in forceAnimationStateAt ──

{
  const fnStart = exportSrc.indexOf("function forceAnimationStateAt(");
  // Function ends at the next top-level closing `}` followed by a
  // function/declaration boundary. We scan for the next `function `
  // keyword as a heuristic upper bound.
  const nextFn = exportSrc.indexOf("\nfunction ", fnStart + 1);
  if (fnStart < 0 || nextFn < 0) {
    fail("forceAnimationStateAt function boundaries not found");
  } else {
    const block = exportSrc.slice(fnStart, nextFn);
    if (block.includes('querySelectorAll<HTMLElement>(".ovr")')) {
      pass(
        "forceAnimationStateAt: .ovr querySelectorAll selector present",
      );
    } else {
      fail("forceAnimationStateAt: missing .ovr querySelector");
    }
    if (block.includes("ovr.style.opacity = String(ovrOpacity)")) {
      pass("forceAnimationStateAt: writes inline opacity to .ovr");
    } else {
      fail(
        "forceAnimationStateAt: inline opacity write not found",
      );
    }
    // The progress math.
    if (
      block.includes("const progress = sceneElapsed - a.delaySec") &&
      block.includes("if (progress <= 0)") &&
      block.includes("if (progress >= a.durationSec)")
    ) {
      pass(
        "forceAnimationStateAt: progress math (delay/duration cases) present",
      );
    } else {
      fail(
        "forceAnimationStateAt: progress math missing one or more cases",
      );
    }
    if (block.includes("ovrOpacity = progress / a.durationSec")) {
      pass(
        "forceAnimationStateAt: linear-ramp expression for mid-entrance",
      );
    } else {
      fail("forceAnimationStateAt: linear ramp expression missing");
    }
    // The pass uses `original.animations[0]` — the FIRST captured
    // animation by convention is the entrance.
    if (block.includes("const a = original.animations[0]")) {
      pass(
        "forceAnimationStateAt: reads first animation (entrance by convention)",
      );
    } else {
      fail(
        "forceAnimationStateAt: missing first-animation read",
      );
    }
    // Mutated tracking — cleanup needs to know to restore inline
    // opacity post-export.
    if (
      block.includes("if (!mutatedEls.includes(ovr)) mutatedEls.push(ovr)")
    ) {
      pass(
        "forceAnimationStateAt: registers .ovr in mutatedEls for cleanup",
      );
    } else {
      fail(
        "forceAnimationStateAt: .ovr not registered in mutatedEls",
      );
    }
  }
}

// ── 2. Pass ordering: opacity force runs AFTER freeze ──────────

{
  const fnStart = exportSrc.indexOf("function forceAnimationStateAt(");
  const nextFn = exportSrc.indexOf("\nfunction ", fnStart + 1);
  const block = exportSrc.slice(fnStart, nextFn);
  // The freeze loop's signature: `el.style.animationDelay = tokens.join(", ")`
  const freezeIdx = block.indexOf(
    'el.style.animationDelay = tokens.join(", ")',
  );
  // The .ovr opacity write.
  const opacityIdx = block.indexOf("ovr.style.opacity = String(ovrOpacity)");
  if (freezeIdx > 0 && opacityIdx > 0 && opacityIdx > freezeIdx) {
    pass(
      "ordering: .ovr opacity force runs AFTER per-element animation freeze",
    );
  } else {
    fail(
      `ordering wrong: freezeIdx=${freezeIdx}, opacityIdx=${opacityIdx}`,
    );
  }
}

// ── 3. Math behavior in isolation ──────────────────────────────

// Re-implement the v0.28.0-y opacity calc and verify the 5
// boundary cases. This mirrors the implementation byte-for-byte
// so a future edit that reverses the comparison or off-by-ones
// gets caught here.
function computeOvrOpacity(sceneElapsed, delaySec, durationSec) {
  const progress = sceneElapsed - delaySec;
  if (progress <= 0) return 0;
  if (progress >= durationSec) return 1;
  return progress / durationSec;
}

{
  // Case A: pre-delay (sceneElapsed < delaySec) → opacity 0
  const o = computeOvrOpacity(0.1, 0.3, 0.6);
  if (o === 0) pass("math: pre-delay → opacity 0");
  else fail(`math: pre-delay expected 0, got ${o}`);
}
{
  // Case B: at delay boundary (progress = 0) → opacity 0
  const o = computeOvrOpacity(0.3, 0.3, 0.6);
  if (o === 0) pass("math: at delay boundary → opacity 0");
  else fail(`math: at delay boundary expected 0, got ${o}`);
}
{
  // Case C: mid-entrance (progress = 0.3 of 0.6) → 0.5
  const o = computeOvrOpacity(0.6, 0.3, 0.6);
  if (Math.abs(o - 0.5) < 1e-9) pass("math: mid-entrance (0.3/0.6) → 0.5");
  else fail(`math: mid-entrance expected 0.5, got ${o}`);
}
{
  // Case D: at duration end (progress = duration) → opacity 1
  const o = computeOvrOpacity(0.9, 0.3, 0.6);
  if (o === 1) pass("math: at duration end → opacity 1");
  else fail(`math: at duration end expected 1, got ${o}`);
}
{
  // Case E: well past entrance (forwards fill) → opacity 1
  const o = computeOvrOpacity(2.5, 0.3, 0.6);
  if (o === 1) pass("math: well past entrance → opacity 1 (forwards)");
  else fail(`math: post-entrance expected 1, got ${o}`);
}

// ── 4. Defends against missing originals ──────────────────────

{
  const fnStart = exportSrc.indexOf("function forceAnimationStateAt(");
  const nextFn = exportSrc.indexOf("\nfunction ", fnStart + 1);
  const block = exportSrc.slice(fnStart, nextFn);
  if (
    block.includes(
      "if (!original || original.animations.length === 0)",
    )
  ) {
    pass(
      "forceAnimationStateAt: skips .ovr without captured originals",
    );
  } else {
    fail(
      "forceAnimationStateAt: missing guard for .ovr without captured originals",
    );
  }
}

// ── 5. Version bumped ──────────────────────────────────────────

{
  const versionMatch = pkgSrc.match(/"version":\s*"(0\.28\.0-[a-z]|0\.28\.\d+|0\.29\.0-[a-z]|0\.29\.\d+|0\.[3-9]\d?\.\d+(?:-[a-z]+)?)"/);
  const verStr = versionMatch?.[1] ?? "";
  const letterPart = verStr.match(/^0\.28\.0-([a-z])$/)?.[1];
  const minorPart = verStr.match(/^0\.28\.(\d+)$/)?.[1];
  const newerPhase = /^0\.(29|[3-9]\d?)\./.test(verStr);
  // v0.28.1 (minor bump) accepted as "newer than any letter"; v0.28.0-X
  // accepted if X >= required letter.
  if (newerPhase || minorPart !== undefined || (letterPart && letterPart >= "y")) {
    const display = minorPart !== undefined ? `0.28.${minorPart}` : verStr;
    { const letter = letterPart || "minor-bump"; void letter; }
    pass(`version is ${newerPhase ? verStr : display} (>= y, later minor, or newer phase)`);
  } else {
    fail(
      `version expected 0.28.0-y or later (or 0.28.1+ / 0.29+); got ${versionMatch?.[0] ?? "(no match)"}`,
    );
  }
}

// ── Summary ────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
