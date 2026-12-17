// tests/exportWorkerCleanup.smoke.mjs
//
// Phase 4 smoke — Export-worker disk hygiene + containment checks.
//
// What this covers:
//
//   Group C — containment check (m7). Tests the resolve+startsWith guard
//             in stageAssets. Verifies that traversal payloads are rejected
//             and normal / dot-dot-filename paths are allowed.
//
//   Group D — cleanup invariants (M2). Tests the underlying fsp.rm pattern
//             used by both the handler finally and the queue.ts processor
//             finally. Validates the helper works correctly before relying
//             on it for real job cleanup.
//
// Limitations (noted in the completion report):
//   - The HTTP-level handler cleanup (try/finally in POST /jobs) is NOT
//     tested here — it requires a running Fastify instance.
//   - The BullMQ processor finally cleanup is NOT tested here — it requires
//     Redis and a running worker.
//   - ffmpeg/ffprobe abort wiring (m6) is NOT tested — requires real ffmpeg
//     subprocess and would be flaky in CI.
//
// Run:
//   npx tsx tests/exportWorkerCleanup.smoke.mjs

import { mkdir, rm, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { randomBytes } from "node:crypto";

import { stageAssets } from "../apps/export-worker/src/exportReel/stagingAssets.ts";

// ─────────────────────────────────────────────────────────────────────────────
// Harness
// ─────────────────────────────────────────────────────────────────────────────

let passCount = 0;
let failCount = 0;

function pass(name) {
  passCount++;
  console.log(`PASS: ${name}`);
}

function fail(name, err) {
  failCount++;
  console.error(`FAIL: ${name}: ${err?.message ?? String(err)}`);
}

function assertTrue(name, value, msg = "") {
  if (value) {
    pass(name);
  } else {
    fail(name, new Error(`Expected truthy${msg ? ": " + msg : ""}, got ${JSON.stringify(value)}`));
  }
}

function assertEq(name, actual, expected) {
  if (actual === expected) {
    pass(name);
  } else {
    fail(name, new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`));
  }
}

async function makeTempDir() {
  const dir = join(tmpdir(), `smoke-cleanup-${randomBytes(4).toString("hex")}`);
  await mkdir(dir, { recursive: true });
  return dir;
}

async function fileExists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Group C — Containment check (m7)
// ─────────────────────────────────────────────────────────────────────────────
//
// stageAssets copies upload files into stageDir at the manifest-specified
// relative path. The new containment check uses path.resolve + startsWith
// (+ path.isAbsolute guard) instead of cleanRel.includes("..").

console.log("\n── Group C: containment check (m7) ─────────────────────────────");

let stageDir;
let uploadDir;

// C1: traversal via ".." rejected
{
  stageDir = await makeTempDir();
  uploadDir = await makeTempDir();
  const uploadFile = join(uploadDir, "upload-0.jpg");
  await writeFile(uploadFile, "fake-image-bytes");

  const logs = [];
  const job = {
    reelId: "test",
    stageHtml: "<html/>",
    durationSec: 5,
    assetManifest: [{ uploadIndex: 0, stagePath: "../../etc/passwd" }],
    assetUploadPaths: [uploadFile],
  };

  const { stagedCount } = await stageAssets(job, stageDir, (m) => logs.push(m));
  assertEq("C1: traversal via '..' → stagedCount 0", stagedCount, 0);
  assertTrue("C1: warning logged", logs.some((l) => l.includes("escapes stage dir") || l.includes("'..' ")));
  await rm(stageDir, { recursive: true, force: true });
  await rm(uploadDir, { recursive: true, force: true });
}

// C2: absolute path rejected
{
  stageDir = await makeTempDir();
  uploadDir = await makeTempDir();
  const uploadFile = join(uploadDir, "upload-0.jpg");
  await writeFile(uploadFile, "fake-image-bytes");

  const logs = [];
  const job = {
    reelId: "test",
    stageHtml: "<html/>",
    durationSec: 5,
    assetManifest: [{ uploadIndex: 0, stagePath: "/etc/passwd" }],
    assetUploadPaths: [uploadFile],
  };

  const { stagedCount } = await stageAssets(job, stageDir, (m) => logs.push(m));
  assertEq("C2: absolute path '/etc/passwd' → stagedCount 0", stagedCount, 0);
  assertTrue("C2: warning logged", logs.some((l) => l.includes("absolute") || l.includes("escapes")));
  await rm(stageDir, { recursive: true, force: true });
  await rm(uploadDir, { recursive: true, force: true });
}

// C3: dot-dot inside filename (safe) → allowed
{
  stageDir = await makeTempDir();
  uploadDir = await makeTempDir();
  const uploadFile = join(uploadDir, "upload-0.jpg");
  await writeFile(uploadFile, "fake-image-bytes");

  const logs = [];
  const job = {
    reelId: "test",
    stageHtml: "<html/>",
    durationSec: 5,
    assetManifest: [{ uploadIndex: 0, stagePath: "./assets/scene..jpg" }],
    assetUploadPaths: [uploadFile],
  };

  const { stagedCount } = await stageAssets(job, stageDir, (m) => logs.push(m));
  assertEq("C3: 'scene..jpg' filename allowed → stagedCount 1", stagedCount, 1);
  // File should be inside stageDir
  const dest = join(stageDir, "assets", "scene..jpg");
  assertTrue("C3: file staged inside stageDir", await fileExists(dest));
  await rm(stageDir, { recursive: true, force: true });
  await rm(uploadDir, { recursive: true, force: true });
}

// C4: normal relative path → staged
{
  stageDir = await makeTempDir();
  uploadDir = await makeTempDir();
  const uploadFile = join(uploadDir, "upload-0.jpg");
  await writeFile(uploadFile, "fake-image-bytes");

  const logs = [];
  const job = {
    reelId: "test",
    stageHtml: "<html/>",
    durationSec: 5,
    assetManifest: [{ uploadIndex: 0, stagePath: "./assets/scene-1-primary.jpg" }],
    assetUploadPaths: [uploadFile],
  };

  const { stagedCount } = await stageAssets(job, stageDir, (m) => logs.push(m));
  assertEq("C4: normal path → stagedCount 1", stagedCount, 1);
  const dest = join(stageDir, "assets", "scene-1-primary.jpg");
  assertTrue("C4: file staged inside stageDir", await fileExists(dest));
  await rm(stageDir, { recursive: true, force: true });
  await rm(uploadDir, { recursive: true, force: true });
}

// ─────────────────────────────────────────────────────────────────────────────
// Group D — Cleanup helpers (M2)
// ─────────────────────────────────────────────────────────────────────────────
//
// These test the fsp.rm pattern used by both the handler finally and the
// queue.ts processor finally, in isolation without BullMQ or HTTP.

console.log("\n── Group D: cleanup invariants (M2) ────────────────────────────");

// D1: workDir cleaned after failure simulation
{
  const workDir = await makeTempDir();
  await writeFile(join(workDir, "sentinel.txt"), "data");
  assertTrue("D1 pre: workDir exists before cleanup", await fileExists(workDir));

  await rm(workDir, { recursive: true, force: true });

  const exists = await fileExists(workDir);
  assertTrue("D1: workDir removed after rm (simulates processor finally)", !exists);
}

// D2: uploadDir cleaned on 413-equivalent path
{
  const ud = await makeTempDir();
  await writeFile(join(ud, "master.mp4"), "truncated-video-bytes");
  assertTrue("D2 pre: uploadDir exists before cleanup", await fileExists(ud));

  // Simulate the handler's finally block fire-and-forget on 413
  await rm(ud, { recursive: true, force: true });

  const exists = await fileExists(ud);
  assertTrue("D2: uploadDir removed after rm (simulates handler 413 finally)", !exists);
}

// ─────────────────────────────────────────────────────────────────────────────
// Summary
// ─────────────────────────────────────────────────────────────────────────────

console.log(`\n${passCount} passed, ${failCount} failed`);
process.exit(failCount > 0 ? 1 : 0);
