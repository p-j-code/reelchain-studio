// v0.31.0p — Reel-template blueprints.
//
// Each of the 5 cookbook reel templates (Gyan, Comparison, Festival,
// News, Myth-bust) has a blueprint: an ordered sequence of cookbook
// SceneTemplate names with role annotations. Applying a blueprint
// seeds piece.storyboard.scenes with one scene per beat, each using
// the named template's default props (via expandTemplate(name, {})).
//
// The blueprints encode the cookbook's REEL-LEVEL wisdom — which
// cookbook patterns compose into which reel types. They're NOT
// arbitrary picks; each reflects cookbook orthodoxy:
//
//   - Gyan (T1) — hook (P01) → lesson (P02) → evidence (P07) → close (P12)
//   - Comparison (T4) — frame (P02) → compare (P04) → verdict (P11)
//   - Festival (T3) — hook (P01) → context (P03 fest) → calendar (P05)
//                     → CTA (P12 date) → punch (P11)
//   - News (T2) — frame (P02) → context (P03 news) → data (P10)
//                 → citation (P08 auth) → punch (P11)
//   - Myth-bust (T5) — myth (P01) → evidence (P02) → correction (P08 auth)
//                     → proof (P10) → verdict (P11)
//
// The blueprints are STABLE CONTRACTS — changing them without a major
// version bump would silently shift the AI-recommended structure for
// every new piece. Treat as load-bearing.
//
// Public surface:
//   - REEL_TEMPLATE_BLUEPRINTS       — Record<ReelTemplateName, blueprint>
//   - REEL_TEMPLATE_DISPLAY_NAMES    — human-readable labels for the UI
//   - normalizeReelTemplateName(raw) — planner output → canonical name
//   - getBlueprintBeatCount(name)    — number of beats in a blueprint
//   - ReelBlueprintBeat, ReelTemplateBlueprint — public types

import type { SceneTemplateName } from "./sceneTemplates.js";
import type { ReelTemplateName } from "../types.js";

// Re-export ReelTemplateName at this module's surface so callers
// importing the blueprints don't have to reach into types.js for
// the union. The canonical declaration lives in types.ts (so
// ContentPiece.recommendedReelTemplate? can reference it without
// a circular import); this re-export is purely for ergonomics.
export type { ReelTemplateName };

/**
 * One beat in a reel-template blueprint.
 *
 * `template` names a SPECIFIC cookbook SceneTemplate (not a pattern
 * category). `role` is a short annotation explaining what this beat
 * does in the reel's narrative arc (hook / lesson / evidence /
 * close / etc.) — surfaced in the IdeationStep banner so the user
 * can read the blueprint's intent at a glance.
 *
 * The role string is documentation-grade, not parsed anywhere; it
 * may be displayed verbatim in the UI but never drives logic. If
 * a future phase adds per-beat scene-level metadata (e.g. tagging
 * each seeded scene with its blueprint role), the role string is
 * the source for that label.
 */
export interface ReelBlueprintBeat {
  /** SceneTemplate name to use for this beat. */
  template: SceneTemplateName;
  /** Role annotation — what this beat does in the reel arc. */
  role: string;
}

/**
 * An ordered list of beats for a reel template. Beat count varies
 * per template (Comparison is tight at 3; Festival / News /
 * Myth-bust run 5). The cookbook is the source of truth; don't
 * normalise to a fixed length.
 */
export type ReelTemplateBlueprint = ReelBlueprintBeat[];

/**
 * v0.31.0p — The 5 cookbook reel blueprints. Each entry is a
 * load-bearing contract: changing the sequence (or substituting a
 * template) silently shifts the AI-recommended structure for every
 * new piece. Treat any modification here as a major version bump.
 */
export const REEL_TEMPLATE_BLUEPRINTS: Record<
  ReelTemplateName,
  ReelTemplateBlueprint
> = {
  gyan: [
    { template: "bigstat_takeover",     role: "hook" },
    { template: "bottom_panel_bullets", role: "lesson" },
    { template: "bill_drop",            role: "evidence" },
    { template: "solution_price",       role: "close" },
  ],
  comparison: [
    { template: "bottom_panel_math",    role: "frame" },
    { template: "sidebyside_numbers",   role: "compare" },
    { template: "stamp_verdict",        role: "verdict" },
  ],
  festival: [
    { template: "bigstat_takeover",     role: "hook" },
    { template: "pip_master_festival",  role: "context" },
    { template: "zstack_calendar",      role: "calendar" },
    { template: "solution_date",        role: "cta" },
    { template: "stamp_verdict",        role: "punch" },
  ],
  news: [
    { template: "bottom_panel_math",    role: "frame" },
    { template: "pip_master_news",      role: "context" },
    { template: "chart_line",           role: "data" },
    { template: "quote_authority",      role: "citation" },
    { template: "stamp_verdict",        role: "punch" },
  ],
  myth_bust: [
    { template: "bigstat_takeover",     role: "myth" },
    { template: "bottom_panel_math",    role: "evidence" },
    { template: "quote_authority",      role: "correction" },
    { template: "chart_bar",            role: "proof" },
    { template: "stamp_verdict",        role: "verdict" },
  ],
};

/**
 * Human-readable display labels for the 5 reel templates. Used
 * verbatim in the IdeationStep banner (the SINGULAR proper-noun
 * forms — these are cookbook names for a Hindi-speaking audience,
 * NOT i18n strings; don't internationalise).
 */
export const REEL_TEMPLATE_DISPLAY_NAMES: Record<ReelTemplateName, string> = {
  gyan: "Gyan",
  comparison: "Comparison",
  festival: "Festival",
  news: "News",
  myth_bust: "Myth-bust",
};

/**
 * The 5 canonical reel template names, frozen for runtime checks.
 * Internal to normalizeReelTemplateName — exported for tests that
 * want to iterate the union without re-typing the literals.
 */
export const REEL_TEMPLATE_NAMES: readonly ReelTemplateName[] = [
  "gyan",
  "comparison",
  "festival",
  "news",
  "myth_bust",
];

/**
 * Normalise a planner-emitted reel-template name to the canonical
 * form. Lowercase, underscore-separated, whitespace collapsed.
 *
 * Accepts: "gyan", "Gyan", "GYAN", "myth-bust", "Myth Bust",
 *          "myth_bust", "  News  "
 * Rejects (returns undefined): typos, unknown variants, non-string
 *          inputs (null, undefined, numbers, objects).
 *
 * The validator is STRICT — no fuzzy matching, no "did you mean."
 * Drop unknowns silently; that's the right surface for an AI-emitted
 * hint. Hallucinated names never reach the typed system.
 */
export function normalizeReelTemplateName(
  raw: unknown,
): ReelTemplateName | undefined {
  if (typeof raw !== "string") return undefined;
  const norm = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (
    norm === "gyan" ||
    norm === "comparison" ||
    norm === "festival" ||
    norm === "news" ||
    norm === "myth_bust"
  ) {
    return norm;
  }
  return undefined;
}

/**
 * Returns the number of beats in a reel template's blueprint.
 * Convenience wrapper for the UI's "{N} beats" label.
 */
export function getBlueprintBeatCount(name: ReelTemplateName): number {
  return REEL_TEMPLATE_BLUEPRINTS[name].length;
}
