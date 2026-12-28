// v0.17 — Phase-4 scene merge.
//
// Takes (oldScenes, newTranscript, diff) and produces (newScenes,
// orphanedAssets). Pure function — no mutation of inputs.
//
// Rules per diff entry:
//
//   "kept"     — Look up the matched old scene by oldSceneId. Copy
//                composition + primary/secondary/tertiary verbatim
//                (including imageRef/videoRef and all editorial
//                state). Re-derive ONLY voice + durationSec +
//                startSec/endSec from the new transcript segment.
//
//   "moved"    — Same as "kept", just placed at the NEW segment's
//                index in the output array. Editorial preserved.
//
//   "modified" — Composition + all uploaded files preserved. BUT
//                walk every pane and stamp *PromptSource = "stale"
//                so the UI flags "the words shifted; the prompt may
//                no longer match" and Stage 2 of the assembler
//                pipeline picks these up next time it runs. Asset
//                FILES untouched.
//
//   "added"    — Fresh scene: composition = "solo", primary =
//                master_video, no secondary/tertiary, no overrides.
//                Stage 1 of the planner can promote it to a fancier
//                composition on the next run.
//
//   "removed"  — Drop the old scene from output. For every pane on
//                the dropped scene that had imageRef or videoRef,
//                emit an OrphanedAsset so the user can drag-attach
//                it to another scene rather than lose the upload.
//
// Identity preservation: scene.id is preserved across kept/moved/
// modified entries. This matters because the Phase-3
// `applyCompositionPlan` and `applyAssetPrompts` actions key by
// sceneId — preserving ids means those planners can match scenes
// across re-derivations and update the right rows.
//
// v0.18 — `lastEditedAt` is similarly preserved across kept / moved /
// modified entries (the existing `{ ...oldScene, ... }` spreads in
// `retimeSceneFromSegment` and `stampSceneStale` carry it forward
// implicitly). `added` entries get no timestamp because
// `makeFreshSceneFromSegment` builds a fresh object literal without
// it; `removed` entries are dropped from the output. This is the
// intended semantic for hasManualEditsSince: a scene the user
// edited that survives the diff still counts as edited; a scene
// they edited that the diff dropped doesn't (their edit work is
// represented in the orphans tray instead).
//
// Indexing: after merging, scene.index is rewritten to (i + 1) so
// the storyboard order stays gap-free. The id stays the same; only
// the index changes.

import { captionFromVoice } from "./captionFromVoice.js";
import { generateSceneId } from "./sceneId.js";

/**
 * Build a fresh scene from scratch — the "added" case AND the
 * default in first-upload mode. Solo composition, master_video as
 * the only pane, no editorial state.
 *
 * @param {{ text: string, startMs: number, endMs: number }} segment
 * @param {number} index  1-based scene index
 * @param {string} [reusedId]  If provided, used as the scene.id;
 *                             otherwise generateSceneId(). Lets the
 *                             first-upload path preserve a
 *                             pre-master scene's id when matched
 *                             1:1 by position.
 * @returns {import("../types.js").Scene}
 */
function makeFreshSceneFromSegment(segment, index, reusedId) {
  const startSec = (segment.startMs ?? 0) / 1000;
  const endSec = (segment.endMs ?? 0) / 1000;
  const durationSec = Math.max(0, endSec - startSec);
  return /** @type {import("../types.js").Scene} */ ({
    id: reusedId ?? generateSceneId(),
    index,
    // legacy `treatment` field — required by the type union; never
    // read post-v0.15 because composition/primary are populated.
    // Use "talking_head_full" as the most neutral legacy default.
    treatment: "talking_head_full",
    voice: segment.text ?? "",
    visualBrief: "",
    durationSec,
    assetKind: "talking_head",
    captionText: captionFromVoice(segment.text),
    composition: "solo",
    primary: { kind: "master_video" },
  });
}

/**
 * Walk a scene's panes, returning a new scene where every pane's
 * *PromptSource has been stamped to "stale". Asset files (imageRef,
 * videoRef, fileMeta) are NEVER touched — only prompt provenance.
 * This is the editorial signal: the words shifted; the prompt may
 * not still describe what the user actually said.
 *
 * @param {import("../types.js").Scene} scene
 * @returns {import("../types.js").Scene}
 */
function stampSceneStale(scene) {
  /** @type {import("../types.js").Scene} */
  const next = { ...scene };
  /** @type {Array<"primary" | "secondary" | "tertiary">} */
  const slots = ["primary", "secondary", "tertiary"];
  for (const slot of slots) {
    const vs = scene[slot];
    if (!vs) continue;
    /** @type {import("../types.js").VisualSource} */
    const patched = { ...vs };
    // Only stamp panes that have an upload-bound or prompt-bound
    // kind. master_video / css_animation / none don't have prompts
    // to invalidate.
    if (vs.kind === "ai_image") {
      patched.imagePromptSource = "stale";
    } else if (vs.kind === "ai_video") {
      patched.videoPromptSource = "stale";
    } else if (vs.kind === "stock_image" || vs.kind === "stock_video") {
      patched.stockSearchQuerySource = "stale";
    }
    next[slot] = patched;
  }
  return next;
}

/**
 * Update a scene's voice + durationSec from a new transcript segment.
 * Preserves everything else verbatim (composition, panes, captions,
 * uploaded files).
 *
 * @param {import("../types.js").Scene} scene
 * @param {{ text: string, startMs: number, endMs: number }} segment
 * @returns {import("../types.js").Scene}
 */
function retimeSceneFromSegment(scene, segment) {
  const startSec = (segment.startMs ?? 0) / 1000;
  const endSec = (segment.endMs ?? 0) / 1000;
  const durationSec = Math.max(0, endSec - startSec);
  return {
    ...scene,
    voice: segment.text ?? scene.voice,
    durationSec,
  };
}

/**
 * v0.17 — Apply a transcript diff to scenes. Pure function.
 *
 * Produces a NEW scenes array per the rules above, plus an array of
 * OrphanedAsset entries for any uploads that lost their scene
 * (`removed` classification).
 *
 * The caller (runFullDerivation) is responsible for persisting the
 * resulting scenes onto the piece and APPENDING the orphanedAssets
 * to piece.orphanedAssets — this function never touches the store.
 *
 * @param {import("../types.js").Scene[]} oldScenes
 * @param {{ segments: Array<{ text: string, startMs: number, endMs: number }> }} newTranscript
 * @param {import("../types.js").MasterChangeDiff} diff
 * @returns {{ scenes: import("../types.js").Scene[], orphanedAssets: import("../types.js").OrphanedAsset[] }}
 */
export function mergeScenesWithDiff(oldScenes, newTranscript, diff) {
  const scenesIn = Array.isArray(oldScenes) ? oldScenes : [];
  const newSegments = Array.isArray(newTranscript?.segments)
    ? newTranscript.segments
    : [];
  const diffEntries = Array.isArray(diff?.segments) ? diff.segments : [];

  // O(1) lookup of old scene by id.
  /** @type {Map<string, import("../types.js").Scene>} */
  const oldScenesById = new Map();
  for (const sc of scenesIn) {
    if (sc?.id) oldScenesById.set(sc.id, sc);
  }
  // Old scene by index (1-based) — used by the first-upload
  // composition-preservation fallback below.
  /** @type {Map<number, import("../types.js").Scene>} */
  const oldScenesByIndex = new Map();
  for (let i = 0; i < scenesIn.length; i++) {
    oldScenesByIndex.set(i + 1, scenesIn[i]);
  }

  // Walk the diff in NEW-segment order — entries with no
  // newSegmentIndex (i.e. removed-only) are skipped here and handled
  // in a second pass below.
  /** @type {import("../types.js").Scene[]} */
  const outScenes = [];
  // Track which old scene ids we've already preserved so a later
  // diff entry can't double-claim the same upload.
  const claimedOldIds = new Set();

  // Build a quick lookup: new-segment-index → diff entry. Defends
  // against malformed diffs that emit out-of-order entries (the
  // diffTranscripts function emits them in order, but external
  // callers may not).
  /** @type {Map<number, import("../types.js").TranscriptSegmentDiff>} */
  const byNewIndex = new Map();
  for (const entry of diffEntries) {
    if (typeof entry.newSegmentIndex === "number") {
      byNewIndex.set(entry.newSegmentIndex, entry);
    }
  }

  for (let ni = 0; ni < newSegments.length; ni++) {
    const segment = newSegments[ni];
    const entry = byNewIndex.get(ni);
    const newIndex = ni + 1;

    if (!entry || entry.kind === "added") {
      // Fresh solo + master_video scene. Index is rewritten below
      // anyway, but pre-set it for clarity.
      outScenes.push(makeFreshSceneFromSegment(segment, newIndex));
      continue;
    }

    const oldScene = entry.oldSceneId
      ? oldScenesById.get(entry.oldSceneId)
      : typeof entry.oldSegmentIndex === "number"
        ? oldScenesByIndex.get(entry.oldSegmentIndex + 1)
        : undefined;

    if (!oldScene || claimedOldIds.has(oldScene.id)) {
      // No old match available (stale id, or already claimed by a
      // duplicate-classified entry). Treat as added.
      outScenes.push(makeFreshSceneFromSegment(segment, newIndex));
      continue;
    }
    claimedOldIds.add(oldScene.id);

    // Re-time + place. For modified, additionally stamp panes
    // stale.
    let next = retimeSceneFromSegment(oldScene, segment);
    if (entry.kind === "modified") {
      next = stampSceneStale(next);
    }
    outScenes.push(next);
  }

  // Second pass — orphan emissions for "removed" entries. These are
  // old scenes whose uploads we don't want to silently drop. We also
  // catch scenes that nobody claimed at all (defensive — diff might
  // have missed them).
  /** @type {import("../types.js").OrphanedAsset[]} */
  const orphanedAssets = [];
  const orphanedAt = diff?.detectedAt ?? new Date().toISOString();

  function emitOrphansFromScene(scene) {
    if (!scene) return;
    /** @type {Array<"primary" | "secondary" | "tertiary">} */
    const slots = ["primary", "secondary", "tertiary"];
    for (const slot of slots) {
      const vs = scene[slot];
      if (!vs) continue;
      const fileRef = vs.imageRef ?? vs.videoRef;
      if (!fileRef) continue;
      const promptText =
        vs.imagePrompt ?? vs.videoPrompt ?? vs.stockSearchQuery ?? undefined;
      orphanedAssets.push({
        fileRef,
        fileMimeType: vs.fileMeta?.type,
        fromSceneId: scene.id,
        fromSceneIndex: scene.index,
        fromPaneSlot: slot,
        originalPrompt: promptText,
        orphanedAt,
      });
    }
  }

  for (const entry of diffEntries) {
    if (entry.kind !== "removed") continue;
    const oldScene = entry.oldSceneId
      ? oldScenesById.get(entry.oldSceneId)
      : typeof entry.oldSegmentIndex === "number"
        ? oldScenesByIndex.get(entry.oldSegmentIndex + 1)
        : undefined;
    if (!oldScene || claimedOldIds.has(oldScene.id)) continue;
    claimedOldIds.add(oldScene.id);
    emitOrphansFromScene(oldScene);
  }

  // Defensive sweep: any old scene the diff didn't address (because
  // it was malformed) AND that has uploads → also emit orphans. The
  // user has uploads they don't want silently discarded just because
  // a third-party diff source didn't enumerate the scene.
  for (const sc of scenesIn) {
    if (claimedOldIds.has(sc.id)) continue;
    emitOrphansFromScene(sc);
  }

  // Renumber output scenes (1-based contiguous).
  const renumbered = outScenes.map((sc, i) => ({ ...sc, index: i + 1 }));

  return { scenes: renumbered, orphanedAssets };
}

/**
 * v0.17 — First-upload merge.
 *
 * When master is uploaded for the first time on a piece (no
 * oldTranscript), we produce one solo + master_video scene per new
 * transcript segment, exactly mirroring the recording. The user's
 * pre-master script-based storyboard is treated as scaffolding and
 * replaced 1:1.
 *
 * Best-effort exception: if any pre-master scene at position N had a
 * non-default composition (anything other than "solo" — the user
 * explicitly chose a split or PIP layout), preserve that composition
 * on the new scene at position N. Asset uploads on the pre-master
 * scenes are NOT preserved (they were keyed against scenes that
 * don't really exist anymore).
 *
 * @param {import("../types.js").Scene[]} oldScenes  pre-master scaffolding
 * @param {{ segments: Array<{ text: string, startMs: number, endMs: number }> }} newTranscript
 * @returns {{ scenes: import("../types.js").Scene[], orphanedAssets: import("../types.js").OrphanedAsset[] }}
 */
export function buildScenesFromFirstUploadTranscript(oldScenes, newTranscript) {
  const scenesIn = Array.isArray(oldScenes) ? oldScenes : [];
  const newSegments = Array.isArray(newTranscript?.segments)
    ? newTranscript.segments
    : [];

  /** @type {import("../types.js").Scene[]} */
  const out = [];
  for (let ni = 0; ni < newSegments.length; ni++) {
    const segment = newSegments[ni];
    const matchedOld = scenesIn[ni];
    const reusedId = matchedOld?.id;
    const fresh = makeFreshSceneFromSegment(segment, ni + 1, reusedId);

    // Composition preservation: only when the pre-master scene
    // chose something other than "solo" (the default). Anything
    // else means the user expressed editorial intent.
    if (
      matchedOld?.composition &&
      matchedOld.composition !== "solo"
    ) {
      fresh.composition = matchedOld.composition;
      // Preserve secondary/tertiary KINDS only — uploads are not
      // re-bound (no upload preservation in first-upload mode per
      // spec §D.4).
      if (matchedOld.secondary) {
        fresh.secondary = { kind: matchedOld.secondary.kind };
      }
      if (matchedOld.tertiary) {
        fresh.tertiary = { kind: matchedOld.tertiary.kind };
      }
    }

    out.push(fresh);
  }

  // First-upload mode: pre-master assets aren't carried over (they
  // were never bound to recorded segments). The caller — knowing
  // this is the first-upload path — does not append orphanedAssets.
  // Returned for shape parity with mergeScenesWithDiff.
  return { scenes: out, orphanedAssets: [] };
}
