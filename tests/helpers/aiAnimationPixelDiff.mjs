// tests/helpers/aiAnimationPixelDiff.mjs
//
// v0.32 Phase A5 — Pixel-diff helper.
//
// Pure function: takes two PNG paths, returns { totalPixels,
// diffPixels, ratio }. Writes a diff PNG that highlights the
// differing pixels (red on transparent), useful for failed-test
// triage.
//
// The two thresholds layered here are deliberate:
//
//   - per-pixel: `threshold: 0.1` inside pixelmatch. Pixels whose
//     RGBA distance is below 0.1 (normalized 0..1) count as
//     "same". Absorbs JPEG-ish color quantisation noise. The
//     pixelmatch README's "anti-aliasing detection" is enabled
//     via `includeAA: false` — which is the documented way to
//     IGNORE AA mismatches (counter-intuitive naming: `includeAA`
//     means "include AA pixels in the diff count"; setting it
//     false means "don't count AA pixels as differing").
//
//   - whole-image: enforced by the caller. The smoke gates at
//     `ratio < 0.005` (0.5% of pixels). This absorbs the small
//     number of legitimately-different pixels (subpixel font
//     edges on transformed text, etc).
//
// Per Phase A5 anti-patterns, neither threshold gets loosened
// in this file. If a test fails on the 0.5% gate, the right
// response is to classify (preview-side bug, worker-side bug, or
// harness flakiness) and surface — not to widen the gate.
//
// Filename note: dev-prompt brief named this aiAnimationPixelDiff.ts,
// but the tree convention is .mjs (see aiAnimationGeneration.smoke.mjs
// header for the same rationale). The 100+ existing smokes use
// .mjs and run under the same `tsx tests/<file>.smoke.mjs` runner.

import fs from "node:fs";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";

/**
 * Compare two PNGs pixel-by-pixel.
 *
 * @param {object} opts
 * @param {string} opts.pathA  First PNG.
 * @param {string} opts.pathB  Second PNG.
 * @param {string} opts.diffPath  Where to write the diff PNG.
 * @returns {{ totalPixels: number, diffPixels: number, ratio: number }}
 *
 * Throws if the two PNGs have different dimensions — that's a
 * setup bug (different viewports, different scales) the caller
 * needs to fix, not silently absorb.
 */
export function pixelDiff({ pathA, pathB, diffPath }) {
  const imgA = PNG.sync.read(fs.readFileSync(pathA));
  const imgB = PNG.sync.read(fs.readFileSync(pathB));
  if (imgA.width !== imgB.width || imgA.height !== imgB.height) {
    throw new Error(
      `pixelDiff: size mismatch — ${imgA.width}x${imgA.height} (A) vs ${imgB.width}x${imgB.height} (B). ` +
        `This is a harness setup bug (different viewport, scale, or extracted-frame size). ` +
        `Both images must match the worker's 1080x1920 output.`,
    );
  }
  const diff = new PNG({ width: imgA.width, height: imgA.height });
  const diffPixels = pixelmatch(
    imgA.data,
    imgB.data,
    diff.data,
    imgA.width,
    imgA.height,
    {
      // Per-pixel color-distance gate (0..1 normalised). 0.1 absorbs
      // JPEG-ish color quantisation; raising it would mask real
      // visual differences.
      threshold: 0.1,
      // `includeAA: false` means "DO NOT count anti-aliasing
      // differences as diffs" — pixelmatch detects AA via the
      // adaptive Manhattan-distance heuristic from the README.
      // Subpixel font edges on transformed text routinely produce
      // ~thousands of AA pixels even when the image is identical
      // to the human eye; this flag suppresses that noise.
      includeAA: false,
    },
  );
  fs.writeFileSync(diffPath, PNG.sync.write(diff));
  return {
    totalPixels: imgA.width * imgA.height,
    diffPixels,
    ratio: diffPixels / (imgA.width * imgA.height),
  };
}
