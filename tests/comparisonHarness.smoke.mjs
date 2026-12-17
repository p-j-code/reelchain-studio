// tests/comparisonHarness.smoke.mjs
//
// v0.27.3 — guards the diamond-reel comparison harness.
//
// The harness renders the same fixture twice — once tagged "v26",
// once "v27" — and writes three HTML files (v26.html, v27.html,
// index.html) under tools/comparison-harness/output. The outputs
// are the spec's "screenshot the diamond reel scene-by-scene"
// validation step, just done in HTML rather than Figma.
//
// This smoke test runs the harness end-to-end and asserts:
//
//   (A) The harness exits cleanly (rc 0) when invoked with the
//       documented Node flags.
//   (B) All three HTML files are written and non-empty.
//   (C) v26.html's <section class="scene"> elements all carry
//       data-fv="v26"; v27.html's all carry data-fv="v27".
//   (D) v26.html's only ever inline `--scene-dur` (legacy);
//       v27.html's also inline `--scene-emphasize-duration` (new
//       in v0.27.2 — guards the motion-arc piping).
//   (E) v26.html references v0.26 card ids (bill-card, numbered-
//       list, caption-card-bg); v27.html references v0.27 card
//       ids (data-reveal, enumeration, pull-quote). The harness's
//       fixture asymmetry is the visual story.
//
// Run with: node --experimental-strip-types tests/comparisonHarness.smoke.mjs

import { spawnSync } from "node:child_process";
import { readFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");
const harnessPath = join(
  repoRoot,
  "tools/comparison-harness/buildComparison.mjs",
);
const outputDir = join(repoRoot, "tools/comparison-harness/output");

let failures = 0;
let passes = 0;
function pass(msg) { passes += 1; console.log(`PASS: ${msg}`); }
function fail(msg) { failures += 1; console.error(`FAIL: ${msg}`); }

// ── (A) Harness runs cleanly ──────────────────────────────────────

const result = spawnSync(
  "node",
  ["--experimental-strip-types", harnessPath],
  {
    cwd: repoRoot,
    encoding: "utf8",
    // The harness's deprecation warnings go to stderr; that's not
    // a failure mode (those warnings are EXPECTED — the v26 fixture
    // intentionally references deprecated card ids to prove the
    // legacy render path still works).
  },
);
if (result.status !== 0) {
  fail(
    `harness exited with status ${result.status}\n--- stdout ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`,
  );
} else {
  pass("harness ran to completion");
}

// ── (B) All three output files exist and are non-empty ───────────

const expectedFiles = ["v26.html", "v27.html", "index.html"];
for (const f of expectedFiles) {
  const p = join(outputDir, f);
  if (!existsSync(p)) {
    fail(`output file missing: ${f}`);
    continue;
  }
  const s = statSync(p);
  if (s.size < 500) {
    fail(`output file too small (${s.size} bytes): ${f}`);
    continue;
  }
  pass(`output file ${f} written (${s.size} bytes)`);
}

// Skip subsequent assertions if the output files don't exist;
// they'd cascade-fail meaninglessly.
if (failures > 0) {
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(1);
}

const v26Html = readFileSync(join(outputDir, "v26.html"), "utf8");
const v27Html = readFileSync(join(outputDir, "v27.html"), "utf8");

// ── (C) Scene elements carry the right data-fv ───────────────────

// Every <section class="scene ...> in v26.html should carry
// data-fv="v26"; every one in v27.html should carry data-fv="v27".
const sceneTagPattern = /<section class="scene[^>]*data-fv="(v26|v27)"/g;
const v26Tags = [...v26Html.matchAll(sceneTagPattern)].map((m) => m[1]);
const v27Tags = [...v27Html.matchAll(sceneTagPattern)].map((m) => m[1]);

if (v26Tags.length !== 6) {
  fail(`v26.html: expected 6 scene <section> tags, found ${v26Tags.length}`);
} else {
  pass(`v26.html emits 6 scene elements`);
}
if (v26Tags.some((t) => t !== "v26")) {
  fail(`v26.html: at least one scene has data-fv != "v26"`);
} else {
  pass(`every scene in v26.html carries data-fv="v26"`);
}
if (v27Tags.length !== 6) {
  fail(`v27.html: expected 6 scene <section> tags, found ${v27Tags.length}`);
} else {
  pass(`v27.html emits 6 scene elements`);
}
if (v27Tags.some((t) => t !== "v27")) {
  fail(`v27.html: at least one scene has data-fv != "v27"`);
} else {
  pass(`every scene in v27.html carries data-fv="v27"`);
}

// ── (D) --scene-emphasize-duration only on v27 scenes ────────────

// The token name appears in CSS rules and comments inside the
// inlined <style> block in BOTH outputs (the renderer emits every
// card's CSS regardless of which cards the piece uses, and the
// data-reveal/pull-quote rules reference the var). We're testing
// here for the *inline* style attribute on <section> tags — that's
// what the v0.27.2 renderer change actually added.
const v26InlineEmphasize = /style="[^"]*--scene-emphasize-duration/.test(
  v26Html,
);
const v27InlineEmphasize = /style="[^"]*--scene-emphasize-duration:2300ms/.test(
  v27Html,
);
if (v26InlineEmphasize) {
  fail(
    "v26.html: --scene-emphasize-duration appears in an inline style attribute — should be v27-only",
  );
} else {
  pass("v26.html does not inline --scene-emphasize-duration on scenes (v26 unchanged)");
}
if (!v27InlineEmphasize) {
  fail(
    "v27.html: missing inline --scene-emphasize-duration:2300ms — formula or piping broken",
  );
} else {
  pass("v27.html inlines --scene-emphasize-duration:2300ms on scenes (motion-arc piping)");
}

// ── (E) Fixture asymmetry — different card ids per version ───────

const cardIdPattern = /data-anim-id="([a-z-]+)"/g;
const v26CardIds = new Set(
  [...v26Html.matchAll(cardIdPattern)].map((m) => m[1]),
);
const v27CardIds = new Set(
  [...v27Html.matchAll(cardIdPattern)].map((m) => m[1]),
);

const expectedV26Only = ["bill-card", "numbered-list", "caption-card-bg"];
const expectedV27Only = ["data-reveal", "enumeration", "pull-quote"];

for (const id of expectedV26Only) {
  if (!v26CardIds.has(id)) {
    fail(`v26.html missing expected card id: ${id}`);
  } else {
    pass(`v26.html references legacy card id: ${id}`);
  }
  if (v27CardIds.has(id)) {
    fail(
      `v27.html references legacy card id: ${id} (should use the v0.27 replacement)`,
    );
  }
}
for (const id of expectedV27Only) {
  if (!v27CardIds.has(id)) {
    fail(`v27.html missing expected v0.27 card id: ${id}`);
  } else {
    pass(`v27.html references v0.27 card id: ${id}`);
  }
  if (v26CardIds.has(id)) {
    fail(
      `v26.html references v0.27 card id: ${id} (fixture mis-tagged?)`,
    );
  }
}

// Both should reference the in-place-redesigned cards (same id,
// different visuals via CSS scoping).
const sharedIds = ["comparison-chips", "stamp-reveal"];
for (const id of sharedIds) {
  if (!v26CardIds.has(id)) fail(`v26.html missing shared card id: ${id}`);
  if (!v27CardIds.has(id)) fail(`v27.html missing shared card id: ${id}`);
}
if (sharedIds.every((id) => v26CardIds.has(id) && v27CardIds.has(id))) {
  pass("both renders reference in-place redesigned cards (comparison-chips, stamp-reveal)");
}

// ── Summary ──────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
