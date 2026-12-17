// v0.16 — Asset Prompts Parser.
//
// Parses the JSON output of the Phase-3 asset-prompt planner. Same
// permissive pattern as compositionPlanParser.ts: handle markdown
// fences, missing delimiters, malformed JSON gracefully. Drop
// invalid entries with warnings; never throw.
//
// Wire format (from buildAssetPromptPlannerPrompt's contract):
//
// ===ASSET_PROMPTS_JSON===
// [
//   { "sceneId": "scene-3", "paneSlot": "secondary",
//     "kind": "ai_image", "prompt": "..." },
//   ...
// ]

const PROMPTS_DELIMITER = "===ASSET_PROMPTS_JSON===";

const VALID_PANE_SLOTS = new Set(["primary", "secondary", "tertiary"]);
const VALID_KINDS = new Set([
  "ai_image",
  "ai_video",
  "stock_image",
  "stock_video",
  // v0.28.0f — prompt-target kind for empty anchored_polaroid scenes.
  // Routes downstream into cssAnimationProps.imagePrompt rather than
  // pane-level imagePrompt (the pane itself is css_animation).
  "anchored_polaroid",
]);

export type AssetPromptKind =
  | "ai_image"
  | "ai_video"
  | "stock_image"
  | "stock_video"
  | "anchored_polaroid";

export type AssetPromptPaneSlot = "primary" | "secondary" | "tertiary";

export interface AssetPromptEntry {
  sceneId: string;
  paneSlot: AssetPromptPaneSlot;
  kind: AssetPromptKind;
  prompt: string;
}

export interface AssetPromptsParseResult {
  entries: AssetPromptEntry[];
  warnings: string[];
}

/**
 * Pull asset-prompt entries from raw AI output.
 *
 * Same forgiving pipeline as parseCompositionPlan:
 *   1. Strip the ===ASSET_PROMPTS_JSON=== delimiter if present.
 *   2. Strip ```json/``` markdown fences.
 *   3. Find outermost array brackets, slice to those.
 *   4. JSON.parse with try/catch; empty result on failure.
 *   5. Validate each entry.
 */
export function parseAssetPrompts(rawOutput: unknown): AssetPromptsParseResult {
  const warnings: string[] = [];

  if (typeof rawOutput !== "string" || rawOutput.length === 0) {
    return { entries: [], warnings: ["Empty AI output"] };
  }

  let body = rawOutput;
  const delimIdx = rawOutput.indexOf(PROMPTS_DELIMITER);
  if (delimIdx >= 0) {
    body = rawOutput.slice(delimIdx + PROMPTS_DELIMITER.length);
  }

  body = body
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();

  const firstBracket = body.indexOf("[");
  const lastBracket = body.lastIndexOf("]");
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    body = body.slice(firstBracket, lastBracket + 1);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch (err) {
    warnings.push(
      `Asset-prompts JSON parse failed: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    return { entries: [], warnings };
  }

  if (!Array.isArray(parsed)) {
    warnings.push("Asset-prompts JSON is not an array");
    return { entries: [], warnings };
  }

  const entries: AssetPromptEntry[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const raw = parsed[i];
    if (!raw || typeof raw !== "object") {
      warnings.push(`Entry ${i}: not an object`);
      continue;
    }
    const r = raw as Record<string, unknown>;

    const sceneId = typeof r.sceneId === "string" ? r.sceneId.trim() : "";
    if (!sceneId) {
      warnings.push(`Entry ${i}: missing sceneId`);
      continue;
    }

    const paneSlot = typeof r.paneSlot === "string" ? r.paneSlot : "";
    if (!VALID_PANE_SLOTS.has(paneSlot)) {
      warnings.push(`Entry ${i} (${sceneId}): invalid paneSlot "${paneSlot}"`);
      continue;
    }

    const kind = typeof r.kind === "string" ? r.kind : "";
    if (!VALID_KINDS.has(kind)) {
      warnings.push(`Entry ${i} (${sceneId}): invalid kind "${kind}"`);
      continue;
    }

    const prompt = typeof r.prompt === "string" ? r.prompt.trim() : "";
    if (prompt.length === 0) {
      warnings.push(`Entry ${i} (${sceneId}): empty prompt`);
      continue;
    }

    entries.push({
      sceneId,
      paneSlot: paneSlot as AssetPromptPaneSlot,
      kind: kind as AssetPromptKind,
      prompt,
    });
  }

  if (entries.length === 0 && parsed.length > 0) {
    warnings.push(
      "Every entry in the asset-prompts JSON was malformed; falling back",
    );
  }

  return { entries, warnings };
}
