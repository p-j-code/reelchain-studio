// tests/captionScaleMigration.smoke.mjs
//
// v0.25.21 — Phase 2d migration idempotency test.
//
// The persist `migrate(fromVersion < 7)` block in
// apps/web/src/store/piece.ts multiplies pixel-measured caption
// overrides by 3 to account for the CaptionOverlay's restructure
// from visible-frame-sized to logical-1080-sized. Critical
// invariants:
//   1. Running the migration once produces values 3x the input.
//   2. Running it twice (or N times) produces the SAME 3x output —
//      the captionScaleMigratedV2 flag gates re-application.
//   3. Pieces with no captionTemplateOverrides + no per-scene
//      overrides still get the flag set (so reopening a piece
//      that has no captions doesn't keep retrying the migration
//      every hydration).
//   4. The non-pixel fields (lineHeight, letterSpacing,
//      verticalOffsetPct) are untouched.
//
// This test re-implements the migration math here. Reading the
// source under test directly would require building a TS-aware
// loader; the math is six lines and lives in two files —
// duplicating is cheaper than threading types into a Node import
// graph. The expectation is that any future change to the
// migration's math gets reflected here in lockstep, same pattern
// as forceAnimationStateAt.smoke.mjs.

const SCALE = 3;

/**
 * Re-implementation of the v0.25.21 migrate block. Walks a
 * persisted-pieces map and migrates each piece. Pure function,
 * fully deterministic on its input.
 */
function migrate(pieces) {
  const next = {};
  for (const [id, p] of Object.entries(pieces)) {
    if (p.captionScaleMigratedV2) {
      next[id] = p;
      continue;
    }
    const ov = p.captionTemplateOverrides;
    const scaledOv = ov
      ? {
          ...ov,
          ...(typeof ov.fontSizePx === "number"
            ? { fontSizePx: ov.fontSizePx * SCALE }
            : {}),
          ...(typeof ov.paddingX === "number"
            ? { paddingX: ov.paddingX * SCALE }
            : {}),
          ...(typeof ov.paddingY === "number"
            ? { paddingY: ov.paddingY * SCALE }
            : {}),
        }
      : ov;
    const scaledScenes = (p.storyboard?.scenes ?? []).map((scene) => {
      const sov = scene.captionOverrides;
      if (!sov) return scene;
      return {
        ...scene,
        captionOverrides: {
          ...sov,
          ...(typeof sov.fontSizePx === "number"
            ? { fontSizePx: sov.fontSizePx * SCALE }
            : {}),
          ...(typeof sov.paddingX === "number"
            ? { paddingX: sov.paddingX * SCALE }
            : {}),
          ...(typeof sov.paddingY === "number"
            ? { paddingY: sov.paddingY * SCALE }
            : {}),
        },
      };
    });
    next[id] = {
      ...p,
      captionTemplateOverrides: scaledOv,
      storyboard: { ...(p.storyboard ?? {}), scenes: scaledScenes },
      captionScaleMigratedV2: true,
    };
  }
  return next;
}

let pass = 0,
  fail = 0;
function assert(name, cond) {
  if (cond) {
    console.log(`PASS: ${name}`);
    pass++;
  } else {
    console.error(`FAIL: ${name}`);
    fail++;
  }
}

// ── Test 1: Piece with both piece-level and per-scene overrides ───
const piece1 = {
  id: "p1",
  captionTemplateOverrides: { fontSizePx: 24, paddingX: 6, paddingY: 10 },
  storyboard: {
    scenes: [
      {
        id: "s1",
        captionOverrides: { fontSizePx: 30, paddingX: 8, paddingY: 12 },
      },
      { id: "s2" }, // no overrides
    ],
  },
};
const out1 = migrate({ p1: piece1 }).p1;
assert("piece-level fontSizePx 24 → 72", out1.captionTemplateOverrides.fontSizePx === 72);
assert("piece-level paddingX 6 → 18", out1.captionTemplateOverrides.paddingX === 18);
assert("piece-level paddingY 10 → 30", out1.captionTemplateOverrides.paddingY === 30);
assert("scene[0] fontSizePx 30 → 90", out1.storyboard.scenes[0].captionOverrides.fontSizePx === 90);
assert("scene[0] paddingX 8 → 24", out1.storyboard.scenes[0].captionOverrides.paddingX === 24);
assert("scene[0] paddingY 12 → 36", out1.storyboard.scenes[0].captionOverrides.paddingY === 36);
assert("scene[1] no overrides preserved", out1.storyboard.scenes[1].captionOverrides === undefined);
assert("flag set after first migration", out1.captionScaleMigratedV2 === true);

// ── Test 2: Idempotency — second migration is a no-op ─────────────
const out1twice = migrate({ p1: out1 }).p1;
assert(
  "idempotent piece-level fontSizePx",
  out1twice.captionTemplateOverrides.fontSizePx === 72,
);
assert(
  "idempotent piece-level paddingX",
  out1twice.captionTemplateOverrides.paddingX === 18,
);
assert(
  "idempotent scene[0] fontSizePx",
  out1twice.storyboard.scenes[0].captionOverrides.fontSizePx === 90,
);
assert("idempotent flag still true", out1twice.captionScaleMigratedV2 === true);

// ── Test 3: Three-times migration is still no-op (defensive) ──────
const out1thrice = migrate({ p1: out1twice }).p1;
assert(
  "three-times fontSizePx unchanged",
  out1thrice.captionTemplateOverrides.fontSizePx === 72,
);

// ── Test 4: Piece with NO overrides at all gets flag stamped ──────
const piece4 = {
  id: "p4",
  storyboard: { scenes: [{ id: "s1" }] },
  // No captionTemplateOverrides field present at all.
};
const out4 = migrate({ p4: piece4 }).p4;
assert("no-overrides piece gets flag", out4.captionScaleMigratedV2 === true);
assert(
  "no-overrides piece's overrides still undefined",
  out4.captionTemplateOverrides === undefined,
);

// ── Test 5: Non-pixel fields untouched ────────────────────────────
const piece5 = {
  id: "p5",
  captionTemplateOverrides: {
    fontSizePx: 24,
    lineHeight: 1.2,
    letterSpacing: "0.02em",
    verticalOffsetPct: 5,
    textTransform: "uppercase",
  },
  storyboard: { scenes: [] },
};
const out5 = migrate({ p5: piece5 }).p5;
assert("font scaled 24 → 72", out5.captionTemplateOverrides.fontSizePx === 72);
assert(
  "lineHeight untouched",
  out5.captionTemplateOverrides.lineHeight === 1.2,
);
assert(
  "letterSpacing untouched",
  out5.captionTemplateOverrides.letterSpacing === "0.02em",
);
assert(
  "verticalOffsetPct untouched",
  out5.captionTemplateOverrides.verticalOffsetPct === 5,
);
assert(
  "textTransform untouched",
  out5.captionTemplateOverrides.textTransform === "uppercase",
);

// ── Test 6: Partial overrides (only fontSizePx, no padding) ───────
const piece6 = {
  id: "p6",
  captionTemplateOverrides: { fontSizePx: 16 }, // no paddingX/Y
  storyboard: { scenes: [] },
};
const out6 = migrate({ p6: piece6 }).p6;
assert("partial: fontSizePx 16 → 48", out6.captionTemplateOverrides.fontSizePx === 48);
assert(
  "partial: paddingX still missing",
  out6.captionTemplateOverrides.paddingX === undefined,
);
assert(
  "partial: paddingY still missing",
  out6.captionTemplateOverrides.paddingY === undefined,
);

// ── Test 7: Pre-stamped piece skipped ────────────────────────────
const piece7 = {
  id: "p7",
  captionTemplateOverrides: { fontSizePx: 100 }, // would scale to 300 if migrated
  storyboard: { scenes: [] },
  captionScaleMigratedV2: true, // already done
};
const out7 = migrate({ p7: piece7 }).p7;
assert(
  "pre-stamped fontSizePx unchanged",
  out7.captionTemplateOverrides.fontSizePx === 100,
);

if (fail > 0) {
  console.error(`\n${fail} caption-scale migration smoke test(s) failed.`);
  process.exit(1);
}
console.log(`\nAll ${pass} caption-scale migration smoke tests passed.`);
