// apps/web/src/lib/vault/vaultAssetPaths.ts
//
// v0.36 Phase B1 — Asset filename ↔ blob key derivation.
//
// Implements B0's "Asset filename derivation rule" section
// (packages/shared/src/vault/vaultTypes.ts:131–218) in code. Pure
// functions, no I/O. Used by:
//
//   - createBackup.ts: forward direction (blob key → vault filename).
//   - restoreBackup.ts: reverse direction (vault filename → blob key).
//
// The two directions are exact inverses for any blob key shaped as
// `${pieceId}/${suffix}` paired with a MIME type from the B0 table.
// For unknown MIME types the writer emits `.bin`; the reader strips
// any extension on the way back, so round-tripping a `.bin` asset
// recovers the original blob key losslessly.

// ─────────────────────────────────────────────────────────────────────
// B0 MIME → ext table. Mirrored from vaultTypes.ts:179–186.
// ─────────────────────────────────────────────────────────────────────
//
// Mirroring rather than importing because the constant lives only in
// JSDoc on the shared package (B0's vaultTypes.ts has it as a comment,
// not an exported value — the writer was always going to mirror it).
// The vaultSchema smoke (tests/vaultSchema.smoke.mjs:75–84) does the
// same. Keeping the table here at runtime is the single source of
// truth for B1's writer and reader.

const MIME_TO_EXT: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

const EXT_TO_MIME: Record<string, string> = Object.fromEntries(
  Object.entries(MIME_TO_EXT).map(([mime, ext]) => [ext, mime]),
);

/** Fallback when a blob's MIME type isn't in the table. The B0
 *  contract permits this — restore looks up the MIME at runtime
 *  via the blob's own .type, so the on-disk extension is only a
 *  hint for the filesystem. */
export const FALLBACK_EXT = "bin";
export const FALLBACK_MIME = "application/octet-stream";

// ─────────────────────────────────────────────────────────────────────
// Forward: blob key → vault asset filename
// ─────────────────────────────────────────────────────────────────────

/** Derive the vault filename for a blob.
 *
 *  Inputs:
 *    blobKey  — the IndexedDB key, shaped `${pieceId}/${suffix}` per
 *               blobStore.ts:19–22.
 *    pieceId  — the piece's id; must be a prefix of blobKey followed
 *               by "/".
 *    mimeType — the blob's MIME type (from blob.type at read time).
 *
 *  Output: the filename under pieces/<pieceId>/assets/.
 *
 *  Throws if blobKey doesn't begin with `${pieceId}/` (caller bug).
 */
export function assetFilenameFromBlobKey(
  blobKey: string,
  pieceId: string,
  mimeType: string,
): string {
  const prefix = `${pieceId}/`;
  if (!blobKey.startsWith(prefix)) {
    throw new Error(
      `assetFilenameFromBlobKey: blob key "${blobKey}" does not begin ` +
        `with piece prefix "${prefix}"`,
    );
  }
  const suffix = blobKey.slice(prefix.length);
  // Defensive: the suffix should never contain a "/" — that would
  // mean the blob key has nested structure that B0's flat layout
  // can't express. Treat as a writer-side bug.
  if (suffix.length === 0) {
    throw new Error(
      `assetFilenameFromBlobKey: blob key "${blobKey}" is just the ` +
        `piece prefix with no suffix`,
    );
  }
  const ext = extensionFromMime(mimeType);
  return `${suffix}.${ext}`;
}

/** Get the file extension for a given MIME type per B0's table.
 *  Anything unknown falls back to the B0 `bin` sentinel. */
export function extensionFromMime(mimeType: string): string {
  // MIME types may carry parameters (e.g. "image/jpeg; charset=binary");
  // strip them before the lookup. Type names are case-insensitive in
  // RFC 6838 — toLowerCase() normalises both halves.
  const bare = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  return MIME_TO_EXT[bare] ?? FALLBACK_EXT;
}

// ─────────────────────────────────────────────────────────────────────
// Reverse: vault asset filename → blob key
// ─────────────────────────────────────────────────────────────────────

/** Reconstruct the blob key from a vault asset filename + the piece
 *  id contributed by the parent folder name.
 *
 *  Reverse rule per B0 (vaultTypes.ts:166–172):
 *    1. Prepend `${pieceId}/`.
 *    2. Drop the extension (last `.` and everything after).
 *
 *  Example:
 *    blobKeyFromAssetFilename("scene-s1-primary.jpg", "piece_demo")
 *    === "piece_demo/scene-s1-primary"
 *
 *  Filenames with no extension are accepted; the function returns
 *  `${pieceId}/${filename}` unchanged. Filenames whose only "." is
 *  in the middle (e.g. "weird.name.bin") drop only the LAST segment
 *  per B0's rule. */
export function blobKeyFromAssetFilename(
  filename: string,
  pieceId: string,
): string {
  const lastDot = filename.lastIndexOf(".");
  const stem = lastDot >= 0 ? filename.slice(0, lastDot) : filename;
  return `${pieceId}/${stem}`;
}

/** Get the MIME type the writer would associate with this extension,
 *  for use when restoring a blob from disk (where the bytes don't
 *  carry MIME info inherently). Returns the fallback for unknown
 *  extensions — the restored Blob still works for any consumer that
 *  reads it as bytes; consumers that branch on Blob.type can match
 *  application/octet-stream and proceed defensively. */
export function mimeFromExtension(ext: string): string {
  return EXT_TO_MIME[ext.toLowerCase()] ?? FALLBACK_MIME;
}

/** Extract the extension from a filename (lowercase, no dot).
 *  Returns "" for filenames with no extension. */
export function extensionOf(filename: string): string {
  const lastDot = filename.lastIndexOf(".");
  if (lastDot < 0) return "";
  return filename.slice(lastDot + 1).toLowerCase();
}

// ─────────────────────────────────────────────────────────────────────
// Path constants
// ─────────────────────────────────────────────────────────────────────

/** Zip-path constants used by both directions of the pipeline.
 *  Centralised so a typo in one direction breaks the other's smoke
 *  immediately — they share the strings literally. */
export const VAULT_PATHS = {
  MANIFEST: "manifest.json",
  README: "README.md",
  PIECES_DIR: "pieces",
  AI_ANIMATIONS_DIR: "ai-animations",
  PIECE_JSON: "piece.json",
  PIECE_META: "meta.json",
  PIECE_ASSETS_DIR: "assets",
} as const;

/** Build the zip path for a piece's piece.json. */
export function piecePath(pieceId: string): string {
  return `${VAULT_PATHS.PIECES_DIR}/${pieceId}/${VAULT_PATHS.PIECE_JSON}`;
}

/** Build the zip path for a piece's meta.json. */
export function pieceMetaPath(pieceId: string): string {
  return `${VAULT_PATHS.PIECES_DIR}/${pieceId}/${VAULT_PATHS.PIECE_META}`;
}

/** Build the zip path for one of a piece's asset files. */
export function pieceAssetPath(pieceId: string, filename: string): string {
  return (
    `${VAULT_PATHS.PIECES_DIR}/${pieceId}/` +
    `${VAULT_PATHS.PIECE_ASSETS_DIR}/${filename}`
  );
}

/** Build the zip path for an AI animation's JSON file. */
export function aiAnimationPath(aiAnimationId: string): string {
  return `${VAULT_PATHS.AI_ANIMATIONS_DIR}/${aiAnimationId}.json`;
}

/** Test if a zip entry path is under `pieces/<id>/assets/` for some
 *  piece id. Returns the parsed parts on match, null otherwise. The
 *  reader uses this to enumerate assets without enumerating every
 *  zip entry. */
export function parsePieceAssetPath(
  zipPath: string,
): { pieceId: string; filename: string } | null {
  const parts = zipPath.split("/");
  if (parts.length !== 4) return null;
  if (parts[0] !== VAULT_PATHS.PIECES_DIR) return null;
  if (parts[2] !== VAULT_PATHS.PIECE_ASSETS_DIR) return null;
  const pieceId = parts[1];
  const filename = parts[3];
  if (!pieceId || !filename) return null;
  return { pieceId, filename };
}
