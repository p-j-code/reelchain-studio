(function installExportWorkerHook() {
  window.__reelchainExportMode = "worker";

  // ── v0.36-phase-B7 — Phase 0 timing snapshot ─────────────────────
  // Continuously accumulated by setTime; read ONCE by the worker
  // after the frame loop. Initialized empty so reads before any
  // setTime call returns valid zeros. The "enabled" flag is set by
  // the worker via addInitScript BEFORE this hook runs (so it
  // appears on window already); we read it defensively and default
  // to false. When disabled, every timing block in setTime is a
  // single boolean check + branch — no perf.now() calls, no
  // accumulator writes.
  if (!window.__reelchainExportTimingSnapshot) {
    window.__reelchainExportTimingSnapshot = {
      masterSeekMs: 0,
      animsFreezeMs: 0,
      panesSeekMs: 0,
      rafWaitMs: 0,
      panesTimeouts: 0,
      // v0.36-phase-B10 — master-img-swap-failure counter. After B10
      // the master visual is an <img>, not a <video>; this counter
      // increments when the img's load state was not ready
      // (img.complete === false OR img.naturalWidth === 0) at the
      // moment we observed it post-swap. The field name + [summary]
      // line position are preserved from B9.1 so the parser surface
      // is unchanged; only the semantics changed. Healthy export = 0.
      masterTimeouts: 0,
      // webglRenderer is populated lazily on the first setTime call
      // (one-time cost) so we don't fight DOMContentLoaded for canvas
      // creation timing.
      webglRenderer: "",
      _webglRendererProbed: false
    };
  }
  function timingEnabled() {
    return window.__reelchainExportTimingEnabled === true;
  }
  function tick() { return performance.now(); }
  function snap() { return window.__reelchainExportTimingSnapshot; }

  // ── v0.36-phase-B8 fix-A2 — clone-seek cache ─────────────────────
  // Records master.currentTime at the moment we last synced the
  // pane-video clones to it. On subsequent setTime calls, Phase 4
  // checks whether master.currentTime has advanced past 0.001s of
  // this cached value; if not, every clone is still at the value
  // its previous seek targeted, so the entire clone-seek branch is
  // short-circuited. Catches:
  //   1. End-of-reel padding frames (master.duration < reel duration)
  //   2. Hold frames (scenes where master is paused at a boundary)
  //   3. The Phase 1 no-op branch (master.currentTime already equals
  //      the requested target — synthetic "seeked" dispatch only)
  // NaN sentinel = "no successful clone seek yet"; the Math.abs check
  // (Math.abs(NaN) < 0.001) evaluates to false, so the first frame
  // always proceeds through the real seek path.
  // Persistent across setTime calls (IIFE scope, not function-local);
  // reset only when this hook re-installs (browser context restart).
  var _lastMasterCurrentTimeAtCloneSeek = NaN;

  // ── Hide the baked-in player chrome ──────────────────────────────
  (function injectChromeHidingCss() {
    var css = ".hud, .controls, #progressFill { display: none !important; }" +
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

  function getAllVideos() {
    return Array.prototype.slice.call(document.querySelectorAll("video"));
  }

  function getMasterVideo() {
    return document.getElementById("master");
  }

  function getSceneMeta() {
    return window.__reelchainExportSceneMeta || [];
  }

  /**
   * Walk up from a node to find its enclosing .scene element, then
   * return that scene's startSec from the injected scenesMeta.
   * Returns 0 if the element isn't inside a scene (e.g., it's a
   * page-level animation, or scenesMeta wasn't injected).
   */
  function findSceneStartForNode(node) {
    var meta = getSceneMeta();

    // v0.36-phase-B11 — explicit data-scene-index fast-path.
    //
    // The bake emits data-scene-index on every .rc-caption-bake div
    // (bakeCaptionsForWorker.ts:322), and the composition renderer
    // emits the same attribute on every <section class="scene scene-N">
    // (compositionRenderer.ts:1019). Reading the attribute is robust
    // against DOM-walk edge cases — className token-list mismatches,
    // future restructuring that nests captions one extra layer deep,
    // or any case where the ancestor className walk below would miss.
    //
    // Behaviour on miss is identical to pre-B11: silently fall through
    // to the existing className walk. So this fast-path is purely
    // additive — it can only resolve the same answer faster, or
    // resolve when the walk would have returned 0.
    //
    // Lookup pattern matches the existing walk (linear search:
    // meta[i].index === idx) so meta semantics stay consistent. The
    // attribute is 1-based to match SceneMetaEntry.index (see
    // deterministicExport.ts:599-602) and the .scene-N class.
    if (node && node.closest) {
      var withIdx = node.closest("[data-scene-index]");
      if (withIdx) {
        var attrVal = withIdx.getAttribute("data-scene-index");
        if (attrVal !== null && attrVal !== "") {
          var attrIdx = parseInt(attrVal, 10);
          if (!isNaN(attrIdx) && meta.length) {
            for (var k = 0; k < meta.length; k++) {
              if (meta[k].index === attrIdx) return meta[k].startSec;
            }
          }
        }
      }
    }

    while (node && node !== document.body && node !== document) {
      if (node.classList && node.classList.contains("scene")) {
        var m = (node.className || "").match(/\bscene-(\d+)\b/);
        if (m && meta.length) {
          var idx = parseInt(m[1], 10);
          for (var i = 0; i < meta.length; i++) {
            if (meta[i].index === idx) return meta[i].startSec;
          }
          // v0.38-phase-8 (m8) — scene-N found in the DOM but N is not
          // in scenesMeta. Pre-m8 this fell through to the silent
          // `return 0`, so a late scene whose index didn't match meta
          // would have every animation play from absolute reel start
          // (frozen / garbled late-scene timing) with NO diagnostic.
          // Warn so the off-by-one is visible in the export log.
          console.warn(
            '[reelchain/pageHook] findSceneStartForNode: scene-' + idx +
            ' not found in scenesMeta (length=' + meta.length + ', indices=[' +
            meta.map(function(e) { return e.index; }).join(',') +
            ']). Returning 0 — late-scene animation will play from reel start.'
          );
        }
        return 0;
      }
      node = node.parentNode;
    }
    return 0;
  }

  function pauseAllVideos() {
    var vids = getAllVideos();
    for (var i = 0; i < vids.length; i++) {
      try {
        vids[i].pause();
        vids[i].muted = true;
        vids[i].autoplay = false;
        vids[i].loop = false;
      } catch (e) { /* ignore */ }
    }
  }

  document.addEventListener("DOMContentLoaded", pauseAllVideos);

  function waitForRafsTwice() {
    return new Promise(function (res) {
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { res(); });
      });
    });
  }

  function waitForImg(img) {
    return new Promise(function (res) {
      if (img.complete && img.naturalWidth > 0) return res();
      var done = function () { res(); };
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
      setTimeout(done, 5000);
    });
  }

  function waitForVideoMeta(v) {
    return new Promise(function (res) {
      try { v.muted = true; v.pause(); } catch (e) { /* ignore */ }
      if (v.readyState >= 1) return res();
      var done = function () { res(); };
      v.addEventListener("loadedmetadata", done, { once: true });
      v.addEventListener("error", done, { once: true });
      setTimeout(done, 10000);
    });
  }

  // ── v0.38-phase-4 — per-frame transition opacity helpers ─────────
  //
  // Phase 3 (the getAnimations() freeze in setTime) jumps every CSS
  // transition to its END state via .finish(): a dissolving scene snaps
  // straight to opacity 0/1 and the #fade-overlay snaps to 0/1,
  // discarding the eased gradient. That collapses every configured
  // dissolve / fade-to-black into a 1-frame hard cut in the exported
  // MP4. Phase 3.5 (below, in setTime) re-derives the correct per-frame
  // opacity from the global time t and writes it inline with
  // transition:none so the screenshot captures the exact value.
  //
  // The math MUST stay identical to deterministicExport.ts (cssEaseAt /
  // fadeOpacityAt / computeFadeOverlayOpacityTs) so the worker MP4
  // matches the in-app export AND the live preview frame-for-frame.

  // CSS `ease` keyword = cubic-bezier(0.25, 0.1, 0.25, 1), solved with
  // Newton-Raphson then a bisection fallback. Copied VERBATIM from
  // deterministicExport.ts cssEaseAt — do NOT approximate with a
  // polynomial / linear ramp (linear is wrong by ~30% at the midpoint;
  // cssEase(0.5) ≈ 0.80, not 0.5).
  function cssEase(p) {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    var x1 = 0.25, y1 = 0.1, x2 = 0.25, y2 = 1.0;
    var cx = 3 * x1;
    var bx = 3 * (x2 - x1) - cx;
    var ax = 1 - cx - bx;
    var cy = 3 * y1;
    var by = 3 * (y2 - y1) - cy;
    var ay = 1 - cy - by;
    function sampleX(s) { return ((ax * s + bx) * s + cx) * s; }
    function sampleY(s) { return ((ay * s + by) * s + cy) * s; }
    function sampleDerivX(s) { return (3 * ax * s + 2 * bx) * s + cx; }
    var s = p;
    for (var i = 0; i < 8; i++) {
      var x = sampleX(s) - p;
      if (Math.abs(x) < 1e-6) return sampleY(s);
      var dx = sampleDerivX(s);
      if (Math.abs(dx) < 1e-6) break;
      s -= x / dx;
    }
    var lo = 0, hi = 1;
    s = p;
    for (var j = 0; j < 32; j++) {
      var xb = sampleX(s);
      if (Math.abs(xb - p) < 1e-6) return sampleY(s);
      if (p > xb) lo = s; else hi = s;
      s = (lo + hi) / 2;
    }
    return sampleY(s);
  }

  // Per-frame cross-fade opacity for a single scene. Mirrors
  // deterministicExport.ts fadeOpacityAt EXACTLY. Applies to BOTH
  // dissolve and fade-to-black scenes: the runtime player sets a CSS
  // opacity transition (and toggles .active) for any scene with a
  // configured transition, so the export must reproduce the same
  // .scene opacity ramp the preview shows. hasPredecessor /
  // hasSuccessor switch the enter / exit ramps off at the reel edges
  // (scene[0] never fades in; scene[N-1] never fades out).
  function sceneOpacityAt(tSec, startSec, endSec, fadeSec, hasPredecessor, hasSuccessor) {
    if (fadeSec <= 0) return (tSec >= startSec && tSec < endSec) ? 1 : 0;
    if (tSec < startSec) return 0;
    if (tSec < startSec + fadeSec) {
      return hasPredecessor ? cssEase((tSec - startSec) / fadeSec) : 1;
    }
    if (tSec < endSec) return 1;
    if (!hasSuccessor) return 1;
    if (tSec < endSec + fadeSec) {
      return 1 - cssEase((tSec - endSec) / fadeSec);
    }
    return 0;
  }

  // #fade-overlay opacity. Mirrors the runtime player's overlay state
  // machine (bakePlayerScript.ts updateOnTime) AND deterministicExport.ts
  // computeFadeOverlayOpacityTs: the overlay rises 0→1 over the last
  // fadeSec of an OUTGOING 'fade' scene, peaks (full black) on the scene
  // boundary, then falls 1→0 over the first fadeSec of the INCOMING
  // scene. Returns 0 outside any fade-to-black window. `scenes` is
  // window.__reelchainScenes; transition type / duration are read off
  // the live .scene-N elements so the overlay follows the same per-scene
  // outTransition the player honoured.
  function fadeOverlayOpacityAt(tSec, scenes) {
    var n = scenes.length;
    if (n === 0) return 0;
    // Active scene = the one whose [startSec, endSec) contains t, else
    // the last scene (post-roll). Same selection the player uses.
    var aIdx = -1;
    for (var i = 0; i < n; i++) {
      if (tSec >= scenes[i].startSec && tSec < scenes[i].endSec) { aIdx = i; break; }
    }
    if (aIdx < 0) aIdx = n - 1;
    var active = scenes[aIdx];
    var activeEl = document.querySelector(".scene-" + active.index);
    // Case 1 — active scene fades OUT to black in its last fadeSec.
    if (activeEl && activeEl.getAttribute("data-transition-type") === "fade") {
      var ams = parseInt(activeEl.getAttribute("data-transition-ms") || "0", 10);
      // fix-r1-3: re-clamp ams against fitted scene durations.
      // fix-r2-2: extend to terminal scene. In lockstep with bakePlayerScript.ts and deterministicExport.ts.
      if (ams > 0 && aIdx < n - 1) {
        // Cross-scene: half the shorter adjacent fitted scene.
        var nextActiveMeta = scenes[aIdx + 1];
        var fmaxA = Math.floor(Math.min(active.durationSec, nextActiveMeta.durationSec) * 500);
        ams = Math.min(ams, fmaxA);
      } else if (ams > 0) {
        // Terminal: full fitted active-scene duration.
        var fmaxA = Math.floor(active.durationSec * 1000);
        ams = Math.min(ams, fmaxA);
      }
      if (ams > 0) {
        var afs = ams / 1000;
        if (tSec >= active.endSec - afs && tSec < active.endSec) {
          return cssEase((tSec - (active.endSec - afs)) / afs);
        }
      }
    }
    // Case 2 — previous scene faded out; reveal FROM black over the
    // active scene's first fadeSec (the predecessor owns the duration).
    if (aIdx > 0) {
      var prev = scenes[aIdx - 1];
      var prevEl = document.querySelector(".scene-" + prev.index);
      if (prevEl && prevEl.getAttribute("data-transition-type") === "fade") {
        var pms = parseInt(prevEl.getAttribute("data-transition-ms") || "0", 10);
        // fix-r1-3: re-clamp pms against fitted durations (prev + active).
        // In lockstep with bakePlayerScript.ts and deterministicExport.ts.
        if (pms > 0) {
          var fmaxP = Math.floor(Math.min(prev.durationSec, active.durationSec) * 500);
          pms = Math.min(pms, fmaxP);
        }
        if (pms > 0) {
          var pfs = pms / 1000;
          if (tSec < active.startSec + pfs) {
            return 1 - cssEase((tSec - active.startSec) / pfs);
          }
        }
      }
    }
    return 0;
  }

  var api = {
    ready: function () {
      pauseAllVideos();
      var pFonts = (document.fonts && document.fonts.ready) || Promise.resolve();
      var imgs = Array.prototype.slice.call(document.querySelectorAll("img"));
      var pImgs = Promise.all(imgs.map(waitForImg));
      var vids = getAllVideos();
      var pVids = Promise.all(vids.map(waitForVideoMeta));
      return Promise.all([pFonts, pImgs, pVids]).then(waitForRafsTwice);
    },

    getDuration: function () {
      var master = getMasterVideo();
      if (master && isFinite(master.duration) && master.duration > 0) {
        return Promise.resolve(master.duration);
      }
      return Promise.resolve(0);
    },

    getMasterVideoUrl: function () {
      var master = getMasterVideo();
      if (!master) return Promise.resolve(null);
      return Promise.resolve(master.currentSrc || master.src || null);
    },

    getSize: function () {
      return Promise.resolve({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    },

    setTime: function (t) {
      var master = getMasterVideo();
      var vids = getAllVideos();

      // v0.36-phase-B7 — Phase 0 instrumentation. tSetTimeStart is
      // the entry point for masterSeekMs accounting; subsequent
      // phases each have their own tick() captured locally. All
      // accumulation guarded by timingEnabled() so disabled runs
      // skip every snap() write.
      var tSetTimeStart = timingEnabled() ? tick() : 0;

      // First-call WebGL renderer probe (H2 signal). Software-only
      // renderers ("SwiftShader", "ANGLE (Software Rasterizer)")
      // confirm the no-/dev/dri suspicion in the Phase 0 diagnostic.
      // One-time cost (~1 ms); subsequent calls hit the _webglRendererProbed
      // gate and short-circuit.
      if (timingEnabled() && !snap()._webglRendererProbed) {
        snap()._webglRendererProbed = true;
        try {
          var probeC = document.createElement("canvas");
          probeC.width = 1; probeC.height = 1;
          var probeGl = probeC.getContext("webgl") ||
                        probeC.getContext("experimental-webgl");
          if (probeGl) {
            var dbg = probeGl.getExtension("WEBGL_debug_renderer_info");
            if (dbg) {
              snap().webglRenderer = String(
                probeGl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || ""
              );
            } else {
              snap().webglRenderer = String(
                probeGl.getParameter(probeGl.RENDERER) || ""
              );
            }
          }
        } catch (e) { /* skip */ }
      }

      // ── Phase 1: advance master visual + scene activation
      //
      // v0.36-phase-B10 — ARCHITECTURAL SWITCH from <video>.currentTime
      // seeking to <img>.src swap.
      //
      // Pre-B10 (B6 through B9.1) the master was a <video> element and
      // Phase 1 set master.currentTime to t, awaited 'seeked', with a
      // 500 ms setTimeout fallback. Chrome's video decoder cached one
      // decoded 1080×1920 frame per seek and (per Prem's RSS reading
      // on a 2-minute reel) never evicted them, accumulating to
      // ~28 GB. Additionally, in a fraction of seeks Chrome coalesced
      // the 'seeked' dispatch and the setTimeout fired; on B8.1 (100 ms
      // ceiling) this produced wrong-timestamp pixels (master "stuck"
      // while captions/audio advanced); on B9.1 (back to 500 ms) it
      // produced correct pixels but burned 500 ms of wall-clock per
      // affected frame.
      //
      // B10 eliminates the <video> master entirely. The worker pre-
      // extracts every frame of master.mp4 to JPEG files via ffmpeg,
      // performs HTML surgery on the staged page to swap
      // <video id="master"> → <img id="master" class="master-frame">
      // (and likewise for master-clone panes), and injects
      // window.MASTER_FRAME_URLS / MASTER_FRAME_FPS via addInitScript.
      // Per-frame Phase 1 work becomes:
      //   1. Compute frameIdx = floor(t * fps), clamp to range.
      //   2. Swap src on every master-img / master-clone-img element
      //      to MASTER_FRAME_URLS[frameIdx] (sync, no Promise).
      //   3. Invoke the canonical player's exposed
      //      __reelchainPlayerSetActiveScene(t) so the .scene.active
      //      class toggle still happens (Phase 2/3/4 depend on it).
      //
      // No 'seeked' event, no setTimeout, no Promise. The wall-clock
      // for Phase 1 collapses from "0-500 ms" to "essentially zero"
      // and the decoder cache problem disappears entirely (no decoder).
      //
      // Legacy <video> fallback: when MASTER_FRAME_URLS is absent
      // (smoke fixtures, dev scenarios where the worker didn't run
      // pre-extract + surgery), we still need to do *something*
      // sensible — fall back to the B9.1 master seek path so the
      // page hook stays useful in those contexts. In production
      // worker exports MASTER_FRAME_URLS is always populated, so
      // the fallback branch never runs.
      var masterPromise;
      var __b10FrameUrls = window.MASTER_FRAME_URLS;
      var __b10Fps = window.MASTER_FRAME_FPS;
      if (
        __b10FrameUrls &&
        __b10FrameUrls.length > 0 &&
        typeof __b10Fps === "number" &&
        __b10Fps > 0
      ) {
        // B10 fast path: <img> sequence swap.
        var __b10FrameIdx = Math.floor(t * __b10Fps);
        if (__b10FrameIdx < 0) __b10FrameIdx = 0;
        if (__b10FrameIdx >= __b10FrameUrls.length) {
          // End-of-reel padding: master.duration < reel.duration is a
          // legitimate authored case (background music outlasts the
          // master clip). Hold on the last extracted frame to match
          // the pre-B10 <video>'s end-pause behaviour.
          __b10FrameIdx = __b10FrameUrls.length - 1;
        }
        var __b10Url = __b10FrameUrls[__b10FrameIdx];
        // Iterate ALL master-bearing <img> elements. After HTML
        // surgery these are: one #master at the page level
        // (data-reelchain-master-img) and zero-or-more clones inside
        // pane wrappers (data-reelchain-master-clone-img). Same src
        // for every one of them — they all represent "the master at
        // time t" with different geometry / object-fit / position
        // applied via CSS. Chrome de-dupes identical-src image loads
        // across multiple <img> elements (single decode, multiple
        // references), so even five clones is one decode per frame.
        var __b10Imgs = document.querySelectorAll(
          "[data-reelchain-master-img], [data-reelchain-master-clone-img]"
        );
        for (var __b10i = 0; __b10i < __b10Imgs.length; __b10i++) {
          var __b10Img = __b10Imgs[__b10i];
          // Skip the swap if the img already targets this URL (cache
          // hit on the same-frame double-call path; harmless re-set
          // but cheaper to no-op).
          if (__b10Img.getAttribute("src") !== __b10Url) {
            __b10Img.src = __b10Url;
          }
        }
        // Invoke the canonical player's exposed scene-activation
        // function directly. In preview the same function fires via
        // master.timeupdate; here we call it explicitly with the
        // global t since there is no <video> to fire events from.
        //
        // v0.36-phase-B10.4 — backward-compat fallback for v4 player
        // scripts. v5 (the one B10 ships against) exposes the
        // function; older scripts don't. When the function is
        // missing, we synthesize a timeupdate by:
        //
        //   1. Setting master.currentTime = t. The master is an <img>
        //      after surgery — <img> has no native currentTime, but
        //      JS lets us assign arbitrary expando properties on any
        //      DOM element. The v4 player's updateOnTime body reads
        //      'master.currentTime || 0', which now sees t.
        //   2. Dispatching new Event("timeupdate") on the master.
        //      The v4 script attached a 'timeupdate' listener at init
        //      via master.addEventListener — addEventListener works
        //      on <img>, the listener just never fires naturally
        //      because img has no media timeline. Synthetic dispatch
        //      makes it fire, updateOnTime runs, scenes advance.
        //
        // This fallback is the difference between a stuck-on-scene-0
        // export (B10 worker + v4 web app, what Prem hit on
        // reel__34_.mp4) and a working one. Strictly compatibility-
        // glue; the right fix is to redeploy apps/web. Once v5 is
        // live the typeof check passes and this branch never runs.
        if (typeof window.__reelchainPlayerSetActiveScene === "function") {
          try { window.__reelchainPlayerSetActiveScene(t); } catch (e) {}
        } else if (master) {
          // v4-compat path.
          try {
            master.currentTime = t;
            master.dispatchEvent(new Event("timeupdate"));
          } catch (e) {}
        }
        // B10 masterTimeouts semantics: count frames where img.complete
        // is false right after the swap. The actual decode happens
        // async; Phase 2's rAF wait gives it time to settle before
        // page.screenshot. img.complete=false here just means cold
        // cache, not failure. img.complete=true && naturalWidth=0
        // means actual load failure (file missing / corrupt) — also
        // counted here as a single bucket.
        if (timingEnabled()) {
          for (var __b10j = 0; __b10j < __b10Imgs.length; __b10j++) {
            var __b10ImgCheck = __b10Imgs[__b10j];
            if (
              !__b10ImgCheck.complete ||
              __b10ImgCheck.naturalWidth === 0
            ) {
              snap().masterTimeouts++;
              break; // count one timeout per frame, not per img
            }
          }
        }
        masterPromise = Promise.resolve();
      } else if (!master) {
        masterPromise = Promise.resolve();
      } else if (master.tagName === "IMG") {
        // Edge: master IS an <img> (surgery ran) but MASTER_FRAME_URLS
        // wasn't injected (worker addInitScript failed). We can't swap
        // because we don't know the URL list. Do nothing visual; still
        // try to advance scene activation via the player function so
        // the rest of the export doesn't produce all-black scenes.
        //
        // v0.36-phase-B10.4 — same v4-compat fallback as the fast
        // path above. See the long comment there for rationale.
        if (typeof window.__reelchainPlayerSetActiveScene === "function") {
          try { window.__reelchainPlayerSetActiveScene(t); } catch (e) {}
        } else {
          try {
            master.currentTime = t;
            master.dispatchEvent(new Event("timeupdate"));
          } catch (e) {}
        }
        masterPromise = Promise.resolve();
      } else if (!isFinite(master.duration) || master.duration <= 0) {
        // Legacy <video> path, no metadata yet — can't seek. Dispatch
        // timeupdate manually so the canonical script's scene
        // activation still runs.
        try { master.dispatchEvent(new Event("timeupdate")); } catch (e) {}
        masterPromise = Promise.resolve();
      } else {
        // Legacy <video> path. Preserved verbatim from B9.1 so that
        // smoke fixtures / dev scenarios with no MASTER_FRAME_URLS
        // injection still produce correct exports (slow ones).
        var targetMaster = Math.min(t, master.duration);
        if (Math.abs(master.currentTime - targetMaster) < 0.001) {
          // No-op seek won't fire seeked. Dispatch the event manually
          // so the canonical script's updateOnTime still runs.
          try { master.dispatchEvent(new Event("seeked")); } catch (e) {}
          try { master.dispatchEvent(new Event("timeupdate")); } catch (e) {}
          masterPromise = Promise.resolve();
        } else {
          masterPromise = new Promise(function (res) {
            var resolved = false;
            var done = function () {
              if (resolved) return;
              resolved = true;
              res();
            };
            master.addEventListener("seeked", done, { once: true });
            try {
              master.currentTime = targetMaster;
            } catch (e) {
              master.removeEventListener("seeked", done);
              return res();
            }
            // B9.1 500 ms ceiling (legacy path only; B10 fast path
            // never reaches this branch). Documented at the
            // CHANGELOG-v0.36-phase-B9.1.md and the B10 changelog.
            setTimeout(function () {
              master.removeEventListener("seeked", done);
              // Legacy path: in this fallback branch masterTimeouts
              // semantics revert to the pre-B10 meaning (seek
              // setTimeout fired). The smoke fixture / dev path
              // doesn't normally exercise [summary] so this is a
              // benign overload — and the B10 fast path which IS
              // the production code path uses the new semantics.
              if (!resolved && timingEnabled()) {
                snap().masterTimeouts++;
              }
              done();
            }, 500);
          });
        }
      }

      return masterPromise
        // ── Phase 2: give the canonical script's class toggles time to commit
        .then(function () {
          if (timingEnabled()) snap().masterSeekMs += tick() - tSetTimeStart;
          var tRaf1 = timingEnabled() ? tick() : 0;
          return waitForRafsTwice().then(function () {
            if (timingEnabled()) snap().rafWaitMs += tick() - tRaf1;
          });
        })
        // ── Phase 3: freeze every animation at scene-relative time
        .then(function () {
          var tAnim = timingEnabled() ? tick() : 0;
          try {
            var anims = document.documentElement.getAnimations({ subtree: true });
            for (var i = 0; i < anims.length; i++) {
              var a = anims[i];

              // CSS transitions (vs CSS @keyframes animations) show up
              // in getAnimations() too. The .scene element's
              // \`transition: opacity 80ms ease\` is one of these. If
              // we freeze a transition at currentTime=0 it stays at
              // opacity:0 — every scene comes out black.
              //
              // For transitions, just jump them to the end. Each frame
              // restarts the transition from the canonical script's
              // .active class toggle anyway, and we want the END state
              // (opacity:1 for the .scene.active rule). \`finish()\`
              // snaps the animation to its end time and triggers any
              // finish callbacks.
              if (
                typeof CSSTransition !== "undefined" &&
                a instanceof CSSTransition
              ) {
                try { a.finish(); } catch (e) { /* skip */ }
                continue;
              }

              var target = (a.effect && a.effect.target) || null;
              var sceneStart = target ? findSceneStartForNode(target) : 0;
              var relativeMs = Math.max(0, (t - sceneStart) * 1000);
              try {
                a.pause();
                a.currentTime = relativeMs;
              } catch (e) {
                // Infinite no-fill animations can throw when seeked past
                // iteration boundary; skip.
              }
            }
          } catch (e) {
            // getAnimations() unsupported in ancient browsers; skip.
          }
          if (timingEnabled()) snap().animsFreezeMs += tick() - tAnim;
        })
        // ── Phase 3.5: per-frame transition opacity (dissolve + fade-to-black)
        //
        // Phase 3 above froze every CSS transition at its END state via
        // .finish(), collapsing the configured cross-fade / fade-to-black
        // into a hard cut (a dissolving scene snaps to opacity 0/1; the
        // #fade-overlay snaps to 0/1). Here we re-derive the correct
        // opacity for the global time t and write it inline with
        // transition:none so page.screenshot() captures the exact eased
        // value rather than a CSS-interpolated intermediate (Phase 1's
        // updateOnTime re-arms an inline opacity transition each frame).
        //
        // Scene start/end come from window.__reelchainScenes (exposed by
        // the v8 player script) — the SAME fitted timeline the player used
        // to toggle .active, so the ramp windows line up with activation.
        // Best-effort: any failure degrades to Phase 3's hard cut rather
        // than blocking frame capture.
        .then(function () {
          try {
            var scenes = window.__reelchainScenes;
            // No exposed timeline (legacy <v8 player, or non-transition
            // fixture) — nothing to reconstruct; leave Phase 3's state.
            if (!scenes || !scenes.length) return;
            var N = scenes.length;

            // (A) Per-scene cross-fade opacity. Applies to dissolve AND
            //     fade scenes (the player ramps .scene opacity for any
            //     configured transition). Hard cuts keep Phase 3's
            //     end-state. Only in-frame scenes (entering/active/
            //     exiting) are touched; inactive scenes stay at opacity 0.
            var sceneEls = document.querySelectorAll(".scene");
            for (var idx = 0; idx < sceneEls.length; idx++) {
              var el = sceneEls[idx];
              var transType = el.getAttribute("data-transition-type") || "cut";
              var transMs = parseInt(
                el.getAttribute("data-transition-ms") || "0", 10
              );
              // Hard cut → Phase 3's binary end-state is already correct.
              if (transMs <= 0 && transType === "cut") continue;
              var state = el.getAttribute("data-scene-state");
              if (!state || state === "inactive") continue;

              var m = el.className.match(/scene-(\d+)/);
              var sceneNum = m ? parseInt(m[1], 10) : 0;
              var sm = null;
              var smPos = -1;
              for (var k = 0; k < N; k++) {
                if (scenes[k].index === sceneNum) { sm = scenes[k]; smPos = k; break; }
              }
              if (!sm) continue;
              // fix-r1-3: re-clamp transMs against fitted scene durations.
              // In lockstep with bakePlayerScript.ts and deterministicExport.ts.
              if (transMs > 0 && smPos < N - 1) {
                var nextSmLocal = scenes[smPos + 1];
                var fmax = Math.floor(Math.min(sm.durationSec, nextSmLocal.durationSec) * 500);
                transMs = Math.min(transMs, fmax);
              }
              var fadeSec = transMs > 0 ? transMs / 1000 : 0;
              var op = sceneOpacityAt(
                t, sm.startSec, sm.endSec, fadeSec, smPos > 0, smPos < N - 1
              );
              // transition:none defeats the inline opacity transition the
              // player re-armed in Phase 1, so the explicit value paints
              // this frame instead of easing toward it over the next ~N ms.
              el.style.transition = "none";
              el.style.opacity = String(op);
            }

            // (B) Fade-to-black overlay. Only touch it when the piece
            //     actually uses a 'fade' transition — keeps dissolve-only,
            //     cut, and pre-phase-3 pieces byte-identical (their overlay
            //     stays at the player's reset opacity 0). When a fade scene
            //     exists we ALWAYS write the computed value (including 0 at
            //     window edges) so the overlay tracks t exactly.
            var overlay = document.getElementById("fade-overlay");
            if (
              overlay &&
              document.querySelector('.scene[data-transition-type="fade"]')
            ) {
              var overlayOpacity = fadeOverlayOpacityAt(t, scenes);
              overlay.style.transition = "none";
              overlay.style.opacity = String(overlayOpacity);
            }
          } catch (e) {
            // Best-effort — missing transition precision is better than a
            // hung / crashed export. Phase 3's hard cut remains as fallback.
          }
        })
        // ── Phase 4: seek pane (non-master) videos
        //
        // Two groups, identified by src-comparison the same way the
        // canonical player script's isMasterClone helper does
        // (apps/web/src/lib/bakePlayerScript.ts:249-252). compositionRenderer
        // emits non-solo master_video panes as separate <video class="pane-
        // media"> elements whose src equals ctx.masterVideoUrl — i.e. the
        // same source as #master. These are visual CLONES of the master
        // timeline; their currentTime must track master.currentTime so the
        // pixels they show stay in lockstep with what the audio (muxed
        // from master at global t) and captions (frozen via getAnimations
        // at global t) are showing.
        //
        // Group A — master clones: snap to master.currentTime.
        // Group B — genuine asset videos (ai_video / stock_video panes):
        //   honour scene-local time \`(t - sceneStart) % duration\` so an
        //   asset clip that's meant to play from 0 at scene activation
        //   still does.
        //
        // Pre-fix Phase 4 lumped clones in with Group B and seeked them
        // to scene-local time, which clobbered the canonical script's
        // master.seeked listener and produced visible audio/caption
        // desync in split_*/pip_*/overlay compositions: at scene 3
        // (startSec=10s) and global t=12s, the clone showed master[2s]
        // while audio played master[12s] and captions rendered scene 3's
        // reveal beat.
        .then(function () {
          var tPanes = timingEnabled() ? tick() : 0;
          function isMasterClone(v) {
            if (v === master) return false;
            if (!master) return false;
            var ms = master.src || master.currentSrc;
            if (!ms) return false;
            return v.src === ms || v.currentSrc === ms;
          }

          var clones = [];
          var others = [];
          for (var k = 0; k < vids.length; k++) {
            var v = vids[k];
            if (v === master) continue;
            if (isMasterClone(v)) clones.push(v);
            else others.push(v);
          }

          function seekTo(v, targetTime) {
            if (!isFinite(targetTime)) return Promise.resolve();
            if (Math.abs(v.currentTime - targetTime) < 0.001) {
              return Promise.resolve();
            }
            return new Promise(function (res) {
              var resolved = false;
              var done = function () {
                if (resolved) return;
                resolved = true;
                res();
              };
              v.addEventListener("seeked", done, { once: true });
              try { v.currentTime = targetTime; } catch (e) {
                v.removeEventListener("seeked", done);
                return res();
              }
              setTimeout(function () {
                v.removeEventListener("seeked", done);
                // v0.36-phase-B7 — H1 signal. The fallback firing on
                // master clones every frame is the highest-support
                // hypothesis for the 2 hr / 2 min wall-clock ratio.
                // We only count the fallback as a "timeout" if seeked
                // hadn't already resolved — a late seeked event
                // arriving after the timeout also counts (the
                // wall-clock cost was paid either way).
                //
                // v0.36-phase-B8 fix-A1 — timeout ceiling dropped
                // from 500 ms to 100 ms. Pane seekTo is called from
                // Phase 4 (line ~552 below) for the cloned-master and
                // genuine-asset panes; this is the hot path. The
                // master seekTo in Phase 1 (line ~371 above) is a
                // SEPARATE block that still uses 500 ms — its retain
                // is the per-fix scope from the B6 §5 fix-A
                // definition and Prem's "master-seek logic stays
                // untouched" hard constraint for Phase B8.
                //
                // Risk: if Chrome's 'seeked' actually fires in the
                // 100–500 ms window (outcome 2 in B6 §2: slow but
                // not deduped — keyframe-relative load of a new
                // segment), this drop times us out before the real
                // seeked event lands and we paint a frame where the
                // clone is mid-seek. On MacBook with SSD-backed
                // master.mp4 staged in workDir, outcome-2 is
                // expected <50 ms; on a NAS HDD outcome-2 may push
                // 100–150 ms. The post-B8 [summary]'s panes.avg
                // tells us whether 100 ms was tight or loose; B9
                // can tune up or down based on real numbers.
                if (!resolved && timingEnabled()) {
                  snap().panesTimeouts++;
                }
                done();
              }, 100);
            });
          }

          // v0.36-phase-B8 fix-A2 — clone-seek cache check.
          // Captured ONCE here at the top of Phase 4 so every clone
          // in this frame sees the same baseline (avoids the "first
          // clone updates the cache mid-map and subsequent clones
          // short-circuit incorrectly" race). If master.currentTime
          // has not advanced past 0.001s of the value we last synced
          // clones to, every clone is still at the right position
          // from that previous frame's seek — skip the whole map.
          // Math.abs(NaN) < 0.001 is false, so the first frame
          // (cache still NaN sentinel) always falls through to the
          // real seek path. master may be null or have non-finite
          // currentTime; in those cases the inner 'seekTo' calls would
          // bail anyway, so we let them through (not a cache hit).
          var _masterTimeForCloneSeek =
            master && isFinite(master.currentTime)
              ? master.currentTime
              : NaN;
          var _cloneCacheHit =
            isFinite(_masterTimeForCloneSeek) &&
            isFinite(_lastMasterCurrentTimeAtCloneSeek) &&
            Math.abs(
              _masterTimeForCloneSeek - _lastMasterCurrentTimeAtCloneSeek
            ) < 0.001;

          var clonePromises;
          if (_cloneCacheHit) {
            // Every clone is already at master.currentTime from a
            // previous frame's successful seek. No work to do.
            clonePromises = clones.map(function () {
              return Promise.resolve();
            });
          } else {
            clonePromises = clones.map(function (v) {
              // Master may have refused/rounded the Phase 1 seek; use its
              // post-seek currentTime as the source of truth. Defensive
              // against duration NaN: if master isn't ready, just bail
              // (the canonical script's master.seeked listener will
              // already have run via Phase 1's synthetic dispatch).
              if (!master || !isFinite(master.currentTime)) {
                return Promise.resolve();
              }
              return seekTo(v, master.currentTime);
            });
          }

          var otherPromises = others.map(function (v) {
            if (!isFinite(v.duration) || v.duration <= 0) return Promise.resolve();
            var sceneStart = findSceneStartForNode(v);
            var local = Math.max(0, t - sceneStart);
            var targetTime = v.duration > 0 ? local % v.duration : 0;
            return seekTo(v, targetTime);
          });

          return Promise.all(clonePromises.concat(otherPromises))
            .then(function () {
              // v0.36-phase-B8 fix-A2 — update cache AFTER successful
              // sync (or after the cache-hit short-circuit, which left
              // clones at the same value the cache already records).
              // We trust that the assignment 'v.currentTime = targetTime'
              // inside seekTo took effect even when the 'seeked' event
              // was deduped by Chrome (outcome 3 in B6 §2 H1) — Chrome
              // applies the seek to the video element's state machine
              // unconditionally; only the event dispatch is coalesced.
              // So writing _masterTimeForCloneSeek here is correct for
              // every code path except a thrown assignment exception,
              // which is recoverable: next frame the cache check fails
              // (delta > 0.001 because master moved), and the real seek
              // path runs again.
              if (isFinite(_masterTimeForCloneSeek)) {
                _lastMasterCurrentTimeAtCloneSeek = _masterTimeForCloneSeek;
              }
              if (timingEnabled()) snap().panesSeekMs += tick() - tPanes;
            });
        })
        // ── Phase 5: final paint
        //
        // v0.36-phase-B8 fix-C — single rAF instead of waitForRafsTwice.
        // The double-rAF idiom is belt-and-suspenders: rAF callbacks
        // fire BEFORE the frame's style/layout/paint, so two rAFs
        // span exactly one full paint cycle. We rely on the fact
        // that page.screenshot() in headless Chromium internally
        // blocks on compositor-frame-ready before returning the PNG
        // bytes — the second rAF was redundant insurance against
        // mid-paint capture, not a correctness requirement.
        //
        // Phase 2 keeps waitForRafsTwice. The reason: Phase 2 fires
        // immediately after master.seeked, which is what the
        // canonical script's updateOnTime listener uses to toggle
        // .scene.active classes. The first rAF lets the class
        // toggle commit through style invalidation; the second
        // gives the canonical script's scene-mount logic
        // (which itself may queue work via rAF) one frame to run.
        // Compressing Phase 2 to single rAF risks scene-active
        // toggling lagging by one frame — out of scope for fix-C.
        //
        // Risk: a screen with an animation that mutates DOM in a
        // microtask after Phase 4 completes (rare; none currently
        // observed in the canonical player script) could land in a
        // "JS state updated, paint not flushed" window. If post-B8
        // exports show edge-frame visual regression at scene
        // boundaries, this fix is the first to revert.
        .then(function () {
          var tRaf2 = timingEnabled() ? tick() : 0;
          return new Promise(function (rafRes) {
            requestAnimationFrame(function () { rafRes(); });
          }).then(function () {
            if (timingEnabled()) snap().rafWaitMs += tick() - tRaf2;
          });
        });
    },
  };

  window.__reelchainExportWorker = api;

  // v0.38-phase-8 (m8) — test-only hook. Exposes findSceneStartForNode
  // for the muxDurationAndProbe smoke test's scene-index-mismatch warn
  // assertions. NOT called in production: every real caller routes
  // through setTime, gated by window.__reelchainExportMode === "worker".
  window.__findSceneStartForNode_test = findSceneStartForNode;

  console.info("[reelchain:export-worker] page hook installed");
})();
