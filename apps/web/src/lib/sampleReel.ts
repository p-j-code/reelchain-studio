// The sample reel: a finished piece that a first-time visitor can open, play,
// edit and export without setting anything up.
//
// It ships as an ordinary backup zip (built by scripts/build-sample-reel.mjs)
// and goes through the same checked restore path as a user's own backup.

import { generatePieceId, type ContentPiece } from "@reelchain/shared";
import { freshAiId } from "./aiAnimationGeneration/identifiers.ts";
import { getBlob, putBlob } from "./blobStore.ts";
import { applyRestore, planRestore } from "./vault/restoreBackup.ts";
import { useAiAnimationsStore } from "../store/aiAnimations.ts";
import { usePieceStore } from "../store/piece.ts";

export const SAMPLE_REEL_ID = "pc_sample_pav_bhaji";
const SAMPLE_REEL_URL = "/samples/pav-bhaji.zip";

/** Where to send the visitor: the finished reel, scrolled to its preview. */
export const SAMPLE_REEL_PATH = `/piece/${SAMPLE_REEL_ID}/assemble#preview`;

/** Read the download piece by piece, so a slow connection can show progress. */
async function download(url: string, onProgress?: (percent: number) => void): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The sample could not be downloaded (${response.status}).`);
  const total = Number(response.headers.get("content-length"));
  if (!response.body || !total) return response.blob();
  const reader = response.body.getReader();
  const chunks: BlobPart[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(chunks, { type: "application/zip" });
    chunks.push(value);
    received += value.byteLength;
    onProgress?.(Math.min(99, Math.floor((received / total) * 100)));
  }
}

/** Put the sample into the library. Does nothing if it is already there, so
 *  opening it again never overwrites what the visitor changed. */
export async function loadSampleReel(onProgress?: (percent: number) => void): Promise<void> {
  const existing = usePieceStore.getState().pieces[SAMPLE_REEL_ID];
  if (existing && (await getBlob(`${SAMPLE_REEL_ID}/master`))) return;

  const zip = await download(SAMPLE_REEL_URL, onProgress);

  const local = {
    localPieces: usePieceStore.getState().pieces,
    localAiAnimations: useAiAnimationsStore.getState().animations,
  };
  const plan = await planRestore(zip, local);
  const now = new Date().toISOString();
  const result = await applyRestore(
    zip,
    plan,
    // Only reached with a conflict when the video has gone missing.
    { pieceResolutions: { [SAMPLE_REEL_ID]: "replace" }, aiAnimationResolutions: {} },
    {
      ...local,
      upsertPiece: (restored: ContentPiece) => {
        const piece = { ...restored, createdAt: now, updatedAt: now };
        usePieceStore.setState((s) => ({
          pieces: { ...s.pieces, [piece.id]: piece },
          piece: s.currentPieceId === piece.id ? piece : s.piece,
        }));
      },
      upsertAiAnimation: (animation) => useAiAnimationsStore.getState().add(animation),
      putBlob,
      freshPieceId: generatePieceId,
      freshAiAnimationId: freshAiId,
    },
  );
  if (result.fatal || result.errors.length > 0) {
    throw new Error(result.fatal?.detail ?? result.errors[0].detail);
  }
}
