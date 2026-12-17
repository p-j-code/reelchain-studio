// apps/web/src/lib/bakeCaptionsForWorker.ts
//
// v0.31.0-r-preview-anim-phase5-caption-parity —
//   Successor to v0.31.0-q-preview-anim-phase4-fix-assets-and-captions.
//
// Pre-bake captions into static HTML + CSS + an optional runtime
// script so the export worker can render them in headless Chrome at
// near-pixel parity with the in-app React preview.
//
// Architectural recap (unchanged from -q):
//   - composition renderer emits ZERO caption elements by design
//     (compositionRenderer.ts:14–16). Live preview paints captions
//     via the React `CaptionOverlay` component on top of the
//     iframe; this module produces the same DOM for the worker
//     path, where there is no React.
//   - per-word reveal timing works because the worker's page-hook
//     sets `getAnimations({subtree:true}).currentTime = (t -
//     sceneStart) * 1000` on every frame (see
//     exportReel.ts:265–305), and the caption spans live INSIDE
//     `.scene-N`, so `animation-delay` keyed to scene-relative
//     seconds advances in lockstep with frame capture.
//
// What this rewrite changes vs -q:
//
// 1) Per-scene template resolution (was: piece-level template
//    applied to every scene). Each scene now resolves through
//    `resolveSceneCaption(piece, scene)` — the same resolver the
//    React overlay calls via the `resolveSceneTemplate` prop.
//    `SceneCaptionTweakPanel` patches now take effect in export.
//
// 2) Faithful render of every CaptionTemplate field the React
//    overlay supports:
//       - top anchor at 12% (was 15% — matches CaptionOverlay's
//         baseTopPct case "top": return 12)
//       - layoutMode: "left-align" → textAlign: left
//       - layoutMode: "staggered"  → one <div> per visual line,
//         marginLeft: 8 * (lineIndex % 4) px — line-fitting via
//         canvas measureText, ported from CaptionOverlay's
//         `splitWordsIntoLines`
//       - fullWidth: true → width instead of maxWidth, paddingX
//         zeroed
//       - dropShadow: rendered as text-shadow on the card,
//         precedence over outlined-mode stroke
//       - textColor: explicit value wins over theme
//       - framed background: bone fill #fff8e7 + 2px ink border
//         + inset 1px themeAccent (matches computeBackground
//         "framed" branch)
//       - outlined background: 4-direction rgba(0,0,0,0.85)
//         text-shadow (matches buildOutlineShadow)
//       - border-radius: 0 for transparent / outlined
//       - fade reveal: opacity 0→1 + translateY 8px→0 (matches
//         computeWordStyle case "fade")
//       - typewriter reveal: per-character spans with chained
//         animation-delay (matches TypewriterWord — the per-
//         character animation, not whole-word fade)
//       - emphasis underline / highlight / color-swap match
//         CaptionOverlay's EmphasisLayer + color-swap path
//
// 3) Composition-aware split_horizontal snap (the v0.25.28 fix).
//    For any scene whose composition is `split_horizontal` and
//    whose RESOLVED template anchor is `lower` or `lower-third`,
//    the bake snaps to 48% with bottom-edge `translate(-50%,
//    -100%)` so the caption block's bottom sits 2% above the
//    50% split boundary — preventing captions from landing
//    inside the bottom pane.
//
// 4) Pane-rect anchoring at runtime — the v0.25.16 + v0.27.6c
//    fix. The React useEffect walks the iframe's DOM, finds a
//    pane via `resolveCaptionPane` (caption-card-bg /
//    letterbox-text-bg card-id panes, or lower_third's secondary
//    strip), measures its getBoundingClientRect, and re-anchors
//    the caption card on that rect. This MUST happen at runtime
//    because pane geometry depends on the rendered grid layout
//    + applied CSS animation, not on data available at bake
//    time. The bake now emits a small JS payload in
//    `runtimeScript` that the worker injects before </body>;
//    the script ports `resolveCaptionPane`'s logic and patches
//    each `.rc-caption-bake[data-scene-index="N"]`'s inline
//    style at DOMContentLoaded. Identical to the React effect's
//    output for the same scene + pane.
//
// 5) Active-word karaoke (the `karaoke-pop` preset's currently-
//    spoken-word highlight) is implemented via TWO per-word CSS
//    animations: a pop-IN at the word's startSec and a pop-OUT
//    at its endSec. The same scene-relative time-freeze rule
//    already drives both. No runtime JS needed.

import {
  computeFittedSceneTimeline,
  resolveSceneCaption,
  type CaptionBlock,
  type CaptionTemplate,
  type CaptionWord,
  type ContentPiece,
} from "@reelchain/shared";

export interface CaptionBakeScene {
  /** 1-based scene index, matches the .scene-N class in the staged
   *  HTML. The worker inserts the `html` payload as a child of the
   *  matching scene element. */
  sceneIndex: number;
  /** HTML fragment to inject. Contains all words for this scene
   *  with per-word `animation-delay` set to scene-relative
   *  seconds. */
  html: string;
}

export interface CaptionBakeOutput {
  /** Concatenated CSS the worker injects into <head>. Includes the
   *  base layer styles + @keyframes definitions for every
   *  `wordReveal` mode used across the bake. */
  css: string;
  /** One entry per scene that produced renderable captions. Scenes
   *  with no words or with caption_card / text_letterbox treatment
   *  do NOT appear here. */
  scenes: CaptionBakeScene[];
  /**
   * v0.31.0-r — Optional runtime JS payload. The worker injects
   * this as a <script> immediately before </body> in the staged
   * HTML. Runs once at DOMContentLoaded, walks each
   * `.rc-caption-bake[data-scene-index="N"]`, looks up the
   * matching scene's caption-anchored pane (via the same
   * resolution order as `resolveCaptionPane.ts` —
   * caption-card-bg / letterbox-text-bg / lower_third
   * secondary), and re-anchors the caption card on the pane's
   * bounding rect.
   *
   * Optional because (a) most scenes don't have a card-id pane
   * and (b) when no scenes need the runtime adjustment, omitting
   * the script keeps the export deterministic with one less
   * moving part. The worker tolerates this field being absent.
   */
  runtimeScript?: string;
}

interface ThemeColors {
  themeAccent: string;
  captionBg: string;
  captionText: string;
  themeInk: string;
}

/** Per-scene precomputed context the buildSceneHtml / buildSceneCss
 *  paths share. Built once during the bake's scene walk. */
interface SceneCtx {
  sceneIndex: number;
  block: CaptionBlock;
  /** Resolved template = preset + piece overrides + per-scene
   *  overrides. The single source of truth for this scene's
   *  styling decisions. */
  tpl: CaptionTemplate;
  /** Scene's start time in absolute reel seconds (used to map
   *  CaptionWord.startSec back to scene-relative). */
  sceneStartSec: number;
  /** Scene composition — drives the split_horizontal snap. May be
   *  undefined when the scene's composition field hasn't been
   *  filled in by the migration; treated as "no snap". */
  composition: string | undefined;
}

/**
 * Build the caption bake for a piece. Returns null if the piece has
 * no usable captionTrack (no track at all, all-empty blocks, or
 * every block is a self-rendering treatment).
 */
export function bakeCaptionsForWorker(
  piece: ContentPiece,
): CaptionBakeOutput | null {
  const track = piece.captionTrack;
  if (!track || !Array.isArray(track.blocks) || track.blocks.length === 0) {
    return null;
  }

  // `theme` is a legacy optional field not on the current ContentPiece
  // type; read it through a typed view so older pieces still work.
  const legacyTheme = (
    piece as ContentPiece & {
      theme?: { accent?: string; bone?: string; ink?: string };
    }
  ).theme;
  const themeAccent = assertCssColor(legacyTheme?.accent, "#D4AF37");
  const themeBg = assertCssColor(legacyTheme?.bone, "#F4EFE9");
  const themeInk = assertCssColor(legacyTheme?.ink, "#0F1B16");
  const captionBg = assertCssColor(
    (legacyTheme as { captionBg?: string } | undefined)?.captionBg ?? null,
    themeBg,
  );
  const captionText = assertCssColor(
    (legacyTheme as { captionText?: string } | undefined)?.captionText ?? null,
    themeInk,
  );
  const colors: ThemeColors = {
    themeAccent,
    captionBg,
    captionText,
    themeInk,
  };

  // Map sceneIndex (1-based) → start time in absolute reel seconds,
  // used for the word.startSec → scene-relative subtraction (delaySec).
  //
  // v0.38-phase-1 (req #32) — these starts MUST be on the same timeline
  // as the caption words. `word.startSec` comes from the caption track
  // (buildLocalCaptionTrack), which is built on the FITTED master-
  // footage timeline. The previous version subtracted a RAW planned
  // cumulative scene start here, so for any reel whose recorded master
  // length differed from the plan the per-word `animation-delay`
  // (delaySec = word.startSec - sceneStartSec) was offset by the
  // raw-vs-fitted gap. computeFittedSceneTimeline puts the scene starts
  // on the footage timeline too. No master / within tolerance ⇒
  // identical to the previous raw cumulative.
  const masterDurationSec =
    typeof piece.masterFootage?.fileMeta?.durationMs === "number"
      ? piece.masterFootage.fileMeta.durationMs / 1000
      : null;
  const scenes = piece.storyboard?.scenes ?? [];
  const { startSecs: sceneStartSecs } = computeFittedSceneTimeline(
    scenes as { durationSec: number }[],
    masterDurationSec,
  );
  const sceneStarts = new Map<number, number>();
  const sceneByIndex = new Map<
    number,
    (typeof piece.storyboard.scenes)[number]
  >();
  for (let i = 0; i < scenes.length; i++) {
    sceneStarts.set(i + 1, sceneStartSecs[i] ?? 0);
    sceneByIndex.set(i + 1, scenes[i]);
  }

  // Walk blocks → build per-scene context. Skip self-rendering
  // treatments (caption_card / text_letterbox) — same gate the
  // React overlay applies.
  const sceneCtxs: SceneCtx[] = [];
  for (const block of track.blocks) {
    if (
      block.treatment === "caption_card" ||
      block.treatment === "text_letterbox"
    ) {
      continue;
    }
    if (!Array.isArray(block.words) || block.words.length === 0) {
      continue;
    }
    const scene = sceneByIndex.get(block.sceneIndex);
    // resolveSceneCaption is preset + piece overrides + per-scene
    // overrides — same merge order the React overlay uses.
    const tpl = resolveSceneCaption(piece, scene);
    sceneCtxs.push({
      sceneIndex: block.sceneIndex,
      block,
      tpl,
      sceneStartSec: sceneStarts.get(block.sceneIndex) ?? 0,
      composition: scene?.composition,
    });
  }

  if (sceneCtxs.length === 0) return null;

  // Build HTML per scene + accumulate the per-scene CSS rules.
  const sceneOutputs: CaptionBakeScene[] = [];
  const perSceneCssBlocks: string[] = [];
  const usedRevealModes = new Set<string>();

  for (const ctx of sceneCtxs) {
    usedRevealModes.add(ctx.tpl.wordReveal);
    const html = buildSceneHtml(ctx, colors);
    if (html.length === 0) continue;
    sceneOutputs.push({ sceneIndex: ctx.sceneIndex, html });
    perSceneCssBlocks.push(buildSceneCss(ctx, colors));
  }

  if (sceneOutputs.length === 0) return null;

  const baseCss = buildBaseCss(usedRevealModes);
  const css = `${baseCss}\n${perSceneCssBlocks.join("\n")}`.trim();

  // The runtime anchor script handles caption-card-bg /
  // letterbox-text-bg / lower_third panes at DOMContentLoaded.
  // We emit it unconditionally when there's at least one bake
  // scene: the script is small (~1.2 KB), defensive (silent
  // no-op when no pane matches), and ALWAYS-EMIT keeps the
  // contract simple — the worker doesn't have to guess whether
  // anchoring is needed. If a future iteration wants to skip
  // this for known-no-card-pane pieces (a small perf win),
  // we'd add a precompute pass here that walks scene.primary/
  // secondary for `cssAnimationId === "caption-card-bg" ||
  // "letterbox-text-bg"` and only emit when at least one matches
  // OR any composition === "lower_third". Not worth it today.
  const runtimeScript = buildRuntimeScript();

  return { css, scenes: sceneOutputs, runtimeScript };
}

// ── HTML building ────────────────────────────────────────────────────

function buildSceneHtml(ctx: SceneCtx, colors: ThemeColors): string {
  const { tpl, block } = ctx;
  const instant = tpl.wordReveal === "instant";

  // Staggered layout: split words into visual lines via canvas
  // measureText (ported from CaptionOverlay's
  // splitWordsIntoLines). Each line renders as its own <div> with
  // marginLeft: 8 * (lineIndex % 4) px so the cascade indent
  // matches the React preview. SSR/jsdom safe — falls back to
  // single-line when document/canvas is unavailable.
  const useStaggered = tpl.layoutMode === "staggered";
  const lines: CaptionWord[][] = useStaggered
    ? splitWordsIntoLines(block.words, tpl)
    : [block.words];

  const wordsHtml = lines
    .map((lineWords, lineIdx) => {
      const spans = lineWords
        .map((w) => buildWordSpan(w, ctx, colors, instant))
        .join(" ");
      if (!useStaggered) return spans;
      const marginLeft = 8 * (lineIdx % 4);
      return `<div class="rc-caption-line" style="margin-left:${marginLeft}px;display:block">${spans}</div>`;
    })
    .join("");

  // v0.31.0-r re-check fix C: single div instead of wrapper+card.
  //   The previous nested structure (.rc-caption-bake wrapping
  //   .rc-caption-card) broke fullWidth: when the wrapper was
  //   sized to X% the inner inline-block card still hugged its
  //   text, so backgrounds didn't span. React renders one div for
  //   the card with both positioning AND styling on it; doing the
  //   same here restores edge-to-edge backgrounds for fullWidth
  //   presets (letterbox-hero, etc).
  //
  // v0.31.0-r re-check fix A+B: encode tpl.paddingX and tpl.tiltDeg
  //   as data-attrs. The runtime pane-anchor script reads these so
  //   it can restore the correct padding when pane-rect overrides
  //   fullWidth's paddingX:0, and re-construct the full transform
  //   (translate + rotate) without trying to extract rotate() from
  //   a getComputedStyle 2D matrix.
  const tiltDeg = clamp(tpl.tiltDeg ?? 0, -5, 5);
  const paddingXEffective = tpl.fullWidth ? 0 : tpl.paddingX;
  // data-padding-x carries the value the card WOULD have if it
  // weren't fullWidth — the runtime restores this when pane-anchor
  // fires (matching the React pane-rect branch which doesn't zero
  // paddingX even when fullWidth is true).
  const paddingXForPaneAnchor = tpl.paddingX;
  return (
    `<div class="rc-caption-bake" data-scene-index="${esc(String(ctx.sceneIndex))}"` +
    ` data-tilt-deg="${tiltDeg}"` +
    ` data-padding-x="${paddingXForPaneAnchor}"` +
    ` data-padding-y="${tpl.paddingY}">` +
    wordsHtml +
    `</div>`
  );
  // Note: paddingXEffective is what the CSS rule applies on first
  // paint (before runtime). It zeroes when fullWidth=true. The
  // runtime script overwrites this inline when pane-anchor fires.
  void paddingXEffective;
}

function buildWordSpan(
  word: CaptionWord,
  ctx: SceneCtx,
  colors: ThemeColors,
  instant: boolean,
): string {
  const { tpl, sceneStartSec } = ctx;
  const delaySec = Math.max(0, word.startSec - sceneStartSec);
  const isEmphasis = !!word.emphasis;
  const emphasisColor = assertCssColor(tpl.emphasisColor, colors.themeAccent);

  const styleParts: string[] = [];
  if (!instant) {
    styleParts.push(`animation-delay:${delaySec.toFixed(3)}s`);
  }

  // Per-word color-swap emphasis: override the fill on this word
  // only. Mirrors `if (word.emphasis && tpl.emphasisStyle ===
  // "color-swap") wordStyle.outer.color = …` in
  // CaptionOverlay.renderWord.
  if (isEmphasis && tpl.emphasisStyle === "color-swap") {
    styleParts.push(`color:${emphasisColor}`);
  }

  // emphasisScale — scales the font-size of emphasis words.
  // Clamp 1.0–2.5 matches the React clamp.
  if (isEmphasis && tpl.emphasisScale && tpl.emphasisScale !== 1) {
    const s = clamp(tpl.emphasisScale, 1, 2.5);
    styleParts.push(`font-size:${(tpl.fontSizePx * s).toFixed(1)}px`);
  }

  // emphasisDisplay "block" — forces the emphasis word onto its
  // own line. width:100% + display:block matches React's
  // computeWordStyle. Vertical margin gives breathing room above
  // and below the block-display word.
  if (isEmphasis && tpl.emphasisDisplay === "block") {
    styleParts.push(`display:block;width:100%;margin:0.1em 0`);
  }

  // Class-based emphasis decoration: underline / highlight (the
  // class rules pick up the per-scene CSS scoped to
  // .rc-caption-bake[data-scene-index="N"]). color-swap is
  // applied inline above.
  const classes = ["rc-caption-word"];
  if (isEmphasis) {
    classes.push("is-emphasis");
    if (tpl.emphasisStyle === "underline") classes.push("emphasis-underline");
    else if (tpl.emphasisStyle === "highlight")
      classes.push("emphasis-highlight");
    else if (tpl.emphasisStyle === "color-swap")
      classes.push("emphasis-colorswap");
  }

  // Active-word karaoke: when activeWord.highlight is true, every
  // word gets a karaoke pop scoped to its [startSec, endSec]
  // window. We render the word's text inside a nested
  // .rc-caption-aw span; the per-scene CSS attaches a pair of
  // animations (rc-aw-in at delaySec, rc-aw-out at endDelaySec)
  // so the box appears at startSec and reverts at endSec.
  const activeWordOn = !!tpl.activeWord?.highlight;
  const endDelaySec = Math.max(0, word.endSec - sceneStartSec);

  let innerHtml: string;
  if (activeWordOn) {
    const popMs = Math.max(20, tpl.activeWord?.popDurationMs ?? 120);
    const inner = renderWordTextContent(word, tpl, delaySec);
    // v0.36-phase-B12 — same paused/running gate as the word/char
    // CSS rules. The karaoke shorthand is inline because each word
    // needs distinct delay values (delaySec and endDelaySec); we
    // append `;animation-play-state:paused` here and rely on the
    // scene-scoped `.scene-N.active ... .rc-caption-aw` rule in
    // buildSceneCss to flip it to running when the scene activates.
    // The shorthand `animation:` longform doesn't reset
    // `animation-play-state` (that's a non-shorthand property),
    // so the trailing paused declaration survives intact.
    innerHtml =
      `<span class="rc-caption-aw" style="` +
      `animation:rc-aw-in-${ctx.sceneIndex} ${popMs}ms ease-out ${delaySec.toFixed(3)}s forwards,` +
      `rc-aw-out-${ctx.sceneIndex} ${popMs}ms ease-out ${endDelaySec.toFixed(3)}s forwards;` +
      `animation-play-state:paused` +
      `">${inner}</span>`;
  } else {
    innerHtml = renderWordTextContent(word, tpl, delaySec);
  }

  const className = classes.join(" ");
  const styleAttr =
    styleParts.length > 0 ? ` style="${styleParts.join(";")}"` : "";
  return `<span class="${className}"${styleAttr}>${innerHtml}</span>`;
}

/**
 * Render a word's text. For wordReveal "typewriter", each character
 * becomes its own <span> with a per-character animation-delay that
 * fans out across the word's reveal window. For every other reveal
 * mode the word renders as a single text node — the OUTER span's
 * animation handles the reveal.
 *
 * Why per-character delay rather than React's
 * `Math.floor(progress * text.length)` approach: the worker can't
 * track a `progress` value the way React's render does. But CSS
 * animations DO advance via the page-hook's currentTime rule, and
 * a chain of per-character opacity 0→1 animations with chained
 * delays produces the identical visual result — each character
 * snaps in at `wordStart + (i / N) * wordRevealMs`.
 *
 * v0.31.0-r re-check fix F: char delay is `delaySec * 1000 + i *
 *   perCharOffsetMs` — the word's scene-relative offset is BAKED
 *   INTO each char's animation-delay. Pre-fix the chars animated
 *   from scene-start (delay = i * perCharOffsetMs), so the first
 *   char of every word appeared at t=0 of the scene regardless of
 *   when the word was supposed to speak. Severely wrong for
 *   typewriter mode and the active-word karaoke layered on top of
 *   it (the karaoke pop was correctly delayed; the typewriter
 *   reveal it wrapped was not). Now the first char of the second
 *   word at startSec=1.2s carries `animation-delay: 1.2s`, the
 *   second char `1.2s + perCharOffsetMs`, etc.
 */
function renderWordTextContent(
  word: CaptionWord,
  tpl: CaptionTemplate,
  delaySec: number,
): string {
  if (tpl.wordReveal !== "typewriter") {
    return esc(word.text);
  }
  const chars = Array.from(word.text);
  if (chars.length === 0) return "";
  const totalMs = Math.max(20, tpl.wordRevealMs || 60);
  // Per-character offset across the word's reveal window. The
  // per-char animation itself is short (~30ms) so each character
  // SNAPS on rather than fading in — matches the typewriter feel.
  const perCharOffsetMs = totalMs / chars.length;
  // v0.31.0-r re-check fix F: word's scene-relative start, in ms,
  //   used as the base delay for every character in this word.
  const baseDelayMs = Math.max(0, delaySec * 1000);
  return chars
    .map((ch, i) => {
      const charDelayMs = baseDelayMs + i * perCharOffsetMs;
      return (
        `<span class="rc-caption-char" style="animation-delay:${charDelayMs.toFixed(0)}ms">` +
        esc(ch) +
        `</span>`
      );
    })
    .join("");
}

// ── CSS building ─────────────────────────────────────────────────────

function buildBaseCss(usedRevealModes: Set<string>): string {
  // Reveal @keyframes are GLOBAL because the names are reused by
  // every scene that needs them. Only emit the keyframes for modes
  // actually present in the bake.
  const revealKeyframes: string[] = [];
  if (usedRevealModes.has("fade")) {
    // Matches CaptionOverlay computeWordStyle case "fade":
    // opacity 0→1 + translateY 8px→0. The 8px is the React
    // overlay's exact value.
    revealKeyframes.push(
      `@keyframes rc-cap-fade { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: translateY(0) } }`,
    );
  }
  if (usedRevealModes.has("slam")) {
    // Matches "slam": opacity 0→1 + scale 1.4→1.
    revealKeyframes.push(
      `@keyframes rc-cap-slam { from { opacity: 0; transform: scale(1.4) } to { opacity: 1; transform: scale(1) } }`,
    );
  }
  if (usedRevealModes.has("typewriter")) {
    // Each inner .rc-caption-char animates individually with its
    // own delay. The OUTER word span is visible from delay 0.
    revealKeyframes.push(
      `@keyframes rc-cap-char { from { opacity: 0 } to { opacity: 1 } }`,
    );
  }
  // `instant` has no keyframes — words are visible immediately
  // when the scene activates.

  return `
${revealKeyframes.join("\n")}
.rc-caption-bake { position: absolute; pointer-events: none; z-index: 50; transform-origin: 50% 50%; box-sizing: border-box; display: block; }
.rc-caption-word { display: inline-block; position: relative; }
.rc-caption-aw { display: inline-block; transform-origin: 50% 50%; }
`.trim();
}

function buildSceneCss(ctx: SceneCtx, colors: ThemeColors): string {
  const { tpl, sceneIndex } = ctx;

  // v0.31.0-r re-check fix C: single-div structure — all styling
  //   lives on .rc-caption-bake[data-scene-index="N"]. The previous
  //   bake split positioning (wrapper) from card-body styling
  //   (card), which broke fullWidth: an inline-block card inside a
  //   wide wrapper hugged its text instead of spanning. React
  //   renders ONE div for the card with both kinds of styles on
  //   it; matching that here produces the same edge-to-edge
  //   backgrounds.
  const scopeBake = `.rc-caption-bake[data-scene-index="${sceneIndex}"]`;
  const scopeWord = `${scopeBake} .rc-caption-word`;

  // ── Wrapper geometry ────────────────────────────────────────
  // Composition-aware snap (the v0.25.28 fix): when this scene
  // is split_horizontal AND the resolved anchor is lower /
  // lower-third, the React overlay snaps the BASE anchor to 48%
  // with a bottom-edge translate so multi-line captions grow
  // upward into the top pane instead of into the bottom one.
  const snapForSplitHorizontal =
    ctx.composition === "split_horizontal" &&
    (tpl.verticalAnchor === "lower" || tpl.verticalAnchor === "lower-third");

  const anchorCss = computeAnchorCss(tpl, snapForSplitHorizontal);

  // fullWidth: true → use `width` instead of `maxWidth` AND zero
  // paddingX on the card. Matches the React overlay's branch.
  const widthRule = tpl.fullWidth
    ? `width: ${clamp(tpl.maxWidthPct, 20, 100)}%; max-width: ${clamp(tpl.maxWidthPct, 20, 100)}%;`
    : `max-width: ${clamp(tpl.maxWidthPct, 20, 100)}%;`;

  // ── Card body ───────────────────────────────────────────────
  const bg = computeBackground(tpl, colors);
  const rawTextColor = computeTextColor(tpl, colors);
  const textColor = assertCssColor(rawTextColor, colors.themeInk);
  const fontFamily = cssFontFamily(tpl.fontFamily);
  const fontStyle = tpl.fontStyle ?? "normal";
  const textTransform =
    tpl.textTransform === "uppercase" ? "uppercase" : "none";
  // layoutMode: "left-align" forces textAlign:left regardless of
  // horizontalAlign. Matches the React overlay's textAlign
  // resolution.
  const textAlign =
    tpl.layoutMode === "left-align"
      ? "left"
      : (tpl.horizontalAlign ?? "center");

  // dropShadow > outlined-mode stroke (the precedence rule
  // documented in CaptionOverlay.tsx and types.ts).
  const dropShadowCss = tpl.dropShadow
    ? `${safePx(tpl.dropShadow.offsetX)} ${safePx(tpl.dropShadow.offsetY)} ${safePx(tpl.dropShadow.blur ?? 0)} ${assertCssColor(tpl.dropShadow.color, "#000000")}`
    : null;
  const textShadow =
    dropShadowCss ??
    (tpl.backgroundMode === "outlined" ? buildOutlineShadow() : null);

  const tiltDeg = clamp(tpl.tiltDeg ?? 0, -5, 5);

  // border-radius: 0 for transparent / outlined. Matches the
  // React overlay.
  const borderRadius =
    tpl.backgroundMode === "transparent" || tpl.backgroundMode === "outlined"
      ? 0
      : 4;

  // Tilt is composed AFTER the translate so the anchor pins the
  // card before rotation skews orientation — matches the React
  // overlay's transform composition order.
  const cardTransform = `${anchorCss.transform} rotate(${tiltDeg}deg)`;

  const paddingX = tpl.fullWidth ? 0 : tpl.paddingX;
  const paddingY = tpl.paddingY;

  // ── Word reveal binding ─────────────────────────────────────
  // wordRevealMs is piece-level (not per-scene overridable), but
  // we still scope the binding per-scene so different presets
  // mixed across scenes work. ms is clamped >= 20 to avoid a
  // zero-duration animation that wouldn't fire.
  //
  // v0.36-phase-B12 — preview-side animation gate for captions.
  //
  // Pre-B12 the word/char animations declared `fill-mode: backwards`
  // (or `forwards` for chars) with no `animation-play-state` control.
  // That meant every caption animation on the page started running
  // at iframe-load time on the wall-clock timeline, regardless of
  // whether its parent .scene was .active yet. For scenes 2+:
  //
  //   - Preview path: the animation completed during the dormant
  //     opacity:0 window. By the time the scene activated, playState
  //     was "finished" and per-word reveals snapped to end-state
  //     with no entrance motion visible.
  //
  //   - Worker path (the symptom Prem reported on 2026-05-23):
  //     same finish-during-dormancy plus a worse consequence —
  //     finished animations with `fill-mode: backwards` (no
  //     forwards/both fill) are no longer "in effect" per the Web
  //     Animations spec, and Chrome evicts them from
  //     `document.getAnimations({subtree:true})`. The worker's
  //     Phase 3 freeze loop (exportReel.ts:642–684) iterates that
  //     list and calls `a.pause(); a.currentTime = relativeMs` on
  //     every animation it sees — but it never sees the evicted
  //     caption animations, so they're never re-scrubbed. The word
  //     span has no explicit opacity in its CSS rule, so it falls
  //     back to the browser default (opacity:1) and renders as
  //     fully-visible static text for the entire export.
  //
  // The fix mirrors the pull-quote / data-reveal gate already in
  // baseStyles.ts:996-1002:
  //
  //   1. Declare the animation with `fill-mode: both` (was:
  //      backwards / forwards). Past the active range, the word
  //      holds at the `to` keyframe (opacity:1) instead of reverting
  //      to base — same visual end-state as backwards' "revert to
  //      base style" path (since the base style has no opacity
  //      declaration, both produce opacity:1), but `both` keeps the
  //      Animation object "in effect" so Chrome never evicts it
  //      from getAnimations().
  //
  //   2. Set `animation-play-state: paused` as the default. The
  //      animation sits paused at currentTime=0 from page load. It
  //      IS in getAnimations() (paused-from-start CSS animations
  //      with fill-mode: both are sampling at t=0, which the spec
  //      treats as "in effect").
  //
  //   3. Override with `animation-play-state: running` under a
  //      `.scene-{N}.active` ancestor selector. When the canonical
  //      player script (bakePlayerScript.ts:411-415) adds .active
  //      via timeupdate / __reelchainPlayerSetActiveScene(t), the
  //      override wins on specificity and the animation transitions
  //      to running. The worker's Phase 3 then sees it via
  //      getAnimations() and overrides with .pause() + currentTime
  //      scrub — same code path as every other scene-internal
  //      animation.
  //
  // Preview is byte-identical for scene-1-only pieces (scene 1 has
  // .active from t=0; the gate flips immediately, no perceptible
  // change). Scenes 2+ now reveal per-word at scene activation
  // instead of snapping to end-state — matching the React overlay's
  // behaviour and what the user was seeing before the worker export.
  const wordRevealMs = Math.max(20, tpl.wordRevealMs || 60);
  let wordAnimDecl = "";
  if (tpl.wordReveal === "slam") {
    wordAnimDecl = `animation: rc-cap-slam ${wordRevealMs}ms ease-out both; animation-play-state: paused;`;
  } else if (tpl.wordReveal === "fade") {
    wordAnimDecl = `animation: rc-cap-fade ${wordRevealMs}ms ease-out both; animation-play-state: paused;`;
  } else if (tpl.wordReveal === "typewriter") {
    // Outer word span has NO animation — its inner chars do.
    wordAnimDecl = "";
  }
  // "instant" — no animation declaration.

  // Per-character animation (only emitted when this scene uses
  // typewriter). Short duration (~30ms) so each character SNAPS
  // in rather than fades — matches the typewriter aesthetic.
  // animation-delay is set INLINE per character.
  //
  // v0.36-phase-B12 — same paused/running gate as the word reveal
  // above. fill-mode changed `forwards` → `both` for symmetry with
  // the word path; both retain opacity:1 in the after-phase, but
  // `both` also fills the before-phase (currentTime < delay) at
  // opacity:0, which matches the explicit `opacity: 0` base style
  // and removes one race where Chrome might briefly show the base
  // style if the animation starts a microtask after first paint.
  const charAnimDecl =
    tpl.wordReveal === "typewriter"
      ? `${scopeWord} .rc-caption-char { display: inline-block; opacity: 0; animation: rc-cap-char 30ms linear both; animation-play-state: paused; }`
      : "";

  // ── Emphasis decorations ────────────────────────────────────
  const emphasisColor = assertCssColor(tpl.emphasisColor, colors.themeAccent);
  const emphasisCss = `
${scopeWord}.emphasis-underline { box-shadow: inset 0 -0.12em 0 ${emphasisColor}; }
${scopeWord}.emphasis-highlight { background: ${emphasisColor}; color: ${pickContrast(emphasisColor)}; padding: 0 0.15em; border-radius: 2px; }
`.trim();

  // ── Active-word karaoke @keyframes ─────────────────────────
  // Two scene-scoped keyframes per scene: rc-aw-in-N, rc-aw-out-N.
  // The boxColor `null` → themeAccent fallback matches the React
  // overlay's `activeWord.boxColor ?? themeAccent`.
  let activeWordCss = "";
  if (tpl.activeWord?.highlight) {
    const cfg = tpl.activeWord;
    const boxColor =
      cfg.boxColor === null
        ? colors.themeAccent
        : assertCssColor(cfg.boxColor ?? null, colors.themeAccent);
    const awTextColor = assertCssColor(cfg.textColor ?? null, "#0a0a0a");
    const scale = cfg.scale ?? 1.15;
    activeWordCss = `
@keyframes rc-aw-in-${sceneIndex} {
  from { background: transparent; color: inherit; transform: scale(1); padding: 0; border-radius: 0; }
  to { background: ${boxColor}; color: ${awTextColor}; transform: scale(${scale}); padding: 0.05em 0.2em; border-radius: 2px; }
}
@keyframes rc-aw-out-${sceneIndex} {
  from { background: ${boxColor}; color: ${awTextColor}; transform: scale(${scale}); padding: 0.05em 0.2em; border-radius: 2px; }
  to { background: transparent; color: inherit; transform: scale(1); padding: 0; border-radius: 0; }
}
`.trim();
  }

  // v0.36-phase-B12 — preview-side animation gate, running override.
  //
  // The base rules above declare every caption animation with
  // `animation-play-state: paused` so the animations don't burn
  // through their reveal window during the dormant (opacity:0,
  // not-yet-.active) period after page load. This block emits the
  // ".active flips them to running" sibling — same pattern as
  // baseStyles.ts:1000-1003 for pull-quote.
  //
  // Specificity: `.scene-N.active <scopeWord>` adds one class
  // (.active) and one type (.scene-N) on top of the base rule's
  // ancestor walk, so it outranks the base rule and wins. The
  // selector targets the scene element by its scene-N class — the
  // class is unique to this scene, so collisions with other scenes
  // are impossible.
  //
  // The karaoke `.rc-caption-aw` rule is included even when
  // tpl.activeWord is off: it's a no-op selector then (no .aw spans
  // exist in this scene's bake) and emitting it unconditionally
  // keeps the per-scene CSS shape uniform across scenes. Same logic
  // for `.rc-caption-char` — emitted unconditionally, no-ops for
  // non-typewriter scenes.
  const scopeActive = `.scene-${sceneIndex}.active ${scopeBake}`;
  const gateRunningCss = `
${scopeActive} .rc-caption-word,
${scopeActive} .rc-caption-word .rc-caption-char,
${scopeActive} .rc-caption-word .rc-caption-aw {
  animation-play-state: running;
}
`.trim();

  // v0.31.0-r re-check: ONE rule on the merged div — positioning,
  // sizing, background, padding, typography, color, shadow, and
  // border-radius all together (matches React's `card` div).
  return `
${scopeBake} {
  ${anchorCss.positioning}
  left: 50%;
  ${widthRule}
  transform: ${cardTransform};
  ${bg.background ? `background: ${bg.background};` : ""}
  ${bg.backdropFilter ? `backdrop-filter: ${bg.backdropFilter}; -webkit-backdrop-filter: ${bg.backdropFilter};` : ""}
  ${bg.border ? `border: ${bg.border};` : ""}
  ${bg.boxShadow ? `box-shadow: ${bg.boxShadow};` : ""}
  padding: ${paddingY}px ${paddingX}px;
  font-family: ${fontFamily}, system-ui, sans-serif;
  font-weight: ${tpl.fontWeight};
  font-style: ${fontStyle};
  font-size: ${tpl.fontSizePx}px;
  line-height: ${tpl.lineHeight};
  letter-spacing: ${assertCssDimension(tpl.letterSpacing, "0em")};
  text-transform: ${textTransform};
  color: ${textColor};
  ${textShadow ? `text-shadow: ${textShadow};` : ""}
  text-align: ${textAlign};
  border-radius: ${borderRadius}px;
  word-break: keep-all;
  overflow-wrap: anywhere;
}
${scopeWord} {
  ${wordAnimDecl}
}
${charAnimDecl}
${emphasisCss}
${activeWordCss}
${gateRunningCss}
`.trim();
}

/**
 * Vertical anchor → positioning rule + transform translate. Matches
 * the React overlay's baseTopPct switch + translateTransform switch.
 *
 *   top         : 12 + offset%  →  translate(-50%, 0)
 *   middle      : 50 + offset%  →  translate(-50%, -50%)
 *   lower-third : 64 + offset%  →  translate(-50%, 0)
 *   lower       : 78 + offset%  →  translate(-50%, 0)
 *   bottom      : 95 + offset%  →  translate(-50%, -100%)
 *
 * split_horizontal snap (when fired): 48% + offset%, translate(-50%, -100%).
 * Caller passes `snapForSplitHorizontal` as the gate.
 */
function computeAnchorCss(
  tpl: CaptionTemplate,
  snapForSplitHorizontal: boolean,
): { positioning: string; transform: string } {
  const offset = clamp(tpl.verticalOffsetPct ?? 0, -10, 10);
  let baseTopPct: number;
  let translate: string;

  if (snapForSplitHorizontal) {
    baseTopPct = 48;
    translate = "translate(-50%, -100%)";
  } else {
    switch (tpl.verticalAnchor) {
      case "top":
        baseTopPct = 12; // React's case "top": return 12
        translate = "translate(-50%, 0)";
        break;
      case "middle":
        baseTopPct = 50;
        translate = "translate(-50%, -50%)";
        break;
      case "lower-third":
        baseTopPct = 64;
        translate = "translate(-50%, 0)";
        break;
      case "lower":
        baseTopPct = 78;
        translate = "translate(-50%, 0)";
        break;
      case "bottom":
        baseTopPct = 95;
        translate = "translate(-50%, -100%)";
        break;
      default:
        baseTopPct = 78;
        translate = "translate(-50%, 0)";
        break;
    }
  }

  const topPct = clamp(baseTopPct + offset, 0, 100);
  return {
    positioning: `top: ${topPct}%;`,
    transform: translate,
  };
}

function computeBackground(
  tpl: CaptionTemplate,
  colors: ThemeColors,
): {
  background: string | undefined;
  backdropFilter: string | undefined;
  border: string | undefined;
  boxShadow: string | undefined;
} {
  switch (tpl.backgroundMode) {
    case "solid":
      return {
        background: colors.captionBg,
        backdropFilter: undefined,
        border: undefined,
        boxShadow: undefined,
      };
    case "ink-blur":
      // Matches React: rgba(0,0,0,0.7) + 8px blur. Note this is
      // a stronger fill than the prior bake's 0.65 — corrects
      // legibility on the dark card.
      return {
        background: "rgba(0,0,0,0.7)",
        backdropFilter: "blur(8px)",
        border: undefined,
        boxShadow: undefined,
      };
    case "framed":
      // Matches React's computeBackground "framed" branch exactly:
      // bone fill + 2px ink border + inset 1px gold rule. The
      // gold tracks themeAccent so brand-themed pieces get a
      // brand-aligned inner rule.
      return {
        background: "#fff8e7",
        backdropFilter: undefined,
        border: "2px solid #0a0a0a",
        boxShadow: `inset 0 0 0 1px ${colors.themeAccent}`,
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

function computeTextColor(tpl: CaptionTemplate, colors: ThemeColors): string {
  // Matches computeTextColor in CaptionOverlay: explicit textColor
  // wins; otherwise ink-blur forces #ffffff; otherwise theme.
  if (tpl.textColor) return tpl.textColor;
  if (tpl.backgroundMode === "ink-blur") return "#ffffff";
  return colors.captionText;
}

function buildOutlineShadow(): string {
  // 4-direction stroke at rgba(0,0,0,0.85) — matches
  // buildOutlineShadow in CaptionOverlay. The previous bake's
  // captionText$33 (20% alpha) produced a near-invisible stroke;
  // this matches the React preview.
  const s = "rgba(0,0,0,0.85)";
  return `1px 1px 0 ${s}, -1px 1px 0 ${s}, 1px -1px 0 ${s}, -1px -1px 0 ${s}`;
}

// ── Staggered layout: line splitter ──────────────────────────────────
//
// Ports CaptionOverlay's splitWordsIntoLines. Same canvas measureText
// approach: font shorthand, em-relative letter-spacing → px,
// per-word inter-word margin, em-relative padding clearance,
// emphasisScale-aware width. SSR safe: returns one line containing
// every word when document/canvas is unavailable.

function splitWordsIntoLines(
  words: CaptionWord[],
  tpl: CaptionTemplate,
): CaptionWord[][] {
  if (typeof document === "undefined") return [words];
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return [words];

  const fontStyle = tpl.fontStyle ?? "normal";
  ctx.font = `${fontStyle} ${tpl.fontWeight} ${tpl.fontSizePx}px ${cssFontFamily(tpl.fontFamily)}`;

  const letterSpacingEm = parseFloat(tpl.letterSpacing) || 0;
  const letterSpacingPx = letterSpacingEm * tpl.fontSizePx;
  const interWordMarginPx = 0.36 * tpl.fontSizePx;
  const availableWidth = (tpl.maxWidthPct / 100) * 1080 - 24;

  const lines: CaptionWord[][] = [];
  let current: CaptionWord[] = [];
  let currentWidth = 0;

  for (const word of words) {
    const renderText =
      tpl.textTransform === "uppercase" ? word.text.toUpperCase() : word.text;
    const isEmphasis = !!word.emphasis;
    const scale = isEmphasis ? clamp(tpl.emphasisScale ?? 1, 1, 2.5) : 1;
    const measured =
      ctx.measureText(renderText).width +
      renderText.length * letterSpacingPx +
      interWordMarginPx;
    const wordWidth = measured * scale;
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

// ── Runtime pane-rect anchor script ─────────────────────────────────
//
// Injected by the worker before </body>. Runs at DOMContentLoaded.
// Walks every `.rc-caption-bake[data-scene-index="N"]`, finds the
// matching scene's caption-anchored pane (same resolution order as
// `resolveCaptionPane`), measures the pane's bounding rect, and
// patches the caption wrapper's `top` / `left` / `transform` /
// `max-width` inline so it centres on the pane — overriding the
// template's verticalAnchor for THIS scene only.
//
// The function is written defensively: any failure mode (scene
// element missing, pane missing, degenerate rect, browser missing
// getBoundingClientRect) silently no-ops, preserving the
// template-driven positioning the CSS already laid down.
//
// Coordinate math mirrors CaptionOverlay's useEffect (Lines 184–
// 271): rect / document.documentElement.client{Width,Height} ×
// 100 → percentages portable across the headless viewport.

function buildRuntimeScript(): string {
  // The script is fully self-contained — no closures over the
  // bake's module-scope variables. It receives all per-scene
  // context through the DOM (data-scene-index / data-tilt-deg /
  // data-padding-x / data-padding-y attrs + the scene class on
  // the enclosing .scene-N).
  //
  // v0.31.0-r re-check fixes A + B:
  //   A. paddingX is restored to data-padding-x when pane-anchor
  //      fires. The CSS rule may have zeroed it (fullWidth=true),
  //      but React's pane-rect branch keeps tpl.paddingX. The
  //      data-attr carries the value that would apply if fullWidth
  //      were false, and the runtime sets it inline to override
  //      the CSS rule.
  //   B. tiltDeg is read from data-tilt-deg and the runtime emits
  //      the FULL transform `translate(-50%, -50%) rotate(Ndeg)`
  //      itself, instead of trying to extract `rotate(N)` from
  //      getComputedStyle(bake).transform (which returns a 2D
  //      matrix, not a `rotate()` token — the regex never matched
  //      and tilt silently dropped to 0).
  return `
(function rcCaptionPaneAnchor() {
  function resolveCaptionPane(scene) {
    var card = scene.querySelector('[data-anim-id="caption-card-bg"], [data-anim-id="letterbox-text-bg"]');
    if (card) {
      if (card.getAttribute('data-anim-id') === 'letterbox-text-bg') {
        var stripChild = card.querySelector('.anim-lbox-strip');
        if (stripChild) return stripChild;
      }
      return card;
    }
    var comp = scene.getAttribute('data-comp') || (scene.dataset && scene.dataset.comp);
    if (comp === 'lower_third') {
      var strip = scene.querySelector(':scope > .pane.pane-secondary');
      if (strip) return strip;
    }
    return null;
  }

  function applyPaneRect(bake, sceneEl) {
    var pane = resolveCaptionPane(sceneEl);
    if (!pane) return;
    var rect;
    try { rect = pane.getBoundingClientRect(); } catch (e) { return; }
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    var docW = document.documentElement.clientWidth || 1080;
    var docH = document.documentElement.clientHeight || 1920;
    var topPct = (rect.top / docH) * 100 + (rect.height / docH) * 50;
    var leftPct = (rect.left / docW) * 100 + (rect.width / docW) * 50;
    var widthPct = (rect.width / docW) * 100;
    bake.style.top = topPct.toFixed(2) + '%';
    bake.style.left = leftPct.toFixed(2) + '%';
    // v0.31.0-r re-check fix B: read tilt from data attribute and
    // emit the full transform. Default 0deg when the attr is
    // missing or non-numeric.
    var tiltAttr = bake.getAttribute('data-tilt-deg');
    var tilt = parseFloat(tiltAttr || '0');
    if (!isFinite(tilt)) tilt = 0;
    // Pane-anchored branch always uses translate(-50%, -50%),
    // matching React's CaptionOverlay paneRect branch (which uses
    // -50%/-50% regardless of the template's verticalAnchor).
    bake.style.transform = 'translate(-50%, -50%) rotate(' + tilt + 'deg)';
    // Cap width at 90% of the pane's width — matches the React
    // overlay's paneRect.widthPct * 0.9. Clear any fullWidth
    // override so the cap actually applies.
    bake.style.maxWidth = (widthPct * 0.9).toFixed(2) + '%';
    bake.style.width = '';
    // v0.31.0-r re-check fix A: restore paddingX. The CSS rule
    // may have set it to 0 (fullWidth=true), but React's
    // pane-rect branch keeps tpl.paddingX, so the bone strip's
    // interior breathing room is preserved.
    var paddingXAttr = bake.getAttribute('data-padding-x');
    var paddingX = parseFloat(paddingXAttr || '0');
    if (!isFinite(paddingX) || paddingX < 0) paddingX = 0;
    var paddingYAttr = bake.getAttribute('data-padding-y');
    var paddingY = parseFloat(paddingYAttr || '0');
    if (!isFinite(paddingY) || paddingY < 0) paddingY = 0;
    bake.style.paddingLeft = paddingX + 'px';
    bake.style.paddingRight = paddingX + 'px';
    bake.style.paddingTop = paddingY + 'px';
    bake.style.paddingBottom = paddingY + 'px';
  }

  function run() {
    var bakes = document.querySelectorAll('.rc-caption-bake[data-scene-index]');
    for (var i = 0; i < bakes.length; i++) {
      var bake = bakes[i];
      var idx = bake.getAttribute('data-scene-index');
      if (!idx) continue;
      var sceneEl = document.querySelector('.scene-' + idx);
      if (!sceneEl) continue;
      applyPaneRect(bake, sceneEl);
    }
  }

  // Run after fonts are ready so pane rects reflect final
  // typography geometry. document.fonts.ready resolves
  // immediately when there are no pending font loads.
  function start() {
    var fontsReady = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
    fontsReady.then(run);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
`.trim();
}

// ── tiny helpers ────────────────────────────────────────────────────

/** Quote a font family for use in a CSS `font-family` value. Adds
 *  double quotes when the family has spaces or other tokens that
 *  would otherwise need escaping. */
function cssFontFamily(family: string): string {
  if (!family) return "sans-serif";
  const trimmed = family.trim();
  if (/^[a-zA-Z0-9_-]+$/.test(trimmed)) return trimmed;
  return `"${trimmed.replace(/"/g, '\\"')}"`;
}

/** Pick black or white as the foreground color for a given background
 *  color, using a simple YIQ luminance threshold. */
function pickContrast(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#0a0a0a";
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 128 ? "#0a0a0a" : "#ffffff";
}

function clamp(n: number, lo: number, hi: number): number {
  if (!isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

/** HTML-escape a string for use as text content or in an attribute
 *  value. */
function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Validate a CSS color value from untrusted input (vault import).
 *  Allows: 6-digit hex, 3-digit hex, rgb(), rgba() with numeric args.
 *  Rejects keywords, var(), url(), and injection payloads.
 *  NOT for HTML context — use esc() there. */
export function assertCssColor(value: string | null | undefined, fallback: string): string {
  if (!value) return fallback;
  const t = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(t) || /^#[0-9a-f]{3}$/i.test(t)) return t;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*[\d.]+)?\s*\)$/.test(t)) return t;
  console.warn(
    `[bakeCaptionsForWorker] unsafe CSS color "${t.slice(0, 60)}" — using fallback`,
  );
  return fallback;
}

/** Validate a CSS dimension value from untrusted input (vault import).
 *  Allows: "0", numbers with em/px/rem/ch/ex/lh/%/ms/s units.
 *  Rejects unitless non-zero, injection payloads, vw/vh, etc.
 *  NOT for HTML context — use esc() there. */
export function assertCssDimension(value: string | null | undefined, fallback: string): string {
  if (!value && value !== "0") return fallback;
  const t = value!.trim();
  if (t === "0") return t;
  if (/^-?[\d]+(\.\d+)?\s*(em|px|rem|ch|ex|lh|%|ms|s)$/.test(t)) return t;
  console.warn(
    `[bakeCaptionsForWorker] unsafe CSS dimension "${t.slice(0, 60)}" — using fallback`,
  );
  return fallback;
}

/** Coerce an unknown value to a safe CSS px string.
 *  Non-finite results (NaN, Infinity, injected strings) → "0px". */
export function safePx(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? `${n}px` : "0px";
}

// For embedding an arbitrary runtime string inside a CSS string literal
// (e.g. content: "..."; attr() fallback). NOT for HTML context — use esc() there.
// NOT for color values — use assertCssColor() there.
function cssEscapeString(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\a ");
}
void cssEscapeString; // no current call site — exported for type-safety documentation
