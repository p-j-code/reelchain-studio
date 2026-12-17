/**
 * AI Video Prompt Generator — Phase 5 v3
 *
 * getVideoPrompt(scene, options) produces an AI-video prompt optimized
 * for a specific target generator. Different models respond to different
 * prompt grammars:
 *
 *   - sora    → cinematography language (camera moves, lens, lighting)
 *   - veo     → cinematography + shot grammar (similar to sora)
 *   - kling   → punchy motion-focused; short, action-verb-heavy
 *   - hailuo  → similar to kling; reacts to vivid motion cues
 *   - runway  → camera-move verbs (zoom, pan, orbit, push-in)
 *   - generic → neutral, works across any target; descriptive + motion
 *
 * This is GENERATOR OUTPUT ONLY. The user copies the prompt, generates a
 * video externally, then imports it as an asset. No API integration.
 */

const DEFAULT_OPTS = Object.freeze({
  target: "generic",
  duration: 5,        // seconds; Sora/Veo caps near 8-10, Kling/Hailuo 5-10
  motion: "medium",   // "low" | "medium" | "high"
  style: "cinematic", // "cinematic" | "documentary" | "commercial" | "handheld"
});

const BRAND_CONTEXT =
  "Premium Indian jewellery brand. Warm gold/teal palette. High craft. Trust-first tone.";

// ---------------------------------------------------------------------------
// Target-specific builders
// ---------------------------------------------------------------------------

function buildSoraPrompt(scene, { duration, motion, style }) {
  const desc = scene.description || scene.assetDetails || "Scene";
  const details = scene.assetDetails || "";
  const motionHint = {
    low: "minimal motion, subtle breathing movement",
    medium: "slow deliberate camera movement, gentle subject motion",
    high: "dynamic camera work, energetic subject motion",
  }[motion] || "slow deliberate camera movement";

  const styleHint = {
    cinematic: "cinematic, shallow depth of field, anamorphic lens flare, golden hour lighting",
    documentary: "documentary realism, natural lighting, handheld stability",
    commercial: "commercial polish, three-point lighting, crisp focus, product-hero framing",
    handheld: "handheld camera, slight organic motion, natural lighting",
  }[style] || "cinematic, shallow depth of field";

  return `# SORA PROMPT

${desc}. ${details}

Cinematography: ${styleHint}. ${motionHint}. ${duration}-second clip.

Camera: medium shot, eye-level, smooth dolly-in for the final 2 seconds. 35mm lens feel. Rich shadows, warm highlights.

Atmosphere: ${BRAND_CONTEXT}

Subject motion: natural, not staged. Subject holds attention from first to last frame.

Technical: 1920x1080 or 1080x1920 vertical as appropriate. 24fps feel. Clean, no motion blur artifacts. No text overlays (text is added separately).`;
}

function buildVeoPrompt(scene, { duration, motion, style }) {
  const desc = scene.description || scene.assetDetails || "Scene";
  const details = scene.assetDetails || "";

  const styleShot = {
    cinematic: "Shot on Arri Alexa, Cooke anamorphic lens, shallow DOF, f/2.0",
    documentary: "Shot on Sony FX3, natural light, f/4.0, observational",
    commercial: "Shot on Red Komodo, hard key with fill, f/5.6, product-forward",
    handheld: "Shot on handheld mirrorless, f/2.8, reactive camera",
  }[style] || "Shot on Arri Alexa, shallow DOF";

  const motionVerbs = {
    low: "subtle breath, micro-movements",
    medium: "deliberate push-in, subject repositions with intent",
    high: "kinetic — subject moves through frame, camera tracks",
  }[motion] || "deliberate push-in";

  return `# VEO PROMPT

Scene: ${desc}

Shot grammar: ${styleShot}. ${duration} seconds. ${motionVerbs}.

${details ? `Details: ${details}\n\n` : ""}Palette: warm golds, deep teals, rich blacks. No signage, no legible text.

Context: ${BRAND_CONTEXT}

Frame composition: rule of thirds, subject not centered, negative space for text overlay in lower third.`;
}

function buildKlingPrompt(scene, { duration, motion, style }) {
  const desc = scene.description || scene.assetDetails || "Scene";

  const motionPunch = {
    low: "Slow motion emphasis",
    medium: "Smooth motion arc",
    high: "Fast dynamic motion, energetic",
  }[motion] || "Smooth motion arc";

  const stylePunch = {
    cinematic: "Cinematic quality, moody lighting",
    documentary: "Realistic, natural light",
    commercial: "Polished commercial look",
    handheld: "Handheld energy, raw feel",
  }[style] || "Cinematic quality";

  return `# KLING PROMPT

${desc}. ${motionPunch}. ${stylePunch}. ${duration}s. Warm gold and teal color grading. Premium jewelry context. High detail on hands, metal reflections, gemstone sparkle. Subject-focused framing. No text.`;
}

function buildHailuoPrompt(scene, { duration, motion, style }) {
  const desc = scene.description || scene.assetDetails || "Scene";

  const vivid = {
    low: "gentle drift, soft slow",
    medium: "smooth motion, deliberate pace",
    high: "dynamic action, rapid energy",
  }[motion] || "smooth motion";

  return `# HAILUO PROMPT

${desc}. ${vivid}. ${style} style. ${duration} seconds. Golden hour warmth, teal shadows, high-end jewelry aesthetic. Close attention to craftsmanship details — metal texture, stone clarity, hand movement. Natural expressions, no staged poses.`;
}

function buildRunwayPrompt(scene, { duration, motion, style }) {
  const desc = scene.description || scene.assetDetails || "Scene";

  const cameraVerb = {
    low: "Static camera, subject moves naturally",
    medium: "Slow push-in from medium to medium close-up",
    high: "Orbiting camera, 180° arc around subject",
  }[motion] || "Slow push-in";

  const styleLens = {
    cinematic: "Anamorphic look, shallow focus, warm LUT",
    documentary: "Standard lens, wider focus, flat LUT for grading",
    commercial: "Crisp product lens, deep focus, saturated LUT",
    handheld: "Wide lens, handheld wobble, natural LUT",
  }[style] || "Anamorphic look, shallow focus";

  return `# RUNWAY GEN-3 PROMPT

${desc}

Camera: ${cameraVerb}. ${duration}-second duration.

Look: ${styleLens}. Warm golds and deep teals dominant. Premium jewelry subject matter — crafted metal, polished stones, refined human hands.

Negative prompts: no watermarks, no signage, no legible text, no logos, no duplicate subjects.`;
}

function buildGenericPrompt(scene, { duration, motion, style }) {
  const desc = scene.description || scene.assetDetails || "Scene";
  const details = scene.assetDetails || "";

  const motionDesc = {
    low: "Minimal motion throughout",
    medium: "Moderate, deliberate camera and subject motion",
    high: "High-energy motion, dynamic framing",
  }[motion] || "Moderate motion";

  const styleDesc = {
    cinematic: "Cinematic quality with shallow depth of field and warm, moody lighting",
    documentary: "Documentary realism with natural light and observational camera",
    commercial: "Commercial polish with clean lighting and crisp focus",
    handheld: "Handheld camera with organic motion and natural lighting",
  }[style] || "Cinematic quality";

  return `# AI VIDEO PROMPT (generic — works with most generators)

## Scene
${desc}

${details ? `## Details\n${details}\n\n` : ""}## Specs
- Duration: ${duration} seconds
- Style: ${styleDesc}
- Motion: ${motionDesc}
- Color palette: warm golds, deep teals, rich blacks (brand palette)

## Context
${BRAND_CONTEXT}

## Framing
- Rule of thirds composition
- Leave lower third clear for text overlay
- Subject not dead-center

## Exclusions
- No overlaid text, signage, or logos (added in post)
- No watermarks
- No duplicate subjects or artifacts

## Suggested aspect ratio
9:16 vertical for Reels/Shorts/TikTok, 16:9 horizontal for YouTube Long`;
}

// ---------------------------------------------------------------------------
// Public dispatcher
// ---------------------------------------------------------------------------

const BUILDERS = {
  sora: buildSoraPrompt,
  veo: buildVeoPrompt,
  kling: buildKlingPrompt,
  hailuo: buildHailuoPrompt,
  runway: buildRunwayPrompt,
  generic: buildGenericPrompt,
};

/**
 * Generate an AI video prompt for a scene, optimized for a target generator.
 *
 * @param {object} scene - scene object (reads description, assetDetails, durationMs)
 * @param {object} options
 * @param {string} [options.target="generic"] - sora | veo | kling | hailuo | runway | generic
 * @param {number} [options.duration] - seconds; defaults to scene.durationMs / 1000 or 5
 * @param {string} [options.motion="medium"] - low | medium | high
 * @param {string} [options.style="cinematic"] - cinematic | documentary | commercial | handheld
 * @returns {string} prompt text ready to copy into the target tool
 */
export function getVideoPrompt(scene, options = {}) {
  const safeScene = scene && typeof scene === "object" ? scene : {};
  const derivedDuration = safeScene.durationMs
    ? Math.round(safeScene.durationMs / 1000)
    : parseInt(String(safeScene.time || "5").replace(/[^\d]/g, ""), 10) || 5;

  const opts = {
    ...DEFAULT_OPTS,
    duration: derivedDuration,
    ...options,
  };

  const builder = BUILDERS[opts.target] || BUILDERS.generic;
  return builder(safeScene, opts);
}

/** Exported for UI target picker. */
export const VIDEO_PROMPT_TARGETS = Object.freeze([
  { value: "generic", label: "Generic (works everywhere)" },
  { value: "sora",    label: "OpenAI Sora" },
  { value: "veo",     label: "Google Veo" },
  { value: "kling",   label: "Kling" },
  { value: "hailuo",  label: "Hailuo (MiniMax)" },
  { value: "runway",  label: "Runway Gen-3" },
]);

export const VIDEO_PROMPT_MOTIONS = Object.freeze([
  { value: "low", label: "Low — subtle motion" },
  { value: "medium", label: "Medium — deliberate" },
  { value: "high", label: "High — energetic" },
]);

export const VIDEO_PROMPT_STYLES = Object.freeze([
  { value: "cinematic", label: "Cinematic" },
  { value: "documentary", label: "Documentary" },
  { value: "commercial", label: "Commercial" },
  { value: "handheld", label: "Handheld" },
]);
