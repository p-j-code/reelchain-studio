// Utility functions for parsing Claude responses
// UPDATED VERSION with improved parsing and validation

import { generateSceneId } from "./sceneId.js";

/**
 * Parse video ideas from Claude's response
 * Handles various formats including:
 * - ## 1. "Title" format (inline fields)
 * - **1. Title** format
 * - ## 💡 IDEA #1: Title format (table fields - Gold Gyan style)
 * - Markdown table rows | **Field** | Value |
 */
export function parseIdeas(response) {
  if (!response || typeof response !== "string") return [];

  const ideas = [];

  // Split by various numbered/idea patterns
  // Matches: "## 1.", "### 1.", "## 💡 IDEA #1:", "---\n## 1.", "1.", "**1."
  const sections = response.split(
    /(?=(?:^|\n)(?:-{3,}\s*\n)?(?:#{1,3}\s*)?(?:💡\s*)?(?:IDEA\s*#?)?\*{0,2}\d+[\.\):\s])/im
  );

  for (const section of sections) {
    if (!section.trim()) continue;

    // Skip if it's just header/intro text (no numbered item or IDEA marker)
    if (!/(?:IDEA\s*#?\d+|\d+[\.\)])/i.test(section.substring(0, 100)))
      continue;

    const idea = {
      id: ideas.length + 1,
      raw: section.trim(),
    };

    // Check if this section uses table format
    const hasTable =
      /\|\s*\*{0,2}(?:Element|Title|Format|Duration)\*{0,2}\s*\|/i.test(
        section
      );

    if (hasTable) {
      // Parse table-based format (Gold Gyan style)
      parseTableFormat(section, idea);
    } else {
      // Parse inline format (Claude response style)
      parseInlineFormat(section, idea);
    }

    // Only add if we got meaningful content
    if (idea.title && idea.title !== `Idea ${idea.id}`) {
      ideas.push(idea);
    }
  }

  return ideas;
}

/**
 * Parse table-based format like Gold Gyan
 * | Element | Details |
 * | **Title** | "Some Title" |
 */
function parseTableFormat(section, idea) {
  // Extract title from heading: "## 💡 IDEA #1: BIS Hallmark Verification Guide"
  const headingMatch = section.match(
    /^(?:#{1,3}\s*)?(?:💡\s*)?(?:IDEA\s*#?\d+[:\s]+)?(.+?)(?:\n|$)/im
  );
  if (headingMatch) {
    let title = headingMatch[1].trim();
    // Clean up any remaining markers
    title = title
      .replace(/^[:\s]+/, "")
      .replace(/\*+/g, "")
      .trim();
    if (title && title.length > 2) {
      idea.title = title;
    }
  }

  // Parse table rows
  const tableRows =
    section.match(/\|\s*\*{0,2}([^|*]+)\*{0,2}\s*\|\s*([^|]+)\|/gi) || [];

  for (const row of tableRows) {
    const parts = row
      .split("|")
      .map((p) => p.trim())
      .filter((p) => p);
    if (parts.length < 2) continue;

    const field = parts[0].replace(/\*+/g, "").toLowerCase().trim();
    let value = parts[1]
      .replace(/\*+/g, "")
      .replace(/^[""]|[""]$/g, "")
      .trim();

    // Map fields
    switch (field) {
      case "title":
        // Only override if we didn't get a good title from heading
        if (!idea.title || idea.title === `Idea ${idea.id}`) {
          idea.title = value;
        }
        break;
      case "format":
        idea.format = value;
        break;
      case "duration":
        // Handle "45 seconds", "45s", "45"
        const durMatch = value.match(/(\d+)/);
        idea.duration = durMatch ? parseInt(durMatch[1]) : 30;
        break;
      case "hook":
        idea.hook = cleanQuotes(value);
        break;
      case "platform":
        idea.platform = value;
        break;
      case "visual style":
      case "visual":
        idea.visualStyle = value;
        break;
      case "why jewelers share":
      case "why share":
        idea.whyShare = value;
        break;
      case "key learnings":
      case "learnings":
        idea.keyLearnings = value;
        break;
      case "research connection":
        idea.researchConnection = value;
        break;
      // Map to existing fields for compatibility
      case "target segment":
      case "segment":
        idea.targetSegment = value;
        break;
      case "pain point":
      case "pain point addressed":
        idea.painPoint = value;
        break;
      case "feature":
      case "feature highlighted":
        idea.feature = value;
        break;
      case "core message":
      case "message":
        idea.coreMessage = value;
        break;
    }
  }

  // Also check for numbered list items in Key Learnings (often listed as 1. 2. 3.)
  const learningsMatch = section.match(
    /\*{0,2}Key Learnings\*{0,2}\s*\|\s*([^|]+(?:\d+\.[^|]+)*)\|/i
  );
  if (learningsMatch) {
    idea.keyLearnings = learningsMatch[1].trim();
  }

  // Set defaults if not found
  if (!idea.title) idea.title = `Idea ${idea.id}`;
  if (!idea.duration) idea.duration = 30;
}

/**
 * Parse inline format (original Claude response style)
 * **Format:** Problem → Solution
 * **Duration:** 45s
 */
function parseInlineFormat(section, idea) {
  // Extract title - multiple strategies
  let title = "";

  // Strategy 1: Title is in the heading line like ## 1. "Title Here" or ## 1. Title Here
  const headingMatch = section.match(
    /^(?:#{1,3}\s*)?\*{0,2}\d+[\.\)]\s*\*{0,2}\s*[""]?([^""\n]+)[""]?\s*$/m
  );
  if (headingMatch) {
    title = headingMatch[1].trim();
  }

  // Strategy 2: Explicit **Title:** field
  if (!title) {
    const titleFieldMatch = section.match(
      /\*{0,2}Title\*{0,2}[:\s]+[""]?([^""\n]+)[""]?/i
    );
    if (titleFieldMatch) {
      title = titleFieldMatch[1].trim();
    }
  }

  // Strategy 3: First quoted string in the section
  if (!title) {
    const quotedMatch = section.match(/[""]([^""]{10,80})[""]/);
    if (quotedMatch) {
      title = quotedMatch[1].trim();
    }
  }

  idea.title = title.replace(/\*+/g, "").trim() || `Idea ${idea.id}`;

  // Helper function to extract field value with multiple patterns
  const extractField = (fieldNames, section) => {
    const names = Array.isArray(fieldNames) ? fieldNames : [fieldNames];
    for (const name of names) {
      // Pattern 1a: **Field:** value (colon inside asterisks - most common)
      const pattern1a = new RegExp(`\\*{2}${name}:\\*{2}\\s*([^\\n]+)`, "i");
      const match1a = section.match(pattern1a);
      if (match1a) return match1a[1].trim();

      // Pattern 1b: **Field**: value (colon outside asterisks)
      const pattern1b = new RegExp(`\\*{2}${name}\\*{2}:\\s*([^\\n]+)`, "i");
      const match1b = section.match(pattern1b);
      if (match1b) return match1b[1].trim();

      // Pattern 2: *Field:* value
      const pattern2 = new RegExp(`\\*${name}:\\*\\s*([^\\n]+)`, "i");
      const match2 = section.match(pattern2);
      if (match2) return match2[1].trim();

      // Pattern 3: Field: value (no asterisks)
      const pattern3 = new RegExp(`(?:^|\\n)${name}:\\s*([^\\n]+)`, "i");
      const match3 = section.match(pattern3);
      if (match3) return match3[1].trim();
    }
    return "";
  };

  // Extract format (Problem → Solution, Feature Demo, etc.)
  idea.format = extractField("Format", section).replace(/\*+/g, "");

  // Extract duration (15s, 30s, 45s, 60s, "45 seconds")
  const durationStr = extractField("Duration", section);
  const durationMatch = durationStr.match(/(\d+)/);
  idea.duration = durationMatch ? parseInt(durationMatch[1]) : 30;

  // Extract hook - clean up all types of quotes and asterisks
  idea.hook = cleanQuotes(extractField("Hook", section));

  // Extract core message
  idea.coreMessage = extractField(["Core Message", "Message"], section).replace(
    /\*+/g,
    ""
  );

  // Extract target segment
  idea.targetSegment = extractField(
    ["Target Segment", "Segment", "Target"],
    section
  ).replace(/\*+/g, "");

  // Extract platform
  idea.platform = extractField("Platform", section).replace(/\*+/g, "");

  // Extract pain point - handle "Pain Point Addressed:" format
  idea.painPoint = extractField(
    ["Pain Point Addressed", "Pain Point", "Pain"],
    section
  ).replace(/\*+/g, "");

  // Extract feature - handle "Feature Highlighted:" format
  idea.feature = extractField(
    ["Feature Highlighted", "Feature"],
    section
  ).replace(/\*+/g, "");

  // Extract visual style (for Gold Gyan compatibility)
  idea.visualStyle = extractField(["Visual Style", "Visual"], section).replace(
    /\*+/g,
    ""
  );

  // NEW: Extract research connection
  idea.researchConnection = extractField(
    ["Research Connection", "Research Link", "Based On"],
    section
  ).replace(/\*+/g, "");

  // NEW: Extract key learnings
  idea.keyLearnings = extractField(
    ["Key Learnings", "Learnings", "Key Points"],
    section
  ).replace(/\*+/g, "");

  // NEW: Extract why share
  idea.whyShare = extractField(
    ["Why Jewelers Share", "Why Share", "Shareability"],
    section
  ).replace(/\*+/g, "");
}

/**
 * Clean all types of quotes from a string
 */
function cleanQuotes(str) {
  if (!str) return "";
  // Remove all quote types: " (\u0022), ' (\u0027), " (\u201c), " (\u201d), ' (\u2018), ' (\u2019), *
  return str
    .replace(
      /^[\u0022\u0027\u201c\u201d\u2018\u2019*]+|[\u0022\u0027\u201c\u201d\u2018\u2019*]+$/g,
      ""
    )
    .trim();
}

/**
 * Parse storyboard JSON from Claude's response
 * Handles markdown fences, explanatory text, etc.
 * UPDATED: Now includes durationMs, wordCount, pauseCount, animationCues
 */
export function parseStoryboard(response) {
  if (!response || typeof response !== "string") {
    return { success: false, error: "Empty response", data: [] };
  }

  let cleaned = response;

  // Remove markdown code fences
  cleaned = cleaned.replace(/```json\s*/gi, "");
  cleaned = cleaned.replace(/```javascript\s*/gi, "");
  cleaned = cleaned.replace(/```\s*/g, "");

  // Try to find JSON array
  const jsonMatch = cleaned.match(/\[\s*\{[\s\S]*\}\s*\]/);
  if (jsonMatch) {
    cleaned = jsonMatch[0];
  }

  // Clean up common issues
  cleaned = cleaned.trim();

  // Try to parse
  try {
    const parsed = JSON.parse(cleaned);

    if (!Array.isArray(parsed)) {
      return { success: false, error: "Expected JSON array", data: [] };
    }

    // Validate and normalize each scene with ALL required fields
    const normalized = parsed.map((scene, i) => {
      const time = scene.time || scene.timing || `${i * 5}-${(i + 1) * 5}s`;
      const audioSync =
        scene.audioSync || scene.audio_sync || scene.audio || "";

      // Calculate durationMs from time if not provided
      const calculatedDurationMs = parseDurationMs(time);
      const durationMs = scene.durationMs || calculatedDurationMs;

      // Calculate word and pause counts if not provided
      const calculatedWordCount = countWords(audioSync);
      const calculatedPauseCount = countPauses(audioSync);

      // Phase 9.2: v5-shape ingestion. The AI may emit scenes in the Phase
      // 4+ shape with `composition`, `splitConfig`, and `sources[]` and no
      // top-level assetType/assetDetails (those live on sources[0]). We
      // preserve these fields so the downstream migration can use them as
      // the source of truth instead of synthesizing a SOLO from the flat
      // legacy fields.
      const primaryFromSources =
        Array.isArray(scene.sources) && scene.sources.length > 0
          ? scene.sources[0]
          : null;
      const rawAssetType = scene.assetType || scene.asset_type;
      const rawAssetDetails =
        scene.assetDetails || scene.asset_details || scene.details;
      // Derive the legacy-mirror assetType: prefer top-level (normalize it,
      // since v3-shape input may be loosely-cased), else mirror sources[0]
      // verbatim (v5 shape — trust the AI's canonical type, which may be a
      // Phase 5+ type like AI-VIDEO that the legacy normalizer would
      // collapse). The migration re-mirrors from sources[0] anyway when
      // sources is present, so the exact value here only matters for the
      // no-sources path.
      const resolvedAssetType = rawAssetType
        ? normalizeAssetType(rawAssetType)
        : primaryFromSources?.type || "CSS-ANIMATION";
      const resolvedAssetDetails =
        rawAssetDetails || primaryFromSources?.assetDetails || "";

      return {
        scene: scene.scene || i + 1,
        // Phase 7 v7: stable scene id. If the AI already emitted one,
        // preserve it; else generate. Used as the key for fineTunes.scenes
        // so overrides survive split/reorder.
        id: scene.id || generateSceneId(),
        time: time,
        durationMs: durationMs,
        description: scene.description || scene.visual || "",
        assetType: resolvedAssetType,
        assetDetails: resolvedAssetDetails,
        textOverlay:
          scene.textOverlay || scene.text_overlay || scene.text || "",
        transition: scene.transition || "cut",
        audioSync: audioSync,
        // NEW FIELDS
        wordCount: scene.wordCount || calculatedWordCount,
        pauseCount: scene.pauseCount || calculatedPauseCount,
        animationCues:
          scene.animationCues || generateDefaultCues(audioSync, durationMs),
        // Phase 9.2: Conditional spread — only add these keys when the
        // input had them, so v3-flat input produces v3-flat output. The
        // migration treats "key missing" and "key = null/SOLO" identically
        // for composition, and "sources non-array" the same as "no
        // sources", so this stays safe.
        ...(scene.composition !== undefined && {
          composition: scene.composition,
        }),
        ...(scene.splitConfig !== undefined && {
          splitConfig: scene.splitConfig,
        }),
        ...(Array.isArray(scene.sources) && { sources: scene.sources }),
      };
    });

    // Validate sync timing for each scene
    const validationWarnings = [];
    normalized.forEach((scene, i) => {
      const validation = validateSceneSyncInternal(scene);
      if (!validation.isValid) {
        validationWarnings.push(`Scene ${i + 1}: ${validation.suggestion}`);
      }
    });

    return {
      success: true,
      data: normalized,
      error: null,
      warnings: validationWarnings.length > 0 ? validationWarnings : null,
    };
  } catch (e) {
    // Try to fix common JSON issues
    try {
      // Fix trailing commas
      let fixed = cleaned.replace(/,\s*([}\]])/g, "$1");
      // Fix single quotes
      fixed = fixed.replace(/'/g, '"');
      // Fix unquoted keys
      fixed = fixed.replace(
        /(\{|\,)\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g,
        '$1"$2":'
      );

      const parsed = JSON.parse(fixed);
      if (Array.isArray(parsed)) {
        // Re-run normalization on fixed JSON
        const normalized = parsed.map((scene, i) => {
          const time = scene.time || scene.timing || `${i * 5}-${(i + 1) * 5}s`;
          const audioSync =
            scene.audioSync || scene.audio_sync || scene.audio || "";
          const durationMs = scene.durationMs || parseDurationMs(time);

          // Phase 9.2: Mirror the main-branch logic so the JSON-repair
          // rescue path doesn't silently drop composition fields either.
          const primaryFromSources =
            Array.isArray(scene.sources) && scene.sources.length > 0
              ? scene.sources[0]
              : null;
          const rawAssetType = scene.assetType || scene.asset_type;
          const rawAssetDetails =
            scene.assetDetails || scene.asset_details || scene.details;
          const resolvedAssetType = rawAssetType
            ? normalizeAssetType(rawAssetType)
            : primaryFromSources?.type || "CSS-ANIMATION";
          const resolvedAssetDetails =
            rawAssetDetails || primaryFromSources?.assetDetails || "";

          return {
            scene: scene.scene || i + 1,
            id: scene.id || generateSceneId(),
            time: time,
            durationMs: durationMs,
            description: scene.description || scene.visual || "",
            assetType: resolvedAssetType,
            assetDetails: resolvedAssetDetails,
            textOverlay:
              scene.textOverlay || scene.text_overlay || scene.text || "",
            transition: scene.transition || "cut",
            audioSync: audioSync,
            wordCount: scene.wordCount || countWords(audioSync),
            pauseCount: scene.pauseCount || countPauses(audioSync),
            animationCues: scene.animationCues || [],
            ...(scene.composition !== undefined && {
              composition: scene.composition,
            }),
            ...(scene.splitConfig !== undefined && {
              splitConfig: scene.splitConfig,
            }),
            ...(Array.isArray(scene.sources) && { sources: scene.sources }),
          };
        });
        return { success: true, data: normalized, error: null };
      }
    } catch (e2) {
      // Ignore
    }

    return {
      success: false,
      error: `JSON parse error: ${e.message}. Make sure to paste only the JSON array.`,
      data: [],
    };
  }
}

/**
 * Parse duration from time string to milliseconds
 * @param {string} timeStr - Time string like "3-8s"
 * @returns {number} Duration in milliseconds
 */
function parseDurationMs(timeStr) {
  if (!timeStr) return 5000;
  const match = timeStr.match(/(\d+)-(\d+)/);
  if (match) {
    return (parseInt(match[2]) - parseInt(match[1])) * 1000;
  }
  // Try single number format like "5s"
  const singleMatch = timeStr.match(/(\d+)s?/);
  if (singleMatch) {
    return parseInt(singleMatch[1]) * 1000;
  }
  return 5000;
}

/**
 * Count words in audioSync (excluding pause markers)
 * @param {string} audioSync - The voiceover text
 * @returns {number} Word count
 */
function countWords(audioSync) {
  if (!audioSync) return 0;
  return audioSync.split(/\s+/).filter((w) => w && w !== "..." && w !== "…")
    .length;
}

/**
 * Count pause markers in audioSync
 * @param {string} audioSync - The voiceover text
 * @returns {number} Pause count
 */
function countPauses(audioSync) {
  if (!audioSync) return 0;
  return (audioSync.match(/\.{3}|…/g) || []).length;
}

/**
 * Generate default animation cues from audioSync
 * @param {string} audioSync - The voiceover text
 * @param {number} durationMs - Total duration in milliseconds
 * @returns {array} Array of animation cues
 */
function generateDefaultCues(audioSync, durationMs) {
  if (!audioSync) {
    return [
      { timeMs: 0, action: "Animation starts" },
      { timeMs: Math.round(durationMs * 0.8), action: "Hold final state" },
    ];
  }

  const MS_PER_WORD = 400;
  const PAUSE_MS = 300;

  const phrases = audioSync.split(/\s*\.{3}\s*|\s*…\s*/);
  const cues = [];
  let currentTime = 0;

  phrases.forEach((phrase, index) => {
    if (!phrase.trim()) return;

    const words = phrase
      .trim()
      .split(/\s+/)
      .filter((w) => w);
    const wordCount = words.length;
    const phraseDuration = wordCount * MS_PER_WORD;

    cues.push({
      timeMs: currentTime,
      action: `Phrase ${index + 1}: "${phrase.trim().substring(0, 30)}${
        phrase.length > 30 ? "..." : ""
      }"`,
    });

    currentTime += phraseDuration + PAUSE_MS;
  });

  // Add final hold
  cues.push({
    timeMs: Math.min(currentTime, durationMs - 500),
    action: "Hold final state",
  });

  return cues;
}

/**
 * Internal validation of scene sync
 */
function validateSceneSyncInternal(scene) {
  const MS_PER_WORD = 400;
  const PAUSE_MS = 300;

  const expectedMs =
    scene.wordCount * MS_PER_WORD + scene.pauseCount * PAUSE_MS;
  const actualMs = scene.durationMs;
  const difference = Math.abs(expectedMs - actualMs);

  const isValid = difference <= 500; // 500ms tolerance

  let suggestion = null;
  if (!isValid) {
    if (expectedMs > actualMs) {
      suggestion = `Scene too short. Add ${
        Math.round(((expectedMs - actualMs) / 1000) * 10) / 10
      }s or reduce ${Math.ceil((expectedMs - actualMs) / 400)} words.`;
    } else {
      suggestion = `Scene too long. Remove ${
        Math.round(((actualMs - expectedMs) / 1000) * 10) / 10
      }s or add ${Math.ceil((actualMs - expectedMs) / 400)} words.`;
    }
  }

  return { isValid, expectedMs, actualMs, difference, suggestion };
}

/**
 * Normalize asset type string to standard format
 */
function normalizeAssetType(type) {
  if (!type) return "CSS-ANIMATION";
  const normalized = type.toUpperCase().replace(/[\s_]+/g, "-");
  const valid = [
    "CSS-ANIMATION",
    "AI-IMAGE",
    "SCREEN-RECORD",
    "HUMAN-FOOTAGE",
    "STATIC-GRAPHIC",
    "B-ROLL",
  ];
  return valid.includes(normalized) ? normalized : "CSS-ANIMATION";
}

/**
 * Extract voiceover text from script table
 * UPDATED: More flexible column detection
 */
export function extractVoiceover(script) {
  if (!script || typeof script !== "string") return "";

  const lines = script.split("\n");
  const audioLines = [];
  let audioColumnIndex = -1;

  for (const line of lines) {
    // Try table format first: | TIME | VISUAL | AUDIO | TEXT |
    if (line.includes("|")) {
      const parts = line.split("|").map((p) => p.trim());

      // Detect header row and find audio column
      if (
        parts.some((p) =>
          /^(time|visual|audio|voiceover|vo|text|on-screen)/i.test(p)
        )
      ) {
        // Find the audio/voiceover column index
        audioColumnIndex = parts.findIndex(
          (p) =>
            /^(audio|voiceover|vo)$/i.test(p) ||
            /voiceover/i.test(p) ||
            /^vo$/i.test(p)
        );
        continue;
      }

      // Skip separator row
      if (parts.every((p) => /^[-:]+$/.test(p) || p === "")) {
        continue;
      }

      // Extract audio from detected column or try common positions
      if (parts.length >= 3) {
        let audio = "";

        // Use detected column index if available
        if (audioColumnIndex > 0 && audioColumnIndex < parts.length) {
          audio = parts[audioColumnIndex];
        } else {
          // Fallback: try column 3 (index 2) or 4 (index 3)
          audio = parts[2] || parts[3] || "";
        }

        if (audio && audio !== "-" && audio.length > 2) {
          // Clean up
          audio = audio
            .replace(/^["'""'']+|["'""'']+$/g, "") // Remove all quote types
            .replace(/\[.*?\]/g, "") // Remove [PAUSE] markers for extraction
            .trim();

          // Skip if it looks like a header or visual description
          if (audio && !/^(audio|vo|voiceover|visual|scene)/i.test(audio)) {
            audioLines.push(audio);
          }
        }
      }
    }
  }

  // If table parsing didn't work, try to find quoted dialogue
  if (audioLines.length === 0) {
    // Look for patterns like: | 0-3s | ... | "Dialogue here" | ...
    const quotedInTable = script.match(/\|\s*[""]([^""]+)[""]\s*\|/g);
    if (quotedInTable) {
      audioLines.push(
        ...quotedInTable.map((q) =>
          q
            .replace(/\|/g, "")
            .replace(/["'""'']+/g, "")
            .trim()
        )
      );
    }
  }

  // Still nothing? Try any quoted text
  if (audioLines.length === 0) {
    const quotes = script.match(/[""]([^""]{10,})[""]/g);
    if (quotes) {
      audioLines.push(...quotes.map((q) => q.replace(/["'""'']+/g, "").trim()));
    }
  }

  // Format with pauses between sections
  return audioLines.join("\n\n... ");
}

/**
 * Parse script table into structured format
 */
// v0.6.1: parseScriptTable was rewritten as a robust CSV+pipe parser
// in ./parseScriptTable.js. The signature changed from `(text) → rows[]`
// (each row a flat object keyed by header name) to `(text) → { lines,
// errors, method }`. ScriptStep updated to consume the new shape.
//
// Re-exported here so existing `import { parseScriptTable } from
// "@reelchain/shared"` keeps working.
export {
  parseScriptTable,
  parseScriptFlexible,
} from "./parseScriptTable.js";

/**
 * Map format ID to format name
 */
export function formatIdToName(id) {
  const map = {
    "problem-solution": "Problem → Solution",
    "feature-demo": "Feature Demo",
    "before-after": "Before/After",
    testimonial: "Testimonial Style",
    listicle: "5 Reasons Why",
    "day-in-life": "Day in Life",
    "explainer-reel": "Explainer Reel",
    "myth-vs-fact": "Myth vs Fact",
    "educational-video": "Educational Video",
    carousel: "Carousel",
    "infographic-carousel": "Infographic Carousel",
  };
  return map[id?.toLowerCase()?.replace(/\s+/g, "-")] || id;
}

/**
 * Map platform ID to display name
 */
export function platformToName(id) {
  const map = {
    "youtube-shorts": "YouTube Shorts",
    "instagram-reels": "Instagram Reels",
    "instagram-carousel": "Instagram Carousel",
    linkedin: "LinkedIn",
    whatsapp: "WhatsApp Status",
    "whatsapp-status": "WhatsApp Status",
    pinterest: "Pinterest",
  };
  return map[id?.toLowerCase()?.replace(/\s+/g, "-")] || id;
}

/**
 * Copy text to clipboard with fallback for non-secure contexts (LAN IPs,
 * older browsers). Returns true if the copy actually succeeded.
 *
 * Strategy:
 *   1. Modern path: navigator.clipboard.writeText (HTTPS / strict localhost)
 *   2. Legacy path: hidden textarea + document.execCommand("copy")
 *      - Made readonly + contenteditable to handle iOS Safari quirks
 *      - Saves/restores selection so we don't disrupt user's existing one
 */
export async function copyToClipboard(text) {
  // Modern path
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {
    // fall through to legacy path
  }

  // Legacy path
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  // Position offscreen but rendered (display:none would prevent selection)
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "0";
  textarea.style.width = "1px";
  textarea.style.height = "1px";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.appendChild(textarea);

  // Save the user's existing selection so we can restore it after
  const prevSelection = document.getSelection();
  const savedRange =
    prevSelection && prevSelection.rangeCount > 0
      ? prevSelection.getRangeAt(0)
      : null;

  let succeeded = false;
  try {
    textarea.select();
    textarea.setSelectionRange(0, text.length); // iOS needs explicit range
    succeeded = document.execCommand("copy");
  } catch (_) {
    succeeded = false;
  } finally {
    document.body.removeChild(textarea);
    if (savedRange && prevSelection) {
      prevSelection.removeAllRanges();
      prevSelection.addRange(savedRange);
    }
  }
  return succeeded;
}

// ============================================================================
// EXPORTED SYNC UTILITIES (for use in components)
// ============================================================================

/**
 * Calculate expected duration from audioSync text
 * @param {string} audioSync - The voiceover text
 * @returns {object} { wordCount, pauseCount, expectedMs, expectedSeconds }
 */
export const calculateSyncTiming = (audioSync) => {
  if (!audioSync)
    return { wordCount: 0, pauseCount: 0, expectedMs: 0, expectedSeconds: 0 };

  const MS_PER_WORD = 400; // 2.5 words per second
  const PAUSE_MS = 300; // 300ms per "..."

  const wordCount = countWords(audioSync);
  const pauseCount = countPauses(audioSync);
  const expectedMs = wordCount * MS_PER_WORD + pauseCount * PAUSE_MS;

  return {
    wordCount,
    pauseCount,
    expectedMs,
    expectedSeconds: expectedMs / 1000,
  };
};

/**
 * Parse time string to get duration in ms
 * @param {string} timeStr - Time string like "3-8s"
 * @returns {object} { startMs, endMs, durationMs }
 */
export const parseSceneTime = (timeStr) => {
  if (!timeStr) return { startMs: 0, endMs: 5000, durationMs: 5000 };

  // Phase 9.5 (expanded) — decimal-safe (e.g. "48.5-54.5s" → 6000ms).
  // Integer-only regex /(\d+)-(\d+)/ was mismatching decimal ranges.
  const match = timeStr.match(/([\d.]+)\s*-\s*([\d.]+)/);
  if (match) {
    const startMs = parseFloat(match[1]) * 1000;
    const endMs = parseFloat(match[2]) * 1000;
    return { startMs, endMs, durationMs: endMs - startMs };
  }
  return { startMs: 0, endMs: 5000, durationMs: 5000 };
};

/**
 * Break audioSync into timed phrases
 * @param {string} audioSync - The voiceover text
 * @param {number} durationMs - Total duration in milliseconds
 * @returns {array} Array of { text, startMs, endMs, wordCount }
 */
export const getPhraseTimeline = (audioSync, durationMs) => {
  if (!audioSync) return [];

  const MS_PER_WORD = 400;
  const PAUSE_MS = 300;

  const rawPhrases = audioSync.split(/\s*\.{3}\s*|\s*…\s*/);
  const phrases = [];
  let currentTime = 0;

  rawPhrases.forEach((phrase, index) => {
    if (!phrase.trim()) return;

    const words = phrase
      .trim()
      .split(/\s+/)
      .filter((w) => w);
    const wordCount = words.length;
    const phraseDuration = wordCount * MS_PER_WORD;

    phrases.push({
      index: index + 1,
      text: phrase.trim(),
      wordCount,
      startMs: currentTime,
      endMs: currentTime + phraseDuration,
    });

    currentTime += phraseDuration + PAUSE_MS;
  });

  // Scale to fit exact duration if needed
  const calculatedTotal = currentTime - PAUSE_MS;
  if (calculatedTotal > 0 && durationMs > 0) {
    const scale = durationMs / calculatedTotal;
    phrases.forEach((p) => {
      p.startMs = Math.round(p.startMs * scale);
      p.endMs = Math.round(p.endMs * scale);
    });
  }

  return phrases;
};

/**
 * Validate sync between audio timing and scene duration
 * @param {object} scene - Scene object with audioSync and durationMs/time
 * @returns {object} { isValid, expectedMs, actualMs, difference, suggestion }
 */
export const validateSceneSync = (scene) => {
  const { expectedMs } = calculateSyncTiming(scene.audioSync);
  const { durationMs } = parseSceneTime(scene.time);
  const actualMs = scene.durationMs || durationMs;
  const difference = Math.abs(expectedMs - actualMs);

  const isValid = difference <= 500; // 500ms tolerance

  let suggestion = null;
  if (!isValid) {
    if (expectedMs > actualMs) {
      suggestion = `Scene too short. Add ${
        Math.round(((expectedMs - actualMs) / 1000) * 10) / 10
      }s or reduce ${Math.ceil((expectedMs - actualMs) / 400)} words.`;
    } else {
      suggestion = `Scene too long. Remove ${
        Math.round(((actualMs - expectedMs) / 1000) * 10) / 10
      }s or add ${Math.ceil((actualMs - expectedMs) / 400)} words.`;
    }
  }

  return {
    isValid,
    expectedMs,
    actualMs,
    difference,
    suggestion,
  };
};

/**
 * Format milliseconds to readable time string
 * @param {number} ms - Milliseconds
 * @returns {string} Formatted time like "2.5s" or "1:30"
 */
export const formatMs = (ms) => {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  const mins = Math.floor(ms / 60000);
  const secs = Math.round((ms % 60000) / 1000);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
};

/**
 * Validate entire storyboard for timing consistency
 * @param {array} storyboard - Array of scene objects
 * @param {number} targetDuration - Expected total duration in seconds
 * @returns {object} { isValid, totalMs, targetMs, scenes: [...validations] }
 */
export const validateStoryboard = (storyboard, targetDuration) => {
  if (!storyboard || storyboard.length === 0) {
    return { isValid: false, error: "Empty storyboard", scenes: [] };
  }

  const targetMs = targetDuration * 1000;
  let totalMs = 0;
  const sceneValidations = [];

  storyboard.forEach((scene, i) => {
    const validation = validateSceneSync(scene);
    totalMs += scene.durationMs || parseSceneTime(scene.time).durationMs;
    sceneValidations.push({
      scene: i + 1,
      ...validation,
    });
  });

  const durationDiff = Math.abs(totalMs - targetMs);
  const isValid =
    durationDiff <= 1000 && sceneValidations.every((v) => v.isValid);

  return {
    isValid,
    totalMs,
    targetMs,
    durationDiff,
    scenes: sceneValidations,
    suggestion:
      durationDiff > 1000
        ? `Total duration (${formatMs(
            totalMs
          )}) differs from target (${formatMs(targetMs)}) by ${formatMs(
            durationDiff
          )}`
        : null,
  };
};
