// v0.32 Phase A0 — AI CSS Animation contract.
//
// Data shape AI-generated CSS animations are stored in (Track A of
// the v0.32 roadmap). Phase A0 is artifact-first: this file defines
// the type + the schemaVersion constant ONLY. The runtime pieces
// land in later phases and are deliberately out of scope here:
//
//   - The adapter `AiCssAnimationV1 → CssAnimationDef` (so the
//     existing renderer / picker / planner can consume AI cards
//     without learning a new shape) lives in Phase A1.
//   - The Mustache-lite template evaluator that fills `{{var}}` /
//     `{{#arr}}…{{/arr}}{{.}}` placeholders in `html` at render
//     time lives in Phase A2. Until A2 ships, `html` is treated as
//     opaque template text — nothing in the codebase materialises
//     it.
//   - The zod (or zod-equivalent) runtime validator that enforces
//     this type at parse boundaries lives in Phase A3. Phase A0
//     validation is structural-only via the contract smoke test
//     (tests/aiAnimationContract.smoke.mjs) and the TypeScript
//     type system. No `as` cast inside the runtime is permitted
//     yet because there is no runtime — the fixtures are JSON
//     files and the smoke walks them with hand-written checks.
//   - The "✨ Generate" UI (provider call, prompt assembly,
//     sanitiser, store hookup) lives in Phase A4.
//
// Distinction from CssAnimationDef (renderTypes.ts):
//   - CssAnimationDef carries a `render: (props) => string`
//     function — a hand-authored JS callable inside the bundled
//     codebase. CssAnimationDef cards CANNOT be added at runtime
//     because adding one means shipping a code change.
//   - AiCssAnimationV1 carries an `html` STRING with Mustache-lite
//     placeholders. The Phase A2 evaluator substitutes the active
//     props.default record (post-A4: the user-edited props) into
//     the template. This is what lets the AI generation flow
//     actually add cards at runtime — the card's render path is
//     data, not code.
//
//   Both have an inert `css` string. The Phase A1 adapter copies
//   `css` straight across; the renderer's existing
//   `CSS_ANIMATION_LIBRARY[id]?.css` collection step (see
//   compositionRenderer.ts ~line 1552) consumes it byte-identical.
//
// Naming convention for ids: `ai_` prefix + 12 lowercase
// alphanumeric chars derived from the prompt hash. This namespace
// is reserved for AI-generated cards and never collides with the
// human-authored CssAnimationDef ids (which are stable kebab-case
// strings like "stamp-reveal", "bigstat-takeover", "data-reveal").

import type { Composition } from "../types.js";

export interface AiCssAnimationV1 {
  /** Schema version locked at 1 for this iteration of the contract.
   *  When the contract evolves (added fields, removed fields,
   *  changed shapes), this literal bumps to 2 AND a new fixture +
   *  prompt template file is added; the Phase A3 validator gates
   *  by this field so v1 fixtures continue to load after a v2
   *  contract ships. */
  schemaVersion: 1;
  /** Stable id — `ai_` prefix + 12 lowercase alphanumeric chars
   *  (regex: `/^ai_[a-z0-9]{12}$/`). Derived from `promptHash` so
   *  identical (prompt, schema version) tuples deduplicate to the
   *  same card. Lookup key for the Phase A1 adapter's pseudo-
   *  registry; the id namespace never overlaps human-authored
   *  CssAnimationDef ids (kebab-case, no underscore prefix). */
  id: string;
  /** Human label for the picker UI. 1..40 chars (length-checked
   *  by the contract smoke). Matches CssAnimationDef.label
   *  semantics. */
  label: string;
  /** Short description for the picker UI. 1..120 chars
   *  (length-checked by the contract smoke). Matches
   *  CssAnimationDef.description semantics. */
  description: string;
  /** ISO 8601 timestamp the AI provider returned the card.
   *  Recorded for trace / audit; Phase A4 surfaces it in the
   *  "✨ Generate" history UI. The renderer ignores this field. */
  generatedAt: string;
  /** Provider tag — which path produced this card.
   *  `manual_paste` is the trapdoor for a developer pasting a
   *  hand-authored fixture during early Track A iteration (the
   *  Phase A0 fixtures in this PR carry that tag); the three AI
   *  tags identify the actual generation route once Phase A4
   *  ships. The renderer ignores this field; analytics / picker
   *  metadata consume it. */
  generatedBy: "ai_groq" | "ai_gemini" | "ai_openai" | "manual_paste";
  /** 12-char lowercase hex hash of the (provider, prompt body,
   *  schema version) tuple. Used to derive `id` (same hash that
   *  trails the `ai_` prefix) and to short-circuit duplicate
   *  generations against the same prompt text. */
  promptHash: string;
  /** Picker grouping category. Locked to the single literal
   *  "ai-generated" for v1 cards — the v0.32 picker (Phase A4
   *  wires it) places all AI cards under one collapsible section
   *  distinct from CssAnimationDef.category's four-value union
   *  ("general" | "anchored" | "cookbook" | "legacy"). The Phase
   *  A1 adapter widens CssAnimationDef.category to include
   *  "ai-generated"; until then this category lives only on the
   *  AI side of the type wall. */
  category: "ai-generated";
  /** List of look variants this card renders coherently. Mirrors
   *  CssAnimationDef.supportedLooks semantics (editorial is the
   *  universal default; renderer falls back to editorial for
   *  unsupported looks). ReadonlyArray because fixtures are JSON
   *  and freezing the literal at type-check time catches accidental
   *  in-place mutations during the Phase A1 adapter work. */
  supportedLooks: ReadonlyArray<
    "editorial" | "poster" | "mono-card" | "dark-frame" | "soft-grain"
  >;
  /** Format-version allow-list. Mirrors CssAnimationDef.formatVersions
   *  semantics — the strict allow-list of piece format versions
   *  the card is valid in. AI cards target v27 / v28 / v29; v26
   *  is excluded by contract (v26 pieces predate the cookbook
   *  motion-verb / status-mood machinery that AI prompts rely on).
   *  ReadonlyArray for the same reason as supportedLooks. */
  formatVersions: ReadonlyArray<"v27" | "v28" | "v29">;
  /** Optional picker affinity hint — compositions this card was
   *  designed for. Mirrors CssAnimationDef.recommendedCompositions
   *  exactly: when present, the picker hides this card unless the
   *  active scene's composition is in this list (or the card is
   *  already active on the scene). Absent = universally visible.
   *  Optional because most AI cards generated against generic
   *  prompts won't have a specific composition affinity. */
  recommendedCompositions?: ReadonlyArray<Composition>;
  /** Prop schema for the Mustache-lite placeholders embedded in
   *  `html`. The Phase A2 evaluator reads `props.default` (post-
   *  A4: the user-edited props) and substitutes each placeholder
   *  against this schema.
   *
   *  Contract:
   *    - Every `name` matches `/^[a-zA-Z][a-zA-Z0-9_]*$/` (valid
   *      Mustache-lite identifier; no dashes, no leading digits).
   *    - Every required=true entry MUST be referenced by name in
   *      `html` (no orphan props — the contract smoke enforces).
   *    - Every `{{varName}}` / `{{#arrayName}}` site in `html`
   *      MUST appear as a schema entry (no undeclared refs — the
   *      contract smoke enforces).
   *    - `props.default` MUST satisfy every required entry with
   *      a value of the correct type (string for "string",
   *      array-of-string for "string[]", etc.) and within
   *      maxLen / minLen bounds when those are declared. */
  props: {
    /** Per-field schema. */
    schema: Array<{
      /** Identifier — `/^[a-zA-Z][a-zA-Z0-9_]*$/`. Used as the
       *  Mustache-lite placeholder name in `html` and the key in
       *  `props.default` / user-edited prop records. */
      name: string;
      /** Primitive type. Mustache-lite array iteration
       *  (`{{#arrayName}}…{{/arrayName}}`) requires `"string[]"`. */
      type: "string" | "string[]" | "number" | "boolean";
      /** When true, `props.default[name]` MUST be present AND the
       *  placeholder MUST appear in `html` at least once. */
      required: boolean;
      /** Optional max length. For "string": max char count. For
       *  "string[]": max array length. Ignored for "number" /
       *  "boolean". */
      maxLen?: number;
      /** Optional min length. Same semantics as maxLen. */
      minLen?: number;
      /** Optional per-field default override. The renderer
       *  consults `props.default[name]` first; this field is
       *  informational metadata for the Phase A4 picker UI
       *  (placeholder text, slider min, etc.). */
      defaultValue?: unknown;
    }>;
    /** Concrete default values keyed by schema entry name. Must
     *  satisfy every required schema entry. Phase A2's evaluator
     *  reads from THIS record (not `defaultValue` on each schema
     *  entry — those are informational). */
    default: Record<string, unknown>;
  };
  /** Mustache-lite HTML template. Inert template text in Phase A0
   *  (no evaluator yet); rendered to concrete HTML in Phase A2.
   *
   *  Constraints (enforced by the contract smoke + Phase A3
   *  sanitiser):
   *    - HTML tag allow-list: div, span, h1, h2, h3, p, ol, ul,
   *      li, strong, em, b, i, br.
   *    - Mustache-lite placeholders only: `{{var}}` for scalars
   *      and `{{#arr}}…{{/arr}}{{.}}` for string-array iteration.
   *    - No external URLs (src, href, srcset, url() in inline
   *      styles, …).
   *    - Length budget: ≤ 5_000 chars. */
  html: string;
  /** CSS string for the card. Phase A1's adapter inlines this
   *  byte-identical into the renderer's `<style>` block via the
   *  existing CSS_ANIMATION_LIBRARY[id]?.css collection step.
   *
   *  Constraints (enforced by the contract smoke + Phase A3
   *  sanitiser):
   *    - Every rule selector starts with `[data-anim-id="<id>"]`
   *      (the card's own id, exactly), OR the rule is a
   *      `@keyframes ai-<hash>-<name>` block.
   *    - Color tokens: only var(--ink), var(--bone), var(--gold),
   *      var(--paper), var(--accent), currentColor, transparent.
   *      No raw hex / rgb() / hsl() / named colors.
   *    - Font tokens: only var(--font-display) and var(--font-body)
   *      (note: the v0.32 Phase A0 dev-prompt brief named these
   *      `--display-font` / `--body-font`; the actual variables
   *      declared by baseStyles.ts since v0.15 are `--font-display`
   *      / `--font-body`; this file matches the existing renderer
   *      contract, not the brief's mis-stated names).
   *    - No @font-face, no @import.
   *    - Length / time units: rem, em, %, s, ms only. No vw / vh
   *      / vmin / vmax (export pipeline geometry is cqw-driven on
   *      hand-authored cards; AI cards stay viewport-agnostic).
   *    - Animations: every animated element declares
   *      animation-fill-mode: both | forwards AND
   *      animation-iteration-count: 1 (or absent — default 1).
   *      Total duration + delay per animation ≤ 1.2s.
   *    - Length budget: ≤ 10_000 chars. */
  css: string;
}

/** Lock for the schema version literal — referenced by the Phase
 *  A1 adapter, the Phase A3 validator, and the contract smoke so
 *  the same numeric constant flows through every layer instead of
 *  drifting magic literals. */
export const AI_ANIMATION_V1_SCHEMA_VERSION = 1 as const;
