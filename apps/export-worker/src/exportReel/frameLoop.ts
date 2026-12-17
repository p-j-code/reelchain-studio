// apps/export-worker/src/exportReel/frameLoop.ts
//
// v0.38-phaseC1 — extracted from exportReel.ts. Concern: the
// per-frame capture loop, the end-of-loop page-timing snapshot read,
// and the abort plumbing the orchestrator hands in via abortSignal.
//
// Also defines ExportAbortedError (thrown from this file) and the
// wirePageLogs helper (used only by the orchestrator at page-create
// time, but kept here because it's frame-loop-adjacent and has no
// other natural home).
//
// Sibling import policy: only ./timing is imported (for TIMING_ENABLED
// gate, PageTimingSnapshot type, WorkerTimingState type, and
// takeResourceSnapshot). No other sibling imports.

import fs from "node:fs/promises";
import path from "node:path";
import type { Page } from "playwright";
import type { InternalExportJob } from "../types.js";
import {
  TIMING_ENABLED,
  takeResourceSnapshot,
  type PageTimingSnapshot,
  type WorkerTimingState,
} from "./timing.js";

// Per-frame file naming. Same value as stagingMaster.ts's FRAME_PAD.
// Kept local here for the same reason — one integer doesn't justify
// a shared constants file, and the surface area for accidental drift
// is small (both sites use FRAME_PAD only inside .padStart() and the
// /%0Nd/ ffmpeg pattern).
const FRAME_PAD = 6;

// v0.36-phase-B9 fix-B3 — JPEG frame format.
//
// PNG at 1080×1920 takes ~80-150ms to encode in headless Chrome on
// M-series MacBook (much higher on Celeron N5095 NAS); CDP then
// transports the bytes back over the WebSocket which adds another
// ~50-100ms per frame. Switching to JPEG quality 92 cuts the encode
// to ~15-30ms (M-series) / ~50-80ms (N5095) and the transferred
// bytes by 60-75%. Quality 92 is visually indistinguishable from
// PNG for video content (small subjective tests by Prem before B9
// ship: split-scene cookbook reels, comparison-card scenes,
// solid-color title cards — all rendered identically at 92 vs PNG).
//
// FRAME_EXT and FRAME_QUALITY are constants rather than env vars
// because changing format mid-export breaks mux (framePattern needs
// to match what was written). If you want PNG for some reason (true
// lossless for archival, frame-by-frame inspection), revert this
// commit; the rest of B9 is decoupled.
const FRAME_EXT = "jpg";
const FRAME_QUALITY = 92;
const SCREENSHOT_TYPE: "jpeg" | "png" = "jpeg";

// Cadence for the periodic resource snapshot inside the loop. Runs
// at the top of frames N=500, 1000, 1500, ... — bounded /proc reads,
// ~5 ms each, ~10 samples over a 2-min reel.
const RESOURCE_SAMPLE_EVERY = 500;

/**
 * Thrown by `runFrameLoop` when the abort signal fires during the
 * frame loop. The orchestrator catches it and writes a failedReason
 * the web app can surface. Re-exported from exportReel/index.ts so
 * the public API (apps/export-worker/src/exportReel.ts shim)
 * doesn't change.
 *
 * Defined here because this is the only file that throws it; the
 * boundary rule then lets the orchestrator and frameLoop coexist
 * without a cycle (orchestrator imports it from here; nothing else
 * here needs the orchestrator).
 */
export class ExportAbortedError extends Error {
  constructor(
    public readonly atFrame: number,
    public readonly totalFrames: number,
  ) {
    super(`AbortError: export cancelled at frame ${atFrame}/${totalFrames}`);
    this.name = "ExportAbortedError";
  }
}

/** Wire page-side diagnostics into the worker log so any warnings,
 *  errors, page exceptions, or failed sub-resource requests during
 *  the export show up in the same stream as the worker's own logs.
 *  Called once at page creation, before `page.goto`. */
export function wirePageLogs(page: Page, log: (msg: string) => void) {
  page.on("console", (msg) => {
    const type = msg.type();
    if (type === "warning" || type === "error" || type === "info") {
      log(`[page:${type}] ${msg.text()}`);
    }
  });
  page.on("pageerror", (err) => log(`[page:exception] ${err.message}`));
  page.on("requestfailed", (req) =>
    log(`[page:netfail] ${req.url()} ${req.failure()?.errorText ?? ""}`),
  );
}

export interface FrameLoopArgs {
  page: Page;
  job: InternalExportJob;
  framesDir: string;
  totalFrames: number;
  fps: number;
  chromePid: number | null;
  workerTiming: WorkerTimingState;
  abortSignal?: AbortSignal;
  onProgress?: (pctZeroToOne: number) => void;
  log: (msg: string) => void;
}

/**
 * Drive the headless browser frame-by-frame. For each frame index i:
 *   1. (Optional) bail with ExportAbortedError if abortSignal fired.
 *   2. Tell the page hook to seek master + freeze animations + seek
 *      panes for time t = i / fps.
 *   3. Screenshot the page (JPEG q=92) into framesDir/NNNNNN.jpg.
 *   4. Sample frame size every 30 frames; sample /proc resources
 *      every RESOURCE_SAMPLE_EVERY frames (both gated on TIMING_ENABLED).
 *   5. Log a progress line at most every ~2 s and call onProgress().
 *
 * After the loop, reads `window.__reelchainExportTimingSnapshot`
 * (once) and takes the final "end" resource snapshot — both gated on
 * TIMING_ENABLED. Stashes the page snapshot on `workerTiming.pageSnap`
 * for the orchestrator's [summary] line.
 *
 * Returns the captureMs the orchestrator uses for the post-mux log
 * and the ExportResult struct.
 */
export async function runFrameLoop(
  args: FrameLoopArgs,
): Promise<{ captureMs: number }> {
  const {
    page,
    framesDir,
    totalFrames,
    fps,
    chromePid,
    workerTiming,
    abortSignal,
    onProgress,
    log,
  } = args;

  const captureStart = Date.now();
  let lastProgressLog = 0;
  for (let i = 0; i < totalFrames; i++) {
    // Cheap, allocation-free check at the top of every iteration.
    // Paired with the onAbort force-close above, this gives us
    // sub-frame cancellation latency: if abort fires mid-frame the
    // screenshot rejects via "Target closed" and we catch on the
    // next iteration's top; if it fires between frames we throw
    // here without ever asking Chrome to render another one.
    if (abortSignal?.aborted) {
      throw new ExportAbortedError(i, totalFrames);
    }
    const t = i / fps;

    // v0.36-phase-B7 — Phase 0 timing brackets. `performance.now()`
    // is sub-microsecond precision on modern Node; the two calls
    // per frame add ~2µs and only run when TIMING_ENABLED.
    const tSetTime = TIMING_ENABLED ? performance.now() : 0;
    await page.evaluate(
      (time) => window.__reelchainExportWorker.setTime(time),
      t,
    );
    if (TIMING_ENABLED) {
      workerTiming.setTimeMsTotal += performance.now() - tSetTime;
    }

    const outPath = path.join(
      framesDir,
      `${String(i).padStart(FRAME_PAD, "0")}.${FRAME_EXT}`,
    );
    const tShot = TIMING_ENABLED ? performance.now() : 0;
    // v0.36-phase-B9 fix-B3 — JPEG capture. The `omitBackground:
    // false` option from the PNG path is silently ignored by
    // Playwright for JPEG (JPEG has no alpha channel; opaque
    // background is implicit). `quality` is JPEG-only.
    await page.screenshot({
      path: outPath,
      type: SCREENSHOT_TYPE,
      quality: FRAME_QUALITY,
    });
    if (TIMING_ENABLED) {
      workerTiming.screenshotMsTotal += performance.now() - tShot;
      // Sample frame size occasionally — every 30 frames = 120
      // samples over a 2-min export. Avoids stat'ing every frame
      // which would add measurable I/O on the NAS HDD path
      // (cross-talk with H5).
      if (i % 30 === 0) {
        try {
          const st = await fs.stat(outPath);
          workerTiming.frameBytesTotal += st.size;
        } catch {
          /* skip; not measurement-critical */
        }
      }
    }

    // v0.36-phase-B7 — periodic resource snapshot. Runs at the
    // top of frames N=500, 1000, 1500, ... Bounded /proc reads;
    // ~5 ms each, ~10 samples over a 2-min reel.
    if (
      TIMING_ENABLED &&
      i > 0 &&
      i % RESOURCE_SAMPLE_EVERY === 0
    ) {
      await takeResourceSnapshot(
        `frame${i}`,
        workerTiming,
        chromePid,
        framesDir,
        log,
      );
    }

    const now = Date.now();
    if (now - lastProgressLog > 2000) {
      const pct = (i + 1) / totalFrames;
      log(
        `frame ${i + 1}/${totalFrames} (${(pct * 100).toFixed(0)}%) — ` +
          `${((now - captureStart) / (i + 1)).toFixed(0)} ms/frame avg`,
      );
      onProgress?.(pct);
      lastProgressLog = now;
    }
  }

  // v0.36-phase-B7 — Phase 0. Read the page-side timing snapshot
  // ONCE, after the frame loop completes, before context.close().
  // One CDP round-trip total, no perturbation of the per-frame
  // measurement.
  if (TIMING_ENABLED) {
    try {
      const pageSnap = (await page.evaluate(
        () => window.__reelchainExportTimingSnapshot,
      )) as PageTimingSnapshot;
      // Take end-of-capture resource snapshot before closing the
      // browser (so we can read chrome's RSS one last time).
      await takeResourceSnapshot(
        "end",
        workerTiming,
        chromePid,
        framesDir,
        log,
      );
      // Stash the page snapshot on workerTiming for the post-mux
      // [summary] emit. Now a real optional field on
      // WorkerTimingState — no cast needed.
      workerTiming.pageSnap = pageSnap;
    } catch (err) {
      log(
        `[timing] WARNING: failed to read page snapshot: ${(err as Error).message}`,
      );
    }
  }

  const captureMs = Date.now() - captureStart;
  return { captureMs };
}
