// PromptRunner — the dual-mode AI execution primitive.
//
// Every step that talks to an LLM goes through this component. It has two
// modes:
//
//   AUTO mode (a provider key is configured)
//     - Single primary "Generate" button
//     - Calls runPrompt() under the hood, hands result to onResult()
//     - Manual fallback is hidden behind an "Or do it by hand" link in
//       case the API errors or the user wants a different model
//
//   MANUAL mode (no provider keys configured)
//     - Prompt shown in a copyable code block with quick-link buttons
//       to Claude.ai / ChatGPT / Gemini (all free tier)
//     - Textarea for the user to paste the AI's response
//     - "Apply" button runs onResult() on the pasted text
//     - Tiny "Configure a key for one-click runs" link to settings
//
// Both modes call the SAME onResult(text) callback, so the parent step
// doesn't care which path was taken. The parser runs on the result either
// way.
//
// This makes the entire app usable by anyone with a free ChatGPT/Claude/
// Gemini browser tab — no API keys, no developer chops, no credit card.

import { useState } from "react";
import { Link } from "react-router-dom";
import { copyToClipboard } from "@reelchain/shared";
import { runPrompt, listConfiguredProviders } from "../../lib/ai.ts";
import { Button } from "./Button.tsx";
import { Card } from "./Card.tsx";

interface Props {
  prompt: string;
  onResult: (text: string) => void;
  label?: string;
  generatingLabel?: string;
  /**
   * Optional one-line hint about what shape of response is expected.
   * Shown in manual mode below the paste area, e.g.:
   *   "Expects a JSON array of objects."
   *   "Expects a markdown table with Time | Visual | Voiceover columns."
   */
  parseHint?: string;
}

const QUICK_LINKS: { label: string; url: string; tone: string }[] = [
  { label: "Claude", url: "https://claude.ai/new", tone: "free, best quality" },
  { label: "ChatGPT", url: "https://chatgpt.com", tone: "free tier OK" },
  { label: "Gemini", url: "https://gemini.google.com/app", tone: "free, fast" },
];

export function PromptRunner({
  prompt,
  onResult,
  label = "Generate",
  generatingLabel = "Thinking…",
  parseHint,
}: Props) {
  const configured = listConfiguredProviders();
  const hasKey = configured.length > 0;

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const [copied, setCopied] = useState(false);
  const [showManual, setShowManual] = useState(!hasKey);

  async function runAuto() {
    setError(null);
    setRunning(true);
    try {
      const { text } = await runPrompt(prompt);
      onResult(text);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      // Auto-failed — open the manual fallback so the user has an out
      setShowManual(true);
    } finally {
      setRunning(false);
    }
  }

  function applyManual() {
    const cleaned = stripFences(pasted.trim());
    if (!cleaned) {
      setError("Paste the AI's response first.");
      return;
    }
    setError(null);
    onResult(cleaned);
    setPasted("");
  }

  async function copyPrompt() {
    const ok = await copyToClipboard(prompt);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } else {
      // Both modern API and execCommand fallback failed. Surface this so
      // the user can manually select-all + copy from the visible <pre>.
      setError(
        "Couldn't access the clipboard. Select the prompt text in the box above, then press ⌘C / Ctrl+C to copy.",
      );
    }
  }

  return (
    <div className="space-y-4">
      {/* AUTO MODE — primary path when a key is configured */}
      {hasKey ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="font-mono text-xs text-ink/60">
            → using {configured[0]} ({configured.length} provider
            {configured.length === 1 ? "" : "s"} ready)
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowManual((v) => !v)}
              className="font-mono text-[11px] uppercase tracking-widest text-ink/60 hover:text-ink underline-offset-2 hover:underline"
            >
              {showManual ? "Hide manual" : "Or do it by hand"}
            </button>
            <Button variant="gold" onClick={runAuto} disabled={running}>
              {running ? generatingLabel : `★ ${label}`}
            </Button>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="border-2 border-alert p-3 text-alert font-mono text-sm">
          {error}
        </div>
      ) : null}

      {/* MANUAL MODE — primary when no key, fallback when key exists */}
      {showManual || !hasKey ? (
        <Card eyebrow={hasKey ? "Manual fallback" : "Step 1 · copy this prompt"}>
          {!hasKey ? (
            <p className="font-editorial italic text-ink/70 text-sm mb-3">
              Don't want to set up an API key? Just copy this prompt into your
              favorite AI chatbot, then paste the answer back here. Works with
              the free tier of any of the services below.
            </p>
          ) : null}

          {/* The prompt itself */}
          <details open className="mb-4">
            <summary className="cursor-pointer label-eyebrow mb-2 list-none flex items-center justify-between">
              <span>The prompt</span>
              <span className="font-mono text-[10px] text-ink/40">
                {prompt.length} chars · click to fold
              </span>
            </summary>
            <pre
              onClick={(e) => {
                // Click-to-select-all so the user can ⌘C / Ctrl+C if both
                // automatic copy paths fail (rare, but happens in some
                // locked-down browser contexts).
                const range = document.createRange();
                range.selectNodeContents(e.currentTarget);
                const sel = window.getSelection();
                sel?.removeAllRanges();
                sel?.addRange(range);
              }}
              className="font-mono text-[11px] leading-relaxed bg-ink text-bone p-4 overflow-x-auto whitespace-pre-wrap max-h-[280px] overflow-y-auto border-2 border-ink cursor-pointer select-all"
              title="Click to select all"
            >
              {prompt}
            </pre>
          </details>

          {/* Copy + quick-links */}
          <div className="flex flex-wrap items-center gap-2 mb-5">
            <button
              onClick={copyPrompt}
              className="font-display uppercase tracking-wide text-sm border-2 border-ink bg-gold text-ink px-4 py-2 hover:bg-gold-glow transition-all duration-150 ease-slam shadow-hard-sm hover:-translate-x-0.5 hover:-translate-y-0.5"
            >
              {copied ? "✓ copied" : "⎘ Copy prompt"}
            </button>
            <span className="font-mono text-xs text-ink/40 mx-1">→ open in:</span>
            {QUICK_LINKS.map((q) => (
              <a
                key={q.label}
                href={q.url}
                target="_blank"
                rel="noreferrer"
                title={q.tone}
                className="font-mono text-xs uppercase tracking-widest border-2 border-ink px-3 py-1.5 bg-bone text-ink hover:bg-gold-glow transition-colors"
              >
                {q.label} ↗
              </a>
            ))}
          </div>

          {/* Paste box */}
          <div className="label-eyebrow mb-2">
            {hasKey ? "Paste answer here" : "Step 2 · paste the AI's answer here"}
          </div>
          <textarea
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            rows={6}
            placeholder="Paste the AI's response — markdown fences, prose around it, all OK. We'll clean it up before parsing."
            className="w-full font-mono text-xs leading-relaxed p-3 border-2 border-ink bg-bone focus:outline-none focus:bg-gold-glow/30 transition-colors"
          />
          {parseHint ? (
            <p className="font-editorial italic text-xs text-ink/60 mt-1">
              ↳ {parseHint}
            </p>
          ) : null}

          <div className="flex justify-between items-center mt-4">
            {!hasKey ? (
              <Link
                to="/settings/keys"
                className="font-mono text-[11px] uppercase tracking-widest text-ink/60 hover:text-gold-deep underline-offset-2 hover:underline"
              >
                Or configure a key for one-click runs →
              </Link>
            ) : (
              <span />
            )}
            <Button
              variant="gold"
              onClick={applyManual}
              disabled={!pasted.trim()}
            >
              ✓ Apply pasted answer
            </Button>
          </div>
        </Card>
      ) : null}
    </div>
  );
}

// Strip common AI wrapper noise so parsers don't have to handle it:
//   ```json ... ```
//   ```markdown ... ```
//   "Here's the JSON:" / "Sure! Here you go:" / etc.
// The parsers themselves are tolerant; this just gives them cleaner input.
function stripFences(text: string): string {
  let t = text.trim();
  // Remove leading conversational preamble before a code fence or JSON/table
  // (e.g., "Sure! Here's your script:\n\n| Time | ...")
  const fenceMatch = t.match(/^```[a-z]*\n?([\s\S]*?)\n?```\s*$/i);
  if (fenceMatch) return fenceMatch[1].trim();
  // Strip lines that look like "Here is the answer:" or similar prefixes.
  // Only strip if the line is short and ends with a colon.
  const lines = t.split("\n");
  while (lines.length > 1) {
    const first = lines[0].trim();
    if (first.length === 0 || (first.length < 80 && first.endsWith(":"))) {
      lines.shift();
    } else {
      break;
    }
  }
  return lines.join("\n").trim();
}
