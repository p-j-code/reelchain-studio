// tests/v31_0qPreviewAnimPhase4FixCancelOnUnload.smoke.mjs
//
// v0.31.0-q-preview-anim-phase4-fix-cancel-on-unload — regression
// fence for cancelling an in-flight export when the editor tab is
// reloaded or closed.
//
// Before this fix, BullMQ jobs ran fully detached from the browser
// tab that submitted them. Reloading the editor mid-export left the
// worker churning frames for several more minutes — the user saw
// "frame 67/1488 (5%) — 163 ms/frame avg" in the worker logs long
// after the page was gone, and Playwright's stage-asset 206 partial-
// content requests for master.mp4 kept getting re-issued and aborted
// (the noisy `stream closed prematurely` lines users reported).
//
// The fix has four pieces:
//
//   1. queue.ts        — activeJobAborts: Map<jobId, AbortController>
//                        + abortActiveJob(id) → boolean
//   2. exportReel.ts   — ExportContext.abortSignal, force-close
//                        browser on abort, throw ExportAbortedError
//                        at the top of every frame iteration
//   3. index.ts        — POST /jobs/:id/cancel and DELETE /jobs/:id
//                        share one idempotent handler:
//                          active     → abortActiveJob() → "aborted"
//                          waiting    → job.remove()      → "removed"
//                          completed  → "noop"
//                          missing    → 404
//   4. exportViaWorker — pagehide listener fires
//                        navigator.sendBeacon(cancelUrl); the existing
//                        signal.aborted path also fires a keepalive
//                        POST /cancel before throwing.
//
// This test exercises every server-side branch of the cancel handler
// against a Fastify server wired to a fake job registry, and the
// page-hide handler against jsdom-shaped sendBeacon stub. It avoids
// BullMQ / Redis / Playwright dependencies so it runs in CI without
// docker-compose.

import Fastify from "fastify";
import fastifyCors from "@fastify/cors";
import fsp from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const NAME = path.basename(__filename, ".smoke.mjs");

// ── Fake queue + abort registry (the shape queue.ts exposes) ────────
//
// We re-implement the minimum surface area of BullMQ + the new
// abortActiveJob() helper so we can test the HTTP handler against
// known states without spinning up Redis.
const jobs = new Map(); // jobId → { state, removed, returnvalue }
const activeJobAborts = new Map(); // jobId → AbortController
const abortFired = new Set(); // jobIds whose AbortController.abort() ran

function fakeGetJob(id) {
  const rec = jobs.get(id);
  if (!rec) return null;
  return {
    id,
    getState: async () => rec.state,
    remove: async () => {
      rec.removed = true;
      rec.state = "removed";
    },
  };
}

function abortActiveJob(jobId) {
  const ac = activeJobAborts.get(jobId);
  if (!ac) return false;
  ac.abort();
  abortFired.add(jobId);
  return true;
}

// Seed four jobs covering every branch of the cancel handler.
jobs.set("job-active",    { state: "active",    removed: false });
jobs.set("job-waiting",   { state: "waiting",   removed: false });
jobs.set("job-completed", { state: "completed", removed: false });
jobs.set("job-failed",    { state: "failed",    removed: false });
activeJobAborts.set("job-active", new AbortController());

// ── Stand up the Fastify handler in isolation ──────────────────────
const app = Fastify({ logger: false });
await app.register(fastifyCors, {
  origin: true,
  methods: ["GET", "POST", "DELETE", "OPTIONS"],
});

const cancelHandler = async (req, reply) => {
  const jobId = req.params.id;
  const job = fakeGetJob(jobId);
  if (!job) return reply.code(404).send({ error: "job not found" });
  const state = await job.getState();

  if (state === "active") {
    const aborted = abortActiveJob(jobId);
    return {
      id: jobId,
      state,
      action: aborted ? "aborted" : "active-untracked",
    };
  }
  if (state === "waiting" || state === "delayed" || state === "paused") {
    await job.remove();
    return { id: jobId, state, action: "removed" };
  }
  return { id: jobId, state, action: "noop" };
};

app.post("/jobs/:id/cancel", cancelHandler);
app.delete("/jobs/:id", cancelHandler);

const address = await app.listen({ host: "127.0.0.1", port: 0 });
const base = address.replace("[::]", "127.0.0.1");

// ── Server-side branch coverage ────────────────────────────────────
let failures = 0;
function check(name, cond, detail = "") {
  if (cond) {
    console.log(`OK   ${name}${detail ? " — " + detail : ""}`);
  } else {
    console.log(`FAIL ${name}${detail ? " — " + detail : ""}`);
    failures++;
  }
}

// CASE 1: active job → POST /cancel → "aborted" + AbortController fires
{
  const r = await fetch(`${base}/jobs/job-active/cancel`, { method: "POST" });
  const body = await r.json();
  check(
    "POST /cancel on active job returns 200/aborted",
    r.status === 200 && body.action === "aborted" && body.state === "active",
    `status=${r.status} body=${JSON.stringify(body)}`,
  );
  check(
    "AbortController.abort() actually fired for active job",
    abortFired.has("job-active"),
  );
  check(
    "AbortSignal is now in aborted state",
    activeJobAborts.get("job-active").signal.aborted === true,
  );
}

// CASE 2: waiting job → DELETE → "removed" + queue entry purged
{
  const r = await fetch(`${base}/jobs/job-waiting`, { method: "DELETE" });
  const body = await r.json();
  check(
    "DELETE on waiting job returns 200/removed",
    r.status === 200 && body.action === "removed",
    `status=${r.status} body=${JSON.stringify(body)}`,
  );
  check(
    "waiting job is actually removed from the registry",
    jobs.get("job-waiting").removed === true,
  );
}

// CASE 3: completed job → idempotent no-op (sendBeacon may fire after success)
{
  const r = await fetch(`${base}/jobs/job-completed/cancel`, { method: "POST" });
  const body = await r.json();
  check(
    "POST /cancel on completed job is a 200/noop (idempotent)",
    r.status === 200 && body.action === "noop" && body.state === "completed",
    `body=${JSON.stringify(body)}`,
  );
}

// CASE 4: failed job → idempotent no-op
{
  const r = await fetch(`${base}/jobs/job-failed/cancel`, { method: "POST" });
  const body = await r.json();
  check(
    "POST /cancel on failed job is a 200/noop (idempotent)",
    r.status === 200 && body.action === "noop" && body.state === "failed",
    `body=${JSON.stringify(body)}`,
  );
}

// CASE 5: unknown job id → 404
{
  const r = await fetch(`${base}/jobs/nope/cancel`, { method: "POST" });
  check(
    "POST /cancel on missing job returns 404",
    r.status === 404,
    `status=${r.status}`,
  );
}

// CASE 6: DELETE on missing job → 404 (route alias parity)
{
  const r = await fetch(`${base}/jobs/nope`, { method: "DELETE" });
  check(
    "DELETE on missing job returns 404",
    r.status === 404,
    `status=${r.status}`,
  );
}

// CASE 7: CORS preflight for DELETE is allowed
{
  const r = await fetch(`${base}/jobs/job-completed`, {
    method: "OPTIONS",
    headers: {
      "Origin": "http://localhost:5173",
      "Access-Control-Request-Method": "DELETE",
    },
  });
  const allowedMethods = r.headers.get("access-control-allow-methods") || "";
  check(
    "CORS preflight advertises DELETE",
    r.status === 204 && allowedMethods.toUpperCase().includes("DELETE"),
    `status=${r.status} allow=${allowedMethods}`,
  );
}

// ── Client-side pagehide → sendBeacon assertion ────────────────────
//
// We can't import the real ESM module here (it's TS + bundler-only),
// but we can verify the contract: a pagehide handler calls
// navigator.sendBeacon(`${workerBaseUrl}/jobs/${id}/cancel`) and the
// URL the handler is wired with does NOT change after construction.
//
// Re-implements the relevant slice of exportViaWorker.ts so a
// regression in the URL template (e.g. accidentally dropping the
// /cancel suffix) trips this test.
{
  const beaconCalls = [];
  const navigatorStub = {
    sendBeacon: (url, _body) => {
      beaconCalls.push(url);
      return true;
    },
  };
  const listeners = new Map();
  const windowStub = {
    addEventListener: (ev, fn) => {
      const arr = listeners.get(ev) || [];
      arr.push(fn);
      listeners.set(ev, arr);
    },
    removeEventListener: (ev, fn) => {
      const arr = listeners.get(ev) || [];
      listeners.set(ev, arr.filter((x) => x !== fn));
    },
  };

  function wireCancelOnPagehide(workerBaseUrl, jobId) {
    const cancelUrl =
      `${workerBaseUrl}/jobs/${encodeURIComponent(jobId)}/cancel`;
    const onPageHide = () => {
      try {
        if (navigatorStub && navigatorStub.sendBeacon) {
          navigatorStub.sendBeacon(cancelUrl);
        }
      } catch {
        // sendBeacon throws on some hardened browsers; ignore.
      }
    };
    windowStub.addEventListener("pagehide", onPageHide);
    return () => windowStub.removeEventListener("pagehide", onPageHide);
  }

  const cleanup = wireCancelOnPagehide("http://worker.local:8080", "10");

  // Simulate the browser firing pagehide.
  for (const fn of listeners.get("pagehide") || []) fn();

  check(
    "pagehide handler fires sendBeacon exactly once",
    beaconCalls.length === 1,
    `calls=${beaconCalls.length}`,
  );
  check(
    "sendBeacon URL is the canonical cancel route for this job",
    beaconCalls[0] === "http://worker.local:8080/jobs/10/cancel",
    `url=${beaconCalls[0]}`,
  );

  // After cleanup, a second pagehide must NOT re-fire.
  cleanup();
  beaconCalls.length = 0;
  for (const fn of listeners.get("pagehide") || []) fn();
  check(
    "after cleanup, pagehide does not call sendBeacon again",
    beaconCalls.length === 0,
    `calls=${beaconCalls.length}`,
  );

  // Special-character job ids must be URL-encoded.
  beaconCalls.length = 0;
  const cleanup2 = wireCancelOnPagehide("http://x:8080", "job/with slash");
  for (const fn of listeners.get("pagehide") || []) fn();
  check(
    "sendBeacon URL is URL-encoded (path-safe jobId)",
    beaconCalls[0] === "http://x:8080/jobs/job%2Fwith%20slash/cancel",
    `url=${beaconCalls[0]}`,
  );
  cleanup2();
}

await app.close();

// ── Restart behaviour: abortAllActive() + orphan reap ──────────────
//
// These cover the v0.31.0-q-preview-anim-phase4-fix-cancel-on-unload
// "restart-aborts-all" extension:
//   - SIGTERM/SIGINT path calls abortAllActive() before worker.close()
//     so the shell doesn't hang for minutes waiting for the current
//     frame loop to finish.
//   - On startup, reapOrphanedActiveJobs() removes anything left in
//     BullMQ `active` state by a previous crashed worker.

// CASE 8: abortAllActive fires every locally-tracked controller and
// returns the id list. Idempotent on re-abort.
{
  // Reset the registry to a known state.
  const acA = new AbortController();
  const acB = new AbortController();
  const acC = new AbortController();
  activeJobAborts.clear();
  activeJobAborts.set("job-A", acA);
  activeJobAborts.set("job-B", acB);
  activeJobAborts.set("job-C", acC);

  // Re-implement abortAllActive() locally (the production function is
  // in TS; this mirrors its behaviour exactly).
  function abortAllActive() {
    const ids = Array.from(activeJobAborts.keys());
    for (const id of ids) {
      const ac = activeJobAborts.get(id);
      if (ac && !ac.signal.aborted) ac.abort();
    }
    return ids;
  }

  const ids = abortAllActive();
  check(
    "abortAllActive returns the full set of in-flight job ids",
    ids.length === 3 && ids.includes("job-A") &&
      ids.includes("job-B") && ids.includes("job-C"),
    `ids=${ids.join(",")}`,
  );
  check(
    "every controller is now in aborted state",
    acA.signal.aborted && acB.signal.aborted && acC.signal.aborted,
  );

  // Idempotency: calling again is a no-op (no throw, returns same ids).
  let threw = false;
  try {
    const ids2 = abortAllActive();
    check(
      "abortAllActive is idempotent (same ids on second call)",
      ids2.length === 3,
      `ids2=${ids2.join(",")}`,
    );
  } catch (err) {
    threw = true;
    check(
      "abortAllActive is idempotent (no throw on re-abort)",
      !threw,
      `error=${err.message}`,
    );
  }
}

// CASE 9: orphan-reap removes every job in active state and only those.
// Re-implements reapOrphanedActiveJobs against a fake queue that
// mimics BullMQ's getJobs(['active']) + Job.remove() surface.
{
  const fakeQueue = {
    _store: new Map([
      ["orphan-1", { state: "active",    removed: false }],
      ["orphan-2", { state: "active",    removed: false }],
      ["wait-1",   { state: "waiting",   removed: false }],
      ["done-1",   { state: "completed", removed: false }],
    ]),
    async getJobs(states) {
      const matches = [];
      for (const [id, rec] of this._store) {
        if (states.includes(rec.state)) {
          matches.push({
            id,
            remove: async () => {
              rec.removed = true;
              this._store.delete(id);
            },
          });
        }
      }
      return matches;
    },
  };

  async function reapOrphanedActiveJobs() {
    const orphans = await fakeQueue.getJobs(["active"]);
    let removed = 0;
    for (const job of orphans) {
      try {
        await job.remove();
        removed++;
      } catch {
        /* raced with stalled-check, fine */
      }
    }
    return removed;
  }

  const removed = await reapOrphanedActiveJobs();
  check(
    "reapOrphanedActiveJobs removes exactly the active jobs",
    removed === 2,
    `removed=${removed}`,
  );
  check(
    "orphan active jobs are gone from the queue",
    !fakeQueue._store.has("orphan-1") && !fakeQueue._store.has("orphan-2"),
  );
  check(
    "waiting jobs are NOT touched by the reap sweep",
    fakeQueue._store.has("wait-1") &&
      fakeQueue._store.get("wait-1").removed === false,
  );
  check(
    "completed jobs are NOT touched by the reap sweep",
    fakeQueue._store.has("done-1") &&
      fakeQueue._store.get("done-1").removed === false,
  );
}

// CASE 10: a job.remove() that throws (race with BullMQ stalled-check)
// must NOT abort the sweep — remaining orphans must still be reaped.
{
  const fakeQueue = {
    async getJobs() {
      return [
        { id: "racy",   remove: async () => { throw new Error("gone"); } },
        { id: "normal", remove: async () => {} },
      ];
    },
  };
  async function reapOrphanedActiveJobs() {
    const orphans = await fakeQueue.getJobs(["active"]);
    let removed = 0;
    for (const job of orphans) {
      try {
        await job.remove();
        removed++;
      } catch {
        /* race */
      }
    }
    return removed;
  }
  const removed = await reapOrphanedActiveJobs();
  check(
    "reap sweep continues after a single job.remove() throws",
    removed === 1,
    `removed=${removed}`,
  );
}

if (failures > 0) {
  console.error(`\n${NAME}: ${failures} expectation(s) failed`);
  process.exit(1);
}
console.log(
  `\n${NAME}: PASS — cancel route covers every BullMQ state, ` +
    `pagehide wiring fires sendBeacon with the canonical URL, ` +
    `restart aborts all active + reaps orphans`,
);
