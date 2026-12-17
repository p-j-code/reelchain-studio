// v0.16 — Asset Prompt Planner.
//
// For each scene whose primary/secondary/tertiary VisualSource is an
// ai_image / stock_image / ai_video / stock_video kind, produce a
// transcript-aware prompt suitable for pasting into Midjourney /
// Sora / Pexels / Unsplash.
//
// The AI is NOT generating images. It's just writing better prompts
// than the local heuristic in assetPromptBuilders.js because it has
// segment context the heuristic doesn't.
//
// The local heuristic (assetPromptBuilders.js) is the floor — it works
// pre-master and pre-AI-key. This planner is the ceiling — it consults
// transcript text when available, plus the user's existing prompt
// (so the AI improves rather than starts from scratch). Output is
// JSON only; the caller dispatches `applyAssetPrompts` which mutates
// just the prompt-string fields, never imageRef / videoRef / fileMeta.

const ASSET_KINDS = new Set([
  "ai_image",
  "stock_image",
  "ai_video",
  "stock_video",
]);

// v0.28.0f — polaroid prompt kind. Not a "real" pane kind (the pane
// itself is css_animation) — this is the *prompt-target* kind used
// downstream to route the AI's output into cssAnimationProps.imagePrompt
// rather than the pane-level imagePrompt.
const POLAROID_PROMPT_KIND = "anchored_polaroid";

const PANE_SLOTS = ["primary", "secondary", "tertiary"];

const ASSET_PROMPTS_DELIMITER = "===ASSET_PROMPTS_JSON===";

/**
 * Build the asset-prompt planner prompt.
 *
 * @param {object} piece
 *   ContentPiece. Must carry storyboard.scenes; transcript is
 *   consulted when masterFootage.transcript.segments exists.
 * @param {object} [profile]
 *   CreatorProfile — used for niche style cues (jewelry → warm gold,
 *   food → top-down, etc.).
 * @param {object} [opts]
 * @param {Array<{ sceneId: string, paneSlot: string }>} [opts.onlyPanes]
 *   Optional whitelist. When present, only these (sceneId, paneSlot)
 *   tuples are included in the prompt — used by the per-pane
 *   "Regenerate via AI" affordance in PaneAssetUpload.
 * @returns {string} Copy-pasteable prompt string.
 */
export function buildAssetPromptPlannerPrompt(piece, profile, opts = {}) {
  const scenes = piece?.storyboard?.scenes ?? [];
  const transcriptSegments = piece?.masterFootage?.transcript?.segments;
  const useTranscript =
    Array.isArray(transcriptSegments) && transcriptSegments.length > 0;

  const onlyPanes = Array.isArray(opts.onlyPanes) ? opts.onlyPanes : null;
  const onlyKey = (sceneId, paneSlot) => `${sceneId}::${paneSlot}`;
  const onlySet = onlyPanes
    ? new Set(onlyPanes.map((p) => onlyKey(p.sceneId, p.paneSlot)))
    : null;

  // Walk every scene, collect (sceneId, paneSlot, vs) tuples that
  // actually need a prompt. master_video / css_animation / none kinds
  // never need one; skipped panes never need one; uploaded panes
  // STILL get a prompt update so the user has a fresher prompt for a
  // future regenerate (the `applyAssetPrompts` action preserves the
  // upload — only the prompt-string fields move).
  //
  // v0.28.0f — anchored_polaroid is the exception to "css_animation
  // never needs a prompt": the polaroid CARD has an image content
  // slot that the AI plan never fills, so the user copies a Midjourney
  // prompt to fill it themselves. Empty polaroids (no image, regardless
  // of prompt staleness) and partially-filled polaroids (uploaded image
  // but no AI prompt yet) both surface as prompt rows.
  const inputRows = [];
  scenes.forEach((scene, i) => {
    const sceneId = scene.id ?? `scene-${i + 1}`;
    for (const paneSlot of PANE_SLOTS) {
      const vs = scene[paneSlot];
      if (!vs) continue;
      if (vs.skipped === true) continue;

      // v0.28.0f — distinguish polaroid from regular asset kinds.
      // The polaroid pane is css_animation, so ASSET_KINDS doesn't
      // catch it; we route via cssAnimationId.
      const isPolaroid =
        vs.kind === "css_animation" &&
        vs.cssAnimationId === "anchored_polaroid";

      if (!isPolaroid && !ASSET_KINDS.has(vs.kind)) continue;
      if (onlySet && !onlySet.has(onlyKey(sceneId, paneSlot))) continue;

      const segText = useTranscript
        ? (transcriptSegments[i]?.text ?? "")
        : "";
      const voice = (segText || scene.voice || "").trim();
      const visualBrief = (scene.visualBrief || "").trim();

      let kind;
      let currentPrompt;
      let polaroidCaption;

      if (isPolaroid) {
        // Skip "fully done" polaroids: image uploaded AND AI-tuned
        // prompt already present. Anything else (no image / image
        // without AI prompt / placeholder upload) earns a refresh.
        // To force a re-prompt on a complete polaroid, the user
        // clears the image first (manual escape hatch).
        const props = vs.cssAnimationProps || {};
        const hasImage =
          typeof props.image === "string" && props.image.length > 0;
        const promptSource = props.imagePromptSource;
        if (hasImage && promptSource === "ai") continue;

        kind = POLAROID_PROMPT_KIND;
        currentPrompt = String(props.imagePrompt || "").trim();
        polaroidCaption = String(props.caption || "").trim();
      } else {
        kind = vs.kind;
        const raw =
          vs.kind === "ai_image"
            ? (vs.imagePrompt || "")
            : vs.kind === "ai_video"
              ? (vs.videoPrompt || "")
              : (vs.stockSearchQuery || "");
        currentPrompt = raw.trim();
      }

      const row = {
        sceneId,
        paneSlot,
        kind,
        voice,
        visualBrief,
        currentPrompt,
      };
      // polaroidCaption only appears on polaroid rows — keeps the
      // JSON clean for the AI's reading.
      if (polaroidCaption !== undefined && polaroidCaption.length > 0) {
        row.polaroidCaption = polaroidCaption;
      }
      inputRows.push(row);
    }
  });

  const audience = piece?.brief?.audienceNote ?? profile?.audienceNote ?? "";
  const tone = piece?.brief?.toneNote ?? "";
  const niche = profile?.nicheId ?? "";
  const platform = piece?.brief?.primaryPlatform ?? profile?.platformId ?? "";

  return `You are a prompt engineer for short-form vertical video reel assets. For each pane below, write the BEST prompt or stock-search query for what should fill it, given the spoken voice line and the planned visual brief.

You are NOT generating images. You're WRITING prompts that the user will paste into:
  - Midjourney / Imagen / DALL·E   (for ai_image kinds)
  - Sora / Veo / Runway / Kling    (for ai_video kinds)
  - Pexels / Unsplash / Pixabay    (for stock_image / stock_video kinds)

# Brief

- Audience: ${audience || "general"}
- Tone: ${tone || "default"}
- Niche: ${niche || "general"}
- Platform: ${platform || "instagram"}
- Master video transcript available: ${useTranscript ? "yes — segment text drives the prompt subject" : "no — falling back to the planned voice line"}

# Editorial rules

For EVERY prompt:
  - 9:16 vertical framing, mention explicitly
  - Subject in the middle 60% of frame (so it survives overlay-on-reel composition)
  - No text in the image (captions are the React overlay's job)
  - No watermarks, no logos

For ai_image kinds:
  - Editorial photography style
  - Niche-appropriate lighting (jewelry → warm gold; food → top-down soft;
    fitness → cinematic action; tech → clean product; default → editorial)
  - Shallow depth of field
  - 1-2 sentences total

For ai_video kinds:
  - 3-5 second clip prompt
  - Simple motion only — slow dolly-in, static hold, gentle pan. NO complex
    actions (Sora / Kling / Runway can't reliably produce them)
  - Specify the niche style (jewelry → cinematic macro; food → slow-motion;
    fitness → cinematic action; default → cinematic editorial)
  - 1-2 sentences total

For stock_image and stock_video kinds:
  - Output a SEARCH QUERY, not a sentence prompt
  - 5-12 keywords, comma-separated
  - Include the niche
  - Add "vertical 9:16" or "portrait" so the user filters correctly
  - No prose, no full sentences

For anchored_polaroid kinds:
  - The polaroid card displays a single photo with a handwritten caption
    underneath. The "polaroidCaption" field tells you what the caption will
    be (it's already locked in by the planner). Your prompt describes ONLY
    the photo content — NOT the caption.
  - Editorial photography style, niche-appropriate lighting (jewelry → warm
    gold; food → soft natural; fitness → cinematic action; tech → clean
    product; default → editorial).
  - The polaroid card is square (aspect-ratio 1:1) inside a 9:16 reel —
    generate the SOURCE image at 1:1 / square framing. The card crops
    appropriately at render time.
  - 1-2 sentences total.

# Improve, don't replace

Each row below has a \`currentPrompt\` — that's what the local heuristic
(or a previous planner run) produced. Use it as a starting point. If
it's already strong, keep most of it; if it's weak or stale relative to
the transcript, rewrite. Aim for clear improvements, not stylistic
churn.

# The data

${inputRows.length === 0
  ? `(No panes need prompts on this piece. Output an empty JSON array.)`
  : `Each row is one pane that needs a prompt. \`voice\` is the spoken line
(transcript-derived when master is uploaded, planned voice line otherwise).
\`visualBrief\` is the storyboard plan-time visual note. \`currentPrompt\`
is the existing prompt to improve.`}

${JSON.stringify(inputRows, null, 2)}

# Output contract

Return ONLY a JSON array between the fences below. No prose, no markdown
fences, no commentary. Each element MUST have:

- sceneId   — the sceneId from the data table (string, exact match)
- paneSlot  — one of: primary | secondary | tertiary (string, exact match)
- kind      — one of: ai_image | ai_video | stock_image | stock_video | anchored_polaroid
- prompt    — non-empty string (1-2 sentences for ai_* and anchored_polaroid, 5-12 keywords for stock_*)

You may return FEWER entries than the input has rows (skip a row if you
can't meaningfully improve its currentPrompt). Do NOT invent rows that
weren't in the input.

Examples:
{ "sceneId": "scene-3", "paneSlot": "secondary", "kind": "ai_image", "prompt": "Macro studio photograph of a 22-karat gold bangle resting on bone-coloured silk, 9:16 vertical, warm gold lighting, shallow depth of field, no text, no watermarks." }
{ "sceneId": "scene-7", "paneSlot": "secondary", "kind": "anchored_polaroid", "prompt": "Editorial square photograph of a sleek 18K gold chain with a small zodiac pendant resting on bone silk, warm gold lighting, shallow depth of field, no text, no watermarks." }

Begin output below the fence:

${ASSET_PROMPTS_DELIMITER}
`;
}

/** v0.16 — exposed for the parser; same delimiter both sides agree on. */
export const ASSET_PROMPTS_DELIMITER_STRING = ASSET_PROMPTS_DELIMITER;
