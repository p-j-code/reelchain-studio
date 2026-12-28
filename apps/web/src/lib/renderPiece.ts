// v0.17 — Piece rendering helpers, shared between AssembleStep and
// the Phase-4 `runFullDerivation` orchestrator.
//
// These three functions previously lived inside AssembleStep.tsx as
// local helpers. Phase 4's auto-derivation pipeline needs to do the
// same render work programmatically (no React, no UI), so they're
// extracted to a plain module that both call sites import.
//
// What's here:
//   - applyTranscriptSplits — Phase-3 caption-enhancement splits
//     pre-pass (segments × splits → expanded segments + reindexed
//     enhancements, with proportional emphasis array slicing).
//   - buildLocalCaptionTrack — derive a CaptionTrack from a piece
//     (transcript-first, script-line fallback). Returns null when
//     the piece has neither.
//   - buildAssembledHtml — invoke the deterministic
//     compositionRenderer + bake the canonical player script,
//     producing the storage-form HTML stored at piece.assembledReel.
//
// No new behavior — just extraction. AssembleStep now imports these
// instead of defining them locally; the originals were
// byte-identical.

import {
  buildCaptionTrackFromScript,
  buildCaptionTrackFromTranscript,
  captionFromVoice,
  fitScenesToDuration,
  makeStoragePathContext,
  renderPieceHtml,
  type CaptionTrack,
  type ContentPiece,
} from "@reelchain/shared";
import { bakePlayerScript } from "./bakePlayerScript.ts";

/**
 * Apply Phase-3 caption-enhancement splits to a transcript segment
 * list. Returns a NEW segments array with splits applied, plus a NEW
 * enhancements array with `segmentIndex` values rewritten to point
 * at the correct post-split segment.
 *
 * Each split point produces two adjacent segments: one covering
 * [startMs, splitAbsoluteMs] with the first N words, and one covering
 * [splitAbsoluteMs, endMs] with the remaining words. The
 * enhancement's `emphasis` array is sliced proportionally so each
 * sub-segment ends up with its own emphasis booleans.
 */
export function applyTranscriptSplits(
  segments: ReadonlyArray<{ startMs: number; endMs: number; text: string }>,
  enhancements: ReadonlyArray<{
    segmentIndex: number;
    emphasis: boolean[];
    split:
      | ReadonlyArray<{ afterWordIndex: number; atRelativeMs: number }>
      | null;
  }>,
): {
  segments: Array<{ startMs: number; endMs: number; text: string }>;
  enhancements: Array<{
    segmentIndex: number;
    emphasis: boolean[];
    split: null;
  }>;
} {
  const outSegs: Array<{ startMs: number; endMs: number; text: string }> = [];
  const outEnh: Array<{
    segmentIndex: number;
    emphasis: boolean[];
    split: null;
  }> = [];

  // Index enhancements by segmentIndex.
  const enhByIdx = new Map<number, (typeof enhancements)[number]>();
  for (const e of enhancements) enhByIdx.set(e.segmentIndex, e);

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const enh = enhByIdx.get(i);
    const splits =
      enh?.split && enh.split.length > 0
        ? [...enh.split].sort((a, b) => a.afterWordIndex - b.afterWordIndex)
        : null;

    if (!splits) {
      const newIndex = outSegs.length;
      outSegs.push({ ...seg });
      if (enh) {
        outEnh.push({
          segmentIndex: newIndex,
          emphasis: [...enh.emphasis],
          split: null,
        });
      }
      continue;
    }

    // Apply splits in order. Each split point's afterWordIndex is in
    // the ORIGINAL segment's coordinates; we walk and accumulate.
    const segWords = (seg.text ?? "").trim().split(/\s+/).filter(Boolean);
    const segDurMs = Math.max(0, seg.endMs - seg.startMs);
    let cursorWord = 0;
    let cursorMs = 0;
    const baseEmphasis =
      enh &&
      Array.isArray(enh.emphasis) &&
      enh.emphasis.length === segWords.length
        ? enh.emphasis
        : null;

    const points = [
      ...splits.map((s) => ({
        afterWordIndex: Math.max(
          0,
          Math.min(segWords.length, s.afterWordIndex),
        ),
        atRelativeMs: Math.max(0, Math.min(segDurMs, s.atRelativeMs)),
      })),
      // Sentinel at the end so the last sub-segment is emitted by the
      // same loop body.
      { afterWordIndex: segWords.length, atRelativeMs: segDurMs },
    ];

    for (const pt of points) {
      const subWords = segWords.slice(cursorWord, pt.afterWordIndex);
      if (subWords.length === 0) {
        cursorWord = pt.afterWordIndex;
        cursorMs = pt.atRelativeMs;
        continue;
      }
      const subStartMs = seg.startMs + cursorMs;
      const subEndMs = seg.startMs + pt.atRelativeMs;
      const newIndex = outSegs.length;
      outSegs.push({
        startMs: subStartMs,
        endMs: subEndMs,
        text: subWords.join(" "),
      });
      if (baseEmphasis) {
        outEnh.push({
          segmentIndex: newIndex,
          emphasis: baseEmphasis.slice(cursorWord, pt.afterWordIndex),
          split: null,
        });
      }
      cursorWord = pt.afterWordIndex;
      cursorMs = pt.atRelativeMs;
    }
  }

  return { segments: outSegs, enhancements: outEnh };
}

/**
 * Single source of truth for caption text + timing. Tries the master
 * transcript first (real spoken timings); if no transcript exists yet
 * (pre-recording state), falls back to a draft built from script lines
 * so the user gets a useful preview during planning. The draft track
 * has `isDraft: true` and is replaced — not merged — the moment a
 * transcript becomes available.
 *
 * Returns null only when there's nothing to caption at all (no
 * transcript AND no script lines). Callers store this on
 * piece.captionTrack.
 */
export function buildLocalCaptionTrack(
  piece: ContentPiece,
): CaptionTrack | null {
  const master = piece.masterFootage;
  const masterDurationSec =
    typeof master?.fileMeta?.durationMs === "number"
      ? master.fileMeta.durationMs / 1000
      : null;
  const fitted = fitScenesToDuration(piece.storyboard.scenes, masterDurationSec);
  const usableScenes = fitted.scenes;
  let cursor = 0;
  const builderScenes = usableScenes.map((s, i) => {
    const original = piece.storyboard.scenes[i];
    const dur = Number(s.durationSec) || 0;
    const startSec = cursor;
    const endSec =
      i === usableScenes.length - 1 && masterDurationSec !== null
        ? masterDurationSec
        : startSec + dur;
    cursor = endSec;
    return {
      id: original?.id ?? `scene-${i + 1}`,
      index: i + 1,
      treatment: original?.composition ?? original?.treatment ?? "solo",
      startSec,
      endSec,
      durationSec: Math.max(0, endSec - startSec),
      captionText:
        typeof original?.captionText === "string" &&
        original.captionText.length > 0
          ? original.captionText
          : captionFromVoice(original?.voice),
    };
  });

  if (
    master?.transcript &&
    master.transcript.sourceFileRef === master.fileRef
  ) {
    const enhancements = piece.captionEnhancements ?? [];
    const { segments: workingSegments, enhancements: workingEnhancements } =
      enhancements.length > 0
        ? applyTranscriptSplits(master.transcript.segments, enhancements)
        : { segments: master.transcript.segments, enhancements };
    const transcriptTrack = buildCaptionTrackFromTranscript(
      builderScenes,
      workingSegments,
      workingEnhancements,
    ) as CaptionTrack | null;
    if (transcriptTrack) return transcriptTrack;
  }

  // Script-line fallback — pre-recording draft.
  const scriptTrack = buildCaptionTrackFromScript(
    builderScenes,
    piece.script.lines,
  ) as CaptionTrack | null;
  return scriptTrack;
}

/**
 * Render the storage-form HTML for a piece using the deterministic
 * compositionRenderer + canonical player script. Storage form means:
 * relative paths (`./footage.mp4`, `./assets/scene-N-…`), NOT blob
 * URLs. blobUrlForReel rewrites these to blob: URLs at preview time.
 */
export function buildAssembledHtml(
  piece: ContentPiece,
  style: { id: string; fonts?: { display?: string; body?: string } },
  theme: {
    id: string;
    ink: string;
    bone: string;
    accent: string;
    accentDeep: string;
    accentGlow: string;
  },
  displayFontId: string,
  bodyFontId: string,
): string {
  const ctx = makeStoragePathContext({
    style: { id: style.id, fonts: style.fonts },
    theme: {
      id: theme.id,
      ink: theme.ink,
      bone: theme.bone,
      accent: theme.accent,
      accentDeep: theme.accentDeep,
      accentGlow: theme.accentGlow,
    },
    displayFontId,
    bodyFontId,
    framing: piece.masterFootage?.framing,
  });
  const rawHtml = renderPieceHtml(piece, ctx);
  const totalDurationSec = piece.storyboard.scenes.reduce(
    (a, s) => a + (Number(s.durationSec) || 0),
    0,
  );
  // v0.38-phase-1 (req #32) — bake the player on the real master-footage
  // timeline. bakePlayerScript fits SCENES + TOTAL to the master
  // duration (no-op without a master / within tolerance), keeping scene
  // activation aligned with the master pixels and the caption track.
  const masterDurationSec =
    typeof piece.masterFootage?.fileMeta?.durationMs === "number"
      ? piece.masterFootage.fileMeta.durationMs / 1000
      : null;
  return bakePlayerScript({
    html: rawHtml,
    scenes: piece.storyboard.scenes,
    totalDurationSec,
    masterDurationSec,
  });
}
