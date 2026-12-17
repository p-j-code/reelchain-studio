// v0.27.6a — Mood → cssAnimationLook bridge (Decision 3 = A).
//
// Pure helper, extracted into its own module so the smoke test can
// import it under --experimental-strip-types without resolving the
// rest of the renderer (which imports siblings via .js extensions
// that the strip-types loader doesn't follow to their .ts source).
//
// The bridge fires inside renderSceneHtml for v27 scenes only —
// v26 stays byte-identical to the v0.27.5 baseline. Rules:
//
//   1. Only css_animation panes are bridged. Nothing else has a
//      data-look attribute, so mood has nothing to drive on
//      master_video / image / video panes.
//
//   2. If the VisualSource already has an explicit
//      cssAnimationLook, it wins. The bridge never overwrites an
//      authored value — pinning a look on a single pane stays an
//      escape hatch above the scene's mood.
//
//   3. If the scene mood doesn't map to a data-look (editorial,
//      transparent, editorial-grain, or undefined), return the
//      VisualSource unchanged.
//
//   4. Otherwise return a SHALLOW CLONE with cssAnimationLook
//      filled in. Cloning is intentional: callers pass the Scene's
//      stored VisualSource straight from state and we must not
//      mutate it. wrapPane reads vs.cssAnimationLook directly, so
//      a shallow clone is enough.
//
// Mood→look mapping (only two moods bridge to a look):
//   - "poster"   → "poster"
//   - "darkroom" → "dark-frame"
//   - everything else → no override (card uses its default look)

import type { SceneMood, VisualSource } from "../types.js";

export function bridgeMoodToLook(
  vs: VisualSource | undefined,
  mood: SceneMood | undefined,
): VisualSource | undefined {
  if (!vs || vs.kind !== "css_animation") return vs;
  if (vs.cssAnimationLook !== undefined) return vs;
  if (mood === "poster") return { ...vs, cssAnimationLook: "poster" };
  if (mood === "darkroom") return { ...vs, cssAnimationLook: "dark-frame" };
  return vs;
}
