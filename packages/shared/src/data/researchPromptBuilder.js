// buildResearchPrompt — niche-aware research prompt construction.
//
// Takes a CreatorProfile + topic and returns a research prompt the user
// can run in any AI chatbot (or via the auto API path). The output of
// the prompt is structured: 5-8 web-context bullets + 3-5 angle ideas
// + a one-paragraph synthesis. That output flows into IdeationStep next.
//
// The prompt weaves together:
//   - The niche's verbatim promptBlock (sets AI tone / audience)
//   - Sub-niche label (narrows focus)
//   - Custom audience / tone notes (user overrides)
//   - Language preference (output language)
//   - Goal (educate / entertain / sell / authority / traffic)
//   - Topic (the actual research question)
//
// Why build the prompt client-side instead of server-side: this is the
// whole point of dual-mode AI — the user can take this prompt to ANY
// chatbot. If we built it server-side they'd lose that flexibility.

import { getNicheById, getSubNicheById } from "./creatorNiches.js";

export function buildResearchPrompt(profile, topic) {
  if (!profile || !topic) return "";

  const niche = getNicheById(profile.nicheId);
  const subNiche = getSubNicheById(profile.nicheId, profile.subNicheId);

  // Tone-setter from the niche definition (verbatim — not paraphrased).
  // Falls back to a generic one if the niche or its block is missing.
  const toneSetter =
    niche?.promptBlock?.replace(/\s+/g, " ").trim() ||
    "You are researching for a content creator who makes short-form videos.";

  // Audience description — user override wins if provided.
  const audience =
    profile.audienceNote?.trim() ||
    niche?.audienceDefault ||
    "general audience";

  // Voice / tone — user override wins.
  const voice =
    profile.voiceNote?.trim() ||
    profile.voiceId ||
    niche?.toneDefault ||
    "neutral";

  const subNicheLine = subNiche
    ? `Specifically within: ${subNiche.label}.`
    : "";

  const goalLine = profile.goalId
    ? `The creator's goal with this video is to ${describeGoal(profile.goalId)}.`
    : "";

  const languageLine = profile.languageId
    ? `Output language: ${describeLanguage(profile.languageId)}.`
    : "";

  const platformLine = profile.platformId
    ? `Primary platform: ${describePlatform(profile.platformId)}.`
    : "";

  return `${toneSetter}

${subNicheLine}
Target audience: ${audience}
Creator voice: ${voice}
${goalLine}
${platformLine}
${languageLine}

═══════════════════════════════════════════════════════════════════════
RESEARCH TOPIC: ${topic}
═══════════════════════════════════════════════════════════════════════

Do focused web research on this topic. Output in EXACTLY this structure:

## Key facts (5-8 bullets)
Hard facts, numbers, dates, names, citations. One bullet per fact. Each
bullet should be specific enough to be quoted verbatim in a video script.
Note the source briefly in parens at the end of each bullet.

## Angle ideas (3-5)
Specific takes a creator could build a video around. Each angle should be
a 1-line headline + 1-line "why this works" rationale. Mix formats:
contrarian, listicle, story, myth-buster, behind-the-scenes.

## Synthesis (1 paragraph)
3-5 sentences that summarize the most important things to know about this
topic for someone planning a video on it. This is what the creator will
read when picking which angle to pursue.

## Hook ideas (3 short ones)
Three opening lines (under 15 words each) that could grab attention in
the first 1.5 seconds. Match the creator voice above.

Rules:
- Cite sources inline where claims are made (e.g. "WGC report 2024")
- Use the exact target language above for the synthesis paragraph
- Keep each bullet under 25 words
- No fluff, no "in conclusion" wrap-ups
- Output the structure above, nothing else (no preamble)`;
}

function describeGoal(goalId) {
  const map = {
    educate: "teach something useful and actionable",
    entertain: "entertain and create an emotional reaction",
    sell: "drive interest in a product or service",
    authority: "establish the creator as an expert in this space",
    traffic: "drive viewers to a specific link or channel",
  };
  return map[goalId] || "engage the audience";
}

function describeLanguage(langId) {
  const map = {
    english: "English",
    hinglish: "Hinglish (Hindi + English mix, written in Roman script)",
    hindi: "Hindi",
    marathi: "Marathi",
    tamil: "Tamil",
    telugu: "Telugu",
    bengali: "Bengali",
    kannada: "Kannada",
    "other-language": "the creator's native language (will be specified)",
  };
  return map[langId] || "English";
}

function describePlatform(platformId) {
  const map = {
    instagram: "Instagram Reels (9:16, 30-90s sweet spot)",
    youtube: "YouTube Shorts (9:16, up to 60s)",
    linkedin: "LinkedIn (slower pace, more professional framing)",
    tiktok: "TikTok (9:16, 15-60s sweet spot)",
  };
  return map[platformId] || "short-form vertical video";
}
