// apps/web/src/lib/aiAnimationGeneration/buildPrompt.ts
//
// v0.32 Phase A4 — Vite entrypoint for prompt assembly.
//
// Loads the template + 3 examples via Vite's `?raw` import suffix
// at build time and delegates to the pure core in assemblePrompt.ts.
// The split exists so the smoke (tsx/Node) can call the pure
// function directly without tripping over `?raw` resolution — tsx
// cannot resolve `?raw` imports out of the box, and adding a
// resolver to the smoke just to load four constant strings would
// be over-engineering.
//
// Re-exports `JSON_SCHEMA_TEXT`, `BuildPromptOptions`,
// `PromptSources`, and `assemblePromptFromSources` from the pure
// core so the rest of the codebase can keep its existing imports
// from this path.

// Vite's `?raw` suffix loads the file as a string at build time.
// Types for these imports come from `vite/client` (referenced in
// apps/web/src/vite-env.d.ts), so no per-import declaration is needed.
import promptTemplateRaw from "../aiAnimationPrompt/PROMPT_TEMPLATE.md?raw";
import exampleSlideStatTrioRaw from "../aiAnimationPrompt/examples/slide-stat-trio.json?raw";
import exampleGoldUnderlineBulletsRaw from "../aiAnimationPrompt/examples/gold-underline-bullets.json?raw";
import exampleStampThudRaw from "../aiAnimationPrompt/examples/stamp-thud.json?raw";

import {
  assemblePromptFromSources,
  type BuildPromptOptions,
} from "./assemblePrompt.js";

// Re-exports so existing import sites (handler.ts, the panel,
// future call sites) stay valid.
export {
  JSON_SCHEMA_TEXT,
  assemblePromptFromSources,
  type BuildPromptOptions,
  type PromptSources,
} from "./assemblePrompt.js";

/** Build the final prompt sent to the AI provider. Reads the template
 *  + examples via Vite's `?raw` imports — production call site.
 *  Smoke tests use `assemblePromptFromSources` directly. */
export function buildGenerationPrompt(opts: BuildPromptOptions): string {
  return assemblePromptFromSources(
    {
      template: promptTemplateRaw as string,
      exampleSlideStatTrio: exampleSlideStatTrioRaw as string,
      exampleGoldUnderlineBullets: exampleGoldUnderlineBulletsRaw as string,
      exampleStampThud: exampleStampThudRaw as string,
    },
    opts,
  );
}
