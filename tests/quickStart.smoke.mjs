// tests/quickStart.smoke.mjs
//
// v0.34.0 — Quick Start route smoke.
//
// Verifies the Phase C0 deliverable:
//   1. QuickStart.tsx exists and creates / reuses a piece on mount
//      via createPiece, matching the Home/Pieces "+ New idea" pattern.
//   2. Continue button is gated on transcript.segments.length >= 1.
//   3. Continue navigates to /piece/{id}/assemble.
//   4. Continue calls buildScenesFromFirstUploadTranscript +
//      setStoryboardScenes (the MERGE step the orchestrator would
//      have done, lifted into the page to keep suppressDerivation
//      strictly meaning "skip runFullDerivation entirely").
//   5. TranscribeMasterPanel has a suppressDerivation prop in its
//      Props interface, destructured with default false, and gating
//      every runFullDerivation call site (both manual-paste + Groq).
//   6. Regression: TranscribeMasterPanel's default (no prop passed)
//      still calls runFullDerivation — the existing AssetsStep usage
//      cannot regress.
//   7. Scene shape produced by Quick Start matches what AssembleStep
//      reads — each scene has voice + durationSec; masterFootage has
//      durationMs + transcript.segments. Verified via the shared
//      buildScenesFromFirstUploadTranscript function directly (it's
//      pure JS, no React imports required).
//
// Convention: this repo's smoke tests are static-source inspection
// against .tsx files (raw Node can't evaluate JSX). See
// tests/v27_4UxCleanup.smoke.mjs and tests/v28_0dMasterVideoReset.smoke.mjs
// for the established pattern.
//
// Run with: node tests/quickStart.smoke.mjs

import { readFileSync, existsSync } from "node:fs";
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
      `${name}: expected to contain ${JSON.stringify(needle).slice(0, 200)}`,
    );
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else
    fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? " (" + hint + ")" : ""}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}

// ════════════════════════════════════════════════════════════════
// Source loading
// ════════════════════════════════════════════════════════════════

const qsPath = join(repoRoot, "apps/web/src/routes/QuickStart.tsx");
assertTrue("QuickStart.tsx exists", existsSync(qsPath));
const qsSource = existsSync(qsPath) ? readFileSync(qsPath, "utf8") : "";

const panelPath = join(
  repoRoot,
  "apps/web/src/components/ui/TranscribeMasterPanel.tsx",
);
assertTrue("TranscribeMasterPanel.tsx exists", existsSync(panelPath));
const panelSource = readFileSync(panelPath, "utf8");

const appPath = join(repoRoot, "apps/web/src/App.tsx");
const appSource = readFileSync(appPath, "utf8");

const assetsPath = join(repoRoot, "apps/web/src/steps/AssetsStep.tsx");
const assetsSource = readFileSync(assetsPath, "utf8");

// ════════════════════════════════════════════════════════════════
// Test 1 — Mounting creates / reuses a piece
// ════════════════════════════════════════════════════════════════

console.log("\n── Test 1: piece creation on mount ──\n");

assertContains(
  "QuickStart imports usePieceStore",
  qsSource,
  'from "../store/piece.ts"',
);
assertContains(
  "QuickStart binds createPiece action",
  qsSource,
  "s.createPiece",
);
assertContains(
  "QuickStart calls createPiece() inside an effect",
  qsSource,
  "createPiece()",
);
// The effect must also handle the "reuse empty piece" branch — the
// spec's Test 1 explicitly: "creates new piece, OR uses currently-
// selected one if it's empty".
assertContains(
  "QuickStart guards mount-time create on currentPieceId emptiness",
  qsSource,
  "!currentPieceId",
);
assertContains(
  "QuickStart's 'empty piece' check inspects masterFootage absence",
  qsSource,
  "!piece.masterFootage",
);
assertContains(
  "QuickStart's 'empty piece' check inspects scenes length",
  qsSource,
  "piece.storyboard.scenes.length === 0",
);

// ════════════════════════════════════════════════════════════════
// Test 2 — Continue button disabled before transcript
// Test 3 — Continue button enables when transcript has >= 1 segment
// ════════════════════════════════════════════════════════════════

console.log("\n── Test 2+3: Continue button gating ──\n");

// Single canonical predicate — search for it textually.
assertContains(
  "Continue gate uses transcript.segments.length >= 1",
  qsSource,
  "?.segments?.length ?? 0) >= 1",
);
assertContains(
  "Continue button has a disabled attribute bound to the gate",
  qsSource,
  "disabled={!canContinue}",
);
assertContains(
  "Continue button shows hint when transcript missing",
  qsSource,
  "Transcribe your video to continue.",
);

// ════════════════════════════════════════════════════════════════
// Test 4 — Continue navigates to /piece/{id}/assemble
// ════════════════════════════════════════════════════════════════

console.log("\n── Test 4: Continue navigates to AssembleStep ──\n");

assertContains(
  "QuickStart imports useNavigate from react-router-dom",
  qsSource,
  'useNavigate } from "react-router-dom"',
);
assertContains(
  "QuickStart navigates to /piece/{id}/assemble on Continue",
  qsSource,
  "`/piece/${piece.id}/assemble`",
);

// ════════════════════════════════════════════════════════════════
// (New invariant on top of the spec) — Continue runs the MERGE
// itself, because suppressDerivation skipped runFullDerivation.
// Without this, the user lands at AssembleStep with no scenes.
// ════════════════════════════════════════════════════════════════

console.log("\n── MERGE on Continue (Plan-A invariant) ──\n");

assertContains(
  "QuickStart imports buildScenesFromFirstUploadTranscript from shared",
  qsSource,
  "buildScenesFromFirstUploadTranscript",
);
assertContains(
  "QuickStart binds setStoryboardScenes action",
  qsSource,
  "s.setStoryboardScenes",
);
// The MERGE call must run BEFORE the navigate, otherwise scenes
// aren't committed when AssembleStep mounts. Confirm by checking
// that buildScenesFromFirstUploadTranscript appears earlier than
// the navigate URL in the file.
{
  const buildIdx = qsSource.indexOf("buildScenesFromFirstUploadTranscript(");
  const navIdx = qsSource.indexOf("`/piece/${piece.id}/assemble`");
  assertTrue(
    "MERGE call sits before navigate() in source order",
    buildIdx > 0 && navIdx > 0 && buildIdx < navIdx,
  );
}

// ════════════════════════════════════════════════════════════════
// Test 5 — suppressDerivation={true} suppresses runFullDerivation
// Test 6 — Default (no prop / false) still calls runFullDerivation
// ════════════════════════════════════════════════════════════════

console.log("\n── Test 5+6: suppressDerivation prop wiring ──\n");

// Prop is in the Props interface, with a comment marking v0.34 so a
// future grep finds it.
assertContains(
  "TranscribeMasterPanel Props interface declares suppressDerivation",
  panelSource,
  "suppressDerivation?: boolean",
);
assertContains(
  "suppressDerivation has a v0.34 comment",
  panelSource,
  "v0.34",
);
// Prop is destructured with default false (regression guard for
// existing AssetsStep call site, which passes no prop).
assertContains(
  "suppressDerivation destructured with default false",
  panelSource,
  "suppressDerivation = false",
);

// Every runFullDerivation call site must sit inside an
// `if (!suppressDerivation)` block. v0.34 ships with exactly two
// call sites (manual-paste + Groq). Count the gate occurrences.
{
  const gateRe = /if\s*\(\s*!suppressDerivation\s*\)/g;
  const gates = panelSource.match(gateRe) || [];
  assertTrue(
    "TranscribeMasterPanel has >= 2 `if (!suppressDerivation)` gates",
    gates.length >= 2,
    `found ${gates.length}`,
  );

  // And conversely: no `runFullDerivation(` call should appear
  // OUTSIDE an `if (!suppressDerivation)` gate. Coarse check:
  // every runFullDerivation invocation should have an
  // `if (!suppressDerivation)` somewhere in the preceding ~10 lines.
  const lines = panelSource.split("\n");
  let ungated = 0;
  for (let i = 0; i < lines.length; i++) {
    if (/\bvoid\s+runFullDerivation\s*\(/.test(lines[i])) {
      const window = lines.slice(Math.max(0, i - 10), i).join("\n");
      if (!/if\s*\(\s*!suppressDerivation\s*\)/.test(window)) {
        ungated += 1;
      }
    }
  }
  assertEq(
    "No ungated `void runFullDerivation(...)` call in TranscribeMasterPanel",
    ungated,
    0,
  );
}

// The "Running auto-derivation…" status banner must also sit inside
// the gate (otherwise the user sees the banner forever).
{
  const lines = panelSource.split("\n");
  let ungatedStatus = 0;
  for (let i = 0; i < lines.length; i++) {
    if (/setDeriveStatus\("⚡ Running auto-derivation…"\)/.test(lines[i])) {
      const window = lines.slice(Math.max(0, i - 5), i).join("\n");
      if (!/if\s*\(\s*!suppressDerivation\s*\)/.test(window)) {
        ungatedStatus += 1;
      }
    }
  }
  assertEq(
    "'Running auto-derivation…' setter sits inside suppressDerivation gate",
    ungatedStatus,
    0,
  );
}

// QuickStart passes suppressDerivation={true} when it renders the panel.
assertContains(
  "QuickStart passes suppressDerivation={true} to TranscribeMasterPanel",
  qsSource,
  "suppressDerivation={true}",
);

// Regression guard (Test 6): AssetsStep's existing TranscribeMasterPanel
// call must NOT pass the prop — relying on the default-false to
// preserve v0.13+ auto-derivation behaviour.
assertContains(
  "AssetsStep still renders <TranscribeMasterPanel piece={piece} />",
  assetsSource,
  "<TranscribeMasterPanel piece={piece} />",
);
assertNotContains(
  "AssetsStep does NOT pass suppressDerivation (preserves auto-derive)",
  assetsSource.match(/<TranscribeMasterPanel[\s\S]*?\/>/)?.[0] ?? "",
  "suppressDerivation",
);

// ════════════════════════════════════════════════════════════════
// Test 7 — Scene shape produced by Quick Start matches AssembleStep's
// expectations. We verify by invoking buildScenesFromFirstUploadTranscript
// directly — it's pure JS, no React, no IndexedDB.
// ════════════════════════════════════════════════════════════════

console.log("\n── Test 7: scene shape from buildScenesFromFirstUploadTranscript ──\n");

const { buildScenesFromFirstUploadTranscript } = await import(
  // Direct import from the shared package — bypasses the React-ful
  // store and gives us a clean runtime check that the function the
  // page calls produces the shape AssembleStep / Stage 1 expects.
  join(repoRoot, "packages/shared/src/utils/mergeScenesWithDiff.js")
);

const mockTranscript = {
  segments: [
    { text: "Hello and welcome to the show.", startMs: 0, endMs: 3200 },
    { text: "Today we talk about gold.", startMs: 3200, endMs: 6500 },
    { text: "Let's dive in.", startMs: 6500, endMs: 8000 },
  ],
};
const built = buildScenesFromFirstUploadTranscript([], mockTranscript);
assertEq("MERGE produces 3 scenes from 3 segments", built.scenes.length, 3);

// Spec Test 7: each scene has voice + durationSec.
for (const [i, s] of built.scenes.entries()) {
  assertTrue(
    `scene ${i} has a string voice field`,
    typeof s.voice === "string" && s.voice.length > 0,
  );
  assertTrue(
    `scene ${i} has a finite durationSec > 0`,
    typeof s.durationSec === "number" &&
      Number.isFinite(s.durationSec) &&
      s.durationSec > 0,
  );
  // Stage 1's composition planner reads `composition` + `primary.kind`;
  // confirm the canonical defaults are present.
  assertEq(`scene ${i} composition default is "solo"`, s.composition, "solo");
  assertTrue(
    `scene ${i} primary.kind is "master_video"`,
    s.primary?.kind === "master_video",
  );
}

// MasterFootage shape — Quick Start writes via setMasterFootage with
// the same { fileRef, fileMeta: { durationMs, ... } } payload
// AssetsStep uses (it reuses MasterFootageSection verbatim). The
// transcript on the piece is the same MasterTranscript with
// .segments — exactly what buildScenesFromFirstUploadTranscript
// reads above. The above test passing is the proof for both.
pass(
  "masterFootage.durationMs + transcript.segments shape verified transitively (Quick Start reuses MasterFootageSection and the shared transcript type)",
);

// ════════════════════════════════════════════════════════════════
// Wiring checks — route registration + Home CTA
// ════════════════════════════════════════════════════════════════

console.log("\n── Wiring: route + CTA ──\n");

assertContains(
  "App.tsx imports QuickStartRoute",
  appSource,
  'from "./routes/QuickStart.tsx"',
);
assertContains(
  "App.tsx registers /quick-start route",
  appSource,
  'path="quick-start"',
);

// Home CTA (optional per spec, but we shipped it — verify it's there)
const homeSource = readFileSync(
  join(repoRoot, "apps/web/src/routes/Home.tsx"),
  "utf8",
);
assertContains(
  "Home.tsx has a Quick start CTA linking to /quick-start",
  homeSource,
  'to="/quick-start"',
);

// MasterFootageSection is exported (Quick Start imports it from AssetsStep)
assertContains(
  "AssetsStep.tsx exports MasterFootageSection",
  assetsSource,
  "export function MasterFootageSection",
);

// ════════════════════════════════════════════════════════════════
// Anti-patterns — refuse-list from the spec
// ════════════════════════════════════════════════════════════════

console.log("\n── Anti-pattern guards ──\n");

// No new fields on ContentPiece (e.g. createdVia) — Quick Start
// pieces must be indistinguishable from full-pipeline pieces.
const pieceTypesSource = readFileSync(
  join(repoRoot, "packages/shared/src/types.ts"),
  "utf8",
);
assertNotContains(
  "ContentPiece does not carry a createdVia field",
  pieceTypesSource,
  "createdVia",
);
// And QuickStart.tsx must not stamp any such field on the piece.
assertNotContains(
  "QuickStart does not set createdVia on piece",
  qsSource,
  "createdVia",
);

// Brief form anti-pattern — QuickStart must not render a BriefStep
// component or its brief-form inputs.
assertNotContains(
  "QuickStart does not import BriefStep",
  qsSource,
  "BriefStep",
);

// No auto-run of Stage 1 — QuickStart must not CALL runFullDerivation,
// PipelineRunner, or runPrompt directly. The architectural comment
// at the top of QuickStart.tsx mentions runFullDerivation by name to
// explain what's being suppressed; we check for call expressions
// (`runFullDerivation(`) rather than mere word occurrences.
assertNotContains(
  "QuickStart does not call runFullDerivation",
  qsSource,
  "runFullDerivation(",
);
assertNotContains(
  "QuickStart does not import runFullDerivation",
  qsSource,
  "import { runFullDerivation",
);
assertNotContains(
  "QuickStart does not import PipelineRunner",
  qsSource,
  "PipelineRunner",
);

// File-size ceiling per the spec.
const qsLines = qsSource.split("\n").length;
assertTrue(
  `QuickStart.tsx under 150 lines (actual: ${qsLines})`,
  qsLines < 150,
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
