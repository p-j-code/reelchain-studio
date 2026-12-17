// Per-slot AI prompt builders.
//
// Given a scene + slot context (and optionally the creator profile for
// niche-aware tone), each function returns a copy-pasteable prompt for
// the relevant AI service. These are LITE versions — under 30 lines
// each. The shot list page already has more elaborate prompt builders
// in shared (lifted from an earlier content-studio prototype); these are the
// slot-specific simplifications used by the AssetSlot dual-mode UI.
//
// Output shape is plain text — no JSON, no markdown — because the user
// is going to paste it directly into Midjourney / Sora / Pexels.

const PORTRAIT = "9:16 portrait, vertical";

/**
 * @param {{ visualBrief?: string, voice?: string, treatment?: string }} scene
 * @param {{ role?: string, hint?: string }} slot
 * @param {{ nicheId?: string, voiceNote?: string }} [profile]
 * @returns {string}
 */
export function buildImagePromptForSlot(scene, slot, profile) {
  const subject = (scene.visualBrief || scene.voice || "").trim() || "subject in context";
  const style = imageStyleForNiche(profile?.nicheId);
  const slotNote = slot?.hint ? `Composition note: ${slot.hint}.` : "";
  const role = slot?.role === "asset-2" ? " (variant — pair this with the first asset for a side-by-side)" : "";

  return [
    `${style} of: ${subject}${role}`,
    `${PORTRAIT}, gold-toned lighting, shallow depth of field.`,
    `Center the subject in the middle 60% of the frame so the visual feels intentional when overlaid on a reel.`,
    slotNote,
    `Style: clean, editorial, no text overlays, no watermarks.`,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * @param {{ visualBrief?: string, voice?: string }} scene
 * @param {{ role?: string, hint?: string }} slot
 * @param {{ nicheId?: string }} [profile]
 * @returns {string}
 */
export function buildVideoPromptForSlot(scene, slot, profile) {
  const subject = (scene.visualBrief || scene.voice || "").trim() || "subject in context";
  const style = videoStyleForNiche(profile?.nicheId);
  const slotNote = slot?.hint ? `Composition note: ${slot.hint}.` : "";

  return [
    `${style}: ${subject}`,
    `5-second clip, ${PORTRAIT}, subtle camera motion (slow dolly-in or static).`,
    `No text, no watermarks, no harsh transitions — this clip will overlay continuously.`,
    slotNote,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * @param {{ visualBrief?: string, voice?: string }} scene
 * @param {{ hint?: string }} slot
 * @param {{ nicheId?: string }} [profile]
 * @returns {string}
 */
export function buildStockSearchForSlot(scene, slot, profile) {
  // Strip filler so the search is keyword-dense, not prose-y.
  const raw = (scene.visualBrief || scene.voice || "").toLowerCase();
  const stop = new Set([
    "the", "a", "an", "and", "or", "but", "of", "for", "to", "in", "on",
    "with", "is", "are", "was", "were", "be", "been", "this", "that",
    "you", "your", "we", "our", "ka", "ki", "ke", "ko", "se", "hai",
    "hain", "ho", "ye", "yeh", "wo", "woh", "nahi", "kya",
  ]);
  const keywords = raw
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stop.has(w))
    .slice(0, 6)
    .join(" ");

  const niche = profile?.nicheId ? ` ${profile.nicheId}` : "";
  return `Search Pexels for: ${keywords || "subject"}${niche} (vertical, 9:16, no people if possible)`;
}

// ── Style selectors per niche — short and tasteful, not exhaustive. ──

function imageStyleForNiche(nicheId) {
  switch (nicheId) {
    case "jewelry":
      return "Macro studio photograph";
    case "food":
      return "Top-down food photograph";
    case "fitness":
      return "Cinematic action photograph";
    case "fashion":
      return "Editorial fashion photograph";
    case "tech":
      return "Clean product photograph";
    case "beauty":
      return "Soft-lit beauty photograph";
    case "travel":
      return "Cinematic travel photograph";
    case "finance":
    case "business":
      return "Editorial documentary photograph";
    default:
      return "Editorial photograph";
  }
}

function videoStyleForNiche(nicheId) {
  switch (nicheId) {
    case "jewelry":
      return "Cinematic macro shot";
    case "food":
      return "Slow-motion food shot";
    case "fitness":
      return "Cinematic action shot";
    case "fashion":
      return "Editorial fashion shot";
    case "tech":
      return "Clean product motion shot";
    case "beauty":
      return "Slow-motion beauty shot";
    case "travel":
      return "Cinematic travel B-roll";
    default:
      return "Cinematic editorial shot";
  }
}

/**
 * v0.28.0f — Heuristic for empty anchored_polaroid scenes.
 *
 * Used by the local fallback (when no AI key is configured) and as
 * the `currentPrompt` seed for the AI re-derive path. Output is a
 * 1-2 sentence Midjourney/Imagen/DALL·E prompt asking for a square
 * photograph (the polaroid card is 1:1 inside the 9:16 reel; the
 * card crops at render time).
 *
 * Niche drives the lighting/style words. The polaroid's own caption
 * prop (cssAnimationProps.caption) is a stronger subject hint than
 * the spoken voice line alone — prefer it when present.
 *
 * @param {{ visualBrief?: string, voice?: string }} scene
 * @param {{ cssAnimationProps?: { caption?: string }, hint?: string }} slot
 * @param {{ nicheId?: string }} [profile]
 * @returns {string}
 */
export function buildPolaroidPromptForSlot(scene, slot, profile) {
  const niche = profile?.nicheId || "general";
  const visualBrief = (scene.visualBrief || "").trim();
  const caption = String(
    (slot?.cssAnimationProps || {}).caption || "",
  ).trim();
  const voice = (scene.voice || "").trim();

  // Subject precedence: visualBrief (most specific) > polaroid caption
  // > spoken line > generic. Polaroid caption usually carries the
  // strongest noun phrase ("Sleek chain, small pendant.").
  const subject =
    visualBrief || caption || voice || "subject described in the scene";

  const lighting = polaroidLightingForNiche(niche);

  return `Editorial square photograph of ${subject}, ${lighting}, no text, no watermarks. Composition centered for square crop.`;
}

function polaroidLightingForNiche(nicheId) {
  switch (nicheId) {
    case "jewelry":
      return "warm gold lighting, editorial macro, shallow depth of field";
    case "food":
      return "soft natural light, top-down composition, cinematic";
    case "fitness":
      return "cinematic action lighting, dynamic angle";
    case "fashion":
      return "editorial fashion lighting, clean composition";
    case "tech":
      return "clean product lighting, neutral backdrop";
    case "beauty":
      return "soft beauty lighting, shallow depth of field";
    case "travel":
      return "cinematic golden-hour lighting, atmospheric";
    default:
      return "editorial lighting, clean composition";
  }
}

/**
 * Convenience: pick the right builder for a slot's kind.
 *
 * @param {{ kind: "ai_image" | "ai_video" | "stock" | "css_animation", role?: string, hint?: string, cssAnimationId?: string, cssAnimationProps?: object }} slot
 * @param {{ visualBrief?: string, voice?: string, treatment?: string }} scene
 * @param {object} [profile]
 * @returns {string}
 */
export function buildPromptForSlot(slot, scene, profile) {
  if (slot.kind === "ai_video") return buildVideoPromptForSlot(scene, slot, profile);
  if (slot.kind === "stock") return buildStockSearchForSlot(scene, slot, profile);
  // v0.28.0f — polaroid recognized via cssAnimationId (the pane kind
  // itself is css_animation; routing on cssAnimationId is what
  // distinguishes a polaroid card from a stamp / sticker / etc.).
  // Must come before the image fallback below.
  if (
    slot.kind === "css_animation" &&
    slot.cssAnimationId === "anchored_polaroid"
  ) {
    return buildPolaroidPromptForSlot(scene, slot, profile);
  }
  return buildImagePromptForSlot(scene, slot, profile);
}
