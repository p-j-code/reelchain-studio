// v0.15 — Render types shared between cssAnimationLibrary,
// compositionRenderer, and baseStyles. Lives in its own file so the
// CSS animation library doesn't depend on the renderer (and vice
// versa) — keeps the import graph clean.
//
// v0.29.0j — `Composition` imported from ../types so the new
// `recommendedCompositions` field on CssAnimationDef can use the
// full `Composition` union (not the narrow `"anchored_overlay"`
// literal that `composition` is restricted to). Pure type-only
// import; no runtime cycle introduced.

import type { Composition } from "../types.js";

export interface CssAnimationDef {
  /** Stable id, e.g. "numbered-list". Matches the lookup key in CSS_ANIMATION_LIBRARY. */
  id: string;
  /** Human label for the picker UI. */
  label: string;
  /** Brief description for the picker UI. */
  description: string;
  /** Default props if the user picks this with no customization. */
  defaultProps: Record<string, unknown>;
  /**
   * v0.26 (Phase 1) — list of look variants this card renders
   * coherently. ALWAYS includes "editorial" as the first entry —
   * editorial is the universal default. Every card MUST list at least
   * one look. The picker UI hides the Look dropdown when this list
   * has length 1 (no choice to offer); the renderer treats requests
   * for unsupported looks as "fall back to editorial".
   */
  supportedLooks: string[];
  /** Render function — pure, returns HTML string for the pane interior. */
  render: (props: Record<string, unknown>) => string;
  /** CSS string injected into the document <style>. Selectors are
   *  prefixed with `[data-anim-id="…"]` so multiple animations don't
   *  collide on the same page. Look-variant CSS uses an additional
   *  `[data-look="…"]` selector layer scoped under the card's
   *  `[data-anim-id]`, so look CSS only fires for the matching card. */
  css: string;
  /**
   * v0.27.0 — flag a card as superseded by another in the registry.
   * Deprecated cards still render (their CSS lives, their render fn
   * works) so v0.26-format pieces with the old card id keep going.
   * The picker UI hides deprecated entries from the new-scene flow;
   * the planner prompt for v0.27-format pieces uses the new id.
   *
   * `supersededBy` is informational — the renderer does NOT silently
   * route deprecated ids to their replacement. v26 pieces store v26
   * ids and render with v26 visuals; v27 pieces store v27 ids. The
   * formatVersion-tagged piece is the source of truth.
   */
  deprecated?: boolean;
  /** v0.27.0 — id of the v0.27 replacement card, or "(none)" if the
   *  card is being retired without a direct replacement (e.g.
   *  caption-card-bg → lower_third composition in v0.27.1). */
  supersededBy?: string;
  /** v0.27.0 — short note shown in the deprecation warning + picker
   *  tooltip. Plain prose, one sentence. */
  deprecationNote?: string;
  /**
   * v0.27.4 — minimum renderer format version this card requires.
   * Cards introduced in v0.27 (data-reveal, enumeration, pull-quote)
   * declare `"v27"` here so the picker UI can hide them from v26-
   * format pieces — those pieces have no rendering path for the
   * v27-only card CSS, and offering them in the picker would let
   * a user pick a card that renders as an unstyled fallback.
   *
   * Absent value = card is available in any format version. v0.26
   * cards (alert-banner, comparison-chips, etc.) leave this
   * undefined — they render correctly in both v26 and v27 thanks
   * to the v0.27.0 in-place-redesign approach (legacy CSS unscoped,
   * v27 CSS scoped under `.scene[data-fv="v27"]`).
   */
  minFormatVersion?: "v27";
  /**
   * v0.28.0a — Allow-list of format versions this card is valid in.
   * Distinct from `minFormatVersion`: that field is a "v27 and up"
   * floor; this field is an exact match list. The v28 in-hand
   * overlay cards (anchored_statbadge, anchored_sticker,
   * anchored_stamp) declare `["v28"]` here because they rely on
   * the `anchored_overlay` composition + the v28 token block,
   * neither of which exists for v27 / v26 pieces.
   *
   * Absent value = inherit the `minFormatVersion` semantics (or no
   * gating if both are absent). Existing v0.27 cards leave this
   * field unset and continue to use `minFormatVersion: "v27"`.
   *
   * The picker UI and the planner prompt builder both consult
   * this field when present: a v27 piece never sees a card whose
   * `formatVersions` doesn't include `"v27"`, even if the card's
   * `minFormatVersion` would otherwise allow it.
   * v0.29.0c — `"v29"` added to the union for the first cookbook
   * cards (`bigstat-takeover`, `stamp-verdict`). Those cards rely
   * on the v0.29.0a motion verbs and v0.29.0b status tokens, which
   * only exist under `.scene[data-fv="v29"]`.
   */
  formatVersions?: ReadonlyArray<"v26" | "v27" | "v28" | "v29">;
  /**
   * v0.28.0a — Composition this card is bound to. Distinct from
   * the looser "this card can render in many compositions" model
   * the v0.27 cards use (data-reveal renders in `solo`, in
   * `pip_*`, etc., gated only by per-composition CSS overrides).
   *
   * The v28 in-hand overlay cards are tightly bound: an
   * `anchored_statbadge` only makes sense inside an
   * `anchored_overlay` composition because its CSS reads
   * `--hand-x` / `--hand-y` which only that composition supplies.
   * Declaring the binding here lets the picker UI restrict the
   * card to compatible compositions and lets the planner emit
   * sensible plans without the renderer having to defend against
   * a misrouted card at paint time.
   *
   * Absent value = the card is composition-agnostic (the v0.27
   * default).
   */
  composition?: "anchored_overlay";
  /**
   * v0.29.0j — Compositions this card is designed for. Optional.
   * When present, the kind picker hides this card unless the
   * active scene's composition is in this list (or the card is
   * the active card on the scene — see ensureActive escape hatch
   * in SceneCard.tsx). When absent, the card is treated as
   * universally visible (v27-era general-purpose convention).
   *
   * Specialized cards (anchored_*, bottom-panel-*,
   * bigstat-takeover, stamp-verdict) MUST declare this. v27-era
   * general cards (data-reveal, enumeration, comparison-chips,
   * solution-card, alert-banner, stamp-reveal, pull-quote) MAY
   * omit it, which keeps them visible on every composition.
   *
   * Why optional rather than required: backwards compat. Adding
   * required `recommendedCompositions: []` to every existing
   * card would either turn them all off (`[]` excludes
   * everything) or require an awkward "all" sentinel. Optional +
   * "absent means universal" matches how `formatVersions`
   * already works in this file.
   *
   * Distinct from the existing `composition` field above:
   *   - `composition` is a single-literal binding ("anchored_overlay"
   *     only) used by the planner + renderer to declare a tight
   *     coupling between the card's CSS and the composition's
   *     shape. It's used internally for routing.
   *   - `recommendedCompositions` is a picker-side affinity hint
   *     that supports the full Composition union and can list
   *     multiple values. It governs visibility in the kind
   *     picker, not rendering. The renderer ignores it entirely.
   *
   * For the 8 anchored cards both fields are set today (the
   * `composition: "anchored_overlay"` binding has been there
   * since v0.28.0a; v0.29.0j adds `recommendedCompositions:
   * ["anchored_overlay"]` for picker filtering). Future cards
   * that want to recommend across multiple compositions (e.g. a
   * card that fits both `solo` and `overlay`) use only the new
   * field.
   */
  recommendedCompositions?: ReadonlyArray<Composition>;
  /**
   * v0.29.0k — Picker grouping. Determines which collapsible
   * `<details>` section the card lives in. Required field — every
   * card declares its category explicitly. The 4 categories
   * partition the card vocabulary cleanly today; future categories
   * (e.g. "experimental") can be added if needed.
   *
   *   - "general"  — v27-era universal cards (data-reveal,
   *                  enumeration, comparison-chips, solution-card,
   *                  alert-banner, stamp-reveal, pull-quote).
   *   - "anchored" — v28 anchored overlay cards (8 of them).
   *   - "cookbook" — v29 cookbook cards (bigstat-takeover,
   *                  stamp-verdict, bottom-panel-math,
   *                  bottom-panel-bullets).
   *   - "legacy"   — v26 deprecated cards still present in the
   *                  registry for v26-piece edit support
   *                  (numbered-list, bill-card, caption-card-bg,
   *                  letterbox-text-bg).
   *   - "ai-generated" — v0.32 Phase A1. AI-generated animations
   *                  created via the in-app generator (Phase A4
   *                  wires the "✨ Generate" UI). The picker
   *                  surfaces them in their own collapsible
   *                  section (Phase A4 / A7). Distinct from
   *                  built-ins: backed by a runtime registry
   *                  (aiAnimationsRegistry.ts) populated from the
   *                  user's zustand store, not from the static
   *                  CSS_ANIMATION_LIBRARY.
   *
   * Distinct from the other axes:
   *   - `formatVersions` / `deprecated` gate FORMAT correctness
   *     (which renderer can lay this card out without breaking).
   *   - `recommendedCompositions` is METADATA describing which
   *     composition the card was designed for (no longer gates
   *     visibility as of v0.29.0k; was the v0.29.0j gate).
   *   - `category` governs PICKER PRESENTATION grouping. A card
   *     can be format-correct, composition-relevant, AND grouped
   *     under "anchored" — three orthogonal pieces of metadata.
   */
  category: "general" | "anchored" | "cookbook" | "legacy" | "ai-generated";
}
