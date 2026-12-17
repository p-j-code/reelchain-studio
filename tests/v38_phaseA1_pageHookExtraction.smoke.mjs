// tests/v38_phaseA1_pageHookExtraction.smoke.mjs
//
// Locks the v0.38-phase-A1 page-hook extraction contract.
//
// Background: the ~700-line page-side hook (the IIFE that installs
// window.__reelchainExportWorker inside the headless browser) used to
// live inside a template literal in apps/export-worker/src/exportReel.ts.
// Phase A1 moved it out to a standalone pageHook.js file loaded at
// module init via readFileSync. This smoke locks the move so a future
// refactor can't silently re-inline the script, drop the build `cp`
// step (which would break production but not dev), or re-introduce
// double-escaped regexes.
//
// v0.38-phaseC1 update — the entire export-worker `exportReel` surface
// was decomposed into a directory: pageHook.js now lives at
// apps/export-worker/src/exportReel/pageHook.js, the readFileSync
// loader is in exportReel/index.ts (the orchestrator), and the build
// script's `cp` copies into dist/exportReel/. The shim at
// apps/export-worker/src/exportReel.ts is a one-liner re-export.
// Assertion *intent* is preserved verbatim from the A1 contract; only
// the paths it reads + the build-script literal it checks are updated.
//
// Run via: `npx tsx tests/v38_phaseA1_pageHookExtraction.smoke.mjs`
//
// Assertion totals: PART_A 8 → 8 total.

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");

let partAPassed = 0;
let partAFailed = 0;

function assert(cond, label) {
  if (cond) {
    partAPassed++;
    console.log(`  ok  ${label}`);
  } else {
    partAFailed++;
    console.log(`  FAIL  ${label}`);
  }
}

// v0.38-phaseC1 — pageHook.js moved into exportReel/, and the loader
// moved from exportReel.ts (now a shim) to exportReel/index.ts (the
// orchestrator). The shim path stays in scope only for assertion #5
// (which still passes — the shim doesn't contain the IIFE either).
const hookPath = resolve(
  repoRoot,
  "apps/export-worker/src/exportReel/pageHook.js",
);
const orchestratorPath = resolve(
  repoRoot,
  "apps/export-worker/src/exportReel/index.ts",
);
const shimPath = resolve(
  repoRoot,
  "apps/export-worker/src/exportReel.ts",
);
const pkgPath = resolve(repoRoot, "apps/export-worker/package.json");

// ── PART A — extraction contract ─────────────────────────────────────
//
// All 8 assertions live in one part because the phase is a pure mechanical
// move with one structural shape to lock. Future phases that touch the
// hook (extracting helpers, refactoring regexes, etc.) will get their own
// smoke files; this one stays focused on "the file moved, nothing else
// changed".

console.log("PART A — pageHook.js extraction contract");

// 1. The new file exists. Without this, every other assertion is moot
// — but the others still run so a partial regression surfaces all the
// affected dimensions in one pass.
assert(
  existsSync(hookPath),
  "apps/export-worker/src/exportReel/pageHook.js exists",
);

// Read once after the existence check; an empty string for the missing
// case keeps the substring assertions below well-defined (they just
// fail, instead of throwing). Same for orchestrator/shim/package.json.
const hookSrc = existsSync(hookPath) ? readFileSync(hookPath, "utf8") : "";
const orchestratorSrc = existsSync(orchestratorPath)
  ? readFileSync(orchestratorPath, "utf8")
  : "";
const shimSrc = existsSync(shimPath) ? readFileSync(shimPath, "utf8") : "";
const pkgSrc = existsSync(pkgPath) ? readFileSync(pkgPath, "utf8") : "";

// 2. The IIFE's final assignment is present — this is the load-time
// signal the worker's page.waitForFunction polls on right after
// navigation. If this string is missing, the hook either didn't get
// extracted or the extraction truncated.
assert(
  hookSrc.includes("window.__reelchainExportWorker = api;"),
  "pageHook.js contains the IIFE's final api assignment",
);

// 3. The IIFE's function name is present. Together with #2 this pins
// the IIFE's identity: same outer shape as the pre-A1 template literal.
assert(
  hookSrc.includes("installExportWorkerHook"),
  "pageHook.js contains installExportWorkerHook (the IIFE's function name)",
);

// 4. Zero double-escaped regex sequences. Inside the old template
// literal, regex backslashes had to be doubled (/\\bscene-(\\d+)\\b/);
// in a real .js file the regex is /\bscene-(\d+)\b/. Catching \\b OR
// \\d in one shot — if either survived, the move was incomplete.
//
// Using a regex string literal (not /\\\\[bd]/) so the matcher itself
// is unambiguous: we're looking for the two-character sequence
// (backslash, backslash) followed by b or d.
{
  const doubleEscapeRegex = /\\\\[bd]/;
  assert(
    !doubleEscapeRegex.test(hookSrc),
    "pageHook.js contains no double-escaped \\\\b or \\\\d regex sequences",
  );
}

// 5. The original copy of the IIFE in exportReel.ts is gone. v0.38-phaseC1
// — exportReel.ts is now a re-export shim; it's even *more* obviously
// devoid of the IIFE post-C1. The shim's brevity is the new structural
// signal here.
assert(
  !shimSrc.includes("installExportWorkerHook"),
  "exportReel.ts (shim) no longer contains installExportWorkerHook",
);

// 6. The new readFileSync loader is wired up — both the API and the
// filename it loads. Two substrings combined into one assertion since
// they together describe a single contract ("the loader is present and
// points at the right file"). v0.38-phaseC1 — the loader migrated from
// exportReel.ts into exportReel/index.ts (the orchestrator); the
// assertion follows it there.
assert(
  orchestratorSrc.includes("readFileSync") &&
    orchestratorSrc.includes("pageHook.js"),
  "exportReel/index.ts contains readFileSync and references pageHook.js",
);

// 7. The build script copies pageHook.js into dist/ — required for the
// production runtime where __dirname resolves to dist/. Without this
// the dev path (tsx watch from src/) works but `npm start` from dist/
// throws ENOENT at module init. v0.38-phaseC1 — the cp source +
// destination both moved into exportReel/ alongside the loader.
{
  let scriptsBuild = "";
  try {
    const pkg = JSON.parse(pkgSrc);
    scriptsBuild = (pkg.scripts && pkg.scripts.build) || "";
  } catch {
    // Leave empty; the assertion below fails.
  }
  assert(
    scriptsBuild.includes(
      "cp src/exportReel/pageHook.js dist/exportReel/pageHook.js",
    ),
    "package.json scripts.build copies pageHook.js into dist/exportReel/",
  );
}

// 8. Line count sanity. The pre-extraction IIFE was ~740 lines; ≥ 500
// catches a truncated copy (e.g. a botched sed range or an editor that
// silently dropped half the file). Avoids being so tight that
// legitimate future shrinkage trips it.
{
  const lineCount = hookSrc.split("\n").length;
  assert(
    lineCount >= 500,
    `pageHook.js line count ≥ 500 (actual: ${lineCount})`,
  );
}

// ── Summary ──────────────────────────────────────────────────────────

console.log("");
console.log(`PART_A ${partAPassed}/${partAPassed + partAFailed} passed`);
if (partAFailed > 0) process.exit(1);
