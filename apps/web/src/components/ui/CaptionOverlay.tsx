// v0.14 — CaptionOverlay (overlay-only, single source of truth).
// v0.19 — Phase-7 §5: switched from `position: fixed` (with rAF
// rect-tracking from the parent) to `position: absolute; inset: 0`
// inside the same `position: relative` wrapper that contains the
// iframe. This is the load-bearing fix for the user-reported "caption
// floating in empty page space" bug — when the Preview Card briefly
// disappears (asset upload invalidates the cache, etc.), the overlay
// is now structurally bound to the wrapper and can never desync.
//
// v0.25.16 — Optional treatment-aware geometry. When the active
// scene contains a pane whose `[data-anim-id]` is `caption-card-bg`
// or `letterbox-text-bg`, the iframe HTML is rendering a bone strip
// at a deterministic position (full-pane for caption-card-bg, the
// middle row of a grid 1fr auto 1fr for letterbox-text-bg). The
// React caption overlay's default vertical anchor sits at one of the
// CaptionTemplate's `verticalAnchor` percentages (top/middle/lower-
// third/lower/bottom) — none of which match the bone strip's
// position. The pre-v0.25.16 result: the user's caption text
// rendered AT a position (e.g. 64% from top for "lower-third"), but
// the bone background it was supposed to sit on was somewhere else
// (full-pane for caption-card-bg; ~50% for letterbox-text-bg's
// strip). The text either floated in front of the master video (no
// background, illegible) or in front of the wrong portion of the
// bone (truncated by the bars on the way out).
//
// The fix: when an `iframeRef` is provided AND the iframe contains
// such a pane in the active scene, override the card's positioning
// to centre on the pane's bounding rect. The iframe is rendered at
// logical 1080×1920 and the overlay wrapper occupies the same
// on-screen area as the iframe element (both `position: absolute;
// inset: 0` inside the same `position: relative` parent), so a
// percentage of the iframe's logical height/width maps 1:1 to a
// percentage of the overlay wrapper. The cross-document read is
// safe because the iframe is `sandbox="allow-scripts
// allow-same-origin"` — same origin as the parent.
//
// Falls through silently when the iframe contentDocument isn't
// reachable (load not complete, srcDoc swap in flight) or when the
// active scene doesn't contain a caption-card-bg / letterbox-text-bg
// pane — in those cases the existing template-driven positioning
// applies, which is the right behaviour for the other 8 css_animation
// kinds.
//
// React layer that renders captions on top of the iframe in
// AssembleStep's preview AND is composited into exports by
// iframeCaptureExport.ts. The AI-generated HTML now contains ZERO
// caption elements — this component is the only place captions get
// rendered, anywhere.
//
// Inputs:
//   - captionTrack: the words + timings (derived from transcript or script)
//   - currentTimeSec: master video time, ticked once per rAF
//   - captionTemplate: resolved CaptionTemplate (preset + piece overrides)
//   - resolveSceneTemplate: optional callback to apply per-scene overrides
//   - themeAccent / themeCaptionBg / themeCaptionText: theme colors used
//     by the background/emphasis switches; passed in so the overlay
//     stays decoupled from the @reelchain/shared theme module shape
//
// Rendering invariants:
//   - position: absolute; inset: 0 — overlay fills its parent wrapper
//     exactly (the wrapper is `position: relative` and contains the
//     iframe at the same logical bounds), so caption coordinates
//     mirror the iframe's geometry by structure, not by rAF tracking
//   - pointer-events: none — never intercepts clicks
//   - id="export-caption-layer" so iframeCaptureExport.ts can find it
//   - All sizes/paddings come from the template as ABSOLUTE PIXELS;
//     no clamp(), no vw math. This is what makes the live sliders feel
//     instant — no responsive guesswork between user input and pixels
//     on screen.
//
// Per-scene overrides:
//   The parent passes resolveSceneTemplate(block) — usually
//   `(block) => resolveSceneCaption(piece, sceneByIndex[block.sceneIndex])`
//   from the shared resolver. If omitted, the piece-level template
//   applies to every scene.

import { useEffect, useMemo, useState } from "react";
import type { CaptionTrack, CaptionTemplate, CaptionBlock } from "@reelchain/shared";
// v0.27.6c — extracted pane-resolver helper. The smoke imports it
// independently to lock the lower_third / pip_badge / card-id
// resolution contract against jsdom-built DOMs.
import { resolveCaptionPane } from "./captionPaneResolver.ts";

export interface CaptionOverlayProps {
  /** The live caption track (transcript-derived or script-derived draft). */
  captionTrack: CaptionTrack | null | undefined;
  /** Current playback time in seconds (read from the iframe's master
   *  video, ticked once per rAF in the parent). */
  currentTimeSec: number;
  /** Resolved piece-level CaptionTemplate (preset + piece overrides). */
  captionTemplate: CaptionTemplate;
  /** Optional callback to compute a scene-specific template (per-scene overrides). */
  resolveSceneTemplate?: (block: CaptionBlock) => CaptionTemplate;
  /** Theme accent color (used by underline/highlight/color-swap emphasis). */
  themeAccent: string;
  /** Theme caption-background color (used by `solid` background mode). */
  themeCaptionBg: string;
  /** Theme caption-text color (used by `solid` background mode). */
  themeCaptionText: string;
  /**
   * v0.25.16 — Optional ref to the iframe whose contentDocument carries
   * the rendered HTML. When provided, the overlay queries the active
   * scene for a `[data-anim-id="caption-card-bg"]` or
   * `[data-anim-id="letterbox-text-bg"]` pane and centres the caption
   * card on that pane's bounding rect (overriding the template's
   * verticalAnchor for these specific cases). When the prop is
   * undefined, or the iframe content isn't reachable, or the active
   * scene has no such pane, the overlay falls back to template-driven
   * positioning — i.e. backward-compatible.
   */
  iframeRef?: React.RefObject<HTMLIFrameElement | null>;
}

export function CaptionOverlay({
  captionTrack,
  currentTimeSec,
  captionTemplate,
  resolveSceneTemplate,
  themeAccent,
  themeCaptionBg,
  themeCaptionText,
  iframeRef,
}: CaptionOverlayProps) {
  // Find the active block: any block whose first-word start ≤ now ≤
  // last-word end + 2s lingering buffer. Same window the v0.12 overlay
  // used so timing feel is preserved across the rewrite.
  const activeBlock = useMemo(() => {
    if (!captionTrack || !captionTrack.blocks) return null;
    for (const block of captionTrack.blocks) {
      const firstWord = block.words[0];
      const lastWord = block.words[block.words.length - 1];
      if (!firstWord || !lastWord) continue;
      if (
        currentTimeSec >= firstWord.startSec &&
        currentTimeSec <= lastWord.endSec + 2
      ) {
        return block;
      }
    }
    return null;
  }, [captionTrack, currentTimeSec]);

  // v0.25.16 — Pane-rect override for caption-card-bg / letterbox-text-bg.
  //
  // Recomputed only when the active scene index changes (the bone strip
  // is CSS-positioned; its geometry doesn't drift within a single
  // scene). The query is deliberately defensive — any failure mode
  // (iframe not loaded, contentDocument throws on access, scene
  // element missing, pane element missing, getBoundingClientRect returns
  // a degenerate rect) silently falls through to the template-driven
  // positioning the rest of the overlay already implements.
  //
  // Coordinate math: getBoundingClientRect inside the iframe's
  // contentDocument returns coords relative to that document's
  // viewport, which IS the iframe's logical 1080×1920 (the iframe
  // element itself is sized to those dimensions on the parent page).
  // Converting to a percentage of 1920×1080 makes the value portable
  // to the overlay wrapper, which spans the same on-screen area as
  // the iframe via `position: absolute; inset: 0` inside the same
  // relative parent. Same on-screen area → same percentage means
  // same pixel position.
  //
  // Why state-based and not derived-each-render: getBoundingClientRect
  // forces a synchronous layout in the iframe's contentDocument. We
  // pay it once per active-block transition rather than on every
  // currentTimeSec tick (which fires ~60fps from the rAF loop in
  // AssembleStep).
  const sceneIndex = activeBlock?.sceneIndex ?? 0;
  const [paneRect, setPaneRect] = useState<{
    topPct: number;
    leftPct: number;
    widthPct: number;
    heightPct: number;
  } | null>(null);
  // v0.25.28 — Active scene's composition, read from the iframe-side
  // `.scene[data-comp="…"]` attribute. Drives Issue 6's composition-
  // aware caption position fix in computeCardStyle. Recomputed in the
  // same useEffect that already walks to the active scene element for
  // paneRect — one DOM walk, two read-outs. Falls through to null when
  // any of the iframe-access guards trip; computeCardStyle treats null
  // as "no composition awareness", which is the pre-v0.25.28 behaviour.
  const [activeComposition, setActiveComposition] = useState<string | null>(null);

  useEffect(() => {
    if (!iframeRef?.current || !activeBlock) {
      setPaneRect(null);
      setActiveComposition(null);
      return;
    }
    let doc: Document | null = null;
    try {
      doc = iframeRef.current.contentDocument;
    } catch {
      // Cross-document access threw (e.g. iframe doc replaced mid-read).
      setPaneRect(null);
      setActiveComposition(null);
      return;
    }
    if (!doc) {
      setPaneRect(null);
      setActiveComposition(null);
      return;
    }
    // Find the active scene element. The renderer emits `.scene-N`
    // 1-based to match the player JS's regex (see compositionRenderer
    // and bakePlayerScript). Use that selector instead of `.active`
    // because at the moment the active block changes, the iframe's
    // player JS may not yet have toggled `.active` for this scene.
    const sceneEl = doc.querySelector<HTMLElement>(`.scene-${sceneIndex}`);
    if (!sceneEl) {
      setPaneRect(null);
      setActiveComposition(null);
      return;
    }
    // v0.25.28 — Capture the scene's composition for Issue 6's
    // caption position fix. The data-comp attribute is set by
    // compositionRenderer.ts for every scene; reading it here is a
    // single property access on the same element we already located
    // for paneRect, so the marginal cost is zero.
    setActiveComposition(sceneEl.dataset.comp ?? null);
    // Look for a caption-card-bg or letterbox-text-bg pane in this
    // scene. If neither is present, this scene doesn't have a bone
    // strip to align to — fall back to the template's verticalAnchor.
    //
    // v0.27.6c — Pane resolution lives in `resolveCaptionPane`
    // (sibling module). Same resolution order as before — card-id
    // panes win first, lower_third secondary is the v0.27.1
    // fallback, everything else returns null. Extracted so the
    // smoke test can import the resolver directly without
    // dragging the React component into jsdom; behaviour is
    // structurally identical to the prior inline implementation.
    const pane = resolveCaptionPane(doc, sceneIndex) as HTMLElement | null;
    if (!pane) {
      setPaneRect(null);
      return;
    }
    // For caption-card-bg the bone background is the entire pane, so
    // centring on the pane rect is correct. For letterbox-text-bg
    // the bone is the middle strip (`.anim-lbox-strip`); prefer that
    // child element's rect if it has one. Falls through to the
    // pane rect if the strip child isn't present.
    let target: HTMLElement = pane;
    if (pane.dataset.animId === "letterbox-text-bg") {
      const strip = pane.querySelector<HTMLElement>(".anim-lbox-strip");
      if (strip) target = strip;
    }
    let rect: DOMRect;
    try {
      rect = target.getBoundingClientRect();
    } catch {
      setPaneRect(null);
      return;
    }
    if (rect.width <= 0 || rect.height <= 0) {
      // Animation hasn't applied final geometry yet, or layout is in
      // a transient state. Skip — the template fallback works fine.
      setPaneRect(null);
      return;
    }
    // Iframe content document is at logical 1080×1920 (set by
    // ReelPreview's iframe sizing). Convert to percentages so the
    // values map across the on-screen scaling.
    const docW = doc.documentElement.clientWidth || 1080;
    const docH = doc.documentElement.clientHeight || 1920;
    setPaneRect({
      topPct: (rect.top / docH) * 100,
      leftPct: (rect.left / docW) * 100,
      widthPct: (rect.width / docW) * 100,
      heightPct: (rect.height / docH) * 100,
    });
  }, [iframeRef, activeBlock, sceneIndex]);

  // v0.19 — Always render the wrapper so html-to-image / capture
  // pipelines find a stable node at #export-caption-layer even on
  // frames with no active caption (avoids "node not found"
  // exceptions). The wrapper now uses `position: absolute; inset: 0`
  // so it fills the parent (the relative wrapper around ReelPreview)
  // — same logical bounds as the iframe inside, no rAF tracking
  // needed.
  const wrapperStyle: React.CSSProperties = {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
    overflow: "hidden",
    zIndex: 100,
  };

  // Resolve the effective template for THIS scene. Computed BEFORE
  // the early-return for null activeBlock so the v0.30 staggered
  // useMemo below can read template fields off it without violating
  // Hook ordering (hooks must be called unconditionally on every
  // render). Falls back to the piece-level template when there's no
  // active block OR no per-scene resolver — both paths produce the
  // same template that would render if a block were present.
  const tpl: CaptionTemplate = activeBlock && resolveSceneTemplate
    ? resolveSceneTemplate(activeBlock)
    : captionTemplate;

  // v0.30 (Phase 1) — staggered-layout line splitter.
  //
  // When `tpl.layoutMode === "staggered"`, the active block's words
  // are pre-grouped into VISUAL lines by accumulated canvas
  // measureText width, and each group is rendered as its own <div>
  // with marginLeft: 8 * (lineIndex % 4) px — producing the cascade-
  // indented look used by storyteller-serif / storyteller-brand.
  //
  // For every other layoutMode (or undefined → "centered"), this
  // memo returns `null` and the existing inline-flow word concat
  // renders unchanged — byte-identical to v0.29 for all 5 historical
  // presets.
  //
  // Hook ordering: called BEFORE the early-return for null
  // activeBlock. The memo's body safely returns null when there's
  // no block / no words / wrong layoutMode, so unconditional
  // calling is cheap on the inactive frames where no caption is
  // up. Cache invalidation: keyed on word list + the type-affecting
  // template fields. fontSizePx is the dominant driver (changes
  // every measurement); fontFamily / fontWeight / letterSpacing
  // affect glyph widths; maxWidthPct sets the wrap boundary.
  // Caveat: if scrubbing the font-size slider in CaptionStudioPanel
  // produces visible flicker for staggered presets, debouncing the
  // measurement is the obvious follow-up (flagged in Phase 1 spec).
  const staggeredLines = useMemo<CaptionBlock["words"][] | null>(() => {
    if (!activeBlock || activeBlock.words.length === 0) return null;
    if (tpl.layoutMode !== "staggered") return null;
    return splitWordsIntoLines(activeBlock.words, tpl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeBlock?.words,
    tpl.fontSizePx,
    tpl.fontFamily,
    tpl.fontWeight,
    // v0.30 (Phase 2) — italic/upright switch changes glyph
    // advance widths (Playfair italic packs tighter than its
    // upright cut), and emphasisScale per-word scales the
    // measured width of emphasis words. Both feed into the
    // splitter's line-break decisions, so both must re-bucket
    // the lines when changed via CaptionStudioPanel.
    tpl.fontStyle,
    tpl.emphasisScale,
    tpl.letterSpacing,
    tpl.maxWidthPct,
    tpl.layoutMode,
  ]);

  // v0.30 Phase 4 — Bug A diagnostic.
  //
  // Detect resolved fontFamily that isn't loaded in the parent DOM
  // and warn once. CaptionOverlay renders OUTSIDE the iframe (it
  // sits in <div id="export-caption-layer"> at the parent level),
  // so it reads the parent app's loaded font set — which is
  // controlled by apps/web/src/styles/index.css's @import. If a
  // CaptionTemplate / SceneCaptionOverrides resolves a fontFamily
  // the parent hasn't loaded, CSS silently falls back to a generic
  // system font in BOTH the live preview AND the exported video
  // (since the html-to-image rasterize captures the same DOM that
  // Chromium's text engine just rendered).
  //
  // document.fonts.check is the Font Loading API's synchronous
  // "is this font face available right now" probe. It returns true
  // when at least one face matching the (style, weight, family)
  // tuple is loaded. Sampling at 16px with the template weight is
  // the cheapest valid check.
  //
  // Placement: BEFORE the early-return for null activeBlock so the
  // hook ordering stays unconditional. Re-runs when fontFamily or
  // fontWeight changes — typical caption-tweak flow. The dep array
  // intentionally excludes `tpl.fontStyle` because the check fires
  // a warning per family/weight pair, not per (family, weight,
  // style) — italic vs upright sharing the same family is the
  // common case and shouldn't double-warn.
  useEffect(() => {
    const family = tpl.fontFamily;
    if (typeof document === "undefined" || !document.fonts) return;
    // Sample-check: is any face for this family available at this
    // weight? document.fonts.check takes a CSS font shorthand;
    // 16px is the smallest probe that still matches Google Fonts'
    // default min-size response.
    const sample = `${tpl.fontWeight} 16px "${family}"`;
    if (!document.fonts.check(sample)) {
      // eslint-disable-next-line no-console
      console.warn(
        `[reelchain-caption] Font "${family}" is not loaded in the parent DOM. ` +
          `Add it to apps/web/src/styles/index.css's @import. Caption will fall back to system font. ` +
          `See CHANGELOG-v0.30.0-phase4.md.`,
      );
    }
  }, [tpl.fontFamily, tpl.fontWeight]);

  if (!activeBlock) {
    return <div id="export-caption-layer" style={wrapperStyle} aria-hidden />;
  }

  const card = computeCardStyle(tpl, themeCaptionBg, themeCaptionText, paneRect, activeComposition, themeAccent);

  // Per-word render helper. Pulled out into a single function so the
  // inline-flow ("centered" / "left-align") branch and the staggered
  // branch can both call into it without duplicating the reveal +
  // emphasis + active-word logic. Returns the JSX for one word
  // including the active-word karaoke wrap when applicable.
  const renderWord = (word: CaptionBlock["words"][number]) => {
    const elapsed = currentTimeSec - word.startSec;
    const visible = elapsed >= 0;
    // Reveal progress drives all four animation modes from a single
    // 0..1 number — keeps the per-frame work cheap.
    const revealMs = Math.max(0, tpl.wordRevealMs);
    const progress =
      tpl.wordReveal === "instant" || revealMs === 0
        ? visible
          ? 1
          : 0
        : visible
          ? Math.min(1, elapsed / (revealMs / 1000))
          : 0;

    const wordStyle = computeWordStyle(tpl, progress, word);

    // Color-swap emphasis recolors the WHOLE word — apply directly
    // to the outer span instead of through an overlay layer. v0.30:
    // honour tpl.emphasisColor when set so storyteller-serif/brand
    // produce yellow/gold emphasis text independent of themeAccent.
    if (word.emphasis && tpl.emphasisStyle === "color-swap") {
      wordStyle.outer.color = tpl.emphasisColor ?? themeAccent;
    }

    // v0.30 (Phase 1) — active-word detection. A word is "active"
    // when the master video's currentTimeSec falls inside its
    // [startSec, endSec] window. This is the same window the reveal
    // calculation uses, but checked at the WORD level (not the
    // PROGRESS level) so it works correctly for `instant` reveal
    // where progress saturates to 1 immediately. The karaoke-pop
    // preset uses this with wordReveal:"instant" — every word
    // visible at scene start, then each word lighting up in turn as
    // playback crosses its time window.
    const isActive =
      currentTimeSec >= word.startSec && currentTimeSec <= word.endSec;
    const activeWordCfg = tpl.activeWord;
    const activeWordOn = !!activeWordCfg?.highlight && isActive;

    // Word text node: either typewriter-revealed per character or
    // rendered whole.
    const wordTextNode =
      tpl.wordReveal === "typewriter" ? (
        <TypewriterWord text={word.text} progress={progress} />
      ) : (
        word.text
      );

    // Karaoke wrap. The wrap goes AROUND the word's text node but
    // INSIDE the outer span, so the outer span still owns position/
    // opacity/transform for the reveal animation while the inner
    // span owns the highlight box + scale pop. Only the inner span's
    // transform-scale is transitioned — the outer's transform is
    // driven explicitly each frame and can't accept a transition.
    const wordContent = activeWordOn ? (
      <span
        style={{
          display: "inline-block",
          background: activeWordCfg?.boxColor ?? themeAccent,
          color: activeWordCfg?.textColor ?? "#0a0a0a",
          padding: "0.05em 0.2em",
          borderRadius: 2,
          transform: `scale(${activeWordCfg?.scale ?? 1})`,
          transition: `transform ${activeWordCfg?.popDurationMs ?? 120}ms ease-out`,
        }}
      >
        {wordTextNode}
      </span>
    ) : (
      wordTextNode
    );

    return (
      <span
        key={word.id}
        style={wordStyle.outer}
        data-emphasis={word.emphasis ? "true" : undefined}
      >
        {wordContent}
        {word.emphasis && tpl.emphasisStyle !== "color-swap" ? (
          <EmphasisLayer
            template={tpl}
            themeAccent={themeAccent}
            progress={progress}
          />
        ) : null}
      </span>
    );
  };

  return (
    <div id="export-caption-layer" style={wrapperStyle} aria-hidden>
      <div style={card}>
        {staggeredLines ? (
          // Staggered: one <div> per visual line, marginLeft
          // cascades 0/8/16/24 px on a 4-cycle. The outer
          // card div already carries the textAlign chosen by
          // the template (storyteller presets ship with
          // horizontalAlign:"left"), and each line div inherits
          // it. Line keys are index-based — words are stable
          // within a block but get re-bucketed on every size /
          // text change (the useMemo above keys correctly).
          staggeredLines.map((lineWords, lineIdx) => (
            <div
              key={`line-${lineIdx}`}
              style={{
                marginLeft: 8 * (lineIdx % 4),
                // Block-level so the marginLeft applies per line;
                // the parent's textAlign handles within-line
                // alignment.
                display: "block",
              }}
            >
              {lineWords.map(renderWord)}
            </div>
          ))
        ) : (
          // Centered / left-align: historical inline-flow. CSS
          // wraps the inline-block word spans naturally based on
          // the card's width/maxWidth. textAlign on the card
          // controls within-line alignment.
          activeBlock.words.map(renderWord)
        )}
      </div>
    </div>
  );
}

// ── Style computation ────────────────────────────────────────────────

function computeCardStyle(
  tpl: CaptionTemplate,
  themeCaptionBg: string,
  themeCaptionText: string,
  paneRect: {
    topPct: number;
    leftPct: number;
    widthPct: number;
    heightPct: number;
  } | null,
  activeComposition: string | null = null,
  // v0.30 (Phase 2) — themeAccent threaded through so the new
  // framed-mode 1px inset gold rule (computed in computeBackground)
  // tracks the active theme. Optional with the same legacy-gold
  // default computeBackground falls back to; existing call sites
  // that don't pass it still produce framed cards with the brand
  // gold rule. The caller in the component below DOES pass the
  // overlay's `themeAccent` prop so a Cyprus Teal theme produces
  // a teal inset rule.
  themeAccent: string = "#D4AF37",
): React.CSSProperties {
  // v0.25.16 — When a pane rect is supplied (the active scene contains
  // a caption-card-bg or letterbox-text-bg pane), centre the caption
  // card on that pane's rect instead of using the template's
  // verticalAnchor. This covers the bone-strip alignment for the two
  // text-background CSS animations. For everything else, paneRect is
  // null and the original template-driven path runs unchanged.
  //
  // Why centre rather than something more elaborate (text aligned to
  // the strip's centreline, padding-aware bone-edge clearance, etc.):
  // the brief explicitly allows for a simpler stub here, and centre-
  // of-pane covers the dominant (solo) case correctly. PIP-secondary
  // and other non-solo permutations of caption-card-bg /
  // letterbox-text-bg are rare in real content; if they show up in
  // Phase 2 testing, refining this path is a contained change.
  if (paneRect) {
    // Pane-rect anchored. Compute the centre-point of the pane and
    // pin the caption card there, then pull it back by half its own
    // width and height with translate(-50%, -50%) so it sits
    // mathematically centred regardless of the card's rendered size.
    const centreTopPct = paneRect.topPct + paneRect.heightPct / 2;
    const centreLeftPct = paneRect.leftPct + paneRect.widthPct / 2;
    const bg = computeBackground(tpl, themeCaptionBg, themeAccent);
    const textColor = computeTextColor(tpl, themeCaptionText);
    // v0.30 (Phase 1) — pull the new template fields with defaults
    // that preserve historical pane-rect behaviour. Mirrored in the
    // main (non-pane-rect) branch below so the two paths stay in
    // lockstep on every styling field. Geometry (top/left/transform
    // origin) is NOT touched — paneRect math is load-bearing and
    // out of Phase 1 scope.
    const fontStyle = tpl.fontStyle ?? "normal";
    const tiltDeg = clamp(tpl.tiltDeg ?? 0, -5, 5);
    // Drop-shadow wins over the outlined-mode stroke shadow when
    // both are set. Phase 2 UI will hard-prevent the combo; the
    // render path picks dropShadow here so Phase 1 storyteller-*
    // presets render correctly even if a user later flips their
    // backgroundMode to outlined via the studio panel.
    const shadowFromDrop = tpl.dropShadow
      ? `${tpl.dropShadow.offsetX}px ${tpl.dropShadow.offsetY}px ${tpl.dropShadow.blur ?? 0}px ${tpl.dropShadow.color}`
      : null;
    const textShadow =
      shadowFromDrop ??
      (tpl.backgroundMode === "outlined" ? buildOutlineShadow(textColor) : undefined);
    // layoutMode "left-align" forces textAlign:left regardless of
    // horizontalAlign; otherwise horizontalAlign drives textAlign
    // (default "center" preserves historical behaviour). "staggered"
    // mode falls through to horizontalAlign — each visual line is
    // its own div in the render JSX, and the alignment within each
    // div follows the template's horizontalAlign (typically "left").
    const textAlign: "left" | "center" | "right" =
      tpl.layoutMode === "left-align"
        ? "left"
        : (tpl.horizontalAlign ?? "center");
    return {
      position: "absolute",
      top: `${centreTopPct}%`,
      left: `${centreLeftPct}%`,
      // v0.30: append rotate LAST so the anchor (translate -50/-50)
      // pins the card BEFORE rotation skews its orientation. Zero
      // tilt produces `rotate(0deg)` — visually a no-op, ~10 bytes
      // of CSS overhead, no measurable layout cost.
      transform: `translate(-50%, -50%) rotate(${tiltDeg}deg)`,
      // maxWidth instead of width — we want the card to hug short
      // captions and only wrap when they exceed the pane width.
      // Cap at 90% of the pane's own width so type doesn't kiss the
      // pane edges.
      maxWidth: `${paneRect.widthPct * 0.9}%`,
      background: bg.background,
      color: textColor,
      backdropFilter: bg.backdropFilter,
      WebkitBackdropFilter: bg.backdropFilter,
      border: bg.border,
      // v0.30 (Phase 2) — boxShadow threaded through so the framed
      // mode's 1px inset gold rule reaches the card. Non-framed
      // modes return undefined and the card gets no shadow.
      boxShadow: bg.boxShadow,
      paddingTop: tpl.paddingY,
      paddingBottom: tpl.paddingY,
      paddingLeft: tpl.paddingX,
      paddingRight: tpl.paddingX,
      fontFamily: `${quoteFamily(tpl.fontFamily)}, system-ui, sans-serif`,
      fontWeight: tpl.fontWeight,
      fontStyle,
      fontSize: `${tpl.fontSizePx}px`,
      lineHeight: tpl.lineHeight,
      letterSpacing: tpl.letterSpacing,
      textTransform: tpl.textTransform,
      textAlign,
      textShadow,
      borderRadius:
        tpl.backgroundMode === "transparent" || tpl.backgroundMode === "outlined"
          ? 0
          : 4,
      boxSizing: "border-box",
      wordBreak: "keep-all",
      overflowWrap: "anywhere",
    };
  }

  // Vertical anchor: 5 named positions + a ±10% offset slider.
  //
  // v0.23 (Phase 11) — added "bottom". The first four cases all
  // anchor the BLOCK'S TOP at the returned percentage; the block
  // then grows downward as lines are added. "bottom" instead anchors
  // the BLOCK'S BOTTOM edge to 95% (5% safe area for platform
  // chrome) — see the transform switch below for the matching
  // translateY(-100%) that makes "anchor the bottom" actually work.
  //
  // v0.25.28 — Composition-aware snap (Phase 4 #6). When the active
  // scene is `split_horizontal` (top pane / bottom pane stacked
  // 50/50), the default lower / lower-third anchors (78% and 64%)
  // both land INSIDE the bottom pane's content area, with the
  // caption strip obscuring the lower third of whatever asset is
  // in the bottom pane. The fix: when split_horizontal AND the
  // template's anchor is lower or lower-third, snap to 48% with
  // BOTTOM-edge anchoring (mirrors the "bottom" anchor's
  // translateY(-100%) trick) so the caption block's bottom edge
  // sits 2% above the split boundary at 50%, regardless of how
  // many lines the caption wraps to. Multi-line captions grow
  // UPWARD into the top pane rather than DOWNWARD into the bottom
  // pane.
  //
  // The 2% gap below the caption block visually breathes the
  // boundary without colliding with the v0.25.28 inter-pane border
  // (clamp(2px, 0.2cqw, 3px) gold rule that sits AT 50%).
  //
  // Caveats:
  //   - Only fires for split_horizontal. split_vertical (side-by-
  //     side) doesn't have a horizontal-band caption-collision
  //     problem in the same way; split_thirds with rows already
  //     has more visual structure that captions interact with
  //     differently per-row, and is left for a later iteration.
  //   - Only fires for the lower / lower-third anchors. middle,
  //     top, and bottom are deliberate user choices — top is
  //     intended to land in the top pane, bottom is intended to
  //     hug the safe-area bottom (5% margin) which is below the
  //     bottom pane's content even in split_horizontal. middle
  //     would also collide with the gold rule at 50%; users
  //     selecting "middle" for a split_horizontal scene are
  //     making a deliberate "centred over the split" choice and
  //     this fix doesn't second-guess them.
  //   - The user can still override per-scene via the existing
  //     verticalOffsetPct slider (±10%); the snap to 48% is the
  //     new BASE before the offset is applied. A negative offset
  //     pushes the caption further into the top pane; a positive
  //     offset starts to encroach on the bottom pane (which is
  //     the user's explicit choice at that point).
  const snapForSplitHorizontal =
    activeComposition === "split_horizontal" &&
    (tpl.verticalAnchor === "lower" || tpl.verticalAnchor === "lower-third");
  const baseTopPct = (() => {
    if (snapForSplitHorizontal) return 48;
    switch (tpl.verticalAnchor) {
      case "top":
        return 12;
      case "middle":
        return 50;
      case "lower-third":
        return 64;
      case "lower":
        return 78;
      case "bottom":
        // v0.23: anchors BOTTOM edge of block, not top. With
        // transform: translate(-50%, -100%) below, the block's
        // bottom edge sits at 95% of the iframe and the block
        // extends UPWARD as lines are added. Multi-line captions
        // grow into the frame instead of overflowing past 100%.
        return 95;
      default:
        return 78;
    }
  })();
  const offset = clamp(tpl.verticalOffsetPct, -10, 10);
  const topPct = clamp(baseTopPct + offset, 0, 100);

  // Background switch.
  const bg = computeBackground(tpl, themeCaptionBg, themeAccent);
  const textColor = computeTextColor(tpl, themeCaptionText);

  // v0.30 (Phase 1) — pull the new template fields with defaults
  // that preserve historical rendering. Mirrors the pane-rect
  // branch above; the two paths stay in lockstep on every styling
  // field. Geometry (topPct / transform translate trick / split_
  // horizontal snap) is NOT touched — that machinery is load-
  // bearing and out of Phase 1 scope. Tilt is APPENDED to the
  // existing transform; everything else is added as new fields on
  // the returned style object.
  const fontStyle = tpl.fontStyle ?? "normal";
  const tiltDeg = clamp(tpl.tiltDeg ?? 0, -5, 5);
  const shadowFromDrop = tpl.dropShadow
    ? `${tpl.dropShadow.offsetX}px ${tpl.dropShadow.offsetY}px ${tpl.dropShadow.blur ?? 0}px ${tpl.dropShadow.color}`
    : null;
  const textShadow =
    shadowFromDrop ??
    (tpl.backgroundMode === "outlined" ? buildOutlineShadow(textColor) : undefined);
  const textAlign: "left" | "center" | "right" =
    tpl.layoutMode === "left-align"
      ? "left"
      : (tpl.horizontalAlign ?? "center");

  // Compose the existing translate transform with the optional
  // rotation. The translate computes the verticalAnchor / bottom-
  // edge / middle-edge anchoring; rotate goes LAST so the anchor
  // pins the card to the intended frame position BEFORE rotation
  // skews its visual orientation. Zero tilt produces `rotate(0deg)`
  // — visually a no-op, ~10 bytes of CSS overhead.
  const translateTransform = (() => {
    if (snapForSplitHorizontal) return "translate(-50%, -100%)";
    if (tpl.verticalAnchor === "middle") return "translate(-50%, -50%)";
    if (tpl.verticalAnchor === "bottom") return "translate(-50%, -100%)";
    return "translate(-50%, 0)";
  })();
  const transform = `${translateTransform} rotate(${tiltDeg}deg)`;

  return {
    position: "absolute",
    left: "50%",
    top: `${topPct}%`,
    // v0.23: "bottom" anchor translates the block UP by its own
    // height so the BOTTOM edge sits at top%. "middle" still
    // centers vertically; everything else uses the original
    // top-edge anchoring (no Y translate).
    // v0.25.28: when the split_horizontal snap fires, mirror the
    // "bottom" anchor's translateY(-100%) so the block's BOTTOM
    // edge sits at 48% (just above the 50% boundary) regardless
    // of how many lines wrap.
    // v0.30: rotate(tiltDeg) appended to the translate so the
    // anchor pins the card before rotation skews orientation.
    transform,
    // v0.25 fix: when fullWidth is true the user expects the block to actually
    // SPAN the configured percentage of the iframe — that's what "edge-to-edge"
    // means to them. The old `maxWidth` was only a cap; with centered short
    // captions the block hugged the longest line (~30-45% on a 5-word
    // sentence) and wrapped to extra lines, which read as both "not using
    // the entire width" AND "overflowing into too many lines". `width`
    // forces the block to the configured percentage; long captions still
    // wrap (good), short captions stay on one or two lines as the layout
    // intended (good). When fullWidth is false, keep the historical
    // shrink-to-fit behavior via maxWidth so existing presets that depend
    // on hugged blocks (letterbox-hero, minimal) are unaffected.
    ...(tpl.fullWidth
      ? { width: `${clamp(tpl.maxWidthPct, 20, 100)}%` }
      : { maxWidth: `${clamp(tpl.maxWidthPct, 20, 100)}%` }),
    background: bg.background,
    color: textColor,
    backdropFilter: bg.backdropFilter,
    WebkitBackdropFilter: bg.backdropFilter, // Safari
    border: bg.border,
    // v0.30 (Phase 2) — boxShadow threaded through so the framed
    // mode's 1px inset gold rule reaches the card. Non-framed
    // modes return undefined and the card gets no shadow.
    boxShadow: bg.boxShadow,
    paddingTop: tpl.paddingY,
    paddingBottom: tpl.paddingY,
    // v0.23 (Phase 11): when fullWidth is true, the block's own
    // horizontal padding is zeroed so type can reach the iframe
    // edges. Combined with maxWidthPct: 100, the block becomes
    // genuinely edge-to-edge. paddingY is unaffected.
    paddingLeft: tpl.fullWidth ? 0 : tpl.paddingX,
    paddingRight: tpl.fullWidth ? 0 : tpl.paddingX,
    fontFamily: `${quoteFamily(tpl.fontFamily)}, system-ui, sans-serif`,
    fontWeight: tpl.fontWeight,
    fontStyle,
    fontSize: `${tpl.fontSizePx}px`,
    lineHeight: tpl.lineHeight,
    letterSpacing: tpl.letterSpacing,
    textTransform: tpl.textTransform,
    textAlign,
    textShadow,
    borderRadius: tpl.backgroundMode === "transparent" || tpl.backgroundMode === "outlined" ? 0 : 4,
    boxSizing: "border-box",
    // Don't break words mid-character; let punctuation stay on its word.
    wordBreak: "keep-all",
    overflowWrap: "anywhere",
  };
}

function computeBackground(
  tpl: CaptionTemplate,
  themeCaptionBg: string,
  // v0.30 (Phase 2) — themeAccent threaded in so the new "framed"
  // mode can paint its 1px inset gold rule. Defaults to the
  // legacy house gold #D4AF37 when no theme accent is supplied
  // (no current call site omits it, but a defensive default keeps
  // the function pure-callable from smoke tests / standalone reads).
  themeAccent: string = "#D4AF37",
): {
  background: string | undefined;
  backdropFilter: string | undefined;
  // v0.30 (Phase 1) — `border` returned so the new "framed" mode
  // can paint its 2px ink stroke around the bone fill. All other
  // modes return `border: undefined` and computeCardStyle threads
  // the value through without adding a border declaration.
  border: string | undefined;
  // v0.30 (Phase 2) — `boxShadow` returned so the "framed" mode
  // can paint its 1px inset gold rule (deferred from Phase 1).
  // Threaded through computeCardStyle alongside `border` /
  // `background`; non-framed modes return undefined and the card
  // gets no shadow.
  boxShadow: string | undefined;
} {
  switch (tpl.backgroundMode) {
    case "solid":
      return {
        background: themeCaptionBg,
        backdropFilter: undefined,
        border: undefined,
        boxShadow: undefined,
      };
    case "ink-blur":
      return {
        background: "rgba(0,0,0,0.7)",
        backdropFilter: "blur(8px)",
        border: undefined,
        boxShadow: undefined,
      };
    // v0.30 (Phase 1) — sticker-style card. Bone fill #fff8e7 + 2px
    // ink border + theme-independent BASE.
    //
    // v0.30 (Phase 2) — adds the 1px inset gold rule deferred from
    // Phase 1. Inset box-shadow sits 1px INSIDE the 2px ink border:
    // [outer edge] → 2px black → 1px gold → [bone fill]. Produces
    // the sticker / lottery-ticket look on top of the master video
    // without competing with the 5/5/0 dropShadow that several
    // other presets use (boxShadow on the card and textShadow on
    // the text are different channels — they don't conflict).
    //
    // The gold COLOR tracks themeAccent so a brand-themed piece
    // (e.g. a brand using #D4AF37) gets a brand-aligned inner rule
    // and a piece with the Cyprus Teal palette gets a teal one.
    // The 2px black outer border stays theme-independent — it's
    // the structural "this is a card" cue, distinct from the
    // theme-driven trim.
    //
    // Known caveat (flagged in Phase 2 spec): at extreme tilt
    // angles (close to ±5°) the 1px inset rule can show sub-pixel
    // aliasing artifacts on low-DPR displays. Acceptable for v0.30:
    // the artifact is visible only at the design extreme and the
    // 2px ink border carries the look without the inner rule.
    // Phase 3 may swap to an SVG-rendered border for sub-pixel
    // crispness if QA flags it.
    case "framed":
      return {
        background: "#fff8e7",
        backdropFilter: undefined,
        border: "2px solid #0a0a0a",
        boxShadow: `inset 0 0 0 1px ${themeAccent}`,
      };
    case "transparent":
    case "outlined":
    default:
      return {
        background: undefined,
        backdropFilter: undefined,
        border: undefined,
        boxShadow: undefined,
      };
  }
}

function computeTextColor(tpl: CaptionTemplate, themeCaptionText: string): string {
  // v0.30 Phase 4a — explicit textColor wins over both the theme
  // and the ink-blur legibility default. The order matters: a user
  // who deliberately sets textColor:"#FFFF00" on an ink-blur card
  // gets yellow, not the historical #ffffff white. When textColor
  // is unset (every shipping preset's case), the historical
  // theme-driven path runs — preserving byte-identical rendering
  // for pre-Phase-4a pieces.
  if (tpl.textColor) return tpl.textColor;
  // For ink-blur the dark card needs light text regardless of theme.
  if (tpl.backgroundMode === "ink-blur") return "#ffffff";
  return themeCaptionText;
}

function buildOutlineShadow(color: string): string {
  // Cheap text-stroke approximation — 4 directional shadows form a
  // thin outline. Keeps cross-browser support (no -webkit-text-stroke
  // shenanigans) and renders cleanly through html-to-image.
  const stroke = "rgba(0,0,0,0.85)";
  void color;
  return `1px 1px 0 ${stroke}, -1px 1px 0 ${stroke}, 1px -1px 0 ${stroke}, -1px -1px 0 ${stroke}`;
}

function computeWordStyle(
  tpl: CaptionTemplate,
  progress: number,
  // v0.30 (Phase 1) — accept the word object so we can read its
  // `emphasis` flag and compute emphasis-aware sizing / display.
  // Pre-v0.30 callers passed `_text` (the raw string, unused); we
  // keep the parameter list compatible with the existing call site
  // by accepting a richer object instead. CaptionBlock["words"][N]
  // is shaped { id, text, startSec, endSec, emphasis?, sceneIndex },
  // so reading `.emphasis` is type-safe.
  word: { text: string; emphasis?: boolean },
): { outer: React.CSSProperties } {
  const reveal = tpl.wordReveal;
  let opacity = progress;
  let transform = "none";

  switch (reveal) {
    case "fade":
      opacity = progress;
      transform = `translateY(${(1 - progress) * 8}px)`;
      break;
    case "slam":
      // Brutalist: scale from 1.4 → 1.0 with the fade.
      opacity = progress;
      transform = `scale(${1 + (1 - progress) * 0.4})`;
      break;
    case "typewriter":
      // Per-character handled by <TypewriterWord>; outer stays visible.
      opacity = progress > 0 ? 1 : 0;
      transform = "none";
      break;
    case "instant":
    default:
      opacity = progress > 0 ? 1 : 0;
      transform = "none";
      break;
  }

  // v0.30 (Phase 1) — emphasis-aware sizing and display.
  //
  // emphasisScale: words with `word.emphasis === true` get their
  // font-size multiplied by tpl.emphasisScale (clamped 1.0–2.5).
  // Default 1.0 (or undefined → fallback to 1.0) = no scaling, so
  // every existing preset renders byte-identical. Phase 1 presets
  // that use this: hormozi-bold (1.4), word-stack (1.8), storyteller-
  // serif/brand (1.15).
  //
  // emphasisDisplay: when emphasis === true AND tpl.emphasisDisplay
  // === "block", the word's outer span becomes display:block +
  // width:100% so CSS naturally breaks it onto its own visual line.
  // The 0.1em 0 vertical margin gives breathing room between the
  // body line above and the emphasis-block word below. Non-block
  // emphasis (the default) keeps the historical inline-block + 0.18em
  // horizontal margin. Phase 1 presets that use block: word-stack.
  const isEmphasis = !!word.emphasis;
  const emphasisScale = isEmphasis ? clamp(tpl.emphasisScale ?? 1, 1, 2.5) : 1;
  const fontSizeRendered = tpl.fontSizePx * emphasisScale;
  const displayBlock = isEmphasis && tpl.emphasisDisplay === "block";

  return {
    outer: {
      display: displayBlock ? "block" : "inline-block",
      // width:100% forces the block-emphasis word onto its own line
      // regardless of how much textual content actually fits — the
      // CSS layout produces the break, not a DOM restructure.
      width: displayBlock ? "100%" : undefined,
      // Vertical margin on block-display words; horizontal margin
      // (the historical 0.18em) on inline. Mutually exclusive by
      // construction.
      margin: displayBlock ? "0.1em 0" : "0 0.18em",
      // Per-word fontSize lets the emphasis word grow without
      // touching siblings. When emphasisScale === 1 (the default
      // for every existing preset), this renders the same px value
      // the parent card sets, so cascade rules don't change.
      fontSize: `${fontSizeRendered}px`,
      opacity,
      transform,
      transition: "none", // we drive the value each frame already
      position: "relative",
    },
  };
}

// ── Typewriter sub-component ────────────────────────────────────────
//
// Splits a word into per-character spans and reveals them across the
// word's reveal window. Outer container handles the on/off; this
// component does the linear character animation.

function TypewriterWord({
  text,
  progress,
}: {
  text: string;
  progress: number;
}) {
  // progress 0..1 over the word's reveal window. Map to character count.
  const visibleChars = Math.max(0, Math.min(text.length, Math.floor(progress * text.length + 0.001)));
  return (
    <>
      {Array.from(text).map((ch, i) => (
        <span
          key={i}
          style={{
            opacity: i < visibleChars ? 1 : 0,
            transition: "none",
          }}
        >
          {ch}
        </span>
      ))}
    </>
  );
}

// ── Emphasis decoration layer ───────────────────────────────────────
//
// Renders the right decoration for the active emphasisStyle. Each is
// implemented as a positioned overlay inside the word span (not
// background/text-decoration on the parent) so we can fade it with the
// word's reveal progress without fighting cascading text styles.

function EmphasisLayer({
  template,
  themeAccent,
  progress,
}: {
  template: CaptionTemplate;
  themeAccent: string;
  progress: number;
}) {
  // v0.30 (Phase 1) — resolve emphasisColor with fallback to
  // themeAccent. The new storyteller-* presets use specific colors
  // (#FFC107 / #D4AF37) that should be theme-INDEPENDENT — the
  // creator chose them for the storyteller aesthetic, not as part
  // of the theme palette. Falling back to themeAccent when
  // emphasisColor is undefined preserves byte-identical rendering
  // for every existing preset (none of which sets emphasisColor).
  const accentColor = template.emphasisColor ?? themeAccent;
  switch (template.emphasisStyle) {
    case "underline":
      return (
        <span
          aria-hidden
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: -4,
            height: 3,
            background: accentColor,
            opacity: progress,
            pointerEvents: "none",
          }}
        />
      );
    case "highlight":
      return (
        <span
          aria-hidden
          style={{
            position: "absolute",
            inset: "-2px -4px",
            background: accentColor,
            opacity: progress * 0.85,
            zIndex: -1,
            pointerEvents: "none",
          }}
        />
      );
    case "color-swap":
      // color-swap is applied directly to the outer word span (parent
      // sets the color prop). No overlay layer.
      return null;
    case "none":
    default:
      return null;
  }
}

// ── tiny helpers ────────────────────────────────────────────────────

function quoteFamily(name: string): string {
  return /\s/.test(name) ? `"${name}"` : name;
}

function clamp(n: number, lo: number, hi: number): number {
  if (!isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

// ── v0.30 (Phase 1): staggered-layout line splitter ─────────────────
//
// Splits a word list into VISUAL lines by accumulated canvas
// measureText width. Used only when `tpl.layoutMode === "staggered"`
// — every other layout mode lets CSS handle wrapping via inline-block
// + max-width on the parent card, which is correct for centered/
// left-align flow.
//
// Why an explicit splitter for staggered: the cascade-indent effect
// (`marginLeft: 8 * (lineIndex % 4)`) needs the line BOUNDARIES to be
// real DOM boundaries — one <div> per visual line — so each line can
// own its own marginLeft. CSS line breaks inside an inline-flow are
// invisible to the DOM tree; we'd have no anchor to attach the
// stagger to. So we do the line-fitting ourselves and emit one div
// per line.
//
// Approximation budget: the goal is "the line breaks the splitter
// chooses match where CSS would break the same words at the same
// font/letter-spacing in the rendered card". 100% exact match is
// impossible (subpixel rasterization, font hinting, locale-aware
// word-break) but the splitter uses the SAME font setup the card
// renders, so the mismatch is typically < 1 word per line. The
// staggered presets render OK with the occasional one-word
// disagreement — at worst, a word that CSS would put on the next
// line gets stagger-indented as if it stayed on the current one.
// The visual result is still cascade-indented; the indent just
// doesn't always line up at the same x-coordinate the CSS line
// would. Acceptable for v0.30 Phase 1.
//
// Measurement details:
//   - Font string: `${weight} ${px}px ${family}` — same family
//     name the card uses (quoteFamily already wrapped if needed).
//   - letterSpacing: canvas measureText doesn't natively account
//     for the CSS letter-spacing the card applies. We add
//     `letterSpacingPx * text.length` to each word's measured
//     width — a per-character estimate. tpl.letterSpacing is a
//     CSS string like "0.02em" or "0"; parseFloat extracts the
//     numeric leader (em-relative) and we multiply by font size.
//   - Inter-word margin: the historical render gives every word
//     `margin: 0 0.18em` — 0.18em on each side, 0.36em between
//     consecutive words. Counted into each word's "consumed
//     width" so the accumulator matches what CSS will lay out.
//   - Available width: maxWidthPct of 1080 logical (the iframe's
//     logical width — see v0.25.21 caption-scale migration) minus
//     a 24px safety margin to account for the storyteller presets'
//     paddingX (12px each side) without inflating the dependency
//     list. The slight conservativism breaks lines marginally
//     earlier than CSS would; visually that produces slightly
//     more line-broken text, which reads as MORE staggered — the
//     intended aesthetic.
//
// SSR safety: returns one-line-per-input-list when `document` is
// unavailable (jsdom smoke tests that import the overlay file).
// The component's useMemo gate (`layoutMode === "staggered"`) means
// this only runs for the two storyteller presets, neither of which
// the smoke tests exercise at the DOM level today.
function splitWordsIntoLines(
  words: CaptionBlock["words"],
  tpl: CaptionTemplate,
): CaptionBlock["words"][] {
  if (typeof document === "undefined") return [words];
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return [words];

  // Same font composition the card uses. `quoteFamily` adds quotes
  // when the family name has whitespace ("Playfair Display") so the
  // canvas font-shorthand parser doesn't trip on the space.
  //
  // v0.30 (Phase 2) — fontStyle included in the font shorthand so
  // italic glyphs are measured correctly. Playfair Display italic
  // has visibly narrower horizontal advance than the upright cut
  // (the curved descenders and slanted stems pack tighter), so
  // pre-fix the splitter was breaking storyteller lines about one
  // word too EARLY — the cascade indent looked correct but each
  // line ended ~1 word short of where CSS would actually wrap.
  // With italic in the font string, the measurement matches the
  // rendered glyph widths.
  const fontStyle = tpl.fontStyle ?? "normal";
  ctx.font = `${fontStyle} ${tpl.fontWeight} ${tpl.fontSizePx}px ${quoteFamily(tpl.fontFamily)}`;

  // CSS letter-spacing → per-character px. Stored values are
  // em-relative ("0.02em", "0"). parseFloat returns 0 for "0".
  // The CSS unit suffix is discarded; we assume em.
  const letterSpacingEm = parseFloat(tpl.letterSpacing) || 0;
  const letterSpacingPx = letterSpacingEm * tpl.fontSizePx;
  const interWordMarginPx = 0.36 * tpl.fontSizePx; // 0.18em each side

  // Iframe logical width minus a conservative margin for padding.
  // 24px ≈ storyteller presets' 12px paddingX on each side.
  const availableWidth = (tpl.maxWidthPct / 100) * 1080 - 24;

  const lines: CaptionBlock["words"][] = [];
  let current: CaptionBlock["words"] = [];
  let currentWidth = 0;

  for (const word of words) {
    // textTransform:"uppercase" changes the rendered glyphs, which
    // changes the measured width. Mirror the transform on the
    // measurement so the accumulator matches what's rendered. The
    // current storyteller presets use textTransform:"none" so this
    // path is theoretical — but if a future preset combines
    // staggered + uppercase, the splitter still gets correct widths.
    const renderText =
      tpl.textTransform === "uppercase" ? word.text.toUpperCase() : word.text;
    // v0.30 (Phase 2) — emphasis-scale-aware width.
    //
    // computeWordStyle scales emphasis words' font-size by
    // tpl.emphasisScale at render time (the SCALE multiplies the
    // px, not just a CSS transform — so the GLYPHS themselves are
    // rendered at the larger size and consume that much extra
    // horizontal space). The splitter previously measured every
    // word at the body font size, so a 1.4× / 1.8× emphasis word
    // in a staggered line was undercounted — CSS wrapped to a new
    // line one word EARLIER than the splitter predicted, and the
    // stagger indent attached to the wrong word.
    //
    // Multiplying the measured width by the per-word emphasis
    // scale brings the predicted boundaries back in line with CSS.
    // Non-emphasis words (the dominant case) hit `scale === 1`,
    // a no-op multiplication; only emphasis words pay the
    // measurement cost. Existing storyteller presets use
    // emphasisScale: 1.15 — the effect is modest there but pays
    // off bigger on word-stack's 1.8 (though word-stack uses
    // layoutMode:"centered", not staggered — so this path
    // technically doesn't fire today; the fix is preemptive for
    // any future staggered+heavy-scale preset).
    const isEmphasis = !!word.emphasis;
    const scale = isEmphasis ? clamp(tpl.emphasisScale ?? 1, 1, 2.5) : 1;
    const measuredWidth =
      ctx.measureText(renderText).width +
      renderText.length * letterSpacingPx +
      interWordMarginPx;
    const wordWidth = measuredWidth * scale;

    if (currentWidth + wordWidth > availableWidth && current.length > 0) {
      lines.push(current);
      current = [word];
      currentWidth = wordWidth;
    } else {
      current.push(word);
      currentWidth += wordWidth;
    }
  }
  if (current.length > 0) lines.push(current);
  return lines;
}
