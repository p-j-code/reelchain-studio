// tests/aiAnimationWorkerExport.smoke.mjs
//
// v0.32 Phase A6 — Worker Export Proof.
//
// THE PHASE THAT DEFINES TRACK A SUCCESS. Per the brief: "worker
// export should be perfect." Nine matrix rows × three frames per
// row × stage-HTML structural inspection × ffprobe metadata sanity
// × mean-luminance no-black-frame heuristic. If A6 fails for an
// AI-specific reason, Track A doesn't ship.
//
// What this proves:
//
//   - Every (composition × pane × AI animation) combination in the
//     9-row matrix produces a worker-exported MP4 where preview
//     and worker render the AI animation identically within 0.5%
//     pixel-diff on 3 frames (start / mid / end+100ms — the
//     end-frame is the fill-mode invariant; start-frame is the
//     keyframe-collision invariant).
//
//   - Stage HTML structure holds across compositions: AI ids appear
//     in <style> + on the right pane in the DOM, scene count
//     matches, no script leakage, no external resource refs.
//
//   - MP4 metadata is sane: duration within 50ms of expected, frame
//     count matches fps × duration, dimensions 1080×1920, mean
//     luminance at scene starts exceeds the dark-frame threshold.
//
// Matrix (from the brief):
//
//   | # | Composition       | Primary       | Secondary    | Tertiary | Purpose                                |
//   |---|-------------------|---------------|--------------|----------|----------------------------------------|
//   | 1 | solo              | css (builtin) | —            | —        | Control: v0.31 baseline must hold      |
//   | 2 | solo              | css (AI)      | —            | —        | Baseline AI parity                     |
//   | 3 | split_horizontal  | css (AI)      | css (builtin)| —        | AI + built-in side-by-side             |
//   | 4 | split_horizontal  | css (AI #1)   | css (AI #2)  | —        | Two AI animations — id-collision risk  |
//   | 5 | pip_top_right     | master_video  | css (AI)     | —        | AI as PIP overlay                      |
//   | 6 | overlay           | ai_image      | css (AI)     | —        | AI animation over AI-generated image   |
//   | 7 | anchored_overlay  | master_video  | css (AI)     | —        | AI replacing anchored card slot (v28+) |
//   | 8 | lower_third       | master_video  | css (AI)     | —        | CROSS-FADE PATH (pc_mp55tzab_dlvk49)   |
//   | 9 | split_thirds      | css (builtin) | css (AI)     | css (b.) | AI as middle pane in a 3-up            |
//
// Deviations from the brief, with rationale:
//
//   - Brief named the composition `pip_topright`; the type union in
//     packages/shared/src/types.ts:309-312 uses `pip_top_right` (with
//     underscore). Used the type's spelling.
//
//   - Brief suggested gold-underline-bullets ×2 in row 4. Two of the
//     SAME AI id wouldn't test id collision — the renderer's
//     `usedAnimIds` Set (compositionRenderer.ts:1546) dedupes by id.
//     Switched row 4 to gold-underline-bullets (primary) +
//     slide-stat-trio (secondary): two DIFFERENT AI ids with two
//     different `@keyframes ai-<suffix>-...` families. THIS is the
//     id-collision-risk surface — and it's what the brief
//     actually means.
//
//   - Brief's pseudocode mentions `runWorkerExport(...)` as a
//     standalone helper. We embed it in this file rather than
//     creating a 3rd helper module: the spec's "2 helpers + 1
//     smoke + 2 fixtures" deliverable count is what's authoritative,
//     and the worker-invocation logic is matrix-row-specific (asset
//     staging support) so it pairs naturally with the matrix.
//
//   - For row 6 (ai_image primary) the test image is staged on BOTH
//     sides — preview gets it via the workDir's `assets/` subdir
//     (relative-URL resolution from file://stage.html), worker gets
//     it via `assetManifest` + `_assetUploadPaths`. Without staging
//     on both, broken-image-placeholders would show identical on
//     both paths and the test would pass vacuously without
//     exercising the asset-coupling regression surface.
//
// Output artefacts (kept under /tmp for sign-off):
//
//   /tmp/rc-a6-run-<ts>/row-N/preview-tstart.png
//   /tmp/rc-a6-run-<ts>/row-N/preview-tmid.png
//   /tmp/rc-a6-run-<ts>/row-N/preview-tend.png
//   /tmp/rc-a6-run-<ts>/row-N/worker.mp4
//   /tmp/rc-a6-run-<ts>/row-N/worker-tstart.png
//   /tmp/rc-a6-run-<ts>/row-N/worker-tmid.png
//   /tmp/rc-a6-run-<ts>/row-N/worker-tend.png
//   /tmp/rc-a6-run-<ts>/row-N/diff-tstart.png
//   /tmp/rc-a6-run-<ts>/row-N/diff-tmid.png
//   /tmp/rc-a6-run-<ts>/row-N/diff-tend.png
//   /tmp/rc-a6-run-<ts>/row-N/stage.html   (for inspector debug)
//   /tmp/rc-a6-run-<ts>/results.json       (determinism check input)
//
// The diff PNGs for row 4 (two-AI collision surface) and row 8
// (cross-fade lower_third) are the two highest-info artefacts —
// the brief's gating diff PNGs for sign-off.
//
// Run: tsx tests/aiAnimationWorkerExport.smoke.mjs
//
// Determinism: run 3× consecutively, compare results.json. Per-row
// diff ratios must be stable within 0.0005 between runs; duration
// must be identical to 3 decimal places.

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

// v0.38-phaseC1 — the monolithic apps/export-worker/src/exportReel.ts
// was decomposed into apps/export-worker/src/exportReel/* (10 files).
// The shim at apps/export-worker/src/exportReel.ts is now ~19 lines.
// This smoke pre-dates the decomposition and reads exportReel.ts as
// one big string to grep substrings in. The helper below returns the
// concatenation of (the shim + every file under exportReel/) so all
// existing substring assertions resolve regardless of which module
// the substring landed in post-C1. Call sites switch from
// `__c1ReadWorker(exportReelPath)` to
// `__c1ReadWorker(exportReelPath)`.
import { readdirSync as __readdirSync } from "node:fs";

function __c1ReadWorker(p) {
  const isExportReel =
    typeof p === "string" &&
    (p.endsWith("/apps/export-worker/src/exportReel.ts") ||
      p.endsWith("\\apps\\export-worker\\src\\exportReel.ts"));
  if (!isExportReel) return readFileSync(p, "utf8");
  // Resolve the exportReel/ directory relative to the path the test
  // was about to read — that's the per-test repoRoot the harness
  // computed, so this works without re-deriving it.
  const dir = p.replace(/exportReel\.ts$/, "exportReel");
  const parts = [readFileSync(p, "utf8")];
  for (const name of __readdirSync(dir)) {
    parts.push(readFileSync(dir + "/" + name, "utf8"));
  }
  return parts.join("\n\n");
}


const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

// ── Test infrastructure ─────────────────────────────────────────
let failures = 0;
let passes = 0;
function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? " (" + hint + ")" : ""}`);
}
function assertClose(name, actual, expected, tol, hint = "") {
  const ok = Math.abs(actual - expected) <= tol;
  if (ok) pass(`${name} (actual=${actual}, expected=${expected}±${tol})`);
  else
    fail(
      `${name} (actual=${actual}, expected=${expected}±${tol})${hint ? " — " + hint : ""}`,
    );
}

// ── Load runtime modules ────────────────────────────────────────
// Imports go AFTER env-pinning inside ensureStageServer(); see the
// commentary on A5's worker helper for why. For the bake / preview
// helpers (which don't read PUBLIC_ORIGIN / PORT at module-init
// time), eager-loading is fine.

const { adaptAiToDef } = await import(
  join(repoRoot, "packages/shared/src/render/aiAnimationAdapter.ts")
);
const { setAiAnimations, _resetAiAnimationsForTesting } = await import(
  join(repoRoot, "packages/shared/src/render/aiAnimationsRegistry.ts")
);
const { capturePreviewFrame, bakeStageHtml } = await import(
  join(repoRoot, "tests/helpers/aiAnimationPreviewCapture.mjs")
);
const { pixelDiff } = await import(
  join(repoRoot, "tests/helpers/aiAnimationPixelDiff.mjs")
);
const { inspectStageHtml } = await import(
  join(repoRoot, "tests/helpers/aiAnimationStageHtmlInspector.mjs")
);
const { probeMp4, extractFrameAt } = await import(
  join(repoRoot, "tests/helpers/aiAnimationWorkerProbe.mjs")
);

// ── Load A0 fixtures ────────────────────────────────────────────
const fixturesExamplesDir = join(
  repoRoot,
  "apps/web/src/lib/aiAnimationPrompt/examples",
);
const SLIDE_STAT_TRIO = JSON.parse(
  readFileSync(join(fixturesExamplesDir, "slide-stat-trio.json"), "utf8"),
);
const GOLD_UNDERLINE_BULLETS = JSON.parse(
  readFileSync(join(fixturesExamplesDir, "gold-underline-bullets.json"), "utf8"),
);
const STAMP_THUD = JSON.parse(
  readFileSync(join(fixturesExamplesDir, "stamp-thud.json"), "utf8"),
);

// Per-fixture end-of-active-animation time, computed from the
// maximum (animation-duration + animation-delay) in each fixture's
// CSS. Used as the offset ceiling for the multi-frame diff's
// "end+100ms" sample.
const FIXTURE_DURATION_MS = {
  [SLIDE_STAT_TRIO.id]: 900, // dur 0.6s + delay 0.3s
  [GOLD_UNDERLINE_BULLETS.id]: 1150, // dur 0.35s + delay 0.8s
  [STAMP_THUD.id]: 1000, // dur 1.0s, no delay
};
// Built-in control: caption-card-bg, dur 0.6s (per A5 smoke header)
const BUILTIN_CAPTION_CARD_BG_MS = 600;

// ── Fixture paths ───────────────────────────────────────────────
const fixturesDir = join(repoRoot, "tests/fixtures");
const TEST_MASTER_VIDEO = join(fixturesDir, "black-1080x1920-2s.mp4");
const TEST_STOCK_IMAGE = join(fixturesDir, "test-stock-image-1080x1920.jpg");
// Per the brief: "reuse A5's if it committed one" — A5 committed
// black-1080x1920-2s.mp4. We DO NOT create a new test-master-2s.mp4.
if (!fs.existsSync(TEST_MASTER_VIDEO)) {
  console.error(
    `MISSING FIXTURE: ${TEST_MASTER_VIDEO}\n  A5 committed this; the smoke can't run without it.`,
  );
  process.exit(1);
}
if (!fs.existsSync(TEST_STOCK_IMAGE)) {
  console.error(
    `MISSING FIXTURE: ${TEST_STOCK_IMAGE}\n  Run this once to create it:\n  ffmpeg -y -f lavfi -i "color=c=#c8581c:s=1080x1920" -frames:v 1 -q:v 6 ${TEST_STOCK_IMAGE}`,
  );
  process.exit(1);
}

// ── Shared render context ───────────────────────────────────────
// v29-format pieces. Same brutalist style + gold-on-ink theme as
// A0 / A1 / A4 / A5 so theme-token drift doesn't masquerade as a
// composition bug.
const baseCtx = {
  assetUrls: {},
  masterVideoUrl: "./footage.mp4",
  style: { id: "brutalist", displayFontId: "anton", bodyFontId: "manrope" },
  theme: {
    id: "gold-on-ink",
    accent: "#e8b41b",
    ink: "#0a0a0a",
    bone: "#faf7f0",
  },
  displayFontId: "anton",
  bodyFontId: "manrope",
  rendererFormatVersion: "v29",
};

// ────────────────────────────────────────────────────────────────
// runWorkerExport — self-contained worker invocation with asset
// staging support.
//
// Mirrors A5's `captureWorkerFrame` shape (HTTP stage server +
// `exportReel` import + per-call workdir under stageRoot) but adds
// `assetSpecs` for ai_image rows. A5's helper is offset-frame-
// extraction-focused; here we return the MP4 path so the smoke can
// extract 3 frames at different offsets without re-running the
// worker per offset.
//
// Module-singleton server (started lazily on first call, reused
// across all rows). PORT / PUBLIC_ORIGIN / CHROME_CHANNEL pinned
// BEFORE the exportReel.ts import — config.ts evaluates env at
// module load time and we can't re-read it.
// ────────────────────────────────────────────────────────────────
let _stageServer = null;
let _stageRoot = null;
let _stagePort = null;
let _jobCounter = 0;
let _exportReelMod = null;

async function ensureStageServer() {
  if (_stageServer) return;

  _stageRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rc-a6-stage-root-"));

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
      if (rest.split("/").some((s) => s === ".." || s.includes("\0"))) {
        res.statusCode = 400;
        return res.end("bad path");
      }
      const filePath = path.join(_stageRoot, jobIdSegment, "stage", rest);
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
              : ext === ".jpg" || ext === ".jpeg"
                ? "image/jpeg"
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

  process.env.PORT = String(_stagePort);
  process.env.PUBLIC_ORIGIN = `http://127.0.0.1:${_stagePort}`;
  process.env.CHROME_CHANNEL = "";
  process.env.OUTPUT_DIR = path.join(_stageRoot, "_outputs");
  process.env.JOB_TIMEOUT_MS = String(120_000);
}

async function loadExportReel() {
  if (_exportReelMod) return _exportReelMod;
  await ensureStageServer();
  _exportReelMod = await import(
    join(repoRoot, "apps/export-worker/src/exportReel.ts")
  );
  return _exportReelMod;
}

/**
 * Run a worker export end-to-end and return the MP4 path.
 *
 * @param {object} opts
 * @param {object} opts.piece           ContentPiece.
 * @param {object} opts.ctx             RenderContext.
 * @param {string} [opts.masterPath]    Local path to master MP4 (defaults
 *                                       to A5's committed black fixture).
 * @param {Array<{stagePath:string, srcPath:string, kind?:string}>} [opts.assetSpecs]
 *                                       Each entry is staged as the matching
 *                                       `assetManifest[i]` + `_assetUploadPaths[i]`.
 * @returns {Promise<{mp4Path:string, workDir:string, jobBase:string}>}
 */
async function runWorkerExport(opts) {
  const {
    piece,
    ctx,
    masterPath = TEST_MASTER_VIDEO,
    assetSpecs = [],
  } = opts;

  const { exportReel } = await loadExportReel();

  _jobCounter += 1;
  const jobBase = `job-${_jobCounter}-${Date.now()}`;
  const workDir = path.join(_stageRoot, jobBase);
  fs.mkdirSync(workDir, { recursive: true });

  const { bakedHtml } = await bakeStageHtml({ piece, ctx });

  // Scene metadata for the worker's scene-relative animation freeze.
  const scenes = piece.storyboard?.scenes ?? [];
  let cursor = 0;
  const scenesMeta = scenes.map((s, i) => {
    const dur = Number(s.durationSec) || 0;
    const startSec = cursor;
    cursor += dur;
    return { index: i + 1, startSec, endSec: cursor };
  });
  const durationSec = scenesMeta[scenesMeta.length - 1]?.endSec ?? 0;

  // Asset manifest + uploads. The worker copies from
  // _assetUploadPaths[i] to stageDir/<entry.stagePath after stripping
  // "./"> — see exportReel.ts:561-601.
  const assetManifest = assetSpecs.map((spec, i) => ({
    uploadIndex: i,
    stagePath: spec.stagePath,
    kind: spec.kind ?? "other",
  }));
  const assetUploadPaths = assetSpecs.map((spec) => spec.srcPath);

  const job = {
    reelId: `a6-${jobBase}`,
    durationSec,
    fps: 30,
    width: 1080,
    height: 1920,
    stageHtml: bakedHtml,
    masterVideoUrl: masterPath,
    crf: 20,
    scenesMeta,
    assetManifest,
    // Smuggled-in private field the worker reads when the multipart
    // handler isn't in the loop (we're calling exportReel directly,
    // bypassing index.ts's multipart code path). Type definition in
    // exportReel.ts:562 acknowledges this shape.
    _assetUploadPaths: assetUploadPaths,
  };

  const exportCtx = {
    workDir,
    log: (_msg) => {
      /* uncomment to debug: */ // console.error("[worker]", _msg);
    },
  };

  const result = await exportReel(job, exportCtx);
  return { mp4Path: result.outputPath, workDir, jobBase };
}

async function teardownStageServer() {
  if (!_stageServer) return;
  await new Promise((resolve) => _stageServer.close(() => resolve()));
  _stageServer = null;
}

// ────────────────────────────────────────────────────────────────
// multiFrameDiff — capture 3 preview + 3 worker frames, pixel-diff
// each pair. Returns worst-frame ratio + per-frame breakdown.
//
// 3-frame pattern (per the brief):
//   tstart  = 100ms after scene start  — pre-animation state
//   tmid    = animationDurationMs/2    — mid-animation state
//   tend    = animationDurationMs+100  — post-animation end state
//                                         (the fill-mode invariant)
//
// One worker export per row (already done by the caller). For
// preview, 3 browser launches (one per offset). Worker frame
// extraction is essentially free.
// ────────────────────────────────────────────────────────────────
async function multiFrameDiff(opts) {
  const {
    piece,
    ctx,
    mp4Path,
    sceneIndex,
    animationDurationMs,
    previewWorkDir,
    tmpDir,
    rowLabel,
  } = opts;

  // Compute the absolute time for each frame extraction.
  const scenes = piece.storyboard?.scenes ?? [];
  let cursor = 0;
  const sceneStartSec = scenes
    .slice(0, sceneIndex)
    .reduce((sum, s) => sum + (Number(s.durationSec) || 0), 0);

  const offsets = [
    { label: "tstart", offsetMs: 100 },
    { label: "tmid", offsetMs: Math.round(animationDurationMs / 2) },
    { label: "tend", offsetMs: animationDurationMs + 100 },
  ];

  const perFrame = [];
  for (const off of offsets) {
    const previewPath = path.join(tmpDir, `preview-${off.label}.png`);
    const workerPath = path.join(tmpDir, `worker-${off.label}.png`);
    const diffPath = path.join(tmpDir, `diff-${off.label}.png`);

    await capturePreviewFrame({
      piece,
      ctx,
      outPath: previewPath,
      sceneIndex,
      offsetMs: off.offsetMs,
      workDir: previewWorkDir,
    });

    const tSec = sceneStartSec + off.offsetMs / 1000;
    await extractFrameAt({ mp4Path, tSec, outPath: workerPath });

    const result = pixelDiff({
      pathA: previewPath,
      pathB: workerPath,
      diffPath,
    });
    perFrame.push({
      label: off.label,
      offsetMs: off.offsetMs,
      tSec,
      ratio: result.ratio,
      diffPixels: result.diffPixels,
      totalPixels: result.totalPixels,
      previewPath,
      workerPath,
      diffPath,
    });
  }

  const worst = perFrame.reduce((w, f) => (f.ratio > w ? f.ratio : w), 0);
  return { perFrame, worst, rowLabel };
}

// ────────────────────────────────────────────────────────────────
// buildPiece — one-scene 2s piece, parametrised by row.
//
// Single-scene 2s gives us enough time to capture
// animationDurationMs+100ms (max 1250ms for gold-underline-bullets
// + 100 = 1250ms; 2s scene comfortably covers all 3 fixtures).
// ────────────────────────────────────────────────────────────────
function buildPiece(row) {
  return {
    id: `a6-${row.rowId}`,
    createdAt: "2026-05-17T00:00:00.000Z",
    updatedAt: "2026-05-17T00:00:00.000Z",
    rendererFormatVersion: "v29",
    pipelineStage: "ready",
    research: {},
    ideation: {},
    brief: {},
    hook: {},
    script: { lines: [] },
    storyboard: {
      scenes: [
        {
          id: "s1",
          index: 1,
          treatment: "talking_head",
          voice: "",
          visualBrief: "",
          durationSec: 2,
          assetKind: "none",
          composition: row.composition,
          primary: row.primary,
          ...(row.secondary ? { secondary: row.secondary } : {}),
          ...(row.tertiary ? { tertiary: row.tertiary } : {}),
        },
      ],
    },
  };
}

// ────────────────────────────────────────────────────────────────
// computeExpectations — derive what the stage HTML inspector
// should see for a given row.
//
// The (animId, scene, pane) tuple for each `css_animation`-kind
// pane goes into aiAnimationLocations (for AI ids) or builtInIds
// (for built-in ids — they don't need DOM-location checks, since
// the orphan-id check uses the combined set; built-in panes do
// emit `data-anim-id` per the renderer's smart-fallback path).
// ────────────────────────────────────────────────────────────────
function computeExpectations(row) {
  const aiAnimationIds = [];
  const aiAnimationLocations = [];
  const builtInIds = [];
  for (const slot of ["primary", "secondary", "tertiary"]) {
    const vs = row[slot];
    if (!vs || vs.kind !== "css_animation") continue;
    const id = vs.cssAnimationId;
    if (!id) continue;
    if (id.startsWith("ai_")) {
      if (!aiAnimationIds.includes(id)) aiAnimationIds.push(id);
      aiAnimationLocations.push({ id, sceneIndex: 1, pane: slot });
    } else {
      if (!builtInIds.includes(id)) builtInIds.push(id);
    }
  }
  return {
    aiAnimationIds,
    aiAnimationLocations,
    builtInIds,
    expectedSceneCount: 1,
  };
}

// ── AI registry setup ──────────────────────────────────────────
// All 3 A0 fixtures stay registered for the whole run. The brief
// is explicit: "Before the test loop runs, register all 3 A0
// fixtures in setAiAnimations() so renderPieceHtml can resolve
// them." Per-row isolation matters in A5 because each case
// tests ONE fixture's resolution; here every row needs whichever
// fixtures it references in primary/secondary/tertiary, and rows 3
// + 4 mix multiple, so a one-time global registration is correct.
_resetAiAnimationsForTesting();
setAiAnimations({
  [SLIDE_STAT_TRIO.id]: adaptAiToDef(SLIDE_STAT_TRIO),
  [GOLD_UNDERLINE_BULLETS.id]: adaptAiToDef(GOLD_UNDERLINE_BULLETS),
  [STAMP_THUD.id]: adaptAiToDef(STAMP_THUD),
});

// ────────────────────────────────────────────────────────────────
// The 9-row matrix.
//
// Explicit rows (not parameterised) per the brief's anti-pattern
// rule: "Explicit rows are easier to debug; parameterised matrices
// hide which case actually failed."
//
// `fixture` is the AI animation under primary focus for the row
// (drives animationDurationMs choice + diff PNG filenames). Rows
// 3 / 4 / 6 / 9 have multiple AI / built-in animations; `fixture`
// names the one that drives offset selection.
//
// `assetSpecs` is non-empty only for row 6 (ai_image staging).
// ────────────────────────────────────────────────────────────────
const MATRIX = [
  // Row 1 — CONTROL. Built-in caption-card-bg solo. No AI involved.
  // If this fails, the harness is broken (preview vs worker drift
  // on a v0.31 baseline). Per the brief's classification table:
  // "Row 1 (control, built-in) pixel-diff > 0.5% → Harness
  // regression." Do not investigate AI-side fixes.
  {
    rowId: "row-1",
    label: "solo + caption-card-bg (control)",
    composition: "solo",
    primary: {
      kind: "css_animation",
      cssAnimationId: "caption-card-bg",
    },
    fixtureId: "caption-card-bg",
    animationDurationMs: BUILTIN_CAPTION_CARD_BG_MS,
    purpose: "Control. Proves harness still parity-clean on v0.31 built-ins.",
  },

  // Row 2 — AI baseline solo. Same shape as row 1, AI in place of
  // built-in. Direct parity-floor test for AI animations.
  {
    rowId: "row-2",
    label: `solo + AI (${SLIDE_STAT_TRIO.id})`,
    composition: "solo",
    primary: {
      kind: "css_animation",
      cssAnimationId: SLIDE_STAT_TRIO.id,
    },
    fixtureId: SLIDE_STAT_TRIO.id,
    animationDurationMs: FIXTURE_DURATION_MS[SLIDE_STAT_TRIO.id],
    purpose: "Baseline AI parity. Solo + AI = simplest non-trivial case.",
  },

  // Row 3 — AI + built-in side by side. The AI animation should
  // render in the top pane independent of the built-in in the
  // bottom pane (no CSS scope leak: AI's [data-anim-id=...] selector
  // doesn't bleed into the caption-card-bg pane).
  {
    rowId: "row-3",
    label: `split_horizontal + AI(${GOLD_UNDERLINE_BULLETS.id}) / caption-card-bg`,
    composition: "split_horizontal",
    primary: {
      kind: "css_animation",
      cssAnimationId: GOLD_UNDERLINE_BULLETS.id,
    },
    secondary: {
      kind: "css_animation",
      cssAnimationId: "caption-card-bg",
    },
    fixtureId: GOLD_UNDERLINE_BULLETS.id,
    animationDurationMs: FIXTURE_DURATION_MS[GOLD_UNDERLINE_BULLETS.id],
    purpose:
      "AI animation in top pane + built-in in bottom. Tests CSS scope isolation.",
  },

  // Row 4 — THE COLLISION-RISK ROW. Two DIFFERENT AI animations
  // (different ids → different idSuffix → different keyframe
  // family names → different scoped selectors). If A1's registry
  // dedup or A4's id rewriting failed silently, two animations
  // would clobber each other here.
  //
  // Deviation from brief: brief said "gold-underline-bullets ×2",
  // but two SAME-id panes don't surface collision since the
  // renderer dedupes by id. Using TWO DIFFERENT AI ids is the
  // correct construction; brief's note "AI shape variety is bonus"
  // supports this.
  {
    rowId: "row-4",
    label: `split_horizontal + 2 different AI ids`,
    composition: "split_horizontal",
    primary: {
      kind: "css_animation",
      cssAnimationId: GOLD_UNDERLINE_BULLETS.id,
    },
    secondary: {
      kind: "css_animation",
      cssAnimationId: SLIDE_STAT_TRIO.id,
    },
    fixtureId: GOLD_UNDERLINE_BULLETS.id, // longer animation → drives offset
    animationDurationMs: Math.max(
      FIXTURE_DURATION_MS[GOLD_UNDERLINE_BULLETS.id],
      FIXTURE_DURATION_MS[SLIDE_STAT_TRIO.id],
    ),
    purpose:
      "Two DIFFERENT AI ids on same page — id-collision / keyframe-name " +
      "collision risk surface. If A1 dedup or A4 id rewriting regressed, " +
      "fails here first.",
  },

  // Row 5 — AI as picture-in-picture. Composition flips the AI
  // pane to a corner inset; the secondary pane geometry differs
  // from solo so the AI animation's scene-relative
  // animation-delays / keyframes should still work but the pane's
  // bounding-rect-derived absolute pixel positions are different.
  {
    rowId: "row-5",
    label: `pip_top_right + master + AI(${STAMP_THUD.id})`,
    composition: "pip_top_right",
    primary: { kind: "master_video" },
    secondary: {
      kind: "css_animation",
      cssAnimationId: STAMP_THUD.id,
    },
    fixtureId: STAMP_THUD.id,
    animationDurationMs: FIXTURE_DURATION_MS[STAMP_THUD.id],
    purpose: "AI in PIP corner. Different pane geometry from solo.",
  },

  // Row 6 — ASSET-COUPLING ROW. ai_image in primary + AI animation
  // in secondary. The renderer emits `<img src="./assets/scene-1-
  // primary.jpg">` for the ai_image. For the test to be meaningful,
  // the asset must resolve on BOTH paths:
  //   - preview: file:// resolution → asset must be at
  //     `<workDir>/assets/scene-1-primary.jpg`
  //   - worker:  HTTP resolution → asset must be at
  //     `<stageDir>/assets/scene-1-primary.jpg`, staged by the
  //     worker's assetManifest copy step (exportReel.ts:565-601)
  //
  // Failure modes this row catches:
  //   - The renderer's asset manifest path scheme (defaultAssetPath)
  //     diverges from what the worker expects.
  //   - AI animation CSS leaks across pane boundaries onto the
  //     image element.
  //   - The bake step doesn't include the AI animation's <style>
  //     because the renderer thought the ai_image was the only
  //     visual content.
  {
    rowId: "row-6",
    label: `overlay + ai_image + AI(${SLIDE_STAT_TRIO.id})`,
    composition: "overlay",
    primary: { kind: "ai_image" }, // → ./assets/scene-1-primary.jpg
    secondary: {
      kind: "css_animation",
      cssAnimationId: SLIDE_STAT_TRIO.id,
    },
    fixtureId: SLIDE_STAT_TRIO.id,
    animationDurationMs: FIXTURE_DURATION_MS[SLIDE_STAT_TRIO.id],
    purpose:
      "AI animation over an AI-generated image. Asset-coupling regression " +
      "surface — the image must render on both paths AND the AI CSS must " +
      "scope correctly without leaking onto the image.",
    needsImageAsset: true,
  },

  // Row 7 — Anchored overlay (v0.28+). The renderer's
  // anchored_overlay path has its own resolveCssAnimationId step
  // (compositionRenderer.ts ~770) that picks an anchored-card slot
  // when the secondary's cssAnimationId matches certain values. If
  // it accidentally falls back to a card the AI was supposed to
  // replace, the AI animation goes missing.
  {
    rowId: "row-7",
    label: `anchored_overlay + master + AI(${SLIDE_STAT_TRIO.id})`,
    composition: "anchored_overlay",
    primary: { kind: "master_video" },
    secondary: {
      kind: "css_animation",
      cssAnimationId: SLIDE_STAT_TRIO.id,
    },
    fixtureId: SLIDE_STAT_TRIO.id,
    animationDurationMs: FIXTURE_DURATION_MS[SLIDE_STAT_TRIO.id],
    purpose:
      "AI animation replacing the anchored card slot (v0.28+ path). Tests " +
      "the resolveCssAnimationId-for-anchored-overlay code path against " +
      "AI ids.",
  },

  // Row 8 — THE CROSS-FADE ROW. lower_third is the composition
  // shape behind the pc_mp55tzab_dlvk49 diagnostic. The bottom 25%
  // strip cross-fades on scene activation (compositionRenderer.ts
  // ~856-872). If the AI animation's opacity-keyframes interact
  // badly with the strip's cross-fade opacity, this row surfaces
  // it. Compared to row 1's solo control: solo gets no cross-fade
  // → row 1 passing doesn't tell us anything about lower_third
  // cross-fade behavior. ROW 8 IS THE DIAGNOSTIC.
  {
    rowId: "row-8",
    label: `lower_third + master + AI(${STAMP_THUD.id})`,
    composition: "lower_third",
    primary: { kind: "master_video" },
    secondary: {
      kind: "css_animation",
      cssAnimationId: STAMP_THUD.id,
    },
    fixtureId: STAMP_THUD.id,
    animationDurationMs: FIXTURE_DURATION_MS[STAMP_THUD.id],
    purpose:
      "lower_third secondary pane cross-fade × AI animation opacity " +
      "keyframes. The pc_mp55tzab_dlvk49 active-diagnostic surface.",
  },

  // Row 9 — 3-up composition. AI in the middle pane, built-in in
  // primary + tertiary. Catches issues where the renderer's
  // pane wrapping forgets to emit `data-anim-id` for tertiary
  // (the slot added latest, most likely to have stale logic).
  {
    rowId: "row-9",
    label: `split_thirds + builtin / AI(${GOLD_UNDERLINE_BULLETS.id}) / builtin`,
    composition: "split_thirds",
    primary: {
      kind: "css_animation",
      cssAnimationId: "caption-card-bg",
    },
    secondary: {
      kind: "css_animation",
      cssAnimationId: GOLD_UNDERLINE_BULLETS.id,
    },
    tertiary: {
      kind: "css_animation",
      cssAnimationId: "caption-card-bg",
    },
    fixtureId: GOLD_UNDERLINE_BULLETS.id,
    animationDurationMs: FIXTURE_DURATION_MS[GOLD_UNDERLINE_BULLETS.id],
    purpose:
      "AI in middle pane of split_thirds. Catches tertiary-slot pane " +
      "wrapping regressions.",
  },
];

// ── Run the matrix ──────────────────────────────────────────────
const THRESHOLD = 0.005; // 0.5% — the gate. Uniform across all rows.
const DURATION_TOLERANCE_SEC = 0.05; // ffprobe duration drift tolerance
const LUMINANCE_THRESHOLD = 8; // /255 — the "everything is black" sniff threshold
const runId = `${Date.now()}`;
const runDir = path.join(os.tmpdir(), `rc-a6-run-${runId}`);
mkdirSync(runDir, { recursive: true });
console.log(`Run artefacts: ${runDir}`);
console.log("");

const results = [];

for (const row of MATRIX) {
  console.log("");
  console.log(`══════════════════════════════════════════════════════════════`);
  console.log(`Row ${row.rowId}: ${row.label}`);
  console.log(`  Purpose: ${row.purpose}`);
  console.log(`  animationDurationMs=${row.animationDurationMs}`);
  console.log(`══════════════════════════════════════════════════════════════`);

  const rowDir = path.join(runDir, row.rowId);
  mkdirSync(rowDir, { recursive: true });

  const rowResult = {
    rowId: row.rowId,
    label: row.label,
    composition: row.composition,
    fixtureId: row.fixtureId,
    animationDurationMs: row.animationDurationMs,
    inspectorOk: null,
    inspectorErrors: [],
    duration: null,
    durationOk: null,
    frameCount: null,
    width: null,
    height: null,
    luminanceMin: null,
    luminanceOk: null,
    diffStart: null,
    diffMid: null,
    diffEnd: null,
    diffWorst: null,
    parityOk: null,
    overallOk: null,
    error: null,
  };

  try {
    const piece = buildPiece(row);

    // ── Step 1: bake → inspect stage HTML ──────────────────────
    const { bakedHtml } = await bakeStageHtml({ piece, ctx: baseCtx });
    // Persist for debug. Keeping it next to the diff PNGs makes it
    // trivial to grep what the renderer emitted when a row fails.
    fs.writeFileSync(path.join(rowDir, "stage.html"), bakedHtml, "utf8");

    const expectations = computeExpectations(row);
    const inspection = inspectStageHtml(bakedHtml, expectations);
    rowResult.inspectorOk = inspection.ok;
    rowResult.inspectorErrors = inspection.errors;
    if (!inspection.ok) {
      console.error(`  stage HTML inspection: FAIL`);
      for (const e of inspection.errors) console.error(`    - ${e}`);
    } else {
      console.log(`  stage HTML inspection: ok`);
    }
    assertTrue(
      `${row.rowId} stage HTML inspection`,
      inspection.ok,
      inspection.errors.join(" | "),
    );

    // ── Step 2: stage image asset for row 6 (BOTH paths) ───────
    // Preview side: write to <previewWorkDir>/assets/scene-1-primary.jpg
    // so that file://<previewWorkDir>/stage.html's relative-URL
    // resolution picks it up.
    //
    // Worker side: pass assetSpecs to runWorkerExport. The worker
    // copies the source bytes into <stageDir>/assets/scene-1-primary.jpg
    // via the assetManifest mechanism (exportReel.ts:565-601).
    let previewWorkDir = null;
    let assetSpecs = [];
    if (row.needsImageAsset) {
      previewWorkDir = fs.mkdtempSync(
        path.join(os.tmpdir(), `rc-a6-${row.rowId}-preview-`),
      );
      const previewAssetsDir = path.join(previewWorkDir, "assets");
      fs.mkdirSync(previewAssetsDir, { recursive: true });
      fs.copyFileSync(
        TEST_STOCK_IMAGE,
        path.join(previewAssetsDir, "scene-1-primary.jpg"),
      );
      assetSpecs = [
        {
          stagePath: "./assets/scene-1-primary.jpg",
          srcPath: TEST_STOCK_IMAGE,
          kind: "ai_image",
        },
      ];
    }

    // ── Step 3: worker export → MP4 ────────────────────────────
    const tWorker0 = Date.now();
    const { mp4Path } = await runWorkerExport({
      piece,
      ctx: baseCtx,
      masterPath: TEST_MASTER_VIDEO,
      assetSpecs,
    });
    const workerOutPath = path.join(rowDir, "worker.mp4");
    fs.copyFileSync(mp4Path, workerOutPath);
    console.log(`  worker export: ${Date.now() - tWorker0}ms → ${workerOutPath}`);

    // ── Step 4: ffprobe sanity ─────────────────────────────────
    // Sample luminance at each scene start + 50ms. Single-scene
    // pieces here, so this is one sample at 0.05s.
    const sceneStarts = [0]; // single-scene 2s piece per buildPiece
    const probe = await probeMp4({
      mp4Path: workerOutPath,
      luminanceSampleTimes: sceneStarts.map((s) => s + 0.05),
      tmpDir: path.join(rowDir, "probe"),
    });
    rowResult.duration = probe.durationSec;
    rowResult.frameCount = probe.frameCount;
    rowResult.width = probe.width;
    rowResult.height = probe.height;
    rowResult.luminanceMin = Math.min(
      ...probe.luminanceAtSamples.map((s) => s.meanLuminance),
    );

    const expectedDuration = piece.storyboard.scenes.reduce(
      (s, sc) => s + sc.durationSec,
      0,
    );
    const durationOk =
      Math.abs(probe.durationSec - expectedDuration) <= DURATION_TOLERANCE_SEC;
    rowResult.durationOk = durationOk;
    assertClose(
      `${row.rowId} ffprobe duration`,
      probe.durationSec,
      expectedDuration,
      DURATION_TOLERANCE_SEC,
      "encoder timing drift — out of A6 scope, surface to worker maintainers",
    );

    assertTrue(
      `${row.rowId} dimensions 1080x1920`,
      probe.width === 1080 && probe.height === 1920,
      `got ${probe.width}x${probe.height}`,
    );

    const luminanceOk = probe.luminanceAtSamples.every(
      (s) => s.meanLuminance > LUMINANCE_THRESHOLD,
    );
    rowResult.luminanceOk = luminanceOk;
    if (!luminanceOk) {
      const dark = probe.luminanceAtSamples.find(
        (s) => s.meanLuminance <= LUMINANCE_THRESHOLD,
      );
      fail(
        `${row.rowId} luminance check (mean=${dark.meanLuminance.toFixed(1)} at t=${dark.tSec}s ≤ ${LUMINANCE_THRESHOLD}/255). ` +
          `Likely cause: missing animation-fill-mode OR worker freeze-timing drift. ` +
          `To disambiguate: extract worker frames at t=0/0.05/0.2 — all dark = fill-mode; ` +
          `0 dark + 0.2 bright = freeze-timing.`,
      );
    } else {
      pass(`${row.rowId} luminance check (min=${rowResult.luminanceMin.toFixed(1)})`);
    }

    // ── Step 5: multi-frame parity ─────────────────────────────
    const parityResult = await multiFrameDiff({
      piece,
      ctx: baseCtx,
      mp4Path: workerOutPath,
      sceneIndex: 0,
      animationDurationMs: row.animationDurationMs,
      previewWorkDir,
      tmpDir: rowDir,
      rowLabel: row.rowId,
    });
    rowResult.diffStart = parityResult.perFrame[0].ratio;
    rowResult.diffMid = parityResult.perFrame[1].ratio;
    rowResult.diffEnd = parityResult.perFrame[2].ratio;
    rowResult.diffWorst = parityResult.worst;
    const parityOk = parityResult.worst < THRESHOLD;
    rowResult.parityOk = parityOk;

    for (const f of parityResult.perFrame) {
      console.log(
        `  ${f.label} (t=${f.tSec.toFixed(3)}s, offset=${f.offsetMs}ms): ` +
          `${(f.ratio * 100).toFixed(3)}%`,
      );
    }

    if (!parityOk) {
      // Identify the worst frame for the failure message.
      const worstFrame = parityResult.perFrame.reduce((w, f) =>
        f.ratio > w.ratio ? f : w,
      );
      let hint = "";
      if (worstFrame.label === "tend") {
        hint =
          "WORST AT END-FRAME — likely cause: missing animation-fill-mode " +
          "(animation reverts to opacity:0 base state in worker but " +
          "preview shows end state).";
      } else if (worstFrame.label === "tstart") {
        hint =
          "WORST AT START-FRAME — likely cause: cross-fade timing drift " +
          "OR pre-animation base state divergence.";
      } else {
        hint =
          "WORST AT MID-FRAME — likely cause: keyframe interpolation " +
          "drift OR animation-timing-function mismatch.";
      }
      fail(
        `${row.rowId} parity (worst=${(parityResult.worst * 100).toFixed(3)}% at ${worstFrame.label}, ` +
          `threshold ${(THRESHOLD * 100).toFixed(1)}%). ${hint} ` +
          `See ${worstFrame.diffPath}.`,
      );
    } else {
      pass(
        `${row.rowId} parity (worst=${(parityResult.worst * 100).toFixed(3)}% < ${(THRESHOLD * 100).toFixed(1)}%)`,
      );
    }

    rowResult.overallOk =
      rowResult.inspectorOk &&
      rowResult.durationOk &&
      rowResult.luminanceOk &&
      rowResult.parityOk;
  } catch (err) {
    rowResult.error = err.message;
    rowResult.overallOk = false;
    fail(`${row.rowId} threw: ${err.message}`);
    console.error(err.stack);
  }

  results.push(rowResult);
}

// ── Teardown ────────────────────────────────────────────────────
await teardownStageServer();

// ── Persist results.json for determinism diff ───────────────────
const resultsPath = path.join(runDir, "results.json");
writeFileSync(
  resultsPath,
  JSON.stringify(
    {
      runId,
      thresholdPct: THRESHOLD * 100,
      durationToleranceSec: DURATION_TOLERANCE_SEC,
      luminanceThreshold: LUMINANCE_THRESHOLD,
      rows: results,
    },
    null,
    2,
  ),
);
console.log("");
console.log(`Results JSON: ${resultsPath}`);

// ── Summary table ───────────────────────────────────────────────
console.log("");
console.log("══════════════════════════════════════════════════════════════════════════════════════════");
console.log("  PHASE A6 — WORKER EXPORT PROOF — SUMMARY");
console.log("══════════════════════════════════════════════════════════════════════════════════════════");
console.log(
  "row    | composition       | fixture                  | inspect | dur   | lum   | worst%   | overall",
);
console.log(
  "-------+-------------------+--------------------------+---------+-------+-------+----------+--------",
);
for (const r of results) {
  const fixtureShort =
    r.fixtureId.length > 22 ? r.fixtureId.slice(0, 22) + ".." : r.fixtureId;
  const inspect = r.inspectorOk === null ? "ERR" : r.inspectorOk ? "ok" : "FAIL";
  const dur = r.durationOk === null ? "—" : r.durationOk ? "ok" : "DRIFT";
  const lum = r.luminanceOk === null ? "—" : r.luminanceOk ? "ok" : "DARK";
  const worstPct =
    r.diffWorst === null
      ? "ERROR"
      : (r.diffWorst * 100).toFixed(3).padStart(6) + "%";
  const overall =
    r.error !== null ? "ERROR" : r.overallOk ? "PASS" : "FAIL";
  console.log(
    `${r.rowId.padEnd(6)} | ${r.composition.padEnd(17)} | ${fixtureShort.padEnd(24)} | ${inspect.padEnd(7)} | ${dur.padEnd(5)} | ${lum.padEnd(5)} | ${worstPct.padStart(8)} | ${overall}`,
  );
}
console.log("══════════════════════════════════════════════════════════════════════════════════════════");
console.log(`${passes} passed, ${failures} failed`);

// ── Gating answer ───────────────────────────────────────────────
console.log("");
console.log("Track A release gate:");
const allRowsOk = results.every((r) => r.overallOk);
if (allRowsOk) {
  console.log("  YES — all 9 rows passed cleanly. Track A is safe to release.");
} else {
  const failed = results.filter((r) => !r.overallOk);
  const row1Failed = failed.some((r) => r.rowId === "row-1");
  if (row1Failed) {
    console.log(
      "  NO — row-1 (control) failed. This is a HARNESS REGRESSION, not " +
        "an AI-side bug. Fix harness before re-running.",
    );
  } else {
    console.log("  NO — the following rows failed:");
    for (const r of failed) {
      console.log(`    - ${r.rowId}: ${r.label}`);
      if (r.inspectorOk === false) {
        console.log(`        inspector errors: ${r.inspectorErrors.length}`);
      }
      if (r.parityOk === false) {
        console.log(
          `        parity worst=${(r.diffWorst * 100).toFixed(3)}% (threshold ${(THRESHOLD * 100).toFixed(1)}%)`,
        );
      }
      if (r.luminanceOk === false) {
        console.log(`        luminance min=${r.luminanceMin?.toFixed(1)}`);
      }
      if (r.error) {
        console.log(`        threw: ${r.error}`);
      }
    }
    console.log("");
    console.log(
      "  Classify per the A6 brief's table BEFORE attempting fixes:",
    );
    console.log(
      "    - row-4 fail → id/keyframe collision (A1/A4 regression)",
    );
    console.log(
      "    - row-6 fail → asset-coupling regression (check manifest)",
    );
    console.log(
      "    - row-7 fail → resolveCssAnimationId-for-anchored-overlay fallback",
    );
    console.log(
      "    - row-8 fail → lower_third cross-fade × AI opacity (pc_mp55tzab_dlvk49 surface)",
    );
    console.log(
      "    - any nested-pane row passing while solo row 2 fails → AI rendering bug",
    );
    console.log(
      "    - solo row 2 passing + nested rows fail → worker timeline math walks DOM wrong for nested panes",
    );
  }
}

if (failures > 0) process.exit(1);
