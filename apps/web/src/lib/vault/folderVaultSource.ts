// apps/web/src/lib/vault/folderVaultSource.ts
//
// v0.36 Phase B3 — VaultSource implementation backed by a connected
// vault folder (FileSystemDirectoryHandle, from the File System Access
// API).
//
// Direction: READ-ONLY. This module never writes. Folder writes are
// owned by B2's vaultSyncEngine. Keeping read and write on separate
// modules (and on opposite VaultSource directions) is what lets us
// reason locally about "did sync write this?" vs "did the user import
// it back?". A method named `writePieceJson` does not appear here
// because it MUST not.
//
// Permission contract: the caller must have already verified that the
// browser grants read access to the handle (queryPermission returning
// "granted"). This module does NOT call requestPermission — that
// requires a user gesture and is the responsibility of the boot path
// (folderHandleStore.ensureVaultPermission) or B2's reconnect banner.
// Callers that violate this contract will see DOMException on the
// first read.
//
// Missing-directory tolerance:
//   - Missing pieces/ dir → listPieceIds returns [].
//   - Missing ai-animations/ dir → listAiAnimationIds returns [].
//   - Missing meta.json for a piece → readPieceMeta returns null.
// All other missing files throw — they would indicate the manifest
// is out of sync with the on-disk layout, which is a real error the
// caller should surface.

import {
  extensionOf,
  mimeFromExtension,
  VAULT_PATHS,
} from "./vaultAssetPaths.ts";
import type { VaultSource } from "./sourceInterface.ts";

/** Structural duck-type for the File System Access API. We bypass the
 *  DOM lib's FileSystemDirectoryHandle because (a) it varies across
 *  TypeScript versions and (b) the actual values() iterator isn't part
 *  of the stable DOM types yet. Same approach as B2's vaultSyncEngine. */
interface FsDirectoryHandle {
  readonly kind: "directory";
  readonly name: string;
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FsFileHandle>;
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FsDirectoryHandle>;
  values(): AsyncIterableIterator<FsFileHandle | FsDirectoryHandle>;
}
interface FsFileHandle {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<FsFile>;
}
interface FsFile {
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}

/** Returns true when the error is a DOMException with name
 *  "NotFoundError" — File System Access's signal for "this entry
 *  doesn't exist". Implementations vary on whether they throw native
 *  DOMException or a polyfill; structural detection is safest. */
function isNotFoundError(err: unknown): boolean {
  if (err instanceof Error && err.name === "NotFoundError") return true;
  // Some test environments throw a plain object with .name. Be tolerant.
  if (
    typeof err === "object" &&
    err !== null &&
    "name" in err &&
    (err as { name: unknown }).name === "NotFoundError"
  ) {
    return true;
  }
  return false;
}

export class FolderVaultSource implements VaultSource {
  constructor(
    private readonly handle: FsDirectoryHandle | FileSystemDirectoryHandle,
  ) {}

  /** Cast helper — the runtime value is a structural-duck-type handle. */
  private get root(): FsDirectoryHandle {
    return this.handle as unknown as FsDirectoryHandle;
  }

  // ── Manifest ────────────────────────────────────────────────────

  async readManifest(): Promise<unknown> {
    const fh = await this.root.getFileHandle(VAULT_PATHS.MANIFEST, {
      create: false,
    });
    const file = await fh.getFile();
    const text = await file.text();
    return JSON.parse(text);
  }

  // ── Pieces ──────────────────────────────────────────────────────

  async listPieceIds(): Promise<string[]> {
    const ids: string[] = [];
    try {
      const piecesDir = await this.root.getDirectoryHandle(
        VAULT_PATHS.PIECES_DIR,
        { create: false },
      );
      for await (const entry of piecesDir.values()) {
        if (entry.kind === "directory") {
          ids.push(entry.name);
        }
      }
    } catch (err) {
      if (isNotFoundError(err)) return [];
      throw err;
    }
    return ids;
  }

  async readPieceJson(id: string): Promise<Uint8Array> {
    const piecesDir = await this.root.getDirectoryHandle(
      VAULT_PATHS.PIECES_DIR,
      { create: false },
    );
    const pieceDir = await piecesDir.getDirectoryHandle(id, { create: false });
    const fh = await pieceDir.getFileHandle(VAULT_PATHS.PIECE_JSON, {
      create: false,
    });
    const file = await fh.getFile();
    return new Uint8Array(await file.arrayBuffer());
  }

  async readPieceMeta(id: string): Promise<Uint8Array | null> {
    try {
      const piecesDir = await this.root.getDirectoryHandle(
        VAULT_PATHS.PIECES_DIR,
        { create: false },
      );
      const pieceDir = await piecesDir.getDirectoryHandle(id, {
        create: false,
      });
      const fh = await pieceDir.getFileHandle(VAULT_PATHS.PIECE_META, {
        create: false,
      });
      const file = await fh.getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async listPieceAssets(
    id: string,
  ): Promise<Array<{ filename: string; mimeType: string }>> {
    let assetsDir: FsDirectoryHandle;
    try {
      const piecesDir = await this.root.getDirectoryHandle(
        VAULT_PATHS.PIECES_DIR,
        { create: false },
      );
      const pieceDir = await piecesDir.getDirectoryHandle(id, {
        create: false,
      });
      assetsDir = await pieceDir.getDirectoryHandle(
        VAULT_PATHS.PIECE_ASSETS_DIR,
        { create: false },
      );
    } catch (err) {
      if (isNotFoundError(err)) return [];
      throw err;
    }

    const out: Array<{ filename: string; mimeType: string }> = [];
    for await (const entry of assetsDir.values()) {
      if (entry.kind !== "file") continue;
      const filename = entry.name;
      if (filename.length === 0) continue;
      out.push({
        filename,
        mimeType: mimeFromExtension(extensionOf(filename)),
      });
    }
    return out;
  }

  async readPieceAsset(id: string, filename: string): Promise<Uint8Array> {
    const piecesDir = await this.root.getDirectoryHandle(
      VAULT_PATHS.PIECES_DIR,
      { create: false },
    );
    const pieceDir = await piecesDir.getDirectoryHandle(id, { create: false });
    const assetsDir = await pieceDir.getDirectoryHandle(
      VAULT_PATHS.PIECE_ASSETS_DIR,
      { create: false },
    );
    const fh = await assetsDir.getFileHandle(filename, { create: false });
    const file = await fh.getFile();
    return new Uint8Array(await file.arrayBuffer());
  }

  // ── AI animations ───────────────────────────────────────────────

  async listAiAnimationIds(): Promise<string[]> {
    const ids: string[] = [];
    try {
      const aiDir = await this.root.getDirectoryHandle(
        VAULT_PATHS.AI_ANIMATIONS_DIR,
        { create: false },
      );
      for await (const entry of aiDir.values()) {
        if (entry.kind !== "file") continue;
        if (!entry.name.endsWith(".json")) continue;
        const id = entry.name.slice(0, -".json".length);
        if (id) ids.push(id);
      }
    } catch (err) {
      if (isNotFoundError(err)) return [];
      throw err;
    }
    return ids;
  }

  async readAiAnimationJson(id: string): Promise<Uint8Array> {
    const aiDir = await this.root.getDirectoryHandle(
      VAULT_PATHS.AI_ANIMATIONS_DIR,
      { create: false },
    );
    const fh = await aiDir.getFileHandle(`${id}.json`, { create: false });
    const file = await fh.getFile();
    return new Uint8Array(await file.arrayBuffer());
  }

  // ── Sizing ──────────────────────────────────────────────────────

  /** Sum the sizes of asset files under pieces/*\/assets/*. Matches
   *  ZipVaultSource's "asset bytes only" semantic — manifest/meta/AI-
   *  animation JSON are excluded from the estimate so the displayed
   *  "X MB" is the bytes the user would notice on disk. Best-effort:
   *  on a vault with thousands of assets this walk could take seconds,
   *  but the call sites (planRestore for the preview dialog) display
   *  a spinner around it, and it's a one-time cost per restore. */
  async totalSizeBytes(): Promise<number> {
    let piecesDir: FsDirectoryHandle;
    try {
      piecesDir = await this.root.getDirectoryHandle(VAULT_PATHS.PIECES_DIR, {
        create: false,
      });
    } catch (err) {
      if (isNotFoundError(err)) return 0;
      throw err;
    }

    let total = 0;
    for await (const pieceEntry of piecesDir.values()) {
      if (pieceEntry.kind !== "directory") continue;
      let assetsDir: FsDirectoryHandle;
      try {
        assetsDir = await pieceEntry.getDirectoryHandle(
          VAULT_PATHS.PIECE_ASSETS_DIR,
          { create: false },
        );
      } catch (err) {
        if (isNotFoundError(err)) continue;
        throw err;
      }
      for await (const assetEntry of assetsDir.values()) {
        if (assetEntry.kind !== "file") continue;
        try {
          const file = await assetEntry.getFile();
          total += file.size;
        } catch {
          // Best-effort. A single failed stat shouldn't blow up the
          // estimate; the restore path can still proceed.
        }
      }
    }
    return total;
  }
}
