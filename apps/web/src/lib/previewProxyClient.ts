// apps/web/src/lib/previewProxyClient.ts
//
// v0.37.0b — Phase 2 — 720p preview proxy.
//
// ─── What this file is ──────────────────────────────────────────────
//
// Generates a 720×1280 H.264 preview proxy at upload time, stored in
// IndexedDB under `${pieceId}/master-preview-720p`. Sibling to
// normalizeMasterClient.ts: same module shape, same callback pattern,
// same in-flight Map for pieceId-level dedup.
//
// The runner reads its input from the 1080p `exportMasterRef`
// produced by Phase 1's normalize, not from the original upload.
// That's cheaper (H.264 → H.264 transcode at a lower resolution +
// CRF is much faster than HEVC → H.264 at high res) and removes the
// need to re-probe codec/container assumptions — Phase 1's normalize
// has already guaranteed H.264 + mp4 + ≤1080×1920.
//
// ─── Why a separate proxy at all ────────────────────────────────────
//
// The editor preview iframe loads the master video into a <video>
// element. After Phase 1 that's ~80 MB for a 2-minute 4K piece (the
// 1080p H.264 normalized output). On metered mobile that's a real
// download. The 720p proxy is ~30 MB, scrubs faster (1-second
// keyframes), and exports are untouched (they use the 1080p
// exportMasterRef).
//
// ─── Why client-side, again ─────────────────────────────────────────
//
// Same Phase 1 reasoning: Reelchain is local-first, ffmpeg.wasm is
// already loaded for normalize, IndexedDB already houses the blobs.
// No new architecture; just a second pass with different args.
//
// ─── State machine (axis independent from exportMasterStatus) ───────
//
//   exportMasterStatus: undefined → pending → ready
//                                          ↘ failed (proxy never starts)
//
//   previewProxyStatus:   (waits for normalize ready) → pending → ready
//                                                              ↘ failed
//                                                                 (silent
//                                                                  degrade)
//
// The proxy is gated on exportMasterStatus === "ready" — it runs
// strictly AFTER normalize succeeds. The store schedules it from
// inside the normalize callbacks' markReady (see piece.ts
// setMasterFootage).
//
// ─── Failure handling ───────────────────────────────────────────────
//
// All failures are SILENT. No UI banner, no fallback warning.
// previewState stays "ready" because exportMasterRef is still a
// viable preview source. The previewProxyError field is populated
// for support diagnostics only — the user sees nothing.
//
// ─── What this file does NOT do ─────────────────────────────────────
//
//   - Resumable uploads / network anything (Phase 3).
//   - Progress UI. Single state, no percent bar.
//   - Cancel-on-replace. A re-upload mid-proxy lets the old run
//     finish (cheap), discards its output via the stale-run guard.
//   - Multi-resolution ladder (480p/720p/1080p). One proxy size.
//   - Audio re-encode. Phase 1's normalize emits clean AAC 192k; we
//     `-c:a copy` here to save CPU.

import type { ContentPiece } from "@reelchain/shared";
import { getBlob, putBlob } from "./blobStore.ts";
import { loadFFmpeg } from "./ffmpegWasmSingleton.ts";
import {
  isMasterNormalizeSupported,
  probeMaster,
} from "./normalizeMasterClient.ts";

// ─── In-memory de-dup ───────────────────────────────────────────────
//
// pieceId → Promise of the in-flight proxy run. A second call for
// the same pieceId returns the same Promise. Map entry is cleared
// in the runner's finally block. Mirror of normalizeMasterClient's
// inFlightRuns pattern.

const inFlightProxyRuns = new Map<string, Promise<ProxyRunOutcome>>();

// ─── Public types ───────────────────────────────────────────────────

export type ProxyRunOutcome =
  | { kind: "ready"; previewProxyRef: string }
  | { kind: "skipped-already-ready"; previewProxyRef: string }
  | { kind: "skipped-no-export-master"; reason: string }
  | { kind: "failed"; error: string };

/**
 * v0.37.0b — Patch callbacks the runner uses to flow state into the
 * piece store WITHOUT importing Zustand here. Same shape as
 * NormalizeRunCallbacks; separate type so a future divergence
 * (e.g. proxy gets a progress callback) doesn't require touching
 * normalize.
 *
 * All four callbacks are called from inside the runner with the
 * pieceId, so the store can verify the piece hasn't been deleted
 * mid-run (and ignore stale updates if so — see the store's
 * `target?.masterFootage` guard).
 */
export interface ProxyRunCallbacks {
  /** Read the current piece by id. Return null if not found / deleted. */
  readPiece: (pieceId: string) => ContentPiece | null;
  /** Update masterFootage.previewProxyStatus = "pending". */
  markProxyPending: (pieceId: string) => void;
  /** Update masterFootage on success. Receives the new IndexedDB key
   *  (always `${pieceId}/master-preview-720p`). */
  markProxyReady: (pieceId: string, previewProxyRef: string) => void;
  /** Update masterFootage.previewProxyStatus = "failed" with the
   *  truncated error message. */
  markProxyFailed: (pieceId: string, error: string) => void;
}

// ─── Public API ─────────────────────────────────────────────────────

/**
 * Run the 720p preview proxy for a piece.
 *
 * Idempotent and de-duplicated by pieceId. Safe to call multiple
 * times in a row — the second call returns the same Promise as the
 * first.
 *
 * The runner reads exportMasterRef from the piece store via the
 * callbacks, so the normalize markReady that produced that ref
 * MUST have committed before runMasterPreviewProxy is invoked. The
 * recommended call site is inside the normalize callbacks'
 * markReady reducer, scheduled via queueMicrotask AFTER the set()
 * commits (see piece.ts setMasterFootage).
 */
export async function runMasterPreviewProxy(
  pieceId: string,
  cb: ProxyRunCallbacks,
): Promise<ProxyRunOutcome> {
  const existing = inFlightProxyRuns.get(pieceId);
  if (existing) return existing;

  const run = (async (): Promise<ProxyRunOutcome> => {
    try {
      // ─── 1. Idempotency check ───────────────────────────────────
      // A "ready" status means a proxy run has already produced a
      // viable previewProxyRef for this piece's CURRENT master. If
      // the master was replaced, setMasterFootage clears the proxy
      // fields BEFORE re-scheduling, so a "ready" here is a genuine
      // no-op.
      const piece = cb.readPiece(pieceId);
      if (!piece) {
        return { kind: "failed", error: "Piece not found at proxy run time." };
      }
      const mf = piece.masterFootage;
      if (!mf) {
        return { kind: "failed", error: "Piece has no master footage." };
      }
      if (
        mf.previewProxyStatus === "ready" &&
        mf.previewProxyRef
      ) {
        return {
          kind: "skipped-already-ready",
          previewProxyRef: mf.previewProxyRef,
        };
      }

      // ─── 2. Pre-condition check ─────────────────────────────────
      // The proxy reads exportMasterRef as its input. If normalize
      // hasn't produced one (still pending, failed, or undefined),
      // the proxy can't run. Caller (the store's normalize markReady)
      // already gates on isPreviewProxySupported() + only schedules
      // from normalize success — so this branch is mostly defensive
      // against direct invocation in tests / future refactors.
      const originalExportMasterRef = mf.exportMasterRef;
      if (
        mf.exportMasterStatus !== "ready" ||
        !originalExportMasterRef
      ) {
        return {
          kind: "skipped-no-export-master",
          reason:
            "exportMasterStatus is not 'ready' or exportMasterRef is missing; " +
            "proxy requires Phase 1 normalize to have committed first.",
        };
      }

      // ─── 3. Mark pending ─────────────────────────────────────────
      cb.markProxyPending(pieceId);

      // ─── 4. Load ffmpeg.wasm (cached singleton) ──────────────────
      const ff = await loadFFmpeg();

      // ─── 5. Read 1080p blob from IndexedDB ───────────────────────
      const inputBlob = await getBlob(originalExportMasterRef);
      if (!inputBlob) {
        // Shouldn't happen given step 2 (status was "ready"), but
        // defensive: the blob may have been evicted by browser
        // storage pressure between the markReady and this point.
        throw new Error(
          `exportMasterRef blob missing from IndexedDB at key "${originalExportMasterRef}".`,
        );
      }

      // ─── 6. Write input to ffmpeg's virtual FS ───────────────────
      // Phase 1's normalize guarantees the exportMasterRef blob is
      // H.264 in mp4 container, so the inputName extension is .mp4
      // unconditionally (unlike normalize which has to guess from
      // the original upload's MIME).
      const inputName = "input.mp4";
      const inputBuf = new Uint8Array(await inputBlob.arrayBuffer());
      await ff.writeFile(inputName, inputBuf);

      // ─── 7. Probe for dims ───────────────────────────────────────
      // Reuses the same probeMaster helper as normalize (now
      // exported from normalizeMasterClient.ts as of v0.37.0b).
      // We only care about width/height here — codec is guaranteed
      // h264 by Phase 1's contract.
      const probe = await probeMaster(ff, inputName);
      const longEdge = Math.max(probe.width ?? 0, probe.height ?? 0);
      const probeOk = probe.width != null && probe.height != null;

      // ─── 8. Decision: short-circuit or transcode ─────────────────
      //
      // Short-circuit when the source is already ≤720 on the long
      // edge. That includes the case where the probe failed to
      // parse dims (probeOk=false): we'd rather copy the 1080p as a
      // proxy (slightly bigger preview, no scrub keyframes) than
      // risk a black/empty proxy from a bad transcode.
      //
      // v0.37.0b NOTE: a 1080×1920 H.264 MP4 source qualifies for
      // the normalize short-circuit (exportMasterRef === fileRef)
      // but does NOT qualify for the proxy short-circuit (1080 >
      // 720 on the short edge → long edge is 1920). So the proxy
      // will still transcode in that case. That's correct: the
      // proxy threshold is 720, the normalize threshold is 1080.
      const shouldShortCircuit = probeOk && longEdge <= 720;
      const previewKey = `${pieceId}/master-preview-720p`;

      if (shouldShortCircuit) {
        // ─── 8a. Short-circuit: copy input to proxy key ────────────
        // Writing to a separate key (rather than aliasing
        // exportMasterRef) keeps the resolution rules in
        // blobUrlForReel.ts uniform: "if previewProxyStatus ===
        // 'ready', use previewProxyRef" — no special-case branch
        // for "proxy equals exportMaster."
        //
        // Stale-run guard before the write (mirrors transcode path
        // step 10).
        const freshShortCircuit = cb.readPiece(pieceId);
        if (
          !freshShortCircuit ||
          freshShortCircuit.masterFootage?.exportMasterRef !==
            originalExportMasterRef
        ) {
          // eslint-disable-next-line no-console
          console.log(
            `[reelchain/proxy] piece ${pieceId} exportMasterRef changed during short-circuit probe; discarding stale run.`,
          );
          return {
            kind: "failed",
            error: "Stale proxy short-circuit discarded (exportMasterRef changed).",
          };
        }
        await putBlob(previewKey, inputBlob);
        cb.markProxyReady(pieceId, previewKey);
        try {
          await ff.deleteFile(inputName);
        } catch {
          /* ignore */
        }
        return { kind: "ready", previewProxyRef: previewKey };
      }

      // ─── 9. Transcode ────────────────────────────────────────────
      // Args:
      //   - scale w='min(720,iw)':h='min(1280,ih)' with
      //     force_original_aspect_ratio=decrease → preserves AR,
      //     fits within 720×1280, never upscales.
      //   - libx264 / preset veryfast / CRF 23 (looser than B10.6's
      //     CRF 18 — fine for preview-only) / yuv420p.
      //   - force_key_frames "expr:gte(t,n_forced*1)" — 1 keyframe
      //     per second so scrubbing snaps to nearest keyframe in
      //     one decode rather than walking forward through a GOP.
      //   - c:a copy — Phase 1's normalize emitted clean AAC 192k;
      //     re-encoding for the preview is wasted CPU. Saves ~10-20%
      //     of the transcode time on typical inputs.
      //   - movflags +faststart — moov atom at the front so the
      //     iframe <video> element can start decoding before the
      //     full blob URL is in memory.
      const outputName = "output.mp4";
      await ff.exec([
        "-y",
        "-hide_banner",
        "-loglevel", "error",
        "-i", inputName,
        "-vf",
        "scale=w='min(720,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease",
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "23",
        "-pix_fmt", "yuv420p",
        "-force_key_frames", "expr:gte(t,n_forced*1)",
        "-c:a", "copy",
        "-movflags", "+faststart",
        outputName,
      ]);

      const outRaw = await ff.readFile(outputName);
      if (typeof outRaw === "string") {
        const msg = "ffmpeg returned text where binary was expected.";
        cb.markProxyFailed(pieceId, msg);
        return { kind: "failed", error: msg };
      }
      // Copy into a plain ArrayBuffer before constructing the Blob
      // — same reason as normalizeMasterClient.ts: ffmpeg.wasm's
      // output is backed by SharedArrayBuffer in multi-threaded
      // builds, and Blob's BlobPart type rejects that.
      const ab = new ArrayBuffer(outRaw.byteLength);
      new Uint8Array(ab).set(outRaw);
      const outBlob = new Blob([ab], { type: "video/mp4" });

      // ─── 10. Stale-run guard ─────────────────────────────────────
      // Re-read exportMasterRef before commit. If the user
      // replaced the master mid-transcode, normalize will have
      // re-run and written a new exportMasterRef — discarding our
      // proxy output is the only correct move (the next
      // normalize-completion will schedule a fresh proxy run).
      const freshAfter = cb.readPiece(pieceId);
      if (
        !freshAfter ||
        freshAfter.masterFootage?.exportMasterRef !==
          originalExportMasterRef
      ) {
        // eslint-disable-next-line no-console
        console.log(
          `[reelchain/proxy] piece ${pieceId} exportMasterRef changed during transcode; discarding stale output.`,
        );
        try {
          await ff.deleteFile(inputName);
          await ff.deleteFile(outputName);
        } catch {
          /* ignore */
        }
        return {
          kind: "failed",
          error: "Stale proxy run discarded (exportMasterRef changed).",
        };
      }

      // ─── 11. Write proxy blob to IndexedDB ───────────────────────
      await putBlob(previewKey, outBlob);

      // ─── 12. Commit success to store ─────────────────────────────
      cb.markProxyReady(pieceId, previewKey);

      // ─── Best-effort cleanup of ffmpeg's virtual FS ──────────────
      try {
        await ff.deleteFile(inputName);
        await ff.deleteFile(outputName);
      } catch {
        /* ignore */
      }

      return { kind: "ready", previewProxyRef: previewKey };
    } catch (err) {
      // Any throw inside the runner — ffmpeg failure, IndexedDB
      // quota exceeded, blob arrayBuffer() rejection, anything —
      // lands here. We truncate the message to 500 chars per the
      // spec and write it to the piece store so support can read
      // it later. NO UI surfaces it — the proxy is silent.
      const raw = err instanceof Error ? err.message : String(err);
      const msg = raw.length > 500 ? raw.slice(0, 497) + "..." : raw;
      try {
        cb.markProxyFailed(pieceId, msg);
      } catch {
        /* swallow secondary failure; nothing useful to do */
      }
      return { kind: "failed", error: msg };
    }
  })();

  inFlightProxyRuns.set(pieceId, run);
  try {
    return await run;
  } finally {
    // Always clear the inFlight map entry so a future re-run (e.g.
    // after a master replacement) can start fresh.
    inFlightProxyRuns.delete(pieceId);
  }
}

// ─── Capability probe ───────────────────────────────────────────────
//
// Delegates to isMasterNormalizeSupported() — same SharedArrayBuffer
// / WebAssembly structural check. The function exists separately
// so call sites read `isPreviewProxySupported()` (semantic clarity),
// not because the gate logic differs. If normalize can't run, the
// proxy can't run either; in practice the proxy never schedules
// when normalize is unsupported because the store gates BOTH on the
// same answer.

export function isPreviewProxySupported(): boolean {
  return isMasterNormalizeSupported();
}
