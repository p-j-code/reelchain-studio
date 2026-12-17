// tests/vaultRestoreTransactional.smoke.mjs
//
// Phase 1 — Transactional vault restore: atomicity + quota-fatal halt.
//
// Pins the two correctness fixes in applyRestoreFromSource:
//   C1 — per-piece all-or-nothing. A piece is upserted ONLY if every
//        one of its asset writes succeeds. A non-quota asset failure
//        skips the piece without committing it; the pre-restore local
//        piece is left intact.
//   C2 — QuotaExceededError anywhere in the asset write path aborts the
//        ENTIRE apply immediately. result.fatal is set; no piece after
//        the abort is attempted; pieces committed before it survive.
//
// We call applyRestoreFromSource directly with a hand-built RestorePlan
// + in-memory VaultSource + RestoreWriteTargets mocks. This isolates the
// test to the apply path (no manifest schema coupling, no jszip).
//
// Run:
//   tsx tests/vaultRestoreTransactional.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { webcrypto } from "node:crypto";

if (typeof globalThis.crypto === "undefined") {
  // @ts-ignore Node's webcrypto is API-compatible.
  globalThis.crypto = webcrypto;
}

// DOMException is a global in Node 17+, but shim defensively so the
// smoke runs under any runtime. The shim mirrors the native shape the
// module's isQuotaError predicate checks: `instanceof DOMException`
// plus `.name === "QuotaExceededError"`.
if (typeof globalThis.DOMException === "undefined") {
  class ShimDOMException extends Error {
    constructor(message, name) {
      super(message);
      this.name = name ?? "DOMException";
    }
  }
  globalThis.DOMException = ShimDOMException;
}

// ── Inline pass/fail harness (no cross-file import) ────────────────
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
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? " (" + hint + ")" : ""}`);
}
function assertEq(name, actual, expected) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}

// ── Load modules under test (tsx resolves .ts dynamically) ─────────
const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

const { applyRestoreFromSource } = await import(
  join(repoRoot, "apps/web/src/lib/vault/restoreBackup.ts")
);
const { blobKeyFromAssetFilename } = await import(
  join(repoRoot, "apps/web/src/lib/vault/vaultAssetPaths.ts")
);

// ── Mock VaultSource ───────────────────────────────────────────────
//
// `registry` maps pieceId → { json, assets } where json is the
// ContentPiece object and assets is the listPieceAssets() output.
// readPieceAsset returns fixed bytes — the apply path only hashes /
// blobs them; the byte values are irrelevant to atomicity.
function makeSource(registry) {
  return {
    async readManifest() {
      return {};
    },
    async listPieceIds() {
      return Object.keys(registry);
    },
    async readPieceJson(id) {
      const entry = registry[id];
      if (!entry) throw new Error(`mock source: no piece.json for "${id}"`);
      return new TextEncoder().encode(JSON.stringify(entry.json));
    },
    async readPieceMeta(_id) {
      return null;
    },
    async listPieceAssets(id) {
      const entry = registry[id];
      return entry ? entry.assets : [];
    },
    async readPieceAsset(_id, _filename) {
      return new Uint8Array([1, 2, 3]);
    },
    async listAiAnimationIds() {
      return [];
    },
    async readAiAnimationJson(id) {
      throw new Error(`mock source: no ai animation "${id}"`);
    },
    async totalSizeBytes() {
      return 0;
    },
  };
}

// ── Mock RestoreWriteTargets ───────────────────────────────────────
//
// blobControl: Map<string, 'ok' | 'quota' | 'error'>. Looked up first
// by full blobKey, then by its prefix (the effectiveId before "/").
// Default 'ok'. 'quota' throws a QuotaExceededError DOMException;
// 'error' throws a plain Error.
function behaviorFor(blobControl, key) {
  if (blobControl.has(key)) return blobControl.get(key);
  const prefix = key.split("/")[0];
  if (blobControl.has(prefix)) return blobControl.get(prefix);
  return "ok";
}

function makeTargets({ localPieces = {}, blobControl = new Map() } = {}) {
  const written = [];
  const writtenAnims = [];
  const blobs = new Map();
  let pieceCounter = 0;
  let aiCounter = 0;
  const targets = {
    localPieces,
    localAiAnimations: {},
    upsertPiece: (p) => {
      written.push(p);
    },
    upsertAiAnimation: (a) => {
      writtenAnims.push(a);
    },
    putBlob: async (key, blob) => {
      const behavior = behaviorFor(blobControl, key);
      if (behavior === "quota") {
        throw new DOMException("Storage quota exceeded", "QuotaExceededError");
      }
      if (behavior === "error") {
        throw new Error("write failed");
      }
      blobs.set(key, blob);
    },
    freshPieceId: () => {
      pieceCounter += 1;
      return `fresh-${pieceCounter}`;
    },
    freshAiAnimationId: () => {
      aiCounter += 1;
      return `fresh-ai-${aiCounter}`;
    },
  };
  return { targets, written, writtenAnims, blobs };
}

// ── Plan + resolution builders ─────────────────────────────────────
//
// pieceSpecs: [{ id, status, resolution?, assets: [{filename,mimeType}] }]
// pieceJsonSha256 is set to "" so the apply path's SHA gate is bypassed
// (the gate is guarded by `manifestEntry.pieceJsonSha256 && ...`). This
// isolates the test to asset/upsert atomicity.
function buildPlan(pieceSpecs) {
  return {
    manifest: {
      pieces: pieceSpecs.map((s) => ({ id: s.id, pieceJsonSha256: "" })),
    },
    pieces: pieceSpecs.map((s) => ({
      id: s.id,
      title: s.id,
      sceneCount: 0,
      assetCount: s.assets.length,
      status: s.status,
      vaultLastModified: "2026-05-01T00:00:00.000Z",
      ...(s.status === "conflict"
        ? { localLastModified: "2026-04-01T00:00:00.000Z" }
        : {}),
    })),
    aiAnimations: [],
    totalAssets: pieceSpecs.reduce((n, s) => n + s.assets.length, 0),
    totalSizeBytes: 0,
  };
}

function buildResolutions(pieceSpecs) {
  const pieceResolutions = {};
  for (const s of pieceSpecs) {
    if (s.status === "conflict" && s.resolution) {
      pieceResolutions[s.id] = s.resolution;
    }
  }
  return { pieceResolutions, aiAnimationResolutions: {} };
}

function buildRegistry(pieceSpecs) {
  const registry = {};
  for (const s of pieceSpecs) {
    registry[s.id] = {
      json: { id: s.id, label: `piece ${s.id}` },
      assets: s.assets,
    };
  }
  return registry;
}

const jpg = (filename) => ({ filename, mimeType: "image/jpeg" });

// ───────────────────────────────────────────────────────────────────
// Group A — Per-piece asset failure (C1)
// ───────────────────────────────────────────────────────────────────
console.log("\n── Group A — per-piece all-or-nothing (C1) ──");

// A1 — replace where ALL putBlobs throw (non-quota errors).
{
  const specs = [
    {
      id: "p1",
      status: "conflict",
      resolution: "replace",
      assets: [jpg("a.jpg"), jpg("b.jpg")],
    },
  ];
  const blobControl = new Map([["p1", "error"]]);
  const { targets, written } = makeTargets({
    localPieces: { p1: { id: "p1", label: "LOCAL original" } },
    blobControl,
  });
  const result = await applyRestoreFromSource(
    makeSource(buildRegistry(specs)),
    buildPlan(specs),
    buildResolutions(specs),
    targets,
  );
  assertTrue(
    "A1 piece NOT upserted when all assets fail",
    !written.some((p) => p.id === "p1"),
  );
  assertEq(
    "A1 two asset_write_failed errors recorded",
    result.errors.filter(
      (e) => e.pieceId === "p1" && e.kind === "asset_write_failed",
    ).length,
    2,
  );
  assertEq("A1 piecesReplaced === 0", result.piecesReplaced, 0);
  assertTrue("A1 result.fatal is undefined", result.fatal === undefined);
}

// A2 — replace where ONE putBlob throws (non-quota); first asset OK.
{
  const specs = [
    {
      id: "p1",
      status: "conflict",
      resolution: "replace",
      assets: [jpg("a.jpg"), jpg("b.jpg")],
    },
  ];
  // Only the SECOND asset's blob key fails.
  const blobControl = new Map([
    [blobKeyFromAssetFilename("b.jpg", "p1"), "error"],
  ]);
  const { targets, written, blobs } = makeTargets({
    localPieces: { p1: { id: "p1", label: "LOCAL original" } },
    blobControl,
  });
  const result = await applyRestoreFromSource(
    makeSource(buildRegistry(specs)),
    buildPlan(specs),
    buildResolutions(specs),
    targets,
  );
  assertTrue(
    "A2 piece NOT upserted when one asset fails (all-or-nothing)",
    !written.some((p) => p.id === "p1"),
  );
  assertEq(
    "A2 exactly one asset_write_failed error",
    result.errors.filter(
      (e) => e.pieceId === "p1" && e.kind === "asset_write_failed",
    ).length,
    1,
  );
  assertEq("A2 assetsRestored === 1 (the succeeded write counts)", result.assetsRestored, 1);
  assertTrue(
    "A2 the first (succeeded) blob was written",
    blobs.has(blobKeyFromAssetFilename("a.jpg", "p1")),
  );
  assertEq("A2 piecesReplaced === 0", result.piecesReplaced, 0);
}

// A3 — local piece untouched after failed asset writes.
{
  const specs = [
    {
      id: "p1",
      status: "conflict",
      resolution: "replace",
      assets: [jpg("a.jpg")],
    },
  ];
  const originalLocal = { id: "p1", label: "LOCAL original" };
  const localPieces = { p1: originalLocal };
  const blobControl = new Map([["p1", "error"]]);
  const { targets, written } = makeTargets({ localPieces, blobControl });
  await applyRestoreFromSource(
    makeSource(buildRegistry(specs)),
    buildPlan(specs),
    buildResolutions(specs),
    targets,
  );
  assertTrue(
    "A3 new piece version NOT upserted",
    !written.some((p) => p.id === "p1"),
  );
  assertEq(
    "A3 caller's localPieces['p1'] still the original object",
    localPieces.p1.label,
    "LOCAL original",
  );
}

// ───────────────────────────────────────────────────────────────────
// Group B — QuotaExceededError abort (C2)
// ───────────────────────────────────────────────────────────────────
console.log("\n── Group B — quota-fatal abort (C2) ──");

// B1 — quota on piece 3 of 5.
{
  const specs = ["p1", "p2", "p3", "p4", "p5"].map((id) => ({
    id,
    status: "new",
    assets: [jpg("a.jpg")],
  }));
  const blobControl = new Map([["p3", "quota"]]);
  const { targets, written } = makeTargets({ blobControl });
  const result = await applyRestoreFromSource(
    makeSource(buildRegistry(specs)),
    buildPlan(specs),
    buildResolutions(specs),
    targets,
  );
  assertEq(
    "B1 result.fatal.kind === quota_exceeded",
    result.fatal?.kind,
    "quota_exceeded",
  );
  assertTrue(
    "B1 pieces 1 and 2 committed before abort",
    written.some((p) => p.id === "p1") && written.some((p) => p.id === "p2"),
  );
  assertTrue(
    "B1 pieces 3,4,5 NOT committed",
    !written.some((p) => ["p3", "p4", "p5"].includes(p.id)),
  );
  assertEq(
    "B1 committedPieceIds.length === 2",
    result.fatal?.committedPieceIds.length,
    2,
  );
  assertEq(
    "B1 committedPieceIds are p1,p2",
    result.fatal?.committedPieceIds,
    ["p1", "p2"],
  );
  assertTrue(
    "B1 abortedAt is a non-empty ISO string",
    typeof result.fatal?.abortedAt === "string" &&
      !Number.isNaN(Date.parse(result.fatal.abortedAt)),
  );
}

// B2 — quota on the very first asset of the first piece.
{
  const specs = ["p1", "p2", "p3"].map((id) => ({
    id,
    status: "new",
    assets: [jpg("a.jpg")],
  }));
  const blobControl = new Map([["p1", "quota"]]);
  const { targets, written } = makeTargets({ blobControl });
  const result = await applyRestoreFromSource(
    makeSource(buildRegistry(specs)),
    buildPlan(specs),
    buildResolutions(specs),
    targets,
  );
  assertTrue("B2 result.fatal is set", !!result.fatal);
  assertEq("B2 no piece committed (written empty)", written.length, 0);
  assertEq("B2 piecesAdded === 0", result.piecesAdded, 0);
  assertEq(
    "B2 committedPieceIds is empty",
    result.fatal?.committedPieceIds,
    [],
  );
}

// ───────────────────────────────────────────────────────────────────
// Group C — Happy path (regression)
// ───────────────────────────────────────────────────────────────────
console.log("\n── Group C — happy path regression ──");

// C1 — 3 pieces (new / replace / keep_both), all assets write OK.
{
  const specs = [
    { id: "pNew", status: "new", assets: [jpg("a.jpg")] },
    {
      id: "pReplace",
      status: "conflict",
      resolution: "replace",
      assets: [jpg("a.jpg"), jpg("b.jpg")],
    },
    {
      id: "pKeepBoth",
      status: "conflict",
      resolution: "keep_both",
      assets: [jpg("a.jpg")],
    },
  ];
  const { targets, written, blobs } = makeTargets({
    localPieces: {
      pReplace: { id: "pReplace", label: "local replace" },
      pKeepBoth: { id: "pKeepBoth", label: "local keepboth" },
    },
  });
  const result = await applyRestoreFromSource(
    makeSource(buildRegistry(specs)),
    buildPlan(specs),
    buildResolutions(specs),
    targets,
  );
  assertTrue("C1 result.fatal is undefined", result.fatal === undefined);
  assertEq("C1 piecesAdded === 1", result.piecesAdded, 1);
  assertEq("C1 piecesReplaced === 1", result.piecesReplaced, 1);
  assertEq("C1 piecesKeptBoth === 1", result.piecesKeptBoth, 1);
  assertEq("C1 all 3 pieces upserted", written.length, 3);
  assertEq(
    "C1 assetsRestored === total asset count (4)",
    result.assetsRestored,
    4,
  );
  assertEq("C1 four blobs written", blobs.size, 4);
}

// ───────────────────────────────────────────────────────────────────
// Summary
// ───────────────────────────────────────────────────────────────────
console.log("");
if (failures > 0) {
  console.error(`\n${failures} test(s) FAILED.`);
  process.exit(1);
} else {
  console.log(`\nAll ${passes} tests passed.`);
}
