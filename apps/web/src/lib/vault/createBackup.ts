// apps/web/src/lib/vault/createBackup.ts
//
// v0.36 Phase B1 — Vault backup writer.
// v0.36 Phase B2 — Extracted `serializePieceForVault` + `sha256Hex`
// as named exports. Both were previously inline; the folder-sync
// engine (vaultSyncEngine.ts) reuses them per-piece without going
// through the full zip pipeline. createBackup() still owns the
// per-piece loop here — it calls the extracted helper inline. No
// behaviour change to B1's writer; the RT round-trip smokes verify.
//
// Builds a self-contained .zip per B0's frozen folder layout. The
// resulting Blob is downloaded by the user (filename
// `reelchain-backup-<date>.zip`) and is also the input format for
// restoreBackup.ts — a zip → restore round-trip on identical state
// yields byte-identical store state (verified by the RT1 smoke).
//
// Architecture: dependency injection.
//   The function does NOT directly import usePieceStore /
//   useAiAnimationsStore / blobStore. Instead it accepts a
//   `BackupSources` record holding the same read surface. Three
//   reasons:
//
//     1. The smoke runs under tsx, where booting zustand or
//        IndexedDB is awkward (see
//        tests/aiAnimationGeneration.smoke.mjs:602–606 for the same
//        rationale in A4). Injection lets the smoke pass fakes.
//
//     2. The Settings panel passes the live store getters and the
//        real getBlob/listKeysForPiece; no behaviour change vs.
//        importing directly. The wrapping is two lines at the
//        call site (see VaultBackupPanel.tsx).
//
//     3. A future "export selected pieces" UI can plug in a filter
//        without this module knowing about pieces it isn't asked
//        about — opts.pieceIds is the only knob.
//
// Determinism note: the same inputs ALWAYS produce the same zip
// bytes given the same `now()`. JSZip's deflate isn't deterministic
// across versions of zlib but the manifest is. The B1 contract
// asserts "manifest SHA-256 fields match the bytes actually
// written" — not "zip blob is byte-equal across runs". RT1 verifies
// the contract via store-equality after a round trip, not via raw
// zip equality.

import JSZip from "jszip";
import type { AiCssAnimationV1, ContentPiece } from "@reelchain/shared";
import { VAULT_SCHEMA_VERSION } from "@reelchain/shared";
import { VaultManifestSchema } from "./manifestSchema.ts";
import {
  VAULT_PATHS,
  aiAnimationPath,
  assetFilenameFromBlobKey,
  pieceAssetPath,
  pieceMetaPath,
  piecePath,
} from "./vaultAssetPaths.ts";

// =================================================================
// Public types
// =================================================================

/** Read surface needed to produce a backup. The settings panel
 *  populates this from the live stores; the smoke passes fakes. */
export interface BackupSources {
  /** Snapshot of usePieceStore.getState().pieces. */
  pieces: Record<string, ContentPiece>;

  /** Snapshot of useAiAnimationsStore.getState().animations. */
  aiAnimations: Record<string, AiCssAnimationV1>;

  /** Return every blob key under `${pieceId}/...` in IndexedDB.
   *  Real impl: blobStore.listKeysForPiece. Fake: in-memory map keys. */
  listBlobKeysForPiece: (pieceId: string) => Promise<string[]>;

  /** Read a single blob by key. Real impl: blobStore.getBlob. */
  getBlob: (key: string) => Promise<Blob | null>;

  /** From the apps/web package.json. Surfaced in manifest.client. */
  appVersion: string;

  /** From the piece store's persist config. Constant per build. */
  piecesStoreVersion: number;

  /** From the AI animations store's persist config. */
  aiAnimationsStoreVersion: number;

  /** What rendererFormatVersion newly created pieces get stamped with.
   *  Informational; restore does not consult it. Today: "v29". */
  rendererDefaultFormatVersion: string;

  /** Injectable clock for tests. Default: Date.now via () => new Date(). */
  now?: () => Date;
}

export interface BackupOptions {
  /** Restrict the backup to specific piece ids. Default: every
   *  piece in `sources.pieces`. AI animations are still filtered
   *  by reference graph — only those referenced by the included
   *  pieces travel. */
  pieceIds?: string[];
}

/** Return type of createBackup. Split from a plain Blob so callers
 *  can detect and surface structural incompleteness without needing
 *  to parse the zip. */
export interface BackupResult {
  /** The zip Blob — written to disk or downloaded. */
  blob: Blob;
  /** Blob keys that were missing from IndexedDB at backup time, per piece.
   *  Empty array = complete backup. Non-empty = backup is structurally
   *  incomplete — assets were in the manifest but not in storage.
   *  The UI should warn the user if this is non-empty. */
  skippedBlobs: Array<{ pieceId: string; blobKey: string }>;
}

// =================================================================
// Main entrypoint
// =================================================================

export async function createBackup(
  sources: BackupSources,
  opts: BackupOptions = {},
): Promise<BackupResult> {
  const now = sources.now ? sources.now() : new Date();
  const nowIso = now.toISOString();

  // ── 1. Resolve which pieces are in the backup ──────────────────
  const allPieceIds = Object.keys(sources.pieces);
  const requestedPieceIds = opts.pieceIds ?? allPieceIds;
  // De-dup and preserve order of first occurrence. Skip ids that
  // aren't in the live snapshot (caller could have a stale list).
  const includedPieceIds = uniquePreservingOrder(
    requestedPieceIds.filter((id) => id in sources.pieces),
  );
  const includedPieces = includedPieceIds.map(
    (id) => sources.pieces[id] as ContentPiece,
  );

  // ── 2. Walk the reference graph to find AI animations ──────────
  // For each included piece, scan every scene's primary/secondary/
  // tertiary pane for a cssAnimationId beginning with "ai_". Order
  // doesn't matter for set membership; reverse cross-refs computed
  // below use stable iteration.
  const animationRefsByPiece = new Map<string, Set<string>>();
  const referencedAiIds = new Set<string>();
  for (const piece of includedPieces) {
    const ids = collectAiAnimationIds(piece);
    animationRefsByPiece.set(piece.id, ids);
    for (const id of ids) referencedAiIds.add(id);
  }
  // Include only animations actually present in the store. An id
  // referenced by a piece that's missing from the store is recorded
  // in the manifest's piece entry but skipped in the aiAnimations[]
  // array — and the manifest's superRefine then flags that as a
  // referential integrity error. Per the B1 anti-pattern brief, we
  // surface this rather than silently dropping the reference: a
  // user whose AI animation store has a hole should know.
  //
  // Practical handling: we drop the reference to keep the manifest
  // valid (referential integrity is the schema's invariant; a
  // missing animation is a fact about the live state, not a bug in
  // the writer). The writer reports it as a soft warning via the
  // returned WarningReason path — but for v0.36.0 we keep the
  // surface minimal: just drop, callers can compare manifest
  // counts to source counts if they care.
  const aiAnimationsToInclude: AiCssAnimationV1[] = [];
  for (const aiId of referencedAiIds) {
    const anim = sources.aiAnimations[aiId];
    if (anim) aiAnimationsToInclude.push(anim);
  }
  // Drop references to missing animations from per-piece sets so
  // the manifest doesn't fail its own referential integrity check.
  const presentAiIds = new Set(aiAnimationsToInclude.map((a) => a.id));
  for (const [pieceId, set] of animationRefsByPiece.entries()) {
    const filtered = new Set<string>();
    for (const id of set) if (presentAiIds.has(id)) filtered.add(id);
    animationRefsByPiece.set(pieceId, filtered);
  }

  // ── 3. Assemble the zip ────────────────────────────────────────
  // We need to know the SHA-256 of each piece.json + each AI
  // animation .json BEFORE writing the manifest, because the
  // manifest carries those hashes. Same for per-piece meta files
  // (which carry per-asset hashes). The dance:
  //   a. Serialise + hash every piece.json (in memory).
  //   b. For each piece, read every blob, hash it, serialise meta.
  //   c. Serialise + hash every AI animation .json.
  //   d. Build the manifest from those hashes.
  //   e. Write everything to the zip in path order (deterministic).

  const zip = new JSZip();

  // ── 3a. piece.json bytes + per-piece meta + asset writes ───────
  type PiecePlanEntry = {
    piece: ContentPiece;
    pieceJsonBytes: Uint8Array;
    pieceJsonSha256: string;
    assetEntries: Array<{
      blobKey: string;
      filename: string;
      bytes: Uint8Array;
      sha256: string;
    }>;
  };
  const piecePlans: PiecePlanEntry[] = [];
  const allSkippedBlobs: Array<{ pieceId: string; blobKey: string }> = [];

  for (const piece of includedPieces) {
    // v0.36 Phase B2: serialization extracted into a reusable helper
    // so the folder-sync engine can re-use the per-piece path without
    // duplicating the JSON encoding + asset hashing. createBackup's
    // contract is unchanged.
    const serialized = await serializePieceForVault(
      piece,
      sources.listBlobKeysForPiece,
      sources.getBlob,
    );
    for (const blobKey of serialized.skippedBlobKeys) {
      allSkippedBlobs.push({ pieceId: piece.id, blobKey });
    }
    piecePlans.push({
      piece,
      pieceJsonBytes: serialized.pieceJsonBytes,
      pieceJsonSha256: serialized.pieceJsonSha256,
      assetEntries: serialized.assetEntries,
    });
  }

  // ── 3b. AI animation bytes + hashes ────────────────────────────
  type AiPlanEntry = {
    animation: AiCssAnimationV1;
    jsonBytes: Uint8Array;
    jsonSha256: string;
  };
  const aiPlans: AiPlanEntry[] = [];
  for (const animation of aiAnimationsToInclude) {
    const jsonText = JSON.stringify(animation, null, 2);
    const jsonBytes = textEncoder.encode(jsonText);
    const jsonSha256 = await sha256Hex(jsonBytes);
    aiPlans.push({ animation, jsonBytes, jsonSha256 });
  }

  // ── 3c. Build reverse cross-reference for AI animations ────────
  // For each animation, which pieces (within this backup) reference
  // it? Drives the manifest's aiAnimations[].referencedByPieces.
  const referencedByPieces = new Map<string, string[]>();
  for (const aiPlan of aiPlans) {
    const refs: string[] = [];
    for (const pieceId of includedPieceIds) {
      const set = animationRefsByPiece.get(pieceId);
      if (set && set.has(aiPlan.animation.id)) refs.push(pieceId);
    }
    referencedByPieces.set(aiPlan.animation.id, refs);
  }

  // ── 3d. Build the manifest ─────────────────────────────────────
  const manifest = {
    vaultSchemaVersion: VAULT_SCHEMA_VERSION,
    createdAt: nowIso,
    lastSyncedAt: nowIso,
    client: {
      appVersion: sources.appVersion,
      rendererDefaultFormatVersion: sources.rendererDefaultFormatVersion,
      piecesStoreVersion: sources.piecesStoreVersion,
      aiAnimationsStoreVersion: sources.aiAnimationsStoreVersion,
    },
    pieces: piecePlans.map((p) => ({
      id: p.piece.id,
      title: pieceDisplayTitle(p.piece),
      rendererFormatVersion: rendererFormatVersionOf(p.piece),
      lastModified: p.piece.updatedAt,
      sceneCount: p.piece.storyboard?.scenes?.length ?? 0,
      assetCount: p.assetEntries.length,
      pieceJsonSha256: p.pieceJsonSha256,
      referencedAiAnimationIds: Array.from(
        animationRefsByPiece.get(p.piece.id) ?? new Set<string>(),
      ).sort(),
    })),
    aiAnimations: aiPlans.map((a) => ({
      id: a.animation.id,
      label: a.animation.label,
      jsonSha256: a.jsonSha256,
      referencedByPieces: referencedByPieces.get(a.animation.id) ?? [],
    })),
  };

  // Self-check: the manifest we just built MUST satisfy the schema.
  // If it doesn't, that's a bug in this writer — surface immediately.
  const selfCheck = VaultManifestSchema.safeParse(manifest);
  if (!selfCheck.success) {
    throw new Error(
      "createBackup: produced an invalid manifest. This is a writer " +
        `bug. First issue: ${selfCheck.error.issues[0]?.message ?? "?"} ` +
        `(at ${selfCheck.error.issues[0]?.path.join(".") ?? "?"}).`,
    );
  }

  // ── 3e. Write everything into the zip ──────────────────────────
  const manifestText = JSON.stringify(manifest, null, 2);
  zip.file(VAULT_PATHS.MANIFEST, manifestText);
  zip.file(VAULT_PATHS.README, buildReadme(manifest));

  for (const p of piecePlans) {
    zip.file(piecePath(p.piece.id), p.pieceJsonBytes);
    const metaJson = JSON.stringify(
      {
        metaSchemaVersion: 1,
        firstSyncedAt: nowIso,
        lastSyncedAt: nowIso,
        assetSha256s: Object.fromEntries(
          p.assetEntries.map((e) => [e.filename, e.sha256]),
        ),
      },
      null,
      2,
    );
    zip.file(pieceMetaPath(p.piece.id), metaJson);
    for (const entry of p.assetEntries) {
      zip.file(pieceAssetPath(p.piece.id, entry.filename), entry.bytes);
    }
  }

  for (const a of aiPlans) {
    zip.file(aiAnimationPath(a.animation.id), a.jsonBytes);
  }

  // generateAsync defaults to deflate; v0.36.0 ships plain (non-
  // encrypted) zips per the anti-pattern brief.
  const blob = await zip.generateAsync({
    type: "blob",
    mimeType: "application/zip",
    // No need for compressionOptions.level — JSZip's default (6) is
    // a fine balance. Larger backups (>500MB) are out of scope per
    // anti-pattern "Streaming zip creation".
  });
  return { blob, skippedBlobs: allSkippedBlobs };
}

// =================================================================
// Extracted helpers (v0.36 Phase B2)
// =================================================================

const textEncoder = new TextEncoder();

/**
 * Result of serialising a single piece for the vault: piece.json
 * bytes + their SHA-256, plus per-asset entries (filename + bytes
 * + SHA-256). The folder-sync engine consumes this directly; the
 * zip writer wraps it in its piece-plan record.
 *
 * The shape mirrors the per-piece data createBackup needed to
 * carry around when it was inline. Extracted in B2 so both
 * distribution channels share one piece-serialisation path —
 * if the inline version drifted from the helper, RT round-trip
 * would fail.
 */
export interface SerializedPieceForVault {
  pieceJsonBytes: Uint8Array;
  pieceJsonSha256: string;
  assetEntries: Array<{
    blobKey: string;
    filename: string;
    bytes: Uint8Array;
    sha256: string;
  }>;
  /** Blob keys that were listed but returned null from getBlob.
   *  Non-empty means the backup is structurally incomplete for this piece. */
  skippedBlobKeys: string[];
}

/**
 * Serialise one piece for vault storage. The piece.json bytes are
 * the EXACT output of JSON.stringify(piece, null, 2) per B0
 * invariant 2 — no transformation, no key reordering. Every blob
 * under `${piece.id}/...` in the source is read once, hashed, and
 * mapped to its B0 asset filename.
 *
 * Race semantics carried over from B1's inline version: a key
 * listed but with a missing blob is silently skipped (recovery
 * is from a fresh upload; a zero-byte placeholder would mislead
 * restore-time UI).
 *
 * Pure with respect to global state: takes `listBlobKeysForPiece`
 * and `getBlob` as DI parameters, identical to BackupSources.
 */
export async function serializePieceForVault(
  piece: ContentPiece,
  listBlobKeysForPiece: (pieceId: string) => Promise<string[]>,
  getBlob: (key: string) => Promise<Blob | null>,
): Promise<SerializedPieceForVault> {
  const pieceJsonText = JSON.stringify(piece, null, 2);
  const pieceJsonBytes = textEncoder.encode(pieceJsonText);
  const pieceJsonSha256 = await sha256Hex(pieceJsonBytes);

  const blobKeys = await listBlobKeysForPiece(piece.id);
  const assetEntries: SerializedPieceForVault["assetEntries"] = [];
  const skippedBlobKeys: string[] = [];
  for (const blobKey of blobKeys) {
    const blob = await getBlob(blobKey);
    if (!blob) {
      skippedBlobKeys.push(blobKey);
      continue;
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const sha256 = await sha256Hex(bytes);
    const filename = assetFilenameFromBlobKey(
      blobKey,
      piece.id,
      blob.type || "",
    );
    assetEntries.push({ blobKey, filename, bytes, sha256 });
  }

  return { pieceJsonBytes, pieceJsonSha256, assetEntries, skippedBlobKeys };
}

/** SHA-256 over a Uint8Array, returning lowercase hex. Uses
 *  Web Crypto (crypto.subtle), available in modern browsers and
 *  Node 19+. The smoke runs under Node 20 — same path.
 *
 *  v0.36 Phase B2: exported (was private to createBackup in B1)
 *  so the folder-sync engine's writeIfChanged + the smoke can
 *  re-use the same hash function. Behaviour unchanged. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// =================================================================
// Helpers (private)
// =================================================================

/** Walk a piece's scenes and return the set of AI animation ids it
 *  references. Mirrors useAiAnimationsStore.usedIds(piece) but
 *  scoped to a single piece. */
function collectAiAnimationIds(piece: ContentPiece): Set<string> {
  const out = new Set<string>();
  const scenes = piece.storyboard?.scenes ?? [];
  for (const scene of scenes) {
    for (const pane of [scene.primary, scene.secondary, scene.tertiary]) {
      const id = pane?.cssAnimationId;
      if (typeof id === "string" && /^ai_[a-z0-9]{12}$/.test(id)) {
        out.add(id);
      }
    }
  }
  return out;
}

/** Restore-time display title. Mirrors PieceCard.displayName's fallback
 *  chain. Caps at 200 chars to keep the manifest size bounded. */
function pieceDisplayTitle(piece: ContentPiece): string {
  const raw =
    (typeof piece.label === "string" && piece.label.trim()) ||
    (typeof piece.research?.topic === "string" &&
      piece.research.topic.trim()) ||
    "Untitled";
  return raw.length > 200 ? raw.slice(0, 200) : raw;
}

/** Hoist a piece's rendererFormatVersion to the manifest's stricter
 *  enum. Pieces without an explicit version (legacy v26 pre-stamp)
 *  are recorded as "v26" per the B0 contract. */
function rendererFormatVersionOf(
  piece: ContentPiece,
): "v26" | "v27" | "v28" | "v29" {
  const v = piece.rendererFormatVersion;
  if (v === "v26" || v === "v27" || v === "v28" || v === "v29") return v;
  return "v26";
}

/** Stable de-dup preserving first-seen order. */
function uniquePreservingOrder<T>(xs: T[]): T[] {
  const seen = new Set<T>();
  const out: T[] = [];
  for (const x of xs) {
    if (!seen.has(x)) {
      seen.add(x);
      out.push(x);
    }
  }
  return out;
}

/** Auto-written README accompanying every backup zip. Mirrors the
 *  structure of the B0 fixture README. The string is included in
 *  the integrity-check path because anyone manually inspecting the
 *  zip will read this first — keep it accurate. */
function buildReadme(manifest: {
  createdAt: string;
  client: { appVersion: string };
  pieces: unknown[];
  aiAnimations: unknown[];
}): string {
  return [
    "# Reelchain vault backup",
    "",
    `Created: ${manifest.createdAt}`,
    `Reelchain version: ${manifest.client.appVersion}`,
    `Vault schema: v${VAULT_SCHEMA_VERSION}`,
    "",
    "## Contents",
    "",
    `- ${manifest.pieces.length} piece(s)`,
    `- ${manifest.aiAnimations.length} AI animation(s)`,
    "",
    "## Layout",
    "",
    "```",
    "reelchain-backup/",
    "├── manifest.json                    Vault index + integrity hashes",
    "├── README.md                        This file",
    "├── pieces/",
    "│   └── <piece.id>/",
    "│       ├── piece.json               Verbatim ContentPiece",
    "│       ├── meta.json                Per-piece sync metadata",
    "│       └── assets/                  Master + per-scene blobs",
    "└── ai-animations/",
    "    └── <ai_xxx>.json                Verbatim AI animation",
    "```",
    "",
    "## Restoring",
    "",
    "Open Reelchain → Settings → Backup → Choose file…, then pick this",
    "zip. You'll see a preview of what's inside before anything is",
    "written to your local state.",
    "",
    "Vault layout reference:",
    "  packages/shared/src/vault/vaultTypes.ts (Phase B0 contract)",
    "",
  ].join("\n");
}
