// tests/helpers/aiAnimationWorkerCapture.mjs
//
// v0.32 Phase A5 — Worker-path frame capture.
//
// Imports `exportReel` directly from `apps/export-worker/src/`
// (Option A in the dev-prompt brief). The full HTTP/Fastify stack
// is replaced with a minimal `node:http` server that serves the
// SAME route the worker's Fastify catch-all serves
// (`GET /stage/:jobIdSegment/...`) from per-call stage dirs. No
// fastify, bullmq, ioredis — pure Node http + fs.
//
// Why Option A over Option B (HTTP):
//
//   - exportReel is a clean importable function returning
//     ExportResult. The Fastify layer adds nothing the test
//     needs — no multipart, no auth, no progress polling.
//   - No port choreography (spawn worker, wait for /health, post
//     payload, poll job, tear down). Each test case bears the
//     cost of one browser launch instead of one worker spawn
//     plus its browser launch.
//   - The renderer/worker contract this phase verifies lives in
//     `exportReel` itself — the HTTP layer is downstream of the
//     contract, not part of it.
//   - The ONE service the Fastify server provides that exportReel
//     genuinely needs is the static `/stage/:jobId/...` route
//     (it's how Playwright navigates to the staged HTML). We
//     reproduce that route in ~30 lines using node:http.
//
// Why an HTTP server and not a `file://` URL: exportReel.ts:790-791
// builds the navigation URL as `${config.publicOrigin}/stage/.../
// index.html`. That URL is baked into the navigation call (line
// 858) and is also what page-side code uses to fetch master
// video clones (rewritten to relative paths at exportReel.ts:459-
// 462). A `file://` URL mismatches the worker's same-origin
// assumptions for those clones.
//
// Subtle worker-side knobs the harness exercises:
//
//   - `config.chromeChannel` defaults to "chrome" which requires
//     a system Chrome install with H.264 decoders. CI / sandbox
//     environments typically don't have Chrome; we force the
//     bundled Chromium by setting `CHROME_CHANNEL=""` so both
//     the worker and the preview harness run on the SAME browser
//     binary. Master video may not decode in bundled Chromium —
//     fine for the test, since both paths see the same
//     undecoded-master result and the pixel-diff target is the
//     AI animation pane, not the master video.
//   - `config.publicOrigin` is read by config.ts at module-import
//     time. We MUST set `PUBLIC_ORIGIN` env BEFORE the first
//     `await import(...exportReel.ts)`. Same goes for PORT.

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  capturePreviewFrame,
  bakeStageHtml,
} from "./aiAnimationPreviewCapture.mjs";

const execFileP = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..", "..");
const fixturesDir = join(repoRoot, "tests/fixtures");

// Module-singleton stage server. Started lazily on first call;
// reused across all captureWorkerFrame() invocations in the same
// process.
let _stageServer = null;
let _stageRoot = null;
let _stagePort = null;
let _jobCounter = 0;

async function ensureStageServer() {
  if (_stageServer) return;

  _stageRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rc-stage-root-"));

  // Mirror the worker's Fastify route: `GET /stage/:jobId/<rest>`
  // serves `${jobWorkDir}/stage/<rest>`. Production routes both
  // through Fastify's @fastify/static; we use node:http + fs
  // since the test serves a tiny universe (1 HTML + 1 MP4 per
  // job).
  _stageServer = http.createServer((req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const m = url.pathname.match(/^\/stage\/([^/]+)\/(.*)$/);
      if (!m) {
        res.statusCode = 404;
        return res.end("not stage");
      }
      const jobIdSegment = decodeURIComponent(m[1]);
      const rest = m[2] || "index.html";
      // Path-traversal guard: rest must not contain `..` segments.
      if (rest.split("/").some((s) => s === ".." || s.includes("\0"))) {
        res.statusCode = 400;
        return res.end("bad path");
      }
      const filePath = path.join(
        _stageRoot,
        jobIdSegment,
        "stage",
        rest,
      );
      const resolved = path.resolve(filePath);
      const expectedPrefix = path.resolve(_stageRoot);
      if (!resolved.startsWith(expectedPrefix + path.sep)) {
        res.statusCode = 400;
        return res.end("escapes root");
      }
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        res.statusCode = 404;
        return res.end("not found: " + rest);
      }
      const ext = path.extname(resolved).toLowerCase();
      const ct =
        ext === ".html"
          ? "text/html; charset=utf-8"
          : ext === ".mp4"
            ? "video/mp4"
            : ext === ".png"
              ? "image/png"
              : ext === ".webm"
                ? "video/webm"
                : "application/octet-stream";
      res.setHeader("content-type", ct);
      fs.createReadStream(resolved).pipe(res);
    } catch (err) {
      res.statusCode = 500;
      res.end("server error: " + (err?.message ?? String(err)));
    }
  });

  await new Promise((resolve, reject) => {
    _stageServer.listen(0, "127.0.0.1", () => resolve());
    _stageServer.once("error", reject);
  });
  const addr = _stageServer.address();
  _stagePort = typeof addr === "object" && addr ? addr.port : 0;

  // Pin worker env BEFORE the first exportReel.ts import (the
  // module evaluates config.ts at load time and we can't re-read
  // it later). Ordering invariant: server up → env set → import.
  process.env.PORT = String(_stagePort);
  process.env.PUBLIC_ORIGIN = `http://127.0.0.1:${_stagePort}`;
  process.env.CHROME_CHANNEL = "";
  process.env.OUTPUT_DIR = path.join(_stageRoot, "_outputs");
  process.env.JOB_TIMEOUT_MS = String(60_000);
}

let _exportReelMod = null;
async function loadExportReel() {
  if (_exportReelMod) return _exportReelMod;
  // Critical ordering: ensureStageServer FIRST so PUBLIC_ORIGIN /
  // PORT are set before config.ts evaluates as a side-effect of
  // the exportReel.ts import.
  await ensureStageServer();
  _exportReelMod = await import(
    join(repoRoot, "apps/export-worker/src/exportReel.ts")
  );
  return _exportReelMod;
}

/**
 * Capture a single screenshot from the worker path: render → bake
 * → exportReel (driven over our embedded stage server) → ffmpeg
 * seek.
 *
 * @param {object} opts
 * @param {import('../../packages/shared/src/types.ts').ContentPiece} opts.piece
 * @param {import('../../packages/shared/src/render/compositionRenderer.ts').RenderContext} opts.ctx
 * @param {string} opts.outPath
 * @param {number} [opts.sceneIndex=0]
 * @param {number} [opts.offsetMs=600]
 * @param {string} [opts.masterPath]  Local path to master MP4.
 *   Defaults to the committed black-1080x1920-2s.mp4 fixture.
 * @returns {Promise<{ mp4Path: string, workDir: string }>}
 */
export async function captureWorkerFrame(opts) {
  const {
    piece,
    ctx,
    outPath,
    sceneIndex = 0,
    offsetMs = 600,
    masterPath = join(fixturesDir, "black-1080x1920-2s.mp4"),
  } = opts;

  const { exportReel } = await loadExportReel();

  // Per-call workdir UNDER the stage root so our HTTP server can
  // find it via the `/stage/:jobId/...` route. The worker derives
  // the URL segment from `path.basename(ctx.workDir)`
  // (exportReel.ts:790), so basename uniqueness is what matters.
  _jobCounter += 1;
  const jobBase = `job-${_jobCounter}-${Date.now()}`;
  const workDir = path.join(_stageRoot, jobBase);
  fs.mkdirSync(workDir, { recursive: true });

  const { bakedHtml } = await bakeStageHtml({ piece, ctx });
  const scenes = piece.storyboard?.scenes ?? [];
  let cursor = 0;
  const scenesMeta = scenes.map((s, i) => {
    const dur = Number(s.durationSec) || 0;
    const startSec = cursor;
    cursor += dur;
    return { index: i + 1, startSec, endSec: cursor };
  });
  const durationSec = scenesMeta[scenesMeta.length - 1]?.endSec ?? 0;

  const job = {
    reelId: `parity-${jobBase}`,
    durationSec,
    fps: 30,
    width: 1080,
    height: 1920,
    stageHtml: bakedHtml,
    // Local-path master triggers exportReel.ts:434 — the worker
    // copies the file into stageDir and rewrites <video src> +
    // every clone. Same code path the multipart handler hits
    // after writing the upload.
    masterVideoUrl: masterPath,
    crf: 20,
    scenesMeta,
  };
  const exportCtx = {
    workDir,
    log: (_msg) => {
      /* uncomment to debug: */ // console.error("[worker]", _msg);
    },
  };

  const result = await exportReel(job, exportCtx);
  const mp4Path = result.outputPath;

  // Extract the target frame. `-ss` BEFORE `-i` does a keyframe-
  // snap fast seek (cheap and accurate enough at 30 fps for our
  // 60-frame test clips). `-ss` AFTER `-i` does an accurate
  // frame-walk (slower; equivalent for our short clips).
  const targetSec =
    scenesMeta[sceneIndex].startSec + offsetMs / 1000;
  await execFileP("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-ss",
    targetSec.toFixed(3),
    "-i",
    mp4Path,
    "-vframes",
    "1",
    "-f",
    "image2",
    outPath,
  ]);

  return { mp4Path, workDir };
}

/**
 * Optional: close the embedded server. The smoke calls this at
 * teardown; if it's not called, process.exit cleans up anyway.
 */
export async function teardownStageServer() {
  if (!_stageServer) return;
  await new Promise((resolve) => _stageServer.close(() => resolve()));
  _stageServer = null;
}

export { capturePreviewFrame };
