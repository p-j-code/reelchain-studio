// Settings → AI Setup.
//
// Reelchain works two ways:
//
//   FAST MODE — paste an API key, every step auto-runs with one click.
//     Recommended providers: Groq (free, fast), Gemini (free), OpenRouter
//     (free models), Anthropic (paid, highest quality).
//
//   ZERO-SETUP MODE — no key needed. Each step shows you the prompt to
//     copy. You paste it into ChatGPT / Claude / Gemini in another tab,
//     copy the answer, paste it back. Slower, but works without setup
//     and with any AI service that has a chat UI.
//
// Both modes use the same parsers downstream — the AI's response shape is
// what matters, not how it got generated. Switching between them is a
// per-step decision (the runner exposes "or do it by hand" even when a
// key is configured).

import { useEffect, useState } from "react";
import {
  setProviderKey,
  getProviderKey,
  removeProviderKey,
  __providers,
  listConfiguredProviders,
} from "../lib/ai.ts";
import type { AIProvider } from "@reelchain/shared";
import { Card } from "../components/ui/Card.tsx";
import { Button } from "../components/ui/Button.tsx";

const PROVIDER_LIST: AIProvider[] = ["groq", "gemini", "openrouter", "anthropic"];

const SIGNUP_LINKS: Record<AIProvider, string> = {
  groq: "https://console.groq.com/keys",
  gemini: "https://aistudio.google.com/app/apikey",
  openrouter: "https://openrouter.ai/settings/keys",
  anthropic: "https://console.anthropic.com/settings/keys",
};

const FREE_TIER_NOTES: Record<AIProvider, string> = {
  groq: "Generous free tier — start here. Llama 3.3 70B, fast.",
  gemini: "Free tier with daily caps. Gemini 2.0 Flash is plenty for ideation.",
  openrouter: "Free models available; rate-limited but reliable.",
  anthropic: "Paid only — but highest output quality. Skip if you're starting out.",
};

export function KeysRoute() {
  const [tick, setTick] = useState(0); // forces re-read after save
  const refresh = () => setTick((t) => t + 1);
  const configuredCount = listConfiguredProviders().length;

  return (
    <div className="animate-fade-in-up space-y-8">
      <header>
        <div className="label-eyebrow">Settings</div>
        <h1 className="text-5xl mt-1">AI Setup.</h1>
        <p className="font-editorial italic text-ink/70 mt-3 max-w-2xl">
          Reelchain runs two ways. Pick whichever fits — you can switch
          per step. Both produce the exact same shot list at the end.
        </p>
      </header>

      {/* MODE 1 — Zero setup */}
      <Card eyebrow="Mode 1 · Zero setup (default)">
        <div className="flex items-baseline gap-3 mb-3">
          <span className="font-display text-3xl">⎘</span>
          <div>
            <div className="font-display uppercase tracking-wide text-xl">
              Copy the prompt, paste into any AI chatbot
            </div>
            <div className="font-editorial italic text-sm text-ink/60 mt-1">
              Free. No keys. Works with Claude.ai, ChatGPT, Gemini — any AI
              that has a chat box.
            </div>
          </div>
        </div>
        <ul className="font-sans text-sm text-ink/80 space-y-2 mt-3 pl-1">
          <li>✓ Nothing to configure — just start with "+ New idea"</li>
          <li>✓ Use whichever AI service you already have open</li>
          <li>✓ No risk of API bills or expired tokens</li>
          <li className="text-ink/50">— A few extra clicks per AI call (copy → paste → copy → paste)</li>
        </ul>
        <div className="mt-4 pt-4 border-t-2 border-ink/10 font-editorial italic text-sm text-ink/70">
          This mode is always available, even when keys are configured —
          look for "Or do it by hand" on every AI call.
        </div>
      </Card>

      {/* MODE 2 — Fast (key) */}
      <Card eyebrow="Mode 2 · Fast (with API key)">
        <div className="flex items-baseline gap-3 mb-3">
          <span className="font-display text-3xl">⚡</span>
          <div>
            <div className="font-display uppercase tracking-wide text-xl">
              Paste a free key, get one-click runs
            </div>
            <div className="font-editorial italic text-sm text-ink/60 mt-1">
              Recommended for daily use. Most providers have generous free
              tiers — Groq's free tier covers 6,000 requests/day.
            </div>
          </div>
        </div>

        {configuredCount > 0 ? (
          <div className="font-mono text-xs uppercase tracking-widest text-gold-deep bg-gold-glow/30 border-2 border-ink px-3 py-2 inline-block">
            ✓ {configuredCount} provider{configuredCount === 1 ? "" : "s"} configured
          </div>
        ) : (
          <div className="font-mono text-xs uppercase tracking-widest text-ink/60 bg-bone border-2 border-ink/30 px-3 py-2 inline-block">
            no providers configured — manual mode active
          </div>
        )}

        <div className="mt-5 space-y-3">
          {PROVIDER_LIST.map((p) => (
            <KeyRow key={`${p}-${tick}`} provider={p} onChange={refresh} />
          ))}
        </div>

        <div className="mt-5 pt-4 border-t-2 border-ink/10 font-editorial italic text-sm text-ink/70">
          Keys never leave your browser — XOR-obfuscated in localStorage,
          sent only to the provider you pick. Reelchain's server never sees them.
        </div>
      </Card>
    </div>
  );
}

function KeyRow({
  provider,
  onChange,
}: {
  provider: AIProvider;
  onChange: () => void;
}) {
  const spec = __providers[provider];
  const [draft, setDraft] = useState("");
  const [hasKey, setHasKey] = useState(false);

  useEffect(() => {
    setHasKey(!!getProviderKey(provider));
  }, [provider]);

  function save() {
    if (!draft.trim()) return;
    setProviderKey(provider, draft.trim());
    setDraft("");
    setHasKey(true);
    onChange();
  }

  function remove() {
    removeProviderKey(provider);
    setHasKey(false);
    onChange();
  }

  return (
    <div className="border-2 border-ink p-3 bg-bone">
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 mb-2">
        <div>
          <span className="font-display uppercase tracking-wide text-base">
            {spec.label}
          </span>
        </div>
        <a
          href={SIGNUP_LINKS[provider]}
          target="_blank"
          rel="noreferrer"
          className="font-mono text-xs uppercase tracking-widest text-gold-deep hover:underline"
        >
          Get a key →
        </a>
      </div>
      <div className="font-editorial italic text-xs text-ink/60 mb-3">
        {FREE_TIER_NOTES[provider]}
      </div>

      {hasKey ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-2 border-ink p-2 bg-gold-glow/40">
          <div className="font-mono text-xs">
            ✓ Configured — key stored locally
          </div>
          <Button variant="bone" onClick={remove}>
            Remove
          </Button>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="password"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="paste API key"
            className="flex-1 font-mono text-xs p-2 border-2 border-ink bg-bone focus:outline-none focus:bg-gold-glow/30 transition-colors"
          />
          <Button variant="ink" onClick={save} disabled={!draft.trim()}>
            Save
          </Button>
        </div>
      )}
    </div>
  );
}
