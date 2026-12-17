// tests/imageLineageModel.smoke.mjs
//
// Phase 7 — Image lineage model smoke test.
// Tests buildImageLineageChains (pure) and buildLinkedSceneSpec (pure).
//
// Run: tsx tests/imageLineageModel.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let passes = 0;
let failures = 0;

function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? " (" + hint + ")" : ""}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}

// ── Load modules via tsx ────────────────────────────────────────────

const { buildImageLineageChains, resolveSlotKeyToImageRef } = await import(
  join(repoRoot, "apps/web/src/lib/imageLineage.ts")
);
const { buildLinkedSceneSpec } = await import(
  join(repoRoot, "apps/web/src/store/piece/storyboardSlice.ts")
);

// ── Scene factory helpers ──────────────────────────────────────────

function makeScene(id, index, paneVs) {
  return {
    id,
    index,
    treatment: "",
    assetKind: "ai_image",
    voice: "",
    visualBrief: "",
    durationSec: 5,
    composition: "solo",
    primary: paneVs,
  };
}

// ── TC1: Empty scenes → no chains ─────────────────────────────────

{
  const { chains } = buildImageLineageChains("p1", []);
  assertEq("TC1: empty scenes returns empty array", chains.length, 0);
}

// ── TC2: Single unlinked ai_image → no chain ──────────────────────

{
  const scene = makeScene("sc_a", 1, {
    kind: "ai_image",
    imageRef: "blob-A",
  });
  const { chains, orphans } = buildImageLineageChains("p1", [scene]);
  assertEq("TC2: lone ai_image produces no chains", chains.length, 0);
  assertEq("TC2: lone ai_image (no parentAssetId) is not an orphan", orphans.length, 0);
}

// ── TC3: Two connected panes → chain of length 2 ──────────────────

{
  const sceneA = makeScene("sceneA", 1, {
    kind: "ai_image",
    imageRef: "blob-A",
  });
  const sceneB = makeScene("sceneB", 2, {
    kind: "ai_image",
    imageRef: "blob-B",
    parentAssetId: "p1/scene-sceneA-primary",
  });
  const { chains } = buildImageLineageChains("p1", [sceneA, sceneB]);
  assertEq("TC3: two connected panes → 1 chain", chains.length, 1);
  assertEq("TC3: chain length is 2", chains[0].length, 2);
  assertEq(
    "TC3: chain[0].vs.parentAssetId is undefined",
    chains[0][0].vs.parentAssetId,
    undefined,
  );
  assertEq(
    "TC3: chain[1].vs.parentAssetId points to parent slot",
    chains[0][1].vs.parentAssetId,
    "p1/scene-sceneA-primary",
  );
}

// ── TC4: Three-node chain A → B → C ──────────────────────────────

{
  const sceneA = makeScene("scA", 1, { kind: "ai_image", imageRef: "blob-A" });
  const sceneB = makeScene("scB", 2, {
    kind: "ai_image",
    imageRef: "blob-B",
    parentAssetId: "p1/scene-scA-primary",
  });
  const sceneC = makeScene("scC", 3, {
    kind: "ai_image",
    imageRef: "blob-C",
    parentAssetId: "p1/scene-scB-primary",
  });
  const { chains } = buildImageLineageChains("p1", [sceneA, sceneB, sceneC]);
  assertEq("TC4: three-node chain produces 1 chain", chains.length, 1);
  assertEq("TC4: chain length is 3", chains[0].length, 3);
  assertEq("TC4: first node is scA", chains[0][0].sceneId, "scA");
  assertEq("TC4: last node is scC", chains[0][2].sceneId, "scC");
}

// ── TC5: Dangling reference → no crash ────────────────────────────

{
  const sceneB = makeScene("scB", 2, {
    kind: "ai_image",
    imageRef: "blob-B",
    parentAssetId: "p1/scene-scX-primary", // scX doesn't exist
  });
  let threw = false;
  let result;
  try {
    result = buildImageLineageChains("p1", [sceneB]);
  } catch {
    threw = true;
  }
  assertTrue("TC5: dangling reference does not throw", !threw);
  assertEq("TC5: dangling reference produces no chains", result?.chains.length, 0);
  assertEq("TC5: dangling leaf with missing parent appears in orphans", result?.orphans.length, 1);
  assertEq("TC5: orphan sceneId is scB", result?.orphans[0]?.sceneId, "scB");
}

// ── TC6: Cycle → no infinite loop ────────────────────────────────

{
  const sceneA = makeScene("scA", 1, {
    kind: "ai_image",
    imageRef: "blob-A",
    parentAssetId: "p1/scene-scB-primary",
  });
  const sceneB = makeScene("scB", 2, {
    kind: "ai_image",
    imageRef: "blob-B",
    parentAssetId: "p1/scene-scA-primary",
  });
  const t0 = Date.now();
  let threw = false;
  let result;
  try {
    result = buildImageLineageChains("p1", [sceneA, sceneB]);
  } catch {
    threw = true;
  }
  const elapsed = Date.now() - t0;
  assertTrue("TC6: cycle does not throw", !threw);
  assertTrue(`TC6: cycle completes in <500ms (took ${elapsed}ms)`, elapsed < 500);
  // Both nodes mutually reference each other → neither is a true root
  // (each has a valid parent in the set). No chain forms.
  assertTrue("TC6: cycle returns an array", Array.isArray(result?.chains));
}

// ── TC7: buildLinkedSceneSpec sets parentAssetId correctly ────────

{
  const result = buildLinkedSceneSpec("p1/scene-abc-primary", "a beautiful sunset", 3);
  assertTrue("TC7: result is an object", typeof result === "object" && result !== null);
  assertEq("TC7: primary.kind is ai_image", result.primary.kind, "ai_image");
  assertEq(
    "TC7: primary.parentAssetId",
    result.primary.parentAssetId,
    "p1/scene-abc-primary",
  );
  assertEq(
    "TC7: primary.imagePrompt",
    result.primary.imagePrompt,
    "a beautiful sunset",
  );
  assertEq("TC7: index is 3", result.index, 3);
}

// ── TC8: Multiple independent chains ─────────────────────────────

{
  function makePair(prefix, baseIndex) {
    const idA = `${prefix}A`;
    const idB = `${prefix}B`;
    const scA = makeScene(idA, baseIndex, { kind: "ai_image", imageRef: `blob-${idA}` });
    const scB = makeScene(idB, baseIndex + 1, {
      kind: "ai_image",
      imageRef: `blob-${idB}`,
      parentAssetId: `p1/scene-${idA}-primary`,
    });
    return [scA, scB];
  }

  const allScenes = [
    ...makePair("pair1_", 1),
    ...makePair("pair2_", 3),
    ...makePair("pair3_", 5),
  ];

  const { chains } = buildImageLineageChains("p1", allScenes);
  assertEq("TC8: three independent pairs → 3 chains", chains.length, 3);
  assertTrue(
    "TC8: each chain has length 2",
    chains.every((c) => c.length === 2),
  );
}

// ── TC9: Shared parent emits two chains (BUG-4 repro) ────────────

{
  // A has two children B1 and B2 — same parent, different children.
  const sceneA = makeScene("scA", 1, { kind: "ai_image", imageRef: "blob-A" });
  const sceneB1 = makeScene("scB1", 2, {
    kind: "ai_image",
    imageRef: "blob-B1",
    parentAssetId: "p1/scene-scA-primary",
  });
  const sceneB2 = makeScene("scB2", 3, {
    kind: "ai_image",
    imageRef: "blob-B2",
    parentAssetId: "p1/scene-scA-primary",
  });
  const { chains } = buildImageLineageChains("p1", [sceneA, sceneB1, sceneB2]);
  assertEq("TC9: shared parent → 2 chains", chains.length, 2);
  assertTrue(
    "TC9: no chain has length 3 (B2 not appended after B1)",
    chains.every((c) => c.length === 2),
  );
  const slotKeys = chains.map((c) => c.map((n) => n.slotKey));
  const hasB1Chain = slotKeys.some(
    (ks) => ks[0] === "p1/scene-scA-primary" && ks[1] === "p1/scene-scB1-primary",
  );
  const hasB2Chain = slotKeys.some(
    (ks) => ks[0] === "p1/scene-scA-primary" && ks[1] === "p1/scene-scB2-primary",
  );
  assertTrue("TC9: chain A→B1 present", hasB1Chain);
  assertTrue("TC9: chain A→B2 present", hasB2Chain);
}

// ── TC10: Resolver — normal case (imageRef === slotKey) ──────────

{
  const slotKey = "p1/scene-scR-primary";
  const scene = makeScene("scR", 1, { kind: "ai_image", imageRef: slotKey });
  const result = resolveSlotKeyToImageRef("p1", slotKey, [scene]);
  assertEq("TC10: resolver returns imageRef when imageRef === slotKey", result, slotKey);
}

// ── TC11: Resolver — orphan case (imageRef ≠ slotKey) ────────────

{
  const slotKey = "p1/scene-scO-primary";
  const orphanRef = "file::some-content-hash";
  const scene = makeScene("scO", 1, { kind: "ai_image", imageRef: orphanRef });
  const result = resolveSlotKeyToImageRef("p1", slotKey, [scene]);
  assertEq("TC11: resolver returns actual imageRef for orphan-attached pane", result, orphanRef);
}

// ── TC12: Resolver — miss returns null ───────────────────────────

{
  const scene = makeScene("scZ", 1, { kind: "ai_image", imageRef: "blob-Z" });
  const result = resolveSlotKeyToImageRef("p1", "nonexistent/slot", [scene]);
  assertEq("TC12: resolver returns null when slot not found", result, null);
}

// ── Summary ────────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
