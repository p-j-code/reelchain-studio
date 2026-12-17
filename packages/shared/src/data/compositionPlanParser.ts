// v0.15 — Composition Plan Parser.
//
// The Phase-2 AI contract: the assembler returns ONLY a JSON array
// of editorial decisions per scene. No HTML. The compositionRenderer
// produces deterministic markup from that plan.
//
// v0.23 (Phase 11) — adds three new optional fields to each entry:
// primaryAnimation / secondaryAnimation / tertiaryAnimation (the
// CSS-animation id when the matching *Kind is "css_animation") and
// three matching *AnimationProps objects. Without these, the v0.22
// contract had no way for the AI to specify which CSS animation
// should play in a `kind: "css_animation"` pane — the renderer fell
// back to an empty placeholder. The parser is permissive: if the
// AI ships a *Kind === "css_animation" without the matching
// *Animation field, the entry is preserved (with a warning) and
// downstream code defaults the animation id to "caption-card-bg".
//
// Wire format (the AI is asked to emit this between the
// ===COMPOSITION_PLAN_JSON=== fences):
//
// [
//   {
//     "sceneId":      "scene-3",
//     "composition":  "split_vertical",
//     "primaryKind":  "master_video",
//     "secondaryKind":"ai_image",
//     "hint":         "show price chart on right while creator talks"
//   },
//   {
//     "sceneId":            "scene-7",
//     "composition":        "solo",
//     "primaryKind":        "css_animation",
//     "primaryAnimation":   "numbered-list",
//     "primaryAnimationProps": { "items": ["BIS", "Lab-grown", "Natural"] }
//   },
//   ...
// ]
//
// Every field except `sceneId` and `composition` is optional. The
// parser is permissive: malformed entries are dropped with warnings;
// the rest survive. Callers fall back to pickCompositionForScene when
// the result is empty.

const PLAN_DELIMITER = "===COMPOSITION_PLAN_JSON===";

/**
 * v0.23 — known CSS animation ids. Source-of-truth in
 * `cssAnimationLibrary.ts`. Mirrored here as a plain set so the
 * parser stays JS-import-friendly (the parser is consumed by both
 * the web app and JS-only callers and we don't want to pull the
 * full animation library into every consumer).
 *
 * If you add a new animation to CSS_ANIMATION_LIBRARY, add its id
 * here too. Keeping them in sync is mechanical; the alternative
 * (importing the library) drags ~470 lines of CSS strings into
 * any caller of `parseCompositionPlan`.
 */
const VALID_CSS_ANIMATION_IDS = new Set([
  "numbered-list",
  "comparison-chips",
  "bill-card",
  "solution-card",
  "alert-banner",
  "stamp-reveal",
  "caption-card-bg",
  "letterbox-text-bg",
]);

/**
 * v0.23 — universal fallback when the AI emits a `kind: "css_animation"`
 * without a matching *Animation field. Picked because it's a clean
 * background that lets the React caption overlay sit on top without
 * competing — strictly worse for "alert" beats but safe for every
 * scene type. The renderer mirrors this default in its defensive
 * fallback (compositionRenderer.ts).
 */
const DEFAULT_CSS_ANIMATION_ID = "caption-card-bg";

/**
 * v0.26 (Phase 1) — per-card supported looks. Mirrored from each
 * card's `supportedLooks` field in cssAnimationLibrary.ts. Same
 * reasoning as VALID_CSS_ANIMATION_IDS: the parser stays library-
 * import-free so it doesn't drag CSS strings into every JS-only
 * caller. If you change a card's supportedLooks in the library, also
 * update this map. The lookCoverage smoke test catches divergence.
 *
 * Order in each array matches the library — first entry is the
 * card's "default look" used when an unknown look is requested.
 */
const SUPPORTED_LOOKS_BY_ANIMATION: Record<string, readonly string[]> = {
  // v0.27.0 cards:
  "data-reveal": ["editorial", "dark-frame"],
  "enumeration": ["editorial", "dark-frame"],
  // v0.27.1 cards:
  "pull-quote": ["editorial", "dark-frame"],
  // v0.26 cards (some deprecated, all still validated by the parser
  // because v26-format pieces continue to store these ids):
  "numbered-list": ["editorial", "poster", "mono-card", "dark-frame", "soft-grain"],
  "comparison-chips": ["editorial", "poster", "dark-frame"],
  "bill-card": ["editorial", "dark-frame", "soft-grain"],
  "solution-card": ["editorial", "poster", "dark-frame"],
  "alert-banner": ["editorial", "dark-frame"],
  "stamp-reveal": ["editorial", "poster", "dark-frame"],
  "caption-card-bg": ["editorial", "poster", "dark-frame", "soft-grain"],
  "letterbox-text-bg": ["editorial"],
  // v0.28.0a — anchored overlay cards. Mood-driven (alarm /
  // success / gold / confident → modifier classes on the rendered
  // card), so they don't use the data-look pipeline. Only
  // "editorial" is exposed as a supportedLooks entry — the picker
  // UI hides the look dropdown for single-look cards and the
  // planner's *Look field is ignored. Listing the cards here
  // satisfies the lookCoverage parser-library agreement check.
  "anchored_statbadge": ["editorial"],
  "anchored_sticker": ["editorial"],
  "anchored_stamp": ["editorial"],
  // v0.28.0b — the remaining 5 anchored overlay cards. Same
  // editorial-only stance.
  "anchored_infocard": ["editorial"],
  "anchored_polaroid": ["editorial"],
  "anchored_miniphone": ["editorial"],
  "anchored_coinstack": ["editorial"],
  "anchored_scroll": ["editorial"],
  // v0.29.0c — first cookbook patterns. Status-palette-driven
  // (gold/alert/success → data-status-mood ancestor selector,
  // not a look variant), so editorial-only on the look axis.
  "bigstat-takeover": ["editorial"],
  "stamp-verdict": ["editorial"],
  // v0.29.0e — P02 cookbook patterns (Speaker + Bottom Panel).
  // Gold-only per cookbook; per-row .win green is a row prop, not
  // a status-mood. Editorial-only on the look axis.
  "bottom-panel-math": ["editorial"],
  "bottom-panel-bullets": ["editorial"],
  // v0.31.0a — P04 cookbook side-by-side patterns. Per-pane mood
  // (alert/success/neutral) is a card-instance prop, not a look
  // variant — same editorial-only entry as the other v29 cookbook
  // cards.
  "sidebyside-numbers": ["editorial"],
  "sidebyside-proscons": ["editorial"],
  // v0.31.0h — P12 cookbook solution-card patterns. Status mood
  // (alert/success/gold) is a scene-root attribute driven by the
  // StatusMoodPicker, not a look variant — same editorial-only
  // entry as bigstat-takeover / stamp-verdict.
  "solution-price": ["editorial"],
  "solution-date": ["editorial"],
  // v0.31.0i — P10 cookbook chart-reveal patterns. Status mood
  // (alert/success/gold) is a scene-root attribute driven by the
  // StatusMoodPicker (both ids are in STATUS_MOOD_AWARE_CARDS).
  // Editorial-only on the look axis — same pattern as every other
  // v29 cookbook card.
  "chart-line": ["editorial"],
  "chart-bar": ["editorial"],
  // v0.31.0j — P08 cookbook quote-card patterns. Status mood
  // (alert/success/gold) drives quotation-mark colour, attribution
  // name colour, and portrait border (self ring / authority seal
  // border) via [data-status-mood] ancestor selectors. Both ids
  // are in STATUS_MOOD_AWARE_CARDS + SIZE_AWARE_CARDS in
  // SceneTweakPanel.tsx (solo composition, scene-wide pickers map
  // 1:1). Editorial-only on the look axis — same pattern as every
  // other v29 cookbook card.
  "quote-self": ["editorial"],
  "quote-authority": ["editorial"],
  // v0.31.0k — P07 cookbook bill / doc drop patterns. Status mood
  // (alert/success/gold) drives the bill's verdict stamp border +
  // text color, and the doc's inline `<mark>` highlight gradient
  // background via [data-status-mood] ancestor selectors pinned to
  // each variant's own [data-anim-id] middle clause. Both ids are
  // in STATUS_MOOD_AWARE_CARDS + SIZE_AWARE_CARDS in
  // SceneTweakPanel.tsx (solo composition, scene-wide pickers map
  // 1:1). Editorial-only on the look axis — same pattern as every
  // other v29 cookbook card.
  "bill-drop": ["editorial"],
  "doc-drop": ["editorial"],
  // v0.31.0l — P05 cookbook Z-stack patterns. Status mood
  // (alert/success/gold) drives the leader card's border colour,
  // post-entry pulse keyframe (zstk-leader-pulse-alert /
  // zstk-leader-pulse-success), filled-star colour on the picks
  // variant, and bump-badge background on the calendar variant —
  // all wired via [data-status-mood][data-anim-id] ancestor
  // selectors pinned to .pos-front (only the leader card responds
  // to mood; lower cards stay neutral bone regardless). Both ids
  // are in STATUS_MOOD_AWARE_CARDS + SIZE_AWARE_CARDS in
  // SceneTweakPanel.tsx (solo composition, scene-wide pickers map
  // 1:1). Editorial-only on the look axis — same pattern as every
  // other v29 cookbook card.
  "zstack-picks": ["editorial"],
  "zstack-calendar": ["editorial"],
  // v0.31.0n — P09 cookbook timeline patterns. Status mood
  // (alert/success/gold) drives the horizontal line stroke, dot
  // fill (years) or ring stroke (process), top label fill, and
  // (process only) arrow fill — all wired via
  // [data-status-mood][data-anim-id] ancestor selectors in each
  // variant's per-card CSS block. Both ids are in
  // STATUS_MOOD_AWARE_CARDS + SIZE_AWARE_CARDS in
  // SceneTweakPanel.tsx (solo composition, scene-wide pickers map
  // 1:1). Editorial-only on the look axis — same pattern as every
  // other v29 cookbook card.
  "timeline-years": ["editorial"],
  "timeline-process": ["editorial"],
  // v0.31.0o — P06 cookbook phone-mockup patterns. Status mood
  // (alert / success / gold) drives the screen accent inside each
  // variant: app CTA background colour; chat me-bubble background
  // colour. Frame stays ink regardless of mood — the phone is the
  // phone; only the accent inside the screen signals the beat.
  // Both ids are in STATUS_MOOD_AWARE_CARDS + SIZE_AWARE_CARDS in
  // SceneTweakPanel.tsx (solo composition, scene-wide pickers map
  // 1:1). Editorial-only on the look axis — same pattern as every
  // other v29 cookbook card.
  "phone-app": ["editorial"],
  "phone-chat": ["editorial"],
};

/**
 * v0.26 (Phase 1) — universal default look when one of:
 *  - the AI omitted the *Look field (most scenes — backward compat)
 *  - the AI shipped a look unknown to the library
 *  - the AI shipped a look the chosen card doesn't support
 *
 * "editorial" is universal — every card supports it as the first
 * entry of its supportedLooks list, by convention.
 */
const DEFAULT_LOOK_ID = "editorial";

/** v0.15 — One editorial decision per scene from the AI plan. */
export interface CompositionPlanEntry {
  sceneId: string;
  composition?: string;
  primaryKind?: string;
  secondaryKind?: string;
  tertiaryKind?: string;
  /** v0.23 — CSS animation id for the primary pane (only meaningful
   *  when primaryKind === "css_animation"). Defaulted to
   *  "caption-card-bg" by `applyCompositionPlan` if the AI omitted it. */
  primaryAnimation?: string;
  /** v0.23 — same, for the secondary pane. */
  secondaryAnimation?: string;
  /** v0.23 — same, for the tertiary pane. */
  tertiaryAnimation?: string;
  /** v0.23 — optional parametric props for the primary pane's
   *  animation (e.g. { items: [...] } for numbered-list). When
   *  omitted, the renderer falls through to the animation's
   *  defaultProps. */
  primaryAnimationProps?: Record<string, unknown>;
  /** v0.23 — same, for the secondary pane. */
  secondaryAnimationProps?: Record<string, unknown>;
  /** v0.23 — same, for the tertiary pane. */
  tertiaryAnimationProps?: Record<string, unknown>;
  /** v0.26 (Phase 1) — visual look variant for the primary pane's
   *  animation. One of "editorial" | "poster" | "mono-card" |
   *  "dark-frame" | "soft-grain", subject to the chosen card's
   *  supportedLooks. Validated by `resolveLookId` — invalid values
   *  fall back to "editorial" with a warning. Undefined = editorial
   *  default (backward-compat with v0.25.x plans). */
  primaryLook?: string;
  /** v0.26 (Phase 1) — same, for the secondary pane. */
  secondaryLook?: string;
  /** v0.26 (Phase 1) — same, for the tertiary pane. */
  tertiaryLook?: string;
  hint?: string;
}

const VALID_COMPOSITIONS = new Set([
  "solo",
  "split_horizontal",
  "split_vertical",
  "split_thirds",
  "pip_top_left",
  "pip_top_right",
  "pip_bottom_left",
  "pip_bottom_right",
  // v0.27.1 — small-text badge variants and lower-third caption strip.
  // The parser accepts these for any piece (v26 or v27); the renderer
  // routes them identically. v26 pieces shouldn't be emitting them
  // (v0.26 planner prompt doesn't mention them) but if a hand-crafted
  // plan or imported piece carries one, it renders correctly.
  "pip_badge_top_left",
  "pip_badge_top_right",
  "pip_badge_bottom_left",
  "pip_badge_bottom_right",
  "lower_third",
  "overlay",
  "sequence",
]);

const VALID_KINDS = new Set([
  "master_video",
  "ai_image",
  "stock_image",
  "ai_video",
  "stock_video",
  "css_animation",
  "none",
]);

interface ParseResult {
  plan: CompositionPlanEntry[];
  warnings: string[];
  /**
   * v0.30 (Phase 3) — AI-suggested caption preset id, extracted from
   * the leading meta-JSON line that v0.30 prompts ask the planner to
   * emit before the scene array. Undefined when:
   *   - the meta line is absent (legacy plans / v26-format pieces)
   *   - the meta line parses but lacks `recommendedCaptionTemplateId`
   * Always one of the 13 known preset ids when defined — unknown ids
   * fall back to "broadcast-tight" with a console.warn inside the
   * helper (see extractRecommendedCaptionTemplateId).
   */
  recommendedCaptionTemplateId?: string;
  /**
   * v0.31.0p — AI-suggested cookbook reel template, extracted from
   * the SAME meta-JSON object as recommendedCaptionTemplateId.
   * Always one of the 5 canonical ReelTemplateName values when
   * defined; unknown / typo / non-string values drop silently to
   * undefined (no warning, no fallback — see
   * extractRecommendedReelTemplate for the rationale).
   *
   * Undefined on legacy plans (no meta line), on v26-format pieces
   * whose prompts don't ask for it, and on any plan whose planner
   * omitted the field. The IdeationStep banner gates on its
   * presence; undefined means no recommendation surfaces.
   */
  recommendedReelTemplate?: ReelTemplateName;
}

// ── v0.30 (Phase 3) — Caption recommendation meta-JSON extractor ───
//
// The Phase-2 wire format is a top-level JSON array between fences;
// Phase 3 adds a piece-level "recommendedCaptionTemplateId" without
// breaking that contract by riding the field on a SEPARATE one-line
// JSON object emitted BEFORE the array, both still inside the
// ===COMPOSITION_PLAN_JSON=== fence. The planner prompt now asks for
// this; backward-compatible with legacy plans (no meta object → no
// recommendation surfaces, AssembleStep doesn't auto-apply).
//
// This helper does NOT mutate the body it receives — it only reads.
// Callers must still slice the body to the [array brackets] for the
// existing scene-plan parse; the meta object lives entirely before
// the first `[` and never overlaps the array slice.
//
// Validation: the planner is an LLM and may hallucinate. An unknown
// preset id falls back to "broadcast-tight" with a console.warn. The
// caller still gets a defined recommendation (or undefined when the
// meta was absent entirely) — never throws.
const KNOWN_CAPTION_PRESET_IDS = new Set<string>([
  "broadcast-tight",
  "cinematic",
  "minimal",
  "letterbox-hero",
  "bold-lower-third",
  "top-hook",
  "hormozi-bold",
  "center-hero",
  "word-stack",
  "karaoke-pop",
  "sticker-tilt",
  "storyteller-serif",
  "storyteller-brand",
]);

const FALLBACK_CAPTION_PRESET_ID = "broadcast-tight";

function extractRecommendedCaptionTemplateId(body: string): string | undefined {
  // Find the first `{` and the first `[`. If `{` appears before `[`,
  // there's a candidate meta object. Otherwise no meta — return
  // undefined and the caller falls through to the array slice
  // unaffected.
  const firstBrace = body.indexOf("{");
  const firstBracket = body.indexOf("[");
  if (firstBrace < 0) return undefined;
  if (firstBracket >= 0 && firstBracket < firstBrace) return undefined;

  // Find the matching `}` at brace-depth 0. The meta object is
  // single-line and tiny, but braces inside string values could
  // still trip a naive `body.indexOf("}", firstBrace)`. Use a
  // depth-aware scan that respects string-literal escaping.
  let depth = 0;
  let inString = false;
  let escape = false;
  let endBrace = -1;
  for (let i = firstBrace; i < body.length; i++) {
    const ch = body[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        endBrace = i;
        break;
      }
    }
  }
  if (endBrace < 0) return undefined;

  const metaSlice = body.slice(firstBrace, endBrace + 1);
  let parsed: unknown;
  try {
    parsed = JSON.parse(metaSlice);
  } catch {
    // Meta candidate didn't JSON.parse cleanly — silently no meta
    // rather than warning, because non-meta `{...}` blocks could
    // legitimately precede the array on legacy plans (none
    // currently emit any, but defensive).
    return undefined;
  }
  if (!parsed || typeof parsed !== "object") return undefined;
  const idRaw = (parsed as Record<string, unknown>)
    .recommendedCaptionTemplateId;
  if (typeof idRaw !== "string" || idRaw.length === 0) return undefined;

  if (!KNOWN_CAPTION_PRESET_IDS.has(idRaw)) {
    // eslint-disable-next-line no-console
    console.warn(
      `[compositionPlanParser] unknown recommendedCaptionTemplateId "${idRaw}" — falling back to "${FALLBACK_CAPTION_PRESET_ID}"`,
    );
    return FALLBACK_CAPTION_PRESET_ID;
  }
  return idRaw;
}

// ── v0.31.0p — Reel-template recommendation meta-JSON extractor ────
//
// Mirrors extractRecommendedCaptionTemplateId above. The planner is
// asked to emit a top-level `recommendedReelTemplate` field on the
// same meta-JSON object that already carries
// `recommendedCaptionTemplateId` (v0.30 Phase 3 contract). Reading
// both off one object keeps the wire format compact and the
// extractors orthogonal — they share no state, just the same body
// slice. Either may be absent; neither blocks the other.
//
// Validation: planner output is unreliable. The strict
// normalizeReelTemplateName (lowercase + underscore + literal-union
// check) drops typos, hallucinations, and non-strings. The caller
// gets either one of the 5 canonical ReelTemplateName values or
// undefined — the field on the parsed result is optional, so
// undefined just means "no recommendation surfaces."
//
// Unlike the caption extractor's fallback-on-unknown behaviour, the
// reel extractor DROPS unknowns silently (no warning, no fallback).
// Rationale: a wrong caption preset still produces a usable
// recommendation; a wrong reel-template would silently shift the
// suggested storyboard structure, which is a worse failure mode.
// Better to surface no recommendation than the wrong one.
function extractRecommendedReelTemplate(
  body: string,
): ReelTemplateName | undefined {
  // Same meta-object discovery as the caption extractor: find the
  // first `{` before the first `[`. If neither boundary holds,
  // there's no meta to read.
  const firstBrace = body.indexOf("{");
  const firstBracket = body.indexOf("[");
  if (firstBrace < 0) return undefined;
  if (firstBracket >= 0 && firstBracket < firstBrace) return undefined;

  // Depth-aware scan that respects string-literal escaping — same
  // shape as extractRecommendedCaptionTemplateId. Two passes over
  // the body is fine; the meta object is tiny (a few hundred bytes
  // at most) and this code path runs once per planner result.
  let depth = 0;
  let inString = false;
  let escape = false;
  let endBrace = -1;
  for (let i = firstBrace; i < body.length; i++) {
    const ch = body[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        endBrace = i;
        break;
      }
    }
  }
  if (endBrace < 0) return undefined;

  const metaSlice = body.slice(firstBrace, endBrace + 1);
  let parsed: unknown;
  try {
    parsed = JSON.parse(metaSlice);
  } catch {
    // Same silent-drop rationale as the caption extractor: a
    // malformed candidate doesn't break the array parse below;
    // we just surface no recommendation for this run.
    return undefined;
  }
  if (!parsed || typeof parsed !== "object") return undefined;

  // Accept both camelCase and snake_case variants on the meta
  // object — different planner generations have been observed
  // emitting both. Internally we always normalise to camelCase.
  const obj = parsed as Record<string, unknown>;
  const raw = obj.recommendedReelTemplate ?? obj.recommended_reel_template;
  return normalizeReelTemplateName(raw);
}

/**
 * Pull the composition-plan JSON from the AI's raw output.
 *
 * The parser is forgiving:
 *  1. Strips the ===COMPOSITION_PLAN_JSON=== delimiter if present.
 *     Some AIs paste the array directly; both forms work.
 *  2. Strips ```json/``` markdown fences.
 *  3. JSON.parse the result. If it throws, returns an empty plan
 *     plus a warning — caller falls back to the local heuristic.
 *  4. Validates each entry: drops malformed ones with warnings.
 */
export function parseCompositionPlan(rawOutput: unknown): ParseResult {
  const warnings: string[] = [];

  if (typeof rawOutput !== "string" || rawOutput.length === 0) {
    return { plan: [], warnings: ["Empty AI output"] };
  }

  // 1. Find the delimiter; everything after it is the plan body.
  let body = rawOutput;
  const delimIdx = rawOutput.indexOf(PLAN_DELIMITER);
  if (delimIdx >= 0) {
    body = rawOutput.slice(delimIdx + PLAN_DELIMITER.length);
  }

  // 2. Strip markdown fences. AIs commonly wrap with ```json …```.
  body = body
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();

  // v0.30 (Phase 3) — pull the optional caption-recommendation meta
  // object BEFORE slicing to the array brackets. Reads only; the
  // body string is unchanged afterward. The meta-object's `{...}`
  // sits entirely before the array's `[`, so the bracket slice
  // below is unaffected. Legacy v26 plans don't emit this — the
  // call returns undefined and the soft surface in the studio
  // panel stays hidden.
  const recommendedCaptionTemplateId =
    extractRecommendedCaptionTemplateId(body);
  // v0.31.0p — pull the optional reel-template recommendation off
  // the SAME meta-JSON object (different field name, separate
  // extractor, shared body slice). Either or both may be absent;
  // the extractors are orthogonal.
  const recommendedReelTemplate = extractRecommendedReelTemplate(body);

  // 3. Trim to the outermost array brackets if there's surrounding
  //    chatter ("Here's the JSON: [...]. Let me know if…").
  const firstBracket = body.indexOf("[");
  const lastBracket = body.lastIndexOf("]");
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    body = body.slice(firstBracket, lastBracket + 1);
  }

  // 4. JSON.parse with try/catch.
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch (err) {
    warnings.push(
      `Composition-plan JSON parse failed: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    return { plan: [], warnings };
  }

  if (!Array.isArray(parsed)) {
    warnings.push("Composition-plan JSON is not an array");
    return { plan: [], warnings };
  }

  // 5. Validate each entry.
  const plan: CompositionPlanEntry[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const raw = parsed[i];
    if (!raw || typeof raw !== "object") {
      warnings.push(`Entry ${i}: not an object`);
      continue;
    }
    const r = raw as Record<string, unknown>;

    const sceneId = typeof r.sceneId === "string" ? r.sceneId : "";
    if (!sceneId) {
      warnings.push(`Entry ${i}: missing sceneId`);
      continue;
    }

    const composition =
      typeof r.composition === "string" && VALID_COMPOSITIONS.has(r.composition)
        ? r.composition
        : undefined;

    const primaryKind =
      typeof r.primaryKind === "string" && VALID_KINDS.has(r.primaryKind)
        ? r.primaryKind
        : undefined;

    const secondaryKind =
      typeof r.secondaryKind === "string" && VALID_KINDS.has(r.secondaryKind)
        ? r.secondaryKind
        : undefined;

    const tertiaryKind =
      typeof r.tertiaryKind === "string" && VALID_KINDS.has(r.tertiaryKind)
        ? r.tertiaryKind
        : undefined;

    // v0.23 — animation ids. Permissive: if the AI shipped a
    // *Kind === "css_animation" but the matching *Animation is
    // missing/unknown, default to caption-card-bg with a warning.
    // We don't drop the entry — that would force the caller into
    // its heuristic fallback and lose the AI's composition pick.
    const primaryAnimation = resolveAnimationId(
      r.primaryAnimation,
      primaryKind,
      "primary",
      i,
      warnings,
    );
    const secondaryAnimation = resolveAnimationId(
      r.secondaryAnimation,
      secondaryKind,
      "secondary",
      i,
      warnings,
    );
    const tertiaryAnimation = resolveAnimationId(
      r.tertiaryAnimation,
      tertiaryKind,
      "tertiary",
      i,
      warnings,
    );

    // v0.23 — animation props. Validation is shape-only: if the AI
    // shipped a non-object (string, array, null), drop it with a
    // warning. We do NOT validate the props' inner shape against
    // each animation's expected schema — the animation's render()
    // function is itself defensive (asItemsArray clamps, esc() on
    // every interpolation, defaultProps fallback). Trying to
    // validate every animation's props here would couple the
    // parser to the library and bloat for marginal value.
    const primaryAnimationProps = resolveAnimationProps(
      r.primaryAnimationProps,
      "primary",
      i,
      warnings,
    );
    const secondaryAnimationProps = resolveAnimationProps(
      r.secondaryAnimationProps,
      "secondary",
      i,
      warnings,
    );
    const tertiaryAnimationProps = resolveAnimationProps(
      r.tertiaryAnimationProps,
      "tertiary",
      i,
      warnings,
    );

    // v0.26 (Phase 1) — *Look fields. Same shape as *Animation: only
    // meaningful when the slot's kind is "css_animation" AND the
    // resolved animation supports the requested look. The resolver
    // checks the per-card supportedLooks map and falls back to
    // "editorial" with a warning when the requested look is unknown
    // or unsupported by this card. Undefined = field omitted (most
    // entries; backward-compat) and resolves to undefined (the
    // renderer/applier then leaves cssAnimationLook unset, which the
    // renderer treats as "use the card's first supported look").
    const primaryLook = resolveLookId(
      r.primaryLook,
      primaryAnimation,
      primaryKind,
      "primary",
      i,
      warnings,
    );
    const secondaryLook = resolveLookId(
      r.secondaryLook,
      secondaryAnimation,
      secondaryKind,
      "secondary",
      i,
      warnings,
    );
    const tertiaryLook = resolveLookId(
      r.tertiaryLook,
      tertiaryAnimation,
      tertiaryKind,
      "tertiary",
      i,
      warnings,
    );

    const hint = typeof r.hint === "string" ? r.hint : undefined;

    plan.push({
      sceneId,
      composition,
      primaryKind,
      secondaryKind,
      tertiaryKind,
      primaryAnimation,
      secondaryAnimation,
      tertiaryAnimation,
      primaryAnimationProps,
      secondaryAnimationProps,
      tertiaryAnimationProps,
      primaryLook,
      secondaryLook,
      tertiaryLook,
      hint,
    });
  }

  if (plan.length === 0 && parsed.length > 0) {
    warnings.push("Every entry in the plan was malformed; falling back");
  }

  return {
    plan,
    warnings,
    recommendedCaptionTemplateId,
    recommendedReelTemplate,
  };
}

// ── v0.23 — animation field helpers ────────────────────────────────

/**
 * Resolve a `*Animation` field on one plan entry.
 *
 * Returns:
 *  - the raw value if it's a known animation id
 *  - DEFAULT_CSS_ANIMATION_ID (with a warning) if *Kind ===
 *    "css_animation" but *Animation is missing or unknown
 *  - undefined if *Kind isn't "css_animation" (the field is
 *    irrelevant for non-animation panes)
 *
 * The caller's `applyCompositionPlan` repeats this defaulting on
 * its own — both layers default the same way. This is by design:
 * the parser produces a complete, ready-to-apply plan even when
 * the AI was sloppy; downstream callers can rely on the field
 * being either valid or undefined-because-irrelevant.
 */
function resolveAnimationId(
  raw: unknown,
  kindForSlot: string | undefined,
  slot: "primary" | "secondary" | "tertiary",
  entryIndex: number,
  warnings: string[],
): string | undefined {
  // The animation field is only meaningful when the slot's kind is
  // "css_animation". If it isn't, return undefined regardless of what
  // the AI shipped — keeps stored data clean, prevents leaking the
  // animation id into a pane that's now an image / video / master.
  if (kindForSlot !== "css_animation") {
    return undefined;
  }

  if (typeof raw === "string" && VALID_CSS_ANIMATION_IDS.has(raw)) {
    return raw;
  }

  if (typeof raw === "string" && raw.length > 0) {
    warnings.push(
      `Entry ${entryIndex}: ${slot}Animation "${raw}" is not a known CSS animation id; defaulting to "${DEFAULT_CSS_ANIMATION_ID}"`,
    );
  } else {
    warnings.push(
      `Entry ${entryIndex}: ${slot}Kind === "css_animation" but ${slot}Animation is missing; defaulting to "${DEFAULT_CSS_ANIMATION_ID}"`,
    );
  }
  return DEFAULT_CSS_ANIMATION_ID;
}

/**
 * Resolve a `*AnimationProps` field. Plain shape check: must be a
 * plain object. Arrays / null / scalars get dropped with a warning.
 */
function resolveAnimationProps(
  raw: unknown,
  slot: "primary" | "secondary" | "tertiary",
  entryIndex: number,
  warnings: string[],
): Record<string, unknown> | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    warnings.push(
      `Entry ${entryIndex}: ${slot}AnimationProps is not a plain object; ignoring`,
    );
    return undefined;
  }
  return raw as Record<string, unknown>;
}

/**
 * v0.26 (Phase 1) — resolve a `*Look` field.
 *
 * The look field is only meaningful when the slot's kind is
 * "css_animation". For any other kind we return undefined regardless
 * of what the AI shipped — same defensive policy as resolveAnimationId
 * (keeps the stored entry clean and prevents the look from leaking
 * into a pane that's now an image / video / master).
 *
 * Validation has three tiers:
 *
 *  1. raw is undefined / null / empty → return undefined (the most
 *     common case: the AI omitted the field. Renderer/applier then
 *     leaves cssAnimationLook unset and the renderer treats that as
 *     "use the card's first supported look", i.e. editorial. This
 *     keeps existing v0.25.x plans byte-identical to v0.26 plans
 *     after re-render.
 *
 *  2. raw is a non-empty string and the chosen card's
 *     supportedLooks list contains it → return raw. Happy path.
 *
 *  3. raw is a non-empty string and either:
 *       - the chosen card doesn't support it (e.g. "soft-grain" on
 *         alert-banner, which only supports editorial+dark-frame), or
 *       - it isn't a known look at all
 *     → return DEFAULT_LOOK_ID and emit a warning. Returning the
 *     explicit default rather than undefined makes the stored entry
 *     self-documenting — readers see "editorial" not the absence of
 *     a value, and the applier writes cssAnimationLook="editorial"
 *     into the VisualSource so a later re-render with a different
 *     animationId can't silently drift.
 *
 * Mirrors resolveAnimationId in shape so the two read alike at the
 * callsite. Unlike resolveAnimationId it does NOT default a missing
 * field to a sentinel — preserving the v0.25.x byte-identical
 * behaviour was the main reason for the new field's presence.
 */
function resolveLookId(
  raw: unknown,
  animId: string | undefined,
  kindForSlot: string | undefined,
  slot: "primary" | "secondary" | "tertiary",
  entryIndex: number,
  warnings: string[],
): string | undefined {
  // Look is only meaningful for css_animation slots.
  if (kindForSlot !== "css_animation") return undefined;

  // Tier 1: omitted/empty → preserve v0.25 behaviour.
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string" || raw.length === 0) return undefined;

  // Look up the card's supportedLooks list. If animId was somehow
  // missing here, the caller already defaulted to DEFAULT_CSS_ANIMATION_ID
  // upstream of this function, so animId should always be present —
  // but guard defensively anyway. (Use || not ?? so empty-string animId
  // falls back to ["editorial"] too.)
  const supported: readonly string[] =
    (animId && SUPPORTED_LOOKS_BY_ANIMATION[animId]) || ["editorial"];

  // Tier 2: happy path.
  if (supported.includes(raw)) return raw;

  // Tier 3: unsupported look — warn and fall back.
  warnings.push(
    `Entry ${entryIndex}: ${slot}Look "${raw}" is not supported by ${slot}Animation "${animId ?? "(unknown)"}" (supports: ${supported.join(", ")}); defaulting to "${DEFAULT_LOOK_ID}"`,
  );
  return DEFAULT_LOOK_ID;
}

// ════════════════════════════════════════════════════════════════
// v0.27.7 — Composition diversity validator
// ════════════════════════════════════════════════════════════════
//
// The Stage 1 AI is editorially uneven: technically-valid plans
// frequently over-use one composition family (in production we've
// seen 46% pip_badge_* across 26 scenes) and produce reels that
// feel rhythmically flat. The output parses, renders, exports —
// but viewer retention drops because every scene reads the same
// way. This validator surfaces three diversity issues so the
// orchestrator can run a one-shot revision pass with the
// violations fed back into the prompt:
//
//   1. Family overuse — no composition family covers more than
//      MAX_FAMILY_SHARE of total scenes.
//      Families:
//         "solo"                              — clean talking head
//         "split_*"     (horizontal/vertical/thirds)
//         "pip_*"       (the 4 corner PIPs — large picture-in-picture)
//         "pip_badge_*" (the 4 corner badges — small text callout)
//         "overlay"
//         "sequence"
//         "lower_third"
//      Rationale: split_* is one family because all three splits
//      read as "two competing tiles"; pip_* and pip_badge_* are
//      separate because they're visually distinct (40% picture vs
//      ~22% text badge). Solo is its own family — it's the
//      baseline and isn't penalized by overuse since it's the
//      most varied internally (just shows the master video).
//
//   2. Consecutive-run cap — no composition family runs for more
//      than MAX_CONSECUTIVE_FAMILY consecutive scenes. Caught
//      separately from family-overuse because a run of 3 in 26
//      doesn't trip the share gate but still feels monotonous
//      back-to-back.
//
//   3. Last-scene-CTA requirement — the closing scene must be
//      either solo + css_animation (the canonical CTA shape) or
//      lower_third + css_animation (the v0.27.1 replacement
//      shape). If the AI returns a face-beat last-scene the
//      reel ends without a graphic call to action; the validator
//      forces the orchestrator to override it.
//
// Solo is exempt from family overuse — it has no upper limit. It's
// the universal baseline; "too many solo scenes" reads as restraint,
// not monotony.

/**
 * v0.27.7 — Maximum share of total scenes any single composition
 * family (other than solo) can occupy. 0.35 = 35%. In a 26-scene
 * reel, max 9 scenes per family. Picked empirically from analyzing
 * Stage 1 outputs:
 *   - 0.50 (50%) — too lax, caught nothing
 *   - 0.35 (35%) — caught the 12-of-26 pip_badge case but allowed
 *                  reasonable variation
 *   - 0.25 (25%) — over-corrected, started flagging plans that were
 *                  fine
 */
const MAX_FAMILY_SHARE = 0.35;

/**
 * v0.27.7 — Maximum consecutive scenes in the same composition
 * family. Two adjacent same-family scenes is fine (the AI often
 * splits a single beat across a sentence break); three in a row
 * is the threshold where viewers consciously notice the
 * repetition.
 */
const MAX_CONSECUTIVE_FAMILY = 2;

/**
 * v0.27.8 — Floor for non-master_video primary scenes per reel.
 * Returns the minimum count for a given total. Scales: a 26-scene
 * reel needs at least 4 non-master scenes; an 8-scene reel needs
 * at least 1; a 4-scene reel doesn't trip (the floor is 0).
 *
 * Tuned empirically — analyzing the production reel (26 scenes,
 * 0 non-master primaries) and a handful of others. The 1-in-7
 * ratio is on the lighter side of common reel pacing (good Reels
 * often have 1-in-4 b-roll), but tightening further over-corrects
 * shorter reels where the creator's face genuinely IS the visual
 * for most of the runtime.
 *
 * Reels under 6 scenes are exempt (short-form, often pure direct-
 * address). The floor only kicks in at 6+ scenes.
 */
export function nonMasterFloor(totalScenes: number): number {
  if (totalScenes < 6) return 0;
  return Math.ceil(totalScenes / 7);
}

/**
 * v0.27.8 — The b-roll kinds. A reel must contain at least one
 * scene whose primary is one of these — distinct from the
 * non-master count, which would let a reel pass with only
 * css_animation primaries (no actual visual b-roll). css_animation
 * is editorially valuable but isn't b-roll; it's a typographic
 * card.
 */
const BROLL_KINDS = new Set([
  "ai_image",
  "stock_image",
  "ai_video",
  "stock_video",
]);

/**
 * v0.27.7 — Composition family classifier. Returns a short string
 * identifier; same-family compositions return the same string.
 * Compositions outside the recognized set return their literal
 * id (so the validator stays defensive if a future composition
 * is added).
 */
export function compositionFamily(composition: string): string {
  if (composition === "solo") return "solo";
  if (composition.startsWith("split_")) return "split";
  if (composition.startsWith("pip_badge_")) return "pip_badge";
  if (composition.startsWith("pip_")) return "pip";
  return composition;
}

export interface DiversityViolation {
  /** machine-readable code so consumers can branch on type. */
  code:
    | "family_overuse"
    | "consecutive_run"
    | "missing_cta"
    | "wrong_cta_kind"
    // v0.27.8 — visual-kind diversity. Two new codes:
    //   "kind_monoculture" — fewer than the floor of non-master_video
    //     primary scenes for the reel length. Catches the failure
    //     mode where every scene is master_video + (css or face),
    //     producing a reel with zero b-roll variety.
    //   "missing_broll_kind" — none of the b-roll image/video kinds
    //     appear as primary anywhere in the reel. Distinct from
    //     monoculture: a reel could pass the floor with only
    //     css_animation primaries (no actual b-roll), which is also
    //     editorially flat — different flat, but flat.
    | "kind_monoculture"
    | "missing_broll_kind";
  /** human-readable, included in revision-pass prompt verbatim. */
  message: string;
  /** scene indices (1-based, matches what the AI sees) implicated. */
  sceneIndices: number[];
}

export interface DiversityReport {
  violations: DiversityViolation[];
  /** family → scene count, for telemetry / debug. */
  familyCounts: Record<string, number>;
  /** plan length, denominator for share calculations. */
  totalScenes: number;
  /**
   * v0.27.8 — primary visual-kind → scene count. Telemetry input
   * for the kind-monoculture check. Keys are VisualSourceKind
   * strings ("master_video", "ai_image", etc).
   */
  kindCounts: Record<string, number>;
  /**
   * v0.27.8 — count of scenes whose primary visual is NOT
   * master_video. Used by the kind-monoculture check; also useful
   * for telemetry ("how many reels are master-video-only?").
   */
  nonMasterCount: number;
}

/**
 * v0.27.7 — Validate a parsed CompositionPlanEntry[] against the
 * diversity rules. Pure: inspects the plan, returns a report. The
 * caller decides what to do (run a revision pass, overlay a
 * deterministic last-scene CTA, surface warnings, ship anyway).
 *
 * Empty plan returns an empty report — caller's responsibility to
 * not call validate on an empty plan in the first place. Plans
 * with a single scene are always valid (no consecutive runs
 * possible, no family share above 100% to penalize).
 */
export function validateCompositionDiversity(
  plan: CompositionPlanEntry[],
): DiversityReport {
  const violations: DiversityViolation[] = [];
  const familyCounts: Record<string, number> = {};
  const kindCounts: Record<string, number> = {};
  const totalScenes = plan.length;

  if (totalScenes === 0) {
    return {
      violations,
      familyCounts,
      totalScenes,
      kindCounts,
      nonMasterCount: 0,
    };
  }

  // 1. Tally family usage AND primary kind usage. Single pass over
  //    the plan since both tallies have the same shape.
  let nonMasterCount = 0;
  for (const entry of plan) {
    // CompositionPlanEntry types `composition` as optional because
    // the parser is permissive about malformed AI output, but
    // `parseCompositionPlan`'s validator drops entries missing
    // composition before this function ever sees them. Defensive
    // coalesce to "" anyway — `compositionFamily` returns "" on
    // empty input, which never matches any family threshold.
    const fam = compositionFamily(entry.composition ?? "");
    familyCounts[fam] = (familyCounts[fam] ?? 0) + 1;
    // v0.27.8 — primary kind tally for the kind-diversity checks.
    // Defensive: missing primaryKind tallies under "" (never
    // matches any rule). The parser drops entries missing
    // primaryKind too, so this is belt-and-braces.
    const kind = entry.primaryKind ?? "";
    kindCounts[kind] = (kindCounts[kind] ?? 0) + 1;
    if (kind && kind !== "master_video" && kind !== "none") {
      nonMasterCount += 1;
    }
  }

  // 2. Family overuse check (excludes solo — solo has no cap).
  for (const [fam, count] of Object.entries(familyCounts)) {
    if (fam === "solo") continue;
    const share = count / totalScenes;
    if (share > MAX_FAMILY_SHARE) {
      // Find the implicated scene indices for the AI to act on.
      const indices: number[] = [];
      plan.forEach((entry, i) => {
        if (compositionFamily(entry.composition ?? "") === fam) {
          indices.push(i + 1);
        }
      });
      const sharePct = Math.round(share * 100);
      const maxPct = Math.round(MAX_FAMILY_SHARE * 100);
      violations.push({
        code: "family_overuse",
        message: `${fam} composition family is used in ${count} of ${totalScenes} scenes (${sharePct}%). Cap is ${maxPct}%. Redistribute scenes ${indices.join(", ")} to varied compositions: prefer "solo" for transitional / explanation beats, and consider "css_animation" primary cards (data-reveal / comparison-chips / enumeration) when adjacent scenes share a stat or list theme — one full-screen card often beats two corner badges.`,
        sceneIndices: indices,
      });
    }
  }

  // 3. Consecutive-run check. Walk the plan, track current run.
  let runFamily = "";
  let runStart = 0;
  let runLength = 0;
  const flagRun = (endIdx: number) => {
    if (runLength > MAX_CONSECUTIVE_FAMILY && runFamily !== "solo") {
      const indices: number[] = [];
      for (let i = runStart; i <= endIdx; i++) indices.push(i + 1);
      violations.push({
        code: "consecutive_run",
        message: `Scenes ${indices.join(", ")} are all "${runFamily}" composition family in a row (${runLength} consecutive). Cap is ${MAX_CONSECUTIVE_FAMILY}. Break the run by changing at least one of these scenes to a different composition family.`,
        sceneIndices: indices,
      });
    }
  };
  for (let i = 0; i < plan.length; i++) {
    const fam = compositionFamily(plan[i].composition ?? "");
    if (fam === runFamily) {
      runLength += 1;
    } else {
      // Run ended on the previous scene; flag if it was too long.
      flagRun(i - 1);
      runFamily = fam;
      runStart = i;
      runLength = 1;
    }
  }
  // Don't forget the trailing run.
  flagRun(plan.length - 1);

  // 4. Last-scene CTA. Reels need a graphic close — face-beat
  //    closures lose the follow / save / link prompt. The two
  //    valid CTA shapes are:
  //
  //      a. solo + css_animation (the v0.26 / v0.27.0 canonical
  //         CTA — full-screen card with React caption overlay).
  //      b. lower_third + css_animation in secondary (the v0.27.1
  //         replacement — talking head + bottom strip CTA).
  //
  //    Anything else gets flagged. The orchestrator can either
  //    feed this back to the AI for revision, or post-process
  //    the plan to overlay a deterministic CTA on the last entry.
  const last = plan[plan.length - 1];
  const lastFam = compositionFamily(last.composition ?? "");
  if (lastFam === "solo") {
    if (last.primaryKind !== "css_animation") {
      violations.push({
        code: "missing_cta",
        message: `Last scene (${last.sceneId}) is solo + ${last.primaryKind}. Reels close best with a graphic CTA — change to solo + css_animation with a stamp-reveal "FOLLOW" / "SAVE" / similar single-word CTA, or use the lower_third composition with a css_animation in the secondary pane.`,
        sceneIndices: [plan.length],
      });
    }
  } else if (last.composition === "lower_third") {
    if (last.secondaryKind !== "css_animation") {
      violations.push({
        code: "wrong_cta_kind",
        message: `Last scene (${last.sceneId}) is lower_third but secondary is ${last.secondaryKind ?? "missing"} — for a closing CTA the secondary pane should be css_animation (stamp-reveal). The bottom strip is what the viewer reads as the call to action.`,
        sceneIndices: [plan.length],
      });
    }
  } else {
    violations.push({
      code: "missing_cta",
      message: `Last scene (${last.sceneId}) is ${last.composition} — neither solo nor lower_third. Reels need a clear graphic close; change the final scene to solo + css_animation (stamp-reveal "FOLLOW") or lower_third + css_animation in secondary.`,
      sceneIndices: [plan.length],
    });
  }

  // 5. Visual-kind diversity (v0.27.8). Two checks on the primary
  //    kind distribution:
  //
  //    (a) kind_monoculture — a reel needs a floor of non-master
  //        primary scenes that scales with length. Without this,
  //        the planner happily produces 26-scene reels of
  //        master_video + (a few css_animation cards). Composition
  //        rhythm passes, kind rhythm doesn't — the reel still
  //        looks the same all the way through.
  //
  //    (b) missing_broll_kind — at least one scene must use one of
  //        the b-roll image/video kinds (ai_image / stock_image /
  //        ai_video / stock_video) as primary. css_animation
  //        primaries don't count: editorially valuable but not
  //        b-roll. A reel can pass (a) with only css_animation
  //        primaries; (b) catches that case separately.
  //
  // Both checks attach the implicated scene indices to the
  // violation so the revision-pass prompt can say "convert scenes
  // X, Y, Z to ai_image / stock_video / ai_video" with concrete
  // targets. The implicated indices are the all-master scenes
  // (since those are the ones the AI most likely should change).
  const floor = nonMasterFloor(totalScenes);
  if (floor > 0 && nonMasterCount < floor) {
    const masterIndices: number[] = [];
    plan.forEach((entry, i) => {
      if ((entry.primaryKind ?? "master_video") === "master_video") {
        masterIndices.push(i + 1);
      }
    });
    violations.push({
      code: "kind_monoculture",
      message: `${nonMasterCount} of ${totalScenes} scenes use a non-master_video primary visual; floor for this reel length is ${floor}. The reel reads as monotonous when every scene is the same talking-head shot. Convert ${floor - nonMasterCount}+ of scenes ${masterIndices.slice(0, 8).join(", ")}${masterIndices.length > 8 ? "…" : ""} to a different primary kind: ai_image (charts, products, places, historical photos), ai_video / stock_video (b-roll: process shots, scenery, demonstrations), css_animation (data-reveal / comparison-chips / enumeration cards) — pick whichever fits the scene's voice line best.`,
      sceneIndices: masterIndices,
    });
  }

  let hasBroll = false;
  for (const k of Object.keys(kindCounts)) {
    if (BROLL_KINDS.has(k)) {
      hasBroll = true;
      break;
    }
  }
  if (totalScenes >= 6 && !hasBroll) {
    // Only flag for reels of meaningful length — a 4-scene reel
    // can be all-master without feeling flat.
    const masterIndices: number[] = [];
    plan.forEach((entry, i) => {
      if ((entry.primaryKind ?? "master_video") === "master_video") {
        masterIndices.push(i + 1);
      }
    });
    violations.push({
      code: "missing_broll_kind",
      message: `No scene uses ai_image, stock_image, ai_video, or stock_video as its primary visual. Even one b-roll scene transforms the reel's pacing. Pick a scene that references something concrete (a stat, a place, a product, an event, a person) and change its primaryKind to ai_image / stock_image / ai_video / stock_video. Strong candidates: scenes ${masterIndices.slice(0, 6).join(", ")}${masterIndices.length > 6 ? "…" : ""}.`,
      sceneIndices: masterIndices,
    });
  }

  return {
    violations,
    familyCounts,
    totalScenes,
    kindCounts,
    nonMasterCount,
  };
}

/**
 * v0.27.7 — Render diversity violations as a prompt addendum the
 * orchestrator can feed back to the Stage 1 AI for one revision
 * pass. Output is plain text intended to be appended to the
 * original Stage 1 prompt under a clearly-labeled "REVISION"
 * heading.
 *
 * Returns null if there are no violations (caller should not run
 * a revision pass — the original plan is editorially fine).
 *
 * Keeps the original plan visible to the AI so it can edit
 * surgically rather than starting from scratch — far better
 * compliance than "redo everything."
 */
export function buildDiversityRevisionPrompt(
  report: DiversityReport,
  originalPlan: CompositionPlanEntry[],
): string | null {
  if (report.violations.length === 0) return null;
  const lines: string[] = [];
  lines.push("");
  lines.push("# REVISION REQUIRED");
  lines.push("");
  lines.push(
    "Your previous plan violated editorial diversity rules. Fix ONLY the issues below — keep all other entries as-is. Return the FULL revised plan (every scene), not just the changed ones.",
  );
  lines.push("");
  lines.push("## Issues");
  lines.push("");
  for (const v of report.violations) {
    lines.push(`- [${v.code}] ${v.message}`);
  }
  lines.push("");
  lines.push("## Your previous plan (for reference — edit, don't redo)");
  lines.push("");
  lines.push("```json");
  lines.push(JSON.stringify(originalPlan, null, 2));
  lines.push("```");
  lines.push("");
  lines.push(
    "Return the corrected plan between the same ===COMPOSITION_PLAN_JSON=== fences.",
  );
  lines.push("");
  return lines.join("\n");
}

// ── v0.29.0q — v28/v29 diversity validation ──────────────────────
//
// The v0.27.7 validateCompositionDiversity above operates on
// CompositionPlanEntry[] (the v26 wire shape: composition +
// primaryKind). v27/v28/v29 pieces use V27PlanEntry[] (template +
// templateInputs) and the parsed expansion has a different shape, so
// the v26 validator can't see asset-template usage even if it ran.
// Worse: the asset-template KIND itself never reaches the v26
// validator, because the v26 validator counts primaryKind from the
// AI's wire format, and v27+ doesn't emit primaryKind at all.
//
// validateV28PlanDiversity below operates on V27PlanEntry[] (the
// pre-expansion AI wire format) so we can read entry.template
// directly and count asset-emitting picks. The check mirrors the
// v0.27.8 nonMaster floor: a 6+ scene reel must include at least
// `nonMasterFloor(totalScenes)` asset-emitting templates (1 for 6-7
// scenes, 2 for 8-14, etc.). When violated, the revision prompt
// addendum surfaces the violation and the original plan, asking the
// AI to swap N specific scenes to asset-emitting templates.
//
// Why a floor at 1 (instead of "encourage but don't enforce"): a
// reel where literally zero scenes use ai_image / stock_image /
// ai_video / stock_video is the user-reported v0.29.0p bug: Stage 2
// has nothing to plan for, the asset-prompt UI is empty everywhere,
// the visualBriefs in the script that the script editor explicitly
// wrote ("Macro shot of necklace", "Phone screen showing app") are
// silently ignored by the planner. A hard floor stops that.

export interface V28PlanDiversityViolation {
  code: "asset_floor";
  /** 1-sentence prose, suitable for surfacing back to the AI in the
   *  revision addendum. Format mirrors v0.27.7 violation messages. */
  message: string;
  /** Indices of scenes (0-based, in plan order) currently using
   *  non-asset templates. The revision prompt asks the AI to flip a
   *  subset of these to asset-emitting templates. */
  candidateIndices: number[];
}

export interface V28PlanDiversityReport {
  violations: V28PlanDiversityViolation[];
  /** Tally for telemetry / dev debugging. */
  totalScenes: number;
  /** Count of plan entries whose template is in ASSET_TEMPLATES. */
  assetTemplateCount: number;
}

/**
 * v0.29.0q — Validate a v28/v29 composition plan against the asset-
 * template diversity floor. Pure: inspects the plan, returns a
 * report. Caller (PipelineRunner) decides whether to run a revision
 * pass or ship as-is.
 *
 * The floor uses `nonMasterFloor` (defined for the v0.27.8 v26 path)
 * because the editorial rationale is the same: a reel that carries
 * zero asset-bearing panes reads as visually monotonous regardless of
 * how varied the templates are. ceil(totalScenes / 7) → 1 asset for
 * 6-7 scenes, 2 for 8-14, 3 for 15-21, 4 for 22+.
 *
 * Empty plan returns an empty report. Plans below the floor's
 * applicability threshold (totalScenes < 6, where the floor is 0)
 * also report no violations.
 *
 * @param plan      The pre-expansion V27PlanEntry[] from the AI.
 * @returns         Report with violations + telemetry counts.
 */
export function validateV28PlanDiversity(
  plan: V27PlanEntry[],
): V28PlanDiversityReport {
  const violations: V28PlanDiversityViolation[] = [];
  const totalScenes = plan.length;

  if (totalScenes === 0) {
    return { violations, totalScenes, assetTemplateCount: 0 };
  }

  // Tally asset-template usage and collect the indices of every
  // entry that's NOT using an asset template (candidates for
  // conversion in the revision pass).
  let assetTemplateCount = 0;
  const candidateIndices: number[] = [];
  for (let i = 0; i < plan.length; i++) {
    const entry = plan[i];
    const tmpl = entry?.template;
    if (typeof tmpl === "string" && isAssetTemplate(tmpl)) {
      assetTemplateCount += 1;
    } else {
      candidateIndices.push(i);
    }
  }

  const floor = nonMasterFloor(totalScenes);
  if (floor > 0 && assetTemplateCount < floor) {
    const missing = floor - assetTemplateCount;
    const candidatePreview = candidateIndices
      .slice(0, 8)
      .map((i) => `#${i + 1}`)
      .join(", ");
    const more = candidateIndices.length > 8 ? "…" : "";
    violations.push({
      code: "asset_floor",
      message: `${assetTemplateCount} of ${totalScenes} scenes use an asset-emitting template (bg_ai_image, bg_stock_image, bg_ai_video, bg_stock_video, split_speaker_assetimage, pip_master_assetimage); the floor for this reel length is ${floor}. The reel ships with no AI / stock images or videos to upload, so the asset-prompt step has nothing to plan and the editorial rhythm flatlines. Convert ${missing}+ of scenes ${candidatePreview}${more} to one of the asset-emitting templates — pick a template whose visual matches the scene's visualBrief (e.g. a "macro shot of a gold necklace" line is bg_ai_image, a "phone screen showing app" line is split_speaker_assetimage with the speaker on left).`,
      candidateIndices,
    });
  }

  return { violations, totalScenes, assetTemplateCount };
}

/**
 * v0.29.0q — Render a v28-plan-diversity violation as a prompt
 * addendum suitable for one Stage-1 revision turn. Returns null if
 * the report has no violations (caller skips the revision call).
 *
 * Mirrors `buildDiversityRevisionPrompt` (the v26 version) in shape
 * and tone: surfaces the violations, includes the original plan,
 * asks for the FULL revised plan (not a delta) — same compliance
 * pattern that worked for the v0.27.7 family validator.
 */
export function buildV28DiversityRevisionPrompt(
  report: V28PlanDiversityReport,
  originalPlan: V27PlanEntry[],
): string | null {
  if (report.violations.length === 0) return null;
  const lines: string[] = [];
  lines.push("");
  lines.push("# REVISION REQUIRED");
  lines.push("");
  lines.push(
    "Your previous plan violated the asset-template diversity rule. Fix ONLY the issues below — keep all other entries as-is. Return the FULL revised plan (every scene), not just the changed ones.",
  );
  lines.push("");
  lines.push("## Issues");
  lines.push("");
  for (const v of report.violations) {
    lines.push(`- [${v.code}] ${v.message}`);
  }
  lines.push("");
  lines.push(
    "## Asset-emitting templates available (pick whichever fits each scene's voice / visualBrief)",
  );
  lines.push("");
  lines.push(
    '- `bg_ai_image` — full-bleed AI image (chart, product, infographic). inputs: `assetHint` (1-2 sentences, ≤200 chars).',
  );
  lines.push(
    '- `bg_stock_image` — full-bleed stock photo (real place, real person, news). inputs: `searchHint` (5-12 keywords, ≤100 chars).',
  );
  lines.push(
    '- `bg_ai_video` — full-bleed AI b-roll. inputs: `assetHint`. Use sparingly (Sora / Veo are expensive).',
  );
  lines.push(
    '- `bg_stock_video` — full-bleed stock video (real footage). inputs: `searchHint`.',
  );
  lines.push(
    '- `split_speaker_assetimage` — speaker (master) left, AI image right. inputs: `assetHint`. Use when the line is "let me show you this thing".',
  );
  lines.push(
    '- `pip_master_assetimage` — speaker fills frame + AI image in top-right corner. inputs: `assetHint`. Use when the asset is a quick reference.',
  );
  lines.push("");
  lines.push("## Your previous plan (for reference — edit, don't redo)");
  lines.push("");
  lines.push("```json");
  lines.push(JSON.stringify(originalPlan, null, 2));
  lines.push("```");
  lines.push("");
  lines.push(
    "Return the corrected plan between the same ===COMPOSITION_PLAN_JSON=== fences.",
  );
  lines.push("");
  return lines.join("\n");
}

// ════════════════════════════════════════════════════════════════
// v0.27.6b — Template-first plan parsing
// ════════════════════════════════════════════════════════════════
//
// Decision 1 = B (planner-only preset). v27 pieces have the AI emit
// `{template, templateInputs, rationale}` per scene; the parser
// expands each template via SCENE_TEMPLATES[name].expandToScene to
// the standard partial Scene shape (composition + primary +
// secondary + mood + captionPosition) BEFORE the plan persists.
// Downstream code (the store action `applyV27CompositionPlan` and
// the renderer) sees the expanded shape — no template name leaves
// this module.
//
// The shapes:
//
//   V27PlanEntry         — wire format the AI emits
//   V27ParsedPlanEntry   — expanded shape after this module runs
//
// The two parsers (`parseCompositionPlan` for v26, `parseV27Plan`
// for v27) are separate exports with different return types. The
// caller (PipelineRunner) branches on `piece.rendererFormatVersion`
// and calls the right one. We do NOT collapse them into a
// discriminated-union return because the downstream store actions
// also branch — keeping the parser cleanly forked makes that
// branching obvious at the call site.

import {
  SCENE_TEMPLATES,
  type SceneTemplateName,
  type TemplateInputs,
  type ExpandedSceneFields,
} from "./sceneTemplates.js";

// v0.31.0p — Reel-template recommendation normaliser. The parser
// extracts `recommendedReelTemplate` from the same meta-JSON object
// that already carries `recommendedCaptionTemplateId` (since v0.30
// Phase 3) and validates it via this helper. Unknown / hallucinated
// names collapse to undefined; the field on the parsed result stays
// optional so callers gate on its presence.
import {
  normalizeReelTemplateName,
  type ReelTemplateName,
} from "./reelTemplateBlueprints.js";

/** Wire format the AI is asked to emit for a v27 piece. Each scene
 *  is one of these objects in the response array. */
export interface V27PlanEntry {
  sceneId: string;
  template: SceneTemplateName;
  templateInputs?: TemplateInputs;
  /** Optional 1-sentence why-this-template explanation. The
   *  storyboard surfaces this under each scene preview. */
  rationale?: string;
}

/** Output of `parseV27Plan`. The expanded Scene fields plus the
 *  scene id and the optional rationale carried through from the AI.
 *  Downstream store action consumes this shape directly. */
export type V27ParsedPlanEntry = ExpandedSceneFields & {
  sceneId: string;
  /** Carried through to `Scene.planRationale` by the store action. */
  planRationale?: string;
};

export interface V27ParseResult {
  plan: V27ParsedPlanEntry[];
  /** Soft warnings — pacing rule violations, missing optional
   *  fields. Don't reject the plan; surface in dev console. */
  warnings: string[];
  /**
   * v0.30 (Phase 3) — AI-suggested caption preset id, extracted from
   * the leading meta-JSON line. See ParseResult.recommendedCaptionTemplateId
   * (the v26 variant of this field) for the contract — same semantics
   * across the v26 / v27 / v28 / v29 parser paths.
   */
  recommendedCaptionTemplateId?: string;
  /**
   * v0.31.0p — AI-suggested cookbook reel template. See
   * ParseResult.recommendedReelTemplate (the v26 variant) for the
   * contract — same semantics across all parser paths. The
   * IdeationStep banner gates on this field; undefined means no
   * recommendation surfaces.
   */
  recommendedReelTemplate?: ReelTemplateName;
}

// ── v0.28.0c — anchored template registry & helpers ──────────────
//
// Single source of truth for "is this template anchored?"
// Downstream consumers (parser, classifier, storyboard UI) can
// import these instead of duplicating the list. The classifier
// from v0.28.0a/b inlined the list as a regex match — that's
// allowed to stay until v0.29's tidy-up phase, but new code
// should import these.

export const ANCHORED_TEMPLATES: ReadonlySet<SceneTemplateName> = new Set([
  "anchored_statbadge",
  "anchored_infocard",
  "anchored_polaroid",
  "anchored_sticker",
  "anchored_miniphone",
  "anchored_coinstack",
  "anchored_scroll",
  "anchored_stamp",
] as const);

/** True when `name` is one of the 8 v28 anchored overlay templates. */
export function isAnchoredTemplate(name: string): boolean {
  return (ANCHORED_TEMPLATES as ReadonlySet<string>).has(name);
}

// ── v0.29.0q — asset-emitting template registry ──────────────────
//
// The 6 templates added in v0.29.0q that emit ai_image / stock_image
// / ai_video / stock_video panes (either as primary in solo mode, or
// as secondary in split / pip mode). Used by:
//   - validateV28PlanDiversity to enforce a non-zero asset-pane floor
//     on 6+ scene reels (mirrors the v0.27.8 v26 nonMaster floor)
//   - PipelineRunner's revision pass to surface the violation back to
//     the AI for a one-shot re-plan with a corrective addendum
//
// Distinguished from ANCHORED_TEMPLATES because anchored templates
// emit master_video + css_animation panes (no asset slot), while
// these templates emit at least one asset-bearing slot.
export const ASSET_TEMPLATES: ReadonlySet<SceneTemplateName> = new Set([
  "bg_ai_image",
  "bg_stock_image",
  "bg_ai_video",
  "bg_stock_video",
  "split_speaker_assetimage",
  "pip_master_assetimage",
] as const);

/** True when `name` is one of the 6 v0.29.0q asset-emitting templates. */
export function isAssetTemplate(name: string): boolean {
  return (ASSET_TEMPLATES as ReadonlySet<string>).has(name);
}

/**
 * v0.28.0c — clamp a 0-100 percentage value with a fallback. Used
 * for handX / handY parsing. Anything that isn't a finite number
 * in [0, 100] returns the fallback. Result is rounded to integer.
 *
 * Why a separate helper: the same fallback logic runs for handX
 * and handY independently, and the smoke fingerprints each
 * branch (NaN, out-of-range, wrong type, valid float).
 */
function clampPct(val: unknown, fallback: number): number {
  if (typeof val !== "number") return fallback;
  if (!Number.isFinite(val)) return fallback;
  if (val < 0 || val > 100) return fallback;
  return Math.round(val);
}

/**
 * v0.27.6b — required-input rules per template.
 *
 * The contract: each template's `expandToScene` accepts partial
 * inputs and fills defaults, but the AI is asked to provide certain
 * inputs explicitly because the defaults produce an empty hero.
 * Parsing rejects plans where these are missing — better to fail
 * the whole plan and let the caller fall back to auto-derive than
 * silently emit a bunch of empty stamps.
 *
 * `lower_third_caption` has no required inputs (the caption text
 * comes from the script line, not the plan). It's the only
 * template that accepts `{}` as `templateInputs`.
 */
function validateTemplateInputs(
  template: SceneTemplateName,
  inputs: TemplateInputs,
  sceneId: string,
): string | null {
  switch (template) {
    case "hero_statement":
      if (
        typeof inputs.hero !== "string" || inputs.hero.trim().length === 0
      ) {
        return `hero_statement requires inputs.hero (non-empty string) — scene ${sceneId}`;
      }
      return null;

    case "data_reveal":
      if (!Array.isArray(inputs.rows) || inputs.rows.length < 2) {
        return `data_reveal requires inputs.rows (array of at least 2 rows) — scene ${sceneId}`;
      }
      // Each row must have label + amount.
      for (let i = 0; i < inputs.rows.length; i++) {
        const r = inputs.rows[i];
        if (
          !r
          || typeof r.label !== "string"
          || typeof r.amount !== "string"
        ) {
          return `data_reveal row ${i} missing label or amount — scene ${sceneId}`;
        }
      }
      return null;

    case "comparison":
      if (
        !Array.isArray(inputs.pair)
        || inputs.pair.length !== 2
        || typeof inputs.pair[0] !== "string"
        || typeof inputs.pair[1] !== "string"
      ) {
        return `comparison requires inputs.pair (tuple of two strings) — scene ${sceneId}`;
      }
      return null;

    case "lower_third_caption":
      // No required inputs.
      return null;

    case "cinematic_quote":
      if (
        typeof inputs.hero !== "string" || inputs.hero.trim().length === 0
      ) {
        return `cinematic_quote requires inputs.hero (non-empty string) — scene ${sceneId}`;
      }
      return null;

    // v0.28.0a/b — anchored overlay templates. The required inputs
    // are the headline strings (label/num for statbadge, text for
    // sticker, etc.) — the same shape as v27 templates.
    //
    // Anchor coords (handX / handY) are NOT validated here — the
    // outer parser (parseV27Plan) clamps them via clampPct() and
    // strips them from inputs before this function runs. So the
    // contract for these cases is "the AI's content fields are
    // present"; anchor coords are handled separately.
    //
    // Polaroid is the most lenient — caption alone is enough; an
    // image asset on the scene supplies the photo (or the
    // placeholder mode renders if no image).

    case "anchored_statbadge":
      if (
        typeof inputs.label !== "string" || inputs.label.trim().length === 0
      ) {
        return `anchored_statbadge requires inputs.label (non-empty string) — scene ${sceneId}`;
      }
      if (
        typeof inputs.num !== "string" || inputs.num.trim().length === 0
      ) {
        return `anchored_statbadge requires inputs.num (non-empty string) — scene ${sceneId}`;
      }
      return null;

    case "anchored_infocard":
      if (
        typeof inputs.label !== "string" || inputs.label.trim().length === 0
      ) {
        return `anchored_infocard requires inputs.label (non-empty string) — scene ${sceneId}`;
      }
      if (
        typeof inputs.num !== "string" || inputs.num.trim().length === 0
      ) {
        return `anchored_infocard requires inputs.num (non-empty string) — scene ${sceneId}`;
      }
      return null;

    case "anchored_polaroid":
      // Lenient: caption is the only content the AI needs to
      // emit. Image is optional (placeholder mode renders).
      if (
        typeof inputs.caption !== "string"
        || inputs.caption.trim().length === 0
      ) {
        return `anchored_polaroid requires inputs.caption (non-empty string) — scene ${sceneId}`;
      }
      return null;

    case "anchored_sticker":
      if (
        typeof inputs.text !== "string" || inputs.text.trim().length === 0
      ) {
        return `anchored_sticker requires inputs.text (non-empty string) — scene ${sceneId}`;
      }
      return null;

    case "anchored_miniphone":
      if (
        typeof inputs.appLabel !== "string"
        || inputs.appLabel.trim().length === 0
      ) {
        return `anchored_miniphone requires inputs.appLabel (non-empty string) — scene ${sceneId}`;
      }
      if (
        typeof inputs.rate !== "string" || inputs.rate.trim().length === 0
      ) {
        return `anchored_miniphone requires inputs.rate (non-empty string) — scene ${sceneId}`;
      }
      return null;

    case "anchored_coinstack":
      if (
        typeof inputs.label !== "string" || inputs.label.trim().length === 0
      ) {
        return `anchored_coinstack requires inputs.label (non-empty string) — scene ${sceneId}`;
      }
      return null;

    case "anchored_scroll":
      if (
        typeof inputs.title !== "string" || inputs.title.trim().length === 0
      ) {
        return `anchored_scroll requires inputs.title (non-empty string) — scene ${sceneId}`;
      }
      if (
        typeof inputs.body !== "string" || inputs.body.trim().length === 0
      ) {
        return `anchored_scroll requires inputs.body (non-empty string) — scene ${sceneId}`;
      }
      return null;

    case "anchored_stamp":
      if (
        typeof inputs.text !== "string" || inputs.text.trim().length === 0
      ) {
        return `anchored_stamp requires inputs.text (non-empty string) — scene ${sceneId}`;
      }
      return null;

    // v0.29.0c — cookbook patterns. Both accept a hero text under
    // a different field name (num for bigstat, text for stamp), with
    // a permissive cross-fallback (legacy hero field also accepted)
    // so an AI that hasn't fully internalized the new template
    // shapes still produces parseable output. The expandToScene
    // resolves the fallback chain; this validator guards against
    // ALL hero fields being empty.
    case "bigstat_takeover":
      if (
        (typeof inputs.num !== "string" || inputs.num.trim().length === 0) &&
        (typeof inputs.hero !== "string" || inputs.hero.trim().length === 0)
      ) {
        return `bigstat_takeover requires inputs.num (or legacy inputs.hero) as a non-empty string — scene ${sceneId}`;
      }
      return null;

    case "stamp_verdict":
      if (
        (typeof inputs.text !== "string" || inputs.text.trim().length === 0) &&
        (typeof inputs.hero !== "string" || inputs.hero.trim().length === 0)
      ) {
        return `stamp_verdict requires inputs.text (or legacy inputs.hero) as a non-empty string — scene ${sceneId}`;
      }
      return null;

    // v0.29.0q — Asset-emitting templates. assetHint and searchHint
    // are OPTIONAL (a missing hint falls back to the v0.29.0p runtime
    // heuristic in PaneAssetUpload), but when provided they have shape
    // limits to keep prompts pasteable into Midjourney / Pexels and to
    // avoid the AI dumping a 2KB paragraph into a single-pane prompt.
    //
    // Length caps:
    //   - assetHint:  ≤200 chars (Midjourney accepts longer but
    //                 effective prompts are 1-2 sentences; longer
    //                 prompts dilute the subject).
    //   - searchHint: ≤100 chars (Pexels / Unsplash search bars are
    //                 keyword-bounded — a 100-char limit roughly fits
    //                 the recommended 5-12 keywords plus separators).
    //
    // Empty strings are NOT rejected (treated as "no hint" — falls
    // through to the runtime heuristic at render time). Whitespace
    // is trimmed by expandToScene before being seeded onto the pane.

    case "bg_ai_image":
    case "bg_ai_video":
    case "split_speaker_assetimage":
    case "pip_master_assetimage":
    // v0.31.0m — P03 PIP contextual variants. Same wire-format shape
    // as pip_master_assetimage (optional assetHint that seeds the
    // corner pane's imagePrompt). The variant distinction lives at
    // the expandToScene level (pipContext: "news" | "festival" |
    // "lifestyle"), not at the validator level — the three share the
    // same content-field contract here.
    case "pip_master_news":
    case "pip_master_festival":
    case "pip_master_lifestyle":
      if (inputs.assetHint !== undefined) {
        if (typeof inputs.assetHint !== "string") {
          return `${template} inputs.assetHint must be a string — scene ${sceneId}`;
        }
        if (inputs.assetHint.length > 200) {
          return `${template} inputs.assetHint must be ≤200 characters (got ${inputs.assetHint.length}) — scene ${sceneId}`;
        }
      }
      return null;

    case "bg_stock_image":
    case "bg_stock_video":
      if (inputs.searchHint !== undefined) {
        if (typeof inputs.searchHint !== "string") {
          return `${template} inputs.searchHint must be a string — scene ${sceneId}`;
        }
        if (inputs.searchHint.length > 100) {
          return `${template} inputs.searchHint must be ≤100 characters (got ${inputs.searchHint.length}) — scene ${sceneId}`;
        }
      }
      return null;

    // v0.31.x cookbook templates (P02 / P04 / P05 / P06 / P07 / P08 /
    // P09 / P10 / P12). All registered in SCENE_TEMPLATES with lenient
    // expandToScene functions that normalise missing/empty fields to
    // safe defaults (empty strings, undefined slot props) so the card
    // renders blank-but-not-broken when the AI omits content. The
    // validator's job here is to confirm the template name is known
    // (so we don't hit the default "Unknown template" path) and to
    // catch the obvious shape mistake of emitting a non-object where
    // the cookbook spec requires the primary content container. Deep
    // per-field validation is intentionally NOT performed — the
    // expandToScene fns already normalise, and rejecting the plan
    // because an AI gave us an empty `chart.points[]` is worse UX
    // than rendering the card empty and letting the user fix it in
    // the inline editor.
    //
    // Why a shared lenient block instead of per-template strict
    // cases (as anchored_* / bigstat / stamp use): the cookbook
    // templates landed in two waves (v29.0c for bigstat/stamp,
    // v31.0a-o for the rest). The first wave wired strict validation
    // because those two cards have a single mandatory hero field; the
    // rest have nested container shapes (chart.points[], solution.hero,
    // quote.text, etc.) where requiring every nested field would
    // multiply the validator surface by ~5x without catching
    // additional failure modes the lenient expand can't recover from.
    // The shape-of-container check below covers the one failure mode
    // worth rejecting: AI emits `chart: "string"` instead of
    // `chart: { ... }`, which would silently dead-end at the expand.

    case "bottom_panel_math":
    case "bottom_panel_bullets":
      // P02 reads tab/title/rows/bullets at the TOP level (no nested
      // container). Every field is optional in expandToScene — the
      // card renders an empty panel rather than throwing. No
      // structural shape to validate; just accept the name.
      return null;

    case "sidebyside_numbers":
    case "sidebyside_proscons":
      // P04 reads leftPane + rightPane as the primary content
      // containers. Reject only the obvious shape mistake (non-object
      // pane).
      if (
        inputs.leftPane !== undefined
        && (typeof inputs.leftPane !== "object" || inputs.leftPane === null)
      ) {
        return `${template} inputs.leftPane must be an object — scene ${sceneId}`;
      }
      if (
        inputs.rightPane !== undefined
        && (typeof inputs.rightPane !== "object" || inputs.rightPane === null)
      ) {
        return `${template} inputs.rightPane must be an object — scene ${sceneId}`;
      }
      return null;

    case "solution_price":
    case "solution_date":
      // P12 reads solution: { tag, hero, sub }. Reject only the
      // obvious shape mistake (non-object container).
      if (
        inputs.solution !== undefined
        && (typeof inputs.solution !== "object" || inputs.solution === null)
      ) {
        return `${template} inputs.solution must be an object — scene ${sceneId}`;
      }
      return null;

    case "chart_line":
    case "chart_bar":
      // P10 reads chart: { tag, title, sub, points[], leaderIndex }.
      // Reject only the obvious shape mistake (non-object container).
      if (
        inputs.chart !== undefined
        && (typeof inputs.chart !== "object" || inputs.chart === null)
      ) {
        return `${template} inputs.chart must be an object — scene ${sceneId}`;
      }
      return null;

    case "quote_self":
    case "quote_authority":
      // P08 reads quote: { text, attribution, imageUrl }. Reject only
      // the obvious shape mistake (non-object container).
      if (
        inputs.quote !== undefined
        && (typeof inputs.quote !== "object" || inputs.quote === null)
      ) {
        return `${template} inputs.quote must be an object — scene ${sceneId}`;
      }
      return null;

    case "bill_drop":
      // P07 bill reads bill: { title, items[], total, stamp }. Reject
      // only the obvious shape mistake (non-object container).
      if (
        inputs.bill !== undefined
        && (typeof inputs.bill !== "object" || inputs.bill === null)
      ) {
        return `bill_drop inputs.bill must be an object — scene ${sceneId}`;
      }
      return null;

    case "doc_drop":
      // P07 doc reads doc: { headline, paragraph, byline, date }.
      // Reject only the obvious shape mistake (non-object container).
      if (
        inputs.doc !== undefined
        && (typeof inputs.doc !== "object" || inputs.doc === null)
      ) {
        return `doc_drop inputs.doc must be an object — scene ${sceneId}`;
      }
      return null;

    case "zstack_picks":
      // P05 picks reads zstackPicks: { eyebrow, picks[] }. Reject
      // only the obvious shape mistake (non-object container).
      if (
        inputs.zstackPicks !== undefined
        && (typeof inputs.zstackPicks !== "object"
          || inputs.zstackPicks === null)
      ) {
        return `zstack_picks inputs.zstackPicks must be an object — scene ${sceneId}`;
      }
      return null;

    case "zstack_calendar":
      // P05 calendar reads zstackCalendar: { eyebrow, events[] }.
      // Reject only the obvious shape mistake (non-object container).
      if (
        inputs.zstackCalendar !== undefined
        && (typeof inputs.zstackCalendar !== "object"
          || inputs.zstackCalendar === null)
      ) {
        return `zstack_calendar inputs.zstackCalendar must be an object — scene ${sceneId}`;
      }
      return null;

    case "timeline_years":
    case "timeline_process":
      // P09 reads timeline: { tag, title, sub, points[] }. Reject
      // only the obvious shape mistake (non-object container).
      if (
        inputs.timeline !== undefined
        && (typeof inputs.timeline !== "object" || inputs.timeline === null)
      ) {
        return `${template} inputs.timeline must be an object — scene ${sceneId}`;
      }
      return null;

    case "phone_app":
      // P06 app reads phoneApp: { eyebrow, title, rows[], ctaText }.
      // Reject only the obvious shape mistake (non-object container).
      if (
        inputs.phoneApp !== undefined
        && (typeof inputs.phoneApp !== "object" || inputs.phoneApp === null)
      ) {
        return `phone_app inputs.phoneApp must be an object — scene ${sceneId}`;
      }
      return null;

    case "phone_chat":
      // P06 chat reads phoneChat: { contactName, messages[] }. Reject
      // only the obvious shape mistake (non-object container).
      if (
        inputs.phoneChat !== undefined
        && (typeof inputs.phoneChat !== "object" || inputs.phoneChat === null)
      ) {
        return `phone_chat inputs.phoneChat must be an object — scene ${sceneId}`;
      }
      return null;

    default:
      // Exhaustiveness: TS catches at compile time, runtime guard
      // for cosmic-ray cases.
      return `Unknown template "${template}" — scene ${sceneId}`;
  }
}

/**
 * v0.27.6b — Parse a v27 composition plan.
 *
 * Steps:
 *   1. Strip the ===COMPOSITION_PLAN_JSON=== fence and any
 *      surrounding chatter / markdown fences (same logic as the v26
 *      parser; AIs do the same things to v27 output).
 *   2. JSON.parse to an array of V27PlanEntry.
 *   3. For each entry: validate `template` is a known name AND
 *      validate the required inputs for that template are present.
 *      Either failure THROWS — v27 plan errors are hard, not soft,
 *      because a missing hero on a hero_statement scene produces
 *      a blank frame and there's no graceful render fallback.
 *   4. Expand each entry via `SCENE_TEMPLATES[name].expandToScene`.
 *   5. Walk the result for pacing-rule violations: > 70%
 *      lower_third_caption OR last scene neither cinematic_quote
 *      nor lower_third_caption. Soft warnings, not rejections.
 *
 * Returns `{ plan, warnings }`. Throws on any structural failure —
 * the caller should treat a thrown error as "fall back to local
 * heuristic" (the auto-derive classifier) and log the message.
 *
 * @param rawOutput  AI raw response text (with or without fences).
 * @returns the expanded plan ready for `applyV27CompositionPlan`.
 */
export function parseV27Plan(
  rawOutput: unknown,
  formatVersion: "v27" | "v28" | "v29" = "v27",
): V27ParseResult {
  if (typeof rawOutput !== "string" || rawOutput.length === 0) {
    throw new Error("parseV27Plan: empty or non-string AI output");
  }

  // v0.28.0c — flag enabling lenient v28 behaviour: handX/handY
  // validation, anchored-only stripping, unknown-template
  // fallback to hero_statement. v27 callers see strict behaviour
  // (unknown template throws) — that contract is locked by the
  // v0.27.6d smoke. v28 callers opt in to the lenient path.
  //
  // v0.29.0c — v29 callers also opt into the lenient path (v29
  // is a strict superset of v28's wire format and reuses every
  // v28 template), and additionally trigger the statusMood lift
  // block downstream. The renderer-level v29 features (the new
  // bigstat/stamp cards) consume statusMood from the parsed
  // Scene, not from any new wire-format field.
  const isV28 = formatVersion === "v28" || formatVersion === "v29";

  // 1. Strip delimiter and markdown fences (same shape as v26).
  let body = rawOutput;
  const delimIdx = rawOutput.indexOf(PLAN_DELIMITER);
  if (delimIdx >= 0) {
    body = rawOutput.slice(delimIdx + PLAN_DELIMITER.length);
  }
  body = body
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();

  // v0.30 (Phase 3) — extract the optional caption-recommendation
  // meta object that v0.30 prompts ask the planner to emit before
  // the scene array. Read-only — the body string and bracket slice
  // below are unaffected.
  const recommendedCaptionTemplateId =
    extractRecommendedCaptionTemplateId(body);
  // v0.31.0p — pull the optional reel-template recommendation off
  // the same meta-JSON object. See the v26 parser path for the
  // shared rationale.
  const recommendedReelTemplate = extractRecommendedReelTemplate(body);

  const firstBracket = body.indexOf("[");
  const lastBracket = body.lastIndexOf("]");
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    body = body.slice(firstBracket, lastBracket + 1);
  }

  // 2. JSON.parse.
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch (err) {
    throw new Error(
      `parseV27Plan: JSON parse failed — ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!Array.isArray(parsed)) {
    throw new Error("parseV27Plan: top-level JSON is not an array");
  }

  // 3 + 4. Validate and expand.
  const plan: V27ParsedPlanEntry[] = [];
  const templateCounts: Record<string, number> = {};
  const warnings: string[] = [];

  for (let i = 0; i < parsed.length; i++) {
    const entry = parsed[i] as V27PlanEntry;
    if (!entry || typeof entry !== "object") {
      throw new Error(`parseV27Plan: entry ${i} is not an object`);
    }
    if (typeof entry.sceneId !== "string" || entry.sceneId.length === 0) {
      throw new Error(`parseV27Plan: entry ${i} missing sceneId`);
    }

    // v0.28.0c — unknown-template handling. v27: throw (contract).
    // v28: warn + fall back to hero_statement so a single AI
    // hallucination doesn't kill the whole plan. The user sees
    // the fallback in StoryboardStep with the rationale text and
    // can manually re-pick the template.
    let templateName = entry.template as SceneTemplateName;
    let tmpl = SCENE_TEMPLATES[templateName];
    if (!tmpl) {
      if (isV28) {
        warnings.push(
          `entry ${i} (${entry.sceneId}): unknown template "${entry.template}"; falling back to hero_statement`,
        );
        templateName = "hero_statement" as SceneTemplateName;
        tmpl = SCENE_TEMPLATES[templateName];
      } else {
        throw new Error(
          `parseV27Plan: unknown template "${entry.template}" at scene ${entry.sceneId} (entry ${i}). Valid: ${Object.keys(SCENE_TEMPLATES).join(", ")}`,
        );
      }
    }

    // Clone inputs so mutations (handX/handY strip) don't leak
    // back to the AI's raw output object.
    const inputs: TemplateInputs = { ...(entry.templateInputs ?? {}) };

    // v0.28.0c — handX / handY handling (v28 only). Anchor coords
    // live in templateInputs in the AI's wire format; we lift
    // them up to Scene-level fields and strip them from inputs
    // before passing to expandToScene (the template's input shape
    // doesn't include them — they're scene-level fields, not
    // card-render props).
    let anchorHandX: number | undefined;
    let anchorHandY: number | undefined;
    if (isV28) {
      const rawHandX = (inputs as Record<string, unknown>).handX;
      const rawHandY = (inputs as Record<string, unknown>).handY;
      const hadHandX = rawHandX !== undefined;
      const hadHandY = rawHandY !== undefined;

      if (isAnchoredTemplate(templateName)) {
        // Clamp + default. clampPct returns the fallback for
        // missing / out-of-range / wrong-type values, so we get
        // (50, 70) when the AI omits or mangles the coords.
        anchorHandX = clampPct(rawHandX, 50);
        anchorHandY = clampPct(rawHandY, 70);
        // Warn if the AI emitted a value that DIDN'T survive
        // clamping — helps surface bad AI output for prompt
        // tuning. Skip when the AI emitted nothing (defaults
        // are the expected path, not a failure).
        if (hadHandX && anchorHandX !== rawHandX) {
          warnings.push(
            `entry ${i} (${entry.sceneId}): handX value ${JSON.stringify(rawHandX)} clamped/defaulted to ${anchorHandX}`,
          );
        }
        if (hadHandY && anchorHandY !== rawHandY) {
          warnings.push(
            `entry ${i} (${entry.sceneId}): handY value ${JSON.stringify(rawHandY)} clamped/defaulted to ${anchorHandY}`,
          );
        }
      } else {
        // Non-anchored template. The AI shouldn't be emitting
        // anchor coords here — strip silently with a warning so
        // the planner-rationale debug view shows the drift.
        if (hadHandX || hadHandY) {
          warnings.push(
            `entry ${i} (${entry.sceneId}): AI emitted handX/handY for non-anchored template "${templateName}"; ignored`,
          );
        }
      }
      // Strip in either case — anchor coords are never part of
      // the template's expandToScene contract.
      delete (inputs as Record<string, unknown>).handX;
      delete (inputs as Record<string, unknown>).handY;
    }

    // v0.29.0c — statusMood lift (v29 only).
    //
    // Mirrors the handX/handY lift above. The AI emits
    // `templateInputs.statusMood ∈ {"gold", "alert", "success"}`
    // per the v0.29.0b planner enrichment; the parser strips it
    // from inputs and lifts it to Scene-level. Templates'
    // expandToScene contract doesn't include statusMood (no
    // template constructs the css_animation differently based on
    // status), and we don't want it leaking into TemplateInputs
    // and confusing the downstream UI inspectors.
    //
    // Validation is permissive — unknown values warn and drop
    // (rather than reject the plan). The renderer ignores
    // anything that isn't "alert" or "success" anyway, so a bad
    // value is at worst a missed status treatment, not a broken
    // render.
    let statusMood: "gold" | "alert" | "success" | undefined;
    if (formatVersion === "v29") {
      const rawStatusMood = (inputs as Record<string, unknown>).statusMood;
      if (rawStatusMood === undefined || rawStatusMood === null) {
        statusMood = undefined;
      } else if (
        rawStatusMood === "gold" ||
        rawStatusMood === "alert" ||
        rawStatusMood === "success"
      ) {
        statusMood = rawStatusMood;
      } else {
        warnings.push(
          `entry ${i} (${entry.sceneId}): statusMood value ${JSON.stringify(rawStatusMood)} is not one of "gold"|"alert"|"success"; dropped`,
        );
        statusMood = undefined;
      }
      delete (inputs as Record<string, unknown>).statusMood;
    } else if (
      (inputs as Record<string, unknown>).statusMood !== undefined
    ) {
      // v26/v27/v28 piece — AI emitted statusMood but the format
      // doesn't read it. Strip silently (the field doesn't break
      // anything downstream, but it shouldn't survive to the
      // expanded scene).
      warnings.push(
        `entry ${i} (${entry.sceneId}): statusMood emitted on ${formatVersion} piece (v29-only field); ignored`,
      );
      delete (inputs as Record<string, unknown>).statusMood;
    }

    const inputErr = validateTemplateInputs(
      templateName,
      inputs,
      entry.sceneId,
    );
    if (inputErr) {
      throw new Error(`parseV27Plan: ${inputErr}`);
    }

    const expanded = tmpl.expandToScene(inputs);
    const out: V27ParsedPlanEntry = {
      sceneId: entry.sceneId,
      ...expanded,
    };
    // v0.28.0c — anchor coords from the AI win over template
    // defaults. The template's expandToScene supplies its own
    // defaults (50/70 for most, 50/75 for coinstack), but if the
    // AI provided clamped values they take precedence so the
    // user's "AI suggested left palm" intent isn't overwritten
    // by the template default.
    if (isV28 && isAnchoredTemplate(templateName)) {
      out.handX = anchorHandX;
      out.handY = anchorHandY;
    }
    // v0.29.0c — apply lifted statusMood. Only present on v29
    // pieces (the lift block above sets it to undefined for
    // v26/v27/v28). "gold" is preserved as an explicit signal
    // even though the renderer treats it equivalently to undefined
    // — the storyboard UI may want to show "gold" vs unset
    // distinctly when the AI explicitly chose gold context.
    if (statusMood !== undefined) {
      out.statusMood = statusMood;
    }
    if (typeof entry.rationale === "string" && entry.rationale.length > 0) {
      out.planRationale = entry.rationale;
    }
    plan.push(out);

    templateCounts[templateName] = (templateCounts[templateName] ?? 0) + 1;
  }

  // 5. Pacing rule — SOFT warnings, not rejections. The AI can
  //    legitimately ship a 80%-lower-third reel for long-form
  //    storytelling; rejecting valid plans because they break a
  //    heuristic is worse than warning the user.
  const total = plan.length;
  if (total > 0) {
    const ltcRatio = (templateCounts.lower_third_caption ?? 0) / total;
    if (ltcRatio > 0.7) {
      warnings.push(
        `Pacing: ${(ltcRatio * 100).toFixed(0)}% of scenes are lower_third_caption (rule: ≤70%). The AI may be over-relying on the talking head.`,
      );
    }
    // Closing-scene check. The pacing rule says the last scene
    // should usually be cinematic_quote (CTA close); lower_third_
    // caption is also acceptable (face for the closing thought),
    // and hero_statement is acceptable for a single-word CTA close
    // ("FOLLOW"). Anything else is unusual and worth a warning.
    const lastEntry = parsed[total - 1] as V27PlanEntry;
    const lastTemplate = lastEntry.template;
    if (
      lastTemplate !== "cinematic_quote"
      && lastTemplate !== "lower_third_caption"
      && lastTemplate !== "hero_statement"
    ) {
      warnings.push(
        `Pacing: last scene is "${lastTemplate}" — closing scenes typically read better as cinematic_quote (CTA) or lower_third_caption (face). hero_statement is also acceptable for a single-word CTA close.`,
      );
    }
  }

  return {
    plan,
    warnings,
    recommendedCaptionTemplateId,
    recommendedReelTemplate,
  };
}

/**
 * v0.28.0c — explicit alias for v28 piece parsing. Equivalent to
 * `parseV27Plan(raw, "v28")`. Lets callers communicate intent
 * ("this piece is v28") without remembering the second-arg
 * convention. Internally same code path.
 */
export function parseV28Plan(rawOutput: unknown): V27ParseResult {
  return parseV27Plan(rawOutput, "v28");
}
