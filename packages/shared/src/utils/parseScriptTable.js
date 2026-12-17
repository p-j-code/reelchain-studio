// Robust script-table parser.
//
// The v0.6 parser was pipe-only: split on `|`, trim. That broke when
// the AI returned CSV (no pipes, just commas), causing ScriptStep to
// fall back to a sentence-split path that turned whole CSV rows into
// voice fields like:
//
//   { voice: '2,"Talking head, pointing","Diamond shopping mein..."',
//     visual: "Talking head", durationSec: 4 }
//
// And worse, the header row "Time,Visual,Voiceover" leaked in as
// scene 1's voice text.
//
// v0.6.1 fix: a real parser that
//   1. Detects pipe-table OR CSV based on the structure (presence of
//      `|`, separator rows, header-keyword rows).
//   2. Handles quoted cells with embedded commas / Hinglish chars (₹,
//      ½, special punctuation) via a state-machine CSV reader.
//   3. Identifies the header row by NAME (Time/Visual/Voiceover and
//      common variants) and skips it cleanly — never leaks as data.
//   4. Validates each parsed row before keeping it. Drops empties and
//      rows where voice still contains a literal "|" (suggests the
//      pipe-split misfired) or matches a CSV row pattern (suggests
//      the CSV-split misfired).
//   5. Returns `{ lines, errors, method }` instead of silently falling
//      back to garbage. ScriptStep surfaces errors to the user.
//
// API:
//   parseScriptTable(text) → { lines, errors, method }
//     method = "table" | "csv" | "fallback" | "none"
//
//   parseScriptFlexible(text) → same shape
//     Tries table → csv → numbered list → bullet list → none.
//
// Both return the same shape so ScriptStep can branch on `method`
// without caring which path produced it.
//
// No external deps. No regex CSV parsing — we use a hand-rolled
// state machine because CSV with quoted commas is famously not
// regular.

const HEADER_KEYWORDS = {
  time: /^(time|duration|sec|seconds|sec\.|t)$/i,
  visual: /^(visual|video|shot|on[- ]?screen|image)$/i,
  voice: /^(voice|voice[- ]?over|audio|script|narration|dialogue|line|caption)$/i,
};

/**
 * Robust parser for AI-returned script tables. Handles pipe-tables
 * AND CSV. Returns parsed lines plus a list of errors and the method
 * used so the UI can surface "we tried but the AI's output was off."
 *
 * @param {string} text - The raw AI response.
 * @returns {{ lines: { voice:string, visual:string, durationSec:number }[],
 *             errors: string[],
 *             method: "table"|"csv"|"fallback"|"none" }}
 */
export function parseScriptTable(text) {
  if (!text || typeof text !== "string") {
    return { lines: [], errors: ["Empty input."], method: "none" };
  }

  // Strip code fences — AIs sometimes wrap tables in ```...```.
  const cleaned = stripFences(text);

  // Try the structured paths in order of specificity. First success wins.
  const pipeResult = tryParsePipeTable(cleaned);
  if (pipeResult.method === "table" && pipeResult.lines.length >= 1) {
    return pipeResult;
  }

  const csvResult = tryParseCsv(cleaned);
  if (csvResult.method === "csv" && csvResult.lines.length >= 1) {
    return csvResult;
  }

  // Both structured paths failed. Pick whichever had MORE useful info
  // for the error message — usually whichever found a header row.
  const moreInformative =
    pipeResult.errors.length >= csvResult.errors.length ? pipeResult : csvResult;
  return {
    lines: [],
    errors:
      moreInformative.errors.length > 0
        ? moreInformative.errors
        : ["Couldn't find a script table in the AI's response."],
    method: "none",
  };
}

/**
 * Flexible parser. Tries table → CSV → numbered list → bullets.
 * Each fallback method that succeeds is annotated, so ScriptStep can
 * decide whether to accept silently (table/csv) or warn (fallback).
 *
 * @param {string} text
 * @returns Same shape as parseScriptTable.
 */
export function parseScriptFlexible(text) {
  const strict = parseScriptTable(text);
  if (strict.method !== "none") return strict;

  // Numbered list: "1. ... 2. ... 3. ..."
  const numbered = tryParseNumberedList(text);
  if (numbered.lines.length >= 2) return numbered;

  // Bullet list: "- ... - ... - ..."
  const bullets = tryParseBulletList(text);
  if (bullets.lines.length >= 2) return bullets;

  return strict;
}

// ── Strip markdown fences ─────────────────────────────────────────

function stripFences(text) {
  const t = text.trim();
  const m = t.match(/^```(?:\w+)?\n([\s\S]*?)\n```\s*$/);
  return m ? m[1] : t;
}

// ── Pipe-table parser ─────────────────────────────────────────────

function tryParsePipeTable(text) {
  const errors = [];
  const allLines = text.split("\n").map((l) => l.replace(/\r$/, ""));

  // Find lines that look like pipe rows.
  const pipeLines = allLines.filter(
    (l) => l.includes("|") && l.trim().length > 0,
  );
  if (pipeLines.length < 2) {
    return { lines: [], errors: [], method: "none" };
  }

  // For each pipe line, split on `|` and trim. Drop the leading/trailing
  // empty cells that come from `|...|` (the outer pipes).
  const rows = pipeLines.map((line) => {
    const cells = line.split("|").map((c) => c.trim());
    // Outer pipes produce empty leading/trailing cells; drop them.
    if (cells.length > 0 && cells[0] === "") cells.shift();
    if (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
    return cells;
  });

  // Find the header row + separator row by structure.
  let headerIdx = -1;
  let columns = null; // { time, visual, voice } each → column index
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const cols = identifyColumns(row);
    if (cols) {
      headerIdx = i;
      columns = cols;
      break;
    }
  }

  if (headerIdx === -1) {
    return {
      lines: [],
      errors: ["Pipe table found but no header row (Time/Visual/Voiceover)."],
      method: "none",
    };
  }

  // Skip the header. Skip any separator rows (cells all match /^[-:]+$/).
  const lines = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const cells = rows[i];
    if (cells.length === 0) continue;
    if (isSeparatorRow(cells)) continue;
    const parsed = rowToLine(cells, columns, errors, i + 1);
    if (parsed) lines.push(parsed);
  }

  return { lines, errors, method: "table" };
}

// ── CSV parser (state-machine, handles quoted cells) ──────────────

function tryParseCsv(text) {
  const errors = [];
  const rows = parseCsvRows(text);
  if (rows.length < 2) {
    return { lines: [], errors: [], method: "none" };
  }

  // Find header by name in the first 3 non-empty rows. AI sometimes
  // prepends a stray blank line or a "Here's your script:" preamble
  // even when we asked it not to.
  let headerIdx = -1;
  let columns = null;
  for (let i = 0; i < Math.min(rows.length, 3); i++) {
    const cols = identifyColumns(rows[i]);
    if (cols) {
      headerIdx = i;
      columns = cols;
      break;
    }
  }

  if (headerIdx === -1) {
    return { lines: [], errors: [], method: "none" };
  }

  const lines = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const cells = rows[i];
    if (cells.length === 0) continue;
    if (cells.every((c) => !c)) continue;
    const parsed = rowToLine(cells, columns, errors, i + 1);
    if (parsed) lines.push(parsed);
  }

  return { lines, errors, method: "csv" };
}

/**
 * State-machine CSV row parser. Handles:
 *   - "field with, embedded comma"
 *   - "field with ""escaped quote"""  (RFC 4180 doubled quote)
 *   - leading/trailing whitespace around quotes
 *   - cells without quotes
 *
 * Multi-line cells (newlines inside quotes) are NOT supported in v0.6.1
 * — most AIs don't emit them, and the failure mode is graceful (the
 * row will look short, trip validation, get dropped with an error).
 */
function parseCsvRows(text) {
  const rows = [];
  const physicalLines = text.split("\n").map((l) => l.replace(/\r$/, ""));
  for (const line of physicalLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    rows.push(parseCsvLine(line));
  }
  return rows;
}

function parseCsvLine(line) {
  const cells = [];
  let cur = "";
  let inQuotes = false;
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        // Doubled quote inside quoted cell → literal "
        if (line[i + 1] === '"') {
          cur += '"';
          i += 2;
          continue;
        }
        // End of quoted cell
        inQuotes = false;
        i++;
        continue;
      }
      cur += ch;
      i++;
      continue;
    }
    if (ch === '"' && cur.trim() === "") {
      inQuotes = true;
      cur = ""; // discard any whitespace before opening quote
      i++;
      continue;
    }
    if (ch === ",") {
      cells.push(cur.trim());
      cur = "";
      i++;
      continue;
    }
    cur += ch;
    i++;
  }
  cells.push(cur.trim());
  return cells;
}

// ── Header column identification ──────────────────────────────────

/**
 * Given a row of cells, decide whether it's a header row and if so
 * return a map of { time, visual, voice } → column indices.
 *
 * Permissive on count: a 2-column table with just Visual + Voiceover
 * works (we default duration to 4s). A 3-column table with the
 * expected columns is the happy path.
 */
function identifyColumns(cells) {
  if (!cells || cells.length < 2) return null;
  const cleaned = cells.map((c) => stripWrappingQuotes(c).trim());
  const matches = { time: -1, visual: -1, voice: -1 };
  for (let i = 0; i < cleaned.length; i++) {
    const c = cleaned[i].toLowerCase().replace(/[^a-z]/g, "");
    if (matches.time === -1 && HEADER_KEYWORDS.time.test(c)) matches.time = i;
    else if (matches.visual === -1 && HEADER_KEYWORDS.visual.test(c))
      matches.visual = i;
    else if (matches.voice === -1 && HEADER_KEYWORDS.voice.test(c))
      matches.voice = i;
  }
  // Voice is the only required column. Without it we don't have a script.
  if (matches.voice === -1) return null;
  return matches;
}

function isSeparatorRow(cells) {
  return cells.every((c) => /^[-:|\s]+$/.test(c));
}

// ── Row → ScriptLine conversion + validation ──────────────────────

function rowToLine(cells, cols, errors, rowNum) {
  const voice = stripWrappingQuotes(cells[cols.voice] ?? "").trim();
  const visual = stripWrappingQuotes(
    cols.visual >= 0 ? (cells[cols.visual] ?? "") : "",
  ).trim();
  const timeRaw = cols.time >= 0 ? (cells[cols.time] ?? "") : "";

  // Validate voice — the only required field.
  if (!voice) {
    errors.push(`Row ${rowNum}: empty voice cell — skipped.`);
    return null;
  }
  if (voice.length < 6) {
    errors.push(`Row ${rowNum}: voice too short ("${voice}") — skipped.`);
    return null;
  }
  // Defensive: if a literal `|` slipped through, the pipe split misfired
  // (cell contained an unescaped pipe). Drop the row.
  if (voice.includes("|")) {
    errors.push(
      `Row ${rowNum}: voice contains a literal "|" — likely a misparsed table row. Skipped.`,
    );
    return null;
  }
  // Defensive: if voice still LOOKS like a CSV row (digit-comma-quote
  // start, or contains "...","..." pattern), the CSV split misfired.
  if (looksLikeCsvRow(voice)) {
    errors.push(
      `Row ${rowNum}: voice still looks like raw CSV — likely a parse issue. Skipped.`,
    );
    return null;
  }

  // Duration: best-effort parse, clamp to 1–30.
  const durationSec = parseDuration(timeRaw);

  return {
    voice,
    visual: visual || "Talking head",
    durationSec,
  };
}

function looksLikeCsvRow(text) {
  // "2,\"Talking head..." or starts with a number + comma + quote
  if (/^\d+\s*,\s*["']/.test(text)) return true;
  // Multiple "...","..." segments — at least 2 quoted-comma-quoted patterns
  if (/"\s*,\s*"/.test(text) && (text.match(/"/g) || []).length >= 4) {
    return true;
  }
  return false;
}

function stripWrappingQuotes(s) {
  if (!s) return "";
  const t = s.trim();
  if (
    (t.startsWith('"') && t.endsWith('"')) ||
    (t.startsWith("'") && t.endsWith("'"))
  ) {
    if (t.length >= 2) return t.slice(1, -1);
  }
  return t;
}

function parseDuration(raw) {
  const s = String(raw).trim();
  if (!s) return 4;
  // "0:03" / "00:03"
  if (/^\d+:\d+$/.test(s)) {
    const [m, sec] = s.split(":").map(Number);
    return clampDuration(m * 60 + sec);
  }
  // "3-5s" / "3-5"
  const range = s.match(/(\d+)\s*-\s*(\d+)/);
  if (range) {
    return clampDuration(Math.round((parseInt(range[1]) + parseInt(range[2])) / 2));
  }
  // First integer in string ("3", "3s", "~3 sec")
  const m = s.match(/(\d+)/);
  if (m) return clampDuration(parseInt(m[1]));
  return 4;
}

function clampDuration(n) {
  if (isNaN(n) || n < 1) return 4;
  if (n > 30) return 30;
  return n;
}

// ── Last-resort fallbacks (only used by parseScriptFlexible) ──────

function tryParseNumberedList(text) {
  const errors = [];
  // Match lines like "1. blah" or "1) blah" or "Scene 1: blah"
  const pattern = /^(?:scene\s*)?(\d+)[.):\s-]+(.+)$/gim;
  const lines = [];
  let m;
  while ((m = pattern.exec(text)) !== null) {
    const voice = m[2].trim();
    if (voice.length < 6) continue;
    if (voice.includes("|")) continue;
    if (looksLikeCsvRow(voice)) continue;
    lines.push({ voice, visual: "Talking head", durationSec: 4 });
  }
  return { lines, errors, method: lines.length > 0 ? "fallback" : "none" };
}

function tryParseBulletList(text) {
  const errors = [];
  const pattern = /^[\s]*[-*•]\s+(.+)$/gm;
  const lines = [];
  let m;
  while ((m = pattern.exec(text)) !== null) {
    const voice = m[1].trim();
    if (voice.length < 6) continue;
    if (voice.includes("|")) continue;
    if (looksLikeCsvRow(voice)) continue;
    lines.push({ voice, visual: "Talking head", durationSec: 4 });
  }
  return { lines, errors, method: lines.length > 0 ? "fallback" : "none" };
}
