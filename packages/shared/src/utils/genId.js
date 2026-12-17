/**
 * Generic ID generator — sibling of generateSceneId().
 *
 * Format: `{prefix}_{base36-timestamp}_{6-char-base36-random}`
 * Example: `pc_mcqx3p_a7f2b1` (for prefix="pc")
 *
 * Why not crypto.randomUUID():
 *   - Requires a secure context (HTTPS or strict localhost). Falls over
 *     when accessed via LAN IPs like 192.168.x.x — common in dev when
 *     testing on a phone over the local Wi-Fi.
 *   - Safari < 15.4 lacks it entirely.
 *
 * 128-bit UUIDs are overkill for our use case. This format gives ~4B
 * IDs per millisecond before birthday bound risk, and the prefix +
 * timestamp piece make them grep-friendly in logs and Mongo dumps.
 */
export function generateId(prefix = "id") {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8).padEnd(6, "0");
  return `${prefix}_${ts}_${rand}`;
}

/** Specifically for content pieces (replaces crypto.randomUUID). */
export function generatePieceId() {
  return generateId("pc");
}

/** Specifically for idea angles (was using generateSceneId — semantic mismatch). */
export function generateAngleId() {
  return generateId("ag");
}
