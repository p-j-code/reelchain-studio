// Thin IndexedDB wrapper for asset blob storage.
//
// Why IndexedDB and not localStorage?
//   localStorage is ~5MB total per origin, synchronous, and string-only.
//   A single 30-second talking-head MP4 will blow past that. IndexedDB
//   stores Blobs natively, is async, and the per-origin quota is
//   measured in GB (browser-dependent, but typically 50-60% of free disk).
//
// Why not pull in idb-keyval?
//   The package adds ~3KB gzipped and one dep to maintain. The plain
//   IndexedDB API is verbose but small — wrapping it once here costs
//   us ~100 LOC and zero supply-chain.
//
// Schema:
//   DB:   "reelchain-blobs"
//   Store: "blobs", keyPath: "key"
//   Records: { key: string, blob: Blob }
//
// Key convention (set by callers in the store):
//   `${pieceId}/master`         — master footage
//   `${pieceId}/${slotId}`      — per-scene asset slot
//
// The piece-id prefix makes per-piece cleanup a single keyrange scan —
// see deleteAllForPiece(). Used on store.deletePiece() so deleted
// pieces don't leave orphaned blobs behind.

const DB_NAME = "reelchain-blobs";
const STORE_NAME = "blobs";
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

/**
 * Open (or create) the database. Memoised so we don't reopen on every
 * call. Returns the same Promise across all callers.
 */
export function openBlobStore(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB not available in this environment"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
    // If another tab is holding an open connection at an older version,
    // onblocked fires. We'll never bump the version intentionally in v0.6,
    // but log if it happens so future migrations have a breadcrumb.
    req.onblocked = () => {
      // eslint-disable-next-line no-console
      console.warn("[reelchain] IndexedDB upgrade blocked by another tab");
    };
  });
  return dbPromise;
}

/** Wrap an IDBRequest in a Promise. */
function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error("IDBRequest failed"));
  });
}

/** Wrap an IDBTransaction's completion. */
function tx(t: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error ?? new Error("IDBTransaction failed"));
    t.onabort = () => reject(t.error ?? new Error("IDBTransaction aborted"));
  });
}

export async function putBlob(key: string, blob: Blob): Promise<void> {
  const db = await openBlobStore();
  const t = db.transaction(STORE_NAME, "readwrite");
  t.objectStore(STORE_NAME).put({ key, blob });
  return tx(t);
}

export async function getBlob(key: string): Promise<Blob | null> {
  const db = await openBlobStore();
  const t = db.transaction(STORE_NAME, "readonly");
  const result = await req<{ key: string; blob: Blob } | undefined>(
    t.objectStore(STORE_NAME).get(key),
  );
  return result?.blob ?? null;
}

export async function deleteBlob(key: string): Promise<void> {
  const db = await openBlobStore();
  const t = db.transaction(STORE_NAME, "readwrite");
  t.objectStore(STORE_NAME).delete(key);
  return tx(t);
}

/**
 * Cursor-based delete of every key starting with `${pieceId}/`.
 * Called fire-and-forget from store.deletePiece() so the user doesn't
 * wait on it. Errors swallowed (logged) — orphaned blobs are leakage,
 * not breakage; the user can clear browser storage if it ever piles up.
 */
export async function deleteAllForPiece(pieceId: string): Promise<void> {
  const db = await openBlobStore();
  const t = db.transaction(STORE_NAME, "readwrite");
  const store = t.objectStore(STORE_NAME);
  // Range covers all keys that begin with `${pieceId}/`.
  // The upper bound `${pieceId}/\uffff` is the highest possible Unicode
  // codepoint after the slash — safe as an inclusive upper bound for
  // keys structured as `${pieceId}/anything`.
  const range = IDBKeyRange.bound(`${pieceId}/`, `${pieceId}/\uffff`);
  const cursorReq = store.openCursor(range);
  await new Promise<void>((resolve, reject) => {
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      } else {
        resolve();
      }
    };
    cursorReq.onerror = () => reject(cursorReq.error);
  });
  return tx(t);
}

/**
 * Cursor-based enumeration of every key starting with `${pieceId}/`.
 * v0.36 Phase B1 (vault backup): the writer calls this to find every
 * asset blob belonging to a piece, then reads each via getBlob().
 *
 * Mirrors deleteAllForPiece's keyrange pattern — same IDBKeyRange
 * bounds, just collecting keys instead of deleting. Returns keys in
 * cursor-iteration order (effectively lexicographic), which the
 * backup writer is indifferent to (manifest entries are written in
 * that order; the vault smoke does not depend on a specific order).
 */
export async function listKeysForPiece(pieceId: string): Promise<string[]> {
  const db = await openBlobStore();
  const t = db.transaction(STORE_NAME, "readonly");
  const store = t.objectStore(STORE_NAME);
  const range = IDBKeyRange.bound(`${pieceId}/`, `${pieceId}/\uffff`);
  const cursorReq = store.openCursor(range);
  const keys: string[] = [];
  await new Promise<void>((resolve, reject) => {
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        if (typeof cursor.key === "string") keys.push(cursor.key);
        cursor.continue();
      } else {
        resolve();
      }
    };
    cursorReq.onerror = () => reject(cursorReq.error);
  });
  await tx(t);
  return keys;
}

/**
 * Convenience for previews — read the blob and turn it into a URL the
 * caller can drop into <img src> or <video src>. CALLER MUST REVOKE
 * the URL when no longer needed (URL.revokeObjectURL) or it leaks.
 */
export async function getBlobAsObjectURL(
  key: string,
): Promise<string | null> {
  const blob = await getBlob(key);
  if (!blob) return null;
  return URL.createObjectURL(blob);
}

/**
 * Best-effort storage estimate from the StorageManager API. Returns
 * null on browsers without it (pre-2018). Used in AssetsStep to warn
 * the user when they're approaching the quota.
 */
export async function getStorageEstimate(): Promise<{
  usage: number;
  quota: number;
} | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) {
    return null;
  }
  try {
    const e = await navigator.storage.estimate();
    if (e.usage == null || e.quota == null) return null;
    return { usage: e.usage, quota: e.quota };
  } catch {
    return null;
  }
}

/** Pretty-print bytes as MB / GB for the storage warning. */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
