// tests/v29_0lModalChromeAndAvailability.smoke.mjs
//
// v0.29.0l — Modal sticky chrome + format-availability indicator.
//
// Two focused bug-fix tasks on top of v0.29.0k's manage-cards modal:
//   (1) Modal panel restructured as flex column with flex-shrink-0
//       chrome and flex-1 overflow-y-auto body so header/footer
//       stay pinned while the card list scrolls.
//   (2) Per-card availability chip via `cardAvailabilityNote` —
//       cards not format-correct for the current piece render
//       faded with a short label ("v29 only" / "v28+ only" /
//       "v27+ only" / "v26 legacy").
//
// Sections:
//   1. Modal source: outer panel uses flex flex-col           (1)
//   2. Modal source: header div has flex-shrink-0             (1)
//   3. Modal source: body has flex-1 overflow-y-auto          (1)
//   4. Modal source: footer div has flex-shrink-0             (1)
//   5. Modal Props interface declares formatVersion           (1)
//   6. SceneCard passes formatVersion={formatVersion}         (1)
//   7. cardAvailabilityNote exported from shared              (1)
//   8. cardAvailabilityNote("" for in-picker card)            (4)
//   9. cardAvailabilityNote("v29 only" for cookbook on v28)   (1)
//  10. cardAvailabilityNote("v28+ only" for anchored on v27)  (2)
//  11. cardAvailabilityNote("v27+ only" for v27 card on v26)  (3)
//  12. cardAvailabilityNote("v26 legacy" for legacy on v27+)  (3)
//  13. Modal renders cardAvailabilityNote                     (1)
//  14. RENDERER_VERSION still 8                               (1)
//  15. Bonus: package.json version === 0.29.0-l               (1)
//
// Total: ~23 assertions.
//
// Run with: tsx tests/v29_0lModalChromeAndAvailability.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) {
  passes += 1;
  console.log(`  ✓ ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`  ✗ ${msg}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}

// ════════════════════════════════════════════════════════════════
// Module + source reads
// ════════════════════════════════════════════════════════════════

const sharedModule = await import("../packages/shared/src/index.ts");
const { CSS_ANIMATION_OPTIONS, cardAvailabilityNote } = sharedModule;

const modalSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/CardVisibilityModal.tsx"),
  "utf8",
);
const sceneCardSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);
const sharedIndexSource = readFileSync(
  join(repoRoot, "packages/shared/src/index.ts"),
  "utf8",
);
const rootPackageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// Convenience: option lookup by id.
function optById(id) {
  const opt = CSS_ANIMATION_OPTIONS.find((o) => o.id === id);
  if (!opt) throw new Error(`No CSS_ANIMATION_OPTIONS entry for ${id}`);
  return opt;
}

// ════════════════════════════════════════════════════════════════
// Section 1–4 — Sticky modal chrome source-shape
// ════════════════════════════════════════════════════════════════

console.log("\n── Sections 1-4: sticky modal chrome layout classes ────────");

// 1. Outer panel uses flex flex-col (the new structural anchor).
assertContains(
  "Modal: outer panel uses 'flex flex-col'",
  modalSource,
  "flex flex-col",
);

// 2. Header div carries flex-shrink-0.
assertContains(
  "Modal: header div has 'flex-shrink-0' + 'border-b'",
  modalSource,
  "flex-shrink-0 px-6 pt-6 pb-4 border-b",
);

// 3. Scrollable body has flex-1 overflow-y-auto.
assertContains(
  "Modal: scrollable body has 'flex-1 overflow-y-auto'",
  modalSource,
  "flex-1 overflow-y-auto px-6 py-4",
);

// 4. Footer div carries flex-shrink-0 + border-t.
assertContains(
  "Modal: footer div has 'flex-shrink-0' + 'border-t'",
  modalSource,
  "flex-shrink-0 px-6 py-4 border-t",
);

// ════════════════════════════════════════════════════════════════
// Section 5 — Modal Props declares formatVersion
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 5: modal Props declares formatVersion ───────────");

assertContains(
  "Modal: Props interface declares formatVersion union",
  modalSource,
  'formatVersion: "v26" | "v27" | "v28" | "v29";',
);

// ════════════════════════════════════════════════════════════════
// Section 6 — SceneCard passes formatVersion to modal
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 6: SceneCard threads formatVersion into modal ────");

assertContains(
  "SceneCard.tsx: <CardVisibilityModal formatVersion={formatVersion}",
  sceneCardSource,
  "formatVersion={formatVersion}",
);

// ════════════════════════════════════════════════════════════════
// Section 7 — cardAvailabilityNote exported from shared
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 7: cardAvailabilityNote exported from shared ─────");

assertContains(
  "shared/index.ts: exports cardAvailabilityNote",
  sharedIndexSource,
  "cardAvailabilityNote,",
);

// ════════════════════════════════════════════════════════════════
// Section 8 — Format-correct cards return ""
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 8: format-correct cards return '' ───────────────");

// data-reveal on v27/v28/v29 — no formatVersions, minFormatVersion v27
assertEq(
  "data-reveal on v27 → ''",
  cardAvailabilityNote(optById("data-reveal"), "v27"),
  "",
);
// anchored on v28 (formatVersions includes v28)
assertEq(
  "anchored_statbadge on v28 → ''",
  cardAvailabilityNote(optById("anchored_statbadge"), "v28"),
  "",
);
// cookbook on v29 (formatVersions: ["v29"])
assertEq(
  "bigstat-takeover on v29 → ''",
  cardAvailabilityNote(optById("bigstat-takeover"), "v29"),
  "",
);
// legacy on v26 (no formatVersions, no minFormatVersion v27)
assertEq(
  "numbered-list on v26 → ''",
  cardAvailabilityNote(optById("numbered-list"), "v26"),
  "",
);

// ════════════════════════════════════════════════════════════════
// Section 9 — "v29 only" for cookbook on v28
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 9: cookbook on v28 → 'v29 only' ─────────────────");

assertEq(
  "bigstat-takeover on v28 → 'v29 only'",
  cardAvailabilityNote(optById("bigstat-takeover"), "v28"),
  "v29 only",
);

// ════════════════════════════════════════════════════════════════
// Section 10 — "v28+ only" for anchored on v26/v27
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 10: anchored on v26/v27 → 'v28+ only' ───────────");

// formatVersions: ["v28", "v29"] → length 2 → "{first}+ only"
assertEq(
  "anchored_statbadge on v27 → 'v28+ only'",
  cardAvailabilityNote(optById("anchored_statbadge"), "v27"),
  "v28+ only",
);
assertEq(
  "anchored_sticker on v26 → 'v28+ only'",
  cardAvailabilityNote(optById("anchored_sticker"), "v26"),
  "v28+ only",
);

// ════════════════════════════════════════════════════════════════
// Section 11 — "v27+ only" for minFormatVersion v27 cards on v26
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 11: data-reveal/enumeration/pull-quote on v26 ────");

// These three cards have minFormatVersion: "v27" but no
// formatVersions list — they fall into the v26 branch of
// formatGatePass.
assertEq(
  "data-reveal on v26 → 'v27+ only'",
  cardAvailabilityNote(optById("data-reveal"), "v26"),
  "v27+ only",
);
assertEq(
  "enumeration on v26 → 'v27+ only'",
  cardAvailabilityNote(optById("enumeration"), "v26"),
  "v27+ only",
);
assertEq(
  "pull-quote on v26 → 'v27+ only'",
  cardAvailabilityNote(optById("pull-quote"), "v26"),
  "v27+ only",
);

// ════════════════════════════════════════════════════════════════
// Section 12 — "v26 legacy" for deprecated cards on v27+
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 12: legacy cards on v27/v28/v29 → 'v26 legacy' ──");

// numbered-list, bill-card, caption-card-bg, letterbox-text-bg are
// deprecated. On v27+ they hit the deprecated branch.
assertEq(
  "numbered-list on v27 → 'v26 legacy'",
  cardAvailabilityNote(optById("numbered-list"), "v27"),
  "v26 legacy",
);
assertEq(
  "bill-card on v28 → 'v26 legacy'",
  cardAvailabilityNote(optById("bill-card"), "v28"),
  "v26 legacy",
);
assertEq(
  "letterbox-text-bg on v29 → 'v26 legacy'",
  cardAvailabilityNote(optById("letterbox-text-bg"), "v29"),
  "v26 legacy",
);

// ════════════════════════════════════════════════════════════════
// Section 13 — Modal source renders the chip via cardAvailabilityNote
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 13: modal source uses cardAvailabilityNote ──────");

assertContains(
  "Modal: imports cardAvailabilityNote from shared",
  modalSource,
  "cardAvailabilityNote",
);
assertContains(
  "Modal: applies opacity-60 fade to unavailable rows",
  modalSource,
  "opacity-60",
);

// ════════════════════════════════════════════════════════════════
// Section 14 — RENDERER_VERSION still 8 (no renderer change)
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 14: RENDERER_VERSION === 8 ──────────────────────");

const rendererModule = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);
assertEq("RENDERER_VERSION === 8", rendererModule.RENDERER_VERSION, 8);

// ════════════════════════════════════════════════════════════════
// Bonus — package.json version starts with 0.29.0
// (v0.29.0m widening: the original pin was strict "0.29.0-l".
// Future phases — v0.29.0m, n, o, … — keep extending the v0.29.0
// family, so the assertion is loosened to a startsWith check
// matching the v0.29.0a precedent. The contract this smoke
// actually cares about is "we're running against a v0.29.0 phase
// where the modal sticky chrome + availability chip changes
// landed", not the specific phase suffix.)
// ════════════════════════════════════════════════════════════════

console.log(
  "\n── Bonus: package.json version starts with 0.29.0 ──────────",
);

const ver = rootPackageJson.version;
// v0.31.0a — widened from `startsWith("0.29.0")` to accept later
// 0.X.Y phases. The l-phase invariant ("modal chrome + availability
// chip landed") is true for any version >= 0.29.0-l.
const VER_OK = /^0\.(29\.0-[l-z]|29\.\d+|[3-9]\d?\.\d+(?:-[a-z]+)?)$/;
if (typeof ver === "string" && VER_OK.test(ver)) {
  pass(`package.json: version is ${ver} (≥ 0.29.0-l)`);
} else {
  fail(
    `package.json: expected version >= 0.29.0-l, got ${JSON.stringify(ver)}`,
  );
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n──────────────────────────────────────────────────────────────\n${passes} passed, ${failures} failed\n`,
);
if (failures > 0) process.exit(1);
