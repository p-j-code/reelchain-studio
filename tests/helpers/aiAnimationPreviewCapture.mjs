// tests/helpers/aiAnimationPreviewCapture.mjs
//
// v0.32 Phase A5 — Preview-path screenshot capture.
//
// Renders a piece via `renderPieceHtml` (the same single point
// where AI animation CSS is collected — see compositionRenderer.ts
// line ~1572), bakes the canonical player script onto it (the same
// script the production preview iframe + worker stage both run),
// then drives Playwright to load it, advance the active scene's
// animations to `offsetMs`, and screenshot.
//
// Animation-freezing semantics mirror the export worker's
// `setTime` API in `apps/export-worker/src/exportReel.ts:268-305`
// exactly:
//
//   - CSS transitions (the `.scene` opacity 80ms cross-fade is the
//     main one) → `finish()`. They snap to end state. Each frame
//     the worker captures restarts the transition via the `.active`
//     class toggle, and we want end state (opacity:1) every time.
//   - CSS @keyframes animations → `pause()` then `currentTime =
//     (t - sceneStart) * 1000`. `currentTime` is set in
//     milliseconds-from-animation-start and INCLUDES the
//     `animation-delay` phase per the Web Animations spec, so the
//     visible state at a given `offsetMs` matches what the worker
//     captures at the same absolute time `t = sceneStart +
//     offsetMs / 1000`.
//
// Subtle parity points worth knowing:
//
//   - We do NOT play the master video. Bundled Chromium can't
//     decode H.264 reliably and seeking would race the screenshot.
//     Instead, we manually toggle `.scene-N.active` (mirroring
//     what the canonical player script's `updateOnTime` does at
//     t=0 — it's a one-liner: `el.classList.toggle("active",
//     isActive)`). The worker also dispatches a manual
//     `timeupdate` event when master can't seek; this is the same
//     deterministic shortcut. See exportReel.ts:233-237, 242-244.
//
//   - Same Chrome launch flags as the worker
//     (`apps/export-worker/src/exportReel.ts:29-36`). Same flags ⇒
//     same rendering. Without `--disable-renderer-backgrounding`
//     in particular, headless Chrome can throttle the iframe's
//     animation timeline mid-screenshot.
//
//   - Viewport pinned at 1080×1920 (the production reel format).
//     Worker uses the same dimensions; pixelmatch fails fast on
//     dimension mismatch.
//
// Filename note: `.mjs` to match the existing 100+ smokes (see
// pixelDiff helper header for the rationale).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..", "..");

// Lazy-loaded TS modules; both helpers and the smoke share the
// same load (via `await loadRenderer()`) to avoid re-loading the
// renderer per case. Running under tsx makes the .ts imports
// resolvable from within .mjs files.
let _renderer = null;
async function loadRenderer() {
  if (_renderer) return _renderer;
  const compositionRenderer = await import(
    join(repoRoot, "packages/shared/src/render/compositionRenderer.ts")
  );
  const bake = await import(
    join(repoRoot, "apps/web/src/lib/bakePlayerScript.ts")
  );
  _renderer = {
    renderPieceHtml: compositionRenderer.renderPieceHtml,
    bakePlayerScript: bake.bakePlayerScript,
  };
  return _renderer;
}

// Mirror the worker's Chrome launch flags exactly. Any drift here
// is a parity-test bug — same flags = same rendering. See
// apps/export-worker/src/exportReel.ts:29-36.
const CHROME_ARGS = [
  "--autoplay-policy=no-user-gesture-required",
  "--disable-dev-shm-usage",
  "--no-sandbox",
  "--disable-background-timer-throttling",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
];

/**
 * Build the baked stage HTML for a piece.
 *
 * @param {object} args
 * @param {import('../../packages/shared/src/types.ts').ContentPiece} args.piece
 * @param {import('../../packages/shared/src/render/compositionRenderer.ts').RenderContext} args.ctx
 * @returns {Promise<{ bakedHtml: string, totalDurationSec: number }>}
 */
export async function bakeStageHtml({ piece, ctx }) {
  const { renderPieceHtml, bakePlayerScript } = await loadRenderer();
  const rawHtml = renderPieceHtml(piece, ctx);
  const scenes = piece.storyboard?.scenes ?? [];
  const totalDurationSec = scenes.reduce(
    (sum, s) => sum + (Number(s.durationSec) || 0),
    0,
  );
  const bakedHtml = bakePlayerScript({
    html: rawHtml,
    scenes,
    totalDurationSec,
  });
  return { bakedHtml, totalDurationSec };
}

/**
 * Capture a single screenshot from the preview path at the
 * requested scene + offset.
 *
 * @param {object} opts
 * @param {import('../../packages/shared/src/types.ts').ContentPiece} opts.piece
 * @param {import('../../packages/shared/src/render/compositionRenderer.ts').RenderContext} opts.ctx
 * @param {string} opts.outPath  Where to write the PNG.
 * @param {number} [opts.sceneIndex=0]  0-based scene index.
 * @param {number} [opts.offsetMs=600]  Milliseconds within the scene.
 * @param {string} [opts.workDir]  Working dir for the stage HTML.
 *   Falls back to a per-call tempdir.
 * @returns {Promise<void>}
 */
export async function capturePreviewFrame(opts) {
  const {
    piece,
    ctx,
    outPath,
    sceneIndex = 0,
    offsetMs = 600,
  } = opts;
  const workDir =
    opts.workDir ??
    fs.mkdtempSync(path.join(os.tmpdir(), "rc-preview-"));

  const { bakedHtml } = await bakeStageHtml({ piece, ctx });

  // Compute scenesMeta the same way the canonical player script
  // does (cumulative durations, 1-indexed). The hook will inject
  // this onto `window.__reelchainExportSceneMeta` so animation
  // freezing can resolve per-scene `startSec`.
  const scenes = piece.storyboard?.scenes ?? [];
  let cursor = 0;
  const scenesMeta = scenes.map((s, i) => {
    const dur = Number(s.durationSec) || 0;
    const startSec = cursor;
    cursor += dur;
    return { index: i + 1, startSec, endSec: cursor };
  });

  const stagePath = path.join(workDir, "stage.html");
  fs.writeFileSync(stagePath, bakedHtml, "utf8");
  const stageUrl = pathToFileURL(stagePath).toString();

  // The target scene (1-based for CSS class match).
  const targetSceneNum = sceneIndex + 1;
  const absoluteTimeSec =
    scenesMeta[sceneIndex]?.startSec + offsetMs / 1000;

  const browser = await chromium.launch({
    headless: true,
    args: CHROME_ARGS,
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1080, height: 1920 },
      deviceScaleFactor: 1,
      reducedMotion: "no-preference",
      bypassCSP: true,
    });
    const page = await context.newPage();

    // Inject sceneMeta + the worker's chrome-hiding CSS BEFORE
    // navigation, same as the worker's `addInitScript` pattern.
    //
    // The chrome-hiding block is COPIED VERBATIM from
    // exportReel.ts:91-106 (the `injectChromeHidingCss` IIFE
    // inside `PAGE_HOOK_SCRIPT`). Without it, the preview keeps
    // the baked-in `.hud` / `.controls` / `#progressFill` chrome
    // visible while the worker's hook hides them — every case
    // would fail with a ~5% diff just from the HUD strip at top
    // and the playback controls at bottom. The body background
    // is also forced to black to match the worker's output
    // canvas (live preview iframes have a transparent body that
    // bleeds through to a different surface color than the
    // worker's stage-server-served HTML — same bake, different
    // surroundings).
    await page.addInitScript((meta) => {
      window.__reelchainExportSceneMeta = meta;
      // Match the worker's exportMode signal so the canonical
      // player script, if it ever checks this flag, knows it's
      // not in live-playback mode. The canonical script
      // currently doesn't branch on it but the worker does —
      // keeping them identical avoids future drift.
      window.__reelchainExportMode = "worker";
      // ── Hide the baked-in player chrome. Copied verbatim
      //    from exportReel.ts:91-106. Don't drift this without
      //    updating the worker.
      (function injectChromeHidingCss() {
        var css =
          ".hud, .controls, #progressFill { display: none !important; }" +
          "body { margin: 0 !important; padding: 0 !important; background: black; }";
        var style = document.createElement("style");
        style.setAttribute("data-reelchain-export-worker", "");
        style.textContent = css;
        function insert() {
          var target = document.head || document.documentElement;
          if (target) target.appendChild(style);
        }
        if (document.head) {
          insert();
        } else {
          document.addEventListener("DOMContentLoaded", insert);
        }
      })();
    }, scenesMeta);

    await page.goto(stageUrl, { waitUntil: "load" });

    // Wait for fonts and two RAFs (worker does the same in its
    // ready() hook — exportReel.ts:188-196). Without this, the
    // first frame can capture before the font CSS resolves and
    // headlines reflow mid-screenshot.
    await page.evaluate(async () => {
      const fontsP =
        (document.fonts && document.fonts.ready) || Promise.resolve();
      await fontsP;
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );
    });

    // Activate the target scene + freeze animations. Mirrors the
    // worker's setTime() phase 2+3 (exportReel.ts:265-305).
    // We skip the master seek (phase 1) because (a) bundled
    // Chromium can't reliably decode H.264 and (b) for a 1-scene
    // 2s piece, manually toggling .scene-1.active is byte-identical
    // to what the canonical script would do at t=0..duration.
    await page.evaluate(
      async ({ targetSceneNum, absoluteTimeSec }) => {
        // 1. Activate the target scene. The .scene[opacity:0]
        //    rule in baseStyles.ts makes scenes invisible by
        //    default; .scene.active flips opacity to 1.
        //
        //    We also set data-scene-state="active" for v27+
        //    pieces (compositionRenderer.ts:976 emits these as
        //    "inactive" at bake time; the canonical script
        //    toggles them on activation).
        const allScenes = document.querySelectorAll(".scene");
        for (const s of allScenes) {
          s.classList.remove("active");
          if (s.hasAttribute("data-scene-state")) {
            s.setAttribute("data-scene-state", "inactive");
          }
        }
        const target = document.querySelector(`.scene-${targetSceneNum}`);
        if (!target) {
          throw new Error(`scene-${targetSceneNum} not found in DOM`);
        }
        target.classList.add("active");
        if (target.hasAttribute("data-scene-state")) {
          target.setAttribute("data-scene-state", "active");
        }

        // 2. Two RAFs to let the .active class commit before
        //    freezing animations. Same wait the worker does after
        //    its seek dispatch (exportReel.ts:264-267).
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        );

        // 3. Pause every animation; set currentTime to the
        //    scene-relative time. Algorithm copied byte-for-byte
        //    from exportReel.ts:268-305 — same library calls,
        //    same per-scene-start resolution, same transition
        //    finish(), same Math.max(0, …) clamp.
        const meta = window.__reelchainExportSceneMeta || [];
        function findSceneStartForNode(node) {
          while (node && node !== document.body && node !== document) {
            if (
              node.classList &&
              node.classList.contains("scene")
            ) {
              const m = (node.className || "").match(/\bscene-(\d+)\b/);
              if (m && meta.length) {
                const idx = parseInt(m[1], 10);
                for (let i = 0; i < meta.length; i++) {
                  if (meta[i].index === idx) return meta[i].startSec;
                }
              }
              return 0;
            }
            node = node.parentNode;
          }
          return 0;
        }
        const t = absoluteTimeSec;
        const anims = document.documentElement.getAnimations({
          subtree: true,
        });
        for (const a of anims) {
          // CSSTransition handling matches worker's exact branch.
          // typeof CSSTransition guards against environments
          // where the constructor isn't exposed (the worker uses
          // the same guard).
          if (
            typeof CSSTransition !== "undefined" &&
            a instanceof CSSTransition
          ) {
            try {
              a.finish();
            } catch (_e) {
              /* skip */
            }
            continue;
          }
          const animTarget = (a.effect && a.effect.target) || null;
          const sceneStart = animTarget
            ? findSceneStartForNode(animTarget)
            : 0;
          const relativeMs = Math.max(0, (t - sceneStart) * 1000);
          try {
            a.pause();
            a.currentTime = relativeMs;
          } catch (_e) {
            /* skip; some Animation subclasses reject */
          }
        }

        // 4. Two more RAFs to let the frozen state paint before
        //    the screenshot reads pixels. Same idea as the
        //    worker's waitForRafsTwice between scene-meta
        //    inject and screenshot.
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        );
      },
      { targetSceneNum, absoluteTimeSec },
    );

    // One extra short settle. Worker uses no extra wait here
    // beyond the RAFs in setTime, but a 50ms pause shaves
    // flakiness off subpixel font/transform settling without
    // making us depend on any real-time event. If a case shows
    // intra-run jitter > 0.001 in the determinism check, bump
    // this to 100ms before raising the threshold.
    await page.waitForTimeout(50);

    await page.screenshot({ path: outPath, fullPage: false });

    await page.close();
    await context.close();
  } finally {
    await browser.close();
  }
}
