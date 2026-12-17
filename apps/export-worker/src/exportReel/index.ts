// apps/export-worker/src/exportReel/index.ts
//
// THE ONLY EXPORT PRIMITIVE THAT GUARANTEES PREVIEW PARITY:
//
//   1. Open the SAME baked HTML the iframe preview uses, in a real
//      headless Chrome at the SAME viewport.
//   2. Before navigation, inject the page-side hook via Playwright's
//      addInitScript. This sets window.__reelchainExportMode = "worker"
//      (which the canonical player script reads to bail out) and
//      installs window.__reelchainExportWorker with the API the worker
//      drives. The worker is fully self-contained — no bake-time
//      injection of hook code into the reel HTML is required.
//   3. For each frame t, drive `document.getAnimations()` to set
//      `currentTime = t * 1000` on every CSS / WAAPI animation.
//   4. Seek every <video> to its scene-local time. Await `seeked`.
//   5. `page.screenshot()` — captures Chrome's compositor output.
//   6. Mux the JPEG sequence + master audio with ffmpeg.
//
// ════════════════════════════════════════════════════════════════
// v0.38-phaseC1 — module decomposition.
// ════════════════════════════════════════════════════════════════
//
// This file used to be a ~3000-line monolith. C1 split it into the
// focused modules listed in the imports below. The orchestration —
// setup, player-version check, browser launch, init scripts, navigate,
// frame loop, mux, summary — stays here; every concern that has a
// named theme (master staging, HTML mutations, asset staging, frame
// loop, timing, pid resolution, html injection) lives in its own
// sibling module under exportReel/.
//
// The shim at apps/export-worker/src/exportReel.ts re-exports
// exportReel + ExportAbortedError + ExportContext + PageTimingSnapshot
// so every consumer outside this directory (queue.ts, the smoke
// tests, etc.) sees the same surface as pre-C1.

import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import { dirname, resolve } from "node:path";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser } from "playwright";
import { config } from "../config.js";
import type { ExportResult, InternalExportJob } from "../types.js";
import { muxFramesToMp4, type MuxTimingSnapshot } from "../mux.js";

import { stageMaster } from "./stagingMaster.js";
import { stageAssets } from "./stagingAssets.js";
import { applyHtmlMutations } from "./stagingHtml.js";
import { resolveChromePid } from "./pidResolver.js";
import {
  TIMING_ENABLED,
  createWorkerTiming,
  emitSummaryLine,
  takeResourceSnapshot,
  type PageTimingSnapshot,
} from "./timing.js";
import {
  ExportAbortedError,
  runFrameLoop,
  wirePageLogs,
} from "./frameLoop.js";

// Re-export public types/classes that consumers (and the shim) need.
// PageTimingSnapshot is re-exported so pageGlobals.d.ts's pre-C1
// `import type { PageTimingSnapshot } from "./exportReel.js"` keeps
// resolving cleanly through the shim.
export { ExportAbortedError } from "./frameLoop.js";
export type { PageTimingSnapshot } from "./timing.js";

// ESM has no native __dirname; reconstruct it from import.meta.url so
// readFileSync below can resolve pageHook.js relative to this file's
// location (src/exportReel/ in dev, dist/exportReel/ in production).
const __dirname = dirname(fileURLToPath(import.meta.url));

const CHROME_ARGS = [
  "--autoplay-policy=no-user-gesture-required",
  "--disable-dev-shm-usage",
  "--no-sandbox",
  "--disable-background-timer-throttling",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
];

export interface ExportContext {
  workDir: string;
  log: (msg: string) => void;
  onProgress?: (pctZeroToOne: number) => void;
  /** When fired, the frame loop checks before every iteration and
   *  throws an AbortError. The browser is also force-closed so any
   *  in-flight `page.screenshot()` rejects immediately (a single
   *  screenshot at 1080×1920 can take 150+ ms; we don't want to wait
   *  it out). Set by queue.ts; reachable from the HTTP layer via
   *  `POST /jobs/:id/cancel`. */
  abortSignal?: AbortSignal;
}

/**
 * Page-side hook script. Injected by Playwright via addInitScript BEFORE
 * any of the baked reel HTML's own scripts run. Responsibilities:
 *
 *   1. Hide the baked-in player chrome (.hud, .controls, #progressFill)
 *      via injected CSS — these are interactive controls meant for live
 *      preview, never for the exported video.
 *
 *   2. Install window.__reelchainExportWorker — the API the worker
 *      drives over Playwright's page.evaluate to seek video + freeze
 *      animations per frame.
 *
 * Critically, this hook does NOT bail the canonical player script. The
 * canonical script's `updateOnTime` handler is what toggles `.active`
 * on the right .scene-N element when master seeks. Without it, every
 * scene stays at `opacity: 0` and the export is black. We let the
 * canonical script do its job; we just take over animation timing.
 *
 * v0.38-phaseA1 — content moved out of an inline template literal into
 * its own pageHook.js file; readFileSync below picks it up. v0.38-phaseC1
 * — the resolved path is now relative to this orchestrator's directory
 * (src/exportReel/ or dist/exportReel/), since pageHook.js lives
 * alongside.
 */
const PAGE_HOOK_SCRIPT = readFileSync(
  resolve(__dirname, "pageHook.js"),
  "utf8",
);

export async function exportReel(
  job: InternalExportJob,
  ctx: ExportContext,
): Promise<ExportResult> {
  const fps = job.fps ?? 30;
  const width = job.width ?? 1080;
  const height = job.height ?? 1920;
  const crf = job.crf ?? 20;
  const totalFrames = Math.round(job.durationSec * fps);

  const framesDir = path.join(ctx.workDir, "frames");
  const stageDir = path.join(ctx.workDir, "stage");
  await fs.mkdir(framesDir, { recursive: true });
  await fs.mkdir(stageDir, { recursive: true });

  const stageHtmlPath = path.join(stageDir, "index.html");

  // v0.36-phase-B10.4 — Player script version detection.
  //
  // B10's worker-side fast path calls window.__reelchainPlayerSetActiveScene
  // every frame to drive .scene.active toggle, which in turn drives
  // caption rotation, pane media swaps, and per-scene CSS animations.
  // That function is exposed only by player script v5+ (PLAYER_SCRIPT_
  // VERSION in apps/web/src/lib/bakePlayerScript.ts). If the web app
  // wasn't rebuilt alongside the worker, it bakes a v4 (or older)
  // script that never exposes the function; the worker's typeof check
  // returns false; the per-frame call is silently skipped; scenes
  // never advance past whatever was active at page-load; the export
  // renders the scene-0 initial state for its entire duration with a
  // stuck caption.
  //
  // This was Prem's reel__34_.mp4 symptom — 80 seconds of pixel-
  // identical frames in the middle stretch, single unchanging caption,
  // master <img> swap happening invisibly because scene 0 didn't
  // include a visible master pane.
  //
  // The marker we look for is the JS comment '/*!rcplayer:vN*/' that
  // bakePlayerScript prepends to its canonical output. Regex captures
  // N as a number. No match → 0 (treat as "old, definitely needs
  // upgrade"). The match below is intentionally lax (no anchor) since
  // the marker can appear anywhere in the head/script section of the
  // staged HTML depending on bundler quirks.
  //
  // The synthetic-event compatibility fallback in PAGE_HOOK_SCRIPT
  // (see Phase 1 fast path below) handles v4 functionally — exports
  // still complete correctly. The warning here just makes the
  // operator aware that the web app should be rebuilt; the fallback
  // is not free (an extra dispatch per frame, plus the v4 script's
  // updateOnTime body does more work than v5's). Treating this as a
  // soft-fail rather than a hard error keeps Prem's exports moving
  // even mid-deploy.
  const playerVersionMatch = job.stageHtml.match(/\/\*!rcplayer:v(\d+)\*\//);
  const playerVersion = playerVersionMatch
    ? parseInt(playerVersionMatch[1], 10)
    : 0;
  if (playerVersion < 5) {
    ctx.log(
      "════════════════════════════════════════════════════════════",
    );
    ctx.log(
      `WARNING: stage HTML carries player script v${playerVersion || "unknown"}; B10 worker expects v5+.`,
    );
    ctx.log(
      "The web app (apps/web) needs to be rebuilt and redeployed alongside the worker.",
    );
    ctx.log(
      "Without v5, B10's scene-activation falls back to a synthetic-event compatibility",
    );
    ctx.log(
      "layer. Exports still complete correctly but with extra per-frame overhead.",
    );
    ctx.log(
      "════════════════════════════════════════════════════════════",
    );
  } else {
    ctx.log(`[B10.4] player script v${playerVersion} detected.`);
  }

  // ── Master staging ────────────────────────────────────────────────
  // Copy → ffprobe pre-flight → codec/container normalize → JPEG
  // pre-extract → HTML surgery (video → img). Returns the data the
  // init-script injection block below needs.
  const masterStaging = await stageMaster(
    job,
    stageDir,
    job.stageHtml,
    ctx.log,
    ctx.abortSignal,
  );

  // Write the post-master-staging HTML to disk so the file exists
  // even if a later step fails. The asset/polaroid/caption pass
  // below may rewrite it again.
  await fs.writeFile(stageHtmlPath, masterStaging.stageHtml, "utf8");

  // ── Pane asset staging ───────────────────────────────────────────
  // Copy each multipart-uploaded asset into stageDir at the relative
  // path the staged HTML references.
  await stageAssets(job, stageDir, ctx.log);

  // ── HTML mutations: polaroid + caption bake + validation ────────
  // Modifies the in-memory stage HTML; the rewrite to disk happens
  // below when at least one of the three input maps was non-empty.
  const finalStageHtml = await applyHtmlMutations(
    masterStaging.stageHtml,
    job,
    stageDir,
    ctx.log,
  );

  // Re-write the HTML one more time with all the asset / polaroid /
  // caption transformations applied. The original write (above the
  // assets block) was just so we can be confident the file exists
  // even if a later step fails; this rewrite is the authoritative
  // copy the browser will load.
  if (
    (job.assetManifest && job.assetManifest.length > 0) ||
    job.polaroidPathMap ||
    job.captionBake
  ) {
    await fs.writeFile(stageHtmlPath, finalStageHtml, "utf8");
  }

  const jobIdSegment = path.basename(ctx.workDir);
  const stageUrl = `${config.publicOrigin}/stage/${encodeURIComponent(jobIdSegment)}/index.html?exportMode=worker`;

  ctx.log(`launching chromium (channel=${config.chromeChannel || "bundled"})`);
  const browser: Browser = await chromium.launch({
    channel: config.chromeChannel || undefined,
    args: CHROME_ARGS,
    headless: true,
  });

  // ── Cancel plumbing ──────────────────────────────────────────────
  // If the abort signal fires mid-export, force-close the browser
  // immediately. A `page.screenshot()` at 1080×1920 can take 150+ ms,
  // so without this we'd wait up to a full frame before the loop's
  // abort-check ran. Closing the browser makes any in-flight await
  // (screenshot, evaluate, goto, waitForFunction) reject right away
  // with a "Target closed" error, which bubbles to the catch in
  // queue.ts and ends the job as failed.
  //
  // Bail early if the signal was already aborted before we got here
  // (e.g. user hit Cancel while the job was queued; the worker picked
  // it up anyway and the abort raced with the launch).
  if (ctx.abortSignal?.aborted) {
    await browser.close().catch(() => {});
    throw new ExportAbortedError(0, totalFrames);
  }
  const onAbort = () => {
    ctx.log("abort signalled — force-closing browser");
    browser.close().catch(() => {});
  };
  ctx.abortSignal?.addEventListener("abort", onAbort, { once: true });

  // v0.36-phase-B7 — Phase 0 worker-side timing accumulators. Defined
  // OUTSIDE the try block so the final [summary] log line (emitted
  // after the try/finally) has access to them. When TIMING_ENABLED
  // is false, these stay at zero and the [summary] emit at the end
  // is gated to skip entirely.
  const workerTiming = createWorkerTiming();
  /** PID of the Playwright-managed Chromium process. Resolved lazily
   *  after `browser.newContext()` returns since the browser process
   *  is fully launched by then. Stays null when TIMING_ENABLED is
   *  false. */
  let chromePid: number | null = null;

  let captureMs = 0;
  try {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 1,
      reducedMotion: "no-preference",
      bypassCSP: true,
    });

    // Inject scenesMeta FIRST so the hook can use it for scene-relative
    // animation time computation. If the job didn't include scenesMeta,
    // animations fall back to absolute-time freezing (likely produces
    // black scenes — log a warning so the cause is visible).
    if (job.scenesMeta && job.scenesMeta.length) {
      await context.addInitScript({
        content:
          "window.__reelchainExportSceneMeta = " +
          JSON.stringify(job.scenesMeta) +
          ";",
      });
    } else {
      ctx.log(
        "WARNING: job.scenesMeta is empty — animations will be frozen at absolute time, " +
          "which can produce black/invisible scenes when the reel has multiple scenes. " +
          "Pass scenesMeta from the client (see apps/web/src/steps/AssembleStep.tsx).",
      );
    }

    // v0.36-phase-B7 — Phase 0 instrumentation. Set the page-side
    // enable flag BEFORE PAGE_HOOK_SCRIPT runs so the hook's
    // timingEnabled() reads come back true throughout setTime. When
    // disabled, this block is skipped and the page hook's checks
    // all short-circuit. The flag is per-context — every page in
    // this context inherits it.
    if (TIMING_ENABLED) {
      await context.addInitScript({
        content: "window.__reelchainExportTimingEnabled = true;",
      });
    }

    // v0.36-phase-B10 — inject pre-extracted master frame URL list
    // and fps so PAGE_HOOK_SCRIPT's Phase 1 fast path can swap
    // img.src per frame. Set BEFORE PAGE_HOOK_SCRIPT addInitScript
    // below so the hook's setTime can read window.MASTER_FRAME_URLS
    // on every call. When the array is empty (pre-extract failed,
    // master video missing, etc.) the hook's Phase 1 falls back to
    // the legacy <video> path automatically — no separate branch
    // needed here. The list size for a 2-minute reel is ~3,600
    // strings of ~30 chars each = ~108 KB injected text; well under
    // any reasonable script-size cap.
    if (
      masterStaging.masterFrameUrls.length > 0 &&
      masterStaging.masterFrameFps > 0
    ) {
      const urlsJson = JSON.stringify(masterStaging.masterFrameUrls);
      await context.addInitScript({
        content:
          `window.MASTER_FRAME_URLS = ${urlsJson};` +
          `window.MASTER_FRAME_FPS = ${masterStaging.masterFrameFps};`,
      });
      ctx.log(
        `B10 injected MASTER_FRAME_URLS (count=${masterStaging.masterFrameUrls.length}, fps=${masterStaging.masterFrameFps})`,
      );
    }

    // Inject the page-side hook BEFORE navigation. Runs in every frame
    // before any of the baked reel HTML's own scripts execute.
    await context.addInitScript({ content: PAGE_HOOK_SCRIPT });

    const page = await context.newPage();
    wirePageLogs(page, ctx.log);

    ctx.log(`navigating: ${stageUrl}`);
    await page.goto(stageUrl, {
      waitUntil: "domcontentloaded",
      timeout: 60_000,
    });

    await page.waitForFunction(
      () => typeof window.__reelchainExportWorker?.ready === "function",
      undefined,
      { timeout: 10_000 },
    );

    await page.evaluate(() => window.__reelchainExportWorker.ready());

    ctx.log(
      `ready. capturing ${totalFrames} frames @ ${fps}fps → ${width}x${height}`,
    );

    // v0.36-phase-B7 — Phase 0. Resolve the browser PID now that the
    // process is fully up, then take an initial resource snapshot
    // (start-of-capture baseline). The PID lookup is best-effort —
    // some Playwright versions don't expose `_initializer.pid` on
    // the public API; we fall back to scanning /proc for the
    // newest headless_shell / chrome process if needed.
    if (TIMING_ENABLED) {
      chromePid = await resolveChromePid(browser, ctx.log);
      await takeResourceSnapshot(
        "start",
        workerTiming,
        chromePid,
        framesDir,
        ctx.log,
      );
    }

    // ── Frame capture loop ───────────────────────────────────────
    // Per-frame: seek master + freeze anims + seek panes (via the
    // page hook) → page.screenshot → progress log. Abort + final
    // snapshot read happen inside runFrameLoop.
    const frameLoopResult = await runFrameLoop({
      page,
      job,
      framesDir,
      totalFrames,
      fps,
      chromePid,
      workerTiming,
      abortSignal: ctx.abortSignal,
      onProgress: ctx.onProgress,
      log: ctx.log,
    });
    captureMs = frameLoopResult.captureMs;

    await context.close();
  } finally {
    ctx.abortSignal?.removeEventListener("abort", onAbort);
    await browser.close().catch(() => {});
  }
  ctx.log(`capture done in ${(captureMs / 1000).toFixed(1)}s`);

  const outputName = `${jobIdSegment}.mp4`;
  await fs.mkdir(config.outputDir, { recursive: true });
  const outputPath = path.join(config.outputDir, outputName);

  // v0.36-phase-B7 — Phase 0. The mux phase optionally populates
  // `muxTimingOut`; when TIMING_ENABLED is off we pass `undefined`
  // and mux runs unchanged.
  const muxTimingOut: MuxTimingSnapshot | undefined = TIMING_ENABLED
    ? { extractAudioMs: 0, encodeMs: 0, ffmpegFps: NaN }
    : undefined;

  // v0.38-phase-6 (req #33, part 2) — resolve the validated SFX manifest
  // to staged absolute paths for the mux amix pass. The SFX blobs were
  // uploaded as `asset` parts (kind "other") and copied into the stage
  // dir by stageAssets, so each manifest stagePath (e.g. "sfx/whoosh-1.mp3")
  // resolves under stageDir. assertSfxManifestSafe already gated the wire
  // manifest at the HTTP edge; we re-confirm containment here as
  // defense-in-depth (a future code path that enqueues a job without the
  // HTTP gate must still not escape the stage dir) and skip any entry
  // whose file didn't actually stage — mirroring stageAssets' tolerant
  // posture so one missing SFX upload can't abort the whole encode.
  const resolvedStageDir = path.resolve(stageDir);
  const sfxEntries: Array<{ path: string; startSec: number; gainDb?: number }> =
    [];
  for (const entry of job.sfxManifest ?? []) {
    const abs = path.resolve(stageDir, entry.stagePath);
    if (!abs.startsWith(resolvedStageDir + path.sep)) {
      ctx.log(
        `WARNING: sfx stagePath escapes stage dir — skipped: ${entry.stagePath}`,
      );
      continue;
    }
    try {
      await fs.access(abs);
    } catch {
      ctx.log(
        `WARNING: sfx file not staged (missing upload) — skipped from mix: ${entry.stagePath}`,
      );
      continue;
    }
    sfxEntries.push({ path: abs, startSec: entry.startSec, gainDb: entry.gainDb });
  }
  if (sfxEntries.length > 0) {
    ctx.log(`mux: mixing ${sfxEntries.length} sfx into export audio`);
  }

  const muxStart = Date.now();
  await muxFramesToMp4({
    framesDir,
    framePattern: `%06d.jpg`,
    // v0.36-phase-B10.6 — read audio from the normalized staged file
    // (H.264+AAC mp4 within the 1080×1920 cap) rather than the raw
    // upload path. Falls back to the upload path if normalization
    // didn't run (smoke fixtures, no-master jobs); ?? null preserves
    // the pre-B10.6 silent-export behaviour for the no-master case.
    masterVideoUrl:
      masterStaging.effectiveMasterPath ?? job.masterVideoUrl ?? null,
    outputPath,
    fps,
    durationSec: job.durationSec,
    // v0.38-phase-8 (M9) — clip extracted audio to the true video
    // length (frameCount/fps) rather than durationSec. totalFrames is
    // exactly what the capture loop produced; passing it keeps A/V ends
    // aligned under the staging-master's ~5% frame-count undershoot.
    frameCount: totalFrames,
    crf,
    log: ctx.log,
    timingOut: muxTimingOut,
    signal: ctx.abortSignal,
    // v0.38-phase-6 — staged, validated SFX to mix into the audio track.
    sfxEntries,
    jobId: jobIdSegment,
  });
  const muxMs = Date.now() - muxStart;
  ctx.log(`mux done in ${(muxMs / 1000).toFixed(1)}s`);

  // v0.36-phase-B7 — Phase 0. Emit the unified [summary] line. This
  // is the artifact Phase 0.5 reads — see
  // CHANGELOG-v0.36-phase-B7-...md §3.5 for the format spec and
  // §4 for the runtime-signal-to-hypothesis disambiguation table.
  if (TIMING_ENABLED) {
    const pageSnap = workerTiming.pageSnap ?? null;
    emitSummaryLine({
      reelId: job.reelId,
      durationSec: job.durationSec,
      totalFrames,
      captureMs,
      muxMs,
      workerTiming,
      pageSnap,
      muxTiming: muxTimingOut,
      log: ctx.log,
    });
  }

  const stat = await fs.stat(outputPath);
  return {
    outputPath,
    durationSec: job.durationSec,
    frameCount: totalFrames,
    fps,
    width,
    height,
    bytes: stat.size,
    captureMs,
    muxMs,
  };
}
