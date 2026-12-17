// v0.12 — Parser for the AI assembler's output.
//
// v0.14 SOURCE-OF-TRUTH SHIFT: The AI no longer emits a CaptionTrack.
// Captions are now an overlay-only React layer derived from the master
// transcript (or a script-line draft when no transcript exists). This
// module retains its v0.12 signature so the rest of AssembleStep can
// keep calling parseAssemblerOutput(rawAi); it just always returns
// captionTrack: null and a single warning. Callers in v0.14 ignore the
// captionTrack field and build the track separately via
// buildCaptionTrackFromTranscript / buildCaptionTrackFromScript.
//
// The legacy ===CAPTION_TRACK_JSON=== delimiter is still tolerated on
// input — if an old AI run produces it, we strip it from the HTML so
// the iframe doesn't render the literal delimiter as visible text. We
// just don't parse the JSON anymore.
//
// Pure module — no DOM, no React, no I/O. Safe to call from anywhere.

const CAPTION_TRACK_DELIMITER = "===CAPTION_TRACK_JSON===";

/**
 * Parse the AI assembler's output. v0.14: always returns captionTrack=null;
 * only the HTML half is used. The legacy delimiter (if present) is stripped
 * from the HTML so the iframe doesn't render it.
 *
 * @param {unknown} rawOutput  The full response string from the AI.
 * @returns {{
 *   html: string,
 *   captionTrack: import("../types.js").CaptionTrack | null,
 *   warnings: string[],
 * }}
 */
export function parseAssemblerOutput(rawOutput) {
  const warnings = [];
  if (typeof rawOutput !== "string") {
    return {
      html: "",
      captionTrack: null,
      warnings: ["Empty or non-string AI output"],
    };
  }

  const delimIndex = rawOutput.indexOf(CAPTION_TRACK_DELIMITER);
  if (delimIndex === -1) {
    return {
      html: rawOutput,
      captionTrack: null,
      warnings: [],
    };
  }

  // v0.14: legacy delimiter present (older AI run still following the
  // v0.12 contract). Strip everything from the delimiter onward — the
  // caption track is derived from the transcript now, not the AI.
  const html = rawOutput.slice(0, delimIndex).trim();
  warnings.push(
    "Legacy ===CAPTION_TRACK_JSON=== delimiter detected in AI output; " +
      "ignored (v0.14 derives captions from transcript, not AI).",
  );
  return { html, captionTrack: null, warnings };
}

// ── Legacy migration: derive a CaptionTrack from baked HTML ─────────
//
// For pieces generated before v0.12 the AI didn't emit a CaptionTrack
// JSON — there's only the baked HTML. Rather than force the user to
// regenerate, we walk the HTML and reconstruct a track by scanning for
// `<div class="scene scene-N" data-start="X" data-end="Y">…<span class="word">…</span>`
// patterns. Word timings are distributed evenly across the scene
// window. Used as a fallback only; called lazily by the AssembleStep
// when piece.captionTrack is undefined but piece.assembledReel.html
// exists.
//
// Regex-based intentionally — no jsdom in shared, and the HTML we're
// parsing is our own output (not arbitrary user input), so the regex
// surface is stable.

const SCENE_BLOCK_RE =
  /<div class="scene scene-(\d+)"[^>]*data-start="([^"]*)"[^>]*data-end="([^"]*)"[^>]*data-treatment="([^"]*)"[^>]*>([\s\S]*?)<\/div>\s*(?=<div class="scene |<div class="controls"|<\/div>\s*<script)/gi;

const WORD_SPAN_RE =
  /<span class="word(?:\s+emphasis)?"[^>]*>([\s\S]*?)<\/span>/gi;

const EMPHASIS_WORD_RE = /<span class="word\s+emphasis"[^>]*>/i;

/**
 * Derive a CaptionTrack from baked HTML when the AI didn't emit a
 * track. Used for v0.11 piece migration (best-effort).
 *
 * @param {string} html
 * @returns {import("../types.js").CaptionTrack | null}
 *   null if no scene blocks could be parsed (HTML malformed or empty).
 */
export function deriveCaptionTrackFromHtml(html) {
  if (typeof html !== "string" || html.length === 0) return null;

  const blocks = [];
  // Reset regex state — `g` flag carries lastIndex across calls.
  SCENE_BLOCK_RE.lastIndex = 0;
  let match;
  while ((match = SCENE_BLOCK_RE.exec(html)) !== null) {
    const sceneIndex = parseInt(match[1], 10);
    const startSec = parseFloat(match[2]);
    const endSec = parseFloat(match[3]);
    const treatment = match[4];
    const sceneInner = match[5];

    if (
      !isFinite(sceneIndex) ||
      !isFinite(startSec) ||
      !isFinite(endSec) ||
      endSec <= startSec
    ) {
      continue;
    }

    const words = extractWordsFromSceneHtml(
      sceneInner,
      sceneIndex,
      startSec,
      endSec,
    );
    if (words.length === 0) continue;

    blocks.push({
      sceneId: `scene-${sceneIndex}`,
      sceneIndex,
      treatment,
      words,
    });
  }

  if (blocks.length === 0) return null;
  // Sort by sceneIndex so the track is canonical even if the regex
  // happened to match out of order (it shouldn't, but defensive).
  blocks.sort((a, b) => a.sceneIndex - b.sceneIndex);

  const now = new Date().toISOString();
  return {
    generatedAt: now,
    appliedAt: now,
    hasPendingEdits: false,
    blocks,
  };
}

/**
 * Walk a scene's inner HTML and extract <span class="word">…</span>
 * instances, distributing their start/end timestamps evenly across the
 * scene window. The first word starts at sceneStart; each subsequent
 * word starts (sceneDuration / wordCount) later.
 *
 * @param {string} sceneInner
 * @param {number} sceneIndex
 * @param {number} sceneStart  reel-relative start time (seconds)
 * @param {number} sceneEnd    reel-relative end time (seconds)
 * @returns {import("../types.js").CaptionWord[]}
 */
function extractWordsFromSceneHtml(sceneInner, sceneIndex, sceneStart, sceneEnd) {
  const rawWords = [];
  WORD_SPAN_RE.lastIndex = 0;
  let m;
  while ((m = WORD_SPAN_RE.exec(sceneInner)) !== null) {
    const fullTag = m[0];
    const inner = m[1];
    const text = decodeHtmlEntities(stripInnerTags(inner)).trim();
    if (text.length === 0) continue;
    rawWords.push({
      text,
      emphasis: EMPHASIS_WORD_RE.test(fullTag),
    });
  }
  if (rawWords.length === 0) return [];

  const sceneDuration = Math.max(0.1, sceneEnd - sceneStart);
  // Pin the per-word slot duration to ~80ms (matches the assembler's
  // wordRevealMs default) but cap at sceneDuration / N so we don't run
  // past the scene window.
  const slotDuration = Math.min(0.08, sceneDuration / Math.max(1, rawWords.length));
  return rawWords.map((rw, i) => {
    const startSec = sceneStart + i * (sceneDuration / rawWords.length);
    return {
      id: `s${sceneIndex}w${i + 1}`,
      text: rw.text,
      startSec,
      endSec: startSec + slotDuration,
      emphasis: rw.emphasis,
    };
  });
}

/**
 * Strip nested HTML tags from a word's inner content (e.g.
 * <span class="word"><em>foo</em></span> → "foo"). Tags inside word
 * spans are unusual in our assembler output but happen rarely.
 *
 * @param {string} s
 * @returns {string}
 */
function stripInnerTags(s) {
  return s.replace(/<[^>]*>/g, "");
}

/**
 * Decode the small set of HTML entities the bake step emits.
 *
 * @param {string} s
 * @returns {string}
 */
function decodeHtmlEntities(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}
