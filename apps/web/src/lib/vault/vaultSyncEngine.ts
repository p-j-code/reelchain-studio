// apps/web/src/lib/vault/vaultSyncEngine.ts
//
// v0.36 Phase B2 — Folder sync engine.
//
// Subscribes to usePieceStore + useAiAnimationsStore and, on every
// change, mirrors the affected piece / animation / asset into the
// user-connected vault folder via the File System Access API.
//
// Strictly one-way: the engine NEVER reads from the folder as a
// source of truth. It reads files only to compute hash-skip
// decisions (don't re-write bytes that are already correct on
// disk). If the user edits a file in the folder directly, the next
// local write OVERWRITES it. Bi-directional sync would need
// conflict resolution which is far out of v0.36 scope.
//
// Architecture:
//   • Per-piece debounced writes (500 ms quiet window) so a flurry
//     of edits to one piece coalesces to a single write.
//   • Delete events fire immediately (no debounce) — a deleted piece
//     can't generate more writes, and waiting just leaves orphan
//     files on disk longer.
//   • A periodic GC pass walks the folder and removes orphan piece
//     folders / AI animation files. Triggered on initial connect +
//     manual "Sync now"; otherwise the inline GC inside syncPiece
//     keeps the assets/ subdir clean per piece.
//   • The manifest.json gets rewritten after every successful piece
//     write. The manifest is the single source of truth a future
//     reader (B3 import) consults to know what's in the vault.
//
// What this file does NOT do:
//   • Read from the folder to seed local state. That's B3's job.
//   • Watch the folder for external changes. FileSystemObserver is
//     not stable; polling is wasteful. The engine is fire-and-forget
//     on the write side.
//   • Retry on QuotaExceededError. One disk-full error → stop the
//     engine → surface to the user. Retrying silently produces a
//     tight loop.

import type { AiCssAnimationV1, ContentPiece } from "@reelchain/shared";
import { VAULT_SCHEMA_VERSION } from "@reelchain/shared";
import {
  serializePieceForVault,
  sha256Hex,
  type SerializedPieceForVault,
} from "./createBackup.ts";
import { VAULT_PATHS } from "./vaultAssetPaths.ts";

// =================================================================
// Structural types for the File System Access API
// =================================================================
//
// The DOM lib's FileSystemDirectoryHandle satisfies these structurally
// at runtime in Chromium browsers. The smoke can pass a mock
// implementing the same surface without depending on the DOM lib.

export interface VaultDirectoryHandle {
  readonly name: string;
  readonly kind: "directory";
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<VaultDirectoryHandle>;
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<VaultFileHandle>;
  removeEntry(
    name: string,
    options?: { recursive?: boolean },
  ): Promise<void>;
  values(): AsyncIterable<VaultDirectoryHandle | VaultFileHandle>;
}

export interface VaultFileHandle {
  readonly name: string;
  readonly kind: "file";
  getFile(): Promise<{
    arrayBuffer(): Promise<ArrayBuffer>;
    size?: number;
  }>;
  createWritable(): Promise<{
    write(data: Uint8Array | string | Blob): Promise<void>;
    close(): Promise<void>;
    /** Discard the temp write buffer without replacing the canonical
     *  file. Per the WICG FSA spec, createWritable() backs writes with
     *  a temporary swap file and only atomically replaces the canonical
     *  file on a successful close(); abort() drops that swap file. The
     *  field is optional because some older FSA implementations (and
     *  the test mock's minimal surface) may not expose it. */
    abort?(): Promise<void>;
  }>;
}

// =================================================================
// Public status type
// =================================================================

export interface VaultSyncStatus {
  state: "idle" | "syncing" | "synced" | "error" | "disconnected";
  /** ISO timestamp of last successful piece write; null if none yet. */
  lastSyncedAt: string | null;
  /** Number of pieces currently queued / in-flight. */
  inFlightCount: number;
  /** Last error (cleared on next success). */
  lastError: { message: string; timestamp: string } | null;
  /** Display-friendly folder name. Best-effort — handle.name only. */
  folderName: string | null;
}

// =================================================================
// Engine dependencies (DI for testability)
// =================================================================

/** Read surface the engine needs. The default wiring in the real
 *  app populates this from the live zustand stores + blobStore.
 *  The smoke passes fakes. */
export interface VaultSyncSources {
  /** Snapshot of usePieceStore.getState().pieces. */
  getPieces: () => Record<string, ContentPiece>;

  /** Snapshot of useAiAnimationsStore.getState().animations. */
  getAiAnimations: () => Record<string, AiCssAnimationV1>;

  /** Subscribe to piece-store changes. The wrapper translates
   *  zustand.subscribe to this shape so the engine doesn't depend
   *  on a specific store library. The callback is called on every
   *  state mutation with (newState, prevState) where each state
   *  carries the same `.pieces` snapshot. */
  subscribePieces: (
    cb: (
      newPieces: Record<string, ContentPiece>,
      prevPieces: Record<string, ContentPiece>,
    ) => void,
  ) => () => void;

  /** Subscribe to AI-animations-store changes. */
  subscribeAiAnimations: (cb: () => void) => () => void;

  /** Read every blob key under `${pieceId}/...`. Real impl:
   *  blobStore.listKeysForPiece. Smoke: in-memory map keys. */
  listBlobKeysForPiece: (pieceId: string) => Promise<string[]>;

  /** Read a single blob by key. Real impl: blobStore.getBlob. */
  getBlob: (key: string) => Promise<Blob | null>;

  /** App version surfaced into manifest.client. Real: __APP_VERSION__. */
  appVersion: string;

  /** Persist version constants from the stores. */
  piecesStoreVersion: number;
  aiAnimationsStoreVersion: number;

  /** Today's default renderer version for new pieces. Informational. */
  rendererDefaultFormatVersion: string;

  /** Injectable clock for tests. Default: () => new Date(). */
  now?: () => Date;
}

// =================================================================
// Pure helpers — exported so the L-group smoke can exercise them
// =================================================================

/** Compute the ids in `next` whose piece value differs by reference
 *  from `prev`, INCLUDING new ids. Reference equality is the right
 *  primitive — zustand returns a fresh object on every set() that
 *  touches a piece, so refs change iff the piece's payload could
 *  have changed. */
export function diffPieceIds(
  next: Record<string, ContentPiece>,
  prev: Record<string, ContentPiece>,
): string[] {
  const out: string[] = [];
  for (const id of Object.keys(next)) {
    if (next[id] !== prev[id]) out.push(id);
  }
  return out;
}

/** Compute the ids present in `prev` but missing from `next`. */
export function removedPieceIds(
  next: Record<string, ContentPiece>,
  prev: Record<string, ContentPiece>,
): string[] {
  const out: string[] = [];
  for (const id of Object.keys(prev)) {
    if (!(id in next)) out.push(id);
  }
  return out;
}

/** Walk every piece's scenes and collect AI animation ids referenced
 *  by at least one pane. Mirrors B1's collectAiAnimationIds but
 *  across all pieces. Used by GC + manifest assembly. */
export function computeReferencedAiIds(
  pieces: Record<string, ContentPiece>,
): Set<string> {
  const out = new Set<string>();
  for (const piece of Object.values(pieces)) {
    const scenes = piece.storyboard?.scenes ?? [];
    for (const scene of scenes) {
      for (const pane of [scene.primary, scene.secondary, scene.tertiary]) {
        const id = pane?.cssAnimationId;
        if (typeof id === "string" && /^ai_[a-z0-9]{12}$/.test(id)) {
          out.add(id);
        }
      }
    }
  }
  return out;
}

/** Coalesce rapid sequential calls into a single trailing call.
 *  Per-id when used with the per-piece debounce map. */
export function debounce<A extends unknown[]>(
  fn: (...args: A) => unknown,
  ms: number,
): (...args: A) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: A | null = null;
  return (...args: A) => {
    lastArgs = args;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const a = lastArgs;
      lastArgs = null;
      if (a) void fn(...a);
    }, ms);
  };
}

/** Returns true for an FSA "entry not found" rejection, tolerating
 *  both real DOMExceptions and the smoke mock's plain Error whose
 *  `name` is "NotFoundError". Module-level twin of the engine's
 *  private isNotFoundError so writeFileIfChanged can stay standalone. */
export function isNotFoundError(err: unknown): boolean {
  if (typeof DOMException !== "undefined" && err instanceof DOMException) {
    return err.name === "NotFoundError";
  }
  return (
    !!err &&
    typeof err === "object" &&
    "name" in err &&
    (err as { name: unknown }).name === "NotFoundError"
  );
}

/** Hash-skip atomic write, factored out of the engine so the
 *  concurrency smoke can exercise the abort-on-error path directly
 *  without constructing a piece + serializer.
 *
 *  If the file already exists and its SHA-256 matches `newContent`,
 *  the write is skipped. Otherwise the file is (re)written through a
 *  fresh writable. On ANY failure during write()/close() we call
 *  abort() before re-throwing: createWritable() stages bytes in a
 *  temporary swap file and only replaces the canonical file on a
 *  successful close(), so abort() discards the partial swap instead
 *  of leaving it dangling (a real concern on browsers — notably
 *  Safari — whose FSA implementations are less forgiving about
 *  abandoned writables). The canonical file is never truncated until
 *  close() succeeds, so a thrown write leaves the prior content
 *  intact. abort() may itself throw if the write already committed;
 *  that secondary failure is suppressed so the original error wins. */
export async function writeFileIfChanged(
  dir: VaultDirectoryHandle,
  filename: string,
  newContent: Uint8Array,
  expectedNewSha?: string,
): Promise<{ skipped: boolean }> {
  const newSha = expectedNewSha ?? (await sha256Hex(newContent));

  // Probe for the existing file. getFileHandle({create: false}) throws
  // NotFoundError when absent — we treat that as "no existing file".
  try {
    const existing = await dir.getFileHandle(filename, { create: false });
    const file = await existing.getFile();
    const existingBytes = new Uint8Array(await file.arrayBuffer());
    const existingSha = await sha256Hex(existingBytes);
    if (existingSha === newSha) return { skipped: true };
  } catch (err) {
    if (!isNotFoundError(err)) {
      // Permission error or worse — surface it to the caller.
      throw err;
    }
  }

  const handle = await dir.getFileHandle(filename, { create: true });
  const writable = await handle.createWritable();
  try {
    await writable.write(newContent);
    await writable.close();
  } catch (err) {
    try {
      await writable.abort?.();
    } catch {
      /* best-effort — see the doc comment above */
    }
    throw err;
  }
  return { skipped: false };
}

// =================================================================
// Engine
// =================================================================

const DEBOUNCE_MS = 500;
const textEncoder = new TextEncoder();

/** Re-export for callers (panel, status badge) that want to format
 *  the manifest filename — keep the path literal in one place. */
export { VAULT_PATHS };

export class VaultSyncEngine {
  private readonly handle: VaultDirectoryHandle;
  private readonly sources: VaultSyncSources;

  private pieceUnsub: (() => void) | null = null;
  private aiUnsub: (() => void) | null = null;

  /** Per-piece debounced syncer. Lazily created on first edit to a
   *  piece. Cleared on stop(). */
  private readonly debouncers = new Map<string, (id: string) => void>();

  /** Set of piece ids currently queued or in-flight. Used for the
   *  status badge's "Syncing N pieces…" copy. */
  private readonly inFlight = new Set<string>();

  /** Track first-seen timestamps so meta.json's firstSyncedAt is
   *  preserved across re-syncs. Populated lazily as we read existing
   *  meta files from disk; falls back to "now" for never-seen pieces. */
  private readonly firstSeenCache = new Map<string, string>();

  /** True once stop() has been called. Used to short-circuit
   *  in-flight debounced callbacks. */
  private stopped = false;

  private status: VaultSyncStatus = {
    state: "idle",
    lastSyncedAt: null,
    inFlightCount: 0,
    lastError: null,
    folderName: null,
  };
  private readonly statusListeners = new Set<
    (s: VaultSyncStatus) => void
  >();

  constructor(handle: VaultDirectoryHandle, sources: VaultSyncSources) {
    this.handle = handle;
    this.sources = sources;
    this.status = { ...this.status, folderName: handle.name };
  }

  // ── Lifecycle ─────────────────────────────────────────────────

  /** Subscribe to stores and run an initial full sync. */
  async start(): Promise<void> {
    this.stopped = false;
    this.setStatus({ state: "syncing" });

    // Wire up subscriptions BEFORE the initial syncAll so any edits
    // made during the initial pass don't get dropped on the floor.
    this.pieceUnsub = this.sources.subscribePieces((next, prev) => {
      if (this.stopped) return;
      const changed = diffPieceIds(next, prev);
      for (const id of changed) this.queuePiece(id);
      const removed = removedPieceIds(next, prev);
      // Deletes fire immediately — no debounce. A removed piece can't
      // generate more events, so there's nothing to coalesce.
      for (const id of removed) {
        void this.deletePieceFolder(id).catch((err) =>
          this.setStatusError(err),
        );
      }
      // Any piece change may have added/removed an AI reference;
      // trigger an AI sync to keep ai-animations/ and the manifest's
      // referencedByPieces[] in lockstep.
      if (changed.length > 0 || removed.length > 0) {
        this.queueAiSync();
      }
    });

    this.aiUnsub = this.sources.subscribeAiAnimations(() => {
      if (this.stopped) return;
      this.queueAiSync();
    });

    await this.syncAll();
  }

  /** Tear down subscriptions, mark engine stopped. Pending debounced
   *  writes after stop() resolve to no-ops because of `this.stopped`.
   *
   *  Preserves error state — if the engine is being shut down BECAUSE
   *  of a quota error, we want the badge to keep showing 🔴 with the
   *  error message. The user-initiated Disconnect flow tears down
   *  the singleton (setVaultSyncEngine(null)) which separately makes
   *  the badge hide; so this preservation only affects the internal
   *  shutdown path, where the user still has an engine handle to
   *  query for the error. */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.pieceUnsub) {
      this.pieceUnsub();
      this.pieceUnsub = null;
    }
    if (this.aiUnsub) {
      this.aiUnsub();
      this.aiUnsub = null;
    }
    this.debouncers.clear();
    // Preserve "error" state if there's a sticky lastError; otherwise
    // mark disconnected.
    if (this.status.state !== "error") {
      this.setStatus({ state: "disconnected" });
    }
  }

  // ── Imperative sync APIs ──────────────────────────────────────

  /** Run a full sync: every piece + every referenced animation +
   *  GC pass + manifest rewrite. Used on initial connect and the
   *  manual "Sync now" button. */
  async syncAll(): Promise<void> {
    if (this.stopped) return;
    this.setStatus({ state: "syncing" });
    try {
      // Seed firstSeenCache from any existing meta.json files so
      // re-syncs preserve firstSyncedAt timestamps.
      await this.loadFirstSeenCache();

      const pieces = this.sources.getPieces();
      for (const id of Object.keys(pieces)) {
        await this.syncPiece(id);
      }
      await this.syncAiAnimations();
      await this.garbageCollect();
      await this.updateManifest();
      this.setStatusSuccess();
    } catch (err) {
      this.setStatusError(err);
    }
  }

  /** Sync a single piece's piece.json + meta.json + assets/*. Used
   *  by the per-piece debouncer and by syncAll's loop. Errors
   *  bubble up to the caller; setStatus is updated inline. */
  async syncPiece(pieceId: string): Promise<void> {
    if (this.stopped) return;
    this.inFlight.add(pieceId);
    this.setStatus({ state: "syncing", inFlightCount: this.inFlight.size });
    try {
      const piece = this.sources.getPieces()[pieceId];
      if (!piece) {
        // The piece was deleted between the subscription firing and
        // the write happening. Remove the folder and bail.
        await this.deletePieceFolder(pieceId);
        return;
      }
      const serialized = await serializePieceForVault(
        piece,
        this.sources.listBlobKeysForPiece,
        this.sources.getBlob,
      );
      await this.writePieceToDisk(pieceId, serialized);
      this.setStatusSuccess();
    } catch (err) {
      // QuotaExceededError is a halt condition; everything else
      // surfaces as an error but the engine keeps running so other
      // pieces can still attempt their writes.
      if (this.isQuotaError(err)) {
        this.setStatusError(
          new Error(
            "Disk full or storage quota exceeded. Free up space and click Reconnect.",
          ),
        );
        await this.stop();
        return;
      }
      this.setStatusError(err);
      throw err;
    } finally {
      this.inFlight.delete(pieceId);
      this.setStatus({ inFlightCount: this.inFlight.size });
    }
  }

  /** Write every AI animation in the store to ai-animations/<id>.json
   *  (hash-skip if unchanged). GC of orphan animation files runs as
   *  part of garbageCollect(), not here. */
  async syncAiAnimations(): Promise<void> {
    if (this.stopped) return;
    const animations = this.sources.getAiAnimations();
    const aiDir = await this.handle.getDirectoryHandle(
      VAULT_PATHS.AI_ANIMATIONS_DIR,
      { create: true },
    );
    for (const animation of Object.values(animations)) {
      const jsonText = JSON.stringify(animation, null, 2);
      const bytes = textEncoder.encode(jsonText);
      await this.writeIfChanged(aiDir, `${animation.id}.json`, bytes);
    }
  }

  /** Walk the folder and remove files / folders no longer present
   *  in local state. Pieces: any piece directory whose id is not in
   *  `getPieces()`. AI animations: any ai-animations/*.json whose
   *  id is not in `computeReferencedAiIds`. */
  async garbageCollect(): Promise<{ removed: string[] }> {
    if (this.stopped) return { removed: [] };
    const removed: string[] = [];

    const pieces = this.sources.getPieces();
    const expectedPieceIds = new Set(Object.keys(pieces));

    const piecesDir = await this.handle.getDirectoryHandle(
      VAULT_PATHS.PIECES_DIR,
      { create: true },
    );
    // Collect first, then remove — removing during iteration over an
    // async iterator is risky across implementations.
    const orphanPieces: string[] = [];
    for await (const entry of piecesDir.values()) {
      if (entry.kind === "directory" && !expectedPieceIds.has(entry.name)) {
        orphanPieces.push(entry.name);
      }
    }
    for (const name of orphanPieces) {
      await piecesDir.removeEntry(name, { recursive: true });
      removed.push(`${VAULT_PATHS.PIECES_DIR}/${name}/`);
    }

    // AI animations: keep only those referenced by at least one
    // included piece. Same logic as B1's writer — orphan animations
    // in the store don't live in the vault.
    const referencedAiIds = computeReferencedAiIds(pieces);
    const aiDir = await this.handle.getDirectoryHandle(
      VAULT_PATHS.AI_ANIMATIONS_DIR,
      { create: true },
    );
    const orphanAi: string[] = [];
    for await (const entry of aiDir.values()) {
      if (entry.kind !== "file") continue;
      if (!entry.name.endsWith(".json")) continue;
      const id = entry.name.slice(0, -5);
      if (!referencedAiIds.has(id)) orphanAi.push(entry.name);
    }
    for (const name of orphanAi) {
      await aiDir.removeEntry(name);
      removed.push(`${VAULT_PATHS.AI_ANIMATIONS_DIR}/${name}`);
    }

    return { removed };
  }

  /** Recompute manifest.json from current local state + on-disk
   *  hashes. Writes both manifest.json and README.md. */
  async updateManifest(): Promise<void> {
    if (this.stopped) return;
    const nowIso = (this.sources.now ? this.sources.now() : new Date())
      .toISOString();
    const pieces = this.sources.getPieces();
    const animations = this.sources.getAiAnimations();
    const referencedAiIds = computeReferencedAiIds(pieces);

    // For each piece, we need the piece.json SHA-256 — which we re-
    // compute from the live piece (not from re-reading disk) to keep
    // the manifest in lockstep with the writer's view. The write
    // path (writePieceToDisk) has already ensured these bytes are
    // on disk; here we just rebuild the manifest fields.
    const pieceEntries: Array<{
      id: string;
      title: string;
      rendererFormatVersion: "v26" | "v27" | "v28" | "v29";
      lastModified: string;
      sceneCount: number;
      assetCount: number;
      pieceJsonSha256: string;
      referencedAiAnimationIds: string[];
    }> = [];

    for (const piece of Object.values(pieces)) {
      const pieceJsonText = JSON.stringify(piece, null, 2);
      const pieceJsonBytes = textEncoder.encode(pieceJsonText);
      const pieceJsonSha256 = await sha256Hex(pieceJsonBytes);
      const refs = collectPieceAiRefs(piece);
      // Drop refs to missing animations to keep referential integrity.
      const presentRefs = Array.from(refs)
        .filter((id) => id in animations)
        .sort();
      // Count assets by reading the piece's meta.json — single
      // source of truth for "what's on disk in this piece's assets/".
      // If meta hasn't been written yet (first-time sync mid-pass),
      // fall back to 0; the next manifest rewrite will pick it up.
      const assetCount = await this.readPieceAssetCount(piece.id);
      pieceEntries.push({
        id: piece.id,
        title: pieceDisplayTitle(piece),
        rendererFormatVersion: rendererFormatVersionOf(piece),
        lastModified: piece.updatedAt,
        sceneCount: piece.storyboard?.scenes?.length ?? 0,
        assetCount,
        pieceJsonSha256,
        referencedAiAnimationIds: presentRefs,
      });
    }

    // AI animation entries — only those referenced by ≥1 piece.
    const aiEntries: Array<{
      id: string;
      label: string;
      jsonSha256: string;
      referencedByPieces: string[];
    }> = [];
    for (const id of referencedAiIds) {
      const animation = animations[id];
      if (!animation) continue;
      const jsonBytes = textEncoder.encode(JSON.stringify(animation, null, 2));
      const jsonSha256 = await sha256Hex(jsonBytes);
      const referencedByPieces: string[] = [];
      for (const piece of Object.values(pieces)) {
        if (collectPieceAiRefs(piece).has(id)) {
          referencedByPieces.push(piece.id);
        }
      }
      aiEntries.push({
        id,
        label: animation.label,
        jsonSha256,
        referencedByPieces,
      });
    }

    // Preserve createdAt across re-syncs by reading the existing
    // manifest if any. First write seeds it to nowIso.
    let createdAt = nowIso;
    try {
      const existingManifest = await this.readManifestRaw();
      if (
        existingManifest &&
        typeof existingManifest === "object" &&
        typeof (existingManifest as { createdAt?: unknown }).createdAt ===
          "string"
      ) {
        createdAt = (existingManifest as { createdAt: string }).createdAt;
      }
    } catch {
      // No existing manifest or malformed — seed fresh.
    }

    const manifest = {
      vaultSchemaVersion: VAULT_SCHEMA_VERSION,
      createdAt,
      lastSyncedAt: nowIso,
      client: {
        appVersion: this.sources.appVersion,
        rendererDefaultFormatVersion: this.sources.rendererDefaultFormatVersion,
        piecesStoreVersion: this.sources.piecesStoreVersion,
        aiAnimationsStoreVersion: this.sources.aiAnimationsStoreVersion,
      },
      pieces: pieceEntries,
      aiAnimations: aiEntries,
    };
    const manifestText = JSON.stringify(manifest, null, 2);
    await this.writeIfChanged(
      this.handle,
      VAULT_PATHS.MANIFEST,
      textEncoder.encode(manifestText),
    );

    // README is mostly static — only updates on counts. Cheap to
    // rewrite every manifest update.
    const readmeText = buildReadme(manifest);
    await this.writeIfChanged(
      this.handle,
      VAULT_PATHS.README,
      textEncoder.encode(readmeText),
    );
  }

  // ── Status ────────────────────────────────────────────────────

  getStatus(): VaultSyncStatus {
    return this.status;
  }

  onStatusChange(callback: (s: VaultSyncStatus) => void): () => void {
    this.statusListeners.add(callback);
    return () => {
      this.statusListeners.delete(callback);
    };
  }

  // ── Internals ─────────────────────────────────────────────────

  private queuePiece(pieceId: string): void {
    let debouncer = this.debouncers.get(pieceId);
    if (!debouncer) {
      debouncer = debounce((id: string) => {
        void this.syncPiece(id);
      }, DEBOUNCE_MS);
      this.debouncers.set(pieceId, debouncer);
    }
    debouncer(pieceId);
  }

  private aiSyncDebouncer: (() => void) | null = null;
  private queueAiSync(): void {
    if (!this.aiSyncDebouncer) {
      this.aiSyncDebouncer = debounce(() => {
        void (async () => {
          try {
            await this.syncAiAnimations();
            await this.updateManifest();
          } catch (err) {
            if (this.isQuotaError(err)) {
              this.setStatusError(
                new Error(
                  "Disk full or storage quota exceeded. Free up space and click Reconnect.",
                ),
              );
              await this.stop();
              return;
            }
            this.setStatusError(err);
          }
        })();
      }, DEBOUNCE_MS);
    }
    this.aiSyncDebouncer();
  }

  /** Write piece.json + meta.json + assets/* + asset GC for a single
   *  piece, then update the manifest. The expensive serialization
   *  has already happened — this just translates the in-memory
   *  SerializedPieceForVault into folder writes. */
  private async writePieceToDisk(
    pieceId: string,
    serialized: SerializedPieceForVault,
  ): Promise<void> {
    const piecesDir = await this.handle.getDirectoryHandle(
      VAULT_PATHS.PIECES_DIR,
      { create: true },
    );
    const pieceDir = await piecesDir.getDirectoryHandle(pieceId, {
      create: true,
    });
    const assetsDir = await pieceDir.getDirectoryHandle(
      VAULT_PATHS.PIECE_ASSETS_DIR,
      { create: true },
    );

    // 1. piece.json — hash-skip via the precomputed serialized.pieceJsonSha256.
    await this.writeIfChanged(
      pieceDir,
      VAULT_PATHS.PIECE_JSON,
      serialized.pieceJsonBytes,
      serialized.pieceJsonSha256,
    );

    // 2. assets/*  — hash-skip per file; GC removes any orphans.
    const expectedAssetNames = new Set<string>();
    for (const entry of serialized.assetEntries) {
      expectedAssetNames.add(entry.filename);
      await this.writeIfChanged(
        assetsDir,
        entry.filename,
        entry.bytes,
        entry.sha256,
      );
    }
    await this.gcDirToWhitelist(assetsDir, expectedAssetNames);

    // 3. meta.json — built last because we want firstSyncedAt to
    //    survive re-syncs. We read any existing meta to preserve the
    //    timestamp; the rest is freshly recomputed.
    const nowIso = (this.sources.now ? this.sources.now() : new Date())
      .toISOString();
    let firstSyncedAt = this.firstSeenCache.get(pieceId);
    if (!firstSyncedAt) {
      const existingMeta = await this.readPieceMetaRaw(pieceId);
      if (
        existingMeta &&
        typeof (existingMeta as { firstSyncedAt?: unknown }).firstSyncedAt ===
          "string"
      ) {
        firstSyncedAt = (existingMeta as { firstSyncedAt: string })
          .firstSyncedAt;
      } else {
        firstSyncedAt = nowIso;
      }
      this.firstSeenCache.set(pieceId, firstSyncedAt);
    }
    const metaJson = JSON.stringify(
      {
        metaSchemaVersion: 1,
        firstSyncedAt,
        lastSyncedAt: nowIso,
        assetSha256s: Object.fromEntries(
          serialized.assetEntries.map((e) => [e.filename, e.sha256]),
        ),
      },
      null,
      2,
    );
    await this.writeIfChanged(
      pieceDir,
      VAULT_PATHS.PIECE_META,
      textEncoder.encode(metaJson),
    );

    // 4. Manifest. Cheaper to rewrite once per piece-write than to
    //    batch — manifests are small JSON, the hash-skip on
    //    writeIfChanged prevents a no-op disk hit.
    await this.updateManifest();
  }

  /** Delete an entire piece folder. Idempotent — if the folder
   *  doesn't exist, silently succeed. Used for piece deletes. */
  private async deletePieceFolder(pieceId: string): Promise<void> {
    if (this.stopped) return;
    try {
      const piecesDir = await this.handle.getDirectoryHandle(
        VAULT_PATHS.PIECES_DIR,
        { create: true },
      );
      await piecesDir.removeEntry(pieceId, { recursive: true });
      this.firstSeenCache.delete(pieceId);
      // Refresh manifest so the deleted piece is no longer listed.
      await this.updateManifest();
    } catch (err) {
      // "NotFoundError" is fine — already removed.
      if (this.isNotFoundError(err)) return;
      if (this.isQuotaError(err)) {
        this.setStatusError(
          new Error(
            "Disk full or storage quota exceeded. Free up space and click Reconnect.",
          ),
        );
        await this.stop();
        return;
      }
      throw err;
    }
  }

  /** Hash-skip write. If the file already exists and its SHA-256
   *  matches the new content's, skip the write entirely. Otherwise
   *  overwrite. Returns whether a write happened. */
  private writeIfChanged(
    dir: VaultDirectoryHandle,
    filename: string,
    newContent: Uint8Array,
    expectedNewSha?: string,
  ): Promise<{ skipped: boolean }> {
    return writeFileIfChanged(dir, filename, newContent, expectedNewSha);
  }

  /** Remove every file in `dir` whose name is NOT in `whitelist`.
   *  Used to clean up orphan assets when a piece's blob set shrinks. */
  private async gcDirToWhitelist(
    dir: VaultDirectoryHandle,
    whitelist: Set<string>,
  ): Promise<void> {
    const orphans: string[] = [];
    for await (const entry of dir.values()) {
      if (entry.kind !== "file") continue;
      if (!whitelist.has(entry.name)) orphans.push(entry.name);
    }
    for (const name of orphans) {
      await dir.removeEntry(name);
    }
  }

  /** Read existing meta.json for a piece, returning the parsed
   *  object or null. Tolerant — any read/parse failure yields null,
   *  so the caller treats it as "no prior sync record". */
  private async readPieceMetaRaw(pieceId: string): Promise<unknown> {
    try {
      const piecesDir = await this.handle.getDirectoryHandle(
        VAULT_PATHS.PIECES_DIR,
        { create: false },
      );
      const pieceDir = await piecesDir.getDirectoryHandle(pieceId, {
        create: false,
      });
      const metaFile = await pieceDir.getFileHandle(VAULT_PATHS.PIECE_META, {
        create: false,
      });
      const text = await (await metaFile.getFile()).arrayBuffer();
      return JSON.parse(new TextDecoder().decode(new Uint8Array(text)));
    } catch {
      return null;
    }
  }

  /** Read existing manifest.json, returning the parsed object or
   *  null. Same tolerance as readPieceMetaRaw. */
  private async readManifestRaw(): Promise<unknown> {
    try {
      const file = await this.handle.getFileHandle(VAULT_PATHS.MANIFEST, {
        create: false,
      });
      const text = await (await file.getFile()).arrayBuffer();
      return JSON.parse(new TextDecoder().decode(new Uint8Array(text)));
    } catch {
      return null;
    }
  }

  /** Count files in a piece's assets/ subdir. Returns 0 if the
   *  directory doesn't exist (first-write race). */
  private async readPieceAssetCount(pieceId: string): Promise<number> {
    try {
      const piecesDir = await this.handle.getDirectoryHandle(
        VAULT_PATHS.PIECES_DIR,
        { create: false },
      );
      const pieceDir = await piecesDir.getDirectoryHandle(pieceId, {
        create: false,
      });
      const assetsDir = await pieceDir.getDirectoryHandle(
        VAULT_PATHS.PIECE_ASSETS_DIR,
        { create: false },
      );
      let count = 0;
      for await (const entry of assetsDir.values()) {
        if (entry.kind === "file") count += 1;
      }
      return count;
    } catch {
      return 0;
    }
  }

  /** Seed firstSeenCache from existing meta.json files. Called once
   *  at start() so re-syncs preserve firstSyncedAt timestamps. */
  private async loadFirstSeenCache(): Promise<void> {
    try {
      const piecesDir = await this.handle.getDirectoryHandle(
        VAULT_PATHS.PIECES_DIR,
        { create: false },
      );
      for await (const entry of piecesDir.values()) {
        if (entry.kind !== "directory") continue;
        const meta = await this.readPieceMetaRaw(entry.name);
        if (
          meta &&
          typeof (meta as { firstSyncedAt?: unknown }).firstSyncedAt ===
            "string"
        ) {
          this.firstSeenCache.set(
            entry.name,
            (meta as { firstSyncedAt: string }).firstSyncedAt,
          );
        }
      }
    } catch {
      // Pieces dir doesn't exist yet — first-ever sync. No-op.
    }
  }

  private setStatus(patch: Partial<VaultSyncStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const cb of this.statusListeners) {
      try {
        cb(this.status);
      } catch {
        /* listener crashes shouldn't break the engine */
      }
    }
  }

  private setStatusSuccess(): void {
    const nowIso = (this.sources.now ? this.sources.now() : new Date())
      .toISOString();
    this.setStatus({
      state: this.inFlight.size > 0 ? "syncing" : "synced",
      lastSyncedAt: nowIso,
      lastError: null,
      inFlightCount: this.inFlight.size,
    });
  }

  private setStatusError(err: unknown): void {
    const nowIso = (this.sources.now ? this.sources.now() : new Date())
      .toISOString();
    this.setStatus({
      state: "error",
      lastError: {
        message: err instanceof Error ? err.message : String(err),
        timestamp: nowIso,
      },
    });
  }

  private isQuotaError(err: unknown): boolean {
    return (
      typeof DOMException !== "undefined" &&
      err instanceof DOMException &&
      err.name === "QuotaExceededError"
    );
  }

  private isNotFoundError(err: unknown): boolean {
    return isNotFoundError(err);
  }
}

// =================================================================
// Local helpers (mirror createBackup.ts equivalents)
// =================================================================

function collectPieceAiRefs(piece: ContentPiece): Set<string> {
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

function pieceDisplayTitle(piece: ContentPiece): string {
  const raw =
    (typeof piece.label === "string" && piece.label.trim()) ||
    (typeof piece.research?.topic === "string" && piece.research.topic.trim()) ||
    "Untitled";
  return raw.length > 200 ? raw.slice(0, 200) : raw;
}

function rendererFormatVersionOf(
  piece: ContentPiece,
): "v26" | "v27" | "v28" | "v29" {
  const v = piece.rendererFormatVersion;
  if (v === "v26" || v === "v27" || v === "v28" || v === "v29") return v;
  return "v26";
}

function buildReadme(manifest: {
  createdAt: string;
  client: { appVersion: string };
  pieces: unknown[];
  aiAnimations: unknown[];
}): string {
  return [
    "# Reelchain vault folder",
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
    "reelchain-vault/",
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
    "## About this folder",
    "",
    "Reelchain auto-syncs your local pieces, assets, and AI animations",
    "into this folder as you work. The folder mirror is one-way:",
    "Reelchain writes here; it never reads back. If you edit a file",
    "in this folder directly, Reelchain will overwrite it on the next",
    "local edit. To get content OUT of this folder, use Settings →",
    "Backup → Restore from backup (zip up the folder first).",
    "",
    "Vault layout reference:",
    "  packages/shared/src/vault/vaultTypes.ts (Phase B0 contract)",
    "",
  ].join("\n");
}
