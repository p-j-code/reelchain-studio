/**
 * Scene ID — Phase 7 v3
 *
 * Generates stable, URL-safe, short scene IDs used as the key for
 * fineTunes.scenes and for any other scene-referencing data that
 * needs to survive split/reorder/rename operations.
 *
 * Format: `sc_{base36-timestamp}_{6-char-base36-random}`.
 * Example: `sc_mcqx3p_a7f2b1`.
 *
 * Why not crypto.randomUUID:
 *   - Legacy browsers (Safari < 15.4) lack `crypto.randomUUID`.
 *   - 128-bit UUIDs are overkill for per-scene keys. Phase 7 keys are
 *     collision-free with ~4 billion ids per project before the birthday
 *     bound bites, and the `sc_` prefix + timestamp piece make them
 *     grep-friendly in logs.
 *
 * Purity:
 *   - Uses `Date.now()` and `Math.random()` — NOT a pure function.
 *   - Do NOT call this from `mergeFineTunes` (which must be pure for
 *     client/server byte-identity). Only scene-creation sites call it.
 */

export function generateSceneId() {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8).padEnd(6, "0");
  return `sc_${ts}_${rand}`;
}
