// MP4 transcode (v0.11) — lazy-loaded ffmpeg.wasm wrapper.
//
// What this file is for:
//   v0.7-v0.10 produced WebM only because that's what MediaRecorder
//   gives you in browsers. WebM is fine on Instagram, YouTube Shorts,
//   Twitter, Loom, WhatsApp — but iMessage, older Android, some email
//   clients, and a handful of CMS/upload widgets reject it. To hand
//   creators a "works literally everywhere" file, we transcode the
//   WebM to true H.264/AAC MP4 client-side using ffmpeg.wasm.
//
// Why client-side (no server):
//   Reelchain is browser-only by design — no per-user server cost, no
//   transcode queue to babysit, no upload bandwidth, works offline
//   after first load. The ~25MB ffmpeg core is heavy, but it's
//   downloaded once per browser session and cached for the rest of
//   the session via the dynamic-import + module-singleton pattern
//   below.
//
// Why dynamic import:
//   The eager bundle would balloon by 1MB+ if @ffmpeg/ffmpeg were
//   imported at module top-level. The MP4 button is opt-in — most
//   users will Download WebM and never touch this code. Dynamic
//   import keeps the eager bundle small AND keeps the cost of MP4
//   support OFF the critical path of every page load.
//
// SharedArrayBuffer requirement (the catch):
//   ffmpeg.wasm uses SharedArrayBuffer for its multi-threaded core.
//   Browsers expose SharedArrayBuffer ONLY when the page is in a
//   cross-origin-isolated context, which requires:
//     Cross-Origin-Opener-Policy: same-origin
//     Cross-Origin-Embedder-Policy: require-corp
//   See vercel.json at the repo root for the deploy-time config.
//   Local dev needs equivalent headers in vite.config (or a dev-only
//   plugin); without them, MP4 transcode is unavailable and the UI
//   gracefully hides the button. WebM still works in every supported
//   browser.

let ffmpegInstance: unknown | null = null;
let ffmpegLoadPromise: Promise<unknown> | null = null;

interface TranscodeArgs {
  webmBlob: Blob;
  onStatus?: (msg: string) => void;
  onProgress?: (pctZeroToOne: number) => void;
}

/**
 * Transcode a WebM blob to true H.264/AAC MP4 using ffmpeg.wasm. On
 * first call, lazy-loads the ~25MB ffmpeg core from a CDN; subsequent
 * calls reuse the loaded instance. Returns an MP4 Blob ready for
 * download.
 *
 * The output is a flat .mp4 with `+faststart` (moov atom at the front
 * so platforms can begin playback before the full file finishes
 * downloading). Encoder preset is `ultrafast` and CRF 23 — visually
 * indistinguishable from preview at the reel sizes Reelchain produces,
 * and ~2-4× faster than the default `medium` preset.
 *
 * @deprecated v0.20 — Phase 8 no longer uses the WebM→MP4 transcode
 * flow. The deterministic-export pipeline encodes MP4 directly via
 * WebCodecs (preferred) or ffmpeg.wasm raw-frame encoding
 * (fallback). This function is preserved for one release cycle for
 * any external code paths still calling it; it will be deleted in
 * v0.21. The ffmpeg.wasm loader pattern in this file is still used
 * by `exportFfmpegRawFrames.ts`.
 */
export async function transcodeWebmToMp4(args: TranscodeArgs): Promise<Blob> {
  const { webmBlob, onStatus, onProgress } = args;

  onStatus?.("Loading converter (one-time, ~25MB)…");

  // Dynamic imports — these are the lazy boundary. Anything imported
  // here lives in a separate chunk that the bundler emits as a
  // separately-loadable file. Webpack/Vite both honor this.
  const [ffmpegMod, utilMod] = await Promise.all([
    import("@ffmpeg/ffmpeg"),
    import("@ffmpeg/util"),
  ]);
  const FFmpegCtor = ffmpegMod.FFmpeg;
  const fetchFile = utilMod.fetchFile;
  const toBlobURL = utilMod.toBlobURL;

  if (!ffmpegInstance) {
    if (!ffmpegLoadPromise) {
      ffmpegLoadPromise = (async () => {
        const ffmpeg = new FFmpegCtor();
        // Load the WASM core from unpkg. For production, mirror these
        // to your own CDN (or self-host) for stability — unpkg is
        // generally reliable but adds a third-party dependency to your
        // critical export path. The exact ffmpeg-core version pinning
        // here matches the @ffmpeg/ffmpeg version range above.
        const baseURL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd";
        await ffmpeg.load({
          coreURL: await toBlobURL(
            `${baseURL}/ffmpeg-core.js`,
            "text/javascript",
          ),
          wasmURL: await toBlobURL(
            `${baseURL}/ffmpeg-core.wasm`,
            "application/wasm",
          ),
        });
        return ffmpeg;
      })();
    }
    ffmpegInstance = await ffmpegLoadPromise;
  }

  // Cast through unknown — @ffmpeg/ffmpeg's FFmpeg type isn't exported
  // in a way this TS strict config likes, so we keep it as unknown
  // and assert the methods we call.
  const ffmpeg = ffmpegInstance as {
    on(event: "progress", cb: (p: { progress: number }) => void): void;
    off(event: "progress", cb: (p: { progress: number }) => void): void;
    writeFile(name: string, data: Uint8Array): Promise<void>;
    exec(args: string[]): Promise<number>;
    readFile(name: string): Promise<Uint8Array | string>;
  };

  const progressHandler = ({ progress }: { progress: number }) => {
    // ffmpeg progress is reported as 0..1 of the total transcode work.
    // Clamp because some builds occasionally emit values slightly
    // outside the range.
    onProgress?.(Math.max(0, Math.min(1, progress)));
  };
  ffmpeg.on("progress", progressHandler);

  try {
    onStatus?.("Transcoding to MP4…");

    // Write the input WebM into ffmpeg's virtual filesystem. fetchFile
    // accepts Blob | File | URL | string and returns a Uint8Array.
    await ffmpeg.writeFile("input.webm", await fetchFile(webmBlob));

    // The transcode command. Notes on each flag:
    //   -i input.webm        the input we just wrote
    //   -c:v libx264         H.264 video codec (universal MP4 compat)
    //   -preset ultrafast    fastest x264 preset; quality is fine for
    //                        the source bitrate (4Mbps WebM in)
    //   -crf 23              constant rate factor. 23 is visually
    //                        indistinguishable from source for these
    //                        sizes. Lower = better and bigger.
    //   -c:a aac             AAC audio (universal MP4 compat)
    //   -b:a 128k            128kbps audio — plenty for voiceovers
    //   -movflags +faststart relocate the moov atom to the front so
    //                        platforms can stream-play before the full
    //                        file downloads. Costs a re-write pass at
    //                        the end of transcode; worth it.
    //   -y                   overwrite output if it exists (defensive
    //                        against re-running on the same instance)
    await ffmpeg.exec([
      "-i", "input.webm",
      "-c:v", "libx264",
      "-preset", "ultrafast",
      "-crf", "23",
      "-c:a", "aac",
      "-b:a", "128k",
      "-movflags", "+faststart",
      "-y",
      "output.mp4",
    ]);

    onStatus?.("Reading output…");
    const data = await ffmpeg.readFile("output.mp4");
    if (typeof data === "string") {
      throw new Error("ffmpeg returned text where binary was expected.");
    }
    // ffmpeg.wasm allocates its output in a SharedArrayBuffer when
    // multi-threading is enabled. The Blob constructor's BlobPart
    // type rejects SharedArrayBuffer-backed views (TS strict
    // catches this at compile time, browsers throw at runtime in
    // some environments). Copy the bytes into a fresh, plain
    // ArrayBuffer before handing them to Blob — this is one extra
    // O(n) memcpy per export, which is invisible next to the
    // transcode itself.
    const out = new ArrayBuffer(data.byteLength);
    new Uint8Array(out).set(data);
    return new Blob([out], { type: "video/mp4" });
  } finally {
    // Always detach the listener so a future transcode doesn't get
    // double-progress events (and so closures aren't held forever).
    try {
      ffmpeg.off("progress", progressHandler);
    } catch {
      /* ignore */
    }
  }
}

/**
 * Whether ffmpeg.wasm can run in this browser. Used by the UI to
 * disable the MP4 button gracefully on environments missing
 * SharedArrayBuffer (most commonly: pages without COOP/COEP headers,
 * older Safari, or any browser without WebAssembly).
 *
 * The check is structural, not behavioral — we don't actually try to
 * load ffmpeg here. That keeps the cost zero and avoids any spurious
 * network hit on page load.
 */
export function isMp4TranscodeSupported(): boolean {
  if (typeof WebAssembly === "undefined") return false;
  if (typeof SharedArrayBuffer === "undefined") return false;
  // crossOriginIsolated is the modern signal. Older browsers may
  // expose SharedArrayBuffer without it (and ffmpeg will work), so we
  // don't require crossOriginIsolated to be true — only that the
  // primitives exist.
  return true;
}
