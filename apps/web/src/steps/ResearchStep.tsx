// Step 01 — Research.
//
// Two-section step:
//   A. Profile summary (collapsed by default if set up; expanded if not)
//      with quick edit link to /profile
//   B. Topic input + PromptRunner with a niche-aware research prompt
//
// The prompt is built client-side from profile + topic via
// buildResearchPrompt() in shared. It outputs structured research:
// 5-8 key fact bullets + 3-5 angle ideas + 1-paragraph synthesis +
// 3 hook ideas. The synthesis becomes the input to Ideation.
//
// This step requires the profile to be set up. If not, redirect to
// /profile?return=research to set it up first.

import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  buildResearchPrompt,
  getNicheById,
  getSubNicheById,
} from "@reelchain/shared";
import { usePieceStore } from "../store/piece.ts";
import { useProfileStore } from "../store/profile.ts";
import { Button } from "../components/ui/Button.tsx";
import { Card } from "../components/ui/Card.tsx";
import { PromptRunner } from "../components/ui/PromptRunner.tsx";

export function ResearchStep() {
  const navigate = useNavigate();
  const piece = usePieceStore((s) => s.piece);
  const setTopic = usePieceStore((s) => s.setTopic);
  const setSynthesis = usePieceStore((s) => s.setSynthesis);
  const profile = useProfileStore((s) => s.profile);
  const isSetUp = useProfileStore((s) => s.isSetUp());

  const [profileExpanded, setProfileExpanded] = useState(!isSetUp);

  // Redirect to profile setup if not done — only on first mount
  useEffect(() => {
    if (!isSetUp) {
      navigate("/profile?return=research");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const niche = getNicheById(profile.nicheId);
  const subNiche = getSubNicheById(profile.nicheId, profile.subNicheId);

  const researchPrompt = useMemo(
    () => buildResearchPrompt(profile, piece.research.topic),
    [profile, piece.research.topic],
  );

  function applyResult(text: string) {
    // Whatever the AI returns, we save it as the synthesis. Downstream
    // (Ideation) reads piece.research.synthesis to inform angle generation.
    setSynthesis(text);
    setProfileExpanded(false);
  }

  if (!isSetUp) {
    return (
      <div className="font-editorial italic text-ink/60">
        Redirecting to profile setup…
      </div>
    );
  }

  return (
    <div className="animate-fade-in-up space-y-8">
      <header>
        <div className="label-eyebrow">Step 01</div>
        <h1 className="text-5xl mt-1">Research the topic.</h1>
        <p className="font-editorial italic text-ink/70 mt-3 max-w-2xl">
          Type your topic. We'll generate a research prompt tailored to your
          niche and audience. Run it in your favorite AI chatbot, paste the
          answer back. Or set up an API key for one-click runs.
        </p>
      </header>

      {/* Profile summary */}
      <Card eyebrow="Your profile (drives the prompt)">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap gap-2 mb-2">
              <Pill label={niche?.label ?? "no niche"} variant="ink" />
              {subNiche ? <Pill label={subNiche.label} variant="gold" /> : null}
              {profile.voiceId ? (
                <Pill label={`voice: ${profile.voiceId}`} variant="bone" />
              ) : null}
              {profile.languageId ? (
                <Pill label={profile.languageId} variant="bone" />
              ) : null}
              {profile.platformId ? (
                <Pill label={profile.platformId} variant="bone" />
              ) : null}
              {profile.goalId ? (
                <Pill label={`goal: ${profile.goalId}`} variant="bone" />
              ) : null}
            </div>
            {profileExpanded && (profile.audienceNote || niche) ? (
              <div className="mt-3 font-editorial italic text-sm text-ink/70 leading-relaxed">
                <strong className="not-italic">Audience:</strong>{" "}
                {profile.audienceNote || niche?.audienceDefault || "—"}
                {profile.voiceNote ? (
                  <>
                    <br />
                    <strong className="not-italic">Voice notes:</strong>{" "}
                    {profile.voiceNote}
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="flex flex-col gap-2">
            <button
              onClick={() => setProfileExpanded((v) => !v)}
              className="font-mono text-[11px] uppercase tracking-widest text-ink/60 hover:text-ink"
            >
              {profileExpanded ? "Collapse" : "Expand"}
            </button>
            <Link
              to="/profile"
              className="font-mono text-[11px] uppercase tracking-widest text-gold-deep hover:underline underline-offset-2"
            >
              Edit profile →
            </Link>
          </div>
        </div>
      </Card>

      {/* Topic input */}
      <Card eyebrow="Topic for this reel">
        <input
          type="text"
          value={piece.research.topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder={examplePlaceholder(profile.nicheId)}
          className="w-full font-display uppercase tracking-tight text-2xl p-4 border-2 border-ink bg-bone focus:outline-none focus:bg-gold-glow/30 transition-colors"
          autoFocus
        />
        <p className="font-editorial italic text-xs text-ink/60 mt-2">
          One sentence is enough. Be specific — "gold buying tips for first-time
          buyers" beats "gold tips."
        </p>
      </Card>

      {/* The dual-mode runner with the niche-aware prompt */}
      {piece.research.topic.trim().length > 5 ? (
        <PromptRunner
          prompt={researchPrompt}
          onResult={applyResult}
          label="Research this topic"
          parseHint="Expects markdown with ## Key facts / ## Angle ideas / ## Synthesis / ## Hook ideas sections. Plain prose also works — we just save the whole thing as your research notes."
        />
      ) : (
        <div className="font-editorial italic text-ink/50 text-sm pl-2">
          Type a topic above (5+ characters) to generate the research prompt.
        </div>
      )}

      {/* Synthesis result */}
      {piece.research.synthesis ? (
        <Card eyebrow="Your research notes">
          <textarea
            value={piece.research.synthesis}
            onChange={(e) => setSynthesis(e.target.value)}
            rows={Math.max(8, Math.min(20, piece.research.synthesis.split("\n").length + 2))}
            className="w-full font-mono text-xs leading-relaxed p-3 border-2 border-ink bg-bone focus:outline-none focus:bg-gold-glow/30"
          />
          <p className="font-editorial italic text-xs text-ink/60 mt-2">
            Edit freely. Ideation reads this to suggest angles tailored to your
            findings.
          </p>
        </Card>
      ) : null}

      {/* Continue CTA */}
      <div className="flex justify-end pt-4 border-t-2 border-ink/10">
        <Button
          variant="gold"
          disabled={!piece.research.topic.trim()}
          onClick={() => navigate(`/piece/${piece.id}/ideation`)}
        >
          {piece.research.synthesis ? "Generate angles →" : "Skip research →"}
        </Button>
      </div>
    </div>
  );
}

function Pill({
  label,
  variant,
}: {
  label: string;
  variant: "ink" | "gold" | "bone";
}) {
  const cls =
    variant === "ink"
      ? "bg-ink text-bone"
      : variant === "gold"
        ? "bg-gold text-ink"
        : "bg-bone text-ink border-2 border-ink";
  return (
    <span
      className={`${cls} px-2.5 py-1 font-mono text-[10px] uppercase tracking-widest border-2 border-ink`}
    >
      {label}
    </span>
  );
}

function examplePlaceholder(nicheId: string): string {
  const map: Record<string, string> = {
    jewelry: "e.g. how to verify BIS hallmark before buying gold",
    food: "e.g. why South Indian filter coffee is different from espresso",
    finance: "e.g. is the new tax regime better for ₹15L+ earners",
    fitness: "e.g. the truth about creatine for women lifters",
    fashion: "e.g. how to dress for monsoons without losing style",
    tech: "e.g. comparing Cursor vs Windsurf for daily coding",
    education: "e.g. realistic UPSC prep timeline for working professionals",
    travel: "e.g. budget itinerary for first-time Ladakh trip",
    beauty: "e.g. niacinamide vs salicylic acid for oily skin",
    lifestyle: "e.g. minimalist morning routine that actually sticks",
    parenting: "e.g. screen time guidelines for under-5s in 2026",
    business: "e.g. how D2C brands hit their first ₹1Cr in revenue",
    comedy: "e.g. dating app conversations that go nowhere",
    "music-dance": "e.g. how to read chord progressions in Bollywood songs",
    gaming: "e.g. best free-to-play loadouts in BGMI right now",
  };
  return map[nicheId] || "e.g. your topic for this reel";
}
