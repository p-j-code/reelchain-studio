// apps/export-worker/src/spawn.ts
//
// Shared kill-on-timeout + kill-on-abort for ffmpeg/ffprobe spawns.
// Wire this to every child process that can run for minutes; without
// it, a cancelled or hung job's ffmpeg keeps running after the BullMQ
// job mark is removed, filling the disk and hogging CPU.

import type { ChildProcess } from "node:child_process";

/**
 * Register a SIGKILL timer and an AbortSignal listener on an already-spawned
 * child process. The kill is idempotent — fires at most once even if both
 * timeout and signal trigger at the same moment. Cleans up both handles when
 * the child closes so nothing leaks.
 *
 * Call IMMEDIATELY after `spawn(...)`, before attaching any data listeners.
 */
export function withKillOnAbort(
  child: ChildProcess,
  opts: {
    /** Wall-clock ms after which the child is SIGKILL'd regardless of state. */
    timeoutMs: number;
    /** When already-aborted or when fired later, SIGKILL the child. Optional. */
    signal?: AbortSignal;
  },
): void {
  let killed = false;
  const kill = () => {
    if (killed) return;
    killed = true;
    try {
      child.kill("SIGKILL");
    } catch {
      // Process already exited — normal race, ignore.
    }
  };

  const timer = setTimeout(kill, opts.timeoutMs);

  const onAbort = () => kill();
  if (opts.signal) {
    if (opts.signal.aborted) {
      kill(); // Already fired before we got here.
    } else {
      opts.signal.addEventListener("abort", onAbort, { once: true });
    }
  }

  child.on("close", () => {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  });
}
