// apps/export-worker/src/types.ts

/**
 * Export job payload. The client (apps/web) POSTs one of these to
 * `POST /jobs`. The worker enqueues it and returns a `jobId` the
 * client polls.
 *
 * The client supplies the baked HTML directly (because reel state
 * lives in localStorage / IndexedDB and the worker has no DB). The
 * worker writes it to a per-job stage directory and serves it on its
 * own HTTP server, then navigates Playwright to that URL.
 */
export interface ExportJob {
  /** Stable identifier for logs/output filenames. Not used to look up
   *  any server-side state — the worker is stateless. */
  reelId: string;

  /** Total reel duration in seconds (client knows from its timeline). */
  durationSec: number;

  /** Frames per second. 30 is the default for Reels. */
  fps?: number;

  /** Output container. Currently MP4 only via libx264. */
  format?: "mp4";

  /** Output dimensions. Defaults are vertical reel (1080×1920). */
  width?: number;
  height?: number;

  /** Self-contained baked reel HTML. Must include the page-side hook
   *  (window.__reelchainExportWorker). See README for how to wire it
   *  into your existing bakePlayerScript output. */
  stageHtml: string;

  /** Optional URL of the master video for audio extraction. The worker
   *  fetches this with ffmpeg and muxes it in. If null, the export
   *  will be silent.
   *
   *  Use an internal-network URL the worker can reach (e.g. signed R2
   *  URL or your CDN). */
  masterVideoUrl?: string | null;

  /** v0.37.0a — Phase 1, upload-time master normalization.
   *
   *  When true, the client (apps/web) has already run B10.6-equivalent
   *  normalization on the master via client-side ffmpeg.wasm and the
   *  multipart `masterVideo` part carries an H.264 / MP4 / ≤1080×1920
   *  file with AAC audio. The worker SKIPS its in-job normalize step
   *  (`normalizeStagedMaster` call in `exportReel.ts`) when this flag
   *  is set, saving the 60-180s wall-clock penalty that previously
   *  fired on every export of an HEVC source.
   *
   *  Pre-flight (`probeStagedMaster`) STILL runs even when this flag
   *  is set — it's a multipart-truncation guard, not a codec guard,
   *  and that risk doesn't disappear just because the client claims
   *  the bytes are already normalized.
   *
   *  When false / undefined the worker behaves exactly as in B10.6:
   *  pre-flight, normalize (if needed), pre-extract, surgery. Legacy
   *  clients that don't know about this flag set neither it nor a
   *  pre-normalized master, so the worker runs the full B10.6 path.
   *
   *  Trust model: the flag is a client claim. If the client lies (sets
   *  the flag but uploads a raw HEVC), the worker skips normalize and
   *  the export will likely fail downstream (Chromium can't decode
   *  HEVC in the headless `<video>` path, pre-extract may stall). This
   *  is no worse than a pre-B10.6 export — and acceptable because the
   *  only client today (apps/web) is in our own codebase and the
   *  smoke tests enforce that the flag and the bytes match. */
  masterPreNormalized?: boolean;

  /** Optional CRF for x264. Lower = better quality + larger file.
   *  20 is visually transparent; 23 is the x264 default. */
  crf?: number;

  /** Scene timing metadata — required for correct animation freezing.
   *
   *  Every CSS animation inside a scene has its own timeline that
   *  starts when the .scene.active class is added to the scene
   *  wrapper. To freeze an animation correctly at absolute reel time t,
   *  the worker computes a per-animation `currentTime = (t - scene.startSec) * 1000`
   *  by walking up from animation.effect.target to find the .scene
   *  parent, parsing the scene-N class, and looking up its startSec
   *  here.
   *
   *  Without this, animations get frozen to `t * 1000` measured from
   *  absolute reel time, which jumps animations in late scenes past
   *  their end — and elements whose CSS base state is opacity:0 (which
   *  they rely on the animation to override) come out invisible. Result:
   *  black export. */
  scenesMeta?: Array<{
    index: number;
    startSec: number;
    endSec: number;
  }>;

  /** v0.31.0-q-preview-anim-phase4-fix-assets-and-captions —
   *
   *  Per-asset staging manifest. The client uploads pane images / videos
   *  as additional multipart parts (`asset` field, one entry per file),
   *  with this manifest sitting inside the JSON `payload` field telling
   *  the worker which uploaded part lands at which on-disk path inside
   *  the per-job stage dir. The keys are the SAME relative paths the
   *  baked HTML uses (the `defaultAssetPath` scheme from
   *  `compositionRenderer.ts`: `./assets/scene-{N}-{slot}.{ext}`), so
   *  after staging the HTML's `<img src="./assets/scene-2-primary.jpg">`
   *  etc. resolve via the per-job stage catch-all route.
   *
   *  Empty / undefined ⇒ no pane assets shipped (master video + CSS
   *  animations only; same behaviour as v0.31.0-q-preview-anim-phase4).
   *
   *  The manifest is by-index: entries match the order of the multipart
   *  `asset` parts. Index uniqueness across parts is guaranteed by the
   *  client; the worker just zips them together.
   */
  assetManifest?: Array<{
    /** Multipart field index — 0..N-1 in upload order. */
    uploadIndex: number;
    /** Relative path inside the per-job stage dir to copy the file to.
     *  MUST start with `./assets/` and match what the bake emitted. */
    stagePath: string;
    /** Source kind, for logging. */
    kind?:
      | "ai_image"
      | "stock_image"
      | "ai_video"
      | "stock_video"
      | "polaroid_image"
      | "other";
  }>;

  /** v0.38-phase-6 (req #33, part 2) — Sound-effects mix manifest.
   *
   *  Parallel to `assetManifest`. The SFX audio blobs themselves ride
   *  the SAME multipart `asset` upload mechanism (the client uploads
   *  each catalog file as an `asset` part with an `assetManifest` entry
   *  of kind "other", so the worker's `stageAssets` writes it to disk
   *  at `<stageDir>/<stagePath>`). This manifest carries the per-effect
   *  TIMING the worker can't derive from the staged file alone — the
   *  absolute reel-time onset and an optional gain offset — which the
   *  mux step folds into an `adelay`/`amix` filter graph so the export
   *  audio matches the browser preview's playhead-relative SFX firing.
   *
   *  Empty / undefined ⇒ no SFX mixed (silent-of-SFX export; same
   *  behaviour as pre-phase-6). Validated by `assertSfxManifestSafe`
   *  at the HTTP edge before any path reaches ffmpeg. */
  sfxManifest?: Array<{
    /** Index into the multipart upload batch — same scheme as
     *  `assetManifest[*].uploadIndex`. */
    uploadIndex: number;
    /** Worker-local path after staging (relative to the per-job stage
     *  dir, e.g. `sfx/whoosh-1.mp3`). Validated for traversal. */
    stagePath: string;
    /** Absolute reel time in seconds (matches SoundEffectEvent.startSec).
     *  Must be within [0, durationSec]. */
    startSec: number;
    /** Optional gain offset in dB (0 = unity; phase 5 always sends 0).
     *  Must be within [-60, 20] when present. */
    gainDb?: number;
  }>;

  /** v0.31.0-q-preview-anim-phase4-fix-assets-and-captions —
   *
   *  Polaroid images (v0.28.0e: anchored_polaroid cssAnimationProps.image)
   *  are referenced in the baked HTML by their raw blob-key string
   *  (e.g. `piece_abc/scene-3-secondary-polaroid-image`) rather than a
   *  canonical asset path. The client substitutes each blob-key string
   *  with the staged URL via this map. The worker writes a `<style>`
   *  tag (after Playwright sees the page-side hook installed but before
   *  the canonical player script runs) that doesn't matter here — the
   *  rewrites land in the staged HTML directly, NOT at runtime. */
  polaroidPathMap?: Record<string, string>;

  /** v0.31.0-q-preview-anim-phase4-fix-assets-and-captions —
   *
   *  Pre-baked caption DOM. The render side of the worker is dumb-paint:
   *  it loads the HTML and screenshots Chrome. Captions are NOT in the
   *  composition renderer's output by design (`compositionRenderer.ts`
   *  lines 14-16: "the rendered HTML contains ZERO caption elements.
   *  Captions are the React overlay's job"). For the worker path the
   *  client pre-bakes the captions into per-scene `<div>` elements
   *  with CSS animations keyed by `animation-delay` (per-word reveal)
   *  and `animation-fill-mode: backwards`, and ships them here. The
   *  worker injects these into the matching `.scene-N` element in the
   *  staged HTML before serving.
   *
   *  Empty / undefined ⇒ no captions in the export. */
  captionBake?: {
    /** A `<style>` block to inject into <head>. Contains the
     *  font-face hints (if needed), the caption-layer base styles,
     *  and the per-word @keyframes definitions. */
    css: string;
    /** One entry per scene; the corresponding HTML fragment is
     *  inserted as a child of the `.scene-{sceneIndex}` element. */
    scenes: Array<{
      sceneIndex: number;
      html: string;
    }>;
    /** v0.31.0-r-preview-anim-phase5-caption-parity — Optional
     *  runtime JS payload. The worker injects this as a <script>
     *  immediately before </body> in the staged HTML. Used to do
     *  pane-rect-anchored caption positioning at DOMContentLoaded
     *  for caption-card-bg / letterbox-text-bg / lower_third
     *  compositions — pane geometry isn't available at bake time
     *  (it depends on the rendered grid + applied CSS animation),
     *  so the client ships a small script that ports
     *  `resolveCaptionPane` + the React useEffect's rect read-out.
     *
     *  Optional; the worker tolerates this being absent. Older
     *  clients that only ship { css, scenes } continue to work. */
    runtimeScript?: string;
  };
}

/**
 * In-process shape the worker operates on. ExportJob is what arrives
 * on the wire; InternalExportJob is what the queue handler sees after
 * the multipart layer in index.ts has streamed uploads to disk and
 * recorded their paths.
 *
 * The two types are kept distinct so the wire boundary stays narrow
 * (no underscore-prefixed worker-internal fields contaminate the
 * documented client API) and the worker's input surface remains
 * explicit (a reader of exportReel.ts sees `InternalExportJob` and
 * knows to look here for what's been added).
 *
 * Adding a new field that the multipart layer populates? It goes
 * here, not on ExportJob.
 */
export interface InternalExportJob extends ExportJob {
  /**
   * Local filesystem paths the multipart handler streamed each
   * `asset` part to, indexed by upload position. The export job's
   * `assetManifest[i].uploadIndex` indexes into this array. Empty
   * when no pane assets were uploaded.
   *
   * Populated by `POST /jobs` in index.ts; consumed by exportReel.ts
   * during pane asset staging.
   */
  assetUploadPaths?: string[];

  /**
   * Local path of the multipart upload landing directory (upload-<ts>-<rand>).
   * Present only for multipart jobs. The queue processor deletes this in its
   * finally block so the upload bytes don't outlive the job's cleanup window.
   */
  uploadDir?: string;

  /**
   * v0.38-phase-6 (req #33, part 2) — SFX mix manifest. Mirrors the
   * `ExportJob.sfxManifest` shape verbatim; restated here only because
   * `InternalExportJob` is the type the queue + exportReel operate on.
   * The SFX blobs land in `assetUploadPaths` (kind "other") like any
   * other asset; this manifest's `stagePath` resolves against the
   * per-job stage dir to find the staged file for the mux amix pass.
   */
  sfxManifest?: Array<{
    uploadIndex: number;
    stagePath: string;
    startSec: number;
    gainDb?: number;
  }>;
}

/**
 * Result returned by the worker once a job completes.
 */
export interface ExportResult {
  /** Absolute path on the worker filesystem. Use `GET /jobs/:id/output`
   *  to stream the file back to the client. */
  outputPath: string;

  durationSec: number;
  frameCount: number;
  fps: number;
  width: number;
  height: number;
  bytes: number;

  /** Wall-clock ms taken to capture frames (excludes mux). */
  captureMs: number;
  /** Wall-clock ms taken to mux frames + audio to MP4. */
  muxMs: number;
}
