// tests/v29_0oEditInPreview.smoke.mjs
//
// v0.29.0o — Edit-in-preview redesign.
//
// Replaces the v0.29.0m → v0.29.0n outer 2-column architecture
// (separate Preview Card + separate sticky Edit Card) with a
// single Preview & export Card whose body is restructured into
// two zones:
//
//   Top zone — iframe-row grid `xl:grid-cols-[auto_1fr]`:
//     • Left: ReelPreview iframe (auto width, ~360px)
//     • Right: SceneCard editor when `selectedScene`,
//       dashed-border placeholder hint when not
//
//   Bottom zone — full-width export controls section
//   (`mt-6 pt-6 border-t-2 border-ink/10 space-y-4 max-w-3xl`):
//     • Master-not-uploaded warning (when applicable)
//     • Download MP4 / Download WebM buttons (or progress bar)
//     • Export error (when applicable)
//     • Pixel-perfect explainer
//     • FAQ disclosure
//
// The user-facing benefit: edit + preview are LITERALLY adjacent
// (the original v0.29.0m intent), but without subdividing
// already-narrow content space at the page level. The iframe is a
// natural ~360px anchor inside the Preview Card body, leaving
// whatever Card-body width remains for the SceneCard editor —
// which is much wider than the v0.29.0n outer-grid 480px cap
// yielded.
//
// Sections:
//    1. AssembleStep imports SceneCard                              (1)
//    2. Inner iframe-row grid uses xl:grid-cols-[auto_1fr]          (1)
//    3. Right pane ternary: selectedScene ? <SceneCard> : <hint>    (1)
//    4. Placeholder hint uses dashed border + 'Edit scene in place'
//       headline + clear instructional copy                          (3)
//    5. Export controls live in a full-width section AFTER the
//       iframe-row grid (mt-6 pt-6 border-t-2 wrapper, max-w-3xl)   (2)
//    6. Export controls section contains Download MP4/WebM buttons,
//       pixel-perfect explainer, MP4-vs-WebM FAQ disclosure         (3)
//    7. SceneCard prop wiring (onPatchComposition / assetUpload)
//       preserved at the new mount point                            (2)
//    8. NO outer 2-col grid wrapper at AssembleStep top level
//       (regression guard — should never reappear)                  (2)
//    9. NO separate `<Card eyebrow="Edit scene in place">` Card
//       (regression guard — SceneCard mounts inside Preview Card)   (1)
//   10. NO sticky right-column wrapper at AssembleStep top level
//       (regression guard — `xl:sticky xl:top-24` was the
//       v0.29.0n shape)                                             (1)
//   11. RENDERER_VERSION still 8                                    (1)
//   12. package.json version starts with 0.29.0                     (1)
//
// Run with: tsx tests/v29_0oEditInPreview.smoke.mjs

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
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}
function assertMatch(name, str, regex) {
  if (typeof str === "string" && regex.test(str)) pass(name);
  else fail(`${name}: expected to match ${regex}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}

// ════════════════════════════════════════════════════════════════
// Module + source reads
// ════════════════════════════════════════════════════════════════

const assembleSource = readFileSync(
  join(repoRoot, "apps/web/src/steps/assemble/PreviewSection.tsx"),
  "utf8",
);
const rootPackageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// ════════════════════════════════════════════════════════════════
// Section 1 — AssembleStep imports SceneCard
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 1: AssembleStep imports SceneCard ───────────────");

// SceneCard was already imported in v0.28.0r when the inline
// editor was introduced. Re-asserting here because v0.29.0o
// depends on this import being live (without it, the new mount
// point would be a no-op/render error).
assertMatch(
  "AssembleStep: imports SceneCard from shared UI components",
  assembleSource,
  /import\s*\{\s*SceneCard[^}]*\}\s*from\s*["']\.\.\/components\/ui\/SceneCard/,
);

// ════════════════════════════════════════════════════════════════
// Section 2 — Inner iframe-row grid uses xl:grid-cols-[auto_1fr]
// ════════════════════════════════════════════════════════════════

console.log(
  "\n── Section 2: inner grid uses xl:grid-cols-[auto_1fr] ───────",
);

assertContains(
  "AssembleStep: inner grid template is xl:grid-cols-[auto_1fr]",
  assembleSource,
  "xl:grid-cols-[auto_1fr]",
);

// ════════════════════════════════════════════════════════════════
// Section 3 — Right pane ternary: SceneCard or hint
// ════════════════════════════════════════════════════════════════

console.log(
  "\n── Section 3: right pane ternary SceneCard | hint ──────────",
);

// The right pane wraps a `selectedScene ? <SceneCard ... /> :
// <hint />` ternary. We anchor on the SceneCard branch (regex)
// because the hint markup is verbose; Section 4 verifies the
// hint shape separately.
assertMatch(
  "AssembleStep: `selectedScene ? <SceneCard` ternary in right pane",
  assembleSource,
  /selectedScene\s*\?\s*\(\s*<SceneCard/,
);

// ════════════════════════════════════════════════════════════════
// Section 4 — Placeholder hint shape (no scene selected)
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 4: placeholder hint when no scene selected ──────");

// Dashed border distinguishes the placeholder visually from any
// real Card or live editor — it reads as "intentionally empty".
assertContains(
  "AssembleStep: placeholder uses border-2 border-dashed",
  assembleSource,
  "border-2 border-dashed border-ink/15",
);
// The placeholder copy uses a clear headline and instructional
// follow-up so users know what to click.
assertContains(
  "AssembleStep: placeholder headline 'Edit scene in place'",
  assembleSource,
  "Edit scene in place",
);
assertContains(
  "AssembleStep: placeholder instructions ('Click a scene chip')",
  assembleSource,
  "Click a scene chip above to edit",
);

// ════════════════════════════════════════════════════════════════
// Section 5 — Export controls section (full-width, below grid)
// ════════════════════════════════════════════════════════════════

console.log(
  "\n── Section 5: export controls in full-width section below ───",
);

// The lifted-out export section has a top divider (`pt-6 border-t`)
// and a max-w-3xl cap so the explainer paragraph stays readable
// at wide Card widths.
assertContains(
  "AssembleStep: export section uses 'mt-6 pt-6 border-t-2'",
  assembleSource,
  "mt-6 pt-6 border-t-2 border-ink/10 space-y-4 max-w-3xl",
);
// max-w-3xl is part of the wrapper class — already covered above
// — but pin it as a distinct visible-readability assertion since
// changing it would silently regress prose comfort.
assertContains(
  "AssembleStep: export section has max-w-3xl readability cap",
  assembleSource,
  "max-w-3xl",
);

// ════════════════════════════════════════════════════════════════
// Section 6 — Export section content (downloads, explainer, FAQ)
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 6: export section retains buttons + copy ────────");

assertContains(
  "AssembleStep: '⤓ Download MP4' button preserved",
  assembleSource,
  "⤓ Download MP4",
);
assertContains(
  "AssembleStep: '⤓ Download WebM' button preserved",
  assembleSource,
  "⤓ Download WebM",
);
assertContains(
  "AssembleStep: MP4-vs-WebM FAQ disclosure preserved",
  assembleSource,
  "What's the difference between MP4 and WebM?",
);

// ════════════════════════════════════════════════════════════════
// Section 7 — SceneCard prop wiring at new mount point
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 7: SceneCard prop wiring preserved ──────────────");

assertContains(
  "AssembleStep: SceneCard receives onPatchComposition handler",
  assembleSource,
  "onPatchComposition={handlePatchSelectedComposition}",
);
assertContains(
  "AssembleStep: SceneCard receives assetUploadContext (hasMaster)",
  assembleSource,
  "hasMaster: !!piece.masterFootage,",
);

// ════════════════════════════════════════════════════════════════
// Section 8 — Regression: no outer 2-col grid wrapper
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 8: no stale outer 2-col grid wrapper ────────────");

assertNotContains(
  "AssembleStep: no v0.29.0m 'lg:grid-cols-[1fr_minmax(0,560px)]'",
  assembleSource,
  "lg:grid-cols-[1fr_minmax(0,560px)]",
);
assertNotContains(
  "AssembleStep: no v0.29.0n 'xl:grid-cols-[minmax(0,1fr)_minmax(0,480px)]'",
  assembleSource,
  "xl:grid-cols-[minmax(0,1fr)_minmax(0,480px)]",
);

// ════════════════════════════════════════════════════════════════
// Section 9 — Regression: no separate Edit Card
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 9: no separate Edit Card at top level ───────────");

assertNotContains(
  'AssembleStep: no <Card eyebrow="Edit scene in place"> at top level',
  assembleSource,
  '<Card eyebrow="Edit scene in place">',
);

// ════════════════════════════════════════════════════════════════
// Section 10 — Regression: no sticky right-column wrapper
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 10: no stale sticky right-column wrapper ────────");

assertNotContains(
  "AssembleStep: no v0.29.0m 'lg:sticky lg:top-24' wrapper",
  assembleSource,
  "lg:sticky lg:top-24",
);
// xl:sticky check is intentionally separate — the v0.29.0n shape
// would also count as stale.
assertNotContains(
  "AssembleStep: no v0.29.0n 'xl:sticky xl:top-24' wrapper",
  assembleSource,
  "xl:sticky xl:top-24",
);

// ════════════════════════════════════════════════════════════════
// Section 11 — RENDERER_VERSION still 8
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 11: RENDERER_VERSION === 8 ──────────────────────");

const rendererModule = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);
assertEq("RENDERER_VERSION === 8", rendererModule.RENDERER_VERSION, 8);

// ════════════════════════════════════════════════════════════════
// Section 12 — package.json version starts with 0.29.0
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 12: package.json version starts with 0.29.0 ─────");

const ver = rootPackageJson.version;
// v0.31.0a — widened from `startsWith("0.29.0")` to accept later
// 0.X.Y phases. The o-phase invariant ("edit-in-preview landed")
// is true for any version >= 0.29.0-o.
const VER_OK = /^0\.(29\.0-[o-z]|29\.\d+|[3-9]\d?\.\d+(?:-[a-z]+)?)$/;
if (typeof ver === "string" && VER_OK.test(ver)) {
  pass(`package.json: version is ${ver} (≥ 0.29.0-o)`);
} else {
  fail(
    `package.json: expected version >= 0.29.0-o, got ${JSON.stringify(ver)}`,
  );
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n──────────────────────────────────────────────────────────────\n${passes} passed, ${failures} failed\n`,
);
if (failures > 0) process.exit(1);
