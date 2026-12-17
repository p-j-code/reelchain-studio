// v0.13 — Extract audio from a master video Blob, in-browser.
//
// Why this exists
// ───────────────
// Groq's Whisper endpoint (free-tier, used by transcribeWithGroq) caps
// uploads at 25 MB. Master videos shot on phones are routinely
// 50-200 MB. Sending the full file → 413 Payload Too Large.
//
// The audio track itself is tiny — a 60-second talking-head clip
// encodes to ~500 KB of Opus at 32 kbps, which is plenty for Whisper.
// So before sending to Groq, we extract just the audio.
//
// We use the same lazy-loaded ffmpeg.wasm instance that mp4Transcode.ts
// already wires up, so this adds no extra bundle weight on the export
// path — the WASM core is fetched once and shared between the two
// callers.
//
// Output format: webm/Opus mono 16 kHz. Whisper accepts webm directly.

let ffmpegInstance: unknown = null;
let ffmpegLoadPromise: Promise<unknown> | null = null;

interface ExtractAudioArgs {
  videoBlob: Blob;
  onStatus?: (msg: string) => void;
  onProgress?: (p: number) => void;
}

/**
 * Extract the audio track from a video Blob and return it as a
 * webm/Opus Blob suitable for sending to Whisper-style endpoints.
 *
 * Throws if ffmpeg fails to load or the video has no audio.
 */
export async function extractAudio({
  videoBlob,
  onStatus,
  onProgress,
}: ExtractAudioArgs): Promise<Blob> {
  onStatus?.("Loading audio extractor (one-time, ~25 MB)…");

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

  const ffmpeg = ffmpegInstance as {
    on(event: "progress", cb: (p: { progress: number }) => void): void;
    off(event: "progress", cb: (p: { progress: number }) => void): void;
    writeFile(name: string, data: Uint8Array): Promise<void>;
    exec(args: string[]): Promise<number>;
    readFile(name: string): Promise<Uint8Array | string>;
  };

  const progressHandler = ({ progress }: { progress: number }) => {
    onProgress?.(Math.max(0, Math.min(1, progress)));
  };
  ffmpeg.on("progress", progressHandler);

  // Pick a sensible input filename based on the blob's mime — ffmpeg
  // doesn't need the right extension to decode but it helps when the
  // input has multiple streams and ffmpeg has to pick a demuxer.
  const inputName = pickInputName(videoBlob.type);
  const outputName = "audio.webm";

  try {
    onStatus?.("Reading video…");
    await ffmpeg.writeFile(inputName, await fetchFile(videoBlob));

    onStatus?.("Extracting audio…");
    // Flags:
    //   -i <input>            input file
    //   -vn                   skip video stream entirely
    //   -ac 1                 mono (Whisper doesn't benefit from stereo)
    //   -ar 16000             16 kHz sample rate (Whisper's native rate)
    //   -c:a libopus          Opus codec — best quality-per-byte for speech
    //   -b:a 32k              32 kbps — plenty for speech transcription
    //   -application voip     tune Opus for speech (vs music)
    const code = await ffmpeg.exec([
      "-i",
      inputName,
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-c:a",
      "libopus",
      "-b:a",
      "32k",
      "-application",
      "voip",
      outputName,
    ]);
    if (code !== 0) {
      throw new Error(
        `ffmpeg audio extraction failed (exit code ${code}). The video may have no audio track.`,
      );
    }

    onStatus?.("Reading extracted audio…");
    const out = await ffmpeg.readFile(outputName);
    const u8 =
      typeof out === "string"
        ? new TextEncoder().encode(out)
        : (out as Uint8Array);
    if (u8.length === 0) {
      throw new Error("ffmpeg returned an empty audio file.");
    }
    return new Blob([u8.buffer as ArrayBuffer], { type: "audio/webm" });
  } finally {
    ffmpeg.off("progress", progressHandler);
  }
}

function pickInputName(mime: string): string {
  if (mime.startsWith("video/mp4")) return "input.mp4";
  if (mime.startsWith("video/quicktime")) return "input.mov";
  if (mime.startsWith("video/webm")) return "input.webm";
  if (mime.startsWith("video/")) return "input.mp4"; // best guess
  if (mime.startsWith("audio/")) return "input.audio";
  return "input.bin";
}
