// /profile — Creator Profile Q&A wizard.
//
// One-page form (not a multi-step wizard) so the user sees what they're
// committing to upfront. Auto-saves on every selection — no "save" button
// needed. The "Done" CTA at the bottom marks setup as complete and
// navigates to either Home (if editing) or directly into the first reel
// (if first-time).
//
// Smart defaults: picking a niche fills in audienceDefault and toneDefault
// from the niche definition. User can override either with the free-form
// notes below.

import { useNavigate, useLocation } from "react-router-dom";
import {
  CREATOR_NICHES,
  GOAL_OPTIONS,
  VOICE_OPTIONS,
  LANGUAGE_OPTIONS,
  PLATFORM_OPTIONS,
  getNicheById,
  generatePieceId,
  // v0.30 Phase 4d — STYLE_PRESETS no longer imported.
  // The "Default style" dropdown that consumed Object.values(STYLE_PRESETS)
  // was removed; profile.defaultStyleId is preserved in the schema so
  // any pre-Phase-4d profiles continue to resolve through the font
  // fallback chain (the value still flows into resolvePieceStyleId /
  // getStylePreset at render time inside AssembleStep) but the UI no
  // longer lets users set it.
  COLOR_THEMES,
  FONT_OPTIONS,
} from "@reelchain/shared";
import { useProfileStore } from "../store/profile.ts";
import { usePieceStore } from "../store/piece.ts";
import { Card } from "../components/ui/Card.tsx";
import { Button } from "../components/ui/Button.tsx";

export function ProfileRoute() {
  const navigate = useNavigate();
  const location = useLocation();
  const profile = useProfileStore((s) => s.profile);
  const patchProfile = useProfileStore((s) => s.patchProfile);
  const completeSetup = useProfileStore((s) => s.completeSetup);
  const piece = usePieceStore((s) => s.piece);

  const isEditing = !!profile.setupCompletedAt;
  // ?return=research means the user clicked "+ New idea" before setup
  const returnAfter = new URLSearchParams(location.search).get("return");

  const niche = getNicheById(profile.nicheId);
  const subNiches = niche?.subNiches ?? [];

  const required = ["nicheId", "subNicheId", "voiceId", "languageId"] as const;
  const ready = required.every((k) => !!(profile as any)[k]);

  function finish() {
    if (!ready) return;
    completeSetup();
    if (returnAfter === "research") {
      // first-time path — go straight into making a reel
      navigate(`/piece/${piece.id}/research`);
    } else {
      navigate("/");
    }
  }

  return (
    <div className="animate-fade-in-up space-y-8 max-w-4xl">
      <header>
        <div className="label-eyebrow">
          {isEditing ? "Edit your profile" : "First-time setup"}
        </div>
        <h1 className="text-5xl mt-1">
          {isEditing ? "Your creator profile." : "Tell us about you."}
        </h1>
        <p className="font-editorial italic text-ink/70 mt-3 max-w-2xl">
          {isEditing
            ? "Edit anything below — saves automatically. These answers shape every research prompt and angle suggestion."
            : "Answer 5 quick questions. We'll use them to write research prompts that fit your niche and audience exactly. Done in under a minute."}
        </p>
      </header>

      {/* 1. Niche */}
      <Card eyebrow="01 · What's your niche?">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {CREATOR_NICHES.map((n) => {
            const active = profile.nicheId === n.id;
            return (
              <button
                key={n.id}
                onClick={() =>
                  patchProfile({
                    nicheId: n.id,
                    subNicheId: "", // reset sub-niche when niche changes
                    audienceNote: "",
                    voiceNote: "",
                  })
                }
                className={[
                  "border-2 border-ink p-3 text-left transition-all duration-150 ease-slam",
                  active
                    ? "bg-ink text-bone shadow-hard-sm"
                    : "bg-bone text-ink hover:bg-gold-glow hover:-translate-x-0.5 hover:-translate-y-0.5",
                ].join(" ")}
              >
                <div className="font-display uppercase tracking-wide text-sm leading-tight">
                  {n.label}
                </div>
                <div className="font-mono text-[10px] mt-1 opacity-70 leading-snug">
                  {n.description.split(".")[0]}
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* 2. Sub-niche (only when niche picked) */}
      {niche ? (
        <Card eyebrow="02 · More specifically?">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {subNiches.map((s) => {
              const active = profile.subNicheId === s.id;
              return (
                <button
                  key={s.id}
                  onClick={() => patchProfile({ subNicheId: s.id })}
                  className={[
                    "border-2 border-ink p-3 transition-all duration-150 ease-slam",
                    active
                      ? "bg-gold text-ink shadow-hard-sm"
                      : "bg-bone text-ink hover:bg-gold-glow hover:-translate-x-0.5 hover:-translate-y-0.5",
                  ].join(" ")}
                >
                  <span className="font-display uppercase tracking-wide text-sm">
                    {s.label}
                  </span>
                </button>
              );
            })}
          </div>
          {profile.nicheId === "other" ? (
            <textarea
              value={profile.audienceNote}
              onChange={(e) => patchProfile({ audienceNote: e.target.value })}
              placeholder="Describe your custom niche in 1-2 sentences. (e.g. 'Vintage typewriter restoration tutorials for collectors')"
              rows={2}
              className="w-full font-sans text-base p-3 mt-3 border-2 border-ink bg-bone focus:outline-none focus:bg-gold-glow/30"
            />
          ) : null}
        </Card>
      ) : null}

      {/* 3. Audience override */}
      {niche ? (
        <Card eyebrow="03 · Who watches you?">
          <p className="font-editorial italic text-sm text-ink/60 mb-2">
            Default for {niche.label}:{" "}
            <span className="text-ink/80">{niche.audienceDefault || "—"}</span>
          </p>
          <textarea
            value={profile.audienceNote}
            onChange={(e) => patchProfile({ audienceNote: e.target.value })}
            placeholder="Override the default if you want. Be specific — age range, location, what they care about. Leave blank to use the default."
            rows={2}
            className="w-full font-sans text-base p-3 border-2 border-ink bg-bone focus:outline-none focus:bg-gold-glow/30"
          />
        </Card>
      ) : null}

      {/* 4. Voice */}
      {niche ? (
        <Card eyebrow="04 · What's your voice?">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3">
            {VOICE_OPTIONS.map((v) => {
              const active = profile.voiceId === v.id;
              return (
                <button
                  key={v.id}
                  onClick={() => patchProfile({ voiceId: v.id })}
                  className={[
                    "border-2 border-ink p-3 text-left transition-all duration-150 ease-slam",
                    active
                      ? "bg-ink text-bone shadow-hard-sm"
                      : "bg-bone text-ink hover:bg-gold-glow",
                  ].join(" ")}
                >
                  <div className="font-display uppercase tracking-wide text-sm">
                    {v.label}
                  </div>
                  {v.hint ? (
                    <div className="font-mono text-[10px] opacity-70 mt-0.5">
                      {v.hint}
                    </div>
                  ) : null}
                </button>
              );
            })}
          </div>
          <input
            value={profile.voiceNote}
            onChange={(e) => patchProfile({ voiceNote: e.target.value })}
            placeholder="Optional: extra voice notes (e.g. 'no shouting', 'lots of self-deprecation')"
            className="w-full font-sans text-sm p-2 border-2 border-ink/30 bg-bone focus:outline-none focus:border-ink"
          />
        </Card>
      ) : null}

      {/* 5. Goal */}
      {niche ? (
        <Card eyebrow="05 · Main goal of your videos?">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {GOAL_OPTIONS.map((g) => {
              const active = profile.goalId === g.id;
              return (
                <button
                  key={g.id}
                  onClick={() => patchProfile({ goalId: g.id })}
                  className={[
                    "border-2 border-ink p-3 text-left transition-all duration-150 ease-slam",
                    active
                      ? "bg-gold text-ink shadow-hard-sm"
                      : "bg-bone text-ink hover:bg-gold-glow",
                  ].join(" ")}
                >
                  <div className="font-display uppercase tracking-wide text-sm">
                    {g.label}
                  </div>
                  <div className="font-mono text-[10px] opacity-70 mt-0.5">
                    {g.hint}
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* 6. Language + 7. Platform — combined row */}
      {niche ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card eyebrow="06 · Language">
            <div className="flex flex-wrap gap-1.5">
              {LANGUAGE_OPTIONS.map((l) => {
                const active = profile.languageId === l.id;
                return (
                  <button
                    key={l.id}
                    onClick={() => patchProfile({ languageId: l.id })}
                    className={[
                      "border-2 border-ink px-3 py-2 transition-all duration-150 ease-slam font-mono text-xs uppercase tracking-wider",
                      active
                        ? "bg-ink text-bone"
                        : "bg-bone text-ink hover:bg-gold-glow",
                    ].join(" ")}
                  >
                    {l.label}
                  </button>
                );
              })}
            </div>
          </Card>

          <Card eyebrow="07 · Primary platform">
            <div className="flex flex-wrap gap-1.5">
              {PLATFORM_OPTIONS.map((p) => {
                const active = profile.platformId === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() =>
                      patchProfile({ platformId: p.id as any })
                    }
                    className={[
                      "border-2 border-ink px-3 py-2 transition-all duration-150 ease-slam font-mono text-xs uppercase tracking-wider",
                      active
                        ? "bg-gold text-ink"
                        : "bg-bone text-ink hover:bg-gold-glow",
                    ].join(" ")}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </Card>
        </div>
      ) : null}

      {/* ── 08 · Visual defaults (v0.9, simplified in v0.30 Phase 4d) ─
          Optional. Each new reel inherits these; the user can still
          override per-piece in AssembleStep. UNSET fields fall through
          to Gold-on-Ink + Anton + Manrope at render time.

          v0.30 Phase 4d — the "Default style" dropdown was removed;
          profile.defaultStyleId stays in the schema as backward-compat
          but is no longer user-settable. */}
      <Card eyebrow="08 · Visual defaults (optional)">
        <p className="font-editorial italic text-sm text-ink/70 mb-4">
          What every new reel should look like by default. Override per
          reel on the Assemble step. Skip this section to use the
          Reelchain default — Gold-on-Ink with Anton + Manrope.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* v0.30 Phase 4d — "Default style" dropdown removed. The
              v0.9 brutalist/cinematic/broadcast/glitch presets no
              longer have a live UI surface; new pieces resolve their
              fonts through profile defaults below or fall back to
              Anton + Manrope. profile.defaultStyleId stays in the
              schema for legacy profiles. */}
          <ProfileDropdown
            label="Default theme"
            value={profile.defaultThemeId ?? ""}
            placeholder="Gold on Ink (default)"
            options={(Object.values(COLOR_THEMES) as Array<{
              id: string;
              name: string;
              description: string;
            }>).map((t) => ({
              value: t.id,
              label: t.name,
              hint: t.description,
            }))}
            onChange={(v) =>
              patchProfile({ defaultThemeId: v || undefined })
            }
          />
          <ProfileDropdown
            label="Default display font"
            value={profile.defaultDisplayFont ?? ""}
            placeholder="Anton (default)"
            options={(FONT_OPTIONS as Array<{
              id: string;
              name: string;
              preview: string;
            }>).map((f) => ({
              value: f.id,
              label: f.name,
              hint: f.preview,
            }))}
            onChange={(v) =>
              patchProfile({ defaultDisplayFont: v || undefined })
            }
          />
          <ProfileDropdown
            label="Default body font"
            value={profile.defaultBodyFont ?? ""}
            placeholder="Manrope (default)"
            options={(FONT_OPTIONS as Array<{
              id: string;
              name: string;
              preview: string;
            }>).map((f) => ({
              value: f.id,
              label: f.name,
              hint: f.preview,
            }))}
            onChange={(v) =>
              patchProfile({ defaultBodyFont: v || undefined })
            }
          />
        </div>
        <div className="mt-3 text-xs text-ink/60 font-mono">
          These apply to NEW reels only. Existing pieces keep their
          current style — open Assemble &gt; Customize on each one to
          re-apply.
        </div>
      </Card>

      {/* CTA */}
      <div className="flex items-center justify-between pt-4 border-t-2 border-ink/10">
        <div className="font-mono text-xs text-ink/60">
          {ready
            ? "✓ ready — your profile shapes every research prompt"
            : "Pick a niche, sub-niche, voice, and language to continue"}
        </div>
        <Button variant="gold" onClick={finish} disabled={!ready}>
          {isEditing ? "Save & back to home →" : "Done — start my first reel →"}
        </Button>
      </div>
    </div>
  );
}

interface ProfileDropdownProps {
  label: string;
  value: string;
  placeholder: string;
  options: { value: string; label: string; hint: string }[];
  onChange: (v: string) => void;
}

function ProfileDropdown({
  label,
  value,
  placeholder,
  options,
  onChange,
}: ProfileDropdownProps) {
  const current = options.find((o) => o.value === value);
  return (
    <label className="block">
      <div className="label-eyebrow mb-1.5">{label}</div>
      <select
        className="w-full border-2 border-ink bg-bone px-3 py-2 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-gold"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <div className="mt-1 text-xs text-ink/60 font-editorial italic">
        {current ? current.hint : "Falls back to the Reelchain default."}
      </div>
    </label>
  );
}
