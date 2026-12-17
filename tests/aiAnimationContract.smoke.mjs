// tests/aiAnimationContract.smoke.mjs
//
// v0.32 Phase A0 — AI CSS Animation contract smoke.
//
// Validates the three hand-authored Phase A0 fixtures against the
// AiCssAnimationV1 contract defined in
// packages/shared/src/render/aiAnimationTypes.ts. Phase A0 is
// artifact-first: there is no runtime adapter, no Mustache-lite
// evaluator, no zod validator. This smoke IS the validator for
// the contract during Phase A0. Phase A1's smoke (separate file)
// will additionally verify the adapter from AiCssAnimationV1 to
// CssAnimationDef renders the fixtures byte-identically to a
// hand-authored card; Phase A3's smoke will spot-check the zod
// runtime validator. This smoke stays focused on the data shape.
//
// What this smoke does NOT do:
//   - render anything (Phase A1 covers render parity).
//   - evaluate Mustache-lite (Phase A2 ships the evaluator).
//   - check the prompt template renders correctly (no Phase A4 UI
//     consumes it yet — when Phase A4 wires the generation flow,
//     a separate smoke validates placeholder substitution).
//
// Test cases (mirrors the Phase A0 dev-prompt brief's 12 cases):
//
//   1. fixtures satisfy the TS type at compile time
//        Proven by `npm run typecheck` passing on the shared
//        workspace (the type lives in aiAnimationTypes.ts and is
//        exercised via the JSDoc + literal shapes). This .mjs
//        smoke verifies structural conformance at runtime (Tests
//        2-12 cover every required field of the type) — that's
//        strictly stronger than a `as AiCssAnimationV1` cast,
//        which TS accepts even with mismatched excess properties.
//   2. id format
//   3. schemaVersion locked
//   4. every CSS selector pinned to [data-anim-id="<id>"]
//      OR is @keyframes ai-<hash>-<name>
//   5. color tokens only
//   6. font tokens only
//   7. animation budget + fill-mode + iteration-count
//   8. no viewport units
//   9. HTML tag allowlist
//   10. template vars match props.schema (bidirectional)
//   11. props.default satisfies props.schema (presence + type + length)
//   12. length budgets
//
// Convention note: This smoke is .smoke.mjs to match the existing
// 103-test convention under tests/. The v0.32 Phase A0 dev-prompt
// brief named the file aiAnimationContract.smoke.ts; no other test
// in the tree uses the .ts extension, so the brief's filename
// would have forced either a runner change or a one-off
// ts-node/tsx step. The .mjs path keeps everything on `node`.
//
// Run: node tests/aiAnimationContract.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? " (" + hint + ")" : ""}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}

// ── Load fixtures ──────────────────────────────────────────────
const fixtureDir = join(
  repoRoot,
  "apps/web/src/lib/aiAnimationPrompt/examples",
);
const fixtureNames = [
  "slide-stat-trio",
  "gold-underline-bullets",
  "stamp-thud",
];
const FIXTURES = fixtureNames.map((name) => {
  const path = join(fixtureDir, `${name}.json`);
  const raw = readFileSync(path, "utf8");
  const obj = JSON.parse(raw);
  return { name, path, obj };
});
assertTrue(
  "fixtures loaded (3 expected)",
  FIXTURES.length === 3,
  `got ${FIXTURES.length}`,
);

// ── Helpers shared by tests below ──────────────────────────────

// Strip /* ... */ CSS comments from a string. CSS only has block
// comments; no // line comments at the spec level.
function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

// Walk top-level CSS rule blocks. Returns:
//   { type: "rule" | "keyframes", header, body }
// where `header` is the selector list (or "@keyframes name") and
// `body` is the inner text between the OUTERMOST braces. Handles
// nested braces inside @keyframes correctly.
function walkTopLevelRules(css) {
  const text = stripCssComments(css);
  const out = [];
  let i = 0;
  let headerStart = 0;
  while (i < text.length) {
    if (text[i] === "{") {
      const header = text.slice(headerStart, i).trim();
      // Find matching close brace by tracking depth.
      let depth = 1;
      let j = i + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === "{") depth += 1;
        else if (text[j] === "}") depth -= 1;
        j += 1;
      }
      const body = text.slice(i + 1, j - 1);
      const type = /^@keyframes\b/.test(header) ? "keyframes" : "rule";
      out.push({ type, header, body });
      i = j;
      headerStart = j;
      continue;
    }
    i += 1;
  }
  return out;
}

// Parse time tokens like "0.6s", "150ms", "0", "0s". Returns
// seconds as a number, or NaN if unparseable.
function parseTimeToSeconds(tok) {
  const t = tok.trim();
  if (t === "0") return 0;
  const m = t.match(/^(-?\d+(?:\.\d+)?)(s|ms)$/);
  if (!m) return NaN;
  const n = Number(m[1]);
  return m[2] === "ms" ? n / 1000 : n;
}

// Extract a single property value from a CSS block body. Returns
// the first matching value (string) or null. Properties may
// appear with various spacing; the regex is lenient.
function getProp(blockBody, propName) {
  const re = new RegExp(
    `(?:^|;|\\{|\\n)\\s*${propName}\\s*:\\s*([^;{}]+?)\\s*(?:;|$|\\})`,
    "i",
  );
  const m = blockBody.match(re);
  return m ? m[1].trim() : null;
}

// Extract ALL values for a property in a block (rare but possible
// when the same property appears multiple times).
function getAllProps(blockBody, propName) {
  const re = new RegExp(
    `(?:^|;|\\{|\\n)\\s*${propName}\\s*:\\s*([^;{}]+?)\\s*(?:;|$|\\})`,
    "gi",
  );
  const out = [];
  let m;
  while ((m = re.exec(blockBody)) !== null) {
    out.push(m[1].trim());
  }
  return out;
}

const ALLOWED_HTML_TAGS = new Set([
  "div",
  "span",
  "h1",
  "h2",
  "h3",
  "p",
  "ol",
  "ul",
  "li",
  "strong",
  "em",
  "b",
  "i",
  "br",
]);

// ── Test 2 — id format ─────────────────────────────────────────
for (const fx of FIXTURES) {
  assertTrue(
    `Test 2 [${fx.name}] id matches /^ai_[a-z0-9]{12}$/`,
    /^ai_[a-z0-9]{12}$/.test(fx.obj.id),
    `got ${JSON.stringify(fx.obj.id)}`,
  );
}

// ── Test 3 — schemaVersion locked ──────────────────────────────
for (const fx of FIXTURES) {
  assertEq(`Test 3 [${fx.name}] schemaVersion === 1`, fx.obj.schemaVersion, 1);
}

// Bonus: promptHash matches /^[a-f0-9]{12}$/ AND equals the
// 12-char suffix of id (a contract subtlety: the id derives from
// the prompt hash so the two stay in lockstep).
for (const fx of FIXTURES) {
  assertTrue(
    `Test 3b [${fx.name}] promptHash matches /^[a-f0-9]{12}$/`,
    /^[a-f0-9]{12}$/.test(fx.obj.promptHash),
    `got ${JSON.stringify(fx.obj.promptHash)}`,
  );
  assertEq(
    `Test 3c [${fx.name}] promptHash equals id suffix`,
    fx.obj.promptHash,
    String(fx.obj.id).slice(3),
  );
  assertEq(
    `Test 3d [${fx.name}] category === "ai-generated"`,
    fx.obj.category,
    "ai-generated",
  );
}

// ── Test 4 — CSS selectors pinned to [data-anim-id="<id>"]
//             OR @keyframes ai-<hash>-<name> ───────────────────
for (const fx of FIXTURES) {
  const id = fx.obj.id;
  const hash = id.slice(3);
  const anchorSel = `[data-anim-id="${id}"]`;
  const keyframesPrefix = `ai-${hash}-`;
  const rules = walkTopLevelRules(fx.obj.css);
  let ruleViolations = 0;
  let keyframeViolations = 0;
  for (const r of rules) {
    if (r.type === "keyframes") {
      // Expect "@keyframes ai-<hash>-<name>" (name = [a-z0-9]+).
      const m = r.header.match(/^@keyframes\s+([A-Za-z0-9_\-]+)\s*$/);
      if (!m) {
        keyframeViolations += 1;
        fail(
          `Test 4 [${fx.name}] @keyframes header malformed: ${JSON.stringify(r.header)}`,
        );
        continue;
      }
      if (!m[1].startsWith(keyframesPrefix)) {
        keyframeViolations += 1;
        fail(
          `Test 4 [${fx.name}] @keyframes name ${JSON.stringify(m[1])} must start with ${JSON.stringify(keyframesPrefix)}`,
        );
      }
    } else {
      // Rule: each comma-separated selector must START with the
      // anchor (allowing additional descendant / pseudo / attr
      // selectors after).
      const selectors = r.header.split(",").map((s) => s.trim()).filter(
        (s) => s.length > 0,
      );
      for (const sel of selectors) {
        if (!sel.startsWith(anchorSel)) {
          ruleViolations += 1;
          fail(
            `Test 4 [${fx.name}] selector not anchored: ${JSON.stringify(sel)}`,
          );
        }
      }
    }
  }
  assertTrue(
    `Test 4 [${fx.name}] every rule selector anchored to [data-anim-id="${id}"]`,
    ruleViolations === 0,
  );
  assertTrue(
    `Test 4 [${fx.name}] every @keyframes named ${keyframesPrefix}<name>`,
    keyframeViolations === 0,
  );
}

// ── Test 5 — color tokens only ─────────────────────────────────
// Reject: hex (#xxx, #xxxxxx, #xxxxxxxx), rgb(), rgba(), hsl(),
// hsla(), named-color blacklist for common ones (the strictest
// way to enforce "only the listed CSS vars" is to ban any color
// keyword that isn't transparent/currentColor/inherit/initial/unset).
// We can't perfectly detect every named color without a 147-entry
// list; reject the well-known set used in practice.
const FORBIDDEN_COLOR_PATTERNS = [
  { re: /#[0-9a-fA-F]{3,8}\b/, label: "hex color" },
  { re: /\brgb\s*\(/, label: "rgb()" },
  { re: /\brgba\s*\(/, label: "rgba()" },
  { re: /\bhsl\s*\(/, label: "hsl()" },
  { re: /\bhsla\s*\(/, label: "hsla()" },
];
const NAMED_COLOR_BLACKLIST = new Set([
  "black",
  "white",
  "red",
  "green",
  "blue",
  "yellow",
  "orange",
  "purple",
  "pink",
  "gray",
  "grey",
  "brown",
  "cyan",
  "magenta",
  "silver",
  "gold",
  "navy",
  "teal",
  "lime",
  "olive",
  "maroon",
]);
for (const fx of FIXTURES) {
  const cssStripped = stripCssComments(fx.obj.css);
  let ok = true;
  for (const { re, label } of FORBIDDEN_COLOR_PATTERNS) {
    const m = cssStripped.match(re);
    if (m) {
      ok = false;
      fail(
        `Test 5 [${fx.name}] forbidden ${label} in css: ${JSON.stringify(m[0])}`,
      );
    }
  }
  // Named color blacklist: walk every color-bearing property's
  // value and check tokens. We don't have a CSS parser, so check
  // common color-bearing properties manually.
  const COLOR_PROPS = [
    "color",
    "background",
    "background-color",
    "border",
    "border-color",
    "border-top",
    "border-right",
    "border-bottom",
    "border-left",
    "border-top-color",
    "border-right-color",
    "border-bottom-color",
    "border-left-color",
    "outline",
    "outline-color",
    "fill",
    "stroke",
    "caret-color",
  ];
  for (const prop of COLOR_PROPS) {
    const vals = getAllProps(cssStripped, prop);
    for (const v of vals) {
      const tokens = v.split(/[\s,()\/]+/).filter(Boolean);
      for (const t of tokens) {
        const lower = t.toLowerCase();
        if (NAMED_COLOR_BLACKLIST.has(lower)) {
          ok = false;
          fail(
            `Test 5 [${fx.name}] named color ${JSON.stringify(t)} in ${prop}: ${JSON.stringify(v)}`,
          );
        }
      }
    }
  }
  assertTrue(`Test 5 [${fx.name}] color tokens only`, ok);
}

// ── Test 6 — font tokens only ──────────────────────────────────
// Forbid @font-face, @import. Every font-family declaration must
// use only var(--font-display) or var(--font-body).
//
// (Brief note: the v0.32 Phase A0 dev-prompt brief named these
// var(--display-font) / var(--body-font); the actual variables
// declared by baseStyles.ts since v0.15 are var(--font-display)
// / var(--font-body). Going with what baseStyles actually emits
// so the Phase A1 adapter inlines a CSS string that resolves at
// runtime.)
const ALLOWED_FONT_VARS = new Set([
  "var(--font-display)",
  "var(--font-body)",
]);
for (const fx of FIXTURES) {
  const cssStripped = stripCssComments(fx.obj.css);
  let ok = true;
  if (/@font-face\b/i.test(cssStripped)) {
    ok = false;
    fail(`Test 6 [${fx.name}] @font-face declaration forbidden`);
  }
  if (/@import\b/i.test(cssStripped)) {
    ok = false;
    fail(`Test 6 [${fx.name}] @import forbidden`);
  }
  // font-family declarations
  const fontFamilies = getAllProps(cssStripped, "font-family");
  for (const v of fontFamilies) {
    const normalized = v.replace(/\s+/g, " ").trim();
    if (!ALLOWED_FONT_VARS.has(normalized)) {
      ok = false;
      fail(
        `Test 6 [${fx.name}] font-family must be var(--font-display) or var(--font-body), got ${JSON.stringify(normalized)}`,
      );
    }
  }
  // `font:` shorthand — forbid entirely (it can carry a family
  // value we'd have to parse; the AI prompt asks for explicit
  // font-family declarations so the shorthand isn't expected).
  if (/(^|[\s;])font\s*:/i.test(cssStripped)) {
    ok = false;
    fail(
      `Test 6 [${fx.name}] font: shorthand forbidden — use explicit font-family + font-size etc.`,
    );
  }
  assertTrue(`Test 6 [${fx.name}] font tokens only`, ok);
}

// ── Test 7 — animation budget + fill-mode + iteration-count ────
// Strategy: walk every top-level rule block. For each rule that
// declares animation-name OR an animation: shorthand:
//   - check animation-fill-mode is "both" or "forwards"
//   - check animation-iteration-count is "1" or absent
//   - extract animation-duration (default 0s)
//   - extract animation-delay from THIS block (default 0s);
//     additionally, scan sibling blocks selecting the same base
//     animated element (heuristic: any block whose selector
//     starts with the same selector prefix up to the first
//     `:nth-child` / `:nth-of-type` / `:hover` pseudo) for
//     animation-delay overrides and use the MAX.
//   - assert duration + max(delay) <= 1.2s
//
// Conservative ceiling check additionally: max(any duration in
// the css) + max(any delay in the css) <= 1.2s.
for (const fx of FIXTURES) {
  const cssStripped = stripCssComments(fx.obj.css);
  const rules = walkTopLevelRules(cssStripped).filter(
    (r) => r.type === "rule",
  );
  let ok = true;

  // Pass 1: find every animated rule and validate fill-mode +
  // iteration-count.
  const animatedRules = [];
  for (const r of rules) {
    const animName = getProp(r.body, "animation-name");
    const animShorthand = getProp(r.body, "animation");
    if (!animName && !animShorthand) continue;
    animatedRules.push(r);

    // animation-fill-mode: required to be "both" or "forwards".
    let fillMode = getProp(r.body, "animation-fill-mode");
    if (!fillMode && animShorthand) {
      // Look inside the shorthand for a fill-mode keyword.
      const tokens = animShorthand.split(/\s+/);
      for (const t of tokens) {
        if (["none", "forwards", "backwards", "both"].includes(t)) {
          fillMode = t;
          break;
        }
      }
    }
    if (fillMode !== "both" && fillMode !== "forwards") {
      ok = false;
      fail(
        `Test 7 [${fx.name}] rule ${JSON.stringify(r.header)} animation-fill-mode must be "both" or "forwards" (got ${JSON.stringify(fillMode)})`,
      );
    }

    // animation-iteration-count: must be "1" or absent (default 1).
    let iter = getProp(r.body, "animation-iteration-count");
    if (!iter && animShorthand) {
      const tokens = animShorthand.split(/\s+/);
      for (const t of tokens) {
        if (/^\d+(\.\d+)?$/.test(t) || t === "infinite") {
          iter = t;
          break;
        }
      }
    }
    if (iter !== null && iter !== "1") {
      ok = false;
      fail(
        `Test 7 [${fx.name}] rule ${JSON.stringify(r.header)} animation-iteration-count must be 1 (got ${JSON.stringify(iter)})`,
      );
    }
  }

  // Pass 2: budget check.
  // Walk ALL rules (not just animated ones) collecting durations
  // and delays — sibling :nth-child rules that override delay
  // count.
  let maxDur = 0;
  let maxDel = 0;
  for (const r of rules) {
    const durStr = getProp(r.body, "animation-duration");
    if (durStr !== null) {
      const d = parseTimeToSeconds(durStr);
      if (!Number.isNaN(d)) maxDur = Math.max(maxDur, d);
    }
    const delStr = getProp(r.body, "animation-delay");
    if (delStr !== null) {
      const d = parseTimeToSeconds(delStr);
      if (!Number.isNaN(d)) maxDel = Math.max(maxDel, d);
    }
    // animation: shorthand — extract time tokens.
    const shorthand = getProp(r.body, "animation");
    if (shorthand !== null) {
      const tokens = shorthand.split(/\s+/);
      const times = tokens
        .map((t) => parseTimeToSeconds(t))
        .filter((n) => !Number.isNaN(n));
      if (times.length >= 1) maxDur = Math.max(maxDur, times[0]);
      if (times.length >= 2) maxDel = Math.max(maxDel, times[1]);
      // Also pair-check: duration + delay in same shorthand.
      if (times.length >= 2 && times[0] + times[1] > 1.2 + 1e-9) {
        ok = false;
        fail(
          `Test 7 [${fx.name}] rule ${JSON.stringify(r.header)} shorthand budget exceeded: ${times[0]}s + ${times[1]}s > 1.2s`,
        );
      }
    }
    // Pair-check: animation-duration + animation-delay in same block.
    if (durStr !== null && delStr !== null) {
      const dur = parseTimeToSeconds(durStr);
      const del = parseTimeToSeconds(delStr);
      if (!Number.isNaN(dur) && !Number.isNaN(del) && dur + del > 1.2 + 1e-9) {
        ok = false;
        fail(
          `Test 7 [${fx.name}] rule ${JSON.stringify(r.header)} pair budget exceeded: ${dur}s + ${del}s > 1.2s`,
        );
      }
    }
  }
  // Conservative ceiling check: max duration + max delay anywhere
  // <= 1.2s. This catches the case where duration lives in the
  // base rule and delay lives in :nth-child siblings (my fixtures'
  // pattern), where pair-checks vacuously pass.
  if (maxDur + maxDel > 1.2 + 1e-9) {
    ok = false;
    fail(
      `Test 7 [${fx.name}] global budget exceeded: max-duration ${maxDur}s + max-delay ${maxDel}s > 1.2s`,
    );
  }

  assertTrue(
    `Test 7 [${fx.name}] animation budget + fill-mode + iteration-count`,
    ok,
  );
  // Sanity: at least one animated rule (a fixture with no
  // animation is unlikely to be useful as a few-shot example).
  assertTrue(
    `Test 7b [${fx.name}] has at least one animated rule`,
    animatedRules.length > 0,
  );
}

// ── Test 8 — no viewport units ─────────────────────────────────
const VIEWPORT_UNIT_RE = /\b\d+(?:\.\d+)?(vw|vh|vmin|vmax)\b/i;
for (const fx of FIXTURES) {
  const cssStripped = stripCssComments(fx.obj.css);
  const m = cssStripped.match(VIEWPORT_UNIT_RE);
  assertTrue(
    `Test 8 [${fx.name}] no viewport units (vw/vh/vmin/vmax)`,
    m === null,
    m ? `found ${JSON.stringify(m[0])}` : "",
  );
}

// ── Test 9 — HTML tag allowlist ────────────────────────────────
// Strip {{...}} placeholders, then strip HTML comments, then
// scan every opening tag. Reject any tag not on the allow-list.
function stripMustache(html) {
  // Remove both `{{...}}` and `{{#...}}...{{/...}}` syntactic
  // markers. We only need to remove the placeholder tokens
  // themselves, not the content between #/ pairs (the content
  // contains HTML we want to scan).
  return html.replace(/\{\{[^}]*\}\}/g, "");
}
function stripHtmlComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, "");
}
const OPEN_TAG_RE = /<([a-zA-Z][a-zA-Z0-9]*)\b/g;
for (const fx of FIXTURES) {
  const scrubbed = stripHtmlComments(stripMustache(fx.obj.html));
  const tags = new Set();
  let m;
  OPEN_TAG_RE.lastIndex = 0;
  while ((m = OPEN_TAG_RE.exec(scrubbed)) !== null) {
    tags.add(m[1].toLowerCase());
  }
  let ok = true;
  for (const t of tags) {
    if (!ALLOWED_HTML_TAGS.has(t)) {
      ok = false;
      fail(`Test 9 [${fx.name}] forbidden HTML tag <${t}>`);
    }
  }
  assertTrue(
    `Test 9 [${fx.name}] all HTML tags in allow-list (saw: ${Array.from(tags).sort().join(",")})`,
    ok,
  );
}

// ── Test 10 — template vars match props.schema (bidirectional) ─
// Extract names from `{{varName}}` and `{{#arrayName}}` (NOT
// `{{/arrayName}}` and NOT `{{.}}`). For each extracted name,
// require an entry in props.schema. Conversely, every required
// schema entry must be referenced in html.
const PLACEHOLDER_RE = /\{\{(#)?([a-zA-Z][a-zA-Z0-9_]*)\}\}/g;
for (const fx of FIXTURES) {
  const refsInHtml = new Set();
  let m;
  PLACEHOLDER_RE.lastIndex = 0;
  while ((m = PLACEHOLDER_RE.exec(fx.obj.html)) !== null) {
    refsInHtml.add(m[2]);
  }
  const schemaNames = new Set(
    (fx.obj.props?.schema ?? []).map((e) => e.name),
  );
  const requiredNames = new Set(
    (fx.obj.props?.schema ?? [])
      .filter((e) => e.required === true)
      .map((e) => e.name),
  );
  // Validate every schema entry name matches the identifier regex.
  let nameOk = true;
  for (const n of schemaNames) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(n)) {
      nameOk = false;
      fail(`Test 10 [${fx.name}] invalid schema entry name: ${JSON.stringify(n)}`);
    }
  }
  assertTrue(`Test 10a [${fx.name}] every schema name matches identifier regex`, nameOk);

  // Forward: every html ref appears in schema.
  let forwardOk = true;
  for (const ref of refsInHtml) {
    if (!schemaNames.has(ref)) {
      forwardOk = false;
      fail(
        `Test 10 [${fx.name}] html references {{${ref}}} but no schema entry exists`,
      );
    }
  }
  assertTrue(
    `Test 10b [${fx.name}] every html ref appears in schema`,
    forwardOk,
  );

  // Reverse: every required schema entry referenced in html.
  let reverseOk = true;
  for (const req of requiredNames) {
    if (!refsInHtml.has(req)) {
      reverseOk = false;
      fail(
        `Test 10 [${fx.name}] schema entry ${JSON.stringify(req)} is required but never referenced in html`,
      );
    }
  }
  assertTrue(
    `Test 10c [${fx.name}] every required schema entry referenced in html`,
    reverseOk,
  );
}

// ── Test 11 — props.default satisfies props.schema ─────────────
function typeOk(declared, value) {
  if (declared === "string") return typeof value === "string";
  if (declared === "number") return typeof value === "number";
  if (declared === "boolean") return typeof value === "boolean";
  if (declared === "string[]") {
    return Array.isArray(value) && value.every((v) => typeof v === "string");
  }
  return false;
}
for (const fx of FIXTURES) {
  const schema = fx.obj.props?.schema ?? [];
  const defaults = fx.obj.props?.default ?? {};
  let ok = true;
  for (const entry of schema) {
    const present = Object.prototype.hasOwnProperty.call(defaults, entry.name);
    if (entry.required && !present) {
      ok = false;
      fail(
        `Test 11 [${fx.name}] required prop ${JSON.stringify(entry.name)} missing from props.default`,
      );
      continue;
    }
    if (!present) continue;
    const v = defaults[entry.name];
    if (!typeOk(entry.type, v)) {
      ok = false;
      fail(
        `Test 11 [${fx.name}] prop ${JSON.stringify(entry.name)} type mismatch: declared ${entry.type}, got ${typeof v}${Array.isArray(v) ? "[]" : ""}`,
      );
      continue;
    }
    // Length-check: for string, char count; for string[], array
    // length. Numbers / booleans ignore min/maxLen.
    if (entry.type === "string" || entry.type === "string[]") {
      const len = entry.type === "string" ? v.length : v.length;
      if (typeof entry.maxLen === "number" && len > entry.maxLen) {
        ok = false;
        fail(
          `Test 11 [${fx.name}] prop ${JSON.stringify(entry.name)} exceeds maxLen ${entry.maxLen} (got ${len})`,
        );
      }
      if (typeof entry.minLen === "number" && len < entry.minLen) {
        ok = false;
        fail(
          `Test 11 [${fx.name}] prop ${JSON.stringify(entry.name)} below minLen ${entry.minLen} (got ${len})`,
        );
      }
      // For string[], also verify per-element types AND that
      // every element is non-empty (a [""] entry would technically
      // pass the type check but is meaningless content).
      if (entry.type === "string[]") {
        for (let i = 0; i < v.length; i += 1) {
          if (typeof v[i] !== "string" || v[i].length === 0) {
            ok = false;
            fail(
              `Test 11 [${fx.name}] prop ${JSON.stringify(entry.name)}[${i}] must be a non-empty string`,
            );
          }
        }
      }
    }
  }
  assertTrue(
    `Test 11 [${fx.name}] props.default satisfies props.schema`,
    ok,
  );
}

// ── Test 12 — length budgets ───────────────────────────────────
for (const fx of FIXTURES) {
  assertTrue(
    `Test 12a [${fx.name}] html.length <= 5000 (got ${fx.obj.html.length})`,
    fx.obj.html.length <= 5000,
  );
  assertTrue(
    `Test 12b [${fx.name}] css.length <= 10000 (got ${fx.obj.css.length})`,
    fx.obj.css.length <= 10000,
  );
  assertTrue(
    `Test 12c [${fx.name}] label.length 1..40 (got ${fx.obj.label.length})`,
    fx.obj.label.length >= 1 && fx.obj.label.length <= 40,
  );
  assertTrue(
    `Test 12d [${fx.name}] description.length 1..120 (got ${fx.obj.description.length})`,
    fx.obj.description.length >= 1 && fx.obj.description.length <= 120,
  );
}

// ── Bonus: verify the type file declares the schema version
//          constant exposed for Phase A1 / A3 lockstep. ────────
{
  const typePath = join(
    repoRoot,
    "packages/shared/src/render/aiAnimationTypes.ts",
  );
  const src = readFileSync(typePath, "utf8");
  assertTrue(
    "type file declares AI_ANIMATION_V1_SCHEMA_VERSION = 1 as const",
    /AI_ANIMATION_V1_SCHEMA_VERSION\s*=\s*1\s+as\s+const/.test(src),
  );
  assertTrue(
    "type file declares AiCssAnimationV1 interface",
    /export interface AiCssAnimationV1\b/.test(src),
  );
}

// ── Bonus: prompt template exists and contains the three
//          placeholders the brief specifies. ──────────────────
{
  const promptPath = join(
    repoRoot,
    "apps/web/src/lib/aiAnimationPrompt/PROMPT_TEMPLATE.md",
  );
  const src = readFileSync(promptPath, "utf8");
  for (const placeholder of [
    "<<<USER_PROMPT>>>",
    "<<<JSON_SCHEMA>>>",
    "<<<3_FEW_SHOT_EXAMPLES>>>",
  ]) {
    assertTrue(
      `prompt template contains ${placeholder}`,
      src.includes(placeholder),
    );
  }
  assertTrue(
    "prompt template ends with the closing instruction",
    /NOW PRODUCE ONE JSON OBJECT FOR THE USER'S PROMPT\.\s*$/.test(src),
  );
}

// ── Summary ────────────────────────────────────────────────────
console.log("");
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
