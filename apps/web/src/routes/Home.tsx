import { Link, useNavigate } from "react-router-dom";
import { useMemo } from "react";
import { sortPiecesByRecency, usePieceStore } from "../store/piece.ts";
import { useProfileStore } from "../store/profile.ts";
import { PieceCard } from "../components/ui/PieceCard.tsx";
import { SampleReelButton } from "../components/ui/SampleReelButton.tsx";

export function HomeRoute() {
  const navigate = useNavigate();
  const pieces = usePieceStore((s) => s.pieces);
  const createPiece = usePieceStore((s) => s.createPiece);
  const isProfileSetUp = useProfileStore((s) => s.isSetUp());

  const sorted = useMemo(() => sortPiecesByRecency(pieces), [pieces]);
  const hasPieces = sorted.length > 0;
  const recent = sorted.slice(0, 3);

  // "+ New idea" — if profile not set up, route through profile setup
  // (which redirects back to research). Otherwise create a fresh piece
  // and jump straight into research.
  function handleNewIdea() {
    if (!isProfileSetUp) {
      navigate("/profile?return=research");
      return;
    }
    const id = createPiece();
    navigate(`/piece/${id}/research`);
  }

  // "Continue" — go to the most-recent piece, picking up where they left
  // off (deepLinkPath inside PieceCard handles step routing for clicks
  // on a card, so here we just send them to research as a safe default).
  const continueHref = sorted[0] ? `/piece/${sorted[0].id}/research` : null;

  return (
    <div className="relative">
      {/* Decorative gold strip — visual anchor on landing only. */}
      <div
        aria-hidden
        className="absolute right-0 top-0 h-full w-1/3 bg-gold opacity-90 hidden lg:block"
      />

      <div className="relative max-w-7xl mx-auto px-6 py-20 grid grid-cols-1 lg:grid-cols-12 gap-12">
        {/* Left: the bold pitch */}
        <div className="lg:col-span-7 lg:pr-8">
          <div className="label-eyebrow mb-4">
            {hasPieces ? `Wave 1 · ${sorted.length} ${sorted.length === 1 ? "reel" : "reels"} in flight` : "Wave 1 · planning workflow"}
          </div>

          <h1 className="font-display text-[clamp(3rem,8vw,7rem)] leading-[0.9] tracking-tight uppercase">
            Plan a reel
            <br />
            in <span className="text-gold-deep">30 minutes.</span>
          </h1>

          <p className="font-editorial italic text-lg sm:text-xl text-ink/80 max-w-xl mt-6 leading-relaxed">
            Research → angles → brief → hook → script → storyboard. Ends with
            a printable shot list of copy-pasteable AI prompts. Then go shoot.
          </p>

          <div className="mt-10 flex flex-col sm:flex-row sm:flex-wrap gap-4">
            {hasPieces && continueHref ? (
              <>
                <Link to={continueHref} className="btn-slam bg-ink text-bone">
                  Continue latest →
                </Link>
                <button
                  onClick={handleNewIdea}
                  className="btn-slam bg-bone text-ink"
                >
                  + New idea
                </button>
              </>
            ) : (
              <button
                onClick={handleNewIdea}
                className="btn-slam bg-ink text-bone"
              >
                {isProfileSetUp ? "+ New idea" : "+ Start — set up & go"}
              </button>
            )}
            <SampleReelButton />
            <Link to="/profile" className="btn-slam bg-bone text-ink">
              {isProfileSetUp ? "Edit profile" : "Profile"}
            </Link>
            {/* v0.34.0 — Quick start entry. Discoverability for users
                who already have a video and want to bypass planning. */}
            <Link to="/quick-start" className="btn-slam bg-bone text-ink">
              ✨ Quick start
            </Link>
            <Link to="/settings/keys" className="btn-slam bg-bone text-ink">
              AI setup ⚙
            </Link>
          </div>

          <p className="font-editorial italic text-xs text-ink/60 mt-4 max-w-md">
            {isProfileSetUp
              ? "No API key required — every AI step has a copy/paste mode that works with the free tier of ChatGPT, Claude.ai, or Gemini."
              : "First-time setup takes ~60 seconds — answer 5 questions about your niche so we can write research prompts that actually fit your audience."}
          </p>

          {/* Recent reels rail — only shows once user has at least one piece.
              Tucked between the CTAs and the stat blocks so it feels like
              a natural "your work" callout, not the primary hero. */}
          {hasPieces ? (
            <div className="mt-12">
              <div className="flex items-baseline justify-between mb-4">
                <div className="label-eyebrow">Recent reels</div>
                <Link
                  to="/pieces"
                  className="font-mono text-[11px] uppercase tracking-widest text-gold-deep hover:underline underline-offset-2"
                >
                  View all →
                </Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {recent.map((p) => (
                  <PieceCard key={p.id} piece={p} variant="compact" />
                ))}
              </div>
            </div>
          ) : (
            <div className="mt-12 grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-xl">
              {[
                { num: "06", label: "Planning steps" },
                { num: "12", label: "Hook templates" },
                { num: "9:16", label: "Vertical first" },
              ].map((s) => (
                <div
                  key={s.label}
                  className="border-2 border-ink p-4 bg-bone shadow-hard-sm"
                >
                  <div className="font-display text-3xl">{s.num}</div>
                  <div className="font-mono text-xs uppercase tracking-wider text-ink/60 mt-1">
                    {s.label}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: the workflow as visual artifact */}
        <div className="lg:col-span-5 relative">
          <div className="bg-bone border-2 border-ink shadow-hard p-8 lg:rotate-1">
            <div className="label-eyebrow mb-6">The pipeline</div>
            <ol className="space-y-3 font-display uppercase tracking-wide text-sm">
              {[
                "Research the topic",
                "Pick from AI angles",
                "Set duration + platform",
                "Score the hook (≥70)",
                "Draft 3-column script",
                "Segment into scenes",
                "★ Shot list with prompts",
              ].map((step, i) => (
                <li key={step} className="flex items-baseline gap-3">
                  <span className="font-mono text-xs text-ink/40 w-6">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span
                    className={
                      i === 6
                        ? "text-gold-deep font-display text-lg"
                        : "text-ink"
                    }
                  >
                    {step}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
