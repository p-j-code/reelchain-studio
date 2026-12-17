// apps/web/src/lib/normalizeMasterClient.ts
//
// v0.37.0a — Phase 1 — Upload-time master normalization.
//
// ─── What this file is ──────────────────────────────────────────────
//
// The browser-side equivalent of the export worker's `normalizeStaged
// Master` helper (apps/export-worker/src/exportReel.ts:2685, B10.6).
// When the user adds a master video to a piece, we run a probe +
// (conditional) transcode in the browser via ffmpeg.wasm and write the
// normalized result back to IndexedDB. Subsequent exports skip the
// in-worker normalize step entirely.
//
// ─── Why client-side (Option α from the Phase 0 diagnostic) ─────────
//
// Reelchain is local-first by design (cf. mp4Transcode.ts: "browser-
// only, no per-user server cost, no transcode queue to babysit"). The
// original Phase 1 prompt proposed a server-side BullMQ normalize
// queue backed by GridFS — neither of which exist in this codebase.
// Building them would be a multi-phase server-tier project, NOT a
// Phase 1 optimization.
//
// Client-side normalize achieves both Phase 1 goals (preview works
// with HEVC; export skips the per-job normalize) in one stroke,
// without changing the storage architecture:
//
//   1. We already ship ffmpeg.wasm for the deterministic-export
//      raw-frame pipeline (apps/web/src/lib/exportFfmpegRawFrames.ts
//      via the loader pattern in mp4Transcode.ts). The browser
//      already has the WASM core cached after first use.
//   2. Master blobs already live in IndexedDB (blobStore.ts). The
//      normalized blob just gets a sibling key in the same store.
//   3. The export worker's B10.6 normalize step gracefully skips
//      when `job.masterPreNormalized === true` is set by the
//      export flow — same code path as a fresh worker job, just
//      shorter on the transcode side. No worker-side state needed.
//
// ─── Cost / trade-offs ──────────────────────────────────────────────
//
// The browser pays the wall-clock cost instead of the worker host. ffmpeg.wasm
// is slower than native libx264 — empirically 2–6× slower on consumer
// hardware for the same input. For a 2-minute 4K HEVC iPhone master
// that means ~3-12 minutes vs ~60-180 s on a low-power NAS. The user-facing
// trade is: ONE wait at the time they actually want to see the
// preview (so they don't notice it as much — they were going to wait
// for the preview to load anyway), vs SIX waits across iterations on
// the worker today. We accept the slower per-run cost to amortize
// across re-exports.
//
// SharedArrayBuffer is required (same constraint as mp4Transcode.ts).
// `isMasterNormalizeSupported()` exposes the structural check so the
// UI can show a graceful "preview may be slow on HEVC sources"
// fallback in non-COOP/COEP contexts. In that case the runner sets
// status="failed" with a specific error string and preview falls
// back to the raw fileRef.
//
// ─── State machine ──────────────────────────────────────────────────
//
//   setMasterFootage() ─► schedule runMasterNormalize() (microtask)
//          │
//          ▼
//   read piece: status === "ready" already?  ─yes─► early return (idempotent)
//          │ no
//          ▼
//   patchPieceStatus("pending")  ─► editor flips to "Preparing preview…"
//          │
//          ▼
//   loadFFmpeg()  (cached singleton; ~25 MB one-time download)
//          │
//          ▼
//   probe via ffprobe-equivalent  ─► detect codec + dimensions
//          │
//          ▼
//   probe ok AND already h264+mp4+within cap?
//          │
//      yes ▼               no ▼
//   exportMasterRef       transcode via ffmpeg.wasm (libx264 CRF 18,
//     = fileRef           AAC 192k, scale ≤1920 long edge, faststart)
//   (no new IDB write)         │
//          │                   ▼
//          │           writeBlob("{pieceId}/master-normalized", out)
//          │                   │
//          └────► patchPieceStatus("ready", { exportMasterRef, … })
//
//   any throw ─► patchPieceStatus("failed", { exportMasterError })
//                editor falls back to fileRef with a warning banner.
//
// ─── Concurrency / idempotency ──────────────────────────────────────
//
// The runner is keyed by pieceId via an in-memory inFlightRuns map.
// A second call for the same pieceId while a run is in flight is a
// no-op — the existing run continues. This prevents a race where
// rapid edits (re-upload, replace master) kick off two transcodes
// that race to write IndexedDB.
//
// When the user replaces the master (setMasterFootage with a new
// fileRef), the store action clears exportMasterRef/Status/Error
// BEFORE re-scheduling. The new run sees status===undefined (not
// "ready"), proceeds normally, and overwrites the old normalized
// blob. The previous in-flight run, if any, sees that the fileRef
// changed mid-flight via a re-read at the write step and aborts
// with a noisy log line — no piece-state corruption.
//
// ─── What this file does NOT do ─────────────────────────────────────
//
//   - 720p preview proxy (Phase 2). The normalized output is the
//     same 1080×1920 the worker produces.
//   - Resumable uploads / network anything (Phase 3).
//   - Persistent progress UI. The store-level status flag is the
//     only surface; "pending" is a single state, no percent bar.
//     (v0.37.0c — Phase 3 adds onProgress callback wiring; the
//     persisted state machine is still "pending" — UI granularity
//     comes from masterFootageStatus.ts resolver.)
//   - Cancel-on-replace. A re-upload mid-normalize lets the old run
//     finish (cheap), then the new one runs. Worst case: ~3× wall
//     clock on a single rapid replace. Acceptable for Phase 1.
//     (v0.37.0c — Phase 3 adds cancellation via ffmpeg singleton
//     terminate; the runner returns {kind: "cancelled"} when its
//     handle reports isDisposed. Replace mid-normalize now cancels
//     the prior run via cancelMasterInflight in the store layer.)
//   - Deleting the original after normalize. Original is kept
//     indefinitely so re-runs can re-normalize without re-upload.

import type { ContentPiece } from "@reelchain/shared";
import { getBlob, putBlob } from "./blobStore.ts";
import {
  loadFFmpeg,
  type FFmpegHandle,
  type ProgressHandler,
} from "./ffmpegWasmSingleton.ts";

// ─── Loader singleton ──────────────────────────────────────────────
//
// v0.37.0b — Moved to ./ffmpegWasmSingleton.ts so previewProxyClient
// can share the same ffmpeg.wasm instance and avoid double-loading
// the ~25 MB wasm core. See that file for the mp4Transcode.ts
// divergence rationale (Phase 2 deliberately does NOT migrate
// mp4Transcode.ts onto the shared singleton — out of scope, and
// the browser's HTTP cache already absorbs the duplicated load).

// ─── In-memory de-dup ───────────────────────────────────────────────
//
// pieceId → Promise of the in-flight run. A second call for the same
// pieceId returns the same Promise. The map entry is cleared in the
// runner's finally block.

const inFlightRuns = new Map<string, Promise<NormalizeOutcome>>();

// ─── Public types ───────────────────────────────────────────────────

export type NormalizeOutcome =
  | { kind: "ready"; exportMasterRef: string; transcoded: boolean }
  | { kind: "skipped-already-ready"; exportMasterRef: string }
  // v0.37.0c — Phase 3. Returned when the user cancelled the run
  // (cancelMasterInflight called terminate() on the shared ffmpeg
  // singleton). The runner does NOT call cb.markFailed for cancelled
  // runs — cancelMasterInflight has already written the cancelled
  // state to the store synchronously before terminating ffmpeg, so
  // marking failed here would clobber that with an error-styled
  // banner instead of the neutral "cancelled" banner.
  | { kind: "cancelled" }
  | { kind: "failed"; error: string };

/**
 * v0.37.0a — Patch callbacks the runner uses to flow state into the
 * piece store WITHOUT importing Zustand here. Keeping this file
 * store-agnostic means the smoke tests don't need to construct a
 * Zustand mock, and the runner can be unit-tested with a plain
 * object that records calls.
 *
 * The caller (piece store's setMasterFootage action) wires these to
 * the actual mutateCurrent / set() operations. All three callbacks
 * receive the pieceId so the store can verify the piece hasn't been
 * navigated-away-from mid-run (and ignore stale updates if so).
 */
export interface NormalizeRunCallbacks {
  /** Read the current piece by id. Return null if not found / deleted. */
  readPiece: (pieceId: string) => ContentPiece | null;
  /** Update masterFootage.exportMasterStatus = "pending". */
  markPending: (pieceId: string) => void;
  /** Update masterFootage on success. Receives the new IndexedDB key
   *  (which may equal the original fileRef when no transcode was
   *  needed) and a flag indicating whether a real transcode happened. */
  markReady: (
    pieceId: string,
    exportMasterRef: string,
    transcoded: boolean,
  ) => void;
  /** Update masterFootage.exportMasterStatus = "failed" with the
   *  truncated error message. */
  markFailed: (pieceId: string, errorMessage: string) => void;
  /**
   * v0.37.0c — Phase 3. Called as the runner transitions phases and
   * as ffmpeg.wasm reports progress during transcode.
   *
   *  - At probe start: `onProgress(undefined, "Detecting format")`.
   *    progress=undefined signals the indeterminate-bar state; the
   *    resolver in masterFootageStatus.ts maps "pending + no
   *    progress" to UI status "probing".
   *  - Before transcode: `onProgress(0, isHDR ? "Tonemap HDR→SDR"
   *    : "Converting to web format")`. The label is fixed for the
   *    duration of the transcode; only `progress` advances.
   *  - During transcode: ffmpeg's per-frame progress callback fires
   *    `onProgress(progress, currentLabel)` repeatedly until exec
   *    completes.
   *
   * Short-circuit case: no transcode runs, so onProgress is called
   * once with "Detecting format" and then markReady fires directly
   * from probing — no transition through "transcoding".
   *
   * Optional: existing call sites (smoke fixtures, etc.) that don't
   * supply onProgress continue to work; the runner just doesn't
   * surface progress updates. */
  onProgress?: (progress: number | undefined, phaseLabel: string) => void;
}

// ─── Public API ─────────────────────────────────────────────────────

/**
 * Run the upload-time normalize for a piece.
 *
 * Idempotent and de-duplicated by pieceId. Safe to call multiple
 * times in a row — the second call returns the same Promise as the
 * first. Safe to await OR fire-and-forget.
 *
 * The runner reads the master footage from the piece store via the
 * callbacks, so the store mutation that set the master MUST commit
 * before runMasterNormalize is invoked. The recommended call site is
 * inside setMasterFootage's set() at the end of the same set call so
 * the store snapshot the runner reads back contains the freshly-set
 * fileRef.
 */
export async function runMasterNormalize(
  pieceId: string,
  cb: NormalizeRunCallbacks,
): Promise<NormalizeOutcome> {
  const existing = inFlightRuns.get(pieceId);
  if (existing) return existing;

  const run = (async (): Promise<NormalizeOutcome> => {
    // v0.37.0c — `ff` is declared at IIFE scope rather than inside
    // try so the catch block can check ff.isDisposed() to distinguish
    // user-cancelled throws from genuine pipeline errors. The narrow
    // FFmpegHandle | null type means the catch must guard the read
    // (`ff?.isDisposed()`) — `null` happens when loadFFmpeg() itself
    // threw before assignment, in which case the throw is a genuine
    // failure and the markFailed path is correct.
    let ff: FFmpegHandle | null = null;
    try {
      // ─── 1. Idempotency check ───────────────────────────────────
      // A "ready" status means a normalize has already produced a
      // viable exportMasterRef for this piece's CURRENT master. If
      // the master was replaced, the store action clears these
      // fields BEFORE re-invoking the runner, so a "ready" here is
      // a genuine no-op.
      const piece = cb.readPiece(pieceId);
      if (!piece) {
        return { kind: "failed", error: "Piece not found at run time." };
      }
      const mf = piece.masterFootage;
      if (!mf) {
        return { kind: "failed", error: "Piece has no master footage." };
      }
      if (mf.exportMasterStatus === "ready" && mf.exportMasterRef) {
        return {
          kind: "skipped-already-ready",
          exportMasterRef: mf.exportMasterRef,
        };
      }

      // Cache the fileRef now so step 7 can verify it hasn't been
      // replaced mid-run. The race window is small (≤ transcode
      // wall clock) but real: if the user uploads a new master
      // while ffmpeg.wasm is running on the previous one, the
      // store action will have nuked status back to undefined and
      // scheduled a SECOND run; the first run's write should not
      // clobber the second run's eventual write. Verifying the
      // fileRef at write time and aborting if changed is the
      // simplest correct guard.
      const originalFileRef = mf.fileRef;
      const originalType = mf.fileMeta?.type ?? "video/mp4";

      // ─── 2. Mark pending ─────────────────────────────────────────
      cb.markPending(pieceId);

      // ─── 3. Load ffmpeg.wasm ─────────────────────────────────────
      ff = await loadFFmpeg();
      // v0.37.0c — A cancel could fire between markPending and the
      // load resolving. Poll once before continuing so we don't burn
      // probe + transcode on a run the user already abandoned.
      if (ff.isDisposed()) return { kind: "cancelled" };

      // ─── 4. Pull blob from IndexedDB ─────────────────────────────
      const inputBlob = await getBlob(originalFileRef);
      if (!inputBlob) {
        const msg = `Original master blob not found at IndexedDB key ${originalFileRef}.`;
        cb.markFailed(pieceId, msg);
        return { kind: "failed", error: msg };
      }

      // ─── 5. Write input into ffmpeg's virtual FS ─────────────────
      // Extension is derived from the upload's MIME type so ffmpeg
      // picks the right demuxer. iPhone HEVC arrives as video/quick
      // time → .mov; standard recordings as video/mp4 → .mp4. The
      // probe step doesn't strictly need the right extension (it
      // reads the container header), but the transcode step does
      // when running with `-f`-less inputs.
      const inputExt = extensionFor(originalType);
      const inputName = `input${inputExt}`;
      const inputBytes = new Uint8Array(await inputBlob.arrayBuffer());
      await ff.writeFile(inputName, inputBytes);

      // ─── 6. Probe ───────────────────────────────────────────────
      // ffmpeg.wasm bundles ffprobe; we use it to read codec, width,
      // height. Output is captured via the log event because the
      // wasm build writes ffprobe's report to stdout/stderr, not to
      // a virtual-FS file by default. We pass -of csv to get a
      // single CSV line per stream which is easy to parse.
      //
      // v0.37.0c — Emit the "Detecting format" phase label before
      // probing. progress=undefined keeps the bar in the
      // indeterminate state until transcode begins (the resolver
      // maps "pending + no progress" to UI status "probing").
      cb.onProgress?.(undefined, "Detecting format");
      const probe = await probeMaster(ff, inputName);
      // v0.37.0c — Probe is usually fast (< 1s) but if the user
      // cancelled during it, bail before any transcode work.
      if (ff.isDisposed()) return { kind: "cancelled" };
      // ─── 7. Decide: transcode or short-circuit ──────────────────
      const isH264 = probe.codec === "h264" || probe.codec === "avc1";
      // v0.36-phase-B10.9 — container detection by ffprobe format_name,
      // mirroring the worker-side gate. Although the client knows the
      // user-supplied extension from the upload MIME, format_name is
      // still the right authority: a user may have an .mp4-named file
      // that's actually QuickTime bytes (some camera apps' export
      // pipelines mislabel), or vice versa. format_name handles
      // either case correctly. Falls back to extension when ffprobe
      // didn't report format_name (rare; mostly older wasm builds).
      const isMp4FamilyContainer = probe.formatName
        ? /mp4|mov|m4a|3gp/i.test(probe.formatName)
        : inputExt.toLowerCase() === ".mp4";
      const isMp4Container = isMp4FamilyContainer;
      const isWithinCap =
        probe.width !== null &&
        probe.height !== null &&
        probe.width <= 1920 &&
        probe.height <= 1920;
      // v0.36-phase-B10.8 — HDR sources MUST transcode for tonemap,
      // even when codec/container/dims look clean. Skipping on an
      // H.264 HDR source (rare but real: some Android pipelines)
      // would leave wide-gamut samples in the IDB normalized blob,
      // and the worker would re-detect HDR on the staged file and
      // tonemap it there, duplicating work. Better: client tonemaps
      // unconditionally for HDR; worker sees SDR and short-circuits.
      const isHDR = isHDRSource(probe);
      // v0.36-phase-B10.9 — three additional gates symmetric with
      // the worker side (apps/export-worker/src/exportReel.ts). See
      // that file for full rationale; the short summary is that
      // pre-extract's `-vf fps=N` plus Chromium's <video> decoder
      // assume yuv420p / Baseline-Main-High profile / CFR input,
      // and B10.8's 4-gate short-circuit let too many borderline
      // cases through. Tighten only; no widening.
      const isStandardPixFmt =
        probe.pixFmt === "yuv420p" || probe.pixFmt === "yuvj420p";
      const isStandardProfile =
        !probe.videoProfile ||
        probe.videoProfile === "Baseline" ||
        probe.videoProfile === "Constrained Baseline" ||
        probe.videoProfile === "Main" ||
        probe.videoProfile === "High";
      const rFps = parseRational(probe.rFrameRate);
      const avgFps = parseRational(probe.avgFrameRate);
      const isCFR =
        rFps === null ||
        avgFps === null ||
        Math.abs(rFps - avgFps) / Math.max(rFps, 1) < 0.05;

      if (
        isH264 && isMp4Container && isWithinCap && !isHDR &&
      isStandardPixFmt &&
      isStandardProfile &&
      isCFR
      ) {
        // No-op transcode: original is already a Chrome-decodable
        // 1080×1920-or-smaller SDR H.264 MP4 with standard pix_fmt,
        // standard profile, and CFR timing. We set exportMasterRef
        // equal to fileRef and skip the IndexedDB write entirely.
        // Consumers downstream MUST treat this case as "no separate
        // normalized blob, reuse the original" — see the type
        // docstring in packages/shared/src/types.ts for the
        // contract.
        // Re-verify the piece hasn't been replaced mid-probe.
        const fresh = cb.readPiece(pieceId);
        if (!fresh || fresh.masterFootage?.fileRef !== originalFileRef) {
          // eslint-disable-next-line no-console
          console.log(
            `[reelchain/normalize] piece ${pieceId} fileRef changed during probe; aborting stale run.`,
          );
          return { kind: "failed", error: "Stale run aborted (master replaced)." };
        }
        cb.markReady(pieceId, originalFileRef, false);
        // Best-effort cleanup of the input written into ffmpeg's
        // virtual FS (bounded RAM hygiene).
        try {
          await ff.deleteFile(inputName);
        } catch {
          /* ignore */
        }
        return {
          kind: "ready",
          exportMasterRef: originalFileRef,
          transcoded: false,
        };
      }

      // ─── 8. Transcode ────────────────────────────────────────────
      // Args mirror B10.6's `normalizeStagedMaster` exactly (cf.
      // apps/export-worker/src/exportReel.ts:2730-2780). Keeping
      // the two normalize sites in lockstep means the worker's
      // skip path (when masterPreNormalized=true) sees a file with
      // IDENTICAL bitstream characteristics to what the worker
      // would have produced itself.
      //
      // v0.36-phase-B10.8 — HDR-aware filter chain. zscale+tonemap
      // is the preferred path (full perceptual tonemap curve), but
      // standard ffmpeg.wasm builds ship with a limited filter set
      // that doesn't include zscale/zimg. Detect once per session;
      // fall back to libswscale-only conversion when zscale isn't
      // available. The libswscale path is approximate (highlight
      // clipping instead of perceptual rolloff) but fixes the
      // saturation/fade issue, which is what matters.
      let tonemapPrefix = "";
      if (isHDR) {
        const hasZscaleTonemap = await detectTonemapSupport(ff);
        // v0.37.0c — detectTonemapSupport runs `ff.exec(["-filters"])`
        // (a short call but still an exec); if cancel fired mid-call,
        // bail before the big transcode.
        if (ff.isDisposed()) return { kind: "cancelled" };
        if (hasZscaleTonemap) {
          tonemapPrefix =
            "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709," +
            "tonemap=tonemap=hable:desat=0," +
            "zscale=t=bt709:m=bt709:r=full,format=yuv420p,";
        } else {
          // libswscale-only fallback. Pick the input transfer from
          // the probe — PQ (smpte2084) for most iPhone HDR sources,
          // HLG (arib-std-b67) for some Android / broadcast pipelines.
          // The default-to-smpte2084 path is the iPhone happy case.
          const inTrc =
            probe.colorTransfer === "arib-std-b67"
              ? "arib-std-b67"
              : "smpte2084";
          tonemapPrefix =
            "scale=in_color_matrix=bt2020nc:" +
            `in_color_trc=${inTrc}:` +
            "out_color_matrix=bt709:out_color_trc=bt709:" +
            "in_range=tv:out_range=pc," +
            "format=yuv420p,";
        }
        // eslint-disable-next-line no-console
        console.log(
          `[reelchain/normalize] B10.8: HDR source detected ` +
            `(transfer=${probe.colorTransfer ?? "?"} ` +
            `primaries=${probe.colorPrimaries ?? "?"} ` +
            `pix_fmt=${probe.pixFmt ?? "?"}). ` +
            `Using ${hasZscaleTonemap ? "zscale+tonemap=hable" : "libswscale fallback"}.`,
        );
      }
      const vfArg =
        tonemapPrefix +
        "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease";

      const outputName = "output.mp4";
      // v0.37.0c — Phase 3. Emit the transcode phase label + a
      // progress=0 marker. The resolver maps "pending + numeric
      // progress" to UI status "transcoding"; the bar flips from
      // indeterminate to determinate at this boundary. Label stays
      // put for the entire exec; only `progress` advances.
      const transcodePhaseLabel = isHDR
        ? "Tonemap HDR→SDR"
        : "Converting to web format";
      cb.onProgress?.(0, transcodePhaseLabel);
      // Install a single-owner progress handler (setProgressHandler
      // off()s any prior handler and on()s the new one atomically —
      // no listener stacking across re-runs of this code path).
      // Torn down in the finally block so the next probe of the same
      // singleton starts clean.
      const transcodeProgressHandler: ProgressHandler = ({ progress }) => {
        cb.onProgress?.(progress, transcodePhaseLabel);
      };
      ff.setProgressHandler(transcodeProgressHandler);
      try {
        // v0.37.0c — Race exec against whenDisposed. ffmpeg.wasm
        // 0.12.x sometimes hangs the exec Promise across terminate()
        // rather than rejecting it (per the spec's correction #5);
        // racing makes the cancel observable even in that case.
        // whenDisposed() never rejects, so Promise.race has only the
        // exec's rejection path to worry about — which the outer
        // catch handles (and recategorizes to "cancelled" if it
        // turns out ff was disposed by then).
        const execPromise = ff.exec([
          "-y",
          "-hide_banner",
          "-loglevel", "error",
          "-i", inputName,
          "-vf", vfArg,
          "-c:v", "libx264",
          "-preset", "veryfast",
          "-crf", "18",
          "-pix_fmt", "yuv420p",
          // v0.36-phase-B10.8 — explicit output color tags so the
          // worker's pre-flight + pre-extract see BT.709 PC samples
          // with matching colr-atom metadata. Pairs with the worker's
          // identical tag block in normalizeStagedMaster.
          "-color_primaries", "bt709",
          "-color_trc", "bt709",
          "-colorspace", "bt709",
          "-color_range", "pc",
          "-c:a", "aac",
          "-b:a", "192k",
          "-movflags", "+faststart",
          outputName,
        ]);
        const result = await Promise.race([
          execPromise.then(() => ({ kind: "done" as const })),
          ff.whenDisposed().then(() => ({ kind: "disposed" as const })),
        ]);
        if (result.kind === "disposed" || ff.isDisposed()) {
          return { kind: "cancelled" };
        }
        // exec's resolved value (the return code) is intentionally
        // ignored here — ffmpeg.wasm throws on non-zero, and the
        // historical behaviour of the runner is to surface that
        // throw through the outer catch. Preserve verbatim.
      } finally {
        // Detach the progress handler whether we succeeded, cancelled
        // mid-flight, or threw. Module state in the singleton is
        // single-owner so leaving a handler installed would leak
        // into subsequent runs of this or the preview-proxy runner.
        ff.setProgressHandler(null);
      }

      const outRaw = await ff.readFile(outputName);
      if (typeof outRaw === "string") {
        const msg = "ffmpeg returned text where binary was expected.";
        cb.markFailed(pieceId, msg);
        return { kind: "failed", error: msg };
      }
      // Copy into a plain ArrayBuffer before constructing the Blob
      // — same reason as mp4Transcode.ts: ffmpeg.wasm's output is
      // backed by SharedArrayBuffer in multi-threaded builds, and
      // Blob's BlobPart type rejects that.
      const ab = new ArrayBuffer(outRaw.byteLength);
      new Uint8Array(ab).set(outRaw);
      const outBlob = new Blob([ab], { type: "video/mp4" });

      // ─── 9. Re-verify piece state before commit ──────────────────
      const freshAfter = cb.readPiece(pieceId);
      if (
        !freshAfter ||
        freshAfter.masterFootage?.fileRef !== originalFileRef
      ) {
        // eslint-disable-next-line no-console
        console.log(
          `[reelchain/normalize] piece ${pieceId} fileRef changed during transcode; discarding stale output.`,
        );
        // Don't write the stale blob; don't update store.
        try {
          await ff.deleteFile(inputName);
          await ff.deleteFile(outputName);
        } catch {
          /* ignore */
        }
        return { kind: "failed", error: "Stale run discarded (master replaced)." };
      }

      // ─── 10. Write normalized blob to IndexedDB ──────────────────
      const normalizedKey = `${pieceId}/master-normalized`;
      await putBlob(normalizedKey, outBlob);

      // ─── 11. Commit success to store ─────────────────────────────
      cb.markReady(pieceId, normalizedKey, true);

      // ─── 12. Best-effort cleanup of ffmpeg's virtual FS ──────────
      try {
        await ff.deleteFile(inputName);
        await ff.deleteFile(outputName);
      } catch {
        /* ignore */
      }

      return { kind: "ready", exportMasterRef: normalizedKey, transcoded: true };
    } catch (err) {
      // v0.37.0c — Phase 3. If the throw happened because the run
      // was being cancelled (terminate() can cause ffmpeg.wasm 0.12.x
      // to either hang OR reject the exec Promise depending on
      // exactly which await we were sitting on at the time), treat
      // it as cancelled rather than failed: cancelMasterInflight in
      // the store layer has already synchronously written the
      // cancelled state, and we'd clobber that with an error-styled
      // banner if we called markFailed here. The race-vs-whenDisposed
      // pattern in step 8 already catches most disposal cases; this
      // check is the belt-and-braces for any other await on `ff`
      // (probe, detect-tonemap, deleteFile cleanup, etc.) that
      // rejects mid-cancel.
      //
      // ff may still be null if loadFFmpeg() itself threw before
      // assignment — that's a genuine failure path, so we guard the
      // read and fall through to markFailed.
      if (ff?.isDisposed()) {
        return { kind: "cancelled" };
      }
      // Any throw inside the runner — ffmpeg failure, IndexedDB
      // quota exceeded, SharedArrayBuffer unavailable on this
      // browser, anything — lands here. We truncate the message to
      // 500 chars per the prompt's spec and write it to the piece
      // store so the editor can surface it in a warning banner.
      const raw = err instanceof Error ? err.message : String(err);
      const msg = raw.length > 500 ? raw.slice(0, 497) + "..." : raw;
      try {
        cb.markFailed(pieceId, msg);
      } catch {
        /* swallow secondary failure; nothing useful to do */
      }
      return { kind: "failed", error: msg };
    }
  })();

  inFlightRuns.set(pieceId, run);
  try {
    return await run;
  } finally {
    // Always clear the inFlight map entry so a future re-run (e.g.
    // user replaces master, then replaces again, then export) can
    // start fresh. The `run` Promise is already resolved by the
    // time we reach finally, so subsequent callers won't see this
    // map entry anyway — clearing is hygiene.
    inFlightRuns.delete(pieceId);
  }
}

// ─── Probe helper ───────────────────────────────────────────────────
//
// ffmpeg.wasm exposes `ffprobe()` on the FFmpeg instance, but the
// output goes to log events (not to a writable virtual-FS file by
// default). We capture log lines during the call and parse the
// `-of csv` output. The format `-of csv=p=0` strips the section
// header, leaving one line per video stream:
//
//   codec_name,width,height
//
// e.g. `hevc,2160,3840` for a 4K iPhone .mov, or `h264,1080,1920`
// for a re-normalized output.

export interface ProbeResult {
  codec: string | null;
  width: number | null;
  height: number | null;
  // v0.36-phase-B10.8 — HDR detection inputs.
  colorSpace: string | null;
  colorTransfer: string | null;
  colorPrimaries: string | null;
  pixFmt: string | null;
  videoProfile: string | null;
  // v0.36-phase-B10.9 — short-circuit gate hardening inputs. See
  // identical fields in MasterProbeResult (apps/export-worker/src/
  // exportReel.ts) for rationale; the two sides probe symmetrically
  // so the short-circuit gates compute the same verdict on the same
  // source whether normalize runs on the client or in the worker.
  rFrameRate: string | null;
  avgFrameRate: string | null;
  formatName: string | null;
}

/**
 * Probe a video file in ffmpeg.wasm's virtual FS for codec + dims.
 *
 * v0.37.0b — Consumed by previewProxyClient.ts as of Phase 2.
 * Treat as semi-public: any future probe helpers should be
 * co-located here (NOT moved to ffmpegWasmSingleton.ts — that
 * file is for the loader singleton only, by design).
 *
 * Falls back to ffmpeg -i parsing when this build of ffmpeg.wasm
 * doesn't expose ffprobe directly. Returns null fields on parse
 * failure (callers should treat null as "needs transcode" — safe
 * default since we can't verify the file is Chrome-decodable).
 */
export async function probeMaster(
  ff: FFmpegHandle,
  inputName: string,
): Promise<ProbeResult> {
  const logLines: string[] = [];
  const onLog = ({ message }: { message: string }) => {
    logLines.push(message);
  };
  ff.on("log", onLog);
  // v0.36-phase-B10.9 — index marker: everything from this offset
  // onward in logLines is the output of the second (format) ffprobe
  // call. Lets the parser slice the stream-section CSV (which has
  // strict column semantics) and the format-section text (which
  // contains commas in its value and would corrupt CSV) apart.
  let formatProbeStartIndex = -1;
  try {
    if (typeof ff.ffprobe !== "function") {
      // Some ffmpeg.wasm builds don't expose ffprobe directly. Fall
      // back to ffmpeg's -i flag which dumps stream metadata to
      // stderr (and exits non-zero, which we catch). The parser
      // below tolerates either format because both write the
      // "Stream #0:0 Video: <codec>, ..." line.
      try {
        await ff.exec(["-i", inputName, "-f", "null", "-"]);
      } catch {
        /* expected non-zero exit on probe-only run */
      }
    } else {
      // CSV-style output, no headers, video streams only.
      // v0.36-phase-B10.8 — extended fields list for HDR detection.
      // v0.36-phase-B10.9 — added r_frame_rate, avg_frame_rate for
      // CFR detection in the short-circuit gate. Column order:
      // codec_name, profile, width, height, pix_fmt, color_space,
      // color_transfer, color_primaries, r_frame_rate, avg_frame_rate.
      await ff.ffprobe([
        "-v", "error",
        "-select_streams", "v:0",
        "-show_entries",
        "stream=codec_name,profile,width,height,pix_fmt,color_space,color_transfer,color_primaries,r_frame_rate,avg_frame_rate",
        "-of", "csv=p=0",
        inputName,
      ]);
      // v0.36-phase-B10.9 — separate ffprobe call for the FORMAT
      // section. format_name's value is comma-rich
      // ("mov,mp4,m4a,3gp,3g2,mj2" for MP4-family containers), so
      // folding it into the stream CSV would corrupt column splits
      // for every parse downstream. Cheaper than refactoring to
      // JSON parsing across log events.
      //
      // -of default=noprint_wrappers=1:nokey=1 emits the bare value
      // on a single line, no "format_name=" prefix, no section
      // wrapper. Just the value.
      formatProbeStartIndex = logLines.length;
      try {
        await ff.ffprobe([
          "-v", "error",
          "-show_entries", "format=format_name",
          "-of", "default=noprint_wrappers=1:nokey=1",
          inputName,
        ]);
      } catch {
        /* ignore — format_name is optional; falls back to null */
      }
    }
  } finally {
    try {
      ff.off("log", onLog);
    } catch {
      /* ignore */
    }
  }

  // v0.36-phase-B10.9 — split log capture into stream-call lines
  // (before formatProbeStartIndex) and format-call lines (after).
  // Negative index means no format call ran (fallback path); use
  // the whole buffer for stream parse.
  const streamLogTail =
    formatProbeStartIndex >= 0
      ? logLines.slice(0, formatProbeStartIndex)
      : logLines;
  const formatLogTail =
    formatProbeStartIndex >= 0 ? logLines.slice(formatProbeStartIndex) : [];

  // Extract format_name from its dedicated log slice. Filter out any
  // ffmpeg banner / version / configuration lines that may leak in
  // even with -v error (the wasm build occasionally emits a
  // "Press [q] to stop" hint or similar); we want the line that
  // looks like a container identifier list (lowercase, comma-rich,
  // no spaces, no '=' sign).
  let formatName: string | null = null;
  for (const raw of formatLogTail) {
    const line = raw.trim();
    if (!line) continue;
    if (/[=\s]/.test(line)) continue;
    if (!/^[a-z0-9,_-]+$/i.test(line)) continue;
    formatName = line;
    break;
  }

  // Parse strategy: try CSV form first (single-line comma-separated
  // columns matching the -show_entries arg above), then fall back
  // to "Stream #...: Video: <codec>, ..., WxH" line produced by
  // `ffmpeg -i`. The CSV path is the happy path; the -i fallback
  // only fires when this build of ffmpeg.wasm doesn't expose
  // ffprobe.
  //
  // v0.36-phase-B10.8 — column-split parse. Previous regex
  // `([a-z0-9]+),(\d+),(\d+)` was too tight for the new 8-column
  // output. We find the line that looks like CSV (starts with an
  // identifier + comma) and split. ffprobe writes empty fields as
  // empty strings between commas, not "N/A" — null for missing.
  //
  // v0.36-phase-B10.9 — CSV now has 10 columns (added r_frame_rate
  // and avg_frame_rate at positions 8 and 9). Same column-split
  // mechanism; just two more indices to read.
  const joined = streamLogTail.join("\n");
  const csvLine = joined
    .split("\n")
    .map((s) => s.trim())
    .find((s) => /^[a-z0-9_]+,/i.test(s));
  if (csvLine) {
    const cols = csvLine.split(",").map((s) => s.trim());
    return {
      codec: cols[0] ? cols[0].toLowerCase() : null,
      videoProfile: cols[1] || null,
      width: cols[2] ? Number(cols[2]) : null,
      height: cols[3] ? Number(cols[3]) : null,
      pixFmt: cols[4] || null,
      colorSpace: cols[5] || null,
      colorTransfer: cols[6] || null,
      colorPrimaries: cols[7] || null,
      // v0.36-phase-B10.9 — rationals as raw strings; parseRational()
      // upstream of the gate does the float math.
      rFrameRate: cols[8] || null,
      avgFrameRate: cols[9] || null,
      formatName,
    };
  }
  // ffmpeg -i fallback parser. Stderr line typically carries codec
  // + dims + pix_fmt; color fields are usually omitted. Return null
  // for the HDR-detection fields — isHDRSource treats null as
  // "unknown, assume SDR" (safe default; mislabeled HDR is rare).
  // v0.36-phase-B10.9 — rFrameRate/avgFrameRate also null on this
  // path; parseRational(null) returns null, isCFR treats that as
  // "assume CFR" (safe default for the -i fallback's better-than-
  // nothing parse).
  const streamMatch = joined.match(
    /Stream\s+#\d+:\d+(?:\[\w+\])?(?:\([^)]*\))?:\s*Video:\s*([a-z0-9]+)[^\n,]*,\s*([a-z0-9]+)[^,]*,\s*(\d+)x(\d+)/i,
  );
  if (streamMatch) {
    return {
      codec: streamMatch[1].toLowerCase(),
      videoProfile: null,
      width: Number(streamMatch[3]),
      height: Number(streamMatch[4]),
      pixFmt: streamMatch[2] || null,
      colorSpace: null,
      colorTransfer: null,
      colorPrimaries: null,
      rFrameRate: null,
      avgFrameRate: null,
      formatName,
    };
  }
  // No match — treat as "needs transcode" (safe default: a probe
  // failure means we can't be sure the file is Chrome-decodable, so
  // we run the transcode rather than risk a black preview).
  return {
    codec: null,
    videoProfile: null,
    width: null,
    height: null,
    pixFmt: null,
    colorSpace: null,
    colorTransfer: null,
    colorPrimaries: null,
    rFrameRate: null,
    avgFrameRate: null,
    formatName,
  };
}

// v0.36-phase-B10.8 — HDR detection. See identical helper in
// apps/export-worker/src/exportReel.ts for rationale; deliberate
// duplication (small function, changes infrequently, no shared
// types module to host it without a wider refactor).
function isHDRSource(probe: ProbeResult): boolean {
  if (probe.pixFmt && /p10/i.test(probe.pixFmt)) return true;
  if (probe.colorTransfer === "smpte2084") return true;
  if (probe.colorTransfer === "arib-std-b67") return true;
  if (probe.colorPrimaries === "bt2020") return true;
  return false;
}

// v0.36-phase-B10.9 — parse ffprobe's rational frame-rate strings.
// Identical to the worker-side helper in
// apps/export-worker/src/exportReel.ts. See that file for full
// rationale; the duplication is intentional (small function, no
// shared module to host it without a wider refactor).
function parseRational(s: string | null): number | null {
  if (!s) return null;
  const parts = s.split("/");
  if (parts.length !== 2) return null;
  const num = Number(parts[0]);
  const den = Number(parts[1]);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
  return num / den;
}

// v0.36-phase-B10.8 — module-level cache so we probe the wasm
// build's filter list at most once per page lifetime. null means
// "not yet probed"; once probed, result is sticky for the session.
let _tonemapSupport: boolean | null = null;

async function detectTonemapSupport(ff: FFmpegHandle): Promise<boolean> {
  if (_tonemapSupport !== null) return _tonemapSupport;
  const logLines: string[] = [];
  const onLog = ({ message }: { message: string }) => logLines.push(message);
  ff.on("log", onLog);
  try {
    // ffmpeg -filters exits 0 on a successful filter list dump. The
    // try/catch here is defensive against the rare case that the
    // wasm build aborts on no-input invocations (some older builds);
    // catching the throw lets us still inspect logLines for partial
    // output before falling back to "no zscale support".
    await ff.exec(["-filters"]);
  } catch {
    /* see comment above — partial logLines may still let us detect */
  } finally {
    try {
      ff.off("log", onLog);
    } catch {
      /* ignore */
    }
  }
  _tonemapSupport = logLines.some((l) => /\btonemap\b/.test(l));
  return _tonemapSupport;
}

// ─── Extension helper ───────────────────────────────────────────────
//
// MIME → file extension table. Covers the formats the browser file
// picker accepts for video uploads via the master file input
// (InlinePaneAssetSlot, AssetsStep, ReplaceMasterModal). Anything
// else falls back to .mp4 — ffmpeg's demuxer can usually figure it
// out from the container header even with a wrong extension, but
// the right one helps it pick the fastest demuxer first.

function extensionFor(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes("quicktime")) return ".mov";
  if (m.includes("webm")) return ".webm";
  if (m.includes("x-matroska")) return ".mkv";
  if (m.includes("3gpp")) return ".3gp";
  if (m.includes("mp4")) return ".mp4";
  // Some older recordings declare video/x-msvideo (.avi) or
  // application/octet-stream. Fall back to mp4 — wrong but safe.
  return ".mp4";
}

// ─── Capability probe ───────────────────────────────────────────────
//
// Surfaces the same SharedArrayBuffer / WebAssembly structural check
// as mp4Transcode.ts. The piece store consults this BEFORE scheduling
// runMasterNormalize — when unsupported, we skip the runner entirely
// and leave masterFootage.exportMasterStatus === undefined, which
// blobUrlForReel.ts treats as "use fileRef" (no warning surfaced,
// same as a legacy piece). Trying to run the normalizer in an
// environment without SharedArrayBuffer would just produce a
// confusing failure banner — the user can't fix it without server-
// side config (COOP/COEP headers).

export function isMasterNormalizeSupported(): boolean {
  if (typeof WebAssembly === "undefined") return false;
  if (typeof SharedArrayBuffer === "undefined") return false;
  return true;
}
