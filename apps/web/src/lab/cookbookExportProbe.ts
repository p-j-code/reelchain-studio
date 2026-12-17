// v0.31.0p-parity (Item 2) — Cookbook export probe utility.
//
// Wraps `exportReelDeterministic` with a per-frame PNG capture path
// for the cookbook export-parity verification flow. Given a cell from
// `LAB_CELLS` that's already been mounted in an iframe (the
// CookbookParityPage handles mount + master-video bind), the probe:
//
//   1. Builds the piece from the cell spec
//   2. Computes scenesMeta (single-scene fixture, so trivial)
//   3. Runs `exportReelDeterministic` for the cell's duration
//      (default 3s = 90 frames at 30fps) with the new `onFrame` hook
//      installed
//   4. Per-frame, the `onFrame` hook checks whether the current
//      frame index is in the `framesToCapture` set. If yes, it
//      copies the canvas to a PNG Blob (preserving full pixel
//      fidelity for visual inspection — the spec explicitly forbids
//      JPEG compression on parity captures since the cards being
//      verified include subtle features like the news-variant grain
//      overlay where compression artifacts would obscure the
//      failure mode being looked for).
//   5. Returns a ProbeResult containing the captured frames plus
//      diagnostic metadata for the report.
//
// The probe is NOT a React component. It's a callable utility so the
// Lab UI page (CookbookParityPage.tsx) can fire it on a "Probe
// export" button click and render results in its own layout. The
// page owns iframe + master-video lifecycle; the probe owns the
// per-frame capture pipeline.
//
// Why this lives under apps/web/src/lab/ (a new directory) rather
// than apps/web/src/lib/: the lib/ tree is for production code paths
// that ship with the user's reels (export, render, blob storage,
// etc.). lab/ is exclusively development / diagnostic surfaces —
// only the CompositionLab + CookbookParityPage routes ever pull
// from it. Keeping the boundary clean means a future bundle-size
// pass can confidently tree-shake the lab/ tree out of the user-
// facing build.

import {
  LAB_CELLS,
  type LabCellSpec,
  buildLabPiece,
} from "../lib/labFixtures.ts";
import {
  exportReelDeterministic,
  type SceneMetaEntry,
} from "../lib/deterministicExport.ts";

/** A single captured frame: the index, its logical timestamp, and the
 *  PNG blob. The blob URL is NOT pre-allocated — callers that want to
 *  display the frame in <img src=…> create a blob URL on demand
 *  (`URL.createObjectURL(frame.blob)`) and revoke it when done. */
export interface ProbeFrameRecord {
  /** 0-based frame index within the probe's export. */
  frameIndex: number;
  /** Logical timestamp in seconds (= frameIndex / fps). */
  timestampSec: number;
  /** The captured frame as a PNG Blob. */
  blob: Blob;
}

/** Outcome of one probe run. `frames` may be empty when the cell
 *  fails to export (errors populated, exportBlob undefined). */
export interface ProbeResult {
  /** The lab cell id that was probed. */
  cellId: string;
  /** The cell's resolved label (mirrored from LAB_CELLS for the report). */
  cellLabel: string;
  /** Total frames the export rendered (typically 90 for a 3s × 30fps cell). */
  totalFrames: number;
  /** FPS used for the export. */
  fps: number;
  /** Captured frames, ordered by frameIndex ascending. */
  frames: ProbeFrameRecord[];
  /** The complete export blob (webm or mp4 depending on `format`). */
  exportBlob: Blob | null;
  /** Mime type of `exportBlob`. */
  exportMimeType: string | null;
  /** Wall-clock duration of the probe run in ms. */
  durationMs: number;
  /** Any non-fatal errors encountered during the probe. Fatal errors
   *  are thrown directly. */
  errors: string[];
}

/** Options passed to `probeCookbookExport`. */
export interface ProbeOptions {
  /** Lab cell id. Must exist in LAB_CELLS with category === "cookbook-parity". */
  cellId: string;
  /** Mounted iframe containing the cell's piece HTML. Caller is
   *  responsible for ensuring the iframe is fully loaded (load event
   *  fired, master video element present) before invoking. */
  iframe: HTMLIFrameElement;
  /** The master <video> element inside the iframe. Caller resolves
   *  this from the iframe's contentDocument. */
  masterVideo: HTMLVideoElement;
  /** Which frame indices to capture as PNG. Defaults to the 5
   *  canonical inspection frames from the parity checklist (9, 27,
   *  36, 60, 81 — covering pre-entrance, mid-entrance, just-past-
   *  entrance, settled-state, and late-scene). Pass `"all"` to
   *  capture every frame (warning: ~5MB per PNG × 90 frames =
   *  hundreds of MB of memory; only for one-off deep dives). */
  framesToCapture?: ReadonlySet<number> | readonly number[] | "all";
  /** Wall-clock cap on captures to defensively prevent OOM if a
   *  custom set is supplied. Default 30. */
  maxCaptures?: number;
  /** Output video format. Defaults to "webm" (faster, smaller) since
   *  the probe is a diagnostic tool — the captured PNGs are the real
   *  deliverable, not the encoded video. */
  format?: "mp4" | "webm";
  /** Frames per second. Defaults to 30 (matching production). */
  fps?: number;
  /** Logical export dimensions. Default 1080×1920. */
  width?: number;
  height?: number;
  onProgress?: (frac: number) => void;
  onStatus?: (msg: string) => void;
  cancelToken?: { cancelled: boolean };
}

/** The canonical 5 inspection frames for the parity checklist
 *  (`docs/cookbook-export-parity-checklist.md`).
 *
 *  - frame 9 (0.30s) — most entrances haven't started yet
 *  - frame 27 (0.90s) — most entrances are mid-keyframe
 *  - frame 36 (1.20s) — most entrances have just settled
 *  - frame 60 (2.00s) — fully settled state
 *  - frame 81 (2.70s) — late scene, any infinite loops have cycled
 *
 *  Exported so the Lab UI can show the frame indices it captures
 *  alongside each captured PNG.
 */
export const DEFAULT_INSPECTION_FRAMES: ReadonlySet<number> = new Set([
  9, 27, 36, 60, 81,
]);

/** Find a cookbook-parity cell by id. Returns null if the id isn't
 *  registered or isn't in the cookbook-parity category. */
export function findCookbookParityCell(cellId: string): LabCellSpec | null {
  const cell = LAB_CELLS.find((c) => c.id === cellId);
  if (!cell) return null;
  if (cell.category !== "cookbook-parity") return null;
  return cell;
}

/** List all cookbook-parity cells. Used by the Lab page to populate
 *  the grid. */
export function listCookbookParityCells(): LabCellSpec[] {
  return LAB_CELLS.filter((c) => c.category === "cookbook-parity");
}

/**
 * Run an export probe on a single cookbook-parity cell.
 *
 * Throws on fatal errors (cell not found, iframe not ready, export
 * throws). Non-fatal per-frame capture errors are accumulated into
 * `result.errors` and the run continues.
 */
export async function probeCookbookExport(
  opts: ProbeOptions,
): Promise<ProbeResult> {
  const {
    cellId,
    iframe,
    masterVideo,
    framesToCapture = DEFAULT_INSPECTION_FRAMES,
    maxCaptures = 30,
    format = "webm",
    fps = 30,
    width = 1080,
    height = 1920,
    onProgress,
    onStatus,
    cancelToken,
  } = opts;

  const cell = findCookbookParityCell(cellId);
  if (!cell) {
    throw new Error(
      `probeCookbookExport: unknown cookbook-parity cell "${cellId}". ` +
        `Cell must exist in LAB_CELLS and have category === "cookbook-parity".`,
    );
  }

  // Resolve the frame-capture predicate from the option's polymorphic
  // shape. Capturing as a Set lets the per-frame hook do an O(1)
  // lookup instead of scanning an array each frame.
  let captureSet: Set<number> | "all";
  if (framesToCapture === "all") {
    captureSet = "all";
  } else if (framesToCapture instanceof Set) {
    captureSet = new Set(framesToCapture);
  } else {
    captureSet = new Set(framesToCapture);
  }

  // Build the piece + scenesMeta. Mirrors the same path
  // CompositionLab uses for its inline export, so the probe captures
  // EXACTLY what the user would get from the live lab cell — no
  // divergence in scenesMeta shape, duration computation, or piece
  // identity.
  const piece = buildLabPiece(cell);
  const totalSceneDur = piece.storyboard.scenes.reduce(
    (a, s) => a + (Number(s.durationSec) || 0),
    0,
  );
  const durationSec = totalSceneDur;
  const totalFrames = Math.round(durationSec * fps);

  const scenesMeta: SceneMetaEntry[] = [
    {
      index: 1,
      startSec: 0,
      // The single-scene fixture's endSec is the full duration;
      // forceAnimationStateAt clamps progress against this naturally.
      endSec: totalSceneDur,
    },
  ];

  // Frame capture state. Building the array in `onFrame` keeps frame
  // order ascending because the export loop runs frames sequentially
  // (i = 0, 1, 2, … totalFrames-1) and `await onFrame(i, canvas)`
  // serializes the capture before the next frame's compositing
  // begins.
  const frames: ProbeFrameRecord[] = [];
  const errors: string[] = [];

  // Pre-compute whether a given frame index should be captured.
  // Hoisting this avoids re-checking the polymorphic captureSet
  // shape on every frame.
  const shouldCapture = (i: number): boolean => {
    if (captureSet === "all") return true;
    return captureSet.has(i);
  };

  const startMs = Date.now();
  onStatus?.("Probing export…");

  try {
    const result = await exportReelDeterministic({
      iframe,
      masterVideo,
      durationSec,
      format,
      fps,
      width,
      height,
      onProgress,
      onStatus,
      cancelToken,
      // No CaptionOverlay in the lab → no-op. The orchestrator still
      // calls this once per frame; an empty function satisfies the
      // contract with zero cost.
      setExportFrameTime: () => {},
      scenesMeta,
      // No caption track in lab cells; canvas fallback never fires.
      captionRendering: undefined,
      // The probe hook. Per-frame: check if this frame index should
      // be captured, and if so snapshot the canvas to a PNG blob.
      onFrame: async (frameIndex, canvas) => {
        if (!shouldCapture(frameIndex)) return;
        if (frames.length >= maxCaptures) {
          // First time we hit the cap, log it. Subsequent frames
          // silently skip — don't spam errors.
          if (
            !errors.some((e) => e.startsWith("maxCaptures reached"))
          ) {
            errors.push(
              `maxCaptures reached (${maxCaptures}). Subsequent ` +
                `frames in captureSet were skipped. Raise ` +
                `\`maxCaptures\` or narrow \`framesToCapture\` to ` +
                `collect more frames.`,
            );
          }
          return;
        }
        try {
          const blob = await canvasToBlobPng(canvas);
          frames.push({
            frameIndex,
            timestampSec: frameIndex / fps,
            blob,
          });
        } catch (frameErr) {
          errors.push(
            `Frame ${frameIndex} capture failed: ` +
              (frameErr instanceof Error
                ? frameErr.message
                : String(frameErr)),
          );
        }
      },
    });

    return {
      cellId,
      cellLabel: cell.label,
      totalFrames,
      fps,
      frames,
      exportBlob: result.blob,
      exportMimeType: result.mimeType,
      durationMs: Date.now() - startMs,
      errors,
    };
  } catch (exportErr) {
    // Fatal export failure. Still return a result so the UI can
    // render the partial captures (some frames may have been
    // grabbed before the failure) plus the error message. Don't
    // re-throw — the probe is a diagnostic tool and surfacing the
    // error in the result is more useful than aborting.
    errors.push(
      "Export threw: " +
        (exportErr instanceof Error
          ? exportErr.message
          : String(exportErr)),
    );
    return {
      cellId,
      cellLabel: cell.label,
      totalFrames,
      fps,
      frames,
      exportBlob: null,
      exportMimeType: null,
      durationMs: Date.now() - startMs,
      errors,
    };
  }
}

/**
 * Convert a `<canvas>` to a PNG Blob via the standard `toBlob` API.
 *
 * Wrapped as a promise so the probe's `onFrame` hook (which is
 * async) can `await` the conversion before letting the export loop
 * proceed to the next frame. This serialization is critical: if the
 * next frame begins compositing before `toBlob` reads the pixels,
 * the captured PNG would be a mix of the current frame's late
 * compositing AND the next frame's early compositing.
 *
 * The `1.0` quality argument is a no-op for PNG (PNG is lossless),
 * but stating it explicitly documents intent. Browsers ignore it
 * for the PNG mime type.
 */
function canvasToBlobPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(
            new Error(
              "canvas.toBlob returned null — canvas may be tainted " +
                "(cross-origin content) or zero-sized.",
            ),
          );
          return;
        }
        resolve(blob);
      },
      "image/png",
      1.0,
    );
  });
}

/**
 * Package a set of ProbeResults into a downloadable ZIP-equivalent
 * structure for the report. Caller is responsible for actually
 * zipping (e.g., via JSZip if a bundle is wanted) — this helper
 * just produces the `(filename, blob)` pairs the zip would contain.
 *
 * Output layout:
 *   - `report.json` — structured probe metadata for every cell
 *   - `frames/{cellId}/frame-{index}-t{timestampSec}.png` per captured frame
 *   - `exports/{cellId}.{ext}` — the full export blob per cell
 *
 * The Lab UI uses this to assemble a downloadable artifact for
 * sharing with the parity report.
 */
export function describeProbeArtifacts(
  results: ReadonlyArray<ProbeResult>,
): Array<{ filename: string; blob: Blob }> {
  const out: Array<{ filename: string; blob: Blob }> = [];
  const report = {
    generatedAt: new Date().toISOString(),
    cells: results.map((r) => ({
      cellId: r.cellId,
      cellLabel: r.cellLabel,
      totalFrames: r.totalFrames,
      fps: r.fps,
      capturedFrameIndices: r.frames.map((f) => f.frameIndex),
      exportMimeType: r.exportMimeType,
      durationMs: r.durationMs,
      errors: r.errors,
    })),
  };
  out.push({
    filename: "report.json",
    blob: new Blob([JSON.stringify(report, null, 2)], {
      type: "application/json",
    }),
  });
  for (const r of results) {
    for (const f of r.frames) {
      // Pad frame index so filenames sort naturally
      // (frame-009-t0.30.png before frame-027-t0.90.png).
      const idxStr = String(f.frameIndex).padStart(3, "0");
      const tStr = f.timestampSec.toFixed(2);
      out.push({
        filename: `frames/${r.cellId}/frame-${idxStr}-t${tStr}.png`,
        blob: f.blob,
      });
    }
    if (r.exportBlob && r.exportMimeType) {
      const ext = r.exportMimeType.includes("webm")
        ? "webm"
        : r.exportMimeType.includes("mp4")
          ? "mp4"
          : "bin";
      out.push({
        filename: `exports/${r.cellId}.${ext}`,
        blob: r.exportBlob,
      });
    }
  }
  return out;
}
