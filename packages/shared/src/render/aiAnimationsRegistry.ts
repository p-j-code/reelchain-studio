// v0.32 Phase A1 — Runtime-mutable AI animations registry.
//
// The renderer (cssAnimationLibrary.ts ▸ getCssAnimation, and
// compositionRenderer.ts ▸ the <style>-block collection step)
// resolves AI-generated cards through this module. Built-in cards
// continue to flow through the static CSS_ANIMATION_LIBRARY map;
// only ids beginning with `ai_` are consulted here.
//
// Why module-level mutable state, when the rest of @reelchain/shared
// is pure?
//   - The export-worker bakes pre-rendered stage HTML and never
//     consults this map; it reads the <style> block from
//     renderPieceHtml's output and paints. Therefore the worker
//     needs zero changes for AI animations to round-trip through
//     export — the renderer inlines AI CSS at piece-render time
//     and the worker's job stays "dumb-paint."
//   - The web app's main.tsx subscribes to the zustand store
//     (apps/web/src/store/aiAnimations.ts) and re-publishes the
//     adapted (id → CssAnimationDef) map via `setAiAnimations`
//     on every state change. The shared package never imports
//     zustand or anything React-shaped — it just exposes the
//     setter and lookup.
//
// This file is THE only place in @reelchain/shared that holds
// runtime state. Every other shared module is pure (referentially
// transparent given identical inputs). Treat module-level mutation
// here as a deliberate, audited exception, not a precedent.
//
// Lifecycle:
//   - Boot: empty map (publishAiAnimations in main.tsx runs
//     immediately and replaces it with whatever the persisted
//     zustand store holds — typically empty on first launch).
//   - Runtime: every zustand state change re-publishes via
//     setAiAnimations; last-write-wins.
//   - Tests: `_resetAiAnimationsForTesting()` resets between
//     cases for isolation.

import type { CssAnimationDef } from "./renderTypes.js";

/** The single mutable cell holding adapted AI cards keyed by id.
 *  Replaced wholesale by setAiAnimations — never mutated in place
 *  (so subscribers that snapshot the map by reference can detect
 *  changes via identity comparison if they choose to). */
let _aiAnimations: Record<string, CssAnimationDef> = {};

/** Replaces the entire AI animations map. Called by the web app on
 *  boot AND on every zustand state change (see apps/web/src/main.tsx).
 *  The export-worker NEVER calls this — the worker reads pre-baked
 *  HTML and has no concept of a runtime registry. */
export function setAiAnimations(map: Record<string, CssAnimationDef>): void {
  _aiAnimations = map;
}

/** Lookup by id. Returns null if absent. The web app's
 *  getCssAnimation() (in cssAnimationLibrary.ts) consults this for
 *  any id starting with "ai_". */
export function getAiAnimation(id: string): CssAnimationDef | null {
  return _aiAnimations[id] ?? null;
}

/** Diagnostic helper. Used by the picker UI (Phase A4+) and by
 *  smoke tests. Order is Object.keys order — insertion order in
 *  modern JS engines. */
export function listAiAnimationIds(): string[] {
  return Object.keys(_aiAnimations);
}

/** Clear the registry. Used by tests for isolation. Not used by
 *  production code. */
export function _resetAiAnimationsForTesting(): void {
  _aiAnimations = {};
}
