// tests/vaultBackupRestore.smoke.mjs
//
// v0.36 Phase B1 — Vault backup + restore smoke.
//
// Exercises createBackup.ts + restoreBackup.ts at their dependency-
// injection seam. We pass in fake stores + an in-memory blob store
// fake; the lib functions don't know they aren't talking to the
// real zustand + IndexedDB. This is the same pattern A4's smoke
// uses (see aiAnimationGeneration.smoke.mjs:602–606) — we cannot
// boot zustand or IDB under tsx, but the contract is exercised by
// passing the same shape the live wiring passes.
//
// Run:
//   tsx tests/vaultBackupRestore.smoke.mjs
//
// Groups (and totals expected):
//   A — createBackup (5 tests)
//   P — planRestore  (5 tests)
//   R — applyRestore (6 tests)
//   RT — full round-trip (3 tests)
// Total: 19 tests, 0 failures expected.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash, webcrypto } from "node:crypto";

// node:crypto exposes a SubtleCrypto on its webcrypto namespace, but
// the modules under test reach for the global `crypto.subtle`. Wire
// it through if the global isn't already set up (it's already there
// in Node 20+, but be defensive).
if (typeof globalThis.crypto === "undefined") {
  globalThis.crypto = webcrypto;
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");
const fixturesDir = join(repoRoot, "tests/fixtures/vault/sample-vault");

// ── Pass / fail helpers (match the codebase smoke style) ──────────
let failures = 0;
let passes = 0;
const groupCounts = { A: 0, P: 0, R: 0, RT: 0 };
function pass(msg) {
  passes += 1;
  const m = msg.match(/^([A-Z]+)\d+\b/);
  if (m && groupCounts[m[1]] !== undefined) groupCounts[m[1]] += 1;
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
async function assertRejects(name, fn) {
  try {
    await fn();
    fail(`${name} (expected to throw, did not)`);
  } catch (_err) {
    pass(name);
  }
}

// ── Load modules under test (tsx resolves .ts dynamically) ─────────

const { createBackup } = await import(
  join(repoRoot, "apps/web/src/lib/vault/createBackup.ts")
);
const { planRestore, applyRestore } = await import(
  join(repoRoot, "apps/web/src/lib/vault/restoreBackup.ts")
);
const {
  assetFilenameFromBlobKey,
  blobKeyFromAssetFilename,
} = await import(join(repoRoot, "apps/web/src/lib/vault/vaultAssetPaths.ts"));

// ── Fixtures ──────────────────────────────────────────────────────

const sampleAiAnimation = JSON.parse(
  readFileSync(join(fixturesDir, "ai-animations/ai_b0test1234ab.json"), "utf8"),
);

const samplePieceOne = JSON.parse(
  readFileSync(join(fixturesDir, "pieces/piece_b0_test_one/piece.json"), "utf8"),
);

const samplePieceTwo = JSON.parse(
  readFileSync(join(fixturesDir, "pieces/piece_b0_test_two/piece.json"), "utf8"),
);

// Sample asset bytes — three short JPEGs and one tiny MP4 stub. The
// vault layer doesn't validate the bytes; it only hashes them. Using
// distinct strings keeps the per-asset hashes distinct so the smoke
// can verify per-asset integrity in A3.
function bytesOf(s) {
  return new TextEncoder().encode(s);
}

// ── Fake store + blob-store builder ───────────────────────────────
//
// Returns a `world` object that bundles the fake state + the
// matching read/write surface expected by createBackup +
// applyRestore. Tests build a world, populate it, run the function
// under test, and assert against the world's resulting state.

function makeWorld() {
  const state = {
    pieces: /** @type {Record<string, any>} */ ({}),
    aiAnimations: /** @type {Record<string, any>} */ ({}),
    blobs: /** @type {Map<string, { bytes: Uint8Array; mime: string }>} */ (
      new Map()
    ),
  };

  /** @type {import("../apps/web/src/lib/vault/createBackup.ts").BackupSources} */
  const sources = {
    pieces: state.pieces,
    aiAnimations: state.aiAnimations,
    listBlobKeysForPiece: async (pieceId) => {
      const prefix = `${pieceId}/`;
      return [...state.blobs.keys()].filter((k) => k.startsWith(prefix));
    },
    getBlob: async (key) => {
      const entry = state.blobs.get(key);
      if (!entry) return null;
      // Minimal Blob-like with .type and .arrayBuffer(). createBackup
      // uses both; node 20 has a Blob global but we wrap explicitly
      // for clarity.
      return new Blob([entry.bytes], { type: entry.mime });
    },
    appVersion: "0.36.0-smoke",
    piecesStoreVersion: 9,
    aiAnimationsStoreVersion: 1,
    rendererDefaultFormatVersion: "v29",
    // Deterministic clock so manifest createdAt is stable in tests.
    now: () => new Date("2026-05-15T10:00:00.000Z"),
  };

  let pieceIdCounter = 0;
  let aiIdCounter = 0;
  /** @type {import("../apps/web/src/lib/vault/restoreBackup.ts").RestoreWriteTargets} */
  const targets = {
    localPieces: state.pieces,
    localAiAnimations: state.aiAnimations,
    upsertPiece: (piece) => {
      state.pieces[piece.id] = piece;
    },
    upsertAiAnimation: (anim) => {
      state.aiAnimations[anim.id] = anim;
    },
    putBlob: async (key, blob) => {
      const buf = new Uint8Array(await blob.arrayBuffer());
      state.blobs.set(key, { bytes: buf, mime: blob.type || "" });
    },
    freshPieceId: () => {
      pieceIdCounter += 1;
      return `piece_imp_${String(pieceIdCounter).padStart(8, "0")}`;
    },
    freshAiAnimationId: () => {
      aiIdCounter += 1;
      // Must satisfy /^ai_[a-z0-9]{12}$/.
      const suffix = `imp${String(aiIdCounter).padStart(9, "0")}`;
      return `ai_${suffix}`;
    },
  };

  return { state, sources, targets };
}

function seedPiece(world, piece) {
  world.state.pieces[piece.id] = piece;
}
function seedAi(world, anim) {
  world.state.aiAnimations[anim.id] = anim;
}
function seedBlob(world, key, bytes, mime) {
  world.state.blobs.set(key, { bytes, mime });
}

// Helper: produce a unique JPEG-bytes-ish payload per piece+slot.
function jpegBytes(label) {
  return bytesOf(`fake-jpeg-bytes:${label}`);
}

// Helper: JSZip-load a Blob and inspect it.
const JSZipModule = await import("jszip");
const JSZip = JSZipModule.default ?? JSZipModule;

async function unpackBackup(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const z = await new JSZip().loadAsync(buf);
  /** @type {Record<string, Uint8Array | string>} */
  const files = {};
  for (const path of Object.keys(z.files)) {
    const entry = z.files[path];
    if (entry.dir) continue;
    files[path] = await entry.async("uint8array");
  }
  return { zip: z, files };
}

function sha256HexNode(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

// ─────────────────────────────────────────────────────────────────
// Group A — createBackup
// ─────────────────────────────────────────────────────────────────
console.log("\n── Group A — createBackup ──");

// A1: Empty stores → manifest + README only, empty pieces[]/ai[].
{
  const world = makeWorld();
  const { blob } = await createBackup(world.sources);
  const { files } = await unpackBackup(blob);
  assertTrue(
    "A1 empty backup contains manifest.json",
    "manifest.json" in files,
  );
  assertTrue("A1 empty backup contains README.md", "README.md" in files);
  const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"]));
  assertEq("A1 manifest.pieces is []", manifest.pieces, []);
  assertEq("A1 manifest.aiAnimations is []", manifest.aiAnimations, []);
}

// A2: 2 pieces, 5 assets, 1 referenced AI animation → all files present.
{
  const world = makeWorld();
  seedPiece(world, samplePieceOne);
  seedPiece(world, samplePieceTwo);
  seedAi(world, sampleAiAnimation);
  // 3 assets for piece one
  seedBlob(
    world,
    "piece_b0_test_one/master",
    bytesOf("master-bytes"),
    "video/mp4",
  );
  seedBlob(
    world,
    "piece_b0_test_one/scene-s1-primary",
    jpegBytes("p1-s1"),
    "image/jpeg",
  );
  seedBlob(
    world,
    "piece_b0_test_one/scene-s2-secondary",
    jpegBytes("p1-s2"),
    "image/jpeg",
  );
  // 2 assets for piece two
  seedBlob(
    world,
    "piece_b0_test_two/master",
    bytesOf("master-2"),
    "video/mp4",
  );
  seedBlob(
    world,
    "piece_b0_test_two/scene-extra",
    jpegBytes("p2-extra"),
    "image/jpeg",
  );

  const { blob } = await createBackup(world.sources);
  const { files } = await unpackBackup(blob);

  assertTrue(
    "A2 piece_b0_test_one/piece.json present",
    "pieces/piece_b0_test_one/piece.json" in files,
  );
  assertTrue(
    "A2 piece_b0_test_one/meta.json present",
    "pieces/piece_b0_test_one/meta.json" in files,
  );
  assertTrue(
    "A2 piece_b0_test_one/assets/master.mp4 present",
    "pieces/piece_b0_test_one/assets/master.mp4" in files,
  );
  assertTrue(
    "A2 piece_b0_test_one/assets/scene-s1-primary.jpg present",
    "pieces/piece_b0_test_one/assets/scene-s1-primary.jpg" in files,
  );
  assertTrue(
    "A2 piece_b0_test_two/piece.json present",
    "pieces/piece_b0_test_two/piece.json" in files,
  );
  assertTrue(
    "A2 ai-animations/ai_b0test1234ab.json present",
    "ai-animations/ai_b0test1234ab.json" in files,
  );
}

// A3: Manifest hashes match the bytes actually written.
{
  const world = makeWorld();
  seedPiece(world, samplePieceOne);
  seedAi(world, sampleAiAnimation);
  seedBlob(
    world,
    "piece_b0_test_one/master",
    bytesOf("a3-master"),
    "video/mp4",
  );
  seedBlob(
    world,
    "piece_b0_test_one/scene-s1-primary",
    jpegBytes("a3-s1"),
    "image/jpeg",
  );
  seedBlob(
    world,
    "piece_b0_test_one/scene-s2-secondary",
    jpegBytes("a3-s2"),
    "image/jpeg",
  );

  const { blob } = await createBackup(world.sources);
  const { files } = await unpackBackup(blob);
  const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"]));

  const pieceJsonHash = sha256HexNode(
    files["pieces/piece_b0_test_one/piece.json"],
  );
  const manifestPieceEntry = manifest.pieces.find(
    (p) => p.id === "piece_b0_test_one",
  );
  assertEq(
    "A3 manifest pieceJsonSha256 matches actual bytes",
    manifestPieceEntry.pieceJsonSha256,
    pieceJsonHash,
  );

  const aiJsonHash = sha256HexNode(
    files["ai-animations/ai_b0test1234ab.json"],
  );
  const manifestAiEntry = manifest.aiAnimations.find(
    (a) => a.id === "ai_b0test1234ab",
  );
  assertEq(
    "A3 manifest aiAnimations.jsonSha256 matches actual bytes",
    manifestAiEntry.jsonSha256,
    aiJsonHash,
  );

  // Per-asset hashes in meta.json match.
  const meta = JSON.parse(
    new TextDecoder().decode(files["pieces/piece_b0_test_one/meta.json"]),
  );
  const masterHash = sha256HexNode(
    files["pieces/piece_b0_test_one/assets/master.mp4"],
  );
  assertEq(
    "A3 meta.assetSha256s.master.mp4 matches actual bytes",
    meta.assetSha256s["master.mp4"],
    masterHash,
  );
}

// A4: AI animations NOT referenced by any included piece are EXCLUDED.
{
  const world = makeWorld();
  // piece_b0_test_two has no AI references — see the fixture's
  // referencedAiAnimationIds: [].
  seedPiece(world, samplePieceTwo);
  seedAi(world, sampleAiAnimation); // orphan from this piece's POV
  const { blob } = await createBackup(world.sources);
  const { files } = await unpackBackup(blob);
  assertTrue(
    "A4 orphan AI animation NOT in backup zip",
    !("ai-animations/ai_b0test1234ab.json" in files),
  );
  const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"]));
  assertEq("A4 manifest.aiAnimations is []", manifest.aiAnimations, []);
}

// A5: opts.pieceIds restricts the backup AND filters AI references.
{
  const world = makeWorld();
  seedPiece(world, samplePieceOne);
  seedPiece(world, samplePieceTwo);
  seedAi(world, sampleAiAnimation);
  const { blob } = await createBackup(world.sources, {
    pieceIds: ["piece_b0_test_two"],
  });
  const { files } = await unpackBackup(blob);
  assertTrue(
    "A5 only requested piece is included",
    "pieces/piece_b0_test_two/piece.json" in files &&
      !("pieces/piece_b0_test_one/piece.json" in files),
  );
  assertTrue(
    "A5 AI animation referenced only by excluded piece is dropped",
    !("ai-animations/ai_b0test1234ab.json" in files),
  );
}

// ─────────────────────────────────────────────────────────────────
// Group P — planRestore
// ─────────────────────────────────────────────────────────────────
console.log("\n── Group P — planRestore ──");

// Helper: build a backup from a fully-seeded world, return the blob.
async function makeBackupBlob(world) {
  return (await createBackup(world.sources)).blob;
}

// P1: Plan a backup of an empty world → all entries "new", 0 conflicts.
{
  const writer = makeWorld();
  seedPiece(writer, samplePieceOne);
  seedPiece(writer, samplePieceTwo);
  seedAi(writer, sampleAiAnimation);
  seedBlob(writer, "piece_b0_test_one/master", bytesOf("p1m"), "video/mp4");
  const blob = await makeBackupBlob(writer);

  const reader = makeWorld(); // empty reader state
  const plan = await planRestore(blob, {
    localPieces: reader.state.pieces,
    localAiAnimations: reader.state.aiAnimations,
  });
  const allNew = plan.pieces.every((p) => p.status === "new");
  assertTrue("P1 all plan pieces classified as new", allNew);
  const allAiNew = plan.aiAnimations.every((a) => a.status === "new");
  assertTrue("P1 all plan AI animations classified as new", allAiNew);
}

// P2: Plan against a reader that has piece_b0_test_one → conflict.
{
  const writer = makeWorld();
  seedPiece(writer, samplePieceOne);
  seedPiece(writer, samplePieceTwo);
  const blob = await makeBackupBlob(writer);

  const reader = makeWorld();
  seedPiece(reader, samplePieceOne); // pre-existing
  const plan = await planRestore(blob, {
    localPieces: reader.state.pieces,
    localAiAnimations: reader.state.aiAnimations,
  });
  const one = plan.pieces.find((p) => p.id === "piece_b0_test_one");
  const two = plan.pieces.find((p) => p.id === "piece_b0_test_two");
  assertTrue("P2 colliding piece classified as conflict", one.status === "conflict");
  assertTrue("P2 non-colliding piece classified as new", two.status === "new");
}

// P3: Plan a zip with no manifest.json → throws.
{
  const fakeZip = new JSZip();
  fakeZip.file("random.txt", "no manifest here");
  const blob = await fakeZip.generateAsync({ type: "blob" });
  await assertRejects("P3 zip without manifest.json throws", async () => {
    await planRestore(blob, { localPieces: {}, localAiAnimations: {} });
  });
}

// P4: Plan a zip whose manifest fails the zod schema → throws.
{
  const fakeZip = new JSZip();
  fakeZip.file(
    "manifest.json",
    JSON.stringify({ vaultSchemaVersion: 999, garbage: true }),
  );
  const blob = await fakeZip.generateAsync({ type: "blob" });
  await assertRejects("P4 zip with malformed manifest throws", async () => {
    await planRestore(blob, { localPieces: {}, localAiAnimations: {} });
  });
}

// P5: totalAssets + totalSizeBytes reflect actual zip contents.
{
  const writer = makeWorld();
  seedPiece(writer, samplePieceOne);
  seedBlob(writer, "piece_b0_test_one/master", bytesOf("hello-bytes"), "video/mp4");
  seedBlob(writer, "piece_b0_test_one/scene-s1-primary", jpegBytes("a"), "image/jpeg");
  const blob = await makeBackupBlob(writer);

  const reader = makeWorld();
  const plan = await planRestore(blob, {
    localPieces: reader.state.pieces,
    localAiAnimations: reader.state.aiAnimations,
  });
  assertEq("P5 totalAssets reflects two seeded blobs", plan.totalAssets, 2);
  assertTrue(
    "P5 totalSizeBytes > 0",
    plan.totalSizeBytes > 0,
    `got ${plan.totalSizeBytes}`,
  );
}

// ─────────────────────────────────────────────────────────────────
// Group R — applyRestore
// ─────────────────────────────────────────────────────────────────
console.log("\n── Group R — applyRestore ──");

// R1: Apply with all resolutions = "skip" → no writes.
//      We construct a writer with one piece, a reader that already
//      has the same piece (so it's a conflict), and resolve "skip".
{
  const writer = makeWorld();
  seedPiece(writer, samplePieceOne);
  const blob = await makeBackupBlob(writer);

  const reader = makeWorld();
  seedPiece(reader, { ...samplePieceOne }); // pre-existing
  const plan = await planRestore(blob, {
    localPieces: reader.state.pieces,
    localAiAnimations: reader.state.aiAnimations,
  });
  const resolutions = {
    pieceResolutions: { piece_b0_test_one: "skip" },
    aiAnimationResolutions: {},
  };
  const result = await applyRestore(blob, plan, resolutions, reader.targets);
  assertEq("R1 piecesSkipped === 1", result.piecesSkipped, 1);
  assertEq("R1 piecesAdded === 0", result.piecesAdded, 0);
  assertEq("R1 piecesReplaced === 0", result.piecesReplaced, 0);
  // The skipped piece's original local state is unchanged (we didn't
  // overwrite it with the vault's copy).
}

// R2: Apply a new piece → store + assets populate.
{
  const writer = makeWorld();
  seedPiece(writer, samplePieceOne);
  seedBlob(writer, "piece_b0_test_one/master", bytesOf("R2-master"), "video/mp4");
  seedBlob(
    writer,
    "piece_b0_test_one/scene-s1-primary",
    jpegBytes("R2-s1"),
    "image/jpeg",
  );
  const blob = await makeBackupBlob(writer);

  const reader = makeWorld();
  const plan = await planRestore(blob, {
    localPieces: reader.state.pieces,
    localAiAnimations: reader.state.aiAnimations,
  });
  const result = await applyRestore(
    blob,
    plan,
    { pieceResolutions: {}, aiAnimationResolutions: {} },
    reader.targets,
  );
  assertEq("R2 piecesAdded === 1", result.piecesAdded, 1);
  assertTrue(
    "R2 piece present in reader's pieces map",
    "piece_b0_test_one" in reader.state.pieces,
  );
  assertTrue(
    "R2 master blob restored",
    reader.state.blobs.has("piece_b0_test_one/master"),
  );
  assertTrue(
    "R2 scene-s1-primary blob restored",
    reader.state.blobs.has("piece_b0_test_one/scene-s1-primary"),
  );
}

// R3: Apply with resolution "replace" → local overwritten.
{
  const writer = makeWorld();
  // Vault piece — same id but different label.
  const vaultPiece = {
    ...samplePieceOne,
    label: "VAULT version",
    updatedAt: "2026-04-20T11:00:00.000Z",
  };
  seedPiece(writer, vaultPiece);
  const blob = await makeBackupBlob(writer);

  const reader = makeWorld();
  seedPiece(reader, {
    ...samplePieceOne,
    label: "LOCAL version",
    updatedAt: "2026-04-19T09:00:00.000Z",
  });
  const plan = await planRestore(blob, {
    localPieces: reader.state.pieces,
    localAiAnimations: reader.state.aiAnimations,
  });
  const result = await applyRestore(
    blob,
    plan,
    {
      pieceResolutions: { piece_b0_test_one: "replace" },
      aiAnimationResolutions: {},
    },
    reader.targets,
  );
  assertEq("R3 piecesReplaced === 1", result.piecesReplaced, 1);
  assertEq(
    "R3 reader's piece now has VAULT label",
    reader.state.pieces.piece_b0_test_one.label,
    "VAULT version",
  );
}

// R4: keep_both → original survives, new copy added with fresh id.
{
  const writer = makeWorld();
  seedPiece(writer, {
    ...samplePieceOne,
    label: "From vault",
  });
  const blob = await makeBackupBlob(writer);

  const reader = makeWorld();
  seedPiece(reader, { ...samplePieceOne, label: "Local original" });
  const plan = await planRestore(blob, {
    localPieces: reader.state.pieces,
    localAiAnimations: reader.state.aiAnimations,
  });
  const result = await applyRestore(
    blob,
    plan,
    {
      pieceResolutions: { piece_b0_test_one: "keep_both" },
      aiAnimationResolutions: {},
    },
    reader.targets,
  );
  assertEq("R4 piecesKeptBoth === 1", result.piecesKeptBoth, 1);
  assertEq(
    "R4 local original preserved",
    reader.state.pieces.piece_b0_test_one.label,
    "Local original",
  );
  const importedIds = Object.keys(reader.state.pieces).filter(
    (id) => id !== "piece_b0_test_one",
  );
  assertEq("R4 exactly one imported copy added", importedIds.length, 1);
  const imported = reader.state.pieces[importedIds[0]];
  assertTrue(
    "R4 imported copy has different id",
    imported.id !== "piece_b0_test_one",
  );
  assertTrue(
    "R4 imported copy label has (imported) suffix",
    /\(imported\)$/.test(imported.label ?? ""),
  );
}

// R5: AI animation with sanitizer-rejecting content → rejected, not added.
{
  const writer = makeWorld();
  seedPiece(writer, samplePieceOne); // references ai_b0test1234ab
  // Tampered AI animation with a <script> tag in the html — the
  // sanitizer's html gate rejects this.
  const tampered = {
    ...sampleAiAnimation,
    html: '<div data-anim-id="ai_b0test1234ab"><script>alert(1)</script></div>',
  };
  seedAi(writer, tampered);
  const blob = await makeBackupBlob(writer);

  const reader = makeWorld();
  const plan = await planRestore(blob, {
    localPieces: reader.state.pieces,
    localAiAnimations: reader.state.aiAnimations,
  });
  const result = await applyRestore(
    blob,
    plan,
    { pieceResolutions: {}, aiAnimationResolutions: {} },
    reader.targets,
  );
  assertTrue(
    "R5 tampered animation appears in aiAnimationsRejected",
    result.aiAnimationsRejected.some((r) => r.id === "ai_b0test1234ab"),
  );
  assertTrue(
    "R5 tampered animation NOT added to store",
    !("ai_b0test1234ab" in reader.state.aiAnimations),
  );
  assertEq("R5 aiAnimationsAdded === 0", result.aiAnimationsAdded, 0);
}

// R6: piece.json SHA-256 mismatch (corrupted zip) → that piece errored,
//     others proceed.
{
  // Build a "good" backup, then mutate one piece's bytes inside the
  // zip without updating the manifest's hash. Apply should error on
  // the corrupted one but still apply the clean one.
  const writer = makeWorld();
  seedPiece(writer, samplePieceOne);
  seedPiece(writer, samplePieceTwo);
  const goodBlob = await makeBackupBlob(writer);

  // Reopen and corrupt.
  const z = await new JSZip().loadAsync(await goodBlob.arrayBuffer());
  z.file(
    "pieces/piece_b0_test_one/piece.json",
    JSON.stringify({ ...samplePieceOne, label: "TAMPERED" }, null, 2),
  );
  // manifest.pieces[0].pieceJsonSha256 is now WRONG for piece one.
  const corruptedBlob = await z.generateAsync({ type: "blob" });

  const reader = makeWorld();
  const plan = await planRestore(corruptedBlob, {
    localPieces: reader.state.pieces,
    localAiAnimations: reader.state.aiAnimations,
  });
  const result = await applyRestore(
    corruptedBlob,
    plan,
    { pieceResolutions: {}, aiAnimationResolutions: {} },
    reader.targets,
  );
  assertTrue(
    "R6 corrupted piece appears in errors[]",
    result.errors.some(
      (e) => e.pieceId === "piece_b0_test_one" && e.kind === "piece_sha_mismatch",
    ),
  );
  assertTrue(
    "R6 clean piece still applied",
    "piece_b0_test_two" in reader.state.pieces,
  );
}

// ─────────────────────────────────────────────────────────────────
// Group RT — Full round-trip
// ─────────────────────────────────────────────────────────────────
console.log("\n── Group RT — Full round-trip ──");

// RT1 (the load-bearing one): create → reset → restore → state matches.
{
  const writer = makeWorld();
  seedPiece(writer, samplePieceOne);
  seedPiece(writer, samplePieceTwo);
  seedAi(writer, sampleAiAnimation);
  seedBlob(writer, "piece_b0_test_one/master", bytesOf("RT1-m"), "video/mp4");
  seedBlob(
    writer,
    "piece_b0_test_one/scene-s1-primary",
    jpegBytes("RT1-s1"),
    "image/jpeg",
  );
  seedBlob(
    writer,
    "piece_b0_test_one/scene-s2-secondary",
    jpegBytes("RT1-s2"),
    "image/jpeg",
  );
  seedBlob(writer, "piece_b0_test_two/master", bytesOf("RT1-2m"), "video/mp4");

  // Snapshot before the round-trip.
  const beforePieces = JSON.stringify(writer.state.pieces);
  const beforeAi = JSON.stringify(writer.state.aiAnimations);
  const beforeBlobMap = {};
  for (const [k, v] of writer.state.blobs.entries()) {
    beforeBlobMap[k] = sha256HexNode(v.bytes);
  }

  const { blob } = await createBackup(writer.sources);

  // "Reset all stores" — fresh empty world.
  const restorer = makeWorld();
  const plan = await planRestore(blob, {
    localPieces: restorer.state.pieces,
    localAiAnimations: restorer.state.aiAnimations,
  });
  const result = await applyRestore(
    blob,
    plan,
    { pieceResolutions: {}, aiAnimationResolutions: {} },
    restorer.targets,
  );

  assertEq("RT1 piecesAdded matches writer count", result.piecesAdded, 2);
  assertEq("RT1 aiAnimationsAdded === 1", result.aiAnimationsAdded, 1);
  assertEq("RT1 no errors", result.errors.length, 0);

  // Compare state.
  assertEq(
    "RT1 pieces map matches pre-backup snapshot",
    JSON.stringify(restorer.state.pieces),
    beforePieces,
  );
  assertEq(
    "RT1 aiAnimations map matches pre-backup snapshot",
    JSON.stringify(restorer.state.aiAnimations),
    beforeAi,
  );
  // Blobs: hash-equal per key.
  const afterBlobMap = {};
  for (const [k, v] of restorer.state.blobs.entries()) {
    afterBlobMap[k] = sha256HexNode(v.bytes);
  }
  assertEq(
    "RT1 blob hashes match pre-backup snapshot",
    afterBlobMap,
    beforeBlobMap,
  );
}

// RT2: keep_both round-trip on a non-empty restorer → both copies survive.
{
  const writer = makeWorld();
  seedPiece(writer, { ...samplePieceOne, label: "ORIGINAL" });
  const { blob } = await createBackup(writer.sources);

  // Restorer already has the same id with a different label.
  const restorer = makeWorld();
  seedPiece(restorer, { ...samplePieceOne, label: "PRE-RESTORE LOCAL" });
  const plan = await planRestore(blob, {
    localPieces: restorer.state.pieces,
    localAiAnimations: restorer.state.aiAnimations,
  });
  const result = await applyRestore(
    blob,
    plan,
    {
      pieceResolutions: { piece_b0_test_one: "keep_both" },
      aiAnimationResolutions: {},
    },
    restorer.targets,
  );
  assertEq("RT2 piecesKeptBoth === 1", result.piecesKeptBoth, 1);
  assertEq(
    "RT2 restorer now has 2 pieces total",
    Object.keys(restorer.state.pieces).length,
    2,
  );
  assertEq(
    "RT2 PRE-RESTORE LOCAL label preserved",
    restorer.state.pieces.piece_b0_test_one.label,
    "PRE-RESTORE LOCAL",
  );
}

// RT3: skip resolution preserves local modifications.
{
  const writer = makeWorld();
  seedPiece(writer, { ...samplePieceOne, label: "VAULT" });
  const { blob } = await createBackup(writer.sources);

  const restorer = makeWorld();
  seedPiece(restorer, { ...samplePieceOne, label: "LOCAL MOD" });
  const plan = await planRestore(blob, {
    localPieces: restorer.state.pieces,
    localAiAnimations: restorer.state.aiAnimations,
  });
  await applyRestore(
    blob,
    plan,
    {
      pieceResolutions: { piece_b0_test_one: "skip" },
      aiAnimationResolutions: {},
    },
    restorer.targets,
  );
  assertEq(
    "RT3 local modification survived skip",
    restorer.state.pieces.piece_b0_test_one.label,
    "LOCAL MOD",
  );
}

// ─────────────────────────────────────────────────────────────────
// Asset-path helper smokes (free)
// ─────────────────────────────────────────────────────────────────
{
  const f = assetFilenameFromBlobKey(
    "piece_x/scene-s1-primary",
    "piece_x",
    "image/jpeg",
  );
  assertEq(
    "filename derivation produces scene-s1-primary.jpg",
    f,
    "scene-s1-primary.jpg",
  );
  const k = blobKeyFromAssetFilename("scene-s1-primary.jpg", "piece_y");
  assertEq(
    "reverse derivation reconstructs blob key",
    k,
    "piece_y/scene-s1-primary",
  );
}

// ─────────────────────────────────────────────────────────────────
// Summary
// ─────────────────────────────────────────────────────────────────
console.log("");
console.log(
  `Group A: ${groupCounts.A} passed; Group P: ${groupCounts.P} passed; ` +
    `Group R: ${groupCounts.R} passed; Group RT: ${groupCounts.RT} passed.`,
);
console.log(`TOTAL: ${passes} passed, ${failures} failed.`);

if (failures > 0) {
  process.exit(1);
}
