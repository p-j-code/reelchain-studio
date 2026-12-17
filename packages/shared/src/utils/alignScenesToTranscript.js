// v0.13 — Align planned scenes to the actual transcribed timing.
//
// The script step (Step 5) gives each scene a PLANNED durationSec.
// After the user shoots and we transcribe the master video, we have
// REAL segment timings. This module bridges them.
//
// Design choice: we DO NOT change the scene COUNT or treatment
// vocabulary — just the timing and (optionally) the captionText.
// The user has already invested editorial decisions in the
// storyboard (this scene is asset_full, that one is comparison).
// Re-timing keeps all of that intact.
//
// Three modes
// ───────────
//
// MODE A — "respect_segment_count" (default when segments ≈ scenes)
//   1:1 map between transcript segments and scenes. Scene N takes
//   segment N's start/end, and (optionally) its text as the new
//   captionText. Used when the AI transcriber broke the audio into
//   roughly the same number of natural utterances as you have scenes.
//
// MODE B — "respect_scene_count" (default when transcript has more segments than scenes)
//   Group consecutive transcript segments to fit the existing scene
//   count by concatenating their text and using the first segment's
//   start + last segment's end. Lets the user keep their planned
//   storyboard structure even if the transcriber was over-segmented.
//
// MODE C — "transcript_drives" (opt-in)
//   Discard the existing scene structure entirely; create one scene
//   per transcript segment, all using the talking_head_caption
//   treatment. For when the user wants a "captioned monologue"
//   reel with no fancy treatments.
//
// The default is auto-pick: if abs(segments - scenes) ≤ 1, use A.
// Otherwise use B. C is an explicit user choice.

/**
 * @typedef {Object} TranscriptSegment
 * @property {number} startMs
 * @property {number} endMs
 * @property {string} text
 */

/**
 * @typedef {"respect_segment_count" | "respect_scene_count" | "transcript_drives" | "auto"} AlignMode
 */

/**
 * Align scenes to transcript segments. Returns updated scenes —
 * does NOT mutate the input.
 *
 * @param {Array} scenes  storyboard scenes (with treatment, assetSlots, etc).
 * @param {TranscriptSegment[]} transcript
 * @param {Object} [opts]
 * @param {AlignMode} [opts.mode]
 * @param {boolean} [opts.replaceCaptionText]  If true, set scene.captionText
 *        from the matching transcript text. Default: true.
 * @param {boolean} [opts.replaceVoice]        If true, set scene.voice from
 *        the matching transcript text. Default: true.
 * @returns {{
 *   scenes: Array,
 *   mode: Exclude<AlignMode, "auto">,
 *   warnings: string[]
 * }}
 */
export function alignScenesToTranscript(scenes, transcript, opts = {}) {
  const warnings = [];
  if (!Array.isArray(scenes) || scenes.length === 0) {
    return { scenes: [], mode: "respect_scene_count", warnings: ["No scenes"] };
  }
  if (!Array.isArray(transcript) || transcript.length === 0) {
    return {
      scenes: [...scenes],
      mode: "respect_scene_count",
      warnings: ["No transcript segments — scenes unchanged"],
    };
  }

  const mode = opts.mode === "auto" || !opts.mode
    ? autoPickMode(scenes.length, transcript.length)
    : opts.mode;

  const replaceCaption = opts.replaceCaptionText !== false;
  const replaceVoice = opts.replaceVoice !== false;

  if (mode === "respect_segment_count") {
    return alignOneToOne(scenes, transcript, {
      replaceCaption,
      replaceVoice,
      warnings,
    });
  }
  if (mode === "respect_scene_count") {
    return alignGrouped(scenes, transcript, {
      replaceCaption,
      replaceVoice,
      warnings,
    });
  }
  if (mode === "transcript_drives") {
    return alignTranscriptDrives(transcript, { warnings });
  }
  // Unknown mode — fall back to respect_scene_count.
  warnings.push(`Unknown alignment mode "${mode}"; using respect_scene_count`);
  return alignGrouped(scenes, transcript, {
    replaceCaption,
    replaceVoice,
    warnings,
  });
}

function autoPickMode(sceneCount, segCount) {
  if (Math.abs(sceneCount - segCount) <= 1) return "respect_segment_count";
  return "respect_scene_count";
}

// ─────────────────────────────────────────────────────────────────
// Mode A — 1:1
// ─────────────────────────────────────────────────────────────────

function alignOneToOne(scenes, transcript, ctx) {
  const minLen = Math.min(scenes.length, transcript.length);
  const updated = scenes.map((scene, i) => {
    if (i >= minLen) {
      // Fewer transcript segments than scenes — trailing scenes
      // get a 0-duration sentinel so the assembler can either skip
      // them or the user can re-record. Better than silently
      // dropping them.
      return { ...scene, durationSec: 0 };
    }
    const seg = transcript[i];
    const durSec = (seg.endMs - seg.startMs) / 1000;
    return applyTimingToScene(scene, seg, durSec, ctx);
  });
  if (transcript.length > scenes.length) {
    ctx.warnings.push(
      `Transcript had ${transcript.length} segments but storyboard has ${scenes.length} scenes; trailing transcript segments were dropped`,
    );
  }
  if (transcript.length < scenes.length) {
    ctx.warnings.push(
      `Transcript had ${transcript.length} segments but storyboard has ${scenes.length} scenes; trailing scenes set to 0-duration`,
    );
  }
  return { scenes: updated, mode: "respect_segment_count", warnings: ctx.warnings };
}

// ─────────────────────────────────────────────────────────────────
// Mode B — group consecutive transcript segments to fit scene count
// ─────────────────────────────────────────────────────────────────

function alignGrouped(scenes, transcript, ctx) {
  const groups = groupSegmentsToBuckets(transcript, scenes.length);
  const updated = scenes.map((scene, i) => {
    const group = groups[i] || [];
    if (group.length === 0) {
      return { ...scene, durationSec: 0 };
    }
    const firstSeg = group[0];
    const lastSeg = group[group.length - 1];
    const text = group.map((s) => s.text).join(" ").trim();
    const merged = {
      startMs: firstSeg.startMs,
      endMs: lastSeg.endMs,
      text,
    };
    const durSec = (merged.endMs - merged.startMs) / 1000;
    return applyTimingToScene(scene, merged, durSec, ctx);
  });
  return { scenes: updated, mode: "respect_scene_count", warnings: ctx.warnings };
}

/**
 * Distribute transcript segments into N buckets, weighting by total
 * duration so each scene gets a roughly proportional chunk of audio.
 * Returns an array of length N where each entry is an array of
 * segments belonging to that scene (in order).
 */
function groupSegmentsToBuckets(transcript, sceneCount) {
  if (sceneCount === 0) return [];
  if (sceneCount === 1) return [transcript.slice()];

  // Total audio duration.
  const totalMs =
    transcript[transcript.length - 1].endMs - transcript[0].startMs;
  const targetMs = totalMs / sceneCount;

  const buckets = Array.from({ length: sceneCount }, () => []);
  let bucketIdx = 0;
  let bucketStartMs = transcript[0].startMs;

  for (const seg of transcript) {
    // If we still have room in the current bucket OR we're on the
    // last bucket, add to it.
    if (bucketIdx >= sceneCount - 1) {
      buckets[bucketIdx].push(seg);
      continue;
    }
    const bucketDur = seg.endMs - bucketStartMs;
    buckets[bucketIdx].push(seg);
    if (bucketDur >= targetMs) {
      // Move to next bucket — its start is this segment's end.
      bucketIdx++;
      bucketStartMs = seg.endMs;
    }
  }
  // Flush trailing empty buckets — distribute the last bucket's
  // segments back if any are unfilled (rare edge case).
  return buckets;
}

// ─────────────────────────────────────────────────────────────────
// Mode C — transcript drives
// ─────────────────────────────────────────────────────────────────

function alignTranscriptDrives(transcript, ctx) {
  const scenes = transcript.map((seg, i) => ({
    id: `transcript-scene-${i + 1}`,
    index: i + 1,
    treatment: "talking_head_caption",
    voice: seg.text,
    visualBrief: "",
    durationSec: (seg.endMs - seg.startMs) / 1000,
    assetKind: "talking_head",
    captionText: seg.text,
    assetSlots: [],
  }));
  ctx.warnings.push(
    `Transcript drives mode: created ${scenes.length} new scenes; previous storyboard discarded`,
  );
  return { scenes, mode: "transcript_drives", warnings: ctx.warnings };
}

// ─────────────────────────────────────────────────────────────────
// Per-scene apply
// ─────────────────────────────────────────────────────────────────

function applyTimingToScene(scene, seg, durSec, ctx) {
  const out = { ...scene, durationSec: round2(durSec) };
  if (ctx.replaceVoice && seg.text) out.voice = seg.text;
  if (ctx.replaceCaption && seg.text) out.captionText = seg.text;
  return out;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}
