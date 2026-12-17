// tests/sfxPreviewScheduling.smoke.mjs
//
// v0.38-phase-5 (req #33, part 1) — SFX preview scheduling + catalog
// integrity smoke.
//
// Pure logic test — no DOM, no browser, no React. Exercises the
// crossing rule (`computeFirings`) that the preview audio engine uses
// to fire SFX at their absolute reel-time anchors, plus the catalog
// module's shape and its file-on-disk contract.
//
// Run (tsx resolves the .ts sources dynamically — same pattern as
// vaultBackupRestore.smoke.mjs):
//   tsx tests/sfxPreviewScheduling.smoke.mjs
//
// `computeFirings` and the catalog helpers are imported directly so
// the test asserts against the REAL shipping code, not a re-impl.
// `sfxScheduler.ts`'s only non-type imports are `currentTimeStore.ts`
// (pure pub/sub) and `sfxCatalog.ts` (pure data); `new Audio()` is
// referenced only inside a function body, so importing the module
// touches no DOM.

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

const { computeFirings, createSfxScheduler } = await import(
  join(repoRoot, "apps/web/src/lib/sfxScheduler.ts")
);
const { SFX_CATALOG, sfxCatalogEntry, sfxPublicUrl } = await import(
  join(repoRoot, "apps/web/src/lib/sfxCatalog.ts")
);
const { currentTimeStore } = await import(
  join(repoRoot, "apps/web/src/steps/assemble/currentTimeStore.ts")
);

// ── Pass / fail helpers (match the codebase smoke style) ──────────
let pass = 0;
let fail = 0;
function assert(name, cond) {
  if (cond) {
    console.log(`PASS: ${name}`);
    pass++;
  } else {
    console.error(`FAIL: ${name}`);
    fail++;
  }
}
/** Compare a SoundEffectEvent[] to an expected id[] (order-independent). */
function firedIds(events) {
  return events.map((e) => e.id).sort();
}
function eqIds(events, expected) {
  return JSON.stringify(firedIds(events)) === JSON.stringify([...expected].sort());
}

// ── Fixtures ──────────────────────────────────────────────────────
const oneEvent = [{ id: "e1", sfxId: "whoosh-1", startSec: 5.0 }];
const multi = [
  { id: "a", sfxId: "click-1", startSec: 2.0 },
  { id: "b", sfxId: "whoosh-1", startSec: 5.0 },
  { id: "c", sfxId: "chime-1", startSec: 8.0 },
];

// ── Case 1 — Single event fires in window ─────────────────────────
assert(
  "C1 single event in (4.9, 5.1] fires",
  eqIds(computeFirings(oneEvent, 4.9, 5.1), ["e1"]),
);

// ── Case 2 — Event already past does not re-fire ──────────────────
assert(
  "C2 event at 5.0 not in (5.1, 5.5] → no fire",
  eqIds(computeFirings(oneEvent, 5.1, 5.5), []),
);

// ── Case 3 — Backward scrub re-arms the event ─────────────────────
// Model the scheduler's fired-Set un-fire step: after a backward jump
// to currentTime=3.0, any event with startSec > 3.0 is removed from
// `fired`, so the next forward crossing fires it again.
{
  const fired = new Set(["e1"]); // already fired on the way forward
  const backwardTo = 3.0;
  for (const e of oneEvent) {
    if (e.startSec > backwardTo) fired.delete(e.id);
  }
  assert("C3 backward scrub un-fires e1", !fired.has("e1"));
  assert(
    "C3 e1 re-fires on forward crossing (3.0 → 5.5)",
    eqIds(computeFirings(oneEvent, 3.0, 5.5), ["e1"]),
  );
}

// ── Case 4 — Forward crossing fires; pre-prevTime event does not ──
assert(
  "C4 event at 5.0 in (4.8, 5.5] fires",
  eqIds(computeFirings(oneEvent, 4.8, 5.5), ["e1"]),
);
assert(
  "C4 event entirely before prevTime never re-fires",
  eqIds(
    computeFirings([{ id: "x", sfxId: "click-1", startSec: 2.0 }], 4.8, 5.5),
    [],
  ),
);

// ── Case 5 — No events ────────────────────────────────────────────
assert("C5 empty list → []", eqIds(computeFirings([], 0, 10), []));

// ── Case 6 — Multiple events, only the crossing one fires ─────────
assert(
  "C6 only the 5.0s event fires in (4.5, 5.5]",
  eqIds(computeFirings(multi, 4.5, 5.5), ["b"]),
);

// ── Case 6b — Exact-boundary semantics (half-open window) ─────────
// startSec == currentTime fires (inclusive upper); startSec == prevTime
// does NOT (exclusive lower) — this is what prevents an event firing
// twice across two adjacent ticks.
assert(
  "C6b startSec == currentTime fires (upper inclusive)",
  eqIds(computeFirings(oneEvent, 4.9, 5.0), ["e1"]),
);
assert(
  "C6b startSec == prevTime does not fire (lower exclusive)",
  eqIds(computeFirings(oneEvent, 5.0, 5.2), []),
);

// ── Case 7 — Catalog integrity ────────────────────────────────────
assert("C7 catalog has ≥10 entries", SFX_CATALOG.length >= 10);
let catalogShapeOk = true;
for (const e of SFX_CATALOG) {
  if (
    typeof e.id !== "string" || e.id.length === 0 ||
    typeof e.label !== "string" || e.label.length === 0 ||
    typeof e.filename !== "string" || e.filename.length === 0 ||
    typeof e.durationMs !== "number" || !(e.durationMs > 0)
  ) {
    catalogShapeOk = false;
    console.error(`  bad entry: ${JSON.stringify(e)}`);
  }
}
assert("C7 every entry has id/label/filename strings + durationMs > 0", catalogShapeOk);
assert(
  "C7 sfxCatalogEntry('whoosh-1') resolves",
  sfxCatalogEntry("whoosh-1")?.filename === "whoosh-1.mp3",
);
assert(
  "C7 sfxCatalogEntry(unknown) returns undefined",
  sfxCatalogEntry("does-not-exist") === undefined,
);
assert(
  "C7 sfxPublicUrl prefixes /sfx/",
  sfxPublicUrl("whoosh-1.mp3").startsWith("/sfx/"),
);
assert(
  "C7 catalog ids are unique",
  new Set(SFX_CATALOG.map((e) => e.id)).size === SFX_CATALOG.length,
);
assert(
  "C7 all durations ≤ 3000ms (≤3s spec)",
  SFX_CATALOG.every((e) => e.durationMs <= 3000),
);

// ── Case 8 — Catalog ↔ on-disk file contract ──────────────────────
// Every catalog filename must exist under apps/web/public/sfx/, and
// the TS catalog must mirror catalog.json (the runtime manifest).
const sfxDir = join(repoRoot, "apps/web/public/sfx");
assert(
  "C8 every catalog file exists on disk",
  SFX_CATALOG.every((e) => existsSync(join(sfxDir, e.filename))),
);
{
  const json = JSON.parse(readFileSync(join(sfxDir, "catalog.json"), "utf8"));
  const jsonIds = json.map((e) => e.id).sort();
  const tsIds = SFX_CATALOG.map((e) => e.id).sort();
  assert(
    "C8 catalog.json ids match SFX_CATALOG ids",
    JSON.stringify(jsonIds) === JSON.stringify(tsIds),
  );
}

// ── Case 8b — Full deep-equal: id, label, filename, durationMs, order ────
{
  const json = JSON.parse(readFileSync(join(sfxDir, "catalog.json"), "utf8"));
  let deepOk = json.length === SFX_CATALOG.length;
  const mismatches = [];
  if (deepOk) {
    for (let i = 0; i < SFX_CATALOG.length; i++) {
      const ts = SFX_CATALOG[i];
      const jv = json[i];
      for (const field of ["id", "label", "filename", "durationMs"]) {
        if (ts[field] !== jv[field]) {
          deepOk = false;
          mismatches.push(
            `index ${i} (id="${ts.id}"): field "${field}" TS=${JSON.stringify(ts[field])} JSON=${JSON.stringify(jv[field])}`,
          );
        }
      }
    }
  } else {
    mismatches.push(
      `length mismatch: TS has ${SFX_CATALOG.length}, JSON has ${json.length}`,
    );
  }
  for (const m of mismatches) console.error("  MISMATCH:", m);
  assert(
    "C8b catalog.json fully matches SFX_CATALOG (id, label, filename, durationMs, in order)",
    deepOk,
  );
}

// ── Case 9 — Timing accuracy ≤33ms (rAF/currentTimeStore approach) ─
// Simulate a 30fps playhead (33ms frames) sweeping past an event and
// assert the event fires on the first frame at/after its startSec,
// within one frame (≤33ms) of the true anchor.
{
  const ev = [{ id: "t", sfxId: "pop-1", startSec: 5.0 }];
  const frameMs = 1000 / 30; // 33.33ms
  let prev = 4.0;
  let firedAt = null;
  for (let i = 1; i <= 60; i++) {
    const cur = 4.0 + (i * frameMs) / 1000;
    if (computeFirings(ev, prev, cur).length > 0) {
      firedAt = cur;
      break;
    }
    prev = cur;
  }
  assert("C9 event fires during the sweep", firedAt !== null);
  assert(
    "C9 fired within ≤33ms of startSec",
    firedAt !== null && firedAt - 5.0 <= frameMs / 1000 + 1e-9,
  );
}

// ── Case 10 — startSec=0 fires once from t=0; no double-fire ─────────
{
  const zeroEvent = [{ id: "z0", sfxId: "click-1", startSec: 0 }];
  assert(
    "C10 startSec=0 fires when prevTime=-Infinity (first-tick seed)",
    eqIds(computeFirings(zeroEvent, -Infinity, 0), ["z0"]),
  );
  assert(
    "C10 startSec=0 does NOT double-fire on next tick (prevTime=0, currentTime=0.016)",
    eqIds(computeFirings(zeroEvent, 0, 0.016), []),
  );
  assert(
    "C10 startSec=0 does NOT fire when prevTime=0 and currentTime=0 (no movement)",
    eqIds(computeFirings(zeroEvent, 0, 0), []),
  );
}

// ── Case 11 — sfxPublicUrl fallback path in Node env ─────────────────
// In Node/tsx env import.meta.env?.BASE_URL is undefined → defaults to "/" → root-absolute.
assert(
  "C11 sfxPublicUrl returns /sfx/ path when no BASE_URL defined (Node env)",
  sfxPublicUrl("whoosh-1.mp3") === "/sfx/whoosh-1.mp3",
);

// ── Cases 12/13 — stateful scheduler: mount-time pre-seeding ─────────
// These exercise createSfxScheduler directly (stateful) rather than the
// pure computeFirings helper. C12 verifies the retro-fire fix; C13
// verifies round-1 BUG-5 is preserved. Audio is stubbed so the one
// expected instantiation in C13 doesn't throw in Node.
globalThis.Audio = class {
  constructor(_url) {}
  play() { return Promise.resolve(); }
};

// ── Case 12 — no retro-fire on remount at t>0 with past events ───────
{
  currentTimeStore.set(8.0); // position playhead at 8s before mounting
  const pastEvents = [
    { id: "p1", sfxId: "click-1", startSec: 1.0 },
    { id: "p2", sfxId: "click-1", startSec: 3.0 },
    { id: "p3", sfxId: "click-1", startSec: 5.0 },
  ];
  let fireCount = 0;
  const unsub = createSfxScheduler({
    events: pastEvents,
    onFire: () => fireCount++,
  });
  currentTimeStore.set(8.1); // one tick forward — must not retro-fire
  unsub();
  assert(
    "C12 no retro-fire on remount at t=8 with events at 1/3/5",
    fireCount === 0,
  );
}

// ── Case 13 — round-1 BUG-5 preserved: t=0 event fires on remount at t=0
{
  currentTimeStore.set(0); // reset from C12 (8.1 → 0; |diff|=8.1 > 5ms)
  const zeroEvent = [{ id: "z0c13", sfxId: "click-1", startSec: 0 }];
  let fireCount = 0;
  const unsub = createSfxScheduler({
    events: zeroEvent,
    onFire: () => fireCount++,
  });
  currentTimeStore.set(0.016); // one rAF frame forward (≥5ms threshold)
  unsub();
  assert(
    "C13 startSec=0 still fires on first tick after remount at t=0 (BUG-5 preserved)",
    fireCount === 1,
  );
}

if (fail > 0) {
  console.error(`\n${fail} SFX preview-scheduling smoke test(s) failed.`);
  process.exit(1);
}
console.log(`\nAll ${pass} SFX preview-scheduling smoke tests passed.`);
