// v0.27.6a — Scene templates module.
//
// Five named planner-only presets (Decision 1 = B). Each is a pure
// function from TemplateInputs to a partial Scene shape: composition,
// primary, optional secondary, scene-level mood, captionPosition.
// The renderer never sees a "template name" anywhere; templates
// expand to standard Scene fields BEFORE the plan reaches the
// renderer.
//
// Mood is the declarative knob — a hero_statement scene says "I am
// a poster scene" by setting mood: "poster", and the renderer's
// look bridge (compositionRenderer.ts) translates that into
// data-look="poster" on every css_animation pane that doesn't have
// an explicit cssAnimationLook of its own. This means templates
// don't have to repeat cssAnimationLook on every VisualSource;
// scene-level intent stays in one place.
//
// The one exception is the comparison template's secondary pane:
// the right-hand stamp gets explicit cssAnimationLook: "poster" so
// it contrasts with the editorial-styled left pane. That's the
// override path doing exactly what it's designed for — pinning a
// look on a single pane above the scene's mood.
//
// Public surface:
//   - SCENE_TEMPLATES           — Record<name, SceneTemplate>
//   - listSceneTemplates()      — canonical-order array (for prompts)
//   - expandTemplate(name, ins) — shorthand caller
//   - SceneTemplate, SceneTemplateName, TemplateInputs,
//     ExpandedSceneFields — public types

import type {
  Composition,
  Scene,
  SceneMood,
  VisualSource,
  CaptionPosition,
} from "../types.js";

// ─── Names ────────────────────────────────────────────────────────

export type SceneTemplateName =
  | "hero_statement"      // single hero word/number filling the frame
  | "data_reveal"         // multi-row data, one row hero-tier
  | "comparison"          // two stamps, side by side
  | "lower_third_caption" // talking head + caption strip
  | "cinematic_quote"     // pull-quote, philosophical close / CTA
  // v0.28.0a — in-hand overlay templates (3 of 8). All three bind
  // to composition: "anchored_overlay" and gate to v28 pieces.
  // Remaining five (infocard, polaroid, miniphone, coinstack,
  // scroll) ship in v0.28.0b.
  | "anchored_statbadge"  // numeric callout (rate, return, %) anchored at hand
  | "anchored_sticker"    // single-word verdict (FAKE, ASLI) anchored at hand
  | "anchored_stamp"      // certification / authority callout anchored at hand
  // v0.28.0b — the remaining 5 anchored overlay variants. All bind
  // to composition: "anchored_overlay" and gate to v28 pieces.
  | "anchored_infocard"   // number + 5-bar trend chart (CAGR, growth-rate)
  | "anchored_polaroid"   // photo-card with handwritten caption (image content)
  | "anchored_miniphone"  // phone-frame rate-ticker (app/website + numeric)
  | "anchored_coinstack"  // gold-coin stack (multi-row money flow)
  | "anchored_scroll"     // paper-scroll authority document (RBI, decree)
  // v0.29.0c — first cookbook patterns ship as named templates.
  // Both bind to composition: "solo" (full-frame card, no master-
  // video pane behind) and gate to v29 pieces. The v29 cards
  // bigstat-takeover and stamp-verdict consume the v0.29.0a motion
  // verbs and v0.29.0b status tokens. Three more cookbook patterns
  // (P02 Speaker+Bottom, P05 Z-Stack, P10 Chart Reveal) ship in
  // v0.29.0d.
  | "bigstat_takeover"    // P01 — full-frame stat with editorial label + sub
  | "stamp_verdict"       // P11 — full-frame stamp with sub-label
  // v0.29.0e — P02 Speaker + Bottom Panel cookbook patterns. Both
  // bind to composition: "split_horizontal" with master_video on
  // top and the card in the bottom pane. The connective workhorse
  // pair: math (numbered rows) and bullets (numbered checklist).
  // Gate to v29; consume the v0.29.0a motion verbs (v29-slideUp,
  // v29-fadeUp). Status-palette is NOT wired — P02 is gold-only.
  | "bottom_panel_math"     // P02 — speaker + numbered rows panel
  | "bottom_panel_bullets"  // P02 — speaker + numbered bullets panel
  // v0.31.0a — P04 Side-by-side cookbook patterns. Both bind to
  // composition: "split_vertical". Each pane carries its own
  // css_animation instance with its own props (tag, label, mood,
  // winner, + variant-specific num/sub or bullets). Per-pane
  // `mood` (alert/success/neutral) drives palette per side —
  // distinct from the scene-wide statusMood used by P01/P11. Cookbook's
  // comparison spine pattern: "two sides, one verdict, done in 4s."
  // The legacy v27 `comparison` template stays registered (v27/v28
  // backward compat) but is gated out of the v29 prompt body in
  // favor of these two — see buildV29PromptBody.
  | "sidebyside_numbers"     // P04 — per-side numerical comparison (num + sub)
  | "sidebyside_proscons"    // P04 — per-side feature/pros-cons comparison (3 bullets)
  // v0.29.0q — Asset-emitting templates. Closes the gap where the
  // v27/v28/v29 cookbook had ZERO templates that emit ai_image /
  // stock_image / ai_video / stock_video — the planner literally
  // could not request an asset-bearing pane, so Stage 2's asset-
  // prompt planner always saw an empty data table on v28/v29
  // pieces. Six templates here cover the three common shapes
  // (full-bleed background, split with speaker, PIP corner) ×
  // image vs video, sourced from AI generation or stock library.
  // Gate to v28+v29 (the v27 prompt body intentionally hides them
  // to preserve byte-identical re-render of v27 pieces).
  | "bg_ai_image"           // full-bleed AI-generated image (product / chart / place)
  | "bg_stock_image"        // full-bleed stock image (real photo, landmark, news)
  | "bg_ai_video"           // full-bleed AI-generated video b-roll
  | "bg_stock_video"        // full-bleed stock video (real footage, motion)
  | "split_speaker_assetimage"  // split_vertical: master_video left, ai_image right
  | "pip_master_assetimage"     // pip_top_right: master_video + ai_image corner
  // v0.31.0h — P12 cookbook solution-card patterns. Both bind to
  // composition: "solo" — full-frame closing-beat takeover. The
  // closing-beat slot for Gyan (price preferred) and Festival
  // (date preferred) templates; optional CTA for News / Myth-bust.
  // At most one P12 per reel (planner-side rule, not enforced in
  // the renderer or template layer).
  | "solution_price"            // P12 — entry-point CTA, gold shimmer hero
  | "solution_date"             // P12 — event countdown / muhurat anchor, stampSlam hero
  // v0.31.0i — P10 cookbook chart-reveal patterns. Both bind to
  // composition: "solo" — full-frame data-evidence beat. Unlocks
  // the data-evidence slot for News (T2) and Myth-bust (T5) reel
  // templates simultaneously. Line variant for trends over time
  // (3–7 points along x, line draws via v29-draw); bar variant
  // for categorical comparison (3–6 bars, each reveals from
  // baseline-up via v29-barReveal). Shared `chart` input shape;
  // variant selected by template name.
  | "chart_line"                // P10 — trend over time, line draws via v29-draw
  | "chart_bar"                 // P10 — categorical compare, bars reveal via v29-barReveal
  // v0.31.0j — P08 cookbook quote-card patterns. Both bind to
  // composition: "solo" — full-frame quote takeover. Self variant
  // for "trust me" beats (creator's personal verdict, circular
  // portrait, v29-fadeUp throughout); authority variant for
  // "trust them" beats (institutional citation, rounded-square
  // seal, v29-paperDrop on seal + v29-stampSlam on attribution).
  // Cookbook closes the spine for Myth-bust (T5) — that reel
  // template becomes the FIRST fully spine-complete cookbook
  // template with this phase (P01 ✓ + P02 ✓ + P08 ✓ + P10 ✓ +
  // P11 ✓). Shared `quote` input shape; variant selected by
  // template name. First cookbook template to expose an image
  // URL field on the templateInputs (portraitUrl / sealUrl flow
  // from `quote.imageUrl` into the variant-specific prop).
  | "quote_self"                // P08 — creator's personal verdict
  | "quote_authority"           // P08 — institutional citation
  // v0.31.0k — P07 cookbook bill / doc drop patterns. Both bind to
  // composition: "solo" — full-frame document takeover. Bill
  // variant for itemized cost evidence (3-4 row pairs + total +
  // optional verdict stamp); doc variant for newspaper-style
  // citation (Fraunces headline + Manrope prose with one
  // `**markdown-light**` gold-highlighted phrase + byline/date).
  // GYAN (T1) BECOMES THE THIRD FULLY SPINE-COMPLETE COOKBOOK REEL
  // TEMPLATE with this phase — P01 ✓ + P02 ✓ + P07 ✓ + P12 ✓ all
  // land. Joins Comparison (T4, since v0.31.0a) and Myth-bust (T5,
  // since v0.31.0j) in spine-complete status. Distinct input shape
  // per variant (`bill` for itemized rows, `doc` for prose) — see
  // TemplateInputs.bill / TemplateInputs.doc below.
  | "bill_drop"                 // P07 — itemized cost evidence (aged-paper receipt)
  | "doc_drop"                  // P07 — newspaper-style citation (aged-paper clipping)
  // v0.31.0l — P05 cookbook Z-stack patterns. Both bind to
  // composition: "solo" — full-frame Z-stack takeover with depth
  // offset. Picks variant for product shortlists (3 cards with
  // brand/product/value/star rating; top card is the leader);
  // calendar variant for event/festival days (3 cards with date/
  // name/optional bump %; top card is the nearest event). Both
  // share the rule-of-three discipline — exactly 3 sub-cards, with
  // slot 3 (LAST in the array) being the leader at the top of the
  // visual stack. Closes the first of the two missing patterns for
  // Festival (T3); P03 ships in v0.31.0m to spine-complete Festival
  // AND News (T2) simultaneously. Distinct input shape per variant
  // (`zstackPicks` for product cards, `zstackCalendar` for event
  // cards) — see TemplateInputs.zstackPicks / .zstackCalendar
  // below.
  | "zstack_picks"              // P05 — 3 product picks Z-stacked (leader is top card)
  | "zstack_calendar"           // P05 — 3 events Z-stacked (leader is nearest event)
  // v0.31.0m — P03 PIP Speaker contextual variants. Three thin
  // wrappers around the existing v0.29.0q pip_master_assetimage
  // pattern, each seeding a distinct `pipContext` literal on the
  // secondary VisualSource. The renderer reads pipContext and
  // emits `data-pip-context="news"|"festival"|"lifestyle"` on the
  // .pane-secondary wrapper; baseStyles.ts then applies the
  // matching contextual treatment (sepia+grain for news; gold
  // border with corner accents for festival; clean bone border
  // for lifestyle). All three use composition: "pip_top_right".
  // The existing pip_master_assetimage stays REGISTERED — pieces
  // built against it continue rendering with the neutral default
  // treatment (no data-pip-context attribute). Spine-completes
  // BOTH News (T2) and Festival (T3) reel templates simultaneously
  // — the largest single-phase spine-completion milestone in the
  // cookbook arc. After this phase, four of five cookbook reel
  // templates are spine-complete (Comparison since v0.31.0a,
  // Myth-bust since v0.31.0j, Gyan since v0.31.0k, News + Festival
  // since v0.31.0m). No new TemplateInputs fields — all three
  // accept the same `assetHint` shape as pip_master_assetimage.
  | "pip_master_news"           // P03 — newspaper-clipping context (sepia + grain + rotation)
  | "pip_master_festival"       // P03 — celebration context (gold border + corner accents)
  | "pip_master_lifestyle"      // P03 — clean modern context (bone border + soft shadow)
  // v0.31.0n — P09 cookbook timeline patterns. Both bind to
  // composition: "solo" — full-frame wide-but-short horizontal
  // timeline (viewBox 100x30). Years variant for historical
  // chronology (3 dates with large Anton year heroes + small
  // Fraunces italic captions); process variant for workflow steps
  // (3 named stages with gold-ringed dots + Anton step labels +
  // Manrope descriptions + small triangle arrows between stages
  // cuing left-to-right directional flow). Both share the strict
  // rule-of-three discipline (fixed 3 slots — unlike P10's variable
  // 3-7 points, P09 hardcodes 3 because the rule-of-three rhythm
  // IS the visual identity). Shared `timeline` input shape; variant
  // selected by template name. NO spine-completion stakes — P09
  // has NO ★ in cookbook decision matrix; rounds out the catalogue
  // with a chronological pattern. Post-0n only P06 phone-mockup
  // remains before the v0.31.0p reel-template blueprints payoff.
  | "timeline_years"            // P09 — historical chronology (3 dates, no arrows)
  | "timeline_process"          // P09 — workflow steps (3 stages, arrows between)
  // v0.31.0o — P06 cookbook phone-mockup templates. Both bind to
  // composition: "solo" — full-frame portrait phone where the
  // screen content IS the scene. App variant for generic app-
  // screen mockups (status bar + eyebrow + Anton title + 3-4 rows
  // + optional gold CTA — app dashboard demos, generic
  // financial-rate dashboards). Chat variant for WhatsApp-style
  // chat mockups (contact header with avatar + name + 3-5
  // alternating chat bubbles + per-message timestamps —
  // screenshot-style citations for myth-bust and news beats).
  // Distinct from `anchored_miniphone` (v0.28.0b corner overlay)
  // — different cookbook pattern (P06 is "phone is the story";
  // anchored_miniphone is in the anchored-overlay family). Shared
  // `phoneApp` / `phoneChat` input shapes with structurally
  // different row vs message field arrays (precluding a single
  // shared shape — same per-variant precedent P07 sets with
  // bill vs doc). NO spine-completion stakes — P06 has NO ★ in
  // cookbook decision matrix; it earns its slot via catalogue
  // coverage AND the product-demo use case (mockup framing
  // turns any app feature into a reel-ready visual without
  // screen-recording overhead). 🎯 CATALOGUE COMPLETE — all 12
  // cookbook patterns delivered across 9 phases; only v0.31.0p
  // (reel-template blueprints payoff) remains.
  | "phone_app"                 // P06 — generic app-screen mockup (rows + optional CTA)
  | "phone_chat";               // P06 — WhatsApp-style chat mockup (alternating bubbles)

// ─── Inputs ───────────────────────────────────────────────────────
//
// One loose shape rather than five tight per-template shapes — the
// classifier produces these and a too-strict shape would force it
// into runtime narrowing for every template branch. Fields are all
// optional; templates apply their own defaults when something's
// missing (extractor returned null, voice was empty, etc.).

export interface TemplateInputs {
  /** hero_statement / cinematic_quote — the line of text that fills
   *  the frame (stamp, pull-quote). */
  hero?: string;
  /** data_reveal — labelled rows. heroIndex picks which row gets
   *  the hero tier in the rendered card. */
  rows?: Array<{ label: string; amount: string }>;
  heroIndex?: number;
  /** data_reveal — eyebrow text above the table (e.g. "Pricing",
   *  "Breakdown", "Costs"). Default: "Breakdown". */
  eyebrow?: string;
  /** comparison — two short phrases for the two stamps. */
  pair?: [string, string];
  /** cinematic_quote — optional attribution under the quote. */
  attribution?: string;
  /** hero_statement — when "critical", flips the scene mood to
   *  darkroom (renders dark-frame). Other levels ("info" /
   *  "warning") fall through to the default poster look. */
  severity?: "info" | "warning" | "critical";
  // v0.28.0a — anchored overlay inputs.
  /** anchored_statbadge — small all-caps eyebrow above the number
   *  (e.g. "— RATE —", "RETURN", "GROWTH"). */
  label?: string;
  /** anchored_statbadge — the headline number (e.g. "₹13,400",
   *  "4.7×", "8%"). Stored as string so prefix / suffix / comma
   *  formatting comes from the classifier intact. */
  num?: string;
  /** anchored_statbadge / anchored_sticker / anchored_stamp —
   *  optional sub-line under the headline (e.g. "PER GRAM",
   *  "HALLMARK NAHI", "RBI · 21 FEB"). When absent the variant's
   *  render fn omits the sub element entirely. */
  sub?: string;
  /** anchored_sticker / anchored_stamp — the headline text (the
   *  verdict word for sticker; the certification name for stamp). */
  text?: string;
  /** anchored_stamp — modifier tone. "alert" is the base block,
   *  "success" / "gold" add the corresponding modifier class. */
  tone?: "alert" | "success" | "gold";
  /** anchored_* — overlay anchor coordinates. Both 0–100 percent
   *  of the scene viewport. Defaults to (50, 70) when unset. */
  handX?: number;
  handY?: number;
  /** anchored_statbadge — mood passthrough. "alarm" / "success"
   *  add the corresponding modifier class on the rendered card. */
  mood?: "confident" | "alarm" | "success";
  // v0.28.0b — additional anchored overlay inputs.
  /** anchored_infocard — single-character icon glyph (e.g., "↑",
   *  "₹", "%"). Default "↑". */
  icon?: string;
  /** anchored_infocard — small unit suffix after the main number
   *  (e.g., " p.a.", " /year"). Renders inside the `<span>` for
   *  typographic emphasis. Different from `sub` (which is a
   *  separate line below the number). */
  numSub?: string;
  /** anchored_infocard / anchored_miniphone — 5- or 6-element
   *  array of 0-100 percentages for the mini chart. infocard
   *  expects 5; miniphone expects 6. The card render fns pad /
   *  truncate to the right length. v0.28.0b uses the spec's
   *  default placeholder shape; v0.29 may auto-derive shape from
   *  data trend. */
  chartHeights?: number[];
  /** anchored_infocard — italic editorial caption below the
   *  chart (Fraunces, ~9px). Plain string, no markup. */
  cap?: string;
  /** anchored_polaroid — handwritten caption below the photo.
   *  Plain string, no markup. */
  caption?: string;
  /** anchored_polaroid — optional URL for the photo. When unset
   *  the placeholder mode renders (gradient + portrait silhouette
   *  via ::after). When set, .has-image modifier suppresses the
   *  placeholder and the URL becomes the .pl-img background. */
  image?: string;
  /** anchored_miniphone — app / brand label rendered in the
   *  screen header (e.g., "GOLD ETF", "ZERODHA", "PAYTM"). */
  appLabel?: string;
  /** anchored_miniphone — main rate / number on the screen
   *  (Anton, large). */
  rate?: string;
  /** anchored_miniphone — small annotation after the rate (e.g.,
   *  "↑", "↓", "+2.3%"). Uses success-glow color via <small>. */
  trend?: string;
  /** anchored_miniphone — button text at the bottom of the
   *  ticker (e.g., "Open App", "Invest ₹100"). */
  cta?: string;
  /** anchored_coinstack — number of coins to render, clamped
   *  1-5 by the card render fn. */
  count?: number;
  /** anchored_scroll — document header (e.g., "RBI NOTICE",
   *  "GOVT DECREE"). Escaped in the render. */
  title?: string;
  /** anchored_scroll — body text. Allows raw HTML markup
   *  (specifically `<span class="hl">` for red-highlighted
   *  phrases). NOT escaped by the render fn — trust boundary
   *  is the script editor. */
  body?: string;
  /** anchored_scroll — optional rotated stamp overlay (e.g.,
   *  "BAND", "VOID", "REJECTED"). Escaped in the render. */
  stamp?: string;
  // v0.29.0c — cookbook status palette (Lever 01).
  /** v0.29.0c — cookbook status palette. AI emits this on v29
   *  pieces per the v0.29.0b planner enrichment; the parser lifts
   *  it to Scene.statusMood and strips it from inputs before any
   *  template's expandToScene runs. Templates do NOT read this
   *  field — it lives only in the wire format. Cards consume it
   *  via the renderer's data-status-mood attribute. */
  statusMood?: "gold" | "alert" | "success";
  // v0.29.0e — P02 Speaker + Bottom Panel cookbook fields.
  /** v0.29.0e — P02 panel tab pill. Short eyebrow text rendered
   *  on the panel's top edge as a small gold-on-ink chip
   *  ("FACT 01", "3 RULES", "DAY 1 → DAY 30"). Used by both
   *  bottom_panel_math and bottom_panel_bullets templates. The
   *  `title` field above carries the 2-line claim. */
  tab?: string;
  /** v0.29.0e — P02 bullets variant content. Up to 3 short
   *  Hinglish points; each renders with a gold dot leader and a
   *  numbered Anton prefix (1./2./3.). Used by
   *  bottom_panel_bullets. The math variant uses the existing
   *  `rows` field (cast through `as any` for the {num,lab,win}
   *  shape — TemplateInputs.rows narrows to {label,amount} for
   *  data_reveal; widening here would force a union that costs
   *  more clarity than it saves for one template's row shape).
   *  3 max by cookbook spec. */
  bullets?: string[];
  // v0.29.0q — Asset-emitting template inputs.
  /** v0.29.0q — Concise prompt subject for the asset-emitting
   *  templates (bg_ai_image / bg_ai_video / split_speaker_assetimage
   *  / pip_master_assetimage). When provided, expandToScene seeds
   *  this directly into the pane's imagePrompt / videoPrompt with
   *  source "heuristic" — the AI's per-scene context lands on the
   *  pane, ready to be copy-pasted into Midjourney / Sora or sharpened
   *  by Stage 2. When absent, the pane ships with no prompt; v0.29.0p
   *  PaneAssetUpload's runtime fallback (compute heuristic from
   *  scene.visualBrief at render time) handles the empty case so the
   *  "Or generate externally" block is never blank. ≤200 chars. */
  assetHint?: string;
  /** v0.29.0q — 5-12 keywords for the stock-search-emitting templates
   *  (bg_stock_image / bg_stock_video). When provided, expandToScene
   *  seeds this into the pane's stockSearchQuery directly — Pexels /
   *  Unsplash / Pixabay use comma-separated keyword search, so the AI
   *  is asked to emit them in that shape rather than a sentence. ≤100
   *  chars. */
  searchHint?: string;
  // v0.31.0a — P04 side-by-side inputs.
  /** v0.31.0a — P04 left-pane content for sidebyside_numbers /
   *  sidebyside_proscons. Two shapes share the field via union: the
   *  numbers variant reads { tag, label, num, sub, mood?, winner? }
   *  and the proscons variant reads { tag, label, bullets[], mood?,
   *  winner? }. The two templates branch on `name` and only read
   *  the fields their card supports — other fields are ignored, so
   *  the union widening is safe even though one template won't
   *  inspect `bullets` and the other won't inspect `num`/`sub`. */
  leftPane?: SbsPaneNumberInputs | SbsPaneProsconsInputs;
  /** v0.31.0a — P04 right-pane content. Same union as leftPane. At
   *  most one of {leftPane, rightPane} should set `winner: true`,
   *  per cookbook spec (one verdict, one side wins) — but neither
   *  the template nor the card enforces this; both verdicts would
   *  just render. */
  rightPane?: SbsPaneNumberInputs | SbsPaneProsconsInputs;
  // v0.31.0h — P12 solution-card inputs.
  /** v0.31.0h — Single-pane card inputs for the P12 solution-card
   *  templates (solution_price + solution_date). Unlike P04 (which
   *  has per-pane leftPane/rightPane), P12 is solo composition —
   *  one card fills the scene. Both templates branch on `name` and
   *  read the same three fields; the variant is identified by the
   *  template name, not by the shape of the inputs. Hero gets
   *  shimmered (price) or stampSlam'd (date) at the render layer
   *  based on which template wires which card id. */
  solution?: {
    tag?: string;
    hero?: string;
    sub?: string;
  };
  // v0.31.0i — P10 chart-reveal inputs.
  /** v0.31.0i — Chart inputs for the P10 chart-reveal templates
   *  (chart_line + chart_bar). Solo composition, single-pane
   *  card — no per-pane split like P04. Both templates branch on
   *  `name` and read the same shape; variant is identified by
   *  template name. `points[]` is the data set as an array of
   *  `{ label, value }`; the template's expandToScene flattens
   *  this into the 6 hardcoded slot props (point1Label..point6Label
   *  + point1Value..point6Value) the renderer + inline editor
   *  expect — same pattern as P02 bullets. Line variant: 3–7
   *  points (trend); bar variant: 3–6 points (categorical). The
   *  cookbook caps for each — the slot count clamps at 6 to keep
   *  the editor manageable. `leaderIndex` is 0-based; line
   *  defaults to the last point ("where it ended up"), bar
   *  defaults to index 0 (defensive). */
  chart?: {
    tag?: string;
    title?: string;
    sub?: string;
    points?: Array<{ label: string; value: number }>;
    leaderIndex?: number;
  };
  // v0.31.0j — P08 quote-card inputs.
  /** v0.31.0j — Quote inputs for the P08 quote-card templates
   *  (quote_self + quote_authority). Solo composition, single-pane
   *  card — no per-pane split like P04. Both templates branch on
   *  `name` and read the same shape; variant is identified by
   *  template name. `text` is the quote itself (≤180 chars per
   *  cookbook); `attribution` carries the speaker name + role
   *  (person for self, institution for authority); `imageUrl` is
   *  optional and maps to the variant-specific render prop
   *  (`portraitUrl` for self → circular portrait; `sealUrl` for
   *  authority → rounded-square seal/logo). Empty `imageUrl`
   *  triggers the deriveInitials fallback (2 chars for self
   *  person-initials, 4 chars for authority institution
   *  abbreviation). First cookbook template input to carry an
   *  image URL field — earlier cookbook templates (P01/P02/P04/
   *  P10/P11/P12) are content-only. */
  quote?: {
    text?: string;
    attribution?: {
      name?: string;
      role?: string;
    };
    imageUrl?: string;
  };
  // v0.31.0k — P07 bill / doc drop inputs.
  /** v0.31.0k — Bill inputs for the P07 bill_drop template. Solo
   *  composition, aged-paper card with itemized rows + a clear
   *  total + optional verdict stamp. Cookbook caps at 4 line items
   *  (more becomes a wall of numbers); the template slices the
   *  `items` array to the first 4 and flattens into 4 hardcoded
   *  card-prop slots (item1Label/item1Value through item4Label/
   *  item4Value). The `stamp` field is optional — empty omits the
   *  corner verdict overlay entirely. Use for "look what they
   *  charged you" / "here's the cost breakdown" beats. */
  bill?: {
    title?: string;
    items?: Array<{ label: string; value: string }>;
    total?: { label?: string; value?: string };
    stamp?: string;
  };
  /** v0.31.0k — Doc inputs for the P07 doc_drop template. Solo
   *  composition, aged-paper newspaper-style clipping with bold
   *  Fraunces serif headline + Manrope prose paragraph + byline/
   *  date footer. The paragraph supports markdown-light inline
   *  emphasis: wrap ONE phrase in `**double-asterisks**` to render
   *  it as a gold-underlined `<mark>` highlight. Cookbook rule is
   *  one highlight per doc; the renderer doesn't enforce. Use for
   *  "this was reported" / "this is what the regulator said"
   *  citation beats. */
  doc?: {
    headline?: string;
    paragraph?: string;
    byline?: string;
    date?: string;
  };
  // v0.31.0l — P05 Z-stack inputs.
  /** v0.31.0l — Picks inputs for the P05 zstack_picks template.
   *  Solo composition, 3 product cards stacked with Z-axis depth
   *  offset. Cookbook is strict on the rule of three — the picks
   *  array MUST contain exactly 3 entries; the template's
   *  expandToScene slices to the first 3 if more are emitted, and
   *  empty trailing entries render as nothing (graceful drop in
   *  the card's render fn). The LAST entry in the array is the
   *  LEADER — the top card in the visual stack with the gold
   *  accent ring and post-entry pulse. Planner orders the array so
   *  the leader sits last; documented in the planner prompt's per-
   *  field guidance. Each pick carries brand (Anton, large),
   *  product (Manrope, small), value (right-aligned tabular nums),
   *  and rating (1-5 integer; Math.round clamps fractional values;
   *  Math.max/min clamps out-of-range). Half-star ratings are not
   *  supported — the Unicode half-star glyph renders inconsistently
   *  across raster paths. */
  zstackPicks?: {
    eyebrow?: string;
    picks?: Array<{
      brand: string;
      product?: string;
      value?: string;
      rating?: number;
    }>;
  };
  /** v0.31.0l — Calendar inputs for the P05 zstack_calendar
   *  template. Solo composition, 3 event cards stacked with Z-axis
   *  depth offset. Same rule of three + leader-is-LAST contract as
   *  zstack_picks. Each event carries name (Manrope 700 caps,
   *  small), date (Anton hero — the date IS the headline on
   *  calendar variant), and optional bump (gold pill badge with %
   *  change; status palette repaints the leader's bump background
   *  to alert/success). The `bump` field is free-form string — the
   *  user types "+3.2%" / "-1.5%" / "+4.1%" literally, no auto-
   *  prefix and no validation. Skip the bump entirely (empty
   *  string) for events without a price-change context. */
  zstackCalendar?: {
    eyebrow?: string;
    events?: Array<{
      name: string;
      date?: string;
      bump?: string;
    }>;
  };
  // v0.31.0n — P09 timeline inputs.
  /** v0.31.0n — Timeline inputs for the P09 timeline templates
   *  (timeline_years + timeline_process). Solo composition, fixed
   *  3-dot horizontal timeline (cookbook rule of three — the
   *  card renderer hardcodes 3 slots in the SVG and the editor;
   *  unlike P10's variable 3-7 points, P09 is strict on 3). Both
   *  templates branch on `name` and read the same shape; variant
   *  is identified by template name. `points[]` is the 3-entry
   *  data set as an array of `{ label, sub }`; the template's
   *  expandToScene flattens this into the 3 hardcoded slot props
   *  (point1Label..point3Label + point1Sub..point3Sub) the
   *  renderer + inline editor expect — same flatten pattern P10
   *  set with `chart.points[]`. Empty entries render as nothing
   *  (graceful drop in the card's render fn) but the planner
   *  should always emit exactly 3.
   *
   *  Per-variant semantics for `points[]`:
   *    - timeline_years: `label` is the year/date (e.g. "1947",
   *      "Q1 2024", "OCT 2025" — user types preferred format,
   *      no auto-formatting); `sub` is the one-line event caption
   *      (Fraunces italic, supporting role).
   *    - timeline_process: `label` is the step/stage name (e.g.
   *      "DEPOSIT", "MAKE", "DELIVER" — short Anton caps);
   *      `sub` is the description (Manrope regular).
   *
   *  Leader contract: P09 has NO leader concept (unlike P05's
   *  leader-is-LAST or P10's leaderIndex). All three dots carry
   *  equal weight visually; the cookbook rule is "leftmost =
   *  first, rightmost = current/final" — directionality flows
   *  with reading order, no accent emphasis on any single dot. */
  timeline?: {
    tag?: string;
    title?: string;
    sub?: string;
    points?: Array<{ label: string; sub?: string }>;
  };
  // v0.31.0o — P06 phone-mockup inputs.
  /** v0.31.0o — App inputs for the `phone_app` P06 template
   *  (generic app-screen mockup). Solo composition, fixed
   *  4-row hardcoded slots in the renderer + inline editor;
   *  the template's expandToScene flattens `rows[]` (an array of
   *  `{ icon, label, value }`) into the 4 hardcoded slot props
   *  (row1Icon/row1Label/row1Value through row4Icon/row4Label/
   *  row4Value) that the renderer expects. Empty entries leave
   *  slots undefined; the renderer drops them gracefully (the
   *  CTA still renders if non-empty regardless of how many rows
   *  are present). Same flatten pattern P10 chart-line uses for
   *  chart.points[] → 6 slots and P07 bill uses for items[] →
   *  4 slots; scaled to 4 here per cookbook §P06 ("3-4 content
   *  rows per app screen").
   *
   *  Per-field semantics:
   *    - `eyebrow` — short Manrope uppercase tag above the title
   *      (e.g., "DASHBOARD", "TODAY", "RATE PANEL"). Optional.
   *    - `title` — Anton hero title on the screen (e.g.,
   *      "Today's Gold Rate"). Bucket on length drives auto-fit.
   *    - `rows[].icon` — emoji or 2-char text in the icon tile
   *      (e.g., "₹", "📈", "🏪"). Optional within a row.
   *    - `rows[].label` — Manrope label (the descriptor).
   *    - `rows[].value` — Anton value (the data).
   *    - `ctaText` — optional gold CTA button at the bottom
   *      (e.g., "BUY NOW"). When empty, no button renders. */
  phoneApp?: {
    eyebrow?: string;
    title?: string;
    rows?: Array<{ icon?: string; label?: string; value?: string }>;
    ctaText?: string;
  };
  /** v0.31.0o — Chat inputs for the `phone_chat` P06 template
   *  (WhatsApp-style chat mockup). Solo composition, fixed
   *  5-message hardcoded slots in the renderer + inline editor;
   *  the template's expandToScene flattens `messages[]` (an array
   *  of `{ sender, text, time }`) into the 5 hardcoded slot props
   *  (msg1Sender/msg1Text/msg1Time through msg5Sender/msg5Text/
   *  msg5Time). Empty entries (empty text) leave slots undefined;
   *  the renderer drops them gracefully. Same flatten pattern P09
   *  timeline and P10 chart use; scaled to 5 here per cookbook
   *  §P06 ("3-5 messages per chat — beyond that, gets too text-
   *  dense to read at video pace").
   *
   *  Per-field semantics:
   *    - `contactName` — Manrope name in the chat header (e.g.,
   *      "Priya from Tanishq"). First character drives the
   *      circular avatar via deriveInitials(name, 1).
   *    - `messages[].sender` — discrete pick "me" or "them".
   *      "me" renders right-aligned with gold (or mood-coloured)
   *      bubble; "them" renders left-aligned with light grey
   *      bubble. Alternation is USER-CONTROLLED — the user picks
   *      who said what for each slot. Empty / any other value
   *      normalises to "them" (default-receiver direction).
   *    - `messages[].text` — Manrope bubble body. Empty = the
   *      message drops entirely.
   *    - `messages[].time` — small timestamp inside the bubble
   *      (e.g., "11:34 AM", "Yesterday"). Optional. */
  phoneChat?: {
    contactName?: string;
    messages?: Array<{
      sender?: "me" | "them";
      text?: string;
      time?: string;
    }>;
  };
}

// v0.31.0a — P04 pane input shapes. The numbers variant carries a
// hero number + caps-bold sub-line; the proscons variant carries
// up to 3 short bullets. Both share tag, label, mood, winner.
//
// Mood semantics:
//   - "alert"   → red-wash background, alert-glow accent
//   - "success" → green-wash background, success-glow accent
//   - "neutral" / omitted → ink background, gold accent (default)
//
// Winner: when true, the green ✓ stamp slams in over this pane.
// Cookbook intent is one verdict per scene (the side that wins);
// at most one pane should set this. The card paints the ✓ green
// regardless of pane mood.

export interface SbsPaneNumberInputs {
  /** Eyebrow pill: short caps text identifying the side (e.g. "PHYSICAL",
   *  "SGB", "22K"). Fraunces italic, gold/alert/success per pane mood. */
  tag?: string;
  /** 2-line headline: short Anton label naming the thing being compared
   *  (e.g. "GOLDBAR", "SOVEREIGN<br>BOND"). `<br>` allowed for explicit
   *  line break — same precedent as P02 title. */
  label?: string;
  /** Hero number: the impact value (e.g. "0%", "+2.5%", "₹2,800"). Anton,
   *  type-hero, colored per pane mood (gold/alert-glow/success-glow). */
  num?: string;
  /** Caps-bold sub-line under the number (e.g. "NO EXTRA", "EVERY YEAR").
   *  Manrope 800, descriptive context. Always bone color regardless of
   *  pane mood. */
  sub?: string;
  /** Per-pane mood — drives palette of this side alone. Distinct from
   *  scene-wide statusMood. Defaults to "neutral" when omitted. */
  mood?: "alert" | "success" | "neutral";
  /** When true, overlays a green ✓ stamp in the top-right of this
   *  pane. Use to indicate which side wins the comparison. */
  winner?: boolean;
}

export interface SbsPaneProsconsInputs {
  tag?: string;
  label?: string;
  /** Up to 3 short bullets describing this side's features / pros / cons.
   *  Clamped at 3 by the template (cookbook rule-of-three discipline).
   *  Each bullet renders with a colored dot leader (gold/alert/success
   *  per pane mood). */
  bullets?: string[];
  mood?: "alert" | "success" | "neutral";
  winner?: boolean;
}

// ─── Output shape ────────────────────────────────────────────────
//
// What every expandToScene returns. A subset of Scene fields — the
// caller (StoryboardStep / planner-side expander) merges this onto
// the Scene draft alongside id / index / voice / durationSec / etc.

export type ExpandedSceneFields = Pick<
  Scene,
  | "composition"
  | "primary"
  | "secondary"
  | "tertiary"
  | "mood"
  | "captionPosition"
  // v0.28.0a — anchored overlay carries 2D anchor coords.
  | "handX"
  | "handY"
  // v0.29.0c — cookbook status palette (parser-lifted from
  // templateInputs.statusMood; see compositionPlanParser.ts).
  | "statusMood"
>;

// ─── Template definition ─────────────────────────────────────────

export interface SceneTemplate {
  name: SceneTemplateName;
  /** One-sentence editorial summary. Used in the prompts (v0.27.6b)
   *  and surfaced in dev-only debug labels. */
  description: string;
  /** Pure function. Same inputs MUST always produce the same output
   *  — no Date.now, no Math.random, no env reads. The smoke locks
   *  this with a deep-equality check on a fixed input. */
  expandToScene: (inputs: TemplateInputs) => ExpandedSceneFields;
}

// ─── The five templates ──────────────────────────────────────────

const HERO_STATEMENT: SceneTemplate = {
  name: "hero_statement",
  description: "Single hero word or number fills the frame.",
  expandToScene: ({ hero = "", severity }) => {
    const composition: Composition = "solo";
    // severity: "critical" → darkroom (dark-frame). Anything else
    // (info, warning, undefined) → poster. The default is poster
    // because most hero values (prices, percentages, multipliers)
    // read better as gold-on-bone than ink-on-bone — the gold
    // surface is the "this number matters" signal.
    const mood: SceneMood = severity === "critical" ? "darkroom" : "poster";
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "stamp-reveal",
      cssAnimationProps: { text: hero },
    };
    const captionPosition: CaptionPosition = "lower";
    return { composition, primary, mood, captionPosition };
  },
};

const DATA_REVEAL: SceneTemplate = {
  name: "data_reveal",
  description: "Multi-row data with one hero-tier row.",
  expandToScene: ({ rows = [], heroIndex = 0, eyebrow = "Breakdown" }) => {
    const composition: Composition = "solo";
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "data-reveal",
      cssAnimationProps: { lines: rows, heroIndex, eyebrow },
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const COMPARISON: SceneTemplate = {
  name: "comparison",
  description: "Two stamps side-by-side.",
  expandToScene: ({ pair = ["", ""] }) => {
    const composition: Composition = "split_vertical";
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "stamp-reveal",
      cssAnimationProps: { text: pair[0] },
      // No cssAnimationLook — picks up the scene mood (editorial,
      // i.e. no override, i.e. card's default editorial look).
    };
    const secondary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "stamp-reveal",
      cssAnimationProps: { text: pair[1] },
      // Explicit override — the right pane is poster regardless of
      // the scene mood, so the two stamps contrast visually. This
      // is the bridge's "explicit wins" escape hatch in action.
      cssAnimationLook: "poster",
    };
    return {
      composition,
      primary,
      secondary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const LOWER_THIRD_CAPTION: SceneTemplate = {
  name: "lower_third_caption",
  description: "Talking head + caption strip in lower 25%.",
  expandToScene: () => {
    const composition: Composition = "lower_third";
    const primary: VisualSource = { kind: "master_video" };
    return {
      composition,
      primary,
      // editorial mood — no look bridge fires (no css_animation
      // pane in this template anyway). The caption strip's visual
      // is owned by the React CaptionOverlay, not a card variant.
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const CINEMATIC_QUOTE: SceneTemplate = {
  name: "cinematic_quote",
  description: "Pull-quote in italic display tier.",
  expandToScene: ({ hero = "", attribution }) => {
    const composition: Composition = "solo";
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "pull-quote",
      cssAnimationProps: { text: hero, attribution },
    };
    return {
      composition,
      primary,
      // editorial-grain — heritage / premium feel for the close.
      // The bridge has no mapping for this mood (no data-look
      // attribute emitted) so the pull-quote card uses its
      // default editorial look. This is by design: editorial-grain
      // is forward-compat for a future grain variant; until that
      // variant exists, the default look is what ships.
      mood: "editorial-grain",
      captionPosition: "lower",
    };
  },
};

// ─── v0.28.0a — anchored overlay templates (3 of 8) ───────────────
//
// All three share the same shape: master video as primary,
// css_animation as secondary (the overlay card), composition
// `anchored_overlay`. Difference is which card / which props /
// which default mood. Anchor defaults to (50, 70) unless the
// classifier or AI planner picks something else; the storyboard
// step lets the user override per-scene by clicking on the
// preview thumbnail.
//
// NOTE on `secondary` — the existing schema has `secondary` as a
// VisualSource. The v0.28.0a prompt described it more abstractly
// as `{ card, props }`, but at the renderer level the existing
// VisualSource shape already represents that exact pair: kind +
// cssAnimationId + cssAnimationProps. We use that here.

const ANCHORED_STATBADGE_TPL: SceneTemplate = {
  name: "anchored_statbadge",
  description:
    "Numeric callout (rate, return, percentage) anchored at the speaker's hand.",
  expandToScene: ({
    label = "RATE",
    num = "",
    sub = "",
    handX,
    handY,
    mood = "confident",
  }) => {
    const composition: Composition = "anchored_overlay";
    const primary: VisualSource = { kind: "master_video" };
    // The anchored_statbadge card reads `mood` from its props to
    // pick the modifier class (.alert / .success). The scene-level
    // mood is also set so the cross-render machinery (mood-look
    // bridge) sees a consistent intent.
    const secondary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "anchored_statbadge",
      cssAnimationProps: { label, num, sub, mood },
    };
    return {
      composition,
      primary,
      secondary,
      // Scene mood: "confident" → editorial defaults; "alarm" →
      // dark-frame backdrop bridge; "success" → no current bridge,
      // falls through to editorial. The card's modifier class
      // does the actual paint differentiation.
      mood: mood === "alarm" ? "darkroom" : "editorial",
      captionPosition: "lower",
      handX: handX ?? 50,
      handY: handY ?? 70,
    };
  },
};

const ANCHORED_STICKER_TPL: SceneTemplate = {
  name: "anchored_sticker",
  description:
    "Single-word verdict (FAKE, ASLI, NEW) anchored at the speaker's hand as a burst sticker.",
  expandToScene: ({ text = "", sub = "", handX, handY }) => {
    const composition: Composition = "anchored_overlay";
    const primary: VisualSource = { kind: "master_video" };
    const secondary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "anchored_sticker",
      cssAnimationProps: { text, sub },
    };
    return {
      composition,
      primary,
      secondary,
      // Stickers default to alarm mood — the verdict words FAKE /
      // SCAM / NAKLI are the canonical reach for this card.
      // Override to "editorial" or "confident" via the scene-tweak
      // panel for ASLI / NEW / YES use cases.
      mood: "darkroom",
      captionPosition: "lower",
      handX: handX ?? 50,
      handY: handY ?? 70,
    };
  },
};

const ANCHORED_STAMP_TPL: SceneTemplate = {
  name: "anchored_stamp",
  description:
    "Certification / authority callout (BIS, RBI, hallmark) anchored at the speaker's hand as a bordered stamp.",
  expandToScene: ({
    text = "",
    sub = "",
    tone = "alert",
    handX,
    handY,
  }) => {
    const composition: Composition = "anchored_overlay";
    const primary: VisualSource = { kind: "master_video" };
    const secondary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "anchored_stamp",
      cssAnimationProps: { text, sub, tone },
    };
    return {
      composition,
      primary,
      secondary,
      mood: tone === "success" ? "editorial" : "darkroom",
      captionPosition: "lower",
      handX: handX ?? 50,
      handY: handY ?? 70,
    };
  },
};

// ─── v0.28.0b — remaining 5 anchored overlay templates ────────────
//
// Same shape as v0.28.0a templates: master_video primary,
// css_animation secondary with the matching cssAnimationId,
// composition `anchored_overlay`. Default anchor (50, 70) unless
// the classifier or AI planner picks something else. The
// storyboard step lets the user override per-scene by clicking
// the preview thumbnail.
//
// Mood handling: the prompt mentions an `authority` mood for
// scroll. v0.27 doesn't have an `authority` mood token — the
// SceneMood union is fixed. Per the v0.28.0b prompt's "Don't add
// new mood tokens this phase" rule, we substitute `confident`
// where the spec wants `authority`. v0.29.0a's foundation
// refactor will expand the mood union.

const ANCHORED_INFOCARD_TPL: SceneTemplate = {
  name: "anchored_infocard",
  description:
    "Number with 5-bar trend chart + italic editorial caption. CAGR / growth-rate / historical-performance content anchored at the speaker's hand.",
  expandToScene: ({
    icon = "↑",
    label = "",
    num = "",
    numSub = "",
    chartHeights,
    cap = "",
    handX,
    handY,
    mood = "confident",
  }) => {
    const composition: Composition = "anchored_overlay";
    const primary: VisualSource = { kind: "master_video" };
    const secondary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "anchored_infocard",
      cssAnimationProps: {
        icon,
        label,
        num,
        numSub,
        // Default chart shape matches the spec demo. v0.29 may
        // auto-derive from trend direction.
        chartHeights: chartHeights ?? [30, 50, 65, 80, 100],
        cap,
      },
    };
    return {
      composition,
      primary,
      secondary,
      mood: mood === "alarm" ? "darkroom" : "editorial",
      captionPosition: "lower",
      handX: handX ?? 50,
      handY: handY ?? 70,
    };
  },
};

const ANCHORED_POLAROID_TPL: SceneTemplate = {
  name: "anchored_polaroid",
  description:
    "Photo-card with handwritten italic caption. Image content (jewelry photos, screenshots) anchored at the speaker's hand. Falls back to placeholder gradient when no image is provided.",
  expandToScene: ({ caption = "", image, handX, handY }) => {
    const composition: Composition = "anchored_overlay";
    const primary: VisualSource = { kind: "master_video" };
    const props: Record<string, unknown> = { caption };
    if (typeof image === "string" && image.length > 0) {
      props.image = image;
    }
    const secondary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "anchored_polaroid",
      cssAnimationProps: props,
    };
    return {
      composition,
      primary,
      secondary,
      // Polaroid is gentle / contemplative — editorial mood lets
      // the surrounding scene's caption-strip stay the focus.
      // The card paint is hardcoded warm cream; mood doesn't
      // change its palette.
      mood: "editorial",
      captionPosition: "lower",
      handX: handX ?? 50,
      handY: handY ?? 70,
    };
  },
};

const ANCHORED_MINIPHONE_TPL: SceneTemplate = {
  name: "anchored_miniphone",
  description:
    "Phone-frame rate-ticker (app label + rate + 6-bar mini chart + CTA button). App / website / broker references with numeric content anchored at the speaker's hand.",
  expandToScene: ({
    appLabel = "GOLD ETF",
    rate = "",
    trend = "↑",
    chartHeights,
    cta = "Invest ₹100",
    handX,
    handY,
  }) => {
    const composition: Composition = "anchored_overlay";
    const primary: VisualSource = { kind: "master_video" };
    const secondary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "anchored_miniphone",
      cssAnimationProps: {
        appLabel,
        rate,
        trend,
        // 6-bar default; the card render fn pads / truncates.
        chartHeights: chartHeights ?? [30, 45, 38, 60, 70, 90],
        cta,
      },
    };
    return {
      composition,
      primary,
      secondary,
      // mood: SceneMood doesn't include "confident" — that token
      // hasn't been introduced (v0.29.0a will expand the union).
      // "editorial" is the safe default for neutral/positive
      // overlay scenes; matches the v0.28.0a pattern in
      // anchored_statbadge for non-alarm voices.
      mood: "editorial",
      captionPosition: "lower",
      handX: handX ?? 50,
      handY: handY ?? 70,
    };
  },
};

const ANCHORED_COINSTACK_TPL: SceneTemplate = {
  name: "anchored_coinstack",
  description:
    "Stack of gold coins with money-amount label above. Multi-row money flow content (monthly investment, savings accumulation) anchored at the speaker's hand.",
  expandToScene: ({ count = 5, label = "", handX, handY }) => {
    const composition: Composition = "anchored_overlay";
    const primary: VisualSource = { kind: "master_video" };
    const secondary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "anchored_coinstack",
      cssAnimationProps: { count, label },
    };
    return {
      composition,
      primary,
      secondary,
      // Money accumulation is a confident/positive beat — pair
      // with editorial mood (no dark-frame override). The card's
      // gold radial gradient already supplies the "positive"
      // visual signal.
      mood: "editorial",
      captionPosition: "lower",
      // Spec uses 75% for coinstack — visual mass extends upward
      // (label sits above the stack) so positioning the anchor
      // slightly lower keeps the composite within the lower-third.
      // The classifier passes its own values; this default only
      // applies when no handY is provided.
      handX: handX ?? 50,
      handY: handY ?? 75,
    };
  },
};

const ANCHORED_SCROLL_TPL: SceneTemplate = {
  name: "anchored_scroll",
  description:
    "Paper scroll / parchment with title, body text (allows raw <span class=\"hl\"> markup), and optional rotated alert stamp. Authority / rule / history content (RBI notices, government decrees).",
  expandToScene: ({ title = "", body = "", stamp, handX, handY }) => {
    const composition: Composition = "anchored_overlay";
    const primary: VisualSource = { kind: "master_video" };
    const props: Record<string, unknown> = { title, body };
    if (typeof stamp === "string" && stamp.length > 0) {
      props.stamp = stamp;
    }
    const secondary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "anchored_scroll",
      cssAnimationProps: props,
    };
    return {
      composition,
      primary,
      secondary,
      // Spec wants `authority` mood for this template, but
      // SceneMood only allows editorial / poster / darkroom /
      // transparent / editorial-grain. The v0.28.0b prompt
      // suggested falling back to `confident` but that token
      // also doesn't exist in v0.27's mood union. Substituting
      // `editorial` per the v0.28.0b "no new mood tokens" rule.
      // v0.29.0a will expand the mood union and revisit this.
      mood: "editorial",
      captionPosition: "lower",
      handX: handX ?? 50,
      handY: handY ?? 70,
    };
  },
};

// ─── v0.29.0c — Cookbook templates (P01, P11) ───────────────────
//
// First two cookbook patterns landing as named templates. Both
// fill the frame with their own background gradient (master video
// is occluded — these aren't talking-head beats). Status variants
// (gold / alert / success) are NOT chosen here — the AI emits
// `templateInputs.statusMood` and the parser lifts it to
// Scene-level. Cards consume it via the renderer's
// `data-status-mood` attribute, not via render props. Templates
// stay status-agnostic.

const BIGSTAT_TAKEOVER_TPL: SceneTemplate = {
  name: "bigstat_takeover",
  description:
    "P01 cookbook — full-frame stat takeover. One hero number (Anton, hero tier) with an editorial label above (Fraunces italic) and a caps-bold sub below (Manrope 800). Stat slams in via v29-stampSlam; label and sub fade up sequentially.",
  expandToScene: ({ label, num, hero, sub }) => {
    const composition: Composition = "solo";
    // bigstat is its own visual statement — poster mood is the
    // closest match (hero tier, foregrounded, no master-video
    // continuation behind).
    const mood: SceneMood = "poster";
    // The card accepts either `num` (cookbook field name, matches
    // anchored_statbadge precedent) or `hero` (legacy field from
    // hero_statement). num wins if both are present; if neither
    // is present the card renders the empty-string default which
    // the AI's QA review will flag.
    const stat = (typeof num === "string" && num) || (typeof hero === "string" && hero) || "";
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "bigstat-takeover",
      cssAnimationProps: {
        label: typeof label === "string" ? label : "",
        stat,
        sub: typeof sub === "string" ? sub : "",
      },
    };
    return { composition, primary, mood, captionPosition: "lower" };
  },
};

const STAMP_VERDICT_TPL: SceneTemplate = {
  name: "stamp_verdict",
  description:
    "P11 cookbook — full-frame stamp verdict. Single big stamp word (Anton, ink fill, gold/alert/success border) with a small all-caps sub label above. A radial conic-gradient burst rotates behind the stamp. Stamp slams in via v29-stampSlam.",
  expandToScene: ({ text, hero, sub }) => {
    const composition: Composition = "solo";
    const mood: SceneMood = "poster";
    // text wins over hero (cookbook's wire-format field is text;
    // hero is preserved as a legacy fallback so existing planner
    // outputs that emit hero still expand correctly).
    const stampText =
      (typeof text === "string" && text) || (typeof hero === "string" && hero) || "";
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "stamp-verdict",
      cssAnimationProps: {
        text: stampText,
        sub: typeof sub === "string" ? sub : "",
      },
    };
    return { composition, primary, mood, captionPosition: "lower" };
  },
};

// v0.29.0e — P02 Speaker + Bottom Panel cookbook templates. Both
// bind to composition: "split_horizontal" — master_video occupies
// the primary (top) pane, the card occupies the secondary (bottom)
// pane. Mood is editorial, not poster: P02 is the connective
// pattern (speaker visible on top continues the human thread)
// rather than a punctuation beat (bigstat / stamp use poster for
// full-frame moments where the master video is occluded).
//
// Both templates flatten array-shape AI inputs (rows[] / bullets[])
// into the card's flat row1Num / bullet1 / etc. props. The card
// render fns iterate up to 3 rows/bullets; missing entries are
// omitted from the rendered HTML. The cookbook spec is 3-max for
// rule-of-three rhythm; templates clamp at 3 even if AI emits
// more.

const BOTTOM_PANEL_MATH_TPL: SceneTemplate = {
  name: "bottom_panel_math",
  description:
    "P02 cookbook (math variant) — speaker face-cam on top, dark panel slides up from the bottom with a tab + 2-line title + up to 3 numbered rows (each row pairs a number with a label; rows can be marked .win for green). Use for before/after math, returns, multiplier reveals.",
  expandToScene: ({ tab, title, rows }) => {
    const composition: Composition = "split_horizontal";
    // Workhorse pattern — speaker is visible (master video on top),
    // panel content is the foreground claim. Mood stays editorial
    // (the speaker-cam connective tone) — bigstat/stamp use poster
    // for full-frame moments; P02 is connective.
    const mood: SceneMood = "editorial";
    // rows is an array of {num, lab, win?} per the cookbook P02
    // shape — distinct from data_reveal's {label, amount} shape
    // that TemplateInputs.rows narrows to. Cast through `as any`
    // to read the cookbook-shape keys without widening the
    // TemplateInputs.rows union (the spec author chose this trade
    // — the alternative would force every other template that
    // reads `rows` to defend against the new keys).
    const flat: Record<string, unknown> = {
      tab: typeof tab === "string" ? tab : "",
      title: typeof title === "string" ? title : "",
    };
    if (Array.isArray(rows)) {
      for (let i = 0; i < Math.min(rows.length, 3); i++) {
        const r = rows[i] as { num?: unknown; lab?: unknown; win?: unknown } | undefined;
        if (r && typeof r === "object") {
          flat[`row${i + 1}Num`] = typeof r.num === "string" ? r.num : "";
          flat[`row${i + 1}Lab`] = typeof r.lab === "string" ? r.lab : "";
          flat[`row${i + 1}Win`] = r.win === true;
        }
      }
    }
    const primary: VisualSource = { kind: "master_video" };
    const secondary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "bottom-panel-math",
      cssAnimationProps: flat,
    };
    return { composition, primary, secondary, mood, captionPosition: "lower" };
  },
};

const BOTTOM_PANEL_BULLETS_TPL: SceneTemplate = {
  name: "bottom_panel_bullets",
  description:
    "P02 cookbook (bullets variant) — speaker face-cam on top, dark panel slides up with a tab + 2-line title + up to 3 numbered bulleted points. Use for checklists, rules, '3 things to do' lists. Bullets = educational tone.",
  expandToScene: ({ tab, title, bullets }) => {
    const composition: Composition = "split_horizontal";
    const mood: SceneMood = "editorial";
    const flat: Record<string, unknown> = {
      tab: typeof tab === "string" ? tab : "",
      title: typeof title === "string" ? title : "",
    };
    if (Array.isArray(bullets)) {
      for (let i = 0; i < Math.min(bullets.length, 3); i++) {
        if (typeof bullets[i] === "string") {
          flat[`bullet${i + 1}`] = bullets[i];
        }
      }
    }
    const primary: VisualSource = { kind: "master_video" };
    const secondary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "bottom-panel-bullets",
      cssAnimationProps: flat,
    };
    return { composition, primary, secondary, mood, captionPosition: "lower" };
  },
};

// ─── v0.31.0a — P04 Side-by-side cookbook patterns ───────────────
//
// Two templates wiring the new sidebyside-numbers / sidebyside-proscons
// cards into a split_vertical scene. Each template takes a leftPane
// and rightPane object; the expandToScene fn flattens each into the
// card's prop shape, picks the right card id, and assembles primary
// + secondary VisualSources.
//
// Pane-prop flattening:
//   - numbers variant reads {tag, label, num, sub, mood, winner}
//     directly off the pane object.
//   - proscons variant reads {tag, label, bullets[], mood, winner}
//     and clamps bullets[] to max 3 entries before flattening into
//     bullet1/bullet2/bullet3 keys (the card reads the flat shape,
//     same pattern as P02 bottom-panel-bullets).
//
// Mood defaulting: the pane's `mood` is passed through if it's one
// of "alert" / "success" / "neutral"; otherwise it defaults to
// "neutral". The card render fn applies the same fallback, so a
// missing mood is safe at every layer.
//
// Composition is always `split_vertical`. Mood (scene-level) is
// "editorial" — the per-pane palette comes from the cards' own
// `data-mood` attribute, not from the scene-wide statusMood. The
// caption stays in the lower position.

const SIDEBYSIDE_NUMBERS_TPL: SceneTemplate = {
  name: "sidebyside_numbers",
  description:
    "P04 cookbook (numbers variant) — two sides, one verdict, done in 4s. Each pane carries a tag eyebrow + 2-line label + hero number + caps-bold sub. Per-pane mood (alert/success/neutral) drives the red/green/ink palette per side; winner: true overlays a green ✓ stamp on the chosen side. Use for direct A vs B comparisons where each side has one impact number (PHYSICAL vs SGB returns, ETF vs MF cost).",
  expandToScene: ({ leftPane, rightPane }) => {
    const composition: Composition = "split_vertical";
    const buildPaneProps = (p: unknown): Record<string, unknown> => {
      const pane =
        p && typeof p === "object" ? (p as Record<string, unknown>) : {};
      const moodRaw = pane.mood;
      const mood =
        moodRaw === "alert" || moodRaw === "success" || moodRaw === "neutral"
          ? moodRaw
          : "neutral";
      return {
        tag: typeof pane.tag === "string" ? pane.tag : "",
        label: typeof pane.label === "string" ? pane.label : "",
        num: typeof pane.num === "string" ? pane.num : "",
        sub: typeof pane.sub === "string" ? pane.sub : "",
        mood,
        winner: pane.winner === true,
      };
    };
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "sidebyside-numbers",
      cssAnimationProps: buildPaneProps(leftPane),
    };
    const secondary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "sidebyside-numbers",
      cssAnimationProps: buildPaneProps(rightPane),
    };
    return {
      composition,
      primary,
      secondary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const SIDEBYSIDE_PROSCONS_TPL: SceneTemplate = {
  name: "sidebyside_proscons",
  description:
    "P04 cookbook (pros-cons variant) — two sides, one verdict. Each pane carries a tag eyebrow + 2-line label + up to 3 short bullets. Per-pane mood drives palette; winner: true overlays a green ✓ stamp. Use for A vs B feature-list comparisons where each side has a small set of trade-offs (22K vs 18K wear/longevity, app A vs app B features). Bullets clamped at 3 per cookbook rule-of-three.",
  expandToScene: ({ leftPane, rightPane }) => {
    const composition: Composition = "split_vertical";
    const buildPaneProps = (p: unknown): Record<string, unknown> => {
      const pane =
        p && typeof p === "object" ? (p as Record<string, unknown>) : {};
      const moodRaw = pane.mood;
      const mood =
        moodRaw === "alert" || moodRaw === "success" || moodRaw === "neutral"
          ? moodRaw
          : "neutral";
      const bullets = Array.isArray(pane.bullets)
        ? (pane.bullets as unknown[]).slice(0, 3)
        : [];
      return {
        tag: typeof pane.tag === "string" ? pane.tag : "",
        label: typeof pane.label === "string" ? pane.label : "",
        bullet1: typeof bullets[0] === "string" ? bullets[0] : "",
        bullet2: typeof bullets[1] === "string" ? bullets[1] : "",
        bullet3: typeof bullets[2] === "string" ? bullets[2] : "",
        mood,
        winner: pane.winner === true,
      };
    };
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "sidebyside-proscons",
      cssAnimationProps: buildPaneProps(leftPane),
    };
    const secondary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "sidebyside-proscons",
      cssAnimationProps: buildPaneProps(rightPane),
    };
    return {
      composition,
      primary,
      secondary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

// ─── v0.31.0h — P12 Solution Card cookbook templates ─────────────
//
// Two templates covering the cookbook's P12 spine pattern. Both
// bind to `composition: "solo"` — full-frame closing-beat
// takeover. Both share a single `solution: { tag, hero, sub }`
// input shape; the variant is selected by template name, which
// then wires the correct card id (`solution-price` vs
// `solution-date`) into the primary pane.
//
// Why two templates instead of one with a `variant` discriminator:
// the planner-side cookbook block lists templates by name and
// presents JSON examples per template. Two named templates keep
// the planner's UX clean — Gyan reels close on `solution_price`,
// Festival reels close on `solution_date`, no per-template
// branch inside the JSON. The card-level variation (shimmer vs
// stampSlam) is already encoded in the two card defs in
// cssAnimationLibrary.ts; this layer just maps names to ids.

const SOLUTION_PRICE_TPL: SceneTemplate = {
  name: "solution_price",
  description:
    "P12 cookbook (price variant) — full-frame entry-point CTA. " +
    "Solo composition. Gold shimmer signature motion on the hero. " +
    "Use when the beat is 'cheapest way to start' or a hero amount " +
    "the audience should remember (₹100 monthly SIP, ₹500 entry, " +
    "₹2,000 starter SGB). One P12 per reel (cookbook rule).",
  expandToScene: ({ solution = {} }) => {
    const composition: Composition = "solo";
    const sol =
      solution && typeof solution === "object"
        ? (solution as Record<string, unknown>)
        : {};
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "solution-price",
      cssAnimationProps: {
        tag: typeof sol.tag === "string" ? sol.tag : "",
        hero: typeof sol.hero === "string" ? sol.hero : "",
        sub: typeof sol.sub === "string" ? sol.sub : "",
      },
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const SOLUTION_DATE_TPL: SceneTemplate = {
  name: "solution_date",
  description:
    "P12 cookbook (date variant) — full-frame event countdown / " +
    "muhurat anchor. Solo composition. stampSlam entrance on the " +
    "hero; the date lands and holds (no looping motion — dates " +
    "are anchors, not invitations). Use when the beat is anchored " +
    "to a real date or muhurat (Akshaya Tritiya 28 OCT, Dhanteras " +
    "11 NOV, Diwali 3 DAYS). One P12 per reel (cookbook rule).",
  expandToScene: ({ solution = {} }) => {
    const composition: Composition = "solo";
    const sol =
      solution && typeof solution === "object"
        ? (solution as Record<string, unknown>)
        : {};
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "solution-date",
      cssAnimationProps: {
        tag: typeof sol.tag === "string" ? sol.tag : "",
        hero: typeof sol.hero === "string" ? sol.hero : "",
        sub: typeof sol.sub === "string" ? sol.sub : "",
      },
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

// ─── v0.31.0i — P10 Chart Reveal templates ───────────────────────
//
// Two templates covering the cookbook's P10 spine pattern. Both
// bind to `composition: "solo"` — full-frame data-evidence beat.
// Both share a single `chart: { tag, title, sub, points[],
// leaderIndex }` input shape; the variant is selected by template
// name, which wires the correct card id (`chart-line` vs
// `chart-bar`) into the primary pane and flattens points[] into
// the 6 hardcoded slot props the renderer expects.
//
// Why two templates instead of one with a `variant` discriminator:
// the planner-side cookbook block lists templates by name and
// presents JSON examples per template. Two named templates let
// the planner reach for the right one based on the beat intent
// (trend vs comparison) without a per-template branch inside the
// JSON. The card-level variation (polyline vs rects, draw vs
// barReveal motion) is encoded in the two card defs in
// cssAnimationLibrary.ts; this layer just maps names to ids.

const CHART_LINE_TPL: SceneTemplate = {
  name: "chart_line",
  description:
    "P10 cookbook (line variant) — time-series trend chart. Solo " +
    "composition. SVG polyline draws itself left-to-right via " +
    "v29-draw; dots pop in as the line passes; leader gets a " +
    "stamped value badge. Use when the beat is 'here's the trend' " +
    "or 'this is what changed over time' with 3–7 data points.",
  expandToScene: ({ chart = {} }) => {
    const composition: Composition = "solo";
    const ch =
      chart && typeof chart === "object"
        ? (chart as Record<string, unknown>)
        : {};
    const pointsRaw = Array.isArray(ch.points)
      ? (ch.points as Array<{ label?: unknown; value?: unknown }>).slice(0, 6)
      : [];
    // Flatten points[] into the 6 hardcoded slot props the renderer
    // expects. Slots 4-6 stay undefined when the data has fewer
    // points; the renderer drops empty slots. Mirrors the P02
    // bottom_panel_bullets pattern.
    const slotProps: Record<string, unknown> = {
      tag: typeof ch.tag === "string" ? ch.tag : "",
      title: typeof ch.title === "string" ? ch.title : "",
      sub: typeof ch.sub === "string" ? ch.sub : "",
      leaderIndex:
        typeof ch.leaderIndex === "number" ? ch.leaderIndex : undefined,
    };
    for (let i = 0; i < 6; i++) {
      const pt = pointsRaw[i] ?? {};
      slotProps[`point${i + 1}Label`] =
        typeof pt.label === "string" ? pt.label : "";
      slotProps[`point${i + 1}Value`] =
        typeof pt.value === "number" ? pt.value : undefined;
    }
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "chart-line",
      cssAnimationProps: slotProps,
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const CHART_BAR_TPL: SceneTemplate = {
  name: "chart_bar",
  description:
    "P10 cookbook (bar variant) — categorical comparison chart. " +
    "Solo composition. SVG rects reveal from baseline-up via " +
    "v29-barReveal (staggered ~100ms per bar); leader bar is " +
    "accent-coloured. Use when the beat is 'here's the comparison' " +
    "across 3–6 categories.",
  expandToScene: ({ chart = {} }) => {
    const composition: Composition = "solo";
    const ch =
      chart && typeof chart === "object"
        ? (chart as Record<string, unknown>)
        : {};
    const pointsRaw = Array.isArray(ch.points)
      ? (ch.points as Array<{ label?: unknown; value?: unknown }>).slice(0, 6)
      : [];
    const slotProps: Record<string, unknown> = {
      tag: typeof ch.tag === "string" ? ch.tag : "",
      title: typeof ch.title === "string" ? ch.title : "",
      sub: typeof ch.sub === "string" ? ch.sub : "",
      leaderIndex:
        typeof ch.leaderIndex === "number" ? ch.leaderIndex : undefined,
    };
    for (let i = 0; i < 6; i++) {
      const pt = pointsRaw[i] ?? {};
      slotProps[`point${i + 1}Label`] =
        typeof pt.label === "string" ? pt.label : "";
      slotProps[`point${i + 1}Value`] =
        typeof pt.value === "number" ? pt.value : undefined;
    }
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "chart-bar",
      cssAnimationProps: slotProps,
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

// ─── v0.31.0j — P08 Quote Card cookbook templates ────────────────
//
// Two templates closing the Myth-bust spine. Both bind to
// composition: "solo" (full-frame quote takeover) and share the
// `quote: { text, attribution, imageUrl }` input shape. The variant
// is selected by template name:
//
//   - quote_self → cssAnimationId "quote-self" (circular portrait,
//     v29-fadeUp entrance, gold accents). The "trust me" beat —
//     creator's personal verdict.
//   - quote_authority → cssAnimationId "quote-authority" (rounded-
//     square seal, v29-paperDrop on seal + v29-stampSlam on
//     attribution, institutional palette). The "trust them" beat —
//     RBI / SEBI / BIS / published study citation.
//
// `quote.imageUrl` flows into DIFFERENT variant-specific render
// props depending on which template:
//   - quote_self → portraitUrl (semantically: "the photo of the
//     speaker, circular crop")
//   - quote_authority → sealUrl (semantically: "the institution's
//     seal/logo, rounded-square crop")
//
// Same value, different prop names — the render-time card reads the
// prop name its CSS expects. The template name is the disambiguator;
// `quote.imageUrl` itself is variant-agnostic at the wire format.
//
// Why two templates instead of one with a `variant` discriminator:
// same architectural reasoning as P04 / P10 / P12 — the planner-
// side cookbook block lists templates by name, lets the planner
// reach for the right one based on beat intent without a per-
// template branch inside the JSON. Card-level variation (portrait
// shape, motion verbs, palette) is encoded in the two card defs in
// cssAnimationLibrary.ts; this layer just maps names to ids.

const QUOTE_SELF_TPL: SceneTemplate = {
  name: "quote_self",
  description:
    "P08 cookbook (self variant) — creator's personal verdict. Solo " +
    "composition; circular portrait + italic quote + signed " +
    "attribution. Use for 'trust me' beats where the creator is " +
    "speaking in their own voice. Distinct from quote_authority " +
    "(institutional citation).",
  expandToScene: ({ quote = {} }) => {
    const composition: Composition = "solo";
    const q =
      quote && typeof quote === "object"
        ? (quote as Record<string, unknown>)
        : {};
    const attribution =
      q.attribution && typeof q.attribution === "object"
        ? (q.attribution as Record<string, unknown>)
        : {};
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "quote-self",
      cssAnimationProps: {
        quote: typeof q.text === "string" ? q.text : "",
        attrName:
          typeof attribution.name === "string" ? attribution.name : "",
        attrRole:
          typeof attribution.role === "string" ? attribution.role : "",
        // Self variant's URL prop name is `portraitUrl` — the
        // circular-portrait semantic. Authority's prop is `sealUrl`.
        // Both flow from the SAME wire field `quote.imageUrl`; the
        // template name picks which card prop receives it.
        portraitUrl: typeof q.imageUrl === "string" ? q.imageUrl : "",
      },
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const QUOTE_AUTHORITY_TPL: SceneTemplate = {
  name: "quote_authority",
  description:
    "P08 cookbook (authority variant) — institutional citation. " +
    "Solo composition; rounded-square seal + italic quote + " +
    "stampSlam attribution. Use for 'trust them' beats where the " +
    "voice carries institutional standing (RBI, SEBI, BIS, " +
    "published studies, CA citations). Distinct from quote_self " +
    "(creator's personal voice).",
  expandToScene: ({ quote = {} }) => {
    const composition: Composition = "solo";
    const q =
      quote && typeof quote === "object"
        ? (quote as Record<string, unknown>)
        : {};
    const attribution =
      q.attribution && typeof q.attribution === "object"
        ? (q.attribution as Record<string, unknown>)
        : {};
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "quote-authority",
      cssAnimationProps: {
        quote: typeof q.text === "string" ? q.text : "",
        attrName:
          typeof attribution.name === "string" ? attribution.name : "",
        attrRole:
          typeof attribution.role === "string" ? attribution.role : "",
        // Authority variant's URL prop name is `sealUrl` — the
        // institution-logo/seal semantic. Same `quote.imageUrl`
        // wire field as self, different card-side prop name.
        sealUrl: typeof q.imageUrl === "string" ? q.imageUrl : "",
      },
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

// ─── v0.31.0k — P07 Bill / Doc Drop cookbook templates ───────────
//
// Two templates closing the Gyan spine. Both bind to composition:
// "solo" (full-frame document takeover) but take DISTINCT input
// shapes — unlike P08 (one `quote` shape, variant by template name)
// or P10 (one `chart` shape, variant by template name), P07's two
// variants have structurally different content (tabular rows vs
// prose paragraph) and the input shapes reflect that:
//
//   - bill_drop → `bill: { title, items[], total, stamp }`. Items
//     array sliced to 4 and flattened into 4 hardcoded card-prop
//     slots (item1Label..item4Label + item1Value..item4Value)
//     because the bill-drop card's render fn iterates fixed slots
//     (same shape as P02 bullets / P10 chart points).
//   - doc_drop → `doc: { headline, paragraph, byline, date }`.
//     Prose is one field; the `**markdown-light**` syntax for
//     gold-highlighted phrase emphasis is processed inside the
//     card's render fn (renderMarkedProse helper in
//     cssAnimationLibrary.ts), not at the template layer.
//
// Why two distinct input shapes instead of a unified P07 shape:
// the structural difference (table vs prose) is fundamental to the
// cookbook reading, and merging them into one shape would force
// either a discriminator union (awkward in the planner JSON) or a
// permissive shape where half the fields are ignored per variant
// (lossy editor experience). Two clean shapes, two clean
// templates. Same precedent the v27 `data_reveal` vs `enumeration`
// split set — different content, different input shapes.
//
// Both variants flow through to the variant-specific card id
// (bill_drop → "bill-drop" / doc_drop → "doc-drop") which carries
// the actual rendering logic, paperDrop entrance, status-palette
// wiring, content-aware sizing, and XSS-safe inline emphasis
// (doc-drop only).

const BILL_DROP_TPL: SceneTemplate = {
  name: "bill_drop",
  description:
    "P07 cookbook (bill variant) — itemized cost evidence. Solo " +
    "composition; aged-paper card drops in from above with " +
    "v29-paperDrop. Use for 'look what they charged' / 'here's " +
    "the breakdown' beats. Optional verdict stamp at corner.",
  expandToScene: ({ bill = {} }) => {
    const composition: Composition = "solo";
    const b =
      bill && typeof bill === "object"
        ? (bill as Record<string, unknown>)
        : {};
    // Items array: slice to the cookbook's 4-item cap. Each entry
    // becomes a label/value string pair on the card. Empty slots
    // render as nothing (the bill-drop render fn skips rows where
    // both halves are empty).
    const itemsRaw = Array.isArray(b.items) ? b.items : [];
    const items: Array<{ label: string; value: string }> = itemsRaw
      .slice(0, 4)
      .map((entry) => {
        const o =
          entry && typeof entry === "object"
            ? (entry as Record<string, unknown>)
            : {};
        return {
          label: typeof o.label === "string" ? o.label : "",
          value: typeof o.value === "string" ? o.value : "",
        };
      });
    const total =
      b.total && typeof b.total === "object"
        ? (b.total as Record<string, unknown>)
        : {};
    const slotProps: Record<string, unknown> = {
      title: typeof b.title === "string" ? b.title : "",
      totalLabel: typeof total.label === "string" ? total.label : "",
      totalValue: typeof total.value === "string" ? total.value : "",
      stampText: typeof b.stamp === "string" ? b.stamp : "",
    };
    // Flatten items[] into 4 hardcoded card-prop slots. Empty
    // entries beyond items.length default to empty strings — the
    // render fn skips empty slots.
    for (let i = 0; i < 4; i++) {
      slotProps[`item${i + 1}Label`] = items[i]?.label ?? "";
      slotProps[`item${i + 1}Value`] = items[i]?.value ?? "";
    }
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "bill-drop",
      cssAnimationProps: slotProps,
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const DOC_DROP_TPL: SceneTemplate = {
  name: "doc_drop",
  description:
    "P07 cookbook (doc variant) — newspaper-style citation. Solo " +
    "composition; aged-paper card drops in from above with " +
    "v29-paperDrop. Fraunces serif headline + Manrope prose " +
    "paragraph with ONE phrase highlighted in gold via " +
    "`**markdown-light**` syntax + byline/date footer. Use for " +
    "'this was reported' / 'regulator said' citation beats.",
  expandToScene: ({ doc = {} }) => {
    const composition: Composition = "solo";
    const d =
      doc && typeof doc === "object"
        ? (doc as Record<string, unknown>)
        : {};
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "doc-drop",
      cssAnimationProps: {
        headline: typeof d.headline === "string" ? d.headline : "",
        // Paragraph passes through unchanged at the template
        // layer; the doc-drop card's render fn invokes
        // renderMarkedProse to escape HTML and convert
        // `**phrase**` to `<mark>phrase</mark>`.
        paragraph: typeof d.paragraph === "string" ? d.paragraph : "",
        byline: typeof d.byline === "string" ? d.byline : "",
        date: typeof d.date === "string" ? d.date : "",
      },
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

// ─── v0.31.0l — P05 cookbook Z-stack templates ───────────────────
//
// Two templates that close the first of Festival (T3)'s two missing
// patterns (the other being P03, shipping in v0.31.0m). Both bind to
// composition: "solo" — full-frame Z-stack takeover — and flow into
// the variant-specific card id (zstack_picks → "zstack-picks" /
// zstack_calendar → "zstack-calendar") which carries the actual
// rendering logic: depth-offset positioning, staggered barReveal
// entrance (0.3s / 0.45s / 0.6s bottom-to-top), post-entry leader
// pulse, status-palette wiring on the leader card only.
//
// The cookbook's rule of three is STRICT — exactly 3 sub-cards per
// stack. The templates slice the incoming `picks` / `events` arrays
// to the first 3 entries and flatten them into 3 hardcoded card-
// prop slot triples (pickNBrand/Product/Value/Rating for picks;
// calNName/Date/Bump for calendar). Empty trailing slots render as
// nothing in the card layer (graceful drop on partial input — see
// the render fn skip rules in cssAnimationLibrary.ts).
//
// Distinct input shapes per variant (`zstackPicks` for product
// cards with 4 content fields each; `zstackCalendar` for event
// cards with 3 content fields each). Same precedent v0.27 set with
// `data_reveal` vs `enumeration` and v0.31.0k set with `bill_drop`
// vs `doc_drop` — different content shape, different input shape,
// no awkward unified union.
//
// Leader contract: the LAST entry in the array is the LEADER — the
// top card in the visual stack with the gold accent ring and post-
// entry pulse. The planner emits arrays with the leader LAST; the
// editor labels slot 3 as "(top — leader)"; the card's render fn
// maps slot 3 to .pos-front. This non-obvious mapping (human
// reading order is top-to-bottom but the visual stack is bottom-
// to-top) is the most important contract to document for both
// human authors and AI emission. Both surfaces call it out
// explicitly.

const ZSTACK_PICKS_TPL: SceneTemplate = {
  name: "zstack_picks",
  description:
    "P05 cookbook (picks variant) — 3 product picks Z-stacked. " +
    "Solo composition; cards reveal from below with 150ms stagger, " +
    "bottom first. Top card is the leader (accent ring + pulse). " +
    "Each card: brand, product, value, 1-5 star rating. Use for " +
    "'best buys' / 'shortlist' / 'options' beats.",
  expandToScene: ({ zstackPicks = {} }) => {
    const composition: Composition = "solo";
    const z =
      zstackPicks && typeof zstackPicks === "object"
        ? (zstackPicks as Record<string, unknown>)
        : {};
    // Picks array: slice to the cookbook's strict 3-entry cap.
    // Each entry becomes a content quartet (brand/product/value/
    // rating) flattened into 4 hardcoded card-prop slots per
    // sub-card. Empty trailing slots render as nothing (the
    // zstack-picks render fn skips sub-cards where every content
    // half is empty).
    const picksRaw = Array.isArray(z.picks) ? z.picks : [];
    const picks: Array<{
      brand: string;
      product: string;
      value: string;
      rating: number;
    }> = picksRaw.slice(0, 3).map((entry) => {
      const o =
        entry && typeof entry === "object"
          ? (entry as Record<string, unknown>)
          : {};
      const ratingRaw = o.rating;
      let rating: number;
      if (typeof ratingRaw === "number" && Number.isFinite(ratingRaw)) {
        rating = ratingRaw;
      } else if (typeof ratingRaw === "string") {
        const parsed = parseInt(ratingRaw, 10);
        rating = Number.isFinite(parsed) ? parsed : 0;
      } else {
        rating = 0;
      }
      return {
        brand: typeof o.brand === "string" ? o.brand : "",
        product: typeof o.product === "string" ? o.product : "",
        value: typeof o.value === "string" ? o.value : "",
        rating,
      };
    });
    const slotProps: Record<string, unknown> = {
      eyebrow: typeof z.eyebrow === "string" ? z.eyebrow : "",
    };
    // Flatten picks[] into 3 hardcoded card-prop slot quartets.
    // Slot 3 (the LAST entry in the array) is the leader; the
    // planner orders the array so the leader sits last.
    for (let i = 0; i < 3; i++) {
      slotProps[`pick${i + 1}Brand`] = picks[i]?.brand ?? "";
      slotProps[`pick${i + 1}Product`] = picks[i]?.product ?? "";
      slotProps[`pick${i + 1}Value`] = picks[i]?.value ?? "";
      slotProps[`pick${i + 1}Rating`] = picks[i]?.rating ?? 0;
    }
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "zstack-picks",
      cssAnimationProps: slotProps,
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const ZSTACK_CALENDAR_TPL: SceneTemplate = {
  name: "zstack_calendar",
  description:
    "P05 cookbook (calendar variant) — 3 events Z-stacked. Solo " +
    "composition; cards reveal from below with 150ms stagger, " +
    "bottom first. Top card is the nearest event (leader, accent " +
    "ring + pulse). Each card: event name, date, optional " +
    "price-bump %. Use for 'next 3 muhurats' / 'upcoming buying " +
    "season' / 'festival calendar' beats.",
  expandToScene: ({ zstackCalendar = {} }) => {
    const composition: Composition = "solo";
    const z =
      zstackCalendar && typeof zstackCalendar === "object"
        ? (zstackCalendar as Record<string, unknown>)
        : {};
    // Events array: slice to the cookbook's strict 3-entry cap.
    // Each entry becomes a content triple (name/date/bump)
    // flattened into 3 hardcoded card-prop slots per sub-card.
    const eventsRaw = Array.isArray(z.events) ? z.events : [];
    const events: Array<{
      name: string;
      date: string;
      bump: string;
    }> = eventsRaw.slice(0, 3).map((entry) => {
      const o =
        entry && typeof entry === "object"
          ? (entry as Record<string, unknown>)
          : {};
      return {
        name: typeof o.name === "string" ? o.name : "",
        date: typeof o.date === "string" ? o.date : "",
        bump: typeof o.bump === "string" ? o.bump : "",
      };
    });
    const slotProps: Record<string, unknown> = {
      eyebrow: typeof z.eyebrow === "string" ? z.eyebrow : "",
    };
    // Flatten events[] into 3 hardcoded card-prop slot triples.
    // Slot 3 (LAST in array) is the leader.
    for (let i = 0; i < 3; i++) {
      slotProps[`cal${i + 1}Name`] = events[i]?.name ?? "";
      slotProps[`cal${i + 1}Date`] = events[i]?.date ?? "";
      slotProps[`cal${i + 1}Bump`] = events[i]?.bump ?? "";
    }
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "zstack-calendar",
      cssAnimationProps: slotProps,
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

// ─── v0.29.0q — Asset-emitting templates ─────────────────────────
//
// Six templates that close the v28/v29 cookbook gap where no
// template emitted ai_image / stock_image / ai_video / stock_video.
// Stage 1 planner can now ASK for asset-bearing panes; Stage 2's
// asset-prompt planner finds them and sharpens the prompts.
//
// Each takes an optional assetHint / searchHint:
//   - When provided: imagePrompt / videoPrompt / stockSearchQuery
//     is seeded directly with the AI's hint, *Source = "heuristic".
//     Stage 2 can later upgrade the source to "ai" via
//     applyAssetPrompts (the v0.16 path).
//   - When absent: pane ships with no persisted prompt. v0.29.0p
//     PaneAssetUpload's runtime fallback computes a heuristic at
//     render time from scene.visualBrief, so the empty state is
//     never blank.
//
// Mood / captionPosition: editorial / lower across the board. Asset
// panes don't need the poster-vs-darkroom mood machinery the hero
// templates use — the asset itself carries the visual weight, and
// the editorial mood lets the React caption overlay paint normally.
//
// Why these six and not other shapes:
//   - Three solo (bg_*) cover full-bleed: most common when the
//     asset IS the visual (chart, product, place).
//   - One split_vertical (split_speaker_assetimage) covers
//     "speaker explains a thing while you see it" — the workhorse
//     pattern for educational reels.
//   - One pip_top_right (pip_master_assetimage) covers "speaker
//     mostly fills the frame, asset is a corner reference."
//   - Image vs video splits are explicit because Sora / Veo are
//     more expensive than Midjourney; the planner should ask for
//     video deliberately, not as a default.
//
// Stock vs AI splits follow the v0.27.8 v26 guidance: stock for
// real-world things (landmarks, news footage, real people); AI for
// niche-styled product shots, abstract scenes, charts.

const BG_AI_IMAGE: SceneTemplate = {
  name: "bg_ai_image",
  description:
    "Full-bleed AI-generated image (product, chart, place, infographic).",
  expandToScene: ({ assetHint }) => {
    const composition: Composition = "solo";
    const primary: VisualSource = { kind: "ai_image" };
    if (typeof assetHint === "string" && assetHint.trim()) {
      primary.imagePrompt = assetHint.trim();
      primary.imagePromptSource = "heuristic";
    }
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const BG_STOCK_IMAGE: SceneTemplate = {
  name: "bg_stock_image",
  description:
    "Full-bleed stock image (real photo, landmark, news, recognizable place).",
  expandToScene: ({ searchHint }) => {
    const composition: Composition = "solo";
    const primary: VisualSource = { kind: "stock_image" };
    if (typeof searchHint === "string" && searchHint.trim()) {
      primary.stockSearchQuery = searchHint.trim();
      primary.stockSearchQuerySource = "heuristic";
    }
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const BG_AI_VIDEO: SceneTemplate = {
  name: "bg_ai_video",
  description:
    "Full-bleed AI-generated b-roll (process motion, ambient, demonstrative).",
  expandToScene: ({ assetHint }) => {
    const composition: Composition = "solo";
    const primary: VisualSource = { kind: "ai_video" };
    if (typeof assetHint === "string" && assetHint.trim()) {
      primary.videoPrompt = assetHint.trim();
      primary.videoPromptSource = "heuristic";
    }
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const BG_STOCK_VIDEO: SceneTemplate = {
  name: "bg_stock_video",
  description:
    "Full-bleed stock video (real footage, motion of a real place / event).",
  expandToScene: ({ searchHint }) => {
    const composition: Composition = "solo";
    const primary: VisualSource = { kind: "stock_video" };
    if (typeof searchHint === "string" && searchHint.trim()) {
      primary.stockSearchQuery = searchHint.trim();
      primary.stockSearchQuerySource = "heuristic";
    }
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const SPLIT_SPEAKER_ASSETIMAGE: SceneTemplate = {
  name: "split_speaker_assetimage",
  description:
    "Split-vertical: master video (speaker) on left, AI image on right.",
  expandToScene: ({ assetHint }) => {
    const composition: Composition = "split_vertical";
    const primary: VisualSource = { kind: "master_video" };
    const secondary: VisualSource = { kind: "ai_image" };
    if (typeof assetHint === "string" && assetHint.trim()) {
      secondary.imagePrompt = assetHint.trim();
      secondary.imagePromptSource = "heuristic";
    }
    return {
      composition,
      primary,
      secondary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const PIP_MASTER_ASSETIMAGE: SceneTemplate = {
  name: "pip_master_assetimage",
  description:
    "PIP top-right: master video fills frame, AI image in the corner.",
  expandToScene: ({ assetHint }) => {
    const composition: Composition = "pip_top_right";
    const primary: VisualSource = { kind: "master_video" };
    const secondary: VisualSource = { kind: "ai_image" };
    if (typeof assetHint === "string" && assetHint.trim()) {
      secondary.imagePrompt = assetHint.trim();
      secondary.imagePromptSource = "heuristic";
    }
    return {
      composition,
      primary,
      secondary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

// ─── v0.31.0m — P03 PIP Speaker contextual variants ──────────────
//
// Three thin wrappers around PIP_MASTER_ASSETIMAGE, each seeding
// a distinct `pipContext` literal on the secondary VisualSource.
// Renderer + baseStyles handle the visual treatment delta — the
// templates themselves are deliberately minimal (composition,
// pane shapes, mood/captionPosition match the neutral default).
//
// Variant choice == template choice. There is no inline-editor
// surface for `pipContext` — switching context means switching
// templates via the kind picker. Same source-of-truth pattern as
// every other discrete-variant cookbook phase (P04 / P05 / P07 /
// P08 / P10 / P12).

const PIP_MASTER_NEWS: SceneTemplate = {
  name: "pip_master_news",
  description:
    "P03 cookbook (news context) — PIP composition with corner " +
    "thumbnail treated as a newspaper clipping (sepia, grain, hard " +
    "border, slight rotation). Use for news / article / archive " +
    "beats where the corner image is news context.",
  expandToScene: ({ assetHint }) => {
    const composition: Composition = "pip_top_right";
    const primary: VisualSource = { kind: "master_video" };
    const secondary: VisualSource = {
      kind: "ai_image",
      pipContext: "news",
    };
    if (typeof assetHint === "string" && assetHint.trim()) {
      secondary.imagePrompt = assetHint.trim();
      secondary.imagePromptSource = "heuristic";
    }
    return {
      composition,
      primary,
      secondary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const PIP_MASTER_FESTIVAL: SceneTemplate = {
  name: "pip_master_festival",
  description:
    "P03 cookbook (festival context) — PIP composition with corner " +
    "thumbnail treated as a festive photo (warm saturation, gold " +
    "border with corner accents, inner glow). Use for festival / " +
    "muhurat / celebration beats.",
  expandToScene: ({ assetHint }) => {
    const composition: Composition = "pip_top_right";
    const primary: VisualSource = { kind: "master_video" };
    const secondary: VisualSource = {
      kind: "ai_image",
      pipContext: "festival",
    };
    if (typeof assetHint === "string" && assetHint.trim()) {
      secondary.imagePrompt = assetHint.trim();
      secondary.imagePromptSource = "heuristic";
    }
    return {
      composition,
      primary,
      secondary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const PIP_MASTER_LIFESTYLE: SceneTemplate = {
  name: "pip_master_lifestyle",
  description:
    "P03 cookbook (lifestyle context) — PIP composition with corner " +
    "thumbnail treated as a clean modern photo (bone border, soft " +
    "shadow, no filter). Use for product / lifestyle / model-shot " +
    "beats. The most restrained P03 variant.",
  expandToScene: ({ assetHint }) => {
    const composition: Composition = "pip_top_right";
    const primary: VisualSource = { kind: "master_video" };
    const secondary: VisualSource = {
      kind: "ai_image",
      pipContext: "lifestyle",
    };
    if (typeof assetHint === "string" && assetHint.trim()) {
      secondary.imagePrompt = assetHint.trim();
      secondary.imagePromptSource = "heuristic";
    }
    return {
      composition,
      primary,
      secondary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

// ─── v0.31.0n — P09 Timeline cookbook templates ───────────────────
//
// Two templates sharing the `timeline: { tag, title, sub, points[] }`
// input shape. Variant selected by template name (mirroring the P10
// chart_line / chart_bar pattern). The card-level variation —
// small filled dots + Fraunces italic captions for years; ringed
// dots + Manrope descriptions + arrow polygons between stages for
// process — is encoded in the two card defs in
// cssAnimationLibrary.ts. This layer flattens `points[]` (an array
// of `{ label, sub }`) into the 3 hardcoded slot props the
// renderer + inline editor consume (point1Label/point1Sub through
// point3Label/point3Sub). Same flatten pattern P10 set with
// `chart.points[]` → 6 slots; scaled down here to 3 (cookbook rule
// of three).

const TIMELINE_YEARS_TPL: SceneTemplate = {
  name: "timeline_years",
  description:
    "P09 cookbook (years variant) — historical chronology. Solo " +
    "composition, fixed 3-dot horizontal timeline. SVG line draws " +
    "itself left-to-right via v29-draw; dots fade in as the line " +
    "passes; each dot carries a large Anton year above + small " +
    "Fraunces italic caption below. Use for 'history of [X]' / " +
    "'3 turning points' beats — historical-context arcs.",
  expandToScene: ({ timeline = {} }) => {
    const composition: Composition = "solo";
    const tl =
      timeline && typeof timeline === "object"
        ? (timeline as Record<string, unknown>)
        : {};
    const pointsRaw = Array.isArray(tl.points)
      ? (tl.points as Array<{ label?: unknown; sub?: unknown }>).slice(0, 3)
      : [];
    // Flatten points[] into the 3 hardcoded slot props. Empty
    // trailing entries leave slots undefined; the renderer drops
    // them gracefully (the line still draws full-width). Mirrors
    // the P10 chart flatten pattern, scaled down to 3 slots.
    const slotProps: Record<string, unknown> = {
      tag: typeof tl.tag === "string" ? tl.tag : "",
      title: typeof tl.title === "string" ? tl.title : "",
      sub: typeof tl.sub === "string" ? tl.sub : "",
    };
    for (let i = 0; i < 3; i++) {
      const pt = pointsRaw[i] ?? {};
      slotProps[`point${i + 1}Label`] =
        typeof pt.label === "string" ? pt.label : "";
      slotProps[`point${i + 1}Sub`] =
        typeof pt.sub === "string" ? pt.sub : "";
    }
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "timeline-years",
      cssAnimationProps: slotProps,
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const TIMELINE_PROCESS_TPL: SceneTemplate = {
  name: "timeline_process",
  description:
    "P09 cookbook (process variant) — workflow steps. Solo " +
    "composition, fixed 3-stage horizontal timeline with small " +
    "arrow polygons between stages. Gold-ringed dots, Anton step " +
    "names above + Manrope descriptions below. Use for " +
    "'deposit → make → deliver' style sequential-process beats.",
  expandToScene: ({ timeline = {} }) => {
    const composition: Composition = "solo";
    const tl =
      timeline && typeof timeline === "object"
        ? (timeline as Record<string, unknown>)
        : {};
    const pointsRaw = Array.isArray(tl.points)
      ? (tl.points as Array<{ label?: unknown; sub?: unknown }>).slice(0, 3)
      : [];
    const slotProps: Record<string, unknown> = {
      tag: typeof tl.tag === "string" ? tl.tag : "",
      title: typeof tl.title === "string" ? tl.title : "",
      sub: typeof tl.sub === "string" ? tl.sub : "",
    };
    for (let i = 0; i < 3; i++) {
      const pt = pointsRaw[i] ?? {};
      slotProps[`point${i + 1}Label`] =
        typeof pt.label === "string" ? pt.label : "";
      slotProps[`point${i + 1}Sub`] =
        typeof pt.sub === "string" ? pt.sub : "";
    }
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "timeline-process",
      cssAnimationProps: slotProps,
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

// ── v0.31.0o — P06 cookbook phone-mockup templates ───────────────
//
// Two templates covering the cookbook's P06 full-frame-phone
// pattern. Both bind to composition: "solo" — the portrait phone
// fills the scene. Variant identity — generic app screen vs
// WhatsApp-style chat — is encoded in the two card defs in
// cssAnimationLibrary.ts. This layer flattens the input arrays
// (rows[] for app; messages[] for chat) into the hardcoded slot
// props the renderer + inline editor consume (row1Icon/row1Label/
// row1Value through row4 for app; msg1Sender/msg1Text/msg1Time
// through msg5 for chat). Same flatten pattern P07 / P09 / P10
// set with their per-template flatten loops.

const PHONE_APP_TPL: SceneTemplate = {
  name: "phone_app",
  description:
    "P06 cookbook (app variant) — full-frame phone with generic " +
    "app screen. Status bar + eyebrow + Anton title + 3-4 content " +
    "rows (icon + label + value) + optional gold CTA button. Solo " +
    "composition. Phone drops in via v29-paperDrop with overshoot; " +
    "rows stagger via v29-fadeUp. Use for product-demo / dashboard " +
    "/ app-feature beats — app dashboard demos, generic " +
    "financial-rate dashboards, banking-app mockups. Distinct from " +
    "anchored_miniphone (corner overlay variant).",
  expandToScene: ({ phoneApp = {} }) => {
    const composition: Composition = "solo";
    const pa =
      phoneApp && typeof phoneApp === "object"
        ? (phoneApp as Record<string, unknown>)
        : {};
    const rowsRaw = Array.isArray(pa.rows)
      ? (pa.rows as Array<{
          icon?: unknown;
          label?: unknown;
          value?: unknown;
        }>).slice(0, 4)
      : [];
    // Flatten rows[] into the 4 hardcoded slot props. Empty
    // trailing entries leave slots undefined; the renderer drops
    // them gracefully (the CTA still renders independently).
    // Same flatten pattern P07 bill uses for items[] → 4 slots.
    const slotProps: Record<string, unknown> = {
      eyebrow: typeof pa.eyebrow === "string" ? pa.eyebrow : "",
      title: typeof pa.title === "string" ? pa.title : "",
      ctaText: typeof pa.ctaText === "string" ? pa.ctaText : "",
    };
    for (let i = 0; i < 4; i++) {
      const r = rowsRaw[i] ?? {};
      slotProps[`row${i + 1}Icon`] = typeof r.icon === "string" ? r.icon : "";
      slotProps[`row${i + 1}Label`] =
        typeof r.label === "string" ? r.label : "";
      slotProps[`row${i + 1}Value`] =
        typeof r.value === "string" ? r.value : "";
    }
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "phone-app",
      cssAnimationProps: slotProps,
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

const PHONE_CHAT_TPL: SceneTemplate = {
  name: "phone_chat",
  description:
    "P06 cookbook (chat variant) — full-frame phone with WhatsApp-" +
    "style chat. Contact header (avatar derived from first letter " +
    "of name + Manrope name) + 3-5 alternating chat bubbles " +
    "(sender = me / them) + per-message timestamps. Solo " +
    "composition. Phone drops in via v29-paperDrop; messages " +
    "stagger via v29-fadeUp. Use for screenshot-style 'they texted " +
    "me' / 'the customer said' / 'the scammer said' beats — " +
    "myth-bust correction citations, news-style chat-snapshot " +
    "evidence.",
  expandToScene: ({ phoneChat = {} }) => {
    const composition: Composition = "solo";
    const pc =
      phoneChat && typeof phoneChat === "object"
        ? (phoneChat as Record<string, unknown>)
        : {};
    const msgsRaw = Array.isArray(pc.messages)
      ? (pc.messages as Array<{
          sender?: unknown;
          text?: unknown;
          time?: unknown;
        }>).slice(0, 5)
      : [];
    // Flatten messages[] into the 5 hardcoded slot props. Sender
    // is normalised to "me" or "them" at the renderer layer
    // (any non-"me" value renders as "them"); we preserve the
    // raw string here so the editor can round-trip the user's
    // choice without coercion.
    const slotProps: Record<string, unknown> = {
      contactName:
        typeof pc.contactName === "string" ? pc.contactName : "",
    };
    for (let i = 0; i < 5; i++) {
      const m = msgsRaw[i] ?? {};
      slotProps[`msg${i + 1}Sender`] =
        typeof m.sender === "string" ? m.sender : "";
      slotProps[`msg${i + 1}Text`] = typeof m.text === "string" ? m.text : "";
      slotProps[`msg${i + 1}Time`] = typeof m.time === "string" ? m.time : "";
    }
    const primary: VisualSource = {
      kind: "css_animation",
      cssAnimationId: "phone-chat",
      cssAnimationProps: slotProps,
    };
    return {
      composition,
      primary,
      mood: "editorial",
      captionPosition: "lower",
    };
  },
};

// ─── Registry + helpers ──────────────────────────────────────────

export const SCENE_TEMPLATES: Record<SceneTemplateName, SceneTemplate> = {
  hero_statement: HERO_STATEMENT,
  data_reveal: DATA_REVEAL,
  comparison: COMPARISON,
  lower_third_caption: LOWER_THIRD_CAPTION,
  cinematic_quote: CINEMATIC_QUOTE,
  // v0.28.0a — anchored overlay templates.
  anchored_statbadge: ANCHORED_STATBADGE_TPL,
  anchored_sticker: ANCHORED_STICKER_TPL,
  anchored_stamp: ANCHORED_STAMP_TPL,
  // v0.28.0b — remaining 5 anchored overlay templates.
  anchored_infocard: ANCHORED_INFOCARD_TPL,
  anchored_polaroid: ANCHORED_POLAROID_TPL,
  anchored_miniphone: ANCHORED_MINIPHONE_TPL,
  anchored_coinstack: ANCHORED_COINSTACK_TPL,
  anchored_scroll: ANCHORED_SCROLL_TPL,
  // v0.29.0c — first cookbook patterns.
  bigstat_takeover: BIGSTAT_TAKEOVER_TPL,
  stamp_verdict: STAMP_VERDICT_TPL,
  // v0.29.0e — P02 Speaker + Bottom Panel cookbook patterns.
  bottom_panel_math: BOTTOM_PANEL_MATH_TPL,
  bottom_panel_bullets: BOTTOM_PANEL_BULLETS_TPL,
  // v0.31.0a — P04 Side-by-side cookbook patterns. Both bind to
  // composition: "split_vertical" with per-pane card instances.
  // Cookbook redirects v29 comparison reels away from the legacy
  // `comparison` template to these two — see the v29 prompt body
  // gating in buildV29PromptBody. The legacy `comparison` stays
  // registered for v27/v28 byte-stability.
  sidebyside_numbers: SIDEBYSIDE_NUMBERS_TPL,
  sidebyside_proscons: SIDEBYSIDE_PROSCONS_TPL,
  // v0.31.0h — P12 Solution Card cookbook patterns. Both bind to
  // composition: "solo". Cookbook closing-beat slot for Gyan
  // (price preferred) and Festival (date preferred); optional CTA
  // for News / Myth-bust reels. "One P12 per reel" is a planner-
  // side rule, not enforced here.
  solution_price: SOLUTION_PRICE_TPL,
  solution_date: SOLUTION_DATE_TPL,
  // v0.31.0i — P10 Chart Reveal cookbook patterns. Both bind to
  // composition: "solo" — full-frame data-evidence beat. Unlocks
  // P10 for News (T2) and Myth-bust (T5) reel templates. Both
  // share the `chart: { tag, title, sub, points[], leaderIndex }`
  // input shape; variant is selected by template name.
  chart_line: CHART_LINE_TPL,
  chart_bar: CHART_BAR_TPL,
  // v0.31.0j — P08 Quote Card cookbook patterns. Both bind to
  // composition: "solo" — full-frame quote takeover. Both share the
  // `quote: { text, attribution, imageUrl }` input shape; the
  // variant is selected by template name. quote_self uses the
  // QUOTE_SELF card (circular portrait, fadeUp throughout, gold
  // accents). quote_authority uses the QUOTE_AUTHORITY card
  // (rounded-square seal, paperDrop on seal + stampSlam on
  // attribution, institutional palette). Closes the Myth-bust
  // spine — that reel template becomes the FIRST fully spine-
  // complete cookbook template with this phase.
  quote_self: QUOTE_SELF_TPL,
  quote_authority: QUOTE_AUTHORITY_TPL,
  // v0.31.0k — P07 cookbook bill / doc drop patterns. Both bind to
  // composition: "solo". Bill variant uses the BILL_DROP card
  // (aged-paper itemized rows, paperDrop entrance, optional corner
  // stamp). Doc variant uses the DOC_DROP card (aged-paper
  // newspaper clipping, Fraunces headline, prose with
  // `**markdown-light**` gold-highlighted phrase, byline/date
  // footer). Closes the Gyan spine — that reel template becomes
  // the THIRD fully spine-complete cookbook template with this
  // phase (alongside Comparison since v0.31.0a and Myth-bust
  // since v0.31.0j).
  bill_drop: BILL_DROP_TPL,
  doc_drop: DOC_DROP_TPL,
  // v0.31.0l — P05 cookbook Z-stack patterns. Both bind to
  // composition: "solo". Picks variant uses the ZSTACK_PICKS card
  // (3 product cards stacked with depth offset, brand/product/
  // value/star-rating per card, leader at top with gold accent
  // ring + post-entry pulse). Calendar variant uses the
  // ZSTACK_CALENDAR card (3 event cards with date hero + name +
  // optional bump-% pill badge, leader is the nearest event).
  // Both share the strict rule-of-three discipline and the
  // leader-is-LAST contract — the LAST entry in the array is the
  // top of the visual stack (the leader). Festival (T3) reel
  // template gains 4/5 spine-complete status with this phase; the
  // remaining P03 contextual variants ship in v0.31.0m to
  // spine-complete Festival AND News (T2) simultaneously.
  zstack_picks: ZSTACK_PICKS_TPL,
  zstack_calendar: ZSTACK_CALENDAR_TPL,
  // v0.29.0q — Asset-emitting templates. Closes the v28/v29 gap
  // where no cookbook template could request ai_image / stock_image
  // / ai_video / stock_video panes. Gated to v28+v29 in the planner
  // prompt body; the registry entry is shared so parseV27Plan
  // recognizes the names regardless of format version (a v27 piece
  // that somehow received a bg_* template would warn-and-fallback
  // to hero_statement via the v28 unknown-template branch — but the
  // v27 prompt never offers them, so this never happens in practice).
  bg_ai_image: BG_AI_IMAGE,
  bg_stock_image: BG_STOCK_IMAGE,
  bg_ai_video: BG_AI_VIDEO,
  bg_stock_video: BG_STOCK_VIDEO,
  split_speaker_assetimage: SPLIT_SPEAKER_ASSETIMAGE,
  pip_master_assetimage: PIP_MASTER_ASSETIMAGE,
  // v0.31.0m — P03 PIP Speaker contextual variants. Three thin
  // wrappers around PIP_MASTER_ASSETIMAGE; each seeds a distinct
  // pipContext on the secondary VisualSource. Variant choice ==
  // template choice (no inline-editor surface). Together with
  // pip_master_assetimage (neutral default) the planner has four
  // pip-composition templates to pick from. News + Festival reel
  // templates become spine-complete with this phase.
  pip_master_news: PIP_MASTER_NEWS,
  pip_master_festival: PIP_MASTER_FESTIVAL,
  pip_master_lifestyle: PIP_MASTER_LIFESTYLE,
  // v0.31.0n — P09 cookbook timeline patterns. Both bind to
  // composition: "solo" — full-frame wide-but-short horizontal
  // timeline. Years variant for historical chronology (3 dates
  // with Anton year hero + Fraunces italic caption); process
  // variant for workflow steps (3 stages with ringed dots + Anton
  // step name + Manrope description + arrow polygons cuing
  // directional flow). Both share the strict 3-slot discipline
  // and the `timeline: { tag, title, sub, points[] }` input shape.
  // No spine-completion stakes — P09 has no ★ in cookbook decision
  // matrix; rounds out the cookbook's quantitative/comparative
  // pattern set with a chronological pattern. Post-0n only P06
  // phone-mockup-full remains before the v0.31.0p reel-template
  // blueprints payoff.
  timeline_years: TIMELINE_YEARS_TPL,
  timeline_process: TIMELINE_PROCESS_TPL,
  // v0.31.0o — P06 phone-mockup templates.
  phone_app: PHONE_APP_TPL,
  phone_chat: PHONE_CHAT_TPL,
};

/** Canonical order — used by the prompt section in v0.27.6b. */
const TEMPLATE_ORDER: readonly SceneTemplateName[] = [
  "hero_statement",
  "data_reveal",
  "comparison",
  "lower_third_caption",
  "cinematic_quote",
  // v0.28.0a — appended at the end so existing prompt examples
  // (which iterate the v0.27.6b order) are unaffected. The v28
  // prompt rewrite (v0.28.0c) will reorder if needed.
  "anchored_statbadge",
  "anchored_sticker",
  "anchored_stamp",
  // v0.28.0b — remaining 5 anchored overlay templates appended in
  // their classifier-priority order (polaroid first → coinstack →
  // infocard → scroll → miniphone). Same "appended at the end"
  // contract; the v0.28.0c planner prompt rewrite will revisit
  // canonical ordering.
  "anchored_polaroid",
  "anchored_coinstack",
  "anchored_infocard",
  "anchored_scroll",
  "anchored_miniphone",
  // v0.29.0c — cookbook patterns appended in cookbook ordering
  // (P01 then P11). v29 prompt body wraps this list and gates
  // cookbook templates to v29 pieces only; v27/v28 prompts continue
  // to see the v28-and-earlier subset.
  "bigstat_takeover",
  "stamp_verdict",
  // v0.29.0e — P02 cookbook patterns. Appended after the v0.29.0c
  // entries in the cookbook ordering (P02 follows P01/P11 in the
  // cookbook source).
  "bottom_panel_math",
  "bottom_panel_bullets",
  // v0.31.0a — P04 cookbook side-by-side patterns. Appended after
  // P02 in cookbook ordering (P04 follows P02 in the cookbook
  // source). Surfaced by the v29 prompt body via the cookbook
  // block; v27/v28 prompt bodies continue to surface only the
  // pre-v29 template set + the v0.29.0q asset-emitting templates
  // (which are also visible to v28).
  "sidebyside_numbers",
  "sidebyside_proscons",
  // v0.31.0h — P12 cookbook solution-card patterns. Appended after
  // P04 in cookbook ordering. Surfaced by the v29 prompt body via
  // the cookbook block (v27/v28 don't see these — solo-composition
  // cookbook cards are formatVersions: ["v29"] only).
  "solution_price",
  "solution_date",
  // v0.31.0i — P10 cookbook chart-reveal patterns. Appended after
  // P12 in the cookbook spine ordering. v29-only (formatVersions:
  // ["v29"] on the cards). Surfaced by the v29 prompt body's
  // cookbook block; v27/v28 prompts don't see these.
  "chart_line",
  "chart_bar",
  // v0.31.0j — P08 cookbook quote-card patterns. Appended after
  // P10 in the cookbook spine ordering. v29-only (formatVersions:
  // ["v29"] on the cards). Surfaced by the v29 prompt body's
  // cookbook block; v27/v28 prompts don't see these.
  "quote_self",
  "quote_authority",
  // v0.31.0k — P07 cookbook bill / doc drop patterns. Appended
  // after P08 in the cookbook spine ordering. v29-only
  // (formatVersions: ["v29"] on the cards). Surfaced by the v29
  // prompt body's cookbook block; v27/v28 prompts don't see
  // these. Closes the Gyan spine.
  "bill_drop",
  "doc_drop",
  // v0.31.0l — P05 cookbook Z-stack patterns. Appended after P07
  // in the cookbook spine ordering. v29-only (formatVersions:
  // ["v29"] on the cards). Surfaced by the v29 prompt body's
  // cookbook block; v27/v28 prompts don't see these. Festival (T3)
  // gains 4/5 spine-complete status — only P03 remains for
  // Festival, shipping in v0.31.0m.
  "zstack_picks",
  "zstack_calendar",
  // v0.29.0q — Asset-emitting templates appended last. Order
  // within the group: image variants before video variants
  // (Midjourney generations are cheaper / more reliable than
  // Sora / Veo, so the planner should default to images);
  // background before split before pip (full-bleed is the most
  // common shape, then split, then pip). These are surfaced
  // only by the v28 / v29 prompt bodies.
  "bg_ai_image",
  "bg_stock_image",
  "bg_ai_video",
  "bg_stock_video",
  "split_speaker_assetimage",
  "pip_master_assetimage",
  // v0.31.0m — P03 PIP Speaker contextual variants appended after
  // pip_master_assetimage so the picker order follows the neutral
  // default with its three contextual siblings. The cookbook
  // recommends the typed variants when context is identifiable
  // (news / festival / lifestyle) and falls back to
  // pip_master_assetimage when context is ambiguous or general.
  "pip_master_news",
  "pip_master_festival",
  "pip_master_lifestyle",
  // v0.31.0n — P09 cookbook timeline patterns appended after the
  // P03 contextual triplet (the last v0.31.0m additions). Both are
  // v29-only (formatVersions: ["v29"] on the cards). Surfaced by
  // the v29 prompt body's cookbook block. NO spine-completion
  // stakes — P09 rounds out the cookbook catalogue (the natural
  // fit for chronological / sequential beats). Post-0n only P06
  // remains before the v0.31.0p reel-template blueprints payoff.
  "timeline_years",
  "timeline_process",
  // v0.31.0o — P06 cookbook phone-mockup templates appended after
  // P09 in cookbook ordering. Both are v29-only (formatVersions:
  // ["v29"] on the cards). Surfaced by the v29 prompt body's
  // cookbook block. NO spine-completion stakes — P06 has NO ★ in
  // cookbook decision matrix; rounds out the cookbook catalogue
  // (the natural fit for product-demo / app-screenshot beats AND
  // chat-screenshot citation beats). 🎯 CATALOGUE COMPLETE — all
  // 12 cookbook patterns delivered (23 templates across 12
  // patterns); only v0.31.0p (reel-template blueprints payoff)
  // remains.
  "phone_app",
  "phone_chat",
] as const;

export function listSceneTemplates(): readonly SceneTemplate[] {
  return TEMPLATE_ORDER.map((name) => SCENE_TEMPLATES[name]);
}

/** Shorthand. Throws if the name isn't a known template — caller
 *  should validate before calling. */
export function expandTemplate(
  name: SceneTemplateName,
  inputs: TemplateInputs,
): ExpandedSceneFields {
  const tpl = SCENE_TEMPLATES[name];
  if (!tpl) {
    throw new Error(
      `Unknown template "${name}". Valid: ${TEMPLATE_ORDER.join(", ")}.`,
    );
  }
  return tpl.expandToScene(inputs);
}
