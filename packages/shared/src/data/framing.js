// v0.10 — Framing math for the master video crop.
//
// Pure helpers — no React, no DOM. Used by:
//   - MasterFootageCropper.tsx (drag math, snap-to-aspect)
//   - reelAssemblerPrompt.js   (CSS variable emission for HTML output)
//   - AssetsStep.tsx           (status pill / "default" label)
//
// (Pre-v0.11, this file was also consumed by reelExportRenderers.ts
// for canvas-side drawImage source-rect math. v0.11 deleted the
// canvas pipeline in favour of iframe DOM capture, so the
// canvas-side caller is gone — the HTML caller now drives every
// framing render path through CSS variables on .stage.)
//
// Coordinate system: every framing rect is in NORMALIZED [0..1]
// fractions of the source-video dimensions. This way the same number
// works everywhere — HTML <video> doesn't know its source pixel
// dimensions until metadata loads, and we don't want to thread pixel
// dimensions through every consumer. The cropper UI converts to
// normalized space at drag-end time.
//
// Why 9:16-only and 1% tolerance: Reelchain ships vertical reels.
// Allowing arbitrary aspect would make the iframe/canvas math
// quadratically harder. The 1% tolerance absorbs floating-point drift
// from drag math + clamp ops without rejecting visually-correct rects.

export const REEL_ASPECT = 9 / 16;
export const IDENTITY_FRAMING = Object.freeze({
  x: 0,
  y: 0,
  width: 1,
  height: 1,
});

/**
 * Validate framing against a source video's pixel dimensions.
 * Returns true iff the rect is in [0..1], non-degenerate, and the
 * resulting pixel rectangle matches the reel aspect (9:16) within
 * 1% tolerance.
 *
 * Defensive against persisted state from a different version (or a
 * hand-edited localStorage); call sites should treat invalid framing
 * as "fall back to identity" rather than throwing.
 *
 * @param {object|null|undefined} framing
 * @param {number} sourceWidth   pixel width of the source video
 * @param {number} sourceHeight  pixel height of the source video
 * @returns {boolean}
 */
export function isValidFraming(framing, sourceWidth, sourceHeight) {
  if (!framing) return false;
  const { x, y, width, height } = framing;
  if (
    ![x, y, width, height].every(
      (n) => typeof n === "number" && isFinite(n) && n >= 0 && n <= 1,
    )
  ) {
    return false;
  }
  // Reject degenerate rects: at least 1% of source on each axis.
  if (width <= 0.01 || height <= 0.01) return false;
  // Reject rects that extend past the source bounds (with a tiny
  // tolerance for floating-point drift right at the edge).
  if (x + width > 1.001 || y + height > 1.001) return false;
  if (!sourceWidth || !sourceHeight) return false;

  const cropPxW = width * sourceWidth;
  const cropPxH = height * sourceHeight;
  if (cropPxH <= 0) return false;
  const cropAspect = cropPxW / cropPxH;
  return Math.abs(cropAspect - REEL_ASPECT) / REEL_ASPECT < 0.01;
}

/**
 * Compute the largest 9:16 rectangle centered in the source video.
 * Used as the initial framing the first time the user opens the
 * cropper, and as the "Reset to default cover-fit" baseline when
 * the user has uploaded a non-9:16 source.
 *
 * If the source dimensions are missing or zero, returns
 * IDENTITY_FRAMING (which the resolver will treat as "no crop"
 * anyway).
 *
 * @param {number} sourceWidth
 * @param {number} sourceHeight
 * @returns {{x:number,y:number,width:number,height:number}}
 */
export function defaultCenteredFraming(sourceWidth, sourceHeight) {
  if (!sourceWidth || !sourceHeight) return { ...IDENTITY_FRAMING };
  const sourceAspect = sourceWidth / sourceHeight;

  if (sourceAspect > REEL_ASPECT) {
    // Source is wider than 9:16 (landscape, square, etc.) — crop
    // horizontally. Full source height; pick the centered horizontal
    // slice that hits 9:16.
    const cropPxW = sourceHeight * REEL_ASPECT;
    return {
      x: (sourceWidth - cropPxW) / 2 / sourceWidth,
      y: 0,
      width: cropPxW / sourceWidth,
      height: 1,
    };
  }
  if (sourceAspect < REEL_ASPECT) {
    // Source is taller than 9:16 (rare, but possible — phone shot
    // with bars cropped wrong). Crop vertically: full source width;
    // pick the centered vertical slice that hits 9:16.
    const cropPxH = sourceWidth / REEL_ASPECT;
    return {
      x: 0,
      y: (sourceHeight - cropPxH) / 2 / sourceHeight,
      width: 1,
      height: cropPxH / sourceHeight,
    };
  }
  // Source is exactly 9:16 — identity framing IS the centered 9:16
  // rect; no crop needed.
  return { ...IDENTITY_FRAMING };
}

/**
 * Resolve a piece's effective framing for renderer use. Returns
 * IDENTITY_FRAMING if framing is unset or invalid for the supplied
 * source dimensions. Always returns a usable rectangle — call sites
 * don't need null checks.
 *
 * @param {object|undefined} framing
 * @param {number} sourceWidth
 * @param {number} sourceHeight
 * @returns {{x:number,y:number,width:number,height:number}}
 */
export function resolveFraming(framing, sourceWidth, sourceHeight) {
  if (!framing) return { ...IDENTITY_FRAMING };
  if (!isValidFraming(framing, sourceWidth, sourceHeight)) {
    return { ...IDENTITY_FRAMING };
  }
  return framing;
}

/**
 * After a corner drag, snap the rectangle back to exact 9:16 aspect.
 *
 * `anchorCorner` is the corner OPPOSITE to the one the user dragged
 * — i.e., the corner that should NOT move. The rect is reshaped by
 * either changing width to match height-from-aspect or height to
 * match width-from-aspect, choosing whichever change is smaller (so
 * the user's drag intent is preserved better).
 *
 * @param {{x,y,width,height}} rect — rect in normalized [0..1] space
 * @param {"tl"|"tr"|"bl"|"br"} anchorCorner — the corner that stays put
 * @param {number} sourceWidth
 * @param {number} sourceHeight
 * @returns {{x,y,width,height}}
 */
export function snapTo916(rect, anchorCorner, sourceWidth, sourceHeight) {
  if (!sourceWidth || !sourceHeight) return rect;
  const pxW = rect.width * sourceWidth;
  const pxH = rect.height * sourceHeight;
  // Width that would make the current height be exactly 9:16.
  const widthFromHeight = (pxH * REEL_ASPECT) / sourceWidth;
  // Height that would make the current width be exactly 9:16.
  const heightFromWidth = pxW / REEL_ASPECT / sourceHeight;

  let newW;
  let newH;
  // Pick the axis that requires the smaller adjustment — preserves
  // the user's drag intent (e.g., horizontal drag → adjust height).
  if (
    Math.abs(widthFromHeight - rect.width) <
    Math.abs(heightFromWidth - rect.height)
  ) {
    newW = widthFromHeight;
    newH = rect.height;
  } else {
    newW = rect.width;
    newH = heightFromWidth;
  }

  // Hold the anchor corner fixed by adjusting x/y to compensate for
  // the new width/height. The corner names are top-left, top-right,
  // bottom-left, bottom-right of the RECT (not the screen) — that's
  // how `anchorCorner` is computed.
  let newX = rect.x;
  let newY = rect.y;
  if (anchorCorner === "tr" || anchorCorner === "br") {
    newX = rect.x + rect.width - newW;
  }
  if (anchorCorner === "bl" || anchorCorner === "br") {
    newY = rect.y + rect.height - newH;
  }
  // Clamp into bounds — the new dimensions might push x/y negative
  // if the drag ran the rect into a wall.
  newW = Math.max(0.05, Math.min(1, newW));
  newH = Math.max(0.05, Math.min(1, newH));
  newX = Math.max(0, Math.min(1 - newW, newX));
  newY = Math.max(0, Math.min(1 - newH, newY));
  return { x: newX, y: newY, width: newW, height: newH };
}

/**
 * Clamp a normalized framing rect into the source bounds. Enforces
 * a minimum 5% size on each axis so the rect can't collapse during a
 * fast drag. Used after body translations + as the final pass after
 * snapTo916 in the cropper's drag handler.
 *
 * @param {{x,y,width,height}} framing
 * @returns {{x,y,width,height}}
 */
export function clampFramingToBounds(framing) {
  let { x, y, width, height } = framing;
  width = Math.max(0.05, Math.min(1, width));
  height = Math.max(0.05, Math.min(1, height));
  x = Math.max(0, Math.min(1 - width, x));
  y = Math.max(0, Math.min(1 - height, y));
  return { x, y, width, height };
}

/**
 * Convert a framing rect → CSS variables for the assembler's HTML
 * output. The .stage element gets these as inline style; the
 * .master-video element's CSS rules consume them.
 *
 * Math: to make the framing rect cover the .stage's 9:16 viewport,
 * scale the video so the framed region fills the stage, then offset
 * negatively so the framed region's top-left lands at (0,0).
 *
 *   stage_w = video_w_scaled * framing.width
 *   ⇒ video_w_scaled = stage_w / framing.width
 *   ⇒ scale_x = 1 / framing.width
 *
 *   offset_x_pct = -(framing.x / framing.width) * 100%
 *
 * For the PIP corner mode (small circle), scale + offset don't apply
 * — instead, the framing's CENTER in normalized source space becomes
 * `object-position`, so a `cover` fit centers the framed region in
 * the circle.
 *
 * @param {object|undefined} framing
 * @returns {{
 *   "--master-scale-x": string,
 *   "--master-scale-y": string,
 *   "--master-x": string,
 *   "--master-y": string,
 *   "--framing-object-position": string,
 * }}
 */
export function framingToCssVars(framing) {
  const f = framing ?? IDENTITY_FRAMING;
  // Defensive: bad framing → identity values (CSS path stays uniform).
  const w = f.width > 0 ? f.width : 1;
  const h = f.height > 0 ? f.height : 1;
  return {
    "--master-scale-x": (1 / w).toFixed(4),
    "--master-scale-y": (1 / h).toFixed(4),
    "--master-x": `-${((f.x / w) * 100).toFixed(2)}%`,
    "--master-y": `-${((f.y / h) * 100).toFixed(2)}%`,
    "--framing-object-position": `${((f.x + w / 2) * 100).toFixed(2)}% ${((f.y + h / 2) * 100).toFixed(2)}%`,
  };
}

/**
 * Format framing as a short human-readable summary for the
 * AssetsStep status pill ("70×100% offset 15/0").
 * Falls back to a default-state label if the framing is undefined.
 */
export function formatFraming(f) {
  if (!f) return "default (cover-fit)";
  const w = (f.width * 100).toFixed(0);
  const h = (f.height * 100).toFixed(0);
  return `${w}×${h}% offset ${(f.x * 100).toFixed(0)}/${(f.y * 100).toFixed(0)}`;
}
