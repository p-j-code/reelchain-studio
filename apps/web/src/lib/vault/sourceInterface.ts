// apps/web/src/lib/vault/sourceInterface.ts
//
// v0.36 Phase B3 — Source-agnostic read interface for vault content.
//
// B1's planRestore/applyRestore originally accepted a File/Blob and
// read the contents via JSZip inline. B3 needs the SAME plan/apply
// logic to work against a connected vault folder (FileSystemDirectory-
// Handle from B2) — for the auto-recovery banner ("local empty, vault
// has content, restore from folder") and the explicit "Open from
// folder" affordance in the Backup panel.
//
// Rather than fork the plan/apply logic between zip and folder paths
// (the fast way to grow two divergent bugs), B3 introduces this thin
// `VaultSource` interface and migrates planRestore/applyRestore to
// take a `VaultSource` instead of a File. The two implementations
// (ZipVaultSource — File/Blob/Uint8Array → JSZip; FolderVaultSource
// → FileSystemDirectoryHandle) live in sibling files.
//
// Direction note: this interface is READ-ONLY by contract. B3 reads
// from the vault to import content back into local state; B2's
// vaultSyncEngine continues to be the ONLY writer to the folder. The
// two directions are intentionally separate modules to keep the
// reversibility invariant ("the vault is the user's data on their
// disk; Reelchain only writes to it during sync") legible at the
// type level. A method named `writePieceJson` does not appear here
// because it MUST not.
//
// Pure module — types only, no runtime behaviour. Implementations
// import this; the schema validator (manifestSchema.ts) is unaffected.

/**
 * Read surface for a vault — either a zip file or a connected folder.
 *
 * Implementations:
 *   - ZipVaultSource    — bytes come from a JSZip-loaded zip
 *   - FolderVaultSource — bytes come from a File System Access
 *                         directory handle (Chrome / Edge / Brave)
 *
 * All methods are async because the folder-handle implementation is
 * inherently async (the File System Access API is promise-based);
 * the zip implementation lazy-loads on first access and is then
 * synchronous internally, but still returns Promises for shape
 * uniformity.
 *
 * Error semantics:
 *   - `readManifest` throws if manifest.json is missing or unreadable.
 *     The caller is responsible for validating the parsed shape via
 *     `VaultManifestSchema` from manifestSchema.ts. This split keeps
 *     the IO concern (was the file there?) separate from the validation
 *     concern (does its content satisfy the schema?).
 *   - `readPieceMeta` returns null when meta.json is absent. Older
 *     vaults predate B0's meta.json — they are still valid vaults; the
 *     caller treats null as "no per-piece meta available" and proceeds
 *     without integrity verification for that piece.
 *   - All other methods throw on the underlying I/O failure with the
 *     native error type (DOMException with name "NotFoundError" for
 *     missing folder entries; jszip's own errors for missing zip
 *     entries).
 */
export interface VaultSource {
  /**
   * Read manifest.json and return its parsed JSON value WITHOUT
   * schema validation. The caller validates via VaultManifestSchema.
   * Throws if manifest.json is missing or not parseable as JSON.
   */
  readManifest(): Promise<unknown>;

  /**
   * Return the piece ids present in the vault. Implementations may
   * derive these from manifest.pieces OR by enumerating the pieces/
   * directory — both approaches are correct for a well-formed vault.
   * For B3, the planRestore path classifies pieces from the manifest
   * (the source of truth for what's "in" the vault) rather than from
   * this method, so the exact derivation strategy is not load-bearing.
   *
   * Returns an empty array when the pieces/ directory is missing
   * entirely (legal for a brand-new vault that has only AI animations).
   */
  listPieceIds(): Promise<string[]>;

  /** Raw bytes of pieces/<id>/piece.json. */
  readPieceJson(id: string): Promise<Uint8Array>;

  /**
   * Raw bytes of pieces/<id>/meta.json, or null if meta.json doesn't
   * exist for this piece. Older vaults may lack per-piece meta files.
   */
  readPieceMeta(id: string): Promise<Uint8Array | null>;

  /**
   * Asset filenames and their MIME types under pieces/<id>/assets/.
   * MIME types are derived from the file extension via B0's MIME
   * table (the inverse of the writer's MIME→ext mapping). The
   * caller uses these to construct Blobs for the blob store.
   *
   * Returns an empty array when the assets/ subdirectory doesn't
   * exist (legal: a piece may have no assets).
   *
   * Filenames with no extension or with nested paths are filtered
   * out — B0's layout invariant is a flat assets/ subdir with at
   * most one level of files.
   */
  listPieceAssets(
    id: string,
  ): Promise<Array<{ filename: string; mimeType: string }>>;

  /** Raw bytes of pieces/<id>/assets/<filename>. */
  readPieceAsset(id: string, filename: string): Promise<Uint8Array>;

  /**
   * AI animation ids — derived from ai-animations/*.json filenames
   * (strip the .json extension). Like listPieceIds, this is mostly a
   * convenience for tools that enumerate directly; the plan path
   * classifies AI animations from the manifest.
   */
  listAiAnimationIds(): Promise<string[]>;

  /** Raw bytes of ai-animations/<id>.json. */
  readAiAnimationJson(id: string): Promise<Uint8Array>;

  /**
   * Aggregate uncompressed size of asset bytes in the vault, in bytes.
   * Used by the RestorePlan.totalSizeBytes field, which the UI displays
   * as the human-readable "X MB" estimate next to the restore preview.
   *
   * Implementations may return a best-effort estimate: the zip
   * implementation pulls sizes from JSZip's internal _data field; the
   * folder implementation walks pieces/*\/assets/* summing File.size.
   * For an empty vault returns 0. Returning a slightly-off number is
   * fine — this is informational, not load-bearing.
   */
  totalSizeBytes(): Promise<number>;
}
