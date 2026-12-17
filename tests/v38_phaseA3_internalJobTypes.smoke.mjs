// tests/v38_phaseA3_internalJobTypes.smoke.mjs
//
// Locks the v0.38-phase-A3 internal-job-types contract.
//
// Background: in Phase A3 we removed two type-smuggling patterns from
// the export worker:
//
//   1. `_assetUploadPaths` — the multipart handler in index.ts was
//      attaching this field to ExportJob via
//      `(payload as ExportJob & { _foo }).` A new InternalExportJob
//      interface (apps/export-worker/src/types.ts) extends ExportJob
//      with `assetUploadPaths` (no underscore). The BullMQ queue +
//      worker + exportReel signature now carry InternalExportJob;
//      ExportJob remains the wire shape only.
//
//   2. `_pageSnap` — workerTiming was carrying the page-side timing
//      snapshot via `(workerTiming as unknown as { _pageSnap }).` A
//      new optional field `pageSnap` is now declared on
//      WorkerTimingState; the inline initializer matches the shape.
//
// This smoke is a static check — reads source files, asserts
// structural invariants. No need to spin up the worker. Run via:
//   npx tsx tests/v38_phaseA3_internalJobTypes.smoke.mjs
//
// Assertion totals: PART_A 10 → 10 total.

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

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
const repoRoot = resolve(__dirname, "..");

let partAPassed = 0;
let partAFailed = 0;

function assert(cond, label) {
  if (cond) {
    partAPassed++;
    console.log(`  ok  ${label}`);
  } else {
    partAFailed++;
    console.log(`  FAIL  ${label}`);
  }
}

const typesPath = resolve(repoRoot, "apps/export-worker/src/types.ts");
const queuePath = resolve(repoRoot, "apps/export-worker/src/queue.ts");
const exportReelPath = resolve(
  repoRoot,
  "apps/export-worker/src/exportReel.ts",
);
const indexPath = resolve(repoRoot, "apps/export-worker/src/index.ts");

// Read sources once; empty string for missing files keeps substring
// assertions well-defined (they just fail, rather than throwing on
// undefined).
const typesSrc = existsSync(typesPath) ? readFileSync(typesPath, "utf8") : "";
const queueSrc = existsSync(queuePath) ? readFileSync(queuePath, "utf8") : "";
const exportReelSrc = existsSync(exportReelPath)
  ? __c1ReadWorker(exportReelPath)
  : "";
const indexSrc = existsSync(indexPath) ? readFileSync(indexPath, "utf8") : "";

// ── PART A — internal-job-types contract ──────────────────────────────
//
// All 10 assertions live in one part. The new type surface (Internal-
// ExportJob in types.ts, the pageSnap field on WorkerTimingState) and
// the absence of the old smuggle patterns are two halves of the same
// contract — the type is only useful if the smuggle sites stopped
// casting through it.

console.log("PART A — InternalExportJob + WorkerTimingState.pageSnap contract");

// 1. The InternalExportJob interface is declared in types.ts and
//    extends ExportJob. The substring is loose on whitespace inside
//    the literal (a future formatter could wrap it differently), but
//    the `interface InternalExportJob extends ExportJob` shape pins
//    both the name and the inheritance — the whole point of the
//    refactor is that the in-process shape is a strict superset of
//    the wire shape.
{
  const re = /export\s+interface\s+InternalExportJob\s+extends\s+ExportJob\b/;
  assert(
    re.test(typesSrc),
    "types.ts: declares `export interface InternalExportJob extends ExportJob`",
  );
}

// 2. The new field is `assetUploadPaths?: string[]` — no underscore
//    prefix, optional (because the no-asset case omits it entirely
//    from the persisted Redis payload), and string-array typed (the
//    multipart layer writes each upload to a tmp path string).
//
//    We scope the field check to a slice of the file starting at the
//    InternalExportJob declaration so an unrelated `assetUploadPaths?:
//    string[]` elsewhere (there shouldn't be one, but defensively) is
//    not accepted as evidence the field landed in the right interface.
{
  const idx = typesSrc.indexOf("interface InternalExportJob");
  const slice = idx >= 0 ? typesSrc.slice(idx) : "";
  assert(
    /assetUploadPaths\?:\s*string\[\]/.test(slice),
    "types.ts: InternalExportJob has `assetUploadPaths?: string[]`",
  );
}

// 3. queue.ts uses InternalExportJob in the Queue generic. This is the
//    BullMQ persistence shape — the type that Redis serialises and
//    deserialises through. If this is still ExportJob, the queue
//    handler's `job.data.assetUploadPaths` access would type-error.
assert(
  queueSrc.includes("Queue<InternalExportJob, ExportResult>"),
  "queue.ts: `Queue<InternalExportJob, ExportResult>` generic",
);

// 4. queue.ts also uses InternalExportJob in the Worker generic.
//    Separate from #3 because BullMQ's `Worker` and `Queue` are
//    independently parametrised — a partial refactor that only
//    touches one is plausible if someone re-narrows just the queue
//    side or just the worker side later.
assert(
  queueSrc.includes("Worker<InternalExportJob, ExportResult>"),
  "queue.ts: `Worker<InternalExportJob, ExportResult>` generic",
);

// 5. exportReel.ts's signature accepts InternalExportJob. Substring
//    rather than regex so a future single-line / multi-line reformat
//    of the signature doesn't break the test as long as the parameter
//    annotation is right. The substring `job: InternalExportJob` is
//    distinctive enough that no other site in the worker emits it.
assert(
  exportReelSrc.includes("job: InternalExportJob"),
  "exportReel.ts: signature has `job: InternalExportJob`",
);

// 6. index.ts mentions InternalExportJob. Catches both the import and
//    the construction site (`const internalJob: InternalExportJob =
//    { ... }`). Two appearances at minimum — but checking for
//    presence is enough; the negative smuggle check at #8 is what
//    actually proves the construction replaced the cast.
assert(
  indexSrc.includes("InternalExportJob"),
  "index.ts: references InternalExportJob (import + construction site)",
);

// 7. exportReel.ts declares `pageSnap?: PageTimingSnapshot | null` on
//    WorkerTimingState. Scope to the slice starting at the
//    WorkerTimingState interface declaration so we don't match the
//    inline-object initializer's `pageSnap: null as PageTimingSnapshot
//    | null` (which doesn't have the `?:` form) higher up in the file.
{
  const idx = exportReelSrc.indexOf("interface WorkerTimingState");
  const slice = idx >= 0 ? exportReelSrc.slice(idx) : "";
  // Match `pageSnap?: PageTimingSnapshot | null` allowing flexible
  // whitespace around the `?:` and the `|`. The literal `| null` is
  // load-bearing — workerTiming starts at null and only becomes a
  // populated snapshot if the page.evaluate read succeeds.
  const re = /pageSnap\?:\s*PageTimingSnapshot\s*\|\s*null/;
  assert(
    re.test(slice),
    "exportReel.ts: WorkerTimingState has `pageSnap?: PageTimingSnapshot | null`",
  );
}

// 8. Negative checks — the three smuggle patterns the phase removed.
//    Combined into a single assertion because they're a single
//    contract (no type-smuggling anywhere in the worker) and the
//    failure message lists which one(s) regressed so a partial
//    regression is still diagnosable.
{
  const sources = [
    ["types.ts", typesSrc],
    ["queue.ts", queueSrc],
    ["exportReel.ts", exportReelSrc],
    ["index.ts", indexSrc],
  ];
  const violations = [];
  for (const [name, src] of sources) {
    if (src.includes("_assetUploadPaths")) {
      violations.push(`${name}: _assetUploadPaths`);
    }
    if (src.includes("_pageSnap")) {
      violations.push(`${name}: _pageSnap`);
    }
    // `as ExportJob &` was the cast wrapper for _assetUploadPaths;
    // checking the bare substring catches both the index.ts write
    // site and the exportReel.ts read site. The `&` is what
    // distinguishes it from legitimate `as ExportJob` uses (there
    // are none today, but the union-cast specifically is the
    // smuggle).
    if (src.includes("as ExportJob &")) {
      violations.push(`${name}: as ExportJob &`);
    }
  }
  assert(
    violations.length === 0,
    `zero smuggle patterns in apps/export-worker/src/ (violations: ${violations.join("; ") || "none"})`,
  );
}

// 9. The replacement bare-access pattern for the asset uploads is
//    present in exportReel.ts. `job.assetUploadPaths` proves the cast
//    was replaced with a real field read — not just deleted. Without
//    this check, deleting both the smuggle AND the consumer would
//    still pass #8 (zero smuggle patterns) but silently break asset
//    staging in production.
assert(
  exportReelSrc.includes("job.assetUploadPaths"),
  "exportReel.ts: bare access `job.assetUploadPaths` (replaces the smuggled read)",
);

// 10. Same idea for the page-snap write — `workerTiming.pageSnap =`
//     proves the cast write was replaced, not deleted. The `=` (with
//     no `?` before it) pins it as a write site, not a read.
//     Without this, the snapshot would never reach the [summary]
//     line and EXPORT_TIMING_LOG=1 exports would show all-zero
//     page-side fields silently.
assert(
  exportReelSrc.includes("workerTiming.pageSnap ="),
  "exportReel.ts: bare write `workerTiming.pageSnap =` (replaces the smuggled write)",
);

// ── Summary ──────────────────────────────────────────────────────────

console.log("");
console.log(`PART_A ${partAPassed}/${partAPassed + partAFailed} passed`);
if (partAFailed > 0) process.exit(1);
