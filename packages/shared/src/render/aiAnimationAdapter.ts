// v0.32 Phase A1 — AiCssAnimationV1 → CssAnimationDef adapter.
//
// Pure function; no state, no side effects. The renderer consumes
// CssAnimationDef (renderTypes.ts) — a shape with a `render: (props)
// => string` function and an inert `css` string. AI-generated cards
// carry an `html` TEMPLATE string with Mustache-lite placeholders,
// not a hand-authored render function, so this adapter wires a thin
// shim: `render` calls evaluateTemplate(ai.html, props, ai.props.schema).
//
// Phase A2 will harden the evaluator (prop validation, length
// clamping, error handling, perf bench). For Phase A1 the evaluator
// is a minimal stub that handles the two template forms used by
// the A0 fixtures (scalar `{{var}}` and array `{{#arr}}…{{.}}…{{/arr}}`).
//
// The boot wiring (apps/web/src/main.tsx) calls this adapter once
// per AI card on every zustand state change and publishes the
// resulting map via setAiAnimations(). The cost is negligible
// (a few times a minute at most, single-digit-microsecond per call)
// — do NOT memoise; pre-optimisation here would mask real bugs
// in the publish pipeline.

import type { AiCssAnimationV1 } from "./aiAnimationTypes.js";
import type { CssAnimationDef } from "./renderTypes.js";
import { evaluateTemplate } from "./aiTemplateEvaluator.js";

export function adaptAiToDef(ai: AiCssAnimationV1): CssAnimationDef {
  return {
    id: ai.id,
    label: ai.label,
    description: ai.description,
    defaultProps: ai.props.default,
    // Spread to a mutable array because CssAnimationDef.supportedLooks
    // is `string[]` (not ReadonlyArray); AiCssAnimationV1's stricter
    // ReadonlyArray narrows acceptable inputs at AI authoring time
    // without forcing the renderer to widen its consumer type.
    supportedLooks: [...ai.supportedLooks],
    category: "ai-generated",
    formatVersions: ai.formatVersions,
    recommendedCompositions: ai.recommendedCompositions,
    css: ai.css,
    render: (props) => evaluateTemplate(ai.html, props, ai.props.schema),
  };
}
