// tests/vaultRestoreValidation.smoke.mjs
//
// Phase 3 — Restore schema validation + correctness gates inside
// applyRestoreFromSource. Pins four fixes layered onto Phase 1's
// all-or-nothing apply loop:
//
//   M6 — pieces are migrated from the backup's recorded store version
//        (manifest.client.piecesStoreVersion) up to PIECES_STORE_VERSION
//        before upsert, so a stale piece can't land and crash the
//        renderer.
//   m2 — keep_both id minting that can't find a non-colliding id after
//        16 tries SKIPS the piece instead of overwriting a local one.
//   m1 — keep_both blob-key rewrite is structural (known ref fields)
//        rather than JSON.stringify/split/join on the whole document,
//        so free-text values containing the old id aren't corrupted.
//   m3 — asset bytes are verified against meta.json SHA-256 digests;
//        a mismatch fails the asset (and, via all-or-nothing, the piece).
//
// We call applyRestoreFromSource directly with a hand-built RestorePlan
// + in-memory VaultSource + RestoreWriteTargets mocks — same approach as
// vaultRestoreTransactional.smoke.mjs, extended with per-piece meta,
// controllable asset bytes, configurable freshPieceId, and a
// manifest.client.piecesStoreVersion knob.
//
// Run:
//   npx tsx --tsconfig apps/web/tsconfig.json tests/vaultRestoreValidation.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { webcrypto } from "node:crypto";

if (typeof globalThis.crypto === "undefined") {
  // @ts-ignore Node's webcrypto is API-compatible.
  globalThis.crypto = webcrypto;
}

// DOMException shim — mirrors the native shape isQuotaError checks.
if (typeof globalThis.DOMException === "undefined") {
  class ShimDOMException extends Error {
    constructor(message, name) {
      super(message);
      this.name = name ?? "DOMException";
    }
  }
  globalThis.DOMException = ShimDOMException;
}

// ── Inline pass/fail harness ────────────────────────────────────────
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

// ── Load modules under test ─────────────────────────────────────────
const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

const { applyRestoreFromSource } = await import(
  join(repoRoot, "apps/web/src/lib/vault/restoreBackup.ts")
);
const { VAULT_PIECE_META_SCHEMA_VERSION } = await import(
  join(repoRoot, "packages/shared/src/vault/vaultTypes.ts")
);

// ── SHA-256 helper — byte-identical to restoreBackup.ts's sha256Hex ──
// The module computes digests with crypto.subtle.digest("SHA-256", …)
// and lowercase hex-encodes. We mirror that exactly so an S1 "match"
// test is genuinely comparing the same digest the module produces (not
// a vacuous pass against a constant we also fed into the mismatch path).
async function sha256HexOf(bytes) {
  const digest = await webcrypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const encoder = new TextEncoder();

// ── Mock VaultSource ────────────────────────────────────────────────
//
// registry[id] = {
//   json?:        ContentPiece object (encoded to bytes for readPieceJson)
//   rawJson?:     raw string returned verbatim (to exercise parse errors)
//   assets?:      listPieceAssets output  [{filename, mimeType}]
//   meta?:        VaultPieceMeta object | null (null → readPieceMeta null)
//   assetBytes?:  Map<filename, Uint8Array> (default [1,2,3] per asset)
// }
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
      if (typeof entry.rawJson === "string") return encoder.encode(entry.rawJson);
      return encoder.encode(JSON.stringify(entry.json));
    },
    async readPieceMeta(id) {
      const entry = registry[id];
      if (!entry || entry.meta == null) return null;
      return encoder.encode(JSON.stringify(entry.meta));
    },
    async listPieceAssets(id) {
      const entry = registry[id];
      return entry?.assets ?? [];
    },
    async readPieceAsset(id, filename) {
      const entry = registry[id];
      const bytes = entry?.assetBytes?.get(filename);
      return bytes ?? new Uint8Array([1, 2, 3]);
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

// ── Mock RestoreWriteTargets ────────────────────────────────────────
//
// blobControl: Map<key|prefix, 'ok'|'quota'|'error'>. freshPieceIdFn
// overrides the default incrementing id generator (needed for the
// collision tests).
function behaviorFor(blobControl, key) {
  if (blobControl.has(key)) return blobControl.get(key);
  const prefix = key.split("/")[0];
  if (blobControl.has(prefix)) return blobControl.get(prefix);
  return "ok";
}

function makeTargets({
  localPieces = {},
  blobControl = new Map(),
  freshPieceIdFn = null,
} = {}) {
  const written = [];
  const blobs = new Map();
  let pieceCounter = 0;
  let aiCounter = 0;
  const targets = {
    localPieces,
    localAiAnimations: {},
    upsertPiece: (p) => {
      written.push(p);
    },
    upsertAiAnimation: () => {},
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
    freshPieceId: freshPieceIdFn
      ? freshPieceIdFn
      : () => {
          pieceCounter += 1;
          return `fresh-${pieceCounter}`;
        },
    freshAiAnimationId: () => {
      aiCounter += 1;
      return `fresh-ai-${aiCounter}`;
    },
  };
  return { targets, written, blobs };
}

// ── Plan / resolution / registry builders ───────────────────────────
function buildPlan(pieceSpecs, { piecesStoreVersion = 9 } = {}) {
  return {
    manifest: {
      client: { piecesStoreVersion },
      // pieceJsonSha256: "" → the apply path's piece.json SHA gate is
      // bypassed (guarded by `manifestEntry.pieceJsonSha256 && …`).
      pieces: pieceSpecs.map((s) => ({ id: s.id, pieceJsonSha256: "" })),
    },
    pieces: pieceSpecs.map((s) => ({
      id: s.id,
      title: s.id,
      sceneCount: 0,
      assetCount: (s.assets ?? []).length,
      status: s.status,
      vaultLastModified: "2026-05-01T00:00:00.000Z",
      ...(s.status === "conflict"
        ? { localLastModified: "2026-04-01T00:00:00.000Z" }
        : {}),
    })),
    aiAnimations: [],
    totalAssets: pieceSpecs.reduce((n, s) => n + (s.assets ?? []).length, 0),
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
      json: s.json,
      rawJson: s.rawJson,
      assets: s.assets ?? [],
      meta: s.meta ?? null,
      assetBytes: s.assetBytes,
    };
  }
  return registry;
}

const jpg = (filename) => ({ filename, mimeType: "image/jpeg" });

function validMeta(assetSha256s) {
  return {
    metaSchemaVersion: VAULT_PIECE_META_SCHEMA_VERSION,
    firstSyncedAt: "2026-05-01T00:00:00.000Z",
    lastSyncedAt: "2026-05-01T00:00:00.000Z",
    assetSha256s,
  };
}

async function run(specs, opts) {
  const targetsBag = makeTargets(opts?.targets);
  const result = await applyRestoreFromSource(
    makeSource(buildRegistry(specs)),
    buildPlan(specs, opts?.plan),
    buildResolutions(specs),
    targetsBag.targets,
  );
  return { result, ...targetsBag };
}

// ════════════════════════════════════════════════════════════════════
// Group V — M6 store-version migration
// ════════════════════════════════════════════════════════════════════
console.log("\n── Group V — M6 piece migration ──");

// V1 — piece at sourceStoreVersion=6 is migrated before upsert.
{
  const specs = [
    {
      id: "pcV1",
      status: "new",
      json: {
        id: "pcV1",
        storyboard: { scenes: [{ captionOverrides: { fontSizePx: 10 } }] },
      },
      assets: [],
    },
  ];
  const { result, written } = await run(specs, { plan: { piecesStoreVersion: 6 } });
  assertEq(
    "V1 scene fontSizePx scaled ×3 by v<7 migration",
    written[0]?.storyboard?.scenes?.[0]?.captionOverrides?.fontSizePx,
    30,
  );
  assertTrue(
    "V1 captionScaleMigratedV2 stamped",
    written[0]?.captionScaleMigratedV2 === true,
  );
  assertEq("V1 no errors", result.errors.length, 0);
  assertEq("V1 piecesAdded === 1", result.piecesAdded, 1);
}

// V2 — sourceStoreVersion equals PIECES_STORE_VERSION: no migration.
{
  const specs = [
    {
      id: "pcV2",
      status: "new",
      json: {
        id: "pcV2",
        storyboard: { scenes: [{ captionOverrides: { fontSizePx: 10 } }] },
      },
      assets: [],
    },
  ];
  const { result, written } = await run(specs, { plan: { piecesStoreVersion: 9 } });
  assertEq(
    "V2 fontSizePx unchanged (no migration at v9)",
    written[0]?.storyboard?.scenes?.[0]?.captionOverrides?.fontSizePx,
    10,
  );
  assertTrue(
    "V2 captionScaleMigratedV2 NOT stamped (migration skipped)",
    written[0]?.captionScaleMigratedV2 === undefined,
  );
  assertEq("V2 no errors", result.errors.length, 0);
}

// V3 — invalid piece.json under migration version: parse error, no migrate.
{
  const specs = [
    { id: "pcV3", status: "new", rawJson: "{ this is not valid json ", assets: [] },
  ];
  const { result, written } = await run(specs, { plan: { piecesStoreVersion: 6 } });
  assertTrue("V3 piece NOT written", !written.some((p) => p.id === "pcV3"));
  assertEq("V3 one error", result.errors.length, 1);
  assertEq(
    "V3 error kind === piece_parse_error",
    result.errors[0]?.kind,
    "piece_parse_error",
  );
}

// V4 — piece with no storyboard at v6: Phase 2 guard survives migration.
{
  const specs = [{ id: "pcV4", status: "new", json: { id: "pcV4" }, assets: [] }];
  const { result, written } = await run(specs, { plan: { piecesStoreVersion: 6 } });
  assertTrue(
    "V4 captionScaleMigratedV2 stamped",
    written[0]?.captionScaleMigratedV2 === true,
  );
  assertTrue(
    "V4 storyboard NOT synthesized",
    written[0]?.storyboard === undefined,
  );
  assertEq("V4 no errors", result.errors.length, 0);
}

// ════════════════════════════════════════════════════════════════════
// Group K — m2 keep_both collision guard
// ════════════════════════════════════════════════════════════════════
console.log("\n── Group K — m2 keep_both collision ──");

// K1 — freshPieceId always collides (exhausts 16 retries) → skip piece.
{
  const specs = [
    { id: "pcK1", status: "conflict", resolution: "keep_both", json: { id: "pcK1" }, assets: [] },
  ];
  const { result, written } = await run(specs, {
    plan: { piecesStoreVersion: 9 },
    targets: {
      localPieces: { pcK1: { id: "pcK1" }, "colliding-id": { id: "colliding-id" } },
      freshPieceIdFn: () => "colliding-id",
    },
  });
  assertEq("K1 nothing written (piece skipped)", written.length, 0);
  assertEq("K1 one error", result.errors.length, 1);
  assertEq(
    "K1 error kind === keep_both_collision",
    result.errors[0]?.kind,
    "keep_both_collision",
  );
  assertEq("K1 error pieceId === originalId", result.errors[0]?.pieceId, "pcK1");
  assertEq("K1 piecesKeptBoth === 0", result.piecesKeptBoth, 0);
}

// K2 — collides once then mints a clean id.
{
  let call = 0;
  const specs = [
    { id: "pcK2", status: "conflict", resolution: "keep_both", json: { id: "pcK2" }, assets: [] },
  ];
  const { result, written } = await run(specs, {
    plan: { piecesStoreVersion: 9 },
    targets: {
      localPieces: { pcK2: { id: "pcK2" }, taken: { id: "taken" } },
      freshPieceIdFn: () => {
        call += 1;
        return call === 1 ? "taken" : "fresh-1";
      },
    },
  });
  assertEq("K2 piece written with clean id", written[0]?.id, "fresh-1");
  assertEq("K2 no errors", result.errors.length, 0);
  assertEq("K2 piecesKeptBoth === 1", result.piecesKeptBoth, 1);
}

// ════════════════════════════════════════════════════════════════════
// Group R — m1 structural blob-key rewrite
// ════════════════════════════════════════════════════════════════════
console.log("\n── Group R — m1 structural blob-key rewrite ──");

// R1 — rewrites every known blob-ref field, leaves free-text untouched.
{
  const piece = {
    id: "pc_abc123",
    label: "My piece, id is pc_abc123",
    masterFootage: { fileRef: "pc_abc123/master.mp4" },
    storyboard: {
      scenes: [
        {
          composition: "trio",
          primary: {
            imageRef: "pc_abc123/p_img.jpg",
            videoRef: "pc_abc123/p_vid.mp4",
          },
          secondary: {
            imageRef: "pc_abc123/s_img.jpg",
            videoRef: "pc_abc123/s_vid.mp4",
            cssAnimationProps: { image: "pc_abc123/anim.png", duration: 5 },
          },
          tertiary: {
            imageRef: "pc_abc123/t_img.jpg",
            videoRef: "pc_abc123/t_vid.mp4",
          },
          assetSlots: [
            { fileRef: "pc_abc123/slot0.jpg" },
            { fileRef: "pc_abc123/slot1.jpg" },
          ],
        },
      ],
    },
  };
  const specs = [
    { id: "pc_abc123", status: "conflict", resolution: "keep_both", json: piece, assets: [] },
  ];
  const { result, written } = await run(specs, {
    plan: { piecesStoreVersion: 9 },
    targets: {
      localPieces: { pc_abc123: { id: "pc_abc123" } },
      freshPieceIdFn: () => "pc_newid",
    },
  });
  const w = written[0];
  const sc = w?.storyboard?.scenes?.[0];
  assertEq("R1 id === pc_newid", w?.id, "pc_newid");
  assertEq("R1 masterFootage.fileRef", w?.masterFootage?.fileRef, "pc_newid/master.mp4");
  assertEq("R1 primary.imageRef", sc?.primary?.imageRef, "pc_newid/p_img.jpg");
  assertEq("R1 primary.videoRef", sc?.primary?.videoRef, "pc_newid/p_vid.mp4");
  assertEq("R1 secondary.imageRef", sc?.secondary?.imageRef, "pc_newid/s_img.jpg");
  assertEq("R1 secondary.videoRef", sc?.secondary?.videoRef, "pc_newid/s_vid.mp4");
  assertEq(
    "R1 secondary.cssAnimationProps.image",
    sc?.secondary?.cssAnimationProps?.image,
    "pc_newid/anim.png",
  );
  assertEq(
    "R1 secondary.cssAnimationProps.duration preserved",
    sc?.secondary?.cssAnimationProps?.duration,
    5,
  );
  assertEq("R1 tertiary.imageRef", sc?.tertiary?.imageRef, "pc_newid/t_img.jpg");
  assertEq("R1 tertiary.videoRef", sc?.tertiary?.videoRef, "pc_newid/t_vid.mp4");
  assertEq("R1 assetSlots[0].fileRef", sc?.assetSlots?.[0]?.fileRef, "pc_newid/slot0.jpg");
  assertEq("R1 assetSlots[1].fileRef", sc?.assetSlots?.[1]?.fileRef, "pc_newid/slot1.jpg");
  assertEq("R1 scene.composition preserved", sc?.composition, "trio");
  assertEq(
    "R1 free-text label NOT corrupted (only suffix added)",
    w?.label,
    "My piece, id is pc_abc123 (imported)",
  );
  assertEq("R1 no errors", result.errors.length, 0);
}

// R2 — keep_both piece with no blob refs at all: applies cleanly.
{
  const piece = {
    id: "pcR2",
    label: "text only",
    research: { topic: "diamonds, see pcR2 notes" },
    storyboard: { scenes: [{ composition: "solo" }] },
  };
  const specs = [
    { id: "pcR2", status: "conflict", resolution: "keep_both", json: piece, assets: [] },
  ];
  const { result, written } = await run(specs, {
    plan: { piecesStoreVersion: 9 },
    targets: {
      localPieces: { pcR2: { id: "pcR2" } },
      freshPieceIdFn: () => "fresh-r2",
    },
  });
  const w = written[0];
  assertEq("R2 id updated", w?.id, "fresh-r2");
  assertEq("R2 scenes intact (length)", w?.storyboard?.scenes?.length, 1);
  assertEq("R2 scene.composition preserved", w?.storyboard?.scenes?.[0]?.composition, "solo");
  assertEq(
    "R2 free-text research.topic untouched",
    w?.research?.topic,
    "diamonds, see pcR2 notes",
  );
  assertEq("R2 no errors", result.errors.length, 0);
  assertEq("R2 piecesKeptBoth === 1", result.piecesKeptBoth, 1);
}

// ════════════════════════════════════════════════════════════════════
// Group S — m3 asset SHA-256 verification
// ════════════════════════════════════════════════════════════════════
console.log("\n── Group S — m3 asset SHA verification ──");

// S1 — asset bytes match meta digest: piece applies cleanly.
{
  const bytes = new Uint8Array([9, 8, 7, 6, 5]);
  const digest = await sha256HexOf(bytes); // same algo as the module
  const specs = [
    {
      id: "pcS1",
      status: "new",
      json: { id: "pcS1" },
      assets: [jpg("scene0.jpg")],
      assetBytes: new Map([["scene0.jpg", bytes]]),
      meta: validMeta({ "scene0.jpg": digest }),
    },
  ];
  const { result, written } = await run(specs, { plan: { piecesStoreVersion: 9 } });
  assertTrue("S1 piece written", written.some((p) => p.id === "pcS1"));
  assertEq("S1 assetsRestored === 1", result.assetsRestored, 1);
  assertEq("S1 no errors", result.errors.length, 0);
}

// S2 — asset bytes do NOT match meta digest: piece skipped (all-or-nothing).
{
  const bytes = new Uint8Array([1, 1, 1, 1]);
  const specs = [
    {
      id: "pcS2",
      status: "new",
      json: { id: "pcS2" },
      assets: [jpg("scene0.jpg")],
      assetBytes: new Map([["scene0.jpg", bytes]]),
      meta: validMeta({ "scene0.jpg": "a".repeat(64) }), // valid hex, wrong digest
    },
  ];
  const { result, written } = await run(specs, { plan: { piecesStoreVersion: 9 } });
  assertTrue("S2 piece NOT written", !written.some((p) => p.id === "pcS2"));
  assertEq("S2 one error", result.errors.length, 1);
  assertEq(
    "S2 error kind === asset_sha_mismatch",
    result.errors[0]?.kind,
    "asset_sha_mismatch",
  );
  assertEq("S2 error pieceId === pcS2", result.errors[0]?.pieceId, "pcS2");
  assertEq("S2 assetsRestored === 0", result.assetsRestored, 0);
}

// S3 — meta null (older vault): no SHA check, piece applies.
{
  const specs = [
    {
      id: "pcS3",
      status: "new",
      json: { id: "pcS3" },
      assets: [jpg("scene0.jpg")],
      assetBytes: new Map([["scene0.jpg", new Uint8Array([4, 4, 4])]]),
      meta: null,
    },
  ];
  const { result, written } = await run(specs, { plan: { piecesStoreVersion: 9 } });
  assertTrue("S3 piece written", written.some((p) => p.id === "pcS3"));
  assertEq("S3 assetsRestored === 1", result.assetsRestored, 1);
  assertEq("S3 no errors", result.errors.length, 0);
}

// S4 — meta present but no digest recorded for the asset: no check.
{
  const specs = [
    {
      id: "pcS4",
      status: "new",
      json: { id: "pcS4" },
      assets: [jpg("scene0.jpg")],
      assetBytes: new Map([["scene0.jpg", new Uint8Array([7, 7, 7])]]),
      meta: validMeta({}), // empty digest map
    },
  ];
  const { result, written } = await run(specs, { plan: { piecesStoreVersion: 9 } });
  assertTrue("S4 piece written", written.some((p) => p.id === "pcS4"));
  assertEq("S4 assetsRestored === 1", result.assetsRestored, 1);
  assertEq("S4 no errors", result.errors.length, 0);
}

// ════════════════════════════════════════════════════════════════════
// Regression — Phase 1 invariants must still hold
// ════════════════════════════════════════════════════════════════════
console.log("\n── Regression — Phase 1 invariants ──");

// P1 — all putBlobs succeed: new/replace/keep_both commit cleanly at v9.
{
  const specs = [
    { id: "pNew", status: "new", json: { id: "pNew" }, assets: [jpg("a.jpg")] },
    {
      id: "pReplace",
      status: "conflict",
      resolution: "replace",
      json: { id: "pReplace" },
      assets: [jpg("a.jpg"), jpg("b.jpg")],
    },
    {
      id: "pKeepBoth",
      status: "conflict",
      resolution: "keep_both",
      json: { id: "pKeepBoth" },
      assets: [jpg("a.jpg")],
    },
  ];
  const { result, written, blobs } = await run(specs, {
    plan: { piecesStoreVersion: 9 },
    targets: {
      localPieces: {
        pReplace: { id: "pReplace" },
        pKeepBoth: { id: "pKeepBoth" },
      },
    },
  });
  assertTrue("P1 result.fatal undefined", result.fatal === undefined);
  assertEq("P1 piecesAdded === 1", result.piecesAdded, 1);
  assertEq("P1 piecesReplaced === 1", result.piecesReplaced, 1);
  assertEq("P1 piecesKeptBoth === 1", result.piecesKeptBoth, 1);
  assertEq("P1 all 3 pieces written", written.length, 3);
  assertEq("P1 assetsRestored === 4", result.assetsRestored, 4);
  assertEq("P1 four blobs written", blobs.size, 4);
}

// P2 — QuotaExceededError still aborts the apply.
{
  const specs = ["p1", "p2", "p3", "p4", "p5"].map((id) => ({
    id,
    status: "new",
    json: { id },
    assets: [jpg("a.jpg")],
  }));
  const { result, written } = await run(specs, {
    plan: { piecesStoreVersion: 9 },
    targets: { blobControl: new Map([["p3", "quota"]]) },
  });
  assertEq("P2 fatal.kind === quota_exceeded", result.fatal?.kind, "quota_exceeded");
  assertTrue(
    "P2 p1,p2 committed before abort",
    written.some((p) => p.id === "p1") && written.some((p) => p.id === "p2"),
  );
  assertTrue(
    "P2 p3,p4,p5 NOT committed",
    !written.some((p) => ["p3", "p4", "p5"].includes(p.id)),
  );
  assertEq("P2 committedPieceIds === [p1,p2]", result.fatal?.committedPieceIds, [
    "p1",
    "p2",
  ]);
}

// ── Summary ─────────────────────────────────────────────────────────
console.log("");
if (failures > 0) {
  console.error(`\n${failures} test(s) FAILED.`);
  process.exit(1);
} else {
  console.log(`\nAll ${passes} tests passed.`);
}
