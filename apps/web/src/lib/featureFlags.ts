// apps/web/src/lib/featureFlags.ts
//
// v0.32 Phase A4 — Feature flag registry.
//
// Centralised on/off switches for in-flight features. The flags live
// at module level (not in zustand, not in localStorage) so toggling
// requires a redeploy — that's the point: flags are dev-time levers
// for "ship the code without exposing it to users yet," not user-
// facing preferences.
//
// Lifecycle: when a feature stabilises, its flag and every gate that
// reads it get deleted in the same commit (no dead flags). Keep the
// registry small; if it grows past ~5 entries the migration to a
// proper flag service is overdue.
//
// First inhabitant: AI_ANIMATIONS — gates the Phase A4 "✨ Generate"
// panel + the "AI-generated" picker group rendering. Ships as `true`
// at v0.32 launch; the flag exists so we can flip to false in a
// hotfix branch without ripping out the integration if the AI flow
// misbehaves in production.

export const FEATURE_FLAGS = {
  /** v0.32 Phase A4 — Show the "✨ Generate new" panel at the top of
   *  the CSS animation picker, AND render the "AI-generated" group
   *  for animations already in useAiAnimationsStore. When false, the
   *  picker looks v0.31-identical: no generate affordance, no AI
   *  group, and no AI cards visible even if the store has them
   *  (they still render correctly in the assembled reel because the
   *  registry mirror runs independently of this flag — the flag
   *  only hides them from the picker UI). */
  AI_ANIMATIONS: true,
} as const;

export type FeatureFlag = keyof typeof FEATURE_FLAGS;
