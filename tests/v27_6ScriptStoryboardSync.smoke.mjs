// tests/v27_6ScriptStoryboardSync.smoke.mjs
//
// v0.27.6 — guards the script-storyboard staleness fixes.
//
// What v0.27.6 ships:
//
//   1. Schema additions (optional, backwards-compat):
//      - ContentPiece.script.lastEditedAt?: string
//      - ContentPiece.storyboard.seededFromScriptAt?: string
//
//   2. Store invariants:
//      - setScriptLines stamps script.lastEditedAt and clears
//        assembledReel (the v0.27.4-and-earlier omission that left
//        the cached HTML running on the prior script's lines).
//      - seedScenesFromScript replaces scenes AND stamps
//        seededFromScriptAt.
//      - dismissScriptStoryboardStaleness stamps seededFromScriptAt
//        without touching scenes.
//      - Every other storyboard mutation preserves seededFromScriptAt
//        via the `...p.storyboard` spread (regression risk: per-scene
//        edits that destructure storyboard would clobber the stamp).
//
//   3. UI:
//      - StoryboardStep banner appears when the staleness predicate
//        trips: both timestamps set AND lastEditedAt > seededAt AND
//        scenes.length > 0. Banner shows two actions: Regenerate
//        from script / Keep as-is.
//      - "Regenerate from script" button alongside "Re-pick
//        compositions" in the toolbar (always visible when scenes
//        exist).
//      - Auto-seed effect uses seedScenesFromScript so the staleness
//        check works correctly on the first visit pattern.
//
// What v0.27.6 does NOT ship (deliberate):
//   - No retroactive stamping of timestamps on legacy pieces. The
//     banner check requires both fields to be set; legacy pieces
//     never trip the banner. New pieces accumulate stamps from
//     v0.27.6 onward.
//
// Run with: node --experimental-strip-types tests/v27_6ScriptStoryboardSync.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) { passes += 1; console.log(`PASS: ${msg}`); }
function fail(msg) { failures += 1; console.error(`FAIL: ${msg}`); }

const typesPath = join(repoRoot, "packages/shared/src/types.ts");
const typesSrc = readFileSync(typesPath, "utf8");
const storePath = join(repoRoot, "apps/web/src/store/piece.ts");
const storeSrc = readFileSync(storePath, "utf8");
const sbPath = join(repoRoot, "apps/web/src/steps/StoryboardStep.tsx");
const sbSrc = readFileSync(sbPath, "utf8");

// ════════════════════════════════════════════════════════════════
// Schema additions
// ════════════════════════════════════════════════════════════════

console.log("\n── Schema additions ──────────────────────────────────────");

if (
  !/interface ScriptState\s*\{[\s\S]*?lastEditedAt\?:\s*string/.test(typesSrc)
) {
  fail("ScriptState missing lastEditedAt?: string");
} else {
  pass("ScriptState carries lastEditedAt?: string (optional, back-compat)");
}

if (
  !/interface StoryboardState\s*\{[\s\S]*?seededFromScriptAt\?:\s*string/.test(
    typesSrc,
  )
) {
  fail("StoryboardState missing seededFromScriptAt?: string");
} else {
  pass("StoryboardState carries seededFromScriptAt?: string (optional)");
}

// ════════════════════════════════════════════════════════════════
// Store invariants
// ════════════════════════════════════════════════════════════════

console.log("\n── Store invariants ──────────────────────────────────────");

// (S.1) setScriptLines stamps lastEditedAt.
const setScriptLinesBlock = (() => {
  const idx = storeSrc.indexOf("setScriptLines: (lines)");
  if (idx < 0) return "";
  return storeSrc.slice(idx, idx + 1500);
})();
if (!setScriptLinesBlock) {
  fail("setScriptLines block not found in store");
} else {
  if (
    /lastEditedAt\s*=\s*new Date\(\)\.toISOString\(\)/.test(setScriptLinesBlock) &&
    /script:\s*\{\s*lines,\s*totalDurationSec,\s*lastEditedAt\s*\}/.test(
      setScriptLinesBlock,
    )
  ) {
    pass("setScriptLines stamps script.lastEditedAt = now() on every call");
  } else {
    fail(
      "setScriptLines doesn't stamp lastEditedAt — staleness check will never fire on script edits",
    );
  }
  // (S.2) Also clears assembledReel.
  if (/assembledReel:\s*undefined/.test(setScriptLinesBlock)) {
    pass(
      "setScriptLines clears assembledReel (v0.27.4 silent-stale-cache bug fixed)",
    );
  } else {
    fail(
      "setScriptLines doesn't clear assembledReel — re-drafted script silently exports old HTML",
    );
  }
}

// (S.3) seedScenesFromScript exists, stamps seededFromScriptAt,
// invalidates assembledReel.
const seedBlock = (() => {
  const idx = storeSrc.indexOf("seedScenesFromScript: (scenes)");
  if (idx < 0) return "";
  return storeSrc.slice(idx, idx + 1200);
})();
if (!seedBlock) {
  fail("seedScenesFromScript action not declared in store body");
} else {
  pass("seedScenesFromScript action declared");
  if (/seededFromScriptAt:\s*seedTimestamp/.test(seedBlock)) {
    pass("seedScenesFromScript stamps storyboard.seededFromScriptAt");
  } else {
    fail("seedScenesFromScript doesn't stamp seededFromScriptAt");
  }
  if (/assembledReel:\s*undefined/.test(seedBlock)) {
    pass("seedScenesFromScript invalidates assembledReel");
  } else {
    fail("seedScenesFromScript doesn't invalidate assembledReel");
  }
  // Falls back to now() when script.lastEditedAt is unset (legacy
  // piece edge case).
  if (/p\.script\.lastEditedAt\s*\?\?\s*new Date\(\)\.toISOString\(\)/.test(seedBlock)) {
    pass(
      "seedScenesFromScript falls back to now() when script.lastEditedAt is unset (legacy pieces)",
    );
  } else {
    fail(
      "seedScenesFromScript doesn't fall back to now() — legacy piece path will leave seededAt undefined",
    );
  }
}

// (S.4) dismissScriptStoryboardStaleness exists, stamps without
// touching scenes, does NOT invalidate assembledReel.
const dismissBlock = (() => {
  // Implementation-only match: the type declaration is
  // `: () => void;`, the impl form is `: () =>\n          set(`.
  // The `set(` is what disambiguates.
  const m = storeSrc.match(
    /dismissScriptStoryboardStaleness:\s*\(\)\s*=>\s*\n\s*set\(/,
  );
  if (!m || typeof m.index !== "number") return "";
  return storeSrc.slice(m.index, m.index + 800);
})();
if (!dismissBlock) {
  fail("dismissScriptStoryboardStaleness action not declared");
} else {
  pass("dismissScriptStoryboardStaleness action declared");
  if (/seededFromScriptAt:/.test(dismissBlock)) {
    pass("dismissScriptStoryboardStaleness stamps seededFromScriptAt");
  } else {
    fail("dismissScriptStoryboardStaleness doesn't stamp seededFromScriptAt");
  }
  // Must NOT touch scenes — this is the "preserve" path.
  if (/scenes:/.test(dismissBlock)) {
    fail(
      "dismissScriptStoryboardStaleness touches scenes — should preserve them as-is",
    );
  } else {
    pass("dismissScriptStoryboardStaleness leaves scenes untouched");
  }
  // Must NOT invalidate assembledReel — user is asserting the
  // change is inconsequential.
  if (/assembledReel:\s*undefined/.test(dismissBlock)) {
    fail(
      "dismissScriptStoryboardStaleness invalidates assembledReel — should preserve cached HTML",
    );
  } else {
    pass("dismissScriptStoryboardStaleness preserves assembledReel cache");
  }
}

// (S.5) Every storyboard: { ... } mutation preserves seededFromScriptAt
// via spread. The empty-storyboard initialization at piece-factory
// time is the only legitimate exception.
const sbMutations = [...storeSrc.matchAll(/storyboard:\s*\{([^}]{1,300})\}/g)];
let goodSpreads = 0;
let needsSpread = 0;
for (const m of sbMutations) {
  const body = m[1];
  // Empty initialization for fresh pieces is OK.
  if (/^\s*scenes:\s*\[\]\s*,?\s*$/.test(body)) {
    goodSpreads++;
    continue;
  }
  if (/\.\.\.p\.storyboard/.test(body)) {
    goodSpreads++;
  } else {
    needsSpread++;
  }
}
if (needsSpread > 0) {
  fail(
    `${needsSpread} storyboard:{ } block(s) in store don't spread ...p.storyboard — would clobber seededFromScriptAt`,
  );
} else {
  pass(
    `all ${goodSpreads} storyboard:{ } mutations either spread ...p.storyboard or are fresh-piece initializations`,
  );
}

// ════════════════════════════════════════════════════════════════
// StoryboardStep UI
// ════════════════════════════════════════════════════════════════

console.log("\n── StoryboardStep UI ─────────────────────────────────────");

// (UI.1) Component reads the new store actions.
if (!sbSrc.includes("seedScenesFromScript")) {
  fail("StoryboardStep doesn't read the seedScenesFromScript action");
} else {
  pass("StoryboardStep wires seedScenesFromScript from store");
}
if (!sbSrc.includes("dismissScriptStoryboardStaleness")) {
  fail("StoryboardStep doesn't read dismissScriptStoryboardStaleness");
} else {
  pass("StoryboardStep wires dismissScriptStoryboardStaleness from store");
}

// (UI.2) Staleness predicate exists.
const stalenessPredicate = sbSrc.match(
  /scriptStoryboardStale\s*=[\s\S]{0,500}?;/,
);
if (!stalenessPredicate) {
  fail("scriptStoryboardStale predicate not declared");
} else {
  const p = stalenessPredicate[0];
  pass("scriptStoryboardStale predicate declared");
  // Must check both timestamps are set.
  if (
    /piece\.script\.lastEditedAt/.test(p) &&
    /piece\.storyboard\.seededFromScriptAt/.test(p)
  ) {
    pass("staleness predicate gates on both timestamps being set");
  } else {
    fail("staleness predicate doesn't require both timestamps");
  }
  // Must compare lastEditedAt > seededFromScriptAt.
  if (
    /lastEditedAt\s*>\s*piece\.storyboard\.seededFromScriptAt/.test(p)
  ) {
    pass("staleness predicate compares lastEditedAt > seededFromScriptAt");
  } else {
    fail("staleness predicate doesn't compare timestamps with > correctly");
  }
  // Must require at least 1 scene (the empty-scenes case is the
  // auto-seed-on-first-visit path and shouldn't show a banner).
  if (/storyboard\.scenes\.length\s*>\s*0/.test(p)) {
    pass("staleness predicate requires scenes.length > 0 (no banner before first seed)");
  } else {
    fail("staleness predicate fires for empty-scenes case (should auto-seed instead of banner)");
  }
}

// (UI.3) Banner JSX uses the predicate.
if (
  !sbSrc.match(/\{scriptStoryboardStale\s*\?[\s\S]{0,3000}?Regenerate from script/)
) {
  fail("Banner JSX doesn't conditionally render on scriptStoryboardStale");
} else {
  pass("Banner JSX conditionally renders the regenerate prompt");
}
if (!sbSrc.includes("Keep as-is")) {
  fail("Banner missing the 'Keep as-is' dismiss button");
} else {
  pass("Banner provides 'Keep as-is' dismiss action");
}

// (UI.4) regenerateFromScript helper exists, calls confirm() and
// invokes seedScenesFromScript.
const regenBlock = (() => {
  const idx = sbSrc.indexOf("function regenerateFromScript");
  if (idx < 0) return "";
  return sbSrc.slice(idx, idx + 2000);
})();
if (!regenBlock) {
  fail("regenerateFromScript helper not declared");
} else {
  pass("regenerateFromScript helper declared in StoryboardStep");
  if (/confirm\(/.test(regenBlock)) {
    pass("regenerateFromScript confirms before discarding (avoids accidental loss)");
  } else {
    fail("regenerateFromScript doesn't confirm — destructive without warning");
  }
  if (/seedScenesFromScript\(deriveScenesFromScript\(\)\)/.test(regenBlock)) {
    pass("regenerateFromScript calls seedScenesFromScript with derived scenes");
  } else {
    fail("regenerateFromScript doesn't wire to seedScenesFromScript");
  }
}

// (UI.5) Auto-seed effect uses seedScenesFromScript (not the old
// setScenes path) so the timestamp gets stamped on first visit.
const autoSeedBlock = (() => {
  // Look for the useEffect that mentions scenes.length === 0
  const m = sbSrc.match(/useEffect\(\(\) => \{[\s\S]{0,1500}?scenes\.length === 0[\s\S]{0,1500}?\}, \[\]/);
  return m ? m[0] : "";
})();
if (!autoSeedBlock) {
  fail("Auto-seed effect not found");
} else {
  if (/seedScenesFromScript\(/.test(autoSeedBlock)) {
    pass("Auto-seed effect uses seedScenesFromScript (stamps seededFromScriptAt on first visit)");
  } else {
    fail(
      "Auto-seed effect still calls setScenes — first-visit pieces won't get seededFromScriptAt stamped",
    );
  }
}

// (UI.6) Toolbar regenerate button alongside re-pick compositions.
if (!/onClick=\{regenerateFromScript\}/.test(sbSrc)) {
  fail("Toolbar regenerate-from-script button not wired");
} else {
  pass("Toolbar 'regenerate from script' button wired to regenerateFromScript");
}

// ════════════════════════════════════════════════════════════════
// Behavioural simulation — staleness predicate
// ════════════════════════════════════════════════════════════════

console.log("\n── Predicate behaviour ────────────────────────────────────");

// Re-implement the predicate locally and lock its truth table.
function isStale(piece) {
  return (
    !!piece.script.lastEditedAt &&
    !!piece.storyboard.seededFromScriptAt &&
    piece.script.lastEditedAt > piece.storyboard.seededFromScriptAt &&
    piece.storyboard.scenes.length > 0
  );
}

// Case 1: legacy piece (no timestamps) → not stale.
const legacy = {
  script: { lines: [{ id: "1", voice: "v", visual: "v", durationSec: 1 }] },
  storyboard: { scenes: [{ id: "s1" }] },
};
if (isStale(legacy)) {
  fail("Legacy piece (no timestamps) reports stale — would show banner spuriously");
} else {
  pass("Legacy piece (no timestamps) reports NOT stale");
}

// Case 2: fresh seed (both stamps equal) → not stale.
const fresh = {
  script: { lines: [], lastEditedAt: "2026-05-05T10:00:00Z" },
  storyboard: { scenes: [{ id: "s1" }], seededFromScriptAt: "2026-05-05T10:00:00Z" },
};
if (isStale(fresh)) {
  fail("Fresh-seed piece (timestamps equal) reports stale");
} else {
  pass("Fresh-seed piece (timestamps equal) reports NOT stale");
}

// Case 3: script edited after seed → stale.
const edited = {
  script: { lines: [], lastEditedAt: "2026-05-05T11:00:00Z" },
  storyboard: { scenes: [{ id: "s1" }], seededFromScriptAt: "2026-05-05T10:00:00Z" },
};
if (!isStale(edited)) {
  fail("Script edited after seed should report stale, didn't");
} else {
  pass("Script edited after seed → stale (banner appears)");
}

// Case 4: script edited but scenes empty → not stale (auto-seed instead).
const editedEmpty = {
  script: { lines: [], lastEditedAt: "2026-05-05T11:00:00Z" },
  storyboard: { scenes: [], seededFromScriptAt: "2026-05-05T10:00:00Z" },
};
if (isStale(editedEmpty)) {
  fail(
    "Script edited but scenes empty → should not show banner (auto-seed will fire)",
  );
} else {
  pass("Empty scenes → no banner (auto-seed handles this case)");
}

// Case 5: only one timestamp set → not stale.
const onlyScript = {
  script: { lines: [], lastEditedAt: "2026-05-05T11:00:00Z" },
  storyboard: { scenes: [{ id: "s1" }] },
};
if (isStale(onlyScript)) {
  fail("Only script.lastEditedAt set → should not be stale");
} else {
  pass("Only script.lastEditedAt set → NOT stale (legacy storyboard, no false positive)");
}

const onlyStoryboard = {
  script: { lines: [] },
  storyboard: { scenes: [{ id: "s1" }], seededFromScriptAt: "2026-05-05T10:00:00Z" },
};
if (isStale(onlyStoryboard)) {
  fail("Only seededFromScriptAt set → should not be stale");
} else {
  pass("Only seededFromScriptAt set → NOT stale");
}

// Case 6: dismiss path — user hits Keep as-is, lastEditedAt is
// equal to seededFromScriptAt now → not stale until next edit.
const dismissed = {
  script: { lines: [], lastEditedAt: "2026-05-05T11:00:00Z" },
  storyboard: { scenes: [{ id: "s1" }], seededFromScriptAt: "2026-05-05T11:00:00Z" },
};
if (isStale(dismissed)) {
  fail("Post-dismiss state should not be stale until next script edit");
} else {
  pass("Post-dismiss state (timestamps equal) → not stale (banner cleared)");
}

// Case 7: subsequent script edit after dismiss re-trips banner.
const dismissedThenEdited = {
  script: { lines: [], lastEditedAt: "2026-05-05T12:00:00Z" },
  storyboard: { scenes: [{ id: "s1" }], seededFromScriptAt: "2026-05-05T11:00:00Z" },
};
if (!isStale(dismissedThenEdited)) {
  fail("Edit-after-dismiss should re-trip the banner");
} else {
  pass("Edit-after-dismiss re-trips the banner");
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
if (failures === 0) {
  console.log(`All ${passes} v0.27.6 script-storyboard sync smoke tests passed.`);
  process.exit(0);
} else {
  console.error(`${failures} of ${passes + failures} test(s) failed.`);
  process.exit(1);
}
