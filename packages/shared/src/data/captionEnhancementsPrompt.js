// v0.16 — Caption Enhancements Planner.
//
// Phase 1's captionTrack-from-transcript produces one block per scene
// with a default emphasis (longest 4+ char word per scene). This pass
// asks the AI ONLY for editorial improvements:
//   - Per-word emphasis flags (override the default longest-word pick)
//   - Optional split suggestions for segments > 6 seconds (so a single
//     long segment becomes 2-3 caption blocks)
//
// The AI does NOT return caption TEXT or TIMING. Text comes from
// transcript verbatim. Timing comes from segment startMs/endMs (split
// suggestions provide split positions as relative-to-segment offsets,
// the consumer redistributes timing proportionally).
//
// Only meaningful when piece.masterFootage.transcript exists. Skipped
// pre-master.

const ENHANCEMENTS_DELIMITER = "===CAPTION_ENHANCEMENTS_JSON===";

/**
 * Build the caption enhancements prompt. Returns null if no transcript
 * exists (the orchestrator checks for null and skips the stage).
 *
 * @param {object} piece    ContentPiece — must carry masterFootage.transcript.segments
 * @param {object} [profile] Creator profile — provides niche / tone hints
 * @returns {string | null}
 */
export function buildCaptionEnhancementsPrompt(piece, profile) {
  const transcriptSegments = piece?.masterFootage?.transcript?.segments;
  if (!Array.isArray(transcriptSegments) || transcriptSegments.length === 0) {
    return null;
  }

  // Build the input table. One row per transcript segment. Words are
  // pre-split on whitespace so the AI's per-word boolean array length
  // can be validated against the actual word count.
  const inputRows = transcriptSegments.map((seg, i) => {
    const text = typeof seg?.text === "string" ? seg.text.trim() : "";
    const startMs = Number(seg?.startMs) || 0;
    const endMs = Number(seg?.endMs) || 0;
    const durationSec = Math.max(0, (endMs - startMs) / 1000);
    const words = text.length > 0 ? text.split(/\s+/) : [];
    return {
      segmentIndex: i,
      text,
      durationSec: Number(durationSec.toFixed(2)),
      words,
    };
  });

  const audience = piece?.brief?.audienceNote ?? profile?.audienceNote ?? "";
  const tone = piece?.brief?.toneNote ?? "";
  const niche = profile?.nicheId ?? "";

  return `You are a caption editor for a 9:16 short-form video reel. Each segment below is one block of spoken-word caption derived from the master video transcript. Your job is editorial: pick which words deserve emphasis, and (optionally) suggest splits for long segments so they read as 2 or 3 cleaner blocks.

You DO NOT return caption text or absolute timing. Text comes from the transcript verbatim. Timing comes from the segment startMs/endMs.

# Brief

- Audience: ${audience || "general"}
- Tone: ${tone || "default"}
- Niche: ${niche || "general"}
- Segment count: ${inputRows.length}

# Editorial rules

For EVERY segment:
  - Return an \`emphasis\` boolean array. Length MUST equal the segment's
    word count (\`words.length\`). true = emphasized, false = normal.
  - At most ONE emphasis per segment. Sometimes ZERO (clean rhythm beats
    emphasis-spam). Never two or more.
  - Numbers, names, brands, action verbs make the best emphasis picks.
    "STOP", "$1,000", "BRAND", "discovered" — those land. Articles,
    pronouns, conjunctions never get emphasized.

For LONG segments (durationSec > 6):
  - Consider returning a \`split\` array with 1-2 split points. Each
    point has \`afterWordIndex\` (the words.length-relative integer
    index AFTER which to split — e.g. afterWordIndex: 5 means
    split between word index 5 and word index 6) and \`atRelativeMs\`
    (the segment-relative ms where that word ends, used by the
    consumer to redistribute timing).
  - Only split on a clear topical pivot ("first… but then…",
    "we tried X, then we tried Y").
  - Don't split a segment whose duration is ≤ 6s.

For NORMAL segments (durationSec ≤ 6):
  - Set \`split\` to null.

# The data

Each row is one transcript segment. Words are pre-split on whitespace:

${JSON.stringify(inputRows, null, 2)}

# Output contract

Return ONLY a JSON array between the fences below. No prose, no markdown
fences, no commentary. Each element MUST have:

- segmentIndex — integer ≥ 0, matches a row above
- emphasis     — boolean[], length matches words.length of that row
- split        — null OR array of { afterWordIndex: int, atRelativeMs: int }

Example for ONE segment ("So we drove all night and finally found it" — 9 words, 4.2s):
{ "segmentIndex": 7, "emphasis": [false, false, false, false, false, false, true, false, false], "split": null }

Example for one LONG segment with a split ("First we tried the gold then we tried platinum and it changed everything" — 13 words, 7.1s):
{ "segmentIndex": 12, "emphasis": [false, false, false, false, true, false, false, false, false, false, false, false, false], "split": [{ "afterWordIndex": 4, "atRelativeMs": 2400 }] }

You may return FEWER entries than the input has rows (skip a segment
when its default behavior is fine — no emphasis change, no split
needed). The consumer falls back to the longest-4+-char-word default
for any unspecified segment.

Begin output below the fence:

${ENHANCEMENTS_DELIMITER}
`;
}

/** v0.16 — exposed for the parser; same delimiter both sides agree on. */
export const CAPTION_ENHANCEMENTS_DELIMITER_STRING = ENHANCEMENTS_DELIMITER;
