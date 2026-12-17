// Step 02 — Ideation.
//
// User types a topic, hits PromptRunner. Either auto-runs via key or shows
// the manual copy/paste flow. Either way, we get back text → parseIdeas()
// → IdeaAngle[] → store.
//
// THIS IS THE WORKING REFERENCE STEP. The other AI-touching steps follow
// the same shape:
//   1. Read state from usePieceStore
//   2. Build a prompt (use shared/data/prompts.js where possible)
//   3. <PromptRunner prompt={...} onResult={(text) => parse + setStore} />
//   4. Render the parsed result
//
// PromptRunner handles the auto/manual split — steps don't care.
//
// v0.31.0p — Cookbook reel-template blueprint surface. Two affordances:
//   1. AI Recommendation banner — appears when
//      piece.recommendedReelTemplate is set (i.e. after the Stage-1
//      planner runs in AssembleStep and emits a known reel-template
//      name in its meta-JSON). Shows the recommended template, its
//      beat count, the cookbook role sequence, and an "Apply
//      Blueprint" button that seeds piece.storyboard.scenes from
//      REEL_TEMPLATE_BLUEPRINTS[name].
//   2. Manual blueprint apply — a collapsed <details> expander
//      exposing all 5 blueprints regardless of planner state. Lets
//      the user pick a cookbook structure upfront before authoring.
//
// Both paths go through usePieceStore.applyReelTemplateBlueprint,
// which wholesale-replaces scenes; the UI gates non-empty storyboards
// behind a window.confirm. The banner gates on the typed field, so
// pre-0p pieces (no recommendedReelTemplate) render IdeationStep
// identically to v0.31.0o.

import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  CONSUMER_PILLARS,
  parseIdeas,
  generateAngleId,
  // v0.31.0p — cookbook reel-template blueprints + display names.
  // The banner reads REEL_TEMPLATE_BLUEPRINTS to surface the beat
  // sequence; the manual apply UI iterates the same record.
  REEL_TEMPLATE_BLUEPRINTS,
  REEL_TEMPLATE_DISPLAY_NAMES,
} from "@reelchain/shared";
import type { IdeaAngle, ReelTemplateName } from "@reelchain/shared";
import { usePieceStore } from "../store/piece.ts";
import { Card } from "../components/ui/Card.tsx";
import { PromptRunner } from "../components/ui/PromptRunner.tsx";

export function IdeationStep() {
  const navigate = useNavigate();
  const piece = usePieceStore((s) => s.piece);
  const setTopic = usePieceStore((s) => s.setTopic);
  const setAngles = usePieceStore((s) => s.setAngles);
  const selectAngle = usePieceStore((s) => s.selectAngle);
  // v0.31.0p — Apply-blueprint action. Used by both the AI banner's
  // CTA and the manual <details> picker.
  const applyReelTemplateBlueprint = usePieceStore(
    (s) => s.applyReelTemplateBlueprint,
  );

  function applyResult(text: string) {
    const parsed = parseIdeas(text) ?? [];
    const angles: IdeaAngle[] = parsed.slice(0, 10).map(
      (raw: any, i: number) => ({
        id: generateAngleId() ?? `angle-${i}`,
        title: String(raw.title ?? raw.headline ?? `Angle ${i + 1}`),
        angle: String(raw.angle ?? raw.summary ?? raw.body ?? ""),
        pillarId:
          raw.pillarId ?? (CONSUMER_PILLARS as any[])[0]?.id ?? "gold-gyan",
        hookHint: raw.hookHint ?? raw.hook ?? undefined,
      }),
    );
    if (angles.length === 0) {
      // Fallback: if parsing fails, line-split so the user gets something.
      const lines = text
        .split(/\n+/)
        .map((l) => l.trim())
        .filter((l) => l.length > 10)
        .slice(0, 8);
      setAngles(
        lines.map((line, i) => ({
          id: generateAngleId() ?? `fallback-${i}`,
          title: line.replace(/^[-*\d.\s]+/, "").slice(0, 80),
          angle: line,
          pillarId: (CONSUMER_PILLARS as any[])[0]?.id ?? "gold-gyan",
        })),
      );
    } else {
      setAngles(angles);
    }
  }

  function pick(angleId: string) {
    selectAngle(angleId);
    navigate(`/piece/${piece.id}/brief`);
  }

  const ready = piece.research.topic.trim().length > 0;

  // v0.31.0p — Blueprint apply with optional confirm gate. Shared by
  // both the AI banner (recommended name) and the manual picker
  // (user-chosen name). Empty storyboards apply directly; non-empty
  // storyboards prompt via window.confirm with explicit scene/beat
  // counts. Native confirm is the right v1 call — blocking,
  // dependency-free, no modal infrastructure needed. A nicer modal
  // can replace it post-0p if UX feedback warrants.
  const handleApplyBlueprint = useCallback(
    (name: ReelTemplateName) => {
      const blueprint = REEL_TEMPLATE_BLUEPRINTS[name];
      if (!blueprint) return;
      const sceneCount = piece.storyboard.scenes.length;
      if (sceneCount > 0) {
        // eslint-disable-next-line no-alert
        const ok = window.confirm(
          `This will replace ${sceneCount} existing scene${
            sceneCount === 1 ? "" : "s"
          } with the ${REEL_TEMPLATE_DISPLAY_NAMES[name]} blueprint (${
            blueprint.length
          } beats). Continue?`,
        );
        if (!ok) return;
      }
      applyReelTemplateBlueprint(name);
    },
    [piece.storyboard.scenes.length, applyReelTemplateBlueprint],
  );

  // v0.31.0p — Pull the AI recommendation off the piece. Gates the
  // banner; the manual apply UI works regardless of this field.
  const recommendedReelTemplate = piece.recommendedReelTemplate;
  const recommendedBlueprint = recommendedReelTemplate
    ? REEL_TEMPLATE_BLUEPRINTS[recommendedReelTemplate]
    : null;

  return (
    <div className="animate-fade-in-up space-y-8">
      <header>
        <div className="label-eyebrow">Step 02</div>
        <h1 className="text-5xl mt-1">Pick an angle.</h1>
        <p className="font-editorial italic text-ink/70 mt-3 max-w-2xl">
          Type a broad topic. We'll generate 5-10 specific angles you can take.
          Pick the one that matches your taste — it sets the script direction.
        </p>
      </header>

      {/* v0.31.0p — AI Recommendation banner. Shown only when the
          composition planner has emitted a known reel-template name
          in its meta-JSON (i.e. after AssembleStep's Stage-1 run).
          Pre-0p pieces and pieces with no planner recommendation
          render without this banner — IdeationStep stays identical
          to v0.31.0o for them. */}
      {recommendedReelTemplate && recommendedBlueprint ? (
        <div
          className="border-2 border-ink bg-bone shadow-hard-sm p-4"
          style={{ borderColor: "var(--color-gold-deep, #B8860B)" }}
          data-test="reel-blueprint-banner"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1 min-w-0">
              <div className="label-eyebrow text-ink/60">
                AI Recommendation
              </div>
              <div className="font-display uppercase tracking-tight text-2xl mt-1">
                {REEL_TEMPLATE_DISPLAY_NAMES[recommendedReelTemplate]}{" "}
                reel template
                <span className="text-ink/50 text-base ml-2">
                  · {recommendedBlueprint.length} beat
                  {recommendedBlueprint.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="font-editorial italic text-sm text-ink/70 mt-2">
                Cookbook structure:{" "}
                {recommendedBlueprint.map((b) => b.role).join(" → ")}
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {recommendedBlueprint.map((beat, i) => (
                  <span
                    key={`${beat.template}-${i}`}
                    className="px-2 py-1 text-xs font-mono bg-ink/5 border border-ink/20"
                    title={`${beat.role}: ${beat.template}`}
                  >
                    {beat.template}
                  </span>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleApplyBlueprint(recommendedReelTemplate)}
              className="shrink-0 self-start px-4 py-2 bg-gold border-2 border-ink shadow-hard-sm font-display uppercase tracking-wide text-sm hover:bg-gold-glow transition-colors"
            >
              Apply Blueprint
            </button>
          </div>
        </div>
      ) : null}

      {/* Topic input */}
      <Card eyebrow="Your topic">
        <textarea
          value={piece.research.topic}
          onChange={(e) => setTopic(e.target.value)}
          rows={2}
          placeholder="e.g. gold buying tips for first-time buyers"
          className="w-full font-sans text-lg p-4 border-2 border-ink bg-bone focus:outline-none focus:bg-gold-glow/30 transition-colors"
        />
      </Card>

      {/* v0.31.0p — Manual blueprint apply. Always visible; collapsed
          by default. Lets users with no AI recommendation (legacy
          pieces, planner failures) still apply a cookbook structure,
          or override the AI suggestion with a different blueprint. */}
      <details className="border-2 border-ink/20 bg-bone/50 p-3">
        <summary className="cursor-pointer font-mono text-xs uppercase tracking-widest text-ink/60 hover:text-ink">
          Or pick a cookbook blueprint manually
        </summary>
        <div className="mt-3 flex flex-wrap gap-2">
          {(Object.keys(REEL_TEMPLATE_BLUEPRINTS) as ReelTemplateName[]).map(
            (name) => (
              <button
                key={name}
                type="button"
                onClick={() => handleApplyBlueprint(name)}
                className="px-3 py-1.5 border-2 border-ink bg-bone text-xs font-mono uppercase tracking-wide hover:bg-ink hover:text-bone transition-colors"
                data-test={`manual-blueprint-${name}`}
              >
                {REEL_TEMPLATE_DISPLAY_NAMES[name]} (
                {REEL_TEMPLATE_BLUEPRINTS[name].length})
              </button>
            ),
          )}
        </div>
      </details>

      {/* The dual-mode runner */}
      {ready ? (
        <PromptRunner
          prompt={buildIdeaPrompt(piece.research.topic)}
          onResult={applyResult}
          label="Generate angles"
          parseHint="Expects a JSON array of {title, angle, hookHint?} objects. Plain prose with numbered lines also works as fallback."
        />
      ) : (
        <div className="font-editorial italic text-ink/50 text-sm">
          Type a topic above to enable angle generation.
        </div>
      )}

      {/* Angles list */}
      {piece.ideation.angles.length > 0 ? (
        <div>
          <div className="label-eyebrow mb-3">
            Angles · pick one to continue
          </div>
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {piece.ideation.angles.map((a, i) => {
              const selected = piece.ideation.selectedAngleId === a.id;
              return (
                <li key={a.id}>
                  <button
                    onClick={() => pick(a.id)}
                    className={[
                      "w-full text-left border-2 border-ink p-5 transition-all duration-200 ease-slam",
                      selected
                        ? "bg-gold shadow-hard-sm"
                        : "bg-bone hover:bg-gold-glow hover:shadow-hard-sm hover:-translate-x-0.5 hover:-translate-y-0.5",
                    ].join(" ")}
                  >
                    <div className="flex items-baseline gap-3 mb-2">
                      <span className="font-mono text-xs text-ink/60">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span className="font-display uppercase tracking-wide text-lg leading-tight">
                        {a.title}
                      </span>
                    </div>
                    <p className="font-sans text-sm text-ink/80 leading-relaxed">
                      {a.angle}
                    </p>
                    {a.hookHint ? (
                      <p className="font-editorial italic text-xs mt-2 text-gold-deep">
                        ↳ hook idea: {a.hookHint}
                      </p>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

// Local prompt builder — keeps Wave 1 simple. When you wire the full
// shared/data/prompts.js builders, swap this for getIdeationPromptByPillar.
function buildIdeaPrompt(topic: string): string {
  return `You are a content strategist for Indian short-form video creators (Instagram Reels, YouTube Shorts).

Generate 6 distinct angles a creator could take on this topic: "${topic}"

Requirements:
- Each angle must be a SPECIFIC take, not a generic restatement
- Mix of formats: contrarian take, list, story, myth-buster, behind-the-scenes
- Hinglish-friendly (Hindi+English mix is OK)
- Audience: Indian, urban + tier-2 cities

Return as JSON array, one object per angle:
[
  { "title": "short headline (under 60 chars)", "angle": "1-2 sentence pitch", "hookHint": "one possible opening line" },
  ...
]

Output ONLY the JSON array. No preamble, no markdown fence.`;
}
