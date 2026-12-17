// apps/web/src/components/ui/CaptionGeneratePanel.tsx
//
// v0.35.0 — Caption + Hashtag Generator panel.
//
// Rendered inside AssembleStep's export-controls section, right after
// the MP4 / WebM download buttons. Reads `piece` from props; holds the
// generated caption + hashtags in local component state (NOT in the
// piece — ephemeral, regenerates on every visit per v0.35.0 scope).
//
// State machine — one tagged union, no boolean soup:
//
//   idle        → entry point. Generate / Paste / Copy-prompt buttons.
//   generating  → spinner while runPrompt round-trips.
//   ready       → caption + hashtag editor + preview + Copy button.
//   paste       → textarea for pasting JSON from an external AI tool.
//   error       → message + Try Again. Covers parse_error AND
//                 provider_error from the handler (collapsed because
//                 the user remediation is the same either way: retry).
//
// Why no transcript = early-out: buildCaptionPrompt can run without a
// transcript, but the AI output will be a generic caption derived
// from title alone. The spec calls this out explicitly — render an
// "Add a transcript first" placeholder so the user goes back to
// Step 07 instead of generating a bad caption.

import { useReducer, useCallback, useRef, useState } from "react";
import type { ContentPiece } from "@reelchain/shared";
import {
  generateCaption,
  ingestPastedCaption,
  formatClipboardPayload,
  normalizeHashtag,
  type CaptionOutcome,
} from "../../lib/captionGeneration/handler.ts";
import { buildCaptionPrompt } from "../../lib/captionGeneration/buildPrompt.ts";

// ─────────────────────────────────────────────────────────────────
// State machine
// ─────────────────────────────────────────────────────────────────

type PanelState =
  | { kind: "idle" }
  | { kind: "generating" }
  | { kind: "ready"; caption: string; hashtags: string[] }
  | { kind: "paste"; jsonText: string }
  | { kind: "error"; message: string };

type PanelAction =
  | { type: "begin_generate" }
  | { type: "outcome"; outcome: CaptionOutcome }
  | { type: "open_paste" }
  | { type: "set_paste_text"; value: string }
  | { type: "submit_paste" }
  | { type: "cancel_paste" }
  | { type: "edit_caption"; value: string }
  | { type: "remove_hashtag"; tag: string }
  | { type: "add_hashtag"; tag: string }
  | { type: "try_again" };

function reducer(state: PanelState, action: PanelAction): PanelState {
  switch (action.type) {
    case "begin_generate":
      return { kind: "generating" };

    case "outcome": {
      const o = action.outcome;
      if (o.kind === "success") {
        return { kind: "ready", caption: o.caption, hashtags: o.hashtags };
      }
      if (o.kind === "parse_error") {
        // Surface the AI error verbatim — these are usually short
        // and informative ("Missing or empty caption field", JSON
        // parse messages from V8). The raw text is dropped here on
        // purpose; if the user needs it they regenerate.
        return { kind: "error", message: `Couldn't parse the AI response: ${o.error}` };
      }
      return { kind: "error", message: o.error };
    }

    case "open_paste":
      return { kind: "paste", jsonText: "" };

    case "set_paste_text":
      if (state.kind === "paste") {
        return { ...state, jsonText: action.value };
      }
      return state;

    case "submit_paste":
      // The actual ingest happens in the handler; this action is
      // just a transition marker. The async handler dispatches
      // "outcome" once ingestPastedCaption returns.
      return { kind: "generating" };

    case "cancel_paste":
      return { kind: "idle" };

    case "edit_caption":
      if (state.kind === "ready") {
        return { ...state, caption: action.value };
      }
      return state;

    case "remove_hashtag":
      if (state.kind === "ready") {
        return {
          ...state,
          hashtags: state.hashtags.filter((t) => t !== action.tag),
        };
      }
      return state;

    case "add_hashtag":
      if (state.kind === "ready") {
        if (state.hashtags.includes(action.tag)) return state;
        if (state.hashtags.length >= 5) return state;
        return { ...state, hashtags: [...state.hashtags, action.tag] };
      }
      return state;

    case "try_again":
      return { kind: "idle" };
  }
}

// ─────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────

export interface CaptionGeneratePanelProps {
  piece: ContentPiece;
}

export function CaptionGeneratePanel({ piece }: CaptionGeneratePanelProps) {
  const [state, dispatch] = useReducer(reducer, { kind: "idle" });
  const [copiedFlash, setCopiedFlash] = useState<null | "prompt" | "payload">(
    null,
  );
  const copiedTimerRef = useRef<number | null>(null);
  const [newHashtagInput, setNewHashtagInput] = useState("");
  const [addError, setAddError] = useState<string | null>(null);

  // Transcript presence gates the whole panel. Generated captions
  // are vastly better when the AI sees the actual words; without a
  // transcript the result is generic title-paraphrase. Better to
  // send the user back to Step 07 than to silently produce a worse
  // caption.
  const hasTranscript =
    !!piece.masterFootage?.transcript?.segments &&
    piece.masterFootage.transcript.segments.length > 0;

  const runGenerate = useCallback(async () => {
    dispatch({ type: "begin_generate" });
    const outcome = await generateCaption({ piece });
    dispatch({ type: "outcome", outcome });
  }, [piece]);

  const runIngestFromPaste = useCallback((jsonText: string) => {
    dispatch({ type: "submit_paste" });
    const outcome = ingestPastedCaption({ jsonText });
    dispatch({ type: "outcome", outcome });
  }, []);

  const flashCopied = useCallback((which: "prompt" | "payload") => {
    setCopiedFlash(which);
    if (copiedTimerRef.current != null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedFlash(null);
      copiedTimerRef.current = null;
    }, 1500);
  }, []);

  const copyPrompt = useCallback(async () => {
    try {
      const text = buildCaptionPrompt({ piece });
      await navigator.clipboard.writeText(text);
      flashCopied("prompt");
    } catch {
      // Clipboard writes can fail in non-secure contexts or when
      // the tab lacks focus. Silent failure matches A4's copyPrompt
      // — the user knows nothing was copied because they didn't see
      // the flash; they can try again.
    }
  }, [piece, flashCopied]);

  const copyPayload = useCallback(async () => {
    if (state.kind !== "ready") return;
    try {
      const text = formatClipboardPayload(state.caption, state.hashtags);
      await navigator.clipboard.writeText(text);
      flashCopied("payload");
    } catch {
      // Same rationale as copyPrompt.
    }
  }, [state, flashCopied]);

  const handleAddHashtag = useCallback(() => {
    const cleaned = normalizeHashtag(newHashtagInput);
    if (!cleaned) {
      setAddError("Only lowercase letters, digits, underscore. 1-40 chars.");
      return;
    }
    if (state.kind !== "ready") return;
    if (state.hashtags.includes(cleaned)) {
      setAddError(`Already in the list.`);
      return;
    }
    if (state.hashtags.length >= 5) {
      setAddError("Hashtag limit (5) reached — Instagram caps at 5 per post.");
      return;
    }
    dispatch({ type: "add_hashtag", tag: cleaned });
    setNewHashtagInput("");
    setAddError(null);
  }, [newHashtagInput, state]);

  // ── Render ──────────────────────────────────────────────────────

  if (!hasTranscript) {
    return (
      <div className="border-2 border-ink/10 bg-ink/[0.02] p-3 font-mono text-xs text-ink/70">
        Caption generator needs a transcript. Add one in{" "}
        <span className="font-display uppercase tracking-wider text-ink">
          Step 07
        </span>{" "}
        first.
      </div>
    );
  }

  return (
    <div
      className="border-2 border-ink/10 bg-bone p-3 space-y-3"
      data-testid="caption-generate-panel"
    >
      <div className="flex items-baseline justify-between gap-3">
        <div className="label-eyebrow text-[10px]">Caption &amp; hashtags</div>
        {copiedFlash === "prompt" ? (
          <span className="font-mono text-[10px] uppercase tracking-widest text-gold-deep">
            ✓ Prompt copied
          </span>
        ) : null}
      </div>

      {state.kind === "idle" ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void runGenerate()}
            className="border-2 border-ink bg-gold text-ink hover:bg-gold-glow px-3 py-1 font-mono text-[11px] uppercase tracking-wider"
          >
            ✨ Generate ▸
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: "open_paste" })}
            className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-3 py-1 font-mono text-[11px] uppercase tracking-wider"
          >
            Paste my own ▸
          </button>
          <button
            type="button"
            onClick={() => void copyPrompt()}
            className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-3 py-1 font-mono text-[11px] uppercase tracking-wider"
          >
            Copy prompt ▸
          </button>
        </div>
      ) : null}

      {state.kind === "generating" ? (
        <div className="font-mono text-xs text-ink/70">⏳ Generating…</div>
      ) : null}

      {state.kind === "paste" ? (
        <PastePanel
          jsonText={state.jsonText}
          onChange={(v) => dispatch({ type: "set_paste_text", value: v })}
          onSubmit={() => runIngestFromPaste(state.jsonText)}
          onCancel={() => dispatch({ type: "cancel_paste" })}
        />
      ) : null}

      {state.kind === "ready" ? (
        <ReadyPanel
          caption={state.caption}
          hashtags={state.hashtags}
          onEditCaption={(v) => dispatch({ type: "edit_caption", value: v })}
          onRemoveHashtag={(t) =>
            dispatch({ type: "remove_hashtag", tag: t })
          }
          newHashtagInput={newHashtagInput}
          onNewHashtagInputChange={(v) => {
            setNewHashtagInput(v);
            if (addError) setAddError(null);
          }}
          onAddHashtag={handleAddHashtag}
          addError={addError}
          onRegenerate={() => void runGenerate()}
          onCopy={() => void copyPayload()}
          copiedFlash={copiedFlash === "payload"}
        />
      ) : null}

      {state.kind === "error" ? (
        <div className="space-y-2">
          <div className="px-2 py-1.5 bg-alert/10 border-2 border-alert/40 font-mono text-[11px] text-alert">
            {state.message}
          </div>
          <button
            type="button"
            onClick={() => dispatch({ type: "try_again" })}
            className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-3 py-1 font-mono text-[11px] uppercase tracking-wider"
          >
            Try again ▸
          </button>
        </div>
      ) : null}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────

function PastePanel({
  jsonText,
  onChange,
  onSubmit,
  onCancel,
}: {
  jsonText: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="border-2 border-ink/30 bg-bone/50 p-2 space-y-1.5">
      <div className="font-mono text-[10px] text-ink/70">
        Paste JSON from your AI tool. Expected shape:
      </div>
      <code className="block font-mono text-[10px] text-ink/60 px-2 py-1 bg-ink/[0.03] border border-ink/10">
        {`{ "caption": "...", "hashtags": ["..."] }`}
      </code>
      <textarea
        rows={5}
        placeholder='{"caption": "...", "hashtags": ["..."]}'
        value={jsonText}
        onChange={(e) => onChange(e.target.value)}
        className="w-full border border-ink/40 bg-bone p-1.5 font-mono text-[11px] resize-y"
      />
      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={onCancel}
          className="border-2 border-ink/60 bg-bone hover:bg-ink/5 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onSubmit}
          disabled={!jsonText.trim()}
          className={[
            "border-2 border-ink px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider",
            jsonText.trim()
              ? "bg-gold text-ink hover:bg-gold-glow"
              : "bg-bone/60 text-ink/40 cursor-not-allowed",
          ].join(" ")}
        >
          Use this ▸
        </button>
      </div>
    </div>
  );
}

function ReadyPanel({
  caption,
  hashtags,
  onEditCaption,
  onRemoveHashtag,
  newHashtagInput,
  onNewHashtagInputChange,
  onAddHashtag,
  addError,
  onRegenerate,
  onCopy,
  copiedFlash,
}: {
  caption: string;
  hashtags: string[];
  onEditCaption: (v: string) => void;
  onRemoveHashtag: (t: string) => void;
  newHashtagInput: string;
  onNewHashtagInputChange: (v: string) => void;
  onAddHashtag: () => void;
  addError: string | null;
  onRegenerate: () => void;
  onCopy: () => void;
  copiedFlash: boolean;
}) {
  // Char count colouring: red at the Instagram hard cap (2200), neutral
  // below. The 80-160 generation target isn't enforced as a colour —
  // users routinely expand captions during edit and the AI is the only
  // one held to 80-160.
  const captionLen = caption.length;
  const captionOverLimit = captionLen > 2200;
  const preview = formatClipboardPayload(caption, hashtags);

  return (
    <div className="space-y-3">
      {/* Caption editor */}
      <div className="space-y-1">
        <div className="flex items-baseline justify-between">
          <label className="font-mono text-[10px] uppercase tracking-widest text-ink/70">
            Caption
          </label>
          <span
            className={[
              "font-mono text-[10px] tabular-nums",
              captionOverLimit ? "text-alert" : "text-ink/60",
            ].join(" ")}
          >
            {captionLen} / 2200 chars
          </span>
        </div>
        <textarea
          rows={3}
          value={caption}
          onChange={(e) => onEditCaption(e.target.value)}
          className="w-full border border-ink/40 bg-bone p-1.5 font-mono text-[11px] resize-y"
        />
      </div>

      {/* Hashtag chips */}
      <div className="space-y-1">
        <div className="flex items-baseline justify-between">
          <label className="font-mono text-[10px] uppercase tracking-widest text-ink/70">
            Hashtags
          </label>
          <span className="font-mono text-[10px] tabular-nums text-ink/60">
            {hashtags.length} / 5
          </span>
        </div>
        <div className="flex flex-wrap gap-1">
          {hashtags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 border border-ink/40 bg-bone px-1.5 py-0.5 font-mono text-[10px]"
            >
              #{tag}
              <button
                type="button"
                onClick={() => onRemoveHashtag(tag)}
                aria-label={`Remove #${tag}`}
                className="text-ink/50 hover:text-alert ml-0.5"
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <div className="flex gap-1.5 items-center">
          <input
            type="text"
            placeholder="+ add hashtag"
            value={newHashtagInput}
            onChange={(e) => onNewHashtagInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onAddHashtag();
              }
            }}
            className="flex-1 border border-ink/40 bg-bone px-1.5 py-0.5 font-mono text-[11px]"
          />
          <button
            type="button"
            onClick={onAddHashtag}
            className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider"
          >
            Add
          </button>
        </div>
        {addError ? (
          <div className="font-mono text-[10px] text-alert">{addError}</div>
        ) : null}
      </div>

      {/* Preview — readonly, live-updating, single source of clipboard truth */}
      <div className="space-y-1">
        <div className="font-mono text-[10px] uppercase tracking-widest text-ink/70">
          Preview (what gets copied)
        </div>
        <pre className="bg-ink/[0.03] border-2 border-ink/10 p-2 font-mono text-[10px] leading-relaxed whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
          {preview || "(empty)"}
        </pre>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-2 items-center">
        <button
          type="button"
          onClick={onRegenerate}
          className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-3 py-1 font-mono text-[11px] uppercase tracking-wider"
        >
          Regenerate ▸
        </button>
        <button
          type="button"
          onClick={onCopy}
          disabled={!preview}
          className={[
            "border-2 border-ink px-3 py-1 font-mono text-[11px] uppercase tracking-wider",
            preview
              ? "bg-gold text-ink hover:bg-gold-glow"
              : "bg-bone/60 text-ink/40 cursor-not-allowed",
          ].join(" ")}
        >
          {copiedFlash ? "✓ Copied" : "📋 Copy to clipboard"}
        </button>
      </div>
    </div>
  );
}
