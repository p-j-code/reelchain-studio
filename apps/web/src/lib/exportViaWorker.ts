// apps/web/src/lib/exportViaWorker.ts
//
// Client-side dispatcher for the headless export worker. Pairs with
// apps/export-worker. The client:
//
//   1. POSTs the baked reel HTML + reel metadata to /jobs
//   2. Polls /jobs/:id until state === 'completed' or 'failed'
//   3. GETs /jobs/:id/output as the final MP4 blob
//
// This file is intentionally framework-agnostic — just fetch + promises.
// Wire it into AssembleStep behind a feature flag so the old in-app
// export and the new worker export coexist.
//
// Feature flag suggestion: a query string `?exporter=worker` OR a
// localStorage flag `reelchain.exporter=worker`. Default remains the
// in-app deterministicExport path until you've validated parity.

export interface ExportViaWorkerArgs {
  /** Base URL of the export-worker, e.g. "http://worker.local:8080".
   *  When the worker is on the same Docker network as your app, this
   *  is the internal hostname. From a browser it must be reachable. */
  workerBaseUrl: string;

  /** A stable identifier (your piece/reel id) — used in logs and the
   *  output filename. */
  reelId: string;

  /** Total reel duration in seconds. */
  durationSec: number;

  /** Self-contained baked reel HTML. MUST include the export worker
   *  page hook (installExportWorkerHook). Your bakePlayerScript needs
   *  a one-line addition; see apps/export-worker/README.md. */
  stageHtml: string;

  /** URL of the master video for audio extraction. The WORKER fetches
   *  this, so it must be reachable from the worker's network — a
   *  public/CDN URL or an internal R2 signed URL, not a `blob:` URL.
   *
   *  For most local-first setups this is null; pass `masterVideoFile`
   *  instead so the actual bytes are uploaded to the worker. */
  masterVideoUrl?: string | null;

  /** Master video file BLOB — uploaded as multipart/form-data to the
   *  worker so ffmpeg can extract audio from it. Use this when the
   *  master video lives client-side (IndexedDB / blob: URL / File
   *  object). When set, the JSON `masterVideoUrl` is ignored and the
   *  worker uses the uploaded file path instead.
   *
   *  If neither this nor masterVideoUrl is set, the export will be
   *  silent. */
  masterVideoFile?: Blob | null;

  /** v0.37.0a — Phase 1, upload-time master normalization.
   *
   *  When true, the masterVideoFile blob is already an H.264 / MP4 /
   *  ≤1080×1920 / AAC file produced by the client-side normalize
   *  runner (apps/web/src/lib/normalizeMasterClient.ts). The worker
   *  forwards this flag onto `ExportJob.masterPreNormalized` so its
   *  in-job B10.6 normalize step is skipped (saving 60-180s of wall
   *  clock per export on HEVC sources). Pre-flight (B10.5) still
   *  runs to catch multipart truncation.
   *
   *  Caller (AssembleStep) sets this iff
   *  `piece.masterFootage?.exportMasterStatus === "ready"`. */
  masterPreNormalized?: boolean;

  /** Optional overrides. Defaults: 30 fps, 1080×1920, crf=20. */
  fps?: number;
  width?: number;
  height?: number;
  crf?: number;

  /** Scene timing metadata — required for animations to render correctly.
   *  Each entry maps a 1-based scene index to its cumulative startSec
   *  and endSec. Without this, animations get frozen to absolute reel
   *  time, which pushes late-scene animations past their end and shows
   *  black scenes. The client should compute this from
   *  `piece.storyboard.scenes` using cumulative `durationSec`. */
  scenesMeta?: Array<{
    index: number;
    startSec: number;
    endSec: number;
  }>;

  /** v0.31.0-q-preview-anim-phase4-fix-assets-and-captions —
   *
   *  Pane asset payload. The composition renderer emits `<img src=
   *  "./assets/scene-N-{slot}.{ext}">` (and `<video>` equivalents)
   *  for every AI / stock image / video pane that has an `imageRef`
   *  or `videoRef`. For the worker to actually render those assets
   *  in headless Chrome, the bytes must be on disk at the matching
   *  path inside the per-job stage dir.
   *
   *  `assetFiles[i]` is uploaded as the i-th `asset` multipart part;
   *  `assetManifest[i].uploadIndex` MUST equal i, and `stagePath`
   *  tells the worker which on-disk path inside the stage dir to
   *  copy the bytes to.
   *
   *  Build these with `collectAssetsForWorker(piece)` from
   *  `./collectAssetsForWorker.ts`, which walks the storyboard +
   *  IndexedDB and produces them in one shot. */
  assetFiles?: Blob[];
  assetManifest?: Array<{
    uploadIndex: number;
    stagePath: string;
    kind?: string;
  }>;

  /** v0.38-phase-6 (req #33, part 2) — SFX mix manifest. Parallel to
   *  `assetManifest`: each entry's `uploadIndex` points at one of the
   *  `asset` multipart parts (the SFX blob, collected with kind "other"
   *  by `collectAssetsForWorker`), and carries the absolute reel-time
   *  `startSec` + optional `gainDb` the worker's amix pass needs. The
   *  SFX bytes themselves ride the same `assetFiles` upload; this
   *  manifest just adds the timing the worker can't read from the
   *  staged file. Forwarded verbatim into the worker's `ExportJob`. */
  sfxManifest?: Array<{
    uploadIndex: number;
    stagePath: string;
    startSec: number;
    gainDb?: number;
  }>;

  /** v0.31.0-q-preview-anim-phase4-fix-assets-and-captions —
   *
   *  Map of polaroid blob-key → staged URL. v0.28.0e polaroid panes
   *  embed their image as the raw blob-key string inside
   *  `background-image: url('<key>')`. The worker substitutes each
   *  key in the staged HTML with its staged URL (the file itself
   *  was uploaded via `assetFiles` with kind "polaroid_image"). */
  polaroidPathMap?: Record<string, string>;

  /** v0.31.0-q-preview-anim-phase4-fix-assets-and-captions —
   *
   *  Pre-baked captions. The composition renderer emits ZERO caption
   *  elements by design (CaptionOverlay renders them outside the
   *  iframe). For the worker path, captions must be in the staged
   *  DOM by the time Chrome paints. Build this with
   *  `bakeCaptionsForWorker(piece)` from `./bakeCaptionsForWorker.ts`. */
  captionBake?: {
    css: string;
    scenes: Array<{ sceneIndex: number; html: string }>;
  };

  /** Progress callback. Worker reports 0–100 (int). */
  onProgress?: (pctZeroToOne: number) => void;

  /** Status callback for UI ("queued", "rendering frame 240/1200", etc). */
  onStatus?: (msg: string) => void;

  /** Cancellation token. When aborted, the client fires a
   *  fire-and-forget `POST /jobs/:id/cancel` so the worker stops
   *  rendering, then throws WorkerExportError("aborted by client").
   *  As of v0.31.0-q-preview-anim-phase4-fix-cancel-on-unload, the
   *  worker honours this and force-closes Chromium within one frame.
   *  Tab close / reload is handled separately via a `pagehide`
   *  listener that uses navigator.sendBeacon to hit the same route. */
  signal?: AbortSignal;

  /** Poll interval in ms. Default 1500. */
  pollMs?: number;
}

export interface ExportViaWorkerResult {
  blob: Blob;
  bytes: number;
  durationSec: number;
  frameCount: number;
  fps: number;
  width: number;
  height: number;
  /** Worker-side timing — useful for telemetry. */
  captureMs: number;
  muxMs: number;
}

export class WorkerExportError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "WorkerExportError";
  }
}

function workerAuthHeaders(): Record<string, string> {
  const secret =
    (typeof import.meta !== "undefined" &&
      (import.meta as { env?: Record<string, string> }).env
        ?.VITE_REELCHAIN_WORKER_SECRET) ??
    "";
  // Empty string intentionally allowed — the worker returns 401, which
  // is the correct signal for a misconfigured deploy. Never omit the
  // header entirely; omitting it silently bypasses auth.
  return secret ? { "x-reelchain-worker-secret": secret } : {};
}

export async function exportReelViaWorker(
  args: ExportViaWorkerArgs,
): Promise<ExportViaWorkerResult> {
  const {
    workerBaseUrl,
    reelId,
    durationSec,
    stageHtml,
    masterVideoUrl = null,
    masterVideoFile = null,
    // v0.37.0a — flag forwarded onto ExportJob.masterPreNormalized so
    // the worker skips its B10.6 normalize step. See the field's
    // JSDoc above for the contract.
    masterPreNormalized = false,
    fps,
    width,
    height,
    crf,
    scenesMeta,
    assetFiles,
    assetManifest,
    polaroidPathMap,
    sfxManifest,
    captionBake,
    onProgress,
    onStatus,
    signal,
    pollMs = 1500,
  } = args;

  onStatus?.(
    masterVideoFile || (assetFiles && assetFiles.length > 0)
      ? "uploading assets + submitting…"
      : "submitting job",
  );

  // ── 1. Enqueue ────────────────────────────────────────────────────
  // If we have any binary payload (master video bytes OR pane asset
  // bytes), POST as multipart so the files travel to the worker.
  // Otherwise plain JSON.
  const hasMaster = !!masterVideoFile;
  const hasAssets = Array.isArray(assetFiles) && assetFiles.length > 0;
  const useMultipart = hasMaster || hasAssets;
  let enqueueRes: Response;
  if (useMultipart) {
    const fd = new FormData();
    fd.append(
      "payload",
      JSON.stringify({
        reelId,
        durationSec,
        stageHtml,
        masterVideoUrl,
        // v0.37.0a — forward the pre-normalized flag onto ExportJob.
        masterPreNormalized,
        fps,
        width,
        height,
        crf,
        scenesMeta,
        assetManifest,
        polaroidPathMap,
        // v0.38-phase-6 — SFX timing manifest; the SFX blobs travel in
        // the `asset` parts below (collected with kind "other").
        sfxManifest,
        captionBake,
      }),
    );
    // masterVideo MUST be added before the asset parts so the
    // worker's multipart parser sees them in a predictable order.
    // (The worker doesn't actually depend on order for correctness
    // — assets are routed by upload-index — but it makes the on-the-
    // wire stream easier to inspect with a network log.)
    if (masterVideoFile) {
      const fname =
        (masterVideoFile as { name?: string }).name ?? "master.mp4";
      fd.append("masterVideo", masterVideoFile, fname);
    }
    if (hasAssets) {
      for (let i = 0; i < assetFiles!.length; i++) {
        const blob = assetFiles![i];
        const m = assetManifest?.[i];
        const ext = m
          ? (m.stagePath.match(/\.[a-z0-9]+$/i)?.[0] ?? "")
          : "";
        const fname = `asset-${i}${ext}`;
        fd.append("asset", blob, fname);
      }
    }

    enqueueRes = await fetch(`${workerBaseUrl}/jobs`, {
      method: "POST",
      headers: workerAuthHeaders(),
      body: fd,
      signal,
    });
  } else {
    enqueueRes = await fetch(`${workerBaseUrl}/jobs`, {
      method: "POST",
      headers: { "content-type": "application/json", ...workerAuthHeaders() },
      body: JSON.stringify({
        reelId,
        durationSec,
        stageHtml,
        masterVideoUrl,
        // v0.37.0a — forward the pre-normalized flag onto ExportJob.
        // For JSON-only enqueues (no master blob), the worker has no
        // master video to normalize anyway, so the flag is mostly a
        // no-op here — but kept on the same shape for consistency.
        masterPreNormalized,
        fps,
        width,
        height,
        crf,
        scenesMeta,
        assetManifest,
        polaroidPathMap,
        // v0.38-phase-6 — kept on the JSON-only shape for parity. A
        // JSON enqueue ships no `asset` blobs, so a non-empty sfxManifest
        // here would reference uploads that don't exist; in practice the
        // SFX path always goes multipart (the blobs ARE assets). Harmless
        // when undefined/empty.
        sfxManifest,
        captionBake,
      }),
      signal,
    });
  }

  if (!enqueueRes.ok) {
    const text = await enqueueRes.text().catch(() => "");
    throw new WorkerExportError(
      `enqueue failed: ${enqueueRes.status} ${enqueueRes.statusText} ${text}`,
    );
  }

  const { jobId } = (await enqueueRes.json()) as { jobId: string };
  onStatus?.(`queued (job ${jobId})`);

  // ── Cancel-on-unload (v0.31.0-q-preview-anim-phase4-fix-cancel-on-
  // unload) ─────────────────────────────────────────────────────────
  //
  // BullMQ jobs run fully detached from the browser tab — they don't
  // know or care that the user reloaded. Before this fix, reloading
  // the editor mid-export left the worker churning frames for the
  // next 4–5 minutes on a typical reel, wasting CPU and (if the
  // master video is large) burning memory in the headless Chrome.
  //
  // Two cancellation paths:
  //
  //   a) `pagehide` (reload, tab close, bfcache stash):
  //      `navigator.sendBeacon` is the one transport the browser
  //      guarantees to deliver during unload — it hands the request
  //      to the OS-level queue before the page dies. `fetch()` is
  //      cancelled mid-flight on unload, even with `keepalive: true`
  //      it can fail to leave the network stack on iOS Safari.
  //      sendBeacon is POST-only; that's why the worker exposes
  //      `POST /jobs/:id/cancel` and not just DELETE.
  //
  //   b) Caller-supplied `signal.aborted` (in-page Cancel button):
  //      `fetch(..., { keepalive: true })` is fine here — the page
  //      is still alive, we just want to fire-and-forget the cancel
  //      without blocking the throw.
  //
  // Both are no-ops if the job is already done; the server handler
  // is idempotent.
  const cancelUrl = `${workerBaseUrl}/jobs/${encodeURIComponent(jobId)}/cancel`;
  const onPageHide = () => {
    try {
      if (typeof navigator !== "undefined" && navigator.sendBeacon) {
        navigator.sendBeacon(cancelUrl);
      }
    } catch {
      // sendBeacon throws on some hardened browser builds when called
      // from a non-secure context; nothing we can do at unload time.
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", onPageHide);
  }
  const cleanupCancelListener = () => {
    if (typeof window !== "undefined") {
      window.removeEventListener("pagehide", onPageHide);
    }
  };

  try {
    // ── 2. Poll until completed / failed ────────────────────────────
    let lastState = "";
    let returnvalue: WorkerReturnvalue | null = null;

    while (true) {
      if (signal?.aborted) {
        // Tell the server too, not just stop polling. keepalive lets
        // the request complete even if we throw immediately after.
        fetch(cancelUrl, { method: "POST", keepalive: true }).catch(() => {});
        throw new WorkerExportError("aborted by client");
      }
      await sleep(pollMs);

      const statusRes = await fetch(
        `${workerBaseUrl}/jobs/${encodeURIComponent(jobId)}`,
        { headers: workerAuthHeaders(), signal },
      );
      if (!statusRes.ok) {
        throw new WorkerExportError(
          `status fetch failed: ${statusRes.status} ${statusRes.statusText}`,
        );
      }
      const status = (await statusRes.json()) as WorkerStatus;

      if (status.state !== lastState) {
        onStatus?.(status.state);
        lastState = status.state;
      }

      if (typeof status.progress === "number") {
        onProgress?.(status.progress / 100);
      }

      if (status.state === "completed") {
        returnvalue = status.returnvalue;
        break;
      }
      if (status.state === "failed") {
        throw new WorkerExportError(
          `worker reported failure: ${status.failedReason ?? "unknown"}`,
        );
      }
      // "waiting", "active", "delayed", "paused" → keep polling.
    }

    if (!returnvalue) {
      throw new WorkerExportError("job completed without returnvalue");
    }

    // ── 3. Stream the MP4 back ──────────────────────────────────────
    onStatus?.("downloading mp4");
    const outRes = await fetch(
      `${workerBaseUrl}/jobs/${encodeURIComponent(jobId)}/output`,
      { headers: workerAuthHeaders(), signal },
    );
    if (!outRes.ok) {
      throw new WorkerExportError(
        `output fetch failed: ${outRes.status} ${outRes.statusText}`,
      );
    }
    const blob = await outRes.blob();

    return {
      blob,
      bytes: returnvalue.bytes,
      durationSec: returnvalue.durationSec,
      frameCount: returnvalue.frameCount,
      fps: returnvalue.fps,
      width: returnvalue.width,
      height: returnvalue.height,
      captureMs: returnvalue.captureMs,
      muxMs: returnvalue.muxMs,
    };
  } finally {
    // Whether we resolved, threw, or were aborted, the listener must
    // come off — otherwise a successful export followed by a tab
    // reload would still POST a stale cancel that the server treats
    // as a no-op but pollutes the logs.
    cleanupCancelListener();
  }
}

// ── Internal types matching the worker's response shape ────────────

interface WorkerReturnvalue {
  outputPath: string;
  bytes: number;
  durationSec: number;
  frameCount: number;
  fps: number;
  width: number;
  height: number;
  captureMs: number;
  muxMs: number;
}

interface WorkerStatus {
  id: string;
  state:
    | "waiting"
    | "active"
    | "completed"
    | "failed"
    | "delayed"
    | "paused"
    | "unknown";
  progress?: number;
  returnvalue: WorkerReturnvalue | null;
  failedReason: string | null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}
