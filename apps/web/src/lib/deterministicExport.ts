// v0.25.14 — Fix pane-video freeze in export.
//
// User reported after v0.25.13: stock_video / ai_video panes show
// only their first frame as a static image throughout the entire
// export, regardless of split or solo composition. v0.25.13 made
// pane <img> elements visible in taint mode, but did nothing about
// pane <video> elements which were already drawing — they were
// just drawing the same static frame frame-after-frame.
//
// Root cause: v0.25.11's bakePlayerScript wires `master.pause` →
// pause-all-pane-videos so live-preview Pause stops every visible
// video. The export's setup phase calls `masterVideo.pause()` at
// line 504 below (so it can drive currentTime manually without
// seek-noise audio). Combined effect: every pane video gets paused
// at currentTime≈0 when the export starts, and the export loop
// only seeks the master — pane videos remain stuck at 0 for all
// 1200 frames.
//
// Pre-v0.25.11, panes ran `autoplay loop` independently of master
// state, so drawImage(video) captured *some* moving frame each
// iteration. The user didn't see this regression in v0.25.10 — it
// was introduced by v0.25.11's pane-sync fix and exposed once
// drawVideosDirect started picking up the consequence.
//
// Fix: new `syncPaneVideoTimesForFrame` runs once per export frame
// before `drawVideosDirect`, seeking each active-scene pane video
// to the right time:
//   - master clones (pane.src === master.src) → master.currentTime
//   - ai/stock videos → (tSec - scene.startSec) mod pane.duration
// Seeks run in parallel via Promise.all. Per-frame overhead is
// dominated by the slowest pane seek (~10–30ms), not the sum.
//
// v0.25.13 — Pane-image direct draw + player-script cache invalidation.
//
// Two narrow, defensive changes — neither claims to fix the canvas
// taint root cause (still unidentified; needs the v0.25.10+
// diagnostic from a real user run to target). Both are additive
// improvements that deliver value REGARDLESS of taint outcome.
//
// Fix 1 — Direct draw of .pane-media <img> elements in the export
//         loop (see drawImagesDirect below). v0.25.12's taint-mode
//         short-circuit skipped html-to-image entirely after 3
//         consecutive tainting frames, which left pane images
//         vanishing from the export (only master video drawn).
//         Drawing them directly via ctx.drawImage(img,…) — same
//         pattern as v0.25.10's drawVideosDirect for videos —
//         restores basic visual composition in taint mode. CSS
//         animations, clip-paths, and HUD chrome still need a
//         working rasterize and remain unrenderable when taint
//         persists.
//
//         When rasterize works, the rasterized layer composites on
//         top with full CSS fidelity and our direct draw is
//         masked. Zero visual downside; a few ms of redundant
//         drawImage cost in the working-rasterize case.
//
// Fix 2 — Player-script version marker (in bakePlayerScript.ts).
//         Live preview reads piece.assembledReel.html from the
//         store via buildReelPreviewHtml without re-baking the
//         player script. AssembleStep's auto-rebuild only fires
//         on missing cache OR newer scene.lastEditedAt, so users
//         whose reel was assembled before v0.25.11 keep running
//         the old script (no pane-video sync) forever. v0.25.13
//         stamps a version marker into baked scripts and rebuilds
//         when the marker is missing/outdated. Closes the script-
//         update propagation gap.
//
// v0.25.12 — Phase 14 follow-up #7: stop chasing the taint, make
// the fallback path deliver value.
//
// Status of the taint problem after v0.25.5-v0.25.11:
//
//   The user's v0.25.9 logs proved fonts are NOT the taint source
//   (skipFonts:true retry also taints). v0.25.10 filtered ALL
//   videos out of the clone walk, bypassing cloneVideoElement,
//   and the user's v0.25.10/v0.25.11 export still came out
//   showing master video only — meaning BOTH rasterizes (stage
//   AND parent caption overlay) are still tainting from a source
//   we haven't identified.
//
//   Without a clean diagnostic from a v0.25.10+ run we can't
//   target it surgically. So v0.25.12 stops chasing and delivers
//   value through the fallback path:
//
// Fix 1 — Performance. Pre-v0.25.12, every frame went through
//         3 rasterize attempts (try → taint → skipFonts retry →
//         taint → 1-frame wait → retry → taint → emit black) at
//         ~0.5s each = ~1.5s/frame × 1200 frames × 2 rasterize
//         passes = 60min worst case (user reported 20min). Now
//         we track per-pass taint history: after 3 consecutive
//         tainting frames in the same pass (stage OR overlay),
//         mark global taint mode for that pass and skip rasterize
//         entirely for remaining frames. Drops worst-case runtime
//         to ~3min for a 1200-frame export.
//
// Fix 2 — Canvas-based caption fallback. When overlay rasterize
//         fails OR is in global taint mode, render captions
//         directly to canvas via ctx.fillText using the
//         CaptionTrack data (passed from AssembleStep). Captions
//         become visible in the export even when html-to-image
//         can't be trusted. System-font fallback is fine — the
//         user prioritized HAVING captions over font fidelity.
//
// Limitations:
//   - Scene compositions (split panes, PIP, etc.) still vanish
//     when the iframe-stage rasterize taints. We can only draw
//     master video + captions reliably; everything else needs a
//     working rasterize.
//   - Per-word reveal animations are not rendered by the canvas
//     fallback — captions appear word-by-word at their startSec
//     boundaries with no fade/typewriter/slam transitions.
//   - Emphasis treatment (gold pulse, color swap, etc.) is
//     simplified to a color swap on emphasis words only.
//
// v0.25.10 — Phase 14 follow-up #6: bypass html-to-image's video
// cloning + fix the broken diagnostic.
//
// Two findings from v0.25.9's diagnostic output:
//
//   1. The diagnostic regex was matching base64-encoded image data
//      because the base64 alphabet (A-Z a-z 0-9 + / =) contains `/`,
//      so two adjacent slashes in inlined image data look like `//`
//      to a regex looking for URLs. v0.25.10 adds a hostname-shape
//      check to the diagnostic — segments must contain at least
//      one dot and follow valid hostname syntax. Base64 noise
//      after `//` doesn't have dot-separated alphanumeric segments
//      and is filtered out.
//
//   2. The `skipFonts: true` retry from v0.25.9 ALSO taints. This
//      tells us definitively that the taint source is NOT the
//      font CSS. After exhausting font-related defenses, the next
//      most likely source is `html-to-image`'s `cloneVideoElement`,
//      which does a cross-document `drawImage` of the master video
//      element (lives in iframe.contentDocument) onto an
//      intermediate canvas (in parent doc). Cross-document video
//      drawing has known tainting edge cases in Chrome even when
//      origins match.
//
//      v0.25.10 filters ALL `<video>` elements out of the clone
//      walk and draws them directly to our export canvas after
//      the stage rasterize. Same-origin blob URL → direct drawImage
//      onto same-origin canvas → no taint.
//
//      The stage rasterize switches to a transparent background so
//      videos drawn underneath show through panes that contain
//      them. Pane positions are computed from each video's
//      getBoundingClientRect within the stage's coordinate system.
//
// v0.25.9 — Phase 14 follow-up #5: diagnose-and-escape after v0.25.8's
// four defenses STILL didn't catch whatever's tainting the user's
// canvas. The taint probe is firing on every frame in both the
// stage AND overlay rasterize calls — meaning the cross-origin
// reference is consistent and present in both code paths.
//
// Three additions in this release:
//
//   1. DIAGNOSTIC: when taint is detected, scan the already-
//      sanitized SVG for any remaining `http(s):` or `//`
//      occurrences and log up to 5 with surrounding context. We've
//      been guessing what's tainting; this tells us. Critical for
//      writing v0.25.10's targeted fix.
//
//   2. ESCAPE HATCH: if the first rasterize taints, retry with
//      `skipFonts: true` and `fontEmbedCSS: undefined`. This drops
//      ALL font handling entirely — text falls back to system
//      fonts in the export — but eliminates the entire font-CSS
//      attack surface. Visual fidelity degraded but export ships.
//
//   3. MORE AGGRESSIVE SANITIZATION: extend the regex coverage to
//      `srcset`, `@import "..."` directives, protocol-relative
//      URLs, and a wider set of HTML attributes. Extend the clone
//      filter to drop element types known to leak cross-origin
//      refs through html-to-image's pipeline (`<picture>`,
//      `<source>`, `<canvas>`, `<object>`, `<embed>`, `<link>`,
//      `<script>`).
//
// v0.25.8 — Phase 14 follow-up #4: eliminate canvas taint that
// surfaced after v0.25.7 fixed the EncodingError. Frames now reach
// the encoder, which fails with:
//
//   Failed to construct 'VideoFrame': VideoFrames can't be created
//   from tainted sources.
//
// This was always present — pre-v0.25.7's EncodingError fired before
// VideoFrame construction was reached, hiding it. The fix is in two
// layers:
//
//   1. PREVENT taint by ensuring the SVG references no cross-origin
//      resources at render time. Even when loaded via a same-origin
//      blob URL, an SVG that fetches sub-resources cross-origin
//      (CSS @font-face url(https://...), <link>, <img src=https://>)
//      becomes "not origin-clean," and any canvas it's drawn onto
//      inherits that state.
//
//      v0.25.5's `inlineRemoteUrlsAsDataUris` had a "best effort"
//      fallback: when a font fetch failed, the original https://
//      URL was kept in the CSS so the browser "might still render
//      it." Empirically the browser does try, and the resulting
//      canvas IS tainted. Wrong tradeoff. v0.25.8 drops entire
//      @font-face blocks where any URL fails to inline (fall back
//      to system fonts for that family — visually degraded but
//      export still works).
//
//      A final-pass SVG sanitizer scans the serialized SVG for any
//      remaining http(s):// references and strips them, as defense
//      in depth.
//
//      Also drops `crossOrigin = "anonymous"` from the SVG <img>
//      itself. Blob URLs are inherently same-origin; the flag
//      isn't needed and may interact oddly with Chrome's SVG sub-
//      resource handling.
//
//   2. DETECT residual taint via getImageData(0,0,1,1) probe after
//      drawImage. If the canvas tainted despite our prevention,
//      throw to trigger the retry path → black frame fallback.
//      Better to ship one black frame than a corrupted whole export.
//
// v0.25.7 — Phase 14 follow-up #3: bulletproof export pipeline
// after v0.25.6's fixes proved insufficient. Two changes:
//
//   1. Iframe size contract check now reads .stage's
//      getBoundingClientRect from INSIDE iframe.contentDocument.
//      The iframe element's offsetWidth (v0.25.6 attempt) and
//      getBoundingClientRect (pre-v0.25.6) both produced false
//      positives in the user's DOM topology. Reading the stage
//      rect from inside the iframe is provably transform-
//      isolated — that coordinate system is what html-to-image
//      actually captures, so checking it is the truest possible
//      contract.
//
//   2. Replace html-to-image's `toCanvas` with a custom path
//      that calls `toSvg` (still benefits from all the clone
//      walk + font embed + image embed work) but renders the
//      SVG through a BLOB URL instead of a DATA URL. The data
//      URL ceiling on Chrome's <img>.decode() is ~2-4MB; image-
//      heavy reel frames routinely produce 5-10MB SVGs after
//      embed-images base64s the pane media. Blob URLs have no
//      such limit. Same SVG, different delivery channel.
//
// v0.25.6 — Phase 14 follow-up #2: address two new issues that
// surfaced after v0.25.5 silenced the per-frame SecurityError
// (which had been masking them in the console flood):
//
//   1. EncodingError when html-to-image renders the cloned tree
//      to an <img>. Two contributing causes:
//       a. v0.25.5's embed CSS inlined every Google Fonts
//          unicode-range subset (latin, latin-ext, cyrillic,
//          cyrillic-ext, vietnamese, greek, ...) as base64. For
//          3-4 font families × 5-10 subsets each, the embed CSS
//          alone reached ~1-5MB. After XMLSerializer +
//          encodeURIComponent, the SVG data URL exceeded the
//          browser's <img src="data:..."> decode limit on some
//          builds (~2-4MB depending on engine), throwing
//          EncodingError on img.decode().
//       b. html-to-image's `cloneVideoElement` walks every
//          <video> in the cloned subtree and frame-captures it
//          via canvas.toDataURL(). For inactive scenes (opacity:0
//          but still laid out), edge cases in the canvas frame
//          capture can produce malformed PNG data URLs that
//          subsequently fail decode. Inactive scenes contribute
//          nothing visible to the export anyway, so the cleanest
//          fix is to skip them in the clone walk.
//
//   2. False-positive "iframe is smaller than logical export
//      size" warning. The check at section 5 read
//      iframe.getBoundingClientRect() which returns the iframe
//      element's POST-transform size in the parent doc (360×640
//      with the v0.22 scale wrapper). The iframe's own layout —
//      which is what html-to-image's capture actually targets —
//      is transform-isolated and remains at logical 1080×1920.
//      Switched to iframe.offsetWidth/offsetHeight, which read
//      the layout box and ignore parent transforms.
//
// v0.25.5 — Phase 14 follow-up: pre-embed font CSS once before the
// frame loop (silences html-to-image's per-frame SecurityError log on
// cross-origin Google Fonts and stops it from polluting the live
// stylesheet with thousands of duplicate `@font-face` insertRule
// calls). Original deterministic-export header preserved below.
//
// v0.20 — Phase 8 §1: deterministic frame-by-frame export.
//
// Replaces v0.19's iframeCaptureExport.ts. The fundamental shift:
//
//   v0.19: play the page in real-time, record what happens.
//   v0.20: compute every frame deterministically, encode the sequence.
//
// Why this matters (the four user-visible bugs we close):
//
//   1. Variable framerate / dropped frames. v0.19's loop ran
//      `await toCanvas(stage)` on each animation frame; toCanvas
//      takes 30-200ms; MediaRecorder timestamped wall-clock.
//      Result: a 30s reel = 900 ideal frames but ~150-400 actual
//      canvas updates. v0.20 produces exactly 900 frames at
//      exactly 33.33ms intervals.
//
//   2. Audio-video desync. v0.19's master video played at normal
//      speed while the canvas updates lagged; by second 15 you
//      could see lips out of sync with words. v0.20 seeks the
//      master to t=i/fps for each frame, so the "captured"
//      master frame at index i corresponds to audio sample
//      i*sampleRate/fps. Sync is perfect by construction.
//
//   3. CSS animations were frozen at their final state. Animations
//      with `animation-delay: calc(var(--i) * 110ms)` had already
//      finished by the time toCanvas ran 200ms in. The exported
//      MP4 showed all numbered-list rows already at opacity 1 —
//      the user's beautiful staggered reveal was invisible. v0.20
//      forces the animation state at each frame via inline
//      `animation-delay: -<sceneElapsed>s; animation-play-state:
//      paused`, so the snapshot captures the correct intermediate
//      progress point. (See `forceAnimationStateAt` below — the
//      single most important function in this file.)
//
//   4. WebM-then-transcode-to-MP4 was sequential and slow. v0.19
//      took 30s to record + 20s to transcode = 50s for an MP4.
//      v0.20 encodes MP4 directly via WebCodecs (when available),
//      taking ~30s end-to-end. The ffmpeg.wasm fallback now also
//      writes raw frames + audio directly to MP4 in one pass — no
//      intermediate WebM.
//
// Encoder selection routing (§2.C):
//
//   format=mp4 →  webcodecs-mp4  → ffmpeg-mp4  → webcodecs-webm  → ffmpeg-webm  → throw
//   format=webm →                                webcodecs-webm  → ffmpeg-webm  → throw
//
// Live-preview impact: zero. Phase 8 is export-side only. The
// `<CaptionOverlay>` is rendered in normal preview mode reading
// `masterVideo.currentTime`; during export, the orchestrator
// overrides via `setExportFrameTime(t)` so the overlay renders at
// the chosen frame's logical time.

import { toSvg } from "html-to-image";
// v0.25.24 — Phase 3b. Canvas-side renderers for the eight CSS
// animations in cssAnimationLibrary. Imported so taint-mode exports
// don't lose their CSS animations to a black-pane fallback. See
// `drawCssAnimationsDirect` below for the dispatch shim that wires
// pane geometry + theme tokens to the registered renderers.
import {
  ANIMATION_CANVAS_RENDERERS,
  // v0.31.0p-parity-fix-F — Generic cookbook fallback. Used by the
  // dispatcher below when no per-anim-id renderer is registered.
  // Trades fidelity for visibility: every cookbook card renders a
  // mood-tinted background + extracted text stack instead of being
  // silently dropped from the MP4.
  genericCookbookFallback,
  type AnimationTheme,
  type PaneRect,
} from "./cssAnimationCanvasFallback.ts";
// v0.28.0g — Diagnostic trace for the rasterize / taint / fallback chain.
import {
  resetTraceCounters,
  recordFrame,
  recordRasterized,
  recordTaint,
  recordTaintModeEngaged,
  recordAnimDrawnDirectly,
  recordAnimDroppedNoRenderer,
  // v0.31.0p-parity-fix-F — Fallback-invocation counter (paired with
  // recordAnimDroppedNoRenderer so the trace summary distinguishes
  // "no faithful renderer + generic fallback ran" from the legacy
  // "silent drop, MP4 missing the card" state).
  recordAnimDrawnByFallback,
  printTraceSummary,
  // v0.28.0i — debug flag: artificially engage taint mode from frame 0.
  isForceCanvasFallback,
  // v0.28.0m — Cross-origin asset audit at export start.
  auditCrossOriginAssets,
  recordAssetAudit,
  resetAssetAudits,
  // v0.31.0-p-parity-fix-G — gate the one-shot SVG dump on the
  // ?export-trace=1 flag so production users never see a multi-KB
  // console payload, but the user capturing diagnostics for a
  // failing export gets the full SVG content alongside the rest of
  // the trace.
  isExportTraceEnabled,
} from "./exportTrace.ts";
import type { AssetAuditReport } from "./exportTrace.ts";
import {
  extractMasterAudioPcm,
  type AudioPcmData,
} from "./extractMasterAudioPcm.ts";
import type { EncoderHandle, EncoderInputs } from "./encoderTypes.ts";
import {
  tryWebCodecsMp4,
  tryWebCodecsWebm,
} from "./exportWebCodecs.ts";
import {
  tryFfmpegMp4,
  tryFfmpegWebm,
} from "./exportFfmpegRawFrames.ts";

// ── Public surface ────────────────────────────────────────────────

export interface DeterministicExportOptions {
  iframe: HTMLIFrameElement;
  masterVideo: HTMLVideoElement;
  durationSec: number;
  width?: number; // default 1080
  height?: number; // default 1920
  fps?: number; // default 30
  /** Preferred container — "mp4" first, "webm" fallback. */
  format: "mp4" | "webm";
  onProgress?: (frac: number) => void;
  onStatus?: (msg: string) => void;
  cancelToken?: { cancelled: boolean };
  /**
   * Override the CaptionOverlay's currentTimeSec source. AssembleStep
   * wires this to a ref-driven state so the overlay re-renders at
   * each frame's logical time. Pass `null` to restore live mode.
   * See §1.E in CHANGELOG-v0.20.
   */
  setExportFrameTime: (tSec: number | null) => void;
  /**
   * Per-scene timing metadata for animation freezing. The orchestrator
   * uses this to compute `sceneElapsed` for each frame. Derive from
   * `piece.storyboard.scenes` cumulative durations.
   */
  scenesMeta: ReadonlyArray<SceneMetaEntry>;
  /**
   * v0.25.12 — Caption rendering data for the canvas fallback.
   * When the parent-DOM caption overlay rasterize fails (taint or
   * other), the orchestrator falls back to drawing captions
   * directly via canvas.fillText using this data. Pass undefined
   * to disable the fallback (export will simply have no captions
   * if rasterize fails).
   */
  captionRendering?: CaptionRenderingInputs;
  /**
   * v0.31.0p-parity (Item 2 / probe hook) — Optional per-frame
   * observer. Called once per frame AFTER the canvas has been fully
   * composited (videos drawn, stage rasterized, captions overlaid)
   * and BEFORE the frame is pushed to the encoder. Receives the
   * frame index (0-based) and the live recording canvas. The
   * callback must treat the canvas as READ-ONLY — mutating it will
   * corrupt the encoded MP4 output. Async to permit awaiting
   * `canvas.toBlob()` / `createImageBitmap()` before the next frame
   * proceeds.
   *
   * Sole consumer: the Lab cookbook-export probe
   * (`cookbookExportProbe.ts`), which captures a configurable subset
   * of frames as PNG blobs for visual inspection against the live
   * preview iframe. Production export paths (AssembleStep, the
   * batch redrive path) leave this undefined — undefined branches
   * skip the call entirely, so per-frame cost is zero when the hook
   * isn't wired.
   */
  onFrame?: (
    frameIndex: number,
    canvas: HTMLCanvasElement,
  ) => Promise<void> | void;
}

/**
 * v0.25.12 — Minimal data needed to draw captions directly onto
 * the export canvas without going through html-to-image.
 * Threading separate from `scenesMeta` because callers may have
 * captions disabled or no track derived yet.
 */
export interface CaptionRenderingInputs {
  /** Active caption track; null when no track exists yet. */
  track: {
    blocks: ReadonlyArray<{
      sceneIndex: number;
      treatment: string;
      words: ReadonlyArray<{
        text: string;
        startSec: number;
        endSec: number;
        emphasis?: boolean;
      }>;
    }>;
  } | null;
  /** Resolved caption template (font, size, position, colors). */
  template: {
    fontFamily: string;
    fontWeight: number;
    /**
     * v0.30 Phase 4 — Bug B.1. Type widening to expose every v0.30
     * CaptionTemplate field to renderCaptionsToCanvas. The runtime
     * object passed in already HAS these fields (resolveCaptionTemplate
     * carries the whole CaptionTemplate); pre-v0.30 the canvas fallback
     * type just didn't list them, so the renderer couldn't read them
     * even though they were present at runtime. Phase 1 deviation #2
     * documented the gap; Phase 3 only patched `framed`. Phase 4
     * closes parity for the remaining 11 fields. Order mirrors
     * CaptionTemplate in packages/shared/src/types.ts for readability.
     */
    fontStyle?: "normal" | "italic";
    fontSizePx: number;
    /** CSS letter-spacing string (e.g. "0", "0.02em"). Optional in the
     *  rendering-inputs type because pre-v0.30 callers (deprecated
     *  v0.20 shim) don't populate it; CaptionTemplate makes it
     *  required so the resolver always supplies a value. */
    letterSpacing?: string;
    lineHeight: number;
    textTransform: "none" | "uppercase";

    maxWidthPct: number;
    paddingX: number;
    paddingY: number;
    fullWidth?: boolean;

    verticalAnchor: "top" | "middle" | "lower-third" | "lower" | "bottom";
    verticalOffsetPct: number;
    /** v0.30 Phase 1 — horizontal text alignment inside the card. */
    horizontalAlign?: "left" | "center" | "right";
    /** v0.30 Phase 1 — block rotation in degrees, clamped to ±5°. */
    tiltDeg?: number;
    /** v0.30 Phase 1 — DOM-structure layout mode. "staggered" applies
     *  per-line `8 * (lineIndex % 4)` px indent. "left-align" forces
     *  textAlign:left regardless of horizontalAlign. */
    layoutMode?: "centered" | "left-align" | "staggered";

    // v0.30 (Phase 1) — `framed` added to the union so a
    // CaptionTemplate with the new sticker-style background mode is
    // assignable to CaptionRenderingInputs.template. The canvas-
    // fallback path's drawCaptionBackground switch handles "framed"
    // as of Phase 3; primary export (html-to-image of the React
    // overlay) handles it via the React side's computeBackground.
    backgroundMode: "solid" | "ink-blur" | "transparent" | "outlined" | "framed";

    /** v0.30 Phase 1 — hard-edged drop shadow. When set, takes
     *  precedence over the outlined-mode stroke shadow at render
     *  time. blur defaults to 0. v0.30 Phase 4c — when blur > 0,
     *  the canvas-fallback path branches to native canvas shadow
     *  (`ctx.shadowBlur` + `ctx.shadowColor`) for soft falloff;
     *  blur === 0 keeps the pixel-sharp offset-pass behaviour the
     *  storyteller presets ship with. See `renderCaptionsToCanvas`
     *  JSDoc for the branch rationale. */
    dropShadow?: {
      color: string;
      offsetX: number;
      offsetY: number;
      blur?: number;
    };

    /** v0.30 Phase 1 — emphasis-word decoration style. v0.30 Phase 4c
     *  — the canvas fallback now paints highlight rects (background
     *  pass) and underline bars (post-pass) in addition to
     *  recolouring the glyph fill, matching the React EmphasisLayer
     *  behaviour for all four enum values. */
    emphasisStyle?: "underline" | "highlight" | "color-swap" | "none";
    emphasisScale?: number;
    emphasisDisplay?: "inline" | "block";
    emphasisColor?: string;
    /** v0.30 Phase 4a — explicit override for the body-text fill
     *  colour. When set, wins over both the ink-blur #ffffff
     *  legibility default and the theme. Mirrors the React side's
     *  CaptionOverlay.computeTextColor. Optional so pre-Phase-4a
     *  callers that don't populate it fall through to the
     *  historical theme-driven behaviour. */
    textColor?: string;

    /** v0.30 Phase 1 — karaoke-style active-word decoration. When
     *  highlight: true, the word at currentTimeSec ∈ [startSec, endSec]
     *  is wrapped in a coloured box. */
    activeWord?: {
      highlight?: boolean;
      boxColor?: string | null;
      textColor?: string;
      scale?: number;
      popDurationMs?: number;
    };
  };
  /**
   * v0.25.26 — Bug #6. Optional per-scene template resolver. The
   * React-side CaptionOverlay reads per-scene caption overrides via
   * its own `resolveSceneTemplate` callback (passed by AssembleStep).
   * Pre-v0.25.26, the canvas-fallback path here had no equivalent —
   * `renderCaptionsToCanvas` used `inputs.template` (piece-level)
   * for every block. When taint mode forced the export to fall
   * through to canvas-rendered captions (every export hit by the
   * v0.25.23 worker regression — see Bug #7 — went through this
   * path), per-scene overrides set in the storyboard were silently
   * dropped from the exported video.
   *
   * The resolver receives the rendering block (which carries the
   * 1-based `sceneIndex` matching the renderer's `.scene-N` class)
   * and returns either a per-scene override template or the same
   * piece-level template the caller passed in. AssembleStep wires
   * this up by indexing into `piece.storyboard.scenes` and calling
   * `resolveSceneCaption(piece, scene)` — the same code path the
   * React overlay uses.
   *
   * Optional: when undefined, the canvas fallback reverts to
   * piece-level `template` for every block (pre-v0.25.26
   * behaviour). Existing callers that don't yet pass the resolver
   * keep working unchanged.
   */
  resolveSceneTemplate?: (
    block: NonNullable<CaptionRenderingInputs["track"]>["blocks"][number],
  ) => CaptionRenderingInputs["template"];
  /** Theme-derived colors. */
  themeAccent: string;       // emphasis color
  themeCaptionBg: string;    // background-mode:solid card color
  themeCaptionText: string;  // background-mode:solid card text color
}

export interface SceneMetaEntry {
  /** 1-based scene index — matches the `.scene-N` class produced by
   *  the deterministic renderer. */
  index: number;
  /** Inclusive start time in seconds. */
  startSec: number;
  /** Exclusive end time in seconds. */
  endSec: number;
  /** v0.25.28 — Optional Composition string (`"split_horizontal"`,
   *  `"solo"`, etc.). Populated by AssembleStep so the canvas-fallback
   *  caption renderer can apply Phase 4 #6's composition-aware
   *  vertical-anchor snap (lower / lower-third anchors in
   *  split_horizontal scenes lift to 48% to avoid obscuring the
   *  bottom pane). When undefined, the canvas-fallback caption
   *  renderer falls through to the pre-v0.25.28 anchor math
   *  (matches the behaviour of any caller that hasn't been updated
   *  to populate this field — e.g. the deprecated v0.20 shim). */
  composition?: string;
}

export interface DeterministicExportResult {
  blob: Blob;
  /** Actual MIME type — may differ from requested format if fallback fired. */
  mimeType: string;
  /** Path taken: webcodecs-mp4 / ffmpeg-mp4 / webcodecs-webm / ffmpeg-webm. */
  path: string;
}

/** Thrown when the user cancels mid-export. */
export class ExportCancelledError extends Error {
  constructor() {
    super("Export cancelled");
    this.name = "ExportCancelledError";
  }
}

// ── Main entry point ──────────────────────────────────────────────

export async function exportReelDeterministic(
  opts: DeterministicExportOptions,
): Promise<DeterministicExportResult> {
  const {
    iframe,
    masterVideo,
    durationSec,
    width = 1080,
    height = 1920,
    fps = 30,
    format,
    onProgress,
    onStatus,
    cancelToken,
    setExportFrameTime,
    scenesMeta,
    captionRendering,
    onFrame,
  } = opts;

  // v0.28.0g — Reset diagnostic counters. Trace mode (opt-in) prints
  // per-frame logs; counters always run so we can surface "export
  // degraded" warnings even when the trace flag is off.
  resetTraceCounters();
  // v0.28.0m — Reset the cross-origin asset audit log. The audit
  // itself runs once we have the iframe document validated below;
  // we reset here so a previous-export audit doesn't leak into
  // this one's diagnostics .txt.
  resetAssetAudits();

  // ── 0. Validate ──────────────────────────────────────────────
  if (!iframe.contentDocument) {
    throw new Error(
      "Iframe content document not accessible. The reel preview may not be ready yet.",
    );
  }
  const stage = iframe.contentDocument.querySelector<HTMLElement>(".stage");
  if (!stage) {
    throw new Error(
      "No .stage element found inside the iframe. Re-generate the reel HTML and try again.",
    );
  }
  if (!(durationSec > 0)) {
    throw new Error("Reel duration is zero — nothing to export.");
  }
  if (!(fps > 0 && Number.isFinite(fps))) {
    throw new Error(
      `fps must be a positive finite number (got ${fps}). All callers currently pass fps:30.`,
    );
  }

  // ── 1. Compute frame count ───────────────────────────────────
  const totalFrames = Math.round(durationSec * fps);

  // ── 2. Allocate the recording canvas ─────────────────────────
  //
  // v0.25.26 — Bug #7 (rollback). Pre-v0.25.26 (v0.25.23 through
  // v0.25.25) used two alternating canvases to support a depth-1
  // worker pipeline. The worker pipeline is rolled back in
  // v0.25.26 because `createImageBitmap(svgBlob)` produces blank
  // bitmaps for SVG `<foreignObject>` content in several browsers,
  // wiping PIPs and CSS animations from the export. Reverted to
  // single-canvas sequential rasterize (v0.25.22 form). The
  // v0.25.17 cache stays — it's the bulk of the export speedup
  // (~57% wall-clock reduction on its own) and is browser-safe.
  onStatus?.("Setting up…");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  // Off-screen position so it doesn't flash visibly. The encoder
  // reads pixels via canvas.captureStream OR getImageData; both work
  // regardless of CSS visibility.
  canvas.style.cssText =
    "position:fixed;left:-9999px;top:0;pointer-events:none;";
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) {
    canvas.remove();
    throw new Error("Cannot acquire canvas 2D context.");
  }

  // ── 3. Pause + mute master video ─────────────────────────────
  // We're driving currentTime manually; the user shouldn't hear
  // the seek-noise from rapid currentTime jumps.
  const wasMuted = masterVideo.muted;
  const wasPaused = masterVideo.paused;
  masterVideo.muted = true;
  try {
    masterVideo.pause();
  } catch {
    /* ignore */
  }

  // ── 4. Extract master audio (offline) ────────────────────────
  onStatus?.("Extracting audio…");
  onProgress?.(0.05);
  let audio: AudioPcmData | null = null;
  if (cancelToken?.cancelled) {
    cleanup();
    throw new ExportCancelledError();
  }
  audio = await extractMasterAudioPcm(masterVideo);
  if (cancelToken?.cancelled) {
    cleanup();
    throw new ExportCancelledError();
  }
  onProgress?.(0.1);

  // ── 5. Pick encoder ──────────────────────────────────────────
  onStatus?.("Initializing encoder…");

  // v0.22 — Phase 10 contract check.
  //
  // ReelPreview renders the iframe at logical 1080×1920 since
  // v0.22 (a `transform: scale()` on the wrapper shrinks the
  // visible-frame size on-screen without affecting the iframe's
  // own layout dimensions). This guarantees html-to-image's
  // toCanvas captures the iframe pixel-for-pixel — no bitmap
  // upscale, no blurry text.
  //
  // If the iframe shrinks (e.g. someone removes the scale
  // container, or a CSS regression collapses the wrapper),
  // captures fall back to sub-resolution and the user sees mushy
  // exports. This warning surfaces that drift immediately rather
  // than letting it ship.
  //
  // v0.25.7 — read the .STAGE element's getBoundingClientRect
  // from INSIDE iframe.contentDocument. Previous attempts:
  //   • pre-v0.25.6 used iframe.getBoundingClientRect — returns
  //     post-transform size of the iframe element in the parent
  //     doc (~360×640 with the v0.22 scale wrapper). False
  //     positive on every export.
  //   • v0.25.6 switched to iframe.offsetWidth/offsetHeight,
  //     which SHOULD return the layout box (transform-
  //     independent). In our build it kept reporting 360×640
  //     anyway — likely because Chrome's iframe element layout
  //     reads the inherent intrinsic size (300×150) when the
  //     iframe's own internal layout hasn't propagated up, OR
  //     the React-applied inline style isn't fully realized at
  //     check time.
  //
  // The .stage element is INSIDE iframe.contentDocument. Its
  // getBoundingClientRect returns coordinates in the iframe's
  // OWN coordinate system, which is provably transform-isolated
  // (CSS transforms on the iframe element do not propagate into
  // the iframe's content document). And .stage is exactly what
  // we rasterize — so its rect IS the capture surface.
  //
  // The 0.9 threshold tolerates sub-pixel layout rounding.
  const stageRect = stage.getBoundingClientRect();
  if (stageRect.width < width * 0.9 || stageRect.height < height * 0.9) {
    // eslint-disable-next-line no-console
    console.warn(
      "[deterministicExport] stage is smaller than logical export size; " +
        "captures will be bitmap-upscaled. Check that ReelPreview's iframe " +
        "is rendering its content at logical dimensions. " +
        `stage=${Math.round(stageRect.width)}x${Math.round(stageRect.height)}, ` +
        `target=${width}x${height}`,
    );
  }

  const encoderInputs: EncoderInputs = {
    width,
    height,
    fps,
    totalFrames,
    audio,
  };
  let handle: EncoderHandle;
  let path: string;
  try {
    const picked = await pickEncoder(format, encoderInputs);
    handle = picked.handle;
    path = picked.path;
  } catch (e) {
    cleanup();
    throw e;
  }

  // ── 6. Frame loop ────────────────────────────────────────────
  // Mutated inline-style state we'll need to clear at the end.
  const animMutatedEls: HTMLElement[] = [];
  // v0.31.0p-parity Fix A — Mutated SVG presentation-attribute state.
  // `mirrorSvgAnimationAttributes` (defined alongside
  // `forceAnimationStateAt` below) writes the current computed values
  // of stroke-dashoffset / stroke-dasharray / stroke-width onto the
  // corresponding SVG presentation attributes BEFORE each rasterize,
  // as a defensive shadow against html-to-image's toSvg-path losing
  // mid-animation property values during serialization. This map
  // records the ORIGINAL attribute value (or `null` if the attribute
  // wasn't present before mirroring) per (element, attr) pair so the
  // cleanup pass below can restore the iframe to its pre-export
  // state for the live preview that resumes after export completes.
  const svgAttrOriginals: Map<
    Element,
    Map<string, string | null>
  > = new Map();
  const RENDER_PROGRESS_BASE = 0.1;
  const RENDER_PROGRESS_RANGE = 0.85; // 10%-95% reserved for rendering
  const startMs = Date.now();

  // v0.21 — Phase 9: capture each animated element's ORIGINAL
  // animation-delay + animation-duration ONCE before any inline
  // overrides happen. The frame loop reads from this map and never
  // re-queries the live DOM (which would return our override). The
  // capture is fast — one pass per scene at startup, well under
  // 50ms even on slow machines.
  //
  // Why this exists: Phase 8's forceAnimationStateAt set
  // `animation-delay: -<sceneElapsed>s` uniformly on every animated
  // descendant of the active scene, which collapsed staggered
  // animations like numbered-list (where each row has a different
  // calc(var(--i) * 110ms) delay) to "all rows at the same
  // intermediate progress." Phase 9 reads each element's resolved
  // delay (the browser evaluates calc() before populating
  // getComputedStyle) and computes per-element progress.
  const animationOriginals = captureAnimationOriginals(
    iframe.contentDocument,
    scenesMeta,
  );

  // ── 6.5. Pre-embed fonts (v0.25.5) ───────────────────────────
  //
  // html-to-image's automatic font embedding iterates each
  // document.styleSheets entry and reads cssRules. For cross-origin
  // sheets — both apps load Google Fonts via <link> (iframe) and
  // @import (parent index.css) — that access throws SecurityError.
  // The library catches and falls back to fetch + insertRule into the
  // first same-origin sheet, but it does this on every toCanvas call:
  //
  //   2 rasterizes/frame × ~900 frames = ~1800 SecurityError logs
  //   + ~1800 duplicate @font-face insertRule mutations on the
  //     live page's stylesheet during export
  //
  // When `options.fontEmbedCSS` is set, the entire scan is skipped
  // (see html-to-image/es/embed-webfonts.js: `cssText = options.
  // fontEmbedCSS ?? (skipFonts ? null : await getWebFontCSS(...))`).
  // We therefore build the embed CSS ONCE here, before the loop,
  // and pass the same string to every rasterize call.
  //
  // Two separate strings — one per document — because we rasterize
  // both `.stage` (iframe doc) and `#export-caption-layer` (parent
  // doc), and each has its own font set (style-driven for the iframe;
  // app-shell fonts for the overlay).
  //
  // We also await `fonts.ready` on both documents so any FontFace
  // descriptors that haven't fully loaded yet are settled before the
  // first frame is captured. Without this, frame 0 occasionally
  // rendered with system-fallback fonts even when the link was
  // present in the head.
  onStatus?.("Inlining fonts…");
  // v0.25.9 — Reset the taint-diagnostic one-shot flag so each
  // export run gets its own first-occurrence log.
  taintDiagnosticLogged = false;
  await Promise.allSettled([
    document.fonts?.ready,
    iframe.contentDocument.fonts?.ready,
  ]);
  const [iframeFontCss, parentFontCss] = await Promise.all([
    buildFontEmbedCss(iframe.contentDocument),
    buildFontEmbedCss(document),
  ]);

  // ── v0.28.0m — Cross-origin asset audit ──────────────────────
  //
  // ALWAYS-ON. Walks the iframe `.stage` and the parent
  // `#export-caption-layer` and records every `<img src>`,
  // `<image href>`, `<audio src>`, `<video src>`, inline-style
  // background-image, and computed background-image URL. The
  // audit groups by URL bucket (blob:, https:, http:, data:,
  // relative, other) so the suspicious classes stand out.
  //
  // Why this runs even when no taint has happened yet: the audit
  // is a "before" snapshot. Once the export starts mutating the
  // iframe DOM (forceAnimationStateAt, syncPaneVideos, etc.) the
  // resource URLs we'd want to see are already gone or replaced
  // with cached canvases. Snapshotting here gives the diagnostics
  // .txt the original URL list — which is what the user uploads
  // when chasing a taint root cause.
  //
  // The console output is INFO-level for clean exports (no
  // suspicious refs) and WARN-level when blob:/https:/http: refs
  // are found — those are the prime suspects for the canvas-taint
  // detector. Either way the data is captured into the diagnostics
  // .txt via recordAssetAudit, so the user doesn't need DevTools
  // open to upload the result.
  try {
    const stageAudit = auditCrossOriginAssets(
      stage,
      "iframe .stage",
      iframe.contentDocument,
    );
    recordAssetAudit(stageAudit);
    logAssetAuditSummary(stageAudit);

    const overlayNode = document.getElementById("export-caption-layer");
    if (overlayNode) {
      const overlayAudit = auditCrossOriginAssets(
        overlayNode,
        "parent #export-caption-layer",
        document,
      );
      recordAssetAudit(overlayAudit);
      logAssetAuditSummary(overlayAudit);
    }
  } catch (auditErr) {
    // Audit must never break the export. Swallow + log.
    // eslint-disable-next-line no-console
    console.warn(
      "[reelchain-export-audit] audit failed (non-fatal); continuing:",
      auditErr,
    );
  }

  try {
    // v0.25.12 — Taint tracking state. Per-pass counters so we can
    // detect persistent taint and short-circuit the retry loop.
    // After 3 consecutive frames where the same pass tainted, we
    // mark global taint mode for that pass — subsequent frames
    // skip rasterize entirely for that pass and go straight to
    // the canvas fallback (or no-op).
    let stageTaintStreak = 0;
    let overlayTaintStreak = 0;
    const TAINT_STREAK_THRESHOLD = 3;
    let stageInTaintMode = false;
    let overlayInTaintMode = false;
    let firstTaintModeLogged = false;

    // ── v0.25.18 — Force-taint diagnostic ──────────────────────────
    //
    // The Composition Lab's "Force taint mode" toggle sets
    // `data-force-taint="true"` on each cell's iframe body. v0.25.15
    // wired the toggle as a no-op hook for Phase 2; v0.25.18 reads
    // the attribute here and flips both rasterize passes into taint
    // mode from frame 0. This is the only tractable way to verify
    // direct-draw behavior matches rasterize behavior on
    // same-origin content (which never tains naturally) — without
    // it, Phase 2b/c parity bugs are invisible because the
    // rasterize pass always wins the composite.
    //
    // The attribute is read once at export start, not per frame.
    // Toggling it during a running export has no effect; the user
    // would have to start a fresh export. That's the behavior we
    // want — a half-tainted export is a debugging artifact nobody
    // should be looking at.
    //
    // v0.28.0i — Also honors the URL / localStorage flag from
    // exportTrace.ts (?force-canvas-fallback=1 OR
    // localStorage.REELCHAIN_FORCE_CANVAS_FALLBACK = "1"). Same
    // semantics as the body-attribute path; the flag exists so the
    // user can engage fallback mode WITHOUT having to navigate to
    // the Composition Lab. Used to QA v0.28.0h's canvas renderers
    // against a real reel even when the natural rasterize path
    // doesn't trip taint detection.
    const forceTaintBody = iframe.contentDocument?.body;
    const forceTaintAttr = forceTaintBody?.dataset?.forceTaint === "true";
    const forceTaintFlag = isForceCanvasFallback();
    const forceTaint = forceTaintAttr || forceTaintFlag;
    if (forceTaint) {
      stageInTaintMode = true;
      overlayInTaintMode = true;
      firstTaintModeLogged = true; // skip the "tainted on N consecutive frames" warn
      // eslint-disable-next-line no-console
      console.info(
        forceTaintFlag
          ? "[deterministicExport] force-canvas-fallback flag detected; " +
              "skipping rasterize from frame 0. " +
              "Canvas-direct renderers (cssAnimationCanvasFallback.ts) handle all animations."
          : "[deterministicExport] data-force-taint=\"true\" detected on iframe body; " +
              "skipping rasterize from frame 0. Direct-draw output only.",
      );
      onStatus?.(
        forceTaintFlag
          ? "Rendering (force-canvas-fallback flag — testing fallback path)…"
          : "Rendering (force-taint diagnostic, direct-draw only)…",
      );
    }

    // ── v0.25.17 — Rasterize cache (frame pull-forward) ────────────
    //
    // The export's hot path is `rasterizeNode`, which calls into
    // html-to-image to clone the entire stage subtree, walk it,
    // serialise to SVG <foreignObject>, decode through a Blob URL,
    // and finally drawImage onto our canvas. That sequence costs
    // ~80-180ms per frame at 1080×1920 on a mid-tier laptop. At 30fps
    // for a 30-second reel that's ~900 frames × ~100ms = ~90 seconds
    // of pure rasterize time per pass (we run the pass twice per
    // frame: stage + overlay). For the testing-iteration users we
    // care about — the ones generating five drafts of the same reel —
    // most frames are visually identical to the previous frame.
    //
    // The cache exploits that. A frame is "dirty" (must rasterize)
    // when ANY of the following is true:
    //   1. It's the first frame (no cache to draw from yet).
    //   2. The active scene index has changed since the previous
    //      frame (scene cross-fade transitioning + content swap).
    //   3. Any animation in the active scene is mid-window — i.e. its
    //      `elapsed = sceneTime` is between `delaySec` and
    //      `delaySec + durationSec`. While an animation is running,
    //      the rasterized output literally moves frame-to-frame and
    //      cannot be cached.
    //
    // When NONE of those hold, the frame is "clean": the previous
    // rasterized canvas is byte-for-byte sufficient. We `drawImage`
    // it onto the current frame's accumulator and skip rasterizeNode
    // entirely.
    //
    // The master video advancing per frame is fine — `drawVideosDirect`
    // still runs every frame BEFORE the cache short-circuit, so the
    // master video layer is always current. The cache only applies to
    // the LAYERS THAT RASTERIZE: the html-to-image-rendered scene
    // overlay and the captions. Both are static between animation
    // boundaries.
    //
    // Stage and overlay are cached independently because they have
    // different dirty profiles. Captions update word-by-word at
    // sub-second resolution; the stage's CSS animations bunch up at
    // the start and end of each scene. Sharing a single cache would
    // invalidate the stage's clean middle every time a caption word
    // changed, defeating the optimization for the common case.
    // v0.25.23 — Phase 3a. Cache moves from canvases to PROMISES
    // OF ImageBitmaps. Why a promise: in the worker pipeline, when
    // frame i is dirty and we dispatch the worker, we don't yet
    // have the bitmap — it's in flight. Frame i+1's clean-frame
    // check happens BEFORE frame i's bitmap arrives, but we still
    // want frame i+1 to "cache hit" off the same in-flight result.
    // Storing the promise itself lets clean frames piggyback on the
    // same dispatch: they `await` the same promise as the dispatching
    // frame, get the same bitmap, draw it onto their own canvas.
    //
    // The cache is updated SYNCHRONOUSLY at dispatch time (when we
    // know the dispatch happened), not in the .then() handler. If a
    // dispatch fails, the cached promise resolves to `null` and
    // subsequent clean frames also see null — they fall through to
    // canvas-caption fallback (overlay) or no-rasterize (stage).
    // Mild semantic change vs. the v0.25.17 cache, which would have
    // continued reusing the LAST successful canvas; the new
    // behaviour matches what the rasterize pipeline thinks is the
    // most recent intent at the cost of a few black-stage frames if
    // a dirty frame fails. Acceptable: in practice dirty failures
    // either succeed on the font-free retry or trip the streak
    // threshold within 3 frames anyway.
    // v0.25.26 — Bug #7 (worker rollback). Cache stores
    // HTMLCanvasElement again (not Promise<ImageBitmap>): the
    // legacy main-thread `rasterizeNode` returns canvas objects, and
    // the cache must match that type. Reverted from v0.25.23's
    // promise-based cache.
    let lastDirtyFrame = -1;
    let cachedStageCanvas: HTMLCanvasElement | null = null;
    let cachedOverlayCanvas: HTMLCanvasElement | null = null;
    let prevSceneIndex = -1;
    let lastOverlaySignature = "init";
    let stageCacheHits = 0;
    let overlayCacheHits = 0;

    /**
     * Compute whether the stage layer needs to rasterize this frame.
     * Returns the active scene's index (1-based) too so the caller
     * doesn't have to recompute it. `activeIndex` is `0` if no scene
     * spans this time (shouldn't happen with valid scenesMeta but is
     * defensively handled).
     *
     * "Dirty" rules — see the cache header comment above for the
     * reasoning. Implementation:
     *   - First frame is always dirty (cache priming).
     *   - Active-scene change: any scene boundary the time crosses.
     *   - Mid-animation: walk `animationOriginals` for elements in
     *     the active scene only (other scenes' elements are not in
     *     the rendered output). If any element's elapsed-since-its-
     *     own-start is within (0, durationSec), dirty.
     *
     * Cost: a single Map iteration, ~O(animated elements in active
     * scene) — typically under 10 entries. Cheaper than the
     * rasterize itself by 4-5 orders of magnitude.
     */
    const computeStageDirty = (
      frameIdx: number,
      tSec: number,
    ): { dirty: boolean; activeIndex: number } => {
      if (frameIdx === 0) return { dirty: true, activeIndex: prevSceneIndex };
      let activeIndex = 0;
      let activeStart = 0;
      for (const sm of scenesMeta) {
        if (tSec >= sm.startSec && tSec < sm.endSec) {
          activeIndex = sm.index;
          activeStart = sm.startSec;
          break;
        }
      }
      if (activeIndex !== prevSceneIndex) {
        return { dirty: true, activeIndex };
      }
      // Mid-window animation check. We only need to know IF any
      // animation in the active scene is currently running; we don't
      // need to know which one. Bail on the first match.
      const sceneTime = tSec - activeStart;
      for (const [el, original] of animationOriginals) {
        // Element is in the active scene iff its closest `.scene-N`
        // ancestor matches activeIndex. We rely on captureAnimationOriginals
        // having keyed elements by their scene at capture time — but
        // that wasn't recorded on the AnimationOriginal struct. Walk
        // the element's ancestor chain looking for `.scene-N`. This
        // is the one allocation/walk per animated element per frame,
        // and it's still trivial compared to rasterize.
        const sceneEl = el.closest<HTMLElement>(`[class*="scene-"]`);
        if (!sceneEl) continue;
        const m = /\bscene-(\d+)\b/.exec(sceneEl.className);
        if (!m) continue;
        const elScene = Number(m[1]);
        if (elScene !== activeIndex) continue;
        // v0.27.5 — original.animations is now an array (composite
        // shorthand support). A frame is dirty if ANY of the
        // element's animations is mid-progress at this t. The
        // original v0.21 check on a single delay/duration pair is
        // preserved exactly when animations.length === 1 (the
        // common case for v26 / pre-v0.27.2 elements) — same
        // boolean result, byte-identical dirty-streak behaviour.
        for (const a of original.animations) {
          const elapsed = sceneTime - a.delaySec;
          if (elapsed > 0 && elapsed < a.durationSec) {
            return { dirty: true, activeIndex };
          }
        }
      }
      return { dirty: false, activeIndex };
    };

    // v0.25.23 — Phase 3a. Compute the overlay's per-frame
    // signature for the rasterize cache. Factored out of the
    // inline frame-loop block so the dispatch logic below can call
    // it cleanly. Behaviour is byte-for-byte identical to the
    // v0.25.17 inline version.
    const computeOverlaySignature = (tSec: number): string => {
      if (!captionRendering?.track) return "none";
      const blocks = captionRendering.track.blocks;
      for (let bi = 0; bi < blocks.length; bi++) {
        const block = blocks[bi];
        if (!block) continue;
        const first = block.words[0];
        const last = block.words[block.words.length - 1];
        if (!first || !last) continue;
        if (tSec >= first.startSec && tSec <= last.endSec + 2) {
          let revealed = 0;
          for (const w of block.words) {
            if (tSec >= w.startSec) revealed++;
            else break;
          }
          return `${bi}:${revealed}`;
        }
      }
      return "none";
    };

    // v0.25.25 — Phase 3c #6/#7. Diagnostic accumulators. Per-phase
    // wall-clock sums (ms) plus decoder-skip counters. Logged once
    // at end of export so a single line summarizes where the frames
    // went and whether direct-draw is running redundant work.
    //
    // What's measured (post v0.25.26 worker rollback):
    //   - seek / anim / capWait: synchronous main-thread phases at
    //     the top of each iteration. capWait is the await on
    //     waitOneFrame() that lets React commit the caption frame.
    //   - syncPaneVideos: pane-video currentTime seek round-trip.
    //   - directDraw: drawVideosDirect + drawImagesDirect +
    //     drawCssAnimationsDirect together, since they run as a
    //     unit and a regression in one is the same kind of signal
    //     as a regression in another.
    //   - rasterStage: time spent in the (sync, main-thread)
    //     `rasterizeNode` call for the stage layer per frame.
    //     Skipped on cache hits; near zero in steady state.
    //   - rasterOverlay: same, for the caption overlay layer.
    //   - encoderPush: the awaited handle.pushVideoFrame call.
    const phaseSumsMs = {
      seek: 0,
      anim: 0,
      capWait: 0,
      // v0.31.0p-parity Fix A — per-frame cost of mirroring computed
      // SVG property values to presentation attributes. Expected
      // sub-ms on typical cookbook scenes (1-2 animated SVG nodes
      // per scene). Logged alongside the other phase sums in the
      // trace summary below.
      mirrorSvg: 0,
      syncPaneVideos: 0,
      directDraw: 0,
      rasterStage: 0,
      rasterOverlay: 0,
      encoderPush: 0,
    };
    const videoCounters: DirectDrawCounters = { seen: 0, skipped: 0 };
    const imageCounters: DirectDrawCounters = { seen: 0, skipped: 0 };

    for (let i = 0; i < totalFrames; i++) {
      // Cancellation honored at every loop iteration. Cheap check.
      if (cancelToken?.cancelled) {
        throw new ExportCancelledError();
      }

      const tSec = i / fps;

      // a. Seek master video.
      const tSeek0 = performance.now();
      try {
        await seekAndWait(masterVideo, tSec);
      } catch (e) {
        // Hard seek failure on a single frame — log and continue.
        // The video element keeps its currentTime close-enough.
        // eslint-disable-next-line no-console
        console.warn(
          "[deterministicExport] seek failed at",
          tSec,
          "— continuing",
          e,
        );
      }
      phaseSumsMs.seek += performance.now() - tSeek0;

      // b. Force CSS animation state.
      const tAnim0 = performance.now();
      forceAnimationStateAt(
        iframe.contentDocument,
        tSec,
        scenesMeta,
        animationOriginals,
        animMutatedEls,
      );
      phaseSumsMs.anim += performance.now() - tAnim0;

      // c. Override CaptionOverlay's currentTimeSec via the parent's
      // ref-state. Then await one rAF so React commits the new
      // overlay frame before we rasterize it.
      const tCap0 = performance.now();
      setExportFrameTime(tSec);
      await waitOneFrame();
      phaseSumsMs.capWait += performance.now() - tCap0;

      // c.1. v0.31.0p-parity Fix A — Mirror computed values of the
      // SVG properties that drive cookbook line-draw / dash entrances
      // (stroke-dashoffset on P10 chart_line + P09 timeline_*) onto
      // the corresponding SVG presentation attributes. Runs AFTER
      // `forceAnimationStateAt` (step b) put the browser at the right
      // mid-animation state AND AFTER `waitOneFrame` (step c) gave
      // layout a chance to settle — so getComputedStyle returns the
      // intermediate value the rasterizer needs.
      //
      // Why this lives BEFORE the rasterize-cache short-circuit in
      // step (e): cache hits reuse the previous rasterize result and
      // don't read SVG attributes, so the mirror is a small no-op
      // cost on cache-hit frames. Worth ~0 vs. the risk of getting
      // the order wrong on cache-miss frames (which is when the
      // mirror actually matters).
      const tMirror0 = performance.now();
      if (iframe.contentDocument) {
        mirrorSvgAnimationAttributes(
          iframe.contentDocument,
          svgAttrOriginals,
        );
      }
      phaseSumsMs.mirrorSvg += performance.now() - tMirror0;

      // d. v0.25.10/13/14 — Direct-draw pass. Master video, pane
      // videos, and pane images (filtered out of html-to-image's
      // clone walk via `exportCloneFilter`) drawn directly onto
      // the export canvas before the rasterize pass composites the
      // rest of the stage on top.
      //
      // v0.25.20 — Direct-draw observes scene/pane opacity via
      // `effectiveOpacityToStage`. v0.25.14's pane-video time sync
      // ensures captured frames match live-preview semantics
      // (master clones track master, ai/stock videos play forward).
      const tSync0 = performance.now();
      await syncPaneVideoTimesForFrame(stage, tSec, scenesMeta, masterVideo);
      phaseSumsMs.syncPaneVideos += performance.now() - tSync0;
      const tDraw0 = performance.now();
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, width, height);
      drawVideosDirect(ctx, stage, width, height, videoCounters);
      drawImagesDirect(ctx, stage, width, height, imageCounters);
      // d.1. v0.25.24 — Phase 3b. CSS animation direct-draw fallback.
      // When `stageInTaintMode` is on (force-taint OR organic taint
      // streak hit threshold), the rasterize pass is skipped and CSS
      // animations would otherwise vanish from the export. The
      // canvas renderers in `cssAnimationCanvasFallback.ts` paint
      // the same animations directly — same keyframe timing, same
      // theme colors, same logical 1080×1920 sizing. When rasterize
      // works (the common case), the rasterized layer composites on
      // top and visually wins; this pass is skipped to save work.
      if (stageInTaintMode) {
        drawCssAnimationsDirect(
          ctx,
          stage,
          width,
          height,
          tSec,
          scenesMeta,
        );
      }
      phaseSumsMs.directDraw += performance.now() - tDraw0;

      // e. Rasterize iframe stage. v0.25.10 — TRANSPARENT bg so the
      // videos drawn in step (d) remain visible underneath panes.
      // v0.25.12 — Skip if this pass is in taint mode (3
      // consecutive tainting frames). v0.25.17 — Cache short-
      // circuit. When the frame is "clean" (no scene change since
      // last frame, no animation mid-window) drawImage the cached
      // canvas instead of running html-to-image again.
      //
      // v0.25.26 — Bug #7 rollback. Reverted from the v0.25.23
      // worker pipeline because `createImageBitmap(svgBlob)`
      // produced blank bitmaps for foreignObject content in some
      // browsers, wiping PIPs and CSS animations from the export.
      // Back to the legacy main-thread `<img> + decode` path which
      // is browser-safe across all major engines.
      const stageDirtyResult = computeStageDirty(i, tSec);
      const stageIsDirty = stageDirtyResult.dirty;
      prevSceneIndex = stageDirtyResult.activeIndex;
      // v0.28.0g — count this frame for the trace summary regardless
      // of the path it takes (rasterize, cache hit, or taint mode).
      recordFrame();
      if (!stageInTaintMode) {
        if (!stageIsDirty && cachedStageCanvas) {
          // Cache hit — reuse the previous frame's stage canvas.
          ctx.drawImage(cachedStageCanvas, 0, 0, width, height);
          stageCacheHits++;
          // Cache hits count as rasterized — the cached canvas IS a
          // rasterize result from a prior frame.
          recordRasterized();
        } else {
          const tRasterStage0 = performance.now();
          try {
            const frameCanvas = await rasterizeNode(
              stage,
              width,
              height,
              true, // transparent — videos already drawn underneath
              iframeFontCss,
              true, // apply inactive-scene + video filter
            );
            ctx.drawImage(frameCanvas, 0, 0, width, height);
            cachedStageCanvas = frameCanvas;
            lastDirtyFrame = i;
            stageTaintStreak = 0;
            recordRasterized();
          } catch (stageErr) {
            // rasterizeViaBlobUrl throws on taint detection. Count
            // toward the streak; threshold flips this pass to taint
            // mode for all remaining frames.
            stageTaintStreak++;
            recordTaint(
              i,
              stageErr instanceof Error ? stageErr.message : String(stageErr),
            );
            if (stageTaintStreak >= TAINT_STREAK_THRESHOLD) {
              stageInTaintMode = true;
              recordTaintModeEngaged(i);
              if (!firstTaintModeLogged) {
                firstTaintModeLogged = true;
                // eslint-disable-next-line no-console
                console.warn(
                  `[deterministicExport] stage rasterize tainted on ${TAINT_STREAK_THRESHOLD} consecutive frames at frame ${i}; ` +
                    "skipping stage rasterize for remaining frames. " +
                    "Export will show master video + canvas-rendered captions only " +
                    "(scene compositions and animations omitted).",
                  stageErr,
                );
                // v0.28.0g — also surface in the AssembleStep status
                // line so the user knows the export is degraded
                // BEFORE they wait for it to finish. Mention the
                // trace flag so they can capture diagnostics on
                // re-export.
                onStatus?.(
                  "Rendering (degraded — export-trace=1 for diagnostics)…",
                );
              }
            }
          }
          phaseSumsMs.rasterStage += performance.now() - tRasterStage0;
        }
      }

      // f. Rasterize CaptionOverlay (parent DOM, transparent bg).
      // v0.25.12 — Same taint-mode short-circuit as the stage pass.
      // v0.25.17 — Cache short-circuit. The overlay is dirty when
      // the visible word state changes — not just when the block
      // changes (a single block contains many words, each revealing
      // in turn). Signature is computed by computeOverlaySignature
      // above.
      const overlaySignature = computeOverlaySignature(tSec);
      let overlayRasterizeOk = false;
      if (!overlayInTaintMode) {
        const overlayNode = document.getElementById("export-caption-layer");
        if (overlayNode && overlayNode.children.length > 0) {
          if (
            overlaySignature === lastOverlaySignature &&
            cachedOverlayCanvas
          ) {
            // Cache hit — reuse the previous frame's overlay canvas.
            ctx.drawImage(cachedOverlayCanvas, 0, 0, width, height);
            overlayRasterizeOk = true;
            overlayCacheHits++;
          } else {
            const tRasterOverlay0 = performance.now();
            try {
              const overlayCanvas = await rasterizeNode(
                overlayNode,
                width,
                height,
                true, // transparent
                parentFontCss,
                false, // overlay has no .scene elements; filter would no-op
              );
              ctx.drawImage(overlayCanvas, 0, 0, width, height);
              cachedOverlayCanvas = overlayCanvas;
              lastOverlaySignature = overlaySignature;
              overlayRasterizeOk = true;
              overlayTaintStreak = 0;
            } catch (overlayErr) {
              overlayTaintStreak++;
              if (overlayTaintStreak >= TAINT_STREAK_THRESHOLD) {
                overlayInTaintMode = true;
                // eslint-disable-next-line no-console
                console.warn(
                  `[deterministicExport] overlay rasterize tainted on ${TAINT_STREAK_THRESHOLD} consecutive frames at frame ${i}; ` +
                    "switching to canvas-based caption rendering for remaining frames.",
                  overlayErr,
                );
              }
            }
            phaseSumsMs.rasterOverlay += performance.now() - tRasterOverlay0;
          }
        } else {
          // No overlay to rasterize — captions are presumably off
          // for this piece. Don't increment the streak.
          overlayRasterizeOk = true;
        }
      }

      // f.2. v0.25.12 — Canvas caption fallback. Runs when overlay
      // rasterize failed for THIS frame (single-frame fail) or when
      // we're in global taint mode for the overlay pass. Renders
      // the active caption block's words at the resolved template
      // position using ctx.fillText with system-font fallback.
      //
      // v0.25.26 — Bug #6. The fallback now resolves per-scene
      // caption template overrides via `inputs.resolveSceneTemplate`
      // when provided (set by AssembleStep). Pre-v0.25.26 the
      // fallback used the piece-level template only — per-scene
      // overrides defined in the storyboard were silently dropped
      // whenever the export hit the canvas-fallback path.
      if (!overlayRasterizeOk && captionRendering?.track) {
        renderCaptionsToCanvas(
          ctx,
          width,
          height,
          tSec,
          scenesMeta,
          captionRendering,
        );
      }

      // g. Push to encoder.
      const tPush0 = performance.now();
      // v0.31.0p-parity Item 2 — Probe hook. The cookbook-export
      // probe registers `onFrame` to capture the composited canvas
      // as a PNG blob per frame for visual parity inspection
      // against the live preview iframe. Awaiting the callback
      // serializes per-frame capture work BEFORE the encoder
      // consumes the canvas, ensuring the captured pixel data
      // matches exactly what the encoder will receive (no race
      // with the next frame's compositing). Production export
      // paths leave `onFrame` undefined; the conditional below
      // skips the call entirely with zero per-frame cost.
      if (onFrame) {
        try {
          await onFrame(i, canvas);
        } catch (frameObserverErr) {
          // The observer is non-critical to export correctness —
          // log and continue. A throwing probe must not corrupt
          // the user's export.
          // eslint-disable-next-line no-console
          console.warn(
            "[deterministicExport] onFrame observer threw — continuing",
            frameObserverErr,
          );
        }
      }
      await handle.pushVideoFrame(canvas, i);
      phaseSumsMs.encoderPush += performance.now() - tPush0;

      // h. Progress + status.
      const renderFrac =
        RENDER_PROGRESS_BASE + (i / totalFrames) * RENDER_PROGRESS_RANGE;
      onProgress?.(renderFrac);
      // ETA estimate — based on actual elapsed time, recalculated
      // every 10 frames so it stabilizes after the loader-load
      // spike.
      if (i > 0 && i % 10 === 0) {
        const elapsedMs = Date.now() - startMs;
        const msPerFrame = elapsedMs / (i + 1);
        const remainingFrames = totalFrames - i;
        const etaSec = Math.round((remainingFrames * msPerFrame) / 1000);
        onStatus?.(
          `Rendering frame ${i}/${totalFrames} (~${etaSec}s remaining)`,
        );
      } else if (i === 0) {
        onStatus?.(`Rendering frame 0/${totalFrames}…`);
      }
    }
    // Reference lastDirtyFrame so TS doesn't flag it as unused — it's
    // kept for future debugging signal even though no current logic
    // reads it.
    void lastDirtyFrame;

    // v0.25.17 — Rasterize cache stats. Useful as a perf signal in
    // browser DevTools when verifying the cache is paying for itself
    // on real reels. Typical 30s reel with 6 scenes hits ~60-70% on
    // stage and ~40-50% on overlay (overlay turns over per word).
    // v0.25.23 — Counts unchanged: the dirty-rule logic is the same;
    // only the cached-value type changed (canvas → bitmap promise).
    // eslint-disable-next-line no-console
    console.log(
      "[deterministicExport] rasterize cache hits — stage:",
      stageCacheHits,
      "/",
      totalFrames,
      "overlay:",
      overlayCacheHits,
      "/",
      totalFrames,
    );

    // v0.25.25 — Phase 3c #6. Decoder-skip diagnostic. The ratio
    // matters more than the absolute number — a future regression
    // that re-introduces a redundant decode path (e.g. drawing
    // every scene's videos every frame instead of just the active
    // scene's) shows up as a sudden drop in the skip percentage.
    // Format: `videos: 142/2400 (5.9%), images: 0/0 (n/a)` with
    // `n/a` for divisions by zero (no panes seen).
    const fmtSkipRatio = (c: DirectDrawCounters): string => {
      if (c.seen === 0) return "0/0 (n/a)";
      const pct = ((c.skipped / c.seen) * 100).toFixed(1);
      return `${c.skipped}/${c.seen} (${pct}%)`;
    };
    // eslint-disable-next-line no-console
    console.log(
      `[deterministicExport] decoder skips — videos: ${fmtSkipRatio(videoCounters)}, ` +
        `images: ${fmtSkipRatio(imageCounters)}`,
    );

    // v0.25.25 — Phase 3c #7. Per-frame timing breakdown. Sums are
    // wall-clock totals across all `totalFrames` iterations; the
    // averages are sums / totalFrames so a per-frame budget signal
    // is immediately legible.
    //
    // v0.25.26 — Bug #7 rollback. The `drainAwait` line was
    // dropped along with the worker pipeline. Rasterize cost is
    // now directly measurable on main thread because rasterizeNode
    // is a synchronous awaited call from the loop, not a dispatch
    // to a worker. Two new lines (`rasterStage`, `rasterOverlay`)
    // surface that cost. Cache hits make these zero on the
    // majority of frames; non-zero average means the cache isn't
    // working as well as expected on this particular reel.
    if (totalFrames > 0) {
      const fmtMs = (ms: number): string =>
        (ms / totalFrames).toFixed(2).padStart(8, " ");
      // eslint-disable-next-line no-console
      console.log(
        `[deterministicExport] timing breakdown (avg ms/frame across ${totalFrames} frames):\n` +
          `  seekAndWait              ${fmtMs(phaseSumsMs.seek)}\n` +
          `  forceAnimationState      ${fmtMs(phaseSumsMs.anim)}\n` +
          `  caption rAF wait         ${fmtMs(phaseSumsMs.capWait)}\n` +
          `  mirror svg attrs         ${fmtMs(phaseSumsMs.mirrorSvg)}\n` +
          `  syncPaneVideos           ${fmtMs(phaseSumsMs.syncPaneVideos)}\n` +
          `  direct-draw (vid+img+css)${fmtMs(phaseSumsMs.directDraw)}\n` +
          `  rasterize stage          ${fmtMs(phaseSumsMs.rasterStage)}\n` +
          `  rasterize overlay        ${fmtMs(phaseSumsMs.rasterOverlay)}\n` +
          `  encoder push             ${fmtMs(phaseSumsMs.encoderPush)}\n` +
          `  ─────────────────────────────────\n` +
          `  cache hits stage / total: ${stageCacheHits} / ${totalFrames}\n` +
          `  cache hits overlay/total: ${overlayCacheHits} / ${totalFrames}`,
      );
    }

    // ── 7. Flush + finalize ──────────────────────────────────
    onStatus?.("Finalizing video…");
    onProgress?.(0.95);
    await handle.flush();
    if (cancelToken?.cancelled) throw new ExportCancelledError();
    const result = await handle.finalize();
    onProgress?.(1.0);
    // v0.28.0g — Print the diagnostic summary. Always runs when
    // there's something noteworthy (taint events, dropped animations);
    // the trace flag controls per-frame verbosity, not summary
    // output. Surfaces dropped-animation counts in the console so
    // the user can paste them into a bug report.
    printTraceSummary();
    return { blob: result.blob, mimeType: result.mimeType, path };
  } catch (e) {
    handle.abort();
    throw e;
  } finally {
    // ── 8. Cleanup (idempotent) ─────────────────────────────
    cleanup();
    // Clear all forced animation overrides from the iframe.
    // v0.27.5 — Also clears `style.opacity`, set by
    // forceAnimationStateAt's new scene-transition window code path
    // on .scene wrappers. Clearing on elements that never had an
    // inline opacity is a true no-op (assigning "" to an already-
    // empty inline style declaration is the documented "remove this
    // property" idiom). Animated content elements push to
    // animMutatedEls only when their animationDelay was set, never
    // their opacity (their visible opacity comes from keyframe used
    // values, not inline overrides), so clearing opacity on them is
    // also a no-op.
    for (const el of animMutatedEls) {
      try {
        el.style.animationDelay = "";
        el.style.animationPlayState = "";
        el.style.opacity = "";
        // v0.28.0-z — Restore .ovr inline-position overrides.
        // forceAnimationStateAt's v0.28.0-z .ovr pass writes
        // position/top/left/transform inline as a defensive
        // backstop against html-to-image's rasterize stripping
        // the .ovr base CSS. Those writes are .ovr-only by
        // construction (the loop runs `.ovr` querySelectorAll),
        // so we scope the cleanup to .ovr elements via classList
        // — non-.ovr elements in animMutatedEls (e.g. animated
        // descendants caught by the per-element freeze loop) keep
        // any intentional inline transforms they had.
        if (el.classList.contains("ovr")) {
          el.style.position = "";
          el.style.top = "";
          el.style.left = "";
          el.style.transform = "";
        }
      } catch {
        /* ignore */
      }
    }
    // v0.31.0p-parity Fix A — Restore SVG presentation attributes
    // that `mirrorSvgAnimationAttributes` overwrote during the frame
    // loop. Symmetric to the inline-style cleanup above: leaving
    // mirrored attribute values on the iframe DOM after export would
    // freeze SVG paths at the export's last logical-frame dashoffset
    // for the remainder of the live-preview session — the CSS
    // animation still wins in the live cascade (style > attribute),
    // but if a path has NO CSS animation playing (e.g. after the
    // entrance keyframe completes and the path is at its final
    // state), the lingering attribute would be visible.
    //
    // `restoreSvgAnimationAttributes` walks the originals map; the
    // values stored are either the pre-mirror attribute string OR
    // null when the attribute didn't exist before. The function
    // calls `removeAttribute` for null entries and `setAttribute`
    // for everything else, then clears the map. Idempotent —
    // calling it twice is harmless (second call's map is empty).
    try {
      restoreSvgAnimationAttributes(svgAttrOriginals);
    } catch (restoreErr) {
      // Restore is best-effort cleanup; a throwing restore must
      // not mask the real export error if there was one.
      // eslint-disable-next-line no-console
      console.warn(
        "[deterministicExport] svg-attr restore threw — continuing",
        restoreErr,
      );
    }
    // v0.25.26 — Bug #5 defense-in-depth (CSS animation panes blank
    // in preview after running an export). The walk above relies on
    // animMutatedEls having captured every element forceAnimationStateAt
    // mutated. If for any reason an element got mutated but didn't
    // make it into the array (a future regression in the push logic, a
    // mid-export iframe rebuild, an element added to a scene's DOM
    // after captureAnimationOriginals), it would be left with
    // `animation-play-state: paused` inline, freezing its CSS
    // animation at the export's last logical frame for the rest of
    // the preview session. Sweep the iframe stage and clear any
    // remaining inline animation overrides — a no-op on
    // already-cleared elements, cheap (one querySelectorAll per
    // export end), guaranteed to leave the iframe in a clean
    // pre-export state.
    try {
      const sweepStage = iframe.contentDocument?.querySelector<HTMLElement>(".stage");
      if (sweepStage) {
        const animatedish = sweepStage.querySelectorAll<HTMLElement>(
          "[style*='animation-delay'], [style*='animation-play-state']",
        );
        for (const el of animatedish) {
          try {
            el.style.animationDelay = "";
            el.style.animationPlayState = "";
          } catch {
            /* ignore */
          }
        }
        // v0.27.5 — Symmetric belt-and-braces sweep for inline
        // opacity stuck on v27 scene wrappers. forceAnimationStateAt
        // sets opacity inline on .scene[data-fv="v27"] elements
        // during a cross-fade window; if a scene wrapper got
        // mutated but didn't make it into animMutatedEls (same
        // failure modes as the animation-delay sweep), the runtime
        // preview would render the next playthrough with the
        // export's last logical-frame opacity inline, fighting the
        // CSS `transition: opacity 400ms ease` rule. Scope is tight
        // (.scene[data-fv="v27"] only — never v26 panes that have
        // legitimate inline opacity from CSS animations) and the
        // operation is `style.opacity = ""` which is a no-op on
        // empty values, so this is safe to run unconditionally.
        const scenesWithStuckOpacity = sweepStage.querySelectorAll<HTMLElement>(
          '.scene[data-fv="v27"][style*="opacity"]',
        );
        for (const el of scenesWithStuckOpacity) {
          try {
            el.style.opacity = "";
          } catch {
            /* ignore */
          }
        }
      }
    } catch {
      /* iframe may already be detached; ignore */
    }
    // Restore CaptionOverlay to live-master-time mode.
    try {
      setExportFrameTime(null);
    } catch {
      /* ignore */
    }
  }

  function cleanup(): void {
    masterVideo.muted = wasMuted;
    if (!wasPaused) {
      // Don't auto-play on cleanup — the user might be looking at a
      // paused preview. Leaving it paused is fine; AssembleStep
      // re-seeks to 0 in its own finally block.
    }
    // v0.25.26 — Bug #7 (worker rollback). Single canvas again.
    // Idempotent: cleanup() may run multiple times on cancellation
    // paths without throwing.
    try {
      canvas.remove();
    } catch {
      /* ignore */
    }
  }
}

// ── Encoder routing (§2.C) ─────────────────────────────────────────

async function pickEncoder(
  format: "mp4" | "webm",
  inputs: EncoderInputs,
): Promise<{ handle: EncoderHandle; path: string }> {
  if (format === "mp4") {
    const a = await tryWebCodecsMp4(inputs);
    if (a) return { handle: a, path: "webcodecs-mp4" };
    const b = await tryFfmpegMp4(inputs);
    if (b) return { handle: b, path: "ffmpeg-mp4" };
    // Both MP4 paths failed — fall through to WebM as a last-ditch
    // option. The user asked for MP4 but a working video file beats
    // a hard error.
    // eslint-disable-next-line no-console
    console.warn(
      "[deterministicExport] MP4 encoders unavailable; falling back to WebM container",
    );
  }
  const c = await tryWebCodecsWebm(inputs);
  if (c) return { handle: c, path: "webcodecs-webm" };
  const d = await tryFfmpegWebm(inputs);
  if (d) return { handle: d, path: "ffmpeg-webm" };
  throw new Error(
    "No encoder available — your browser doesn't support video export. Try Chrome, Edge, or Firefox 130+.",
  );
}

// ── Robust seeking (§1.C) ──────────────────────────────────────────

async function seekAndWait(
  video: HTMLVideoElement,
  tSec: number,
): Promise<void> {
  // Skip if already close enough — saves an event round-trip on
  // adjacent frames at very low fps (rare but possible).
  if (Math.abs(video.currentTime - tSec) < 0.001) return;
  return new Promise<void>((resolve, reject) => {
    let resolved = false;
    const cleanup = () => {
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
    };
    const onSeeked = () => {
      if (resolved) return;
      resolved = true;
      cleanup();
      resolve();
    };
    const onError = () => {
      if (resolved) return;
      resolved = true;
      cleanup();
      reject(new Error("Video seek failed"));
    };
    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });
    // Set currentTime AFTER the listener is attached to avoid the
    // sync-fire-before-attach race documented in the spec.
    video.currentTime = tSec;
    // Hard 1s timeout — some files lie about seek completion. Best-
    // effort: if currentTime is close, treat as success.
    setTimeout(() => {
      if (resolved) return;
      if (Math.abs(video.currentTime - tSec) < 0.05) onSeeked();
      else onError();
    }, 1000);
  });
}

// ── Animation freezing (Phase 8 §1.D, refined by Phase 9) ──────────
//
// CSS animations in scenes use:
//   animation-delay: calc(var(--i) * 110ms);              (numbered-list)
//   animation-delay: calc(280ms + var(--i) * 90ms);       (comparison-chips)
//   animation-delay: 200ms;                               (bill-card)
//   animation-delay: 320ms;                               (solution-card)
//
// At target frame time `tSec` (with `sceneElapsed = tSec - sceneStart`),
// each element's animation progress is INDEPENDENT of every other
// element's:
//
//   progress = sceneElapsed - originalDelay
//   clamped  = clamp(progress, 0, originalDuration)
//   inline_delay = -clamped
//
// Where `originalDelay` and `originalDuration` are the values the
// browser resolved from the stylesheet rule BEFORE we touched the
// element. CSS calc() expressions are evaluated by the browser
// before being returned from getComputedStyle().animationDelay; the
// "fragility" Phase 8 worried about doesn't exist because we never
// parse CSS source — we read the resolved value the browser already
// computed for us.
//
// Per-element clamping at [0, duration]:
//   - progress < 0 → element is pre-animation (delay > 0 means it
//     hasn't started) → clamped = 0 → inline delay 0 → element shows
//     its initial keyframe state (e.g. opacity 0, translateX(-24px))
//   - 0 ≤ progress < duration → element is mid-animation → clamped
//     = progress → inline delay -progress → element shows the exact
//     intermediate state at that progress point
//   - progress ≥ duration → element has finished → clamped =
//     duration → inline delay -duration → element shows its final
//     keyframe (e.g. opacity 1, translateX(0))
//
// For elements with originalDelay = 0 (most non-staggered animations),
// this collapses to Phase 8's behavior: inline_delay = -sceneElapsed.
// Phase 9 only changes the math for staggered animations like
// numbered-list and comparison-chips — the rest is byte-identical.

interface AnimationOriginal {
  // v0.27.5 — Per-animation array shape. Pre-v0.27.5 this was a flat
  // { delaySec, durationSec } pair that captured ONLY the first
  // animation on the element. v0.27.2 introduced composite shorthands
  // (e.g. data-reveal hero row: card-data-row-in + hero-emphasize),
  // which the flat shape silently truncated — the second animation
  // was discarded and `forceAnimationStateAt` ended up emitting a
  // single-value `animation-delay` that CSS interprets as "set ALL
  // animations' delay to this value", freezing the second animation
  // at the wrong progress for the entire scene.
  //
  // The array entries are stored in CSS animation-name order — which
  // is the same order used by animation-delay and animation-duration
  // shorthands. forceAnimationStateAt MUST emit a comma-separated
  // animation-delay matching this order so each animation gets its
  // own clamped progress.
  //
  // For single-animation elements (the v0.26 / v0.27.0–v0.27.1 case
  // and most v0.27.2+ elements) the array has length 1 and the
  // emitted animation-delay is a single value with no comma —
  // byte-identical to the pre-v0.27.5 output.
  animations: Array<{
    name: string;
    delaySec: number;
    durationSec: number;
  }>;
}

/**
 * v0.21 — Phase 9 §2.A: capture every animated element's original
 * animation timing BEFORE the frame loop starts mutating inline
 * styles. The browser resolves CSS calc() expressions before
 * populating getComputedStyle().animationDelay, so the values
 * returned here are absolute seconds regardless of how the source
 * CSS was written.
 *
 * Walks each scene's DOM subtree once. Returns a Map keyed by element
 * reference. The map is consulted in `forceAnimationStateAt` so the
 * per-frame override can compute correct per-element progress.
 *
 * v0.27.5 — Multi-value animation support. `cs.animationName`,
 * `cs.animationDelay` and `cs.animationDuration` are comma-separated
 * shorthands (e.g. "card-data-row-in, hero-emphasize"). We split each
 * on `,` and zip the results into the per-element array. If the three
 * arrays have different lengths (CSS spec: shorter shorthands cycle —
 * e.g. animation-name "a, b, c" + animation-duration "1s" gives "1s,
 * 1s, 1s"; getComputedStyle DOES return the cycled values as a single
 * comma-separated string with the resolved cycle, so equal lengths is
 * the common case), we use min(lengths) and warn so a future CSS
 * regression with mismatched cycles is loud rather than silent.
 */
function captureAnimationOriginals(
  doc: Document | null,
  scenesMeta: ReadonlyArray<SceneMetaEntry>,
): Map<HTMLElement, AnimationOriginal> {
  const out = new Map<HTMLElement, AnimationOriginal>();
  if (!doc) return out;
  const view = doc.defaultView;
  if (!view) return out;
  for (const sm of scenesMeta) {
    const sceneEl = doc.querySelector(`.scene-${sm.index}`);
    if (!sceneEl) continue;
    const all = sceneEl.querySelectorAll<HTMLElement>("*");
    for (const el of all) {
      const cs = view.getComputedStyle(el);
      const animName = cs.animationName;
      if (!animName || animName === "none") continue;
      // Only capture once per element. Defensive — the orchestrator
      // calls this once before any mutation, but if a future caller
      // re-captures mid-export we don't want to read our own
      // override.
      if (out.has(el)) continue;

      // Split each shorthand on `,` and trim whitespace. CSS spec
      // says these are comma-separated lists; getComputedStyle
      // returns canonical form ("name1, name2", "0.4s, 0.3s",
      // "0.2s, 0s"). Empty strings (defensive on weird inputs) yield
      // [""] from split which we filter to [].
      const names = animName
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s !== "none");
      const delays = parseAllTimeValues(cs.animationDelay);
      const durations = parseAllTimeValues(cs.animationDuration);

      // The three shorthands SHOULD have equal lengths after CSS
      // cycling. If they don't, take min() and log so we notice.
      const n = Math.min(names.length, delays.length, durations.length);
      if (
        n > 0 &&
        (names.length !== delays.length ||
          names.length !== durations.length)
      ) {
        // eslint-disable-next-line no-console
        console.warn(
          `[deterministicExport] captureAnimationOriginals: mismatched ` +
            `animation shorthand list lengths on ${el.tagName.toLowerCase()}` +
            (el.className ? `.${String(el.className).split(/\s+/)[0]}` : "") +
            `: names=${names.length}, delays=${delays.length}, ` +
            `durations=${durations.length}. Using min=${n}.`,
        );
      }
      if (n === 0) continue;

      const animations: AnimationOriginal["animations"] = [];
      for (let i = 0; i < n; i++) {
        animations.push({
          name: names[i],
          delaySec: delays[i],
          durationSec: durations[i],
        });
      }
      out.set(el, { animations });
    }
  }
  return out;
}

/**
 * Parse the first time value from a CSS animation-* shorthand.
 * Handles "0.22s" → 0.22 and "220ms" → 0.22. Multi-value strings
 * like "0.5s, 1s" return only the first.
 *
 * v0.27.5 — captureAnimationOriginals no longer calls this directly
 * (it uses `parseAllTimeValues` to handle composite shorthands), but
 * `parseAllTimeValues` itself delegates to it for each token. Kept
 * exported here (private to the file) as the canonical single-token
 * parser; future single-value paths can keep using it.
 *
 * Returns 0 on parse failure (defensive — falls back to "no delay,
 * no duration" for that element, which means
 * `forceAnimationStateAt` clamps progress to 0 and the element
 * stays at its initial keyframe).
 *
 * Sub-millisecond precision lost in `parseFloat("220ms") / 1000`
 * is irrelevant at 30 fps (a frame is 33ms) — see CHANGELOG-v0.21
 * §"Decisions made".
 */
function parseFirstTimeValue(input: string | null | undefined): number {
  if (!input) return 0;
  const first = input.split(",")[0].trim();
  if (first.endsWith("ms")) {
    const n = parseFloat(first.slice(0, -2));
    return Number.isFinite(n) ? n / 1000 : 0;
  }
  if (first.endsWith("s")) {
    const n = parseFloat(first.slice(0, -1));
    return Number.isFinite(n) ? n : 0;
  }
  // Bare number — treat as seconds (CSS allows this in some specs;
  // very rare). Default 0 on NaN.
  const n = parseFloat(first);
  return Number.isFinite(n) ? n : 0;
}

/**
 * v0.27.5 — Parse a comma-separated CSS time-value list into an
 * array of seconds. Used by captureAnimationOriginals to handle
 * multi-value animation shorthands (e.g. animation-delay: "0.2s, 0.3s"
 * for the data-reveal hero row's composite card-data-row-in +
 * hero-emphasize animations).
 *
 * Empty / null input returns []. Each token is parsed via
 * parseFirstTimeValue, so the same defensive fallback to 0 applies
 * to malformed individual tokens — list-level malformation never
 * crashes the export, just produces a 0-second entry that
 * forceAnimationStateAt then clamps to "frozen at first keyframe".
 */
function parseAllTimeValues(input: string | null | undefined): number[] {
  if (!input) return [];
  return input
    .split(",")
    .map((tok) => tok.trim())
    .filter((tok) => tok.length > 0)
    .map((tok) => parseFirstTimeValue(tok));
}

/**
 * v0.21 — Phase 9 §2.B: force every animated element in the active
 * scene into its exact frame state at `tSec`. Each element's
 * progress is computed INDEPENDENTLY from its captured original
 * animation-delay + duration.
 *
 * Subtraction is sound because `getComputedStyle().animationDelay`
 * returns the browser-resolved value (CSS calc expressions
 * evaluated to absolute time). Per-element clamping at [0, duration]
 * guarantees pre-animation elements stay invisible and post-
 * animation elements land on their final keyframe — fixing v0.20's
 * "all rows at the same intermediate progress" gap for staggered
 * animations like numbered-list and comparison-chips.
 *
 * For elements not in `originals` (no animation, or the capture
 * pass missed them), the loop body is a no-op — but the iframe
 * master-video currentTime mirror at the bottom still runs. This
 * preserves Phase 8's defensive "scenesMeta empty / scene element
 * missing" early-returns and adds a third no-op path: "no
 * animations in this scene at all."
 *
 * v0.27.5 — Two changes:
 *
 *   (1) Multi-value animation parity. Each AnimationOriginal now
 *       carries a list of {name, delay, duration} entries (see
 *       interface above). For each animation we compute its own
 *       clamped progress and emit a comma-separated animation-delay
 *       list whose order matches the captured CSS animation-name
 *       order. Single-animation elements collapse to a one-entry
 *       list with no comma — byte-identical to the pre-v0.27.5 path.
 *
 *   (2) Scene-transition window. Pre-v0.27.5 this function froze
 *       only the active scene's animations; the export's per-frame
 *       pause meant the runtime CSS transition (400ms cross-fade
 *       on v27 scenes) never had time to apply, and scene
 *       boundaries became 1-frame hard cuts in MP4 output. We now
 *       walk all in-frame scenes (the active scene plus, during a
 *       transition window, the previous scene as it fades out),
 *       freeze each scene's animations independently using its
 *       OWN sceneStart, and set per-scene `style.opacity` directly
 *       to the cross-fade interpolation. Runtime players are
 *       unaffected — they use CSS transitions, not the inline
 *       opacity we set here. Inline opacity is cleared on cleanup
 *       via the same mutatedEls path used for animation-delay.
 *
 *       For v26 scenes (no `data-fade-ms` attribute on the section)
 *       we keep the legacy single-active-scene walk and never set
 *       inline opacity — preserving the v0.26 byte-identical
 *       export contract. The 80ms CSS transition for v26 was
 *       already invisible at export-frame granularity (one 33ms
 *       frame tick covers it); v0.27.4 and prior shipped with that
 *       behaviour and we don't change it.
 */

/**
 * v0.31.0p-parity-fix-D — Keyframes known to animate opacity from
 * 0 → 1 (or 1 → 0) as part of an entrance / exit. Elements whose
 * FIRST captured animation name is in this set get the inline-
 * opacity force in `forceAnimationStateAt` (the generalized pass
 * mirroring v0.28.0-y's `.ovr`-scoped logic, but applied to every
 * animated element regardless of selector — necessary because the
 * cookbook arc introduced 13 new selector families with the same
 * `opacity: 0 + animation forwards` pattern).
 *
 * Keyframes deliberately EXCLUDED (they don't animate opacity, so
 * forcing inline opacity would corrupt their visual):
 *   - `v29-shimmer`     — translateX only on a ::after (P12 price)
 *   - `v29-draw`        — stroke-dashoffset only (P10 chart_line,
 *                          P09 timeline_*)
 *   - `v29-barReveal`   — clip-path only (P10 chart_bar, P05
 *                          zstack_*)
 *   - `v29-strikeThrough` — width grow on a sibling line
 *   - `v29-leader-pulse`  — infinite box-shadow / scale loop
 *   - All filter-only and transform-only loops
 *
 * Adding a new keyframe to baseStyles? If it ramps `opacity` from
 * 0 to 1 (or vice versa) inside its keyframe block, add the name
 * here. If it doesn't, leave it out — the generalized force
 * skips unknown names by design (safer to leave a card slightly
 * faded-in than to force opacity onto a clip-path entrance and
 * see it pop visible at frame 0).
 *
 * The list mirrors the keyframe definitions in
 * `packages/shared/src/render/baseStyles.ts`; if a name there
 * gets renamed or a new opacity-animating verb is added, this
 * set must be updated in lockstep. The smoke test
 * (`tests/v31_0pParityFixD_OpacityForce.smoke.mjs`) verifies the
 * known-good names are present and the known-excluded names are
 * absent.
 */
const KEYFRAMES_ANIMATING_OPACITY: ReadonlySet<string> = new Set([
  // v29 motion verbs (cookbook arc)
  "v29-fadeUp",
  "v29-slideUp",
  "v29-stampSlam",
  "v29-peel",
  "v29-paperDrop",
  // legacy pre-v29
  "anim-numlist-in",
  "anim-cmp-in",
  "anim-cmp-fade",
  "anim-bill-in",
  "anim-bill-row-in",
  "anim-sol-in",
  "anim-sol-fade",
  "anim-stamp-pop",
  // v27 card animations
  "card-data-row-in",
  "card-enum-row-in",
  "card-pull-text-in",
  "card-pull-attr-in",
  // v28 anchored overlay entrances. Still patched by the .ovr-
  // scoped pass below — listed here for completeness when the
  // .ovr force is eventually retired in favour of this
  // generalized pass.
  "ovr-pop",
  "ovr-drop",
  "ovr-stamp",
  "ovr-mat",
  "ovr-slideUp",
  "ovr-unfold",
  "ovr-safety-net",
  "ovr-coin-drop",
  "coin-drop",
  "coin-lab",
]);

function forceAnimationStateAt(
  doc: Document | null,
  tSec: number,
  scenesMeta: ReadonlyArray<SceneMetaEntry>,
  originals: Map<HTMLElement, AnimationOriginal>,
  mutatedEls: HTMLElement[],
): void {
  if (!doc) return;
  if (scenesMeta.length === 0) return;

  // ── Determine which scenes are in-frame at tSec ─────────────────
  //
  // The active scene is the one whose [startSec, endSec) contains
  // tSec (or the last scene if tSec is past the end — handles the
  // post-roll frame the encoder may sample).
  const activeIdx = scenesMeta.findIndex(
    (s) => tSec >= s.startSec && tSec < s.endSec,
  );
  const active =
    activeIdx >= 0 ? scenesMeta[activeIdx] : scenesMeta[scenesMeta.length - 1];

  // The previous scene is in-frame ONLY during the transition window
  // [active.startSec, active.startSec + fadeSec). We only know the
  // window length by reading `data-fade-ms` off the active scene's
  // <section> — v27 scenes carry "400", v26 scenes carry no attribute
  // at all. If the active scene has no fade attr OR the previous
  // scene has no fade attr, no exit ramp runs (the transition is a
  // hard switch, matching pre-v0.27.5 behaviour for v26).
  const inFrame: Array<{
    meta: SceneMetaEntry;
    sceneEl: HTMLElement | null;
    fadeMs: number; // 0 if scene has no data-fade-ms
    role: "active" | "exiting";
  }> = [];

  const activeSceneEl = doc.querySelector<HTMLElement>(
    `.scene-${active.index}`,
  );
  // fix-r1-3: re-clamp activeFadeMs against fitted scene durations.
  // In lockstep with bakePlayerScript.ts and pageHook.js — see fix-r1-3.
  const rawActiveFadeMs = readFadeMs(activeSceneEl);
  const activeNextSm = activeIdx >= 0 && activeIdx < scenesMeta.length - 1 ? scenesMeta[activeIdx + 1] : null;
  const activeFadeMs = (rawActiveFadeMs > 0 && activeNextSm)
    ? Math.min(rawActiveFadeMs, Math.floor(
        Math.min(active.endSec - active.startSec, activeNextSm.endSec - activeNextSm.startSec) * 500
      ))
    : rawActiveFadeMs;
  inFrame.push({
    meta: active,
    sceneEl: activeSceneEl,
    fadeMs: activeFadeMs,
    role: "active",
  });

  if (activeIdx > 0 && activeFadeMs > 0) {
    // Look for an exiting predecessor. The exit window starts at
    // active.startSec (= prev.endSec for contiguous scenes) and runs
    // for fadeMs. Outside that window the prev scene is fully
    // invisible and there's no point rendering it.
    const exitWindowSec = activeFadeMs / 1000;
    const inExitWindow = tSec < active.startSec + exitWindowSec;
    if (inExitWindow) {
      const prev = scenesMeta[activeIdx - 1];
      const prevSceneEl = doc.querySelector<HTMLElement>(
        `.scene-${prev.index}`,
      );
      // fix-r1-3: re-clamp prevFadeMs against fitted durations (prev + active).
      // In lockstep with bakePlayerScript.ts and pageHook.js — see fix-r1-3.
      const rawPrevFadeMs = readFadeMs(prevSceneEl);
      const prevFadeMs = rawPrevFadeMs > 0
        ? Math.min(rawPrevFadeMs, Math.floor(
            Math.min(prev.endSec - prev.startSec, active.endSec - active.startSec) * 500
          ))
        : rawPrevFadeMs;
      // Both scenes must declare a fade for the exit ramp to run.
      // If either is v26, scene transitions are hard switches.
      if (prevFadeMs > 0) {
        inFrame.push({
          meta: prev,
          sceneEl: prevSceneEl,
          fadeMs: prevFadeMs,
          role: "exiting",
        });
      }
    }
  }

  // ── Per-scene state attributes ──────────────────────────────────
  //
  // v0.27.5 — exportCloneFilter and isInActiveScene now switch on
  // `data-scene-state` (entering / active / exiting / inactive)
  // alongside the legacy `.active` class. The runtime player JS
  // (bakePlayerScript.ts) writes both attributes per its own state
  // machine; here we write them synchronously before rasterize so
  // the export doesn't depend on the player's `seeked` event having
  // fired between the master.currentTime mirror and the rasterize
  // pass (browser semantics: 'seeked' fires async and may not have
  // landed by the time we walk the clone tree).
  //
  // For v26 scenes (no data-fade-ms) we leave data-scene-state
  // unwritten and only toggle .active — byte-identical to the
  // pre-v0.27.5 path. The clone filter's v26 fallback ("no
  // data-scene-state AND no .active class → inactive") then
  // produces the same skip set as before.
  //
  // We track every scene we mutate in mutatedEls so cleanup can
  // restore inline state — though .active class toggles aren't
  // strictly inline state, they're owned by the player JS which
  // re-derives them on its next timeupdate, so leaving them after
  // export is harmless. data-scene-state is similarly re-driven.
  // The cleanup loop's `style.opacity = ""` reset is the only one
  // that matters semantically; the others are belt-and-braces.
  const inFrameScenes = new Set<HTMLElement>();
  for (const entry of inFrame) {
    if (entry.sceneEl) inFrameScenes.add(entry.sceneEl);
  }

  // ── v0.31.0p-parity-fix-D — Generalized inline-opacity force ────
  //
  // The per-scene loop below contains a v0.28.0-y/-z pass that writes
  // inline `opacity` directly onto `.ovr` (anchored overlay) elements
  // to work around `html-to-image`'s clone walker reading the BASE
  // CSS rule (`opacity: 0`) instead of the keyframe-frozen computed
  // value. That pass fixed the v28 anchored cards, but the cookbook
  // arc (v29 + v31) introduced 13 new selector families that all use
  // the same `opacity: 0 + animation forwards` pattern — none of
  // them carry the `.ovr` class, so the existing pass skips them and
  // every cookbook card renders invisible in export.
  //
  // This pass mirrors the v0.28.0-y opacity force to EVERY animated
  // element captured in `originals`, gated by:
  //   1. The element's scene must be in-frame at tSec (skip animated
  //      elements in inactive scenes — they should stay at their
  //      cleared baseline so cross-scene state doesn't leak into the
  //      current frame's render).
  //   2. The element's FIRST animation's keyframe name must be in
  //      KEYFRAMES_ANIMATING_OPACITY. Keyframes that animate other
  //      properties (clip-path on barReveal, stroke-dashoffset on
  //      draw, translateX on shimmer) would render incorrectly if
  //      we forced opacity onto them — they should stay at opacity 1
  //      throughout their animation, not ramp 0→1.
  //
  // Per the spec: do NOT generalize the v0.28.0-z POSITION force
  // from `.ovr`. That force reads --hand-x / --hand-y from the
  // scene root and writes `position: absolute; top/left` at the
  // hand coordinates — cookbook cards use flow layout and would
  // break if forced into absolute positioning. The .ovr pass below
  // remains the canonical owner of the position force.
  //
  // The .ovr pass below will write opacity AGAIN for `.ovr`
  // elements when it runs. Both writes compute progress identically
  // (same `original.animations[0]`, same arithmetic), so the second
  // write is a no-op. Cheap defensive duplication.
  //
  // Per-frame cost: `originals.size` is ~50–100 across a 4-scene
  // reel; the inner work is one map lookup + scene-elapsed compute +
  // one inline write per qualifying element. Measured contribution
  // to `phaseSumsMs.anim` is sub-ms.
  for (const [el, original] of originals) {
    if (original.animations.length === 0) continue;
    // Use the FIRST captured animation as the entrance. Cards with
    // composite animations (entrance + infinite shimmer/glow) get
    // their entrance opacity from animation[0]; the secondary
    // animation typically doesn't animate opacity (shimmer is
    // translateX, glow is filter/box-shadow). When it does, the
    // entrance value still dominates the visual at most progress
    // points; the small approximation error is acceptable for export
    // — same precedent v0.28.0-y set for `.ovr`.
    const a = original.animations[0];
    if (!KEYFRAMES_ANIMATING_OPACITY.has(a.name)) continue;
    // Element must live inside an in-frame scene. Climb to the
    // nearest [class*="scene-"] ancestor; the export-time DOM has a
    // single section per scene with `class="scene scene-N"`.
    const elSceneEl = el.closest<HTMLElement>('[class*="scene-"]');
    if (!elSceneEl || !inFrameScenes.has(elSceneEl)) continue;
    // Derive scene-elapsed for THIS element's scene. The main per-
    // scene loop computes sceneElapsed once per scene; here we
    // re-derive per element because this pass iterates `originals`
    // rather than scenes, and an element's scene may be different
    // from whatever the outer loop's current scene is (which
    // doesn't even exist yet at this code point — the main loop
    // hasn't started).
    const elSceneIdxMatch = /\bscene-(\d+)\b/.exec(elSceneEl.className);
    if (!elSceneIdxMatch) continue;
    const elSceneIdx = Number(elSceneIdxMatch[1]);
    const elSm = scenesMeta.find((s) => s.index === elSceneIdx);
    if (!elSm) continue;
    const elSceneElapsed = Math.max(0, tSec - elSm.startSec);

    const progress = elSceneElapsed - a.delaySec;
    let elOpacity: number;
    if (progress <= 0) {
      elOpacity = 0;
    } else if (progress >= a.durationSec) {
      elOpacity = 1;
    } else {
      // Linear-ramp approximation — matches the precedent
      // v0.28.0-y established for `.ovr`. The keyframe's actual
      // cubic-bezier easing differs slightly, but the entrance
      // window is brief (~0.4–0.8s typical) and the user-visible
      // difference at export-frame granularity is negligible. An
      // exact cubic-bezier evaluator is a future enhancement if
      // frame-by-frame inspection ever flags problematic
      // intermediates.
      elOpacity = progress / a.durationSec;
    }
    el.style.opacity = String(elOpacity);

    // v0.31.0p-parity-fix-D — Item 3 reconsidered: stampSlam
    // transform force NOT applied.
    //
    // The spec proposed force-writing `transform` for v29-stampSlam
    // / anim-stamp-pop on the premise that the keyframe ramps
    // `scale(0)` → `scale(1)`, so a rasterizer reading base CSS
    // would leave the element invisible regardless of opacity. The
    // actual keyframe in baseStyles.ts is:
    //
    //   @keyframes v29-stampSlam {
    //     0%   { transform: rotate(-25deg) scale(2);   opacity: 0; }
    //     60%  { transform: rotate(-3deg)  scale(1.1); opacity: 1; }
    //     100% { transform: rotate(-3deg)  scale(1);   opacity: 1; }
    //   }
    //
    // — a 3-stop OVERSHOOT keyframe starting from `scale(2)`, not
    // `scale(0)`. Base CSS on a stampSlam-using element is
    // `transform: rotate(-25deg) scale(2); opacity: 0` (matches the
    // 0% stop). The element is hidden by opacity 0, NOT by scale.
    // Force-writing opacity alone restores visibility.
    //
    // A linear-ramp transform force using the spec's
    // `scale(progressFrac) rotate(-15 * (1 - progressFrac))` math
    // would actively distort the visual: the export would show the
    // stamp GROWING from scale(0), while live preview shows it
    // SHRINKING from scale(2) with an overshoot pause at scale(1.1).
    // Worse than the no-force fallback (which lets the rasterizer
    // read base scale(2) — wrong end-state but at least visually
    // recognizable as a landed stamp).
    //
    // Correct transform-fidelity for stampSlam would require
    // evaluating the 3-stop keyframe at the progress point with the
    // cubic-bezier easing — much more complex than the linear
    // opacity approximation. Defer to a follow-up phase if visual
    // inspection during parity probing flags this as a real
    // failure mode. For now: opacity force is sufficient to
    // restore visibility; transform discrepancy is cosmetic.

    if (!mutatedEls.includes(el)) mutatedEls.push(el);
  }

  for (let i = 0; i < scenesMeta.length; i++) {
    const sm = scenesMeta[i];
    const sceneEl = doc.querySelector<HTMLElement>(`.scene-${sm.index}`);
    if (!sceneEl) continue;
    // fix-r1-3: re-clamp fadeMs against fitted scene durations.
    // In lockstep with bakePlayerScript.ts and pageHook.js — see fix-r1-3.
    const rawFadeMsSt = readFadeMs(sceneEl);
    const nextSmSt = scenesMeta[i + 1];
    const clampedFadeMs = (rawFadeMsSt > 0 && nextSmSt)
      ? Math.min(rawFadeMsSt, Math.floor(
          Math.min(sm.endSec - sm.startSec, nextSmSt.endSec - nextSmSt.startSec) * 500
        ))
      : rawFadeMsSt;
    const fadeMs = clampedFadeMs;
    const isInFrame = inFrameScenes.has(sceneEl);
    const inFrameEntry = isInFrame
      ? inFrame.find((e) => e.sceneEl === sceneEl)
      : null;
    const role = inFrameEntry?.role ?? "inactive";

    // .active class semantics (matches pre-v0.27.5 + the player's
    // 4-state model): set on the active scene (whether it's still
    // in its enter window or past it — "entering" is a v27 sub-state
    // refined further down for data-scene-state, not here), cleared
    // on exiting and inactive scenes.
    const wantsActive = role === "active";
    const hasActive = sceneEl.classList.contains("active");
    if (wantsActive && !hasActive) {
      sceneEl.classList.add("active");
      if (!mutatedEls.includes(sceneEl)) mutatedEls.push(sceneEl);
    } else if (!wantsActive && hasActive) {
      sceneEl.classList.remove("active");
      if (!mutatedEls.includes(sceneEl)) mutatedEls.push(sceneEl);
    }

    // data-scene-state — only for v27 scenes (fadeMs > 0). v26
    // scenes never carry the attribute; the clone filter and
    // isInActiveScene fall back to .active for them.
    if (fadeMs > 0) {
      // Refine the in-frame role for v27 specifically: a scene that
      // is "active" in our inFrame set is "entering" if t is in its
      // first fadeMs window. The exiting role is already correct.
      let v27State: string;
      if (role === "active") {
        const inEnterWindow = tSec < sm.startSec + fadeMs / 1000;
        // Don't set "entering" unless there's a predecessor — at the
        // reel start the player treats scene[0] as instantly active
        // (no enter ramp) and we mirror that.
        v27State = inEnterWindow && i > 0 ? "entering" : "active";
      } else if (role === "exiting") {
        v27State = "exiting";
      } else {
        v27State = "inactive";
      }
      const cur = sceneEl.getAttribute("data-scene-state") ?? "";
      if (cur !== v27State) {
        sceneEl.setAttribute("data-scene-state", v27State);
        if (!mutatedEls.includes(sceneEl)) mutatedEls.push(sceneEl);
      }
    }
  }

  // ── Per in-frame scene: opacity + animation freeze ──────────────
  for (const entry of inFrame) {
    const { meta, sceneEl, fadeMs, role } = entry;
    if (!sceneEl) continue;

    // Per-scene elapsed — each scene's animations are anchored to
    // ITS OWN startSec, not the active scene's. For an exiting
    // scene we clamp at its own duration (every internal animation
    // is past its end and freezes on the final keyframe).
    const sceneElapsed = Math.max(0, tSec - meta.startSec);

    // Apply the cross-fade opacity. Only for v27 scenes (fadeMs > 0).
    // hasPredecessor / hasSuccessor flags guard the first / last
    // scene from fading from / to black at the reel edges; the
    // runtime player never fades scene[0] in or scene[N-1] out
    // (scene[0] starts with .active so the CSS transition never
    // fires; the reel ends on the last scene visible).
    if (fadeMs > 0) {
      const sceneIdx = scenesMeta.indexOf(meta);
      const hasPredecessor = sceneIdx > 0;
      const hasSuccessor = sceneIdx < scenesMeta.length - 1;
      const opacity = fadeOpacityAt(
        tSec,
        meta.startSec,
        meta.endSec,
        fadeMs,
        hasPredecessor,
        hasSuccessor,
      );
      sceneEl.style.opacity = String(opacity);
      if (!mutatedEls.includes(sceneEl)) mutatedEls.push(sceneEl);
    }

    // For exiting scenes, all internal animations are past their
    // duration — clamping below pins each one to its final
    // keyframe, which is what the runtime would render. No special
    // case needed; the math just produces clamped == duration.
    const all = sceneEl.querySelectorAll<HTMLElement>("*");
    for (const el of all) {
      const original = originals.get(el);
      if (!original || original.animations.length === 0) continue;

      // For each animation on the element, compute its own clamped
      // progress and produce a "-Xs" token. CSS interprets the
      // resulting comma-separated animation-delay as "delay[i]
      // applies to animation-name[i]" — restoring per-animation
      // freezing for composite shorthands.
      const tokens = original.animations.map((a) => {
        const progress = sceneElapsed - a.delaySec;
        const clamped = Math.max(0, Math.min(a.durationSec, progress));
        return `${-clamped}s`;
      });
      el.style.animationDelay = tokens.join(", ");
      el.style.animationPlayState = "paused";
      // Avoid duplicate entries — the orchestrator's cleanup loop
      // tolerates duplicates but a clean list is cheaper.
      if (!mutatedEls.includes(el)) mutatedEls.push(el);
    }

    // v0.28.0-y — Defensive inline-opacity force for .ovr elements.
    //
    // The .ovr base CSS sets `opacity: 0`; each card's entrance
    // keyframe (ovr-pop / ovr-drop / ovr-stamp / ovr-mat /
    // ovr-slideUp / ovr-unfold) ramps opacity to 1 with `forwards`
    // fill mode. The freeze logic above (animationDelay +
    // animationPlayState=paused) is the standard way to fast-
    // forward CSS animations, and Chromium honors it correctly
    // when rendering directly. But html-to-image's rasterize path
    // — which is how non-taint exports composite the iframe onto
    // the export canvas — has historically been flaky with paused
    // animations: the cloned tree sometimes reads the base CSS
    // opacity (0) instead of the keyframe-frozen value (1),
    // leaving anchored cards invisible in the exported MP4.
    //
    // User-reported symptom (v0.28.0-x and prior): scenes 9, 10,
    // 14, 15 (anchored cards: sticker, infocard, stamp, miniphone)
    // showed only master video — the cards were rasterized at
    // opacity 0 because the rasterize lost the keyframe-frozen
    // state. Scene 14's "text at top no styling" symptom is the
    // same bug expressing through different output: when the
    // animation freeze is lost AND the .ovr's keyframe-applied
    // transform is also dropped, the .ovr falls back to base CSS
    // (`position: absolute; top: 70%; left: 50%; transform:
    // translate(-50%, -50%)`); but in some rasterizer states the
    // POSITION is also lost, the .ovr renders inline-flow at the
    // top of its container, and we see "text at top."
    //
    // This pass directly sets `el.style.opacity` on every .ovr
    // element to the animation's current progress value:
    //   - Before delay window: opacity 0
    //   - During entrance: linear ramp 0 → 1
    //   - After entrance (forwards-filled): opacity 1
    // Inline declarations are the most robust signal a rasterizer
    // can read — the cloned element's serialized style attribute
    // carries the value directly. Defensive: when the freeze
    // works, this pass writes the same value the keyframe would
    // have produced (no visual change). When the freeze fails,
    // this pass forces the right value.
    //
    // The linear ramp is a small approximation — the actual
    // keyframes use cubic-bezier easing — but entrance is brief
    // (0.6-0.7s) and the user-visible difference is negligible
    // for export, where intermediate frames are typically not the
    // focus.
    //
    // Multiple animations per element: we read the FIRST captured
    // animation. Cards typically have one entrance animation; for
    // cards with two (e.g. ovr-statbadge + a glow ramp later),
    // the entrance is always first by convention. Verified across
    // every .ovr-* declaration in baseStyles.ts.
    //
    // v0.28.0-z — Defensive inline-POSITION force for .ovr also
    // runs in this same pass. Scene 14 (HUID stamp) reported as
    // "text at top no styling" in the user's exported MP4 even
    // when the opacity isn't the issue — the rasterize was
    // dropping the .ovr's base CSS layout entirely, including:
    //
    //   .ovr {
    //     position: absolute;
    //     top: var(--hand-y, 70%);
    //     left: var(--hand-x, 50%);
    //     transform: translate(-50%, -50%);
    //     z-index: 6;
    //     opacity: 0;
    //   }
    //
    // When position: absolute + top/left are gone, the .ovr falls
    // to flow layout and renders in document order at the top-
    // left of its container — exactly the user's symptom on
    // scene 14. v0.28.0-y addressed opacity; v0.28.0-z addresses
    // the layout properties.
    //
    // We read --hand-x / --hand-y from the .scene root's inline
    // style (mirrors the parsing in drawCssAnimationsDirect's
    // anchored-pane dispatch) and write them as raw % strings
    // directly to the .ovr's `top` / `left`. We also force
    // position: absolute and transform: translate(-50%, -50%)
    // so the .ovr is centered on the anchor point. The transform
    // here is the BASE keyframe; cards whose entrance keyframe
    // settles to a non-base transform (e.g. ovr-stamp ends at
    // translate(-50%, -50%) rotate(-3deg) scale(1)) will lose
    // their final rotate/scale offset — acceptable trade-off
    // (visibility + correct anchoring beats a 3deg rotation
    // detail in the export when the alternative is invisible
    // text-at-top-of-pane).
    const sceneStyle = sceneEl.style;
    const handXRaw =
      sceneStyle.getPropertyValue("--hand-x").trim() || "50%";
    const handYRaw =
      sceneStyle.getPropertyValue("--hand-y").trim() || "70%";

    const ovrEls = sceneEl.querySelectorAll<HTMLElement>(".ovr");
    for (const ovr of ovrEls) {
      const original = originals.get(ovr);
      if (!original || original.animations.length === 0) {
        // No animation captured — respect base CSS (opacity 0).
        // Should be very rare; .ovr-* always declares an entrance.
        continue;
      }
      const a = original.animations[0];
      const progress = sceneElapsed - a.delaySec;
      let ovrOpacity: number;
      if (progress <= 0) {
        ovrOpacity = 0;
      } else if (progress >= a.durationSec) {
        ovrOpacity = 1;
      } else {
        ovrOpacity = progress / a.durationSec;
      }
      ovr.style.opacity = String(ovrOpacity);

      // v0.28.0-z — inline-position force.
      ovr.style.position = "absolute";
      ovr.style.top = handYRaw;
      ovr.style.left = handXRaw;
      ovr.style.transform = "translate(-50%, -50%)";

      if (!mutatedEls.includes(ovr)) mutatedEls.push(ovr);
    }

    // role is captured for future debugging/telemetry; not currently
    // used in the loop body but referenced here so the destructuring
    // is meaningful.
    void role;
  }

  // ── v0.38-phase-4 — Fade-to-black overlay opacity ───────────────
  //
  // The #fade-overlay element (added to every piece by
  // compositionRenderer in phase 3) is driven at runtime by the
  // player's inline opacity transition. Export pauses the iframe
  // between frames, so — exactly like the scene cross-fade — we
  // re-derive the eased value per frame and write it inline.
  //
  // Guarded on the piece actually containing a 'fade' scene: dissolve-
  // only, cut, v26, and pre-phase-3 pieces never touch the overlay, so
  // their output stays byte-identical (the overlay keeps its initial
  // inline opacity:0). When a fade scene exists we always write the
  // computed value (0 outside the window included) and register the
  // element in mutatedEls so the end-of-export cleanup resets it.
  //
  // transition:none defeats the inline opacity transition the iframe
  // player armed on the overlay this frame, so the exact value is
  // rasterized rather than a CSS-interpolated intermediate. The
  // overlay is a plain <div> (not a .scene / <video> / <img>), so it
  // passes exportCloneFilter naturally and rasterizes black at the
  // forced opacity over the full frame.
  if (doc.querySelector('.scene[data-transition-type="fade"]')) {
    const overlayEl = doc.querySelector<HTMLElement>("#fade-overlay");
    if (overlayEl) {
      const overlayOpacity = computeFadeOverlayOpacityTs(
        tSec,
        scenesMeta,
        doc,
      );
      overlayEl.style.transition = "none";
      overlayEl.style.opacity = String(overlayOpacity);
      if (!mutatedEls.includes(overlayEl)) mutatedEls.push(overlayEl);
    }
  }

  // Also mirror the master video's currentTime inside the iframe
  // (the iframe has its own <video id="master"> that the player
  // script binds to). This keeps any iframe-side time-driven
  // computation (caption-track lookups, e.g.) consistent. Runs
  // regardless of whether any element was animated this frame.
  const iframeMaster = doc.getElementById("master") as HTMLVideoElement | null;
  if (iframeMaster && Math.abs(iframeMaster.currentTime - tSec) > 0.05) {
    try {
      iframeMaster.currentTime = tSec;
    } catch {
      /* ignore — best effort */
    }
  }
}

/**
 * v0.31.0p-parity Fix A — Mirror computed values of animation-driven
 * SVG properties (stroke-dashoffset, stroke-dasharray, stroke-width)
 * onto the corresponding SVG presentation attributes BEFORE each
 * rasterize.
 *
 * Why this exists
 * ───────────────
 * `html-to-image` clones each node in the iframe and inlines the
 * computed style values via the cloned element's `style=` attribute.
 * For CSS properties that double as SVG presentation attributes
 * (notably `stroke-dashoffset` — the line-draw entrance for P10
 * `chart_line` and P09 `timeline_*` cookbook cards), the toSvg
 * fallback path's SVG serializer has documented edge cases where the
 * inlined style value mid-animation either fails to survive
 * serialization (the keyframe-interpolated number gets dropped) or
 * is clobbered by a stale presentation attribute already on the
 * source element.
 *
 * The fix is defensive: at the moment the animation engine has the
 * property at its correct mid-animation value (after
 * `forceAnimationStateAt` sets `animation-delay`/`-play-state` and
 * after a `waitOneFrame` lets layout settle), we READ that computed
 * value via `getComputedStyle()` and WRITE it directly to the SVG
 * presentation attribute via `setAttribute()`. Now the attribute and
 * the inlined-style attribute carry the same value; whichever one
 * the rasterizer's serializer ends up reading produces the right
 * frame.
 *
 * Cascade impact: zero. In SVG, the style attribute (CSS) wins over
 * the presentation attribute. We're not overriding the CSS animation
 * — we're shadowing it onto a redundant attribute for serializer
 * robustness. The live preview's rendered pixels are unchanged.
 *
 * Originals tracking: every (element, attr) pair we modify is
 * recorded in `originals`. The FIRST mutation per pair stores the
 * pre-export attribute value (or `null` if the attribute wasn't
 * present). Subsequent frames don't re-record — the first record IS
 * the true pre-export state. `restoreSvgAnimationAttributes` plays
 * the map back during cleanup, calling `removeAttribute` for null
 * entries and `setAttribute` otherwise.
 *
 * Properties chosen
 * ─────────────────
 * - `stroke-dashoffset`: PRIMARY target. P10 chart_line uses
 *   v29-draw which animates dashoffset from full-length to 0; P09
 *   timeline_years / timeline_process use the same verb on the
 *   line element. This is the high-risk feature from the parity
 *   spec.
 * - `stroke-dasharray`: defensive. Static in current cookbook
 *   cards but mirror is cheap and protects against future cards
 *   that animate it (e.g. a Morse-code-style dash reveal).
 * - `stroke-width`: defensive. v29-leader-pulse on P10 chart_line
 *   leader dots animates a halo via box-shadow, not stroke-width,
 *   so this is purely future-proofing. If a future card animates
 *   the line thickness on entrance, the mirror catches it without
 *   a code change.
 *
 * Target elements
 * ───────────────
 * `path, rect, circle, polyline, line, ellipse` — every SVG basic
 * shape that can carry a stroke. `<g>`, `<text>`, `<defs>` are
 * excluded (they don't render strokes themselves; their descendants
 * do, and the querySelectorAll above already catches descendants).
 *
 * Performance
 * ───────────
 * One `querySelectorAll` per frame on the iframe document, then one
 * `getComputedStyle` and up to 3 `setAttribute` calls per matched
 * element. Cookbook scenes have at most 1–2 animated SVG nodes; a
 * 4-scene reel is < 10 nodes. Measured cost added to `phaseSumsMs.mirrorSvg`
 * — expect sub-ms per frame on typical hardware.
 */
function mirrorSvgAnimationAttributes(
  doc: Document,
  originals: Map<Element, Map<string, string | null>>,
): void {
  // Properties to mirror. CSS name (left) → SVG attribute name
  // (right). For these three, the names happen to match exactly,
  // but keeping the pairing explicit means future additions like
  // `clip-path` can use a different attribute name if needed
  // without restructuring the loop.
  const PROPERTIES = [
    { css: "stroke-dashoffset", attr: "stroke-dashoffset" },
    { css: "stroke-dasharray", attr: "stroke-dasharray" },
    { css: "stroke-width", attr: "stroke-width" },
  ] as const;

  const targets = doc.querySelectorAll<SVGElement>(
    "path, rect, circle, polyline, line, ellipse",
  );
  if (targets.length === 0) return;

  const view = doc.defaultView;
  if (!view) return;

  for (const el of targets) {
    let style: CSSStyleDeclaration;
    try {
      style = view.getComputedStyle(el);
    } catch {
      // Detached node / cross-document edge cases — skip.
      continue;
    }
    let elOriginals: Map<string, string | null> | undefined;
    for (const { css, attr } of PROPERTIES) {
      const computed = style.getPropertyValue(css);
      // Empty string means the property isn't applied at all (no
      // CSS rule + no presentation attribute). Skip — there's
      // nothing to mirror, and writing "" to the attribute would
      // erase a fallback that might have existed in the source DOM.
      if (!computed) continue;
      // Skip no-op writes — the attribute already matches the
      // computed style. Saves a setAttribute call AND avoids
      // polluting the originals map with redundant entries.
      const currentAttr = el.getAttribute(attr);
      if (currentAttr === computed) continue;
      // Record the original value (or null sentinel) on FIRST
      // mutation only. Subsequent frames must not overwrite —
      // that would lose the pre-export ground truth.
      if (!elOriginals) {
        elOriginals = originals.get(el);
        if (!elOriginals) {
          elOriginals = new Map();
          originals.set(el, elOriginals);
        }
      }
      if (!elOriginals.has(attr)) {
        elOriginals.set(attr, currentAttr);
      }
      try {
        el.setAttribute(attr, computed);
      } catch {
        // Some SVG elements in some browsers reject setAttribute
        // for these specific names if the namespace resolution is
        // odd. Silent skip — better to ship a slightly-degraded
        // export than to throw mid-frame.
        /* ignore */
      }
    }
  }
}

/**
 * v0.31.0p-parity Fix A — Restore SVG presentation attributes that
 * `mirrorSvgAnimationAttributes` overwrote during the frame loop.
 *
 * Called from the export's `finally` cleanup block. Walks the
 * originals map and for each (element, attr, originalValue) entry:
 * - If `originalValue === null`, the attribute did not exist on the
 *   element before mirroring — restore that absence via
 *   `removeAttribute`.
 * - Otherwise, write the recorded string back via `setAttribute`.
 *
 * Clears the map after processing so a subsequent
 * `restoreSvgAnimationAttributes` call (e.g. from a defensive
 * second cleanup pass) is a no-op rather than re-applying stale
 * "originals".
 *
 * Why this matters: in live preview, the CSS animation drives the
 * rendered value via the cascade. But if a scene's entrance
 * animation has COMPLETED (e.g. the v29-draw line has finished its
 * 1s reveal), the CSS animation no longer asserts a value — the
 * rendered stroke-dashoffset falls back to the presentation
 * attribute. Leaving the mirrored value in place would freeze the
 * line at the export's last logical dashoffset for the remainder of
 * the preview session.
 */
function restoreSvgAnimationAttributes(
  originals: Map<Element, Map<string, string | null>>,
): void {
  for (const [el, attrs] of originals) {
    for (const [attr, original] of attrs) {
      try {
        if (original === null) {
          el.removeAttribute(attr);
        } else {
          el.setAttribute(attr, original);
        }
      } catch {
        /* ignore — best-effort cleanup */
      }
    }
  }
  originals.clear();
}

/**
 * v0.27.5 — Read `data-fade-ms` off a scene <section>. v27 scenes
 * carry "400"; v26 scenes carry nothing. Returns 0 for missing /
 * malformed values, signalling "no fade window — hard switch like
 * v26 always did". Defensive against null elements (the caller may
 * have missed a scene reference).
 */
function readFadeMs(sceneEl: HTMLElement | null): number {
  if (!sceneEl) return 0;
  const raw = sceneEl.getAttribute?.("data-fade-ms");
  if (!raw) return 0;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * v0.38-phase-4 — Read `data-transition-type` off a scene <section>.
 * Phase-3 renderer emits "dissolve" | "fade" | "cut" (see
 * compositionRenderer.computeTransitionAttrs). Anything else — missing
 * attribute (v26 / pre-phase-3 HTML), null element, or a malformed
 * value — collapses to "cut" (hard switch, no overlay). Used by
 * computeFadeOverlayOpacityTs to find the fade-to-black scenes; the
 * cross-fade opacity itself is type-agnostic (driven by data-fade-ms),
 * because the runtime player ramps .scene opacity for any configured
 * transition regardless of type.
 */
export function readTransitionType(sceneEl: HTMLElement | null): string {
  if (!sceneEl) return "cut";
  const raw = sceneEl.getAttribute?.("data-transition-type");
  return raw === "fade" || raw === "dissolve" ? raw : "cut";
}

/**
 * v0.38-phase-4 — Per-frame #fade-overlay opacity for fade-to-black
 * transitions. Mirrors the runtime player's overlay state machine
 * (bakePlayerScript.ts updateOnTime) so the in-app export reproduces
 * what preview shows: the overlay rises 0→1 over the last fadeSec of an
 * OUTGOING 'fade' scene, peaks (full black) on the scene boundary, then
 * falls 1→0 over the first fadeSec of the INCOMING scene (the
 * predecessor owns the duration). Returns 0 outside any fade window and
 * for dissolve / cut transitions (those leave the overlay transparent —
 * the cross-fade is carried by the scenes' own opacity).
 *
 * Easing matches CSS `ease` via cssEaseAt, same curve fadeOpacityAt
 * uses for the scene ramps — so overlay and scene motion are coherent.
 */
export function computeFadeOverlayOpacityTs(
  tSec: number,
  scenesMeta: ReadonlyArray<SceneMetaEntry>,
  doc: Document,
): number {
  const n = scenesMeta.length;
  if (n === 0) return 0;
  // Active scene = the one whose [startSec, endSec) contains tSec, else
  // the last scene (post-roll frame). Same selection forceAnimationStateAt
  // and the player use.
  const activeIdx = scenesMeta.findIndex(
    (s) => tSec >= s.startSec && tSec < s.endSec,
  );
  const aIdx = activeIdx >= 0 ? activeIdx : n - 1;
  const active = scenesMeta[aIdx];
  const activeEl = doc.querySelector<HTMLElement>(`.scene-${active.index}`);

  // Case 1 — active scene fades OUT to black in its last fadeSec.
  if (readTransitionType(activeEl) === "fade") {
    const rawFadeMsOv = readFadeMs(activeEl);
    // fix-r1-3: re-clamp against fitted durations.
    // fix-r2-2: extend to terminal scene. In lockstep with bakePlayerScript.ts and pageHook.js.
    const activeNextSmOv = aIdx < n - 1 ? scenesMeta[aIdx + 1] : null;
    const activeFittedMs = Math.floor((active.endSec - active.startSec) * 1000);
    const fadeMs = rawFadeMsOv <= 0
      ? rawFadeMsOv
      : activeNextSmOv
        ? Math.min(rawFadeMsOv, Math.floor(
            Math.min(active.endSec - active.startSec, activeNextSmOv.endSec - activeNextSmOv.startSec) * 500
          ))
        : Math.min(rawFadeMsOv, activeFittedMs); // terminal: full fitted scene duration
    if (fadeMs > 0) {
      const fadeSec = fadeMs / 1000;
      if (tSec >= active.endSec - fadeSec && tSec < active.endSec) {
        return cssEaseAt((tSec - (active.endSec - fadeSec)) / fadeSec);
      }
    }
  }

  // Case 2 — previous scene faded out; reveal FROM black over the active
  // scene's first fadeSec (the predecessor's outTransition owns it).
  if (aIdx > 0) {
    const prev = scenesMeta[aIdx - 1];
    const prevEl = doc.querySelector<HTMLElement>(`.scene-${prev.index}`);
    if (readTransitionType(prevEl) === "fade") {
      const rawPrevFadeMsOv = readFadeMs(prevEl);
      // fix-r1-3: re-clamp against fitted durations (prev + active).
      // In lockstep with bakePlayerScript.ts and pageHook.js — see fix-r1-3.
      const prevFadeMs = rawPrevFadeMsOv > 0
        ? Math.min(rawPrevFadeMsOv, Math.floor(
            Math.min(prev.endSec - prev.startSec, active.endSec - active.startSec) * 500
          ))
        : rawPrevFadeMsOv;
      if (prevFadeMs > 0) {
        const fadeSec = prevFadeMs / 1000;
        if (tSec < active.startSec + fadeSec) {
          return 1 - cssEaseAt((tSec - active.startSec) / fadeSec);
        }
      }
    }
  }

  return 0;
}

/**
 * v0.27.5 — Compute the cross-fade opacity for a scene at time `t`.
 *
 * The runtime player relies on a CSS `transition: opacity 400ms ease`
 * that fires when `.active` flips. Export pauses the iframe between
 * frames, so the runtime transition never advances; we re-derive the
 * same curve in JS and apply it as inline opacity per frame.
 *
 *   t < sceneStart                            : 0 (pre-roll, hidden)
 *   sceneStart <= t < sceneStart + fadeSec    : enter ramp 0→1 with
 *                                               CSS `ease`
 *   sceneStart + fadeSec <= t < sceneEnd      : 1 (fully visible)
 *   sceneEnd <= t < sceneEnd + fadeSec        : exit ramp 1→0 with
 *                                               CSS `ease`
 *   t >= sceneEnd + fadeSec                   : 0 (post-roll, hidden)
 *
 * `hasPredecessor` and `hasSuccessor` switch the enter / exit ramps
 * off when the scene is at a reel edge. Without those guards, the
 * MP4 would open on a 400ms fade-from-black before scene[0] (the
 * runtime player has scene[0] starting with `.active` already
 * applied, so the transition never fires for it) and similarly fade
 * to black after the final scene. With them, the export's first
 * and last frames match the runtime's instant-on / hold-out
 * behaviour.
 *
 * Easing matches CSS `ease` keyword = cubic-bezier(0.25, 0.1, 0.25, 1).
 * A linear ramp is wrong by ~30% at the midpoint and would produce
 * visible deltas vs the runtime preview during the cross-fade.
 */
export function fadeOpacityAt(
  t: number,
  sceneStart: number,
  sceneEnd: number,
  fadeMs: number,
  hasPredecessor: boolean,
  hasSuccessor: boolean,
): number {
  const fadeSec = fadeMs / 1000;
  if (fadeSec <= 0) {
    // No fade declared — caller should not have called us; defensive
    // fallback: full opacity inside [start, end), 0 outside.
    return t >= sceneStart && t < sceneEnd ? 1 : 0;
  }
  // Pre-roll (way before this scene was supposed to start).
  if (t < sceneStart) return 0;
  // Enter ramp window.
  if (t < sceneStart + fadeSec) {
    if (!hasPredecessor) return 1; // First scene: instant-on.
    return cssEaseAt((t - sceneStart) / fadeSec);
  }
  // Hold window — fully visible.
  if (t < sceneEnd) return 1;
  // Last scene path — hold visible indefinitely past sceneEnd. The
  // runtime player never removes .active from the final scene
  // (there's no successor to activate), so the last frame stays on
  // screen until the user navigates away. Mirroring that here means
  // any encoder that samples past totalDurationSec (e.g. an end-pad
  // frame) gets opacity 1 instead of fade-to-black.
  if (!hasSuccessor) return 1;
  // Exit ramp window.
  if (t < sceneEnd + fadeSec) {
    return 1 - cssEaseAt((t - sceneEnd) / fadeSec);
  }
  // Post-roll, hidden — only reachable when hasSuccessor is true and
  // the next scene has fully taken over.
  return 0;
}

/**
 * v0.27.5 — CSS `ease` keyword evaluated at progress `p` in [0, 1].
 *
 * `ease` expands to `cubic-bezier(0.25, 0.1, 0.25, 1)` per the
 * web-animations spec. Because the curve isn't a polynomial in p,
 * we solve x(s) = p for the parameter s using Newton-Raphson, then
 * return y(s).
 *
 * Newton converges in ~4-6 iterations for this curve over [0, 1];
 * we cap at 8 with a 1e-6 tolerance and fall back to bisection on
 * non-convergence (only happens if the derivative bottoms out near
 * 0, which the bezier control points above don't admit on [0, 1]
 * but defending costs nothing).
 *
 * Standard implementation; see WebKit's UnitBezier::solve for the
 * canonical reference.
 */
export function cssEaseAt(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  // CSS `ease` control points.
  const x1 = 0.25;
  const y1 = 0.1;
  const x2 = 0.25;
  const y2 = 1.0;
  // Bezier polynomial coefficients (Bernstein form, with P0=(0,0)
  // and P3=(1,1) implicit).
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  const sampleX = (s: number): number => ((ax * s + bx) * s + cx) * s;
  const sampleY = (s: number): number => ((ay * s + by) * s + cy) * s;
  const sampleDerivX = (s: number): number =>
    (3 * ax * s + 2 * bx) * s + cx;

  // Newton-Raphson on x(s) - p.
  let s = p;
  for (let i = 0; i < 8; i++) {
    const x = sampleX(s) - p;
    if (Math.abs(x) < 1e-6) return sampleY(s);
    const dx = sampleDerivX(s);
    if (Math.abs(dx) < 1e-6) break;
    s -= x / dx;
  }
  // Bisection fallback.
  let lo = 0;
  let hi = 1;
  s = p;
  for (let i = 0; i < 32; i++) {
    const x = sampleX(s);
    if (Math.abs(x - p) < 1e-6) return sampleY(s);
    if (p > x) lo = s;
    else hi = s;
    s = (lo + hi) / 2;
  }
  return sampleY(s);
}

// ── Rasterization helpers ──────────────────────────────────────────
//
// Same html-to-image options as v0.19, just called once per
// deterministic frame instead of "as fast as the rAF loop allows."
// Single-frame retry on transient failures (cross-origin SVG, image
// not yet decoded). Two failures in a row → black frame.

async function rasterizeNode(
  node: HTMLElement,
  width: number,
  height: number,
  transparent: boolean,
  fontEmbedCss: string | null,
  applyExportFilter: boolean,
): Promise<HTMLCanvasElement> {
  // Options shared between the toSvg call and any fallback path.
  // toSvg and toCanvas accept the same Options shape per
  // html-to-image's index.d.ts.
  const opts: Parameters<typeof toSvg>[1] = {
    width,
    height,
    pixelRatio: 1,
    cacheBust: false,
    skipFonts: false,
    // v0.25.5 — When fontEmbedCSS is provided, html-to-image
    // skips its cross-origin stylesheet scan entirely. We
    // pre-build this once before the frame loop in
    // exportReelDeterministic. `null` means "fall through to
    // html-to-image's built-in path" (noisy but functional).
    ...(fontEmbedCss != null ? { fontEmbedCSS: fontEmbedCss } : {}),
    // v0.25.6 — Skip inactive-scene subtrees during the clone
    // walk. Only applied to the iframe stage; the caption overlay
    // has no `.scene` elements so the filter would be a no-op
    // there.
    ...(applyExportFilter ? { filter: exportCloneFilter } : {}),
    // v0.25.7 — Provide a 1×1 transparent placeholder for image
    // fetches that fail. Without this, html-to-image's
    // resourceCache holds a poison entry (empty/invalid data
    // URL), every subsequent frame produces malformed SVG, and
    // every malformed SVG fails decode with EncodingError.
    imagePlaceholder: TRANSPARENT_1x1_PNG,
    ...(transparent ? { backgroundColor: "rgba(0,0,0,0)" } : {}),
  };

  try {
    return await rasterizeViaBlobUrl(node, width, height, transparent, opts);
  } catch (firstErr) {
    // v0.25.9 — If the failure is canvas taint, the next retry
    // attempt with the same options will fail the same way. Take
    // the escape hatch immediately: retry with skipFonts: true
    // and no fontEmbedCSS. This drops the entire font-CSS
    // attack surface (which is the most common source of cross-
    // origin SVG references) at the cost of system-font fallback
    // for text in the rasterized frame.
    const isTaint =
      firstErr instanceof Error &&
      firstErr.message.includes("rendered canvas is tainted");

    if (isTaint) {
      // eslint-disable-next-line no-console
      console.warn(
        "[deterministicExport] taint detected; retrying without font embedding " +
          "(text in this frame may use system-fallback fonts)",
      );
      const fontFreeOpts: Parameters<typeof toSvg>[1] = {
        ...opts,
        skipFonts: true,
        fontEmbedCSS: undefined,
      };
      try {
        return await rasterizeViaBlobUrl(
          node,
          width,
          height,
          transparent,
          fontFreeOpts,
        );
      } catch (fontFreeErr) {
        // Fall through to the standard one-retry path below in
        // case the font-free retry also fails (might if the taint
        // source is something other than fonts).
        void fontFreeErr;
      }
    }

    // One retry — html-to-image is famously flaky on certain DOM
    // mid-mutation states. Wait one frame for the page to settle,
    // try again.
    await waitOneFrame();
    try {
      return await rasterizeViaBlobUrl(node, width, height, transparent, opts);
    } catch (secondErr) {
      // v0.25.12 — Throw instead of returning a black-canvas
      // sentinel. The caller (exportReelDeterministic loop) is
      // now responsible for the fallback decision: increment the
      // taint streak, switch to taint-mode after threshold,
      // and route to the canvas-caption renderer when the
      // overlay pass fails. Pre-v0.25.12 we silently returned
      // a transparent canvas which made it impossible for the
      // caller to know the rasterize had failed.
      throw secondErr instanceof Error
        ? secondErr
        : new Error(`rasterizeNode failed: ${String(secondErr)}`);
    }
  }
}

// 1×1 transparent PNG. Used as `imagePlaceholder` so html-to-image's
// embed-images step has something safe to substitute for any image
// fetch that fails or returns invalid data. Avoids poisoning the
// global resourceCache with empty/malformed entries that would then
// fail decode on every subsequent frame.
const TRANSPARENT_1x1_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

// v0.25.9 — Module-level flag so the verbose taint diagnostic log
// fires only ONCE per export run. Without this, hundreds of frames
// could each emit the same diagnostic, making the console
// unreadable. Reset to false at the top of exportReelDeterministic
// (see "Inlining fonts…" section).
let taintDiagnosticLogged = false;

/**
 * v0.25.7 — Custom replacement for html-to-image's `toCanvas`.
 *
 * Why this exists: html-to-image's stock `toCanvas` builds the SVG
 * representation, then encodes it as a `data:image/svg+xml,...`
 * URL via `encodeURIComponent`, then sets that on an `<img>` and
 * waits for `decode()`. The data URL ceiling on Chrome's
 * `<img>.decode()` is roughly 2-4MB depending on build. For an
 * image-heavy reel frame (1-4 panes each containing a 1080×1920
 * jpg that html-to-image's embed-images base64s into the SVG),
 * the resulting data URL routinely exceeds 5MB after
 * encodeURIComponent's ~3× inflation factor — and decode throws
 * "EncodingError: The source image cannot be decoded."
 *
 * The fix here: do everything `toCanvas` does, except deliver the
 * SVG through a BLOB URL instead. `URL.createObjectURL(blob)` has
 * no size limit and works identically with `<img>.decode()`. Same
 * SVG, different channel.
 *
 * Steps:
 *   1. `toSvg(node, opts)` — runs the full clone walk, font
 *      embedding, image embedding, and serialization. Returns a
 *      `data:image/svg+xml;charset=utf-8,...` URL string. We accept
 *      the cost of building this string even though we won't load
 *      it via the data-URL path; it's the supported way to invoke
 *      html-to-image's full pipeline.
 *   2. Decode it: split off the prefix, `decodeURIComponent` the
 *      body, wrap in a `Blob` of type `image/svg+xml`.
 *   3. `URL.createObjectURL(blob)` → blob URL string.
 *   4. New `<img>`, set src, await `decode()`. No size ceiling.
 *   5. Draw to canvas via `drawImage`. Revoke the blob URL.
 *
 * The size of the underlying SVG isn't reduced — but it doesn't
 * have to be. The path that imposed the size ceiling was the data-
 * URL packaging, not the SVG itself. Browsers can decode arbitrarily
 * large SVGs from a blob URL given enough memory, and even a 30MB
 * SVG renders in <50ms on modern hardware.
 */
async function rasterizeViaBlobUrl(
  node: HTMLElement,
  width: number,
  height: number,
  transparent: boolean,
  opts: Parameters<typeof toSvg>[1],
): Promise<HTMLCanvasElement> {
  // Step 1: toSvg returns a data:image/svg+xml;charset=utf-8,<encoded>
  // URL. We never actually load this directly — we just need the
  // SVG XML body that's behind it.
  const svgDataUrl = await toSvg(node, opts);

  // Step 2: Strip the data URL prefix and decode the body.
  const commaIdx = svgDataUrl.indexOf(",");
  if (commaIdx < 0) {
    throw new Error(
      "rasterizeViaBlobUrl: toSvg returned a string that isn't a data URL",
    );
  }
  // The prefix from html-to-image is always
  // `data:image/svg+xml;charset=utf-8,` (URL-encoded body, no
  // base64). decodeURIComponent reverses the encodeURIComponent
  // applied in svgToDataURL.
  const svgXmlRaw = decodeURIComponent(svgDataUrl.slice(commaIdx + 1));

  // v0.25.8 — Final-pass sanitization. Even after our font-embed
  // pipeline drops bad @font-face blocks, there could be other
  // cross-origin references in the SVG (an inline style attribute
  // with `background-image: url(http://...)`, a residual <link>
  // tag in the cloned head, etc.). Any such reference makes the
  // SVG not origin-clean → the canvas it's drawn onto becomes
  // tainted → VideoFrame construction fails.
  //
  // sanitizeSvgRemoteUrls scans for any remaining http(s):// outside
  // of data: URLs and strips them. Visual quality suffers (whatever
  // those refs were rendered, falls back) but the export succeeds.
  const { svg: svgXml, strippedCount } = sanitizeSvgRemoteUrls(svgXmlRaw);
  if (strippedCount > 0) {
    // eslint-disable-next-line no-console
    console.warn(
      `[deterministicExport] stripped ${strippedCount} cross-origin reference(s) ` +
        "from SVG to prevent canvas taint; visual fidelity may be reduced for " +
        "the affected resources",
    );
  }

  // Step 3: Blob-ify and get a URL with no size ceiling.
  const svgBlob = new Blob([svgXml], { type: "image/svg+xml;charset=utf-8" });
  const blobUrl = URL.createObjectURL(svgBlob);

  try {
    // Step 4: Decode the SVG via blob URL.
    //
    // v0.25.8 — DO NOT set crossOrigin = "anonymous" on this <img>.
    // Blob URLs are inherently same-origin; the flag is meaningless
    // for them. Worse, on some Chrome builds it triggers stricter
    // sub-resource handling inside the SVG that can cause spurious
    // taint. Leaving crossOrigin unset (default null) gives the
    // browser the most permissive same-origin handling, which is
    // exactly what we want for a same-origin blob.
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = (e) =>
        reject(
          e instanceof Error ? e : new Error("img load failed (blob URL)"),
        );
      img.src = blobUrl;
    });
    // `decode()` resolves once the image is ready to paint without
    // jank. Without this, drawImage can occasionally produce a
    // partially-rendered frame.
    if (typeof img.decode === "function") {
      try {
        await img.decode();
      } catch (decodeErr) {
        // Some browsers reject decode() but onload-resolved images
        // are still drawable. Continue.
        void decodeErr;
      }
    }

    // Step 5: Draw to canvas at the target dimensions.
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error(
        "rasterizeViaBlobUrl: failed to acquire 2D canvas context",
      );
    }
    if (!transparent) {
      // Match html-to-image's behaviour: fill bg before drawing if
      // a backgroundColor was specified (or default for non-
      // transparent path).
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(img, 0, 0, width, height);

    // v0.25.8 — Probe for canvas taint. If our prevention layers
    // missed something and the canvas is tainted, getImageData
    // throws SecurityError. We surface that as an exception so the
    // caller's retry+fallback path (rasterizeNode) can emit a black
    // frame instead of letting the encoder receive a tainted
    // canvas (which would fail with "VideoFrames can't be created
    // from tainted sources"). Probing 1×1 in the corner is
    // negligible cost and definitive.
    try {
      ctx.getImageData(0, 0, 1, 1);
    } catch (taintErr) {
      // v0.25.9 — Diagnose: scan the SVG (post-sanitization) for
      // any remaining cross-origin references and log up to 5 with
      // surrounding context. Logged ONCE per export (we use a
      // module-level flag) to avoid console spam — the first
      // occurrence is enough to identify the source.
      if (!taintDiagnosticLogged) {
        taintDiagnosticLogged = true;
        const refs = diagnoseSvgCrossOriginRefs(svgXml, 5);
        if (refs.length > 0) {
          // eslint-disable-next-line no-console
          console.warn(
            "[deterministicExport] taint source diagnosis (post-sanitization " +
              `SVG contains ${refs.length}+ cross-origin reference(s)):`,
            refs.map((r, i) => `\n  [${i + 1}] ...${r}...`).join(""),
          );
        } else {
          // eslint-disable-next-line no-console
          console.warn(
            "[deterministicExport] taint detected but SVG scan found no " +
              "cross-origin refs — taint may originate from a non-URL " +
              "source (cross-document video drawImage, tainted canvas " +
              "in source DOM, etc.)",
          );
        }
        // v0.31.0-p-parity-fix-G — One-shot SVG dump. When the scan
        // above turns up nothing actionable, the actual SVG body is
        // the only ground-truth signal for what's in the rasterize
        // input. Gated behind the ?export-trace=1 flag so production
        // users never see a multi-KB console payload, but a user
        // capturing diagnostics for a failing export gets the full
        // content alongside the rest of the trace. Prints prefix +
        // suffix (5KB + 2KB) so both the SVG header / <foreignObject>
        // root and the closing tags + any trailing resources are
        // visible without overrunning DevTools console truncation.
        // Coupled to the same `taintDiagnosticLogged` flag the rest
        // of this block uses, so it fires at most once per export.
        if (isExportTraceEnabled()) {
          const PREFIX_BYTES = 5000;
          const SUFFIX_BYTES = 2000;
          const totalBytes = svgXml.length;
          if (totalBytes <= PREFIX_BYTES + SUFFIX_BYTES) {
            // eslint-disable-next-line no-console
            console.log(
              `[deterministicExport] taint SVG dump (full, length=${totalBytes}):`,
              svgXml,
            );
          } else {
            const omitted = totalBytes - PREFIX_BYTES - SUFFIX_BYTES;
            // eslint-disable-next-line no-console
            console.log(
              `[deterministicExport] taint SVG dump (length=${totalBytes}, ` +
                `showing first ${PREFIX_BYTES} + last ${SUFFIX_BYTES}):` +
                "\n--- PREFIX ---\n" +
                svgXml.slice(0, PREFIX_BYTES) +
                `\n--- [omitted ${omitted} bytes] ---\n` +
                svgXml.slice(-SUFFIX_BYTES),
            );
          }
        }
      }
      throw new Error(
        "rasterizeViaBlobUrl: rendered canvas is tainted; SVG must contain " +
          "a cross-origin reference our sanitizer didn't catch. " +
          "Original SecurityError: " +
          (taintErr instanceof Error ? taintErr.message : String(taintErr)),
      );
    }

    return canvas;
  } finally {
    // Always revoke. If we don't, the blob lingers in memory
    // for the page lifetime — a 30s export at 60 rasterizes/sec
    // would leak ~600 SVGs × multi-MB each.
    URL.revokeObjectURL(blobUrl);
  }
}

/**
 * v0.25.8 — Strip cross-origin URL references from a serialized
 * SVG XML string to prevent canvas taint when the SVG is rendered
 * to an <img> and drawn to a canvas.
 *
 * What gets stripped:
 *   • `url(http(s)://...)` constructs in inline styles or <style>
 *     blocks → replaced with `url("")`. Empty url() degrades
 *     gracefully — fonts fall back to system, background-images
 *     don't render. The CSS remains syntactically valid.
 *   • `<link href="http(s)://...">` tags → entire tag stripped.
 *     These shouldn't be in the cloned subtree (we rasterize
 *     `.stage` which is body-level, not <head>) but stripping is
 *     defense in depth.
 *   • `src="http(s)://..."` and `href="http(s)://..."` and
 *     `xlink:href="http(s)://..."` attributes on <img>, <image>,
 *     <video>, <audio>, <source> → attribute stripped. embed-images
 *     should have already converted these to data URLs, but we
 *     defend against any that slipped through.
 *
 * What's preserved: data: URLs and any other non-http(s) refs.
 *
 * Returns the sanitized SVG and a count of replacements made (for
 * the caller to log).
 */
function sanitizeSvgRemoteUrls(svgXml: string): {
  svg: string;
  strippedCount: number;
} {
  let count = 0;
  let out = svgXml;

  // 1. CSS url(http(s)://...) → url("")
  //
  // v0.31.0-p-parity-fix-G — Also matches `url(blob:...)`. The Phase 0
  // diagnostic on pc_moy9fsre_uxj5pj found the asset audit pinning
  // exactly one cross-origin reference (the master video's parent-
  // window blob URL), with both upstream filters (exportCloneFilter
  // rule 2 drops <video>, v0.28.0n rule 3 drops <img src="blob:">)
  // in place. The sanitizer's regex alphabet was the literal blind
  // spot — http(s)/ // only, no blob: — so any blob: URL that
  // reached the post-clone SVG via a path the static filters don't
  // cover (html-to-image's internal node-processing, a computed
  // style edge case, a future regression) would survive
  // sanitization AND go unreported by the diagnostic regex below.
  // The widened alternation closes the gap: any `url(blob:...)`
  // construct in CSS gets replaced with `url("")` the same way an
  // http(s) one always has. Defense in depth — does no harm in the
  // common case where no blob: URLs are in the SVG, and rescues
  // the rasterize path when they are.
  out = out.replace(
    /url\(\s*(['"]?)((?:https?:\/\/|blob:)[^)'"\s]+)\1\s*\)/g,
    () => {
      count++;
      return 'url("")';
    },
  );

  // v0.25.9 — 1b. CSS url(//...) — protocol-relative URLs. Rare
  // but valid (browsers resolve against the page's protocol).
  out = out.replace(
    /url\(\s*(['"]?)(\/\/[^)'"\s]+)\1\s*\)/g,
    () => {
      count++;
      return 'url("")';
    },
  );

  // v0.25.9 — 1c. CSS @import "..." (without url() wrapper).
  // Form: `@import "https://..."` or `@import url("https://...")`.
  // The url() variant is already handled by rule 1 above; this
  // rule handles the bare-string variant.
  //
  // v0.31.0-p-parity-fix-G — Alternation widened to also cover
  // `@import "blob:..."`. See rule 1's header comment for the
  // motivation; the same path that could leak url(blob:...) into
  // CSS could also leak it into an @import.
  out = out.replace(
    /@import\s+(['"])(https?:\/\/|\/\/|blob:)[^'"]*\1\s*;?/gi,
    () => {
      count++;
      return "";
    },
  );

  // 2. <link href="http(s)://..."> → ''. Also v0.25.9 catches
  //    protocol-relative <link href="//..."> and any <link>
  //    regardless of href (defense in depth, since link tags
  //    have no purpose in a rasterized export).
  //
  // v0.31.0-p-parity-fix-G — Inner test widened to also catch
  // `<link href="blob:...">`. <link> elements in <head> shouldn't
  // be in the cloned `.stage` subtree (clone walker scopes to the
  // stage element, not document head) but if html-to-image inlines
  // a <link>-equivalent into the SVG via some path, blob: needs to
  // be in the strip set.
  out = out.replace(/<link\b[^>]*?>/gi, (match) => {
    if (/\bhref\s*=\s*['"]?(?:https?:\/\/|blob:|\/\/)/i.test(match)) {
      count++;
      return "";
    }
    return match;
  });

  // 3. src/href/xlink:href attributes pointing at http(s)://
  //    or // → strip the attribute.
  //
  // v0.31.0-p-parity-fix-G — Alternation widened to also strip
  // attributes pointing at `blob:`. This is the rule that would
  // catch a stray <image href="blob:..."> or <video src="blob:...">
  // surviving the clone filter. exportCloneFilter rule 2 drops
  // <video> wholesale and v0.28.0n rule 3 drops <img blob:>, so
  // those two cases shouldn't reach this regex in practice — but
  // <image> (SVG-namespace, not <img>) and <use> are NOT filtered
  // by exportCloneFilter today, and either could theoretically
  // carry a blob: href. The widening is the safest place to catch
  // any such residue without changing exportCloneFilter (which has
  // a long, stable contract with v26 / v27 / v28 byte-identical
  // exports).
  out = out.replace(
    /(<(?:img|image|video|audio|source|use|iframe|object|embed)\b[^>]*?)\s(?:src|href|xlink:href|data)\s*=\s*['"]?(?:https?:\/\/|blob:|\/\/)[^"'\s>]*['"]?/gi,
    (_full, head: string) => {
      count++;
      return head;
    },
  );

  // v0.25.9 — 4. srcset attributes. These take a comma-separated
  // list of URL+descriptor pairs. html-to-image's embedImageNode
  // clears srcset on <img> elements but not on <source> children
  // of <picture>. Strip srcset entirely if it contains any
  // remote URL — partial sanitization risks invalid syntax.
  //
  // v0.31.0-p-parity-fix-G — Alternation widened to also flag
  // srcset entries containing `blob:`. Unlikely in current
  // Reelchain output (we don't emit <picture>/<source srcset>)
  // but consistent with the rest of the rules.
  out = out.replace(
    /(<[^>]*?)\s+srcset\s*=\s*['"][^'"]*(?:https?:|\/\/|blob:)[^'"]*['"]/gi,
    (_full, head: string) => {
      count++;
      return head;
    },
  );

  return { svg: out, strippedCount: count };
}

/**
 * v0.25.9 — Scan a (possibly already-sanitized) SVG XML for any
 * remaining cross-origin references and return up to N of them
 * with surrounding context, for diagnostic logging.
 *
 * Why this exists: v0.25.5-v0.25.8's iterative sanitization
 * attempts each missed something. When the canvas-taint probe
 * fires we want a definitive log of what's actually in the SVG
 * that's tainting it, so the next fix can be targeted rather
 * than another guess.
 *
 * Returns descriptors like:
 *   "...style=\"background-image: url(https://example.com/x.png) ; \"..."
 *
 * Truncates each occurrence's context to ±60 chars to keep log
 * output manageable; truncates the list at maxCount to prevent
 * console spam (one taint can have many refs).
 */
function diagnoseSvgCrossOriginRefs(
  svgXml: string,
  maxCount = 5,
): string[] {
  // Match `https://`, `http://`, `//` (protocol-relative), or
  // `blob:` (v0.31.0-p-parity-fix-G).
  //
  // v0.25.10 — caller validates each match looks like a real
  // hostname before logging. Without that check, base64-encoded
  // image data inside data: URLs (which can contain `//` since
  // the base64 alphabet includes `/`) was matching and producing
  // huge garbage logs.
  //
  // v0.31.0-p-parity-fix-G — `blob:` URLs added because the Phase 0
  // diagnostic on pc_moy9fsre_uxj5pj revealed the audit pinning a
  // blob: video src as the only cross-origin asset, while the
  // regex below silently skipped it. A blob: URL surviving into the
  // SVG would have triggered the "scan found no cross-origin refs"
  // branch in rasterizeViaBlobUrl, falsely suggesting non-URL taint.
  // The hostname guard below is bypassed for blob: matches (a blob:
  // URL has a UUID after the scheme, not a hostname) so they always
  // surface when present.
  const re = /(?:https?:\/\/|blob:|\/\/)[^"'\s)>]+/g;
  const found: string[] = [];
  let m: RegExpExecArray | null;
  const seen = new Set<string>();
  while ((m = re.exec(svgXml)) !== null && found.length < maxCount) {
    const url = m[0];
    // Skip XML namespace declarations.
    if (/^https?:\/\/www\.w3\.org\b|^\/\/www\.w3\.org\b/.test(url)) {
      continue;
    }
    // v0.25.10 — Skip base64 false positives. The body after `//`
    // (or after the protocol+`//`) must look like a valid hostname.
    //
    // v0.31.0-p-parity-fix-G — blob: URLs bypass this guard. A blob:
    // URL has the shape `blob:<origin>/<uuid>` where <origin> is
    // either `http(s)://host` (parent-window blob, hostname-shaped)
    // or `about:srcdoc?...` (iframe-context blob, opaque-origin,
    // NOT hostname-shaped). The guard would silently drop the latter
    // even though it's the more dangerous case for our srcdoc-iframe
    // pipeline. Bypassing means every blob: match surfaces verbatim;
    // the URL itself tells the reader which window created it.
    if (url.startsWith("blob:")) {
      // Surface without further filtering.
    } else {
      const bodyStart = url.indexOf("//") + 2;
      const body = url.slice(bodyStart);
      if (!looksLikeHostname(body)) {
        continue;
      }
    }
    // Skip if we've seen this URL already (Google Fonts emits the
    // same gstatic.com URL across many @font-face subsets).
    if (seen.has(url)) continue;
    seen.add(url);

    const start = Math.max(0, m.index - 60);
    const end = Math.min(svgXml.length, m.index + url.length + 60);
    const context = svgXml.slice(start, end).replace(/\s+/g, " ").trim();
    found.push(context);
  }
  return found;
}

/**
 * v0.25.10 — Validate that a string looks like a real DNS hostname
 * (or a likely-real one). Used to filter false positives in
 * diagnoseSvgCrossOriginRefs where base64-encoded image data
 * masqueraded as a URL.
 *
 * A valid hostname:
 *   - Has at least 2 dot-separated segments (e.g. example.com)
 *   - Each segment is 1-63 chars
 *   - Each segment is alphanumeric + hyphens (no underscores in DNS)
 *   - Segments don't start or end with hyphens
 *   - Total length ≤ 253 chars (RFC max)
 *
 * Examples:
 *   "fonts.googleapis.com/css2" → true (passes — has dots, valid syntax)
 *   "cdn.example.com" → true
 *   "127.0.0.1" → true (numeric IPs are technically valid as hostnames)
 *   "omUtIZ4CJuLGj54qAXPUc/Rxq" → false (no dot in first segment)
 *   "Rxq8BjxE/52dh7rLaAe8" → false (no dot)
 *   "abc/" → false (no dot)
 *   "abc.def_ghi" → false (underscore not valid)
 */
function looksLikeHostname(urlBody: string): boolean {
  const host = urlBody.split(/[/?#\s]/)[0];
  if (!host) return false;
  if (host.length > 253) return false;
  if (!host.includes(".")) return false;
  const parts = host.split(".");
  if (parts.length < 2) return false;
  for (const part of parts) {
    if (part.length === 0 || part.length > 63) return false;
    if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?$/.test(part)) return false;
  }
  return true;
}

function waitOneFrame(): Promise<void> {
  return new Promise<void>((r) => requestAnimationFrame(() => r()));
}

// ── Font embed (v0.25.5) ──────────────────────────────────────────
//
// Build a self-contained CSS string with every @font-face rule the
// document references, with each `url(...)` rewritten to a base64
// data: URL. The result is passed to html-to-image's `fontEmbedCSS`
// option so the library skips its automatic (and buggy on cross-
// origin sheets) font scan.
//
// Logic:
//   - For each stylesheet on the document:
//     - Try to read cssRules. If it works (same-origin), pick the
//       FONT_FACE rules and stash their cssText verbatim — they
//       already reference the woff2 binaries and the browser will
//       still resolve those at render time when html-to-image
//       inlines this CSS into the cloned subtree's <style>.
//
//       BUT — html-to-image renders the cloned tree as an SVG via
//       `<foreignObject>`, and the SVG is then drawn into a canvas.
//       SVG's `<foreignObject>` rendering does NOT trigger network
//       requests for relative or remote resources. So we MUST
//       resolve url(...) → data: even for same-origin sheets if
//       any of the urls are remote (e.g. fonts.gstatic.com).
//     - If cssRules access throws (cross-origin: fonts.googleapis),
//       fetch the sheet's href as text, then run the same url-to-
//       data transform.
//
// On any hard failure (fetch error, no sheets, etc.) returns null,
// signalling the caller to fall back to html-to-image's slow path
// (which still works, just noisy and slow).
async function buildFontEmbedCss(doc: Document): Promise<string | null> {
  try {
    const fontFaceTexts: string[] = [];

    // Walk all reachable stylesheets — top-level entries plus any
    // sheets pulled in via @import. CSS @import doesn't add to
    // `document.styleSheets`; it appears as a CSSImportRule inside
    // the importing sheet, with the loaded sheet at `.styleSheet`.
    // Both the parent app (index.css uses `@import url("...google
    // fonts...")`) and the iframe (uses a direct <link>) need to be
    // walked through this resolver, otherwise we miss cross-origin
    // sheets pulled in via @import.
    const visited = new WeakSet<CSSStyleSheet>();
    const queue: CSSStyleSheet[] = Array.from(
      doc.styleSheets,
    ) as CSSStyleSheet[];

    while (queue.length > 0) {
      const sheet = queue.shift()!;
      if (visited.has(sheet)) continue;
      visited.add(sheet);

      let rules: CSSRuleList | null = null;
      try {
        rules = sheet.cssRules;
      } catch {
        rules = null;
      }

      if (rules) {
        // Same-origin: pull @font-face rules directly, and enqueue
        // imported sheets (CSSImportRule.styleSheet). CSSImportRule
        // objects with a remote/cross-origin target will surface
        // here as a same-origin parent rule whose `.styleSheet`
        // child throws on cssRules — that throw is caught below
        // when we re-enter the loop.
        for (let i = 0; i < rules.length; i++) {
          const r = rules[i] as CSSRule;
          if (r.type === CSSRule.FONT_FACE_RULE) {
            const ff = r as CSSFontFaceRule;
            if (
              isLatinFontFaceRule(
                ff.style.getPropertyValue("unicode-range"),
              )
            ) {
              fontFaceTexts.push(r.cssText);
            }
          } else if (r.type === CSSRule.IMPORT_RULE) {
            const child = (r as CSSImportRule).styleSheet;
            if (child) queue.push(child);
          }
        }
      } else if (sheet.href) {
        // Cross-origin: fetch the sheet body and extract @font-face.
        // We don't try to follow @imports inside the fetched text —
        // Google Fonts' CSS doesn't nest, and supporting it would
        // require a recursive fetch chain we don't need here.
        let cssText = "";
        try {
          const resp = await fetch(sheet.href, { mode: "cors" });
          if (resp.ok) cssText = await resp.text();
        } catch {
          /* ignore single-sheet fetch failures */
        }
        if (cssText) {
          for (const block of extractFontFaceBlocks(cssText)) {
            if (isLatinFontFaceRule(extractUnicodeRange(block))) {
              fontFaceTexts.push(block);
            }
          }
        }
      }
    }

    if (fontFaceTexts.length === 0) return "";

    // v0.25.8 — Drop any @font-face block that contains a URL we
    // couldn't successfully inline. Per-block resolution (rather
    // than per-URL) because a single block with one remote URL
    // taints the entire SVG it ends up in.
    //
    // Fetch each unique URL once across the combined CSS, then
    // walk blocks individually and keep only the ones whose URLs
    // ALL resolved.
    const probe = await inlineRemoteUrlsAsDataUris(
      fontFaceTexts.join("\n"),
    );
    if (probe.failedUrls.size === 0) {
      // Happy path: everything inlined.
      return probe.css;
    }

    // eslint-disable-next-line no-console
    console.warn(
      `[deterministicExport] ${probe.failedUrls.size} font URL(s) failed to inline; ` +
        "dropping affected @font-face blocks (text rendering for those families " +
        "will fall back to system fonts in the export)",
      Array.from(probe.failedUrls),
    );

    // Filter blocks: keep only those whose original text contained
    // NO failed URL.
    const kept: string[] = [];
    for (const block of fontFaceTexts) {
      let blockOk = true;
      for (const failedUrl of probe.failedUrls) {
        if (block.includes(failedUrl)) {
          blockOk = false;
          break;
        }
      }
      if (blockOk) kept.push(block);
    }

    if (kept.length === 0) return "";

    // Re-run inlining on just the kept blocks. This time everything
    // should succeed (we filtered out the failures above).
    const final = await inlineRemoteUrlsAsDataUris(kept.join("\n"));
    if (final.failedUrls.size > 0) {
      // Defensive: if a URL that succeeded the first time fails the
      // second (transient network), don't ship CSS with remote URLs.
      // eslint-disable-next-line no-console
      console.warn(
        "[deterministicExport] secondary fetch flapped; returning empty embed CSS",
        Array.from(final.failedUrls),
      );
      return "";
    }
    return final.css;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn(
      "[deterministicExport] buildFontEmbedCss failed; falling back to html-to-image's built-in font scan",
      e,
    );
    return null;
  }
}

/**
 * Pull every `@font-face { ... }` block out of a CSS string. Used
 * for cross-origin sheets where we only have raw text (no parsed
 * CSSOM). Brace-matching parser, not a regex, because @font-face
 * blocks can contain nested function-call parens (e.g.
 * `format("woff2")`) but not nested braces — so a simple stack
 * over `{` / `}` is sufficient and correct.
 */
function extractFontFaceBlocks(css: string): string[] {
  const out: string[] = [];
  const re = /@font-face\s*\{/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css)) !== null) {
    const start = m.index;
    let depth = 1;
    let i = re.lastIndex;
    while (i < css.length && depth > 0) {
      const c = css.charCodeAt(i);
      if (c === 123 /* { */) depth++;
      else if (c === 125 /* } */) depth--;
      i++;
    }
    if (depth === 0) {
      out.push(css.slice(start, i));
      re.lastIndex = i;
    } else {
      // Unterminated — bail.
      break;
    }
  }
  return out;
}

/**
 * Replace every absolute http(s) `url(...)` token in the CSS with a
 * base64 data: URL. Fetches each unique URL once, in parallel.
 *
 * v0.25.8 — Returns a result object indicating which URLs failed.
 * The caller (`buildFontEmbedCss`) uses this to DROP @font-face
 * blocks containing any failed URLs, rather than leaving them with
 * the original https:// reference (which would cause the rendered
 * SVG to fetch the font cross-origin → taint the canvas → break
 * VideoFrame construction).
 */
async function inlineRemoteUrlsAsDataUris(
  css: string,
): Promise<{ css: string; failedUrls: Set<string> }> {
  // Match `url(<optional quote><http[s] url><optional quote>)`. We
  // intentionally only touch absolute http(s) URLs — relative urls
  // would need a base, and Google Fonts (the case we're solving)
  // always emits absolute fonts.gstatic.com URLs.
  const urlRe = /url\(\s*(['"]?)(https?:\/\/[^)'"\s]+)\1\s*\)/g;

  const uniqueUrls = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = urlRe.exec(css)) !== null) uniqueUrls.add(m[2]);

  const cache = new Map<string, string>();
  const failedUrls = new Set<string>();
  await Promise.all(
    Array.from(uniqueUrls).map(async (url) => {
      try {
        const resp = await fetch(url);
        if (!resp.ok) {
          failedUrls.add(url);
          return;
        }
        const buf = await resp.arrayBuffer();
        const mime =
          resp.headers.get("content-type")?.split(";")[0]?.trim() ||
          guessFontMime(url);
        cache.set(url, `data:${mime};base64,${arrayBufferToBase64(buf)}`);
      } catch {
        failedUrls.add(url);
      }
    }),
  );

  // For failed URLs, replace the url(http(s)://...) with url("")
  // so the @font-face declaration is left syntactically valid but
  // doesn't reference an external resource. The caller is expected
  // to drop the entire @font-face block via the failedUrls set,
  // but if it doesn't (e.g., raw CSS path that doesn't structure
  // by block), this fallback at least removes the cross-origin
  // reference.
  const cleaned = css.replace(urlRe, (full, _quote, url) => {
    const data = cache.get(url);
    if (data) return `url(${data})`;
    return 'url("")';
  });
  return { css: cleaned, failedUrls };
}

function guessFontMime(url: string): string {
  const lower = url.toLowerCase();
  if (lower.endsWith(".woff2")) return "font/woff2";
  if (lower.endsWith(".woff")) return "font/woff";
  if (lower.endsWith(".ttf")) return "font/ttf";
  if (lower.endsWith(".otf")) return "font/otf";
  if (lower.endsWith(".eot")) return "application/vnd.ms-fontobject";
  return "application/octet-stream";
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  // String.fromCharCode has a per-call argument cap (~64KB on most
  // engines). woff2 fonts are typically 30-150KB, so we chunk to be
  // safe. btoa accepts a binary string, so we build that incrementally.
  const bytes = new Uint8Array(buf);
  const CHUNK = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, i + CHUNK);
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

// ── Latin-subset filter (v0.25.6) ──────────────────────────────────
//
// Google Fonts emits one @font-face block per `unicode-range` subset:
// latin (U+0000-00FF), latin-ext (U+0100-024F + extras), cyrillic,
// cyrillic-ext, greek, greek-ext, vietnamese, etc. For three font
// families with two weights each, that's 30-60 @font-face blocks
// pointing at 30-60 different woff2 binaries. Inlining all of them
// as base64 produces 1-5MB of CSS, which after XMLSerializer +
// encodeURIComponent yields a 5-15MB SVG data URL. Some browsers
// throw EncodingError on <img>.decode() for data URLs above ~2-4MB.
//
// Reelchain content is English / Hinglish-in-Latin-script — the
// Cyrillic, Vietnamese, and Greek subsets are pure waste. Skipping
// them brings the embed CSS back into sane bounds (typically
// ~200-400KB after base64).
//
// Heuristic:
//   - No unicode-range → font covers all glyphs → keep (rare).
//   - unicode-range mentions any range starting at U+0000-7F or
//     U+0080-00FF or U+0100-024F → Latin / Latin-Ext → keep.
//   - Anything else (cyrillic U+0400-04FF, vietnamese U+0102-0103,
//     greek U+0370-03FF, …) → skip.
//
// If a future content type genuinely needs non-Latin glyphs, the
// piece's font selector should drive that — and the filter would
// need to widen. For now this matches every existing style preset.
function isLatinFontFaceRule(unicodeRange: string | null | undefined): boolean {
  if (!unicodeRange) return true;
  const trimmed = unicodeRange.trim();
  if (trimmed === "" || trimmed === "*") return true;

  // Look for any code point ≤ U+024F mentioned in the range list.
  // Ranges look like `U+0000-00FF`, `U+0131`, `U+0152-0153`, …;
  // we only need to check the FIRST hex of each range — if the
  // start of any range is in [0, 0x024F], it's a Latin-touching
  // subset.
  const tokenRe = /U\+([0-9A-Fa-f]{1,6})(?:-[0-9A-Fa-f]{1,6})?/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(trimmed)) !== null) {
    const start = parseInt(m[1], 16);
    if (Number.isFinite(start) && start <= 0x024f) return true;
  }
  return false;
}

/**
 * Pull the value of a `unicode-range:` declaration out of a raw
 * @font-face block. Used for cross-origin fetched CSS where we
 * have text only, no parsed CSSOM. Returns null if the property
 * isn't declared (the rule covers all code points by default).
 */
function extractUnicodeRange(fontFaceBlock: string): string | null {
  const m = /unicode-range\s*:\s*([^;}]+)[;}]/i.exec(fontFaceBlock);
  return m ? m[1].trim() : null;
}

// ── Clone-walk filter (v0.25.6) ───────────────────────────────────
//
// Passed to html-to-image's `filter` option (see clone-node.js
// line 171: `if (!isRoot && options.filter && !options.filter(node))
// return null;`). Any node we return false for is omitted entirely
// from the cloned subtree, including its descendants.
//
// We skip `.scene:not(.active)` — inactive scenes are opacity:0
// (they'd render invisibly anyway in the export), but their cloned
// `<video>` and `<img>` descendants still get walked by
// `cloneVideoElement` / `embedImageNode`, which can produce
// malformed PNG data URLs in edge cases (0-sized frame capture →
// `'data:,'` → EncodingError on subsequent img.decode()).
//
// We also skip the live `<video id="master">` IF a different scene
// is responsible for rendering it (multi-pane compositions can
// place a clone of the master inside a pane). The outer master
// video at z-index:0 is captured separately via the seek+rasterize
// pipeline and is the source of truth for visible frames.
//
// Net behaviour: only the active scene + its visible children get
// cloned per frame. Smaller tree → faster rasterize → fewer chances
// for embed-images / clone-video to hit edge cases.
/**
 * v0.25.12 — Render the active caption block directly onto the
 * export canvas using ctx.fillText. Used as fallback when the
 * parent-DOM caption-overlay rasterize fails (taint or other) so
 * captions remain visible in the export even if html-to-image
 * can't be trusted.
 *
 * Mirrors the layout decisions of CaptionOverlay.tsx in simplified
 * form — same vertical anchor logic, same max-width percentage,
 * same background-mode card semantics.
 *
 * v0.30 Phase 4 — Bug B.2. Expanded to honour every v0.30
 * CaptionTemplate field so the canvas-fallback path produces
 * visually-equivalent output to the React overlay for all 13
 * presets. Pre-Phase-4 the canvas fallback ignored fontStyle,
 * letterSpacing, dropShadow, emphasisColor, emphasisScale,
 * emphasisDisplay, horizontalAlign, layoutMode, tiltDeg, and
 * activeWord — meaning a tainted export of a piece using
 * `storyteller-serif` would lose the italic Playfair, the red
 * drop shadow, the yellow emphasis colour, the staggered indent,
 * AND the left-align in the encoded MP4 even though the live
 * preview rendered them correctly. Phase 4 closes that gap; the
 * 5 pre-v0.30 presets still render byte-identically when none of
 * the new fields are set.
 *
 * Remaining differences from the React renderer (documented as
 * known limitations in CHANGELOG-v0.30.0-phase4.md):
 *
 *   - System-font fallback. The exported font won't be embedded
 *     (taint mode means we can't trust html-to-image), so the
 *     canvas falls back to the family declaration; if the named
 *     font isn't installed on the rendering machine, browsers
 *     pick the closest sans-serif. Acceptable trade-off vs no
 *     captions at all.
 *   - No per-word reveal animation. Words appear at their
 *     startSec boundary and stay visible (no fade-in, no
 *     typewriter). Per-frame reveal requires per-word opacity
 *     interpolation which canvas can do but at additional
 *     complexity not justified for the fallback path.
 *
 * v0.30 Phase 4c — Two pre-existing gaps closed in this phase:
 *
 *   - dropShadow.blur > 0 — branches to native canvas shadow
 *     (`ctx.shadowBlur` + `ctx.shadowColor`) so soft falloff is
 *     preserved on tainted exports. blur === 0 keeps the
 *     pixel-sharp offset-pass behaviour the storyteller presets
 *     ship with; the branch is necessary because the offset-pass
 *     produces a hard-edged shadow that storyteller's
 *     `text-shadow: 0 6px 0 #d4af37` explicitly wants, which the
 *     native-shadow path with shadowBlur:0 would anti-alias
 *     differently. See the per-line draw loop below for the
 *     branched implementation.
 *   - emphasisStyle: "underline" / "highlight" — paints the
 *     glyph decoration around emphasis pieces (was colour-only
 *     pre-Phase-4c). Render order inside each line is:
 *     drawCaptionBackground → highlight pre-pass → dropShadow
 *     pass → foreground pass → underline post-pass. The two new
 *     passes operate strictly on already-computed piece positions
 *     (cursor walks recomputed for each pass — cheap relative to
 *     the fillText draw cost and keeps the passes independent
 *     so re-ordering is local).
 *
 * v0.30 Phase 4 — exported (was internal). The smoke harness at
 * tests/v30_phase4_canvasFallbackParity.smoke.mjs imports this
 * directly to verify each preset's draw path executes and produces
 * the expected visible decoration ops. Keeping the function
 * internal would force every parity test to re-export it through
 * a `__test__` shim; exporting is the smaller surface change.
 */
export function renderCaptionsToCanvas(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  tSec: number,
  scenesMeta: ReadonlyArray<SceneMetaEntry>,
  inputs: CaptionRenderingInputs,
): void {
  const track = inputs.track;
  if (!track || track.blocks.length === 0) return;
  if (scenesMeta.length === 0) return;

  // Find the active scene by tSec, then the matching caption
  // block by sceneIndex.
  const activeScene =
    scenesMeta.find((s) => tSec >= s.startSec && tSec < s.endSec) ??
    scenesMeta[scenesMeta.length - 1];
  const block = track.blocks.find(
    (b) => b.sceneIndex === activeScene.index,
  );
  if (!block) return;

  // Skip caption rendering for treatments that own the full
  // visible text themselves (caption_card, text_letterbox).
  // Mirrors CaptionOverlay's gating — those treatments don't
  // overlay captions because the scene's text IS the caption.
  if (
    block.treatment === "caption_card" ||
    block.treatment === "text_letterbox"
  ) {
    return;
  }

  // Words visible by tSec — anything whose startSec has been
  // reached. In the React component each word fades in across
  // [startSec, endSec]; canvas fallback just toggles visibility
  // at startSec.
  const visibleWords = block.words.filter((w) => tSec >= w.startSec - 0.01);
  if (visibleWords.length === 0) return;

  // v0.25.26 — Bug #6. Per-scene template resolution. When the
  // caller provides `resolveSceneTemplate`, use it to look up the
  // active block's effective template; otherwise fall back to the
  // piece-level template (pre-v0.25.26 behaviour). Per-scene
  // overrides set in the storyboard now apply to canvas-fallback
  // exports the same way they apply to the React-rendered overlay.
  const tpl = inputs.resolveSceneTemplate
    ? inputs.resolveSceneTemplate(block)
    : inputs.template;

  // Resolve the block's pixel dimensions based on canvas size.
  // Canvas is 1080×1920 logical; iframe stage uses the same logical
  // resolution, so percentages map 1:1 to pixels.
  const blockMaxWidth = clampPx(
    (Math.max(20, Math.min(100, tpl.maxWidthPct)) / 100) * canvasW,
    canvasW * 0.2,
    canvasW,
  );
  const padX = tpl.fullWidth ? 0 : tpl.paddingX;
  const padY = tpl.paddingY;
  const innerWidth = blockMaxWidth - padX * 2;

  // v0.30 Phase 4 — Font setup. fontStyle in the shorthand makes
  // measureText match the rendered glyph advance for italic faces
  // (Playfair Display italic packs ~6% tighter than its upright
  // cut). letterSpacing is applied via ctx.letterSpacing (Chrome
  // 99+ CSSOM string) — older Chromium / Safari silently ignore
  // the assignment, which is the acceptable degradation per
  // CHANGELOG-v0.30.0-phase4.md.
  const fontStyle = tpl.fontStyle ?? "normal";
  const fontWeight = String(tpl.fontWeight);
  const fontSize = `${Math.round(tpl.fontSizePx)}px`;
  const fontFamily = `${quoteFontFamily(tpl.fontFamily)}, system-ui, sans-serif`;
  const baseFontShorthand = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
  ctx.font = baseFontShorthand;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  // Apply letterSpacing through ctx.letterSpacing where supported.
  // The property is not on the standard CanvasRenderingContext2D
  // surface (TS lib.dom omits it), so we cast at the assignment.
  // try/catch is defensive against older browsers throwing on the
  // setter; in practice unsupported engines silently no-op.
  const letterSpacingStr = tpl.letterSpacing ?? "0";
  try {
    (ctx as CanvasRenderingContext2D & {
      letterSpacing?: string;
    }).letterSpacing = letterSpacingStr;
  } catch {
    /* not supported — skip */
  }

  // v0.30 Phase 4 — Per-word emphasis scale. computeWordStyle on
  // the React side multiplies emphasis words' font-size by
  // tpl.emphasisScale (the px multiplies; the GLYPHS render at the
  // larger size). The canvas fallback now does the same — each
  // emphasis WordPiece carries its rendered fontSizePx and is
  // measured/drawn at that size. Non-emphasis words use the base
  // size; if emphasisScale is unset or 1.0, every piece is at base
  // size and behaviour matches the pre-Phase-4 renderer.
  //
  // We also keep startSec/endSec on each piece so the per-line
  // render loop can do the active-word karaoke check without
  // looking back into the original visibleWords array.
  type WordPiece = {
    text: string;
    width: number;
    emphasis: boolean;
    fontSizePx: number;
    startSec: number;
    endSec: number;
  };
  const emphasisScaleClamped = Math.min(
    2.5,
    Math.max(1, tpl.emphasisScale ?? 1),
  );
  const pieces: WordPiece[] = visibleWords.map((w) => {
    const isEmph = !!w.emphasis;
    const wordFontSize = isEmph
      ? tpl.fontSizePx * emphasisScaleClamped
      : tpl.fontSizePx;
    // Re-set ctx.font for measurement at this size so measureText
    // returns the actual rendered advance. Restored to base after
    // the map runs.
    ctx.font = `${fontStyle} ${fontWeight} ${Math.round(wordFontSize)}px ${fontFamily}`;
    let text = w.text;
    if (tpl.textTransform === "uppercase") text = text.toUpperCase();
    return {
      text,
      width: ctx.measureText(text).width,
      emphasis: isEmph,
      fontSizePx: wordFontSize,
      startSec: w.startSec,
      endSec: w.endSec,
    };
  });
  // Restore base font so spaceWidth, line-wrap, and block-dimension
  // calculations below use the body size.
  ctx.font = baseFontShorthand;
  const spaceWidth = ctx.measureText(" ").width;

  // v0.30 Phase 4 — Greedy line wrap with emphasis-block awareness.
  // When tpl.emphasisDisplay === "block", an emphasis piece forces
  // line breaks before AND after itself so it renders alone on its
  // own visual line (mirrors the React side's `display: block;
  // width: 100%` on the emphasis span). For other settings the
  // wrap is the historical greedy-by-width algorithm.
  type Line = WordPiece[];
  const lines: Line[] = [];
  let curLine: Line = [];
  let curLineWidth = 0;
  const emphasisBlock = tpl.emphasisDisplay === "block";
  for (const p of pieces) {
    if (emphasisBlock && p.emphasis) {
      // Flush the current line so the emphasis piece starts its own.
      if (curLine.length > 0) {
        lines.push(curLine);
        curLine = [];
        curLineWidth = 0;
      }
      // The emphasis piece is its own line.
      lines.push([p]);
      // Continue accumulating subsequent non-emphasis pieces on a
      // fresh line below.
      continue;
    }
    const projectedWidth =
      curLine.length === 0 ? p.width : curLineWidth + spaceWidth + p.width;
    if (projectedWidth > innerWidth && curLine.length > 0) {
      lines.push(curLine);
      curLine = [p];
      curLineWidth = p.width;
    } else {
      curLine.push(p);
      curLineWidth = projectedWidth;
    }
  }
  if (curLine.length > 0) lines.push(curLine);
  if (lines.length === 0) return;

  // v0.30 Phase 4b — Per-line vertical metrics.
  //
  // The pre-Phase-4b code computed ONE scalar lineHeight from the
  // base font size:
  //
  //   const lineHeight = tpl.lineHeight * tpl.fontSizePx;
  //   const innerHeight = lines.length * lineHeight;
  //
  // and then placed each baseline at uniform `lineIdx * lineHeight`
  // intervals. When a line contains an emphasis-scaled word (e.g.
  // emphasisScale 1.4 → "CHARGES" at 1.4× the body size), the line
  // box was still given only `tpl.lineHeight × baseFontSize` of
  // vertical room. The scaled word's glyphs were taller than the
  // line box and crashed into the line ABOVE or BELOW, producing
  // the overlap Prem reported in v0.30 Phase 4a:
  //
  //   "USSE ACHHA ETFS LO IS" / "MAKING CHARGES NAHI"
  //                            ^^^^^^^^^^^^^^^^^^^^
  //   ← scaled CHARGES overflowed up into the line above
  //
  // CSS-side preview was always fine because CSS line-boxes auto-
  // grow to contain the tallest inline element on each line. The
  // canvas has no equivalent auto-grow — we must compute per-line
  // heights explicitly.
  //
  // Fix: derive lineMaxFontSizes (the max piece.fontSizePx in each
  // line) and lineHeights[i] = tpl.lineHeight × lineMaxFontSizes[i].
  // Total innerHeight is the sum, not the product. The render loop
  // tracks a cumulativeTop and positions each line's baseline using
  // that line's OWN max font size for the ascent.
  //
  // Backwards compat: when no piece is emphasis-scaled (every
  // pre-v0.30 preset and any v0.30 preset with emphasisScale === 1),
  // every line's max font size == tpl.fontSizePx, so lineHeights[i]
  // == lineHeight (the old scalar) for every i, and the total
  // innerHeight matches the old `lines.length * lineHeight` exactly.
  // The 5 pre-v0.30 presets render byte-identically.
  const lineMaxFontSizes = lines.map((line) =>
    line.reduce((max, p) => Math.max(max, p.fontSizePx), 0),
  );
  const lineHeights = lineMaxFontSizes.map(
    (maxFont) => tpl.lineHeight * maxFont,
  );
  // Reduce, not multiply — per-line heights vary when emphasisScale
  // pushes a piece above the base size.
  const innerHeight = lineHeights.reduce((sum, h) => sum + h, 0);
  const blockHeight = innerHeight + padY * 2;
  // Use fullWidth-aware block width: render with the full visual
  // width when fullWidth is set; otherwise shrink-to-fit to the
  // longest line plus padding.
  let blockWidth: number;
  if (tpl.fullWidth) {
    blockWidth = blockMaxWidth;
  } else {
    let longestLineWidth = 0;
    for (const line of lines) {
      let lw = 0;
      for (let i = 0; i < line.length; i++) {
        if (i > 0) lw += spaceWidth;
        lw += line[i].width;
      }
      if (lw > longestLineWidth) longestLineWidth = lw;
    }
    blockWidth = Math.min(blockMaxWidth, longestLineWidth + padX * 2);
  }

  // Vertical anchor → top of block (in canvas pixels).
  // v0.25.28 — Phase 4 #6 parity. When the active scene's composition
  // is `split_horizontal` AND the template anchor is lower or
  // lower-third, snap to 48 with bottom-edge anchoring. Mirrors
  // CaptionOverlay's React-side snap so canvas-fallback exports
  // produce the same caption position as live preview. The snap
  // requires `activeScene.composition` to be populated by the caller;
  // pre-v0.25.28 callers (deprecated shim) supply scenesMeta without
  // composition and fall through to the original anchor math.
  const snapForSplitHorizontal =
    activeScene.composition === "split_horizontal" &&
    (tpl.verticalAnchor === "lower" || tpl.verticalAnchor === "lower-third");
  const baseTopPct = (() => {
    if (snapForSplitHorizontal) return 48;
    switch (tpl.verticalAnchor) {
      case "top": return 8;
      case "middle": return 50;
      case "lower-third": return 64;
      case "lower": return 78;
      case "bottom": return 95;
      default: return 78;
    }
  })();
  const offset = Math.max(-10, Math.min(10, tpl.verticalOffsetPct));
  const topPct = Math.max(0, Math.min(100, baseTopPct + offset));
  let blockTop = (topPct / 100) * canvasH;
  // Mirror React's verticalAnchor transforms.
  if (snapForSplitHorizontal) {
    blockTop -= blockHeight; // bottom-edge anchored at 48% of canvas
  } else if (tpl.verticalAnchor === "middle") {
    blockTop -= blockHeight / 2;
  } else if (tpl.verticalAnchor === "bottom") {
    blockTop -= blockHeight; // bottom edge anchored at topPct
  }

  // Horizontal: centered at canvasW / 2.
  const blockLeft = (canvasW - blockWidth) / 2;

  // v0.30 Phase 4 — Tilt rotation. Applied at the BLOCK level
  // (background + text together) so the card and its contents
  // share the same transform. Clamped to ±5° to match the React
  // side's computeCardStyle. ctx.save / ctx.restore brackets the
  // entire block draw; the rotation is centred on the block's
  // midpoint so a tilt doesn't shift the card off its anchor.
  const tiltDeg = Math.min(5, Math.max(-5, tpl.tiltDeg ?? 0));
  const tiltRad = (tiltDeg * Math.PI) / 180;
  const tiltActive = tiltDeg !== 0;
  if (tiltActive) {
    ctx.save();
    const cx = blockLeft + blockWidth / 2;
    const cy = blockTop + blockHeight / 2;
    ctx.translate(cx, cy);
    ctx.rotate(tiltRad);
    ctx.translate(-cx, -cy);
  }

  // Background card.
  drawCaptionBackground(ctx, tpl, inputs, blockLeft, blockTop, blockWidth, blockHeight);

  // Text color.
  const textColor = computeCaptionTextColor(tpl, inputs.themeCaptionText);
  ctx.fillStyle = textColor;

  // v0.30 Phase 4 — Emphasis colour resolution. The React side
  // resolves `tpl.emphasisColor ?? themeAccent` in EmphasisLayer and
  // again at the color-swap recolor call site; the canvas fallback
  // now does the same. Falls back to themeAccent when the template
  // doesn't specify (preserving pre-v0.30 behaviour for the 5
  // historical presets, none of which set emphasisColor).
  const emphasisColor = tpl.emphasisColor ?? inputs.themeAccent;
  // v0.30 Phase 4c — resolve emphasisStyle once for the per-line
  // loop. Default to "none" so older templates without the field
  // don't pick up unexpected decoration passes.
  const emphasisStyle: "underline" | "highlight" | "color-swap" | "none" =
    tpl.emphasisStyle ?? "none";

  // Outline mode renders a stroke around each glyph for legibility
  // on busy backgrounds. dropShadow takes precedence over the
  // outlined-mode stroke (React side: computeCardStyle picks
  // dropShadow when both are present).
  const isOutlined =
    tpl.backgroundMode === "outlined" && !tpl.dropShadow;
  if (isOutlined) {
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = Math.max(2, Math.round(tpl.fontSizePx / 12));
    ctx.lineJoin = "round";
  }

  // v0.30 Phase 4 — activeWord karaoke config resolution. Reused
  // across the per-line render loop. boxColor: null on the
  // CaptionTemplate falls back to themeAccent (mirrors React side).
  const aw = tpl.activeWord;
  const awOn = !!aw?.highlight;
  const awBoxColor = aw?.boxColor ?? inputs.themeAccent;
  const awTextColor = aw?.textColor ?? "#0a0a0a";
  const awScale = aw?.scale ?? 1;

  // Draw each line. fillText baseline=alphabetic; baseline placed
  // at lineTop + lineMaxFont × ascentRatio (rough ascent ratio for
  // most sans-serif fonts).
  //
  // v0.30 Phase 4b — `cumulativeTop` walks down the block as we
  // render. Pre-Phase-4b this was `lineIdx * lineHeight` (uniform
  // spacing assuming every line is the same height). With emphasis
  // scaling that spacing was too tight on lines containing a scaled
  // word — the scaled word's ascent extended above the previous
  // line's descent. The fix uses cumulative summed per-line heights
  // and an ascent computed from the line's OWN max font size so a
  // line carrying a 1.4×-scaled word gets 1.4× the line-height (and
  // 1.4× the ascent from its top edge to the baseline).
  const ascentRatio = 0.82;
  let cumulativeTop = blockTop + padY;
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const lineMaxFont = lineMaxFontSizes[lineIdx];
    const thisLineHeight = lineHeights[lineIdx];

    // Per-line width: include space between pieces using the base
    // spaceWidth. Emphasis pieces are at scaled fontSize but the
    // inter-word gap is still body-size — matches the React render
    // where `margin: 0 0.18em` is relative to the parent font-size
    // (the body size), not the emphasis word's own size.
    let lineWidth = 0;
    for (let j = 0; j < line.length; j++) {
      if (j > 0) lineWidth += spaceWidth;
      lineWidth += line[j].width;
    }

    // v0.30 Phase 4 — Horizontal alignment. layoutMode:"left-align"
    // forces textAlign:left regardless of horizontalAlign; otherwise
    // honour horizontalAlign with a center default. Matches
    // computeCardStyle's React-side resolution exactly.
    const align: "left" | "center" | "right" =
      tpl.layoutMode === "left-align"
        ? "left"
        : (tpl.horizontalAlign ?? "center");
    let lineLeft: number;
    if (align === "left") {
      lineLeft = blockLeft + padX;
    } else if (align === "right") {
      lineLeft = blockLeft + blockWidth - padX - lineWidth;
    } else {
      lineLeft = blockLeft + (blockWidth - lineWidth) / 2;
    }

    // v0.30 Phase 4 — Staggered layout indent. Mirrors React side
    // (CaptionOverlay's staggered branch): each visual line indents
    // by `8 * (lineIndex % 4)` px. Only fires when layoutMode is
    // explicitly "staggered"; for centered / left-align the offset
    // stays 0 and lineLeft pins the start of the line.
    let staggerOffset = 0;
    if (tpl.layoutMode === "staggered") {
      staggerOffset = 8 * (lineIdx % 4);
    }
    const lineLeftWithStagger = lineLeft + staggerOffset;

    // v0.30 Phase 4b — Baseline placement uses cumulativeTop (sum
    // of prior per-line heights) + this line's OWN max-font ascent.
    // Pre-Phase-4b this read `blockTop + padY + lineIdx * lineHeight
    // + tpl.fontSizePx * ascentRatio` — uniform spacing keyed off
    // the base font size — which crashed scaled words into the line
    // above. Smaller pieces on the same line still drop down within
    // the line box naturally (baseline-aligned, the canvas default
    // textBaseline: "alphabetic"), so the smaller body words appear
    // at the bottom of the line with the scaled emphasis word
    // dominating its vertical span.
    const lineBaseline = cumulativeTop + lineMaxFont * ascentRatio;

    // v0.30 Phase 4c — Emphasis highlight pre-pass. Drawn BEFORE
    // the shadow / foreground passes so the rect sits BEHIND the
    // glyphs rather than covering them. Only fires for
    // emphasisStyle === "highlight" on lines that actually carry
    // emphasis pieces. fillRect (square corners) is the canvas
    // approximation of CSS border-radius — the spec's preferred
    // form for stub-ctx-friendly op recording; the visual
    // fidelity loss vs the React side's rounded background is
    // acceptable for the fallback path. Padding ratios mirror
    // the spec: 0.15 × fontSize horizontal, 0.05 × fontSize
    // vertical.
    if (emphasisStyle === "highlight" && line.some((p) => p.emphasis)) {
      ctx.save();
      ctx.fillStyle = emphasisColor;
      let cursorX = lineLeftWithStagger;
      for (let j = 0; j < line.length; j++) {
        if (j > 0) cursorX += spaceWidth;
        const piece = line[j];
        if (piece.emphasis) {
          const padBoxX = piece.fontSizePx * 0.15;
          const padBoxY = piece.fontSizePx * 0.05;
          const rectX = cursorX - padBoxX;
          const rectY =
            lineBaseline - piece.fontSizePx * ascentRatio - padBoxY;
          const rectW = piece.width + padBoxX * 2;
          const rectH = piece.fontSizePx + padBoxY * 2;
          ctx.fillRect(rectX, rectY, rectW, rectH);
        }
        cursorX += piece.width;
      }
      ctx.restore();
    }

    // v0.30 Phase 4c — Drop shadow pass, branched on blur:
    //
    //   blur === 0 (or missing): pixel-sharp offset-pass — same as
    //     pre-Phase-4c. Draws each piece in dropShadow.color at
    //     (cursorX + offsetX, lineBaseline + offsetY). Storyteller
    //     presets ship with blur: 0 and this path is byte-identical
    //     for them.
    //
    //   blur > 0: native canvas shadow. Sets shadowColor / shadowBlur
    //     / shadowOffsetX / shadowOffsetY then fillTexts each piece
    //     in the foreground textColor — canvas paints the soft
    //     shadow underneath the glyph in one call. The foreground
    //     pass below re-paints the same glyphs without shadow on
    //     top (giving emphasis pieces their emphasisColor); the
    //     shadow from this pass remains visible underneath the
    //     foreground glyph.
    //
    // The native-shadow path can't apply per-character offsets the
    // way the offset-pass can — shadowOffsetX/Y is constant across
    // one draw call. That's intentional: with blur > 0 the soft
    // falloff masks per-character precision anyway, and trying to
    // restore per-character control would force per-character
    // ctx.save/restore cycles which defeats the purpose of using
    // native shadow.
    if (tpl.dropShadow) {
      const blur = tpl.dropShadow.blur ?? 0;
      if (blur > 0) {
        ctx.save();
        ctx.shadowColor = tpl.dropShadow.color;
        ctx.shadowBlur = blur;
        ctx.shadowOffsetX = tpl.dropShadow.offsetX;
        ctx.shadowOffsetY = tpl.dropShadow.offsetY;
        // Paint the text in the foreground colour so canvas
        // attaches a shadow to each glyph's opaque pixels. The
        // foreground pass below repaints in emphasisColor for
        // emphasis pieces; the SHADOW from this pass survives
        // because it's drawn at the offset, not under the glyph.
        ctx.fillStyle = textColor;
        let cursorX = lineLeftWithStagger;
        for (let j = 0; j < line.length; j++) {
          if (j > 0) cursorX += spaceWidth;
          const piece = line[j];
          ctx.font = `${fontStyle} ${fontWeight} ${Math.round(piece.fontSizePx)}px ${fontFamily}`;
          ctx.fillText(piece.text, cursorX, lineBaseline);
          cursorX += piece.width;
        }
        ctx.restore();
      } else {
        // Offset-pass (blur === 0) — pixel-sharp shadow. Identical
        // behaviour to v0.30 Phase 4 / 4a / 4b.
        ctx.save();
        ctx.fillStyle = tpl.dropShadow.color;
        let cursorX = lineLeftWithStagger;
        for (let j = 0; j < line.length; j++) {
          if (j > 0) cursorX += spaceWidth;
          const piece = line[j];
          ctx.font = `${fontStyle} ${fontWeight} ${Math.round(piece.fontSizePx)}px ${fontFamily}`;
          const shadowX = cursorX + tpl.dropShadow.offsetX;
          const shadowY = lineBaseline + tpl.dropShadow.offsetY;
          ctx.fillText(piece.text, shadowX, shadowY);
          cursorX += piece.width;
        }
        ctx.restore();
      }
    }

    // Main fill pass.
    let cursorX = lineLeftWithStagger;
    for (let j = 0; j < line.length; j++) {
      if (j > 0) cursorX += spaceWidth;
      const piece = line[j];
      // Per-piece font so emphasis-scaled words render at the
      // bigger size matching their measured width.
      ctx.font = `${fontStyle} ${fontWeight} ${Math.round(piece.fontSizePx)}px ${fontFamily}`;

      const isActiveWord =
        awOn && tSec >= piece.startSec && tSec <= piece.endSec;

      if (isActiveWord) {
        // v0.30 Phase 4 — Karaoke active-word box. Draws a filled
        // box behind the piece in the resolved box colour, then
        // overprints the piece's text in awTextColor. When
        // activeWord.scale !== 1, the box+text together are
        // scaled about the piece's vertical midpoint — matches
        // the React side's `transform: scale()` on the inner span.
        const padBox = piece.fontSizePx * 0.1;
        const boxW = piece.width + padBox * 2;
        const boxH = piece.fontSizePx * 1.2;
        ctx.save();
        if (awScale !== 1) {
          const cxw = cursorX + piece.width / 2;
          const cyw = lineBaseline - piece.fontSizePx * 0.3;
          ctx.translate(cxw, cyw);
          ctx.scale(awScale, awScale);
          ctx.translate(-cxw, -cyw);
        }
        ctx.fillStyle = awBoxColor;
        ctx.fillRect(
          cursorX - padBox,
          lineBaseline - piece.fontSizePx * 0.9,
          boxW,
          boxH,
        );
        ctx.fillStyle = awTextColor;
        ctx.fillText(piece.text, cursorX, lineBaseline);
        ctx.restore();
      } else {
        if (isOutlined) {
          ctx.strokeText(piece.text, cursorX, lineBaseline);
        }
        const drawColor = piece.emphasis ? emphasisColor : textColor;
        ctx.fillStyle = drawColor;
        ctx.fillText(piece.text, cursorX, lineBaseline);
      }

      cursorX += piece.width;
    }
    // Reset to base color in case emphasis ran last.
    ctx.fillStyle = textColor;

    // v0.30 Phase 4c — Emphasis underline post-pass. Drawn AFTER
    // the foreground so the bar sits in front of the glyph descent
    // area (matching the React EmphasisLayer's
    // `border-bottom`-style underline). Bar thickness is keyed off
    // the BASE fontSizePx (not the emphasis-scaled per-piece size)
    // so the line stays a consistent thickness across pieces and
    // across lines — matches the React side's CSS where the
    // text-decoration thickness inherits from the parent line.
    // Position: just below the baseline at piece.fontSizePx × 0.05
    // — sits in the descender region without crashing into the
    // bottom of x-height glyphs.
    if (emphasisStyle === "underline" && line.some((p) => p.emphasis)) {
      ctx.save();
      ctx.fillStyle = emphasisColor;
      const underlineH = Math.max(2, Math.round(tpl.fontSizePx * 0.06));
      let cursorX = lineLeftWithStagger;
      for (let j = 0; j < line.length; j++) {
        if (j > 0) cursorX += spaceWidth;
        const piece = line[j];
        if (piece.emphasis) {
          const underlineY = lineBaseline + piece.fontSizePx * 0.05;
          ctx.fillRect(cursorX, underlineY, piece.width, underlineH);
        }
        cursorX += piece.width;
      }
      ctx.restore();
    }

    // v0.30 Phase 4b — Walk down by this line's height (per-line,
    // not the old uniform scalar). Critical for emphasis-scaled
    // lines: a 1.4× emphasis word makes thisLineHeight 1.4×
    // tpl.lineHeight × tpl.fontSizePx, so the NEXT line's
    // baseline lands 1.4× further down than it did pre-Phase-4b.
    cumulativeTop += thisLineHeight;
  }

  if (tiltActive) {
    ctx.restore();
  }

  // Restore base font for any downstream caller that reuses ctx.
  ctx.font = baseFontShorthand;
}

/**
 * v0.25.12 — Draw the caption block's background card per the
 * template's backgroundMode. Mirrors CaptionOverlay's
 * `computeBackground` switch.
 */
function drawCaptionBackground(
  ctx: CanvasRenderingContext2D,
  tpl: CaptionRenderingInputs["template"],
  inputs: CaptionRenderingInputs,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  if (tpl.backgroundMode === "transparent" || tpl.backgroundMode === "outlined") {
    return;
  }
  // After the early return, only "solid", "ink-blur", and "framed"
  // (v0.30 Phase 3) reach here — all three render as cards. solid +
  // ink-blur use rounded corners (matches React's CaptionOverlay
  // borderRadius:4). framed uses a sharper look — the React side
  // also paints the framed card without a rounded radius, since
  // the sticker aesthetic depends on the corners reading as a hard
  // cut.
  const radius = 4;
  if (tpl.backgroundMode === "solid") {
    ctx.fillStyle = inputs.themeCaptionBg;
    if (radius > 0) {
      drawRoundedRect(ctx, x, y, w, h, radius);
      ctx.fill();
    } else {
      ctx.fillRect(x, y, w, h);
    }
    return;
  }
  // ── v0.30 (Phase 3) — framed mode ────────────────────────────────
  //
  // Bone fill + 2px ink outer border + 1px gold inset rule. Matches
  // CaptionOverlay's computeBackground for the "framed" case (see
  // /apps/web/src/components/ui/CaptionOverlay.tsx — same color
  // values, same layering order). The themeAccent for the inset
  // rule comes from inputs.themeAccent — already threaded by the
  // caption-rendering caller, no new parameter needed.
  //
  // Stroke positioning: canvas strokeRect centres the stroke on the
  // path, so a 2px stroke around the [x,y,w,h] rect extends 1px
  // outside the fill region. To keep the visual rect exactly
  // matching the React overlay (where border is `border: 2px solid`
  // which lives INSIDE the box-sizing:border-box), we draw the
  // stroke 1px inset from the fill — its outer edge lands on the
  // fill's edge.
  //
  // The 1px gold inset sits 1px inside the 2px ink border, drawn
  // FIRST so the ink stroke painted afterward sits on top in any
  // overlap region. Layer order: bone fill → gold 1px stroke →
  // ink 2px stroke.
  //
  // Known caveat (carried over from CaptionOverlay Phase 2): at
  // extreme tilt angles (close to ±5°) the 1px gold rule can show
  // sub-pixel aliasing. The canvas fallback path is only taken
  // when taint forces it (rare), so the artifact is correspondingly
  // rare; the 2px ink border carries the look without the inner
  // rule. Phase 4+ could swap to an SVG border for crispness.
  if (tpl.backgroundMode === "framed") {
    // Bone fill — no rounded corners, matches the React side's
    // sticker aesthetic (the box-shadow inset gold rule is also
    // unrounded over there because the border-radius is 0).
    ctx.fillStyle = "#fff8e7";
    ctx.fillRect(x, y, w, h);

    // 1px gold inset rule, drawn FIRST. The stroke is centred on
    // its path, so a path inset by 1.5px from the fill rect puts
    // the stroke's outer edge 1px in from the fill rect's edge —
    // exactly where the React overlay's `boxShadow: inset 0 0 0
    // 1px ${themeAccent}` paints.
    const themeAccent = inputs.themeAccent || "#D4AF37";
    ctx.strokeStyle = themeAccent;
    ctx.lineWidth = 1;
    // Path coords use the standard +0.5 offset so the 1px stroke
    // lands on whole pixels (sharper at integer canvas scales).
    ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);

    // 2px ink outer border, drawn AFTER the gold so the ink wins
    // in any sub-pixel overlap. Inset by 1px from the fill rect so
    // the 2px-wide stroke (centred on the path) lands with its
    // outer edge on the fill rect's edge.
    ctx.strokeStyle = "#0a0a0a";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
    return;
  }
  if (tpl.backgroundMode === "ink-blur") {
    // v0.25.30 — Phase 4 #5. Honest ink-blur rendering.
    //
    // ink-blur in CaptionOverlay uses `backdrop-filter: blur(8px)`
    // over `background: rgba(0,0,0,0.7)`. backdrop-filter is
    // poorly supported in SVG-foreignObject rasterization (the
    // path html-to-image takes for non-canvas frames) AND can't
    // be replicated in 2D canvas at all — there's no API to read
    // the underlying pixels through a blur kernel during
    // composition, only to read them back via getImageData (which
    // breaks the stage-canvas reference flow this fallback is
    // explicitly designed for).
    //
    // Pre-v0.25.30 the canvas fallback substituted a flat
    // `rgba(0,0,0,0.7)` fill — too solid, with no visual cue
    // that the original intent was a blurred panel. The user
    // reviewed the export and saw "a solid dark gray rectangle
    // with no visible blur of the master video underneath."
    //
    // The honest approximation: lower the base alpha from 0.7 to
    // 0.55 and overlay a subtle vertical gradient (lighter at
    // the top, slightly darker at the bottom) that suggests the
    // depth-of-field falloff a real blur would produce. The
    // master video shows through more visibly than before, the
    // gradient adds enough variation to read as "deliberate
    // visual treatment" rather than "flat sticker." Still falls
    // short of a true blur (canvas can't do it), but reads
    // closer to the design intent than an opaque rectangle.
    //
    // The lift to a brand of "ink-blur" remains accurate-ish:
    // preview blurs honestly via backdrop-filter; export
    // approximates with reduced alpha + gradient. Both
    // legitimately darken the background and keep the caption
    // text legible — the load-bearing job of the mode. The
    // option was NOT renamed to "Solid Dark" (the brief's path
    // 3) because the preview path IS a real blur in browsers
    // that support backdrop-filter, and renaming would mislead
    // users who only see the preview.
    if (radius > 0) {
      drawRoundedRect(ctx, x, y, w, h, radius);
    } else {
      // Set up a manual rect path so subsequent fills use the
      // same geometry as the rounded-rect branch.
      ctx.beginPath();
      ctx.rect(x, y, w, h);
    }
    // Layer 1: base translucent ink fill, 0.55 alpha (down from
    // 0.7) so master video shows through more visibly.
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.fill();
    // Layer 2: subtle vertical gradient overlay. Top of the
    // caption block is slightly lighter (0.05 alpha), bottom is
    // slightly darker (0.15 alpha). Keeps the dark colour pooled
    // toward the bottom edge, which suggests a vignette-style
    // depth treatment without competing with the caption text's
    // own contrast against the fill.
    const gradient = ctx.createLinearGradient(x, y, x, y + h);
    gradient.addColorStop(0, "rgba(0, 0, 0, 0.05)");
    gradient.addColorStop(1, "rgba(0, 0, 0, 0.15)");
    ctx.fillStyle = gradient;
    if (radius > 0) {
      // Path was consumed by the previous fill; redraw for the
      // gradient overlay so it stays clipped to the rounded
      // rectangle shape.
      drawRoundedRect(ctx, x, y, w, h, radius);
      ctx.fill();
    } else {
      ctx.fillRect(x, y, w, h);
    }
    return;
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function computeCaptionTextColor(
  tpl: CaptionRenderingInputs["template"],
  themeCaptionText: string,
): string {
  // v0.30 Phase 4a — explicit textColor wins over both the
  // ink-blur legibility default and the theme. Mirrors the React
  // side's computeTextColor in CaptionOverlay.tsx exactly so
  // primary export (html-to-image of the React overlay) and
  // canvas-fallback both pick the same colour. When textColor is
  // unset, the pre-Phase-4a behaviour applies: ink-blur returns
  // #ffffff, every other mode returns themeCaptionText (or
  // #ffffff if the theme didn't supply one).
  if (tpl.textColor) return tpl.textColor;
  // ink-blur: dark card, light text
  if (tpl.backgroundMode === "ink-blur") return "#ffffff";
  // outlined: text contrasts with stroke; use theme text or white
  if (tpl.backgroundMode === "outlined") return themeCaptionText || "#ffffff";
  // solid / transparent: theme text
  return themeCaptionText || "#ffffff";
}

function quoteFontFamily(family: string): string {
  // Quote multi-word family names so they parse correctly in
  // canvas font strings. "Bebas Neue" → '"Bebas Neue"'. Already-
  // quoted families are passed through.
  const trimmed = family.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed;
  }
  if (/\s/.test(trimmed)) {
    return `"${trimmed}"`;
  }
  return trimmed;
}

function clampPx(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}


/**
 * v0.25.10 — Draw all visible <video> elements within the stage
 * directly onto the export canvas, before the html-to-image
 * rasterize.
 *
 * Why this exists: html-to-image's `cloneVideoElement` does
 * `drawImage(video, intermediateCanvas)` then
 * `intermediateCanvas.toDataURL()`. The video lives in
 * `iframe.contentDocument` (master video and pane videos both),
 * the intermediate canvas in the parent doc. Cross-document
 * `drawImage` of videos can taint the intermediate canvas in
 * Chrome even when origins match — particularly with srcdoc
 * iframes whose origin is technically `about:srcdoc` despite the
 * `allow-same-origin` sandbox.
 *
 * The fix here: filter <video> out of the clone walk
 * (exportCloneFilter rule 2), then drawImage each video DIRECTLY
 * onto the export canvas. Direct drawImage from a same-origin
 * blob URL video onto a same-origin canvas in the parent doc
 * has well-defined non-tainting behaviour.
 *
 * Compositing model:
 *   1. Black bg fill (handled by caller before this function)
 *   2. drawVideosDirect: paint videos at their stage-relative
 *      positions (this function)
 *   3. Stage rasterize with transparent bg: panes containing
 *      videos render with no underlying media (since we filtered
 *      videos out), which becomes transparent — videos painted
 *      in step 2 show through.
 *   4. Caption overlay rasterize on top.
 *
 * For each video we honour `object-fit: cover` (the default for
 * `.pane-media` in baseStyles), centering crop. Other object-fit
 * values render as 'fill' (stretch) for now — visual fidelity
 * may differ slightly from live preview for those cases. None of
 * the current Reelchain CSS uses non-cover object-fit on videos,
 * but this is documented as a known limitation.
 */
/**
 * v0.25.14 — Drive pane-video currentTime per export frame.
 *
 * Why this exists: the export's setup phase calls `masterVideo.pause()`
 * (so it can drive `currentTime` manually without seek-noise audio).
 * v0.25.11's bakePlayerScript wires `master.pause` →
 * `syncAllPaneVideosToMasterState`, which pauses every `.pane-media`
 * <video> in the iframe so live-preview Pause stops every visible
 * video. Combined effect during export: pane videos sit paused at
 * currentTime≈0 for the entire export run, and `drawVideosDirect`
 * captures that same static frame for all 1200 export frames — pane
 * videos appear as a frozen first-frame thumbnail instead of playing
 * through their content. The user reported this as "stock video shows
 * only start as static, not playing" in v0.25.13.
 *
 * The fix is to seek each visible pane video to the right currentTime
 * BEFORE the drawImage call, mirroring live-preview semantics:
 *
 *   - master clones (pane.src === master.src) track master.currentTime
 *     so a master_video pane shows the same frame as the master video.
 *   - ai_video / stock_video panes play forward from scene start,
 *     looping if shorter than the scene. Computed as
 *     `(tSec - scene.startSec) mod pane.duration` to match the live-
 *     preview behavior of resetting to 0 on scene activation and
 *     letting the natural `loop` attribute wrap.
 *
 * Only seeks panes in the active scene — inactive scenes are filtered
 * out of `drawVideosDirect` anyway, so there's no point spending time
 * on them. Seeks run in parallel via `Promise.all` so the per-frame
 * overhead is dominated by the slowest seek, not their sum.
 *
 * Tolerant of missing/loading metadata: if `v.duration` isn't a
 * finite number yet (very short or very fresh pane), the seek is
 * skipped — drawImage will render whatever frame the video currently
 * has, same as v0.25.13 behavior. Same for `v.src === ""` (orphan).
 *
 * Tolerant of seek failures: each seek's promise is `.catch`'d
 * individually so one bad pane doesn't block the rest. Worst case
 * for a single failure is the pane stays at its previous time for
 * one frame.
 */
async function syncPaneVideoTimesForFrame(
  stage: HTMLElement,
  tSec: number,
  scenesMeta: ReadonlyArray<SceneMetaEntry>,
  masterVideo: HTMLVideoElement,
): Promise<void> {
  // Find the active scene at tSec. Inclusive on startSec, exclusive
  // on endSec — matches the bakePlayerScript and findActiveSceneIndex
  // semantics. If tSec is past the last scene's endSec (rounding at
  // export tail), treat as the final scene.
  const activeScene =
    scenesMeta.find((s) => tSec >= s.startSec && tSec < s.endSec) ??
    scenesMeta[scenesMeta.length - 1];
  if (!activeScene) return;

  const activePaneVideos = stage.querySelectorAll<HTMLVideoElement>(
    `.scene-${activeScene.index} video.pane-media`,
  );
  if (activePaneVideos.length === 0) return;

  const masterSrc = masterVideo.src || masterVideo.currentSrc || "";
  const seekJobs: Promise<void>[] = [];

  for (const pane of activePaneVideos) {
    const paneSrc = pane.src || pane.currentSrc || "";

    let target: number;
    if (masterSrc !== "" && paneSrc === masterSrc) {
      // Master clone — track master's currentTime exactly. Master
      // was just seeked by the export loop's step (a) above.
      target = masterVideo.currentTime;
    } else {
      // Independent ai_video / stock_video — play forward from scene
      // start, looping. Use the natural duration if available;
      // otherwise leave at 0 (matches live-preview's
      // syncScenePaneVideosOnTransition reset behavior).
      const dur = pane.duration;
      if (!Number.isFinite(dur) || dur <= 0) {
        // Unknown duration — best effort. Seek to scene-relative
        // time and let the browser clamp.
        target = Math.max(0, tSec - activeScene.startSec);
      } else {
        const sceneRel = Math.max(0, tSec - activeScene.startSec);
        target = sceneRel % dur;
      }
    }

    // Skip work if already close enough — avoids piling up seek
    // events on adjacent frames where the video is in the right
    // place. 1ms threshold matches seekAndWait's internal short-
    // circuit.
    if (Math.abs(pane.currentTime - target) < 0.001) continue;

    seekJobs.push(
      seekAndWait(pane, target).catch((err) => {
        // Don't fail the whole frame on one bad pane. The frame
        // will render with whatever currentTime the pane is at,
        // same as if v0.25.14 didn't exist.
        // eslint-disable-next-line no-console
        console.warn(
          `[deterministicExport] pane-video seek failed at tSec=${tSec.toFixed(3)} target=${target.toFixed(3)}; rendering with previous frame`,
          err,
        );
      }),
    );
  }

  if (seekJobs.length > 0) {
    await Promise.all(seekJobs);
  }
}


/**
 * v0.25.25 — Phase 3c #6. Optional counters surface for the
 * decoder-skip diagnostic. Pre-Phase-3c the function returned void;
 * the new optional `counters` param lets the frame loop accumulate
 * seen/skipped totals without changing any callers that pass no
 * counters arg. Skip reasons (no dimensions, inactive scene, full
 * transparency) are all counted as "skipped" — the diagnostic logs
 * the ratio so a future regression that re-introduces a redundant
 * decode path stands out as a sudden 0% skip rate.
 */
interface DirectDrawCounters {
  seen: number;
  skipped: number;
}

function drawVideosDirect(
  ctx: CanvasRenderingContext2D,
  stage: HTMLElement,
  canvasW: number,
  canvasH: number,
  counters?: DirectDrawCounters,
): void {
  const stageRect = stage.getBoundingClientRect();
  if (stageRect.width <= 0 || stageRect.height <= 0) return;

  // Scale from stage's coordinate system to canvas dimensions.
  // For a properly-sized iframe (1080×1920) and matching canvas,
  // these are 1.0. If the iframe was somehow sized differently
  // (covered by the v0.25.7 contract check), we still scale to
  // map correctly.
  const scaleX = canvasW / stageRect.width;
  const scaleY = canvasH / stageRect.height;

  // Walk all videos. DOM order corresponds to z-order in our
  // composition: master video appears first (z-index:0,
  // background), scene videos come after (z-index:1+, foreground).
  // Drawing in DOM order respects z-stack.
  const videos = stage.querySelectorAll<HTMLVideoElement>("video");
  for (const video of videos) {
    if (counters) counters.seen++;
    // Skip videos that aren't ready: no dimensions, no current
    // source, etc. drawImage on these is a no-op or throws.
    if (!video.videoWidth || !video.videoHeight) {
      if (counters) counters.skipped++;
      continue;
    }

    // Skip videos in inactive scenes — they shouldn't render
    // anyway (scene CSS hides them via opacity:0). Walking up
    // to find the containing .scene tells us if it's active.
    if (!isInActiveScene(video)) {
      if (counters) counters.skipped++;
      continue;
    }

    const rect = video.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      if (counters) counters.skipped++;
      continue;
    }

    const dx = (rect.left - stageRect.left) * scaleX;
    const dy = (rect.top - stageRect.top) * scaleY;
    const dw = rect.width * scaleX;
    const dh = rect.height * scaleY;

    // Read computed object-fit + object-position to honour the
    // CSS framing.
    // v0.25.19 — object-position now flows through to the cover
    // branch of drawVideoWithObjectFit. Pre-fix the call only
    // passed object-fit and the helper hardcoded 50%/50%, which
    // ignored the smart split-pane bias (50% 25%) and any explicit
    // fitFocus on a master_video pane. Reading the value here and
    // threading it through is enough — the helper handles every
    // canonical computed-style format browsers return.
    const computed = video.ownerDocument?.defaultView?.getComputedStyle(video);
    const objectFit = computed?.objectFit ?? "cover";
    const objectPosition = computed?.objectPosition ?? "50% 50%";
    // v0.25.20 — Honor effective opacity. Reads opacity at every
    // ancestor up to (but not including) the stage and multiplies
    // the values into the canvas's globalAlpha for the duration of
    // this drawImage. Restored afterward so subsequent draws aren't
    // affected. See effectiveOpacityToStage's header comment for
    // the reasoning around the walk's stopping point.
    const effectiveAlpha = effectiveOpacityToStage(video, stage);
    if (effectiveAlpha <= 0) {
      // Fully transparent — skip the draw entirely. Saves the
      // decode + composite work for sequence panes that are in
      // their off-half (opacity 0 throughout). Important: a video
      // at opacity 0 still has its master clone driven by
      // currentTime sync, so the seek work can't be skipped — only
      // the draw.
      if (counters) counters.skipped++;
      continue;
    }
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = prevAlpha * effectiveAlpha;
    try {
      drawVideoWithObjectFit(ctx, video, dx, dy, dw, dh, objectFit, objectPosition);
    } finally {
      ctx.globalAlpha = prevAlpha;
    }
  }
}

/**
 * v0.25.20 — Walk from `el` up to (but not including) `stage`,
 * multiplying every ancestor's computed `opacity` along the way.
 * Returns the effective opacity that the browser would composite
 * the element at, in [0..1].
 *
 * The walk INCLUDES `el` itself and EXCLUDES `stage`. The stage's
 * own opacity is always 1.0 (it's the background, mounted in the
 * iframe at the root of the rendered HTML), so multiplying it in
 * would be a wasted lookup; more importantly, this matches what
 * `drawImage` should respect — the per-pane and per-scene opacity
 * states the browser computes for compositing, not the global
 * canvas opacity which is already at 1.0 by precondition.
 *
 * The walk includes:
 *   - The element's own `opacity` (e.g., a video.pane-media with
 *     CSS animation setting opacity 0 mid-frame).
 *   - The pane wrapper's `opacity` (e.g. `.pane-secondary` with
 *     `pip-secondary-in` keyframe ramping 0→1 over 0.45s).
 *   - The scene wrapper's `opacity` (the 80ms cross-fade between
 *     adjacent scenes; the `seq-first-half` / `seq-second-half`
 *     keyframes when applied to `.scene[data-comp="sequence"]
 *     > .pane`).
 *
 * Why the browser-equivalent walk works:
 *   `forceAnimationStateAt` (called once per export frame BEFORE
 *   direct-draw runs) sets each animated element's
 *   `animation-delay` to `-clamped` and `animation-play-state:
 *   paused`. The browser resolves `getComputedStyle(el).opacity`
 *   to the keyframe-interpolated USED value, not the source rule
 *   value — so reading opacity here at the export's logical frame
 *   time returns the right number.
 *
 * Defensive failure modes: parseFloat returns NaN for values like
 * "" or unexpected strings; the `Number.isFinite` guard treats
 * those as opacity 1 (no contribution to the product). If any
 * ancestor is unreachable (detached subtree, edge case during
 * iframe rebuilds), we return whatever was accumulated so far —
 * never throw.
 */
function effectiveOpacityToStage(el: HTMLElement, stage: HTMLElement): number {
  let opacity = 1;
  let cur: HTMLElement | null = el;
  // The view used to compute styles is the iframe's, not the
  // parent's — `el.ownerDocument.defaultView` correctly resolves
  // to the iframe contentWindow when called on iframe-side
  // elements.
  const view = el.ownerDocument?.defaultView;
  if (!view) return 1;
  // v0.25.25 — Phase 3c #5. The walk's loop condition (`cur !== stage`)
  // is the load-bearing invariant for `solo-master_video` direct-draw
  // correctness. Master video lives at the top of `.stage` (z-index
  // 0, no `.scene` ancestor), so the walk terminates after reading
  // master's own opacity (always 1) without ever reading scene-level
  // opacity. The result: master is always drawn at full opacity
  // regardless of which scene is active — matching live-preview
  // semantics where master is the global background.
  //
  // Pinning this with a dev assertion catches future regressions
  // where someone "fixes" the loop condition to walk past the stage
  // (e.g. up through document.documentElement) — that would drag
  // body / html opacity into the product, both reliably 1 today but
  // not contractually so.
  if (
    typeof import.meta !== "undefined" &&
    (import.meta as { env?: { DEV?: boolean } }).env?.DEV
  ) {
    console.assert(
      stage.contains(el) || el === stage,
      "effectiveOpacityToStage: el must be inside stage subtree",
    );
  }
  while (cur && cur !== stage) {
    const o = parseFloat(view.getComputedStyle(cur).opacity);
    if (Number.isFinite(o)) opacity *= o;
    if (opacity <= 0) return 0; // early exit on full transparency
    cur = cur.parentElement;
  }
  return opacity;
}

/**
 * Walk up from `el` to find the closest `.scene` ancestor and
 * check whether it has the `.active` class. Returns true if the
 * element is NOT inside any `.scene` (e.g., the master video at
 * the top of `.stage`) since those elements are always "visible."
 */
/**
 * v0.25.20 — Walk up from `el` looking for the containing `.scene`
 * wrapper, returning whether that scene is currently in-frame for
 * the export's logical time.
 *
 * v0.27.5 — "in-frame" semantics widened from "has .active class"
 * to "has .active class OR has data-scene-state in {entering, active,
 * exiting}". The runtime player tags v27 scenes with
 * `data-scene-state` to model the 4-state cross-fade window, and the
 * exiting predecessor scene needs to be drawn for the duration of
 * its 400ms exit ramp. v26 scenes carry no data-scene-state and the
 * function reduces to its pre-v0.27.5 behaviour: in-frame iff the
 * .active class is present. (Renamed slot kept as `isInActiveScene`
 * for diff-noise reasons; semantics now match `isInFrame`.)
 *
 * Returns true if no .scene ancestor was found (the element isn't
 * scene-scoped, e.g. the master video at the stage root) — same as
 * pre-v0.27.5.
 */
function isInActiveScene(el: HTMLElement): boolean {
  let cursor: HTMLElement | null = el;
  while (cursor && !cursor.classList?.contains("stage")) {
    if (cursor.classList?.contains("scene")) {
      // v27 path: respect data-scene-state. exiting scenes are
      // in-frame during their cross-fade window even though they
      // don't carry .active anymore.
      const state = cursor.getAttribute?.("data-scene-state") ?? "";
      if (state === "entering" || state === "active" || state === "exiting") {
        return true;
      }
      // v26 path: data-scene-state is absent → fall back to the
      // pre-v0.27.5 .active-class check. Byte-identical to old
      // behaviour for v26 pieces.
      return cursor.classList.contains("active");
    }
    cursor = cursor.parentElement;
  }
  return true;
}

/**
 * v0.25.19 — Parse a CSS `object-position` computed value into x/y
 * percentages of the element's content box.
 *
 * `getComputedStyle().objectPosition` returns canonical values that
 * vary by browser:
 *   - Chromium: `<x>px <y>px` always (resolved against the
 *     element's CONTENT BOX dimensions, NOT the natural media
 *     dimensions). For a 1080×1920 element with `object-position:
 *     50% 25%`, returns `"540px 480px"`.
 *   - Firefox: `<x>% <y>%` when the source CSS used percentages,
 *     `<x>px <y>px` when it used pixels.
 *   - Safari: matches Chromium.
 *
 * Plus historical aliases — `left top`, `center bottom`, etc. —
 * which neither Chromium nor Firefox preserve in the computed
 * value (both convert to absolute), but defensive parsing covers
 * fragments that other code paths might hand us.
 *
 * Returns the position as percentages of the *content box*, in the
 * range [0, 100]. The caller multiplies by `(naturalSize -
 * scaledSize)` for the cover-crop case or by `(boxSize -
 * scaledSize)` for the contain-position case — math identical to
 * how the CSS spec defines `object-position`'s effect.
 *
 * `boxWidth` / `boxHeight` are the element's content-box dimensions,
 * needed to convert pixel values back to percentages. Pass values
 * from `el.getBoundingClientRect()`.
 *
 * Defensive: returns `{ xPct: 50, yPct: 50 }` (the CSS default) on
 * any parse failure. The cover-crop math falls through to centered
 * cropping in that case — matching pre-v0.25.19 behavior, so the
 * helper never makes things worse than the regression it's fixing.
 */
function parseObjectPosition(
  value: string | undefined,
  boxWidth: number,
  boxHeight: number,
): { xPct: number; yPct: number } {
  const DEFAULT = { xPct: 50, yPct: 50 };
  if (!value || boxWidth <= 0 || boxHeight <= 0) return DEFAULT;
  // Split on whitespace; the canonical form is always 2 tokens.
  // Single-keyword shorthand (`"center"` = `"50% 50%"`) is rare in
  // computed values but handled below — duplicate the lone token.
  const parts = value.trim().split(/\s+/);
  const tokens = parts.length === 1 ? [parts[0], parts[0]] : parts;
  if (tokens.length < 2) return DEFAULT;

  // Each axis: convert keyword/percentage/pixel to a percentage
  // of its respective box dimension. Keywords map per the CSS
  // object-position spec.
  const parseAxis = (tok: string, axis: "x" | "y"): number => {
    const t = tok.toLowerCase();
    if (t === "left" || t === "top") return 0;
    if (t === "center") return 50;
    if (t === "right" || t === "bottom") return 100;
    if (t.endsWith("%")) {
      const n = parseFloat(t.slice(0, -1));
      return Number.isFinite(n) ? n : 50;
    }
    if (t.endsWith("px")) {
      const n = parseFloat(t.slice(0, -2));
      if (!Number.isFinite(n)) return 50;
      const dim = axis === "x" ? boxWidth : boxHeight;
      // Edge case: object-position can resolve to negative values
      // (e.g. `object-position: -10px 0`). The percentage math
      // works the same way; cover-crop will end up with a crop
      // origin slightly off the source. Don't clamp — let the
      // browser-equivalent math run.
      return (n / dim) * 100;
    }
    // Bare number — CSS doesn't actually permit this, but a few
    // older specs and test fixtures use it. Treat as percentage.
    const n = parseFloat(t);
    return Number.isFinite(n) ? n : 50;
  };

  return {
    xPct: parseAxis(tokens[0], "x"),
    yPct: parseAxis(tokens[1], "y"),
  };
}

/**
 * drawImage with object-fit awareness. Implements `cover` (the
 * Reelchain default for video panes); falls back to `fill`
 * (stretch) for other object-fit values.
 *
 * `cover`: source rect is the largest centered rect in the video's
 * native dimensions that has the same aspect ratio as the
 * destination, ensuring the destination is fully filled with no
 * letterbox/pillarbox.
 *
 * v0.25.19 — Honors `object-position`. Pre-v0.25.19 hardcoded
 * 50%/50% (centered crop) which broke the smart split-pane bias
 * (`object-position: 50% 25%` keeps a talking-head face in the
 * top half of a split_horizontal scene; pre-fix exports cropped
 * the head). Now reads the computed object-position and converts
 * to a fractional offset `[0..1]` along each axis, then computes
 * the cover-crop source rectangle's origin as
 * `(naturalSize - scaledSize) * fraction`. At fraction=0.5 (the
 * default) this is identical to the old (size - scaled)/2; at
 * fraction=0.25 the crop biases toward the top/left, etc.
 */
function drawVideoWithObjectFit(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  objectFit: string,
  objectPosition: string,
): void {
  if (objectFit !== "cover") {
    // Fill / fallback: stretch entire video to dest. Visually
    // distorts AR but compatible with all modes.
    // v0.25.19 — `contain` would be a future enhancement here:
    // letterbox and use object-position to anchor the letterboxed
    // content. Reelchain's CSS doesn't currently emit `contain`
    // for any pane, so deferred.
    ctx.drawImage(video, dx, dy, dw, dh);
    return;
  }

  const vidW = video.videoWidth;
  const vidH = video.videoHeight;
  const vidAR = vidW / vidH;
  const destAR = dw / dh;
  let sx: number, sy: number, sw: number, sh: number;
  if (vidAR > destAR) {
    // Video is wider than dest — crop horizontally.
    sh = vidH;
    sw = sh * destAR;
    sy = 0;
    // v0.25.19 — `object-position` x-axis controls horizontal crop
    // origin. Box dimensions are dw/dh (the destination, which
    // matches the element's content box because we're drawing
    // 1:1 from the iframe).
    const { xPct } = parseObjectPosition(objectPosition, dw, dh);
    sx = (vidW - sw) * (xPct / 100);
  } else {
    // Video is taller — crop vertically.
    sw = vidW;
    sh = sw / destAR;
    sx = 0;
    const { yPct } = parseObjectPosition(objectPosition, dw, dh);
    sy = (vidH - sh) * (yPct / 100);
  }
  ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
}

/**
 * v0.25.13 — Direct draw of .pane-media <img> elements.
 *
 * Mirrors drawVideosDirect's role for static image panes. When stage
 * rasterize enters taint mode (v0.25.12 short-circuit), html-to-image
 * is skipped and pane images would vanish from the export. This
 * function paints them directly to the export canvas before the
 * rasterize attempt, so taint-mode exports retain the basic visual
 * composition (master video + pane images + canvas-rendered
 * captions, just no CSS animations / clip-paths / HUD chrome).
 *
 * When rasterize succeeds, the rasterized layer composites on top
 * with full CSS fidelity and our direct draw is masked. So this is
 * additive: zero downside when the export pipeline works as
 * intended, partial fidelity when it doesn't.
 *
 * Defensive against tainting: skips any <img> whose src is
 * cross-origin http(s). All correctly-resolved pane images go
 * through buildReelPreviewHtml's blob-URL substitution and end up
 * with `src="blob:..."`, which is same-origin and safe to drawImage.
 * If a cross-origin URL slipped through, drawing it would taint our
 * canvas — surface a console warning and skip it instead.
 */
function drawImagesDirect(
  ctx: CanvasRenderingContext2D,
  stage: HTMLElement,
  canvasW: number,
  canvasH: number,
  counters?: DirectDrawCounters,
): void {
  const stageRect = stage.getBoundingClientRect();
  if (stageRect.width <= 0 || stageRect.height <= 0) return;

  const scaleX = canvasW / stageRect.width;
  const scaleY = canvasH / stageRect.height;

  // Only target .pane-media images. Other <img> elements (HUD chrome,
  // logo, etc.) are handled by html-to-image when rasterize works,
  // and shouldn't be drawn here lest we double-render with wrong
  // positioning. compositionRenderer emits .pane-media exclusively
  // on actual scene media slots.
  const images = stage.querySelectorAll<HTMLImageElement>("img.pane-media");
  for (const img of images) {
    if (counters) counters.seen++;
    // Skip images that aren't loaded yet. A pane that's still
    // fetching would have naturalWidth/Height === 0; drawImage on
    // those is a no-op or throws.
    if (!img.complete || !img.naturalWidth || !img.naturalHeight) {
      if (counters) counters.skipped++;
      continue;
    }

    if (!isInActiveScene(img)) {
      if (counters) counters.skipped++;
      continue;
    }

    const rect = img.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      if (counters) counters.skipped++;
      continue;
    }

    // Defense: any http(s) src would taint our same-origin canvas
    // (the goal of the entire v0.25.5+ effort is to keep the canvas
    // origin-clean). buildReelPreviewHtml should have rewritten all
    // pane image refs to blob: URLs already; a cross-origin src
    // here means a code path missed the rewrite and we should not
    // make the export worse by drawing it.
    const src = img.src || img.currentSrc || "";
    if (src && /^https?:/i.test(src)) {
      // eslint-disable-next-line no-console
      console.warn(
        `[deterministicExport] drawImagesDirect: skipping cross-origin <img src="${src.slice(0, 80)}…">; ` +
          "would taint export canvas. Image won't appear in taint-mode frames.",
      );
      if (counters) counters.skipped++;
      continue;
    }

    const dx = (rect.left - stageRect.left) * scaleX;
    const dy = (rect.top - stageRect.top) * scaleY;
    const dw = rect.width * scaleX;
    const dh = rect.height * scaleY;

    const computed = img.ownerDocument?.defaultView?.getComputedStyle(img);
    const objectFit = computed?.objectFit ?? "cover";
    const objectPosition = computed?.objectPosition ?? "50% 50%";
    // v0.25.20 — Same opacity propagation as drawVideosDirect. The
    // primary case for images is `pip_*` secondary entrance (a
    // 0.45s scale-and-fade-in keyframe with opacity 0→1) and the
    // 80ms scene cross-fade where a fresh scene's pane is
    // mid-fade-in.
    const effectiveAlpha = effectiveOpacityToStage(img, stage);
    if (effectiveAlpha <= 0) {
      if (counters) counters.skipped++;
      continue;
    }
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = prevAlpha * effectiveAlpha;
    try {
      drawImageWithObjectFit(ctx, img, dx, dy, dw, dh, objectFit, objectPosition);
    } finally {
      ctx.globalAlpha = prevAlpha;
    }
  }
}

/**
 * v0.25.24 — Phase 3b. Canvas-side render of every active-scene CSS
 * animation pane. Runs ONLY when `stageInTaintMode` is true — when
 * rasterize works the rasterized layer composites on top of any
 * direct-draw and visually wins; this pass would be wasted work.
 *
 * What this fixes: pre-Phase-3b, force-taint exports (Phase 2's
 * diagnostic toggle) and exports that organically taint had every
 * `[data-anim-id]` pane vanish to a black rectangle. The user lost
 * numbered lists, comparison chips, stamps, alert banners — anything
 * built on the css-animation library. Phase 3b's renderers paint
 * each animation directly onto the export canvas at the same logical
 * frame time the browser would have, with the same theme colors and
 * same keyframe timing.
 *
 * The pane wrapper carries `data-anim-id` (the animation registry id)
 * and `data-anim-props` (JSON-encoded props). Both are emitted by
 * `wrapPane` in `compositionRenderer.ts`. The wrapper's geometry on
 * the iframe stage maps 1:1 to canvas coordinates because export and
 * stage share the logical 1080×1920 frame.
 *
 * The animation's `sceneElapsed` is `tSec - sceneStartSec`, where
 * `sceneStartSec` is read from `scenesMeta` based on the pane's
 * `.scene-N` ancestor.
 */
function drawCssAnimationsDirect(
  ctx: CanvasRenderingContext2D,
  stage: HTMLElement,
  canvasW: number,
  canvasH: number,
  tSec: number,
  scenesMeta: ReadonlyArray<SceneMetaEntry>,
): void {
  const stageRect = stage.getBoundingClientRect();
  if (stageRect.width <= 0 || stageRect.height <= 0) return;

  const scaleX = canvasW / stageRect.width;
  const scaleY = canvasH / stageRect.height;

  // Read theme tokens from the iframe's :root once per frame. These
  // resolve to the active theme's hex values (e.g. "#004643") — see
  // baseStyles.ts where they're declared.
  const view = stage.ownerDocument?.defaultView;
  const root = stage.ownerDocument?.documentElement;
  // v0.28.0h — Token reader closure. Falls through to a default
  // value if the iframe's :root doesn't declare the token. For v28
  // pieces (.scene[data-fv="v28"] redeclaring), the iframe :root
  // still declares the v0.26-baseline tokens; the v28-specific
  // tokens are only declared at the .scene[data-fv="v28"] cascade
  // scope. Reading from :root is correct for theme defaults — the
  // anchored-card renderers below use the v28 spec values directly
  // when :root doesn't have them.
  const readToken = (name: string, fallback: string): string => {
    if (!view || !root) return fallback;
    const v = view.getComputedStyle(root).getPropertyValue(name).trim();
    return v.length > 0 ? v : fallback;
  };
  const stripQuotes = (s: string) => s.replace(/['"]/g, "");
  const themeTokens: AnimationTheme =
    view && root
      ? {
          ink: readToken("--ink", "#111"),
          bone: readToken("--bone", "#f4ede4"),
          gold: readToken("--gold", "#c9a23b"),
          fontDisplay:
            stripQuotes(readToken("--font-display", "")) || "system-ui",
          fontMono:
            stripQuotes(readToken("--font-mono", "")) || "ui-monospace",
          // v0.28.0h v27/v28 tokens. Defaults match the v28 spec
          // (docs/reel-in-hand-overlays.html section 1).
          fontEditorial:
            stripQuotes(readToken("--font-editorial", "")) || "Fraunces",
          fontBody:
            stripQuotes(readToken("--font-body", "")) || "Manrope",
          inkSoft: readToken("--ink-soft", "#1A1A1A"),
          inkCard: readToken("--ink-card", "#131313"),
          boneMid: readToken("--bone-mid", "#B8B5AB"),
          goldDeep: readToken("--gold-deep", "#B8860B"),
          goldGlow: readToken("--gold-glow", "#FFD96B"),
          alert: readToken("--alert", "#E63946"),
          alertGlow: readToken("--alert-glow", "#FF6B72"),
          success: readToken("--success", "#2D6A4F"),
          successGlow: readToken("--success-glow", "#52B788"),
        }
      : {
          ink: "#111",
          bone: "#f4ede4",
          gold: "#c9a23b",
          fontDisplay: "system-ui",
          fontMono: "ui-monospace",
          fontEditorial: "Fraunces",
          fontBody: "Manrope",
          inkSoft: "#1A1A1A",
          inkCard: "#131313",
          boneMid: "#B8B5AB",
          goldDeep: "#B8860B",
          goldGlow: "#FFD96B",
          alert: "#E63946",
          alertGlow: "#FF6B72",
          success: "#2D6A4F",
          successGlow: "#52B788",
        };

  const panes = stage.querySelectorAll<HTMLElement>("[data-anim-id]");
  for (const pane of panes) {
    if (!isInActiveScene(pane)) continue;
    const animId = pane.dataset.animId;
    if (!animId) continue;
    const renderer = ANIMATION_CANVAS_RENDERERS[animId];
    // v0.31.0p-parity-fix-F — `resolvedRenderer` is the function the
    // dispatcher actually invokes at the end of this loop body. Before
    // fix-F: missing renderer → `recordAnimDroppedNoRenderer` + `continue`
    // (silent drop, card invisible in MP4). After fix-F: missing
    // renderer → still record the no-renderer event (trace summary
    // continues to surface which cards lack pixel-faithful renderers)
    // BUT route the draw through `genericCookbookFallback` instead of
    // dropping. The generic fallback paints a mood-tinted background
    // and a vertical text stack extracted from props by convention-
    // based key names — degraded but never invisible. The user can
    // distinguish "I have a faithful renderer" from "I have the
    // generic fallback" by the bookkeeping counters: drawnDirectly
    // (faithful) vs droppedNoRenderer (fallback was used). The new
    // counter recordAnimDrawnByFallback tracks fallback invocations
    // explicitly so the trace summary can report all three states.
    let resolvedRenderer: typeof ANIMATION_CANVAS_RENDERERS[string];
    if (!renderer) {
      // Track the no-faithful-renderer event for the trace summary
      // (same line that previously preceded the silent drop).
      recordAnimDroppedNoRenderer(animId);
      recordAnimDrawnByFallback(animId);
      resolvedRenderer = genericCookbookFallback;
    } else {
      recordAnimDrawnDirectly(animId);
      resolvedRenderer = renderer;
    }

    // Derive scene index + start from the .scene-N ancestor.
    const sceneEl = pane.closest<HTMLElement>('[class*="scene-"]');
    if (!sceneEl) continue;
    const m = /\bscene-(\d+)\b/.exec(sceneEl.className);
    if (!m) continue;
    const sceneIndex = Number(m[1]);
    const sm = scenesMeta.find((s) => s.index === sceneIndex);
    if (!sm) continue;
    const sceneElapsed = Math.max(0, tSec - sm.startSec);

    // Pane rect → canvas coordinates.
    const r = pane.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const rect: PaneRect = {
      x: (r.left - stageRect.left) * scaleX,
      y: (r.top - stageRect.top) * scaleY,
      w: r.width * scaleX,
      h: r.height * scaleY,
    };

    // Props: parse the JSON-encoded `data-anim-props`. Fall through
    // to {} on parse failure — the renderer pulls defaultProps from
    // its own helpers when fields are missing.
    let props: Record<string, unknown> = {};
    const rawProps = pane.dataset.animProps;
    if (rawProps) {
      try {
        const parsed = JSON.parse(rawProps);
        if (parsed && typeof parsed === "object") {
          props = parsed as Record<string, unknown>;
        }
      } catch {
        // Malformed props → renderer falls back to defaults. Don't
        // log per-frame; this would spam the console.
      }
    }

    // v0.28.0h — For anchored cards, copy --hand-x / --hand-y from
    // the scene element's inline style into props so the renderer
    // can position the card without needing access to the scene
    // element. The CSS rendering reads these via `top: var(--hand-y)`
    // / `left: var(--hand-x)` on the .ovr base class. The renderer
    // sees them as `_handX` / `_handY` floats in `[0,1]` (parsed
    // from "50%" → 0.5). Defaults (50%, 70%) match the .ovr base
    // selector's fallback values.
    if (animId.startsWith("anchored_")) {
      const sceneStyle = sceneEl.style;
      const parsePct = (v: string | undefined, fallback: number): number => {
        if (!v) return fallback;
        const n = parseFloat(v);
        if (!Number.isFinite(n)) return fallback;
        return n / 100;
      };
      // Inline style on the scene element is what the renderer sets;
      // computed style would also work but inline is cheaper and is
      // what compositionRenderer.ts emits.
      const handX = parsePct(sceneStyle.getPropertyValue("--hand-x"), 0.5);
      const handY = parsePct(sceneStyle.getPropertyValue("--hand-y"), 0.7);
      props._handX = handX;
      props._handY = handY;
    }

    // v0.30 Phase 4b — Forward the scene's data-size bucket as a
    // numeric multiplier in props._sizeMult. Mirrors the v29 cascade
    // in baseStyles.ts:
    //
    //   data-size="small"  → 0.85
    //   data-size="medium" → 1.00
    //   data-size="big"    → 1.30   (the v29 default)
    //   data-size="large"  → 1.55   (Phase 4b — new top bucket)
    //
    // The renderer always emits data-size on v29 scenes (defaulting
    // to "big" when sizeBucket is unset), so v29 cards reliably hit
    // one of the four branches; v26/v27/v28 scenes carry no
    // data-size attribute, so _sizeMult resolves to 1 — making the
    // canvas paint of legacy pieces byte-identical to pre-Phase-4b.
    //
    // The 6 size-aware anchored canvas renderers (statbadge /
    // polaroid / sticker / infocard / stamp / miniphone) read
    // _sizeMult and feed it into cqwClampSized() to scale their
    // dimensions and font-sizes. Pre-Phase-4b they ignored
    // sizeBucket entirely, so the SizePicker affected the live
    // preview only — tainted MP4 exports painted at 1.0x regardless
    // of picker state. This was the user's "Big in preview, normal
    // in export" report. Wired here in the dispatcher (not per-
    // renderer) so the resolution lives in ONE place and the
    // renderers stay pure-numeric.
    //
    // Why this lives outside the `anchored_` branch above: the
    // bottom-panel cards (P02 math / bullets) also subscribe to
    // --v29-size-mult in CSS. They don't have canvas renderers
    // today so they're not affected by this forwarding, but
    // computing _sizeMult unconditionally keeps the wiring uniform
    // if/when a future canvas renderer for them lands.
    const sizeAttr = sceneEl.dataset.size;
    const sizeMult =
      sizeAttr === "small"
        ? 0.85
        : sizeAttr === "medium"
          ? 1.0
          : sizeAttr === "large"
            ? 1.55
            : sizeAttr === "big"
              ? 1.3
              : 1.0;
    props._sizeMult = sizeMult;

    // v0.28.0-w — Forward the pane's data-look attribute as
    // props._look so look-aware canvas renderers (stamp-reveal, and
    // any future look-aware card) can paint the correct wrapper bg.
    // Editorial-look panes carry no data-look attribute (the
    // compositionRenderer omits the attribute when the resolved look
    // equals the card's defaultLook, and stamp-reveal's defaultLook
    // is "editorial"), so _look stays undefined for editorial — the
    // renderer treats undefined as editorial. Mirrors the CSS
    // selectors `[data-look="poster"]`, `[data-look="dark-frame"]`,
    // and `:not([data-look])` from cssAnimationLibrary.ts.
    //
    // The fix is part of v0.28.0-w because the canvas renderers
    // (cssAnimationCanvasFallback.ts) drive the EXPORT pipeline,
    // not the preview iframe. The user reported v0.28.0-t/u/v
    // changes never reached the exported MP4 — those CSS-side
    // edits affect only the preview. The export reads pane
    // attributes from the cached HTML and calls the canvas
    // renderers directly; without the look pass-through here, the
    // renderers had no idea what variant to paint.
    const look = pane.dataset.look;
    if (look) {
      props._look = look;
    }

    // v0.31.0p-parity-fix-E — Forward the pane's slot via props._slot.
    // The wrapPane emitter in compositionRenderer.ts puts one of
    // `pane-primary` / `pane-secondary` / `pane-tertiary` on every
    // pane wrapper. The CSS cookbook cards (P04 sidebyside_numbers,
    // P04 sidebyside_proscons, …) rely on these classes to stagger
    // internal element entrance times between left and right halves:
    //   `.pane-primary .sbs { animation-delay: 0.3s }`
    //   `.pane-secondary .sbs { animation-delay: 0.45s }`
    // Canvas renderers receive only props + rect + sceneElapsed; they
    // don't see the pane element. Forwarding `_slot` here keeps the
    // dispatcher as the single source of truth for pane→prop wiring
    // (matches the _sizeMult / _look / _handX/Y pattern just above)
    // and lets per-renderer code branch on slot without inspecting
    // DOM. Defaults to "primary" when no pane-* class is present so
    // legacy renderers (which don't read _slot) see no change.
    if (pane.classList.contains("pane-secondary")) {
      props._slot = "secondary";
    } else if (pane.classList.contains("pane-tertiary")) {
      props._slot = "tertiary";
    } else {
      props._slot = "primary";
    }

    // Effective opacity walk — same `effectiveOpacityToStage` the
    // video/image direct-draw passes use. Sequence panes that are in
    // their off-half (opacity 0) skip the draw entirely.
    const effectiveAlpha = effectiveOpacityToStage(pane, stage);
    if (effectiveAlpha <= 0) continue;
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = prevAlpha * effectiveAlpha;
    try {
      resolvedRenderer(ctx, rect, props, sceneElapsed, themeTokens);
    } finally {
      ctx.globalAlpha = prevAlpha;
    }
  }
}


/**
 * v0.25.13 — drawImage with object-fit awareness for HTMLImageElement.
 * Mirrors drawVideoWithObjectFit. Reads naturalWidth/Height instead
 * of videoWidth/Height; everything else is identical math.
 *
 * Like the video helper, this implements `cover` (centered crop —
 * the Reelchain default for .pane-media via baseStyles) and falls
 * back to `fill` (stretch) for other modes. Non-cover modes degrade
 * to stretched aspect-ratio; documented limitation matching the
 * video case.
 *
 * v0.25.19 — Honors `object-position`. Mirrors the video helper's
 * fix exactly: pre-fix hardcoded 50%/50% (centered crop) ignored
 * any explicit `fitFocus` on a `VisualSource` (renderObjectFitStyle
 * emits `object-position: <fx>% <fy>%` per VisualSource.fitFocus
 * in compositionRenderer.ts). Now the cover branch reads the
 * computed object-position and biases the crop origin accordingly.
 */
function drawImageWithObjectFit(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  objectFit: string,
  objectPosition: string,
): void {
  if (objectFit !== "cover") {
    ctx.drawImage(img, dx, dy, dw, dh);
    return;
  }

  const imgW = img.naturalWidth;
  const imgH = img.naturalHeight;
  const imgAR = imgW / imgH;
  const destAR = dw / dh;
  let sx: number, sy: number, sw: number, sh: number;
  if (imgAR > destAR) {
    sh = imgH;
    sw = sh * destAR;
    sy = 0;
    const { xPct } = parseObjectPosition(objectPosition, dw, dh);
    sx = (imgW - sw) * (xPct / 100);
  } else {
    sw = imgW;
    sh = sw / destAR;
    sx = 0;
    const { yPct } = parseObjectPosition(objectPosition, dw, dh);
    sy = (imgH - sh) * (yPct / 100);
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

/**
 * v0.28.0m — Console-log a one-line-per-bucket summary of an
 * asset audit. Always-on (NOT gated on the trace flag). Uses
 * console.warn ONLY when the audit found cross-origin / blob refs
 * (the actionable buckets); otherwise console.info so a clean
 * export doesn't pollute the warning channel.
 *
 * The full audit (with each entry's URL + locator) goes into the
 * diagnostics .txt via recordAssetAudit; this function is the
 * "DevTools is open" courtesy log for users who already have it.
 */
function logAssetAuditSummary(audit: import("./exportTrace.ts").AssetAuditReport): void {
  const interesting =
    (audit.countsByBucket["blob:"] ?? 0) +
    (audit.countsByBucket["https:"] ?? 0) +
    (audit.countsByBucket["http:"] ?? 0);
  const buckets = Object.entries(audit.countsByBucket)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k}=${n}`)
    .join(" ");
  const msg =
    `[reelchain-export-audit] ${audit.doc} — ` +
    `${audit.totalCount} asset refs (${buckets || "none"})`;
  // eslint-disable-next-line no-console
  if (interesting > 0) console.warn(msg);
  // eslint-disable-next-line no-console
  else console.info(msg);
}

function exportCloneFilter(node: HTMLElement): boolean {
  // Defensive: cloneNode passes Element-shaped nodes only, but the
  // type signature is HTMLElement; guard against text nodes etc.
  if (!node || typeof node.classList === "undefined") return true;

  // 1. Skip scenes that are not in-frame at this export time.
  //
  //    v0.27.5 — Pre-v0.27.5 this was "skip .scene:not(.active)",
  //    which dropped the previous scene during the v27 400ms
  //    cross-fade window and turned every scene boundary into a
  //    1-frame hard cut in MP4 output. We now mirror the player's
  //    4-state scene-state model:
  //      - inactive : not in-frame, skip the rasterize.
  //      - entering : starting cross-fade in (has .active).
  //      - active   : fully visible (has .active).
  //      - exiting  : finishing cross-fade out (NO .active class
  //                   but DOES have data-scene-state="exiting").
  //    The runtime player toggles `.active` and writes
  //    `data-scene-state` per frame; forceAnimationStateAt also
  //    drives the per-scene opacity directly so the rasterized
  //    output matches the runtime cross-fade.
  //
  //    For v26 scenes (no data-scene-state attribute, scene is
  //    .active or not-.active) the old behaviour is preserved: a
  //    scene without .active and without data-scene-state is
  //    inactive and gets skipped. This keeps the v0.26 byte-
  //    identical export contract.
  if (node.classList.contains("scene")) {
    const sceneState = node.getAttribute?.("data-scene-state") ?? "";
    if (sceneState === "exiting") {
      // In-frame for the export — keep it.
    } else if (sceneState === "entering" || sceneState === "active") {
      // Always paired with .active by the player; keep regardless.
    } else if (!node.classList.contains("active")) {
      // No state attribute AND not active → inactive. v26 path,
      // or a v27 scene that's currently outside any transition
      // window.
      return false;
    }
  }

  // 2. v0.25.9 — Drop element types known to leak cross-origin refs
  //    through html-to-image's pipeline. v0.25.10 adds <video> to
  //    this list — we draw videos directly to the export canvas
  //    after the stage rasterize, bypassing html-to-image's
  //    `cloneVideoElement` (which does cross-document drawImage
  //    onto an intermediate canvas and is the most likely source
  //    of the canvas taint diagnosed in v0.25.9).
  //
  //    - <link>: in case any <link rel="stylesheet" href="https://...">
  //      somehow ended up in the cloned subtree.
  //    - <script>: never useful in an export, can have remote src.
  //    - <video> (v0.25.10): drawn directly post-rasterize.
  //    - <picture> + <source>: srcset attributes that html-to-image's
  //      embedImageNode doesn't process.
  //    - <canvas>: cloneCanvasElement uses canvas.toDataURL().
  //    - <object>, <embed>: external content not handled.
  //    - <iframe>: nested iframes, opaque content.
  const tag = node.tagName?.toLowerCase();
  if (
    tag === "link" ||
    tag === "script" ||
    tag === "video" ||
    tag === "picture" ||
    tag === "source" ||
    tag === "canvas" ||
    tag === "object" ||
    tag === "embed" ||
    tag === "iframe"
  ) {
    return false;
  }

  // 3. v0.25.9 — Drop <img>/<audio> elements with cross-origin src
  //    that DIDN'T go through our blob-URL rewriter. (Note: <video>
  //    is now handled by rule 2 above — we drop ALL videos
  //    regardless of src to avoid cloneVideoElement entirely.)
  //
  // v0.28.0n — Also drop <img> with `blob:` src.
  //
  //    Why: blob: URLs created by parent-window code (e.g.
  //    `blobUrlForReel.ts` resolving `pc_*/scene-N-secondary` refs
  //    via URL.createObjectURL on the parent's window object) are
  //    cross-origin to the iframe rasterizer's html-to-image fetch
  //    pipeline, even though the URL string looks same-origin
  //    (blob:http://localhost:5173/uuid). When html-to-image clones
  //    the <img>, encodes the resulting tree as an SVG <foreignObject>,
  //    and decodes through a parent-doc <img> + canvas drawImage,
  //    the parent canvas can't read pixels from a blob owned by the
  //    iframe (or the iframe canvas can't read pixels from a blob
  //    owned by the parent — depends on which side runs the inline
  //    SVG fetch). Either way: SecurityError, canvas tainted,
  //    rasterize fails, taint mode engages from frame 0.
  //
  //    The v0.28.0m diagnostic .txt confirmed this: an entire export
  //    showed 18 blob: refs with the verbatim taint error, NO refs
  //    in any other bucket. The <video> filter (rule 2) already
  //    handled the video subset; the <img> subset (polaroid AI
  //    photos, ai_image / stock_image pane media) was leaking
  //    through.
  //
  //    Compositing model holds: drawImagesDirect (above the rasterize)
  //    paints all <img.pane-media> elements onto the export canvas
  //    BEFORE this clone walk runs, using same-doc drawImage which
  //    has well-defined non-tainting behaviour. Dropping the <img>
  //    from the clone here means the rasterize doesn't try to
  //    re-fetch (and taint); the image content is already on the
  //    canvas. Same trade as the <video> filter since v0.25.10.
  //
  //    Same-origin http/https-rewritten blob URLs created in the
  //    iframe context would not need this filtering — but
  //    blobUrlForReel always creates blobs in the parent doc
  //    (the URL.createObjectURL call lives in apps/web), so every
  //    blob in our pipeline today is parent-window. If a future
  //    code path creates iframe-context blobs, they'd be filtered
  //    here too — defense in depth.
  if (tag === "img" || tag === "audio") {
    const src = node.getAttribute?.("src");
    if (src && /^https?:\/\//i.test(src)) {
      // eslint-disable-next-line no-console
      console.warn(
        `[deterministicExport] dropping <${tag} src="${src.slice(0, 80)}..."> ` +
          "from clone (cross-origin asset that didn't go through blob rewriter)",
      );
      return false;
    }
    if (tag === "img" && src && /^blob:/i.test(src)) {
      // No console.warn here — blob: imgs are EXPECTED in every
      // export (every ai_image / stock_image / polaroid resolves
      // to a blob: URL via blobUrlForReel). drawImagesDirect
      // handles the visual; we just don't want them in the
      // rasterize clone. Spamming console for the expected case
      // would drown the actual diagnostic signal.
      return false;
    }
    const srcset = node.getAttribute?.("srcset");
    if (srcset && /https?:\/\//i.test(srcset)) {
      return false;
    }
  }

  return true;
}
