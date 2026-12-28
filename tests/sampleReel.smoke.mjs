// tests/sampleReel.smoke.mjs
//
// The sample reel that visitors open from the home page: it restores cleanly,
// has something on every step, and its captions match what is said.
//
// Run:
//   npx tsx tests/sampleReel.smoke.mjs

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildLocalCaptionTrack } from "../apps/web/src/lib/renderPiece.ts";
import { SAMPLE_REEL_ID } from "../apps/web/src/lib/sampleReel.ts";
import { applyRestore, planRestore } from "../apps/web/src/lib/vault/restoreBackup.ts";

const zip = readFileSync(new URL("../apps/web/public/samples/pav-bhaji.zip", import.meta.url));
assert.ok(zip.length < 25 * 1024 * 1024, "fits the per-file limit of free static hosts");

const restored = [];
const blobs = new Map();
const local = { localPieces: {}, localAiAnimations: {} };
const plan = await planRestore(new Uint8Array(zip), local);
const result = await applyRestore(
  new Uint8Array(zip),
  plan,
  { pieceResolutions: {}, aiAnimationResolutions: {} },
  {
    ...local,
    upsertPiece: (piece) => restored.push(piece),
    upsertAiAnimation: () => {},
    putBlob: async (key, blob) => void blobs.set(key, blob),
    freshPieceId: () => "unused",
    freshAiAnimationId: () => "unused",
  },
);
assert.equal(result.fatal ?? null, null);
assert.deepEqual(result.errors, []);
assert.equal(restored.length, 1);

const [piece] = restored;
assert.equal(piece.id, SAMPLE_REEL_ID);
assert.ok(blobs.has(piece.masterFootage.fileRef), "the video came with it");
assert.equal(piece.masterFootage.transcript.sourceFileRef, piece.masterFootage.fileRef);

assert.ok(piece.research.synthesis && piece.brief.pillarId, "research and brief are filled in");
assert.ok(piece.ideation.angles.some((a) => a.id === piece.ideation.selectedAngleId));
assert.ok(piece.hook.scoreReady, "the hook passes the app's own score");
assert.equal(piece.script.lines.length, piece.storyboard.scenes.length);

const planned = piece.storyboard.scenes.reduce((sum, s) => sum + s.durationSec, 0);
assert.ok(Math.abs(planned * 1000 - piece.masterFootage.fileMeta.durationMs) < 50, "scenes fill the video exactly");

const track = buildLocalCaptionTrack(piece);
assert.deepEqual(
  track.blocks.map((b) => b.words.map((w) => w.text).join(" ")),
  piece.script.lines.map((l) => l.voice),
  "every spoken word is captioned",
);

console.log("sampleReel: all checks passed");
