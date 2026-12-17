// v0.27.6a — Template classifier.
//
// Pure regex classifier. Maps a script line + its position in the
// reel to one of the five SceneTemplateName values plus the inputs
// that template's expandToScene needs. Lives in @reelchain/shared
// so the smoke test can import it without dragging React in.
//
// Heuristic, not NLP. The classifier's job is to give the
// auto-derive a v0.27.6a-shaped storyboard by default. The user
// always overrides per-scene in the editor; v0.27.6b will teach
// the AI planner the same template-first thinking with better
// editorial judgement than these regexes can muster.
//
// Public surface:
//   - classifyTemplate(voice, position) → { template, inputs }
//   - positionFromIndex(index, total)   → "first" | "middle" | "last"
//   - extractKeyPhrase(voice)           → string | undefined
//   - extractPair(voice)                → [string, string] | null
//   - extractDataRows(voice)            → Array<{...}> | null
//   - deriveEyebrow(voice)              → string

import type {
  SceneTemplateName,
  TemplateInputs,
} from "./sceneTemplates.js";

// ─── Position ─────────────────────────────────────────────────────

export type ScenePosition = "first" | "middle" | "last";

export function positionFromIndex(
  index: number,
  totalScenes: number,
): ScenePosition {
  if (index === 0) return "first";
  if (index === totalScenes - 1) return "last";
  return "middle";
}

// ─── Output ───────────────────────────────────────────────────────

export interface ClassifierResult {
  template: SceneTemplateName;
  inputs: TemplateInputs;
}

// ─── Helpers ──────────────────────────────────────────────────────
//
// Each helper returns null / undefined when its heuristic can't
// produce a confident answer; the classifier falls through to the
// next rule (and ultimately to lower_third_caption).

/**
 * v0.27.6a — Pull a 1-3 word severity phrase from the voice.
 *
 * Strategy:
 *   1. If there's an ALL-CAPS Roman word of 3-12 chars in the
 *      voice (creator's deliberate emphasis: "yeh BANNED hai"),
 *      return it.
 *   2. Otherwise locate the severity trigger word in the voice
 *      and return it uppercased.
 *
 * Returns undefined if neither strategy matches — the caller
 * should NOT route to hero_statement-critical in that case.
 *
 * Limit: this only returns single words. The spec asks for "1-3
 * surrounding words" but in practice the trigger word alone
 * stamps better than "guarantee LOSS hi" — the surrounding
 * filler dilutes the impact. Keep it short, capped at one word.
 */
export function extractKeyPhrase(voice?: string): string | undefined {
  if (!voice) return undefined;
  const allCaps = voice.match(/\b([A-Z]{3,12})\b/);
  if (allCaps) return allCaps[1];
  const sev = voice.match(
    /\b(banned|band|illegal|loss|warning|stop|alert|danger|fraud|scam|fake)\b/i,
  );
  if (sev) return sev[1].toUpperCase();
  return undefined;
}

/**
 * v0.27.6a — Try to split a line into two contrastive sides.
 * Recognises:
 *   - "X vs Y" / "X versus Y" / "X v/s Y"
 *   - "X compared to Y"
 *   - "before X / after Y" or "pehle X / ab Y"
 *
 * Returns a [left, right] tuple of short uppercase phrases or
 * null when no clean split is found. Length-capped so the renderer
 * doesn't have to deal with multi-word stamps.
 */
export function extractPair(voice?: string): [string, string] | null {
  if (!voice) return null;

  // v0.27.6c — Each side is a 1-3 word noun phrase. The pre-v0.27.6c
  // pattern used a {1,30}-char cap on the right side which failed
  // on lines like "SGB versus physical gold ka comparison samajhna
  // zaroori hai" — by the time the lazy match reached the "hai"
  // terminator, it had already exceeded 30 chars and the regex
  // bailed entirely. Treating each side as 1-3 words is
  // linguistically honest and naturally caps at "physical gold"
  // (two words) — the trailing context ("ka comparison samajhna
  // zaroori hai") is just dropped, which is the right outcome:
  // it's the prose around the comparison, not part of the contrast.
  const NP = "[A-Za-z][A-Za-z0-9]*(?:\\s+[A-Za-z][A-Za-z0-9]*){0,2}";
  const vsMatch = voice.match(
    new RegExp(`\\b(${NP})\\s+(?:vs\\.?|versus|v\\/s)\\s+(${NP})\\b`, "i"),
  );
  if (vsMatch) return [tighten(vsMatch[1]), tighten(vsMatch[2])];

  const cmpMatch = voice.match(
    new RegExp(`\\b(${NP})\\s+compared to\\s+(${NP})\\b`, "i"),
  );
  if (cmpMatch) return [tighten(cmpMatch[1]), tighten(cmpMatch[2])];

  const beforeAfter = voice.match(
    /\b(?:before|pehle)\b\s+([A-Za-z][A-Za-z0-9 ]{1,20}?)[,.;]\s*(?:after|ab)\b\s+([A-Za-z][A-Za-z0-9 ]{1,20}?)(?=[.,!?]|$)/i,
  );
  if (beforeAfter) {
    return [
      `BEFORE: ${tighten(beforeAfter[1])}`,
      `AFTER: ${tighten(beforeAfter[2])}`,
    ];
  }

  return null;
}

function tighten(s: string): string {
  // v0.27.6c — strip trailing Hindi function words (ka/ki/ke/hai/
  // hota/...) AND English ones (of/the) before uppercasing. The
  // 1-3 word NP pattern in extractPair is greedy enough to grab a
  // trailing possessive marker on a 2-word noun phrase ("physical
  // gold ka comparison" → match captures "physical gold ka"). The
  // post-trim restores the editorial intent: stamps want the noun,
  // not the noun + sandhi connector.
  return s
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\s+(ka|ki|ke|hai|hota|hoti|hain|of|the)$/i, "")
    .slice(0, 24)
    .toUpperCase();
}

/**
 * v0.27.6a — Extract labelled numeric rows from a voice line.
 *
 * Targets phrasing like:
 *   - "3% GST aur 5% spread"
 *   - "₹500 making charges plus 18% GST"
 *
 * Returns rows in spoken order. The first row becomes the hero by
 * default; data_reveal sets heroIndex = 0. Returns null if fewer
 * than 2 rows are found — a single value is hero_statement
 * territory, not data_reveal.
 *
 * The lookahead alternation includes `vs|versus|v/s` and a literal
 * digit so multi-row sentences with comparison tokens parse
 * correctly. Without `\d` the lazy label match swallows everything
 * to end-of-string when no conjunction is present between rows.
 */
export function extractDataRows(
  voice?: string,
): Array<{ label: string; amount: string }> | null {
  if (!voice) return null;

  // v0.27.6c — Reject prose with two adjacent numbers that aren't
  // editorially a list. The pre-v0.27.6c version tripped on lines
  // like "Mahine ka 500 daal do to saal mein 6000 ka gold accumulate
  // hota hai" — two numbers separated only by narrative ("to saal
  // mein"), no list connective. The data_reveal template is for
  // tabular content like "3% GST aur 5% spread aur 18% premium",
  // not for prose. Gate: the voice must contain at least one list
  // connective ("aur", "and", "plus", "+") IMMEDIATELY BEFORE a
  // numeric value, OR a comma directly preceding one. Without the
  // gate the row-extractor's match counts as a list whenever two
  // amounts happen to coexist in a sentence — a false-positive that
  // routes lots of narrative beats to data_reveal.
  //
  // Single regex test on the original voice; cheaper than walking
  // the rows array.
  const HAS_LIST_CONNECTIVE =
    /\b(?:aur|and|plus)\s+(?:₹|\d)|[,+]\s*(?:₹|\d)/i;
  if (!HAS_LIST_CONNECTIVE.test(voice)) return null;

  const ROW =
    /(₹[\d,]+(?:\.\d+)?|\d+(?:\.\d+)?[%×x]?)\s+([A-Za-z][\w\s-]*?)(?=\s*(?:aur|and|plus|vs\.?|versus|v\/s|\+|,|\.|\!|\?|;|\d|$))/gi;

  const rows: Array<{ label: string; amount: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = ROW.exec(voice)) !== null) {
    const amount = m[1].trim();
    const labelRaw = m[2].trim();
    const label = labelRaw
      .replace(/\b(ka|ki|ke|hai|hota|hoti|hain|of|the)\b\s*$/i, "")
      .trim()
      .split(/\s+/)
      .slice(0, 4)
      .join(" ");
    if (label.length > 0) rows.push({ label, amount });
  }

  return rows.length >= 2 ? rows : null;
}

/**
 * v0.27.6a — Pick an eyebrow string for the data_reveal card.
 *
 * Cheap keyword routing: if the voice mentions "GST", "tax",
 * "fees", "charges", or "premium" → "Costs". If it mentions
 * "return", "yield", "interest" → "Returns". Default: "Breakdown".
 *
 * Could be overdone with NLP — kept as a one-liner because the
 * eyebrow is small text, not the message; getting it slightly
 * wrong is better than a vague "Breakdown" only when the voice
 * gives a clear signal.
 */
export function deriveEyebrow(voice?: string): string {
  if (!voice) return "Breakdown";
  const v = voice.toLowerCase();
  if (/\b(return|yield|interest|profit)\b/.test(v)) return "Returns";
  if (/\b(gst|tax|fee|fees|charges|premium|spread)\b/.test(v)) return "Costs";
  return "Breakdown";
}

// ─── v0.28.0a — v28 anchored overlay routing ─────────────────────
//
// Three patterns route v28 pieces to the in-hand overlay templates.
// First match wins. Returns null if no pattern matches — the
// caller (classifyTemplate) then falls through to the v27 rules.
//
// All defaults: `handX: 50`, `handY: 70` per the spec. The
// classifier never tries to derive anchor from voice / video
// content; that's user input only. The user overrides via the
// storyboard preview-click affordance in v0.28.0a or via AI
// suggestions in v0.28.0c.
//
// v0.28.0b — extended to 8 patterns (5 new). Priority order
// matters; first match wins. The new rules ALL gate on specific
// content shapes (image asset, money-flow phrase, trend word, app
// brand, authority keyword) so they only fire when their shape is
// present. Plain-numeric content still falls through to the
// v0.28.0a statbadge as the universal numeric fallback.

const V28_NUMERIC =
  /(₹\s?[\d,]+(?:\.\d+)?(?:\s?%|×|x)?|\$\s?[\d,]+(?:\.\d+)?|Rs\.?\s?[\d,]+(?:\.\d+)?|\d+(?:\.\d+)?\s?%|\d+(?:\.\d+)?\s?×|\d+(?:\.\d+)?\s?x(?!\w)|\d+(?:\.\d+)?\s?(?:g|kg|crore|lakh)\b)/i;

const V28_VERDICT = /^(FAKE|REAL|ASLI|NAKLI|YES|NO|NEW|OLD)$/i;

const V28_CERT = /\b(BIS|hallmark|HUID|certified|approved|gov(?:t)?)\b/i;

// v0.28.0b — money-flow phrases that route a numeric voice to
// coinstack. Tracks recurring / accumulating contexts: "per month",
// "monthly", "₹X saal" (per year in Hindi), "X years", etc. The
// numeric pattern still has to match for coinstack to fire — pure
// "saal" without an amount falls through to other rules.
const V28_MONEY_FLOW =
  /\b(per\s+month|monthly|saal|year|years?|annually|every\s+month|har\s+month|har\s+saal|\d+\s*saal|\d+\s*year)\b/i;

// v0.28.0b — trend words that route a numeric voice to infocard.
// CAGR / growth / return contexts where a chart shape adds editorial
// value beyond the bare number.
const V28_TREND =
  /\b(CAGR|growth|growth-rate|return|returns|increase(?:s|d)?|decrease(?:s|d)?|gain(?:s|ed)?|loss(?:es)?|rose|fell|rise|decline|trend|yield|interest)\b/i;

// v0.28.0b — app / website / broker brand mentions. miniphone
// routes voices that mention these AND have a numeric beat.
// Brand list focused on Indian financial / lifestyle apps; generic
// "app" / "website" / "broker" also match.
const V28_APP =
  /\b(app|website|broker|zerodha|groww|paytm|google\s*pay|gpay|phone\s*pe|phonepe|upstox|kuvera|et\s*money|coin|smallcase)\b/i;

// v0.28.0b — authority / rule / history keywords for scroll. RBI,
// government, notice, decree, etc. No numeric requirement —
// "RBI ne ban kar diya" routes even without a date.
const V28_AUTHORITY =
  /\b(RBI|government|govt|notice|notification|declared|announced|effective|w\.e\.f\.|circular|memo|order|regulation|rules?|sebi|ministry|gazette)\b/i;

/**
 * Try to extract a unit suffix (g, %, ×, etc.) from a numeric
 * match. Returns the unit uppercased, or null.
 */
function extractNumericUnit(num: string): string | null {
  if (/%$/.test(num)) return "%";
  if (/×$/.test(num) || /x$/i.test(num)) return "×";
  const tail = num.match(/\b(crore|lakh|kg|g)\b/i);
  if (tail) {
    const u = tail[1].toLowerCase();
    if (u === "crore") return "CRORE";
    if (u === "lakh") return "LAKH";
    if (u === "kg") return "KG";
    if (u === "g") return "G";
  }
  return null;
}

/**
 * Pick a label for the statbadge from voice context. If the
 * voice mentions rate / return / growth / yield / interest /
 * profit, route to the matching all-caps eyebrow. Default:
 * "RATE" (the most common Indian-jewelry context).
 */
function deriveStatbadgeLabel(voice: string): string {
  const v = voice.toLowerCase();
  if (/\b(return|yield|cagr|profit)\b/.test(v)) return "RETURN";
  if (/\b(growth|growth-over-time)\b/.test(v)) return "GROWTH";
  if (/\b(interest)\b/.test(v)) return "INTEREST";
  return "RATE";
}

// v0.28.0b — derive an infocard label from voice context. Combines
// the trend type (CAGR / RETURN / GROWTH / GAIN / LOSS) with an
// optional time-frame token ("5YR", "1Y") if the voice mentions
// one. Joined by ' · ' (middle dot) per spec demo.
function deriveInfocardLabel(voice: string): string {
  const v = voice.toLowerCase();
  let trend = "TREND";
  if (/\bcagr\b/.test(v)) trend = "CAGR";
  else if (/\b(return|yield|interest)\b/.test(v)) trend = "RETURN";
  else if (/\b(growth|rose|rise)\b/.test(v)) trend = "GROWTH";
  else if (/\b(gain|profit)\b/.test(v)) trend = "GAIN";
  else if (/\b(loss|decline|fell)\b/.test(v)) trend = "LOSS";
  // Time-frame: look for "N saal" / "N year" / "N yr" patterns.
  const tf = voice.match(/\b(\d+)\s*(saal|years?|yrs?)\b/i);
  if (tf) return `${tf[1]}YR · ${trend}`;
  return trend;
}

// v0.28.0b — derive infocard icon from sentiment. ↑ for positive
// language, ↓ for negative, default ↑.
function deriveInfocardIcon(voice: string): string {
  const v = voice.toLowerCase();
  if (/\b(loss|decline|fell|fall|down|decrease|drop)\b/.test(v)) return "↓";
  return "↑";
}

// v0.28.0b — derive miniphone app label. Returns the matched
// brand uppercased, or "GOLD ETF" as a generic fallback when only
// generic words ("app", "website") match.
function deriveAppLabel(voice: string): string {
  const m = voice.match(
    /\b(zerodha|groww|paytm|google\s*pay|gpay|phone\s*pe|phonepe|upstox|kuvera|et\s*money|smallcase)\b/i,
  );
  if (m) {
    return m[1].toUpperCase().replace(/\s+/g, "");
  }
  return "GOLD ETF";
}

// v0.28.0b — derive miniphone trend annotation. Sentiment-driven
// like infocard's icon but uses richer glyphs.
function deriveMiniphoneTrend(voice: string): string {
  const v = voice.toLowerCase();
  if (/\b(loss|decline|fell|down|decrease|drop)\b/.test(v)) return "↓";
  if (/\b(up|rise|rose|gain|growth|increase)\b/.test(v)) return "↑";
  return "↑";
}

// v0.28.0b — derive scroll title from voice. Looks for an
// authority match and an immediately-following short noun phrase.
// "RBI ne notice nikala" → "RBI NOTICE"; "Government ka order" →
// "GOVERNMENT ORDER". Capped at 20 chars.
function deriveScrollTitle(voice: string): string {
  const m = voice.match(
    /\b(RBI|government|govt|sebi|ministry)\b\s*(?:ne|ka|ki|ke)?\s*([A-Za-z]+)?/i,
  );
  if (!m) return "NOTICE";
  const authority = m[1].toUpperCase();
  const followup = (m[2] ?? "").toUpperCase();
  const out = followup ? `${authority} ${followup}` : authority;
  return out.slice(0, 20);
}

/**
 * v0.28.0b — context object passed to the classifier. Carries
 * scene-level metadata that the v28 rules consult (currently:
 * whether an image asset is attached). Optional; when absent
 * the polaroid rule never fires (the only behaviour that depends
 * on the context).
 */
export interface ClassifierContext {
  /** True when the scene has at least one user-attached image
   *  asset. The v28 polaroid rule fires when this is true,
   *  regardless of voice content (image content takes priority
   *  over numeric / verdict / cert routing). The image URL itself
   *  is NOT passed here — the template's expandToScene wiring
   *  pulls the URL from the piece's asset list. The classifier
   *  only needs to know whether to ROUTE to polaroid. */
  hasImageAsset?: boolean;
}

function classifyV28(
  voice: string,
  _position: ScenePosition,
  ctx: ClassifierContext = {},
): ClassifierResult | null {
  const trimmed = (voice ?? "").trim();
  if (trimmed.length === 0 && !ctx.hasImageAsset) return null;

  // ─── v0.28.0b new rules (5) — checked BEFORE the v0.28.0a rules.
  // First match wins. Order matters: more specific shapes first.

  // (1) Image asset attached → polaroid. Highest priority because
  // image content is the most specific signal — a voice with both
  // a number AND an image should still route to polaroid (the
  // image IS the message).
  if (ctx.hasImageAsset) {
    return {
      template: "anchored_polaroid",
      inputs: {
        // Caption derived from voice (or empty if no voice).
        // The spec leaves caption derivation under-specified;
        // we use the voice trimmed to ~30 chars as a starting
        // point and let the user edit in the storyboard step.
        caption: trimmed.length > 0 ? trimmed.slice(0, 30) : "",
        handX: 50,
        handY: 70,
      },
    };
  }

  // (2) Coinstack — numeric + money-flow phrase. Checked before
  // infocard/miniphone because money-flow (recurring / accumulating
  // amount) is more specific than a bare trend mention.
  //
  // Tiebreaker: if the voice ALSO contains a trend word (CAGR /
  // growth / return / yield / etc.), defer to infocard. The
  // V28_MONEY_FLOW regex matches "saal" / "year" generically, so
  // a voice like "5 saal mein 14% CAGR" matches both. Editorially
  // that's an infocard scene (CAGR = year-over-year growth rate,
  // a trend) — the "saal" is a time-frame, not a money-flow
  // recurrence. The trend signal wins. This deviates from the
  // spec's literal "coinstack first" ordering but produces the
  // editorially correct result the spec's exemplar voices imply.
  // Documented in CHANGELOG-v0.28.0b.md.
  const numForFlow = trimmed.match(V28_NUMERIC);
  if (
    numForFlow &&
    V28_MONEY_FLOW.test(trimmed) &&
    !V28_TREND.test(trimmed)
  ) {
    const num = numForFlow[0].trim().replace(/\s+/g, "");
    return {
      template: "anchored_coinstack",
      inputs: {
        // count: 5 default — visual stack, not literal coin
        // count. The card render fn clamps 1-5 anyway.
        count: 5,
        // Label is the matched numeric phrase as the user spoke
        // it. v0.29 may auto-format ("₹5,000/month").
        label: num,
        handX: 50,
        // Spec uses 75% for coinstack (visual mass extends upward).
        handY: 75,
      },
    };
  }

  // (3) Miniphone — numeric + app/brand mention. Checked before
  // infocard because miniphone's app reference is a more specific
  // signal than a generic trend word — "Zerodha pe 14% return" is
  // a miniphone scene, not an infocard scene.
  const numForApp = trimmed.match(V28_NUMERIC);
  if (numForApp && V28_APP.test(trimmed)) {
    const rate = numForApp[0].trim().replace(/\s+/g, "");
    return {
      template: "anchored_miniphone",
      inputs: {
        appLabel: deriveAppLabel(trimmed),
        rate,
        trend: deriveMiniphoneTrend(trimmed),
        // chartHeights: spec default placeholder. v0.29 auto-derive.
        chartHeights: [30, 45, 38, 60, 70, 90],
        cta: "Open App",
        handX: 50,
        handY: 70,
      },
    };
  }

  // (4) Infocard — numeric + trend word. Numeric beat where the
  // surrounding context names a trend (CAGR, growth, return). The
  // chart shape signals "data tells a story" beyond the number.
  const numForTrend = trimmed.match(V28_NUMERIC);
  if (numForTrend && V28_TREND.test(trimmed)) {
    const num = numForTrend[0].trim().replace(/\s+/g, "");
    return {
      template: "anchored_infocard",
      inputs: {
        icon: deriveInfocardIcon(trimmed),
        label: deriveInfocardLabel(trimmed),
        num,
        // numSub: extract " p.a." / " /year" tokens from voice
        // if present; otherwise empty.
        numSub: /\bp\.?a\.?\b/i.test(trimmed)
          ? "p.a."
          : /\b(per\s+year|yearly|annually)\b/i.test(trimmed)
            ? "/yr"
            : "",
        // chartHeights: spec default placeholder.
        chartHeights: [30, 50, 65, 80, 100],
        // cap: leave empty — the user adds editorial caption in
        // the storyboard step. Auto-deriving a Fraunces-italic
        // sentence from voice is a v0.29.0a job.
        cap: "",
        handX: 50,
        handY: 70,
      },
    };
  }

  // (5) Scroll — authority / rule / history keyword. No numeric
  // requirement; the keyword alone routes (a voice like "RBI ne
  // ban kar diya" with no date / number still wants the scroll
  // visual). If the voice ALSO contains a number, scroll still
  // wins here because authority context is the editorial framing.
  if (V28_AUTHORITY.test(trimmed)) {
    return {
      template: "anchored_scroll",
      inputs: {
        title: deriveScrollTitle(trimmed),
        // body: the full trimmed voice. The user adds <span class="hl">
        // markup in the script editor; the classifier doesn't auto-
        // detect highlight phrases (per the v0.28.0b spec rule).
        body: trimmed,
        // stamp: undefined unless explicit alarm language is in
        // the voice — then auto-stamp "BAND" / "VOID" lands.
        ...(/\b(banned|band|discontinued|void|rejected|stopped)\b/i.test(
          trimmed,
        )
          ? { stamp: "BAND" }
          : {}),
        handX: 50,
        handY: 70,
      },
    };
  }

  // ─── v0.28.0a rules (3) — unchanged from v0.28.0a. Checked after
  // the new v0.28.0b rules so the more-specific shapes win when
  // they match. None of these would have matched the new shapes
  // anyway (statbadge has no AND-gate; verdict/cert have their
  // own keywords) — the order is documentary.

  // Pattern v28-A — single-word verdict.
  if (V28_VERDICT.test(trimmed)) {
    const word = trimmed.toUpperCase();
    return {
      template: "anchored_sticker",
      inputs: { text: word, handX: 50, handY: 70 },
    };
  }

  // Pattern v28-B — plain numeric (fallback for numbers not
  // gated by money-flow / app / trend / authority).
  const numMatch = trimmed.match(V28_NUMERIC);
  if (numMatch) {
    const num = numMatch[0].trim().replace(/\s+/g, "");
    const unit = extractNumericUnit(num);
    return {
      template: "anchored_statbadge",
      inputs: {
        label: deriveStatbadgeLabel(trimmed),
        num,
        sub: unit ?? "",
        handX: 50,
        handY: 70,
        mood: /\b(banned|band|illegal|fraud|scam|warning|stop|alert|danger)\b/i.test(
          trimmed,
        )
          ? "alarm"
          : "confident",
      },
    };
  }

  // Pattern v28-C — certification mention.
  const certMatch = trimmed.match(V28_CERT);
  if (certMatch) {
    const word = certMatch[1].toUpperCase();
    return {
      template: "anchored_stamp",
      inputs: {
        text: word,
        sub:
          (trimmed.match(/\b\d{1,2}\s?(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/i)
            ?.[0]?.toUpperCase() ?? ""),
        tone: "alert",
        handX: 50,
        handY: 70,
      },
    };
  }

  return null;
}

/**
 * v0.27.6a — Classify a script line.
 *
 * Decision order (first match wins). This is the spec's order
 * verbatim:
 *
 *   1. Number / price / multiplier / percentage AND voice < 60
 *      chars → hero_statement. ONE numeric value is the cue. If
 *      the voice has multiple numbers, the multi-row data check
 *      (rule 4) catches them — to ensure that, we count numbers
 *      in step 1 and require exactly one before routing to
 *      hero_statement. The spec literally said "with little
 *      surrounding text" — exactly-one-number is how that's
 *      operationalised here. "₹52,000" routes to hero; "3% GST
 *      vs 5% spread" routes to data_reveal.
 *
 *   2. Severity language → hero_statement with critical.
 *      Alternation includes both `band` (Hinglish) and `banned`
 *      (English) — \bband\b doesn't match BANNED, so creators
 *      using the English spelling would otherwise fall through.
 *      Also adds fraud / scam / fake per the spec.
 *
 *   3. Comparison language + clean pair → comparison. The pair
 *      extractor returning null is the gate; without a clean pair
 *      we fall through (don't emit a malformed two-stamp scene).
 *
 *   4. Multi-row data (rows ≥ 2) → data_reveal.
 *
 *   5. position === "last" + CTA verb → cinematic_quote. This
 *      runs LAST so a last-position scene with a number ("Save
 *      ₹500 today") becomes hero_statement, not cinematic_quote.
 *      That's editorially the right call — the price is the
 *      message.
 *
 *   6. Default → lower_third_caption. The safe fallback is also
 *      the right answer for the bulk of any narrative reel.
 *
 * v0.28.0a — when `formatVersion === "v28"`, the classifier branches
 * BEFORE the v27 rules and emits the in-hand overlay templates:
 *
 *   - Numeric pattern (₹13,400, 4.7×, 8%) → anchored_statbadge
 *   - Single-word verdict (FAKE, REAL, ASLI, NAKLI, YES, NO,
 *     NEW, OLD) → anchored_sticker
 *   - Certification mention (BIS, hallmark, HUID, certified,
 *     approved, govt) → anchored_stamp
 *
 * Everything else falls through to the v27 rules (which the v28
 * piece can also use — anchored_overlay isn't required for every
 * scene, just for scenes that match one of the three shapes
 * above). v28 + numeric is monotonously routed to statbadge in
 * v0.28.0a; the remaining 5 variants (infocard, polaroid,
 * miniphone, coinstack, scroll) ship in v0.28.0b and add
 * variety. Documented as a known limitation in
 * CHANGELOG-v0.28.0a.md.
 *
 * Default anchor coords on every v28 result: handX=50, handY=70.
 * The user overrides per-scene in the storyboard step.
 *
 * v0.28.0b — adds 5 new v28 patterns (polaroid, coinstack,
 * miniphone, infocard, scroll) checked BEFORE the v0.28.0a 3
 * patterns. New `opts` argument carries scene-level metadata
 * (currently `hasImageAsset`) that the polaroid rule consults.
 * Existing call sites (passing 3 args) still type-check because
 * `opts` defaults to `{}`.
 */
export function classifyTemplate(
  voice: string,
  position: ScenePosition,
  formatVersion: "v26" | "v27" | "v28" | "v29" = "v27",
  opts: ClassifierContext = {},
): ClassifierResult {
  const text = (voice ?? "").toLowerCase().trim();

  // v0.28.0a — v28 branch. Runs BEFORE the v27 rules so v28 pieces
  // pick up the in-hand overlay templates for matching shapes. If
  // none of the v28 patterns match, fall through to the v27 rules
  // below — a v28 piece's narrative scenes still want
  // lower_third_caption / pull-quote / data_reveal.
  // v0.28.0b — extended to 8 patterns total.
  if (formatVersion === "v28") {
    const v28 = classifyV28(voice, position, opts);
    if (v28) return v28;
  }

  // 1. Hero number — exactly one numeric value, voice ≤ 70 chars.
  //    The "exactly one" guard prevents multi-number lines (data
  //    territory) from being rerouted into a single-stamp.
  //
  //    v0.27.6c — bumped the upper bound from 60 to 70 chars after
  //    the SGB pass showed three lines (66, 64, and 66 chars) that
  //    SHOULD hero-stamp ("entry price 14500", "14% equity CAGR",
  //    "20% LTCG rate") but were falling through to
  //    lower_third_caption because they were just over the 60-char
  //    cap. 70 chars is the sweet spot: lines longer than 70 are
  //    almost always narrative beats with a number embedded, not
  //    hero-tier statements.
  const allNumbers = (voice ?? "").match(
    /(₹\s?[\d,]+(?:\.\d+)?[%]?|\d+(?:\.\d+)?[×x](?!\w)|\d+(?:\.\d+)?\s?%|\d+(?:\.\d+)?)/g,
  );
  if (allNumbers && allNumbers.length === 1 && (voice ?? "").length <= 70) {
    return {
      template: "hero_statement",
      inputs: { hero: allNumbers[0].replace(/\s/g, "") },
    };
  }

  // 2. Severity → hero_statement critical.
  if (
    /\b(banned|band|illegal|loss|warning|stop|alert|danger|fraud|scam|fake)\b/i
      .test(text)
  ) {
    const phrase = extractKeyPhrase(voice);
    if (phrase) {
      return {
        template: "hero_statement",
        inputs: { hero: phrase, severity: "critical" },
      };
    }
  }

  // 3. Comparison — only when extractPair returns a clean pair.
  if (/\b(vs|versus|v\/s|compared to|before|pehle)\b/i.test(text)) {
    const pair = extractPair(voice);
    if (pair) return { template: "comparison", inputs: { pair } };
  }

  // 4. Multi-row data → data_reveal.
  const rows = extractDataRows(voice);
  if (rows && rows.length >= 2) {
    return {
      template: "data_reveal",
      inputs: { rows, heroIndex: 0, eyebrow: deriveEyebrow(voice) },
    };
  }

  // 5. Closing CTA at last position → cinematic_quote.
  if (
    position === "last"
    && /\b(follow|save|share|comment|like|subscribe)\b/i.test(text)
  ) {
    return {
      template: "cinematic_quote",
      inputs: { hero: voice, attribution: undefined },
    };
  }

  // 6. Default — lower_third_caption.
  return { template: "lower_third_caption", inputs: {} };
}
