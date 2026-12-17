// packages/shared/src/utils/masterFootageStatus.ts
//
// v0.37.0c — Phase 3. UI-facing resolvers for MasterFootage's
// normalize and preview-proxy state machines.
//
// Why this file exists
// ─────────────────────
// The persisted MasterFootage shape carries a narrow status union:
//
//   exportMasterStatus?: "pending" | "ready" | "failed"
//   previewProxyStatus?: "pending" | "ready" | "failed"
//
// These literals are stable wire-format — every piece touched since
// v0.37.0a has them serialized. We do NOT widen the union (which
// would force a migration of every existing dogfood/QA piece).
//
// But the UI needs MORE granularity than the persisted shape gives:
//   - "pending" while probing (no progress yet)
//   - "pending" while transcoding (progress is a number, bar advances)
//   - "failed" via pipeline error (red banner: "Master prep failed")
//   - "failed" via user cancel (neutral banner: "cancelled — pick a file")
//
// The progress fields (exportMasterProgress, exportMasterCancelled etc.)
// added in v0.37.0c carry the extra information; this resolver folds
// (status, progress, cancelled) into a single UI-status literal.
//
// Every UI surface goes through resolveExportMasterStatus /
// resolvePreviewProxyStatus rather than reading exportMasterStatus
// directly. If we ever widen the persisted union, this is the one
// file that needs to change.

import type { MasterFootage } from "../types.js";

/**
 * v0.37.0c — UI-visible normalize phase. Strict superset of the
 * persisted "pending" | "ready" | "failed" union: "pending" is
 * subdivided into "probing" / "transcoding" based on whether
 * progress has been reported yet, and "failed" is subdivided into
 * "failed" / "cancelled" based on the exportMasterCancelled flag.
 */
export type UIExportMasterStatus =
  | "idle"
  | "probing"
  | "transcoding"
  | "ready"
  | "failed"
  | "cancelled";

/**
 * v0.37.0c — UI-visible preview-proxy phase. Mirrors
 * UIExportMasterStatus minus "probing" (the proxy runner has no
 * probe phase — it reads exportMasterRef which is already
 * normalized H.264).
 */
export type UIPreviewProxyStatus =
  | "idle"
  | "rendering"
  | "ready"
  | "failed"
  | "cancelled";

/**
 * v0.37.0c — Map the persisted normalize state machine into the
 * UI-visible 6-way union.
 *
 * Behavior matrix:
 *
 *   mf undefined OR exportMasterStatus undefined → "idle"
 *   exportMasterStatus === "ready"               → "ready"
 *   exportMasterStatus === "failed"              → exportMasterCancelled ? "cancelled" : "failed"
 *   exportMasterStatus === "pending"             → exportMasterProgress is number ? "transcoding" : "probing"
 *
 * Pure function — no side effects, deterministic for a given
 * MasterFootage. Smoke covers every branch.
 */
export function resolveExportMasterStatus(
  mf: MasterFootage | undefined,
): UIExportMasterStatus {
  if (!mf || mf.exportMasterStatus === undefined) return "idle";
  if (mf.exportMasterStatus === "ready") return "ready";
  if (mf.exportMasterStatus === "failed") {
    return mf.exportMasterCancelled ? "cancelled" : "failed";
  }
  // exportMasterStatus === "pending"
  if (typeof mf.exportMasterProgress === "number") return "transcoding";
  return "probing";
}

/**
 * v0.37.0c — Map the persisted preview-proxy state machine into
 * the UI-visible 5-way union.
 *
 * Behavior matrix:
 *
 *   mf undefined OR previewProxyStatus undefined → "idle"
 *   previewProxyStatus === "ready"               → "ready"
 *   previewProxyStatus === "failed"              → previewProxyCancelled ? "cancelled" : "failed"
 *   previewProxyStatus === "pending"             → "rendering"
 *
 * Note: unlike normalize, the proxy has a single in-flight phase
 * (no probe), so "pending" always maps to "rendering" — there's no
 * pre-progress sub-state to distinguish.
 */
export function resolvePreviewProxyStatus(
  mf: MasterFootage | undefined,
): UIPreviewProxyStatus {
  if (!mf || mf.previewProxyStatus === undefined) return "idle";
  if (mf.previewProxyStatus === "ready") return "ready";
  if (mf.previewProxyStatus === "failed") {
    return mf.previewProxyCancelled ? "cancelled" : "failed";
  }
  // previewProxyStatus === "pending"
  return "rendering";
}

/**
 * v0.37.0c — Pure ETA derivation. Returns seconds-remaining, or
 * null if not yet computable (insufficient progress, missing
 * startedAt, or invalid input).
 *
 * Formula: eta = elapsed * (1 - p) / p
 *
 * The progress < 0.05 floor protects against the noisy first-
 * second values where ffmpeg.wasm sometimes reports 0.001 (which
 * would extrapolate to absurd ETAs like 47 minutes).
 *
 * `now` is injectable for smoke determinism; production calls
 * pass Date.now().
 */
export function deriveEtaSeconds(
  startedAt: number | undefined,
  progress: number | undefined,
  now: number,
): number | null {
  if (typeof startedAt !== "number") return null;
  if (typeof progress !== "number") return null;
  if (progress < 0.05) return null;
  if (progress >= 1) return 0;
  const elapsedSec = (now - startedAt) / 1000;
  if (elapsedSec <= 0) return null;
  return Math.max(0, (elapsedSec * (1 - progress)) / progress);
}

/**
 * v0.37.0c — Convenience: true ⇔ either runner is mid-flight.
 * Used by setMasterFootage's in-flight guard in the store and by
 * AssembleStep's Export-button disable check.
 *
 * Returns false for "ready" / "failed" / "cancelled" — those
 * terminal states are not in-flight; "cancelled" specifically
 * means the user already bailed and we're idle-ish.
 */
export function isMasterFootageInflight(mf: MasterFootage | undefined): boolean {
  if (!mf) return false;
  const ex = resolveExportMasterStatus(mf);
  const px = resolvePreviewProxyStatus(mf);
  return (
    ex === "probing" ||
    ex === "transcoding" ||
    px === "rendering"
  );
}
