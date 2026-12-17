// apps/export-worker/src/config.ts
//
// All env-driven config in one place. Reasonable defaults for local dev;
// production overrides via docker-compose or your orchestrator.

export const config = {
  /** HTTP port the worker listens on. */
  port: Number(process.env.PORT ?? 8080),

  /** Redis URL used by BullMQ for the job queue. */
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",

  /** Concurrent exports per worker. 1 is safe for 4GB RAM; raise to 2-3
   *  on your hardware after you've measured. Each browser uses ~600-900 MB. */
  concurrency: Number(process.env.CONCURRENCY ?? 1),

  /** Playwright channel. 'chrome' uses installed Chrome with H.264/AAC
   *  decoders (your master video). '' (empty) uses bundled Chromium
   *  which CANNOT decode H.264. Keep 'chrome'. */
  chromeChannel: process.env.CHROME_CHANNEL || "chrome",

  /** Where MP4 outputs are persisted. Mount this volume to keep results
   *  across container restarts. */
  outputDir: process.env.OUTPUT_DIR ?? "/tmp/reelchain-exports",

  /** Workdir root for per-job temp dirs (frames, audio.m4a, stage.html).
   *  Cleared between jobs. */
  workRoot: process.env.WORK_ROOT ?? "/tmp/reelchain-work",

  /** Hard timeout per export in ms. 1200-frame reel at 30 fps with
   *  ~80 ms per frame = 96s pure capture; +mux ~30s. 5 min is safe. */
  jobTimeoutMs: Number(process.env.JOB_TIMEOUT_MS ?? 5 * 60 * 1000),

  /** Public origin where this worker is reachable. Used to build the
   *  served-stage URL Playwright navigates to. Internal-network only. */
  publicOrigin: process.env.PUBLIC_ORIGIN ?? `http://localhost:${process.env.PORT ?? 8080}`,

  /** CORS origins allowed to POST to /jobs. Browsers refuse cross-origin
   *  POSTs from your web app (running on e.g. localhost:5317) to the
   *  worker (8080) without a matching `Access-Control-Allow-Origin`
   *  header. Defaults to "*" for dev because the worker is internal-
   *  network anyway.
   *
   *  In production, set this to your real app origin(s) — comma-separated:
   *    CORS_ORIGIN=https://app.reelchain.com,https://staging.reelchain.com
   *
   *  Use "*" only on networks where the worker isn't publicly reachable.
   *
   *  Default: localhost dev server. Production MUST set CORS_ORIGIN to
   *  the real app origin(s) — comma-separated. */
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5317",

  /** Hard timeout for any single ffmpeg/ffprobe spawn, in ms.
   *  A 2-min 4K master normalize at libx264 typically takes < 5 min.
   *  Default 10 min gives headroom for slow disks without letting a
   *  hung spawn run forever. */
  ffmpegTimeoutMs: Number(process.env.FFMPEG_TIMEOUT_MS ?? 10 * 60 * 1000),

  /** Shared secret required in X-Reelchain-Worker-Secret on all job routes.
   *  Set REELCHAIN_WORKER_SECRET in production. When unset and
   *  REELCHAIN_WORKER_ALLOW_NO_AUTH=1, auth is disabled for local dev.
   *  When unset without the flag, all requests are rejected (fail-safe). */
  workerSecret: process.env.REELCHAIN_WORKER_SECRET ?? "",

  /** Set to "1" to disable auth when REELCHAIN_WORKER_SECRET is not set.
   *  Never set in production. Logged loudly at startup. */
  workerAllowNoAuth: process.env.REELCHAIN_WORKER_ALLOW_NO_AUTH === "1",

  /** Comma-separated HTTP/HTTPS origins permitted as masterVideoUrl values
   *  on JSON-body POST /jobs (external-hosted master audio). Default: empty
   *  (only multipart-uploaded files are accepted for the audio path).
   *  Example: MASTER_VIDEO_ALLOWED_ORIGINS=https://assets.reelchain.com */
  masterVideoAllowedOrigins: (process.env.MASTER_VIDEO_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean) as readonly string[],
} as const;
