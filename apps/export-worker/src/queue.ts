// apps/export-worker/src/queue.ts
//
// BullMQ queue + worker plumbing. The HTTP server (index.ts) enqueues
// jobs; this file processes them. Standard BullMQ producer/consumer split.

import { Queue, Worker, type Job } from "bullmq";
import IORedis from "ioredis";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { exportReel } from "./exportReel.js";
import type { ExportResult, InternalExportJob } from "./types.js";

export const QUEUE_NAME = "reelchain-export";

// BullMQ requires `maxRetriesPerRequest: null` on the connection it uses
// for blocking operations (BRPOPLPUSH). Use a single shared connection.
export const connection = new IORedis(config.redisUrl, {
  maxRetriesPerRequest: null,
});

export const exportQueue = new Queue<InternalExportJob, ExportResult>(QUEUE_NAME, {
  connection,
  defaultJobOptions: {
    attempts: 1, // export is expensive; don't auto-retry. Client can resubmit.
    removeOnComplete: { age: 24 * 3600, count: 1000 },
    removeOnFail: { age: 7 * 24 * 3600 },
  },
});

/** Per-job working directory. Lives under `workRoot/<jobId>/` and is
 *  served by the HTTP server as `/stage/<jobId>/...` so Playwright can
 *  load `index.html` from there. */
export function jobWorkDir(jobId: string): string {
  // Defense-in-depth (M4): assertJobIdSafe should have been called by the
  // route handler first; this throw prevents a bypass if a new code path
  // is added later that calls jobWorkDir without a prior route-level check.
  if (!/^[A-Za-z0-9_-]+$/.test(jobId)) {
    throw new Error(`jobWorkDir: invalid jobId ${JSON.stringify(jobId)}`);
  }
  return path.join(config.workRoot, jobId);
}

// ── Cancel-on-unload plumbing (v0.31.0-q-preview-anim-phase4-fix-
// cancel-on-unload) ─────────────────────────────────────────────────
//
// BullMQ jobs are fully detached from the HTTP client that submitted
// them — once a job is `active`, the only way to make the worker stop
// is to signal it from inside the same process. We keep an in-memory
// map of jobId → AbortController, populated the instant a job becomes
// active and cleared in the processor's `finally` block. The HTTP
// route `POST /jobs/:id/cancel` looks up the controller here and
// calls `.abort()` to wake up the frame loop inside exportReel.
//
// In-memory is fine because BullMQ already routes a given jobId to a
// single worker process. If you scale to N worker pods, each pod only
// holds controllers for the jobs it's actively running, and a cancel
// request that lands on the wrong pod will see `state: "active"` but
// no local controller → falls through to action: "active-untracked".
// In that case the cancel just becomes a no-op (next iteration's
// abort-check still happens locally on the owning pod once you wire
// pub/sub for cross-pod cancels). For the single-worker setup that
// ships today, this is sufficient.
const activeJobAborts = new Map<string, AbortController>();

/** Abort an in-flight job by id. Returns true if a controller was
 *  found and signalled, false if the id isn't currently active in this
 *  worker process (job may have already finished, never started, or be
 *  running on a different pod). */
export function abortActiveJob(jobId: string): boolean {
  const ac = activeJobAborts.get(jobId);
  if (!ac) return false;
  ac.abort();
  return true;
}

/** Snapshot of every jobId currently being processed by THIS worker
 *  process. Used by the shutdown handler to abort everything in
 *  flight before calling `worker.close()`. */
export function listLocallyActiveJobIds(): string[] {
  return Array.from(activeJobAborts.keys());
}

/** Fire `.abort()` on every locally-tracked AbortController. Returns
 *  the list of ids that were signalled. Idempotent — re-aborting an
 *  already-aborted controller is a no-op. Used during graceful
 *  shutdown so we don't block on `worker.close()` waiting for the
 *  current frame loops to finish naturally (which can be minutes for
 *  a long reel). */
export function abortAllActive(): string[] {
  const ids = listLocallyActiveJobIds();
  for (const id of ids) {
    const ac = activeJobAborts.get(id);
    if (ac && !ac.signal.aborted) ac.abort();
  }
  return ids;
}

/** On worker startup, remove any jobs that BullMQ still has in
 *  `active` state from a previous run. These are orphans: the previous
 *  process either crashed (SIGKILL, OOM, power loss) or was force-
 *  killed before it could mark them as failed, so the lock is still
 *  held in Redis from a worker that no longer exists.
 *
 *  Without this, BullMQ's stalled-check eventually catches them (after
 *  `lockDuration`, ~5+ minutes by default), but in the meantime the
 *  new worker might pick the same job up and start re-rendering from
 *  frame 0 — which is exactly the "why is it still going" symptom we
 *  fixed via remote cancel, just in a different shape.
 *
 *  We use `attempts: 1` in the queue config (see line 25), so retrying
 *  isn't the right behaviour anyway. Removing the job is cleaner: the
 *  client polling sees 404 and surfaces a normal "job not found" UI,
 *  and re-submission is one click away.
 *
 *  MUST be called before `startWorker()` — otherwise a fresh `active`
 *  job started by the new process would be incorrectly classified as
 *  an orphan and removed mid-render.
 *
 *  Returns the number of orphans reaped (for logging). */
export async function reapOrphanedActiveJobs(): Promise<number> {
  const orphans = await exportQueue.getJobs(["active"]);
  let removed = 0;
  for (const job of orphans) {
    try {
      await job.remove();
      removed++;
    } catch {
      // The job may have moved out of active between the listing and
      // the remove call (BullMQ's stalled-check raced us). Either way,
      // it's no longer our problem.
    }
  }
  return removed;
}

export function startWorker(): Worker<InternalExportJob, ExportResult> {
  const worker = new Worker<InternalExportJob, ExportResult>(
    QUEUE_NAME,
    async (job: Job<InternalExportJob, ExportResult>) => {
      const jobId = String(job.id);
      const workDir = jobWorkDir(jobId);
      await fs.mkdir(workDir, { recursive: true });

      const log = (msg: string) => {
        const line = `[${jobId}] ${msg}`;
        // eslint-disable-next-line no-console
        console.log(line);
        job.log(msg).catch(() => {});
      };

      // Register an AbortController for this job so the HTTP cancel
      // route (POST /jobs/:id/cancel → abortActiveJob) can wake up the
      // frame loop inside exportReel. Always cleared in `finally` so a
      // re-enqueued id (after BullMQ TTL purge) gets a fresh controller.
      const abortController = new AbortController();
      activeJobAborts.set(jobId, abortController);

      try {
        const result = await exportReel(job.data, {
          workDir,
          log,
          onProgress: (pct) => job.updateProgress(Math.round(pct * 100)),
          abortSignal: abortController.signal,
        });
        return result;
      } catch (err) {
        log(`FAILED: ${(err as Error).stack ?? (err as Error).message}`);
        throw err;
      } finally {
        activeJobAborts.delete(jobId);
        // Always clean up workDir — failed and aborted jobs must not leave dirs behind.
        await fs
          .rm(workDir, { recursive: true, force: true })
          .catch((e) => log(`workdir cleanup failed: ${(e as Error).message}`));
        // Clean up upload landing dir if the job owns one.
        const ud = (job.data as InternalExportJob).uploadDir;
        if (ud) {
          await fs
            .rm(ud, { recursive: true, force: true })
            .catch((e) => log(`uploaddir cleanup failed: ${(e as Error).message}`));
        }
      }
    },
    {
      connection,
      concurrency: config.concurrency,
      lockDuration: config.jobTimeoutMs + 30_000, // BullMQ kills the job lock if not refreshed
    },
  );

  worker.on("completed", (job, result) => {
    // eslint-disable-next-line no-console
    console.log(
      `[worker] completed ${job.id}: ${result.outputPath} ` +
        `(${(result.bytes / 1024 / 1024).toFixed(1)} MB, ` +
        `capture ${(result.captureMs / 1000).toFixed(1)}s, ` +
        `mux ${(result.muxMs / 1000).toFixed(1)}s)`,
    );
  });
  worker.on("failed", (job, err) => {
    // eslint-disable-next-line no-console
    console.error(`[worker] failed ${job?.id}: ${err.message}`);
  });

  return worker;
}
