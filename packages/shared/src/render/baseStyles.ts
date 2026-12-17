// v0.15 — Base styles for the composition-rendered HTML.
//
// Pure function. Returns the <head> CSS block that wraps every
// rendered piece — design tokens (resolved from style preset + theme),
// layout primitives (.stage, .scene, .pane), composition grids
// (.scene[data-comp="split_horizontal"] etc.), Ken-Burns @keyframes,
// and the Google Fonts <link> tag.
//
// Caption-related CSS is intentionally absent — captions render in
// the React overlay (Phase 1) and never appear in the iframe HTML.
//
// Lifted from the relevant slices of v0.14's
// reelAssemblerPrompt.js's PROMPT_PART_AFTER. The composition-grid
// rules are new (v0.13's splitConfigSchema described them in JS but
// nothing emitted them as CSS).

import { buildGoogleFontsUrl } from "../data/fontOptions.js";
import { framingToCssVars } from "../data/framing.js";

export interface StylePresetLike {
  id: string;
  fonts?: { display?: string; body?: string };
}

export interface ColorThemeLike {
  id: string;
  ink: string;
  bone: string;
  accent: string;
  accentDeep: string;
  accentGlow: string;
}

export interface FramingRectLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BuildBaseStylesOpts {
  style: StylePresetLike;
  theme: ColorThemeLike;
  displayFontId: string;
  bodyFontId: string;
  framing?: FramingRectLike;
}

/**
 * Build the complete <head> markup: Google Fonts <link> + the inline
 * <style> block carrying tokens, layout, composition grids, and the
 * Ken-Burns animation. Returns the markup as a single string ready
 * to drop into the <head> of the rendered page.
 */
export function buildBaseStyles(opts: BuildBaseStylesOpts): string {
  const { style, theme, displayFontId, bodyFontId, framing } = opts;
  const monoFontId =
    bodyFontId === "JetBrains Mono" ? bodyFontId : "JetBrains Mono";

  // v0.28.0b — Fraunces always loaded in the iframe.
  //
  // The v28 in-hand overlay cards (anchored_infocard, anchored_polaroid,
  // anchored_scroll) use `font-family: 'Fraunces', serif;` directly for
  // editorial italic captions. The web app's index.css loads Fraunces
  // for the editor surface, but the export iframe builds its own font
  // URL via this function — so we always include Fraunces here. v27 /
  // v26 pieces don't reference Fraunces in their CSS, so the only cost
  // is one extra HTTP request per iframe (small, cached after first
  // hit). v0.29.0a will introduce a `--font-editorial` token that
  // wraps this; until then, the cards reference the family name
  // directly.
  //
  // v0.30 (Phase 1) — Playfair Display + DM Serif Display always
  // loaded too. The new `storyteller-serif` / `storyteller-brand`
  // caption presets default to Playfair Display italic; DM Serif
  // Display is the alternate italic-serif option in the Phase 2
  // font dropdown. Both are CaptionOverlay-only (no iframe HTML
  // references them today), but the overlay's text renders
  // visually adjacent to the iframe content, so loading the font
  // in the same document tree avoids a flash-of-fallback when the
  // overlay's font-face cache misses while the iframe's hits.
  // Same cost trade-off as Fraunces: two extra HTTP requests per
  // iframe, cached after first hit.
  const fontsHref = buildGoogleFontsUrl([
    displayFontId,
    bodyFontId,
    monoFontId,
    "Fraunces",
    "Playfair Display",
    "DM Serif Display",
  ]);

  const framingVars = framingToCssVars(framing);
  // We expose framing as CSS vars on :root so the .stage selector
  // (and any composition pane that wants to honour the master crop)
  // can read them via var(--frame-*).
  const framingDecls = Object.entries(framingVars)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join("\n");

  return `
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${fontsHref}" rel="stylesheet">
<style>
:root {
  /* Theme tokens (color: ${theme.id}) */
  --ink: ${theme.ink};
  --bone: ${theme.bone};
  --paper: ${theme.bone};
  --gold: ${theme.accent};
  --accent: ${theme.accent};
  --accent-deep: ${theme.accentDeep};
  --accent-glow: ${theme.accentGlow};
  /* v0.26 (Phase 1) — alert palette tokens. The cssAnimationLibrary
     alert-banner card now reads these instead of inlining #e63946 for
     critical, so themes can override the alert palette without
     touching the library file. The defaults match v0.25.x behaviour
     (info=bone, warning=gold, critical=#e63946) so existing reels
     render byte-for-byte identical until a theme deliberately
     overrides one. --alert is kept for backwards compatibility with
     any v0.25.x consumer; --alert-critical is the new canonical name. */
  --alert: #e63946;
  --alert-info: ${theme.bone};
  --alert-warning: ${theme.accent};
  --alert-critical: #e63946;
  /* v0.26 (Phase 1) — caption vertical anchor, used by the
     caption-card-bg animation's gold rule (top: calc(var(--caption-y)
     - 4%)). Default 50% matches the v0.25.29 hardcoded position
     (rule at top:46%, caption centred at 50%). The renderer overrides
     this per-scene on the pane wrapper when it can resolve the
     actual caption block position from the caption template; until
     that resolution lands, this default keeps existing reels visually
     identical. */
  --caption-y: 50%;

  /* Font tokens (style: ${style.id}) */
  --font-display: '${displayFontId}';
  --font-body: '${bodyFontId}';
  --font-mono: '${monoFontId}';

  /* Master video framing */
${framingDecls}

  /* ═══════════════════════════════════════════════════════════════
     v0.26.3 — Visual System 1.0 token foundation.

     The canonical token suite from /docs/visual-system-1.0.md
     sections 3.1-3.5. These tokens are DECLARED here so the
     Phase 2 card redesigns and Phase 3 templates can reference
     them; v0.26.3 itself migrates only the safely-byte-identical
     parts (named easings; nothing else). Existing card CSS that
     uses bespoke clamp() / padding values is intentionally left
     alone — those values are bespoke per-card and would not be
     byte-identical if remapped to canonical tiers. They get
     rewritten when Phase 2 redesigns each card.

     Read these values as the design system speaking; the cards
     don't all listen yet.
     ═══════════════════════════════════════════════════════════════ */

  /* ── Type scale (5 steps, no negotiation) ───────────────────── */
  /* Cards reference these via font-size: var(--type-*). Resolution
     is container-query relative (cqw = 1% of pane width), so the
     same token reads correctly in solo (1080w pane) and PIP (~432w
     pane) contexts without per-card overrides. */
  --type-hero:    clamp(84px, 14cqw, 180px);  /* THE statement. One per scene. */
  --type-display: clamp(54px,  9cqw, 110px);  /* Headlines, big stats. */
  --type-body:    clamp(30px,  5cqw,  56px);  /* List items, paragraph copy. */
  --type-detail:  clamp(18px,  3cqw,  32px);  /* Numbers, labels, tabular cells. */
  --type-eyebrow: clamp(12px,  2cqw,  18px);  /* All-caps letterspaced labels. */

  /* ── Spacing scale (8-step, exponential) ────────────────────── */
  --space-0: 0;
  --space-1: clamp(4px,  0.5cqw,  6px);    /* hairline gap */
  --space-2: clamp(8px,    1cqw, 12px);    /* tight */
  --space-3: clamp(12px, 1.5cqw, 18px);    /* snug (between list rows) */
  --space-4: clamp(20px, 2.5cqw, 32px);    /* comfortable (card interior) */
  --space-5: clamp(32px,   4cqw, 56px);    /* sectioned */
  --space-6: clamp(48px,   6cqw, 80px);    /* generous (around hero) */
  --space-7: clamp(72px,   9cqw,120px);    /* breathing room (full-bleed pad) */

  /* ── Radius scale (4-step, deliberate) ──────────────────────── */
  --radius-0: 0;     /* hard edge — posters, editorial blocks */
  --radius-1: 4px;   /* subtle softening — pills, tags */
  --radius-2: 12px;  /* card-tier — current pre-v0.26.2 default */
  --radius-3: 24px;  /* statement card — full-frame moments */

  /* ── Shadow scale (3-step) ──────────────────────────────────── */
  /* Note: --shadow-2 is the spec value (32px blur). The currently-
     shipped PIP shadow at .pane.pane-secondary is 0 8px 24px (24px
     blur) — close but not identical. v0.26.3 keeps the shipped
     PIP shadow inline; v0.27.0 PIP redesign migrates to --shadow-2
     when the PIP geometry is being rethought anyway. */
  --shadow-0: none;
  --shadow-1: 0 4px 12px rgba(0, 0, 0, 0.40);
  --shadow-2: 0 8px 32px rgba(0, 0, 0, 0.55);

  /* ── Mood tokens (scene-level surface/text/accent) ──────────── */
  /* Defaults are the editorial mood (current v0.26.2 visual). Other
     moods (poster / darkroom / transparent / editorial-grain /
     darkroom-teal) override these tokens per-scene in v0.27.x. No
     card reads these tokens today; they're declared so Phase 2 +
     Phase 3 can reference them without restructuring this file. */
  --mood-surface: var(--bone);
  --mood-text:    var(--ink);
  --mood-accent:  var(--gold);

  /* ── Easing tokens ──────────────────────────────────────────── */
  /* Three named curves the spec defines for v0.27.x card motion
     work, plus one (--ease-enter-pop) that matches the curve seven
     of eight v0.25/v0.26 cards already use. v0.26.3 migrates the
     existing cards to reference --ease-enter-pop and --ease-enter-
     snap; they resolve to the same bezier values that ship in
     v0.26.2, so output is byte-identical. The remaining two
     (--ease-enter-soft, --ease-enter-glide) are declared but
     unused until Phase 2 redesigns adopt them.

     The PIP secondary entrance keyframe in this file uses a fourth,
     distinct curve (0.2, 1.4, 0.4, 1) which stays inline for now —
     it has only one caller and renaming would not be byte-identical
     unless we introduced a fifth named token, which would muddy
     the spec's "three curves" intent. Phase 2 motion work folds it
     into the spec curves. */
  --ease-enter-soft:  cubic-bezier(0.2,  0.6, 0.3, 1);
  --ease-enter-snap:  cubic-bezier(0.4,  1.8, 0.5, 1);
  --ease-enter-glide: cubic-bezier(0.25, 1.0, 0.3, 1);
  --ease-enter-pop:   cubic-bezier(0.25, 1.4, 0.5, 1);

  /* ── Brand colors (v0.27.2 — declared, applied via cascade) ─ */
  /* Cyprus Teal from the original brand palette. Declared here so
     v27 scenes (and any consumer that wants to read it) can pull
     it via var(--darkroom-teal). Not yet wired into a mood by
     default; scoped consumption belongs in the (still-pending)
     mood machinery once Decision 3 lands. */
  --darkroom-teal: #004643;
}

/* ════════════════════════════════════════════════════════════════
   v0.27.2 — Brand alignment for v27 scenes.

   The renderer's default --gold token comes from the active theme
   (colorThemes.js → "gold-on-ink" theme has accent: "#e8b41b").
   the original brand palette uses #D4AF37 — a more amber, more
   premium gold. v0.27.2 aligns reels with the marketing site by
   redefining --gold and --accent in the .scene[data-fv="v27"]
   cascade.

   Why the cascade scope and not a colorThemes.js theme update:
     - colorThemes.js is shared across the entire app surface
       (visual-style picker, asset gen brand color, etc.). Changing
       the theme value globally shifts gold for v26 reels too,
       violating the v0.26.3 byte-identical contract.
     - Scoping the override to .scene[data-fv="v27"] means existing
       v26 reels keep their stored gold (#e8b41b — the colorTheme
       value); v27 reels get the brand-aligned gold (#D4AF37);
       no piece migration needed.

   The cascade respects custom-property inheritance: --gold declared
   at .scene[data-fv="v27"] propagates to every descendant element,
   so cards' var(--gold) references resolve to the new value
   automatically. No card CSS changes required. */
.scene[data-fv="v27"] {
  --gold: #D4AF37;
  --accent: #D4AF37;
  /* --accent-deep stays at the theme's value — it's a darker shade
     of the accent, not the accent itself. The visual difference
     between #b8860b (theme value) and a hypothetical "deeper #D4AF37"
     is minor; the spec doesn't redefine it; existing CSS that
     reads --accent-deep keeps its v0.26 behaviour. */
}

/* ════════════════════════════════════════════════════════════════
   v0.28.0a — Visual System v28 token block.

   Per 'docs/reel-in-hand-overlays.html' section 1, v28 ships with
   a redefined token suite. The values here are copied VERBATIM
   from the spec — including the brighter, more orange-leaning
   '--gold: #E8B41B' (v27 used the legacy brand '#D4AF37').

   Why a per-format-version block instead of editing the v27 block:
     - v27 reels in storage carry 'data-fv="v27"'; their stored
       gold is '#D4AF37'. Replacing it with '#E8B41B' would
       visually shift every existing v27 piece on re-render,
       violating the v0.26.3 byte-identical contract that has
       held since v0.27.0.
     - v28 is opt-in via bulk-redrive (mirrors the v26 → v27 path).
       Pieces stamped 'data-fv="v28"' pick up the spec's token
       values; everything else stays put.

   Tokens with fresh names ('--ink-soft', '--ink-card', '--ink-line',
   '--bone-dim', '--bone-mid', '--gold-deep', '--gold-glow',
   '--alert-glow', '--success', '--success-glow') are introduced
   under this scope only; they don't exist at ':root'. Tokens that
   already exist at ':root' ('--ink', '--bone', '--alert', '--gold')
   are re-asserted to the spec's exact value to guarantee match.

   See architecture-decisions.md Decision 4 for why
   'anchored_overlay' is a separate composition rather than a
   'pip_badge_*' extension. */
.scene[data-fv="v28"] {
  --ink: #0A0A0A;
  --ink-soft: #1A1A1A;
  --ink-card: #131313;
  --ink-line: rgba(232,180,27,0.12);
  --bone: #FAF7F0;
  --bone-dim: #E8E4D8;
  --bone-mid: #B8B5AB;
  --gold: #E8B41B;
  --gold-deep: #B8860B;
  --gold-glow: #FFD96B;
  --alert: #E63946;
  --alert-glow: #FF6B72;
  --success: #2D6A4F;
  --success-glow: #52B788;
}

/* ════════════════════════════════════════════════════════════════
   v0.29.0a — v29 format-version foundations (cookbook).

   v29 is the "design cookbook" format version. Cards painted in
   v29 read motion vocabulary from the eight @keyframes declared
   below ('v29-stampSlam', 'v29-paperDrop', etc.) — each verb is
   a named recipe with a documented canonical curve+duration in
   the keyframes block's header table. Cards in v0.29.0c migrate
   to reference these verbs.

   The color palette is identical to v28 (re-asserted here so the
   v29 cascade is self-contained — a v29 piece doesn't depend on
   the v28 cascade to define its colors). Two tokens are genuinely
   new: '--font-editorial' (Fraunces, the cookbook's 4th type face)
   and '--shadow-hard' (the cookbook's stamp shadow, 6px hard).

   v0.29.0b extends this cascade with 12 additional tokens for the
   cookbook's status-variant system: 6 background-recipe tokens
   ('--bg-stat-{gold,alert,success}' for P01-style stat backgrounds;
   '--bg-stamp-{gold,alert,success}' for P11-style stamp stages)
   and 6 glow-aura tokens ('--glow-{gold,alert,success}-{soft,strong}'
   for text-shadow auras at the cookbook's two canonical opacities).
   No new colors are introduced — the rgba values match the existing
   --gold-glow / --alert-glow / --success-glow tokens at 0.3 / 0.4
   opacity. Cards consume these by name in v0.29.0c.

   Mood tokens (--mood-surface / --mood-text / --mood-accent) are
   intentionally NOT redeclared here. The cookbook does not extend
   the mood system; v29 pieces inherit the same mood defaults as
   v26/v27/v28 from :root. The v0.29.0b sub-phase will add status-
   color variants (gold/alert/success per pattern) — that work has
   nothing to do with the mood cascade.

   Existing pieces are unaffected: the cascade applies only when
   '.scene' carries 'data-fv="v29"', and no piece is stamped v29
   by v0.29.0a. */
.scene[data-fv="v29"] {
  /* Colors — re-asserted from v28 spec so v29 is cascade-independent. */
  --ink: #0A0A0A;
  --ink-soft: #1A1A1A;
  --ink-card: #131313;
  --ink-line: rgba(232,180,27,0.12);
  --bone: #FAF7F0;
  --bone-dim: #E8E4D8;
  --bone-mid: #B8B5AB;
  --gold: #E8B41B;
  --gold-deep: #B8860B;
  --gold-glow: #FFD96B;
  --alert: #E63946;
  --alert-glow: #FF6B72;
  --success: #2D6A4F;
  --success-glow: #52B788;

  /* Type — Fraunces editorial italic is the cookbook's 4th face,
     joining the existing display/body/mono triad declared on :root.
     Fallback to Georgia (a similar serif almost universally
     available) if Fraunces fails to load. */
  --font-editorial: 'Fraunces', Georgia, serif;

  /* Cookbook stamp shadow — 6px hard offset, no blur. Used by
     stamp/verdict treatments. Distinct from --shadow-1/-2 (soft). */
  --shadow-hard: 6px 6px 0 var(--ink);

  /* ── v0.29.0b — Status-variant background recipes ─────────────
     Six pre-baked gradient stacks, two recipe families × three
     status variants (gold = default / aspirational, alert = warning,
     success = verdict). Cards in v0.29.0c will reference these by
     name — 'background: var(--bg-stat-alert)' instead of inlining
     the 80-character gradient literal at every pattern call site.

     Family 1 — STAT (Big Stat Takeover, P01):
       radial(50% 60%, <accent>, ink-95% at 70%) + linear(160deg, …)
     Family 2 — STAMP (Stamp Verdict, P11):
       radial(50% 50%, <accent>, transparent at 70%) + linear(180deg, …)

     Values copied VERBATIM from cookbook pattern CSS. The two
     families share status semantics but differ in the radial fade
     destination (ink-95% vs transparent) and linear angle/tones.
     Keeping them as separate token families lets a future P03 /
     P07 / P11 variant reuse the closer-matching recipe without
     inheriting the wrong fade behavior. */
  --bg-stat-gold:    radial-gradient(circle at 50% 60%, rgba(184,134,11,0.6), rgba(10,10,10,0.95) 70%), linear-gradient(160deg, #1a1a1a, #2a2107);
  --bg-stat-alert:   radial-gradient(circle at 50% 60%, rgba(230,57,70,0.5), rgba(10,10,10,0.95) 70%), linear-gradient(160deg, #1a0e0e, #2a0a0a);
  --bg-stat-success: radial-gradient(circle at 50% 60%, rgba(82,183,136,0.4), rgba(10,10,10,0.95) 70%), linear-gradient(160deg, #0e1a14, #0a2a18);
  --bg-stamp-gold:    radial-gradient(circle at 50% 50%, rgba(184,134,11,0.4), transparent 70%), linear-gradient(180deg, #1a1a1a, #2a2107);
  --bg-stamp-alert:   radial-gradient(circle at 50% 50%, rgba(230,57,70,0.4), transparent 70%), linear-gradient(180deg, #1a1010, #2a0f0f);
  --bg-stamp-success: radial-gradient(circle at 50% 50%, rgba(82,183,136,0.3), transparent 70%), linear-gradient(180deg, #0e1a14, #0a2a18);

  /* ── v0.29.0b — Status-variant glow auras (text-shadow) ───────
     Six pre-baked rgba values for text-shadow glows. The cookbook
     uses two opacity tiers — 0.3 ('soft', for ambient stat glow,
     P01-style) and 0.4 ('strong', for verdict block emphasis,
     P11-style). The base rgb triplets match --gold-glow / --alert-
     glow / --success-glow as rgba (no new colors introduced).

     Naming follows Reelchain convention (--shadow-1/-2/-hard,
     --ink-soft/-card/-line — semantic qualifiers, not opacity
     literals). If a future variant needs a third tier, add
     '-faint' (lighter than soft) or '-blaze' (heavier than strong);
     don't escalate to numeric opacity suffixes mid-scale. */
  --glow-gold-soft:     rgba(255,217,107,0.3);
  --glow-gold-strong:   rgba(255,217,107,0.4);
  --glow-alert-soft:    rgba(255,107,114,0.3);
  --glow-alert-strong:  rgba(255,107,114,0.4);
  --glow-success-soft:  rgba(82,183,136,0.3);
  --glow-success-strong: rgba(82,183,136,0.4);

  /* ── v0.29.0g — Size multiplier (default declaration) ─────────
     The 10 size-aware cards (8 anchored + 2 P02 bottom-panel)
     reference --v29-size-mult in their cqw / px declarations via
     calc(). This default of 1.0 (= medium / "v0.28-era visuals")
     applies when the scene root has data-fv="v29" but no
     data-size attribute — which shouldn't happen post-v0.29.0g
     because the renderer always emits data-size on v29 scenes,
     but the value here is the safe fallback if a stale cache
     ever paints without the attribute. The three [data-size=…]
     selectors below override this per the renderer-emitted
     bucket. bigstat-takeover and stamp-verdict do NOT subscribe
     — they have their own content-aware sizing via data-text-
     length from v0.29.0d. */
  --v29-size-mult: 1.0;
}
.scene[data-fv="v29"][data-size="small"] {
  --v29-size-mult: 0.85;
}
.scene[data-fv="v29"][data-size="medium"] {
  --v29-size-mult: 1.0;
}
.scene[data-fv="v29"][data-size="big"] {
  /* v0.29.0g — the v29 default. Renderer emits data-size="big"
     when scene.sizeBucket is undefined, so existing v29 pieces
     created before v0.29.0g automatically uplift without per-
     piece edits. The 1.30x multiplier was chosen to make the
     10 affected cards visibly larger (Prem's "look small"
     report) without overflowing common pane geometries; tunable
     in this declaration if visual review shows otherwise. */
  --v29-size-mult: 1.30;
}
.scene[data-fv="v29"][data-size="large"] {
  /* v0.30 Phase 4b — new "Large" bucket above "Big". The 1.55x
     value is +0.25 above Big (vs the +0.30 step from medium to
     big) — a slightly compressed top of the ladder, which is
     correct because most cards' upper bounds (cqwClamp maxes
     and CSS max() floors) start to kick in around this scale.
     Beyond ~1.6x, the +N% input would just be silently capped
     by the per-card guards and wouldn't yield more visible
     pixels, so we picked a value that still produces visible
     growth without overshooting into the noop region. */
  --v29-size-mult: 1.55;
}

/* ════════════════════════════════════════════════════════════════
   v0.29.0a — Cookbook motion verbs (9 as of v0.31.0i).

   Each verb is a named entrance recipe. The keyframe defines the
   transform pattern; the canonical curve + duration are documented
   below. Cards consuming a verb in v0.29.0c will write
   'animation: v29-<verb> <canonical-recipe>'.

   When a card needs a different duration or delay, the curve must
   stay locked to the canonical value — that's what makes the verb
   the verb. If a card needs a curve outside this set, it is a
   different verb (raise it to the cookbook before adding).

   ┌──────────────┬──────────────────────────────────────────────────┐
   │ verb         │ canonical recipe                                 │
   ├──────────────┼──────────────────────────────────────────────────┤
   │ stampSlam    │ 0.6s cubic-bezier(0.25,1.7,0.4,1) forwards       │
   │ paperDrop    │ 0.6s cubic-bezier(0.25,1.5,0.5,1) forwards       │
   │ slideUp      │ 0.5s cubic-bezier(0.5,1.4,0.5,1)  forwards       │
   │ fadeUp       │ 0.4s ease                         forwards       │
   │ shimmer      │ 1.4s ease 1s infinite                            │
   │ peel         │ 1s   cubic-bezier(0.5,1.4,0.5,1)  forwards       │
   │ draw         │ 1.4s ease                         forwards       │
   │ strikeThrough│ 0.5s cubic-bezier(0.25,1.5,0.5,1) forwards       │
   │ barReveal    │ 0.5s cubic-bezier(0.3,0.7,0.4,1)  forwards       │
   └──────────────┴──────────────────────────────────────────────────┘

   Of the original eight, five (stampSlam, fadeUp, shimmer, peel,
   draw) have direct keyframe analogues in the cookbook's pattern
   CSS — the values below copy those verbatim. Three (paperDrop,
   slideUp, strikeThrough) are named in cookbook Lever 03 but not
   implemented as named keyframes in any pattern CSS; the values
   below are reasonable reconstructions inferred from the closest
   analogous patterns (paperDrop ← bil-drop, slideUp ← bottom-panel
   translateY transitions, strikeThrough ← width-reveal). The
   reconstructions are flagged in the CHANGELOG; revisit when the
   first card consuming each lands in v0.29.0c.

   v0.31.0i — Ninth verb 'barReveal' added for the P10 Chart Reveal
   cookbook (bar variant). Clip-path-based "grows from baseline"
   gesture; composes cleanly on any element (SVG <rect>, HTML
   <div>) since clip-path is orthogonal to transform / opacity /
   stroke. Future stack-reveal / list-reveal patterns can reuse it. */

/* stampSlam — verdict. Hero numbers, certification stamps, single-word
   punchlines. Overshoots scale 1.1 at 60% before settling at 1.0. */
@keyframes v29-stampSlam {
  0%   { transform: rotate(-25deg) scale(2);   opacity: 0; }
  60%  { transform: rotate(-3deg)  scale(1.1); opacity: 1; }
  100% { transform: rotate(-3deg)  scale(1);   opacity: 1; }
}

/* paperDrop — proof / receipt. Card / document drops in from above-left
   with a -3° settle rotation. Bills, certificates, news clippings. */
@keyframes v29-paperDrop {
  0%   { transform: rotate(-15deg) translateY(-40%) scale(0.9); opacity: 0; }
  100% { transform: rotate(-3deg)  translateY(0)    scale(1);   opacity: 1; }
}

/* slideUp — arrival. Element slides up from below into place. The
   workhorse for bottom-panel content, lower-third labels, panels. */
@keyframes v29-slideUp {
  0%   { transform: translateY(100%); opacity: 0; }
  100% { transform: translateY(0);    opacity: 1; }
}

/* fadeUp — soft entrance. Default for body text, secondary rows,
   labels appearing in sequence. Subtle, doesn't pull focus. */
@keyframes v29-fadeUp {
  0%   { opacity: 0; transform: translateY(10px); }
  100% { opacity: 1; transform: translateY(0);    }
}

/* shimmer — aspirational. Gold sweep across an element. Looped
   infinitely. Apply via a ::after pseudo with linear-gradient
   overlay (the keyframe drives the pseudo's transform, not the
   element's). Used as a CTA highlight or to gild a hero stat. */
@keyframes v29-shimmer {
  0%   { transform: translateX(-100%); }
  100% { transform: translateX(100%);  }
}

/* peel — listing. Element peels off the stack to the right with a
   20° tilt. Used for z-stacked card sequences (P05 in the cookbook).
   Card stays opaque during the peel; opacity falls to 0 at the end. */
@keyframes v29-peel {
  0%   { transform: translateX(0)    rotate(0deg);  opacity: 1; }
  100% { transform: translateX(140%) rotate(20deg); opacity: 0; }
}

/* draw — growth / data. SVG stroke reveal via stroke-dashoffset.
   Pre-condition: the path must declare 'stroke-dasharray: <length>;
   stroke-dashoffset: <length>;' inline so the keyframe has a value
   to drive to 0. Used for charts (P10), timelines (P09). */
@keyframes v29-draw {
  to { stroke-dashoffset: 0; }
}

/* strikeThrough — lie / wrong. Horizontal line reveals across an
   element from left to right. Apply to a ::after pseudo on the
   struck-through element with absolute positioning + width:0
   pre-state. v0.29.0a reconstruction; revisit when a consuming
   card lands in v0.29.0c. */
@keyframes v29-strikeThrough {
  0%   { width: 0;    opacity: 1; }
  100% { width: 100%; opacity: 1; }
}

/* v0.31.0i — barReveal — stack / reveal. Element exists at full
   size from frame 0; clip-path masks it from the top down,
   producing a "grows from baseline" effect. Works on any element
   (SVG <rect>, HTML <div>, anything that respects clip-path).
   Used by chart bars (P10 bar variant), z-stacked cards (P05 when
   it ships). Composes cleanly with the other 8 verbs since
   clip-path is orthogonal to transform / opacity / stroke.

   Why this verb couldn't be expressed via the existing 8:
   - v29-slideUp slides UP from translateY(100%) to translateY(0).
     For bars, that would slide them up by 100% of their height —
     short bars would partly start from below the baseline. Wrong
     end-state.
   - v29-fadeUp is opacity + small translateY. Bars would just
     fade in, not reveal from a baseline.
   - v29-draw is stroke-dashoffset — works on strokes, not fills.

   The inverse of v29-paperDrop's "falls from above" gesture.
   v0.31.0i adds this as the cookbook's 9th verb. */
@keyframes v29-barReveal {
  0%   { clip-path: inset(100% 0 0 0); }
  100% { clip-path: inset(0   0 0 0); }
}

/* ════════════════════════════════════════════════════════════════
   v0.28.0a — 'anchored_overlay' composition.

   Master video fills the frame ('.pane-primary' covers 'inset: 0').
   The secondary pane is a transparent passthrough — it has NO
   geometry of its own. The overlay card itself ('.ovr-statbadge',
   '.ovr-sticker', '.ovr-stampimpr') reads '--hand-x' / '--hand-y'
   from the scene root and self-positions via 'top' / 'left'.

   The renderer emits '--hand-x: NN%; --hand-y: NN%' as inline
   style on the '<section class="scene">' root for anchored scenes.
   For non-anchored compositions the renderer doesn't emit those
   vars; the '.ovr' base selector's defaults ('50%' / '70%') act
   as a guard if a card is dropped into a non-anchored scene by
   mistake.

   Note: the prompt's spec uses '[data-composition="anchored_overlay"]'
   while the rest of this file uses '[data-comp="…"]'. The
   compositionRenderer emits BOTH attributes on anchored_overlay
   scenes (and only on those scenes — other compositions stay
   single-attribute) so this CSS matches verbatim.

   v0.28.2 — bug fix. v0.28.0d added a 'position: relative' declaration
   here under the (false) belief that container-type required a
   positioned context. It does not — 'container-type: inline-size'
   works on any element. The .scene base rule sets 'position: absolute;
   inset: 0' to size the scene to the stage; overriding to relative
   defeated 'inset: 0' (relative positioning offsets from natural flow
   rather than stretching to the containing block) and the scene
   collapsed to 0px tall. Every anchored card's 'top: var(--hand-y, 70%)'
   resolved as 70% of 0 = 0px, so cards rendered at the top edge of
   the stage instead of at hand position. v0.28.2 removes the
   'position: relative' declaration; the .scene base sizes the scene
   to the stage and 'top: 70%' resolves to 1344px on a 1920-tall
   viewport as designed. */
.scene[data-composition="anchored_overlay"] {
  /* v0.28.0d — establishes the container-query context so the
     anchored cards' 'cqw' units resolve against the scene's inline
     size instead of falling back to the viewport. At 1080-wide
     export, 1cqw = 10.8px; at a 380-wide preview, 1cqw = 3.8px. The
     cards' min-floors (max(8px, ...cqw)) keep small previews legible.
     v0.28.2 — 'position: relative' removed; see comment block above. */
  container-type: inline-size;
}
.scene[data-composition="anchored_overlay"] .pane-primary {
  position: absolute;
  inset: 0;
}
.scene[data-composition="anchored_overlay"] .pane-secondary {
  position: absolute;
  inset: 0;
  pointer-events: none;
  /* no top/left here — the card inside reads --hand-x/--hand-y */
  /* v0.28.0t — pane-secondary in anchored_overlay must be
     transparent so the page-level master video at z-index 0
     (and the .pane-primary master clone at inset:0) shows
     through. Without this, the .pane base rule's #000 fills
     the entire stage (because pane-secondary is also inset:0)
     and the master is fully covered.

     v0.28.2 follow-up note: the original v0.28.0-t story above
     attributed the user's "scenes 9, 10, 14, 15 invisible" report
     to this missing transparency. That diagnosis was wrong — the
     real bug was the scene height collapsing to 0 (see the
     comment block on the parent .scene[data-composition=...] rule
     above). The transparent-background rule here is still correct
     and still necessary: with v0.28.2's scene-sizing fix in place,
     .pane-secondary genuinely IS full-stage and the .pane base
     #000 would cover the page-level master if this rule weren't
     here. Same code, accurate reason now. v26 / v27 don't use
     anchored_overlay — this rule is byte-identical for those
     format versions. */
  background: transparent;
}

/* v0.28.0a — Anchored-overlay entrance keyframes.

   All three are copied VERBATIM from
   'docs/reel-in-hand-overlays.html'. Do not adjust the percentage
   stops, the transform values, or the rotation degrees — the
   timing was tuned in the spec and a bounce that lands 2px
   higher / lower than the original reads as wrong. */

/* dropIn — gravity drop with bounce */
@keyframes ovr-drop {
  0% { transform: translate(-50%, -260%) rotate(-8deg); opacity: 0; }
  60% { transform: translate(-50%, -42%) rotate(2deg); opacity: 1; }
  80% { transform: translate(-50%, -53%) rotate(-1deg); }
  100% { transform: translate(-50%, -50%) rotate(0); opacity: 1; }
}

/* pop — scale up with overshoot */
@keyframes ovr-pop {
  0% { transform: translate(-50%, -50%) scale(0); opacity: 0; }
  60% { transform: translate(-50%, -50%) scale(1.15); opacity: 1; }
  100% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
}

/* stamp — rotate/scale settle */
@keyframes ovr-stamp {
  0% { opacity: 0; transform: translate(-50%, -50%) rotate(-25deg) scale(2); }
  60% { transform: translate(-50%, -50%) rotate(-3deg) scale(1.1); opacity: 1; }
  100% { transform: translate(-50%, -50%) rotate(-3deg) scale(1); opacity: 1; }
}

/* v0.28.0b — entrance keyframes for the remaining 5 in-hand
   overlay variants. All copied verbatim from the spec section 3
   (entry animations). Do not adjust transform values, blur radii,
   percentage stops, or rotateX angles. */

/* materialize — fade with subtle scale (anchored_polaroid) */
@keyframes ovr-mat {
  0% { transform: translate(-50%, -50%) scale(0.85); opacity: 0; filter: blur(8px); }
  100% { transform: translate(-50%, -50%) scale(1); opacity: 1; filter: blur(0); }
}

/* slideUpFromHand — emerges from below the hand (anchored_miniphone) */
@keyframes ovr-slideUp {
  0% { transform: translate(-50%, 30%) scale(0.6); opacity: 0; }
  100% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
}

/* unfold — paper-style rotateX (anchored_scroll) */
@keyframes ovr-unfold {
  0% { transform: translate(-50%, -50%) perspective(400px) rotateX(-90deg); opacity: 0; }
  100% { transform: translate(-50%, -50%) perspective(400px) rotateX(0deg); opacity: 1; }
}

/* v0.28.1 — ovr-safety-net.

   Defensive backstop for anchored cards that fail to become visible
   in preview / export despite their per-card entrance animation
   declaring "forwards" fill mode at opacity 1.

   v0.28.2 follow-up note: this keyframe was shipped on the
   hypothesis "the entrance animations aren't reaching opacity 1."
   That hypothesis was wrong. Browser devtools data captured during
   the v0.28.2 investigation showed the entrance animations all
   complete correctly with 'playState: finished' and the right
   end-state matrices — the cards weren't invisible, they were
   rendered at y≈0 (top edge of the stage) because the parent
   scene's height was 0 due to a 'position: relative' override
   on the anchored composition. See the v0.28.2 comment block on
   '.scene[data-composition=anchored_overlay]' above for the
   actual root cause.

   This safety-net keyframe is therefore harmless dead-weight in
   the post-v0.28.2 world — the entrance animation already settles
   to opacity 1, and the safety-net writes the same value over
   it. Kept in place as defense-in-depth for now; v0.28.3 may
   back it out alongside v0.28.0-y/-z's export-side .ovr inline
   forces (which were shipped on the same wrong hypothesis).

   Original v0.28.1 commentary preserved below for archaeological
   reference: */

   User-reported symptom (post-v0.28.0-z): scenes 9, 10, 15 (sticker,
   infocard, miniphone) remain invisible in BOTH preview and export
   even after every export-side fix landed. Scene 14 (stamp) renders
   correctly. The four affected cards share the .ovr base CSS
   (opacity: 0 initial state) and each declares its own entrance
   keyframe ramping opacity to 1 with "forwards" fill, so on paper
   they should all behave identically — but the working stamp's
   keyframe is the only one that does.

   Static analysis (jsdom render + computed style + inlined-CSS
   inspection) found the four card declarations equivalent. Every
   keyframe definition is present in the inlined output. Source
   ordering is correct. No !important overrides. The cards
   genuinely should work — and yet the user sees three of them
   invisible.

   Without browser-side devtools data we can't pin the actual
   cause. v0.28.1 ships a defensive keyframe that runs as a
   SECOND animation on each .ovr-* element, with a 2-second
   delay (well past the entrance window which always completes
   before 1s) and a 100ms duration that ramps opacity to 1.

   Mechanics: the per-card entrance animation owns opacity AND
   transform during the entrance window (0.3s → ~1s). At 2s,
   ovr-safety-net starts. Per CSS animation spec, when two
   animations target the same property, the LATER one in the
   animation list wins. ovr-safety-net is declared LAST in each
   per-card animation list, so its opacity:1 wins from 2s
   onward. ovr-safety-net does NOT touch transform — leaving
   the entrance keyframe's settled transform in effect (e.g.
   stamp's translate(-50%, -50%) rotate(-3deg) scale(1)).

   When the entrance animation worked correctly, ovr-safety-net
   writes opacity:1 over an already-1 opacity → no visible
   change. When the entrance animation didn't work (the bug),
   ovr-safety-net forces opacity:1 → card becomes visible.

   Trade-off: cards that were intended to be opacity 0 past
   2s (none currently exist in the v28 anchored set) would be
   overridden. Audit confirms every .ovr-* keyframe today ends
   at opacity 1, so no card variant loses an intended fade-out. */
@keyframes ovr-safety-net {
  to { opacity: 1; }
}

/* v0.28.0b — card-specific keyframes. infocard's bars grow
   independently (5 staggered :nth-child rules); coinstack's coins
   drop sequentially (5 staggered :nth-child rules with a separate
   label-fade keyframe); scroll's stamp settles after the unfold
   completes. */

/* infocard bar growth */
@keyframes ic-grow { to { transform: scaleY(1); } }

/* coinstack coin physics */
@keyframes coin-drop {
  0% { transform: translateX(-50%) translateY(-180%); opacity: 0; }
  60% { opacity: 1; }
  100% { transform: translateX(-50%) translateY(0); opacity: 1; }
}
@keyframes coin-lab {
  to { opacity: 1; transform: translateX(-50%) translateY(-4px); }
}

/* scroll stamp settle */
@keyframes sc-stmp {
  0% { opacity: 0; transform: rotate(40deg) scale(2); }
  100% { opacity: 1; transform: rotate(8deg) scale(1); }
}

/* v0.28.0a — '.ovr' base selector.

   The shared positioning rule for every anchored overlay variant.
   Each card class ('.ovr-statbadge', '.ovr-sticker',
   '.ovr-stampimpr') is applied alongside '.ovr' on the same
   element; the variant class supplies the visual paint, this
   block supplies the position + initial opacity.

   'top' / 'left' reference '--hand-y' / '--hand-x' which the
   scene root provides via inline style. The 'translate(-50%, -50%)'
   centres the card on the anchor point; the entrance keyframe
   for each variant overrides 'transform' while preserving the
   centred translate so the card finishes at exactly the anchor
   coordinate. */
.ovr {
  position: absolute;
  top: var(--hand-y, 70%);
  left: var(--hand-x, 50%);
  transform: translate(-50%, -50%);
  z-index: 6;
  opacity: 0;
}

* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; height: 100%; background: #000; }
body { font-family: var(--font-body), system-ui, -apple-system, sans-serif; color: var(--ink); }

/* ── Stage: 9:16 viewport ─────────────────────────────────── */
.stage {
  position: relative;
  width: 100vw; height: 100vh;
  max-width: 56.25vh;       /* 9:16 of viewport height */
  max-height: 100vh;
  margin: 0 auto;
  overflow: hidden;
  background: #000;
  color: var(--ink);
}

/* The user's master video — anchored absolutely so scenes can stack
   on top. Player JS (bakePlayerScript) drives currentTime + paused. */
#master {
  position: absolute; inset: 0;
  width: 100%; height: 100%;
  object-fit: cover;
  object-position: 50% 50%;
  z-index: 0;
}

/* ── Scene layer ─────────────────────────────────────────── */
.scene {
  position: absolute; inset: 0;
  opacity: 0;
  pointer-events: none;
  /* v0.25.16 — Cross-fade trimmed from 180ms to 80ms.
     The 180ms value was overlapping the first 180ms of any
     scene-internal animation that started at delay 0
     (numbered-list row 0; pip-secondary-in's 100ms delay where
     the first 80ms was being eaten by the parent's fade-in;
     stamp-reveal at the scene start). The user saw staggered
     entrances as "half-faded": the staggered child animation
     was correctly progressing, but the parent .scene was still
     ramping its own opacity 0→1, so the composite read as
     translucent ghost rows.
     80ms is short enough that even the most delay-0 child
     animation only loses one cross-fade keyframe of perceived
     density, while still providing a soft cut between scenes.
     A pure step (0ms) was tempting but reads as harsh — the
     human eye registers any opacity change ≤~80ms as a
     "blink" rather than a hard cut. */
  transition: opacity 80ms ease;
  z-index: 1;
}
.scene.active {
  opacity: 1;
  pointer-events: auto;
}

/* v0.38-phase-3 — Fade-to-black overlay. Present in all pieces;
   controlled entirely by the player script via inline opacity
   transitions. Sits at z-index 50 (above scene layers at z-index 1,
   below the HUD/controls at z-index 100). The player sets
   #fade-overlay style.transition before animating. The inline style
   on the element in renderPieceHtml is the authoritative initial
   state; this CSS rule provides a fallback. */
#fade-overlay {
  position: absolute;
  inset: 0;
  background: #000;
  opacity: 0;
  pointer-events: none;
  z-index: 50;
}

/* v0.27.2 — Cross-fade extension for v27-format scenes.

   v0.25.16 trimmed the cross-fade to 80ms specifically because longer
   fades overlapped content animations (numbered-list row 0, pip-
   secondary-in, stamp-reveal). For v27 the spec wants a longer,
   directed transition: per visual-system-1.0.md Part 6, "the
   biggest perceptual upgrade in the entire spec — it's how reels
   stop feeling like 'card sequences' and start feeling like
   'directed video'."

   The trick is making it work without re-introducing the v0.25.16
   bug. Two things make it OK in v27 but not v26:
     (1) The v27 card redesigns delay their entrance more
         deliberately (pull-quote starts at 200ms, data-reveal rows
         at 200ms+i*80ms). A 400ms parent fade overlaps the first
         half of those delays — but the content animations are still
         INVISIBLE at that point (opacity:0 from the keyframe), so
         no "ghost row" effect.
     (2) The hero-emphasize beat (declared below) gives the eye
         something to track during the transition. The viewer's
         attention rides the fade rather than fighting it.

   Scoped to .scene[data-fv="v27"]. v26 scenes keep the 80ms cut. */
.scene[data-fv="v27"] {
  transition: opacity 400ms ease;
}

/* v0.31.0-q-preview-anim-phase1 — preview-side animation gate for pull-quote.

   The export pipeline freezes animations per-frame via
   forceAnimationStateAt's inline 'animation-delay: -<sceneElapsed>s;
   animation-play-state: paused'. Preview has no such gate: CSS
   animations on [data-anim-id] panes start at iframe load and run
   independently of whether the parent .scene is .active. For scene 1
   (active from t=0) this is fine. For scenes 2+, the animation
   completes entirely during the dormant opacity:0 window — by the
   time the scene activates, playState is "finished" and the content
   snaps to end-state with no entrance motion visible.

   Confirmed repro: piece pc_mp55tzab_dlvk49, scene 6 pull-quote at
   t=27s. Puppeteer trace: playState="finished", currentTime=800
   (animation finished 26+ seconds before the user could see it).

   The fix mirrors the sequence-composition precedent (baseStyles.ts
   ~line 1554 — animation-play-state: paused with .scene.active
   override). Scope is deliberately narrow: only pull-quote in this
   phase. Selectors target the two child elements pull-quote's CSS
   animates (.card-pull-text and .card-pull-attr). Pieces that don't
   use pull-quote are byte-identical to pre-phase1 (the selectors
   don't match). Pieces that use pull-quote IN SCENE 1 keep working:
   scene 1 has .active from t=0, the .scene.active rule wins from
   frame 0, animation runs immediately. Pieces that use pull-quote
   in scenes 2+: animation stays paused at currentTime=0 until
   activation, then runs from t=0 visibly.

   v27 composite case (specificity trap — verified by phase1 smoke):
   the .scene[data-fv="v27"] [data-anim-id="pull-quote"]
   .card-pull-text.is-hero rule in cssAnimationLibrary.ts declares
   the composite shorthand 'animation: card-pull-text-in ...,
   hero-emphasize ...'. CSS animation-play-state DOES apply across
   all animations in the shorthand list (CSS Animations Level 1
   §4.3), and that part is fine. The trap is that the 'animation:'
   SHORTHAND itself resets all eight animation sub-properties to
   their initial values — including animation-play-state, which
   resets to 'running'. And the v27 hero selector's specificity is
   (0, 5, 0) — higher than the base Phase 1 gate's (0, 3, 0) — so
   on a v27 hero pull-quote, the composite rule's implicit 'running'
   wins the cascade and the gate silently fails.

   Closing the trap: an explicit play-state declaration scoped to
   the v27 hero selector at the same specificity, marked
   !important so it wins regardless of source order with respect to
   the composite shorthand in cssAnimationLibrary.ts (which is
   appended after baseStyles in renderPieceHtml's HTML output —
   without !important, equal specificity would let the later
   shorthand reset win source-order). The !important here is
   defensive against the shorthand reset, not a general
   architectural choice; if Phase 3's v29-cascade rewrites the
   pull-quote per-card CSS away from 'animation:' shorthand toward
   longhand sub-properties, this !important becomes removable.

   When .active is added, the same specificity-trap inverts in our
   favor: the composite shorthand's implicit 'running' is what we
   want anyway, so the .scene.active override doesn't strictly need
   to fight the cascade. We declare it !important too for symmetry
   and to keep the two rules' behavior obviously paired.

   Phase 2 will extend this pattern to data-reveal and enumeration.
   Phase 3 will generalize via .scene[data-fv="v29"] cascade for the
   20 v29 cookbook cards. Both later phases keep this rule in place
   for v27/v28 reels that include pull-quote in scenes 2+. */
.scene [data-anim-id="pull-quote"] .card-pull-text,
.scene [data-anim-id="pull-quote"] .card-pull-attr {
  animation-play-state: paused;
}
.scene.active [data-anim-id="pull-quote"] .card-pull-text,
.scene.active [data-anim-id="pull-quote"] .card-pull-attr {
  animation-play-state: running;
}
/* v27 hero composite — !important to defeat the shorthand reset
   from cssAnimationLibrary.ts's higher-specificity rule. */
.scene[data-fv="v27"] [data-anim-id="pull-quote"] .card-pull-text.is-hero {
  animation-play-state: paused !important;
}
.scene.active[data-fv="v27"] [data-anim-id="pull-quote"] .card-pull-text.is-hero {
  animation-play-state: running !important;
}

/* v0.31.0-q-preview-anim-phase2 — extend preview gate to data-reveal
   and enumeration.

   Same mechanism as Phase 1 (see comment above), applied to the two
   v27+ cards that share pull-quote's animation pattern. Both have
   staggered entrance delays (data-reveal: 200ms + i*80ms;
   enumeration: i*120ms) and forwards fill, so the failure mode is
   identical: animation completes during dormant scene phase,
   content snaps to end-state on activation.

   data-reveal note: .card-data-row.is-hero carries a COMPOSITE
   animation (card-data-row-in + hero-emphasize). animation-play-state
   DOES apply jointly to both animations in an 'animation:' shorthand
   list (CSS Animations Level 1 §4.3) — that part works as the spec
   anticipates. The trap is the SAME specificity-shorthand-reset
   issue Phase 1 hit on v27 hero pull-quote: cssAnimationLibrary's
   [data-anim-id="data-reveal"] .card-data-row.is-hero rule has
   specificity (0,3,0) — one attribute (data-anim-id) + two classes
   (.card-data-row.is-hero). The Phase 2 base gate's selector
   .scene [data-anim-id="data-reveal"] .card-data-row also has
   specificity (0,3,0). Equal specificity → source order decides,
   and cssAnimationLibrary is appended AFTER baseStyles in the
   rendered HTML, so its 'animation:' shorthand wins. The shorthand
   resets all eight animation-* sub-properties to their initial
   values, including animation-play-state → 'running'. The hero row
   silently un-pauses.

   Empirically verified at Phase 2 implementation time via a probe
   harness: with the base gate alone, getComputedStyle on the hero
   row reported animation-play-state: "running, running" (one
   value per animation in the shorthand list, both running) instead
   of "paused, paused". The Phase 2 smoke's Scenario B catches this
   in CI going forward.

   Closing the trap: an explicit play-state declaration scoped to
   the is-hero selector at the same specificity, marked !important
   so it wins regardless of source order against the shorthand
   reset. The !important is doing one job — winning a single
   property against the shorthand reset on cssAnimationLibrary's
   higher-source-order rule — and is NOT a general architectural
   choice. If a future phase rewrites the data-reveal hero CSS away
   from 'animation:' shorthand toward longhand sub-properties (which
   would let animation-play-state participate in normal cascade),
   this !important becomes removable.

   This is a deviation from the Phase 2 prompt's "don't add a
   separate selector for .card-data-row.is-hero" guidance. The
   deviation is additive (no existing rule modified; no change to
   cssAnimationLibrary.ts), contained to baseStyles.ts, and is the
   same shape as Phase 1's v27-hero deviation for exactly the same
   underlying reason.

   enumeration note: no is-hero variant exists for .card-enum-row
   (enumeration has no hero-tier composite — every row carries the
   same single-animation declaration). No override needed.

   Scope is still per-card. Phase 3 will generalize via
   .scene[data-fv="v29"] cascade for the 20 v29 cookbook cards;
   these per-card rules remain in place for v27/v28 reels that
   include data-reveal or enumeration in scenes 2+. */
.scene [data-anim-id="data-reveal"] .card-data-row {
  animation-play-state: paused;
}
.scene.active [data-anim-id="data-reveal"] .card-data-row {
  animation-play-state: running;
}
/* data-reveal hero composite — !important to defeat the shorthand
   reset from cssAnimationLibrary.ts's equal-specificity
   .card-data-row.is-hero rule. See the comment above for the full
   rationale. */
.scene [data-anim-id="data-reveal"] .card-data-row.is-hero {
  animation-play-state: paused !important;
}
.scene.active [data-anim-id="data-reveal"] .card-data-row.is-hero {
  animation-play-state: running !important;
}
.scene [data-anim-id="enumeration"] .card-enum-row {
  animation-play-state: paused;
}
.scene.active [data-anim-id="enumeration"] .card-enum-row {
  animation-play-state: running;
}

/* v0.31.0-q-preview-anim-phase3 — generalised v29 cookbook cascade.

   Phases 1 and 2 shipped per-card preview-animation gates (pull-quote,
   data-reveal, enumeration) via the same .scene / .scene.active
   animation-play-state mechanism. Each per-card stanza targets one
   pair of class names and pauses just those elements until the parent
   .scene gains .active.

   Phase 3 generalises the mechanism to every v29 cookbook card via a
   single format-version-scoped cascade. The 20+ v29 cookbook cards
   each declare their own 'animation:' shorthands referencing v29
   motion verbs (v29-fadeUp, v29-slideUp, v29-stampSlam, v29-paperDrop,
   v29-peel, v29-strikeThrough, v29-draw, v29-barReveal, v29-shimmer).
   Writing per-card stanzas for all of them would be 69 animation
   declarations × 2 (paused + running) rule pairs — high noise, easy
   to miss when new cards land, brittle to future class renames.

   The descendant pattern below is the same shape as the
   .scene[data-comp="sequence"] precedent in baseStyles (which uses
   .pane, not class enumeration), and is the same shape Phase 4 will
   adopt for v27/v28 anchored overlays — just scoped to a different
   data-fv. Scope is deliberately narrow: only .scene[data-fv="v29"].
   v26/v27/v28 pieces don't match the selector and are byte-identical
   to pre-Phase-3.

   ── What this rule catches in v29 pieces ──

   • 69 animation declarations across 20+ cookbook cards — every
     animated descendant of a [data-anim-id] pane. Includes
     bigstat-takeover, stamp-verdict, bottom-panel-math,
     bottom-panel-bullets, sidebyside-numbers, sidebyside-proscons,
     solution-price, solution-date, chart-line, chart-bar,
     quote-self, quote-authority, bill-drop, doc-drop, zstack-picks,
     zstack-calendar, timeline-years, timeline-process, phone-app,
     phone-chat.

   • Non-opacity verbs: v29-draw (stroke-dashoffset for SVG charts)
     and v29-barReveal (clip-path for bar charts). Both 'forwards',
     both bugged today (entrance completes during the dormant
     opacity:0 window, content snaps to end-state on activation).
     animation-play-state is property-agnostic per CSS Animations
     Level 1 §4.3 — pausing works the same way regardless of what
     the animation is animating.

   • Composite is-hero animations where two animations share an
     element (e.g. card-data-row-in + hero-emphasize on a v29
     data-reveal hero row). The cascade's single declaration applies
     jointly to all animations in the shorthand list. No specificity
     trap of the kind that hit Phase 1's v27 hero pull-quote and
     Phase 2's data-reveal hero, because the v29 cascade's
     specificity (0, 3, 0 — .scene[data-fv="v29"] + [data-anim-id]
     + *) is at least as high as the highest cssAnimationLibrary
     selector that targets a v29 cookbook child, and the cascade
     sets animation-play-state as a standalone longhand declaration
     (not via the 'animation:' shorthand), so it isn't reset by
     same-or-lower-specificity shorthand rules.

   • Anchored cards used inside v29 pieces. .ovr-statbadge,
     .ovr-sticker, etc. render as DESCENDANTS of
     [data-anim-id="anchored_*"] panes (see cssAnimationLibrary.ts
     line 2732 onward). When such a card appears in a v29 piece's
     scene 2+, the cascade catches its ovr-drop / ovr-pop / ovr-stamp
     entrance and ovr-safety-net companion. Phase 4 still owns the
     same cards in v27/v28 pieces (different format-version scope)
     plus pip-secondary-in (declared on .pane.pane-secondary, not
     on [data-anim-id] descendants).

   ── What this rule INTENTIONALLY DOES NOT catch ──

   • Pseudo-elements (::before, ::after). Per CSS Animations Level 1,
     animation-play-state is not inherited and pseudos have
     independent animation contexts — a parent's animation-play-state
     does not propagate to ::after / ::before. The one infinite/looped
     animation in the cookbook (v29-shimmer on .sol-hero.price::after
     in solution-price) is a decorative continuous gold sweep that
     loops indefinitely by design. Not pausing it during dormancy is
     CORRECT: the user catches it mid-stride on scene activation,
     which is aesthetically valid (the sweep is part of the price
     hero's ambient motion, not a one-shot entrance). The Phase 3
     cascade naturally skips it because the descendant universal
     selector matches real DOM elements, not pseudos.

   • The .pane element itself (the wrapper carrying data-anim-id).
     The cascade selector is [data-anim-id] *, not [data-anim-id].
     The pane wrapper typically has no 'animation:' declaration of
     its own — animations live on children. Adding a paused state
     to the bare pane would be dead CSS at best, and could interact
     unexpectedly with the future pip-secondary-in gate that Phase 4
     will install on .pane.pane-secondary.

   • pip-secondary-in. Declared on .pane.pane-secondary, not on
     [data-anim-id] descendants. Phase 4 handles it separately.

   • v27/v28 cookbook-card uses. The v29 cascade scope means a
     theoretical v27 reel that consumes a cookbook card would not
     be gated by Phase 3. In practice no such reel ships — cookbook
     cards have minFormatVersion v29 — but the scope guarantees no
     accidental v27/v28 impact regardless. The Phase 1+2 per-card
     stanzas above remain in place for v27/v28 reels that use
     pull-quote, data-reveal, or enumeration in scenes 2+.

   ── Rationale for the descendant universal selector ──

   '[data-anim-id] *' is preferred over enumerating each card's
   leaf class names. Three reasons:

   1. Scale. 69 animation declarations across 20+ cards. Class
      enumeration would mean ~40 new selectors in baseStyles,
      and any future cookbook card addition would require a
      corresponding baseStyles edit. The cascade handles all
      current and future cards with one rule pair.

   2. Specificity-trap immunity. The cssAnimationLibrary rules
      for v29 cookbook children declare things like
      '[data-anim-id="bigstat-takeover"] .bst-stat' (specificity
      0, 2, 0). The cascade's (0, 3, 0) wins by specificity, so
      the gate stays applied regardless of source order. No
      !important needed.

   3. Sequence-composition precedent. baseStyles already uses the
      same pattern at .scene[data-comp="sequence"] (~line 1554)
      for pane-level animation gating. The v29 cascade is a
      natural extension of that pattern at the per-format-version
      scope.

   When .active is added, the second rule's same-specificity-but-
   later-source-order beats the first, and animation-play-state
   flips to running. The animation resumes from currentTime=0
   (the dormant phase left it paused at 0). */
.scene[data-fv="v29"] [data-anim-id] * {
  animation-play-state: paused;
}
.scene[data-fv="v29"].active [data-anim-id] * {
  animation-play-state: running;
}

/* v0.31.0-q-preview-anim-phase4 (Block A) — PIP entrance gate.

   The .scene[data-comp^="pip_"] > .pane.pane-secondary rule below
   (line ~1667, post-insert) declares
     animation: pip-secondary-in 0.45s cubic-bezier(0.2,1.4,0.4,1) 100ms both;
   fill-mode 'both' means the from-state (scale 0.35, opacity 0) is
   applied during the 100ms delay AND the to-state persists after
   completion. In preview today, the animation runs at iframe load
   and completes during dormancy — by the time the scene activates,
   the corner box is already at scale(1) with opacity 1. No entrance
   motion visible. Same pattern as Phases 1–3: pause until activation.
   With fill-mode 'both', the paused state shows the from-state — so
   the PIP is invisible (opacity 0, scale 0.35) during dormancy. On
   activation, the animation resumes from currentTime 0 and plays
   visibly.

   Scope is v27/v28/v29 only. v26 has been the byte-identical baseline
   since v0.26.x; v26 PIP entrances in scenes 2+ stay bugged in preview,
   which is the accepted trade-off for the byte-identical contract.

   The prefix ^="pip_" matches both pip_top_*, pip_bottom_*, pip_badge_*
   (badge variant introduced v0.27.1). Both share the same
   pip-secondary-in animation declaration; both get the same gate.

   ── News-variant specificity trap ──

   The pip-secondary-in-news override at line ~1730 (post-insert)
   declares
     .scene[data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"] {
       animation: pip-secondary-in-news … 100ms both;
     }
   That selector has specificity (0, 5, 0) — three classes
   (.scene, .pane, .pane-secondary) + two attributes ([data-comp^="pip_"],
   [data-pip-context="news"]). The base gate below has the same
   specificity (0, 5, 0) but appears EARLIER in source order. Per the
   CSS cascade, the news rule's 'animation:' shorthand expands to
   longhand declarations including 'animation-play-state: running'
   (initial value, set by the shorthand), and equal-specificity-later-
   source-order beats the gate's 'animation-play-state: paused'. Result:
   the gate fails for news PIPs in dormancy — verified empirically with
   a puppeteer probe during Phase 4 authoring.

   Same shape as Phase 1's v27-hero pull-quote and Phase 2's
   data-reveal-hero traps. Same fix: a news-targeted override stanza
   with !important, which wins the cascade regardless of specificity
   or source order. The override applies to v27/v28/v29 only (v26
   stays byte-identical for news PIPs too).

   The running-side !important is technically redundant — the base
   gate's .active selector (0, 6, 0) already beats the news rule
   (0, 5, 0) by specificity — but it matches Phase 1+2's paired-
   !important shape for greppable symmetry. */
.scene[data-fv="v27"][data-comp^="pip_"] > .pane.pane-secondary,
.scene[data-fv="v28"][data-comp^="pip_"] > .pane.pane-secondary,
.scene[data-fv="v29"][data-comp^="pip_"] > .pane.pane-secondary {
  animation-play-state: paused;
}
.scene[data-fv="v27"][data-comp^="pip_"].active > .pane.pane-secondary,
.scene[data-fv="v28"][data-comp^="pip_"].active > .pane.pane-secondary,
.scene[data-fv="v29"][data-comp^="pip_"].active > .pane.pane-secondary {
  animation-play-state: running;
}
.scene[data-fv="v27"][data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"],
.scene[data-fv="v28"][data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"],
.scene[data-fv="v29"][data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"] {
  animation-play-state: paused !important;
}
.scene[data-fv="v27"][data-comp^="pip_"].active > .pane.pane-secondary[data-pip-context="news"],
.scene[data-fv="v28"][data-comp^="pip_"].active > .pane.pane-secondary[data-pip-context="news"],
.scene[data-fv="v29"][data-comp^="pip_"].active > .pane.pane-secondary[data-pip-context="news"] {
  animation-play-state: running !important;
}

/* v0.31.0-q-preview-anim-phase4 (Block B) — v28 anchored card cascade.

   Mirrors Phase 3's v29 cascade pattern, scoped to v28 pieces.
   Catches the 8 anchored card variants (.ovr-statbadge, .ovr-sticker,
   .ovr-stampimpr, .ovr-infocard, .ovr-polaroid, .ovr-miniphone,
   .ovr-coinstack, .ovr-scroll) and their child elements (.ic-bar,
   .coin, .coin-label, .sc-stamp) when rendered inside
   [data-anim-id="anchored_*"] panes in v28 pieces.

   Why v28 only:
   - v26 doesn't have the anchored_overlay composition (introduced
     v0.28.0a).
   - v27 has anchored composition syntax declared but no v27 template
     ships an anchored card in production. Adding v27 here would be
     dead CSS today; if a future v27 reel ever ships an anchored card,
     extend the cascade then.
   - v29 is already covered by Phase 3's cascade.

   The .ovr base rule above (line ~841) declares 'opacity: 0' as the
   static initial state. With forwards fill on the entrance animations,
   pausing at currentTime 0 holds the card at the .ovr base's opacity 0
   (animation hasn't progressed past delay; no fill applied during the
   delay phase, base value wins). On activation, the animation runs
   from 0 and the keyframe drives opacity 0 → 1 visibly.

   Per-card stagger and companion animations:
   - ic-grow on .ovr-infocard .ic-bar:nth-child(N) (5 staggered)
   - coin-drop on .ovr-coinstack .coin:nth-child(N) (5 staggered)
   - coin-lab on .ovr-coinstack .coin-label
   - sc-stmp on .ovr-scroll .sc-stamp
   - ovr-safety-net (second animation on every .ovr-* host at 2s delay)
   …are all descendants of the [data-anim-id="anchored_*"] pane, so
   the base cascade catches them.

   ── nth-child stagger specificity trap ──

   '.ovr-infocard .ic-bar:nth-child(N)' and '.ovr-coinstack
   .coin:nth-child(N)' each have specificity (0, 3, 0) — two classes
   plus one pseudo-class (':nth-child' counts as a class for
   specificity). The base cascade below has matching specificity
   (.scene + [data-fv="v28"] + [data-anim-id] + * = (0, 3, 0); the
   universal '*' adds 0 to specificity). The cssAnimationLibrary's
   nth-child rules come LATER in source order (cssAnimationLibrary
   appends after baseStyles in the rendered HTML), so their
   'animation:' shorthand wins source order and resets
   animation-play-state to running. Verified empirically with a
   puppeteer probe during Phase 4 authoring: without the override,
   the infocard host paused correctly but its .ic-bar children
   reached 'finished' during dormancy.

   The stagger-override stanza below bumps the selector to
   (0, 5, 0) and adds !important, defeating the trap on both axes.
   Same fix shape as Phase 1's v27-hero / Phase 2's data-reveal-hero.

   The .ovr-coinstack .coin-label rule (animation: coin-lab) sits at
   specificity (0, 2, 0); the base cascade (0, 3, 0) beats it cleanly
   without an override. Same for '.ovr-scroll .sc-stamp' (sc-stmp) at
   (0, 2, 0). Probed both during Phase 4 authoring — paused correctly
   via the base cascade. */
.scene[data-fv="v28"] [data-anim-id] * {
  animation-play-state: paused;
}
.scene[data-fv="v28"].active [data-anim-id] * {
  animation-play-state: running;
}
.scene[data-fv="v28"] [data-anim-id] .ovr-infocard .ic-bar,
.scene[data-fv="v28"] [data-anim-id] .ovr-coinstack .coin {
  animation-play-state: paused !important;
}
.scene[data-fv="v28"].active [data-anim-id] .ovr-infocard .ic-bar,
.scene[data-fv="v28"].active [data-anim-id] .ovr-coinstack .coin {
  animation-play-state: running !important;
}

/* v0.27.2 — Hero emphasize keyframe — global declaration.

   Per visual-system-1.0.md Part 6 Act 2: the scene's hero element
   gets a slow 4% scale-up across the hold window. Apple-keynote
   move: invisible per-frame, but creates a "growing presence" the
   viewer feels but doesn't see.

   Cards opt INTO hero emphasis by:
     (1) Tagging their hero element with class .is-hero in render().
     (2) Declaring an animation: shorthand on that element that lists
         BOTH their existing entrance animation AND hero-emphasize:

         animation:
           card-data-row-in 400ms var(--ease-enter-glide) forwards,
           hero-emphasize var(--scene-emphasize-duration, 1500ms) ease-out 300ms forwards;

   Why this pattern instead of a generic .scene[data-fv="v27"] .is-hero
   rule: a generic CSS rule that sets 'animation: hero-emphasize ...'
   would CLOBBER each card's existing entrance animation (CSS
   animation: shorthand replaces, not adds). The opt-in pattern lets
   each card combine its own entrance with hero-emphasize via the
   multi-value shorthand — both animations run, one ramps opacity,
   one ramps scale.

   The animation duration uses --scene-emphasize-duration, set inline
   per-scene by the renderer as max(800ms, scene.durationSec*1000 -
   700ms). The 300ms delay matches the spec's "Act 2 starts after Act
   1 enter completes." Forwards fill so the scaled state holds until
   the scene-level cross-fade takes over. */
@keyframes hero-emphasize {
  from { transform: scale(1); }
  to   { transform: scale(1.04); }
}

/* ── Pane: a single content cell within a scene ──────────── */
.pane {
  position: relative;
  width: 100%; height: 100%;
  overflow: hidden;
  background: #000;
  /* v0.25.4 — establish a containment context so CSS animations
     scoped to [data-anim-id="..."] can size their content with
     'cqw' units (1cqw = 1% of pane width). Solo panes resolve
     1cqw to 10.8px (1080-wide frame); PIP corner panes resolve
     1cqw to ~3.5px (32% of frame). The animation library uses
     clamp(min, Xcqw, max) so the same animation reads at full
     size in solo + scales down to fit in PIP without overflowing.
     'inline-size' (vs 'size') keeps the pane's height computation
     unchanged — only the inline dimension establishes the query
     context, which is the only one we read. */
  container-type: inline-size;
}
/* v0.25.26 — Bug #3 (solo+master_video black screen).
   The renderer emits a literally-empty pane interior for the
   solo+master_video case (see compositionRenderer.ts → the
   v0.25.16 short-circuit). The page-level <video id="master">
   sits at z-index 0 inside .stage and is supposed to show
   through. Pre-v0.25.26 the .pane wrapper still had
   background: #000 from the rule above, opaquely covering the
   master. Result: solid black where the master should have
   been. The :empty selector matches '<div></div>' literally —
   whitespace-only content does NOT match — and the renderer
   returns "" exactly, so this rule fires only for the
   intended case. */
.pane:empty { background: transparent; }
/* v0.25.26 — Bug #4 (PIP/split + master_video pane goes black
   when the clone hasn't decoded its first frame yet).
   When the renderer emits a <video class="pane-media"> clone
   of the master inside a non-solo pane (PIP primary, split
   primary, etc.), that clone covers the .pane background once
   it starts decoding. But there's a transient window before
   first-frame decode where the pane renders with no visible
   content, and the .pane's #000 background covers the
   page-level master that would otherwise be visible at z-index
   0. wrapPane now emits data-pane-bg="show-through" on master
   clone wrappers (see compositionRenderer.ts) — defense-in-depth
   so master visibility doesn't depend on autoplay timing or
   first-frame decode latency. */
.pane[data-pane-bg="show-through"] { background: transparent; }
/* v0.26.1 — Bug #1. PIP css_animation panes need the SAME transparency
   treatment as master_video panes, but for a different reason. v0.25.27
   shipped wrapper-transparency rules ('.scene[data-comp^="pip_"]
   [data-anim-id="X"] .anim-X { background: transparent }') so master
   video could show through the gaps in receipt / chip / problem-solution
   layouts where the in-pane content has its own per-element fills. The
   wrappers became transparent — but the .pane element BEHIND those
   wrappers kept the default '#000' from the rule above, opaquely
   covering master at z-index:0 and producing the 'tiny card floating
   in a black corner box' regression you saw on bill-card.

   This rule completes that fix. In PIP scenes only, secondary panes
   that carry a CSS animation get a transparent .pane bg, so master
   video is what shows through the wrapper-transparency gaps — not
   black. Tertiary slot is included for split-thirds-via-PIP edge
   cases that don't currently exist but might arrive in Phase 4.

   Scope is deliberately narrow: only PIP, only secondary/tertiary
   slots (the corner cards), only when there's a CSS animation. Other
   compositions (split, sequence, overlay) don't have a 'master visible
   through' contract — split tiles cover master geometrically, sequence
   alternates scenes, overlay multiplies — so the .pane '#000' default
   stays correct for them. Solo css_animation panes also keep '#000'
   because they cover the full frame intentionally. */
.scene[data-comp^="pip_"] > .pane.pane-secondary[data-anim-id],
.scene[data-comp^="pip_"] > .pane.pane-tertiary[data-anim-id] {
  background: transparent;
}
.pane-media {
  display: block;
  width: 100%; height: 100%;
  object-fit: cover;
  object-position: 50% 50%;
}
.pane-empty { background: var(--paper); }

/* ── Composition grids ───────────────────────────────────── */
/* solo: one full-bleed pane. */
.scene[data-comp="solo"] { display: block; }
.scene[data-comp="solo"] > .pane { width: 100%; height: 100%; }

/* split_horizontal: stacked top/bottom 50/50. */
.scene[data-comp="split_horizontal"] {
  display: grid;
  grid-template-rows: 1fr 1fr;
  grid-template-columns: 1fr;
}

/* split_vertical: side-by-side 50/50. */
.scene[data-comp="split_vertical"] {
  display: grid;
  grid-template-columns: 1fr 1fr;
  grid-template-rows: 1fr;
}

/* split_thirds: three stacked rows; 50/25/25 fallback when tertiary
   collapses to "none" handled inline by the renderer (it sets
   data-thirds-fallback="true" and flips template-rows). */
.scene[data-comp="split_thirds"] {
  display: grid;
  grid-template-rows: 1fr 1fr 1fr;
  grid-template-columns: 1fr;
}
.scene[data-comp="split_thirds"][data-thirds-fallback="true"] {
  grid-template-rows: 1fr 1fr;
}

/* v0.25.28 — Inter-pane borders for split compositions (Phase 4 #4).
   Three split layouts (split_horizontal, split_vertical,
   split_thirds) stack adjacent panes with no visual separator. When
   the panes carry images or videos with radically different luminance
   edges (a bright diamond shot above a dark workshop tweezers shot,
   for example), the boundary between them reads as an accidental
   "seam" — the eye expects either a continuous image or an
   intentional border, and the abrupt luminance jump with no
   demarcation reads as visual noise.

   The fix: a thin gold accent rule between adjacent panes. Targeted
   at every pane EXCEPT the last in document order via :not(:last-child),
   so the rule sits on the boundary without doubling up at the edges
   or floating past the final pane. clamp() sizing keeps the rule
   proportional — 2px at solo scale, scaling down for embedded usage
   if these compositions ever appear nested.

   var(--accent) maps to the theme's gold (or whatever the active
   theme's accent token resolves to), so the borders feel intentional
   and brand-consistent rather than arbitrary lines. The 2px floor
   guarantees visibility even when the cqw curve resolves below 1px
   on very small previews.

   For split_thirds in fallback mode (tertiary === "none", layout
   collapses to two rows), the same :not(:last-child) targeting
   gracefully drops the would-have-been-third border because the
   tertiary pane simply isn't in the DOM.

   Border DIRECTION is composition-specific: horizontal splits get
   border-bottom (rules between the rows), vertical splits get
   border-right (rules between the columns). split_thirds is rows-
   only by construction and gets border-bottom. */
.scene[data-comp="split_horizontal"] > .pane:not(:last-child),
.scene[data-comp="split_thirds"]     > .pane:not(:last-child) {
  border-bottom: clamp(2px, 0.2cqw, 3px) solid var(--accent, #c9a23b);
}
.scene[data-comp="split_vertical"] > .pane:not(:last-child) {
  border-right: clamp(2px, 0.2cqw, 3px) solid var(--accent, #c9a23b);
}

/* PIP modes: primary fills frame; secondary is a rounded-rectangle
   PIP positioned in the named corner with 24px margin.

   v0.23 (Phase 11) — Bug 3 fix. The original treatment was a 35%-wide
   circle (border-radius: 50%; aspect-ratio: 1/1). That worked for
   square-centered subjects (talking-head selfies, square product
   shots) but cropped context out of 9:16 generated images where the
   subject sits middle-bottom of the frame — the circle chopped off
   roughly the top quarter and bottom quarter of the source image.

   Default is now a 32%-wide rounded rectangle with a 9:12 (≈3:4)
   portrait aspect ratio — slightly less visually dominant (32% vs
   35%) and narrower than tall, which keeps a subject's full body /
   composition readable without a hard crop. The opt-in circle
   variant below is preserved for the cases where a circle is
   actually right (talking-head selfies, headshot-style PIPs). */
.scene[data-comp="pip_top_left"],
.scene[data-comp="pip_top_right"],
.scene[data-comp="pip_bottom_left"],
.scene[data-comp="pip_bottom_right"] {
  position: absolute; inset: 0;
}
.scene[data-comp^="pip_"] > .pane.pane-primary {
  position: absolute; inset: 0; width: 100%; height: 100%;
}
.scene[data-comp^="pip_"] > .pane.pane-secondary {
  position: absolute;
  /* CRITICAL: height: auto overrides the base '.pane { height: 100% }' rule.
     Per CSS spec, when both width and height are non-auto, 'aspect-ratio' is
     ignored. Without this override, the secondary pane ended up 32% wide ×
     100% tall — a side strip — instead of the intended portrait corner box.
     This was the visible bug in scene 2 (empty placeholder strip) and
     scene 10 (full-height stock image strip) of the first end-to-end reel.
     The Phase 11 changelog claimed this geometry shipped; the CSS just had
     a missing override that defeated it.

     v0.26.2 — PIP redesign: kill the chrome, fill the box.
     Pre-v0.26.2 the PIP corner was a "framed photo" treatment inherited
     from when PIP held images: 32% wide, 12px radius, 4px bone border,
     ~16-28px inner padding. For text-driven cards (numbered-list, bill-
     card, comparison-chips, solution-card) that frame is just chrome
     competing with the content. The bone border was the loudest piece —
     it framed every PIP card as "look at this object" rather than
     letting it flow into the reel as an ambient overlay.

     Five changes to land the new model:
       (1) Box wider: 32% → 40%. Text needs more horizontal room than
           a head-shot image did. Corresponding height growth via
           aspect-ratio drop (9/12 → 9/11) keeps the box from going
           too tall.
       (2) Radius down: 12px → 8px. 12px reads as "framed photo,"
           8px as "soft edge." Still recognisably a card; not a slab.
       (3) Border: 4px bone → 0. Removed entirely. The box-shadow
           below carries the "this is a separate object" signal alone.
       (4) Shadow deepened: 0/6/18 @ 0.45 → 0/8/24 @ 0.55. Compensates
           for the missing border, keeps the corner readable against
           a busy master video. Same direction (downward), just more
           air around the box.
       (5) Padding: clamp(8, 1.5cqw, 28) → 0. Pre-v0.26.2 the inner
           pad existed so content didn't crowd the rounded border.
           With no border, the padding is wasted space — content moves
           to the per-card PIP rules in cssAnimationLibrary which now
           own their own (single-layer) padding instead of double-
           padding inside a frame. */
  width: 40%; height: auto; aspect-ratio: 9 / 11;
  border-radius: 8px;
  border: 0;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
  overflow: hidden;
  padding: 0;
}

/* v0.23 — opt-in circle variant for square-centered assets like
   talking-head selfies. The composition planner can suggest this via
   a future pipShape: "circle" field on VisualSource; today the CSS
   hook is here for manual user override / future planner use. The
   PIP-circle dimensions match the pre-v0.23 defaults (35% wide,
   square aspect) so opting in restores the original look exactly. */
.scene[data-comp^="pip_"] > .pane.pane-secondary[data-pip-shape="circle"] {
  width: 30%; height: auto; aspect-ratio: 1 / 1;
  border-radius: 50%;
}
.scene[data-comp="pip_top_left"]    > .pane.pane-secondary { top: 24px; left: 24px; }
.scene[data-comp="pip_top_right"]   > .pane.pane-secondary { top: 24px; right: 24px; }
.scene[data-comp="pip_bottom_left"] > .pane.pane-secondary { bottom: 24px; left: 24px; }
.scene[data-comp="pip_bottom_right"]> .pane.pane-secondary { bottom: 24px; right: 24px; }

/* v0.25.2 — PIP secondary entrance animation. The corner box scales
   and fades in from its anchored corner, so the PIP appears to "grow
   out of" the corner it's pinned to. Without this, Phase 11's static
   rectangle rendered correctly but felt like a flat overlay rather
   than an intentional production element. The 100ms delay lets the
   primary pane (talking head) establish first; the 0.45s duration
   matches the existing animation library cadence (0.5–0.6s on
   stamp-pop / lbox-in). 'both' fill mode means the start state is
   in effect during the delay, so users don't see a pre-animation
   flash. transform-origin is set per-corner so the scale-in feels
   anchored to the right side of the frame.

   Phase 9 ('forceAnimationStateAt') reads animation-delay via
   getComputedStyle and is composition-agnostic — the export pipeline
   freezes this animation correctly without further changes. */
.scene[data-comp^="pip_"] > .pane.pane-secondary {
  animation: pip-secondary-in 0.45s cubic-bezier(0.2, 1.4, 0.4, 1) 100ms both;
}
.scene[data-comp="pip_top_left"]    > .pane.pane-secondary { transform-origin: top left; }
.scene[data-comp="pip_top_right"]   > .pane.pane-secondary { transform-origin: top right; }
.scene[data-comp="pip_bottom_left"] > .pane.pane-secondary { transform-origin: bottom left; }
.scene[data-comp="pip_bottom_right"]> .pane.pane-secondary { transform-origin: bottom right; }
@keyframes pip-secondary-in {
  from { transform: scale(0.35); opacity: 0; }
  to   { transform: scale(1);    opacity: 1; }
}

/* ════════════════════════════════════════════════════════════════
   v0.31.0m — Cookbook P03 PIP Speaker contextual variants.

   Three optional visual treatments on the corner thumbnail of a
   PIP composition. Driven by 'data-pip-context' on the
   .pane-secondary wrapper (emitted by the renderer when the
   VisualSource carries 'pipContext: "news" | "festival" |
   "lifestyle"' AND the parent composition is 'pip_*'). When the
   attribute is absent (the default — used by the pre-0m
   pip_master_assetimage template), none of these rules fire and
   the pane renders with the neutral v0.26.2 chrome — backward
   compatible with every v0.29.0q–v0.31.0l piece.

   Why three:
     - News      → archived-photo / newspaper-clipping feel. Use
                   when the corner image is a news context
                   (article snapshot, anchor headshot, archive).
     - Festival  → festive-photo / celebration-moment feel. Use
                   when the corner image is festival context
                   (deity, decoration, muhurat close-up).
     - Lifestyle → clean modern-photo / product feel. Use when
                   the corner image is product / model / studio.

   The treatments compose with everything else on the secondary
   pane (the existing data-pip-shape="circle" rule above, the
   per-corner positioning rules, the scene mood). They do NOT
   override the master video — the speaker is unchanged.

   Self-contained: no external assets. The news grain is built
   from repeating-linear-gradient layers; the festival corner
   accents are clip-path triangles on ::before/::after. Every
   variant renders identically across the export-target browser
   set without an asset registry, preserving the self-contained-
   renderer guarantee from prior cookbook phases.

   Animation interaction: the v0.25.2 pip-secondary-in entrance
   keyframes end at 'transform: scale(1)'. With fill-mode: both,
   the element persists at that end-state after the animation
   completes, which would OVERRIDE any static 'transform' we
   declare here (e.g. the news rotation). For the news variant we
   therefore override 'animation-name' to a context-specific
   keyframe (pip-secondary-in-news) whose end state is
   'transform: scale(1) rotate(-1.5deg)' — so the slight
   newspaper-clipping rotation is visible BOTH during the
   entrance AND after it settles. Festival and lifestyle don't
   rotate, so they keep the base keyframe untouched.
   ════════════════════════════════════════════════════════════════ */

/* News variant. Sepia desaturation, CSS grain overlay, hard ink
   border, slight rotation. Reads as "newspaper clipping" or
   "archived photo." */
.scene[data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"] {
  border: 0.4cqw solid #1a1410;
  border-radius: 2px;
  box-shadow:
    0 8px 24px rgba(0, 0, 0, 0.55),
    inset 0 0 0 1px rgba(255, 240, 200, 0.05);
  transform: rotate(-1.5deg);
  filter: sepia(0.65) saturate(0.7) contrast(1.05);
  /* Override the base pip-secondary-in keyframe so the post-
     animation resting state retains the rotation. Same duration /
     easing / delay / fill-mode as the base rule above. */
  animation: pip-secondary-in-news 0.45s cubic-bezier(0.2, 1.4, 0.4, 1) 100ms both;
}
@keyframes pip-secondary-in-news {
  from { transform: scale(0.35) rotate(-1.5deg); opacity: 0; }
  to   { transform: scale(1)    rotate(-1.5deg); opacity: 1; }
}
/* News grain overlay. Two crossed repeating-linear-gradient
   layers at 1px frequency produce a coarse noise texture
   without an external image. mix-blend-mode: multiply lets the
   layer darken the sepia underneath without flooding the
   whole pane with a uniform tint. Fidelity is below film-grain
   quality but the "newspaper clipping" read comes from the
   composition of sepia + grain + ink border + rotation, not
   from any single layer being photo-real. */
.scene[data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"]::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    repeating-linear-gradient(
      0deg,
      transparent 0px,
      transparent 1px,
      rgba(0, 0, 0, 0.04) 1px,
      rgba(0, 0, 0, 0.04) 2px
    ),
    repeating-linear-gradient(
      90deg,
      transparent 0px,
      transparent 1px,
      rgba(0, 0, 0, 0.03) 1px,
      rgba(0, 0, 0, 0.03) 2px
    );
  mix-blend-mode: multiply;
  opacity: 0.6;
  z-index: 1;
}

/* Festival variant. Warm saturation, gold decorative border
   with clip-path corner accents, subtle inner glow. Reads as
   "festive photo" / "celebration moment." */
.scene[data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="festival"] {
  border: 0.45cqw solid var(--gold-glow);
  border-radius: 4px;
  box-shadow:
    0 8px 24px rgba(0, 0, 0, 0.55),
    0 0 2cqw rgba(212, 175, 55, 0.3),
    inset 0 0 0 0.15cqw rgba(255, 240, 200, 0.2);
  filter: saturate(1.15) brightness(1.05);
}
/* Festival corner accents — small gold triangles in the top-
   left and bottom-right corners. Drawn via clip-path polygon
   on square ::before/::after pseudos that overhang the pane's
   border slightly (the negative top/left offsets). z-index 2
   sits above the corner pane's content (and above the news
   grain which is z-index 1, though festival and news never
   share an attribute). */
.scene[data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="festival"]::before,
.scene[data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="festival"]::after {
  content: "";
  position: absolute;
  width: 1.5cqw;
  height: 1.5cqw;
  background: var(--gold-glow);
  pointer-events: none;
  z-index: 2;
}
.scene[data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="festival"]::before {
  top: -0.15cqw;
  left: -0.15cqw;
  clip-path: polygon(0 0, 100% 0, 0 100%);
}
.scene[data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="festival"]::after {
  bottom: -0.15cqw;
  right: -0.15cqw;
  clip-path: polygon(100% 100%, 100% 0, 0 100%);
}

/* Lifestyle variant. Clean bone border, soft drop shadow, no
   rotation, no filter shift. The cookbook's "neutral premium"
   treatment — the most restrained of the three variants. Reads
   as "modern photo" / "product close-up." Distinct from the
   neutral default (no data-pip-context attribute) by virtue of
   the thinner border + softer larger shadow — the default
   v0.26.2 chrome uses no border + a 0/8/24 shadow; lifestyle
   uses a 0.2cqw bone border + a 0/12/40 deeper-throw shadow. */
.scene[data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="lifestyle"] {
  border: 0.2cqw solid var(--bone);
  border-radius: 8px;
  box-shadow:
    0 12px 40px rgba(0, 0, 0, 0.45),
    0 0 0 0.05cqw rgba(255, 255, 255, 0.1);
}

/* ════════════════════════════════════════════════════════════════
   v0.27.1 — pip_badge_*: small-text BADGE in the corner, distinct
   from pip_*.

   Where pip_* is a 40%-wide framed corner box for image content
   (B-roll close-up, talking-head selfie), pip_badge_* is a ~22%-
   wide flat badge for short text — price ticker, hallmark glyph,
   certification mark, "LIVE" indicator. The geometry suits text
   that doesn't need a card; jamming a 40%-wide card into a corner
   for a 4-character price was the v0.26 PIP-text problem.

   Geometry:
     - 22% width, auto height (intrinsic to content), 9:5 max aspect
     - 28px frame margin (slightly tighter than pip_*'s 24px because
       the badge is smaller and an equal margin would feel cramped)
     - No card chrome, no shadow — the badge fills its own paint via
       its inner card CSS (or a stamp-reveal animation)
     - Master video shows through behind the badge content via the
       transparent pane background

   The pip_badge_* family carries no scale-in entrance keyframe —
   stamp-reveal's own pop is loud enough; a parent scale animation
   would compound. */
.scene[data-comp="pip_badge_top_left"],
.scene[data-comp="pip_badge_top_right"],
.scene[data-comp="pip_badge_bottom_left"],
.scene[data-comp="pip_badge_bottom_right"] {
  position: absolute; inset: 0;
}
.scene[data-comp^="pip_badge_"] > .pane.pane-primary {
  position: absolute; inset: 0; width: 100%; height: 100%;
}
.scene[data-comp^="pip_badge_"] > .pane.pane-secondary {
  position: absolute;
  width: 22%; height: auto; aspect-ratio: 9 / 5;
  border-radius: 0;          /* flat — no card chrome */
  border: 0;
  box-shadow: 0;             /* badge isn't a "card lifted off the page" */
  overflow: hidden;
  padding: 0;
  background: transparent;   /* master video shows through unless the
                                badge content paints its own surface */
  /* Container query context for cqw-based type sizing inside the
     badge (matches the .pane base rule via inheritance). */
}
.scene[data-comp="pip_badge_top_left"]     > .pane.pane-secondary { top: 28px; left: 28px; }
.scene[data-comp="pip_badge_top_right"]    > .pane.pane-secondary { top: 28px; right: 28px; }
.scene[data-comp="pip_badge_bottom_left"]  > .pane.pane-secondary { bottom: 28px; left: 28px; }
.scene[data-comp="pip_badge_bottom_right"] > .pane.pane-secondary { bottom: 28px; right: 28px; }
/* Background defence-in-depth: when the secondary pane wraps a
   css_animation (e.g. stamp-reveal carrying the badge text), the
   pane bg STAYS transparent so master shows through any gaps the
   animation leaves. Mirrors the pip_* + data-anim-id rule above. */
.scene[data-comp^="pip_badge_"] > .pane.pane-secondary[data-anim-id] {
  background: transparent;
}

/* ════════════════════════════════════════════════════════════════
   v0.27.1 — lower_third: primary fills upper 75%, secondary is a
   caption strip in the lower 25% painted with mood tokens.

   This composition replaces the responsibility that caption-card-bg
   and letterbox-text-bg used to fill (those cards stay in the
   registry for v26 backwards compat — see cssAnimationLibrary.ts —
   but v27 pieces should use this composition instead).

   Geometry:
     - Upper 75% holds the primary (typically master_video). The
       master clone's object-position biases to 50% 30% so the
       talking-head face lands in the visible region rather than
       getting cropped at the eyebrows.
     - Lower 25% is the strip: --mood-surface bg, --mood-text fg,
       no chrome. Caption text comes from the React caption overlay
       (out of scope for this CSS), or from a small css_animation
       in the secondary slot if the planner wants a stamped CTA
       inside the strip (e.g. stamp-reveal "CALL NOW" as a closing
       beat).

   The strip's background uses the mood-surface variable so a v27
   piece in 'darkroom' mood (when moods land) renders the strip as
   ink-on-bone-text. v0.27.1 ships with the editorial-mood default
   (bone strip + ink text) which matches the v0.26 caption-card-bg
   visual closely enough that the migration feels like a refinement
   rather than a rebuild. */
.scene[data-comp="lower_third"] {
  display: grid;
  grid-template-rows: 75% 25%;
  grid-template-columns: 1fr;
}
.scene[data-comp="lower_third"] > .pane.pane-primary {
  position: relative;
  overflow: hidden;
}
.scene[data-comp="lower_third"] > .pane.pane-primary > video.pane-media {
  object-position: 50% 30%;
}
.scene[data-comp="lower_third"] > .pane.pane-secondary {
  background: var(--mood-surface, var(--bone, #f4ede4));
  color: var(--mood-text, var(--ink, #111));
  position: relative;
  overflow: hidden;
  /* No top border — the master/strip boundary reads as an
     intentional editorial cut by virtue of the colour change.
     A border would compete with the strip's clean typography. */
}
/* Empty lower_third secondary stays transparent? No — keep the strip
   visible even when empty so the React caption overlay lands on the
   intended surface. The .pane:empty rule (v0.25.26) does NOT match
   here because pane-empty wrappers are emitted with a div child. */
.scene[data-comp="lower_third"] > .pane.pane-secondary.pane-empty {
  background: var(--mood-surface, var(--bone, #f4ede4));
}

/* Smart default: master-video clones in compositions that crop the source
   to a less-than-9:16 aspect (split_horizontal panes, every split_thirds
   row) bias 'object-position' upward so the talking-head face stays in
   frame. With the default 'object-position: 50% 50%', a 9:16 selfie shown
   in a 9:8 top pane gets ~25% cropped from the top — which is exactly the
   forehead/hair region in a typical selfie composition. Biasing to 25%
   keeps the upper third of the source visible.

   Targeted at 'video.pane-media' (the master-video clones) only — image
   panes already get explicit 'object-position' via the 'fitFocus' field
   on VisualSource and shouldn't be overridden here. Master video has no
   per-scene fit control today; this CSS is the working default. Users
   who want a different bias can override per-scene via inline style or
   a future Scene-level 'masterFitFocus' field. */
.scene[data-comp="split_horizontal"] > .pane > video.pane-media,
.scene[data-comp="split_thirds"]     > .pane > video.pane-media {
  object-position: 50% 25%;
}

/* overlay: secondary layered on primary at reduced opacity.
   v0.25.3 — multiply blend on css_animation secondaries (data-anim-id
   present) is now scoped here instead of being inlined by wrapPane on
   every css_animation pane. The original Phase 1 use case
   (caption-card-bg tinting the master video) lives at this scope and
   continues to work; PIP / split / sequence corner boxes no longer
   collapse to solid black under the inherited multiply. */
.scene[data-comp="overlay"] { position: absolute; inset: 0; }
.scene[data-comp="overlay"] > .pane.pane-primary {
  position: absolute; inset: 0;
}
.scene[data-comp="overlay"] > .pane.pane-secondary {
  position: absolute; inset: 0;
  opacity: 0.5;
  pointer-events: none;
}
.scene[data-comp="overlay"] > .pane.pane-secondary[data-anim-id] {
  mix-blend-mode: multiply;
}
.scene[data-comp="overlay"]::after {
  content: ""; position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(ellipse at center,
    transparent 50%, rgba(0,0,0,0.35) 100%);
}

/* sequence: both panes stacked absolute; visibility cycled by the
   per-scene @keyframes the renderer emits inline. */
.scene[data-comp="sequence"] {
  position: absolute; inset: 0;
}
.scene[data-comp="sequence"] > .pane {
  position: absolute; inset: 0;
}
.scene[data-comp="sequence"] > .pane.pane-primary {
  animation-name: seq-first-half;
  animation-duration: var(--scene-dur, 5s);
  animation-fill-mode: forwards;
  animation-iteration-count: 1;
  animation-play-state: paused;
}
.scene[data-comp="sequence"] > .pane.pane-secondary {
  opacity: 0;
  animation-name: seq-second-half;
  animation-duration: var(--scene-dur, 5s);
  animation-fill-mode: forwards;
  animation-iteration-count: 1;
  animation-play-state: paused;
}
.scene.active[data-comp="sequence"] > .pane {
  animation-play-state: running;
}
/* v0.25.29 — Sequence midpoint boundary slack (Phase 4 #3).
   Pre-v0.25.29 the boundary stops were 49.99% / 50% — a hard
   1-frame cutover at the exact midpoint. In real exports the
   forceAnimationStateAt freeze can land on a frame that resolves
   the keyframe interpolation just past 50% due to accumulated
   timing drift (await waitOneFrame, scene-elapsed cursor math),
   making the second-half state activate one frame too early. At
   30fps a single frame is 33ms; at a 2-second scene that's the
   midpoint that flips primary→secondary visibility. The user's
   scene 11 (sequence × master → stock_video, 2.13s) showed only
   the secondary stock at full opacity at t=29.5s (scene-elapsed
   ~0.98s, BEFORE the midpoint at 1.065s).

   The fix: slide the boundary stops past 50% to 51% / 51.01%. The
   1% slack absorbs sub-frame timing jitter — at the 5s sequence
   cell the slack is 50ms (1.5 frames @ 30fps), at 2s it's 20ms
   (0.6 frames). Visually invisible to viewers (the boundary is
   already a hard cut, no fade in either direction); semantically
   the same crossover behaviour with one frame less ambiguity at
   the boundary. Primary remains dominant for the first ~51% of
   the scene; secondary takes over by ~51.01%.

   The forceAnimationStateAt smoke test at t=2.5s of a 5s scene
   (exact midpoint) verifies the math; v0.25.29 adds three new
   cases that pin the boundary semantics: at the new boundary
   (51% of duration), the keyframe stop logic resolves to primary
   still dominant. */
@keyframes seq-first-half {
  0%, 51%   { opacity: 1; }
  51.01%, 100% { opacity: 0; }
}
@keyframes seq-second-half {
  0%, 51%   { opacity: 0; }
  51.01%, 100% { opacity: 1; }
}

/* ── Ken Burns ───────────────────────────────────────────── */
.pane-kenburns {
  width: 100%; height: 100%;
  animation: ken-burns 8s ease-in-out infinite alternate;
}
@keyframes ken-burns {
  0%   { transform: scale(1.0) translate(0, 0); }
  100% { transform: scale(1.12) translate(-1.5%, -1.5%); }
}

/* ── HUD: progress dots + scene counter + timer + controls ─ */
.hud {
  position: absolute; left: 0; right: 0; top: 0;
  padding: 14px 16px;
  display: flex; align-items: center; gap: 10px;
  z-index: 10;
  pointer-events: none;
  font-family: var(--font-mono), ui-monospace, monospace;
  color: var(--bone);
  text-shadow: 0 1px 2px rgba(0,0,0,0.6);
}
.progress-dots { display: flex; gap: 4px; flex: 1; }
.progress-dots .dot {
  flex: 1; height: 3px; background: rgba(255,255,255,0.3); position: relative;
}
.progress-dots .dot::after {
  content: ""; position: absolute; inset: 0;
  width: var(--fill, 0%); background: var(--bone);
  transition: width 80ms linear;
}
.progress-dots .dot.completed::after { width: 100%; }
.scene-counter, #timer {
  font-size: 11px; letter-spacing: 0.18em; opacity: 0.85;
}

.controls {
  position: absolute; bottom: 14px; left: 0; right: 0;
  display: flex; justify-content: center; gap: 14px;
  z-index: 10;
  pointer-events: auto;
}
.controls button {
  background: rgba(0,0,0,0.45); color: var(--bone); border: 0;
  padding: 8px 14px; font-family: var(--font-mono), monospace;
  font-size: 11px; letter-spacing: 0.18em; text-transform: uppercase;
  cursor: pointer; backdrop-filter: blur(6px);
}
.controls button:hover { background: rgba(0,0,0,0.65); }
#progressFill { display: none; } /* Reserved for player wiring; HUD dots are the visible UI. */
</style>
`.trim();
}
