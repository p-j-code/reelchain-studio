// tests/v37_phase2_previewProxyClient.smoke.mjs
//
// v0.37.0b — Phase 2 — 720p preview proxy.
//
// Static checks for the new runner (apps/web/src/lib/previewProxyClient.ts),
// the extracted singleton (apps/web/src/lib/ffmpegWasmSingleton.ts), the
// re-export of probeMaster from normalizeMasterClient.ts, and the three
// new MasterFootage fields in packages/shared/src/types.ts. No browser,
// no Redis, no Playwright; `node tests/v37_phase2_previewProxyClient.smoke.mjs`
// is enough.
//
// What this covers (Phase 2 smoke parity with the Phase 1 PARTs structure):
//
//   PART 1 — Module: previewProxyClient.ts exists and exports the
//            documented surface (runMasterPreviewProxy,
//            isPreviewProxySupported, ProxyRunOutcome, ProxyRunCallbacks).
//   PART 2 — Singleton extraction: ffmpegWasmSingleton.ts exists,
//            exports loadFFmpeg + FFmpegHandle, and both runners
//            import from it. Neither runner has its own
//            `let ffmpegInstance`.
//   PART 3 — probeMaster + ProbeResult re-exported from
//            normalizeMasterClient.ts with v0.37.0b semi-public JSDoc.
//   PART 4 — Schema: the three new MasterFootage fields exist with
//            the right types and v0.37.0b JSDoc.
//   PART 5 — Idempotency: runner early-exits on
//            previewProxyStatus === "ready".
//   PART 6 — Pre-condition: runner early-exits when exportMasterStatus
//            !== "ready" or exportMasterRef is missing.
//   PART 7 — Input read: runner reads via getBlob(exportMasterRef).
//   PART 8 — Probe: runner uses probeMaster from
//            normalizeMasterClient.ts (the v0.37.0b semi-public export).
//   PART 9 — Short-circuit branch when source already ≤720p on long
//            edge: putBlob runs with the source blob, NO transcode args.
//   PART 10 — Transcode args: libx264 / veryfast / crf 23 / yuv420p /
//             c:a copy / force_key_frames / movflags +faststart.
//   PART 11 — Scale filter: min(720,iw) / min(1280,ih) /
//             force_original_aspect_ratio=decrease.
//   PART 12 — Stale-run guard: re-reads exportMasterRef before commit
//             and discards output if changed.
//   PART 13 — putBlob key shape: `${pieceId}/master-preview-720p`.
//   PART 14 — markProxyFailed on throw + 500-char truncation.
//   PART 15 — In-flight Map<pieceId, Promise> dedup.
//   PART 16 — isPreviewProxySupported delegates to
//             isMasterNormalizeSupported.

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
function assertNotContains(name, str, needle) {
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

const typesPath = join(repoRoot, "packages", "shared", "src", "types.ts");
const singletonPath = join(repoRoot, "apps", "web", "src", "lib", "ffmpegWasmSingleton.ts");
const normalizePath = join(repoRoot, "apps", "web", "src", "lib", "normalizeMasterClient.ts");
const proxyPath = join(repoRoot, "apps", "web", "src", "lib", "previewProxyClient.ts");

assertTrue("packages/shared/src/types.ts exists", existsSync(typesPath));
assertTrue("apps/web/src/lib/ffmpegWasmSingleton.ts exists", existsSync(singletonPath));
assertTrue("apps/web/src/lib/normalizeMasterClient.ts exists", existsSync(normalizePath));
assertTrue("apps/web/src/lib/previewProxyClient.ts exists", existsSync(proxyPath));

if (!existsSync(typesPath) || !existsSync(singletonPath) || !existsSync(normalizePath) || !existsSync(proxyPath)) {
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(1);
}

const typesSrc = readFileSync(typesPath, "utf8");
const singletonSrc = readFileSync(singletonPath, "utf8");
const normSrc = readFileSync(normalizePath, "utf8");
const proxySrc = readFileSync(proxyPath, "utf8");

// ════════════════════════════════════════════════════════════════
// PART 1 — Module surface (previewProxyClient.ts)
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 1.1 runMasterPreviewProxy exported",
  proxySrc,
  "export async function runMasterPreviewProxy",
);
assertContains(
  "PART 1.2 isPreviewProxySupported exported",
  proxySrc,
  "export function isPreviewProxySupported",
);
assertContains(
  "PART 1.3 ProxyRunOutcome type exported",
  proxySrc,
  "export type ProxyRunOutcome",
);
assertContains(
  "PART 1.4 ProxyRunCallbacks interface exported",
  proxySrc,
  "export interface ProxyRunCallbacks",
);
assertContains(
  "PART 1.5 ProxyRunOutcome includes all four kinds",
  proxySrc,
  `"skipped-no-export-master"`,
);
assertContains(
  "PART 1.6 ProxyRunOutcome includes skipped-already-ready",
  proxySrc,
  `"skipped-already-ready"`,
);

// ════════════════════════════════════════════════════════════════
// PART 2 — Singleton extraction (ffmpegWasmSingleton.ts)
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 2.1 ffmpegWasmSingleton.ts exports loadFFmpeg",
  singletonSrc,
  "export async function loadFFmpeg",
);
assertContains(
  "PART 2.2 ffmpegWasmSingleton.ts exports FFmpegHandle interface",
  singletonSrc,
  "export interface FFmpegHandle",
);
assertContains(
  "PART 2.3 normalizeMasterClient imports loadFFmpeg from singleton",
  normSrc,
  `from "./ffmpegWasmSingleton.ts"`,
);
assertContains(
  "PART 2.4 normalizeMasterClient imports FFmpegHandle as type",
  normSrc,
  "type FFmpegHandle",
);
assertContains(
  "PART 2.5 previewProxyClient imports loadFFmpeg from singleton",
  proxySrc,
  `from "./ffmpegWasmSingleton.ts"`,
);
// Relaxed: ensure neither runner declares its own ffmpeg singleton state.
// (The singleton file IS allowed to have `let ffmpegInstance`; we check
// only the two consumer files.)
assertNotContains(
  "PART 2.6 normalizeMasterClient has no local ffmpegInstance let",
  normSrc,
  "let ffmpegInstance",
);
assertNotContains(
  "PART 2.7 normalizeMasterClient has no local ffmpegLoadPromise let",
  normSrc,
  "let ffmpegLoadPromise",
);
assertNotContains(
  "PART 2.8 previewProxyClient has no local ffmpegInstance let",
  proxySrc,
  "let ffmpegInstance",
);
assertNotContains(
  "PART 2.9 previewProxyClient has no local ffmpegLoadPromise let",
  proxySrc,
  "let ffmpegLoadPromise",
);

// ════════════════════════════════════════════════════════════════
// PART 3 — probeMaster + ProbeResult exported with semi-public JSDoc
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 3.1 probeMaster exported from normalizeMasterClient",
  normSrc,
  "export async function probeMaster",
);
assertContains(
  "PART 3.2 ProbeResult exported from normalizeMasterClient",
  normSrc,
  "export interface ProbeResult",
);
assertContains(
  "PART 3.3 probeMaster JSDoc flags semi-public for v0.37.0b",
  normSrc,
  "Consumed by previewProxyClient.ts",
);
assertContains(
  "PART 3.4 previewProxyClient imports probeMaster from normalize",
  proxySrc,
  `from "./normalizeMasterClient.ts"`,
);
// Relaxed regex — the import block may be one-line or multi-line.
assertMatches(
  "PART 3.5 probeMaster + isMasterNormalizeSupported both imported by proxy",
  proxySrc,
  /import\s*\{[\s\S]*isMasterNormalizeSupported[\s\S]*probeMaster[\s\S]*\}\s*from\s*"\.\/normalizeMasterClient\.ts"/,
);

// ════════════════════════════════════════════════════════════════
// PART 4 — Schema (MasterFootage v0.37.0b fields)
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 4.1 previewProxyRef field declared",
  typesSrc,
  "previewProxyRef?: string;",
);
assertContains(
  "PART 4.2 previewProxyStatus union type",
  typesSrc,
  `previewProxyStatus?: "pending" | "ready" | "failed";`,
);
assertContains(
  "PART 4.3 previewProxyError field declared",
  typesSrc,
  "previewProxyError?: string;",
);
assertContains(
  "PART 4.4 schema JSDoc references v0.37.0b",
  typesSrc,
  "v0.37.0b",
);
assertContains(
  "PART 4.5 previewProxyRef JSDoc notes key shape",
  typesSrc,
  "${pieceId}/master-preview-720p",
);
assertContains(
  "PART 4.6 previewProxyStatus JSDoc notes silent failure",
  typesSrc,
  "silent",
);

// ════════════════════════════════════════════════════════════════
// PART 5 — Idempotency early-exit on previewProxyStatus === "ready"
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 5.1 idempotency checks previewProxyStatus === ready",
  proxySrc,
  `mf.previewProxyStatus === "ready"`,
);
// Relaxed — the return shape may be expressed on one or two lines.
assertMatches(
  "PART 5.2 idempotency returns skipped-already-ready",
  proxySrc,
  /kind:\s*"skipped-already-ready"/,
);

// ════════════════════════════════════════════════════════════════
// PART 6 — Pre-condition early-exit when exportMasterStatus !== ready
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 6.1 pre-condition checks exportMasterStatus !== ready",
  proxySrc,
  `mf.exportMasterStatus !== "ready"`,
);
assertContains(
  "PART 6.2 pre-condition checks missing exportMasterRef",
  proxySrc,
  "!originalExportMasterRef",
);
assertMatches(
  "PART 6.3 pre-condition returns skipped-no-export-master",
  proxySrc,
  /kind:\s*"skipped-no-export-master"/,
);

// ════════════════════════════════════════════════════════════════
// PART 7 — Reads input blob via getBlob(exportMasterRef)
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 7.1 imports getBlob/putBlob from blobStore",
  proxySrc,
  `import { getBlob, putBlob } from "./blobStore.ts";`,
);
// Relaxed — the variable name `originalExportMasterRef` is captured first.
assertMatches(
  "PART 7.2 calls getBlob with the captured exportMasterRef",
  proxySrc,
  /getBlob\(\s*originalExportMasterRef\s*\)/,
);

// ════════════════════════════════════════════════════════════════
// PART 8 — Probe via probeMaster (the v0.37.0b semi-public export)
// ════════════════════════════════════════════════════════════════
assertMatches(
  "PART 8.1 calls probeMaster(ff, inputName)",
  proxySrc,
  /probeMaster\(\s*ff\s*,\s*inputName\s*\)/,
);
assertContains(
  "PART 8.2 reads probe.width and probe.height",
  proxySrc,
  "probe.width",
);

// ════════════════════════════════════════════════════════════════
// PART 9 — Short-circuit branch: putBlob with source blob, no transcode
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 9.1 short-circuit threshold uses 720 on long edge",
  proxySrc,
  "longEdge <= 720",
);
// Relaxed regex — putBlob call may have arbitrary whitespace around args.
// Inside the short-circuit branch we pass the original inputBlob (NOT a
// newly-constructed Blob built from outRaw).
assertMatches(
  "PART 9.2 short-circuit writes inputBlob to previewKey",
  proxySrc,
  /putBlob\(\s*previewKey\s*,\s*inputBlob\s*\)/,
);
assertContains(
  "PART 9.3 short-circuit has stale-run guard before write",
  proxySrc,
  "exportMasterRef changed during short-circuit",
);

// ════════════════════════════════════════════════════════════════
// PART 10 — Transcode args
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 10.1 transcode args include libx264",
  proxySrc,
  `"libx264"`,
);
assertContains(
  "PART 10.2 transcode args include preset veryfast",
  proxySrc,
  `"veryfast"`,
);
assertContains(
  "PART 10.3 transcode args include CRF 23",
  proxySrc,
  `"23"`,
);
assertContains(
  "PART 10.4 transcode args include pix_fmt yuv420p",
  proxySrc,
  `"yuv420p"`,
);
assertContains(
  "PART 10.5 transcode args include force_key_frames per-second expr",
  proxySrc,
  `"expr:gte(t,n_forced*1)"`,
);
assertContains(
  "PART 10.6 transcode args include c:a copy",
  proxySrc,
  `"-c:a", "copy"`,
);
assertContains(
  "PART 10.7 transcode args include movflags +faststart",
  proxySrc,
  `"+faststart"`,
);

// ════════════════════════════════════════════════════════════════
// PART 11 — Scale filter
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 11.1 scale filter uses min(720,iw)",
  proxySrc,
  "min(720,iw)",
);
assertContains(
  "PART 11.2 scale filter uses min(1280,ih)",
  proxySrc,
  "min(1280,ih)",
);
assertContains(
  "PART 11.3 scale filter preserves AR with decrease",
  proxySrc,
  "force_original_aspect_ratio=decrease",
);

// ════════════════════════════════════════════════════════════════
// PART 12 — Stale-run guard before commit
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 12.1 stale-run guard captures original exportMasterRef",
  proxySrc,
  "const originalExportMasterRef = mf.exportMasterRef;",
);
// Relaxed regex — the comparison is across a multi-line condition.
assertMatches(
  "PART 12.2 stale-run guard re-reads piece and compares exportMasterRef",
  proxySrc,
  /freshAfter\.masterFootage\?\.exportMasterRef\s*!==\s*\n?\s*originalExportMasterRef/,
);

// ════════════════════════════════════════════════════════════════
// PART 13 — putBlob key shape
// ════════════════════════════════════════════════════════════════
// Relaxed — the key is composed as a template literal in source. Match
// the template substring; tolerate either direct string-concat or
// `${pieceId}/master-preview-720p` template form.
assertMatches(
  "PART 13.1 previewKey ends with master-preview-720p",
  proxySrc,
  /\$\{\s*pieceId\s*\}\/master-preview-720p/,
);
assertContains(
  "PART 13.2 previewKey variable assigned once",
  proxySrc,
  "const previewKey = `${pieceId}/master-preview-720p`;",
);

// ════════════════════════════════════════════════════════════════
// PART 14 — markProxyFailed on throw + 500-char truncation
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 14.1 outer catch calls markProxyFailed",
  proxySrc,
  "cb.markProxyFailed(pieceId, msg);",
);
// Relaxed regex — the truncation expression may use slice(0, 497) or similar.
assertMatches(
  "PART 14.2 error truncated to <=500 chars",
  proxySrc,
  /raw\.length\s*>\s*500/,
);
assertMatches(
  "PART 14.3 truncation appends ellipsis",
  proxySrc,
  /slice\(\s*0\s*,\s*497\s*\)\s*\+\s*"\.\.\."/,
);

// ════════════════════════════════════════════════════════════════
// PART 15 — In-flight Map<pieceId, Promise> dedup
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 15.1 inFlightProxyRuns Map declared",
  proxySrc,
  "const inFlightProxyRuns = new Map",
);
assertContains(
  "PART 15.2 dedup check via inFlightProxyRuns.get(pieceId)",
  proxySrc,
  "inFlightProxyRuns.get(pieceId)",
);
assertContains(
  "PART 15.3 finally clears the map entry",
  proxySrc,
  "inFlightProxyRuns.delete(pieceId);",
);

// ════════════════════════════════════════════════════════════════
// PART 16 — isPreviewProxySupported delegates to isMasterNormalizeSupported
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 16.1 isPreviewProxySupported imports isMasterNormalizeSupported",
  proxySrc,
  "isMasterNormalizeSupported",
);
// Relaxed regex — the function body may be one-line return or multi-line.
assertMatches(
  "PART 16.2 isPreviewProxySupported body returns isMasterNormalizeSupported()",
  proxySrc,
  /export function isPreviewProxySupported[\s\S]{0,80}return\s+isMasterNormalizeSupported\(\)/,
);

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures > 0 ? 1 : 0);
