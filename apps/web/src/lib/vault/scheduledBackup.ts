// apps/web/src/lib/vault/scheduledBackup.ts
//
// v0.36 Phase B4 — Scheduled auto-backup.
//
// Belt-and-suspenders backup on top of B2's continuous folder sync.
// When the user opts in, once per day on app boot we write a dated
// snapshot zip into <vault>/backups/reelchain-YYYY-MM-DD.zip and
// rotate the directory so only the newest 7 zips survive. Users can
// then recover state from N days ago, not just "right now".
//
// Trigger model:
//
//   App boot ──► maybeRunScheduledBackup() (fire-and-forget)
//     ├── opt-in flag set?            ──► no  → skipped
//     ├── last run > 24h ago?         ──► no  → skipped
//     ├── vault handle exists?        ──► no  → skipped
//     └── permission still "granted"? ──► no  → skipped
//        ↓
//     createBackup() → write blobs/reelchain-YYYY-MM-DD.zip
//        ↓
//     rotateBackups(handle, 7)
//        ↓
//     localStorage.reelchainAutoBackupLastRun = now
//
// No setInterval, no Web Worker. App-boot check only. Keeping the tab
// open for 36 hours straight defers the next backup until the next
// launch — fine, it's a snapshot, not a heartbeat.
//
// Folder-connected only. No download-to-Downloads-folder fallback
// (would trigger unprompted browser dialogs daily — user-hostile). If
// the user disconnects the vault folder, auto-backup pauses silently
// and resumes when they reconnect.
//
// Architecture: dependency injection.
//   The function does NOT directly bind to usePieceStore /
//   useAiAnimationsStore / blobStore / loadVaultHandle at the call
//   site. Instead, every public function accepts an optional `deps`
//   record with safe defaults that resolve to the live wiring. This
//   mirrors B1's createBackup pattern and lets the smoke (running
//   under tsx, where booting zustand or IndexedDB is awkward) pass
//   fakes without monkey-patching modules. Production callers
//   (main.tsx + VaultBackupPanel) pass no args.
//
// Filename format: reelchain-YYYY-MM-DD.zip. Date-only granularity
// prevents same-day duplicates if the user reboots multiple times;
// today's zip is overwritten rather than supplemented. The 24h gate
// would skip the same-day case anyway, but the deterministic filename
// is the structural guarantee.

import type { BackupSources } from "./createBackup.ts";
import { createBackup } from "./createBackup.ts";
import { loadVaultHandle } from "./folderHandleStore.ts";
import { usePieceStore, PIECES_STORE_VERSION } from "../../store/piece.ts";
import {
  useAiAnimationsStore,
  AI_ANIMATIONS_STORE_VERSION,
} from "../../store/aiAnimations.ts";
import { getBlob, listKeysForPiece } from "../blobStore.ts";

// =================================================================
// Constants — keep IN SYNC with the spec; B3 cross-references these.
// =================================================================

/** localStorage flag: "1" = auto-backup is opted in, anything else = off. */
export const LS_ENABLED_KEY = "reelchainAutoBackupEnabled";

/** localStorage value: ISO timestamp of the last successful run. */
export const LS_LAST_RUN_KEY = "reelchainAutoBackupLastRun";

const BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const ROTATION_KEEP_COUNT = 7;
const BACKUPS_SUBDIR = "backups";

/** Web Locks resource name. A single named lock serialises the
 *  scheduled-backup write path across every tab on this origin. */
const SCHEDULED_BACKUP_LOCK = "reelchain-scheduled-backup";

/** Mirror of VaultBackupPanel.RENDERER_DEFAULT_FORMAT_VERSION. Bump
 *  alongside any newPiece() change. */
const RENDERER_DEFAULT_FORMAT_VERSION = "v29";

/** Vite-injected app version with a harmless fallback (matches the
 *  pattern in VaultBackupPanel). */
declare const __APP_VERSION__: string | undefined;
const APP_VERSION =
  typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";

// =================================================================
// Public types
// =================================================================

export interface ScheduledBackupStatus {
  /** Whether the user has opted in (mirror of the LS_ENABLED_KEY flag). */
  enabled: boolean;
  /** ISO timestamp of the last successful run, or null if never. */
  lastRunAt: string | null;
  /** ISO timestamp of the earliest moment a new run is allowed.
   *  Null while a run just completed in error or there's no prior run. */
  nextEligibleAt: string | null;
  /** Outcome of the most-recent invocation in this session, if any. */
  lastRunOutcome: "success" | "skipped" | "error" | null;
  /** Message for the most-recent error or skip reason, if any. */
  lastError: string | null;
}

/** Dependency-injection surface for the scheduled backup functions.
 *  All fields are optional; if omitted, the live implementations are
 *  used. The smoke passes fakes; production callers pass nothing. */
export interface ScheduledBackupDeps {
  /** Returns the saved vault folder handle, or null. Defaults to
   *  loadVaultHandle from folderHandleStore. */
  loadHandle?: () => Promise<FileSystemDirectoryHandle | null>;
  /** Produces the backup blob. Defaults to createBackup() bound to
   *  the live stores. */
  buildBackup?: () => Promise<Blob>;
  /** Source of "now" in ms. Defaults to Date.now. */
  now?: () => number;
  /** Injectable cross-tab lock primitive. Runs `fn` while holding an
   *  exclusive lock and resolves to its result. Defaults to
   *  navigator.locks.request; the smoke overrides it with an
   *  in-process serializer so no browser context is required. */
  acquireLock?: <T>(fn: () => Promise<T>) => Promise<T>;
}

// =================================================================
// localStorage helpers (private)
// =================================================================
//
// All three helpers swallow exceptions from localStorage access. The
// failure modes (private mode in some browsers; storage quota
// exhausted) are non-recoverable from here. We bias toward "looks
// disabled" — a silent skip is far less alarming than a thrown error
// in an app-boot fire-and-forget call.

function readEnabledFlag(): boolean {
  try {
    return localStorage.getItem(LS_ENABLED_KEY) === "1";
  } catch {
    return false;
  }
}

function writeEnabledFlag(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(LS_ENABLED_KEY, "1");
    else localStorage.removeItem(LS_ENABLED_KEY);
  } catch {
    // Best-effort; if the user toggles in private mode the state is
    // lost on reload. The toggle UI reflects what writeEnabledFlag
    // attempted, not what readEnabledFlag will observe next reload.
  }
}

function readLastRun(): string | null {
  try {
    return localStorage.getItem(LS_LAST_RUN_KEY);
  } catch {
    return null;
  }
}

function writeLastRun(iso: string): void {
  try {
    localStorage.setItem(LS_LAST_RUN_KEY, iso);
  } catch {
    // Best-effort — see writeEnabledFlag.
  }
}

function computeNextEligible(lastRunIso: string): string {
  const next = Date.parse(lastRunIso) + BACKUP_INTERVAL_MS;
  return new Date(next).toISOString();
}

// =================================================================
// Live default wiring
// =================================================================

/** Default implementation of `buildBackup`. Constructs BackupSources
 *  from the live zustand stores + IndexedDB blob store, then calls
 *  createBackup with no piece filter (full backup). Mirrors
 *  VaultBackupPanel.handleDownload's source construction so a manual
 *  download + an auto backup of the same state produce equivalent
 *  zips. */
async function buildBackupFromLiveStores(): Promise<Blob> {
  const sources: BackupSources = {
    pieces: usePieceStore.getState().pieces,
    aiAnimations: useAiAnimationsStore.getState().animations,
    listBlobKeysForPiece: listKeysForPiece,
    getBlob,
    appVersion: APP_VERSION,
    piecesStoreVersion: PIECES_STORE_VERSION,
    aiAnimationsStoreVersion: AI_ANIMATIONS_STORE_VERSION,
    rendererDefaultFormatVersion: RENDERER_DEFAULT_FORMAT_VERSION,
  };
  return (await createBackup(sources)).blob;
}

/** Default cross-tab lock. Uses the Web Locks API (Chrome 69+, Firefox
 *  96+, Safari 15.4+ — all of which predate the FSA support this
 *  feature requires, so it's present anywhere folder sync runs). When
 *  the API is genuinely absent (a non-DOM context such as the smoke's
 *  tsx runner, or a very old browser), fall back to running `fn`
 *  unguarded: the 24h gate already prevents most double-runs, so the
 *  lock is a belt-and-suspenders refinement, not a correctness
 *  precondition we can't operate without. */
function defaultAcquireLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks =
    typeof navigator !== "undefined"
      ? (navigator as Navigator & {
          locks?: { request: (name: string, cb: () => Promise<T>) => Promise<T> };
        }).locks
      : undefined;
  if (locks && typeof locks.request === "function") {
    return locks.request(SCHEDULED_BACKUP_LOCK, fn);
  }
  return fn();
}

function resolveDeps(deps: ScheduledBackupDeps | undefined): Required<ScheduledBackupDeps> {
  return {
    loadHandle: deps?.loadHandle ?? loadVaultHandle,
    buildBackup: deps?.buildBackup ?? buildBackupFromLiveStores,
    now: deps?.now ?? (() => Date.now()),
    acquireLock: deps?.acquireLock ?? defaultAcquireLock,
  };
}

// =================================================================
// FSA permission helper
// =================================================================
//
// The DOM lib types for FileSystemDirectoryHandle vary across TS
// versions (queryPermission is non-standard). Mirror the structural
// cast used in folderHandleStore.ensureVaultPermission so we can call
// queryPermission without `any` everywhere.

type HandleWithPermission = FileSystemDirectoryHandle & {
  queryPermission?: (opts: {
    mode: "read" | "readwrite";
  }) => Promise<PermissionState>;
};

async function checkPermission(
  handle: FileSystemDirectoryHandle,
): Promise<PermissionState> {
  const queryable = handle as HandleWithPermission;
  if (typeof queryable.queryPermission !== "function") {
    // Treat absent queryPermission as "prompt" — caller will refuse
    // to run. The user has to reconnect via the panel's gesture path
    // (B2's connectVaultFolder).
    return "prompt";
  }
  return queryable.queryPermission({ mode: "readwrite" });
}

// =================================================================
// rotateBackups — exported for testing
// =================================================================

/**
 * List the `backups/` subdirectory, keep the newest `keepCount`
 * matching files, delete the rest. Sort key is filename (ISO date
 * sorts lexically). Files NOT matching `reelchain-YYYY-MM-DD.zip`
 * are left untouched — protects a user-stashed snapshot that
 * happens to live alongside.
 *
 * Returns the names of deleted files. If `backups/` doesn't exist
 * yet, returns no-deletions silently — first-run case.
 */
export async function rotateBackups(
  handle: FileSystemDirectoryHandle,
  keepCount: number,
): Promise<{ deleted: string[] }> {
  let backupsDir: FileSystemDirectoryHandle;
  try {
    backupsDir = await handle.getDirectoryHandle(BACKUPS_SUBDIR, {
      create: false,
    });
  } catch {
    // No backups dir means there's nothing to rotate; the directory
    // will be created on the next write.
    return { deleted: [] };
  }

  // FileSystemDirectoryHandle.values() is async-iterable but the DOM
  // lib's types lag the spec in some TS versions; the structural cast
  // matches how createBackup / vaultSyncEngine handle the same call.
  const iter = (
    backupsDir as unknown as {
      values: () => AsyncIterableIterator<{ kind: string; name: string }>;
    }
  ).values();

  const filenames: string[] = [];
  for await (const entry of iter) {
    if (
      entry.kind === "file" &&
      /^reelchain-\d{4}-\d{2}-\d{2}\.zip$/.test(entry.name)
    ) {
      filenames.push(entry.name);
    }
  }

  // ISO dates sort lexically → reverse for newest-first.
  filenames.sort();
  filenames.reverse();

  const toDelete = filenames.slice(keepCount);
  for (const name of toDelete) {
    await backupsDir.removeEntry(name);
  }
  return { deleted: toDelete };
}

// =================================================================
// Status accessor + opt-in toggle
// =================================================================

export function getScheduledBackupStatus(): ScheduledBackupStatus {
  const enabled = readEnabledFlag();
  const lastRunAt = readLastRun();
  return {
    enabled,
    lastRunAt,
    nextEligibleAt: lastRunAt ? computeNextEligible(lastRunAt) : null,
    lastRunOutcome: null,
    lastError: null,
  };
}

export function setScheduledBackupEnabled(enabled: boolean): void {
  writeEnabledFlag(enabled);
}

// =================================================================
// Core: maybeRunScheduledBackup + runScheduledBackupNow
// =================================================================

/**
 * Run a backup if (and only if) every gate passes:
 *   - opt-in flag is "1"
 *   - last run was > 24h ago (or never)
 *   - a vault handle is saved
 *   - the saved handle's permission is still "granted"
 *
 * Always returns a status; never throws. Errors during the backup
 * itself are caught and reflected in the returned status.
 *
 * Idempotent within a session: subsequent calls within 24h see the
 * recent lastRunAt and skip. Callers (the boot wiring) need not
 * worry about double-firing.
 */
export async function maybeRunScheduledBackup(
  deps?: ScheduledBackupDeps,
): Promise<ScheduledBackupStatus> {
  const resolved = resolveDeps(deps);
  const { now, acquireLock } = resolved;

  // Gate 1: opt-in (fast path, no lock needed).
  if (!readEnabledFlag()) {
    const lastRunAt = readLastRun();
    return {
      enabled: false,
      lastRunAt,
      nextEligibleAt: lastRunAt ? computeNextEligible(lastRunAt) : null,
      lastRunOutcome: "skipped",
      lastError: null,
    };
  }

  // Gate 2: 24h pre-check (fast path, no lock needed — re-verified
  // inside the lock below so a tab that passes here still can't
  // double-run behind a tab that already started).
  const preCheckLastRun = readLastRun();
  if (
    preCheckLastRun &&
    now() - Date.parse(preCheckLastRun) < BACKUP_INTERVAL_MS
  ) {
    return {
      enabled: true,
      lastRunAt: preCheckLastRun,
      nextEligibleAt: computeNextEligible(preCheckLastRun),
      lastRunOutcome: "skipped",
      lastError: null,
    };
  }

  // Acquire a cross-tab lock before the FSA write. A second tab that
  // also passed the pre-check waits here; by the time it acquires the
  // lock, the first tab has stamped lastRunAt and the re-check below
  // skips it — so createBackup + rotateBackups never run concurrently
  // against the same folder handle.
  return acquireLock(async () => {
    const lastRunAt = readLastRun();
    if (lastRunAt && now() - Date.parse(lastRunAt) < BACKUP_INTERVAL_MS) {
      return {
        enabled: true,
        lastRunAt,
        nextEligibleAt: computeNextEligible(lastRunAt),
        lastRunOutcome: "skipped",
        lastError: null,
      };
    }
    return runBackupInternal(resolved, lastRunAt);
  });
}

/**
 * Force a backup right now, regardless of the 24h gate. Still requires
 * the opt-in flag + a connected vault folder. Used by the panel's
 * "Run backup now" button and by the immediate first-run after the
 * user toggles auto-backup ON.
 */
export async function runScheduledBackupNow(
  deps?: ScheduledBackupDeps,
): Promise<ScheduledBackupStatus> {
  const resolved = resolveDeps(deps);

  if (!readEnabledFlag()) {
    return {
      enabled: false,
      lastRunAt: readLastRun(),
      nextEligibleAt: null,
      lastRunOutcome: "error",
      lastError: "Auto-backup is disabled.",
    };
  }

  return runBackupInternal(resolved, readLastRun());
}

/** Shared body of the two runners: checks the folder, writes the zip,
 *  rotates, stamps the timestamp. The 24h gate is the only difference
 *  between the two callers and is checked in maybeRunScheduledBackup
 *  before this function is invoked. */
async function runBackupInternal(
  deps: Required<ScheduledBackupDeps>,
  lastRunAt: string | null,
): Promise<ScheduledBackupStatus> {
  // Gate 3: handle saved?
  const handle = await deps.loadHandle();
  if (!handle) {
    return {
      enabled: true,
      lastRunAt,
      nextEligibleAt: null,
      lastRunOutcome: "skipped",
      lastError: "No vault folder connected.",
    };
  }

  // Gate 4: permission still granted?
  // CRITICAL: we MUST NOT call requestPermission here — this code path
  // runs on app boot with no user gesture, and requestPermission would
  // throw a SecurityError. If the permission is "prompt" or "denied",
  // we silently skip and surface a "Reconnect" CTA elsewhere (B2).
  const perm = await checkPermission(handle);
  if (perm !== "granted") {
    return {
      enabled: true,
      lastRunAt,
      nextEligibleAt: null,
      lastRunOutcome: "skipped",
      lastError: "Vault folder permission not granted.",
    };
  }

  try {
    const blob = await deps.buildBackup();

    // YYYY-MM-DD from local time — matches VaultBackupPanel.todayYmd()
    // so a manual download + auto backup on the same day share a
    // calendar date. UTC would drift around midnight in tz boundaries.
    const today = formatYmdLocal(new Date(deps.now()));
    const filename = `reelchain-${today}.zip`;

    const backupsDir = await handle.getDirectoryHandle(BACKUPS_SUBDIR, {
      create: true,
    });
    const fileHandle = await backupsDir.getFileHandle(filename, {
      create: true,
    });
    const writable = await (
      fileHandle as unknown as {
        createWritable: () => Promise<{
          write: (data: Blob | Uint8Array) => Promise<void>;
          close: () => Promise<void>;
          abort?: () => Promise<void>;
        }>;
      }
    ).createWritable();
    try {
      await writable.write(blob);
      await writable.close();
    } catch (writeErr) {
      // Mirror writeFileIfChanged in vaultSyncEngine: drop the temp
      // swap file instead of abandoning the writable, so a mid-write
      // failure (quota, permission revoked) can't strand a partial
      // backup. abort() may itself reject if the write already
      // committed; suppress that so the original error propagates to
      // the catch below.
      try {
        await writable.abort?.();
      } catch {
        /* best-effort */
      }
      throw writeErr;
    }

    // Rotation runs UNCONDITIONALLY after a successful write — even
    // if this write itself just created the 8th file. The keepCount=7
    // rule applies post-write.
    await rotateBackups(handle, ROTATION_KEEP_COUNT);

    const nowIso = new Date(deps.now()).toISOString();
    writeLastRun(nowIso);

    return {
      enabled: true,
      lastRunAt: nowIso,
      nextEligibleAt: computeNextEligible(nowIso),
      lastRunOutcome: "success",
      lastError: null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      enabled: true,
      lastRunAt,
      nextEligibleAt: null,
      lastRunOutcome: "error",
      lastError: message,
    };
  }
}

function formatYmdLocal(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}
