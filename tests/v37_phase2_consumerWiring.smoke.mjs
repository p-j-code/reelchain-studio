// tests/v37_phase2_consumerWiring.smoke.mjs
//
// v0.37.0b — Phase 2 — 720p preview proxy.
//
// Static checks for the consumer wiring across three files:
//
//   1. apps/web/src/store/piece.ts — setMasterFootage clears the
//      three v0.37.0b proxy fields; markReady schedules the proxy
//      via queueMicrotask; proxy callbacks use the DUAL-UPDATE
//      pattern (state.pieces[id] AND state.piece when current).
//   2. apps/web/src/lib/blobUrlForReel.ts — preview proxy preferred
//      over Phase 1's exportMasterRef when proxy status is "ready".
//   3. apps/web/src/components/ui/ReelPreview.tsx — useEffect deps
//      include previewProxyRef + previewProxyStatus.
//
// Highest-value assertion: PART 4 (DUAL-UPDATE). The reducer that
// patches state.pieces[id] but NOT state.piece is the silent bug
// from the Phase 0 finding — the active piece's data would be
// correct but the editor preview wouldn't re-render. Three reducers
// (markProxyPending / markProxyReady / markProxyFailed) × two
// assertions each = six checks.
//
// No browser, no Redis, no Playwright. Run with
// `node tests/v37_phase2_consumerWiring.smoke.mjs`.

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
function assertNotMatches(name, str, re) {
  if (typeof str === "string" && !re.test(str)) pass(name);
  else fail(`${name}: unexpectedly matched ${re}`);
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name); else fail(`${name}${hint ? " — " + hint : ""}`);
}
function assertMatches(name, str, re) {
  if (typeof str === "string" && re.test(str)) pass(name);
  else fail(`${name}: did not match ${re}`);
}

const piecesPath = join(repoRoot, "apps", "web", "src", "store", "piece.ts");
const blobUrlPath = join(repoRoot, "apps", "web", "src", "lib", "blobUrlForReel.ts");
const reelPreviewPath = join(repoRoot, "apps", "web", "src", "components", "ui", "ReelPreview.tsx");

assertTrue("apps/web/src/store/piece.ts exists", existsSync(piecesPath));
assertTrue("apps/web/src/lib/blobUrlForReel.ts exists", existsSync(blobUrlPath));
assertTrue("apps/web/src/components/ui/ReelPreview.tsx exists", existsSync(reelPreviewPath));

if (!existsSync(piecesPath) || !existsSync(blobUrlPath) || !existsSync(reelPreviewPath)) {
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(1);
}

const piecesSrc = readFileSync(piecesPath, "utf8");
const blobUrlSrc = readFileSync(blobUrlPath, "utf8");
const reelPreviewSrc = readFileSync(reelPreviewPath, "utf8");

// ════════════════════════════════════════════════════════════════
// PART 1 — setMasterFootage clears the three v0.37.0b proxy fields
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 1.1 setMasterFootage clears previewProxyRef",
  piecesSrc,
  "previewProxyRef: undefined,",
);
assertContains(
  "PART 1.2 setMasterFootage clears previewProxyStatus",
  piecesSrc,
  "previewProxyStatus: undefined,",
);
assertContains(
  "PART 1.3 setMasterFootage clears previewProxyError",
  piecesSrc,
  "previewProxyError: undefined,",
);

// ════════════════════════════════════════════════════════════════
// PART 2 — markReady schedules runMasterPreviewProxy via queueMicrotask
// ════════════════════════════════════════════════════════════════
// Relaxed from literal — call site indented inside `markReady`
// reducer block as of v0.37.0b; literal-match would brittle-couple
// to that nesting depth.
assertMatches(
  "PART 2.1 queueMicrotask schedules proxy after normalize ready",
  piecesSrc,
  /queueMicrotask\(\s*\(\)\s*=>\s*\{\s*runMasterPreviewProxy/,
);
assertContains(
  "PART 2.2 proxy scheduled with the pieceId param (id) and proxyCallbacks",
  piecesSrc,
  "runMasterPreviewProxy(id, proxyCallbacks)",
);
assertContains(
  "PART 2.3 backstop catch logs v0.37.0b tag",
  piecesSrc,
  "runMasterPreviewProxy backstop error",
);

// ════════════════════════════════════════════════════════════════
// PART 3 — Proxy scheduling gated on isPreviewProxySupported()
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 3.1 isPreviewProxySupported imported",
  piecesSrc,
  "isPreviewProxySupported,",
);
// Relaxed regex — the if-guard is on its own line preceding the
// queueMicrotask call. We check that the guard literally encloses
// the runMasterPreviewProxy call (the guard must come BEFORE the
// scheduling, not after).
assertMatches(
  "PART 3.2 isPreviewProxySupported gate precedes runMasterPreviewProxy",
  piecesSrc,
  /if\s*\(\s*isPreviewProxySupported\(\)\s*\)\s*\{[\s\S]{0,500}runMasterPreviewProxy/,
);

// ════════════════════════════════════════════════════════════════
// PART 4 — DUAL-UPDATE pattern across all three proxy reducers
//
// The reducer that patches state.pieces[id] but NOT state.piece is
// the silent bug from the Phase 0 finding. Each proxy reducer must
// produce BOTH:
//   - `pieces: { ...s.pieces, [id]: updated }`
//   - `piece: s.currentPieceId === id ? updated : s.piece`
//
// Six checks total: three reducers × two patches each. Regex-tolerant
// because the lines may be indented differently across reducers.
// ════════════════════════════════════════════════════════════════
// Relaxed from literal — each reducer's body is independently
// indented within the proxyCallbacks object literal as of v0.37.0b.
// A regex that anchors on the reducer name + the patch shape is the
// minimum check that catches the dual-update bug without coupling
// to whitespace.
assertMatches(
  "PART 4.1 markProxyPending patches pieces[id]",
  piecesSrc,
  /markProxyPending:[\s\S]{0,800}pieces:\s*\{\s*\.\.\.s\.pieces\s*,\s*\[id\]:\s*updated\s*\}/,
);
assertMatches(
  "PART 4.2 markProxyPending patches piece mirror via currentPieceId ternary",
  piecesSrc,
  /markProxyPending:[\s\S]{0,800}piece:\s*s\.currentPieceId\s*===\s*id\s*\?\s*updated\s*:\s*s\.piece/,
);
assertMatches(
  "PART 4.3 markProxyReady patches pieces[id]",
  piecesSrc,
  /markProxyReady:[\s\S]{0,800}pieces:\s*\{\s*\.\.\.s\.pieces\s*,\s*\[id\]:\s*updated\s*\}/,
);
assertMatches(
  "PART 4.4 markProxyReady patches piece mirror via currentPieceId ternary",
  piecesSrc,
  /markProxyReady:[\s\S]{0,800}piece:\s*s\.currentPieceId\s*===\s*id\s*\?\s*updated\s*:\s*s\.piece/,
);
assertMatches(
  "PART 4.5 markProxyFailed patches pieces[id]",
  piecesSrc,
  /markProxyFailed:[\s\S]{0,800}pieces:\s*\{\s*\.\.\.s\.pieces\s*,\s*\[id\]:\s*updated\s*\}/,
);
assertMatches(
  "PART 4.6 markProxyFailed patches piece mirror via currentPieceId ternary",
  piecesSrc,
  /markProxyFailed:[\s\S]{0,800}piece:\s*s\.currentPieceId\s*===\s*id\s*\?\s*updated\s*:\s*s\.piece/,
);

// ════════════════════════════════════════════════════════════════
// PART 5 — blobUrlForReel prefers previewProxyRef when status ready
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 5.1 blobUrlForReel checks previewProxyStatus === ready",
  blobUrlSrc,
  `mf.previewProxyStatus === "ready"`,
);
assertContains(
  "PART 5.2 blobUrlForReel assigns masterRefToUse from previewProxyRef",
  blobUrlSrc,
  "masterRefToUse = mf.previewProxyRef;",
);
// Relaxed regex — the proxy branch must come BEFORE the Phase 1
// exportMasterRef branch (precedence: proxy first, then 1080p).
assertMatches(
  "PART 5.3 proxy branch precedes exportMasterRef branch",
  blobUrlSrc,
  /previewProxyStatus[\s\S]{0,300}status\s*===\s*"ready"\s*&&\s*mf\.exportMasterRef/,
);

// ════════════════════════════════════════════════════════════════
// PART 6 — Phase 1 fallthrough to exportMasterRef preserved
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 6.1 Phase 1 exportMasterRef branch still present",
  blobUrlSrc,
  `status === "ready" && mf.exportMasterRef`,
);
assertContains(
  "PART 6.2 Phase 1 exportMasterRef assignment still present",
  blobUrlSrc,
  "masterRefToUse = mf.exportMasterRef;",
);

// ════════════════════════════════════════════════════════════════
// PART 7 — Fallthrough to fileRef preserved on Phase 1 failed/legacy
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 7.1 failed branch falls back to fileRef",
  blobUrlSrc,
  "masterRefToUse = mf.fileRef;",
);
assertContains(
  "PART 7.2 fallback warning unchanged from Phase 1",
  blobUrlSrc,
  "Preview using the original master",
);

// ════════════════════════════════════════════════════════════════
// PART 8 — ReelPreview.tsx deps include the two new proxy keys
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 8.1 useEffect deps include previewProxyStatus",
  reelPreviewSrc,
  "piece.masterFootage?.previewProxyStatus,",
);
assertContains(
  "PART 8.2 useEffect deps include previewProxyRef",
  reelPreviewSrc,
  "piece.masterFootage?.previewProxyRef,",
);

// ════════════════════════════════════════════════════════════════
// PART 9 — previewProxyStatus === "pending" is SILENT
// (does not set previewState = "pending")
// ════════════════════════════════════════════════════════════════
// Negative assertion: no branch in blobUrlForReel reads
// previewProxyStatus === "pending" AND sets previewState. This is
// the "silent optimization" contract — the proxy lifecycle is
// invisible while in flight.
assertNotMatches(
  "PART 9.1 blobUrlForReel has NO previewState branch for proxy pending",
  blobUrlSrc,
  /previewProxyStatus\s*===\s*"pending"[\s\S]{0,200}previewState\s*=/,
);
// Positive assertion: the only previewState assignments still reference
// only exportMasterStatus values (pending/failed/ready), not proxy ones.
assertContains(
  "PART 9.2 previewState=pending still gated on Phase 1 status only",
  blobUrlSrc,
  `} else if (status === "pending") {`,
);

// ════════════════════════════════════════════════════════════════
// PART 10 — previewProxyStatus === "failed" adds no warning banner
// ════════════════════════════════════════════════════════════════
assertNotMatches(
  "PART 10.1 blobUrlForReel has NO previewWarning assignment for proxy failed",
  blobUrlSrc,
  /previewProxyStatus\s*===\s*"failed"[\s\S]{0,200}previewWarning\s*=/,
);
// The warning string is Phase 1's exact wording and should still be the
// ONLY previewWarning emitted — keyed on exportMasterError, never on
// previewProxyError.
assertNotMatches(
  "PART 10.2 blobUrlForReel never references previewProxyError in warnings",
  blobUrlSrc,
  /previewWarning[\s\S]{0,400}previewProxyError/,
);

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures > 0 ? 1 : 0);
