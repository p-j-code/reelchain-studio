// tests/v28_0zOvrInlinePositionForce.smoke.mjs
//
// v0.28.0-z — Defensive .ovr inline-position force in
// forceAnimationStateAt. Builds on v0.28.0-y's opacity force —
// same .ovr pass, but also writes position/top/left/transform
// inline so they survive html-to-image's clone-to-rasterize
// pipeline.
//
// THE PROBLEM:
//
//   Scene 14 (HUID stamp) reported as "text at top no styling"
//   in the user's exported MP4 — the unstyled `<small>BIS
//   CERTIFIED</small>` and `<div class="stamp-text">HUID</div>`
//   rendered at the top-left of the pane in document order
//   instead of at the hand anchor (50% / 70%).
//
//   v0.28.0-y forced inline opacity, which addresses cards being
//   silently invisible. But scene 14's symptom is different —
//   the text IS visible, just at the wrong position. That points
//   to the rasterize dropping the .ovr's base CSS layout
//   entirely:
//
//     .ovr {
//       position: absolute;
//       top: var(--hand-y, 70%);
//       left: var(--hand-x, 50%);
//       transform: translate(-50%, -50%);
//       z-index: 6;
//       opacity: 0;
//     }
//
//   When position: absolute + top/left are gone, the .ovr falls
//   to flow layout and renders at top-left of its container —
//   exactly the user's symptom.
//
// THE FIX:
//
//   In `forceAnimationStateAt`'s .ovr pass (introduced by
//   v0.28.0-y), additionally write inline position / top / left
//   / transform on each .ovr:
//
//     ovr.style.position = "absolute";
//     ovr.style.top = handYRaw;     // e.g. "70%"
//     ovr.style.left = handXRaw;    // e.g. "50%"
//     ovr.style.transform = "translate(-50%, -50%)";
//
//   `handXRaw` and `handYRaw` come from the .scene root's inline
//   --hand-x / --hand-y custom properties (with "50%" / "70%"
//   defaults matching the .ovr base CSS fallbacks). These are
//   read once per scene at the top of the .ovr pass.
//
//   Cleanup is scoped: the existing cleanup loop runs `el.style
//   .position = ""` etc. ONLY for elements that match `.ovr`
//   (via classList), so non-.ovr elements in animMutatedEls
//   (caught by the per-element freeze loop) keep any intentional
//   inline transforms they had.
//
// What this smoke pins:
//
//   1. forceAnimationStateAt reads --hand-x / --hand-y from the
//      scene root with "50%" / "70%" defaults.
//   2. The .ovr pass writes inline position / top / left /
//      transform.
//   3. The transform is the BASE keyframe ("translate(-50%,
//      -50%)") not a card-specific keyframe end-state. Cards
//      whose entrance keyframe settles to non-base transform
//      (ovr-stamp settles at translate(-50%, -50%) rotate(-3deg)
//      scale(1)) lose their final rotate/scale offset — small
//      visual loss, acceptable trade-off for visibility.
//   4. The cleanup loop scopes the position/top/left/transform
//      reset to .ovr elements (via classList.contains("ovr")).
//   5. Version bumped to 0.28.0-z.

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

const exportSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts"),
  "utf8",
);
const pkgSrc = readFileSync(join(repoRoot, "package.json"), "utf8");

// ── 1. forceAnimationStateAt: --hand-x / --hand-y read with defaults

{
  const fnStart = exportSrc.indexOf("function forceAnimationStateAt(");
  const nextFn = exportSrc.indexOf("\nfunction ", fnStart + 1);
  if (fnStart < 0 || nextFn < 0) {
    fail("forceAnimationStateAt boundaries not found");
  } else {
    const block = exportSrc.slice(fnStart, nextFn);
    if (
      block.includes('sceneStyle.getPropertyValue("--hand-x")') &&
      block.includes('sceneStyle.getPropertyValue("--hand-y")')
    ) {
      pass(
        "forceAnimationStateAt: reads --hand-x / --hand-y from scene style",
      );
    } else {
      fail(
        "forceAnimationStateAt: missing --hand-x / --hand-y read",
      );
    }
    if (
      block.includes('|| "50%"') &&
      block.includes('|| "70%"')
    ) {
      pass(
        "forceAnimationStateAt: 50% / 70% defaults match .ovr base CSS fallbacks",
      );
    } else {
      fail(
        "forceAnimationStateAt: missing 50% / 70% defaults",
      );
    }
    // The reads happen ONCE per scene (outside the .ovr loop).
    const handXIdx = block.indexOf('sceneStyle.getPropertyValue("--hand-x")');
    const ovrLoopIdx = block.indexOf(
      'sceneEl.querySelectorAll<HTMLElement>(".ovr")',
    );
    if (handXIdx > 0 && ovrLoopIdx > 0 && handXIdx < ovrLoopIdx) {
      pass(
        "forceAnimationStateAt: hand-x / hand-y read OUTSIDE the .ovr loop (once per scene)",
      );
    } else {
      fail(
        `forceAnimationStateAt: hand-x read placement wrong (handX@${handXIdx}, ovrLoop@${ovrLoopIdx})`,
      );
    }
  }
}

// ── 2. .ovr pass writes position / top / left / transform ──────

{
  const fnStart = exportSrc.indexOf("function forceAnimationStateAt(");
  const nextFn = exportSrc.indexOf("\nfunction ", fnStart + 1);
  const block = exportSrc.slice(fnStart, nextFn);
  if (block.includes('ovr.style.position = "absolute"')) {
    pass(".ovr pass writes inline position: absolute");
  } else {
    fail(".ovr pass missing inline position write");
  }
  if (block.includes("ovr.style.top = handYRaw")) {
    pass(".ovr pass writes inline top from handYRaw");
  } else {
    fail(".ovr pass missing inline top write");
  }
  if (block.includes("ovr.style.left = handXRaw")) {
    pass(".ovr pass writes inline left from handXRaw");
  } else {
    fail(".ovr pass missing inline left write");
  }
  if (block.includes('ovr.style.transform = "translate(-50%, -50%)"')) {
    pass(".ovr pass writes inline transform: translate(-50%, -50%)");
  } else {
    fail(".ovr pass missing inline transform write");
  }
  // The opacity write from v0.28.0-y must still be present (regression
  // guard — v0.28.0-z is additive on top of v0.28.0-y).
  if (block.includes("ovr.style.opacity = String(ovrOpacity)")) {
    pass(".ovr pass still writes inline opacity (v0.28.0-y regression guard)");
  } else {
    fail(".ovr pass: v0.28.0-y inline opacity write was removed");
  }
}

// ── 3. Cleanup loop scopes position/top/left/transform to .ovr ─

{
  const cleanupBlockStart = exportSrc.indexOf("for (const el of animMutatedEls)");
  if (cleanupBlockStart < 0) {
    fail("cleanup loop not found");
  } else {
    // Scan up to the end of the for loop body.
    const cleanupBlock = exportSrc.slice(
      cleanupBlockStart,
      cleanupBlockStart + 2000,
    );
    if (cleanupBlock.includes('el.classList.contains("ovr")')) {
      pass(
        "cleanup loop: scopes position cleanup to .ovr (classList check)",
      );
    } else {
      fail(
        "cleanup loop: missing .ovr classList scope guard",
      );
    }
    if (
      cleanupBlock.includes('el.style.position = ""') &&
      cleanupBlock.includes('el.style.top = ""') &&
      cleanupBlock.includes('el.style.left = ""') &&
      cleanupBlock.includes('el.style.transform = ""')
    ) {
      pass(
        "cleanup loop: clears position / top / left / transform on .ovr",
      );
    } else {
      fail(
        "cleanup loop: missing one or more position-related resets",
      );
    }
    // Existing cleanup of opacity / animationDelay / animationPlayState
    // must still be there (regression guard).
    if (
      cleanupBlock.includes('el.style.animationDelay = ""') &&
      cleanupBlock.includes('el.style.animationPlayState = ""') &&
      cleanupBlock.includes('el.style.opacity = ""')
    ) {
      pass(
        "cleanup loop: still clears animation-delay / animation-play-state / opacity (regression)",
      );
    } else {
      fail(
        "cleanup loop: missing one or more pre-v0.28.0-z clears",
      );
    }
  }
}

// ── 4. Default-handling logic for missing --hand-* properties ──

// Re-implement the v0.28.0-z handXRaw / handYRaw resolution so we
// can test the "no scene inline style" fallback case.
function resolveHandRaw(scenePropertyValue, fallback) {
  return scenePropertyValue.trim() || fallback;
}

{
  // Case A: scene declares --hand-x: 50% (typical)
  const v = resolveHandRaw(" 50% ", "50%");
  if (v === "50%") pass("default: explicit --hand-x: 50% trims to 50%");
  else fail(`default: expected '50%', got '${v}'`);
}
{
  // Case B: scene declares no --hand-x (returns "" from getPropertyValue)
  const v = resolveHandRaw("", "50%");
  if (v === "50%") pass("default: missing --hand-x falls to 50% default");
  else fail(`default: expected fallback '50%', got '${v}'`);
}
{
  // Case C: scene declares --hand-y: 65% (non-default)
  const v = resolveHandRaw("65%", "70%");
  if (v === "65%") pass("default: explicit --hand-y: 65% wins over fallback");
  else fail(`default: expected '65%', got '${v}'`);
}
{
  // Case D: scene declares whitespace-only --hand-y (treat as missing)
  const v = resolveHandRaw("   ", "70%");
  if (v === "70%")
    pass("default: whitespace-only --hand-y falls to 70% default");
  else fail(`default: expected fallback '70%', got '${v}'`);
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
  if (newerPhase || minorPart !== undefined || (letterPart && letterPart >= "z")) {
    const display = minorPart !== undefined ? `0.28.${minorPart}` : verStr;
    { const letter = letterPart || "minor-bump"; void letter; }
    pass(`version is ${newerPhase ? verStr : display} (>= z, later minor, or newer phase)`);
  } else {
    fail(
      `version expected 0.28.0-z or later (or 0.28.1+ / 0.29+); got ${versionMatch?.[0] ?? "(no match)"}`,
    );
  }
}

// ── Summary ────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
