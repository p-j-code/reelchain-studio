// Phase 10.2 — Hook System
// See CHANGELOG_PHASE10_V3.md §10.2.4.1
//
// Twelve canonical hook templates from the Phase 10 spec, reproduced
// verbatim. Per-template keywordHits arrays added per §10.2.5.1 (the
// score heuristic references template.keywordHits but the original
// spec template definitions don't include the field — the gap is
// filled with sensible per-template values from the spec author's note).
//
// CORRECTED in Phase 10.2 follow-up:
//   - Templates: 12 spec templates replace the prior fabricated set.
//     The previous IDs (question_curiosity, contrarian_take,
//     pattern_interrupt, if_youre_x, number_list, mistake_reveal,
//     promise_tease, comparison, direct_address, hot_take_industry,
//     personal_confession; "story_open" overlapping in id only) are
//     all gone.
//   - Blacklist: 8-entry spec list replaces the prior 21-entry generic
//     English list.
//   - HOOK_DURATION_RANGE_MS: new export per spec.

export const HOOK_TEMPLATES = [
  {
    id: "curiosity_99_percent",
    label: "99% Don't Know",
    pattern: "{percent}% logo ko ye nahi pata… {claim}",
    examples: [
      "99% logo ko ye nahi pata ki gold ki purity kaise check karte hain",
      "95% buyers ko ye trick nahi pata jewellers ki",
    ],
    visualHint: "face_close_up | object_macro",
    durationMs: 1500,
    captionRequired: true,
    pillars: ["gold-detective", "gold-gyan", "shaadi-gold-smart"],
    audience: ["consumer"],
    score: { stop: 9, retain: 8 },
    // Per spec author's note. Numbers are picked up by the global
    // short-circuit in hookScore so explicit "99" / "95" aren't strictly
    // needed here, but "%" makes scoring deterministic for patterns
    // that omit the digits.
    keywordHits: ["%", "nahi pata", "logo ko"],
  },
  {
    id: "interrupt_ruko",
    label: "Wait — Stop",
    pattern: "Ruko! Ye dekho — {observation}",
    examples: [
      "Ruko! Ye dekho — is ring mein kuch toh galat hai",
      "Ruko! Ye dekho — yahan likha hai 22K, lekin actually…",
    ],
    visualHint: "freeze_frame | sudden_zoom",
    durationMs: 1200,
    captionRequired: true,
    pillars: ["gold-detective", "rate-reality"],
    audience: ["consumer"],
    score: { stop: 10, retain: 7 },
    keywordHits: ["Ruko", "dekho"],
  },
  {
    id: "specific_situation",
    label: "Specific Situation",
    pattern: "{life_event} mein gold lene se pehle ye 3 cheezein…",
    examples: [
      "Shaadi mein gold lene se pehle ye 3 cheezein zaroor check karna",
      "Akshaya Tritiya pe gold lene se pehle ye galti mat karna",
    ],
    visualHint: "lifestyle_bRoll",
    durationMs: 1800,
    captionRequired: true,
    pillars: ["shaadi-gold-smart", "festival-calendar", "gold-vs-everything"],
    audience: ["consumer"],
    score: { stop: 8, retain: 9 },
    keywordHits: ["3 cheezein", "pehle", "mat karna"],
  },
  {
    id: "binary_choice",
    label: "Binary Money Choice",
    pattern: "₹{amount} ka {option_a} ya ₹{amount} ka {option_b}?",
    examples: [
      "₹50,000 ka gold ya ₹50,000 ka FD?",
      "₹1 lakh ka SGB ya ₹1 lakh ka physical gold?",
    ],
    visualHint: "split_compare",
    durationMs: 1500,
    captionRequired: true,
    pillars: ["gold-vs-everything", "rate-reality"],
    audience: ["consumer"],
    score: { stop: 9, retain: 9 },
    keywordHits: ["₹", " ya ", "vs"],
  },
  {
    id: "promise_outcome",
    label: "Promise & Time-bound",
    pattern: "Iss video ke baad tumhe koi {bad_outcome} nahi kar payega",
    examples: [
      "Iss video ke baad tumhe koi jeweler loot nahi sakta",
      "Iss video ke baad tum kabhi fake gold nahi kharidoge",
    ],
    visualHint: "face_to_camera",
    durationMs: 1800,
    captionRequired: true,
    pillars: ["gold-detective"],
    audience: ["consumer"],
    score: { stop: 8, retain: 10 },
    keywordHits: ["nahi kar", "iss video", "kabhi"],
  },
  {
    id: "story_open",
    label: "Personal Story",
    pattern: "Mere {family_member} ne mujhe ye sikhaya — {lesson}",
    examples: [
      "Mere papa ne mujhe ye sikhaya ki gold kabhi raat ko nahi khareedte",
      "Meri dadi ne sikhaya tha — har ladki ke paas ek tola gold hona chahiye",
    ],
    visualHint: "soft_focus_face",
    durationMs: 1800,
    captionRequired: true,
    pillars: ["karigar-cinema", "shaadi-gold-smart"],
    audience: ["consumer", "trade-curious"],
    score: { stop: 7, retain: 10 },
    keywordHits: ["sikhaya", "sikhaaya", "mujhe"],
  },
  {
    id: "pov_promise",
    label: "POV Quick Test",
    pattern: "POV: {situation}. {time}-second mein bata dunga.",
    examples: [
      "POV: Tumhare paas ek ring hai. 3-second mein bata dunga real hai ya nakli.",
      "POV: Jeweler tumhe rate dikha raha hai. 5-second mein bata dunga sahi hai ya nahi.",
    ],
    visualHint: "object_macro | face_close_up",
    durationMs: 1500,
    captionRequired: true,
    pillars: ["gold-detective", "ai-x-gold"],
    audience: ["consumer"],
    score: { stop: 10, retain: 8 },
    keywordHits: ["POV", "second", "minute"],
  },
  {
    id: "stat_drop",
    label: "Numerical Drop",
    pattern: "{number} {unit} mein gold ka rate {percent}% badh gaya",
    examples: [
      "Pichhle 1 saal mein gold ka rate 28% badh gaya",
      "10 saal mein ₹25,000 wala 10g gold ab ₹75,000 hai",
    ],
    visualHint: "number_animation",
    durationMs: 1500,
    captionRequired: true,
    pillars: ["rate-reality", "gold-vs-everything"],
    audience: ["consumer", "trade-curious"],
    score: { stop: 9, retain: 7 },
    keywordHits: ["%", "₹", "saal", "rate"],
  },
  {
    id: "pattern_interrupt_visual",
    label: "Visual Pattern Break",
    pattern: "{unexpected_visual_pairing}",
    examples: [
      "(Hammer hitting a gold bar) Aaj hum gold tod ke dekhenge",
      "(Gold ring in water glass) Real gold ya nakli? 5 second mein test",
    ],
    visualHint: "absurd_or_unexpected",
    durationMs: 1200,
    captionRequired: true,
    pillars: ["gold-detective", "ai-x-gold", "karigar-cinema"],
    audience: ["consumer"],
    score: { stop: 10, retain: 8 },
    keywordHits: ["(", "real", "nakli", "test"],
  },
  {
    id: "reverse_psych",
    label: "Don't Watch If",
    pattern: "Agar tum {condition} ho, toh ye video mat dekhna",
    examples: [
      "Agar tum sirf brand ke liye gold khareedte ho, toh ye video mat dekhna",
      "Agar tumhe lagta hai jeweler kabhi cheating nahi karta, toh ye video mat dekhna",
    ],
    visualHint: "face_close_up_serious",
    durationMs: 1800,
    captionRequired: true,
    pillars: ["gold-detective", "jeweler-insights"],
    audience: ["consumer", "jeweler"],
    score: { stop: 8, retain: 9 },
    keywordHits: ["mat dekhna", "agar tum"],
  },
  {
    id: "myth_buster",
    label: "Myth Buster",
    pattern: "Jo log kehte hain {myth}, woh galat hain. Aur ye proof hai.",
    examples: [
      "Jo log kehte hain digital gold safe nahi hai, woh galat hain. Aur ye proof hai.",
      "Jo log kehte hain making charges normal hain, woh galat hain. Aur ye proof hai.",
    ],
    visualHint: "face_to_camera_assertive",
    durationMs: 2000,
    captionRequired: true,
    pillars: ["gold-detective", "gold-vs-everything"],
    audience: ["consumer", "trade-curious"],
    score: { stop: 8, retain: 9 },
    keywordHits: ["galat", "proof", "kehte hain"],
  },
  {
    id: "ai_reveal",
    label: "AI Reveal",
    pattern: "Maine AI se {creative_act} banwaya. Result dekho.",
    examples: [
      "Maine AI se 100 ring designs banwaye. Result dekho.",
      "Maine AI se shaadi ka pura gold set design karwaya. Cost guess karo.",
    ],
    visualHint: "screen_recording_with_face",
    durationMs: 1500,
    captionRequired: true,
    pillars: ["ai-x-gold"],
    audience: ["consumer", "jeweler"],
    score: { stop: 9, retain: 9 },
    keywordHits: ["AI", "Maine", "banwaya", "design"],
  },
];

// ---------------------------------------------------------------------------
// Blacklist — 8 entries per spec §10.2.4.1, verbatim. Hindi/Hinglish openers
// are first because those are the most common low-engagement starts in the
// target audience's Reels.
// ---------------------------------------------------------------------------

export const HOOK_OPENER_BLACKLIST = [
  "namaste dosto",
  "hello everyone",
  "hi guys",
  "kaise hain aap log",
  "welcome back",
  "in this video",
  "aaj ke video mein",
  "today we will see",
];

// ---------------------------------------------------------------------------
// Duration sweet spot per spec §10.2.4.1 / §10.2.5.1.
// ---------------------------------------------------------------------------

export const HOOK_DURATION_RANGE_MS = [1200, 1800];

// ---------------------------------------------------------------------------
// motionOrFace enum — the 8 visualHint values that satisfy the
// motionOrFace score component per §10.2.5.1. Exported here (alongside
// the data they describe) so hookScore.js can import without
// duplication.
//
// IMPORTANT: 5 of the 12 templates have visualHints OUTSIDE this enum
// (lifestyle_bRoll, split_compare, number_animation,
// absurd_or_unexpected, screen_recording_with_face). Those templates
// score 0 on motionOrFace by design — the heuristic is biased toward
// face / object-macro / freeze-frame as the strongest stop-power
// signals. Tests assert this asymmetry rather than blanket-asserting
// all 12 match.
// ---------------------------------------------------------------------------

export const VISUAL_HINT_MOTION_OR_FACE_ENUM = [
  "face_close_up",
  "object_macro",
  "freeze_frame",
  "sudden_zoom",
  "soft_focus_face",
  "face_close_up_serious",
  "face_to_camera",
  "face_to_camera_assertive",
];

// ---------------------------------------------------------------------------
// Helpers.
// ---------------------------------------------------------------------------

/**
 * Get a template by id. Returns null when the id is unknown — call-sites
 * should treat this as "templateId came from a corrupt save" or "user
 * picked a custom hook with no template". The score function uses null
 * to fall through to graceful-degradation paths (motionOrFace=0,
 * keywordHit only via global short-circuits).
 */
export function getHookTemplate(id) {
  if (!id) return null;
  return HOOK_TEMPLATES.find((t) => t.id === id) || null;
}

/**
 * Get all templates. Returns the array in spec order.
 */
export function getAllHookTemplates() {
  return HOOK_TEMPLATES;
}

/**
 * Group templates by audience tag.
 */
export function getHookTemplatesByAudience() {
  const grouped = {};
  for (const t of HOOK_TEMPLATES) {
    for (const a of t.audience) {
      if (!grouped[a]) grouped[a] = [];
      grouped[a].push(t);
    }
  }
  return grouped;
}

/**
 * Group templates by synthesized category bucket. The spec doesn't
 * define a `category` field on templates; this helper synthesizes one
 * from a stable id-to-category map so HookStep.jsx (which renders a
 * category-tabbed picker) keeps working without a UI change. If
 * HookStep is reworked to use audience or pillar grouping, this
 * helper becomes deletable.
 */
export function getHookTemplatesByCategory() {
  const ID_TO_CATEGORY = {
    curiosity_99_percent: "question",
    interrupt_ruko: "interrupt",
    specific_situation: "list",
    binary_choice: "question",
    promise_outcome: "promise",
    story_open: "story",
    pov_promise: "promise",
    stat_drop: "stat",
    pattern_interrupt_visual: "interrupt",
    reverse_psych: "interrupt",
    myth_buster: "statement",
    ai_reveal: "statement",
  };
  const grouped = {};
  for (const t of HOOK_TEMPLATES) {
    const cat = ID_TO_CATEGORY[t.id] || "other";
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push({ ...t, category: cat });
  }
  return grouped;
}

/**
 * Two-pass case-insensitive blacklist matcher. Returns the matched
 * phrase or null.
 *
 *   1. First pass: any phrase the hook STARTS WITH wins (real openers).
 *   2. Second pass: any phrase appearing mid-hook with a leading space.
 *
 * The two-pass is preserved from the prior session — it correctly
 * handles "Hi guys! Welcome back" by matching "hi guys" at the
 * opener rather than " welcome back" mid-hook (which lexically appears
 * earlier in the iteration order).
 */
export function isBlacklistedOpener(hookText) {
  if (!hookText || typeof hookText !== "string") return null;
  const lower = hookText.toLowerCase().trim();
  for (const phrase of HOOK_OPENER_BLACKLIST) {
    if (lower.startsWith(phrase)) return phrase;
  }
  for (const phrase of HOOK_OPENER_BLACKLIST) {
    if (lower.includes(` ${phrase}`)) return phrase;
  }
  return null;
}
