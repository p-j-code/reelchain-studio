/**
 * Hindi Number Words Utility
 *
 * Converts numeric digits in voiceover/audioSync text to spoken Hindi words.
 * Designed for Indian jewelry content — handles:
 *   - Years (2026 → "do hazaar chhabbees")
 *   - Rupee amounts (₹50,000 → "pachaas hazaar rupaye")
 *   - Lakh / crore (₹1,00,000 → "ek lakh rupaye")
 *   - Percentages (91.6% → "ikyanave point chhah percent")
 *   - Carats (22K → "baais carat")
 *   - Plain numbers (3 → "teen")
 *   - Ordinals (3rd → "teesra")
 *
 * Rule: textOverlay (on-screen) keeps digits. Only audioSync needs Hindi words.
 */

// ─── Core word tables ────────────────────────────────────────────────────────

const ONES = [
  "", "ek", "do", "teen", "chaar", "paanch",
  "chhah", "saat", "aath", "nau", "das",
  "gyaarah", "baarah", "terah", "chaudah", "pandrah",
  "solah", "sataarah", "atharah", "unnees", "bees",
  "ikkees", "baais", "teis", "chaubees", "pachchees",
  "chhabbees", "sattaees", "atthaees", "untees", "tees",
  "ikattees", "battees", "taintees", "chautees", "paintees",
  "chhattees", "saintees", "artees", "untaalees", "chaalees",
  "iktaalees", "baayaalees", "tentaalees", "chawaalees", "paintaalees",
  "chhiyaalees", "saintaalees", "artaalees", "unchaas", "pachaas",
  "ikyaavan", "baavan", "tirepan", "chauvan", "pachpan",
  "chhappan", "sattaavan", "atthaavan", "unsath", "saath",
  "iksath", "baasath", "tirsath", "chausath", "painsath",
  "chhiyasath", "sarsath", "arsath", "unhattar", "sattar",
  "ikhattar", "bahattar", "tihattar", "chauhattar", "pachhattar",
  "chhihattar", "sathattar", "atthattar", "unnasi", "assi",
  "ikyaasi", "baasi", "tirasi", "chaurasi", "pachasi",
  "chhiyaasi", "sataasi", "atthaasi", "navasi", "nabbe",
  "ikyaanave", "baanave", "tiranave", "chauraanave", "panchaanave",
  "chhiyaanave", "sataanave", "atthaanave", "ninyaanave",
];

const HUNDREDS = ["", "ek sau", "do sau", "teen sau", "chaar sau", "paanch sau",
  "chhah sau", "saat sau", "aath sau", "nau sau"];

/**
 * Convert integer 0–999 to Hindi words
 */
function belowThousand(n) {
  if (n === 0) return "";
  if (n < 100) return ONES[n];
  const h = Math.floor(n / 100);
  const r = n % 100;
  return r === 0 ? HUNDREDS[h] : `${HUNDREDS[h]} ${ONES[r]}`;
}

/**
 * Convert any non-negative integer to Hindi words
 */
export function intToHindi(n) {
  n = Math.floor(Math.abs(n));
  if (n === 0) return "shunya";

  const crore   = Math.floor(n / 1e7);
  const lakh    = Math.floor((n % 1e7) / 1e5);
  const thousand = Math.floor((n % 1e5) / 1e3);
  const rest    = n % 1e3;

  const parts = [];
  if (crore)    parts.push(`${belowThousand(crore)} crore`);
  if (lakh)     parts.push(`${belowThousand(lakh)} lakh`);
  if (thousand) parts.push(`${belowThousand(thousand)} hazaar`);
  if (rest)     parts.push(belowThousand(rest));

  return parts.join(" ");
}

/**
 * Convert decimal number to Hindi words  e.g. 91.6 → "ikyanave point chhah"
 */
export function decimalToHindi(numStr) {
  const [intPart, decPart] = String(numStr).split(".");
  const intWord = intToHindi(parseInt(intPart, 10));
  if (!decPart) return intWord;
  const decWords = decPart.split("").map(d => ONES[parseInt(d, 10)] || "shunya").join(" ");
  return `${intWord} point ${decWords}`;
}

// ─── Public conversion API ───────────────────────────────────────────────────

/**
 * Convert a number string + optional suffix to natural Hindi phrase.
 * Examples:
 *   "₹50,000"    → "pachaas hazaar rupaye"
 *   "₹1,00,000"  → "ek lakh rupaye"
 *   "22K"        → "baais carat"
 *   "91.6%"      → "ikyanave point chhah percent"
 *   "2026"       → "do hazaar chhabbees"
 *   "3rd"        → "teesra"
 */
export function numberToHindi(token) {
  token = token.trim();

  // ── Rupee amounts ────────────────────────────────────────────────────────
  const rupeeMatch = token.match(/^₹?([\d,]+)$/);
  if (token.startsWith("₹") || rupeeMatch) {
    const digits = token.replace(/[₹,]/g, "");
    if (/^\d+$/.test(digits)) {
      return `${intToHindi(parseInt(digits, 10))} rupaye`;
    }
  }

  // ── Carat / karat (22K, 18K, 24K) ───────────────────────────────────────
  const caratMatch = token.match(/^(\d+)K$/i);
  if (caratMatch) {
    return `${intToHindi(parseInt(caratMatch[1], 10))} carat`;
  }

  // ── Percentages (91.6%, 22%, 73%) ───────────────────────────────────────
  const pctMatch = token.match(/^([\d.]+)%$/);
  if (pctMatch) {
    return `${decimalToHindi(pctMatch[1])} percent`;
  }

  // ── Ordinals (1st, 2nd, 3rd, 4th...) ───────────────────────────────────
  const ORDINALS = {
    1: "pehla", 2: "doosra", 3: "teesra", 4: "chautha", 5: "paanchva",
    6: "chhathva", 7: "saatva", 8: "aathva", 9: "nauva", 10: "dasva",
  };
  const ordMatch = token.match(/^(\d+)(st|nd|rd|th)$/i);
  if (ordMatch) {
    const n = parseInt(ordMatch[1], 10);
    return ORDINALS[n] || `${intToHindi(n)}va`;
  }

  // ── Plain integers ───────────────────────────────────────────────────────
  const intMatch = token.match(/^[\d,]+$/);
  if (intMatch) {
    const cleaned = token.replace(/,/g, "");
    return intToHindi(parseInt(cleaned, 10));
  }

  // ── Decimals without suffix ──────────────────────────────────────────────
  const decMatch = token.match(/^[\d.]+$/);
  if (decMatch) return decimalToHindi(token);

  return token; // not a number — return unchanged
}

// ─── Main transform: apply to full voiceover text ───────────────────────────

/**
 * Scan a voiceover string and replace numeric tokens with Hindi words.
 *
 * What gets converted:
 *   ₹50,000   → pachaas hazaar rupaye
 *   22K        → baais carat
 *   91.6%      → ikyanave point chhah percent
 *   2026       → do hazaar chhabbees
 *   3rd        → teesra
 *   50,000     → pachaas hazaar  (plain number with commas)
 *
 * What stays unchanged:
 *   BIS, GST, hallmark — not numbers
 *   "..." pauses — preserved
 *   Words already in Hindi — untouched
 *
 * @param {string} text — raw audioSync / voiceover text
 * @returns {string} — text with numbers replaced by Hindi words
 */
export function convertNumbersToHindi(text) {
  if (!text) return text;

  // Pattern captures: optional ₹, digits with optional commas/dots, optional K/%/st/nd/rd/th suffix
  const NUMBER_PATTERN = /₹[\d,]+|[\d,]+(?:\.\d+)?(?:K|%|st|nd|rd|th)?/gi;

  return text.replace(NUMBER_PATTERN, (match) => {
    const converted = numberToHindi(match);
    // If conversion didn't change anything (returned same token), leave original
    return converted === match.trim() ? match : converted;
  });
}

// ─── Quick reference table (used in prompt injection) ───────────────────────

export const HINDI_NUMBERS_REFERENCE = `
| Written | Spoken (Hindi) | Context |
|---------|---------------|---------|
| 2026 | do hazaar chhabbees | Year |
| 2025 | do hazaar pachchees | Year |
| ₹50,000 | pachaas hazaar rupaye | Amount |
| ₹1,00,000 | ek lakh rupaye | Amount |
| ₹2,50,000 | dhai lakh rupaye | Amount |
| ₹10,00,000 | das lakh rupaye | Amount |
| ₹1,00,00,000 | ek crore rupaye | Amount |
| 22K | baais carat | Gold purity |
| 18K | atharah carat | Gold purity |
| 24K | chaubees carat | Gold purity |
| 91.6% | ikyanave point chhah percent | Purity |
| 73% | trihattar percent | Statistic |
| 10g | das gram | Weight |
| 100g | ek sau gram | Weight |
| 3 | teen | Count |
| 5 | paanch | Count |
| 10 | das | Count |
| 3rd | teesra | Ordinal |
| 2nd | doosra | Ordinal |
`;

// ─── Exports ─────────────────────────────────────────────────────────────────
export default convertNumbersToHindi;
