// apps/web/src/lib/captionGeneration/buildPrompt.ts
//
// v0.35.0 — Caption + Hashtag Generator: prompt builder.
//
// Pure function. Composes the final prompt sent to the AI provider
// rotation. No I/O, no side effects — just string assembly from the
// piece fields the AI needs to write a platform-appropriate caption +
// hashtag set.
//
// ─────────────────────────────────────────────────────────────────
// What the prompt feeds in (the "stage 1 composition" context):
// ─────────────────────────────────────────────────────────────────
//
//   Step 1  research.topic         → 1-line topic for SEO keywords
//   Step 2  selected idea angle    → title + 1-2 sentence pitch
//   Step 3  brief.primaryPlatform  → drives hashtag count + density
//           brief.audienceNote     → who the caption talks to
//           brief.toneNote         → voice register
//           brief.pillarId         → resolves to pillar.tone + pillar.cta
//   Step 4  hook.text              → the opening line the creator used
//   Step 7  transcript.segments    → what the speaker actually said
//   piece.label                    → reel title context (display name)
//
// The earlier-stage data matters because the transcript alone tells
// the AI WHAT was said but not WHY it was made or for whom. The brief
// + angle + hook + pillar tell it the strategic frame. A caption
// written from transcript alone reads like a video summary; a caption
// written with the full stack reads like the creator's own voice.
//
// ─────────────────────────────────────────────────────────────────
// What the prompt instructs (the 2025-2026 Instagram algorithm reality):
// ─────────────────────────────────────────────────────────────────
//
//   - Instagram enforces a HARD 5-hashtag cap on posts and Reels
//     (platform policy update Dec 2025). More than 5 actively signals
//     spam and reduces reach. The old 12-25 / 30-tag stuffing playbook
//     is dead.
//   - Hashtags are now CATEGORIZATION SIGNALS, not reach drivers.
//     Discovery comes from caption keywords (Instagram SEO), watch
//     time, shares, and saves — in roughly that order.
//   - The first ~125 characters of the caption matter most (before
//     "...more" truncation in the feed). They need to be the hook +
//     a searchable keyword phrase.
//   - Shares (especially DM shares) are the most-weighted distribution
//     signal. CTAs that ask for shares / saves / comments outperform
//     "follow for more."
//   - Mid-tier hashtags (10K-500K posts) consistently outperform
//     mega-tags (#gold, #jewelry) which are oversaturated.
//   - YouTube Shorts, TikTok, LinkedIn have all converged toward
//     3-5 tags as the sweet spot too.
//
// ─────────────────────────────────────────────────────────────────
// Why ASCII-only hashtags (not Devanagari):
// ─────────────────────────────────────────────────────────────────
//
// The validator in handler.ts filters hashtags with /^[a-z0-9_]{1,40}$/
// — that regex rejects Devanagari letters. To keep the prompt and
// validator aligned (so the AI doesn't waste output on tags that'll
// be silently dropped), the prompt is explicit: hashtags ASCII-only,
// lowercase, no special chars. Caption itself can be Hinglish
// (Roman-script or Devanagari mixed in) — only hashtags are
// constrained.

import type { ContentPiece, IdeaAngle } from "@reelchain/shared";
import {
  getConsumerPillar,
  getPillarById,
} from "@reelchain/shared";

/** Maximum characters of transcript text fed to the AI. Most reels are
 *  under 60s ≈ ~1000 chars of speech; longer pieces get the first
 *  1500 chars so the AI sees the opening (where the hook sits) and
 *  enough body to grok the topic, without bloating prompt cost. */
const TRANSCRIPT_CHAR_BUDGET = 1500;

const DEFAULT_AUDIENCE = "general viewers";
const DEFAULT_TONE =
  "Hinglish, trust-first, educational — natural mix of Hindi and English a Mumbai creator would use";

export interface BuildCaptionPromptOptions {
  piece: ContentPiece;
}

export function buildCaptionPrompt(opts: BuildCaptionPromptOptions): string {
  const { piece } = opts;

  // ─── Brief fields ────────────────────────────────────────────────
  const platform = normalizePlatform(piece.brief?.primaryPlatform);
  const audience = nonEmpty(piece.brief?.audienceNote) ?? DEFAULT_AUDIENCE;
  const tone = nonEmpty(piece.brief?.toneNote) ?? DEFAULT_TONE;

  // ─── Stage 1 composition: research topic, ideation angle, hook ──
  // Each optional. The piece may have skipped early steps; the AI
  // copes with missing context, but the more we feed it the better
  // the caption matches the creator's actual frame.
  const topic = nonEmpty(piece.research?.topic);
  const angle = selectedIdeationAngle(piece);
  const hookText = nonEmpty(piece.hook?.text);

  // ─── Pillar resolution ──────────────────────────────────────────
  // Try consumer pillars first (the gold-detective / wedding-guide /
  // etc. set that drives consumer-facing content like @yourbrand).
  // Fall back to the jeweler-side CONTENT_PILLARS (used when a brand is
  // generating for jeweler customers). Null when neither matches —
  // omitted cleanly from the prompt rather than spelled-out as "none."
  const pillarId = nonEmpty(piece.brief?.pillarId);
  const pillar = resolvePillar(pillarId);

  // ─── Transcript ─────────────────────────────────────────────────
  const transcriptText = collectTranscriptText(piece);
  const truncated = truncateAtWordBoundary(
    transcriptText,
    TRANSCRIPT_CHAR_BUDGET,
  );

  // ─── Title context ──────────────────────────────────────────────
  // Mirrors the same chain used by the export filename logic in
  // AssembleStep: label (user-set display name) → research.topic →
  // "Untitled".
  const title =
    nonEmpty(piece.label) ?? nonEmpty(piece.research?.topic) ?? "Untitled";

  // ─── Assemble the prompt ────────────────────────────────────────
  // Each "STRATEGIC CONTEXT" block is rendered only when the
  // underlying data exists — empty fields produce cleaner prompts
  // than placeholder "(none)" lines which dilute the AI's signal.
  const sections: string[] = [
    `You are writing a caption + hashtag set for a short vertical video reel.`,
    ``,
    `PLATFORM: ${platform}`,
    `AUDIENCE: ${audience}`,
    `TONE: ${tone}`,
  ];

  if (angle || hookText || pillar || topic) {
    sections.push(``, `STRATEGIC CONTEXT (why this reel exists):`);
    if (topic) sections.push(`- Topic: ${topic}`);
    if (angle) {
      sections.push(`- Angle: ${angle.title}`);
      if (nonEmpty(angle.angle)) sections.push(`  Pitch: ${angle.angle}`);
    }
    if (hookText) sections.push(`- Hook the video opens with: "${hookText}"`);
    if (pillar) {
      sections.push(`- Content pillar: ${pillar.label}`);
      if (pillar.tone) sections.push(`  Pillar tone: ${pillar.tone}`);
      if (pillar.cta) sections.push(`  Pillar CTA convention: "${pillar.cta}"`);
    }
  }

  sections.push(
    ``,
    `WHAT THE SPEAKER SAYS IN THE VIDEO (full transcript):`,
    truncated || "(transcript unavailable — write from title alone)",
    ``,
    `TITLE (for context, not for output): ${title}`,
    ``,
    `OUTPUT a JSON object with this exact shape. Nothing else, no preamble, no markdown fences:`,
    `{`,
    `  "caption": "<the caption body — see rules below>",`,
    `  "hashtags": ["<tag1>", "<tag2>", "..."]`,
    `}`,
    ``,
    `CAPTION RULES (Instagram 2026 algorithm — applies even when platform isn't Instagram, because the same patterns drive YouTube Shorts + TikTok discovery now):`,
    `- LENGTH: 150-400 characters total. Long enough to carry keywords for SEO,`,
    `  short enough to stay scannable. The Reels algorithm rewards captions that`,
    `  expand on the video without repeating it word-for-word.`,
    `- FIRST 125 CHARACTERS ARE CRITICAL: the feed truncates with "...more" at`,
    `  about 125 chars. The opening must (a) hook the reader, (b) contain at`,
    `  least one searchable keyword phrase a viewer might type into Instagram`,
    `  Search (e.g. "gold price check Mumbai", not just "kuch interesting").`,
    `- TONE: as specified above. Hinglish caption mixes Hindi (Devanagari OR`,
    `  Roman-script) and English naturally.`,
    `- DON'T repeat the video word-for-word. Add nuance, frame the takeaway,`,
    `  give the viewer a reason to read AND watch.`,
    `- IF a pillar CTA convention is provided above, follow it. Otherwise end`,
    `  with a CTA that drives one of: shares (most-weighted signal in 2026),`,
    `  saves, or comments. Good examples: "Save kar lo for next time", "Tag`,
    `  someone who needs this", "Comment karke batao". Avoid weak CTAs like`,
    `  "follow for more" — they don't move the algorithm.`,
    `- EMOJI: 0-2 maximum, only where they add meaning. No emoji spam.`,
    ``,
    `HASHTAG RULES (current Instagram policy, Dec 2025):`,
    platformHashtagGuidance(platform),
    `- Hashtags are CATEGORIZATION SIGNALS, not reach drivers. Pick tags that`,
    `  tell Instagram's algorithm precisely who should see this video. Bad`,
    `  signals dilute distribution.`,
    `- AVOID mega-tags with 5M+ posts (#gold, #jewelry, #love, #reels). The`,
    `  video gets buried in seconds and the algorithm reads them as low-intent.`,
    `- PREFER mid-tier tags (10K-500K posts): niche-specific, location-based,`,
    `  topic-precise. Example for Mumbai jewellers: #mumbaijewellers,`,
    `  #zaverbazar, #bishallmark — not #gold or #jewelry.`,
    `- MIX: at least one niche-community tag (audience-specific), one topic tag`,
    `  (what the video is about), one location/branded tag if relevant. Skip`,
    `  format tags (#reels, #viral) — they're noise to the algorithm.`,
    `- ASCII-only. All lowercase. Allowed chars: a-z, 0-9, underscore. NO`,
    `  Devanagari, hyphens, or punctuation in hashtags — the downstream filter`,
    `  silently drops anything else.`,
    `- No duplicates. Each tag 1-40 characters (without the leading #).`,
  );

  return sections.join("\n");
}

// ─────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────

/** Return the trimmed string if non-empty after trim, else null. */
function nonEmpty(s: string | null | undefined): string | null {
  if (typeof s !== "string") return null;
  const t = s.trim();
  return t.length > 0 ? t : null;
}

/** The Platform enum is "instagram" | "youtube" | "linkedin" | "tiktok".
 *  Default and fallback to "instagram" — dominant target for this
 *  codebase's brand surface (@yourbrand) and the jeweller
 *  audience. */
function normalizePlatform(p: string | null | undefined): string {
  if (!p) return "instagram";
  const valid = ["instagram", "youtube", "linkedin", "tiktok"];
  return valid.includes(p) ? p : "instagram";
}

/** Per-platform hashtag count guidance. Convergent at 3-5 in 2026 —
 *  Instagram enforces 5 as a hard cap, others heavily downweight tag
 *  spam. Anything more than 5 hurts reach across all four platforms
 *  now. */
function platformHashtagGuidance(platform: string): string {
  switch (platform) {
    case "instagram":
      return (
        `- Produce EXACTLY 3-5 hashtags. Instagram enforces a hard cap of 5\n` +
        `  on posts and Reels (Dec 2025 policy update). More than 5 triggers\n` +
        `  the spam classifier and reduces reach.`
      );
    case "youtube":
      return (
        `- Produce 3-5 hashtags. YouTube Shorts downweights tag spam; the\n` +
        `  first 3 are what surfaces above the video title in the player.`
      );
    case "tiktok":
      return (
        `- Produce 3-5 trending-relevant hashtags. TikTok rewards specificity\n` +
        `  + a single trending/seasonal tag over volume.`
      );
    case "linkedin":
      return (
        `- Produce 3-5 broad professional hashtags. LinkedIn convention is\n` +
        `  light — overdoing it reads as unprofessional.`
      );
    default:
      return `- Produce 3-5 hashtags.`;
  }
}

/** Return the selected IdeaAngle from the piece's ideation state, or
 *  null. The selectedAngleId may point at an angle that's since been
 *  removed (defensive null on miss). */
function selectedIdeationAngle(piece: ContentPiece): IdeaAngle | null {
  const id = piece.ideation?.selectedAngleId;
  if (!id) return null;
  const found = piece.ideation?.angles?.find((a) => a.id === id);
  return found ?? null;
}

/** Resolve a pillarId to a `{ label, tone?, cta? }` projection. The
 *  two pillar data files (CONSUMER_PILLARS, CONTENT_PILLARS) have
 *  different shapes — this normalizes to a tiny shared subset so the
 *  prompt assembly doesn't branch on which source matched.
 *
 *  Returns null when the id matches neither. getPillarById falls back
 *  to goldGyan for unknown ids; we override that here by checking
 *  the returned object's id matches the input, so unknown ids skip
 *  the pillar block cleanly rather than producing a wrong-pillar
 *  caption. */
function resolvePillar(
  pillarId: string | null,
): { label: string; tone?: string; cta?: string } | null {
  if (!pillarId) return null;
  // CONSUMER_PILLARS uses kebab-case ids (gold-detective, etc.) and
  // exposes label / tone / cta directly.
  const consumer = getConsumerPillar(pillarId);
  if (consumer) {
    return {
      label: consumer.label,
      tone: consumer.tone,
      cta: consumer.cta,
    };
  }
  // CONTENT_PILLARS is keyed by camelCase (goldGyan, etc.) and uses
  // a different shape. getPillarById has a goldGyan fallback for
  // unknown ids — we verify the request matches before trusting it,
  // so a bogus pillarId doesn't produce a Gold Gyan caption silently.
  const jeweler = getPillarById(pillarId) as
    | { id?: string; name?: string; label?: string; tone?: string; cta?: string }
    | undefined;
  if (jeweler && jeweler.id === pillarId) {
    return {
      label: jeweler.label || jeweler.name || pillarId,
      tone: jeweler.tone,
      cta: jeweler.cta,
    };
  }
  return null;
}

/** Collect the transcript as a single string. Segments are joined
 *  with a single space — the AI doesn't need timestamps for caption
 *  writing, just the words. Falsy / missing transcript returns "". */
function collectTranscriptText(piece: ContentPiece): string {
  const segments = piece.masterFootage?.transcript?.segments;
  if (!Array.isArray(segments) || segments.length === 0) return "";
  return segments
    .map((s) => (typeof s?.text === "string" ? s.text.trim() : ""))
    .filter((t) => t.length > 0)
    .join(" ");
}

/** Cut at `max` chars without breaking a word. If the truncation
 *  point already lands on a space (clean boundary), keep the full
 *  `max` chars. If it lands inside a word, walk back to the last
 *  space before `max`. If there's no space at all in the budget
 *  (one giant token), return the hard slice to avoid an empty
 *  string. */
export function truncateAtWordBoundary(text: string, max: number): string {
  if (text.length <= max) return text;
  // lastIndexOf(" ", max) returns the largest index <= max where a
  // space sits. If `max` itself is a space position, we get `max`
  // back and slice(0, max) keeps the full budget exactly. If the cut
  // lands inside a word, we walk back to the previous space.
  const lastSpace = text.lastIndexOf(" ", max);
  if (lastSpace <= 0) return text.slice(0, max);
  return text.slice(0, lastSpace);
}
