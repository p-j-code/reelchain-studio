// apps/web/src/components/ui/VaultBackupPanel.tsx
//
// v0.36 Phase B1 — Settings → Backup panel.
//
// Two affordances, separated by a divider:
//
//   1. Download backup  — single click, creates the zip from the
//      live store snapshot, triggers a browser download. No prompt,
//      no preview; the user owns the resulting file.
//
//   2. Restore from backup — pick a zip → planRestore returns the
//      preview, render the conflict-resolution dialog, on Apply
//      run applyRestore and show the result toast.
//
// The two-phase restore is enforced by the state machine: the
// "Apply" button is only enabled in state "ready_to_apply", which is
// only reachable through "planning". There's no path that reads
// the file and writes in one step. The dev-prompt's first anti-
// pattern ("single-phase restore that writes during preview") is
// structurally impossible here.
//
// State machine:
//
//   idle
//     ↓ user clicks Download
//   downloading → success/error → idle
//     ↓ user picks file
//   planning
//     ↓ planRestore resolves
//   ready_to_apply
//     ↓ user clicks Apply
//   applying
//     ↓ applyRestore resolves
//   done
//     ↓ user clicks Done
//   idle
//
// Errors fall back to state "error" with a Try-again button → idle.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePieceStore, PIECES_STORE_VERSION } from "../../store/piece.ts";
import {
  useAiAnimationsStore,
  AI_ANIMATIONS_STORE_VERSION,
} from "../../store/aiAnimations.ts";
import {
  getBlob,
  listKeysForPiece,
  putBlob,
} from "../../lib/blobStore.ts";
import { createBackup } from "../../lib/vault/createBackup.ts";
import {
  applyRestore,
  applyRestoreFromFolder,
  planRestore,
  planRestoreFromFolder,
  type ConflictResolution,
  type RestorePlan,
  type RestoreResolutions,
  type RestoreResult,
} from "../../lib/vault/restoreBackup.ts";
import { VaultManifestError } from "../../lib/vault/manifestSchema.ts";
import { generatePieceId } from "@reelchain/shared";
import { freshAiId } from "../../lib/aiAnimationGeneration/identifiers.ts";
import { Button } from "./Button.tsx";
// v0.36 Phase B2 — Folder sync section.
import {
  connectVaultFolder,
  isFolderSyncSupported,
  loadVaultHandle,
} from "../../lib/vault/folderHandleStore.ts";
import {
  disconnectVaultSync,
  getVaultSyncEngine,
  startVaultSyncWithHandle,
  useVaultSyncStatus,
} from "../../lib/vault/vaultSyncSingleton.ts";
// v0.36 Phase B4 — Scheduled auto-backup.
import {
  getScheduledBackupStatus,
  runScheduledBackupNow,
  setScheduledBackupEnabled,
  type ScheduledBackupStatus,
} from "../../lib/vault/scheduledBackup.ts";
// Phase 10 optional carry — pause sync engine around manual restores.
import { restoreWithEnginePause } from "../../lib/vault/restoreWithEnginePause.ts";
// v0.36 Phase B5 — Always-visible storage line at the top of the
// panel. Updates on panel mount (no polling); the matching banner
// surfaces app-wide once quota crosses 80%.
import {
  formatStorageLine,
  getStorageStatus,
  type StorageStatus,
} from "../../lib/vault/storageTelemetry.ts";
import { relativeTime } from "../../lib/relativeTime.ts";

// App version surfaced into the manifest. Pulled from the apps/web
// package.json via a Vite-define-style constant if available;
// otherwise a sensible fallback. Vite injects __APP_VERSION__ via
// vite.config when configured; the harmless fallback covers the
// case where the build hasn't wired it yet.
declare const __APP_VERSION__: string | undefined;
const APP_VERSION =
  typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";

// Today's newly-created pieces use v29. Hoisted as a constant
// because piece.ts's newPiece() helper bakes this in too — the
// rendererFormatVersion stamp is informational in the manifest, not
// authoritative. Bump alongside any newPiece() change.
const RENDERER_DEFAULT_FORMAT_VERSION = "v29";

// =================================================================
// Panel state machine
// =================================================================

type RestoreSourceRef =
  | { kind: "zip"; file: File }
  | { kind: "folder"; handle: FileSystemDirectoryHandle; folderName: string };

type PanelState =
  | { kind: "idle" }
  | { kind: "downloading" }
  | { kind: "planning"; source: RestoreSourceRef }
  | {
      kind: "ready_to_apply";
      source: RestoreSourceRef;
      plan: RestorePlan;
      resolutions: RestoreResolutions;
    }
  | {
      kind: "applying";
      source: RestoreSourceRef;
      plan: RestorePlan;
      resolutions: RestoreResolutions;
    }
  | { kind: "done"; result: RestoreResult }
  | { kind: "error"; message: string };

// =================================================================
// Main component
// =================================================================

export function VaultBackupPanel() {
  const [state, setState] = useState<PanelState>({ kind: "idle" });
  const [toast, setToast] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // v0.36 Phase B5 — Always-visible storage line. Computed once on
  // mount; no polling. The same numbers feed the app-wide
  // <StorageQuotaBanner /> via getStorageStatus(), so the panel and
  // the banner are guaranteed to read from the same source even if
  // they sample at slightly different moments.
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(
    null,
  );
  useEffect(() => {
    let cancelled = false;
    getStorageStatus()
      .then((s) => {
        if (!cancelled) setStorageStatus(s);
      })
      .catch(() => {
        // getStorageStatus is non-throwing by design; the catch is
        // defensive only. A null storageStatus simply hides the
        // line — the panel's other sections remain functional.
        if (!cancelled) setStorageStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Live counts for the "what's in your local state" line.
  const pieceCount = usePieceStore((s) => Object.keys(s.pieces).length);
  const aiAnimationCount = useAiAnimationsStore(
    (s) => Object.keys(s.animations).length,
  );

  // ── Download ───────────────────────────────────────────────────
  const handleDownload = useCallback(async () => {
    setState({ kind: "downloading" });
    try {
      const backupResult = await createBackup({
        pieces: usePieceStore.getState().pieces,
        aiAnimations: useAiAnimationsStore.getState().animations,
        listBlobKeysForPiece: listKeysForPiece,
        getBlob,
        appVersion: APP_VERSION,
        piecesStoreVersion: PIECES_STORE_VERSION,
        aiAnimationsStoreVersion: AI_ANIMATIONS_STORE_VERSION,
        rendererDefaultFormatVersion: RENDERER_DEFAULT_FORMAT_VERSION,
      });

      if (backupResult.skippedBlobs.length > 0) {
        console.warn(
          `[createBackup] ${backupResult.skippedBlobs.length} asset(s) were missing from storage and skipped in this backup.`,
          backupResult.skippedBlobs,
        );
      }

      const filename = `reelchain-backup-${todayYmd()}.zip`;
      triggerDownload(backupResult.blob, filename);
      setState({ kind: "idle" });
      setToast(`Downloaded ${filename}`);
      // Auto-clear toast.
      setTimeout(() => setToast(null), 4000);
    } catch (err) {
      setState({
        kind: "error",
        message:
          err instanceof Error
            ? err.message
            : "Backup failed for an unknown reason.",
      });
    }
  }, []);

  // ── Restore: pick file → planRestore ──────────────────────────
  const handleFilePicked = useCallback(
    async (file: File) => {
      const sourceRef: RestoreSourceRef = { kind: "zip", file };
      setState({ kind: "planning", source: sourceRef });
      try {
        const plan = await planRestore(file, {
          localPieces: usePieceStore.getState().pieces,
          localAiAnimations: useAiAnimationsStore.getState().animations,
        });
        // Default resolutions: every conflict starts as "skip"
        // until the user picks something. Matches the dev-prompt's
        // anti-pattern guard ("UI may default to skip but the user
        // must confirm").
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
        setState({
          kind: "ready_to_apply",
          source: sourceRef,
          plan,
          resolutions,
        });
      } catch (err) {
        const message =
          err instanceof VaultManifestError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Could not read backup file.";
        setState({ kind: "error", message });
      } finally {
        // Clear the input so picking the same file twice re-fires.
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    },
    [],
  );

  // ── v0.36 B3 — Restore: import from connected folder ──────────
  // Symmetric to handleFilePicked but the source is the already-
  // connected vault folder rather than a freshly-picked zip. The
  // permission check is implicit: if we got here from a connected-
  // folder UI section, B2's sync engine is running which means
  // ensureVaultPermission has already succeeded. We still read
  // loadVaultHandle for the handle itself (no separate state).
  const handleOpenFromFolder = useCallback(async () => {
    const handle = await loadVaultHandle();
    if (!handle) {
      setState({
        kind: "error",
        message: "No vault folder is connected.",
      });
      return;
    }
    const sourceRef: RestoreSourceRef = {
      kind: "folder",
      handle,
      folderName: handle.name,
    };
    setState({ kind: "planning", source: sourceRef });
    try {
      const plan = await planRestoreFromFolder(handle, {
        localPieces: usePieceStore.getState().pieces,
        localAiAnimations: useAiAnimationsStore.getState().animations,
      });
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
      setState({
        kind: "ready_to_apply",
        source: sourceRef,
        plan,
        resolutions,
      });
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

  // ── Restore: apply ────────────────────────────────────────────
  const handleApply = useCallback(async () => {
    if (state.kind !== "ready_to_apply") return;
    setState({
      kind: "applying",
      source: state.source,
      plan: state.plan,
      resolutions: state.resolutions,
    });
    try {
      const targets = {
        localPieces: usePieceStore.getState().pieces,
        localAiAnimations: useAiAnimationsStore.getState().animations,
        upsertPiece: (piece: import("@reelchain/shared").ContentPiece) => {
          // Mirrors duplicatePiece's set() shape — keeps pieces
          // map + currentPieceId mirror in sync.
          usePieceStore.setState((s) => ({
            pieces: { ...s.pieces, [piece.id]: piece },
            // Don't switch currentPieceId; restoring shouldn't yank
            // the user out of whatever piece they were viewing.
            piece: s.currentPieceId === piece.id ? piece : s.piece,
          }));
        },
        upsertAiAnimation: (
          anim: import("@reelchain/shared").AiCssAnimationV1,
        ) => {
          useAiAnimationsStore.getState().add(anim);
        },
        putBlob,
        freshPieceId: generatePieceId,
        freshAiAnimationId: freshAiId,
      };
      const result = await restoreWithEnginePause(
        getVaultSyncEngine() ?? null,
        () =>
          state.source.kind === "zip"
            ? applyRestore(
                state.source.file,
                state.plan,
                state.resolutions,
                targets,
              )
            : applyRestoreFromFolder(
                state.source.handle,
                state.plan,
                state.resolutions,
                targets,
              ),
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

  const handleCancelRestore = useCallback(() => {
    setState({ kind: "idle" });
  }, []);

  // ── Render ────────────────────────────────────────────────────
  return (
    <div className="max-w-2xl mx-auto p-6">
      <div className="label-eyebrow">Settings</div>
      <h1 className="text-3xl mt-1 leading-tight">Backup</h1>
      <p className="font-editorial italic text-ink/80 mt-3">
        A snapshot of all your pieces, assets, and AI animations. Save
        it somewhere safe — iCloud Drive, Dropbox, an external drive.
      </p>

      {/* v0.36 Phase B5 — Always-visible storage line. Renders even
          below the 80% banner threshold so the user can check usage
          at a glance. Hidden when getStorageStatus returned null
          (StorageManager API unavailable in this browser). */}
      {storageStatus && (
        <p className="mt-4 font-mono text-sm text-ink/70">
          Storage: {formatStorageLine(storageStatus)}
        </p>
      )}

      {/* Download section */}
      <section className="mt-8">
        <h2 className="text-xl font-semibold">Download backup</h2>
        <p className="text-sm text-ink/70 mt-2">
          You currently have <strong>{pieceCount}</strong> piece
          {pieceCount === 1 ? "" : "s"} and{" "}
          <strong>{aiAnimationCount}</strong> AI animation
          {aiAnimationCount === 1 ? "" : "s"} in this browser.
        </p>
        <div className="mt-4">
          <Button
            variant="ink"
            onClick={handleDownload}
            disabled={state.kind === "downloading"}
          >
            {state.kind === "downloading"
              ? "Building…"
              : "⬇ Download backup zip"}
          </Button>
        </div>
      </section>

      <hr className="my-8 border-ink/20" />

      {/* v0.36 Phase B4 — Scheduled auto-backup (Chromium only, opt-in). */}
      <AutoBackupSection />

      <hr className="my-8 border-ink/20" />

      {/* v0.36 Phase B2 — Folder sync (Chromium only). */}
      {/* v0.36 Phase B3 — additionally surfaces "Open from folder"
          to trigger the same B1 plan/preview/apply flow but sourced
          from the connected vault folder rather than a picked zip. */}
      <FolderSyncSection onOpenFromFolder={handleOpenFromFolder} />

      <hr className="my-8 border-ink/20" />

      {/* Restore section */}
      <section>
        <h2 className="text-xl font-semibold">Restore from backup</h2>
        <p className="text-sm text-ink/70 mt-2">
          Pick a <code>.zip</code> backup file. You'll see a preview of
          what's inside before anything is restored.
        </p>
        <div className="mt-4">
          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFilePicked(f);
            }}
            className="block text-sm font-mono"
            disabled={
              state.kind === "planning" ||
              state.kind === "ready_to_apply" ||
              state.kind === "applying"
            }
          />
          {state.kind === "planning" && (
            <p className="text-sm font-mono text-ink/60 mt-2">
              Reading{" "}
              {state.source.kind === "zip"
                ? state.source.file.name
                : state.source.folderName}
              …
            </p>
          )}
        </div>
      </section>

      {/* Modals + toasts */}
      {state.kind === "ready_to_apply" && (
        <RestorePreviewDialog
          plan={state.plan}
          resolutions={state.resolutions}
          onChangeResolutions={(r) =>
            setState({ ...state, resolutions: r })
          }
          onApply={handleApply}
          onCancel={handleCancelRestore}
        />
      )}

      {state.kind === "applying" && (
        <BlockingOverlay message="Restoring…" />
      )}

      {state.kind === "done" && (
        <RestoreResultDialog
          result={state.result}
          onDismiss={() => setState({ kind: "idle" })}
        />
      )}

      {state.kind === "error" && (
        <ErrorDialog
          message={state.message}
          onDismiss={() => setState({ kind: "idle" })}
        />
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-ink text-bone px-4 py-2 font-mono text-sm uppercase tracking-widest shadow-hard">
          {toast}
        </div>
      )}
    </div>
  );
}

// =================================================================
// Sub-components
// =================================================================

// v0.36 Phase B3 — exported so VaultAutoRecoveryBanner can reuse the
// same UI for folder-sourced restores. No behavioural change; the
// component is source-agnostic by construction (it only consumes the
// pure RestorePlan + RestoreResolutions shapes).
export function RestorePreviewDialog({
  plan,
  resolutions,
  onChangeResolutions,
  onApply,
  onCancel,
}: {
  plan: RestorePlan;
  resolutions: RestoreResolutions;
  onChangeResolutions: (r: RestoreResolutions) => void;
  onApply: () => void;
  onCancel: () => void;
}) {
  const conflictPieces = useMemo(
    () => plan.pieces.filter((p) => p.status === "conflict"),
    [plan.pieces],
  );
  const conflictAiAnimations = useMemo(
    () => plan.aiAnimations.filter((a) => a.status === "conflict"),
    [plan.aiAnimations],
  );
  const newPieces = plan.pieces.filter((p) => p.status === "new").length;
  const newAi = plan.aiAnimations.filter((a) => a.status === "new").length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vault-restore-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 backdrop-blur-sm p-4"
      onClick={onCancel}
    >
      <div
        className="bg-bone border-2 border-ink shadow-hard max-w-xl w-full p-6 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="label-eyebrow">Restore from backup</div>
        <h2
          id="vault-restore-title"
          className="text-2xl mt-1 leading-tight"
        >
          This backup contains:
        </h2>

        <ul className="mt-3 space-y-1 font-mono text-sm text-ink/80">
          <li>
            • {plan.pieces.length} piece{plan.pieces.length === 1 ? "" : "s"}
            {newPieces > 0 && conflictPieces.length > 0 && (
              <> ({newPieces} new, {conflictPieces.length} conflict)</>
            )}
          </li>
          <li>
            • {plan.totalAssets} asset
            {plan.totalAssets === 1 ? "" : "s"}
            {plan.totalSizeBytes > 0 && (
              <> ({formatBytes(plan.totalSizeBytes)})</>
            )}
          </li>
          <li>
            • {plan.aiAnimations.length} AI animation
            {plan.aiAnimations.length === 1 ? "" : "s"}
            {newAi > 0 && conflictAiAnimations.length > 0 && (
              <> ({newAi} new, {conflictAiAnimations.length} conflict)</>
            )}
          </li>
        </ul>

        <p className="font-editorial italic text-ink/60 text-sm mt-3">
          Created {formatDateShort(plan.manifest.createdAt)} from
          Reelchain {plan.manifest.client.appVersion}
        </p>

        {conflictPieces.length > 0 && (
          <div className="mt-6">
            <h3 className="label-eyebrow text-ink">
              ⚠ {conflictPieces.length} piece
              {conflictPieces.length === 1 ? "" : "s"} conflict with your local
            </h3>
            <div className="space-y-4 mt-3">
              {conflictPieces.map((p) => (
                <ConflictRow
                  key={p.id}
                  title={`"${p.title}"`}
                  localStamp={
                    p.localLastModified
                      ? `Local: ${formatDateShort(p.localLastModified)}`
                      : undefined
                  }
                  vaultStamp={`Vault: ${formatDateShort(p.vaultLastModified)}`}
                  resolution={resolutions.pieceResolutions[p.id] ?? "skip"}
                  onChange={(r) =>
                    onChangeResolutions({
                      ...resolutions,
                      pieceResolutions: {
                        ...resolutions.pieceResolutions,
                        [p.id]: r,
                      },
                    })
                  }
                />
              ))}
            </div>
          </div>
        )}

        {conflictAiAnimations.length > 0 && (
          <div className="mt-6">
            <h3 className="label-eyebrow text-ink">
              ⚠ {conflictAiAnimations.length} AI animation
              {conflictAiAnimations.length === 1 ? "" : "s"} conflict
            </h3>
            <div className="space-y-4 mt-3">
              {conflictAiAnimations.map((a) => (
                <ConflictRow
                  key={a.id}
                  title={`"${a.label}"`}
                  resolution={
                    resolutions.aiAnimationResolutions[a.id] ?? "skip"
                  }
                  onChange={(r) =>
                    onChangeResolutions({
                      ...resolutions,
                      aiAnimationResolutions: {
                        ...resolutions.aiAnimationResolutions,
                        [a.id]: r,
                      },
                    })
                  }
                />
              ))}
            </div>
          </div>
        )}

        <div className="mt-8 flex flex-wrap gap-3 justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="text-sm font-mono uppercase tracking-widest text-ink/60 hover:text-ink underline underline-offset-4"
          >
            Cancel
          </button>
          <Button variant="ink" onClick={onApply}>
            Apply restore ▸
          </Button>
        </div>
      </div>
    </div>
  );
}

function ConflictRow({
  title,
  localStamp,
  vaultStamp,
  resolution,
  onChange,
}: {
  title: string;
  localStamp?: string;
  vaultStamp?: string;
  resolution: ConflictResolution;
  onChange: (r: ConflictResolution) => void;
}) {
  const options: Array<{ value: ConflictResolution; label: string }> = [
    { value: "skip", label: "Skip (keep local)" },
    { value: "replace", label: "Replace local" },
    { value: "keep_both", label: "Keep both" },
  ];
  return (
    <div className="border-l-2 border-ink/30 pl-3">
      <p className="font-mono text-sm">{title}</p>
      {(localStamp || vaultStamp) && (
        <p className="font-mono text-xs text-ink/60 mt-1">
          {localStamp}
          {localStamp && vaultStamp && <>  ·  </>}
          {vaultStamp}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-3">
        {options.map((opt) => (
          <label
            key={opt.value}
            className="flex items-center gap-2 font-mono text-sm cursor-pointer"
          >
            <input
              type="radio"
              checked={resolution === opt.value}
              onChange={() => onChange(opt.value)}
              className="accent-ink"
            />
            {opt.label}
          </label>
        ))}
      </div>
    </div>
  );
}

function BlockingOverlay({ message }: { message: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 backdrop-blur-sm p-4">
      <div className="bg-bone border-2 border-ink shadow-hard px-6 py-4">
        <p className="font-mono text-sm uppercase tracking-widest">{message}</p>
      </div>
    </div>
  );
}

function RestoreResultDialog({
  result,
  onDismiss,
}: {
  result: RestoreResult;
  onDismiss: () => void;
}) {
  const pieceTotal =
    result.piecesAdded +
    result.piecesReplaced +
    result.piecesKeptBoth +
    result.piecesSkipped;
  const aiTotal =
    result.aiAnimationsAdded +
    result.aiAnimationsReplaced +
    result.aiAnimationsKeptBoth +
    result.aiAnimationsSkipped;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 backdrop-blur-sm p-4"
      onClick={onDismiss}
    >
      <div
        className="bg-bone border-2 border-ink shadow-hard max-w-md w-full p-6 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="label-eyebrow">Done</div>
        <h2 className="text-2xl mt-1 leading-tight">Restore complete</h2>

        <ul className="mt-4 space-y-1 font-mono text-sm">
          <li>
            • Pieces: {result.piecesAdded} added, {result.piecesReplaced}{" "}
            replaced, {result.piecesKeptBoth} kept both,{" "}
            {result.piecesSkipped} skipped ({pieceTotal} total)
          </li>
          <li>
            • AI animations: {result.aiAnimationsAdded} added,{" "}
            {result.aiAnimationsReplaced} replaced,{" "}
            {result.aiAnimationsKeptBoth} kept both,{" "}
            {result.aiAnimationsSkipped} skipped ({aiTotal} total)
          </li>
          <li>• Assets restored: {result.assetsRestored}</li>
        </ul>

        {result.aiAnimationsRejected.length > 0 && (
          <div className="mt-6">
            <h3 className="label-eyebrow text-ink">
              {result.aiAnimationsRejected.length} animation
              {result.aiAnimationsRejected.length === 1 ? "" : "s"} rejected
              by validation
            </h3>
            <ul className="mt-2 space-y-2">
              {result.aiAnimationsRejected.map((r) => (
                <li
                  key={r.id}
                  className="border-l-2 border-ink/30 pl-3 font-mono text-xs"
                >
                  <p className="text-sm">{r.label}</p>
                  <ul className="text-ink/60 mt-1 space-y-1">
                    {r.reasons.slice(0, 3).map((reason, i) => (
                      <li key={i}>
                        {reason.code}: {reason.detail}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
        )}

        {result.errors.length > 0 && (
          <div className="mt-6">
            <h3 className="label-eyebrow text-ink">
              {result.errors.length} error{result.errors.length === 1 ? "" : "s"}
            </h3>
            <ul className="mt-2 space-y-1 font-mono text-xs text-ink/60">
              {result.errors.slice(0, 5).map((e, i) => (
                <li key={i}>
                  {e.kind} on {e.pieceId}: {e.detail}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-6 flex justify-end">
          <Button variant="ink" onClick={onDismiss} autoFocus>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}

function ErrorDialog({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 backdrop-blur-sm p-4"
      onClick={onDismiss}
    >
      <div
        className="bg-bone border-2 border-ink shadow-hard max-w-md w-full p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="label-eyebrow">Error</div>
        <h2 className="text-xl mt-1 leading-tight">Something went wrong</h2>
        <p className="font-editorial italic text-ink/80 mt-3">{message}</p>
        <div className="mt-6 flex justify-end">
          <Button variant="ink" onClick={onDismiss} autoFocus>
            OK
          </Button>
        </div>
      </div>
    </div>
  );
}

// =================================================================
// v0.36 Phase B2 — Folder sync section
// =================================================================

/**
 * Section UI for the File System Access folder-sync flow. Hidden
 * entirely (well, replaced with a one-line "Chromium only" copy)
 * on non-Chromium browsers; the rest of B1 still works there.
 *
 * Three states user-visible:
 *   - Unsupported       — Firefox / Safari / mobile.
 *   - Not connected     — Chromium, no handle saved.
 *   - Connected         — engine running, status badge + Sync/Disconnect.
 *
 * "Show in folder" is a copy-name affordance only — the FSA API
 * doesn't expose an OS-level "reveal in Finder/Explorer". We show
 * the folder's name (handle.name) so the user can find it themselves.
 */
function FolderSyncSection({
  onOpenFromFolder,
}: {
  /** v0.36 B3 — fired when the user clicks "Open from folder" in the
   *  connected-folder controls. The panel parent owns the plan +
   *  preview dialog state machine; this section just exposes the
   *  affordance and bubbles the click. */
  onOpenFromFolder: () => void;
}) {
  const supported = isFolderSyncSupported();
  const status = useVaultSyncStatus();
  const [connectingState, setConnectingState] = useState<
    | { kind: "idle" }
    | { kind: "connecting" }
    | { kind: "syncing-now" }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  const isConnected = status.state !== "disconnected";

  // Live counts for the connected-status line.
  const pieceCount = usePieceStore((s) => Object.keys(s.pieces).length);
  const aiCount = useAiAnimationsStore(
    (s) => Object.keys(s.animations).length,
  );

  const handleConnect = useCallback(async () => {
    setConnectingState({ kind: "connecting" });
    try {
      const handle = await connectVaultFolder();
      const result = await startVaultSyncWithHandle(handle);
      if (!result.started) {
        setConnectingState({
          kind: "error",
          message:
            result.reason === "error"
              ? result.error.message
              : "Could not start sync.",
        });
        return;
      }
      setConnectingState({ kind: "idle" });
    } catch (err) {
      // AbortError = user cancelled picker. Not an error to surface.
      if (
        typeof DOMException !== "undefined" &&
        err instanceof DOMException &&
        err.name === "AbortError"
      ) {
        setConnectingState({ kind: "idle" });
        return;
      }
      setConnectingState({
        kind: "error",
        message: err instanceof Error ? err.message : "Could not connect.",
      });
    }
  }, []);

  const handleSyncNow = useCallback(async () => {
    const engine = getVaultSyncEngine();
    if (!engine) return;
    setConnectingState({ kind: "syncing-now" });
    try {
      await engine.syncAll();
    } finally {
      setConnectingState({ kind: "idle" });
    }
  }, []);

  const handleDisconnect = useCallback(async () => {
    await disconnectVaultSync();
    setConnectingState({ kind: "idle" });
  }, []);

  return (
    <section>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-xl font-semibold">Folder sync</h2>
        <span className="font-mono text-xs uppercase tracking-widest text-ink/50">
          Chromium only
        </span>
      </div>

      {!supported ? (
        <p className="text-sm text-ink/70 mt-2">
          Folder sync requires Chrome, Edge, or another Chromium-based
          browser. Use the manual backup above instead.
        </p>
      ) : !isConnected ? (
        <>
          <p className="text-sm text-ink/70 mt-2">
            Connect a folder on your computer (or a cloud-synced folder
            like iCloud Drive / Dropbox) and Reelchain will automatically
            save your pieces, assets, and AI animations to it as you
            work.
          </p>
          <p className="text-sm text-ink/60 mt-2">Status: Not connected</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              variant="ink"
              onClick={handleConnect}
              disabled={connectingState.kind === "connecting"}
            >
              {connectingState.kind === "connecting"
                ? "Opening picker…"
                : "Connect folder…"}
            </Button>
          </div>
          {connectingState.kind === "error" && (
            <p className="text-sm text-red-700 mt-3 font-mono">
              {connectingState.message}
            </p>
          )}
        </>
      ) : (
        <>
          <p className="text-sm text-ink/80 mt-2 font-mono">
            <ConnectedStatusLine status={status} />
          </p>
          <p className="text-sm text-ink/70 mt-1">
            Folder: <strong>{status.folderName ?? "(unknown)"}</strong>
          </p>
          <p className="text-sm text-ink/60 mt-1">
            Local state: {pieceCount} piece{pieceCount === 1 ? "" : "s"} ·{" "}
            {aiCount} AI animation{aiCount === 1 ? "" : "s"}
          </p>
          {status.lastError && (
            <p className="text-sm text-red-700 mt-3 font-mono">
              ⚠ {status.lastError.message}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              variant="ink"
              onClick={handleSyncNow}
              disabled={
                connectingState.kind === "syncing-now" ||
                status.state === "syncing"
              }
            >
              {connectingState.kind === "syncing-now" ||
              status.state === "syncing"
                ? "Syncing…"
                : "Sync now"}
            </Button>
            {/* v0.36 B3 — Reverse-direction affordance. "Open from
                folder" reads the vault as a restore source and routes
                through B1's plan/preview/apply dialog flow.
                Symmetric to "Sync now" (write) but read-only. */}
            <Button variant="bone" onClick={onOpenFromFolder}>
              Open from folder
            </Button>
            <Button variant="bone" onClick={handleDisconnect}>
              Disconnect
            </Button>
          </div>
          <p className="text-xs text-ink/50 mt-3 font-editorial italic">
            Disconnecting stops sync but leaves the folder's files in place.
          </p>
        </>
      )}
    </section>
  );
}

function ConnectedStatusLine({ status }: { status: ReturnType<typeof useVaultSyncStatus> }) {
  if (status.state === "error") {
    return <>🔴 Sync error</>;
  }
  if (status.state === "syncing") {
    const n = Math.max(1, status.inFlightCount);
    return (
      <>
        🟡 Syncing {n} piece{n === 1 ? "" : "s"}…
      </>
    );
  }
  if (status.state === "synced") {
    return (
      <>
        🟢 Synced{" "}
        {status.lastSyncedAt && <>· {relativeTime(status.lastSyncedAt)}</>}
      </>
    );
  }
  return <>⚪ Connected</>;
}

// =================================================================
// AutoBackupSection (v0.36 Phase B4)
// =================================================================
//
// Opt-in dated snapshots written into <vault>/backups/. Three pieces
// of UI: a toggle, a status line, and a "Run backup now" button. All
// three are gated on isFolderSyncSupported() — without FSA the
// feature is silently inert (B2 already gates folder sync the same
// way; manual zip downloads remain available above).
//
// First-toggle UX subtlety: when the user flips ON for the first
// time (or after a long pause), we run a backup IMMEDIATELY rather
// than waiting for the 24h gate. Confirms the feature works — they
// see a zip appear in their folder within seconds.

function AutoBackupSection() {
  const supported = isFolderSyncSupported();
  const [status, setStatus] = useState<ScheduledBackupStatus>(() =>
    getScheduledBackupStatus(),
  );
  const [busy, setBusy] = useState(false);
  const [hasFolder, setHasFolder] = useState<boolean | null>(null);

  // Detect folder-connection state on mount and whenever the user
  // toggles. Not a subscription — folder connect/disconnect are rare
  // and the user is right there in the panel; a one-shot read is fine.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const handle = await loadVaultHandle();
      if (!cancelled) setHasFolder(!!handle);
    })().catch(() => {
      if (!cancelled) setHasFolder(false);
    });
    return () => {
      cancelled = true;
    };
  }, [status.enabled]);

  const refreshStatus = useCallback(() => {
    setStatus(getScheduledBackupStatus());
  }, []);

  const handleToggle = useCallback(async () => {
    const next = !status.enabled;
    setScheduledBackupEnabled(next);
    refreshStatus();
    if (next) {
      // First-toggle gives the user immediate confirmation. Skip the
      // 24h gate via runScheduledBackupNow. If no folder is connected
      // the call returns a skipped status; we surface it inline.
      setBusy(true);
      try {
        const result = await runScheduledBackupNow();
        setStatus(result);
      } finally {
        setBusy(false);
      }
    }
  }, [status.enabled, refreshStatus]);

  const handleRunNow = useCallback(async () => {
    setBusy(true);
    try {
      // "Run backup now" bypasses the 24h gate per spec — clicking
      // explicitly is a user intent to force a fresh snapshot. Same-day
      // re-clicks overwrite today's zip rather than creating a second
      // one (deterministic YYYY-MM-DD filename).
      const result = await runScheduledBackupNow();
      setStatus(result);
    } finally {
      setBusy(false);
    }
  }, []);

  return (
    <section>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-xl font-semibold">Auto-backup</h2>
        <span className="font-mono text-xs uppercase tracking-widest text-ink/50">
          Chromium only
        </span>
      </div>

      {!supported ? (
        <p className="text-sm text-ink/70 mt-2">
          Auto-backup requires Chrome, Edge, or another Chromium-based
          browser.
        </p>
      ) : (
        <>
          <p className="text-sm text-ink/70 mt-2">
            Every day, save a dated backup zip into your vault folder.
            Keeps the last 7 days; older snapshots are deleted
            automatically.
          </p>

          {hasFolder === false && (
            <p className="text-sm text-ink/60 mt-2 font-mono">
              Requires a connected vault folder. Connect one in the
              section below.
            </p>
          )}

          <div className="mt-4 flex items-center gap-3">
            <label className="flex items-center gap-2 font-mono text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={status.enabled}
                onChange={handleToggle}
                disabled={busy}
                className="accent-ink h-4 w-4"
              />
              {status.enabled ? "Auto-backup ON" : "Auto-backup OFF"}
            </label>
          </div>

          <div className="mt-3 font-mono text-sm text-ink/70">
            <AutoBackupStatusLine status={status} busy={busy} />
          </div>

          {status.enabled && (
            <div className="mt-4">
              <Button
                variant="bone"
                onClick={handleRunNow}
                disabled={busy || hasFolder !== true}
              >
                {busy ? "Backing up…" : "Run backup now"}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function AutoBackupStatusLine({
  status,
  busy,
}: {
  status: ScheduledBackupStatus;
  busy: boolean;
}) {
  if (busy) return <>Status: Running…</>;
  if (!status.enabled) return <>Status: Disabled</>;

  const lastLine = status.lastRunAt ? (
    <>Last backup: {formatDateShort(status.lastRunAt)}</>
  ) : (
    <>Last backup: never</>
  );
  const nextLine = status.nextEligibleAt ? (
    <>
      <br />
      Next eligible: {formatDateShort(status.nextEligibleAt)}
    </>
  ) : null;

  if (status.lastRunOutcome === "error" && status.lastError) {
    return (
      <>
        Status: Enabled · ⚠ {status.lastError}
        <br />
        {lastLine}
      </>
    );
  }

  if (status.lastRunOutcome === "skipped" && status.lastError) {
    // Skipped with a reason — typically "No vault folder connected" or
    // "permission not granted". Inline the reason so the user knows
    // why the just-clicked button didn't write a zip.
    return (
      <>
        Status: Enabled · {status.lastError}
        <br />
        {lastLine}
      </>
    );
  }

  return (
    <>
      Status: Enabled · {lastLine}
      {nextLine}
    </>
  );
}

// =================================================================
// Pure helpers
// =================================================================

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Mirrors exportAiAnimationToFile's defer — Safari race on
  // immediate revoke.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function todayYmd(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function formatDateShort(iso: string): string {
  // Locale-aware short form. Defensive against bad ISO strings —
  // returns the raw value if Date can't parse it (better than a
  // broken UI with NaN).
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
