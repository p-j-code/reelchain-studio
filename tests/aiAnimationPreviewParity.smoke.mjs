// tests/aiAnimationPreviewParity.smoke.mjs
//
// v0.32 Phase A5 — Preview-vs-worker pixel-diff parity smoke.
//
// What this proves:
//
//   Cases 1–6: AI-generated animations (3 A0 fixtures × 2
//     compositions) render identically in the preview iframe
//     (renderPieceHtml → bakePlayerScript → Playwright) and the
//     export worker (same baked HTML → exportReel → MP4 →
//     ffmpeg frame extract). Pixel-diff stays below 0.5% on
//     every case.
//
//   Cases 7–8: Built-in `caption-card-bg` animation in the same
//     two compositions. Sets the v0.31 parity floor and lets a
//     reader classify any future case-2/4/6 failure as either
//     (a) AI-animation-specific (built-in passes, AI fails) or
//     (b) built-in-side cross-fade bug (control also fails).
//
// Per the dev-prompt brief, the 0.5% threshold is the gate.
// Failures classify per the table in the brief; the right
// response is never to raise the threshold.
//
// Convention notes:
//
//   - Filename .smoke.mjs to match the existing 100+ smokes.
//     The brief named this aiAnimationPreviewParity.smoke.ts,
//     but no other test in the tree uses .ts (same rationale
//     as A4's smoke header).
//
//   - The three helpers live under tests/helpers/. They're
//     pure modules; the smoke imports + drives them. The
//     embedded stage HTTP server inside the worker helper
//     spins up on first use and reuses across all cases.
//
// Output artefacts (kept on disk under /tmp for sign-off):
//
//   /tmp/rc-a5-run-<ts>/case-N/preview.png  preview-path screenshot
//   /tmp/rc-a5-run-<ts>/case-N/worker.png   worker-path frame
//   /tmp/rc-a5-run-<ts>/case-N/diff.png     pixelmatch diff
//   /tmp/rc-a5-run-<ts>/results.json        per-case ratios
//
// The diff PNG for case 1 is the one the brief asks the
// developer to inspect at sign-off.
//
// Run: tsx tests/aiAnimationPreviewParity.smoke.mjs
//
// Determinism check: run 3× in a row and compare results.json
// ratios across runs (the brief asks for ~0.0001 stability).

import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

// ── Test infrastructure (matches existing smokes) ───────────────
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

// ── Load runtime modules ────────────────────────────────────────
const { adaptAiToDef } = await import(
  join(repoRoot, "packages/shared/src/render/aiAnimationAdapter.ts")
);
const {
  setAiAnimations,
  _resetAiAnimationsForTesting,
} = await import(
  join(repoRoot, "packages/shared/src/render/aiAnimationsRegistry.ts")
);
const { capturePreviewFrame } = await import(
  join(repoRoot, "tests/helpers/aiAnimationPreviewCapture.mjs")
);
const { captureWorkerFrame, teardownStageServer } = await import(
  join(repoRoot, "tests/helpers/aiAnimationWorkerCapture.mjs")
);
const { pixelDiff } = await import(
  join(repoRoot, "tests/helpers/aiAnimationPixelDiff.mjs")
);

// ── Load A0 fixtures ────────────────────────────────────────────
const fixturesDir = join(
  repoRoot,
  "apps/web/src/lib/aiAnimationPrompt/examples",
);
const slideStatTrio = JSON.parse(
  readFileSync(join(fixturesDir, "slide-stat-trio.json"), "utf8"),
);
const goldUnderlineBullets = JSON.parse(
  readFileSync(join(fixturesDir, "gold-underline-bullets.json"), "utf8"),
);
const stampThud = JSON.parse(
  readFileSync(join(fixturesDir, "stamp-thud.json"), "utf8"),
);

// ── Shared render context ───────────────────────────────────────
//
// v29-format pieces. Brutalist style + gold-on-ink theme is what
// the A0/A1/A4 smokes use; keeping it identical avoids accidental
// theme-token drift between phases.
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

// ── Piece builders ──────────────────────────────────────────────

/**
 * Build a 1-scene 2s piece in `solo` composition with the AI
 * animation as primary.
 */
function makeSoloPiece(animId) {
  return {
    id: `parity-${animId}-solo`,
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
          composition: "solo",
          primary: { kind: "css_animation", cssAnimationId: animId },
        },
      ],
    },
  };
}

/**
 * Build a 1-scene 2s piece in `lower_third` composition:
 *   primary = master_video (the black master clip)
 *   secondary = the css_animation (AI or built-in)
 *
 * The lower_third secondary inhabits the bottom 25% strip per the
 * v0.27.1 composition (compositionRenderer.ts:856-872). This is
 * the cross-fade-adjacent path the brief calls out as in active
 * diagnostic territory (pc_mp55tzab_dlvk49 lower_third opacity
 * issue) — case 8's control diff lets a reader tell the AI-
 * specific from the built-in-side story.
 */
function makeLowerThirdPiece(animId) {
  return {
    id: `parity-${animId}-lt`,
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
          composition: "lower_third",
          primary: { kind: "master_video" },
          secondary: { kind: "css_animation", cssAnimationId: animId },
        },
      ],
    },
  };
}

// ── Case table ──────────────────────────────────────────────────
//
// Per the brief: 6 AI cases + 2 control cases. Each row carries
// an explicit offsetMs choice + rationale (visible in the
// printed summary). All 8 sit at 600ms because every animation
// is interesting there:
//
//   slide-stat-trio (1s span: delays 0/0.15/0.3, dur 0.6s)
//     At 600ms: card 1 finished, card 2 ~75% through, card 3
//     ~50% through (mid-rise). Rich mid-animation state.
//
//   gold-underline-bullets (1.15s span: delays 0/0.2/0.4/0.6/0.8,
//   dur 0.35s)
//     At 600ms: bullets 1-2 fully underlined, bullet 3 ~57%
//     drawn, bullet 4 just started (0%), bullet 5 unstarted
//     (0%). Wide range of in-flight states.
//
//   stamp-thud (1s, no delay, 9 keyframes incl. micro-shake)
//     At 600ms: shake phase (between 55% / translateX 0 and
//     65% / translateX -3%) — interpolating mid-shake.
//
//   caption-card-bg control (0.6s, no delay, scaleX 0→1 spring)
//     At 600ms: animation duration matches offset → end state,
//     scaleX(1). Deliberate floor for the parity-bar reading.
//
// Threshold-uniform per the brief's anti-pattern list ("Threshold
// is uniform across all cases").
const cases = [
  {
    n: 1,
    name: "slide-stat-trio in solo",
    fixture: slideStatTrio,
    isAi: true,
    pieceBuilder: () => makeSoloPiece(slideStatTrio.id),
    offsetMs: 600,
    rationale:
      "card 3 mid-rise (cascade still in progress; delays 0/0.15/0.3 over 0.6s)",
  },
  {
    n: 2,
    name: "slide-stat-trio in lower_third",
    fixture: slideStatTrio,
    isAi: true,
    pieceBuilder: () => makeLowerThirdPiece(slideStatTrio.id),
    offsetMs: 600,
    rationale: "same offset as case 1 for direct cross-fade comparison",
  },
  {
    n: 3,
    name: "gold-underline-bullets in solo",
    fixture: goldUnderlineBullets,
    isAi: true,
    pieceBuilder: () => makeSoloPiece(goldUnderlineBullets.id),
    offsetMs: 600,
    rationale: "bullet 3 mid-draw + bullets 4-5 unstarted (wide state range)",
  },
  {
    n: 4,
    name: "gold-underline-bullets in lower_third",
    fixture: goldUnderlineBullets,
    isAi: true,
    pieceBuilder: () => makeLowerThirdPiece(goldUnderlineBullets.id),
    offsetMs: 600,
    rationale: "same offset as case 3 for direct cross-fade comparison",
  },
  {
    n: 5,
    name: "stamp-thud in solo",
    fixture: stampThud,
    isAi: true,
    pieceBuilder: () => makeSoloPiece(stampThud.id),
    offsetMs: 600,
    rationale:
      "mid-shake phase (between 55% keyframe / translateX 0 and 65% / -3%)",
  },
  {
    n: 6,
    name: "stamp-thud in lower_third",
    fixture: stampThud,
    isAi: true,
    pieceBuilder: () => makeLowerThirdPiece(stampThud.id),
    offsetMs: 600,
    rationale: "same offset as case 5 for direct cross-fade comparison",
  },
  {
    n: 7,
    name: "caption-card-bg in solo (control)",
    fixture: null,
    isAi: false,
    pieceBuilder: () => makeSoloPiece("caption-card-bg"),
    offsetMs: 600,
    rationale:
      "post-animation end state (anim duration 0.6s = offset; scaleX 1)",
  },
  {
    n: 8,
    name: "caption-card-bg in lower_third (control)",
    fixture: null,
    isAi: false,
    pieceBuilder: () => makeLowerThirdPiece("caption-card-bg"),
    offsetMs: 600,
    rationale:
      "control for cross-fade — pair with case 8 for v0.31 parity floor",
  },
];

// ── Run cases ───────────────────────────────────────────────────
const THRESHOLD = 0.005; // 0.5% — the gate the brief locks in
const runId = `${Date.now()}`;
const runDir = path.join(os.tmpdir(), `rc-a5-run-${runId}`);
mkdirSync(runDir, { recursive: true });
console.log(`Run artefacts: ${runDir}`);

const results = [];

for (const c of cases) {
  console.log("");
  console.log(`── Case ${c.n}: ${c.name} ──`);
  console.log(`    offsetMs=${c.offsetMs}  rationale: ${c.rationale}`);

  // Registry isolation. Every case starts with a clean AI
  // registry; AI cases re-register their fixture; controls
  // leave it empty.
  _resetAiAnimationsForTesting();
  if (c.isAi) {
    setAiAnimations({ [c.fixture.id]: adaptAiToDef(c.fixture) });
  }

  const caseDir = path.join(runDir, `case-${c.n}`);
  mkdirSync(caseDir, { recursive: true });
  const previewPath = path.join(caseDir, "preview.png");
  const workerPath = path.join(caseDir, "worker.png");
  const diffPath = path.join(caseDir, "diff.png");

  const piece = c.pieceBuilder();

  let result;
  try {
    const t0 = Date.now();
    await capturePreviewFrame({
      piece,
      ctx: baseCtx,
      outPath: previewPath,
      sceneIndex: 0,
      offsetMs: c.offsetMs,
    });
    const tPreview = Date.now() - t0;

    const t1 = Date.now();
    await captureWorkerFrame({
      piece,
      ctx: baseCtx,
      outPath: workerPath,
      sceneIndex: 0,
      offsetMs: c.offsetMs,
    });
    const tWorker = Date.now() - t1;

    result = pixelDiff({
      pathA: previewPath,
      pathB: workerPath,
      diffPath,
    });
    console.log(
      `    diff: ${result.diffPixels}/${result.totalPixels} = ${(
        result.ratio * 100
      ).toFixed(3)}%  (preview ${tPreview}ms, worker ${tWorker}ms)`,
    );

    assertTrue(
      `case ${c.n} (${c.name}) diff < ${(THRESHOLD * 100).toFixed(1)}%`,
      result.ratio < THRESHOLD,
      `got ${(result.ratio * 100).toFixed(3)}%; see ${diffPath}`,
    );
  } catch (err) {
    fail(`case ${c.n} (${c.name}) threw: ${err.message}`);
    console.error(err.stack);
    result = { error: err.message };
  }

  results.push({
    n: c.n,
    name: c.name,
    offsetMs: c.offsetMs,
    rationale: c.rationale,
    isAi: c.isAi,
    diffPixels: result?.diffPixels ?? null,
    totalPixels: result?.totalPixels ?? null,
    ratio: result?.ratio ?? null,
    error: result?.error ?? null,
    previewPath,
    workerPath,
    diffPath,
  });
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
      cases: results,
    },
    null,
    2,
  ),
);
console.log("");
console.log(`Results JSON: ${resultsPath}`);

// ── Summary table ───────────────────────────────────────────────
console.log("");
console.log("== Pixel-diff parity results ==");
console.log(
  "case  | composition      | type     | diff %   | pass?",
);
console.log(
  "------+------------------+----------+----------+------",
);
for (const r of results) {
  const compFromName = r.name.includes("lower_third") ? "lower_third" : "solo";
  const type = r.isAi ? "AI" : "control";
  const pct =
    r.ratio === null
      ? "ERROR"
      : (r.ratio * 100).toFixed(3).padStart(6) + "%";
  const passed =
    r.error !== null
      ? "ERROR"
      : r.ratio < THRESHOLD
        ? "PASS"
        : "FAIL";
  console.log(
    `  ${String(r.n).padStart(2)}  | ${compFromName.padEnd(16)} | ${type.padEnd(8)} | ${pct.padStart(8)} | ${passed}`,
  );
}

console.log("");
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
