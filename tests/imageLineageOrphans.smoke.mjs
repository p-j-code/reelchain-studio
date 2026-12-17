// tests/imageLineageOrphans.smoke.mjs
//
// Smoke tests for the orphan-collection path in buildImageLineageChains.
// Orphans = ai_image nodes whose parentAssetId references a slot key that
// no longer exists in the scene set AND which have no children of their own.
//
// Run: npx tsx tests/imageLineageOrphans.smoke.mjs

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

const { buildImageLineageChains } = await import(
  join(repoRoot, "apps/web/src/lib/imageLineage.ts")
);

// ── Scene factory helper ───────────────────────────────────────────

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

// ── TC-O1: Orphan leaf with dangling parent → orphans, not chains ──

{
  const sceneB = makeScene("scB", 2, {
    kind: "ai_image",
    imageRef: "blob-B",
    parentAssetId: "p1/scene-scX-primary", // scX is absent
  });
  const { chains, orphans } = buildImageLineageChains("p1", [sceneB]);

  assertEq("TC-O1: no chains formed", chains.length, 0);
  assertEq("TC-O1: one orphan collected", orphans.length, 1);
  assertEq("TC-O1: orphan sceneId is scB", orphans[0].sceneId, "scB");
  assertEq("TC-O1: orphan pane is primary", orphans[0].pane, "primary");
}

// ── TC-O2: Normal chain is unaffected; no nodes in orphans ─────────

{
  const sceneA = makeScene("scA", 1, { kind: "ai_image", imageRef: "blob-A" });
  const sceneB = makeScene("scB", 2, {
    kind: "ai_image",
    imageRef: "blob-B",
    parentAssetId: "p1/scene-scA-primary",
  });
  const { chains, orphans } = buildImageLineageChains("p1", [sceneA, sceneB]);

  assertEq("TC-O2: one chain formed", chains.length, 1);
  assertEq("TC-O2: chain length is 2", chains[0].length, 2);
  assertEq("TC-O2: no orphans from a normal chain", orphans.length, 0);
}

// ── TC-O3: Mixed: one normal chain + one orphan ────────────────────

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
    parentAssetId: "p1/scene-scX-primary", // scX deleted
  });
  const { chains, orphans } = buildImageLineageChains("p1", [sceneA, sceneB, sceneC]);

  assertEq("TC-O3: one normal chain", chains.length, 1);
  assertEq("TC-O3: chain is scA→scB", chains[0].length, 2);
  assertEq("TC-O3: one orphan", orphans.length, 1);
  assertEq("TC-O3: orphan is scC", orphans[0].sceneId, "scC");

  const allChainIds = chains.flat().map((n) => n.sceneId);
  assertTrue(
    "TC-O3: scC not duplicated into chain",
    !allChainIds.includes("scC"),
  );
}

// ── TC-O4: Dangling parent + has children → root (not orphan) ──────

{
  // scB has a dangling parent but scC is a child of scB → scB is a root.
  const sceneB = makeScene("scB", 2, {
    kind: "ai_image",
    imageRef: "blob-B",
    parentAssetId: "p1/scene-scX-primary", // missing
  });
  const sceneC = makeScene("scC", 3, {
    kind: "ai_image",
    imageRef: "blob-C",
    parentAssetId: "p1/scene-scB-primary",
  });
  const { chains, orphans } = buildImageLineageChains("p1", [sceneB, sceneC]);

  assertEq("TC-O4: chain formed (scB is root despite dangling parent)", chains.length, 1);
  assertEq("TC-O4: chain is scB→scC", chains[0].length, 2);
  assertEq("TC-O4: scB is NOT in orphans (has children)", orphans.length, 0);
}

// ── TC-O5: Lone unlinked ai_image (no parentAssetId) is NOT orphan ─

{
  const sceneA = makeScene("scA", 1, { kind: "ai_image", imageRef: "blob-A" });
  const { chains, orphans } = buildImageLineageChains("p1", [sceneA]);

  assertEq("TC-O5: no chains (lone image)", chains.length, 0);
  assertEq("TC-O5: not an orphan (no parentAssetId declared)", orphans.length, 0);
}

// ── TC-O6: Self-referential parent does not throw or loop ──────────

{
  const sceneA = makeScene("scA", 1, {
    kind: "ai_image",
    imageRef: "blob-A",
    parentAssetId: "p1/scene-scA-primary", // points at itself
  });
  const t0 = Date.now();
  let threw = false;
  let result;
  try {
    result = buildImageLineageChains("p1", [sceneA]);
  } catch {
    threw = true;
  }
  const elapsed = Date.now() - t0;
  assertTrue("TC-O6: self-reference does not throw", !threw);
  assertTrue(`TC-O6: self-reference completes in <200ms (took ${elapsed}ms)`, elapsed < 200);
  // Self-loop: parentKey === own slotKey → nodeMap.has(parentKey) is true.
  // isRoot = false, hasChildren = true (it's its own child in childMap).
  // The walk's visited-set prevents infinite recursion. Not classified as orphan.
  assertEq("TC-O6: no chains for self-loop", result?.chains.length, 0);
  assertEq("TC-O6: self-loop is not classified as an orphan", result?.orphans.length, 0);
}

// ── TC-O7: Multiple orphans are sorted by sceneIndex ──────────────

{
  // Three orphans inserted in reverse-index order; expect sorted ascending.
  const sc1 = makeScene("sc3", 3, {
    kind: "ai_image",
    imageRef: "blob-3",
    parentAssetId: "p1/scene-missing3-primary",
  });
  const sc2 = makeScene("sc1", 1, {
    kind: "ai_image",
    imageRef: "blob-1",
    parentAssetId: "p1/scene-missing1-primary",
  });
  const sc3 = makeScene("sc2", 2, {
    kind: "ai_image",
    imageRef: "blob-2",
    parentAssetId: "p1/scene-missing2-primary",
  });
  const { chains, orphans } = buildImageLineageChains("p1", [sc1, sc2, sc3]);

  assertEq("TC-O7: no chains (all orphans)", chains.length, 0);
  assertEq("TC-O7: three orphans collected", orphans.length, 3);
  assertTrue(
    "TC-O7: orphans sorted by sceneIndex ascending",
    orphans[0].sceneIndex === 1 &&
      orphans[1].sceneIndex === 2 &&
      orphans[2].sceneIndex === 3,
  );
}

// ── Summary ────────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
