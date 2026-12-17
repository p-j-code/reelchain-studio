// apps/web/src/components/ui/AiAnimationImportDialog.tsx
//
// v0.32 Phase A7 — Import an AI animation JSON file into the
// library. Three input methods (any one suffices; all three
// together are the UX-complete answer):
//
//   1. File picker — <input type="file" accept=".json">. The
//      browser-native dialog opens; the user picks one file.
//   2. Drag-and-drop — drop a file anywhere on the dialog body.
//      The drop zone is the dialog itself; visual hover state
//      lights up when a file enters the drag-enter region.
//   3. Paste — a textarea below the drop zone; pasting JSON
//      text and clicking Submit feeds the text into the same
//      ingest pipeline.
//
// All three converge on `ingestPastedJson` from the Phase A4
// handler. That function runs parse → stamp → rewrite → sanitise
// — the exact same boundary that AI-generated output passes
// through. Critically, this means:
//
//   • The user's OWN previous export is re-validated. No "trusted
//     source" carve-out for files that came from this user's
//     own library.
//   • Pasted text containing <script>, javascript:, or any other
//     injection vector is REJECTED by the sanitiser the same way
//     a malicious AI response would be.
//   • The id is rewritten via freshAiId() in the rewrite pass, so
//     re-importing the same file twice produces two distinct
//     animations. The "collision" prompt is therefore theoretical
//     (only triggered if the user hand-crafts a JSON with an id
//     that exists in their store) — we still surface it for
//     defence-in-depth, but the typical flow never hits it.
//
// Error rendering: we render error states inline (rejection,
// parse error, provider error) using the same structure as the
// Phase A4 generate panel — grouped reasons, one line per reason,
// optional raw-text expansion. The dev prompt notes that this
// could be a shared component refactor; for v0.32.0 we keep it
// inline to minimise churn in AiAnimationGeneratePanel.tsx, and
// v0.32.1 (or whenever we touch generate panel UX again) can
// extract a shared <RejectionPanel> module.

import { useCallback, useEffect, useReducer, useRef } from "react";
import type { AiCssAnimationV1, ValidationReason } from "@reelchain/shared";
import { Button } from "./Button.tsx";
import {
  ingestPastedJson,
  type GenerateOutcome,
} from "../../lib/aiAnimationGeneration/handler.ts";
import { readFileAsText } from "../../lib/aiAnimationExportImport.ts";
import { useAiAnimationsStore } from "../../store/aiAnimations.ts";

export interface AiAnimationImportDialogProps {
  /** Called when the dialog should close (cancel or successful
   *  import). Parent reads the store to refresh the list. */
  onClose: () => void;
  /** Called on successful import with the new animation, so the
   *  parent can show a toast / scroll the list to it. */
  onImported: (animation: AiCssAnimationV1) => void;
}

// =================================================================
// State machine
// =================================================================

type DialogState =
  | { kind: "idle"; pasteText: string; dragOver: boolean }
  | { kind: "busy" }
  | {
      kind: "rejected";
      reasons: ValidationReason[];
      rawText: string;
      showRaw: boolean;
    }
  | {
      kind: "parse_error";
      rawText: string;
      errorMessage: string;
      showRaw: boolean;
    }
  | {
      kind: "collision";
      animation: AiCssAnimationV1;
      existingLabel: string;
    };

type Action =
  | { type: "set_paste"; value: string }
  | { type: "set_drag_over"; value: boolean }
  | { type: "begin_ingest" }
  | { type: "outcome"; outcome: GenerateOutcome }
  | {
      type: "collision_detected";
      animation: AiCssAnimationV1;
      existingLabel: string;
    }
  | { type: "toggle_raw" }
  | { type: "reset_to_idle" };

function reducer(state: DialogState, action: Action): DialogState {
  switch (action.type) {
    case "set_paste":
      if (state.kind === "idle") return { ...state, pasteText: action.value };
      return state;
    case "set_drag_over":
      if (state.kind === "idle") return { ...state, dragOver: action.value };
      return state;
    case "begin_ingest":
      return { kind: "busy" };
    case "outcome": {
      const o = action.outcome;
      if (o.kind === "success") {
        // Parent handles store.add via onImported; we close.
        return { kind: "idle", pasteText: "", dragOver: false };
      }
      if (o.kind === "rejected") {
        return {
          kind: "rejected",
          reasons: o.reasons,
          rawText: o.rawText,
          showRaw: false,
        };
      }
      if (o.kind === "parse_error") {
        return {
          kind: "parse_error",
          rawText: o.rawText,
          errorMessage: o.error,
          showRaw: false,
        };
      }
      // provider_error doesn't realistically fire on the import
      // path (no network), but we cover it for type completeness
      // — fold into parse_error UX.
      return {
        kind: "parse_error",
        rawText: "",
        errorMessage: o.error,
        showRaw: false,
      };
    }
    case "collision_detected":
      return {
        kind: "collision",
        animation: action.animation,
        existingLabel: action.existingLabel,
      };
    case "toggle_raw":
      if (state.kind === "rejected" || state.kind === "parse_error") {
        return { ...state, showRaw: !state.showRaw };
      }
      return state;
    case "reset_to_idle":
      return { kind: "idle", pasteText: "", dragOver: false };
  }
}

// =================================================================
// Component
// =================================================================

export function AiAnimationImportDialog({
  onClose,
  onImported,
}: AiAnimationImportDialogProps) {
  const [state, dispatch] = useReducer(reducer, {
    kind: "idle",
    pasteText: "",
    dragOver: false,
  });
  const addAnimation = useAiAnimationsStore((s) => s.add);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Esc closes the dialog at any state. If busy, the in-flight
  // ingest completes but its outcome is discarded by the closed
  // component; ingestPastedJson is pure so no resource leaks.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Shared ingest entry point. Three input paths all funnel here.
  const runIngest = useCallback(
    async (jsonText: string) => {
      dispatch({ type: "begin_ingest" });
      const outcome = await ingestPastedJson({
        jsonText,
        userPrompt: "manual_import",
      });

      if (outcome.kind !== "success") {
        dispatch({ type: "outcome", outcome });
        return;
      }

      // Collision check. The handler's rewriteIdentifiers minted
      // a fresh id, so collision is genuinely rare — possible
      // only if the user hand-edits a JSON to use a specific id
      // that happens to match an existing one. We still check
      // because the sanitiser's id format is `ai_[a-z0-9]{12}`
      // (12 chars of 36 alphabet = 36^12 ~ 4.7e18 space → near-
      // zero collision odds across one user's library, but a
      // determined attacker pasting two files with identical
      // ids would clobber an existing animation otherwise).
      const existing = useAiAnimationsStore
        .getState()
        .get(outcome.animation.id);
      if (existing) {
        dispatch({
          type: "collision_detected",
          animation: outcome.animation,
          existingLabel: existing.label,
        });
        return;
      }

      addAnimation(outcome.animation);
      onImported(outcome.animation);
    },
    [addAnimation, onImported],
  );

  const onFilePicked = useCallback(
    async (file: File) => {
      try {
        const text = await readFileAsText(file);
        await runIngest(text);
      } catch (err) {
        dispatch({
          type: "outcome",
          outcome: {
            kind: "parse_error",
            rawText: "",
            error: err instanceof Error ? err.message : String(err),
          },
        });
      }
    },
    [runIngest],
  );

  // Drag-and-drop handlers. We listen on the outer dialog body
  // because users naturally drop "somewhere in the dialog" rather
  // than aiming at a specific zone.
  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    if (state.kind === "idle") {
      dispatch({ type: "set_drag_over", value: true });
    }
  }, [state.kind]);
  const onDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    if (state.kind === "idle") {
      dispatch({ type: "set_drag_over", value: false });
    }
  }, [state.kind]);
  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      if (state.kind === "idle") {
        dispatch({ type: "set_drag_over", value: false });
        const file = e.dataTransfer.files?.[0];
        if (file) {
          onFilePicked(file);
        }
      }
    },
    [state.kind, onFilePicked],
  );

  // Collision resolution: confirm overwrite by calling addAnimation
  // (which is set-style — same id replaces the existing entry).
  const onOverwrite = useCallback(() => {
    if (state.kind !== "collision") return;
    addAnimation(state.animation);
    onImported(state.animation);
  }, [state, addAnimation, onImported]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-anim-import-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="bg-bone border-2 border-ink shadow-hard max-w-xl w-full p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="label-eyebrow">Library</div>
            <h2
              id="ai-anim-import-title"
              className="text-2xl sm:text-3xl mt-1 leading-tight"
            >
              Import AI animation
            </h2>
            <p className="font-editorial italic text-sm text-ink/70 mt-2">
              Drop a <code className="font-mono">.json</code> file,
              pick one, or paste the JSON below. Every import is
              re-validated through the same sanitizer that gates
              AI-generated output.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import dialog"
            className="shrink-0 text-2xl leading-none px-2 py-0.5 text-ink/60 hover:text-ink"
          >
            ×
          </button>
        </div>

        {/* Body — varies by state */}
        <div className="mt-5">
          {state.kind === "idle" ? (
            <IdleBody
              pasteText={state.pasteText}
              dragOver={state.dragOver}
              fileInputRef={fileInputRef}
              onPaste={(v) => dispatch({ type: "set_paste", value: v })}
              onPickFile={() => fileInputRef.current?.click()}
              onFileChange={(file) => {
                if (file) onFilePicked(file);
              }}
              onSubmitPaste={() => {
                if (state.pasteText.trim()) runIngest(state.pasteText);
              }}
            />
          ) : state.kind === "busy" ? (
            <BusyBody />
          ) : state.kind === "rejected" ? (
            <RejectedBody
              reasons={state.reasons}
              rawText={state.rawText}
              showRaw={state.showRaw}
              onToggleRaw={() => dispatch({ type: "toggle_raw" })}
              onTryAgain={() => dispatch({ type: "reset_to_idle" })}
            />
          ) : state.kind === "parse_error" ? (
            <ParseErrorBody
              errorMessage={state.errorMessage}
              rawText={state.rawText}
              showRaw={state.showRaw}
              onToggleRaw={() => dispatch({ type: "toggle_raw" })}
              onTryAgain={() => dispatch({ type: "reset_to_idle" })}
            />
          ) : state.kind === "collision" ? (
            <CollisionBody
              animation={state.animation}
              existingLabel={state.existingLabel}
              onOverwrite={onOverwrite}
              onCancel={() => dispatch({ type: "reset_to_idle" })}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

// =================================================================
// Body — idle (the input surface)
// =================================================================

function IdleBody({
  pasteText,
  dragOver,
  fileInputRef,
  onPaste,
  onPickFile,
  onFileChange,
  onSubmitPaste,
}: {
  pasteText: string;
  dragOver: boolean;
  fileInputRef: React.RefObject<HTMLInputElement>;
  onPaste: (v: string) => void;
  onPickFile: () => void;
  onFileChange: (file: File | null) => void;
  onSubmitPaste: () => void;
}) {
  return (
    <div className="space-y-4">
      {/* Drop zone + file picker */}
      <div
        className={[
          "border-2 border-dashed p-6 text-center transition-colors",
          dragOver
            ? "border-ink bg-gold-glow/40"
            : "border-ink/40 bg-bone hover:bg-ink/[0.03]",
        ].join(" ")}
      >
        <div className="font-mono text-sm text-ink/70">
          {dragOver ? "Release to import" : "Drop a .json file here"}
        </div>
        <div className="font-mono text-[11px] uppercase tracking-wider text-ink/40 my-2">
          — or —
        </div>
        <Button variant="bone" onClick={onPickFile}>
          Choose file
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            onFileChange(file);
            // Reset so the same file can be picked twice in a row
            // if the first attempt errored.
            e.target.value = "";
          }}
        />
      </div>

      {/* Paste pane */}
      <div>
        <div className="label-eyebrow">Or paste JSON text</div>
        <textarea
          rows={6}
          placeholder='{"schemaVersion": 1, "id": "ai_...", ...}'
          value={pasteText}
          onChange={(e) => onPaste(e.target.value)}
          className="w-full mt-1 border-2 border-ink/40 bg-bone p-2 font-mono text-xs resize-y focus:outline-none focus:border-ink"
        />
        <div className="mt-2 flex justify-end">
          <Button
            variant="ink"
            onClick={onSubmitPaste}
            disabled={!pasteText.trim()}
          >
            Import pasted JSON
          </Button>
        </div>
      </div>
    </div>
  );
}

// =================================================================
// Body — busy
// =================================================================

function BusyBody() {
  return (
    <div className="border-2 border-ink/30 bg-bone p-6 text-center">
      <div className="font-mono text-sm text-ink/70">
        Validating…
      </div>
    </div>
  );
}

// =================================================================
// Body — rejected (sanitizer found a problem)
// =================================================================

function RejectedBody({
  reasons,
  rawText,
  showRaw,
  onToggleRaw,
  onTryAgain,
}: {
  reasons: ValidationReason[];
  rawText: string;
  showRaw: boolean;
  onToggleRaw: () => void;
  onTryAgain: () => void;
}) {
  // Group by gate, same as the generate panel.
  const grouped: Record<string, ValidationReason[]> = {};
  for (const r of reasons) (grouped[r.gate] ??= []).push(r);

  const gateLabels: Record<string, string> = {
    schema: "Schema",
    html: "HTML",
    css: "CSS",
    prompt_injection: "Prompt injection",
    self_consistency: "Cross-field consistency",
  };

  return (
    <div className="border-2 border-ink/40 bg-bone p-3 space-y-2">
      <div className="label-eyebrow text-[10px] text-ink/80">
        ⚠ Import rejected by sanitizer
      </div>
      <div className="space-y-2">
        {Object.entries(grouped).map(([gate, gateReasons]) => (
          <div key={gate}>
            <div className="font-mono text-[11px] uppercase tracking-wide text-ink/70">
              {gateLabels[gate] ?? gate} ({gateReasons.length})
            </div>
            <ul className="font-mono text-[11px] space-y-0.5 mt-1">
              {gateReasons.map((r, i) => (
                <li key={i} className="text-ink/80 leading-snug">
                  <span className="text-ink/50">{r.code}:</span>{" "}
                  {r.detail}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5 pt-2">
        <button
          type="button"
          onClick={onTryAgain}
          className="border-2 border-ink bg-gold hover:bg-gold-glow px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-wider text-ink"
        >
          Try a different file
        </button>
        <button
          type="button"
          onClick={onToggleRaw}
          className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-2 py-0.5 font-mono text-[11px] uppercase tracking-wide"
        >
          {showRaw ? "Hide raw JSON" : "Show raw JSON"}
        </button>
      </div>

      {showRaw && rawText ? (
        <pre className="border border-ink/30 bg-bone p-2 font-mono text-[10px] overflow-x-auto max-h-56 whitespace-pre-wrap break-all">
          {rawText}
        </pre>
      ) : null}
    </div>
  );
}

// =================================================================
// Body — parse error
// =================================================================

function ParseErrorBody({
  errorMessage,
  rawText,
  showRaw,
  onToggleRaw,
  onTryAgain,
}: {
  errorMessage: string;
  rawText: string;
  showRaw: boolean;
  onToggleRaw: () => void;
  onTryAgain: () => void;
}) {
  return (
    <div className="border-2 border-ink/40 bg-bone p-3 space-y-2">
      <div className="label-eyebrow text-[10px] text-ink/80">
        ⚠ That doesn't look like valid JSON
      </div>
      <div className="font-mono text-[11px] text-ink/80">
        <span className="text-ink/50">error:</span> {errorMessage}
      </div>

      <div className="flex flex-wrap gap-1.5 pt-2">
        <button
          type="button"
          onClick={onTryAgain}
          className="border-2 border-ink bg-gold hover:bg-gold-glow px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-wider text-ink"
        >
          Try a different file
        </button>
        {rawText ? (
          <button
            type="button"
            onClick={onToggleRaw}
            className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-2 py-0.5 font-mono text-[11px] uppercase tracking-wide"
          >
            {showRaw ? "Hide raw text" : "Show raw text"}
          </button>
        ) : null}
      </div>

      {showRaw && rawText ? (
        <pre className="border border-ink/30 bg-bone p-2 font-mono text-[10px] overflow-x-auto max-h-56 whitespace-pre-wrap break-all">
          {rawText}
        </pre>
      ) : null}
    </div>
  );
}

// =================================================================
// Body — id collision
// =================================================================

function CollisionBody({
  animation,
  existingLabel,
  onOverwrite,
  onCancel,
}: {
  animation: AiCssAnimationV1;
  existingLabel: string;
  onOverwrite: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="border-2 border-ink/40 bg-bone p-4 space-y-3">
      <div className="label-eyebrow">ID collision</div>
      <p className="font-editorial italic text-ink/80 text-sm leading-relaxed">
        An animation with id <code className="font-mono">{animation.id}</code>{" "}
        already exists in your library — labelled "{existingLabel}".
        Importing the incoming "{animation.label}" would replace it.
      </p>
      <div className="flex flex-wrap gap-2 justify-end pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="text-sm font-mono uppercase tracking-widest text-ink/60 hover:text-ink underline underline-offset-4"
        >
          Cancel import
        </button>
        <Button variant="ink" onClick={onOverwrite}>
          Replace existing
        </Button>
      </div>
    </div>
  );
}
