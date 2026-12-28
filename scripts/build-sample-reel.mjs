#!/usr/bin/env node
// Builds the sample reel that visitors can open from the home page:
// apps/web/public/samples/pav-bhaji.zip, an ordinary ReelChain backup.
//
//   npx tsx scripts/build-sample-reel.mjs                    # keep the video that is in the zip now
//   npx tsx scripts/build-sample-reel.mjs --master video.mp4 # use another video
//
// The video is a 3D pav bhaji cart by Prem Jethwa, drawn in code. The voice is
// computer-made (Kokoro-82M, Apache 2.0) and the sizzle is filtered noise, so
// nothing in the sample belongs to anybody else.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { computeHookScore, expandTemplate, HOOK_TEMPLATES } from "@reelchain/shared";
import { createBackup } from "../apps/web/src/lib/vault/createBackup.ts";
import { newPiece } from "../apps/web/src/store/piece/pieceFactory.ts";
import { PIECES_STORE_VERSION } from "../apps/web/src/store/piece/coreSlice.ts";
import { SAMPLE_REEL_ID } from "../apps/web/src/lib/sampleReel.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "apps/web/public/samples/pav-bhaji.zip");
const at = "2026-12-28T12:00:00.000Z";
const masterKey = `${SAMPLE_REEL_ID}/master`;
const durationMs = 21533;

async function readMaster() {
  const flag = process.argv.indexOf("--master");
  if (flag > 0) return readFileSync(process.argv[flag + 1]);
  if (!existsSync(out)) throw new Error("No sample yet. Pass the video with --master <file>.");
  const zip = await JSZip.loadAsync(readFileSync(out));
  return zip.file(`pieces/${SAMPLE_REEL_ID}/assets/master.mp4`).async("nodebuffer");
}

// [seconds, what is said, what is on screen, extra scene fields]
const plan = [
  [5.1, "Five steps. One big pan. This is how a Mumbai stall makes pav bhaji.",
    "The whole cart at dusk, moving closer", { composition: "solo", primary: { kind: "master_video" } }],
  [4.7, "Chop the vegetables. Cook them soft. Then mash them, right on the pan.",
    "The pan on top, the first three steps below",
    { composition: "split_horizontal", primary: { kind: "master_video" },
      secondary: { kind: "css_animation", cssAnimationId: "numbered-list",
        cssAnimationProps: { items: ["Chop the vegetables", "Cook them soft", "Mash them on the pan"] } } }],
  [3.15, "Now butter. More than you think. Then a little more.",
    "Close on the butter, with a sticker",
    { ...expandTemplate("anchored_sticker", { text: "BUTTER", sub: "more than you think", handX: 50, handY: 24 }), mood: "editorial" }],
  [3.85, "Toast the bread in the same pan, so it soaks up what's left.",
    "The bread toasting around the edge", { composition: "solo", primary: { kind: "master_video" } }],
  [4.733, "Onion on top, lemon on the side. Serve it while it still sizzles.",
    "Back out to the whole cart", { composition: "solo", primary: { kind: "master_video" } }],
];

// Sentence timings, measured on the finished voice track.
const spoken = [
  [0, 1900, "Five steps. One big pan."],
  [1900, 5100, "This is how a Mumbai stall makes pav bhaji."],
  [5100, 6300, "Chop the vegetables."],
  [6300, 7180, "Cook them soft."],
  [7180, 9800, "Then mash them, right on the pan."],
  [9800, 10420, "Now butter."],
  [10420, 11560, "More than you think."],
  [11560, 12950, "Then a little more."],
  [12950, 14760, "Toast the bread in the same pan,"],
  [14760, 16800, "so it soaks up what's left."],
  [16800, 19400, "Onion on top, lemon on the side."],
  [19400, durationMs, "Serve it while it still sizzles."],
];

const master = await readMaster();
const hookText = "5 steps, one big pan: how a Mumbai stall makes pav bhaji";
const template = HOOK_TEMPLATES.find((t) => t.id === "story_open");
const { score } = computeHookScore({
  text: hookText,
  captionTrack: { enabled: true, words: [{ startMs: 0 }] },
  durationMs: template.durationMs,
  hookScene: { templateId: template.id },
});

const piece = {
  ...newPiece({ styleId: "brutalist", themeId: "gold-on-ink" }),
  id: SAMPLE_REEL_ID,
  createdAt: at,
  updatedAt: at,
  label: "Sample: pav bhaji in five steps",
  pipelineStage: "editing",
  research: {
    topic: "How a Mumbai street stall makes pav bhaji",
    sources: [],
    synthesis:
      "Pav bhaji is a spiced vegetable mash served with soft bread rolls. Stalls finish it on a wide, flat iron pan " +
      "called a tawa: the vegetables are mashed in place with butter, and the bread is toasted on the same pan.\n\n" +
      "About this sample: the stall is a 3D scene drawn in code and the voice is computer-made. " +
      "In your own reel, the notes from your research go here.",
  },
  ideation: {
    angles: [
      { id: "ag_sample_steps", title: "Five steps, one pan", pillarId: "karigar-cinema",
        angle: "Count the steps out loud and stay on the pan, so the viewer waits for the next one." },
      { id: "ag_sample_butter", title: "The butter nobody admits to", pillarId: "karigar-cinema",
        angle: "Follow only the butter, from the block to the bread." },
      { id: "ag_sample_sound", title: "Listen before you look", pillarId: "karigar-cinema",
        angle: "Open on a dark screen with the sizzle, then light the stall." },
    ],
    selectedAngleId: "ag_sample_steps",
  },
  brief: {
    targetDurationSec: 30,
    primaryPlatform: "instagram",
    pillarId: "karigar-cinema",
    audienceNote: "People who love street food and have never seen it made up close",
    toneNote: "Warm, short sentences",
  },
  hook: { templateId: template.id, text: hookText, score, scoreReady: score >= 70 },
  script: {
    lines: plan.map(([durationSec, voice, visual], i) => ({ id: `ln_sample_${i + 1}`, voice, visual, durationSec })),
    totalDurationSec: plan.reduce((sum, [seconds]) => sum + seconds, 0),
  },
  storyboard: {
    scenes: plan.map(([durationSec, voice, visualBrief, fields], i) => ({
      id: `sc_sample_${i + 1}`,
      index: i + 1,
      treatment: "plain",
      assetKind: "none",
      voice,
      captionText: voice,
      visualBrief,
      durationSec,
      ...fields,
    })),
  },
  masterFootage: {
    fileRef: masterKey,
    fileMeta: { name: "pav-bhaji-cart.mp4", type: "video/mp4", sizeBytes: master.length, width: 1080, height: 1920, durationMs },
    // Already H.264 at 1080x1920, so there is nothing to convert.
    exportMasterRef: masterKey,
    exportMasterStatus: "ready",
    transcript: {
      createdAt: at,
      source: "manual_paste",
      language: "en",
      sourceFileRef: masterKey,
      segments: spoken.map(([startMs, endMs, text]) => ({ startMs, endMs, text })),
    },
  },
  captionTemplateId: "hormozi-bold",
  // The theme's caption colour is black, which disappears against a night scene.
  captionTemplateOverrides: { textColor: "#ffffff" },
  sfx: [
    { id: "sfx_sample_1", sfxId: "whoosh-1", startSec: 5.05, gainDb: -8 },
    { id: "sfx_sample_2", sfxId: "pop-1", startSec: 10.1, gainDb: -4 },
  ],
};

const { version } = JSON.parse(readFileSync(join(root, "apps/web/package.json"), "utf8"));
const { blob, skippedBlobs } = await createBackup({
  pieces: { [piece.id]: piece },
  aiAnimations: {},
  listBlobKeysForPiece: async () => [masterKey],
  getBlob: async () => new Blob([master], { type: "video/mp4" }),
  appVersion: version,
  piecesStoreVersion: PIECES_STORE_VERSION,
  aiAnimationsStoreVersion: 1,
  rendererDefaultFormatVersion: piece.rendererFormatVersion,
  now: () => new Date(at),
});
if (skippedBlobs.length) throw new Error("The video did not make it into the sample.");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.from(await blob.arrayBuffer()));
console.log(`Wrote ${out} (${(blob.size / 1e6).toFixed(1)} MB), hook score ${score}`);
