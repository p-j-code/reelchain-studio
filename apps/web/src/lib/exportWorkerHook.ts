// apps/web/src/lib/exportWorkerHook.ts
//
// v0.31 — Headless export worker page-side hook.
//
// This file is BUNDLED INTO THE BAKED REEL HTML by bakePlayerScript.
// When the worker loads the stage URL with `?exportMode=worker`, this
// hook installs `window.__reelchainExportWorker` — the only contract
// between the worker and the page.
//
// The hook is purely additive. It does NOT run in normal preview mode
// (the URL param gates it), and it does NOT interfere with the existing
// in-app deterministicExport.ts path. You can ship this alongside the
// old export and A/B them on the same reel.
//
// What the hook does on each frame:
//   1. Pause every CSS / WAAPI animation and set currentTime = t*1000.
//      This is the entire reason this path works: Chrome's own
//      animation engine paints the frame instead of a JS twin.
//   2. Seek every <video> element to its scene-local time. Await the
//      seeked event so the frame buffer reflects the new time.
//   3. Wait 2 rAFs for the compositor to paint. The screenshot from
//      Playwright then captures the committed frame.
//
// Why this is safe for you to deploy now:
//   - The hook is dormant unless `?exportMode=worker` is in the URL.
//   - Your existing iframe preview / deterministic export are untouched.
//   - Any breakage in the worker path doesn't affect users.

/* eslint-disable @typescript-eslint/no-explicit-any */

declare global {
  interface Window {
    __reelchainExportWorker?: ExportWorkerApi;
  }
}

export interface ExportWorkerApi {
  /** Wait for fonts, images, and video metadata to be loaded before the
   *  worker starts capturing frames. Called once. */
  ready(): Promise<void>;
  /** Total reel duration in seconds. Worker uses this × fps for frame count. */
  getDuration(): Promise<number>;
  /** URL of the master <video>'s source, for server-side audio extract.
   *  Null = silent export. */
  getMasterVideoUrl(): Promise<string | null>;
  /** Output viewport size. Worker compares to its launch viewport. */
  getSize(): Promise<{ width: number; height: number }>;
  /** Seek every animation and video to time `t` (seconds). Awaits paint. */
  setTime(t: number): Promise<void>;
}

export interface InstallExportWorkerHookArgs {
  /** Total reel duration in seconds (from your scene timeline). */
  getDurationSec: () => number;
  /** Output frame size. */
  getSize: () => { width: number; height: number };
  /** Return URL of the master <video>'s `src`, if the reel has one.
   *  Worker fetches this with ffmpeg for audio. */
  getMasterVideoUrl: () => string | null;
  /** All <video> elements the worker should seek per frame. Master +
   *  every active pane. The hook handles seeking; you just enumerate. */
  getVideoElements: () => HTMLVideoElement[];
  /** Optional: a Document other than `document` (e.g. iframe.contentDocument).
   *  Defaults to top-level document. Worker calls getAnimations() here. */
  getAnimationRoot?: () => Document;
  /** Optional: app-specific readiness check that should resolve before
   *  the worker starts. E.g. "assembled HTML scene tree is mounted." */
  waitForReady?: () => Promise<void>;
  /** Optional: per-frame hook called BEFORE animations are stepped.
   *  Use it to drive any rAF-based JS animations (if any). For pure CSS
   *  reels you don't need this. */
  onSetTime?: (tSec: number) => void;
}

/**
 * Install the export-worker page hook. No-op unless `?exportMode=worker`
 * is present in the URL. Call this from the same place that mounts your
 * baked reel HTML — typically at the end of bakePlayerScript output.
 *
 * @example
 *   installExportWorkerHook({
 *     getDurationSec: () => piece.assembledReel.durationSec,
 *     getSize: () => ({ width: 1080, height: 1920 }),
 *     getMasterVideoUrl: () => piece.assembledReel.masterUrl ?? null,
 *     getVideoElements: () => Array.from(document.querySelectorAll("video")),
 *   });
 */
export function installExportWorkerHook(args: InstallExportWorkerHookArgs): void {
  const params = new URLSearchParams(window.location.search);
  if (params.get("exportMode") !== "worker") return;

  // Kill smooth-scroll behavior that could interfere with deterministic
  // layout sampling.
  document.documentElement.style.scrollBehavior = "auto";

  // Pause everything immediately so we don't waste cycles animating
  // between `goto` and the first `setTime`.
  const root = args.getAnimationRoot?.() ?? document;

  // Pause master video on load; the hook drives currentTime explicitly.
  const pauseAllVideos = () => {
    for (const v of args.getVideoElements()) {
      try {
        v.pause();
        v.muted = true;
      } catch {
        /* ignore */
      }
    }
  };
  pauseAllVideos();

  const api: ExportWorkerApi = {
    async ready() {
      // 1. App-level readiness (assembled HTML mounted, scenes ready).
      if (args.waitForReady) {
        try {
          await args.waitForReady();
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn("[reelchain:export-worker] waitForReady threw", err);
        }
      }

      // 2. Fonts.
      try {
        await document.fonts.ready;
      } catch {
        /* not all browsers; ignore */
      }

      // 3. All <img> elements.
      const imgs = Array.from(document.querySelectorAll("img"));
      await Promise.all(
        imgs.map(
          (img) =>
            new Promise<void>((res) => {
              if (img.complete && img.naturalWidth > 0) return res();
              const done = () => res();
              img.addEventListener("load", done, { once: true });
              img.addEventListener("error", done, { once: true });
              // Safety: don't hang forever on a stuck asset.
              setTimeout(done, 5000);
            }),
        ),
      );

      // 4. All <video> metadata loaded — needed before currentTime seeks.
      const videos = args.getVideoElements();
      await Promise.all(
        videos.map(
          (v) =>
            new Promise<void>((res) => {
              v.muted = true;
              v.pause();
              if (v.readyState >= 1 /* HAVE_METADATA */) return res();
              const done = () => res();
              v.addEventListener("loadedmetadata", done, { once: true });
              v.addEventListener("error", done, { once: true });
              setTimeout(done, 10_000);
            }),
        ),
      );

      // 5. One extra rAF tick so the initial layout has committed before
      // the worker takes its first screenshot.
      await new Promise<void>((res) =>
        requestAnimationFrame(() => requestAnimationFrame(() => res())),
      );
    },

    async getDuration() {
      return args.getDurationSec();
    },

    async getMasterVideoUrl() {
      return args.getMasterVideoUrl();
    },

    async getSize() {
      return args.getSize();
    },

    async setTime(t: number) {
      args.onSetTime?.(t);

      // ── Freeze every animation to absolute time t ────────────────
      // getAnimations({ subtree: true }) on the root <html> element
      // walks the entire DOM tree. We call it on documentElement
      // (typed Animatable) rather than `document` because the
      // Document-level getAnimations() signature in DOM types doesn't
      // accept the subtree option, even though the browser supports it.
      const anims = root.documentElement.getAnimations({ subtree: true });
      for (const a of anims) {
        try {
          a.pause();
          // currentTime is in milliseconds. The animation's startTime
          // is irrelevant — we set absolute timeline position.
          a.currentTime = t * 1000;
        } catch {
          // Some animations (e.g. infinite with no fill, or with a
          // negative iterationStart) can throw on currentTime set past
          // their iteration boundary. Safe to skip; the next setTime
          // call recovers them. The browser still paints the last
          // committed state.
        }
      }

      // ── Seek every video to its scene-local time ─────────────────
      // Convention for scene-local timing: the page tags each pane
      // <video> with `data-reelchain-scene-start` (seconds) when it
      // mounts. If not present, treat the video as master-aligned.
      const videos = args.getVideoElements();
      await Promise.all(
        videos.map(async (v) => {
          if (!isFinite(v.duration) || v.duration <= 0) return;
          const startAttr = v.dataset.reelchainSceneStart;
          let targetTime: number;
          if (startAttr != null) {
            const start = Number(startAttr);
            // Loop within pane duration so scene-local clips repeat
            // exactly the way they do during live preview.
            const local = Math.max(0, t - start);
            targetTime = local % v.duration;
          } else {
            targetTime = Math.min(t, v.duration);
          }

          // Skip a no-op seek (currentTime is float; tolerate 1ms drift).
          if (Math.abs(v.currentTime - targetTime) < 0.001) return;

          v.currentTime = targetTime;
          await new Promise<void>((res) => {
            const done = () => res();
            v.addEventListener("seeked", done, { once: true });
            // Safety net: a seek to a time the video can't satisfy
            // (e.g. corrupt frame index) would otherwise stall the
            // export indefinitely.
            setTimeout(() => {
              v.removeEventListener("seeked", done);
              res();
            }, 500);
          });
        }),
      );

      // ── Wait for the compositor to paint ─────────────────────────
      // Two rAFs: first to flush style/layout, second to commit the
      // composited frame. Without this the first frame after a seek
      // can be a stale buffer.
      await new Promise<void>((res) =>
        requestAnimationFrame(() => requestAnimationFrame(() => res())),
      );
    },
  };

  window.__reelchainExportWorker = api;

  // Surface a visible signal in DevTools so you can confirm install
  // worked when you load the stage URL directly in a normal browser
  // for debugging.
  // eslint-disable-next-line no-console
  console.info("[reelchain:export-worker] hook installed");
}
