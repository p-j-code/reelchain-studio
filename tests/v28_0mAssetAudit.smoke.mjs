// tests/v28_0mAssetAudit.smoke.mjs
//
// v0.28.0m — Cross-origin asset audit + auto-download diagnostics.
//
// Why: across four prior export rounds the user has been unable to
// capture console output via DevTools — too much friction. As a
// result every taint fix in v0.28.0a..i has been a guess. v0.28.0m
// closes that loop with TWO always-on mechanisms:
//
//   1. Asset audit at export start. Walks the iframe `.stage` and
//      the parent `#export-caption-layer` and groups every
//      <img src>, <image href>, <audio>, <video>, inline-bg, and
//      computed-bg URL by protocol prefix.
//
//   2. Auto-downloaded `<filename>-diagnostics.txt` sibling alongside
//      the MP4 when the export had anything diagnostically
//      interesting (taint events, dropped renderers, or
//      blob:/https:/http: asset refs).
//
// This smoke covers:
//
//   STATIC TEXT CHECKS
//   - exportTrace.ts exposes auditCrossOriginAssets,
//     recordAssetAudit, getAssetAudits, resetAssetAudits,
//     bucketOfUrl, extractUrlsFromCssBg, hasNoteworthyExportEvents,
//     buildDiagnosticsReport.
//   - deterministicExport.ts imports + calls the audit at export
//     start, AND defines logAssetAuditSummary.
//   - AssembleStep.tsx imports hasNoteworthyExportEvents +
//     buildDiagnosticsReport AND wires the sibling-.txt download
//     after the MP4 download.
//   - package.json reflects v0.28.0-m.
//
//   RUNTIME CHECKS (jsdom DOM)
//   - bucketOfUrl correctly classifies blob/https/http/data/file/
//     relative/other.
//   - extractUrlsFromCssBg pulls quoted + unquoted url() tokens,
//     ignores gradients.
//   - auditCrossOriginAssets walks an iframe-shaped DOM and counts
//     each source kind correctly (img.src, image.href,
//     image.xlink:href, audio.src, video.src, inline-bg).
//   - data: bucket counted but only ONE representative entry kept
//     (so the .txt stays small even with many inline-base64 imgs).
//   - locator hint resolves to data-anim-id when an <img> sits
//     under [data-anim-id] (the polaroid-blob case).
//
//   COUNTERS + REPORT
//   - hasNoteworthyExportEvents truth table:
//       fresh state             → false
//       after recordTaint       → true
//       after dropped-renderer  → true
//       after audit with blob:  → true
//       after audit data: only  → false (data: is expected)
//   - buildDiagnosticsReport contains all the section markers and
//     surfaces the verbatim taint error + the audit's blob: URL
//     under the correct doc heading.
//
// Run: tsx tests/v28_0mAssetAudit.smoke.mjs

import { readFileSync } from "node:fs";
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
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}
function assertGt(name, actual, threshold) {
  if (typeof actual === "number" && actual > threshold) pass(name);
  else fail(`${name}: expected > ${threshold}, got ${actual}`);
}

// ── Static text checks ──────────────────────────────────────────
const traceSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/exportTrace.ts"),
  "utf8",
);
for (const sym of [
  "auditCrossOriginAssets",
  "recordAssetAudit",
  "getAssetAudits",
  "resetAssetAudits",
  "bucketOfUrl",
  "extractUrlsFromCssBg",
  "hasNoteworthyExportEvents",
  "buildDiagnosticsReport",
  "AssetAuditReport",
  "AssetAuditEntry",
  "AssetBucket",
  "AssetSource",
]) {
  assertContains(`exportTrace.ts exposes ${sym}`, traceSrc, sym);
}

const detSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts"),
  "utf8",
);
assertContains(
  "deterministicExport.ts imports auditCrossOriginAssets",
  detSrc,
  "auditCrossOriginAssets,",
);
assertContains(
  "deterministicExport.ts imports recordAssetAudit",
  detSrc,
  "recordAssetAudit,",
);
assertContains(
  "deterministicExport.ts imports resetAssetAudits",
  detSrc,
  "resetAssetAudits,",
);
assertContains(
  "deterministicExport.ts type-imports AssetAuditReport",
  detSrc,
  "import type { AssetAuditReport }",
);
assertContains(
  "deterministicExport.ts calls resetAssetAudits at export start",
  detSrc,
  "resetAssetAudits()",
);
assertContains(
  "deterministicExport.ts runs the iframe stage audit",
  detSrc,
  'auditCrossOriginAssets(\n      stage,\n      "iframe .stage"',
);
assertContains(
  "deterministicExport.ts runs the parent caption-layer audit",
  detSrc,
  '"parent #export-caption-layer"',
);
assertContains(
  "deterministicExport.ts records both audits",
  detSrc,
  "recordAssetAudit(stageAudit)",
);
assertContains(
  "deterministicExport.ts defines logAssetAuditSummary",
  detSrc,
  "function logAssetAuditSummary",
);
assertContains(
  "deterministicExport.ts swallows audit errors so export never breaks",
  detSrc,
  "Audit must never break the export.",
);

const assembleSrc = readFileSync(
  join(repoRoot, "apps/web/src/steps/assemble/hooks/useInAppExport.ts"),
  "utf8",
);
assertContains(
  "AssembleStep.tsx imports hasNoteworthyExportEvents",
  assembleSrc,
  "hasNoteworthyExportEvents",
);
assertContains(
  "AssembleStep.tsx imports buildDiagnosticsReport",
  assembleSrc,
  "buildDiagnosticsReport",
);
assertContains(
  "AssembleStep.tsx triggers the diagnostics .txt download",
  assembleSrc,
  "-diagnostics.txt",
);
assertContains(
  "AssembleStep.tsx wraps diagnostics download in a try/catch",
  assembleSrc,
  "diagnostics .txt build failed (non-fatal)",
);

const pkg = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);
// Any later v0.28.0-letter (n, o, p, ...) is also fine — this smoke
// validates the v0.28.0m features still exist, not that we're frozen
// at v0.28.0m. Each new phase has its own version check in its own smoke.
// v0.29.0e — widened to accept v0.29.x as well. The original
// regex was 0.28-only; v0.29.0a-d phases (which kept the v28 asset-
// audit features intact) all tripped this assertion. This smoke's
// concern is "v28m features still work", not "we're still in v28
// shipping window" — version-prefix gate widened accordingly.
// v0.31.0a — widened again for v0.30/v0.31+ phases (which continue
// to keep the v28m asset-audit features intact). Same rationale.
const versionOk = /^0\.(28|29|[3-9]\d?)\.(0-[a-z]+|\d+)$/.test(pkg.version);
assertEq("root package.json on a v0.28.0+ / v0.29.0+ version", versionOk, true);

// ── Runtime: import the module ──────────────────────────────────
//
// exportTrace.ts is browser-targeted but has no DOM imports of its
// own — it accepts a DOM node + optional Document. We can import
// it under tsx and run the runtime checks without a full browser.

// Set up a minimal `window` BEFORE importing the module so its
// flag-readers see a sane default (`isExportTraceEnabled` reads
// window.location on first call; we want the flag off by default).
globalThis.window = {
  location: { href: "https://reelchain.local/" },
  localStorage: {
    _data: {},
    getItem(k) {
      return this._data[k] ?? null;
    },
    setItem(k, v) {
      this._data[k] = v;
    },
  },
};

const trace = await import(
  join(repoRoot, "apps/web/src/lib/exportTrace.ts")
);
trace._resetExportTraceFlag();
trace._resetForceCanvasFallbackFlag();

// ── bucketOfUrl ─────────────────────────────────────────────────
assertEq("bucket: blob:abc", trace.bucketOfUrl("blob:https://x/y"), "blob:");
assertEq("bucket: data:", trace.bucketOfUrl("data:image/png;base64,AAA"), "data:");
assertEq("bucket: https:", trace.bucketOfUrl("https://fonts.gstatic.com/x"), "https:");
assertEq("bucket: //protocol-relative", trace.bucketOfUrl("//cdn.example.com/x"), "https:");
assertEq("bucket: http:", trace.bucketOfUrl("http://insecure.example/x"), "http:");
assertEq("bucket: file:", trace.bucketOfUrl("file:///foo"), "file:");
assertEq("bucket: relative path /", trace.bucketOfUrl("/footage.mp4"), "relative");
assertEq("bucket: relative path ./", trace.bucketOfUrl("./assets/img.png"), "relative");
assertEq("bucket: bare filename", trace.bucketOfUrl("logo.png"), "relative");
assertEq(
  "bucket: chrome-extension scheme is other",
  trace.bucketOfUrl("chrome-extension://abc/def"),
  "other",
);
assertEq("bucket: empty string is other", trace.bucketOfUrl(""), "other");

// ── extractUrlsFromCssBg ────────────────────────────────────────
assertEq(
  "extractUrls: none → []",
  JSON.stringify(trace.extractUrlsFromCssBg("none")),
  "[]",
);
assertEq(
  "extractUrls: empty → []",
  JSON.stringify(trace.extractUrlsFromCssBg("")),
  "[]",
);
assertEq(
  "extractUrls: linear-gradient (no url()) → []",
  JSON.stringify(
    trace.extractUrlsFromCssBg("linear-gradient(45deg, #fff, #000)"),
  ),
  "[]",
);
assertEq(
  "extractUrls: double-quoted url",
  JSON.stringify(trace.extractUrlsFromCssBg(`url("blob:https://x/y")`)),
  JSON.stringify(["blob:https://x/y"]),
);
assertEq(
  "extractUrls: single-quoted url",
  JSON.stringify(trace.extractUrlsFromCssBg(`url('https://x/y')`)),
  JSON.stringify(["https://x/y"]),
);
assertEq(
  "extractUrls: unquoted url",
  JSON.stringify(trace.extractUrlsFromCssBg(`url(/local/x.png)`)),
  JSON.stringify(["/local/x.png"]),
);
assertEq(
  "extractUrls: mixed url() + gradient picks only urls",
  JSON.stringify(
    trace.extractUrlsFromCssBg(
      `url("blob:abc"), linear-gradient(45deg, red, blue), url('data:image/png;base64,XYZ')`,
    ),
  ),
  JSON.stringify(["blob:abc", "data:image/png;base64,XYZ"]),
);

// ── auditCrossOriginAssets via jsdom ────────────────────────────
const { JSDOM } = await import("jsdom");
const dom = new JSDOM(
  `<!doctype html><html><body>
    <div class="stage" data-composition="solo">
      <div class="scene" data-composition="anchored_overlay">
        <div class="pane" data-anim-id="anchored_polaroid">
          <img class="polaroid-photo" src="blob:https://reelchain.local/abc-123" />
        </div>
        <div class="pane" data-anim-id="anchored_statbadge">
          <img src="https://fonts.gstatic.com/icon.png" />
          <img src="data:image/png;base64,AAAA" />
          <img src="data:image/png;base64,BBBB" />
          <img src="data:image/png;base64,CCCC" />
        </div>
        <div class="pane" data-anim-id="caption-card-bg"
             style="background-image: url('blob:https://reelchain.local/title-bg-456')">
        </div>
        <svg width="100" height="100">
          <image href="https://example.com/svg-image.png" x="0" y="0" />
          <image xlink:href="//cdn.example.com/sprite.svg" x="20" y="20" />
        </svg>
        <video src="./footage.mp4"></video>
        <audio src="https://audio.example.com/track.mp3"></audio>
      </div>
    </div>
  </body></html>`,
);
const stage = dom.window.document.querySelector(".stage");
trace.resetAssetAudits();
const audit = trace.auditCrossOriginAssets(
  stage,
  "iframe .stage",
  dom.window.document,
);

assertEq("audit: doc label preserved", audit.doc, "iframe .stage");
assertGt(
  "audit: totalCount > 5 (img+image+audio+video+inline-bg)",
  audit.totalCount,
  5,
);
assertEq(
  "audit: blob: count = 2 (polaroid src + caption-card-bg inline-bg)",
  audit.countsByBucket["blob:"],
  2,
);
assertEq(
  "audit: https: count = 4 (statbadge img + svg image href + svg image xlink:href protocol-relative + audio)",
  audit.countsByBucket["https:"],
  4,
);
assertEq(
  "audit: data: count = 3 (three statbadge inline-base64 imgs)",
  audit.countsByBucket["data:"],
  3,
);
assertEq(
  "audit: relative count = 1 (./footage.mp4 video)",
  audit.countsByBucket["relative"],
  1,
);

// data: entries are de-duplicated to ONE representative sample
const dataEntries = audit.entries.filter((e) => e.bucket === "data:");
assertEq(
  "audit: data: bucket has only 1 sample entry (de-duplicated)",
  dataEntries.length,
  1,
);

// blob: entries surface the polaroid locator
const blobEntries = audit.entries.filter((e) => e.bucket === "blob:");
const polaroidEntry = blobEntries.find((e) =>
  e.context.includes("anchored_polaroid"),
);
assertEq(
  "audit: polaroid blob is locator-tagged with data-anim-id",
  polaroidEntry !== undefined,
  true,
);
assertEq(
  "audit: polaroid entry source is img.src",
  polaroidEntry?.source,
  "img.src",
);

// inline-bg blob (caption-card title) surfaces under its own anim-id
const captionBgEntry = blobEntries.find((e) =>
  e.context.includes("caption-card-bg"),
);
assertEq(
  "audit: caption-card inline-bg picks up data-anim-id locator",
  captionBgEntry !== undefined,
  true,
);
assertEq(
  "audit: caption-card entry source is inline-bg",
  captionBgEntry?.source,
  "inline-bg",
);

// SVG <image href> picks up correctly
const svgEntries = audit.entries.filter((e) => e.source === "image.href");
assertEq(
  "audit: svg <image href> bucket = https:",
  svgEntries[0]?.bucket,
  "https:",
);
const svgXEntries = audit.entries.filter(
  (e) => e.source === "image.xlink:href",
);
assertEq(
  "audit: svg <image xlink:href> tag picks up //protocol-relative",
  svgXEntries[0]?.bucket,
  "https:",
);

// ── recordAssetAudit / getAssetAudits round-trip ────────────────
trace.resetAssetAudits();
assertEq(
  "audits: empty after reset",
  trace.getAssetAudits().length,
  0,
);
trace.recordAssetAudit(audit);
trace.recordAssetAudit({
  doc: "parent #export-caption-layer",
  totalCount: 0,
  countsByBucket: {},
  entries: [],
});
assertEq("audits: 2 after two recordAssetAudit calls", trace.getAssetAudits().length, 2);

// ── hasNoteworthyExportEvents truth table ───────────────────────
trace.resetTraceCounters();
trace.resetAssetAudits();
assertEq(
  "noteworthy: fresh state → false",
  trace.hasNoteworthyExportEvents(),
  false,
);

trace.recordTaint(2, "rendered canvas is tainted");
assertEq(
  "noteworthy: after recordTaint → true",
  trace.hasNoteworthyExportEvents(),
  true,
);

trace.resetTraceCounters();
trace.recordAnimDroppedNoRenderer("anchored_polaroid");
assertEq(
  "noteworthy: after dropped-renderer → true",
  trace.hasNoteworthyExportEvents(),
  true,
);

trace.resetTraceCounters();
trace.resetAssetAudits();
trace.recordAssetAudit({
  doc: "iframe .stage",
  totalCount: 1,
  countsByBucket: { "blob:": 1 },
  entries: [
    {
      bucket: "blob:",
      source: "img.src",
      url: "blob:abc",
      context: "[data-anim-id=\"anchored_polaroid\"]",
    },
  ],
});
assertEq(
  "noteworthy: audit with blob: → true",
  trace.hasNoteworthyExportEvents(),
  true,
);

trace.resetAssetAudits();
trace.recordAssetAudit({
  doc: "iframe .stage",
  totalCount: 5,
  countsByBucket: { "data:": 5 },
  entries: [],
});
assertEq(
  "noteworthy: audit with ONLY data: refs → false (data: is expected)",
  trace.hasNoteworthyExportEvents(),
  false,
);

trace.resetAssetAudits();
trace.recordAssetAudit({
  doc: "iframe .stage",
  totalCount: 2,
  countsByBucket: { relative: 2 },
  entries: [],
});
assertEq(
  "noteworthy: audit with ONLY relative refs → false",
  trace.hasNoteworthyExportEvents(),
  false,
);

// ── buildDiagnosticsReport content ──────────────────────────────
trace.resetTraceCounters();
trace.resetAssetAudits();
trace.recordFrame();
trace.recordFrame();
trace.recordTaint(1, "rendered canvas is tainted; SVG must contain a cross-origin reference");
trace.recordTaintModeEngaged(1);
trace.recordAnimDroppedNoRenderer("anchored_polaroid");
trace.recordAssetAudit({
  doc: "iframe .stage",
  totalCount: 3,
  countsByBucket: { "blob:": 1, "https:": 1, "data:": 1 },
  entries: [
    {
      bucket: "blob:",
      source: "img.src",
      url: "blob:https://reelchain.local/polaroid-abc",
      context: "[data-anim-id=\"anchored_polaroid\"]",
    },
    {
      bucket: "https:",
      source: "img.src",
      url: "https://fonts.gstatic.com/marker.png",
      context: "[data-anim-id=\"anchored_statbadge\"]",
    },
    {
      bucket: "data:",
      source: "img.src",
      url: "data:image/png;base64,AAA",
      context: "<img>",
    },
  ],
});

const report = trace.buildDiagnosticsReport({
  pageUrl: "https://reelchain.test.local/assemble?piece=abc",
  appVersion: "0.28.0-m-test",
  timestamp: "2026-05-07T15:00:00.000Z",
  exportFilename: "test-reel.mp4",
});

assertContains("report: header has app version", report, "0.28.0-m-test");
assertContains("report: header has timestamp", report, "2026-05-07T15:00:00");
assertContains("report: header has page URL", report, "reelchain.test.local");
assertContains("report: header has export filename", report, "test-reel.mp4");
assertContains(
  "report: trace summary section heading",
  report,
  "EXPORT TRACE SUMMARY",
);
assertContains(
  "report: surfaces verbatim taint error message",
  report,
  "rendered canvas is tainted; SVG must contain a cross-origin reference",
);
assertContains(
  "report: lists dropped-renderer animations",
  report,
  "ANIMATIONS DROPPED (no canvas renderer registered)",
);
assertContains(
  "report: dropped-renderer entry shows anchored_polaroid",
  report,
  "anchored_polaroid",
);
assertContains(
  "report: asset-audit section under iframe doc",
  report,
  "ASSET AUDIT — iframe .stage",
);
assertContains(
  "report: surfaces blob: bucket",
  report,
  "blob: (1)",
);
assertContains(
  "report: surfaces blob URL verbatim",
  report,
  "blob:https://reelchain.local/polaroid-abc",
);
assertContains(
  "report: surfaces https URL verbatim",
  report,
  "https://fonts.gstatic.com/marker.png",
);
assertContains(
  "report: surfaces locator under blob URL",
  report,
  '[data-anim-id="anchored_polaroid"]',
);
assertContains(
  "report: footer guides user on what to do with file",
  report,
  "Upload this .txt alongside the .mp4",
);

// Sanity: the report stays under 1MB for plausible inputs.
assertEq(
  "report: byte size sane (< 50KB) for small fixture",
  report.length < 50 * 1024,
  true,
);

// Cleanup.
trace.resetAssetAudits();
trace.resetTraceCounters();
delete globalThis.window;

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures > 0 ? 1 : 0);
