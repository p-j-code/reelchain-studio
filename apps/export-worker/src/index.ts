// apps/export-worker/src/index.ts
//
// HTTP API for the export worker. Three responsibilities:
//
//   1. `POST /jobs`           — enqueue an export job
//   2. `GET  /jobs/:id`       — poll job status / progress
//   3. `GET  /jobs/:id/output`— stream the rendered MP4
//
// Plus an internal endpoint Playwright navigates to:
//
//   4. `GET /stage/:jobId/...`— serves the per-job baked HTML so the
//      headless browser has something to load. Internal-only; only
//      this worker's Playwright instance hits it.
//
// Auth (phase-5, D2): a shared-secret header (X-Reelchain-Worker-Secret)
// gates all job routes. Set REELCHAIN_WORKER_SECRET in any deployment.
// /healthz (liveness) and /stage/:jobId/* (Playwright internal, can't
// carry credentials) are exempt. When the secret is unset, requests are
// rejected by default; set REELCHAIN_WORKER_ALLOW_NO_AUTH=1 only for local
// dev. The worker is safe for internal-network deployment with the secret
// set.

import Fastify from "fastify";
import fastifyCors from "@fastify/cors";
import fastifyMultipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { config } from "./config.js";
import {
  exportQueue,
  startWorker,
  jobWorkDir,
  abortActiveJob,
  abortAllActive,
  reapOrphanedActiveJobs,
} from "./queue.js";
import type { ExportJob, InternalExportJob } from "./types.js";
import {
  assertJobIdSafe,
  assertMasterVideoUrlSafe,
  assertSfxManifestSafe,
  isWorkerSecretValid,
} from "./validation.js";

async function main() {
  await fsp.mkdir(config.workRoot, { recursive: true });
  await fsp.mkdir(config.outputDir, { recursive: true });

  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL ?? "info" },
    // Stage HTML can be large (full baked reel). Allow 25 MB.
    bodyLimit: 25 * 1024 * 1024,
  });

  // ── CORS ─────────────────────────────────────────────────────────
  // Required for the browser at localhost:5317 to POST to the worker
  // at localhost:8080. Without this, the preflight OPTIONS request
  // fails and the actual POST is blocked. See config.corsOrigin for
  // production lock-down.
  const corsOrigin =
    config.corsOrigin === "*"
      ? true
      : config.corsOrigin.split(",").map((s) => s.trim()).filter(Boolean);
  await app.register(fastifyCors, {
    origin: corsOrigin,
    methods: ["GET", "POST", "DELETE", "OPTIONS"],
    // x-reelchain-worker-secret must be allowed or the browser preflight
    // OPTIONS rejects the custom auth header and never sends the real request.
    allowedHeaders: ["content-type", "x-reelchain-worker-secret"],
    // Streamed downloads benefit from this so the browser exposes the
    // content-length header to our progress UI.
    exposedHeaders: ["content-length", "content-disposition"],
  });

  // ── Multipart (for master-video + asset uploads on POST /jobs) ───
  // Without this, the multipart parser isn't attached and req.parts()
  // throws. The original v0.31.0-phase4 config allowed exactly 1 file
  // (masterVideo); v0.31.0-q-preview-anim-phase4-fix-assets-and-
  // captions raises this to 64 so each pane image / video can travel
  // as its own `asset` part alongside `payload` (JSON) and
  // `masterVideo`. 64 is a generous ceiling — a typical reel has 4–8
  // scenes × 3 slots = ≤24 panes — but bounded enough that a buggy
  // client can't exhaust the worker by uploading thousands of tiny
  // files.
  //
  // v0.36-phase-B10.3 — fileSize bumped 500 MB → 2 GB. Prem reported
  // a 470 MB master.mp4 (long-form reel) producing "stuck on frame 1
  // + no audio" exports — symptoms of a truncated upload. The
  // 500 MB ceiling was tight enough that real-world phone masters
  // bumped against it. 2 GB comfortably handles ~20-min 1080p30
  // masters at typical phone-capture bitrates. Per-process RAM
  // impact is bounded because the per-route handler now streams
  // the master to disk (see POST /jobs handler) rather than
  // buffering via toBuffer() — that's the other half of this fix.
  await app.register(fastifyMultipart, {
    limits: {
      fileSize: 2 * 1024 * 1024 * 1024, // 2 GB per file
      files: 64,
      fields: 16,
    },
  });

  // ── Stage HTML serving (internal) ────────────────────────────────
  //
  // Per-job working dirs live at `${workRoot}/<jobId>/stage/`. The
  // stage HTML at `index.html` and every asset alongside it
  // (`master.mp4`, the pane image / clip files staged under
  // `./assets/`, etc.) must be reachable at flat URLs like
  // `/stage/<jobId>/<asset>` so that the relative `src=` / `href=`
  // attributes in the baked HTML — which know nothing about the
  // on-disk `stage/` subdirectory — resolve correctly when Playwright
  // loads the page.
  //
  // v0.31.0-q-preview-anim-phase4-fix-stage-routing:
  //   The previous routing used `fastify-static` with
  //   `root: config.workRoot, prefix: "/stage/"` plus a bespoke
  //   handler for `index.html` only. That worked for the HTML but
  //   left every OTHER stage asset (in particular `master.mp4`,
  //   which `exportReel.ts` writes into `${workDir}/stage/`) mapped
  //   to the WRONG on-disk path: a request for
  //   `/stage/<jobId>/master.mp4` hit fastify-static and was looked
  //   up at `${workRoot}/<jobId>/master.mp4` (missing the `stage/`
  //   subdir) → 404. The headless browser's `<video id="master">`
  //   never loaded, master.duration stayed NaN, the canonical
  //   player script never advanced past scene 1 of the activation
  //   loop, and every captured frame came out fully black even
  //   though audio (read by ffmpeg directly from the local file
  //   path, not over HTTP) muxed correctly. That was the
  //   "audio-only, all-black video" symptom.
  //
  //   This replacement registers fastify-static with `serve: false`
  //   so we only get its `reply.sendFile()` decoration (which still
  //   does path-traversal protection), and routes the entire
  //   `/stage/:jobId/*` namespace through a catch-all that maps
  //   correctly to `${jobWorkDir(jobId)}/stage/<rest>`. `index.html`
  //   no longer needs a special case — it falls out of the same
  //   rule with `rest = "index.html"`.
  await app.register(fastifyStatic, {
    root: config.workRoot,
    serve: false,
    decorateReply: true,
  });

  // ── Auth hook (D2) ───────────────────────────────────────────────
  // Shared-secret auth for all job routes. Playwright's internal
  // /stage/:jobId/* calls and /healthz are excluded — they either can't
  // carry credentials or must be reachable by the infra layer without them.
  //
  // Startup: log auth mode once so the operator knows the configuration.
  if (!config.workerSecret && config.workerAllowNoAuth) {
    // eslint-disable-next-line no-console
    console.warn(
      "[SECURITY] export-worker running WITHOUT authentication. " +
        "Set REELCHAIN_WORKER_SECRET before exposing this worker to the network. " +
        "REELCHAIN_WORKER_ALLOW_NO_AUTH=1 must NOT be set in production.",
    );
  } else if (!config.workerSecret) {
    // eslint-disable-next-line no-console
    console.warn(
      "[SECURITY] REELCHAIN_WORKER_SECRET is not set. " +
        "All job requests will be rejected (401). " +
        "Set REELCHAIN_WORKER_SECRET or set REELCHAIN_WORKER_ALLOW_NO_AUTH=1 for local dev.",
    );
  }

  app.addHook("onRequest", async (req, reply) => {
    const url = req.url;
    // Playwright internal route — no auth possible (browser doesn't carry the secret).
    if (url.startsWith("/stage/")) return;
    // Liveness probe — must be auth-free for infra health checks.
    if (url === "/healthz") return;

    // Dev bypass: secret unset and explicit opt-out flag set.
    if (!config.workerSecret && config.workerAllowNoAuth) return;

    const provided = req.headers["x-reelchain-worker-secret"] as
      | string
      | undefined;
    if (!isWorkerSecretValid(provided, config.workerSecret)) {
      return reply.code(401).send({
        error: "Unauthorized: missing or invalid X-Reelchain-Worker-Secret",
      });
    }
  });

  app.get<{ Params: { jobId: string; "*": string } }>(
    "/stage/:jobId/*",
    async (req, reply) => {
      const { jobId } = req.params;
      // M4: reject any jobId that could build a path outside workRoot.
      // BullMQ ids are numeric ("1", "2", …) and always pass this check.
      // This route is intentionally auth-exempt (Playwright can't carry
      // the secret), so the jobId guard is the only edge defense here.
      try {
        assertJobIdSafe(jobId);
      } catch {
        return reply.code(400).send({ error: "invalid job id" });
      }
      // Empty `*` (i.e. URL ends in `/stage/<jobId>/`) → serve
      // index.html. Anything else → serve that asset relative to
      // the per-job stage dir.
      const rest = req.params["*"] || "index.html";
      const jobStageDir = path.join(jobWorkDir(jobId), "stage");
      const filePath = path.join(jobStageDir, rest);
      if (!fs.existsSync(filePath)) {
        return reply.code(404).send({ error: "stage asset not found" });
      }
      return reply.sendFile(rest, jobStageDir);
    },
  );

  // ── Job API ──────────────────────────────────────────────────────
  // POST /jobs accepts either application/json (no master audio, no
  // pane assets) OR multipart/form-data (with `masterVideo`, any
  // number of `asset` parts, and a JSON `payload` field). The browser
  // can't ship blob: URLs to a server, and the worker can't fetch
  // blob: URLs from the page — so for any reel that should have audio
  // or pane images / videos, the client uploads the actual file bytes.
  //
  // Multipart contract (v0.31.0-q-preview-anim-phase4-fix-assets-and-
  // captions):
  //
  //   - `payload`   : JSON string of the ExportJob (required)
  //   - `masterVideo` : the master video file (optional, but needed
  //                     for audio + master `<video>` rendering)
  //   - `asset`     : zero or more pane asset files; their order
  //                   matches `payload.assetManifest[*].uploadIndex`,
  //                   which tells the worker where each one is
  //                   staged on disk.
  app.post("/jobs", async (req, reply) => {
    let payload: ExportJob;
    let masterPath: string | null = null;
    const assetUploadPaths: string[] = [];
    let uploadDir: string | null = null;

    try {
    const contentType = req.headers["content-type"] || "";
    if (contentType.includes("multipart/form-data")) {
      // Parse multipart parts in order. The multipart plugin streams
      // files to disk under config.workRoot to avoid loading them
      // into memory. We don't trust the order in which the client
      // serialised the parts — `payload` may come before or after
      // `masterVideo` and the `asset` files. We collect them first,
      // then process.
      // v0.36-phase-B10.3 — per-route fileSize bumped to 2 GB to
      // match the global register above. Without bumping BOTH, the
      // tighter of the two wins, and the master upload silently
      // truncates at the lower bound.
      const parts = req.parts({
        limits: { fileSize: 2 * 1024 * 1024 * 1024, files: 64, fields: 16 },
      });
      let payloadStr: string | null = null;
      const tmpDir = path.join(
        config.workRoot,
        `upload-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      );
      await fsp.mkdir(tmpDir, { recursive: true });
      uploadDir = tmpDir;

      let assetCounter = 0;
      let masterTruncated = false;
      for await (const part of parts) {
        if (part.type === "file" && part.fieldname === "masterVideo") {
          const ext =
            part.filename && part.filename.includes(".")
              ? part.filename.slice(part.filename.lastIndexOf("."))
              : ".mp4";
          masterPath = path.join(tmpDir, `master${ext}`);

          // v0.36-phase-B10.3 — Stream the master upload to disk
          // instead of buffering via part.toBuffer().
          //
          // Pre-B10.3: `await fsp.writeFile(masterPath, await
          // part.toBuffer())`. Two failure modes for large masters:
          //
          // (a) toBuffer() allocates a single Buffer the size of the
          //     full upload. For Prem's 470 MB master that's 470 MB
          //     of RAM during the request. On Mac with 16+ GB this
          //     just works; on a small NAS (8 GB total, HDD swap) it
          //     causes GC pressure and may swap.
          //
          // (b) When the upload exceeds the multipart `fileSize`
          //     limit, behaviour depends on @fastify/multipart
          //     version: recent versions throw with
          //     RequestFileTooLargeError (visible 413); older
          //     versions and some configurations silently truncate
          //     the stream and resolve toBuffer() with the partial
          //     buffer. The silent-truncate case produces a corrupt
          //     master.mp4 on disk that ffmpeg decodes for the
          //     first I-frame, then exits. Result: pre-extract
          //     produces 1 JPEG, frameIdx clamps to 0 for every
          //     frame, audio extract fails on the same corrupt
          //     file. Both of Prem's reported B10.2 symptoms
          //     ("stuck at frame 1" + "no audio") trace back here.
          //
          // The fix: pipe `part.file` (the underlying multipart
          // readable stream) directly to a write stream. RAM
          // footprint is bounded by Node's default highWaterMark
          // (~64 KB) regardless of upload size. fastify-multipart
          // sets `part.file.truncated` to true if the limit was
          // hit; we detect it post-pipeline and short-circuit with
          // a 413 instead of letting a half-written master.mp4
          // propagate into the export job.
          await pipeline(part.file, fs.createWriteStream(masterPath));
          if (part.file.truncated) {
            masterTruncated = true;
          }
        } else if (part.type === "file" && part.fieldname === "asset") {
          // Asset extension is preserved from the upload filename so
          // ffmpeg / Chrome can pick the right codec on read. The
          // assetManifest in the payload is responsible for matching
          // this upload-order index back to a stage path.
          //
          // Assets remain on the toBuffer() path — typical reel
          // assets are well under 10 MB each (a single 1080p image
          // or a short clip), so the RAM cost is bounded and the
          // truncation risk is negligible. If a future Reelchain
          // feature ships multi-hundred-MB asset videos, this branch
          // wants the same streaming treatment.
          const idx = assetCounter++;
          const ext =
            part.filename && part.filename.includes(".")
              ? part.filename.slice(part.filename.lastIndexOf("."))
              : ".bin";
          const assetPath = path.join(tmpDir, `asset-${idx}${ext}`);
          await fsp.writeFile(assetPath, await part.toBuffer());
          assetUploadPaths[idx] = assetPath;
        } else if (part.type === "field" && part.fieldname === "payload") {
          payloadStr = String(part.value);
        }
      }

      if (masterTruncated) {
        return reply.code(413).send({
          error:
            "masterVideo upload was truncated at the multipart fileSize limit. " +
            "The worker rejects truncated uploads because they produce " +
            "single-frame exports with no audio. Increase the worker's " +
            "multipart fileSize limit OR transcode the master to a smaller " +
            "file before upload (e.g. ffmpeg -i in.mp4 -c:v libx264 -crf 23 " +
            "-c:a aac out.mp4).",
        });
      }

      if (!payloadStr) {
        return reply.code(400).send({ error: "multipart missing `payload` field" });
      }
      try {
        payload = JSON.parse(payloadStr) as ExportJob;
      } catch {
        return reply.code(400).send({ error: "`payload` is not valid JSON" });
      }
    } else {
      const body = req.body;
      if (!body || typeof body !== "object") {
        return reply.code(400).send({ error: "JSON body required" });
      }
      payload = body as ExportJob;
    }

    if (!payload.reelId || typeof payload.reelId !== "string") {
      return reply.code(400).send({ error: "reelId required" });
    }
    if (!payload.stageHtml || typeof payload.stageHtml !== "string") {
      return reply.code(400).send({ error: "stageHtml required" });
    }
    if (typeof payload.durationSec !== "number" || payload.durationSec <= 0) {
      return reply.code(400).send({ error: "durationSec required and > 0" });
    }

    // If an uploaded master video file came in, override masterVideoUrl
    // to point at the local file path. The worker's mux step doesn't
    // care whether it's a URL or a path — ffmpeg accepts both.
    if (masterPath) {
      payload.masterVideoUrl = masterPath;
    }

    // M3: validate masterVideoUrl before it can flow into ffmpeg -i.
    // If masterPath was set (multipart upload), masterVideoUrl is already a
    // local workRoot path and will pass this check. For JSON-body requests
    // or multipart without a masterVideo file, the URL must be null or
    // in the explicit allowlist. Checked AFTER the masterPath override so
    // we validate the final value that mux.ts will hand to ffmpeg.
    if (payload.masterVideoUrl != null) {
      try {
        assertMasterVideoUrlSafe(
          payload.masterVideoUrl,
          config.workRoot,
          config.masterVideoAllowedOrigins,
        );
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }

    // v0.38-phase-6 (req #33, part 2): validate the SFX manifest before
    // any staged path can flow into ffmpeg -i during the mux amix pass.
    // assertSfxManifestSafe now returns the filtered manifest — security
    // violations (traversal, non-finite startSec/gainDb) still throw a 400;
    // business range violations (finite startSec outside [0, durationSec])
    // are dropped with a soft warning so a stale event from reel re-fit
    // doesn't block the entire export.
    let sfxManifest: typeof payload.sfxManifest;
    try {
      sfxManifest = assertSfxManifestSafe(
        payload.sfxManifest ?? [],
        config.workRoot,
        payload.durationSec,
      );
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }

    // Attach the asset upload paths to the payload so the worker
    // knows where each manifest entry's bytes live. We index by
    // upload position; mismatches (assetManifest entry pointing at
    // an upload that wasn't sent, or vice versa) are validated and
    // logged in exportReel.ts.
    //
    // Construct the in-process InternalExportJob shape here at the
    // wire/worker boundary: ExportJob is the documented client
    // contract, InternalExportJob is what flows through BullMQ.
    // assetUploadPaths is omitted entirely (not just empty) when no
    // pane assets were uploaded, to keep the persisted Redis payload
    // minimal for the common no-asset case.
    // sfxManifest overrides payload.sfxManifest with the filtered array
    // (out-of-range entries already removed) so only valid SFX reach BullMQ.
    const internalJob: InternalExportJob = {
      ...payload,
      sfxManifest,
      ...(assetUploadPaths.length > 0 ? { assetUploadPaths } : {}),
      ...(uploadDir ? { uploadDir } : {}),
    };

    // Transfer ownership to the job BEFORE enqueue — the processor's finally
    // block owns cleanup from this point. The handler's finally must not race
    // with the job reading its upload files.
    uploadDir = null;

    const job = await exportQueue.add("export", internalJob);
    return { jobId: job.id };

    } finally {
      // Runs on 413, 400, thrown errors. No-op on success (uploadDir nulled above).
      if (uploadDir !== null) {
        fsp.rm(uploadDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  });

  app.get<{ Params: { id: string } }>("/jobs/:id", async (req, reply) => {
    const job = await exportQueue.getJob(req.params.id);
    if (!job) return reply.code(404).send({ error: "job not found" });
    const state = await job.getState();
    return {
      id: job.id,
      state,
      progress: job.progress,
      attemptsMade: job.attemptsMade,
      returnvalue: job.returnvalue ?? null,
      failedReason: job.failedReason ?? null,
      finishedOn: job.finishedOn ?? null,
    };
  });

  app.get<{ Params: { id: string } }>(
    "/jobs/:id/output",
    async (req, reply) => {
      const job = await exportQueue.getJob(req.params.id);
      if (!job || !job.returnvalue) {
        return reply.code(404).send({ error: "job has no output" });
      }
      const outputPath = job.returnvalue.outputPath;
      if (!fs.existsSync(outputPath)) {
        return reply.code(410).send({ error: "output expired" });
      }
      const stat = await fsp.stat(outputPath);
      return reply
        .type("video/mp4")
        .header("content-length", stat.size)
        .header(
          "content-disposition",
          `attachment; filename="${path.basename(outputPath)}"`,
        )
        .send(fs.createReadStream(outputPath));
    },
  );

  app.get<{ Params: { id: string } }>(
    "/jobs/:id/logs",
    async (req, reply) => {
      const job = await exportQueue.getJob(req.params.id);
      if (!job) return reply.code(404).send({ error: "job not found" });
      const logs = await exportQueue.getJobLogs(req.params.id);
      return { logs };
    },
  );

  // ── Cancel (v0.31.0-q-preview-anim-phase4-fix-cancel-on-unload) ──
  //
  // Two transports for the same operation:
  //
  //   POST   /jobs/:id/cancel  ← used by `navigator.sendBeacon` on
  //                              pagehide (sendBeacon is POST-only,
  //                              fire-and-forget, queued by the browser
  //                              at the OS layer so it survives tab
  //                              death). Always returns 200 if the job
  //                              existed, even if it was already done.
  //
  //   DELETE /jobs/:id         ← REST-correct alias for an explicit
  //                              UI "Cancel" button. Same semantics.
  //
  // Lifecycle:
  //   - waiting/delayed/paused → `job.remove()` → never picked up
  //   - active                 → `abortActiveJob()` signals the
  //                              in-process AbortController; the
  //                              frame loop bails on its next check
  //                              and the job ends as failed with
  //                              "ExportAbortedError"
  //   - completed/failed       → no-op (idempotent)
  const cancelHandler = async (
    req: { params: { id: string } },
    reply: { code: (n: number) => { send: (b: unknown) => unknown } },
  ): Promise<unknown> => {
    const jobId = req.params.id;
    const job = await exportQueue.getJob(jobId);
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
    // BullMQ v5's JobState type omits "paused", but getState-8.lua DOES
    // return "paused" at runtime for jobs sitting in a paused queue. Cast
    // for the comparison so a paused job remains cancellable (removing the
    // branch would silently break cancellation of queued-while-paused jobs).
    if (
      state === "waiting" ||
      state === "delayed" ||
      (state as string) === "paused"
    ) {
      await job.remove();
      return { id: jobId, state, action: "removed" };
    }
    // completed / failed → idempotent no-op
    return { id: jobId, state, action: "noop" };
  };

  app.post<{ Params: { id: string } }>(
    "/jobs/:id/cancel",
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    cancelHandler as any,
  );
  app.delete<{ Params: { id: string } }>(
    "/jobs/:id",
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    cancelHandler as any,
  );

  app.get("/healthz", async () => ({ ok: true }));

  // ── Reap orphans from a previous crash ───────────────────────────
  // MUST run before startWorker() — otherwise a job that this fresh
  // process is about to pick up would briefly be in `active` and get
  // misclassified as an orphan.
  //
  // Orphan = a job left in BullMQ's `active` state by a previous
  // worker process that didn't get to clean up (SIGKILL, OOM, power
  // loss, container restart without preStop hook). Without this sweep,
  // either:
  //   (a) BullMQ's stalled-check eventually fails them after the lock
  //       expires (~lockDuration, currently jobTimeoutMs + 30s = ~5.5
  //       min) — slow and the user sees a "stuck" job;
  //   (b) Worse: with attempts > 1, BullMQ retries the job from frame
  //       0 on the new worker. We use attempts:1 so this doesn't bite
  //       us, but the sweep makes the behaviour explicit either way.
  const orphans = await reapOrphanedActiveJobs();
  if (orphans > 0) {
    // eslint-disable-next-line no-console
    console.log(
      `[startup] reaped ${orphans} orphaned active job(s) from a previous run`,
    );
  }

  // ── Start worker + listener ──────────────────────────────────────
  const worker = startWorker();

  // ── Graceful shutdown (v0.31.0-q-preview-anim-phase4-fix-cancel-
  //    on-unload, restart-aborts-all extension) ────────────────────
  //
  // Naive `await worker.close()` waits for active jobs to finish. With
  // a 1488-frame reel at 160 ms/frame, that's ~4 minutes per active
  // job — meaning `Ctrl-C` hangs your shell for minutes. Worse, if you
  // get impatient and double-Ctrl-C, the process is SIGKILL'd and the
  // active job's lock leaks, becoming an orphan on next startup.
  //
  // The fix:
  //   1. Pause the worker so no further jobs get popped off the queue
  //      between our abort and worker.close().
  //   2. Abort every locally-tracked in-flight job. Each frame loop
  //      checks the AbortSignal at the top of every iteration AND the
  //      browser is force-closed by the abort event handler, so each
  //      job ends as `failed` within one frame's worth of latency
  //      (<200 ms typical).
  //   3. worker.close() now resolves quickly because the active set is
  //      empty. Race with a hard timeout so a wedged Chrome can't
  //      block forever.
  //   4. Double-Ctrl-C / second SIGTERM → force-exit immediately, in
  //      case step 3 timed out and we're still stuck somewhere.
  let shutdownStarted = false;
  const shutdown = async (signal: string) => {
    const ids = abortAllActive();
    // eslint-disable-next-line no-console
    console.log(
      `[${signal}] shutting down — aborting ${ids.length} in-flight job(s)` +
        (ids.length > 0 ? `: ${ids.join(", ")}` : ""),
    );

    // Stop accepting new jobs immediately. Without this, a job that
    // finishes (or aborts) during shutdown frees the worker to pick
    // the next one off the queue — defeating the whole point.
    await worker.pause().catch(() => {});

    // Give the aborted frame loops a moment to throw and let BullMQ
    // mark them as failed. Each one should resolve in <1 frame
    // (~150 ms) because the abort handler force-closes Chromium.
    // Scale the grace budget with the number of active jobs but cap
    // at 5s — anything slower means something is wedged.
    const SHUTDOWN_GRACE_MS = Math.min(ids.length * 500 + 1000, 5000);
    await Promise.race([
      worker.close(),
      new Promise((r) => setTimeout(r, SHUTDOWN_GRACE_MS)),
    ]);

    await app.close().catch(() => {});
    // eslint-disable-next-line no-console
    console.log(`[${signal}] shutdown complete`);
    process.exit(0);
  };

  const handleSignal = (signal: string) => {
    if (shutdownStarted) {
      // eslint-disable-next-line no-console
      console.log(`[${signal}] received again — force-exiting`);
      process.exit(130);
    }
    shutdownStarted = true;
    shutdown(signal).catch((err) => {
      // eslint-disable-next-line no-console
      console.error(`[${signal}] shutdown error:`, err);
      process.exit(1);
    });
  };
  process.on("SIGTERM", () => handleSignal("SIGTERM"));
  process.on("SIGINT", () => handleSignal("SIGINT"));

  await app.listen({ host: "0.0.0.0", port: config.port });
  // eslint-disable-next-line no-console
  console.log(
    `export-worker listening on :${config.port} (concurrency=${config.concurrency}, redis=${config.redisUrl})`,
  );
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error("fatal:", err);
  process.exit(1);
});
