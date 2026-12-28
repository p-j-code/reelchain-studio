// v0.25.24 — Phase 3b: Canvas-side animation renderers.
//
// These mirror the eight CSS animations in
// `packages/shared/src/render/cssAnimationLibrary.ts`. They get
// called when the export is in stage taint mode — rasterize is
// skipped, direct-draw covers videos and pane images, and CSS
// animations would otherwise be invisible (black panes). Each
// renderer here paints the same animation directly onto the export
// canvas at the same logical frame time the browser would have
// painted it during a working rasterize.
//
// Why this exists in addition to the worker pipeline (Phase 3a):
// rasterize CAN still organically taint, despite v0.25.5-v0.25.10's
// hardening — corporate proxies block fonts.gstatic.com, third-party
// CSS injects `url(http://...)` into the cloned subtree, etc. When
// that happens, the worker reports taint, the streak counter trips
// after 3 frames, taint mode flips, and the rest of the export goes
// through direct-draw only. Pre-Phase-3b the user's CSS animations
// vanished from the export at that point. Post-Phase-3b they
// continue to render.
//
// Defense-in-depth, not a primary export path. When rasterize works
// (the overwhelmingly common case), these renderers don't run.
//
// Naming convention: each renderer is a pure function with the
// signature `(ctx, rect, props, sceneElapsed, theme) => void`. They
// don't allocate, don't mutate input, don't read DOM. The dispatch
// shim in `deterministicExport.ts` reads pane geometry from the
// iframe and the theme from the iframe's :root, then calls the
// matching renderer.
//
// Animation timing: ALL keyframe interpolation here matches the CSS
// definition in `cssAnimationLibrary.ts` byte-for-byte. If you
// change a delay or duration in one place, change it in the other —
// the smoke test catches divergence by exercising both at boundary
// times.

// ── Theme shape ────────────────────────────────────────────────────

/** Theme colors read from the iframe's :root computed style.
 *
 *  v0.25.24 baseline: ink/bone/gold + two font families. v0.28.0h
 *  extends with the v28 token suite (per docs/reel-in-hand-overlays.html
 *  section 1) so the canvas renderers for anchored cards / v27
 *  redesigns have the same vocabulary the CSS does.
 *
 *  Defaults (when the iframe doesn't declare a token at :root) match
 *  the v28 spec so canvas-fallback rendering looks correct even on a
 *  bare-tokens reel.
 */
export interface AnimationTheme {
  ink: string;
  bone: string;
  gold: string;
  /** Display font family (e.g. "Bebas Neue"). System fallback always
   *  appended in the `font` string. */
  fontDisplay: string;
  /** Mono font family for the bill-card receipt. */
  fontMono: string;
  // ── v0.28.0h additions ──────────────────────────────────────────
  /** Editorial italic display font (used by pull-quote + polaroid
   *  caption + infocard caption). */
  fontEditorial: string;
  /** Body sans for stat labels, sub-text, sticker subtitles. */
  fontBody: string;
  /** Slightly elevated ink for card surfaces — `--ink-soft`. */
  inkSoft: string;
  /** Card-elevation ink for infocard / miniphone bodies — `--ink-card`. */
  inkCard: string;
  /** Faded bone for chart caps + secondary labels — `--bone-mid`. */
  boneMid: string;
  /** Deeper gold for gradient stops — `--gold-deep`. */
  goldDeep: string;
  /** Bright gold highlight for hero numbers + glow text — `--gold-glow`. */
  goldGlow: string;
  /** Alert palette (`--alert`, `--alert-glow`) — used by stampimpr.alert. */
  alert: string;
  alertGlow: string;
  /** Success palette (`--success`, `--success-glow`) — used by
   *  statbadge.success / stampimpr.success. */
  success: string;
  successGlow: string;
}

// ── Geometry shape ────────────────────────────────────────────────

/** Pane rect in canvas pixels (post stage→canvas scaling). */
export interface PaneRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ── Easing helpers ─────────────────────────────────────────────────

/**
 * Approximate `cubic-bezier(0.25, 1.4, 0.5, 1)` — the "out-back"
 * curve almost every animation here uses for its entrance. Real CSS
 * uses Bezier evaluation; we use a smooth analytical fit that
 * matches within ~2% across [0,1]. Negligible visual difference for
 * a 0.45-0.6s entrance animation; the alternative (full Newton-
 * Raphson Bezier root-finding) is overkill for a fallback path.
 */
function easeOutBack(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  // Standard out-back formula with c1 ≈ 1.70158 → matches Bezier
  // (0.25, 1.4, 0.5, 1) to within ~2% peak error. Overshoots ~10%
  // around t≈0.7, settles to 1 at t=1, which is what
  // cubic-bezier(0.25, 1.4, 0.5, 1) does too.
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/** Linear ease, used by simple opacity ramps that have no Bezier in CSS. */
function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/**
 * Compute progress for an animation with `delaySec` and `durationSec`
 * given `sceneElapsed`. Returns 0 before delay, 1 after delay+duration,
 * and a linear `[0,1]` value within the active window.
 */
function progressOf(
  sceneElapsed: number,
  delaySec: number,
  durationSec: number,
): number {
  if (durationSec <= 0) return 1;
  return clamp01((sceneElapsed - delaySec) / durationSec);
}

// ── HTML-escape-stripping ──────────────────────────────────────────
//
// Props arrive as JSON from the `data-anim-props` attribute on the
// pane wrapper. Strings inside are HTML-escaped (the `esc()` in
// cssAnimationLibrary). For canvas rendering we want plain text —
// `&amp;` should display as `&`, not `&amp;`. This is the inverse
// of `esc()`. We don't worry about the full XSS-safe DOMParser
// path; canvas `fillText` doesn't interpret HTML, so the worst
// case of a missed entity is a literal `&amp;` showing up in the
// rendered text — visually wrong but not a security issue.

function unescapeHtml(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

// ── Renderer shape ────────────────────────────────────────────────

export type AnimationRenderer = (
  ctx: CanvasRenderingContext2D,
  rect: PaneRect,
  props: Record<string, unknown>,
  sceneElapsed: number,
  theme: AnimationTheme,
) => void;

// ── Pane clip helper ───────────────────────────────────────────────

/**
 * Set up a clipping rectangle on `ctx` for the duration of `fn`.
 * Saves the context state, clips to `rect`, runs the renderer, then
 * restores. Mirrors the `overflow: hidden` baseStyles.ts puts on
 * `.pane` — without clipping, the bill-card's rotation could draw
 * a corner outside its pane in PIP/split layouts.
 */
function withPaneClip(
  ctx: CanvasRenderingContext2D,
  rect: PaneRect,
  fn: () => void,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();
  try {
    fn();
  } finally {
    ctx.restore();
  }
}

// ── Cqw helper ─────────────────────────────────────────────────────
//
// All cssAnimationLibrary clamps follow the form
// `clamp(min, n × cqw, max)`, where 1 cqw = pane width / 100. This
// helper evaluates the same math so the canvas renderers track the
// same scale curve (PIP corner stays small, solo full-pane stays
// large).

function cqwClamp(min: number, factorCqw: number, max: number, paneWidth: number): number {
  const v = (factorCqw * paneWidth) / 100;
  return Math.max(min, Math.min(max, v));
}

// ── Size-multiplier helper ─────────────────────────────────────────
//
// v0.30 Phase 4b — Wraps cqwClamp() with the per-scene size-bucket
// multiplier flowed through props as `_sizeMult`. The 6 size-aware
// anchored canvas renderers (statbadge / polaroid / sticker / infocard
// / stamp / miniphone) use this in place of cqwClamp() for every
// dimension and font-size that participates in the CSS
// var(--v29-size-mult) scaling — i.e. essentially every number in the
// card geometry.
//
// CSS reference (e.g. statbadge):
//   width:     calc(18.2cqw * var(--v29-size-mult, 1));
//   font-size: calc(max(13px, 4.94cqw) * var(--v29-size-mult, 1));
//
// CSS evaluates the inner expression first (max / clamp / cqw), then
// multiplies by the var. We do the same: cqwClamp() computes the
// clamped cqw-or-floor value, and we multiply that result by sizeMult.
// Visual semantics match CSS at typical pane widths (1080px). The
// only divergence is at very narrow panes where the cqw value falls
// below the `min` floor: CSS multiplies the floor too (e.g.
// max(13px, …) * 1.3 = 16.9px floor), whereas we multiply the post-
// clamp value (also 16.9px when v=13). So the two are equivalent
// when the floor is the active bound, which is exactly the corner
// case we care about. Documented for clarity, no divergence in
// practice.
//
// `sizeMult` is read from `props._sizeMult` inside each renderer and
// defaults to 1 when missing (legacy paths, v26/v27/v28 scenes, and
// the smoke harness all leave it unset). Defaulting to 1 keeps every
// pre-Phase-4b code path byte-identical except the 6 v29 anchored
// renderers reading sizeMult from a v29 scene root carrying
// data-size.
function cqwClampSized(
  min: number,
  factorCqw: number,
  max: number,
  paneWidth: number,
  sizeMult: number,
): number {
  const v = (factorCqw * paneWidth) / 100;
  return Math.max(min, Math.min(max, v)) * sizeMult;
}

// Pull the size multiplier from props, with a `1` default so
// downstream math is uniform whether or not the dispatcher provided
// one. Lives near cqwClampSized so the two read as a unit.
function readSizeMult(props: Record<string, unknown>): number {
  const m = props._sizeMult;
  if (typeof m === "number" && Number.isFinite(m) && m > 0) return m;
  return 1;
}

// ── 1. numbered-list ──────────────────────────────────────────────
//
// CSS reference (from cssAnimationLibrary.ts):
//   .anim-numlist-row { animation: anim-numlist-in 0.45s
//                       cubic-bezier(0.25, 1.4, 0.5, 1) forwards;
//                       animation-delay: calc(var(--i) * 110ms); }
//   @keyframes anim-numlist-in { from: opacity 0, translateX(-24px);
//                                to:   opacity 1, translateX(0); }
//
// Layout: bone background, vertical list of rows, each with a gold
// number column on the left + text on the right, gold border-left
// on the row.

const numberedListRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  const items = (Array.isArray(props.items) ? props.items : [])
    .map((x: unknown) => (typeof x === "string" ? unescapeHtml(x) : ""))
    .filter((s: string) => s.length > 0)
    .slice(0, 5);

  withPaneClip(ctx, rect, () => {
    // Background.
    ctx.fillStyle = theme.bone;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    if (items.length === 0) return;

    // CSS pads the inner area 8% top/bottom, 9% left/right.
    const padX = rect.w * 0.09;
    const padY = rect.h * 0.08;
    const innerW = rect.w - padX * 2;
    const innerH = rect.h - padY * 2;

    // Sizing matches CSS clamps. Number col: clamp(16, 4.4cqw, 80).
    // Text: clamp(14, 4cqw, 64). Gap: clamp(8, 1.7cqw, 18). Border:
    // clamp(2, 0.4cqw, 4). Padding-left for text: clamp(8, 1.5cqw, 16).
    const numFontPx = cqwClamp(16, 4.4, 80, rect.w);
    const textFontPx = cqwClamp(14, 4, 64, rect.w);
    const gap = cqwClamp(8, 1.7, 18, rect.w);
    const borderW = cqwClamp(2, 0.4, 4, rect.w);
    const textPadL = cqwClamp(8, 1.5, 16, rect.w);
    const rowGap = cqwClamp(6, 1.7, 18, rect.w);
    // Row height ≈ max(num font, text font * line-height 1.15).
    const rowH = Math.max(numFontPx, textFontPx * 1.15);
    // Vertical centering: total content height = N * rowH + (N-1) * rowGap.
    const totalH = items.length * rowH + (items.length - 1) * rowGap;
    let y = rect.y + padY + Math.max(0, (innerH - totalH) / 2);

    for (let i = 0; i < items.length; i++) {
      // Per-row delay = i × 110ms; duration = 0.45s.
      const delay = i * 0.11;
      const duration = 0.45;
      const t = progressOf(sceneElapsed, delay, duration);
      const eased = easeOutBack(t);
      const opacity = clamp01(t);
      const translateX = -24 * (1 - eased); // px: from -24 → 0

      ctx.globalAlpha = opacity;

      // Gold border-left on the row. The CSS `border-left` is on the
      // row container including padding; for canvas we draw a thin
      // gold rect of width borderW from the left edge of the pane's
      // inner area.
      const rowX = rect.x + padX + translateX;
      ctx.fillStyle = theme.gold;
      ctx.fillRect(rowX, y, borderW, rowH);

      // Number column. Right-aligned within `min-width: 1.6em` from
      // the CSS — the column's intrinsic width tracks the digit width.
      ctx.font = `800 ${numFontPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillStyle = theme.gold;
      const numStr = String(i + 1).padStart(2, "0");
      const numX = rowX + borderW + textPadL;
      const rowMidY = y + rowH / 2;
      ctx.fillText(numStr, numX, rowMidY);
      const numColW = Math.max(numFontPx * 1.6, ctx.measureText(numStr).width);

      // Text column. Wraps at innerW - (numX - rect.x - padX) - numColW - gap.
      const textX = numX + numColW + gap;
      const textMaxW = (rect.x + padX + innerW) - textX;
      ctx.font = `600 ${textFontPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
      ctx.fillStyle = theme.ink;
      // For brevity, single-line truncation rather than full
      // word-wrap. The wrap regression in v0.25.16's backlog will
      // be addressed by Phase 3c task #1 anyway, and the canvas
      // fallback is for tainted exports that already have lost
      // CSS-typography fidelity.
      const text = truncateToWidth(ctx, items[i], textMaxW);
      ctx.fillText(text, textX, rowMidY);

      y += rowH + rowGap;
    }
    ctx.globalAlpha = 1;
  });
};

// ── 2. comparison-chips ───────────────────────────────────────────

const comparisonChipsRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  const before =
    typeof props.before === "object" && props.before !== null
      ? (props.before as Record<string, unknown>)
      : {};
  const after =
    typeof props.after === "object" && props.after !== null
      ? (props.after as Record<string, unknown>)
      : {};

  withPaneClip(ctx, rect, () => {
    ctx.fillStyle = theme.bone;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

    const padX = rect.w * 0.06;
    const padY = rect.h * 0.08;

    // Layout: 1fr | auto | 1fr with gap clamp(6, 1.5cqw, 16).
    const gap = cqwClamp(6, 1.5, 16, rect.w);
    // The "vs" label takes ~1.2-2cqw. Approximate width = 24-48px.
    const vsFontPx = cqwClamp(12, 2.2, 24, rect.w);
    ctx.font = `700 italic ${vsFontPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
    const vsW = ctx.measureText("vs").width + 8;

    const sideW = (rect.w - padX * 2 - gap * 2 - vsW) / 2;
    const sideH = rect.h - padY * 2;
    const yTop = rect.y + padY;

    // Chip entrance: 0.5s out-back, before chip delay 0,
    // after chip delay 200ms, vs label 0.4s linear at delay 380ms.
    const beforeProgress = easeOutBack(progressOf(sceneElapsed, 0, 0.5));
    const beforeOpacity = clamp01(progressOf(sceneElapsed, 0, 0.5));
    const afterProgress = easeOutBack(progressOf(sceneElapsed, 0.2, 0.5));
    const afterOpacity = clamp01(progressOf(sceneElapsed, 0.2, 0.5));
    const vsOpacity = 0.5 * clamp01(progressOf(sceneElapsed, 0.38, 0.4));

    const labelFontPx = cqwClamp(8, 2.4, 36, rect.w);
    const statFontPx = cqwClamp(20, 6, 96, rect.w);
    const sidePadX = cqwClamp(8, 1.5, 16, rect.w);
    const sidePadY = cqwClamp(10, 2.2, 24, rect.w);
    const borderW = cqwClamp(1, 0.3, 3, rect.w);

    // BEFORE chip: bone background, ink border, ink text.
    drawChip(
      ctx,
      rect.x + padX,
      yTop + (1 - beforeProgress) * 20,
      sideW,
      sideH,
      beforeOpacity,
      theme.bone,
      theme.ink,
      borderW,
      String(before.label ?? "Before"),
      String(before.stat ?? "—"),
      labelFontPx,
      statFontPx,
      sidePadX,
      sidePadY,
      theme.ink,
      theme,
    );

    // VS label, centered between the two sides.
    ctx.globalAlpha = vsOpacity;
    ctx.fillStyle = theme.ink;
    ctx.font = `700 italic ${vsFontPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const vsX = rect.x + padX + sideW + gap + vsW / 2;
    const vsY = yTop + sideH / 2;
    ctx.fillText("vs", vsX, vsY);
    ctx.globalAlpha = 1;

    // AFTER chip: gold background, ink border, ink text.
    drawChip(
      ctx,
      rect.x + padX + sideW + gap * 2 + vsW,
      yTop + (1 - afterProgress) * 20,
      sideW,
      sideH,
      afterOpacity,
      theme.gold,
      theme.ink,
      borderW,
      String(after.label ?? "After"),
      String(after.stat ?? "—"),
      labelFontPx,
      statFontPx,
      sidePadX,
      sidePadY,
      theme.ink,
      theme,
    );
  });
};

function drawChip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  opacity: number,
  bg: string,
  border: string,
  borderW: number,
  label: string,
  stat: string,
  labelFontPx: number,
  statFontPx: number,
  padX: number,
  padY: number,
  textColor: string,
  theme: AnimationTheme,
): void {
  ctx.globalAlpha = opacity;
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = border;
  ctx.lineWidth = borderW;
  ctx.strokeRect(x + borderW / 2, y + borderW / 2, w - borderW, h - borderW);

  // Label (small uppercase eyebrow).
  ctx.fillStyle = textColor;
  ctx.font = `700 ${labelFontPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.globalAlpha = opacity * 0.7;
  const labelText = unescapeHtml(label).toUpperCase();
  ctx.fillText(labelText, x + w / 2, y + padY + labelFontPx);

  // Stat (large number).
  ctx.globalAlpha = opacity;
  ctx.font = `800 ${statFontPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
  const statText = unescapeHtml(stat);
  ctx.fillText(statText, x + w / 2, y + padY + labelFontPx + 8 + statFontPx);
  ctx.globalAlpha = 1;
}

// ── 3. bill-card ──────────────────────────────────────────────────

const billCardRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  const lines = (Array.isArray(props.lines) ? props.lines : []).slice(0, 6);

  withPaneClip(ctx, rect, () => {
    // Outer ink background.
    ctx.fillStyle = theme.ink;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

    // Card entrance: 0.55s out-back. transform: rotate(-1.5deg)
    // scale(0.94 → 1), opacity 0 → 1.
    const cardProgress = easeOutBack(progressOf(sceneElapsed, 0, 0.55));
    const cardOpacity = clamp01(progressOf(sceneElapsed, 0, 0.55));
    const scale = 0.94 + (1 - 0.94) * cardProgress;

    const cardW = Math.min(520, rect.w * 0.84);
    const cardX = rect.x + (rect.w - cardW) / 2;
    const cardPad = cqwClamp(10, 2.2, 24, rect.w);
    const headFontPx = cqwClamp(11, 3.4, 40, rect.w);
    const rowFontPx = cqwClamp(10, 2.8, 32, rect.w);
    // Card height = head + N rows. Each row has padding clamp(2, 0.5cqw, 6).
    const rowPad = cqwClamp(2, 0.5, 6, rect.w);
    const rowH = rowFontPx * 1.4 + rowPad * 2;
    const headH = headFontPx + cqwClamp(4, 0.9, 10, rect.w) + cqwClamp(6, 1.3, 14, rect.w);
    const cardH = cardPad * 2 + headH + lines.length * rowH;
    const cardY = rect.y + (rect.h - cardH) / 2;

    ctx.save();
    // Center-of-card rotation + scale. rotate(-1.5deg) ≈ -0.0262 rad.
    const cx = cardX + cardW / 2;
    const cy = cardY + cardH / 2;
    ctx.translate(cx, cy);
    ctx.rotate(-0.0262);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);
    ctx.globalAlpha = cardOpacity;

    // Drop shadow (offset gold rect under the card).
    const shadowOff = cqwClamp(2, 0.6, 6, rect.w);
    ctx.fillStyle = theme.gold;
    ctx.fillRect(cardX + shadowOff, cardY + shadowOff, cardW, cardH);

    // Card body.
    ctx.fillStyle = theme.bone;
    ctx.fillRect(cardX, cardY, cardW, cardH);

    // RECEIPT header.
    ctx.fillStyle = theme.ink;
    ctx.font = `800 ${headFontPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(
      "RECEIPT",
      cardX + cardW / 2,
      cardY + cardPad + headFontPx,
    );
    // Dashed underline below header.
    const underY = cardY + cardPad + headH - cqwClamp(6, 1.3, 14, rect.w) / 2;
    ctx.strokeStyle = theme.ink;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(cardX + cardPad, underY);
    ctx.lineTo(cardX + cardW - cardPad, underY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Rows.
    ctx.font = `400 ${rowFontPx}px ${quoteFont(theme.fontMono)}, ui-monospace, monospace`;
    let rowY = cardY + cardPad + headH;
    for (let i = 0; i < lines.length; i++) {
      const entry =
        typeof lines[i] === "object" && lines[i] !== null
          ? (lines[i] as Record<string, unknown>)
          : {};
      // Per-row delay: 280ms + i × 90ms; duration 0.32s.
      const rowDelay = 0.28 + i * 0.09;
      const rowProgress = clamp01(progressOf(sceneElapsed, rowDelay, 0.32));
      const rowOpacity = rowProgress;
      const rowDx = -12 * (1 - rowProgress);

      ctx.globalAlpha = cardOpacity * rowOpacity;
      // Label (left).
      ctx.textAlign = "left";
      ctx.fillStyle = theme.ink;
      ctx.fillText(
        unescapeHtml(String(entry.label ?? "")),
        cardX + cardPad + rowDx,
        rowY + rowPad + rowFontPx,
      );
      // Amount (right, bold).
      ctx.textAlign = "right";
      ctx.font = `700 ${rowFontPx}px ${quoteFont(theme.fontMono)}, ui-monospace, monospace`;
      ctx.fillText(
        unescapeHtml(String(entry.amount ?? "")),
        cardX + cardW - cardPad + rowDx,
        rowY + rowPad + rowFontPx,
      );
      ctx.font = `400 ${rowFontPx}px ${quoteFont(theme.fontMono)}, ui-monospace, monospace`;
      // Dotted separator below row.
      ctx.strokeStyle = "rgba(0,0,0,0.2)";
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(cardX + cardPad, rowY + rowH);
      ctx.lineTo(cardX + cardW - cardPad, rowY + rowH);
      ctx.stroke();
      ctx.setLineDash([]);

      rowY += rowH;
    }

    ctx.globalAlpha = 1;
    ctx.restore();
  });
};

// ── 4. solution-card ──────────────────────────────────────────────

const solutionCardRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  const problem = unescapeHtml(String(props.problem ?? ""));
  const solution = unescapeHtml(String(props.solution ?? ""));

  withPaneClip(ctx, rect, () => {
    ctx.fillStyle = theme.bone;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

    // Two stacked rows + arrow between. Rows: 0.5s out-back,
    // problem delay 0, solution delay 320ms. Arrow: 0.3s linear,
    // delay 200ms, opacity 0 → 0.6.
    const probProgress = easeOutBack(progressOf(sceneElapsed, 0, 0.5));
    const probOpacity = clamp01(progressOf(sceneElapsed, 0, 0.5));
    const solProgress = easeOutBack(progressOf(sceneElapsed, 0.32, 0.5));
    const solOpacity = clamp01(progressOf(sceneElapsed, 0.32, 0.5));
    const arrowOpacity = 0.6 * clamp01(progressOf(sceneElapsed, 0.2, 0.3));

    const padX = rect.w * 0.08;
    const padY = rect.h * 0.07;
    const innerW = rect.w - padX * 2;
    const gap = cqwClamp(6, 1.7, 18, rect.w);

    const rowPadX = cqwClamp(10, 2, 22, rect.w);
    const rowPadY = cqwClamp(8, 1.7, 18, rect.w);
    const tagFontPx = cqwClamp(8, 2, 24, rect.w);
    const textFontPx = cqwClamp(14, 4, 64, rect.w);
    const arrowFontPx = cqwClamp(16, 4, 64, rect.w);
    const borderW = cqwClamp(1, 0.3, 3, rect.w);

    const rowH = rowPadY * 2 + tagFontPx + cqwClamp(3, 0.6, 6, rect.w) + textFontPx * 1.15;
    // Stack vertically; center.
    const totalH = rowH * 2 + gap + arrowFontPx + gap;
    const yStart = rect.y + padY + Math.max(0, (rect.h - padY * 2 - totalH) / 2);

    // Problem row (top).
    drawSolutionRow(
      ctx,
      rect.x + padX,
      yStart + (1 - probProgress) * 16,
      innerW,
      rowH,
      probOpacity,
      theme.bone,
      theme.ink,
      borderW,
      "PROBLEM",
      problem,
      tagFontPx,
      textFontPx,
      rowPadX,
      rowPadY,
      theme,
    );

    // Arrow (middle).
    ctx.globalAlpha = arrowOpacity;
    ctx.fillStyle = theme.ink;
    ctx.font = `400 ${arrowFontPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      "↓",
      rect.x + rect.w / 2,
      yStart + rowH + gap + arrowFontPx / 2,
    );

    // Solution row (bottom).
    drawSolutionRow(
      ctx,
      rect.x + padX,
      yStart + rowH + gap + arrowFontPx + gap + (1 - solProgress) * 16,
      innerW,
      rowH,
      solOpacity,
      theme.gold,
      theme.ink,
      borderW,
      "SOLUTION",
      solution,
      tagFontPx,
      textFontPx,
      rowPadX,
      rowPadY,
      theme,
    );

    ctx.globalAlpha = 1;
  });
};

function drawSolutionRow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  opacity: number,
  bg: string,
  border: string,
  borderW: number,
  tag: string,
  text: string,
  tagFontPx: number,
  textFontPx: number,
  padX: number,
  padY: number,
  theme: AnimationTheme,
): void {
  ctx.globalAlpha = opacity;
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = border;
  ctx.lineWidth = borderW;
  ctx.strokeRect(x + borderW / 2, y + borderW / 2, w - borderW, h - borderW);

  // Tag (small uppercase eyebrow).
  ctx.globalAlpha = opacity * 0.7;
  ctx.font = `700 ${tagFontPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
  ctx.fillStyle = theme.ink;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(tag, x + padX, y + padY + tagFontPx);

  // Body text.
  ctx.globalAlpha = opacity;
  ctx.font = `700 ${textFontPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
  ctx.fillText(
    truncateToWidth(ctx, text, w - padX * 2),
    x + padX,
    y + padY + tagFontPx + cqwClamp(3, 0.6, 6, w) + textFontPx,
  );
  ctx.globalAlpha = 1;
}

// ── 5. alert-banner ───────────────────────────────────────────────

const alertBannerRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  const sev = ["info", "warning", "critical"].includes(String(props.severity))
    ? String(props.severity)
    : "warning";
  const headline = unescapeHtml(String(props.headline ?? ""));

  withPaneClip(ctx, rect, () => {
    // Bar slides down from -100% to 0 over 0.55s out-back.
    const progress = easeOutBack(progressOf(sceneElapsed, 0, 0.55));

    const padY = cqwClamp(10, 2, 22, rect.w);
    const padX = cqwClamp(12, 2.4, 26, rect.w);
    const borderH = cqwClamp(2, 0.4, 4, rect.w);
    const glyphFontPx = cqwClamp(16, 6, 80, rect.w);
    const headFontPx = cqwClamp(13, 4.4, 64, rect.w);
    const barH = padY * 2 + Math.max(glyphFontPx, headFontPx * 1.1) + borderH;

    // Severity colors.
    let barBg: string;
    let barFg: string;
    let glyph: string;
    if (sev === "info") {
      barBg = theme.bone;
      barFg = theme.ink;
      glyph = "ⓘ";
    } else if (sev === "critical") {
      barBg = "#e63946";
      barFg = theme.bone;
      glyph = "✕";
    } else {
      barBg = theme.gold;
      barFg = theme.ink;
      glyph = "⚠";
    }

    // translateY: -100% → 0. -100% means bar is fully above; at
    // progress=0 the bar's bottom is at rect.y; at progress=1 the
    // bar's top is at rect.y.
    const barY = rect.y - barH * (1 - progress);

    ctx.fillStyle = barBg;
    ctx.fillRect(rect.x, barY, rect.w, barH - borderH);
    // Border-bottom (ink).
    ctx.fillStyle = theme.ink;
    ctx.fillRect(rect.x, barY + barH - borderH, rect.w, borderH);

    // Glyph + headline. Gap between them clamp(6, 1.3cqw, 14).
    const gap = cqwClamp(6, 1.3, 14, rect.w);
    ctx.fillStyle = barFg;
    ctx.font = `800 ${glyphFontPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const glyphX = rect.x + padX;
    const midY = barY + barH / 2;
    ctx.fillText(glyph, glyphX, midY);
    const glyphW = ctx.measureText(glyph).width;

    ctx.font = `800 ${headFontPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
    const headX = glyphX + glyphW + gap;
    const headMaxW = rect.x + rect.w - padX - headX;
    ctx.fillText(truncateToWidth(ctx, headline, headMaxW), headX, midY);
  });
};

// ── 6. stamp-reveal ───────────────────────────────────────────────

const stampRevealRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  const text = unescapeHtml(String(props.text ?? "")).toUpperCase();
  if (!text) return;

  // v0.28.0-w — Look-aware paint, mirroring the CSS rules in
  // cssAnimationLibrary.ts. The dispatch site
  // (deterministicExport.ts → drawCssAnimationsDirect) reads
  // `pane.dataset.look` and forwards it as `props._look`. Three
  // values are recognised:
  //   - "poster"     → 80% gold wrapper, ink border + text,
  //                    black inner tint
  //   - "dark-frame" → 80% ink wrapper, gold border + text,
  //                    white inner tint
  //   - undefined / unknown → 80% ink wrapper, gold border + text,
  //                    white inner tint (matches v0.28.0-v's
  //                    editorial 80% ink rule)
  // Hard-coded RGB values in the wrapper rgba match each token's
  // resolved srgb color at the gold-on-ink theme — same constants
  // baked into the CSS rgba fallbacks. The 0.8 alpha gap is what
  // lets master video show through at 20% (the "panel over master"
  // feel).
  //
  // Pre-v0.28.0-w the renderer painted only the bordered text
  // mark (white-tint inner box + gold border + gold text) and
  // ignored the wrapper bg entirely — that's why the user's
  // export of scenes 2 + 3 showed only small text marks instead
  // of the 80% panels that appeared in the preview iframe. This
  // brings the export visual into parity with the CSS rules.
  const look = typeof props._look === "string" ? props._look : undefined;
  let wrapperFill: string;
  let borderColor: string;
  let textColor: string;
  let innerTint: string;
  if (look === "poster") {
    wrapperFill = "rgba(232, 180, 27, 0.8)";
    borderColor = theme.ink;
    textColor = theme.ink;
    innerTint = "rgba(0, 0, 0, 0.06)";
  } else if (look === "dark-frame") {
    wrapperFill = "rgba(10, 10, 10, 0.8)";
    borderColor = theme.gold;
    textColor = theme.gold;
    innerTint = "rgba(255, 255, 255, 0.06)";
  } else {
    // editorial — no data-look attribute, or any unrecognised value.
    // Matches v0.28.0-v's CSS:
    //   [data-anim-id="stamp-reveal"]:not([data-look]) .anim-stamp {
    //     background: rgba(10, 10, 10, 0.8);
    //   }
    wrapperFill = "rgba(10, 10, 10, 0.8)";
    borderColor = theme.gold;
    textColor = theme.gold;
    innerTint = "rgba(255, 255, 255, 0.06)";
  }

  withPaneClip(ctx, rect, () => {
    // v0.28.0-w — Wrapper bg fill, full-pane, axis-aligned. Painted
    // BEFORE the rotated/scaled bordered text so the wrapper stays
    // straight regardless of the entrance animation. Equivalent to
    // the CSS `.anim-stamp { width: 100%; height: 100%; background:
    // <rgba/color-mix> }` rule. Master video shows through at 20%
    // (the rgba's 0.2 alpha gap).
    ctx.fillStyle = wrapperFill;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

    // Three keyframes: 0% → 60% → 100%.
    //   0%:   scale 0.2, rotate(-12deg), opacity 0
    //   60%:  scale 1.15, rotate(-10deg), opacity 1
    //   100%: scale 1.0, rotate(-8deg), opacity 1
    // Total duration 0.6s.
    const t = clamp01(sceneElapsed / 0.6);
    let scale: number, rotateDeg: number, opacity: number;
    if (t < 0.6) {
      // Phase 1: 0% → 60%.
      const k = t / 0.6;
      const eased = easeOutBack(k);
      scale = 0.2 + (1.15 - 0.2) * eased;
      rotateDeg = -12 + (-10 - -12) * eased;
      opacity = clamp01(k * 1.5); // crosses 1 around k≈0.67
    } else {
      // Phase 2: 60% → 100%.
      const k = (t - 0.6) / 0.4;
      scale = 1.15 + (1.0 - 1.15) * k;
      rotateDeg = -10 + (-8 - -10) * k;
      opacity = 1;
    }

    // Stamp box sizing: clamp font(28, 8cqw, 64), padding
    // clamp(8, 2cqw, 18) × clamp(16, 4cqw, 36).
    const fontPx = cqwClamp(28, 8, 64, rect.w);
    const padY = cqwClamp(8, 2, 18, rect.w);
    const padX = cqwClamp(16, 4, 36, rect.w);
    const borderW = cqwClamp(2, 0.6, 6, rect.w);

    ctx.font = `800 ${fontPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
    const textW = ctx.measureText(text).width;
    let boxW = textW + padX * 2 + borderW * 2;
    const boxH = fontPx + padY * 2 + borderW * 2;
    const maxBoxW = rect.w * 0.92;
    if (boxW > maxBoxW) boxW = maxBoxW;

    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((rotateDeg * Math.PI) / 180);
    ctx.scale(scale, scale);
    ctx.globalAlpha = opacity;

    // v0.28.0-w — Inner tint, look-aware (was hard-coded
    // "rgba(255,255,255,0.06)" pre-v0.28.0-w). Poster flips to
    // black 0.06 to match the CSS `.anim-stamp-mark` poster
    // override; editorial + dark-frame keep the white 0.06 tint.
    ctx.fillStyle = innerTint;
    ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
    // v0.28.0-w — Border, look-aware (was hard-coded `theme.gold`
    // pre-v0.28.0-w). Poster paints ink to match the
    // `.anim-stamp-mark[data-look="poster"]` CSS override; editorial
    // + dark-frame stay gold.
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderW;
    ctx.strokeRect(
      -boxW / 2 + borderW / 2,
      -boxH / 2 + borderW / 2,
      boxW - borderW,
      boxH - borderW,
    );
    // v0.28.0-w — Text, look-aware (was hard-coded `theme.gold`
    // pre-v0.28.0-w). Poster paints ink; editorial + dark-frame
    // stay gold.
    ctx.fillStyle = textColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 0, 0, boxW - padX * 2);

    ctx.restore();
    ctx.globalAlpha = 1;
  });
};

// ── 7. caption-card-bg ────────────────────────────────────────────

const captionCardBgRenderer: AnimationRenderer = (
  ctx,
  rect,
  _props,
  sceneElapsed,
  theme,
) => {
  // Background bone fill + small gold rule top-left, scaleX 0 → 1
  // over 0.6s out-back from origin: left.
  withPaneClip(ctx, rect, () => {
    ctx.fillStyle = theme.bone;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

    const ruleScale = easeOutBack(progressOf(sceneElapsed, 0, 0.6));
    const ruleX = rect.x + rect.w * 0.08;
    const ruleY = rect.y + rect.h * 0.06;
    const ruleW = rect.w * 0.18 * ruleScale;
    const ruleH = cqwClamp(2, 0.6, 6, rect.w);
    ctx.fillStyle = theme.gold;
    ctx.fillRect(ruleX, ruleY, ruleW, ruleH);
  });
};

// ── 8. letterbox-text-bg ──────────────────────────────────────────

const letterboxTextBgRenderer: AnimationRenderer = (
  ctx,
  rect,
  _props,
  sceneElapsed,
  _theme,
) => {
  // Top bar (origin top), bone strip (mid, scaleX), bottom bar
  // (origin bottom). Bars 0.6s out-back, strip 0.5s out-back delay
  // 250ms.
  withPaneClip(ctx, rect, () => {
    // Three rows: top 1fr, strip min-height 28%, bottom 1fr.
    // We approximate the grid: total h split such that strip uses
    // the explicit min-height fraction and top/bottom share the rest.
    const stripH = rect.h * 0.28;
    const remaining = rect.h - stripH;
    const topH = remaining / 2;
    const botH = remaining - topH;

    const barProgress = easeOutBack(progressOf(sceneElapsed, 0, 0.6));
    const stripProgress = easeOutBack(progressOf(sceneElapsed, 0.25, 0.5));

    // Top bar: scaleY 0 → 1 from top.
    ctx.fillStyle = "#000";
    ctx.fillRect(rect.x, rect.y, rect.w, topH * barProgress);

    // Bottom bar: scaleY 0 → 1 from bottom.
    const botFilled = botH * barProgress;
    ctx.fillRect(
      rect.x,
      rect.y + topH + stripH + (botH - botFilled),
      rect.w,
      botFilled,
    );

    // Strip: scaleX 0 → 1 from center.
    const stripFilled = rect.w * stripProgress;
    ctx.fillStyle = _theme.bone;
    ctx.fillRect(
      rect.x + (rect.w - stripFilled) / 2,
      rect.y + topH,
      stripFilled,
      stripH,
    );
  });
};

// ─────────────────────────────────────────────────────────────────
// v0.28.0h — v27/v28 canvas renderers
// ─────────────────────────────────────────────────────────────────
//
// 8 new renderers covering the v27 redesigns (data-reveal, pull-
// quote) plus all 6 v28 anchored cards (statbadge, polaroid, sticker,
// infocard, stamp, miniphone). Each mirrors the keyframe + token
// structure from packages/shared/src/render/cssAnimationLibrary.ts.
//
// Architecture:
//
//   - For v27 cards (data-reveal, pull-quote): the pane rect IS the
//     card surface (composition: solo, lower_third, etc. fills the
//     pane fully). The renderer paints a colored card filling the
//     pane and overlays content.
//
//   - For v28 anchored cards: the pane rect spans the FULL stage
//     (anchored_overlay's pane-secondary has `inset: 0`). The card
//     itself is small and positioned at `--hand-x` / `--hand-y` —
//     the dispatcher in deterministicExport.ts injects these as
//     `_handX` / `_handY` floats in [0,1] on `props`. Defaults
//     (0.5, 0.7) match the .ovr base selector.
//
// Visual fidelity caveat: these are FALLBACK renderers, not the
// primary path. Compared to the CSS renders, they:
//   - Use canvas's text metrics, which differ from CSS line-height
//     by 1-2px in some browsers.
//   - Approximate sticker's irregular SVG starburst path with a
//     16-point polygon.
//   - Skip box-shadow effects (canvas's shadowBlur composites
//     differently than CSS's box-shadow stacking).
//
// All within "the export degraded gracefully" tolerance — viewers
// see the right content, in roughly the right spot, at roughly the
// right time. When rasterize works (the common case), these
// renderers don't run; the user sees the full CSS render.

// ── Anchored-card position helper ────────────────────────────────

/** Resolve the per-pane card rectangle from --hand-x / --hand-y
 *  (passed through props as _handX / _handY) and the card's intrinsic
 *  dimensions. Returns the top-left corner where the card should be
 *  drawn (NOT the centre — call sites use it for fillRect-style
 *  drawing). The CSS uses `transform: translate(-50%, -50%)` to
 *  centre on the anchor; we replicate that by subtracting half the
 *  card's W/H from the anchor point. */
function anchoredCardRect(
  paneRect: PaneRect,
  props: Record<string, unknown>,
  cardW: number,
  cardH: number,
): { cx: number; cy: number; x: number; y: number; w: number; h: number } {
  const handX =
    typeof props._handX === "number" ? (props._handX as number) : 0.5;
  const handY =
    typeof props._handY === "number" ? (props._handY as number) : 0.7;
  const cx = paneRect.x + paneRect.w * handX;
  const cy = paneRect.y + paneRect.h * handY;
  return {
    cx,
    cy,
    x: cx - cardW / 2,
    y: cy - cardH / 2,
    w: cardW,
    h: cardH,
  };
}

/** Draw a rounded-rectangle path (caller chooses fill / stroke).
 *  Canvas roundRect is widely supported but tracking the polyfill
 *  path keeps node-canvas / older Safari working. */
function roundedRectPath(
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

/** Smooth ease-out for v27 glide (`cubic-bezier(0.25, 1.0, 0.3, 1)`).
 *  Falls back to a quadratic ease-out — visual difference from the
 *  exact bezier is ~3% peak, well within fallback tolerance. */
function easeOutGlide(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 1 - (1 - t) * (1 - t);
}

// ── 9. anchored_statbadge ─────────────────────────────────────────
//
// Circle ~14% of pane width (anchored at hand-x/y). Fills with
// var(--ink), stroke with var(--gold), three-line stack: monospaced
// label, big display num, body sub. Variants: .alert (red border +
// glow), .success (green border + glow). Entrance: ovr-drop —
// gravity drop with bounce, 0.7s after 0.3s delay.
//
// Spec: docs/reel-in-hand-overlays.html section 2A,
// cssAnimationLibrary.ts .ovr-statbadge.

// v0.30 Phase 4c — factors ×1.30 to match v0.28.2 CSS upsizing
// (CSS lives at cssAnimationLibrary.ts — see corresponding .ovr-* rule).
const anchoredStatbadgeRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  // v0.30 Phase 4b — read sizeBucket multiplier forwarded by
  // deterministicExport.ts dispatcher. 1 when missing (legacy
  // call sites, non-v29 scenes). Feeds cqwClampSized() below.
  const sizeMult = readSizeMult(props);
  const label = unescapeHtml(String(props.label ?? "")).toUpperCase();
  const num = unescapeHtml(String(props.num ?? "")).toUpperCase();
  const sub = unescapeHtml(String(props.sub ?? "")).toUpperCase();
  if (!num) return;

  withPaneClip(ctx, rect, () => {
    // Animation: 0.7s @ 0.3s delay, ovr-drop keyframe.
    //   0%: translateY(-260%) rotate(-8deg), opacity 0
    //   60%: translateY(-42%) rotate(2deg), opacity 1
    //   80%: translateY(-53%) rotate(-1deg)
    //   100%: translateY(-50%) rotate(0deg) — final position
    // The translate(-50%, ...) is the centring offset; we apply
    // y-offset relative to the centre and let `cy` already-centred
    // handle the X.
    const t = clamp01((sceneElapsed - 0.3) / 0.7);
    if (t <= 0) return;
    let yOffsetPct: number;
    let rotateDeg: number;
    let opacity: number;
    if (t < 0.6) {
      const k = t / 0.6;
      const eased = easeOutGlide(k);
      // y goes from -260% (above frame) to -42% (overshoot)
      // measured in card-height percentages. Card height = 14cqw.
      yOffsetPct = -260 + (-42 - -260) * eased;
      rotateDeg = -8 + (2 - -8) * eased;
      opacity = clamp01(k * 1.5);
    } else if (t < 0.8) {
      const k = (t - 0.6) / 0.2;
      yOffsetPct = -42 + (-53 - -42) * k;
      rotateDeg = 2 + (-1 - 2) * k;
      opacity = 1;
    } else {
      const k = (t - 0.8) / 0.2;
      yOffsetPct = -53 + (-50 - -53) * k;
      rotateDeg = -1 + (0 - -1) * k;
      opacity = 1;
    }

    const cardW = cqwClampSized(40, 18.2, 200, rect.w, sizeMult);
    const cardH = cardW; // aspect 1:1 (border-radius: 50%).
    const pos = anchoredCardRect(rect, props, cardW, cardH);
    // The keyframe yOffsetPct is relative to the card (translate
    // semantics use the element's own size in CSS). yOffsetPct = -50
    // is "centred"; -260 is "well above the card". Convert to pixels
    // from the centre. We want the card's centre at cy when yOffset
    // is -50%; for any other value, shift down by (yOffset - -50)% of
    // cardH. Note positive direction in CSS translateY is downward.
    const yShiftPx = ((yOffsetPct - -50) / 100) * cardH;
    const cx = pos.cx;
    const cy = pos.cy + yShiftPx;

    // Variant: .alert / .success / default.
    const mood = String(props.mood ?? "").toLowerCase();
    const isAlert = mood === "alert" || mood === "warning";
    const isSuccess = mood === "success";
    const borderColor = isAlert
      ? theme.alert
      : isSuccess
        ? theme.success
        : theme.gold;
    const numColor = isAlert
      ? theme.alertGlow
      : isSuccess
        ? theme.successGlow
        : theme.goldGlow;

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(cx, cy);
    ctx.rotate((rotateDeg * Math.PI) / 180);

    // Filled ink circle.
    const radius = cardW / 2;
    const borderW = cqwClampSized(1, 0.52, 5, rect.w, sizeMult);
    ctx.beginPath();
    ctx.arc(0, 0, radius - borderW / 2, 0, Math.PI * 2);
    ctx.fillStyle = theme.ink;
    ctx.fill();
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderW;
    ctx.stroke();

    // Three-line stack (label / num / sub). Use the same proportional
    // sizing as the CSS — label/sub are tiny (~1cqw), num is large
    // (~3.8cqw, "normal" density).
    const labelPx = cqwClampSized(8, 1.3, 22, rect.w, sizeMult);
    const numPx = cqwClampSized(14, 4.94, 64, rect.w, sizeMult);
    const subPx = cqwClampSized(8, 1.3, 22, rect.w, sizeMult);
    const lineGap = cqwClampSized(2, 0.52, 6, rect.w, sizeMult);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Vertical layout: stack centred. Compute total stack height and
    // distribute with small inter-line gaps.
    const totalH = labelPx + numPx + subPx + lineGap * 2;
    const labelY = -totalH / 2 + labelPx / 2;
    const numY = labelY + labelPx / 2 + lineGap + numPx / 2;
    const subY = numY + numPx / 2 + lineGap + subPx / 2;

    if (label) {
      ctx.font = `${labelPx}px ${quoteFont(theme.fontMono)}, ui-monospace, monospace`;
      ctx.fillStyle = theme.boneMid;
      ctx.fillText(label, 0, labelY);
    }
    ctx.font = `800 ${numPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
    ctx.fillStyle = numColor;
    ctx.fillText(num, 0, numY);
    if (sub) {
      ctx.font = `800 ${subPx}px ${quoteFont(theme.fontBody)}, system-ui, sans-serif`;
      ctx.fillStyle = theme.bone;
      ctx.fillText(sub, 0, subY);
    }

    ctx.restore();
  });
};

// ── 10. anchored_polaroid ─────────────────────────────────────────
//
// Polaroid frame: bone-coloured rectangle ~16% pane width with
// 4:5-ish aspect (square photo zone + caption strip below). When
// `image` prop is set (blob key), CSS would render it as
// background-image; canvas fallback can't easily fetch blob URLs
// here, so we render the placeholder gradient (warm gold-on-brown
// tone the spec uses for empty polaroids) regardless. Caption
// renders below in italic Fraunces. Entrance: ovr-mat — fade with
// blur (which we approximate as opacity-only since canvas blur
// is expensive).

// v0.30 Phase 4c — factors ×1.30 to match v0.28.2 CSS upsizing
// (CSS lives at cssAnimationLibrary.ts — see corresponding .ovr-* rule).
const anchoredPolaroidRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  // v0.30 Phase 4b — read sizeBucket multiplier forwarded by
  // deterministicExport.ts dispatcher. 1 when missing (legacy
  // call sites, non-v29 scenes). Feeds cqwClampSized() below.
  const sizeMult = readSizeMult(props);
  const caption = unescapeHtml(String(props.caption ?? ""));

  withPaneClip(ctx, rect, () => {
    // Animation: 0.7s @ 0.3s delay, ovr-mat keyframe.
    //   0%: scale 0.85, opacity 0, blur 8px
    //   100%: scale 1, opacity 1, blur 0
    const t = clamp01((sceneElapsed - 0.3) / 0.7);
    if (t <= 0) return;
    const eased = easeOutGlide(t);
    const scale = 0.85 + (1 - 0.85) * eased;
    const opacity = eased;

    const cardW = cqwClampSized(48, 20.8, 220, rect.w, sizeMult);
    // Total card height: square photo + caption area + padding.
    // Spec: padding 0.8cqw 0.8cqw 2.95cqw, photo aspect 1:1.
    const padTop = cqwClampSized(2, 1.04, 14, rect.w, sizeMult);
    const padBottom = cqwClampSized(8, 3.84, 50, rect.w, sizeMult);
    const padX = padTop;
    const photoSize = cardW - padX * 2;
    const cardH = padTop + photoSize + padBottom;
    const pos = anchoredCardRect(rect, props, cardW, cardH);

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(pos.cx, pos.cy);
    ctx.scale(scale, scale);

    // Bone polaroid backing.
    const radius = cqwClampSized(2, 0.72, 8, rect.w, sizeMult);
    roundedRectPath(ctx, -cardW / 2, -cardH / 2, cardW, cardH, radius);
    ctx.fillStyle = "#FAF7F0"; // bone (literal value from spec)
    ctx.fill();

    // Photo zone — gradient placeholder (warm gold on brown).
    const photoX = -cardW / 2 + padX;
    const photoY = -cardH / 2 + padTop;
    const photoR = cqwClampSized(1, 0.33, 4, rect.w, sizeMult);
    roundedRectPath(ctx, photoX, photoY, photoSize, photoSize, photoR);
    const grad = ctx.createLinearGradient(
      photoX,
      photoY,
      photoX + photoSize,
      photoY + photoSize,
    );
    grad.addColorStop(0, "#5b3a17");
    grad.addColorStop(1, "#2a1808");
    ctx.fillStyle = grad;
    ctx.fill();
    // Inner highlight (mirrors the radial-gradient overlay in CSS).
    const highlightR = photoSize * 0.35;
    const highlightCx = photoX + photoSize * 0.5;
    const highlightCy = photoY + photoSize * 0.45;
    const ring = ctx.createRadialGradient(
      highlightCx,
      highlightCy,
      0,
      highlightCx,
      highlightCy,
      highlightR,
    );
    ring.addColorStop(0, "rgba(212, 165, 67, 0.7)");
    ring.addColorStop(0.6, "rgba(168, 124, 31, 0.35)");
    ring.addColorStop(1, "rgba(168, 124, 31, 0)");
    ctx.fillStyle = ring;
    ctx.beginPath();
    ctx.arc(highlightCx, highlightCy, highlightR, 0, Math.PI * 2);
    ctx.fill();

    // Caption (italic Fraunces).
    if (caption) {
      const capPx = cqwClampSized(8, 1.63, 22, rect.w, sizeMult);
      ctx.font = `italic 400 ${capPx}px ${quoteFont(theme.fontEditorial)}, Georgia, serif`;
      ctx.fillStyle = "#333";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const capY = photoY + photoSize + padBottom / 2;
      // Truncate to fit if needed.
      ctx.fillText(
        truncateToWidth(ctx, caption, cardW - padX * 2),
        0,
        capY,
      );
    }

    ctx.restore();
  });
};

// ── 11. anchored_sticker ──────────────────────────────────────────
//
// Starburst sticker: 16-point polygon (CSS uses an irregular SVG
// path; we approximate with a regular 16-point star). Gold fill,
// bold ink text on top with optional small subtitle. Entrance:
// ovr-pop — scale up with overshoot.

// v0.30 Phase 4c — factors ×1.30 to match v0.28.2 CSS upsizing
// (CSS lives at cssAnimationLibrary.ts — see corresponding .ovr-* rule).
const anchoredStickerRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  // v0.30 Phase 4b — read sizeBucket multiplier forwarded by
  // deterministicExport.ts dispatcher. 1 when missing (legacy
  // call sites, non-v29 scenes). Feeds cqwClampSized() below.
  const sizeMult = readSizeMult(props);
  const text = unescapeHtml(String(props.text ?? "")).toUpperCase();
  const sub = unescapeHtml(String(props.sub ?? "")).toUpperCase();
  if (!text) return;

  withPaneClip(ctx, rect, () => {
    // Animation: 0.6s @ 0.3s delay, ovr-pop keyframe.
    //   0%: scale 0, opacity 0
    //   60%: scale 1.15, opacity 1
    //   100%: scale 1, opacity 1
    const t = clamp01((sceneElapsed - 0.3) / 0.6);
    if (t <= 0) return;
    let scale: number, opacity: number;
    if (t < 0.6) {
      const k = t / 0.6;
      const eased = easeOutBack(k);
      scale = 0 + (1.15 - 0) * eased;
      opacity = clamp01(k * 1.5);
    } else {
      const k = (t - 0.6) / 0.4;
      scale = 1.15 + (1 - 1.15) * k;
      opacity = 1;
    }

    const cardW = cqwClampSized(40, 16.9, 180, rect.w, sizeMult);
    const cardH = cardW; // square sticker
    const pos = anchoredCardRect(rect, props, cardW, cardH);

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(pos.cx, pos.cy);
    ctx.scale(scale, scale);

    // Starburst polygon. The CSS path has 16 outer + 16 inner points
    // alternating; we replicate that as a regular star with 16
    // points, outer radius = cardW/2, inner radius = cardW * 0.42
    // (close to the SVG path's visual average).
    const outerR = cardW / 2;
    const innerR = cardW * 0.42;
    const points = 16;
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (i * Math.PI) / points - Math.PI / 2;
      const x = Math.cos(angle) * r;
      const y = Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = theme.gold;
    ctx.fill();

    // Text stack — main text + small sub. Bold display, ink colour,
    // gold-glow drop shadow approximated via a 1px offset.
    const textPx = cqwClampSized(14, 3.77, 64, rect.w, sizeMult);
    const subPx = cqwClampSized(8, 1.3, 22, rect.w, sizeMult);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (sub) {
      // Two-line layout — main text above, sub below.
      const stackH = textPx + subPx + cqwClampSized(1, 0.33, 4, rect.w, sizeMult);
      const textY = -stackH / 2 + textPx / 2;
      const subY = stackH / 2 - subPx / 2;
      ctx.font = `${textPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
      ctx.fillStyle = theme.goldGlow;
      ctx.fillText(text, 1, textY + 1);
      ctx.fillStyle = theme.ink;
      ctx.fillText(text, 0, textY);
      ctx.font = `400 ${subPx}px ${quoteFont(theme.fontBody)}, system-ui, sans-serif`;
      ctx.fillStyle = theme.ink;
      ctx.fillText(sub, 0, subY);
    } else {
      ctx.font = `${textPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
      ctx.fillStyle = theme.goldGlow;
      ctx.fillText(text, 1, 1);
      ctx.fillStyle = theme.ink;
      ctx.fillText(text, 0, 0);
    }

    ctx.restore();
  });
};

// ── 12. anchored_infocard ─────────────────────────────────────────
//
// Black card ~17% pane width with: icon-pill + label header,
// big-number row, 5 chart bars, caption. Entrance: ovr-pop. Bars
// grow individually (ic-grow keyframe, staggered 0.9s-1.3s).

// v0.30 Phase 4c — factors ×1.30 to match v0.28.2 CSS upsizing
// (CSS lives at cssAnimationLibrary.ts — see corresponding .ovr-* rule).
const anchoredInfocardRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  // v0.30 Phase 4b — read sizeBucket multiplier forwarded by
  // deterministicExport.ts dispatcher. 1 when missing (legacy
  // call sites, non-v29 scenes). Feeds cqwClampSized() below.
  const sizeMult = readSizeMult(props);
  const icon = unescapeHtml(String(props.icon ?? "↑"));
  const label = unescapeHtml(String(props.label ?? "")).toUpperCase();
  const num = unescapeHtml(String(props.num ?? "")).toUpperCase();
  const numSub = unescapeHtml(String(props.numSub ?? "")).toUpperCase();
  const cap = unescapeHtml(String(props.cap ?? ""));
  const heightsRaw = props.chartHeights;
  const chartHeights: number[] = Array.isArray(heightsRaw)
    ? (heightsRaw as unknown[]).map((v) =>
        typeof v === "number" ? v : 0,
      )
    : [20, 15, 10, 5, 2];

  withPaneClip(ctx, rect, () => {
    // Card entrance: ovr-pop @ 0.3s delay, 0.6s.
    const t = clamp01((sceneElapsed - 0.3) / 0.6);
    if (t <= 0) return;
    let scale: number, cardOpacity: number;
    if (t < 0.6) {
      const k = t / 0.6;
      const eased = easeOutBack(k);
      scale = 0 + (1.15 - 0) * eased;
      cardOpacity = clamp01(k * 1.5);
    } else {
      const k = (t - 0.6) / 0.4;
      scale = 1.15 + (1 - 1.15) * k;
      cardOpacity = 1;
    }

    const cardW = cqwClampSized(60, 22.1, 240, rect.w, sizeMult);
    // Layout: padding + head + num + bars + cap. Approximate cardH.
    const pad = cqwClampSized(6, 1.95, 24, rect.w, sizeMult);
    const headH = cqwClampSized(10, 3.12, 40, rect.w, sizeMult);
    const numH = cqwClampSized(14, 3.77, 60, rect.w, sizeMult);
    const barsH = cqwClampSized(14, 3.77, 60, rect.w, sizeMult);
    const capH = cqwClampSized(10, 2.03, 36, rect.w, sizeMult); // line-height ≈ 1.3
    const gap = cqwClampSized(2, 0.65, 8, rect.w, sizeMult);
    const cardH =
      pad + headH + gap + numH + gap + barsH + gap + capH + pad;
    const pos = anchoredCardRect(rect, props, cardW, cardH);

    ctx.save();
    ctx.globalAlpha = cardOpacity;
    ctx.translate(pos.cx, pos.cy);
    ctx.scale(scale, scale);

    // Card body: ink with gold border + radius.
    const radius = cqwClampSized(4, 1.69, 24, rect.w, sizeMult);
    const borderW = cqwClampSized(1, 0.33, 4, rect.w, sizeMult);
    roundedRectPath(ctx, -cardW / 2, -cardH / 2, cardW, cardH, radius);
    ctx.fillStyle = theme.ink;
    ctx.fill();
    ctx.strokeStyle = theme.gold;
    ctx.lineWidth = borderW;
    ctx.stroke();

    // Walking cursor down the card, content-area only.
    const contentX = -cardW / 2 + pad;
    const contentW = cardW - pad * 2;
    let yCursor = -cardH / 2 + pad;

    // Head row: icon pill (left) + label (right).
    const iconSize = headH;
    roundedRectPath(
      ctx,
      contentX,
      yCursor,
      iconSize,
      iconSize,
      iconSize * 0.18,
    );
    ctx.fillStyle = theme.gold;
    ctx.fill();
    const iconPx = cqwClampSized(10, 2.08, 26, rect.w, sizeMult);
    ctx.font = `${iconPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
    ctx.fillStyle = theme.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(icon, contentX + iconSize / 2, yCursor + iconSize / 2);

    if (label) {
      const labelPx = cqwClampSized(8, 1.3, 22, rect.w, sizeMult);
      ctx.font = `${labelPx}px ${quoteFont(theme.fontMono)}, ui-monospace, monospace`;
      ctx.fillStyle = theme.gold;
      ctx.textAlign = "right";
      ctx.fillText(
        truncateToWidth(ctx, label, contentW - iconSize - gap),
        contentX + contentW,
        yCursor + iconSize / 2,
      );
    }
    yCursor += headH + gap;

    // Big number row.
    if (num) {
      const numPx = cqwClampSized(14, 3.77, 60, rect.w, sizeMult);
      ctx.font = `${numPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
      ctx.fillStyle = theme.goldGlow;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(num, contentX, yCursor + numH / 2);
      // Sub (smaller, 0.7 opacity).
      if (numSub) {
        const subPx = cqwClampSized(8, 1.82, 24, rect.w, sizeMult);
        const numWidth = ctx.measureText(num).width;
        ctx.font = `400 ${subPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
        ctx.globalAlpha = cardOpacity * 0.7;
        ctx.fillText(
          numSub,
          contentX + numWidth + gap,
          yCursor + numH / 2,
        );
        ctx.globalAlpha = cardOpacity;
      }
    }
    yCursor += numH + gap;

    // Chart bars — 5 evenly-spaced columns, gold gradient fills.
    // Each bar's per-bar grow keyframe: 0.3s ease starting at
    // 0.9s + (i * 0.1s) after scene start. We're already at the
    // card-elapsed timeline; the card entrance ended at 0.9s
    // (0.3 delay + 0.6 dur), so bars start growing at sceneElapsed
    // 0.9, 1.0, 1.1, 1.2, 1.3.
    const barCount = chartHeights.length || 5;
    const barGap = cqwClampSized(1, 0.52, 6, rect.w, sizeMult);
    const barW = (contentW - barGap * (barCount - 1)) / barCount;
    for (let i = 0; i < barCount; i++) {
      const heightPct = Math.max(0, Math.min(100, chartHeights[i] ?? 0));
      const targetH = (heightPct / 100) * barsH;
      const barStart = 0.9 + i * 0.1;
      const barT = clamp01((sceneElapsed - barStart) / 0.3);
      const grow = easeOutGlide(barT);
      const drawnH = targetH * grow;
      const barX = contentX + i * (barW + barGap);
      const barY = yCursor + barsH - drawnH;
      const grad = ctx.createLinearGradient(barX, barY, barX, barY + drawnH);
      grad.addColorStop(0, theme.goldGlow);
      grad.addColorStop(1, theme.goldDeep);
      ctx.fillStyle = grad;
      const barRad = cqwClampSized(0.5, 0.33, 4, rect.w, sizeMult);
      roundedRectPath(ctx, barX, barY, barW, drawnH, barRad);
      ctx.fill();
    }
    yCursor += barsH + gap;

    // Caption (italic Fraunces, bone-mid).
    if (cap) {
      const capPx = cqwClampSized(8, 1.56, 22, rect.w, sizeMult);
      ctx.font = `italic 400 ${capPx}px ${quoteFont(theme.fontEditorial)}, Georgia, serif`;
      ctx.fillStyle = theme.boneMid;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(truncateToWidth(ctx, cap, contentW), contentX, yCursor);
    }

    ctx.restore();
  });
};

// ── 13. anchored_stamp (stampimpr) ────────────────────────────────
//
// Rectangular stamp with thick coloured border, small mono label
// above, big display text inside. Variants: default (alert/red),
// .success (green), .gold. Entrance: ovr-stamp — rotate/scale settle.

// v0.30 Phase 4c — factors ×1.30 to match v0.28.2 CSS upsizing
// (CSS lives at cssAnimationLibrary.ts — see corresponding .ovr-* rule).
const anchoredStampRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  // v0.30 Phase 4b — read sizeBucket multiplier forwarded by
  // deterministicExport.ts dispatcher. 1 when missing (legacy
  // call sites, non-v29 scenes). Feeds cqwClampSized() below.
  const sizeMult = readSizeMult(props);
  const text = unescapeHtml(String(props.text ?? "")).toUpperCase();
  const sub = unescapeHtml(String(props.sub ?? "")).toUpperCase();
  if (!text) return;
  const tone = String(props.tone ?? "alert").toLowerCase();
  const isSuccess = tone === "success";
  const isGold = tone === "gold";
  const borderColor = isSuccess
    ? theme.success
    : isGold
      ? theme.gold
      : theme.alert;
  const textColor = isSuccess
    ? theme.successGlow
    : isGold
      ? theme.goldGlow
      : theme.alertGlow;

  withPaneClip(ctx, rect, () => {
    // Animation: 0.5s @ 0.3s delay, ovr-stamp keyframe.
    //   0%: rotate(-25deg) scale(2), opacity 0
    //   60%: rotate(-3deg) scale(1.1), opacity 1
    //   100%: rotate(-3deg) scale(1), opacity 1
    const t = clamp01((sceneElapsed - 0.3) / 0.5);
    if (t <= 0) return;
    let rotateDeg: number, scale: number, opacity: number;
    if (t < 0.6) {
      const k = t / 0.6;
      const eased = easeOutBack(k);
      rotateDeg = -25 + (-3 - -25) * eased;
      scale = 2 + (1.1 - 2) * eased;
      opacity = clamp01(k * 1.5);
    } else {
      const k = (t - 0.6) / 0.4;
      rotateDeg = -3;
      scale = 1.1 + (1 - 1.1) * k;
      opacity = 1;
    }

    const cardW = cqwClampSized(40, 18.2, 200, rect.w, sizeMult);
    // Card height ≈ small label + gap + big text + padding × 2.
    const padX = cqwClampSized(6, 2.31, 24, rect.w, sizeMult);
    const padY = cqwClampSized(4, 1.65, 20, rect.w, sizeMult);
    const labelPx = cqwClampSized(7, 1.17, 16, rect.w, sizeMult);
    const textPx = cqwClampSized(14, 3.64, 56, rect.w, sizeMult);
    const lineGap = cqwClampSized(2, 0.52, 8, rect.w, sizeMult);
    const cardH = padY * 2 + (sub ? labelPx + lineGap : 0) + textPx;
    const pos = anchoredCardRect(rect, props, cardW, cardH);

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(pos.cx, pos.cy);
    ctx.rotate((rotateDeg * Math.PI) / 180);
    ctx.scale(scale, scale);

    // Box: ink fill, thick coloured border, slight radius.
    const borderW = cqwClampSized(2, 0.65, 8, rect.w, sizeMult);
    const radius = cqwClampSized(2, 1.3, 12, rect.w, sizeMult);
    roundedRectPath(ctx, -cardW / 2, -cardH / 2, cardW, cardH, radius);
    ctx.fillStyle = theme.ink;
    ctx.fill();
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderW;
    ctx.stroke();

    ctx.textAlign = "center";
    let yCursor = -cardH / 2 + padY;
    if (sub) {
      ctx.font = `${labelPx}px ${quoteFont(theme.fontMono)}, ui-monospace, monospace`;
      ctx.fillStyle = theme.boneMid;
      ctx.textBaseline = "top";
      ctx.fillText(sub, 0, yCursor);
      yCursor += labelPx + lineGap;
    }
    ctx.font = `${textPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
    ctx.fillStyle = textColor;
    ctx.textBaseline = "top";
    ctx.fillText(text, 0, yCursor);

    ctx.restore();
  });
};

// ── 14. anchored_miniphone ────────────────────────────────────────
//
// Tiny phone mockup ~10% pane width: dark bezel, screen with header
// + big rate + chart + CTA pill. Entrance: ovr-slideUp — emerges
// from below the hand.

// v0.30 Phase 4c — factors ×1.30 to match v0.28.2 CSS upsizing
// (CSS lives at cssAnimationLibrary.ts — see corresponding .ovr-* rule).
const anchoredMiniphoneRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  // v0.30 Phase 4b — read sizeBucket multiplier forwarded by
  // deterministicExport.ts dispatcher. 1 when missing (legacy
  // call sites, non-v29 scenes). Feeds cqwClampSized() below.
  const sizeMult = readSizeMult(props);
  const appLabel = unescapeHtml(String(props.appLabel ?? ""));
  const rateText = unescapeHtml(String(props.rate ?? "")).toUpperCase();
  const trend = unescapeHtml(String(props.trend ?? ""));
  const cta = unescapeHtml(String(props.cta ?? "")).toUpperCase();
  const heightsRaw = props.chartHeights;
  const chartHeights: number[] = Array.isArray(heightsRaw)
    ? (heightsRaw as unknown[]).map((v) =>
        typeof v === "number" ? v : 0,
      )
    : [30, 45, 38, 60, 70, 90];

  withPaneClip(ctx, rect, () => {
    // Animation: 0.7s @ 0.3s delay, ovr-slideUp keyframe.
    //   0%: translateY(30%) scale(0.6), opacity 0
    //   100%: translateY(-50%) scale(1), opacity 1
    // Note: -50% is the "centred" baseline (translate(-50%, -50%)
    // is the .ovr default); we apply the delta as pixel y-shift.
    const t = clamp01((sceneElapsed - 0.3) / 0.7);
    if (t <= 0) return;
    const eased = easeOutBack(t);
    const yOffsetPct = 30 + (-50 - 30) * eased; // 30% → -50%
    const scale = 0.6 + (1 - 0.6) * eased;
    const opacity = clamp01(t * 1.5);

    const cardW = cqwClampSized(36, 13, 140, rect.w, sizeMult);
    const cardH = cardW * (19 / 9); // aspect 9/19
    const pos = anchoredCardRect(rect, props, cardW, cardH);
    const yShiftPx = ((yOffsetPct - -50) / 100) * cardH;
    const cx = pos.cx;
    const cy = pos.cy + yShiftPx;

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Phone bezel: ink-soft body with thin gold inner stroke.
    const bezelRadius = cqwClampSized(4, 2.41, 32, rect.w, sizeMult);
    roundedRectPath(
      ctx,
      -cardW / 2,
      -cardH / 2,
      cardW,
      cardH,
      bezelRadius,
    );
    ctx.fillStyle = theme.ink;
    ctx.fill();
    ctx.strokeStyle = "#1F1F1F";
    ctx.lineWidth = cqwClampSized(0.5, 0.33, 4, rect.w, sizeMult);
    ctx.stroke();

    // Notch — small black pill at top.
    const notchW = cardW * 0.36;
    const notchH = cqwClampSized(2, 1.04, 12, rect.w, sizeMult);
    const notchY = -cardH / 2 + cqwClampSized(1, 0.65, 8, rect.w, sizeMult);
    roundedRectPath(ctx, -notchW / 2, notchY, notchW, notchH, notchH / 2);
    ctx.fillStyle = "#000";
    ctx.fill();

    // Screen — inset from bezel.
    const insetTop = cqwClampSized(4, 2.21, 28, rect.w, sizeMult);
    const insetX = cqwClampSized(1, 0.72, 6, rect.w, sizeMult);
    const screenX = -cardW / 2 + insetX;
    const screenY = -cardH / 2 + insetTop;
    const screenW = cardW - insetX * 2;
    const screenH = cardH - insetTop - insetX;
    const screenRad = cqwClampSized(3, 1.69, 24, rect.w, sizeMult);
    roundedRectPath(ctx, screenX, screenY, screenW, screenH, screenRad);
    const screenGrad = ctx.createLinearGradient(
      screenX,
      screenY,
      screenX,
      screenY + screenH,
    );
    screenGrad.addColorStop(0, "#161616");
    screenGrad.addColorStop(1, "#0a0a0a");
    ctx.fillStyle = screenGrad;
    ctx.fill();

    // Screen interior: header + rate + chart + cta.
    const screenPadX = cqwClampSized(2, 0.85, 10, rect.w, sizeMult);
    const screenPadY = cqwClampSized(2, 1.04, 12, rect.w, sizeMult);
    const innerX = screenX + screenPadX;
    const innerW = screenW - screenPadX * 2;
    let yCursor = screenY + screenPadY;

    // Header — gold dot + mono label.
    if (appLabel) {
      const headPx = cqwClampSized(7, 1.04, 14, rect.w, sizeMult);
      const dotR = cqwClampSized(1, 0.33, 4, rect.w, sizeMult);
      ctx.beginPath();
      ctx.arc(innerX + dotR, yCursor + headPx / 2, dotR, 0, Math.PI * 2);
      ctx.fillStyle = theme.gold;
      ctx.fill();
      ctx.font = `${headPx}px ${quoteFont(theme.fontMono)}, ui-monospace, monospace`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = theme.gold;
      ctx.fillText(
        truncateToWidth(ctx, appLabel, innerW - dotR * 3),
        innerX + dotR * 3,
        yCursor + headPx / 2,
      );
      yCursor += headPx + cqwClampSized(1, 0.65, 6, rect.w, sizeMult);
    }

    // Rate (big display) + trend (small).
    if (rateText) {
      const ratePx = cqwClampSized(10, 2.21, 32, rect.w, sizeMult);
      ctx.font = `${ratePx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = theme.goldGlow;
      ctx.fillText(rateText, innerX, yCursor);
      if (trend) {
        const rateW = ctx.measureText(rateText).width;
        const trendPx = cqwClampSized(7, 1.04, 14, rect.w, sizeMult);
        ctx.font = `${trendPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
        ctx.fillStyle = theme.successGlow;
        ctx.fillText(trend, innerX + rateW + 4, yCursor + 2);
      }
      yCursor += ratePx + cqwClampSized(2, 0.65, 8, rect.w, sizeMult);
    }

    // Chart — bottom-aligned bars.
    const ctaH = cqwClampSized(4, 1.69, 14, rect.w, sizeMult);
    const ctaY = screenY + screenH - screenPadY - ctaH;
    const chartTop = yCursor;
    const chartBottom = ctaY - cqwClampSized(1, 0.65, 4, rect.w, sizeMult);
    const chartHpx = chartBottom - chartTop;
    if (chartHpx > 0) {
      const barCount = chartHeights.length;
      const barGap = cqwClampSized(0.5, 0.17, 3, rect.w, sizeMult);
      const barW = (innerW - barGap * (barCount - 1)) / barCount;
      for (let i = 0; i < barCount; i++) {
        const pct = Math.max(0, Math.min(100, chartHeights[i] ?? 0));
        const drawnH = (pct / 100) * chartHpx;
        const bx = innerX + i * (barW + barGap);
        const by = chartBottom - drawnH;
        const grad = ctx.createLinearGradient(bx, by, bx, by + drawnH);
        grad.addColorStop(0, theme.goldGlow);
        grad.addColorStop(1, theme.goldDeep);
        ctx.fillStyle = grad;
        const barRad = cqwClampSized(0.25, 0.17, 2, rect.w, sizeMult);
        roundedRectPath(ctx, bx, by, barW, drawnH, barRad);
        ctx.fill();
      }
    }

    // CTA pill at bottom of screen.
    if (cta) {
      const ctaRad = cqwClampSized(0.5, 0.34, 4, rect.w, sizeMult);
      roundedRectPath(ctx, innerX, ctaY, innerW, ctaH, ctaRad);
      ctx.fillStyle = theme.gold;
      ctx.fill();
      const ctaPx = cqwClampSized(7, 0.91, 12, rect.w, sizeMult);
      ctx.font = `800 ${ctaPx}px ${quoteFont(theme.fontBody)}, system-ui, sans-serif`;
      ctx.fillStyle = theme.ink;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        truncateToWidth(ctx, cta, innerW),
        innerX + innerW / 2,
        ctaY + ctaH / 2,
      );
    }

    ctx.restore();
  });
};

// ── 15. anchored_coinstack ────────────────────────────────────────
//
// Stacked column of 3–5 coin discs (radial-gradient gold ellipses
// with a ₹ glyph centred on each), with a small label caption
// above the stack and an optional larger `num` field above the
// label. CSS reference: .ovr-coinstack in cssAnimationLibrary.ts.
//
// Each coin is a horizontal ellipse (~cardW × 0.2cardW) drawn by
// applying a y-squash via ctx.scale before an `arc()` of radius
// cardW/2. This keeps the canvas op surface to `arc` (one per
// coin), which the Phase 4c smoke counts directly.
//
// CSS animation is a per-coin staggered drop (coin-drop, 0.5s);
// the canvas fallback uses the simpler easeOutGlide opacity / y
// ramp the rest of the anchored family uses. Practical divergence
// is that all coins fade in together on canvas rather than
// staggered — acceptable fallback fidelity per the file's
// existing "good-enough" pattern.

// v0.30 Phase 4c — new canvas renderer for anchored_coinstack
// (CSS lives at cssAnimationLibrary.ts — see .ovr-coinstack rule).
const anchoredCoinstackRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  // sizeMult propagation matches the other anchored renderers —
  // read from props._sizeMult forwarded by deterministicExport.ts
  // (Phase 4b dispatch).
  const sizeMult = readSizeMult(props);
  const label = unescapeHtml(String(props.label ?? ""));
  const num = unescapeHtml(String(props.num ?? ""));
  // coinCount clamped to [3, 5], default 4. Accept both
  // `coinCount` (Phase 4c spec wording) and the CSS-renderer's
  // `count` prop so the canvas reads whichever the data carries.
  const rawCount =
    typeof props.coinCount === "number" && Number.isFinite(props.coinCount)
      ? Math.floor(props.coinCount as number)
      : typeof props.count === "number" && Number.isFinite(props.count)
        ? Math.floor(props.count as number)
        : 4;
  const coinCount = Math.max(3, Math.min(5, rawCount));

  withPaneClip(ctx, rect, () => {
    // Entrance ramp: same easeOutGlide family the other anchored
    // renderers use. 0.7s after 0.3s delay.
    const t = clamp01((sceneElapsed - 0.3) / 0.7);
    if (t <= 0) return;
    const eased = easeOutGlide(t);
    // Same ovr-drop-style y interpolation statbadge uses:
    // -260% → -50% measured in card-height percentages.
    const yOffsetPct = -260 + (-50 - -260) * eased;
    const opacity = eased;

    // CSS: .ovr-coinstack { width: 11.7cqw; height: 16.71cqw }
    // → aspect = 16.71 / 11.7 ≈ 1.428.
    const cardW = cqwClampSized(28, 11.7, 160, rect.w, sizeMult);
    const cardH = cardW * (16.71 / 11.7);
    const pos = anchoredCardRect(rect, props, cardW, cardH);
    const yShiftPx = ((yOffsetPct - -50) / 100) * cardH;
    const cx = pos.cx;
    const cy = pos.cy + yShiftPx;

    // Mood palette — same alert / success / default cascade the
    // other anchored renderers use. Drives the coin border tint
    // and the label glow colour.
    const mood = String(props.mood ?? "").toLowerCase();
    const isAlert = mood === "alert" || mood === "warning";
    const isSuccess = mood === "success";
    const accentGlow = isAlert
      ? theme.alertGlow
      : isSuccess
        ? theme.successGlow
        : theme.goldGlow;
    const coinBorderColor = isAlert
      ? theme.alert
      : isSuccess
        ? theme.success
        : "rgba(184,134,11,0.6)"; // CSS literal for the default tint

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(cx, cy);

    // Coin geometry — all dimensions scaled off cardW so sizeMult
    // flows through uniformly. CSS coin width 10.72cqw, height
    // 2.34cqw → as fractions of cardW: 10.72/11.7 and 2.34/11.7.
    const coinW = cardW * (10.72 / 11.7);
    const coinH = cardW * (2.34 / 11.7);
    // CSS coin bottoms in cqw: 0, 1.82, 3.71, 5.53, 7.35. Divided
    // by the card's height-in-cqw (16.71) to get a fraction of
    // cardH; multiplied by cardH for the pixel offset from the
    // card's bottom edge.
    const COIN_BOTTOMS_CQW = [0, 1.82, 3.71, 5.53, 7.35];
    const coinBorderW = Math.max(
      1,
      cqwClampSized(0.5, 0.17, 4, rect.w, sizeMult),
    );
    const ratioYSquash = coinH / coinW;

    // Draw each coin bottom-up. Use ctx.scale to y-squash a circle
    // into the right ellipse aspect, so the actual draw op is
    // `arc()` — the Phase 4c smoke counts arcs to verify coin
    // count.
    for (let i = 0; i < coinCount; i++) {
      const bottomFraction = COIN_BOTTOMS_CQW[i] / 16.71;
      const coinCenterY = cardH / 2 - bottomFraction * cardH - coinH / 2;
      ctx.save();
      ctx.translate(0, coinCenterY);
      ctx.scale(1, ratioYSquash);
      // Radial gradient: CSS uses
      // radial-gradient(ellipse at 50% 30%, gold-glow, gold 60%,
      // gold-deep). After scaling, the gradient is drawn in the
      // squashed local frame — the centre offset of -coinW × 0.2
      // approximates "30% from top" once the y-squash is applied.
      const grad = ctx.createRadialGradient(
        0,
        -coinW * 0.2,
        0,
        0,
        0,
        coinW / 2,
      );
      grad.addColorStop(0, theme.goldGlow);
      grad.addColorStop(0.6, theme.gold);
      grad.addColorStop(1, theme.goldDeep);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, coinW / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = coinBorderColor;
      ctx.lineWidth = coinBorderW;
      ctx.stroke();
      ctx.restore();
      // ₹ glyph painted in the un-squashed frame so the character
      // renders with its native aspect ratio.
      const glyphPx = cqwClampSized(10, 1.82, 28, rect.w, sizeMult);
      ctx.font = `${glyphPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("\u20B9", 0, coinCenterY - coinH * 0.05);
    }

    // Label / num caption — CSS positions .coin-label at
    // `top: -3.71cqw` (above the container's top edge). The spec's
    // Phase 4c §2 mentions an optional `num` (larger) above the
    // label; the current React render path emits only the label,
    // so the canvas drops the num pass when num is empty —
    // matching the live preview byte-for-byte in that case.
    if (label || num) {
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      // CSS: top: -3.71cqw is the label's offset from the
      // container top. Expressed as a fraction of cardW (since
      // cardW = 11.7cqw): 3.71 / 11.7.
      const labelOffsetPx = (3.71 / 11.7) * cardW;
      const labelY = -cardH / 2 - labelOffsetPx;
      const labelPx = cqwClampSized(13, 2.34, 50, rect.w, sizeMult);
      const shadowOff = cqwClampSized(2, 0.33, 8, rect.w, sizeMult);
      if (num) {
        // Larger num above the label.
        const numPx = labelPx * 1.6;
        ctx.font = `800 ${numPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
        const numY = labelY - labelPx * 1.1;
        ctx.fillStyle = theme.ink;
        ctx.fillText(num, shadowOff, numY + shadowOff);
        ctx.fillStyle = accentGlow;
        ctx.fillText(num, 0, numY);
      }
      if (label) {
        ctx.font = `800 ${labelPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
        ctx.fillStyle = theme.ink;
        ctx.fillText(label, shadowOff, labelY + shadowOff);
        ctx.fillStyle = accentGlow;
        ctx.fillText(label, 0, labelY);
      }
    }

    ctx.restore();
  });
};

// ── 16. anchored_scroll ────────────────────────────────────────────
//
// Wide horizontal parchment with a small all-caps title up top and
// an italic body quote below. CSS reference: .ovr-scroll in
// cssAnimationLibrary.ts. The CSS uses a 3D ovr-unfold entrance
// (perspective rotateX) that the canvas can't easily replicate;
// we approximate with the standard easeOutGlide opacity ramp the
// rest of the anchored family uses.
//
// Geometry choices match the Phase 4c spec § 3:
//   - parchment background drawn via fillRect with a vertical
//     gradient (matches CSS linear-gradient(180deg, #faf2dc,
//     #e8d5a0)). Single fillRect op so the smoke can assert on it.
//   - two darker rolled edges left/right at 6% inset, also via
//     fillRect (one per side).
//   - mood drives a thin tinted strokeRect border (alert / success
//     / default gold). CSS has no border on .ovr-scroll, only a
//     box-shadow we can't render here — the border substitutes for
//     visual definition on canvas.

// v0.30 Phase 4c — new canvas renderer for anchored_scroll
// (CSS lives at cssAnimationLibrary.ts — see .ovr-scroll rule).
const anchoredScrollRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  const sizeMult = readSizeMult(props);
  // Accept both the Phase 4c spec wording (head / quote) and the
  // React-side cssAnimationLibrary.ts render path's prop names
  // (title / body) — the canvas matches whichever the data carries.
  const head = unescapeHtml(
    String(props.head ?? props.title ?? ""),
  ).toUpperCase();
  const quote = unescapeHtml(String(props.quote ?? props.body ?? ""));
  if (!head && !quote) return;

  withPaneClip(ctx, rect, () => {
    const t = clamp01((sceneElapsed - 0.3) / 0.7);
    if (t <= 0) return;
    const opacity = easeOutGlide(t);

    // CSS: .ovr-scroll { width: 22.1cqw; height: 11.9cqw } →
    // aspect = 11.9 / 22.1 ≈ 0.538 (the widest of the anchored
    // family).
    const cardW = cqwClampSized(60, 22.1, 280, rect.w, sizeMult);
    const cardH = cardW * (11.9 / 22.1);
    const pos = anchoredCardRect(rect, props, cardW, cardH);

    // Mood palette — same cascade as the other anchored renderers.
    // Drives the thin border tint.
    const mood = String(props.mood ?? "").toLowerCase();
    const isAlert = mood === "alert" || mood === "warning";
    const isSuccess = mood === "success";
    const borderColor = isAlert
      ? theme.alert
      : isSuccess
        ? theme.success
        : theme.gold;

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(pos.cx, pos.cy);

    // Parchment background — vertical gradient matching CSS
    // linear-gradient(180deg, #faf2dc, #e8d5a0). One fillRect op
    // (the smoke counts on this).
    const bgGrad = ctx.createLinearGradient(0, -cardH / 2, 0, cardH / 2);
    bgGrad.addColorStop(0, "#faf2dc");
    bgGrad.addColorStop(1, "#e8d5a0");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(-cardW / 2, -cardH / 2, cardW, cardH);

    // Border — 2px ink stroke for definition (CSS has no border on
    // .ovr-scroll; box-shadow approximates depth there but is
    // expensive on canvas). Mood-tinted.
    const borderW = cqwClampSized(1, 0.25, 4, rect.w, sizeMult);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderW;
    ctx.strokeRect(-cardW / 2, -cardH / 2, cardW, cardH);

    // Rolled edges — two darker bars left/right at 6% inset
    // (per spec). Vertical gradient gold-deep → wood-dark mirrors
    // the CSS rolled-edge gradient on .ovr-scroll::before / ::after.
    const rolledInset = cardW * 0.06;
    const rolledW = cqwClampSized(2, 0.72, 10, rect.w, sizeMult);
    const rolledVMargin = cqwClampSized(1, 0.52, 6, rect.w, sizeMult);
    const rolledTop = -cardH / 2 + rolledVMargin;
    const rolledHeight = cardH - rolledVMargin * 2;
    const rolledGrad = ctx.createLinearGradient(
      0,
      rolledTop,
      0,
      rolledTop + rolledHeight,
    );
    rolledGrad.addColorStop(0, theme.goldDeep);
    rolledGrad.addColorStop(1, "#6b4d0c");
    ctx.fillStyle = rolledGrad;
    // Left rolled edge.
    ctx.fillRect(
      -cardW / 2 + rolledInset,
      rolledTop,
      rolledW,
      rolledHeight,
    );
    // Right rolled edge.
    ctx.fillRect(
      cardW / 2 - rolledInset - rolledW,
      rolledTop,
      rolledW,
      rolledHeight,
    );

    // Text — head (Anton, all-caps, small) up top, then quote
    // (Fraunces italic) below. CSS padding: 1.37cqw vertical,
    // 2.02cqw horizontal.
    const padX = cqwClampSized(8, 2.02, 32, rect.w, sizeMult);
    const padY = cqwClampSized(6, 1.37, 24, rect.w, sizeMult);
    const headPx = cqwClampSized(13, 1.89, 36, rect.w, sizeMult);
    const quotePx = cqwClampSized(10, 1.3, 28, rect.w, sizeMult);
    const innerLeft = -cardW / 2 + padX;
    const innerTop = -cardH / 2 + padY;
    const innerW = cardW - padX * 2;

    if (head) {
      ctx.font = `${headPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
      ctx.fillStyle = theme.ink;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(truncateToWidth(ctx, head, innerW), innerLeft, innerTop);
    }

    if (quote) {
      // Italic in the font shorthand — matches the CSS
      // .sc-body { font-style: italic } and lets the smoke assert
      // on `font.includes("italic")`.
      ctx.font = `italic 400 ${quotePx}px ${quoteFont(theme.fontEditorial)}, Georgia, serif`;
      ctx.fillStyle = "#4a3815";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      const headGap = cqwClampSized(2, 0.65, 10, rect.w, sizeMult);
      const quoteY = innerTop + (head ? headPx + headGap : 0);
      ctx.fillText(truncateToWidth(ctx, quote, innerW), innerLeft, quoteY);
    }

    ctx.restore();
  });
};

// ── 17. data-reveal ───────────────────────────────────────────────
//
// v27 redesign. Fills the pane with mood surface (cream by default),
// renders eyebrow header + N rows of "label / value" pairs. The row
// at heroIndex gets hero-tier type and gold value colour. Each row
// staggers in via card-data-row-in (opacity ramp, 200ms delay then
// +80ms per index). Hero row also picks up hero-emphasize
// (1.04× scale ramp).

const dataRevealRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  const eyebrow = unescapeHtml(String(props.eyebrow ?? ""));
  const linesRaw = props.lines;
  const heroIndex =
    typeof props.heroIndex === "number" ? (props.heroIndex as number) : -1;
  const lines: Array<{ label: string; amount: string }> = Array.isArray(
    linesRaw,
  )
    ? (linesRaw as unknown[])
        .map((l) => {
          if (l && typeof l === "object") {
            const obj = l as Record<string, unknown>;
            return {
              label: unescapeHtml(String(obj.label ?? "")),
              amount: unescapeHtml(String(obj.amount ?? "")),
            };
          }
          return { label: "", amount: "" };
        })
        .filter((l) => l.label || l.amount)
    : [];

  withPaneClip(ctx, rect, () => {
    // Background: bone (mood-surface default).
    ctx.fillStyle = theme.bone;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

    // Layout: padding then eyebrow then rows.
    const pad = cqwClamp(20, 6, 80, rect.w);
    const innerX = rect.x + pad;
    const innerW = rect.w - pad * 2;

    // v0.28.0-x — Pre-compute total content height so we can start
    // yCursor at the vertical center, mirroring the CSS
    // `justify-content: center` on `.card-data` (display: flex;
    // flex-direction: column). Pre-v0.28.0-x the renderer started
    // yCursor at `rect.y + pad`, stacking content from the top of
    // the pane and leaving the bottom 60-80% of the frame empty —
    // exactly the symptom user reported on scene 13's export
    // (eyebrow + 2 rows crammed at the top, vast bone whitespace
    // below). The fix is purely vertical: row content (labels
    // left, values right) was already correct horizontally.
    const eyebrowPx = cqwClamp(12, 2, 18, rect.w);
    const eyebrowGap = cqwClamp(8, 4, 32, rect.w);
    const detailPx = cqwClamp(18, 3, 32, rect.w);
    const heroPx = cqwClamp(48, 9, 110, rect.w);
    const rowGap = cqwClamp(4, 0.8, 14, rect.w);

    let totalContentH = 0;
    if (eyebrow) totalContentH += eyebrowPx + eyebrowGap;
    for (let i = 0; i < lines.length; i++) {
      const isHero = i === heroIndex;
      totalContentH += isHero ? heroPx : detailPx;
      if (i < lines.length - 1) totalContentH += rowGap;
    }
    // Center the content block vertically. Math.max(pad, ...) keeps
    // the top padding when content overflows (long lists), so the
    // first row never collides with the pane top edge — same
    // behavior as flex `justify-content: center` when content
    // exceeds container height.
    let yCursor = rect.y + Math.max(pad, (rect.h - totalContentH) / 2);

    // Eyebrow.
    if (eyebrow) {
      ctx.font = `600 ${eyebrowPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
      ctx.fillStyle = theme.ink;
      ctx.globalAlpha = 0.6;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(
        eyebrow.toUpperCase(),
        innerX,
        yCursor,
      );
      ctx.globalAlpha = 1;
      yCursor += eyebrowPx + eyebrowGap;
    }

    // Rows.
    for (let i = 0; i < lines.length; i++) {
      const isHero = i === heroIndex;
      const rowDelay = 0.2 + i * 0.08;
      const rowT = clamp01((sceneElapsed - rowDelay) / 0.4);
      const rowOpacity = easeOutGlide(rowT);
      if (rowOpacity <= 0) continue;
      const rowH = isHero ? heroPx : detailPx;
      const rowMid = yCursor + rowH / 2;

      ctx.save();
      ctx.globalAlpha = rowOpacity;

      // Hero scale-up (4% over 1.5s, starting at 300ms).
      let scale = 1;
      if (isHero) {
        const scaleT = clamp01((sceneElapsed - 0.3) / 1.5);
        scale = 1 + 0.04 * easeOutGlide(scaleT);
        ctx.translate(rect.x + rect.w / 2, rowMid);
        ctx.scale(scale, scale);
        ctx.translate(-(rect.x + rect.w / 2), -rowMid);
      }

      // v0.28.0-x — textBaseline `middle` at rowMid centers text
      // visually within the row's allotted height. Pre-v0.28.0-x
      // used `alphabetic` at an offset placement that biased text
      // downward inside the row and left consecutive rows
      // visually unbalanced against each other (especially when
      // a small detail row sat above a tall hero row — the small
      // row's text rendered too low and the hero row's text was
      // pushed below the row middle). The `middle` baseline maps
      // cleanly onto the CSS `align-items: baseline` flex behaviour
      // when label and value share the same font size; for hero
      // rows the same pixel y centers the larger glyphs the same
      // way `align-items: baseline` does in the cascade.
      const labelFont = isHero
        ? `800 ${heroPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`
        : `500 ${detailPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
      ctx.font = labelFont;
      ctx.fillStyle = theme.ink;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(lines[i].label, innerX, rowMid);

      // Value (right). Hero gets gold; non-hero matches text colour.
      ctx.fillStyle = isHero ? theme.gold : theme.ink;
      ctx.textAlign = "right";
      ctx.fillText(lines[i].amount, innerX + innerW, rowMid);

      ctx.restore();
      yCursor += rowH + rowGap;
    }
  });
};

// ── 16. pull-quote ────────────────────────────────────────────────
//
// v27 redesign. Mood surface fill, italic display-tier quote, mono
// attribution below. Quote slides up + fades; hero variants pick up
// hero-emphasize for the scale ramp.

const pullQuoteRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  const text = unescapeHtml(String(props.text ?? ""));
  const attribution = unescapeHtml(String(props.attribution ?? ""));
  if (!text) return;

  withPaneClip(ctx, rect, () => {
    // Background: bone.
    ctx.fillStyle = theme.bone;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

    // Animation: opacity + translateY ramp 200ms delay, 600ms.
    //   from: opacity 0, translateY(12px)
    //   to:   opacity 1, translateY(0)
    const t = clamp01((sceneElapsed - 0.2) / 0.6);
    if (t <= 0) return;
    const eased = easeOutGlide(t);
    const yShift = 12 * (1 - eased);
    const opacity = eased;

    // Hero emphasize (4% scale, 1.5s @ 800ms).
    const scaleT = clamp01((sceneElapsed - 0.8) / 1.5);
    const scale = 1 + 0.04 * easeOutGlide(scaleT);

    const pad = cqwClamp(48, 9, 120, rect.w);
    const textPx = cqwClamp(48, 9, 110, rect.w);
    const attrPx = cqwClamp(12, 2, 18, rect.w);

    ctx.save();
    ctx.globalAlpha = opacity;

    // Word-wrap the quote within (rect.w - pad*2).
    const innerW = rect.w - pad * 2;
    ctx.font = `italic 500 ${textPx}px ${quoteFont(theme.fontDisplay)}, Georgia, serif`;
    const wrapped = wrapText(ctx, text, innerW);

    // Vertical centring for the quote block + attribution.
    const lineH = textPx * 1.18;
    const blockH =
      wrapped.length * lineH +
      (attribution ? attrPx + cqwClamp(32, 4, 56, rect.w) : 0);
    const startY = rect.y + (rect.h - blockH) / 2;

    // Apply hero scale around block centre.
    const blockCx = rect.x + rect.w / 2;
    const blockCy = startY + blockH / 2;
    ctx.translate(blockCx, blockCy);
    ctx.scale(scale, scale);
    ctx.translate(-blockCx, -blockCy + yShift);

    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = theme.ink;
    for (let i = 0; i < wrapped.length; i++) {
      ctx.fillText(wrapped[i], rect.x + pad, startY + i * lineH);
    }

    if (attribution) {
      const attrY =
        startY + wrapped.length * lineH + cqwClamp(32, 4, 56, rect.w);
      ctx.font = `600 ${attrPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
      ctx.fillStyle = theme.ink;
      ctx.globalAlpha = opacity * 0.7;
      ctx.fillText(attribution.toUpperCase(), rect.x + pad, attrY);
    }

    ctx.restore();
  });
};

/** Wrap `text` to lines that each fit within `maxW`. Pure word
 *  wrapping — assumes whitespace is the only break point. Used by
 *  pull-quote (quote text wraps to multiple lines for long quotes). */
function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let cur = words[0];
  for (let i = 1; i < words.length; i++) {
    const tryLine = `${cur} ${words[i]}`;
    if (ctx.measureText(tryLine).width <= maxW) {
      cur = tryLine;
    } else {
      lines.push(cur);
      cur = words[i];
    }
  }
  lines.push(cur);
  return lines;
}

// ── v0.31.0p-parity-fix-E — sidebyside-numbers ────────────────────
//
// First v29/v31 cookbook card to receive a canvas-fallback renderer.
// The 22-card cookbook arc shipped CSS-only renderers in v0.29.0a
// through v0.31.0p; the implicit assumption was that the rasterize
// path (html-to-image) would always serve cookbook reels. v0.31.0p-
// parity-fix-D landed an opacity-force workaround for the rasterize
// path's known clone-walker bug, but the user-reported failure mode
// for P04 sidebyside_numbers persisted post-fix-D. The Fix D
// changelog (line 96) flagged the next-most-likely cause: the canvas-
// fallback path engaging (organic taint after 3 consecutive rasterize
// failures), at which point `drawCssAnimationsDirect` walks
// `[data-anim-id]` panes, looks up `sidebyside-numbers` in
// ANIMATION_CANVAS_RENDERERS, finds nothing, calls
// `recordAnimDroppedNoRenderer`, and silently drops the pane. The
// MP4 contains only master video + caption overlay; the card never
// appears.
//
// This renderer closes that gap for sidebyside-numbers specifically
// (the user's reported failure). The other 21 cookbook cards remain
// uncovered — each needs its own renderer with the same pattern.
// Fix E is incremental: ship the renderer that resolves the
// reported case, instrument the diagnostic to confirm whether the
// canvas-fallback path is actually the active failure mode for the
// user's piece, and use the answer to scope the rest.
//
// Why this renderer is harmless if canvas-fallback ISN'T the bug:
// `drawCssAnimationsDirect` is only invoked inside the
// `if (stageInTaintMode)` guard in `deterministicExport.ts` (line
// ~1301). For a working non-taint export, the dispatcher never
// runs, the renderer is never invoked, and the export composites
// via the rasterize path exactly as before. The only behavioral
// change is in taint mode, where cookbook cards previously
// vanished and now render.
//
// Visual goal: "good enough for a degraded export." Pixel parity
// with the CSS preview is NOT a goal. The renderer paints the
// background fill, the four text rows (tag eyebrow, label headline,
// hero number, sub-line caps), and the optional verdict checkmark,
// at roughly the same sizes and colors as the CSS. Per-element
// entrance timing matches the CSS keyframe order; the easing is
// the same `easeOutBack` analytic fit used by every other renderer
// in this file.
//
// CSS reference (packages/shared/src/render/cssAnimationLibrary.ts):
//   .sbs {
//     position: absolute; inset: 0;
//     background: var(--ink);
//     opacity: 0;
//     animation: v29-slideUp 0.4s cubic-bezier(0.5,1.4,0.5,1) forwards;
//   }
//   .pane-primary   .sbs { animation-delay: 0.3s;  }
//   .pane-secondary .sbs { animation-delay: 0.45s; }
//   .sbs[data-mood="alert"]   { background: #2a0a0a; }
//   .sbs[data-mood="success"] { background: #0a1f0a; }
//   .sbs-tag       { animation: v29-fadeUp 0.35s ease 0.5s forwards; }
//   .sbs-label     { animation: v29-fadeUp 0.4s  ease 0.7s forwards; }
//   .sbs-num-stat  { animation: v29-fadeUp 0.4s  ease 0.85s forwards;
//                    color: var(--gold-glow);                       }
//   .pane-secondary .sbs-num-stat { animation-delay: 1.05s; }
//   .sbs-num-sub   { animation: v29-fadeUp 0.4s  ease 1.05s forwards; }
//   .pane-secondary .sbs-num-sub  { animation-delay: 1.25s; }
//
// Per-mood text-color overrides:
//   .sbs[data-mood="alert"]   .sbs-num-stat { color: var(--alert-glow); }
//   .sbs[data-mood="success"] .sbs-num-stat { color: var(--success-glow); }
//   .sbs[data-mood="alert"]   .sbs-tag      { color: var(--alert-glow); }
//   .sbs[data-mood="success"] .sbs-tag      { color: var(--success-glow); }
//
// Hero-number content-aware sizing (v0.31.0g):
//   .sbs[data-text-length="short"] .sbs-num-stat { font-size: 9.0cqw * --v29-size-mult; }
//   .sbs[data-text-length="long"]  .sbs-num-stat { font-size: 5.0cqw * --v29-size-mult; }
//   default (medium)                              { font-size: 7.04cqw * --v29-size-mult; }
//
// Bucket thresholds match cssAnimationLibrary's bucketTextLength()
// (≤6 = short, ≥15 = long) — duplicated below since the helper is
// not exported from packages/shared.

/** Mirror of bucketTextLength() in cssAnimationLibrary.ts. */
function bucketSbsTextLength(s: string): "short" | "medium" | "long" {
  const n = s.length;
  if (n <= 6) return "short";
  if (n >= 15) return "long";
  return "medium";
}

/** Read slot from props._slot, defaulting to "primary". The
 *  dispatcher in deterministicExport.ts writes this from the pane
 *  wrapper's class. Used to apply secondary-pane delay offsets
 *  (.sbs container +0.15s; .sbs-num-stat / .sbs-num-sub +0.2s)
 *  matching the CSS per-pane overrides. */
function readSlot(
  props: Record<string, unknown>,
): "primary" | "secondary" | "tertiary" {
  const s = props._slot;
  return s === "secondary" || s === "tertiary" ? s : "primary";
}

/** Translate-Y offset for the v29-slideUp keyframe. From 20px to 0,
 *  multiplied by `(1 - eased progress)`. CSS source:
 *    @keyframes v29-slideUp {
 *      from { transform: translateY(20px); opacity: 0; }
 *      to   { transform: translateY(0);    opacity: 1; }
 *    }
 *  Returns a value in [0, 20] scaled by paneWidth-relative cqw so
 *  the magnitude reads the same at any pane size (CSS uses px so
 *  this is an approximation; close enough for a fallback). */
function slideUpYOffset(
  progress: number,
  paneWidth: number,
): number {
  const eased = easeOutBack(clamp01(progress));
  // CSS keyframe uses literal 20px; scale to pane-width so narrow
  // panes (PIP, lab probe) don't get a disproportionate offset.
  // 20px at the 1080px reference pane = ~1.85% of pane width.
  const maxOffset = paneWidth * 0.0185;
  return maxOffset * (1 - eased);
}

/** Translate-Y offset for v29-fadeUp. CSS source:
 *    @keyframes v29-fadeUp {
 *      from { transform: translateY(8px); opacity: 0; }
 *      to   { transform: translateY(0);   opacity: 1; }
 *    }
 *  Smaller motion than slideUp, simple ease (no overshoot). */
function fadeUpYOffset(
  progress: number,
  paneWidth: number,
): number {
  const t = clamp01(progress);
  const maxOffset = paneWidth * 0.0074; // 8/1080
  return maxOffset * (1 - t);
}

const sidebysideNumbersRenderer: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  const tag = unescapeHtml(String(props.tag ?? ""));
  // Label accepts <br> from cookbook spec — split on <br>/<br/>/<br />.
  const labelRaw = unescapeHtml(String(props.label ?? ""));
  const labelLines = labelRaw.split(/<br\s*\/?>/i).map((s) => s.trim()).filter((s) => s.length > 0);
  const num = unescapeHtml(String(props.num ?? ""));
  const sub = unescapeHtml(String(props.sub ?? ""));
  const moodRaw = props.mood;
  const mood: "alert" | "success" | "neutral" =
    moodRaw === "alert" || moodRaw === "success" ? moodRaw : "neutral";
  const winner = props.winner === true;
  const sizeMult = readSizeMult(props);
  const slot = readSlot(props);
  const lenBucket = bucketSbsTextLength(num);

  // Per-pane delay offsets — CSS uses different animation-delays for
  // .pane-secondary descendants. Container: primary 0.3s, secondary
  // 0.45s. Inner elements track the container delta (+0.15s) but
  // num-stat and num-sub get bigger offsets (+0.2s) per the CSS rules
  // at lines 4543, 4558 of cssAnimationLibrary.ts.
  const containerDelay = slot === "secondary" ? 0.45 : 0.3;
  const tagDelay = slot === "secondary" ? 0.65 : 0.5;
  const labelDelay = slot === "secondary" ? 0.85 : 0.7;
  const numDelay = slot === "secondary" ? 1.05 : 0.85;
  const subDelay = slot === "secondary" ? 1.25 : 1.05;

  withPaneClip(ctx, rect, () => {
    // Background fill — mood-driven. Defaults match the CSS rules at
    // lines 4384–4392 of cssAnimationLibrary.ts.
    const bgFill =
      mood === "alert"
        ? "#2a0a0a"
        : mood === "success"
          ? "#0a1f0a"
          : theme.ink;
    ctx.fillStyle = bgFill;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

    // Container entrance — v29-slideUp. Out-back overshoot easing.
    // Until the container's entrance starts, the whole card is at
    // opacity 0; we early-out so we don't pay for text rendering
    // that won't be visible anyway.
    const containerProgress = progressOf(sceneElapsed, containerDelay, 0.4);
    if (containerProgress <= 0) return;
    const containerOpacity = clamp01(containerProgress);
    const containerOffsetY = slideUpYOffset(containerProgress, rect.w);

    // Wrap the entire inner column in a translateY equivalent —
    // since canvas has no transform stack we simulate by offsetting
    // every Y coordinate by `containerOffsetY`. Also multiply
    // globalAlpha by the container's opacity for the fade-in.
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = prevAlpha * containerOpacity;

    // Layout. Padding mirrors CSS `padding: 1.48cqw` on .sbs. The
    // inner column is centered vertically and horizontally.
    const padX = cqwClamp(8, 1.48, 30, rect.w) * sizeMult;
    const padY = padX;
    const innerW = rect.w - padX * 2;

    // Font sizes — derived from CSS rules in cssAnimationLibrary.ts.
    // sbs-tag: 2.22cqw, sbs-label: 4.40cqw, sbs-num-stat: 7.04cqw
    // (9.0/5.0 for short/long buckets), sbs-num-sub: 2.22cqw.
    const tagPx = cqwClampSized(8, 2.22, 32, rect.w, sizeMult);
    const labelPx = cqwClampSized(14, 4.4, 64, rect.w, sizeMult);
    const numCqw = lenBucket === "short" ? 9.0 : lenBucket === "long" ? 5.0 : 7.04;
    const numPx = cqwClampSized(22, numCqw, 110, rect.w, sizeMult);
    const subPx = cqwClampSized(8, 2.22, 32, rect.w, sizeMult);

    // Inter-element gaps — CSS uses margin-bottom values: tag 1.48cqw,
    // label 2.22cqw, num-stat 0.93cqw. Approximated in pane-width cqw.
    const gapAfterTag = cqwClamp(4, 1.48, 24, rect.w) * sizeMult;
    const gapAfterLabel = cqwClamp(6, 2.22, 32, rect.w) * sizeMult;
    const gapAfterNum = cqwClamp(3, 0.93, 16, rect.w) * sizeMult;

    // Total column height (only counts rows that have content).
    let totalH = 0;
    if (tag.length > 0) totalH += tagPx + gapAfterTag;
    if (labelLines.length > 0) totalH += labelLines.length * labelPx * 1.0 + gapAfterLabel;
    if (num.length > 0) totalH += numPx + gapAfterNum;
    if (sub.length > 0) totalH += subPx;
    // Strip the trailing gap of whatever's last so vertical centering
    // is on the visible mass, not the would-be next row.
    if (sub.length > 0) {
      // sub is last, no trailing gap to remove
    } else if (num.length > 0) {
      totalH -= gapAfterNum;
    } else if (labelLines.length > 0) {
      totalH -= gapAfterLabel;
    } else if (tag.length > 0) {
      totalH -= gapAfterTag;
    }
    const yStart =
      rect.y +
      Math.max(padY, (rect.h - totalH) / 2) +
      containerOffsetY;
    const xCenter = rect.x + rect.w / 2;
    let yCursor = yStart;

    // Tag (eyebrow). Italic Fraunces, uppercase, gold (mood-driven).
    if (tag.length > 0) {
      const tagProgress = progressOf(sceneElapsed, tagDelay, 0.35);
      const tagOpacity = clamp01(tagProgress);
      const tagOffsetY = fadeUpYOffset(tagProgress, rect.w);
      ctx.globalAlpha = prevAlpha * containerOpacity * tagOpacity;
      ctx.fillStyle =
        mood === "alert"
          ? theme.alertGlow
          : mood === "success"
            ? theme.successGlow
            : theme.gold;
      ctx.font = `italic 400 ${tagPx}px ${quoteFont(theme.fontEditorial)}, serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      // Letter-spacing 0.28cqw — Canvas2D doesn't have native
      // letter-spacing in older browsers; render the uppercased
      // string as-is and rely on the font's natural metrics.
      ctx.fillText(tag.toUpperCase(), xCenter, yCursor + tagPx + tagOffsetY);
      yCursor += tagPx + gapAfterTag;
    }

    // Label (Anton headline, bone). Multi-line if the source had <br>.
    if (labelLines.length > 0) {
      const labelProgress = progressOf(sceneElapsed, labelDelay, 0.4);
      const labelOpacity = clamp01(labelProgress);
      const labelOffsetY = fadeUpYOffset(labelProgress, rect.w);
      ctx.globalAlpha = prevAlpha * containerOpacity * labelOpacity;
      ctx.fillStyle = theme.bone;
      ctx.font = `400 ${labelPx}px ${quoteFont("Anton")}, ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      for (let i = 0; i < labelLines.length; i++) {
        const line = truncateToWidth(ctx, labelLines[i], innerW);
        ctx.fillText(
          line,
          xCenter,
          yCursor + labelPx * (i + 1) + labelOffsetY,
        );
      }
      yCursor += labelLines.length * labelPx + gapAfterLabel;
    }

    // Hero number (Anton large, gold-glow / mood-glow).
    if (num.length > 0) {
      const numProgress = progressOf(sceneElapsed, numDelay, 0.4);
      const numOpacity = clamp01(numProgress);
      const numOffsetY = fadeUpYOffset(numProgress, rect.w);
      ctx.globalAlpha = prevAlpha * containerOpacity * numOpacity;
      ctx.fillStyle =
        mood === "alert"
          ? theme.alertGlow
          : mood === "success"
            ? theme.successGlow
            : theme.goldGlow;
      ctx.font = `400 ${numPx}px ${quoteFont("Anton")}, ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(
        truncateToWidth(ctx, num, innerW),
        xCenter,
        yCursor + numPx + numOffsetY,
      );
      yCursor += numPx + gapAfterNum;
    }

    // Sub-line (Manrope caps-bold, bone).
    if (sub.length > 0) {
      const subProgress = progressOf(sceneElapsed, subDelay, 0.4);
      const subOpacity = clamp01(subProgress);
      const subOffsetY = fadeUpYOffset(subProgress, rect.w);
      ctx.globalAlpha = prevAlpha * containerOpacity * subOpacity;
      ctx.fillStyle = theme.bone;
      ctx.font = `800 ${subPx}px ${quoteFont(theme.fontBody)}, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(
        truncateToWidth(ctx, sub.toUpperCase(), innerW),
        xCenter,
        yCursor + subPx + subOffsetY,
      );
      yCursor += subPx;
    }

    // Verdict checkmark overlay (top-right). Independent layer; not
    // animated separately (matches CSS where .sbs-verdict has no
    // explicit animation — inherits the parent's slideUp through
    // the container's alpha multiplier). Uses success-glow color
    // regardless of mood — the cookbook spec defines verdict as
    // "winner=true → green ✓", independent of the side's own mood.
    if (winner) {
      const verdictPx = cqwClampSized(14, 3.4, 56, rect.w, sizeMult);
      const verdictPad = cqwClamp(6, 1.85, 22, rect.w) * sizeMult;
      ctx.globalAlpha = prevAlpha * containerOpacity;
      ctx.fillStyle = theme.successGlow;
      ctx.font = `700 ${verdictPx}px ${quoteFont(theme.fontDisplay)}, system-ui, sans-serif`;
      ctx.textAlign = "right";
      ctx.textBaseline = "top";
      ctx.fillText(
        "✓",
        rect.x + rect.w - verdictPad,
        rect.y + verdictPad + containerOffsetY,
      );
    }

    ctx.globalAlpha = prevAlpha;
  });
};

// ── v0.31.0p-parity-fix-F — Generic cookbook fallback ─────────────
//
// Universal text-extracting renderer for cookbook cards (v29/v31)
// that don't have a dedicated entry in ANIMATION_CANVAS_RENDERERS.
// Reads string-valued props by convention-based key names (tag,
// label, stat, hero, sub, quote, attrName, etc.), classifies them
// into a 5-tier visual hierarchy (eyebrow / headline / hero / sub /
// list), and paints a vertical centered text stack with mood-driven
// background.
//
// Visual quality is "degraded but visible" — pixel parity with the
// CSS preview is NOT a goal. The goal is that no cookbook card
// vanishes from the MP4 when taint mode engages. Each card that
// matters enough to look pixel-perfect gets its own dedicated
// renderer added to ANIMATION_CANVAS_RENDERERS (the precedent set
// by Fix E for sidebyside-numbers).
//
// Why this exists in fix-F: Fix E shipped one cookbook renderer
// (sidebyside-numbers) and the user-reported failure ("none of the
// cookbook animations appear in the exported MP4") confirmed §3 of
// the Fix D postmortem — canvas-fallback engages on every cookbook
// reel and silently drops all 21 unmapped cards. Writing 21
// pixel-faithful renderers is weeks of work; this fallback makes
// every card visible TODAY at degraded fidelity, buying time to
// invest in faithful renderers card-by-card (or in eliminating
// the underlying taint source, which would obviate the renderers
// entirely).
//
// Animation: simple opacity fadeUp from sceneElapsed=0.3s to 0.9s.
// No per-element stagger, no overshoot easing — the generic visual
// doesn't justify the complexity. The background paints
// immediately (visible from frame 0 of the scene); the text fades
// in over the entrance window. This matches the cookbook's
// "container slides up, content fades in" general gesture closely
// enough for a fallback.
//
// Signature matches AnimationRenderer so the dispatcher in
// deterministicExport.ts can invoke it directly via the same
// `renderer(ctx, rect, props, sceneElapsed, theme)` call site as
// the registered renderers.

/** Pull the first non-empty string-valued prop matching one of the
 *  provided keys, in priority order. Returns "" if none match. The
 *  result is unescape-HTML'd so &amp; etc. render as literals. */
function pickStringProp(
  props: Record<string, unknown>,
  ...keys: string[]
): string {
  for (const k of keys) {
    const v = props[k];
    if (typeof v === "string" && v.length > 0) return unescapeHtml(v);
  }
  return "";
}

/** Pull the first array-of-strings prop matching one of the provided
 *  keys. Returns [] if none match. Each entry is unescape-HTML'd. */
function pickStringListProp(
  props: Record<string, unknown>,
  ...keys: string[]
): string[] {
  for (const k of keys) {
    const v = props[k];
    if (Array.isArray(v)) {
      return v
        .filter((x): x is string => typeof x === "string" && x.length > 0)
        .map((s) => unescapeHtml(s));
    }
  }
  return [];
}

/** Split a string on inline <br>/<br/>/<br /> tags into trimmed
 *  non-empty lines. Used for hero text that the cookbook spec
 *  allows to carry line breaks (matches the precedent in the
 *  sidebyside-numbers renderer's label handling). */
function splitOnBr(s: string): string[] {
  return s
    .split(/<br\s*\/?>/i)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** Mood-driven background fill. Matches the precedent the
 *  sidebyside-numbers renderer set: alert → dark red, success →
 *  dark green, neutral → theme.ink. The CSS-side cookbook cards
 *  use the same palette via [data-status-mood] ancestor selectors
 *  on per-card classes; here we collapse the family to one fill. */
function paintMoodBackground(
  ctx: CanvasRenderingContext2D,
  rect: PaneRect,
  mood: "alert" | "success" | "neutral",
  theme: AnimationTheme,
): void {
  const bgFill =
    mood === "alert"
      ? "#2a0a0a"
      : mood === "success"
        ? "#0a1f0a"
        : theme.ink;
  ctx.fillStyle = bgFill;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
}

/** Mood → glow color for hero text and eyebrows. Tracks the
 *  [data-status-mood] cascade in cssAnimationLibrary.ts (alert-glow
 *  / success-glow / gold-glow). */
function moodGlowColor(
  mood: "alert" | "success" | "neutral",
  theme: AnimationTheme,
): string {
  return mood === "alert"
    ? theme.alertGlow
    : mood === "success"
      ? theme.successGlow
      : theme.goldGlow;
}

/** Wrap a single string into multiple display lines, each fitting
 *  within `maxWidth` at the current ctx.font. Falls back to a single
 *  truncated line if a single word exceeds maxWidth. */
function wrapTextToLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  if (!text) return [];
  if (ctx.measureText(text).width <= maxWidth) return [text];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const candidate = current.length === 0 ? w : current + " " + w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current.length > 0) {
        lines.push(current);
        if (lines.length >= maxLines) {
          // Truncate the next word into ellipsis on the last line.
          return [
            ...lines.slice(0, maxLines - 1),
            truncateToWidth(ctx, lines[maxLines - 1] + " " + w, maxWidth),
          ];
        }
      }
      current = w;
    }
  }
  if (current.length > 0) lines.push(current);
  return lines.slice(0, maxLines);
}

interface FallbackLine {
  text: string;
  fontPx: number;
  color: string;
  family: string;
  weight: string;
  italic: boolean;
  /** Relative gap to the NEXT line, as a multiple of this line's
   *  fontPx. Larger gap = more breathing room below this line. */
  gapAfter: number;
}

export const genericCookbookFallback: AnimationRenderer = (
  ctx,
  rect,
  props,
  sceneElapsed,
  theme,
) => {
  // ── Mood + size resolution ────────────────────────────────────
  const moodRaw = props.mood;
  const mood: "alert" | "success" | "neutral" =
    moodRaw === "alert" || moodRaw === "success" ? moodRaw : "neutral";
  const sizeMult =
    typeof props._sizeMult === "number" && Number.isFinite(props._sizeMult)
      ? props._sizeMult
      : 1.0;
  const glowColor = moodGlowColor(mood, theme);

  // ── Text extraction ───────────────────────────────────────────
  //
  // Each cookbook card has its own prop schema; the fallback
  // canvasses common naming conventions and picks the first
  // matching key per tier. Keys are listed in priority order
  // (most-specific first). Any card whose prop names don't match
  // any of these keys falls through to an empty render — the
  // background still paints, but the body is blank. That's
  // acceptable as a degraded-but-visible signal that the card was
  // present in the source piece.

  // Eyebrow: small italic accent above the headline.
  const eyebrow =
    pickStringProp(props, "tag", "eyebrow", "kicker") ||
    pickStringProp(props, "tab");
  // Headline: medium display heading. Includes "quote" so quote
  // cards render their main text in this tier (no separate hero).
  const headline = pickStringProp(
    props,
    "label",
    "headline",
    "title",
    "name",
    "header",
    "quote",
  );
  // Hero: large display number / amount / stat. Cookbook spec
  // allows <br> in some hero fields; split into lines.
  const heroRaw = pickStringProp(
    props,
    "stat",
    "hero",
    "num",
    "amount",
    "value",
    "price",
  );
  const heroLines = splitOnBr(heroRaw);
  // Sub: small body text below the hero / headline.
  const sub = pickStringProp(props, "sub", "subtitle", "caption", "footnote");
  // Attribution: byline for quote cards. Rendered below the
  // headline (which holds the quote text for quote-* cards).
  const attribution = pickStringProp(
    props,
    "attrName",
    "attribution",
    "author",
  );
  const role = pickStringProp(props, "attrRole", "role");
  // List items: zstack, timeline, bullet-list cards.
  const listed = pickStringListProp(
    props,
    "items",
    "rows",
    "events",
    "bullets",
  );
  // The bullet cards store each point in its own prop instead of a list.
  const items =
    listed.length > 0
      ? listed
      : ["bullet1", "bullet2", "bullet3"]
          .map((key) => pickStringProp(props, key))
          .filter(Boolean);

  // ── Entrance animation ────────────────────────────────────────
  //
  // Single fadeUp from 0.3s to 0.9s. Background paints from frame
  // 0 of the scene (no fade); body fades in over the window. This
  // approximates the cookbook's typical "container slides up,
  // content fades in" gesture without per-element staggering.
  const containerProgress = progressOf(sceneElapsed, 0.3, 0.6);
  const containerOpacity = clamp01(containerProgress);

  withPaneClip(ctx, rect, () => {
    // 1. Background — mood-driven, always full opacity.
    paintMoodBackground(ctx, rect, mood, theme);

    if (containerOpacity <= 0) return;

    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = prevAlpha * containerOpacity;
    try {
      // ── Layout ────────────────────────────────────────────────
      //
      // Vertical stack, centered. Font sizes derive from the
      // shorter pane dimension so portrait panes (1080×1920) and
      // square anchored cards both render at sensible scales.
      // Multiplied by _sizeMult to honor the SizePicker bucket
      // (small=0.85, medium=1.0, big=1.3, large=1.55).
      const padX = rect.w * 0.06;
      const padY = rect.h * 0.06;
      const contentW = rect.w - 2 * padX;
      const baseScale = Math.min(rect.h, rect.w);

      // Tier font sizes (relative to baseScale, then * sizeMult).
      const eyebrowPx = baseScale * 0.045 * sizeMult;
      const headlinePx = baseScale * 0.075 * sizeMult;
      // Content-aware hero sizing: short text gets huge, long text
      // gets smaller. Mirrors the cookbook's content-density rule.
      const heroLen = heroRaw.length;
      const heroPx =
        heroLines.length > 0
          ? baseScale *
            (heroLen <= 6 ? 0.2 : heroLen >= 15 ? 0.1 : 0.14) *
            sizeMult
          : 0;
      const subPx = baseScale * 0.038 * sizeMult;
      const itemPx = baseScale * 0.055 * sizeMult;
      const attributionPx = baseScale * 0.045 * sizeMult;
      const rolePx = baseScale * 0.034 * sizeMult;

      const lines: FallbackLine[] = [];

      if (eyebrow) {
        lines.push({
          text: eyebrow.toUpperCase(),
          fontPx: eyebrowPx,
          color: glowColor,
          family: theme.fontEditorial,
          weight: "400",
          italic: true,
          gapAfter: 0.35,
        });
      }
      if (headline) {
        lines.push({
          text: headline,
          fontPx: headlinePx,
          color: theme.bone,
          family: theme.fontEditorial,
          weight: "600",
          italic: false,
          gapAfter: 0.4,
        });
      }
      for (const line of heroLines) {
        lines.push({
          text: line,
          fontPx: heroPx,
          color: glowColor,
          family: theme.fontDisplay,
          weight: "700",
          italic: false,
          gapAfter: 0.3,
        });
      }
      if (sub) {
        lines.push({
          text: sub.toUpperCase(),
          fontPx: subPx,
          color: theme.bone,
          family: theme.fontBody,
          weight: "800",
          italic: false,
          gapAfter: 0.5,
        });
      }
      if (attribution) {
        lines.push({
          text: "— " + attribution,
          fontPx: attributionPx,
          color: theme.bone,
          family: theme.fontBody,
          weight: "600",
          italic: false,
          gapAfter: 0.25,
        });
      }
      if (role) {
        lines.push({
          text: role.toUpperCase(),
          fontPx: rolePx,
          color: theme.boneMid,
          family: theme.fontBody,
          weight: "400",
          italic: false,
          gapAfter: 0.4,
        });
      }
      // Items: cap at 5 to prevent overflow. Each item gets its
      // own line entry.
      for (const item of items.slice(0, 5)) {
        lines.push({
          text: "• " + item,
          fontPx: itemPx,
          color: theme.bone,
          family: theme.fontBody,
          weight: "500",
          italic: false,
          gapAfter: 0.3,
        });
      }

      if (lines.length === 0) {
        // No recognized text — leave the mood-tinted background as
        // the only output. The presence of a colored block in the
        // export is enough signal that the card is there but its
        // props weren't extractable by convention.
        return;
      }

      // Wrap each line to fit width. Wrapped lines inherit the
      // source line's font / color but get gapAfter only on the
      // LAST wrapped fragment; earlier fragments use a tight
      // line-height (0.05 of fontPx).
      const wrappedLines: FallbackLine[] = [];
      for (const ln of lines) {
        // Set font before measuring.
        const style = ln.italic ? "italic" : "normal";
        ctx.font = `${style} ${ln.weight} ${ln.fontPx}px ${quoteFont(ln.family)}, system-ui, sans-serif`;
        const maxLines = ln.fontPx >= heroPx * 0.9 ? 2 : 3;
        const fragments = wrapTextToLines(ctx, ln.text, contentW, maxLines);
        for (let i = 0; i < fragments.length; i += 1) {
          wrappedLines.push({
            ...ln,
            text: fragments[i],
            gapAfter: i === fragments.length - 1 ? ln.gapAfter : 0.05,
          });
        }
      }

      // Compute total vertical extent for centering.
      let totalH = 0;
      for (let i = 0; i < wrappedLines.length; i += 1) {
        const ln = wrappedLines[i];
        totalH += ln.fontPx;
        if (i < wrappedLines.length - 1) totalH += ln.fontPx * ln.gapAfter;
      }

      // Center vertically within the padded content area. If total
      // exceeds available height, clip from the top (rare; only
      // happens when items has 5+ entries with long text).
      const availableH = rect.h - 2 * padY;
      const startY =
        rect.y +
        padY +
        (totalH < availableH ? (availableH - totalH) / 2 : 0);

      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      let y = startY;
      const cx = rect.x + rect.w / 2;

      for (let i = 0; i < wrappedLines.length; i += 1) {
        const ln = wrappedLines[i];
        const style = ln.italic ? "italic" : "normal";
        ctx.font = `${style} ${ln.weight} ${ln.fontPx}px ${quoteFont(ln.family)}, system-ui, sans-serif`;
        ctx.fillStyle = ln.color;
        ctx.fillText(ln.text, cx, y, contentW);
        y += ln.fontPx;
        if (i < wrappedLines.length - 1) y += ln.fontPx * ln.gapAfter;
      }
    } finally {
      ctx.globalAlpha = prevAlpha;
    }
  });
};

// ── Registry ───────────────────────────────────────────────────────

export const ANIMATION_CANVAS_RENDERERS: Record<string, AnimationRenderer> = {
  // v0.25.24 baseline (8).
  "numbered-list": numberedListRenderer,
  "comparison-chips": comparisonChipsRenderer,
  "bill-card": billCardRenderer,
  "solution-card": solutionCardRenderer,
  "alert-banner": alertBannerRenderer,
  "stamp-reveal": stampRevealRenderer,
  "caption-card-bg": captionCardBgRenderer,
  "letterbox-text-bg": letterboxTextBgRenderer,
  // v0.28.0h additions (8) — v27 redesigns + v28 anchored cards.
  "data-reveal": dataRevealRenderer,
  "pull-quote": pullQuoteRenderer,
  "anchored_statbadge": anchoredStatbadgeRenderer,
  "anchored_polaroid": anchoredPolaroidRenderer,
  "anchored_sticker": anchoredStickerRenderer,
  "anchored_infocard": anchoredInfocardRenderer,
  "anchored_stamp": anchoredStampRenderer,
  "anchored_miniphone": anchoredMiniphoneRenderer,
  // v0.30 Phase 4c additions (2) — closes the v0.28.0b anchored
  // family on the canvas-fallback path. The CSS-side cards have
  // shipped since v0.28.0b; the canvas dispatch was deferred at
  // v0.28.0h and explicitly flagged in v28_0gExportTrace.smoke.mjs.
  "anchored_coinstack": anchoredCoinstackRenderer,
  "anchored_scroll": anchoredScrollRenderer,
  // v0.31.0p-parity-fix-E additions (1) — first cookbook card
  // (v29/v31) to land on the canvas-fallback path. Addresses the
  // user-reported P04 split_vertical export failure where the
  // sidebyside_numbers card never appeared in the MP4 because the
  // canvas-fallback dispatcher was hitting the no-renderer silent-
  // drop branch. Twenty-one more cookbook cards remain uncovered;
  // each follows the same pattern (see CHANGELOG-v0.31.0-p-parity-
  // fix-E.md for the full punch list).
  "sidebyside-numbers": sidebysideNumbersRenderer,
};


// ── Helpers used by multiple renderers ─────────────────────────────

/**
 * Wrap a font-family in the form Canvas accepts. Quote names with
 * spaces; pass through bare identifiers. Mirrors `quoteFontFamily`
 * in deterministicExport.ts (renderCaptionsToCanvas).
 */
function quoteFont(family: string): string {
  if (!family) return "system-ui";
  if (/^[a-zA-Z][\w-]*$/.test(family)) return family;
  return `"${family.replace(/"/g, '\\"')}"`;
}

/**
 * Truncate `text` to fit within `maxWidth` on the current ctx font.
 * Simple ellipsis truncation; doesn't handle multi-line wrapping.
 * Phase 3c may revisit for the splitvert numbered-list wrap fix.
 */
function truncateToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  const t = unescapeHtml(text);
  if (ctx.measureText(t).width <= maxWidth) return t;
  const ellipsis = "…";
  const ellipsisW = ctx.measureText(ellipsis).width;
  if (maxWidth <= ellipsisW) return "";
  let lo = 0;
  let hi = t.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const candidate = t.slice(0, mid) + ellipsis;
    if (ctx.measureText(candidate).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return t.slice(0, lo) + ellipsis;
}
