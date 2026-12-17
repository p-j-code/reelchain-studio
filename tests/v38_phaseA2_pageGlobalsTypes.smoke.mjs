// tests/v38_phaseA2_pageGlobalsTypes.smoke.mjs
//
// Locks the v0.38-phase-A2 ambient-globals contract.
//
// Background: in Phase A2 we introduced apps/export-worker/src/
// pageGlobals.d.ts to type the page-side surface installed by
// pageHook.js, and rewrote the page.evaluate / page.waitForFunction
// bodies in exportReel.ts to use bare `window.__reelchain*` accesses
// instead of inline `(window as unknown as { ... })` cast wrappers.
//
// This smoke locks the declaration file's shape and asserts the cast
// wrappers are gone from the worker's evaluate sites. Static check
// only — no need to spin up the worker. Run via:
//   npx tsx tests/v38_phaseA2_pageGlobalsTypes.smoke.mjs
//
// Assertion totals: PART_A 8 → 8 total.

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

// v0.38-phaseC1 — the monolithic apps/export-worker/src/exportReel.ts
// was decomposed into apps/export-worker/src/exportReel/* (10 files).
// The shim at apps/export-worker/src/exportReel.ts is now ~19 lines.
// This smoke pre-dates the decomposition and reads exportReel.ts as
// one big string to grep substrings in. The helper below returns the
// concatenation of (the shim + every file under exportReel/) so all
// existing substring assertions resolve regardless of which module
// the substring landed in post-C1. Call sites switch from
// `__c1ReadWorker(exportReelPath)` to
// `__c1ReadWorker(exportReelPath)`.
import { readdirSync as __readdirSync } from "node:fs";

function __c1ReadWorker(p) {
  const isExportReel =
    typeof p === "string" &&
    (p.endsWith("/apps/export-worker/src/exportReel.ts") ||
      p.endsWith("\\apps\\export-worker\\src\\exportReel.ts"));
  if (!isExportReel) return readFileSync(p, "utf8");
  // Resolve the exportReel/ directory relative to the path the test
  // was about to read — that's the per-test repoRoot the harness
  // computed, so this works without re-deriving it.
  const dir = p.replace(/exportReel\.ts$/, "exportReel");
  const parts = [readFileSync(p, "utf8")];
  for (const name of __readdirSync(dir)) {
    parts.push(readFileSync(dir + "/" + name, "utf8"));
  }
  return parts.join("\n\n");
}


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

// v0.38-phaseC1 — pageGlobals.d.ts moved from apps/export-worker/src/
// to apps/export-worker/src/exportReel/ alongside pageHook.js and the
// orchestrator. The path is the only thing that changes; the type-
// declaration shape itself is byte-identical except for the
// PageTimingSnapshot import which now resolves from ./timing.js (the
// new home of that interface) instead of ./exportReel.js.
const dtsPath = resolve(
  repoRoot,
  "apps/export-worker/src/exportReel/pageGlobals.d.ts",
);
const exportReelPath = resolve(
  repoRoot,
  "apps/export-worker/src/exportReel.ts",
);

// ── PART A — ambient declarations + cast removal contract ───────────
//
// All 8 assertions are one logical part — the declaration file's shape
// and the worker's evaluate sites are two halves of the same contract
// (the .d.ts is only useful if the evaluate sites stop casting).

console.log("PART A — pageGlobals.d.ts + cast removal contract");

// 1. The declaration file exists.
assert(
  existsSync(dtsPath),
  "apps/export-worker/src/pageGlobals.d.ts exists",
);

// Read sources once; empty string for the missing case keeps the
// substring assertions below well-defined.
const dtsSrc = existsSync(dtsPath) ? readFileSync(dtsPath, "utf8") : "";
const exportReelSrc = existsSync(exportReelPath)
  ? __c1ReadWorker(exportReelPath)
  : "";

// 2. The file is a `declare global { interface Window { ... } }`
// module augmentation. Both substrings together pin the augmentation
// shape — `declare global` alone could be augmenting something else,
// and `interface Window` alone could be a non-global declaration.
assert(
  dtsSrc.includes("declare global") && dtsSrc.includes("interface Window"),
  "pageGlobals.d.ts uses `declare global { interface Window { ... } }`",
);

// 3. All eight expected window members are declared. Each is checked
// individually so a partial regression surfaces which member is gone.
{
  const expectedMembers = [
    "__reelchainExportWorker",
    "__reelchainExportMode",
    "__reelchainExportSceneMeta",
    "__reelchainExportTimingSnapshot",
    "__reelchainExportTimingEnabled",
    "__reelchainPlayerSetActiveScene",
    "MASTER_FRAME_URLS",
    "MASTER_FRAME_FPS",
  ];
  const missing = expectedMembers.filter((m) => !dtsSrc.includes(m));
  assert(
    missing.length === 0,
    `all 8 window members declared (missing: ${missing.join(", ") || "none"})`,
  );
}

// 4. The file ends with `export {};` — required to make the file a
// module so `declare global` works as augmentation rather than
// global script declaration. Matched with a trailing-anchor regex
// that tolerates trailing whitespace / newlines.
assert(
  /export\s*\{\s*\}\s*;?\s*$/.test(dtsSrc),
  "pageGlobals.d.ts ends with `export {};` (module augmentation marker)",
);

// 5. The worker's setTime page.evaluate body uses the bare access
// pattern. This is the canonical "happy path" call — if the wrapper
// returned, this string wouldn't appear.
assert(
  exportReelSrc.includes("window.__reelchainExportWorker.setTime"),
  "exportReel.ts: `window.__reelchainExportWorker.setTime` is a bare access",
);

// 6. The ready() call is also bare. Two bare-access checks (5 + 6)
// because regressing one without the other is plausible: an editor
// "fix" might re-introduce the cast on only the setTime body, which
// runs once per frame, while leaving the once-per-export ready call
// alone.
assert(
  exportReelSrc.includes("window.__reelchainExportWorker.ready"),
  "exportReel.ts: `window.__reelchainExportWorker.ready` is a bare access",
);

// 7. At most 2 `as unknown as {` casts remain in exportReel.ts. Pre-A2
// count was 6 (four window casts + two _pageSnap casts); A2 removes
// the four window casts, leaving the two _pageSnap casts that Phase
// A3 cleans up. > 2 means a window cast survived; we want a hard
// upper bound, not a "≤ pre-phase count" weak check.
{
  const matches = exportReelSrc.match(/as unknown as \{/g) || [];
  assert(
    matches.length <= 2,
    `exportReel.ts has \u2264 2 \`as unknown as {\` casts (actual: ${matches.length})`,
  );
}

// 8. PageTimingSnapshot is exported from exportReel.ts. The .d.ts
// `import type { PageTimingSnapshot }` depends on this; without the
// export, the .d.ts itself wouldn't type-check. Anchored at line
// start so we catch the declaration, not a stray substring.
assert(
  /^export interface PageTimingSnapshot\b/m.test(exportReelSrc),
  "exportReel.ts: PageTimingSnapshot interface is exported",
);

// ── Summary ──────────────────────────────────────────────────────────

console.log("");
console.log(`PART_A ${partAPassed}/${partAPassed + partAFailed} passed`);
if (partAFailed > 0) process.exit(1);
