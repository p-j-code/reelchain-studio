// tests/v36_phaseB11_captionExportParity.smoke.mjs
//
// Locks the v0.36-phase-B11 caption-export-animation-parity contract.
//
// Background: in v0.36-phase-B11 we observed that captions render in
// exports but didn't animate (they appeared in their final state from
// scene start). The Phase-1 fix is a defensive, additive data-scene-
// index fast-path inside `findSceneStartForNode` in the worker page-
// hook script. The bake emits `data-scene-index` on .rc-caption-bake
// (and the composition renderer emits it on every `.scene-N` section),
// so reading the attribute is a robust alternative to the className
// ancestor walk.
//
// This smoke locks the contract — both the new fast-path and the
// preserved-original-walk — so a future refactor can't silently undo
// either. Run via: `npx tsx tests/v36_phaseB11_captionExportParity.smoke.mjs`
//
// v0.38-phaseA1 + phaseC1 update: pageHook.js was extracted to its
// own file (A1) and the orchestrator was relocated into exportReel/
// (C1). The `workerSrc` read below now points at
// apps/export-worker/src/exportReel/pageHook.js — that's where all
// the findSceneStartForNode + classList + data-scene-index assertions
// resolve. The "PAGE_HOOK_SCRIPT still wraps the hook" assertion is
// retargeted to the orchestrator (exportReel/index.ts), which now
// loads the hook via readFileSync — same conceptual intent
// ("the hook is still wired in"), updated for the post-A1 layout.
//
// Assertion totals: PART_A 9, PART_B 5  → 14 total.

import { readFileSync } from "node:fs";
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

// v0.38-phaseA1+C1 — pageHook.js was extracted from exportReel.ts and
// now lives at apps/export-worker/src/exportReel/pageHook.js.
const workerSrc = readFileSync(
  resolve(repoRoot, "apps/export-worker/src/exportReel/pageHook.js"),
  "utf8",
);
// v0.38-phaseA1+C1 — orchestrator that consumes pageHook.js via
// readFileSync. Used only by assertion #2 below (the post-A1 form of
// "PAGE_HOOK_SCRIPT still wraps the page-hook"). The other A-part
// assertions all read workerSrc (the hook content itself).
const orchestratorSrc = readFileSync(
  resolve(repoRoot, "apps/export-worker/src/exportReel/index.ts"),
  "utf8",
);
const bakeSrc = readFileSync(
  resolve(repoRoot, "apps/web/src/lib/bakeCaptionsForWorker.ts"),
  "utf8",
);
const rendererSrc = readFileSync(
  resolve(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);

// ── PART A — findSceneStartForNode contract (worker page-hook) ─────
//
// The patched helper has TWO branches: the new data-scene-index fast-
// path, then the preserved original .scene-N className ancestor walk.
// Both must be present, both must use the same meta semantics.

console.log("PART A — findSceneStartForNode contract");

// 1. The function still exists and is still defined inside the
// PAGE_HOOK_SCRIPT (now its own file post-A1).
assert(
  workerSrc.includes("function findSceneStartForNode(node)"),
  "findSceneStartForNode function still present in worker source",
);
// 2. v0.38-phaseA1+C1 — the page-hook is no longer a template literal
// inside exportReel.ts; it's its own file (pageHook.js) loaded via
// readFileSync(resolve(__dirname, "pageHook.js"), "utf8") in
// exportReel/index.ts. Same conceptual contract — "the hook is the
// thing the worker injects" — retargeted to the post-A1 wiring.
assert(
  /const\s+PAGE_HOOK_SCRIPT\s*=\s*readFileSync\s*\(/.test(orchestratorSrc) &&
    /["']pageHook\.js["']/.test(orchestratorSrc),
  "PAGE_HOOK_SCRIPT still wraps the page-hook (post-A1: readFileSync(pageHook.js) in exportReel/index.ts)",
);

// 2. The data-scene-index fast-path is in place.
assert(
  workerSrc.includes("v0.36-phase-B11"),
  "v0.36-phase-B11 marker present in worker source",
);
assert(
  workerSrc.includes('node.closest("[data-scene-index]")'),
  "data-scene-index fast-path uses node.closest()",
);
assert(
  workerSrc.includes('withIdx.getAttribute("data-scene-index")'),
  "data-scene-index fast-path reads the attribute value",
);
assert(
  /if\s*\(\s*!isNaN\(attrIdx\)\s*&&\s*meta\.length\s*\)/.test(workerSrc),
  "data-scene-index fast-path guards against NaN and empty meta",
);

// 3. The ORIGINAL ancestor-walk branch is preserved verbatim — same
// regex, same lookup pattern, same return-0 fallback. This is the
// regression contract for non-caption animations whose targets are
// inside .scene-N without a data-scene-index ancestor closer.
assert(
  /var\s+m\s*=\s*\(node\.className\s*\|\|\s*""\)\.match\(\/\\bscene-\(\\d\+\)\\b\/\)/.test(
    workerSrc,
  ),
  "original /\\bscene-(\\d+)\\b/ regex preserved in ancestor walk",
);
assert(
  workerSrc.includes(
    'if (node.classList && node.classList.contains("scene"))',
  ),
  "original .scene-class ancestor walk preserved",
);

// 4. The fast-path appears BEFORE the ancestor walk (so it runs first
// when both could resolve).
{
  const fastPathPos = workerSrc.indexOf(
    'node.closest("[data-scene-index]")',
  );
  const walkPos = workerSrc.indexOf(
    'if (node.classList && node.classList.contains("scene"))',
  );
  assert(
    fastPathPos > 0 && walkPos > 0 && fastPathPos < walkPos,
    "data-scene-index fast-path runs before className walk",
  );
}

// ── PART B — emission contract (bake + renderer) ─────────────────
//
// The fast-path is only useful if the bake actually emits the
// attribute and the renderer does too. This is what makes the helper
// resolve the right startSec for caption-class targets.

console.log("PART B — data-scene-index emission contract");

// 5. Bake emits data-scene-index on .rc-caption-bake (the wrapper
// every caption span lives inside). The attribute value is the
// 1-based ctx.sceneIndex, matching SceneMetaEntry.index.
assert(
  /<div\s+class="rc-caption-bake"\s+data-scene-index="\$\{esc\(String\(ctx\.sceneIndex\)\)\}"/.test(
    bakeSrc,
  ),
  "bake emits data-scene-index on .rc-caption-bake wrapper",
);
assert(
  bakeSrc.includes("Map sceneIndex (1-based)"),
  "bake comment confirms sceneIndex is 1-based",
);

// 6. The composition renderer also emits data-scene-index on every
// scene <section>. This is the legacy source of the attribute and
// the fast-path can resolve for any animation target inside a scene,
// not just captions.
assert(
  /<section\s+class="scene scene-\$\{sceneIndex\}"\s+data-scene-index="\$\{sceneIndex\}"/.test(
    rendererSrc,
  ),
  "compositionRenderer emits data-scene-index on every .scene-N section",
);
assert(
  rendererSrc.includes("1-based for path scheme + player"),
  "compositionRenderer comment confirms sceneIndex is 1-based",
);

// 7. SceneMetaEntry.index is documented as 1-based — confirms the
// meta semantics the fast-path's linear search depends on. This
// pulls from deterministicExport.ts where the type lives.
{
  const deterministicSrc = readFileSync(
    resolve(repoRoot, "apps/web/src/lib/deterministicExport.ts"),
    "utf8",
  );
  assert(
    deterministicSrc.includes("1-based scene index"),
    "SceneMetaEntry.index is documented as 1-based",
  );
}

// ── Summary ──────────────────────────────────────────────────────

console.log("");
console.log(`Results: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
