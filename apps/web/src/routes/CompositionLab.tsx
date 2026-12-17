// v0.25.15 — Composition Lab.
//
// Dev-only verification surface for the (Composition × VisualSourceKind)
// matrix. Mounted at `/lab/compositions` and gated behind
// `import.meta.env.DEV` in the route registration so production
// bundles never include it.
//
// Why this exists: Phase 1 (preview correctness) and Phase 2 (export
// parity) both need a way to spot-check every meaningful matrix cell
// in a single scan. Doing it via real pieces means clicking through
// the 8-step planner every time and uploading fixture media — not a
// 30-second scan. The Lab fabricates one-scene `ContentPiece`s, runs
// each through the deterministic compositionRenderer + bakePlayerScript
// (the EXACT path AssembleStep takes), and lays the resulting iframes
// out in a CSS grid. Any rendering regression shows up visually within
// one scroll.
//
// Implementation notes:
//   - Each cell mounts an iframe at logical 1080×1920 and scales it
//     via `transform: scale(...)` to fit ~300px wide on screen. Same
//     sizing pattern as ReelPreview so the Lab matches what AssembleStep
//     shows for the same scene.
//   - Iframes use `sandbox="allow-scripts allow-same-origin"` so the
//     baked player script runs and its autoplay-on-click handler fires.
//     The Lab also kicks each master video into play() once the iframe
//     loads, so cells animate without user interaction.
//   - "Force taint mode" toggle is a UI-only no-op for Phase 1 — wired
//     so Phase 2's export-parity work can flip every iframe into a
//     simulated taint state in one click. The toggle's value is exposed
//     as a `data-force-taint` attribute on the body of every iframe so
//     export-pipeline tests can read it without rewiring the route.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  COLOR_THEMES,
  STYLE_PRESETS,
} from "@reelchain/shared";
import {
  buildLabPiece,
  LAB_ASSET_URLS,
  LAB_CELLS,
  LAB_TALKING_HEAD_URL,
  type LabCellSpec,
} from "../lib/labFixtures.ts";
import { renderPieceHtml, makeStoragePathContext } from "@reelchain/shared";
import { bakePlayerScript } from "../lib/bakePlayerScript.ts";
import {
  exportReelDeterministic,
  type SceneMetaEntry,
} from "../lib/deterministicExport.ts";

// Match ReelPreview — iframe is rendered at logical 1080×1920 and
// scaled down so a single cell sits comfortably in the grid without
// upscaling on retina displays.
const LOGICAL_WIDTH = 1080;
const LOGICAL_HEIGHT = 1920;
const VISIBLE_WIDTH = 300;
const VISIBLE_SCALE = VISIBLE_WIDTH / LOGICAL_WIDTH;
const VISIBLE_HEIGHT = LOGICAL_HEIGHT * VISIBLE_SCALE;

// Default theme + style — same values AssembleStep falls back to when
// no piece-level identity has been set.
const DEFAULT_THEME_ID = "gold-on-ink";
const DEFAULT_STYLE_ID = "brutalist";

/**
 * Build the iframe HTML for one Lab cell. Mirrors AssembleStep's
 * render path exactly (renderPieceHtml + bakePlayerScript) so what
 * the Lab shows is what production renders. Asset URLs in
 * `LAB_ASSET_URLS` are spliced into the RenderContext's `assetUrls`
 * map; relative paths in the rendered HTML never need to resolve
 * (the renderer always picks the URL from `assetUrls` when present).
 */
function buildCellHtml(spec: LabCellSpec, forceTaint: boolean): string {
  const piece = buildLabPiece(spec);
  const theme = COLOR_THEMES[DEFAULT_THEME_ID];
  const style = STYLE_PRESETS[DEFAULT_STYLE_ID];
  const displayFontId = style.fonts?.display ?? "Anton";
  const bodyFontId = style.fonts?.body ?? "Manrope";

  const ctx = makeStoragePathContext({
    style: { id: style.id, fonts: style.fonts },
    theme: {
      id: theme.id,
      ink: theme.ink,
      bone: theme.bone,
      accent: theme.accent,
      accentDeep: theme.accentDeep,
      accentGlow: theme.accentGlow,
    },
    displayFontId,
    bodyFontId,
  });
  // Override assetUrls with the Lab's static paths so <img> / <video>
  // tags in the rendered HTML point at /lab/* directly without going
  // through blobUrlForReel.
  ctx.assetUrls = LAB_ASSET_URLS;
  // Master video URL points at the same talking-head fixture as the
  // master clones — keeps single-source semantics intact.
  ctx.masterVideoUrl = LAB_TALKING_HEAD_URL;

  const rawHtml = renderPieceHtml(piece, ctx);
  const totalDurationSec = piece.storyboard.scenes.reduce(
    (a, s) => a + (Number(s.durationSec) || 0),
    0,
  );
  let html = bakePlayerScript({
    html: rawHtml,
    scenes: piece.storyboard.scenes,
    totalDurationSec,
  });
  // Phase 1 hook for Phase 2 — flag baked into the iframe body so
  // future export-parity work can read it without rewiring the route.
  // No behavior change today.
  if (forceTaint) {
    html = html.replace("<body>", '<body data-force-taint="true">');
  }
  return html;
}

interface CellProps {
  spec: LabCellSpec;
  forceTaint: boolean;
}

// v0.25.18 — Per-cell export state. The fabricated piece + iframe is
// passed straight into `exportReelDeterministic`; result blob renders
// inline below the cell.
type CellExportState =
  | { phase: "idle" }
  | { phase: "running"; progress: number; status: string }
  | { phase: "done"; blobUrl: string; mimeType: string; durationMs: number }
  | { phase: "error"; message: string };

// v0.25.18 — Lab exports are deliberately short. The brief calls for a
// fixed 3 seconds: long enough to verify scene cross-fade entrance for
// css-anim cells (most entrances finish under 600ms), short enough that
// every cell renders in well under a minute. For sequence cells, the
// scene's own duration drives the underlying scene timing — the export
// length is the floor of (cell scene duration, 3s) so we always see at
// least the first half of a sequence transition.
const LAB_EXPORT_DURATION_SEC = 3;

/**
 * One Lab cell — the iframe + the metadata + the verification
 * checklist. Memoised on the cell id + the taint toggle so toggling
 * doesn't rebuild every other cell.
 */
function Cell({ spec, forceTaint }: CellProps) {
  const html = useMemo(
    () => buildCellHtml(spec, forceTaint),
    [spec, forceTaint],
  );
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [exportState, setExportState] = useState<CellExportState>({
    phase: "idle",
  });
  // Cancel handle for the in-flight export. Reset on every fresh
  // export click so a new run can interrupt a previous one cleanly.
  const cancelRef = useRef<{ cancelled: boolean }>({ cancelled: false });

  // Auto-play the iframe's master video on load. The baked player
  // script's stage-click handler also covers this on user gesture,
  // but the Lab is meant to be a 30-second visual scan — the user
  // shouldn't have to click 50 cells.
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    const onLoad = () => {
      const doc = iframe.contentDocument;
      if (!doc) return;
      const video = doc.querySelector<HTMLVideoElement>("video#master");
      if (!video) return;
      // Play with .catch so mobile autoplay-block doesn't bubble an
      // unhandled-rejection — the page's "click to play" remains a
      // valid fallback.
      video.muted = true;
      video.play().catch(() => {});
    };
    iframe.addEventListener("load", onLoad);
    // Iframe might already be loaded by the time the effect runs.
    if (iframe.contentDocument?.readyState === "complete") onLoad();
    return () => iframe.removeEventListener("load", onLoad);
  }, [html]);

  // Revoke any blob URL the cell minted on unmount or replacement.
  useEffect(() => {
    return () => {
      if (exportState.phase === "done") {
        try {
          URL.revokeObjectURL(exportState.blobUrl);
        } catch {
          /* ignore — revoke is idempotent best-effort */
        }
      }
    };
    // Intentionally only the blob url drives revoke — phase changes
    // via the setter handle their own revoke first.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportState.phase === "done" ? exportState.blobUrl : null]);

  /**
   * Run an export against this cell's iframe. The Lab cell's iframe is
   * the stage source; the cell's fabricated piece supplies durations
   * and scene metadata. The CaptionOverlay path doesn't run because
   * the Lab page renders no `#export-caption-layer` element — the
   * orchestrator's overlay rasterize step finds nothing and skips,
   * which is the correct behavior for caption-less verification cells.
   */
  async function runExport() {
    const iframe = iframeRef.current;
    if (!iframe) return;
    // Pull master video out of the iframe contentDocument. Safe
    // because the Lab iframe is `sandbox="allow-scripts
    // allow-same-origin"` (same-origin reads permitted).
    const doc = iframe.contentDocument;
    const masterVideo = doc?.querySelector<HTMLVideoElement>("video#master");
    if (!doc || !masterVideo) {
      setExportState({
        phase: "error",
        message: "iframe master video not ready — wait a moment and retry.",
      });
      return;
    }
    // Revoke any previous output before we overwrite the state.
    if (exportState.phase === "done") {
      try {
        URL.revokeObjectURL(exportState.blobUrl);
      } catch {
        /* ignore */
      }
    }
    cancelRef.current = { cancelled: false };
    setExportState({
      phase: "running",
      progress: 0,
      status: "Starting export…",
    });

    // Build scenesMeta from the fabricated piece. Lab cells always
    // have exactly one scene; the duration is the cell spec's
    // durationSec (defaulting to 5s in buildLabPiece). The export
    // itself runs for LAB_EXPORT_DURATION_SEC — typically 3s — which
    // for most cells truncates the scene early. For sequence cells
    // with explicit shorter durations (3s) the scene fits exactly.
    const piece = buildLabPiece(spec);
    const totalSceneDur = piece.storyboard.scenes.reduce(
      (a, s) => a + (Number(s.durationSec) || 0),
      0,
    );
    const exportDur = Math.min(LAB_EXPORT_DURATION_SEC, totalSceneDur);
    const scenesMeta: SceneMetaEntry[] = [
      {
        index: 1,
        startSec: 0,
        // endSec exceeds export duration is fine — `forceAnimationStateAt`
        // and the frame loop both cap to scenesMeta.endSec naturally.
        endSec: totalSceneDur,
      },
    ];

    const startMs = Date.now();
    try {
      const result = await exportReelDeterministic({
        iframe,
        masterVideo,
        durationSec: exportDur,
        format: "webm", // WebM is fastest path for diagnostic output
        onProgress: (p) =>
          setExportState((prev) =>
            prev.phase === "running" ? { ...prev, progress: p } : prev,
          ),
        onStatus: (s) =>
          setExportState((prev) =>
            prev.phase === "running" ? { ...prev, status: s } : prev,
          ),
        cancelToken: cancelRef.current,
        // No CaptionOverlay in the Lab → setExportFrameTime is a no-op.
        // The orchestrator still calls it once per frame; that's fine.
        setExportFrameTime: () => {},
        scenesMeta,
        // Lab cells don't carry caption tracks; canvas-fallback is
        // never triggered.
        captionRendering: undefined,
      });
      const url = URL.createObjectURL(result.blob);
      setExportState({
        phase: "done",
        blobUrl: url,
        mimeType: result.mimeType,
        durationMs: Date.now() - startMs,
      });
    } catch (e) {
      setExportState({
        phase: "error",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  const isRunning = exportState.phase === "running";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: 12,
        border: "2px solid #0a0a0a",
        background: "#faf7f0",
      }}
    >
      <div style={{ fontFamily: "ui-monospace, monospace", fontSize: 11 }}>
        <span
          style={{
            background: "#0a0a0a",
            color: "#faf7f0",
            padding: "2px 6px",
            letterSpacing: "0.1em",
            textTransform: "uppercase",
          }}
        >
          {spec.composition}
        </span>{" "}
        <span style={{ color: "#0a0a0a" }}>{spec.label}</span>
      </div>
      <div
        style={{
          width: VISIBLE_WIDTH,
          height: VISIBLE_HEIGHT,
          position: "relative",
          background: "#000",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: LOGICAL_WIDTH,
            height: LOGICAL_HEIGHT,
            transformOrigin: "top left",
            transform: `scale(${VISIBLE_SCALE})`,
          }}
        >
          <iframe
            ref={iframeRef}
            srcDoc={html}
            sandbox="allow-scripts allow-same-origin"
            referrerPolicy="no-referrer"
            title={spec.label}
            style={{
              width: LOGICAL_WIDTH,
              height: LOGICAL_HEIGHT,
              border: 0,
              background: "#000",
              display: "block",
            }}
          />
        </div>
      </div>
      <ul
        style={{
          margin: 0,
          paddingLeft: 18,
          fontSize: 11,
          lineHeight: 1.4,
          color: "#0a0a0a",
        }}
      >
        {spec.checklist.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
      {/* v0.25.18 — Per-cell export. WebM, ~3 seconds, plays inline. */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 6,
          borderTop: "1px dashed #0a0a0a",
          paddingTop: 8,
        }}
      >
        <button
          type="button"
          disabled={isRunning}
          onClick={runExport}
          style={{
            fontFamily: "ui-monospace, monospace",
            fontSize: 11,
            background: isRunning ? "#888" : "#0a0a0a",
            color: "#faf7f0",
            padding: "6px 10px",
            border: "0",
            cursor: isRunning ? "wait" : "pointer",
            letterSpacing: "0.08em",
            textTransform: "uppercase",
          }}
        >
          {isRunning
            ? `Exporting… ${Math.round(exportState.progress * 100)}%`
            : "Export this cell (WebM, 3s)"}
        </button>
        {exportState.phase === "running" ? (
          <div
            style={{
              fontFamily: "ui-monospace, monospace",
              fontSize: 10,
              opacity: 0.7,
            }}
          >
            {exportState.status}
          </div>
        ) : null}
        {exportState.phase === "error" ? (
          <div
            style={{
              fontFamily: "ui-monospace, monospace",
              fontSize: 10,
              color: "#a51b00",
              wordBreak: "break-word",
            }}
          >
            export failed: {exportState.message}
          </div>
        ) : null}
        {exportState.phase === "done" ? (
          <>
            <video
              src={exportState.blobUrl}
              controls
              loop
              playsInline
              muted
              style={{
                width: VISIBLE_WIDTH,
                background: "#000",
                display: "block",
              }}
            />
            <div
              style={{
                fontFamily: "ui-monospace, monospace",
                fontSize: 10,
                opacity: 0.7,
              }}
            >
              {exportState.mimeType} ·{" "}
              {(exportState.durationMs / 1000).toFixed(1)}s wall-time
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Top-level Composition Lab page. Renders the cell grid plus a small
 * sticky header with the taint-mode toggle and the cell count.
 */
export function CompositionLab() {
  const [forceTaint, setForceTaint] = useState(false);

  return (
    <div
      style={{
        background: "#e8e8e8",
        minHeight: "100vh",
        fontFamily: "system-ui, -apple-system, sans-serif",
        color: "#0a0a0a",
      }}
    >
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 10,
          background: "#0a0a0a",
          color: "#faf7f0",
          padding: "12px 20px",
          display: "flex",
          alignItems: "center",
          gap: 16,
          borderBottom: "2px solid #e8b41b",
        }}
      >
        <div>
          <div
            style={{
              fontSize: 18,
              fontWeight: 800,
              letterSpacing: "0.04em",
              textTransform: "uppercase",
            }}
          >
            Reelchain Composition Lab
          </div>
          <div
            style={{
              fontFamily: "ui-monospace, monospace",
              fontSize: 11,
              opacity: 0.7,
            }}
          >
            {LAB_CELLS.length} cells · v0.25.15 · dev-only
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 12 }}>
          <label
            style={{
              fontFamily: "ui-monospace, monospace",
              fontSize: 11,
              display: "flex",
              alignItems: "center",
              gap: 6,
              cursor: "pointer",
            }}
            title="Phase 1 hook for Phase 2 — surfaces data-force-taint='true' on each iframe body. No behavior change today."
          >
            <input
              type="checkbox"
              checked={forceTaint}
              onChange={(e) => setForceTaint(e.target.checked)}
            />
            Force taint mode (no-op, Phase 2 hook)
          </label>
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gap: 16,
          padding: 20,
          // Mobile: 1 column. Desktop: as many ~330px columns as fit
          // in the viewport. minmax keeps cells from squashing below
          // VISIBLE_WIDTH + the cell's own padding/border.
          gridTemplateColumns: "repeat(auto-fill, minmax(330px, 1fr))",
        }}
      >
        {LAB_CELLS.map((spec) => (
          <Cell key={spec.id} spec={spec} forceTaint={forceTaint} />
        ))}
      </div>
    </div>
  );
}

export default CompositionLab;
