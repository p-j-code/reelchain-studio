// apps/web/src/components/ui/VaultAutoRecoveryBanner.tsx
//
// v0.36 Phase B3 — Auto-recovery banner.
//
// The "I cleared site data, restore my work" path. Without this banner,
// B2's folder sync is one-way to disk forever — users with a connected
// vault and an emptied browser would never get their content back.
//
// Boot-time decision tree (shouldShowAutoRecoveryBanner):
//   1. Local pieces empty AND
//   2. Local AI animations empty AND
//   3. A vault folder handle is saved in IndexedDB AND
//   4. queryPermission({mode:"read"}) === "granted" AND
//   5. The folder's manifest.json parses + has >0 pieces or >0 anims AND
//   6. localStorage.vaultAutoRecoveryDismissed !== "1"
// → show banner.
//
// Critical: we ONLY surface when permission is ALREADY granted. The
// banner mounts at app boot where there is no user gesture, so
// requestPermission() can't be called from here. If permission is
// "prompt", AppShell's ReconnectBanner (B2) handles that flow — the
// two banners are independent and address different states.
//
// Restore flow (when user clicks "Restore from vault"):
//   planRestoreFromFolder(handle) → RestorePlan
//     → reuse RestorePreviewDialog from VaultBackupPanel (B1's UI)
//     → user picks resolutions, clicks Apply
//     → applyRestoreFromFolder(handle, plan, resolutions)
//     → show success summary, auto-dismiss banner (no flag set; the
//       conditions naturally evaluate to false on next boot because
//       local is no longer empty)
//
// Dismiss flow (when user clicks "Start fresh, dismiss"):
//   localStorage.setItem("vaultAutoRecoveryDismissed", "1") + hide.
//   Permanent for the origin+profile. The user can always manually
//   trigger restore via Settings → Backup → "Open from folder".
//
// Anti-patterns refused:
//   - No auto-restore. Always plan → preview → user confirms → apply.
//   - No re-show after dismissal. Manual re-import is via the settings panel.
//   - No permission requests from boot. requestPermission needs a
//     gesture; the banner only surfaces when permission is already granted.
//   - No "blocking" UI. The banner is a top strip; the rest of the
//     app remains usable. Users can ignore it entirely.

import { useCallback, useEffect, useState } from "react";
import { usePieceStore, PIECES_STORE_VERSION } from "../../store/piece.ts";
import {
  useAiAnimationsStore,
  AI_ANIMATIONS_STORE_VERSION,
} from "../../store/aiAnimations.ts";
import { putBlob } from "../../lib/blobStore.ts";
import {
  applyRestoreFromFolder,
  planRestoreFromFolder,
  type ConflictResolution,
  type RestorePlan,
  type RestoreResolutions,
  type RestoreResult,
} from "../../lib/vault/restoreBackup.ts";
import { VaultManifestError } from "../../lib/vault/manifestSchema.ts";
import { loadVaultHandle } from "../../lib/vault/folderHandleStore.ts";
import { getVaultSyncEngine } from "../../lib/vault/vaultSyncSingleton.ts";
import { restoreWithEnginePause } from "../../lib/vault/restoreWithEnginePause.ts";
import { FolderVaultSource } from "../../lib/vault/folderVaultSource.ts";
import { VaultManifestSchema } from "../../lib/vault/manifestSchema.ts";
import { RestorePreviewDialog } from "./VaultBackupPanel.tsx";
import { generatePieceId } from "@reelchain/shared";
import { freshAiId } from "../../lib/aiAnimationGeneration/identifiers.ts";

// =================================================================
// Dismissal flag — pinned key for B4/B5 cross-reference
// =================================================================

/** localStorage key for the "I clicked dismiss, don't show again" flag.
 *  Scoped per-origin-per-profile (which is what localStorage gives us
 *  naturally and is what we want — a different browser profile is a
 *  different user). B4 (scheduled backup) and B5 (storage telemetry)
 *  may check this key to avoid surfacing related prompts together. */
export const AUTO_RECOVERY_DISMISSAL_KEY = "vaultAutoRecoveryDismissed";

// =================================================================
// shouldShowAutoRecoveryBanner — pure async function (testable)
// =================================================================

/** Permission-state values from the File System Access API. Subset
 *  cast since the DOM lib's types vary by TS version. */
type FsHandleWithQuery = FileSystemDirectoryHandle & {
  queryPermission?: (opts: {
    mode: "read" | "readwrite";
  }) => Promise<PermissionState>;
};

/** Determines whether the auto-recovery banner should appear on boot.
 *  Pure async function: reads from stores + IndexedDB + folder handle
 *  + localStorage, performs no writes. Exported separately from the
 *  component so the B3 smoke can exercise the decision logic without
 *  spinning up React.
 *
 *  Returns false (no banner) when ANY of these is true:
 *    - localStorage flag is set (user previously dismissed)
 *    - Local store has any pieces
 *    - Local store has any AI animations
 *    - No vault handle saved in IndexedDB
 *    - Saved handle's permission is anything other than "granted"
 *    - manifest.json missing, malformed, or fails the zod schema
 *    - Manifest contains 0 pieces AND 0 AI animations (empty vault)
 *
 *  Returns true only when EVERY condition is met. The bias is heavily
 *  toward false — false positives waste a banner slot but cost nothing;
 *  false negatives (showing the banner when we shouldn't) would alarm
 *  users with stale handles or empty vaults. */
export async function shouldShowAutoRecoveryBanner(): Promise<boolean> {
  // 1. Dismissal flag first — cheapest check, short-circuits IO.
  try {
    if (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(AUTO_RECOVERY_DISMISSAL_KEY) === "1"
    ) {
      return false;
    }
  } catch {
    // localStorage unavailable (rare; private mode in some browsers).
    // Proceed as if no dismissal — false positive is acceptable; a
    // refusing localStorage will also fail the set() in handleDismiss,
    // so the worst case is the banner shows on every reload.
  }

  // 2. Local state must be empty.
  if (Object.keys(usePieceStore.getState().pieces).length > 0) return false;
  if (Object.keys(useAiAnimationsStore.getState().animations).length > 0) {
    return false;
  }

  // 3. Folder handle must exist.
  const handle = await loadVaultHandle();
  if (!handle) return false;

  // 4. Permission must already be "granted". We do NOT call
  //    requestPermission — boot has no user gesture; the FSA spec
  //    requires one. B2's ReconnectBanner handles the "prompt" state.
  const queryable = handle as FsHandleWithQuery;
  if (typeof queryable.queryPermission !== "function") return false;
  let perm: PermissionState;
  try {
    perm = await queryable.queryPermission({ mode: "read" });
  } catch {
    return false;
  }
  if (perm !== "granted") return false;

  // 5. Vault must have content. We read + validate the manifest here
  //    so a corrupted vault doesn't trigger the banner (which would
  //    then fail at planRestoreFromFolder — bad UX).
  try {
    const source = new FolderVaultSource(handle);
    const rawManifest = await source.readManifest();
    const parseResult = VaultManifestSchema.safeParse(rawManifest);
    if (!parseResult.success) return false;
    const m = parseResult.data;
    if (m.pieces.length === 0 && m.aiAnimations.length === 0) return false;
  } catch {
    return false;
  }

  return true;
}

// =================================================================
// Banner state machine
// =================================================================

type BannerState =
  | { kind: "checking" } // initial async check still in flight
  | { kind: "hidden" } // conditions not met OR dismissed
  | { kind: "visible"; pieceCount: number; aiCount: number }
  | { kind: "planning" }
  | {
      kind: "previewing";
      plan: RestorePlan;
      resolutions: RestoreResolutions;
    }
  | {
      kind: "applying";
      plan: RestorePlan;
      resolutions: RestoreResolutions;
    }
  | { kind: "done"; result: RestoreResult }
  | { kind: "error"; message: string };

// =================================================================
// VaultAutoRecoveryBanner — the component
// =================================================================

export function VaultAutoRecoveryBanner() {
  const [state, setState] = useState<BannerState>({ kind: "checking" });

  // ── Boot-time visibility check ──────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const show = await shouldShowAutoRecoveryBanner();
      if (cancelled) return;
      if (!show) {
        setState({ kind: "hidden" });
        return;
      }
      // We KNOW the handle is good (queryPermission returned granted)
      // and the manifest validated. Read the manifest a second time to
      // populate display counts. Two reads at boot is acceptable for a
      // path that fires only when the user just cleared site data —
      // i.e. once in the lifetime of a vault connection.
      try {
        const handle = await loadVaultHandle();
        if (!handle) {
          setState({ kind: "hidden" });
          return;
        }
        const source = new FolderVaultSource(handle);
        const rawManifest = await source.readManifest();
        const parsed = VaultManifestSchema.safeParse(rawManifest);
        if (!parsed.success) {
          setState({ kind: "hidden" });
          return;
        }
        if (cancelled) return;
        setState({
          kind: "visible",
          pieceCount: parsed.data.pieces.length,
          aiCount: parsed.data.aiAnimations.length,
        });
      } catch {
        // Race: handle became unreadable between the two checks.
        // Hide gracefully — the user can manually restore via Settings.
        setState({ kind: "hidden" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // ── Restore: click "Restore from vault" → plan → preview ────────
  const handleRestore = useCallback(async () => {
    setState({ kind: "planning" });
    try {
      const handle = await loadVaultHandle();
      if (!handle) {
        setState({
          kind: "error",
          message:
            "The connected vault folder is no longer available. " +
            "Reconnect from Settings → Backup.",
        });
        return;
      }
      const plan = await planRestoreFromFolder(handle, {
        localPieces: usePieceStore.getState().pieces,
        localAiAnimations: useAiAnimationsStore.getState().animations,
      });
      // Default resolutions: every conflict starts as "skip" until
      // the user picks. Matches VaultBackupPanel's pattern. In the
      // common auto-recovery case (local empty), there are NO
      // conflicts — every entry is "new" — so this defaulting is
      // exercised only in the corner case where local was
      // partially-rebuilt between site-clear and banner-click.
      const resolutions: RestoreResolutions = {
        pieceResolutions: Object.fromEntries(
          plan.pieces
            .filter((p) => p.status === "conflict")
            .map((p) => [p.id, "skip" as ConflictResolution]),
        ),
        aiAnimationResolutions: Object.fromEntries(
          plan.aiAnimations
            .filter((a) => a.status === "conflict")
            .map((a) => [a.id, "skip" as ConflictResolution]),
        ),
      };
      setState({ kind: "previewing", plan, resolutions });
    } catch (err) {
      const message =
        err instanceof VaultManifestError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not read the vault folder.";
      setState({ kind: "error", message });
    }
  }, []);

  // ── Apply (from preview dialog) ─────────────────────────────────
  const handleApply = useCallback(async () => {
    if (state.kind !== "previewing") return;
    const plan = state.plan;
    const resolutions = state.resolutions;
    setState({ kind: "applying", plan, resolutions });
    try {
      const handle = await loadVaultHandle();
      if (!handle) {
        setState({
          kind: "error",
          message:
            "The connected vault folder is no longer available. " +
            "Reconnect from Settings → Backup.",
        });
        return;
      }
      // M11: pause the sync engine for the duration of the restore.
      // Restore's upsertPiece writes into usePieceStore, which (when
      // the engine is running) is subscribed via subscribePieces and
      // would queue FSA writes against the very folder restore is
      // reading. Stopping the engine first tears down that subscription;
      // restoreWithEnginePause re-starts it in a finally so its
      // syncAll() mirrors the restored pieces back to disk afterward.
      const engine = getVaultSyncEngine();
      const result = await restoreWithEnginePause(engine, () =>
        applyRestoreFromFolder(handle, plan, resolutions, {
          localPieces: usePieceStore.getState().pieces,
          localAiAnimations: useAiAnimationsStore.getState().animations,
          upsertPiece: (piece) => {
            usePieceStore.setState((s) => ({
              pieces: { ...s.pieces, [piece.id]: piece },
              piece: s.currentPieceId === piece.id ? piece : s.piece,
            }));
          },
          upsertAiAnimation: (anim) => {
            useAiAnimationsStore.getState().add(anim);
          },
          putBlob,
          freshPieceId: generatePieceId,
          freshAiAnimationId: freshAiId,
        }),
      );
      setState({ kind: "done", result });
    } catch (err) {
      setState({
        kind: "error",
        message:
          err instanceof Error
            ? err.message
            : "Restore failed for an unknown reason.",
      });
    }
  }, [state]);

  // ── Cancel from preview → back to the banner ────────────────────
  const handleCancelPreview = useCallback(() => {
    // Drop back to the banner-visible state. We could recompute the
    // counts but it's overkill; just rely on the fact that the user
    // already saw them once.
    setState({ kind: "visible", pieceCount: 0, aiCount: 0 });
    // Schedule a re-check on next tick so the counts repopulate from
    // a fresh manifest read. Avoids a flicker of "0 pieces" copy.
    void (async () => {
      const handle = await loadVaultHandle();
      if (!handle) return;
      try {
        const raw = await new FolderVaultSource(handle).readManifest();
        const parsed = VaultManifestSchema.safeParse(raw);
        if (parsed.success) {
          setState({
            kind: "visible",
            pieceCount: parsed.data.pieces.length,
            aiCount: parsed.data.aiAnimations.length,
          });
        }
      } catch {
        // Folder went away — hide the banner entirely.
        setState({ kind: "hidden" });
      }
    })();
  }, []);

  // ── Dismiss → set localStorage flag → hide forever ──────────────
  const handleDismiss = useCallback(() => {
    try {
      localStorage.setItem(AUTO_RECOVERY_DISMISSAL_KEY, "1");
    } catch {
      // Best-effort. If localStorage is full or unavailable, the
      // banner reappears on next boot — acceptable degradation.
    }
    setState({ kind: "hidden" });
  }, []);

  const handleDoneDismiss = useCallback(() => {
    // After a successful restore, local state is no longer empty,
    // so shouldShowAutoRecoveryBanner naturally returns false on
    // next boot. No flag needed. Just hide.
    setState({ kind: "hidden" });
  }, []);

  // ── Render ──────────────────────────────────────────────────────
  if (state.kind === "checking" || state.kind === "hidden") return null;

  return (
    <>
      {/* Banner strip. Renders above main content; non-blocking. */}
      {(state.kind === "visible" ||
        state.kind === "planning" ||
        state.kind === "error" ||
        state.kind === "applying") && (
        <div className="bg-emerald-50 border-b-2 border-emerald-700">
          <div className="max-w-7xl mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="font-mono text-sm text-emerald-900">
              {state.kind === "visible" && (
                <>
                  ✨ <strong>Restore from vault?</strong> Your connected
                  folder has {state.pieceCount} piece
                  {state.pieceCount === 1 ? "" : "s"} and {state.aiCount} AI
                  animation{state.aiCount === 1 ? "" : "s"}, but this
                  browser is empty.
                </>
              )}
              {state.kind === "planning" && (
                <>⏳ Reading the vault folder…</>
              )}
              {state.kind === "applying" && (
                <>⏳ Restoring from the vault folder…</>
              )}
              {state.kind === "error" && (
                <>
                  ⚠ <strong>Could not restore:</strong> {state.message}
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              {state.kind === "visible" && (
                <>
                  <button
                    type="button"
                    onClick={handleRestore}
                    className="font-mono text-xs uppercase tracking-widest bg-ink text-bone px-3 py-1.5 hover:bg-ink/90"
                  >
                    Restore from vault ▸
                  </button>
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="font-mono text-xs uppercase tracking-widest text-emerald-900 hover:underline"
                  >
                    Start fresh, dismiss
                  </button>
                </>
              )}
              {state.kind === "error" && (
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="font-mono text-xs uppercase tracking-widest text-emerald-900 hover:underline"
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* B1 RestorePreviewDialog — reused, no new dialog. */}
      {state.kind === "previewing" && (
        <RestorePreviewDialog
          plan={state.plan}
          resolutions={state.resolutions}
          onChangeResolutions={(r) =>
            setState({ ...state, resolutions: r })
          }
          onApply={handleApply}
          onCancel={handleCancelPreview}
        />
      )}

      {/* Success summary. Reuses VaultBackupPanel's structure pattern
          but inlined as a simple banner-tier message since the user
          is already in a happy-path context (the result is what they
          wanted). */}
      {state.kind === "done" && (
        <div
          className={
            state.result.fatal
              ? "bg-red-50 border-b-2 border-red-700"
              : "bg-emerald-50 border-b-2 border-emerald-700"
          }
        >
          <div className="max-w-7xl mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-3">
            {state.result.fatal ? (
              <p className="font-mono text-sm text-red-900">
                ✗ Restore aborted: storage quota exceeded.{" "}
                {state.result.fatal.committedPieceIds.length} piece
                {state.result.fatal.committedPieceIds.length === 1
                  ? ""
                  : "s"}{" "}
                were saved before the error. Free up storage space and
                restore again.
              </p>
            ) : (
              <p className="font-mono text-sm text-emerald-900">
                ✓ Restored {state.result.piecesAdded} piece
                {state.result.piecesAdded === 1 ? "" : "s"},{" "}
                {state.result.assetsRestored} asset
                {state.result.assetsRestored === 1 ? "" : "s"}, and{" "}
                {state.result.aiAnimationsAdded} AI animation
                {state.result.aiAnimationsAdded === 1 ? "" : "s"} from the
                vault.
                {state.result.aiAnimationsRejected.length > 0 && (
                  <>
                    {" "}
                    ({state.result.aiAnimationsRejected.length} animation
                    {state.result.aiAnimationsRejected.length === 1
                      ? ""
                      : "s"}{" "}
                    rejected by validation.)
                  </>
                )}
              </p>
            )}
            <button
              type="button"
              onClick={handleDoneDismiss}
              className="font-mono text-xs uppercase tracking-widest bg-ink text-bone px-3 py-1.5 hover:bg-ink/90"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}

// Quiet the "unused import" warning if PIECES_STORE_VERSION /
// AI_ANIMATIONS_STORE_VERSION aren't consumed at runtime. We import
// them only to surface the dependency contract — bumping a store
// version means re-reading this file to verify the apply path still
// matches.
void PIECES_STORE_VERSION;
void AI_ANIMATIONS_STORE_VERSION;
