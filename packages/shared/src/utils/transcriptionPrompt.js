// v0.13 — Master video transcription prompt + parser.
//
// Why this exists
// ───────────────
// Today, AssembleStep uses scene.durationSec values from the
// SCRIPT step (Step 5 — the user's planned timing) and burns them
// into the assembler prompt as scene boundaries. But after the
// user actually shoots and uploads the master video in Step 7,
// the real spoken timing rarely matches the script:
//
//   - the creator pauses, ad-libs, repeats a phrase
//   - some scenes run long, others run short
//   - the AI burns captions at PLANNED times, not REAL times
//
// Result: captions appear before/after the matching audio. Looks
// out of sync — the #1 quality bug for a v0.6+ reel.
//
// What this fixes
// ───────────────
// Three pieces:
//
// 1. buildTranscriptionPrompt(piece) — copy-pasteable prompt for the
//    user to send to a multimodal AI chat (Claude.ai supports audio
//    uploads, ChatGPT supports audio, Gemini supports audio). They
//    upload their master video alongside the prompt and paste the
//    AI's JSON response back.
//
// 2. parseTranscriptResponse(rawAi) — defensive parser for the AI's
//    JSON. Tolerant of fences, prose, missing fields. Returns
//    TranscriptSegment[].
//
// 3. alignScenesToTranscript(scenes, transcript) — the magic step.
//    Maps each script scene onto the transcript segment(s) that
//    cover its content, then re-times the scene to match. The
//    scene structure (treatments, asset slots) is preserved; only
//    durationSec and captionText change.
//
// Free-tier path (no API key)
// ───────────────────────────
// User clicks "Transcribe master video" in the new Transcription
// section of AssetsStep. Sees the prompt + a copy button. Opens
// Claude.ai / ChatGPT / Gemini in another tab, uploads the master
// video, pastes the prompt, copies the JSON, pastes back into a
// textarea, clicks "Apply transcript". Done. No setup.
//
// Auto path (with Groq API key — free tier)
// ─────────────────────────────────────────
// Groq has a free Whisper endpoint:
//   POST https://api.groq.com/openai/v1/audio/transcriptions
//   model: "whisper-large-v3-turbo"
//   response_format: "verbose_json"
//   timestamp_granularities: ["segment"]
//
// Returns segments with start/end times in seconds. The
// transcribeWithGroq() helper below wraps that. Hook it up if a
// Groq key is in the keys store; otherwise fall back to the
// copy/paste prompt.

/**
 * @typedef {Object} TranscriptSegment
 * @property {number} startMs
 * @property {number} endMs
 * @property {string} text
 */

/**
 * Build a copy-pasteable prompt the user can send to a multimodal
 * AI chat (with their master video uploaded as an attachment).
 *
 * @param {object} piece  ContentPiece — used for the language hint
 *                        (Hinglish vs English vs Hindi, derived
 *                        from creator profile if present).
 * @returns {string}
 */
export function buildTranscriptionPrompt(piece) {
  // Derive a language hint. We check the piece's creator profile if
  // surfaced; otherwise default to "the original spoken language —
  // Hinglish, English, or Hindi" since those are Reelchain's primary
  // creator audiences.
  const langHint =
    typeof piece?.languageHint === "string" && piece.languageHint.length > 0
      ? piece.languageHint
      : "the original spoken language (Hinglish, English, or Hindi — keep code-switched words in their original form, do not translate)";

  return `Transcribe the audio of the video I just uploaded with timestamps.

Return ONLY a JSON object — no markdown, no commentary, no \`\`\`json fences.
The very first character of your response must be { and the last character must be }.

Here is the EXACT shape you must output (this is the format my parser expects):

{
  "language": "hi-en",
  "segments": [
    { "start": 0.00, "end": 2.15, "text": "Diamond likha hai? Illegal bhi ho sakta hai." },
    { "start": 2.15, "end": 5.40, "text": "2026 ke baad India ke rule change ho gaye." },
    { "start": 5.40, "end": 8.20, "text": "Aaj main aapko teen tricks batata hoon." }
  ]
}

Rules
═════

✓ Field names must be exactly: "language", "segments", "start", "end", "text".
✓ "start" and "end" are floating-point seconds from t=0, two decimal places.
✓ Each segment is one natural utterance — sentence, clause, or short phrase.
  Aim for 1.5–4 seconds per segment.
✓ Adjacent segments touch: segment N's "end" equals segment N+1's "start".
  No gaps, no overlaps. Pauses become part of the next segment.
✓ Transcribe in ${langHint}. Do not translate code-switched words.
✓ Punctuate naturally — periods, commas, question marks. No emojis.
✓ If a word is unclear, write [unclear] in its place. Don't guess.

✗ DO NOT wrap your output in \`\`\`json or any other code fence.
✗ DO NOT write "Here is the transcript:" or any preamble.
✗ DO NOT add an explanation after the JSON.
✗ DO NOT use field names like "startSec", "startMs", "begin", "offset" —
  use exactly "start" and "end" as shown.
✗ DO NOT include speaker labels.

Your entire response is a single JSON object. Start with { and end with }.
`;
}

// ─────────────────────────────────────────────────────────────────
// Parser
// ─────────────────────────────────────────────────────────────────

/**
 * Parse the AI's transcription response into TranscriptSegment[].
 * Tolerant of fences, leading/trailing prose, schema deviations, and
 * many wrapper / field-name variants real LLMs emit:
 *   - markdown ```json fences (any language tag)
 *   - <json>...</json> XML wrappers
 *   - "Here is the transcript:" preambles
 *   - top-level array (Whisper-native: [{start, end, text}, ...])
 *   - wrapper keys: result / transcript / data / output / response
 *   - field names: start/end, startSec/endSec, startMs/endMs, begin/finish,
 *     t_start/t_end, offset/duration (offset+duration converted)
 *   - text field aliases: text, content, speech, transcript, value
 *   - string-typed numbers ("1.5" instead of 1.5)
 *   - JSON line comments (// ...)
 *   - trailing commas
 *   - smart quotes
 *
 * @param {unknown} rawAi
 * @returns {{ segments: TranscriptSegment[], language: string | null, warnings: string[] }}
 */
export function parseTranscriptResponse(rawAi) {
  const warnings = [];
  if (typeof rawAi !== "string" || rawAi.trim().length === 0) {
    return { segments: [], language: null, warnings: ["Empty input"] };
  }

  // ── 1. Strip wrappers (fences, XML tags, "here is the transcript" prose) ──
  let cleaned = rawAi.trim();
  cleaned = cleaned.replace(/^```[a-zA-Z]*\s*\n?/i, "");
  cleaned = cleaned.replace(/\n?```\s*$/i, "");
  cleaned = cleaned.replace(/^<\/?[a-zA-Z]+[^>]*>\s*/i, "");
  cleaned = cleaned.replace(/\s*<\/[a-zA-Z]+>\s*$/i, "");

  // Smart quotes → straight quotes (some AIs emit these in JSON, breaking parse).
  cleaned = cleaned
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'");

  // ── 2. Locate the JSON: prefer object {…}, accept top-level array […]. ──
  const objStart = cleaned.indexOf("{");
  const arrStart = cleaned.indexOf("[");
  let jsonText;
  if (arrStart !== -1 && (objStart === -1 || arrStart < objStart)) {
    // Top-level array (Whisper-native shape).
    const arrEnd = findMatchingBracket(cleaned, arrStart, "[", "]");
    if (arrEnd === -1) {
      return {
        segments: [],
        language: null,
        warnings: ["JSON array had no closing ]"],
      };
    }
    jsonText = cleaned.slice(arrStart, arrEnd + 1);
  } else if (objStart !== -1) {
    const objEnd = findMatchingBrace(cleaned, objStart);
    if (objEnd === -1) {
      return {
        segments: [],
        language: null,
        warnings: ["JSON object had no closing }"],
      };
    }
    jsonText = cleaned.slice(objStart, objEnd + 1);
  } else {
    return { segments: [], language: null, warnings: ["No JSON found"] };
  }

  // ── 3. Strip JSON-incompatible artifacts (line comments, trailing commas) ──
  jsonText = stripJsonComments(jsonText);
  jsonText = stripTrailingCommas(jsonText);

  // ── 4. Parse ──
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (e) {
    return {
      segments: [],
      language: null,
      warnings: [
        `JSON parse failed: ${e instanceof Error ? e.message : String(e)}`,
      ],
    };
  }

  // ── 5. Unwrap common wrapper keys (result/transcript/data/output/response). ──
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    for (const wrap of ["result", "transcript", "data", "output", "response"]) {
      if (
        parsed[wrap] &&
        (Array.isArray(parsed[wrap]) || typeof parsed[wrap] === "object")
      ) {
        parsed = parsed[wrap];
        break;
      }
    }
  }

  // ── 6. Pull language + segments. ──
  let language = null;
  let segArr;
  if (Array.isArray(parsed)) {
    segArr = parsed;
  } else if (parsed && typeof parsed === "object") {
    language =
      typeof parsed.language === "string"
        ? parsed.language
        : typeof parsed.lang === "string"
          ? parsed.lang
          : null;
    segArr = Array.isArray(parsed.segments)
      ? parsed.segments
      : Array.isArray(parsed.transcripts)
        ? parsed.transcripts
        : Array.isArray(parsed.utterances)
          ? parsed.utterances
          : Array.isArray(parsed.chunks)
            ? parsed.chunks
            : [];
  } else {
    segArr = [];
  }

  if (segArr.length === 0) {
    warnings.push("No segments found in JSON");
  }

  // ── 7. Normalize each segment. ──
  const segments = segArr
    .map((s, i) => {
      if (!s || typeof s !== "object") return null;

      // Text field — try all common aliases.
      const text = pickString(s, ["text", "content", "speech", "transcript", "value"]);
      if (!text || text.trim().length === 0) return null;

      // Start time — many naming styles; tolerate strings.
      const startSec = pickSeconds(s, [
        "start",
        "startSec",
        "start_sec",
        "begin",
        "from",
        "t_start",
        "tStart",
        "offset",
      ]);
      // End time — or compute from offset+duration if that pattern is used.
      let endSec = pickSeconds(s, [
        "end",
        "endSec",
        "end_sec",
        "finish",
        "to",
        "t_end",
        "tEnd",
        "stop",
      ]);
      if (
        startSec !== null &&
        endSec === null &&
        typeof s.duration === "number"
      ) {
        endSec = startSec + s.duration;
      }
      // Last fallback: ms-style fields.
      const startSecResolved =
        startSec !== null
          ? startSec
          : pickSeconds(s, ["startMs", "start_ms", "tStartMs"], /*divideBy*/ 1000);
      const endSecResolved =
        endSec !== null
          ? endSec
          : pickSeconds(s, ["endMs", "end_ms", "tEndMs"], 1000);

      if (
        startSecResolved === null ||
        endSecResolved === null ||
        endSecResolved <= startSecResolved
      ) {
        warnings.push(
          `Segment ${i}: invalid timing (start=${startSecResolved}, end=${endSecResolved}); skipping`,
        );
        return null;
      }
      return {
        startMs: Math.round(startSecResolved * 1000),
        endMs: Math.round(endSecResolved * 1000),
        text: text.trim(),
      };
    })
    .filter((s) => s !== null);

  // Sort by startMs defensively (in case the AI returned out of order).
  segments.sort((a, b) => a.startMs - b.startMs);

  return { segments, language, warnings };
}

// ── Helpers used by parseTranscriptResponse ──────────────────────────

function pickString(obj, keys) {
  for (const k of keys) {
    if (typeof obj[k] === "string" && obj[k].trim().length > 0) return obj[k];
  }
  return null;
}

function pickSeconds(obj, keys, divideBy = 1) {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v)) return v / divideBy;
    if (typeof v === "string") {
      const parsed = parseTimeString(v);
      if (parsed !== null) return parsed / divideBy;
    }
  }
  return null;
}

/** Tolerate "1.5", "01:23", "00:01:23.450" (HH:MM:SS or MM:SS or seconds). */
function parseTimeString(s) {
  s = s.trim();
  // Plain number as string.
  const asNum = Number(s);
  if (Number.isFinite(asNum)) return asNum;
  // HH:MM:SS or MM:SS form.
  const m = s.match(/^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/);
  if (m) {
    const hh = m[1] ? Number(m[1]) : 0;
    const mm = Number(m[2]);
    const ss = Number(m[3]);
    return hh * 3600 + mm * 60 + ss;
  }
  return null;
}

function stripJsonComments(s) {
  // Remove // line comments and /* ... */ block comments. Only outside strings.
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\" && inString) {
      out += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      out += ch;
      continue;
    }
    if (!inString) {
      if (ch === "/" && s[i + 1] === "/") {
        while (i < s.length && s[i] !== "\n") i++;
        continue;
      }
      if (ch === "/" && s[i + 1] === "*") {
        i += 2;
        while (i < s.length && !(s[i] === "*" && s[i + 1] === "/")) i++;
        i++;
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function stripTrailingCommas(s) {
  // Remove commas immediately before } or ] (a JSON5-ism many LLMs leak).
  return s.replace(/,(\s*[}\]])/g, "$1");
}

function findMatchingBracket(s, openIdx, openCh, closeCh) {
  if (s[openIdx] !== openCh) return -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = openIdx; i < s.length; i++) {
    const ch = s[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === openCh) depth++;
    else if (ch === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Auto path — call Groq's Whisper endpoint with the master video
 * blob. Returns the same TranscriptSegment[] shape so the caller
 * can use it identically to the manual path.
 *
 * Caller is responsible for passing the user's Groq API key (this
 * function is in shared/, no key access).
 *
 * @param {Blob} masterVideoBlob
 * @param {string} groqApiKey
 * @param {Object} [opts]
 * @param {string} [opts.languageHint] e.g. "en", "hi", "" to autodetect
 * @returns {Promise<{ segments: TranscriptSegment[], language: string | null }>}
 */
export async function transcribeWithGroq(masterVideoBlob, groqApiKey, opts = {}) {
  if (!masterVideoBlob) throw new Error("transcribeWithGroq: missing blob");
  if (!groqApiKey) throw new Error("transcribeWithGroq: missing groqApiKey");

  const formData = new FormData();
  // Groq's Whisper accepts mp4/webm directly; it extracts the audio.
  formData.append("file", masterVideoBlob, "master.mp4");
  formData.append("model", "whisper-large-v3-turbo");
  formData.append("response_format", "verbose_json");
  formData.append("timestamp_granularities[]", "segment");
  if (opts.languageHint) formData.append("language", opts.languageHint);

  const res = await fetch(
    "https://api.groq.com/openai/v1/audio/transcriptions",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${groqApiKey}` },
      body: formData,
    },
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Groq transcription failed: ${res.status} ${errText}`);
  }
  const data = await res.json();
  const segments = (data.segments || [])
    .filter((s) => s && typeof s.text === "string" && s.text.trim().length > 0)
    .map((s) => ({
      startMs: Math.round((s.start || 0) * 1000),
      endMs: Math.round((s.end || 0) * 1000),
      text: s.text.trim(),
    }));
  return { segments, language: data.language || null };
}

// ─────────────────────────────────────────────────────────────────
// Helper
// ─────────────────────────────────────────────────────────────────

function findMatchingBrace(s, openIdx) {
  if (s[openIdx] !== "{") return -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = openIdx; i < s.length; i++) {
    const ch = s[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}
