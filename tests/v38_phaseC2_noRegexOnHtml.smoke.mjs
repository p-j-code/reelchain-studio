// tests/v38_phaseC2_noRegexOnHtml.smoke.mjs
//
// Phase C2 sub-step 3 deliverable: static contract check that the
// HTML-structural regex passes are gone from stagingHtml.ts and
// stagingMaster.ts. This is the lint-level guard against a future
// commit accidentally reintroducing the regex approach the phase
// retired.
//
// Five checks:
//   1. stagingHtml.ts has no `.replace(/<...` HTML-opening-tag regex.
//   2. stagingMaster.ts has no `.replace(/<...` either.
//   3. Both files import parse5.
//   4. htmlInject.ts is gone.
//   5. parse5Helpers.ts is present.
//
// The match pattern `\.replace\(\s*/<` targets the specific shape of
// "regex on an HTML opening tag" — i.e. `someString.replace(/<video.../,
// ...)`. Polaroid blob-key string substitution and asset-path regex
// (which operate on URL strings, not HTML structure) are NOT matched.
// This is intentional: the C2 plan explicitly carves out the polaroid
// substitution and the asset-path validation regex as legitimate
// non-structural string operations.
//
// Run via: `node tests/v38_phaseC2_noRegexOnHtml.smoke.mjs`

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");
const exportReelDir = resolve(
  repoRoot,
  "apps/export-worker/src/exportReel",
);

let passed = 0;
let failed = 0;

function assert(cond, label, detail) {
  if (cond) {
    passed++;
    console.log(`  ok  ${label}`);
  } else {
    failed++;
    console.log(`  FAIL  ${label}`);
    if (detail) console.log(detail);
  }
}

function readOptional(absPath) {
  try {
    return readFileSync(absPath, "utf8");
  } catch {
    return null;
  }
}

// Matches `.replace( /<...` — a `.replace()` call whose first argument
// is a regex literal that opens with `<`. The whitespace between `(`
// and `/` is tolerated; the `<` is the structural-HTML signal.
//
// This will NOT match regex literals like `/\.\/assets\/scene-\d+/`
// (asset-path validation — operates on URL strings, not HTML) or
// `/blob:[^"'\s<>]+/g` (blob-URL detection — operates on values
// extracted from attributes).
const HTML_STRUCTURE_REGEX_PATTERN = /\.replace\(\s*\/</;

function findStructuralRegexLines(src) {
  const lines = src.split("\n");
  const hits = [];
  for (let i = 0; i < lines.length; i++) {
    if (HTML_STRUCTURE_REGEX_PATTERN.test(lines[i])) {
      hits.push(`    L${i + 1}: ${lines[i].trim()}`);
    }
  }
  return hits;
}

// ── Check 1: stagingHtml.ts has no .replace(/<.../) ─────────────────
{
  const path = resolve(exportReelDir, "stagingHtml.ts");
  const src = readOptional(path);
  if (src === null) {
    assert(false, "stagingHtml.ts exists", `    missing: ${path}`);
  } else {
    const hits = findStructuralRegexLines(src);
    assert(
      hits.length === 0,
      "stagingHtml.ts has no .replace(/<...) HTML-structural regex",
      hits.length > 0 ? hits.join("\n") : null,
    );
  }
}

// ── Check 2: stagingMaster.ts has no .replace(/<.../) ───────────────
{
  const path = resolve(exportReelDir, "stagingMaster.ts");
  const src = readOptional(path);
  if (src === null) {
    assert(false, "stagingMaster.ts exists", `    missing: ${path}`);
  } else {
    const hits = findStructuralRegexLines(src);
    assert(
      hits.length === 0,
      "stagingMaster.ts has no .replace(/<...) HTML-structural regex",
      hits.length > 0 ? hits.join("\n") : null,
    );
  }
}

// ── Check 3: both files import parse5 ───────────────────────────────
{
  const stagingHtml = readOptional(resolve(exportReelDir, "stagingHtml.ts"));
  const stagingMaster = readOptional(
    resolve(exportReelDir, "stagingMaster.ts"),
  );
  const htmlImports = /from\s+["']parse5["']/.test(stagingHtml || "");
  const masterImports = /from\s+["']parse5["']/.test(stagingMaster || "");
  assert(
    htmlImports && masterImports,
    "stagingHtml.ts and stagingMaster.ts both import from 'parse5'",
    htmlImports
      ? masterImports
        ? null
        : "    stagingMaster.ts is missing the parse5 import"
      : "    stagingHtml.ts is missing the parse5 import",
  );
}

// ── Check 4: htmlInject.ts is gone ─────────────────────────────────
{
  const path = resolve(exportReelDir, "htmlInject.ts");
  assert(
    !existsSync(path),
    "htmlInject.ts no longer exists (deleted in C2)",
    existsSync(path) ? `    still present at: ${path}` : null,
  );
}

// ── Check 5: parse5Helpers.ts is present ───────────────────────────
{
  const path = resolve(exportReelDir, "parse5Helpers.ts");
  assert(
    existsSync(path),
    "parse5Helpers.ts exists (added in C2)",
    !existsSync(path) ? `    missing: ${path}` : null,
  );
}

// ── Summary ─────────────────────────────────────────────────────────

console.log("");
console.log(`Results: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
