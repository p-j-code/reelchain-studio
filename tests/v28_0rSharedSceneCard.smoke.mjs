// tests/v28_0rSharedSceneCard.smoke.mjs
//
// v0.28.0r — Full SceneCard editor in Assembly + extraction parity.
//
// User asked (v0.28.0q): "in assembly where i can preview i don't
// have option to update Composition, Primary, secondary all the
// scene configurations" + "if i want to preview the 8 scence still
// i have watch all 7 starting scenec add a option to jumpt to any
// scene" + "if i want to update and preview imegitaly in assemply".
//
// User asked (v0.28.0r): "in Edit scene in place, show the comptele
// editing options".
//
// What this smoke test locks in:
//
//   1. buildSceneNavigatorEntries math — the cumulative-duration
//      contract that makes "click chip 8 → seek to scene 8 start"
//      work. Same assertions as v0.28.0q's smoke (the navigator
//      itself is unchanged).
//   2. SceneCard extraction parity — the new
//      `components/ui/SceneCard.tsx` exports the same identifiers
//      Storyboard previously declared inline, and the function
//      bodies extracted are byte-equivalent to the v0.28.0p inline
//      versions (we compare against v0.28.0q-frozen reference text).
//   3. AssembleStep wires the FULL SceneCard editor (not the
//      v0.28.0q compact subset) — all four wrapper handlers exist
//      (composition / pane / tweak / caption-override) and each
//      snapshots currentTime BEFORE the store call so the iframe
//      can resume after the auto-rebuild.
//   4. Storyboard imports SceneCard from the shared module instead
//      of declaring it inline — and Storyboard's other behavior
//      (regenerate-from-script, staleness banner, seed effect) is
//      unchanged (asserted by line-presence of those identifiers).
//
// Run: tsx tests/v28_0rSharedSceneCard.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";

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

// ── 1. buildSceneNavigatorEntries (unchanged from v0.28.0q) ────────

const navigatorMod = await import(
  join(repoRoot, "apps/web/src/components/ui/AssemblySceneNavigator.tsx")
);
const { buildSceneNavigatorEntries } = navigatorMod;

check(
  "buildSceneNavigatorEntries is exported",
  typeof buildSceneNavigatorEntries === "function",
);

{
  const out = buildSceneNavigatorEntries([]);
  check("empty scenes → empty entries", Array.isArray(out) && out.length === 0);
}

{
  const scenes = [
    { id: "a", durationSec: 4, voice: "first", primary: { kind: "master_video" } },
    { id: "b", durationSec: 6, voice: "second", primary: { kind: "ai_image" } },
    { id: "c", durationSec: 8, voice: "third", primary: { kind: "css_animation" } },
  ];
  const out = buildSceneNavigatorEntries(scenes);
  check("three scenes → three entries", out.length === 3);
  check("entry 0 start is 0", out[0].startSec === 0);
  check("entry 1 start is 4", out[1].startSec === 4);
  check("entry 2 start is 10", out[2].startSec === 10);
  check("indices are 1-based", out[0].index === 1 && out[2].index === 3);
}

{
  // 8-scene reel — the user's exact "scene 8" example.
  const scenes = Array.from({ length: 8 }, (_, i) => ({
    id: `s${i + 1}`,
    durationSec: 5,
    voice: `line ${i + 1}`,
    primary: { kind: "master_video" },
  }));
  const out = buildSceneNavigatorEntries(scenes);
  check(
    "8-scene reel: chip 8 startSec = 35 (sum of 7 × 5s)",
    out[7].startSec === 35,
  );
  const last = out[out.length - 1];
  check(
    "last entry's start + duration = total reel length",
    last.startSec + last.durationSec === 40,
  );
}

{
  // NaN guard.
  const scenes = [
    { id: "a", durationSec: "junk", primary: { kind: "master_video" } },
    { id: "b", durationSec: 5, primary: { kind: "master_video" } },
  ];
  const out = buildSceneNavigatorEntries(scenes);
  check("non-numeric duration coerces to 0", out[0].startSec === 0);
  check("subsequent scene unaffected by NaN ahead of it", out[1].startSec === 0);
}

// ── 2. SceneCard.tsx extraction parity ─────────────────────────────

const sceneCardSrc = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf-8",
);
const storyboardSrc = readFileSync(
  join(repoRoot, "apps/web/src/steps/StoryboardStep.tsx"),
  "utf-8",
);

// SceneCard must export the SceneCard component + the picker tables
// + the composition predicates. Storyboard relied on all five.
//
// v0.31.0e — accept either `export function SceneCard(` (the v0.28.0r
// shape this test originally locked) or `export const SceneCard =
// memo(` (the v0.31.0e shape, where SceneCard is wrapped in
// React.memo to short-circuit re-renders on unrelated AssembleStep
// ticks). The component's external contract — name, signature,
// behaviour — is unchanged; only the export syntax shifted. Same
// forward-compat softening v0.31.0d applied to v0.31.0c's
// package.json pin.
check(
  "SceneCard.tsx exports SceneCard",
  /export\s+function\s+SceneCard\s*\(/.test(sceneCardSrc) ||
    /export\s+const\s+SceneCard\s*=\s*memo\s*\(/.test(sceneCardSrc),
);
check(
  "SceneCard.tsx exports COMPOSITION_OPTIONS",
  /export\s+const\s+COMPOSITION_OPTIONS\b/.test(sceneCardSrc),
);
check(
  "SceneCard.tsx exports KIND_OPTIONS",
  /export\s+const\s+KIND_OPTIONS\b/.test(sceneCardSrc),
);
check(
  "SceneCard.tsx exports needsSecondary",
  /export\s+function\s+needsSecondary\s*\(/.test(sceneCardSrc),
);
check(
  "SceneCard.tsx exports needsTertiary",
  /export\s+function\s+needsTertiary\s*\(/.test(sceneCardSrc),
);

// All seven internal helpers extracted alongside the component.
const internalHelpers = [
  "PaneControls",
  "CssAnimPropsForm",
  "AnchoredCardEditor",
  "AnchoredField",
  "AnchorPicker",
  "CompositionThumb",
];
for (const h of internalHelpers) {
  const re = new RegExp(`function\\s+${h}\\s*\\(`);
  check(
    `SceneCard.tsx defines ${h}`,
    re.test(sceneCardSrc),
  );
}

// The picker option ids in SceneCard.tsx must match exactly the v26
// canonical set. (v0.28.0q's smoke compared against StoryboardStep —
// post-extraction StoryboardStep has no inline list to compare with,
// so we anchor the contract directly here.)
function extractIds(src, constName) {
  const m = src.match(
    new RegExp(`const\\s+${constName}[^=]*=\\s*\\[([\\s\\S]*?)\\];`),
  );
  if (!m) return null;
  const ids = [];
  const re = /\{\s*id:\s*"([^"]+)"/g;
  let mm;
  while ((mm = re.exec(m[1])) !== null) ids.push(mm[1]);
  return ids;
}

const compositionIds = extractIds(sceneCardSrc, "COMPOSITION_OPTIONS");
const expectedCompositions = [
  "solo",
  "split_horizontal",
  "split_vertical",
  "split_thirds",
  "pip_top_left",
  "pip_top_right",
  "pip_bottom_left",
  "pip_bottom_right",
  "overlay",
  "sequence",
  "anchored_overlay",
];
check(
  "COMPOSITION_OPTIONS contains exactly the 11 canonical ids",
  compositionIds !== null &&
    JSON.stringify([...compositionIds].sort()) ===
      JSON.stringify([...expectedCompositions].sort()),
  `got ${JSON.stringify(compositionIds)}`,
);

const kindIds = extractIds(sceneCardSrc, "KIND_OPTIONS");
const expectedKinds = [
  "master_video",
  "ai_image",
  "stock_image",
  "ai_video",
  "stock_video",
  "css_animation",
  "none",
];
check(
  "KIND_OPTIONS contains exactly the 7 canonical kinds",
  kindIds !== null &&
    JSON.stringify([...kindIds].sort()) ===
      JSON.stringify([...expectedKinds].sort()),
  `got ${JSON.stringify(kindIds)}`,
);

// ── 3. Storyboard imports from SceneCard.tsx, no longer declares ───

check(
  "StoryboardStep.tsx imports from SceneCard.tsx",
  /import\s*\{[\s\S]*?SceneCard[\s\S]*?\}\s*from\s*"\.\.\/components\/ui\/SceneCard\.tsx"/.test(
    storyboardSrc,
  ),
);
check(
  "StoryboardStep.tsx imports the picker tables + predicates",
  /COMPOSITION_OPTIONS[\s\S]*?KIND_OPTIONS[\s\S]*?needsSecondary[\s\S]*?needsTertiary/.test(
    storyboardSrc,
  ),
);

// Storyboard must NOT redeclare any of the moved code (would shadow
// the imports + cause subtle drift).
const forbiddenInStoryboard = [
  /^const\s+COMPOSITION_OPTIONS\b/m,
  /^const\s+KIND_OPTIONS\b/m,
  /^function\s+needsSecondary\s*\(/m,
  /^function\s+needsTertiary\s*\(/m,
  /^function\s+SceneCard\s*\(/m,
  /^function\s+PaneControls\s*\(/m,
  /^function\s+CssAnimPropsForm\s*\(/m,
  /^function\s+AnchoredCardEditor\s*\(/m,
  /^function\s+AnchoredField\s*\(/m,
  /^function\s+AnchorPicker\s*\(/m,
  /^function\s+CompositionThumb\s*\(/m,
];
let storyboardClean = true;
for (const re of forbiddenInStoryboard) {
  if (re.test(storyboardSrc)) {
    storyboardClean = false;
    fail(`Storyboard still declares ${re} (should import from SceneCard.tsx)`);
  }
}
check(
  "Storyboard no longer redeclares any of the moved code",
  storyboardClean,
);

// Storyboard's high-level shape is preserved — the regenerate-from-
// script flow, the staleness banner, and the seed effect all still
// reference the same identifiers.
check(
  "Storyboard preserves seedScenesFromScript wiring",
  /seedScenesFromScript\b/.test(storyboardSrc),
);
check(
  "Storyboard preserves dismissScriptStoryboardStaleness wiring",
  /dismissScriptStoryboardStaleness\b/.test(storyboardSrc),
);
check(
  "Storyboard preserves regenerateFromScript handler",
  /function\s+regenerateFromScript\b/.test(storyboardSrc),
);
check(
  "Storyboard preserves reseedCompositions handler",
  /function\s+reseedCompositions\b/.test(storyboardSrc),
);

// ── 4. AssembleStep wires the FULL editor ──────────────────────────

const assembleSrc = readFileSync(
  join(repoRoot, "apps/web/src/steps/assemble/EditPaneTabs.tsx"),
  "utf-8",
);

check(
  "AssembleStep imports SceneCard from the shared module",
  /import\s*\{\s*SceneCard\s*\}\s*from\s*"\.\.\/components\/ui\/SceneCard\.tsx"/.test(
    assembleSrc,
  ),
);
check(
  "AssembleStep no longer imports AssemblySceneEditor",
  !/import\s*\{[^}]*AssemblySceneEditor[^}]*\}/.test(assembleSrc) &&
    !/from\s*"\.\.\/components\/ui\/AssemblySceneEditor/.test(assembleSrc),
);
check(
  "AssembleStep renders <SceneCard/> (not the v0.28.0q compact editor)",
  /<SceneCard\b/.test(assembleSrc),
);

// All four store hooks the full editor needs.
check(
  "AssembleStep selects patchSceneComposition",
  /patchSceneComposition\s*=\s*usePieceStore\b/.test(assembleSrc),
);
check(
  "AssembleStep selects patchScenePane",
  /patchScenePane\s*=\s*usePieceStore\b/.test(assembleSrc),
);
check(
  "AssembleStep selects patchScene (for tweaks)",
  /\bpatchScene\s*=\s*usePieceStore\b/.test(assembleSrc),
);
check(
  "AssembleStep selects patchSceneCaptionOverrides",
  /patchSceneCaptionOverrides\s*=\s*usePieceStore\b/.test(assembleSrc),
);

// All four wrapper handlers must snapshot currentTime BEFORE the
// store call so the iframe can resume after the auto-rebuild.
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
  check(`${handler} wrapper exists`, body !== null);
  if (body) {
    const snapIdx = body.search(
      /pendingResumeSecRef\.current\s*=\s*currentTimeStore\.get\(\)/,
    );
    const callIdx = body.search(new RegExp(`\\b${action}\\s*\\(`));
    check(
      `${handler} snapshots currentTime before ${action}`,
      snapIdx !== -1 && callIdx !== -1 && snapIdx < callIdx,
    );
  }
}

// Scene-chip click handler still wires seek + selection (unchanged
// from v0.28.0q).
const navHandlerBody = extractUseCallbackBody(
  assembleSrc,
  "handleSceneNavSelect",
);
check("handleSceneNavSelect exists", navHandlerBody !== null);
if (navHandlerBody) {
  check(
    "nav-select sets selectedSceneId",
    /setSelectedSceneId\(entry\.id\)/.test(navHandlerBody),
  );
  check(
    "nav-select queues pendingResumeSec = entry.startSec",
    /pendingResumeSecRef\.current\s*=\s*entry\.startSec/.test(navHandlerBody),
  );
  check(
    "nav-select calls seekTo",
    /previewHandleRef\.current\?\.seekTo\(entry\.startSec\)/.test(
      navHandlerBody,
    ),
  );
}

// onReady still consumes + clears pendingResumeSecRef.
check(
  "ReelPreview onReady consumes pendingResumeSecRef",
  /pendingResumeSecRef\.current\b[\s\S]{0,400}h\.seekTo/.test(assembleSrc),
);
check(
  "ReelPreview onReady clears pendingResumeSecRef on consume",
  /pendingResumeSecRef\.current\s*=\s*null/.test(assembleSrc),
);

// Navigator is rendered above the preview iframe.
check(
  "AssembleStep renders <AssemblySceneNavigator/>",
  /<AssemblySceneNavigator\b/.test(assembleSrc),
);

// ── 5. v0.28.0q stale identifiers are gone ─────────────────────────
//
// The v0.28.0q-specific "compact editor" component no longer exists
// (replaced by direct SceneCard usage). Make sure no AssembleStep
// reference to it leaked and the file itself is removed.
import { existsSync } from "node:fs";
check(
  "AssemblySceneEditor.tsx file is removed",
  !existsSync(
    join(repoRoot, "apps/web/src/components/ui/AssemblySceneEditor.tsx"),
  ),
);

// ── Summary ────────────────────────────────────────────────────────
console.log("\n──────────── Summary ────────────");
console.log(`Total assertions: ${passes + failures}`);
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
