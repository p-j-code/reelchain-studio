// apps/web/src/lib/vault/restoreWithEnginePause.ts
//
// v0.38 Phase 9 (M11) — Pause the vault sync engine around a restore.
//
// The auto-recovery banner restores pieces by calling upsertPiece,
// which writes into usePieceStore. If the sync engine is running it
// is subscribed to that store (subscribePieces), so every upsert would
// queue an FSA write against the SAME vault folder the restore is
// concurrently reading from. That's a read/write race on one folder
// handle (redundant writes, GC/manifest churn mid-restore, and on some
// browsers contention on the underlying file handles).
//
// The fix is structural: stop the engine for the duration of the
// restore — engine.stop() tears down its store subscriptions, so
// usePieceStore.setState during restore no longer triggers queuePiece —
// then start it again in a finally. The fresh start() runs syncAll(),
// which sees the full restored piece set in the store and mirrors it to
// disk correctly, in one pass, with no concurrent reads in flight.
//
// Extracted as a standalone pure function (rather than inlined in the
// React component) so the concurrency smoke can exercise the
// stop-before / start-in-finally ordering without mounting React.

/** Minimal engine surface this helper drives. Matches VaultSyncEngine's
 *  public stop()/start() — start() may return void or a Promise; we
 *  don't await it (see below). */
export interface PausableSyncEngine {
  stop: () => Promise<void>;
  start: () => void | Promise<void>;
}

/**
 * Run `doRestore` with the sync engine paused.
 *
 * Order of operations:
 *   1. `await engine.stop()` — fully tear down subscriptions BEFORE the
 *      restore touches the store, so no write is queued mid-restore.
 *   2. `await doRestore()` — the actual restore; its result is returned.
 *   3. `finally`: re-`start()` the engine, fire-and-forget. We do NOT
 *      await start() — its initial syncAll() can take many seconds on a
 *      large vault, and the caller (UI) shouldn't block on it. Errors
 *      from start() surface on the engine's own status badge via
 *      setStatusError, so we swallow the rejection here. This mirrors
 *      startVaultSyncWithHandle's `void engine.start().catch(...)`.
 *
 * When `engine` is null (no active sync engine — the race cannot occur),
 * `doRestore` simply runs as-is with no stop/start bracketing.
 *
 * The restore's own error (or success) always propagates to the caller;
 * the finally only ever affects engine lifecycle, never the result.
 */
export async function restoreWithEnginePause<T>(
  engine: PausableSyncEngine | null,
  doRestore: () => Promise<T>,
): Promise<T> {
  if (engine) await engine.stop();
  try {
    return await doRestore();
  } finally {
    if (engine) {
      // Fire-and-forget; resolve through Promise.resolve so a sync
      // start() that throws is captured by the .catch instead of
      // escaping past the finally.
      void Promise.resolve()
        .then(() => engine.start())
        .catch(() => {
          /* errors land on the status badge via setStatusError */
        });
    }
  }
}
