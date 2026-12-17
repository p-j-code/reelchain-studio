// v0.15 — Composition Renderer.
//
// Pure function. Given a Scene with composition + primary +
// (optional) secondary + (optional) tertiary, emits a complete HTML
// fragment for one <section class="scene">. Zero AI involvement —
// splits, PIP, overlays, and sequences cannot drop assets because
// TS isn't a model.
//
// The renderer assumes asset URLs are already resolved (callers pass
// either blob: URLs for inline preview OR relative paths like
// "./assets/scene-3-secondary.jpg" for the downloadable HTML).
// Mapping is keyed by the VisualSource's imageRef / videoRef.
//
// CAPTION RULE (Phase 1 invariant): the rendered HTML contains
// ZERO caption elements. Captions are the React overlay's job. Do
// not emit `<div class="caption-card">`, `<span class="word">`, etc.

import type {
  CaptionTrack,
  Composition,
  ContentPiece,
  Scene,
  SceneMood,
  VisualSource,
  VisualSourceKind,
} from "../types.js";
import {
  // v0.32 Phase A1 — CSS_ANIMATION_LIBRARY direct import dropped:
  // both surviving single-id render-path lookups (the data-anim-props
  // serialization at ~line 588 and the per-piece CSS collection at
  // ~line 1559) now go through getCssAnimation(), which consults the
  // AI animations registry for "ai_"-prefixed ids before falling
  // through to the built-in map. Iteration sites that need the full
  // built-in map (picker / smoke / DEPRECATED_ANIMATION_IDS) live
  // inside cssAnimationLibrary.ts and have no consumer here.
  getCssAnimation,
  resolveLook,
} from "./cssAnimationLibrary.js";
import {
  buildBaseStyles,
  type BuildBaseStylesOpts,
  type ColorThemeLike,
  type FramingRectLike,
  type StylePresetLike,
} from "./baseStyles.js";
// v0.27.6a — Scene-mood → cssAnimationLook bridge (Decision 3 = A).
// Lives in its own module so the v0.27.6a smoke can import it
// directly under --experimental-strip-types without resolving the
// renderer's broader .js cross-imports.
import { bridgeMoodToLook } from "./moodLookBridge.js";

// ── Public types ───────────────────────────────────────────────────

export interface RenderContext {
  /** Map of fileRef → resolved blob: or relative URL. The renderer
   *  reads imageRef / videoRef on each VisualSource and looks up the
   *  URL here. Missing entries fall back to the deterministic
   *  `./assets/scene-N-{slot}.{ext}` path. */
  assetUrls: Record<string, string>;
  /** Resolved master video URL. Optional — when absent, master-video
   *  panes render as an empty placeholder so the layout still shows. */
  masterVideoUrl?: string;
  style: StylePresetLike;
  theme: ColorThemeLike;
  displayFontId: string;
  bodyFontId: string;
  framing?: FramingRectLike;
  /** v0.25.3 — piece-level caption track, used by the renderer's
   *  smart-fallback path for PIP/overlay secondaries that arrived
   *  with `kind: "css_animation"` but no `cssAnimationId`. The
   *  derivation reads the matching scene's first emphasised word and
   *  synthesises a `stamp-reveal` animation with that word as the
   *  stamp text. Optional — when absent, smart-derive falls through
   *  to suppression (the v0.25.2 behaviour). renderPieceHtml
   *  populates this from `piece.captionTrack`. */
  captionTrack?: CaptionTrack;
  /**
   * v0.27.0 — piece-level renderer format version. Threaded onto
   * every <section class="scene"> as `data-fv="..."` so card CSS
   * can scope v0.27 redesigns via `.scene[data-fv="v27"] [data-anim-
   * id="..."]` without disturbing the v0.26 visual for legacy
   * pieces. Defaults to "v26" when undefined (the v0.26.3 contract:
   * pieces without an explicit format version stay on the legacy
   * renderer path forever).
   *
   * The four in-place redesigned cards (comparison-chips, solution-
   * card, stamp-reveal, alert-banner) carry both v26 and v27 CSS in
   * their `css` block; the v27 rules use the higher-specificity
   * `.scene[data-fv="v27"]` selector so they only fire when the
   * scene element advertises the new format. The two RENAMED cards
   * (data-reveal, enumeration) are separate registry entries with
   * distinct ids, so they don't need `data-fv` branching — v26
   * pieces simply never reference their ids.
   *
   * v0.28.0a — adds "v28" for the in-hand overlay phase. Pieces
   * stamped "v28" pick up the spec's `--gold: #E8B41B` token block
   * (vs v27's legacy `#D4AF37`) and the `anchored_overlay`
   * composition + 3 overlay variants. v27 / v26 paths unchanged.
   *
   * v0.29.0a — adds "v29" for the cookbook design refresh. v29
   * pieces share v28's four-state model and mood-bridge semantics;
   * the difference is the cascade scope and the eight cookbook
   * motion verbs. No piece is stamped v29 by v0.29.0a; the value
   * is reachable only by tests until v0.29.0c migrates the first
   * card.
   */
  rendererFormatVersion?: "v26" | "v27" | "v28" | "v29";
}

// ── Helpers ────────────────────────────────────────────────────────

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function pickExt(vs: VisualSource | undefined, fallback: string): string {
  const t = vs?.fileMeta?.type ?? "";
  if (t.startsWith("video/")) return ".mp4";
  if (t === "image/png") return ".png";
  if (t === "image/webp") return ".webp";
  if (t === "image/gif") return ".gif";
  if (t.startsWith("image/")) return ".jpg";
  return fallback;
}

/**
 * Deterministic relative path for a VisualSource's asset. Used when
 * the assetUrls map doesn't contain the fileRef (i.e. the renderer
 * is producing storage-form HTML, not blob-resolved preview HTML).
 *
 * Path scheme matches v0.14's convention so blobUrlForReel.ts can
 * keep its path-rewrite step working: ./assets/scene-N-{slot}.{ext}
 */
export function defaultAssetPath(
  vs: VisualSource | undefined,
  sceneIndex: number,
  slot: "primary" | "secondary" | "tertiary",
): string {
  if (!vs) return `./assets/scene-${sceneIndex}-${slot}.jpg`;
  const isVideo =
    vs.kind === "ai_video" ||
    vs.kind === "stock_video" ||
    (vs.fileMeta?.type ?? "").startsWith("video/");
  const ext = pickExt(vs, isVideo ? ".mp4" : ".jpg");
  return `./assets/scene-${sceneIndex}-${slot}${ext}`;
}

/**
 * Resolve a VisualSource's asset URL — assetUrls map entry first,
 * then the deterministic relative path. Always returns SOMETHING so
 * the rendered HTML is downloadable + works with blobUrlForReel's
 * path-rewrite step.
 */
function urlForVisualSource(
  vs: VisualSource,
  ctx: RenderContext,
  sceneIndex: number,
  slot: "primary" | "secondary" | "tertiary",
): string {
  const ref = vs.imageRef ?? vs.videoRef;
  if (ref && ctx.assetUrls[ref]) return ctx.assetUrls[ref];
  return defaultAssetPath(vs, sceneIndex, slot);
}

function renderObjectFitStyle(vs: VisualSource): string {
  const fit = vs.objectFit ?? "cover";
  const x = (vs.fitFocus?.x ?? 0.5) * 100;
  const y = (vs.fitFocus?.y ?? 0.5) * 100;
  return `object-fit:${fit};object-position:${x.toFixed(1)}% ${y.toFixed(1)}%;`;
}

/**
 * v0.23 (Phase 11) — Resolve the effective CSS animation id for a
 * VisualSource whose kind is "css_animation". Falls back to
 * "caption-card-bg" when the field is missing or names an unknown
 * animation.
 *
 * Why a shared helper: three sites in this file need to agree on
 * the resolved id — `emitPaneInterior` (HTML body), `wrapPane`
 * (the `data-anim-id` attribute that scopes the animation's CSS),
 * and `renderPieceHtml` (the set of animations whose CSS gets
 * inlined into the page <style>). If any one of them disagrees,
 * the rendered fallback content exists in the DOM but its CSS
 * never matches its container — caption-card-bg's bone background
 * disappears, the keyframes don't fire, the user sees structurally-
 * present-but-visually-blank panes. One resolver, one source of
 * truth.
 *
 * Returns null when the VisualSource's kind isn't "css_animation"
 * — non-animation panes get no `data-anim-id` and contribute
 * nothing to `usedAnimIds`. Returns the validated id string
 * otherwise.
 *
 * v0.28.0n — anchored_* exception. Anchored-overlay cards
 * (anchored_polaroid, anchored_statbadge, anchored_sticker, etc.)
 * may attach to a `kind: "ai_image" | "ai_video" | "stock_image" |
 * "stock_video"` VisualSource — the user uploads / generates a
 * photo asset AND picks the anchored card variant in the same
 * pane. The data shape is "asset-backed anchored card." For
 * anchored_polaroid this is intentional (the polaroid frame
 * displays the photo); for the others (statbadge, sticker, stamp,
 * miniphone) the photo is conceptually unused — but the user's
 * authored intent is clearly "render the anchored card here, the
 * asset is auxiliary." Pre-v0.28.0n the renderer dropped the
 * cssAnimationId in this case and emitted a full-bleed `<img>`
 * for the asset, which inside an anchored_overlay scene meant a
 * full-stage image overlay sat on top of the master video — the
 * exact opposite of what an "anchored" card should do.
 *
 * The v0.28.0m diagnostic .txt confirmed scenes 4 (statbadge) and
 * 7 (polaroid) had no `data-anim-id` in the rendered HTML and
 * thus contributed zero entries to the canvas-fallback
 * drawn-directly counts. This rule restores them: any
 * cssAnimationId that starts with "anchored_" and resolves to a
 * registered animation flows through regardless of `kind`.
 */
function resolveCssAnimationId(vs: VisualSource | undefined): string | null {
  if (!vs) return null;
  // v0.28.0n — anchored_* attaches to non-css_animation kinds.
  // Check this before the kind gate so the resolved id is
  // available to wrapPane (data-anim-id) AND emitPaneInterior
  // (renders the css_animation body even when kind is ai_image).
  const candidate = vs.cssAnimationId;
  const isAnchoredCandidate =
    typeof candidate === "string" &&
    candidate.startsWith("anchored_") &&
    !!getCssAnimation(candidate);
  if (vs.kind !== "css_animation" && !isAnchoredCandidate) return null;
  if (candidate && getCssAnimation(candidate)) return candidate;
  // Either undefined OR an unknown id (typo / library rename).
  // Both fall through to the universal default. If caption-card-bg
  // is itself missing from the registry — should be structurally
  // impossible — we leave the resolution unscoped (null) so the
  // last-resort empty-placeholder branch in emitPaneInterior takes
  // over and at least surfaces data-anim-missing in DevTools.
  return getCssAnimation("caption-card-bg") ? "caption-card-bg" : null;
}

/**
 * v0.25.3 — Derive a stamp-reveal text from a scene's caption block.
 *
 * Used as input to the smart fallback path for PIP/overlay secondaries
 * where the planner emitted `kind: "css_animation"` without an id
 * (incomplete plan). Returns the scene's first emphasised caption word
 * uppercased, or its first word if no emphasis flags are set, or null
 * if no caption block exists for the scene.
 *
 * Length capped at 12 chars so the stamp fits comfortably inside the
 * 32%-wide PIP corner box. Punctuation stripped (commas / question
 * marks / Devanagari punctuation make the stamp look noisy). If the
 * stripped result is empty, returns null and the caller falls through
 * to suppression — better no PIP than a stamp showing nothing.
 */
function deriveStampText(
  scene: Scene,
  captionTrack: CaptionTrack | undefined,
): string | null {
  if (!captionTrack || !Array.isArray(captionTrack.blocks)) return null;
  const block = captionTrack.blocks.find((b) => b.sceneId === scene.id);
  if (!block || !Array.isArray(block.words) || block.words.length === 0) {
    return null;
  }
  const emphasised = block.words.find((w) => w.emphasis);
  const candidate = emphasised?.text ?? block.words[0]?.text ?? "";
  // Strip punctuation and whitespace; keep only letters/numbers (Unicode-aware
  // so Devanagari and Latin both pass). Cap at 12 chars for stamp legibility.
  const cleaned = candidate
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toUpperCase()
    .slice(0, 12);
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * v0.25.3 — Resolve the effective secondary VisualSource for a PIP or
 * overlay scene. Three outcomes:
 *
 *   1. If secondary is anything other than `css_animation` without an
 *      id, returns it unchanged (vast majority of scenes).
 *   2. If secondary is empty `css_animation` AND we can derive a stamp
 *      text from the scene's caption block, returns a synthesised
 *      `css_animation` with `cssAnimationId: "stamp-reveal"` and the
 *      derived word as `text`. The PIP renders with a punchy stamp
 *      showing (e.g.) "ILLEGAL" or "ISSUE" — content lifted directly
 *      from the scene's editorial emphasis.
 *   3. If we can't derive (no caption track, no words for this scene),
 *      returns `null` to signal suppression — the caller renders the
 *      scene as solo-primary. Better than an empty corner card.
 *
 * Limited to PIP/overlay because in splits the secondary is layout-
 * load-bearing (collapsing it would leave dead space) and in sequence
 * it's timeline-load-bearing (the second half would go blank).
 */
function resolvePipOverlaySecondary(
  vs: VisualSource | undefined,
  composition: Composition,
  scene: Scene,
  captionTrack: CaptionTrack | undefined,
): VisualSource | null | undefined {
  // undefined = no change, null = suppress, VisualSource = use this
  if (!vs) return undefined;
  if (vs.kind !== "css_animation") return undefined;
  // v0.26.1 — Bug 5: caption-aware stamp-text derivation now ALSO
  // fires when the user/planner picked stamp-reveal explicitly but
  // didn't supply a `text` prop. Pre-v0.26.1 the function bailed at
  // `if (vs.cssAnimationId) return undefined;` — meaning once anyone
  // chose stamp-reveal at all, the smart-derive never ran and the
  // defaultProps `{ text: "NEW" }` leaked through unchanged. The
  // v0.25.3 design intent was 'in PIP/overlay, derive a stamp word
  // from the caption emphasis' — that intent applies regardless of
  // who selected the stamp animation, so the gate widens to include
  // the partial-props case. Two paths now reach the derivation:
  //   (a) animationId omitted entirely (legacy v0.25.3 path)
  //   (b) animationId === "stamp-reveal" with text prop missing
  // Other css_animation ids with id+no-props still bail (their
  // defaults are content-meaningful, not placeholder strings —
  // numbered-list's default 'First point / Second point / Third
  // point' is intentionally placeholder-y for the picker preview,
  // not for runtime). */
  const hasNoId = !vs.cssAnimationId;
  const stampPropsMissingText =
    vs.cssAnimationId === "stamp-reveal" &&
    !(vs.cssAnimationProps as { text?: unknown } | undefined)?.text;
  if (!hasNoId && !stampPropsMissingText) return undefined;
  const isPipOrOverlay =
    composition === "overlay" ||
    composition === "pip_top_left" ||
    composition === "pip_top_right" ||
    composition === "pip_bottom_left" ||
    composition === "pip_bottom_right" ||
    // v0.27.1 — badge variants get the same smart-fallback. A planner-
    // emitted pip_badge_* with css_animation kind but no animationId
    // synthesises a stamp-reveal from the scene's first emphasised
    // word, just like the v0.26.x PIPs do.
    composition === "pip_badge_top_left" ||
    composition === "pip_badge_top_right" ||
    composition === "pip_badge_bottom_left" ||
    composition === "pip_badge_bottom_right";
  if (!isPipOrOverlay) return undefined;
  const stampText = deriveStampText(scene, captionTrack);
  if (!stampText) return null; // suppress
  // v0.26.1 — preserve the user's chosen look variant when we
  // synthesise a stamp-reveal source. The prior return value created
  // a fresh source with no look, which dropped any look the user
  // had picked on the original css_animation pane. Carry it forward
  // so a planner-chosen 'dark-frame stamp on dark master' beat
  // doesn't silently revert to editorial.
  const synthesised: VisualSource = {
    kind: "css_animation",
    cssAnimationId: "stamp-reveal",
    cssAnimationProps: { text: stampText },
  };
  if (vs.cssAnimationLook !== undefined) {
    synthesised.cssAnimationLook = vs.cssAnimationLook;
  }
  return synthesised;
}

// ── Pane emission ──────────────────────────────────────────────────

/**
 * Emit the inner content of a single pane (NOT the wrapping <div
 * class="pane">; the caller adds that with the right pane-N class
 * and inline blend mode, etc.). Returns "" when the source is
 * absent — caller should treat that as an empty pane.
 *
 * v0.25.16 — Now takes the parent scene's `composition`. The only
 * behavior switch this drives is the solo + master_video fast path
 * (return ""): the master <video id="master"> already sits at
 * .stage z-index:0 below every .scene, so painting another
 * <video class="pane-media"> with the same src on top is a wasted
 * decode + a wasted compositing pass. The pre-v0.25.16 version
 * emitted a clone unconditionally and the live preview ran two
 * decoders for solo+master scenes (master + clone), with the clone
 * only existing to redundantly composite the same frame. Other
 * compositions (split_*, pip_*, overlay, sequence) still need the
 * clone because the master at z-index:0 is geometrically full-bleed
 * and would bleed past the pane's intended sub-region; for those
 * the function emits the clone exactly as before.
 */
function emitPaneInterior(
  vs: VisualSource | undefined,
  ctx: RenderContext,
  sceneIndex: number,
  slot: "primary" | "secondary" | "tertiary",
  composition: Composition,
): string {
  if (!vs) return "";
  const kind = vs.kind;

  if (kind === "none") {
    return "";
  }

  if (kind === "master_video") {
    // Master video is a single <video id="master"> elsewhere on the
    // page (the player drives it). Inside a pane we render a CLONE-
    // style <video> bound to the same source — for non-solo
    // compositions where master needs to appear in a sub-region.
    //
    // v0.25.16 — The solo+master_video fast path: return "". The
    // page-level master is already covering the full frame at
    // z-index:0 below this scene; emitting a clone here just adds a
    // second decoder feeding the same source onto the same pixels.
    // The pane wrapper still gets emitted by the caller (so
    // [data-comp="solo"] > .pane layout invariants hold), but
    // contains nothing — master shows through. Drops decode count
    // for solo+master scenes from 2 to 1 and removes the per-frame
    // clone-drift state that v0.25.16 #1 also fought against.
    if (composition === "solo") {
      return "";
    }
    if (!ctx.masterVideoUrl) {
      return `<div class="pane-media pane-empty" data-master-fallback="true"></div>`;
    }
    return `<video class="pane-media" muted playsinline preload="auto" loop autoplay src="${esc(ctx.masterVideoUrl)}"></video>`;
  }

  // v0.28.0n — Asset-backed anchored card.
  //
  // When kind is an asset (ai_image / stock_image / ai_video /
  // stock_video) AND vs.cssAnimationId is one of the anchored_*
  // family, the user's intent is "render the anchored card; the
  // asset backs it." For anchored_polaroid the polaroid frame
  // displays the photo (its renderer's `image` prop drives the
  // .has-image CSS modifier and paints the photo as the polaroid's
  // photo-region background-image). For other anchored variants
  // (statbadge, sticker, stamp, miniphone) the photo is unused —
  // but the user picked the anchored card variant deliberately and
  // we honour that choice over the asset.
  //
  // Pre-v0.28.0n: the kind === "ai_image" branch below returned a
  // full-bleed <img class="pane-media"> and the cssAnimationId was
  // dropped entirely. Inside an anchored_overlay scene the
  // pane-secondary covers the full stage (inset: 0), so a
  // pane-media <img> with object-fit: cover became a full-stage
  // image overlay sitting on top of the master video — the
  // diametric opposite of an "anchored" card. Confirmed via the
  // v0.28.0m diagnostic .txt: scenes 4 (statbadge-backed) and 7
  // (polaroid-backed) contributed zero entries to the
  // drawn-directly counts because they had no data-anim-id; the
  // master-only frame extracts confirmed no card visible.
  //
  // Why we still resolve the asset URL here: anchored_polaroid's
  // renderer reads `props.image` and routes through its
  // .has-image rendering branch. Threading the resolved URL
  // through preserves that contract. For non-polaroid anchored
  // ids the renderer ignores the prop, so the URL is harmless.
  if (
    kind === "ai_image" ||
    kind === "stock_image" ||
    kind === "ai_video" ||
    kind === "stock_video"
  ) {
    const candidateId = vs.cssAnimationId;
    if (
      typeof candidateId === "string" &&
      candidateId.startsWith("anchored_") &&
      getCssAnimation(candidateId)
    ) {
      const def = getCssAnimation(candidateId)!;
      const userProps = vs.cssAnimationProps ?? def.defaultProps;
      const assetUrl = urlForVisualSource(vs, ctx, sceneIndex, slot);
      // Only thread `image` for the polaroid; other anchored cards
      // ignore it and we want their stored props to be the source
      // of truth (statbadge has label/num/sub/mood; sticker has
      // text/sub; etc.). For polaroid the user's stored props
      // contain caption + imagePrompt — we preserve those and
      // ADD image so the render() function sees both.
      const props =
        candidateId === "anchored_polaroid"
          ? { ...userProps, image: assetUrl }
          : userProps;
      return def.render(props);
    }
    // No anchored card → fall through to the legacy asset
    // rendering path below (full-bleed <img> / <video>).
  }

  if (kind === "ai_image" || kind === "stock_image") {
    const url = urlForVisualSource(vs, ctx, sceneIndex, slot);
    const fitStyle = renderObjectFitStyle(vs);
    const imgTag = `<img class="pane-media" src="${esc(url)}" loading="eager" alt="" style="${fitStyle}" />`;
    if (vs.kenBurns) {
      return `<div class="pane-kenburns">${imgTag}</div>`;
    }
    return imgTag;
  }

  if (kind === "ai_video" || kind === "stock_video") {
    const url = urlForVisualSource(vs, ctx, sceneIndex, slot);
    const fitStyle = renderObjectFitStyle(vs);
    return `<video class="pane-media" autoplay muted loop playsinline src="${esc(url)}" style="${fitStyle}"></video>`;
  }

  if (kind === "css_animation") {
    // v0.23 (Phase 11) — defensive fallback. Three layers above
    // this one already try to set cssAnimationId correctly: the AI
    // planner now lists *Animation in its required output, the
    // parser defaults missing values to "caption-card-bg" with a
    // warning, and applyCompositionPlan also defaults during apply.
    // This bottom layer guarantees the renderer NEVER emits a
    // bare `pane-empty` div for a css_animation pane — even if the
    // user pastes incomplete JSON, even if a stale plan slipped
    // through, even if a future regression bypasses the layers
    // above. The user always sees content.
    //
    // Default chosen: "caption-card-bg". Rationale — it's the only
    // animation in the library that's purely a clean canvas with
    // no inherent message (no list, no chips, no headline). For a
    // misspecified pane that's the least-wrong default; it works
    // under the React caption overlay without competing for
    // attention. letterbox-text-bg was the obvious alternative
    // (also messageless) but its hard 4:3 black-bar treatment is
    // visually opinionated and would surprise users when they
    // hadn't asked for letterboxing.
    //
    // The resolved id is shared with wrapPane (sets data-anim-id)
    // and renderPieceHtml (collects animation CSS) via
    // resolveCssAnimationId, so all three render-time decisions
    // agree on which animation is in this pane.
    const resolvedId = resolveCssAnimationId(vs);
    if (resolvedId) {
      const def = getCssAnimation(resolvedId)!;
      // Props provenance: if the original cssAnimationId resolved
      // cleanly, prefer the user's stored props. If we fell back
      // (id missing / unknown), the stored props were authored for
      // a DIFFERENT animation — feed defaultProps so the fallback
      // animation renders coherently.
      const usedFallback = resolvedId !== vs.cssAnimationId;
      const props =
        !usedFallback && vs.cssAnimationProps !== undefined
          ? vs.cssAnimationProps
          : def.defaultProps;
      return def.render(props);
    }
    // caption-card-bg itself missing from the registry — should be
    // structurally impossible (it's a static export). Last-resort
    // empty placeholder; data-anim-missing surfaces the failure in
    // DevTools without breaking the layout.
    return `<div class="pane-media pane-empty" data-anim-missing="${esc(vs.cssAnimationId ?? "")}"></div>`;
  }

  // Exhaustiveness check.
  const _exhaust: never = kind;
  void _exhaust;
  return "";
}

/**
 * Wrap a pane interior with the standard <div class="pane pane-{slot}">
 * shell. Slot slug is also used as a CSS hook for composition-specific
 * styling (e.g. pip secondary = circle PIP).
 *
 * v0.23 (Phase 11) — the `data-anim-id` attribute on a css_animation
 * pane now mirrors emitPaneInterior's defensive fallback. If the
 * VisualSource's cssAnimationId is missing or unknown, the wrapper
 * gets `data-anim-id="caption-card-bg"` so the inlined fallback
 * caption-card-bg CSS actually scopes to this pane. Without this,
 * the fallback HTML rendered but its CSS rules ([data-anim-id="…"])
 * never matched a parent and the pane stayed visually blank.
 *
 * v0.25.24 (Phase 3b) — also emit `data-anim-props` carrying the
 * JSON-stringified animation props. The export's canvas-fallback
 * renderer (`drawCssAnimationsDirect`) reads this attribute when
 * the stage rasterize taints, so it can draw the animation directly
 * to canvas without a working html-to-image. Mirrors
 * `emitPaneInterior`'s smart-fallback resolution: when we resolved
 * to a different animation id than the user authored, the original
 * props are for the wrong animation, so we use the resolved
 * animation's defaultProps.
 */
function wrapPane(
  interior: string,
  slot: "primary" | "secondary" | "tertiary",
  vs: VisualSource | undefined,
  composition?: Composition,
): string {
  const resolvedAnimId = resolveCssAnimationId(vs);
  let attrs = "";
  if (resolvedAnimId) {
    attrs += ` data-anim-id="${esc(resolvedAnimId)}"`;
    // Mirror emitPaneInterior's props provenance: when we used the
    // smart-fallback animation id (different from what the user
    // authored), the user's stored props are for a DIFFERENT
    // animation and would render incoherently — use the resolved
    // animation's defaultProps instead.
    const usedFallback = vs && resolvedAnimId !== vs.cssAnimationId;
    // v0.32 Phase A1 — uses getCssAnimation() rather than direct map
    // access so AI animations reach their default props on the
    // data-anim-props serialization path too. Identical-in-shape to
    // the line-1553 collection step; left intentionally unmigrated
    // through the A1 sign-off draft and migrated on Prem's approval
    // (the brief flagged this as outside its named edits but
    // structurally identical — see the Phase A1 sign-off notes).
    const def = getCssAnimation(resolvedAnimId);
    const props =
      vs && !usedFallback && vs.cssAnimationProps !== undefined
        ? vs.cssAnimationProps
        : def?.defaultProps ?? {};
    // JSON.stringify produces double-quoted strings; we need to
    // escape for an HTML attribute. The esc() function escapes
    // double quotes already.
    attrs += ` data-anim-props="${esc(JSON.stringify(props))}"`;

    // v0.26 (Phase 1) — emit data-look for the look variant. Only
    // emit when the resolved look is non-default (anything other than
    // the card's first supported look — almost always "editorial").
    // Skipping the attribute for the default keeps existing v0.25.x
    // exported HTML byte-identical when no look has been chosen,
    // which means existing exported reels and IndexedDB pieces hash
    // the same.
    //
    // The look comes from vs.cssAnimationLook (v0.26 schema). If the
    // user authored a look that isn't in the card's supportedLooks,
    // resolveLook falls it back to the card's default. Mirrors the
    // animation-id smart-fallback pattern from v0.23.
    //
    // When the smart-fallback rewrites animationId (usedFallback),
    // the user's authored look was for a DIFFERENT card and is
    // probably not supported here; resolveLook handles that case
    // identically — falls back to editorial.
    if (def) {
      const requestedLook = vs?.cssAnimationLook;
      const resolvedLook = resolveLook(requestedLook, def.supportedLooks);
      const defaultLook = def.supportedLooks[0] ?? "editorial";
      if (resolvedLook !== defaultLook) {
        attrs += ` data-look="${esc(resolvedLook)}"`;
      }
    }
  }
  // v0.25.26 — Bugs #3 + #4 (preview goes black when master is the
  // intended visible content but the in-pane clone hasn't decoded
  // its first frame yet, OR when the pane is intentionally empty
  // for solo+master_video). The .pane wrapper's #000 background
  // (baseStyles.ts) covered the page-level master at z-index 0 in
  // both cases. Mark master-bound wrappers with
  // data-pane-bg="show-through" so the matching CSS rule
  // (`.pane[data-pane-bg="show-through"] { background: transparent }`)
  // makes the pane transparent — master-at-z-0 shows through.
  // Applies to ALL master_video panes regardless of composition:
  // solo+master_video has empty interior and is also covered by
  // the `:empty` selector, but flagging it here too is harmless and
  // documentary. For non-master VisualSources the pane keeps its
  // original #000 background so a transient image-load gap doesn't
  // expose the master at z-index 0 underneath an unrelated pane.
  if (vs?.kind === "master_video") {
    attrs += ` data-pane-bg="show-through"`;
  }
  // v0.31.0m — Cookbook P03 contextual treatment attribute. Only
  // emit when (a) the parent composition is `pip_*`, (b) this is
  // the secondary (corner) pane, and (c) `vs.pipContext` is one of
  // the three valid literals. The literal-check guards against
  // future schema drift — if `pipContext` somehow comes through as
  // an unrecognised string, the attribute won't render and the
  // pane falls back to neutral. Backward compat: pre-0m pip
  // pieces (pip_master_assetimage with no pipContext) emit no
  // attribute and inherit the neutral default treatment, so v29
  // fixture re-export shasums stay byte-identical for any piece
  // that doesn't adopt the new templates.
  if (
    typeof composition === "string" &&
    composition.startsWith("pip_") &&
    slot === "secondary" &&
    vs &&
    (vs.pipContext === "news" ||
      vs.pipContext === "festival" ||
      vs.pipContext === "lifestyle")
  ) {
    attrs += ` data-pip-context="${vs.pipContext}"`;
  }
  // v0.25.3 — `mix-blend-mode: multiply` is no longer applied inline
  // here. Phase 1 had wrapPane auto-blend every css_animation secondary
  // because the only consumer at the time was overlay (caption-card-bg
  // tinting the master video). Once PIP became a real consumer, the
  // black `.pane` background + multiply blend collapsed PIP corner
  // boxes to solid black with the stamp barely visible. Multiply is
  // now scoped to `[data-comp="overlay"]` in baseStyles.ts so PIP /
  // split / sequence secondaries render opaquely.
  return `<div class="pane pane-${slot}"${attrs}>${interior}</div>`;
}

// ── Scene emission ─────────────────────────────────────────────────

/** v0.38-phase-3 — Compute clamped transition attrs for a scene.
 *  Returns { transType: 'cut', transMs: 0 } for the last scene (no
 *  next scene to cut to), for null/undefined outTransition, and for
 *  explicit 'cut' type. The clamped formula prevents the transition
 *  from consuming more than half of either adjacent scene's duration. */
export function computeTransitionAttrs(
  scene: Scene,
  nextScene: Scene | undefined,
): { transType: string; transMs: number } {
  const ot = scene.outTransition;
  if (!ot || ot.type === 'cut' || !nextScene) {
    return { transType: 'cut', transMs: 0 };
  }
  const maxMs = Math.floor(
    Math.min(scene.durationSec, nextScene.durationSec) * 1000 / 2,
  );
  const transMs = Math.min(ot.durationMs, maxMs);
  return { transType: ot.type, transMs: transMs > 0 ? transMs : 0 };
}

/**
 * Render a single scene. Returns the complete <section class="scene
 * scene-N">…</section> markup ready to drop into the body of the
 * stage.
 *
 * Asserts that scene.composition is set (the persist migration
 * guarantees this for every hydrated scene; new-scene actions in the
 * store also default it to "solo"+master_video).
 *
 * v0.38-phase-3 — `nextScene` is the scene immediately following this
 * one in the piece (undefined for the last scene). Used to compute the
 * clamped transition window via computeTransitionAttrs.
 */
export function renderSceneHtml(
  scene: Scene,
  context: RenderContext,
  index: number,
  nextScene?: Scene,
): string {
  // Defensive default: if a malformed scene slipped past the
  // migration, render it as solo+master_video rather than crash.
  const composition: Composition = scene.composition ?? "solo";
  // v0.27.6a — Mood→look bridge (Decision 3 = A). For v27 scenes
  // with a scene-level mood, derive cssAnimationLook on any
  // css_animation pane that doesn't already have one. v26 scenes
  // skip the bridge entirely so their renders stay byte-identical
  // to the v0.27.5 baseline (the byte-identical contract from the
  // changelog).
  //
  // v0.28.0o — v28 also opts in. The v28 reel ("Stop wearing
  // Mangalsutra…") was the first piece to surface this gap: every
  // scene carried mood="poster" / "darkroom" / "editorial-grain"
  // in storage, the storyboard UI honoured it, and the planner
  // wrote it — but the bridge silently dropped it because of this
  // v27-only gate. The user's exported MP4 showed scenes 2 + 6
  // (HIGH FASHION / PERSONALITY, mood=poster) as a thin gold
  // outline on master with no gold panel, instead of the poster-
  // tier solid-gold backdrop the look variant paints. The v0.28.0m
  // diagnostic .txt couldn't catch this — it observes export
  // pipeline behaviour, not whether per-scene CSS drives the right
  // visual paint.
  //
  // v28 is byte-compatible with v27 for the mood semantic — same
  // SceneMood union, same supported looks, same poster/dark-frame
  // mappings in the bridge. Including v28 in the gate is the
  // minimum-impact fix; the per-card data-look CSS rules already
  // exist (cssAnimationLibrary's stamp-reveal poster/dark-frame
  // blocks, data-reveal dark-frame, pull-quote dark-frame, etc.)
  // and start firing the moment the bridge emits the attribute.
  //
  // v26 stays excluded from the bridge for the byte-identical
  // contract — v26 pieces have no scene-level mood field in
  // practice (the type allows it but the migration never sets it),
  // and any pinned cssAnimationLook continues to win regardless of
  // bridge state.
  const fv = context.rendererFormatVersion ?? "v26";
  const mood: SceneMood | undefined =
    fv === "v27" || fv === "v28" || fv === "v29" ? scene.mood : undefined;
  const primary: VisualSource =
    bridgeMoodToLook(scene.primary, mood) ?? { kind: "master_video" };
  const secondary = bridgeMoodToLook(scene.secondary, mood);
  const tertiary = bridgeMoodToLook(scene.tertiary, mood);

  const sceneIndex = index + 1; // 1-based for path scheme + player
  const dur = Math.max(0.1, Number(scene.durationSec) || 0);

  // split_thirds with tertiary === "none": collapse to 50/25 layout.
  const tertiaryIsNone =
    composition === "split_thirds" && (!tertiary || tertiary.kind === "none");

  const dataThirdsFallback =
    composition === "split_thirds" && tertiaryIsNone
      ? ` data-thirds-fallback="true"`
      : "";

  // v0.25.2 — populated by the PIP/overlay branches when the secondary
  // VisualSource was structurally invalid (css_animation with no id)
  // and we suppressed it entirely. Surfaced as data-suppressed-secondary
  // for DevTools / smoke-test introspection.
  let suppressedSecondaryReason: string | null = null;

  let body = "";

  if (composition === "solo") {
    body = wrapPane(emitPaneInterior(primary, context, sceneIndex, "primary", composition), "primary", primary, composition);
  } else if (
    composition === "split_horizontal" ||
    composition === "split_vertical"
  ) {
    body =
      wrapPane(emitPaneInterior(primary, context, sceneIndex, "primary", composition), "primary", primary, composition) +
      wrapPane(
        emitPaneInterior(secondary, context, sceneIndex, "secondary", composition),
        "secondary",
        secondary,
        composition,
      );
  } else if (composition === "split_thirds") {
    const third = tertiaryIsNone
      ? ""
      : wrapPane(emitPaneInterior(tertiary!, context, sceneIndex, "tertiary", composition), "tertiary", tertiary, composition);
    body =
      wrapPane(emitPaneInterior(primary, context, sceneIndex, "primary", composition), "primary", primary, composition) +
      wrapPane(emitPaneInterior(secondary, context, sceneIndex, "secondary", composition), "secondary", secondary, composition) +
      third;
  } else if (
    composition === "pip_top_left" ||
    composition === "pip_top_right" ||
    composition === "pip_bottom_left" ||
    composition === "pip_bottom_right" ||
    // v0.27.1 — pip_badge_* uses the same primary/secondary geometry
    // as pip_*. The visual difference (badge ~22% width, lower-
    // third anchored, body-tier text only) lives entirely in CSS
    // (.scene[data-comp^="pip_badge_"] rules in baseStyles.ts).
    // The renderer treats both families identically here.
    composition === "pip_badge_top_left" ||
    composition === "pip_badge_top_right" ||
    composition === "pip_badge_bottom_left" ||
    composition === "pip_badge_bottom_right"
  ) {
    // v0.25.3 — smart fallback. When the secondary is a css_animation
    // pane with no explicit animationId (planner gap), derive a
    // stamp-reveal from the scene's first emphasised caption word.
    // For scene 2 of the diamond reel ("Yeh illegal bhi ho sakta hai"),
    // the emphasised word is "illegal" → stamp shows "ILLEGAL", which
    // matches the editorial intent. If no caption block exists,
    // suppress the secondary (v0.25.2 fallback behaviour) — solo
    // talking head beats an unexplained empty corner card.
    const resolution = resolvePipOverlaySecondary(
      secondary,
      composition,
      scene,
      context.captionTrack,
    );
    const effectiveSecondary =
      resolution === undefined
        ? secondary
        : resolution === null
          ? undefined
          : resolution;
    if (resolution === null) {
      suppressedSecondaryReason = "empty-css-animation";
    }
    body =
      wrapPane(emitPaneInterior(primary, context, sceneIndex, "primary", composition), "primary", primary, composition) +
      (effectiveSecondary
        ? wrapPane(emitPaneInterior(effectiveSecondary, context, sceneIndex, "secondary", composition), "secondary", effectiveSecondary, composition)
        : "");
  } else if (composition === "overlay") {
    // Same smart-fallback strategy as PIP.
    const resolution = resolvePipOverlaySecondary(
      secondary,
      composition,
      scene,
      context.captionTrack,
    );
    const effectiveSecondary =
      resolution === undefined
        ? secondary
        : resolution === null
          ? undefined
          : resolution;
    if (resolution === null) {
      suppressedSecondaryReason = "empty-css-animation";
    }
    body =
      wrapPane(emitPaneInterior(primary, context, sceneIndex, "primary", composition), "primary", primary, composition) +
      (effectiveSecondary
        ? wrapPane(emitPaneInterior(effectiveSecondary, context, sceneIndex, "secondary", composition), "secondary", effectiveSecondary, composition)
        : "");
  } else if (composition === "lower_third") {
    // v0.27.1 — lower_third: primary fills the upper 75% of the frame;
    // the secondary slot is the caption strip in the lower 25%. The
    // strip's geometry + paint (mood-token bg, mood-token fg) is in
    // baseStyles.ts under .scene[data-comp="lower_third"]; the
    // strip CONTENT is rendered by the React caption overlay (same
    // mechanism that handles caption-card-bg today). When the
    // planner pairs a `none`-kind secondary with lower_third, the
    // strip renders empty — that's the canonical use because the
    // overlay sits on top of it. When the secondary IS supplied
    // (e.g., a stamp-reveal as a closing-CTA badge inside the
    // strip), it's rendered into the strip pane.
    body =
      wrapPane(emitPaneInterior(primary, context, sceneIndex, "primary", composition), "primary", primary, composition) +
      (secondary
        ? wrapPane(emitPaneInterior(secondary, context, sceneIndex, "secondary", composition), "secondary", secondary, composition)
        : `<div class="pane pane-secondary pane-empty"></div>`);
  } else if (composition === "sequence") {
    body =
      wrapPane(emitPaneInterior(primary, context, sceneIndex, "primary", composition), "primary", primary, composition) +
      wrapPane(emitPaneInterior(secondary, context, sceneIndex, "secondary", composition), "secondary", secondary, composition);
  } else if (composition === "anchored_overlay") {
    // v0.28.0a — anchored_overlay. Master video fills the frame as
    // primary; the overlay card is the secondary pane. The pane-
    // secondary wrapper is a transparent passthrough (no top/left,
    // no transform) — the overlay card itself reads --hand-x /
    // --hand-y from the scene root and self-positions. See
    // baseStyles.ts under `.scene[data-composition="anchored_overlay"]`
    // for the layout CSS.
    //
    // Smart-fallback (the resolvePipOverlaySecondary path used by
    // pip_/overlay) is intentionally NOT invoked here. v28 anchored
    // overlay scenes are produced by the v28 templates which always
    // emit a non-empty css_animation secondary; if a malformed scene
    // slips through with an empty secondary we render the primary
    // bare rather than synthesising a stamp from caption text (the
    // v0.25.3 pattern). The card variants this composition routes
    // to are tightly scoped — none is a sensible auto-fill.
    body =
      wrapPane(emitPaneInterior(primary, context, sceneIndex, "primary", composition), "primary", primary, composition) +
      (secondary
        ? wrapPane(emitPaneInterior(secondary, context, sceneIndex, "secondary", composition), "secondary", secondary, composition)
        : "");
  } else {
    // Exhaustiveness check.
    const _exhaust: never = composition;
    void _exhaust;
    body = wrapPane(
      emitPaneInterior(primary, context, sceneIndex, "primary", composition),
      "primary",
      primary,
      composition,
    );
  }

  // The class scene-N is required by the player script's regex
  // (parseInt((el.className.match(/scene-(\d+)/)…)). data-comp drives
  // the composition-specific CSS in baseStyles.
  // v0.27.0 — data-fv tags the scene with the piece's renderer format
  // version so card CSS can scope v0.27 redesigns under
  // `.scene[data-fv="v27"]` without disturbing v0.26 visuals.
  // Default "v26" preserves the v0.26.3 contract (pieces without an
  // explicit format stay on the legacy path).
  // v0.27.2 — additionally piping --scene-emphasize-duration so the
  // hero-emphasize keyframe (4% scale-up across the hold window)
  // resolves correctly per-scene. Formula:
  //     max(800ms, durationSec*1000 - 700ms)
  // which subtracts the spec's 300ms enter window + 400ms anticipate
  // window from the total scene duration; the remainder is the
  // emphasize window. The 800ms floor handles very short scenes
  // (sub-1.5s stamp punctuation beats) where the emphasize beat
  // would otherwise be negative — cap below to a perceptible hold.
  const dataSuppressed = suppressedSecondaryReason
    ? ` data-suppressed-secondary="${esc(suppressedSecondaryReason)}"`
    : "";
  const formatVersion = context.rendererFormatVersion ?? "v26";
  const emphasizeMs = Math.max(800, Math.round(dur * 1000 - 700));
  // v0.28.0a — anchored_overlay scenes carry --hand-x / --hand-y as
  // additional inline custom-property declarations. The overlay
  // card's `top: var(--hand-y)` / `left: var(--hand-x)` references
  // resolve against the scene root. Non-anchored compositions don't
  // emit these vars (preserving byte-identical inline-style strings
  // for v26 / v27 scenes — which is part of the format-version
  // gating contract). Defaults match the Scene field defaults from
  // types.ts: 50 / 70.
  const isAnchored = composition === "anchored_overlay";
  const anchorVars = isAnchored
    ? `; --hand-x:${typeof scene.handX === "number" ? scene.handX : 50}%; --hand-y:${typeof scene.handY === "number" ? scene.handY : 70}%`
    : "";
  const inlineStyle =
    formatVersion === "v27" || formatVersion === "v28" || formatVersion === "v29"
      ? `--scene-dur:${dur.toFixed(2)}s; --scene-emphasize-duration:${emphasizeMs}ms${anchorVars}`
      : `--scene-dur:${dur.toFixed(2)}s${anchorVars}`;
  // v0.27.5 / v0.38-phase-3 — Emit transition attrs and an initial
  // data-scene-state on v27/v28/v29 scenes.
  //
  // v0.27.5: introduced data-fade-ms + data-scene-state. data-fade-ms
  // was hardcoded at 400ms (the old default dissolve). data-scene-state
  // defaults to "inactive" so the export pipeline and the player agree
  // on the initial state before JS runs.
  //
  // v0.38-phase-3: data-fade-ms and two new attrs (data-transition-type,
  // data-transition-ms) are now driven by the scene's outTransition
  // field via computeTransitionAttrs. For null/cut outTransition all
  // three emit 0/"cut"/0, which keeps the player on the binary-toggle
  // path (no cross-fade). data-fade-ms is kept equal to
  // data-transition-ms for backward compat with export-pipeline code
  // that reads only data-fade-ms. The per-element CSS transition is
  // set by the player at runtime (bakePlayerScript.ts updateOnTime)
  // rather than relying on the static 400ms rule in baseStyles.ts.
  //
  // v26 scenes: no transition attrs (byte-identical to pre-phase-3).
  const { transType, transMs } = computeTransitionAttrs(scene, nextScene);
  const v27Attrs =
    formatVersion === "v27" || formatVersion === "v28" || formatVersion === "v29"
      ? ` data-transition-type="${transType}" data-transition-ms="${transMs}" data-fade-ms="${transMs}" data-scene-state="inactive"`
      : "";
  // v0.28.0a — duplicate the composition value as `data-composition`
  // for anchored_overlay scenes ONLY. The rest of the CSS in
  // baseStyles.ts uses `[data-comp="…"]`; the v28 spec's CSS uses
  // `[data-composition="…"]` and we copy spec-CSS verbatim
  // elsewhere. Emitting both attribute names lets the spec-verbatim
  // CSS match without rewriting it. For non-anchored compositions
  // this attribute is omitted — keeping byte-identical output for
  // v26 / v27 scene roots.
  const dataCompositionAttr = isAnchored
    ? ` data-composition="${esc(composition)}"`
    : "";
  // v0.29.0c — emit data-status-mood on v29 scenes when set to
  // "alert" or "success". Cards self-scope via
  // [data-status-mood="alert"] selectors. The "gold" value (the
  // default / aspirational reading) is treated as omission so card
  // CSS doesn't have to author a `[data-status-mood="gold"]`
  // selector — the card's base treatment IS the gold treatment.
  // Gating on formatVersion === "v29" keeps v26/v27/v28 scene
  // roots byte-identical (statusMood is undefined on those pieces
  // by type contract; this gate is belt-and-suspenders).
  const isV29 = formatVersion === "v29";
  const statusMood =
    isV29 && (scene.statusMood === "alert" || scene.statusMood === "success")
      ? scene.statusMood
      : undefined;
  const dataStatusMoodAttr = statusMood
    ? ` data-status-mood="${statusMood}"`
    : "";
  // v0.29.0g — data-size for v29 scenes only. Defaults to "big" so
  // existing v29 pieces (created before v0.29.0g) automatically render
  // at the larger size; users can override per-scene via SizePicker.
  // v26/v27/v28 scenes never carry this attribute (byte-identical).
  // The v29 cascade in baseStyles.ts declares --v29-size-mult per
  // [data-size] selector; the 10 size-aware cards (8 anchored + 2
  // P02 bottom-panel) reference the multiplier in calc() with a
  // `, 1` fallback so v28 pieces (which don't carry data-size) stay
  // at base sizing.
  const sizeAttr =
    isV29
      ? ` data-size="${scene.sizeBucket ?? "big"}"`
      : "";
  return `<section class="scene scene-${sceneIndex}" data-scene-index="${sceneIndex}" data-comp="${esc(composition)}"${dataCompositionAttr} data-fv="${esc(formatVersion)}"${dataStatusMoodAttr}${sizeAttr}${v27Attrs}${dataThirdsFallback}${dataSuppressed} style="${inlineStyle}">${body}</section>`;
}

/**
 * Render the full piece — base styles + master video element + all
 * scenes + HUD (progress dots, scene counter, controls). The caller
 * is responsible for piping the result through bakePlayerScript so
 * the inline JS player (also new in v0.13) drives the master video
 * and toggles .active on the right scene.
 */
// ── Renderer version marker ─────────────────────────────────────
//
// v0.28.0-t (this is actually v0.28.0-u — see CHANGELOG-v0.28.0u.md
// — but the renderer marker semantics were introduced here):
//
// The user shipped v0.28.0-t expecting CSS / composition fixes to
// flow into preview + export. They didn't. Reason: the auto-rebuild
// effect in AssembleStep.tsx invalidates the cached
// `assembledReel.html` only when (a) the cache is missing, (b) the
// player-script version marker is outdated, or (c) at least one
// scene's `lastEditedAt` is newer than the cache's `generatedAt`.
// A pure CSS/renderer change touches none of those conditions, so
// the cached HTML — baked at v0.28.0-s — kept being served to the
// preview iframe and the export pipeline.
//
// v0.25.13 closed the same gap for the player script via
// PLAYER_SCRIPT_VERSION + hasCurrentPlayerScript. v0.28.0-u closes
// it for the renderer/CSS layer with the analogous
// RENDERER_VERSION + hasCurrentRendererMarker pair. Bump
// RENDERER_VERSION whenever a renderer / baseStyles / animation
// CSS change needs to invalidate caches assembled before the
// change.
//
// Marker format: an HTML comment <!--rcrenderer:vN--> immediately
// after <head>. Comment because it's invisible to the user, parses
// in any HTML, and `String.includes` matches it cheaply at the
// runtime guard.
//
// Bump history:
//   v1 — v0.28.0-u, introduced the marker. Invalidates v0.28.0-s
//        and earlier caches so users pick up the v0.28.0-t fixes.
//   v2 — v0.28.0-v, editorial stamp-reveal 80% ink paint.
//        Invalidates v0.28.0-u caches so users pick up the
//        editorial-symmetry visual.
//   v3 — v0.28.1, ovr-safety-net keyframe added to per-card
//        animation lists. Invalidates v0.28.0-z and earlier
//        caches so users pick up the per-card multi-value
//        animation declaration.
//   v4 — v0.28.2, anchored_overlay scene height fix
//        (position: relative removed) and +30% card sizing.
//        Invalidates v0.28.1 caches: cards in those caches
//        rendered at top-edge (y≈0) of the stage; v4 caches
//        render them at the actual hand position (y≈70%).
//        Also bakes in the larger card sizes.
//   v5 — v0.29.0c, first cookbook cards land. Two new
//        cssAnimationLibrary entries (`bigstat-takeover`,
//        `stamp-verdict`) consume the v0.29.0a motion verbs
//        (v29-stampSlam, v29-fadeUp) and v0.29.0b status tokens
//        (--bg-stat-{gold,alert,success}, --bg-stamp-{...},
//        --glow-{role}-{soft,strong}). Renderer also emits
//        `data-status-mood` on v29 scene roots when the field
//        is "alert" or "success". v26/v27/v28 piece export
//        stays byte-identical; v29 pieces are NOT byte-identical
//        across the v4→v5 boundary by design (the new card CSS
//        is in baseStyles output and the new attribute appears
//        on v29 scenes that opt in). v29 pieces in pre-v5
//        caches must re-render to pick up the cards.
//   v6 — v0.29.0d, content-aware sizing. The two v29 cookbook
//        cards (bigstat-takeover, stamp-verdict) now emit
//        data-text-length on their root element, sized into
//        3 buckets (short ≤6 chars / medium 7–14 / long ≥15) so
//        hero text scales with content length, not just pane
//        width. The newPiece default also flips v28 → v29 in
//        this phase, so fresh pieces are stamped v29 from
//        v0.29.0d onward. v26/v27/v28 piece export stays
//        byte-identical (every change is gated on
//        formatVersion === "v29" or on the new attribute, which
//        doesn't appear in v26/v27/v28 card render output);
//        existing v28 pieces stay v28 unless manually edited
//        (no bulk-redrive in this phase, mirrors v27→v28).
//        v29 pieces in pre-v6 caches must re-render to pick up
//        the new bucket CSS rules and the new attribute.
//   v7 — v0.29.0g, SizePicker. v29 scene-root markup gains the
//        data-size attribute (defaults to "big" when sizeBucket
//        is unset on the scene). 10 cards (8 anchored + 2 P02
//        bottom-panel) gain calc()-based size scaling via
//        --v29-size-mult declared per [data-size] selector in
//        the v29 cascade. Anchored cards' formatVersions widens
//        to include v29. v26/v27/v28 byte-identical preserved
//        (multiplier var only declared in v29 cascade; data-size
//        attribute only emitted for v29 scenes; calc() fallback
//        `, 1` keeps non-v29 contexts at base sizing). v29 pieces
//        in pre-v7 caches must re-render to pick up the
//        multiplier var and the new attribute.
//   v8 — v0.29.0i, density rules complete. contentDensityClass
//        switch widens from 3 measured cards (statbadge / sticker /
//        scroll, wired in v0.28.0d) to all 10 size-aware cards —
//        the 5 deferred anchored cards (stamp, infocard, polaroid,
//        miniphone, coinstack) plus the 2 P02 bottom-panel cards
//        (math, bullets) gain measured tight/normal/roomy buckets
//        based on per-card prop heuristics. The buckets are emitted
//        as class-chain modifiers (.ovr-CARDNAME.tight,
//        .pnl-bot.tight) the same way the existing 3 wired cards
//        do; no scene-root attribute change. v29 fixture re-export
//        shasums drift for fixtures touching one of the 7 newly-
//        wired cards (their non-default content now buckets to
//        tight or roomy where v7 emitted normal). v26/v27 stay
//        byte-identical (no card touched in v8 supports those
//        formats). v28 fixtures using the 5 deferred anchored
//        cards' defaults drift too (e.g. stamp.text="BAN" was
//        normal at v7, is roomy at v8) — this is an intentional
//        consequence of widening the existing measurement
//        mechanism without adding a formatVersion gate; v28 users
//        get the same content-aware sizing as v29.
//   v9 — v0.30 Phase 4b, Large bucket + canvas export parity.
//        Two things land together:
//          (a) sizeBucket union widens from {small,medium,big} to
//              {small,medium,big,large}. The v29 cascade in
//              baseStyles.ts gains a [data-size="large"] selector
//              declaring --v29-size-mult: 1.55. The renderer's
//              data-size emission is unchanged in shape; the new
//              value just flows through to the existing emit site.
//          (b) The canvas-fallback export path (used when the
//              iframe rasterize taints) now honours sizeBucket.
//              Pre-v9 the picker only affected the live preview —
//              cssAnimationCanvasFallback.ts had no knowledge of
//              the multiplier, so tainted MP4 exports painted
//              cards at 1.0× regardless of picker state. The
//              deterministicExport.ts dispatcher now forwards a
//              numeric `_sizeMult` into renderer props; the 6
//              size-aware anchored canvas renderers (statbadge /
//              polaroid / sticker / infocard / stamp / miniphone)
//              use cqwClampSized() in place of cqwClamp() to
//              scale dimensions and font-sizes to match.
//        v26/v27/v28 stay byte-identical (no data-size attribute
//        emitted; --v29-size-mult declaration scoped to
//        [data-fv="v29"]; canvas dispatcher only computes _sizeMult
//        when the scene root carries data-size). v29 pieces in
//        pre-v9 caches must re-render: the bucket CSS now includes
//        the [data-size="large"] selector, and v29 fixtures hitting
//        a size-aware anchored canvas renderer drift their tainted-
//        export shasums (the export now actually scales).
//   v10 — v0.31.0g, P04 sizing polish. Three changes to the v29
//        P04 cards (sidebyside-numbers, sidebyside-proscons), all
//        in cssAnimationLibrary.ts (no renderer-emit changes, no
//        baseStyles.ts changes):
//          (a) Both card render fns now emit a `data-text-length`
//              attribute on the `.sbs` element (mirroring the
//              v0.29.0d pattern from bigstat-takeover / stamp-
//              verdict). Numbers buckets on `num`; pros-cons
//              buckets on `label`. Shared bucketTextLength()
//              thresholds (≤6 short, ≥15 long) unchanged.
//          (b) P04_SHARED_CSS and the two variant CSS blocks gain
//              `.sbs[data-text-length="short"|"long"]` rules
//              overriding font-size on `.sbs-label` (shared) and
//              `.sbs-num-stat` (numbers only — kept out of shared
//              so v0.31.0a's "PROSCONS.css does NOT contain
//              .sbs-num-stat" assertion stays green).
//          (c) Six text-related cqw factors in P04 CSS bump +33%
//              (tag 1.67→2.22, label 3.33→4.40, num-stat 5.56→
//              7.04, num-sub 1.67→2.22, bul li 2.04→2.59,
//              verdict glyph 2.96→3.40). Spatial factors
//              (padding, gap, margin, letter-spacing) unchanged.
//              The pre-bump default at the v29 multiplier (1.30x)
//              read as visually under-filled vs the cookbook
//              reference; this rebases medium (1.0x) to roughly
//              the prior big (1.30x) output.
//        Also: SceneTweakPanel.tsx's SIZE_AWARE_CARDS allowlist
//        gains both P04 ids, so the Size picker surfaces for
//        these scenes (the CSS plumbing was correct from
//        v0.31.0a; only the UI gate was missing).
//        v26/v27/v28 stay byte-identical (every change is gated
//        on the v29 P04 cards specifically — they're
//        formatVersions: ["v29"] only). v29 pieces using P04
//        cards in pre-v10 caches MUST re-render to pick up the
//        new bucket attribute + the new font-size factors.
//   v11 — v0.31.0h, P12 Solution Card cookbook patterns. Two new
//        v29 cookbook cards land in cssAnimationLibrary.ts —
//        `solution-price` (entry-point CTA, infinite gold shimmer
//        sweep on hero) and `solution-date` (event countdown /
//        muhurat anchor, stampSlam entrance on hero). Both bind
//        to composition: "solo" + formatVersions: ["v29"], share
//        a P12_SHARED_CSS block (`.sol` full-frame container, tag
//        eyebrow, hero base typography, sub-line, status-palette
//        ancestor selectors, content-aware bucket rules), and
//        differ only in hero motion (price = ::after shimmer via
//        new inline @keyframes v29-shimmer; date = stampSlam
//        pre-state animating via the existing shared keyframe).
//        Status palette wires via scene-root data-status-mood
//        (same pattern as P01 / P11). Content-aware sizing via
//        data-text-length on .sol bucketed off `hero` (shared
//        thresholds: ≤6 short, ≥15 long). New keyframe
//        v29-shimmer is declared inline in the price variant's
//        CSS (not baseStyles.ts) — price-only, shared placement
//        would mean date cards carry an unused keyframe.
//        SceneTweakPanel.tsx's SIZE_AWARE_CARDS and STATUS_MOOD_
//        AWARE_CARDS both gain the two new ids — solo composition
//        means both pickers map 1:1 to the visible card without
//        per-pane mismatch. v26/v27/v28 stay byte-identical
//        (every change is v29-gated; new cards are not registered
//        as supporting v26/v27/v28). v29 fixtures NOT using P12
//        stay byte-identical too (cards are on-demand: their CSS
//        only inlines when a piece's scenes reference the card
//        id). v29 pieces using P12 in pre-v11 caches MUST
//        re-render — but no current fixtures use P12, so no
//        expected-shasum updates land in this phase. Defensive
//        marker bump: keeps the cache fresh as cookbook patterns
//        accumulate.
//   v12 — v0.31.0i, P10 Chart Reveal cookbook patterns. Two new
//        v29 cookbook cards land in cssAnimationLibrary.ts —
//        `chart-line` (time-series trend, polyline draws via
//        v29-draw, dots stagger in, leader gets a stamped value
//        badge) and `chart-bar` (categorical compare, rects
//        reveal from baseline-up via the NEW v29-barReveal verb,
//        leader bar accent-coloured). Both bind to composition:
//        "solo" + formatVersions: ["v29"]. Share a P10_SHARED_CSS
//        block (`.crt` full-frame container, eyebrow / title /
//        sub typography, status-palette ancestor selectors,
//        content-aware title bucket rules, SVG host + axis
//        layout-anchor styles). Differ in (a) the SVG geometry
//        emitted by the render fn (polyline + dots + badge vs
//        rects + value labels), (b) the motion verb driving the
//        data (v29-draw vs v29-barReveal), (c) leader emphasis
//        (stamped value badge vs accent-colour fill + larger
//        value label). Status palette wires via scene-root
//        data-status-mood + per-card [data-anim-id] ancestor
//        selectors that paint SVG stroke / fill. Content-aware
//        sizing via data-text-length on `.crt` bucketed off the
//        `title` (not the data). NEW motion verb v29-barReveal
//        added to baseStyles.ts (clip-path-based reveal from
//        bottom-to-top; cookbook's 9th verb). NEW formatNum
//        helper in cssAnimationLibrary.ts (Indian numbering
//        en-IN: 53600 → "53,600"; integer pass-through under
//        1000; one-decimal for non-integers). SceneTweakPanel
//        SIZE_AWARE_CARDS and STATUS_MOOD_AWARE_CARDS both gain
//        the two new ids (solo composition, scene-wide pickers
//        map 1:1). v26/v27/v28 stay byte-identical (every change
//        is v29-gated; the new v29-barReveal keyframe lives in
//        the v29-only block of baseStyles.ts — pre-v29 cascades
//        never see it). v29 fixtures NOT using P10 stay byte-
//        identical (cards are on-demand; barReveal keyframe only
//        emits when a P10 scene references it, but the keyframe
//        text itself is unconditional in v29 baseStyles — adding
//        it widens v29 baseStyles output by ~70 bytes which DOES
//        invalidate all v29 caches). Defensive marker bump
//        captures both the baseStyles widening and the new
//        on-demand card CSS.
//   v13 — v0.31.0j, P08 Quote Card cookbook patterns. Two new v29
//        cookbook cards land in cssAnimationLibrary.ts —
//        `quote-self` (creator's personal verdict, circular
//        portrait, v29-fadeUp throughout, gold accents) and
//        `quote-authority` (institutional citation, rounded-square
//        seal, v29-paperDrop on seal + v29-stampSlam on
//        attribution, institutional palette). Both bind to
//        composition: "solo" + formatVersions: ["v29"]. Share a
//        P08_SHARED_CSS block (`.qte` full-frame container, italic
//        Fraunces quote typography with curly-quote pseudos,
//        attribution layout, status-palette ancestor selectors,
//        content-aware quote-text bucket rules). Differ in
//        (a) portrait shape (circle for self, rounded-square for
//        authority), (b) entry motion identity (warm fadeUp vs
//        weighty paperDrop + stampSlam), (c) initials-fallback
//        styling (gold/circular 5.5cqw vs bone/square 3.5cqw).
//        NEW deriveInitials helper in cssAnimationLibrary.ts
//        (2-char person initials for self, up-to-4-char institution
//        abbreviation for authority; empty input → em-dash). NO
//        new motion verbs — reuses v29-fadeUp + v29-paperDrop +
//        v29-stampSlam from the existing 9-verb cookbook
//        inventory. SceneTweakPanel SIZE_AWARE_CARDS and
//        STATUS_MOOD_AWARE_CARDS both gain the two new ids
//        (solo composition, scene-wide pickers map 1:1). FIRST
//        cookbook card to embed an inline image URL prop
//        (portraitUrl / sealUrl) with deriveInitials fallback
//        when empty — earlier cookbook cards (P01/P02/P04/P10/
//        P11/P12) are content-only. v26/v27/v28 stay byte-
//        identical (every change is v29-gated; no baseStyles
//        widening this phase — all motion verbs were already
//        declared). v29 fixtures NOT using P08 stay byte-
//        identical too (cards are on-demand). MILESTONE: Myth-
//        bust (T5) becomes the FIRST fully spine-complete
//        cookbook reel template — P01 ✓ + P02 ✓ + P08 ✓ + P10 ✓ +
//        P11 ✓ all land. Defensive marker bump captures the new
//        on-demand P08 card CSS.
//   v14 — v0.31.0k. P07 cookbook bill / doc drop patterns ship
//        (bill_drop + doc_drop). Two new cookbook cards:
//        BILL_DROP (itemized cost evidence on aged-paper card;
//        title + up to 4 row pairs + total + optional verdict
//        stamp; paperDrop entrance; row stagger; status mood
//        wires stamp colour); DOC_DROP (newspaper-style citation
//        on aged-paper card; Fraunces headline + Manrope prose
//        paragraph with ONE phrase highlighted via `**markdown-
//        light**` inline syntax + byline/date footer; paperDrop
//        entrance; status mood wires inline `<mark>` highlight
//        gradient). New module-private helper renderMarkedProse
//        (escape-then-regex order — `esc()` first defends against
//        XSS, then `/\*\*([^*]+)\*\*/g` substitutes `<mark>`
//        around already-escaped phrase content). NO new motion
//        verbs — reuses v29-paperDrop + v29-fadeUp + v29-stampSlam
//        from the existing 9-verb cookbook inventory; the
//        cubic-bezier(0.2,1.4,0.5,1) curve for paperDrop is
//        already in V28_ALLOWED_BEZIERS (registered for
//        quote-authority in v0.31.0j). SceneTweakPanel
//        SIZE_AWARE_CARDS and STATUS_MOOD_AWARE_CARDS both gain
//        the two new ids (solo composition, scene-wide pickers
//        map 1:1). v26/v27/v28 stay byte-identical (every change
//        is v29-gated; no baseStyles widening). v29 fixtures NOT
//        using P07 stay byte-identical too (cards are on-demand).
//        MILESTONE: Gyan (T1) becomes the THIRD fully spine-
//        complete cookbook reel template — P01 ✓ + P02 ✓ + P07 ✓ +
//        P12 ✓ all land — joining Comparison (T4, since v0.31.0a)
//        and Myth-bust (T5, since v0.31.0j) in spine-complete
//        status. Defensive marker bump captures the new
//        on-demand P07 card CSS.
//   v15 — v0.31.0l. P05 cookbook Z-stack patterns ship
//        (zstack_picks + zstack_calendar). Two new v29 cookbook
//        cards stack three sub-cards with depth offset; leader
//        is the LAST entry in the array (top of visual stack)
//        with a gold accent ring + 1.2s post-entry pulse. Both
//        reveal via v29-barReveal with 150ms stagger (bottom card
//        at 0.3s, top at 0.6s). NO new motion verbs — barReveal
//        was already declared in v0.31.0i. Defensive marker bump
//        captures the new on-demand P05 card CSS. Festival (T3)
//        reaches 4/5 spine-complete with this phase (only P03
//        remained; P03 ships in v16 below). Note: this entry
//        was added retroactively in v0.31.0m — the v0.31.0l
//        landing bumped RENDERER_VERSION to 15 without an
//        accompanying history block entry.
//   v16 — v0.31.0m. P03 PIP Speaker contextual variants ship
//        (pip_master_news + pip_master_festival +
//        pip_master_lifestyle). Three thin templates wrap the
//        existing v0.29.0q pip_master_assetimage pattern, each
//        seeding a distinct `pipContext` literal on the secondary
//        VisualSource. Renderer emits a new `data-pip-context`
//        attribute on the .pane-secondary wrapper (gated to
//        pip_* compositions, secondary slot, and one of the
//        three valid literal values — defensive guard against
//        future schema drift). baseStyles.ts widens with three
//        contextual-treatment CSS blocks targeting the new
//        attribute — news (sepia desat + CSS-grain mix-blend
//        overlay + ink border + slight rotation; new
//        context-specific pip-secondary-in-news keyframe that
//        preserves rotation through entrance), festival (warm
//        saturation + gold border with clip-path triangle
//        corner accents + inner glow), lifestyle (clean bone
//        border + soft deeper-throw drop shadow). NO new cards
//        in cssAnimationLibrary.ts — P03 is CSS-only on the
//        existing PIP composition, not new card defs. NO new
//        motion verbs — the entrance keyframe is the same
//        cubic-bezier as the v0.25.2 base, just preserving
//        rotation in the final state for the news variant
//        only. NO inline-editor changes — variant choice ==
//        template choice (one source of truth; no new editor
//        surface). v26/v27/v28 stay byte-identical (the new
//        attribute only emits when pipContext is set + the
//        composition is pip_*; pre-0m pieces have no pipContext
//        so emit no attribute; the new CSS rules only fire when
//        the attribute is present). v29 fixtures NOT using the
//        three new templates stay byte-identical too — the
//        existing pip_master_assetimage template is unchanged
//        and emits no pipContext. Adding baseStyles widening
//        DOES change v29 baseStyles output (~3KB added for the
//        three context rule blocks + 1 keyframe), so the
//        marker bump invalidates v29 caches forcing pickup of
//        the new on-demand contextual CSS. MILESTONE: News (T2)
//        AND Festival (T3) BOTH become FULLY SPINE-COMPLETE
//        COOKBOOK REEL TEMPLATES with this phase — News fills
//        P02 ✓ + P03 ✓ + P08 ✓ + P10 ✓ + P11 ✓; Festival fills
//        P01 ✓ + P03 ✓ + P05 ✓ + P11 ✓ + P12 ✓. Largest single-
//        phase spine-completion milestone in the cookbook arc —
//        two reel templates spine-complete simultaneously.
//        FOUR of FIVE cookbook reel templates are now spine-
//        complete (Comparison since v0.31.0a, Myth-bust since
//        v0.31.0j, Gyan since v0.31.0k, News + Festival since
//        v0.31.0m); only the no-spine catalogue patterns P09 +
//        P06 remain before the reel-template blueprints payoff
//        phase.
//   v17 — v0.31.0n. P09 cookbook timeline patterns ship
//        (timeline_years + timeline_process). Two new v29 cookbook
//        cards render a wide-but-short horizontal timeline
//        (viewBox 100x30) with 3 hardcoded dots at x=18/50/82
//        connected by a line that draws itself left-to-right via
//        v29-draw at 0.8s for 1s. Years variant — small filled
//        gold dots, large Anton year labels above, small Fraunces
//        italic captions below (use for "history of [X]" beats).
//        Process variant — larger ring dots (gold stroke + ink
//        fill), Anton step names above, Manrope descriptions
//        below, small triangle arrow polygons at midpoints
//        between dots (x=34, 66) cuing left-to-right directional
//        flow (use for "deposit → make → deliver" beats). Shared
//        P09_SHARED_CSS block declares the card chrome (full-frame
//        container, eyebrow + title + sub typography, SVG host
//        element), the v29-draw line entrance, the dot+label
//        staggered fade-up cascade (1.6-2.2s window), content-
//        aware title bucket rules, and status-palette ancestor
//        selectors that paint the line stroke, dot fill (years)
//        or ring stroke (process), top labels, and (process only)
//        arrows per scene mood. NO new motion verb — reuses
//        v29-draw (introduced v0.31.0i for P10) and v29-fadeUp
//        (universal); the 9-verb inventory holds. NO spine-
//        completion stakes — P09 has NO ★ in the cookbook
//        decision matrix; it earns its slot via catalogue
//        coverage (the natural fit for chronological / sequential
//        beats — 3 dates, 3 steps, 3 milestones). v26/v27/v28
//        stay byte-identical (cards are v29-gated; no baseStyles
//        widening). v29 fixtures NOT using P09 stay byte-identical
//        too (cards are on-demand; the new CSS only emits when a
//        timeline scene is present). Defensive marker bump
//        captures the new on-demand P09 card CSS. Post-0n only
//        P06 phone-mockup-full remains before the v0.31.0p reel-
//        template blueprints payoff phase.
//   v18 — v0.31.0o. 🎯 P06 cookbook phone-mockup patterns ship
//        (phone_app + phone_chat) — CATALOGUE COMPLETE. Two new
//        v29 cookbook cards render a full-frame portrait phone
//        (iPhone silhouette: aspect 9/19.5, ink frame with notch
//        + home indicator pseudos, bone screen inside, status
//        bar at top). App variant — generic app-screen mockup
//        with Manrope eyebrow + Anton title + 3-4 content rows
//        (icon tile + label + value layout) + optional gold CTA
//        button at the bottom (use for product-demo / dashboard
//        / app-feature beats — app dashboard demos, the
//        product-demo use case that turns any app feature
//        into a reel-ready visual without screen-recording
//        overhead). Chat variant — WhatsApp-style chat mockup
//        with contact header (small circular avatar derived from
//        the first letter of the contact name via
//        deriveInitials(name, 1) + Manrope contact name) + 3-5
//        alternating chat bubbles (sender = `me` right-aligned
//        gold or `them` left-aligned grey, with asymmetric
//        border-bottom-Xradius "tail corner" pointing back at
//        the sender's side) + per-message timestamps inside
//        each bubble (use for screenshot-style citation beats —
//        "the customer said" / "the scammer said" / "WhatsApp
//        screenshot of the announcement"). Shared P06_SHARED_CSS
//        block declares the phone-wrap flexbox-centering wrapper
//        (clean centering without fighting paperDrop's
//        keyframe transforms — same precedent P07 bill-drop
//        uses), the phone frame chrome (ink background, notch +
//        home indicator pseudos, bone screen with border-radius
//        concentric with the frame's), the status bar with
//        9:41 time + ••• icons, the content container, content-
//        aware title bucket rules driving the phone-title font
//        size, and the v29-paperDrop entrance on the .phone
//        element at 0.3s for 0.7s with overshoot bounce
//        cubic-bezier(0.2, 1.4, 0.5, 1). Per-variant CSS handles
//        screen-content typography + layout + status-palette
//        ancestor selectors for the accent element (app CTA
//        background / chat me-bubble background). Frame stays
//        ink regardless of mood — the phone is the phone; only
//        the accent inside the screen signals the beat. App rows
//        stagger via v29-fadeUp at 1.0/1.1/1.2/1.3s (100ms gap);
//        chat messages stagger at 1.0/1.15/1.3/1.45/1.6s (150ms
//        gap — longer because chat reads sequentially like a
//        real conversation); app CTA at 1.5s (single fade-in).
//        NO new motion verb — reuses v29-paperDrop (P07's anchor)
//        and v29-fadeUp (universal); the 9-verb inventory holds.
//        NO spine-completion stakes — P06 has NO ★ in cookbook
//        decision matrix; it earns its slot via catalogue
//        coverage AND the product-demo use case. Distinct
//        from anchored_miniphone (v0.28.0b corner overlay) —
//        different cookbook pattern (P06 is "phone is the
//        story"; anchored_miniphone is in the anchored-overlay
//        family); the two coexist in the catalogue. v26/v27/v28
//        stay byte-identical (cards are v29-gated; no baseStyles
//        widening). v29 fixtures NOT using P06 stay byte-identical
//        too (cards are on-demand; the new CSS only emits when
//        a phone scene is present). Defensive marker bump
//        captures the new on-demand P06 card CSS. 🎯 CATALOGUE
//        COMPLETE — all 12 cookbook patterns delivered (23
//        templates across 12 patterns); only v0.31.0p (reel-
//        template blueprints + AI recommend-by-content-type
//        routing) remains.
//   v19 — v0.38-phase-3, per-scene transition attributes
//        (data-transition-type, data-transition-ms, data-fade-ms
//        now driven by outTransition field); fade-overlay element
//        added to stage HTML. Hard cut is the new default for v27+
//        scenes with null/undefined outTransition. v26 output stays
//        byte-identical. 🎭 PHASE-3 TRANSITIONS
export const RENDERER_VERSION = 19;
const RENDERER_VERSION_MARKER = `<!--rcrenderer:v${RENDERER_VERSION}-->`;

/**
 * Returns true iff the given assembled HTML contains a renderer
 * marker at the current RENDERER_VERSION. Used by AssembleStep's
 * auto-rebuild effect to invalidate caches that predate a renderer
 * / baseStyles / animation-CSS change.
 *
 * Tolerant of `null` / `undefined` / non-string inputs so callers
 * can pass `piece.assembledReel?.html` directly.
 */
export function hasCurrentRendererMarker(
  html: string | null | undefined,
): boolean {
  return typeof html === "string" && html.includes(RENDERER_VERSION_MARKER);
}


export function renderPieceHtml(
  piece: ContentPiece,
  context: RenderContext,
): string {
  const scenes = piece.storyboard?.scenes ?? [];
  const masterUrl = context.masterVideoUrl ?? "./footage.mp4";

  // v0.25.3 — caption track flows into RenderContext so renderSceneHtml's
  // smart-fallback path can derive stamp text from the matching scene's
  // first emphasised word. Spread-augmented (don't mutate the caller's
  // context object).
  // v0.27.0 — renderer format version flows the same way. Pieces stamped
  // "v27" get the redesigned card visuals via `.scene[data-fv="v27"]`
  // CSS scoping; pieces without the field (or with "v26") stay on the
  // legacy v0.26 visuals. Caller-supplied context.rendererFormatVersion
  // wins when set (lets the lab / fixtures pin a specific version).
  const ctxWithCaptions: RenderContext = {
    ...context,
    captionTrack: context.captionTrack ?? piece.captionTrack,
    rendererFormatVersion:
      context.rendererFormatVersion ?? piece.rendererFormatVersion ?? "v26",
  };

  // Collect CSS for every animation actually used in this piece, so
  // the <style> block stays slim. Dedup by id.
  //
  // v0.23 (Phase 11) — resolveCssAnimationId is used so panes whose
  // cssAnimationId was missing/unknown contribute their resolved
  // fallback ("caption-card-bg") to the collected CSS set. Without
  // this, a defensively-rendered fallback pane would be missing the
  // very stylesheet that scopes its visual treatment.
  //
  // v0.25.3 — additionally consult resolvePipOverlaySecondary on each
  // scene's secondary so synthesised stamp-reveal animations (the
  // smart-fallback path for PIP/overlay panes with empty
  // css_animation kind) are included in the inlined CSS. Without this
  // step the stamp would render as a bare element with no styling.
  const usedAnimIds = new Set<string>();
  for (const scene of scenes) {
    const composition: Composition = scene.composition ?? "solo";
    const synthesised = resolvePipOverlaySecondary(
      scene.secondary,
      composition,
      scene,
      ctxWithCaptions.captionTrack,
    );
    const effectiveSecondary =
      synthesised === undefined
        ? scene.secondary
        : synthesised === null
          ? undefined
          : synthesised;
    for (const vs of [scene.primary, effectiveSecondary, scene.tertiary]) {
      const id = resolveCssAnimationId(vs);
      if (id) usedAnimIds.add(id);
    }
  }
  // v0.32 Phase A1 — uses getCssAnimation() rather than direct map
  // access so AI animations (registered via aiAnimationsRegistry) are
  // inlined into the stage HTML's <style> block alongside built-ins.
  // This is THE line that makes the export-worker path work for AI
  // animations without any worker changes — the worker reads stageHtml
  // and doesn't care where each CSS rule came from.
  const animCss = Array.from(usedAnimIds)
    .map((id) => getCssAnimation(id)?.css ?? "")
    .filter(Boolean)
    .join("\n");

  const baseHead = buildBaseStyles({
    style: ctxWithCaptions.style,
    theme: ctxWithCaptions.theme,
    displayFontId: ctxWithCaptions.displayFontId,
    bodyFontId: ctxWithCaptions.bodyFontId,
    framing: ctxWithCaptions.framing,
  } satisfies BuildBaseStylesOpts);

  const sceneMarkup = scenes
    .map((s, i) => renderSceneHtml(s, ctxWithCaptions, i, scenes[i + 1]))
    .join("\n");

  // HUD progress dots — one per scene. Player JS drives --fill.
  const dots = scenes.map(() => `<div class="dot"></div>`).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
${RENDERER_VERSION_MARKER}
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>Reel</title>
${baseHead}
<style>
${animCss}
</style>
</head>
<body>
<div class="stage">
  <video id="master" muted playsinline preload="auto" src="${esc(masterUrl)}"></video>
  <div id="fade-overlay" style="position:absolute;inset:0;background:#000;opacity:0;pointer-events:none;z-index:50;transition:none"></div>
  ${sceneMarkup}
  <div class="hud">
    <div class="progress-dots">${dots}</div>
    <span class="scene-counter">1 / ${scenes.length || 1}</span>
    <span id="timer">0:00 / 0:00</span>
  </div>
  <div class="controls">
    <button id="playBtn">Play / Pause</button>
    <button id="restartBtn">Restart</button>
  </div>
  <div id="progressFill"></div>
</div>
<script>/* canonical player script is baked in by bakePlayerScript */</script>
</body>
</html>`;
}

/**
 * Convenience: build a RenderContext that uses purely deterministic
 * relative paths (no blob URLs). Used by AssembleStep when producing
 * the storage-form HTML — preview-time resolution is layered on
 * later by blobUrlForReel.
 */
export function makeStoragePathContext(
  args: Omit<RenderContext, "assetUrls" | "masterVideoUrl"> & {
    /** Override the default ./footage.mp4 path if needed. */
    masterPath?: string;
  },
): RenderContext {
  return {
    assetUrls: {},
    masterVideoUrl: args.masterPath ?? "./footage.mp4",
    style: args.style,
    theme: args.theme,
    displayFontId: args.displayFontId,
    bodyFontId: args.bodyFontId,
    framing: args.framing,
  };
}
