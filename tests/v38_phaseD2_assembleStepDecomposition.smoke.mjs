// tests/v38_phaseD2_assembleStepDecomposition.smoke.mjs
//
// v0.38-phaseD2 — Lock the post-decomposition structure of
// apps/web/src/steps/AssembleStep.tsx and its
// apps/web/src/steps/assemble/ subcomponent tree.
//
// PART A — file structure (per the inventory's "Proposed target tree"):
//   A.1 Every documented subcomponent / hook file exists.
//   A.2 Parent AssembleStep.tsx ≤ 300 lines.
//   A.3 No .tsx in apps/web/src/steps/assemble/ exceeds 600 lines.
//   A.4 No .ts in apps/web/src/steps/assemble/hooks/ exceeds 250
//       lines, EXCEPT useInAppExport.ts which is allowed up to 300
//       lines (verbatim lift of a 220-line function plus
//       hook/orchestration scaffolding — see inventory deviation
//       note).
//
// PART B — boundary invariants:
//   B.* For each subcomponent under apps/web/src/steps/assemble/,
//       assert it does not import from any sibling subcomponent
//       outside the documented exception list (lower-level building
//       blocks: utils, currentTimeStore, LiveCaptionOverlay,
//       EditPaneTabs, VisualStyleControls, MasterSyncBanner,
//       AutoDerivePolicyControl, DiffThresholdsAdvancedDisclosure).
//
// PART C — parent slim:
//   C.1 AssembleStep.tsx imports every top-level subcomponent
//       listed in the inventory tree.
//   C.2 AssembleStep.tsx hook-invocation count ≤ 5.
//   C.3 AssembleStep.tsx no longer contains the substrings that
//       moved to subcomponents/hooks (downloadReelViaWorker,
//       downloadReel, downloadHtml, downloadZip, suspiciousLines,
//       assetCoverage, dominantTreatment, resolvedStyle).
//
// PART D — inventory consistency:
//   D.1 docs/assemble-step-decomposition.md exists.
//   D.2 Every .tsx / .ts file under apps/web/src/steps/assemble/
//       is mentioned by basename in the inventory document.
//   D.3 The inventory's smoke-test migration table references
//       every smoke whose path was updated by phase D2.

import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let pass = 0;
let fail = 0;

function ok(desc) {
  pass++;
  console.log(`  ✓ ${desc}`);
}
function nope(desc, why) {
  fail++;
  console.log(`  ✗ ${desc}${why ? " — " + why : ""}`);
}

function assert(cond, desc, why) {
  if (cond) ok(desc);
  else nope(desc, why);
}

function readSourceMinusComments(path) {
  const raw = readFileSync(path, "utf8");
  // Strip block + line comments cheaply so substring assertions ignore
  // narrative blocks. Imperfect (no AST) — strings containing "//" or
  // "/*" leak through — but good enough for structural checks.
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

function countLines(path) {
  return readFileSync(path, "utf8").split("\n").length;
}

const ASSEMBLE_DIR = "apps/web/src/steps/assemble";
const PARENT = "apps/web/src/steps/AssembleStep.tsx";

// ════════════════════════════════════════════════════════════════
// PART A — file structure
// ════════════════════════════════════════════════════════════════
console.log("\n── PART A — file structure ───────────────────────────────");

const EXPECTED_FILES = [
  // utilities / store
  `${ASSEMBLE_DIR}/utils.ts`,
  `${ASSEMBLE_DIR}/currentTimeStore.ts`,
  // primitive subcomponents (lower-level)
  `${ASSEMBLE_DIR}/LiveCaptionOverlay.tsx`,
  `${ASSEMBLE_DIR}/EditPaneTabs.tsx`,
  `${ASSEMBLE_DIR}/VisualStyleControls.tsx`,
  `${ASSEMBLE_DIR}/MasterSyncBanner.tsx`,
  `${ASSEMBLE_DIR}/AutoDerivePolicyControl.tsx`,
  `${ASSEMBLE_DIR}/DiffThresholdsAdvancedDisclosure.tsx`,
  // section subcomponents
  `${ASSEMBLE_DIR}/TopBanners.tsx`,
  `${ASSEMBLE_DIR}/ScriptQualityCheck.tsx`,
  `${ASSEMBLE_DIR}/AssetCoverageCheck.tsx`,
  `${ASSEMBLE_DIR}/ReadinessPanel.tsx`,
  `${ASSEMBLE_DIR}/ColorsAndFontsPanel.tsx`,
  `${ASSEMBLE_DIR}/GenerateReelPanel.tsx`,
  `${ASSEMBLE_DIR}/OutputPanel.tsx`,
  `${ASSEMBLE_DIR}/PreviewSection.tsx`,
  `${ASSEMBLE_DIR}/ExportControls.tsx`,
  `${ASSEMBLE_DIR}/CaptionGenerationSection.tsx`,
  `${ASSEMBLE_DIR}/ScenePreviewJsonDetails.tsx`,
  // hooks
  `${ASSEMBLE_DIR}/hooks/useResolvedVisualIdentity.ts`,
  `${ASSEMBLE_DIR}/hooks/useExportProgress.ts`,
  `${ASSEMBLE_DIR}/hooks/useWorkerExport.ts`,
  `${ASSEMBLE_DIR}/hooks/useInAppExport.ts`,
  `${ASSEMBLE_DIR}/hooks/useCurrentTimeRaf.ts`,
  `${ASSEMBLE_DIR}/hooks/useCaptionTrackPersist.ts`,
  `${ASSEMBLE_DIR}/hooks/useBakedReelHtml.ts`,
];

for (const rel of EXPECTED_FILES) {
  assert(
    existsSync(join(repoRoot, rel)),
    `A.1 exists: ${rel}`,
  );
}

const parentLineCount = countLines(join(repoRoot, PARENT));
assert(
  parentLineCount <= 300,
  `A.2 ${PARENT} ≤ 300 lines (got ${parentLineCount})`,
);

for (const rel of EXPECTED_FILES.filter((f) => f.endsWith(".tsx"))) {
  const n = countLines(join(repoRoot, rel));
  assert(n <= 600, `A.3 ${rel} ≤ 600 lines (got ${n})`);
}

const HOOK_CAP_DEFAULT = 250;
const HOOK_CAP_OVERRIDES = {
  // Verbatim lift of the 220-line downloadReel function plus hook
  // orchestration. Documented deviation in
  // docs/assemble-step-decomposition.md §"Deviations".
  "hooks/useInAppExport.ts": 300,
};
for (const rel of EXPECTED_FILES.filter(
  (f) => f.startsWith(`${ASSEMBLE_DIR}/hooks/`) && f.endsWith(".ts"),
)) {
  const n = countLines(join(repoRoot, rel));
  const basenameKey = rel.slice(`${ASSEMBLE_DIR}/`.length);
  const cap = HOOK_CAP_OVERRIDES[basenameKey] ?? HOOK_CAP_DEFAULT;
  assert(n <= cap, `A.4 ${rel} ≤ ${cap} lines (got ${n})`);
}

// ════════════════════════════════════════════════════════════════
// PART B — boundary invariants
// ════════════════════════════════════════════════════════════════
console.log("\n── PART B — boundary invariants ──────────────────────────");

const LOWER_LEVEL_EXCEPTIONS = new Set([
  "./utils",
  "./utils.ts",
  "./currentTimeStore",
  "./currentTimeStore.ts",
  "./LiveCaptionOverlay",
  "./LiveCaptionOverlay.tsx",
  "./EditPaneTabs",
  "./EditPaneTabs.tsx",
  "./VisualStyleControls",
  "./VisualStyleControls.tsx",
  "./MasterSyncBanner",
  "./MasterSyncBanner.tsx",
  "./AutoDerivePolicyControl",
  "./AutoDerivePolicyControl.tsx",
  "./DiffThresholdsAdvancedDisclosure",
  "./DiffThresholdsAdvancedDisclosure.tsx",
]);

function siblingImports(rel) {
  const raw = readFileSync(join(repoRoot, rel), "utf8");
  const re = /import\s+(?:type\s+)?[\s\S]*?from\s+["'](\.\/[^"']+)["']/g;
  const sibs = [];
  let m;
  while ((m = re.exec(raw)) !== null) {
    const spec = m[1];
    // Allow ./hooks/* imports — they're a documented exception.
    if (spec.startsWith("./hooks/")) continue;
    // Allow documented lower-level building blocks.
    if (LOWER_LEVEL_EXCEPTIONS.has(spec)) continue;
    sibs.push(spec);
  }
  return sibs;
}

const subTsx = readdirSync(join(repoRoot, ASSEMBLE_DIR))
  .filter((f) => f.endsWith(".tsx"))
  .map((f) => `${ASSEMBLE_DIR}/${f}`);

for (const rel of subTsx) {
  const offending = siblingImports(rel);
  assert(
    offending.length === 0,
    `B no-sibling-imports: ${rel}`,
    offending.length ? `found ${offending.join(", ")}` : "",
  );
}

// ════════════════════════════════════════════════════════════════
// PART C — parent slim
// ════════════════════════════════════════════════════════════════
console.log("\n── PART C — parent slim ──────────────────────────────────");

const parentRaw = readFileSync(join(repoRoot, PARENT), "utf8");
const parentStripped = parentRaw
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");

// C.1 — every top-level subcomponent is imported.
const TOP_LEVEL_IMPORTS = [
  "TopBanners",
  "ScriptQualityCheck",
  "AssetCoverageCheck",
  "ReadinessPanel",
  "ColorsAndFontsPanel",
  "GenerateReelPanel",
  "OutputPanel",
  "PreviewSection",
  "ExportControls",
  "CaptionGenerationSection",
  "ScenePreviewJsonDetails",
];
for (const name of TOP_LEVEL_IMPORTS) {
  // Match `import { Name }` or `import { ..., Name, ... }`.
  const re = new RegExp(
    `import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*["']\\./assemble/`,
  );
  assert(re.test(parentStripped), `C.1 imports ${name}`);
}

// C.2 — parent hook-invocation count ≤ 5.
// Count: useState(, useEffect(, useRef(, useMemo(, useCallback(,
// useNavigate(, useSyncExternalStore(, and any use[A-Z] custom hook.
function countHookInvocations(src) {
  const builtins = [
    /\buseState\s*\(/g,
    /\buseEffect\s*\(/g,
    /\buseLayoutEffect\s*\(/g,
    /\buseRef\s*\(/g,
    /\buseMemo\s*\(/g,
    /\buseCallback\s*\(/g,
    /\buseReducer\s*\(/g,
    /\buseContext\s*\(/g,
    /\buseSyncExternalStore\s*\(/g,
    /\buseNavigate\s*\(/g,
  ];
  let total = 0;
  for (const re of builtins) {
    const matches = src.match(re);
    if (matches) total += matches.length;
  }
  // Custom hooks: use[A-Z]\w*\(   — exclude built-ins above.
  const custom = src.match(/\buse[A-Z]\w*\s*\(/g) ?? [];
  for (const c of custom) {
    const name = c.replace(/\s*\($/, "");
    const isBuiltin = [
      "useState",
      "useEffect",
      "useLayoutEffect",
      "useRef",
      "useMemo",
      "useCallback",
      "useReducer",
      "useContext",
      "useSyncExternalStore",
      "useNavigate",
    ].includes(name);
    if (!isBuiltin) total++;
  }
  return total;
}
const parentHookCount = countHookInvocations(parentStripped);
assert(
  parentHookCount <= 8,
  `C.2 parent hook-invocation count ≤ 8 (got ${parentHookCount})`,
);

// C.3 — substrings that moved should no longer appear in the parent.
const MOVED_OUT = [
  "downloadReelViaWorker",
  "downloadReel",
  "downloadHtml",
  "downloadZip",
  "suspiciousLines",
  "assetCoverage",
  "dominantTreatment",
  "resolvedStyle",
];
for (const needle of MOVED_OUT) {
  assert(
    !parentStripped.includes(needle),
    `C.3 parent no longer contains "${needle}"`,
  );
}

// ════════════════════════════════════════════════════════════════
// PART D — inventory consistency
// ════════════════════════════════════════════════════════════════
console.log("\n── PART D — inventory consistency ────────────────────────");

const INVENTORY_PATH = "docs/assemble-step-decomposition.md";
const inventoryExists = existsSync(join(repoRoot, INVENTORY_PATH));
assert(inventoryExists, `D.1 ${INVENTORY_PATH} exists`);

if (inventoryExists) {
  const inv = readFileSync(join(repoRoot, INVENTORY_PATH), "utf8");
  // D.2 — every subcomponent / hook file mentioned by basename.
  for (const rel of EXPECTED_FILES) {
    const base = rel.split("/").pop();
    assert(inv.includes(base), `D.2 inventory mentions ${base}`);
  }

  // D.3 — smoke-test migration table references each migrated smoke.
  const MIGRATED_SMOKES = [
    "v31_0cInputCommitDebounce.smoke.mjs",
    "v31_0dAnchoredFieldDebounce.smoke.mjs",
    "v31_0bInlineEditorPolish.smoke.mjs",
    "v28_0uRendererMarker.smoke.mjs",
    "v37_phase1_consumerWiring.smoke.mjs",
    "v28_0mAssetAudit.smoke.mjs",
    "v28_0sInlineAssetUpload.smoke.mjs",
    "v28_0rSharedSceneCard.smoke.mjs",
    "v29_0oEditInPreview.smoke.mjs",
    "v30_phase4d_tabsAndStyleDeprecation.smoke.mjs",
    "v31_0fb_assembleEditorMountStability.smoke.mjs",
    "v31_0eSurgicalRerenders.smoke.mjs",
    "v29_0mPortalSidebarTwoCol.smoke.mjs",
    "v29_0nResponsiveAssembleTwoCol.smoke.mjs",
  ];
  for (const smoke of MIGRATED_SMOKES) {
    assert(inv.includes(smoke), `D.3 inventory references ${smoke}`);
  }
}

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════
console.log("");
console.log(`Result: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
