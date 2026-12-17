// apps/web/src/lib/vault/restoreBackup.ts
//
// v0.36 Phase B1 — Vault backup reader (two-phase restore).
// v0.36 Phase B3 — Source-agnostic refactor + folder wrappers.
//
// Architecture: plan → confirm → apply. The user must see what will
// happen BEFORE any state is written. This is the single most
// important UX invariant in B1; the dev-prompt brief lists "single-
// phase restore that writes during preview" as the first anti-
// pattern. The function pair below enforces the split structurally:
// planRestore reads the source but writes nothing, applyRestore takes
// the plan + user resolutions and writes.
//
// Sanitizer re-run: every AI animation extracted from the source flows
// through validateAndSanitize() — no exceptions. This is the B1
// brief's second anti-pattern ("bypassing the sanitizer on AI
// animations from 'trusted' zips"). The user's own previous export
// is re-validated identically to a stranger's pasted zip. The vault
// is untrusted storage; the sanitizer is the boundary. B3 inherits
// this contract for folder-sourced restores: a tampered animation in
// a connected vault folder is rejected exactly the same way as one
// in a tampered zip.
//
// Atomicity: per-piece all-or-nothing. A piece is committed to the
// store only after ALL its putBlob writes succeed. If any asset write
// fails, the piece is skipped and the pre-restore local piece is left
// intact. A QuotaExceededError aborts the entire apply immediately;
// `RestoreResult.fatal` is set and the apply returns with only the
// pieces committed before the abort. This makes "re-restore from the
// same source converges" true: a re-run only needs to commit pieces
// not yet in the store.
//
// B3 refactor shape: the load-bearing plan + apply functions now take
// a `VaultSource` (sourceInterface.ts) rather than a zip File. The
// behaviour is unchanged; the change is purely about WHERE the bytes
// come from. Three thin wrapper layers preserve compatibility:
//   - planRestore / applyRestore   — accept File|Blob|ArrayBuffer|
//                                    Uint8Array, delegate via
//                                    ZipVaultSource. The B1 smoke and
//                                    VaultBackupPanel use these.
//   - planRestoreFromZip /
//     applyRestoreFromZip          — explicit aliases for symmetry
//                                    with planRestoreFromFolder. New
//                                    callers should prefer these for
//                                    readability.
//   - planRestoreFromFolder /
//     applyRestoreFromFolder       — accept a FileSystemDirectoryHandle,
//                                    delegate via FolderVaultSource.
//                                    Used by B3's auto-recovery banner
//                                    and the "Open from folder" button.
//
// Dependency injection mirrors createBackup.ts — see the rationale
// there.

import {
  validateAndSanitize,
  type AiCssAnimationV1,
  type ContentPiece,
  type ValidationReason,
} from "@reelchain/shared";
import {
  parseManifestStrict,
  VaultManifestError,
  VaultPieceMetaSchema,
  type VaultManifestParsed,
} from "./manifestSchema.ts";
import { blobKeyFromAssetFilename } from "./vaultAssetPaths.ts";
import { ZipVaultSource, type ZipVaultInput } from "./zipVaultSource.ts";
import { FolderVaultSource } from "./folderVaultSource.ts";
import type { VaultSource } from "./sourceInterface.ts";
import { runStoreMigration } from "../../store/piece/migrationCallback.ts";
import { PIECES_STORE_VERSION } from "../../store/piece/coreSlice.ts";

// =================================================================
// Public types (unchanged from B1)
// =================================================================

/** Per-piece classification + display info. */
export interface RestorePlanPieceEntry {
  id: string;
  title: string;
  sceneCount: number;
  assetCount: number;
  status: "new" | "conflict";
  /** Set when status === "conflict". */
  localLastModified?: string;
  vaultLastModified: string;
}

/** Per-AI-animation classification. */
export interface RestorePlanAiEntry {
  id: string;
  label: string;
  status: "new" | "conflict";
}

/** The pure-read output of planRestore. The user reviews this; the
 *  UI builds the conflict-resolution form against it. No state has
 *  been touched at this point. */
export interface RestorePlan {
  manifest: VaultManifestParsed;
  pieces: RestorePlanPieceEntry[];
  aiAnimations: RestorePlanAiEntry[];
  totalAssets: number;
  /** Sum of uncompressed sizes of every asset blob in the vault. For
   *  zip sources this comes from JSZip's internal uncompressedSize;
   *  for folder sources from File.size on every asset file. Best-
   *  effort — the UI displays "—" if the number is 0 or unavailable. */
  totalSizeBytes: number;
}

export type ConflictResolution = "replace" | "skip" | "keep_both";

export interface RestoreResolutions {
  /** Keyed by conflict piece id. Pieces with status "new" do NOT
   *  need an entry — they're always applied. An entry for a non-
   *  conflict piece is ignored. */
  pieceResolutions: Record<string, ConflictResolution>;
  /** Keyed by conflict AI animation id. Same rules as above. */
  aiAnimationResolutions: Record<string, ConflictResolution>;
}

export interface RestoreResult {
  piecesAdded: number;
  piecesReplaced: number;
  piecesSkipped: number;
  piecesKeptBoth: number;
  aiAnimationsAdded: number;
  aiAnimationsReplaced: number;
  aiAnimationsSkipped: number;
  aiAnimationsKeptBoth: number;
  assetsRestored: number;
  /** AI animations rejected by the sanitizer during apply. They
   *  were present in the source but failed validateAndSanitize, so
   *  the store was NOT touched for them. Surfaced separately from
   *  conflict-resolution so the UI can render a distinct warning. */
  aiAnimationsRejected: Array<{
    id: string;
    label: string;
    reasons: ValidationReason[];
  }>;
  /** Per-piece errors (e.g. SHA-256 mismatch on piece.json). Other
   *  pieces continue past these — these are soft, recoverable
   *  failures that skip a single piece without committing it. */
  errors: Array<{
    kind:
      | "piece_sha_mismatch"
      | "piece_parse_error"
      | "asset_write_failed"
      | "asset_sha_mismatch" // m3 — asset bytes don't match meta.json digest
      | "keep_both_collision" // m2 — couldn't mint a non-colliding fresh id
      | "piece_migration_failed"; // M6 — store-version migration threw
    pieceId: string;
    detail: string;
  }>;
  /**
   * Set when the apply was aborted by a storage-fatal error (e.g. quota
   * exceeded). When present, `piecesAdded/Replaced/KeptBoth` count only
   * the pieces that committed before the abort. No piece attempted after
   * the abort is counted. The UI must NOT report success when this field
   * is set.
   */
  fatal?: {
    kind: "quota_exceeded" | "storage_error";
    detail: string;
    committedPieceIds: string[];
    abortedAt: string; // ISO timestamp
  };
}

/** State that planRestore reads to classify entries new vs conflict. */
export interface RestoreReadContext {
  localPieces: Record<string, ContentPiece>;
  localAiAnimations: Record<string, AiCssAnimationV1>;
}

/** Write surface that applyRestore consumes. The settings panel
 *  populates this from the live stores + blobStore.putBlob + the
 *  id generators. */
export interface RestoreWriteTargets {
  /** Snapshot of local state at apply time, used for keep-both
   *  collision avoidance (the fresh id generators are random; we
   *  want defence-in-depth against an unlikely collision). */
  localPieces: Record<string, ContentPiece>;
  localAiAnimations: Record<string, AiCssAnimationV1>;

  /** Add or replace a piece in the store. Matches the existing
   *  set semantics in usePieceStore (overwrites by id). */
  upsertPiece: (piece: ContentPiece) => void;

  /** Add or replace an AI animation. Matches useAiAnimationsStore.add. */
  upsertAiAnimation: (anim: AiCssAnimationV1) => void;

  /** Write a single blob to IndexedDB. Real: blobStore.putBlob. */
  putBlob: (key: string, blob: Blob) => Promise<void>;

  /** Mint a fresh piece id for keep-both. Real: generatePieceId. */
  freshPieceId: () => string;

  /** Mint a fresh AI animation id for keep-both. Real: freshAiId. */
  freshAiAnimationId: () => string;
}

// =================================================================
// planRestoreFromSource — Phase 1, source-agnostic (READ ONLY)
// =================================================================

/** The load-bearing read path. B1's planRestore() was extracted into
 *  this function and parameterised over `VaultSource`. The wrapper
 *  layers below (planRestore for zip, planRestoreFromFolder for
 *  folder) construct a source and call here.
 *
 *  Throws:
 *    - `VaultManifestError` if manifest.json is missing or fails the
 *      zod schema. The caller catches and renders the message in UI.
 *    - Generic Error for unrecoverable read failures (e.g. permission
 *      revoked mid-read for a folder source).
 *
 *  Does NOT throw for: missing per-piece directories, missing asset
 *  files, missing AI animation files. Those are deferred to
 *  applyRestoreFromSource where they become per-entry errors in
 *  RestoreResult rather than aborting the whole restore.
 */
export async function planRestoreFromSource(
  source: VaultSource,
  ctx: RestoreReadContext,
): Promise<RestorePlan> {
  // ── 1. Read + validate manifest ───────────────────────────────
  let manifestRaw: unknown;
  try {
    manifestRaw = await source.readManifest();
  } catch (err) {
    // Distinguish "no manifest at all" (the source said so) from "I
    // got back something I couldn't parse" (JSON.parse threw). Both
    // are valid VaultManifestError surfaces — the UI renders message
    // verbatim, so the more specific phrasing helps the user.
    const message =
      err instanceof Error
        ? err.message.includes("does not contain") ||
          err.message.includes("not a Reelchain")
          ? "This source does not contain a manifest.json file — it isn't a Reelchain vault."
          : `Could not read manifest.json: ${err.message}`
        : `Could not read manifest.json: ${String(err)}`;
    throw new VaultManifestError(
      message,
      // Synthesise a ZodError-shaped placeholder so the type contract
      // on VaultManifestError stays satisfied without forcing every
      // throw site to construct one. Empty issues array is meaningful:
      // "no field-level diagnostics, the problem is the file's
      // absence/unreadability."
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { issues: [] } as any,
    );
  }
  const manifest = parseManifestStrict(manifestRaw); // throws VaultManifestError on invalid

  // ── 2. Classify pieces ────────────────────────────────────────
  const pieceEntries: RestorePlanPieceEntry[] = manifest.pieces.map((entry) => {
    const local = ctx.localPieces[entry.id];
    if (local) {
      return {
        id: entry.id,
        title: entry.title,
        sceneCount: entry.sceneCount,
        assetCount: entry.assetCount,
        status: "conflict" as const,
        localLastModified: local.updatedAt,
        vaultLastModified: entry.lastModified,
      };
    }
    return {
      id: entry.id,
      title: entry.title,
      sceneCount: entry.sceneCount,
      assetCount: entry.assetCount,
      status: "new" as const,
      vaultLastModified: entry.lastModified,
    };
  });

  // ── 3. Classify AI animations ─────────────────────────────────
  const aiEntries: RestorePlanAiEntry[] = manifest.aiAnimations.map((entry) => {
    const local = ctx.localAiAnimations[entry.id];
    return {
      id: entry.id,
      label: entry.label,
      status: local ? ("conflict" as const) : ("new" as const),
    };
  });

  // ── 4. Tally totalAssets / totalSizeBytes from the source ─────
  // We iterate the manifest's piece ids and sum each piece's asset
  // count. This is the source-agnostic generalisation of B1's
  // zip.forEach + parsePieceAssetPath walk. The source's own
  // totalSizeBytes() handles the size estimate.
  let totalAssets = 0;
  for (const pieceEntry of manifest.pieces) {
    try {
      const assets = await source.listPieceAssets(pieceEntry.id);
      totalAssets += assets.length;
    } catch {
      // Missing assets/ dir for a piece is benign during planning —
      // applyRestoreFromSource surfaces real read failures per piece.
    }
  }
  const totalSizeBytes = await source.totalSizeBytes();

  return {
    manifest,
    pieces: pieceEntries,
    aiAnimations: aiEntries,
    totalAssets,
    totalSizeBytes,
  };
}

// =================================================================
// applyRestoreFromSource — Phase 2, source-agnostic (WRITES)
// =================================================================

export async function applyRestoreFromSource(
  source: VaultSource,
  plan: RestorePlan,
  resolutions: RestoreResolutions,
  targets: RestoreWriteTargets,
): Promise<RestoreResult> {
  const result: RestoreResult = {
    piecesAdded: 0,
    piecesReplaced: 0,
    piecesSkipped: 0,
    piecesKeptBoth: 0,
    aiAnimationsAdded: 0,
    aiAnimationsReplaced: 0,
    aiAnimationsSkipped: 0,
    aiAnimationsKeptBoth: 0,
    assetsRestored: 0,
    aiAnimationsRejected: [],
    errors: [],
  };

  // Pieces that have been fully committed (piece.json upserted after
  // ALL their asset writes succeeded). On a quota-fatal abort this is
  // surfaced in `result.fatal.committedPieceIds` so the UI can tell the
  // user exactly how much landed before storage ran out.
  const committedPieceIds: string[] = [];

  // ── 1. Pieces ─────────────────────────────────────────────────
  for (const planEntry of plan.pieces) {
    const action = decidePieceAction(planEntry, resolutions);

    if (action === "skip") {
      result.piecesSkipped += 1;
      continue;
    }

    // Read piece.json bytes from the source.
    let pieceJsonBytes: Uint8Array;
    try {
      pieceJsonBytes = await source.readPieceJson(planEntry.id);
    } catch (err) {
      result.errors.push({
        kind: "piece_parse_error",
        pieceId: planEntry.id,
        detail: `piece.json missing or unreadable: ${
          err instanceof Error ? err.message : String(err)
        }`,
      });
      continue;
    }

    // Integrity check: SHA-256 vs manifest. A mismatch means the
    // source was tampered with or partially written; surface and skip.
    const actualSha = await sha256Hex(pieceJsonBytes);
    const manifestEntry = plan.manifest.pieces.find(
      (p) => p.id === planEntry.id,
    );
    if (
      manifestEntry &&
      manifestEntry.pieceJsonSha256 &&
      actualSha !== manifestEntry.pieceJsonSha256
    ) {
      result.errors.push({
        kind: "piece_sha_mismatch",
        pieceId: planEntry.id,
        detail:
          `Expected SHA-256 ${manifestEntry.pieceJsonSha256}, ` +
          `got ${actualSha}. Source may be corrupted.`,
      });
      continue;
    }

    // Parse piece.json. Failures here are also non-fatal for the
    // overall restore but kill this one piece.
    let parsedPiece: ContentPiece;
    try {
      const text = textDecoder.decode(pieceJsonBytes);
      parsedPiece = JSON.parse(text) as ContentPiece;
    } catch (err) {
      result.errors.push({
        kind: "piece_parse_error",
        pieceId: planEntry.id,
        detail: `Failed to parse piece.json: ${
          err instanceof Error ? err.message : String(err)
        }`,
      });
      continue;
    }

    // M6: migrate the piece from the backup's store version to the
    // current one. The manifest records the store version at backup
    // time; if it's older than the current PIECES_STORE_VERSION, run
    // the persist migration on this piece alone before applying it —
    // so the piece arrives at the current shape instead of landing
    // stale and crashing the renderer. The migration is idempotent:
    // when sourceStoreVersion === PIECES_STORE_VERSION the whole block
    // is skipped and parsedPiece is unchanged. runStoreMigration is
    // built for the full store, so we wrap the single piece in a
    // { pieces: { [id]: piece } } envelope and extract it back out.
    //
    // A real plan always carries manifest.client (the manifest schema
    // makes it required). The optional-chain fallback to the current
    // version is purely defensive: if a caller hands us a plan with no
    // recorded store version we can't know what to migrate FROM, so we
    // leave the piece untouched rather than blindly running every
    // migration step from 0.
    const sourceStoreVersion =
      plan.manifest.client?.piecesStoreVersion ?? PIECES_STORE_VERSION;
    if (sourceStoreVersion < PIECES_STORE_VERSION) {
      try {
        const migrationInput = { pieces: { [parsedPiece.id]: parsedPiece } };
        const migrated = runStoreMigration(migrationInput, sourceStoreVersion);
        const migratedPiece = migrated.pieces?.[parsedPiece.id] as
          | ContentPiece
          | undefined;
        if (!migratedPiece) {
          throw new Error("Migration returned no piece");
        }
        parsedPiece = migratedPiece;
      } catch (err) {
        result.errors.push({
          kind: "piece_migration_failed",
          pieceId: planEntry.id,
          detail: `Store migration (v${sourceStoreVersion} → v${PIECES_STORE_VERSION}) failed: ${
            err instanceof Error ? err.message : String(err)
          }`,
        });
        continue;
      }
    }

    // Decide the effective id this piece will live under. For
    // replace + new, that's the original id. For keep_both we mint
    // a fresh id (with collision guard against local state) and
    // rewrite every embedded blob-key reference inside piece.json.
    let effectiveId = parsedPiece.id;
    let pieceToWrite: ContentPiece = parsedPiece;
    const originalId = parsedPiece.id;

    if (action === "keep_both") {
      // Mint a fresh id, guarding against the unlikely-but-not-
      // impossible collision with an existing local id.
      let candidate = targets.freshPieceId();
      let guard = 0;
      while (candidate in targets.localPieces && guard < 16) {
        candidate = targets.freshPieceId();
        guard += 1;
      }
      // m2: if we exhausted retries and still have a collision, skip the
      // piece rather than clobbering the existing local one. The whole
      // point of keep_both is to never lose data; overwriting an
      // existing local id defeats that entirely.
      if (candidate in targets.localPieces) {
        result.errors.push({
          kind: "keep_both_collision",
          pieceId: originalId,
          detail:
            `Could not mint a non-colliding id after ${guard} tries; ` +
            `piece "${originalId}" skipped to avoid overwriting local data.`,
        });
        continue;
      }
      effectiveId = candidate;

      // m1: rewrite every embedded blob-key reference inside the piece
      // from `${originalId}/...` to `${effectiveId}/...`. Done
      // structurally over the known blob-ref fields (rewriteBlobKeys)
      // rather than JSON.stringify/split/join on the whole document —
      // so a user-authored free-text value that happens to contain the
      // old id (e.g. a label or research topic) is never corrupted.
      // Covered fields:
      //   - masterFootage.fileRef
      //   - scene.{primary,secondary,tertiary}.imageRef / videoRef
      //   - scene.secondary.cssAnimationProps.image (anchored polaroid)
      //   - scene.assetSlots[].fileRef
      pieceToWrite = rewriteBlobKeys(parsedPiece, originalId, effectiveId);
      pieceToWrite = { ...pieceToWrite, id: effectiveId };
      pieceToWrite.label = makeKeepBothLabel(pieceToWrite);
      // Stamp updatedAt to "now" so the imported copy sorts ahead
      // of the local original in the library list.
      pieceToWrite.updatedAt = new Date().toISOString();
    }

    // Restore assets. For each asset listed by the source under the
    // ORIGINAL id (that's where the source has them), reverse-derive
    // its blob key with the EFFECTIVE id (so keep-both copies write
    // to a fresh keyspace that matches the rewritten references in
    // piece.json).
    let assets: Array<{ filename: string; mimeType: string }> = [];
    try {
      assets = await source.listPieceAssets(originalId);
    } catch {
      // No assets dir is benign; the piece itself can still apply.
      assets = [];
    }

    // m3: read per-piece meta BEFORE the asset loop so the recorded
    // SHA-256 digests are available for per-asset integrity checks. A
    // missing meta.json (older vault) or a malformed one leaves
    // assetSha256s null — verification is then skipped for this piece,
    // exactly as before meta.json existed. A bad meta is not fatal.
    let assetSha256s: Record<string, string> | null = null;
    // Phase 9 carry (Phase 3 review MINOR-1): readPieceMeta is the one
    // pre-asset-loop source read outside a guard. FolderVaultSource
    // re-throws anything that isn't NotFoundError, so a folder-permission
    // revocation mid-restore would reject here and throw out of
    // applyRestoreFromSource, bypassing the otherwise-clean per-piece
    // abort path. Treat a read failure the same as "no meta": the piece
    // still restores, just without the meta integrity check.
    let metaBytes: Uint8Array | null = null;
    try {
      metaBytes = await source.readPieceMeta(originalId);
    } catch {
      metaBytes = null;
    }
    if (metaBytes) {
      try {
        const metaText = textDecoder.decode(metaBytes);
        const metaJson = JSON.parse(metaText);
        const metaCheck = VaultPieceMetaSchema.safeParse(metaJson);
        if (metaCheck.success) {
          assetSha256s = metaCheck.data.assetSha256s;
        }
        // If safeParse fails, assetSha256s stays null — skip
        // verification for this piece (same as no meta).
      } catch {
        // readPieceMeta succeeded but decode/parse threw — same
        // treatment: no verification, piece still applies.
      }
    }

    // Asset writes are the only IndexedDB-touching step, so this is
    // the sole place a QuotaExceededError can originate. Two failure
    // modes are distinguished:
    //   - QuotaExceededError → FATAL: abort the entire apply (no
    //     further pieces) and return with `result.fatal` set. Storage
    //     is exhausted; continuing would only record more failures.
    //   - any other error → SOFT: this piece is unrecoverable for now,
    //     so we skip its upsert (all-or-nothing) but keep going with
    //     the remaining pieces.
    let pieceAssetFailed = false;
    for (const { filename, mimeType } of assets) {
      try {
        const bytes = await source.readPieceAsset(originalId, filename);

        // m3: verify asset bytes against the meta.json digest when one
        // was recorded for this filename. A mismatch means the asset
        // was corrupted or tampered after the backup was written; fail
        // this asset (and thus the piece, via Phase 1's all-or-nothing
        // rule) rather than writing a corrupt blob. Treated as a SOFT
        // asset failure — the same path as a non-quota putBlob error,
        // not a fatal abort.
        if (assetSha256s !== null) {
          const expectedDigest = assetSha256s[filename];
          if (expectedDigest !== undefined) {
            const actualDigest = await sha256Hex(bytes);
            if (actualDigest !== expectedDigest) {
              pieceAssetFailed = true;
              result.errors.push({
                kind: "asset_sha_mismatch",
                pieceId: effectiveId,
                detail:
                  `Asset "${filename}": expected SHA-256 ${expectedDigest}, ` +
                  `got ${actualDigest}. Asset may be corrupted.`,
              });
              continue; // skip putBlob for this asset
            }
          }
          // filename absent from assetSha256s → no digest recorded for
          // it; proceed without verification (meta may be incomplete).
        }

        const blob = new Blob([bytes], { type: mimeType });
        const blobKey = blobKeyFromAssetFilename(filename, effectiveId);
        await targets.putBlob(blobKey, blob);
        result.assetsRestored += 1;
      } catch (err) {
        if (isQuotaError(err)) {
          // ABORT THE ENTIRE APPLY — no further pieces are attempted.
          result.fatal = {
            kind: "quota_exceeded",
            detail:
              err instanceof Error && err.message
                ? err.message
                : "Storage quota exceeded",
            committedPieceIds: [...committedPieceIds],
            abortedAt: new Date().toISOString(),
          };
          return result;
        }
        // Per-asset soft failure. Mark the piece so it is NOT upserted
        // (all-or-nothing per piece) but keep iterating the remaining
        // assets so the error list reflects the full failure set.
        pieceAssetFailed = true;
        result.errors.push({
          kind: "asset_write_failed",
          pieceId: effectiveId,
          detail: `Asset "${filename}": ${
            err instanceof Error ? err.message : String(err)
          }`,
        });
      }
    }

    // All-or-nothing: if any asset write failed (non-fatally), skip the
    // upsert entirely. The pre-restore local piece is left untouched; a
    // re-restore from the same source can retry this piece cleanly.
    if (pieceAssetFailed) {
      continue;
    }

    // Finally, write the piece itself to the store. Only reached when
    // every asset write for this piece succeeded. upsertPiece is a
    // synchronous Zustand call and does not touch IndexedDB, so it
    // cannot raise a QuotaExceededError — the guard above is the only
    // location quota is checked.
    targets.upsertPiece(pieceToWrite);
    committedPieceIds.push(effectiveId);
    if (action === "replace") result.piecesReplaced += 1;
    else if (action === "keep_both") result.piecesKeptBoth += 1;
    else result.piecesAdded += 1;
  }

  // ── 2. AI animations ──────────────────────────────────────────
  for (const planEntry of plan.aiAnimations) {
    const action = decideAiAction(planEntry, resolutions);

    if (action === "skip") {
      result.aiAnimationsSkipped += 1;
      continue;
    }

    let animBytes: Uint8Array;
    try {
      animBytes = await source.readAiAnimationJson(planEntry.id);
    } catch {
      // Animation listed in manifest but not present in source — treat
      // as a sanitizer rejection with a synthetic reason. Surfaces
      // the same way as a real validation failure.
      result.aiAnimationsRejected.push({
        id: planEntry.id,
        label: planEntry.label,
        reasons: [
          {
            gate: "schema",
            code: "schema.zip_entry_missing",
            detail: `ai-animations/${planEntry.id}.json missing from source`,
          },
        ],
      });
      continue;
    }

    const animText = textDecoder.decode(animBytes);
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(animText);
    } catch (err) {
      result.aiAnimationsRejected.push({
        id: planEntry.id,
        label: planEntry.label,
        reasons: [
          {
            gate: "schema",
            code: "schema.parse_failed",
            detail: `JSON parse failure: ${
              err instanceof Error ? err.message : String(err)
            }`,
          },
        ],
      });
      continue;
    }

    // THE SECURITY BOUNDARY. Per B1 brief: "No trusted sources. Re-
    // validate every time." The user's own previous export is re-
    // validated identically to a stranger's pasted zip. B3 extends
    // this to folder-sourced restores: the vault folder is the user's
    // disk, and the disk is untrusted (the user, another app, or a
    // sync conflict may have modified bytes since the last write).
    const sanitized = validateAndSanitize(parsedRaw);
    if (!sanitized.ok) {
      result.aiAnimationsRejected.push({
        id: planEntry.id,
        label: planEntry.label,
        reasons: sanitized.reasons,
      });
      continue;
    }

    let toWrite = sanitized.value;

    if (action === "keep_both") {
      // Mint a fresh id and rewrite identifiers via A4's existing
      // helper (id rewrites in CSS selectors, keyframes, and HTML
      // data-anim-id attributes). The dynamic import mirrors B1's
      // original pattern — avoids a static dep loop in the test
      // fixture graph.
      const fresh = targets.freshAiAnimationId();
      const { rewriteIdentifiers } = await import(
        "../aiAnimationGeneration/identifiers.ts"
      );
      const rewritten = rewriteIdentifiers(
        sanitized.value as unknown as Record<string, unknown>,
        fresh,
      ) as unknown as AiCssAnimationV1;
      const newLabel = `${sanitized.value.label} (imported)`;
      toWrite = { ...rewritten, label: newLabel };
    }

    targets.upsertAiAnimation(toWrite);
    if (action === "replace") result.aiAnimationsReplaced += 1;
    else if (action === "keep_both") result.aiAnimationsKeptBoth += 1;
    else result.aiAnimationsAdded += 1;
  }

  return result;
}

// =================================================================
// Zip wrappers — preserve B1's call sites and smoke contract
// =================================================================

/** Read + plan a restore from a zip file. Identical signature to B1.
 *  The B1 smoke and VaultBackupPanel call this; the implementation
 *  routes through ZipVaultSource so the source-agnostic core is
 *  exercised on every restore path. */
export async function planRestore(
  input: ZipVaultInput,
  ctx: RestoreReadContext,
): Promise<RestorePlan> {
  return planRestoreFromSource(new ZipVaultSource(input), ctx);
}

/** Apply a restore plan from a zip file. Identical signature to B1. */
export async function applyRestore(
  input: ZipVaultInput,
  plan: RestorePlan,
  resolutions: RestoreResolutions,
  targets: RestoreWriteTargets,
): Promise<RestoreResult> {
  return applyRestoreFromSource(
    new ZipVaultSource(input),
    plan,
    resolutions,
    targets,
  );
}

/** Explicit alias for planRestore. New code that calls this side-by-
 *  side with planRestoreFromFolder reads more clearly with the
 *  matching naming. */
export const planRestoreFromZip = planRestore;

/** Explicit alias for applyRestore. */
export const applyRestoreFromZip = applyRestore;

// =================================================================
// Folder wrappers — B3's new entry points
// =================================================================

/** Read + plan a restore from a connected vault folder. Used by the
 *  auto-recovery banner (VaultAutoRecoveryBanner) and the "Open from
 *  folder" affordance in the Backup panel.
 *
 *  Permission contract: the caller must have already verified that
 *  the browser grants read access to the handle (folderHandleStore's
 *  ensureVaultPermission or queryPermission returning "granted"). This
 *  function does not call requestPermission — that needs a user
 *  gesture and is the caller's responsibility. */
export async function planRestoreFromFolder(
  handle: FileSystemDirectoryHandle,
  ctx: RestoreReadContext,
): Promise<RestorePlan> {
  return planRestoreFromSource(new FolderVaultSource(handle), ctx);
}

/** Apply a restore plan from a connected vault folder. */
export async function applyRestoreFromFolder(
  handle: FileSystemDirectoryHandle,
  plan: RestorePlan,
  resolutions: RestoreResolutions,
  targets: RestoreWriteTargets,
): Promise<RestoreResult> {
  return applyRestoreFromSource(
    new FolderVaultSource(handle),
    plan,
    resolutions,
    targets,
  );
}

// =================================================================
// Helpers
// =================================================================

const textDecoder = new TextDecoder("utf-8");

/** True for a storage-exhaustion DOMException. Mirrors
 *  vaultSyncEngine.ts's isQuotaError exactly — the `name` check is the
 *  canonical predicate; we deliberately do NOT fall back to
 *  `err.code === 22` or a message substring, both of which are
 *  unreliable across engines. */
function isQuotaError(err: unknown): boolean {
  return (
    typeof DOMException !== "undefined" &&
    err instanceof DOMException &&
    err.name === "QuotaExceededError"
  );
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function decidePieceAction(
  entry: RestorePlanPieceEntry,
  resolutions: RestoreResolutions,
): ConflictResolution | "add" {
  if (entry.status === "new") return "add";
  // status === "conflict" — needs a resolution
  const r = resolutions.pieceResolutions[entry.id];
  // Default to "skip" for any conflict the user didn't explicitly
  // resolve. The UI is supposed to require an explicit choice; this
  // is a defence-in-depth safe default.
  return r ?? "skip";
}

function decideAiAction(
  entry: RestorePlanAiEntry,
  resolutions: RestoreResolutions,
): ConflictResolution | "add" {
  if (entry.status === "new") return "add";
  const r = resolutions.aiAnimationResolutions[entry.id];
  return r ?? "skip";
}

/** Append " (imported)" to the piece's display label for keep-both
 *  restores. Mirrors duplicatePiece's " (copy)" pattern. Cap at 50
 *  chars before the suffix to keep it readable. */
function makeKeepBothLabel(piece: ContentPiece): string {
  const base =
    (typeof piece.label === "string" && piece.label.trim()) ||
    (typeof piece.research?.topic === "string" &&
      piece.research.topic.trim()) ||
    "Untitled";
  const trimmed = base.length > 50 ? base.slice(0, 50).trim() : base;
  return `${trimmed} (imported)`;
}

/**
 * Rewrite blob-key references in a piece from `${oldId}/...` to
 * `${newId}/...`. Operates on the known blob-ref fields structurally
 * rather than doing JSON.stringify/split/join on the whole document,
 * so a user string value that happens to contain the old id (a label,
 * a research topic, a caption) is never corrupted.
 *
 * Fields rewritten (each only if it exists and starts with oldId+"/"):
 *   masterFootage.fileRef
 *   storyboard.scenes[*].primary.imageRef
 *   storyboard.scenes[*].primary.videoRef
 *   storyboard.scenes[*].secondary.imageRef
 *   storyboard.scenes[*].secondary.videoRef
 *   storyboard.scenes[*].secondary.cssAnimationProps.image
 *   storyboard.scenes[*].tertiary.imageRef
 *   storyboard.scenes[*].tertiary.videoRef
 *   storyboard.scenes[*].assetSlots[*].fileRef
 *
 * Piece ids are filesystem-safe `[A-Za-z0-9_-]` by construction
 * (PieceId in manifestSchema.ts), so the `startsWith(oldId + "/")`
 * check is unambiguous — a ref either begins with the id-prefix or it
 * doesn't. Inner objects are typed `unknown` and spread shallowly to
 * avoid importing the deep piece-shape types; everything not in the
 * known blob-ref set passes through untouched.
 */
function rewriteBlobKeys(
  piece: ContentPiece,
  oldId: string,
  newId: string,
): ContentPiece {
  const prefix = `${oldId}/`;

  function rewriteRef(ref: string | undefined): string | undefined {
    if (typeof ref === "string" && ref.startsWith(prefix)) {
      return `${newId}/${ref.slice(prefix.length)}`;
    }
    return ref;
  }

  function rewriteSource(src: unknown): unknown {
    if (!src || typeof src !== "object") return src;
    const s = src as Record<string, unknown>;
    const out: Record<string, unknown> = { ...s };
    if (typeof s.imageRef === "string") out.imageRef = rewriteRef(s.imageRef);
    if (typeof s.videoRef === "string") out.videoRef = rewriteRef(s.videoRef);
    if (s.cssAnimationProps && typeof s.cssAnimationProps === "object") {
      const props = s.cssAnimationProps as Record<string, unknown>;
      if (typeof props.image === "string") {
        out.cssAnimationProps = {
          ...props,
          image: rewriteRef(props.image),
        };
      }
    }
    return out;
  }

  // Shallow-copy the top-level piece.
  let out: ContentPiece = { ...piece };

  // masterFootage.fileRef
  if (out.masterFootage && typeof out.masterFootage === "object") {
    const mf = out.masterFootage as unknown as Record<string, unknown>;
    if (typeof mf.fileRef === "string") {
      out = {
        ...out,
        masterFootage: { ...mf, fileRef: rewriteRef(mf.fileRef) },
      } as ContentPiece;
    }
  }

  // storyboard.scenes[*]
  const scenes = out.storyboard?.scenes;
  if (Array.isArray(scenes)) {
    const rewrittenScenes = scenes.map((scene: unknown) => {
      if (!scene || typeof scene !== "object") return scene;
      const s = scene as Record<string, unknown>;
      return {
        ...s,
        primary: rewriteSource(s.primary),
        secondary: rewriteSource(s.secondary),
        tertiary: rewriteSource(s.tertiary),
        assetSlots: Array.isArray(s.assetSlots)
          ? (s.assetSlots as Array<unknown>).map((slot) => {
              if (!slot || typeof slot !== "object") return slot;
              const sl = slot as Record<string, unknown>;
              return {
                ...sl,
                fileRef:
                  typeof sl.fileRef === "string"
                    ? rewriteRef(sl.fileRef)
                    : sl.fileRef,
              };
            })
          : s.assetSlots,
      };
    });
    out = {
      ...out,
      storyboard: { ...out.storyboard, scenes: rewrittenScenes },
    } as ContentPiece;
  }

  return out;
}
