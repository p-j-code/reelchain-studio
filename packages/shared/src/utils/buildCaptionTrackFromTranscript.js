// v0.13.2 — Build a CaptionTrack from a master video transcript.
//
// Why this exists
// ───────────────
// The assembler asks the AI to compute caption-word timings from
// captionText + scene duration ("distribute evenly across the scene").
// That's wrong twice over:
//
//   1. Scene boundaries themselves came from the planned script timing
//      (Step 5), not from when words are actually spoken.
//   2. Within a scene, real speech is rarely uniform — pauses, emphasis,
//      breath cluster words, never "1 word every 0.4s".
//
// When a transcript exists, we have real segment timings. We can
// allocate each scene's words to the transcript segment(s) that overlap
// it and distribute the words within each segment proportionally to its
// real duration. Way closer to what was actually said than what the AI
// can guess.
//
// The output is a v0.12 CaptionTrack — same shape parseAssemblerOutput
// produces — so handleResult / handleChunkedAssembled can pass it
// straight to bakeTrackIntoHtml() to overwrite the AI's word-timing
// guesses with these real ones.

/**
 * @typedef {{ startMs: number, endMs: number, text: string }} TranscriptSegment
 *
 * @typedef {Object} BuilderScene
 * @property {string} id
 * @property {number} index           1-based
 * @property {string} treatment
 * @property {number} startSec        already-resolved (post-fit) scene start
 * @property {number} endSec
 * @property {string} captionText     the words to render (split on whitespace)
 *
 * @typedef {Object} CaptionWord
 * @property {string} id
 * @property {string} text
 * @property {number} startSec
 * @property {number} endSec
 * @property {boolean} emphasis
 *
 * @typedef {Object} CaptionBlock
 * @property {string} sceneId
 * @property {number} sceneIndex
 * @property {string} treatment
 * @property {CaptionWord[]} words
 *
 * @typedef {Object} CaptionTrack
 * @property {CaptionBlock[]} blocks
 * @property {boolean} hasPendingEdits
 */

/**
 * @param {BuilderScene[]} scenes
 * @param {TranscriptSegment[]} segments
 * @returns {CaptionTrack | null}
 *   Null if the inputs are insufficient (no scenes, no segments, or
 *   the scene caption texts are all empty).
 */
/**
 * v0.16 — caption-track builder with optional Phase-3 enhancements.
 *
 * @param {BuilderScene[]} scenes
 * @param {TranscriptSegment[]} segments
 * @param {Array<{ segmentIndex: number, emphasis: boolean[],
 *                 split: Array<{ afterWordIndex: number, atRelativeMs: number }> | null
 *               }>} [enhancements]
 *   Optional v0.16 caption-enhancement entries from the Phase-3
 *   planner. When supplied, per-word emphasis is overridden using
 *   each entry's `emphasis` array, indexed against the matching
 *   transcript segment's word list (NOT the scene block's word list,
 *   since one scene block can span multiple segments).
 *   Splits are NOT consumed in v0.16 by this function — the consumer
 *   handles segment-level splits separately because splitting changes
 *   the segment count, which changes scene→segment overlap math.
 *   For v0.16, splits are applied as a post-pass in the AssembleStep
 *   `buildLocalCaptionTrack` helper before this function is called
 *   (see comment there).
 *
 * @returns {CaptionTrack | null}
 *   Null if the inputs are insufficient (no scenes, no segments, or
 *   the scene caption texts are all empty).
 */
export function buildCaptionTrackFromTranscript(
  scenes,
  segments,
  enhancements,
) {
  if (!Array.isArray(scenes) || scenes.length === 0) return null;
  if (!Array.isArray(segments) || segments.length === 0) return null;

  const blocks = scenes.map((scene) => buildBlock(scene, segments));
  // If every block came back empty, no useful caption track to emit.
  const hasAnyWords = blocks.some((b) => b.words.length > 0);
  if (!hasAnyWords) return null;

  // v0.16 — apply Phase-3 enhancements (per-segment emphasis flags)
  // when present. The builder above tagged each emitted word with the
  // segmentIndex it came from; we walk that tagging to override the
  // default emphasis pick.
  if (Array.isArray(enhancements) && enhancements.length > 0) {
    applyEmphasisEnhancements(blocks, segments, enhancements);
  } else {
    // No enhancements supplied — still strip the provenance tags so
    // they don't leak into persisted state.
    for (const block of blocks) {
      for (const w of block.words) {
        delete w._segmentIndex;
        delete w._wordIndexInSegment;
      }
    }
  }

  return { blocks, hasPendingEdits: false };
}

/**
 * Build one caption block for a scene by:
 *   1. Finding all transcript segments whose [startMs, endMs] overlaps
 *      the scene's [startSec, endSec].
 *   2. Distributing the scene's captionText words across those segments
 *      proportionally to each segment's overlap duration.
 *   3. Emitting word-level timings from the segment slice each word
 *      occupies (uniform within a segment — sub-segment timing isn't
 *      available from segment-level Whisper output).
 */
function buildBlock(scene, segments) {
  const sceneStartSec = scene.startSec;
  const sceneEndSec = scene.endSec;
  const captionText =
    typeof scene.captionText === "string" ? scene.captionText.trim() : "";
  const words = captionText.length > 0 ? captionText.split(/\s+/) : [];

  if (words.length === 0) {
    return {
      sceneId: scene.id,
      sceneIndex: scene.index,
      treatment: scene.treatment,
      words: [],
    };
  }

  // Find overlapping segments + their overlap windows in seconds.
  // v0.16: keep `segmentIndex` so post-pass enhancements can look up
  // which segment each emitted word came from.
  const overlapping = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const segStart = seg.startMs / 1000;
    const segEnd = seg.endMs / 1000;
    const overlapStart = Math.max(sceneStartSec, segStart);
    const overlapEnd = Math.min(sceneEndSec, segEnd);
    if (overlapEnd > overlapStart) {
      overlapping.push({
        segmentIndex: i,
        segStart,
        segEnd,
        startSec: overlapStart,
        endSec: overlapEnd,
        durSec: overlapEnd - overlapStart,
      });
    }
  }

  // No overlap (e.g. scene falls in transcript silence) → distribute
  // words evenly across the scene window so we still emit something.
  if (overlapping.length === 0) {
    return {
      sceneId: scene.id,
      sceneIndex: scene.index,
      treatment: scene.treatment,
      words: distributeUniform(
        scene.id,
        scene.index,
        words,
        sceneStartSec,
        sceneEndSec,
      ),
    };
  }

  // Allocate words across overlapping segments proportionally to
  // each segment's overlap duration.
  // v0.16: also track each allocation's offset INTO the segment's
  // own word list, so the per-segment enhancement post-pass can map
  // emphasis booleans (indexed by segment word) onto the emitted
  // block words. The offset accounts for cases where a segment is
  // shared across scenes (e.g. the same segment overlaps scene A's
  // tail and scene B's head — scene A gets words [0..N), scene B
  // gets words [N..end)).
  const totalOverlap = overlapping.reduce((acc, o) => acc + o.durSec, 0);
  const allocations = [];
  let allocated = 0;
  overlapping.forEach((o, i) => {
    const share =
      i === overlapping.length - 1
        ? words.length - allocated
        : Math.round((o.durSec / totalOverlap) * words.length);
    const wordCount = Math.max(0, Math.min(share, words.length - allocated));
    // segmentWordOffset: where in segment's own word list this
    // allocation's words START. Best-effort estimate based on the
    // overlap window's position relative to the segment's full span.
    // segmentWordCount: total words in the segment (for proportional
    // mapping from this allocation's wordCount back to segment indices).
    const segWords = (segments[o.segmentIndex]?.text ?? "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const segDur = Math.max(0.001, o.segEnd - o.segStart);
    const fracStart = (o.startSec - o.segStart) / segDur;
    const segmentWordOffset = Math.max(
      0,
      Math.min(segWords.length, Math.round(fracStart * segWords.length)),
    );
    allocations.push({
      ...o,
      wordCount,
      segmentWordCount: segWords.length,
      segmentWordOffset,
    });
    allocated += wordCount;
  });
  // If rounding left words unallocated (e.g. all segments rounded down),
  // dump the residue into the last allocation.
  if (allocated < words.length && allocations.length > 0) {
    allocations[allocations.length - 1].wordCount +=
      words.length - allocated;
  }

  // Within each allocation, distribute its assigned words uniformly
  // across the segment's time window.
  const wordObjs = [];
  let wordIdx = 0;
  for (const alloc of allocations) {
    if (alloc.wordCount === 0) continue;
    const stepSec = alloc.durSec / alloc.wordCount;
    for (let k = 0; k < alloc.wordCount; k++) {
      const startSec = alloc.startSec + k * stepSec;
      const endSec = Math.min(alloc.endSec, startSec + Math.max(stepSec, 0.08));
      // v0.16: compute wordIndexInSegment by mapping this word's
      // position within the allocation back into the segment's own
      // word list. Proportional when alloc.wordCount and
      // alloc.segmentWordCount differ (e.g. captionText is shorter
      // than the segment text because the user typed a distilled
      // caption). The mapping is best-effort — emphasis is editorial,
      // not life-critical, so a one-or-two-word drift on a long
      // segment is acceptable.
      let wordIndexInSegment = -1;
      if (alloc.segmentWordCount > 0 && alloc.wordCount > 0) {
        const fracInAlloc = alloc.wordCount === 1 ? 0 : k / alloc.wordCount;
        // The allocation covers `wordCount` block-words drawn from
        // (proportionally) `wordCount` segment-word slots starting at
        // segmentWordOffset. When wordCount === segmentWordCount the
        // mapping is identity; when they differ we proportionally
        // scale.
        const segmentWordsInAlloc =
          alloc.wordCount === alloc.segmentWordCount
            ? alloc.segmentWordCount
            : Math.max(
                1,
                Math.round(
                  alloc.segmentWordCount * (alloc.durSec / Math.max(0.001, alloc.segEnd - alloc.segStart)),
                ),
              );
        wordIndexInSegment = Math.min(
          alloc.segmentWordCount - 1,
          alloc.segmentWordOffset + Math.floor(fracInAlloc * segmentWordsInAlloc),
        );
      }
      wordObjs.push({
        id: `s${scene.index}w${wordIdx + 1}`,
        text: words[wordIdx],
        startSec: round2(startSec),
        endSec: round2(endSec),
        emphasis: false,
        // v0.16 — provenance tags consumed by applyEmphasisEnhancements.
        // Non-enumerable would be cleaner but JSDoc + Zustand persist
        // happily ignore unknown CaptionWord fields.
        _segmentIndex: alloc.segmentIndex,
        _wordIndexInSegment: wordIndexInSegment,
      });
      wordIdx++;
    }
  }

  // Pick one emphasis word per scene — the longest 4+ char word in the
  // caption (matches the v0.12 default heuristic).
  if (wordObjs.length > 0) {
    let bestIdx = 0;
    let bestLen = 0;
    wordObjs.forEach((w, i) => {
      const stripped = w.text.replace(/[^\p{L}\p{N}]/gu, "");
      if (stripped.length >= 4 && stripped.length > bestLen) {
        bestLen = stripped.length;
        bestIdx = i;
      }
    });
    wordObjs[bestIdx].emphasis = true;
  }

  return {
    sceneId: scene.id,
    sceneIndex: scene.index,
    treatment: scene.treatment,
    words: wordObjs,
  };
}

function distributeUniform(sceneId, sceneIndex, words, startSec, endSec) {
  const step = Math.max(0.08, (endSec - startSec) / words.length);
  return words.map((w, i) => {
    const ws = startSec + i * step;
    return {
      id: `s${sceneIndex}w${i + 1}`,
      text: w,
      startSec: round2(ws),
      endSec: round2(Math.min(endSec, ws + step)),
      emphasis: false,
    };
  });
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * v0.16 — Apply Phase-3 caption-enhancement emphasis flags to an
 * already-built CaptionTrack.
 *
 * The builder above tags each emitted word with `_segmentIndex` and
 * `_wordIndexInSegment` (best-effort proportional mapping). This
 * post-pass walks each enhancement, finds the matching tagged words,
 * and overrides their `emphasis` boolean. After applying, strips the
 * underscore-prefixed provenance tags so they don't leak into
 * persisted state.
 *
 * Mismatched word-count enhancements (AI returns 5 booleans for a
 * 6-word segment) are dropped entirely with no override applied —
 * better to keep the longest-word default than guess wrong.
 *
 * @param {CaptionBlock[]} blocks
 * @param {TranscriptSegment[]} segments
 * @param {CaptionEnhancement[]} enhancements
 */
function applyEmphasisEnhancements(blocks, segments, enhancements) {
  // Index enhancements by segmentIndex for O(1) lookup.
  const byIdx = new Map();
  for (const e of enhancements) {
    if (
      typeof e?.segmentIndex !== "number" ||
      !Array.isArray(e.emphasis)
    ) {
      continue;
    }
    // Validate emphasis length against segment word count.
    const seg = segments[e.segmentIndex];
    if (!seg) continue;
    const segWordCount = (seg.text ?? "")
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
    if (e.emphasis.length !== segWordCount) {
      // Drop silently — caller (parser) already warned.
      continue;
    }
    byIdx.set(e.segmentIndex, e);
  }

  if (byIdx.size > 0) {
    // For every enhancement, walk every block looking for matching
    // tagged words. Then clear the per-block longest-word default
    // for the affected blocks so the AI's pick is the only emphasis
    // (rule: at most one emphasis per block).
    const blocksTouched = new Set();
    for (const block of blocks) {
      for (const w of block.words) {
        const segIdx = w._segmentIndex;
        const enh = byIdx.get(segIdx);
        if (!enh) continue;
        const wis = w._wordIndexInSegment;
        if (typeof wis !== "number" || wis < 0 || wis >= enh.emphasis.length) {
          continue;
        }
        // Override. Note: explicit assign — emphasis was set to
        // `false` initially OR `true` by the longest-word default.
        // The AI's per-word boolean wins.
        if (enh.emphasis[wis] === true) {
          // Clear any previously-set default on the same block, so
          // we honour "at most one emphasis per block" even when the
          // longest-word default already chose a different word.
          if (!blocksTouched.has(block)) {
            for (const ww of block.words) ww.emphasis = false;
            blocksTouched.add(block);
          }
          w.emphasis = true;
        } else if (blocksTouched.has(block)) {
          // Block was already flipped clear; explicit false stays.
          w.emphasis = false;
        }
        // else: no override — keep the longest-word default.
      }
    }
  }

  // Strip provenance tags so they don't leak into persisted state.
  for (const block of blocks) {
    for (const w of block.words) {
      delete w._segmentIndex;
      delete w._wordIndexInSegment;
    }
  }
}
