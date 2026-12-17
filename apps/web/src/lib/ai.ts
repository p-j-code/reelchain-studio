// AI provider rotation for Reelchain Wave 1.
//
// Why not lift the original aiService.js (1324 lines)?
//   - It's coupled to the old project's Redux store, multi-piece state,
//     usage metering, and TTS providers we don't need yet.
//   - Wave 1 needs ONE thing: send a prompt, get text back, rotate keys
//     across free tiers if one fails.
//
// This file is the lite version. When billed quotas land in Wave 2, we
// upgrade THIS file (not lift the old one) — it's cheaper to grow what
// we control than to disentangle what we lifted.
//
// Stored keys are XOR-obfuscated via shared/secureStore (which expects
// to run in the browser; that's fine — this module is browser-only).

import { getSecret, setSecret, removeSecret } from "@reelchain/shared";
import type { AIProvider } from "@reelchain/shared";

// ─────────────────────────────────────────────────────────────────
// Provider config
// ─────────────────────────────────────────────────────────────────

interface ProviderSpec {
  id: AIProvider;
  label: string;
  endpoint: string;
  model: string;
  // Builds the request body for a given prompt. Each provider has
  // slightly different schema; isolating them here keeps the call
  // site clean.
  buildBody: (prompt: string) => unknown;
  extractText: (json: any) => string;
}

const PROVIDERS: Record<AIProvider, ProviderSpec> = {
  groq: {
    id: "groq",
    label: "Groq (Llama 3.3 70B)",
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
    model: "llama-3.3-70b-versatile",
    buildBody: (prompt) => ({
      model: "llama-3.3-70b-versatile",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.7,
    }),
    extractText: (j) => j?.choices?.[0]?.message?.content ?? "",
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini Flash",
    endpoint:
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    model: "gemini-2.0-flash",
    buildBody: (prompt) => ({
      contents: [{ parts: [{ text: prompt }] }],
    }),
    extractText: (j) => j?.candidates?.[0]?.content?.parts?.[0]?.text ?? "",
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter (free models)",
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    model: "meta-llama/llama-3.3-70b-instruct:free",
    buildBody: (prompt) => ({
      model: "meta-llama/llama-3.3-70b-instruct:free",
      messages: [{ role: "user", content: prompt }],
    }),
    extractText: (j) => j?.choices?.[0]?.message?.content ?? "",
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic Claude (Sonnet 4.6)",
    endpoint: "https://api.anthropic.com/v1/messages",
    // claude-sonnet-4-6 is the current Sonnet (April 2026). For Opus
    // tier features later, swap to claude-opus-4-7.
    model: "claude-sonnet-4-6",
    buildBody: (prompt) => ({
      model: "claude-sonnet-4-6",
      max_tokens: 2000,
      messages: [{ role: "user", content: prompt }],
    }),
    extractText: (j) => j?.content?.[0]?.text ?? "",
  },
};

// ─────────────────────────────────────────────────────────────────
// Key storage (browser localStorage, XOR-obfuscated via secureStore)
// ─────────────────────────────────────────────────────────────────

const keyStorageKey = (p: AIProvider) => `reelchain.ai.${p}`;

export function setProviderKey(provider: AIProvider, apiKey: string): void {
  setSecret(keyStorageKey(provider), apiKey);
}

export function getProviderKey(provider: AIProvider): string | null {
  return getSecret(keyStorageKey(provider));
}

export function removeProviderKey(provider: AIProvider): void {
  removeSecret(keyStorageKey(provider));
}

export function listConfiguredProviders(): AIProvider[] {
  return (Object.keys(PROVIDERS) as AIProvider[]).filter(
    (p) => !!getProviderKey(p),
  );
}

// ─────────────────────────────────────────────────────────────────
// Headers per provider (auth differs)
// ─────────────────────────────────────────────────────────────────

function authHeaders(provider: AIProvider, apiKey: string): HeadersInit {
  switch (provider) {
    case "groq":
    case "openrouter":
      return {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      };
    case "gemini":
      // Gemini takes the key as a query param, but a header also works
      // and is less leak-prone in logs.
      return {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      };
    case "anthropic":
      // anthropic-dangerous-direct-browser-access enables CORS from the
      // browser. Without it, every request 403s on preflight. The user
      // supplies the key knowing it sits in their browser; this header
      // just makes the API actually accept the call.
      return {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
        "content-type": "application/json",
      };
  }
}

// ─────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────

export interface RunPromptOptions {
  // If omitted, tries providers in this order: groq → gemini → openrouter → anthropic.
  preferredProvider?: AIProvider;
  // If a provider fails, fall back to others. Default: true.
  fallback?: boolean;
}

export interface RunPromptResult {
  text: string;
  providerUsed: AIProvider;
}

/**
 * Send a prompt; return the text response. Rotates across configured
 * providers if the preferred one fails or isn't configured.
 *
 * Throws if no provider returns a usable response.
 */
export async function runPrompt(
  prompt: string,
  opts: RunPromptOptions = {},
): Promise<RunPromptResult> {
  const { preferredProvider, fallback = true } = opts;

  const order: AIProvider[] = preferredProvider
    ? [
        preferredProvider,
        ...(fallback
          ? (Object.keys(PROVIDERS) as AIProvider[]).filter(
              (p) => p !== preferredProvider,
            )
          : []),
      ]
    : (Object.keys(PROVIDERS) as AIProvider[]);

  const errors: string[] = [];

  for (const provider of order) {
    const apiKey = getProviderKey(provider);
    if (!apiKey) {
      errors.push(`${provider}: no key configured`);
      continue;
    }

    const spec = PROVIDERS[provider];
    try {
      const res = await fetch(spec.endpoint, {
        method: "POST",
        headers: authHeaders(provider, apiKey),
        body: JSON.stringify(spec.buildBody(prompt)),
      });
      if (!res.ok) {
        errors.push(`${provider}: ${res.status} ${res.statusText}`);
        continue;
      }
      const json = await res.json();
      const text = spec.extractText(json);
      if (!text) {
        errors.push(`${provider}: empty response`);
        continue;
      }
      return { text, providerUsed: provider };
    } catch (e) {
      errors.push(`${provider}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  throw new Error(
    `All AI providers failed:\n${errors.map((e) => `  • ${e}`).join("\n")}`,
  );
}

export const __providers = PROVIDERS;
