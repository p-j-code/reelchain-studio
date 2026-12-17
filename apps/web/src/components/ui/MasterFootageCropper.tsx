// v0.10 — MasterFootageCropper. SVG overlay on top of an autoplaying
// video element, with 4 corner handles + a draggable body. Constrains
// the rectangle to 9:16 aspect ratio via snapTo916 after every drag.
//
// No external deps — written with plain pointer events and SVG. The
// existing shape language (gold handles, ink stroke, hard-shadow
// brutalist motif) is preserved.
//
// Coordinate convention:
//   - Internal state: normalized [0..1] fractions of source video.
//     This is what the resolver, CSS vars, and canvas drawImage need.
//   - SVG rendering: viewBox="0 0 100 100" + preserveAspectRatio="none"
//     so the SVG coordinate system maps directly to percentages of
//     the visible video element. Drag math stays in normalized space
//     end-to-end — no DOM measurements needed beyond the container's
//     bounding rect for converting pixel-deltas to fractions.
//   - Pointer events: we use setPointerCapture so a fast drag doesn't
//     escape the SVG and break tracking. setPointerCapture also
//     handles touch automatically — no separate touch handlers needed.

import { useEffect, useRef, useState } from "react";
import {
  type FramingRect,
  defaultCenteredFraming,
  isValidFraming,
  snapTo916,
  clampFramingToBounds,
} from "@reelchain/shared";

type DragType = "body" | "tl" | "tr" | "bl" | "br";
type CornerType = "tl" | "tr" | "bl" | "br";

interface Props {
  /** Object URL pointing at the master video blob. */
  videoUrl: string;
  /** Source pixel width — read from masterFootage.fileMeta.width. */
  sourceWidth: number;
  /** Source pixel height — read from masterFootage.fileMeta.height. */
  sourceHeight: number;
  /** Current framing, or undefined for default. */
  framing: FramingRect | undefined;
  /** Called on every meaningful drag change (rAF-batched). */
  onChange: (framing: FramingRect | undefined) => void;
}

interface DragState {
  type: DragType;
  startMouseX: number;
  startMouseY: number;
  startRect: FramingRect;
}

export function MasterFootageCropper({
  videoUrl,
  sourceWidth,
  sourceHeight,
  framing,
  onChange,
}: Props) {
  // Initial rect: persisted-and-valid framing, else the centered 9:16
  // crop for this source. defaultCenteredFraming returns identity for
  // 9:16 sources, which is fine — the user can drag from there.
  const [rect, setRect] = useState<FramingRect>(() =>
    framing && isValidFraming(framing, sourceWidth, sourceHeight)
      ? framing
      : defaultCenteredFraming(sourceWidth, sourceHeight),
  );

  const dragRef = useRef<DragState | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // rAF-batch the onChange callback. setRect runs on every pointer
  // move (≥60 events/sec on a fast drag); we don't want to write to
  // the Zustand store on every pixel because it triggers persistence
  // + re-renders down the tree.
  const lastEmittedRef = useRef<FramingRect>(rect);
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      if (rect !== lastEmittedRef.current) {
        lastEmittedRef.current = rect;
        onChange(rect);
      }
    });
    return () => cancelAnimationFrame(id);
  }, [rect, onChange]);

  // If the parent's framing prop changes externally (e.g., the "Reset
  // to default" button writes undefined), reflect that into local
  // state. The lastEmittedRef sync prevents this from echoing back.
  useEffect(() => {
    if (!framing) {
      const def = defaultCenteredFraming(sourceWidth, sourceHeight);
      setRect(def);
      lastEmittedRef.current = def;
      return;
    }
    if (
      framing !== lastEmittedRef.current &&
      isValidFraming(framing, sourceWidth, sourceHeight)
    ) {
      setRect(framing);
      lastEmittedRef.current = framing;
    }
  }, [framing, sourceWidth, sourceHeight]);

  function handlePointerDown(e: React.PointerEvent, type: DragType) {
    e.stopPropagation();
    e.preventDefault();
    dragRef.current = {
      type,
      startMouseX: e.clientX,
      startMouseY: e.clientY,
      startRect: rect,
    };
    // Capture so a fast drag that escapes the SVG keeps tracking.
    // Works for mouse, touch, and pen via the unified Pointer Events API.
    (e.target as Element).setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag || !containerRef.current) return;
    const containerBounds = containerRef.current.getBoundingClientRect();
    if (containerBounds.width === 0 || containerBounds.height === 0) return;
    const dx = (e.clientX - drag.startMouseX) / containerBounds.width;
    const dy = (e.clientY - drag.startMouseY) / containerBounds.height;

    if (drag.type === "body") {
      // Body translation — no resize, just clamp into bounds.
      setRect(
        clampFramingToBounds({
          ...drag.startRect,
          x: drag.startRect.x + dx,
          y: drag.startRect.y + dy,
        }),
      );
      return;
    }

    // Corner drag: compute the candidate rect from the dragged corner,
    // then snap to 9:16 anchored on the OPPOSITE corner, then clamp.
    const anchorCorner = oppositeCorner(drag.type);
    const candidate = computeRectFromCornerDrag(
      drag.startRect,
      drag.type,
      dx,
      dy,
    );
    const snapped = snapTo916(
      candidate,
      anchorCorner,
      sourceWidth,
      sourceHeight,
    );
    setRect(clampFramingToBounds(snapped));
  }

  function handlePointerUp(e: React.PointerEvent) {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      (e.target as Element).releasePointerCapture(e.pointerId);
    } catch {
      // Some browsers throw if capture was already released.
    }
  }

  // SVG element coordinates are in [0..100] thanks to the viewBox.
  // Multiply normalized rect values by 100 for rendering.
  const r = {
    x: rect.x * 100,
    y: rect.y * 100,
    w: rect.width * 100,
    h: rect.height * 100,
  };

  return (
    <div
      ref={containerRef}
      className="relative inline-block max-w-full select-none touch-none"
    >
      <video
        src={videoUrl}
        playsInline
        muted
        loop
        autoPlay
        // The video is shown as the user uploaded it (its native
        // aspect). The cropper rectangle defines what part of THIS
        // image will become the framed master in the reel.
        className="block max-w-full max-h-[60vh] bg-ink"
      />
      <svg
        className="absolute inset-0 w-full h-full"
        // viewBox + preserveAspectRatio="none" gives us a [0..100]
        // coordinate system that maps directly to the video's visible
        // bounds, regardless of how the video is sized in the layout.
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {/* Dim overlay outside the crop rect — 4 rectangles forming a
            frame around the visible region. Avoids needing a mask. */}
        <rect x="0" y="0" width="100" height={r.y} fill="rgba(10,10,10,0.55)" />
        <rect
          x="0"
          y={r.y + r.h}
          width="100"
          height={Math.max(0, 100 - r.y - r.h)}
          fill="rgba(10,10,10,0.55)"
        />
        <rect
          x="0"
          y={r.y}
          width={r.x}
          height={r.h}
          fill="rgba(10,10,10,0.55)"
        />
        <rect
          x={r.x + r.w}
          y={r.y}
          width={Math.max(0, 100 - r.x - r.w)}
          height={r.h}
          fill="rgba(10,10,10,0.55)"
        />

        {/* Crop rectangle border — gold, hard, no rounded corners.
            vector-effect keeps the stroke pixel-crisp at any zoom. */}
        <rect
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          fill="none"
          stroke="#e8b41b"
          strokeWidth="0.4"
          vectorEffect="non-scaling-stroke"
        />

        {/* Rule-of-thirds gridlines — semi-transparent white, thin.
            Helps the user align the subject's eyeline at the upper
            third intersection (the standard talking-head framing). */}
        <g
          stroke="rgba(255,255,255,0.4)"
          strokeWidth="0.2"
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        >
          <line
            x1={r.x}
            y1={r.y + r.h / 3}
            x2={r.x + r.w}
            y2={r.y + r.h / 3}
          />
          <line
            x1={r.x}
            y1={r.y + (2 * r.h) / 3}
            x2={r.x + r.w}
            y2={r.y + (2 * r.h) / 3}
          />
          <line
            x1={r.x + r.w / 3}
            y1={r.y}
            x2={r.x + r.w / 3}
            y2={r.y + r.h}
          />
          <line
            x1={r.x + (2 * r.w) / 3}
            y1={r.y}
            x2={r.x + (2 * r.w) / 3}
            y2={r.y + r.h}
          />
        </g>

        {/* Drag-body region — covers the rectangle's interior so a
            click anywhere inside drags. Sits BELOW the corner handles
            so corner clicks hit the corners first. */}
        <rect
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          fill="transparent"
          style={{ cursor: "move" }}
          onPointerDown={(e) => handlePointerDown(e, "body")}
        />

        {/* Corner handles — each is a transparent ~3-unit hit target
            (≈generous touch zone) plus a visible 1.4-unit gold dot.
            Cursor changes per corner. */}
        <CornerHandle
          cx={r.x}
          cy={r.y}
          cursor="nw-resize"
          onPointerDown={(e) => handlePointerDown(e, "tl")}
        />
        <CornerHandle
          cx={r.x + r.w}
          cy={r.y}
          cursor="ne-resize"
          onPointerDown={(e) => handlePointerDown(e, "tr")}
        />
        <CornerHandle
          cx={r.x}
          cy={r.y + r.h}
          cursor="sw-resize"
          onPointerDown={(e) => handlePointerDown(e, "bl")}
        />
        <CornerHandle
          cx={r.x + r.w}
          cy={r.y + r.h}
          cursor="se-resize"
          onPointerDown={(e) => handlePointerDown(e, "br")}
        />
      </svg>
    </div>
  );
}

function CornerHandle({
  cx,
  cy,
  cursor,
  onPointerDown,
}: {
  cx: number;
  cy: number;
  cursor: string;
  onPointerDown: (e: React.PointerEvent) => void;
}) {
  return (
    <g onPointerDown={onPointerDown} style={{ cursor }}>
      {/* Larger transparent hit target for touch devices. ~3 viewBox
          units works out to ~9-12px on a typical viewport — fine for
          a fingertip without making the visible dot huge. */}
      <circle cx={cx} cy={cy} r="3" fill="transparent" />
      {/* Visible handle — gold fill, ink stroke, hard-edge brutalist. */}
      <circle
        cx={cx}
        cy={cy}
        r="1.4"
        fill="#e8b41b"
        stroke="#0a0a0a"
        strokeWidth="0.3"
        vectorEffect="non-scaling-stroke"
        pointerEvents="none"
      />
    </g>
  );
}

function oppositeCorner(c: DragType): CornerType {
  if (c === "tl") return "br";
  if (c === "tr") return "bl";
  if (c === "bl") return "tr";
  if (c === "br") return "tl";
  // Body drag — caller should never reach this branch, but return a
  // sensible default so TS narrows correctly.
  return "br";
}

/**
 * Compute the candidate rect after a corner drag, BEFORE the
 * snap-to-9:16 step. Each corner adjusts a different pair of edges:
 *   tl: x grows right, y grows down, w/h shrink
 *   tr: y grows down, w grows right, h shrinks
 *   bl: x grows right, w shrinks, h grows down
 *   br: w grows right, h grows down
 *
 * Body-drag never reaches here (handled separately).
 */
function computeRectFromCornerDrag(
  startRect: FramingRect,
  corner: DragType,
  dx: number,
  dy: number,
): FramingRect {
  switch (corner) {
    case "tl":
      return {
        x: startRect.x + dx,
        y: startRect.y + dy,
        width: startRect.width - dx,
        height: startRect.height - dy,
      };
    case "tr":
      return {
        x: startRect.x,
        y: startRect.y + dy,
        width: startRect.width + dx,
        height: startRect.height - dy,
      };
    case "bl":
      return {
        x: startRect.x + dx,
        y: startRect.y,
        width: startRect.width - dx,
        height: startRect.height + dy,
      };
    case "br":
      return {
        x: startRect.x,
        y: startRect.y,
        width: startRect.width + dx,
        height: startRect.height + dy,
      };
    default:
      return startRect;
  }
}
