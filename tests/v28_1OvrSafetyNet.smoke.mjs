// tests/v28_1OvrSafetyNet.smoke.mjs
//
// v0.28.1 — Defensive ovr-safety-net animation.
//
// THE PROBLEM:
//
//   Even after v0.28.0-w (canvas-fallback paint), v0.28.0-x
//   (data-reveal centering), v0.28.0-y (export inline opacity),
//   and v0.28.0-z (export inline position) all landed, the user
//   reported scenes 9 (HOLLOW sticker), 10 (WEIGHT VS LOOK
//   infocard), and 15 (BIS CARE miniphone) STILL invisible —
//   in BOTH preview and export. Scene 14 (HUID stamp) renders
//   correctly.
//
//   v0.28.0-y and -z only run during EXPORT (inside
//   forceAnimationStateAt), so they can't fix a preview-side
//   bug. Static analysis of the .ovr base CSS, the per-card
//   visual rules, and the per-card animation rules found the
//   four anchored cards (sticker, stamp, infocard, miniphone)
//   declared equivalently — yet only stamp renders.
//
//   Without browser-side devtools data we can't pin the actual
//   cause. v0.28.1 ships a defensive backstop.
//
// THE FIX:
//
//   Add a global @keyframes ovr-safety-net { to { opacity: 1; } }
//   keyframe to baseStyles.ts. Extend each per-card animation
//   declaration in cssAnimationLibrary.ts to include this
//   keyframe as a SECOND animation in the animation list:
//
//     animation:
//       <entrance> 0.5-0.7s <ease> 0.3s forwards,
//       ovr-safety-net 0.1s linear 2s forwards;
//
//   Mechanics: the per-card entrance owns opacity AND transform
//   during the 0.3-1.0s entrance window. At 2s, ovr-safety-net
//   starts. CSS spec: when two animations target the same
//   property, the LATER one in the animation list wins.
//   ovr-safety-net is declared LAST, so its opacity:1 wins from
//   2s onward. ovr-safety-net does NOT touch transform —
//   leaving the entrance keyframe's settled transform intact
//   (e.g. stamp's translate(-50%, -50%) rotate(-3deg) scale(1)).
//
//   When the entrance worked, ovr-safety-net writes opacity:1
//   over an already-1 opacity → no visible change. When the
//   entrance didn't work, ovr-safety-net forces opacity:1 →
//   card becomes visible.
//
//   RENDERER_VERSION bumped 2 → 3 to invalidate cached
//   assembledReel.html (which contains the old animation
//   strings without the safety-net suffix).
//
// What this smoke pins:
//
//   1. baseStyles contains the ovr-safety-net @keyframes that
//      ramps opacity to 1.
//   2. Each anchored card variant's animation declaration
//      includes ", ovr-safety-net 0.1s linear 2s forwards"
//      AT THE END of its animation list (order matters — last
//      wins for shared properties).
//   3. ovr-safety-net keyframe ONLY targets opacity (NOT
//      transform). Critical for stamp's -3deg settled rotation
//      not getting clobbered.
//   4. RENDERER_VERSION bumped to 3 (so cached reel HTML is
//      invalidated and re-rendered with the new animation
//      strings).
//   5. Version bumped to 0.28.1.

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

const baseStylesSrc = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);
const libSrc = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const rendererSrc = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const pkgSrc = readFileSync(join(repoRoot, "package.json"), "utf8");

// ── 1. ovr-safety-net keyframe in baseStyles ───────────────────

if (baseStylesSrc.includes("@keyframes ovr-safety-net")) {
  pass("baseStyles: @keyframes ovr-safety-net present");
} else {
  fail("baseStyles: missing @keyframes ovr-safety-net");
}

// Verify the keyframe ONLY sets opacity (not transform). Critical
// for not clobbering stamp's settled rotation.
{
  const idx = baseStylesSrc.indexOf("@keyframes ovr-safety-net");
  if (idx < 0) {
    fail("baseStyles: ovr-safety-net keyframe lookup failed");
  } else {
    const closeIdx = baseStylesSrc.indexOf("}", baseStylesSrc.indexOf("{", idx) + 1);
    const block = baseStylesSrc.slice(idx, closeIdx + 1);
    if (block.includes("opacity")) {
      pass("ovr-safety-net keyframe sets opacity");
    } else {
      fail("ovr-safety-net keyframe missing opacity setter");
    }
    if (!block.includes("transform")) {
      pass(
        "ovr-safety-net keyframe does NOT set transform (preserves stamp settled rotation)",
      );
    } else {
      fail(
        "ovr-safety-net keyframe sets transform — would clobber per-card end transforms",
      );
    }
  }
}

// ── 2. Each anchored card has safety-net in its animation list ─

const cards = [
  { name: "statbadge", entrance: "ovr-drop 0.7s cubic-bezier(0.25,1.5,0.5,1) 0.3s forwards" },
  { name: "sticker", entrance: "ovr-pop 0.6s cubic-bezier(0.25,1.8,0.4,1) 0.3s forwards" },
  { name: "stampimpr", entrance: "ovr-stamp 0.5s cubic-bezier(0.25,1.8,0.5,1) 0.3s forwards" },
  { name: "infocard", entrance: "ovr-pop 0.6s cubic-bezier(0.25,1.7,0.4,1) 0.3s forwards" },
  { name: "polaroid", entrance: "ovr-mat 0.7s cubic-bezier(0.5,0.5,0.5,1) 0.3s forwards" },
  { name: "miniphone", entrance: "ovr-slideUp 0.7s cubic-bezier(0.25,1.5,0.5,1) 0.3s forwards" },
  { name: "scroll", entrance: "ovr-unfold 0.7s cubic-bezier(0.25,1.3,0.5,1) 0.3s forwards" },
];

for (const card of cards) {
  // Each card has a UNIQUE full entrance shorthand (timing function
  // + duration + delay differ per card). Searching for the full
  // prefix avoids matching anything in comments.
  const safetyPattern = "ovr-safety-net 0.1s linear 2s forwards";
  const fullDecl = `animation: ${card.entrance}, ${safetyPattern};`;
  if (libSrc.includes(fullDecl)) {
    pass(`${card.name}: animation list ends with safety-net suffix`);
  } else {
    // Check if entrance is at least present (without safety-net suffix)
    // for diagnostic clarity in failure case.
    const partialFound = libSrc.includes(`animation: ${card.entrance}`);
    fail(
      `${card.name}: full animation declaration "${fullDecl}" not found (entrance present: ${partialFound})`,
    );
  }
}

// ── 3. Coinstack is exempt (its wrapper sets opacity: 1 directly) ──

// .ovr-coinstack { opacity: 1; } at line ~3061 — never relies on
// an entrance animation for visibility, so doesn't need the safety
// net. Verify the wrapper rule is unchanged.
if (libSrc.includes(".ovr-coinstack { opacity: 1; }")) {
  pass(
    "coinstack: wrapper opacity:1 unchanged (already always-visible, no safety-net needed)",
  );
} else {
  fail("coinstack: wrapper rule .ovr-coinstack { opacity: 1; } not found");
}

// ── 4. RENDERER_VERSION bumped to 3 ────────────────────────────

{
  const match = rendererSrc.match(/export const RENDERER_VERSION = (\d+);/);
  const ver = match ? parseInt(match[1], 10) : 0;
  if (ver >= 3) {
    pass(
      `RENDERER_VERSION is ${ver} (>= 3, invalidates cached reel HTML)`,
    );
  } else {
    fail(
      `RENDERER_VERSION expected >= 3 to invalidate cached reel HTML, got ${match?.[0] ?? "(no match)"}`,
    );
  }
}

// ── 5. Version bumped to 0.28.1 ────────────────────────────────

{
  // v0.29.0a: regex widened to also accept 0.29+ phases. The contract
  // being guarded is "version moved past 0.28.0-letter into 0.28.N
  // minor-bump or beyond"; 0.29.0-a (and any later phase) trivially
  // satisfies "moved past".
  const match = pkgSrc.match(/"version":\s*"(0\.28\.\d+|0\.29\.\d+|0\.29\.0-[a-z]+|0\.[3-9]\d?\.\d+(?:-[a-z]+)?)"/);
  if (match) {
    pass(`version is ${match[1]} (minor bump or later phase, post-letter-suffix)`);
  } else {
    fail(
      `version expected 0.28.N or later phase (0.29+); got ${pkgSrc.match(/"version":\s*"[^"]*"/)?.[0] ?? "(no match)"}`,
    );
  }
}

// ── Summary ────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
