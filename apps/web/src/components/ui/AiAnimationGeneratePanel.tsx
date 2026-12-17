// apps/web/src/components/ui/AiAnimationGeneratePanel.tsx
//
// v0.32 Phase A4 — "✨ Generate new" panel.
//
// Rendered at the top of the CSS animation picker (above the
// existing General/Anchored/Cookbook/Legacy groups). Three buttons:
//
//   Generate ▸    — calls generateAnimation, watches the outcome,
//                   on success adds to useAiAnimationsStore and
//                   fires the parent's onPick callback (same shape
//                   the existing picker buttons use, so the scene
//                   updates identically).
//   Paste JSON    — opens an inline textarea for manual workflows
//                   (user pastes from Claude.ai after copying the
//                   prompt). Same downstream pipeline via
//                   ingestPastedJson.
//   Copy prompt   — writes the assembled prompt to clipboard so
//                   the user can paste into another AI tool.
//
// Error UX requirement (the "structured rejection" surface):
//   - Group reasons by gate. Header per group with a count.
//   - One line per reason: `{code}: {detail}`.
//   - "Show raw" expands the raw AI text in a <pre>.
//   - "Try again with same prompt" re-runs with previousReasons.
//   - "Edit prompt" returns to idle, preserving the user's text.
//
// State shape is one tagged union — every render path is one
// discriminated branch, no boolean soup. The reducer below is the
// single source of truth for transitions; every event handler dispatches.
//
// Styling matches the existing picker's typography + spacing exactly:
// font-mono, label-eyebrow, border-l-2, etc. The only new visual is
// the ✨ sparkle in the summary and the slight gold-glow accent on
// the Generate button to mark it as the primary action.

import { useReducer, useCallback, useRef } from "react";
import { FEATURE_FLAGS } from "../../lib/featureFlags.ts";
import { useAiAnimationsStore } from "../../store/aiAnimations.ts";
import {
  generateAnimation,
  ingestPastedJson,
  type GenerateOutcome,
} from "../../lib/aiAnimationGeneration/handler.ts";
import { buildGenerationPrompt } from "../../lib/aiAnimationGeneration/buildPrompt.ts";
import type { ValidationReason } from "@reelchain/shared";

// =================================================================
// State machine
// =================================================================

type PanelState =
  | { kind: "idle"; promptText: string }
  | { kind: "generating"; promptText: string }
  | {
      kind: "rejected";
      promptText: string;
      reasons: ValidationReason[];
      rawText: string;
      showRaw: boolean;
    }
  | {
      kind: "parse_error";
      promptText: string;
      rawText: string;
      errorMessage: string;
      showRaw: boolean;
    }
  | { kind: "provider_error"; promptText: string; errorMessage: string }
  | { kind: "pasting"; promptText: string; jsonText: string };

type PanelAction =
  | { type: "set_prompt_text"; value: string }
  | { type: "set_paste_text"; value: string }
  | { type: "begin_generate" }
  | { type: "outcome"; outcome: GenerateOutcome; preservedPrompt: string }
  | { type: "open_paste" }
  | { type: "begin_ingest" }
  | { type: "edit_prompt" }
  | { type: "toggle_raw" }
  | { type: "reset" };

function reducer(state: PanelState, action: PanelAction): PanelState {
  switch (action.type) {
    case "set_prompt_text":
      if (state.kind === "idle" || state.kind === "rejected" ||
          state.kind === "parse_error" || state.kind === "provider_error" ||
          state.kind === "pasting") {
        return { ...state, promptText: action.value };
      }
      return state;

    case "set_paste_text":
      if (state.kind === "pasting") {
        return { ...state, jsonText: action.value };
      }
      return state;

    case "begin_generate":
      return { kind: "generating", promptText: state.kind === "pasting" ? state.promptText : state.promptText };

    case "begin_ingest":
      return { kind: "generating", promptText: state.kind === "pasting" ? state.promptText : state.promptText };

    case "outcome": {
      const promptText = action.preservedPrompt;
      const o = action.outcome;
      if (o.kind === "success") {
        // The caller (handleGenerate/handlePaste) handles store.add
        // + onPick. Here we just reset the panel for the next round.
        return { kind: "idle", promptText: "" };
      }
      if (o.kind === "rejected") {
        return {
          kind: "rejected",
          promptText,
          reasons: o.reasons,
          rawText: o.rawText,
          showRaw: false,
        };
      }
      if (o.kind === "parse_error") {
        return {
          kind: "parse_error",
          promptText,
          rawText: o.rawText,
          errorMessage: o.error,
          showRaw: false,
        };
      }
      return {
        kind: "provider_error",
        promptText,
        errorMessage: o.error,
      };
    }

    case "open_paste":
      return {
        kind: "pasting",
        promptText: state.kind === "idle" ||
                    state.kind === "rejected" ||
                    state.kind === "parse_error" ||
                    state.kind === "provider_error"
          ? state.promptText
          : "",
        jsonText: "",
      };

    case "edit_prompt":
      // Return to idle with the prompt text preserved so the user
      // can tweak it. Discards rejection state — the new attempt
      // doesn't carry previousReasons forward (different user
      // intent: edit means "I want to rephrase," not "try again").
      if (state.kind === "rejected" || state.kind === "parse_error" ||
          state.kind === "provider_error" || state.kind === "pasting") {
        return { kind: "idle", promptText: state.promptText };
      }
      return state;

    case "toggle_raw":
      if (state.kind === "rejected" || state.kind === "parse_error") {
        return { ...state, showRaw: !state.showRaw };
      }
      return state;

    case "reset":
      return { kind: "idle", promptText: "" };
  }
}

// =================================================================
// Component
// =================================================================

export interface AiAnimationGeneratePanelProps {
  /** Called when an animation lands in the store. Same shape as the
   *  existing built-in picker buttons (which call onPatch with
   *  cssAnimationId). The panel doesn't know about scenes; it just
   *  hands off the new id. */
  onPick: (cssAnimationId: string) => void;
}

export function AiAnimationGeneratePanel({
  onPick,
}: AiAnimationGeneratePanelProps) {
  // Feature flag — when off, render nothing. The picker looks
  // v0.31-identical (no panel, and the integration site in
  // SceneCard.tsx also hides the AI-generated group when the
  // store is empty, which is the steady state with the flag off
  // since nothing can populate the store).
  if (!FEATURE_FLAGS.AI_ANIMATIONS) return null;

  return <AiAnimationGeneratePanelInner onPick={onPick} />;
}

function AiAnimationGeneratePanelInner({
  onPick,
}: AiAnimationGeneratePanelProps) {
  const [state, dispatch] = useReducer(reducer, { kind: "idle", promptText: "" });
  const addAnimation = useAiAnimationsStore((s) => s.add);

  // Keep the last-attempted prompt across the generate round-trip
  // so the outcome action can attach it to the resulting state.
  // We can't read state.promptText inside the async handler reliably
  // (the closure captures the stale value), so we shadow it in a ref.
  const lastPromptRef = useRef<string>("");

  const busy = state.kind === "generating";

  const runGenerate = useCallback(
    async (previousReasons?: ReadonlyArray<ValidationReason>) => {
      const promptText =
        state.kind === "idle" ||
        state.kind === "rejected" ||
        state.kind === "parse_error" ||
        state.kind === "provider_error"
          ? state.promptText
          : "";
      if (!promptText.trim()) return;

      lastPromptRef.current = promptText;
      dispatch({ type: "begin_generate" });

      const outcome = await generateAnimation({
        userPrompt: promptText,
        previousReasons,
      });

      if (outcome.kind === "success") {
        addAnimation(outcome.animation);
        onPick(outcome.animation.id);
      }
      dispatch({
        type: "outcome",
        outcome,
        preservedPrompt: lastPromptRef.current,
      });
    },
    [state, addAnimation, onPick],
  );

  const runIngest = useCallback(async () => {
    if (state.kind !== "pasting") return;
    const promptText = state.promptText;
    const jsonText = state.jsonText;
    if (!jsonText.trim()) return;

    lastPromptRef.current = promptText;
    dispatch({ type: "begin_ingest" });

    const outcome = await ingestPastedJson({
      jsonText,
      userPrompt: promptText || "manual_paste",
    });

    if (outcome.kind === "success") {
      addAnimation(outcome.animation);
      onPick(outcome.animation.id);
    }
    dispatch({
      type: "outcome",
      outcome,
      preservedPrompt: lastPromptRef.current,
    });
  }, [state, addAnimation, onPick]);

  const copyPrompt = useCallback(async () => {
    const promptText =
      state.kind === "idle" ||
      state.kind === "rejected" ||
      state.kind === "parse_error" ||
      state.kind === "provider_error"
        ? state.promptText
        : "";
    try {
      const full = buildGenerationPrompt({ userPrompt: promptText || "(your prompt here)" });
      await navigator.clipboard.writeText(full);
    } catch {
      // Clipboard write can fail in non-secure contexts or when the
      // tab lacks focus; swallow silently. The Copy button is a
      // convenience; the user can always retype.
    }
  }, [state]);

  // ── Rendering ────────────────────────────────────────────────────

  const promptText =
    state.kind === "idle" ||
    state.kind === "rejected" ||
    state.kind === "parse_error" ||
    state.kind === "provider_error" ||
    state.kind === "pasting"
      ? state.promptText
      : "";

  return (
    <details
      className="border-l-2 border-gold/60 pl-2 mb-2"
      data-testid="ai-generate-panel"
    >
      <summary className="cursor-pointer select-none label-eyebrow text-[10px] py-1 hover:text-ink/80">
        ✨ Generate new
      </summary>

      <div className="mt-1 space-y-2">
        <textarea
          rows={2}
          placeholder="Describe the animation you want…"
          value={promptText}
          onChange={(e) =>
            dispatch({ type: "set_prompt_text", value: e.target.value })
          }
          disabled={busy}
          className="w-full border border-ink/40 bg-bone p-1.5 font-mono text-[11px] resize-y disabled:opacity-50"
        />

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => runGenerate()}
            disabled={busy || !promptText.trim()}
            className={[
              "border-2 border-ink px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider transition-all duration-150 ease-slam",
              busy || !promptText.trim()
                ? "bg-bone/60 text-ink/40 cursor-not-allowed"
                : "bg-gold text-ink hover:bg-gold-glow",
            ].join(" ")}
          >
            {busy ? "Generating…" : "Generate ▸"}
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: "open_paste" })}
            disabled={busy}
            className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide disabled:opacity-50"
          >
            Paste JSON
          </button>
          <button
            type="button"
            onClick={copyPrompt}
            disabled={busy}
            className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide disabled:opacity-50"
          >
            Copy prompt
          </button>
        </div>

        {state.kind === "pasting" ? (
          <PastePanel
            jsonText={state.jsonText}
            onChange={(v) => dispatch({ type: "set_paste_text", value: v })}
            onSubmit={runIngest}
            onCancel={() => dispatch({ type: "edit_prompt" })}
            busy={false}
          />
        ) : null}

        {state.kind === "rejected" ? (
          <RejectionPanel
            reasons={state.reasons}
            rawText={state.rawText}
            showRaw={state.showRaw}
            onToggleRaw={() => dispatch({ type: "toggle_raw" })}
            onTryAgain={() => runGenerate(state.reasons)}
            onEditPrompt={() => dispatch({ type: "edit_prompt" })}
          />
        ) : null}

        {state.kind === "parse_error" ? (
          <ParseErrorPanel
            errorMessage={state.errorMessage}
            rawText={state.rawText}
            showRaw={state.showRaw}
            onToggleRaw={() => dispatch({ type: "toggle_raw" })}
            onTryAgain={() => runGenerate()}
            onEditPrompt={() => dispatch({ type: "edit_prompt" })}
          />
        ) : null}

        {state.kind === "provider_error" ? (
          <ProviderErrorPanel
            errorMessage={state.errorMessage}
            onTryAgain={() => runGenerate()}
            onEditPrompt={() => dispatch({ type: "edit_prompt" })}
          />
        ) : null}
      </div>
    </details>
  );
}

// =================================================================
// Sub-components
// =================================================================

function PastePanel({
  jsonText,
  onChange,
  onSubmit,
  onCancel,
  busy,
}: {
  jsonText: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  return (
    <div className="border-2 border-ink/30 bg-bone/50 p-2 space-y-1.5">
      <div className="label-eyebrow text-[10px]">Paste AI response JSON</div>
      <textarea
        rows={6}
        placeholder='{"schemaVersion": 1, …}'
        value={jsonText}
        onChange={(e) => onChange(e.target.value)}
        disabled={busy}
        className="w-full border border-ink/40 bg-bone p-1.5 font-mono text-[10px] resize-y"
      />
      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={onSubmit}
          disabled={busy || !jsonText.trim()}
          className={[
            "border-2 border-ink px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider",
            !jsonText.trim()
              ? "bg-bone/60 text-ink/40 cursor-not-allowed"
              : "bg-gold text-ink hover:bg-gold-glow",
          ].join(" ")}
        >
          Submit
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function RejectionPanel({
  reasons,
  rawText,
  showRaw,
  onToggleRaw,
  onTryAgain,
  onEditPrompt,
}: {
  reasons: ValidationReason[];
  rawText: string;
  showRaw: boolean;
  onToggleRaw: () => void;
  onTryAgain: () => void;
  onEditPrompt: () => void;
}) {
  // Group reasons by gate. Stable insertion order so the rendered
  // sections appear in the order their first reason occurred.
  const grouped: Record<string, ValidationReason[]> = {};
  for (const r of reasons) {
    (grouped[r.gate] ??= []).push(r);
  }
  const gateLabels: Record<string, string> = {
    schema: "Schema",
    html: "HTML",
    css: "CSS",
    prompt_injection: "Prompt injection",
    self_consistency: "Cross-field consistency",
  };

  return (
    <div className="border-2 border-ink/40 bg-bone/30 p-2 space-y-1.5">
      <div className="label-eyebrow text-[10px] text-ink/80">
        ⚠ Generation rejected by sanitizer
      </div>
      <div className="space-y-1.5">
        {Object.entries(grouped).map(([gate, gateReasons]) => (
          <div key={gate}>
            <div className="font-mono text-[10px] uppercase tracking-wide text-ink/70">
              {gateLabels[gate] ?? gate} ({gateReasons.length})
            </div>
            <ul className="font-mono text-[10px] space-y-0.5 mt-0.5">
              {gateReasons.map((r, i) => (
                <li key={i} className="text-ink/80 leading-snug">
                  <span className="text-ink/50">{r.code}:</span> {r.detail}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5 pt-1">
        <button
          type="button"
          onClick={onTryAgain}
          className="border-2 border-ink bg-gold hover:bg-gold-glow px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink"
        >
          Try again with feedback
        </button>
        <button
          type="button"
          onClick={onEditPrompt}
          className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide"
        >
          Edit prompt
        </button>
        <button
          type="button"
          onClick={onToggleRaw}
          className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide"
        >
          {showRaw ? "Hide raw JSON" : "Show raw JSON"}
        </button>
      </div>

      {showRaw ? (
        <pre className="border border-ink/30 bg-bone p-1.5 font-mono text-[10px] overflow-x-auto max-h-48 whitespace-pre-wrap break-all">
          {rawText}
        </pre>
      ) : null}
    </div>
  );
}

function ParseErrorPanel({
  errorMessage,
  rawText,
  showRaw,
  onToggleRaw,
  onTryAgain,
  onEditPrompt,
}: {
  errorMessage: string;
  rawText: string;
  showRaw: boolean;
  onToggleRaw: () => void;
  onTryAgain: () => void;
  onEditPrompt: () => void;
}) {
  return (
    <div className="border-2 border-ink/40 bg-bone/30 p-2 space-y-1.5">
      <div className="label-eyebrow text-[10px] text-ink/80">
        ⚠ AI response was not valid JSON
      </div>
      <div className="font-mono text-[10px] text-ink/80">
        <span className="text-ink/50">error:</span> {errorMessage}
      </div>

      <div className="flex flex-wrap gap-1.5 pt-1">
        <button
          type="button"
          onClick={onTryAgain}
          className="border-2 border-ink bg-gold hover:bg-gold-glow px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink"
        >
          Try again
        </button>
        <button
          type="button"
          onClick={onEditPrompt}
          className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide"
        >
          Edit prompt
        </button>
        <button
          type="button"
          onClick={onToggleRaw}
          className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide"
        >
          {showRaw ? "Hide raw response" : "Show raw response"}
        </button>
      </div>

      {showRaw ? (
        <pre className="border border-ink/30 bg-bone p-1.5 font-mono text-[10px] overflow-x-auto max-h-48 whitespace-pre-wrap break-all">
          {rawText}
        </pre>
      ) : null}
    </div>
  );
}

function ProviderErrorPanel({
  errorMessage,
  onTryAgain,
  onEditPrompt,
}: {
  errorMessage: string;
  onTryAgain: () => void;
  onEditPrompt: () => void;
}) {
  return (
    <div className="border-2 border-ink/40 bg-bone/30 p-2 space-y-1.5">
      <div className="label-eyebrow text-[10px] text-ink/80">
        ⚠ AI provider call failed
      </div>
      <div className="font-mono text-[10px] text-ink/80 leading-snug whitespace-pre-wrap">
        {errorMessage}
      </div>
      <div className="font-mono text-[10px] text-ink/50 leading-snug">
        Check your AI provider keys in Settings, then try again.
      </div>

      <div className="flex flex-wrap gap-1.5 pt-1">
        <button
          type="button"
          onClick={onTryAgain}
          className="border-2 border-ink bg-gold hover:bg-gold-glow px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink"
        >
          Try again
        </button>
        <button
          type="button"
          onClick={onEditPrompt}
          className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide"
        >
          Edit prompt
        </button>
      </div>
    </div>
  );
}
