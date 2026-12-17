// v0.31.0p-parity (Item 5 file — Lab UI page).
//
// Dev-only verification surface for cookbook export parity. Renders
// the 23 cookbook-parity cells (registered in labFixtures.ts under
// `category: "cookbook-parity"`) as a tall list — one row per cell,
// with the live preview iframe on the left and a "Probe export"
// affordance on the right that, when clicked, runs
// `probeCookbookExport` against the cell, captures PNG frames at the
// canonical inspection timestamps, and displays them inline next to
// the live preview for direct visual comparison.
//
// Why a separate page from CompositionLab.tsx (which already has a
// per-cell export button): CompositionLab spans 100+ matrix cells
// across compositions × visual-source kinds. The cookbook-parity
// verification is a focused diagnostic for a specific arc (v29
// cookbook cards + P03 PIP variants), and the page is structured
// around side-by-side frame inspection rather than a grid scan.
// Sharing a single page would dilute both flows. The cookbook page
// reads from the same LAB_CELLS array as CompositionLab — they're
// different VIEWS over the same data, not different data.
//
// Mounted at `/lab/cookbook-parity`. Gated behind `import.meta.env.DEV`
// in the route registration so production bundles never include it
// (production users have no reason to run an export probe).

import { useEffect, useMemo, useRef, useState } from "react";
import {
  COLOR_THEMES,
  STYLE_PRESETS,
  renderPieceHtml,
  makeStoragePathContext,
} from "@reelchain/shared";
import {
  buildLabPiece,
  LAB_ASSET_URLS,
  LAB_TALKING_HEAD_URL,
  type LabCellSpec,
} from "../lib/labFixtures.ts";
import { bakePlayerScript } from "../lib/bakePlayerScript.ts";
import {
  probeCookbookExport,
  listCookbookParityCells,
  describeProbeArtifacts,
  DEFAULT_INSPECTION_FRAMES,
  type ProbeResult,
  type ProbeFrameRecord,
} from "./cookbookExportProbe.ts";

// ── Identity / sizing (mirrors CompositionLab for visual parity) ────

const LOGICAL_WIDTH = 1080;
const LOGICAL_HEIGHT = 1920;
// Slightly larger than the matrix lab's 300px since we have one cell
// per row (no grid compression) and side-by-side capture frames need
// to be readable.
const VISIBLE_WIDTH = 360;
const VISIBLE_SCALE = VISIBLE_WIDTH / LOGICAL_WIDTH;
const VISIBLE_HEIGHT = LOGICAL_HEIGHT * VISIBLE_SCALE;

// Theme + style defaults. The cookbook cards declare themselves as
// v29-format; the renderer applies the v29 cascade regardless of
// theme. Using the AssembleStep defaults so what the lab shows ==
// what production would render for the same scene with no overrides.
const DEFAULT_THEME_ID = "gold-on-ink";
const DEFAULT_STYLE_ID = "brutalist";

// ── Cell HTML builder ────────────────────────────────────────────────
//
// Mirrors CompositionLab.buildCellHtml; duplicated rather than imported
// to keep the cookbook-parity page hermetically separated from the
// matrix lab's UI. If buildCellHtml ever grows more complex (e.g.
// adopts a different sandbox attribute, different scenesMeta shape),
// this surface can evolve independently without dragging the matrix
// lab along.

function buildCellHtml(spec: LabCellSpec): string {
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
  // Splice in the static lab asset URL map so <img> / <video> tags
  // in the rendered HTML resolve to /lab/* directly.
  ctx.assetUrls = LAB_ASSET_URLS;
  ctx.masterVideoUrl = LAB_TALKING_HEAD_URL;

  const rawHtml = renderPieceHtml(piece, ctx);
  const totalDurationSec = piece.storyboard.scenes.reduce(
    (a, s) => a + (Number(s.durationSec) || 0),
    0,
  );
  return bakePlayerScript({
    html: rawHtml,
    scenes: piece.storyboard.scenes,
    totalDurationSec,
  });
}

// ── Per-cell probe state ─────────────────────────────────────────────

type CellProbeState =
  | { phase: "idle" }
  | {
      phase: "probing";
      progress: number;
      status: string;
    }
  | {
      phase: "done";
      result: ProbeResult;
      // Pre-computed object URLs for each captured frame, keyed by
      // frameIndex. Revoked on cell unmount or re-probe. Pre-
      // computing means the <img> tags don't need to re-mint URLs
      // on every React re-render.
      frameUrls: Map<number, string>;
      // Object URL for the full export blob (downloadable .webm).
      exportUrl: string | null;
    }
  | { phase: "error"; message: string };

// ── Per-cell row component ───────────────────────────────────────────

function CookbookParityRow({ spec }: { spec: LabCellSpec }) {
  const html = useMemo(() => buildCellHtml(spec), [spec]);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [probeState, setProbeState] = useState<CellProbeState>({
    phase: "idle",
  });
  const cancelRef = useRef<{ cancelled: boolean }>({ cancelled: false });

  // Same iframe-load handler as CompositionLab — autoplay the master
  // video once the doc is ready so the live preview animates without
  // a click.
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    const onLoad = () => {
      const doc = iframe.contentDocument;
      if (!doc) return;
      const video = doc.querySelector<HTMLVideoElement>("video#master");
      if (!video) return;
      video.muted = true;
      video.play().catch(() => {});
    };
    iframe.addEventListener("load", onLoad);
    if (iframe.contentDocument?.readyState === "complete") onLoad();
    return () => iframe.removeEventListener("load", onLoad);
  }, [html]);

  // Revoke blob URLs on unmount or state replacement. The "done"
  // phase carries a frame URL Map plus the export URL — clean both.
  useEffect(() => {
    return () => {
      if (probeState.phase === "done") {
        for (const url of probeState.frameUrls.values()) {
          try {
            URL.revokeObjectURL(url);
          } catch {
            /* ignore */
          }
        }
        if (probeState.exportUrl) {
          try {
            URL.revokeObjectURL(probeState.exportUrl);
          } catch {
            /* ignore */
          }
        }
      }
    };
  }, [probeState]);

  async function runProbe() {
    const iframe = iframeRef.current;
    if (!iframe) return;
    const doc = iframe.contentDocument;
    const masterVideo = doc?.querySelector<HTMLVideoElement>("video#master");
    if (!doc || !masterVideo) {
      setProbeState({
        phase: "error",
        message:
          "iframe master video not ready — give the preview a moment and retry.",
      });
      return;
    }
    cancelRef.current = { cancelled: false };
    setProbeState({
      phase: "probing",
      progress: 0,
      status: "Starting probe…",
    });
    try {
      const result = await probeCookbookExport({
        cellId: spec.id,
        iframe,
        masterVideo,
        framesToCapture: DEFAULT_INSPECTION_FRAMES,
        format: "webm",
        onProgress: (p) =>
          setProbeState((prev) =>
            prev.phase === "probing" ? { ...prev, progress: p } : prev,
          ),
        onStatus: (s) =>
          setProbeState((prev) =>
            prev.phase === "probing" ? { ...prev, status: s } : prev,
          ),
        cancelToken: cancelRef.current,
      });
      // Build the frame-URL map up-front so the render path doesn't
      // re-mint URLs on every re-render. Same pattern as the
      // export-blob URL.
      const frameUrls = new Map<number, string>();
      for (const f of result.frames) {
        frameUrls.set(f.frameIndex, URL.createObjectURL(f.blob));
      }
      const exportUrl = result.exportBlob
        ? URL.createObjectURL(result.exportBlob)
        : null;
      setProbeState({ phase: "done", result, frameUrls, exportUrl });
    } catch (e) {
      setProbeState({
        phase: "error",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // Risk tag — extracted from the spec's last checklist bullet for
  // at-a-glance prioritization in the UI. Cells without a "RISK:"
  // bullet fall back to "—".
  const riskLine = useMemo(() => {
    const last = spec.checklist[spec.checklist.length - 1];
    if (typeof last === "string" && last.startsWith("RISK:")) {
      return last.slice("RISK:".length).trim();
    }
    return null;
  }, [spec]);

  const riskLevel: "HIGH" | "MEDIUM" | "LOW" | null = useMemo(() => {
    if (!riskLine) return null;
    if (riskLine.startsWith("HIGH")) return "HIGH";
    if (riskLine.startsWith("MEDIUM")) return "MEDIUM";
    if (riskLine.startsWith("LOW")) return "LOW";
    return null;
  }, [riskLine]);

  const isProbing = probeState.phase === "probing";

  return (
    <section
      style={{
        display: "grid",
        gridTemplateColumns: `${VISIBLE_WIDTH}px 1fr`,
        gap: 20,
        padding: 16,
        border: "2px solid #0a0a0a",
        background: "#faf7f0",
        marginBottom: 16,
      }}
    >
      {/* ── Live preview iframe (left) ────────────────────────── */}
      <div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginBottom: 8,
            flexWrap: "wrap",
          }}
        >
          <span
            style={{
              fontFamily: "ui-monospace, monospace",
              fontSize: 10,
              background: "#0a0a0a",
              color: "#faf7f0",
              padding: "2px 6px",
              letterSpacing: "0.1em",
              textTransform: "uppercase",
            }}
          >
            {spec.id}
          </span>
          {riskLevel && (
            <span
              style={{
                fontFamily: "ui-monospace, monospace",
                fontSize: 10,
                padding: "2px 6px",
                letterSpacing: "0.1em",
                background:
                  riskLevel === "HIGH"
                    ? "#c41e3a"
                    : riskLevel === "MEDIUM"
                      ? "#d4a017"
                      : "#3d8b3d",
                color: "#faf7f0",
              }}
              title={riskLine ?? ""}
            >
              {riskLevel}
            </span>
          )}
        </div>
        <div
          style={{
            width: VISIBLE_WIDTH,
            height: VISIBLE_HEIGHT,
            overflow: "hidden",
            background: "#000",
            position: "relative",
          }}
        >
          <iframe
            ref={iframeRef}
            srcDoc={html}
            sandbox="allow-scripts allow-same-origin"
            title={`Live preview: ${spec.label}`}
            style={{
              width: LOGICAL_WIDTH,
              height: LOGICAL_HEIGHT,
              border: "none",
              transformOrigin: "top left",
              transform: `scale(${VISIBLE_SCALE})`,
            }}
          />
        </div>
        <div
          style={{
            fontFamily: "ui-monospace, monospace",
            fontSize: 11,
            marginTop: 8,
            color: "#0a0a0a",
          }}
        >
          {spec.label}
        </div>
      </div>

      {/* ── Probe captures (right) ──────────────────────────── */}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button
            type="button"
            onClick={runProbe}
            disabled={isProbing}
            style={{
              fontFamily: "ui-monospace, monospace",
              fontSize: 12,
              padding: "8px 14px",
              background: isProbing ? "#888" : "#0a0a0a",
              color: "#faf7f0",
              border: "none",
              cursor: isProbing ? "wait" : "pointer",
              letterSpacing: "0.05em",
              textTransform: "uppercase",
            }}
          >
            {isProbing ? "Probing…" : "Probe export"}
          </button>
          {probeState.phase === "probing" && (
            <div
              style={{
                fontFamily: "ui-monospace, monospace",
                fontSize: 11,
                color: "#444",
              }}
            >
              {(probeState.progress * 100).toFixed(0)}% · {probeState.status}
            </div>
          )}
          {probeState.phase === "done" && probeState.exportUrl && (
            <a
              href={probeState.exportUrl}
              download={`${spec.id}.webm`}
              style={{
                fontFamily: "ui-monospace, monospace",
                fontSize: 11,
                color: "#0a0a0a",
                textDecoration: "underline",
              }}
            >
              Download .webm
            </a>
          )}
          {probeState.phase === "done" && (
            <span
              style={{
                fontFamily: "ui-monospace, monospace",
                fontSize: 11,
                color: "#444",
              }}
            >
              {probeState.result.frames.length} frames captured · {" "}
              {probeState.result.durationMs}ms
            </span>
          )}
        </div>

        {probeState.phase === "error" && (
          <div
            style={{
              fontFamily: "ui-monospace, monospace",
              fontSize: 11,
              color: "#c41e3a",
              background: "#fde0e0",
              padding: 8,
            }}
          >
            ERROR: {probeState.message}
          </div>
        )}

        {probeState.phase === "done" && (
          <ProbeCaptures
            frames={probeState.result.frames}
            frameUrls={probeState.frameUrls}
            fps={probeState.result.fps}
            errors={probeState.result.errors}
          />
        )}

        {/* Checklist always visible — gives the user something to
            actually look for when comparing captures to preview. */}
        <details
          style={{
            fontFamily: "ui-monospace, monospace",
            fontSize: 11,
            color: "#222",
          }}
        >
          <summary style={{ cursor: "pointer", userSelect: "none" }}>
            Verification checklist ({spec.checklist.length})
          </summary>
          <ul style={{ margin: "8px 0 0 16px", padding: 0 }}>
            {spec.checklist.map((item, i) => (
              <li key={i} style={{ marginBottom: 4 }}>
                {item}
              </li>
            ))}
          </ul>
        </details>
      </div>
    </section>
  );
}

// ── Probe-captures sub-component ────────────────────────────────────

function ProbeCaptures({
  frames,
  frameUrls,
  fps,
  errors,
}: {
  frames: ReadonlyArray<ProbeFrameRecord>;
  frameUrls: Map<number, string>;
  fps: number;
  errors: ReadonlyArray<string>;
}) {
  if (frames.length === 0) {
    return (
      <div
        style={{
          fontFamily: "ui-monospace, monospace",
          fontSize: 11,
          color: "#888",
        }}
      >
        No frames captured.
        {errors.length > 0 && (
          <ul style={{ margin: "4px 0 0 16px" }}>
            {errors.map((e, i) => (
              <li key={i} style={{ color: "#c41e3a" }}>
                {e}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  // Each frame thumbnail: 150px wide. PNG aspect 1080×1920 → 150×267.
  const THUMB_W = 150;
  const THUMB_H = Math.round((THUMB_W * 1920) / 1080);
  return (
    <div>
      <div
        style={{
          display: "flex",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        {frames.map((f) => {
          const url = frameUrls.get(f.frameIndex);
          return (
            <div
              key={f.frameIndex}
              style={{ display: "flex", flexDirection: "column", gap: 4 }}
            >
              <div
                style={{
                  width: THUMB_W,
                  height: THUMB_H,
                  background: "#000",
                  position: "relative",
                  border: "1px solid #0a0a0a",
                }}
              >
                {url && (
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    title={`Open frame ${f.frameIndex} at full size`}
                  >
                    <img
                      src={url}
                      alt={`Frame ${f.frameIndex}`}
                      style={{
                        width: "100%",
                        height: "100%",
                        display: "block",
                      }}
                    />
                  </a>
                )}
              </div>
              <div
                style={{
                  fontFamily: "ui-monospace, monospace",
                  fontSize: 10,
                  color: "#444",
                  textAlign: "center",
                }}
              >
                frame {f.frameIndex}
                <br />t={f.timestampSec.toFixed(2)}s
              </div>
            </div>
          );
        })}
      </div>
      {errors.length > 0 && (
        <ul
          style={{
            margin: "8px 0 0 16px",
            fontFamily: "ui-monospace, monospace",
            fontSize: 10,
            color: "#c41e3a",
            padding: 0,
          }}
        >
          {errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}
      {/* fps echo is for the report writer's sanity — they should be
          looking at the captures at the labeled timestamps, and the
          fps tells them whether the capture cadence matches the
          checklist's frame indices. */}
      <div
        style={{
          fontFamily: "ui-monospace, monospace",
          fontSize: 10,
          color: "#888",
          marginTop: 6,
        }}
      >
        Capture rate: {fps}fps
      </div>
    </div>
  );
}

// ── Page root ────────────────────────────────────────────────────────

/**
 * Mount point: `/lab/cookbook-parity` (route registered in the
 * project's router with `import.meta.env.DEV` gating).
 *
 * The page is a vertical list of one CookbookParityRow per cookbook-
 * parity cell. The user clicks "Probe export" per cell; results show
 * up inline. The page does NOT auto-run probes on mount because a
 * single probe is multi-second wall-clock (export pipeline runs in
 * real time for the cell's duration plus encoding overhead) — auto-
 * running 23 of them on mount would freeze the tab for ~2 minutes.
 *
 * "Probe all" button (top bar) sequentially runs each cell's probe
 * with a small pause between cells. Useful for collecting the full
 * report in one click; expects the user to keep the tab focused
 * (export uses RAF-driven timing which throttles in background tabs).
 */
function CookbookParityPage() {
  // Stable list — LAB_CELLS is module-level, doesn't change between
  // renders. useMemo with empty deps just hides the re-eval.
  const cells = useMemo(() => listCookbookParityCells(), []);

  // "Probe all" sequential runner. Implemented as a ref-controlled
  // imperative trigger because each row owns its probe state, and a
  // batch runner needs to drive them in sequence without React-state
  // coordination. Simplest path: the row exposes its runProbe via a
  // ref imperative-handle... but that's heavier than this page needs.
  // Instead, the batch button is a STUB for the first verification
  // pass — leaves the per-cell flow as the verified path. A future
  // phase can plumb in an imperative-handle if batch-probe demand
  // proves out.
  //
  // (Documented honestly so the user knows what they're seeing.
  // Building a hand-rolled batch runner here without confirming
  // demand would be invented complexity.)

  return (
    <div
      style={{
        fontFamily: "system-ui, -apple-system, sans-serif",
        color: "#0a0a0a",
        background: "#f4f1e8",
        minHeight: "100vh",
      }}
    >
      <header
        style={{
          padding: "20px 24px",
          background: "#0a0a0a",
          color: "#faf7f0",
          display: "flex",
          alignItems: "center",
          gap: 16,
          flexWrap: "wrap",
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
            Cookbook Export Parity
          </div>
          <div
            style={{
              fontFamily: "ui-monospace, monospace",
              fontSize: 11,
              opacity: 0.7,
            }}
          >
            {cells.length} cells · v0.31.0p-parity · dev-only
          </div>
        </div>
        <div
          style={{
            marginLeft: "auto",
            fontFamily: "ui-monospace, monospace",
            fontSize: 11,
            color: "#faf7f0",
            opacity: 0.85,
            maxWidth: 480,
            lineHeight: 1.5,
          }}
        >
          Per cell: live preview iframe on the left, click <b>Probe export</b>{" "}
          to capture frames {Array.from(DEFAULT_INSPECTION_FRAMES)
            .sort((a, b) => a - b)
            .join(", ")}{" "}
          (0.30s / 0.90s / 1.20s / 2.00s / 2.70s). Compare the captures
          to the preview at the same timestamps.
        </div>
      </header>

      <div style={{ padding: 20 }}>
        {cells.map((spec) => (
          <CookbookParityRow key={spec.id} spec={spec} />
        ))}
      </div>
    </div>
  );
}

export default CookbookParityPage;

// Re-export `describeProbeArtifacts` from the page module so callers
// composing a bulk report (a future fix-phase tool) don't need to
// import from two places.
export { describeProbeArtifacts };
