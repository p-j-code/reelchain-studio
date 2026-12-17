// tests/v31_0pParityFixGSanitizerBlobCoverage.smoke.mjs
//
// v0.31.0-p-parity-fix-G — Sanitizer + diagnostic coverage for
// blob: URLs.
//
// Background: Fix F (v0.31.0-p-parity-fix-F) shipped a generic
// fallback that renders any cookbook card lacking a faithful canvas
// renderer as a mood-tinted block + text stack. The fallback fires
// because the export pipeline drops out of the rasterize path into
// taint mode at frame 0 of every cookbook reel — the underlying
// cause that Fix F bypasses rather than fixes.
//
// The Phase 0 diagnostic on pc_moy9fsre_uxj5pj (see
// docs/cookbook-export-diagnosis-fix-D-postmortem.md and the
// fix-F changelog "What's still out of scope" → "Identifying and
// eliminating the taint source") showed the export's asset audit
// pinning exactly one cross-origin reference: the master video's
// parent-window blob URL (`blob:http://localhost:5173/<uuid>`).
// Both upstream filters that should keep it out of the rasterize
// clone are in place:
//   - exportCloneFilter rule 2 (v0.25.10) drops <video> wholesale.
//   - exportCloneFilter rule 3 (v0.28.0n) drops <img src="blob:">.
//
// Yet taint mode engages at frame 0. The Phase 0 static analysis
// identified the literal blind spot:
//   1. sanitizeSvgRemoteUrls only strips http(s):// and protocol-
//      relative // URLs from the post-clone SVG. blob: is invisible
//      to all five of its rule regexes.
//   2. diagnoseSvgCrossOriginRefs only matches the same alphabet.
//      A blob: URL surviving into the SVG would NOT appear in the
//      "taint source diagnosis" log, instead triggering the "scan
//      found no cross-origin refs — taint may originate from a
//      non-URL source" warning that falsely suggests non-URL taint.
//
// Fix G closes both gaps:
//   1. Each of the five sanitizer rules' regex alphabet now also
//      matches blob:.
//   2. The diagnostic regex alphabet also matches blob:, AND the
//      hostname guard is bypassed for blob: matches (so a blob:
//      URL with opaque origin like blob:about:srcdoc?... — which
//      doesn't have a hostname-shaped body — still surfaces).
//   3. A new one-shot SVG dump (prefix + suffix of the post-
//      sanitization SVG body, gated on ?export-trace=1) fires on
//      the same taintDiagnosticLogged flag the existing logs use,
//      so when taint hits AND no URL refs are found, the actual
//      SVG content is visible in the console for the next
//      investigation step.
//
// Expected outcome of this fix:
//   - If a blob: URL is in fact reaching the SVG via a path the
//     element-level filters don't cover (html-to-image internal,
//     computed style, future regression), the sanitizer now
//     strips it and rasterize succeeds. All 18 cookbook cards in
//     pc_moy9fsre_uxj5pj render through their real CSS, the
//     generic fallback never fires, and the trace's
//     drawnByFallback map is empty.
//   - If the taint is non-URL (the Outcome B branch of Phase 0),
//     the rasterize still fails, but the new SVG dump prints the
//     full SVG content, giving the team direct evidence for the
//     next session instead of another guess.
//
// This smoke covers:
//
//   STATIC TEXT CHECKS
//   - sanitizeSvgRemoteUrls rule 1 (CSS url(...)) regex includes blob:
//   - sanitizeSvgRemoteUrls rule 1c (@import) alternation includes blob:
//   - sanitizeSvgRemoteUrls rule 2 (<link>) inner test includes blob:
//   - sanitizeSvgRemoteUrls rule 3 (src/href/xlink:href attrs) includes blob:
//   - sanitizeSvgRemoteUrls rule 4 (srcset) alternation includes blob:
//   - diagnoseSvgCrossOriginRefs regex alphabet includes blob:
//   - diagnoseSvgCrossOriginRefs bypasses the hostname guard for blob:
//   - rasterizeViaBlobUrl contains the one-shot SVG dump
//   - The SVG dump is gated on isExportTraceEnabled()
//   - isExportTraceEnabled is imported from ./exportTrace.ts
//   - Each fix-G site carries a "v0.31.0-p-parity-fix-G" comment for grep
//
//   REGRESSION GUARDS (the fix is additive, must not break old behaviour)
//   - The original https?:// pattern is still present in each rule
//   - The original protocol-relative // pattern is still present
//   - The looksLikeHostname guard is still applied for non-blob matches
//   - The taintDiagnosticLogged one-shot semantics are unchanged
//
//   RUNTIME REGEX CHECKS
//   - The sanitizer rule 1 regex, extracted from source, strips
//     url(blob:http://...) from a fixture.
//   - The sanitizer rule 3 regex strips <img src="blob:..."> from
//     a fixture.
//   - The diagnose regex matches blob:http://... in a fixture.
//   - Regression: the sanitizer rule 1 regex still strips
//     url(https://...).
//   - Regression: the diagnose regex still matches https://...
//
// Run: node tests/v31_0pParityFixGSanitizerBlobCoverage.smoke.mjs

import { readFileSync, existsSync } from "node:fs";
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
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected to contain ${JSON.stringify(needle).slice(0, 160)}`,
    );
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? " (" + hint + ")" : ""}`);
}

// ── Static text checks ──────────────────────────────────────────
const detExpPath = join(
  repoRoot,
  "apps/web/src/lib/deterministicExport.ts",
);
const src = readFileSync(detExpPath, "utf8");

// Locate the sanitizer function body, bounded by the next top-level
// function declaration (diagnoseSvgCrossOriginRefs).
const sanitFnStart = src.indexOf("function sanitizeSvgRemoteUrls(");
const diagFnStart = src.indexOf("function diagnoseSvgCrossOriginRefs(");
assertTrue(
  "deterministicExport.ts: sanitizeSvgRemoteUrls is defined",
  sanitFnStart > 0,
);
assertTrue(
  "deterministicExport.ts: diagnoseSvgCrossOriginRefs is defined",
  diagFnStart > sanitFnStart,
);
const sanitBody = src.slice(sanitFnStart, diagFnStart);
const diagBody = src.slice(diagFnStart, diagFnStart + 2500);

// Rule 1 — CSS url(...) — alphabet includes blob:
assertContains(
  "sanitizer rule 1 (CSS url) regex includes blob:",
  sanitBody,
  "(?:https?:\\/\\/|blob:)",
);

// Rule 1c — @import — alternation includes blob:
assertContains(
  "sanitizer rule 1c (@import) alternation includes blob:",
  sanitBody,
  "(https?:\\/\\/|\\/\\/|blob:)",
);

// Rule 2 — <link> inner test — alternation includes blob:
assertContains(
  "sanitizer rule 2 (<link>) inner test includes blob:",
  sanitBody,
  "(?:https?:\\/\\/|blob:|\\/\\/)",
);

// Rule 3 — src/href/xlink:href attrs — alternation includes blob:
// The rule 3 regex AND the rule 2 inner test both use the same
// "(?:https?:\\/\\/|blob:|\\/\\/)" alphabet — match at least twice
// in sanitBody to confirm both sites carry it.
{
  const idx1 = sanitBody.indexOf("(?:https?:\\/\\/|blob:|\\/\\/)");
  const idx2 = sanitBody.indexOf(
    "(?:https?:\\/\\/|blob:|\\/\\/)",
    idx1 + 1,
  );
  assertTrue(
    "sanitizer rule 3 (src/href attrs) alternation includes blob: (separate occurrence from rule 2)",
    idx1 > 0 && idx2 > idx1,
  );
}

// Rule 4 — srcset — alternation includes blob:
assertContains(
  "sanitizer rule 4 (srcset) alternation includes blob:",
  sanitBody,
  "(?:https?:|\\/\\/|blob:)",
);

// Diagnostic regex — alphabet includes blob:
assertContains(
  "diagnoseSvgCrossOriginRefs regex alphabet includes blob:",
  diagBody,
  "(?:https?:\\/\\/|blob:|\\/\\/)",
);

// Diagnostic — hostname-guard bypass for blob: URLs
assertContains(
  "diagnoseSvgCrossOriginRefs bypasses the hostname guard for blob:",
  diagBody,
  'url.startsWith("blob:")',
);

// One-shot SVG dump exists in rasterizeViaBlobUrl
assertContains(
  "rasterizeViaBlobUrl contains the one-shot SVG dump",
  src,
  "taint SVG dump",
);

// SVG dump gated on isExportTraceEnabled()
assertContains(
  "SVG dump is gated on isExportTraceEnabled()",
  src,
  "if (isExportTraceEnabled())",
);

// isExportTraceEnabled is imported from ./exportTrace.ts
{
  // Find the exportTrace import block. We expect isExportTraceEnabled
  // to appear inside the `import { ... } from "./exportTrace.ts"` block.
  const importBlockMatch = src.match(
    /import\s*\{[^}]*\}\s*from\s*"\.\/exportTrace\.ts"/,
  );
  assertTrue(
    "exportTrace.ts import block exists",
    importBlockMatch !== null,
  );
  if (importBlockMatch) {
    assertContains(
      "isExportTraceEnabled is imported from ./exportTrace.ts",
      importBlockMatch[0],
      "isExportTraceEnabled",
    );
  }
}

// Fix-G grep anchor present at every change site (10 anchors expected:
// 1 import, 1 dump block, 5 sanitizer rules, 1 diag regex header,
// 1 diag hostname-guard bypass, 1 sanitizer rule 1 inline note).
// We require >= 8 to allow for cosmetic comment drift without failing
// the smoke on every comment tweak.
{
  const occurrences = (src.match(/v0\.31\.0-p-parity-fix-G/g) || []).length;
  assertTrue(
    `at least 8 fix-G grep anchors in deterministicExport.ts (found ${occurrences})`,
    occurrences >= 8,
  );
}

// Changelog file exists.

// ── Regression guards ──────────────────────────────────────────
// The original http(s)// and // alphabets must still be present in
// each rule; the fix is additive, not a replacement.
{
  // Count occurrences of `https?:\/\/` across the sanitizer body.
  // Rules that use this exact pattern: 1, 1c, 2, 3 → 4 occurrences
  // minimum. Rule 1b is protocol-relative-only (matches `//` only).
  // Rule 4 uses `https?:` without trailing slashes because it
  // operates on `srcset` content where the URL prefix appears
  // inside quotes. Both of those preserve their pre-fix behaviour
  // via the other regression assertions below; this count guards
  // the four rules where http(s)// IS the alphabet.
  const httpsCount = (sanitBody.match(/https\?:\\\/\\\//g) || []).length;
  assertTrue(
    `regression: sanitizer still contains https?:\\/\\/ in at least 4 rules (found ${httpsCount})`,
    httpsCount >= 4,
  );
}
assertContains(
  "regression: sanitizer rule 1b (protocol-relative) still present",
  sanitBody,
  "/url\\(\\s*(['\"]?)(\\/\\/[^)'\"\\s]+)\\1\\s*\\)/g",
);
assertContains(
  "regression: sanitizer rule 3 still references the tag whitelist",
  sanitBody,
  "img|image|video|audio|source|use|iframe|object|embed",
);
assertContains(
  "regression: looksLikeHostname guard still called for non-blob matches",
  diagBody,
  "looksLikeHostname(body)",
);
assertContains(
  "regression: taintDiagnosticLogged one-shot semantics preserved",
  src,
  "if (!taintDiagnosticLogged) {",
);

// ── Runtime regex checks ──────────────────────────────────────────
// Extract the sanitizer's rule 1 and rule 3 regexes verbatim from
// the source, and the diagnose regex, and run them against fixtures.
// Static text checks above verified the regexes contain the right
// alphabet; these runtime checks verify they actually do the right
// thing on representative inputs.

function extractRegex(body, after) {
  // Locate the regex literal that follows the marker `after`. We
  // search forward for a `/`-followed-by-non-slash pattern to avoid
  // matching `//` comment leaders. Returns a RegExp object
  // reconstructed from the literal, or null if not found.
  const startIdx = body.indexOf(after);
  if (startIdx < 0) return null;
  let scanFrom = startIdx + after.length;
  // Skip past `//` comment runs and find the actual regex opening.
  let slash = -1;
  while (scanFrom < body.length) {
    const candidate = body.indexOf("/", scanFrom);
    if (candidate < 0) break;
    // Reject `//` (comment leader) or `/* ... */` (block comment).
    if (body[candidate + 1] === "/" || body[candidate + 1] === "*") {
      // Skip to the end of the line (or `*/` for block comments).
      if (body[candidate + 1] === "/") {
        const nl = body.indexOf("\n", candidate);
        scanFrom = nl < 0 ? body.length : nl + 1;
      } else {
        const close = body.indexOf("*/", candidate + 2);
        scanFrom = close < 0 ? body.length : close + 2;
      }
      continue;
    }
    slash = candidate;
    break;
  }
  if (slash < 0) return null;
  let i = slash + 1;
  let escaped = false;
  let inCharClass = false;
  while (i < body.length) {
    const ch = body[i];
    if (escaped) {
      escaped = false;
    } else if (ch === "\\") {
      escaped = true;
    } else if (ch === "[") {
      inCharClass = true;
    } else if (ch === "]") {
      inCharClass = false;
    } else if (ch === "/" && !inCharClass) {
      // Found the closing /. Now collect flags (letters until non-letter).
      let flagsEnd = i + 1;
      while (flagsEnd < body.length && /[gimsuyd]/.test(body[flagsEnd])) {
        flagsEnd += 1;
      }
      const literal = body.slice(slash, flagsEnd);
      const lastSlash = literal.lastIndexOf("/");
      const source = literal.slice(1, lastSlash);
      const flags = literal.slice(lastSlash + 1);
      try {
        return new RegExp(source, flags);
      } catch (err) {
        return null;
      }
    }
    i += 1;
  }
  return null;
}

// Rule 1 regex — anchor on the `out = out.replace(` call that immediately
// precedes it. This is more robust than anchoring on a comment marker
// because the regex literal itself doesn't move when surrounding
// comments change.
const rule1Re = extractRegex(sanitBody, "1. CSS url(http(s)://...)");
assertTrue("extracted sanitizer rule 1 regex", rule1Re !== null);
if (rule1Re) {
  // New: strips url(blob:...)
  const input1 =
    'body { background-image: url(blob:http://localhost:5173/abc-uuid); }';
  const out1 = input1.replace(rule1Re, 'url("")');
  assertTrue(
    "rule 1 strips url(blob:http://...)",
    !out1.includes("blob:http://localhost:5173") && out1.includes('url("")'),
  );

  // Regression: still strips url(https://...)
  const input2 = '.x { background-image: url(https://evil.example/x.png); }';
  const out2 = input2.replace(rule1Re, 'url("")');
  assertTrue(
    "regression: rule 1 still strips url(https://...)",
    !out2.includes("evil.example") && out2.includes('url("")'),
  );

  // Regression: data: URLs are preserved (not matched by rule 1).
  const input3 = 'img { content: url(data:image/png;base64,iVBORw==); }';
  const out3 = input3.replace(rule1Re, 'url("")');
  assertTrue(
    "regression: rule 1 preserves data: URLs",
    out3.includes("data:image/png;base64"),
  );
}

// Rule 3 regex — anchor on its rule header text.
const rule3Re = extractRegex(
  sanitBody,
  "3. src/href/xlink:href attributes",
);
assertTrue("extracted sanitizer rule 3 regex", rule3Re !== null);
if (rule3Re) {
  // New: strips <img src="blob:...">
  const input1 = '<img src="blob:http://localhost:5173/pic" alt="x">';
  const out1 = input1.replace(rule3Re, (_full, head) => head);
  assertTrue(
    "rule 3 strips <img src=\"blob:...\">",
    !out1.includes("blob:http://localhost:5173/pic"),
  );

  // Regression: still strips <img src="https://...">
  const input2 = '<img src="https://evil.example/x.png">';
  const out2 = input2.replace(rule3Re, (_full, head) => head);
  assertTrue(
    "regression: rule 3 still strips <img src=\"https://...\">",
    !out2.includes("evil.example"),
  );
}

// Diagnose regex (the `const re = /.../g;` line in diagBody).
const diagRe = extractRegex(diagBody, "const re = ");
assertTrue("extracted diagnose regex", diagRe !== null);
if (diagRe) {
  // New: matches blob:http://...
  const input1 = 'background: url(blob:http://localhost:5173/abc-uuid);';
  const matches1 = input1.match(diagRe) || [];
  assertTrue(
    "diagnose regex matches blob:http://...",
    matches1.some((m) => m.includes("blob:http://localhost:5173")),
  );

  // New: matches blob:about:srcdoc... (opaque-origin blob)
  const input2 = 'href="blob:about:srcdoc?foo"';
  const matches2 = input2.match(diagRe) || [];
  assertTrue(
    "diagnose regex matches blob:about:srcdoc style URLs",
    matches2.some((m) => m.startsWith("blob:about:srcdoc")),
  );

  // Regression: still matches https://...
  const input3 = 'background: url(https://example.com/x);';
  const matches3 = input3.match(diagRe) || [];
  assertTrue(
    "regression: diagnose regex still matches https://...",
    matches3.some((m) => m.includes("https://example.com")),
  );
}

// ── Summary ──────────────────────────────────────────────────────
console.log("");
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
