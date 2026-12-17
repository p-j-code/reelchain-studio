// Step 03 — Brief.
//
// Pure form, no AI calls. Sets the constraints downstream steps work within:
//   - target duration (15/30/60/90s)
//   - primary platform (instagram/youtube/linkedin/tiktok)
//   - content pillar (from CONSUMER_PILLARS)
//   - audience note + tone note (free-form context for prompt builders)
//
// The script + storyboard steps both read brief.targetDurationSec to
// distribute scene durations, so this step is required before script gen
// produces sensible output.
//
// Auto-saves on every keystroke via the store's patchBrief().

import { useNavigate } from "react-router-dom";
import { CONSUMER_PILLARS } from "@reelchain/shared";
import type { DurationBucket, Platform } from "@reelchain/shared";
import { usePieceStore } from "../store/piece.ts";
import { Button } from "../components/ui/Button.tsx";
import { Card } from "../components/ui/Card.tsx";

const DURATION_OPTIONS: { value: DurationBucket; label: string; hint: string }[] = [
  { value: 15, label: "15s", hint: "Hook-only, single beat" },
  { value: 30, label: "30s", hint: "Default — most reels live here" },
  { value: 60, label: "60s", hint: "Educational, 3-5 scenes" },
  { value: 90, label: "90s", hint: "Long for IG, max attention" },
];

const PLATFORM_OPTIONS: { value: Platform; label: string; aspect: string }[] = [
  { value: "instagram", label: "Instagram Reel", aspect: "9:16 · 30-90s sweet spot" },
  { value: "youtube", label: "YouTube Shorts", aspect: "9:16 · up to 60s" },
  { value: "linkedin", label: "LinkedIn", aspect: "9:16 or 1:1 · slower pace" },
  { value: "tiktok", label: "TikTok", aspect: "9:16 · 15-60s sweet spot" },
];

export function BriefStep() {
  const navigate = useNavigate();
  const piece = usePieceStore((s) => s.piece);
  const patchBrief = usePieceStore((s) => s.patchBrief);
  // v0.29.0i — per-piece upgrade from v28 to v29. Without this, every
  // v28 piece would have to be hand-edited in IndexedDB to access the
  // v29 SizePicker / StatusMoodPicker / cookbook cards. The button
  // mounts conditionally below, gated on rendererFormatVersion ===
  // "v28"; the click handler runs a confirm dialog first because the
  // visible effect is large (every v29-only style kicks in
  // immediately).
  const upgradePieceToV29 = usePieceStore((s) => s.upgradePieceToV29);

  const onUpgradeToV29 = () => {
    // Confirm before flipping. The flip itself is non-destructive
    // (no scene mutation), but the visible effect is large — every
    // anchored / bottom-panel card jumps to the v29 1.30x default
    // size, the SizePicker + StatusMoodPicker appear inside the
    // Tweak panel, and existing storyboard scenes keep their card
    // choices. To use the new v29-only cookbook cards
    // (bigstat-takeover, stamp-verdict, bottom-panel-*) the user
    // re-derives from script in a later step.
    const ok = window.confirm(
      "Upgrade this piece to v29?\n\n" +
        "v29 is the latest format version. The visible difference:\n" +
        "• Anchored and bottom-panel cards render ~30% larger (the v29 " +
        '"Big" default).\n' +
        "• A Size picker (Small / Medium / Big) appears on those scenes.\n" +
        "• Status mood picker (Gold / Alert / Success) appears on " +
        "bigstat and stamp-verdict scenes.\n\n" +
        "Existing scenes keep their card choices. To use the new " +
        "v29-only cookbook cards (bigstat-takeover, stamp-verdict, " +
        "bottom-panel-*), re-derive the storyboard from the script " +
        "after upgrading.",
    );
    if (ok) upgradePieceToV29();
  };

  const selected = piece.ideation.angles.find(
    (a) => a.id === piece.ideation.selectedAngleId,
  );

  const ready =
    piece.brief.targetDurationSec > 0 &&
    !!piece.brief.primaryPlatform &&
    !!piece.brief.pillarId;

  return (
    <div className="animate-fade-in-up space-y-8">
      <header>
        <div className="label-eyebrow">Step 03</div>
        <h1 className="text-5xl mt-1">Set the brief.</h1>
        <p className="font-editorial italic text-ink/70 mt-3 max-w-2xl">
          Constraints downstream steps will respect. Duration shapes the script,
          platform shapes the format, pillar shapes the tone of every prompt.
        </p>
      </header>

      {/* v0.29.0i — Upgrade-to-v29 banner. Visible only on v28 pieces.
          v26 / v27 / v29 pieces hide this entirely (v26/v27 have their
          own upgrade path via refreshPieceToV27; v29 has nothing to
          upgrade). The handler runs window.confirm before flipping. */}
      {piece.rendererFormatVersion === "v28" ? (
        <div className="border-2 border-gold-deep bg-gold-glow/30 p-4 flex items-center justify-between gap-4">
          <div>
            <div className="font-mono text-xs uppercase tracking-wider text-ink/70">
              Format v28
            </div>
            <div className="font-editorial text-sm text-ink mt-1">
              v29 brings larger anchored cards, a per-scene Size picker,
              and the cookbook cards (bigstat, stamp-verdict, bottom
              panel). Upgrade to enable them on this piece.
            </div>
          </div>
          <button
            onClick={onUpgradeToV29}
            className="border-2 border-ink bg-ink text-bone px-3 py-2 font-mono text-xs uppercase tracking-wide hover:bg-gold-deep hover:text-ink whitespace-nowrap"
          >
            Upgrade to v29 →
          </button>
        </div>
      ) : null}

      {selected ? (
        <Card eyebrow="Working from this angle">
          <div className="font-display uppercase tracking-wide text-xl">
            {selected.title}
          </div>
          <p className="font-sans text-ink/80 mt-2 leading-relaxed">
            {selected.angle}
          </p>
        </Card>
      ) : (
        <div className="border-2 border-alert p-4 font-mono text-sm text-alert">
          ⚠ No angle selected — go back to Ideation and pick one first.
        </div>
      )}

      {/* Duration */}
      <Card eyebrow="Target duration">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {DURATION_OPTIONS.map((opt) => {
            const active = piece.brief.targetDurationSec === opt.value;
            return (
              <button
                key={opt.value}
                onClick={() => patchBrief({ targetDurationSec: opt.value })}
                className={[
                  "border-2 border-ink p-4 text-left transition-all duration-200 ease-slam",
                  active
                    ? "bg-ink text-bone shadow-hard-sm"
                    : "bg-bone text-ink hover:bg-gold-glow hover:-translate-x-0.5 hover:-translate-y-0.5",
                ].join(" ")}
              >
                <div className="font-display text-3xl">{opt.label}</div>
                <div className="font-mono text-[10px] uppercase tracking-wider opacity-70 mt-1">
                  {opt.hint}
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Platform */}
      <Card eyebrow="Primary platform">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {PLATFORM_OPTIONS.map((opt) => {
            const active = piece.brief.primaryPlatform === opt.value;
            return (
              <button
                key={opt.value}
                onClick={() => patchBrief({ primaryPlatform: opt.value })}
                className={[
                  "border-2 border-ink p-4 text-left transition-all duration-200 ease-slam",
                  active
                    ? "bg-gold text-ink shadow-hard-sm"
                    : "bg-bone text-ink hover:bg-gold-glow hover:-translate-x-0.5 hover:-translate-y-0.5",
                ].join(" ")}
              >
                <div className="font-display uppercase tracking-wide text-lg">
                  {opt.label}
                </div>
                <div className="font-mono text-xs opacity-70 mt-1">
                  {opt.aspect}
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Pillar */}
      <Card eyebrow="Content pillar">
        <p className="font-editorial italic text-sm text-ink/60 mb-3">
          Pillars come from <code className="font-mono text-xs bg-gold-glow/40 px-1.5 py-0.5">CONSUMER_PILLARS</code> in the lifted shared package.
          Pick whichever best matches the angle — this routes the AI prompts.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(CONSUMER_PILLARS as any[]).map((p) => {
            const active = piece.brief.pillarId === p.id;
            return (
              <button
                key={p.id}
                onClick={() => patchBrief({ pillarId: p.id })}
                className={[
                  "border-2 border-ink p-4 text-left transition-all duration-200 ease-slam",
                  active
                    ? "bg-ink text-bone shadow-hard-sm"
                    : "bg-bone text-ink hover:bg-gold-glow hover:-translate-x-0.5 hover:-translate-y-0.5",
                ].join(" ")}
              >
                <div className="font-display uppercase tracking-wide text-base flex items-baseline gap-2">
                  <span>{p.icon ?? "•"}</span>
                  <span>{p.name ?? p.label ?? p.id}</span>
                </div>
                {p.tagline ? (
                  <div className="font-editorial italic text-xs opacity-80 mt-1">
                    {p.tagline}
                  </div>
                ) : null}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Free-form context */}
      <Card eyebrow="Context for the AI (optional)">
        <div className="space-y-4">
          <div>
            <label className="label-eyebrow block mb-1">Audience note</label>
            <textarea
              value={piece.brief.audienceNote}
              onChange={(e) => patchBrief({ audienceNote: e.target.value })}
              rows={2}
              placeholder="e.g. first-time gold buyers in tier-2 cities, ages 25-40"
              className="w-full font-sans text-base p-3 border-2 border-ink bg-bone focus:outline-none focus:bg-gold-glow/30 transition-colors"
            />
          </div>
          <div>
            <label className="label-eyebrow block mb-1">Tone note</label>
            <textarea
              value={piece.brief.toneNote}
              onChange={(e) => patchBrief({ toneNote: e.target.value })}
              rows={2}
              placeholder="e.g. trust-first, educational, Hinglish OK, no shouting"
              className="w-full font-sans text-base p-3 border-2 border-ink bg-bone focus:outline-none focus:bg-gold-glow/30 transition-colors"
            />
          </div>
          {/* v0.28.0c — anchored-overlays gate. Reads on the v28
              prompt branch only; v26 / v27 prompts ignore it.
              Default: true (`!== false`). When false, the AI is
              instructed to avoid anchored_* templates entirely. */}
          <div>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={piece.brief.masterVideoHasSpeakerHand !== false}
                onChange={(e) =>
                  patchBrief({
                    masterVideoHasSpeakerHand: e.target.checked,
                  })
                }
                className="w-4 h-4 accent-gold"
              />
              <span className="font-sans text-base">
                Master video shows speaker&rsquo;s hand (enables anchored overlays)
              </span>
            </label>
          </div>
        </div>
      </Card>

      <div className="flex justify-end pt-4 border-t-2 border-ink/10">
        <Button
          variant="gold"
          disabled={!ready}
          onClick={() => navigate(`/piece/${piece.id}/hook`)}
        >
          Score the hook →
        </Button>
      </div>
    </div>
  );
}
