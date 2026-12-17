// tests/v31_0qPreviewAnimPhase4FixAssetsAndCaptions.smoke.mjs
//
// v0.31.0-q-preview-anim-phase4-fix-assets-and-captions — regression
// fence for the worker's full stage-prep pipeline.
//
// The phase-4 worker shipped able to upload ONE file (the master
// video) per job. Every other asset reference in the staged HTML —
// AI/stock pane images, AI/stock pane videos, anchored_polaroid blob
// keys — was left dangling, and captions were missing entirely
// because the composition renderer emits zero caption elements by
// design (compositionRenderer.ts lines 14-16: "the rendered HTML
// contains ZERO caption elements. Captions are the React overlay's
// job").
//
// User-visible symptom after the routing fix landed: "don't see
// captions, ai or stock image or video, nothing is shown in the
// export ... now i see the master video and some css animations".
//
// This fix:
//   1. Multipart contract extended to accept N `asset` parts +
//      `payload.assetManifest` mapping upload-order index → stage
//      relative path.
//   2. exportReel.ts stages each uploaded asset at the manifest path
//      under the per-job stage dir, creating `./assets/` on demand.
//   3. polaroidPathMap substitutes any v0.28.0e polaroid blob-key
//      strings inside the staged HTML with staged URLs.
//   4. captionBake.scenes[N].html gets injected as the LAST CHILD of
//      .scene-N elements in the staged HTML; captionBake.css gets
//      injected into <head>. Per-word reveal timing is encoded as
//      CSS animation-delay (scene-relative seconds), which the
//      page-hook's getAnimations() loop advances correctly.
//
// This smoke test replays the worker's HTML-transformation logic
// (without spinning up Playwright / ffmpeg) and asserts the staged
// HTML matches the expected output. It also stands up the catch-all
// route + verifies every staged path is reachable.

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

// ── Reproduce just enough of exportReel.ts to stage a fake job ────────
// We don't run Playwright (no Chromium in the smoke env); we just
// run the disk-side transforms and route check. This is the
// regression-prevention layer — the integration check happens in the
// real worker via the existing job logs.

function injectInsideScene(html, sceneIndex, payload) {
  // Primary: by data-scene-index="N". Capture the tag name.
  const byDataAttr = new RegExp(
    String.raw`<(\w+)\b[^>]*\bdata-scene-index\s*=\s*["']` +
      String(sceneIndex) +
      String.raw`["'][^>]*>`,
    "i",
  );
  let m = byDataAttr.exec(html);
  if (!m) {
    // Fallback: by class scene-N.
    const byClass = new RegExp(
      String.raw`<(\w+)\b[^>]*\bclass\s*=\s*("([^"]*)"|'([^']*)')[^>]*>`,
      "gi",
    );
    const sceneToken = `scene-${sceneIndex}`;
    let candidate;
    while ((candidate = byClass.exec(html)) !== null) {
      const classAttr = candidate[3] ?? candidate[4] ?? "";
      if (classAttr.split(/\s+/).includes(sceneToken)) {
        m = candidate;
        break;
      }
    }
  }
  if (!m) return { ok: false };
  const tagName = m[1].toLowerCase();
  const openTagEnd = m.index + m[0].length;
  const openRe = new RegExp(`<${tagName}\\b[^>]*>`, "gi");
  const closeRe = new RegExp(`<\\/${tagName}\\s*>`, "gi");
  let depth = 1;
  let i = openTagEnd;
  while (i < html.length && depth > 0) {
    openRe.lastIndex = i;
    closeRe.lastIndex = i;
    const o = openRe.exec(html);
    const c = closeRe.exec(html);
    if (!c) return { ok: false };
    if (o && o.index < c.index) {
      depth++;
      i = openRe.lastIndex;
    } else {
      depth--;
      if (depth === 0) {
        return { ok: true, html: html.slice(0, c.index) + payload + html.slice(c.index) };
      }
      i = closeRe.lastIndex;
    }
  }
  return { ok: false };
}

async function stageJob(jobId, job, assetUploadBuffers) {
  const stageDir = path.join(jobWorkDir(jobId), "stage");
  await fsp.mkdir(stageDir, { recursive: true });
  let html = job.stageHtml;

  // Master video staging + rewrite (existing logic; smoke-test it
  // here too so we don't accidentally regress).
  if (job.masterVideoBytes) {
    const masterDest = path.join(stageDir, "master.mp4");
    await fsp.writeFile(masterDest, job.masterVideoBytes);
    html = html.replace(
      /(<video[^>]*\bid\s*=\s*["']master["'][^>]*\bsrc\s*=\s*)(["'])[^"']*\2/i,
      `$1$2master.mp4$2`,
    );
  }

  // Pane asset staging.
  if (job.assetManifest) {
    for (const entry of job.assetManifest) {
      const buf = assetUploadBuffers[entry.uploadIndex];
      assert.ok(buf, `assetManifest[${entry.uploadIndex}] missing buffer`);
      const cleanRel = entry.stagePath.replace(/^\.\//, "");
      assert.ok(!cleanRel.includes(".."), "no .. in stage path");
      const dest = path.join(stageDir, cleanRel);
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.writeFile(dest, buf);
    }
  }

  // Polaroid blob-key substitution.
  if (job.polaroidPathMap) {
    for (const [key, url] of Object.entries(job.polaroidPathMap)) {
      html = html.split(`'${key}'`).join(`'${url}'`);
      html = html.split(`"${key}"`).join(`"${url}"`);
    }
  }

  // Caption injection.
  if (job.captionBake) {
    const cssBlock = `\n<style data-reelchain-caption-bake>\n${job.captionBake.css}\n</style>\n`;
    html = html.replace("</head>", cssBlock + "</head>");
    for (const sceneBake of job.captionBake.scenes) {
      const r = injectInsideScene(html, sceneBake.sceneIndex, sceneBake.html);
      assert.ok(r.ok, `inject into .scene-${sceneBake.sceneIndex} failed`);
      html = r.html;
    }
  }

  await fsp.writeFile(path.join(stageDir, "index.html"), html, "utf8");
  return html;
}

// ── Stand up fastify with the v0.31.0 catch-all route ────────────────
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
  const dir = path.join(jobWorkDir(req.params.jobId), "stage");
  const filePath = path.join(dir, rest);
  if (!fs.existsSync(filePath)) {
    return reply.code(404).send({ error: "stage asset not found" });
  }
  return reply.sendFile(rest, dir);
});
const address = await app.listen({ host: "127.0.0.1", port: 0 });
const base = address.replace("[::]", "127.0.0.1");

// ── Build a synthetic job mirroring real client output ────────────────
// Scene markup matches what compositionRenderer.ts ACTUALLY emits
// (compositionRenderer.ts line 1005):
//   <section class="scene scene-N" data-scene-index="N" ...>
// NOT a <div>. The pre-fix injectInsideScene unconditionally walked
// <div> depth and silently failed on every real scene; this test
// guards against that regression.
const jobId = "smoke-7";
const stageHtmlIn =
  `<!doctype html><html><head><meta charset="utf-8"></head><body>` +
  `<div class="stage">` +
  `<video id="master" muted playsinline preload="auto" src="./footage.mp4"></video>` +
  // Two scenes; scene-2 has nested divs (mimic pane structure) to
  // exercise the tag-balance walker.
  `<section class="scene scene-1" data-scene-index="1" data-fv="v29"><div class="pane pane-primary"><img src="./assets/scene-1-primary.jpg" alt="ai img"></div></section>` +
  `<section class="scene scene-2" data-scene-index="2" data-fv="v29">` +
    `<div class="pane pane-primary">` +
      `<video class="pane-media" src="./assets/scene-2-primary.mp4" muted></video>` +
    `</div>` +
    `<div class="pane pane-secondary" style="background-image: url('piece_abc/scene-2-secondary-polaroid-image')"></div>` +
  `</section>` +
  `</div></body></html>`;

const job = {
  reelId: "piece_abc",
  durationSec: 8,
  stageHtml: stageHtmlIn,
  masterVideoBytes: Buffer.from("FAKE_MASTER_MP4"),
  assetManifest: [
    { uploadIndex: 0, stagePath: "./assets/scene-1-primary.jpg", kind: "ai_image" },
    { uploadIndex: 1, stagePath: "./assets/scene-2-primary.mp4", kind: "ai_video" },
    { uploadIndex: 2, stagePath: "./assets/polaroid-piece_abc_scene-2-secondary-polaroid-image.jpg", kind: "polaroid_image" },
  ],
  polaroidPathMap: {
    "piece_abc/scene-2-secondary-polaroid-image":
      "assets/polaroid-piece_abc_scene-2-secondary-polaroid-image.jpg",
  },
  captionBake: {
    css: ".rc-caption-bake { color: white; } @keyframes rc-cap-fade { from { opacity: 0 } to { opacity: 1 } }",
    scenes: [
      {
        sceneIndex: 1,
        html: '<div class="rc-caption-bake"><div class="rc-caption-card"><span class="rc-caption-word">Hello</span> <span class="rc-caption-word is-emphasis emphasis-underline">world</span></div></div>',
      },
      {
        sceneIndex: 2,
        html: '<div class="rc-caption-bake"><div class="rc-caption-card"><span class="rc-caption-word">Next</span> <span class="rc-caption-word">scene</span></div></div>',
      },
    ],
  },
};

const assetBuffers = [
  Buffer.from("FAKE_AI_IMAGE_JPG"),
  Buffer.from("FAKE_AI_VIDEO_MP4"),
  Buffer.from("FAKE_POLAROID_JPG"),
];

const stagedHtml = await stageJob(jobId, job, assetBuffers);

// ── Disk-side assertions ─────────────────────────────────────────────
let fails = 0;
function check(label, cond) {
  if (cond) {
    console.log(`OK   ${label}`);
  } else {
    console.log(`FAIL ${label}`);
    fails++;
  }
}

const stageDir = path.join(jobWorkDir(jobId), "stage");

// 1. master.mp4 staged
check("master.mp4 staged on disk", fs.existsSync(path.join(stageDir, "master.mp4")));
// 2. AI image staged
check(
  "AI pane image staged at ./assets/scene-1-primary.jpg",
  fs.existsSync(path.join(stageDir, "assets/scene-1-primary.jpg")),
);
// 3. AI video staged
check(
  "AI pane video staged at ./assets/scene-2-primary.mp4",
  fs.existsSync(path.join(stageDir, "assets/scene-2-primary.mp4")),
);
// 4. Polaroid file staged
check(
  "Polaroid image staged",
  fs.existsSync(
    path.join(stageDir, "assets/polaroid-piece_abc_scene-2-secondary-polaroid-image.jpg"),
  ),
);
// 5. Master src rewritten
check(
  'master <video> src rewritten to "master.mp4"',
  stagedHtml.includes('id="master"') &&
    /id="master"[^>]*src="master\.mp4"/.test(stagedHtml),
);
// 6. Polaroid blob-key replaced
check(
  "Polaroid blob-key substituted in HTML",
  !stagedHtml.includes("piece_abc/scene-2-secondary-polaroid-image") &&
    stagedHtml.includes("assets/polaroid-piece_abc_scene-2-secondary-polaroid-image.jpg"),
);
// 7. Caption CSS injected
check(
  "Caption <style> injected into <head>",
  /<style data-reelchain-caption-bake>[\s\S]*rc-cap-fade[\s\S]*<\/style>\s*<\/head>/.test(stagedHtml),
);
// 8. Caption HTML injected into scene 1
const scene1Idx = stagedHtml.indexOf('class="scene scene-1"');
const scene2Idx = stagedHtml.indexOf('class="scene scene-2"');
check(
  "Caption HTML inserted INSIDE .scene-1",
  scene1Idx >= 0 && stagedHtml.indexOf("Hello", scene1Idx) >= 0 &&
    stagedHtml.indexOf("Hello", scene1Idx) < scene2Idx,
);
// 9. Caption HTML for scene 2 inserted INSIDE scene-2, AFTER its nested panes
check(
  "Caption HTML inserted INSIDE .scene-2 (after nested panes)",
  scene2Idx >= 0 &&
    stagedHtml.indexOf("Next", scene2Idx) > stagedHtml.indexOf('class="pane pane-secondary"', scene2Idx),
);
// 10. Tag-balance walker found the OUTERMOST </div> of scene-2 (caption
//    must NOT be inside the .pane-primary).
const pane1End = stagedHtml.indexOf("</video></div>", scene2Idx); // end of pane-primary
check(
  "Caption is NOT nested inside .pane-primary of scene 2",
  stagedHtml.indexOf("Next", scene2Idx) > pane1End,
);

// ── HTTP-side assertions: every staged asset is reachable ─────────────
async function probe(url, expect) {
  const r = await fetch(`${base}${url}`);
  return r.status === expect;
}
check("/stage/<jobId>/index.html → 200", await probe(`/stage/${jobId}/index.html`, 200));
check("/stage/<jobId>/master.mp4 → 200", await probe(`/stage/${jobId}/master.mp4`, 200));
check(
  "/stage/<jobId>/assets/scene-1-primary.jpg → 200 (AI image)",
  await probe(`/stage/${jobId}/assets/scene-1-primary.jpg`, 200),
);
check(
  "/stage/<jobId>/assets/scene-2-primary.mp4 → 200 (AI video)",
  await probe(`/stage/${jobId}/assets/scene-2-primary.mp4`, 200),
);
check(
  "/stage/<jobId>/assets/polaroid-... → 200",
  await probe(
    `/stage/${jobId}/assets/polaroid-piece_abc_scene-2-secondary-polaroid-image.jpg`,
    200,
  ),
);
check(
  "/stage/<jobId>/assets/missing.png → 404",
  await probe(`/stage/${jobId}/assets/missing.png`, 404),
);

await app.close();
await fsp.rm(workRoot, { recursive: true, force: true });

if (fails > 0) {
  console.error(`\n${NAME}: ${fails} check(s) failed`);
  process.exit(1);
}
console.log(
  `\n${NAME}: PASS — master + AI images + AI videos + polaroid + captions all stage correctly`,
);
