// Step 05 — Script.
//
// 3-column editor: voice (what you say) | visual (what's on screen) |
// duration (seconds). AI drafts the first version from hook + brief +
// angle context, then the user edits inline.
//
// Total duration auto-sums in real time. The store also caches it on
// piece.script.totalDurationSec so other steps can read without recomputing.
//
// The lifted parseScriptTable() handles markdown table responses with
// time|visual|audio columns. We normalize "audio" → "voice" and "time"
// → durationSec.

import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { parseScriptFlexible, generateSceneId } from "@reelchain/shared";
import type { ScriptLine } from "@reelchain/shared";
import { usePieceStore } from "../store/piece.ts";
import { Button } from "../components/ui/Button.tsx";
import { Card } from "../components/ui/Card.tsx";
import { PromptRunner } from "../components/ui/PromptRunner.tsx";

// Local UI state for the parse-result feedback. Three states:
//   ok        — clean parse, lines applied
//   warn      — parsed via fallback (numbered list / bullets) — show
//                 a yellow notice but accept the lines
//   warn-row  — parsed cleanly but some rows were dropped during
//                 validation (CSV markers, empty cells, etc)
//   error     — could not parse at all; lines NOT applied. The user
//                 has to re-draft. We do NOT silently fall back to
//                 sentence-split — that's what produced the v0.6 bug.
type ParseFeedback =
  | { kind: "ok" }
  | { kind: "warn"; method: "fallback"; count: number }
  | { kind: "warn-row"; errors: string[]; count: number }
  | { kind: "error"; errors: string[]; raw: string };

export function ScriptStep() {
  const navigate = useNavigate();
  const piece = usePieceStore((s) => s.piece);
  const setScriptLines = usePieceStore((s) => s.setScriptLines);
  const [showRunner, setShowRunner] = useState(false);
  const [feedback, setFeedback] = useState<ParseFeedback | null>(null);
  const [showExample, setShowExample] = useState(false);

  const total = useMemo(
    () => piece.script.lines.reduce((acc, l) => acc + (l.durationSec ?? 0), 0),
    [piece.script.lines],
  );
  const overBy = total - piece.brief.targetDurationSec;

  const angle = piece.ideation.angles.find(
    (a) => a.id === piece.ideation.selectedAngleId,
  );

  const scriptPrompt = piece.hook.text && piece.brief.targetDurationSec
    ? buildScriptPrompt({
        hook: piece.hook.text,
        topic: piece.research.topic,
        angle: angle?.angle ?? "",
        durationSec: piece.brief.targetDurationSec,
        platform: piece.brief.primaryPlatform,
        audienceNote: piece.brief.audienceNote,
        toneNote: piece.brief.toneNote,
      })
    : "";

  function applyResult(text: string) {
    // v0.6.1: structured parse with explicit error surfacing. Removed
    // the silent sentence-split fallback that produced garbage like
    // {voice: '2,"Talking head, pointing"...'} when the AI returned
    // CSV instead of a pipe table.
    const result = parseScriptFlexible(text);

    if (result.method === "none" || result.lines.length === 0) {
      setFeedback({ kind: "error", errors: result.errors, raw: text });
      // Do NOT mutate piece.script.lines on error — keep what was there.
      return;
    }

    const lines: ScriptLine[] = result.lines.map((r, i) => ({
      id: generateSceneId() ?? `line-${i}`,
      voice: r.voice,
      visual: r.visual || "Talking head",
      durationSec: r.durationSec,
    }));

    setScriptLines(lines);
    setShowRunner(false);

    if (result.method === "fallback") {
      setFeedback({ kind: "warn", method: "fallback", count: lines.length });
    } else if (result.errors.length > 0) {
      setFeedback({
        kind: "warn-row",
        errors: result.errors,
        count: lines.length,
      });
    } else {
      setFeedback({ kind: "ok" });
    }
  }

  function patchLine(id: string, patch: Partial<ScriptLine>) {
    setScriptLines(
      piece.script.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    );
  }

  function addLine() {
    setScriptLines([
      ...piece.script.lines,
      {
        id: generateSceneId() ?? `line-${Date.now()}`,
        voice: "",
        visual: "Talking head",
        durationSec: 3,
      },
    ]);
  }

  function removeLine(id: string) {
    setScriptLines(piece.script.lines.filter((l) => l.id !== id));
  }

  const ready = piece.script.lines.length > 0 && total > 0;

  return (
    <div className="animate-fade-in-up space-y-8">
      <header>
        <div className="label-eyebrow">Step 05</div>
        <h1 className="text-5xl mt-1">Draft the script.</h1>
        <p className="font-editorial italic text-ink/70 mt-3 max-w-2xl">
          Three columns: what you say, what's on screen, how many seconds.
          AI drafts a first pass — you edit inline. Total auto-sums; aim within
          ±5s of your target.
        </p>
      </header>

      {/* Hook reminder + AI generate */}
      <Card eyebrow="Working from this hook">
        <div className="font-display uppercase tracking-wide text-xl mb-3">
          {piece.hook.text || "(no hook set — go back to step 04)"}
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t-2 border-ink/10">
          <div className="font-mono text-xs text-ink/60">
            target {piece.brief.targetDurationSec}s ·{" "}
            {piece.brief.primaryPlatform} · pillar {piece.brief.pillarId || "—"}
          </div>
          <Button
            variant="bone"
            onClick={() => setShowRunner((v) => !v)}
            disabled={!scriptPrompt}
          >
            {showRunner
              ? "Close script generator"
              : piece.script.lines.length > 0
                ? "★ Re-draft script"
                : "★ Draft script with AI"}
          </Button>
        </div>
      </Card>

      {/* Dual-mode AI runner */}
      {showRunner && scriptPrompt ? (
        <PromptRunner
          prompt={scriptPrompt}
          onResult={applyResult}
          label={piece.script.lines.length > 0 ? "Re-draft" : "Draft script"}
          parseHint="Expects a markdown table with columns: Time | Visual | Voiceover. CSV with the same columns also works."
        />
      ) : null}

      {/* Parse feedback (v0.6.1) — surface errors instead of silently
          producing garbage. The error case keeps the AI's raw text
          visible so the user can copy-edit it manually if they want. */}
      {feedback ? (
        <FeedbackPanel
          feedback={feedback}
          onDismiss={() => setFeedback(null)}
          onShowExample={() => setShowExample(true)}
        />
      ) : null}

      {/* Format example — collapsible reference for what the parser
          accepts. Expands automatically when an error happens. */}
      {showExample || feedback?.kind === "error" ? (
        <ExamplePanel onClose={() => setShowExample(false)} />
      ) : null}

      {/* Lines table */}
      {piece.script.lines.length > 0 ? (
        <div className="space-y-3">
          <div className="grid grid-cols-[40px_1fr_1fr_70px_40px] gap-2 px-3 label-eyebrow">
            <div>#</div>
            <div>Voice (what you say)</div>
            <div>Visual (on screen)</div>
            <div className="text-right">Sec</div>
            <div></div>
          </div>
          {piece.script.lines.map((line, i) => (
            <div
              key={line.id}
              className="grid grid-cols-[40px_1fr_1fr_70px_40px] gap-2 items-start border-2 border-ink p-3 bg-bone shadow-hard-sm"
            >
              <div className="font-display text-2xl text-ink/40 pt-1">
                {String(i + 1).padStart(2, "0")}
              </div>
              <textarea
                value={line.voice}
                onChange={(e) => patchLine(line.id, { voice: e.target.value })}
                rows={2}
                className="font-sans text-sm p-2 border border-ink/20 bg-bone focus:outline-none focus:border-ink resize-none"
              />
              <textarea
                value={line.visual}
                onChange={(e) => patchLine(line.id, { visual: e.target.value })}
                rows={2}
                className="font-mono text-xs p-2 border border-ink/20 bg-bone focus:outline-none focus:border-ink resize-none italic"
              />
              <input
                type="number"
                min="1"
                max="30"
                value={line.durationSec}
                onChange={(e) =>
                  patchLine(line.id, {
                    durationSec: Math.max(1, parseInt(e.target.value) || 1),
                  })
                }
                className="font-mono text-base text-right p-2 border border-ink/20 bg-bone focus:outline-none focus:border-ink"
              />
              <button
                onClick={() => removeLine(line.id)}
                className="font-display text-xl text-ink/40 hover:text-alert hover:bg-alert/10 transition-colors"
                aria-label="Remove line"
              >
                ×
              </button>
            </div>
          ))}

          <div className="flex justify-between items-center pt-4">
            <Button variant="bone" onClick={addLine}>
              + Add line
            </Button>
            <div
              className={[
                "border-2 border-ink px-4 py-2",
                Math.abs(overBy) <= 5 ? "bg-gold-glow/40" : "bg-alert/20",
              ].join(" ")}
            >
              <span className="font-mono text-xs uppercase tracking-wider opacity-70">
                Total ·{" "}
              </span>
              <span className="font-display text-xl">
                {total}s
              </span>
              <span className="font-mono text-xs ml-2 opacity-70">
                ({overBy === 0 ? "on target" : overBy > 0 ? `+${overBy}s over` : `${overBy}s under`})
              </span>
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex justify-end pt-4 border-t-2 border-ink/10">
        <Button
          variant="gold"
          disabled={!ready}
          onClick={() => navigate(`/piece/${piece.id}/storyboard`)}
        >
          Segment into scenes →
        </Button>
      </div>
    </div>
  );
}

function parseDuration(raw: string): number {
  // Handle "3", "3s", "3-5s", "0:03", "00:03"
  const s = String(raw).trim();
  if (/^\d+:\d+$/.test(s)) {
    const [m, sec] = s.split(":").map(Number);
    return m * 60 + sec;
  }
  const m = s.match(/(\d+)\s*-\s*(\d+)/);
  if (m) return Math.round((parseInt(m[1]) + parseInt(m[2])) / 2);
  const n = parseInt(s);
  return isNaN(n) || n < 1 ? 3 : n;
}

// ─────────────────────────────────────────────────────────────────
// Parse-feedback UI (v0.6.1)
// ─────────────────────────────────────────────────────────────────

function FeedbackPanel({
  feedback,
  onDismiss,
  onShowExample,
}: {
  feedback: ParseFeedback;
  onDismiss: () => void;
  onShowExample: () => void;
}) {
  if (feedback.kind === "ok") {
    return (
      <div className="border-2 border-ink bg-bone shadow-hard-sm px-4 py-3 flex items-start justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <span className="bg-ink text-bone px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest border-2 border-ink whitespace-nowrap">
            ✓ parsed
          </span>
          <span className="font-editorial italic text-ink/80 text-sm">
            Script lines applied. Edit inline to taste.
          </span>
        </div>
        <button
          onClick={onDismiss}
          className="font-mono text-xs text-ink/40 hover:text-ink"
          aria-label="Dismiss"
        >
          ×
        </button>
      </div>
    );
  }

  if (feedback.kind === "warn") {
    return (
      <div className="border-2 border-gold-deep bg-gold-glow/30 px-4 py-3 flex items-start justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-3">
            <span className="bg-gold-deep text-bone px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest border-2 border-ink whitespace-nowrap">
              ⚠ fallback
            </span>
            <span className="font-display uppercase text-sm">
              {feedback.count} lines via fallback parse
            </span>
          </div>
          <p className="font-editorial italic text-sm text-ink/80 mt-1">
            The AI didn't return a table — we picked up {feedback.count}{" "}
            numbered/bulleted lines instead. Durations defaulted to 4s
            each; please review and adjust below.{" "}
            <button
              onClick={onShowExample}
              className="text-gold-deep underline underline-offset-2 hover:text-ink"
            >
              See expected format →
            </button>
          </p>
        </div>
        <button
          onClick={onDismiss}
          className="font-mono text-xs text-ink/40 hover:text-ink shrink-0"
          aria-label="Dismiss"
        >
          ×
        </button>
      </div>
    );
  }

  if (feedback.kind === "warn-row") {
    return (
      <div className="border-2 border-gold-deep bg-gold-glow/30 px-4 py-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-baseline gap-3">
            <span className="bg-gold-deep text-bone px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest border-2 border-ink whitespace-nowrap">
              ⚠ {feedback.errors.length} dropped
            </span>
            <span className="font-display uppercase text-sm">
              {feedback.count} good lines, some rows dropped
            </span>
          </div>
          <p className="font-editorial italic text-sm text-ink/80 mt-1">
            We applied the {feedback.count} clean rows. The AI's response
            also had a few malformed rows we couldn't safely use:
          </p>
          <ul className="mt-2 space-y-0.5 font-mono text-[11px] text-ink/70">
            {feedback.errors.slice(0, 4).map((e, i) => (
              <li key={i}>· {e}</li>
            ))}
            {feedback.errors.length > 4 ? (
              <li>… and {feedback.errors.length - 4} more.</li>
            ) : null}
          </ul>
        </div>
        <button
          onClick={onDismiss}
          className="font-mono text-xs text-ink/40 hover:text-ink shrink-0"
          aria-label="Dismiss"
        >
          ×
        </button>
      </div>
    );
  }

  // kind === "error"
  return (
    <div className="border-2 border-alert bg-alert/10 px-4 py-3 space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <span className="bg-alert text-bone px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest border-2 border-alert whitespace-nowrap">
            ⚠ couldn't parse
          </span>
          <span className="font-display uppercase text-sm">
            AI's response wasn't a script table
          </span>
        </div>
        <button
          onClick={onDismiss}
          className="font-mono text-xs text-ink/40 hover:text-ink shrink-0"
          aria-label="Dismiss"
        >
          ×
        </button>
      </div>
      <p className="font-editorial italic text-sm text-ink/80">
        We didn't apply anything to your script — your existing lines
        (if any) are untouched. Try one of these:
      </p>
      <ul className="font-sans text-sm text-ink/80 ml-4 space-y-1">
        <li>· Run the AI again — sometimes a re-roll produces a cleaner table</li>
        <li>
          · Switch to manual mode in the runner above, and paste a cleaner
          response from a different chatbot
        </li>
        <li>
          · Add lines manually below using the{" "}
          <span className="font-mono">+ Add line</span> button
        </li>
      </ul>
      {feedback.errors.length > 0 ? (
        <details className="text-xs">
          <summary className="cursor-pointer font-mono text-ink/60 hover:text-ink">
            Parser details ({feedback.errors.length})
          </summary>
          <ul className="mt-2 ml-3 space-y-0.5 font-mono text-[11px] text-ink/70">
            {feedback.errors.map((e, i) => (
              <li key={i}>· {e}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function ExamplePanel({ onClose }: { onClose: () => void }) {
  return (
    <div className="border-2 border-ink bg-bone p-4 space-y-3">
      <div className="flex items-baseline justify-between">
        <div className="label-eyebrow">Expected format</div>
        <button
          onClick={onClose}
          className="font-mono text-xs text-ink/40 hover:text-ink"
        >
          close
        </button>
      </div>
      <p className="font-editorial italic text-sm text-ink/80">
        The parser accepts either a markdown pipe-table or a CSV with a{" "}
        <code className="font-mono bg-ink/5 px-1">Time / Visual / Voiceover</code>{" "}
        header. Both look like this:
      </p>
      <div>
        <div className="label-eyebrow text-[10px] mb-1">Markdown table</div>
        <pre className="font-mono text-[11px] bg-ink/5 border-2 border-ink/10 p-3 leading-relaxed overflow-x-auto whitespace-pre">
{`| Time | Visual              | Voiceover                          |
|------|---------------------|------------------------------------|
| 4    | Talking head        | Diamond shopping mein 2026 ke baad |
| 4    | Macro of price tag  | Yeh 3 rules dhyan se sun lo        |
| 5    | Document overlay    | HUID number must hai bill pe       |`}
        </pre>
      </div>
      <div>
        <div className="label-eyebrow text-[10px] mb-1">CSV (also works)</div>
        <pre className="font-mono text-[11px] bg-ink/5 border-2 border-ink/10 p-3 leading-relaxed overflow-x-auto whitespace-pre">
{`Time,Visual,Voiceover
4,Talking head,Diamond shopping mein 2026 ke baad
4,"Macro, with price tag","Yeh 3 rules, dhyan se sun lo"
5,Document overlay,HUID number must hai bill pe`}
        </pre>
      </div>
      <p className="font-editorial italic text-xs text-ink/60">
        Embedded commas inside cells must be quoted (RFC 4180 style).
        Hinglish text, ₹, ½ and other special chars work fine.
      </p>
    </div>
  );
}

function buildScriptPrompt(args: {
  hook: string;
  topic: string;
  angle: string;
  durationSec: number;
  platform: string;
  audienceNote: string;
  toneNote: string;
}): string {
  return `You are a short-form video scriptwriter for Indian creators (${args.platform}).

HOOK (first 1-2 seconds, already locked):
${args.hook}

TOPIC: ${args.topic}
ANGLE: ${args.angle}
TARGET DURATION: ${args.durationSec} seconds total
${args.audienceNote ? `AUDIENCE: ${args.audienceNote}` : ""}
${args.toneNote ? `TONE: ${args.toneNote}` : ""}

Write a complete script as a markdown table with EXACTLY these columns:
| Time | Visual | Voiceover |

Rules:
- First row's voiceover is the HOOK above (verbatim). 1-2 seconds.
- Each row is one beat. 4-8 rows total depending on duration.
- "Time" column is duration in seconds (just the number, e.g. 3)
- "Visual" describes what's on screen — be specific (talking head / macro shot of X / split with Y)
- "Voiceover" is what the creator says, Hinglish OK, conversational
- Total time across all rows must equal ${args.durationSec} seconds (±2s)
- Last beat is a CTA (save/follow/comment/etc)

Output the table only. No preamble, no explanation.`;
}
