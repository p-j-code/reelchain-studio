// tests/sfxAudioFidelity.smoke.mjs
//
// BUG-4 + BUG-5 regression suite — SFX audio fidelity: epsilon boundary drop
// and alimiter insertion.
//
// Exercises:
//   - assertSfxManifestSafe with SFX_TRAILING_EPSILON_SEC boundary cases
//   - buildSfxFilterGraph alimiter insertion + amixout label wiring
//
// Run: npx tsx tests/sfxAudioFidelity.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

const { assertSfxManifestSafe, SFX_TRAILING_EPSILON_SEC } = await import(
  join(repoRoot, "apps/export-worker/src/validation.ts")
);
const { buildSfxFilterGraph } = await import(
  join(repoRoot, "apps/export-worker/src/mux.ts")
);

// ── Test infrastructure ─────────────────────────────────────────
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

const WORK_ROOT = join(repoRoot, "_sfx-fidelity-workroot");

console.log("══════════════════════════════════════════════════════════");
console.log("  BUG-4+BUG-5 — SFX audio fidelity: epsilon + alimiter");
console.log("══════════════════════════════════════════════════════════");

// ── TC-A1 — startSec === durationSec is dropped ─────────────────
{
  const result = assertSfxManifestSafe(
    [{ stagePath: "sfx/whoosh-1.mp3", startSec: 10 }],
    WORK_ROOT,
    10, // durationSec === startSec
  );
  assertTrue(
    "TC-A1 startSec === durationSec is dropped (epsilon boundary)",
    result.length === 0,
    `expected 0, got ${result.length}`,
  );
}

// ── TC-A2 — startSec at the epsilon boundary is dropped ─────────
{
  // startSec exactly at the epsilon boundary — should be dropped.
  const atBoundary = 10 - SFX_TRAILING_EPSILON_SEC;
  const result = assertSfxManifestSafe(
    [{ stagePath: "sfx/click-1.mp3", startSec: atBoundary }],
    WORK_ROOT,
    10,
  );
  assertTrue(
    "TC-A2 startSec at epsilon boundary is dropped",
    result.length === 0,
    `expected 0, got ${result.length} (atBoundary=${atBoundary})`,
  );
}

// ── TC-A3 — startSec just below the epsilon boundary survives ───
{
  // One millisecond below the boundary — should survive.
  const justBelow = 10 - SFX_TRAILING_EPSILON_SEC - 0.001;
  const result = assertSfxManifestSafe(
    [{ stagePath: "sfx/chime-1.mp3", startSec: justBelow }],
    WORK_ROOT,
    10,
  );
  assertTrue(
    "TC-A3 startSec just below epsilon boundary survives",
    result.length === 1,
    `expected 1, got ${result.length} (justBelow=${justBelow})`,
  );
}

// ── TC-A4 — alimiter present in filterComplex when SFX present + haveAudio=true
{
  const graph = buildSfxFilterGraph(
    [{ startSec: 1.0 }],
    true, // haveAudio
    10,
  );
  assertTrue(
    "TC-A4 alimiter present with haveAudio=true",
    graph !== null && graph.filterComplex.includes("alimiter=limit=0.98"),
    `filterComplex=${graph?.filterComplex}`,
  );
}

// ── TC-A5 — alimiter present when SFX present + haveAudio=false ─
{
  const graph = buildSfxFilterGraph(
    [{ startSec: 1.0 }],
    false, // no master audio
    10,
  );
  assertTrue(
    "TC-A5 alimiter present with haveAudio=false (silence bed path)",
    graph !== null && graph.filterComplex.includes("alimiter=limit=0.98"),
    `filterComplex=${graph?.filterComplex}`,
  );
}

// ── TC-A6 — audioMapArg is still "[aout]" with limiter wired ────
{
  const graph = buildSfxFilterGraph(
    [{ startSec: 2.0, gainDb: -3 }],
    true,
    10,
  );
  assertTrue(
    "TC-A6 audioMapArg === [aout] with limiter",
    graph?.audioMapArg === "[aout]",
    `audioMapArg=${graph?.audioMapArg}`,
  );
}

// ── TC-A7 — empty sfxEntries returns null (limiter not inserted) ─
{
  const graph = buildSfxFilterGraph([], true, 10);
  assertTrue(
    "TC-A7 empty sfxEntries returns null (no alimiter path invoked)",
    graph === null,
    `expected null, got ${JSON.stringify(graph)}`,
  );
}

// ── TC-A8 — amix retains normalize=0 (no ducking regression) ────
{
  const graph = buildSfxFilterGraph(
    [{ startSec: 0.5 }, { startSec: 2.0 }],
    true,
    10,
  );
  assertTrue(
    "TC-A8 amix retains normalize=0 (no ducking regression)",
    graph !== null &&
      graph.filterComplex.includes("amix=inputs=3:duration=longest:normalize=0"),
    `filterComplex=${graph?.filterComplex}`,
  );
}

// ── TC-A9 — filter chain ordering: amix must appear before alimiter
{
  const graph = buildSfxFilterGraph([{ startSec: 1.0 }], true, 10);
  assertTrue(
    "TC-A9 amix appears before alimiter in filterComplex",
    graph !== null &&
      graph.filterComplex.indexOf("amix=") < graph.filterComplex.indexOf("alimiter="),
    `filterComplex=${graph?.filterComplex}`,
  );
}

// ── TC-A10 — intermediate label [amixout] links amix to alimiter ─
{
  const graph = buildSfxFilterGraph([{ startSec: 1.0 }], true, 10);
  assertTrue(
    "TC-A10 [amixout] label connects amix → alimiter",
    graph !== null &&
      graph.filterComplex.includes("[amixout]") &&
      graph.filterComplex.includes("[amixout]alimiter"),
    `filterComplex=${graph?.filterComplex}`,
  );
}

// ── Summary ─────────────────────────────────────────────────────
console.log("");
console.log("══════════════════════════════════════════════════════════");
console.log(`${passes} passed, ${failures} failed`);
console.log("══════════════════════════════════════════════════════════");

if (failures > 0) process.exit(1);
