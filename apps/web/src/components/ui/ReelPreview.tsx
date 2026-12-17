// Sandboxed iframe that plays an assembled reel inline.
//
// The assembled HTML's inline JS already handles play/pause/timing —
// this component is a thin host: build the iframe-loadable HTML via
// blobUrlForReel, drop it into srcDoc, expose an imperative handle so
// the parent (AssembleStep) can drive playback for the export pipeline.
//
// We use sandbox="allow-scripts allow-same-origin" so the iframe's
// inline JS runs AND we can reach into contentDocument /
// contentWindow.SCENES from the parent. This is safe because the HTML
// is fully under our control (we generated it from the assembler
// prompt + user-provided text/blobs); there's no untrusted third-party
// content involved.
//
// Why no postMessage protocol: with allow-same-origin, parent ↔ iframe
// is a function call away. A postMessage handshake would add latency,
// async surface area, and one more file of types. Keep it simple.

import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  useImperativeHandle,
} from "react";
import type { ContentPiece } from "@reelchain/shared";
import { Link } from "react-router-dom";
import {
  buildReelPreviewHtml,
  type ReelPreviewBuild,
} from "../../lib/blobUrlForReel.ts";

// v0.22 — Phase 10: render the iframe at logical 1080×1920 dimensions
// and scale it down via CSS transform for display. This guarantees the
// export pipeline (`html-to-image.toCanvas` reading the same DOM at
// the same logical dimensions) captures the iframe pixel-for-pixel
// with no bitmap upscale — closing the preview/export fidelity gap.
//
// Visual size on-screen is unchanged: the parent visible-frame
// container is still ~360px wide on desktop (or full-width on
// mobile), and the scale factor (~0.333 on desktop) is computed
// reactively via ResizeObserver. The iframe element itself is
// always 1080×1920 in CSS pixels.
const LOGICAL_WIDTH = 1080;
const LOGICAL_HEIGHT = 1920;

export interface ReelPreviewHandle {
  play(): Promise<void>;
  pause(): void;
  seekTo(seconds: number): void;
  restart(): Promise<void>;
  /** The iframe element. Null until iframe mounts. */
  iframe: HTMLIFrameElement | null;
  /** The master <video id="master"> inside the iframe. Null until ready. */
  masterVideo: HTMLVideoElement | null;
  /**
   * v0.12 — DOM rect of the iframe in viewport coordinates. Returns
   * null until the iframe is mounted. Caller polls this each rAF tick
   * (the rect can change on resize, scroll, or sticky-bar shifts) and
   * positions the CaptionOverlay over the iframe accordingly.
   */
  getIframeRect: () => DOMRect | null;
  /**
   * v0.12 — Current playback time of the master video, in seconds.
   * Returns 0 if the video isn't ready. Callers read this each rAF
   * to drive the CaptionOverlay's word-reveal state.
   */
  getCurrentTimeSec: () => number;
}

export interface ReelPreviewProps {
  piece: ContentPiece;
  /** Called when iframe is loaded and the master video is reachable. */
  onReady?: (handle: ReelPreviewHandle) => void;
  /**
   * v0.25.21 — Optional render slot inserted INSIDE the 1080×1920
   * logical wrapper alongside the iframe. Used by AssembleStep to
   * mount `<CaptionOverlay>` so the overlay's `position: absolute;
   * inset: 0` resolves against logical 1080×1920 instead of the
   * visible-frame size (~360×640). That's the load-bearing fix for
   * caption export-scale parity: when the overlay positions and
   * sizes resolve against logical dimensions, html-to-image's
   * 1080-wide rasterize captures captions at the same proportional
   * size the user tuned for in preview, instead of ~⅓ the size
   * (which was the pre-v0.25.21 export behavior).
   *
   * Callers that don't pass a slot get the same render path as
   * before — no behavior change. Lab cells pass nothing; only
   * AssembleStep uses this.
   */
  captionOverlay?: React.ReactNode;
}

/**
 * Imperative-handle React component. Parent uses a ref to call
 * play/pause/seek/restart, and to read .masterVideo for export
 * captureStream.
 *
 * v0.31.0e — Wrapped in `memo` so unrelated AssembleStep re-renders
 * (caption template tweaks, export progress ticks, scene chip strip
 * state) don't pay the cost of re-rendering this component. The
 * iframe inside is expensive in its own right (srcDoc swap → full
 * frame redraw) so we want React's render path through here to be
 * as quiet as possible. Re-renders still fire on legit prop changes:
 * `piece` mutations narrow to assembledReel / id, onReady identity
 * is stable from the parent (useCallback), captionOverlay is a
 * memoised element. Shallow prop equality therefore holds across
 * the cases that should NOT re-render this component.
 */
export const ReelPreview = memo(
  forwardRef<ReelPreviewHandle, ReelPreviewProps>(
    function ReelPreview({ piece, onReady, captionOverlay }, ref) {
    const [build, setBuild] = useState<ReelPreviewBuild | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [iframeReady, setIframeReady] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(
      piece.assembledReel?.totalDurationSec ?? 0,
    );
    const [isPlaying, setIsPlaying] = useState(false);

    const iframeRef = useRef<HTMLIFrameElement | null>(null);
    const masterVideoRef = useRef<HTMLVideoElement | null>(null);
    const buildRef = useRef<ReelPreviewBuild | null>(null);
    // Kept so we can clear the rAF on unmount.
    const rafRef = useRef<number | null>(null);

    // v0.22 — Phase 10: visible-frame size tracking.
    //
    // The iframe always renders at 1080×1920 logical dimensions; we
    // shrink it via `transform: scale()` so the user sees it at
    // whatever size the parent layout wants (typically ~360px wide
    // on desktop, full-width on mobile). `visibleScale` is the
    // scale factor — recomputed via ResizeObserver whenever the
    // visible-frame container changes size. The transform is
    // purely a presentation concern; html-to-image's DOM walk
    // ignores it during export.
    const visibleFrameRef = useRef<HTMLDivElement | null>(null);
    const [visibleScale, setVisibleScale] = useState(1);

    useEffect(() => {
      const frame = visibleFrameRef.current;
      if (!frame) return;

      const recompute = (): void => {
        const rect = frame.getBoundingClientRect();
        if (rect.width <= 0) return;
        // Scale-to-fit width — height follows from the 9:16 aspect
        // ratio enforced by the visible-frame's `aspectRatio: "9 / 16"`
        // style, so width-derived scale is sufficient.
        const next = rect.width / LOGICAL_WIDTH;
        setVisibleScale((prev) =>
          Math.abs(prev - next) > 0.001 ? next : prev,
        );
      };

      recompute();
      // ResizeObserver handles container size changes from any
      // source (window resize, parent flex/grid reflow, sidebar
      // toggles, etc.) without coupling to window-level events.
      const ro = new ResizeObserver(recompute);
      ro.observe(frame);
      return () => ro.disconnect();
    }, []);

    // Build the iframe HTML on mount + on piece change. Cleanup
    // revokes object URLs from the prior build.
    useEffect(() => {
      let cancelled = false;
      setLoading(true);
      setError(null);
      setIframeReady(false);

      (async () => {
        try {
          const next = await buildReelPreviewHtml(piece);
          if (cancelled) {
            next.cleanup();
            return;
          }
          // Revoke the previous build's URLs before swapping.
          buildRef.current?.cleanup();
          buildRef.current = next;
          setBuild(next);
          setLoading(false);
        } catch (e) {
          if (cancelled) return;
          setError(e instanceof Error ? e.message : "Failed to build preview");
          setLoading(false);
        }
      })();

      return () => {
        cancelled = true;
      };
      // We intentionally key on the assembled HTML and master fileRef —
      // those drive the iframe contents. Re-running on every store
      // mutation would thrash the iframe.
      //
      // v0.37.0a — Also key on exportMasterStatus + exportMasterRef so
      // the iframe rebuilds when the upload-time normalize transitions
      // pending → ready (swap master blob URL to the normalized one)
      // or → failed (swap to fallback + show warning banner). Without
      // this, the "Preparing preview…" placeholder would never clear
      // until the user touched some other piece field.
      //
      // v0.37.0b — Also key on previewProxyStatus + previewProxyRef so
      // the iframe rebuilds when the silent proxy transitions to
      // ready and swaps the 1080p blob URL for the 720p one. Proxy
      // "pending" and "failed" transitions also trigger a rebuild,
      // but blobUrlForReel returns the same exportMasterRef in those
      // cases, so the iframe URL change is effectively a no-op
      // (cheap — same blob, same <video> src).
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
      piece.assembledReel?.html,
      piece.masterFootage?.fileRef,
      piece.masterFootage?.exportMasterStatus,
      piece.masterFootage?.exportMasterRef,
      piece.masterFootage?.previewProxyStatus,
      piece.masterFootage?.previewProxyRef,
      // Asset uploads change rendered preview, so re-bind on any
      // VisualSource imageRef/videoRef churn (v0.15) and on legacy
      // assetSlots fileRefs (mid-migration safety). Stringify is cheap.
      JSON.stringify(
        piece.storyboard.scenes.map((s) => [
          s.primary?.imageRef ?? s.primary?.videoRef ?? null,
          s.secondary?.imageRef ?? s.secondary?.videoRef ?? null,
          s.tertiary?.imageRef ?? s.tertiary?.videoRef ?? null,
          (s.assetSlots ?? []).map((sl) => sl.fileRef ?? null),
        ]),
      ),
    ]);

    // Cleanup on full unmount.
    useEffect(() => {
      return () => {
        if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
        buildRef.current?.cleanup();
        buildRef.current = null;
      };
    }, []);

    // Imperative API. The handle holds live refs so parent can call
    // these multiple times across renders.
    const play = useCallback(async (): Promise<void> => {
      const v = masterVideoRef.current;
      if (!v) return;
      // v0.24 (Phase 12) — unmute on first play. Mirrors the
      // iframe-side player JS (bakePlayerScript.ts): any user
      // gesture is allowed to flip muted off, and the AssembleStep
      // Play button click IS a user gesture. Without this, the
      // React-side button worked silently — exactly the bug the
      // user reported. The "if (v.muted)" guard isn't strictly
      // necessary but keeps intent legible.
      if (v.muted) v.muted = false;
      try {
        await v.play();
        setIsPlaying(true);
      } catch {
        // Autoplay can be blocked; let the user see the failed-state.
        setIsPlaying(false);
      }
    }, []);

    const pause = useCallback((): void => {
      const v = masterVideoRef.current;
      if (!v) return;
      v.pause();
      setIsPlaying(false);
    }, []);

    const seekTo = useCallback((seconds: number): void => {
      const v = masterVideoRef.current;
      if (!v) return;
      // v0.24 (Phase 12) — DOES NOT unmute. Rationale: seekTo is
      // called both from user-driven scrubbing AND from programmatic
      // contexts (caption-track sync corrections, future scrub UI).
      // A programmatic seek isn't a user gesture in the browser-
      // policy sense; if we unmuted here we'd risk an unexpected
      // burst of audio when the parent component reseeks for any
      // reason. Whatever the master's muted state was when seekTo
      // was called persists through the seek. play() / restart()
      // are the documented unmute paths.
      v.currentTime = Math.max(0, seconds);
    }, []);

    const restart = useCallback(async (): Promise<void> => {
      const v = masterVideoRef.current;
      if (!v) return;
      // v0.24 (Phase 12) — unmute on restart, same rationale as
      // play(). Restart is always user-driven (a button click), so
      // the gesture requirement is satisfied.
      if (v.muted) v.muted = false;
      v.currentTime = 0;
      try {
        await v.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    }, []);

    // v0.12 — Imperative accessors used by the CaptionOverlay to
    // position itself + drive its word-reveal state. Both are cheap
    // to call every rAF tick: getBoundingClientRect is a layout read
    // (no layout thrash unless callers also write to layout in the
    // same frame), and v.currentTime is a property access.
    const getIframeRect = useCallback((): DOMRect | null => {
      const el = iframeRef.current;
      if (!el) return null;
      return el.getBoundingClientRect();
    }, []);

    const getCurrentTimeSec = useCallback((): number => {
      const v = masterVideoRef.current;
      if (!v) return 0;
      const t = v.currentTime;
      return isFinite(t) && t >= 0 ? t : 0;
    }, []);

    useImperativeHandle(
      ref,
      (): ReelPreviewHandle => ({
        play,
        pause,
        seekTo,
        restart,
        iframe: iframeRef.current,
        masterVideo: masterVideoRef.current,
        getIframeRect,
        getCurrentTimeSec,
      }),
      [play, pause, seekTo, restart, iframeReady, getIframeRect, getCurrentTimeSec],
    );

    // When iframe loads, find the master video, wire timeupdate, and
    // notify the parent via onReady. This runs after every srcDoc swap.
    const handleIframeLoad = useCallback((): void => {
      const iframe = iframeRef.current;
      if (!iframe) return;
      const doc = iframe.contentDocument;
      if (!doc) return;
      const v = doc.querySelector<HTMLVideoElement>("video#master");
      if (!v) {
        setError(
          "The assembled HTML doesn't include a master video element. Re-generate after uploading footage.",
        );
        return;
      }
      masterVideoRef.current = v;
      setIframeReady(true);

      // Sync state from the video element.
      const onMeta = () => {
        setDuration(v.duration || piece.assembledReel?.totalDurationSec || 0);
      };
      const onTime = () => setCurrentTime(v.currentTime);
      const onPlay = () => setIsPlaying(true);
      const onPause = () => setIsPlaying(false);
      v.addEventListener("loadedmetadata", onMeta);
      v.addEventListener("timeupdate", onTime);
      v.addEventListener("play", onPlay);
      v.addEventListener("pause", onPause);

      onReady?.({
        play,
        pause,
        seekTo,
        restart,
        iframe,
        masterVideo: v,
        getIframeRect,
        getCurrentTimeSec,
      });

      // No explicit listener cleanup needed — the iframe document is
      // discarded on srcDoc swap, taking listeners with it.
    }, [onReady, piece.assembledReel?.totalDurationSec, play, pause, seekTo, restart, getIframeRect, getCurrentTimeSec]);

    // ── Render ───────────────────────────────────────────────────────

    const missingCount = build?.missingAssets.length ?? 0;
    const hasMaster = !!piece.masterFootage?.fileRef;
    // v0.37.0a — Lifecycle signal from blobUrlForReel.ts. The build
    // is null while the IndexedDB resolve is in flight (initial mount
    // OR re-build after piece change); fall through to the existing
    // "Loading reel…" state in that case. Once build is non-null,
    // previewState dictates whether the iframe renders ("ready" or
    // "fallback" — both show the iframe; "fallback" overlays a
    // warning banner) OR a "Preparing preview…" placeholder
    // ("pending").
    const previewState = build?.previewState ?? "ready";
    const previewWarning = build?.previewWarning;

    return (
      <div className="space-y-3">
        {/* The 9:16 frame */}
        <div
          ref={visibleFrameRef}
          className="relative bg-ink border-2 border-ink shadow-hard mx-auto overflow-hidden"
          style={{
            width: "100%",
            maxWidth: 360,
            aspectRatio: "9 / 16",
          }}
        >
          {loading ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-bone gap-2">
              <div className="font-display uppercase tracking-widest text-sm animate-pulse">
                Loading reel…
              </div>
              <div className="font-mono text-[10px] opacity-60">
                Resolving blobs from storage
              </div>
            </div>
          ) : error ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-bone gap-3 px-4 text-center">
              <div className="font-display uppercase tracking-widest text-sm text-alert">
                Preview failed
              </div>
              <div className="font-mono text-[11px] opacity-80">{error}</div>
              {!hasMaster ? (
                <Link
                  to={`/piece/${piece.id}/assets`}
                  className="font-mono text-xs uppercase tracking-widest border-2 border-bone px-3 py-1 hover:bg-bone hover:text-ink transition-colors"
                >
                  Open Step 07
                </Link>
              ) : null}
            </div>
          ) : build && previewState === "pending" ? (
            // v0.37.0a — Master normalize in flight. The iframe would
            // either 404 on ./footage.mp4 (no swap was performed) OR
            // (if a partial-state somehow swapped in the original)
            // show a black HEVC pane. Either way, the right UX is
            // a placeholder telling the user what's happening.
            //
            // No progress bar: the runner doesn't emit progress in
            // Phase 1 (ffmpeg.wasm's `progress` event fires per-frame
            // and would update faster than the React render loop
            // benefits from). A status string is enough — the user
            // is here to see the preview, not to watch a bar.
            <div className="absolute inset-0 flex flex-col items-center justify-center text-bone gap-3 px-4 text-center">
              <div className="font-display uppercase tracking-widest text-sm animate-pulse">
                Preparing preview…
              </div>
              <div className="font-mono text-[11px] opacity-80 leading-relaxed">
                Converting your master video for browser playback.
                <br />
                This takes ~1–3 minutes for 4K iPhone footage; faster for
                smaller / non-HEVC sources. You can keep editing other
                steps while it runs.
              </div>
            </div>
          ) : build ? (
            // v0.22 — Phase 10: the iframe renders at logical
            // 1080×1920 dimensions; the wrapping div applies a
            // scale transform so the on-screen presentation matches
            // the visible-frame size. html-to-image's DOM walk
            // captures the iframe at its logical size (transform
            // is ignored), so exports are pixel-perfect 1:1
            // captures of the native rendering.
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: LOGICAL_WIDTH,
                height: LOGICAL_HEIGHT,
                transformOrigin: "top left",
                transform: `scale(${visibleScale})`,
                // Hint to the browser that the transformed subtree
                // can be composited on its own layer — keeps the
                // scaled iframe's animations smooth across resizes.
                willChange: "transform",
              }}
            >
              <iframe
                ref={iframeRef}
                srcDoc={build.html}
                onLoad={handleIframeLoad}
                sandbox="allow-scripts allow-same-origin"
                referrerPolicy="no-referrer"
                title="Reel preview"
                style={{
                  width: LOGICAL_WIDTH,
                  height: LOGICAL_HEIGHT,
                  border: 0,
                  background: "#000",
                  display: "block",
                }}
              />
              {/* v0.25.21 — Optional caption overlay slot. Lives
                  inside this scaled 1080×1920 wrapper so that its
                  `position: absolute; inset: 0` resolves against
                  logical 1080×1920. The transform scales both the
                  iframe AND the overlay together for the visible
                  frame; for export, html-to-image captures the
                  overlay at its native 1080×1920 dimensions because
                  the transform is a CSS visual-only effect that
                  html-to-image's DOM walk ignores. Same dual
                  behavior the iframe itself has had since v0.22. */}
              {captionOverlay}
            </div>
          ) : null}

          {/* v0.37.0a — Fallback warning banner. Shown when normalize
              failed (or master blob went missing). Non-blocking: the
              iframe still renders behind/under this; user can dismiss
              by re-uploading. The banner uses the same alert/gold
              styling as the missing-assets overlay so the visual
              language stays consistent. */}
          {previewState === "fallback" && previewWarning ? (
            <div
              className="absolute bottom-2 left-2 right-2 z-10 font-mono text-[10px] uppercase tracking-widest border-2 border-ink bg-alert/90 text-bone px-2 py-1 leading-relaxed shadow-hard-sm"
              title={previewWarning}
            >
              <div className="font-display normal-case tracking-wider text-[11px]">
                ⚠ Preview using original
              </div>
              <div className="opacity-80 normal-case mt-0.5">
                {previewWarning.length > 120
                  ? previewWarning.slice(0, 117) + "..."
                  : previewWarning}
              </div>
            </div>
          ) : null}

          {/* Missing-assets overlay */}
          {missingCount > 0 && !error ? (
            <Link
              to={`/piece/${piece.id}/assets`}
              className="absolute top-2 right-2 z-10 font-mono text-[10px] uppercase tracking-widest border-2 border-ink bg-gold-glow text-ink px-2 py-0.5 leading-none shadow-hard-sm hover:bg-gold transition-colors"
              title={`${missingCount} referenced asset${missingCount === 1 ? "" : "s"} not yet uploaded`}
            >
              ⚠ {missingCount} missing
            </Link>
          ) : null}
        </div>

        {/* Control bar */}
        <div className="mx-auto" style={{ maxWidth: 360 }}>
          <div className="flex items-center gap-2 font-mono text-xs">
            <button
              onClick={() => (isPlaying ? pause() : play())}
              disabled={!iframeReady}
              className="border-2 border-ink bg-bone px-3 py-1.5 hover:bg-gold-glow disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-hard-sm"
            >
              {isPlaying ? "⏸ Pause" : "▶ Play"}
            </button>
            <button
              onClick={() => void restart()}
              disabled={!iframeReady}
              className="border-2 border-ink bg-bone px-3 py-1.5 hover:bg-gold-glow disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-hard-sm"
              title="Restart from 0:00"
            >
              ↺ Restart
            </button>
            <div className="flex-1 mx-2 h-2 bg-ink/10 border border-ink relative overflow-hidden">
              <div
                className="absolute inset-y-0 left-0 bg-gold-deep transition-[width] duration-100"
                style={{
                  width: duration > 0 ? `${(currentTime / duration) * 100}%` : "0%",
                }}
              />
            </div>
            <span className="text-ink/70 tabular-nums">
              {formatSec(currentTime)} / {formatSec(duration)}
            </span>
          </div>
        </div>
      </div>
    );
  },
  ),
);

function formatSec(s: number): string {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
}
