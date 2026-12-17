// apps/export-worker/src/exportReel/timing.ts
//
// v0.38-phaseC1 — extracted from exportReel.ts. Concern: optional
// wall-clock instrumentation that the worker emits when
// EXPORT_TIMING_LOG=1 is set in the environment.
//
// Imports only node builtins and the MuxTimingSnapshot type from
// ../mux.js. No sibling imports.
//
// ════════════════════════════════════════════════════════════════
// v0.36-phase-B7 — Phase 0 instrumentation helpers
// ════════════════════════════════════════════════════════════════
//
// All three helpers below (takeResourceSnapshot, emitSummaryLine,
// the optional createWorkerTiming factory) are no-op-on-disabled by
// virtue of their call sites in exportReel/index.ts being gated on
// TIMING_ENABLED. They are extracted here only to keep the
// orchestrator readable — they have no test surface beyond the
// smoke test in tests/v36_phaseB7_workerExportTiming.smoke.mjs.

import fs from "node:fs/promises";
import path from "node:path";
import type { MuxTimingSnapshot } from "../mux.js";

// v0.36-phase-B7 — Phase 0 wall-clock instrumentation. When unset
// (default), every timing branch in this file short-circuits to a
// no-op and the export runs byte-identically to the pre-patch path.
// Enabled with `docker run -e EXPORT_TIMING_LOG=1 ...`. See
// CHANGELOG-v0.36-phase-B7-worker-export-walltime-instrumentation.md
// for the measurement spec and the hypothesis table the numbers
// feed into.
export const TIMING_ENABLED = process.env.EXPORT_TIMING_LOG === "1";

/** Snapshot read from the page hook after the frame loop completes.
 *  Mirrors the `window.__reelchainExportTimingSnapshot` shape inside
 *  PAGE_HOOK_SCRIPT. All ms values are accumulators that the hook
 *  adds to at every setTime call; this is the final tally read once
 *  per export, after the last frame. */
export interface PageTimingSnapshot {
  masterSeekMs: number;
  animsFreezeMs: number;
  panesSeekMs: number;
  rafWaitMs: number;
  /** Count of pane seeks (clones + others) where the 500 ms
   *  `setTimeout` fallback in `seekTo` won the race against the
   *  `seeked` event. High values are the H1 signal — see the
   *  Phase 0 diagnostic doc §2. */
  panesTimeouts: number;
  /** v0.36-phase-B10 — Count of frames where the master `<img>` was
   *  not in a loaded/decoded state (`img.complete === false`) at the
   *  moment of the src swap. After B10 the master visual layer is no
   *  longer a `<video>` driven by `currentTime` seeks — it is an
   *  `<img>` whose `src` swaps between pre-extracted JPEG frames. The
   *  src assignment is synchronous, but the actual decode happens
   *  asynchronously; on a hot file-system cache `img.complete` is true
   *  within the same microtask, on a cold cache it briefly returns
   *  false. Phase 2's rAF wait gives the load time to settle before
   *  the screenshot. Non-zero here is *not* a smoking gun — it just
   *  indicates the cache was cold for that frame. The hard failure
   *  signal is `img.complete === true && img.naturalWidth === 0`
   *  (load actually failed — the JPEG file is missing or corrupt),
   *  which is also counted here.
   *
   *  Pre-B10 (B9.1) this counter tracked Phase 1 master-seek setTimeout
   *  fallback firings. After B10 there is no Phase 1 setTimeout because
   *  there is no seek. The field NAME and the [summary] line shape are
   *  preserved so log-parsers don't have to change; only the semantics
   *  did. On a healthy export this should sit at 0. */
  masterTimeouts: number;
  /** WebGL renderer string from `getParameter(UNMASKED_RENDERER)`.
   *  "SwiftShader" / "ANGLE (Software Rasterizer)" / empty → H2
   *  software-raster signal. Hardware iGPU on a NAS would read
   *  something like "ANGLE (Intel, Intel(R) UHD Graphics, ...)". */
  webglRenderer: string;
}

// `WorkerTimingState` shapes the workerTiming object exportReel
// builds inline. Mirrors the structure 1:1 — the inline object is
// the source of truth; this type exists so the helpers don't need
// individual parameter lists.
export interface WorkerTimingState {
  setTimeMsTotal: number;
  screenshotMsTotal: number;
  frameBytesTotal: number;
  chromeMaxRssMb: number;
  swapCachedStartMb: number;
  swapCachedEndMb: number;
  workDirPeakBytes: number;
  /** Page-side timing snapshot, read once via page.evaluate after
   *  the frame loop completes. Populated by exportReel when
   *  TIMING_ENABLED; consumed by emitSummaryLine. null when the
   *  page snapshot read failed (logged as a warning, summary still
   *  emits with what worker-side numbers exist). */
  pageSnap?: PageTimingSnapshot | null;
}

/** v0.38-phaseC1 — factory for the inline workerTiming object the
 *  orchestrator (and runFrameLoop) accumulate into. Centralised so a
 *  future field addition lands in one place rather than two.
 *
 *  The `as PageTimingSnapshot | null` annotation on pageSnap is
 *  required because TS would otherwise infer the literal type `null`
 *  and reject the later assignment of a PageTimingSnapshot — same
 *  reason the pre-C1 inline object carried that cast. */
export function createWorkerTiming(): WorkerTimingState {
  return {
    setTimeMsTotal: 0,
    screenshotMsTotal: 0,
    frameBytesTotal: 0,
    /** Maximum resident set size observed for the browser child
     *  process. Sampled at the resource-snapshot cadence
     *  (every RESOURCE_SAMPLE_EVERY frames + start + end). */
    chromeMaxRssMb: 0,
    /** Set true by takeResourceSnapshot once at start; reads from
     *  /proc/meminfo. Tracks the rise across the export window;
     *  large positive deltas at end-of-export support H6 (memory
     *  pressure). Megabytes. */
    swapCachedStartMb: 0,
    swapCachedEndMb: 0,
    /** Bytes used in workDir at peak (sampled at the cadence).
     *  Tracks the frame-PNG write tail; high values cross-check
     *  H5. */
    workDirPeakBytes: 0,
    /** Page-side timing snapshot, read once via page.evaluate after
     *  the frame loop completes. Populated by the snapshot-read
     *  block in runFrameLoop; consumed by emitSummaryLine via the
     *  `pageSnap` parameter. null when the page snapshot read
     *  failed (logged as a warning, summary still emits with what
     *  worker-side numbers exist). The `as` annotation is required
     *  because TS would otherwise infer the literal type `null` and
     *  reject the later assignment of a PageTimingSnapshot. */
    pageSnap: null as PageTimingSnapshot | null,
  };
}

/**
 * Read /proc/meminfo + /proc/<chromePid>/status + workDir size, fold
 * the results into `workerTiming`. Called at start, every N frames
 * (RESOURCE_SAMPLE_EVERY in the loop), and end. Three /proc reads
 * + one fs.stat per call; <10 ms total per snapshot.
 */
export async function takeResourceSnapshot(
  label: string,
  workerTiming: WorkerTimingState,
  chromePid: number | null,
  framesDir: string,
  log: (msg: string) => void,
): Promise<void> {
  let chromeRssMb = 0;
  let memAvailableMb = 0;
  let swapCachedMb = 0;
  let workDirBytes = 0;

  // Chrome RSS — /proc/<pid>/status VmRSS field. Kilobytes in proc;
  // convert to MB. Silently skip if pid lookup failed or the
  // process has already exited (label === "end" race).
  if (chromePid !== null) {
    try {
      const status = await fs.readFile(`/proc/${chromePid}/status`, "utf8");
      const m = status.match(/^VmRSS:\s+(\d+)\s*kB/m);
      if (m) {
        chromeRssMb = Math.round(parseInt(m[1], 10) / 1024);
        if (chromeRssMb > workerTiming.chromeMaxRssMb) {
          workerTiming.chromeMaxRssMb = chromeRssMb;
        }
      }
    } catch {
      /* process gone or not accessible; skip */
    }
  }

  // /proc/meminfo — MemAvailable and SwapCached. Both in kB.
  try {
    const meminfo = await fs.readFile("/proc/meminfo", "utf8");
    const memAvail = meminfo.match(/^MemAvailable:\s+(\d+)\s*kB/m);
    const swapCached = meminfo.match(/^SwapCached:\s+(\d+)\s*kB/m);
    if (memAvail) memAvailableMb = Math.round(parseInt(memAvail[1], 10) / 1024);
    if (swapCached) swapCachedMb = Math.round(parseInt(swapCached[1], 10) / 1024);
  } catch {
    /* /proc not available (non-Linux dev box); skip */
  }

  // workDir disk footprint — sum frame file sizes. Cheap on local fs
  // (readdir + stat per entry); the cadence (every 500 frames) keeps
  // total cost negligible vs the capture loop.
  try {
    const entries = await fs.readdir(framesDir);
    for (const name of entries) {
      try {
        const st = await fs.stat(path.join(framesDir, name));
        workDirBytes += st.size;
      } catch {
        /* file unlinked mid-read; skip */
      }
    }
    if (workDirBytes > workerTiming.workDirPeakBytes) {
      workerTiming.workDirPeakBytes = workDirBytes;
    }
  } catch {
    /* framesDir transiently inaccessible; skip */
  }

  // SwapCached at start vs end is the H6 signal — if it grows during
  // the export, chrome's heap is being paged. We track start + end
  // separately rather than max so the delta is preserved.
  if (label === "start") workerTiming.swapCachedStartMb = swapCachedMb;
  if (label === "end") workerTiming.swapCachedEndMb = swapCachedMb;

  log(
    `[timing:resource ${label}] chromeRSS=${chromeRssMb}MB ` +
      `memAvail=${memAvailableMb}MB swapCached=${swapCachedMb}MB ` +
      `workDir=${(workDirBytes / 1024 / 1024).toFixed(1)}MB`,
  );
}

/**
 * Emit the unified `[summary]` log line. This is the artifact
 * Phase 0.5 reads — see CHANGELOG-v0.36-phase-B7-...md §3.5 for
 * the format spec and §4 for the disambiguation table mapping
 * specific field-value ranges to specific hypotheses.
 *
 * Field set: matches §3.5 of the diagnostic. Keep changes here in
 * sync with the smoke test's field-set assertion
 * (tests/v36_phaseB7_workerExportTiming.smoke.mjs Part 3).
 */
export function emitSummaryLine(input: {
  reelId: string;
  durationSec: number;
  totalFrames: number;
  captureMs: number;
  muxMs: number;
  workerTiming: WorkerTimingState;
  pageSnap: PageTimingSnapshot | null;
  muxTiming: MuxTimingSnapshot | undefined;
  log: (msg: string) => void;
}): void {
  const {
    reelId,
    durationSec,
    totalFrames,
    captureMs,
    muxMs,
    workerTiming,
    pageSnap,
    muxTiming,
    log,
  } = input;

  const avgSetTime =
    totalFrames > 0
      ? Math.round(workerTiming.setTimeMsTotal / totalFrames)
      : 0;
  const avgScreenshot =
    totalFrames > 0
      ? Math.round(workerTiming.screenshotMsTotal / totalFrames)
      : 0;

  const ps = pageSnap || {
    masterSeekMs: 0,
    animsFreezeMs: 0,
    panesSeekMs: 0,
    rafWaitMs: 0,
    panesTimeouts: 0,
    // v0.36-phase-B9.1 — fallback default for masterTimeouts when
    // pageSnap is null (page-side hook failed to populate the
    // snapshot before we read it). Real exports should always have
    // pageSnap populated; this is defensive.
    masterTimeouts: 0,
    webglRenderer: "",
  };
  const avgMaster =
    totalFrames > 0 ? Math.round(ps.masterSeekMs / totalFrames) : 0;
  const avgAnims =
    totalFrames > 0 ? Math.round(ps.animsFreezeMs / totalFrames) : 0;
  const avgPanes =
    totalFrames > 0 ? Math.round(ps.panesSeekMs / totalFrames) : 0;
  const avgRaf =
    totalFrames > 0 ? Math.round(ps.rafWaitMs / totalFrames) : 0;

  // gpuPath summary — software-classify on common SwiftShader /
  // software-renderer substrings. Used only for the [summary]
  // line; the raw `webglRenderer` string is also emitted so the
  // reader can verify the classification.
  const isSoftware =
    /swiftshader|software rasterizer|llvmpipe/i.test(ps.webglRenderer) ||
    ps.webglRenderer === "";
  const gpuPath = isSoftware ? "software" : "hardware";

  const muxExtractMs = muxTiming?.extractAudioMs ?? 0;
  const muxEncodeMs = muxTiming?.encodeMs ?? 0;
  const ffmpegFps =
    muxTiming && Number.isFinite(muxTiming.ffmpegFps)
      ? muxTiming.ffmpegFps.toFixed(1)
      : "n/a";

  const swapDelta =
    workerTiming.swapCachedEndMb - workerTiming.swapCachedStartMb;
  const workDirPeakMb = Math.round(
    workerTiming.workDirPeakBytes / 1024 / 1024,
  );
  const avgFrameBytes =
    workerTiming.frameBytesTotal > 0 && totalFrames > 0
      ? Math.round(
          workerTiming.frameBytesTotal / Math.max(1, Math.floor(totalFrames / 30)),
        )
      : 0;

  // Single-line, parser-friendly. Phase 0.5 reads stdout and
  // greps `^\[summary\] `. Fields are space-separated key=value;
  // no quotes (no field value contains spaces by construction
  // — webglRenderer is replaced with the classification + length).
  log(
    `[summary] reel=${reelId} ` +
      `dur=${durationSec.toFixed(1)}s frames=${totalFrames} ` +
      `wall=${((captureMs + muxMs) / 1000).toFixed(1)}s ` +
      `capture.total=${(captureMs / 1000).toFixed(1)}s ` +
      `setTime.avg=${avgSetTime}ms ` +
      `screenshot.avg=${avgScreenshot}ms ` +
      `master.avg=${avgMaster}ms ` +
      `master.timeouts=${ps.masterTimeouts} ` +
      `anims.avg=${avgAnims}ms ` +
      `panes.avg=${avgPanes}ms ` +
      `panes.timeouts=${ps.panesTimeouts} ` +
      `raf.avg=${avgRaf}ms ` +
      `mux.extractAudioMs=${muxExtractMs} ` +
      `mux.encodeMs=${muxEncodeMs} ` +
      `mux.ffmpegFps=${ffmpegFps} ` +
      `chromeMaxRSS=${workerTiming.chromeMaxRssMb}MB ` +
      `workDirPeak=${workDirPeakMb}MB ` +
      `swapCachedDelta=${swapDelta}MB ` +
      `frameBytes.avg=${avgFrameBytes} ` +
      `gpuPath=${gpuPath} ` +
      `webglRendererLen=${ps.webglRenderer.length}`,
  );
  // The full webgl renderer string can contain spaces (e.g. "ANGLE
  // (Intel, Intel(R) UHD Graphics, OpenGL 4.5)") so it gets its
  // own log line, not folded into the parser-friendly summary.
  if (ps.webglRenderer) {
    log(`[summary:webgl] ${ps.webglRenderer}`);
  }
}
