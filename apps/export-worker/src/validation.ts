// apps/export-worker/src/validation.ts
//
// Pure input validators for the export worker's security edge.
// Called by index.ts before values flow into ffmpeg or the filesystem.
// mux.ts and stagingMaster.ts can assume their inputs are pre-validated.

import path from "node:path";

const JOB_ID_REGEX = /^[A-Za-z0-9_-]+$/;

/**
 * Valid relative shape for an SFX stagePath: exactly one "sfx/" segment
 * followed by a safe basename (letters, digits, hyphens, underscores, dots).
 * No subdirectories, no "..", no leading slash or "./".
 */
const SAFE_SFX_STAGEPATH = /^sfx\/[A-Za-z0-9_.-]+$/;

/**
 * SFX events whose startSec falls within this window of the reel end are
 * dropped. One video frame at 30fps (~33ms) is the practical minimum — ffmpeg
 * clips them via -shortest anyway, producing a buffered-but-inaudible stream.
 */
export const SFX_TRAILING_EPSILON_SEC = 1 / 30;

/**
 * Catalog filenames the export worker will ever mix. Mirrors
 * apps/web/src/lib/sfxCatalog.ts SFX_CATALOG.filename entries — keep in sync
 * when new SFX assets are added to the catalog.
 *
 * Note: this worker cannot import apps/web directly; maintaining a small
 * parallel allowlist here is intentional and documented.
 */
const ALLOWED_SFX_FILENAMES = new Set([
  "whoosh-1.mp3",
  "click-1.mp3",
  "chime-1.mp3",
  "impact-1.mp3",
  "pop-1.mp3",
  "swipe-1.mp3",
  "notification-1.mp3",
  "swoosh-1.mp3",
  "success-1.mp3",
  "error-1.mp3",
]);

/**
 * Assert the jobId contains only filesystem-safe characters.
 * BullMQ generates numeric ids — this never rejects legitimate ids.
 * Throws Error on violation (caller wraps into a 400 response).
 */
export function assertJobIdSafe(jobId: string): void {
  if (!JOB_ID_REGEX.test(jobId)) {
    throw new Error(
      `Invalid job id ${JSON.stringify(jobId)}: must match /^[A-Za-z0-9_-]+$/`,
    );
  }
}

/**
 * Assert masterVideoUrl is safe to pass to ffmpeg -i.
 *
 * Allowed:
 *   (a) null / undefined — silent export
 *   (b) local path within workRoot — set by the multipart handler for uploaded files
 *   (c) URL whose origin (scheme + host[:port]) is in allowedOrigins
 *
 * Rejects anything else, including file:, data:, rtmp:, and arbitrary http(s) hosts.
 * Throws Error on violation (caller wraps into a 400 response).
 */
export function assertMasterVideoUrlSafe(
  url: string | null | undefined,
  workRoot: string,
  allowedOrigins: readonly string[],
): void {
  if (url == null) return;

  // Local file path — must be strictly within workRoot.
  // The multipart handler sets masterPath to path.join(tmpDir, "master.ext")
  // where tmpDir is under workRoot — so a legitimate uploaded-file URL always
  // passes this check.
  const resolvedWorkRoot = path.resolve(workRoot);
  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    // Treat as a local path — must be inside workRoot.
    const resolvedUrl = path.resolve(url);
    if (!resolvedUrl.startsWith(resolvedWorkRoot + path.sep)) {
      throw new Error(
        `masterVideoUrl is a local path outside workRoot: ${JSON.stringify(url)}`,
      );
    }
    return;
  }

  // HTTP/HTTPS — check against the explicit allowlist.
  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(url).origin; // e.g. "https://assets.example.com"
  } catch {
    throw new Error(`masterVideoUrl is not a valid URL: ${JSON.stringify(url)}`);
  }

  if (allowedOrigins.some((o) => o === parsedOrigin)) return;

  throw new Error(
    `masterVideoUrl origin ${JSON.stringify(parsedOrigin)} is not in the allowed list. ` +
      `To permit external URLs, add the origin to MASTER_VIDEO_ALLOWED_ORIGINS. ` +
      `Upload the master file instead for local-path access.`,
  );
}

/**
 * v0.38-phase-6 (req #33, part 2) — Validate every SFX manifest entry
 * and return the subset that is safe to pass to ffmpeg in the mux amix
 * pass. Called at the HTTP edge (index.ts POST /jobs) before any entry
 * reaches the worker queue.
 *
 * Two categories of violation are distinguished:
 *
 *   Security violations — throw, aborting the entire call:
 *     - stagePath does not match sfx/<known-catalog-filename> (shape or allowlist violation)
 *     - stagePath traverses outside workRoot (arbitrary-path injection)
 *     - startSec is not a number or is non-finite (corrupts adelay graph)
 *     - gainDb is present but not a finite number in [-60, 20] (client bug)
 *
 *   Business range violations — drop the entry + warn, keep going:
 *     - startSec is a finite number but falls outside [0, durationSec]
 *       (common stale-event case: SFX attached at 9.6 s on a 10 s reel,
 *       then reel re-fitted to 8 s — the event is unreachable but harmless)
 *
 * gainDb range [-60, 20] is kept as a hard throw (conservative): an
 * out-of-range gain like 99 dB is a client bug, not a stale-data condition,
 * and silently clamping it would alter the intended mix level unexpectedly.
 *
 * Returns only the surviving entries; index.ts attaches this filtered
 * array to the job, so the BullMQ payload carries only in-range,
 * security-valid SFX entries.
 */
export function assertSfxManifestSafe<
  T extends { stagePath: string; startSec: number; gainDb?: number },
>(manifest: T[], workRoot: string, durationSec: number): T[] {
  const resolvedWorkRoot = path.resolve(workRoot);
  const safe: typeof manifest = [];
  for (const entry of manifest) {
    // 0a. Shape check: must be exactly sfx/<filename> — no subdirs, no "..",
    //     no leading "/" or "./". Guards against input like "sfx/sub/x.mp3",
    //     "sfx/../etc/passwd", or "assets/x.mp3" before path.resolve runs.
    if (!SAFE_SFX_STAGEPATH.test(entry.stagePath)) {
      throw new Error(
        `sfx stagePath must be exactly sfx/<filename> with no subdirectories: ${JSON.stringify(entry.stagePath)}`,
      );
    }

    // 0b. Catalog allowlist: basename must be a known catalog entry.
    //     Prevents an unknown filename from reaching ffmpeg even if the shape
    //     regex is satisfied. Also catches "sfx/.." (shape passes via [.]),
    //     but the allowlist rejects it because ".." is not a catalog filename.
    const sfxBasename = entry.stagePath.slice(4); // strip "sfx/"
    if (!ALLOWED_SFX_FILENAMES.has(sfxBasename)) {
      throw new Error(
        `sfx stagePath basename is not a known catalog filename: ${JSON.stringify(sfxBasename)}`,
      );
    }

    // 1. Path traversal — kept as defense-in-depth after shape + allowlist.
    //    At the HTTP edge, workRoot is the broad per-server root; the shape
    //    check above enforces the sfx/<filename> relative form so traversal
    //    into sibling job dirs is already blocked. The absolute-containment
    //    check below is an additional layer for future callers that may not
    //    always route through the HTTP handler.
    const resolved = path.resolve(resolvedWorkRoot, entry.stagePath);
    if (!resolved.startsWith(resolvedWorkRoot + path.sep)) {
      throw new Error(
        `sfx stagePath is outside workRoot: ${JSON.stringify(entry.stagePath)}`,
      );
    }

    // 2a. startSec non-finite — security violation: corrupts the adelay filter
    //     graph with NaN/Infinity arithmetic; always throw.
    if (typeof entry.startSec !== "number" || !Number.isFinite(entry.startSec)) {
      throw new Error(
        `sfx startSec is not a finite number: ${entry.startSec}`,
      );
    }

    // 2b. startSec out of [0, durationSec - SFX_TRAILING_EPSILON_SEC) — drop
    //     with a warning. Catches stale events from reel re-fit and events
    //     placed so close to the reel end that ffmpeg clips them via -shortest
    //     anyway (producing a buffered-but-inaudible stream).
    if (entry.startSec < 0 || entry.startSec >= durationSec - SFX_TRAILING_EPSILON_SEC) {
      // eslint-disable-next-line no-console
      console.warn(
        `WARNING: sfx entry dropped (startSec near or past reel end: ${entry.startSec}, durationSec: ${durationSec})`,
      );
      continue;
    }

    // 3. gainDb range (only when supplied — undefined means unity).
    //    Out-of-range gainDb is a hard throw: it indicates a client bug
    //    (not a stale-data condition), and silently clamping it would alter
    //    the intended mix level without the user knowing.
    if (entry.gainDb !== undefined) {
      if (
        typeof entry.gainDb !== "number" ||
        !Number.isFinite(entry.gainDb) ||
        entry.gainDb < -60 ||
        entry.gainDb > 20
      ) {
        throw new Error(`sfx gainDb out of range: ${entry.gainDb}`);
      }
    }

    safe.push(entry);
  }
  return safe;
}

/**
 * Check whether the provided secret matches the configured secret.
 * Returns false if configSecret is falsy (unconfigured) — callers
 * decide whether to allow or deny based on the no-auth escape hatch.
 */
export function isWorkerSecretValid(
  providedSecret: string | undefined,
  configSecret: string | undefined,
): boolean {
  if (!configSecret) return false; // not configured → never matches
  return providedSecret === configSecret;
}
