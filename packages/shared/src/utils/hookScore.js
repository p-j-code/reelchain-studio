// Phase 10.2 — Hook System
// See CHANGELOG_PHASE10_V3.md §10.2.5.1
//
// hookScore.js — deterministic, side-effect-free hook scoring.
//
// Per-spec weights (EXACT, do not tune without bumping a phase):
//
//   +25  captionOnFrame1     captionTrack.enabled && words[0].startMs ≤ 80ms
//   +25  durationOk          1200 ≤ resolved-duration-ms ≤ 1800
//   +25  motionOrFace        template.visualHint splits on "|" and at
//                            least one trimmed token is in the
//                            VISUAL_HINT_MOTION_OR_FACE_ENUM (8 values)
//   +25  keywordHit          hook text contains any value from
//                            template.keywordHits (case-insensitive
//                            substring), OR contains any digit 0-9,
//                            OR contains "%", OR contains "?"
//   -25  blacklistedOpener   matches HOOK_OPENER_BLACKLIST
//
// Range: [-25, +100], clamped to [0, 100]. Threshold for "ready" = 70.
//
// CORRECTED in Phase 10.2 follow-up (replaces the prior session's drift):
//   - Duration window 1200-1800 (was 1500-6000).
//   - motionOrFace is now driven by the template's visualHint via
//     hookScene.hookScene.templateId → HOOK_TEMPLATES[id].visualHint,
//     not by scene composition + asset type.
//   - keywordHit is now driven by template.keywordHits, not the deleted
//     HOOK_VALUE_WORDS curated list. Numbers / "%" / "?" still
//     short-circuit globally per spec.

import {
  HOOK_TEMPLATES,
  HOOK_DURATION_RANGE_MS,
  VISUAL_HINT_MOTION_OR_FACE_ENUM,
  isBlacklistedOpener,
} from "../data/hookTemplates.js";

export const HOOK_SCORE_THRESHOLD = 70;
export const HOOK_SCORE_MAX = 100;
export const HOOK_SCORE_MIN = 0;

// Frame-1 budget: at 30fps, frame 1 ends at ~33ms. We allow up to 80ms
// (≈ frame 2 boundary) to account for Whisper alignment jitter — anything
// tighter risks false negatives from harmless rounding error. Spec §10.2.5.1
// quotes "<= 80" verbatim.
const FRAME_1_MAX_MS = 80;

const [HOOK_DURATION_MIN_MS, HOOK_DURATION_MAX_MS] = HOOK_DURATION_RANGE_MS;

// Build a lookup map for O(1) template resolution. Done at module load
// so the score function stays branch-free on the hot path.
const _TEMPLATE_BY_ID = (() => {
  const m = new Map();
  for (const t of HOOK_TEMPLATES) m.set(t.id, t);
  return m;
})();

// Pre-compute a Set of motion/face enum values for O(1) membership tests.
const _MOTION_FACE_SET = new Set(VISUAL_HINT_MOTION_OR_FACE_ENUM);

/**
 * Compute the score breakdown for a hook scene.
 *
 * @param {object} hookScene  the scene object with isHook=true. Reads
 *                            hookScene.text, hookScene.captionTrack,
 *                            hookScene.durationMs / .duration / .time,
 *                            hookScene.hookScene.templateId.
 * @param {object} [piece]    reserved for future per-piece thresholds.
 * @returns {{score:number, breakdown:object, flags:object,
 *            ready:boolean, threshold:number, rawScore:number}}
 */
export function computeHookScore(hookScene, piece = null) {
  const breakdown = {
    captionOnFrame1: 0,
    motionOrFace: 0,
    durationOk: 0,
    keywordHit: 0,
    blacklistedOpener: 0,
  };
  const flags = {
    captionOnFrame1: false,
    motionOrFace: false,
    durationOk: false,
    keywordHit: false,
    blacklistedOpener: false,
    blacklistMatch: null,
    templateFound: false,
  };

  if (!hookScene || typeof hookScene !== "object") {
    return {
      score: 0,
      breakdown,
      flags,
      ready: false,
      threshold: HOOK_SCORE_THRESHOLD,
      rawScore: 0,
    };
  }

  const ct = hookScene.captionTrack || null;
  const hookText = hookScene.text || ct?.text || hookScene.script || "";

  // Resolve the template by id. The templateId lives on the nested
  // hookScene metadata object (see selectHookVariant reducer). When the
  // outer scene IS the metadata (some test inputs flatten the shape),
  // accept that too — keeps the function tolerant of both.
  const templateId =
    hookScene.hookScene?.templateId ||
    hookScene.templateId ||
    null;
  const template = templateId ? _TEMPLATE_BY_ID.get(templateId) || null : null;
  flags.templateFound = !!template;

  // ---- 1. captionOnFrame1 (+25) ----
  if (
    ct &&
    ct.enabled === true &&
    Array.isArray(ct.words) &&
    ct.words.length > 0 &&
    typeof ct.words[0].startMs === "number" &&
    ct.words[0].startMs <= FRAME_1_MAX_MS
  ) {
    breakdown.captionOnFrame1 = 25;
    flags.captionOnFrame1 = true;
  }

  // ---- 2. durationOk (+25) ----
  // 1200 ≤ resolved duration ≤ 1800 ms per spec.
  const durationMs = _resolveHookDurationMs(hookScene);
  if (durationMs >= HOOK_DURATION_MIN_MS && durationMs <= HOOK_DURATION_MAX_MS) {
    breakdown.durationOk = 25;
    flags.durationOk = true;
  }

  // ---- 3. motionOrFace (+25) ----
  // Lookup: templateId → template.visualHint → split on "|" → check any
  // trimmed token against VISUAL_HINT_MOTION_OR_FACE_ENUM. When no
  // template is resolved, this is 0 (graceful degradation).
  if (template && typeof template.visualHint === "string") {
    const tokens = template.visualHint
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.some((tok) => _MOTION_FACE_SET.has(tok))) {
      breakdown.motionOrFace = 25;
      flags.motionOrFace = true;
    }
  }

  // ---- 4. keywordHit (+25) ----
  // Three short-circuits regardless of template:
  //   - any digit 0–9 anywhere in text
  //   - any "%" character
  //   - any "?" character
  // Otherwise: case-insensitive substring match against
  // template.keywordHits.
  if (hookText) {
    if (
      /[0-9]/.test(hookText) ||
      hookText.includes("%") ||
      hookText.includes("?")
    ) {
      breakdown.keywordHit = 25;
      flags.keywordHit = true;
    } else if (template && Array.isArray(template.keywordHits)) {
      const lower = hookText.toLowerCase();
      for (const kw of template.keywordHits) {
        if (typeof kw === "string" && kw.length > 0) {
          if (lower.includes(kw.toLowerCase())) {
            breakdown.keywordHit = 25;
            flags.keywordHit = true;
            break;
          }
        }
      }
    }
  }

  // ---- 5. blacklistedOpener (-25) ----
  const blacklistedMatch = isBlacklistedOpener(hookText);
  if (blacklistedMatch) {
    breakdown.blacklistedOpener = -25;
    flags.blacklistedOpener = true;
    flags.blacklistMatch = blacklistedMatch;
  }

  const rawScore =
    breakdown.captionOnFrame1 +
    breakdown.motionOrFace +
    breakdown.durationOk +
    breakdown.keywordHit +
    breakdown.blacklistedOpener;

  const score = Math.max(
    HOOK_SCORE_MIN,
    Math.min(HOOK_SCORE_MAX, rawScore),
  );

  return {
    score,
    breakdown,
    flags,
    ready: score >= HOOK_SCORE_THRESHOLD,
    threshold: HOOK_SCORE_THRESHOLD,
    rawScore,
  };
}

/**
 * Resolve the hook scene's duration in milliseconds. Priority:
 *   1. Explicit durationMs (numeric, > 0)
 *   2. duration (in seconds, multiplied by 1000)
 *   3. parseFloat(time) treated as seconds
 *   4. captionTrack.words[last].endMs
 *   5. 0
 *
 * Same priority chain the render server uses for scene timing — keeps
 * the score consistent with what actually gets rendered.
 */
function _resolveHookDurationMs(hookScene) {
  if (typeof hookScene.durationMs === "number" && hookScene.durationMs > 0) {
    return hookScene.durationMs;
  }
  if (typeof hookScene.duration === "number" && hookScene.duration > 0) {
    return hookScene.duration * 1000;
  }
  if (hookScene.time) {
    const parsed = parseFloat(hookScene.time);
    if (parsed > 0) return parsed * 1000;
  }
  const ct = hookScene.captionTrack;
  if (ct && Array.isArray(ct.words) && ct.words.length > 0) {
    const last = ct.words[ct.words.length - 1];
    if (last && typeof last.endMs === "number") return last.endMs;
  }
  return 0;
}

/**
 * Convenience wrapper — score for a given piece's first scene if it's
 * marked as a hook. Returns null when there is no hook to score.
 */
export function computeHookScoreForPiece(piece) {
  if (!piece || !Array.isArray(piece.scenes) || piece.scenes.length === 0) {
    return null;
  }
  const first = piece.scenes[0];
  if (!first || !first.isHook) return null;
  return computeHookScore(first, piece);
}

/**
 * Internal exports for unit tests. Not part of the public API.
 */
export const __test = {
  _resolveHookDurationMs,
  FRAME_1_MAX_MS,
  HOOK_DURATION_MIN_MS,
  HOOK_DURATION_MAX_MS,
  _TEMPLATE_BY_ID,
  _MOTION_FACE_SET,
};
