// apps/web/src/lib/vault/storageTelemetry.ts
//
// v0.36 Phase B5 — Storage telemetry.
//
// The pure logic behind the storage-quota line + banner. Reads
// navigator.storage.estimate() and the saved vault handle, returns
// a flat StorageStatus snapshot. The React surface
// (StorageQuotaBanner.tsx, VaultBackupPanel.tsx) treats this module
// as the only source of truth for "is the user near their quota and
// is a vault folder connected".
//
// Why a separate module from blobStore.ts?
//   blobStore.getStorageEstimate() returns the raw browser figure.
//   This module layers: ratio computation, severity classification,
//   per-level session dismissal, and vault-state inclusion. None of
//   those belong in blobStore (which is just an IDB wrapper) — they
//   are B5's specific concerns and stay isolated here so a future
//   change to thresholds or banner copy doesn't reach into blob
//   storage. Reuses blobStore.formatBytes + blobStore.getStorageEstimate
//   so we don't reimplement either.
//
// Why two dismissal keys (warning + critical) instead of one?
//   Severity is meaningful. A user who dismisses the warning at 81%
//   has acknowledged the warning, not the (later) critical state.
//   If quota climbs to 96% afterward, that's a different severity
//   and warrants a fresh prompt. One unified key would silently
//   suppress the critical banner, which is exactly the failure mode
//   we want to avoid (the user hitting a hard quota wall mid-edit).
//
// Why sessionStorage and not localStorage?
//   Quota issues are real and recurring. A user who freed 90% of
//   their storage today should still see the banner if they're at
//   81% next week. Per-session dismissal is the right granularity:
//   it silences the banner during active editing (the user heard
//   us; let them work) without burying the warning forever.
//
// Refresh model: NO polling. Status is computed at:
//   - App boot (StorageQuotaBanner mounts once at the AppShell layer)
//   - Settings panel mount (the always-visible storage line)
//   - User-triggered actions that change quota (e.g. clicking Restore)
// Real-time refresh would mean listening to every IndexedDB write —
// overkill for a heads-up surface. The user-actionable window between
// 80% and "uploads start failing" is large enough that boot-time
// sampling is sufficient.

import { formatBytes, getStorageEstimate } from "../blobStore.ts";
import { loadVaultHandle } from "./folderHandleStore.ts";

// =================================================================
// Types + constants
// =================================================================

export type StorageLevel = "fine" | "warning" | "critical";

export interface StorageStatus {
  /** Bytes currently used by this origin (IndexedDB + localStorage etc). */
  usage: number;
  /** Quota allocated by the browser. Browser-dependent (~50% of disk
   *  on Chrome, smaller on Safari). 0 if the API is unavailable or
   *  returned null values. */
  quota: number;
  /** Ratio in [0, 1]. usage / quota. 0 when quota is 0 (no division
   *  by zero, and the resulting level naturally falls to "fine"). */
  ratio: number;
  /** Tier derived from ratio. */
  level: StorageLevel;
  /** Whether the user has a vault folder connected + permission
   *  granted right now. Affects banner wording but NOT whether
   *  warnings show — a full disk is a full disk either way. */
  vaultConnected: boolean;
}

/** 80%: warning. Below this, no banner.
 *  Exported so the smoke pins the constant, not just the behaviour. */
export const WARNING_THRESHOLD = 0.8;
/** 95%: critical. Above 80% but below 95% is warning; at or above
 *  95% is critical. */
export const CRITICAL_THRESHOLD = 0.95;

/** sessionStorage key marking that the user dismissed the WARNING
 *  banner this session. Separate from the critical key on purpose:
 *  see file-header note. */
export const SESSION_DISMISS_KEY_WARNING =
  "reelchainStorageBannerDismissed_warning";
/** sessionStorage key marking that the user dismissed the CRITICAL
 *  banner this session. */
export const SESSION_DISMISS_KEY_CRITICAL =
  "reelchainStorageBannerDismissed_critical";

// =================================================================
// Dependency-injection seam
// =================================================================
//
// Mirrors scheduledBackup.ts's pattern: production calls with no args
// (the defaults read live navigator + IndexedDB); the smoke calls
// with deps so it can drive deterministic inputs without shimming
// every global. Both code paths exercise the same logic.

export interface GetStorageStatusDeps {
  /** Override for navigator.storage.estimate(). Returns the raw
   *  {usage, quota} shape (matching blobStore.getStorageEstimate)
   *  or null when the API is unavailable. */
  storageEstimate?: () =>
    | Promise<{ usage: number; quota: number } | null>
    | { usage: number; quota: number }
    | null;
  /** Override for loadVaultHandle(). Returns a handle (real or mock)
   *  or null. The smoke uses this to inject a mock handle whose
   *  queryPermission() returns a deterministic state. */
  loadHandle?: () =>
    | Promise<FileSystemDirectoryHandle | null>
    | FileSystemDirectoryHandle
    | null;
}

// =================================================================
// getStorageStatus
// =================================================================

/** Read-only snapshot of current storage state. Async because
 *  navigator.storage.estimate is async and the FSA queryPermission
 *  call is async. Returns sensible defaults (everything zero,
 *  level "fine", vaultConnected false) when the underlying APIs
 *  are unavailable — never throws. */
export async function getStorageStatus(
  deps?: GetStorageStatusDeps,
): Promise<StorageStatus> {
  // ── Storage estimate ──────────────────────────────────────────
  let usage = 0;
  let quota = 0;
  try {
    const estimate = await (deps?.storageEstimate ?? getStorageEstimate)();
    if (estimate) {
      usage = estimate.usage;
      quota = estimate.quota;
    }
  } catch {
    // navigator.storage.estimate can throw in obscure contexts
    // (e.g. a frame that lost its origin). Fall through to the
    // zeroed defaults — that yields level "fine" and no banner,
    // which is the right degradation: we have nothing to warn
    // about because we don't know anything.
  }

  const ratio = quota > 0 ? usage / quota : 0;
  const level: StorageLevel = classifyLevel(ratio);

  // ── Vault-connection status ───────────────────────────────────
  // Surfaced into StorageStatus so the banner can vary its wording
  // without re-querying the vault state. Wrapping in its own try
  // means an IDB hiccup (e.g. Safari private mode) just resolves
  // to vaultConnected: false — the quota half of the snapshot
  // still tells the truth.
  let vaultConnected = false;
  try {
    const handle = await (deps?.loadHandle ?? loadVaultHandle)();
    if (handle) {
      // The DOM lib's typing of FileSystemDirectoryHandle varies
      // by TS version; use a permissive structural cast (same
      // pattern as folderHandleStore.ts's ensureVaultPermission).
      const queryable = handle as unknown as {
        queryPermission?: (opts: {
          mode: "read" | "readwrite";
        }) => Promise<PermissionState>;
      };
      if (typeof queryable.queryPermission === "function") {
        const perm = await queryable.queryPermission({ mode: "readwrite" });
        vaultConnected = perm === "granted";
      }
      // If queryPermission is absent (vanishingly rare on browsers
      // that support showDirectoryPicker), treat as not-connected.
      // The banner will then steer the user to (re-)connect, which
      // is the right next step anyway.
    }
  } catch {
    // Treat as not connected. Same reasoning as above — we'd rather
    // under-claim connectivity than confidently mislead the banner.
  }

  return { usage, quota, ratio, level, vaultConnected };
}

/** Pure tier classification. Inclusive thresholds: a ratio of
 *  exactly 0.80 is "warning", exactly 0.95 is "critical". The
 *  inclusivity matters at the boundary because a user sitting at
 *  a clean 95% is in just as much trouble as one at 95.0001%.
 *  Exported for the smoke to exercise the function in isolation. */
export function classifyLevel(ratio: number): StorageLevel {
  if (ratio >= CRITICAL_THRESHOLD) return "critical";
  if (ratio >= WARNING_THRESHOLD) return "warning";
  return "fine";
}

// =================================================================
// Banner decision + dismissal
// =================================================================

/** Decide whether the banner should render, and at what level.
 *  Returns null when no banner should appear:
 *    - level "fine", OR
 *    - the dismissal key MATCHING THE CURRENT LEVEL is set.
 *
 *  Critical subtlety: dismissing the warning key does NOT silence
 *  the critical banner. If a user clicked Dismiss at 81% and quota
 *  later climbs to 96%, they SHOULD see the critical banner — it's
 *  a different severity. The dismissal keys are level-scoped on
 *  purpose. */
export function shouldShowBanner(
  status: StorageStatus,
): "warning" | "critical" | null {
  if (status.level === "critical") {
    if (readSessionFlag(SESSION_DISMISS_KEY_CRITICAL)) return null;
    return "critical";
  }
  if (status.level === "warning") {
    if (readSessionFlag(SESSION_DISMISS_KEY_WARNING)) return null;
    return "warning";
  }
  return null;
}

/** Persist a per-session dismissal for the given level. Idempotent.
 *  Per-session means the user sees the banner again on next browser
 *  session — a quota warning is worth re-surfacing because the
 *  underlying state is persistent (it's about disk usage, not a
 *  transient notification). */
export function dismissBanner(level: "warning" | "critical"): void {
  const key =
    level === "critical"
      ? SESSION_DISMISS_KEY_CRITICAL
      : SESSION_DISMISS_KEY_WARNING;
  writeSessionFlag(key);
}

// =================================================================
// Formatting
// =================================================================

/** Pretty-print for the always-visible storage line in the settings
 *  panel. Shape: "1.20 GB / 2.00 GB (50%)". When quota is 0 (API
 *  unavailable, or pre-2018 browser), shows "X / unknown" because
 *  the percentage is meaningless without a denominator.
 *
 *  Decimal precision is whatever formatBytes() in blobStore.ts
 *  returns — 2 decimals for GB, 1 for MB/KB. Don't post-process
 *  the formatBytes output here; if its precision changes, this
 *  function adapts automatically. */
export function formatStorageLine(status: StorageStatus): string {
  const usageStr = formatBytes(status.usage);
  if (status.quota === 0) {
    return `${usageStr} / unknown`;
  }
  // Math.round, not Math.floor — at 84.7% we want to show "85%",
  // not "84%". Boundary cases (e.g. 79.5%) round up to 80%, which
  // matches the threshold the level was classified against if it
  // tipped over. Cosmetic, but the rounded number is what the user
  // compares to the banner's stated threshold.
  const pct = Math.round(status.ratio * 100);
  const quotaStr = formatBytes(status.quota);
  return `${usageStr} / ${quotaStr} (${pct}%)`;
}

// =================================================================
// sessionStorage helpers — defensive readers/writers
// =================================================================
//
// sessionStorage is unavailable in:
//   - SSR / Node-tsx contexts (relevant for the smoke harness)
//   - Some Safari private-browsing modes (throws on access)
//   - File: URLs in some browsers
//
// We treat unavailable sessionStorage as "no flag is set" on read
// (returns false) and silently no-op on write. The worst case is
// the banner re-shows after a dismissal, which is acceptable
// degradation — better than swallowing a quota warning silently.

function readSessionFlag(key: string): boolean {
  try {
    if (typeof sessionStorage === "undefined") return false;
    return sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeSessionFlag(key: string): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.setItem(key, "1");
  } catch {
    // Quota exceeded, storage disabled, etc. Best-effort.
  }
}
