// v0.17 — Phase-4 smoke tests.
//
// Not a real test framework — this file is run via plain `node` to
// sanity-check the diff + merge utilities against the §L acceptance
// criteria. Intentionally has no devDependencies; the shared utils
// are pure ESM with no external imports, so node can run the source
// directly.
//
// Run with: node tests/diffTranscripts.smoke.mjs
//
// Each test prints PASS or FAIL with a short context line. A non-zero
// exit code on FAIL lets CI gate releases on this if we ever wire it.

import {
  diffTranscripts,
  summarizeDiff,
} from "../packages/shared/src/utils/diffTranscripts.js";
import {
  mergeScenesWithDiff,
  buildScenesFromFirstUploadTranscript,
} from "../packages/shared/src/utils/mergeScenesWithDiff.js";

let failed = 0;

function assert(cond, label) {
  if (cond) {
    console.log("PASS:", label);
  } else {
    console.error("FAIL:", label);
    failed++;
  }
}

function deepEq(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ── §L #12 — determinism ─────────────────────────────────────────
{
  const a = {
    createdAt: "2026-01-01T00:00:00Z",
    segments: [
      { startMs: 0, endMs: 1000, text: "hello world" },
      { startMs: 1000, endMs: 2000, text: "this is a test" },
    ],
  };
  const b = {
    createdAt: "2026-01-02T00:00:00Z",
    segments: [
      { startMs: 0, endMs: 1000, text: "hello world" },
      { startMs: 1000, endMs: 2000, text: "this is a test" },
    ],
  };
  // Strip detectedAt for comparison since it uses Date.now.
  const d1 = diffTranscripts(a, b);
  const d2 = diffTranscripts(a, b);
  const norm = (d) => ({
    segments: d.segments,
    resolved: d.resolved,
    oldTranscriptCreatedAt: d.oldTranscriptCreatedAt,
    newTranscriptCreatedAt: d.newTranscriptCreatedAt,
  });
  assert(deepEq(norm(d1), norm(d2)), "diffTranscripts deterministic on identical input");
}

// ── §L #5 — Re-upload identical = all kept ───────────────────────
{
  const t = {
    createdAt: "2026-01-01T00:00:00Z",
    segments: [
      { startMs: 0, endMs: 1000, text: "first segment text" },
      { startMs: 1000, endMs: 2000, text: "second segment text" },
      { startMs: 2000, endMs: 3000, text: "third segment text" },
    ],
  };
  const diff = diffTranscripts(t, t);
  const sum = summarizeDiff(diff);
  assert(sum.kept === 3, `identical re-upload = 3 kept (got ${sum.kept})`);
  assert(sum.modified + sum.added + sum.removed === 0, "no mod/add/remove for identical");
}

// ── §L #6 — Re-upload + 1 added segment ──────────────────────────
{
  const oldTx = {
    segments: [
      { startMs: 0, endMs: 1000, text: "alpha bravo charlie" },
      { startMs: 1000, endMs: 2000, text: "delta echo foxtrot" },
    ],
  };
  const newTx = {
    segments: [
      { startMs: 0, endMs: 1000, text: "alpha bravo charlie" },
      { startMs: 1000, endMs: 2000, text: "delta echo foxtrot" },
      { startMs: 2000, endMs: 3000, text: "golf hotel india" },
    ],
  };
  const diff = diffTranscripts(oldTx, newTx);
  const sum = summarizeDiff(diff);
  assert(sum.kept === 2 && sum.added === 1, `appended segment: 2 kept + 1 added (got kept=${sum.kept}, added=${sum.added})`);
}

// ── §L #7 — Re-upload with 1 removed ─────────────────────────────
{
  const oldTx = {
    segments: [
      { startMs: 0, endMs: 1000, text: "first sentence here" },
      { startMs: 1000, endMs: 2000, text: "second sentence here" },
      { startMs: 2000, endMs: 3000, text: "third sentence here" },
    ],
  };
  const newTx = {
    segments: [
      { startMs: 0, endMs: 1000, text: "first sentence here" },
      { startMs: 1000, endMs: 2000, text: "third sentence here" },
    ],
  };
  const diff = diffTranscripts(oldTx, newTx);
  const sum = summarizeDiff(diff);
  // The "second" line dropped → either 2 kept + 1 removed, OR
  // 1 kept + 1 moved + 1 removed (the third moved up by 1 position).
  // |dn - do| = |1 - 2| = 1 < 2 → still kept.
  assert(sum.removed === 1, `removed-mid: 1 removed (got ${sum.removed})`);
  assert(sum.kept + sum.moved === 2, `removed-mid: 2 surviving (got ${sum.kept + sum.moved})`);
}

// ── §L #8 — Re-upload with materially different wording ──────────
{
  const oldTx = {
    segments: [
      { startMs: 0, endMs: 1000, text: "let me show you my grandmother bangle" },
      { startMs: 1000, endMs: 2000, text: "the receipt is from 1987" },
    ],
  };
  const newTx = {
    segments: [
      // Swapped half the words; should land in modified
      { startMs: 0, endMs: 1000, text: "let me show you my grandfather bracelet today" },
      // Stays similar
      { startMs: 1000, endMs: 2000, text: "the receipt is from 1987" },
    ],
  };
  const diff = diffTranscripts(oldTx, newTx);
  const sum = summarizeDiff(diff);
  assert(
    sum.modified >= 1,
    `materially changed first segment classifies as modified (got ${sum.modified}; ${JSON.stringify(diff.segments)})`,
  );
}

// ── Edge: oldTx empty → all added ───────────────────────────────
{
  const diff = diffTranscripts(null, {
    segments: [
      { startMs: 0, endMs: 1000, text: "fresh start" },
      { startMs: 1000, endMs: 2000, text: "another segment" },
    ],
  });
  const sum = summarizeDiff(diff);
  assert(sum.added === 2, `oldTx empty → 2 added (got ${sum.added})`);
}

// ── Edge: newTx empty → all removed ─────────────────────────────
{
  const diff = diffTranscripts(
    {
      segments: [
        { startMs: 0, endMs: 1000, text: "going away" },
      ],
    },
    null,
  );
  const sum = summarizeDiff(diff);
  assert(sum.removed === 1, `newTx empty → 1 removed (got ${sum.removed})`);
}

// ── Edge: both empty → resolved diff ────────────────────────────
{
  const diff = diffTranscripts(null, null);
  assert(diff.segments.length === 0 && diff.resolved === true, "both empty → resolved");
}

// ── mergeScenesWithDiff — kept preserves uploads ────────────────
{
  const oldScenes = [
    {
      id: "sc_1",
      index: 1,
      treatment: "talking_head_full",
      voice: "old text here",
      visualBrief: "",
      durationSec: 1,
      assetKind: "talking_head",
      composition: "split_horizontal",
      primary: { kind: "master_video" },
      secondary: {
        kind: "ai_image",
        imageRef: "piece1/sc_1/secondary",
        imagePrompt: "the original prompt",
      },
    },
  ];
  const newTranscript = {
    segments: [
      { startMs: 0, endMs: 2000, text: "old text here" }, // identical → kept
    ],
  };
  const diff = diffTranscripts(
    { segments: [{ startMs: 0, endMs: 1000, text: "old text here" }] },
    newTranscript,
    { oldScenesById: new Map([[0, "sc_1"]]) },
  );
  const merged = mergeScenesWithDiff(oldScenes, newTranscript, diff);
  assert(merged.scenes.length === 1, "kept: 1 scene out");
  assert(merged.scenes[0].id === "sc_1", "kept: scene id preserved");
  assert(merged.scenes[0].composition === "split_horizontal", "kept: composition preserved");
  assert(
    merged.scenes[0].secondary?.imageRef === "piece1/sc_1/secondary",
    "kept: imageRef preserved through retime",
  );
  assert(merged.orphanedAssets.length === 0, "kept: no orphans");
  assert(merged.scenes[0].durationSec === 2, "kept: durationSec re-derived from new segment");
  assert(
    merged.scenes[0].secondary?.imagePromptSource !== "stale",
    "kept: prompt NOT marked stale (was kept, not modified)",
  );
}

// ── mergeScenesWithDiff — modified stamps stale, preserves files ──
{
  const oldScenes = [
    {
      id: "sc_a",
      index: 1,
      treatment: "talking_head_full",
      voice: "let me show you my grandmother bangle",
      visualBrief: "",
      durationSec: 1,
      assetKind: "talking_head",
      composition: "solo",
      primary: {
        kind: "ai_image",
        imageRef: "piece1/sc_a/primary",
        imagePrompt: "grandmother bangle on velvet",
        imagePromptSource: "ai",
      },
    },
  ];
  // Word swap → modified band
  const oldTx = {
    segments: [
      { startMs: 0, endMs: 1000, text: "let me show you my grandmother bangle" },
    ],
  };
  const newTx = {
    segments: [
      { startMs: 0, endMs: 1000, text: "let me show you my grandfather bracelet today" },
    ],
  };
  const diff = diffTranscripts(oldTx, newTx, { oldScenesById: new Map([[0, "sc_a"]]) });
  const merged = mergeScenesWithDiff(oldScenes, newTx, diff);
  assert(merged.scenes.length === 1, "modified: 1 scene out");
  assert(merged.scenes[0].id === "sc_a", "modified: scene id preserved");
  assert(
    merged.scenes[0].primary?.imageRef === "piece1/sc_a/primary",
    "modified: imageRef PRESERVED",
  );
  assert(
    merged.scenes[0].primary?.imagePromptSource === "stale",
    `modified: imagePromptSource = 'stale' (got ${merged.scenes[0].primary?.imagePromptSource})`,
  );
}

// ── mergeScenesWithDiff — removed emits orphans ─────────────────
{
  const oldScenes = [
    {
      id: "sc_drop",
      index: 1,
      treatment: "talking_head_full",
      voice: "this segment will go away",
      visualBrief: "",
      durationSec: 1,
      assetKind: "talking_head",
      composition: "solo",
      primary: {
        kind: "ai_image",
        imageRef: "piece1/sc_drop/primary",
        imagePrompt: "fancy thing",
      },
    },
  ];
  const oldTx = {
    segments: [{ startMs: 0, endMs: 1000, text: "this segment will go away" }],
  };
  const newTx = { segments: [] };
  const diff = diffTranscripts(oldTx, newTx, { oldScenesById: new Map([[0, "sc_drop"]]) });
  const merged = mergeScenesWithDiff(oldScenes, newTx, diff);
  assert(merged.scenes.length === 0, "removed-only: zero scenes out");
  assert(merged.orphanedAssets.length === 1, `removed: 1 orphan (got ${merged.orphanedAssets.length})`);
  assert(
    merged.orphanedAssets[0].fileRef === "piece1/sc_drop/primary",
    "removed: orphan fileRef captured",
  );
  assert(
    merged.orphanedAssets[0].fromSceneId === "sc_drop",
    "removed: orphan fromSceneId captured",
  );
}

// ── buildScenesFromFirstUploadTranscript — solo + master_video ──
{
  const built = buildScenesFromFirstUploadTranscript([], {
    segments: [
      { startMs: 0, endMs: 1500, text: "first" },
      { startMs: 1500, endMs: 3000, text: "second" },
    ],
  });
  assert(built.scenes.length === 2, "first-upload: 2 scenes");
  assert(built.scenes[0].composition === "solo", "first-upload: composition solo");
  assert(built.scenes[0].primary?.kind === "master_video", "first-upload: primary master_video");
  assert(built.scenes[0].durationSec === 1.5, "first-upload: durationSec from segment");
  assert(built.orphanedAssets.length === 0, "first-upload: no orphans");
}

// ── First-upload preserves non-default composition by position ──
{
  const oldScenes = [
    {
      id: "sc_1",
      index: 1,
      treatment: "split_left_right",
      voice: "",
      visualBrief: "",
      durationSec: 1,
      assetKind: "talking_head",
      composition: "split_vertical",
      primary: { kind: "master_video" },
      secondary: { kind: "ai_image" },
    },
  ];
  const built = buildScenesFromFirstUploadTranscript(oldScenes, {
    segments: [
      { startMs: 0, endMs: 1500, text: "first" },
      { startMs: 1500, endMs: 3000, text: "second" },
    ],
  });
  assert(
    built.scenes[0].composition === "split_vertical",
    `first-upload: non-default composition preserved (got ${built.scenes[0].composition})`,
  );
  assert(built.scenes[1].composition === "solo", "first-upload: 2nd scene defaults to solo");
}

// ── Summary ─────────────────────────────────────────────────────
console.log(failed === 0 ? "\nAll smoke tests passed." : `\n${failed} test(s) failed.`);
if (failed > 0) process.exit(1);
