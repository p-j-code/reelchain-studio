// v0.16 — PipelineRunner: the 3-stage AssembleStep orchestrator.
//
// Replaces the v0.15 single PromptRunner card. Three stacked stage
// cards, each with its own PromptRunner + status ribbon + Re-run
// button. A "Run all stages" master button runs them sequentially in
// AUTO mode (when API keys are configured); each stage also has
// independent manual fallback through PromptRunner.
//
// After ANY stage completes, the parent's onRebuild() runs the
// deterministic compositionRenderer so the iframe HTML refreshes.
// The render is fast (~50ms) and free; we always run it. The
// "Re-render only" button is the manual escape hatch when the user
// wants the iframe refreshed without touching prompts (e.g. they
// edited compositions in StoryboardStep and came back).
//
// Stage 3 is hidden when no transcript exists. Pre-master, captions
// are draft-state (script-line fallback) and don't need editorial
// polish; the spec calls this out as Skip-by-default.

import { useState } from "react";
import {
  buildAssemblerPrompt,
  buildAssetPromptPlannerPrompt,
  buildCaptionEnhancementsPrompt,
  parseAssetPrompts,
  parseCaptionEnhancements,
  parseCompositionPlan,
  // v0.27.6b — template-first parser used for v27 pieces.
  // v26 pieces continue to use parseCompositionPlan above.
  parseV27Plan,
  parseV28Plan,
  // v0.29.0q — v28/v29-aware diversity validator + revision-prompt
  // builder. Mirrors the v0.27.7 v26 pair (validateCompositionDiversity
  // + buildDiversityRevisionPrompt) but operates on the V27 wire
  // format (template + templateInputs) and enforces the
  // asset-emitting-template floor introduced in v0.29.0q.
  validateV28PlanDiversity,
  buildV28DiversityRevisionPrompt,
  type AssemblerStage,
  type AssemblerState,
  type AssetPromptEntry,
  type CaptionEnhancement,
  type CompositionPlanEntry,
  type ContentPiece,
  type CreatorProfile,
  type V27PlanEntry,
} from "@reelchain/shared";
import { runPrompt, listConfiguredProviders } from "../../lib/ai.ts";
import { Button } from "./Button.tsx";
import { PromptRunner } from "./PromptRunner.tsx";
import { usePieceStore } from "../../store/piece.ts";
// v0.27.6d — wrap raw plan-parse errors with action-able guidance.
// The user shouldn't have to read JSON.parse error strings to
// recover from an AI-output failure.
import { formatPlanError } from "./formatPlanError.ts";

interface Props {
  piece: ContentPiece;
  profile: CreatorProfile;
  /**
   * Runs the deterministic renderer + caption-track rebuild on the
   * latest piece. Always called after any stage completes AND from
   * the "Re-render only" button. Defined by AssembleStep so it can
   * close over `resolvedStyle` / `resolvedTheme` / etc. without
   * re-resolving them per stage.
   */
  onRebuild: () => void;
}

interface StageMeta {
  id: AssemblerStage;
  /** Display title above the stage card. */
  title: string;
  /** Short blurb shown when the stage is idle. */
  hint: string;
}

const STAGE_1: StageMeta = {
  id: "planning_composition",
  title: "Stage 1 — Composition plan",
  hint: "Pick layouts and per-pane visual kinds for every scene.",
};
const STAGE_2: StageMeta = {
  id: "planning_assets",
  title: "Stage 2 — Asset prompts",
  hint: "Sharpen prompts for AI images / videos / stock searches based on transcript.",
};
const STAGE_3: StageMeta = {
  id: "enhancing_captions",
  title: "Stage 3 — Caption polish (optional)",
  hint: "Sharpen per-word emphasis. Skip safely — Phase 1's defaults are decent.",
};

/**
 * v0.29.0q — Extract the V27 wire-format entries from raw Stage-1
 * AI output. Used purely for diversity validation; the canonical
 * apply path still goes through parseV27Plan / parseV28Plan
 * (which return the EXPANDED V27ParsedPlanEntry shape).
 *
 * We need the wire format here because:
 *   1. validateV28PlanDiversity reads `entry.template` directly
 *      (counting asset-emitting picks) — that's only present on
 *      the wire format, not the expanded shape.
 *   2. The revision-prompt builder echoes the original plan back
 *      to the AI so it can edit surgically rather than re-plan
 *      from scratch — the AI sees its OWN previous JSON output,
 *      which is the wire shape.
 *
 * Defensive: returns null on any parse failure rather than
 * throwing. The caller treats null as "skip diversity validation,
 * proceed with the raw text directly to handleCompositionResult"
 * — better to ship a working-but-undiverse plan than to fail the
 * whole pipeline because the validator can't read the input.
 *
 * Mirrors the delimiter / fence / array-bracket trimming logic
 * the canonical parsers use, copied inline rather than exporting
 * a shared helper because the validator path is the only consumer
 * and the cost of one extra JSON.parse round trip is negligible
 * vs. coupling the parser internals to a new public API.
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

// ── v0.30 (Phase 3) — caption-recommendation persist + auto-apply ──
//
// Called after every composition-plan parse (v26 / v27 / v28 / v29
// paths). Two side-effects:
//
//   1. PERSIST: when the parsed plan included a meta-JSON
//      recommendation, write it to piece.recommendedCaptionTemplateId
//      via setRecommended. The CaptionStudioPanel reads this to
//      render the soft "AI suggests" row — independent of whether
//      the recommendation auto-applies.
//
//   2. AUTO-APPLY: when the user has NOT made a manual choice yet
//      (captionTemplateId is unset AND captionTemplateOverrides is
//      empty), apply the recommendation as the active preset via
//      setActive. The user sees a fresh piece starting on a tone-
//      appropriate preset rather than the default broadcast-tight.
//
// The two checks are intentionally ordered: persist FIRST (so the
// soft surface knows the recommendation even when auto-apply is
// gated off), then auto-apply only if the gate is open. After any
// manual selection, subsequent re-runs of the planner still persist
// the recommendation but never override the user's pick.
//
// `pieceSnapshot` is the closure-captured piece from the render
// scheduling the call — checking pre-mutation state is the entire
// point of the gate.
function applyCaptionRecommendation(
  recommendedId: string | undefined,
  pieceSnapshot: Pick<ContentPiece, "captionTemplateId" | "captionTemplateOverrides">,
  setRecommended: (id: string) => void,
  setActive: (id: string) => void,
): void {
  if (!recommendedId) return; // no meta in plan → no-op
  setRecommended(recommendedId);
  const userHasManualChoice =
    !!pieceSnapshot.captionTemplateId ||
    (!!pieceSnapshot.captionTemplateOverrides &&
      Object.keys(pieceSnapshot.captionTemplateOverrides).length > 0);
  if (!userHasManualChoice) {
    setActive(recommendedId);
  }
}

export function PipelineRunner({ piece, profile, onRebuild }: Props) {
  const applyCompositionPlan = usePieceStore((s) => s.applyCompositionPlan);
  // v0.27.6b — v27 path uses a separate apply action because the
  // expanded shape differs from v26's CompositionPlanEntry.
  const applyV27CompositionPlan = usePieceStore(
    (s) => s.applyV27CompositionPlan,
  );
  const applyAssetPrompts = usePieceStore((s) => s.applyAssetPrompts);
  const applyCaptionEnhancements = usePieceStore(
    (s) => s.applyCaptionEnhancements,
  );
  const setAssemblerStage = usePieceStore((s) => s.setAssemblerStage);
  // v0.30 (Phase 3) — persist the AI-suggested caption preset id on
  // the piece + apply it as the active preset ONLY when the user has
  // no manual choice yet. The two actions are independent: the
  // recommendation always persists (drives the soft "AI suggests" row
  // in CaptionStudioPanel), while the auto-apply is gated on the
  // user's pristine state.
  const setPieceRecommendedCaptionTemplateId = usePieceStore(
    (s) => s.setPieceRecommendedCaptionTemplateId,
  );
  const setPieceCaptionTemplateId = usePieceStore(
    (s) => s.setPieceCaptionTemplateId,
  );

  const [runningAll, setRunningAll] = useState(false);
  // Track which stage's prompt panel is currently expanded. By default
  // the first not-yet-run stage is open; once a stage completes we
  // collapse it so the user's eye moves to the next one.
  const [expanded, setExpanded] = useState<AssemblerStage | null>(
    pickInitialExpanded(piece),
  );

  const hasTranscript =
    !!piece.masterFootage?.transcript &&
    Array.isArray(piece.masterFootage.transcript.segments) &&
    piece.masterFootage.transcript.segments.length > 0;

  const state: AssemblerState = piece.assemblerState ?? { stage: "idle" };
  const stale =
    !!piece.assembledReel === false ||
    (state.compositionPlannedAt &&
      state.renderedAt &&
      state.compositionPlannedAt > state.renderedAt);

  // ── Per-stage handlers ────────────────────────────────────────

  function handleCompositionResult(rawResult: string) {
    setAssemblerStage({ stage: "rendering", lastError: undefined });
    // v0.27.6b — branch on the piece's renderer format version.
    // The two parsers have different return types and feed
    // different store actions; the AI's output JSON shape forks
    // between v26 ({composition, primaryKind, ...}) and v27
    // ({template, templateInputs, rationale}). Choosing the wrong
    // parser produces structural failures rather than silent bad
    // output — parseV27Plan throws on a v26-shaped plan and vice
    // versa.
    //
    // v0.28.0c — v28 pieces use the same wire format as v27
    // ({template, templateInputs, rationale}) but with anchored
    // overlay templates and handX/handY inside templateInputs.
    // parseV28Plan is parseV27Plan with `formatVersion: "v28"` —
    // adds anchor-coord clamping, anchored-template stripping for
    // non-anchored templates, and lenient unknown-template
    // fallback (substitute hero_statement instead of throwing).
    // The expanded plan shape is the same V27ParsedPlanEntry, so
    // applyV27CompositionPlan handles both v27 and v28 output.
    const fv = piece.rendererFormatVersion;
    if (fv === "v27" || fv === "v28" || fv === "v29") {
      try {
        // v0.29.0q — v29 was previously falling through to the v26
        // parseCompositionPlan path (pre-existing bug — the if-guard
        // only matched v27/v28). Since parseV28Plan internally accepts
        // "v27" | "v28" | "v29" via parseV27Plan's formatVersion arg,
        // routing v29 here is a one-line fix that piggybacks on the
        // v0.29.0q work. v29 pieces using statusMood / cookbook
        // patterns now correctly parse via the template path.
        const parser = (fv === "v28" || fv === "v29") ? parseV28Plan : parseV27Plan;
        const { plan, warnings, recommendedCaptionTemplateId } = parser(rawResult);
        if (warnings.length > 0) {
          // eslint-disable-next-line no-console
          console.warn(
            `[PipelineRunner] ${fv} composition warnings:`,
            warnings,
          );
        }
        // v0.29.0q — diversity check on v28 + v29. The manual /
        // paste-paste flow doesn't auto-revise — that lives in
        // runAllStages above where we have an AI client to issue a
        // second turn — so here we just surface the violation to the
        // console. Future polish: a banner in the UI offering a
        // "Re-run prompt with revision addendum" affordance. For
        // now, keep parity with how the existing parser warnings
        // surface (console only) so the manual flow stays predictable.
        if (fv === "v28" || fv === "v29") {
          const wirePlan = extractWirePlan(rawResult);
          if (wirePlan && wirePlan.length > 0) {
            const report = validateV28PlanDiversity(wirePlan);
            if (report.violations.length > 0) {
              // eslint-disable-next-line no-console
              console.warn(
                `[PipelineRunner] ${fv} asset-template diversity violations:`,
                report.violations.map((v) => v.message),
              );
            }
          }
        }
        if (plan.length > 0) applyV27CompositionPlan(plan);
        // v0.30 (Phase 3) — caption-preset recommendation handling.
        // Always persist (drives the soft "AI suggests" row). Auto-
        // apply only when the user has made no manual choice yet.
        // Reading `piece` here is safe — the closure captures the
        // snapshot from the render that scheduled this callback;
        // checking pre-mutation state is the entire point.
        applyCaptionRecommendation(
          recommendedCaptionTemplateId,
          piece,
          setPieceRecommendedCaptionTemplateId,
          setPieceCaptionTemplateId,
        );
      } catch (err) {
        // Hard failures (unknown template on v27, missing required
        // input on either, JSON parse failure). Surface to the
        // user via the stage error and bail before invoking the
        // renderer — the store wasn't mutated.
        setAssemblerStage({
          stage: "ready",
          lastError: err instanceof Error ? err.message : String(err),
          lastErrorStage: "planning_composition",
        });
        return;
      }
    } else {
      const { plan, warnings, recommendedCaptionTemplateId } =
        parseCompositionPlan(rawResult);
      if (warnings.length > 0) {
        // eslint-disable-next-line no-console
        console.warn("[PipelineRunner] composition warnings:", warnings);
      }
      if (plan.length > 0) applyCompositionPlan(plan);
      // v0.30 (Phase 3) — see v27/v28 branch comment.
      applyCaptionRecommendation(
        recommendedCaptionTemplateId,
        piece,
        setPieceRecommendedCaptionTemplateId,
        setPieceCaptionTemplateId,
      );
    }
    onRebuild();
    setAssemblerStage({
      stage: "ready",
      compositionPlannedAt: new Date().toISOString(),
      renderedAt: new Date().toISOString(),
      lastRunAt: new Date().toISOString(),
      lastError: undefined,
      lastErrorStage: undefined,
    });
    setExpanded(STAGE_2.id);
  }

  function handleAssetPromptsResult(rawResult: string) {
    setAssemblerStage({ stage: "rendering", lastError: undefined });
    const { entries, warnings } = parseAssetPrompts(rawResult);
    if (warnings.length > 0) {
      // eslint-disable-next-line no-console
      console.warn("[PipelineRunner] asset-prompts warnings:", warnings);
    }
    if (entries.length > 0) applyAssetPrompts(entries);
    onRebuild();
    setAssemblerStage({
      stage: "ready",
      assetPromptsPlannedAt: new Date().toISOString(),
      renderedAt: new Date().toISOString(),
      lastRunAt: new Date().toISOString(),
      lastError: undefined,
      lastErrorStage: undefined,
    });
    setExpanded(hasTranscript ? STAGE_3.id : null);
  }

  function handleCaptionEnhancementsResult(rawResult: string) {
    setAssemblerStage({ stage: "rendering", lastError: undefined });
    const { enhancements, warnings } = parseCaptionEnhancements(rawResult);
    if (warnings.length > 0) {
      // eslint-disable-next-line no-console
      console.warn("[PipelineRunner] caption-enhancements warnings:", warnings);
    }
    applyCaptionEnhancements(enhancements);
    onRebuild();
    setAssemblerStage({
      stage: "ready",
      captionsEnhancedAt: new Date().toISOString(),
      renderedAt: new Date().toISOString(),
      lastRunAt: new Date().toISOString(),
      lastError: undefined,
      lastErrorStage: undefined,
    });
    setExpanded(null);
  }

  // ── Run-all-stages master button ──────────────────────────────
  //
  // Decision (documented in CHANGELOG): on stage failure, ABORT the
  // chain rather than skip ahead. The user sees the error attributed
  // to the failed stage, fixes it (paste a different chatbot's output
  // manually or check API key), then re-runs that stage alone.
  async function runAllStages() {
    if (listConfiguredProviders().length === 0) {
      alert(
        "Run all stages requires an AI provider key. Configure one in /settings/keys, or run each stage manually.",
      );
      return;
    }
    setRunningAll(true);
    try {
      // Stage 1 — composition.
      setAssemblerStage({ stage: "planning_composition", lastError: undefined });
      const stage1Prompt = buildAssemblerPrompt(piece, profile);
      const stage1Result = await runPrompt(stage1Prompt);

      // v0.29.0q — Asset-template diversity validation + one-shot
      // revision. v28/v29 only — v27 / v26 pieces have their own
      // (older / different) diversity contracts handled elsewhere
      // (v0.27.7 v26 path runs in runFullDerivation, NOT here).
      //
      // Mechanics:
      //   1. Extract the wire-format plan (entry.template strings).
      //   2. validateV28PlanDiversity counts asset-emitting picks
      //      against the nonMasterFloor for this reel length.
      //   3. If ≥1 violation, build the revision addendum and run
      //      ONE more AI call with stage1Prompt + addendum. Same
      //      cost-bounded "single revision turn" pattern as v0.27.7.
      //   4. If revision parses to fewer violations than the original
      //      AND its parsed plan is non-empty, use the revised text.
      //      Otherwise keep the original — partial improvement beats
      //      no plan, and a revision that introduces more violations
      //      (or fails to parse) signals the AI is confused; one
      //      more turn won't help.
      //
      // The revision is a backstop — the v28/v29 prompt body's
      // "asset-template diversity" section already asks the AI to
      // satisfy the floor on first pass. This catches the cases
      // where it doesn't.
      let stage1FinalText = stage1Result.text;
      const fv = piece.rendererFormatVersion;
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
                const revised = await runPrompt(stage1Prompt + revisionAddendum);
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
                      `[PipelineRunner] v0.29.0q diversity revision didn't reduce violations `
                        + `(${initialReport.violations.length} → ${revisedReport.violations.length}); `
                        + `keeping original plan.`,
                    );
                  }
                }
              } catch (revErr) {
                // eslint-disable-next-line no-console
                console.info(
                  `[PipelineRunner] v0.29.0q diversity revision threw; keeping original plan: `
                    + `${revErr instanceof Error ? revErr.message : String(revErr)}`,
                );
              }
            }
          }
        }
      }

      handleCompositionResult(stage1FinalText);

      // Stage 2 — asset prompts. Re-read piece (handleCompositionResult
      // mutated it via applyCompositionPlan).
      const piece2 = usePieceStore.getState().piece;
      setAssemblerStage({ stage: "planning_assets", lastError: undefined });
      const stage2Prompt = buildAssetPromptPlannerPrompt(piece2, profile);
      const stage2Result = await runPrompt(stage2Prompt);
      handleAssetPromptsResult(stage2Result.text);

      // Stage 3 — caption enhancements. Skipped pre-master.
      const piece3 = usePieceStore.getState().piece;
      const txr = piece3.masterFootage?.transcript;
      if (txr && Array.isArray(txr.segments) && txr.segments.length > 0) {
        setAssemblerStage({ stage: "enhancing_captions", lastError: undefined });
        const stage3Prompt = buildCaptionEnhancementsPrompt(piece3, profile);
        if (stage3Prompt) {
          const stage3Result = await runPrompt(stage3Prompt);
          handleCaptionEnhancementsResult(stage3Result.text);
        }
      }
      // Final state set by the per-stage handlers; "ready" sticks.
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setAssemblerStage({
        stage: "error",
        lastError: msg,
        // Use the stage that was running when it threw — read from
        // the current state since handlers update it as they go.
        lastErrorStage: usePieceStore.getState().piece.assemblerState?.stage,
      });
    } finally {
      setRunningAll(false);
    }
  }

  // ── Render ────────────────────────────────────────────────────

  const stage1Done = !!state.compositionPlannedAt;
  const stage2Done = !!state.assetPromptsPlannedAt;
  const stage3Done = !!state.captionsEnhancedAt;

  return (
    <div className="space-y-4">
      {/* Master controls */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between border-2 border-ink p-3 bg-bone shadow-hard-sm">
        <div className="font-mono text-xs text-ink/70">
          {state.lastRunAt ? (
            <>
              Last run: <span className="text-ink">{timeAgo(state.lastRunAt)}</span>
              {state.lastError ? (
                <span className="ml-2 text-alert">
                  · ⚠ last error on {state.lastErrorStage ?? "unknown stage"}
                </span>
              ) : null}
            </>
          ) : (
            "Pipeline never run on this piece."
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={onRebuild}
            disabled={runningAll}
            title="Rebuild the iframe from the current piece state — no AI calls"
            className="font-mono text-[11px] uppercase tracking-widest border-2 border-ink px-3 py-1.5 bg-bone hover:bg-gold-glow disabled:opacity-50"
          >
            {stale ? "↻ Re-render (stale) " : "↻ Re-render only"}
          </button>
          <Button
            variant="gold"
            disabled={runningAll}
            onClick={runAllStages}
          >
            {runningAll ? "Running…" : "⚡ Run all stages"}
          </Button>
        </div>
      </div>

      {/* Stage 1 — composition plan (always shown) */}
      <StageCard
        meta={STAGE_1}
        done={stage1Done}
        timestamp={state.compositionPlannedAt}
        running={state.stage === STAGE_1.id || (runningAll && !stage1Done)}
        expanded={expanded === STAGE_1.id}
        onToggle={() =>
          setExpanded(expanded === STAGE_1.id ? null : STAGE_1.id)
        }
        error={
          state.lastErrorStage === STAGE_1.id ? state.lastError : undefined
        }
      >
        {/* v0.27.6d — Friendly error block. The StageCard's ribbon
            still shows the truncated raw error; this is the
            in-body card that wraps the message with action-able
            guidance and a re-run button. Visible only when this
            stage has the active error. */}
        {state.lastErrorStage === STAGE_1.id && state.lastError ? (
          <PlanErrorCard
            err={state.lastError}
            onRerun={() => {
              setAssemblerStage({
                lastError: undefined,
                lastErrorStage: undefined,
              });
            }}
          />
        ) : null}
        <PromptRunner
          prompt={buildAssemblerPrompt(piece, profile)}
          onResult={handleCompositionResult}
          label="Plan compositions"
          generatingLabel="Asking for plan…"
          parseHint="Expects a JSON array after ===COMPOSITION_PLAN_JSON==="
        />
      </StageCard>

      {/* Stage 2 — asset prompts (always shown) */}
      <StageCard
        meta={STAGE_2}
        done={stage2Done}
        timestamp={state.assetPromptsPlannedAt}
        running={state.stage === STAGE_2.id || (runningAll && stage1Done && !stage2Done)}
        expanded={expanded === STAGE_2.id}
        onToggle={() =>
          setExpanded(expanded === STAGE_2.id ? null : STAGE_2.id)
        }
        error={
          state.lastErrorStage === STAGE_2.id ? state.lastError : undefined
        }
      >
        <PromptRunner
          prompt={buildAssetPromptPlannerPrompt(piece, profile)}
          onResult={handleAssetPromptsResult}
          label="Plan asset prompts"
          generatingLabel="Sharpening prompts…"
          parseHint="Expects a JSON array after ===ASSET_PROMPTS_JSON==="
        />
      </StageCard>

      {/* Stage 3 — caption polish (only when transcript exists) */}
      {hasTranscript ? (
        <StageCard
          meta={STAGE_3}
          done={stage3Done}
          timestamp={state.captionsEnhancedAt}
          running={state.stage === STAGE_3.id}
          expanded={expanded === STAGE_3.id}
          onToggle={() =>
            setExpanded(expanded === STAGE_3.id ? null : STAGE_3.id)
          }
          error={
            state.lastErrorStage === STAGE_3.id ? state.lastError : undefined
          }
        >
          {/* buildCaptionEnhancementsPrompt returns null if transcript
              was somehow stripped between the parent guard and here.
              Defensive only. */}
          {(() => {
            const p = buildCaptionEnhancementsPrompt(piece, profile);
            if (!p) {
              return (
                <p className="font-editorial italic text-ink/60 text-sm">
                  Transcript missing — re-record or re-transcribe in the
                  Assets step first.
                </p>
              );
            }
            return (
              <PromptRunner
                prompt={p}
                onResult={handleCaptionEnhancementsResult}
                label="Polish captions"
                generatingLabel="Marking emphasis…"
                parseHint="Expects a JSON array after ===CAPTION_ENHANCEMENTS_JSON==="
              />
            );
          })()}
        </StageCard>
      ) : (
        <div className="border-2 border-dashed border-ink/30 bg-ink/[0.02] p-4 font-mono text-xs text-ink/60">
          <span className="font-display uppercase tracking-tight text-base text-ink not-italic block">
            Stage 3 — Caption polish
          </span>
          <span className="font-editorial italic text-sm">
            Caption polish runs after you upload master video. Phase 1's
            longest-word default still applies in the meantime.
          </span>
        </div>
      )}
    </div>
  );
}

// ── StageCard ─────────────────────────────────────────────────────

function StageCard({
  meta,
  done,
  timestamp,
  running,
  expanded,
  onToggle,
  error,
  children,
}: {
  meta: StageMeta;
  done: boolean;
  timestamp?: string;
  running: boolean;
  expanded: boolean;
  onToggle: () => void;
  error?: string;
  children: React.ReactNode;
}) {
  let ribbon: React.ReactNode = (
    <span className="font-mono text-[11px] uppercase tracking-widest text-ink/60">
      Idle
    </span>
  );
  if (running) {
    ribbon = (
      <span className="font-mono text-[11px] uppercase tracking-widest text-gold-deep">
        ● Running…
      </span>
    );
  } else if (error) {
    ribbon = (
      <span className="font-mono text-[11px] uppercase tracking-widest text-alert">
        ⚠ {error.slice(0, 80)}
      </span>
    );
  } else if (done) {
    ribbon = (
      <span className="font-mono text-[11px] uppercase tracking-widest text-ink">
        ✓ Done {timestamp ? `· ${timeAgo(timestamp)}` : null}
      </span>
    );
  }

  return (
    <div className="border-2 border-ink bg-bone shadow-hard-sm">
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center justify-between gap-4 px-4 py-3 hover:bg-gold-glow/30 transition-colors text-left"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-block w-3 transition-transform" style={{ transform: expanded ? "rotate(90deg)" : "rotate(0)" }}>
            ▸
          </span>
          <div className="min-w-0">
            <div className="font-display uppercase tracking-tight text-base leading-tight">
              {meta.title}
            </div>
            <div className="font-editorial italic text-xs text-ink/60 mt-0.5">
              {meta.hint}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          {ribbon}
          {done && !running ? (
            <span
              className="font-mono text-[11px] uppercase tracking-widest border-2 border-ink px-2 py-0.5 bg-bone text-ink hover:bg-gold-glow"
              onClick={(e) => {
                e.stopPropagation();
                if (!expanded) onToggle();
              }}
            >
              Re-run
            </span>
          ) : null}
        </div>
      </button>
      {expanded ? (
        <div className="border-t-2 border-ink/10 p-4">{children}</div>
      ) : null}
    </div>
  );
}

// v0.27.6d — Action-able plan-error card. Wraps the raw parse-error
// string with a {title, help} pair (via formatPlanError) and a
// "Clear & re-run" button. Renders inside the StageCard's expanded
// body when state.lastErrorStage points at this stage AND
// state.lastError is non-empty. Distinct from the StageCard's
// header ribbon — that's a single-line ⚠ marker; this is the
// readable explanation the user actually acts on.
function PlanErrorCard({
  err,
  onRerun,
}: {
  err: string;
  onRerun: () => void;
}) {
  const { title, help } = formatPlanError(err);
  return (
    <div className="border-2 border-alert bg-alert/5 p-4 mb-4">
      <div className="font-display uppercase tracking-tight text-base text-alert">
        ⚠ {title}
      </div>
      <p className="text-sm text-ink/70 mt-1.5 leading-snug">{help}</p>
      <details className="mt-2">
        <summary className="font-mono text-[11px] uppercase tracking-widest text-ink/50 cursor-pointer hover:text-ink">
          Show raw error
        </summary>
        <pre className="font-mono text-[11px] text-ink/60 mt-2 whitespace-pre-wrap break-all">
          {err}
        </pre>
      </details>
      <div className="mt-3">
        <button
          type="button"
          onClick={onRerun}
          className="font-mono text-[11px] uppercase tracking-widest border-2 border-ink px-3 py-1.5 bg-bone hover:bg-gold-glow"
        >
          Clear & re-run
        </button>
      </div>
    </div>
  );
}

// ── Helpers ───────────────────────────────────────────────────────

function pickInitialExpanded(piece: ContentPiece): AssemblerStage | null {
  const s = piece.assemblerState;
  if (!s) return STAGE_1.id;
  if (!s.compositionPlannedAt) return STAGE_1.id;
  if (!s.assetPromptsPlannedAt) return STAGE_2.id;
  // Stage 3 is optional — if compositions + assets ran, leave panel
  // collapsed by default so the user's eye lands on the iframe.
  return null;
}

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return "just now";
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} min ago`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)} hr ago`;
  return `${Math.floor(ms / 86_400_000)} d ago`;
}
