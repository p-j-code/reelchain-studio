// tests/storeMigrationGuard.smoke.mjs
//
// Phase 2 — Hydration crash guard: storyboard.scenes access in v<7 migration.
//
// Pins the guard added to migrationCallback.ts that prevents a TypeError
// when any persisted piece lacks `storyboard` or has `scenes` in a
// non-array shape. Exercises the ACTUAL module (not a re-implementation)
// so regressions in the source are caught.
//
// Run:
//   tsx --tsconfig apps/web/tsconfig.json tests/storeMigrationGuard.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { webcrypto } from "node:crypto";

if (typeof globalThis.crypto === "undefined") {
  // @ts-ignore Node's webcrypto is API-compatible.
  globalThis.crypto = webcrypto;
}

if (typeof globalThis.DOMException === "undefined") {
  class ShimDOMException extends Error {
    constructor(message, name) {
      super(message);
      this.name = name ?? "DOMException";
    }
  }
  globalThis.DOMException = ShimDOMException;
}

// ── Inline pass/fail harness ────────────────────────────────────────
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
  if (JSON.stringify(actual) === JSON.stringify(expected)) pass(name);
  else fail(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

// ── Load module under test ──────────────────────────────────────────
const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

const { runStoreMigration } = await import(
  join(repoRoot, "apps/web/src/store/piece/migrationCallback.ts")
);

// ── Group M — Malformed pieces (the crash guard) ────────────────────

// M1: piece with no storyboard key at all
{
  const result = runStoreMigration({ pieces: { p1: { id: "p1" } } }, 6);
  const p = result.pieces["p1"];
  assertTrue("M1: no throw when storyboard missing", true);
  assertTrue("M1: captionScaleMigratedV2 stamped", p.captionScaleMigratedV2 === true);
  assertTrue("M1: storyboard not synthesized", p.storyboard === undefined);
}

// M2: piece with storyboard present but no scenes key
{
  const result = runStoreMigration(
    { pieces: { p2: { id: "p2", storyboard: {} } } },
    6,
  );
  const p = result.pieces["p2"];
  assertTrue("M2: no throw when scenes missing", true);
  assertTrue("M2: captionScaleMigratedV2 stamped", p.captionScaleMigratedV2 === true);
}

// M3: piece with storyboard.scenes === null
{
  const result = runStoreMigration(
    { pieces: { p3: { id: "p3", storyboard: { scenes: null } } } },
    6,
  );
  const p = result.pieces["p3"];
  assertTrue("M3: no throw when scenes is null", true);
  assertTrue("M3: captionScaleMigratedV2 stamped", p.captionScaleMigratedV2 === true);
}

// M4: piece with storyboard.scenes as a non-array object
{
  const result = runStoreMigration(
    { pieces: { p4: { id: "p4", storyboard: { scenes: {} } } } },
    6,
  );
  const p = result.pieces["p4"];
  assertTrue("M4: no throw when scenes is non-array object", true);
  assertTrue("M4: captionScaleMigratedV2 stamped", p.captionScaleMigratedV2 === true);
}

// M5: mixed batch — one well-formed + three malformed
{
  const input = {
    pieces: {
      p_good: {
        storyboard: {
          scenes: [{ captionOverrides: { fontSizePx: 10 } }],
        },
      },
      p_nostory: {},
      p_nullscenes: { storyboard: { scenes: null } },
      p_noscenes: { storyboard: {} },
    },
  };
  const result = runStoreMigration(input, 6);
  const { p_good, p_nostory, p_nullscenes, p_noscenes } = result.pieces;

  assertTrue("M5: no throw on mixed batch", true);
  assertTrue(
    "M5: p_good scene fontSizePx scaled ×3",
    p_good.storyboard.scenes[0].captionOverrides.fontSizePx === 30,
  );
  assertTrue("M5: p_good flagged", p_good.captionScaleMigratedV2 === true);
  assertTrue("M5: p_nostory flagged", p_nostory.captionScaleMigratedV2 === true);
  assertTrue("M5: p_nullscenes flagged", p_nullscenes.captionScaleMigratedV2 === true);
  assertTrue("M5: p_noscenes flagged", p_noscenes.captionScaleMigratedV2 === true);
}

// ── Group I — Idempotency ───────────────────────────────────────────

// I1: already-stamped piece passes through unchanged (no double-scale)
{
  const input = {
    pieces: {
      p_stamped: {
        captionScaleMigratedV2: true,
        storyboard: {
          scenes: [{ captionOverrides: { fontSizePx: 20 } }],
        },
      },
    },
  };
  const result = runStoreMigration(input, 6);
  const p = result.pieces["p_stamped"];
  assertTrue(
    "I1: pre-stamped fontSizePx not doubled",
    p.storyboard.scenes[0].captionOverrides.fontSizePx === 20,
  );
  assertTrue("I1: flag remains true", p.captionScaleMigratedV2 === true);
}

// I2: piece with empty scenes array — no crash, flag stamped
{
  const result = runStoreMigration(
    { pieces: { p_empty: { storyboard: { scenes: [] } } } },
    6,
  );
  const p = result.pieces["p_empty"];
  assertTrue("I2: empty scenes array no throw", true);
  assertTrue("I2: flag stamped", p.captionScaleMigratedV2 === true);
}

// I3: valid scenes array, scene has no captionOverrides — null-safe scene path
{
  const result = runStoreMigration(
    {
      pieces: {
        p_noovrids: {
          storyboard: { scenes: [{ composition: "solo" }] },
        },
      },
    },
    6,
  );
  const p = result.pieces["p_noovrids"];
  assertTrue("I3: no captionOverrides in scene — no throw", true);
  assertTrue("I3: flag stamped", p.captionScaleMigratedV2 === true);
  assertTrue(
    "I3: scene.composition preserved",
    p.storyboard.scenes[0].composition === "solo",
  );
}

// ── Result ──────────────────────────────────────────────────────────
if (failures > 0) {
  console.error(`\n${failures} test(s) FAILED.`);
  process.exit(1);
} else {
  console.log(`\nAll ${passes} tests passed.`);
}
