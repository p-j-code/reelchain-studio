// tests/sfxExportMix.smoke.mjs
//
// v0.38-phase-6 (req #33, part 2) — Sound-effects export mixing proof.
//
// Exercises the two PURE security/mixing primitives the worker's SFX
// path is built on, directly (no ffmpeg spawn, no browser):
//
//   - assertSfxManifestSafe (apps/export-worker/src/validation.ts) —
//     the hard gate called at the HTTP edge before any staged path can
//     reach ffmpeg -i. Rejects path traversal + out-of-range startSec /
//     gainDb.
//
//   - buildSfxFilterGraph (apps/export-worker/src/mux.ts) — the pure
//     filter-graph builder. Strings-in / strings-out, which is exactly
//     why it's testable here without spawning anything. Asserts the
//     adelay onset math, amix input counting, the no-master silence
//     bed, and the per-SFX volume branch.
//
// Run with tsx (imports the real .ts modules, like
// aiAnimationWorkerExport.smoke.mjs and sfxPreviewScheduling.smoke.mjs):
//
//   npx tsx tests/sfxExportMix.smoke.mjs
//
// These import the REAL functions under test — not re-implementations —
// so a regression in the worker's actual mixing/validation logic fails
// this smoke.

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

const { buildSfxFilterGraph } = await import(
  join(repoRoot, "apps/export-worker/src/mux.ts")
);
const { assertSfxManifestSafe } = await import(
  join(repoRoot, "apps/export-worker/src/validation.ts")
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
/** Returns true iff `fn` throws. */
function threw(fn) {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}

// A platform-appropriate absolute workRoot for the path checks. Using a
// real absolute base keeps path.resolve deterministic across OSes.
const WORK_ROOT = join(repoRoot, "_sfx-smoke-workroot");

console.log("══════════════════════════════════════════════════════════");
console.log("  PHASE 6 — SFX EXPORT MIX — validation + filter-graph proof");
console.log("══════════════════════════════════════════════════════════");

// ── assertSfxManifestSafe ───────────────────────────────────────

// Case 1 — path traversal rejected.
assertTrue(
  "C1 rejects ../ traversal stagePath",
  threw(() =>
    assertSfxManifestSafe(
      [{ stagePath: "../../etc/passwd", startSec: 1 }],
      WORK_ROOT,
      10,
    ),
  ),
  "a traversal stagePath must throw",
);

// Case 2 — negative startSec is a business range violation: dropped, not thrown.
// (BUG-2 fix: finite-but-out-of-range startSec is now a soft drop.)
{
  const result = assertSfxManifestSafe(
    [{ stagePath: "sfx/whoosh-1.mp3", startSec: -1 }],
    WORK_ROOT,
    10,
  );
  assertTrue(
    "C2 negative startSec is dropped (not thrown)",
    result.length === 0,
    `expected empty array, got ${JSON.stringify(result)}`,
  );
}

// Case 3 — startSec > durationSec is a business range violation: dropped, not thrown.
// (BUG-2 fix: this is the exact stale-event scenario from reel re-fit.)
{
  const result = assertSfxManifestSafe(
    [{ stagePath: "sfx/whoosh-1.mp3", startSec: 11 }],
    WORK_ROOT,
    10,
  );
  assertTrue(
    "C3 startSec > durationSec is dropped (not thrown)",
    result.length === 0,
    `expected empty array, got ${JSON.stringify(result)}`,
  );
}

// Case 4 — gainDb of 99 rejected.
assertTrue(
  "C4 rejects out-of-range gainDb (99)",
  threw(() =>
    assertSfxManifestSafe(
      [{ stagePath: "sfx/whoosh-1.mp3", startSec: 1, gainDb: 99 }],
      WORK_ROOT,
      10,
    ),
  ),
);

// Case 5 — a fully valid manifest (all startSecs well within range) returns
// all entries (no drops, no throw).
{
  const result = assertSfxManifestSafe(
    [
      { stagePath: "sfx/whoosh-1.mp3", startSec: 0 },
      { stagePath: "sfx/click-1.mp3", startSec: 5.0, gainDb: -6 },
      { stagePath: "sfx/chime-1.mp3", startSec: 8.0, gainDb: 0 },
    ],
    WORK_ROOT,
    10,
  );
  assertTrue(
    "C5 valid manifest returns all 3 entries",
    result.length === 3,
    `expected 3, got ${result.length}`,
  );
}

// Extra (superset) — boundary cases: startSec === 0 is inclusive; gainDb at
// the -60/20 edges are accepted; an empty manifest returns an empty array.
// NOTE: startSec === durationSec is NOT accepted (BUG-4 fix — clips to silence).
{
  const result = assertSfxManifestSafe(
    [
      { stagePath: "sfx/impact-1.mp3", startSec: 0, gainDb: -60 },
      { stagePath: "sfx/error-1.mp3", startSec: 7.0, gainDb: 20 },
    ],
    WORK_ROOT,
    10,
  );
  assertTrue(
    "C5b accepts startSec at lower bound (0) and well inside range + gainDb edges",
    result.length === 2,
    `expected 2, got ${result.length}`,
  );
}
{
  const result = assertSfxManifestSafe([], WORK_ROOT, 10);
  assertTrue(
    "C5c empty manifest returns empty array (no-op)",
    Array.isArray(result) && result.length === 0,
    `expected [], got ${JSON.stringify(result)}`,
  );
}

// ── BUG-2 regression: out-of-range startSec drop ───────────────

// Case 11 — BUG-2 repro: stale entry dropped, in-range entry survives.
// Scenario: SFX attached at 9.6 s on a 10 s reel, then reel re-fitted to 8 s.
{
  const result = assertSfxManifestSafe(
    [
      { stagePath: "sfx/click-1.mp3", startSec: 3 },    // in-range (durationSec=8)
      { stagePath: "sfx/chime-1.mp3", startSec: 9.6 },  // stale after re-fit
    ],
    WORK_ROOT,
    8,
  );
  assertTrue(
    "C11 out-of-range entry dropped; in-range entry survives (BUG-2 repro)",
    result.length === 1 && result[0].stagePath === "sfx/click-1.mp3",
    `expected [{stagePath:"sfx/click-1.mp3"}], got ${JSON.stringify(result)}`,
  );
}

// Case 12 — NaN startSec still throws (security gate: corrupts adelay graph).
assertTrue(
  "C12 NaN startSec still throws (security gate)",
  threw(() =>
    assertSfxManifestSafe(
      [{ stagePath: "sfx/a.mp3", startSec: NaN }],
      WORK_ROOT,
      10,
    ),
  ),
);

// Case 13 — Infinity startSec still throws (security gate).
assertTrue(
  "C13 Infinity startSec still throws (security gate)",
  threw(() =>
    assertSfxManifestSafe(
      [{ stagePath: "sfx/a.mp3", startSec: Infinity }],
      WORK_ROOT,
      10,
    ),
  ),
);

// Case 14 — mixed manifest: traversal entry aborts entire call (not a soft drop).
assertTrue(
  "C14 traversal stagePath aborts entire call even with valid sibling",
  threw(() =>
    assertSfxManifestSafe(
      [
        { stagePath: "sfx/valid.mp3", startSec: 1 },
        { stagePath: "../../etc/passwd", startSec: 2 },
      ],
      WORK_ROOT,
      10,
    ),
  ),
);

// Case 15 — empty manifest returns empty array (not void, not null).
{
  const result = assertSfxManifestSafe([], WORK_ROOT, 10);
  assertTrue(
    "C15 empty manifest returns empty array (not void/null)",
    Array.isArray(result) && result.length === 0,
    `expected [], got ${JSON.stringify(result)}`,
  );
}

// ── Case 16 — shape: wrong prefix ("assets/...") rejected ───────────────
assertTrue(
  "C16 rejects stagePath with wrong prefix (assets/whoosh-1.mp3)",
  threw(() =>
    assertSfxManifestSafe(
      [{ stagePath: "assets/whoosh-1.mp3", startSec: 1 }],
      WORK_ROOT,
      10,
    ),
  ),
  "shape mismatch must throw",
);

// ── Case 17 — shape: nested subdir rejected ──────────────────────────────
assertTrue(
  "C17 rejects stagePath with nested subdir (sfx/sub/whoosh-1.mp3)",
  threw(() =>
    assertSfxManifestSafe(
      [{ stagePath: "sfx/sub/whoosh-1.mp3", startSec: 1 }],
      WORK_ROOT,
      10,
    ),
  ),
  "nested subdir must throw",
);

// ── Case 18 — shape: leading "./" rejected ───────────────────────────────
assertTrue(
  "C18 rejects stagePath with leading ./ (./sfx/whoosh-1.mp3)",
  threw(() =>
    assertSfxManifestSafe(
      [{ stagePath: "./sfx/whoosh-1.mp3", startSec: 1 }],
      WORK_ROOT,
      10,
    ),
  ),
  "./sfx/... form must throw (shape mismatch)",
);

// ── Case 19 — allowlist: valid shape but unknown catalog entry rejected ───
assertTrue(
  "C19 rejects sfx/evil.mp3 — valid shape but not in catalog",
  threw(() =>
    assertSfxManifestSafe(
      [{ stagePath: "sfx/evil.mp3", startSec: 1 }],
      WORK_ROOT,
      10,
    ),
  ),
  "unknown catalog filename must throw",
);

// ── Case 20 — allowlist: all 10 catalog filenames are accepted ───────────
{
  const allCatalog = [
    "whoosh-1.mp3", "click-1.mp3", "chime-1.mp3", "impact-1.mp3", "pop-1.mp3",
    "swipe-1.mp3", "notification-1.mp3", "swoosh-1.mp3", "success-1.mp3", "error-1.mp3",
  ];
  const entries = allCatalog.map((f, i) => ({
    stagePath: `sfx/${f}`,
    startSec: i * 0.5,
  }));
  const result = assertSfxManifestSafe(entries, WORK_ROOT, 20);
  assertTrue(
    "C20 all 10 catalog filenames accepted",
    result.length === 10,
    `expected 10, got ${result.length}`,
  );
}

// ── buildSfxFilterGraph ─────────────────────────────────────────

// Case 6 — empty list short-circuits to null (caller keeps old path).
assertTrue(
  "C6 buildSfxFilterGraph([], true, 10) === null",
  buildSfxFilterGraph([], true, 10) === null,
);

// Case 7 — one SFX + master audio: adelay onset + amix=inputs=2.
{
  const g = buildSfxFilterGraph([{ startSec: 2.5, gainDb: undefined }], true, 10);
  assertTrue("C7 returns a graph object", g !== null);
  assertTrue(
    "C7 filterComplex contains adelay=2500|2500",
    !!g && g.filterComplex.includes("adelay=2500|2500"),
    g ? g.filterComplex : "null",
  );
  assertTrue(
    "C7 filterComplex contains amix=inputs=2 (master + 1 sfx)",
    !!g && g.filterComplex.includes("amix=inputs=2"),
    g ? g.filterComplex : "null",
  );
  assertTrue(
    "C7 audioMapArg is [aout]",
    !!g && g.audioMapArg === "[aout]",
  );
  // master is input [1]; the single SFX must be input [2].
  assertTrue(
    "C7 SFX reads from input [2:a] with aformat head (master is [1])",
    !!g && g.filterComplex.includes("[2:a]aformat="),
    g ? g.filterComplex : "null",
  );
  // No gain → no volume filter.
  assertTrue(
    "C7 omits volume filter when gainDb undefined",
    !!g && !g.filterComplex.includes("volume="),
  );
  // duration=longest + normalize=0 must be present (A/V-length policy).
  assertTrue(
    "C7 amix uses duration=longest:normalize=0",
    !!g && g.filterComplex.includes("amix=inputs=2:duration=longest:normalize=0"),
  );
}

// ── Case 7b — normalization: aformat present on master + every SFX ─────
{
  // Two SFX to verify per-SFX normalization, not just a lucky first-input match.
  const g2 = buildSfxFilterGraph(
    [{ startSec: 1 }, { startSec: 2 }],
    true,  // haveAudio → master [1:a] + SFX [2:a] + SFX [3:a] = 3 inputs
    10,
  );
  assertTrue("C7b returns graph object", g2 !== null);
  // Count aformat= occurrences: expect 1 (master) + 2 (SFX) = 3.
  const count7b = ((g2 && g2.filterComplex.match(/aformat=/g)) || []).length;
  assertTrue(
    "C7b aformat present on master + all 2 SFX inputs (3 occurrences)",
    count7b === 3,
    `expected 3 aformat= occurrences, got ${count7b}: ${g2 ? g2.filterComplex : "null"}`,
  );
  // amix input count still correct: master + 2 SFX = 3.
  assertTrue(
    "C7b amix=inputs=3 (master + 2 SFX)",
    !!g2 && g2.filterComplex.includes("amix=inputs=3"),
  );
}

// Case 8 — no master audio: silence bed + amix.
{
  const g = buildSfxFilterGraph([{ startSec: 0.5 }], false, 10);
  assertTrue("C8 returns a graph object", g !== null);
  assertTrue(
    "C8 filterComplex contains aevalsrc with explicit stereo+44100 format",
    !!g && g.filterComplex.includes("aevalsrc=0:channel_layout=stereo:sample_rate=44100"),
    g ? g.filterComplex : "null",
  );
  assertTrue(
    "C8 filterComplex contains amix",
    !!g && g.filterComplex.includes("amix=inputs=2"),
    g ? g.filterComplex : "null",
  );
  // No master → the single SFX reads from input [1:a] (no [1] master).
  assertTrue(
    "C8 SFX reads from input [1:a] with aformat head when no master audio",
    !!g && g.filterComplex.includes("[1:a]aformat="),
    g ? g.filterComplex : "null",
  );
}

// ── Case 8b — normalization: aformat on SFX + explicit format on sil bed ─
{
  const g2 = buildSfxFilterGraph(
    [{ startSec: 0.5 }, { startSec: 1.5 }],
    false,  // no master → sil + SFX [1:a] + SFX [2:a]
    10,
  );
  assertTrue("C8b returns graph object", g2 !== null);
  // Silence bed must declare stereo+44100 (not rely on ffmpeg defaults).
  assertTrue(
    "C8b silence bed declares channel_layout=stereo and sample_rate=44100",
    !!g2 &&
      g2.filterComplex.includes("channel_layout=stereo") &&
      g2.filterComplex.includes("sample_rate=44100"),
    g2 ? g2.filterComplex : "null",
  );
  // SFX inputs must each have an aformat head (2 SFX → 2 aformat=).
  const count8b = ((g2 && g2.filterComplex.match(/aformat=/g)) || []).length;
  assertTrue(
    "C8b aformat present on all 2 SFX inputs (2 occurrences; sil uses native params)",
    count8b === 2,
    `expected 2 aformat= occurrences, got ${count8b}: ${g2 ? g2.filterComplex : "null"}`,
  );
  // amix input count: sil + 2 SFX = 3.
  assertTrue(
    "C8b amix=inputs=3 (sil + 2 SFX)",
    !!g2 && g2.filterComplex.includes("amix=inputs=3"),
  );
}

// Case 9 — two SFX + master: amix=inputs=3.
{
  const g = buildSfxFilterGraph(
    [{ startSec: 1.5 }, { startSec: 3.0 }],
    true,
    10,
  );
  assertTrue(
    "C9 two SFX + master → amix=inputs=3",
    !!g && g.filterComplex.includes("amix=inputs=3"),
    g ? g.filterComplex : "null",
  );
  assertTrue(
    "C9 second SFX from input [3:a] has aformat head",
    !!g && g.filterComplex.includes("[3:a]aformat="),
    g ? g.filterComplex : "null",
  );
  assertTrue(
    "C9 second SFX still delayed to 3000ms",
    !!g && g.filterComplex.includes("adelay=3000|3000"),
    g ? g.filterComplex : "null",
  );
}

// Case 10 — non-zero gainDb emits a volume filter before adelay.
{
  const g = buildSfxFilterGraph([{ startSec: 1, gainDb: -6 }], true, 10);
  assertTrue(
    "C10 non-zero gainDb → volume=-6dB in filterComplex",
    !!g && g.filterComplex.includes("volume=-6dB"),
    g ? g.filterComplex : "null",
  );
  assertTrue(
    "C10 volume precedes adelay in the SFX branch",
    !!g && g.filterComplex.includes("volume=-6dB,adelay=1000|1000"),
    g ? g.filterComplex : "null",
  );
}

// Extra (superset) — gainDb === 0 must NOT emit a volume filter (unity).
{
  const g = buildSfxFilterGraph([{ startSec: 1, gainDb: 0 }], true, 10);
  assertTrue(
    "C10b gainDb=0 omits volume filter (unity gain)",
    !!g && !g.filterComplex.includes("volume="),
    g ? g.filterComplex : "null",
  );
}

// ── Summary ─────────────────────────────────────────────────────
console.log("");
console.log("══════════════════════════════════════════════════════════");
console.log(`${passes} passed, ${failures} failed`);
console.log("══════════════════════════════════════════════════════════");

if (failures > 0) process.exit(1);
