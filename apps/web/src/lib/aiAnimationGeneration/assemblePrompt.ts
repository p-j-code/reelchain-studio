// apps/web/src/lib/aiAnimationGeneration/assemblePrompt.ts
//
// v0.32 Phase A4 — Pure prompt-assembly core (no Vite imports).
//
// Separated from buildPrompt.ts because that file uses Vite's
// `?raw` import suffix to load the template + examples at build
// time, which tsx/Node cannot resolve directly. The smoke imports
// THIS file (not buildPrompt.ts) and feeds it sources read via
// readFileSync — same function, same behaviour, but loadable
// outside the Vite bundler.
//
// buildPrompt.ts is the production entrypoint and re-exports the
// PromptSources type + assemblePromptFromSources + JSON_SCHEMA_TEXT
// from here, so React app code keeps importing from buildPrompt.ts
// (which adds the `?raw` source resolution on top).

import type { ValidationReason } from "@reelchain/shared";

// =================================================================
// Hand-authored schema text
// =================================================================

export const JSON_SCHEMA_TEXT = `{
  "schemaVersion": 1,                   // literal 1
  "id": "ai_<12 lowercase alphanum>",   // /^ai_[a-z0-9]{12}$/
  "label": "<1..40 chars>",
  "description": "<1..120 chars>",
  "generatedAt": "<ISO 8601 timestamp>",
  "generatedBy": "ai_groq" | "ai_gemini" | "ai_openai" | "manual_paste",
  "promptHash": "<12 lowercase hex>",   // /^[a-f0-9]{12}$/, same as id suffix
  "category": "ai-generated",           // literal
  "supportedLooks": ["editorial" | "poster" | "mono-card" | "dark-frame" | "soft-grain", ...],
                                        // min 1; "editorial" is the universal default
  "formatVersions": ["v27" | "v28" | "v29", ...],
                                        // min 1; "v29" is the cookbook era and the safe default
  "recommendedCompositions": [<composition-id>, ...],  // optional
  "props": {
    "schema": [                         // max 10 entries
      {
        "name": "<identifier>",         // /^[a-zA-Z][a-zA-Z0-9_]*$/
        "type": "string" | "string[]" | "number" | "boolean",
        "required": true | false,
        "maxLen": <int>,                // optional; max char count or array length
        "minLen": <int>,                // optional; min char count or array length
        "defaultValue": <any>           // optional; informational only
      }
    ],
    "default": { "<name>": <value>, ... }
                                        // every required entry must appear here
                                        // with a value of the matching type and within
                                        // declared maxLen / minLen
  },
  "html": "<template string>",          // ≤ 5000 chars, allow-listed tags + Mustache-lite
  "css": "<scoped css string>"          // ≤ 10000 chars, scoped to [data-anim-id="<id>"]
                                        // and @keyframes ai-<hash>-<name>
}`;

// =================================================================
// Public types + function
// =================================================================

export interface BuildPromptOptions {
  /** Raw user text. NOT escaped or sanitised — this string lands
   *  verbatim in the prompt body. */
  userPrompt: string;

  /** Optional feedback from a previous failed attempt. */
  previousReasons?: ReadonlyArray<ValidationReason>;
}

export interface PromptSources {
  /** PROMPT_TEMPLATE.md body, raw (HTML comment header still
   *  present — assemblePromptFromSources strips it). */
  template: string;
  exampleSlideStatTrio: string;
  exampleGoldUnderlineBullets: string;
  exampleStampThud: string;
}

/** Pure assembly. No I/O. The smoke calls this directly with
 *  readFileSync outputs; the production entrypoint in buildPrompt.ts
 *  wraps it with `?raw` imports. */
export function assemblePromptFromSources(
  sources: PromptSources,
  opts: BuildPromptOptions,
): string {
  const { userPrompt, previousReasons } = opts;

  const templateBody = stripLeadingHtmlComment(sources.template);

  const examplesBody = [
    `// example 1 — slide-stat-trio (rise/stagger, 3-card grid)`,
    sources.exampleSlideStatTrio,
    ``,
    `// example 2 — gold-underline-bullets (sequential pseudo-element bars, bullet list)`,
    sources.exampleGoldUnderlineBullets,
    ``,
    `// example 3 — stamp-thud (composite drop+rotate+shake, single word)`,
    sources.exampleStampThud,
  ].join("\n");

  // String.replace replaces only the first occurrence by design —
  // each placeholder appears exactly once in the template.
  let assembled = templateBody;
  assembled = assembled.replace("<<<JSON_SCHEMA>>>", JSON_SCHEMA_TEXT);
  assembled = assembled.replace("<<<3_FEW_SHOT_EXAMPLES>>>", examplesBody);
  assembled = assembled.replace("<<<USER_PROMPT>>>", userPrompt);

  // Optional "previous attempt failed" feedback block. Appended at
  // the very end so it's the last thing the AI reads.
  if (previousReasons && previousReasons.length > 0) {
    assembled += `\n\n---\n\nPREVIOUS ATTEMPT FAILED FOR THESE REASONS:\n`;
    for (const r of previousReasons) {
      assembled += `- ${r.code}: ${r.detail}\n`;
    }
    assembled += `\nGenerate a new animation that fixes these issues while keeping the spirit of the user's prompt above.\n`;
  }

  if (assembled.length > 64 * 1024) {
    throw new Error(
      `Assembled generation prompt exceeded 64KB (${assembled.length} chars). ` +
        `This indicates a build-time regression in the template or examples.`,
    );
  }

  return assembled;
}

/** Strip the leading HTML comment block from PROMPT_TEMPLATE.md. */
function stripLeadingHtmlComment(text: string): string {
  const match = text.match(/<!--[\s\S]*?-->/);
  if (!match || match.index === undefined) return text;
  return text.slice(match.index + match[0].length).replace(/^\s+/, "");
}
