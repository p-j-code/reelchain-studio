// tests/pieceMigrationV10.smoke.mjs
//
// v0.38 Phase 2 — Store migration v10 smoke test.
//
// Verifies the applyV10Migration helper (and the fromVersion<10 gate
// in runStoreMigration) against four invariants:
//
//   Case 1: Well-formed v9 piece → sfx stamped to [], every scene
//           gets outTransition: null, other fields preserved.
//   Case 2: Malformed piece (no storyboard) → returned untouched,
//           no throw.
//   Case 3: Idempotency — existing sfx / outTransition are NOT
//           overwritten by the ?? defaults.
//   Case 4: Version gate — runStoreMigration at fromVersion=10 is
//           a no-op; pieces with sfx + outTransition survive intact.
//
// Run:
//   node --import tsx/esm tests/pieceMigrationV10.smoke.mjs
// OR:
//   npx tsx tests/pieceMigrationV10.smoke.mjs

import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// ── shims needed so Zustand's persist middleware can initialise ────

if (typeof globalThis.localStorage === "undefined") {
  class LocalStorageShim {
    constructor() { this._map = new Map(); }
    getItem(k) { return this._map.has(k) ? this._map.get(k) : null; }
    setItem(k, v) { this._map.set(k, String(v)); }
    removeItem(k) { this._map.delete(k); }
    clear() { this._map.clear(); }
  }
  globalThis.localStorage = new LocalStorageShim();
}

if (typeof globalThis.DOMException === "undefined") {
  class DOMExceptionShim extends Error {
    constructor(msg, name) { super(msg); this.name = name ?? "DOMException"; }
  }
  globalThis.DOMException = DOMExceptionShim;
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

const { applyV10Migration, runStoreMigration } = await import(
  join(repoRoot, "apps/web/src/store/piece/migrationCallback.ts")
);

// ── Test harness ──────────────────────────────────────────────────

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) {
    console.log(`PASS: ${name}`);
    pass++;
  } else {
    console.error(`FAIL: ${name}`);
    fail++;
  }
}

// ── Case 1 — Well-formed v9 piece ────────────────────────────────

console.log("\n── Case 1: well-formed v9 piece ──");
const piece1 = {
  id: "p1",
  storyboard: {
    scenes: [
      { id: "s1", durationSec: 3 },
      { id: "s2", durationSec: 5 },
    ],
  },
};
const out1 = applyV10Migration({ p1: piece1 }).p1;
check("sfx stamped to empty array", Array.isArray(out1.sfx) && out1.sfx.length === 0);
check("scene[0].outTransition === null", out1.storyboard.scenes[0].outTransition === null);
check("scene[1].outTransition === null", out1.storyboard.scenes[1].outTransition === null);
check("scene[0].id preserved", out1.storyboard.scenes[0].id === "s1");
check("scene[1].durationSec preserved", out1.storyboard.scenes[1].durationSec === 5);
check("piece id preserved", out1.id === "p1");

// ── Case 2 — Malformed piece (missing storyboard) ─────────────────

console.log("\n── Case 2: malformed piece (no storyboard) ──");
const piece2 = { id: "p2" };
let threw2 = false;
let out2;
try {
  out2 = applyV10Migration({ p2: piece2 }).p2;
} catch (e) {
  threw2 = true;
}
check("no throw on missing storyboard", !threw2);
check("sfx stamped to [] on malformed piece (no storyboard)", Array.isArray(out2.sfx) && out2.sfx.length === 0);
check("storyboard absent — not fabricated by migration", out2.storyboard === undefined);
check("id preserved on malformed piece", out2.id === "p2");

console.log("\n── Case 2b: malformed piece (scenes is not an array) ──");
const piece2b = { id: "p2b", storyboard: { scenes: null } };
const out2b = applyV10Migration({ p2b: piece2b }).p2b;
check("no throw on null scenes", out2b != null);
check("sfx stamped to [] on malformed piece (null scenes)", Array.isArray(out2b.sfx) && out2b.sfx.length === 0);
check("storyboard.scenes left as null — not fabricated", out2b.storyboard != null && out2b.storyboard.scenes === null);
check("id preserved on null-scenes piece", out2b.id === "p2b");

console.log("\n── Case 2c: malformed piece with existing sfx — preserved (idempotency) ──");
const existingSfxOnMalformed = [{ id: "e1", sfxId: "chime-1", startSec: 2 }];
const piece2c = { id: "p2c", sfx: existingSfxOnMalformed }; // no storyboard
const out2c = applyV10Migration({ p2c: piece2c }).p2c;
check(
  "existing sfx preserved on malformed piece (not replaced with [])",
  Array.isArray(out2c.sfx) &&
    out2c.sfx.length === 1 &&
    out2c.sfx[0].sfxId === "chime-1",
);
check("storyboard still absent after idempotency check", out2c.storyboard === undefined);

// ── Case 3 — Idempotency ──────────────────────────────────────────

console.log("\n── Case 3: idempotency (existing sfx + outTransition preserved) ──");
const existingSfx = [{ id: "e1", sfxId: "whoosh", startSec: 1.5 }];
const existingTransition = { type: "fade", durationMs: 250 };
const piece3 = {
  id: "p3",
  sfx: existingSfx,
  storyboard: {
    scenes: [
      { id: "s1", outTransition: existingTransition },
      { id: "s2", durationSec: 4 },
    ],
  },
};
const out3 = applyV10Migration({ p3: piece3 }).p3;
check(
  "existing sfx not replaced with []",
  Array.isArray(out3.sfx) &&
    out3.sfx.length === 1 &&
    out3.sfx[0].sfxId === "whoosh",
);
check(
  "existing outTransition not clobbered with null",
  out3.storyboard.scenes[0].outTransition !== null &&
    out3.storyboard.scenes[0].outTransition.type === "fade" &&
    out3.storyboard.scenes[0].outTransition.durationMs === 250,
);
check(
  "scene without outTransition still gets null",
  out3.storyboard.scenes[1].outTransition === null,
);

// ── Case 4 — Version gate: fromVersion=10 is a no-op ─────────────

console.log("\n── Case 4: version gate (fromVersion=10 → no-op) ──");
const piece4 = {
  id: "p4",
  sfx: [{ id: "x1", sfxId: "click", startSec: 0 }],
  storyboard: {
    scenes: [
      { id: "s1", outTransition: { type: "dissolve", durationMs: 500 } },
    ],
  },
};
const migrated4 = runStoreMigration({ pieces: { p4: piece4 } }, 10);
const out4 = migrated4.pieces.p4;
check(
  "sfx preserved at fromVersion=10",
  Array.isArray(out4.sfx) &&
    out4.sfx.length === 1 &&
    out4.sfx[0].sfxId === "click",
);
check(
  "outTransition preserved at fromVersion=10",
  out4.storyboard.scenes[0].outTransition !== null &&
    out4.storyboard.scenes[0].outTransition.type === "dissolve",
);

// ── Summary ───────────────────────────────────────────────────────

console.log(`\n${pass + fail} assertions: ${pass} passed, ${fail} failed.`);
if (fail > 0) {
  console.error(`\n${fail} pieceMigrationV10 smoke test(s) FAILED.`);
  process.exit(1);
}
console.log("\nAll pieceMigrationV10 smoke tests passed.");
