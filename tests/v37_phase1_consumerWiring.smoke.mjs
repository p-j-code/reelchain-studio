// tests/v37_phase1_consumerWiring.smoke.mjs
//
// v0.37.0a — Phase 1 — Upload-time master normalization.
//
// Static checks for the consumer wiring (Deliverable C from the
// Phase 0.5 spec). Covers the five wire points:
//
//   1. apps/web/src/store/piece.ts — setMasterFootage clears
//      v0.37.0a fields and schedules runMasterNormalize via
//      queueMicrotask.
//   2. apps/web/src/lib/blobUrlForReel.ts — preview ref resolution
//      branches on exportMasterStatus; surfaces previewState +
//      previewWarning.
//   3. apps/web/src/components/ui/ReelPreview.tsx — renders a
//      "Preparing preview…" placeholder for pending state and a
//      fallback warning banner when blobUrlForReel says fallback.
//   4. apps/web/src/lib/exportViaWorker.ts — propagates the
//      masterPreNormalized flag onto the multipart/JSON payload.
//   5. apps/web/src/steps/AssembleStep.tsx — sets the flag iff
//      exportMasterStatus === "ready".
//   6. apps/export-worker/src/types.ts — ExportJob gains the new
//      optional masterPreNormalized field.
//   7. apps/export-worker/src/exportReel.ts — reads the flag and
//      skips normalizeStagedMaster (but NOT probeStagedMaster).
//
// No browser, no Redis, no Playwright. Run with
// `node tests/v37_phase1_consumerWiring.smoke.mjs`.

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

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


const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) { passes += 1; console.log(`PASS: ${msg}`); }
function fail(msg) { failures += 1; console.error(`FAIL: ${msg}`); }
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle).slice(0, 200)}`);
}
function assertNotContains(name, str, needle) {
  // v0.37.0d-fix — negative assertion. Passes when `needle` is
  // absent from `str`. Used to lock in removals (e.g. "the iframe-
  // src-to-upload-bytes bridge is gone from AssembleStep").
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle).slice(0, 200)}`);
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name); else fail(`${name}${hint ? " — " + hint : ""}`);
}
function assertMatches(name, str, re) {
  if (typeof str === "string" && re.test(str)) pass(name);
  else fail(`${name}: did not match ${re}`);
}

const piecePath = join(repoRoot, "apps", "web", "src", "store", "piece.ts");
const blobUrlPath = join(repoRoot, "apps", "web", "src", "lib", "blobUrlForReel.ts");
const previewPath = join(repoRoot, "apps", "web", "src", "components", "ui", "ReelPreview.tsx");
const exportViaWorkerPath = join(repoRoot, "apps", "web", "src", "lib", "exportViaWorker.ts");
const assembleStepPath = join(repoRoot, "apps", "web", "src", "steps", "assemble", "hooks", "useWorkerExport.ts");
const workerTypesPath = join(repoRoot, "apps", "export-worker", "src", "types.ts");
const exportReelPath = join(repoRoot, "apps", "export-worker", "src", "exportReel.ts");

const paths = [
  piecePath,
  blobUrlPath,
  previewPath,
  exportViaWorkerPath,
  assembleStepPath,
  workerTypesPath,
  exportReelPath,
];
for (const p of paths) {
  assertTrue(`file exists: ${p.replace(repoRoot + "/", "")}`, existsSync(p));
  if (!existsSync(p)) {
    console.log(`\n${passes} passed, ${failures} failed`);
    process.exit(1);
  }
}

const pieceSrc = readFileSync(piecePath, "utf8");
const blobUrlSrc = readFileSync(blobUrlPath, "utf8");
const previewSrc = readFileSync(previewPath, "utf8");
const exportViaWorkerSrc = readFileSync(exportViaWorkerPath, "utf8");
const assembleSrc = readFileSync(assembleStepPath, "utf8");
const workerTypesSrc = readFileSync(workerTypesPath, "utf8");
const exportReelSrc = __c1ReadWorker(exportReelPath);

// ════════════════════════════════════════════════════════════════
// PART 1 — piece.ts: setMasterFootage clears + schedules
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 1.1 piece.ts imports runMasterNormalize",
  pieceSrc,
  "runMasterNormalize,",
);
assertContains(
  "PART 1.2 piece.ts imports isMasterNormalizeSupported",
  pieceSrc,
  "isMasterNormalizeSupported,",
);
assertContains(
  "PART 1.3 setMasterFootage clears exportMasterRef on input",
  pieceSrc,
  "exportMasterRef: undefined,",
);
assertContains(
  "PART 1.4 setMasterFootage clears exportMasterStatus on input",
  pieceSrc,
  "exportMasterStatus: undefined,",
);
assertContains(
  "PART 1.5 setMasterFootage clears exportMasterError on input",
  pieceSrc,
  "exportMasterError: undefined,",
);
assertContains(
  "PART 1.6 setMasterFootage schedules via queueMicrotask",
  pieceSrc,
  "queueMicrotask(() => {",
);
assertContains(
  "PART 1.7 setMasterFootage calls runMasterNormalize",
  pieceSrc,
  "runMasterNormalize(pieceId, callbacks)",
);
assertContains(
  "PART 1.8 setMasterFootage gates on isMasterNormalizeSupported",
  pieceSrc,
  "if (!isMasterNormalizeSupported())",
);
assertContains(
  "PART 1.9 markPending callback wired",
  pieceSrc,
  `exportMasterStatus: "pending"`,
);
assertContains(
  "PART 1.10 markReady callback wired",
  pieceSrc,
  `exportMasterStatus: "ready"`,
);
assertContains(
  "PART 1.11 markFailed callback wired",
  pieceSrc,
  `exportMasterStatus: "failed"`,
);

// ════════════════════════════════════════════════════════════════
// PART 2 — blobUrlForReel.ts ref resolution
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 2.1 ReelPreviewState union exported",
  blobUrlSrc,
  `export type ReelPreviewState = "ready" | "pending" | "fallback";`,
);
assertContains(
  "PART 2.2 ReelPreviewBuild gains previewState",
  blobUrlSrc,
  "previewState: ReelPreviewState;",
);
assertContains(
  "PART 2.3 ReelPreviewBuild gains previewWarning",
  blobUrlSrc,
  "previewWarning?: string;",
);
assertContains(
  "PART 2.4 ready branch uses exportMasterRef",
  blobUrlSrc,
  `if (status === "ready" && mf.exportMasterRef) {`,
);
assertContains(
  "PART 2.5 ready branch sets masterRefToUse = mf.exportMasterRef",
  blobUrlSrc,
  "masterRefToUse = mf.exportMasterRef;",
);
assertContains(
  "PART 2.6 pending branch sets previewState pending",
  blobUrlSrc,
  `previewState = "pending"`,
);
assertContains(
  "PART 2.7 pending branch sets masterRefToUse = null",
  blobUrlSrc,
  "masterRefToUse = null;",
);
assertContains(
  "PART 2.8 failed branch falls back to fileRef",
  blobUrlSrc,
  `} else if (status === "failed") {`,
);
assertMatches(
  "PART 2.9 failed branch surfaces previewWarning",
  blobUrlSrc,
  /previewWarning\s*=\s*\n?\s*"Preview using the original master/,
);
assertContains(
  "PART 2.10 undefined branch falls back silently to fileRef",
  blobUrlSrc,
  "// status === undefined: legacy piece OR normalize was",
);
assertContains(
  "PART 2.11 build return includes previewState",
  blobUrlSrc,
  "previewState,",
);

// ════════════════════════════════════════════════════════════════
// PART 3 — ReelPreview.tsx pending placeholder + fallback banner
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 3.1 ReelPreview reads previewState from build",
  previewSrc,
  "build?.previewState",
);
assertContains(
  "PART 3.2 ReelPreview renders pending placeholder",
  previewSrc,
  "Preparing preview…",
);
assertContains(
  "PART 3.3 ReelPreview shows fallback warning banner",
  previewSrc,
  `previewState === "fallback" && previewWarning`,
);
assertContains(
  "PART 3.4 useEffect deps include exportMasterStatus",
  previewSrc,
  "piece.masterFootage?.exportMasterStatus,",
);
assertContains(
  "PART 3.5 useEffect deps include exportMasterRef",
  previewSrc,
  "piece.masterFootage?.exportMasterRef,",
);

// ════════════════════════════════════════════════════════════════
// PART 4 — exportViaWorker.ts payload propagation
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 4.1 ExportViaWorkerArgs gains masterPreNormalized",
  exportViaWorkerSrc,
  "masterPreNormalized?: boolean;",
);
assertContains(
  "PART 4.2 destructure with default false",
  exportViaWorkerSrc,
  "masterPreNormalized = false,",
);
// Both payload constructions (multipart + JSON) must include the
// new field — otherwise the worker won't see it on the no-master
// path (which is rare but real). Use a regex count: 2 inclusions.
const multipartIncluded = exportViaWorkerSrc.match(
  /masterPreNormalized,\s*\n\s*fps,/g,
);
assertTrue(
  "PART 4.3 masterPreNormalized included in BOTH multipart and JSON payloads",
  multipartIncluded !== null && multipartIncluded.length === 2,
  `match count = ${multipartIncluded ? multipartIncluded.length : 0}`,
);

// ════════════════════════════════════════════════════════════════
// PART 5 — AssembleStep.tsx sets flag conditionally
// ════════════════════════════════════════════════════════════════
assertMatches(
  "PART 5.1 AssembleStep passes masterPreNormalized to exportReelViaWorker",
  assembleSrc,
  // v0.37.0d-fix accepts shorthand form (`masterPreNormalized,`)
  // alongside the legacy explicit-value form (`masterPreNormalized:`).
  /\bmasterPreNormalized\b\s*[:,]/,
);
assertMatches(
  "PART 5.2 AssembleStep gates on exportMasterStatus === ready",
  assembleSrc,
  // v0.37.0d-fix accepts either form: the inline
  // `piece.masterFootage?.exportMasterStatus === "ready"` from
  // v0.37.0a OR the new `mf?.exportMasterStatus === "ready"` after
  // the local alias was introduced.
  /(piece\.masterFootage|\bmf)\?\.exportMasterStatus === "ready"/,
);
// v0.37.0d-fix — Five additional assertions lock in the IDB-direct
// upload-bytes contract. The bug they prevent: setting
// masterPreNormalized=true while uploading bytes sourced from the
// preview iframe (which v0.37.0b's blobUrlForReel may have pointed
// at the 720p preview proxy OR the original fileRef, depending on
// state).
assertMatches(
  "PART 5.3 AssembleStep imports getBlob from blobStore",
  assembleSrc,
  // v0.38-phaseD2 — getBlob import moved into hooks/useWorkerExport.ts;
  // path depth went from ../lib/blobStore to ../../../lib/blobStore.
  /import\s*\{[^}]*\bgetBlob\b[^}]*\}\s*from\s*["'](?:\.\.\/)+lib\/blobStore/,
);
assertContains(
  "PART 5.4 AssembleStep reads exportMasterRef directly via getBlob (not via iframe src)",
  assembleSrc,
  "await getBlob(mf.exportMasterRef)",
);
assertContains(
  "PART 5.5 AssembleStep only sets masterPreNormalized=true after blob is verified non-empty",
  assembleSrc,
  "normalizedBlob.size > 0",
);
assertContains(
  "PART 5.6 AssembleStep falls back to fileRef when exportMasterRef is missing/empty",
  assembleSrc,
  "await getBlob(mf.fileRef)",
);
assertNotContains(
  "PART 5.7 AssembleStep no longer reads upload bytes from the preview iframe's <video src>",
  assembleSrc,
  // The unique marker of the old pattern. `previewHandleRef` itself
  // is still used for play/pause/seek control and must NOT be
  // asserted absent. `masterVideoEl?.src` only ever appeared at the
  // upload-bytes site.
  "masterVideoEl?.src",
);

// ════════════════════════════════════════════════════════════════
// PART 6 — Worker types: ExportJob.masterPreNormalized
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 6.1 ExportJob gains masterPreNormalized optional field",
  workerTypesSrc,
  "masterPreNormalized?: boolean;",
);
assertContains(
  "PART 6.2 worker types JSDoc references v0.37.0a",
  workerTypesSrc,
  "v0.37.0a",
);

// ════════════════════════════════════════════════════════════════
// PART 7 — Worker exportReel.ts gates normalizeStagedMaster
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 7.1 worker reads job.masterPreNormalized",
  exportReelSrc,
  "job.masterPreNormalized === true",
);
assertContains(
  "PART 7.2 worker logs the skip line",
  exportReelSrc,
  "master pre-normalized at upload time, skipping in-worker transcode",
);
// The probe call site must remain UNCONDITIONAL — i.e. NOT inside
// the `if (job.masterPreNormalized === true)` block, so that the
// pre-flight truncation guard still fires regardless of the flag.
// The simplest structural check: probeStagedMaster is called before
// the masterPreNormalized branch.
const probeIdx = exportReelSrc.indexOf("probeResult = await probeStagedMaster(");
const skipBranchIdx = exportReelSrc.indexOf("if (job.masterPreNormalized === true)");
assertTrue(
  "PART 7.3 probeStagedMaster still runs before the masterPreNormalized branch",
  probeIdx > 0 && skipBranchIdx > 0 && probeIdx < skipBranchIdx,
  `probe@${probeIdx} skipBranch@${skipBranchIdx}`,
);
// And normalizeStagedMaster must be inside the `else` of that
// branch, not unconditional.
assertContains(
  "PART 7.4 normalizeStagedMaster wrapped in else branch",
  exportReelSrc,
  "} else {\n        try {\n          const normalized = await normalizeStagedMaster(",
);

// ════════════════════════════════════════════════════════════════
// Final tally
// ════════════════════════════════════════════════════════════════
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
