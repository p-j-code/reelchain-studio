// tests/vaultSchema.smoke.mjs
//
// v0.33 Phase B0 — Vault schema structural smoke.
//
// Validates the hand-authored fixture vault at
// tests/fixtures/vault/sample-vault/ against the contract defined in
// packages/shared/src/vault/vaultTypes.ts. Phase B0 is artifact-first:
// there is no writer, no reader, no zip library, no zod validator.
// This smoke IS the validator for the B0 contract.
//
// What this smoke does NOT do:
//   - Run any zip library. B1 introduces fflate/jszip; nothing zipped
//     here.
//   - Open a FileSystemDirectoryHandle. B2 introduces the FSA path;
//     this smoke is plain Node fs.
//   - Mutate the fixture. Read-only validation only.
//   - Render anything. The pieces in the fixture are minimal valid
//     ContentPiece shapes — NOT renderable end-to-end. The vault
//     layer does not depend on rendering.
//
// Run:
//   tsx tests/vaultSchema.smoke.mjs
// or
//   node tests/vaultSchema.smoke.mjs
//
// (No TypeScript in this file — the .mjs convention matches every
// other tests/*.smoke.mjs in the tree. The shared vaultTypes.ts is
// consumed by the typecheck pass, not by this runtime smoke.)

import { readFileSync, readdirSync, statSync, lstatSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join, relative, sep } from "node:path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = join(__dirname, "..");
const vaultRoot = join(repoRoot, "tests/fixtures/vault/sample-vault");

// ── Pass / fail helpers (match aiAnimationContract.smoke.mjs style) ──
let failures = 0;
let passes = 0;
const groupCounts = { A: 0, P: 0, AI: 0, X: 0 };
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
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}

// ── Constants mirrored from packages/shared/src/vault/vaultTypes.ts ──
// We mirror rather than import to keep this smoke runnable as plain
// .mjs without a tsx import of the workspace package.
const VAULT_SCHEMA_VERSION = 1;
const VAULT_PIECE_META_SCHEMA_VERSION = 1;
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;
const ISO_TS_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

// MIME → extension table mirrored from the derivation rule JSDoc.
const MIME_EXT_TABLE = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};
const ALLOWED_ASSET_EXTS = new Set([
  ...Object.values(MIME_EXT_TABLE),
  "bin",
]);

// ── Helpers ─────────────────────────────────────────────────────────
function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function isValidIso(s) {
  if (typeof s !== "string") return false;
  if (!ISO_TS_REGEX.test(s)) return false;
  const t = Date.parse(s);
  return !Number.isNaN(t);
}

function readJson(absPath) {
  const raw = readFileSync(absPath, "utf8");
  return JSON.parse(raw);
}

function listDirs(absPath) {
  return readdirSync(absPath, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
}

function listFiles(absPath) {
  return readdirSync(absPath, { withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => e.name);
}

// Walk every entry under absRoot; yield {path, entry}.
function* walkAll(absRoot) {
  const stack = [absRoot];
  while (stack.length > 0) {
    const dir = stack.pop();
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      yield { path: p, entry };
      if (entry.isDirectory()) stack.push(p);
    }
  }
}

// Compute the set of AI animation ids referenced by a parsed piece.
// Walks every scene's primary/secondary/tertiary VisualSource and
// collects cssAnimationId values matching /^ai_[a-z0-9]{12}$/. This
// mirrors the derivation rule documented in
// packages/shared/src/vault/vaultTypes.ts (the manifest's
// referencedAiAnimationIds field).
function referencedAiIdsForPiece(piece) {
  const out = new Set();
  const scenes = piece?.storyboard?.scenes ?? [];
  for (const scene of scenes) {
    for (const paneKey of ["primary", "secondary", "tertiary"]) {
      const pane = scene[paneKey];
      if (!pane || typeof pane !== "object") continue;
      const id = pane.cssAnimationId;
      if (typeof id === "string" && /^ai_[a-z0-9]{12}$/.test(id)) {
        out.add(id);
      }
    }
  }
  return out;
}

// ── Load the manifest ───────────────────────────────────────────────
const manifestPath = join(vaultRoot, "manifest.json");

let manifest;
try {
  manifest = readJson(manifestPath);
  pass("A1 manifest.json parses as JSON");
} catch (err) {
  fail(`A1 manifest.json parses as JSON (${err.message})`);
  // Without a manifest there's nothing else to validate. Bail.
  console.error(`\nSmoke aborted: cannot load manifest.json. See above.`);
  process.exit(1);
}

// ── Group A — Manifest shape ────────────────────────────────────────
assertTrue(
  "A2 manifest top-level shape matches VaultManifest",
  manifest &&
    typeof manifest === "object" &&
    typeof manifest.vaultSchemaVersion === "number" &&
    typeof manifest.createdAt === "string" &&
    typeof manifest.lastSyncedAt === "string" &&
    typeof manifest.client === "object" &&
    Array.isArray(manifest.pieces) &&
    Array.isArray(manifest.aiAnimations),
);

assertEq(
  "A3 vaultSchemaVersion === 1",
  manifest.vaultSchemaVersion,
  VAULT_SCHEMA_VERSION,
);

assertTrue(
  "A4 createdAt + lastSyncedAt are valid ISO timestamps",
  isValidIso(manifest.createdAt) && isValidIso(manifest.lastSyncedAt),
  `createdAt=${manifest.createdAt} lastSyncedAt=${manifest.lastSyncedAt}`,
);

assertTrue(
  "A5 client.appVersion is a non-empty string",
  typeof manifest.client?.appVersion === "string" &&
    manifest.client.appVersion.length > 0,
  `got ${JSON.stringify(manifest.client?.appVersion)}`,
);

// Belt-and-braces on the rest of the client block — not numbered
// because the prompt lists A1–A5 only; counts as supplementary.
assertTrue(
  "A5+ client store-version fields are non-negative integers",
  Number.isInteger(manifest.client?.piecesStoreVersion) &&
    manifest.client.piecesStoreVersion >= 0 &&
    Number.isInteger(manifest.client?.aiAnimationsStoreVersion) &&
    manifest.client.aiAnimationsStoreVersion >= 0,
);

// ── Group P — Per-piece consistency ─────────────────────────────────
const piecesDir = join(vaultRoot, "pieces");
const piecesOnDisk = listDirs(piecesDir);
const manifestPieceIds = manifest.pieces.map((p) => p.id);

// P1 — every manifest entry has a disk directory
{
  const missing = manifestPieceIds.filter(
    (id) => !piecesOnDisk.includes(id),
  );
  assertTrue(
    "P1 every manifest.pieces entry has a pieces/<id>/ directory",
    missing.length === 0,
    missing.length ? `missing: ${missing.join(", ")}` : "",
  );
}

// P2 — every disk directory has a manifest entry
{
  const orphans = piecesOnDisk.filter(
    (id) => !manifestPieceIds.includes(id),
  );
  assertTrue(
    "P2 every pieces/<id>/ directory has a manifest.pieces entry",
    orphans.length === 0,
    orphans.length ? `orphan dirs: ${orphans.join(", ")}` : "",
  );
}

// Per-piece checks for P3..P7
for (const entry of manifest.pieces) {
  const pieceDir = join(piecesDir, entry.id);
  const piecePath = join(pieceDir, "piece.json");
  const metaPath = join(pieceDir, "meta.json");

  let piece;
  let pieceBytes;
  let parseOk = true;
  try {
    pieceBytes = readFileSync(piecePath);
    piece = JSON.parse(pieceBytes.toString("utf8"));
  } catch (err) {
    parseOk = false;
    fail(`P3 piece.json parse failed for ${entry.id}: ${err.message}`);
  }

  if (parseOk) {
    // P3 — id field matches directory name
    assertEq(`P3[${entry.id}] piece.id === directory name`, piece.id, entry.id);

    // P4 — rendererFormatVersion matches manifest
    const rendererFV = piece.rendererFormatVersion ?? "v26";
    assertEq(
      `P4[${entry.id}] rendererFormatVersion matches manifest`,
      rendererFV,
      entry.rendererFormatVersion,
    );

    // P5 — scene count matches manifest
    const sceneCount = piece?.storyboard?.scenes?.length ?? 0;
    assertEq(
      `P5[${entry.id}] storyboard.scenes.length matches manifest.sceneCount`,
      sceneCount,
      entry.sceneCount,
    );

    // P7 — pieceJsonSha256 matches the actual bytes
    const actualSha = sha256Hex(pieceBytes);
    assertEq(
      `P7[${entry.id}] manifest.pieceJsonSha256 matches piece.json bytes`,
      actualSha,
      entry.pieceJsonSha256,
    );

    // Bonus: referencedAiAnimationIds in manifest matches what the
    // piece actually references (not numbered in the brief but the
    // cross-reference smoke would be toothless without it).
    const declared = new Set(entry.referencedAiAnimationIds);
    const computed = referencedAiIdsForPiece(piece);
    const equalSets =
      declared.size === computed.size &&
      [...declared].every((id) => computed.has(id));
    assertTrue(
      `P7+[${entry.id}] manifest.referencedAiAnimationIds equals walked-from-piece set`,
      equalSets,
      `declared=${[...declared].join(",")} computed=${[...computed].join(",")}`,
    );
  }

  // P6 — meta.json shape
  let meta;
  let metaParseOk = true;
  try {
    meta = readJson(metaPath);
  } catch (err) {
    metaParseOk = false;
    fail(`P6 meta.json parse failed for ${entry.id}: ${err.message}`);
  }
  if (metaParseOk) {
    assertEq(
      `P6[${entry.id}] meta.json metaSchemaVersion === 1`,
      meta.metaSchemaVersion,
      VAULT_PIECE_META_SCHEMA_VERSION,
    );
    assertTrue(
      `P6+[${entry.id}] meta firstSyncedAt + lastSyncedAt valid ISO`,
      isValidIso(meta.firstSyncedAt) && isValidIso(meta.lastSyncedAt),
    );
    assertTrue(
      `P6++[${entry.id}] meta.assetSha256s every value matches SHA-256 regex`,
      meta.assetSha256s &&
        typeof meta.assetSha256s === "object" &&
        Object.values(meta.assetSha256s).every((v) =>
          SHA256_HEX_REGEX.test(v),
        ),
    );

    // Extra: every asset file on disk has a meta entry, and every
    // meta entry has a matching asset file with matching hash.
    const assetsDir = join(pieceDir, "assets");
    const onDisk = listFiles(assetsDir).sort();
    const metaKeys = Object.keys(meta.assetSha256s).sort();
    assertEq(
      `P6+++[${entry.id}] meta.assetSha256s keys equal assets/ filenames`,
      JSON.stringify(metaKeys),
      JSON.stringify(onDisk),
    );
    // Every asset's meta hash matches the actual bytes
    let allHashesMatch = true;
    for (const f of onDisk) {
      const bytes = readFileSync(join(assetsDir, f));
      const sha = sha256Hex(bytes);
      if (sha !== meta.assetSha256s[f]) {
        allHashesMatch = false;
        fail(
          `P6++++[${entry.id}] asset hash mismatch for ${f}: expected ${meta.assetSha256s[f]}, got ${sha}`,
        );
        break;
      }
    }
    if (allHashesMatch) {
      pass(
        `P6++++[${entry.id}] every asset's meta SHA-256 matches its bytes-on-disk`,
      );
    }

    // Also check assetCount in the manifest matches the actual count.
    assertEq(
      `P6+++++[${entry.id}] manifest.assetCount matches actual asset file count`,
      entry.assetCount,
      onDisk.length,
    );
  }
}

// ── Group AI — AI animations consistency ────────────────────────────
const aiDir = join(vaultRoot, "ai-animations");
const aiOnDisk = listFiles(aiDir).filter((f) => f.endsWith(".json"));
const manifestAiIds = manifest.aiAnimations.map((a) => a.id);

// AI1 — every manifest entry has a disk file
{
  const missing = manifestAiIds.filter(
    (id) => !aiOnDisk.includes(`${id}.json`),
  );
  assertTrue(
    "AI1 every manifest.aiAnimations entry has an ai-animations/<id>.json file",
    missing.length === 0,
    missing.length ? `missing: ${missing.join(", ")}` : "",
  );
}

// AI2 — every disk file has a manifest entry
{
  const orphans = aiOnDisk
    .map((f) => f.replace(/\.json$/, ""))
    .filter((id) => !manifestAiIds.includes(id));
  assertTrue(
    "AI2 every ai-animations/<id>.json file has a manifest entry",
    orphans.length === 0,
    orphans.length ? `orphan files: ${orphans.join(", ")}` : "",
  );
}

// AI3, AI4 — per-entry id + hash checks
for (const aiEntry of manifest.aiAnimations) {
  const aiPath = join(aiDir, `${aiEntry.id}.json`);
  let aiBytes;
  let aiObj;
  try {
    aiBytes = readFileSync(aiPath);
    aiObj = JSON.parse(aiBytes.toString("utf8"));
  } catch (err) {
    fail(`AI3 ${aiEntry.id} parse: ${err.message}`);
    continue;
  }
  assertEq(`AI3[${aiEntry.id}] id field matches filename`, aiObj.id, aiEntry.id);
  assertEq(
    `AI4[${aiEntry.id}] jsonSha256 matches actual bytes`,
    sha256Hex(aiBytes),
    aiEntry.jsonSha256,
  );
}

// AI5 — referencedByPieces matches the actual set computed from the
// pieces on disk.
{
  // Build computed-reverse-index by walking each piece.json
  const computedReverse = new Map(); // aiId → Set(pieceId)
  for (const entry of manifest.pieces) {
    const piecePath = join(piecesDir, entry.id, "piece.json");
    let piece;
    try {
      piece = readJson(piecePath);
    } catch {
      continue;
    }
    for (const aiId of referencedAiIdsForPiece(piece)) {
      if (!computedReverse.has(aiId)) computedReverse.set(aiId, new Set());
      computedReverse.get(aiId).add(entry.id);
    }
  }
  let allMatch = true;
  for (const aiEntry of manifest.aiAnimations) {
    const declared = new Set(aiEntry.referencedByPieces);
    const computed = computedReverse.get(aiEntry.id) ?? new Set();
    const equalSets =
      declared.size === computed.size &&
      [...declared].every((id) => computed.has(id));
    if (!equalSets) {
      allMatch = false;
      fail(
        `AI5[${aiEntry.id}] referencedByPieces mismatch: declared=${[...declared].join(",")} computed=${[...computed].join(",")}`,
      );
    }
  }
  if (allMatch) {
    pass(
      "AI5 every aiAnimation.referencedByPieces matches walked-piece reverse-reference set",
    );
  }
}

// ── Group X — Cross-cutting ─────────────────────────────────────────

// X1 — no `..` segments in any vault path
{
  let violations = [];
  for (const { path } of walkAll(vaultRoot)) {
    const rel = relative(vaultRoot, path).split(sep);
    if (rel.includes("..")) violations.push(path);
  }
  assertTrue(
    "X1 no `..` segments anywhere in the vault tree",
    violations.length === 0,
    violations.length ? `violations: ${violations.join(", ")}` : "",
  );
}

// X2 — every entry is a regular file or directory (no symlinks)
{
  let symlinks = [];
  for (const { path, entry } of walkAll(vaultRoot)) {
    if (entry.isSymbolicLink()) symlinks.push(path);
    // Defensive: also lstat-check in case the dirent classifier missed
    // something. lstatSync does not follow links.
    else {
      const st = lstatSync(path);
      if (st.isSymbolicLink()) symlinks.push(path);
    }
  }
  assertTrue(
    "X2 no symlinks in the vault tree",
    symlinks.length === 0,
    symlinks.length ? `symlinks: ${symlinks.join(", ")}` : "",
  );
}

// X3 — every asset filename matches the derivation rule documented in
// vaultTypes.ts: strip pieceId/ prefix, append extension from MIME.
// For the fixture, we check the FORWARD form: every blob-key
// referenced in piece.json has a matching asset filename on disk
// (key with pieceId/ stripped + a valid extension from the MIME
// table OR .bin).
{
  let allOk = true;
  for (const entry of manifest.pieces) {
    const pieceDir = join(piecesDir, entry.id);
    const assetsDir = join(pieceDir, "assets");
    const piecePath = join(pieceDir, "piece.json");

    let piece;
    try {
      piece = readJson(piecePath);
    } catch {
      continue;
    }

    // Collect every blob-key string this piece references.
    const referencedKeys = new Set();
    if (typeof piece?.masterFootage?.fileRef === "string") {
      referencedKeys.add(piece.masterFootage.fileRef);
    }
    for (const scene of piece.storyboard?.scenes ?? []) {
      for (const paneKey of ["primary", "secondary", "tertiary"]) {
        const pane = scene[paneKey];
        if (!pane || typeof pane !== "object") continue;
        if (typeof pane.imageRef === "string") referencedKeys.add(pane.imageRef);
        if (typeof pane.videoRef === "string") referencedKeys.add(pane.videoRef);
        // anchored_polaroid embeds a blob key in cssAnimationProps.image
        const propImg = pane.cssAnimationProps?.image;
        if (typeof propImg === "string" && propImg.startsWith(`${entry.id}/`)) {
          referencedKeys.add(propImg);
        }
      }
    }

    // For each referenced key, derive the expected filename stem
    // (everything after the first slash) and check at least one
    // file in assets/ with that stem + a valid extension exists.
    const onDisk = new Set(listFiles(assetsDir));
    for (const key of referencedKeys) {
      const slashIdx = key.indexOf("/");
      if (slashIdx <= 0) {
        fail(
          `X3[${entry.id}] blob key has no pieceId/ prefix: "${key}"`,
        );
        allOk = false;
        continue;
      }
      const prefix = key.slice(0, slashIdx);
      if (prefix !== entry.id) {
        fail(
          `X3[${entry.id}] blob key prefix does not match piece id: "${key}" vs "${entry.id}"`,
        );
        allOk = false;
        continue;
      }
      const stem = key.slice(slashIdx + 1);
      const candidates = [...onDisk].filter((f) => {
        const dot = f.lastIndexOf(".");
        if (dot < 0) return f === stem;
        return f.slice(0, dot) === stem;
      });
      if (candidates.length === 0) {
        fail(
          `X3[${entry.id}] no asset file with stem "${stem}" (referenced by blob key "${key}")`,
        );
        allOk = false;
        continue;
      }
      if (candidates.length > 1) {
        fail(
          `X3[${entry.id}] multiple asset files with stem "${stem}": ${candidates.join(", ")} — derivation must be 1:1`,
        );
        allOk = false;
        continue;
      }
      // Extension must be in the allowed set.
      const f = candidates[0];
      const dot = f.lastIndexOf(".");
      const ext = dot >= 0 ? f.slice(dot + 1) : "";
      if (!ALLOWED_ASSET_EXTS.has(ext)) {
        fail(
          `X3[${entry.id}] asset file "${f}" has extension "${ext}" not in MIME-table allowed set`,
        );
        allOk = false;
        continue;
      }
    }
  }
  if (allOk) {
    pass(
      "X3 every referenced blob key has a matching assets/<stem>.<allowed-ext> file (derivation rule round-trips)",
    );
  }
}

// X4 — total vault size < 1MB
{
  let total = 0;
  for (const { path, entry } of walkAll(vaultRoot)) {
    if (entry.isFile()) total += statSync(path).size;
  }
  const ONE_MB = 1024 * 1024;
  assertTrue(
    "X4 total vault size < 1MB",
    total < ONE_MB,
    `total = ${total} bytes`,
  );
}

// ── Summary ─────────────────────────────────────────────────────────
console.log("");
console.log(
  `Group A: ${groupCounts.A} passed; Group P: ${groupCounts.P} passed; ` +
    `Group AI: ${groupCounts.AI} passed; Group X: ${groupCounts.X} passed.`,
);
console.log(`TOTAL: ${passes} passed, ${failures} failed.`);

if (failures > 0) {
  process.exit(1);
}
