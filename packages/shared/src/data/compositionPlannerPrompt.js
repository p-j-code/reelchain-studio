// v0.16 — Composition Planner Prompt.
//
// Renamed in v0.16 from reelAssemblerPrompt.js → compositionPlannerPrompt.js
// to make the name match what the file actually does (Phase 2 made it
// JSON-only; the "assembler" naming dated from when this was a
// per-treatment HTML-emitting prompt). The barrel re-exports both
// names for one release cycle; v0.17 drops the legacy alias.
//
// Phase 2 (v0.15) deletes the AI-as-renderer model entirely. The AI is
// now asked for ONE thing only: an editorial composition plan — which
// composition + which visual kind per pane, per scene. The
// deterministic compositionRenderer turns that plan into HTML.
//
// v0.23 (Phase 11) — extends the JSON contract with three new
// optional fields: `primaryAnimation`, `secondaryAnimation`,
// `tertiaryAnimation`, plus matching *AnimationProps. These pin
// which CSS animation should play in any pane whose *Kind is
// "css_animation". Without them (the v0.22 contract) the AI
// returned `kind: "css_animation"` with no animation id, the
// renderer fell back to an empty placeholder, and the user saw
// blank panes / unstyled PIP circles. The renderer's defensive
// fallback now uses caption-card-bg as the universal default, so
// the new fields are an editorial improvement — not a correctness
// requirement.
//
// Wire format (between `===COMPOSITION_PLAN_JSON===` and end of
// response):
//   [
//     { "sceneId": "scene-1", "composition": "solo", "primaryKind": "master_video", "hint": "open with face" },
//     { "sceneId": "scene-2", "composition": "split_vertical", "primaryKind": "master_video", "secondaryKind": "ai_image", "hint": "show the receipt on right" },
//     { "sceneId": "scene-14", "composition": "solo", "primaryKind": "css_animation", "primaryAnimation": "caption-card-bg", "hint": "closing CTA card" },
//     ...
//   ]
//
// Pre-Phase-2 the assembler was 1464 lines of CSS + per-treatment
// HTML templates the AI had to reproduce verbatim. v0.15 drops all
// of that — the prompt is now ~250 lines and the AI's job is small
// enough that chunking is no longer needed (chunked path deleted in
// the same release).
//
// Caption rule (Phase 1 invariant): the prompt MUST NOT ask for any
// caption HTML. Captions live in the React overlay.

import { fitScenesToDuration } from "../utils/fitScenesToDuration.js";

/** Source-of-truth list of valid Composition values for the prompt.
 *  v26 planner sees this list verbatim. v27 planner sees this list
 *  PLUS the v0.27.1 additions (pip_badge_*, lower_third) which are
 *  appended below where the prompt is built. */
const COMPOSITIONS = [
  "solo",
  "split_horizontal",
  "split_vertical",
  "split_thirds",
  "pip_top_left",
  "pip_top_right",
  "pip_bottom_left",
  "pip_bottom_right",
  "overlay",
  "sequence",
];

/** v0.27.1 — additional compositions available to v27-format pieces.
 *  Appended to the COMPOSITIONS list at prompt-build time when the
 *  piece carries rendererFormatVersion === "v27". v26 pieces don't
 *  see these ids (the v0.26 planner prompt and stored plans never
 *  reference them). */
const COMPOSITIONS_V27 = [
  "pip_badge_top_left",
  "pip_badge_top_right",
  "pip_badge_bottom_left",
  "pip_badge_bottom_right",
  "lower_third",
];

/** Source-of-truth list of valid VisualSourceKind values for the prompt. */
const KINDS = [
  "master_video",
  "ai_image",
  "stock_image",
  "ai_video",
  "stock_video",
  "css_animation",
  "none",
];

// ── v0.30 (Phase 3) — Caption template selection guidance ──────────
//
// Helper-built markdown block that tells the planner how to pick a
// piece-level caption preset based on script tone. Spliced into the
// v27 and v28 bodies near the brief so the AI considers caption
// choice early. v29 inherits from v28 and gets this for free. v26
// is legacy and does NOT receive this block — pieces on the v26
// renderer path are too old to benefit from a v0.30 caption preset,
// and the parser falls back to "broadcast-tight" when the field is
// absent.
//
// The 13 preset ids referenced here MUST match exactly the keys in
// CAPTION_TEMPLATES (packages/shared/src/data/captionTemplates.js).
// If a preset is added to that file, append a line here so the AI
// can pick it; if a preset is removed, remove the line and update
// CAPTION_TEMPLATE_GROUPS. The parser falls back to "broadcast-
// tight" on unknown ids — so a stale AI response with a removed
// preset id doesn't break the parse.
function buildCaptionTemplateSelectionBlock() {
  return `# Caption template selection (piece-level)

Pick ONE captionTemplateId for the entire piece, based on the script's tone and structure. Caption styling is a piece-level decision — every scene shares the same look (per-scene tweaks are available later for fine-tuning).

Return your choice in the top-level \`recommendedCaptionTemplateId\` field in the meta-JSON object that prefixes the scene array (see Output schema below).

Available presets (pick the closest match):

- "storyteller-serif": narrative, POV, storytime, relationship-arc, family-story tones. The italic-serif red-shadow style popular in Hinglish narrative reels.
- "storyteller-brand": same as storyteller-serif but for brand-led storytelling where legacy-gold + teal-shadow is the preferred treatment over the viral-coded red.
- "hormozi-bold": value-prop tones with "stop doing X / do Y" or "here is the truth" structure. Uppercase slam-style.
- "top-hook": question-opener or "wait for it..." hooks. The first 2-3 seconds carry a setup; the caption stays at top while the master video unfolds below.
- "center-hero": single-word price reveal, brand statement, headline moments. The whole frame is the message.
- "word-stack": emphasis-heavy scripts where ONE word carries the meaning of each line ("the price of GOLD has tripled"). The drop forces the emphasis word onto its own larger line.
- "karaoke-pop": fast-paced energetic delivery where the spoken-word highlight reinforces the cadence. Often used with brat/energy tones.
- "sticker-tilt": testimonial, credential ("BIS hallmarked since 1972"), badge-like single-statement scenes.
- "cinematic": editorial restraint, slow-burn, premium product reveal. Fraunces serif, transparent card.
- "bold-lower-third": educational segment, "did you know" style with strong CTA emphasis.
- "letterbox-hero": cinematic middle-anchored hero text with letterboxing.
- "broadcast-tight": general purpose subtitle replacement — the editorial-neutral default.
- "minimal": "calm confidence" / quiet luxury content. Small, lowercase, clean.

Default: "broadcast-tight" when none clearly fit.`;
}

// ── v0.30 (Phase 3) — Meta-JSON output instructions ────────────────
//
// The planner's wire format is historically a top-level JSON array
// between fences (see parseV27Plan in compositionPlanParser.ts). To
// add a piece-level field without breaking the array contract, the
// recommendation rides as a SEPARATE one-line meta-JSON object
// emitted BEFORE the array, both still inside the
// ===COMPOSITION_PLAN_JSON=== fence. The parser scans for the
// leading {...} object before falling through to the existing
// [...] array slice — backward compatible with legacy plans that
// emit no meta line (recommendation absent → no auto-apply).
//
// This helper returns the markdown block describing the new wire
// format. Spliced into the existing "# Output schema" section of
// v27 and v28 bodies.
function buildCaptionRecommendationOutputSchemaBlock() {
  return `**v0.30 (Phase 3) — Output format: meta-JSON line, then scene array.**

Before the scene-plan array, emit a single one-line JSON object with the piece-level caption recommendation. Then on the next line, the scene-plan array as before.

\`\`\`
{"recommendedCaptionTemplateId":"<one of the 13 preset ids above>"}
[
  { ...scene plan #1... },
  { ...scene plan #2... },
  ...
]
\`\`\`

Both the meta object and the scene array sit between the \`===COMPOSITION_PLAN_JSON===\` fence and the end of your output. Nothing else between them, no surrounding markdown, no commentary.

The \`recommendedCaptionTemplateId\` field must be a string equal to one of the 13 preset ids listed in the caption-template-selection section. If you genuinely can't pick, use \`"broadcast-tight"\`.`;
}

/**
 * Build the Phase-2 composition planner prompt.
 *
 * @param {object} piece    The ContentPiece (must carry storyboard.scenes).
 * @param {object} [profile] CreatorProfile — used for tone hints.
 * @returns {string}        Copy-pasteable prompt string for any AI chat.
 *
 * @deprecated v0.16: prefer buildCompositionPlannerPrompt (same
 *   function, clearer name). buildAssemblerPrompt remains as an alias
 *   through v0.16; v0.17 will drop it.
 */
export function buildAssemblerPrompt(piece, profile) {
  const scenes = piece?.storyboard?.scenes ?? [];

  // Master-video duration is the source of truth post-upload. If
  // planned scene durations don't sum to the real master length,
  // fitScenesToDuration scales them — same call the v0.14 prompt
  // used. Without it the AI gets stale durations.
  const masterDurationSec =
    typeof piece?.masterFootage?.fileMeta?.durationMs === "number"
      ? piece.masterFootage.fileMeta.durationMs / 1000
      : null;
  const fitted = fitScenesToDuration(scenes, masterDurationSec);
  const usableScenes = fitted.scenes;

  const totalDurationSec = usableScenes.reduce(
    (acc, s) => acc + (Number(s.durationSec) || 0),
    0,
  );

  // Decide whether to surface transcript segments or script lines.
  // Mirrors Phase 1's buildLocalCaptionTrack pattern: transcript
  // wins when the master is uploaded; script lines are the
  // pre-recording fallback.
  const transcriptSegments = piece?.masterFootage?.transcript?.segments;
  const useTranscript =
    Array.isArray(transcriptSegments) && transcriptSegments.length > 0;

  const sceneRows = usableScenes.map((s, i) => ({
    sceneId: s.id ?? `scene-${i + 1}`,
    index: i + 1,
    durationSec: Number(s.durationSec) || 0,
    voice: useTranscript
      ? (transcriptSegments[i]?.text ?? s.voice ?? "")
      : (s.voice ?? ""),
    visualBrief: s.visualBrief ?? "",
    /* Surface what the user has TODAY so the AI doesn't suggest a
       composition that drops their existing work. The renderer will
       respect the user's prior asset uploads regardless of what the
       AI returns; this is just so the AI has full context. */
    currentComposition: s.composition ?? null,
    currentPrimaryKind: s.primary?.kind ?? null,
    currentSecondaryKind: s.secondary?.kind ?? null,
  }));

  const audience = piece?.brief?.audienceNote ?? profile?.audienceNote ?? "";
  const tone = piece?.brief?.toneNote ?? "";
  const platform = piece?.brief?.primaryPlatform ?? profile?.platformId ?? "";
  const targetDuration = piece?.brief?.targetDurationSec ?? "";

  // v0.27.0 — branch the card library section on the piece's renderer
  // format version. v27-format pieces get the redesigned card names
  // (data-reveal, enumeration) as the canonical recommendations; v26-
  // format pieces continue to see the legacy library so existing reels
  // don't suddenly start ingesting unfamiliar ids on the next planner
  // run. The renderer is responsible for the actual visual; the
  // planner just picks an id appropriate to the format.
  //
  // v0.27.6b — the v26 / v27 split is now total. v27 pieces get a
  // template-first prompt (`buildV27PromptBody`) that asks for one
  // of five named templates per scene plus the template's inputs.
  // v26 pieces continue to see the v0.27.5 prompt (`buildV26PromptBody`)
  // verbatim — byte-identical contract. The output JSON shape forks
  // between the two: v26 emits {composition, primaryKind, ...}; v27
  // emits {template, templateInputs, rationale}. Two parsers (in
  // compositionPlanParser.ts) consume the two formats.
  //
  // v0.28.0c — v28 pieces get a third prompt body
  // (`buildV28PromptBody`) that adds the 8 anchored overlay
  // templates to the v27 template set and instructs the AI on
  // anchor coords (handX/handY) + master-video-hand awareness. The
  // wire format is the same as v27 ({template, templateInputs,
  // rationale}) — v28 reuses the v27 parser path with a flag that
  // enables anchored-template handling.
  // v0.29.0a — v29 pieces get a fourth prompt body
  // (`buildV29PromptBody`) which delegates to the v28 body and
  // appends the cookbook's Lever 04 voice rules. The wire format
  // is the same as v27/v28 ({template, templateInputs, rationale}) —
  // v29 reuses the v28 parser path. v0.29.0a does not introduce
  // cookbook patterns yet (those land in v0.29.0d); this body
  // exists so the dispatch is reachable from tests and so the
  // voice rules are in front of the AI from the moment a piece
  // is stamped v29 (v0.29.0c).
  const formatVersion = piece?.rendererFormatVersion ?? "v26";
  const isV29 = formatVersion === "v29";
  const isV28 = formatVersion === "v28";
  const isV27 = formatVersion === "v27";

  const args = {
    piece,
    audience,
    tone,
    platform,
    targetDuration,
    totalDurationSec,
    usableScenes,
    sceneRows,
    useTranscript,
  };

  if (isV29) return buildV29PromptBody(args);
  if (isV28) return buildV28PromptBody(args);
  if (isV27) return buildV27PromptBody(args);
  return buildV26PromptBody(args);
}

/**
 * v0.27.6b — v26 prompt body. The pre-v0.27.6b prompt verbatim,
 * extracted from `buildAssemblerPrompt` so the v27 path can have
 * its own body without duplicating the prep work.
 *
 * v26 pieces continue to plan in composition-and-card directly
 * (`{composition, primaryKind, primaryAnimation, ...}`). The wire
 * format is unchanged — `parseCompositionPlan` parses this output.
 *
 * No changes to this function from v0.27.5. If you find yourself
 * editing it, you are touching the v26 contract. Don't.
 */
function buildV26PromptBody({
  piece,
  audience,
  tone,
  platform,
  targetDuration,
  totalDurationSec,
  usableScenes,
  sceneRows,
  useTranscript,
}) {
  // Mirrors the original isV27 ternaries in this body. With the
  // dispatch above we know we're on the v26 branch, but several
  // sections still reference an `isV27` flag locally for the
  // existing card-library fork (some cards ship to both versions).
  const isV27 = false;
  return `You are an editorial planner for a 9:16 short-form video reel (Instagram Reel / YouTube Short / TikTok).

Your ONLY job is to choose, for each scene, the best COMPOSITION (layout shape) and the KIND of visual source per pane. You DO NOT emit HTML, CSS, captions, or any markup. The renderer is a deterministic TypeScript module — your role is purely editorial.

# Brief

- Audience: ${audience || "general"}
- Tone: ${tone || "default"}
- Platform: ${platform || "instagram"}
- Target total duration: ${targetDuration || "unspecified"}s
- Actual planned duration: ${totalDurationSec.toFixed(2)}s
- Scene count: ${usableScenes.length}
- Master video uploaded: ${piece?.masterFootage?.fileRef ? "yes" : "no"}
- Transcript available: ${useTranscript ? "yes (drives caption timing)" : "no (scenes use planned timing)"}

# Composition vocabulary

Each scene has ONE composition (the layout shape) and per-pane visual kinds:

Compositions:
${[...COMPOSITIONS, ...(isV27 ? COMPOSITIONS_V27 : [])].map((c) => `  - ${c}`).join("\n")}

VisualSourceKinds (for primaryKind / secondaryKind / tertiaryKind):
${KINDS.map((k) => `  - ${k}`).join("\n")}

# When to pick which primary visual kind (v0.27.8 — IMPORTANT)

The default temptation is to pick master_video for almost every
scene because the user uploaded a master and master_video is
"safe." Don't. A 26-scene reel where 24 scenes are master_video
primary reads as monotonous regardless of how varied the
compositions are. The diversity validator (v0.27.8) WILL flag a
reel with too few non-master primary scenes and force a revision.

Use each kind for what it's good at:

- master_video — when the creator's face IS the visual. Direct
  address ("So what are the better options?"), reaction beats,
  reveals where seeing the speaker's expression matters, and
  tagline / punchline lines. Default to this for the first scene
  and for any line where the AI couldn't reliably picture
  something better.

- ai_image — when the scene references something CONCRETE that
  the master video doesn't show: a chart ("rate chal raha hai
  13400" → bar chart), a product (a specific gold coin, a
  jewelry piece), a place (a temple, a market), a historical
  photo (a 2017 newspaper headline), an infographic. Prefer
  ai_image over master_video whenever the creator is talking
  ABOUT a thing rather than directly TO the camera.

- ai_video — when motion adds editorial value: process shots
  (gold being weighed, a karigar at work), b-roll of a place
  in motion (a busy market, a temple at dawn), close-ups of
  a product being handled. ai_video is more expensive than
  ai_image — pick it when motion specifically matters, not as
  a default.

- stock_image / stock_video — for things AI can't reliably
  generate: real news footage, real people, recognizable
  landmarks where authenticity matters. Use sparingly — most
  jewelry / finance content is better served by ai_image.

- css_animation — for data, lists, comparisons, alerts, single-
  word emphasis. The 8-card library covers the structural
  beats most reels need. A scene with a numeric stat is almost
  always better as solo + data-reveal (full-screen) than as
  master_video + pip_badge corner stamp.

- none — only when secondary / tertiary slot doesn't apply.
  Don't use as primary.

# Kind diversity rule (v0.27.8 validator enforces these — HARD)

- A reel of 6+ scenes MUST contain AT LEAST one scene where
  primaryKind is ai_image, stock_image, ai_video, or stock_video.
  css_animation primaries DO NOT count — those are typographic
  cards, not b-roll.
- The non-master-video primary count must be at least
  ceil(totalScenes / 7). For a 26-scene reel that's 4 non-master
  scenes; for a 14-scene reel, 2; for an 8-scene reel, 2.
- Together these rules mean a typical 26-scene reel should plan
  roughly: 12-14 master_video, 4-6 css_animation primary,
  3-4 ai_image, 1-3 ai_video / stock_video, 2-4 lower_third
  with css_animation in secondary. Adjust to script content
  but distribute deliberately.

Pane usage by composition:
- solo                           → primary only
- split_horizontal               → primary (top), secondary (bottom)
- split_vertical                 → primary (left), secondary (right)
- split_thirds                   → primary, secondary, tertiary (3 stacked)
- pip_top_left / pip_top_right /
  pip_bottom_left / pip_bottom_right
                                 → primary (full-bleed), secondary (~32-40% rounded-rect PIP)
- overlay                        → primary (full-bleed), secondary (50% opacity)
- sequence                       → primary (first half), secondary (second half)${
    isV27
      ? `
- pip_badge_top_left / pip_badge_top_right /
  pip_badge_bottom_left / pip_badge_bottom_right
                                 → primary (full-bleed), secondary (~22% small-text BADGE; price ticker / certification / hallmark callout). Distinct from pip_*: use pip_badge_* when the corner content is short text and a 40% PIP would be too dominant.
- lower_third                    → primary (upper 75%), secondary (lower 25% caption strip painted with --mood-surface bg). Use for talking-head + on-screen-words beats. The React caption overlay places its text in the strip's bounds; secondary may also carry a small css_animation (e.g. stamp-reveal as a closing CTA badge inside the strip).`
      : ""
  }

# CSS Animation library (v0.23 — REQUIRED when *Kind === "css_animation")

When you pick \`css_animation\` for a primary / secondary / tertiary
pane you MUST also pick which animation.${
    isV27
      ? `

This piece is rendered under v0.27 (Visual System 1.0). Prefer the
v0.27 card names below. Legacy v0.26 names (numbered-list, bill-card)
also work — the parser routes both shapes to a valid render — but the
v0.27 names match the redesigned visuals you should be planning for.

The 8 IDs you can use (v0.27 set):

- enumeration         — voice enumerates items (1, 2, 3…). Number is hero, text is body.
                        Props: { items: string[] } (3–5 items)
                        Looks: editorial (default) | dark-frame
                        Replaces v0.26 numbered-list (same prop shape).
- comparison-chips    — "X vs Y" / before-vs-after beats. Stat → hero, label → eyebrow.
                        Props: { before: { label, stat }, after: { label, stat } }
                        Looks: editorial (default) | poster | dark-frame
- data-reveal         — invoices, prices, totals, line-items. The data IS the visual.
                        Props: { eyebrow?: string, heroIndex?: number, lines: [{ label, amount }] }
                        Looks: editorial (default) | dark-frame
                        Replaces v0.26 bill-card. heroIndex picks which line is hero (default 0).
- solution-card       — problem→solution beats. Eyebrow tags, no arrow glyph.
                        Props: { problem, solution }
                        Looks: editorial (default) | poster | dark-frame
- alert-banner        — warnings, "STOP", legal notices. Headline → display tier, no bottom border.
                        Props: { severity: "warning"|"info"|"critical", headline }
                        Looks: editorial (default) | dark-frame
- stamp-reveal        — single-word emphasis. Pure typography, no rotation, hero tier.
                        Props: { text }
                        Looks: editorial (default) | poster | dark-frame
- caption-card-bg     — DEPRECATED in v0.27.0; replaced by lower_third
                        composition in v0.27.1. Avoid for new scenes.
- letterbox-text-bg   — DEPRECATED in v0.27.0; replaced by lower_third
                        composition in v0.27.1. Avoid for new scenes.

If you don't have enough context to pick a specific animation for a
DEPRECATED-card-shaped beat (closing CTA, etc.), prefer 'stamp-reveal'
or 'data-reveal' — those carry the v0.27 visual identity. The lower_third
composition replaces caption-card-bg fully in v0.27.1.`
      : ` The 8 IDs you can use:

- numbered-list       — voice enumerates items (1, 2, 3…). Props: { items: string[] } (3–5 items)
                        Looks: editorial (default) | poster | mono-card | dark-frame | soft-grain
- comparison-chips    — "X vs Y" / before-vs-after beats. Props: { before: { label, stat }, after: { label, stat } }
                        Looks: editorial (default) | poster | dark-frame
- bill-card           — invoices, prices, totals, line-items. Props: { lines: [{ label, amount }] }
                        Looks: editorial (default) | dark-frame | soft-grain
- solution-card       — problem→solution beats. Props: { problem, solution }
                        Looks: editorial (default) | poster | dark-frame
- alert-banner        — warnings, "STOP", legal notices. Props: { severity: "warning"|"info"|"critical", headline }
                        Looks: editorial (default) | dark-frame
- stamp-reveal        — single-word emphasis (a stamp animation). Props: { text }
                        Looks: editorial (default) | poster | dark-frame
- caption-card-bg     — clean background for the React caption overlay
                        to sit on (no props needed). USE THIS for CTA /
                        closing scenes — leaves room for the overlay
                        text without a competing animation.
                        Looks: editorial (default) | poster | dark-frame | soft-grain
- letterbox-text-bg   — vintage 4:3 letterbox treatment for cinematic
                        moments (no props needed). Looks: editorial only.

If you pick \`css_animation\` for the closing CTA scene, use
\`caption-card-bg\` — it provides a clean canvas for the React caption
overlay to place text on without competing with a real animation.

If you don't have enough context to pick a specific animation, default
to \`caption-card-bg\` — never leave the field blank.`
  }

# Look variants (v0.26 — OPTIONAL when *Kind === "css_animation")

The "look" is the visual treatment / palette of an animation, separate
from its layout. Same card, same content, different paint:

- editorial   — default. Bone background, gold accent, restrained.
                When in doubt, use this — it's the universal baseline.
- poster      — gold background, ink type. Loud, magazine-cover read.
                Good for OPEN beats and emphatic comparisons.
- mono-card   — paper background, monospace type, receipt vibe.
                Good for "data" or "evidence" beats.
- dark-frame  — ink (dark) background, bone type, gold accent.
                Good for ALARM / serious beats and luxury context.
- soft-grain  — bone with a subtle grain texture. Premium / heritage.
                Good for craftsmanship / artisan beats.

Editorial guidance for picking a look:

- Default to NOT shipping a *Look field at all → renders editorial.
  Only ship one when there's a clear editorial reason to vary.
- Use the SAME look across all panes within a scene unless there's
  a deliberate reason to contrast (e.g. master video + dark-frame
  PIP card). Mixing 3 different looks in one scene reads as chaos.
- Don't change look every scene — pick a reel-wide "house look"
  (often editorial) and reach for variants only on accent beats.
- Each card supports a SUBSET of looks (see per-card list above).
  Picking a look the card doesn't support falls back to editorial
  with a warning — not the end of the world but wastes a turn.

# Editorial guidance

- OPEN strong: scene 1 is usually solo + master_video for direct address.
- CLOSE clearly: the LAST scene MUST be either solo + css_animation
  (preferred — stamp-reveal "FOLLOW" / "SAVE" works well) OR
  lower_third with a css_animation in the secondary pane. A face-beat
  closing scene leaves the reel without a graphic call to action and
  will be REJECTED in the diversity validator (v0.27.7).
- COMPOSITION DIVERSITY (HARD RULES — v0.27.7 validator enforces these):
  - No single composition family may cover more than 35% of total
    scenes. Families are: solo, split_*, pip_* (4 corner PIPs),
    pip_badge_* (4 corner badges), overlay, sequence, lower_third.
    On a 26-scene reel that means MAX 9 scenes in any family
    (other than solo, which has no cap because it's the universal
    baseline).
  - No composition family may run for more than 2 consecutive
    scenes. Three pip_badge_* in a row reads as monotonous even
    if the corners differ.
  - When two adjacent scenes both reference numeric stats on the
    SAME subject, prefer ONE solo + css_animation card
    (data-reveal / comparison-chips) covering both, rather than
    two separate corner-badge stamps. One full-screen card with
    both stats lands harder than two corner badges back-to-back.
- Splits / PIP / overlay: use SPARINGLY for contrast. Each non-solo
  composition family should appear in roughly 10-30% of scenes —
  not 50%, not 5%.
- css_animation: prefer for list-y, comparison-y, or "alert" beats.
  An enumeration / data-reveal / comparison-chips card in solo is
  almost always stronger than a face-beat with a corner badge of
  the same content.
- PIP card content density (v0.26.1): when a css_animation lands in
  a PIP corner, the renderer auto-truncates content for legibility:
    - numbered-list shows max 3 items in PIP (props can list more,
      items 4-5 are hidden via CSS).
    - bill-card shows max 3 line items in PIP (props can list more,
      items 4-6 are hidden).
    - solution-card hides the 'PROBLEM'/'SOLUTION' eyebrow labels in
      PIP; only the body text reads.
  Plan PIP-bound content with these caps in mind: a "5 things to know"
  list belongs in solo, not PIP. If an enumeration is essential AND
  the scene needs creator narration alongside, prefer split_vertical
  over PIP — the split tile gets full readable space.

# The data

Scenes (one row per scene; voice is the spoken line, visualBrief is the
plan-time visual note, current* shows what the user has chosen so far):

${JSON.stringify(sceneRows, null, 2)}

# Output contract

Return ONLY a JSON array between the fences below. No prose, no HTML,
no code blocks, no commentary. Every element must have:

- sceneId      — the sceneId from the scenes table above (string)
- composition  — one of the Composition values above (string)
- primaryKind  — one of the VisualSourceKind values (string)
- secondaryKind — required when composition is not "solo" (string, optional otherwise)
- tertiaryKind — required only when composition is "split_thirds" (string, optional otherwise)
- primaryAnimation   — REQUIRED when primaryKind is "css_animation".
                       One of the 8 IDs from the CSS Animation library above.
- secondaryAnimation — REQUIRED when secondaryKind is "css_animation".
- tertiaryAnimation  — REQUIRED when tertiaryKind is "css_animation".
- primaryAnimationProps   — OPTIONAL object with the animation's props
                            (e.g. { items: ["one", "two", "three"] }
                            for numbered-list, or { problem, solution }
                            for solution-card).
- secondaryAnimationProps — OPTIONAL object — same shape, for the
                            secondary pane's animation.
- tertiaryAnimationProps  — OPTIONAL object — same shape, for the
                            tertiary pane's animation.
- primaryLook   — OPTIONAL string. Visual look variant for the primary
                  pane's animation. One of: "editorial" | "poster" |
                  "mono-card" | "dark-frame" | "soft-grain". Must be
                  in the chosen card's supported looks (see per-card
                  list above). Omit to use the card's default
                  (editorial). Most scenes should omit this.
- secondaryLook — OPTIONAL string — same, for the secondary pane.
- tertiaryLook  — OPTIONAL string — same, for the tertiary pane.
- hint         — one short sentence explaining the editorial choice (string, optional)

Example for ONE scene that uses a css_animation primary:
{ "sceneId": "scene-14", "composition": "solo", "primaryKind": "css_animation", "primaryAnimation": "caption-card-bg", "hint": "closing CTA — clean canvas under the React overlay" }

Example with parametric props:
{ "sceneId": "scene-7", "composition": "solo", "primaryKind": "css_animation", "primaryAnimation": "numbered-list", "primaryAnimationProps": { "items": ["BIS-hallmark", "Lab-grown", "Natural"] }, "hint": "voice lists three diamond categories" }

Example with secondary css_animation in a PIP layout:
{ "sceneId": "scene-2", "composition": "pip_top_right", "primaryKind": "master_video", "secondaryKind": "css_animation", "secondaryAnimation": "stamp-reveal", "secondaryAnimationProps": { "text": "VERIFIED" }, "hint": "stamp reveal in the corner while creator narrates" }

Example with a non-default look (use sparingly — most scenes omit *Look):
{ "sceneId": "scene-5", "composition": "solo", "primaryKind": "css_animation", "primaryAnimation": "alert-banner", "primaryAnimationProps": { "severity": "critical", "headline": "GST mismatch detected" }, "primaryLook": "dark-frame", "hint": "serious beat — dark-frame look reinforces the critical severity" }

Example without css_animation (most scenes):
{ "sceneId": "scene-3", "composition": "split_vertical", "primaryKind": "master_video", "secondaryKind": "ai_image", "hint": "show the price chart while the creator narrates" }

Begin output below the fence:

===COMPOSITION_PLAN_JSON===
`;
}

/**
 * v0.27.6b — v27 prompt body. Template-first.
 *
 * The AI is asked to pick ONE of five named templates per scene
 * (hero_statement, data_reveal, comparison, lower_third_caption,
 * cinematic_quote) plus the template's inputs (hero word, data
 * rows, etc.). Reelchain's `parseV27Plan` (in compositionPlanParser.ts)
 * expands each template to a standard Scene shape (composition +
 * primary + secondary + mood + captionPosition) before the plan
 * persists to IndexedDB. The renderer never sees a "template" name.
 *
 * Decision 1 = B (planner-only preset). The wire format here is
 * NOT the same as the v26 prompt's wire format. v26 emits
 * {composition, primaryKind, primaryAnimation, ...}; v27 emits
 * {template, templateInputs, rationale}. parseCompositionPlan
 * branches on format version to handle both.
 *
 * Pacing rule: 30-40% lower_third_caption, 40-50% hero / data /
 * comparison, 10-20% cinematic_quote. Three full worked examples
 * teach the rule by demonstration — LLMs follow examples better
 * than rules.
 */
function buildV27PromptBody({
  piece,
  audience,
  tone,
  platform,
  targetDuration,
  totalDurationSec,
  usableScenes,
  sceneRows,
  useTranscript,
}) {
  const sceneList = sceneRows
    .map(
      (s) =>
        `  ${s.index}. sceneId="${s.sceneId}" (${s.durationSec.toFixed(1)}s) — ${s.voice ? s.voice.replace(/"/g, '\\"').slice(0, 200) : "(no voice)"}`,
    )
    .join("\n");

  return `You are planning the visual composition of a short-form video reel for an Indian jewelry / finance creator. The reel is in Reelchain v27 format, which uses scene TEMPLATES instead of raw compositions.

Each scene picks ONE template. The template determines the geometry, the card, the mood, and the caption position. You provide the template's INPUTS (hero word, data rows, etc.). Reelchain expands the template to a full Scene shape before rendering.

Output is JSON. Schema described at the bottom.

# Brief

- Audience: ${audience || "general"}
- Tone: ${tone || "default"}
- Platform: ${platform || "instagram"}
- Target total duration: ${targetDuration || "unspecified"}s
- Actual planned duration: ${totalDurationSec.toFixed(2)}s
- Scene count: ${usableScenes.length}
- Master video uploaded: ${piece?.masterFootage?.fileRef ? "yes" : "no"}
- Transcript available: ${useTranscript ? "yes (drives caption timing)" : "no (scenes use planned timing)"}

${buildCaptionTemplateSelectionBlock()}

# Templates

## hero_statement

A single hero word, number, or short phrase fills the entire frame. The most powerful template — use it for the moments people will pause and screenshot.

When to use:
- A number that anchors the reel ("₹13,400", "4.7×", "+2.5%", "8%")
- A severity statement that needs to land hard ("BANNED", "ILLEGAL", "8% LOSS", "SCAM ALERT")
- A single-concept anchor that the rest of the scene supports ("ETF", "FOLLOW", "SEBI")

Inputs:
- \`hero\` (string, required): the word/number that fills the frame. Keep it 1-12 characters. Do NOT include sentences.
- \`severity\` ("info" | "warning" | "critical", optional): if the statement is alarming, set "critical" and the template will paint dark-frame red.

Duration norm: 1.5-3 seconds. Long enough to read, short enough to feel punchy.

## data_reveal

Multi-row data with one row tagged as the hero. The eye lands on the hero row first, then scans the supporting rows.

When to use:
- Pricing breakdowns ("Gold 24K — ₹6,420 / Making — 12% / GST — 3%")
- Stat comparisons with multiple metrics
- Cost / loss breakdowns ("3% GST + 5% spread = 8% loss")

Inputs:
- \`rows\` (array of {label, amount}, required): 2-5 rows. Don't exceed 5; the eye can't track more.
- \`heroIndex\` (number, optional, default 0): which row is hero-tier. Pick the row that contains the punchline.
- \`eyebrow\` (string, optional, default "Pricing"): a 1-2 word section label above the rows. Examples: "Pricing", "Breakdown", "Returns", "Cost".

Duration norm: 4-6 seconds. Data needs read time.

## comparison

Two stamps side-by-side, vertical split. Use for binary contrasts where each side is a single short value.

When to use:
- Before / after with single value ("₹2,800" → "₹13,400")
- Real vs fake ("CERTIFIED" vs "FAKE")
- Old vs new ("SGB" vs "ETF")

Inputs:
- \`pair\` (array of two strings, required): [left, right]. Each string 1-12 characters.

Duration norm: 2-4 seconds.

## lower_third_caption

The talking head fills the upper 75% of the frame, a caption strip fills the lower 25% painted in mood color. The connective tissue between hero scenes — explanatory voice-over where the creator's face matters more than the data.

When to use:
- Connective explanation lines that introduce or transition between hero scenes
- Storytelling beats where the creator's expression carries weight
- Anything that's NOT a number, severity, comparison, or CTA

Inputs: (none — caption text comes from the script line)

Duration norm: 2-4 seconds.

## cinematic_quote

A pull-quote in italic display-tier text, optionally with an attribution line. The closing card; the philosophical landing.

When to use:
- Closing CTAs at the LAST scene of the reel ("Save kar lo aur share karo" / "Follow for more")
- Hook payoff lines that land an idea cinematically
- Philosophical or wisdom-tier statements

Inputs:
- \`hero\` (string, required): the quote text. 4-15 words.
- \`attribution\` (string, optional): "— [name]" line, if relevant.

Duration norm: 3-4 seconds.

# Pacing rule (THIS IS A HARD CONSTRAINT)

Across the entire reel:

- 30-40% of scenes should be \`lower_third_caption\` (the talking head's connective tissue)
- 40-50% should be \`hero_statement\`, \`data_reveal\`, or \`comparison\` (the data IS the subject)
- 10-20% should be \`cinematic_quote\` (the punctuation, especially the close)

If your plan is more than 70% lower_third_caption, you are relying on the talking head as a crutch. Reels that go viral on Indian finance / jewelry Instagram have hero scenes every 3-5 seconds. The talking head establishes trust at the start and end; the middle is where the data lands.

Specifically:
- The OPENING scene (index 0) should usually be \`lower_third_caption\` (the creator's face hooks the viewer).
- The NEXT 1-3 scenes should usually be \`hero_statement\` variants (the hook payoff — the number, the verdict).
- The CLOSING scene (last index) should usually be \`cinematic_quote\` with the CTA.

# Output schema

Output a JSON array of scene plans, one per scene, in scene order. Wrap the array between the \`===COMPOSITION_PLAN_JSON===\` fence and end-of-output. Each plan:

\`\`\`json
{
  "sceneId": "string (matches the script line's scene id)",
  "template": "hero_statement" | "data_reveal" | "comparison" | "lower_third_caption" | "cinematic_quote",
  "templateInputs": {
    /* keys depend on template — see the template definitions above */
  },
  "rationale": "1-sentence why-this-template (helps the user review and tune)"
}
\`\`\`

The \`rationale\` field is short — one sentence, plain English, written for a non-technical creator. It surfaces in the storyboard UI under each scene so the user can see why you picked the template and override it scene-by-scene.

${buildCaptionRecommendationOutputSchemaBlock()}

# Worked examples

The pacing rule lands when you see it in three full reels. Read these carefully — the AI you replace tended to over-use lower_third_caption; these examples show the right distribution.

## Example 1 — SGB reel (26 scenes)

Topic: Sovereign Gold Bonds went from ₹2,800 in 2017 to ₹13,400 today; the scheme is now banned; the creator explains alternatives. Distribution: 12 lower_third_caption, 8 hero_statement, 1 data_reveal, 1 comparison, 1 cinematic_quote, 3 narrative-with-numbers (lower_third by intent — the number is embedded in the explanation, not the message).

This example is RETUNED in v0.27.6d to match what real on-script classification produces. The pre-v0.27.6d version of this example was over-hero — 13 hero_statements compressed every numeric beat into a stamp and lost the connective explanation that holds a 26-scene reel together. Aim for the distribution below; deviate only when the script genuinely IS more hero-dense (festival lists, name-recall reels).

\`\`\`json
[
  { "sceneId": "sc_1",  "template": "lower_third_caption", "templateInputs": {}, "rationale": "Opening hook — creator's face establishes the topic." },
  { "sceneId": "sc_2",  "template": "hero_statement", "templateInputs": { "hero": "₹13,400" }, "rationale": "Today's price — the punchline number, fill the frame." },
  { "sceneId": "sc_3",  "template": "lower_third_caption", "templateInputs": {}, "rationale": "Multiplier callout — the 'chaar guna' line reads better with face context than as a stamp." },
  { "sceneId": "sc_4",  "template": "hero_statement", "templateInputs": { "hero": "BANNED", "severity": "critical" }, "rationale": "Scheme shutdown — dark-frame the severity word." },
  { "sceneId": "sc_5",  "template": "hero_statement", "templateInputs": { "hero": "STOP", "severity": "critical" }, "rationale": "Tranche issuance halted — single severity stamp." },
  { "sceneId": "sc_6",  "template": "lower_third_caption", "templateInputs": {}, "rationale": "Long narrative beat about secondary-market premium — needs face for context, the 8% number is embedded prose, not the message." },
  { "sceneId": "sc_7",  "template": "hero_statement", "templateInputs": { "hero": "14500" }, "rationale": "Entry price as a single hero number." },
  { "sceneId": "sc_8",  "template": "hero_statement", "templateInputs": { "hero": "8%", "severity": "critical" }, "rationale": "Day-one loss — number IS the warning, dark-frame." },
  { "sceneId": "sc_9",  "template": "lower_third_caption", "templateInputs": {}, "rationale": "Pivot to alternatives — face for the recommendation." },
  { "sceneId": "sc_10", "template": "data_reveal", "templateInputs": { "rows": [ { "label": "GST", "amount": "3%" }, { "label": "Spread", "amount": "5%" }, { "label": "Premium", "amount": "18%" } ], "heroIndex": 2, "eyebrow": "Costs" }, "rationale": "Physical gold cost breakdown — explicit three-row list, premium is the punchline." },
  { "sceneId": "sc_11", "template": "lower_third_caption", "templateInputs": {}, "rationale": "Digital gold contrast — narrative with embedded numbers, no clean list shape." },
  { "sceneId": "sc_12", "template": "comparison", "templateInputs": { "pair": ["SGB", "PHYSICAL GOLD"] }, "rationale": "The verdict — side-by-side stamps." },
  { "sceneId": "sc_13", "template": "hero_statement", "templateInputs": { "hero": "₹100" }, "rationale": "Minimum SIP — accessibility number heroes." },
  { "sceneId": "sc_14", "template": "lower_third_caption", "templateInputs": {}, "rationale": "SIP math narrative — embedded numbers don't form a clean list, face carries the explanation." },
  { "sceneId": "sc_15", "template": "hero_statement", "templateInputs": { "hero": "12%" }, "rationale": "Long-term gold CAGR — single number." },
  { "sceneId": "sc_16", "template": "hero_statement", "templateInputs": { "hero": "14%" }, "rationale": "Equity CAGR for contrast — single number." },
  { "sceneId": "sc_17", "template": "lower_third_caption", "templateInputs": {}, "rationale": "Portfolio sizing narrative — '₹1 crore' and '20 saal' read as embedded numbers, not hero stamps." },
  { "sceneId": "sc_18", "template": "lower_third_caption", "templateInputs": {}, "rationale": "Tax-treatment intro — face for the structural explanation." },
  { "sceneId": "sc_19", "template": "lower_third_caption", "templateInputs": {}, "rationale": "LTCG mechanics — '3 saal' and '20%' embedded in narrative." },
  { "sceneId": "sc_20", "template": "lower_third_caption", "templateInputs": {}, "rationale": "Digital gold tax structure — same '3 saal' / '20%' pattern, narrative beat." },
  { "sceneId": "sc_21", "template": "hero_statement", "templateInputs": { "hero": "TAX-FREE" }, "rationale": "SGB maturity highlight — the editorial silver lining." },
  { "sceneId": "sc_22", "template": "lower_third_caption", "templateInputs": {}, "rationale": "Personal opinion — face on screen for trust." },
  { "sceneId": "sc_23", "template": "lower_third_caption", "templateInputs": {}, "rationale": "Allocation framework — '60-30-10' is a hyphenated multi-segment number, currently classifies as lower_third (a future tuning may promote)." },
  { "sceneId": "sc_24", "template": "lower_third_caption", "templateInputs": {}, "rationale": "Range '10% se 15%' — two numbers in a range, falls to lower_third (a future tuning may treat as hero range)." },
  { "sceneId": "sc_25", "template": "lower_third_caption", "templateInputs": {}, "rationale": "Patience-tier wisdom — face carries the line." },
  { "sceneId": "sc_26", "template": "cinematic_quote", "templateInputs": { "hero": "Aur aise hi informative videos ke liye mujhe follow kijiye.", "attribution": "@yourbrand" }, "rationale": "Closing CTA — pull-quote with creator handle." }
]
\`\`\`

Distribution: 12 lower_third_caption (46%), 8 hero_statement (31%), 1 data_reveal (4%), 1 comparison (4%), 1 cinematic_quote (4%) — 23 of 26 scenes; the remaining 3 scenes (sc_22, sc_23, sc_24) are also lower_third_caption (15 total = 58% lower_third). Within the pacing rule's upper bound of 70%; the explanatory beats hold the reel together. The retuned target shifts the previous version's over-hero distribution toward the v0.27.6c classifier baseline — the result is fewer compressed hero stamps and more breathing-room for the narrative voice.

## Example 2 — Diamond engagement-ring reel (10 scenes)

Topic: How to buy a diamond ring without overpaying. Shorter format.

\`\`\`json
[
  { "sceneId": "sc_1",  "template": "lower_third_caption", "templateInputs": {}, "rationale": "Hook — creator addresses brides-to-be." },
  { "sceneId": "sc_2",  "template": "hero_statement", "templateInputs": { "hero": "4Cs" }, "rationale": "Cut, color, clarity, carat — the framework, hero phrase." },
  { "sceneId": "sc_3",  "template": "data_reveal", "templateInputs": { "rows": [ { "label": "Cut", "amount": "Excellent" }, { "label": "Color", "amount": "G-H" }, { "label": "Clarity", "amount": "VS1-VS2" }, { "label": "Carat", "amount": "0.5-1.0" } ], "heroIndex": 0, "eyebrow": "Sweet spot" }, "rationale": "Recommended grades — cut is hero because it dominates sparkle." },
  { "sceneId": "sc_4",  "template": "lower_third_caption", "templateInputs": {}, "rationale": "Why cut matters most — face for trust on the opinion." },
  { "sceneId": "sc_5",  "template": "comparison", "templateInputs": { "pair": ["LAB-GROWN", "MINED"] }, "rationale": "The big choice — lab-grown versus mined, side by side." },
  { "sceneId": "sc_6",  "template": "hero_statement", "templateInputs": { "hero": "70%" }, "rationale": "Lab-grown saving versus mined at same specs." },
  { "sceneId": "sc_7",  "template": "hero_statement", "templateInputs": { "hero": "GIA" }, "rationale": "The certification you must demand." },
  { "sceneId": "sc_8",  "template": "hero_statement", "templateInputs": { "hero": "FAKE", "severity": "critical" }, "rationale": "Without GIA, anything goes — dark-frame the warning." },
  { "sceneId": "sc_9",  "template": "lower_third_caption", "templateInputs": {}, "rationale": "Closing thought — face for the recommendation." },
  { "sceneId": "sc_10", "template": "cinematic_quote", "templateInputs": { "hero": "Save this for the next time you walk into a jewelry showroom.", "attribution": "@yourbrand" }, "rationale": "Closing CTA — actionable save instruction." }
]
\`\`\`

Distribution: 3 lower_third_caption (30%), 4 hero_statement (40%), 1 data_reveal (10%), 1 comparison (10%), 1 cinematic_quote (10%). Slightly under on lower_third_caption, but the data and comparison scenes carry the mid-section. Hits the rule.

## Example 3 — Festival calendar reel (6 scenes)

Topic: Five auspicious gold-buying dates this year. Hero-heavy because each festival IS a name to remember.

\`\`\`json
[
  { "sceneId": "sc_1", "template": "lower_third_caption", "templateInputs": {}, "rationale": "Hook — five festivals coming up, save this list." },
  { "sceneId": "sc_2", "template": "hero_statement", "templateInputs": { "hero": "AKSHAYA" }, "rationale": "Akshaya Tritiya — the most auspicious gold-buying day." },
  { "sceneId": "sc_3", "template": "hero_statement", "templateInputs": { "hero": "DHANTERAS" }, "rationale": "The Diwali kickoff — peak buying day." },
  { "sceneId": "sc_4", "template": "hero_statement", "templateInputs": { "hero": "GUDI PADWA" }, "rationale": "Maharashtra new year — regional hero day." },
  { "sceneId": "sc_5", "template": "hero_statement", "templateInputs": { "hero": "PUSHYA" }, "rationale": "Pushya nakshatra — monthly auspicious window." },
  { "sceneId": "sc_6", "template": "cinematic_quote", "templateInputs": { "hero": "Save this list — your jeweler will thank you for it.", "attribution": "@yourbrand" }, "rationale": "Closing CTA — save instruction." }
]
\`\`\`

Distribution: 1 lower_third_caption (17%), 4 hero_statement (67%), 1 cinematic_quote (17%). Heavy on hero, low on lower_third — appropriate for a name-list reel where each name IS the visual. The pacing rule's lower-bound is broken by design here; that's what a 6-scene name-reel looks like.

# Scenes to plan

Plan one entry per scene, in order. The script lines (or transcript segments when available) are below — read each, then pick the template that matches the editorial intent of that line:

${sceneList}

# Final reminders

- One template per scene. No exceptions.
- Hero strings are SHORT — 1-12 characters for hero_statement and comparison, 4-15 words for cinematic_quote, 2-5 rows for data_reveal.
- The CLOSING scene should almost always be cinematic_quote (or hero_statement when the closing line is a single CTA word like "FOLLOW").
- Every entry needs a rationale. One sentence, plain English.
- **v0.30 (Phase 3)**: emit the one-line \`{"recommendedCaptionTemplateId":"<id>"}\` meta object BEFORE the scene array. Pick the preset id by script tone — see the caption-template selection section above. Default to \`"broadcast-tight"\` if uncertain.
- Output BETWEEN the fences. No preamble, no markdown, no commentary. Just the meta object on its own line, then the JSON array.

Begin output below the fence:

===COMPOSITION_PLAN_JSON===
`;
}

/**
 * v0.28.0c — v28 prompt body. Template-first like v27, with the
 * 8 anchored overlay templates added.
 *
 * The wire format is the SAME as v27 ({template, templateInputs,
 * rationale} per scene) — v28 doesn't introduce a new schema. The
 * differences from v27:
 *   1. Eight new template names: anchored_statbadge, anchored_infocard,
 *      anchored_polaroid, anchored_sticker, anchored_miniphone,
 *      anchored_coinstack, anchored_scroll, anchored_stamp.
 *   2. Anchor coords (handX, handY) live INSIDE templateInputs
 *      for anchored templates only. The parser maps them up to
 *      Scene.handX / Scene.handY at parse time.
 *   3. A `masterVideoHasSpeakerHand: boolean` flag in the brief
 *      gates anchored templates — when false, the AI is asked to
 *      avoid them entirely (anchored overlays floating without a
 *      hand look broken).
 *
 * v27 templates are CARRIED OVER unchanged — their descriptions
 * are verbatim from the v27 prompt body so the AI's reasoning
 * about narrative pacing transfers. v28 pieces frequently want a
 * mix of anchored and non-anchored scenes (intro / outro stay
 * lower_third_caption / cinematic_quote; data beats route to
 * anchored variants).
 *
 * Prompt size budget (per v0.28.0c spec): ~6KB. The v27 prompt is
 * ~3.5KB; this prompt adds 8 template entries plus the anchored-
 * overlay guidance section. Stays under 7KB.
 */
function buildV28PromptBody({
  piece,
  audience,
  tone,
  platform,
  targetDuration,
  totalDurationSec,
  usableScenes,
  sceneRows,
  useTranscript,
}) {
  const sceneList = sceneRows
    .map(
      (s) =>
        `  ${s.index}. sceneId="${s.sceneId}" (${s.durationSec.toFixed(1)}s) — ${s.voice ? s.voice.replace(/"/g, '\\"').slice(0, 200) : "(no voice)"}`,
    )
    .join("\n");

  // Default: speaker's hand is visible. The brief flag is undefined
  // on legacy v28 pieces (created with v0.28.0a/b before the flag
  // existed); treat undefined as true so those pieces continue to
  // get anchored variants offered.
  const handVisible = piece?.brief?.masterVideoHasSpeakerHand !== false;

  return `You are planning the visual composition of a short-form video reel for an Indian jewelry / finance creator. The reel is in Reelchain v28 format, which extends v27's template system with 8 in-hand overlay variants anchored at the speaker's hand position.

Each scene picks ONE template. The template determines the geometry, the card, the mood, and the caption position. You provide the template's INPUTS (hero word, anchor coords, etc.). Reelchain expands the template to a full Scene shape before rendering.

Output is JSON. Schema described at the bottom.

# Brief

- Audience: ${audience || "general"}
- Tone: ${tone || "default"}
- Platform: ${platform || "instagram"}
- Target total duration: ${targetDuration || "unspecified"}s
- Actual planned duration: ${totalDurationSec.toFixed(2)}s
- Scene count: ${usableScenes.length}
- Master video uploaded: ${piece?.masterFootage?.fileRef ? "yes" : "no"}
- masterVideoHasSpeakerHand: ${handVisible ? "true" : "false"}
- Transcript available: ${useTranscript ? "yes (drives caption timing)" : "no (scenes use planned timing)"}

# Master-video awareness (READ THIS FIRST)

The brief flag \`masterVideoHasSpeakerHand\` indicates whether the master video shows the speaker's hand or another anchorable on-camera element. **When this is false, AVOID the \`anchored_*\` templates entirely.** Anchored overlays floating without a visible hand look broken. Fall back on the v27 templates (hero_statement, lower_third_caption, etc.) for content beats in those pieces. The current piece has \`masterVideoHasSpeakerHand: ${handVisible}\`.

${buildCaptionTemplateSelectionBlock()}

# Templates

## hero_statement

A single hero word, number, or short phrase fills the entire frame. The most powerful template — use it for the moments people will pause and screenshot.

When to use:
- A number that anchors the reel ("₹13,400", "4.7×", "+2.5%", "8%")
- A severity statement that needs to land hard ("BANNED", "ILLEGAL", "8% LOSS", "SCAM ALERT")
- A single-concept anchor that the rest of the scene supports ("ETF", "FOLLOW", "SEBI")

Inputs:
- \`hero\` (string, required): the word/number that fills the frame. 1-12 characters.
- \`severity\` ("info" | "warning" | "critical", optional): if alarming, set "critical".

Duration norm: 1.5-3 seconds.

## data_reveal

Multi-row data with one row tagged as the hero. The eye lands on the hero row first, then scans the supporting rows.

When to use:
- Pricing breakdowns ("Gold 24K — ₹6,420 / Making — 12% / GST — 3%")
- Stat comparisons with multiple metrics
- Cost / loss breakdowns ("3% GST + 5% spread = 8% loss")

Inputs:
- \`rows\` (array of {label, amount}, required): 2-5 rows.
- \`heroIndex\` (number, optional, default 0): which row is hero-tier.
- \`eyebrow\` (string, optional, default "Pricing"): a 1-2 word section label.

Duration norm: 4-6 seconds.

## comparison

Two stamps side-by-side, vertical split. Use for binary contrasts where each side is a single short value.

When to use:
- Before / after with single value ("₹2,800" → "₹13,400")
- Real vs fake ("CERTIFIED" vs "FAKE")
- Old vs new ("SGB" vs "ETF")

Inputs:
- \`pair\` (array of two strings, required): [left, right]. Each 1-12 characters.

Duration norm: 2-4 seconds.

## lower_third_caption

The talking head fills the upper 75% of the frame, a caption strip fills the lower 25%. The connective tissue between hero scenes — explanatory voice-over where the creator's face matters more than the data.

When to use:
- Connective explanation lines that introduce or transition between hero scenes
- Storytelling beats where the creator's expression carries weight
- Anything that's NOT a number, severity, comparison, or CTA

Inputs: (none — caption text comes from the script line)

Duration norm: 2-4 seconds.

## cinematic_quote

A pull-quote in italic display-tier text, optionally with an attribution line. The closing card; the philosophical landing.

When to use:
- Closing CTAs at the LAST scene of the reel
- Hook payoff lines that land an idea cinematically
- Philosophical or wisdom-tier statements

Inputs:
- \`hero\` (string, required): the quote text. 4-15 words.
- \`attribution\` (string, optional): "— [name]" line.

Duration norm: 3-4 seconds.

## anchored_statbadge

A circular gold-bordered badge anchored to the speaker's hand, with a label, big number, and optional unit subline. The number IS the message; the badge holds it next to the speaker's gesture.

When to use:
- Single-number reveals where the speaker physically presents the figure (rate, percentage, multiplier).
- "Aaj ka rate hai..." moments — the price stamps onto the gesture.

Inputs:
- \`label\` (string, required): the eyebrow text. ALL CAPS, "— RATE —" / "— RETURN —" style.
- \`num\` (string, required): the headline number. 1-7 chars ("₹13,400", "4.7×", "8%").
- \`sub\` (string, optional): unit / qualifier ("PER GRAM", "P.A.").
- \`handX\` / \`handY\` (number, optional): anchor coords; see "Anchor coordinates".
- \`mood\` ("confident" | "alarm" | "success", optional): drives modifier class.

Duration norm: 2-3 seconds.

## anchored_infocard

A compact dark card with a 5-bar mini chart, headline number with unit, and italic editorial caption. Number-plus-trend; the chart shows the trajectory.

When to use:
- Number reveals where the trend matters as much as the figure (CAGR, multi-year growth, comparative gains).
- "Gold ne 5 saal mein 14% CAGR diya" — the chart visualizes the trajectory.

Inputs:
- \`icon\` (string, optional, default "↑"): single glyph for the corner badge.
- \`label\` (string, required): all-caps eyebrow with optional time-frame ("5YR · CAGR").
- \`num\` (string, required): headline number ("14%").
- \`numSub\` (string, optional): unit suffix (" p.a.").
- \`chartHeights\` (array of 5 numbers 0-100, optional): bar heights.
- \`cap\` (string, optional): italic caption below the chart.
- \`handX\` / \`handY\`: see "Anchor coordinates".

Duration norm: 3-4 seconds.

## anchored_polaroid

A polaroid photo with a handwritten-style caption, anchored to the hand. The image carries the moment.

When to use:
- An image asset is attached and the moment is about *seeing* something — customer wearing the piece, before/after, karigar at work, product detail.
- The caption is a thought, not a label ("She walked out smiling.").

Inputs:
- \`caption\` (string, required): the handwritten line below the photo.
- \`image\` (string, optional URL): the photo. Omit → tasteful placeholder gradient.
- \`handX\` / \`handY\`: see "Anchor coordinates".

Duration norm: 3-4 seconds.

## anchored_sticker

A gold burst-shape sticker with one big word, anchored to the hand. The single-word punchline that needs impact.

When to use:
- One-word verdicts that need to land hard — FAKE, REAL, ASLI, NAKLI, NEW.
- The word is the punchline; surrounding voice can elaborate.

Inputs:
- \`text\` (string, required): the word. 1-7 characters, all-caps.
- \`sub\` (string, optional): qualifying line under the word ("HALLMARK NAHI").
- \`handX\` / \`handY\`: see "Anchor coordinates".

Duration norm: 1.5-3 seconds.

## anchored_miniphone

A miniature iPhone frame with a rate-ticker UI inside (header, large rate, mini chart, CTA button). The "look at this app" moment.

When to use:
- App / website / broker references where a specific number on a specific screen is the message ("Zerodha pe ₹13,400 dikha raha hai", calculator output, broker quote).
- The numeric content matters AND the platform matters.

Inputs:
- \`appLabel\` (string, required): the screen header, all-caps ("GOLD ETF", "ZERODHA").
- \`rate\` (string, required): the headline number on the screen.
- \`trend\` (string, optional, default "↑"): annotation after the rate.
- \`chartHeights\` (array of 6 numbers 0-100, optional): mini-chart shape.
- \`cta\` (string, optional, default "Open App"): button text.
- \`handX\` / \`handY\`: see "Anchor coordinates".

Duration norm: 3-4 seconds.

## anchored_coinstack

A vertical stack of gold coins that drop sequentially, with a money-amount label fading in above. The "money piling up" moment.

When to use:
- Recurring / accumulating money flow ("har month ₹5,000 → ₹47,000 banta hai", monthly investment, savings accumulation, "10 saal mein itna").
- The point is the *flow*, not a single number — the staggered drop reads as time passing.

Inputs:
- \`count\` (number, optional, default 5, clamped 1-5): coins to render. Visual stack — not literal coin count.
- \`label\` (string, required): the summary above the stack ("+ ₹47,000", "₹6 lakh").
- \`handX\` / \`handY\`: coinstack defaults handY to 75 (visual mass extends upward).

Duration norm: 4-5 seconds.

## anchored_scroll

A parchment scroll with a title, body text, and an optional rotated stamp. The "official document" moment.

When to use:
- Authority / rule references — RBI notice, SEBI circular, government decree, historical announcement.
- "Official" moments where the document framing adds gravitas.

Inputs:
- \`title\` (string, required): document header, all-caps ("RBI NOTICE", "GOVT DECREE").
- \`body\` (string, required): the document text. Inline \`<span class="hl">…</span>\` for emphasis is allowed and renders as a red highlight.
- \`stamp\` (string, optional): rotated alert overlay ("BAND", "VOID").
- \`handX\` / \`handY\`: see "Anchor coordinates".

Duration norm: 4-5 seconds.

## anchored_stamp

A bordered stamp-impression block with bold verdict text, smaller and more held-in-hand than a full-screen stamp. Held in the speaker's hand like a quality-control stamp.

When to use:
- Approval / certification verdicts — BIS hallmark, certified, BANNED, REJECTED.
- The verdict + a date / authority sub-line. More context than a sticker; less ceremony than a scroll.

Inputs:
- \`text\` (string, required): the verdict word. All-caps, 1-8 characters.
- \`sub\` (string, optional): date / source line ("RBI · 21 FEB", "BIS HUID").
- \`tone\` ("alert" | "success" | "gold", optional, default "alert"): drives border color.
- \`handX\` / \`handY\`: see "Anchor coordinates".

Duration norm: 2-3 seconds.

## bg_ai_image

Full-bleed AI-generated image fills the entire frame — chart, product close-up, place, infographic, anything the master video doesn't already show. Use when the scene line REFERENCES something concrete that the camera can't.

When to use:
- A chart referenced by voice ("rate chal raha hai 13400" → bar chart of last 12 months)
- A product the speaker is talking ABOUT but not holding ("ye 22-karat ki chain", "ek heavy mangalsutra")
- A historical photo ("2017 ka headline yaad hai?")
- A place / institution ("RBI ke vault mein", "Singapore market")
- An infographic that would land flat on the speaker's face

Inputs:
- \`assetHint\` (string, optional, ≤200 chars): a 1-2 sentence subject description. Will be seeded as the pane's \`imagePrompt\`. Stage 2 sharpens it into a Midjourney-ready prompt with niche styling. Examples: \`"Macro studio photograph of a 22-karat gold bangle on bone-coloured silk, warm lighting"\`, \`"Bar chart of gold price in INR over 12 months, clean editorial style, gold rising line"\`. If you don't know the subject precisely, leave it out — the runtime fallback uses scene.visualBrief.

Duration norm: 2-4 seconds (image needs read time).

## bg_stock_image

Full-bleed stock-library photo fills the frame. Use when the scene needs REAL imagery that AI struggles to produce: recognizable landmarks, real news footage, real people, places authenticity matters.

When to use:
- Landmark places ("Mumbai BKC", "Sansad Bhawan")
- News-style real-world events
- Anything where AI-generated would feel uncanny ("real customer in showroom")

Inputs:
- \`searchHint\` (string, optional, ≤100 chars): 5-12 keywords, comma-separated, suitable for a Pexels / Unsplash / Pixabay search. Examples: \`"gold jewelry showroom india, vertical, portrait"\`, \`"mumbai stock exchange building, vertical 9:16"\`. Niche + "vertical 9:16" or "portrait" keep the user filtering correctly.

Duration norm: 2-4 seconds.

## bg_ai_video

Full-bleed AI-generated 3-5 second b-roll fills the frame. Use SPARINGLY — Sora / Veo / Runway are slow and expensive compared to Midjourney. Pick this only when motion specifically matters.

When to use:
- Process motion ("gold being weighed", "karigar hammering")
- Dynamic close-ups ("coin spinning, slow motion")
- Atmospheric b-roll where stillness would feel dead

Do NOT use for:
- Generic transitions (use bg_ai_image instead)
- Anything the master video already shows (the speaker's hand, face)
- Long sequences (5+ seconds — split into multiple bg_ai_video scenes)

Inputs:
- \`assetHint\` (string, optional, ≤200 chars): a 1-2 sentence motion description. Simple motion only — slow dolly-in, static hold, gentle pan. Sora can't reliably produce complex actions. Example: \`"Cinematic macro shot, gold bangle slowly rotating on dark velvet, warm rim light, 5 second clip, gentle dolly-in"\`.

Duration norm: 3-5 seconds (matches the AI clip length).

## bg_stock_video

Full-bleed stock-library video clip fills the frame. The video equivalent of bg_stock_image — real motion that AI can't produce reliably.

When to use:
- Real footage of a place / event ("temple aarti", "Mumbai street at dawn")
- Real people / interviews / news clips
- Authentic action ("real karigar at workshop")

Inputs:
- \`searchHint\` (string, optional, ≤100 chars): 5-12 keywords, comma-separated. Examples: \`"karigar gold workshop india, vertical 9:16"\`, \`"mumbai market street busy, vertical, portrait"\`.

Duration norm: 3-6 seconds.

## split_speaker_assetimage

Split-vertical: master video (the speaker) on the LEFT, AI-generated image on the RIGHT. The "let me show you this thing" pattern — speaker's face provides trust + context, the asset on the right shows what's being discussed.

When to use:
- Tip / how-to scenes where the speaker is explaining something concrete
- Scene where the script's visualBrief says "Split screen: ... vs ..." or similar
- Comparisons that need the speaker's face for narrative weight (use \`comparison\` template instead when you don't need the speaker's face — comparison is two stamps)
- Whenever a scene's visualBrief describes BOTH the speaker AND an external thing

Inputs:
- \`assetHint\` (string, optional, ≤200 chars): describes what fills the right pane. Same shape as bg_ai_image's assetHint.

Duration norm: 3-5 seconds.

## pip_master_assetimage

Picture-in-picture top-right: master video (the speaker) fills the frame, AI image sits in the top-right corner. The "speaker is the visual, asset is a reference" pattern.

When to use:
- Speaker is reacting to / commenting on a thing — the thing as a corner reference
- Quick supporting visual that doesn't need to take over the frame
- When split_speaker_assetimage would feel too heavy (lots of split scenes back-to-back)

Inputs:
- \`assetHint\` (string, optional, ≤200 chars): describes what's in the corner.

Duration norm: 3-5 seconds.

# Anchor coordinates

For anchored templates, you may emit \`handX\` (0-100, % horizontal) and \`handY\` (0-100, % vertical from top) inside \`templateInputs\` to suggest where the speaker's hand sits in this scene. Defaults: \`handX: 50, handY: 70\` (lower-middle, where speakers commonly hold gestures). If the script line gives a spatial cue ("my left palm", "right side", "I hold up here"), adjust: left ≈ 30, center ≈ 50, right ≈ 70. If unsure, omit — the user repositions in the storyboard step anyway.

\`handX\` / \`handY\` only apply to \`anchored_*\` templates. Don't include them on hero_statement, lower_third_caption, etc. — the parser will strip them.

# Pacing rule

- 30-50% of scenes can be \`anchored_*\` templates (the data IS held in the speaker's hand) when masterVideoHasSpeakerHand is true.
- 30-40% of scenes should be \`lower_third_caption\` (the talking head's connective tissue).
- 10-20% should be \`cinematic_quote\` (the punctuation, especially the close).
- The OPENING scene should usually be \`lower_third_caption\` (face hooks the viewer).
- The CLOSING scene should usually be \`cinematic_quote\` with the CTA.

If \`masterVideoHasSpeakerHand\` is false, the anchored budget moves to hero_statement / data_reveal / comparison instead — same content beats, no anchored overlays.

# Asset-template diversity (HARD CONSTRAINT — v0.29.0q)

A reel of 6+ scenes MUST contain AT LEAST ONE scene whose template is one of:

- \`bg_ai_image\`, \`bg_stock_image\`, \`bg_ai_video\`, \`bg_stock_video\`
- \`split_speaker_assetimage\`
- \`pip_master_assetimage\`

For longer reels the floor scales — ceil(totalScenes / 7) asset-emitting scenes are required:
- 6-7 scenes → 1 asset scene
- 8-14 scenes → 2 asset scenes
- 15-21 scenes → 3 asset scenes
- 22+ scenes → 4 asset scenes

**Why this is a hard rule.** Every other template (hero_statement, lower_third_caption, the anchored family, cinematic_quote) renders from the master video + CSS animations alone. A reel without asset templates SHIPS WITHOUT ANY AI / STOCK IMAGES OR VIDEOS — the asset-prompt step has nothing to plan, the editorial rhythm flatlines, and the script's visualBriefs (which usually call out concrete imagery: "macro shot of necklace", "phone screen showing app", "split screen of physical vs digital") get silently ignored.

**How to pick.** Scan each scene's voice + visualBrief looking for concrete subjects:
- "ye 22-karat ki chain" / "macro shot of a heavy gold necklace" → \`bg_ai_image\` with assetHint
- "Phone pe Gold ETF dekho" / "Demat app screen recording" → \`split_speaker_assetimage\` (speaker explaining + phone on right) OR \`bg_ai_image\` with assetHint
- "RBI ki notice ye thi" / "real news footage" → \`bg_stock_image\` with searchHint
- "Mumbai BKC mein" → \`bg_stock_image\` with searchHint (real landmarks need stock, not AI)
- Process motion the camera doesn't show ("karigar at work") → \`bg_ai_video\` or \`bg_stock_video\`

If the script genuinely has no concrete imagery (every line is the speaker reacting / explaining abstractly), pick the scene whose voice is least face-dependent and convert it — even a single bg_ai_image breaks the visual flatline.

The validator runs after parsing; if the floor is unmet, you'll get a revision turn surfacing the exact violation. Plan to satisfy the rule on first pass — the revision is a backstop, not the primary path.

# Combinations rule (HARD CONSTRAINT)

**No anchored template may run for more than 2 consecutive scenes.** Three anchored_statbadge in a row reads as monotonous regardless of how varied the content is, and three of any single anchored variant in a row breaks the cookbook's cardinal rule. If two consecutive scenes both call for an anchored variant, vary which variant — a number-plus-trend scene that would route to anchored_statbadge can route to anchored_infocard instead, a money-flow numeric can route to anchored_coinstack, an authority numeric can route to anchored_scroll. Variety beats precision.

This applies within the anchored family. The same rule from v27 also applies cross-family: no composition family (lower_third_caption, hero_statement, etc.) may run for more than 2 consecutive scenes either.

# Density rhythm (SOFT GUIDANCE)

Cards have different visual densities. Dense cards (infocard with chart + caption, scroll with title + body + stamp, miniphone with multi-element UI) carry more visual weight. Breathing cards (sticker with one word, polaroid with photo + caption, statbadge with single number) carry less. After 1-2 dense beats in a row, the next beat reads better as a breathing card, and vice versa. This is rhythm, not a rule — but it makes the reel feel composed instead of accumulated.

# Output schema

Output a JSON array of scene plans, one per scene, in scene order. Wrap the array between the \`===COMPOSITION_PLAN_JSON===\` fence and end-of-output. Each plan:

\`\`\`json
{
  "sceneId": "string (matches the script line's scene id)",
  "template": "hero_statement | data_reveal | comparison | lower_third_caption | cinematic_quote | anchored_statbadge | anchored_infocard | anchored_polaroid | anchored_sticker | anchored_miniphone | anchored_coinstack | anchored_scroll | anchored_stamp | bg_ai_image | bg_stock_image | bg_ai_video | bg_stock_video | split_speaker_assetimage | pip_master_assetimage",
  "templateInputs": {
    /* keys depend on template — see definitions above.
       For anchored_* templates, handX/handY are optional and live HERE,
       not at the scene level.
       For bg_ai_image / bg_ai_video / split_speaker_assetimage /
       pip_master_assetimage, an optional \`assetHint\` (≤200 chars)
       seeds the pane's prompt.
       For bg_stock_image / bg_stock_video, an optional \`searchHint\`
       (≤100 chars, comma-separated keywords) seeds the search query. */
  },
  "rationale": "1-sentence why-this-template (helps the user review and tune)"
}
\`\`\`

A correct example for an anchored numeric scene:

\`\`\`json
{
  "sceneId": "sc_2",
  "template": "anchored_statbadge",
  "templateInputs": {
    "label": "— RATE —",
    "num": "₹13,400",
    "sub": "PER GRAM",
    "handX": 50,
    "handY": 70
  },
  "rationale": "Today's price — anchored statbadge holds the figure in the speaker's hand."
}
\`\`\`

Correct examples for asset-emitting scenes (v0.29.0q):

\`\`\`json
{
  "sceneId": "sc_3",
  "template": "bg_ai_image",
  "templateInputs": {
    "assetHint": "Macro studio photograph of a 22-karat gold bangle resting on bone-coloured silk, warm gold lighting, shallow depth of field"
  },
  "rationale": "Voice references a heavy gold necklace — show the product, not the speaker."
}
\`\`\`

\`\`\`json
{
  "sceneId": "sc_5",
  "template": "split_speaker_assetimage",
  "templateInputs": {
    "assetHint": "Smartphone screen showing a Demat / Gold ETF investment app with a green upward chart, clean editorial product shot"
  },
  "rationale": "Speaker explains the Demat strategy; phone on the right shows what they mean."
}
\`\`\`

\`\`\`json
{
  "sceneId": "sc_8",
  "template": "bg_stock_image",
  "templateInputs": {
    "searchHint": "mumbai stock exchange building, financial district, vertical 9:16, portrait"
  },
  "rationale": "Voice references the stock exchange — real footage lands more credibly than AI here."
}
\`\`\`

The \`rationale\` field is short — one sentence, plain English.

${buildCaptionRecommendationOutputSchemaBlock()}

# Scenes to plan

Plan one entry per scene, in order:

${sceneList}

# Final reminders

- One template per scene. No exceptions.
- For anchored templates, anchor coords live INSIDE templateInputs as handX / handY. Defaults (50, 70) are fine if you're unsure.
- No anchored template appears more than twice in a row. If two scenes back-to-back would both pick the same anchored variant, vary the second.
- ${handVisible ? "Mix anchored and non-anchored templates — anchored variants for data beats held in the hand, lower_third_caption for connective explanation." : "**Avoid anchored_* templates** for this piece — masterVideoHasSpeakerHand is false. Use v27 templates only."}
- **Asset-template floor (HARD): for ${usableScenes.length}-scene reels, plan AT LEAST ${Math.max(1, Math.ceil(usableScenes.length / 7))} scene(s) using bg_ai_image / bg_stock_image / bg_ai_video / bg_stock_video / split_speaker_assetimage / pip_master_assetimage. Skipping this step ships the reel with zero AI / stock images, which the user explicitly does not want.**
- Hero strings are SHORT — 1-12 characters for hero_statement / comparison, 4-15 words for cinematic_quote, 2-5 rows for data_reveal.
- The CLOSING scene should almost always be cinematic_quote (or hero_statement for a single-word CTA close).
- Every entry needs a rationale. One sentence, plain English.
- **v0.30 (Phase 3)**: emit the one-line \`{"recommendedCaptionTemplateId":"<id>"}\` meta object BEFORE the scene array. Pick the preset id by script tone — see the caption-template selection section above. Default to \`"broadcast-tight"\` if uncertain.
- Output BETWEEN the fences. No preamble, no markdown, no commentary. Just the meta object on its own line, then the JSON array.

Begin output below the fence:

===COMPOSITION_PLAN_JSON===
`;
}

/**
 * v0.29.0a — v29 prompt body. Cookbook-aligned. For now, reuses
 * v28's template set and structure verbatim and appends Lever 04
 * voice rules. Cookbook recipes (P01–P12 patterns, 5 reel templates)
 * land in v0.29.0d. Status-color variants land in v0.29.0b.
 *
 * Note: the brief specified the function name `buildPromptBodyV29`,
 * but the existing repo convention is `buildV{NN}PromptBody`
 * (buildV26PromptBody, buildV27PromptBody, buildV28PromptBody).
 * Matching the repo convention here. The smoke harness checks for
 * this exact name. Documented in CHANGELOG-v0.29.0a.md under
 * "Cookbook divergences".
 *
 * Anchor: this implementation injects `VOICE_RULES_V29_BLOCK`
 * before the v28 body's `# Final reminders` section. That anchor
 * exists verbatim in `buildV28PromptBody` (one occurrence) — if
 * a future v28 edit removes or renames it, this replace becomes
 * a no-op and the smoke's voice-rule presence assertions will
 * fail loudly rather than silently.
 *
 * @param {object} args  same arg-bag passed to buildV28PromptBody
 * @returns {string}
 */
const VOICE_RULES_V29_BLOCK = `# Voice rules (v0.29 cookbook — HARD)

These four rules apply to every voice line you generate for a v29 piece. They are not preferences; they are the cookbook's Lever 04 constraints.

1. **Open with a number, not a setup.** The first scene's voice should lead with a stat, price, percentage, or year — not "Aaj hum baat karenge…". Hooks are numeric. Examples: "₹13,400 per gram." / "8% loss day one." / "4.7× return."
2. **One sentence per beat.** If you need a comma to fit the thought, you need two beats. Long voice lines on a single scene break visually and audibly.
3. **Hinglish casual.** Use natural register: "kya hua", "yaar", "samajh aaya", "baat yeh hai". Never code-switch into formal English mid-sentence. The audience is Indian retail jewelry buyers; the voice is a knowledgeable friend, not a news anchor.
4. **End with action.** The last scene's voice should be an imperative — "₹100 se start karo", "follow karo", "save kar lo". No reflective close ("…and that's the truth about gold").`;

// v0.29.0b — Status palette guidance.
//
// Cookbook Lever 01 reserves three colors for non-decorative
// semantic roles: gold = aspirational/default, alert (red) =
// warning/loss/risk, success (green) = verdict/win/CTA. Pattern
// roots in the cookbook expose these as modifier classes
// ('.bst--alert', '.stmp-stage--success'). To let the AI flag
// the intent without coupling to specific class names, v0.29.0b
// instructs the planner to emit 'templateInputs.statusMood' with
// one of three values. The v0.29.0a parser already passes
// templateInputs through unchanged (handX/handY-style lifting
// applies only to those two fields), and every v28 template's
// expandToScene destructures specific fields and silently ignores
// the rest — so 'statusMood' survives the parse path and lands
// nowhere harmful until v0.29.0c cards opt in to consume it.
//
// Why seed the vocabulary now (rather than defer to v0.29.0c):
// mirrors the v0.29.0a precedent where voice rules shipped before
// any card consumed them. Earlier shaping → cleaner card-layer
// integration when v0.29.0c lands.
const STATUS_PALETTE_V29_BLOCK = `# Status palette (v0.29 cookbook — Lever 01)

Three semantic roles. Each scene that's a status beat tags itself with \`templateInputs.statusMood\`. Default (omit the field, or set "gold") is the aspirational reading.

- **\`"gold"\`** — aspirational, default. Stats, prices, returns, achievements. The hero gold treatment. *Use when:* the number is the point and the framing is positive or neutral.
- **\`"alert"\`** — warning, loss, risk, fraud, lie. The cookbook's red. *Use when:* the beat is a downside, a misconception being struck through, a regulatory risk, a negative number.
- **\`"success"\`** — verdict, win, CTA, certified outcome. The cookbook's green. *Use when:* the beat is a positive verdict (BIS HALLMARKED, certified, audited), a positive return, an action prompt the audience should take.

Rules:
1. **Default to omission.** Most scenes are gold-context — don't add \`statusMood: "gold"\` unnecessarily; just leave the field unset.
2. **One mood per scene.** Don't combine. If a beat is both a warning AND a CTA, split it across two scenes.
3. **Mood follows content, not aesthetics.** Don't pick "alert" because you want red; pick it because the content is a warning.
4. **v0.29.0c cards consume statusMood live.** \`bigstat_takeover\` and \`stamp_verdict\` (introduced below) read \`statusMood\` from the scene to pick background and glow. Other templates still ignore it (forward-compatible vocabulary marker for those).`;

// v0.29.0c — Cookbook patterns block. Two templates land in this
// phase (P01 Big Stat Takeover, P11 Stamp Verdict); three more
// (P02 Speaker+Bottom, P05 Z-Stack, P10 Chart Reveal) ship in
// v0.29.0d. The AI sees this block on every v29 prompt, instructs
// when to reach for each, and shows the templateInputs shape with
// a status example for each.
//
// v0.31.0a — extended with the P04 side-by-side pair
// (sidebyside_numbers + sidebyside_proscons). Header bumped
// "four landed" → "six landed".
//
// v0.31.0h — extended with the P12 solution-card pair
// (solution_price + solution_date). Header bumped "six landed" →
// "eight landed". Cookbook rule added: "at most one P12 per reel"
// (the closing-beat slot for Gyan/Festival reels, optional CTA
// for News/Myth-bust). Reel-template routing line updated to map
// Gyan→price, Festival→date. v29 schema literal in
// buildV29PromptBody widened to include both new template names.
//
// v0.31.0i — extended with the P10 chart-reveal pair
// (chart_line + chart_bar). Header bumped "eight landed" → "ten
// landed". P10 is the data-evidence beat — line variant for
// trends over time (3–7 points, line draws via v29-draw); bar
// variant for categorical compares (3–6 bars, baseline-up reveal
// via the new v29-barReveal verb). Reel-template guidance: News
// (T2) and Myth-bust (T5) both ★ P10 for the data-evidence beat;
// Gyan (T1) and Festival (T3) reach for P10 less often. Schema
// literal widens to include both new names.
//
// v0.31.0j — extended with the P08 quote-card pair (quote_self +
// quote_authority). Header bumped "ten landed" → "twelve landed".
// P08 is the citation beat — self variant for "trust me" (creator's
// personal verdict, circular portrait, fadeUp); authority variant
// for "trust them" (institutional citation, rounded-square seal,
// paperDrop + stampSlam). MYTH-BUST (T5) BECOMES THE FIRST FULLY
// SPINE-COMPLETE COOKBOOK REEL TEMPLATE with this phase — P01 ✓ +
// P02 ✓ + P08 ✓ + P10 ✓ + P11 ✓ all land. News (T2) reaches
// 4/5 spine-complete (only P03 remaining). Reel-template guidance:
// Myth-bust ★★ P08 (correction beat after the myth is busted —
// authority for legal/regulatory myths, self for opinion/lifestyle);
// News ★ P08 (expert-reaction beat); Gyan ◯ P08 (occasional "trust
// me, I've been there" framing); Festival ◯ P08 (rare). Schema
// literal widens to include both new names.
//
// v0.31.0k — extended with the P07 bill / doc drop pair (bill_drop
// + doc_drop). Header bumped "twelve landed" → "fourteen landed".
// P07 is the document/evidence beat — bill variant for itemized
// cost evidence (aged-paper receipt with tabular rows + optional
// verdict stamp); doc variant for newspaper-style citation
// (aged-paper clipping with Fraunces headline + Manrope prose +
// one gold-highlighted phrase via `**markdown-light**` syntax).
// GYAN (T1) BECOMES THE THIRD FULLY SPINE-COMPLETE COOKBOOK REEL
// TEMPLATE with this phase — P01 ✓ + P02 ✓ + P07 ✓ + P12 ✓ all
// land. Joins Comparison (T4, since v0.31.0a) and Myth-bust (T5,
// since v0.31.0j) in spine-complete status. Reel-template
// guidance: Gyan ★★ P07 (the evidence-of-overcharge / regulator-
// said beat in the lesson arc); Myth-bust ★ P07 (doc variant
// pairs with P08 authority for institutional correction); News
// ★ P07 (doc for citation, occasionally bill for cost data);
// Comparison ◯ P07 (rare — comparisons are A-vs-B not document-
// style); Festival ◯ P07 (rare — celebration beats don't cite).
// Schema literal widens to include both new names.
//
// v0.31.0l — extended with the P05 Z-stack pair (zstack_picks +
// zstack_calendar). Header bumped "fourteen landed" → "sixteen
// landed". P05 is the "three options, one winner" beat — picks
// variant for product shortlists (3 cards with brand/product/
// value/star rating; top card is the leader with gold accent ring
// + post-entry pulse); calendar variant for event/festival days
// (3 cards with date hero + name + optional price-bump %; top
// card is the nearest event). Both share the strict rule-of-three
// discipline (planner MUST emit exactly 3 entries) and the
// leader-is-LAST contract (the LAST entry in the array is the top
// of the visual stack — non-obvious because human reading order
// inverts the visual stack order). FESTIVAL (T3) GAINS 4/5
// SPINE-COMPLETE STATUS with this phase — only P03 remains
// (shipping in v0.31.0m to spine-complete Festival AND News
// simultaneously). Reel-template guidance: Festival ★★
// zstack_calendar (the upcoming-muhurat beat that pairs naturally
// with the P12 solution_date closing CTA on the leader event);
// Comparison ◯ zstack_picks (occasional "here's my shortlist
// before we pick" framing); Gyan ◯ P05 (rare — Gyan is education-
// driven, not shortlist-driven); News + Myth-bust ◯ P05 (rare).
// Schema literal widens to include both new names.
// v0.31.0m — extended with the P03 PIP Speaker contextual triplet
// (pip_master_news + pip_master_festival + pip_master_lifestyle).
// Header bumped "sixteen landed" → "nineteen landed". P03 is the
// "same speaker, three voices, choose by context" beat — three
// thin wrappers around the existing v0.29.0q pip_master_assetimage
// pattern, each seeding a distinct contextual visual treatment on
// the corner thumbnail (news: sepia + grain + ink border + slight
// rotation, paper-clipping feel; festival: warm saturation + gold
// border with corner accents + inner glow, celebration feel;
// lifestyle: clean bone border + soft drop shadow, modern-photo
// feel). The existing pip_master_assetimage stays REGISTERED as
// the neutral default — pick when the context is ambiguous or
// general. Variant choice == template choice (one source of
// truth — no inline-editor surface). NEWS (T2) AND FESTIVAL (T3)
// BOTH BECOME FULLY SPINE-COMPLETE COOKBOOK REEL TEMPLATES with
// this phase — News fills P02 ✓ + P03 ✓ + P08 ✓ + P10 ✓ + P11 ✓;
// Festival fills P01 ✓ + P03 ✓ + P05 ✓ + P11 ✓ + P12 ✓. Largest
// single-phase spine-completion milestone in the cookbook arc.
// FOUR of FIVE cookbook reel templates are now spine-complete:
// Comparison (since v0.31.0a), Myth-bust (since v0.31.0j), Gyan
// (since v0.31.0k), News + Festival (since v0.31.0m); only the
// no-spine catalogue patterns P09 + P06 remain before the reel-
// template blueprints payoff phase. Schema literal widens to
// include all three new names.
// v0.31.0n — extended with the P09 timeline pair (timeline_years +
// timeline_process). Header bumped "nineteen landed" → "twenty-one
// landed, more pending — only P06 left". P09 is the chronological /
// sequential beat — years variant for historical context (3 dates
// on a horizontal line that draws left-to-right, large Anton years
// + small Fraunces italic captions); process variant for workflow
// steps (3 stages with gold-ringed dots + Anton step names +
// Manrope descriptions + small triangle arrow polygons at midpoints
// cuing left-to-right directional flow). Both share strict 3-slot
// discipline (cookbook rule of three, NO leader concept — unlike
// P05's leader-is-LAST and P10's leaderIndex; all 3 dots carry
// equal weight, directionality is implicit in reading order). NO
// SPINE-COMPLETION STAKES — P09 has NO ★ in the cookbook decision
// matrix; it earns its slot via catalogue coverage (the natural
// fit for "history of [X]" / "3 turning points" / "deposit → make
// → deliver" beats). Reel-template guidance: Gyan ◯ P09 (good for
// "history of [X]" lessons and "3-step process" walkthroughs);
// News ◯ P09 years (occasional "3 dates that led to this"
// context-setting); Festival ◯ P09 years (historical significance
// — "3 muhurat traditions through history"); Comparison rare
// (comparisons are usually side-by-side, not chronological);
// Myth-bust ◯ P09 process (occasional "the truth came out in 3
// stages"). Post-0n only the no-spine catalogue pattern P06
// phone-mockup-full remains before the v0.31.0p reel-template
// blueprints payoff phase. Schema literal widens to include both
// new names.
// v0.31.0o — extended with the P06 phone-mockup pair (phone_app +
// phone_chat). Header bumped "twenty-one landed, more pending —
// only P06 left" → "twenty-three landed — CATALOGUE COMPLETE".
// P06 is the full-frame-phone beat — app variant for generic
// app-screen mockups (status bar + eyebrow + Anton title + 3-4
// content rows with icon/label/value + optional gold CTA button);
// chat variant for WhatsApp-style chat mockups (contact header
// with avatar derived from contact name's first letter + 3-5
// alternating chat bubbles + per-message timestamps). Both bind
// to composition: "solo" — the portrait phone (aspect 9/19.5) fills
// the scene. NO spine-completion stakes — P06 has NO ★ in cookbook
// decision matrix; it earns its slot via catalogue coverage AND
// the product-demo use case (the mockup framing turns any
// app feature into a reel-ready visual without screen-recording
// overhead). Reel-template guidance: Gyan ◯ phone_app for "JMS
// dashboard demo" / "this is what the app shows" beats; Comparison
// ◯ phone_app for "X app vs Y app" beats (paired with split_
// vertical composition); News ◯ phone_chat for "WhatsApp
// screenshot of the announcement" beats; Myth-bust ◯ phone_chat
// for "the customer said" / "the scammer said" message screenshots;
// Festival rare (festivals don't fit phone-mockup framing). 🎯
// CATALOGUE COMPLETE — all 12 cookbook patterns delivered across
// 9 phases (0a + 0g + 0h–0o); 23 templates across 12 patterns.
// Distinct from anchored_miniphone (v0.28.0b corner overlay) —
// different cookbook pattern (P06 is "phone is the story";
// anchored_miniphone is in the anchored-overlay family). Post-0o
// ONLY v0.31.0p remains — the payoff phase where the cookbook arc
// becomes a user-facing AI feature (planner emits
// recommendedReelTemplate per piece; storyboard auto-seeds
// beat-by-beat from chosen template's blueprint). Schema literal
// widens to include both new names.
const COOKBOOK_PATTERNS_V29_BLOCK = `# Cookbook patterns (v29 — twenty-five landed — CATALOGUE COMPLETE — REEL BLUEPRINTS ACTIVE)

Twenty-three cookbook templates have landed. **🎯 All 12 cookbook patterns are now delivered** — every pattern from the original cookbook spec is a v29 template. The catalogue is complete; only the v0.31.0p reel-template blueprints payoff phase remains (5 reel-template scene sequences + AI recommend-by-content-type routing).

- **\`bigstat_takeover\`** + **\`stamp_verdict\`** — full-frame "this is the moment" beats. Master video is occluded; the card IS the visual. Punctuation beats — hero stats, verdict stamps.
- **\`bottom_panel_math\`** + **\`bottom_panel_bullets\`** — speaker + bottom panel. Master video face-cam fills the top half; a dark panel slides up from the bottom with the claim. Connective beats — explanation, before/after, rule lists.
- **\`sidebyside_numbers\`** + **\`sidebyside_proscons\`** — split_vertical comparison. Two sides, one verdict, done in 4s. Each pane carries its own tag + label + per-side mood (red/green/neutral); one pane can be marked the winner (green ✓ stamp). Comparison beats — A vs B trade-offs, numerical contrasts, feature lists.
- **\`solution_price\`** + **\`solution_date\`** — P12 closing-beat solution card. Full-frame. One next step, one number, done. Price variant for monetary entry-points (the cheapest way to start: ₹100, ₹500, ₹2,000) with an infinite gold shimmer sweep across the hero. Date variant for event-locked beats (Akshaya Tritiya 28 OCT, Dhanteras 11 NOV, Diwali 3 DAYS) with a stampSlam entrance that lands and holds. **At most one P12 per reel** — the closing beat is the closing beat.
- **\`chart_line\`** + **\`chart_bar\`** — P10 data-evidence chart. Full-frame. Show the shape of the data, not just the headline number. Line variant for trends over time (3–7 monthly / quarterly / yearly points; line draws itself left-to-right; leader dot gets a stamped value badge). Bar variant for categorical comparison (3–6 categories; each bar reveals from the baseline-up with a 100ms stagger; leader bar is accent-coloured with a larger value label). Use for the "this is what the data shows" beat — News reels need it for the trend / gap; Myth-bust reels need it to show the busted claim quantitatively (e.g., "gold went down last year" → chart shows it went up).
- **\`quote_self\`** + **\`quote_authority\`** — P08 quote-card citation. Full-frame. One voice, one line, carry the weight. Self variant for "trust me" beats (the creator's personal verdict — circular portrait, gentle fadeUp, gold accents; "this is what I tell people who walk into my shop"). Authority variant for "trust them" beats (institutional citation — rounded-square seal/logo, paperDrop entrance, stampSlam attribution; RBI / SEBI / BIS / a published study / your CA's letter). **Don't conflate the two** — the visual contract is different (warm portrait vs formal seal, conversational vs institutional, fadeUp vs paperDrop). Use \`quote_authority\` whenever the source has institutional standing; reserve \`quote_self\` for the creator speaking in their own voice. Optional image URL on both variants — when empty, the slot falls back to a derived-initials avatar ("AV" for self / "RBI" for authority).
- **\`bill_drop\`** + **\`doc_drop\`** — P07 document-evidence card. Full-frame. Paper. Numbers. The proof. Bill variant for itemized cost evidence (aged-paper receipt with 3-4 line-item rows, a clear total, optional verdict stamp at the corner; "₹48,000 + ₹5,760 making + ₹1,613 GST = ₹55,373, that's an 8% loss vs market"). Doc variant for newspaper-style citation (aged-paper clipping with bold Fraunces headline, 3-4 sentence Manrope prose paragraph with ONE phrase highlighted in gold via \`**markdown-light**\` syntax, byline + date footer; "RBI tightens gold loan LTV norms to 75% — **takes effect 1 November** — applies to all NBFC products"). Both drop in from above via v29-paperDrop and feel like physical artifacts. Use \`bill_drop\` for "look what they charged you" / "here's the cost breakdown" beats — distinct from \`chart_bar\` (categorical compare) and \`bottom_panel_math\` (speaker walks through math). Use \`doc_drop\` for "this was reported" / "regulator said" / "data shows X" citation beats — pairs naturally with \`quote_authority\` for the institutional-correction arc.
- **\`zstack_picks\`** + **\`zstack_calendar\`** — P05 Z-stack card. Full-frame. Three options. One winner. One glance. Picks variant for product shortlists (3 cards stacked with depth offset — brand + product + value + 1-5 star rating per card; top card is the LEADER with gold accent ring + post-entry pulse; lower cards muted and tilted; "BEST 3 PICKS UNDER ₹50K — Tanishq Mia, Malabar Starlet, Kalyan Mudhra"). Calendar variant for event/festival days (3 cards with date hero + event name + optional price-bump %; top card is the NEAREST event, leader; "NEXT 3 MUHURATS — Dhanteras 11 NOV, Diwali 12 NOV, Akshaya Tritiya 20 APR"). Each card reveals from below via v29-barReveal with 150ms stagger — bottom card first at 0.3s, top last at 0.6s. The leader pulses gold (or alert-red / success-green per scene mood) at 1.2s. **STRICT RULE OF THREE** — exactly 3 entries in the array. **LEADER IS LAST** — order the array so the top-of-stack / nearest-event sits at index 2 (slot 3). Use \`zstack_picks\` for "here are 3 options" / "best buys" beats; rare in Gyan (education-driven, not shortlist-driven) and News/Myth-bust (single-claim shape, not options shape). Use \`zstack_calendar\` for FESTIVAL reels' upcoming-muhurat beat — pairs naturally with \`solution_date\` (P12) closing on the leader event.
- **\`pip_master_news\`** + **\`pip_master_festival\`** + **\`pip_master_lifestyle\`** — P03 PIP Speaker contextual variants. Same speaker, three voices, choose by context. The existing PIP composition (master video + corner thumbnail) gets three contextual treatments that signal what KIND of beat is happening. News variant — desaturated sepia, grain overlay, hard ink border, slight rotation. Reads as "newspaper clipping." Use when the corner image is news context (article snapshot, news anchor headshot, archive footage thumbnail). Festival variant — warm saturation boost, gold border with decorative triangle corner accents, subtle inner glow. Reads as "festive photo" / "celebration moment." Use when the corner image is event/festival context (deity image, decoration close-up, festive product). Lifestyle variant — clean bone border, soft drop shadow, no rotation. Reads as "modern photo." Use when the corner image is product / lifestyle context (jewelry close-up, model shot, clean product photo). The treatments compose with the speaker's voice — the master video stays unchanged. **Pick the variant that matches what the corner image IS, not what the beat's overall tone is.** The existing \`pip_master_assetimage\` template stays available for ambiguous / general context — pick it when the corner image doesn't clearly fall into news / festival / lifestyle.
- **\`timeline_years\`** + **\`timeline_process\`** — P09 horizontal timeline. Full-frame. Three moments. One line. Move forward. Years variant for historical chronology (3 dates with large Anton year heroes + small Fraunces italic captions — "1947 INDEPENDENCE / 1991 LIBERALIZATION / 2025 DIGITAL GOLD"). Process variant for workflow steps (3 stages with gold-ringed dots + Anton step names + Manrope descriptions + small triangle arrows at midpoints cuing directional flow — "DEPOSIT / MAKE / DELIVER"). The horizontal line draws itself left-to-right via v29-draw at 0.8s for 1s; dots fade in as the line passes (1.6 / 1.7 / 1.8s); labels follow on top + bottom cascades. **STRICT RULE OF THREE** — exactly 3 entries in \`points[]\`, never 2, never 4. **NO LEADER** — all three dots carry equal weight; the cookbook directionality is implicit (leftmost = first / earliest, rightmost = current / final), don't try to flag a leader with an accent like P05/P10 do. Use \`timeline_years\` for historical-context beats — Gyan reels for "history of [X]" lessons, News for "3 dates that led to this", Festival for "3 muhurat traditions through history". Use \`timeline_process\` for sequential-process beats — Gyan reels for "deposit → make → deliver" walkthroughs, Myth-bust for "the truth came out in 3 stages" arc. **No reel template ★ P09** — it's a catalogue-coverage pattern; reach for it when the content shape genuinely calls for chronological / sequential ordering, not as a default.
- **\`phone_app\`** + **\`phone_chat\`** — P06 full-frame phone mockup. The screen IS the story. App variant for generic app-screen mockups (status bar at top + Manrope eyebrow + Anton title + 3-4 content rows with icon-tile + label + value layout + optional gold CTA button at the bottom — "DASHBOARD / Today's Gold Rate / ₹ 22K Gold ₹66,400/g / 📈 Daily change +0.8% / 🏪 Local rate ₹66,800/g / BUY NOW"). Chat variant for WhatsApp-style chat mockups (contact header with circular avatar derived from the first letter of the name + Manrope contact name + 3-5 alternating chat bubbles with sender = \`me\` (right-aligned gold) or \`them\` (left-aligned grey) + per-message timestamps — "Priya from Tanishq / them: Hi! Looking for a 22K chain — under ₹50k? · 11:32 AM / me: ₹52k at our shop. ₹48k from local jeweller. · 11:34 AM / them: Why the diff? · 11:35 AM / me: Making charges + GST + hallmark. Our piece is BIS hallmarked. · 11:36 AM"). The phone (portrait 9/19.5 aspect, ink frame with notch + home indicator, bone screen) drops in from above via v29-paperDrop with overshoot bounce at 0.3s; screen content staggers in via v29-fadeUp (app rows at 1.0/1.1/1.2/1.3s; chat messages at 1.0/1.15/1.3/1.45/1.6s — longer stagger for chat because it reads sequentially like a real conversation). **iPhone silhouette only** — the cookbook standardises on one phone shape; don't ask for Android-style framing. **Don't conflate with anchored_miniphone** — that's a separate cookbook pattern (corner-overlay phone with 1-2 lines of content, sits OVER a master-video scene). P06 is the FULL-FRAME phone where the screen IS the scene. Use \`phone_app\` for product-demo / dashboard / app-feature beats — Gyan reels for "this is what the JMS dashboard shows", Comparison for "X app vs Y app" beats (use split_vertical composition for the duo). Use \`phone_chat\` for screenshot-style citation beats — News reels for "WhatsApp screenshot of the announcement", Myth-bust for "the scammer said" / "the customer said" message screenshots. Festival rare — phone-mockups don't fit festival visual language. **No reel template ★ P06** — it's a catalogue-coverage pattern AND a product-demo use case (the mockup framing turns any app feature into a reel-ready visual without screen-recording overhead).

Use the punctuation pair (bigstat / stamp) for moments where the audience needs a beat to land hard. Use the connective pair (bottom_panel_math / bottom_panel_bullets) for the in-between scenes that explain how you got there. Use the comparison pair (sidebyside_numbers / sidebyside_proscons) when the beat is a direct A vs B contrast where the audience has to instantly see which side wins. Use the evidence pair (chart_line / chart_bar) when the beat is the data itself — News and Myth-bust reels especially. Use the citation pair (quote_self / quote_authority) when the beat is "who said this and why it matters" — Myth-bust reels ★★ for the correction beat that follows the busted claim (authority for legal/regulatory myths, self for opinion/lifestyle); News reels ★ for the expert-reaction beat. Use the document-evidence pair (bill_drop / doc_drop) when the beat is "here's the paper" — Gyan reels ★★ for the evidence-of-overcharge (bill) and the regulator-said citation (doc); News ★ for the doc-style citation beat; Myth-bust ★ for the doc variant paired with P08 quote_authority (one shows the institutional source, the other shows the institutional document). Use the Z-stack pair (zstack_picks / zstack_calendar) when the beat is "three options, one winner" — Festival reels ★★ zstack_calendar for the upcoming-muhurat beat (the calendar arc that closes on the nearest event); Comparison reels ◯ zstack_picks for a pre-comparison shortlist; Gyan / News / Myth-bust rare. Use the P03 PIP contextual triplet (pip_master_news / festival / lifestyle) when the beat IS the speaker reacting to a contextual visual in the corner — News reels ★★ pip_master_news for "the article said" beats and news-anchor cutaways (pairs naturally with quote_authority for citation chains); Festival reels ★★ pip_master_festival for any beat where the corner image shows a festive element; Gyan reels ★ pip_master_lifestyle for product close-ups in education beats and pip_master_news for RBI / SEBI / regulator citations; Comparison ◯ pip_master_lifestyle; Myth-bust ◯ pip_master_news for "the source article" beats. Use the P09 timeline pair (timeline_years / timeline_process) when the beat is "three moments in time" or "three sequential stages" — Gyan reels ◯ both variants (history-of-X lessons; deposit-make-deliver process walkthroughs); News ◯ years (3 dates that led to this); Festival ◯ years (historical significance — 3 muhurat traditions); Myth-bust ◯ process (3-stage truth-correction arc); Comparison rare. P09 has no reel-template ★ — it's catalogue coverage, not spine completion. Use the P06 phone pair (phone_app / phone_chat) when the beat is "look at this screen" — Gyan reels ◯ phone_app for JMS-dashboard / app-feature demos (strategic product-demo use: any app feature becomes a reel-ready visual without screen recording); Comparison ◯ phone_app for "X app vs Y app" side-by-side beats (use split_vertical for the duo); News ◯ phone_chat for "WhatsApp screenshot of the announcement" beats; Myth-bust ◯ phone_chat for "the customer said" / "the scammer said" screenshot evidence; Festival rare (phone-mockups don't fit festival visual language). P06 has no reel-template ★ — it's catalogue coverage + product-demo value, not spine completion. Distinct from anchored_miniphone — that's the corner-overlay phone, a different cookbook pattern. Use the solution pair (solution_price / solution_date) for the closing CTA / event anchor — Gyan reels close on solution_price (entry-point CTA); Festival reels close on solution_date (muhurat anchor); News + Myth-bust reels may use either as an optional closing beat. Keep \`lower_third_caption\` for short transitions between these sets.

**🎯 CATALOGUE COMPLETE — all 12 cookbook patterns delivered.** With P06 landing, every cookbook pattern from the original spec is now a v29 template. The catalogue spans 23 templates across 12 patterns:

| Pattern | Templates | Phase |
|---------|-----------|-------|
| P01 hero stat | bigstat_takeover | v0.29.0a |
| P02 speaker + bottom panel | bottom_panel_math · bottom_panel_bullets | v0.29.0a |
| P03 PIP speaker contextual | pip_master_news · pip_master_festival · pip_master_lifestyle | v0.31.0m |
| P04 side-by-side | sidebyside_numbers · sidebyside_proscons | v0.31.0g |
| P05 Z-stack | zstack_picks · zstack_calendar | v0.31.0l |
| **P06 phone mockup full** | **phone_app · phone_chat** | **v0.31.0o (this phase)** |
| P07 document drop | bill_drop · doc_drop | v0.31.0k |
| P08 quote card | quote_self · quote_authority | v0.31.0j |
| P09 timeline | timeline_years · timeline_process | v0.31.0n |
| P10 chart reveal | chart_line · chart_bar | v0.31.0i |
| P11 stamp verdict | stamp_verdict | v0.29.0a |
| P12 solution card | solution_price · solution_date | v0.31.0h |

P06 itself has NO ★ in the cookbook decision matrix — it doesn't spine-complete any reel template. It earns its slot via catalogue coverage AND the product-demo use case: the mockup framing turns any app feature into a reel-ready visual without screen-recording overhead. Only v0.31.0p (reel-template blueprints + AI recommend-by-content-type routing) remains.

**Milestone — News (T2) AND Festival (T3) BOTH reach 5/5 SPINE-COMPLETE.** With P03 landing, News's spine fills to P02 ✓ + **P03 ✓** + P08 ✓ + P10 ✓ + P11 ✓ and Festival's spine fills to P01 ✓ + **P03 ✓** + P05 ✓ + P11 ✓ + P12 ✓. Largest single-phase spine-completion milestone in the cookbook arc — two reel templates spine-complete simultaneously. FOUR of FIVE cookbook reel templates are now spine-complete: Comparison (T4, since v0.31.0a), Myth-bust (T5, since v0.31.0j), Gyan (T1, since v0.31.0k), News (T2) + Festival (T3) (since v0.31.0m). Only the no-spine catalogue patterns P09 (timeline) and P06 (phone mockup full) remain before the reel-template blueprints payoff phase.

## \`bigstat_takeover\` — P01 hero stat (full-frame number)

When the beat is ONE number that the audience needs to feel. A rate, a return, a percentage, a year. Never used for connective explanation — only for the punctuation beat.

\`\`\`json
{
  "sceneId": "...",
  "template": "bigstat_takeover",
  "templateInputs": {
    "label": "— 2026 KA RATE —",
    "num": "₹13,400",
    "sub": "PER GRAM · GOLD",
    "statusMood": "gold"
  },
  "rationale": "Hero rate beat — the number IS the message."
}
\`\`\`

- **\`label\`** — short editorial eyebrow above the number, Fraunces italic. 2-5 words. Often dashes-and-caps style ("— 2026 KA RATE —", "— Day-1 mein —").
- **\`num\`** — the hero number. 1-12 characters. Anton, hero-tier. Examples: "₹13,400", "8% LOSS", "4.7×", "₹2 LAKH".
- **\`sub\`** — caps-bold sub-line below, Manrope 800. 2-5 words ("PER GRAM · GOLD", "GST + SPREAD COMBINED", "SGB MATURITY RETURN").
- **\`statusMood\`** — \`"alert"\` for losses/warnings (8% loss, 18% making charge), \`"success"\` for wins (4.7× return, certified outcome), \`"gold"\` or omitted for the default rate/price beat.

## \`stamp_verdict\` — P11 verdict stamp (full-frame stamp word)

When the beat is a JUDGEMENT. A certification, a single-word verdict, a final-answer moment. The stamp word is bordered, ink-filled, and slams in rotated.

\`\`\`json
{
  "sceneId": "...",
  "template": "stamp_verdict",
  "templateInputs": {
    "text": "BIS HALLMARKED",
    "sub": "CERTIFIED",
    "statusMood": "success"
  },
  "rationale": "Authority verdict — close on the certification."
}
\`\`\`

- **\`text\`** — the stamp word. 1-3 words usually. Examples: "BIS HALLMARKED", "FAKE", "₹100 SE START", "BAND".
- **\`sub\`** — small all-caps sub-label rendered above the stamp word inside the stamp block. Optional; when omitted the block is just the stamp text. Examples: "CERTIFIED", "RBI · 21 FEB", "AUDITED".
- **\`statusMood\`** — \`"alert"\` for warnings/lies (FAKE, BAND, REJECTED), \`"success"\` for verdicts/certifications (HALLMARKED, AUDITED, AUTHENTIC), \`"gold"\` or omitted for neutral authority callouts.

## \`bottom_panel_math\` — P02 math (speaker + numbered rows)

When the beat is a CALCULATION the audience has to walk through. Before-after math, returns, multipliers. Speaker stays visible on top (face-cam continues the human thread); the dark panel below carries the math.

\`\`\`json
{
  "sceneId": "...",
  "template": "bottom_panel_math",
  "templateInputs": {
    "tab": "FACT 01",
    "title": "8 SAAL MEIN<br>4.7X RETURN",
    "rows": [
      { "num": "₹2,800", "lab": "2017 issue" },
      { "num": "₹13,400", "lab": "today", "win": true },
      { "num": "= 4.7X", "lab": "tax-free", "win": true }
    ]
  },
  "rationale": "SGB return calculation — speaker walks through the math while the panel anchors each row."
}
\`\`\`

- **\`tab\`** — short eyebrow pill above the title. Examples: "FACT 01", "DAY 1 → DAY 30", "₹13,400 KA SACH".
- **\`title\`** — 2-line claim. Use \`<br>\` for the line break. Examples: "8 SAAL MEIN<br>4.7X RETURN", "BUY KIYA TO<br>KYA MILA?".
- **\`rows\`** — array of up to 3 row objects. Each: \`{ num, lab, win? }\`. \`num\` is the hero number (Anton, gold). \`lab\` is the small caption (Manrope). \`win: true\` colors the number green for "wins" — typically the multiplier or final-result row.
- **3 rows max** by cookbook spec. Fewer is fine; the card omits empty rows.

## \`bottom_panel_bullets\` — P02 bullets (speaker + numbered checklist)

When the beat is a RULE LIST. "3 things to do", "kaise check karein", "hallmark dekho kaise". Speaker stays visible; panel below carries the numbered bullets.

\`\`\`json
{
  "sceneId": "...",
  "template": "bottom_panel_bullets",
  "templateInputs": {
    "tab": "3 RULES",
    "title": "HALLMARK<br>KAISE CHECK",
    "bullets": [
      "BIS logo dekho",
      "HUID number scan",
      "Caratage stamp confirm"
    ]
  },
  "rationale": "Hallmark verification checklist — bullets read like a step list."
}
\`\`\`

- **\`tab\`** — short eyebrow pill. Often a count: "3 RULES", "5 STEPS", "DO THIS".
- **\`title\`** — 2-line claim. \`<br>\` for the line break.
- **\`bullets\`** — array of up to 3 short Hinglish points. Each renders with a numbered prefix (1. / 2. / 3.) and a gold dot leader. Keep each bullet tight (under 30 chars typical).
- **3 bullets max**. Cookbook discipline — checklists with 4+ items lose the rule-of-three rhythm.

## \`pip_master_news\` — P03 news context (paper-clipping corner)

When the beat is a speaker reacting to / commenting on a news context — an article, a regulator notice, a headline, an archive photo. The corner thumbnail gets a sepia-desaturated, grain-overlaid, hard-ink-bordered, slightly-rotated treatment that signals "this is from a newspaper / news source." Pairs naturally with \`quote_authority\` for the institutional-citation chain (the news clipping in the corner, the regulator quote in the next beat).

\`\`\`json
{
  "sceneId": "...",
  "template": "pip_master_news",
  "templateInputs": {
    "assetHint": "newspaper headline about RBI gold loan circular tightening LTV norms"
  }
}
\`\`\`

- **\`assetHint\`** (string, optional, ≤200 chars): describes what's in the corner — should be news-context imagery (article snapshot, news anchor headshot, archive footage thumbnail, regulator notice screenshot). Same shape as the existing \`pip_master_assetimage\` assetHint.
- **News reels ★★** — the spine pattern for the "article said" beat and news-anchor cutaways. Sequence: P02 bottom_panel (the news hook) → **pip_master_news (the article snapshot)** → P10 chart_line (the trend) → P08 quote_authority (the regulator citation) → P11 stamp_verdict (the closing punch).
- Use when the corner image IS news context. The sepia + grain treatment signals "documented, factual, archive-quality." Don't pick this just because the BEAT is serious — the visual cue says "newspaper" specifically.

## \`pip_master_festival\` — P03 festival context (gold-bordered celebration corner)

When the beat is a speaker reacting to / commenting on a festival context — a muhurat, a deity image, a decoration close-up, a festive product shot. The corner thumbnail gets a warm-saturated, gold-bordered, corner-accented (small gold triangle decorations in two corners), subtly-inner-glowing treatment that signals "this is festive / celebratory." Pairs naturally with \`zstack_calendar\` (P05) for the upcoming-muhurat sequence and \`solution_date\` (P12) for the closing CTA on the leader event.

\`\`\`json
{
  "sceneId": "...",
  "template": "pip_master_festival",
  "templateInputs": {
    "assetHint": "diya lit on a brass plate with marigold flowers, warm golden light"
  }
}
\`\`\`

- **\`assetHint\`** (string, optional, ≤200 chars): describes what's in the corner — should be festival/celebration imagery (deity image, decoration close-up, lit diya, marigold arrangement, festive product). Same shape as the existing \`pip_master_assetimage\` assetHint.
- **Festival reels ★★** — the spine pattern for the deity / decoration / muhurat reaction beat. Sequence: P01 bigstat_takeover (festival countdown number) → **pip_master_festival (deity / decoration)** → P05 zstack_calendar (next 3 muhurats) → P12 solution_date (CTA on Diwali) → P11 stamp_verdict (festive close).
- Use when the corner image IS festival context. The gold-bordered warm treatment signals "auspicious, celebratory." Don't pick this for general warmth or just because the beat is positive — the gold decoration signals event context specifically.

## \`pip_master_lifestyle\` — P03 lifestyle context (clean modern corner)

When the beat is a speaker reacting to / commenting on a product or lifestyle context — a jewelry close-up, a clean product shot, a model photo, a studio reference. The corner thumbnail gets a clean treatment — thin bone-coloured border, soft deeper drop shadow, no rotation, no filter shift. The cookbook's "neutral premium" treatment — the most restrained of the three P03 variants. Use when the context is identifiable as modern-photo / product but doesn't fit news (no archive feel) or festival (no celebration feel).

\`\`\`json
{
  "sceneId": "...",
  "template": "pip_master_lifestyle",
  "templateInputs": {
    "assetHint": "minimalist gold pendant on white background, studio lighting"
  }
}
\`\`\`

- **\`assetHint\`** (string, optional, ≤200 chars): describes what's in the corner — should be clean product / lifestyle imagery (jewelry close-up, model shot, studio product photo, lifestyle reference). Same shape as the existing \`pip_master_assetimage\` assetHint.
- **Gyan reels ★** — occasionally useful for product close-ups in education beats ("ye 22-karat ki chain dekh", "this hallmark looks like this"). **Comparison reels ◯** — useful when comparing products with visual context (the product close-up in the corner while the speaker explains the trade-off).
- Use when the corner image IS clean product / lifestyle. The bone-bordered treatment signals "modern, polished." Don't pick this when the corner is news/festival context — those have their own treatments.

## When NOT to use the P03 contextual triplet

- **Don't** use \`pip_master_news\` for non-news context just because the beat is serious. The visual cue says "newspaper" specifically — a grim-toned beat about market crashes doesn't get news treatment unless the corner image is literally a news source.
- **Don't** use \`pip_master_festival\` for non-festival warmth. The gold decoration signals event/celebration context. A warm-toned beat about family heirlooms doesn't get festival treatment unless the corner image is festival/celebration imagery.
- **Don't** pile multiple P03 contextual scenes back-to-back. The same treatment repeated loses meaning — three pip_master_news scenes in a row reads as "we found three newspaper clippings", not as three distinct beats. Vary with bottom_panel / solo / sidebyside / zstack between them.
- **Don't** conflate context with scene-wide mood. Context = what the corner image IS (news / festival / lifestyle / general). Mood = how serious the beat's message is (alert / success / neutral). Both compose orthogonally on a P03 scene — a festival pip_master with mood=alert still keeps its gold border, the mood paints other elements.
- **Don't** drop to \`pip_master_assetimage\` when the context IS identifiable. The whole point of P03 is that the right contextual treatment makes the beat read tighter. Reserve \`pip_master_assetimage\` for genuinely ambiguous corner imagery — abstract patterns, generic-but-relevant photos that don't read as news / festival / lifestyle.

## \`sidebyside_numbers\` — P04 numbers (A vs B numerical comparison)

When the beat is a direct A vs B contrast where EACH SIDE HAS ONE IMPACT NUMBER. "PHYSICAL vs SGB", "ETF cost vs MF cost", "22K making charge vs 18K making charge". The audience has to instantly see which side wins.

\`\`\`json
{
  "sceneId": "...",
  "template": "sidebyside_numbers",
  "templateInputs": {
    "leftPane": {
      "tag": "PHYSICAL",
      "label": "GOLDBAR",
      "num": "0%",
      "sub": "NO EXTRA",
      "mood": "alert"
    },
    "rightPane": {
      "tag": "SGB",
      "label": "SOVEREIGN<br>BOND",
      "num": "+2.5%",
      "sub": "EVERY YEAR",
      "mood": "success",
      "winner": true
    }
  },
  "rationale": "PHYSICAL vs SGB — the SGB side wins on yield, mark it as the winner."
}
\`\`\`

- **\`leftPane\` / \`rightPane\`** — required pair. Each carries the full per-side content. The left pane animates in first (0.3s), the right pane second (0.45s).
- **\`tag\`** — short caps eyebrow naming the side ("PHYSICAL", "SGB", "ETF", "MF"). 1-3 words.
- **\`label\`** — 2-line headline naming the thing ("GOLDBAR", "SOVEREIGN<br>BOND"). Use \`<br>\` for the line break.
- **\`num\`** — the hero number for this side. 1-12 chars. "0%", "+2.5%", "₹2,800", "8% LOSS".
- **\`sub\`** — caps-bold sub-line under the number. 2-4 words ("EVERY YEAR", "NO EXTRA", "GST + SPREAD").
- **\`mood\`** — \`"alert"\` paints this side red (use for the worse / loss / risk side); \`"success"\` paints green (use for the better / win / safety side); \`"neutral"\` or omitted = gold/ink default (use when neither side is obviously better — informational comparison).
- **\`winner\`** — \`true\` overlays a green ✓ stamp on this side. Use to signal which side wins. Set on AT MOST ONE pane per scene (cookbook is one-verdict-per-comparison).

## \`sidebyside_proscons\` — P04 pros-cons (A vs B feature/trade-off comparison)

When the beat is a direct A vs B contrast where EACH SIDE HAS A SMALL FEATURE LIST instead of one number. "22K gold vs 18K gold trade-offs", "Zerodha vs Groww features", "physical vs digital pros and cons".

\`\`\`json
{
  "sceneId": "...",
  "template": "sidebyside_proscons",
  "templateInputs": {
    "leftPane": {
      "tag": "22K",
      "label": "SOFT GOLD",
      "bullets": [
        "scratches fast",
        "no daily wear",
        "resize hard"
      ],
      "mood": "alert"
    },
    "rightPane": {
      "tag": "18K",
      "label": "HARD GOLD",
      "bullets": [
        "daily wear safe",
        "stones secure",
        "resize easy"
      ],
      "mood": "success",
      "winner": true
    }
  },
  "rationale": "22K vs 18K trade-offs — 18K wins for daily-wear jewellery."
}
\`\`\`

- **\`leftPane\` / \`rightPane\`** — required pair, same shape as sidebyside_numbers except bullets replace num+sub.
- **\`bullets\`** — array of up to 3 short feature/trade-off points per side. Each bullet renders with a colored dot leader (gold/red/green per pane mood). Keep each bullet tight (under 24 chars typical) — these read fast next to the comparison.
- **3 bullets max** per pane. Cookbook rule-of-three. The template clamps anything beyond.
- **\`mood\`** / **\`winner\`** — same semantics as sidebyside_numbers. One winner per scene.

## When NOT to use these

- **Don't** reach for \`bigstat_takeover\` for multi-row data — that's \`bottom_panel_math\` (the v29 cookbook successor to v28's \`data_reveal\`) for math breakdowns or \`anchored_infocard\` (in-hand chart) for visual data. bigstat is ONE number.
- **Don't** reach for \`stamp_verdict\` for a CTA imperative ("Save kar lo!") — that's \`cinematic_quote\` (closing pull-quote). stamp_verdict is a JUDGEMENT, not an action prompt.
- **Don't** stack two cookbook patterns back-to-back. Use a connective \`lower_third_caption\` in between so the punctuation beats land harder.
- **Don't** stack \`bottom_panel_math\` and \`bottom_panel_bullets\` back-to-back. Both occupy the speaker+panel layout; alternating gets monotonous. Mix with full-frame beats (bigstat / stamp) or with \`lower_third_caption\` between them.
- **Don't** use \`sidebyside_numbers\` / \`sidebyside_proscons\` for ranked lists (more than 2 items being compared) — the split_vertical pane structure is two sides only. A ranked list of 3+ wants a different shape (Z-stack pattern is pending; until it lands, fall back to \`bottom_panel_bullets\` with the items as a numbered list).
- **Don't** use the sidebyside templates for sequential walkthroughs ("first A, then B") — that's \`bottom_panel_math\` (the steps walk through the panel in stagger). Sidebyside is for SIMULTANEOUS visual contrast, not a sequence.
- **Don't** mix sidebyside_numbers and sidebyside_proscons in the same comparison. Pick the shape that fits the data: one impact number per side → numbers; a feature list per side → proscons. Switching mid-piece confuses the visual grammar.
- **For v29 pieces:** prefer the new \`sidebyside_numbers\` / \`sidebyside_proscons\` templates over the legacy \`comparison\` template for any A vs B beat. \`comparison\` (two un-themed stamp-reveal cards) is gated out of the v29 prompt body and surfaced only to v27/v28 pieces for backward compatibility.
- **At most one P12 per reel** (either \`solution_price\` OR \`solution_date\`). The closing beat is the closing beat. If you want two CTAs, you don't need two P12 — you need a clearer hierarchy.

## \`solution_price\` — P12 price (entry-point CTA)

The closing-beat solution card. When the reel ends on a CTA that says "the cheapest way to start." The hero is the price; an infinite gold shimmer sweeps across it so the eye keeps coming back to the amount. Status palette (gold / alert / success) drives colour — gold default, alert for anti-CTA framing, success for affirmation.

\`\`\`json
{
  "sceneId": "...",
  "template": "solution_price",
  "templateInputs": {
    "solution": {
      "tag": "START WITH",
      "hero": "₹100",
      "sub": "SE START · MONTHLY SIP"
    }
  }
}
\`\`\`

- **\`solution\`** — required object containing \`tag\` / \`hero\` / \`sub\`.
- **\`tag\`** — short caps eyebrow over the hero. ≤20 chars. Examples: "START WITH", "INVEST FROM", "AS LOW AS".
- **\`hero\`** — the price itself. ≤12 chars. Include the currency symbol. Short content ("₹100", "₹500") bumps to roomy 14cqw via the cookbook's content-aware sizing; medium content stays at 11cqw; long content compresses to 8cqw. Don't engineer the size — author the right content.
- **\`sub\`** — qualifier / cadence below the hero. ≤40 chars. Caps with · separators for the editorial rhythm. Examples: "SE START · MONTHLY SIP", "EVERY MONTH · 12 MONTHS", "ANNUAL CORPUS".

## \`solution_date\` — P12 date (event countdown / muhurat anchor)

The closing-beat solution card, date variant. When the reel ends on a real date or muhurat. The hero lands via stampSlam (rotation + scale entrance) and holds steady — no looping motion, because dates are anchors, not invitations. The audience looks once and remembers.

\`\`\`json
{
  "sceneId": "...",
  "template": "solution_date",
  "templateInputs": {
    "solution": {
      "tag": "MUHURAT",
      "hero": "28 OCT",
      "sub": "AKSHAYA TRITIYA · 11:33 AM"
    }
  }
}
\`\`\`

- **\`solution\`** — required object containing \`tag\` / \`hero\` / \`sub\`. Same shape as solution_price.
- **\`tag\`** — short caps eyebrow. ≤20 chars. Examples: "MUHURAT", "FESTIVAL", "COUNTDOWN", "TODAY ONLY".
- **\`hero\`** — the date or countdown. ≤20 chars. Free-form text — "28 OCT", "3 DAYS", "DHANTERAS" all work. Same content-aware sizing as price (short bumps, long compresses).
- **\`sub\`** — qualifier (full date + time, festival name + day, etc.). ≤40 chars. Examples: "AKSHAYA TRITIYA · 11:33 AM", "DHANTERAS 2025", "DIWALI EVENING".

## When NOT to use the P12 pair

- **Don't** put a P12 anywhere except the closing beat. The shimmer / stampSlam motion identity is calibrated as a "this is what to do" or "this is when" close — earlier in the reel, the motion will compete with the explanation beats and break the rhythm.
- **Don't** use \`solution_price\` for a non-monetary CTA ("Save kar lo!"). That's \`cinematic_quote\` (closing pull-quote). solution_price is specifically for the entry-point AMOUNT.
- **Don't** use \`solution_date\` to count UP ("3 weeks ago…"). The variant is for FUTURE dates / muhurats / countdowns. For backward-looking dates, use \`bigstat_takeover\` with the date as the hero number.

## \`chart_line\` — P10 line (trend over time)

The data-evidence beat in time-series form. When the reel beat is "here's how the number moved over time" — monthly rate changes, quarterly returns, year-over-year growth. The line draws itself left-to-right; dots pop in as the line passes; the leader dot (typically the most recent or the impact point) gets a stamped value badge.

\`\`\`json
{
  "sceneId": "...",
  "template": "chart_line",
  "templateInputs": {
    "chart": {
      "tag": "LAST 6 MONTHS",
      "title": "GOLD RATE TREND",
      "sub": "+2.5% MOM · UP & RIGHT",
      "points": [
        { "label": "MAR", "value": 50800 },
        { "label": "APR", "value": 51400 },
        { "label": "MAY", "value": 51200 },
        { "label": "JUN", "value": 52100 },
        { "label": "JUL", "value": 52800 },
        { "label": "AUG", "value": 53600 }
      ],
      "leaderIndex": 5
    }
  },
  "rationale": "6-month gold rate trend — leader is the most recent month, badge stamps in the headline value."
}
\`\`\`

- **\`chart\`** — required object containing \`tag\` / \`title\` / \`sub\` / \`points\` / \`leaderIndex\`.
- **\`tag\`** — short caps eyebrow over the chart. ≤28 chars. Examples: "LAST 6 MONTHS", "Q1 → Q4", "2020-2025".
- **\`title\`** — what's being plotted. ≤28 chars. Examples: "GOLD RATE TREND", "SGB RETURNS", "DEMAND VS PRICE". Short titles auto-grow; long titles compress.
- **\`sub\`** — the takeaway. ≤40 chars. The cookbook is opinionated here: without a takeaway line, the chart is decoration. Examples: "+2.5% MOM · UP & RIGHT", "DOUBLED IN 5 YEARS", "PEAKED IN DIWALI".
- **\`points\`** — array of \`{ label, value }\` objects. 3–7 entries (renderer caps at 6 inline-editor slots; planner can emit up to 7 but the editor surface is 6 — keep planner emissions ≤6 for round-trip parity). \`label\` ≤6 chars (axis labels stay readable — "MAR", "Q3", "2025"). \`value\` is a raw number (no currency symbols, no commas — the renderer applies Indian numbering on display: 53600 → "53,600"). 
- **\`leaderIndex\`** — 0-based index of the point to emphasise. Typically the last point (the trend's endpoint) or the impact point (where the gap is largest). Defaults to the last point if omitted.

## \`chart_bar\` — P10 bar (categorical comparison)

The data-evidence beat in categorical form. When the reel beat is "here's how the categories stack up" — store-by-store, category-by-category, region-by-region. Each bar reveals from the baseline up, staggered 100ms apart; the leader bar (typically the comparison's punch — the leading store, the worst-performing category) renders in accent colour with a larger value label.

\`\`\`json
{
  "sceneId": "...",
  "template": "chart_bar",
  "templateInputs": {
    "chart": {
      "tag": "Q3 SALES",
      "title": "STORE PERFORMANCE",
      "sub": "MUMBAI LEADS BY 2X",
      "points": [
        { "label": "DEL", "value": 12 },
        { "label": "BLR", "value": 18 },
        { "label": "MUM", "value": 35 },
        { "label": "PUN", "value": 14 },
        { "label": "CHN", "value": 16 }
      ],
      "leaderIndex": 2
    }
  },
  "rationale": "Q3 store sales comparison — Mumbai leads, mark it as the leader bar (gold accent + larger value)."
}
\`\`\`

- **\`chart\`** — required object. Same shape as chart_line.
- **\`tag\`** / **\`title\`** / **\`sub\`** — same semantics as chart_line.
- **\`points\`** — 3–6 entries (cookbook caps at 6 categories; beyond that the chart gets crowded at the 1080-wide scale). \`label\` ≤6 chars; \`value\` is a raw non-negative number (bars grow from a zero baseline — negatives would need a centred axis, which P10 doesn't support).
- **\`leaderIndex\`** — 0-based index of the bar to emphasise. The point of the comparison: the leader, the laggard, the outlier. Defaults to 0 if omitted (defensive — choose explicitly).

## When NOT to use the P10 pair

- **Don't** use \`chart_line\` with fewer than 3 points — 2 points isn't a trend, it's a comparison (use \`sidebyside_numbers\` instead). The card renders the chrome but suppresses the SVG when point count falls below 2.
- **Don't** use \`chart_bar\` with 7+ categories — at the 1080-wide scale, 7+ bars get crowded and the axis labels collide. If you have 7+ items, either group them ("top 3" + "everyone else") or switch to a different beat shape (\`bottom_panel_bullets\` for a numbered list, \`data_reveal\` for a tabular row format).
- **Don't** use either P10 variant for non-numeric data (sentiment ratings, qualitative labels, free-text categories). The chart values must be numbers — the renderer's geometry math (point Y-coords for line, bar heights for bar) requires it. For qualitative comparison use \`sidebyside_proscons\`.
- **Don't** put a chart_line right after a chart_bar (or vice versa). Both occupy the data-evidence beat; stacking them is repetitive. Mix with a punctuation beat (bigstat / stamp) or a connective beat (bottom_panel_*) between them.
- **Don't** reach for chart_line for a "before/after" comparison with exactly 2 points. That's \`sidebyside_numbers\` (two stats, one per pane) or \`bottom_panel_math\` (the math row format).
- **Don't** emit \`leaderIndex\` as a string ("5"). Use a raw integer. The renderer accepts strings as a defensive fallback, but the canonical wire format is a number.

## \`quote_self\` — P08 self (creator's personal verdict)

The citation beat in the creator's own voice. When the reel beat is "here's what I would say to a customer if they walked into my shop right now." Personal, warm, signed. Circular portrait fades in (gold-ringed), then italic quote fades up, then attribution fades up underneath. The cookbook's "trust me" voice — used when the creator's lived experience IS the authority. Use sparingly: too many self-quotes in one reel and the audience reads it as soapbox; mix with bigstat / chart / stamp beats so the personal voice lands as a punctuation moment.

\`\`\`json
{
  "sceneId": "...",
  "template": "quote_self",
  "templateInputs": {
    "quote": {
      "text": "Gold isn't an investment. It's how you keep your money from disappearing.",
      "attribution": {
        "name": "Aman Verma",
        "role": "Founder, Acme Studio"
      },
      "imageUrl": ""
    }
  },
  "rationale": "Creator's personal framing of gold-as-store-of-value — anchors the lifestyle pitch with the founder's voice."
}
\`\`\`

- **\`quote\`** — required object containing \`text\` / \`attribution\` / \`imageUrl\`.
- **\`text\`** — the quote itself. ≤180 chars (Fraunces italic at ~50px is readable up to ~180 chars on a 1080-wide canvas; beyond that, line-wrap density gets hard to read). Write in the creator's natural voice — Hinglish OK, contractions OK, ellipsis discouraged (the quote should land, not trail off). Don't include the curly-quote characters yourself — the renderer wraps the text with " " automatically.
- **\`attribution.name\`** — the speaker's name. Person (not institution) for self variant — "Aman Verma", "Riya Sharma", "Your Karigar". The render fn pulls 2-char initials from this when \`imageUrl\` is empty: "Aman Verma" → "AV", "Riya Sharma" → "RS".
- **\`attribution.role\`** — context for the speaker — "Founder, Acme Studio", "20-year jeweller", "CA · Mumbai". One short clause, no "is a / was a" verbs. Renders smaller and lighter than the name; it's metadata, not headline.
- **\`imageUrl\`** — optional URL for the speaker's portrait. When provided, renders inside the circular slot with \`object-fit: cover\`. When empty, the 2-char initials fallback fires. Planner-emitted pieces typically leave this empty — the user supplies their own portrait in the editor.

## \`quote_authority\` — P08 authority (institutional citation)

The citation beat in someone else's voice — someone with institutional standing. When the reel beat is "this isn't just my opinion, here's what RBI / SEBI / BIS / a published study says." Formal, weighty, document-coded. Rounded-square seal/logo paperDrops from above (the same motion verb that drops bills and decrees in v0.27/v0.28 cards), italic quote fades up, then a rotated attribution badge stampSlams in. The cookbook's "trust them" voice — used when the source's authority IS the argument. Particularly powerful in Myth-bust reels (T5) — the correction beat after the myth has been busted, where the regulatory or academic voice settles the matter.

\`\`\`json
{
  "sceneId": "...",
  "template": "quote_authority",
  "templateInputs": {
    "quote": {
      "text": "Gold loans against ornaments are subject to LTV of 75% of gold value.",
      "attribution": {
        "name": "RBI",
        "role": "Reserve Bank of India · Circular 2024-25/87"
      },
      "imageUrl": ""
    }
  },
  "rationale": "Authoritative correction of a common gold-loan misconception — RBI circular ends the debate."
}
\`\`\`

- **\`quote\`** — required object. Same shape as quote_self.
- **\`text\`** — the quote itself. ≤180 chars. Write in the institution's voice (formal English typically — RBI circulars and SEBI directives don't read as Hinglish). Direct quotation when you have it; tight paraphrase otherwise. If you're paraphrasing rather than quoting verbatim, keep the source language accurate — don't write "RBI says you can't" if the actual rule is "limits apply".
- **\`attribution.name\`** — the institution. Use the COMMONLY-KNOWN abbreviation, not the full name — "RBI" not "Reserve Bank of India", "SEBI" not "Securities and Exchange Board of India", "BIS" not "Bureau of Indian Standards". The render fn pulls a 4-char abbreviation from this when \`imageUrl\` is empty: "RBI" → "RBI" (only 3 chars; the abbreviation displays as-is), "SEBI" → "SEBI", "Reserve Bank" → "RESE" (slice of first 4). The full institution name + citation number goes in \`role\`.
- **\`attribution.role\`** — citation details — "Reserve Bank of India · Circular 2024-25/87", "BIS Mark Spec 1417", "Securities and Exchange Board · 2023 amendment". This is where the full institution name lives, along with the document/circular/regulation number. The audience reads it as the receipt: "if you challenged this, here's where you'd look it up".
- **\`imageUrl\`** — optional URL for the institution's seal or logo. When provided, renders inside the rounded-square slot. Transparent-background sources (PNG with alpha or SVG) work best — opaque-background images conflict with the card's ink palette. When empty, the abbreviation fallback fires.

## When NOT to use the P08 pair

- **Don't** use \`quote_self\` for institutional citations (RBI, SEBI, BIS, a published paper, a government order). That's \`quote_authority\`'s job — the visual contract is different (formal seal vs warm portrait) and the audience reads them differently.
- **Don't** use \`quote_authority\` for the creator's own voice — even if the quote sounds formal. The creator IS the creator; their voice goes in \`quote_self\` regardless of register. Authority is for SOMEONE ELSE with institutional standing.
- **Don't** use either P08 variant for marketing copy or promotional CTAs ("Visit our store today!", "Save kar lo!", "Special diwali offer"). That's \`solution_price\` / \`solution_date\` (P12 closing beat). P08 is a citation beat — the source matters; promotional copy has no source.
- **Don't** conflate self and authority in the same scene's role field ("Aman Verma · RBI"). One or the other. If you genuinely have two voices contributing, that's two separate scenes — P08 self followed by P08 authority, or P08 followed by P04 sidebyside_proscons.
- **Don't** put two P08 scenes back-to-back unless they're explicitly a "creator says X, authority says Y" pairing. Two consecutive citations read as repetitive; mix with a chart / bigstat / stamp / bottom_panel beat between them.
- **Don't** emit a \`quote.text\` longer than 180 chars. The card will still render but the italic Fraunces text wraps to 5+ lines and the audience disengages. Split into two sequential P08 scenes or break into \`bottom_panel_bullets\` for point-by-point delivery.
- **Don't** emit \`quote.text\` with curly quotation marks (" "). The renderer wraps the text with them automatically; doubled-up quotes look like a typesetting bug.
- **Don't** use P08 to introduce the reel's central claim. That's a hook job — \`bigstat_takeover\` (the headline number), \`hero_statement\` (the headline phrase), or \`bottom_panel_math\` (the speaker stating the case). P08 lands AFTER the case has been laid out, as the source-of-truth confirmation.

## \`bill_drop\` — P07 bill (itemized cost evidence)

The evidence-of-overcharge beat. Paper. Numbers. The proof. When the reel beat is "look what they charged you" or "here's the actual cost breakdown" — itemized line items (gold weight, making charges, GST, etc.), a clear total at the bottom, and an optional verdict stamp at the corner ("8% LOSS", "₹3,200 OVERPAID") when the bill itself tells the story. The card drops in from above on aged paper (v29-paperDrop); rows fade in top-to-bottom with a 50ms stagger; the stamp slams in at the top-right corner after the rows settle. Particularly powerful in Gyan reels (T1) — the "this is what your jeweller is actually charging" beat in the lesson arc, after the lesson is set up by bigstat / bottom_panel and before the solution_price CTA closes the reel.

\`\`\`json
{
  "sceneId": "...",
  "template": "bill_drop",
  "templateInputs": {
    "bill": {
      "title": "RECEIPT — 20 OCT 2025",
      "items": [
        { "label": "22K gold (10g)", "value": "₹48,000" },
        { "label": "Making charges (12%)", "value": "₹5,760" },
        { "label": "GST (3%)", "value": "₹1,613" }
      ],
      "total": { "label": "TOTAL PAID", "value": "₹55,373" },
      "stamp": "8% LOSS"
    }
  },
  "rationale": "Itemized cost evidence — the 12% making charge + 3% GST stacked on top of gold rate is the lesson; the stamp drives home that this works out to an 8% loss vs the market rate."
}
\`\`\`

- **\`bill\`** — required object containing \`title\` / \`items\` / \`total\` / \`stamp\`.
- **\`title\`** — short caps eyebrow above the line items, Manrope 800. Receipt-style framing — "RECEIPT — 20 OCT 2025", "INVOICE · KANDIVALI WEST", "QUOTATION · 22K BANGLE". 2-5 words.
- **\`items\`** — array of up to 4 line-item objects. Each: \`{ label, value }\`. \`label\` is the row description ("22K gold (10g)", "Making charges (12%)", "Wastage 5%"); \`value\` is the rupee amount or percentage, formatted exactly as it should display ("₹48,000", "5.5%", "₹2,800/g"). The renderer aligns values right with tabular-nums; don't pad the value yourself. Tabular alignment works as-is.
- **3-4 items max** by cookbook spec. Fewer is fine — 3-item bills are the most common shape. More becomes a wall of numbers; if the breakdown genuinely needs 5+ rows, use \`bottom_panel_math\` instead (which carries a speaker on top + rows below, so the audience reads the rows as a guided walkthrough rather than as a static receipt).
- **\`total\`** — \`{ label, value }\` for the total row. Renders below the line items with a thicker border separator and a larger value font. \`label\` examples: "TOTAL PAID", "FINAL COST", "AAPNE DIYA". \`value\` is the total amount ("₹55,373", "₹1,33,000"). The total is what the audience is looking for; don't make them do the addition.
- **\`stamp\`** — optional verdict stamp at the top-right corner. 1-3 words, all caps. The stamp lifts the visual weight enormously when the bill itself tells the story — "8% LOSS", "₹3,200 OVERPAID", "MARKET +12%", "OVERCHARGED". Skip the stamp when the line items already make the point (e.g. a clean breakdown of legitimate costs with no overcharge intent). Status mood gold/alert/success drives the stamp colour — alert (red) for overcharge/loss, success (green) for savings/wins, gold for neutral cost documentation.

## \`doc_drop\` — P07 doc (newspaper-style citation)

The "this was reported" beat. The article that backs your claim. When the reel beat is "here's what the regulator said" or "this is in today's paper" or "the data shows" — a newspaper-style clipping with a bold serif headline, a 3-4 sentence prose paragraph, and ONE phrase highlighted in gold (the line that does the work). The card drops in from above on aged paper (v29-paperDrop) — same physical-artifact reading as bill_drop, but the layout is editorial prose instead of tabular numbers. Use \`doc_drop\` for the citation beat where the source's institutional standing IS the argument; pairs naturally with \`quote_authority\` (P08) when the institutional source is being quoted directly (doc shows the document, quote shows the speaker).

\`\`\`json
{
  "sceneId": "...",
  "template": "doc_drop",
  "templateInputs": {
    "doc": {
      "headline": "RBI tightens gold loan LTV norms to 75%",
      "paragraph": "Borrowers will now be required to pledge 33% more ornament weight to secure the same loan amount, per the latest circular. The change **takes effect 1 November** and applies to all NBFC gold loan products. Existing loans are grandfathered until renewal.",
      "byline": "ECONOMIC TIMES",
      "date": "20 OCT 2025"
    }
  },
  "rationale": "Authoritative document showing the rule change — the **1 November** highlight pulls the audience's eye to the date that matters for action."
}
\`\`\`

- **\`doc\`** — required object containing \`headline\` / \`paragraph\` / \`byline\` / \`date\`.
- **\`headline\`** — bold serif headline, Fraunces 700. Write in newspaper-headline voice — present tense, active verbs, no quote marks ("RBI tightens gold loan LTV norms to 75%", "Gold demand jumps 18% ahead of Diwali", "BIS issues fresh hallmarking warning"). ≤80 chars. Content-aware sizing: short headlines ("BREAKING" 8c) render bigger; long headlines (~60c) compress to fit two lines.
- **\`paragraph\`** — 3-4 sentence prose paragraph, Manrope 500. ≤400 chars. Write in newspaper-article voice — past tense or factual present, third person, no opinion. Wrap ONE phrase in \`**double-asterisks**\` to mark it as the gold-highlighted callout (e.g. \`**takes effect 1 November**\`, \`**75% of gold value**\`, \`**33% more ornament weight**\`). The highlight is rendered as a gold-underlined inline mark — picks the audience's eye to the line that carries the punchline.
- **\`byline\`** — the publication or source. Caps, Manrope. "ECONOMIC TIMES", "RBI CIRCULAR", "WGC REPORT", "MINT". 1-3 words. Renders smaller and lighter at the footer.
- **\`date\`** — the publication / circular date. Caps. "20 OCT 2025", "FY24 Q3", "10 NOV 2025". Renders at the right edge of the footer, opposite the byline.

## When NOT to use the P07 pair

- **Don't** use \`bill_drop\` for non-financial breakdowns. The receipt aesthetic is specifically about money — categorical comparisons (e.g. "feature A vs feature B with counts") belong in \`chart_bar\`; rule lists go in \`bottom_panel_bullets\`. If your "bill" doesn't have currency values, it's not a bill.
- **Don't** use \`doc_drop\` without exactly ONE \`**highlighted**\` phrase in the paragraph. The highlight is the point — the audience's eye lands on the marked phrase and reads the rest as supporting context. A doc_drop without a highlight reads as decorative paragraph filler. If you genuinely don't have a phrase worth marking, the doc_drop isn't the right card — use \`quote_authority\` instead (where the whole quote IS the highlight).
- **Don't** pile two \`**phrases**\` in the same paragraph. Cookbook rule is ONE phrase. Two highlights split the audience's attention and undercut both. The renderer doesn't enforce this — the regex globally matches multiple highlights — but the planner should always emit exactly one.
- **Don't** use either P07 variant for the closing CTA. That's \`solution_price\` / \`solution_date\` (P12) — the closing beat is the closing beat. P07 lands evidence; P12 lands the next step.
- **Don't** use \`bill_drop\` AND \`bottom_panel_math\` back-to-back showing the same numbers. They're two ways of saying "here's the math": the bill is a static receipt (the audience reads it themselves); the bottom_panel_math is a speaker-led walkthrough (the audience hears the math being explained). Pick one per beat — using both is repetitive.
- **Don't** put curly quotation marks (" ") in the doc paragraph. The newspaper-clipping reading uses straight quotes when quoting (e.g. \\"this is what RBI said\\"); the renderer doesn't auto-convert.
- **Don't** emit \`stamp\` on a bill where the line items are legitimate (e.g. a clean breakdown showing fair making charges and standard GST). The stamp is for the VERDICT beat — overcharge, loss, hidden fee. Without that intent, the stamp reads as forced editorialising.

## \`zstack_picks\` — P05 picks (3 product picks Z-stacked)

The shortlist beat. "Here are 3 options. One of them is the pick." Three product cards stacked with Z-axis depth offset (top card sits straight + opaque + gold-ringed; the two below tilt and fade). The viewer's eye lands on the top card — that's the leader. Each card carries a brand, a product/collection name, a value (price or rating-equivalent), and a 1-5 star rating. Cards reveal from below via v29-barReveal with a 150ms stagger — bottom-of-stack card first at 0.3s, middle at 0.45s, top last at 0.6s. The leader pulses gold at 1.2s. Rare in Gyan reels (education-driven, not shortlist-driven) and News / Myth-bust reels (single-claim shape, not options shape); occasional in Comparison reels as a pre-comparison "here's my shortlist" beat.

\`\`\`json
{
  "sceneId": "...",
  "template": "zstack_picks",
  "templateInputs": {
    "zstackPicks": {
      "eyebrow": "BEST 3 PICKS",
      "picks": [
        { "brand": "TANISHQ", "product": "MIA COLLECTION", "value": "₹48,000", "rating": 4 },
        { "brand": "MALABAR", "product": "STARLET RING", "value": "₹52,400", "rating": 4 },
        { "brand": "KALYAN", "product": "MUDHRA SOLITAIRE", "value": "₹61,200", "rating": 5 }
      ]
    }
  },
  "rationale": "Shortlist of 3 solitaire rings under ₹65K — Kalyan Mudhra wins on the 5-star rating, sits at the top of the stack as the leader."
}
\`\`\`

- **\`zstackPicks\`** — required object containing \`eyebrow\` + \`picks\`.
- **\`eyebrow\`** — short caps eyebrow above the stack, Fraunces italic. 2-5 words. Sets the context for the audience ("BEST 3 PICKS", "TOP 3 UNDER ₹50K", "3 SHORTLISTED").
- **\`picks\`** — array of EXACTLY 3 pick objects. **Cookbook is strict** — exactly 3, never 2, never 4. The Z-stack depth reading depends on three cards; 2 loses the depth feeling, 4+ becomes visual noise. The renderer will slice to the first 3 and gracefully drop sub-cards where every content field is empty, but the planner should always emit exactly 3.
- **\`pick.brand\`** — retail brand name in caps, Anton hero typography ("TANISHQ", "MALABAR", "KALYAN", "BHIMA"). 1-3 words. ≤20 chars.
- **\`pick.product\`** — product / collection / SKU name in caps, Manrope 600 below the brand ("MIA COLLECTION", "STARLET RING", "GOLDEN HEART"). 2-4 words. ≤28 chars.
- **\`pick.value\`** — price (₹) or other quantifiable value, right-aligned tabular-nums. Formatted exactly as displayed. ≤14 chars. Examples: "₹48,000", "₹1,12,500", "₹2.5 LAKH".
- **\`pick.rating\`** — integer 1-5. Renders as Unicode star glyphs (★ filled in gold, ☆ empty). Half-stars not supported — fractional ratings round to nearest integer. 0 or missing = all 5 stars empty (use this when the source doesn't actually carry a star rating).
- **🔑 LEADER IS LAST** — the LAST entry in the \`picks\` array (index 2 / slot 3) is the LEADER. That entry gets the gold accent ring, the post-entry pulse, and the most prominent visual weight at the top of the visual stack. ORDER THE ARRAY so the leader sits last; the lower cards (indices 0 and 1) recede with rotation + opacity. Non-obvious because human reading order is top-to-bottom but the visual stack is bottom-to-top.

## \`zstack_calendar\` — P05 calendar (3 events Z-stacked)

The upcoming-events beat. "Here are the next 3 muhurats." Three event cards stacked with Z-axis depth offset; top card is the nearest event (the leader); lower cards are later events. Same reveal stagger as picks (0.3s / 0.45s / 0.6s bottom-to-top, leader pulses at 1.2s). Each card carries an event name, a date (the visual hero — date is rendered in Anton hero-size, the name in supporting Manrope below), and an optional price-bump percentage rendered as a gold pill badge. **This is the spine pattern for Festival reels.** Pairs naturally with \`solution_date\` (P12) as the closing CTA — the calendar shows "here are the next 3 muhurats" and the closing P12 anchors on the leader event with full hero treatment.

\`\`\`json
{
  "sceneId": "...",
  "template": "zstack_calendar",
  "templateInputs": {
    "zstackCalendar": {
      "eyebrow": "NEXT 3 MUHURATS",
      "events": [
        { "name": "AKSHAYA TRITIYA", "date": "20 APR", "bump": "+4.1%" },
        { "name": "DHANTERAS", "date": "11 NOV", "bump": "+2.5%" },
        { "name": "DIWALI", "date": "12 NOV", "bump": "+3.2%" }
      ]
    }
  },
  "rationale": "Upcoming muhurat calendar — Diwali sits at top of stack as the nearest+biggest buying-season event with a +3.2% expected gold-price bump."
}
\`\`\`

- **\`zstackCalendar\`** — required object containing \`eyebrow\` + \`events\`.
- **\`eyebrow\`** — short caps eyebrow above the stack, Fraunces italic. 2-5 words. Examples: "NEXT 3 MUHURATS", "FESTIVAL CALENDAR", "BUYING SEASON".
- **\`events\`** — array of EXACTLY 3 event objects. Same cookbook strictness as \`picks[]\` — exactly 3 entries, no more, no less.
- **\`event.name\`** — event / festival name in caps, Manrope 700 supporting role. 1-3 words. ≤24 chars. Examples: "DIWALI", "DHANTERAS", "AKSHAYA TRITIYA".
- **\`event.date\`** — short-form date. **The date IS the hero typography on the calendar variant** — render the date prominently, not "12 November 2025" but "12 NOV". Examples: "12 NOV", "20 APR", "11 NOV 25", "FY26 Q1". ≤14 chars.
- **\`event.bump\`** — OPTIONAL price-change percentage as a gold pill badge below the event name. User types the literal value including the sign — "+3.2%" / "-1.5%" / "+4.1%". No auto-prefix. Skip the bump entirely (omit or empty string) for events without a price-change context (e.g. a non-financial event in the festival calendar).
- **🔑 LEADER IS LAST** — same contract as zstack_picks. The LAST entry in \`events[]\` (index 2 / slot 3) is the LEADER — the nearest event with the gold accent ring + pulse. ORDER THE ARRAY so the nearest / most-important event sits last. For "next 3 muhurats" framing, this means most-recent date at the END of the array (chronologically forward).
- **Festival reels ★★** — pairs naturally with \`solution_date\` for the closing CTA. Sequence: hook (P01 bigstat or P11 stamp) → significance (P02 bottom_panel) → **zstack_calendar (next 3 muhurats)** → optional contextual visual (P03 in v0.31.0m) → solution_date closes on the leader event.

## When NOT to use the P05 pair

- **Don't** use \`zstack_picks\` for non-product lists. The picks visual is specifically about brand+product+value+rating cards — a list of rules / steps / facts belongs in \`bottom_panel_bullets\`; a categorical comparison belongs in \`chart_bar\`; a list of events belongs in \`zstack_calendar\` (the calendar variant). If your "picks" don't have a brand name, they're not picks.
- **Don't** use \`zstack_calendar\` for past events. The calendar is forward-looking — "the next 3 muhurats", "upcoming buying season". Past events go in \`doc_drop\` (citation of what happened) or \`chart_line\` (timeline of what happened). The accent-ring leader treatment loses meaning if the leader is in the past.
- **Don't** pad picks / events arrays beyond 3 entries. **Cookbook is strict — exactly 3.** 2 cards lose the depth feeling (the stack collapses to overlap); 4+ cards become visual noise (the depth offset crowds the frame). The renderer slices to 3 but the planner should always emit exactly 3.
- **Don't** emit fewer than 3 entries to "leave slots empty". The renderer skips empty sub-cards (graceful drop), but a stack with 2 visible cards reads as wrong — the eye expects three. If you only have 2 things to show, use \`sidebyside_numbers\` / \`sidebyside_proscons\` (P04) instead — the two-sided comparison spine.
- **Don't** put the leader anywhere except LAST in the array. The leader contract is the most important thing for P05 to get right. \`picks: [Leader, X, Y]\` will render Leader as the muted bottom-of-stack card and Y as the gold-ringed top card — broken.
- **Don't** conflate \`zstack_picks\` with \`chart_bar\`. Picks are HETEROGENEOUS options (different brands, each a stand-alone product) — the viewer is choosing among them. Chart_bar is HOMOGENEOUS categorical compare (same metric across categories) — the viewer is reading the relative shape. If your data is "Brand A vs Brand B vs Brand C on the same price axis", that's chart_bar; if it's "here are 3 specific products from different brands", that's zstack_picks.
- **Don't** use \`zstack_calendar\` for a single-event hero beat. One event becomes \`solution_date\` (the P12 closing CTA — Anton hero date + ink-on-gold treatment). The calendar's value is showing the SEQUENCE — the 3 upcoming dates in context. If the beat is "Diwali is on 12 NOV", use solution_date. If the beat is "here are the next 3 muhurats and Diwali is the closest", use zstack_calendar.
- **Don't** stack two P05 scenes back-to-back. The Z-stack visual is distinctive enough that two consecutive scenes read as repetitive. Mix with a hook / bigstat / quote / chart beat between them.

## \`timeline_years\` — P09 years (historical chronology, 3 dates)

The chronology beat. "Three turning points." Three dates on a wide horizontal line that draws itself left-to-right; each dot has a large Anton year above and a small Fraunces italic caption below. The eye tracks left-to-right naturally — leftmost is "first / earliest", rightmost is "current / final" — don't fight that rhythm by reordering. Use for "history of [X]" / "3 turning points" / "the arc that got us here" beats — historical context lessons. Pairs naturally with P02 \`bottom_panel_*\` for the evidence beat on each milestone and P12 \`solution_price\` for the closing CTA in a Gyan reel arc.

\`\`\`json
{
  "sceneId": "...",
  "template": "timeline_years",
  "templateInputs": {
    "timeline": {
      "tag": "HISTORY OF GOLD",
      "title": "THREE TURNING POINTS",
      "sub": "FROM ANALOG TO DIGITAL",
      "points": [
        { "label": "1947", "sub": "INDEPENDENCE" },
        { "label": "1991", "sub": "LIBERALIZATION" },
        { "label": "2025", "sub": "DIGITAL GOLD" }
      ]
    }
  },
  "rationale": "3-date arc framing how gold ownership in India evolved from physical-only to digital-gold-on-demand — sets up the Gyan lesson on why digital gold is the modern entry point."
}
\`\`\`

- **\`timeline\`** — required object containing \`tag\` / \`title\` / \`sub\` / \`points\`.
- **\`tag\`** — short caps eyebrow above the title, Fraunces italic. ≤28 chars. Examples: "HISTORY OF GOLD", "80 YEARS OF DEMAND", "REGULATION ARC".
- **\`title\`** — what's being charted in time. ≤36 chars. Anton hero. Short titles auto-grow (≤6 chars); long titles compress (≥15 chars). Examples: "THREE TURNING POINTS", "EVOLUTION OF GOLD-BACKED FINANCE", "HOW WE GOT HERE".
- **\`sub\`** — single-line takeaway under the timeline. ≤40 chars. The cookbook is opinionated: the title says what's being shown; the sub says what it means. Examples: "FROM ANALOG TO DIGITAL", "GOVERNMENT IN, MARKET OUT", "PRICE DOUBLED IN A DECADE".
- **\`points\`** — array of EXACTLY 3 \`{ label, sub }\` objects. **Cookbook is strict on three** — never 2, never 4. The rule-of-three rhythm IS the pattern's identity; 2 makes the timeline trivial (it's a comparison, not a chronology), 4+ compresses readability at the 1080-wide scale.
- **\`point.label\`** — the year / date. ≤10 chars. **Free-form format — type your preferred form, no auto-formatting.** Examples: "1947", "1991", "2025", "Q1 2024", "OCT 2025", "FY26". The label is the hero typography on each dot (Anton, large) — keep it short and high-contrast.
- **\`point.sub\`** — the one-line event caption. ≤24 chars. Fraunces italic, all-caps. The supporting role: WHAT happened on this date. Examples: "INDEPENDENCE", "LIBERALIZATION", "DIGITAL GOLD", "RBI TIGHTENS LTV", "FIRST SGB TRANCHE".
- **🔑 NO LEADER** — unlike P05 (leader-is-LAST) and P10 (leaderIndex), P09 has no leader concept. All three dots carry equal visual weight; the cookbook directionality is implicit in reading order (leftmost first, rightmost current/final). **Don't try to flag a leader with an accent.**
- **🔑 LEFT-TO-RIGHT IS CHRONOLOGICAL** — the leftmost entry is the EARLIEST date / first turning point; the rightmost is the LATEST / current state. Ordering the array reversed will break the audience's reading rhythm. For "the arc that led to today" framing, put today / present at the END (index 2) and the earliest milestone at index 0.

## \`timeline_process\` — P09 process (workflow steps, 3 stages)

The sequential-process beat. "How it works in 3 steps." Three named stages on the same horizontal line as the years variant, but with small triangle arrow polygons at the midpoints between consecutive dots cuing left-to-right directional flow ("this leads to this leads to this"). Dots render as larger gold-ringed circles (the "stage marker" read); step names are Anton caps above the line; descriptions are Manrope below. Use for "deposit → make → deliver" / "step 1 → step 2 → step 3" / "the path from X to Y" beats — process explanations.

\`\`\`json
{
  "sceneId": "...",
  "template": "timeline_process",
  "templateInputs": {
    "timeline": {
      "tag": "HOW IT WORKS",
      "title": "DEPOSIT TO DELIVER",
      "sub": "30 DAYS · TRACKED",
      "points": [
        { "label": "DEPOSIT", "sub": "pledge your gold" },
        { "label": "MAKE", "sub": "artisan crafts piece" },
        { "label": "DELIVER", "sub": "30 days standard" }
      ]
    }
  },
  "rationale": "3-stage walkthrough of the jeweller's deposit-to-delivery flow — sets up the closing P12 CTA on the entry-point pricing."
}
\`\`\`

- **\`timeline\`** — required object. Same shape as timeline_years.
- **\`tag\`** / **\`title\`** / **\`sub\`** — same semantics as timeline_years. Title examples: "DEPOSIT TO DELIVER", "FROM AD TO PURCHASE", "FIRST PURCHASE FLOW". Sub examples: "30 DAYS · TRACKED", "INSURED · BIS HALLMARKED", "FROM ₹100 ONWARDS".
- **\`points\`** — array of EXACTLY 3 \`{ label, sub }\` objects. Same strict rule of three.
- **\`point.label\`** — the step / stage name. ≤16 chars (wider than years' 10 because step names like "MEASUREMENT" or "INSPECTION" run longer than dates). All-caps Anton, moderate size. Examples: "DEPOSIT", "MAKE", "DELIVER", "BOOK", "VERIFY", "FULFIL".
- **\`point.sub\`** — the description of what happens at this stage. ≤24 chars. Manrope regular, all-lowercase or sentence-case. The supporting role: WHAT this step does. Examples: "pledge your gold", "artisan crafts piece", "30 days standard", "agent visits home".
- **🔑 LEFT-TO-RIGHT IS SEQUENTIAL** — the leftmost step is the FIRST stage in the process; the rightmost is the FINAL outcome. The arrows reinforce this; reversing the array would point arrows the wrong way relative to reading order.
- **🔑 NO LEADER** — same as timeline_years.

## When NOT to use the P09 pair

- **Don't** use \`timeline_years\` for non-chronological labels. The years variant's identity IS dates / years / time-stamped milestones — using it for "3 facts about gold" or "3 types of jewellery" loses the chronology semantic. Use \`bottom_panel_bullets\` (P02) for an unordered list, or \`zstack_picks\` (P05) for 3 brand/product options.
- **Don't** use \`timeline_process\` for purely informational lists. The process variant's arrows specifically encode SEQUENCE — "first this, then this, then this". A list of rules / facts / features that DON'T have order (e.g. "3 reasons to buy gold") belongs in \`bottom_panel_bullets\` (P02). If the steps could be done in any order, it's not a process.
- **Don't** use either P09 variant when the beat needs a VALUE or QUANTITY. P09 dots are categorical anchors (events, steps), not data points. For "gold price across 3 quarters" use \`chart_line\` (P10 trend over time with values); for "3 store performance numbers" use \`chart_bar\` (P10 categorical compare with values). P09 is for "the dates / steps mattered", not "the numbers tell the story".
- **Don't** put more than 3 points in \`points[]\`. **Cookbook is strict on three.** The renderer slices to the first 3, but the planner should always emit exactly 3. 4+ dates compress the line and lose readability at 1080-wide; the rule-of-three rhythm IS the visual identity. If you have 4+ chronological milestones, either group them ("pre-1991" / "1991-2010" / "post-2010") or switch to \`chart_line\` (which supports 3-7 points).
- **Don't** emit fewer than 3 points to "leave slots empty". The renderer drops empty sub-slots gracefully (the line stays full-width), but a timeline with 2 visible dots reads as a side-by-side comparison — use \`sidebyside_numbers\` / \`sidebyside_proscons\` (P04) for that instead. If you only have 2 chronological points, you have a before/after, not a timeline.
- **Don't** try to mark a leader by emitting a higher leaderIndex or extra prop. P09 has NO leader concept — the renderer doesn't read any \`leaderIndex\` (unlike P10's chart) or position the rightmost-LAST convention (unlike P05's z-stack). All three dots paint identically; emphasis comes from reading order alone.
- **Don't** use \`timeline_process\` for a "before / after" pair. Two stages isn't a process, it's a comparison — use \`sidebyside_proscons\` (P04 pros-cons) or \`sidebyside_numbers\` (P04 numerical contrast). The process variant's arrows imply MULTIPLE intermediate stages; 2 stages with one arrow between them reads as a pair, not a flow.
- **Don't** use \`timeline_years\` for a date hero CTA. ONE date with full visual emphasis is \`solution_date\` (the P12 closing CTA — Anton hero date + ink-on-gold treatment + stampSlam entrance). The years variant's value is showing the SEQUENCE — 3 dates in context. If the beat is "Diwali is 12 NOV", use solution_date; if the beat is "the 3 muhurat dates leading up to and including Diwali", use timeline_years.
- **Don't** stack two P09 scenes back-to-back. The horizontal-line-with-3-anchors visual is distinctive enough that two consecutive timeline scenes read as repetitive. Mix with a punctuation beat (bigstat / stamp) or a connective beat (bottom_panel_*) between them.

## \`phone_app\` — P06 app variant (full-frame app-screen mockup)

The "look at this screen" beat. "Here's what the dashboard shows." A full-frame portrait phone (iPhone silhouette — ink frame with notch + home indicator, bone screen inside) drops in from above with overshoot bounce; the screen content (Manrope eyebrow + Anton title + 3-4 rows with icon-tile + label + value + optional gold CTA button) staggers in. Use for product-demo beats — app dashboard demos (the product-demo use case: any app feature becomes a reel-ready visual without screen recording), generic financial-rate dashboards, banking app mockups, generic CTA-driven app interfaces. Pairs naturally with P12 \`solution_price\` for the closing CTA in a Gyan reel arc, P02 \`bottom_panel_math\` for the math-walkthrough beat that precedes a product-demo, and P04 \`sidebyside_numbers\` for "X app vs Y app" comparisons (use split_vertical composition for the duo).

\`\`\`json
{
  "sceneId": "...",
  "template": "phone_app",
  "templateInputs": {
    "phoneApp": {
      "eyebrow": "DASHBOARD",
      "title": "Today's Gold Rate",
      "rows": [
        { "icon": "₹", "label": "22K Gold", "value": "₹66,400/g" },
        { "icon": "📈", "label": "Daily change", "value": "+0.8%" },
        { "icon": "🏪", "label": "Local rate", "value": "₹66,800/g" }
      ],
      "ctaText": "BUY NOW"
    }
  },
  "rationale": "Mock-up of the a jewellery app's rate dashboard. Three rows show the current 22K rate, daily change, and local-comparison; gold CTA closes the beat with the next action."
}
\`\`\`

- **\`phoneApp\`** — required object containing \`eyebrow\` / \`title\` / \`rows\` / \`ctaText\`.
- **\`eyebrow\`** — short Manrope uppercase tag above the title. ≤20 chars. Optional. Examples: "DASHBOARD", "TODAY", "RATE PANEL", "NEW ORDERS", "INVENTORY".
- **\`title\`** — Anton hero title on the screen. ≤32 chars. Short titles auto-grow (≤6 chars); long titles compress (≥15 chars). Examples: "Today's Gold Rate", "New Orders", "Stock Levels".
- **\`rows\`** — array of 3-4 \`{ icon, label, value }\` objects. Cookbook says 3-4 rows; emit 3 or 4, not 1 or 5+. Each row has 3 fields; empty fields drop within a row, and a row with all 3 fields empty drops entirely (the renderer slices to 4 max).
- **\`row.icon\`** — emoji or 2-char text in the icon tile. ≤2 chars. Examples: "₹", "📈", "🏪", "💎", "📊".
- **\`row.label\`** — Manrope descriptor on the left side. ≤22 chars. Examples: "22K Gold", "Daily change", "Local rate", "Inventory", "Open orders".
- **\`row.value\`** — Anton value on the right side (the data). ≤14 chars. Examples: "₹66,400/g", "+0.8%", "₹66,800/g", "24 pcs", "₹1.2L".
- **\`ctaText\`** — optional gold CTA button at the bottom. ≤20 chars. When empty, no button renders. Examples: "BUY NOW", "OPEN ORDER", "VIEW DETAILS", "START FREE TRIAL".

## \`phone_chat\` — P06 chat variant (full-frame WhatsApp-style chat mockup)

The screenshot-style citation beat. "Look what they texted me." The same full-frame portrait phone (iPhone silhouette) drops in; the screen renders a chat conversation — contact header with a small circular avatar (auto-derived from the first letter of the contact name — "P" for "Priya from Tanishq", "R" for "RBI") + Manrope contact name, then 3-5 alternating chat bubbles with sender = \`me\` (right-aligned gold bubble) or \`them\` (left-aligned grey bubble) and per-message timestamps. Use for screenshot-style citation beats — Myth-bust reels for "the scammer said" / "the customer said" message screenshots (pairs with P08 \`quote_authority\` for the correction beat), News reels for "WhatsApp screenshot of the announcement" beats.

\`\`\`json
{
  "sceneId": "...",
  "template": "phone_chat",
  "templateInputs": {
    "phoneChat": {
      "contactName": "Priya from Tanishq",
      "messages": [
        { "sender": "them", "text": "Hi! Looking for a 22K chain — under ₹50k?", "time": "11:32 AM" },
        { "sender": "me",   "text": "₹52k at our shop. ₹48k from local jeweller.", "time": "11:34 AM" },
        { "sender": "them", "text": "Why the diff?", "time": "11:35 AM" },
        { "sender": "me",   "text": "Making charges + GST + hallmark. Our piece is BIS hallmarked.", "time": "11:36 AM" }
      ]
    }
  },
  "rationale": "Customer-comparison chat showing why the higher-priced piece is worth it — the making + GST + hallmark breakdown justifies the ₹4k differential. Sets up the P07 bill_drop evidence beat or the P12 solution_price closing CTA."
}
\`\`\`

- **\`phoneChat\`** — required object containing \`contactName\` / \`messages\`.
- **\`contactName\`** — Manrope name in the chat header. ≤32 chars. The first non-space character drives the circular avatar (single letter, all-caps). Examples: "Priya from Tanishq", "Aman Verma", "RBI Alert", "Customer", "Unknown Number".
- **\`messages\`** — array of 3-5 \`{ sender, text, time }\` objects. Cookbook says 3-5 max; emit 3, 4, or 5, not 1 or 2 (looks like a half-conversation) and not 6+ (gets unreadable at video pace; the renderer slices to 5 max).
- **\`message.sender\`** — discrete pick: \`"me"\` or \`"them"\`. \`me\` renders right-aligned with gold (or mood-coloured) bubble; \`them\` renders left-aligned with light grey bubble. **Alternation is the visual point** — \`them / me / them / me\` or similar back-and-forth reads as a conversation; all-\`me\` or all-\`them\` reads as a one-sided monologue (use P08 \`quote_self\` for that instead). The alternation pattern is the user's choice (the renderer doesn't auto-derive it).
- **\`message.text\`** — bubble body. ≤140 chars. Empty = the message drops entirely.
- **\`message.time\`** — optional timestamp inside the bubble. ≤14 chars. Examples: "11:32 AM", "Yesterday", "2 hrs ago", "Just now".

## When NOT to use the P06 pair

- **Don't** conflate \`phone_app\` / \`phone_chat\` with \`anchored_miniphone\` (v0.28.0b). They're DIFFERENT cookbook patterns. \`anchored_miniphone\` is the corner-overlay variant — a small phone shape with 1-2 lines of content sitting in a corner of an anchored_overlay scene (master video stays visible behind). P06 is the FULL-FRAME variant — the phone fills the scene and the screen content IS the story (no master video). If the beat needs the speaker visible AND a small phone accent, use \`anchored_miniphone\`. If the beat needs the phone screen to be the entire focus, use P06.
- **Don't** use \`phone_app\` for non-app content. The app variant's visual identity IS the app-screen layout (eyebrow + title + rows + CTA). Using it to render "fake newspaper articles in a phone frame" or "poems in an app frame" loses the app-mockup semantic. Use \`doc_drop\` (P07) for newspaper-style citations; \`quote_self\` / \`quote_authority\` (P08) for quotes / pull-text; \`bottom_panel_bullets\` (P02) for unordered lists.
- **Don't** use \`phone_chat\` for one-sided monologues. The chat variant's visual point IS the alternation — \`them / me / them / me\` back-and-forth reads as a conversation. A list of "me" bubbles only is a monologue, not a chat — use \`quote_self\` (P08) for the creator speaking in their own voice, or \`bottom_panel_bullets\` (P02) for numbered points. If you have 3 messages all from \`them\` and no \`me\` reply, you have a quote, not a chat — use \`quote_self\` or \`quote_authority\`.
- **Don't** put more than 5 messages in \`messages[]\`. **Cookbook is strict on 3-5.** The renderer slices to the first 5, but the planner should emit 3-5 — 6+ messages compress the chat into an unreadable text wall at video pace. If the conversation needs more depth, split into two P06 scenes (a chat that closes on a cliffhanger + a follow-up chat that resolves it).
- **Don't** emit fewer than 3 messages. A chat with 2 visible bubbles reads as a half-conversation — broken. If you only have 2 messages to show, you have a quote-and-reply, not a chat — use \`sidebyside_proscons\` (P04 — "they said X / I said Y") or pair a \`quote_self\` (P08) with a follow-on \`stamp_verdict\` (P11).
- **Don't** ask for Android-style phone framing (square corners + 3-button navbar). The cookbook standardises on the iPhone silhouette (rounded corners + notch + home indicator) — adding an Android variant would bifurcate the pattern without spine-completion stake. The iPhone silhouette is the recognisable visual; Android-style framing would dilute it.
- **Don't** stack two P06 scenes back-to-back. The full-frame-phone visual is distinctive enough that two consecutive phone scenes read as repetitive — "are we still on the phone?". Mix with a hook / bigstat / quote / chart / bottom-panel beat between them.
- **Don't** use \`phone_app\` for chat-style content (sender + text + bubble layout). The app variant's row layout is wrong for conversational shape — use \`phone_chat\` for any beat involving a back-and-forth conversation, no matter how short. Similarly, don't use \`phone_chat\` for app-screen content (icon + label + value rows) — use \`phone_app\`.
- **Don't** overload \`phone_app\` with 5+ rows. Cookbook says 3-4 rows max; beyond that the screen becomes text-dense and the rows compress to unreadable heights at 1080-wide. If you have 5+ data points to show, use \`chart_bar\` (P10) for the categorical compare or \`data_reveal\` for a full-frame tabular view.`;

// ── v0.31.0p — Reel-template recommendation (v29 only) ─────────────
//
// The 9-phase cookbook arc landed 12 patterns across 23 scene
// templates (v0.29.0a + v0.31.0g–o). v0.31.0p closes the loop by
// asking the planner to ALSO emit a piece-level reel-template
// recommendation alongside its per-scene plan. The 5 reel templates
// (Gyan / Comparison / Festival / News / Myth-bust) correspond to
// content shapes — the planner picks the closest match; the parser
// validates it against the literal union in
// reelTemplateBlueprints.ts; the IdeationStep banner surfaces the
// pick with an "Apply Blueprint" affordance that seeds the
// storyboard from REEL_TEMPLATE_BLUEPRINTS[name].
//
// The recommendation is ADVISORY — it never constrains the planner's
// per-scene template picks. The planner is free to emit any
// combination of cookbook templates for the scene array; the reel-
// template field just hints at the reel's overall structural mood.
// Hallucinated names normalise to undefined in the parser (strict
// literal-union check, no fuzzy matching). Pre-0p pieces with no
// recommendation work identically — the banner doesn't render.
//
// v29-only. v26 / v27 / v28 prompts don't ship this section; the
// cookbook patterns the blueprints reference (P01 / P02 / P04 /
// P05 / P07 / P08 / P10 / P11 / P12 + P03 PIP contextual variants)
// are v29-gated, so the blueprints aren't actionable on older
// pieces.
const REEL_TEMPLATE_RECOMMENDATION_V29_BLOCK = `# Reel-template recommendation (v0.31.0p — v29 only)

After you analyse the brief / script and pick scene templates, ALSO pick ONE of the 5 cookbook reel templates that best matches the piece's overall content shape. Emit it on the meta-JSON object that prefixes the scene array (alongside \`recommendedCaptionTemplateId\`).

The 5 reel templates:

- **\`gyan\`** — educational explainer. "Here's what you should know about X." Lesson-driven, evidence-anchored, closes on a CTA. Blueprint: hook → lesson → evidence → close (P01 → P02 → P07 → P12).
- **\`comparison\`** — A vs B side-by-side. "Buying online vs offline." "X app vs Y app." Direct contrast where one side wins. Blueprint: frame → compare → verdict (P02 → P04 → P11).
- **\`festival\`** — event / muhurat / celebration. "Akshaya Tritiya muhurat is 28 OCT." Date-locked, anticipation-driven, celebratory. Blueprint: hook → context → calendar → CTA → punch (P01 → P03 fest → P05 → P12 → P11).
- **\`news\`** — current event, "this just happened." "RBI tightened gold loan LTV to 75%." Time-sensitive, regulator / market driven, evidence-heavy. Blueprint: frame → context → data → citation → punch (P02 → P03 news → P10 → P08 auth → P11).
- **\`myth_bust\`** — myth → evidence → correction. "People say gold is dead — chart says otherwise." Two-stage structure: state the myth, then bust it with data + authority. Blueprint: myth → evidence → correction → proof → verdict (P01 → P02 → P08 auth → P10 → P11).

## How to pick

- Pick the CLOSEST fit. If the piece is genuinely ambiguous, prefer \`"gyan"\` — the educational frame fits most beat structures and is the safest default.
- The pick is based on the piece's OVERALL content shape, NOT on which cookbook templates you've used per scene. A piece can use bigstat + chart_bar + stamp_verdict for its scenes and still be a \`news\` reel.
- You're free to emit per-scene templates that DIFFER from the blueprint sequence. The recommendation is a hint to the user; their per-scene picks are yours to make based on each scene's actual content.

## Quick examples

- "How making charges add up over a year on a ₹1L purchase" → \`"gyan"\` (educational, evidence-anchored)
- "Buying online vs offline jewellery store" → \`"comparison"\` (A vs B contrast)
- "Akshaya Tritiya muhurat is 28 OCT — what to buy" → \`"festival"\` (event-locked)
- "RBI just tightened gold loan LTV to 75%" → \`"news"\` (current event, regulator-driven)
- "People say gold is dead — chart says otherwise" → \`"myth_bust"\` (myth → data correction)
- "5 questions to ask your jeweller before you buy" → \`"gyan"\` (educational checklist)
- "SGB vs digital gold vs physical gold" → \`"comparison"\` (multi-way contrast — closest fit is still comparison)
- "Hallmarking is just a sticker — myth" → \`"myth_bust"\` (myth-correction shape)

## Wire format

The recommendation rides on the SAME meta-JSON object as \`recommendedCaptionTemplateId\` — one combined object before the scene array:

\`\`\`
{"recommendedCaptionTemplateId":"<one of the 13 preset ids>", "recommendedReelTemplate":"<one of gyan|comparison|festival|news|myth_bust>"}
[
  { ...scene plan #1... },
  ...
]
\`\`\`

Both fields are independent — emit whichever you can pick confidently. If you genuinely can't pick a reel template, OMIT the field (don't guess). The IdeationStep banner only surfaces when the field is present AND validates against the 5 canonical names; an absent field is the right outcome for ambiguous content.`;


function buildV29PromptBody(args) {
  const v28Body = buildV28PromptBody(args);
  // v0.31.0a — One surgical edit on the v28 schema literal before
  // appending the v29 cookbook block:
  //   - Drop `comparison | ` so the v29 prompt body no longer
  //     offers the legacy two-stamp comparison template. The
  //     cookbook block above redirects v29 comparison beats to
  //     sidebyside_numbers / sidebyside_proscons. The legacy
  //     `comparison` template stays REGISTERED (v27/v28 fixture
  //     pieces still need it) — we just don't surface it to v29.
  //   - Append the two new sidebyside_* names to the schema
  //     literal so the v29 prompt body's "valid template names"
  //     union officially includes them. (The other v29 cookbook
  //     template names — bigstat_takeover, stamp_verdict,
  //     bottom_panel_*, etc. — are surfaced via description
  //     blocks only and don't appear in the schema literal; the
  //     spec for this phase calls out adding sidebyside_* to the
  //     literal explicitly, so the planner's name-matching path
  //     sees them as first-class.)
  //
  // v0.31.0h — appended solution_price + solution_date to the
  // schema literal alongside the v0.31.0a sidebyside_* names.
  //
  // v0.31.0i — appended chart_line + chart_bar to the schema
  // literal. The schema literal is the planner's union of "valid
  // first-class template names"; surfacing P10 here makes the
  // planner's name-match path recognise them. The cookbook block
  // above carries the per-template JSON examples and Don't rules.
  // Note: buildV27PromptBody's quoted schema form
  // (`"hero_statement" | "data_reveal" | ...`) does NOT appear in
  // the v28 body output (buildV28PromptBody is independent of
  // buildV27PromptBody), so no replace is needed for that form.
  //
  // v0.31.0j — appended quote_self + quote_authority to the schema
  // literal. P08 closes the Myth-bust spine (T5 becomes the first
  // fully spine-complete cookbook reel template) and brings News
  // (T2) to 4/5. The cookbook block above carries the per-template
  // JSON examples and Don't rules including the spine-completion
  // milestone callout.
  //
  // v0.31.0k — appended bill_drop + doc_drop to the schema literal.
  // P07 closes the Gyan spine (T1 becomes the third fully spine-
  // complete cookbook reel template — joining Comparison since
  // v0.31.0a and Myth-bust since v0.31.0j). The cookbook block
  // above carries the per-template JSON examples and Don't rules
  // including the Gyan spine-completion milestone callout.
  //
  // v0.31.0l — appended zstack_picks + zstack_calendar to the schema
  // literal. P05 brings Festival (T3) to 4/5 spine-complete — only
  // P03 remains (shipping in v0.31.0m to spine-complete Festival AND
  // News (T2) simultaneously). The cookbook block above carries the
  // per-template JSON examples with the strict rule-of-three and
  // leader-is-LAST contracts, plus the per-template Don't rules
  // (including the "padding beyond 3" and "leader anywhere except
  // last" failure modes that AI emission is most likely to hit).
  // v0.31.0m — appended pip_master_news + pip_master_festival +
  // pip_master_lifestyle to the schema literal. P03 spine-completes
  // News (T2) AND Festival (T3) simultaneously — the largest
  // single-phase spine-completion milestone in the cookbook arc.
  // After this phase, four of five cookbook reel templates are
  // spine-complete (only the catalogue P09/P06 patterns remain
  // before the reel-template blueprints payoff phase). Three
  // templates, not the usual pair — P03 is the cookbook's first
  // contextual-triplet pattern; the cookbook block above carries
  // the per-template JSON examples and Don't rules including the
  // "context = what image IS, not beat tone" failure-mode callout
  // that AI emission is most likely to hit.
  //
  // v0.31.0n — appended timeline_years + timeline_process to the
  // schema literal. P09 has NO spine-completion stakes (no ★ in
  // the cookbook decision matrix) — earns its slot via catalogue
  // coverage as the natural fit for chronological / sequential
  // beats. The cookbook block above carries the per-template JSON
  // examples and Don't rules including the "no leader concept",
  // "strict rule of three", and "left-to-right is chronological /
  // sequential" failure-mode callouts that AI emission is most
  // likely to hit. Post-0n only the no-spine catalogue pattern P06
  // phone-mockup-full remains before the v0.31.0p reel-template
  // blueprints payoff phase.
  //
  // v0.31.0o — appended phone_app + phone_chat to the schema
  // literal. P06 has NO spine-completion stakes (no ★ in the
  // cookbook decision matrix) — earns its slot via catalogue
  // coverage AND the product-demo use case (mockup framing
  // turns any app feature into a reel-ready visual without screen-
  // recording overhead). The cookbook block above carries the
  // per-template JSON examples and Don't rules including the
  // "iPhone silhouette only", "alternation is the visual point"
  // (chat variant), "3-4 rows / 3-5 messages" content-density
  // rules, and "don't conflate with anchored_miniphone" failure-
  // mode callouts that AI emission is most likely to hit. 🎯
  // CATALOGUE COMPLETE — all 12 cookbook patterns delivered
  // (23 templates total); only v0.31.0p (reel-template blueprints
  // payoff) remains.
  const v29Body = v28Body.replace(
    `"hero_statement | data_reveal | comparison | lower_third_caption | cinematic_quote | anchored_statbadge | anchored_infocard | anchored_polaroid | anchored_sticker | anchored_miniphone | anchored_coinstack | anchored_scroll | anchored_stamp | bg_ai_image | bg_stock_image | bg_ai_video | bg_stock_video | split_speaker_assetimage | pip_master_assetimage"`,
    `"hero_statement | data_reveal | lower_third_caption | cinematic_quote | anchored_statbadge | anchored_infocard | anchored_polaroid | anchored_sticker | anchored_miniphone | anchored_coinstack | anchored_scroll | anchored_stamp | bg_ai_image | bg_stock_image | bg_ai_video | bg_stock_video | split_speaker_assetimage | pip_master_assetimage | sidebyside_numbers | sidebyside_proscons | solution_price | solution_date | chart_line | chart_bar | quote_self | quote_authority | bill_drop | doc_drop | zstack_picks | zstack_calendar | pip_master_news | pip_master_festival | pip_master_lifestyle | timeline_years | timeline_process | phone_app | phone_chat"`,
  );
  return v29Body.replace(
    "# Final reminders",
    `${COOKBOOK_PATTERNS_V29_BLOCK}\n\n${REEL_TEMPLATE_RECOMMENDATION_V29_BLOCK}\n\n${STATUS_PALETTE_V29_BLOCK}\n\n${VOICE_RULES_V29_BLOCK}\n\n# Final reminders`,
  );
}

/**
 * v0.16 — canonical name for the same function. Prefer this over
 * `buildAssemblerPrompt` in new code; the old name is kept as a
 * deprecated alias for one release cycle.
 *
 * @param {object} piece
 * @param {object} [profile]
 * @returns {string}
 */
export function buildCompositionPlannerPrompt(piece, profile) {
  return buildAssemblerPrompt(piece, profile);
}
