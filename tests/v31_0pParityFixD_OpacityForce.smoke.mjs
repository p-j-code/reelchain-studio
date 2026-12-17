#!/usr/bin/env node
// v0.31.0p-parity-fix-D — Smoke test for generalized inline-opacity force.
//
// Static-analysis verification that the fix-D changes in
// `apps/web/src/lib/deterministicExport.ts` are in place. The export
// pipeline can't be exercised in a Node smoke (it needs an iframe + a
// real browser compositor); these assertions verify the SHAPE of the
// edits so a future refactor that accidentally removes them is caught
// before the next release.
//
// What this covers:
//   1. KEYFRAMES_ANIMATING_OPACITY set is declared and contains the
//      expected v29 opacity-animating keyframe names.
//   2. The set DOES NOT contain known non-opacity keyframes
//      (shimmer, draw, barReveal, strikeThrough, leader-pulse) —
//      adding them by mistake would corrupt those animations.
//   3. The generalized force loop iterates `originals` (the Map
//      argument to `forceAnimationStateAt`), filters by the
//      keyframe-name set, and writes inline opacity.
//   4. The loop's per-element scene-elapsed derivation is present
//      (climbs to `[class*="scene-"]`, finds matching `scenesMeta`
//      entry, computes `tSec - elSm.startSec`).
//   5. The v0.28.0-y `.ovr`-scoped position force is PRESERVED
//      after the fix-D pass — the spec is explicit that the
//      position force stays narrow to `.ovr`.
//   6. The export cleanup pass already clears inline opacity for
//      every element in animMutatedEls (no per-fix-D cleanup
//      needed, but we verify the cleanup still exists).
//   7. The fix DELIBERATELY does NOT include the stampSlam
//      transform branch the spec originally called for — the
//      reasoning is documented inline. This assertion guards
//      against a future "well-meaning fix" re-adding the wrong
//      arithmetic.
//
// Exit code: 0 on success, 1 on any failure. Each failure prints
// the file path, the failing assertion, and a short diagnosis.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const DET_EXPORT = path.join(
  ROOT,
  "apps",
  "web",
  "src",
  "lib",
  "deterministicExport.ts",
);

let failures = 0;
function check(name, predicate, diagnose = "") {
  let pass = false;
  try {
    pass = !!predicate();
  } catch (err) {
    pass = false;
    diagnose = `${diagnose}\n    threw: ${err && err.message}`;
  }
  const status = pass ? "PASS" : "FAIL";
  console.log(`  [${status}] ${name}`);
  if (!pass) {
    failures += 1;
    if (diagnose) console.log(`         ${diagnose}`);
  }
}

console.log(
  "── v0.31.0p-parity-fix-D smoke: generalized opacity force ──",
);
console.log(`  file: ${path.relative(ROOT, DET_EXPORT)}`);

if (!fs.existsSync(DET_EXPORT)) {
  console.log(`  [FAIL] deterministicExport.ts not found at ${DET_EXPORT}`);
  process.exit(1);
}

const src = fs.readFileSync(DET_EXPORT, "utf8");

// ── Section 1: KEYFRAMES_ANIMATING_OPACITY shape ──────────────────

check(
  "KEYFRAMES_ANIMATING_OPACITY constant is declared",
  () => /const KEYFRAMES_ANIMATING_OPACITY\s*:\s*ReadonlySet<string>\s*=\s*new Set\(/.test(src),
  "Expected: const KEYFRAMES_ANIMATING_OPACITY: ReadonlySet<string> = new Set([...]) declared at module scope before forceAnimationStateAt.",
);

const EXPECTED_OPACITY_KEYFRAMES = [
  // v29 motion verbs the cookbook arc uses
  "v29-fadeUp",
  "v29-slideUp",
  "v29-stampSlam",
  "v29-peel",
  "v29-paperDrop",
  // legacy pre-v29
  "anim-numlist-in",
  "anim-cmp-in",
  "anim-bill-in",
  "anim-sol-in",
  "anim-stamp-pop",
  // v27 card animations
  "card-data-row-in",
  "card-enum-row-in",
  "card-pull-text-in",
  // v28 anchored overlay entrances
  "ovr-pop",
  "ovr-drop",
  "ovr-stamp",
  "ovr-mat",
  "ovr-slideUp",
];
for (const kf of EXPECTED_OPACITY_KEYFRAMES) {
  check(
    `KEYFRAMES_ANIMATING_OPACITY includes "${kf}"`,
    () => new RegExp(`"${kf}"`).test(src),
    `Expected the string "${kf}" to appear in the KEYFRAMES_ANIMATING_OPACITY set literal. baseStyles.ts / cssAnimationLibrary.ts confirms this keyframe ramps opacity 0→1 or 1→0.`,
  );
}

// ── Section 2: known non-opacity keyframes MUST NOT be in the set ─

const FORBIDDEN_KEYFRAMES = [
  "v29-shimmer", // translateX only — P12 solution_price ::after
  "v29-draw", // stroke-dashoffset only — P10 chart_line, P09 timeline
  "v29-barReveal", // clip-path only — P10 chart_bar, P05 zstack_*
  "v29-strikeThrough", // width grow on sibling — pros/cons strike
  "v29-leader-pulse", // box-shadow / scale infinite loop
];
for (const kf of FORBIDDEN_KEYFRAMES) {
  check(
    `KEYFRAMES_ANIMATING_OPACITY does NOT include "${kf}"`,
    () => {
      // Look for the bare quoted-string ONLY inside the set's `new Set([...])`
      // body. The set is the first `new Set([` in the file.
      const setStartIdx = src.indexOf(
        "const KEYFRAMES_ANIMATING_OPACITY",
      );
      if (setStartIdx < 0) return false;
      const setBodyStart = src.indexOf("new Set(", setStartIdx);
      // Find the matching closing `])` — naive scan from setBodyStart.
      let depth = 0;
      let endIdx = -1;
      for (let i = setBodyStart; i < src.length; i++) {
        if (src[i] === "(") depth++;
        else if (src[i] === ")") {
          depth--;
          if (depth === 0) {
            endIdx = i;
            break;
          }
        }
      }
      if (endIdx < 0) return false;
      const setBody = src.slice(setBodyStart, endIdx);
      return !new RegExp(`"${kf}"`).test(setBody);
    },
    `Found "${kf}" inside the set literal. This keyframe does NOT animate opacity — forcing inline opacity on elements using it would corrupt the intended animation. Remove from the set.`,
  );
}

// ── Section 3: generalized force loop is present ──────────────────

check(
  "Generalized force loop iterates `originals` (Map<HTMLElement, AnimationOriginal>)",
  () => /for\s*\(\s*const\s*\[\s*el\s*,\s*original\s*\]\s*of\s*originals\s*\)/.test(src),
  "Expected `for (const [el, original] of originals)` in forceAnimationStateAt. The .ovr-scoped loop (v0.28.0-y) only handles anchored cards; the fix-D pass iterates ALL captured originals.",
);

check(
  "Loop gates on KEYFRAMES_ANIMATING_OPACITY membership",
  () => /KEYFRAMES_ANIMATING_OPACITY\.has\(\s*a\.name\s*\)/.test(src),
  "Expected `KEYFRAMES_ANIMATING_OPACITY.has(a.name)` guard inside the force loop. Without this, the force would write inline opacity onto clip-path / stroke-dashoffset / shimmer animations and corrupt them.",
);

check(
  "Loop derives per-element scene-elapsed via closest [class*=\"scene-\"]",
  () => /\.closest<HTMLElement>\(\s*'\[class\*="scene-"\]'\s*\)/.test(src),
  "Expected `el.closest<HTMLElement>('[class*=\"scene-\"]')` so each element resolves its own scene without depending on the outer per-scene loop's iteration state.",
);

check(
  "Loop extracts scene index via /\\bscene-(\\d+)\\b/",
  () => /\/\\bscene-\(\\d\+\)\\b\//.test(src),
  "Expected the regex `/\\bscene-(\\d+)\\b/` to parse the scene index from the className. This is how forceAnimationStateAt's other paths derive scene index.",
);

check(
  "Loop uses inFrameScenes Set to skip inactive-scene animated elements",
  () => /inFrameScenes\.has\(\s*elSceneEl\s*\)/.test(src),
  "Expected `inFrameScenes.has(elSceneEl)` filter — inactive-scene elements must NOT have inline opacity forced (would leak cross-scene state into the current frame's render).",
);

check(
  "Loop writes el.style.opacity = String(elOpacity)",
  () => /el\.style\.opacity\s*=\s*String\(\s*elOpacity\s*\)/.test(src),
  "Expected inline `el.style.opacity = String(elOpacity)` — the whole point of the fix. The rasterizer reads inline styles reliably; the cascade-resolved opacity 0 is what was breaking export.",
);

check(
  "Loop pushes mutated elements into mutatedEls for cleanup",
  () => /if\s*\(\s*!mutatedEls\.includes\(\s*el\s*\)\s*\)\s*mutatedEls\.push\(\s*el\s*\)/.test(
    src,
  ),
  "Expected `if (!mutatedEls.includes(el)) mutatedEls.push(el)` — without registering the element in mutatedEls, the cleanup pass at export end won't clear the inline opacity and the iframe's live preview will be permanently frozen at the export's last frame's opacity.",
);

// ── Section 4: .ovr position force is preserved ───────────────────

check(
  "v0.28.0-y `.ovr` opacity / position pass still exists after fix-D",
  () =>
    /sceneEl\.querySelectorAll<HTMLElement>\(\s*"\.ovr"\s*\)/.test(src) &&
    /ovr\.style\.position\s*=\s*"absolute"/.test(src) &&
    /ovr\.style\.top\s*=\s*handYRaw/.test(src),
  "Expected the .ovr-scoped pass (querySelectorAll('.ovr'), position:absolute, top=handY, left=handX, transform=translate(-50%,-50%)) to remain intact. The position force is anchored-card-specific and the spec is explicit: do NOT generalize it.",
);

// ── Section 5: cleanup still handles opacity for animMutatedEls ───

check(
  "Cleanup pass clears `el.style.opacity` for every element in animMutatedEls",
  () => {
    // Find the cleanup loop — look for `for (const el of animMutatedEls)` then
    // verify `el.style.opacity = ""` is inside it.
    const cleanupIdx = src.indexOf("for (const el of animMutatedEls)");
    if (cleanupIdx < 0) return false;
    // Take the next ~3000 chars; the cleanup body is well within that.
    const body = src.slice(cleanupIdx, cleanupIdx + 3000);
    return /el\.style\.opacity\s*=\s*""/.test(body);
  },
  "Expected `el.style.opacity = \"\"` inside the `for (const el of animMutatedEls)` cleanup loop. Without this, the inline opacity values fix-D wrote during export would persist into the iframe's live preview after the export completes — every animated element would freeze at its export-last-frame opacity.",
);

// ── Section 6: stampSlam transform force was DELIBERATELY NOT added

check(
  "stampSlam transform branch is NOT present (fix-D Item 3 reconsidered)",
  () => !/v29-stampSlam.*el\.style\.transform/s.test(src) && !/anim-stamp-pop.*el\.style\.transform/s.test(src),
  "Found a stampSlam-conditional inline-transform write. The original spec proposed this for Item 3 on the premise that v29-stampSlam ramps scale(0)→scale(1); the actual keyframe ramps scale(2)→scale(1.15)→scale(1) (3-stop overshoot starting LARGE, not small). The linear-ramp arithmetic the spec suggested would force scale(0)→scale(1) — actively distorting the visual vs. live preview. Opacity force alone restores visibility; transform discrepancy is cosmetic and should be revisited only after empirical probe-frame inspection confirms a real failure mode. Re-adding the transform write without re-evaluating the keyframe arithmetic against baseStyles.ts is a regression — guard this assertion.",
);

// ── Section 7: smoke meta-checks ──────────────────────────────────

check(
  "Fix-D annotations appear in the file at expected count",
  () => {
    const matches = src.match(/v0\.31\.0p-parity-fix-D/g) ?? [];
    return matches.length >= 3;
  },
  "Expected at least 3 `v0.31.0p-parity-fix-D` markers: one on the KEYFRAMES_ANIMATING_OPACITY block, one on the generalized force loop comment, one on the Item-3-reconsidered explanation. Fewer means an edit got reverted or the marker was stripped.",
);

// ── Summary ────────────────────────────────────────────────────────

console.log("");
if (failures === 0) {
  console.log(`PASS — all assertions matched.`);
  process.exit(0);
} else {
  console.log(`FAIL — ${failures} assertion(s) failed.`);
  process.exit(1);
}
