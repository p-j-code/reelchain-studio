// v0.26 — CSS Animation Library (Phase 1: look axis).
//
// Eight named, parametric CSS-only "cards." Each entry is a
// `(props) => string` function returning the HTML fragment for a
// `<div class="pane">` interior, plus a CSS string scoped via
// `[data-anim-id="…"]` so multiple animations can coexist on one
// page without colliding.
//
// Every card uses the brand CSS variables (`--ink`, `--bone`,
// `--gold`, `--paper`) declared by buildBaseStyles — never raw hex
// — so theme switching and design-token changes propagate without
// touching this file.
//
// Every card's @keyframes total ≤ 1.2s and holds steady after entry.
// No infinite loops or blinking — readability over flair.
//
// ── v0.26 Phase 1: the look axis ──
//
// Each card now declares a `supportedLooks` array. The renderer puts
// the resolved look on the pane wrapper as `data-look="…"`, scoped
// under the card's `[data-anim-id]`. Look CSS lives at the bottom of
// each card's `css` block, after the editorial defaults. Look
// variants change ONLY palette / texture / accent intensity — never
// structure. Same HTML, different paint. Five looks across the eight
// cards (per-card subset):
//
//   - editorial   — current default. Bone bg, gold accent, restrained.
//                   Universal — every card supports this.
//   - poster      — gold bg, ink type, oversized impact. Reads loud.
//   - mono-card   — paper bg, mono type, dotted dividers. Receipt vibe
//                   currently locked inside bill-card; now any card
//                   that supports it gets the same treatment.
//   - dark-frame  — ink bg, bone type, gold accent. Negative of
//                   editorial. Good for "alarm" beats.
//   - soft-grain  — bone with a tiny inline SVG turbulence grain.
//                   Premium / luxury read.
//
// Per-card supported-look matrix (also exposed via supportedLooks):
//
//   numbered-list       editorial poster mono-card dark-frame soft-grain  (5)
//   comparison-chips    editorial poster                       dark-frame  (3)
//   bill-card           editorial                              dark-frame soft-grain  (3)
//   solution-card       editorial poster                       dark-frame  (3)
//   alert-banner        editorial                              dark-frame              (2)
//   stamp-reveal        editorial poster                       dark-frame  (3)
//   caption-card-bg     editorial poster                       dark-frame soft-grain  (4)
//   letterbox-text-bg   editorial                                                     (1)
//
// bill-card's editorial look IS the receipt mono-card aesthetic —
// adding a separate "mono-card" look would be redundant. The card
// instead exposes editorial + dark-frame + soft-grain.

import type { CssAnimationDef } from "./renderTypes.js";
// v0.29.0j — Composition imported so the CSS_ANIMATION_OPTIONS option
// type below can carry the new `recommendedCompositions` field with
// the same type the def-side field uses (no string drift between
// def and option shapes).
import type { Composition } from "../types.js";
// v0.32 Phase A1 — consult the AI animations registry for any id
// beginning with "ai_". The registry is module-mutable state owned
// by the web app's zustand store; the renderer (and this file) read
// from it but never write. See aiAnimationsRegistry.ts for the
// rationale on why this is the only mutable cell in @reelchain/shared.
import { getAiAnimation } from "./aiAnimationsRegistry.js";

// ── Helpers ────────────────────────────────────────────────────────

/** HTML-escape a string. The animations interpolate user-supplied
 *  text (list items, headlines, problem/solution copy) — never trust
 *  it raw, even though the surrounding renderer is also under our
 *  control. Defence in depth, very cheap. */
function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Coerce to string array; clamp length 1..max. */
function asItemsArray(input: unknown, max = 5): string[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((x) => (typeof x === "string" ? x : ""))
    .filter((s) => s.length > 0)
    .slice(0, max);
}

/**
 * v0.31.0i — Number formatter for chart value badges and bar
 * labels. Used by the P10 Chart Reveal cookbook (CHART_LINE leader
 * badge, CHART_BAR per-bar value labels).
 *
 * Rules:
 *   - Magnitude ≥ 1000 → Indian numbering ("53,600", "1,33,000",
 *     "12,34,567"). The lakh/crore digit grouping is part of the
 *     audience's number-reading muscle memory; en-US grouping
 *     ("133,000") reads as foreign on a jewellery-creator's reel.
 *   - Integer < 1000 → bare integer ("12", "999"). No thousands
 *     separator needed at this scale, and forcing one ("0,012")
 *     would be wrong.
 *   - Non-integer → one decimal ("1.5", "12.7"). Stops uncontrolled
 *     float precision noise ("12.499999998") from leaking into the
 *     rendered SVG when the renderer receives an unrounded number.
 *
 * Negatives: pass through unchanged via Math.abs() check (we only
 * gate Indian numbering on magnitude). "-1234" → "-1,234".
 *
 * Locale literal "en-IN" is critical — do NOT use "en-US" here.
 * en-IN: 1,00,000  vs  en-US: 100,000.
 */
function formatNum(n: number): string {
  if (!Number.isFinite(n)) return "";
  if (Math.abs(n) >= 1000) {
    return Math.round(n).toLocaleString("en-IN");
  }
  if (Number.isInteger(n)) {
    return String(n);
  }
  return n.toFixed(1);
}

/**
 * v0.31.0j — Derive a 2-4 character abbreviation from an attribution
 * name for the P08 Quote Card's portrait/seal fallback. Used when
 * the user/planner hasn't supplied a `portraitUrl` / `sealUrl` for
 * the QUOTE_SELF / QUOTE_AUTHORITY cards — the render fn substitutes
 * the bare initials into the slot in place of an `<img>`.
 *
 * Behavioural shape:
 *   - Two-word names (or more) with the default `maxChars: 2`
 *     produce first-initial + last-initial: "Aman Verma" → "AV",
 *     "Reserve Bank" → "RB". This matches social-media-style
 *     person-initials avatars the audience already reads as
 *     "person".
 *   - Single-word names or any call with `maxChars !== 2` fall
 *     through to a slice of the first N chars uppercased: "RBI"
 *     with maxChars=4 → "RBI" (only 3 chars; slice doesn't extend),
 *     "Securities and Exchange Board" with maxChars=4 → "SECU",
 *     "Sebi" with maxChars=2 → "SE" (only 1 word, fall through).
 *   - Empty / whitespace-only input returns "—" (em-dash placeholder
 *     so the slot is never visually empty even at the degenerate
 *     edge — the card renders a recognizable filler in place of
 *     attribution noise).
 *
 * `maxChars` is the call-site discriminator between the two variants:
 *   - QUOTE_SELF passes `maxChars: 2` (personal initials shape).
 *   - QUOTE_AUTHORITY passes `maxChars: 4` (institution abbreviation
 *     shape — "SEBI", "BIS", "BSE" tend to be 3-4 chars).
 *
 * The helper is module-private (not exported) — it's only invoked
 * inside QUOTE_SELF.render and QUOTE_AUTHORITY.render. Tests verify
 * behaviour by inspecting rendered HTML, mirroring the pattern
 * `formatNum` uses (private helper, behaviour-checked via render
 * output that contains the formatted output).
 */
function deriveInitials(name: string, maxChars: number = 2): string {
  if (!name) return "—";
  const trimmed = name.trim();
  if (!trimmed) return "—";
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && maxChars === 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return trimmed.slice(0, maxChars).toUpperCase();
}

/**
 * v0.31.0k — Render a prose string with markdown-light `**phrase**`
 * syntax converted to `<mark>phrase</mark>` for inline gold-highlight
 * emphasis. Used by P07 doc-drop and (potentially) future cookbook
 * cards that need inline emphasis within paragraph text.
 *
 * Escape-then-regex ordering matters: `esc()` runs FIRST so any HTML-
 * special chars in the user's text are entity-encoded into safe
 * representations (`&lt;script&gt;` not `<script>`). THEN the regex
 * matches literal `**...**` patterns in the already-escaped output.
 * Since `*` is not an HTML-special char, `esc()` passes it through
 * unchanged — the regex sees `**` and substitutes `<mark>` tags
 * around the (already-escaped) inner content. Result: user-supplied
 * `<img src=x onerror=alert(1)>` with `**bold**` somewhere produces
 * the literal escaped string `&lt;img src=x onerror=alert(1)&gt;`
 * plus `<mark>bold</mark>` — no XSS surface, mark wrapping intact.
 *
 * Multiple highlights per paragraph are technically supported by the
 * regex (it's global), but the cookbook rule is ONE phrase per
 * doc-drop. The planner prompt encodes this as a "Don't" rule; the
 * renderer doesn't enforce. If a user types `**first** and **second**`,
 * both will render as `<mark>` — that's a usage decision, not a
 * safety issue.
 *
 * Module-private (not exported) — only invoked inside DOC_DROP.render.
 * Tests verify behaviour by inspecting rendered HTML, mirroring the
 * private-helper-via-render-output pattern that `formatNum` and
 * `deriveInitials` follow.
 */
function renderMarkedProse(text: string): string {
  const escaped = esc(text);
  return escaped.replace(/\*\*([^*]+)\*\*/g, "<mark>$1</mark>");
}

/**
 * v0.31.0l — Render a numeric 1-5 rating as Unicode star glyphs split
 * into `<span class="filled">…</span><span class="empty">…</span>`
 * pairs so the CSS can colour filled and empty stars independently
 * (P05 picks variant: filled = gold-glow on the leader card, empty =
 * muted bone; status-mood ancestor selectors override filled to alert
 * red or success green on the front card).
 *
 * Clamping: rating is floored to [0, 5] after rounding fractional
 * values to the nearest integer. Half-star glyph U+2BE8 exists but
 * renders inconsistently across the rasterization paths (Puppeteer
 * + canvas-fallback both subtitute different fallback glyphs from
 * the Fraunces / Manrope / Anton stack — the half-star never lands
 * on a font that carries it). Integer-only is the safer contract;
 * a future variant can switch to inline SVG stars if half-precision
 * is genuinely needed.
 *
 * The Unicode glyphs `★` (U+2605, BLACK STAR) and `☆` (U+2606, WHITE
 * STAR) render reliably in every font in the stack. Verified across
 * Fraunces / Manrope / Anton, the editor preview path, the v29
 * iframe export path, and the canvas-fallback path — all four paint
 * the same glyphs at the requested colour.
 *
 * Module-private (not exported) — only invoked inside ZSTACK_PICKS.
 * render. Tests verify via inspecting render output, mirroring the
 * pattern `formatNum` / `deriveInitials` / `renderMarkedProse` use.
 */
function renderStarRating(rating: number): string {
  const clamped = Math.max(0, Math.min(5, Math.round(rating)));
  const filled = "\u2605".repeat(clamped);
  const empty = "\u2606".repeat(5 - clamped);
  return `<span class="filled">${filled}</span><span class="empty">${empty}</span>`;
}

/**
 * v0.29.0d — Bucket the length of a text prop into short / medium /
 * long for content-aware sizing.
 *
 * Cards that want length-responsive typography call this in their
 * `render(props)` and emit `data-text-length="${bucket}"` on their
 * root element. CSS rules
 * `[data-anim-id="..."][data-text-length="short"]` (or descendant
 * selectors from the scene root) apply the per-bucket font-size
 * override.
 *
 * Boundaries chosen for typical jewelry-reel content:
 *   - short  (≤6 chars):  "WIN" / "₹100" / "BAN"
 *   - medium (7–14 chars): "₹13,400" / "CERTIFIED" / "DON'T BUY"
 *   - long   (≥15 chars): "₹13,400 / GRAM" / "URGENT — LIMITED 48HR"
 *
 * Empty / missing strings collapse to "medium" so the card still has
 * a sensible default size. Whitespace counts toward length (a 6-char
 * string with a trailing space buckets as medium).
 *
 * The cookbook itself doesn't define content-length buckets; the
 * boundaries here are a Reelchain decision based on the cookbook's
 * example content lengths (P01 stats range 4–12 chars, P11 verdicts
 * range 3–21 chars). Revisit if a future card's content centroid
 * sits outside these boundaries.
 */
export function bucketTextLength(
  text: string | undefined | null,
): "short" | "medium" | "long" {
  if (!text) return "medium";
  const len = text.length;
  if (len <= 6) return "short";
  if (len >= 15) return "long";
  return "medium";
}

// ── v0.28.0d — Content-length sizing classes ──────────────────────
//
// Anchored cards convert from absolute px to cqw (container-query
// units) so they scale with canvas width. cqw handles RESOLUTION
// responsiveness — a 14cqw card is ~151px on a 1080 export and
// ~53px on a 380 preview, both proportionate to their contexts.
//
// What cqw does NOT handle: CONTENT-LENGTH variation. A statbadge
// with `num: '8%'` looks lonely in a circle calibrated for
// `num: '₹13,400'`; a statbadge with `num: '₹13,40,000'` overflows
// the same circle. The cqw value is fixed regardless of content.
//
// Solution: emit one of three modifier classes ('tight' / 'normal'
// / 'roomy') on each card based on the rendered string length. The
// CSS for each card includes corresponding modifier rules that
// scale text down 15% (tight), match defaults (normal), or scale
// text up 15% (roomy) — without changing the card's outer width.
//
// The renderer always emits exactly one class. Default is 'normal'
// when the measurement function isn't sure or doesn't have a rule
// for the card.
//
// Note: v0.28.0d shipped measurement heuristics for statbadge /
// sticker / scroll only; the remaining 5 anchored cards (infocard,
// polaroid, miniphone, coinstack, stamp) had measurement plumbed
// but the switch returned 'normal' unconditionally. v0.29.0i
// activated heuristics for those 5, plus the 2 P02 bottom-panel
// cards (math, bullets) — making all 10 size-aware cards uniformly
// content-aware. The .tight / .roomy modifier rules in each card's
// CSS are now all live; v0.28.0d's "inert until v0.29 surfaces
// concrete content-length problems" caveat is closed out.

export type AnchoredCardId =
  | "anchored_statbadge"
  | "anchored_sticker"
  | "anchored_stamp"
  | "anchored_infocard"
  | "anchored_polaroid"
  | "anchored_miniphone"
  | "anchored_coinstack"
  | "anchored_scroll";

/**
 * v0.29.0i — Density-aware card id. Wider than AnchoredCardId because
 * the 2 P02 bottom-panel cards (split_horizontal composition, not
 * anchored_overlay) joined the density-aware set in v0.29.0i: their
 * pnl-row / pnl-bul rows are content-length sensitive in the same way
 * the 8 anchored cards are. AnchoredCardId stays unchanged for
 * backwards compat (StoryboardStep + v28_0eAnchoredEditors smoke
 * import it as-is).
 */
export type DensityAwareCardId =
  | AnchoredCardId
  | "bottom-panel-math"
  | "bottom-panel-bullets";

export type ContentDensityClass = "tight" | "normal" | "roomy";

/**
 * v0.28.0d — Pick a content-length modifier class for an anchored
 * card based on its rendered props. Used by each card's render() to
 * emit one of `tight` / `normal` / `roomy` alongside the variant
 * class on the card root element.
 *
 * For a card without a specific measurement rule, returns 'normal'.
 * Each card's CSS includes `.ovr-CARDNAME.tight` / `.normal` /
 * `.roomy` modifier rules — see the CSS string for each card.
 *
 * v0.29.0i — Switch widened to cover the 5 deferred anchored cards
 * (stamp, infocard, polaroid, miniphone, coinstack) and the 2 P02
 * bottom-panel cards (math, bullets). Cutoffs are first-pass guesses;
 * post-merge visual review may want adjustment per card. Coinstack
 * and bullets measure on count rather than character density because
 * their content axis is "stack count" / "bullet count", not chars.
 */
export function contentDensityClass(
  card: DensityAwareCardId,
  props: Record<string, unknown>,
): ContentDensityClass {
  switch (card) {
    case "anchored_statbadge": {
      // Measure the headline numeric. Single-percent values (~3
      // chars) read lonely if not breathed; 7-digit rupee values
      // overflow at the default font.
      const numLen = String(props.num ?? "").length;
      if (numLen <= 4) return "roomy"; // "8%", "₹13K"
      if (numLen <= 8) return "normal"; // "₹13,400"
      return "tight"; // "₹13,40,000"
    }
    case "anchored_sticker": {
      // Single verdict word. Short words ("FAKE") feel anaemic at
      // the default font; long ones ("REJECTED!") run off the burst.
      const textLen = String(props.text ?? "").length;
      if (textLen <= 3) return "roomy";
      if (textLen <= 6) return "normal";
      return "tight";
    }
    case "anchored_scroll": {
      // The body text drives density. Short bodies (one clause)
      // read better with extra breathing room; long bodies need
      // tighter line-height and slightly smaller type to fit.
      const bodyLen = String(props.body ?? "").length;
      if (bodyLen <= 50) return "roomy";
      if (bodyLen <= 120) return "normal";
      return "tight";
    }
    case "anchored_stamp": {
      // v0.29.0i — stamp text overflows the 18.2cqw box at >8 chars
      // ("REJECTED!"); ≤4 chars reads lonely ("BAN", "FAKE").
      const textLen = String(props.text ?? "").length;
      if (textLen > 8) return "tight";
      if (textLen <= 4) return "roomy";
      return "normal";
    }
    case "anchored_infocard": {
      // v0.29.0i — measure num + numSub combined. The hero number
      // (.ic-num) is what the modifier rules scale; numSub renders
      // inline next to it ("14% p.a.") and contributes to the
      // visual width.
      const numLen = String(props.num ?? "").length;
      const subLen = String(props.numSub ?? "").length;
      const total = numLen + subLen;
      if (total > 24) return "tight";
      if (total <= 12) return "roomy";
      return "normal";
    }
    case "anchored_polaroid": {
      // v0.29.0i — handwritten caption is the only measured field;
      // image is opaque to length analysis.
      const capLen = String(props.caption ?? "").length;
      if (capLen > 28) return "tight";
      if (capLen <= 14) return "roomy";
      return "normal";
    }
    case "anchored_miniphone": {
      // v0.29.0i — measure rate + trend (the prop is named `trend`,
      // not `delta` — the delta arrow renders inline next to the
      // rate). Long combined strings overflow the phone-frame's
      // 13cqw width.
      const rateLen = String(props.rate ?? "").length;
      const trendLen = String(props.trend ?? "").length;
      const total = rateLen + trendLen;
      if (total > 22) return "tight";
      if (total <= 10) return "roomy";
      return "normal";
    }
    case "anchored_coinstack": {
      // v0.29.0i — coin stack height is the content axis. count > 4
      // (fully-stacked 5-coin tower) reads tight; count ≤ 2 leaves
      // breathing room for the label above.
      const rawCount =
        typeof props.count === "number" && Number.isFinite(props.count)
          ? Math.floor(props.count)
          : 5;
      const count = Math.max(1, Math.min(5, rawCount));
      if (count > 4) return "tight";
      if (count <= 2) return "roomy";
      return "normal";
    }
    case "bottom-panel-math": {
      // v0.29.0i — measure the panel title. The title is the hero
      // text and is the most variable / most-likely-to-overflow
      // content in the math variant. Cutoffs reflect the cookbook
      // example titles (e.g. "8 SAAL MEIN<br>4.7X RETURN" = 26
      // chars including markup → normal; longer 2-line titles tip
      // tight).
      const titleLen = String(props.title ?? "").length;
      if (titleLen > 32) return "tight";
      if (titleLen <= 16) return "roomy";
      return "normal";
    }
    case "bottom-panel-bullets": {
      // v0.29.0i — count non-empty bullet props (bullet1/2/3). The
      // renderer caps at 3 today, so > 3 is unreachable but kept for
      // forward-compat in case a future bullets variant grows the
      // slot count. ≤ 2 bullets reads roomy; 3 reads normal.
      let bulletCount = 0;
      for (let i = 1; i <= 3; i++) {
        const b = props[`bullet${i}`];
        if (typeof b === "string" && b.length > 0) bulletCount++;
      }
      if (bulletCount > 3) return "tight";
      if (bulletCount <= 2) return "roomy";
      return "normal";
    }
    default:
      return "normal";
  }
}

// ── v0.28.0e — Schema-driven prop editor registry ────────────────
//
// Each anchored card's editable props are described here once.
// Used by:
//   - StoryboardStep's CssAnimPropsForm (anchored branch) to
//     render the right inputs without hard-coding per-card forms.
//   - Smokes to verify the editor stays in sync with the cards
//     (drift between the schema, the renderer's prop reads, and
//     the parser's validateTemplateInputs is the failure mode).
//
// The required-field flags here MUST mirror parseV27Plan's
// validateTemplateInputs. The smoke cross-checks via the public
// parser surface (sending deliberately-missing-field plans through
// parseV27Plan and asserting it errors).
//
// Notes:
//   - polaroid's `image` field is type "image" — handled specially
//     by PolaroidImageEditor (blob-store integration). All other
//     fields are plain HTML inputs.
//   - chartHeights for infocard is 5 bars; for miniphone is 6
//     (different .nth-child counts in the keyframe rules).
//   - Stamp's tone select has 3 options; coinstack's count select
//     has 5 (the renderer clamps to 1..5).
//   - maxLength is an edit-time clip (the <input> won't accept
//     more), not a parse-time validation. Validation runs at parse,
//     not edit, per v0.28.0e's contract.

export type AnchoredPropFieldType =
  | "text"
  | "textarea"
  | "select"
  | "image"
  | "chartHeights";

export interface AnchoredPropField {
  /** Matches the card's prop key in cssAnimationProps. */
  key: string;
  /** User-facing label shown above the input. */
  label: string;
  /** Drives which input control renders. */
  type: AnchoredPropFieldType;
  /** True iff parseV27Plan's validateTemplateInputs requires it. */
  required: boolean;
  /** <input> placeholder. Optional. */
  placeholder?: string;
  /** Italic small text under the input. Optional. */
  helpText?: string;
  /** For type === "select" — option values + display labels. */
  options?: { value: string; label: string }[];
  /** For type === "chartHeights" — number of bar inputs to render. */
  arrayLength?: number;
  /** For type === "text" / "textarea" — edit-time character cap. */
  maxLength?: number;
}

/**
 * v0.29.0d — Renamed from ANCHORED_CARD_PROP_SCHEMAS. The registry
 * now covers v29 cookbook cards (bigstat-takeover, stamp-verdict)
 * in addition to the 8 anchored_* cards. The "anchored" name was
 * misleading once non-anchored cards joined.
 *
 * The back-compat alias `ANCHORED_CARD_PROP_SCHEMAS` is kept as a
 * named re-export below (same object reference) to avoid breaking
 * any external import. It's marked @deprecated; remove in a future
 * cleanup phase.
 *
 * Adding a new editable card here:
 *   1. Add the literal id to `EditableCardId` below.
 *   2. Add the field array to `CARD_PROP_SCHEMAS` keyed on the id.
 *   3. The card's render() must read the same field keys.
 *   4. Smoke coverage: extend tests/v28_0eAnchoredEditors.smoke.mjs
 *      or the latest cookbook-card smoke (v0.29.0d adds bigstat /
 *      stamp coverage to v29_0dProductionUnlock.smoke.mjs).
 */
export type EditableCardId =
  | AnchoredCardId
  | "bigstat-takeover"
  | "stamp-verdict";

export const CARD_PROP_SCHEMAS: Record<
  EditableCardId,
  AnchoredPropField[]
> = {
  anchored_statbadge: [
    {
      key: "label",
      label: "Label",
      type: "text",
      required: true,
      placeholder: "— RATE —",
      helpText: "All-caps eyebrow text. Em-dashes optional.",
      maxLength: 30,
    },
    {
      key: "num",
      label: "Number",
      type: "text",
      required: true,
      placeholder: "₹13,400",
      helpText: "1–12 chars. The headline.",
      maxLength: 12,
    },
    {
      key: "sub",
      label: "Sub-line",
      type: "text",
      required: false,
      placeholder: "PER GRAM",
      helpText: "Unit or qualifier. Optional.",
      maxLength: 20,
    },
  ],
  anchored_infocard: [
    {
      key: "icon",
      label: "Icon",
      type: "text",
      required: false,
      placeholder: "↑",
      helpText: "Single glyph for the corner badge.",
      maxLength: 2,
    },
    {
      key: "label",
      label: "Label",
      type: "text",
      required: true,
      placeholder: "5YR · CAGR",
      maxLength: 30,
    },
    {
      key: "num",
      label: "Number",
      type: "text",
      required: true,
      placeholder: "14%",
      maxLength: 12,
    },
    {
      key: "numSub",
      label: "Number suffix",
      type: "text",
      required: false,
      placeholder: "p.a.",
      maxLength: 12,
    },
    {
      key: "chartHeights",
      label: "Chart heights",
      type: "chartHeights",
      required: false,
      arrayLength: 5,
      helpText: "5 bars, 0–100 each. Defaults to ascending if empty.",
    },
    {
      key: "cap",
      label: "Caption",
      type: "text",
      required: false,
      placeholder: "Gold beat Nifty 5 saal",
      maxLength: 60,
    },
  ],
  anchored_polaroid: [
    {
      key: "image",
      label: "Photo",
      type: "image",
      required: false,
      helpText: "Upload an image, or leave empty for the placeholder gradient.",
    },
    {
      key: "caption",
      label: "Caption",
      type: "text",
      required: true,
      placeholder: "She walked out smiling.",
      helpText: "Handwritten-style line below the photo.",
      maxLength: 60,
    },
  ],
  anchored_sticker: [
    {
      key: "text",
      label: "Text",
      type: "text",
      required: true,
      placeholder: "FAKE!",
      helpText: "1–10 chars, all-caps. The punchline.",
      maxLength: 10,
    },
    {
      key: "sub",
      label: "Sub-line",
      type: "text",
      required: false,
      placeholder: "HALLMARK NAHI",
      maxLength: 30,
    },
  ],
  anchored_miniphone: [
    {
      key: "appLabel",
      label: "App label",
      type: "text",
      required: true,
      placeholder: "GOLD ETF",
      maxLength: 20,
    },
    {
      key: "rate",
      label: "Rate",
      type: "text",
      required: true,
      placeholder: "₹13,400",
      maxLength: 12,
    },
    {
      key: "trend",
      label: "Trend",
      type: "text",
      required: false,
      placeholder: "↑",
      maxLength: 6,
    },
    {
      key: "chartHeights",
      label: "Chart heights",
      type: "chartHeights",
      required: false,
      arrayLength: 6,
    },
    {
      key: "cta",
      label: "CTA",
      type: "text",
      required: false,
      placeholder: "Invest ₹100",
      maxLength: 20,
    },
  ],
  anchored_coinstack: [
    {
      key: "count",
      label: "Coin count",
      type: "select",
      required: false,
      options: [
        { value: "1", label: "1" },
        { value: "2", label: "2" },
        { value: "3", label: "3" },
        { value: "4", label: "4" },
        { value: "5", label: "5" },
      ],
      helpText: "Number of coins in the stack (1–5).",
    },
    {
      key: "label",
      label: "Label",
      type: "text",
      required: true,
      placeholder: "+ ₹47,000",
      maxLength: 20,
    },
  ],
  anchored_scroll: [
    {
      key: "title",
      label: "Title",
      type: "text",
      required: true,
      placeholder: "RBI NOTICE",
      helpText: "All-caps document header.",
      maxLength: 30,
    },
    {
      key: "body",
      label: "Body",
      type: "textarea",
      required: true,
      placeholder:
        "SGB scheme discontinued with effect from 21 Feb 2024.",
      helpText:
        'Use <span class="hl">phrase</span> for red-highlight emphasis.',
      maxLength: 200,
    },
    {
      key: "stamp",
      label: "Stamp",
      type: "text",
      required: false,
      placeholder: "BAND",
      helpText: "Optional rotated stamp overlay.",
      maxLength: 12,
    },
  ],
  anchored_stamp: [
    {
      key: "text",
      label: "Text",
      type: "text",
      required: true,
      placeholder: "BAND!",
      maxLength: 10,
    },
    {
      key: "sub",
      label: "Sub-line",
      type: "text",
      required: false,
      placeholder: "RBI · 21 FEB",
      maxLength: 24,
    },
    {
      key: "tone",
      label: "Tone",
      type: "select",
      required: false,
      options: [
        { value: "alert", label: "Alert (red)" },
        { value: "success", label: "Success (green)" },
        { value: "gold", label: "Gold (default brand)" },
      ],
    },
  ],
  // v0.29.0d — first cookbook cards' editor schemas. Field keys
  // mirror each card's render(props) destructure exactly. Both
  // cards' helpText calls out the new content-aware sizing
  // ("Short = bigger render") so users understand the bucket
  // boundary without reading the changelog.
  "bigstat-takeover": [
    {
      key: "label",
      label: "Eyebrow label",
      type: "text",
      required: false,
      placeholder: "— 2026 KA RATE —",
      helpText: "Editorial italic top label. Em-dashes work as accents.",
      maxLength: 30,
    },
    {
      key: "stat",
      label: "Hero stat",
      type: "text",
      required: true,
      placeholder: "₹13,400",
      helpText: "1–18 chars. Short = bigger render.",
      maxLength: 18,
    },
    {
      key: "sub",
      label: "Sub-line",
      type: "text",
      required: false,
      placeholder: "PER GRAM · GOLD",
      helpText: "All-caps qualifier. Optional.",
      maxLength: 30,
    },
  ],
  "stamp-verdict": [
    {
      key: "text",
      label: "Stamp text",
      type: "text",
      required: true,
      placeholder: "CERTIFIED",
      helpText: "1–22 chars. Short = bigger render.",
      maxLength: 22,
    },
    {
      key: "sub",
      label: "Sub-label",
      type: "text",
      required: false,
      placeholder: "BIS HALLMARK · 22K",
      helpText: "Small caption beneath the stamp. Optional.",
      maxLength: 30,
    },
  ],
};

/**
 * v0.29.0d — Back-compat alias for the v0.28.0e name. Same object
 * reference as `CARD_PROP_SCHEMAS`; consumers that imported the old
 * name keep working unchanged (including the v28_0e smoke's identity
 * check `ANCHORED_CARD_PROP_SCHEMAS_PKG === ANCHORED_CARD_PROP_SCHEMAS`).
 *
 * Note that this alias's `.length` is now 10 (8 anchored + 2 cookbook),
 * not 8. The v28_0e smoke's entry-count assertion was widened from
 * `=== 8` to `>= 8` in v0.29.0d to tolerate the registry's growth —
 * same narrow-widening shape as v0.29.0a's format-version regex
 * widening and v0.29.0c's template-count widening.
 *
 * @deprecated Use `CARD_PROP_SCHEMAS` instead. Kept for back-compat
 * with external imports that may reference the old name.
 */
export const ANCHORED_CARD_PROP_SCHEMAS = CARD_PROP_SCHEMAS;

// ── Look registry ─────────────────────────────────────────────────
//
// LOOK_IDS is the canonical list of look ids the library knows
// about. Any string outside this set is rejected by validateLook
// (which the renderer uses to fall back gracefully). The picker UI
// reads each card's `supportedLooks` to populate its dropdown — it
// never reads LOOK_IDS directly, so adding a new look here without
// adding it to any card's supportedLooks is harmless (just nothing
// shows it).
//
// Order matters in the picker UI (left→right): editorial first as
// the default, then in the order users intuitively progress through
// loudness — poster (loud), mono-card (textural), dark-frame
// (contrast), soft-grain (premium).

export const LOOK_IDS = [
  "editorial",
  "poster",
  "mono-card",
  "dark-frame",
  "soft-grain",
] as const;

export type LookId = (typeof LOOK_IDS)[number];

const LOOK_ID_SET = new Set<string>(LOOK_IDS);

/**
 * Resolve a requested look against a card's supported list. Returns
 * the requested look if it's in the card's supported set; otherwise
 * returns the card's first supported look (always "editorial" by
 * convention). Used by both the renderer (compositionRenderer.ts ->
 * wrapPane) and the picker UI to keep the resolution rule in one
 * place. Pure — no side effects.
 */
export function resolveLook(
  requested: string | undefined,
  supported: string[],
): string {
  if (!supported || supported.length === 0) return "editorial";
  if (!requested) return supported[0];
  return supported.includes(requested) ? requested : supported[0];
}

// ── Soft-grain texture ────────────────────────────────────────────
//
// Inline SVG with feTurbulence — a tiny (~250 byte) self-contained
// monochrome grain. Encoded as `data:image/svg+xml,…` URL so it's
// inlined into the CSS itself; no asset fetch, no external file. The
// roadmap budgeted ~3KB; the actual cost is well under 1KB per
// stylesheet. Opacity of the grain is dialled via the alpha channel
// in feColorMatrix (0.05 = barely-there premium feel; bumping it to
// 0.1+ becomes visually noisy).

const SOFT_GRAIN_BG =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.05 0'/></filter><rect width='100%' height='100%' filter='url(%23g)'/></svg>\")";

// ── 1. numbered-list ──────────────────────────────────────────────

const NUMBERED_LIST: CssAnimationDef = {
  id: "numbered-list",
  // v0.29.0k — picker grouping category.
  category: "legacy",
  label: "Numbered list",
  description: "3–5 numbered items, slide-in stagger from the left.",
  defaultProps: { items: ["First point", "Second point", "Third point"] },
  supportedLooks: ["editorial", "poster", "mono-card", "dark-frame", "soft-grain"],
  // v0.27.0 — superseded by `enumeration`. Definition is kept so v0.26-
  // format pieces with `cssAnimationId: "numbered-list"` continue to
  // render with the v0.26 visual; new pieces use `enumeration`. The
  // visual here is unchanged from v0.26.3 (byte-identical).
  deprecated: true,
  supersededBy: "enumeration",
  deprecationNote:
    "Use 'enumeration' for v0.27 pieces — same content shape, redesigned typography (number is hero, no left rule).",
  render(props) {
    const items = asItemsArray(props.items, 5);
    if (items.length === 0) {
      return `<div class="anim-numlist"><div class="anim-numlist-empty">List items go here</div></div>`;
    }
    return `<div class="anim-numlist">${items
      .map(
        (text, i) => `<div class="anim-numlist-row" style="--i:${i}">
  <span class="anim-numlist-num">${String(i + 1).padStart(2, "0")}</span>
  <span class="anim-numlist-text">${esc(text)}</span>
</div>`,
      )
      .join("")}</div>`;
  },
  css: `
[data-anim-id="numbered-list"] .anim-numlist {
  width: 100%; height: 100%;
  background: var(--bone, #f4ede4);
  color: var(--ink, #111);
  display: flex; flex-direction: column; justify-content: center;
  /* v0.25.4 — gap and padding scale with pane width so 5 items fit
     vertically in a tall pane at full size and a short pane at PIP
     scale without overflow. */
  gap: clamp(6px, 1.7cqw, 18px); padding: 8% 9%;
  font-family: var(--font-display, system-ui), system-ui, sans-serif;
}
[data-anim-id="numbered-list"] .anim-numlist-row {
  display: flex; align-items: baseline; gap: clamp(8px, 1.7cqw, 18px);
  opacity: 0; transform: translateX(-24px);
  animation: anim-numlist-in 0.45s var(--ease-enter-pop, cubic-bezier(0.25, 1.4, 0.5, 1)) forwards;
  animation-delay: calc(var(--i) * 110ms);
  border-left: clamp(2px, 0.4cqw, 4px) solid var(--gold, #c9a23b);
  padding-left: clamp(8px, 1.5cqw, 16px);
}
[data-anim-id="numbered-list"] .anim-numlist-num {
  /* v0.25.16 — Headline-tier ceilings raised. Pre-v0.25.16 max
     of 32px was tuned for PIP corners; at 1080w solo the number
     resolved to ~32px and read tiny next to the talking head it
     was supposed to enumerate. cqw multiplier raised in lockstep
     (3cqw -> 4.4cqw) so the curve stays smooth between PIP and
     solo: at 345w the clamp still hits its lower end, at 1080w
     it lands near the new 80px ceiling. */
  font-size: clamp(16px, 4.4cqw, 80px); font-weight: 800; color: var(--gold, #c9a23b);
  letter-spacing: -0.02em; min-width: 1.6em;
}
[data-anim-id="numbered-list"] .anim-numlist-text {
  /* v0.25.16 — Headline-tier ceilings raised (28->64px). Multiplier
     2.6cqw -> 4cqw so 1080w solo lands near the 64px ceiling and
     PIP scales remain unaffected (the clamp clip dominates below
     ~700w). */
  /* v0.25.25 — Phase 3c #1. Long list items now wrap inside the
     row instead of overflowing horizontally (the splitvert
     backlog regression from v0.25.16). min-width: 0 defeats the
     flex-default min-content, letting flex: 1 actually shrink the
     column to its container; overflow-wrap: anywhere breaks at any
     character when no soft break exists, so URL-like or compound-
     noun strings cannot punch through the pane edge. hyphens: auto
     adds soft-hyphen breaks where locale dictionaries support it
     (a no-op when they do not). line-height 1.15 was already
     present and absorbs the extra row height naturally. */
  font-size: clamp(14px, 4cqw, 64px); line-height: 1.15; font-weight: 600;
  letter-spacing: -0.01em; flex: 1;
  min-width: 0; max-width: 100%;
  overflow-wrap: anywhere; word-wrap: break-word; hyphens: auto;
}
[data-anim-id="numbered-list"] .anim-numlist-empty {
  align-self: center; opacity: 0.4;
  font-style: italic; font-size: clamp(12px, 1.8cqw, 18px);
}
@keyframes anim-numlist-in {
  to { opacity: 1; transform: translateX(0); }
}
/* v0.26.2 — PIP fill-the-corner block. Replaces the v0.26.1 PIP
   readability rules. The .pane.pane-secondary chrome is gone
   (no border, no padding, 8px radius), so the list now owns the
   corner edge-to-edge: bone fill, single-layer padding (no double-
   nesting against a frame), bigger type floors (≥18px on the row
   text, ≥22px on the number column).

   Type curve choices: number column ceiling 36px (was 80px solo /
   32px v0.26.1 PIP) — at 40% box width the new ceiling lands the
   number near the 'visual anchor' size that made the v0.25.16 raise
   work for solo, scaled to the bigger PIP we now ship. Row text
   ceiling 24px keeps the relationship "text is roughly 2/3 the
   number column" intact.

   Density cap stays at 3 rows. Five items in a 40%-wide corner
   would still crush at the new larger floors; the cap is type-
   driven, not box-driven. The render fn still emits up to 5 so
   non-PIP renders are unaffected. */
.scene[data-comp^="pip_"] [data-anim-id="numbered-list"] .anim-numlist {
  background: var(--bone, #f4ede4);
  padding: clamp(12px, 3.5cqw, 20px);
  gap: clamp(6px, 1.5cqw, 12px);
}
.scene[data-comp^="pip_"] [data-anim-id="numbered-list"] .anim-numlist-num {
  font-size: clamp(22px, 7cqw, 36px);
  min-width: 1.4em;
}
.scene[data-comp^="pip_"] [data-anim-id="numbered-list"] .anim-numlist-text {
  font-size: clamp(18px, 5cqw, 24px);
  line-height: 1.2;
}
.scene[data-comp^="pip_"] [data-anim-id="numbered-list"] .anim-numlist-row:nth-child(n+4) {
  display: none;
}
/* ---- Look variants (v0.26 Phase 1) ---- */
/* poster: gold bg, ink number column, ink left-rule. The editorial
   bone-with-gold-accent reads as restrained / quiet; poster inverts
   to gold-with-ink-accent for a louder magazine-cover read. */
[data-anim-id="numbered-list"][data-look="poster"] .anim-numlist {
  background: var(--gold, #c9a23b);
}
[data-anim-id="numbered-list"][data-look="poster"] .anim-numlist-row {
  border-left-color: var(--ink, #111);
}
[data-anim-id="numbered-list"][data-look="poster"] .anim-numlist-num {
  color: var(--ink, #111);
}
/* mono-card: paper bg + mono type. Borrows bill-card receipt vibe
   for a list-shaped card. Number column drops to ink (mono looks
   wrong with the gold-glyph treatment); rule stays gold for accent. */
[data-anim-id="numbered-list"][data-look="mono-card"] .anim-numlist {
  background: var(--paper, #f4ede4);
  font-family: var(--font-mono, ui-monospace), ui-monospace, monospace;
}
[data-anim-id="numbered-list"][data-look="mono-card"] .anim-numlist-num {
  color: var(--ink, #111); font-weight: 700;
}
[data-anim-id="numbered-list"][data-look="mono-card"] .anim-numlist-text {
  font-weight: 500;
}
/* dark-frame: ink bg, bone type, gold accent. Number column stays
   gold (it is the accent against the dark surface). */
[data-anim-id="numbered-list"][data-look="dark-frame"] .anim-numlist {
  background: var(--ink, #111);
  color: var(--bone, #f4ede4);
}
[data-anim-id="numbered-list"][data-look="dark-frame"] .anim-numlist-num {
  color: var(--gold, #c9a23b);
}
/* soft-grain: bone bg + tiny SVG grain layered on top via a second
   background-image. background-blend-mode: multiply ensures the
   grain sits visually as texture (not as a competing surface) over
   the bone. Other rules unchanged from editorial. */
[data-anim-id="numbered-list"][data-look="soft-grain"] .anim-numlist {
  background-image: ${SOFT_GRAIN_BG}, none;
  background-color: var(--bone, #f4ede4);
  background-blend-mode: multiply;
}
`.trim(),
};

// ── 2. comparison-chips ───────────────────────────────────────────

const COMPARISON_CHIPS: CssAnimationDef = {
  id: "comparison-chips",
  // v0.29.0k — picker grouping category.
  category: "general",
  label: "Comparison chips",
  description: "Left chip 'BEFORE' vs right chip 'AFTER', one stat each.",
  defaultProps: {
    before: { label: "Before", stat: "—" },
    after: { label: "After", stat: "—" },
  },
  supportedLooks: ["editorial", "poster", "dark-frame"],
  render(props) {
    const b =
      typeof props.before === "object" && props.before !== null
        ? (props.before as Record<string, unknown>)
        : {};
    const a =
      typeof props.after === "object" && props.after !== null
        ? (props.after as Record<string, unknown>)
        : {};
    return `<div class="anim-cmp">
  <div class="anim-cmp-side anim-cmp-before">
    <div class="anim-cmp-label">${esc(b.label ?? "Before")}</div>
    <div class="anim-cmp-stat">${esc(b.stat ?? "—")}</div>
  </div>
  <div class="anim-cmp-vs">vs</div>
  <div class="anim-cmp-side anim-cmp-after">
    <div class="anim-cmp-label">${esc(a.label ?? "After")}</div>
    <div class="anim-cmp-stat">${esc(a.stat ?? "—")}</div>
  </div>
</div>`;
  },
  css: `
[data-anim-id="comparison-chips"] .anim-cmp {
  width: 100%; height: 100%;
  background: var(--bone, #f4ede4); color: var(--ink, #111);
  display: grid; grid-template-columns: 1fr auto 1fr; align-items: center;
  /* v0.25.4 — gap scales so the two chips do not collide in narrow panes. */
  gap: clamp(6px, 1.5cqw, 16px); padding: 8% 6%;
  font-family: var(--font-display, system-ui), system-ui, sans-serif;
}
[data-anim-id="comparison-chips"] .anim-cmp-side {
  border: clamp(1px, 0.3cqw, 3px) solid var(--ink, #111);
  padding: clamp(10px, 2.2cqw, 24px) clamp(8px, 1.5cqw, 16px); text-align: center;
  opacity: 0; transform: translateY(20px);
  animation: anim-cmp-in 0.5s var(--ease-enter-pop, cubic-bezier(0.25, 1.4, 0.5, 1)) forwards;
}
[data-anim-id="comparison-chips"] .anim-cmp-before {
  background: var(--bone, #f4ede4);
}
[data-anim-id="comparison-chips"] .anim-cmp-after {
  background: var(--gold, #c9a23b); color: var(--ink, #111);
  animation-delay: 200ms;
}
[data-anim-id="comparison-chips"] .anim-cmp-label {
  /* v0.25.16 — Label ceiling 14->36px (cqw 1.3->2.4), stat ceiling
     44->96px (cqw 4.1->6cqw) so the BEFORE / AFTER chips read
     properly headline-sized at 1080w solo. */
  font-size: clamp(8px, 2.4cqw, 36px); letter-spacing: 0.18em; text-transform: uppercase;
  font-weight: 700; opacity: 0.7; margin-bottom: clamp(4px, 0.7cqw, 8px);
}
[data-anim-id="comparison-chips"] .anim-cmp-stat {
  font-size: clamp(20px, 6cqw, 96px); font-weight: 800; line-height: 1; letter-spacing: -0.02em;
}
[data-anim-id="comparison-chips"] .anim-cmp-vs {
  font-size: clamp(12px, 2.2cqw, 24px); font-weight: 700; opacity: 0.5;
  font-style: italic; padding: 0 4px;
  opacity: 0; animation: anim-cmp-fade 0.4s 380ms forwards;
}
/* v0.25.27 — PIP wrapper transparency (Phase 4 #1).
   The before/after chips already carry their own background fills
   (.anim-cmp-before = bone, .anim-cmp-after = gold), so dropping the
   wrapper background in PIP context only affects the gap between
   them — that strip becomes transparent and the master video shows
   through. Net effect: two clearly-defined chips floating inside the
   corner box's natural rounded border, instead of two chips on a
   bone block that visually competes with the corner chrome. Solo
   and split scales keep their wrapper bg (chips on bone is the
   intended look at full-pane size). */
.scene[data-comp^="pip_"] [data-anim-id="comparison-chips"] .anim-cmp {
  background: transparent;
}
@keyframes anim-cmp-in { to { opacity: 1; transform: translateY(0); } }
@keyframes anim-cmp-fade { to { opacity: 0.5; } }
/* v0.26.2 — PIP fill-the-corner block. Two chips edge-to-edge in a
   transparent wrapper that lets master video show through the
   inter-chip gap. Stat type rises to a "hero" range (clamp ceiling
   40px) so the chip numbers carry the visual punch in the corner
   the way they do in solo — at the v0.26.1 ceiling of 32px the
   stats read as "data point" not "headline figure," and PIP for
   comparison beats works best when the numbers ARE the headline. */
.scene[data-comp^="pip_"] [data-anim-id="comparison-chips"] .anim-cmp {
  background: transparent;
  padding: clamp(10px, 3cqw, 16px);
  gap: clamp(4px, 1.2cqw, 10px);
}
.scene[data-comp^="pip_"] [data-anim-id="comparison-chips"] .anim-cmp-side {
  padding: clamp(12px, 3.5cqw, 20px) clamp(8px, 2cqw, 14px);
}
.scene[data-comp^="pip_"] [data-anim-id="comparison-chips"] .anim-cmp-label {
  font-size: clamp(11px, 3cqw, 16px);
  letter-spacing: 0.14em;
  margin-bottom: 2px;
}
.scene[data-comp^="pip_"] [data-anim-id="comparison-chips"] .anim-cmp-stat {
  font-size: clamp(24px, 8cqw, 40px);
}
.scene[data-comp^="pip_"] [data-anim-id="comparison-chips"] .anim-cmp-vs {
  font-size: clamp(18px, 4cqw, 20px);
}
/* ---- Look variants (v0.26 Phase 1) ---- */
/* poster: gold bg around the chips. Before chip flips to ink-bg
   bone-fg so it does not disappear into the gold wrapper; after chip
   stays gold but takes an ink border to define its edge against the
   gold wrapper. The contrast is now ink-vs-gold rather than
   bone-vs-gold — hits harder. */
[data-anim-id="comparison-chips"][data-look="poster"] .anim-cmp {
  background: var(--gold, #c9a23b);
}
[data-anim-id="comparison-chips"][data-look="poster"] .anim-cmp-before {
  background: var(--ink, #111); color: var(--bone, #f4ede4);
  border-color: var(--bone, #f4ede4);
}
[data-anim-id="comparison-chips"][data-look="poster"] .anim-cmp-after {
  border-color: var(--ink, #111);
}
[data-anim-id="comparison-chips"][data-look="poster"] .anim-cmp-vs {
  color: var(--ink, #111); opacity: 0.8;
}
/* dark-frame: ink wrapper, bone before-chip, gold after-chip. The
   before-chip border drops to bone (would not read against ink). */
[data-anim-id="comparison-chips"][data-look="dark-frame"] .anim-cmp {
  background: var(--ink, #111); color: var(--bone, #f4ede4);
}
[data-anim-id="comparison-chips"][data-look="dark-frame"] .anim-cmp-side {
  border-color: var(--bone, #f4ede4);
}
[data-anim-id="comparison-chips"][data-look="dark-frame"] .anim-cmp-vs {
  color: var(--bone, #f4ede4);
}

/* ════════════════════════════════════════════════════════════════
   v0.27.0 — drop the per-side borders, raise the stat to hero tier.

   Per visual-system-1.0.md Part 7: "comparison-chips — drop the
   per-side borders. Use the split divider. Stat → hero, label →
   eyebrow."

   Four changes:
     (1) Per-side borders go to 0. The contrast between sides comes
         from background colour + gap, not a drawn rule on each side.
     (2) Wrapper padding → var(--space-4). Replaces the bespoke
         'padding: 8% 6%' with the canonical comfortable interior.
     (3) Stat font → var(--type-hero). Spec says "the bigger stat is
         the hero." Without per-side hero detection (the v0.27 design
         treats both stats as hero-tier; the bigger one wins
         visually by virtue of being bigger when filled in), both
         stats render at hero tier.
     (4) Label font → var(--type-eyebrow). All-caps eyebrow tier
         puts the BEFORE/AFTER labels in their proper subordinate
         role above the hero stats.

   The "after" chip's gold background stays — it's the visual anchor
   that distinguishes the two sides without needing a border. The
   "vs" divider stays (centred, italic, subtle).

   Stagger animation timing unchanged (after chip arrives 200ms after
   before chip; vs glyph fades in at 380ms).
   ════════════════════════════════════════════════════════════════ */
.scene[data-fv="v27"] [data-anim-id="comparison-chips"] .anim-cmp {
  padding: var(--space-4);
}
.scene[data-fv="v27"] [data-anim-id="comparison-chips"] .anim-cmp-side {
  border: 0;
  padding: var(--space-4) var(--space-3);
}
.scene[data-fv="v27"] [data-anim-id="comparison-chips"] .anim-cmp-stat {
  font-size: var(--type-hero);
}
.scene[data-fv="v27"] [data-anim-id="comparison-chips"] .anim-cmp-label {
  font-size: var(--type-eyebrow);
  margin-bottom: var(--space-2);
}
`.trim(),
};

// ── 3. bill-card ──────────────────────────────────────────────────

const BILL_CARD: CssAnimationDef = {
  id: "bill-card",
  // v0.29.0k — picker grouping category.
  category: "legacy",
  label: "Bill / receipt card",
  description: "Receipt mockup — useful for jewellery pricing breakdowns.",
  defaultProps: {
    lines: [
      { label: "Gold rate (24K)", amount: "₹6,420/g" },
      { label: "Making charge", amount: "12%" },
      { label: "GST", amount: "3%" },
    ],
  },
  /* bill-card editorial look IS the receipt mono aesthetic; no
     "mono-card" variant needed (would be redundant). dark-frame
     swaps the receipt itself to ink-on-bone-card-on-transparent.
     soft-grain adds texture to the receipt surface. */
  supportedLooks: ["editorial", "dark-frame", "soft-grain"],
  // v0.27.0 — superseded by `data-reveal`. Same prop shape (`lines`
  // with `{label, amount}`). The v0.27 redesign drops the receipt-
  // mockup framing (no rotation, no dotted underlines, no monospace)
  // and treats the data as editorial typography — first row is
  // hero-tier, the rest are detail-tier.
  deprecated: true,
  supersededBy: "data-reveal",
  deprecationNote:
    "Use 'data-reveal' for v0.27 pieces — same {lines: [{label, amount}]} prop shape, redesigned as editorial typography.",
  render(props) {
    const lines = Array.isArray(props.lines) ? props.lines : [];
    const rows = lines
      .slice(0, 6)
      .map((entry, i) => {
        const o =
          typeof entry === "object" && entry !== null
            ? (entry as Record<string, unknown>)
            : {};
        return `<div class="anim-bill-row" style="--i:${i}">
  <span class="anim-bill-label">${esc(o.label ?? "")}</span>
  <span class="anim-bill-amount">${esc(o.amount ?? "")}</span>
</div>`;
      })
      .join("");
    return `<div class="anim-bill"><div class="anim-bill-card">
  <div class="anim-bill-head">RECEIPT</div>
  ${rows}
</div></div>`;
  },
  css: `
[data-anim-id="bill-card"] .anim-bill {
  width: 100%; height: 100%;
  background: var(--ink, #111); color: var(--bone, #f4ede4);
  display: flex; align-items: center; justify-content: center; padding: 6%;
}
[data-anim-id="bill-card"] .anim-bill-card {
  background: var(--bone, #f4ede4); color: var(--ink, #111);
  width: 84%; max-width: 520px;
  /* v0.25.4 — receipt font sizes scale; box-shadow offset also
     scales so the gold drop-shadow stays proportional in PIP. */
  padding: clamp(10px, 2.2cqw, 24px) clamp(10px, 2cqw, 22px);
  box-shadow: clamp(2px, 0.6cqw, 6px) clamp(2px, 0.6cqw, 6px) 0 var(--gold, #c9a23b);
  font-family: var(--font-mono, ui-monospace), ui-monospace, monospace;
  transform: rotate(-1.5deg) scale(0.94); opacity: 0;
  animation: anim-bill-in 0.55s var(--ease-enter-pop, cubic-bezier(0.25, 1.4, 0.5, 1)) forwards;
}
[data-anim-id="bill-card"] .anim-bill-head {
  /* v0.25.16 — Head ceiling 18->40px (cqw 1.7->3.4cqw) so the
     receipt header reads big enough to be a visual anchor on a
     full reel. */
  font-family: var(--font-display, system-ui), system-ui, sans-serif;
  font-size: clamp(11px, 3.4cqw, 40px); letter-spacing: 0.32em; font-weight: 800;
  border-bottom: 2px dashed currentColor; padding-bottom: clamp(4px, 0.9cqw, 10px);
  margin-bottom: clamp(6px, 1.3cqw, 14px);
}
[data-anim-id="bill-card"] .anim-bill-row {
  /* v0.25.16 — Row ceiling 16->32px (cqw 1.5->2.8cqw) so receipt
     line items are not lost at full size. */
  display: flex; justify-content: space-between; align-items: baseline;
  font-size: clamp(10px, 2.8cqw, 32px); padding: clamp(2px, 0.5cqw, 6px) 0;
  border-bottom: 1px dotted rgba(0,0,0,0.2);
  opacity: 0; transform: translateX(-12px);
  animation: anim-bill-row-in 0.32s ease-out forwards;
  animation-delay: calc(280ms + var(--i) * 90ms);
}
[data-anim-id="bill-card"] .anim-bill-amount { font-weight: 700; }
/* v0.25.27 — PIP wrapper transparency (Phase 4 #1).
   In PIP context the dark var(--ink) wrapper around .anim-bill-card
   created the "letterbox inside the corner" effect — top/bottom
   thirds of the rounded corner box rendered as solid ink with the
   actual receipt cramped to the middle ~50% of the height. Dropping
   the wrapper bg in PIP lets the bone receipt (with its own gold
   drop-shadow) float inside the corner border. Solo and split
   scales are unaffected — wrapper bg still fires there. */
.scene[data-comp^="pip_"] [data-anim-id="bill-card"] .anim-bill {
  background: transparent;
}
@keyframes anim-bill-in {
  to { transform: rotate(-1.5deg) scale(1); opacity: 1; }
}
@keyframes anim-bill-row-in {
  to { opacity: 1; transform: translateX(0); }
}
/* v0.26.2 — PIP fill-the-corner block. The single biggest visual
   shift in v0.26.2: the receipt IS the corner. Pre-v0.26.2 the
   receipt was a card-on-bone-wrapper-on-pane — three nested boxes
   each carrying their own padding and chrome. Now:
     - Wrapper background: transparent (was bone in editorial). The
       receipt's own background is what fills the corner.
     - Wrapper padding: 0. The receipt sits at the corner's edge.
     - Display: block (was flex centering — not needed when the
       receipt fills, no centering math required).
     - Card width/height: 100% (was 84% width / max-width 520px).
     - Card own drop-shadow: gone. The .pane carries the shadow now;
       stacking a second gold-offset shadow inside the box reads as
       a visual mistake at PIP scale.
     - Card own border-radius: 0. The .pane provides the 8px radius;
       a second inner radius would read as nested boxes.
     - Card padding: single layer at clamp(14, 4cqw, 22) — bigger
       than the v0.26.1 clamp(8, 2.4cqw, 14) because it's no longer
       fighting against an outer wrapper pad.
     - Rotation: still gone (v0.26.1 fix preserved). anim-bill-in-pip
       keyframe still drives the entrance scale-up.

   Type sizes roughly DOUBLE from v0.26.1:
     - Header: 14-22 → 20-32 (~22px effective at PIP width)
     - Rows:   14-18 → 18-26 (~19px effective)
   Letter-spacing on the header tightens to 0.16em — at the new
   larger size, the v0.26.1 tighter 0.18em that worked for ~16px
   read as "gappy" once the type grew.

   :nth-child density cap stays at n+5 (head=1, rows=2..N — so n+5
   keeps head + 3 rows). The cap is type-sized: at the new ~19px
   row floor, 4+ rows in a 528px-tall corner crush. */
.scene[data-comp^="pip_"] [data-anim-id="bill-card"] .anim-bill {
  padding: 0;
  background: transparent;
  display: block;
}
.scene[data-comp^="pip_"] [data-anim-id="bill-card"] .anim-bill-card {
  width: 100%; height: 100%; max-width: none;
  padding: clamp(14px, 4cqw, 22px);
  transform: scale(0.94);
  box-shadow: none;
  border-radius: 0;
  animation-name: anim-bill-in-pip;
}
@keyframes anim-bill-in-pip {
  to { transform: scale(1); opacity: 1; }
}
.scene[data-comp^="pip_"] [data-anim-id="bill-card"] .anim-bill-head {
  font-size: clamp(20px, 6.5cqw, 32px);
  letter-spacing: 0.16em;
  padding-bottom: clamp(6px, 1.4cqw, 10px);
  margin-bottom: clamp(8px, 1.8cqw, 14px);
}
.scene[data-comp^="pip_"] [data-anim-id="bill-card"] .anim-bill-row {
  font-size: clamp(18px, 5.5cqw, 26px);
  padding: clamp(4px, 1.2cqw, 8px) 0;
}
.scene[data-comp^="pip_"] [data-anim-id="bill-card"] .anim-bill-row:nth-child(n+5) {
  display: none;
}
/* ---- Look variants (v0.26 Phase 1) ---- */
/* dark-frame: editorial already has an ink wrapper around a bone
   receipt. dark-frame inverts the receipt itself — ink card with
   bone text, transparent wrapper. Drop-shadow stays gold for accent
   against the dark card. Row separators flip to bone-translucent so
   they read on the dark surface. */
[data-anim-id="bill-card"][data-look="dark-frame"] .anim-bill {
  background: transparent;
}
[data-anim-id="bill-card"][data-look="dark-frame"] .anim-bill-card {
  background: var(--ink, #111); color: var(--bone, #f4ede4);
  box-shadow: clamp(2px, 0.6cqw, 6px) clamp(2px, 0.6cqw, 6px) 0 var(--gold, #c9a23b);
}
[data-anim-id="bill-card"][data-look="dark-frame"] .anim-bill-row {
  border-bottom-color: rgba(244,237,228,0.25);
}
/* soft-grain: keep editorial ink wrapper + bone receipt, but lay
   the grain on the receipt itself. Subtle premium texture. */
[data-anim-id="bill-card"][data-look="soft-grain"] .anim-bill-card {
  background-image: ${SOFT_GRAIN_BG}, none;
  background-color: var(--bone, #f4ede4);
  background-blend-mode: multiply;
}
`.trim(),
};

// ── 4. solution-card ──────────────────────────────────────────────

const SOLUTION_CARD: CssAnimationDef = {
  id: "solution-card",
  // v0.29.0k — picker grouping category.
  category: "general",
  label: "Solution card",
  description: "Problem -> arrow -> solution layout, gold accent.",
  defaultProps: { problem: "The problem", solution: "The solution" },
  supportedLooks: ["editorial", "poster", "dark-frame"],
  render(props) {
    return `<div class="anim-sol">
  <div class="anim-sol-row anim-sol-prob">
    <div class="anim-sol-tag">Problem</div>
    <div class="anim-sol-text">${esc(props.problem ?? "")}</div>
  </div>
  <div class="anim-sol-arrow">↓</div>
  <div class="anim-sol-row anim-sol-soln">
    <div class="anim-sol-tag">Solution</div>
    <div class="anim-sol-text">${esc(props.solution ?? "")}</div>
  </div>
</div>`;
  },
  css: `
[data-anim-id="solution-card"] .anim-sol {
  width: 100%; height: 100%;
  background: var(--bone, #f4ede4); color: var(--ink, #111);
  display: flex; flex-direction: column; justify-content: center; align-items: center;
  /* v0.25.4 — gap and row padding scale so the two stacked rows fit
     comfortably in PIP without overflowing. */
  gap: clamp(6px, 1.7cqw, 18px); padding: 7% 8%;
  font-family: var(--font-display, system-ui), system-ui, sans-serif;
}
[data-anim-id="solution-card"] .anim-sol-row {
  width: 100%; padding: clamp(8px, 1.7cqw, 18px) clamp(10px, 2cqw, 22px);
  border: clamp(1px, 0.3cqw, 3px) solid var(--ink, #111);
  opacity: 0; transform: translateY(16px);
  animation: anim-sol-in 0.5s var(--ease-enter-pop, cubic-bezier(0.25, 1.4, 0.5, 1)) forwards;
}
[data-anim-id="solution-card"] .anim-sol-prob { background: var(--bone, #f4ede4); }
[data-anim-id="solution-card"] .anim-sol-soln {
  background: var(--gold, #c9a23b); animation-delay: 320ms;
}
[data-anim-id="solution-card"] .anim-sol-tag {
  /* v0.25.16 — Tag ceiling 12->24px (cqw 1.1->2cqw) so the tiny
     PROBLEM / SOLUTION eyebrows scale with the headline below. */
  font-size: clamp(8px, 2cqw, 24px); letter-spacing: 0.22em; text-transform: uppercase;
  font-weight: 700; opacity: 0.7; margin-bottom: clamp(3px, 0.6cqw, 6px);
}
[data-anim-id="solution-card"] .anim-sol-text {
  /* v0.25.16 — Text ceiling 28->64px (cqw 2.6->4cqw) — headline-tier. */
  font-size: clamp(14px, 4cqw, 64px); font-weight: 700; line-height: 1.15; letter-spacing: -0.01em;
}
[data-anim-id="solution-card"] .anim-sol-arrow {
  /* v0.25.16 — Arrow ceiling lifted in lockstep with the text it
     points between. 32->64px keeps it visually balanced between
     problem and solution rows at 1080w. */
  font-size: clamp(16px, 4cqw, 64px); opacity: 0;
  animation: anim-sol-fade 0.3s 200ms forwards;
}
/* v0.25.27 — PIP wrapper transparency (Phase 4 #1).
   The .anim-sol-prob and .anim-sol-soln rows carry their own
   backgrounds (bone and gold respectively), so dropping the
   wrapper background in PIP context only changes the gap between
   them and around the arrow glyph — those become transparent and
   the master video shows through. The two row cards plus the gold
   arrow remain clearly defined inside the corner box's rounded
   border. Solo and split scales keep the wrapper bg unchanged. */
.scene[data-comp^="pip_"] [data-anim-id="solution-card"] .anim-sol {
  background: transparent;
}
@keyframes anim-sol-in { to { opacity: 1; transform: translateY(0); } }
@keyframes anim-sol-fade { to { opacity: 0.6; } }
/* v0.26.2 — PIP fill-the-corner block. With the box growing to 40%
   width the corner has room for the eyebrow labels at a readable
   floor — v0.26.1 hid them entirely because they would have to compete
   with the body text at the smaller floor. Now the eyebrows return at
   clamp(11, 3cqw, 16) — small enough to read as eyebrow, big enough
   to read at all on a phone. Body text doubles to 18-28px range.
   Arrow scales with the body text. */
.scene[data-comp^="pip_"] [data-anim-id="solution-card"] .anim-sol {
  background: transparent;
  padding: clamp(10px, 3cqw, 16px);
  gap: clamp(6px, 1.5cqw, 12px);
}
.scene[data-comp^="pip_"] [data-anim-id="solution-card"] .anim-sol-row {
  padding: clamp(10px, 2.8cqw, 16px) clamp(12px, 3cqw, 18px);
}
.scene[data-comp^="pip_"] [data-anim-id="solution-card"] .anim-sol-tag {
  font-size: clamp(11px, 3cqw, 16px);
  letter-spacing: 0.16em;
  margin-bottom: 2px;
}
.scene[data-comp^="pip_"] [data-anim-id="solution-card"] .anim-sol-text {
  font-size: clamp(18px, 5.5cqw, 28px);
  line-height: 1.15;
}
.scene[data-comp^="pip_"] [data-anim-id="solution-card"] .anim-sol-arrow {
  font-size: clamp(20px, 5.5cqw, 28px);
}
/* ---- Look variants (v0.26 Phase 1) ---- */
/* poster: gold wrapper, bone problem on inverted ink solution. The
   contrast inverts from editorial — solution becomes the dark
   anchor instead of the gold accent, problem becomes the contrast
   point instead of the quiet base. */
[data-anim-id="solution-card"][data-look="poster"] .anim-sol {
  background: var(--gold, #c9a23b);
}
[data-anim-id="solution-card"][data-look="poster"] .anim-sol-prob {
  background: var(--bone, #f4ede4);
}
[data-anim-id="solution-card"][data-look="poster"] .anim-sol-soln {
  background: var(--ink, #111); color: var(--bone, #f4ede4);
  border-color: var(--bone, #f4ede4);
}
[data-anim-id="solution-card"][data-look="poster"] .anim-sol-arrow {
  color: var(--ink, #111);
}
/* dark-frame: ink wrapper, bone problem floating on dark, gold
   solution as accent. Borders flip to bone (would not read on ink)
   except the gold solution which keeps a gold border. */
[data-anim-id="solution-card"][data-look="dark-frame"] .anim-sol {
  background: var(--ink, #111); color: var(--bone, #f4ede4);
}
[data-anim-id="solution-card"][data-look="dark-frame"] .anim-sol-row {
  border-color: var(--bone, #f4ede4);
}
[data-anim-id="solution-card"][data-look="dark-frame"] .anim-sol-prob {
  background: transparent; color: var(--bone, #f4ede4);
}
[data-anim-id="solution-card"][data-look="dark-frame"] .anim-sol-soln {
  background: var(--gold, #c9a23b); color: var(--ink, #111);
  border-color: var(--gold, #c9a23b);
}
[data-anim-id="solution-card"][data-look="dark-frame"] .anim-sol-arrow {
  color: var(--gold, #c9a23b);
}

/* ════════════════════════════════════════════════════════════════
   v0.27.0 — drop borders, drop arrow, eyebrow labels.

   Per visual-system-1.0.md Part 7: "solution-card — drop the solid
   borders, drop the arrow glyph. Use vertical spacing + eyebrow
   labels for 'PROBLEM' / 'SOLUTION', text → display tier."

   Four changes:
     (1) Per-row borders go to 0. The PROBLEM and SOLUTION rows are
         differentiated by their background colours (bone vs gold)
         and by the eyebrow labels above them. Borders were redundant.
     (2) Arrow glyph hidden via display: none. The vertical layout
         (PROBLEM stacked above SOLUTION) makes the flow obvious;
         the down-arrow was a hand-holding device.
     (3) Eyebrow labels (.anim-sol-tag) → var(--type-eyebrow). They
         already had the eyebrow letter-spacing and uppercase — the
         only change is the font-size token.
     (4) Body text (.anim-sol-text) → var(--type-display). The two
         ideas (the problem and the solution) are display-tier
         statements, not body paragraphs.

   Wrapper gap rises to var(--space-5) to give the two rows breathing
   room without the glyph filling the gap. Padding moves to
   var(--space-6) — the spec's "generous" spacing tier.
   ════════════════════════════════════════════════════════════════ */
.scene[data-fv="v27"] [data-anim-id="solution-card"] .anim-sol {
  padding: var(--space-6);
  gap: var(--space-5);
}
.scene[data-fv="v27"] [data-anim-id="solution-card"] .anim-sol-row {
  border: 0;
  padding: var(--space-4) var(--space-4);
}
.scene[data-fv="v27"] [data-anim-id="solution-card"] .anim-sol-tag {
  font-size: var(--type-eyebrow);
  margin-bottom: var(--space-2);
}
.scene[data-fv="v27"] [data-anim-id="solution-card"] .anim-sol-text {
  font-size: var(--type-display);
}
.scene[data-fv="v27"] [data-anim-id="solution-card"] .anim-sol-arrow {
  display: none;
}
`.trim(),
};

// ── 5. alert-banner ───────────────────────────────────────────────

const ALERT_BANNER: CssAnimationDef = {
  id: "alert-banner",
  // v0.29.0k — picker grouping category.
  category: "general",
  label: "Alert banner",
  description: "Top banner with severity color + headline.",
  defaultProps: { severity: "warning", headline: "Heads up" },
  supportedLooks: ["editorial", "dark-frame"],
  render(props) {
    const sev = ["info", "warning", "critical"].includes(String(props.severity))
      ? String(props.severity)
      : "warning";
    return `<div class="anim-alert" data-sev="${esc(sev)}">
  <div class="anim-alert-bar">
    <span class="anim-alert-glyph">${sev === "critical" ? "✕" : sev === "warning" ? "⚠" : "ⓘ"}</span>
    <span class="anim-alert-headline">${esc(props.headline ?? "")}</span>
  </div>
</div>`;
  },
  css: `
[data-anim-id="alert-banner"] .anim-alert {
  width: 100%; height: 100%; position: relative;
  background: transparent;
}
[data-anim-id="alert-banner"] .anim-alert-bar {
  position: absolute; top: 0; left: 0; right: 0;
  display: flex; align-items: center; gap: clamp(6px, 1.3cqw, 14px);
  /* v0.25.4 — banner padding and border-bottom scale with pane width
     so a 32%-wide PIP corner gets a proportionally smaller banner. */
  padding: clamp(10px, 2cqw, 22px) clamp(12px, 2.4cqw, 26px);
  border-bottom: clamp(2px, 0.4cqw, 4px) solid var(--ink, #111);
  font-family: var(--font-display, system-ui), system-ui, sans-serif;
  transform: translateY(-100%);
  animation: anim-alert-drop 0.55s var(--ease-enter-pop, cubic-bezier(0.25, 1.4, 0.5, 1)) forwards;
}
/* v0.26 Phase 1 fix #2: severity colours now read from CSS tokens
   (--alert-info / --alert-warning / --alert-critical) declared in
   buildBaseStyles, so themes can override the alert palette without
   touching this file. The pre-v0.26 implementation hard-coded
   #e63946 for the critical bar — the only raw hex anywhere in the
   library and the one place a theme could not recolour. The
   fallback colours in var(...) defaults preserve the v0.25.x visual
   exactly when those tokens are not declared. */
[data-anim-id="alert-banner"] .anim-alert[data-sev="info"] .anim-alert-bar {
  background: var(--alert-info, var(--bone, #f4ede4)); color: var(--ink, #111);
}
[data-anim-id="alert-banner"] .anim-alert[data-sev="warning"] .anim-alert-bar {
  background: var(--alert-warning, var(--gold, #c9a23b)); color: var(--ink, #111);
}
[data-anim-id="alert-banner"] .anim-alert[data-sev="critical"] .anim-alert-bar {
  background: var(--alert-critical, #e63946); color: var(--bone, #f4ede4);
}
[data-anim-id="alert-banner"] .anim-alert-glyph {
  /* v0.25.16 — Glyph ceiling 32->80px (cqw 3->6cqw) so the warning
     icon reads as the primary visual punch in a full-pane alert. */
  font-size: clamp(16px, 6cqw, 80px); font-weight: 800;
}
[data-anim-id="alert-banner"] .anim-alert-headline {
  /* v0.25.16 — Headline ceiling 26->64px (cqw 2.4->4.4cqw). */
  font-size: clamp(13px, 4.4cqw, 64px); font-weight: 800; letter-spacing: -0.01em; line-height: 1.1;
}
@keyframes anim-alert-drop { to { transform: translateY(0); } }
/* v0.26.2 — PIP fill-the-corner block. The banner already fills the
   corner width (top:0; left:0; right:0) so geometry doesn't change
   from v0.26.1; only type sizes scale up to match the bigger box.
   Glyph 16-28 → 24-40 so the warning icon carries its weight as the
   banner's primary anchor; headline 14-22 → 18-28 so the alert text
   reads at a phone-arm's-length size. Banner inner padding rises
   too so the bigger glyph + headline pair has air around it. */
.scene[data-comp^="pip_"] [data-anim-id="alert-banner"] .anim-alert-bar {
  padding: clamp(12px, 3cqw, 20px) clamp(14px, 3.5cqw, 22px);
  gap: clamp(6px, 1.6cqw, 12px);
}
.scene[data-comp^="pip_"] [data-anim-id="alert-banner"] .anim-alert-glyph {
  font-size: clamp(24px, 7cqw, 40px);
}
.scene[data-comp^="pip_"] [data-anim-id="alert-banner"] .anim-alert-headline {
  font-size: clamp(18px, 5.5cqw, 28px);
  line-height: 1.05;
}
/* ---- Look variants (v0.26 Phase 1) ---- */
/* dark-frame: full-pane ink fill behind the banner, banner stays at
   top with its severity colour. The ink fill below the banner (which
   is otherwise transparent in editorial) gives the banner a
   "floating against a dark backdrop" treatment — useful when the
   alert is the only content in a scene rather than overlaid on a
   master video. The banner's bottom border drops to bone since
   ink-on-ink would disappear. */
[data-anim-id="alert-banner"][data-look="dark-frame"] .anim-alert {
  background: var(--ink, #111);
}
[data-anim-id="alert-banner"][data-look="dark-frame"] .anim-alert-bar {
  border-bottom-color: var(--bone, #f4ede4);
}

/* ════════════════════════════════════════════════════════════════
   v0.27.0 — drop the bottom border, retypeset.

   Per visual-system-1.0.md Part 7: "alert-banner — keep. Just
   retypeset (display tier). Drop the bottom border."

   Two changes:
     (1) border-bottom: 0 — the banner's edge is its own background
         colour against the (transparent or master-video) frame; the
         line below was a 2014-product-card move.
     (2) headline → var(--type-display) — display tier (54-110px
         range) so the alert text reads as the editorial moment it is,
         not as a body sentence with a glyph next to it.

   Glyph stays at clamp 16-80px — it's already correctly sized for
   "primary visual punch" and the spec doesn't redefine it. Padding
   stays (it's the space the banner needs around its content; not a
   tier-mappable value).
   ════════════════════════════════════════════════════════════════ */
.scene[data-fv="v27"] [data-anim-id="alert-banner"] .anim-alert-bar {
  border-bottom: 0;
}
.scene[data-fv="v27"] [data-anim-id="alert-banner"] .anim-alert-headline {
  font-size: var(--type-display);
}
`.trim(),
};

// ── 6. stamp-reveal ───────────────────────────────────────────────

const STAMP_REVEAL: CssAnimationDef = {
  id: "stamp-reveal",
  // v0.29.0k — picker grouping category.
  category: "general",
  label: "Stamp reveal",
  description: "Big stamp/badge that scales in over the centre.",
  defaultProps: { text: "NEW" },
  supportedLooks: ["editorial", "poster", "dark-frame"],
  render(props) {
    return `<div class="anim-stamp">
  <div class="anim-stamp-mark"><span>${esc(props.text ?? "")}</span></div>
</div>`;
  },
  css: `
/* v0.28.0o — pane carrying stamp-reveal goes transparent so the
   page-level master video shows through. The .anim-stamp wrapper
   sits at z-index above; in poster / dark-frame look variants the
   wrapper paints at 80% opacity via color-mix so master is dimly
   visible behind the panel. Editorial look keeps the wrapper
   transparent — the bordered stamp-mark is the only visible
   element. Per-card (NOT global in baseStyles) so v26 / v27 /
   pieces that don't use stamp-reveal stay byte-identical.

   v0.28.0t — Scoped to look variants that paint a wrapper. The
   v0.28.0o rule applied to ALL stamp-reveal panes unconditionally,
   which broke split_vertical layouts where one pane is master_video
   and the other is editorial-look stamp-reveal: with no master
   underneath the editorial pane, the page-level <video id="master">
   at z-index 0 inside .stage bled through the transparent pane
   (user reported scene 3 left side showing master instead of a
   solid backdrop). Editorial-look stamps don't paint a wrapper bg,
   so the pane MUST stay opaque (.pane base #000) to act as the
   visible backdrop. Poster + dark-frame paint their own wrapper
   (the color-mix rules below) so they keep the transparent pane —
   master shows through the 20% gap as the v0.28.0o design intended.
   Selector tightened from [data-anim-id="stamp-reveal"] (any
   look) to [data-anim-id="stamp-reveal"][data-look="poster"|"dark-
   frame"] (only the wrapper-painting looks).
   v26 / v27 / v28 pieces using poster + dark-frame are byte-
   identical; pieces using editorial stamp-reveal in non-overlay
   compositions get the (correct) opaque pane back.

   v0.28.0-v — Editorial joins poster + dark-frame in the
   pane-transparent set. User reported (with screenshot) that
   scene 3's split_vertical with editorial-on-left + poster-on-
   right read asymmetric: solid black left, 80% gold right. The
   eye sees that as a layout bug. Per user direction "80% ink
   (master shows through, like poster but dark)", editorial
   stamp-reveal now paints an 80% ink panel matching the poster
   80% gold treatment — same "panel over master" feel, different
   colour. The pane needs to be transparent for the wrapper's
   80% ink mix to actually show master at 20%; otherwise the
   .pane base #000 wins and we're back to opaque black. The
   :not([data-look]) selector targets editorial-look panes
   (which carry no data-look attribute because the renderer
   omits the attribute when resolvedLook === defaultLook, and
   stamp-reveal's defaultLook is "editorial").

   v26 / v27 pieces with editorial stamp-reveal: the wrapper
   gets the new 80% ink paint AND the pane goes transparent
   together. Visible delta vs v0.28.0-u: pane was solid #000;
   now master shows at 20% through the 80% ink wrapper. v26
   pieces predate v0.28.0o so they never had any color-mix
   surfaces; this is a NEW visual treatment for them. Calling
   it out explicitly — v0.28.0-v breaks the "v26 byte-identical
   for editorial-look stamp-reveal" claim that v0.28.0-t
   restored. Reasoning: the user's scene 3 IS a v28 piece
   (data-fv="v28"), and a CSS rule that lives under the
   universal [data-anim-id="stamp-reveal"]:not([data-look])
   selector applies to every format version. We could scope
   the new rule under .scene[data-fv="v28"] to keep v26 / v27
   editorial stamps on the v0.28.0-u solid-#000 paint, but the
   "editorial = master visible at 20%" treatment is the visual
   intent across versions, not a v28-specific decision. Going
   with the universal selector and accepting the v26 / v27
   visual change as part of this fix. */
.pane[data-anim-id="stamp-reveal"][data-look="poster"],
.pane[data-anim-id="stamp-reveal"][data-look="dark-frame"],
.pane[data-anim-id="stamp-reveal"]:not([data-look]) {
  background: transparent;
}
[data-anim-id="stamp-reveal"] .anim-stamp {
  width: 100%; height: 100%;
  display: flex; align-items: center; justify-content: center;
  background: transparent;
}
[data-anim-id="stamp-reveal"] .anim-stamp-mark {
  border: clamp(2px, 0.6cqw, 6px) solid var(--gold, #c9a23b);
  color: var(--gold, #c9a23b);
  /* v0.25.4 — sizes scale with pane width via cqw. At 1080px solo
     pane: clamp resolves to the original 64/18/36 values. At 345px
     PIP corner: font ~32px, padding ~10/22, so 'ILLEGAL' (7 chars)
     fits comfortably inside the 32%-wide corner box without
     clipping at the pane boundary. */
  padding: clamp(8px, 2cqw, 18px) clamp(16px, 4cqw, 36px);
  font-family: var(--font-display, system-ui), system-ui, sans-serif;
  font-weight: 800; font-size: clamp(28px, 8cqw, 64px);
  letter-spacing: 0.04em;
  text-transform: uppercase; line-height: 1;
  transform: scale(0.2) rotate(-12deg); opacity: 0;
  animation: anim-stamp-pop 0.6s var(--ease-enter-snap, cubic-bezier(0.4, 1.8, 0.5, 1)) forwards;
  background: rgba(255,255,255,0.06);
  /* Cap the stamp to the pane's inline dimension so very long words
     do not punch through the pane's overflow:hidden border. */
  max-width: 92%;
  text-align: center;
}
/* v0.25.27 — Stamp PIP shrink (Phase 4 #2).
   The v0.25.4 clamp ceiling of 64px was tuned so 7-char words
   (ILLEGAL, EXAMPLE) fit comfortably in a PIP corner. Real reels
   also reach for longer single words (LABORATORY at 10 chars,
   AUTHENTIC at 9, CERTIFIED at 9) and at PIP scale the 8cqw
   multiplier resolves to ~27px in a 345px corner — too small for
   the rotated stamp's natural readability. Lowering the multiplier
   to 5cqw and the ceiling to 40px in PIP context shrinks the type
   so longer words land inside the rounded corner without clipping
   at the border-radius edges. The lower bound (20px) is still
   readable; the cqw curve stays smooth across PIP sizes. Solo/split
   contexts keep the original 8cqw / 64px ceiling.

   v0.26.2 — Box grew from 32% to 40% width. Push the stamp ceiling
   up in lockstep: floor 20→28 (the lower-bound 'comfortable read'
   size scales with the box), multiplier 5→9cqw (steeper curve so
   the stamp lands proportionally bigger as the corner gets wider —
   at the new 40% width, 9cqw resolves to ~39px which leaves room
   under the 56px ceiling for the stamp to feel substantial without
   crowding the corner). Padding + border-width scale up the same
   way. The stamp is the entire content of the corner here, not a
   detail inside other content — it should fill its space. */
.scene[data-comp^="pip_"] [data-anim-id="stamp-reveal"] .anim-stamp-mark {
  font-size: clamp(28px, 9cqw, 56px);
  padding: clamp(10px, 2.4cqw, 18px) clamp(16px, 4.5cqw, 32px);
  border-width: clamp(3px, 0.8cqw, 6px);
}
@keyframes anim-stamp-pop {
  60% { transform: scale(1.15) rotate(-10deg); opacity: 1; }
  100% { transform: scale(1) rotate(-8deg); opacity: 1; }
}
/* ---- Look variants (v0.26 Phase 1) ---- */
/* poster: solid gold wrapper around the stamp; stamp itself drops to
   ink (gold-on-gold would vanish). Border + text both ink for max
   contrast against the gold backdrop. The semi-transparent inner
   fill flips to a black tint at the same 0.06 alpha so it stays a
   faint highlight against the now-bright stamp interior.

   v0.28.0o — bg dropped from 100% to 80% via color-mix so master
   video shows through the 20% gap. With the .pane[data-anim-id=
   "stamp-reveal"] { background: transparent } rule from
   baseStyles.ts, master is the first paint layer and the 80%
   gold sits on top — speaker dimly visible behind a gold panel,
   matching the v28 reel's "atmospheric layer over master" intent
   ("make the 80 opacity for bg"). color-mix is supported in
   Chrome 111+ / Firefox 113+ / Safari 16.2+ (all ship dates
   pre-mid-2023, well within May 2026 baseline). The legacy
   var(--gold, #c9a23b) fallback is preserved inside the mix
   expression so the resolved colour matches the v0.27.x render
   exactly when the gold token is unset. */
[data-anim-id="stamp-reveal"][data-look="poster"] .anim-stamp {
  /* v0.28.0t — rgba fallback before color-mix. If the runtime
     parser supports color-mix() the latter declaration wins (Chrome
     111+ / Firefox 113+ / Safari 16.2+ all do). If it does NOT —
     export Chromium versions, jsdom in tests, headless renderers
     pinned to older Blink — the fallback paints at 100% gold.
     User-reported scene 2 (HIGH FASHION) showed gold panel in
     preview but no panel in export; this defends against that
     regression by giving the export pipeline a parseable bg even
     when color-mix isn't honoured. Visible delta: full-opacity
     gold instead of 80% gold over master, which is closer to the
     v0.27.x behaviour than no panel at all. */
  background: rgba(232, 180, 27, 0.8);
  background: color-mix(in srgb, var(--gold, #c9a23b) 80%, transparent);
}
[data-anim-id="stamp-reveal"][data-look="poster"] .anim-stamp-mark {
  border-color: var(--ink, #111);
  color: var(--ink, #111);
  background: rgba(0,0,0,0.06);
}
/* dark-frame: ink wrapper, gold stamp stays as-is — already designed
   for contrast against a dark backdrop. The transparent default
   wrapper becomes opaque ink so the dark surface IS the scene.

   v0.28.0o — same 80% opacity treatment as the poster look. The
   ink panel is now 80% over master; speaker is barely visible as
   a darkened silhouette behind the dark-frame stamp. */
[data-anim-id="stamp-reveal"][data-look="dark-frame"] .anim-stamp {
  /* v0.28.0t — rgba fallback before color-mix. See poster look
     above for rationale. Ink (#0A0A0A → rgb(10, 10, 10)) at 0.8
     alpha is the parsed result of color-mix(in srgb, #0A0A0A 80%,
     transparent). */
  background: rgba(10, 10, 10, 0.8);
  background: color-mix(in srgb, var(--ink, #111) 80%, transparent);
}
/* v0.28.0-v — Editorial-look stamp-reveal: 80% ink wrapper.

   Per user direction, editorial stamp-reveal now matches the
   poster look's "panel over master" treatment, just at ink
   instead of gold. User reported scene 3's split_vertical with
   editorial-on-left + poster-on-right read as "why aren't both
   panes 80% transparent?" — the eye expected symmetric paint
   under the bordered text marks. v0.28.0-v gives editorial the
   same 80% paint contract as poster + dark-frame, in a colour
   that matches the editorial mood (ink, not gold).

   Selector :not([data-look]) targets editorial-look stamps
   because the renderer omits the data-look attribute when the
   resolved look equals the card's defaultLook. stamp-reveal's
   defaultLook is "editorial" (first entry of supportedLooks),
   so editorial mode = no attribute. The :not() check is exact:
   it doesn't match poster, dark-frame, or any future look that
   gets added — only the no-attribute case.

   Specificity: this selector is (0,0,1,0) — same as the base
   [data-anim-id="stamp-reveal"] .anim-stamp rule above which
   sets "background: transparent" for ALL stamp panes. With
   equal specificity, source order wins; this rule appears
   AFTER the base rule so its background paint takes effect for
   editorial. Poster + dark-frame have higher specificity
   (0,0,2,0 — two attribute selectors) and override both. The
   cascade resolves cleanly without !important.

   Cascade with rgba fallback + color-mix mirrors the poster
   and dark-frame patterns. ink rgba (10,10,10,0.8) is what
   color-mix(in srgb, #0A0A0A 80%, transparent) resolves to
   in srgb; the second declaration overrides when the parser
   supports color-mix. The rgba paint at full 0.8 alpha is the
   safe fallback for older parsers. */
[data-anim-id="stamp-reveal"]:not([data-look]) .anim-stamp {
  background: rgba(10, 10, 10, 0.8);
  background: color-mix(in srgb, var(--ink, #111) 80%, transparent);
}

/* ════════════════════════════════════════════════════════════════
   v0.27.0 — pure-typography redesign.

   Per visual-system-1.0.md Part 7: "stamp-reveal — already strongest.
   Drop the rotation, drop the inner background tint. Just hero-tier
   type, mood color." The redesign turns the stamp from a "rotated
   bordered receipt sticker" into a "magazine pull-quote in a frame."
   Same one-word content, different reading register.

   Three changes scoped under .scene[data-fv="v27"]:
     (1) Inner background tint goes transparent (was rgba bone @ 6%).
     (2) Rotation in @keyframes drops — stamp settles flat at 1x scale.
     (3) Type uses var(--type-hero) — 84-180px range (the spec's hero
         tier). Old clamp was 28-64px which the spec correctly called
         "data-point sized," not "hero sized."

   The border + padding stay (stamp still reads as a framed mark, not
   a bare word). The snap easing on entrance also stays — the v0.26.3
   migration to var(--ease-enter-snap) was byte-identical to the
   spec's snap curve.

   v26 pieces (data-fv="v26") fall through to the legacy CSS above
   and render unchanged. Only data-fv="v27" scenes pick this block up.
   ════════════════════════════════════════════════════════════════ */
.scene[data-fv="v27"] [data-anim-id="stamp-reveal"] .anim-stamp-mark {
  font-size: var(--type-hero);
  background: transparent;
  /* @keyframes anim-stamp-pop applies its end-state via 'forwards';
     overriding 'animation-name' here with a v27-specific keyframe
     that drops rotation. Same duration / easing / fill as v26. */
  animation-name: anim-stamp-pop-v27;
}
@keyframes anim-stamp-pop-v27 {
  60%  { transform: scale(1.15); opacity: 1; }
  100% { transform: scale(1);    opacity: 1; }
}
/* PIP context in v27 keeps the same paint as solo — the v0.26.2
   bigger-corner work already gave the stamp room to live at hero
   scale; type tier handles the rest. The v26 PIP override (font-
   size cap at 56px) does NOT apply because v27 uses var(--type-hero)
   directly via the higher-specificity .scene[data-fv="v27"] selector
   above, which wins via specificity over [data-anim-id]+[data-comp]. */
`.trim(),
};

// ── 7. caption-card-bg ────────────────────────────────────────────

const CAPTION_CARD_BG: CssAnimationDef = {
  id: "caption-card-bg",
  // v0.29.0k — picker grouping category.
  category: "legacy",
  label: "Caption card background",
  description:
    "Bone-coloured full-bleed card. Caption text comes from the React overlay.",
  defaultProps: {},
  supportedLooks: ["editorial", "poster", "dark-frame", "soft-grain"],
  // v0.27.0 — flagged for replacement by the lower_third composition
  // landing in v0.27.1. The card is conceptually a "caption strip
  // background," which is a composition zone, not an animation.
  // CSS stays functional so existing pieces continue to render until
  // v0.27.1 wires the migration. Picker UI hides this entry from
  // new-scene flows.
  deprecated: true,
  supersededBy: "lower_third (composition, v0.27.1)",
  deprecationNote:
    "Replaced by the 'lower_third' composition in v0.27.1. Caption strip is a composition zone, not a card.",
  render() {
    return `<div class="anim-cap-bg"><div class="anim-cap-bg-rule"></div></div>`;
  },
  css: `
[data-anim-id="caption-card-bg"] .anim-cap-bg {
  width: 100%; height: 100%;
  background: var(--bone, #f4ede4);
  position: relative;
}
[data-anim-id="caption-card-bg"] .anim-cap-bg-rule {
  /* v0.25.4 — height of the small gold rule scales so it stays a
     visible thin underline at PIP scale (where 6px would be ~2% of
     height = barely a line) and a proper 6px slash at solo size.
     v0.25.29 — Phase 4 #7. Pre-v0.25.29 the rule sat at top:6%,
     left:8% — anchored to the upper-left corner of the bone-paper
     wrapper. The CaptionOverlay pane-rect alignment (v0.25.16)
     centres the caption text on the pane, which for caption-card-bg
     is the entire frame — caption text lands at ~50% vertical. The
     gold rule at 6% was ~44% above the caption, visually
     disconnected from it. v0.25.29 anchored the rule at top:46%
     (just above 50% pane centre) — the simpler of the two paths
     the brief offered. The richer path (read the resolved caption
     position via a CSS variable piped through wrapPane) was
     deferred to Phase 5.

     v0.26 Phase 1: the richer path is now wired. The rule reads
     --caption-y, defaulting to 50% to match v0.25.29 behaviour
     when the renderer has not pushed a per-scene value. Subtracts
     4% to pin the rule just above the centred caption block.
     wrapPane sets --caption-y on the pane wrapper when the
     renderer can resolve the caption block's resolved vertical
     position; until that resolution lands per-scene the default
     keeps existing reels visually identical. */
  position: absolute;
  top: calc(var(--caption-y, 50%) - 4%);
  left: 50%; width: 28%; height: clamp(2px, 0.6cqw, 6px);
  background: var(--gold, #c9a23b);
  transform: translateX(-50%) scaleX(0); transform-origin: center;
  animation: anim-cap-rule-in 0.6s var(--ease-enter-pop, cubic-bezier(0.25, 1.4, 0.5, 1)) forwards;
}
@keyframes anim-cap-rule-in { to { transform: translateX(-50%) scaleX(1); } }
/* ---- Look variants (v0.26 Phase 1) ---- */
/* poster: gold full-bleed background, ink rule on top. */
[data-anim-id="caption-card-bg"][data-look="poster"] .anim-cap-bg {
  background: var(--gold, #c9a23b);
}
[data-anim-id="caption-card-bg"][data-look="poster"] .anim-cap-bg-rule {
  background: var(--ink, #111);
}
/* dark-frame: ink full-bleed background, gold rule. The caption
   overlay text on dark-frame should display in bone — the React
   CaptionOverlay reads --ink for default text colour; the
   dark-frame look therefore pairs best with the v0.25.21 inverse-
   caption template. Out of scope for Phase 1 to wire that
   automatically; user picks the matching template. */
[data-anim-id="caption-card-bg"][data-look="dark-frame"] .anim-cap-bg {
  background: var(--ink, #111);
}
/* soft-grain: bone bg with grain texture; rule unchanged. */
[data-anim-id="caption-card-bg"][data-look="soft-grain"] .anim-cap-bg {
  background-image: ${SOFT_GRAIN_BG}, none;
  background-color: var(--bone, #f4ede4);
  background-blend-mode: multiply;
}
`.trim(),
};

// ── 8. letterbox-text-bg ──────────────────────────────────────────

const LETTERBOX_TEXT_BG: CssAnimationDef = {
  id: "letterbox-text-bg",
  // v0.29.0k — picker grouping category.
  category: "legacy",
  label: "Letterbox text background",
  description:
    "Black letterbox bars top and bottom; bone strip mid-frame for caption text.",
  defaultProps: {},
  /* letterbox-text-bg is too visually opinionated for look variants
     to make sense — the black bars + bone strip ARE the entire
     identity. Other looks would either keep the bars (in which case
     they are just colourising the strip, marginal value) or drop
     the bars (in which case it is no longer letterbox). Single
     look, editorial only — by design. */
  supportedLooks: ["editorial"],
  // v0.27.0 — same fate as caption-card-bg. Flagged for replacement
  // by the lower_third composition in v0.27.1. The bars + strip
  // pattern becomes a composition mode there, not a card.
  deprecated: true,
  supersededBy: "lower_third (composition, v0.27.1)",
  deprecationNote:
    "Replaced by the 'lower_third' composition with 'letterbox' framing in v0.27.1.",
  render() {
    return `<div class="anim-lbox">
  <div class="anim-lbox-bar anim-lbox-top"></div>
  <div class="anim-lbox-strip"></div>
  <div class="anim-lbox-bar anim-lbox-bottom"></div>
</div>`;
  },
  css: `
[data-anim-id="letterbox-text-bg"] .anim-lbox {
  width: 100%; height: 100%;
  background: #000;
  display: grid; grid-template-rows: 1fr auto 1fr;
}
[data-anim-id="letterbox-text-bg"] .anim-lbox-bar {
  background: #000;
  transform: scaleY(0); transform-origin: top;
  animation: anim-lbox-in 0.6s var(--ease-enter-pop, cubic-bezier(0.25, 1.4, 0.5, 1)) forwards;
}
[data-anim-id="letterbox-text-bg"] .anim-lbox-bottom { transform-origin: bottom; }
[data-anim-id="letterbox-text-bg"] .anim-lbox-strip {
  background: var(--bone, #f4ede4);
  min-height: 28%;
  transform: scaleX(0); transform-origin: center;
  animation: anim-lbox-strip-in 0.5s 250ms var(--ease-enter-pop, cubic-bezier(0.25, 1.4, 0.5, 1)) forwards;
}
@keyframes anim-lbox-in { to { transform: scaleY(1); } }
@keyframes anim-lbox-strip-in { to { transform: scaleX(1); } }
`.trim(),
};

// ── 9. data-reveal (v0.27.0 — supersedes bill-card) ───────────────
//
// The redesign of the receipt aesthetic. Per visual-system-1.0.md
// Part 7: kill the receipt mockup. The data IS the visual. No tilt,
// no dotted lines, no monospace, no "RECEIPT" header (eyebrow does
// that work). One row is the hero (auto-detected: largest amount,
// or first row, or designer-tagged via heroIndex prop). Rest are
// detail-tier supporting numbers.
//
// Prop shape is identical to bill-card's so a v0.26 piece's stored
// `cssAnimationProps` round-trip when it opts into v0.27 via the
// "Refresh design" action (lands later — see formatVersion docs).
// The `heroIndex` and `eyebrow` props are NEW in v0.27; legacy v26
// pieces with `cssAnimationId: "bill-card"` don't carry them, so
// the defaults (heroIndex=0, eyebrow="Pricing") apply when those
// pieces are upgraded. heroIndex=0 means "first row is the hero,"
// which matches the v0.26 receipt convention where the gold rate
// row was always first.

const DATA_REVEAL: CssAnimationDef = {
  id: "data-reveal",
  // v0.29.0k — picker grouping category.
  category: "general",
  label: "Data reveal",
  description:
    "Tabular data treated as editorial typography. One hero row, rest detail.",
  // v0.27.4 — tagged v27-only so the picker UI hides this card
  // from v26-format pieces (no v26 CSS path; offering it would
  // produce an unstyled fallback).
  minFormatVersion: "v27",
  defaultProps: {
    eyebrow: "Pricing",
    heroIndex: 0,
    lines: [
      { label: "Gold rate (24K)", amount: "₹6,420 /g" },
      { label: "Making charge", amount: "12%" },
      { label: "GST", amount: "3%" },
    ],
  },
  /* Mood-driven; look variants compress to two cases. The mood
     tokens (--mood-surface / --mood-text / --mood-accent) own the
     palette, so most "look" variation that bill-card needed is
     absorbed into mood selection. We expose editorial + dark-frame
     for backwards-compat with the look picker; both render via
     the same CSS, just under different mood-token defaults set
     elsewhere (or by the `data-look` selector below as a v0.27.0
     bridge while moods aren't fully wired). */
  supportedLooks: ["editorial", "dark-frame"],
  render(props) {
    const lines = (Array.isArray(props.lines) ? props.lines : []).slice(0, 5);
    const heroIndexRaw =
      typeof props.heroIndex === "number" && Number.isFinite(props.heroIndex)
        ? Math.floor(props.heroIndex)
        : 0;
    const heroIndex = Math.max(0, Math.min(heroIndexRaw, lines.length - 1));
    const eyebrow =
      typeof props.eyebrow === "string" && props.eyebrow.length > 0
        ? props.eyebrow
        : "Pricing";
    if (lines.length === 0) {
      return `<div class="card-data"><div class="card-eyebrow">${esc(eyebrow)}</div><div class="card-data-empty">Add line items.</div></div>`;
    }
    return `<div class="card-data">
  <div class="card-eyebrow">${esc(eyebrow)}</div>
  ${lines
    .map((entry, i) => {
      const o =
        typeof entry === "object" && entry !== null
          ? (entry as Record<string, unknown>)
          : {};
      const isHero = i === heroIndex;
      return `<div class="card-data-row${isHero ? " is-hero" : ""}" style="--i:${i}">
    <span class="card-data-label">${esc(o.label ?? "")}</span>
    <span class="card-data-value">${esc(o.amount ?? "")}</span>
  </div>`;
    })
    .join("")}
</div>`;
  },
  css: `
/* v0.28.0o — pane carrying data-reveal goes transparent so master
   shows through the .card-data 20% gap. Per-card (NOT global in
   baseStyles) so v26 / pieces that don't use data-reveal stay
   byte-identical. */
.pane[data-anim-id="data-reveal"] {
  background: transparent;
}
[data-anim-id="data-reveal"] .card-data {
  width: 100%; height: 100%;
  /* v0.28.0o — bg painted at 80% opacity via color-mix so master
     video shows through the 20% gap. Pairs with the data-reveal
     pane-transparent rule above — without that, the .pane base
     #000 would block master and our 80% mix would just darken
     to black. The legacy var() fallbacks
     (mood-surface → bone) remain inside the mix expression so
     the resolved colour matches v0.27.x exactly. The dark-frame
     look variant override below switches --mood-surface to
     var(--ink); this rule reads the resolved value via var() so
     the 80% treatment stays in effect for both editorial and
     dark-frame moods without duplication.
     v0.28.0t — rgba fallback added before color-mix so export
     Chromium and other parsers without color-mix support still
     paint a card surface (full-opacity bone instead of master-
     leak-through). User-reported scene 13 (data-reveal solo,
     editorial mood) showed only master with no card surface; the
     fallback fixes that case. The two-line cascade is intentional:
     first declaration sets the safe fallback, second overrides
     when color-mix parses. CSS handles the unsupported declaration
     by dropping it, leaving the rgba in effect. The rgba alpha
     0.8 matches color-mix's "80%, transparent" in srgb. */
  background: rgba(250, 247, 240, 0.8);
  background: color-mix(in srgb, var(--mood-surface, var(--bone, #f4ede4)) 80%, transparent);
  color: var(--mood-text, var(--ink, #111));
  padding: var(--space-6);
  display: flex; flex-direction: column;
  justify-content: center;
  font-family: var(--font-display, system-ui), system-ui, sans-serif;
}
[data-anim-id="data-reveal"] .card-eyebrow {
  font-size: var(--type-eyebrow);
  letter-spacing: 0.18em;
  text-transform: uppercase;
  font-weight: 600;
  opacity: 0.6;
  margin-bottom: var(--space-5);
}
[data-anim-id="data-reveal"] .card-data-row {
  display: flex; justify-content: space-between; align-items: baseline;
  padding: var(--space-3) 0;
  font-size: var(--type-detail);
  font-weight: 500;
  opacity: 0;
  animation: card-data-row-in 400ms var(--ease-enter-glide, cubic-bezier(0.25, 1.0, 0.3, 1)) forwards;
  animation-delay: calc(200ms + var(--i) * 80ms);
  /* No drawn dividers — the spacing IS the separation. */
}
[data-anim-id="data-reveal"] .card-data-row.is-hero {
  /* THE hero of the scene. Type tier hero is 84-180px range — at
     1080w solo container that lands ~150px, sized to be the visual
     punch the eye lands on first.

     v0.27.2 — animation: shorthand carries TWO animations now. The
     first (card-data-row-in) is the same opacity ramp every other
     row gets — without redeclaring it, the more-specific .is-hero
     selector would drop the row's entrance and the hero would
     never become visible. The second (hero-emphasize) is the
     spec's Act 2 4% scale-up across the hold window. They compose
     cleanly because they animate different properties (opacity vs
     transform). transform-origin centre balances the growth. */
  font-size: var(--type-hero);
  font-weight: 800;
  letter-spacing: -0.02em;
  padding: var(--space-4) 0;
  border-bottom: 0;
  animation:
    card-data-row-in 400ms var(--ease-enter-glide, cubic-bezier(0.25, 1.0, 0.3, 1)) forwards,
    hero-emphasize var(--scene-emphasize-duration, 1500ms) ease-out 300ms forwards;
  animation-delay: calc(200ms + var(--i) * 80ms), 300ms;
  transform-origin: center center;
}
[data-anim-id="data-reveal"] .card-data-row.is-hero .card-data-value {
  color: var(--mood-accent, var(--gold, #c9a23b));
}
[data-anim-id="data-reveal"] .card-data-empty {
  align-self: center; opacity: 0.4;
  font-style: italic; font-size: var(--type-detail);
}
@keyframes card-data-row-in {
  to { opacity: 1; }
}
/* Look bridge — until moods are fully wired in v0.27.1+, the
   data-look attribute switches mood tokens at the card scope so the
   existing look picker continues to work. */
[data-anim-id="data-reveal"][data-look="dark-frame"] .card-data {
  --mood-surface: var(--ink, #111);
  --mood-text: var(--bone, #f4ede4);
  /* mood-accent stays gold — the hero stat needs to pop. */
  /* v0.28.0t — rgba fallback override for dark-frame look. The
     base .card-data rule's rgba fallback is hardcoded to bone
     (250,247,240,0.8); dark-frame needs ink (10,10,10,0.8) when
     color-mix doesn't parse. The color-mix line itself reads
     --mood-surface via var() and naturally picks up the ink
     override declared on this same selector, so no second
     color-mix line is needed. The cascade order below mirrors
     the base rule: rgba first, color-mix second (same expression
     as base — re-reading var(--mood-surface) which now resolves
     to ink). */
  background: rgba(10, 10, 10, 0.8);
  background: color-mix(in srgb, var(--mood-surface, var(--bone, #f4ede4)) 80%, transparent);
}
/* PIP context — v0.27.0 PIP redesign treats data-reveal at hero tier
   in the corner too; the corner is large enough (40% width post-
   v0.26.2) to carry a real hero stat. Type tokens auto-scale via
   container queries (cqw), so the same var(--type-hero) reads
   correctly at PIP scale (~85px) and solo scale (~150px). */
.scene[data-comp^="pip_"] [data-anim-id="data-reveal"] .card-data {
  padding: var(--space-4);
}
.scene[data-comp^="pip_"] [data-anim-id="data-reveal"] .card-eyebrow {
  margin-bottom: var(--space-3);
}
.scene[data-comp^="pip_"] [data-anim-id="data-reveal"] .card-data-row:nth-child(n+5) {
  display: none;
}
`.trim(),
};

// ── 10. enumeration (v0.27.0 — supersedes numbered-list) ─────────
//
// The redesign of numbered-list. Per visual-system-1.0.md Part 7:
// the number is hero, the text is body. No left gold border
// (decoration), no "01" zero-padded numerals (typographic
// affectation). Just oversized numerals and clean text rows.
//
// Prop shape identical to numbered-list (`items: string[]`, 1..5)
// for clean round-trip on "Refresh design."

const ENUMERATION: CssAnimationDef = {
  id: "enumeration",
  // v0.29.0k — picker grouping category.
  category: "general",
  label: "Enumeration",
  description:
    "Numbered points. Number is display-tier, text is body-tier, no chrome.",
  // v0.27.4 — tagged v27-only (see data-reveal note).
  minFormatVersion: "v27",
  defaultProps: { items: ["First point", "Second point", "Third point"] },
  supportedLooks: ["editorial", "dark-frame"],
  render(props) {
    const items = asItemsArray(props.items, 5);
    if (items.length === 0) {
      return `<div class="card-enum"><div class="card-enum-empty">Add list items.</div></div>`;
    }
    return `<div class="card-enum">${items
      .map(
        (text, i) => `<div class="card-enum-row" style="--i:${i}">
  <span class="card-enum-num">${i + 1}</span>
  <span class="card-enum-text">${esc(text)}</span>
</div>`,
      )
      .join("")}</div>`;
  },
  css: `
[data-anim-id="enumeration"] .card-enum {
  width: 100%; height: 100%;
  background: var(--mood-surface, var(--bone, #f4ede4));
  color: var(--mood-text, var(--ink, #111));
  padding: var(--space-6);
  display: flex; flex-direction: column;
  justify-content: center;
  gap: var(--space-4);
  font-family: var(--font-display, system-ui), system-ui, sans-serif;
}
[data-anim-id="enumeration"] .card-enum-row {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--space-4);
  align-items: baseline;
  opacity: 0; transform: translateX(-12px);
  animation: card-enum-row-in 500ms var(--ease-enter-glide, cubic-bezier(0.25, 1.0, 0.3, 1)) forwards;
  animation-delay: calc(var(--i) * 120ms);
}
[data-anim-id="enumeration"] .card-enum-num {
  /* Display tier (54-110px range). The numeral IS the visual
     anchor; the text is its caption. No padding, no zero-pad —
     just the integer at scale. */
  font-size: var(--type-display);
  font-weight: 800;
  color: var(--mood-accent, var(--gold, #c9a23b));
  line-height: 1;
  letter-spacing: -0.04em;
  min-width: 1.4em;
}
[data-anim-id="enumeration"] .card-enum-text {
  font-size: var(--type-body);
  font-weight: 500;
  line-height: 1.2;
  /* Inherit numbered-list's overflow handling — long items wrap
     gracefully rather than punch through the pane. */
  min-width: 0; max-width: 100%;
  overflow-wrap: anywhere; word-wrap: break-word; hyphens: auto;
}
[data-anim-id="enumeration"] .card-enum-empty {
  align-self: center; opacity: 0.4;
  font-style: italic; font-size: var(--type-detail);
}
@keyframes card-enum-row-in {
  to { opacity: 1; transform: translateX(0); }
}
/* Look bridge — see data-reveal note. */
[data-anim-id="enumeration"][data-look="dark-frame"] .card-enum {
  --mood-surface: var(--ink, #111);
  --mood-text: var(--bone, #f4ede4);
}
/* PIP density cap — at 40% corner width the body type still reads,
   but four+ rows crush. Cap at 3 rows in PIP, same as v0.26.2's
   numbered-list PIP rule. */
.scene[data-comp^="pip_"] [data-anim-id="enumeration"] .card-enum {
  padding: var(--space-4);
  gap: var(--space-3);
}
.scene[data-comp^="pip_"] [data-anim-id="enumeration"] .card-enum-row:nth-child(n+4) {
  display: none;
}
`.trim(),
};

// ── 11. pull-quote (v0.27.1 — Template E content card) ───────────
//
// A magazine-style pull quote. Per visual-system-1.0.md Part 5
// Template E (Cinematic Quote / Cliffhanger): big philosophical
// line, hook, payoff. The end-card. Single italic display-tier
// line of text, optional eyebrow attribution.
//
// Use case: closing CTAs ("Aise smart videos ke liye follow kijiye"),
// hero claims that aren't quite stamp-shaped (longer than one word
// but shorter than a paragraph), opening hook lines.
//
// The card is mood-driven — the surface comes from --mood-surface,
// the text from --mood-text. v27 pieces in `editorial` mood render
// with bone bg + ink text; future moods (e.g. `editorial-grain` for
// premium / heritage feel) override via the mood tokens without
// touching this card.

const PULL_QUOTE: CssAnimationDef = {
  id: "pull-quote",
  // v0.29.0k — picker grouping category.
  category: "general",
  label: "Pull quote",
  description:
    "Single line of display-tier italic text with optional attribution. Closing CTAs, hooks, payoffs.",
  // v0.27.4 — tagged v27-only (see data-reveal note).
  minFormatVersion: "v27",
  defaultProps: {
    text: "Aise smart videos ke liye follow kijiye",
    attribution: "",
  },
  /* Mood-driven; same look-as-bridge as data-reveal / enumeration.
     editorial = bone surface + ink text (the default editorial mood).
     dark-frame = ink surface + bone text (the inverse — high
     contrast, premium feel). No `poster` variant — pull quotes work
     better against quiet surfaces; gold-on-ink at full bleed
     overpowers a contemplative line. */
  supportedLooks: ["editorial", "dark-frame"],
  render(props) {
    const text =
      typeof props.text === "string" && props.text.length > 0
        ? props.text
        : "";
    const attribution =
      typeof props.attribution === "string" ? props.attribution : "";
    if (!text) {
      return `<div class="card-pull"><div class="card-pull-empty">Add quote text.</div></div>`;
    }
    return `<div class="card-pull">
  <div class="card-pull-text is-hero">${esc(text)}</div>
  ${
    attribution
      ? `<div class="card-pull-attr">— ${esc(attribution)}</div>`
      : ""
  }
</div>`;
  },
  css: `
/* v0.28.0o — pane carrying pull-quote goes transparent so master
   shows through the .card-pull 20% gap. Per-card (NOT global in
   baseStyles) so v26 / pieces that don't use pull-quote stay
   byte-identical. */
.pane[data-anim-id="pull-quote"] {
  background: transparent;
}
[data-anim-id="pull-quote"] .card-pull {
  width: 100%; height: 100%;
  /* v0.28.0o — same 80% mix treatment as data-reveal's .card-data.
     See that comment for full reasoning.
     v0.28.0t — rgba fallback before color-mix. See data-reveal
     above for the cascade rationale. */
  background: rgba(250, 247, 240, 0.8);
  background: color-mix(in srgb, var(--mood-surface, var(--bone, #f4ede4)) 80%, transparent);
  color: var(--mood-text, var(--ink, #111));
  padding: var(--space-7);
  display: flex; flex-direction: column;
  justify-content: center; align-items: flex-start;
  font-family: var(--font-display, system-ui), system-ui, sans-serif;
  /* No max-width on the inner text — the padding handles edge
     breathing room; constraining further would create awkward
     line breaks for short quotes. */
}
[data-anim-id="pull-quote"] .card-pull-text {
  font-size: var(--type-display);
  font-weight: 500;
  font-style: italic;
  line-height: 1.18;
  letter-spacing: -0.015em;
  /* Preserve paragraph-style overflow handling — long quotes wrap
     gracefully rather than punch through the pane. */
  max-width: 100%;
  overflow-wrap: anywhere; word-wrap: break-word; hyphens: auto;
  opacity: 0; transform: translateY(12px);
  animation: card-pull-text-in 600ms var(--ease-enter-glide, cubic-bezier(0.25, 1.0, 0.3, 1)) 200ms forwards;
}
/* v0.27.2 — pull-quote text gets hero-emphasis on v27 scenes ONLY.
   The composite animation owns the transform property, so we have
   to redeclare card-pull-text-in alongside hero-emphasize.
   text-in ends at 200ms+600ms=800ms (translateY settles); emphasize
   starts at 800ms with a 700ms hold so the scale ramps after the
   text has finished arriving. The two animations target the same
   'transform' property — the second one (hero-emphasize) overrides
   only after the first finishes thanks to fill-mode 'forwards'. */
.scene[data-fv="v27"] [data-anim-id="pull-quote"] .card-pull-text.is-hero {
  animation:
    card-pull-text-in 600ms var(--ease-enter-glide, cubic-bezier(0.25, 1.0, 0.3, 1)) 200ms forwards,
    hero-emphasize var(--scene-emphasize-duration, 1500ms) ease-out 800ms forwards;
  transform-origin: left center;
}
[data-anim-id="pull-quote"] .card-pull-attr {
  margin-top: var(--space-5);
  font-size: var(--type-eyebrow);
  letter-spacing: 0.16em;
  text-transform: uppercase;
  font-weight: 600;
  opacity: 0;
  animation: card-pull-attr-in 400ms 600ms forwards;
}
[data-anim-id="pull-quote"] .card-pull-empty {
  align-self: center; opacity: 0.4;
  font-style: italic; font-size: var(--type-detail);
}
@keyframes card-pull-text-in {
  to { opacity: 1; transform: translateY(0); }
}
@keyframes card-pull-attr-in {
  to { opacity: 0.7; }
}
/* Look bridge — see data-reveal note. */
[data-anim-id="pull-quote"][data-look="dark-frame"] .card-pull {
  --mood-surface: var(--ink, #111);
  --mood-text: var(--bone, #f4ede4);
  /* v0.28.0t — rgba fallback override for dark-frame look. See
     the matching data-reveal override above for the rationale. */
  background: rgba(10, 10, 10, 0.8);
  background: color-mix(in srgb, var(--mood-surface, var(--bone, #f4ede4)) 80%, transparent);
}
/* PIP context: pull-quote works in a corner only when the quote is
   genuinely short. The display-tier type via cqw scales down with
   the corner; padding tightens via --space-4 instead of --space-7
   to keep the type from crashing into the pane edges at PIP scale. */
.scene[data-comp^="pip_"] [data-anim-id="pull-quote"] .card-pull {
  padding: var(--space-4);
  justify-content: center;
}
.scene[data-comp^="pip_"] [data-anim-id="pull-quote"] .card-pull-attr {
  margin-top: var(--space-3);
}
`.trim(),
};

// ── 12-14. v0.28.0a — anchored overlay cards (in-hand overlays) ────
//
// Three of the eight in-hand overlay variants from
// `docs/reel-in-hand-overlays.html`. The remaining five (infocard,
// polaroid, miniphone, coinstack, scroll) ship in v0.28.0b.
//
// All three cards bind to `composition: "anchored_overlay"` and gate
// to `formatVersions: ["v28"]`. Their CSS, HTML, keyframe references,
// hex values, font sizes, box-shadow stacks, and SVG path data are
// copied VERBATIM from the spec. The only translations allowed
// (per the v0.28.0a prompt):
//
//   1. The spec's `.frame.playing .ovr-…` parent-class trigger is
//      dropped entirely. The v0.27 convention is no parent-class
//      gate — animations run unconditionally with `forwards` fill,
//      and the cross-fade on `.scene` controls visual reveal. This
//      matches `forceAnimationStateAt`'s expectations (it
//      manipulates `animation-delay` directly on the element).
//
//   2. The sticker SVG path's hardcoded `fill="#E8B41B"` attribute
//      is removed; a CSS rule (`.ovr-sticker svg path { fill:
//      var(--gold); }`) supplies the fill from the v28 token
//      cascade. This is the second of the two allowed translations.
//
// Mood routing (look-bridge, Decision 3 = A): scene-level mood is
// already set on the Scene; the renderer carries `data-look` on
// the pane wrapper. For these cards we additionally consume the
// scene mood inside `render(props)` to add the `.alert` /
// `.success` / `.gold` modifier classes. The bridge decides which
// modifier; the card just renders the class the props carry.
//
// Note on the trigger class: spec lines like
//   `.scene.is-playing .ovr-statbadge { animation: ovr-drop … }`
// are translated to bare `.ovr-statbadge { animation: ovr-drop … }`
// per (1). The `.ovr` base selector sets `opacity: 0`; the
// keyframe's `forwards` fill ramps it to 1 so the card stays
// visible after the animation settles.

const ANCHORED_STATBADGE: CssAnimationDef = {
  id: "anchored_statbadge",
  // v0.29.0k — picker grouping category.
  category: "anchored",
  label: "Anchored stat badge",
  description:
    "Circular stat badge that drops in over the speaker's hand. Numeric callouts (rates, returns, percentages).",
  // v0.29.0g — formatVersions extended to include "v29" so anchored
  // cards remain available in v29 piece pickers. Architecturally
  // compatible: the .ovr-* CSS selectors have no fv guard, and the
  // v29 cascade is a strict superset of v28's (same color tokens,
  // same fonts, plus new motion verbs anchored cards don't reference).
  // Default sizing on a v29 scene gets the 1.30x boost via
  // --v29-size-mult; v28 pieces stay at 1.0x base (no multiplier
  // applied because v28 scenes don't carry data-size, so the calc()
  // `, 1` fallback resolves to base sizing).
  formatVersions: ["v28", "v29"],
  composition: "anchored_overlay",
  // v0.29.0j — `anchored_overlay` only: the .ovr-* selectors expect
  // an anchor-stage parent for `--hand-x` / `--hand-y` to resolve.
  recommendedCompositions: ["anchored_overlay"],
  defaultProps: {
    label: "— RATE —",
    num: "₹13,400",
    sub: "PER GRAM",
  },
  /* The look variants for v28 are mood-driven via the modifier
     classes (.alert, .success). Standard `data-look` pipeline isn't
     used here; we expose "editorial" as a single supported look so
     the picker doesn't render a dropdown. */
  supportedLooks: ["editorial"],
  render(props) {
    const label = typeof props.label === "string" ? props.label : "";
    const num = typeof props.num === "string" ? props.num : "";
    const sub = typeof props.sub === "string" ? props.sub : "";
    // Mood-driven modifier class. The renderer's mood→look bridge
    // (compositionRenderer.ts) doesn't translate mood into a class
    // string for these cards — instead we read a `mood` prop that
    // the template / planner sets alongside the text props.
    // `alarm` → `.alert`, `success` → `.success`, default → no
    // modifier (the gold base block).
    const moodRaw = typeof props.mood === "string" ? props.mood : "";
    const modifier =
      moodRaw === "alarm" ? " alert" : moodRaw === "success" ? " success" : "";
    const subBlock =
      sub.length > 0 ? `\n  <span class="sub">${esc(sub)}</span>` : "";
    // v0.28.0d — emit content-length class. See contentDensityClass.
    const lengthClass = contentDensityClass("anchored_statbadge", props);
    return `<div class="ovr ovr-statbadge ${lengthClass}${modifier}">
  <span class="label">${esc(label)}</span>
  <span class="num">${esc(num)}</span>${subBlock}
</div>`;
  },
  css: `
.ovr-statbadge {
  width: calc(18.2cqw * var(--v29-size-mult, 1));
  height: calc(18.2cqw * var(--v29-size-mult, 1));
  background: var(--ink);
  color: var(--gold-glow);
  border-radius: 50%;
  border: 0.52cqw solid var(--gold);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  box-shadow:
    0 1.3cqw 3.9cqw rgba(0,0,0,0.5),
    0 0 0 0.65cqw rgba(10,10,10,0.6),
    0 0 4.68cqw rgba(255,217,107,0.3);
}
.ovr-statbadge .label {
  font-family: 'JetBrains Mono', monospace;
  font-size: calc(max(10px, 1.3cqw) * var(--v29-size-mult, 1));
  letter-spacing: 0.26cqw;
  color: var(--bone-mid);
  text-transform: uppercase;
  margin-top: -0.33cqw;
}
.ovr-statbadge .num {
  font-family: 'Anton', sans-serif;
  font-size: calc(max(13px, 4.94cqw) * var(--v29-size-mult, 1));
  line-height: 0.9;
  letter-spacing: 0.08cqw;
  text-shadow: 0.33cqw 0.33cqw 0 rgba(10,10,10,0.4);
}
.ovr-statbadge .sub {
  font-family: 'Manrope', sans-serif;
  font-size: calc(max(10px, 1.3cqw) * var(--v29-size-mult, 1));
  font-weight: 800;
  letter-spacing: 0.17cqw;
  color: var(--bone);
  margin-top: -0.17cqw;
}
.ovr-statbadge.alert {
  color: var(--alert-glow);
  border-color: var(--alert);
  box-shadow:
    0 1.3cqw 3.9cqw rgba(0,0,0,0.5),
    0 0 0 0.65cqw rgba(10,10,10,0.6),
    0 0 4.68cqw rgba(255,107,114,0.3);
}
.ovr-statbadge.success {
  color: var(--success-glow);
  border-color: var(--success);
  box-shadow:
    0 1.3cqw 3.9cqw rgba(0,0,0,0.5),
    0 0 0 0.65cqw rgba(10,10,10,0.6),
    0 0 4.68cqw rgba(82,183,136,0.3);
}
/* v0.28.0d — content-length modifiers. Adjust internal text and
   line-height; the card's outer width / height stays 18.2cqw across
   all three states. .normal is the default; the class is emitted
   for explicitness in markup. */
.ovr-statbadge.tight .num { font-size: calc(max(13px, 4.2cqw) * var(--v29-size-mult, 1)); line-height: 0.85; }
.ovr-statbadge.tight .label { font-size: calc(max(10px, 1.1cqw) * var(--v29-size-mult, 1)); }
.ovr-statbadge.normal .num { font-size: calc(max(13px, 4.94cqw) * var(--v29-size-mult, 1)); line-height: 0.9; }
.ovr-statbadge.roomy .num { font-size: calc(max(13px, 5.72cqw) * var(--v29-size-mult, 1)); line-height: 0.95; }
.ovr-statbadge {
  animation: ovr-drop 0.7s cubic-bezier(0.25,1.5,0.5,1) 0.3s forwards, ovr-safety-net 0.1s linear 2s forwards;
}
`.trim(),
};

const ANCHORED_STICKER: CssAnimationDef = {
  id: "anchored_sticker",
  // v0.29.0k — picker grouping category.
  category: "anchored",
  label: "Anchored sticker",
  description:
    "Burst-shaped sticker that pops in over the speaker's hand. Single-word verdicts (FAKE, ASLI, NEW).",
  // v0.29.0g — formatVersions widened to ["v28", "v29"]; see
  // ANCHORED_STATBADGE for the rationale and the architectural-
  // compatibility argument. Same convention applies for the rest
  // of the anchored cards in this file.
  formatVersions: ["v28", "v29"],
  composition: "anchored_overlay",
  // v0.29.0j — `anchored_overlay` only: anchor-stage positioning.
  recommendedCompositions: ["anchored_overlay"],
  defaultProps: {
    text: "FAKE!",
    sub: "HALLMARK NAHI",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const text = typeof props.text === "string" ? props.text : "";
    const sub = typeof props.sub === "string" ? props.sub : "";
    const subBlock = sub.length > 0 ? `<small>${esc(sub)}</small>` : "";
    // SVG path d attribute copied character-for-character from the
    // spec's line 967–972 — 32 sub-paths forming a 16-point burst
    // rosette. Do NOT regenerate / simplify / optimise this path.
    // The hardcoded fill="#E8B41B" attribute from the spec is
    // intentionally OMITTED here; the CSS rule
    // `.ovr-sticker svg path { fill: var(--gold); }` supplies the
    // fill from the v28 token cascade.
    // v0.28.0d — content-length class on root.
    const lengthClass = contentDensityClass("anchored_sticker", props);
    return `<div class="ovr ovr-sticker ${lengthClass}">
  <svg viewBox="0 0 100 100">
    <path d="M50 4 L57 14 L68 8 L70 20 L82 18 L78 30 L90 33 L82 42 L92 50 L82 58 L90 67 L78 70 L82 82 L70 80 L68 92 L57 86 L50 96 L43 86 L32 92 L30 80 L18 82 L22 70 L10 67 L18 58 L8 50 L18 42 L10 33 L22 30 L18 18 L30 20 L32 8 L43 14 Z"/>
  </svg>
  <div class="stk-text">${esc(text)}${subBlock}</div>
</div>`;
  },
  css: `
.ovr-sticker {
  width: calc(16.9cqw * var(--v29-size-mult, 1));
  height: calc(16.9cqw * var(--v29-size-mult, 1));
  display: grid;
  place-items: center;
  filter: drop-shadow(0 1.04cqw 2.34cqw rgba(0,0,0,0.4));
}
.ovr-sticker svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.ovr-sticker svg path {
  fill: var(--gold);
}
.ovr-sticker .stk-text {
  position: relative;
  z-index: 2;
  font-family: 'Anton', sans-serif;
  font-size: calc(max(13px, 3.77cqw) * var(--v29-size-mult, 1));
  color: var(--ink);
  letter-spacing: 0.26cqw;
  text-align: center;
  line-height: 0.9;
  text-shadow: 0.17cqw 0.17cqw 0 var(--gold-glow);
}
.ovr-sticker .stk-text small {
  display: block;
  font-size: calc(max(10px, 1.3cqw) * var(--v29-size-mult, 1));
  letter-spacing: 0.17cqw;
  font-weight: 400;
  color: var(--ink);
  margin-top: 0.33cqw;
  font-family: 'Manrope', sans-serif;
}
/* v0.28.0d — content-length modifiers. */
.ovr-sticker.tight .stk-text { font-size: calc(max(13px, 3.19cqw) * var(--v29-size-mult, 1)); line-height: 0.85; }
.ovr-sticker.normal .stk-text { font-size: calc(max(13px, 3.77cqw) * var(--v29-size-mult, 1)); line-height: 0.9; }
.ovr-sticker.roomy .stk-text { font-size: calc(max(13px, 4.36cqw) * var(--v29-size-mult, 1)); line-height: 0.95; }
.ovr-sticker {
  animation: ovr-pop 0.6s cubic-bezier(0.25,1.8,0.4,1) 0.3s forwards, ovr-safety-net 0.1s linear 2s forwards;
}
`.trim(),
};

const ANCHORED_STAMP: CssAnimationDef = {
  id: "anchored_stamp",
  // v0.29.0k — picker grouping category.
  category: "anchored",
  label: "Anchored stamp",
  description:
    "Bordered stamp that rotate-scale-settles over the speaker's hand. Certifications and authority callouts (BIS, RBI, hallmark).",
  // v0.29.0g — see ANCHORED_STATBADGE.
  formatVersions: ["v28", "v29"],
  composition: "anchored_overlay",
  // v0.29.0j — `anchored_overlay` only: anchor-stage positioning.
  recommendedCompositions: ["anchored_overlay"],
  defaultProps: {
    text: "BAND!",
    sub: "RBI · 21 FEB",
    tone: "alert",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const text = typeof props.text === "string" ? props.text : "";
    const sub = typeof props.sub === "string" ? props.sub : "";
    const toneRaw = typeof props.tone === "string" ? props.tone : "alert";
    // tone === "alert" is the base block (no modifier class).
    // "success" / "gold" add the corresponding modifier.
    const modifier =
      toneRaw === "success" ? " success" : toneRaw === "gold" ? " gold" : "";
    const subBlock = sub.length > 0 ? `\n  <small>${esc(sub)}</small>` : "";
    // v0.28.0d — content-length class on root. Note: card uses
    // `.ovr-stampimpr` selector (carryover from "stamp impression"),
    // NOT `.ovr-stamp` — modifier rules below match the actual class.
    const lengthClass = contentDensityClass("anchored_stamp", props);
    return `<div class="ovr ovr-stampimpr ${lengthClass}${modifier}">${subBlock}
  <div class="stamp-text">${esc(text)}</div>
</div>`;
  },
  css: `
.ovr-stampimpr {
  width: calc(18.2cqw * var(--v29-size-mult, 1));
  padding: 1.65cqw 2.31cqw;
  background: var(--ink);
  border: 0.65cqw solid var(--alert);
  border-radius: 1.3cqw;
  text-align: center;
  box-shadow: 0.78cqw 0.78cqw 0 var(--ink), 0 0 3.64cqw rgba(230,57,70,0.4);
}
.ovr-stampimpr.success {
  border-color: var(--success);
  box-shadow: 0.78cqw 0.78cqw 0 var(--ink), 0 0 3.64cqw rgba(82,183,136,0.4);
}
.ovr-stampimpr.gold {
  border-color: var(--gold);
  box-shadow: 0.78cqw 0.78cqw 0 var(--ink), 0 0 3.64cqw rgba(232,180,27,0.4);
}
.ovr-stampimpr small {
  display: block;
  font-family: 'JetBrains Mono', monospace;
  font-size: calc(max(10px, 1.17cqw) * var(--v29-size-mult, 1));
  letter-spacing: 0.26cqw;
  color: var(--bone-mid);
  margin-bottom: 0.52cqw;
}
.ovr-stampimpr .stamp-text {
  font-family: 'Anton', sans-serif;
  font-size: calc(max(13px, 3.64cqw) * var(--v29-size-mult, 1));
  color: var(--alert-glow);
  letter-spacing: 0.33cqw;
  line-height: 0.9;
  text-shadow: 0 0 1.69cqw rgba(255,107,114,0.4);
}
.ovr-stampimpr.success .stamp-text {
  color: var(--success-glow);
  text-shadow: 0 0 1.69cqw rgba(82,183,136,0.4);
}
.ovr-stampimpr.gold .stamp-text {
  color: var(--gold-glow);
  text-shadow: 0 0 1.69cqw rgba(255,217,107,0.4);
}
/* v0.28.0d — content-length modifiers. v0.29.0i — measurement
   heuristic for stamp now lives in contentDensityClass; the .tight /
   .roomy rules below are live (text > 8 → tight, ≤ 4 → roomy). */
.ovr-stampimpr.tight .stamp-text { font-size: calc(max(13px, 3.09cqw) * var(--v29-size-mult, 1)); line-height: 0.85; }
.ovr-stampimpr.normal .stamp-text { font-size: calc(max(13px, 3.64cqw) * var(--v29-size-mult, 1)); line-height: 0.9; }
.ovr-stampimpr.roomy .stamp-text { font-size: calc(max(13px, 4.19cqw) * var(--v29-size-mult, 1)); line-height: 0.95; }
.ovr-stampimpr {
  animation: ovr-stamp 0.5s cubic-bezier(0.25,1.8,0.5,1) 0.3s forwards, ovr-safety-net 0.1s linear 2s forwards;
}
`.trim(),
};

// ── 15. v0.28.0b — anchored_infocard (in-hand overlay 4 of 8) ────
//
// Editorial dashboard card. Number + 5-bar trend chart + italic
// caption. Drives "data tells a story" content (CAGR, growth-rate,
// historical performance). The card pops in via ovr-pop, then the
// 5 bars grow staggered (0.9s, 1.0s, 1.1s, 1.2s, 1.3s after scene
// start) so the chart "draws" itself.
//
// Per spec line 396-443 + line 918-932. CSS verbatim. Each :nth-
// child(N) bar is its own animation rule (not a multi-value
// animation on one element) so forceAnimationStateAt freezes each
// bar independently per export frame.
//
// Note: chartHeights is a 5-element array of 0-100 percentages.
// Padding/truncation in the render fn handles malformed input —
// the CSS :nth-child rules are fixed at 5, so emitting fewer or
// more bars would break the visual.

const ANCHORED_INFOCARD: CssAnimationDef = {
  id: "anchored_infocard",
  // v0.29.0k — picker grouping category.
  category: "anchored",
  label: "Anchored info card",
  description:
    "Editorial dashboard card with number, 5-bar trend chart, and italic caption. Number + trend content (CAGR, growth-rate, historical performance).",
  // v0.29.0g — see ANCHORED_STATBADGE.
  formatVersions: ["v28", "v29"],
  composition: "anchored_overlay",
  // v0.29.0j — `anchored_overlay` only: anchor-stage positioning.
  recommendedCompositions: ["anchored_overlay"],
  defaultProps: {
    icon: "↑",
    label: "5YR · CAGR",
    num: "14%",
    numSub: "p.a.",
    chartHeights: [30, 50, 65, 80, 100],
    cap: "Gold beat Nifty 5 saal",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const icon = typeof props.icon === "string" ? props.icon : "↑";
    const label = typeof props.label === "string" ? props.label : "";
    const num = typeof props.num === "string" ? props.num : "";
    const numSub = typeof props.numSub === "string" ? props.numSub : "";
    const cap = typeof props.cap === "string" ? props.cap : "";
    // Pad / truncate chartHeights to exactly 5 — the CSS :nth-child
    // rules are fixed at 5, so emitting any other count breaks
    // visual layout.
    const rawHeights = Array.isArray(props.chartHeights)
      ? (props.chartHeights as unknown[]).filter(
          (h): h is number => typeof h === "number" && Number.isFinite(h),
        )
      : [];
    const last = rawHeights.length > 0 ? rawHeights[rawHeights.length - 1] : 50;
    const heights = [0, 1, 2, 3, 4].map((i) =>
      Math.max(0, Math.min(100, rawHeights[i] ?? last)),
    );
    const numSubBlock =
      numSub.length > 0 ? `<span> ${esc(numSub)}</span>` : "";
    // v0.28.0d — content-length class (defaults 'normal' for infocard).
    const lengthClass = contentDensityClass("anchored_infocard", props);
    return `<div class="ovr ovr-infocard ${lengthClass}">
  <div class="ic-head">
    <div class="ic-icon">${esc(icon)}</div>
    <span class="ic-label">${esc(label)}</span>
  </div>
  <div class="ic-num">${esc(num)}${numSubBlock}</div>
  <div class="ic-bars">
    <span class="ic-bar" style="height: ${heights[0]}%;"></span>
    <span class="ic-bar" style="height: ${heights[1]}%;"></span>
    <span class="ic-bar" style="height: ${heights[2]}%;"></span>
    <span class="ic-bar" style="height: ${heights[3]}%;"></span>
    <span class="ic-bar" style="height: ${heights[4]}%;"></span>
  </div>
  <div class="ic-cap">${esc(cap)}</div>
</div>`;
  },
  css: `
.ovr-infocard {
  width: calc(22.1cqw * var(--v29-size-mult, 1));
  padding: 1.69cqw 2.08cqw;
  background: var(--ink);
  color: var(--bone);
  border-radius: 1.69cqw;
  border: 0.33cqw solid var(--gold);
  box-shadow: 0 1.3cqw 3.77cqw rgba(0,0,0,0.5), 0 0 0 0.52cqw rgba(10,10,10,0.5);
}
.ovr-infocard .ic-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1.04cqw;
}
.ovr-infocard .ic-icon {
  width: 3.12cqw;
  height: 3.12cqw;
  background: var(--gold);
  color: var(--ink);
  border-radius: 0.65cqw;
  display: grid;
  place-items: center;
  font-family: 'Anton', sans-serif;
  font-size: calc(max(13px, 2.08cqw) * var(--v29-size-mult, 1));
}
.ovr-infocard .ic-label {
  font-family: 'JetBrains Mono', monospace;
  font-size: calc(max(10px, 1.3cqw) * var(--v29-size-mult, 1));
  letter-spacing: 0.17cqw;
  color: var(--gold);
  text-transform: uppercase;
}
.ovr-infocard .ic-num {
  font-family: 'Anton', sans-serif;
  font-size: calc(max(13px, 3.77cqw) * var(--v29-size-mult, 1));
  color: var(--gold-glow);
  line-height: 1;
  letter-spacing: 0.05cqw;
  margin-bottom: 0.65cqw;
}
.ovr-infocard .ic-num span {
  font-size: calc(max(10px, 1.82cqw) * var(--v29-size-mult, 1));
  opacity: 0.7;
  font-weight: 400;
}
.ovr-infocard .ic-bars {
  display: flex;
  align-items: flex-end;
  height: 3.77cqw;
  gap: 0.52cqw;
  margin-bottom: 0.65cqw;
}
.ovr-infocard .ic-bar {
  flex: 1;
  background: linear-gradient(180deg, var(--gold-glow), var(--gold-deep));
  border-radius: 0.33cqw 0.33cqw 0 0;
  transform-origin: bottom;
  transform: scaleY(0);
}
.ovr-infocard .ic-cap {
  font-family: 'Fraunces', serif;
  font-style: italic;
  font-size: calc(max(10px, 1.56cqw) * var(--v29-size-mult, 1));
  color: var(--bone-mid);
  line-height: 1.3;
}
/* v0.28.0d — content-length modifiers. v0.29.0i — measurement
   heuristic for infocard now lives in contentDensityClass (num +
   numSub combined length); the .tight / .roomy rules below are live. */
.ovr-infocard.tight .ic-num { font-size: calc(max(13px, 3.2cqw) * var(--v29-size-mult, 1)); line-height: 0.85; }
.ovr-infocard.normal .ic-num { font-size: calc(max(13px, 3.77cqw) * var(--v29-size-mult, 1)); line-height: 1; }
.ovr-infocard.roomy .ic-num { font-size: calc(max(13px, 4.34cqw) * var(--v29-size-mult, 1)); line-height: 1.05; }
.ovr-infocard {
  animation: ovr-pop 0.6s cubic-bezier(0.25,1.7,0.4,1) 0.3s forwards, ovr-safety-net 0.1s linear 2s forwards;
}
.ovr-infocard .ic-bar:nth-child(1) { animation: ic-grow 0.3s ease 0.9s forwards; }
.ovr-infocard .ic-bar:nth-child(2) { animation: ic-grow 0.3s ease 1.0s forwards; }
.ovr-infocard .ic-bar:nth-child(3) { animation: ic-grow 0.3s ease 1.1s forwards; }
.ovr-infocard .ic-bar:nth-child(4) { animation: ic-grow 0.3s ease 1.2s forwards; }
.ovr-infocard .ic-bar:nth-child(5) { animation: ic-grow 0.3s ease 1.3s forwards; }
`.trim(),
};

// ── 16. v0.28.0b — anchored_polaroid (in-hand overlay 5 of 8) ────
//
// Photo-card with handwritten caption. Materializes via ovr-mat
// (fade + scale + blur-clear). Two render modes:
//   - Placeholder (no image prop): gradient bg + portrait silhouette
//     via ::after. Spec demo uses this mode.
//   - Image (image prop provided): real user image as background;
//     ::after suppressed via .has-image modifier.
// Per spec line 445-471 + line 948-951.

const ANCHORED_POLAROID: CssAnimationDef = {
  id: "anchored_polaroid",
  // v0.29.0k — picker grouping category.
  category: "anchored",
  label: "Anchored polaroid",
  description:
    "Photo-card with handwritten caption. Image content (user-uploaded jewelry photos, screenshots).",
  // v0.29.0g — see ANCHORED_STATBADGE.
  formatVersions: ["v28", "v29"],
  composition: "anchored_overlay",
  // v0.29.0j — `anchored_overlay` only: anchor-stage positioning.
  recommendedCompositions: ["anchored_overlay"],
  defaultProps: {
    caption: "22K Kundan necklace",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const caption = typeof props.caption === "string" ? props.caption : "";
    const image = typeof props.image === "string" ? props.image : "";
    const hasImage = image.length > 0;
    // v0.28.0d — content-length class on root.
    const lengthClass = contentDensityClass("anchored_polaroid", props);
    if (hasImage) {
      // Image-mode: .has-image modifier suppresses the placeholder
      // ::after silhouette and the .pl-img background-image carries
      // the real photo. The url() value is HTML-escaped via esc()
      // — escapes quotes / angle brackets but the URL itself stays
      // intact for browser parsing.
      return `<div class="ovr ovr-polaroid has-image ${lengthClass}">
  <div class="pl-img" style="background-image: url('${esc(image)}');"></div>
  <div class="pl-cap">${esc(caption)}</div>
</div>`;
    }
    // Placeholder-mode: spec's gradient + portrait silhouette via
    // ::after rendering automatically.
    return `<div class="ovr ovr-polaroid ${lengthClass}">
  <div class="pl-img"></div>
  <div class="pl-cap">${esc(caption)}</div>
</div>`;
  },
  css: `
.ovr-polaroid {
  width: calc(20.8cqw * var(--v29-size-mult, 1));
  padding: 1.04cqw 1.04cqw 3.84cqw;
  background: #FAF7F0;
  border-radius: 0.72cqw;
  box-shadow: 0 1.69cqw 4.16cqw rgba(0,0,0,0.5), 0 0 0 0.17cqw rgba(0,0,0,0.05);
}
.ovr-polaroid .pl-img {
  width: 100%;
  aspect-ratio: 1;
  background:
    radial-gradient(circle at 60% 40%, rgba(232,180,27,0.4), transparent 50%),
    linear-gradient(135deg, #5b3a17, #2a1808);
  position: relative;
  border-radius: 0.33cqw;
}
.ovr-polaroid .pl-img::after {
  content: '';
  position: absolute;
  inset: 25% 20% 15%;
  background: radial-gradient(circle at 50% 35%, #d4a543 0%, #a87c1f 60%, transparent 80%);
  border-radius: 50%;
  filter: blur(0.33cqw);
  opacity: 0.7;
}
.ovr-polaroid.has-image .pl-img {
  background-size: cover;
  background-position: center;
}
.ovr-polaroid.has-image .pl-img::after {
  display: none;
}
.ovr-polaroid .pl-cap {
  font-family: 'Fraunces', serif;
  font-style: italic;
  font-size: calc(max(10px, 1.63cqw) * var(--v29-size-mult, 1));
  color: #333;
  text-align: center;
  margin-top: 1.04cqw;
  letter-spacing: 0.03cqw;
}
/* v0.28.0d — content-length modifiers. Inert at v0.28.0d. */
.ovr-polaroid.tight .pl-cap { font-size: calc(max(10px, 1.38cqw) * var(--v29-size-mult, 1)); line-height: 0.95; }
.ovr-polaroid.normal .pl-cap { font-size: calc(max(10px, 1.63cqw) * var(--v29-size-mult, 1)); }
.ovr-polaroid.roomy .pl-cap { font-size: calc(max(10px, 1.87cqw) * var(--v29-size-mult, 1)); line-height: 1.05; }
.ovr-polaroid {
  animation: ovr-mat 0.7s cubic-bezier(0.5,0.5,0.5,1) 0.3s forwards, ovr-safety-net 0.1s linear 2s forwards;
}
`.trim(),
};

// ── 17. v0.28.0b — anchored_miniphone (in-hand overlay 6 of 8) ───
//
// Phone-frame mockup with structured rate-ticker UI inside.
// Header (app label) + rate (large number) + 6-bar mini chart +
// CTA button. Slides up from below the hand via ovr-slideUp.
//
// Per spec line 497-535 + line 988-1002. Rate-ticker mode ONLY in
// v0.28.0b — generic image-in-phone (e.g., "WhatsApp screenshot")
// is a future variant that probably belongs to v0.29's
// `phone_mockup` cookbook pattern.
//
// Note: chartHeights is a 6-element array (NOT 5 like infocard) —
// the spec's HTML markup has 6 chart bars per ticker.

const ANCHORED_MINIPHONE: CssAnimationDef = {
  id: "anchored_miniphone",
  // v0.29.0k — picker grouping category.
  category: "anchored",
  label: "Anchored miniphone",
  description:
    "Phone-frame mockup with structured rate-ticker (header + rate + chart + CTA). App / website / broker references with numeric content.",
  // v0.29.0g — see ANCHORED_STATBADGE.
  formatVersions: ["v28", "v29"],
  composition: "anchored_overlay",
  // v0.29.0j — `anchored_overlay` only: anchor-stage positioning.
  recommendedCompositions: ["anchored_overlay"],
  defaultProps: {
    appLabel: "GOLD ETF",
    rate: "₹13,400",
    trend: "↑",
    chartHeights: [30, 45, 38, 60, 70, 90],
    cta: "Invest ₹100",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const appLabel = typeof props.appLabel === "string" ? props.appLabel : "";
    const rate = typeof props.rate === "string" ? props.rate : "";
    const trend = typeof props.trend === "string" ? props.trend : "";
    const cta = typeof props.cta === "string" ? props.cta : "";
    // 6-bar chart — pad / truncate to exactly 6.
    const rawHeights = Array.isArray(props.chartHeights)
      ? (props.chartHeights as unknown[]).filter(
          (h): h is number => typeof h === "number" && Number.isFinite(h),
        )
      : [];
    const last = rawHeights.length > 0 ? rawHeights[rawHeights.length - 1] : 50;
    const heights = [0, 1, 2, 3, 4, 5].map((i) =>
      Math.max(0, Math.min(100, rawHeights[i] ?? last)),
    );
    const trendBlock =
      trend.length > 0 ? `<small> ${esc(trend)}</small>` : "";
    // v0.28.0d — content-length class on root (defaults 'normal').
    const lengthClass = contentDensityClass("anchored_miniphone", props);
    return `<div class="ovr ovr-miniphone ${lengthClass}">
  <div class="mp-screen">
    <div class="mp-head">${esc(appLabel)}</div>
    <div class="mp-rate">${esc(rate)}${trendBlock}</div>
    <div class="mp-chart">
      <span style="height: ${heights[0]}%"></span>
      <span style="height: ${heights[1]}%"></span>
      <span style="height: ${heights[2]}%"></span>
      <span style="height: ${heights[3]}%"></span>
      <span style="height: ${heights[4]}%"></span>
      <span style="height: ${heights[5]}%"></span>
    </div>
    <div class="mp-cta">${esc(cta)}</div>
  </div>
</div>`;
  },
  css: `
.ovr-miniphone {
  width: calc(13cqw * var(--v29-size-mult, 1));
  aspect-ratio: 9/19;
  background: var(--ink);
  border-radius: 2.41cqw;
  border: 0.33cqw solid #1F1F1F;
  box-shadow: 0 1.69cqw 3.77cqw rgba(0,0,0,0.55), inset 0 0 0 0.17cqw rgba(232,180,27,0.15);
  position: relative;
  overflow: hidden;
}
.ovr-miniphone::before {
  content: '';
  position: absolute;
  top: 0.65cqw;
  left: 50%;
  transform: translateX(-50%);
  width: 36%;
  height: 1.04cqw;
  background: #000;
  border-radius: 100px;
  z-index: 5;
}
.ovr-miniphone .mp-screen {
  position: absolute;
  inset: 2.21cqw 0.72cqw 0.72cqw;
  background: linear-gradient(180deg, #161616, #0a0a0a);
  border-radius: 1.69cqw;
  padding: 1.04cqw 0.85cqw;
  display: flex;
  flex-direction: column;
  gap: 0.65cqw;
}
.ovr-miniphone .mp-head {
  font-family: 'JetBrains Mono', monospace;
  font-size: calc(max(10px, 1.04cqw) * var(--v29-size-mult, 1));
  letter-spacing: 0.09cqw;
  color: var(--gold);
  display: flex;
  gap: 0.33cqw;
  align-items: center;
}
.ovr-miniphone .mp-head::before {
  content: '';
  width: 0.65cqw;
  height: 0.65cqw;
  background: var(--gold);
  border-radius: 50%;
}
.ovr-miniphone .mp-rate {
  font-family: 'Anton', sans-serif;
  font-size: calc(max(13px, 2.21cqw) * var(--v29-size-mult, 1));
  color: var(--gold-glow);
  line-height: 0.95;
  letter-spacing: 0.05cqw;
}
.ovr-miniphone .mp-rate small {
  font-size: calc(max(10px, 1.04cqw) * var(--v29-size-mult, 1));
  color: var(--success-glow);
}
.ovr-miniphone .mp-chart {
  flex: 1;
  display: flex;
  align-items: flex-end;
  gap: 0.17cqw;
}
.ovr-miniphone .mp-chart span {
  flex: 1;
  background: linear-gradient(180deg, var(--gold-glow), var(--gold-deep));
  border-radius: 0.17cqw;
}
.ovr-miniphone .mp-cta {
  background: var(--gold);
  color: var(--ink);
  font-family: 'Manrope', sans-serif;
  font-size: calc(max(10px, 0.91cqw) * var(--v29-size-mult, 1));
  font-weight: 800;
  letter-spacing: 0.09cqw;
  text-align: center;
  padding: 0.34cqw;
  border-radius: 0.34cqw;
  text-transform: uppercase;
}
/* v0.28.0d — content-length modifiers. Inert at v0.28.0d. */
.ovr-miniphone.tight .mp-rate { font-size: calc(max(13px, 1.89cqw) * var(--v29-size-mult, 1)); line-height: 0.9; }
.ovr-miniphone.normal .mp-rate { font-size: calc(max(13px, 2.21cqw) * var(--v29-size-mult, 1)); line-height: 0.95; }
.ovr-miniphone.roomy .mp-rate { font-size: calc(max(13px, 2.55cqw) * var(--v29-size-mult, 1)); line-height: 1; }
.ovr-miniphone {
  animation: ovr-slideUp 0.7s cubic-bezier(0.25,1.5,0.5,1) 0.3s forwards, ovr-safety-net 0.1s linear 2s forwards;
}
`.trim(),
};

// ── 18. v0.28.0b — anchored_coinstack (in-hand overlay 7 of 8) ───
//
// Stack of gold coins with a money-amount label above. Each coin
// drops sequentially (0.3s, 0.5s, 0.7s, 0.9s, 1.1s) creating a
// "money piling up" effect. Label fades in at 1.4s after the
// stack settles.
//
// Per spec line 537-585 + line 1018-1025. Single-stack only —
// `layers[]` was aspirational in the dev context but the spec
// ships one stack with one summary label. Multi-tier money-flow
// is a future card.
//
// SPEC CSS DEVIATION: the spec source has `:nth-child(1)` through
// `:nth-child(5)` for coin positioning, but the spec's HTML puts
// `<coin-label>` as the first child — so the spec demo's first
// coin is unstyled (no `bottom` rule) and visually broken. We
// shifted indices to `:nth-child(2)` through `:nth-child(6)` so
// they actually target the coins. Bug-fix, not redesign. See
// CHANGELOG-v0.28.0b.md.
//
// `count` is clamped 1-5; if user gives more, truncate. Render
// emits `count` `<div class="coin">` elements; the CSS positions
// them at increasing `bottom` values so they visually stack.

const ANCHORED_COINSTACK: CssAnimationDef = {
  id: "anchored_coinstack",
  // v0.29.0k — picker grouping category.
  category: "anchored",
  label: "Anchored coin stack",
  description:
    "Stack of gold coins with money-amount label. Multi-row money flow content (monthly investment, savings accumulation).",
  // v0.29.0g — see ANCHORED_STATBADGE.
  formatVersions: ["v28", "v29"],
  composition: "anchored_overlay",
  // v0.29.0j — `anchored_overlay` only: anchor-stage positioning.
  recommendedCompositions: ["anchored_overlay"],
  defaultProps: {
    count: 5,
    label: "+ ₹47,000",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const label = typeof props.label === "string" ? props.label : "";
    // Clamp count to 1-5. The CSS has fixed positions for
    // :nth-child(2) through (6); rendering more than 5 coins would
    // leave them unpositioned and visually piled at bottom: 0.
    const rawCount =
      typeof props.count === "number" && Number.isFinite(props.count)
        ? Math.floor(props.count)
        : 5;
    const count = Math.max(1, Math.min(5, rawCount));
    const coins = Array.from({ length: count }, () => `  <div class="coin"></div>`).join("\n");
    // v0.28.0d — content-length class on root (defaults 'normal').
    const lengthClass = contentDensityClass("anchored_coinstack", props);
    return `<div class="ovr ovr-coinstack ${lengthClass}">
  <span class="coin-label">${esc(label)}</span>
${coins}
</div>`;
  },
  css: `
.ovr-coinstack {
  width: calc(11.7cqw * var(--v29-size-mult, 1));
  height: calc(16.71cqw * var(--v29-size-mult, 1));
  position: relative;
}
.ovr-coinstack .coin {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  width: calc(10.72cqw * var(--v29-size-mult, 1));
  height: calc(2.34cqw * var(--v29-size-mult, 1));
  background: radial-gradient(ellipse at 50% 30%, var(--gold-glow), var(--gold) 60%, var(--gold-deep));
  border-radius: 50%;
  border: 0.17cqw solid rgba(184,134,11,0.6);
  box-shadow:
    inset 0 -0.52cqw 0.65cqw rgba(0,0,0,0.3),
    inset 0 0.33cqw 0.33cqw rgba(255,255,255,0.5),
    0 0.65cqw 1.69cqw rgba(0,0,0,0.3);
  opacity: 0;
}
.ovr-coinstack .coin::before {
  content: '₹';
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -55%);
  font-family: 'Anton', sans-serif;
  font-size: calc(max(10px, 1.82cqw) * var(--v29-size-mult, 1));
  color: rgba(0,0,0,0.5);
}
.ovr-coinstack .coin:nth-child(2) { bottom: 0; }
.ovr-coinstack .coin:nth-child(3) { bottom: 1.82cqw; }
.ovr-coinstack .coin:nth-child(4) { bottom: 3.71cqw; }
.ovr-coinstack .coin:nth-child(5) { bottom: 5.53cqw; }
.ovr-coinstack .coin:nth-child(6) { bottom: 7.35cqw; }
.ovr-coinstack { opacity: 1; }
.ovr-coinstack .coin:nth-child(2) { animation: coin-drop 0.5s cubic-bezier(0.5,1.4,0.5,1) 0.3s forwards; }
.ovr-coinstack .coin:nth-child(3) { animation: coin-drop 0.5s cubic-bezier(0.5,1.4,0.5,1) 0.5s forwards; }
.ovr-coinstack .coin:nth-child(4) { animation: coin-drop 0.5s cubic-bezier(0.5,1.4,0.5,1) 0.7s forwards; }
.ovr-coinstack .coin:nth-child(5) { animation: coin-drop 0.5s cubic-bezier(0.5,1.4,0.5,1) 0.9s forwards; }
.ovr-coinstack .coin:nth-child(6) { animation: coin-drop 0.5s cubic-bezier(0.5,1.4,0.5,1) 1.1s forwards; }
.ovr-coinstack .coin-label {
  position: absolute;
  top: -3.71cqw;
  left: 50%;
  transform: translateX(-50%);
  font-family: 'Anton', sans-serif;
  font-size: calc(max(13px, 2.34cqw) * var(--v29-size-mult, 1));
  color: var(--gold-glow);
  white-space: nowrap;
  text-shadow: 0.33cqw 0.33cqw 0 var(--ink);
  opacity: 0;
}
.ovr-coinstack .coin-label {
  animation: coin-lab 0.4s ease 1.4s forwards;
}
/* v0.28.0d — content-length modifiers. Inert at v0.28.0d. */
.ovr-coinstack.tight .coin-label { font-size: calc(max(13px, 1.99cqw) * var(--v29-size-mult, 1)); }
.ovr-coinstack.normal .coin-label { font-size: calc(max(13px, 2.34cqw) * var(--v29-size-mult, 1)); }
.ovr-coinstack.roomy .coin-label { font-size: calc(max(13px, 2.69cqw) * var(--v29-size-mult, 1)); }
`.trim(),
};

// ── 19. v0.28.0b — anchored_scroll (in-hand overlay 8 of 8) ──────
//
// Paper scroll / parchment with title + body + optional rotated
// stamp. Unfolds via ovr-unfold (perspective rotateX) then the
// stamp settles via sc-stmp at 1.2s.
//
// Per spec line 587-633 + line 1041-1045. Drives authority /
// rule / history content (RBI notice, government decree,
// regulatory announcement).
//
// Special: the `body` prop allows inline `<span class="hl">…</span>`
// markup for emphasis (red highlighted phrase). The render fn
// inserts body as raw HTML — does NOT escape — because the user
// provides the markup deliberately in the script editor. This is
// a deliberate trust boundary: the script editor is the user's
// own workspace. Other props ARE escaped (title, stamp).

const ANCHORED_SCROLL: CssAnimationDef = {
  id: "anchored_scroll",
  // v0.29.0k — picker grouping category.
  category: "anchored",
  label: "Anchored scroll",
  description:
    "Paper scroll / parchment with title, body, and optional rotated stamp. Authority / rule / history content (RBI notices, decrees).",
  // v0.29.0g — see ANCHORED_STATBADGE.
  formatVersions: ["v28", "v29"],
  composition: "anchored_overlay",
  // v0.29.0j — `anchored_overlay` only: anchor-stage positioning.
  recommendedCompositions: ["anchored_overlay"],
  defaultProps: {
    title: "RBI NOTICE",
    body: 'SGB scheme <span class="hl">discontinued</span> with effect from 21 Feb 2024. No further releases.',
    stamp: "BAND",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const title = typeof props.title === "string" ? props.title : "";
    // body is raw HTML — NOT escaped. Trust boundary: script editor.
    const body = typeof props.body === "string" ? props.body : "";
    const stamp = typeof props.stamp === "string" ? props.stamp : "";
    const stampBlock =
      stamp.length > 0 ? `\n  <div class="sc-stamp">${esc(stamp)}</div>` : "";
    // v0.28.0d — content-length class on root.
    const lengthClass = contentDensityClass("anchored_scroll", props);
    return `<div class="ovr ovr-scroll ${lengthClass}">
  <div class="sc-title">${esc(title)}</div>
  <div class="sc-body">${body}</div>${stampBlock}
</div>`;
  },
  css: `
.ovr-scroll {
  width: calc(22.1cqw * var(--v29-size-mult, 1));
  height: calc(11.9cqw * var(--v29-size-mult, 1));
  background: linear-gradient(180deg, #faf2dc, #e8d5a0);
  border-radius: 0.65cqw;
  box-shadow: 0 1.69cqw 3.77cqw rgba(0,0,0,0.5);
  position: relative;
  padding: 1.37cqw 2.02cqw;
}
.ovr-scroll::before, .ovr-scroll::after {
  content: '';
  position: absolute;
  top: -0.52cqw;
  bottom: -0.52cqw;
  width: 0.72cqw;
  background: linear-gradient(180deg, var(--gold-deep), #6b4d0c);
  border-radius: 0.33cqw;
}
.ovr-scroll::before { left: -0.52cqw; }
.ovr-scroll::after { right: -0.52cqw; }
.ovr-scroll .sc-title {
  font-family: 'Anton', sans-serif;
  font-size: calc(max(13px, 1.89cqw) * var(--v29-size-mult, 1));
  letter-spacing: 0.09cqw;
  color: var(--ink);
  line-height: 1;
  margin-bottom: 0.65cqw;
}
.ovr-scroll .sc-body {
  font-family: 'Fraunces', serif;
  font-style: italic;
  font-size: calc(max(10px, 1.3cqw) * var(--v29-size-mult, 1));
  color: #4a3815;
  line-height: 1.35;
}
.ovr-scroll .sc-body .hl {
  background: rgba(230,57,70,0.25);
  padding: 0 0.33cqw;
  font-style: normal;
  font-weight: 700;
}
.ovr-scroll .sc-stamp {
  position: absolute;
  bottom: -1.04cqw;
  right: -1.37cqw;
  background: var(--alert);
  color: var(--bone);
  font-family: 'Anton', sans-serif;
  font-size: calc(max(10px, 1.56cqw) * var(--v29-size-mult, 1));
  letter-spacing: 0.17cqw;
  padding: 0.33cqw 1.04cqw;
  border-radius: 0.52cqw;
  border: 0.17cqw solid var(--bone);
  transform: rotate(8deg);
  box-shadow: 0.33cqw 0.33cqw 0 rgba(0,0,0,0.4);
  opacity: 0;
}
/* v0.28.0d — content-length modifiers. .sc-body length drives
   density (short body → roomy with breathing line-height; long body
   → tight with smaller font and tighter line-height). */
.ovr-scroll.tight .sc-body { font-size: calc(max(10px, 1.1cqw) * var(--v29-size-mult, 1)); line-height: 1.2; }
.ovr-scroll.normal .sc-body { font-size: calc(max(10px, 1.3cqw) * var(--v29-size-mult, 1)); line-height: 1.35; }
.ovr-scroll.roomy .sc-body { font-size: calc(max(10px, 1.49cqw) * var(--v29-size-mult, 1)); line-height: 1.45; }
.ovr-scroll {
  animation: ovr-unfold 0.7s cubic-bezier(0.25,1.3,0.5,1) 0.3s forwards, ovr-safety-net 0.1s linear 2s forwards;
}
.ovr-scroll .sc-stamp {
  animation: sc-stmp 0.4s cubic-bezier(0.25,1.8,0.5,1) 1.2s forwards;
}
`.trim(),
};

// ════════════════════════════════════════════════════════════════
// v0.29.0c — Cookbook patterns (P01, P11)
//
// First two cookbook cards. Both bind to composition: "solo" (full-
// frame card, master video occluded) and gate to formatVersions:
// ["v29"]. CSS values copied from the cookbook with three
// systematic conversions:
//
//   - Pixel font sizes → existing :root type tokens
//     (--type-hero / --type-eyebrow). The cookbook's 64px stat is
//     a hero-tier statement; --type-hero clamps 84px-180px so the
//     export-pipeline 1080w pane reads at 151px and the 380w
//     preview reads at 84px (legible at both).
//   - Pixel paddings/margins → cqw units. cqw = 1% of the .pane's
//     inline size. The .scene[data-composition="solo"] establishes
//     a container-query context (declared in baseStyles.ts).
//   - Cookbook's `.bst--alert` / `.stmp-stage--alert` modifier
//     classes → renderer-emitted `data-status-mood` attribute on
//     the scene root. Cards self-scope via
//     `[data-status-mood="alert"] [data-anim-id="…"]` ancestor
//     selectors. This decouples status-treatment from card
//     internals — templates set Scene.statusMood (parser-lifted
//     from templateInputs.statusMood); cards just listen for the
//     attribute. The "gold" / undefined default needs no
//     attribute-scoped rule; the card's base CSS IS the gold
//     treatment.
//
// All v29 tokens consumed below (--bg-stat-*, --bg-stamp-*,
// --glow-*-*, --shadow-hard, --font-editorial) live under
// `.scene[data-fv="v29"]` per v0.29.0a/b. Cards rendered outside
// a v29 scene context resolve those variables to undefined and
// fall back to transparent/inherit — visible failure mode, not a
// silent corruption. The v29-only formatVersions gate (and the
// picker / planner gating that follows from it) is the operative
// guard against this happening in practice.
// ════════════════════════════════════════════════════════════════

const BIGSTAT_TAKEOVER: CssAnimationDef = {
  id: "bigstat-takeover",
  // v0.29.0k — picker grouping category.
  category: "cookbook",
  label: "Big stat takeover (P01)",
  description:
    "Cookbook P01 — full-frame stat takeover. One hero number with editorial label and bold sub. Stat slams in via stampSlam; label and sub fade up. Status palette (gold/alert/success) drives background and glow.",
  formatVersions: ["v29"],
  // v0.29.0j — `solo` only: full-canvas takeover. Secondary panes
  // would clip the hero stat block; the card is designed to fill
  // the whole frame.
  recommendedCompositions: ["solo"],
  defaultProps: {
    label: "— 2026 KA RATE —",
    stat: "₹13,400",
    sub: "PER GRAM · GOLD",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const label = typeof props.label === "string" ? props.label : "";
    const stat = typeof props.stat === "string" ? props.stat : "";
    const sub = typeof props.sub === "string" ? props.sub : "";
    // v0.29.0d — content-aware sizing. The bucket is keyed off
    // `stat` (the hero element); label and sub stay at their fixed
    // tokens. Empty / missing stat collapses to "medium" so the
    // card still has a sensible default.
    const lenBucket = bucketTextLength(stat);
    const labelBlock =
      label.length > 0
        ? `\n  <span class="bst-label">${esc(label)}</span>`
        : "";
    const subBlock =
      sub.length > 0 ? `\n  <span class="bst-sub">${esc(sub)}</span>` : "";
    return `<div class="bst" data-text-length="${lenBucket}">${labelBlock}
  <span class="bst-stat">${esc(stat)}</span>${subBlock}
</div>`;
  },
  css: `
.bst {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  text-align: center;
  padding: 4cqw 2.5cqw;
  background: var(--bg-stat-gold);
}
[data-status-mood="alert"] [data-anim-id="bigstat-takeover"] .bst {
  background: var(--bg-stat-alert);
}
[data-status-mood="success"] [data-anim-id="bigstat-takeover"] .bst {
  background: var(--bg-stat-success);
}
.bst-label {
  font-family: var(--font-editorial);
  font-style: italic;
  font-size: var(--type-eyebrow);
  letter-spacing: 0.18cqw;
  text-transform: uppercase;
  color: var(--gold-glow);
  margin-bottom: 0.7cqw;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 0.9s forwards;
}
[data-status-mood="alert"] [data-anim-id="bigstat-takeover"] .bst-label {
  color: var(--alert-glow);
}
[data-status-mood="success"] [data-anim-id="bigstat-takeover"] .bst-label {
  color: var(--success-glow);
}
.bst-stat {
  font-family: 'Anton', sans-serif;
  font-size: var(--type-hero);
  line-height: 0.9;
  letter-spacing: 0.13cqw;
  color: var(--gold-glow);
  text-shadow: 0.37cqw 0.37cqw 0 var(--ink), 0 0 2.78cqw var(--glow-gold-soft);
  opacity: 0;
  transform: rotate(-25deg) scale(2);
  animation: v29-stampSlam 0.6s cubic-bezier(0.25,1.7,0.4,1) 0.2s forwards;
}
[data-status-mood="alert"] [data-anim-id="bigstat-takeover"] .bst-stat {
  color: var(--alert-glow);
  text-shadow: 0.37cqw 0.37cqw 0 var(--ink), 0 0 2.78cqw var(--glow-alert-soft);
}
[data-status-mood="success"] [data-anim-id="bigstat-takeover"] .bst-stat {
  color: var(--success-glow);
  text-shadow: 0.37cqw 0.37cqw 0 var(--ink), 0 0 2.78cqw var(--glow-success-soft);
}
/* v0.29.0d — content-aware sizing. Default (data-text-length="medium")
   keeps the existing var(--type-hero) clamp. Short content gets
   bigger; long content gets smaller. Status-mood ancestor selectors
   above continue to apply unchanged — they swap color / glow but
   not font-size, so the cascade composes cleanly. The bucket
   selector uses .bst[data-text-length="…"] which has the same
   specificity tier as the base .bst-stat rule and overrides only
   font-size; the status-mood ancestor selectors override color +
   text-shadow on a different selector path, so both axes co-exist
   without conflict. */
.bst[data-text-length="short"] .bst-stat {
  font-size: clamp(140px, 22cqw, 260px);
}
.bst[data-text-length="long"] .bst-stat {
  font-size: clamp(60px, 10cqw, 110px);
}
.bst-sub {
  font-family: 'Manrope', sans-serif;
  font-size: var(--type-eyebrow);
  font-weight: 800;
  letter-spacing: 0.23cqw;
  text-transform: uppercase;
  color: var(--bone);
  margin-top: 0.93cqw;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 1.1s forwards;
}
`.trim(),
};

const STAMP_VERDICT: CssAnimationDef = {
  id: "stamp-verdict",
  // v0.29.0k — picker grouping category.
  category: "cookbook",
  label: "Stamp verdict (P11)",
  description:
    "Cookbook P11 — full-frame stamp verdict. Single big stamp word (Anton, ink fill, accent border) with optional sub label. A radial conic-gradient burst rotates behind the stamp. Stamp slams in via stampSlam.",
  formatVersions: ["v29"],
  // v0.29.0j — `solo` only: full-canvas takeover. The conic-gradient
  // radiate behind the stamp expects to fill the whole frame; in a
  // split or PIP pane the rotating burst gets cropped.
  recommendedCompositions: ["solo"],
  defaultProps: {
    text: "BIS HALLMARKED",
    sub: "CERTIFIED",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const text = typeof props.text === "string" ? props.text : "";
    const sub = typeof props.sub === "string" ? props.sub : "";
    // v0.29.0d — content-aware sizing. Bucket keyed off `text` (the
    // hero stamp element); attribute lives on `.stmp-stage` (outer
    // container) so the descendant selector reads cleanly:
    //   .stmp-stage[data-text-length="short"] .stmp-block { … }
    // The sub <small> stays at its fixed --type-eyebrow token.
    const lenBucket = bucketTextLength(text);
    const subBlock = sub.length > 0 ? `<small>${esc(sub)}</small>` : "";
    return `<div class="stmp-stage" data-text-length="${lenBucket}">
  <span class="stmp-radiate"></span>
  <div class="stmp-block">${subBlock}${esc(text)}</div>
</div>`;
  },
  css: `
.stmp-stage {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-stamp-gold);
  overflow: hidden;
}
[data-status-mood="alert"] [data-anim-id="stamp-verdict"] .stmp-stage {
  background: var(--bg-stamp-alert);
}
[data-status-mood="success"] [data-anim-id="stamp-verdict"] .stmp-stage {
  background: var(--bg-stamp-success);
}
.stmp-stage::before {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 50% 35%, #3a2c10, #2a1f0a 60%, transparent 80%);
  filter: blur(0.74cqw);
  opacity: 0.3;
}
.stmp-radiate {
  position: absolute;
  width: 200%;
  height: 200%;
  top: 50%;
  left: 50%;
  background: repeating-conic-gradient(from 0deg, transparent 0deg 8deg, rgba(232,180,27,0.1) 8deg 16deg);
  transform: translate(-50%, -50%) scale(0.3);
  opacity: 0;
  z-index: 0;
  animation:
    stmp-vrd-rad 1s ease 0.6s forwards,
    stmp-vrd-spin 20s linear 1s infinite;
}
[data-status-mood="alert"] [data-anim-id="stamp-verdict"] .stmp-radiate {
  background: repeating-conic-gradient(from 0deg, transparent 0deg 8deg, rgba(230,57,70,0.08) 8deg 16deg);
}
[data-status-mood="success"] [data-anim-id="stamp-verdict"] .stmp-radiate {
  background: repeating-conic-gradient(from 0deg, transparent 0deg 8deg, rgba(82,183,136,0.08) 8deg 16deg);
}
@keyframes stmp-vrd-rad {
  to { transform: translate(-50%, -50%) scale(1); opacity: 1; }
}
@keyframes stmp-vrd-spin {
  from { transform: translate(-50%, -50%) scale(1) rotate(0); }
  to   { transform: translate(-50%, -50%) scale(1) rotate(360deg); }
}
.stmp-block {
  position: relative;
  z-index: 2;
  background: var(--ink);
  font-family: 'Anton', sans-serif;
  font-size: var(--type-display);
  line-height: 0.85;
  letter-spacing: 0.23cqw;
  padding: 1.48cqw 2.22cqw;
  border-radius: 0.74cqw;
  box-shadow: var(--shadow-hard);
  transform: rotate(-25deg) scale(2);
  opacity: 0;
  text-align: center;
  color: var(--gold-glow);
  border: 0.37cqw solid var(--gold);
  text-shadow: 0 0 1.67cqw var(--glow-gold-strong);
  animation: v29-stampSlam 0.5s cubic-bezier(0.25,1.8,0.5,1) 0.3s forwards;
}
[data-status-mood="alert"] [data-anim-id="stamp-verdict"] .stmp-block {
  color: var(--alert-glow);
  border-color: var(--alert);
  text-shadow: 0 0 1.67cqw var(--glow-alert-strong);
}
[data-status-mood="success"] [data-anim-id="stamp-verdict"] .stmp-block {
  color: var(--success-glow);
  border-color: var(--success);
  text-shadow: 0 0 1.67cqw var(--glow-success-strong);
}
/* v0.29.0d — content-aware sizing for the verdict block. Default
   (data-text-length="medium") keeps var(--type-display). Short
   verdicts ("WIN", "BAN") render bigger; long verdicts
   ("URGENT — LIMITED 48HR") render smaller without overflow. The
   attribute lives on .stmp-stage (outer container) per render() —
   the descendant selector targets .stmp-block (the actual stamp
   typography). Status-mood overrides above target color / border /
   text-shadow on .stmp-block via a different selector path, so
   both axes co-exist without conflict. */
.stmp-stage[data-text-length="short"] .stmp-block {
  font-size: clamp(80px, 14cqw, 160px);
}
.stmp-stage[data-text-length="long"] .stmp-block {
  font-size: clamp(36px, 6cqw, 70px);
}
.stmp-block small {
  display: block;
  font-size: var(--type-eyebrow);
  letter-spacing: 0.28cqw;
  color: var(--bone-mid);
  margin-bottom: 0.37cqw;
  font-weight: 400;
}
`.trim(),
};

// ════════════════════════════════════════════════════════════════
// v0.29.0e — Pattern 02 Speaker + Bottom Panel.
//
// Two cookbook cards land together. Both render the bottom-half
// portion of the cookbook's P02 layout: a dark panel with a tab
// pill, a 2-line title, and 3 numbered rows or bullets. The TOP
// half (master video face-cam) is supplied by the surrounding
// composition — these cards bind to `split_horizontal` at the
// template layer with `master_video` as the primary pane and the
// card as the secondary pane. The cards themselves stay
// composition-agnostic at the def level (no `composition` field)
// so the formatVersions gate is the only library-level constraint.
//
// Both variants share 80% of CSS — the panel container, tab
// pill, and title typography. Variant-specific CSS (numbered
// rows for math, bulleted points for bullets) is concatenated
// after the shared block. The renderer's on-demand CSS
// collection emits the shared block once per card-id usage; if
// both variants land on different scenes of the same piece, the
// shared CSS is included twice — acceptable redundancy (~30 lines
// duplicated in a ~50KB document; cosmetic dedup isn't worth a
// second collection step).
//
// Motion verbs are reused from v0.29.0a:
//   - v29-slideUp drives the panel rising from the bottom edge.
//   - v29-fadeUp staggers the tab → title → rows/bullets.
// No new keyframes, so RENDERER_VERSION stays at 6 (added cards
// don't need cache invalidation; the marker check runs per-piece
// off RENDERER_VERSION + the card's own CSS hash).
//
// Status palette (gold / alert / success) is NOT wired here.
// Cookbook P02 uses gold accents only, with optional per-row
// `.win` green for the math variant. That's a per-row prop
// (`row${i}Win`), not a per-scene status. STATUS_MOOD_AWARE_CARDS
// in SceneCard.tsx is NOT extended for these cards; the picker
// stays gated to bigstat / stamp.
// ════════════════════════════════════════════════════════════════

/**
 * v0.29.0e — Shared CSS for the two P02 cookbook cards
 * (bottom-panel-math and bottom-panel-bullets). The panel
 * container, tab pill, and title styling live here; the variant-
 * specific row/bullet CSS is appended in each card def.
 *
 * Cookbook source CSS (lines 391-451 of reel-design-cookbook) uses
 * literal pixel values (16px, 11.5px, etc.) inside a preview
 * iframe. Reelchain renders into a 1080-wide pane, so px values
 * convert via the ratio 1cqw ≈ 10.8px to preserve cookbook
 * proportions across the bigger render canvas:
 *   16px → 1.48cqw (panel padding-top, font-size of .num)
 *   18px → 1.67cqw (panel padding-right, font-size of .pnl-title)
 *   11.5px → 1.07cqw (font-size of .pnl-row, .pnl-bul)
 *   14px → 1.30cqw (font-size of .b-num)
 *   10px → 0.93cqw (font-size of .pnl-tab, .lab)
 *   8px → 0.74cqw (gap, padding-x of .pnl-tab)
 *   6px → 0.56cqw (dot size, border-radius)
 *   5px → 0.46cqw (dot margin-top)
 *   4px → 0.37cqw (border-top width, padding-y of .pnl-tab,
 *                  margin-bottom of .pnl-row)
 *   22px → 2.04cqw (negative top of .pnl-tab)
 *   12px → 1.11cqw (margin-bottom of .pnl-title)
 *   1.5px → 0.139cqw (letter-spacing of .pnl-tab)
 *   0.5px → 0.046cqw (letter-spacing of .num, .pnl-title)
 *
 * Cookbook deviation: the cookbook has `.pnl-bot { height: 48% }`
 * with the panel positioned absolutely inside `.pnl-stage`. Here
 * the card renders into the bottom pane of a `split_horizontal`
 * composition, which already provides a 50% high pane container.
 * The `height: 100%` here makes the panel fill its pane (the 50%
 * vs 48% delta is visually negligible and avoids a new
 * compositionRenderer plumbing path).
 *
 * Motion: the cookbook uses `transition: transform 0.5s ...` driven
 * by a `.frame.playing` ancestor class flip. The renderer here
 * doesn't have an equivalent class-flip lifecycle, so we use a
 * forwards animation on `v29-slideUp` instead. Same end-state
 * (translateY(0)), same easing curve. The animation fires
 * immediately on mount; the cookbook fires on play. For
 * Reelchain's preview/export the difference is invisible — the
 * scene is already in its "playing" state when the renderer
 * paints.
 */
const P02_SHARED_CSS = `
.pnl-bot {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 100%;
  background: linear-gradient(180deg, var(--ink), #1F1F1F);
  padding: 1.48cqw 1.67cqw;
  border-top: 0.37cqw solid var(--gold);
  display: flex;
  flex-direction: column;
  justify-content: center;
  transform: translateY(100%);
  animation: v29-slideUp 0.5s cubic-bezier(0.5, 1.4, 0.5, 1) forwards;
  z-index: 2;
}
.pnl-tab {
  position: absolute;
  top: -2.04cqw;
  left: 1.48cqw;
  background: var(--gold);
  color: var(--ink);
  font-family: 'Anton', sans-serif;
  font-size: calc(0.93cqw * var(--v29-size-mult, 1));
  letter-spacing: 0.139cqw;
  padding: 0.37cqw 0.93cqw;
  border-radius: 0.56cqw 0.56cqw 0 0;
  opacity: 0;
  animation: v29-fadeUp 0.35s ease 0.45s forwards;
}
.pnl-title {
  font-family: 'Anton', sans-serif;
  font-size: calc(1.67cqw * var(--v29-size-mult, 1));
  line-height: 0.95;
  letter-spacing: 0.046cqw;
  color: var(--bone);
  margin-bottom: 1.11cqw;
  margin-top: 0;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 0.65s forwards;
}
`;

const BOTTOM_PANEL_MATH: CssAnimationDef = {
  id: "bottom-panel-math",
  // v0.29.0k — picker grouping category.
  category: "cookbook",
  label: "Bottom panel — math (P02)",
  description:
    "Cookbook P02 (math variant) — Speaker + Bottom Panel. Master video face-cam fills the top half (supplied by split_horizontal composition); a dark panel slides up from the bottom carrying a tab pill, a 2-line title, and up to 3 numbered rows. Each row pairs a hero number (Anton, gold-glow or success-glow if marked .win) with a small label (Manrope). Rows fade up in stagger. Used for before/after math, returns, multiplier reveals.",
  formatVersions: ["v29"],
  // v0.29.0j — `split_horizontal` only: the panel slides up from the
  // bottom edge of the bottom pane, with the master-video face-cam
  // expected in the top pane. In `solo` the panel covers the
  // speaker; in `anchored_overlay` the slide-up CSS has no pane
  // boundary to anchor against.
  recommendedCompositions: ["split_horizontal"],
  defaultProps: {
    tab: "FACT 01",
    title: "8 SAAL MEIN<br>4.7X RETURN",
    row1Num: "₹2,800",
    row1Lab: "2017 issue",
    row1Win: false,
    row2Num: "₹13,400",
    row2Lab: "today",
    row2Win: true,
    row3Num: "= 4.7X",
    row3Lab: "tax-free",
    row3Win: true,
  },
  supportedLooks: ["editorial"],
  render(props) {
    const tab = typeof props.tab === "string" ? props.tab : "";
    const title = typeof props.title === "string" ? props.title : "";
    // Title accepts <br> markup verbatim (cookbook precedent for
    // line-break placement). Other content is HTML-escaped via esc().
    const rows: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const num = props[`row${i}Num`];
      const lab = props[`row${i}Lab`];
      const win = props[`row${i}Win`];
      if (typeof num !== "string" || num.length === 0) continue;
      const winClass = win === true ? " win" : "";
      const labText = typeof lab === "string" ? lab : "";
      rows.push(
        `<div class="pnl-row"><span class="num${winClass}">${esc(num)}</span><span class="lab">${esc(labText)}</span></div>`,
      );
    }
    const tabBlock = tab ? `<span class="pnl-tab">${esc(tab)}</span>` : "";
    const titleBlock = title ? `<h4 class="pnl-title">${title}</h4>` : "";
    // v0.29.0i — content-density class on the panel root. The
    // .pnl-bot.tight / .normal / .roomy modifier rules below scale
    // the row's hero number font-size, mirroring the .ovr-CARDNAME
    // pattern used by the 8 anchored cards. Bucket measures title
    // length (the most variable hero text in this variant).
    const lengthClass = contentDensityClass("bottom-panel-math", props);
    return `<div class="pnl-bot ${lengthClass}" data-mode="math">${tabBlock}${titleBlock}${rows.join("")}</div>`;
  },
  css: (P02_SHARED_CSS + `
/* P02 math variant — numbered rows. */
.pnl-row {
  font-family: 'Manrope', sans-serif;
  font-size: calc(1.07cqw * var(--v29-size-mult, 1));
  display: flex;
  gap: 0.74cqw;
  align-items: baseline;
  margin-bottom: 0.37cqw;
  opacity: 0;
  color: var(--bone-dim);
}
.pnl-row .num {
  font-family: 'Anton', sans-serif;
  font-size: calc(1.48cqw * var(--v29-size-mult, 1));
  color: var(--gold-glow);
  letter-spacing: 0.046cqw;
}
.pnl-row .num.win {
  color: var(--success-glow);
}
.pnl-row .lab {
  font-size: calc(0.93cqw * var(--v29-size-mult, 1));
  opacity: 0.75;
}
.pnl-row:nth-of-type(1) { animation: v29-fadeUp 0.4s ease 0.85s forwards; }
.pnl-row:nth-of-type(2) { animation: v29-fadeUp 0.4s ease 1.05s forwards; }
.pnl-row:nth-of-type(3) { animation: v29-fadeUp 0.4s ease 1.25s forwards; }
/* v0.29.0i — content-density modifiers. Long titles overflow the
   panel's available width at the base 1.48cqw; tight buckets shrink
   the hero number 15%, roomy grows it 15%. Composes with
   --v29-size-mult so SizePicker still scales uniformly on top. */
.pnl-bot.tight .pnl-row .num { font-size: calc(1.26cqw * var(--v29-size-mult, 1)); line-height: 0.85; }
.pnl-bot.normal .pnl-row .num { font-size: calc(1.48cqw * var(--v29-size-mult, 1)); }
.pnl-bot.roomy .pnl-row .num { font-size: calc(1.70cqw * var(--v29-size-mult, 1)); line-height: 1.0; }
`).trim(),
};

const BOTTOM_PANEL_BULLETS: CssAnimationDef = {
  id: "bottom-panel-bullets",
  // v0.29.0k — picker grouping category.
  category: "cookbook",
  label: "Bottom panel — bullets (P02)",
  description:
    "Cookbook P02 (bullets variant) — Speaker + Bottom Panel. Master video face-cam fills the top half (supplied by split_horizontal composition); a dark panel slides up carrying a tab pill, a 2-line title, and up to 3 numbered bulleted points. Each bullet has a gold dot leader and a numbered prefix (Anton). Bullets fade up in stagger. Used for checklists, rules, '3 things to do' lists.",
  formatVersions: ["v29"],
  // v0.29.0j — `split_horizontal` only: same bottom-pane anchoring
  // as the math variant. See note on BOTTOM_PANEL_MATH.
  recommendedCompositions: ["split_horizontal"],
  defaultProps: {
    tab: "3 RULES",
    title: "HALLMARK<br>KAISE CHECK",
    bullet1: "BIS logo dekho",
    bullet2: "HUID number scan",
    bullet3: "Caratage stamp confirm",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const tab = typeof props.tab === "string" ? props.tab : "";
    const title = typeof props.title === "string" ? props.title : "";
    const bullets: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const text = props[`bullet${i}`];
      if (typeof text !== "string" || text.length === 0) continue;
      bullets.push(
        `<div class="pnl-bul"><span class="b-num">${i}.</span>${esc(text)}</div>`,
      );
    }
    const tabBlock = tab ? `<span class="pnl-tab">${esc(tab)}</span>` : "";
    const titleBlock = title ? `<h4 class="pnl-title">${title}</h4>` : "";
    // v0.29.0i — content-density class on the panel root. Bucket
    // measures bullet count: 3 active bullets renders normal,
    // ≤2 renders roomy (more breathing room per bullet). The >3
    // tight branch is unreachable today (renderer caps at 3 slots)
    // but kept for forward-compat with future bullets variants.
    const lengthClass = contentDensityClass("bottom-panel-bullets", props);
    return `<div class="pnl-bot ${lengthClass}" data-mode="bullets">${tabBlock}${titleBlock}${bullets.join("")}</div>`;
  },
  css: (P02_SHARED_CSS + `
/* P02 bullets variant — numbered bulleted points. */
.pnl-bul {
  display: flex;
  gap: 0.74cqw;
  align-items: flex-start;
  font-family: 'Manrope', sans-serif;
  font-size: calc(1.07cqw * var(--v29-size-mult, 1));
  color: var(--bone-dim);
  margin-bottom: 0.56cqw;
  line-height: 1.35;
  opacity: 0;
}
.pnl-bul::before {
  content: '';
  width: 0.56cqw;
  height: 0.56cqw;
  background: var(--gold);
  border-radius: 50%;
  margin-top: 0.46cqw;
  flex-shrink: 0;
  box-shadow: 0 0 0.74cqw rgba(232,180,27,0.6);
}
.pnl-bul .b-num {
  font-family: 'Anton', sans-serif;
  font-size: calc(1.30cqw * var(--v29-size-mult, 1));
  color: var(--gold-glow);
  margin-right: 0.37cqw;
}
.pnl-bul:nth-of-type(1) { animation: v29-fadeUp 0.4s ease 0.85s forwards; }
.pnl-bul:nth-of-type(2) { animation: v29-fadeUp 0.4s ease 1.05s forwards; }
.pnl-bul:nth-of-type(3) { animation: v29-fadeUp 0.4s ease 1.25s forwards; }
/* v0.29.0i — content-density modifiers. Tight bucket scales the
   bullet body 15% smaller (forward-compat for >3 bullets); roomy
   scales 15% larger for 1-2 bullet panels. Composes with
   --v29-size-mult so SizePicker still scales uniformly on top. */
.pnl-bot.tight .pnl-bul { font-size: calc(0.91cqw * var(--v29-size-mult, 1)); line-height: 1.2; }
.pnl-bot.normal .pnl-bul { font-size: calc(1.07cqw * var(--v29-size-mult, 1)); }
.pnl-bot.roomy .pnl-bul { font-size: calc(1.23cqw * var(--v29-size-mult, 1)); line-height: 1.45; }
`).trim(),
};

// ════════════════════════════════════════════════════════════════
// v0.31.0a — P04 Side-by-side cookbook patterns
// ════════════════════════════════════════════════════════════════
//
// Two cards covering the cookbook's P04 spine pattern:
//   - `sidebyside-numbers` — per-pane tag + label + hero num + sub
//   - `sidebyside-proscons` — per-pane tag + label + up to 3 bullets
//
// Both render inside one half of a `split_vertical` composition.
// Each pane carries its own `css_animation` instance with its own
// props, so the user (or planner) sets per-side `mood`
// (alert/success/neutral) independently. The architectural pattern
// is INSTANCE-level mood — the prop lives on the card itself, not
// on the scene root. Compare with bigstat-takeover / stamp-verdict,
// which read the scene-level `data-status-mood` attribute the
// renderer emits: that pattern would paint BOTH panes the same
// colour, contradicting the cookbook's red-vs-green split. So the
// P04 cards intentionally don't read `data-status-mood`; they
// drive palette off the per-card `[data-mood="..."]` attribute
// they emit themselves.
//
// Precedent: anchored_statbadge uses a similar per-card mood prop
// (its `.alert` / `.success` modifier class). The shape here is
// `[data-mood="alert"]` instead of a class string — same idea, just
// closer to the renderer's status-mood attribute convention.
//
// Entrance stagger: the compositionRenderer doesn't emit a
// `data-pane="..."` attribute on pane wrappers (only
// `data-pane-bg`), but it DOES emit class names — every pane is
// `<div class="pane pane-primary">` or `<div class="pane
// pane-secondary">`. The stagger selectors therefore use those
// class names: `.pane-primary .sbs` fires at 0.3s, `.pane-secondary
// .sbs` at 0.45s. (Earlier draft of this phase planned to use
// `[data-pane="..."]`; the renderer survey before writing code
// found the attribute wasn't actually emitted.)
//
// Status-palette wiring: P04 cards do NOT enter
// STATUS_MOOD_AWARE_CARDS in SceneCard.tsx. The scene-wide
// StatusMoodPicker would paint both panes the same colour, which
// contradicts the design. Per-pane mood is edited via the
// `CssAnimPropsForm` inline editors (one per pane, since each
// pane carries its own css_animation instance).
//
// Verdict ✓: when `winner: true`, a green-glow check mark slams in
// at 1.4s via v29-stampSlam. The ✓ colour is universally green
// regardless of pane mood — cookbook is consistent on this. At most
// one pane per scene should set `winner: true`; the cards don't
// enforce this (the template is also passive).

/**
 * v0.31.0a — Shared CSS for the two P04 side-by-side cookbook cards
 * (sidebyside-numbers and sidebyside-proscons). The pane container,
 * tag eyebrow, 2-line label, verdict overlay, and entrance stagger
 * live here; variant-specific content-row CSS is appended in each
 * card def.
 *
 * px → cqw conversion: in `split_vertical`, each pane is half of
 * the 1080-wide scene = 540px. The `.pane` element sets
 * `container-type: inline-size` (baseStyles.ts), so 1cqw inside a
 * pane ≈ 5.4px. Cookbook source uses literal pixel values; the
 * conversions below preserve cookbook proportions across the bigger
 * pane width.
 *
 * v0.31.0g — base factor bump (+33% on text). The v0.31.0a values
 * (computed against the 540px pane reference) read as visually
 * under-filled at the v29 default 1.30x multiplier — eyebrow
 * ~11.7px, label ~23px on a 1080 export. Cookbook reference
 * compositions imply ~15px / ~28px / ~50px at default scale, so
 * every text factor scales up so the medium (1.0x) render now
 * matches what the pre-bump big (1.30x) used to produce. Spatial
 * factors (padding, gap, margin, letter-spacing, border-radius,
 * shadow offset) stay untouched — the visual gap is text density
 * specifically. The `.sbs-verdict` width/height stay at 4.44cqw;
 * only its glyph (font-size) bumps.
 *
 *                                 pre-0g    post-0g
 *   .sbs-tag                      1.67cqw → 2.22cqw   (eyebrow)
 *   .sbs-label                    3.33cqw → 4.40cqw   (2-line headline)
 *   .sbs-num-stat                 5.56cqw → 7.04cqw   (hero number)
 *   .sbs-num-sub                  1.67cqw → 2.22cqw   (caps bold under hero)
 *   .sbs-bul li                   2.04cqw → 2.59cqw   (bullet body)
 *   .sbs-verdict (font-size only) 2.96cqw → 3.40cqw   (✓ glyph)
 *   18px / 16px / 30px / 12px / 9px / 11px / 1.5px /
 *   0.5px / 8px (letter-spacing, padding, margin)      — unchanged
 *
 * v0.31.0g — content-aware sizing. The `.sbs` element gains a
 * `data-text-length` attribute (short / medium / long) emitted by
 * each variant's render fn (numbers buckets on `num`, pros-cons
 * buckets on `label`). The shared bucketTextLength() function from
 * v0.29.0d (thresholds: ≤6 short, ≥15 long) is reused — P04's
 * content centroids (nums 4–10 chars, labels 3–20 chars) sit
 * cleanly inside those bounds. Bucket rules live next to their
 * base rules: `.sbs-label` overrides in this shared block (both
 * cards have labels), `.sbs-num-stat` overrides in the numbers
 * variant CSS (proscons doesn't have a hero number, and the
 * v0.31.0a smoke asserts `.sbs-num-stat` does NOT appear in
 * PROSCONS.css).
 *
 * Motion: the cookbook uses `v29-slideUp` for the pane container,
 * `v29-fadeUp` for the tag/label/content rows, and `v29-stampSlam`
 * for the verdict ✓. All three keyframes already live in
 * baseStyles.ts — no new keyframes needed.
 *
 * Tokens: the `*-deep` background tokens (`--alert-deep`,
 * `--success-deep`) don't currently exist in baseStyles.ts; the
 * shared CSS references them via `var(--alert-deep, #2a0a0a)` so
 * the CSS fallback kicks in until those tokens land. The
 * `*-glow` accent tokens (`--alert-glow`, `--success-glow`) do
 * exist and are used directly.
 */
const P04_SHARED_CSS = `
.sbs {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  padding: 1.48cqw;
  background: var(--ink);
  color: var(--bone);
  text-align: center;
  opacity: 0;
  animation: v29-slideUp 0.4s cubic-bezier(0.5, 1.4, 0.5, 1) forwards;
}
/* Per-pane entrance stagger — relies on pane wrapper class names
   emitted by compositionRenderer.ts (.pane-primary / .pane-secondary).
   The left pane fires at 0.3s; the right pane follows at 0.45s,
   giving the cookbook's "left, then right" rhythm. */
.pane-primary .sbs { animation-delay: 0.3s; }
.pane-secondary .sbs { animation-delay: 0.45s; }

.sbs[data-mood="alert"] {
  background: var(--alert-deep, #2a0a0a);
}
.sbs[data-mood="success"] {
  background: var(--success-deep, #0a1f0a);
}
.sbs[data-mood="neutral"] {
  background: var(--ink);
}

.sbs-tag {
  font-family: 'Fraunces', serif;
  font-style: italic;
  /* v0.31.0g — was 1.67cqw; bumped to land ~12px at medium (1.0x),
     ~15.6px at the v29 default big (1.30x). */
  font-size: calc(2.22cqw * var(--v29-size-mult, 1));
  text-transform: uppercase;
  letter-spacing: 0.28cqw;
  color: var(--gold);
  opacity: 0;
  animation: v29-fadeUp 0.35s ease 0.5s forwards;
  margin-bottom: 1.48cqw;
}
.sbs[data-mood="alert"] .sbs-tag { color: var(--alert-glow); }
.sbs[data-mood="success"] .sbs-tag { color: var(--success-glow); }

.sbs-label {
  font-family: 'Anton', sans-serif;
  /* v0.31.0g — was 3.33cqw; bumped to land ~23.8px at medium,
     ~30.9px at default big. The two-line headline reads as
     comfortably dominant against the tag eyebrow and the hero
     number now. */
  font-size: calc(4.40cqw * var(--v29-size-mult, 1));
  line-height: 1.0;
  letter-spacing: 0.09cqw;
  color: var(--bone);
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 0.7s forwards;
  margin-bottom: 2.22cqw;
}

.sbs-verdict {
  position: absolute;
  top: 1.85cqw;
  right: 1.85cqw;
  width: 4.44cqw;
  height: 4.44cqw;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--success-glow);
  color: var(--ink);
  font-family: 'Anton', sans-serif;
  /* v0.31.0g — glyph only: was 2.96cqw; bumped to 3.40cqw so the
     ✓ fills the circle more proportionally (0.77 ratio vs prior
     0.67). Width/height stay 4.44cqw — the circle itself is
     correctly sized. */
  font-size: calc(3.40cqw * var(--v29-size-mult, 1));
  border-radius: 50%;
  box-shadow: 0 0.37cqw 0.93cqw rgba(0,0,0,0.4);
  opacity: 0;
  transform: scale(0) rotate(-15deg);
  animation: v29-stampSlam 0.4s cubic-bezier(0.25, 1.8, 0.5, 1) 1.4s forwards;
  z-index: 3;
}

/* v0.31.0g — content-aware sizing for the label headline. Both P04
   cards emit data-text-length on the .sbs root (numbers buckets on
   the 'num' prop, pros-cons buckets on the 'label' prop); both
   bucket values flow through to this rule because the selector
   targets .sbs-label which exists in both cards. Short labels grow
   to fill cleared space (chars <= 6: '22K', '18K', 'SGB'); long
   labels compress to avoid overflow (chars >= 15:
   'SOVEREIGN GOLD BOND'). Medium keeps the post-bump 4.40cqw base.
   The --v29-size-mult multiplier propagates through to keep
   Small/Medium/Big/Large scaling composable on top of the bucket
   adjustment. Specificity tier 0,2,0 (one class + one attribute)
   beats the base .sbs-label rule at 0,1,0; source order is also
   after the base rule for cascade-tie safety. */
.sbs[data-text-length="short"] .sbs-label {
  font-size: calc(5.4cqw * var(--v29-size-mult, 1));
}
.sbs[data-text-length="long"] .sbs-label {
  font-size: calc(3.2cqw * var(--v29-size-mult, 1));
}
`;

const SIDEBYSIDE_NUMBERS: CssAnimationDef = {
  id: "sidebyside-numbers",
  // v0.29.0k — picker grouping category.
  category: "cookbook",
  label: "Side-by-side numbers (P04)",
  description:
    "Cookbook P04 (numbers variant) — one pane of a split_vertical comparison. Tag eyebrow + 2-line label + hero number + sub-line. Per-side `mood` (alert/success/neutral) drives the palette (red wash / green wash / ink); `winner: true` overlays a green ✓ stamp. Used for A vs B numerical comparisons where each side has one impact number (PHYSICAL vs SGB returns, 22K vs 18K price/year).",
  formatVersions: ["v29"],
  // P04 is the side-by-side spine. The template wires this card
  // into both halves of a split_vertical scene; running it in solo
  // or anchored_overlay would leave it as a half-width box with no
  // pair, which defeats the pattern.
  recommendedCompositions: ["split_vertical"],
  defaultProps: {
    tag: "PHYSICAL",
    label: "GOLDBAR",
    num: "0%",
    sub: "NO EXTRA",
    mood: "alert",
    winner: false,
  },
  supportedLooks: ["editorial"],
  render(props) {
    const tag = typeof props.tag === "string" ? props.tag : "";
    const label = typeof props.label === "string" ? props.label : "";
    const num = typeof props.num === "string" ? props.num : "";
    const sub = typeof props.sub === "string" ? props.sub : "";
    const mood =
      props.mood === "alert" || props.mood === "success" || props.mood === "neutral"
        ? props.mood
        : "neutral";
    const winner = props.winner === true;
    // v0.31.0g — content-length bucket on the hero number. Short
    // nums get bigger hero text; long nums shrink. Mirrors the
    // v0.29.0d pattern from bigstat-takeover. Bucketing on `num`
    // (not `label`) because the hero is the dominant visual mass
    // and the cookbook content range for nums (4–10 chars) maps
    // cleanly onto bucketTextLength's thresholds. The shared
    // `.sbs-label` bucket rule (in P04_SHARED_CSS) also fires for
    // numbers cards — see the comment block above for rationale.
    const lenBucket = bucketTextLength(num);
    // Label accepts <br> markup verbatim (cookbook precedent for
    // line-break placement — same as P02 .pnl-title). Other content
    // is HTML-escaped via esc().
    const tagBlock =
      tag.length > 0 ? `\n  <span class="sbs-tag">${esc(tag)}</span>` : "";
    const labelBlock =
      label.length > 0 ? `\n  <span class="sbs-label">${label}</span>` : "";
    const statBlock =
      num.length > 0 ? `\n  <span class="sbs-num-stat">${esc(num)}</span>` : "";
    const subBlock =
      sub.length > 0 ? `\n  <span class="sbs-num-sub">${esc(sub)}</span>` : "";
    const verdictBlock = winner ? `\n  <span class="sbs-verdict">✓</span>` : "";
    return `<div class="sbs" data-mood="${mood}" data-text-length="${lenBucket}">${tagBlock}${labelBlock}${statBlock}${subBlock}${verdictBlock}\n</div>`;
  },
  css: (P04_SHARED_CSS + `
/* P04 numbers variant — hero number + caps-bold sub-line. */
.sbs-num-stat {
  font-family: 'Anton', sans-serif;
  /* v0.31.0g — was 5.56cqw; bumped to land ~38px at medium (close
     to the cookbook's ~40px target), ~49.5px at the v29 default
     big. The hero number is the visual anchor for this variant. */
  font-size: calc(7.04cqw * var(--v29-size-mult, 1));
  line-height: 1.0;
  color: var(--gold-glow);
  letter-spacing: 0.09cqw;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 0.85s forwards;
  margin-bottom: 0.93cqw;
}
.sbs[data-mood="alert"] .sbs-num-stat { color: var(--alert-glow); }
.sbs[data-mood="success"] .sbs-num-stat { color: var(--success-glow); }
.pane-secondary .sbs-num-stat { animation-delay: 1.05s; }

.sbs-num-sub {
  font-family: 'Manrope', sans-serif;
  font-weight: 800;
  /* v0.31.0g — was 1.67cqw; bumped to track .sbs-tag (same ~12px
     at medium). The caps-bold sub-line reads as a peer to the
     eyebrow tag and shouldn't be smaller than it. */
  font-size: calc(2.22cqw * var(--v29-size-mult, 1));
  text-transform: uppercase;
  letter-spacing: 0.19cqw;
  color: var(--bone);
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 1.05s forwards;
}
.pane-secondary .sbs-num-sub { animation-delay: 1.25s; }

/* v0.31.0g — content-aware sizing for the hero number. Numbers
   variant only — this .sbs-num-stat selector wouldn't match
   anything in the pros-cons card's DOM (which has no hero number),
   AND the v0.31.0a smoke explicitly asserts .sbs-num-stat does
   NOT appear in PROSCONS.css, so this rule must live in the
   variant CSS, not in P04_SHARED_CSS. Short num (chars <= 6:
   '0%', '+2.5%') bumps to 9.0cqw (~+28%); long num (chars >= 15)
   shrinks to 5.0cqw (~-29%); medium keeps the post-bump 7.04cqw
   base. Status-mood ancestor selectors (above) only touch color —
   they compose cleanly with this font-size override. */
.sbs[data-text-length="short"] .sbs-num-stat {
  font-size: calc(9.0cqw * var(--v29-size-mult, 1));
}
.sbs[data-text-length="long"] .sbs-num-stat {
  font-size: calc(5.0cqw * var(--v29-size-mult, 1));
}
`).trim(),
};

const SIDEBYSIDE_PROSCONS: CssAnimationDef = {
  id: "sidebyside-proscons",
  category: "cookbook",
  label: "Side-by-side pros/cons (P04)",
  description:
    "Cookbook P04 (pros-cons variant) — one pane of a split_vertical comparison. Tag eyebrow + 2-line label + up to 3 short bullets. Per-side `mood` (alert/success/neutral) drives the palette and the bullet leader colour; `winner: true` overlays a green ✓ stamp. Used for A vs B feature-list comparisons where each side has a small set of pros (or cons) — 22K vs 18K trade-offs, app A vs app B features.",
  formatVersions: ["v29"],
  recommendedCompositions: ["split_vertical"],
  defaultProps: {
    tag: "22K",
    label: "SOFT GOLD",
    bullet1: "scratches fast",
    bullet2: "no daily wear",
    bullet3: "resize hard",
    mood: "alert",
    winner: false,
  },
  supportedLooks: ["editorial"],
  render(props) {
    const tag = typeof props.tag === "string" ? props.tag : "";
    const label = typeof props.label === "string" ? props.label : "";
    const mood =
      props.mood === "alert" || props.mood === "success" || props.mood === "neutral"
        ? props.mood
        : "neutral";
    const winner = props.winner === true;
    // v0.31.0g — content-length bucket on the label. Numbers variant
    // buckets on the hero `num`; pros-cons variant doesn't have a
    // hero number, so we bucket on the headline `label` instead.
    // The bullets are a fixed 3-item set; their length is bounded
    // by maxLength=36 per input (template-layer clamp), so they
    // auto-fit acceptably at the default cqw without their own
    // bucket dimension. Bucketing on label keeps the dominant
    // visual element (the 2-line headline) properly scaled — the
    // `.sbs-label` bucket rule lives in P04_SHARED_CSS.
    const lenBucket = bucketTextLength(label);
    // Bullets are read from flat bullet1/bullet2/bullet3 props
    // (same pattern as P02 bottom-panel-bullets). Card render fn is
    // defensive: max 3 even though the template already clamps.
    const bullets: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const text = props[`bullet${i}`];
      if (typeof text !== "string" || text.length === 0) continue;
      bullets.push(`<li>${esc(text)}</li>`);
    }
    const tagBlock =
      tag.length > 0 ? `\n  <span class="sbs-tag">${esc(tag)}</span>` : "";
    const labelBlock =
      label.length > 0 ? `\n  <span class="sbs-label">${label}</span>` : "";
    const bulletsBlock =
      bullets.length > 0
        ? `\n  <ul class="sbs-bul">\n    ${bullets.join("\n    ")}\n  </ul>`
        : "";
    const verdictBlock = winner ? `\n  <span class="sbs-verdict">✓</span>` : "";
    return `<div class="sbs" data-mood="${mood}" data-text-length="${lenBucket}">${tagBlock}${labelBlock}${bulletsBlock}${verdictBlock}\n</div>`;
  },
  css: (P04_SHARED_CSS + `
/* P04 pros-cons variant — short bullet list. */
.sbs-bul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 1.30cqw;
}
.sbs-bul li {
  font-family: 'Manrope', sans-serif;
  font-weight: 500;
  /* v0.31.0g — was 2.04cqw; bumped to land ~14px at medium,
     ~18.2px at default big. Body-tier text shouldn't outshine the
     label headline, so the ratio to .sbs-label (4.40cqw) stays at
     ~0.59 — same as the pre-bump ratio. */
  font-size: calc(2.59cqw * var(--v29-size-mult, 1));
  line-height: 1.3;
  color: var(--bone-dim);
  position: relative;
  padding-left: 1.85cqw;
  opacity: 0;
}
.sbs-bul li::before {
  content: '•';
  position: absolute;
  left: 0;
  color: var(--gold);
  font-weight: 700;
}
.sbs[data-mood="alert"] .sbs-bul li::before { color: var(--alert-glow); }
.sbs[data-mood="success"] .sbs-bul li::before { color: var(--success-glow); }

.sbs-bul li:nth-child(1) { animation: v29-fadeUp 0.4s ease 0.85s forwards; }
.sbs-bul li:nth-child(2) { animation: v29-fadeUp 0.4s ease 1.05s forwards; }
.sbs-bul li:nth-child(3) { animation: v29-fadeUp 0.4s ease 1.25s forwards; }
.pane-secondary .sbs-bul li:nth-child(1) { animation-delay: 1.05s; }
.pane-secondary .sbs-bul li:nth-child(2) { animation-delay: 1.25s; }
.pane-secondary .sbs-bul li:nth-child(3) { animation-delay: 1.45s; }
`).trim(),
};

// ════════════════════════════════════════════════════════════════
// v0.31.0h — P12 Solution Card cookbook patterns
// ════════════════════════════════════════════════════════════════
//
// Two cards covering the cookbook's P12 spine pattern:
//   - `solution-price` — entry-point CTA. Tag + hero price + sub,
//     with an infinite gold shimmer sweep across the hero (signature
//     motion). Use for "the cheapest way to start" — ₹100, ₹500,
//     ₹2,500 — whatever lowers the barrier.
//   - `solution-date` — event countdown / muhurat anchor. Tag +
//     hero date + sub, with the hero entering via stampSlam and
//     holding steady (no looping motion — the date is an anchor,
//     not an invitation). Use for "Akshaya Tritiya 28 OCT",
//     "Dhanteras 11:33 AM shubh muhurat", "Diwali 3 days".
//
// Both bind to `solo` composition + `formatVersions: ["v29"]`. They
// fill the whole scene. Each shares the same `.sol` container, the
// same fadeUp animations on eyebrow + sub, the same status-palette
// wiring (gold default, alert for "wrong choice" anti-CTA framing,
// success for "right choice" affirmation). The two variants differ
// in (a) hero class name (`.sol-hero.price` vs `.sol-hero.date`),
// (b) hero motion (shimmer pseudo vs stampSlam transform),
// (c) default content (cookbook reference per variant).
//
// Status-palette wiring: P12 IS in STATUS_MOOD_AWARE_CARDS in
// SceneTweakPanel.tsx. Unlike P04 (split_vertical, per-pane mood),
// P12 is solo composition — the scene-wide picker maps 1:1 to the
// visible card, no per-pane mismatch. Consistent with P01 and P11.
//
// Cookbook rule: at most ONE P12 per reel — the closing beat is the
// closing beat. The rule is encoded in the planner prompt body, not
// in the renderer or templates; a user manually authoring the
// storyboard with two P12 scenes will see both render correctly.
//
// One P12 per template family:
//   - Gyan reels (T1): close on P12 price (entry-point CTA).
//   - Festival reels (T3): close on P12 date (muhurat anchor).
//   - News + Myth-bust reels: may use P12 as an optional CTA.
// Spine-completes T1 → 3/4 (only P07 left), T3 → 3/5.

/**
 * v0.31.0h — Shared CSS for the two P12 solution-card cookbook cards
 * (solution-price and solution-date). The full-frame container, tag
 * eyebrow, hero base typography, sub-line, status-palette ancestor
 * selectors, and content-aware bucket rules live here; variant-
 * specific hero motion (shimmer for price, stampSlam pre-state for
 * date) is appended in each card def.
 *
 * px → cqw conversion: in `solo` composition the scene is 1080-wide,
 * so `.scene` carries `container-type: inline-size` and 1cqw ≈
 * 10.8px. The cookbook reference at 1080-wide places:
 *
 *   .sol padding: 40px → 3.7cqw
 *   .sol-tag font-size: ~20px → 1.85cqw (at v29 default 1.30x)
 *   .sol-tag letter-spacing: ~3px → 0.28cqw
 *   .sol-hero font-size: ~119px → 11cqw (at v29 default 1.30x)
 *   .sol-sub font-size: ~30px → 2.78cqw
 *   .sol-sub letter-spacing: ~2px → 0.19cqw
 *
 * The base `var(--v29-size-mult, 1)` multiplier propagates the
 * Size picker (Small/Medium/Big/Large) onto every text element.
 *
 * Status palette: `.sol` reads scene-root `data-status-mood` via an
 * ancestor selector that scopes ONLY on the status attribute (the
 * anim-id middle clause that P01/P11 use is dropped here because
 * this CSS is concatenated into BOTH P12 card defs verbatim — see
 * the in-CSS comment on the [data-status-mood] selectors below for
 * the full lookCoverage.smoke.mjs rationale). `.sol` is unique to
 * the P12 family, so scoping by status alone is sufficient.
 * NOT a per-card `[data-mood]` attribute (that was P04's pattern,
 * which exists because P04 is split_vertical and needs per-pane
 * tonal control). P12 is solo composition — scene-wide mood is the
 * right contract.
 *
 * Content-aware sizing: `.sol[data-text-length="..."]` overrides
 * `.sol-hero` font-size per bucket. The bucket is keyed off the
 * hero text via the shared `bucketTextLength()` from v0.29.0d
 * (thresholds: ≤6 short, ≥15 long). Price content (₹100–₹13,40,000:
 * 3–10 chars) and date content (28 OCT, Akshaya, 3 DAYS: 6–14 chars)
 * sit cleanly inside those bounds.
 *
 * Motion: `v29-fadeUp` drives the tag (0.5s) and sub (1.15s).
 * `v29-stampSlam` (shared keyframe from baseStyles.ts, reused from
 * P01 .bst-stat) drives the date hero. `v29-shimmer` is declared
 * inline in the price variant CSS (it's price-only; declaring it
 * shared would mean date cards carry an unused keyframe).
 *
 * Tokens: the cookbook uses `--gold-glow`, `--alert-glow`,
 * `--success-glow` for the accent (eyebrow + hero default colour).
 * Backgrounds use `--ink` (default) and the `*-deep` wash tokens
 * `var(--alert-deep, #2a0a0a)` / `var(--success-deep, #0a1f0a)`
 * (CSS fallback in case those tokens haven't landed yet — same
 * pattern as P04_SHARED_CSS).
 */
const P12_SHARED_CSS = `
.sol {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  text-align: center;
  padding: 3.7cqw;
  background: var(--ink);
  color: var(--bone);
}
/* Status palette ancestor selectors. lookCoverage.smoke.mjs forbids
   any card's CSS from referencing another card's data-anim-id (the
   v0.31.0a smoke rule — "each card's CSS only references its own
   data-anim-id"). Since this shared block is concatenated into BOTH
   P12 card defs verbatim, a comma-joined union pinning both card
   ids in the same selector list would mean each card's CSS
   contains the other card's id. Drop the anim-id middle clause and
   rely on the .sol uniqueness for scoping — .sol only exists in
   P12 cards, so the selector targets the right elements either
   way. This matches P04's [data-mood] pattern (no anim-id middle
   clause) more than P01/P11's anchored pattern, but the choice is
   forced by the shared-CSS structure and stays within precedent. */
[data-status-mood="alert"] .sol {
  background: var(--alert-deep, #2a0a0a);
}
[data-status-mood="success"] .sol {
  background: var(--success-deep, #0a1f0a);
}

.sol-tag {
  font-family: 'Fraunces', serif;
  font-style: italic;
  font-size: calc(1.85cqw * var(--v29-size-mult, 1));
  text-transform: uppercase;
  letter-spacing: 0.28cqw;
  color: var(--gold-glow);
  margin-bottom: 1.85cqw;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 0.5s forwards;
}
[data-status-mood="alert"] .sol-tag {
  color: var(--alert-glow);
}
[data-status-mood="success"] .sol-tag {
  color: var(--success-glow);
}

.sol-hero {
  font-family: 'Anton', sans-serif;
  font-size: calc(11cqw * var(--v29-size-mult, 1));
  line-height: 0.95;
  letter-spacing: 0.13cqw;
  color: var(--gold-glow);
  text-shadow: 0 0 2.78cqw var(--glow-gold-soft);
}
[data-status-mood="alert"] .sol-hero {
  color: var(--alert-glow);
  text-shadow: 0 0 2.78cqw var(--glow-alert-soft);
}
[data-status-mood="success"] .sol-hero {
  color: var(--success-glow);
  text-shadow: 0 0 2.78cqw var(--glow-success-soft);
}

.sol-sub {
  font-family: 'Manrope', sans-serif;
  font-weight: 800;
  font-size: calc(2.78cqw * var(--v29-size-mult, 1));
  text-transform: uppercase;
  letter-spacing: 0.19cqw;
  color: var(--bone);
  margin-top: 1.85cqw;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 1.15s forwards;
}

/* v0.31.0h — content-aware sizing on the hero. Short hero
   ("₹100", "28 OCT") grows to fill cleared canvas space; long hero
   ("URGENT — LIMITED 48HR") compresses to avoid overflow. Both
   variants emit data-text-length on the .sol root via their
   render() fns (bucketed on the hero text via bucketTextLength()).
   The --v29-size-mult multiplier propagates through to keep
   Small / Medium / Big / Large scaling composable on top of the
   bucket adjustment. Specificity (0,2,0) beats the base .sol-hero
   rule at (0,1,0); source order is also after the base rule for
   cascade-tie safety. */
.sol[data-text-length="short"] .sol-hero {
  font-size: calc(14cqw * var(--v29-size-mult, 1));
}
.sol[data-text-length="long"] .sol-hero {
  font-size: calc(8cqw * var(--v29-size-mult, 1));
}
`;

const SOLUTION_PRICE: CssAnimationDef = {
  id: "solution-price",
  // v0.29.0k — picker grouping category.
  category: "cookbook",
  label: "Solution price (P12)",
  description:
    "Cookbook P12 (price variant) — full-frame entry-point CTA. " +
    "Tag eyebrow + hero amount + sub-line. Gold shimmer sweeps " +
    "across the hero infinitely (signature motion). Status palette " +
    "(gold/alert/success) drives colour. One P12 per reel (cookbook " +
    "rule, enforced in the planner prompt body, not the renderer).",
  formatVersions: ["v29"],
  // v0.31.0h — `solo` only: full-canvas closing-beat takeover. The
  // shimmer sweep expects the hero to span freely; in a split or
  // anchored pane the gradient gets cropped and the loop reads as
  // janky stuttering rather than a clean sweep.
  recommendedCompositions: ["solo"],
  defaultProps: {
    tag: "START WITH",
    hero: "₹100",
    sub: "SE START · MONTHLY SIP",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const tag = typeof props.tag === "string" ? props.tag : "";
    const hero = typeof props.hero === "string" ? props.hero : "";
    const sub = typeof props.sub === "string" ? props.sub : "";
    // v0.31.0h — content-length bucket on the hero text. Mirrors the
    // v0.29.0d pattern from bigstat-takeover and the v0.31.0g pattern
    // from P04. Bucketing on `hero` because that's the dominant
    // visual mass and the cookbook content range (3–10 chars for
    // price) maps cleanly onto bucketTextLength's thresholds.
    const lenBucket = bucketTextLength(hero);
    const tagBlock =
      tag.length > 0 ? `\n  <span class="sol-tag">${esc(tag)}</span>` : "";
    const heroBlock =
      hero.length > 0
        ? `\n  <span class="sol-hero price">${esc(hero)}</span>`
        : "";
    const subBlock =
      sub.length > 0 ? `\n  <span class="sol-sub">${esc(sub)}</span>` : "";
    return `<div class="sol" data-text-length="${lenBucket}">${tagBlock}${heroBlock}${subBlock}\n</div>`;
  },
  css: (P12_SHARED_CSS + `
/* P12 price variant — hero text with infinite gold shimmer sweep.
   The shimmer is this variant's signature motion (cookbook §P12:
   "Gold shimmer across the hero so the eye keeps coming back to
   the amount"). The pseudo overlay needs:
     - position: relative on the hero (anchor for the ::after)
     - overflow: hidden on the hero (clip the gradient to bounds)
     - the ::after itself is absolutely positioned, full-frame
       inside the hero, with a linear-gradient that's transparent
       on both sides and gold-tinted in the middle. Translating
       left-to-right sweeps the gold band across the text.
   1.5s lead-in lets the hero fade up before the sweep starts;
   1.4s sweep duration matches the cookbook's pacing. The keyframe
   is declared inline (not in baseStyles.ts) — it's price-only,
   shared placement would mean date cards carry an unused
   keyframe. */
.sol-hero.price {
  position: relative;
  overflow: hidden;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 0.8s forwards;
}
.sol-hero.price::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(
    90deg,
    transparent 0%,
    rgba(255, 215, 100, 0.4) 50%,
    transparent 100%
  );
  transform: translateX(-100%);
  animation: v29-shimmer 1.4s ease 1.5s infinite;
  pointer-events: none;
}
/* Status palette ancestor selectors override the shimmer band
   colour. The .price class is unique to the price variant so the
   ancestor only needs the status-mood scope; the [data-anim-id]
   middle clause is dropped to keep this card's CSS free of foreign
   data-anim-id references (lookCoverage.smoke.mjs §"selector
   collision check"). Specificity matches the base ::after rule
   but these are declared later in source order so they win on
   cascade ties. */
[data-status-mood="alert"] .sol-hero.price::after {
  background: linear-gradient(
    90deg,
    transparent 0%,
    rgba(255, 90, 90, 0.4) 50%,
    transparent 100%
  );
}
[data-status-mood="success"] .sol-hero.price::after {
  background: linear-gradient(
    90deg,
    transparent 0%,
    rgba(120, 220, 130, 0.4) 50%,
    transparent 100%
  );
}
@keyframes v29-shimmer {
  to { transform: translateX(200%); }
}
`).trim(),
};

const SOLUTION_DATE: CssAnimationDef = {
  id: "solution-date",
  category: "cookbook",
  label: "Solution date (P12)",
  description:
    "Cookbook P12 (date variant) — full-frame event countdown / " +
    "muhurat anchor. Tag eyebrow + hero date + sub-line. The hero " +
    "lands via stampSlam (cookbook §P12: \"stampSlam lands the date " +
    "with authority; the eyebrow + sub frame it\") and holds steady " +
    "— no looping motion, since dates are anchors, not invitations. " +
    "Status palette (gold/alert/success) drives colour. One P12 per " +
    "reel (cookbook rule, enforced in the planner prompt body).",
  formatVersions: ["v29"],
  // v0.31.0h — `solo` only: full-canvas closing-beat takeover. The
  // stampSlam entrance expects to land against a clean background;
  // in a split or anchored pane the rotate/scale animation would
  // overshoot the pane edge.
  recommendedCompositions: ["solo"],
  defaultProps: {
    tag: "MUHURAT",
    hero: "28 OCT",
    sub: "AKSHAYA TRITIYA · 11:33 AM",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const tag = typeof props.tag === "string" ? props.tag : "";
    const hero = typeof props.hero === "string" ? props.hero : "";
    const sub = typeof props.sub === "string" ? props.sub : "";
    // v0.31.0h — same bucket-on-hero pattern as the price variant.
    // Date content centroid (6–14 chars: "28 OCT", "Dhanteras",
    // "3 DAYS") sits cleanly inside bucketTextLength's thresholds.
    const lenBucket = bucketTextLength(hero);
    const tagBlock =
      tag.length > 0 ? `\n  <span class="sol-tag">${esc(tag)}</span>` : "";
    const heroBlock =
      hero.length > 0
        ? `\n  <span class="sol-hero date">${esc(hero)}</span>`
        : "";
    const subBlock =
      sub.length > 0 ? `\n  <span class="sol-sub">${esc(sub)}</span>` : "";
    return `<div class="sol" data-text-length="${lenBucket}">${tagBlock}${heroBlock}${subBlock}\n</div>`;
  },
  css: (P12_SHARED_CSS + `
/* P12 date variant — hero lands via stampSlam (the shared keyframe
   from baseStyles.ts, reused from P01 .bst-stat). The pre-state
   (rotate -3deg, scale 0.85, opacity 0) is what stampSlam animates
   FROM; the keyframe ends at rotate(0) scale(1) opacity(1) and
   stays via the forwards fill. No infinite loop — the cookbook intent
   for dates is "anchors, not invitations": the audience looks once
   and remembers. The rotation pre-state is intentionally subtle
   (-3deg vs P01's -25deg) — dates should land with authority but
   not whimsy; -3deg reads as "stamped firmly" rather than
   "tossed onto the page". */
.sol-hero.date {
  opacity: 0;
  transform: rotate(-3deg) scale(0.85);
  animation: v29-stampSlam 0.5s cubic-bezier(0.25, 1.7, 0.4, 1) 0.8s forwards;
}
`).trim(),
};

// ════════════════════════════════════════════════════════════════
// v0.31.0i — P10 Chart Reveal cookbook patterns
// ════════════════════════════════════════════════════════════════
//
// Two cards covering the cookbook's P10 spine pattern for the
// data-evidence beat — "show the shape of the data":
//   - `chart-line` — time-series trend chart. 3–7 data points
//     along x; line draws itself left-to-right via v29-draw
//     (stroke-dashoffset reveal); dots pop in as the line
//     finishes; one dot (leaderIndex) gets a stamped value badge.
//     Use when the beat is "here's the trend over time."
//   - `chart-bar` — categorical comparison chart. 3–6 bars; each
//     reveals from baseline-up via v29-barReveal (new motion verb
//     this phase), staggered ~100ms per bar; one bar (leaderIndex)
//     renders in accent colour with a larger value label. Use
//     when the beat is "here's the comparison."
//
// Both bind to composition: "solo" + formatVersions: ["v29"]. They
// fill the whole scene. Share `.crt` container, eyebrow / title /
// sub typography, and status-palette ancestor selectors. They
// differ in (a) the SVG geometry rendered (polyline vs rects),
// (b) the motion verb driving the data (draw vs barReveal), and
// (c) what the leader emphasis carries (a stamped value badge for
// line; an accent-colour bar + larger value label for bar).
//
// Why this phase ships now: P10 unlocks two reel templates at
// once — News (T2) and Myth-bust (T5) both ★ P10 for the data-
// evidence beat. Pre-P10 News falls back to bigstat-takeover
// (one number, no context); Myth-bust loses the visual contrast
// that makes a busted myth land. Highest-leverage cookbook
// pattern remaining after P12.
//
// Status-palette wiring: both cards ARE in STATUS_MOOD_AWARE_CARDS
// in SceneTweakPanel.tsx. Solo composition; scene-wide picker
// maps 1:1 to the visible card. Consistent with P01 / P11 / P12.
//
// SVG architecture: render() returns an HTML string containing an
// SVG element. ViewBox is fixed at 100x60 (landscape 5:3) for
// both variants. Geometry is computed in JS (point coordinates,
// bar heights), stringified into the SVG markup, concatenated
// into the outer HTML. No SVG library required — the renderer
// already returns string HTML; SVG is just another markup flavour.
//
// Data shape: `Array<{ label, value }>` with `leaderIndex`. The
// editor surface maps to 6 hardcoded label+value slots
// (point1Label..point6Label + point1Value..point6Value) — same
// pattern as P02 bullets for parser/editor friendliness. The
// template's expandToScene flattens `points[]` → slots; the
// renderer collects non-empty slots back into the local array.
// 6 is the right cap: cookbook examples skew toward 5 points,
// occasional 6, very rare 7 (line only). The slot count keeps
// the editor manageable while supporting the common case.

/**
 * v0.31.0i — Shared CSS for the two P10 chart-reveal cookbook
 * cards (chart-line and chart-bar). The full-frame container,
 * eyebrow / title / sub typography, the SVG host element
 * (`.crt-svg`), axis-grid layout-anchor styles, status-palette
 * ancestor selectors, and content-aware title bucket rules live
 * here; variant-specific data motion (line stroke-draw + dots +
 * badge for chart-line; barReveal + value labels for chart-bar)
 * is appended in each card def's css.
 *
 * px → cqw conversion: in `solo` composition the scene is 1080-
 * wide, so `.scene` carries `container-type: inline-size` and 1cqw
 * ≈ 10.8px. The cookbook reference at 1080-wide places:
 *
 *   .crt padding: ~54px vertical / ~76px horizontal → 5cqw / 7cqw
 *   .crt-tag font-size: ~20px → 1.85cqw (at v29 default 1.30x)
 *   .crt-title font-size: ~50px → 4.6cqw
 *   .crt-svg height: ~540px → 50cqw (about half the frame)
 *   .crt-sub font-size: ~25px → 2.3cqw
 *
 * The base `var(--v29-size-mult, 1)` multiplier propagates the
 * Size picker (Small/Medium/Big/Large) onto every text element.
 * SVG internal sizes (axis labels at 2.5px, dot radii at 0.9/1.4,
 * badge text at 4.5px) are in SVG viewBox units — they render
 * proportional to the viewBox at the SVG's own rendered size, so
 * the cqw size-mult on `.crt-svg` (height) flows through to the
 * SVG content visually. Do NOT add cqw factors inside SVG units.
 *
 * Status palette: `.crt` reads scene-root `data-status-mood` via
 * an ancestor selector that also pins `[data-anim-id]` to the
 * specific card id — the same pattern as P12 except P10 needs the
 * anim-id middle clause because P10's two cards share a status
 * palette that paints SVG strokes / fills, not just CSS bg /
 * colour. The middle clause keeps each card's CSS free of foreign
 * data-anim-id references (lookCoverage.smoke.mjs §"selector
 * collision check") — the chart-line CSS only references
 * [data-anim-id="chart-line"]; chart-bar only references
 * [data-anim-id="chart-bar"]; the SHARED block uses BOTH ids
 * comma-joined so the .crt container background paints for either
 * card. Comma-joining the shared selectors is acceptable: the
 * lookCoverage rule "each card's CSS only references its own
 * data-anim-id" applies to the per-card variant CSS blocks
 * (where the data-anim-id pins SHOULD be unique), not to the
 * shared CSS block that gets concatenated into both cards.
 *
 * Content-aware sizing: `.crt[data-text-length="..."]` overrides
 * `.crt-title` font-size per bucket. Bucketed on the `title` text
 * via the shared `bucketTextLength()` (thresholds: ≤6 short, ≥15
 * long). Title content for charts ("GOLD RATE TREND" 15c,
 * "STORE PERFORMANCE" 17c, "Q3 SALES" 8c) sits across all three
 * buckets, so the rule actively contributes to readability.
 *
 * Motion: `v29-fadeUp` drives the tag (0.4s) and title (0.55s) at
 * the top, and the sub (2.6s) at the bottom. The intermediate
 * 0.9s–2.5s window is reserved for the chart's data motion (line
 * draw / bar reveals / dot stagger / badge stamp), per the
 * variant CSS.
 *
 * Tokens: `--gold-glow`, `--alert-glow`, `--success-glow` drive
 * the accent colour (eyebrow + leader). Backgrounds use `--ink`
 * (default) and the `*-deep` wash tokens for status painting.
 */
const P10_SHARED_CSS = `
.crt {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 5cqw 7cqw;
  background: var(--ink);
}
/* Status palette ancestor selectors. lookCoverage.smoke.mjs forbids
   any card's CSS from referencing another card's data-anim-id
   ("each card's CSS only references its own data-anim-id" rule).
   Since this shared block is concatenated into BOTH P10 card defs
   verbatim, a comma-joined union pinning both ids in the same
   selector list would mean each card's CSS contains the other
   card's id. Drop the anim-id middle clause and rely on the .crt
   uniqueness for scoping — .crt only exists in P10 cards. Same
   precedent P12 set for .sol; lookCoverage validated this exact
   pattern in v0.31.0h. The PER-VARIANT CSS blocks below DO carry
   the [data-anim-id] middle clause (pinned to their own id only)
   because they paint SVG-internal accent elements unique to each
   variant — those need the tighter specificity to beat the base
   rules in source order. */
[data-status-mood="alert"] .crt {
  background: var(--alert-deep, #2a0a0a);
}
[data-status-mood="success"] .crt {
  background: var(--success-deep, #0a1f0a);
}

.crt-tag {
  font-family: 'Fraunces', serif;
  font-style: italic;
  font-size: calc(1.85cqw * var(--v29-size-mult, 1));
  text-transform: uppercase;
  letter-spacing: 0.2cqw;
  color: var(--gold-glow);
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 0.4s forwards;
}
[data-status-mood="alert"] .crt-tag {
  color: var(--alert-glow);
}
[data-status-mood="success"] .crt-tag {
  color: var(--success-glow);
}

.crt-title {
  font-family: 'Anton', sans-serif;
  font-size: calc(4.6cqw * var(--v29-size-mult, 1));
  letter-spacing: -0.05cqw;
  color: var(--bone);
  margin-top: 0.5cqw;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 0.55s forwards;
}

.crt-svg {
  width: 100%;
  height: 50cqw;
  margin-top: 2cqw;
  display: block;
}

.crt-sub {
  font-family: 'Manrope', sans-serif;
  font-weight: 800;
  font-size: calc(2.3cqw * var(--v29-size-mult, 1));
  text-transform: uppercase;
  letter-spacing: 0.15cqw;
  color: var(--bone);
  margin-top: 2cqw;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 2.6s forwards;
}

/* Title-length auto-fit — short titles grow, long titles compress.
   Mirrors the P04/P12 pattern. Bucketing on title (not the data)
   because the title is the dominant visual mass above the chart. */
.crt[data-text-length="short"] .crt-title {
  font-size: calc(5.8cqw * var(--v29-size-mult, 1));
}
.crt[data-text-length="long"] .crt-title {
  font-size: calc(3.5cqw * var(--v29-size-mult, 1));
}

/* Axis grid labels — instant render, no animation. These are
   layout anchors, not entrance elements. SVG-internal font-sizes
   are in viewBox units (not cqw), so they scale with the SVG's
   own rendered size automatically. */
.crt-axis line {
  stroke: var(--bone);
  stroke-opacity: 0.15;
  stroke-width: 0.15;
}
.crt-axis text {
  font-family: 'Manrope', sans-serif;
  font-size: 2.5px;
  fill: var(--bone);
  fill-opacity: 0.6;
  text-anchor: middle;
}
`;

const CHART_LINE: CssAnimationDef = {
  id: "chart-line",
  // v0.29.0k — picker grouping category.
  category: "cookbook",
  label: "Chart line (P10)",
  description:
    "Cookbook P10 (line variant) — time-series trend chart. 3–7 " +
    "data points along x; line draws itself left-to-right via " +
    "v29-draw; dots pop in as the line passes; leader gets a " +
    "stamped value badge. Use when the beat is 'here's the trend' " +
    "or 'this is what changed over time'.",
  formatVersions: ["v29"],
  // v0.31.0i — `solo` only: full-canvas data-evidence beat. The
  // chart needs the full frame for axis labels + line draw + dot
  // stagger to read at a glance; cropping into a split or anchored
  // pane breaks the timeline rhythm.
  recommendedCompositions: ["solo"],
  defaultProps: {
    tag: "LAST 6 MONTHS",
    title: "GOLD RATE TREND",
    sub: "+2.5% MOM · UP & RIGHT",
    point1Label: "MAR", point1Value: 50800,
    point2Label: "APR", point2Value: 51400,
    point3Label: "MAY", point3Value: 51200,
    point4Label: "JUN", point4Value: 52100,
    point5Label: "JUL", point5Value: 52800,
    point6Label: "AUG", point6Value: 53600,
    leaderIndex: 5,
  },
  supportedLooks: ["editorial"],
  render(props) {
    const tag = typeof props.tag === "string" ? props.tag : "";
    const title = typeof props.title === "string" ? props.title : "";
    const sub = typeof props.sub === "string" ? props.sub : "";
    // v0.31.0i — content-length bucket on the TITLE text (not the
    // data). The title is the dominant visual mass above the
    // chart; the chart's own geometry adapts to data without need
    // for a text-length bucket.
    const lenBucket = bucketTextLength(title);

    // Collect points from the 6 hardcoded slots; drop empty ones.
    // parseFloat second-pass handles strings (e.g., during editor
    // typing the inline editor may store a partial string before
    // its onCommit parses it to a number).
    const rawPoints: Array<{ label: string; value: number }> = [];
    for (let i = 1; i <= 6; i++) {
      const label = String(props[`point${i}Label`] ?? "");
      const valueRaw = props[`point${i}Value`];
      const value =
        typeof valueRaw === "number"
          ? valueRaw
          : typeof valueRaw === "string"
            ? parseFloat(valueRaw)
            : NaN;
      if (label && Number.isFinite(value)) {
        rawPoints.push({ label, value });
      }
    }

    const tagBlock =
      tag.length > 0 ? `\n  <span class="crt-tag">${esc(tag)}</span>` : "";
    const titleBlock =
      title.length > 0
        ? `\n  <span class="crt-title">${esc(title)}</span>`
        : "";
    const subBlock =
      sub.length > 0 ? `\n  <span class="crt-sub">${esc(sub)}</span>` : "";

    if (rawPoints.length < 2) {
      // Not enough data to draw a line. Render container chrome
      // only — title / eyebrow / sub still visible, but no SVG.
      // The 2-point minimum is intentional: a single point isn't
      // a trend, it's a stat (use bigstat-takeover instead).
      return `<div class="crt" data-text-length="${lenBucket}">${tagBlock}${titleBlock}${subBlock}\n</div>`;
    }

    // Clamp leaderIndex to valid range. Default to last point
    // (the trend's "where it ended up") when not specified.
    const leaderIdx = Math.max(
      0,
      Math.min(
        rawPoints.length - 1,
        typeof props.leaderIndex === "number"
          ? props.leaderIndex
          : typeof props.leaderIndex === "string"
            ? parseInt(props.leaderIndex, 10)
            : rawPoints.length - 1,
      ),
    );

    // ── Geometry ────────────────────────────────────────────────
    // ViewBox 100x60; 6-unit margin all sides for axis labels and
    // dot overflow at edge points.
    const W = 100;
    const H = 60;
    const M = 6;
    const innerW = W - 2 * M;
    const innerH = H - 2 * M;
    const values = rawPoints.map((p) => p.value);
    const vMin = Math.min(...values);
    const vMax = Math.max(...values);
    const vRange = Math.max(vMax - vMin, 1); // guard against flat data
    const xStep = innerW / (rawPoints.length - 1);
    const xy = rawPoints.map((p, i) => ({
      x: M + i * xStep,
      y: M + innerH - ((p.value - vMin) / vRange) * innerH,
      label: p.label,
      value: p.value,
    }));

    // ── Polyline path string ────────────────────────────────────
    const pathD = xy
      .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(2)},${pt.y.toFixed(2)}`)
      .join(" ");
    // Approximate path length for stroke-dasharray. Computed via
    // accumulated segment distances; not exact for stroke-linejoin:
    // round (rounded joins add a small length) but within ~5% which
    // the dashoffset trick tolerates without visible artefact.
    let pathLen = 0;
    for (let i = 1; i < xy.length; i++) {
      const dx = xy[i].x - xy[i - 1].x;
      const dy = xy[i].y - xy[i - 1].y;
      pathLen += Math.sqrt(dx * dx + dy * dy);
    }
    const pathLenStr = pathLen.toFixed(2);

    // ── Dots ────────────────────────────────────────────────────
    // Staggered animation-delays after the line finishes drawing.
    // Line: 0.9s lead-in + 1.5s draw = 2.4s. Dots start at 2.4s
    // and stagger 0.05s each. If you change the draw delay or
    // duration, update this constant to match.
    const dotsMarkup = xy
      .map((pt, i) => {
        const delay = (2.4 + i * 0.05).toFixed(2);
        const leader = i === leaderIdx ? " leader" : "";
        const r = i === leaderIdx ? 1.4 : 0.9;
        return `<circle class="crt-line-dot${leader}" cx="${pt.x.toFixed(2)}" cy="${pt.y.toFixed(2)}" r="${r}" style="animation-delay: ${delay}s;" />`;
      })
      .join("");

    // ── X-axis labels ───────────────────────────────────────────
    // Per-point labels, no y-axis values (cookbook §P10: "keep
    // chart clean — the leader badge / value carries the impact
    // number, ticks add clutter without information density").
    const labelsMarkup = xy
      .map(
        (pt) =>
          `<text x="${pt.x.toFixed(2)}" y="${(H - 1.5).toFixed(2)}">${esc(pt.label)}</text>`,
      )
      .join("");

    // ── Leader value badge ──────────────────────────────────────
    // Small text above the leader dot; stampSlam in. y = leader.y
    // - 3 to clear the dot. May clip above viewBox top if the
    // leader is the topmost point — acceptable for cookbook usage
    // (leader is typically near the right end, not at the top).
    const leader = xy[leaderIdx];
    const badgeY = (leader.y - 3).toFixed(2);
    const badgeMarkup = `<text class="crt-line-badge" x="${leader.x.toFixed(2)}" y="${badgeY}" text-anchor="middle">${esc(formatNum(leader.value))}</text>`;

    return `<div class="crt" data-text-length="${lenBucket}">${tagBlock}${titleBlock}
  <svg class="crt-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
    <g class="crt-axis">${labelsMarkup}</g>
    <path class="crt-line-path" d="${pathD}" style="stroke-dasharray: ${pathLenStr}; stroke-dashoffset: ${pathLenStr};" />
    ${dotsMarkup}
    ${badgeMarkup}
  </svg>${subBlock}\n</div>`;
  },
  css: (P10_SHARED_CSS + `
/* P10 line variant — polyline path + dots + leader value badge.
   The path draws itself left-to-right via v29-draw (stroke-
   dashoffset animation; the inline style attribute on the <path>
   declares the dasharray + initial dashoffset because the path
   length differs per data set and CSS can't read it at runtime).
   1.5s draw duration with a 0.9s lead-in lets the title settle
   before the line starts moving. */
.crt-line-path {
  fill: none;
  stroke: var(--gold-glow);
  stroke-width: 0.7;
  stroke-linecap: round;
  stroke-linejoin: round;
  animation: v29-draw 1.5s cubic-bezier(0.4, 0, 0.4, 1) 0.9s forwards;
}

/* Dots — non-leader at r=0.9, leader at r=1.4 (set inline as the
   \`r\` SVG attribute; CSS r on SVG <circle> is supported but inline
   is more reliable across renderers). Each dot fades up with a
   per-dot animation-delay set inline (computed in render fn). */
.crt-line-dot {
  fill: var(--bone);
  fill-opacity: 0.7;
  opacity: 0;
  animation: v29-fadeUp 0.3s ease forwards;
}
.crt-line-dot.leader {
  fill: var(--gold-glow);
  fill-opacity: 1;
}

/* Leader value badge — small Anton text stampSlam'd above the
   leader dot. transform-origin: center so the rotate doesn't
   shift position. */
.crt-line-badge {
  font-family: 'Anton', sans-serif;
  font-size: 4.5px;
  fill: var(--gold-glow);
  opacity: 0;
  transform: rotate(-3deg) scale(0.85);
  transform-origin: center;
  animation: v29-stampSlam 0.4s cubic-bezier(0.25, 1.7, 0.4, 1) 2.5s forwards;
}

/* Status palette ancestor selectors — repaint the line stroke,
   leader dot fill, and badge fill per scene-wide mood. The
   anim-id middle clause keeps this card's CSS free of foreign
   data-anim-id references. */
[data-status-mood="alert"] [data-anim-id="chart-line"] .crt-line-path {
  stroke: var(--alert-glow);
}
[data-status-mood="alert"] [data-anim-id="chart-line"] .crt-line-dot.leader,
[data-status-mood="alert"] [data-anim-id="chart-line"] .crt-line-badge {
  fill: var(--alert-glow);
}
[data-status-mood="success"] [data-anim-id="chart-line"] .crt-line-path {
  stroke: var(--success-glow);
}
[data-status-mood="success"] [data-anim-id="chart-line"] .crt-line-dot.leader,
[data-status-mood="success"] [data-anim-id="chart-line"] .crt-line-badge {
  fill: var(--success-glow);
}
`).trim(),
};

const CHART_BAR: CssAnimationDef = {
  id: "chart-bar",
  category: "cookbook",
  label: "Chart bar (P10)",
  description:
    "Cookbook P10 (bar variant) — categorical comparison chart. " +
    "3–6 bars; each reveals from the baseline-up via v29-barReveal " +
    "(staggered ~100ms per bar); leader renders in accent colour " +
    "with a larger value label. Use when the beat is 'here's the " +
    "comparison' — store performance, category shares, A vs B vs " +
    "C numerical contrasts.",
  formatVersions: ["v29"],
  // v0.31.0i — `solo` only: full-canvas data-evidence beat. Same
  // rationale as chart-line — the chart needs the frame for
  // baseline-up reveals + axis labels + per-bar values.
  recommendedCompositions: ["solo"],
  defaultProps: {
    tag: "Q3 SALES",
    title: "STORE PERFORMANCE",
    sub: "MUMBAI LEADS BY 2X",
    point1Label: "DEL", point1Value: 12,
    point2Label: "BLR", point2Value: 18,
    point3Label: "MUM", point3Value: 35,
    point4Label: "PUN", point4Value: 14,
    point5Label: "CHN", point5Value: 16,
    leaderIndex: 2,
  },
  supportedLooks: ["editorial"],
  render(props) {
    const tag = typeof props.tag === "string" ? props.tag : "";
    const title = typeof props.title === "string" ? props.title : "";
    const sub = typeof props.sub === "string" ? props.sub : "";
    const lenBucket = bucketTextLength(title);

    // Collect bars from the 6 hardcoded slots (line variant
    // shares this slot shape for editor symmetry — bar variant
    // typically uses ≤5).
    const rawBars: Array<{ label: string; value: number }> = [];
    for (let i = 1; i <= 6; i++) {
      const label = String(props[`point${i}Label`] ?? "");
      const valueRaw = props[`point${i}Value`];
      const value =
        typeof valueRaw === "number"
          ? valueRaw
          : typeof valueRaw === "string"
            ? parseFloat(valueRaw)
            : NaN;
      if (label && Number.isFinite(value)) {
        rawBars.push({ label, value });
      }
    }

    const tagBlock =
      tag.length > 0 ? `\n  <span class="crt-tag">${esc(tag)}</span>` : "";
    const titleBlock =
      title.length > 0
        ? `\n  <span class="crt-title">${esc(title)}</span>`
        : "";
    const subBlock =
      sub.length > 0 ? `\n  <span class="crt-sub">${esc(sub)}</span>` : "";

    if (rawBars.length < 1) {
      // No data → chrome only.
      return `<div class="crt" data-text-length="${lenBucket}">${tagBlock}${titleBlock}${subBlock}\n</div>`;
    }

    const leaderIdx = Math.max(
      0,
      Math.min(
        rawBars.length - 1,
        typeof props.leaderIndex === "number"
          ? props.leaderIndex
          : typeof props.leaderIndex === "string"
            ? parseInt(props.leaderIndex, 10)
            : 0,
      ),
    );

    // ── Geometry ────────────────────────────────────────────────
    // ViewBox 100x60 with 6-unit margin (matches line variant). 
    // Slot-based layout: each bar occupies an equal slot; bar
    // width is 80% of the slot, with 10% padding on each side
    // (20% total gap relative to slot). Anchors at zero baseline
    // (the cookbook assumes non-negative values; cookbook §P10
    // bar variant: "categorical compare with a zero baseline").
    const W = 100;
    const H = 60;
    const M = 6;
    const innerW = W - 2 * M;
    const innerH = H - 2 * M;
    const baselineY = M + innerH; // bottom of chart area
    const slotWidth = innerW / rawBars.length;
    const barWidth = slotWidth * 0.8;
    const slotPad = slotWidth * 0.1;
    const values = rawBars.map((b) => b.value);
    const vMax = Math.max(...values, 1); // guard against all-zero

    const bars = rawBars.map((b, i) => {
      const slotX = M + i * slotWidth;
      const x = slotX + slotPad;
      const heightFrac = Math.max(0, b.value) / vMax;
      const barH = heightFrac * innerH;
      const y = baselineY - barH;
      const cx = x + barWidth / 2;
      return {
        x,
        y,
        w: barWidth,
        h: barH,
        cx,
        label: b.label,
        value: b.value,
      };
    });

    // ── Bars ────────────────────────────────────────────────────
    // Each bar reveals from baseline-up via v29-barReveal, with
    // 0.1s stagger starting at 0.8s. If you change the start or
    // stagger constants, update the smoke test's expected delays
    // and the planner guidance ("staggered ~100ms").
    const barsMarkup = bars
      .map((b, i) => {
        const delay = (0.8 + i * 0.1).toFixed(2);
        const leader = i === leaderIdx ? " leader" : "";
        return `<rect class="crt-bar${leader}" x="${b.x.toFixed(2)}" y="${b.y.toFixed(2)}" width="${b.w.toFixed(2)}" height="${b.h.toFixed(2)}" style="animation-delay: ${delay}s;" />`;
      })
      .join("");

    // ── X-axis labels (under each bar) ──────────────────────────
    const labelsMarkup = bars
      .map(
        (b) =>
          `<text class="crt-bar-label" x="${b.cx.toFixed(2)}" y="${(H - 1.5).toFixed(2)}">${esc(b.label)}</text>`,
      )
      .join("");

    // ── Value labels (above each bar) ───────────────────────────
    // Staggered fade-up matching bar reveal order. Leader value
    // label is larger and accent-coloured (via .leader class).
    const valuesMarkup = bars
      .map((b, i) => {
        const delay = (1.5 + i * 0.05).toFixed(2);
        const leader = i === leaderIdx ? " leader" : "";
        const ty = (b.y - 1).toFixed(2);
        return `<text class="crt-bar-value${leader}" x="${b.cx.toFixed(2)}" y="${ty}" style="animation-delay: ${delay}s;">${esc(formatNum(b.value))}</text>`;
      })
      .join("");

    return `<div class="crt" data-text-length="${lenBucket}">${tagBlock}${titleBlock}
  <svg class="crt-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
    <g class="crt-axis">${labelsMarkup}</g>
    ${barsMarkup}
    ${valuesMarkup}
  </svg>${subBlock}\n</div>`;
  },
  css: (P10_SHARED_CSS + `
/* P10 bar variant — rects revealed from baseline-up via the new
   v29-barReveal verb (clip-path inset animation declared in
   baseStyles.ts). The rect exists at full rendered size from
   frame 0; clip-path masks it from the top down until the
   keyframe completes, producing the "grows from baseline"
   effect. Each bar's animation-delay is set inline per render fn
   (stagger 0.1s starting at 0.8s). */
.crt-bar {
  fill: var(--bone);
  fill-opacity: 0.4;
  clip-path: inset(100% 0 0 0);
  animation: v29-barReveal 0.5s cubic-bezier(0.3, 0.7, 0.4, 1) forwards;
}
.crt-bar.leader {
  fill: var(--gold-glow);
  fill-opacity: 1;
}

/* Category labels — under each bar at the bottom margin. Same
   text styling as the shared .crt-axis text (font-family,
   text-anchor) inherits via the parent <g class="crt-axis"> for
   line variant; bar variant emits labels OUTSIDE the .crt-axis
   group (since the bar variant uses no axis lines), so the rule
   below restates the typography. */
.crt-bar-label {
  font-family: 'Manrope', sans-serif;
  font-size: 3px;
  fill: var(--bone);
  fill-opacity: 0.6;
  text-anchor: middle;
}

/* Value labels — above each bar. Default labels are bone-tinted
   Anton at 3.5px; leader label bumps to 4.5px and accent-coloured.
   Staggered fade-up matching bar reveal order. */
.crt-bar-value {
  font-family: 'Anton', sans-serif;
  font-size: 3.5px;
  fill: var(--bone);
  fill-opacity: 0.8;
  text-anchor: middle;
  opacity: 0;
  animation: v29-fadeUp 0.3s ease forwards;
}
.crt-bar-value.leader {
  font-size: 4.5px;
  fill: var(--gold-glow);
  fill-opacity: 1;
}

/* Status palette ancestor selectors — leader bar fill, leader
   value label fill, per scene-wide mood. */
[data-status-mood="alert"] [data-anim-id="chart-bar"] .crt-bar.leader,
[data-status-mood="alert"] [data-anim-id="chart-bar"] .crt-bar-value.leader {
  fill: var(--alert-glow);
}
[data-status-mood="success"] [data-anim-id="chart-bar"] .crt-bar.leader,
[data-status-mood="success"] [data-anim-id="chart-bar"] .crt-bar-value.leader {
  fill: var(--success-glow);
}
`).trim(),
};

// ─── v0.31.0j — P08 Cookbook Quote Card (self + authority) ────────
//
// Cookbook P08. One voice, one line, carry the weight. Two variants
// land together as a pair, sharing P08_SHARED_CSS but differing in
// portrait shape, entry motion identity, and accent treatment:
//
//   - QUOTE_SELF — the creator's personal verdict. Circular portrait
//     (warm, intimate), v29-fadeUp on every element (gentle), gold
//     ring around the portrait. The "trust me" beat — what YOU
//     would say to a customer if they stood in front of you.
//
//   - QUOTE_AUTHORITY — institutional citation. Rounded-square seal
//     (formal, document-coded), v29-paperDrop on the seal (weighty,
//     same verb that drops bills/documents in v0.27/v0.28 cards),
//     v29-stampSlam on the attribution badge. The "trust them" beat
//     — RBI, SEBI, BIS, a CA, a published study.
//
// Cookbook §P08: "Don't conflate them — the visual contract is
// different." Two cards in the registry, two templates in
// sceneTemplates.ts, two CSS treatments. Same precedent v0.31.0a
// (P04), v0.31.0h (P12), v0.31.0i (P10) used for pair variants.
//
// ── Image handling ────────────────────────────────────────────────
//
// P08 is the FIRST cookbook card to embed an inline image. Earlier
// cookbook cards (P01/P02/P04/P10/P11/P12) are content-only — text +
// numbers + SVG, no asset URLs. The portrait/seal is small (~120-180px
// on a 1080-wide canvas) and tightly coupled to the attribution
// layout, so the URL prop lives on cssAnimationProps directly (the
// portraitUrl / sealUrl prop names match the variant's editorial
// shape) rather than via a separate ai_image pane in secondary.
//
// Fallback: when the URL is empty / non-string, the render fn
// substitutes a `.qte-initials` span derived from attrName via
// deriveInitials(). For QUOTE_SELF, maxChars=2 (person initials:
// "Aman Verma" → "AV"). For QUOTE_AUTHORITY, maxChars=4
// (institution abbreviation: "Reserve Bank of India" with maxChars=4
// → "RESE"; the user typically supplies "RBI" directly so the
// abbreviation reads as the institution's known acronym).
//
// ── Status palette ────────────────────────────────────────────────
//
// Both variants compose with scene-wide data-status-mood:
//   - Quote text stays bone (readability over emphasis)
//   - Quotation marks (::before/::after) and attribution name shift
//     to mood-glow (gold default → alert-glow / success-glow)
//   - Self variant's portrait ring shifts to mood-glow
//   - Authority variant's seal border shifts to mood-glow
//
// ── Selector hygiene ──────────────────────────────────────────────
//
// P08_SHARED_CSS gets concatenated into BOTH variant defs verbatim.
// The status-palette ancestor selectors in the shared block use
// only `[data-status-mood="X"] .qte-quote::before` /
// `.qte-attr-name` (no `[data-anim-id]` middle clause) because
// `.qte-*` classes are unique to P08 cards — listing both ids in a
// comma-joined selector would violate lookCoverage.smoke.mjs's
// "each card's CSS only references its own data-anim-id" rule (the
// same rule P10 navigated with `.crt`-unique scoping and P12 with
// `.sol`-unique scoping). The per-variant CSS blocks DO carry
// [data-anim-id] middle clauses pinned to their own id — they
// paint variant-specific modifier classes (.qte-portrait-slot.self
// vs .qte-portrait-slot.authority carry DIFFERENT border-color
// declarations + entry motion + initials-fallback styling), so
// they need the tighter specificity to bind to their own variant
// and beat base rules in source order.
const P08_SHARED_CSS = `
.qte {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  padding: 6cqw;
  background: var(--ink);
  text-align: center;
}
.qte-portrait-slot {
  width: 16cqw;
  height: 16cqw;
  margin-bottom: 3cqw;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  opacity: 0;
}
.qte-portrait-slot img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.qte-initials {
  font-family: 'Anton', sans-serif;
  font-size: 5.5cqw;
  color: var(--ink);
  background: var(--gold-glow);
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  letter-spacing: 0.05cqw;
}
.qte-quote {
  font-family: 'Fraunces', serif;
  font-style: italic;
  font-size: calc(5cqw * var(--v29-size-mult, 1));
  line-height: 1.25;
  color: var(--bone);
  max-width: 88%;
  opacity: 0;
}
.qte-quote::before {
  content: "\\201C";
  font-size: 1.2em;
  line-height: 0;
  vertical-align: -0.2em;
  margin-right: 0.1em;
  color: var(--gold-glow);
}
.qte-quote::after {
  content: "\\201D";
  font-size: 1.2em;
  line-height: 0;
  vertical-align: -0.2em;
  margin-left: 0.1em;
  color: var(--gold-glow);
}
.qte-attr {
  margin-top: 4cqw;
  display: flex;
  flex-direction: column;
  align-items: center;
  opacity: 0;
}
.qte-attr-name {
  font-family: 'Anton', sans-serif;
  font-size: calc(2.4cqw * var(--v29-size-mult, 1));
  letter-spacing: 0.1cqw;
  color: var(--gold-glow);
  text-transform: uppercase;
}
.qte-attr-role {
  font-family: 'Manrope', sans-serif;
  font-weight: 600;
  font-size: calc(1.7cqw * var(--v29-size-mult, 1));
  letter-spacing: 0.08cqw;
  color: var(--bone);
  text-transform: uppercase;
  margin-top: 0.4cqw;
  opacity: 0.7;
}

/* Title-length auto-fit on the QUOTE TEXT (the dominant element).
   Bucketing on the quote (not attribution / role) because the quote
   is the visual centroid of the card — attribution is a label, not
   a hero element. Short quotes ("Yes." 4c) bump the size up; long
   quotes (~160c) compress so the text fits comfortably without
   wrapping to 5+ lines. */
.qte[data-text-length="short"] .qte-quote {
  font-size: calc(6.5cqw * var(--v29-size-mult, 1));
}
.qte[data-text-length="long"] .qte-quote {
  font-size: calc(3.8cqw * var(--v29-size-mult, 1));
}

/* Status palette ancestor selectors — repaint the quote marks and
   attribution name on scene-wide mood. lookCoverage.smoke.mjs
   forbids any card's CSS from referencing another card's data-anim-id
   ("each card's CSS only references its own data-anim-id" rule).
   Since this shared block is concatenated into BOTH P08 card defs
   verbatim, a comma-joined union pinning both ids in the same
   selector list would mean each card's CSS contains the other
   card's id. Drop the anim-id middle clause and rely on the
   '.qte-quote' / '.qte-attr-name' class uniqueness for scoping —
   those classes only exist inside '.qte', which only P08 cards
   emit. Same precedent P10 set for '.crt' (v0.31.0i) and P12 set
   for '.sol' (v0.31.0h). The PER-VARIANT CSS blocks below DO
   carry an anim-id middle clause pinned to their own id only,
   because they paint variant-specific modifier classes (e.g.
   .qte-portrait-slot.self vs .qte-portrait-slot.authority carry
   different border-color, motion, and initials-fallback shapes
   — these need per-variant scoping). */
[data-status-mood="alert"] .qte-quote::before,
[data-status-mood="alert"] .qte-quote::after,
[data-status-mood="alert"] .qte-attr-name {
  color: var(--alert-glow);
}
[data-status-mood="success"] .qte-quote::before,
[data-status-mood="success"] .qte-quote::after,
[data-status-mood="success"] .qte-attr-name {
  color: var(--success-glow);
}
`;

const QUOTE_SELF: CssAnimationDef = {
  id: "quote-self",
  // v0.29.0k — picker grouping category.
  category: "cookbook",
  label: "Quote self (P08)",
  description:
    "Cookbook P08 (self variant) — personal verdict from the creator. " +
    "Circular portrait, warm fadeUp entrance, gold accents. Use for " +
    "'trust me' beats — your line as if speaking directly to a " +
    "customer. Distinct from quote-authority, which carries " +
    "institutional weight.",
  formatVersions: ["v29"],
  // v0.31.0j — `solo` only: full-canvas P08 takeover. The quote +
  // portrait + attribution layout reads vertically; cropping into a
  // split or anchored pane breaks the typographic hierarchy and the
  // portrait/seal becomes too small to identify.
  recommendedCompositions: ["solo"],
  defaultProps: {
    quote: "Gold isn't an investment. It's how you keep your money from disappearing.",
    attrName: "Aman Verma",
    attrRole: "Founder, Acme Studio",
    portraitUrl: "",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const quote = typeof props.quote === "string" ? props.quote : "";
    const attrName = typeof props.attrName === "string" ? props.attrName : "";
    const attrRole = typeof props.attrRole === "string" ? props.attrRole : "";
    const portraitUrl =
      typeof props.portraitUrl === "string" ? props.portraitUrl : "";
    // v0.31.0j — content-length bucket on the QUOTE text (not the
    // attribution). The quote is the dominant element; attribution
    // is supporting metadata.
    const lenBucket = bucketTextLength(quote);

    const portraitInner = portraitUrl
      ? `<img src="${esc(portraitUrl)}" alt="" />`
      : `<span class="qte-initials">${esc(deriveInitials(attrName, 2))}</span>`;

    // Portrait slot only renders if there's SOMETHING to put in it
    // (URL or attrName for initials). All-empty → omit the slot
    // entirely so the quote breathes vertically without a hollow
    // square taking up space at the top.
    const portraitBlock =
      portraitUrl || attrName
        ? `\n  <div class="qte-portrait-slot self">${portraitInner}</div>`
        : "";
    const quoteBlock =
      quote.length > 0
        ? `\n  <p class="qte-quote">${esc(quote)}</p>`
        : "";
    const attrBlock =
      attrName || attrRole
        ? `\n  <div class="qte-attr">${
            attrName
              ? `<span class="qte-attr-name">${esc(attrName)}</span>`
              : ""
          }${
            attrRole
              ? `<span class="qte-attr-role">${esc(attrRole)}</span>`
              : ""
          }</div>`
        : "";

    return `<div class="qte" data-text-length="${lenBucket}">${portraitBlock}${quoteBlock}${attrBlock}\n</div>`;
  },
  css: (P08_SHARED_CSS + `
/* P08 self variant — circular portrait with gold ring, gentle
   fadeUp entrance on every element. The cookbook's "trust me" beat:
   warm palette, conversational typography, no heavy weight on the
   accent treatments. */
.qte-portrait-slot.self {
  border-radius: 50%;
  border: 0.4cqw solid var(--gold-glow);
  animation: v29-fadeUp 0.5s ease 0.3s forwards;
}
[data-anim-id="quote-self"] .qte-quote {
  animation: v29-fadeUp 0.5s ease 0.7s forwards;
}
[data-anim-id="quote-self"] .qte-attr {
  animation: v29-fadeUp 0.4s ease 1.1s forwards;
}
[data-anim-id="quote-self"] .qte-initials {
  border-radius: 50%;
}
/* Status palette — repaint the gold portrait ring. Selectors pin
   [data-anim-id="quote-self"] middle clause to keep this variant's
   CSS free of foreign anim-id references (the comma-joined shared
   block above already carries both ids; here we narrow to the
   self variant only because the .self modifier class is unique
   to this card). */
[data-status-mood="alert"] [data-anim-id="quote-self"] .qte-portrait-slot.self {
  border-color: var(--alert-glow);
}
[data-status-mood="success"] [data-anim-id="quote-self"] .qte-portrait-slot.self {
  border-color: var(--success-glow);
}
`).trim(),
};

const QUOTE_AUTHORITY: CssAnimationDef = {
  id: "quote-authority",
  category: "cookbook",
  label: "Quote authority (P08)",
  description:
    "Cookbook P08 (authority variant) — institutional citation. " +
    "Rounded-square seal, paperDrop entrance, stampSlam attribution. " +
    "Use for 'trust them' beats — RBI / SEBI / BIS / published " +
    "studies. Distinct from quote-self, which carries the creator's " +
    "personal voice.",
  formatVersions: ["v29"],
  // v0.31.0j — `solo` only. Same rationale as quote-self.
  recommendedCompositions: ["solo"],
  defaultProps: {
    quote: "Gold loans against ornaments are subject to LTV of 75% of gold value.",
    attrName: "RBI",
    attrRole: "Reserve Bank of India · Circular 2024-25/87",
    sealUrl: "",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const quote = typeof props.quote === "string" ? props.quote : "";
    const attrName = typeof props.attrName === "string" ? props.attrName : "";
    const attrRole = typeof props.attrRole === "string" ? props.attrRole : "";
    const sealUrl = typeof props.sealUrl === "string" ? props.sealUrl : "";
    const lenBucket = bucketTextLength(quote);

    // maxChars=4 — institution names (RBI, SEBI, BIS) tend to be 3-4
    // chars when abbreviated, vs persons' 2 initials.
    const portraitInner = sealUrl
      ? `<img src="${esc(sealUrl)}" alt="" />`
      : `<span class="qte-initials">${esc(deriveInitials(attrName, 4))}</span>`;

    const portraitBlock =
      sealUrl || attrName
        ? `\n  <div class="qte-portrait-slot authority">${portraitInner}</div>`
        : "";
    const quoteBlock =
      quote.length > 0
        ? `\n  <p class="qte-quote">${esc(quote)}</p>`
        : "";
    const attrBlock =
      attrName || attrRole
        ? `\n  <div class="qte-attr">${
            attrName
              ? `<span class="qte-attr-name">${esc(attrName)}</span>`
              : ""
          }${
            attrRole
              ? `<span class="qte-attr-role">${esc(attrRole)}</span>`
              : ""
          }</div>`
        : "";

    return `<div class="qte" data-text-length="${lenBucket}">${portraitBlock}${quoteBlock}${attrBlock}\n</div>`;
  },
  css: (P08_SHARED_CSS + `
/* P08 authority variant — rounded-square seal with bone border,
   weighty paperDrop entrance. The cookbook's "trust them" beat:
   document-coded shape, formal weight, motion verb (paperDrop)
   that lands a piece of paper from above. Same verb that drops
   bills/documents in v0.27 BILL_CARD and v0.28 ANCHORED_SCROLL —
   the cookbook reuses it here because the institutional voice
   reads in the same "document slamming down" register. */
.qte-portrait-slot.authority {
  border-radius: 1cqw;
  border: 0.4cqw solid var(--bone);
  transform: translateY(-100%);
  animation: v29-paperDrop 0.5s cubic-bezier(0.2, 1.4, 0.5, 1) 0.3s forwards;
}
[data-anim-id="quote-authority"] .qte-quote {
  animation: v29-fadeUp 0.5s ease 0.9s forwards;
}
[data-anim-id="quote-authority"] .qte-attr {
  opacity: 0;
  transform: rotate(-2deg) scale(0.9);
  animation: v29-stampSlam 0.4s cubic-bezier(0.25, 1.7, 0.4, 1) 1.3s forwards;
}
/* Authority initials fallback — bone background, ink text, rounded-
   square shape (matches the seal slot). Smaller font (3.5cqw vs
   self's 5.5cqw) because institution abbreviations carry 3-4 chars
   (RBI, SEBI, BIS) vs the 2-char person-initials self uses. */
[data-anim-id="quote-authority"] .qte-initials {
  border-radius: 1cqw;
  background: var(--bone);
  color: var(--ink);
  font-size: 3.5cqw;
}
/* Status palette — repaint the bone seal border on mood. */
[data-status-mood="alert"] [data-anim-id="quote-authority"] .qte-portrait-slot.authority {
  border-color: var(--alert-glow);
}
[data-status-mood="success"] [data-anim-id="quote-authority"] .qte-portrait-slot.authority {
  border-color: var(--success-glow);
}
`).trim(),
};

// ─── v0.31.0k — P07 Cookbook Bill / Doc Drop ─────────────────────
//
// Cookbook P07. Paper. Numbers. The proof. Two variants land
// together as a pair, sharing P07_SHARED_CSS (aged-paper card chrome,
// paperDrop entrance, document-style typography) but differing in
// content layout and emphasis mechanism:
//
//   - BILL_DROP — itemized cost evidence. 3-4 label/value row pairs,
//     a clear total at the bottom, optional verdict stamp at the
//     top-right corner ("8% LOSS", "₹3,200 OVERPAID"). Tabular
//     Manrope-only typography. Use for "look what they charged" /
//     "here's the cost breakdown" beats.
//
//   - DOC_DROP — newspaper clipping. Bold Fraunces serif headline,
//     3-4 sentence Manrope prose paragraph with ONE phrase
//     highlighted in gold via markdown-light `**phrase**` syntax,
//     byline + date footer. Use for "this was reported" / "this is
//     what the regulator said" beats.
//
// Both share:
//   - `v29-paperDrop` entrance (same verb v0.27 BILL_CARD and v0.28
//     ANCHORED_SCROLL use — the cookbook's institutional "document
//     slamming down" register).
//   - Aged-paper background palette (#f7ecd0 bone-tinted with
//     warmer cast than the v29 --bone token's #f5f0e6; the cookbook
//     wants the warmer cast for the "physical document" reading).
//   - Optional scene-wide status mood (alert / success / gold)
//     repainting the stamp border (bill) or mark underline (doc).
//
// Cookbook §P07: "Both drop in from above via v29-paperDrop. Both
// feel like physical artifacts." Two cards in the registry, two
// templates in sceneTemplates.ts. Same precedent v0.31.0a (P04),
// v0.31.0h (P12), v0.31.0i (P10), v0.31.0j (P08) used for pair
// variants.
//
// ── Architectural notes ───────────────────────────────────────────
//
// The spec for v0.31.0k showed `.bdrop` carrying both `transform:
// translate(-50%, -50%)` (for absolute-positioned centering) AND
// `animation: v29-paperDrop` (which animates `transform` — wiping
// the centering offset). Restructured during implementation:
//
//   - `.bdrop` is the absolute-positioned flex-centered host
//     (inset:0; display:flex; align-items:center; justify-content:
//     center). NO animation. This keeps the paper centered
//     irrespective of the keyframe's transform sequence.
//   - `.bdrop-card` is the actual paper element. Width/padding/
//     background/shadow live here; v29-paperDrop is applied here.
//     position:relative so the absolute .bdrop-stamp child anchors
//     against the paper, not against the scene.
//   - data-text-length stays on .bdrop (the wrapper) so content-
//     aware selectors read .bdrop[data-text-length="..."] regardless
//     of which variant is rendering.
//
// ── Selector hygiene ──────────────────────────────────────────────
//
// P07_SHARED_CSS gets concatenated into BOTH variant defs verbatim.
// Per the lookCoverage.smoke.mjs "no foreign data-anim-id" rule,
// the shared block uses ONLY class-only selectors (.bdrop-stamp,
// not `[data-anim-id="bill-drop"] .bdrop-stamp`) — `.bdrop-*` class
// names are unique to P07, so class-only scoping is sufficient.
// Same precedent P08 set with `.qte-*` (v0.31.0j), P10 with
// `.crt-*` (v0.31.0i), and P12 with `.sol-*` (v0.31.0h).
//
// The per-variant CSS blocks DO carry `[data-anim-id]` middle
// clauses pinned to their own id — they paint variant-specific
// layout classes (.bdrop-row / .bdrop-total only ever appear on
// bill cards; .bdrop-doc-headline / .bdrop-doc-para / .bdrop-doc-foot
// only on doc cards) and variant-specific status overrides
// (.bdrop-stamp border-color for bill; .bdrop-doc-para mark
// background for doc). Pinning to the own variant's anim-id keeps
// each variant's CSS free of foreign anim-id references.
//
// ── Motion verbs ──────────────────────────────────────────────────
//
// No new verbs. P07 reuses three from the existing 9-verb cookbook
// inventory:
//   - v29-paperDrop (the .bdrop-card entrance, both variants;
//     same cubic-bezier(0.2,1.4,0.5,1) curve quote-authority uses
//     for its seal — already in V28_ALLOWED_BEZIERS since v0.31.0j).
//   - v29-fadeUp (title/rows/total/headline/para/footer staggered
//     content reveal).
//   - v29-stampSlam (bill's optional verdict stamp at top-right
//     corner, fired at 1.4s after the paper finishes settling at
//     ~1.0s).
const P07_SHARED_CSS = `
.bdrop {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4cqw;
}
.bdrop-card {
  position: relative;
  width: 80cqw;
  padding: 5cqw 6cqw;
  background: #f7ecd0;
  background-image:
    radial-gradient(circle at 20% 30%, rgba(0,0,0,0.02) 0%, transparent 40%),
    radial-gradient(circle at 80% 70%, rgba(0,0,0,0.02) 0%, transparent 50%);
  box-shadow:
    0 1.2cqw 2.5cqw rgba(0,0,0,0.45),
    inset 0 0 0 0.15cqw rgba(0,0,0,0.08);
  /* paperDrop entrance. The card drops in from above with a slight
     -3° settle rotation (per the v29-paperDrop keyframe end-state).
     cubic-bezier(0.2,1.4,0.5,1) for an overshoot bounce — same
     curve quote-authority uses for its seal entrance. */
  opacity: 0;
  animation: v29-paperDrop 0.7s cubic-bezier(0.2, 1.4, 0.5, 1) 0.2s forwards;
}
.bdrop-title {
  font-family: 'Manrope', sans-serif;
  font-weight: 800;
  font-size: calc(2.2cqw * var(--v29-size-mult, 1));
  letter-spacing: 0.15cqw;
  text-transform: uppercase;
  color: #2a1810;
  text-align: center;
  margin-bottom: 2cqw;
  padding-bottom: 1.5cqw;
  border-bottom: 0.2cqw solid rgba(0,0,0,0.15);
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 0.7s forwards;
}
/* Optional corner stamp — only emitted by BILL_DROP.render when
   stampText is non-empty. Lives in the shared block for stylistic
   centralisation; harmless if never instantiated on a doc-drop
   card (doc-drop never emits .bdrop-stamp markup). The status
   palette repaints (alert/success borders) live in the BILL_DROP
   per-variant block — those selectors are pinned with an anim-id
   middle clause for the bill variant so the doc-drop card's CSS
   stays free of foreign anim-id references. */
.bdrop-stamp {
  position: absolute;
  top: 2cqw;
  right: 2cqw;
  font-family: 'Anton', sans-serif;
  font-size: calc(2.6cqw * var(--v29-size-mult, 1));
  letter-spacing: 0.05cqw;
  padding: 0.8cqw 1.5cqw;
  border: 0.3cqw solid var(--gold-deep);
  color: var(--gold-deep);
  /* -12deg counter-clockwise tilt per cookbook reference. Don't
     flip the sign — the cookbook stamp tilts to the upper-left. */
  transform: rotate(-12deg) scale(2);
  opacity: 0;
  animation: v29-stampSlam 0.5s cubic-bezier(0.25, 1.7, 0.4, 1) 1.4s forwards;
}
`;

const BILL_DROP: CssAnimationDef = {
  id: "bill-drop",
  // v0.29.0k — picker grouping category.
  category: "cookbook",
  label: "Bill drop (P07)",
  description:
    "Cookbook P07 (bill variant) — itemized cost evidence on " +
    "aged-paper background. Paper drops from above; rows fade in " +
    "top-to-bottom; optional verdict stamp lands at top-right " +
    "corner. Use for 'look what they charged you' / 'here's the " +
    "cost breakdown' beats.",
  formatVersions: ["v29"],
  // v0.31.0k — `solo` only: full-canvas P07 takeover. The bill's
  // tabular layout reads vertically and cropping into a split
  // pane breaks the row-and-total typographic hierarchy.
  recommendedCompositions: ["solo"],
  defaultProps: {
    title: "RECEIPT — 20 OCT 2025",
    item1Label: "22K gold (10g)",
    item1Value: "₹48,000",
    item2Label: "Making charges (12%)",
    item2Value: "₹5,760",
    item3Label: "GST (3%)",
    item3Value: "₹1,613",
    item4Label: "",
    item4Value: "",
    totalLabel: "TOTAL PAID",
    totalValue: "₹55,373",
    stampText: "8% LOSS",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const title = typeof props.title === "string" ? props.title : "";
    const totalLabel =
      typeof props.totalLabel === "string" ? props.totalLabel : "";
    const totalValue =
      typeof props.totalValue === "string" ? props.totalValue : "";
    const stampText =
      typeof props.stampText === "string" ? props.stampText : "";
    // v0.31.0k — content-length bucket on the totalValue (the
    // visual centroid of the bill — the "you paid X" number).
    // Title and row values are supporting metadata.
    const lenBucket = bucketTextLength(totalValue);

    // Collect non-empty rows. Slot-paired editor: 4 hardcoded
    // (item1..item4)Label/Value pairs. Skip pair entirely if both
    // halves are empty — empty slots render as nothing, same as
    // P02 bullets and P10 chart points.
    const rows: Array<{ label: string; value: string }> = [];
    for (let i = 1; i <= 4; i++) {
      const label = String(props[`item${i}Label`] ?? "");
      const value = String(props[`item${i}Value`] ?? "");
      if (label || value) rows.push({ label, value });
    }
    // Row stagger: animation-delay set inline on each row. CSS
    // can't nth-child-stagger animation-delay across an arbitrary
    // number of children without a long list of rules; inline
    // styles are the cleanest way. Starts at 0.9s (after the
    // title's 0.7s fadeUp), 50ms stagger.
    const rowsMarkup = rows
      .map((row, i) => {
        const delay = (0.9 + i * 0.05).toFixed(2);
        return `
    <div class="bdrop-row" style="animation-delay: ${delay}s;">
      <span class="bdrop-row-label">${esc(row.label)}</span>
      <span class="bdrop-row-value">${esc(row.value)}</span>
    </div>`;
      })
      .join("");

    const titleBlock =
      title.length > 0
        ? `\n    <div class="bdrop-title">${esc(title)}</div>`
        : "";
    const totalBlock =
      totalLabel || totalValue
        ? `\n    <div class="bdrop-total">
      <span>${esc(totalLabel)}</span>
      <span class="bdrop-total-value">${esc(totalValue)}</span>
    </div>`
        : "";
    const stampBlock =
      stampText.length > 0
        ? `\n    <div class="bdrop-stamp">${esc(stampText)}</div>`
        : "";

    return `<div class="bdrop" data-text-length="${lenBucket}">
  <div class="bdrop-card">${titleBlock}${rowsMarkup}${totalBlock}${stampBlock}
  </div>
</div>`;
  },
  css: (P07_SHARED_CSS + `
/* P07 bill variant — itemized rows + total row + optional corner
   stamp. Tabular Manrope-only typography. The cookbook's "look
   what they charged you" beat: numbers in tabular-nums alignment,
   total row separated by a thicker border, stamp slamming in at
   the corner if the verdict is loud enough to need calling out. */
[data-anim-id="bill-drop"] .bdrop-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding: 0.8cqw 0;
  font-family: 'Manrope', sans-serif;
  font-size: calc(2cqw * var(--v29-size-mult, 1));
  color: #2a1810;
  opacity: 0;
  /* animation-delay set inline per row (0.90s, 0.95s, 1.00s, 1.05s) */
  animation: v29-fadeUp 0.35s ease forwards;
}
[data-anim-id="bill-drop"] .bdrop-row-label {
  letter-spacing: 0.05cqw;
}
[data-anim-id="bill-drop"] .bdrop-row-value {
  font-weight: 700;
  /* tabular-nums: digit glyphs occupy equal horizontal space, so
     ₹12,400 and ₹5,760 align cleanly when stacked. Important for
     the "this looks like a real receipt" feel. */
  font-variant-numeric: tabular-nums;
}
[data-anim-id="bill-drop"] .bdrop-total {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding-top: 1.2cqw;
  margin-top: 0.8cqw;
  border-top: 0.25cqw solid rgba(0,0,0,0.4);
  font-family: 'Manrope', sans-serif;
  font-weight: 800;
  font-size: calc(2.8cqw * var(--v29-size-mult, 1));
  color: #2a1810;
  letter-spacing: 0.05cqw;
  text-transform: uppercase;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 1.25s forwards;
}
[data-anim-id="bill-drop"] .bdrop-total-value {
  font-size: calc(3.4cqw * var(--v29-size-mult, 1));
  font-variant-numeric: tabular-nums;
}
/* Content-aware sizing on the bill's totalValue — short totals
   ("₹99" 3c) bump up so the punchline reads big; long totals
   ("₹1,33,45,000 INR" 17c) compress so they fit on one line
   without wrapping. */
[data-anim-id="bill-drop"] .bdrop[data-text-length="short"] .bdrop-total-value {
  font-size: calc(4.2cqw * var(--v29-size-mult, 1));
}
[data-anim-id="bill-drop"] .bdrop[data-text-length="long"] .bdrop-total-value {
  font-size: calc(2.8cqw * var(--v29-size-mult, 1));
}
/* Status palette on the stamp — repaint border + text color when
   scene-wide data-status-mood is set. The stamp inherits its base
   gold-deep styling from .bdrop-stamp in the shared block; these
   selectors are bill-only because .bdrop-stamp only appears on
   bill cards. [data-anim-id="bill-drop"] middle clause keeps the
   doc-drop card's CSS free of foreign anim-id references. */
[data-status-mood="alert"] [data-anim-id="bill-drop"] .bdrop-stamp {
  border-color: var(--alert);
  color: var(--alert);
}
[data-status-mood="success"] [data-anim-id="bill-drop"] .bdrop-stamp {
  border-color: var(--success);
  color: var(--success);
}
`).trim(),
};

const DOC_DROP: CssAnimationDef = {
  id: "doc-drop",
  category: "cookbook",
  label: "Doc drop (P07)",
  description:
    "Cookbook P07 (doc variant) — newspaper-style clipping on " +
    "aged-paper background. Bold Fraunces serif headline; prose " +
    "paragraph with ONE phrase highlighted in gold (markdown-light " +
    "syntax: wrap the key phrase in **double-asterisks**); byline + " +
    "date footer. Use for 'this was reported' / 'regulator said' " +
    "beats.",
  formatVersions: ["v29"],
  // v0.31.0k — `solo` only. Same rationale as bill-drop.
  recommendedCompositions: ["solo"],
  defaultProps: {
    headline: "RBI tightens gold loan LTV norms to 75%",
    paragraph:
      "Borrowers will now be required to pledge 33% more ornament weight to " +
      "secure the same loan amount, per the latest circular. The change " +
      "**takes effect 1 November** and applies to all NBFC gold loan " +
      "products. Existing loans are grandfathered until renewal.",
    byline: "ECONOMIC TIMES",
    date: "20 OCT 2025",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const headline =
      typeof props.headline === "string" ? props.headline : "";
    const paragraph =
      typeof props.paragraph === "string" ? props.paragraph : "";
    const byline = typeof props.byline === "string" ? props.byline : "";
    const date = typeof props.date === "string" ? props.date : "";
    // v0.31.0k — content-length bucket on the headline (the visual
    // centroid of the doc card — the "what was reported" line).
    // Paragraph is supporting prose; byline/date are metadata.
    const lenBucket = bucketTextLength(headline);

    const headlineBlock =
      headline.length > 0
        ? `\n    <div class="bdrop-doc-headline">${esc(headline)}</div>`
        : "";
    // renderMarkedProse: escape-then-regex. User text is HTML-escaped
    // first (defends against XSS), THEN literal `**...**` patterns
    // are converted to `<mark>...</mark>` for inline gold highlight.
    const paraBlock =
      paragraph.length > 0
        ? `\n    <div class="bdrop-doc-para">${renderMarkedProse(paragraph)}</div>`
        : "";
    const footBlock =
      byline || date
        ? `\n    <div class="bdrop-doc-foot">
      <span>${esc(byline)}</span>
      <span>${esc(date)}</span>
    </div>`
        : "";

    return `<div class="bdrop" data-text-length="${lenBucket}">
  <div class="bdrop-card">${headlineBlock}${paraBlock}${footBlock}
  </div>
</div>`;
  },
  css: (P07_SHARED_CSS + `
/* P07 doc variant — Fraunces serif headline + Manrope prose
   paragraph + byline/date footer. The cookbook's "this was
   reported" beat: editorial-newspaper typography, one gold-
   highlighted phrase carries the punchline. */
[data-anim-id="doc-drop"] .bdrop-doc-headline {
  font-family: 'Fraunces', serif;
  font-weight: 700;
  font-size: calc(3.3cqw * var(--v29-size-mult, 1));
  line-height: 1.15;
  color: #2a1810;
  text-align: left;
  margin-bottom: 1.5cqw;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 0.7s forwards;
}
[data-anim-id="doc-drop"] .bdrop-doc-para {
  font-family: 'Manrope', sans-serif;
  font-weight: 500;
  font-size: calc(1.85cqw * var(--v29-size-mult, 1));
  line-height: 1.5;
  color: #2a1810;
  text-align: left;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 0.95s forwards;
}
/* Inline <mark> highlight — gold underline gradient. Hard stops
   at 65% and 92% produce a highlighter-swipe effect rather than
   a solid background. The gradient renders BEHIND the glyphs so
   the text stays legible (the gradient's transparent regions
   above 92% and below 65% leave the glyph descenders unpainted). */
[data-anim-id="doc-drop"] .bdrop-doc-para mark {
  background:
    linear-gradient(
      to bottom,
      transparent 65%,
      rgba(212, 175, 55, 0.45) 65%,
      rgba(212, 175, 55, 0.45) 92%,
      transparent 92%
    );
  color: inherit;
  padding: 0 0.15em;
  font-weight: 700;
}
[data-anim-id="doc-drop"] .bdrop-doc-foot {
  display: flex;
  justify-content: space-between;
  margin-top: 2.5cqw;
  padding-top: 1cqw;
  border-top: 0.15cqw solid rgba(0,0,0,0.15);
  font-family: 'Manrope', sans-serif;
  font-size: calc(1.4cqw * var(--v29-size-mult, 1));
  color: rgba(42, 24, 16, 0.65);
  text-transform: uppercase;
  letter-spacing: 0.1cqw;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 1.3s forwards;
}
/* Content-aware sizing on the doc's headline — short headlines
   ("BREAKING" 8c) bump up so the hook reads big; long headlines
   (~60c) compress so they fit on 2 lines max. */
[data-anim-id="doc-drop"] .bdrop[data-text-length="short"] .bdrop-doc-headline {
  font-size: calc(4cqw * var(--v29-size-mult, 1));
}
[data-anim-id="doc-drop"] .bdrop[data-text-length="long"] .bdrop-doc-headline {
  font-size: calc(2.6cqw * var(--v29-size-mult, 1));
}
/* Status palette on the inline mark — repaint the highlight
   gradient when scene-wide data-status-mood is set. */
[data-status-mood="alert"] [data-anim-id="doc-drop"] .bdrop-doc-para mark {
  background: linear-gradient(
    to bottom,
    transparent 65%,
    rgba(220, 60, 60, 0.45) 65%,
    rgba(220, 60, 60, 0.45) 92%,
    transparent 92%
  );
}
[data-status-mood="success"] [data-anim-id="doc-drop"] .bdrop-doc-para mark {
  background: linear-gradient(
    to bottom,
    transparent 65%,
    rgba(80, 180, 100, 0.45) 65%,
    rgba(80, 180, 100, 0.45) 92%,
    transparent 92%
  );
}
`).trim(),
};

// ─── v0.31.0l — P05 Cookbook Z-Stack Cards (picks + calendar) ─────
//
// Cookbook P05. Three options. One winner. One glance. Two variants
// share P05_SHARED_CSS (the Z-stack layout machinery — absolute-
// positioned sub-cards offset in translate/rotate/scale, clip-path
// reveal entrance via v29-barReveal, top-card emphasis pulse) but
// differ in per-card content shape:
//
//   - ZSTACK_PICKS — 3 product picks. Each sub-card carries brand,
//     product, value, star rating. Use for "best buys" / "shortlist"
//     / "options" beats. Visual reference: a stack of product cards,
//     top one is the leader with full prominence and accent ring,
//     lower two slightly tilted/faded.
//
//   - ZSTACK_CALENDAR — 3 festival/event days. Same stack treatment;
//     each sub-card carries event name, date, optional price-bump
//     percentage. Use for "next 3 muhurats" / "upcoming buying
//     season" / "festival calendar" beats.
//
// Both share:
//   - v29-barReveal entrance (each sub-card clip-path-reveals from
//     below into its stacked position — bottom card first at 0.3s,
//     middle at 0.45s, top at 0.6s). Same verb v0.31.0i introduced
//     for chart bars. The 9-verb inventory holds — no new keyframes
//     for the reveal.
//   - Z-stacked positioning (each card slightly offset in translate
//     + rotate + scale, with z-index ordering so the front card sits
//     on top).
//   - Status palette ancestor selectors wired ONLY on the leader
//     card (front card). Lower cards stay muted bone regardless of
//     mood — the leader's mood reads louder when sub-cards stay
//     neutral. Per-card mood would over-decorate.
//   - Post-entry pulse keyframe (zstk-leader-pulse + alert / success
//     variants) fires at 1.2s — after the 0.6s + 0.5s = 1.1s reveal
//     completes, with a 0.1s buffer for breathing rhythm. Don't
//     tighten the buffer; the cookbook's "this is the pick" emphasis
//     needs the beat.
//
// They differ in:
//   - Per-card content shape: picks has 4 content fields per sub-
//     card (brand, product, value, rating); calendar has 3 (name,
//     date, optional bump).
//   - Typography rhythm: picks emphasises brand/product hierarchy
//     (Anton brand top, Manrope product underneath); calendar
//     emphasises date (Anton date hero, Manrope name supporting).
//
// ── Cookbook §P05 ─────────────────────────────────────────────────
//
//   "Three options. One winner. One glance."
//
//   Picks variant — product shortlist. 3 cards stacked with slight
//   rotation and scale offset; top card is the "pick" (fully opaque,
//   accent ring); lower cards muted but readable. Each card: brand,
//   product, value, star rating.
//
//   Calendar variant — festival/event days. Same stack treatment;
//   each card carries event name + date + optional bump %. Use for
//   "next 3 muhurats" or "upcoming buying season" beats.
//
//   Each card reveals from below via v29-barReveal with 150ms
//   stagger — bottom card first, top last. The viewer's eye lands
//   on whichever just appeared. Top card reveals at the rhythm's
//   apex; that's the leader.
//
// ── Why v29-peel is NOT the right verb here ───────────────────────
//
// `v29-peel` (in baseStyles.ts) animates translateX(0) rotate(0deg)
// opacity:1 → translateX(140%) rotate(20deg) opacity:0 — a card
// peeling AWAY off the stack. Useful for a future "sequential pick
// reveal" variant where cards cycle through one at a time. WRONG
// for P05's "stage all three" mode where we want to REVEAL cards
// INTO the stack, not remove them.
//
// v29-barReveal works correctly: clip-path inset(100% 0 0 0) →
// inset(0 0 0 0) reveals each card from its bottom edge upward.
// The card's bottom stays fixed; more of the top becomes visible
// over the 0.5s reveal duration. Cards APPEAR to grow up from
// their resting position, which reads as "card #N lands here" —
// exactly what the cookbook wants.
//
// ── Leader contract ───────────────────────────────────────────────
//
// The LAST card in the editor's slot order (Pick 3 / Event 3) is
// the TOP of the visual stack — the leader with accent ring and
// post-entry pulse. This is non-obvious because human reading order
// is top-to-bottom but the visual stack is bottom-to-top:
//
//   slot 1 → pos-back  (bottom of stack, dim, rotated -4°, first to reveal)
//   slot 2 → pos-mid   (middle, dim-ish, rotated +2°, second to reveal)
//   slot 3 → pos-front (top of stack, leader, full opacity, last to reveal)
//
// The inline editor labels slot 3 as "(top — leader)" to make this
// mapping obvious in the UI. The planner prompt documents the same
// contract for AI emission ("Pick 3 / Event 3 is the leader; planner
// orders the array so the leader is LAST").
//
// ── Animation-delay shorthand for the leader card ─────────────────
//
// The front (leader) card has TWO animations: v29-barReveal for the
// entry, then zstk-leader-pulse for the post-entry box-shadow flash.
// CSS animation-delay cycles a single value across every animation
// in the shorthand list, so the naïve approach (set the pulse delay
// inline on the CSS rule and override animation-delay on the element)
// breaks: a bare inline `animation-delay: 0.6s` would set BOTH
// animations to 0.6s, collapsing the pulse into the reveal.
//
// Fix: emit a comma-separated inline animation-delay on the front
// card — `animation-delay: 0.6s, 1.2s` — so each animation in the
// shorthand list gets its own delay. The back / mid cards have a
// single animation each, so a bare delay ("0.3s" / "0.45s") is
// correct for them. The CSS rules below declare the animations
// without any baked-in delays; everything lives inline so the per-
// position stagger stays in one place.
//
// ── Selector hygiene ──────────────────────────────────────────────
//
// P05_SHARED_CSS gets concatenated into BOTH variant defs verbatim.
// Per the lookCoverage.smoke.mjs "no foreign data-anim-id" rule,
// the shared block uses class-only selectors (.zstk-card, .zstk-
// frame, .zstk-eyebrow, .pos-back/mid/front) for layout machinery.
// The status-mood ancestor selectors in the shared block use a
// comma-joined form `[data-anim-id="zstack-picks"] X, [data-anim-id
// ="zstack-calendar"] X` to paint the leader pulse for both
// variants from one rule. The per-variant CSS blocks pin their own
// `[data-anim-id]` middle clause for variant-specific content
// classes (.zstk-pick-* only on picks; .zstk-cal-* only on
// calendar). Same precedent P07 (bill/doc) and P08 (quote-self/
// authority) set.
//
// ── Motion verbs ──────────────────────────────────────────────────
//
// No new motion verbs. P05 reuses two from the existing 9-verb
// cookbook inventory:
//   - v29-barReveal (each sub-card's clip-path reveal entrance).
//   - v29-fadeUp (eyebrow text reveal at 0.15s).
//
// One new local keyframe — `zstk-leader-pulse` (+ alert / success
// variants) — for the post-entry box-shadow pulse on the leader
// card. This is a local visual flourish (not a cookbook verb), so
// it lives in P05_SHARED_CSS rather than baseStyles.ts. Same
// precedent v0.31.0h set with `sol-shimmer` for the P12 price
// hero shimmer.
const P05_SHARED_CSS = `
.zstk {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8cqw 10cqw;
  background: var(--ink);
}
.zstk-frame {
  position: relative;
  width: 100%;
  height: 100%;
  max-width: 80cqw;
}
.zstk-card {
  position: absolute;
  width: 80%;
  background: var(--bone);
  padding: 4cqw;
  box-shadow: 0 1.2cqw 2.5cqw rgba(0, 0, 0, 0.4);
  clip-path: inset(100% 0 0 0);
  /* Base reveal — applies to every position class; pos-front
     overrides to add the post-entry pulse. Inline animation-delay
     drives the stagger per card (0.3s / 0.45s / 0.6s on the back /
     mid / front respectively). */
  animation: v29-barReveal 0.5s cubic-bezier(0.3, 0.7, 0.4, 1) forwards;
}
/* Sub-card positions — back, middle, front. The bottom-of-stack
   card sits lowest (top: 12%), is most rotated (-4°) and most
   scaled-down (0.88); the front card sits highest (top: 0), is
   not rotated, and renders at full scale with the gold accent
   ring. z-index orders the stack so the front card paints on top
   of the others regardless of source order. */
.zstk-card.pos-back {
  left: 4%;
  top: 12%;
  transform: rotate(-4deg) scale(0.88);
  opacity: 0.55;
  z-index: 1;
}
.zstk-card.pos-mid {
  left: 12%;
  top: 6%;
  transform: rotate(2deg) scale(0.94);
  opacity: 0.75;
  z-index: 2;
}
.zstk-card.pos-front {
  left: 18%;
  top: 0;
  transform: rotate(0) scale(1);
  opacity: 1;
  z-index: 3;
  border: 0.4cqw solid var(--gold-glow);
  /* TWO animations: base reveal (matches lower cards) PLUS the
     post-entry box-shadow pulse. The inline animation-delay on the
     rendered .pos-front element is a comma-separated pair
     ("0.6s, 1.2s") so each animation in the list gets its own
     delay — bar reveal at 0.6s (stack apex), pulse at 1.2s (after
     the 0.5s reveal completes + 0.1s breathing buffer). See the
     "Animation-delay shorthand for the leader card" header comment
     above for the full rationale. */
  animation: v29-barReveal 0.5s cubic-bezier(0.3, 0.7, 0.4, 1) forwards,
             zstk-leader-pulse 0.4s ease forwards;
}
@keyframes zstk-leader-pulse {
  0%   { box-shadow: 0 1.2cqw 2.5cqw rgba(0, 0, 0, 0.4); }
  60%  { box-shadow: 0 1.2cqw 4cqw rgba(212, 175, 55, 0.6),
                     0 0 3cqw rgba(212, 175, 55, 0.4); }
  100% { box-shadow: 0 1.2cqw 2.5cqw rgba(0, 0, 0, 0.4); }
}
/* NOTE on selector hygiene: the status palette wires (alert /
   success border colours + leader-pulse colour variants on the
   .pos-front card) live in each variant's PER-VARIANT CSS block
   below, NOT in P05_SHARED_CSS. The shared block stays variant-id-
   free so the lookCoverage smoke's "no foreign data-anim-id"
   rule keeps passing — each variant's concatenated CSS only ever
   references its own [data-anim-id]. The zstk-leader-pulse-alert
   and zstk-leader-pulse-success @keyframes are still declared
   here in the shared block (keyframes are global-scoped — naming
   them once is correct; both variants reference them by name in
   their own status-palette rules). */
@keyframes zstk-leader-pulse-alert {
  0%   { box-shadow: 0 1.2cqw 2.5cqw rgba(0, 0, 0, 0.4); }
  60%  { box-shadow: 0 1.2cqw 4cqw rgba(220, 60, 60, 0.6),
                     0 0 3cqw rgba(220, 60, 60, 0.4); }
  100% { box-shadow: 0 1.2cqw 2.5cqw rgba(0, 0, 0, 0.4); }
}
@keyframes zstk-leader-pulse-success {
  0%   { box-shadow: 0 1.2cqw 2.5cqw rgba(0, 0, 0, 0.4); }
  60%  { box-shadow: 0 1.2cqw 4cqw rgba(80, 180, 100, 0.6),
                     0 0 3cqw rgba(80, 180, 100, 0.4); }
  100% { box-shadow: 0 1.2cqw 2.5cqw rgba(0, 0, 0, 0.4); }
}
/* Eyebrow text — sits above the stacked frame, fades up early so
   it's present before the cards reveal (sets the context — "BEST 3
   PICKS" / "NEXT 3 MUHURATS"). Same v29-fadeUp verb the other
   cookbook cards use for their tag/eyebrow chrome. */
.zstk-eyebrow {
  position: absolute;
  top: 4cqw;
  left: 50%;
  transform: translateX(-50%);
  font-family: 'Fraunces', serif;
  font-style: italic;
  font-size: calc(2cqw * var(--v29-size-mult, 1));
  letter-spacing: 0.15cqw;
  text-transform: uppercase;
  color: var(--gold-glow);
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 0.15s forwards;
}
`;

const ZSTACK_PICKS: CssAnimationDef = {
  id: "zstack-picks",
  category: "cookbook",
  label: "Z-stack picks (P05)",
  description:
    "Cookbook P05 (picks variant) — 3 product picks stacked with " +
    "Z-axis offset. Each card carries brand, product, value, star " +
    "rating. Top card is the leader (accent ring, full opacity); " +
    "lower cards muted but readable. Cards clip-path-reveal from " +
    "below with 150ms stagger, bottom first. Use for 'best buys' " +
    "/ 'shortlist' / 'options' beats.",
  formatVersions: ["v29"],
  // v0.31.0l — `solo` only: full-canvas P05 takeover. The Z-stack
  // depth depends on the cards having room to breathe; cropping
  // into a split pane crushes the offset and breaks the depth
  // reading.
  recommendedCompositions: ["solo"],
  defaultProps: {
    eyebrow: "BEST 3 PICKS",
    pick1Brand: "TANISHQ",
    pick1Product: "MIA COLLECTION",
    pick1Value: "₹48,000",
    pick1Rating: 4,
    pick2Brand: "MALABAR",
    pick2Product: "STARLET RING",
    pick2Value: "₹52,400",
    pick2Rating: 4,
    pick3Brand: "KALYAN",
    pick3Product: "MUDHRA SOLITAIRE",
    pick3Value: "₹61,200",
    pick3Rating: 5,
  },
  supportedLooks: ["editorial"],
  render(props) {
    const eyebrow = typeof props.eyebrow === "string" ? props.eyebrow : "";
    // v0.31.0l — content-length bucket on the eyebrow (the only
    // free-form text on the card; per-pick content has its own
    // bounded maxLengths in the inline editor). Bucket lets a
    // future CSS rule paint the eyebrow at different sizes when
    // it's a short tag ("PICKS") vs a long phrase ("BEST 3 PICKS
    // UNDER ₹50K").
    const lenBucket = bucketTextLength(eyebrow);

    // Three hardcoded slots — back, middle, front. Slot 3 (front)
    // is the leader; the editor surfaces a "(top — leader)" label
    // hint on that slot and the planner prompt documents this
    // contract so AI emission orders the array with the leader
    // LAST.
    const positions = ["pos-back", "pos-mid", "pos-front"];
    // The front card has TWO animations (barReveal + leader-pulse)
    // so its inline animation-delay is a comma-separated pair —
    // bar reveal at 0.6s (stack apex), pulse at 1.2s (after the
    // 0.5s reveal completes + 0.1s buffer). Lower cards have one
    // animation each, so a bare delay is correct for them.
    const delays = ["0.3s", "0.45s", "0.6s, 1.2s"];
    const cards: string[] = [];

    for (let i = 1; i <= 3; i++) {
      const brand = String(props[`pick${i}Brand`] ?? "");
      const product = String(props[`pick${i}Product`] ?? "");
      const value = String(props[`pick${i}Value`] ?? "");
      const ratingRaw = props[`pick${i}Rating`];
      const rating =
        typeof ratingRaw === "number"
          ? ratingRaw
          : typeof ratingRaw === "string"
            ? parseInt(ratingRaw, 10)
            : 0;

      // Skip the entire sub-card if every content slot is empty —
      // graceful drop for partial input. Star rating alone isn't
      // enough to render a card; you need at least one of brand /
      // product / value.
      if (!brand && !product && !value) continue;

      const pos = positions[i - 1];
      const delay = delays[i - 1];
      cards.push(`
    <div class="zstk-card ${pos}" style="animation-delay: ${delay};">
      ${brand ? `<div class="zstk-pick-brand">${esc(brand)}</div>` : ""}
      ${product ? `<div class="zstk-pick-product">${esc(product)}</div>` : ""}
      <div class="zstk-pick-meta">
        ${value ? `<span class="zstk-pick-value">${esc(value)}</span>` : ""}
        <span class="zstk-pick-stars">${renderStarRating(Number.isFinite(rating) ? rating : 0)}</span>
      </div>
    </div>`);
    }

    const eyebrowBlock =
      eyebrow.length > 0
        ? `\n  <div class="zstk-eyebrow">${esc(eyebrow)}</div>`
        : "";

    return `<div class="zstk" data-text-length="${lenBucket}">${eyebrowBlock}
  <div class="zstk-frame">${cards.join("")}
  </div>
</div>`;
  },
  css: (P05_SHARED_CSS + `
/* P05 picks variant — per sub-card typographic rhythm. Brand sits
   on top in Anton (the recognisable retail name); product underneath
   in Manrope 600 (the SKU / collection / model). Value + star rating
   form a two-column meta row at the bottom, baseline-aligned.
   Tabular-nums on the value keeps multi-card stacks aligned even
   when scale + rotate offsets are applied at the card level. */
[data-anim-id="zstack-picks"] .zstk-pick-brand {
  font-family: 'Anton', sans-serif;
  font-size: calc(3.2cqw * var(--v29-size-mult, 1));
  letter-spacing: 0.08cqw;
  text-transform: uppercase;
  color: var(--ink);
  margin-bottom: 0.5cqw;
}
[data-anim-id="zstack-picks"] .zstk-pick-product {
  font-family: 'Manrope', sans-serif;
  font-weight: 600;
  font-size: calc(2cqw * var(--v29-size-mult, 1));
  color: var(--ink);
  opacity: 0.7;
  margin-bottom: 2cqw;
  text-transform: uppercase;
  letter-spacing: 0.05cqw;
}
[data-anim-id="zstack-picks"] .zstk-pick-meta {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
[data-anim-id="zstack-picks"] .zstk-pick-value {
  font-family: 'Anton', sans-serif;
  font-size: calc(3.6cqw * var(--v29-size-mult, 1));
  font-variant-numeric: tabular-nums;
  color: var(--ink);
}
[data-anim-id="zstack-picks"] .zstk-pick-stars {
  font-size: calc(2.4cqw * var(--v29-size-mult, 1));
  letter-spacing: 0.2cqw;
  color: var(--gold-deep);
}
[data-anim-id="zstack-picks"] .zstk-pick-stars .filled { color: var(--gold-glow); }
[data-anim-id="zstack-picks"] .zstk-pick-stars .empty  { color: rgba(0, 0, 0, 0.18); }
/* Status palette — picks-only wires for the leader (.pos-front)
   card. Alert / success repaint the border + leader-pulse keyframe
   (declared in P05_SHARED_CSS) + filled-star colour. Lower sub-
   cards stay neutral bone regardless of mood; only the leader
   signals the beat. Per-variant rules (NOT in P05_SHARED_CSS) so
   zstack-picks's concatenated CSS only references its own
   [data-anim-id] — keeps lookCoverage's "no foreign data-anim-id"
   rule passing. Mirror rules live in zstack-calendar's CSS block. */
[data-status-mood="alert"] [data-anim-id="zstack-picks"] .zstk-card.pos-front {
  border-color: var(--alert-glow);
  animation: v29-barReveal 0.5s cubic-bezier(0.3, 0.7, 0.4, 1) forwards,
             zstk-leader-pulse-alert 0.4s ease forwards;
}
[data-status-mood="success"] [data-anim-id="zstack-picks"] .zstk-card.pos-front {
  border-color: var(--success-glow);
  animation: v29-barReveal 0.5s cubic-bezier(0.3, 0.7, 0.4, 1) forwards,
             zstk-leader-pulse-success 0.4s ease forwards;
}
/* Status palette on the leader (front) card's stars — repaint the
   filled glyphs to alert / success colours. Lower cards keep the
   default gold filled glyphs regardless of mood — same rationale
   as the box-shadow pulse: only the leader signals the mood. */
[data-status-mood="alert"] [data-anim-id="zstack-picks"] .pos-front .zstk-pick-stars .filled {
  color: var(--alert-glow);
}
[data-status-mood="success"] [data-anim-id="zstack-picks"] .pos-front .zstk-pick-stars .filled {
  color: var(--success-glow);
}
`).trim(),
};

const ZSTACK_CALENDAR: CssAnimationDef = {
  id: "zstack-calendar",
  category: "cookbook",
  label: "Z-stack calendar (P05)",
  description:
    "Cookbook P05 (calendar variant) — 3 upcoming events/festivals " +
    "stacked with Z-axis offset. Each card carries event name, " +
    "date, optional price-bump %. Top card is the nearest event " +
    "(leader, accent ring); lower cards are later events. Same " +
    "reveal stagger as picks. Use for 'next 3 muhurats' / " +
    "'upcoming buying season' / 'festival calendar' beats.",
  formatVersions: ["v29"],
  // v0.31.0l — `solo` only. Same rationale as zstack-picks.
  recommendedCompositions: ["solo"],
  defaultProps: {
    eyebrow: "NEXT 3 MUHURATS",
    cal1Name: "AKSHAYA TRITIYA",
    cal1Date: "20 APR",
    cal1Bump: "+4.1%",
    cal2Name: "DHANTERAS",
    cal2Date: "11 NOV",
    cal2Bump: "+2.5%",
    cal3Name: "DIWALI",
    cal3Date: "12 NOV",
    cal3Bump: "+3.2%",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const eyebrow = typeof props.eyebrow === "string" ? props.eyebrow : "";
    const lenBucket = bucketTextLength(eyebrow);
    const positions = ["pos-back", "pos-mid", "pos-front"];
    const delays = ["0.3s", "0.45s", "0.6s, 1.2s"];
    const cards: string[] = [];

    for (let i = 1; i <= 3; i++) {
      const name = String(props[`cal${i}Name`] ?? "");
      const date = String(props[`cal${i}Date`] ?? "");
      const bump = String(props[`cal${i}Bump`] ?? "");
      // Skip the entire sub-card if every content slot is empty —
      // graceful drop for partial input.
      if (!name && !date && !bump) continue;

      const pos = positions[i - 1];
      const delay = delays[i - 1];
      cards.push(`
    <div class="zstk-card ${pos}" style="animation-delay: ${delay};">
      ${date ? `<div class="zstk-cal-date">${esc(date)}</div>` : ""}
      ${name ? `<div class="zstk-cal-name">${esc(name)}</div>` : ""}
      ${bump ? `<span class="zstk-cal-bump">${esc(bump)}</span>` : ""}
    </div>`);
    }

    const eyebrowBlock =
      eyebrow.length > 0
        ? `\n  <div class="zstk-eyebrow">${esc(eyebrow)}</div>`
        : "";

    return `<div class="zstk" data-text-length="${lenBucket}">${eyebrowBlock}
  <div class="zstk-frame">${cards.join("")}
  </div>
</div>`;
  },
  css: (P05_SHARED_CSS + `
/* P05 calendar variant — per sub-card typographic rhythm. Date sits
   on top in Anton hero-size (the date IS the headline — "12 NOV"
   reads bigger than the event name); event name underneath in
   Manrope 700 caps. Optional bump percentage renders as a pill
   badge at the bottom — gold background by default, repainted by
   the status palette only on the leader (front) card. */
[data-anim-id="zstack-calendar"] .zstk-cal-date {
  font-family: 'Anton', sans-serif;
  font-size: calc(5.5cqw * var(--v29-size-mult, 1));
  line-height: 0.95;
  letter-spacing: -0.08cqw;
  color: var(--ink);
  margin-bottom: 0.5cqw;
}
[data-anim-id="zstack-calendar"] .zstk-cal-name {
  font-family: 'Manrope', sans-serif;
  font-weight: 700;
  font-size: calc(2.2cqw * var(--v29-size-mult, 1));
  text-transform: uppercase;
  letter-spacing: 0.1cqw;
  color: var(--ink);
  margin-bottom: 2cqw;
}
[data-anim-id="zstack-calendar"] .zstk-cal-bump {
  display: inline-block;
  padding: 0.5cqw 1.2cqw;
  font-family: 'Manrope', sans-serif;
  font-weight: 800;
  font-size: calc(1.7cqw * var(--v29-size-mult, 1));
  background: var(--gold-glow);
  color: var(--ink);
  letter-spacing: 0.05cqw;
}
/* Status palette — calendar-only wires for the leader (.pos-front)
   card. Alert / success repaint the border + leader-pulse keyframe
   variant (declared in P05_SHARED_CSS) + bump-badge background.
   Lower sub-cards keep the default gold badge regardless of mood;
   only the leader signals the beat. Per-variant rules (NOT in
   P05_SHARED_CSS) so zstack-calendar's concatenated CSS only
   references its own [data-anim-id] — keeps lookCoverage's "no
   foreign data-anim-id" rule passing. Mirror rules live in
   zstack-picks's CSS block. */
[data-status-mood="alert"] [data-anim-id="zstack-calendar"] .zstk-card.pos-front {
  border-color: var(--alert-glow);
  animation: v29-barReveal 0.5s cubic-bezier(0.3, 0.7, 0.4, 1) forwards,
             zstk-leader-pulse-alert 0.4s ease forwards;
}
[data-status-mood="success"] [data-anim-id="zstack-calendar"] .zstk-card.pos-front {
  border-color: var(--success-glow);
  animation: v29-barReveal 0.5s cubic-bezier(0.3, 0.7, 0.4, 1) forwards,
             zstk-leader-pulse-success 0.4s ease forwards;
}
/* Status palette on the leader (front) card's bump badge — repaint
   the background + text colour to alert / success. Lower cards keep
   the gold badge regardless of mood. */
[data-status-mood="alert"] [data-anim-id="zstack-calendar"] .pos-front .zstk-cal-bump {
  background: var(--alert-glow);
  color: var(--bone);
}
[data-status-mood="success"] [data-anim-id="zstack-calendar"] .pos-front .zstk-cal-bump {
  background: var(--success-glow);
  color: var(--ink);
}
`).trim(),
};

// ════════════════════════════════════════════════════════════════
// v0.31.0n — P09 Timeline cookbook patterns (years + process)
// ════════════════════════════════════════════════════════════════
//
// Two cards covering the cookbook's P09 horizontal-timeline pattern
// for chronological / sequential beats — "three moments, one line":
//   - `timeline-years` — historical chronology. 3 dates along a
//     horizontal line; line draws itself left-to-right via v29-draw
//     (same verb P10 introduced); each dot has a large Anton year
//     above and a small Fraunces italic caption below. Use for
//     "history of [X]" / "3 turning points" beats.
//   - `timeline-process` — workflow steps. 3 named steps along the
//     same horizontal line, with small arrow polygons between them
//     to cue directionality (sequential flow). Dots render as
//     slightly larger rings (gold stroke + ink fill); labels use
//     Anton step name above + Manrope description below.
//
// Both bind to composition: "solo" + formatVersions: ["v29"]. Full
// frame. Share P09_SHARED_CSS (card chrome, line draw, dot stagger,
// status-palette ancestor selectors, content-aware title bucket);
// per-variant CSS handles the typography + dot shape + (process
// only) arrow accents.
//
// Why this phase ships now: P09 has NO ★ in the cookbook decision
// matrix — it doesn't spine-complete any reel template. It earns
// its slot via cookbook coverage — the natural fit for any beat
// where content has temporal or sequential ordering (3 dates, 3
// steps, 3 milestones). Rounds out the quantitative/comparative
// pattern set (P10 charts, P04 side-by-side, P05 z-stack) with a
// chronological pattern. Post-0n only P06 phone-mockup-full
// remains before the v0.31.0p reel-template blueprints payoff.
//
// Structural lightness: P09 is the smallest cookbook card to date
// because (a) geometry is trivial — horizontal line + 3 dots, no
// Y-axis math like P10, no value scaling, no data-range
// computation; (b) data is fixed at 3 dots (cookbook rule of
// three, hardcoded slots — unlike P10's variable 3-7 points); (c)
// motion is REUSED — v29-draw for the line, v29-fadeUp for dots
// and labels. NO new keyframe (P10 was the last verb addition,
// v29-barReveal in v0.31.0i; the 9-verb inventory holds).
//
// Status-palette wiring: both cards ARE in STATUS_MOOD_AWARE_CARDS
// AND SIZE_AWARE_CARDS in SceneTweakPanel.tsx. Solo composition;
// scene-wide pickers map 1:1 to the visible card. Same
// dual-membership pattern P10 / P12 / P08 / P07 / P05 set.
//
// SVG architecture: viewBox 100x30 (wide, short — half P10's
// 100x60 height; timeline is a line with anchors, not a 2D plot).
// Three dots at hardcoded x-positions [18, 50, 82] with 18%
// margins so wide labels (e.g., "INDEPENDENCE") have room to
// extend without clipping (overflow: visible on the SVG).
// Geometry computed in JS, stringified into SVG markup.

/**
 * v0.31.0n — Shared CSS for the two P09 timeline cookbook cards
 * (timeline-years + timeline-process). Card chrome (full-frame
 * container, eyebrow + title + sub typography), the SVG host
 * element (`.tline-svg`), the horizontal line draw, dot/label
 * staggered reveals, content-aware title bucket rules, and
 * status-palette ancestor selectors live here. Per-variant CSS
 * appends typographic identity (dot shape + label fonts) and
 * (process only) arrow accents.
 *
 * Selector strategy: class-only in shared CSS — `.tline*`
 * classes are unique to P09, so the `[data-anim-id="…"]` middle
 * clause is redundant for shared scoping (same precedent P10's
 * `.crt*` and P05's `.zstk*` set). The PER-VARIANT CSS blocks
 * below DO carry `[data-anim-id]` pinning for variant-specific
 * accent overrides — those need the tighter specificity, and the
 * pinning is to each card's OWN id only, which keeps
 * lookCoverage.smoke.mjs's "selector-collision check" clean.
 *
 * px → cqw conversion: in `solo` composition `.scene` carries
 * `container-type: inline-size` and 1cqw ≈ 10.8px at 1080-wide.
 * SVG-internal font-sizes (years 6.5/1.6, process 4.8/1.7) are
 * in viewBox units (not cqw) — they scale with the SVG's own
 * rendered size automatically because `.tline-svg` height is in
 * cqw. The v29-size-mult multiplier from the Size picker flows
 * through only to the outer text (.tline-tag, .tline-title,
 * .tline-sub) — SVG internals stay fixed-proportion. Same
 * principle P10 set.
 *
 * Motion: `v29-fadeUp` drives tag (0.4s) and title (0.55s) at
 * the top, and sub (2.4s) at the bottom. The line draws via
 * v29-draw at 0.8s for 1s (dasharray + dashoffset declared
 * inline because the path length is fixed at 64 units but kept
 * inline for parity with P10's pattern). Dots stagger fade-in
 * starting at 1.6s (after the line settles at 1.8s minus a
 * 0.2s lead-in). Top labels at 1.8s/1.9s/2.0s; bottom labels
 * at 2.0s/2.1s/2.2s. Process arrows at 1.9s/2.0s (between dot
 * reveals — arrows appear AS the eye tracks left-to-right).
 *
 * Tokens: `--gold-glow`, `--alert-glow`, `--success-glow` drive
 * the accent colour (eyebrow + line + dots + top labels +
 * arrows). Card background uses `--ink`.
 */
const P09_SHARED_CSS = `
.tline {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 5cqw 7cqw;
  background: var(--ink);
}
.tline-tag {
  font-family: 'Fraunces', serif;
  font-style: italic;
  font-size: calc(1.85cqw * var(--v29-size-mult, 1));
  text-transform: uppercase;
  letter-spacing: 0.2cqw;
  color: var(--gold-glow);
  text-align: center;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 0.4s forwards;
}
[data-status-mood="alert"] .tline-tag {
  color: var(--alert-glow);
}
[data-status-mood="success"] .tline-tag {
  color: var(--success-glow);
}
.tline-title {
  font-family: 'Anton', sans-serif;
  font-size: calc(4.4cqw * var(--v29-size-mult, 1));
  letter-spacing: -0.05cqw;
  color: var(--bone);
  text-align: center;
  margin-top: 0.5cqw;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 0.55s forwards;
}
.tline-svg {
  width: 100%;
  height: 30cqw;
  margin-top: 3cqw;
  display: block;
  overflow: visible;
}
.tline-sub {
  font-family: 'Manrope', sans-serif;
  font-weight: 800;
  font-size: calc(2.2cqw * var(--v29-size-mult, 1));
  text-transform: uppercase;
  letter-spacing: 0.15cqw;
  color: var(--bone);
  text-align: center;
  margin-top: 3cqw;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 2.4s forwards;
}

/* Title-length auto-fit — short titles grow, long titles compress.
   Mirrors the P10 / P12 pattern. Bucketing on title (the dominant
   visual mass; the line + 3 dots adapt geometrically). */
.tline[data-text-length="short"] .tline-title {
  font-size: calc(5.6cqw * var(--v29-size-mult, 1));
}
.tline[data-text-length="long"] .tline-title {
  font-size: calc(3.3cqw * var(--v29-size-mult, 1));
}

/* Horizontal line — v29-draw reveal.
   stroke-dasharray + stroke-dashoffset declared inline on the
   <path> (both equal to the line length, 64 units for x=18 → x=82).
   v29-draw animates dashoffset to 0 over 1s starting at 0.8s,
   revealing the line left-to-right. Same draw pattern P10 set. */
.tline-line {
  fill: none;
  stroke: var(--bone);
  stroke-opacity: 0.6;
  stroke-width: 0.4;
  stroke-linecap: round;
  animation: v29-draw 1s cubic-bezier(0.4, 0, 0.4, 1) 0.8s forwards;
}

/* Dots — opacity 0 at frame 0, v29-fadeUp drives entry. Each dot's
   animation-delay is set inline (computed in render fn): 1.6s,
   1.7s, 1.8s — staggered after the line settles. Dot radii and
   fill colours are per-variant (set in variant CSS below). */
.tline-dot {
  opacity: 0;
  animation: v29-fadeUp 0.3s ease forwards;
}

/* Top labels — large category text above each dot. Anton family
   in both variants; size and letter-spacing differ. Fill is the
   accent (gold by default, alert/success per status mood).
   Per-dot animation-delay inline: 1.8s / 1.9s / 2.0s. */
.tline-label-top {
  font-family: 'Anton', sans-serif;
  fill: var(--gold-glow);
  text-anchor: middle;
  opacity: 0;
  animation: v29-fadeUp 0.3s ease forwards;
}

/* Bottom labels — small caption text below each dot. Font, weight,
   and styling are per-variant (Fraunces italic for years, Manrope
   regular for process). Fill is bone with reduced opacity — the
   bottom caption is supporting role, not hero. Per-dot
   animation-delay inline: 2.0s / 2.1s / 2.2s. */
.tline-label-bottom {
  text-anchor: middle;
  opacity: 0;
  animation: v29-fadeUp 0.3s ease forwards;
}
`;

const TIMELINE_YEARS: CssAnimationDef = {
  id: "timeline-years",
  category: "cookbook",
  label: "Timeline years (P09)",
  description:
    "Cookbook P09 (years variant) — historical chronology. 3 dates " +
    "on a horizontal line drawn left-to-right via v29-draw. Each " +
    "dot has a large Anton year above and a small Fraunces italic " +
    "caption below. Use for 'history of [X]' / '3 turning points' " +
    "beats. Solo composition.",
  formatVersions: ["v29"],
  // v0.31.0n — `solo` only: the wide-but-short geometry needs the
  // full frame width to give wide labels (years, captions) room
  // to extend beyond the dots without clipping (overflow: visible
  // on the SVG). Cropping into a split or pip pane crushes the
  // horizontal rhythm.
  recommendedCompositions: ["solo"],
  defaultProps: {
    tag: "HISTORY OF GOLD",
    title: "THREE TURNING POINTS",
    sub: "FROM ANALOG TO DIGITAL",
    point1Label: "1947",
    point1Sub: "INDEPENDENCE",
    point2Label: "1991",
    point2Sub: "LIBERALIZATION",
    point3Label: "2025",
    point3Sub: "DIGITAL GOLD",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const tag = typeof props.tag === "string" ? props.tag : "";
    const title = typeof props.title === "string" ? props.title : "";
    const sub = typeof props.sub === "string" ? props.sub : "";
    // v0.31.0n — content-length bucket on TITLE (the dominant
    // visual mass; geometry adapts to data on its own).
    const lenBucket = bucketTextLength(title);

    // ── Geometry ────────────────────────────────────────────────
    // viewBox 100x30 — wide, short. Three dots at hardcoded
    // x-positions; 18% margins each end so labels can extend.
    // Line spans x=18 → x=82 (length 64 units). lineY=15 (center).
    const positions = [18, 50, 82];
    const lineY = 15;
    // Stagger constants — kept here as named arrays so the relation
    // between line draw (0.8s) and dot/label cascade reads at a
    // glance. Dots start after line settles (1.6s ≈ 0.8s line
    // delay + 0.8s into the 1s draw; the eye reads the line as
    // "drawn enough to land dots on" by then). Top labels follow
    // dots; bottom labels follow top.
    const dotDelays = [1.6, 1.7, 1.8];
    const topLabelDelays = [1.8, 1.9, 2.0];
    const botLabelDelays = [2.0, 2.1, 2.2];

    // Render dots + labels per slot. Empty slots (both fields
    // blank) drop entirely; the line still draws full-width. Same
    // graceful-drop principle P10's slot iteration set.
    const dotsAndLabels: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const label = String(props[`point${i}Label`] ?? "");
      const subLabel = String(props[`point${i}Sub`] ?? "");
      if (!label && !subLabel) continue;
      const x = positions[i - 1];
      dotsAndLabels.push(
        `<circle class="tline-dot" cx="${x}" cy="${lineY}" r="1.5" style="animation-delay: ${dotDelays[i - 1]}s;" />`,
      );
      if (label) {
        dotsAndLabels.push(
          `<text class="tline-label-top" x="${x}" y="${lineY - 4}" style="animation-delay: ${topLabelDelays[i - 1]}s;">${esc(label)}</text>`,
        );
      }
      if (subLabel) {
        dotsAndLabels.push(
          `<text class="tline-label-bottom" x="${x}" y="${lineY + 5}" style="animation-delay: ${botLabelDelays[i - 1]}s;">${esc(subLabel)}</text>`,
        );
      }
    }

    // Line path. Length 64 (82-18) fixed; dasharray/dashoffset
    // emitted inline so v29-draw has values to animate to 0.
    // Same inline-dasharray pattern P10 chart-line uses (P10 had
    // variable lengths per data set; P09 is fixed, but the inline
    // declaration stays for consistency and to keep the keyframe
    // pure).
    const lineLen = 64;
    const pathD = `M18,${lineY} L82,${lineY}`;

    const tagBlock = tag
      ? `\n  <div class="tline-tag">${esc(tag)}</div>`
      : "";
    const titleBlock = title
      ? `\n  <div class="tline-title">${esc(title)}</div>`
      : "";
    const subBlock = sub
      ? `\n  <div class="tline-sub">${esc(sub)}</div>`
      : "";

    return `<div class="tline" data-text-length="${lenBucket}">${tagBlock}${titleBlock}
  <svg class="tline-svg" viewBox="0 0 100 30" xmlns="http://www.w3.org/2000/svg">
    <path class="tline-line" d="${pathD}" style="stroke-dasharray: ${lineLen}; stroke-dashoffset: ${lineLen};" />
    ${dotsAndLabels.join("\n    ")}
  </svg>${subBlock}
</div>`;
  },
  css: (P09_SHARED_CSS + `
/* P09 years variant — small filled circle dots (the "moment in
   time" read), large Anton year labels above the line, small
   italic Fraunces captions below. Dot fill paints gold by
   default, alert/success per status mood (declared in the
   per-variant status block at the bottom of this file). */
[data-anim-id="timeline-years"] .tline-dot {
  fill: var(--gold-glow);
}
[data-anim-id="timeline-years"] .tline-label-top {
  font-size: 6.5px;
  letter-spacing: -0.1px;
}
[data-anim-id="timeline-years"] .tline-label-bottom {
  font-family: 'Fraunces', serif;
  font-style: italic;
  font-size: 1.6px;
  fill: var(--bone);
  fill-opacity: 0.75;
  text-transform: uppercase;
  letter-spacing: 0.15px;
}

/* Status palette — alert paints line stroke, dot fill, and top
   labels red; success paints them green. Bottom labels (the small
   captions) stay neutral bone — they're supporting text, not
   accent. Same selector pinning P10 variant CSS uses: ancestor
   [data-status-mood] + middle clause [data-anim-id="timeline-years"]
   for per-card specificity, keeping each variant's CSS free of the
   sibling's data-anim-id (lookCoverage.smoke.mjs's
   selector-collision check). */
[data-status-mood="alert"] [data-anim-id="timeline-years"] .tline-line {
  stroke: var(--alert-glow);
}
[data-status-mood="alert"] [data-anim-id="timeline-years"] .tline-dot {
  fill: var(--alert-glow);
}
[data-status-mood="alert"] [data-anim-id="timeline-years"] .tline-label-top {
  fill: var(--alert-glow);
}
[data-status-mood="success"] [data-anim-id="timeline-years"] .tline-line {
  stroke: var(--success-glow);
}
[data-status-mood="success"] [data-anim-id="timeline-years"] .tline-dot {
  fill: var(--success-glow);
}
[data-status-mood="success"] [data-anim-id="timeline-years"] .tline-label-top {
  fill: var(--success-glow);
}
`).trim(),
};

const TIMELINE_PROCESS: CssAnimationDef = {
  id: "timeline-process",
  category: "cookbook",
  label: "Timeline process (P09)",
  description:
    "Cookbook P09 (process variant) — workflow steps. 3 named steps " +
    "on a horizontal line with small arrow polygons between them " +
    "(directional flow). Dots render as gold-ringed rings with ink " +
    "fill; labels show Anton step name above + Manrope description " +
    "below. Use for 'deposit → make → deliver' style process beats. " +
    "Solo composition.",
  formatVersions: ["v29"],
  recommendedCompositions: ["solo"],
  defaultProps: {
    tag: "HOW IT WORKS",
    title: "DEPOSIT TO DELIVER",
    sub: "30 DAYS · TRACKED",
    point1Label: "DEPOSIT",
    point1Sub: "pledge your gold",
    point2Label: "MAKE",
    point2Sub: "artisan crafts piece",
    point3Label: "DELIVER",
    point3Sub: "30 days standard",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const tag = typeof props.tag === "string" ? props.tag : "";
    const title = typeof props.title === "string" ? props.title : "";
    const sub = typeof props.sub === "string" ? props.sub : "";
    const lenBucket = bucketTextLength(title);

    const positions = [18, 50, 82];
    const lineY = 15;
    const dotDelays = [1.6, 1.7, 1.8];
    // Top label sits slightly higher than years variant (y=lineY-4.5
    // vs years' lineY-4) to clear the larger dot ring (r=2.2 vs
    // years' r=1.5).
    const topLabelDelays = [1.8, 1.9, 2.0];
    const botLabelDelays = [2.0, 2.1, 2.2];

    const dotsAndLabels: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const label = String(props[`point${i}Label`] ?? "");
      const subLabel = String(props[`point${i}Sub`] ?? "");
      if (!label && !subLabel) continue;
      const x = positions[i - 1];
      dotsAndLabels.push(
        `<circle class="tline-dot" cx="${x}" cy="${lineY}" r="2.2" style="animation-delay: ${dotDelays[i - 1]}s;" />`,
      );
      if (label) {
        dotsAndLabels.push(
          `<text class="tline-label-top" x="${x}" y="${lineY - 4.5}" style="animation-delay: ${topLabelDelays[i - 1]}s;">${esc(label)}</text>`,
        );
      }
      if (subLabel) {
        dotsAndLabels.push(
          `<text class="tline-label-bottom" x="${x}" y="${lineY + 5}" style="animation-delay: ${botLabelDelays[i - 1]}s;">${esc(subLabel)}</text>`,
        );
      }
    }

    // Arrow polygons at midpoints between consecutive dots
    // (x=34 between 18+50, x=66 between 50+82). Small triangles
    // pointing right (base on left, tip on right). 2 SVG units
    // wide × 1.5 tall — small enough not to compete with the dots,
    // big enough to read at 1080-wide render. Fade in AFTER the
    // line draws and INTERLEAVED with dot reveals (1.9s / 2.0s —
    // between dot[1] at 1.7s and dot[2] at 1.8s; after dot[2] at
    // 1.8s and dot[3] at 1.8s). The eye registers directionality
    // from the orientation alone — no animated motion needed.
    const arrowPositions = [34, 66];
    const arrowDelays = [1.9, 2.0];
    const arrows = arrowPositions.map((ax, i) => {
      const p1 = `${ax - 1},${lineY - 0.75}`;
      const p2 = `${ax - 1},${lineY + 0.75}`;
      const p3 = `${ax + 1},${lineY}`;
      return `<polygon class="tline-arrow" points="${p1} ${p2} ${p3}" style="animation-delay: ${arrowDelays[i]}s;" />`;
    });

    const lineLen = 64;
    const pathD = `M18,${lineY} L82,${lineY}`;

    const tagBlock = tag
      ? `\n  <div class="tline-tag">${esc(tag)}</div>`
      : "";
    const titleBlock = title
      ? `\n  <div class="tline-title">${esc(title)}</div>`
      : "";
    const subBlock = sub
      ? `\n  <div class="tline-sub">${esc(sub)}</div>`
      : "";

    return `<div class="tline" data-text-length="${lenBucket}">${tagBlock}${titleBlock}
  <svg class="tline-svg" viewBox="0 0 100 30" xmlns="http://www.w3.org/2000/svg">
    <path class="tline-line" d="${pathD}" style="stroke-dasharray: ${lineLen}; stroke-dashoffset: ${lineLen};" />
    ${arrows.join("\n    ")}
    ${dotsAndLabels.join("\n    ")}
  </svg>${subBlock}
</div>`;
  },
  css: (P09_SHARED_CSS + `
/* P09 process variant — larger ring dots (the "stage marker" read)
   with gold stroke + ink fill. Anton step names above the line in
   moderate caps; Manrope descriptions below in supporting role.
   Arrow polygons cue directional flow between stages. */
[data-anim-id="timeline-process"] .tline-dot {
  fill: var(--ink);
  stroke: var(--gold-glow);
  stroke-width: 0.4;
}
[data-anim-id="timeline-process"] .tline-label-top {
  font-size: 4.8px;
  letter-spacing: 0.1px;
}
[data-anim-id="timeline-process"] .tline-label-bottom {
  font-family: 'Manrope', sans-serif;
  font-weight: 500;
  font-size: 1.7px;
  fill: var(--bone);
  fill-opacity: 0.75;
}

/* Arrow polygons between consecutive dots. Bone fill at half
   opacity — visible but recessive (the dots + labels carry the
   primary attention). Fade-in animation-delay inline; same
   v29-fadeUp verb the dots use. */
.tline-arrow {
  fill: var(--bone);
  fill-opacity: 0.5;
  opacity: 0;
  animation: v29-fadeUp 0.3s ease forwards;
}

/* Status palette — alert paints line stroke, dot ring stroke, top
   labels, and arrows red; success paints them green. The dot fill
   stays --ink (the ring is the carrier, not the fill). Bottom
   labels stay neutral bone. Pinned to this card's id only. */
[data-status-mood="alert"] [data-anim-id="timeline-process"] .tline-line {
  stroke: var(--alert-glow);
}
[data-status-mood="alert"] [data-anim-id="timeline-process"] .tline-dot {
  stroke: var(--alert-glow);
}
[data-status-mood="alert"] [data-anim-id="timeline-process"] .tline-label-top {
  fill: var(--alert-glow);
}
[data-status-mood="alert"] [data-anim-id="timeline-process"] .tline-arrow {
  fill: var(--alert-glow);
}
[data-status-mood="success"] [data-anim-id="timeline-process"] .tline-line {
  stroke: var(--success-glow);
}
[data-status-mood="success"] [data-anim-id="timeline-process"] .tline-dot {
  stroke: var(--success-glow);
}
[data-status-mood="success"] [data-anim-id="timeline-process"] .tline-label-top {
  fill: var(--success-glow);
}
[data-status-mood="success"] [data-anim-id="timeline-process"] .tline-arrow {
  fill: var(--success-glow);
}
`).trim(),
};


// ════════════════════════════════════════════════════════════════
// v0.31.0o — P06 Phone Mockup full cookbook patterns (app + chat)
// ════════════════════════════════════════════════════════════════
//
// Two cards covering the cookbook's P06 full-frame-phone pattern —
// "the screen IS the story":
//   - `phone-app` — generic app-screen mockup. Status bar at top;
//     optional eyebrow + Anton title; 3-4 content rows (icon +
//     label + value); optional gold CTA button at the bottom. Use
//     for "look at this dashboard" / "here's what the app shows"
//     beats — app product-demo content, generic
//     financial-rate dashboards, banking app mockups.
//   - `phone-chat` — WhatsApp-style chat mockup. Contact header
//     with avatar + name at top; 3-5 alternating chat bubbles
//     (sender = me / them with side + colour alignment);
//     per-message timestamps. Use for "look what they texted me"
//     / "the customer said" / "the scammer said" beats —
//     screenshot-style citations for myth-bust and news beats.
//
// Both bind to composition: "solo" + formatVersions: ["v29"]. Full
// frame. Share P06_SHARED_CSS (phone frame chrome — outer ink
// frame with notch + home indicator, bone screen inside, status
// bar, content container, content-aware title bucket rules,
// paperDrop entrance on the frame). Per-variant CSS handles the
// screen-content typography + layout + status-palette ancestor
// selectors for the accent element (app CTA / chat me bubble).
//
// Distinct from `anchored_miniphone` (v0.28.0b): that card renders
// a small phone overlay in a corner of an anchored_overlay scene
// with 1-2 lines of content; P06 renders a full-frame phone where
// the screen content IS the scene. The two coexist — anchored_
// miniphone for corner accents on master video; P06 for full-
// frame product demos and chat screenshots. The cookbook treats
// them as different patterns (P06 is the "phone is the story"
// pattern; anchored_miniphone is in the anchored-overlay family).
//
// Why this phase ships now: P06 has NO ★ in the cookbook decision
// matrix — it doesn't spine-complete any reel template. It earns
// its slot via catalogue coverage AND the product-demo
// unlock: the mockup framing turns any app feature into a reel-
// ready visual without screen-recording overhead. Most importantly,
// post-0o the cookbook catalogue is COMPLETE — all 12 cookbook
// patterns delivered across 9 phases (0a + 0g + 0h–0o):
//   P01 bigstat_takeover (0a) · P02 bottom_panel_math/bullets (0a)
//   P03 pip_master_news/festival/lifestyle (0m)
//   P04 sidebyside_numbers/proscons (0g)
//   P05 zstack_picks/calendar (0l)
//   P06 phone_app/chat (0o — THIS PHASE, CATALOGUE COMPLETE)
//   P07 bill_drop/doc_drop (0k)
//   P08 quote_self/authority (0j)
//   P09 timeline_years/process (0n)
//   P10 chart_line/bar (0i)
//   P11 stamp_verdict (0a)
//   P12 solution_price/date (0h)
//
// Total: 23 cookbook templates across 12 patterns. Only v0.31.0p
// remains — the payoff phase where the cookbook arc becomes a
// user-facing AI feature (planner emits recommendedReelTemplate
// per piece; storyboard auto-seeds beat-by-beat from chosen
// template's blueprint).
//
// Architectural decisions:
//   - CSS-only phone frame (no SVG). The frame's identity comes
//     from its silhouette (rounded corners, notch, home indicator)
//     — all trivially expressible in CSS pseudo-elements. The
//     screen content is text-heavy (chat bubbles with timestamps,
//     app rows with labels + values) — HTML flows naturally with
//     text-wrap, padding, alignment. No <foreignObject>
//     rasterization risk.
//   - Frame palette stays ink. data-status-mood does NOT recolour
//     the phone frame (a red or green phone reads as "novelty"
//     not "mood"). Status mood drives the ACCENT inside the
//     screen: app CTA background colour; chat "me" bubble
//     background colour. Frame stays visually stable across
//     moods.
//   - Phone centred via flexbox parent wrapper (.phone-wrap),
//     paperDrop applied to inner .phone element. Same pattern P07
//     bill-drop uses: outer wrapper handles centering with
//     display: flex + align-items + justify-content; the inner
//     animated element's transforms run cleanly without fighting
//     a translate(-50%, -50%) centering. v29-paperDrop's
//     end-state -3° settle rotation reads as "phone placed on a
//     surface" — the right cue for "look at this screen". Same
//     verb + curve P07 uses (cubic-bezier(0.2, 1.4, 0.5, 1) for
//     overshoot).
//   - App variant: 4 hardcoded row slots, renderer drops empty
//     rows. CTA is one additional optional input (no button
//     rendered when empty). Each row has 3 fields: icon (emoji or
//     2-char text), label, value. Same shape pattern P10 chart-
//     line uses for chart data + P07 bill uses for line items.
//   - Chat variant: 5 hardcoded message slots, renderer drops
//     empty messages. Each message has 3 fields: sender ("me" or
//     "them" — a discrete pick driven by toggle buttons in the
//     editor), text (the message body), time (the timestamp).
//     Alternation is USER-CONTROLLED, not auto-derived — the
//     user picks who said what for each slot.
//   - NO new motion verbs. v29-paperDrop drives the frame
//     entrance (existing verb, P07's anchor); v29-fadeUp drives
//     the screen-content cascade (universal). The 9-verb
//     inventory holds.
//   - Avatar (chat variant) uses deriveInitials(contactName, 1)
//     — single char. The 2-char form (P08 default) would return
//     "PT" for "Priya from Tanishq" which doesn't fit the small
//     circular avatar visually. Single char gives the clean "P"
//     letter the WhatsApp UI expects.

/**
 * v0.31.0o — Shared CSS for the two P06 phone-mockup cards
 * (phone-app + phone-chat). The phone frame chrome lives here
 * (outer wrapper with flexbox centering; inner .phone element
 * with ink background, notch pseudo, home-indicator pseudo, bone
 * screen, status bar, content container; content-aware title
 * bucket rules; paperDrop entrance). Per-variant CSS appends
 * screen-content typography + layout + status-palette accent
 * overrides.
 *
 * Selector strategy: class-only in shared CSS — `.phone*` classes
 * are unique to P06, so the `[data-anim-id="…"]` middle clause is
 * redundant for shared scoping (same precedent P05 `.zstk*`, P07
 * `.bdrop*`, P09 `.tline*`, P10 `.crt*` all set). The per-variant
 * CSS blocks DO carry `[data-anim-id]` pinning for variant-
 * specific accent overrides — those need the tighter specificity,
 * and the pinning is to each card's OWN id only, which keeps
 * lookCoverage.smoke.mjs's "no foreign data-anim-id" check
 * passing.
 *
 * px → cqw conversion: in `solo` composition `.scene` carries
 * `container-type: inline-size` and 1cqw ≈ 10.8px at 1080-wide.
 * Phone width 52cqw ≈ 562px; aspect-ratio 9/19.5 makes the phone
 * ≈ 1218px tall, fitting the 1920-tall canvas with breathing
 * room top and bottom.
 *
 * Motion: v29-paperDrop drives the phone entrance at 0.3s for
 * 0.7s with overshoot curve. Content inside the screen staggers
 * in via v29-fadeUp — per-element animation-delay set inline by
 * the render fn (app rows at 1.0/1.1/1.2/1.3s; chat messages at
 * 1.0/1.15/1.3/1.45/1.6s with longer stagger because chat reads
 * sequentially like a real conversation; app CTA at 1.5s).
 *
 * Tokens: `--ink` for the phone frame and screen text;
 * `--bone` for the screen background; `--gold-glow` /
 * `--alert-glow` / `--success-glow` for the per-variant accent
 * inside the screen (app CTA / chat me bubble).
 */
const P06_SHARED_CSS = `
.phone-wrap {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4cqw;
}
.phone {
  position: relative;
  width: 52cqw;
  aspect-ratio: 9 / 19.5;
  background: var(--ink);
  border-radius: 6cqw;
  padding: 1.5cqw;
  box-shadow:
    0 1.5cqw 4cqw rgba(0, 0, 0, 0.6),
    inset 0 0 0 0.2cqw rgba(255, 255, 255, 0.08);
  /* paperDrop entrance — phone drops in from above with a slight
     -3° settle rotation (per the v29-paperDrop keyframe end-state).
     cubic-bezier(0.2,1.4,0.5,1) for an overshoot bounce — same
     curve P07 bill-drop uses for its paperDrop entrance. */
  opacity: 0;
  animation: v29-paperDrop 0.7s cubic-bezier(0.2, 1.4, 0.5, 1) 0.3s forwards;
}
/* Notch at top of frame. z-index 3 so it sits ABOVE the screen
   content; without it the notch would be hidden behind the screen
   background. */
.phone::before {
  content: "";
  position: absolute;
  top: 0.6cqw;
  left: 50%;
  transform: translateX(-50%);
  width: 14cqw;
  height: 1.8cqw;
  background: var(--ink);
  border-radius: 1.5cqw;
  z-index: 3;
}
/* Home indicator at bottom of frame. */
.phone::after {
  content: "";
  position: absolute;
  bottom: 0.8cqw;
  left: 50%;
  transform: translateX(-50%);
  width: 12cqw;
  height: 0.35cqw;
  background: rgba(255, 255, 255, 0.35);
  border-radius: 0.3cqw;
  z-index: 3;
}
/* The screen uses border-radius: 4.5cqw while the outer phone
   uses 6cqw. The 1.5cqw difference equals the padding, which
   makes the screen's curve concentric with the phone's curve —
   visually correct. */
.phone-screen {
  width: 100%;
  height: 100%;
  background: var(--bone);
  border-radius: 4.5cqw;
  overflow: hidden;
  position: relative;
}
.phone-statusbar {
  height: 3.5cqw;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 5cqw;
  font-family: 'Manrope', sans-serif;
  font-weight: 700;
  font-size: 1.4cqw;
  color: var(--ink);
}
.phone-statusbar-time::before {
  content: "9:41";
}
.phone-statusbar-icons::before {
  content: "•••";
  letter-spacing: 0.15cqw;
}
.phone-content {
  padding: 1.5cqw 3cqw 6cqw;
  height: calc(100% - 3.5cqw);
  overflow: hidden;
}

/* Title-length auto-fit on the phone screen's title. Short titles
   grow; long titles compress. Bucketing on title (app) or
   contactName (chat) drives this. Mirrors the P05 / P07 / P09 /
   P10 / P12 pattern. */
.phone[data-text-length="short"] .phone-title {
  font-size: calc(3.4cqw * var(--v29-size-mult, 1));
}
.phone[data-text-length="long"] .phone-title {
  font-size: calc(2.2cqw * var(--v29-size-mult, 1));
}
`;

const PHONE_APP: CssAnimationDef = {
  id: "phone-app",
  category: "cookbook",
  label: "Phone app (P06)",
  description:
    "Cookbook P06 (app variant) — full-frame phone with generic " +
    "app screen. Status bar + optional eyebrow + Anton title + 3-4 " +
    "content rows (icon + label + value) + optional gold CTA " +
    "button. Phone drops in via v29-paperDrop; rows stagger via " +
    "v29-fadeUp. Use for product-demo / dashboard / app-feature " +
    "beats. Solo composition. Distinct from anchored_miniphone " +
    "(corner overlay variant).",
  formatVersions: ["v29"],
  // v0.31.0o — `solo` only: the full-frame phone is the scene's
  // sole visual; cropping into a split or pip pane would crush
  // the phone's portrait aspect ratio (9/19.5) and force the
  // screen content into an unreadably narrow column.
  recommendedCompositions: ["solo"],
  defaultProps: {
    eyebrow: "DASHBOARD",
    title: "Today's Gold Rate",
    row1Icon: "₹",
    row1Label: "22K Gold",
    row1Value: "₹66,400/g",
    row2Icon: "📈",
    row2Label: "Daily change",
    row2Value: "+0.8%",
    row3Icon: "🏪",
    row3Label: "Local rate",
    row3Value: "₹66,800/g",
    row4Icon: "",
    row4Label: "",
    row4Value: "",
    ctaText: "BUY NOW",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const eyebrow = typeof props.eyebrow === "string" ? props.eyebrow : "";
    const title = typeof props.title === "string" ? props.title : "";
    const ctaText = typeof props.ctaText === "string" ? props.ctaText : "";
    // v0.31.0o — content-length bucket on TITLE (the dominant
    // typographic mass on the phone screen; rows + CTA adapt
    // independently via their own sizing).
    const lenBucket = bucketTextLength(title);

    // Render rows per slot. Empty slots (all 3 fields blank) drop
    // entirely. Each row's animation-delay is computed inline so
    // the row cascade reads at a glance (1.0s base + 0.1s per
    // row). Same per-slot stagger pattern P07 bill-drop and P09
    // timeline use.
    const rows: Array<{ icon: string; label: string; value: string }> = [];
    for (let i = 1; i <= 4; i++) {
      const icon = String(props[`row${i}Icon`] ?? "");
      const label = String(props[`row${i}Label`] ?? "");
      const value = String(props[`row${i}Value`] ?? "");
      if (icon || label || value) {
        rows.push({ icon, label, value });
      }
    }
    const rowsMarkup = rows
      .map((row, i) => {
        const delay = (1.0 + i * 0.1).toFixed(2);
        const iconBlock = row.icon
          ? `<div class="phone-app-row-icon">${esc(row.icon)}</div>`
          : "";
        const labelBlock = row.label
          ? `<span class="phone-app-row-label">${esc(row.label)}</span>`
          : "";
        const valueBlock = row.value
          ? `<span class="phone-app-row-value">${esc(row.value)}</span>`
          : "";
        return `<div class="phone-app-row" style="animation-delay: ${delay}s;">${iconBlock}${labelBlock}${valueBlock}</div>`;
      })
      .join("");

    const eyebrowBlock = eyebrow
      ? `<div class="phone-app-eyebrow">${esc(eyebrow)}</div>`
      : "";
    const titleBlock = title
      ? `<div class="phone-app-title phone-title">${esc(title)}</div>`
      : "";
    const ctaBlock = ctaText
      ? `<div class="phone-app-cta">${esc(ctaText)}</div>`
      : "";

    return `<div class="phone-wrap">
  <div class="phone" data-text-length="${lenBucket}">
    <div class="phone-screen">
      <div class="phone-statusbar">
        <span class="phone-statusbar-time"></span>
        <span class="phone-statusbar-icons"></span>
      </div>
      <div class="phone-content">${eyebrowBlock}${titleBlock}${rowsMarkup}${ctaBlock}</div>
    </div>
  </div>
</div>`;
  },
  css: (P06_SHARED_CSS + `
/* P06 app variant — generic app-screen content. Anton title up
   top; Manrope eyebrow above it; rows below with icon-tile +
   label + value layout; optional gold CTA at the bottom. */
.phone-app-title {
  font-family: 'Anton', sans-serif;
  font-size: calc(2.8cqw * var(--v29-size-mult, 1));
  color: var(--ink);
  letter-spacing: -0.04cqw;
  margin-bottom: 0.5cqw;
}
.phone-app-eyebrow {
  font-family: 'Manrope', sans-serif;
  font-weight: 700;
  font-size: 1.2cqw;
  text-transform: uppercase;
  letter-spacing: 0.15cqw;
  color: var(--ink);
  opacity: 0.55;
  margin-bottom: 2cqw;
}
.phone-app-row {
  display: flex;
  align-items: center;
  padding: 1.8cqw 0;
  border-bottom: 0.1cqw solid rgba(0, 0, 0, 0.08);
  font-family: 'Manrope', sans-serif;
  opacity: 0;
  animation: v29-fadeUp 0.35s ease forwards;
  /* animation-delay set inline per row (1.0s / 1.1s / 1.2s / 1.3s) */
}
.phone-app-row:last-of-type {
  border-bottom: none;
}
.phone-app-row-icon {
  width: 4cqw;
  height: 4cqw;
  border-radius: 1cqw;
  background: rgba(0, 0, 0, 0.06);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 2cqw;
  margin-right: 2cqw;
  flex-shrink: 0;
}
.phone-app-row-label {
  flex: 1;
  font-size: 1.7cqw;
  font-weight: 600;
  color: var(--ink);
}
.phone-app-row-value {
  font-family: 'Anton', sans-serif;
  font-size: 2.4cqw;
  color: var(--ink);
  letter-spacing: -0.02cqw;
}
.phone-app-cta {
  margin-top: 2.5cqw;
  padding: 1.8cqw 0;
  background: var(--gold-glow);
  color: var(--ink);
  text-align: center;
  border-radius: 1.2cqw;
  font-family: 'Anton', sans-serif;
  font-size: 2cqw;
  letter-spacing: 0.1cqw;
  text-transform: uppercase;
  opacity: 0;
  animation: v29-fadeUp 0.4s ease 1.5s forwards;
}

/* Status palette — alert / success repaint the CTA background
   and text. Frame stays ink regardless of mood (the phone is the
   phone; only the accent inside the screen signals the beat).
   Selector pinning: [data-status-mood] ancestor + middle clause
   [data-anim-id="phone-app"] keeps this card's CSS free of any
   foreign data-anim-id (lookCoverage.smoke.mjs selector-collision
   check). */
[data-status-mood="alert"] [data-anim-id="phone-app"] .phone-app-cta {
  background: var(--alert-glow);
  color: var(--bone);
}
[data-status-mood="success"] [data-anim-id="phone-app"] .phone-app-cta {
  background: var(--success-glow);
  color: var(--ink);
}
`).trim(),
};

const PHONE_CHAT: CssAnimationDef = {
  id: "phone-chat",
  category: "cookbook",
  label: "Phone chat (P06)",
  description:
    "Cookbook P06 (chat variant) — full-frame phone with WhatsApp-" +
    "style chat. Contact header (avatar + name) + 3-5 alternating " +
    "chat bubbles (sender = me / them) + per-message timestamps. " +
    "Phone drops in via v29-paperDrop; messages stagger via " +
    "v29-fadeUp. Use for screenshot-style 'they texted me' / " +
    "'the customer said' / 'the scammer said' beats. Solo " +
    "composition.",
  formatVersions: ["v29"],
  recommendedCompositions: ["solo"],
  defaultProps: {
    contactName: "Priya from Tanishq",
    msg1Sender: "them",
    msg1Text: "Hi! Looking for a 22K chain — under ₹50k?",
    msg1Time: "11:32 AM",
    msg2Sender: "me",
    msg2Text: "₹52k at our shop. ₹48k from local jeweller.",
    msg2Time: "11:34 AM",
    msg3Sender: "them",
    msg3Text: "Why the diff?",
    msg3Time: "11:35 AM",
    msg4Sender: "me",
    msg4Text: "Making charges + GST + hallmark. Our piece is BIS hallmarked.",
    msg4Time: "11:36 AM",
    msg5Sender: "",
    msg5Text: "",
    msg5Time: "",
  },
  supportedLooks: ["editorial"],
  render(props) {
    const contactName =
      typeof props.contactName === "string" ? props.contactName : "";
    // v0.31.0o — content-length bucket on CONTACT NAME (the only
    // sized text mass on the chat header; bubbles render at fixed
    // size for legibility).
    const lenBucket = bucketTextLength(contactName);

    // Render messages per slot. Empty slots (empty text) drop
    // entirely. Sender alternation is user-controlled — the user
    // picks who said what for each slot via the Me/Them toggle
    // buttons in the inline editor. Per-message animation-delay
    // is computed inline (1.0s base + 0.15s per message — longer
    // stagger than app rows because chat reads sequentially like
    // a real conversation).
    const msgs: Array<{ sender: string; text: string; time: string }> = [];
    for (let i = 1; i <= 5; i++) {
      const rawSender = String(props[`msg${i}Sender`] ?? "").toLowerCase();
      const text = String(props[`msg${i}Text`] ?? "");
      const time = String(props[`msg${i}Time`] ?? "");
      if (text) {
        msgs.push({
          // Normalise sender to "me" or "them" — any non-"me"
          // value (including empty) renders as "them" (the
          // default-receiver direction).
          sender: rawSender === "me" ? "me" : "them",
          text,
          time,
        });
      }
    }
    const msgsMarkup = msgs
      .map((msg, i) => {
        const delay = (1.0 + i * 0.15).toFixed(2);
        const timeBlock = msg.time
          ? `<span class="phone-chat-time">${esc(msg.time)}</span>`
          : "";
        return `<div class="phone-chat-msg ${msg.sender}" style="animation-delay: ${delay}s;">${esc(msg.text)}${timeBlock}</div>`;
      })
      .join("");

    // Single-char avatar — deriveInitials with maxChars=1 returns
    // the first letter of the contact name. The 2-char form
    // (P08 default) would return "PT" for "Priya from Tanishq"
    // which doesn't fit the small circular avatar visually; the
    // 1-char form gives the clean "P" letter the WhatsApp UI
    // expects.
    const avatarInitial = deriveInitials(contactName, 1);
    const headerBlock = contactName
      ? `<div class="phone-chat-header"><div class="phone-chat-avatar">${esc(
          avatarInitial,
        )}</div><span class="phone-chat-name phone-title">${esc(
          contactName,
        )}</span></div>`
      : "";

    return `<div class="phone-wrap">
  <div class="phone" data-text-length="${lenBucket}">
    <div class="phone-screen">
      <div class="phone-statusbar">
        <span class="phone-statusbar-time"></span>
        <span class="phone-statusbar-icons"></span>
      </div>
      <div class="phone-content">${headerBlock}<div class="phone-chat-msgs">${msgsMarkup}</div></div>
    </div>
  </div>
</div>`;
  },
  css: (P06_SHARED_CSS + `
/* P06 chat variant — WhatsApp-style chat layout. Contact header
   with circular avatar + name; alternating bubbles with side-
   asymmetric border-radius (the "tail corner" pointing back at
   the sender's side); per-message timestamps inside the bubble. */
.phone-chat-header {
  display: flex;
  align-items: center;
  padding: 1.5cqw 0;
  border-bottom: 0.1cqw solid rgba(0, 0, 0, 0.08);
  margin-bottom: 2cqw;
}
.phone-chat-avatar {
  width: 4cqw;
  height: 4cqw;
  border-radius: 50%;
  background: var(--gold-glow);
  color: var(--ink);
  font-family: 'Anton', sans-serif;
  font-size: 1.8cqw;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 1.5cqw;
}
.phone-chat-name {
  font-family: 'Manrope', sans-serif;
  font-weight: 700;
  font-size: 1.8cqw;
  color: var(--ink);
}
/* Chat bubble container — flex column so each bubble can
   align-self: flex-start (them) or flex-end (me). Don't use
   text-align: right for "me" — that right-aligns text WITHIN
   the bubble, which looks wrong; the bubble itself moves right
   via flex-end. */
.phone-chat-msgs {
  display: flex;
  flex-direction: column;
}
.phone-chat-msg {
  margin-bottom: 1.5cqw;
  max-width: 70%;
  padding: 1.2cqw 1.8cqw;
  font-family: 'Manrope', sans-serif;
  font-size: 1.5cqw;
  line-height: 1.4;
  border-radius: 1.8cqw;
  opacity: 0;
  animation: v29-fadeUp 0.35s ease forwards;
  /* animation-delay set inline per message (1.0s / 1.15s / 1.3s /
     1.45s / 1.6s — longer stagger than app rows because chat
     reads sequentially like a real conversation). */
}
.phone-chat-msg.them {
  background: rgba(0, 0, 0, 0.06);
  color: var(--ink);
  /* The asymmetric border-bottom-left-radius creates the
     "tail corner" pointing back at the left side — the WhatsApp
     visual cue for "the other person spoke". */
  border-bottom-left-radius: 0.3cqw;
  align-self: flex-start;
}
.phone-chat-msg.me {
  background: var(--gold-glow);
  color: var(--ink);
  /* Mirror tail-corner on the right side. */
  border-bottom-right-radius: 0.3cqw;
  margin-left: auto;
  align-self: flex-end;
}
.phone-chat-time {
  font-size: 1cqw;
  opacity: 0.5;
  margin-top: 0.4cqw;
  display: block;
}
.phone-chat-msg.me .phone-chat-time {
  text-align: right;
}

/* Status palette — alert / success repaint the "me" bubble
   background and text colour. "Them" bubbles stay light-grey
   regardless of mood (the OTHER person's voice doesn't carry
   the scene's mood — only the SENDER's voice does). Frame
   stays ink regardless of mood. Same selector-pinning rationale
   as the app variant. */
[data-status-mood="alert"] [data-anim-id="phone-chat"] .phone-chat-msg.me {
  background: var(--alert-glow);
  color: var(--bone);
}
[data-status-mood="success"] [data-anim-id="phone-chat"] .phone-chat-msg.me {
  background: var(--success-glow);
  color: var(--ink);
}
`).trim(),
};

export const CSS_ANIMATION_LIBRARY: Record<string, CssAnimationDef> = {
  // v0.27.0 cards (the redesign):
  "data-reveal": DATA_REVEAL,
  "enumeration": ENUMERATION,
  // In-place redesigns — same id, v27 CSS scoped under
  // .scene[data-fv="v27"] inside each card's css block:
  "comparison-chips": COMPARISON_CHIPS,
  "solution-card": SOLUTION_CARD,
  "alert-banner": ALERT_BANNER,
  "stamp-reveal": STAMP_REVEAL,
  // v0.27.1 — Template E content card (Cinematic Quote / Cliffhanger):
  "pull-quote": PULL_QUOTE,
  // v0.28.0a — anchored overlay cards (in-hand overlays). Bound to
  // `composition: "anchored_overlay"` + `formatVersions: ["v28"]`.
  // Three of eight; the remaining five ship in v0.28.0b below.
  "anchored_statbadge": ANCHORED_STATBADGE,
  "anchored_sticker": ANCHORED_STICKER,
  "anchored_stamp": ANCHORED_STAMP,
  // v0.28.0b — remaining five anchored overlay variants. Same
  // contract (anchored_overlay composition, v28 only). Adds
  // structural variety so v28 reels with multiple data-shape
  // scenes don't all collapse to statbadge.
  "anchored_infocard": ANCHORED_INFOCARD,
  "anchored_polaroid": ANCHORED_POLAROID,
  "anchored_miniphone": ANCHORED_MINIPHONE,
  "anchored_coinstack": ANCHORED_COINSTACK,
  "anchored_scroll": ANCHORED_SCROLL,
  // v0.29.0c — first cookbook patterns. Both bind to
  // composition: "solo" + formatVersions: ["v29"]. Status palette
  // (gold/alert/success) is driven by the renderer's
  // data-status-mood attribute on the scene root, so cards stay
  // status-agnostic at the render-fn level.
  "bigstat-takeover": BIGSTAT_TAKEOVER,
  "stamp-verdict": STAMP_VERDICT,
  // v0.29.0e — P02 cookbook patterns. Both bind to
  // composition: "split_horizontal" at the template layer (cards
  // stay composition-agnostic at the def level — formatVersions
  // is the only library-level gate). Master video face-cam goes
  // in the primary (top) pane; the card renders in the secondary
  // (bottom) pane. Status palette is NOT wired (P02 is gold-only
  // per cookbook; per-row .win green is a row prop, not a scene
  // status).
  "bottom-panel-math": BOTTOM_PANEL_MATH,
  "bottom-panel-bullets": BOTTOM_PANEL_BULLETS,
  // v0.31.0a — P04 cookbook side-by-side patterns. Both bind to
  // composition: "split_vertical" at the template layer; each pane
  // carries its own css_animation instance with its own props,
  // including per-pane `mood` (alert/success/neutral) and an
  // optional `winner` flag for the green ✓ verdict overlay. The
  // per-pane mood pattern is NEW with this phase — the precedent
  // (anchored_statbadge's `.alert` / `.success` modifier classes)
  // used class strings; P04 uses `[data-mood="..."]` attributes
  // to mirror the renderer's status-mood convention while keeping
  // the value at the card-instance level (not scene-wide).
  "sidebyside-numbers": SIDEBYSIDE_NUMBERS,
  "sidebyside-proscons": SIDEBYSIDE_PROSCONS,
  // v0.31.0h — P12 cookbook solution-card patterns. Both bind to
  // composition: "solo" at the template layer (full-frame closing
  // beat). Status palette (gold/alert/success) reads from the
  // scene-root data-status-mood attribute via ancestor selectors
  // — same wiring pattern as bigstat-takeover / stamp-verdict.
  // Both cards ARE in STATUS_MOOD_AWARE_CARDS in SceneTweakPanel.tsx
  // (solo composition, scene-wide mood maps 1:1 to the card).
  // Cookbook rule "one P12 per reel" lives in the planner prompt
  // body; the renderer and templates do not enforce it.
  "solution-price": SOLUTION_PRICE,
  "solution-date": SOLUTION_DATE,
  // v0.31.0i — P10 cookbook chart-reveal patterns. Both bind to
  // composition: "solo" at the template layer (full-frame data-
  // evidence beat). Status palette (gold/alert/success) reads from
  // the scene-root data-status-mood attribute via ancestor
  // selectors that pin [data-anim-id] in the variant CSS blocks
  // (lookCoverage rule: each variant's CSS only references its
  // own data-anim-id; shared CSS comma-joins both ids). Both
  // cards ARE in STATUS_MOOD_AWARE_CARDS in SceneTweakPanel.tsx
  // (solo composition, scene-wide mood maps 1:1 to the visible
  // card). Both unlock the data-evidence beat for News (T2) and
  // Myth-bust (T5) reel templates.
  "chart-line": CHART_LINE,
  "chart-bar": CHART_BAR,
  // v0.31.0j — P08 cookbook quote-card patterns. Both bind to
  // composition: "solo" at the template layer (full-frame quote
  // takeover). Self variant for "trust me" beats (personal verdict,
  // circular portrait, v29-fadeUp); authority variant for "trust
  // them" beats (institutional citation, rounded-square seal,
  // v29-paperDrop + v29-stampSlam). Shared P08_SHARED_CSS block
  // (container, quote typography, attribution layout, status-
  // palette ancestor selectors, content-aware quote-text buckets).
  // Both cards ARE in STATUS_MOOD_AWARE_CARDS in SceneTweakPanel.tsx
  // and in SIZE_AWARE_CARDS (solo composition; scene-wide mood +
  // size pickers map 1:1 to the visible card). First cookbook card
  // to embed an inline image (portraitUrl/sealUrl prop); falls
  // back to derived-initials span when URL is absent. Closes the
  // last spine slot for Myth-bust (T5) — that reel template becomes
  // the FIRST fully spine-complete cookbook template with this
  // phase.
  "quote-self": QUOTE_SELF,
  "quote-authority": QUOTE_AUTHORITY,
  // v0.31.0k — P07 cookbook bill / doc drop patterns. Both bind to
  // composition: "solo" at the template layer (full-frame document
  // takeover). Bill variant for itemized cost evidence (tabular
  // rows + total + optional corner stamp); doc variant for
  // newspaper-style citation (serif headline + prose paragraph
  // with `**markdown-light**` gold-underlined highlight + byline).
  // Shared P07_SHARED_CSS block declares the aged-paper card
  // chrome, paperDrop entrance, and base stamp styling — all
  // class-only selectors so concatenation into both variants is
  // selector-collision-safe (same precedent P08 / P10 / P12 set).
  // Per-variant CSS blocks carry [data-anim-id]-pinned status
  // overrides and layout classes unique to each variant.
  // Both cards ARE in STATUS_MOOD_AWARE_CARDS in SceneTweakPanel.tsx
  // and in SIZE_AWARE_CARDS (solo composition; scene-wide pickers
  // map 1:1 to the visible card). Closes the last spine slot for
  // Gyan (T1) — that reel template becomes the THIRD fully
  // spine-complete cookbook template with this phase, alongside
  // Comparison (T4, since v0.31.0a) and Myth-bust (T5, since
  // v0.31.0j).
  "bill-drop": BILL_DROP,
  "doc-drop": DOC_DROP,
  // v0.31.0l — P05 cookbook Z-stack patterns. Both bind to
  // composition: "solo" at the template layer (full-frame Z-stack
  // takeover; the depth offset machinery needs room to breathe and
  // gets crushed in a split pane). Picks variant for product
  // shortlists (3 cards with brand/product/value/star rating; top
  // card is the leader with gold accent ring + post-entry pulse).
  // Calendar variant for event/festival days (3 cards with date/
  // name/optional bump %; top card is the nearest event, leader).
  // Shared P05_SHARED_CSS block declares the Z-stack layout
  // machinery (pos-back / pos-mid / pos-front), the v29-barReveal
  // entrance staggered 0.3s / 0.45s / 0.6s bottom-to-top, the
  // zstk-leader-pulse keyframe (+ alert / success variants) for
  // the post-entry box-shadow flash on the leader, and the eyebrow
  // chrome. All shared selectors are class-only so concatenation
  // into both variants is selector-collision-safe (same precedent
  // P07 / P08 / P10 / P12 set). Per-variant CSS blocks pin
  // [data-anim-id] middle clauses for variant-specific content
  // classes (.zstk-pick-* on picks; .zstk-cal-* on calendar) and
  // variant-specific status overrides (.pos-front .zstk-pick-stars
  // .filled for picks; .pos-front .zstk-cal-bump for calendar).
  // Both cards ARE in STATUS_MOOD_AWARE_CARDS in SceneTweakPanel.tsx
  // and in SIZE_AWARE_CARDS (solo composition; scene-wide pickers
  // map 1:1 to the visible card). Closes the first of the two
  // missing patterns for Festival (T3) reel template — P03 ships
  // in v0.31.0m to spine-complete Festival.
  "zstack-picks": ZSTACK_PICKS,
  "zstack-calendar": ZSTACK_CALENDAR,
  // v0.31.0n — P09 cookbook timeline patterns. Both bind to
  // composition: "solo" at the template layer (full-frame
  // wide-but-short horizontal timeline; the geometry needs the
  // full canvas width to give wide labels — years like
  // "INDEPENDENCE" or step names like "DEPOSIT" — room to extend
  // without clipping). Years variant for historical chronology
  // (3 dates with Anton year heroes + Fraunces italic captions);
  // process variant for workflow steps (3 named stages with
  // gold-ringed dots + Anton step labels + Manrope descriptions +
  // small triangle arrows between stages cuing directionality).
  // Shared P09_SHARED_CSS block (card chrome, line draw via
  // v29-draw at 0.8s/1s, dot+label fade-up cascade 1.6-2.2s,
  // content-aware title bucket rules); per-variant CSS pins
  // [data-anim-id] middle clauses for dot shape + label fonts +
  // (process only) arrow rules + variant-specific status
  // overrides. Both cards ARE in STATUS_MOOD_AWARE_CARDS AND
  // SIZE_AWARE_CARDS in SceneTweakPanel.tsx (solo composition;
  // scene-wide pickers map 1:1). NO new motion verb — reuses
  // v29-draw (P10's line verb) + v29-fadeUp (universal). NO
  // spine-completion stakes — P09 has NO ★ in cookbook decision
  // matrix; it earns its slot via catalogue coverage (the natural
  // fit for chronological / sequential beats). Post-0n only P06
  // remains before the v0.31.0p reel-template blueprints payoff.
  "timeline-years": TIMELINE_YEARS,
  "timeline-process": TIMELINE_PROCESS,
  // v0.31.0o — P06 cookbook phone-mockup patterns. Both bind to
  // composition: "solo" at the template layer (full-frame
  // portrait-oriented phone where the screen content IS the scene;
  // cropping into a split or pip pane would crush the 9/19.5
  // aspect ratio). App variant for generic app-screen mockups
  // (status bar + eyebrow + Anton title + 3-4 rows + optional
  // gold CTA — app dashboard demos, generic financial-rate
  // dashboards). Chat variant for WhatsApp-style chat mockups
  // (contact header + avatar + 3-5 alternating bubbles +
  // timestamps — "the customer said" / "the scammer said"
  // screenshots). Shared P06_SHARED_CSS block (flexbox-centred
  // phone wrapper, ink frame with notch + home-indicator
  // pseudos, bone screen, status bar, content container,
  // content-aware title bucket rules, v29-paperDrop entrance on
  // the frame); per-variant CSS pins [data-anim-id] middle
  // clauses for screen-content typography + per-variant accent
  // overrides (app CTA background; chat me-bubble background).
  // Both cards ARE in STATUS_MOOD_AWARE_CARDS AND SIZE_AWARE_CARDS
  // in SceneTweakPanel.tsx (solo composition; scene-wide pickers
  // map 1:1). NO new motion verb — reuses v29-paperDrop (P07's
  // anchor) + v29-fadeUp (universal); the 9-verb inventory
  // holds. NO spine-completion stakes — P06 has NO ★ in cookbook
  // decision matrix; it earns its slot via catalogue coverage
  // AND the product-demo use case (mockup framing turns
  // any app feature into a reel-ready visual without screen-
  // recording overhead). Distinct from anchored_miniphone (v0.28.0b
  // corner overlay — different cookbook pattern). 🎯 CATALOGUE
  // COMPLETE — all 12 cookbook patterns delivered; only v0.31.0p
  // (reel-template blueprints + AI recommend-by-content-type
  // routing) remains.
  "phone-app": PHONE_APP,
  "phone-chat": PHONE_CHAT,
  // Deprecated v0.26 cards — kept so v26-format pieces continue to
  // render byte-identical. Picker UI hides these from the new-scene
  // flow; planner emits the v27 ids for v27-format pieces.
  "numbered-list": NUMBERED_LIST,
  "bill-card": BILL_CARD,
  "caption-card-bg": CAPTION_CARD_BG,
  "letterbox-text-bg": LETTERBOX_TEXT_BG,
};

/** Picker UI option list — id + label + description + supportedLooks
 *  + deprecation metadata. The picker component is responsible for
 *  filtering deprecated entries out of the new-scene flow; the full
 *  list stays available for "edit existing scene" so a stored
 *  deprecated id can still be inspected. */
export const CSS_ANIMATION_OPTIONS: Array<{
  id: string;
  label: string;
  description: string;
  supportedLooks: string[];
  deprecated?: boolean;
  supersededBy?: string;
  deprecationNote?: string;
  minFormatVersion?: "v27";
  // v0.29.0f — propagated from CssAnimationDef so the picker UI can
  // honor the formatVersions allow-list (the field's docstring on
  // CssAnimationDef has promised this since v0.28.0a; the picker
  // never consumed it). When set, it's the strict allow-list of
  // format versions a card is valid in. v28 anchored cards declare
  // ["v28"]; v29 cookbook cards (bigstat-takeover, stamp-verdict,
  // bottom-panel-math, bottom-panel-bullets) declare ["v29"].
  formatVersions?: ReadonlyArray<"v26" | "v27" | "v28" | "v29">;
  // v0.29.0j — propagated from CssAnimationDef. When set, the kind
  // picker hides this card unless the active scene's composition
  // is in this list (or the card is the active card on the scene).
  // Specialized cards (anchored_*, bottom-panel-*, bigstat-takeover,
  // stamp-verdict) declare it; v27-era general cards omit it (which
  // makes them universally visible). See doc-comment on
  // CssAnimationDef.recommendedCompositions for the full rationale.
  recommendedCompositions?: ReadonlyArray<Composition>;
  // v0.29.0k — propagated from CssAnimationDef. Picker grouping
  // category — drives which collapsible `<details>` section the
  // card lives in. Required field on the def (and therefore on
  // the option). See CssAnimationDef.category for the full union
  // and grouping semantics.
  //
  // v0.32 Phase A1 — union widened to include "ai-generated" so
  // this option type stays assignable from CssAnimationDef.category.
  // In practice CSS_ANIMATION_OPTIONS never CONTAINS ai-generated
  // entries (it's built from CSS_ANIMATION_LIBRARY, which only
  // holds built-ins); AI cards live in the runtime registry and
  // the Phase A4 picker UI surfaces them through a separate code
  // path. Widening here is a type-system concession, not a UX
  // change.
  category: "general" | "anchored" | "cookbook" | "legacy" | "ai-generated";
}> = Object.values(CSS_ANIMATION_LIBRARY).map((def) => ({
  id: def.id,
  label: def.label,
  description: def.description,
  supportedLooks: def.supportedLooks,
  deprecated: def.deprecated,
  supersededBy: def.supersededBy,
  deprecationNote: def.deprecationNote,
  minFormatVersion: def.minFormatVersion,
  formatVersions: def.formatVersions,
  recommendedCompositions: def.recommendedCompositions,
  category: def.category,
}));

/**
 * v0.29.0k — Display labels for each picker grouping category.
 * Exported alongside CSS_ANIMATION_OPTIONS so the picker UI
 * doesn't redeclare the strings (single source of truth). Order
 * is presentational, not enumeration-order — see CATEGORY_ORDER
 * in SceneCard.tsx for the picker render order. Kept as a Record
 * (not an Array) so consumers can label by category without
 * relying on order.
 *
 * v0.32 Phase A1 — added "ai-generated" key so the Record stays
 * exhaustive with CssAnimationDef.category. The picker UI does
 * NOT yet consume this entry (no card in CSS_ANIMATION_LIBRARY
 * carries category "ai-generated"; AI cards flow through the
 * runtime registry and a separate picker section that Phase A4
 * wires). The label is finalised here for type-completeness so
 * Phase A4 inherits a single source of truth.
 */
export const CATEGORY_LABELS: Record<
  "general" | "anchored" | "cookbook" | "legacy" | "ai-generated",
  string
> = {
  general: "General",
  anchored: "Anchored overlays",
  cookbook: "Cookbook (v29)",
  legacy: "Legacy (v26)",
  "ai-generated": "AI-generated",
};

/**
 * v0.29.0l — Why a card isn't visible in the picker for a given
 * formatVersion. Returns an empty string when the card IS in the
 * picker (i.e., format-correct for this piece — this fn doesn't
 * read user-hide state and doesn't apply active-card escape).
 * Returns a short label otherwise.
 *
 * The labels are user-facing modal copy, not architectural ids.
 * Kept short — they render inline next to the card label in the
 * manage-cards modal as a small bordered chip.
 *
 * Mirrors the picker's format-version branch in SceneCard.tsx
 * (`formatGatePass`) so the modal stays honest as the picker
 * evolves. If the picker filter changes, this fn changes too.
 *
 * Why "v26 legacy" not "deprecated": the user's mental model is
 * "this is from the v26 era." The word "deprecated" reads like
 * the card might disappear — which it won't (legacy cards stay
 * registered for v26-piece edit support).
 *
 * Decision tree (matches formatGatePass branches exactly):
 *   1. formatVersions allow-list present     → "{first}+ only" or "{only} only"
 *      (e.g. ["v28","v29"] on v27 → "v28+ only";
 *            ["v29"]       on v28 → "v29 only")
 *   2. piece is v26 + minFormatVersion v27   → "v27+ only"
 *   3. piece is v27/v28/v29 + deprecated     → "v26 legacy"
 *   4. otherwise (card is format-correct)    → ""
 */
export function cardAvailabilityNote(
  opt: (typeof CSS_ANIMATION_OPTIONS)[number],
  formatVersion: "v26" | "v27" | "v28" | "v29",
): string {
  // Branch 1: explicit formatVersions allow-list. The list is the
  // strict source of truth for v28 anchored cards (["v28","v29"])
  // and v29 cookbook cards (["v29"]). When the piece's fv isn't
  // in the list, derive the chip text from the list contents:
  //   length 1 → "{x} only"   (e.g. "v29 only", "v28 only")
  //   length 2 → "{first}+ only" (e.g. "v28+ only" for ["v28","v29"])
  // Length 3+ would imply a "v27+, v28+, v29+" range; not a shape
  // any current card uses. The {first}+ form covers it sensibly
  // either way.
  if (opt.formatVersions && opt.formatVersions.length > 0) {
    if (!opt.formatVersions.includes(formatVersion)) {
      const supported = opt.formatVersions;
      if (supported.length === 1) return `${supported[0]} only`;
      const minSupported = supported[0];
      return `${minSupported}+ only`;
    }
  } else if (formatVersion === "v26") {
    // Branch 2: v26 piece looking at a v27+-only card (data-reveal,
    // enumeration, pull-quote). The picker hides these on v26;
    // the modal shows them faded.
    if (opt.minFormatVersion === "v27") return "v27+ only";
  } else if (opt.deprecated) {
    // Branch 3: v27/v28/v29 piece looking at a v26 deprecated card
    // (numbered-list, bill-card, caption-card-bg, letterbox-text-bg).
    // The picker hides these on non-v26; the modal shows them faded.
    return "v26 legacy";
  }
  // Branch 4: card is format-correct for this piece. No chip.
  return "";
}

/**
 * v0.27.0 — set of card ids the picker UI should hide from the
 * new-scene flow. Computed from CSS_ANIMATION_LIBRARY so adding a
 * new deprecation is one flag, not two edits.
 */
export const DEPRECATED_ANIMATION_IDS: ReadonlySet<string> = new Set(
  Object.values(CSS_ANIMATION_LIBRARY)
    .filter((def) => def.deprecated)
    .map((def) => def.id),
);

/**
 * v0.27.0 — opt-in dev warning when a deprecated card is requested.
 * The warning fires at most once per process per id (gated by the
 * Set below) so a piece with several deprecated panes produces a
 * single noise event per id rather than one per scene render. Off
 * in production. The deprecation MESSAGE is informational; the
 * renderer continues to use the deprecated card's render fn + CSS
 * unchanged. v26-format pieces stay on v26 visuals; the warning is
 * purely a hint to the developer / planner that the v27 id exists.
 */
const _warnedDeprecatedIds: Set<string> = new Set();
function warnIfDeprecated(def: CssAnimationDef): void {
  if (!def.deprecated) return;
  if (_warnedDeprecatedIds.has(def.id)) return;
  _warnedDeprecatedIds.add(def.id);
  const env =
    typeof process !== "undefined" &&
    (process as unknown as { env?: { NODE_ENV?: string } })?.env?.NODE_ENV;
  if (env === "production") return;
  const replacement = def.supersededBy ?? "(none)";
  // eslint-disable-next-line no-console
  console.warn(
    `[reelchain] css_animation '${def.id}' is deprecated — superseded by '${replacement}'. ${def.deprecationNote ?? ""}`.trim(),
  );
}

/**
 * Look up a definition by id. Returns null when the id isn't in the
 * registry — caller should treat that as "render as empty pane" (the
 * compositionRenderer does exactly this).
 *
 * v0.27.0 — emits a one-shot dev console warning when a deprecated
 * id is resolved. The warning does NOT change return shape or
 * routing; deprecated cards still resolve to themselves so v0.26-
 * format pieces render byte-identical.
 *
 * v0.32 Phase A1 — ids beginning with "ai_" route to the AI
 * animations registry (a runtime-mutable map populated by the web
 * app's zustand store). Built-in ids are kebab-case and never start
 * with "ai_", so no collision is possible. AI ids never trigger the
 * deprecation warning path — AI cards don't supersede anything in
 * the v0.27.0 sense; that machinery is built-in only.
 */
export function getCssAnimation(id: string | undefined): CssAnimationDef | null {
  if (!id) return null;
  // v0.32 Phase A1 — AI animations live in a runtime-mutable registry
  // consulted only for the "ai_" id namespace. When the id is unknown
  // there, return null — the renderer's fallback path
  // (resolveCssAnimationId in compositionRenderer.ts) handles it
  // exactly the same way it handles unknown built-in ids.
  if (id.startsWith("ai_")) {
    return getAiAnimation(id);
  }
  const def = CSS_ANIMATION_LIBRARY[id] ?? null;
  if (def) warnIfDeprecated(def);
  return def;
}

/**
 * v0.26 Phase 1 — list of every (animationId, lookId) pair the
 * library renders coherently. Used by the planner prompt builder
 * (it lists each card's available looks) and by the lookCoverage
 * smoke test (it walks every pair to confirm the registry is
 * internally consistent). Order matches CSS_ANIMATION_LIBRARY
 * iteration; within each card, looks come in supportedLooks order.
 */
export function listAnimationLookPairs(): Array<{ animId: string; look: string }> {
  const out: Array<{ animId: string; look: string }> = [];
  for (const def of Object.values(CSS_ANIMATION_LIBRARY)) {
    for (const look of def.supportedLooks) {
      out.push({ animId: def.id, look });
    }
  }
  return out;
}

/**
 * v0.26 Phase 1 — helper that tells callers whether a given look id
 * is even registered with the library at all. The picker uses this
 * as a quick sanity check; the renderer's data-look attribute
 * resolution uses `resolveLook` (which folds this check in by
 * checking against the card's `supportedLooks`).
 */
export function isKnownLook(look: string): boolean {
  return LOOK_ID_SET.has(look);
}
