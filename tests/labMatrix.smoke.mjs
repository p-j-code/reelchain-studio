// tests/labMatrix.smoke.mjs
//
// v0.25.22 — Phase 2e matrix sweep verification. Walks every cell
// in `LAB_CELLS` and runs structural checks against
// `buildLabPiece(spec)`'s output.
//
// What this test CAN do (Node-only):
//   - Verify `buildLabPiece` returns a piece whose required
//     ContentPiece fields are populated (so AssembleStep, the
//     deterministic renderer, and the export pipeline all see a
//     valid piece on entry).
//   - Verify the synthesized scene has well-formed `composition`,
//     `primary` (with the right kind), and the secondary/tertiary
//     fields when the cell calls for them.
//   - Verify scenesMeta-equivalent arithmetic — the scene's
//     `durationSec` is a positive finite number, and a 1-element
//     scenesMeta of `{ index: 1, startSec: 0, endSec: durationSec }`
//     would satisfy the orchestrator's invariants.
//
// What this test CANNOT do (browser-only):
//   - Visually compare exported video to live preview.
//   - Run the actual rasterize / WebCodecs / ffmpeg pipeline.
//   - Detect regressions in the v0.25.21 caption-overlay
//     restructure or v0.25.20 opacity propagation, since those
//     require getComputedStyle and a live DOM.
//
// The visual sweep is the human user's job at the Lab page; this
// test catches structural regressions BEFORE that human ever
// loads the page. If `LAB_CELLS` ever grows a cell whose builder
// produces a malformed piece, this test trips immediately.

import { LAB_CELLS, buildLabPiece } from "../apps/web/src/lib/labFixtures.ts";

let pass = 0,
  fail = 0;
function assert(name, cond, detail = "") {
  if (cond) {
    console.log(`PASS: ${name}`);
    pass++;
  } else {
    console.error(`FAIL: ${name} ${detail}`);
    fail++;
  }
}

// ── Matrix-coverage invariant ─────────────────────────────────────
// Every meaningful matrix cell that ships should have at least one
// LAB_CELLS entry. The composition column is exhaustive (10 values);
// `none` is also tracked. A regression where someone deletes a
// composition's only cell is caught here.
const compositionsSeen = new Set();
const primaryKindsSeen = new Set();

for (const spec of LAB_CELLS) {
  const ctx = `[${spec.id}]`;

  // Sanity: id, label, composition, primary all present.
  assert(`${ctx} id is non-empty string`, typeof spec.id === "string" && spec.id.length > 0);
  assert(`${ctx} label is non-empty string`, typeof spec.label === "string" && spec.label.length > 0);
  assert(`${ctx} composition string`, typeof spec.composition === "string");
  assert(`${ctx} primary present`, spec.primary !== undefined);
  assert(`${ctx} primary.kind string`, typeof spec.primary.kind === "string");
  assert(`${ctx} checklist non-empty`, Array.isArray(spec.checklist) && spec.checklist.length > 0);

  compositionsSeen.add(spec.composition);
  primaryKindsSeen.add(spec.primary.kind);

  // Build the fixture piece and validate its shape.
  let piece;
  try {
    piece = buildLabPiece(spec);
  } catch (e) {
    assert(`${ctx} buildLabPiece throws`, false, e.message);
    continue;
  }
  assert(`${ctx} piece.id matches spec.id form`, piece.id === `lab-${spec.id}`);
  assert(`${ctx} piece.pipelineStage`, piece.pipelineStage === "ready");
  assert(`${ctx} piece.research.topic non-empty`, !!piece.research?.topic);
  assert(`${ctx} piece.brief.pillarId non-empty`, !!piece.brief?.pillarId);
  assert(`${ctx} piece.script.totalDurationSec ≥ 0`, piece.script.totalDurationSec >= 0);
  assert(`${ctx} piece.storyboard.scenes is single-scene`, piece.storyboard?.scenes?.length === 1);
  assert(`${ctx} piece.masterFootage.fileRef present`, !!piece.masterFootage?.fileRef);

  const scene = piece.storyboard.scenes[0];
  assert(`${ctx} scene.id stable`, scene.id === `lab-${spec.id}-scene`);
  assert(`${ctx} scene.composition matches spec`, scene.composition === spec.composition);
  assert(`${ctx} scene.primary.kind matches`, scene.primary?.kind === spec.primary.kind);
  assert(`${ctx} scene.durationSec is positive`, typeof scene.durationSec === "number" && scene.durationSec > 0);

  if (spec.secondary) {
    assert(`${ctx} secondary kind matches`, scene.secondary?.kind === spec.secondary.kind);
  } else {
    assert(`${ctx} no secondary when spec omits`, scene.secondary === undefined);
  }

  if (spec.tertiary) {
    assert(`${ctx} tertiary kind matches`, scene.tertiary?.kind === spec.tertiary.kind);
  } else {
    assert(`${ctx} no tertiary when spec omits`, scene.tertiary === undefined);
  }

  // scenesMeta equivalence: validate that a 1-element scenesMeta
  // built from this scene satisfies the export orchestrator's
  // contract (startSec < endSec, contiguous from 0).
  const scenesMeta = [{ index: 1, startSec: 0, endSec: scene.durationSec }];
  assert(`${ctx} scenesMeta startSec < endSec`, scenesMeta[0].startSec < scenesMeta[0].endSec);
  assert(`${ctx} scenesMeta startSec === 0`, scenesMeta[0].startSec === 0);
}

// ── Composition coverage check ────────────────────────────────────
// All 10 valid composition values should appear in LAB_CELLS.
const expectedCompositions = [
  "solo",
  "split_horizontal",
  "split_vertical",
  "split_thirds",
  "pip_top_left",
  "pip_top_right",
  "pip_bottom_left",
  "pip_bottom_right",
  "overlay",
  "sequence",
];
for (const comp of expectedCompositions) {
  assert(`composition "${comp}" represented`, compositionsSeen.has(comp));
}

// ── Primary-kind coverage check ───────────────────────────────────
// All 7 VisualSourceKind values should appear as a primary somewhere.
const expectedKinds = [
  "master_video",
  "ai_image",
  "stock_image",
  "ai_video",
  "stock_video",
  "css_animation",
  "none",
];
for (const k of expectedKinds) {
  assert(`primary kind "${k}" represented`, primaryKindsSeen.has(k));
}

// ── Result ────────────────────────────────────────────────────────
console.log(`\nLab cells walked: ${LAB_CELLS.length}`);
if (fail > 0) {
  console.error(`\n${fail} matrix smoke test(s) failed.`);
  process.exit(1);
}
console.log(`All ${pass} matrix smoke tests passed.`);
