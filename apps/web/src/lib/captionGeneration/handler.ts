// apps/web/src/lib/captionGeneration/handler.ts
//
// v0.35.0 — Caption + Hashtag Generator: pipeline orchestrator.
//
// Two entry points, one downstream pipeline:
//
//   generateCaption({ piece })
//        ↓ buildCaptionPrompt
//        ↓ runPrompt      (provider rotation, network)
//        ↓ stripCodeFences (defensive — providers sometimes ignore "no fences")
//        ↓ JSON.parse
//        ↓ validateAndShape (light: caption non-empty, hashtags filtered/deduped/capped)
//        ↓ return outcome
//
//   ingestPastedCaption({ jsonText })
//        ↓ stripCodeFences
//        ↓ JSON.parse
//        ↓ validateAndShape
//        ↓ return outcome
//
// Per the spec: NOT Track A. No sanitizer, no security boundary — the
// output is plain text destined for clipboard, not stored state. The
// validation here is "is the shape vaguely right?" not "is this
// trusted to execute?". If the AI returns garbage, the user sees a
// parse_error and clicks Try Again.
//
// Ephemeral. No persistence to piece state, no new piece fields. The
// UI holds the result in component state; switching pieces or
// reloading the tab discards it.

import { runPrompt } from "../ai.js";
import { buildCaptionPrompt } from "./buildPrompt.js";
import type { ContentPiece, AIProvider } from "@reelchain/shared";

// =================================================================
// Public types
// =================================================================

export type CaptionOutcome =
  | { kind: "success"; caption: string; hashtags: string[] }
  | { kind: "parse_error"; rawText: string; error: string }
  | { kind: "provider_error"; error: string };

export interface GenerateCaptionOptions {
  piece: ContentPiece;
}

export interface IngestPastedCaptionOptions {
  jsonText: string;
}

// =================================================================
// Constants — Instagram is the hard-cap reference. Other platforms
// allow longer captions (TikTok 2200, YouTube 5000, LinkedIn 3000)
// but Instagram's 2200 is the strict floor across the set, so we
// truncate at that to guarantee the payload pastes everywhere.
// =================================================================

/** Caption hard ceiling — Instagram's posted-caption character limit. */
const CAPTION_MAX_CHARS = 2200;
/** Per-tag character limit (without the leading #). 40 is well past
 *  any reasonable hashtag length while still excluding obvious AI
 *  hallucinations like sentence-length tags. */
const HASHTAG_MAX_CHARS = 40;
/** Maximum number of hashtags surfaced to the user. Instagram caps
 *  hashtag count at 5 per post/Reel as of December 2025 (platform
 *  policy update — posts with more than 5 hashtags are downweighted
 *  by the spam classifier). YouTube Shorts, TikTok, and LinkedIn have
 *  all converged toward the same 3-5 range as the best-practice
 *  sweet spot in 2026, so 5 is a safe global ceiling across every
 *  platform we target. The old 30-tag stuffing era is dead. */
const HASHTAG_MAX_COUNT = 5;
/** Allowed hashtag character set. Lowercase ASCII letters, digits,
 *  underscore. Matches the prompt instruction in buildPrompt.ts;
 *  Devanagari and other Unicode letters are rejected here, so the
 *  prompt is explicit about ASCII-only to avoid wasted output. */
const HASHTAG_PATTERN = /^[a-z0-9_]{1,40}$/;

// =================================================================
// Test seam — mockable runPrompt
// =================================================================
//
// Mirrors the A4 handler pattern. Smokes inject a fake AI response
// via __setPromptRunnerForTesting; production code uses the default
// (which delegates to ai.ts). Pass null to restore the default.

export interface PromptRunner {
  (prompt: string): Promise<{ text: string; providerUsed: AIProvider }>;
}

let _runner: PromptRunner = (prompt) => runPrompt(prompt);

export function __setPromptRunnerForTesting(
  runner: PromptRunner | null,
): void {
  _runner = runner ?? ((prompt) => runPrompt(prompt));
}

// =================================================================
// generateCaption — AI-driven path
// =================================================================

export async function generateCaption(
  opts: GenerateCaptionOptions,
): Promise<CaptionOutcome> {
  const { piece } = opts;

  // 1. Build the final prompt.
  const fullPrompt = buildCaptionPrompt({ piece });

  // 2. Send to provider. Network errors / "all providers failed" /
  //    "no keys configured" all bubble up as a single provider_error
  //    outcome. The UI shows the error and offers Try Again.
  let providerResult: { text: string };
  try {
    providerResult = await _runner(fullPrompt);
  } catch (err) {
    return {
      kind: "provider_error",
      error: err instanceof Error ? err.message : String(err),
    };
  }

  return pipelineFromRawText(providerResult.text);
}

// =================================================================
// ingestPastedCaption — manual paste path
// =================================================================
//
// User has run their own AI tool (Claude.ai, ChatGPT) outside the
// app, copied the JSON response, and pasted it here. Skip the prompt
// build + provider call; jump straight to the shared parse + shape
// pipeline so success / parse_error render identically to the
// AI-generated path. Synchronous — no async I/O on this path.

export function ingestPastedCaption(
  opts: IngestPastedCaptionOptions,
): CaptionOutcome {
  return pipelineFromRawText(opts.jsonText);
}

// =================================================================
// Shared downstream pipeline
// =================================================================
//
// Pure (no I/O). Synchronous despite being awaited from
// generateCaption — keeps the smoke + ingestPastedCaption call site
// simple. The pipeline is identical for both paths so any divergence
// in behaviour (different success criteria, different validation)
// would be a bug.

function pipelineFromRawText(rawText: string): CaptionOutcome {
  // 1. Strip code fences. The prompt says "no markdown fences" but
  //    providers (especially smaller models) ignore that instruction
  //    a noticeable fraction of the time. Stripping a single outer
  //    ```json…``` or ```…``` wrapper is conservative and matches
  //    the A4 handler's stripCodeFences semantics — only strips
  //    when the content actually looks fence-wrapped.
  const cleaned = stripCodeFences(rawText);

  // 2. Parse. JSON failure → parse_error with the raw text so the
  //    user can debug (often the AI emitted prose like "Here's your
  //    caption:" before the JSON, which fences-strip alone can't
  //    rescue). The UI shows the error message + raw text in a
  //    collapsible block.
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

  // 3. Shape validation. NOT sanitization — just "is this the right
  //    shape?". Mistakes that the spec calls out explicitly:
  //    - caption must be a non-empty string (truncate at 2200)
  //    - hashtags must be an array (filter invalid entries silently,
  //      dedup, cap at 30)
  //    Missing caption or non-array hashtags is parse_error: the AI
  //    returned valid JSON but with wrong shape (e.g. {"error": "..."}
  //    from a refused completion, or {"text": "..."} from a model
  //    that misread the instructions).
  if (typeof parsed !== "object" || parsed === null) {
    return {
      kind: "parse_error",
      rawText,
      error: "Expected a JSON object with caption + hashtags fields",
    };
  }
  const obj = parsed as Record<string, unknown>;

  if (typeof obj.caption !== "string" || obj.caption.trim().length === 0) {
    return {
      kind: "parse_error",
      rawText,
      error: 'Missing or empty "caption" field',
    };
  }
  if (!Array.isArray(obj.hashtags)) {
    return {
      kind: "parse_error",
      rawText,
      error: 'Missing or non-array "hashtags" field',
    };
  }

  // Cleaned caption: truncate at 2200, preserve everything else.
  let caption = obj.caption;
  if (caption.length > CAPTION_MAX_CHARS) {
    caption = caption.slice(0, CAPTION_MAX_CHARS);
  }

  // Cleaned hashtags: strip leading '#' if the AI included it (the
  // prompt says don't, but be lenient), normalize case, filter by
  // pattern, dedup preserving order, cap at 30.
  const hashtags = normalizeHashtagList(obj.hashtags);

  return { kind: "success", caption, hashtags };
}

// =================================================================
// Hashtag helpers — exported for the UI's "+ add hashtag" path
// =================================================================

/** Normalize a single user-typed hashtag input. Strips leading '#'
 *  if present, lowercases, trims. Returns null if the result is
 *  empty or fails the pattern check.
 *
 *  Used by the panel's "+ add hashtag" inline input, so a user
 *  typing "#GoldPrice" or "GoldPrice" both yield "goldprice". A
 *  user typing "mumbai-gold" yields null (dash is invalid) and the
 *  input rejects the add. */
export function normalizeHashtag(raw: string): string | null {
  if (typeof raw !== "string") return null;
  let trimmed = raw.trim();
  if (trimmed.startsWith("#")) trimmed = trimmed.slice(1);
  trimmed = trimmed.toLowerCase();
  if (!HASHTAG_PATTERN.test(trimmed)) return null;
  return trimmed;
}

/** Normalize and clean a list of hashtags coming from the AI. Steps
 *  in order: coerce each to string, normalize via normalizeHashtag
 *  (which handles leading-#, case, pattern), drop nulls (invalid
 *  entries), dedupe preserving order, cap at 30. Exposed mostly for
 *  the smoke; production callers go through pipelineFromRawText. */
export function normalizeHashtagList(input: unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    const tag = typeof raw === "string" ? normalizeHashtag(raw) : null;
    if (!tag) continue;
    if (seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
    if (out.length >= HASHTAG_MAX_COUNT) break;
  }
  return out;
}

// =================================================================
// Clipboard payload formatter — single source of truth
// =================================================================

/** Assemble the exact text written to the clipboard when the user
 *  clicks Copy. Caption, blank line, hashtags joined by space and
 *  each prefixed with '#'.
 *
 *  Format:
 *     {caption}
 *
 *     #tag1 #tag2 #tag3
 *
 *  Empty hashtag list → caption alone, no trailing newlines.
 *  Empty caption → just the hashtag block (degenerate; UI prevents
 *  this state in practice by disabling Copy when caption is empty).
 *
 *  Exported so the smoke can assert the format AND the UI's preview
 *  block uses the same code path — no risk of preview-vs-clipboard
 *  divergence. */
export function formatClipboardPayload(
  caption: string,
  hashtags: string[],
): string {
  const tags = hashtags.map((t) => `#${t}`).join(" ");
  if (!caption && !tags) return "";
  if (!tags) return caption;
  if (!caption) return tags;
  return `${caption}\n\n${tags}`;
}

// =================================================================
// Utilities
// =================================================================

/** Strip a single outer Markdown code-fence wrapper if present.
 *  Matches ```json\n…\n``` and ```\n…\n``` with optional language
 *  tag and optional surrounding whitespace. Inlined from A4's
 *  handler.ts so caption generation has no cross-feature import. */
export function stripCodeFences(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json|JSON)?\s*\n([\s\S]*?)\n```\s*$/);
  if (fenced) return fenced[1];
  return trimmed;
}
