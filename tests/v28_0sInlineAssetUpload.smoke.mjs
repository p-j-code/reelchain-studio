// tests/v28_0sInlineAssetUpload.smoke.mjs
//
// v0.28.0s — Inline pane asset upload in Assembly's edit-in-place.
//
// User asked: "also can we have the upload option there as will as
// the assets it they are not uploaded."
//
// What this smoke test locks in:
//
//   1. InlinePaneAssetSlot module shape — exports the component,
//      branches correctly on vs.kind, embeds <PaneAssetUpload>
//      verbatim for the four asset kinds (so the upload UX in
//      AssembleStep is identical to AssetsStep — no divergent
//      copy-pasted version).
//
//   2. SceneCard threads the new optional assetUploadContext prop
//      down to all three PaneControls (primary, secondary, tertiary),
//      and PaneControls renders <InlinePaneAssetSlot> only when the
//      context is present. The whole feature is opt-in: when
//      assetUploadContext is omitted, render path is byte-identical
//      to v0.28.0r.
//
//   3. AssembleStep PASSES assetUploadContext with pieceId +
//      hasMaster correctly derived from the live piece.
//
//   4. StoryboardStep does NOT pass assetUploadContext — preserving
//      the v0.28.0p contract that Storyboard's asset uploads happen
//      in AssetsStep.
//
//   5. Master-video edge cases: hasMaster=true → "uses master" note;
//      hasMaster=false → InlineMasterUpload picker. The picker calls
//      setMasterFootage with the same payload shape AssetsStep uses
//      (matching fileMeta keys) so the renderer / export pipeline
//      treats inline-uploaded master identically.
//
// Run: tsx tests/v28_0sInlineAssetUpload.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync, existsSync } from "node:fs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let passes = 0;
let failures = 0;
function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}
function check(name, cond, detail = "") {
  if (cond) pass(name);
  else fail(`${name}${detail ? " — " + detail : ""}`);
}

// ── 1. InlinePaneAssetSlot module shape ─────────────────────────────

const slotPath = join(
  repoRoot,
  "apps/web/src/components/ui/InlinePaneAssetSlot.tsx",
);
check("InlinePaneAssetSlot.tsx exists", existsSync(slotPath));

const slotSrc = readFileSync(slotPath, "utf8");

check(
  "InlinePaneAssetSlot is exported",
  /export\s+function\s+InlinePaneAssetSlot\s*\(/.test(slotSrc),
);

// Branches on vs.kind exhaustively.
check(
  "kind branch: ai_image / stock_image / ai_video / stock_video → PaneAssetUpload",
  /vs\.kind\s*===\s*"ai_image"[\s\S]*?vs\.kind\s*===\s*"stock_image"[\s\S]*?vs\.kind\s*===\s*"ai_video"[\s\S]*?vs\.kind\s*===\s*"stock_video"[\s\S]*?<PaneAssetUpload\b/.test(
    slotSrc,
  ),
);
check(
  "kind branch: master_video splits on hasMaster",
  /vs\.kind\s*===\s*"master_video"[\s\S]*?if\s*\(\s*hasMaster\s*\)/.test(
    slotSrc,
  ),
);
check(
  "kind branch: master_video missing → InlineMasterUpload",
  /<InlineMasterUpload\b/.test(slotSrc),
);

// Imports the canonical PaneAssetUpload (not a copy-paste reimpl).
check(
  "imports PaneAssetUpload from canonical path",
  /import\s*\{\s*PaneAssetUpload\s*\}\s*from\s*"\.\/PaneAssetUpload\.tsx"/.test(
    slotSrc,
  ),
);

// InlineMasterUpload writes to setMasterFootage with the same
// fileMeta shape AssetsStep writes — proves the inline path is
// store-equivalent.
check(
  "InlineMasterUpload calls setMasterFootage",
  /setMasterFootage\s*\(\s*\{[\s\S]*?fileRef[\s\S]*?fileMeta[\s\S]*?\}\s*\)/.test(
    slotSrc,
  ),
);
const fileMetaKeys = [
  "name:",
  "type:",
  "sizeBytes:",
  "width:",
  "height:",
  "durationMs:",
];
for (const k of fileMetaKeys) {
  check(
    `InlineMasterUpload fileMeta payload includes ${k}`,
    slotSrc.includes(k),
  );
}

// File-size + type guards parallel AssetsStep's MasterFootageSection.
check(
  "InlineMasterUpload rejects non-video files",
  /file\.type\.startsWith\(\s*"video\/"\s*\)/.test(slotSrc),
);
check(
  "InlineMasterUpload enforces 500MB cap (matches AssetsStep MAX_VIDEO_BYTES)",
  /500\s*\*\s*1024\s*\*\s*1024/.test(slotSrc),
);

// ── 2. SceneCard threads the new prop ────────────────────────────────

const sceneCardSrc = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);

// SceneCard exposes the optional assetUploadContext prop.
check(
  "SceneCard signature declares optional assetUploadContext",
  /assetUploadContext\?\s*:\s*\{\s*pieceId:\s*string;\s*hasMaster:\s*boolean;\s*\}/.test(
    sceneCardSrc,
  ),
);

// SceneCard imports InlinePaneAssetSlot.
check(
  "SceneCard imports InlinePaneAssetSlot",
  /import\s*\{\s*InlinePaneAssetSlot\s*\}\s*from\s*"\.\/InlinePaneAssetSlot\.tsx"/.test(
    sceneCardSrc,
  ),
);

// All three PaneControls instances forward assetUploadContext.
const paneControlsCalls = [
  ...sceneCardSrc.matchAll(/<PaneControls\b([\s\S]*?)\/>/g),
];
check(
  "SceneCard renders three PaneControls (primary/secondary/tertiary)",
  paneControlsCalls.length === 3,
);
for (const [i, m] of paneControlsCalls.entries()) {
  const block = m[1];
  check(
    `PaneControls call #${i + 1} forwards assetUploadContext`,
    /assetUploadContext=\{assetUploadContext\}/.test(block),
  );
  check(
    `PaneControls call #${i + 1} forwards pane`,
    /\bpane="(primary|secondary|tertiary)"/.test(block),
  );
}

// PaneControls signature accepts pane + assetUploadContext.
check(
  "PaneControls accepts pane prop",
  /function\s+PaneControls\s*\(\s*\{[\s\S]*?pane,[\s\S]*?\}/.test(sceneCardSrc),
);
check(
  "PaneControls accepts optional assetUploadContext prop",
  /assetUploadContext\?\s*:\s*\{[\s\S]*?pieceId:\s*string;[\s\S]*?hasMaster:\s*boolean;[\s\S]*?\};/.test(
    sceneCardSrc,
  ),
);

// PaneControls renders <InlinePaneAssetSlot> conditionally on the
// context. The conditional gate is what makes the feature opt-in
// (Storyboard renders the same SceneCard but without uploads).
check(
  "PaneControls renders <InlinePaneAssetSlot> only when assetUploadContext is set",
  /assetUploadContext\s*\?\s*\(\s*<InlinePaneAssetSlot\b/.test(sceneCardSrc),
);

// ── 3. AssembleStep wires assetUploadContext from live piece ────────

const assembleSrc = readFileSync(
  join(repoRoot, "apps/web/src/steps/assemble/EditPaneTabs.tsx"),
  "utf8",
);

check(
  "AssembleStep passes assetUploadContext to <SceneCard/>",
  /<SceneCard\b[\s\S]*?assetUploadContext=\{[\s\S]*?\}\s*[\s\S]*?\/>/.test(
    assembleSrc,
  ),
);
check(
  "AssembleStep derives pieceId from the live piece",
  /assetUploadContext=\{\s*\{[\s\S]*?pieceId:\s*piece\.id/.test(assembleSrc),
);
check(
  "AssembleStep derives hasMaster from piece.masterFootage",
  /hasMaster:\s*!!piece\.masterFootage/.test(assembleSrc),
);

// ── 4. StoryboardStep stays opt-OUT ──────────────────────────────────

const storyboardSrc = readFileSync(
  join(repoRoot, "apps/web/src/steps/StoryboardStep.tsx"),
  "utf8",
);

// StoryboardStep renders <SceneCard /> but must NOT pass
// assetUploadContext — keeping its asset-upload behavior in
// AssetsStep (v0.28.0p contract).
check(
  "StoryboardStep renders <SceneCard/>",
  /<SceneCard\b/.test(storyboardSrc),
);
check(
  "StoryboardStep does NOT pass assetUploadContext (preserves AssetsStep-only uploads)",
  !/<SceneCard\b[\s\S]*?assetUploadContext=/.test(storyboardSrc),
);

// And the v0.28.0r extraction-parity invariants still hold —
// re-asserted here defensively in case a future refactor moves
// inline definitions back into Storyboard.
const forbiddenInStoryboard = [
  /^const\s+COMPOSITION_OPTIONS\b/m,
  /^const\s+KIND_OPTIONS\b/m,
  /^function\s+SceneCard\s*\(/m,
  /^function\s+PaneControls\s*\(/m,
];
for (const re of forbiddenInStoryboard) {
  check(
    `Storyboard does not redeclare ${re.source.replace(/\\\\/g, "")}`,
    !re.test(storyboardSrc),
  );
}

// ── 5. v0.28.0r contracts still hold ─────────────────────────────────

// Navigator + four wrappers + onReady consume — these must survive
// every Assembly-side change.
const navMod = await import(
  join(repoRoot, "apps/web/src/components/ui/AssemblySceneNavigator.tsx")
);
check(
  "buildSceneNavigatorEntries still exported",
  typeof navMod.buildSceneNavigatorEntries === "function",
);

function extractUseCallbackBody(src, name) {
  const re = new RegExp(
    `${name}\\s*=\\s*useCallback\\(([\\s\\S]+?)\\}\\s*,\\s*\\[`,
    "m",
  );
  const m = src.match(re);
  return m ? m[1] : null;
}

const handlerSpecs = [
  ["handlePatchSelectedComposition", "patchSceneComposition"],
  ["handlePatchSelectedPane", "patchScenePane"],
  ["handlePatchSelectedTweak", "patchScene"],
  ["handlePatchSelectedCaption", "patchSceneCaptionOverrides"],
];
for (const [handler, action] of handlerSpecs) {
  const body = extractUseCallbackBody(assembleSrc, handler);
  check(`${handler} wrapper still exists`, body !== null);
  if (body) {
    const snapIdx = body.search(
      /pendingResumeSecRef\.current\s*=\s*currentTimeStore\.get\(\)/,
    );
    const callIdx = body.search(new RegExp(`\\b${action}\\s*\\(`));
    check(
      `${handler} still snapshots currentTime before ${action}`,
      snapIdx !== -1 && callIdx !== -1 && snapIdx < callIdx,
    );
  }
}

check(
  "ReelPreview onReady still consumes pendingResumeSecRef",
  /pendingResumeSecRef\.current\b[\s\S]{0,400}h\.seekTo/.test(assembleSrc),
);

// ── Summary ────────────────────────────────────────────────────────
console.log("\n──────────── Summary ────────────");
console.log(`Total assertions: ${passes + failures}`);
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
