// tests/v31_0qPreviewAnimPhase4FixStageRouting.smoke.mjs
//
// v0.31.0-q-preview-anim-phase4-fix-stage-routing — regression fence
// for the worker's stage-asset routing.
//
// The Phase 4 export-worker originally routed `/stage/<jobId>/<asset>`
// through `fastify-static` mounted at `prefix: "/stage/"`,
// `root: config.workRoot`, with a bespoke override for `index.html`
// only. Result: index.html resolved correctly to
// `${workRoot}/<jobId>/stage/index.html`, but every OTHER asset (in
// particular `master.mp4`) was looked up by fastify-static at
// `${workRoot}/<jobId>/<asset>` — missing the `stage/` subdir,
// returning 404.
//
// Chrome's `<video id="master" src="master.mp4">` 404'd, master.duration
// stayed NaN, the canonical player's scene-activation loop locked at
// scene 1, and every captured frame came out fully black. Audio still
// muxed correctly because ffmpeg reads the master from the local file
// path passed via `payload.masterVideoUrl`, never over HTTP.
//
// User-visible symptom: "audio-only, all-black video".
//
// The fix replaces the dual routing with a single per-job catch-all
// route that maps `/stage/<jobId>/*` to `${jobWorkDir(jobId)}/stage/*`.
// This test stands up the patched routes (no BullMQ / Playwright /
// ffmpeg dependencies) and probes every URL Chrome would request.

import Fastify from "fastify";
import fastifyCors from "@fastify/cors";
import fastifyMultipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const NAME = path.basename(__filename, ".smoke.mjs");

const workRoot = await fsp.mkdtemp(path.join(os.tmpdir(), `${NAME}-`));

function jobWorkDir(jobId) {
  return path.join(workRoot, jobId);
}

// ── Stage the exact filesystem layout exportReel.ts produces ─────────
const jobId = "smoke-42";
const stageDir = path.join(jobWorkDir(jobId), "stage");
await fsp.mkdir(stageDir, { recursive: true });
await fsp.writeFile(
  path.join(stageDir, "index.html"),
  '<!doctype html>' +
    '<video id="master" muted playsinline preload="auto" src="master.mp4"></video>' +
    '<img src="pane-7.png" alt="future asset">',
);
await fsp.writeFile(path.join(stageDir, "master.mp4"), "FAKE_VIDEO_BYTES");
await fsp.writeFile(path.join(stageDir, "pane-7.png"), "FAKE_PNG_BYTES");

// ── Bring up the patched routing in isolation ────────────────────────
const app = Fastify({ logger: false, bodyLimit: 25 * 1024 * 1024 });
await app.register(fastifyCors, { origin: true });
await app.register(fastifyMultipart, {
  limits: { fileSize: 500 * 1024 * 1024, files: 64, fields: 16 },
});
await app.register(fastifyStatic, {
  root: workRoot,
  serve: false,
  decorateReply: true,
});

app.get("/stage/:jobId/*", async (req, reply) => {
  const restRaw = req.params["*"];
  const rest = restRaw && restRaw.length > 0 ? restRaw : "index.html";
  const jobStageDir = path.join(jobWorkDir(req.params.jobId), "stage");
  const filePath = path.join(jobStageDir, rest);
  if (!fs.existsSync(filePath)) {
    return reply.code(404).send({ error: "stage asset not found" });
  }
  return reply.sendFile(rest, jobStageDir);
});

const address = await app.listen({ host: "127.0.0.1", port: 0 });
const base = address.replace("[::]", "127.0.0.1");

async function fetchExpect({ path: urlPath, status, contains }) {
  const r = await fetch(`${base}${urlPath}`);
  assert.equal(r.status, status, `${urlPath}: expected ${status}, got ${r.status}`);
  if (contains !== null && contains !== undefined) {
    const body = await r.text();
    assert.ok(
      body.includes(contains),
      `${urlPath}: body did not contain '${contains}': ${body.slice(0, 120)}`,
    );
  }
}

const cases = [
  { path: `/stage/${jobId}/index.html`,       status: 200, contains: 'video id="master"' },
  { path: `/stage/${jobId}/master.mp4`,       status: 200, contains: "FAKE_VIDEO_BYTES" },
  { path: `/stage/${jobId}/pane-7.png`,       status: 200, contains: "FAKE_PNG_BYTES" },
  { path: `/stage/${jobId}/`,                 status: 200, contains: 'video id="master"' },
  { path: `/stage/${jobId}/does-not-exist`,   status: 404, contains: null },
  { path: `/stage/${jobId}/../../etc/passwd`, status: 404, contains: null },
];

let failures = 0;
for (const c of cases) {
  try {
    await fetchExpect(c);
    console.log(`OK   ${c.status} ${c.path}`);
  } catch (err) {
    console.log(`FAIL ${c.path}: ${err.message}`);
    failures++;
  }
}

await app.close();
await fsp.rm(workRoot, { recursive: true, force: true });

if (failures > 0) {
  console.error(`\n${NAME}: ${failures} expectation(s) failed`);
  process.exit(1);
}
console.log(`\n${NAME}: PASS — every staged asset resolves at the flat URL the browser uses`);
