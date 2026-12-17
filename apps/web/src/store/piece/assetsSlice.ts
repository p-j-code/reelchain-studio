// apps/web/src/store/piece/assetsSlice.ts
//
// v0.38-phaseD1 — extracted from the monolithic store/piece.ts.
//
// Master footage (upload + normalize + preview proxy), per-scene
// asset slots, asset prompts, master transcript, and the v0.17
// master-change machinery (pending diff, orphans, auto-derive
// policy, diff thresholds).
//
// All per-piece mutations go through mutateCurrent. Two
// EXCEPTIONS, documented below:
//
//   1. setMasterFootage's normalize + proxy runner callbacks
//      (extracted to ./assetsMasterFootageRunner.js for line-cap
//      reasons). These run AFTER the initial mutateCurrent commit,
//      from queueMicrotask-deferred async runners that may
//      complete after the user navigates to a different piece.
//      They mutate pieces[id] BY-ID with an explicit mirror-update
//      branch guarded on `currentPieceId === id`. This is the
//      v0.37.0b "dual update" pattern; it's not a slice-level
//      escape hatch, just the runner sites following the same
//      mirror-sync rule the by-id actions in coreSlice use.
//
// These exceptions are by design and are why the smoke test's
// grep pattern uses `set(\s*\{` (literal-object form), which
// matches neither the runner callbacks (they use `set((s) =>
// {...})` functional form inside the helper) nor any action body
// in this file.

import type { StateCreator } from "zustand";

import {
  alignScenesToTranscript,
  buildPromptForSlot,
  type AssetPromptEntry,
  type AssetSlot,
  type AutoDerivePolicy,
  type ContentPiece,
  type DiffThresholds,
  type FramingRect,
  type MasterChangeDiff,
  type MasterFootage,
  type MasterTranscript,
  type OrphanedAsset,
  type Scene,
  type TranscriptAlignmentMode,
  type VisualSource,
} from "@reelchain/shared";
import {
  isMasterNormalizeSupported,
  runMasterNormalize,
} from "../../lib/normalizeMasterClient.js";
import { useProfileStore } from "../profile.js";

import { mutateCurrent } from "./mutateHelpers.js";
import {
  buildNormalizeRunCallbacks,
  buildProxyRunCallbacks,
} from "./assetsMasterFootageRunner.js";
import type { PieceStore } from "./index.js";

export interface AssetsSlice {
  /**
   * Set / replace / clear master footage. See pre-phaseD1
   * piece.ts JSDoc (lines 178–210) for the full reset semantics —
   * preserved here without alteration. Schedules v0.37.0a
   * normalize and v0.37.0b preview proxy runs as side effects.
   */
  setMasterFootage: (
    footage: MasterFootage | undefined,
    options?: { resetDerivedState: boolean },
  ) => void;
  /** v0.10 — Set or clear the master footage framing rectangle. */
  setMasterFootageFraming: (framing: FramingRect | undefined) => void;
  setSceneAssetSlots: (sceneId: string, slots: AssetSlot[]) => void;
  patchAssetSlot: (
    sceneId: string,
    slotId: string,
    patch: Partial<AssetSlot>,
  ) => void;

  // ── v0.13 actions (master video transcript) ──────────────────
  setMasterTranscript: (transcript: MasterTranscript) => boolean;
  clearMasterTranscript: () => void;
  applyTranscriptToScenes: (
    mode?: TranscriptAlignmentMode,
    rewriteCaptions?: boolean,
  ) => string[];

  // ── v0.16 Phase-3 asset prompts + slot machinery ─────────────
  applyAssetPrompts: (entries: AssetPromptEntry[]) => void;
  addAssetSlot: (
    sceneId: string,
    paneSlot: "primary" | "secondary" | "tertiary",
    kind: "ai_image" | "stock_image" | "ai_video" | "stock_video",
  ) => void;

  // ── v0.17 master-change machinery ────────────────────────────
  setPendingMasterChange: (diff: MasterChangeDiff | undefined) => void;
  resolveMasterChange: () => void;
  setAutoDerivePolicy: (policy: AutoDerivePolicy) => void;
  appendOrphanedAssets: (orphans: OrphanedAsset[]) => void;
  removeOrphanedAsset: (fileRef: string) => void;

  // ── v0.18 polish ─────────────────────────────────────────────
  setDiffThresholds: (thresholds: DiffThresholds | undefined) => void;
}

export const createAssetsSlice: StateCreator<
  PieceStore,
  [],
  [],
  AssetsSlice
> = (set, get) => ({
  // ── v0.6 actions ──────────────────────────────────────────
  // All operate on the CURRENT piece via mutateCurrent — same
  // pattern as setTopic / patchHook / etc., so the mirror stays
  // in sync without ceremony.

  setMasterFootage: (footage, options) => {
    set((s) =>
      mutateCurrent(s, (p) => {
        const reset = options?.resetDerivedState === true;
        // v0.37.0a — Defensive: a fresh master upload clears the
        // three v0.37.0a normalize-runner fields. Even if the
        // caller (InlineMasterUpload / AssetsStep / ReplaceMaster
        // Modal) passed an object missing them, we explicitly
        // strip them here so a re-upload after a previous
        // failed/ready run starts from a clean state. The
        // runner kicked off below sees status===undefined and
        // proceeds normally; previous in-flight runs detect
        // the fileRef change via re-read and discard their
        // output (see normalizeMasterClient.ts step 9).
        //
        // v0.37.0b — Phase 2. A fresh master upload also
        // invalidates the preview proxy. We clear the three
        // proxy fields here; the proxy run is re-scheduled
        // from inside the normalize callbacks' markReady once
        // the new normalize succeeds (see proxy scheduling
        // block further down in this action).
        const cleanedFootage = {
          ...footage,
          exportMasterRef: undefined,
          exportMasterStatus: undefined,
          exportMasterError: undefined,
          previewProxyRef: undefined,
          previewProxyStatus: undefined,
          previewProxyError: undefined,
        } as MasterFootage;
        const next = {
          ...p,
          masterFootage: cleanedFootage,
          // Footage change invalidates the assembled HTML — drop it
          // so the user knows to regenerate. (The HTML hard-codes
          // ./footage.mp4 anyway, so the file path is fine; what's
          // stale is the duration baked into the JS.)
          assembledReel: undefined,
        };
        if (!reset) return next;
        // v0.28.0d — opt-in deep reset. Clears state that was
        // tuned against the previous master video:
        //
        //   - assemblerState: pipeline timestamps (e.g.
        //     compositionPlannedAt) no longer reflect the new
        //     video. Reset to fresh idle so the UI shows
        //     "ready to run" instead of "✓ ran 2m ago".
        //   - scenes[].handX/handY: anchor coords were tuned
        //     against the prior hand position; under the new
        //     video the same scene number probably has the
        //     hand in a different spot. Default fallback
        //     (50, 70) re-applies until the user re-anchors.
        //
        // Deliberately preserved (see action JSDoc for
        // rationale): brief, script, research, scenes[]
        // composition / kind / pane assignments (composition
        // shape may be partially user-edited — clobbering it
        // would lose work), captionTrack, captionTemplate,
        // pendingMasterChange (v0.17 transcript-diff flow is
        // orthogonal — it operates if/when the new video is
        // re-transcribed).
        return {
          ...next,
          assemblerState: { stage: "idle" as const },
          storyboard: {
            ...p.storyboard,
            scenes: p.storyboard.scenes.map((sc) => {
              const { handX: _hx, handY: _hy, ...rest } = sc;
              return rest as Scene;
            }),
          },
        };
      }),
    );

    // v0.37.0a — Schedule upload-time normalize.
    //
    // The runner is async, idempotent, and de-duped by pieceId
    // (see normalizeMasterClient.ts). We fire-and-forget via a
    // microtask so the store mutation above is FULLY committed
    // before the runner reads the piece back — Zustand's set()
    // is synchronous so technically a same-tick read would also
    // see the new state, but the microtask gate is cheap and
    // makes the ordering invariant explicit.
    //
    // If the environment lacks SharedArrayBuffer (no COOP/COEP
    // headers, e.g. local dev without the vite plugin
    // configured), the runner can't load ffmpeg.wasm and would
    // immediately fail. Skip scheduling in that case — the
    // status stays undefined, blobUrlForReel falls back to
    // fileRef (no warning), and HEVC sources will just not
    // preview correctly in Chromium. The user can fix this by
    // running with the right headers; until then the prior
    // behaviour (pre-v0.37.0a) is preserved.
    if (!isMasterNormalizeSupported()) {
      // eslint-disable-next-line no-console
      console.warn(
        "[reelchain/v0.37.0a] SharedArrayBuffer unavailable; skipping " +
          "client-side master normalize. HEVC sources will not preview " +
          "correctly in Chromium. Check COOP/COEP headers.",
      );
      return;
    }

    const pieceId = get().currentPieceId;
    // Don't schedule if the user has no current piece (shouldn't
    // happen — setMasterFootage requires a current piece — but
    // defensive against future refactors).
    if (!pieceId) return;

    // Construct the runner callbacks. These close over get/set
    // so the runner can read piece state and patch the three
    // v0.37.0a fields independently of which piece is currently
    // selected (the user may have navigated away mid-run).
    //
    // v0.37.0b — Phase 2. Proxy callbacks declared BEFORE the
    // normalize callbacks because the normalize markReady
    // schedules the proxy run (it needs proxyCallbacks in
    // scope). Reducer shape mirrors the normalize callbacks'
    // DUAL-UPDATE pattern: each reducer patches BOTH
    // state.pieces[id] AND state.piece (when currentPieceId
    // === id). The dual update is load-bearing — the editor
    // preview reads from state.piece (the active-piece
    // mirror), so a reducer that only patches state.pieces[id]
    // would leave the active piece's preview stale even
    // though the underlying data is correct.
    //
    // The `currentPieceId === id` guard is also what makes
    // background-piece proxy completion safe: if the user is
    // on piece A and piece B's proxy completes, the reducer
    // patches pieces[B] but leaves state.piece (the A mirror)
    // alone — A's preview does NOT rebuild. Verified by
    // PART 4 of v37_phase2_consumerWiring.smoke.mjs.
    const proxyCallbacks = buildProxyRunCallbacks(set, get);
    const callbacks = buildNormalizeRunCallbacks(set, get, proxyCallbacks);

    queueMicrotask(() => {
      runMasterNormalize(pieceId, callbacks).catch((err) => {
        // The runner has its own try/catch and marks the piece
        // failed internally; this outer catch is a backstop
        // for genuinely-unrecoverable errors (e.g. the runner
        // module itself failed to import). Log loudly so
        // operators can spot it.
        // eslint-disable-next-line no-console
        console.error(
          "[reelchain/v0.37.0a] runMasterNormalize backstop error:",
          err,
        );
      });
    });
  },

  setSceneAssetSlots: (sceneId, slots) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        storyboard: {
          ...p.storyboard,
          scenes: p.storyboard.scenes.map((sc) =>
            sc.id === sceneId ? { ...sc, assetSlots: slots } : sc,
          ),
        },
        // Asset changes invalidate the assembled HTML.
        assembledReel: undefined,
      })),
    ),

  patchAssetSlot: (sceneId, slotId, patch) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        storyboard: {
          ...p.storyboard,
          scenes: p.storyboard.scenes.map((sc) => {
            if (sc.id !== sceneId) return sc;
            const slots = sc.assetSlots ?? [];
            return {
              ...sc,
              assetSlots: slots.map((sl) =>
                sl.id === slotId ? { ...sl, ...patch } : sl,
              ),
            };
          }),
        },
        assembledReel: undefined,
      })),
    ),

  // v0.10 — Set or clear the master footage framing rectangle.
  // Defensive no-op if there's no master footage to frame
  // (cropper UI shouldn't render in that case anyway, but this
  // matches the pattern in setSceneAssetSlots etc.). Invalidates
  // assembledReel so the user is prompted to regenerate — the
  // baked-in CSS variables and the existing canvas-exported
  // frames are now stale for the new framing.
  setMasterFootageFraming: (framing) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        if (!p.masterFootage) return p;
        return {
          ...p,
          masterFootage: { ...p.masterFootage, framing },
          assembledReel: undefined,
        };
      }),
    ),

  // ── v0.13: master video transcript ────────────────────────
  setMasterTranscript: (transcript) => {
    const piece = get().piece;
    if (!piece.masterFootage) return false;
    if (transcript.sourceFileRef !== piece.masterFootage.fileRef) {
      console.warn(
        "[v0.13] Transcript fileRef mismatch — refusing to apply",
        {
          expected: piece.masterFootage.fileRef,
          got: transcript.sourceFileRef,
        },
      );
      return false;
    }
    set((s) =>
      mutateCurrent(s, (p) =>
        p.masterFootage
          ? {
              ...p,
              masterFootage: { ...p.masterFootage, transcript },
            }
          : p,
      ),
    );
    return true;
  },

  clearMasterTranscript: () =>
    set((s) =>
      mutateCurrent(s, (p) => {
        if (!p.masterFootage?.transcript) return p;
        const { transcript: _drop, ...rest } = p.masterFootage;
        return { ...p, masterFootage: rest as MasterFootage };
      }),
    ),

  applyTranscriptToScenes: (mode = "auto", rewriteCaptions = true) => {
    const piece = get().piece;
    const transcript = piece.masterFootage?.transcript;
    if (!transcript || !piece.storyboard?.scenes?.length) {
      return ["No transcript or no scenes to align"];
    }
    const result = alignScenesToTranscript(
      piece.storyboard.scenes,
      transcript.segments,
      { mode, replaceCaptionText: rewriteCaptions },
    );
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        storyboard: {
          ...p.storyboard,
          scenes: result.scenes as Scene[],
        },
        // Re-timing invalidates the assembled reel — captions
        // are now anchored to different time windows.
        assembledReel: undefined,
      })),
    );
    return result.warnings;
  },

  // ── v0.16 actions (Phase-3 pipeline) ────────────────────────

  applyAssetPrompts: (entries: AssetPromptEntry[]) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        if (!Array.isArray(entries) || entries.length === 0) return p;
        // Build a lookup keyed by `${sceneId}::${paneSlot}` for O(1)
        // dispatch as we walk scenes.
        const byKey = new Map<string, AssetPromptEntry>();
        for (const e of entries) {
          byKey.set(`${e.sceneId}::${e.paneSlot}`, e);
        }
        const scenes = p.storyboard.scenes.map((sc) => {
          let touched = false;
          const next: Scene = { ...sc };
          for (const paneSlot of [
            "primary",
            "secondary",
            "tertiary",
          ] as const) {
            const vs = sc[paneSlot];
            if (!vs) continue;
            const entry = byKey.get(`${sc.id}::${paneSlot}`);
            if (!entry) continue;
            // Kind must match what's actually on the pane — if the
            // user changed the kind between planner runs, drop the
            // entry rather than apply a stale prompt.
            //
            // v0.28.0f — polaroid entries have entry.kind ===
            // "anchored_polaroid" but the pane has vs.kind ===
            // "css_animation". Direct equality would always drop
            // these. Polaroid-aware gate: require the pane to
            // actually be an anchored_polaroid card.
            const isPolaroidEntry = entry.kind === "anchored_polaroid";
            if (isPolaroidEntry) {
              if (
                vs.kind !== "css_animation"
                || vs.cssAnimationId !== "anchored_polaroid"
              ) {
                continue;
              }
            } else if (vs.kind !== entry.kind) {
              continue;
            }
            // Update only the prompt-string field appropriate to
            // this kind, plus its source tag. NEVER touch
            // imageRef / videoRef / fileMeta / cssAnimation* /
            // kenBurns / objectFit / fitFocus / skipped.
            // EXCEPTION: polaroid entries write INSIDE
            // cssAnimationProps (the prompt is metadata for the
            // card's image content, not for the pane itself).
            const patched: VisualSource = { ...vs };
            if (entry.kind === "ai_image") {
              patched.imagePrompt = entry.prompt;
              patched.imagePromptSource = "ai";
            } else if (entry.kind === "ai_video") {
              patched.videoPrompt = entry.prompt;
              patched.videoPromptSource = "ai";
            } else if (entry.kind === "anchored_polaroid") {
              // v0.28.0f — write into cssAnimationProps; the
              // pane-level imagePrompt stays untouched (would
              // only apply if pane.kind became 'ai_image' later).
              // Existing caption + image (if any) are preserved.
              patched.cssAnimationProps = {
                ...((vs.cssAnimationProps as Record<string, unknown>)
                  ?? {}),
                imagePrompt: entry.prompt,
                imagePromptSource: "ai",
              };
            } else {
              // stock_image | stock_video → stockSearchQuery
              patched.stockSearchQuery = entry.prompt;
              patched.stockSearchQuerySource = "ai";
            }
            next[paneSlot] = patched;
            touched = true;
          }
          return touched ? next : sc;
        });
        return { ...p, storyboard: { ...p.storyboard, scenes } };
        // No assembledReel invalidation — same rationale as
        // applyCompositionPlan: the orchestrator re-renders in
        // the same tick.
      }),
    ),

  // v0.28.0g — Convert a master-only scene's pane to an asset
  // kind. The AssetsStep "Master-only scene" affordance calls
  // this; the user picks an asset kind, the pane flips, the UI
  // re-renders to show the standard PaneAssetUpload flow.
  //
  // Composition handling: solo / lower_third compositions
  // expect master to fill the frame, so adding an asset pane
  // means flipping composition to pip_top_right so both surfaces
  // can co-exist. Other compositions (split_*, anchored_*, pip_*)
  // already have geometry for multiple panes and stay put.
  //
  // Heuristic prompt seed: buildPromptForSlot generates a niche-
  // aware prompt from the scene's voice / visualBrief. We write
  // it into the appropriate prompt field with imagePromptSource
  // (or videoPromptSource / stockSearchQuerySource) = "heuristic"
  // so the UI shows it as a draft the user can run Stage 2 to
  // refine.
  //
  // No assembledReel invalidation — the orchestrator's micro-
  // task re-render handles the rebuild.
  addAssetSlot: (sceneId, paneSlot, kind) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        const profile = useProfileStore.getState().profile;
        let touched = false;
        const scenes = p.storyboard.scenes.map((sc) => {
          if (sc.id !== sceneId) return sc;
          const next: Scene = { ...sc };
          // Flip composition if necessary.
          if (
            sc.composition === "solo"
            || sc.composition === "lower_third"
          ) {
            next.composition = "pip_top_right";
          }
          // Build the new VisualSource for the chosen kind.
          const newVs: VisualSource = { kind };
          // Seed a heuristic prompt — uses the same dispatch
          // PaneAssetUpload uses for its "Generate prompt"
          // affordance.
          const heuristicPrompt = buildPromptForSlot(
            // The dispatch reads slot.kind. For stock_image /
            // stock_video we collapse to "stock" because that's
            // the dispatch's contract.
            {
              kind:
                kind === "stock_image" || kind === "stock_video"
                  ? "stock"
                  : kind,
            } as { kind: "ai_image" | "ai_video" | "stock" },
            {
              visualBrief: sc.visualBrief,
              voice: sc.voice,
              treatment: sc.treatment,
            },
            profile ?? undefined,
          );
          if (kind === "ai_image") {
            newVs.imagePrompt = heuristicPrompt;
            newVs.imagePromptSource = "heuristic";
          } else if (kind === "ai_video") {
            newVs.videoPrompt = heuristicPrompt;
            newVs.videoPromptSource = "heuristic";
          } else {
            // stock_image | stock_video → stockSearchQuery
            newVs.stockSearchQuery = heuristicPrompt;
            newVs.stockSearchQuerySource = "heuristic";
          }
          next[paneSlot] = newVs;
          touched = true;
          return next;
        });
        if (!touched) return p;
        return { ...p, storyboard: { ...p.storyboard, scenes } };
      }),
    ),

  // ── v0.17 actions (Phase-4) ──────────────────────────────────

  setPendingMasterChange: (diff: MasterChangeDiff | undefined) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        pendingMasterChange: diff,
      })),
    ),

  resolveMasterChange: () =>
    set((s) =>
      mutateCurrent(s, (p) => {
        if (!p.pendingMasterChange) return p;
        return {
          ...p,
          pendingMasterChange: {
            ...p.pendingMasterChange,
            resolved: true,
            resolvedAt: new Date().toISOString(),
          },
        };
      }),
    ),

  setAutoDerivePolicy: (policy: AutoDerivePolicy) =>
    set((s) =>
      mutateCurrent(s, (p) => ({
        ...p,
        autoDerivePolicy: policy,
      })),
    ),

  appendOrphanedAssets: (orphans: OrphanedAsset[]) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        if (!Array.isArray(orphans) || orphans.length === 0) return p;
        const existing = p.orphanedAssets ?? [];
        const seen = new Set(existing.map((o) => o.fileRef));
        const merged = [...existing];
        for (const o of orphans) {
          if (seen.has(o.fileRef)) continue;
          seen.add(o.fileRef);
          merged.push(o);
        }
        return { ...p, orphanedAssets: merged };
      }),
    ),

  removeOrphanedAsset: (fileRef: string) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        if (!p.orphanedAssets || p.orphanedAssets.length === 0) return p;
        const next = p.orphanedAssets.filter(
          (o) => o.fileRef !== fileRef,
        );
        return { ...p, orphanedAssets: next };
      }),
    ),

  // ── v0.18 actions (Phase-5) ──────────────────────────────────

  // v0.18 — Per-piece diff threshold overrides. Surfaced via
  // AssembleStep's "Advanced" disclosure for users whose
  // recordings consistently mis-classify. Passing undefined
  // clears the override so diffTranscripts falls through to
  // DEFAULT_DIFF_THRESHOLDS at use time.
  setDiffThresholds: (thresholds: DiffThresholds | undefined) =>
    set((s) =>
      mutateCurrent(s, (p) => {
        if (!thresholds) {
          if (!p.diffThresholds) return p;
          const { diffThresholds: _drop, ...rest } = p;
          void _drop;
          return rest as ContentPiece;
        }
        return { ...p, diffThresholds: thresholds };
      }),
    ),
});
