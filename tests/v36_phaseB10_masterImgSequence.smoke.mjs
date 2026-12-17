// tests/v36_phaseB10_masterImgSequence.smoke.mjs
//
// v0.36-phase-B10 — master frame img-sequence static guard.
//
// Scope (see CHANGELOG-v0.36-phase-B10-master-img-sequence.md):
//   Architecture switch from <video>.currentTime seeking to <img>.src
//   swap for the master visual layer:
//     1. preExtractMasterFrames helper spawns ffmpeg before browser
//        launch, decodes every frame of master.mp4 to JPEG files.
//     2. HTML surgery in the worker rewrites <video id="master"> and
//        master-clone <video class="pane-media" src="${masterRelUrl}">
//        into <img> elements with data attributes.
//     3. window.MASTER_FRAME_URLS / MASTER_FRAME_FPS injected via
//        addInitScript before PAGE_HOOK_SCRIPT runs.
//     4. PAGE_HOOK_SCRIPT Phase 1 in setTime swaps img.src per frame
//        (sync) and calls window.__reelchainPlayerSetActiveScene(t)
//        instead of master.currentTime = X + await seeked.
//     5. bakePlayerScript exposes __reelchainPlayerSetActiveScene as
//        the function-call entry point the worker invokes per frame.
//
// What B10 explicitly preserves:
//   - All B7 instrumentation surface (TIMING_ENABLED gate, [summary]
//     line shape, 21 fields including master.avg + master.timeouts —
//     semantics of those two fields are updated but field names and
//     line shape are byte-identical).
//   - B8 fix-A2 clone-seek cache for the asset-video pane path
//     (master-clone path is now img-based and bypasses Phase 4
//     altogether; the cache stays intact for the remaining
//     <video> clones, which are ai_video / stock_video panes).
//   - B8 fix-C single-rAF Phase 5.
//   - B9 fix-B3 JPEG capture (FRAME_EXT, FRAME_QUALITY, JPEG path).
//   - B9 fix-B5' platform-aware encoder detection in mux.ts.
//
// What B10 does NOT touch:
//   - mux.ts (audio path reads master.mp4 directly, independent of
//     the visual swap).
//   - compositionRenderer.ts — kept untouched in this ALT-C
//     architecture so live preview in the iframe still works.
//   - Dockerfile, CHROME_ARGS, cookbook scene system.
//
// Static-only checks. No Playwright, no Redis, no browser. Runs with
// `node tests/v36_phaseB10_masterImgSequence.smoke.mjs` (zero deps).
// Exit 0 on all PASS, 1 on any FAIL.

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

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
function assertMatches(name, str, re) {
  if (typeof str === "string" && re.test(str)) pass(name);
  else fail(`${name}: did not match ${re}`);
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name); else fail(`${name}${hint ? " — " + hint : ""}`);
}
function countMatches(str, re) {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  let n = 0; let m;
  while ((m = g.exec(str)) !== null) {
    n++;
    if (m.index === g.lastIndex) g.lastIndex++;
  }
  return n;
}

const exportReelPath = join(repoRoot, "apps", "export-worker", "src", "exportReel.ts");
const muxPath = join(repoRoot, "apps", "export-worker", "src", "mux.ts");
const playerScriptPath = join(repoRoot, "apps", "web", "src", "lib", "bakePlayerScript.ts");
const compRendererPath = join(repoRoot, "packages", "shared", "src", "render", "compositionRenderer.ts");
const normalizeMasterClientPath = join(repoRoot, "apps", "web", "src", "lib", "normalizeMasterClient.ts");
const changelogPath = join(repoRoot, "CHANGELOG-v0.36-phase-B10-master-img-sequence.md");

assertTrue("apps/export-worker/src/exportReel.ts exists", existsSync(exportReelPath));
assertTrue("apps/export-worker/src/mux.ts exists", existsSync(muxPath));
assertTrue("apps/web/src/lib/bakePlayerScript.ts exists", existsSync(playerScriptPath));
assertTrue("packages/shared/src/render/compositionRenderer.ts exists", existsSync(compRendererPath));
assertTrue("apps/web/src/lib/normalizeMasterClient.ts exists", existsSync(normalizeMasterClientPath));
if (
  !existsSync(exportReelPath) ||
  !existsSync(muxPath) ||
  !existsSync(playerScriptPath) ||
  !existsSync(compRendererPath) ||
  !existsSync(normalizeMasterClientPath)
) {
  console.log(`\n${passes} passed, ${failures} failed`); process.exit(1);
}

const exportReel = __c1ReadWorker(exportReelPath);
const mux = readFileSync(muxPath, "utf8");
const playerScript = readFileSync(playerScriptPath, "utf8");
const compRenderer = readFileSync(compRendererPath, "utf8");
const normalizeMasterClient = readFileSync(normalizeMasterClientPath, "utf8");

// ════════════════════════════════════════════════════════════════
// PART 1 — preExtractMasterFrames helper function
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 1.1 preExtractMasterFrames function declared",
  exportReel,
  "async function preExtractMasterFrames(",
);
assertContains(
  "PART 1.2 preExtractMasterFrames takes masterMp4Path arg",
  exportReel,
  "masterMp4Path: string",
);
assertContains(
  "PART 1.3 preExtractMasterFrames takes framesDir arg",
  exportReel,
  "framesDir: string",
);
assertContains(
  "PART 1.4 preExtractMasterFrames takes fps arg",
  exportReel,
  "fps: number",
);
assertContains(
  "PART 1.5 preExtractMasterFrames returns Promise<number>",
  exportReel,
  "): Promise<number>",
);
assertContains(
  "PART 1.6 spawn imported from node:child_process",
  exportReel,
  'import { spawn } from "node:child_process";',
);
assertContains(
  "PART 1.7 ffmpeg -vf chain begins with fps=",
  exportReel,
  '`fps=${fps},scale=',
);
assertContains(
  "PART 1.7a B10.2 ffmpeg scale uses in_range=auto (honour source range metadata)",
  exportReel,
  "in_range=auto",
);
assertContains(
  "PART 1.7b B10.2 ffmpeg scale uses out_range=pc (full-range JPEG output)",
  exportReel,
  "out_range=pc",
);
assertNotContains(
  "PART 1.7c B10.2 NO RGB intermediate in filter chain (B10.1's broken approach reverted)",
  exportReel,
  ",format=rgb24",
);
assertNotContains(
  // v0.36-phase-B10.9 — tightened from the bare token '"yuvj420p"'
  // to the encoder arg pattern. B10.2's actual concern was the
  // ffmpeg -pix_fmt encoder override; checking the bare token was
  // a fragile proxy that misfires once 'yuvj420p' appears as a
  // legitimate probe-value comparison (B10.9's isStandardPixFmt
  // accepts it as a JFIF/full-range alias of yuv420p). The arg-
  // sequence pattern below still catches the regression case
  // (re-introducing the -pix_fmt yuvj420p encoder override) while
  // permitting the probe-value comparison.
  "PART 1.7d B10.2 NO -pix_fmt yuvj420p override (mjpeg encoder default is sufficient)",
  exportReel,
  '"-pix_fmt",\n    "yuvj420p"',
);
assertContains(
  "PART 1.7e B10.2 sanity check on extracted JPEG file size",
  exportReel,
  "B10 pre-extract sanity check",
);
assertContains(
  "PART 1.7f B10.2 sanity check threshold is 1 KB minimum",
  exportReel,
  "st.size < 1024",
);
assertContains(
  "PART 1.8 ffmpeg args include -q:v 2 (mid-quality JPEG)",
  exportReel,
  '"-q:v",\n    "2"',
);
assertMatches(
  "PART 1.9 ffmpeg output pattern uses FRAME_PAD-digit zero-padded jpg",
  exportReel,
  /path\.join\(framesDir,\s*`%0\$\{FRAME_PAD\}d\.jpg`\)/,
);
assertContains(
  "PART 1.10 helper renames 1-indexed ffmpeg output to 0-indexed",
  exportReel,
  "renamed to 0-indexed",
);
assertContains(
  "PART 1.11 helper uses spawn() (not exec or execFile)",
  exportReel,
  'spawn("ffmpeg", args, { stdio:',
);
assertContains(
  "PART 1.12 helper captures stderr tail for failure diagnostic",
  exportReel,
  "stderrTail",
);

// ════════════════════════════════════════════════════════════════
// PART 2 — Pre-extract call site
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 2.1 preExtractMasterFrames invoked in master URL rewrite block",
  exportReel,
  "await preExtractMasterFrames(",
);
{
  const callIdx = exportReel.indexOf("await preExtractMasterFrames(");
  const launchIdx = exportReel.indexOf("await chromium.launch(");
  assertTrue(
    "PART 2.2 preExtractMasterFrames call is BEFORE chromium.launch",
    callIdx > 0 && launchIdx > 0 && callIdx < launchIdx,
  );
  const copyMasterIdx = exportReel.indexOf(
    "await fs.copyFile(job.masterVideoUrl, stageMasterPath);",
  );
  assertTrue(
    "PART 2.3 preExtractMasterFrames call is AFTER master fs.copyFile",
    copyMasterIdx > 0 && callIdx > copyMasterIdx,
  );
}
assertContains(
  "PART 2.4 extractedFrameCount populates masterFrameUrlsForInject",
  exportReel,
  "masterFrameUrlsForInject = urls;",
);
assertContains(
  "PART 2.5 masterFrameFpsForInject populated from preExtractFps",
  exportReel,
  "masterFrameFpsForInject = preExtractFps;",
);
assertContains(
  "PART 2.6 pre-extract failure caught and logged with fallback message",
  exportReel,
  "Falling back to legacy <video> master path",
);
assertContains(
  "PART 2.7 masterFrameUrlsForInject declared at function scope",
  exportReel,
  "let masterFrameUrlsForInject: string[] = [];",
);
assertContains(
  "PART 2.8 masterFrameFpsForInject declared at function scope",
  exportReel,
  "let masterFrameFpsForInject = 0;",
);

// ════════════════════════════════════════════════════════════════
// PART 3 — MASTER_FRAME_URLS / MASTER_FRAME_FPS injection
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 3.1 MASTER_FRAME_URLS injected via addInitScript",
  exportReel,
  "window.MASTER_FRAME_URLS = ",
);
assertContains(
  "PART 3.2 MASTER_FRAME_FPS injected via addInitScript",
  exportReel,
  "window.MASTER_FRAME_FPS = ",
);
assertContains(
  "PART 3.3 inject gated on masterFrameUrlsForInject.length > 0",
  exportReel,
  "if (masterFrameUrlsForInject.length > 0 && masterFrameFpsForInject > 0)",
);
{
  // The MASTER_FRAME_URLS addInitScript must run BEFORE the
  // PAGE_HOOK_SCRIPT addInitScript so the hook can read it on
  // first setTime call.
  const masterInjectIdx = exportReel.indexOf(
    "window.MASTER_FRAME_URLS = ",
  );
  const pageHookInjectIdx = exportReel.indexOf(
    "await context.addInitScript({ content: PAGE_HOOK_SCRIPT });",
  );
  assertTrue(
    "PART 3.4 MASTER_FRAME_URLS inject is BEFORE PAGE_HOOK_SCRIPT inject",
    masterInjectIdx > 0 &&
      pageHookInjectIdx > 0 &&
      masterInjectIdx < pageHookInjectIdx,
  );
}
assertContains(
  "PART 3.5 inject uses JSON.stringify for url list (safe quoting)",
  exportReel,
  "JSON.stringify(masterFrameUrlsForInject)",
);
assertContains(
  "PART 3.6 inject content combines URLs and FPS in same addInitScript",
  exportReel,
  "`window.MASTER_FRAME_URLS = ${urlsJson};` +",
);

// ════════════════════════════════════════════════════════════════
// PART 4 — HTML surgery: <video> → <img>
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 4.1 master <video> → <img> surgery regex anchors on id=master",
  exportReel,
  'id\\s*=\\s*["\']master["\']',
);
assertContains(
  "PART 4.2 master <img> replacement carries data-reelchain-master-img",
  exportReel,
  "data-reelchain-master-img",
);
assertContains(
  "PART 4.3 master <img> replacement carries class=master-frame",
  exportReel,
  'class="master-frame"',
);
assertContains(
  "PART 4.4 master surgery strips muted/playsinline/preload/autoplay/loop",
  exportReel,
  '.replace(/\\bmuted\\b/gi, "")',
);
assertContains(
  "PART 4.5 master surgery strips src attribute (page hook populates)",
  exportReel,
  `.replace(/\\bsrc\\s*=\\s*["'][^"']*["']/gi, "")`,
);
assertContains(
  "PART 4.6 clone surgery matches pane-media class with masterRelUrl src",
  exportReel,
  "pane-media",
);
assertContains(
  "PART 4.7 clone <img> replacement carries data-reelchain-master-clone-img",
  exportReel,
  "data-reelchain-master-clone-img",
);
assertContains(
  "PART 4.8 clone surgery has iteration safety guard (>64)",
  exportReel,
  "if (cloneSurgeryCount > 64) break;",
);
assertContains(
  "PART 4.9 clone surgery iterates with while(test) safety pattern",
  exportReel,
  "while (cloneVideoRe.test(stageHtmlToWrite))",
);
assertContains(
  "PART 4.10 surgery wraps in try/catch with fallback log",
  exportReel,
  "B10 pre-extract / surgery failed:",
);
assertContains(
  "PART 4.11 surgery escapes regex specials in masterRelUrl",
  exportReel,
  'masterRelUrl.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")',
);

// ════════════════════════════════════════════════════════════════
// PART 5 — PAGE_HOOK_SCRIPT Phase 1 rewrite (B10 fast path)
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 5.1 Phase 1 reads window.MASTER_FRAME_URLS",
  exportReel,
  "window.MASTER_FRAME_URLS",
);
assertContains(
  "PART 5.2 Phase 1 reads window.MASTER_FRAME_FPS",
  exportReel,
  "window.MASTER_FRAME_FPS",
);
assertContains(
  "PART 5.3 Phase 1 uses Math.floor(t * fps) for frame index",
  exportReel,
  "var __b10FrameIdx = Math.floor(t * __b10Fps);",
);
assertContains(
  "PART 5.4 Phase 1 clamps frameIdx to last frame on end padding",
  exportReel,
  "__b10FrameIdx = __b10FrameUrls.length - 1;",
);
assertContains(
  "PART 5.5 Phase 1 queries both data attrs (master + clone)",
  exportReel,
  '"[data-reelchain-master-img], [data-reelchain-master-clone-img]"',
);
assertContains(
  "PART 5.6 Phase 1 sets img.src via direct assignment",
  exportReel,
  "__b10Img.src = __b10Url;",
);
assertContains(
  "PART 5.7 Phase 1 calls __reelchainPlayerSetActiveScene with t",
  exportReel,
  "window.__reelchainPlayerSetActiveScene(t);",
);
assertContains(
  "PART 5.8 Phase 1 B10 fast path resolves Promise.resolve() (no await)",
  exportReel,
  "masterPromise = Promise.resolve();",
);
assertContains(
  "PART 5.9 masterTimeouts++ increments on !img.complete OR naturalWidth===0",
  exportReel,
  "!__b10ImgCheck.complete ||",
);
{
  // The B10 fast path must NOT contain a setTimeout(..., 500) pattern.
  // The legacy <video> fallback still does — count `, 500);` literal
  // occurrences and expect exactly 1 (the single legacy setTimeout
  // tail). Count of `, 5000)` (the waitForImg timeout) is separate.
  const fiveHundredClose = countMatches(exportReel, /,\s*500\);/g);
  assertTrue(
    "PART 5.10 `, 500);` count is exactly 1 (legacy fallback only)",
    fiveHundredClose === 1,
    `got ${fiveHundredClose}`,
  );
}
assertContains(
  "PART 5.11 Phase 1 detects master.tagName === IMG for surgery-without-urls fallback",
  exportReel,
  'master.tagName === "IMG"',
);
assertContains(
  "PART 5.12 Phase 1 legacy <video> branch preserved",
  exportReel,
  "Legacy <video> path. Preserved verbatim from B9.1",
);
assertContains(
  "PART 5.13 Phase 1 still attaches seeked listener in legacy branch",
  exportReel,
  'master.addEventListener("seeked", done, { once: true });',
);
assertContains(
  "PART 5.14 Phase 1 only counts one masterTimeouts per frame (break after first)",
  exportReel,
  "break; // count one timeout per frame, not per img",
);

// ════════════════════════════════════════════════════════════════
// PART 6 — bakePlayerScript.ts: expose scene-activation function
// ════════════════════════════════════════════════════════════════
// v0.38-phase-1 (req #32) — PLAYER_SCRIPT_VERSION was re-bumped 5 → 6
// when the baked SCENES/TOTAL moved onto the fitted master-footage
// timeline (forces existing raw-baked caches to rebuild). The marker
// version increases monotonically; this pin tracks the current value
// while PART 6.2 still asserts the v5/B10 history entry is preserved.
assertContains(
  "PART 6.1 PLAYER_SCRIPT_VERSION bumped to 6 (req #32; was 5 at B10)",
  playerScript,
  "export const PLAYER_SCRIPT_VERSION = 6;",
);
assertContains(
  "PART 6.2 v5 history entry mentions B10",
  playerScript,
  "v0.36-phase-B10",
);
assertContains(
  "PART 6.3 updateOnTime accepts explicitT parameter",
  playerScript,
  "function updateOnTime(explicitT)",
);
assertContains(
  "PART 6.4 updateOnTime prefers explicitT when finite number",
  playerScript,
  "typeof explicitT === \"number\" && isFinite(explicitT)",
);
assertContains(
  "PART 6.5 window.__reelchainPlayerSetActiveScene exposed",
  playerScript,
  "window.__reelchainPlayerSetActiveScene = updateOnTime;",
);
assertContains(
  "PART 6.6 existing master.timeupdate listener preserved (preview-safe)",
  playerScript,
  'master.addEventListener("timeupdate", updateOnTime);',
);
assertContains(
  "PART 6.7 existing master.seeked listener preserved (preview-safe)",
  playerScript,
  'master.addEventListener("seeked", updateOnTime);',
);

// ════════════════════════════════════════════════════════════════
// PART 7 — B7 instrumentation surface preserved
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 7.1 TIMING_ENABLED constant still reads EXPORT_TIMING_LOG",
  exportReel,
  'process.env.EXPORT_TIMING_LOG === "1"',
);
assertContains(
  "PART 7.2 timingEnabled() helper still in PAGE_HOOK_SCRIPT",
  exportReel,
  "function timingEnabled()",
);
assertContains(
  "PART 7.3 PageTimingSnapshot interface still declares masterTimeouts",
  exportReel,
  "masterTimeouts: number;",
);
assertContains(
  "PART 7.4 PageTimingSnapshot.masterTimeouts JSDoc mentions B10 semantics",
  exportReel,
  "img.complete === false",
);
assertContains(
  "PART 7.5 [summary] line still emits master.avg",
  exportReel,
  "`master.avg=${avgMaster}ms `",
);
assertContains(
  "PART 7.6 [summary] line still emits master.timeouts",
  exportReel,
  "`master.timeouts=${ps.masterTimeouts} `",
);
assertContains(
  "PART 7.7 [summary] line still emits panes.avg",
  exportReel,
  "`panes.avg=${avgPanes}ms `",
);
assertContains(
  "PART 7.8 [summary] line still emits panes.timeouts",
  exportReel,
  "`panes.timeouts=${ps.panesTimeouts} `",
);
assertContains(
  "PART 7.9 [summary] line still emits chromeMaxRSS (B10 validation field)",
  exportReel,
  "chromeMaxRSS=${workerTiming.chromeMaxRssMb}MB",
);
assertContains(
  "PART 7.10 emitSummaryLine call gated on TIMING_ENABLED",
  exportReel,
  "if (TIMING_ENABLED) {\n    const pageSnap =",
);
assertContains(
  "PART 7.11 takeResourceSnapshot still reads /proc/meminfo",
  exportReel,
  '"/proc/meminfo"',
);
{
  // [summary] line should emit 22 named fields (21 in B7 §3.5 + the
  // B9.1-added master.timeouts). Anchor the slice on the
  // template-literal opening token used by emitSummaryLine.
  const anchor = "`[summary] reel=${reelId} `";
  const startIdx = exportReel.indexOf(anchor);
  const summarySection = startIdx > 0 ? exportReel.slice(startIdx, startIdx + 4000) : "";
  const fieldNames = [
    "reel=",
    "dur=",
    "frames=",
    "wall=",
    "capture.total=",
    "setTime.avg=",
    "screenshot.avg=",
    "master.avg=",
    "master.timeouts=",
    "anims.avg=",
    "panes.avg=",
    "panes.timeouts=",
    "raf.avg=",
    "mux.extractAudioMs=",
    "mux.encodeMs=",
    "mux.ffmpegFps=",
    "chromeMaxRSS=",
    "workDirPeak=",
    "swapCachedDelta=",
    "frameBytes.avg=",
    "gpuPath=",
    "webglRendererLen=",
  ];
  let present = 0;
  for (const f of fieldNames) {
    if (summarySection.includes(f)) present++;
  }
  assertTrue(
    "PART 7.12 [summary] line emits all 22 fields (incl. master.timeouts)",
    present === fieldNames.length,
    `got ${present}/${fieldNames.length}`,
  );
}

// ════════════════════════════════════════════════════════════════
// PART 8 — B8 fix-A2 + fix-C preserved (asset-video pane path)
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 8.1 B8 fix-A2 _lastMasterCurrentTimeAtCloneSeek cache still declared",
  exportReel,
  "var _lastMasterCurrentTimeAtCloneSeek = NaN;",
);
assertContains(
  "PART 8.2 Phase 4 still partitions clones vs others by isMasterClone",
  exportReel,
  "function isMasterClone(v) {",
);
assertContains(
  "PART 8.3 B8 fix-C Phase 5 still uses single requestAnimationFrame",
  exportReel,
  "// v0.36-phase-B8 fix-C — single rAF instead of waitForRafsTwice.",
);
{
  // Total requestAnimationFrame calls: 2 inside waitForRafsTwice + 1
  // for Phase 5 single rAF = 3.
  const rafCount = countMatches(exportReel, /requestAnimationFrame\(/g);
  assertTrue(
    "PART 8.4 total requestAnimationFrame call count is 3",
    rafCount === 3,
    `got ${rafCount}`,
  );
}
assertContains(
  "PART 8.5 waitForRafsTwice helper still defined (used by ready + Phase 2)",
  exportReel,
  "function waitForRafsTwice()",
);

// ════════════════════════════════════════════════════════════════
// PART 9 — B9 preserved (JPEG capture + encoder detection)
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 9.1 FRAME_EXT constant still 'jpg'",
  exportReel,
  'const FRAME_EXT = "jpg";',
);
assertContains(
  "PART 9.2 FRAME_QUALITY constant still 92",
  exportReel,
  "const FRAME_QUALITY = 92;",
);
assertContains(
  "PART 9.3 SCREENSHOT_TYPE still 'jpeg'",
  exportReel,
  'const SCREENSHOT_TYPE: "jpeg" | "png" = "jpeg";',
);
assertContains(
  "PART 9.4 detectEncoder still in mux.ts",
  mux,
  "async function detectEncoder(",
);
assertContains(
  "PART 9.5 REELCHAIN_ENCODER env var still honoured",
  mux,
  "REELCHAIN_ENCODER",
);

// ════════════════════════════════════════════════════════════════
// PART 10 — mux.ts unchanged
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 10.1 muxFramesToMp4 signature preserved",
  mux,
  "export async function muxFramesToMp4(args: MuxArgs): Promise<void>",
);
assertContains(
  "PART 10.2 MuxTimingSnapshot interface unchanged",
  mux,
  "export interface MuxTimingSnapshot {",
);
assertNotContains(
  "PART 10.3 mux.ts has no preExtractMasterFrames import / call (B10 code is worker-side only)",
  mux,
  "preExtractMasterFrames",
);
assertNotContains(
  "PART 10.4 mux.ts has no MASTER_FRAME_URLS references",
  mux,
  "MASTER_FRAME_URLS",
);

// ════════════════════════════════════════════════════════════════
// PART 11 — compositionRenderer.ts unchanged (ALT-C scope)
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 11.1 compositionRenderer still emits <video id=\"master\"> (preview-safe)",
  compRenderer,
  '<video id="master"',
);
assertContains(
  "PART 11.2 compositionRenderer still emits pane-media <video> for clones (preview-safe)",
  compRenderer,
  '<video class="pane-media"',
);
assertNotContains(
  "PART 11.3 compositionRenderer has no B10 references (out of scope per ALT-C)",
  compRenderer,
  "B10",
);
assertNotContains(
  "PART 11.4 compositionRenderer has no master-frame class references",
  compRenderer,
  "master-frame",
);

// ════════════════════════════════════════════════════════════════
// PART 12 — Changelog companion artifact
// ════════════════════════════════════════════════════════════════
assertTrue(
  "PART 12.1 changelog file exists",
  existsSync(changelogPath),
);
if (existsSync(changelogPath)) {
  const changelog = readFileSync(changelogPath, "utf8");
  assertContains(
    "PART 12.2 changelog documents the architectural switch",
    changelog,
    "pre-extract",
  );
  assertContains(
    "PART 12.3 changelog documents preview preservation (ALT-C)",
    changelog,
    "preview",
  );
  assertContains(
    "PART 12.4 changelog acknowledges B9.1 baseline",
    changelog,
    "B9.1",
  );
  assertContains(
    "PART 12.5 changelog lists abandoned B8.1/B9.2-attempt iterations",
    changelog,
    "B8.1",
  );
  assertContains(
    "PART 12.6 changelog includes risk-analysis section",
    changelog,
    "Risk",
  );
  assertContains(
    "PART 12.7 changelog explicitly disclaims wall-clock predictions",
    changelog,
    "wall-clock",
  );
}

// ════════════════════════════════════════════════════════════════
// PART 13 — Hard-scope guardrails (per prompt's HARD CONSTRAINTS)
// ════════════════════════════════════════════════════════════════
assertContains(
  "PART 13.1 CHROME_ARGS unchanged (no GPU flags added)",
  exportReel,
  "--autoplay-policy=no-user-gesture-required",
);
assertNotContains(
  "PART 13.2 CHROME_ARGS did NOT gain --enable-gpu-rasterization",
  exportReel,
  "--enable-gpu-rasterization",
);
assertNotContains(
  "PART 13.3 CHROME_ARGS did NOT gain --use-angle",
  exportReel,
  "--use-angle",
);
assertContains(
  "PART 13.4 screenshot path still uses SCREENSHOT_TYPE constant",
  exportReel,
  "type: SCREENSHOT_TYPE,",
);
assertContains(
  "PART 13.5 mux call still passes framePattern from FRAME_EXT (JPEG path)",
  exportReel,
  "framePattern: `%0${FRAME_PAD}d.${FRAME_EXT}`",
);
{
  // The B10 architecture removes the seekTo-via-master path; the
  // remaining seekTo function (Phase 4 pane seek for asset videos)
  // should still be defined exactly once inside Phase 4.
  const phase4SeekToCount = countMatches(
    exportReel,
    /function seekTo\(v, targetTime\)/g,
  );
  assertTrue(
    "PART 13.6 Phase 4 inner seekTo function defined exactly once",
    phase4SeekToCount === 1,
    `got ${phase4SeekToCount}`,
  );
}

// ════════════════════════════════════════════════════════════════
// PART 14 — B10.3 (multipart streaming + truncation guards)
// ════════════════════════════════════════════════════════════════
const indexTsPath = join(repoRoot, "apps", "export-worker", "src", "index.ts");
assertTrue(
  "PART 14.0 apps/export-worker/src/index.ts exists",
  existsSync(indexTsPath),
);
if (existsSync(indexTsPath)) {
  const indexTs = readFileSync(indexTsPath, "utf8");
  assertContains(
    "PART 14.1 B10.3 multipart fileSize global limit bumped to 2 GB",
    indexTs,
    "2 * 1024 * 1024 * 1024",
  );
  assertNotContains(
    "PART 14.2 B10.3 old 500 MB fileSize limit removed from global register",
    indexTs,
    "500 * 1024 * 1024",
  );
  assertContains(
    "PART 14.3 B10.3 pipeline import from node:stream/promises",
    indexTs,
    'import { pipeline } from "node:stream/promises";',
  );
  assertContains(
    "PART 14.4 B10.3 master upload uses pipeline (streamed, not buffered)",
    indexTs,
    "await pipeline(part.file, fs.createWriteStream(masterPath));",
  );
  assertNotContains(
    "PART 14.5 B10.3 master upload no longer uses toBuffer()",
    indexTs.replace(/asset.*\n[\s\S]*?part\.toBuffer\(\)/g, "/* asset path */"), // strip asset branch
    "writeFile(masterPath, await part.toBuffer())",
  );
  assertContains(
    "PART 14.6 B10.3 detects multipart truncation via part.file.truncated",
    indexTs,
    "part.file.truncated",
  );
  assertContains(
    "PART 14.7 B10.3 responds 413 on master truncation",
    indexTs,
    "reply.code(413)",
  );
}

assertContains(
  "PART 14.8 B10.3 expectedFrameCount param on preExtractMasterFrames",
  exportReel,
  "expectedFrameCount?: number,",
);
assertContains(
  "PART 14.9 B10.3 preExtract call site computes durationSec × fps",
  exportReel,
  "job.durationSec * preExtractFps",
);
assertContains(
  "PART 14.10 B10.3 frame-count assertion with 95% tolerance",
  exportReel,
  "expectedFrameCount * 0.95",
);
assertContains(
  "PART 14.11 B10.3 frame-count failure log mentions truncated upload",
  exportReel,
  "master.mp4 upload was truncated",
);
assertContains(
  "PART 14.12 B10.3 mux audio-extract failure is now a loud log",
  mux,
  "AUDIO EXTRACT FAILED",
);
assertContains(
  "PART 14.13 B10.3 audio-failure log lists truncated-upload as a likely cause",
  mux,
  "multipart fileSize limit hit",
);

// ════════════════════════════════════════════════════════════════
// PART 15 — B10.4 (player script version guard + v4 compat fallback)
// ════════════════════════════════════════════════════════════════

assertContains(
  "PART 15.1 B10.4 player version regex present",
  exportReel,
  "/\\/\\*!rcplayer:v(\\d+)\\*\\//",
);
assertContains(
  "PART 15.2 B10.4 warns when player version < 5",
  exportReel,
  "B10 worker expects v5+",
);
assertContains(
  "PART 15.3 B10.4 warning mentions apps/web rebuild",
  exportReel,
  "apps/web",
);
assertContains(
  "PART 15.4 B10.4 fast path has v4 fallback dispatching timeupdate",
  exportReel,
  'master.dispatchEvent(new Event("timeupdate"))',
);
assertContains(
  "PART 15.5 B10.4 fast path fallback assigns master.currentTime = t",
  exportReel,
  "master.currentTime = t;",
);
// Both branches (B10 fast path and IMG-no-URLs sibling) should carry
// the fallback. Count occurrences to verify both got the patch.
{
  const occurrences = (exportReel.match(/master\.dispatchEvent\(new Event\("timeupdate"\)\)/g) || []).length;
  // Pre-existing legacy <video> branch ALSO does master.dispatchEvent
  // (one call site, line ~516). Plus 2 new B10.4 fallback dispatches
  // (fast path + IMG-no-URLs) = 3 total. If the count drops below 3
  // a future edit removed one of the fallbacks.
  assertTrue(
    `PART 15.6 B10.4 dispatchEvent count is 3+ (got ${occurrences})`,
    occurrences >= 3,
  );
}

// ════════════════════════════════════════════════════════════════
// PART 16 — B10.5 (ffprobe pre-flight + BT.709 colorspace lockdown)
// ════════════════════════════════════════════════════════════════
//
// Two coordinated fixes:
//   A. ffprobe-based pre-flight validation on the staged master.mp4
//      catches the silent-truncation paths B10.3's part.file.truncated
//      can't see (reverse-proxy body limits, mid-upload TCP RST,
//      NAS short-writes).
//   B. BT.601→BT.709 matrix + PC→TV range conversion at libx264
//      input + explicit BT.709 color tags on the output mp4. Fixes
//      the warm-skin / over-saturated drift Prem observed in the
//      B10.4 export vs source comparison.

// ── Fix A: ffprobe pre-flight ───────────────────────────────────
assertContains(
  "PART 16.1 B10.5 probeStagedMaster helper function present",
  exportReel,
  "async function probeStagedMaster(",
);
assertContains(
  "PART 16.2 B10.5 probe uses ffprobe (not ffmpeg)",
  exportReel,
  'spawn("ffprobe"',
);
assertContains(
  "PART 16.3 B10.5 probe requests JSON output (-print_format json)",
  exportReel,
  '"-print_format",\n    "json"',
);
assertContains(
  "PART 16.4 B10.5 probe requests format + streams metadata",
  exportReel,
  '"-show_format"',
);
assertContains(
  "PART 16.5 B10.5 probe requests stream details",
  exportReel,
  '"-show_streams"',
);
assertContains(
  "PART 16.6 B10.5 probe checks for video stream presence",
  exportReel,
  'codec_type === "video"',
);
assertContains(
  "PART 16.7 B10.5 probe uses 50% duration threshold",
  exportReel,
  "ratio < 0.5",
);
assertContains(
  "PART 16.8 B10.5 probe checks on-disk size vs format.size with 5% slack",
  exportReel,
  "formatSize * 0.95",
);
assertContains(
  "PART 16.9 B10.5 pre-flight call site invokes probeStagedMaster after copyFile",
  exportReel,
  "await probeStagedMaster(\n          stageMasterPath,\n          job.durationSec,\n          ctx.log,\n        )",
);
assertContains(
  "PART 16.10 B10.5 pre-flight failures tagged rcFatal to bypass outer copy-try",
  exportReel,
  ").rcFatal = true",
);
assertContains(
  "PART 16.11 B10.5 outer copy-catch re-throws rcFatal errors",
  exportReel,
  "if ((err as Error & { rcFatal?: boolean }).rcFatal)",
);
assertContains(
  "PART 16.12 B10.5 pre-flight failure log mentions upstream truncation",
  exportReel,
  "upstream truncation",
);
assertContains(
  "PART 16.13 B10.5 pre-flight failure log mentions reverse proxy / load balancer",
  exportReel,
  "reverse proxy",
);

// ── Fix B: BT.601→BT.709 colorspace lockdown (mux.ts side) ──────
assertContains(
  "PART 16.14 B10.5 mux encode has -vf scale with BT.601→BT.709 matrix conversion",
  mux,
  "in_color_matrix=bt601:out_color_matrix=bt709",
);
assertContains(
  "PART 16.15 B10.5 mux encode -vf includes PC→TV range conversion",
  mux,
  "in_range=pc:out_range=pc",
);
assertContains(
  "PART 16.16 B10.5 mux encode tags output with -colorspace bt709",
  mux,
  '"-colorspace",\n    "bt709"',
);
assertContains(
  "PART 16.17 B10.5 mux encode tags output with -color_primaries bt709",
  mux,
  '"-color_primaries",\n    "bt709"',
);
assertContains(
  "PART 16.18 B10.5 mux encode tags output with -color_trc bt709",
  mux,
  '"-color_trc",\n    "bt709"',
);
assertContains(
  "PART 16.19 B10.7 mux encode tags output with -color_range pc (revised from B10.5 tv)",
  mux,
  '"-color_range",\n    "pc"',
);

// ── Fix B confirmation: pre-extract chain NOT modified ──────────
// B10.1 history: changes to the pre-extract filter chain that aren't
// minimal range fixes break the JPEG output. B10.5 explicitly does
// NOT touch the pre-extract chain — the matrix conversion happens
// on the output side in mux.ts where it's safe. Guard against a
// future edit that re-introduces the B10.1 failure mode by checking
// the pre-extract chain stays at B10.2's minimal form.
assertContains(
  "PART 16.20 B10.5 pre-extract filter chain stays minimal (no matrix args)",
  exportReel,
  "`fps=${fps},scale=in_range=auto:out_range=pc`",
);
assertNotContains(
  "PART 16.21 B10.5 pre-extract chain does NOT contain in_color_matrix (JFIF rule)",
  // Restrict to the helper function body so the long comment block
  // above it doesn't trigger a false positive.
  (() => {
    const m = exportReel.match(
      /async function preExtractMasterFrames[\s\S]*?return jpegs\.length;\s*\}/,
    );
    return m ? m[0] : exportReel;
  })(),
  "in_color_matrix=bt709",
);

// ════════════════════════════════════════════════════════════════
// PART 17 — B10.6 (codec/container normalization to H.264 MP4)
// ════════════════════════════════════════════════════════════════
//
// Fix scope: between B10.5 pre-flight and B10 pre-extract, transcode
// the staged master to H.264 MP4 with AAC audio capped at 1080×1920
// whenever the input isn't already in that form. Addresses two
// failure modes observed on Prem's reel__38_.mp4 (4K HEVC iPhone
// recording in .mov container):
//   (a) Legacy <video> fallback path: Chromium can't decode HEVC →
//       master pane black for the entire export.
//   (b) Audio extract pass in mux.ts: HEVC decode stalls or silently
//       produces zero-byte audio.m4a → exported reel has no audio
//       stream.

assertContains(
  "PART 17.1 B10.6 normalizeStagedMaster helper function present",
  exportReel,
  "async function normalizeStagedMaster(",
);
assertContains(
  "PART 17.2 B10.6 normalize result type declared",
  exportReel,
  "type NormalizeResult",
);
assertContains(
  "PART 17.3 B10.6 codec gate: h264 + avc1 considered already-normalized",
  exportReel,
  'probe.videoCodec === "h264" || probe.videoCodec === "avc1"',
);
assertContains(
  "PART 17.4 B10.6 container gate: .mp4 considered already-normalized",
  exportReel,
  'currentExt.toLowerCase() === ".mp4"',
);
assertContains(
  "PART 17.5 B10.6 resolution gate: 1920 on long edge",
  exportReel,
  "probe.videoWidth <= 1920",
);
assertContains(
  "PART 17.6 B10.6 transcode scale filter uses force_original_aspect_ratio=decrease",
  exportReel,
  "force_original_aspect_ratio=decrease",
);
assertContains(
  "PART 17.7 B10.6 transcode uses libx264",
  exportReel,
  '"libx264"',
);
assertContains(
  "PART 17.8 B10.6 transcode uses CRF 18",
  exportReel,
  '"-crf",\n    "18"',
);
assertContains(
  "PART 17.9 B10.6 transcode uses veryfast preset",
  exportReel,
  '"veryfast"',
);
assertContains(
  "PART 17.10 B10.6 transcode forces yuv420p pix_fmt",
  exportReel,
  '"-pix_fmt",\n    "yuv420p"',
);
assertContains(
  "PART 17.11 B10.6 transcode re-encodes audio as AAC 192k",
  exportReel,
  '"-c:a",\n    "aac",\n    "-b:a",\n    "192k"',
);
assertContains(
  "PART 17.12 B10.6 transcode emits +faststart",
  exportReel,
  '"-movflags",\n    "+faststart"',
);
assertContains(
  "PART 17.13 B10.6 transcode failures tagged rcFatal",
  exportReel,
  "err.rcFatal = true",
);
assertContains(
  "PART 17.14 B10.6 deletes the pre-transcode file to reclaim disk",
  exportReel,
  "await fs.unlink(currentStagedPath)",
);
// v0.37.0a — PART 17.15 was a literal string match pinned to the
// exact 8-space indentation of the B10.6 call site. In v0.37.0a
// Phase 1, the call moved into an `else` branch of an if-gate
// guarding the new `job.masterPreNormalized` flag, which adds two
// spaces of indentation. The call signature and arg order are
// unchanged — the assertion was over-specific. Relaxed to a regex
// that matches the arg order regardless of indentation. The intent
// (call exists with these args in this order) is preserved.
assertMatches(
  "PART 17.15 B10.6 call site invokes normalize after probeStagedMaster",
  exportReel,
  /await normalizeStagedMaster\(\s*stageMasterPath,\s*masterExt,\s*stageDir,\s*probeResult,\s*ctx\.log,\s*\)/,
);
assertContains(
  "PART 17.16 B10.6 masterExt is mutable (let) for normalize reassignment",
  exportReel,
  "let masterExt = path.extname(job.masterVideoUrl)",
);
assertContains(
  "PART 17.17 B10.6 stageMasterPath is mutable (let) for normalize reassignment",
  exportReel,
  "let stageMasterPath = path.join(stageDir,",
);
assertContains(
  "PART 17.18 B10.6 effectiveMasterPath hoisted variable present",
  exportReel,
  "let effectiveMasterPath: string | null = null",
);
assertContains(
  "PART 17.19 B10.6 mux call uses effectiveMasterPath for audio extract",
  exportReel,
  "masterVideoUrl: effectiveMasterPath ?? job.masterVideoUrl ?? null",
);
assertContains(
  "PART 17.20 B10.6 normalize captures probe result (not bare await)",
  exportReel,
  "probeResult = await probeStagedMaster(",
);
assertContains(
  "PART 17.21 B10.6 normalize failure log mentions disk space as one cause",
  exportReel,
  "out of disk during transcode",
);


// ════════════════════════════════════════════════════════════════
// PART 18 — v0.36-phase-B10.8 HDR-to-SDR tonemap branch
// ════════════════════════════════════════════════════════════════
// Asserts the HDR detection + tonemap path on both worker and
// client, plus the fast-path-skip correctness gate and the
// explicit BT.709 PC output tags on normalize output. The HDR
// branch is content-driven (only fires when probe detects HDR);
// the smoke fixture is SDR, so these assertions only verify the
// CODE shape, not runtime behaviour. End-to-end verification of
// the tonemap output depends on a real HDR input.

assertContains(
  "PART 18.1 B10.8 worker has isHDRSource helper",
  exportReel,
  "function isHDRSource(",
);
assertContains(
  "PART 18.2 B10.8 HDR detection checks pix_fmt p10",
  exportReel,
  "/p10/i.test(probe.pixFmt)",
);
assertContains(
  "PART 18.3 B10.8 HDR detection checks smpte2084 (PQ)",
  exportReel,
  'probe.colorTransfer === "smpte2084"',
);
assertContains(
  "PART 18.4 B10.8 HDR detection checks arib-std-b67 (HLG)",
  exportReel,
  'probe.colorTransfer === "arib-std-b67"',
);
assertContains(
  "PART 18.5 B10.8 HDR detection checks bt2020 primaries",
  exportReel,
  'probe.colorPrimaries === "bt2020"',
);
assertContains(
  "PART 18.6 B10.8 worker tonemap uses hable curve",
  exportReel,
  "tonemap=hable:desat=0",
);
assertContains(
  // Target exportReel.ts specifically (mux.ts has the -color_range
  // pc string from B10.7); paired with the B10.8 comment marker so a
  // future mux revert can't accidentally satisfy this assertion.
  "PART 18.7 B10.8 normalize emits explicit BT.709 PC-range tags (paired with v0.36-phase-B10.8 marker)",
  exportReel,
  "v0.36-phase-B10.8 — explicit output color tags",
);
assertContains(
  // Correctness assertion — fast-path skip must NOT fire on HDR input.
  "PART 18.8 B10.8 fast-path skip is gated on !isHDR (worker)",
  exportReel,
  "isWithinResolutionCap && !isHDR",
);
assertContains(
  "PART 18.9 B10.8 worker pre-flight log emits [HDR]/[SDR] breadcrumb",
  exportReel,
  '(isHDRSource(result) ? "[HDR]" : "[SDR]")',
);
assertContains(
  "PART 18.10 B10.8 client probeMaster captures pix_fmt",
  normalizeMasterClient,
  "stream=codec_name,profile,width,height,pix_fmt",
);
assertContains(
  "PART 18.11 B10.8 client has isHDRSource helper",
  normalizeMasterClient,
  "function isHDRSource(",
);
assertContains(
  "PART 18.12 B10.8 client has cached tonemap-support detection",
  normalizeMasterClient,
  "let _tonemapSupport: boolean | null = null",
);
assertContains(
  "PART 18.13 B10.8 client fallback transfer function is conditional on probe",
  normalizeMasterClient,
  'probe.colorTransfer === "arib-std-b67"',
);
assertContains(
  // Correctness assertion — client fast-path skip must NOT fire on HDR.
  "PART 18.14 B10.8 fast-path skip is gated on !isHDR (client)",
  normalizeMasterClient,
  "isWithinCap && !isHDR",
);
assertContains(
  "PART 18.15 B10.8 client logs HDR detection with reelchain prefix",
  normalizeMasterClient,
  "B10.8: HDR source detected",
);
assertContains(
  // Compile-time gate: inline probeJson.streams[] type extension
  // is required for tsc to allow videoStream.color_transfer reads.
  "PART 18.16 B10.8 probeJson inline type captures color_transfer (compile gate)",
  exportReel,
  "color_transfer?: string;",
);
assertContains(
  // The client normalize must emit the explicit color tags too so
  // the worker pre-flight reads BT.709 PC on the client-normalized
  // output (rather than re-detecting HDR and double-tonemapping).
  "PART 18.17 B10.8 client normalize emits explicit BT.709 PC-range tags",
  normalizeMasterClient,
  '"-color_primaries", "bt709"',
);


// ════════════════════════════════════════════════════════════════
// PART 19 — v0.36-phase-B10.9 short-circuit gate hardening +
//           container detection by format_name
// ════════════════════════════════════════════════════════════════
//
// Post-B10.8, a different .mp4 master (NOT iPhone HDR) reproduced
// the original "black master" symptom. The B10.8 short-circuit was
// a 4-gate AND (isH264 + isMp4Container + isWithinResolutionCap +
// !isHDR) and the file matched all four — but had some OTHER
// property pre-extract couldn't handle (non-standard pix_fmt /
// high profile / VFR timing). Three new gates close the broader
// class:
//   - isStandardPixFmt — yuv420p / yuvj420p only
//   - isStandardProfile — Baseline / Main / High only
//   - isCFR — r_frame_rate ≈ avg_frame_rate within 5%
//
// Plus container detection by ffprobe format_name rather than file
// extension, since AssembleStep's multipart upload hardcodes the
// staged filename to "master.mp4" regardless of the actual bytes'
// container.
//
// All gates apply symmetrically across worker and client.

assertContains(
  "PART 19.1 B10.9 worker pixFmt gate",
  exportReel,
  'probe.pixFmt === "yuv420p"',
);
assertContains(
  "PART 19.2 B10.9 worker profile gate accepts High",
  exportReel,
  'probe.videoProfile === "High"',
);
assertContains(
  "PART 19.3 B10.9 worker has parseRational helper for fps comparison",
  exportReel,
  "function parseRational(",
);
assertContains(
  "PART 19.4 B10.9 worker CFR detection uses 5% threshold",
  exportReel,
  "< 0.05",
);
assertContains(
  "PART 19.5 B10.9 short-circuit includes new gates",
  exportReel,
  "isStandardPixFmt &&\n      isStandardProfile &&\n      isCFR",
);
assertContains(
  "PART 19.6 B10.9 worker MasterProbeResult gains rFrameRate",
  exportReel,
  "rFrameRate: string | null;",
);
assertContains(
  "PART 19.7 B10.9 worker inline probeJson type gains format_name",
  exportReel,
  "format_name?: string;",
);
assertContains(
  "PART 19.8 B10.9 worker uses format_name for container detection",
  exportReel,
  "isMp4FamilyContainer",
);
assertContains(
  "PART 19.9 B10.9 client mirrors pixFmt gate",
  normalizeMasterClient,
  'probe.pixFmt === "yuv420p"',
);
assertContains(
  "PART 19.10 B10.9 client mirrors profile gate",
  normalizeMasterClient,
  'probe.videoProfile === "High"',
);
assertContains(
  "PART 19.11 B10.9 client mirrors CFR gate",
  normalizeMasterClient,
  "function parseRational(",
);
assertContains(
  "PART 19.12 B10.9 client captures format_name in CSV",
  normalizeMasterClient,
  "format=format_name",
);

// ────────────────────────────────────────────────────────────────
// B10.9.1 — hotfix for the "Output same as Input" collision that
// B10.9's tighter gates exposed. When the source is already named
// master.mp4 (the common case once B10.9 routes non-standard .mp4s
// to transcode), ffmpeg refuses to read and write the same path.
// Fix: write to master.normalized.mp4, then rename to master.mp4
// (POSIX-atomic on Linux).
// ────────────────────────────────────────────────────────────────

assertContains(
  "PART 19.13 B10.9.1 worker writes transcode output to intermediate filename",
  exportReel,
  'path.join(stageDir, "master.normalized.mp4")',
);
assertContains(
  "PART 19.14 B10.9.1 worker ffmpeg args point at intermediatePath, not targetPath",
  exportReel,
  '"+faststart",\n    // v0.36-phase-B10.9.1',
);
assertContains(
  "PART 19.15 B10.9.1 worker renames intermediate to canonical after ffmpeg succeeds",
  exportReel,
  "await fs.rename(intermediatePath, targetPath)",
);
assertContains(
  "PART 19.16 B10.9.1 worker stat happens after rename (canonical path)",
  exportReel,
  "await fs.rename(intermediatePath, targetPath);\n\n  let newSize = 0;",
);


// ════════════════════════════════════════════════════════════════
// SUMMARY
// ════════════════════════════════════════════════════════════════
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures > 0 ? 1 : 0);
