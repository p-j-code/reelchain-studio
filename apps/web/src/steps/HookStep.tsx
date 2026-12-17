// Step 04 — Hook composer.
//
// User picks one of the 12 lifted HOOK_TEMPLATES, fills the pattern,
// gets a live score (0-100) against the 5-criterion framework. Must hit
// HOOK_SCORE_THRESHOLD (70) to advance.
//
// computeHookScore expects a "scene-shaped" object:
//   { text, durationMs, captionTrack: { enabled, words: [{startMs}] }, hookScene: { templateId } }
// We synthesize that shape from our (simpler) HookState. The score
// function is the source of truth — we don't reimplement scoring here,
// just feed it the right shape.

import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  HOOK_TEMPLATES,
  computeHookScore,
  HOOK_SCORE_THRESHOLD,
} from "@reelchain/shared";
import { usePieceStore } from "../store/piece.ts";
import { Button } from "../components/ui/Button.tsx";
import { Card } from "../components/ui/Card.tsx";
import { PromptRunner } from "../components/ui/PromptRunner.tsx";

interface Template {
  id: string;
  label: string;
  pattern: string;
  examples: string[];
  visualHint?: string;
  durationMs?: number;
  captionRequired?: boolean;
  pillars?: string[];
  keywordHits?: string[];
}

interface HookScoreResult {
  score: number;
  ready: boolean;
  threshold: number;
  rawScore: number;
  breakdown: {
    captionOnFrame1: number;
    motionOrFace: number;
    durationOk: number;
    keywordHit: number;
    blacklistedOpener: number;
  };
  flags: {
    captionOnFrame1: boolean;
    motionOrFace: boolean;
    durationOk: boolean;
    keywordHit: boolean;
    blacklistedOpener: boolean;
  };
}

const TEMPLATES = HOOK_TEMPLATES as unknown as Template[];

export function HookStep() {
  const navigate = useNavigate();
  const piece = usePieceStore((s) => s.piece);
  const patchHook = usePieceStore((s) => s.patchHook);
  const [variants, setVariants] = useState<string[]>([]);
  const [showRunner, setShowRunner] = useState(false);

  const template =
    TEMPLATES.find((t) => t.id === piece.hook.templateId) ?? null;

  // Live score — recomputes whenever hook text or template changes.
  const scoreResult: HookScoreResult | null = useMemo(() => {
    if (!template || !piece.hook.text) {
      return null;
    }
    const fakeScene = {
      text: piece.hook.text,
      // Pretend the caption track is on with a word at frame 0. In Wave 2
      // when real captions exist this becomes the actual track.
      captionTrack: { enabled: true, words: [{ startMs: 0 }] },
      // Within the 1.2-1.8s sweet spot per spec.
      durationMs: template.durationMs ?? 1500,
      hookScene: { templateId: template.id },
    };
    return computeHookScore(fakeScene as any) as HookScoreResult;
  }, [template, piece.hook.text]);

  // Sync the score back into the store whenever it changes (so other
  // steps can read piece.hook.score without recomputing).
  useMemo(() => {
    if (scoreResult && scoreResult.score !== piece.hook.score) {
      patchHook({
        score: scoreResult.score,
        scoreReady: scoreResult.score >= HOOK_SCORE_THRESHOLD,
      });
    }
    // Intentionally only depends on scoreResult; patchHook is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scoreResult]);

  const ready = scoreResult ? scoreResult.score >= HOOK_SCORE_THRESHOLD : false;

  function applyVariants(text: string) {
    const lines = text
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 10 && !l.startsWith("#"))
      .map((l) => l.replace(/^[-*\d.)]+\s*/, "").replace(/^["'`]|["'`]$/g, ""))
      .slice(0, 5);
    setVariants(lines);
  }

  const angle = piece.ideation.angles.find(
    (a) => a.id === piece.ideation.selectedAngleId,
  );

  const variantPrompt = template
    ? buildHookVariantPrompt({
        templateLabel: template.label,
        pattern: template.pattern,
        examples: template.examples,
        topic: piece.research.topic,
        angle: angle?.angle ?? "",
      })
    : "";

  return (
    <div className="animate-fade-in-up space-y-8">
      <header>
        <div className="label-eyebrow">Step 04</div>
        <h1 className="text-5xl mt-1">Score the hook.</h1>
        <p className="font-editorial italic text-ink/70 mt-3 max-w-2xl">
          Pick a template, write your hook, watch it score live. Score 70+ to
          advance — that's the cutoff between "stops the scroll" and "doesn't."
        </p>
      </header>

      {/* Template picker */}
      <Card eyebrow="Pick a template (12 from spec)">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[420px] overflow-y-auto pr-2">
          {TEMPLATES.map((t) => {
            const active = piece.hook.templateId === t.id;
            return (
              <button
                key={t.id}
                onClick={() =>
                  patchHook({ templateId: t.id, text: piece.hook.text })
                }
                className={[
                  "border-2 border-ink p-3 text-left transition-all duration-200 ease-slam",
                  active
                    ? "bg-gold text-ink shadow-hard-sm"
                    : "bg-bone text-ink hover:bg-gold-glow hover:-translate-x-0.5 hover:-translate-y-0.5",
                ].join(" ")}
              >
                <div className="font-display uppercase tracking-wide text-base leading-tight">
                  {t.label}
                </div>
                <div className="font-mono text-[11px] opacity-70 mt-1 leading-snug">
                  {t.pattern}
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Composer */}
      {template ? (
        <Card eyebrow="Your hook">
          <div className="space-y-3">
            <textarea
              value={piece.hook.text}
              onChange={(e) => patchHook({ text: e.target.value })}
              rows={3}
              placeholder={template.examples[0] ?? "Write your hook here…"}
              className="w-full font-display uppercase tracking-wide text-2xl leading-tight p-4 border-2 border-ink bg-bone focus:outline-none focus:bg-gold-glow/30 transition-colors"
            />
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="font-mono text-xs text-ink/60">
                Examples:{" "}
                <span className="italic">
                  {template.examples.slice(0, 1).join(" · ")}
                </span>
              </div>
              <Button
                variant="bone"
                onClick={() => setShowRunner((v) => !v)}
              >
                {showRunner ? "Close variant generator" : "★ Need help? Generate 5 variants"}
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {/* AI variant generator (auto OR copy/paste) */}
      {template && showRunner ? (
        <PromptRunner
          prompt={variantPrompt}
          onResult={applyVariants}
          label="Generate 5 variants"
          parseHint="Expects 5 lines, each one hook variant. Numbered or bulleted both fine."
        />
      ) : null}

      {/* AI variants */}
      {variants.length > 0 ? (
        <Card eyebrow="AI variants — click to use">
          <ul className="space-y-2">
            {variants.map((v, i) => (
              <li key={i}>
                <button
                  onClick={() => patchHook({ text: v })}
                  className="w-full text-left border-2 border-ink p-3 bg-bone hover:bg-gold-glow transition-all duration-200 ease-slam hover:-translate-x-0.5 hover:-translate-y-0.5"
                >
                  <span className="font-mono text-xs text-ink/40 mr-2">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="font-sans">{v}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {/* Score panel */}
      {scoreResult ? (
        <Card eyebrow="Live score">
          <div className="flex items-baseline gap-6 mb-4">
            <div className="font-display text-7xl leading-none">
              {scoreResult.score}
              <span className="text-2xl text-ink/40">/100</span>
            </div>
            <div
              className={[
                "border-2 border-ink px-3 py-1 font-display uppercase tracking-wider text-sm",
                ready ? "bg-gold text-ink" : "bg-alert/20 text-ink",
              ].join(" ")}
            >
              {ready ? "✓ ready" : `need ${HOOK_SCORE_THRESHOLD - scoreResult.score} more`}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {[
              ["Caption on frame 1", scoreResult.flags.captionOnFrame1, scoreResult.breakdown.captionOnFrame1],
              ["Duration sweet spot (1.2-1.8s)", scoreResult.flags.durationOk, scoreResult.breakdown.durationOk],
              ["Motion / face hint", scoreResult.flags.motionOrFace, scoreResult.breakdown.motionOrFace],
              ["Keyword hit", scoreResult.flags.keywordHit, scoreResult.breakdown.keywordHit],
              ["Blacklist clean", !scoreResult.flags.blacklistedOpener, scoreResult.breakdown.blacklistedOpener],
            ].map(([label, ok, pts]) => (
              <div
                key={String(label)}
                className={[
                  "flex items-center justify-between border-2 border-ink px-3 py-2",
                  ok ? "bg-gold-glow/40" : "bg-bone",
                ].join(" ")}
              >
                <span className="font-mono text-xs">{String(label)}</span>
                <span className="font-display text-sm">
                  {ok ? "✓" : "✗"}{" "}
                  <span className="text-ink/50">
                    {pts && Number(pts) !== 0 ? `${Number(pts) > 0 ? "+" : ""}${pts}` : ""}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <div className="flex justify-end pt-4 border-t-2 border-ink/10">
        <Button
          variant="gold"
          disabled={!ready}
          onClick={() => navigate(`/piece/${piece.id}/script`)}
        >
          Draft the script →
        </Button>
      </div>
    </div>
  );
}

// Local prompt builder for hook variants. Uses topic + angle + template
// pattern + examples to ground the AI in voice. Pillars-aware would be
// nicer (route through getIdeationPromptByPillar) but the per-template
// pattern is stronger signal than per-pillar tone for hooks specifically.
function buildHookVariantPrompt(args: {
  templateLabel: string;
  pattern: string;
  examples: string[];
  topic: string;
  angle: string;
}): string {
  return `You are a viral hook writer for Indian short-form video creators (Instagram Reels, YouTube Shorts).

TEMPLATE: ${args.templateLabel}
PATTERN: ${args.pattern}

EXAMPLES OF THIS PATTERN:
${args.examples.map((e) => `- ${e}`).join("\n")}

TOPIC: ${args.topic}
ANGLE: ${args.angle}

Write 5 distinct hooks for this topic + angle, each following the template pattern.

Rules:
- Hinglish OK (Hindi + English mix is the default voice)
- Each under 15 words
- Each must include a number, %, or specific noun (concrete > abstract)
- Avoid generic openers like "Today I'll show you" or "Have you ever"
- Output one hook per line. No numbering, no markdown, no preamble.`;
}
