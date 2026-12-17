// v0.33 Phase B0 — Vault contract.
//
// This module defines the on-disk folder layout + manifest schema
// that BOTH distribution mechanisms in Track B build on:
//
//   - B1 (manual zip backup + restore — universally available)
//   - B2 (folder sync via File System Access API — Chromium-only)
//
// A backup .zip is literally a zipped vault folder. Same layout,
// same files, two delivery channels. B0 freezes the shape; B1 and
// B2 are pure serializers + handlers against this contract — they
// do not redesign it.
//
// B0 is artifact-first: this file is types + constants + JSDoc
// only. Zero runtime code, zero I/O. The fixtures under
// `tests/fixtures/vault/sample-vault/` exercise the shape; the
// `tests/vaultSchema.smoke.mjs` smoke validates structural
// conformance. The zod runtime validator for untrusted input
// (zip imports, foreign-folder syncs) lives in B1 where the
// reader/writer actually need it; it has no home in B0 where
// nothing parses anything.
//
// Distinction from the renderer format version:
//   The vault format is independent of `piece.rendererFormatVersion`.
//   A single vault may contain pieces stamped "v26", "v27", "v28",
//   and "v29" simultaneously — each piece carries its own renderer
//   version verbatim in piece.json. The vault schema version
//   (VAULT_SCHEMA_VERSION below) bumps only when the FOLDER LAYOUT
//   or MANIFEST SHAPE changes, not when pieces gain new fields.
//
// Distinction from the AI animation contract:
//   `AiCssAnimationV1.schemaVersion` is unrelated. An AI animation
//   stored at schemaVersion 1 may travel inside a vault at
//   VAULT_SCHEMA_VERSION 1, 2, 3… The bumps are independent.
//
// Restore strategy:
//   The vault is a SNAPSHOT. It carries no "this should replace
//   that" semantics — restoring overlays the snapshot onto the
//   live stores, and the conflict-resolution policy (replace /
//   skip / keep-both) is a B1+ UI concern. The schema deliberately
//   does NOT encode a default merge policy.

// ─────────────────────────────────────────────────────────────────────
// Top-level constants
// ─────────────────────────────────────────────────────────────────────

/** Current vault schema version. Bumps when the FOLDER LAYOUT or
 *  the MANIFEST SHAPE changes. Independent of all other
 *  schema-version literals in the codebase. */
export const VAULT_SCHEMA_VERSION = 1 as const;

/** Current per-piece meta schema version. Bumps independently of
 *  the vault schema version because meta is per-piece and a vault
 *  may contain pieces written by different client versions. */
export const VAULT_PIECE_META_SCHEMA_VERSION = 1 as const;

/** Regex any SHA-256 hex string in the manifest or meta files
 *  must match. Lowercase, exactly 64 hex chars. The smoke uses
 *  this; B1's writer + zod schema reuse it. */
export const VAULT_SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;

// ─────────────────────────────────────────────────────────────────────
// Folder layout
// ─────────────────────────────────────────────────────────────────────
//
// reelchain-vault/
// ├── manifest.json                              VaultManifest (this file)
// ├── README.md                                  Human-readable layout note
// ├── pieces/
// │   ├── <piece.id>/                            Folder name == piece.id
// │   │   ├── piece.json                         Verbatim ContentPiece JSON
// │   │   ├── meta.json                          VaultPieceMeta (this file)
// │   │   └── assets/
// │   │       ├── master.<ext>                   masterFootage.fileRef blob
// │   │       ├── scene-<sceneId>-primary.<ext>
// │   │       ├── scene-<sceneId>-secondary.<ext>
// │   │       └── scene-<sceneId>-secondary-polaroid-image.<ext>
// │   │                                          (and other suffixed keys)
// │   └── <piece.id>/...
// └── ai-animations/
//     ├── <ai_xxx>.json                          Verbatim AiCssAnimationV1
//     └── <ai_xxx>.json
//
// LAYOUT INVARIANTS — these are the contract; treat them as locked:
//
//   1. Pieces live in `pieces/<piece.id>/`. The folder name is
//      EXACTLY piece.id. Piece ids are already filesystem-safe
//      (`piece_` prefix + 12 alphanumeric chars from the store's
//      newPiece() helper) so no URL-encoding, lowercasing, or
//      shortening is applied.
//
//   2. Each piece directory contains exactly one piece.json. Its
//      bytes are the EXACT output of `JSON.stringify(piece, null, 2)`
//      — no transformation, no key reordering, no minification, no
//      trailing newline. The pieceJsonSha256 in the manifest is
//      computed from these exact bytes; round-trip is byte-identical.
//
//   3. Each piece directory contains exactly one meta.json. This is
//      vault-LOCAL metadata (sync timestamps, asset integrity hashes).
//      meta.json is NOT mirrored from any live store state — it is
//      written by the vault writer and consumed by the vault reader
//      only. Pieces themselves don't know they're in a vault.
//
//   4. Each piece's assets/ subdir contains one file per blob in
//      IndexedDB matching the `${piece.id}/...` keyrange. Filenames
//      derive deterministically from blob keys per the rule below;
//      reverse derivation reconstructs the keys on restore.
//
//   5. ai-animations/ contains ONLY animations referenced by at
//      least one included piece. Orphan animations (in the store but
//      not referenced) are out of scope for per-piece-selective
//      backups, and explicitly included for full-vault backups. The
//      writer (B1) decides; the schema encodes the reference graph
//      (referencedByPieces in VaultAiAnimationIndexEntry below) so a
//      reader can audit either way.
//
//   6. No nested directories beyond what's shown. No
//      `pieces/<id>/scene-1/`, no `assets/scene-1/primary/`. The
//      per-piece assets/ layout is FLAT — multiple panes across
//      multiple scenes coexist in one directory, distinguished
//      entirely by their derived filenames.
//
//   7. Filenames are case-sensitive. macOS users on case-insensitive
//      volumes are safe because collisions only happen across
//      different blob-key prefixes, which the deriveAssetFilename
//      rule below can't produce.
//
//   8. No relative symlinks, no `..` segments, no absolute paths. A
//      vault is purely additive content authored by the writer.

// ─────────────────────────────────────────────────────────────────────
// Asset filename derivation rule (one-way; reversed on restore)
// ─────────────────────────────────────────────────────────────────────
//
// Blob keys in the `reelchain-blobs` IndexedDB store follow the
// convention set in `apps/web/src/lib/blobStore.ts:19-22`:
//
//     `${pieceId}/master`                          // master footage
//     `${pieceId}/${slotId}`                       // per-pane asset
//
// where `slotId` is shaped:
//
//     `scene-${sceneId}-${pane}`                   // canonical pane upload
//     `scene-${sceneId}-${pane}-${suffix}`         // suffixed (e.g. polaroid)
//
// (`pane` is "primary" | "secondary" | "tertiary"; `suffix` is the
// stable string the renderer/editor chose for a card's per-asset
// slot, e.g. "polaroid-image".)
//
// Two derivation rules turn a blob key into a vault asset filename:
//
// FORWARD (write):
//   1. Strip the leading `${pieceId}/` prefix. The piece id is
//      already encoded by the parent folder name; duplicating it in
//      the filename would be redundant and would prevent the
//      keep-both restore (which rewrites the piece id but should
//      not have to rewrite every asset filename).
//   2. Append `.${ext}` where ext is derived from the blob's MIME
//      type per the table below.
//
//   Examples (piece id = "piece_demo000abcd"):
//     piece_demo000abcd/master                            → master.mp4
//     piece_demo000abcd/scene-s1-primary                  → scene-s1-primary.jpg
//     piece_demo000abcd/scene-s3-secondary-polaroid-image → scene-s3-secondary-polaroid-image.jpg
//
// REVERSE (restore):
//   1. Prepend `${pieceId}/` (piece id contributed by the parent
//      folder name in pieces/<id>/assets/<filename>).
//   2. Drop the extension (the last `.` and everything after).
//
//   Example: assets/scene-s1-primary.jpg under pieces/piece_demo000abcd/
//   reconstructs to blob key `piece_demo000abcd/scene-s1-primary`.
//
// MIME → extension table (the writer + reader both consult this;
// extension is a HINT for the filesystem only — restore looks up
// the actual MIME at runtime via the writer's stored meta or by
// sniffing the blob bytes):
//
//   video/mp4         → mp4
//   video/webm        → webm
//   video/quicktime   → mov
//   image/jpeg        → jpg
//   image/png         → png
//   image/webp        → webp
//   image/gif         → gif
//   (anything else)   → bin
//
// COLLISION-FREENESS:
//   Two distinct blob keys produce two distinct filenames iff
//   their suffix-after-pieceId/ differs (the prefix is stripped,
//   so the pieceId portion can't cause collisions within a single
//   piece's assets/ subdir). Slot ids are constructed deterministically
//   from sceneId + pane + (suffix) and sceneIds are unique within a
//   piece — see Scene.id in packages/shared/src/types.ts — so within
//   one piece's assets/ subdir there is no collision risk by
//   construction. Across pieces, parent directories isolate the
//   namespace.
//
// EMBEDDED BLOB-KEY STRINGS IN piece.json:
//   Some VisualSource fields hold verbatim blob keys as string
//   values inside piece.json itself (the most common is
//   `cssAnimationProps.image` on the `anchored_polaroid` card — see
//   apps/web/src/lib/blobUrlForReel.ts:141-189). The vault stores
//   piece.json verbatim, so these embedded strings travel intact.
//   ROUND-TRIP: on a same-id restore they resolve correctly because
//   the piece id is preserved. On a keep-both restore where the
//   piece is given a fresh id, B1's writer MUST rewrite every
//   embedded blob-key string from the old id prefix to the new
//   one (and rewrite the matching asset writes). That rewrite is
//   a B1 concern; the vault schema simply preserves the strings.
//
// NO TRANSFORM ON piece.json:
//   The forward derivation applies to ASSET FILENAMES ONLY.
//   piece.json contains the original blob-key strings byte-for-byte;
//   B1's writer does NOT rewrite imageRef / videoRef /
//   masterFootage.fileRef / cssAnimationProps.image inside the
//   stored JSON. Round-trip is byte-identical for piece.json
//   on a same-id restore.

// ─────────────────────────────────────────────────────────────────────
// Manifest types
// ─────────────────────────────────────────────────────────────────────

/**
 * Top-level vault index. Lives at the vault root as `manifest.json`.
 * Encodes everything a reader needs to navigate the vault without
 * walking the filesystem: which pieces are present, which AI
 * animations they reference, integrity hashes, and a small client
 * fingerprint for forward-compatibility.
 *
 * The manifest is the SINGLE SOURCE OF TRUTH for "what's in this
 * vault". A piece directory present on disk but absent from the
 * manifest is treated as an orphan (the smoke + B1 reader flag
 * it). Conversely, a manifest entry without a matching directory
 * is a corruption signal.
 */
export interface VaultManifest {
  /** Locked to 1 in this iteration. Bumps when LAYOUT or SHAPE
   *  changes; future readers gate on this. */
  vaultSchemaVersion: typeof VAULT_SCHEMA_VERSION;

  /** ISO 8601 timestamp the vault was first written. Stable across
   *  re-syncs (a folder-sync re-writer preserves this value;
   *  manifest.lastSyncedAt updates instead). */
  createdAt: string;

  /** ISO 8601 timestamp of the most recent write. Updated on every
   *  sync / backup. B2's folder-sync uses this for human-readable
   *  "last synced N minutes ago" UI. */
  lastSyncedAt: string;

  /** Information about the client that produced this vault. Used
   *  by future migrations to handle vaults written by older app
   *  versions; not consumed during normal restore. */
  client: {
    /** Application semver string. Read from the workspace package
     *  metadata at write time; informational only. */
    appVersion: string;

    /** The renderer's default `rendererFormatVersion` for newly
     *  created pieces at write time. Informational only —
     *  individual pieces in the vault carry their own
     *  rendererFormatVersion field in piece.json. */
    rendererDefaultFormatVersion: string;

    /** The persist version of the zustand pieces store
     *  (`usePieceStore` in apps/web/src/store/piece.ts) at write
     *  time. Future readers consult this when deciding whether to
     *  run the store's persist migration on restored piece.json
     *  payloads. */
    piecesStoreVersion: number;

    /** The persist version of the zustand AI animations store
     *  (`useAiAnimationsStore` in apps/web/src/store/aiAnimations.ts)
     *  at write time. */
    aiAnimationsStoreVersion: number;
  };

  /** One entry per piece included in this vault. Order is
   *  meaningful only insofar as readers may present pieces in
   *  manifest order; nothing about restoration depends on it. */
  pieces: VaultPieceIndexEntry[];

  /** One entry per AI animation included in this vault. */
  aiAnimations: VaultAiAnimationIndexEntry[];
}

/**
 * Per-piece manifest entry. Lives inside VaultManifest.pieces[].
 * Encodes the reader-facing summary fields (title, scene count,
 * asset count — used by restore-time UI for "12 pieces, 47
 * assets" displays) and the integrity / cross-reference fields
 * (pieceJsonSha256, referencedAiAnimationIds).
 */
export interface VaultPieceIndexEntry {
  /** Matches the folder name pieces/<id>/. Must equal piece.id
   *  read from piece.json on disk (the smoke enforces). */
  id: string;

  /** Human title for restore-time UI listings. Derived from
   *  piece.label ?? piece.research.topic ?? "Untitled" at write
   *  time. Informational; restore does not consume it. */
  title: string;

  /** The piece's `rendererFormatVersion` field, hoisted here so a
   *  reader can audit version distribution without parsing every
   *  piece.json. Pieces without an explicit rendererFormatVersion
   *  in their JSON (legacy v26) are recorded as "v26" here. */
  rendererFormatVersion: "v26" | "v27" | "v28" | "v29";

  /** The piece's `updatedAt` field, hoisted here for restore-time
   *  conflict-resolution UI ("local edited Apr 14 vs vault edited
   *  Apr 12"). ISO 8601 string; matches piece.updatedAt byte-for-
   *  byte after JSON.parse. */
  lastModified: string;

  /** Scene count, derived from piece.storyboard.scenes.length at
   *  write time. Restore-time sanity ("4 scenes"). */
  sceneCount: number;

  /** Asset blob count for THIS piece in the vault — i.e. the
   *  number of files in pieces/<id>/assets/. Restore-time sanity
   *  ("12 assets, 87 MB"). */
  assetCount: number;

  /** SHA-256 hex digest of piece.json's bytes on disk. Used by:
   *   - The vaultSchema smoke (verifies fixture integrity).
   *   - B1's restore (rejects pieces whose disk bytes have drifted
   *     from the manifest, surfacing tampered or partially-written
   *     zips).
   *   - B2's folder sync (skips the disk write entirely when the
   *     local piece's serialised SHA-256 matches the stored one). */
  pieceJsonSha256: string;

  /** AI animation ids this piece references. Computed at write
   *  time by walking storyboard.scenes[].primary/secondary/
   *  tertiary.cssAnimationId and selecting ids matching
   *  /^ai_[a-z0-9]{12}$/. Every id here MUST appear as an entry
   *  in the parent manifest's aiAnimations[] array. */
  referencedAiAnimationIds: string[];
}

/**
 * Per-AI-animation manifest entry. Lives inside
 * VaultManifest.aiAnimations[]. Mirrors VaultPieceIndexEntry in
 * spirit — UI summary fields + integrity hash + cross-reference.
 */
export interface VaultAiAnimationIndexEntry {
  /** Matches the file name ai-animations/<id>.json. Format:
   *  `/^ai_[a-z0-9]{12}$/` per AiCssAnimationV1.id (see
   *  packages/shared/src/render/aiAnimationTypes.ts:60-64). */
  id: string;

  /** The animation's `label` field, hoisted for restore-time UI. */
  label: string;

  /** SHA-256 hex digest of ai-animations/<id>.json's bytes on
   *  disk. Same usage as VaultPieceIndexEntry.pieceJsonSha256
   *  but per animation. */
  jsonSha256: string;

  /** Reverse cross-reference: piece ids that reference this
   *  animation. Equal to the set
   *      { p.id | p ∈ manifest.pieces ∧
   *               id ∈ p.referencedAiAnimationIds }.
   *  Consumed by the A7 library UI ("delete with usage check")
   *  and the restore UI ("this animation is used by 3 pieces"). */
  referencedByPieces: string[];
}

// ─────────────────────────────────────────────────────────────────────
// Per-piece meta
// ─────────────────────────────────────────────────────────────────────

/**
 * Vault-local metadata stored at pieces/<id>/meta.json. NOT
 * mirrored from any field on the live ContentPiece — entirely
 * vault-owned. Two purposes:
 *
 *   1. Sync timestamp tracking (firstSyncedAt / lastSyncedAt), so
 *      B2's folder sync can show "first added to vault Mar 4,
 *      last synced 8 minutes ago" without scanning git-style
 *      history.
 *   2. Per-asset integrity hashes, enabling incremental folder
 *      sync (B2 skips re-writing a blob whose hash matches what's
 *      already on disk).
 *
 * meta.json's existence is mandatory for every piece directory;
 * the vault writer ALWAYS produces it, and the reader / smoke
 * treats its absence as corruption.
 */
export interface VaultPieceMeta {
  /** Locked to 1 in this iteration. Bumps independently of
   *  VAULT_SCHEMA_VERSION because meta is per-piece and the
   *  invariants here may evolve at different pace than the
   *  overall folder layout. */
  metaSchemaVersion: typeof VAULT_PIECE_META_SCHEMA_VERSION;

  /** ISO 8601 timestamp the piece was first written into this
   *  vault. Preserved across re-syncs. */
  firstSyncedAt: string;

  /** ISO 8601 timestamp of the most recent piece-level rewrite.
   *  Updated whenever ANY of this piece's files (piece.json,
   *  meta.json, any asset) are rewritten. */
  lastSyncedAt: string;

  /** Per-asset SHA-256 hex digests. Keys are the asset filenames
   *  inside this piece's assets/ subdir (NOT the original blob
   *  keys — the derivation is one-way for storage and the meta
   *  file mirrors what's on disk). Values are lowercase 64-char
   *  hex SHA-256 strings.
   *
   *  Example:
   *    {
   *      "master.mp4": "a1b2…",
   *      "scene-s1-primary.jpg": "c3d4…"
   *    }
   *
   *  Empty record `{}` is valid when the piece has no assets
   *  (e.g. a piece using only css_animation panes with no
   *  uploaded master). */
  assetSha256s: Record<string, string>;
}
