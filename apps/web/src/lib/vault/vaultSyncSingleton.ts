// apps/web/src/lib/vault/vaultSyncSingleton.ts
//
// v0.36 Phase B2 — Active vault-sync engine (singleton) + React hook.
//
// We keep at most one VaultSyncEngine per browser tab. The instance
// is created when the user clicks "Connect folder" (or when the app
// boots and finds a previously connected folder with granted
// permission), and destroyed on Disconnect / permission loss /
// QuotaExceededError.
//
// Why a singleton: the engine subscribes to the global zustand
// stores, and running two engines against the same store would
// double every write. The connect/disconnect flows funnel through
// this module, which enforces "swap the instance, tear down the
// old one" semantics.
//
// React surface: useVaultSyncStatus() subscribes to the active
// engine's status. When no engine exists, it returns a synthetic
// "disconnected" status. The badge component reads through this
// hook; the panel reads through it too (for live "Synced X" copy).
//
// Naming nit: this is NOT the IndexedDB-backed handle store
// (that's folderHandleStore.ts). This is the in-memory active
// engine instance.

import { useEffect, useState } from "react";
import {
  VaultSyncEngine,
  type VaultDirectoryHandle,
  type VaultSyncStatus,
} from "./vaultSyncEngine.ts";
import {
  ensureVaultPermission,
  clearVaultHandle,
  type EnsurePermissionResult,
} from "./folderHandleStore.ts";
import { usePieceStore, PIECES_STORE_VERSION } from "../../store/piece.ts";
import {
  useAiAnimationsStore,
  AI_ANIMATIONS_STORE_VERSION,
} from "../../store/aiAnimations.ts";
import { getBlob, listKeysForPiece } from "../blobStore.ts";

// Vite injects __APP_VERSION__ in real builds; fall back to "dev"
// when the build hasn't wired it. Mirrors VaultBackupPanel's
// approach so manifests stamped by both writers agree.
declare const __APP_VERSION__: string | undefined;
const APP_VERSION =
  typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";

// Today's newly-created pieces use v29. Hoisted as a constant to
// match VaultBackupPanel.tsx — bump alongside any newPiece() change.
const RENDERER_DEFAULT_FORMAT_VERSION = "v29";

let activeEngine: VaultSyncEngine | null = null;

/** Listeners notified when the active engine instance OR its status
 *  changes. We keep both axes in one channel so the React hook only
 *  needs one subscription. */
const listeners = new Set<() => void>();
let unsubFromEngine: (() => void) | null = null;

const DISCONNECTED_STATUS: VaultSyncStatus = {
  state: "disconnected",
  lastSyncedAt: null,
  inFlightCount: 0,
  lastError: null,
  folderName: null,
};

function notify(): void {
  for (const cb of listeners) {
    try {
      cb();
    } catch {
      /* swallow */
    }
  }
}

/** Install a new active engine. Tears down any previous engine's
 *  status subscription. Does NOT call engine.start() — the caller
 *  is responsible for lifecycle (this module is purely a registry). */
export function setVaultSyncEngine(engine: VaultSyncEngine | null): void {
  if (unsubFromEngine) {
    unsubFromEngine();
    unsubFromEngine = null;
  }
  activeEngine = engine;
  if (engine) {
    unsubFromEngine = engine.onStatusChange(() => notify());
  }
  notify();
}

/** Read the active engine, or null. The panel uses this to call
 *  syncAll() on a manual "Sync now". */
export function getVaultSyncEngine(): VaultSyncEngine | null {
  return activeEngine;
}

/** Read the current status synchronously. Most React code prefers
 *  the hook below; this exists for imperative code paths (e.g.
 *  panel button click handlers that want the latest snapshot). */
export function getVaultSyncStatus(): VaultSyncStatus {
  return activeEngine?.getStatus() ?? DISCONNECTED_STATUS;
}

/** React hook returning the active engine's status. Re-renders on
 *  every status change. Returns the synthetic "disconnected" status
 *  when no engine is installed.
 *
 *  Component code never imports the engine module directly — this
 *  hook is the entire React surface. */
export function useVaultSyncStatus(): VaultSyncStatus {
  const [status, setStatus] = useState<VaultSyncStatus>(() =>
    getVaultSyncStatus(),
  );
  useEffect(() => {
    // Sync initial state in case the engine changed between render
    // and effect.
    setStatus(getVaultSyncStatus());
    const cb = () => setStatus(getVaultSyncStatus());
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  }, []);
  return status;
}

// =================================================================
// Bootstrapping the engine against the live stores
// =================================================================

/** Build a VaultSyncSources from the live zustand stores + the
 *  blob store. Centralised so the panel ("Connect folder") and
 *  AppShell ("auto-start on boot if permission granted") agree on
 *  the wiring — drift between the two would produce manifests
 *  with different appVersion / store-version stamps. */
function liveSources() {
  return {
    getPieces: () => usePieceStore.getState().pieces,
    getAiAnimations: () => useAiAnimationsStore.getState().animations,
    subscribePieces: (
      cb: (
        next: ReturnType<typeof usePieceStore.getState>["pieces"],
        prev: ReturnType<typeof usePieceStore.getState>["pieces"],
      ) => void,
    ) =>
      usePieceStore.subscribe((s, prev) => cb(s.pieces, prev.pieces)),
    subscribeAiAnimations: (cb: () => void) =>
      useAiAnimationsStore.subscribe(cb),
    listBlobKeysForPiece: listKeysForPiece,
    getBlob,
    appVersion: APP_VERSION,
    piecesStoreVersion: PIECES_STORE_VERSION,
    aiAnimationsStoreVersion: AI_ANIMATIONS_STORE_VERSION,
    rendererDefaultFormatVersion: RENDERER_DEFAULT_FORMAT_VERSION,
  };
}

/** Result of an attempt to bring up the engine. The reason on
 *  failure mirrors EnsurePermissionResult — useful so the AppShell
 *  banner can word itself precisely. */
export type StartVaultSyncResult =
  | { started: true }
  | { started: false; reason: "no_handle" | "denied" | "needs_gesture" }
  | { started: false; reason: "error"; error: Error };

/**
 * Try to bring up the sync engine using the saved handle. Used in
 * two places:
 *   - App boot, with requestIfPrompt: false (no gesture available
 *     yet — if the browser needs a prompt we surface a reconnect
 *     banner instead).
 *   - "Reconnect" button click, with requestIfPrompt: true (we're
 *     inside a user gesture so requestPermission is safe to call).
 *
 * If an engine is already active, this is a no-op success. Callers
 * can blindly call on every boot — the singleton guards.
 */
export async function tryStartVaultSync(opts: {
  requestIfPrompt: boolean;
}): Promise<StartVaultSyncResult> {
  if (activeEngine) return { started: true };
  let permission: EnsurePermissionResult;
  try {
    permission = await ensureVaultPermission({
      requestIfPrompt: opts.requestIfPrompt,
    });
  } catch (err) {
    return {
      started: false,
      reason: "error",
      error: err instanceof Error ? err : new Error(String(err)),
    };
  }
  if (!permission.granted) {
    return { started: false, reason: permission.reason };
  }
  return startVaultSyncWithHandle(permission.handle);
}

/** Bring up the engine against a known-granted handle. Used by the
 *  panel right after connectVaultFolder() resolves (no need to
 *  re-query permission — the picker handed us a granted handle). */
export async function startVaultSyncWithHandle(
  handle: VaultDirectoryHandle,
): Promise<StartVaultSyncResult> {
  if (activeEngine) return { started: true };
  try {
    const engine = new VaultSyncEngine(handle, liveSources());
    setVaultSyncEngine(engine);
    // Fire-and-forget the start() — the engine pushes status updates
    // through onStatusChange so the UI sees progress without us
    // awaiting here. Awaiting would mean the panel's "Connect" button
    // stays in its loading state until the initial full sync
    // finishes, which on a large vault could be many seconds.
    void engine.start().catch(() => {
      /* errors land on the status badge via setStatusError */
    });
    return { started: true };
  } catch (err) {
    return {
      started: false,
      reason: "error",
      error: err instanceof Error ? err : new Error(String(err)),
    };
  }
}

/** Stop the active engine, tear down its subscriptions, and clear
 *  the saved handle. The on-disk folder is LEFT IN PLACE — disconnect
 *  is a sync-stops semantic, not a data-deletion semantic. */
export async function disconnectVaultSync(): Promise<void> {
  const engine = activeEngine;
  if (engine) await engine.stop();
  setVaultSyncEngine(null);
  await clearVaultHandle();
}
