// v0.16 — Caption Enhancements Parser.
//
// Parses the JSON output of the Phase-3 caption-enhancements planner.
// Same permissive pattern as compositionPlanParser.ts and
// assetPromptsParser.ts. Drop invalid entries with warnings; never
// throw.
//
// Wire format (from buildCaptionEnhancementsPrompt's contract):
//
// ===CAPTION_ENHANCEMENTS_JSON===
// [
//   { "segmentIndex": 0, "emphasis": [false, false, true, false],
//     "split": null },
//   { "segmentIndex": 3, "emphasis": [...],
//     "split": [{ "afterWordIndex": 5, "atRelativeMs": 2400 }] },
//   ...
// ]

const ENHANCEMENTS_DELIMITER = "===CAPTION_ENHANCEMENTS_JSON===";

export interface CaptionEnhancementSplit {
  afterWordIndex: number;
  atRelativeMs: number;
}

export interface CaptionEnhancement {
  segmentIndex: number;
  /** Booleans, length === segment word count. true = emphasized. */
  emphasis: boolean[];
  /** null OR list of split points within the segment. */
  split: CaptionEnhancementSplit[] | null;
}

export interface CaptionEnhancementsParseResult {
  enhancements: CaptionEnhancement[];
  warnings: string[];
}

/**
 * Pull caption-enhancement entries from raw AI output.
 *
 * Same forgiving pipeline as the other Phase-3 parsers.
 */
export function parseCaptionEnhancements(
  rawOutput: unknown,
): CaptionEnhancementsParseResult {
  const warnings: string[] = [];

  if (typeof rawOutput !== "string" || rawOutput.length === 0) {
    return { enhancements: [], warnings: ["Empty AI output"] };
  }

  let body = rawOutput;
  const delimIdx = rawOutput.indexOf(ENHANCEMENTS_DELIMITER);
  if (delimIdx >= 0) {
    body = rawOutput.slice(delimIdx + ENHANCEMENTS_DELIMITER.length);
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
      `Caption-enhancements JSON parse failed: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    return { enhancements: [], warnings };
  }

  if (!Array.isArray(parsed)) {
    warnings.push("Caption-enhancements JSON is not an array");
    return { enhancements: [], warnings };
  }

  const enhancements: CaptionEnhancement[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const raw = parsed[i];
    if (!raw || typeof raw !== "object") {
      warnings.push(`Entry ${i}: not an object`);
      continue;
    }
    const r = raw as Record<string, unknown>;

    const segmentIndex =
      typeof r.segmentIndex === "number" && Number.isInteger(r.segmentIndex)
        ? r.segmentIndex
        : -1;
    if (segmentIndex < 0) {
      warnings.push(`Entry ${i}: invalid segmentIndex`);
      continue;
    }

    if (!Array.isArray(r.emphasis)) {
      warnings.push(
        `Entry ${i} (seg ${segmentIndex}): emphasis is not an array`,
      );
      continue;
    }
    const emphasis: boolean[] = [];
    let emphasisOk = true;
    for (let j = 0; j < r.emphasis.length; j++) {
      const v = r.emphasis[j];
      if (typeof v !== "boolean") {
        warnings.push(
          `Entry ${i} (seg ${segmentIndex}): emphasis[${j}] is not boolean`,
        );
        emphasisOk = false;
        break;
      }
      emphasis.push(v);
    }
    if (!emphasisOk) continue;

    let split: CaptionEnhancementSplit[] | null = null;
    if (r.split !== null && r.split !== undefined) {
      if (!Array.isArray(r.split)) {
        warnings.push(
          `Entry ${i} (seg ${segmentIndex}): split is not null and not an array`,
        );
        continue;
      }
      const splits: CaptionEnhancementSplit[] = [];
      let splitOk = true;
      for (let j = 0; j < r.split.length; j++) {
        const sp = r.split[j];
        if (!sp || typeof sp !== "object") {
          warnings.push(
            `Entry ${i} (seg ${segmentIndex}): split[${j}] is not an object`,
          );
          splitOk = false;
          break;
        }
        const sr = sp as Record<string, unknown>;
        const afterWordIndex =
          typeof sr.afterWordIndex === "number" &&
          Number.isInteger(sr.afterWordIndex) &&
          sr.afterWordIndex >= 0
            ? sr.afterWordIndex
            : -1;
        const atRelativeMs =
          typeof sr.atRelativeMs === "number" && sr.atRelativeMs > 0
            ? Math.round(sr.atRelativeMs)
            : -1;
        if (afterWordIndex < 0 || atRelativeMs < 0) {
          warnings.push(
            `Entry ${i} (seg ${segmentIndex}): split[${j}] has invalid afterWordIndex/atRelativeMs`,
          );
          splitOk = false;
          break;
        }
        splits.push({ afterWordIndex, atRelativeMs });
      }
      if (!splitOk) continue;
      split = splits.length > 0 ? splits : null;
    }

    enhancements.push({ segmentIndex, emphasis, split });
  }

  if (enhancements.length === 0 && parsed.length > 0) {
    warnings.push(
      "Every entry in the caption-enhancements JSON was malformed; falling back",
    );
  }

  return { enhancements, warnings };
}
