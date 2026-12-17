// apps/web/src/lib/vault/zipVaultSource.ts
//
// v0.36 Phase B3 — VaultSource implementation backed by a zip file.
//
// Rehomes the JSZip-reading logic that B1 had inline inside
// planRestore + applyRestore. Behaviour is byte-for-byte preserved:
//   - Same JSZip loadAsync entry point.
//   - Same path conventions (VAULT_PATHS).
//   - Same MIME derivation via mimeFromExtension(extensionOf(...)).
//   - Same totalSizeBytes semantic (sum of asset bytes only, not
//     manifest/meta/AI-animation JSON — those are negligible and were
//     historically excluded from the "this restore will use X MB"
//     estimate).
//
// Lazy load: ensureLoaded() reads + unzips on first method call. The
// VaultBackupPanel calls planRestore IMMEDIATELY on file pick, and
// applyRestore later when the user clicks Apply — both reuse the same
// source instance, so the zip is only unzipped once. For the B3
// folder-import path (which only ever planRestores OR applyRestores
// against a folder, never zip), this matters less, but the zip-side
// caching is a nice retain from B1's inline logic.
//
// Memory: JSZip's unzipSync-equivalent (loadAsync of an in-memory
// ArrayBuffer) holds the entire decompressed payload. For typical
// v0.36.0 vaults (< 500 MB), this is fine on desktop. If users hit
// OOM with multi-GB vaults, streaming is a v0.37+ problem.

import JSZip from "jszip";
import {
  extensionOf,
  mimeFromExtension,
  parsePieceAssetPath,
  pieceAssetPath,
  pieceMetaPath,
  piecePath,
  VAULT_PATHS,
  aiAnimationPath,
} from "./vaultAssetPaths.ts";
import type { VaultSource } from "./sourceInterface.ts";

/** Input shape accepted by JSZip.loadAsync. We re-export the union here
 *  rather than referencing JSZip's internal type, which is awkwardly
 *  named. */
export type ZipVaultInput =
  | File
  | Blob
  | ArrayBuffer
  | Uint8Array;

export class ZipVaultSource implements VaultSource {
  private zip: JSZip | null = null;
  private loadPromise: Promise<JSZip> | null = null;

  constructor(private readonly input: ZipVaultInput) {}

  /** Lazy single-load. Concurrent calls share the same in-flight promise
   *  so we never unzip twice for one source instance. */
  private async ensureLoaded(): Promise<JSZip> {
    if (this.zip) return this.zip;
    if (this.loadPromise) return this.loadPromise;

    this.loadPromise = (async () => {
      // JSZip 3.10's loadAsync technically accepts Blob, but it fails
      // to auto-detect Node's native Blob class (the Web Streams-backed
      // implementation in Node 20+). Always normalise to a Uint8Array
      // first — this is harmless on browsers (one extra ArrayBuffer
      // alloc) and is what made the B1 smoke pass post-refactor.
      let bytes: Uint8Array;
      if (this.input instanceof Uint8Array) {
        bytes = this.input;
      } else if (this.input instanceof ArrayBuffer) {
        bytes = new Uint8Array(this.input);
      } else {
        // File or Blob — both expose arrayBuffer().
        const ab = await (this.input as Blob).arrayBuffer();
        bytes = new Uint8Array(ab);
      }
      const z = await new JSZip().loadAsync(bytes);
      this.zip = z;
      return z;
    })();

    return this.loadPromise;
  }

  // ── Manifest ────────────────────────────────────────────────────

  async readManifest(): Promise<unknown> {
    const z = await this.ensureLoaded();
    const file = z.file(VAULT_PATHS.MANIFEST);
    if (!file) {
      throw new Error(
        `Zip does not contain ${VAULT_PATHS.MANIFEST} — not a Reelchain vault backup.`,
      );
    }
    const text = await file.async("string");
    return JSON.parse(text);
  }

  // ── Pieces ──────────────────────────────────────────────────────

  async listPieceIds(): Promise<string[]> {
    const z = await this.ensureLoaded();
    const ids = new Set<string>();
    z.forEach((path, entry) => {
      if (entry.dir) return;
      // Match pieces/<id>/piece.json — id is the second path segment.
      // The {dir}/{id}/piece.json shape is what makes a piece "present"
      // in the vault; orphan asset files without a piece.json shouldn't
      // surface as ids.
      const parts = path.split("/");
      if (parts.length === 3 && parts[0] === VAULT_PATHS.PIECES_DIR &&
          parts[2] === VAULT_PATHS.PIECE_JSON) {
        const id = parts[1];
        if (id) ids.add(id);
      }
    });
    return [...ids];
  }

  async readPieceJson(id: string): Promise<Uint8Array> {
    const z = await this.ensureLoaded();
    const file = z.file(piecePath(id));
    if (!file) {
      throw new Error(`Piece ${id} missing piece.json in zip.`);
    }
    return new Uint8Array(await file.async("uint8array"));
  }

  async readPieceMeta(id: string): Promise<Uint8Array | null> {
    const z = await this.ensureLoaded();
    const file = z.file(pieceMetaPath(id));
    if (!file) return null;
    return new Uint8Array(await file.async("uint8array"));
  }

  async listPieceAssets(
    id: string,
  ): Promise<Array<{ filename: string; mimeType: string }>> {
    const z = await this.ensureLoaded();
    const prefix = `${VAULT_PATHS.PIECES_DIR}/${id}/${VAULT_PATHS.PIECE_ASSETS_DIR}/`;
    const out: Array<{ filename: string; mimeType: string }> = [];
    z.forEach((path, entry) => {
      if (entry.dir) return;
      if (!path.startsWith(prefix)) return;
      const filename = path.slice(prefix.length);
      // Skip nested paths (B0 invariant 6: flat assets/ subdir).
      if (filename.length === 0 || filename.includes("/")) return;
      out.push({
        filename,
        mimeType: mimeFromExtension(extensionOf(filename)),
      });
    });
    return out;
  }

  async readPieceAsset(id: string, filename: string): Promise<Uint8Array> {
    const z = await this.ensureLoaded();
    const file = z.file(pieceAssetPath(id, filename));
    if (!file) {
      throw new Error(
        `Asset ${filename} missing from pieces/${id}/assets/ in zip.`,
      );
    }
    return new Uint8Array(await file.async("uint8array"));
  }

  // ── AI animations ───────────────────────────────────────────────

  async listAiAnimationIds(): Promise<string[]> {
    const z = await this.ensureLoaded();
    const prefix = `${VAULT_PATHS.AI_ANIMATIONS_DIR}/`;
    const ids: string[] = [];
    z.forEach((path, entry) => {
      if (entry.dir) return;
      if (!path.startsWith(prefix)) return;
      const remainder = path.slice(prefix.length);
      // Top-level files only; .json extension.
      if (remainder.includes("/")) return;
      if (!remainder.endsWith(".json")) return;
      const id = remainder.slice(0, -".json".length);
      if (id) ids.push(id);
    });
    return ids;
  }

  async readAiAnimationJson(id: string): Promise<Uint8Array> {
    const z = await this.ensureLoaded();
    const file = z.file(aiAnimationPath(id));
    if (!file) {
      throw new Error(`AI animation ${id}.json missing from zip.`);
    }
    return new Uint8Array(await file.async("uint8array"));
  }

  // ── Sizing ──────────────────────────────────────────────────────

  async totalSizeBytes(): Promise<number> {
    const z = await this.ensureLoaded();
    let total = 0;
    z.forEach((path, entry) => {
      if (entry.dir) return;
      // Only sum asset bytes — matches B1's planRestore semantics.
      // Manifest/meta/AI-animation JSON are typically <1% of vault
      // size and were historically excluded from the estimate.
      const parsed = parsePieceAssetPath(path);
      if (!parsed) return;
      // JSZip exposes the uncompressed size on its internal _data
      // field. The path was load-bearing in B1; keep the same
      // defensive probe here.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = (entry as any)._data;
      const size: unknown = data?.uncompressedSize;
      if (typeof size === "number" && Number.isFinite(size)) {
        total += size;
      }
    });
    return total;
  }
}
