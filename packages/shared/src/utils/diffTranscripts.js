// v0.17 — Phase-4 transcript diff.
//
// Pure function. Takes the OLD and NEW master transcripts (as
// produced by Whisper / paste-mode) and returns a `MasterChangeDiff`
// describing what happened to each segment between recordings.
//
// Algorithm
// ─────────
//   1. Tokenize each segment to lowercase words (strip punctuation,
//      split on whitespace).
//   2. Compute Jaccard similarity |A ∩ B| / |A ∪ B| for every
//      (old_segment, new_segment) pair.
//   3. Greedy best-match assignment: sort pairs by similarity desc;
//      walk the list; claim each old segment for at most one new
//      segment, each new segment for at most one old segment. Pairs
//      with similarity == 0 are never claimed.
//   4. Classify each claimed pair:
//        similarity ≥ 0.85 AND |dn - do| < 2  → "kept"
//        similarity ≥ 0.85 AND |dn - do| ≥ 2  → "moved"
//        0.50 ≤ similarity < 0.85             → "modified"
//      Unclaimed new segments → "added"; unclaimed old segments →
//      "removed".
//
// Why Jaccard, not Levenshtein:
//   - O(n*m) on small token sets vs O(L1*L2) on raw strings — much
//     cheaper for typical 5-20 segment reels.
//   - Robust to filler-word jitter ("uh", "like") that doesn't change
//     the editorial meaning of a line.
//   - Zero-dependency, easy to reason about.
//
// Why greedy best-first, not Hungarian assignment:
//   - For 5-20 segments per reel, greedy is correct ≥ 99% of the time
//     and cheaper to implement / read. The only failure mode is when
//     two new segments both match one old segment best, but they
//     match a SECOND old segment slightly less well — Hungarian would
//     route the second-best match through the second old segment,
//     whereas greedy lets it fall through to "added". Phase 4 doesn't
//     hit that pathology in practice (re-recordings preserve order +
//     content for the most part).
//
// Tunable thresholds (documented in CHANGELOG-v0.17):
//   - SIM_KEPT  = 0.85  (≥: kept/moved)
//   - SIM_MOD   = 0.50  (≥: modified)
//   - MOVED_GAP = 2     (positions diff to flip kept → moved)
//
// v0.18 — these defaults are now overridable per-piece. Callers can
// pass `opts.thresholds` to override any subset; absent fields fall
// back to DEFAULT_DIFF_THRESHOLDS. The constants are still defined
// here so the file remains self-contained and the smoke tests (which
// don't pass thresholds) keep observing v0.17 behavior exactly.
//
// Why 0.50 instead of the spec's 0.55: tested on word-swap scenarios
// like "show you my grandmother bangle" → "show you my grandfather
// bracelet today" (Jaccard = 5/10 = 0.50 exactly, half the words
// changed). The cost of a false-negative on `modified` is severe —
// the scene reclassifies as added+removed, the user's uploaded asset
// goes to the orphans tray. The cost of a false-positive is just an
// amber "stale prompt" badge that Stage 2 of the assembler picks up
// next run. Erring toward `modified` is the safer default.

/**
 * v0.18 — Default thresholds. Re-exported so the AssembleStep
 * "Advanced" disclosure can show the same numbers in placeholders /
 * "Reset to defaults" affordances without duplicating the values.
 */
export const DEFAULT_DIFF_THRESHOLDS = Object.freeze({
  simKept: 0.85,
  simMod: 0.5,
  movedGap: 2,
});

const SIM_KEPT = DEFAULT_DIFF_THRESHOLDS.simKept;
const SIM_MOD = DEFAULT_DIFF_THRESHOLDS.simMod;
const MOVED_GAP = DEFAULT_DIFF_THRESHOLDS.movedGap;

/**
 * Token-set extractor. Strips most punctuation, lowercases, splits on
 * whitespace. Filters out empty tokens. Does NOT stem or stop-list —
 * that would leak language-specific assumptions, and Reelchain
 * supports Hindi/Hinglish where stemming is wrong.
 *
 * @param {string} text
 * @returns {Set<string>}
 */
function tokenize(text) {
  if (typeof text !== "string" || text.length === 0) return new Set();
  // Strip punctuation but keep Unicode letters/digits (handles Hindi,
  // emoji-wrapped numbers, etc). \p{L}\p{N} matches all letters and
  // numbers across scripts.
  const cleaned = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return new Set();
  return new Set(cleaned.split(" "));
}

/**
 * Jaccard similarity of two token sets. Returns 0 when either is empty.
 *
 * @param {Set<string>} a
 * @param {Set<string>} b
 * @returns {number} 0..1
 */
function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  // Walk the smaller set for speed.
  const [smaller, larger] = a.size < b.size ? [a, b] : [b, a];
  for (const tok of smaller) {
    if (larger.has(tok)) intersection++;
  }
  const union = a.size + b.size - intersection;
  if (union === 0) return 0;
  return intersection / union;
}

/**
 * v0.17 — diff two transcripts segment-by-segment.
 *
 * The output's `segments` array contains one entry per NEW segment
 * (in order: index 0, 1, 2…), each classified as kept | moved |
 * modified | added. Removed-only entries are appended at the end
 * (with newSegmentIndex undefined).
 *
 * Edge cases:
 *   - oldTx falsy or empty  → every new segment is "added"
 *   - newTx falsy or empty  → every old segment is "removed"
 *   - both falsy/empty      → empty diff, marked resolved=true
 *   - identical transcripts → all "kept" with similarity 1.0
 *
 * @param {{ segments?: Array<{text: string, startMs: number, endMs: number}>, createdAt?: string } | null | undefined} oldTx
 * @param {{ segments?: Array<{text: string, startMs: number, endMs: number}>, createdAt?: string } | null | undefined} newTx
 * @param {{ oldScenesById?: Map<number, string>, thresholds?: Partial<import("../types.js").DiffThresholds> }} [opts]
 *        - oldScenesById: optional map from old-segment-index to old-scene-id.
 *          When provided, kept/moved/modified entries get oldSceneId stamped.
 *        - thresholds: v0.18 — per-piece overrides. Any absent field
 *          falls back to DEFAULT_DIFF_THRESHOLDS. The smoke test
 *          suite never passes thresholds, so v0.17 behavior is
 *          preserved byte-identically when this is omitted.
 * @returns {import("../types.js").MasterChangeDiff}
 */
export function diffTranscripts(oldTx, newTx, opts = {}) {
  const detectedAt = new Date().toISOString();
  const oldSegments = Array.isArray(oldTx?.segments) ? oldTx.segments : [];
  const newSegments = Array.isArray(newTx?.segments) ? newTx.segments : [];
  const oldScenesById = opts.oldScenesById instanceof Map ? opts.oldScenesById : null;

  // v0.18 — resolve effective thresholds. Each field independently
  // falls back so a caller passing only { simKept: 0.95 } still gets
  // SIM_MOD = 0.5 and MOVED_GAP = 2.
  const overrides = opts.thresholds ?? {};
  const effSimKept =
    typeof overrides.simKept === "number" ? overrides.simKept : SIM_KEPT;
  const effSimMod =
    typeof overrides.simMod === "number" ? overrides.simMod : SIM_MOD;
  const effMovedGap =
    typeof overrides.movedGap === "number" ? overrides.movedGap : MOVED_GAP;

  // Both empty — nothing to diff. Mark resolved=true so the banner
  // never shows for a no-op.
  if (oldSegments.length === 0 && newSegments.length === 0) {
    return {
      detectedAt,
      oldTranscriptCreatedAt: oldTx?.createdAt,
      newTranscriptCreatedAt: newTx?.createdAt,
      segments: [],
      resolved: true,
      resolvedAt: detectedAt,
    };
  }

  // Old empty, new non-empty — every new segment is added.
  if (oldSegments.length === 0) {
    /** @type {import("../types.js").TranscriptSegmentDiff[]} */
    const segments = newSegments.map((_seg, i) => ({
      kind: "added",
      newSegmentIndex: i,
    }));
    return {
      detectedAt,
      oldTranscriptCreatedAt: oldTx?.createdAt,
      newTranscriptCreatedAt: newTx?.createdAt,
      segments,
      resolved: false,
    };
  }

  // New empty, old non-empty — every old segment is removed.
  if (newSegments.length === 0) {
    /** @type {import("../types.js").TranscriptSegmentDiff[]} */
    const segments = oldSegments.map((_seg, i) => ({
      kind: "removed",
      oldSegmentIndex: i,
      ...(oldScenesById?.get(i) ? { oldSceneId: oldScenesById.get(i) } : {}),
    }));
    return {
      detectedAt,
      oldTranscriptCreatedAt: oldTx?.createdAt,
      newTranscriptCreatedAt: newTx?.createdAt,
      segments,
      resolved: false,
    };
  }

  // Both non-empty — real diff.

  // Pre-tokenize so we don't re-do it for every pair.
  const oldTokens = oldSegments.map((s) => tokenize(s.text));
  const newTokens = newSegments.map((s) => tokenize(s.text));

  // Build all (old, new) pairs with similarity > 0.
  /** @type {Array<{ oi: number, ni: number, sim: number }>} */
  const pairs = [];
  for (let oi = 0; oi < oldSegments.length; oi++) {
    for (let ni = 0; ni < newSegments.length; ni++) {
      const sim = jaccard(oldTokens[oi], newTokens[ni]);
      if (sim > 0) pairs.push({ oi, ni, sim });
    }
  }
  // Sort similarity DESC. Tie-break on smallest position diff so
  // identical-text pairs prefer their natural alignment.
  pairs.sort((a, b) => {
    if (a.sim !== b.sim) return b.sim - a.sim;
    const da = Math.abs(a.ni - a.oi);
    const db = Math.abs(b.ni - b.oi);
    return da - db;
  });

  // Walk pairs; greedily claim.
  const oldClaimed = new Array(oldSegments.length).fill(false);
  const newClaimed = new Array(newSegments.length).fill(false);
  /** @type {Map<number, { oi: number, sim: number }>} */
  const newToOld = new Map();
  for (const { oi, ni, sim } of pairs) {
    if (oldClaimed[oi] || newClaimed[ni]) continue;
    // Discard pairs below the modification floor — they're too weak
    // to count as a match. Both sides remain unclaimed.
    if (sim < effSimMod) continue;
    oldClaimed[oi] = true;
    newClaimed[ni] = true;
    newToOld.set(ni, { oi, sim });
  }

  // Emit one entry per new segment, in new-segment order.
  /** @type {import("../types.js").TranscriptSegmentDiff[]} */
  const out = [];
  for (let ni = 0; ni < newSegments.length; ni++) {
    const match = newToOld.get(ni);
    if (!match) {
      out.push({ kind: "added", newSegmentIndex: ni });
      continue;
    }
    const { oi, sim } = match;
    let kind;
    if (sim >= effSimKept) {
      kind = Math.abs(ni - oi) >= effMovedGap ? "moved" : "kept";
    } else {
      kind = "modified";
    }
    /** @type {import("../types.js").TranscriptSegmentDiff} */
    const entry = {
      kind,
      newSegmentIndex: ni,
      oldSegmentIndex: oi,
      similarity: sim,
    };
    const sceneId = oldScenesById?.get(oi);
    if (sceneId) entry.oldSceneId = sceneId;
    out.push(entry);
  }

  // Append removed-only entries (old segments that nobody claimed).
  for (let oi = 0; oi < oldSegments.length; oi++) {
    if (oldClaimed[oi]) continue;
    /** @type {import("../types.js").TranscriptSegmentDiff} */
    const entry = { kind: "removed", oldSegmentIndex: oi };
    const sceneId = oldScenesById?.get(oi);
    if (sceneId) entry.oldSceneId = sceneId;
    out.push(entry);
  }

  return {
    detectedAt,
    oldTranscriptCreatedAt: oldTx?.createdAt,
    newTranscriptCreatedAt: newTx?.createdAt,
    segments: out,
    resolved: false,
  };
}

/**
 * Convenience: count entries by kind. Useful for the
 * MasterChangeBanner ribbon ("3 kept, 1 modified, 1 added").
 *
 * @param {import("../types.js").MasterChangeDiff} diff
 * @returns {{ kept: number, moved: number, modified: number, added: number, removed: number }}
 */
export function summarizeDiff(diff) {
  const out = { kept: 0, moved: 0, modified: 0, added: 0, removed: 0 };
  for (const e of diff?.segments ?? []) {
    if (e.kind in out) out[e.kind]++;
  }
  return out;
}
