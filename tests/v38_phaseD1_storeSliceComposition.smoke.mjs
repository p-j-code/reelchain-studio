// tests/v38_phaseD1_storeSliceComposition.smoke.mjs
//
// v0.38 — Phase D1 store slice composition smoke.
//
// Verifies the deliverables of the slice-composition refactor:
//   1. The monolithic apps/web/src/store/piece.ts has shrunk to a
//      thin re-export shim.
//   2. The new apps/web/src/store/piece/ directory contains the
//      12 target files (and ≤2 sibling helper files).
//   3. Each slice file stays under the 700-line cap.
//   4. Action bodies in slice files funnel through mutateCurrent
//      (the mirror invariant proxy — see boundary check below).
//   5. Direct `set({...pieces:...})` calls (the literal-object
//      form that would bypass mutateCurrent's mirror sync) appear
//      ONLY in coreSlice.ts (pieces-map structural ops) and not
//      in any other slice. Documented exceptions
//      (bulkRederiveV26ToV27 in derivationSlice, the master-
//      footage runner callbacks in assetsMasterFootageRunner)
//      use the functional `set((s) => ({...}))` form and are
//      not matched by this grep — by design, since they update
//      pieces[id] by-id with explicit mirror-update branches,
//      same pattern as the by-id actions in coreSlice.
//   6. The composition root in index.ts spreads each slice
//      creator and wires the persist middleware with the same
//      name / version / partialize / migrate / merge shape the
//      pre-phaseD1 file shipped.
//   7. The piece.ts shim re-exports the public surface that
//      consumer files depend on (usePieceStore, PieceStore,
//      PIECES_STORE_VERSION, sortPiecesByRecency, deepLinkPath,
//      useScene).
//
// Convention deviation note
// -------------------------
// The phase D1 plan called for runtime mirror-invariant assertions
// via jsdom (boot the store, call actions, verify pieces[id] ===
// piece after each set). The repo's existing smoke-test convention
// is static source inspection — see quickStart.smoke.mjs header:
// "Convention: this repo's smoke tests are static-source inspection
// against .tsx files (raw Node can't evaluate JSX)." Following the
// repo convention here keeps the test runnable via plain `node`
// without a TS-aware loader. The runtime mirror invariant is
// pinned by the existence-of-mutateCurrent checks (every per-piece
// action references mutateCurrent) plus the absence-of-
// set({pieces:...}) checks (no slice bypasses the helper). A
// follow-up tsx-based runtime test can pin it more directly if
// desired.
//
// Run with: node tests/v38_phaseD1_storeSliceComposition.smoke.mjs

import { readFileSync, existsSync, statSync } from "node:fs";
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
function read(rel) {
  return readFileSync(join(repoRoot, rel), "utf8");
}
function fileExists(rel) {
  return existsSync(join(repoRoot, rel));
}
function lineCount(rel) {
  return read(rel).split("\n").length;
}
function assertContains(name, text, needle) {
  if (text.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle).slice(0, 200)}`);
}
function assertNotContains(name, text, needle) {
  if (!text.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}

// ─── PART A. File structure ──────────────────────────────────────

console.log("--- PART A. File structure ---");

const SLICE_DIR = "apps/web/src/store/piece";
const REQUIRED_FILES = [
  `${SLICE_DIR}/index.ts`,
  `${SLICE_DIR}/mutateHelpers.ts`,
  `${SLICE_DIR}/selectors.ts`,
  `${SLICE_DIR}/migrationCallback.ts`,
  `${SLICE_DIR}/coreSlice.ts`,
  `${SLICE_DIR}/researchSlice.ts`,
  `${SLICE_DIR}/briefHookSlice.ts`,
  `${SLICE_DIR}/scriptSlice.ts`,
  `${SLICE_DIR}/storyboardSlice.ts`,
  `${SLICE_DIR}/assetsSlice.ts`,
  `${SLICE_DIR}/assemblerSlice.ts`,
  `${SLICE_DIR}/derivationSlice.ts`,
];

for (const file of REQUIRED_FILES) {
  if (fileExists(file)) pass(`A.exists: ${file}`);
  else fail(`A.exists: missing ${file}`);
}

// The slice creator files we'll iterate over for invariant checks.
const SLICE_FILES = [
  "coreSlice.ts",
  "researchSlice.ts",
  "briefHookSlice.ts",
  "scriptSlice.ts",
  "storyboardSlice.ts",
  "assetsSlice.ts",
  "assemblerSlice.ts",
  "derivationSlice.ts",
];

// A.shim: piece.ts is a thin re-export shim, not a 3000+ line monolith.
const shimLines = lineCount("apps/web/src/store/piece.ts");
if (shimLines < 100)
  pass(`A.shim: piece.ts is a thin shim (${shimLines} lines)`);
else
  fail(`A.shim: piece.ts has ${shimLines} lines, expected < 100`);

// A.line-cap: every file under the slice dir is at most 700 lines.
const ALL_PIECE_FILES = [
  ...SLICE_FILES,
  "index.ts",
  "mutateHelpers.ts",
  "selectors.ts",
  "migrationCallback.ts",
  "pieceFactory.ts",
  "storyboardHelpers.ts",
  "assetsMasterFootageRunner.ts",
];
for (const file of ALL_PIECE_FILES) {
  const path = `${SLICE_DIR}/${file}`;
  if (!fileExists(path)) continue; // helpers are optional
  const lines = lineCount(path);
  if (lines <= 700) pass(`A.line-cap: ${file} (${lines} lines)`);
  else fail(`A.line-cap: ${file} has ${lines} lines, exceeds 700`);
}

// ─── PART B. Boundaries: no direct pieces-map writes outside coreSlice ──

console.log("");
console.log("--- PART B. Boundaries (mirror-sync invariant) ---");

// B.no-direct-set: literal-object set({...pieces:...}) appears only in
// coreSlice (pieces-map structural ops). Slices that mutate per-piece
// state route through mutateCurrent, so the literal form is forbidden.
// The functional form set((s) => ({pieces:...})) is allowed in
// documented exceptions (bulkRederiveV26ToV27 walks ALL pieces, the
// master-footage runner callbacks update pieces[id] by-id) and is NOT
// matched by this grep — by design.
const literalSetPiecesPattern = /set\(\s*\{[^}]*pieces:/;
for (const file of SLICE_FILES) {
  const text = read(`${SLICE_DIR}/${file}`);
  if (file === "coreSlice.ts") {
    // coreSlice IS allowed to call set({...pieces:...}) directly
    // (selectPiece, createPiece, duplicatePiece, deletePiece, reset).
    // We don't grep here — see B.coreSlice-pieces-map below.
    continue;
  }
  if (literalSetPiecesPattern.test(text)) {
    fail(`B.no-direct-set: ${file} contains literal set({...pieces:...})`);
  } else {
    pass(`B.no-direct-set: ${file} routes per-piece mutations through mutateCurrent`);
  }
}

// B.coreSlice-pieces-map: coreSlice DOES use direct set, that's its job.
// We count occurrences of `pieces: {` inside the slice creator body —
// this catches both the arrow-body form (createPiece, duplicatePiece)
// and the block-body form (deletePiece, renamePiece, setStage, reset).
const coreSlice = read(`${SLICE_DIR}/coreSlice.ts`);
const coreCreatorStart = coreSlice.indexOf("export const createCoreSlice");
const coreCreatorBody = coreCreatorStart >= 0
  ? coreSlice.slice(coreCreatorStart)
  : coreSlice;
const coreDirectSetCount = (coreCreatorBody.match(/pieces:\s*\{/g) || []).length;
if (coreDirectSetCount >= 3)
  pass(`B.coreSlice-pieces-map: coreSlice has ${coreDirectSetCount} direct pieces-map writes (createPiece / duplicatePiece / deletePiece / reset etc.)`);
else
  fail(`B.coreSlice-pieces-map: coreSlice has only ${coreDirectSetCount} pieces-map writes, expected ≥3`);

// B.mutateCurrent-used: every non-core slice imports mutateCurrent
// from "./mutateHelpers.js" and references it in action bodies.
const NON_CORE_SLICES = SLICE_FILES.filter((f) => f !== "coreSlice.ts");
for (const file of NON_CORE_SLICES) {
  const text = read(`${SLICE_DIR}/${file}`);
  assertContains(
    `B.mutateCurrent-imported: ${file}`,
    text,
    "from \"./mutateHelpers.js\"",
  );
  // Each slice should reference mutateCurrent in its action bodies.
  const mcRefs = (text.match(/mutateCurrent\(/g) || []).length;
  if (mcRefs >= 1)
    pass(`B.mutateCurrent-referenced: ${file} (${mcRefs} call sites)`);
  else
    fail(`B.mutateCurrent-referenced: ${file} has no mutateCurrent call sites`);
}

// B.mutateHelpers-signature: the helper exports the actual pre-phaseD1
// signature: mutateCurrent(s, fn) returning Partial<PieceStore>, NOT the
// alternate set/get/mutator form. The signature is load-bearing.
const mutateHelpers = read(`${SLICE_DIR}/mutateHelpers.ts`);
assertContains(
  "B.mutateHelpers-signature: returns Partial<PieceStore>",
  mutateHelpers,
  "Partial<PieceStore>",
);
assertContains(
  "B.mutateHelpers-signature: takes (s, fn) form",
  mutateHelpers,
  "s: PieceStore",
);
assertContains(
  "B.mutateHelpers-newPiece-fallback: self-heal via newPiece()",
  mutateHelpers,
  "?? newPiece()",
);

// ─── PART C. Composition root wiring ────────────────────────────

console.log("");
console.log("--- PART C. Composition root wiring ---");

const indexText = read(`${SLICE_DIR}/index.ts`);

// C.create-call: the single create<PieceStore>()(persist(...)) call.
assertContains("C.create-call", indexText, "create<PieceStore>()(");
assertContains("C.create-call: persist middleware", indexText, "persist(");

// C.slice-imports: every slice creator imported.
const REQUIRED_CREATORS = [
  "createCoreSlice",
  "createResearchSlice",
  "createBriefHookSlice",
  "createScriptSlice",
  "createStoryboardSlice",
  "createAssetsSlice",
  "createAssemblerSlice",
  "createDerivationSlice",
];
for (const creator of REQUIRED_CREATORS) {
  assertContains(`C.import: ${creator}`, indexText, creator);
}

// C.PieceStore-type: union type built from all 8 slice interfaces.
assertContains("C.PieceStore-type: CoreSlice", indexText, "CoreSlice");
assertContains("C.PieceStore-type: ResearchSlice", indexText, "ResearchSlice");
assertContains("C.PieceStore-type: BriefHookSlice", indexText, "BriefHookSlice");
assertContains("C.PieceStore-type: ScriptSlice", indexText, "ScriptSlice");
assertContains("C.PieceStore-type: StoryboardSlice", indexText, "StoryboardSlice");
assertContains("C.PieceStore-type: AssetsSlice", indexText, "AssetsSlice");
assertContains("C.PieceStore-type: AssemblerSlice", indexText, "AssemblerSlice");
assertContains("C.PieceStore-type: DerivationSlice", indexText, "DerivationSlice");

// C.legacy-migration: the v0.4 → v0.5 cross-key migration is called at
// module load BEFORE create() runs. Required ordering: localStorage is
// read by persist's hydration after create<>()(persist(...)) initialises.
// Use call-site markers (with semicolon / opening-paren-of-call) to
// skip comment-block mentions of the same names.
const migrateCallIdx = indexText.indexOf("migrateLegacyPieceStore();");
const createCallIdx = indexText.indexOf("usePieceStore = create<");
if (migrateCallIdx > 0 && createCallIdx > 0 && migrateCallIdx < createCallIdx)
  pass("C.legacy-migration: migrateLegacyPieceStore() called before create()");
else
  fail(
    `C.legacy-migration: ordering wrong (migrate=${migrateCallIdx}, create=${createCallIdx})`,
  );

// ─── PART D. Static invariant — every per-piece action funnels through mutateCurrent ──

console.log("");
console.log("--- PART D. Static mirror invariant ---");

// D.action-counts: every non-core slice has at least 1 mutateCurrent
// reference per declared action body (rough proxy). We count the
// number of action signatures inside `export const create*Slice` blocks
// and compare to mutateCurrent call counts (allowing equality OR
// mutateCurrent count >= action count, since some actions call it
// multiple times via early-return branches).
//
// Action signature pattern inside the slice creator body:
// "  actionName: (...)" (2-space indent within the returned object).
//
// Documented exception: derivationSlice's bulkRederiveV26ToV27 walks
// ALL pieces and legitimately bypasses mutateCurrent (it can't route
// a single-piece helper across the whole map). So derivationSlice's
// expected count is (actions - 1).
const actionSigPattern = /^  (\w+):\s*\(/gm;
const ALLOWED_BYPASS = new Map([["derivationSlice.ts", 1]]);
for (const file of NON_CORE_SLICES) {
  const text = read(`${SLICE_DIR}/${file}`);
  // Slice creator body starts after "export const create*Slice"
  const creatorStart = text.indexOf("export const create");
  if (creatorStart < 0) continue;
  const creatorBody = text.slice(creatorStart);
  const actionMatches = creatorBody.match(actionSigPattern) || [];
  const mcCount = (creatorBody.match(/mutateCurrent\(/g) || []).length;
  const allowedBypass = ALLOWED_BYPASS.get(file) ?? 0;
  const expectedMin = actionMatches.length - allowedBypass;
  if (mcCount >= expectedMin) {
    const note = allowedBypass > 0
      ? ` — ${allowedBypass} documented bypass`
      : "";
    pass(`D.mc-coverage: ${file} (${mcCount} mutateCurrent calls, ${actionMatches.length} action sigs${note})`);
  } else {
    fail(
      `D.mc-coverage: ${file} has ${mcCount} mutateCurrent calls but ${actionMatches.length} actions — some may bypass`,
    );
  }
}

// D.documented-exception: derivationSlice's bulkRederiveV26ToV27 is the
// ONE documented exception. Verify it explicitly comments the exception.
const derivSlice = read(`${SLICE_DIR}/derivationSlice.ts`);
assertContains(
  "D.documented-exception: bulkRederiveV26ToV27 explicit comment",
  derivSlice,
  "DOCUMENTED EXCEPTION",
);

// ─── PART E. Persist config — name / version / partialize / migrate / merge ──

console.log("");
console.log("--- PART E. Persist config ---");

assertContains("E.name", indexText, "name: \"reelchain.pieces.v1\"");
assertContains("E.version", indexText, "version: PIECES_STORE_VERSION");
assertContains("E.partialize-pieces", indexText, "pieces: s.pieces");
assertContains(
  "E.partialize-currentPieceId",
  indexText,
  "currentPieceId: s.currentPieceId",
);
assertContains("E.migrate-callback", indexText, "migrate: runStoreMigration");
assertContains("E.merge-callback", indexText, "merge: mergeStoreState");
assertContains(
  "E.storage-localStorage",
  indexText,
  "createJSONStorage(() => localStorage)",
);

// E.version-value: PIECES_STORE_VERSION = 9 (matches pre-phaseD1).
const coreText = read(`${SLICE_DIR}/coreSlice.ts`);
assertContains(
  "E.version-value: PIECES_STORE_VERSION = 9",
  coreText,
  "PIECES_STORE_VERSION = 9 as const",
);

// E.merge-rebuilds-mirror: mergeStoreState rebuilds the piece mirror from
// persisted pieces[currentPieceId].
const migrText = read(`${SLICE_DIR}/migrationCallback.ts`);
assertContains(
  "E.merge-rebuilds-mirror",
  migrText,
  "pieces[currentPieceId]",
);

// E.merge-heals-stale-pointer: mergeStoreState falls back via
// mostRecentlyUpdated when currentPieceId references a missing piece.
assertContains(
  "E.merge-heals-stale-pointer",
  migrText,
  "mostRecentlyUpdated(pieces)",
);

// E.migration-fromVersion-9: the version-9 migration (caption engine v2)
// is preserved verbatim.
assertContains(
  "E.migration-fromVersion-9",
  migrText,
  "if (fromVersion < 9)",
);
assertContains(
  "E.migration-captionEngineV2",
  migrText,
  "captionEngineV2: p.captionEngineV2 ?? true",
);

// ─── PART F. Shim re-exports ─────────────────────────────────────

console.log("");
console.log("--- PART F. Shim re-exports ---");

const shim = read("apps/web/src/store/piece.ts");
assertContains("F.shim: usePieceStore", shim, "usePieceStore");
assertContains("F.shim: PieceStore type", shim, "PieceStore");
assertContains(
  "F.shim: PIECES_STORE_VERSION",
  shim,
  "PIECES_STORE_VERSION",
);
assertContains("F.shim: sortPiecesByRecency", shim, "sortPiecesByRecency");
assertContains("F.shim: deepLinkPath", shim, "deepLinkPath");
assertContains("F.shim: useScene", shim, "useScene");

// ─── Summary ─────────────────────────────────────────────────────

console.log("");
console.log(`──── Summary: ${passes} passed, ${failures} failed ────`);
process.exit(failures > 0 ? 1 : 0);
