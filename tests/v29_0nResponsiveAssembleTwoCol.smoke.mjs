// tests/v29_0nResponsiveAssembleTwoCol.smoke.mjs
//
// v0.29.0n — Responsive fix for the v0.29.0m AssembleStep
// two-column layout.
//
// Two changes, both in apps/web/src/steps/AssembleStep.tsx:
//
//   (1) The two-column layout now engages at `xl:` (1280px+)
//       instead of `lg:` (1024px+). At 1024px viewport with the
//       AppShell sidebar at 260px and page padding eating ~48px,
//       the content area was only ~676px. The v0.29.0m layout
//       wanted right column = 560px which collapsed left column
//       to ~92px (or, more accurately, CSS-grid shrunk the right
//       column to ~370px to make room for the iframe's
//       min-content). Either way, both columns ended up cramped:
//       composition picker wrapped into 6 rows instead of 2,
//       export controls squeezed.
//
//   (2) Right column max width dropped from 560px to 480px so the
//       preview side has more room when 2-col does engage. At
//       1280px viewport with sidebar expanded: left ≈ 428px (iframe
//       280 + controls fit), right = 480px (picker wraps to 2 rows
//       comfortably). With sidebar collapsed (56px): left ≈ 632px,
//       right = 480px — both columns roomy.
//
// Below `xl:`, every state collapses to single-column — byte-
// identical to the v0.29.0l flow (preview Card, then editor Card
// stacked below). The sticky positioning also moves to xl: so it
// only engages when the 2-column layout itself does (no point
// sticking a full-width card to the top).
//
// Sections:
//   1. AssembleStep: 2-col grid uses xl: breakpoint                 (1)
//   2. AssembleStep: 2-col grid uses minmax(0,480px) (not 560)      (1)
//   3. AssembleStep: 2-col grid uses minmax(0,1fr) for left col
//      (so the column can shrink below iframe min-content rather
//      than blow out the grid)                                      (1)
//   4. AssembleStep: no stale lg:grid-cols-[1fr_minmax(0,560px)]    (1)
//   5. AssembleStep: sticky uses xl:sticky xl:top-24                (1)
//   6. AssembleStep: no stale lg:sticky lg:top-24                   (1)
//   7. RENDERER_VERSION still 8 (no renderer change)                (1)
//   8. package.json: version starts with 0.29.0                     (1)
//
// Run with: tsx tests/v29_0nResponsiveAssembleTwoCol.smoke.mjs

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
// Section 1 — 2-col grid uses xl: breakpoint
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 1: 2-col grid engages at xl: (not lg:) ──────────");

assertContains(
  "AssembleStep: grid template uses xl:grid-cols-",
  assembleSource,
  "xl:grid-cols-",
);

// ════════════════════════════════════════════════════════════════
// Section 2 — Inner grid breakpoint: xl: not md:
//
// v0.29.0o widening: the original assertion was about the OUTER
// 2-column grid's right column max width (560 → 480). v0.29.0o
// removed that outer grid entirely — the SceneCard editor now
// lives INSIDE the Preview Card, in the right pane of an inner
// `xl:grid-cols-[auto_1fr]` grid (was `md:grid-cols-[auto_1fr]`
// in v0.29.0l and prior). The breakpoint moved from md: to xl:
// because SceneCard needs ~500px+ to render its pickers without
// ugly wraps; export controls were happy at md: (~308px) but
// SceneCard is not. This assertion now verifies that the inner
// grid uses xl: (not md:, not lg:).
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 2: inner iframe-row grid uses xl: ───────────────");

assertContains(
  "AssembleStep: inner grid uses xl:grid-cols-[auto_1fr]",
  assembleSource,
  "xl:grid-cols-[auto_1fr]",
);

// ════════════════════════════════════════════════════════════════
// Section 3 — No stale v0.29.0n outer 2-col template
//
// v0.29.0o regression guard: the v0.29.0m → v0.29.0n outer
// 2-column grid was removed wholesale; if a future phase
// accidentally reintroduces the page-level 2-col approach this
// catches it before it ships. The v0.29.0o restructure relies
// on the iframe being a fixed ~360px anchor inside the Preview
// Card body — re-introducing an outer column cap would
// re-introduce the v0.29.0m crampedness.
// ════════════════════════════════════════════════════════════════

console.log(
  "\n── Section 3: no stale v0.29.0n outer 2-col template ───────",
);

assertNotContains(
  "AssembleStep: no stale 'xl:grid-cols-[minmax(0,1fr)_minmax(0,480px)]'",
  assembleSource,
  "xl:grid-cols-[minmax(0,1fr)_minmax(0,480px)]",
);

// ════════════════════════════════════════════════════════════════
// Section 4 — No stale lg:grid-cols 2-col template
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 4: no stale v0.29.0m lg:grid-cols template ──────");

assertNotContains(
  "AssembleStep: no stale 'lg:grid-cols-[1fr_minmax(0,560px)]'",
  assembleSource,
  "lg:grid-cols-[1fr_minmax(0,560px)]",
);

// ════════════════════════════════════════════════════════════════
// Section 5 — No separate Edit Card at top level
//
// v0.29.0o regression guard: the v0.29.0m/n separate
// `<Card eyebrow="Edit scene in place">` (rendered as a sibling
// of the Preview Card, sticky-positioned in the right column at
// xl:) is gone. SceneCard now lives INSIDE the Preview Card's
// iframe-row right pane. If a future phase re-adds a separate
// Edit Card at the AssembleStep top level, this catches it.
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 5: no separate top-level Edit Card ──────────────");

assertNotContains(
  'AssembleStep: no <Card eyebrow="Edit scene in place"> at top level',
  assembleSource,
  '<Card eyebrow="Edit scene in place">',
);

// ════════════════════════════════════════════════════════════════
// Section 6 — No stale lg:sticky
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 6: no stale v0.29.0m lg:sticky lg:top-24 ────────");

assertNotContains(
  "AssembleStep: no stale 'lg:sticky lg:top-24'",
  assembleSource,
  "lg:sticky lg:top-24",
);

// ════════════════════════════════════════════════════════════════
// Section 7 — RENDERER_VERSION still 8
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 7: RENDERER_VERSION === 8 ───────────────────────");

const rendererModule = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);
assertEq("RENDERER_VERSION === 8", rendererModule.RENDERER_VERSION, 8);

// ════════════════════════════════════════════════════════════════
// Section 8 — package.json version starts with 0.29.0
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 8: package.json version starts with 0.29.0 ──────");

const ver = rootPackageJson.version;
// v0.31.0a — widened from `startsWith("0.29.0")` to accept later
// 0.X.Y phases. The n-phase invariant ("responsive assemble
// two-column layout landed") is true for any version >= 0.29.0-n.
const VER_OK = /^0\.(29\.0-[n-z]|29\.\d+|[3-9]\d?\.\d+(?:-[a-z]+)?)$/;
if (typeof ver === "string" && VER_OK.test(ver)) {
  pass(`package.json: version is ${ver} (≥ 0.29.0-n)`);
} else {
  fail(
    `package.json: expected version >= 0.29.0-n, got ${JSON.stringify(ver)}`,
  );
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n──────────────────────────────────────────────────────────────\n${passes} passed, ${failures} failed\n`,
);
if (failures > 0) process.exit(1);
