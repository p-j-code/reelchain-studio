// v0.9.1 — Per-scene fine controls. Single source of truth for the
// option lists (used by the SceneTweakPanel UI) and for the resolver
// chain (used by the assembler prompt + canvas exporter).
//
// Resolution rule for all three: scene field → piece's style preset
// default → hardcoded fallback. The resolvers NEVER throw; they always
// return a valid concrete value, so call sites can use the result
// directly without null checks.
//
// Why discrete font-scale values rather than a slider: a slider invites
// fiddling and produces in-between sizes that don't actually feel
// different (1.13 vs 1.25 looks identical at typical viewing distance).
// Five named steps ship a clearer mental model: "shrink / slight
// shrink / default / slight grow / grow."

export const CAPTION_POSITIONS = [
  { id: "top", name: "Top", hint: "Above the subject (8% from top)" },
  { id: "middle", name: "Middle", hint: "Centered vertically" },
  { id: "lower", name: "Lower", hint: "Lower third (60% from top — default)" },
];

export const FONT_SIZE_SCALES = [
  { id: 0.6, name: "0.6×", hint: "Shrink — long captions or quotes" },
  { id: 0.8, name: "0.8×", hint: "Slight shrink" },
  { id: 1, name: "1×", hint: "Default — uses style preset's size" },
  { id: 1.25, name: "1.25×", hint: "Slight grow" },
  { id: 1.5, name: "1.5×", hint: "Grow — punchy 1-3 word moments" },
];

export const ANIMATION_OVERRIDES = [
  { id: "slam", name: "Slam", hint: "Default brutalist back-out (overshoot)" },
  { id: "fade", name: "Fade", hint: "Gentle fade-rise (cinematic feel)" },
  { id: "typewriter", name: "Typewriter", hint: "Letter-by-letter reveal" },
  { id: "scramble", name: "Scramble", hint: "RGB glitch settle (cyber feel)" },
  { id: "none", name: "None", hint: "Caption appears whole, no per-word reveal" },
];

/**
 * Resolve effective caption position. Order:
 *   1. scene.captionPosition (explicit user override) — always wins
 *   2. Treatment-specific default (NEW in v0.11.1) — closes the
 *      v0.11.0 bug where cinematic preset's "middle" defaultPosition
 *      applied to talking_head_caption and made the caption block the
 *      user's face. Treatment intent now drives placement:
 *        - talking_head_caption / asset_with_caption / broll_overlay /
 *          document_overlay → "lower" (caption is auxiliary; don't
 *          obscure the subject)
 *        - asset_full / split_top_bottom / split_left_right /
 *          pip_corner / comparison / numbered_list → "lower"
 *          (caption is auxiliary, the visual asset is the hero)
 *        - caption_card / text_letterbox → "middle" (these treatments
 *          ARE the caption; the master video is hidden, the text is
 *          the entire scene)
 *        - talking_head_full → falls through to step 3 (no caption is
 *          structurally part of this treatment, but if one is rendered
 *          we honor the style preset's intent)
 *   3. style.caption.defaultPosition (existing fallback)
 *   4. "lower" (universal fallback)
 *
 * Note: text_letterbox renders its caption full-bleed regardless of
 * data-pos (the renderer ignores position for that treatment). The
 * resolver still returns "middle" for it so the data-pos attribute is
 * meaningful in serialised scene JSON.
 *
 * @param {object} scene
 * @param {object} style — resolved style preset
 * @param {string} [treatment] — canonicalised scene treatment id. The
 *   third arg is OPTIONAL for backwards compat with v0.10/v0.11.0
 *   call sites that didn't know about treatment-aware resolution; in
 *   that case we skip step 2 and fall through to the v0.11.0
 *   behavior. New call sites should always pass it.
 */
export function resolveSceneCaptionPosition(scene, style, treatment) {
  // 1. Explicit user override wins above all.
  if (
    scene &&
    (scene.captionPosition === "top" ||
      scene.captionPosition === "middle" ||
      scene.captionPosition === "lower")
  ) {
    return scene.captionPosition;
  }
  // 2. Treatment-aware default (v0.11.1).
  if (typeof treatment === "string") {
    if (LOWER_THIRD_TREATMENTS.has(treatment)) return "lower";
    if (MIDDLE_TREATMENTS.has(treatment)) return "middle";
  }
  // 3. Style preset's default (existing).
  const def = style?.caption?.defaultPosition;
  if (def === "top" || def === "middle" || def === "lower") return def;
  // 4. Universal fallback.
  return "lower";
}

// Treatment classification for caption-position defaults. Exported
// implicitly via the resolver above; kept module-private to avoid
// fanning out a second source of truth that could drift from the
// resolver's behavior.
const LOWER_THIRD_TREATMENTS = new Set([
  "talking_head_caption",
  "asset_with_caption",
  "broll_overlay",
  "document_overlay",
  "asset_full",
  "split_top_bottom",
  "split_left_right",
  "pip_corner",
  "comparison",
  "numbered_list",
]);

const MIDDLE_TREATMENTS = new Set([
  "caption_card",
  "text_letterbox",
]);

/**
 * Resolve effective font-size scale. Always returns a finite number
 * in [0.6, 1.5]. Out-of-range values silently clamp to 1 — defensive
 * against persisted state from a future version.
 */
export function resolveSceneFontSizeScale(scene) {
  const v = scene?.fontSizeScale;
  if (typeof v !== "number" || !isFinite(v) || v < 0.4 || v > 2) return 1;
  return v;
}

/**
 * Resolve effective animation. Returns one of the 5 canonical animation
 * names. Note "none" is a valid override distinct from undefined — the
 * resolver only falls through to the style default when the override
 * is unset, NOT when it's "none".
 *
 * Maps the 5 v0.9 style preset entrance keyframes onto the 5 per-scene
 * override slots:
 *   slam            → slam
 *   fade-rise       → fade
 *   slide-up        → fade  (visually similar; both gentle vertical)
 *   ticker-right    → slam  (both snappy back-out family)
 *   scramble        → scramble
 */
export function resolveSceneAnimation(scene, style) {
  const ov = scene?.animationOverride;
  if (ov === "slam" || ov === "fade" || ov === "typewriter" || ov === "scramble" || ov === "none") {
    return ov;
  }
  const map = {
    "slam": "slam",
    "fade-rise": "fade",
    "slide-up": "fade",
    "ticker-right": "slam",
    "scramble": "scramble",
  };
  return map[style?.animation?.entrance] ?? "slam";
}

/**
 * How many overrides does a scene carry? Drives the "· N override(s)"
 * badge on the collapsed SceneTweakPanel summary so the user can see
 * at a glance which scenes are non-default.
 *
 * v0.29.0i — extended to count statusMood and sizeBucket. Both are
 * conceptually overrides on the scene's default treatment (gold mood
 * / big size). Note that sizeBucket === undefined is the v29 default
 * ("Big"), so the count only fires for explicit "small" / "medium"
 * picks — not for the implicit "Big as default" state. statusMood
 * follows the same convention (undefined = "gold" default = no
 * override; "alert"/"success" count).
 */
export function countSceneOverrides(scene) {
  let c = 0;
  if (scene?.captionPosition) c++;
  if (typeof scene?.fontSizeScale === "number" && scene.fontSizeScale !== 1) c++;
  if (scene?.animationOverride) c++;
  // v0.29.0i — statusMood is undefined when the user picks "Gold"
  // (which is the v29 default and clears the field — see
  // StatusMoodPicker). Only "alert" / "success" count as overrides.
  if (scene?.statusMood !== undefined) c++;
  // v0.29.0i — sizeBucket is undefined when the user picks "Big"
  // (which is the v29 default and clears the field — see
  // SizePicker). Only "small" / "medium" count as overrides.
  if (scene?.sizeBucket !== undefined) c++;
  return c;
}
