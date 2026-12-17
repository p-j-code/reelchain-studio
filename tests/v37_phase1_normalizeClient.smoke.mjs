// tests/v37_phase1_normalizeClient.smoke.mjs
//
// v0.37.0a — Phase 1 — Upload-time master normalization.
//
// Static checks for the client-side normalize runner (apps/web/src/
// lib/normalizeMasterClient.ts) and the schema change in
// packages/shared/src/types.ts. No browser, no Redis, no Playwright;
// `node tests/v37_phase1_normalizeClient.smoke.mjs` is enough.
//
// What this covers (Phase 1 smoke parity with the v0.36-phase-B10
// PARTs structure):
//
//   PART 1 — Schema: the three new MasterFootage fields exist with
//            the right types and JSDoc.
//   PART 2 — Module: the normalize runner file exists and exports the
//            documented surface (runMasterNormalize,
//            NormalizeRunCallbacks type, isMasterNormalizeSupported,
//            NormalizeOutcome type).
//   PART 3 — Idempotency: the runner checks
//            masterFootage.exportMasterStatus === "ready" and early-
//            returns "skipped-already-ready".
//   PART 4 — Lifecycle: runner calls markPending before any heavy
//            work AND before await loadFFmpeg.
//   PART 5 — Probe: runner uses ffprobe-equivalent (probeMaster)
//            for codec/dimensions read (B10.5 protocol parity).
//   PART 6 — Transcode args: identical to B10.6 (libx264 / CRF 18 /
//            yuv420p / AAC 192k / faststart / scale w/h cap).
//   PART 7 — Short-circuit: when probe says h264+mp4+within cap, the
//            runner sets exportMasterRef = fileRef (NO new IDB write
//            via putBlob in this branch).
//   PART 8 — Success commit: markReady on success path, with
//            transcoded flag distinguishing real-transcode vs
//            short-circuit.
//   PART 9 — Failure commit: markFailed on any throw, with truncated
//            (≤500 char) error message.
//   PART 10 — Cleanup: deleteFile calls in best-effort try/catch
//             (does NOT mask earlier errors).
//   PART 11 — Concurrency: inFlightRuns Map keyed by pieceId guards
//             against double-runs.
//   PART 12 — Capability: isMasterNormalizeSupported checks
//             SharedArrayBuffer and WebAssembly.

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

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
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name); else fail(`${name}${hint ? " — " + hint : ""}`);
}
function assertMatches(name, str, re) {
  if (typeof str === "string" && re.test(str)) pass(name);
  else fail(`${name}: did not match ${re}`);
}

const typesPath = join(repoRoot, "packages", "shared", "src", "types.ts");
const normalizePath = join(repoRoot, "apps", "web", "src", "lib", "normalizeMasterClient.ts");

assertTrue("packages/shared/src/types.ts exists", existsSync(typesPath));
assertTrue(
  "apps/web/src/lib/normalizeMasterClient.ts exists",
  existsSync(normalizePath),
);
if (!existsSync(typesPath) || !existsSync(normalizePath)) {
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(1);
}

const typesSrc = readFileSync(typesPath, "utf8");
const normSrc = readFileSync(normalizePath, "utf8");

// ════════════════════════════════════════════════════════════════
// PART 1 — Schema (MasterFootage v0.37.0a fields)
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 1.1 MasterFootage interface declared",
  typesSrc,
  "export interface MasterFootage {",
);
assertContains(
  "PART 1.2 exportMasterRef field declared",
  typesSrc,
  "exportMasterRef?: string;",
);
assertContains(
  "PART 1.3 exportMasterStatus union type",
  typesSrc,
  `exportMasterStatus?: "pending" | "ready" | "failed";`,
);
assertContains(
  "PART 1.4 exportMasterError field declared",
  typesSrc,
  "exportMasterError?: string;",
);
assertContains(
  "PART 1.5 schema JSDoc references v0.37.0a",
  typesSrc,
  "v0.37.0a",
);
assertContains(
  "PART 1.6 exportMasterRef docstring notes equal-to-fileRef short-circuit",
  typesSrc,
  "exportMasterRef\n   * === fileRef",
);

// ════════════════════════════════════════════════════════════════
// PART 2 — Module surface
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 2.1 runMasterNormalize exported",
  normSrc,
  "export async function runMasterNormalize(",
);
assertContains(
  "PART 2.2 isMasterNormalizeSupported exported",
  normSrc,
  "export function isMasterNormalizeSupported(): boolean",
);
assertContains(
  "PART 2.3 NormalizeRunCallbacks type exported",
  normSrc,
  "export interface NormalizeRunCallbacks {",
);
assertContains(
  "PART 2.4 NormalizeOutcome type exported",
  normSrc,
  "export type NormalizeOutcome =",
);
assertContains(
  "PART 2.5 NormalizeOutcome ready variant",
  normSrc,
  `{ kind: "ready"; exportMasterRef: string; transcoded: boolean }`,
);
assertContains(
  "PART 2.6 NormalizeOutcome skipped-already-ready variant",
  normSrc,
  `{ kind: "skipped-already-ready"; exportMasterRef: string }`,
);
assertContains(
  "PART 2.7 NormalizeOutcome failed variant",
  normSrc,
  `{ kind: "failed"; error: string }`,
);

// ════════════════════════════════════════════════════════════════
// PART 3 — Idempotency
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 3.1 idempotency early-exit on status === ready",
  normSrc,
  `mf.exportMasterStatus === "ready" && mf.exportMasterRef`,
);
assertMatches(
  "PART 3.2 idempotency returns skipped-already-ready outcome",
  normSrc,
  /kind:\s*"skipped-already-ready"/,
);
assertContains(
  "PART 3.3 inFlightRuns map keyed by pieceId",
  normSrc,
  "const inFlightRuns = new Map<string, Promise<NormalizeOutcome>>",
);
assertContains(
  "PART 3.4 inFlightRuns returns existing promise on second call",
  normSrc,
  "const existing = inFlightRuns.get(pieceId);",
);

// ════════════════════════════════════════════════════════════════
// PART 4 — Pending lifecycle commit
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 4.1 markPending called",
  normSrc,
  "cb.markPending(pieceId);",
);
// markPending must happen BEFORE awaiting loadFFmpeg, otherwise the
// editor preview can sit on stale state for the duration of the
// 25 MB wasm download. Enforce ordering by source-line position.
const pendingIdx = normSrc.indexOf("cb.markPending(pieceId);");
const loadIdx = normSrc.indexOf("await loadFFmpeg()");
assertTrue(
  "PART 4.2 markPending happens before await loadFFmpeg",
  pendingIdx > 0 && loadIdx > 0 && pendingIdx < loadIdx,
  `pendingIdx=${pendingIdx} loadIdx=${loadIdx}`,
);

// ════════════════════════════════════════════════════════════════
// PART 5 — Probe (B10.5 parity)
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 5.1 probeMaster helper used",
  normSrc,
  "const probe = await probeMaster(ff, inputName);",
);
assertContains(
  "PART 5.2 probe returns codec/width/height",
  normSrc,
  "interface ProbeResult {",
);
assertContains(
  "PART 5.3 probeMaster prefers ffprobe with select_streams v:0",
  normSrc,
  "select_streams",
);

// ════════════════════════════════════════════════════════════════
// PART 6 — Transcode args (B10.6 byte-for-byte parity)
// ════════════════════════════════════════════════════════════════
// The full ffmpeg.exec args must mirror exportReel.ts's normalize
// Staged Master so the worker's skip path sees an identical
// bitstream to what it would have produced. Each flag below maps
// to one B10.6 arg.
assertContains("PART 6.1 -c:v libx264", normSrc, `"-c:v", "libx264"`);
assertContains("PART 6.2 -preset veryfast", normSrc, `"-preset", "veryfast"`);
assertContains("PART 6.3 -crf 18", normSrc, `"-crf", "18"`);
assertContains("PART 6.4 -pix_fmt yuv420p", normSrc, `"-pix_fmt", "yuv420p"`);
assertContains("PART 6.5 -c:a aac", normSrc, `"-c:a", "aac"`);
assertContains("PART 6.6 -b:a 192k", normSrc, `"-b:a", "192k"`);
assertContains(
  "PART 6.7 -movflags +faststart",
  normSrc,
  `"-movflags", "+faststart"`,
);
assertContains(
  "PART 6.8 scale filter caps at 1920 long edge",
  normSrc,
  "min(1920,iw)",
);
assertContains(
  "PART 6.9 scale filter force_original_aspect_ratio=decrease",
  normSrc,
  "force_original_aspect_ratio=decrease",
);

// ════════════════════════════════════════════════════════════════
// PART 7 — Short-circuit when already H.264 + mp4 + within cap
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 7.1 short-circuit checks h264/avc1 codec",
  normSrc,
  `probe.codec === "h264" || probe.codec === "avc1"`,
);
assertContains(
  "PART 7.2 short-circuit checks mp4 container",
  normSrc,
  `inputExt.toLowerCase() === ".mp4"`,
);
assertContains(
  "PART 7.3 short-circuit checks 1920 cap on both axes",
  normSrc,
  "probe.width <= 1920 &&\n        probe.height <= 1920",
);
assertContains(
  "PART 7.4 short-circuit sets exportMasterRef = originalFileRef",
  normSrc,
  "cb.markReady(pieceId, originalFileRef, false);",
);
// Critical: short-circuit must NOT call putBlob (no new IDB write).
// This is enforced by the structural ordering — putBlob only appears
// AFTER the short-circuit return. We assert that the first putBlob
// reference occurs AFTER the short-circuit's return statement.
const shortCircuitReturnIdx = normSrc.indexOf(
  `exportMasterRef: originalFileRef,
          transcoded: false,`,
);
const firstPutBlobIdx = normSrc.indexOf("await putBlob(");
assertTrue(
  "PART 7.5 putBlob NOT called in short-circuit path (only in transcode path, source-line-wise)",
  shortCircuitReturnIdx > 0 &&
    firstPutBlobIdx > 0 &&
    shortCircuitReturnIdx < firstPutBlobIdx,
  `shortCircuit@${shortCircuitReturnIdx} firstPutBlob@${firstPutBlobIdx}`,
);

// ════════════════════════════════════════════════════════════════
// PART 8 — Success commit on transcode path
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 8.1 normalized blob written to {pieceId}/master-normalized",
  normSrc,
  "const normalizedKey = `${pieceId}/master-normalized`;",
);
assertContains(
  "PART 8.2 putBlob writes the normalized key",
  normSrc,
  "await putBlob(normalizedKey, outBlob);",
);
assertContains(
  "PART 8.3 markReady called with normalizedKey and transcoded=true",
  normSrc,
  "cb.markReady(pieceId, normalizedKey, true);",
);

// ════════════════════════════════════════════════════════════════
// PART 9 — Failure path (truncated error)
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 9.1 outer try/catch in runner",
  normSrc,
  "} catch (err) {",
);
assertContains(
  "PART 9.2 error message truncated at 500 chars",
  normSrc,
  "raw.length > 500 ? raw.slice(0, 497)",
);
assertContains(
  "PART 9.3 markFailed called with truncated message",
  normSrc,
  "cb.markFailed(pieceId, msg);",
);

// ════════════════════════════════════════════════════════════════
// PART 10 — Cleanup is best-effort
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 10.1 deleteFile cleanup wrapped in try/catch",
  normSrc,
  "try {\n          await ff.deleteFile(inputName);\n          await ff.deleteFile(outputName);\n        } catch {",
);
assertContains(
  "PART 10.2 inFlightRuns cleanup in finally",
  normSrc,
  "inFlightRuns.delete(pieceId);",
);

// ════════════════════════════════════════════════════════════════
// PART 11 — Stale-run guard (race window after master replace)
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 11.1 fileRef re-read before commit",
  normSrc,
  "freshAfter.masterFootage?.fileRef !== originalFileRef",
);
assertContains(
  "PART 11.2 stale run discards output without writing IDB",
  normSrc,
  "Stale run discarded (master replaced).",
);

// ════════════════════════════════════════════════════════════════
// PART 12 — Capability probe
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 12.1 isMasterNormalizeSupported checks WebAssembly",
  normSrc,
  `typeof WebAssembly === "undefined"`,
);
assertContains(
  "PART 12.2 isMasterNormalizeSupported checks SharedArrayBuffer",
  normSrc,
  `typeof SharedArrayBuffer === "undefined"`,
);

// ════════════════════════════════════════════════════════════════
// Final tally
// ════════════════════════════════════════════════════════════════
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
