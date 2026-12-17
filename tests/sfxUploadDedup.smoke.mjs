// tests/sfxUploadDedup.smoke.mjs
//
// v0.38 fix-r4-3 — SFX upload dedup by catalog filename.
//
// Verifies that collectAssetsForWorker uploads each unique SFX catalog
// file exactly once, even when multiple SFX events share the same sfxId.
// Per-event startSec/gainDb must be preserved on individual sfxManifest
// entries that all point at the single shared uploadIndex.
//
// Run: npx tsx tests/sfxUploadDedup.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

const { collectAssetsForWorker } = await import(
  join(repoRoot, "apps/web/src/lib/collectAssetsForWorker.ts")
);

// ── Test infrastructure ──────────────────────────────────────────────────────
let passes = 0;
let failures = 0;
function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg, detail = "") {
  failures += 1;
  console.error(`FAIL: ${msg}${detail ? " — " + detail : ""}`);
}
function check(name, cond, detail = "") {
  if (cond) pass(name);
  else fail(name, String(detail));
}

// ── Mock fetch ───────────────────────────────────────────────────────────────
const originalFetch = globalThis.fetch;
const fetchedUrls = [];
const MOCK_BLOB = new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mpeg" });

function installMockFetch() {
  fetchedUrls.length = 0;
  globalThis.fetch = async (url) => {
    fetchedUrls.push(String(url));
    return { ok: true, blob: async () => MOCK_BLOB };
  };
}
function restoreFetch() {
  globalThis.fetch = originalFetch;
}

function makePiece(sfxEvents) {
  return {
    id: "test-piece",
    storyboard: { scenes: [] },
    sfx: sfxEvents,
  };
}

console.log("══════════════════════════════════════════════════════════");
console.log("  FIX-R4-3 — SFX upload dedup by catalog filename");
console.log("══════════════════════════════════════════════════════════");

// ── TC-D1 — 3 events sharing one sfxId → 1 upload, 3 sfxManifest entries ────
{
  installMockFetch();
  const piece = makePiece([
    { id: "e1", sfxId: "whoosh-1", startSec: 1.0 },
    { id: "e2", sfxId: "whoosh-1", startSec: 3.0 },
    { id: "e3", sfxId: "whoosh-1", startSec: 5.0 },
  ]);
  const r = await collectAssetsForWorker(piece);

  check("TC-D1 files.length === 1", r.files.length === 1, `got ${r.files.length}`);
  const sfxManifestEntries = r.manifest.filter((e) => e.stagePath.startsWith("sfx/"));
  check("TC-D1 manifest has 1 sfx entry", sfxManifestEntries.length === 1, `got ${sfxManifestEntries.length}`);
  check("TC-D1 sfxManifest.length === 3", r.sfxManifest.length === 3, `got ${r.sfxManifest.length}`);
  check(
    "TC-D1 all sfxManifest entries share uploadIndex",
    r.sfxManifest.every((e) => e.uploadIndex === r.sfxManifest[0].uploadIndex),
    JSON.stringify(r.sfxManifest.map((e) => e.uploadIndex)),
  );
  check(
    "TC-D1 all sfxManifest entries have stagePath sfx/whoosh-1.mp3",
    r.sfxManifest.every((e) => e.stagePath === "sfx/whoosh-1.mp3"),
    JSON.stringify(r.sfxManifest.map((e) => e.stagePath)),
  );
  check("TC-D1 startSec 1.0 preserved", !!r.sfxManifest.find((e) => e.startSec === 1.0));
  check("TC-D1 startSec 3.0 preserved", !!r.sfxManifest.find((e) => e.startSec === 3.0));
  check("TC-D1 startSec 5.0 preserved", !!r.sfxManifest.find((e) => e.startSec === 5.0));
  const whooshFetches = fetchedUrls.filter((u) => u.endsWith("whoosh-1.mp3")).length;
  check("TC-D1 fetch called exactly once for whoosh-1.mp3", whooshFetches === 1, `got ${whooshFetches}`);
  restoreFetch();
}

// ── TC-D2 — 2 distinct sfxIds → 2 uploads, 2 sfxManifest entries ─────────────
{
  installMockFetch();
  const piece = makePiece([
    { id: "e1", sfxId: "whoosh-1", startSec: 1.0 },
    { id: "e2", sfxId: "click-1", startSec: 2.0 },
  ]);
  const r = await collectAssetsForWorker(piece);

  check("TC-D2 files.length === 2", r.files.length === 2, `got ${r.files.length}`);
  const sfxManifestEntries = r.manifest.filter((e) => e.stagePath.startsWith("sfx/"));
  check("TC-D2 manifest has 2 sfx entries", sfxManifestEntries.length === 2, `got ${sfxManifestEntries.length}`);
  check("TC-D2 sfxManifest.length === 2", r.sfxManifest.length === 2, `got ${r.sfxManifest.length}`);
  const w = r.sfxManifest.find((e) => e.stagePath === "sfx/whoosh-1.mp3");
  const c = r.sfxManifest.find((e) => e.stagePath === "sfx/click-1.mp3");
  check("TC-D2 whoosh entry exists", !!w);
  check("TC-D2 click entry exists", !!c);
  check(
    "TC-D2 distinct uploadIndexes",
    w && c && w.uploadIndex !== c.uploadIndex,
    `whoosh=${w?.uploadIndex} click=${c?.uploadIndex}`,
  );
  check(
    "TC-D2 fetch called once for whoosh-1.mp3",
    fetchedUrls.filter((u) => u.endsWith("whoosh-1.mp3")).length === 1,
  );
  check(
    "TC-D2 fetch called once for click-1.mp3",
    fetchedUrls.filter((u) => u.endsWith("click-1.mp3")).length === 1,
  );
  restoreFetch();
}

// ── TC-D3 — Mixed: 3×whoosh + 2×click → 2 uploads, 5 sfxManifest entries ────
let savedR; // reuse in TC-D5
{
  installMockFetch();
  const piece = makePiece([
    { id: "e1", sfxId: "whoosh-1", startSec: 1.0 },
    { id: "e2", sfxId: "click-1", startSec: 2.0 },
    { id: "e3", sfxId: "whoosh-1", startSec: 3.0 },
    { id: "e4", sfxId: "click-1", startSec: 4.0 },
    { id: "e5", sfxId: "whoosh-1", startSec: 5.0 },
  ]);
  const r = await collectAssetsForWorker(piece);
  savedR = r;

  check("TC-D3 files.length === 2", r.files.length === 2, `got ${r.files.length}`);
  check("TC-D3 sfxManifest.length === 5", r.sfxManifest.length === 5, `got ${r.sfxManifest.length}`);

  // Build index: uploadIndex → stagePath from manifest[]
  const byIdx = Object.fromEntries(r.manifest.map((e) => [e.uploadIndex, e.stagePath]));
  let indexAligned = true;
  for (const sm of r.sfxManifest) {
    if (byIdx[sm.uploadIndex] !== sm.stagePath) {
      indexAligned = false;
      fail(
        `TC-D3 uploadIndex alignment`,
        `sfxManifest entry uploadIndex=${sm.uploadIndex} stagePath=${sm.stagePath} but manifest has ${byIdx[sm.uploadIndex]}`,
      );
    }
  }
  if (indexAligned) pass("TC-D3 every sfxManifest uploadIndex maps to correct stagePath in manifest");

  const sfxFetchedFiles = new Set(
    fetchedUrls.filter((u) => u.includes("/sfx/")).map((u) => u.split("/sfx/")[1]),
  );
  check("TC-D3 exactly 2 distinct sfx files fetched", sfxFetchedFiles.size === 2, JSON.stringify([...sfxFetchedFiles]));
  restoreFetch();
}

// ── TC-D4 — gainDb preserved per event; shared upload unaffected ─────────────
{
  installMockFetch();
  const piece = makePiece([
    { id: "e1", sfxId: "whoosh-1", startSec: 1.0, gainDb: -6 },
    { id: "e2", sfxId: "whoosh-1", startSec: 3.0 }, // no gainDb
  ]);
  const r = await collectAssetsForWorker(piece);

  check("TC-D4 sfxManifest.length === 2", r.sfxManifest.length === 2, `got ${r.sfxManifest.length}`);
  const e1 = r.sfxManifest.find((e) => e.startSec === 1.0);
  const e2 = r.sfxManifest.find((e) => e.startSec === 3.0);
  check("TC-D4 gainDb=-6 preserved on e1", e1?.gainDb === -6, `got ${e1?.gainDb}`);
  check("TC-D4 gainDb undefined on e2 (not set)", e2?.gainDb === undefined, `got ${e2?.gainDb}`);
  check(
    "TC-D4 both events share same uploadIndex",
    e1 && e2 && e1.uploadIndex === e2.uploadIndex,
    `e1=${e1?.uploadIndex} e2=${e2?.uploadIndex}`,
  );
  check("TC-D4 only 1 file uploaded for 2 events", r.files.length === 1, `got ${r.files.length}`);
  restoreFetch();
}

// ── TC-D5 — uploadIndex alignment (post-condition on TC-D3 result) ───────────
{
  const r = savedR;
  const byIdx = Object.fromEntries(r.manifest.map((e) => [e.uploadIndex, e.stagePath]));
  let contractHolds = true;
  for (const sm of r.sfxManifest) {
    if (r.files[sm.uploadIndex] === undefined) {
      fail("TC-D5 files[uploadIndex] exists", `uploadIndex=${sm.uploadIndex} is out of bounds (files.length=${r.files.length})`);
      contractHolds = false;
    }
    if (byIdx[sm.uploadIndex] !== sm.stagePath) {
      fail("TC-D5 manifest stagePath matches sfxManifest stagePath", `idx=${sm.uploadIndex} manifest=${byIdx[sm.uploadIndex]} sfxManifest=${sm.stagePath}`);
      contractHolds = false;
    }
  }
  if (contractHolds) pass("TC-D5 uploadIndex contract: files[idx] exists + manifest stagePath matches for all sfxManifest entries");
}

// ── Summary ──────────────────────────────────────────────────────────────────
console.log("");
console.log("══════════════════════════════════════════════════════════");
console.log(`${passes} passed, ${failures} failed`);
console.log("══════════════════════════════════════════════════════════");

if (failures > 0) process.exit(1);
