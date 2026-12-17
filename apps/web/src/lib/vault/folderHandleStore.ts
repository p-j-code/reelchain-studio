// apps/web/src/lib/vault/folderHandleStore.ts
//
// v0.36 Phase B2 — Persistent storage for the vault directory handle.
//
// FileSystemDirectoryHandle values are structured-cloneable, so we
// keep them in IndexedDB under a fixed key. On subsequent page loads
// we re-read the handle and ask the browser for permission via
// queryPermission/requestPermission. This avoids re-prompting the
// user to pick the folder again — Chrome remembers the grant for
// the handle, but a refresh resets the "active" status and we need
// to either re-confirm (queryPermission === "granted") or surface
// a user-gesture flow (queryPermission === "prompt").
//
// Why a dedicated mini IndexedDB rather than piggy-backing on the
// existing reelchain-blobs store: keeping vault wiring isolated
// from the blob store keeps each domain's schema/versioning
// independent. A future bump to the blob store's IDB version
// shouldn't risk evicting the saved handle, and vice versa. ~80
// lines of bespoke IDB code is cheaper than the extra cognitive
// load of mixing keypaths in the blob store.
//
// Scope: NOT a generic IndexedDB wrapper. Only the operations B2
// needs — load/save/clear one handle under a fixed key. B3 may
// extend if it needs additional sync-engine state.

const DB_NAME = "reelchain-vault";
const STORE_NAME = "handles";
const DB_VERSION = 1;
const KEY = "default";

let dbPromise: Promise<IDBDatabase> | null = null;

function openHandleStore(): Promise<IDBDatabase> {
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
        // No keyPath — we put/get under an explicit string key. The
        // value is the FileSystemDirectoryHandle itself.
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error ?? new Error("Failed to open vault IDB"));
  });
  return dbPromise;
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error("IDBRequest failed"));
  });
}

function tx(t: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error ?? new Error("IDBTransaction failed"));
    t.onabort = () => reject(t.error ?? new Error("IDBTransaction aborted"));
  });
}

/** Save the user-connected vault directory handle. Overwrites any
 *  previously saved handle (we only ever store one). */
export async function saveVaultHandle(
  handle: FileSystemDirectoryHandle,
): Promise<void> {
  const db = await openHandleStore();
  const t = db.transaction(STORE_NAME, "readwrite");
  t.objectStore(STORE_NAME).put(handle, KEY);
  return tx(t);
}

/** Read the saved handle, or null if none. Note: a non-null result
 *  here does NOT mean the browser still grants permission; call
 *  ensureVaultPermission to verify before using the handle. */
export async function loadVaultHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openHandleStore();
    const t = db.transaction(STORE_NAME, "readonly");
    const result = await req<FileSystemDirectoryHandle | undefined>(
      t.objectStore(STORE_NAME).get(KEY),
    );
    return result ?? null;
  } catch {
    // IDB unavailable (e.g. Safari private browsing). Treat as no
    // saved handle; callers fall back to the "connect" affordance.
    return null;
  }
}

/** Clear the saved handle. Called after a Disconnect, or when
 *  permission is "denied" (no point keeping a handle the browser
 *  refuses). Idempotent. */
export async function clearVaultHandle(): Promise<void> {
  try {
    const db = await openHandleStore();
    const t = db.transaction(STORE_NAME, "readwrite");
    t.objectStore(STORE_NAME).delete(KEY);
    return tx(t);
  } catch {
    // Best-effort: a corrupted IDB is not user-actionable from here.
  }
}

/** Feature detection — returns true on Chromium-based browsers
 *  (Chrome, Edge, Opera, Brave). Firefox + Safari + mobile browsers
 *  return false. Callers gate UI rendering on this; the rest of B1
 *  (manual zip) keeps working everywhere. */
export function isFolderSyncSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as unknown as { showDirectoryPicker?: unknown })
      .showDirectoryPicker === "function"
  );
}

// =================================================================
// Permission lifecycle
// =================================================================

export type EnsurePermissionResult =
  | { granted: true; handle: FileSystemDirectoryHandle }
  | { granted: false; reason: "no_handle" | "denied" | "needs_gesture" };

/**
 * Check whether we currently have permission to read+write the saved
 * vault folder. Returns the handle if granted.
 *
 * CRITICAL GESTURE CONTRACT: requestPermission() may show a permission
 * prompt, and per the FSA spec it MUST be called inside a user gesture
 * handler. When called from app-boot code (no gesture), pass
 * `requestIfPrompt: false` — this function will then return
 * `{ granted: false, reason: "needs_gesture" }` for the "prompt"
 * state, and the caller surfaces a "Reconnect" button whose onClick
 * re-calls this with `requestIfPrompt: true`.
 *
 * Other return values:
 *   - "no_handle": no handle is saved (user has never connected,
 *     or Disconnect was clicked).
 *   - "denied": browser permission state is "denied". We CLEAR the
 *     saved handle in this case — there's no recovery without the
 *     user re-picking the folder via connectVaultFolder().
 */
export async function ensureVaultPermission(opts: {
  requestIfPrompt: boolean;
}): Promise<EnsurePermissionResult> {
  const handle = await loadVaultHandle();
  if (!handle) return { granted: false, reason: "no_handle" };

  // queryPermission is widely available alongside showDirectoryPicker.
  // Use a permissive structural cast — the DOM lib types vary across
  // TS versions.
  const queryable = handle as unknown as {
    queryPermission?: (opts: {
      mode: "read" | "readwrite";
    }) => Promise<PermissionState>;
    requestPermission?: (opts: {
      mode: "read" | "readwrite";
    }) => Promise<PermissionState>;
  };

  if (typeof queryable.queryPermission !== "function") {
    // Browser supports showDirectoryPicker but not the permission
    // API? Vanishingly rare, but treat as needs-gesture so the user
    // can re-establish via re-picking the folder.
    return { granted: false, reason: "needs_gesture" };
  }

  const current = await queryable.queryPermission({ mode: "readwrite" });
  if (current === "granted") return { granted: true, handle };

  if (current === "denied") {
    await clearVaultHandle();
    return { granted: false, reason: "denied" };
  }

  // current === "prompt"
  if (!opts.requestIfPrompt) {
    return { granted: false, reason: "needs_gesture" };
  }
  if (typeof queryable.requestPermission !== "function") {
    return { granted: false, reason: "needs_gesture" };
  }
  const requested = await queryable.requestPermission({ mode: "readwrite" });
  if (requested === "granted") return { granted: true, handle };
  if (requested === "denied") {
    await clearVaultHandle();
    return { granted: false, reason: "denied" };
  }
  // Still "prompt" (e.g. dismissed) — caller can retry.
  return { granted: false, reason: "needs_gesture" };
}

/**
 * Open the directory picker and save the result. MUST be called
 * from a user gesture handler (onClick) — the FSA spec rejects
 * showDirectoryPicker calls without an active gesture.
 *
 * Throws AbortError if the user cancels the picker; callers should
 * catch and treat as a user-initiated abort (not an error to
 * surface as red text).
 */
export async function connectVaultFolder(): Promise<FileSystemDirectoryHandle> {
  const picker = (window as unknown as {
    showDirectoryPicker: (opts?: {
      id?: string;
      mode?: "read" | "readwrite";
      startIn?: string;
    }) => Promise<FileSystemDirectoryHandle>;
  }).showDirectoryPicker;
  // The `id` makes Chrome remember the last folder picked for THIS
  // app — subsequent reconnects open in the right place. `startIn`
  // is a hint for the first-ever pick.
  const handle = await picker({
    id: "reelchain-vault",
    mode: "readwrite",
    startIn: "documents",
  });
  await saveVaultHandle(handle);
  // Best-effort: ask for persistent storage so the browser is less
  // likely to evict the saved handle under storage pressure. We
  // intentionally don't await + branch on the result — the user is
  // already past the picker UX and we don't want to block on a
  // permission prompt.
  if (
    typeof navigator !== "undefined" &&
    navigator.storage &&
    typeof navigator.storage.persist === "function"
  ) {
    void navigator.storage.persist().catch(() => {
      /* swallow — best-effort */
    });
  }
  return handle;
}
