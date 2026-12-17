// tests/v29_0hPickerVisibility.smoke.mjs
//
// v0.29.0h — Picker visibility fix (find css_animation across scene
// panes).
//
// Single-bug fix phase. v0.29.0g shipped SizePicker correctly per
// spec, but the visibility gate in both StatusMoodPicker and
// SizePicker checked only `primary.kind === "css_animation"` for
// the css_animation lookup. Most scenes that carry a size-aware or
// status-mood-aware card hold the css_animation in secondary
// (anchored_overlay or split_horizontal compositions), not primary
// — so SizePicker never rendered. StatusMoodPicker had the same
// architectural bug masked by its bigstat/stamp-only allow-list
// (both solo composition).
//
// This smoke locks the fix:
//   1. findCssAnimationId helper declared and exported       (3 asserts)
//   2. Helper behavior — programmatic                        (4 asserts)
//   3. StatusMoodPicker source updated                       (2 asserts)
//   4. SizePicker source updated                             (2 asserts)
//   5. Picker call sites updated                             (2 asserts)
//   6. RENDERER_VERSION === 7 (no renderer change in v0.29.0h)(1 assert)
//
// Total: ~14 assertions.
//
// Run with: tsx tests/v29_0hPickerVisibility.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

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
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected to contain ${JSON.stringify(needle)}, got ${typeof str === "string" ? str.slice(0, 200) + "…" : JSON.stringify(str)}`,
    );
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
function assertRegex(name, str, regex) {
  if (typeof str === "string" && regex.test(str)) pass(name);
  else fail(`${name}: regex ${regex} did not match`);
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

// v0.29.0i — pickers + findCssAnimationId moved from SceneCard.tsx
// to SceneTweakPanel.tsx (folded into the "Tweak this scene"
// disclosure). The variable name stays `sceneCardSource` for diff
// minimality with the 0g/0h smokes, but it now reads the new home.
const sceneCardSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneTweakPanel.tsx"),
  "utf8",
);

// Slice helpers — extract each picker's text region. We need to
// scope "no longer contains primary.kind" assertions to the picker
// being tested (so a fail on one picker can't false-pass against
// stale text in the other) and the helper-call assertion has to
// see the full body.
//
// Implementation: find the picker's function declaration, then
// slice up to the next top-level `function ` declaration or to a
// fixed forward distance (whichever comes first). A naive brace
// counter mis-handles the type-annotation destructuring `({ ... }: {
// ... })` in the picker signatures, so this anchor-based slice is
// more robust.
function sliceFromFn(source, fnDeclPrefix) {
  const start = source.indexOf(fnDeclPrefix);
  if (start < 0) return "";
  // Look for the NEXT 'function ' declaration after this one to
  // bound the slice. Falling back to end-of-file if nothing follows.
  const afterStart = source.indexOf("\nfunction ", start + fnDeclPrefix.length);
  const end = afterStart < 0 ? source.length : afterStart;
  return source.slice(start, end);
}

const statusMoodPickerSource = sliceFromFn(
  sceneCardSource,
  "function StatusMoodPicker(",
);
const sizePickerSource = sliceFromFn(
  sceneCardSource,
  "function SizePicker(",
);

// ════════════════════════════════════════════════════════════════
// Task 1 — findCssAnimationId helper declared and exported
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 1: findCssAnimationId helper declared ──────────────");

assertContains(
  "SceneCard: declares 'export function findCssAnimationId(scene: Scene)'",
  sceneCardSource,
  "export function findCssAnimationId(scene: Scene)",
);
assertContains(
  "SceneCard: findCssAnimationId returns 'string | undefined'",
  sceneCardSource,
  "string | undefined",
);
// Scan-order check: helper iterates primary → secondary → tertiary.
assertRegex(
  "SceneCard: findCssAnimationId scans primary → secondary → tertiary",
  sceneCardSource,
  /scene\.primary[\s\S]{0,80}scene\.secondary[\s\S]{0,80}scene\.tertiary/,
);

// ════════════════════════════════════════════════════════════════
// Task 2 — Helper behavior (programmatic)
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 2: helper behavior on fixture scenes ───────────────");

// v0.29.0i — findCssAnimationId moved to SceneTweakPanel.tsx
// alongside the pickers; SceneCard re-exports it for back-compat,
// but the canonical home is now SceneTweakPanel.
const sceneCardModule = await import(
  "../apps/web/src/components/ui/SceneTweakPanel.tsx"
);
const { findCssAnimationId } = sceneCardModule;

// 2a — solo composition: css_animation in primary.
{
  const scene = {
    id: "s1",
    durationSec: 4,
    composition: "solo",
    primary: { kind: "css_animation", cssAnimationId: "bigstat-takeover" },
  };
  assertEq(
    "findCssAnimationId(solo + primary css_animation) → primary's id",
    findCssAnimationId(scene),
    "bigstat-takeover",
  );
}

// 2b — anchored_overlay composition: css_animation in secondary.
{
  const scene = {
    id: "s2",
    durationSec: 4,
    composition: "anchored_overlay",
    primary: { kind: "master_video" },
    secondary: { kind: "css_animation", cssAnimationId: "anchored_statbadge" },
  };
  assertEq(
    "findCssAnimationId(anchored_overlay + secondary css_animation) → secondary's id",
    findCssAnimationId(scene),
    "anchored_statbadge",
  );
}

// 2c — synthetic 3-pane: css_animation in tertiary (defensive — no
// current composition uses tertiary css_animation, but the helper
// supports it for future cards).
{
  const scene = {
    id: "s3",
    durationSec: 4,
    composition: "split_thirds",
    primary: { kind: "master_video" },
    secondary: { kind: "image", imageId: "x" },
    tertiary: { kind: "css_animation", cssAnimationId: "data-reveal" },
  };
  assertEq(
    "findCssAnimationId(3-pane + tertiary css_animation) → tertiary's id",
    findCssAnimationId(scene),
    "data-reveal",
  );
}

// 2d — no css_animation anywhere → undefined.
{
  const scene = {
    id: "s4",
    durationSec: 4,
    composition: "solo",
    primary: { kind: "master_video" },
  };
  assertEq(
    "findCssAnimationId(no css_animation pane) → undefined",
    findCssAnimationId(scene),
    undefined,
  );
}

// ════════════════════════════════════════════════════════════════
// Task 3 — StatusMoodPicker source updated
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 3: StatusMoodPicker uses helper ────────────────────");

// The pre-v0.29.0h primary-only check is gone from the picker body.
assertNotContains(
  "StatusMoodPicker: pre-v0.29.0h primary.kind === 'css_animation' check removed",
  statusMoodPickerSource,
  'primary.kind === "css_animation"',
);
// The new helper call is present.
assertContains(
  "StatusMoodPicker: calls findCssAnimationId(scene)",
  statusMoodPickerSource,
  "findCssAnimationId(scene)",
);

// ════════════════════════════════════════════════════════════════
// Task 4 — SizePicker source updated
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 4: SizePicker uses helper ──────────────────────────");

assertNotContains(
  "SizePicker: pre-v0.29.0h primary.kind === 'css_animation' check removed",
  sizePickerSource,
  'primary.kind === "css_animation"',
);
assertContains(
  "SizePicker: calls findCssAnimationId(scene)",
  sizePickerSource,
  "findCssAnimationId(scene)",
);

// ════════════════════════════════════════════════════════════════
// Task 5 — Picker call sites updated
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 5: picker call sites drop primary={primary} ────────");

// The <StatusMoodPicker ...> JSX block no longer carries primary={primary}.
// Match across whitespace; the call site spans multiple lines.
{
  const m = sceneCardSource.match(
    /<StatusMoodPicker\b[\s\S]*?\/>/,
  );
  if (!m) {
    fail("could not locate <StatusMoodPicker .../> JSX block");
  } else if (m[0].includes("primary={primary}")) {
    fail(
      `<StatusMoodPicker> still passes primary={primary} (block: ${m[0].slice(0, 200)}…)`,
    );
  } else {
    pass("<StatusMoodPicker /> no longer passes primary={primary}");
  }
}
{
  const m = sceneCardSource.match(/<SizePicker\b[\s\S]*?\/>/);
  if (!m) {
    fail("could not locate <SizePicker .../> JSX block");
  } else if (m[0].includes("primary={primary}")) {
    fail(
      `<SizePicker> still passes primary={primary} (block: ${m[0].slice(0, 200)}…)`,
    );
  } else {
    pass("<SizePicker /> no longer passes primary={primary}");
  }
}

// ════════════════════════════════════════════════════════════════
// Task 6 — RENDERER_VERSION >= 7
// ════════════════════════════════════════════════════════════════

console.log("\n── Task 6: RENDERER_VERSION >= 7 ───────────────────────────");

const rendererModule = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);
// v0.29.0i — pin loosened from === 7 to >= 7. The 0h phase was
// strictly UI (no renderer change), so === 7 was right at the time.
// v0.29.0i bumps to 8 (data-text-length / class-bucket emission
// widens to all 10 size-aware cards), so the lower bound becomes
// the meaningful pin.
const rv = rendererModule.RENDERER_VERSION;
if (typeof rv === "number" && rv >= 7) {
  pass(`RENDERER_VERSION >= 7 (got ${rv})`);
} else {
  fail(`RENDERER_VERSION expected >= 7, got ${rv}`);
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n──────────────────────────────────────────────────────────────\n${passes} passed, ${failures} failed\n`,
);
if (failures > 0) process.exit(1);
