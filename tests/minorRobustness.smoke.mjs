// tests/minorRobustness.smoke.mjs
//
// Phase 10 smoke — three independent robustness fixes.
//
//  Group A (m4): createBackup surfaces skipped blobs
//  Group B (m9): bakePlayerScript handles embedded </script> tokens
//  Group C (m10): deterministicExport fps guard

import assert from "node:assert/strict";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === "function") {
      return r.then(
        () => { console.log(`PASS: ${name}`); passed++; },
        (err) => { console.error(`FAIL: ${name}\n  ${err}`); failed++; },
      );
    }
    console.log(`PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`FAIL: ${name}\n  ${err}`);
    failed++;
  }
}

// ---------------------------------------------------------------------------
// Group A — m4: createBackup surfaces skipped blobs
// ---------------------------------------------------------------------------

const { createBackup } = await import("../apps/web/src/lib/vault/createBackup.ts");

// Minimal piece fixture
function makePiece(id) {
  return {
    id,
    label: `Piece ${id}`,
    updatedAt: new Date().toISOString(),
    storyboard: { scenes: [] },
  };
}

// Minimal BackupSources factory
function makeSources({ pieceIds, blobMap }) {
  const pieces = Object.fromEntries(pieceIds.map((id) => [id, makePiece(id)]));
  return {
    pieces,
    aiAnimations: {},
    listBlobKeysForPiece: async (pieceId) =>
      Object.keys(blobMap).filter((k) => k.startsWith(pieceId + "/")),
    getBlob: async (key) => blobMap[key] ?? null,
    appVersion: "test",
    piecesStoreVersion: 1,
    aiAnimationsStoreVersion: 1,
    rendererDefaultFormatVersion: "v29",
    now: () => new Date("2026-01-01T00:00:00.000Z"),
  };
}

await test("A1: all blobs present → skippedBlobs is empty, blob is non-null", async () => {
  const blobData = new Uint8Array([1, 2, 3]);
  const sources = makeSources({
    pieceIds: ["p1"],
    blobMap: {
      "p1/scene-s1-primary.jpg": new Blob([blobData], { type: "image/jpeg" }),
    },
  });
  const result = await createBackup(sources);
  assert.ok(result.blob instanceof Blob, "blob should be a Blob");
  assert.equal(result.skippedBlobs.length, 0, "no blobs skipped");
});

await test("A2: one blob key returns null → skippedBlobs includes entry", async () => {
  const sources = makeSources({
    pieceIds: ["p1"],
    blobMap: {
      "p1/scene-s1-primary.jpg": null,
    },
  });
  const result = await createBackup(sources);
  assert.equal(result.skippedBlobs.length, 1, "one blob skipped");
  assert.equal(result.skippedBlobs[0].pieceId, "p1");
  assert.equal(result.skippedBlobs[0].blobKey, "p1/scene-s1-primary.jpg");
});

await test("A3: three blob keys, two null → skippedBlobs has two entries", async () => {
  const sources = makeSources({
    pieceIds: ["p1"],
    blobMap: {
      "p1/scene-s1-primary.jpg": new Blob([new Uint8Array([1])], { type: "image/jpeg" }),
      "p1/scene-s2-primary.jpg": null,
      "p1/scene-s3-primary.jpg": null,
    },
  });
  const result = await createBackup(sources);
  assert.equal(result.skippedBlobs.length, 2);
  const skippedKeys = result.skippedBlobs.map((s) => s.blobKey);
  assert.ok(skippedKeys.includes("p1/scene-s2-primary.jpg"));
  assert.ok(skippedKeys.includes("p1/scene-s3-primary.jpg"));
});

await test("A4: zero pieces → skippedBlobs is empty", async () => {
  const sources = makeSources({ pieceIds: [], blobMap: {} });
  const result = await createBackup(sources);
  assert.equal(result.skippedBlobs.length, 0);
  assert.ok(result.blob instanceof Blob);
});

// ---------------------------------------------------------------------------
// Group B — m9: bakePlayerScript handles embedded </script> tokens
// ---------------------------------------------------------------------------

const { bakePlayerScript, PLAYER_SCRIPT_VERSION } = await import(
  "../apps/web/src/lib/bakePlayerScript.ts"
);

const VERSION_MARKER = `/*!rcplayer:v${PLAYER_SCRIPT_VERSION}*/`;

// Build a minimal HTML fixture with a SCENES_META script whose content
// contains the literal string </script>, followed by a player script.
function makeHtmlWithScenesMetaAndPlayer(playerContent) {
  return [
    "<html><head></head><body>",
    `<script id="scenes-meta">var SCENES_META = "fake </script> data";</script>`,
    `<script>`,
    playerContent,
    `</script>`,
    "</body></html>",
  ].join("\n");
}

const scenes = [{ durationSec: 3 }];
const totalDurationSec = 3;

await test("B1: re-bake with VERSION_MARKER present — SCENES_META script unchanged, player replaced", () => {
  // First bake: inject into the player script slot (lastIndexOf path)
  const initialHtml = makeHtmlWithScenesMetaAndPlayer("// old player");
  const firstBaked = bakePlayerScript({ html: initialHtml, scenes, totalDurationSec });

  // Confirm VERSION_MARKER was injected
  assert.ok(firstBaked.includes(VERSION_MARKER), "first bake should contain VERSION_MARKER");

  // SCENES_META script should be unchanged
  assert.ok(
    firstBaked.includes(`var SCENES_META = "fake </script> data";`),
    "SCENES_META content should survive the first bake",
  );

  // Second bake: uses VERSION_MARKER path
  const secondBaked = bakePlayerScript({ html: firstBaked, scenes, totalDurationSec });

  assert.ok(secondBaked.includes(VERSION_MARKER), "(b) player script replaced — marker present");
  assert.ok(
    secondBaked.includes(`var SCENES_META = "fake </script> data";`),
    "(a) SCENES_META unchanged after second bake",
  );
  assert.ok(
    secondBaked.includes(`fake </script> data`),
    "(c) spurious </script> from SCENES_META still present",
  );

  // Confirm SCENES_META script tag is still intact
  assert.ok(
    secondBaked.includes(`<script id="scenes-meta">`),
    "SCENES_META script opening tag preserved",
  );
});

await test("B2: first bake without VERSION_MARKER — player injected via lastIndexOf path", () => {
  const html = makeHtmlWithScenesMetaAndPlayer("// old player script");
  const baked = bakePlayerScript({ html, scenes, totalDurationSec });
  assert.ok(baked.includes(VERSION_MARKER), "VERSION_MARKER injected on first bake");
  // lastIndexOf path should replace the bottom script
  assert.ok(!baked.includes("// old player script"), "old player content removed");
});

await test("B3: HTML without VERSION_MARKER and without </script> → injects before </body>", () => {
  const html = "<html><body><p>hello</p></body></html>";
  const baked = bakePlayerScript({ html, scenes, totalDurationSec });
  assert.ok(baked.includes(VERSION_MARKER), "marker injected");
  assert.ok(baked.includes("</body>"), "closing body tag preserved");
  const markerIdx = baked.indexOf(VERSION_MARKER);
  const bodyIdx = baked.indexOf("</body>");
  assert.ok(markerIdx < bodyIdx, "script injected before </body>");
});

await test("B4: HTML without </body> and without <script> → returns unchanged + console.warn", () => {
  const html = "<html><body><p>no body close</p></html>";
  // Suppress the console.warn for cleaner test output
  const origWarn = console.warn;
  let warnCalled = false;
  console.warn = () => { warnCalled = true; };
  const baked = bakePlayerScript({ html, scenes, totalDurationSec });
  console.warn = origWarn;
  assert.equal(baked, html, "HTML returned unchanged");
  assert.ok(warnCalled, "console.warn was called");
});

// ---------------------------------------------------------------------------
// Group C — m10: deterministicExport fps guard
// ---------------------------------------------------------------------------

const { exportReelDeterministic } = await import(
  "../apps/web/src/lib/deterministicExport.ts"
);

// A minimal opts that will hit the fps guard (before any iframe/DOM check)
// The fps guard fires before iframe contentDocument check because we pass
// a mock iframe with no contentDocument — but the fps guard is AFTER the
// iframe check. Let's look at the actual code order:
//   1. if (!iframe.contentDocument) throw
//   2. stage check
//   3. durationSec check
//   4. fps check (new)
// So we need a mock iframe WITH contentDocument + stage to reach the fps guard.

function makeMockOpts({ fps, durationSec = 5 }) {
  const stageMock = {};
  const docMock = { querySelector: () => stageMock };
  const iframeMock = { contentDocument: docMock };
  return {
    iframe: iframeMock,
    masterVideo: {},
    durationSec,
    fps,
    format: "webm",
  };
}

async function expectFpsError(opts, label) {
  try {
    await exportReelDeterministic(opts);
    assert.fail(`${label}: expected an error but none was thrown`);
  } catch (err) {
    assert.ok(
      /fps/i.test(err.message),
      `${label}: error should mention "fps", got: "${err.message}"`,
    );
  }
}

await test("C1: fps=0 → throws with message matching /fps/", async () => {
  await expectFpsError(makeMockOpts({ fps: 0 }), "C1");
});

await test("C2: fps=NaN → throws with message matching /fps/", async () => {
  await expectFpsError(makeMockOpts({ fps: NaN }), "C2");
});

await test("C3: fps=-1 → throws with message matching /fps/", async () => {
  await expectFpsError(makeMockOpts({ fps: -1 }), "C3");
});

await test("C4: fps=Infinity → throws with message matching /fps/", async () => {
  await expectFpsError(makeMockOpts({ fps: Infinity }), "C4");
});

await test("C5: fps=30 + durationSec=5 → no fps error (other errors are OK)", async () => {
  try {
    await exportReelDeterministic(makeMockOpts({ fps: 30, durationSec: 5 }));
    // No error thrown — that's fine too
  } catch (err) {
    assert.ok(
      !/fps/i.test(err.message),
      `C5: error should NOT mention "fps", got: "${err.message}"`,
    );
  }
});

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

console.log(`\nGroup A: 4 tests; Group B: 4 tests; Group C: 5 tests.`);
console.log(`TOTAL: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
