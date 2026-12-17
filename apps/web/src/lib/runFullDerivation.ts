// v0.17 — Phase-4 orchestrator.
//
// `runFullDerivation` is the function called automatically after a
// successful master-video transcribe (manual paste OR Groq auto), as
// well as from the MasterChangeBanner's "Apply" button. It wires
// together everything Phase 4 specifies:
//
//   - DIFF — when an old transcript existed, compare it to the new
//     one and produce a MasterChangeDiff that classifies each new
//     segment as kept | moved | modified | added (plus any removed
//     entries from the old side).
//
//   - GATING — read piece.autoDerivePolicy and decide whether to
//     proceed silently, defer to the user, or skip.
//
//   - MERGE — apply the diff to the existing scenes (preserving
//     editorial state on kept/moved/modified, emitting orphans for
//     removed). When there's no old transcript, build a fresh
//     scenes array from the new transcript instead.
//
//   - PLAN — invoke the three Phase-3 AI planners (composition,
//     asset prompts, caption enhancements) directly via runPrompt —
//     no PromptRunner, no UI. This is the same logic that
//     PipelineRunner's "Run all stages" runs, but driven from a
//     non-UI surface.
//
//   - RENDER — call the deterministic compositionRenderer to
//     rebuild assembledReel.html, then re-derive captionTrack.
//
// The pipeline is fail-fast at the stage level: if Stage 1
// (composition) throws, Stages 2 + 3 are skipped, the failure is
// recorded on piece.assemblerState.lastError + lastErrorStage, and
// the function returns { status: "ran", failedStage }.
//
// API-key short-circuit: if `listConfiguredProviders().length === 0`,
// the AI stages are entirely skipped and the function returns
// { status: "skipped", reason: "no_api_key" }. The merged scenes are
// still committed to the store; the user can run the pipeline
// manually in AssembleStep when they get an API key.
//
// Determinism / safety:
//   - The orchestrator NEVER touches IndexedDB blobs. Asset uploads
//     are pure store-state references; the merge preserves them
//     where applicable and emits orphans for any that lose their
//     scene. The user is the only one who can delete blobs (via the
//     orphans tray's "Delete file" button or piece deletion).
//   - The orchestrator DOES mutate the Zustand store via the actions
//     the spec defines (setStoryboardScenes, applyCompositionPlan,
//     applyAssetPrompts, applyCaptionEnhancements,
//     setPendingMasterChange, appendOrphanedAssets, setAssemblerStage).
//     Each mutation is observable; React rerenders synchronously per
//     Zustand semantics so the user sees scene changes the moment
//     this function commits them.

import {
  buildAssemblerPrompt,
  buildAssetPromptPlannerPrompt,
  buildCaptionEnhancementsPrompt,
  buildScenesFromFirstUploadTranscript,
  diffTranscripts,
  getColorTheme,
  getStylePreset,
  mergeScenesWithDiff,
  parseAssetPrompts,
  parseCaptionEnhancements,
  parseCompositionPlan,
  // v0.27.7 — diversity validator + revision-pass prompt builder.
  // Stage 1 calls validate after parse; if violations exist, runs
  // ONE revision pass with the violations fed back as a prompt
  // addendum, then re-validates and uses whichever plan is closer
  // to compliant (revised if it parsed and has fewer violations,
  // else original).
  validateCompositionDiversity,
  buildDiversityRevisionPrompt,
  // v0.29.0q — parseV27Plan / parseV28Plan for v27/v28/v29 pieces
  // (which use the template wire format). Pre-v0.29.0q this path
  // unconditionally used parseCompositionPlan (the v26 parser),
  // silently producing empty plans for v28+ pieces. The v28/v29
  // diversity validator + revision builder run alongside the v26
  // ones, dispatched on rendererFormatVersion.
  parseV27Plan,
  parseV28Plan,
  validateV28PlanDiversity,
  buildV28DiversityRevisionPrompt,
  resolvePieceBodyFont,
  resolvePieceDisplayFont,
  resolvePieceStyleId,
  resolvePieceThemeId,
  type AssemblerStage,
  type ContentPiece,
  type MasterChangeDiff,
  type MasterTranscript,
  type Scene,
  type V27PlanEntry,
} from "@reelchain/shared";
import { listConfiguredProviders, runPrompt } from "./ai.ts";
import { buildAssembledHtml, buildLocalCaptionTrack } from "./renderPiece.ts";
import { usePieceStore } from "../store/piece.ts";
import { useProfileStore } from "../store/profile.ts";

/**
 * v0.29.0q — Extract the V27 wire-format entries from raw Stage-1
 * AI output for diversity validation (v28/v29 path). See the
 * matching helper in PipelineRunner.tsx for the full rationale —
 * this is a verbatim copy here because the two paths run in
 * different modules and the cost of duplicating ~40 LOC is lower
 * than introducing a new public shared API for a single purpose.
 *
 * Returns null on any parse failure rather than throwing — the
 * caller treats null as "skip diversity validation, proceed with
 * the raw text into the canonical parser" (which has its own
 * stricter validation and error reporting).
 */
const PLAN_FENCE = "===COMPOSITION_PLAN_JSON===";
function extractWirePlan(raw: string): V27PlanEntry[] | null {
  try {
    let body = raw;
    const fenceIdx = raw.indexOf(PLAN_FENCE);
    if (fenceIdx >= 0) body = raw.slice(fenceIdx + PLAN_FENCE.length);
    body = body
      .replace(/```json\s*/gi, "")
      .replace(/```\s*/g, "")
      .trim();
    const first = body.indexOf("[");
    const last = body.lastIndexOf("]");
    if (first < 0 || last <= first) return null;
    body = body.slice(first, last + 1);
    const parsed: unknown = JSON.parse(body);
    if (!Array.isArray(parsed)) return null;
    const out: V27PlanEntry[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const r = entry as Record<string, unknown>;
      const sceneId = typeof r.sceneId === "string" ? r.sceneId : "";
      const template = typeof r.template === "string" ? r.template : "";
      if (!sceneId || !template) continue;
      out.push({
        sceneId,
        template: template as V27PlanEntry["template"],
        templateInputs:
          r.templateInputs && typeof r.templateInputs === "object"
            ? (r.templateInputs as V27PlanEntry["templateInputs"])
            : undefined,
        rationale: typeof r.rationale === "string" ? r.rationale : undefined,
      });
    }
    return out;
  } catch {
    return null;
  }
}

/** v0.17 — Outcome shape for one full derivation run. */
export interface DerivationResult {
  /** "ran"      — the pipeline executed (possibly with a stage failure)
   *  "deferred_to_user" — diff produced; awaiting user click on banner
   *  "skipped"  — preconditions not met (no API key, policy=off, etc) */
  status: "ran" | "deferred_to_user" | "skipped";
  /** Human-readable reason when status !== "ran". */
  reason?:
    | "no_master"
    | "no_api_key"
    | "policy_ask"
    | "policy_off"
    | "no_segments"
    /** v0.18 — auto policy held off because the user has manual edits since the last run. */
    | "manual_edits_pending";
  /** The diff that drove this run (populated when an oldTranscript was supplied). */
  diff?: MasterChangeDiff;
  /** When status === "ran", the stages that ran successfully (in order). */
  ranStages?: AssemblerStage[];
  /** When at least one stage failed, the first one to fail. */
  failedStage?: AssemblerStage;
  /** Error message from the failed stage. */
  failedError?: string;
  /** Wall-clock ms spent in the orchestrator. */
  durationMs?: number;
  /**
   * v0.18 — Indices (1-based, scene.index) of scenes the user has
   * manually edited since the last derivation. Populated alongside
   * `reason: "manual_edits_pending"` so the MasterChangeBanner can
   * tell the user exactly which scenes they'd be overwriting if
   * they confirm.
   */
  manuallyEditedSceneIndices?: number[];
}

/**
 * v0.18 — Real implementation. Returns true if any scene has been
 * user-edited since the last successful auto-derivation.
 *
 * The reference timestamp is the most recent of:
 *   - assemblerState.compositionPlannedAt
 *   - assemblerState.assetPromptsPlannedAt
 *   - assemblerState.captionsEnhancedAt
 *   - assemblerState.renderedAt
 *
 * If no derivation has ever run, this returns false (the user can't
 * have "manually edited since" something that never happened — that
 * makes the auto policy run on first-upload, which is the desired
 * behavior on a fresh piece).
 *
 * v0.17 returned `false` unconditionally (a stub); v0.18 plugs in
 * per-scene `lastEditedAt` timestamps stamped by user-driven store
 * mutations. System-driven mutations (orchestrator merge, planner
 * appliers) deliberately do NOT bump those timestamps so the
 * function only flags genuine human edits.
 */
export function hasManualEditsSince(piece: ContentPiece): boolean {
  return getManuallyEditedSceneIndices(piece).length > 0;
}

/**
 * v0.18 — List of scene.index values for scenes the user has touched
 * since the most recent successful derivation. Used by:
 *   - the orchestrator, to decide whether to defer the auto policy
 *     and to attach the list to DerivationResult.manuallyEditedSceneIndices
 *   - the MasterChangeBanner, to render the "you have manual edits to
 *     scenes {N, M, …}" copy when the orchestrator deferred
 *
 * Returns an empty array when no derivation has ever run, when the
 * piece has no scenes, or when no scene has a lastEditedAt newer
 * than the reference timestamp.
 */
export function getManuallyEditedSceneIndices(piece: ContentPiece): number[] {
  const state = piece.assemblerState;
  if (!state) return [];
  const refTimes = [
    state.compositionPlannedAt,
    state.assetPromptsPlannedAt,
    state.captionsEnhancedAt,
    state.renderedAt,
  ].filter(Boolean) as string[];
  if (refTimes.length === 0) return [];
  const ref = Math.max(...refTimes.map((t) => Date.parse(t)));
  if (!Number.isFinite(ref)) return [];
  const out: number[] = [];
  const scenes = piece.storyboard?.scenes ?? [];
  for (const sc of scenes) {
    if (!sc.lastEditedAt) continue;
    const t = Date.parse(sc.lastEditedAt);
    if (Number.isFinite(t) && t > ref) {
      // Use the scene's 1-based index for human-readable display.
      out.push(typeof sc.index === "number" ? sc.index : out.length + 1);
    }
  }
  return out;
}

interface RunOpts {
  pieceId: string;
  newTranscript: MasterTranscript;
  oldTranscript?: MasterTranscript;
  /** Force runs even when policy is "ask" / "off". Used by the banner's "Apply" button. */
  force?: boolean;
}

/**
 * v0.17 — Full derivation pipeline. Called when:
 *   1. First-time master upload + transcribe completes (no oldTranscript)
 *   2. Re-upload + re-transcribe (oldTranscript present, run diff first)
 *   3. User clicks "Apply" in the master change banner (force=true)
 */
export async function runFullDerivation(
  opts: RunOpts,
): Promise<DerivationResult> {
  const start = Date.now();
  const { pieceId, newTranscript, oldTranscript, force } = opts;
  const store = usePieceStore.getState();

  // Resolve the target piece. We work with the CURRENT piece — the
  // trigger surface (TranscribeMasterPanel) only fires on the
  // currently-selected piece, so this should always match. Defensive
  // bail otherwise.
  const piece = store.piece;
  if (!piece || piece.id !== pieceId) {
    return {
      status: "skipped",
      reason: "no_master",
      durationMs: Date.now() - start,
    };
  }
  if (!piece.masterFootage) {
    return {
      status: "skipped",
      reason: "no_master",
      durationMs: Date.now() - start,
    };
  }
  if (
    !newTranscript ||
    !Array.isArray(newTranscript.segments) ||
    newTranscript.segments.length === 0
  ) {
    return {
      status: "skipped",
      reason: "no_segments",
      durationMs: Date.now() - start,
    };
  }

  // ── Diff phase ─────────────────────────────────────────────────
  const policy = piece.autoDerivePolicy ?? "auto";
  let diff: MasterChangeDiff | undefined;

  if (oldTranscript) {
    // Build an oldSegmentIndex → oldSceneId map so the diff stamps
    // matches with their old scene id. Mapping is positional (one
    // scene per segment) — that's how scenes are derived from
    // transcripts in the first place. Robust to off-by-one; we just
    // skip indices past the scene array.
    const oldScenesById = new Map<number, string>();
    for (let i = 0; i < piece.storyboard.scenes.length; i++) {
      const sc = piece.storyboard.scenes[i];
      if (sc?.id) oldScenesById.set(i, sc.id);
    }
    diff = diffTranscripts(oldTranscript, newTranscript, {
      oldScenesById,
      // v0.18 — per-piece threshold overrides. Undefined falls
      // through to the file-private defaults inside diffTranscripts.
      thresholds: piece.diffThresholds,
    });

    // Persist the pending diff so the banner / review modal can read
    // it from the store. We mark resolved=true automatically below
    // when we actually run the merge + AI; if we defer, leave it
    // unresolved so the banner stays visible.
    store.setPendingMasterChange(diff);

    // Policy gating BEFORE the merge, so the user sees the banner
    // while their existing scenes are still untouched.
    if (!force) {
      if (policy === "ask") {
        return {
          status: "deferred_to_user",
          reason: "policy_ask",
          diff,
          durationMs: Date.now() - start,
        };
      }
      if (policy === "off") {
        return {
          status: "skipped",
          reason: "policy_off",
          diff,
          durationMs: Date.now() - start,
        };
      }
      // v0.18 — policy === "auto" but the user has manually edited —
      // defer rather than silently overwrite their hand-edits. The
      // banner takes over and surfaces the list of dirty scenes so
      // the user can decide whether to apply or keep current.
      const dirty = getManuallyEditedSceneIndices(piece);
      if (dirty.length > 0) {
        return {
          status: "deferred_to_user",
          reason: "manual_edits_pending",
          diff,
          manuallyEditedSceneIndices: dirty,
          durationMs: Date.now() - start,
        };
      }
    }
  }

  // ── Merge phase ────────────────────────────────────────────────
  let mergedScenes: Scene[];
  let orphanedAssets: import("@reelchain/shared").OrphanedAsset[] = [];

  if (diff) {
    const merged = mergeScenesWithDiff(
      piece.storyboard.scenes,
      newTranscript,
      diff,
    );
    mergedScenes = merged.scenes;
    orphanedAssets = merged.orphanedAssets;
  } else {
    // First-upload path: no old transcript → build fresh from new.
    const built = buildScenesFromFirstUploadTranscript(
      piece.storyboard.scenes,
      newTranscript,
    );
    mergedScenes = built.scenes;
    orphanedAssets = built.orphanedAssets; // always empty; first-upload mode doesn't preserve uploads
  }

  // Commit merged scenes to the store. Also surface orphans (no-op
  // when the array is empty).
  store.setStoryboardScenes(mergedScenes);
  if (orphanedAssets.length > 0) {
    store.appendOrphanedAssets(orphanedAssets);
  }
  // Mark the diff resolved — the merge is committed even if the AI
  // stages below fail. The banner won't reappear for this transcript.
  if (diff) store.resolveMasterChange();

  // ── API-key short-circuit ──────────────────────────────────────
  // Even without an AI key, the merge has already shipped — the
  // user has up-to-date scenes + a useful pre-master heuristic
  // baseline of asset prompts. The skip path tells the trigger to
  // surface "Master saved. Run pipeline manually."
  const providers = listConfiguredProviders();
  if (providers.length === 0) {
    // Render at least once so the user sees a fresh iframe with the
    // merged scenes — no AI involved, just deterministic compositor.
    rebuildAssembledReel();
    return {
      status: "skipped",
      reason: "no_api_key",
      diff,
      durationMs: Date.now() - start,
    };
  }

  // ── AI stages ──────────────────────────────────────────────────
  // Each stage:
  //   1. Mark assemblerState.stage = <stage> for UI feedback.
  //   2. Build the prompt from the FRESH piece state (each stage
  //      reads piece.storyboard.scenes after the prior stage's
  //      mutations land — Zustand is synchronous).
  //   3. runPrompt → parse → apply.
  //   4. On error, set stage = "error", lastErrorStage,
  //      return { status: "ran", failedStage }.
  const ranStages: AssemblerStage[] = [];
  const profile = useProfileStore.getState().profile;

  // v0.18 — Progress ribbon support. We always have a transcript at
  // this point in the orchestrator (the early-return above guarantees
  // it), but we still defensively check piece.masterFootage.transcript
  // to decide whether the caption-polish stage will run. When false,
  // the banner shows "Step 1 of 2 / 2 of 2" instead of "of 3".
  const shouldPolishCaptions = !!piece.masterFootage?.transcript;
  const totalSteps = shouldPolishCaptions ? 3 : 2;

  // Stage 1 — composition plan.
  try {
    store.setAssemblerStage({
      stage: "planning_composition",
      lastError: undefined,
      lastErrorStage: undefined,
      progress: {
        step: 1,
        totalSteps,
        label: "Planning compositions…",
        stepStartedAt: Date.now(),
      },
    });
    const piece1 = usePieceStore.getState().piece;
    const fv = piece1.rendererFormatVersion ?? "v26";
    const stage1Prompt = buildAssemblerPrompt(piece1, profile);
    const stage1Result = await runPrompt(stage1Prompt);

    // v0.29.0q — Stage 1 dispatch on format version. Pre-v0.29.0q
    // this entire block always called parseCompositionPlan (the v26
    // parser) regardless of formatVersion, which silently produced
    // empty plans for v28 / v29 pieces because their wire format
    // is `{template, templateInputs, rationale}` rather than v26's
    // `{composition, primaryKind, ...}`. v27 pieces had the same
    // bug; PipelineRunner had been routing v27 / v28 to parseV27Plan
    // / parseV28Plan since v0.27.6b but runFullDerivation never
    // received the same update.
    //
    // v0.29.0q fixes this and adds the asset-template diversity
    // validator (v28/v29 only — v27 doesn't have asset templates).
    // Two parallel paths from here:
    //   - v26 path: legacy parseCompositionPlan + v0.27.7 family /
    //     kind validator + v0.27.7 revision pass + applyCompositionPlan
    //   - v27/v28/v29 path: parseV27Plan / parseV28Plan + (v28/v29 only)
    //     v0.29.0q asset-template validator + revision pass +
    //     applyV27CompositionPlan

    if (fv === "v27" || fv === "v28" || fv === "v29") {
      // V27/V28/V29 path.
      let stage1FinalText = stage1Result.text;

      // v0.29.0q diversity validator — v28 / v29 only. v27 pieces
      // pre-date the asset-template family entirely; their
      // diversity contract is implicit in the v27 prompt body's
      // pacing rules (lower_third_caption budget, etc.) and isn't
      // separately validated here.
      if (fv === "v28" || fv === "v29") {
        const wirePlan = extractWirePlan(stage1Result.text);
        if (wirePlan && wirePlan.length > 0) {
          const initialReport = validateV28PlanDiversity(wirePlan);
          if (initialReport.violations.length > 0) {
            const revisionAddendum = buildV28DiversityRevisionPrompt(
              initialReport,
              wirePlan,
            );
            if (revisionAddendum) {
              try {
                const revised = await runPrompt(
                  stage1Prompt + revisionAddendum,
                );
                const revisedWire = extractWirePlan(revised.text);
                if (revisedWire && revisedWire.length > 0) {
                  const revisedReport = validateV28PlanDiversity(revisedWire);
                  if (
                    revisedReport.violations.length
                    < initialReport.violations.length
                  ) {
                    stage1FinalText = revised.text;
                  } else {
                    // eslint-disable-next-line no-console
                    console.info(
                      `[runFullDerivation] v0.29.0q ${fv} revision didn't reduce violations `
                        + `(${initialReport.violations.length} → ${revisedReport.violations.length}); `
                        + `keeping original plan.`,
                    );
                  }
                }
              } catch (revErr) {
                // eslint-disable-next-line no-console
                console.info(
                  `[runFullDerivation] v0.29.0q ${fv} revision threw; keeping original plan: `
                    + (revErr instanceof Error ? revErr.message : String(revErr)),
                );
              }
            }
          }
        }
      }

      // Canonical apply path: parseV27Plan / parseV28Plan, then
      // applyV27CompositionPlan. Throws are caught by the outer
      // try/catch (the planning_composition stage error path).
      const parser = (fv === "v28" || fv === "v29") ? parseV28Plan : parseV27Plan;
      const { plan: v27Plan } = parser(stage1FinalText);
      if (v27Plan.length > 0) {
        store.applyV27CompositionPlan(v27Plan);
      }
    } else {
      // v26 path — preserved verbatim from pre-v0.29.0q.
      let { plan } = parseCompositionPlan(stage1Result.text);

      // v0.27.7 — Diversity validation + one-shot revision pass.
      //
      // The Stage 1 AI is editorially uneven: technically-valid plans
      // frequently over-use one composition family (we've measured
      // 46% pip_badge_* on a 26-scene reel) producing rhythmically
      // flat output. We catch this with validateCompositionDiversity
      // and feed the violations back to the same AI for a single
      // revision turn. Two reasons it's a single turn, not a loop:
      //   (a) the AI converges fast on this — if one revision doesn't
      //       fix it, more turns won't either, and the latency cost
      //       compounds.
      //   (b) cost. Stage 1 already costs one model call; doubling it
      //       to fix the median case is acceptable. Tripling it would
      //       not be.
      //
      // If the revision parses to fewer violations than the original
      // we use the revised plan. If revision FAILED (parse error,
      // empty plan, or somehow more violations) we keep the original
      // — partial improvement beats no plan at all. The store records
      // diversity telemetry (familyCounts) on assemblerState so we can
      // measure the validator's hit rate over time.
      if (plan.length > 0) {
        const initialReport = validateCompositionDiversity(plan);
        if (initialReport.violations.length > 0) {
          const revisionAddendum = buildDiversityRevisionPrompt(
            initialReport,
            plan,
          );
          if (revisionAddendum) {
            try {
              const stage1Revised = await runPrompt(
                stage1Prompt + revisionAddendum,
              );
              const { plan: revisedPlan } = parseCompositionPlan(
                stage1Revised.text,
              );
              if (revisedPlan.length > 0) {
                const revisedReport = validateCompositionDiversity(revisedPlan);
                if (revisedReport.violations.length < initialReport.violations.length) {
                  plan = revisedPlan;
                }
                // else: revision didn't improve things; fall through with
                // the original plan. Logging a console.info here so the
                // failure is observable without being noisy.
                else {
                  // eslint-disable-next-line no-console
                  console.info(
                    `[runFullDerivation] Stage 1 revision didn't reduce violations ` +
                      `(${initialReport.violations.length} → ${revisedReport.violations.length}); ` +
                      `keeping original plan.`,
                  );
                }
              }
            } catch (revErr) {
              // Revision call failed (network blip, model error). Don't
              // block on this — the original plan is still usable. Same
              // log policy as above so it's observable.
              // eslint-disable-next-line no-console
              console.info(
                `[runFullDerivation] Stage 1 revision threw; keeping original plan: ` +
                  (revErr instanceof Error ? revErr.message : String(revErr)),
              );
            }
          }
        }
      }

      if (plan.length > 0) store.applyCompositionPlan(plan);
    }

    store.setAssemblerStage({
      compositionPlannedAt: new Date().toISOString(),
    });
    ranStages.push("planning_composition");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    store.setAssemblerStage({
      stage: "error",
      lastError: msg,
      lastErrorStage: "planning_composition",
      progress: {
        step: 1,
        totalSteps,
        label: "Failed at Planning compositions…",
        stepStartedAt: Date.now(),
      },
    });
    rebuildAssembledReel();
    return {
      status: "ran",
      diff,
      ranStages,
      failedStage: "planning_composition",
      failedError: msg,
      durationMs: Date.now() - start,
    };
  }

  // Stage 2 — asset prompts.
  try {
    store.setAssemblerStage({
      stage: "planning_assets",
      lastError: undefined,
      lastErrorStage: undefined,
      progress: {
        step: 2,
        totalSteps,
        label: "Tuning asset prompts…",
        stepStartedAt: Date.now(),
      },
    });
    const piece2 = usePieceStore.getState().piece;
    const stage2Prompt = buildAssetPromptPlannerPrompt(piece2, profile);
    const stage2Result = await runPrompt(stage2Prompt);
    const { entries } = parseAssetPrompts(stage2Result.text);
    if (entries.length > 0) store.applyAssetPrompts(entries);
    store.setAssemblerStage({
      assetPromptsPlannedAt: new Date().toISOString(),
    });
    ranStages.push("planning_assets");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    store.setAssemblerStage({
      stage: "error",
      lastError: msg,
      lastErrorStage: "planning_assets",
      progress: {
        step: 2,
        totalSteps,
        label: "Failed at Tuning asset prompts…",
        stepStartedAt: Date.now(),
      },
    });
    rebuildAssembledReel();
    return {
      status: "ran",
      diff,
      ranStages,
      failedStage: "planning_assets",
      failedError: msg,
      durationMs: Date.now() - start,
    };
  }

  // Stage 3 — caption enhancements. Always available here because
  // we just ran on a transcript; defensive null check anyway.
  try {
    store.setAssemblerStage({
      stage: "enhancing_captions",
      lastError: undefined,
      lastErrorStage: undefined,
      progress: {
        step: 3,
        totalSteps,
        label: "Polishing captions…",
        stepStartedAt: Date.now(),
      },
    });
    const piece3 = usePieceStore.getState().piece;
    const stage3Prompt = buildCaptionEnhancementsPrompt(piece3, profile);
    if (stage3Prompt) {
      const stage3Result = await runPrompt(stage3Prompt);
      const { enhancements } = parseCaptionEnhancements(stage3Result.text);
      store.applyCaptionEnhancements(enhancements);
      store.setAssemblerStage({
        captionsEnhancedAt: new Date().toISOString(),
      });
      ranStages.push("enhancing_captions");
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    store.setAssemblerStage({
      stage: "error",
      lastError: msg,
      lastErrorStage: "enhancing_captions",
      progress: {
        step: 3,
        totalSteps,
        label: "Failed at Polishing captions…",
        stepStartedAt: Date.now(),
      },
    });
    rebuildAssembledReel();
    return {
      status: "ran",
      diff,
      ranStages,
      failedStage: "enhancing_captions",
      failedError: msg,
      durationMs: Date.now() - start,
    };
  }

  // ── Render phase ───────────────────────────────────────────────
  // Always run after the AI stages. Free, fast, deterministic.
  rebuildAssembledReel();
  store.setAssemblerStage({
    stage: "ready",
    lastRunAt: new Date().toISOString(),
    renderedAt: new Date().toISOString(),
    lastError: undefined,
    lastErrorStage: undefined,
    progress: {
      step: totalSteps,
      totalSteps,
      label: "Done",
      stepStartedAt: Date.now(),
    },
  });

  return {
    status: "ran",
    diff,
    ranStages,
    durationMs: Date.now() - start,
  };
}

/**
 * Internal: re-render the assembledReel + captionTrack from the
 * current piece state. Mirrors AssembleStep's `rebuildAssembledReel`
 * but resolves style/theme/font here so we don't need React.
 */
function rebuildAssembledReel(): void {
  const store = usePieceStore.getState();
  const piece = store.piece;
  if (!piece || !piece.storyboard?.scenes) return;
  const profile = useProfileStore.getState().profile;

  const styleId = resolvePieceStyleId(piece, profile) as string;
  const themeId = resolvePieceThemeId(piece, profile) as string;
  const style = getStylePreset(styleId) as unknown as {
    id: string;
    fonts?: { display?: string; body?: string };
  };
  const theme = getColorTheme(themeId) as unknown as {
    id: string;
    ink: string;
    bone: string;
    accent: string;
    accentDeep: string;
    accentGlow: string;
  };
  const displayFont = resolvePieceDisplayFont(piece, profile, style) as string;
  const bodyFont = resolvePieceBodyFont(piece, profile, style) as string;

  const html = buildAssembledHtml(piece, style, theme, displayFont, bodyFont);
  const totalDurationSec = piece.storyboard.scenes.reduce(
    (a, s) => a + (Number(s.durationSec) || 0),
    0,
  );
  store.setAssembledReel({
    html,
    generatedAt: new Date().toISOString(),
    sceneCount: piece.storyboard.scenes.length,
    totalDurationSec,
  });
  const newTrack = buildLocalCaptionTrack(piece);
  store.setCaptionTrack(newTrack ?? undefined);
}
