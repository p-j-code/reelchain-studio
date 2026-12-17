// v0.14 — Build a draft CaptionTrack from script lines.
//
// Used when no master transcript exists yet (the common pre-recording
// state — user is still planning). Splits each script line's `voice`
// into ~3-5 word groups distributed evenly across the line's
// durationSec, so the user sees realistic caption flow during
// preview before they shoot.
//
// The result is marked `isDraft: true`. The moment a master
// transcript becomes available, the calling code REPLACES (not
// merges) this draft with a transcript-derived track.
//
// Pure module — no DOM, no React, no I/O.

/**
 * @typedef {Object} ScriptLineLike
 * @property {string} id
 * @property {string} voice
 * @property {number} durationSec
 *
 * @typedef {Object} SceneLike
 * @property {string} id
 * @property {number} index
 * @property {string} treatment
 * @property {string} [captionText]
 * @property {number} durationSec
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
 * @property {string} generatedAt
 * @property {boolean} hasPendingEdits
 * @property {boolean} [isDraft]
 * @property {CaptionBlock[]} blocks
 */

/**
 * Build a draft CaptionTrack from script lines. Each scene block uses
 * either the scene's captionText (preferred) or — falling back — the
 * matching script line's voice text.
 *
 * @param {SceneLike[]} scenes  Scenes with resolved durations.
 * @param {ScriptLineLike[]} [scriptLines]  Optional, used for voice fallback.
 * @returns {CaptionTrack | null}
 */
export function buildCaptionTrackFromScript(scenes, scriptLines = []) {
  if (!Array.isArray(scenes) || scenes.length === 0) return null;

  let cursor = 0;
  const blocks = [];

  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i] || {};
    const durationSec = Number(scene.durationSec) || 0;
    const sceneStart = cursor;
    const sceneEnd = sceneStart + durationSec;
    cursor = sceneEnd;

    // Pick the text source: scene caption text first, then matching
    // script-line voice (by index — script and storyboard are 1:1 in
    // typical Reelchain flows but defensively bounded).
    const captionText = pickCaptionText(scene, scriptLines, i);
    const words = (captionText || "")
      .split(/\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    if (words.length === 0) {
      blocks.push({
        sceneId: scene.id || `scene-${i + 1}`,
        sceneIndex: scene.index || i + 1,
        treatment: scene.treatment || "talking_head_caption",
        words: [],
      });
      continue;
    }

    // Distribute evenly across the scene window. Pin per-word reveal
    // duration to ~80ms so the visible animation matches the
    // CaptionTemplate.wordRevealMs default — but cap at sceneDuration/N.
    const slotDuration = Math.max(
      0.08,
      Math.min(0.25, durationSec / Math.max(1, words.length)),
    );
    const stepSec = durationSec / Math.max(1, words.length);

    const wordObjs = words.map((text, wIdx) => {
      const wStart = sceneStart + wIdx * stepSec;
      const wEnd = Math.min(sceneEnd, wStart + slotDuration);
      return {
        id: `s${scene.index || i + 1}w${wIdx + 1}`,
        text,
        startSec: round2(wStart),
        endSec: round2(wEnd),
        emphasis: false,
      };
    });

    // Pick one emphasis word — longest 4+ char word (matches the
    // transcript-driven builder's heuristic for visual continuity).
    let bestIdx = 0;
    let bestLen = 0;
    wordObjs.forEach((w, idx) => {
      const stripped = w.text.replace(/[^\p{L}\p{N}]/gu, "");
      if (stripped.length >= 4 && stripped.length > bestLen) {
        bestLen = stripped.length;
        bestIdx = idx;
      }
    });
    if (wordObjs[bestIdx]) wordObjs[bestIdx].emphasis = true;

    blocks.push({
      sceneId: scene.id || `scene-${i + 1}`,
      sceneIndex: scene.index || i + 1,
      treatment: scene.treatment || "talking_head_caption",
      words: wordObjs,
    });
  }

  // If every block came back empty, no useful track to emit.
  if (!blocks.some((b) => b.words.length > 0)) return null;

  return {
    generatedAt: new Date().toISOString(),
    hasPendingEdits: false,
    isDraft: true,
    blocks,
  };
}

function pickCaptionText(scene, scriptLines, i) {
  if (typeof scene.captionText === "string" && scene.captionText.trim().length > 0) {
    return scene.captionText.trim();
  }
  const line = Array.isArray(scriptLines) ? scriptLines[i] : null;
  if (line && typeof line.voice === "string" && line.voice.trim().length > 0) {
    return line.voice.trim();
  }
  return "";
}

function round2(n) {
  return Math.round(n * 100) / 100;
}
