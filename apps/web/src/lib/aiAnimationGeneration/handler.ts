// apps/web/src/lib/aiAnimationGeneration/handler.ts
//
// v0.32 Phase A4 — Generation flow orchestrator.
//
// Two entry points, one downstream pipeline:
//
//   generateAnimation({ userPrompt, previousReasons? })
//        ↓ buildGenerationPrompt
//        ↓ runPrompt   (provider rotation, network)
//        ↓ stripCodeFences  (defensive — schema gate rejects fences)
//        ↓ JSON.parse
//        ↓ stampMetadata + rewriteIdentifiers
//        ↓ validateAndSanitize
//        ↓ return outcome
//
//   ingestPastedJson({ jsonText, userPrompt })
//        ↓ stripCodeFences
//        ↓ JSON.parse
//        ↓ stampMetadata({ generatedBy: "manual_paste" }) + rewriteIdentifiers
//        ↓ validateAndSanitize
//        ↓ return outcome
//
// Pure-ish: generateAnimation has one side effect (the network
// call); ingestPastedJson is fully pure given its inputs. Neither
// touches React, zustand, or the DOM. The UI component that owns
// the panel state is responsible for calling these and routing
// the resulting GenerateOutcome into the store + onPick callback.
//
// Why no fix-up passes between parse and sanitize: the sanitizer
// is the boundary. If the AI emits a card with missing fill-mode,
// the user sees a structured rejection ("css.missing_fill_mode")
// and clicks "Try again" — the previousReasons feedback loop
// tells the AI to fix it. Silent fix-ups would hide AI failures
// and create state the user can't reason about.

import {
  validateAndSanitize,
  type AiCssAnimationV1,
  type ValidationReason,
  type SanitizerResult,
} from "@reelchain/shared";
import type { AIProvider } from "@reelchain/shared";
import { runPrompt } from "../ai.js";
import { buildGenerationPrompt } from "./buildPrompt.js";
import {
  freshAiId,
  rewriteIdentifiers,
  stampMetadata,
} from "./identifiers.js";

// =================================================================
// Public types
// =================================================================

export type GenerateOutcome =
  | { kind: "success"; animation: AiCssAnimationV1 }
  | { kind: "rejected"; reasons: ValidationReason[]; rawText: string }
  | { kind: "parse_error"; rawText: string; error: string }
  | { kind: "provider_error"; error: string };

export interface GenerateAnimationOptions {
  userPrompt: string;
  /** Used for the "Try again" path: appends a feedback note to the
   *  prompt so the AI can self-correct one shot. */
  previousReasons?: ReadonlyArray<ValidationReason>;
}

export interface IngestPastedJsonOptions {
  jsonText: string;
  /** For metadata stamping. The original user prompt — if the user
   *  pasted from a manual workflow, they may not have one; use a
   *  short marker like "manual_paste" so promptHash is non-empty
   *  and the schema gate accepts the result. */
  userPrompt: string;
}

// =================================================================
// Test seam — mockable runPrompt
// =================================================================
//
// The smoke needs to inject a fake AI provider without touching the
// network or requiring keys. This indirection is the only test
// affordance the handler exposes; production code always calls
// through the default (which delegates to ai.ts's runPrompt).

export interface PromptRunner {
  (prompt: string): Promise<{ text: string; providerUsed: AIProvider }>;
}

let _runner: PromptRunner = (prompt) => runPrompt(prompt);

/** Replace the prompt runner used by generateAnimation. Smoke-only
 *  affordance; pass null to restore the default. */
export function __setPromptRunnerForTesting(
  runner: PromptRunner | null,
): void {
  _runner = runner ?? ((prompt) => runPrompt(prompt));
}

// =================================================================
// generateAnimation — AI-driven path
// =================================================================

export async function generateAnimation(
  opts: GenerateAnimationOptions,
): Promise<GenerateOutcome> {
  const { userPrompt, previousReasons } = opts;

  // 1. Build the final prompt.
  const fullPrompt = buildGenerationPrompt({ userPrompt, previousReasons });

  // 2. Send to the provider. Network errors and "all providers
  //    failed" bubble up as a single provider_error outcome — the
  //    UI shows the error string in the panel; the user can edit
  //    the prompt and retry.
  let providerResult: { text: string; providerUsed: AIProvider };
  try {
    providerResult = await _runner(fullPrompt);
  } catch (err) {
    return {
      kind: "provider_error",
      error: err instanceof Error ? err.message : String(err),
    };
  }

  return await pipelineFromRawText({
    rawText: providerResult.text,
    userPrompt,
    generatedBy: mapProviderToGeneratedBy(providerResult.providerUsed),
  });
}

// =================================================================
// ingestPastedJson — manual paste path
// =================================================================

export async function ingestPastedJson(
  opts: IngestPastedJsonOptions,
): Promise<GenerateOutcome> {
  const { jsonText, userPrompt } = opts;

  return await pipelineFromRawText({
    rawText: jsonText,
    userPrompt: userPrompt || "manual_paste",
    generatedBy: "manual_paste",
  });
}

// =================================================================
// Shared downstream pipeline
// =================================================================

interface PipelineArgs {
  rawText: string;
  userPrompt: string;
  generatedBy: "ai_groq" | "ai_gemini" | "ai_openai" | "manual_paste";
}

async function pipelineFromRawText(
  args: PipelineArgs,
): Promise<GenerateOutcome> {
  const { rawText, userPrompt, generatedBy } = args;

  // 1. Strip code fences. The AI is instructed not to emit them
  //    ("No Markdown code fences. No commentary."), but providers
  //    sometimes do anyway. Strip a single outer ```json…``` or
  //    ```…``` wrapper if present; the schema gate would reject
  //    fenced JSON otherwise and the user would see a confusing
  //    parse_error from a card that's "almost right." This is the
  //    one place where being lenient is unambiguously the right
  //    call — it surfaces real failures (missing fields, scope
  //    leakage) instead of letting fences mask them.
  const cleaned = stripCodeFences(rawText);

  // 2. Parse. Any JSON failure here surfaces as parse_error — the
  //    user sees the raw text in the error panel and can either
  //    edit the prompt (the AI is probably emitting prose) or
  //    try a different provider.
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return {
      kind: "parse_error",
      rawText,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  // 3. Stamp metadata (overwrites any AI-supplied values for
  //    schemaVersion, generatedAt, generatedBy, promptHash, category).
  let stamped: Record<string, unknown>;
  try {
    stamped = await stampMetadata(parsed, { generatedBy, userPrompt });
  } catch (err) {
    // stampMetadata throws on non-object input, which is also a
    // schema-gate failure case (the sanitizer would reject a
    // non-object too). Surface as parse_error for consistency: the
    // user sees raw text + an error message, same UX as JSON failure.
    return {
      kind: "parse_error",
      rawText,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  // 4. Rewrite identifiers — mint a fresh id and rewrite every
  //    reference (top-level field, CSS selectors and keyframes,
  //    HTML data-anim-id attributes). See identifiers.ts for the
  //    full security argument.
  const newId = freshAiId();
  const rewritten = rewriteIdentifiers(stamped, newId);

  // 5. Sanitize. THE security boundary. Any rejection surfaces as
  //    `rejected` with the full reason list; the UI groups them
  //    by gate.
  const result: SanitizerResult = validateAndSanitize(rewritten);
  if (!result.ok) {
    return { kind: "rejected", reasons: result.reasons, rawText };
  }

  return { kind: "success", animation: result.value };
}

// =================================================================
// Utilities
// =================================================================

/** Strip a single outer Markdown code-fence wrapper if present.
 *  Matches ```json\n…\n``` and ```\n…\n``` with optional language
 *  tag and optional surrounding whitespace. Conservative — only
 *  strips when the cleaned content looks fence-wrapped. */
export function stripCodeFences(text: string): string {
  const trimmed = text.trim();
  // Match ```<optional lang>\n<content>\n``` with optional trailing
  // whitespace. The content capture is non-greedy so nested fences
  // (which shouldn't occur, but defence-in-depth) don't get
  // swallowed.
  const fenced = trimmed.match(/^```(?:json|JSON)?\s*\n([\s\S]*?)\n```\s*$/);
  if (fenced) return fenced[1];
  return trimmed;
}

/** Map the runPrompt provider id to the schema's generatedBy union.
 *  Groq and Gemini map directly. OpenRouter and Anthropic don't
 *  have first-class slots in the schema — the schema was locked in
 *  Phase A0 before the ai.ts rotation grew to four providers; for
 *  v0.32 we collapse those to "ai_openai" (a coarse but accurate
 *  proxy: OpenRouter most commonly serves OpenAI-compatible models;
 *  Anthropic is its own provider, but it pattern-matches the same
 *  "third-party hosted model" bucket from the user's perspective).
 *  When the schema bumps to v2 in a future phase, this mapping
 *  becomes 1:1. Until then, this is the right place for the
 *  reconciliation: explicit, audited, single-source-of-truth. */
function mapProviderToGeneratedBy(
  provider: AIProvider,
): "ai_groq" | "ai_gemini" | "ai_openai" | "manual_paste" {
  switch (provider) {
    case "groq":
      return "ai_groq";
    case "gemini":
      return "ai_gemini";
    case "openrouter":
    case "anthropic":
      return "ai_openai";
  }
}
