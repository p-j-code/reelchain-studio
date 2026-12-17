// tests/v31_0sWorkerMasterCloneSync.smoke.mjs
//
// v0.31.0-s-worker-master-clone-sync — regression fence for the
// export-worker PAGE_HOOK_SCRIPT.
//
// The bug
// ───────
// In split / pip / overlay compositions where one pane is master_video,
// compositionRenderer emits a separate <video class="pane-media"> whose
// src equals ctx.masterVideoUrl. This is a visual CLONE of the master
// timeline — its currentTime must track master.currentTime so the
// pixels stay in lockstep with the muxed audio (read from master at
// global t) and the baked captions (frozen at global t via
// getAnimations).
//
// Pre-fix, the PAGE_HOOK_SCRIPT's setTime Phase 4 filtered out only
// `v === master` and seeked the rest to scene-local time
// `(t - sceneStart) % duration`. Master clones — separate DOM nodes
// with the same src — passed that filter and got scene-local
// treatment, clobbering the canonical player script's master.seeked
// listener (which had correctly snapped them to master.currentTime
// during Phase 1).
//
// User-visible symptom: in a split_horizontal scene starting at 10s,
// at global t=12s the audio plays master[12s], captions render scene's
// reveal beat, but the visible clone pane shows master[2s].
//
// The fix
// ───────
// Phase 4 was split into two groups, identified by the same src
// comparison the canonical player script's isMasterClone helper uses
// (apps/web/src/lib/bakePlayerScript.ts:249-252):
//   - Master clones → snap to master.currentTime
//   - Other pane videos (ai_video / stock_video) → keep scene-local
//
// What this test asserts
// ──────────────────────
// Static-shape regression fence — does NOT spin up Playwright / a real
// browser / a real worker. The PAGE_HOOK_SCRIPT is a template string
// in apps/export-worker/src/exportReel.ts; this test reads that file,
// extracts the script, and asserts the post-fix discrimination is
// present:
//
//   1. An isMasterClone() helper exists inside the script, comparing
//      master.src / master.currentSrc to candidate video src.
//   2. Phase 4 partitions videos into clones vs others.
//   3. Clones get seeked to master.currentTime (NOT scene-local).
//   4. Non-clone pane videos still get scene-local treatment.
//   5. The page-level master (`v === master`) stays excluded from
//      both groups.
//
// Catching this kind of regression statically is enough because the
// post-fix shape is structurally distinct from the pre-fix shape — no
// refactor of the fix can preserve the pre-fix bug without also
// failing one of the assertions below.

import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

// v0.38-phaseC1 — the monolithic apps/export-worker/src/exportReel.ts
// was decomposed into apps/export-worker/src/exportReel/* (10 files).
// The shim at apps/export-worker/src/exportReel.ts is now ~19 lines.
// This smoke pre-dates the decomposition and reads exportReel.ts as
// one big string to grep substrings in. The helper below returns the
// concatenation of (the shim + every file under exportReel/) so all
// existing substring assertions resolve regardless of which module
// the substring landed in post-C1. Call sites switch from
// `__c1ReadWorker(exportReelPath)` to
// `__c1ReadWorker(exportReelPath)`.
import { readdirSync as __readdirSync } from "node:fs";

function __c1ReadWorker(p) {
  const isExportReel =
    typeof p === "string" &&
    (p.endsWith("/apps/export-worker/src/exportReel.ts") ||
      p.endsWith("\\apps\\export-worker\\src\\exportReel.ts"));
  if (!isExportReel) return readFileSync(p, "utf8");
  // Resolve the exportReel/ directory relative to the path the test
  // was about to read — that's the per-test repoRoot the harness
  // computed, so this works without re-deriving it.
  const dir = p.replace(/exportReel\.ts$/, "exportReel");
  const parts = [readFileSync(p, "utf8")];
  for (const name of __readdirSync(dir)) {
    parts.push(readFileSync(dir + "/" + name, "utf8"));
  }
  return parts.join("\n\n");
}


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const NAME = path.basename(__filename, ".smoke.mjs");

const repoRoot = path.resolve(__dirname, "..");
const exportReelPath = path.join(
  repoRoot,
  "apps",
  "export-worker",
  "src",
  "exportReel.ts",
);

const src = await fs.readFile(exportReelPath, "utf8");

// ── Extract the PAGE_HOOK_SCRIPT template-literal body ───────────────
//
// Shape in source:
//   const PAGE_HOOK_SCRIPT = `
//   (function installExportWorkerHook() { ... })();
//   `;
//
// The body is everything between the two backticks.
const headerMatch = src.match(/const\s+PAGE_HOOK_SCRIPT\s*=\s*`/);
assert.ok(
  headerMatch,
  "exportReel.ts: could not find `const PAGE_HOOK_SCRIPT = \\`` declaration. " +
    "Has the export-worker hook been renamed or moved?",
);
const startIdx = headerMatch.index + headerMatch[0].length;
const endIdx = src.indexOf("`;", startIdx);
assert.ok(
  endIdx > startIdx,
  "exportReel.ts: could not find closing backtick for PAGE_HOOK_SCRIPT.",
);
const hookScript = src.slice(startIdx, endIdx);

assert.ok(
  hookScript.length > 1000,
  `PAGE_HOOK_SCRIPT body is suspiciously short (${hookScript.length} chars). ` +
    "Extraction probably went wrong.",
);

// ── Assertion 1 — isMasterClone helper exists in setTime ─────────────
//
// The helper must compare a candidate video's src/currentSrc against
// the master's. We tolerate small stylistic variations (single vs
// double quotes, helper-vs-inline) but require the substantive shape.
assert.match(
  hookScript,
  /function\s+isMasterClone\s*\(\s*v\s*\)\s*\{/,
  "PAGE_HOOK_SCRIPT: missing `function isMasterClone(v)` helper inside setTime. " +
    "This is the discrimination point that prevents Phase 4 from clobbering " +
    "master-clone sync.",
);

assert.match(
  hookScript,
  /master\.src\s*\|\|\s*master\.currentSrc/,
  "PAGE_HOOK_SCRIPT: isMasterClone must read `master.src || master.currentSrc` " +
    "to mirror the canonical player script's discrimination logic.",
);

assert.match(
  hookScript,
  /v\.src\s*===\s*ms\s*\|\|\s*v\.currentSrc\s*===\s*ms/,
  "PAGE_HOOK_SCRIPT: isMasterClone must src-compare both v.src and v.currentSrc " +
    "against master's source. The canonical player script checks both because " +
    "currentSrc lags src after a load.",
);

// ── Assertion 2 — Phase 4 partitions into clones vs others ───────────
//
// We're not picky about variable names, just the partition shape: two
// arrays populated by an isMasterClone branch.
assert.match(
  hookScript,
  /clones\s*=\s*\[\s*\]\s*;[\s\S]{0,200}others\s*=\s*\[\s*\]\s*;/,
  "PAGE_HOOK_SCRIPT: Phase 4 must declare `clones = []` and `others = []` " +
    "to partition videos. Found neither — Phase 4 may have reverted to the " +
    "pre-fix single-list filter.",
);

assert.match(
  hookScript,
  /if\s*\(\s*isMasterClone\s*\(\s*v\s*\)\s*\)\s*clones\.push\s*\(\s*v\s*\)/,
  "PAGE_HOOK_SCRIPT: Phase 4 must route isMasterClone candidates into `clones`. " +
    "Missing this branch means clones fall back to scene-local seeks.",
);

// ── Assertion 3 — Clones seek to master.currentTime ──────────────────
//
// The decisive behavioural assertion. Anywhere inside the clone
// mapping, the seek target must be master.currentTime — NOT a
// scene-local expression like `t - sceneStart`.
//
// We test by extracting the clone-promise body and asserting:
//   (a) it references master.currentTime
//   (b) it does NOT reference findSceneStartForNode (which is the
//       hallmark of scene-local seeking, applied only to `others`).
const cloneBlockMatch = hookScript.match(
  /var\s+clonePromises\s*=\s*clones\.map\(function\s*\(\s*v\s*\)\s*\{([\s\S]*?)\}\s*\)\s*;/,
);
assert.ok(
  cloneBlockMatch,
  "PAGE_HOOK_SCRIPT: could not locate `var clonePromises = clones.map(...)` " +
    "block. The fix's seek-clones-to-master step may have been removed.",
);
const cloneBlock = cloneBlockMatch[1];

assert.match(
  cloneBlock,
  /master\.currentTime/,
  "PAGE_HOOK_SCRIPT clonePromises block: must seek clones to master.currentTime. " +
    "If this assertion fails, clones are getting some other target time and the " +
    "preview / export desync bug is back.",
);

assert.ok(
  !/findSceneStartForNode/.test(cloneBlock),
  "PAGE_HOOK_SCRIPT clonePromises block: must NOT call findSceneStartForNode. " +
    "Clones share the master timeline; scene-local seeking is exactly the " +
    "pre-fix bug. findSceneStartForNode belongs in the `others` branch only.",
);

// ── Assertion 4 — Non-clone pane videos still get scene-local ────────
const othersBlockMatch = hookScript.match(
  /var\s+otherPromises\s*=\s*others\.map\(function\s*\(\s*v\s*\)\s*\{([\s\S]*?)\}\s*\)\s*;/,
);
assert.ok(
  othersBlockMatch,
  "PAGE_HOOK_SCRIPT: could not locate `var otherPromises = others.map(...)` " +
    "block. The non-clone seek path may have been removed.",
);
const othersBlock = othersBlockMatch[1];

assert.match(
  othersBlock,
  /findSceneStartForNode/,
  "PAGE_HOOK_SCRIPT otherPromises block: must call findSceneStartForNode to " +
    "derive scene-local time for ai_video / stock_video panes that should play " +
    "from 0 at scene activation.",
);

assert.match(
  othersBlock,
  /t\s*-\s*sceneStart/,
  "PAGE_HOOK_SCRIPT otherPromises block: must compute local time as " +
    "`t - sceneStart`. Without this, asset-clip panes that are meant to start " +
    "at 0 when their scene activates will be at the wrong frame.",
);

assert.match(
  othersBlock,
  /local\s*%\s*v\.duration|%\s*v\.duration/,
  "PAGE_HOOK_SCRIPT otherPromises block: must modulo by v.duration so asset " +
    "clips loop correctly when scene duration exceeds asset duration.",
);

// ── Assertion 5 — Master itself stays excluded from both groups ──────
//
// Phase 1 already seeks master directly; including it in Phase 4 would
// re-seek it (no harm in practice but a code-shape smell). The fix's
// partition loop guards with `if (v === master) continue;`.
assert.match(
  hookScript,
  /if\s*\(\s*v\s*===\s*master\s*\)\s*continue\s*;/,
  "PAGE_HOOK_SCRIPT: Phase 4 partition loop must guard `if (v === master) " +
    "continue;` to keep the page-level master out of both groups. Phase 1 " +
    "is responsible for the master seek.",
);

// ── Assertion 6 — Pre-fix shape is genuinely gone ────────────────────
//
// The pre-fix code had a single `nonMaster` filter feeding scene-local
// seeks to every non-master video. Make sure no remnant of that shape
// survived the refactor.
assert.ok(
  !/var\s+nonMaster\s*=\s*vids\.filter\s*\(\s*function\s*\(\s*v\s*\)\s*\{\s*return\s+v\s*!==\s*master\s*;\s*\}\s*\)\s*;/.test(
    hookScript,
  ),
  "PAGE_HOOK_SCRIPT: the pre-fix `var nonMaster = vids.filter(v => v !== master)` " +
    "shape is still present. The fix should have replaced this with the clones / " +
    "others partition. Did a merge re-introduce the bug?",
);

// ── Sanity — Phase 4 still ends by Promise.all'ing both groups ───────
assert.match(
  hookScript,
  /Promise\.all\s*\(\s*clonePromises\.concat\s*\(\s*otherPromises\s*\)\s*\)/,
  "PAGE_HOOK_SCRIPT: Phase 4 must end with `Promise.all(clonePromises.concat(" +
    "otherPromises))` so setTime doesn't resolve until BOTH groups have committed " +
    "their seeks. Without this, Phase 5's screenshot can capture a half-seeked " +
    "frame.",
);

console.log(`${NAME}: PASS — PAGE_HOOK_SCRIPT setTime Phase 4 retains the clone vs other partition`);
