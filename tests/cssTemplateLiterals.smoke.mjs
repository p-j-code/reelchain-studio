// tests/cssTemplateLiterals.smoke.mjs
//
// v0.25.4 — guard rail for a foot-gun I shipped twice.
//
// `baseStyles.ts` and the `css:` fields inside `cssAnimationLibrary.ts`
// store CSS as TypeScript template literals (`return \`<style>...\``).
// Backticks inside the literal terminate it with no implicit escaping,
// so any CSS comment that backtick-quotes an identifier (like
// `\`.pane { height: 100% }\``) is a syntax error that fails the build
// well before any test would catch it.
//
// I shipped this regression in v0.25.1 (9 stray backticks in CSS
// comments) and again in v0.25.3 (a single backtick in a paragraph
// I wrote at 09:42 that I'd told myself off about at 09:38).
//
// This test scans both files and fails if a stray backtick lives
// inside the CSS template-literal regions. The error message points
// at the offending line so the fix is mechanical.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;

function checkBaseStyles() {
  const path = join(repoRoot, "packages/shared/src/render/baseStyles.ts");
  const src = readFileSync(path, "utf8");
  const lines = src.split("\n");

  // Locate the CSS template literal: bounded by a line whose trim is
  // exactly "return `" and a later line starting with "`.trim()".
  const start = lines.findIndex((l) => l.trim() === "return `");
  const end = lines.findIndex((l) => l.startsWith("`.trim()"));
  if (start < 0 || end < 0 || end <= start) {
    console.error(`baseStyles.ts: couldn't locate template literal`);
    failures++;
    return;
  }

  for (let i = start + 1; i < end; i++) {
    if (lines[i].includes("`")) {
      console.error(
        `baseStyles.ts:${i + 1}: stray backtick inside CSS template literal`,
      );
      console.error(`  > ${lines[i]}`);
      failures++;
    }
  }
}

function checkAnimationLibrary() {
  const path = join(
    repoRoot,
    "packages/shared/src/render/cssAnimationLibrary.ts",
  );
  const src = readFileSync(path, "utf8");
  const lines = src.split("\n");

  // Each animation entry has `css: \`\n…\n\`.trim()`. Find every
  // such region and scan inside.
  let inCss = false;
  let cssStartLine = -1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!inCss) {
      // Match either `css: \`` or just a `\`` at line end after a
      // line that ended with `css:` — we keep it strict.
      if (l.match(/^\s*css:\s*`\s*$/)) {
        inCss = true;
        cssStartLine = i;
      }
      continue;
    }
    // Inside a css: literal. The terminator is a line that starts
    // (possibly indented) with "`.trim()".
    if (l.match(/^\s*`\.trim\(\)/)) {
      inCss = false;
      continue;
    }
    if (l.includes("`")) {
      console.error(
        `cssAnimationLibrary.ts:${i + 1}: stray backtick inside ${
          "css: `…` literal opened at line " + (cssStartLine + 1)
        }`,
      );
      console.error(`  > ${l}`);
      failures++;
    }
  }
}

checkBaseStyles();
checkAnimationLibrary();

if (failures > 0) {
  console.error(`\n${failures} stray backtick(s) found.`);
  console.error(
    `Fix: replace backticks inside CSS comments with single quotes.`,
  );
  process.exit(1);
}
console.log("cssTemplateLiterals.smoke: OK");
