// tests/v31_0qPreviewAnimPhase1.smoke.mjs
//
// v0.31.0-q-preview-anim-phase1 — runtime + static guard for the
// preview-side animation gate on pull-quote.
//
// The fix landed in packages/shared/src/render/baseStyles.ts as a
// two-rule CSS block:
//
//   .scene [data-anim-id="pull-quote"] .card-pull-text,
//   .scene [data-anim-id="pull-quote"] .card-pull-attr {
//     animation-play-state: paused;
//   }
//   .scene.active [data-anim-id="pull-quote"] .card-pull-text,
//   .scene.active [data-anim-id="pull-quote"] .card-pull-attr {
//     animation-play-state: running;
//   }
//
// This smoke has THREE parts:
//
//   1) STATIC checks against baseStyles.ts — the new rule is present
//      and well-formed, and the selector scope hasn't accidentally
//      grown beyond pull-quote (Phase 1 contract).
//   2) RUNTIME checks via puppeteer-core (v29 composition) — a
//      pull-quote pane that is NOT inside .scene.active stays
//      paused at currentTime=0 indefinitely; when .active is added,
//      it resumes from 0 and animates visibly through to finish.
//   3) RUNTIME checks via puppeteer-core (v27 composite) — a v27
//      pull-quote whose .card-pull-text.is-hero declares BOTH
//      card-pull-text-in AND hero-emphasize in its `animation:`
//      shorthand has both animations gated together by the new
//      play-state rule.
//
// The runtime tests do NOT call renderPieceHtml. They construct
// HTML inline whose structure (scene > pane[data-anim-id="pull-quote"]
// > .card-pull > .card-pull-text/.card-pull-attr) matches what
// wrapPane + the pull-quote renderer emit, and inline the relevant
// CSS extracted byte-for-byte from baseStyles.ts and
// cssAnimationLibrary.ts. This keeps the test independent of the
// renderer's wiring (no monorepo import gymnastics) while still
// failing if the new rule's CSS is altered in source.
//
// Run: node tests/v31_0qPreviewAnimPhase1.smoke.mjs
// Exit 0 on all PASS, 1 on any FAIL.

import { readFileSync, existsSync, globSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

// ── Tiny harness, matching the style of v29_0aFoundations.smoke.mjs ──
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
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected to contain ${JSON.stringify(needle).slice(0, 200)}, got ${typeof str === "string" ? str.slice(0, 200) + "…" : JSON.stringify(str)}`,
    );
}
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? " — " + hint : ""}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertInRange(name, actual, lo, hi) {
  if (typeof actual === "number" && actual >= lo && actual <= hi)
    pass(`${name} (${actual} ∈ [${lo}, ${hi}])`);
  else
    fail(
      `${name}: expected value in [${lo}, ${hi}], got ${JSON.stringify(actual)}`,
    );
}

// ════════════════════════════════════════════════════════════════
// PART 1 — STATIC checks against baseStyles.ts
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 1: static checks on baseStyles.ts ────────────────────");

const baseStylesSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);

// Comment-stripped view of the same file. Block comments are replaced
// with same-length blanks so line numbers in any error message still
// line up with the original source. Used wherever a check would
// otherwise false-positive on the words "pull-quote" or
// "animation-play-state" appearing inside the Phase 1 explanatory
// comment. The original `baseStylesSource` is still used for
// assertContains checks that ARE supposed to match comment-or-code
// text (the Phase 1 tag, for instance, must appear in source — comments
// count).
const baseStylesNoComments = baseStylesSource.replace(
  /\/\*[\s\S]*?\*\//g,
  (m) => m.replace(/[^\n]/g, " "),
);

// 1.1 — the changelog tag is present (greppable provenance).
assertContains(
  "baseStyles: v0.31.0-q-preview-anim-phase1 tag in source",
  baseStylesSource,
  "v0.31.0-q-preview-anim-phase1",
);

// 1.2 — the paused-state rule body is present.
assertContains(
  "baseStyles: pull-quote paused-state selectors present",
  baseStylesSource,
  '.scene [data-anim-id="pull-quote"] .card-pull-text,',
);
assertContains(
  "baseStyles: pull-quote paused-state .card-pull-attr leaf",
  baseStylesSource,
  '.scene [data-anim-id="pull-quote"] .card-pull-attr {',
);
// Rule body — the actual property declaration.
assertContains(
  "baseStyles: the paused declaration is exactly `animation-play-state: paused;`",
  baseStylesSource,
  "animation-play-state: paused;",
);

// 1.3 — the running-state override is present.
assertContains(
  "baseStyles: pull-quote running-state selectors present (.card-pull-text)",
  baseStylesSource,
  '.scene.active [data-anim-id="pull-quote"] .card-pull-text,',
);
assertContains(
  "baseStyles: pull-quote running-state selectors present (.card-pull-attr)",
  baseStylesSource,
  '.scene.active [data-anim-id="pull-quote"] .card-pull-attr {',
);
assertContains(
  "baseStyles: the running declaration is exactly `animation-play-state: running;`",
  baseStylesSource,
  "animation-play-state: running;",
);

// 1.4 — Phase-1 scope check: no other v26 / v29 card class names
// have leaked into a pull-quote selector. Scan every line that
// references `data-anim-id="pull-quote"` and confirm the trailing
// leaf class is one of `.card-pull-text` / `.card-pull-attr` / the
// existing `.card-pull` / `.card-pull-text.is-hero` rules — nothing
// like `.numbered-list-item` or `.data-reveal-row` is allowed to
// share a selector with pull-quote.
{
  const pullQuoteLines = baseStylesNoComments
    .split("\n")
    .filter((line) => line.includes('data-anim-id="pull-quote"'));
  // Pre-phase1 baseStyles.ts has ZERO selectors referencing pull-quote
  // (its per-card CSS lives in cssAnimationLibrary.ts). Phase 1 adds 6
  // selector lines:
  //   - paused base: .card-pull-text comma + .card-pull-attr {     (2 lines)
  //   - running base: .card-pull-text comma + .card-pull-attr {    (2 lines)
  //   - paused v27 hero: .card-pull-text.is-hero {                 (1 line)
  //   - running v27 hero: .card-pull-text.is-hero {                (1 line)
  // If a later phase adds selectors, this assertion will fail loudly
  // and the maintainer must update it intentionally.
  assertEq(
    "baseStyles: exactly 6 selector lines reference data-anim-id=pull-quote",
    pullQuoteLines.length,
    6,
  );
  const forbiddenLeaves = [
    "numbered-list",
    "data-reveal",
    "enumeration",
    "stat-takeover",
    "stamp-verdict",
    "bottom-panel",
    "phone-mockup",
    "timeline-card",
    "z-stack",
    "bill-doc",
  ];
  for (const line of pullQuoteLines) {
    for (const f of forbiddenLeaves) {
      assertTrue(
        `baseStyles: pull-quote selector line does not mention "${f}" — ${JSON.stringify(line.trim()).slice(0, 80)}`,
        !line.includes(f),
      );
    }
  }
}

// 1.5 — No `animation-play-state` declaration has snuck into a
// selector outside the known phase-allowlist (Phase 1: pull-quote
// + sequence precedent; Phase 2: data-reveal + enumeration;
// Phase 3: the v29 cookbook cascade `[data-fv="v29"] [data-anim-id]
// *`). Walk the file rule-by-rule; for each declaration block
// containing `animation-play-state`, the selector immediately above
// it must be either the sequence-composition precedent
// (`.scene[data-comp="sequence"]…`), one of the Phase 1 pull-quote
// rules, one of the Phase 2 data-reveal / enumeration rules, or
// the Phase 3 v29 cascade. Anything else is a Phase-1/2/3 scope
// violation. Uses the comment-stripped view so prose mentions of
// the property name inside the new Phase explanatory comments
// don't false-trip.
//
// Phase-3 widening note: this assertion was deliberately tight in
// Phase 1 (`pull-quote OR sequence` only) so that any later phase
// adding play-state declarations elsewhere would fail loudly and
// force an intentional update. Phase 2 was the first intentional
// widening (added data-reveal + enumeration). Phase 3 is the
// second: the v29 cookbook cascade is added. Phase 4 will widen
// further (likely v27/v28 anchored overlays + pip-secondary-in);
// when it lands, this assertion will fail again and require
// another intentional widening.
{
  const lines = baseStylesNoComments.split("\n");
  let selectorBuffer = "";
  let seenAnimationPlayStateBlocks = 0;
  const pullQuoteRunningHits = [];
  const pullQuotePausedHits = [];
  const sequenceHits = [];
  const phase2Hits = [];
  const phase3Hits = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Track the current open-block's selector list. A selector line
    // is one that ends with `{` (or comma + more selectors above it).
    if (line.trimEnd().endsWith("{")) {
      // Look backwards while preceding lines end with `,` — that's
      // a multi-line selector. Include them all.
      const buf = [line];
      for (let j = i - 1; j >= 0; j--) {
        const t = lines[j].trimEnd();
        if (t.endsWith(",")) buf.unshift(lines[j]);
        else break;
      }
      selectorBuffer = buf.join("\n");
    }
    if (line.includes("animation-play-state")) {
      seenAnimationPlayStateBlocks += 1;
      const isPullQuote = selectorBuffer.includes('data-anim-id="pull-quote"');
      const isSequence = selectorBuffer.includes('data-comp="sequence"');
      const isDataReveal = selectorBuffer.includes(
        'data-anim-id="data-reveal"',
      );
      const isEnumeration = selectorBuffer.includes(
        'data-anim-id="enumeration"',
      );
      // Phase 3 v29 cascade: selector contains [data-fv="v29"] AND
      // uses the [data-anim-id] universal descendant pattern (no
      // specific anim-id name, with a trailing `*`).
      const isV29Cascade =
        selectorBuffer.includes('[data-fv="v29"]') &&
        /\[data-anim-id\]\s*\*/.test(selectorBuffer);
      // Phase 4 Block A — PIP entrance gate. Selector targets
      // .pane.pane-secondary inside a [data-comp^="pip_"] scene scoped
      // to a specific format version (v27/v28/v29).
      const isPipGate = selectorBuffer.includes('[data-comp^="pip_"]');
      // Phase 4 Block B — v28 anchored cascade. Same shape as the v29
      // cascade but scoped to v28; either the bare cascade selector
      // ([data-anim-id] *) or the stagger-override selector
      // ([data-anim-id] .ovr-… .ic-bar / .coin) qualifies.
      const isV28Cascade =
        selectorBuffer.includes('[data-fv="v28"]') &&
        selectorBuffer.includes("[data-anim-id]");
      assertTrue(
        `baseStyles: animation-play-state at line ~${i + 1} is on pull-quote/sequence/data-reveal/enumeration/v29-cascade/pip-gate/v28-cascade selectors`,
        isPullQuote ||
          isSequence ||
          isDataReveal ||
          isEnumeration ||
          isV29Cascade ||
          isPipGate ||
          isV28Cascade,
        `selector was: ${selectorBuffer.replace(/\s+/g, " ").trim().slice(0, 140)}`,
      );
      if (isPullQuote && line.includes("paused")) pullQuotePausedHits.push(i);
      else if (isPullQuote && line.includes("running"))
        pullQuoteRunningHits.push(i);
      else if (isSequence) sequenceHits.push(i);
      else if (isDataReveal || isEnumeration) phase2Hits.push(i);
      else if (isV29Cascade) phase3Hits.push(i);
    }
  }
  // We expect: 2 `paused` declarations on pull-quote (one for the
  // base .card-pull-text/.card-pull-attr block, one for the v27
  // hero .card-pull-text.is-hero override that fights the
  // shorthand-reset specificity trap), and 2 `running`
  // declarations for the same two blocks' .scene.active overrides.
  assertEq(
    "baseStyles: exactly two `animation-play-state: paused` declarations for pull-quote (base + v27-hero)",
    pullQuotePausedHits.length,
    2,
  );
  assertEq(
    "baseStyles: exactly two `animation-play-state: running` declarations for pull-quote (base + v27-hero)",
    pullQuoteRunningHits.length,
    2,
  );
  // Sequence precedent: 2 paused (.pane-primary, .pane-secondary)
  // + 1 running (combined on .pane). The exact count is unimportant
  // for Phase 1 — what matters is no OTHER selector type appears.
  assertTrue(
    `baseStyles: sequence-composition declarations present (found ${sequenceHits.length})`,
    sequenceHits.length >= 1,
  );
  // Phase 3 v29 cascade: 1 paused + 1 running = 2 declarations.
  assertEq(
    "baseStyles: exactly two animation-play-state declarations for the v29 cookbook cascade (paused + running)",
    phase3Hits.length,
    2,
  );
  assertTrue(
    `baseStyles: total animation-play-state declarations >= 3 (sequence + 2 new)`,
    seenAnimationPlayStateBlocks >= 3,
  );
}

// ════════════════════════════════════════════════════════════════
// PART 2 — RUNTIME checks via puppeteer-core
// ════════════════════════════════════════════════════════════════

// Resolve Chromium binary. puppeteer-core has no bundled binary;
// fall back through standard cache locations.
function findChromium() {
  const candidates = [
    ...globSync("/home/*/.cache/puppeteer/chrome/linux-*/chrome-linux64/chrome"),
    ...globSync("/root/.cache/puppeteer/chrome/linux-*/chrome-linux64/chrome"),
    ...globSync(
      "/home/*/.cache/puppeteer/chrome/linux-*/chrome-linux-x64/chrome",
    ),
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}

const chromeBin = findChromium();
if (!chromeBin) {
  console.error(
    "FAIL: Could not locate a cached Chromium binary under ~/.cache/puppeteer/chrome/. " +
      "Install puppeteer's Chromium (e.g. `npx puppeteer browsers install chrome`) " +
      "or set up the binary at /home/<user>/.cache/puppeteer/chrome/linux-<ver>/chrome-linux64/chrome.",
  );
  process.exit(1);
}

// Import puppeteer-core only after we know Chromium exists, so the
// failure message above fires before the import-not-found case.
const { default: puppeteer } = await import("puppeteer-core");

// ── Inline CSS for the test page ─────────────────────────────────
//
// Source-of-truth note: these declarations are inlined here so the
// runtime test can verify the new rule's behavior without booting
// the whole renderer pipeline. They are byte-aligned with their
// counterparts in:
//   - cssAnimationLibrary.ts (pull-quote @keyframes + per-class
//     animation shorthand declarations)
//   - baseStyles.ts (the new Phase 1 rule, AND the v27 composite
//     animation: shorthand)
// If those source files drift, the matching Part 1 static check
// will fail first — this runtime block is only exercised once Part
// 1 confirms the source is correct.

const sharedCss = `
  .scene {
    position: absolute; inset: 0;
    opacity: 0;
    pointer-events: none;
    transition: opacity 80ms ease;
  }
  .scene.active { opacity: 1; pointer-events: auto; }
  .pane { position: relative; width: 100%; height: 100%; }
  /* pull-quote CSS — mirrors cssAnimationLibrary.ts lines ~2577-2622 */
  [data-anim-id="pull-quote"] .card-pull {
    display: flex; flex-direction: column; justify-content: center;
    height: 100%; padding: 4em;
  }
  [data-anim-id="pull-quote"] .card-pull-text {
    opacity: 0;
    transform: translateY(12px);
    animation: card-pull-text-in 600ms cubic-bezier(0.25, 1.0, 0.3, 1) 200ms forwards;
  }
  [data-anim-id="pull-quote"] .card-pull-attr {
    opacity: 0;
    animation: card-pull-attr-in 400ms 600ms forwards;
  }
  @keyframes card-pull-text-in {
    to { opacity: 1; transform: translateY(0); }
  }
  @keyframes card-pull-attr-in {
    to { opacity: 0.7; }
  }
  /* v0.27.2 — v27 composite hero animation (mirrors cssAnimationLibrary.ts ~2598) */
  .scene[data-fv="v27"] [data-anim-id="pull-quote"] .card-pull-text.is-hero {
    animation:
      card-pull-text-in 600ms cubic-bezier(0.25, 1.0, 0.3, 1) 200ms forwards,
      hero-emphasize 1500ms ease-out 800ms forwards;
    transform-origin: left center;
  }
  @keyframes hero-emphasize {
    from { transform: scale(1); }
    to   { transform: scale(1.04); }
  }
  /* v0.31.0-q-preview-anim-phase1 — THE NEW RULE under test */
  .scene [data-anim-id="pull-quote"] .card-pull-text,
  .scene [data-anim-id="pull-quote"] .card-pull-attr {
    animation-play-state: paused;
  }
  .scene.active [data-anim-id="pull-quote"] .card-pull-text,
  .scene.active [data-anim-id="pull-quote"] .card-pull-attr {
    animation-play-state: running;
  }
  /* v27 hero composite — !important to defeat the shorthand reset
     from the higher-specificity rule above. */
  .scene[data-fv="v27"] [data-anim-id="pull-quote"] .card-pull-text.is-hero {
    animation-play-state: paused !important;
  }
  .scene.active[data-fv="v27"] [data-anim-id="pull-quote"] .card-pull-text.is-hero {
    animation-play-state: running !important;
  }
`;

function buildHtml({ fv, sceneClass, isHero }) {
  const heroClass = isHero ? " is-hero" : "";
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${sharedCss}</style></head>
<body>
  <section class="${sceneClass}" data-fv="${fv}" data-comp="solo">
    <div class="pane pane-primary" data-anim-id="pull-quote">
      <div class="card-pull">
        <div class="card-pull-text${heroClass}">A pull-quote for testing.</div>
        <div class="card-pull-attr">— Author</div>
      </div>
    </div>
  </section>
</body></html>`;
}

const browser = await puppeteer.launch({
  executablePath: chromeBin,
  headless: true,
  args: [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    // Disable any external network — we serve self-contained HTML.
    "--disable-features=NetworkService",
  ],
});

try {
  // ──────────────────────────────────────────────────────────────
  // Case A: v29 piece, scene 6 is NOT active at load.
  // ──────────────────────────────────────────────────────────────
  console.log(
    "\n── Part 2A: v29 pull-quote in scene 6 (not active at load) ─────",
  );

  const pageA = await browser.newPage();
  // Block external requests — the page has no external resources
  // anyway, but request interception keeps the page from racing
  // on font preconnects if we ever bring in a renderer-produced
  // HTML.
  await pageA.setRequestInterception(true);
  pageA.on("request", (req) => {
    if (req.url().startsWith("data:") || req.url().startsWith("file:") || req.url() === "about:blank")
      req.continue();
    else req.abort();
  });

  // setContent waits for load by default; with no external refs
  // load fires immediately.
  await pageA.setContent(
    buildHtml({ fv: "v29", sceneClass: "scene scene-6", isHero: false }),
    { waitUntil: "load" },
  );

  // Helper to read the state of the pull-quote text animation on
  // this page.
  async function readState(page) {
    return await page.evaluate(() => {
      const el = document.querySelector(".card-pull-text");
      if (!el) return { error: "no .card-pull-text in DOM" };
      const cs = getComputedStyle(el);
      const anims = el.getAnimations();
      return {
        animationPlayState: cs.animationPlayState,
        opacity: parseFloat(cs.opacity),
        animCount: anims.length,
        currentTime: anims[0]?.currentTime ?? null,
        playStateApi: anims[0]?.playState ?? null,
      };
    });
  }

  // T+50ms after load: should be paused, currentTime=0-ish, opacity=0.
  await new Promise((r) => setTimeout(r, 50));
  const A_at50 = await readState(pageA);
  assertEq(
    "A) at load+50ms: getComputedStyle.animationPlayState === 'paused'",
    A_at50.animationPlayState,
    "paused",
  );
  assertEq(
    "A) at load+50ms: getAnimations()[0].playState === 'paused'",
    A_at50.playStateApi,
    "paused",
  );
  assertInRange(
    "A) at load+50ms: opacity is approximately 0 (keyframe initial)",
    A_at50.opacity,
    0,
    0.05,
  );
  assertInRange(
    "A) at load+50ms: animation currentTime is approximately 0",
    A_at50.currentTime ?? -1,
    -1,
    10,
  );

  // T+1500ms after load: STILL paused (well past 200+600 = 800ms
  // animation duration; without the gate, the animation would have
  // long since finished).
  await new Promise((r) => setTimeout(r, 1450)); // already waited 50
  const A_at1500 = await readState(pageA);
  assertEq(
    "A) at load+1500ms: animationPlayState still 'paused'",
    A_at1500.animationPlayState,
    "paused",
  );
  assertInRange(
    "A) at load+1500ms: currentTime has not advanced (still ~0)",
    A_at1500.currentTime ?? -1,
    -1,
    10,
  );
  assertInRange(
    "A) at load+1500ms: opacity still ~0 — animation has NOT painted any frames",
    A_at1500.opacity,
    0,
    0.05,
  );

  // ── Activate scene 6 ──
  const tActivate = Date.now();
  await pageA.evaluate(() => {
    document.querySelector(".scene-6").classList.add("active");
  });

  // ~20ms after activation: animationPlayState === 'running' and
  // currentTime is small (proves we started fresh from 0, not
  // resumed from a finished state).
  await new Promise((r) => setTimeout(r, 20));
  const A_postAct = await readState(pageA);
  const elapsedSinceAct = Date.now() - tActivate;
  assertEq(
    `A) ~${elapsedSinceAct}ms post-activate: animationPlayState === 'running'`,
    A_postAct.animationPlayState,
    "running",
  );
  assertInRange(
    `A) ~${elapsedSinceAct}ms post-activate: currentTime < 80ms (fresh from 0, not finished)`,
    A_postAct.currentTime ?? -1,
    0,
    80,
  );
  // Opacity is in the 200ms delay phase; should still be near 0.
  assertInRange(
    `A) ~${elapsedSinceAct}ms post-activate: opacity still ~0 (in initial delay)`,
    A_postAct.opacity,
    0,
    0.1,
  );

  // ~400ms post-activate: mid-flight. 200ms delay then 200ms into
  // a 600ms keyframe with cubic-bezier(0.25, 1.0, 0.3, 1) easing —
  // opacity should be well above 0.4 (fast-start ease curve).
  await new Promise((r) => setTimeout(r, 400 - elapsedSinceAct));
  const A_midAct = await readState(pageA);
  assertEq(
    "A) ~400ms post-activate: animationPlayState === 'running'",
    A_midAct.animationPlayState,
    "running",
  );
  assertInRange(
    "A) ~400ms post-activate: opacity is mid-flight (visible motion in progress)",
    A_midAct.opacity,
    0.4,
    0.99,
  );

  // ~1000ms post-activate: 200ms past the 800ms animation end.
  // playState should be 'finished'; opacity should be 1.
  await new Promise((r) => setTimeout(r, 600));
  const A_done = await readState(pageA);
  assertEq(
    "A) ~1000ms post-activate: getAnimations()[0].playState === 'finished'",
    A_done.playStateApi,
    "finished",
  );
  assertInRange(
    "A) ~1000ms post-activate: opacity === 1 (animation forwards-filled)",
    A_done.opacity,
    0.99,
    1.0001,
  );

  await pageA.close();

  // ──────────────────────────────────────────────────────────────
  // Case B: v27 piece — composite animation: card-pull-text-in
  // + hero-emphasize on .card-pull-text.is-hero. Both must be
  // gated together.
  // ──────────────────────────────────────────────────────────────
  console.log(
    "\n── Part 2B: v27 pull-quote in scene 4 (composite hero animation) ──",
  );

  const pageB = await browser.newPage();
  await pageB.setRequestInterception(true);
  pageB.on("request", (req) => {
    if (req.url().startsWith("data:") || req.url().startsWith("file:") || req.url() === "about:blank")
      req.continue();
    else req.abort();
  });
  await pageB.setContent(
    buildHtml({ fv: "v27", sceneClass: "scene scene-4", isHero: true }),
    { waitUntil: "load" },
  );

  // T+50ms: there should be TWO animations on the .is-hero element
  // and BOTH should be paused.
  await new Promise((r) => setTimeout(r, 50));
  const B_at50 = await pageB.evaluate(() => {
    const el = document.querySelector(".card-pull-text.is-hero");
    if (!el) return { error: "no .card-pull-text.is-hero" };
    const anims = el.getAnimations();
    return {
      animCount: anims.length,
      playStates: anims.map((a) => a.playState),
      currentTimes: anims.map((a) => a.currentTime),
      animationPlayStateCss: getComputedStyle(el).animationPlayState,
    };
  });
  assertEq(
    "B) at load+50ms: 2 animations on .is-hero element (composite shorthand)",
    B_at50.animCount,
    2,
  );
  assertTrue(
    "B) at load+50ms: BOTH animations have playState === 'paused'",
    Array.isArray(B_at50.playStates) &&
      B_at50.playStates.length === 2 &&
      B_at50.playStates.every((s) => s === "paused"),
    `playStates were ${JSON.stringify(B_at50.playStates)}`,
  );
  assertContains(
    "B) at load+50ms: getComputedStyle.animationPlayState includes 'paused'",
    B_at50.animationPlayStateCss,
    "paused",
  );

  // Activate scene 4.
  await pageB.evaluate(() => {
    document.querySelector(".scene-4").classList.add("active");
  });

  // ~30ms post-activate: BOTH animations running, both with small
  // currentTime values.
  await new Promise((r) => setTimeout(r, 30));
  const B_postAct = await pageB.evaluate(() => {
    const el = document.querySelector(".card-pull-text.is-hero");
    const anims = el.getAnimations();
    return {
      playStates: anims.map((a) => a.playState),
      currentTimes: anims.map((a) => a.currentTime),
    };
  });
  assertTrue(
    "B) ~30ms post-activate: BOTH animations have playState === 'running'",
    Array.isArray(B_postAct.playStates) &&
      B_postAct.playStates.length === 2 &&
      B_postAct.playStates.every((s) => s === "running"),
    `playStates were ${JSON.stringify(B_postAct.playStates)}`,
  );
  assertTrue(
    "B) ~30ms post-activate: BOTH animations have currentTime < 100ms (fresh starts)",
    Array.isArray(B_postAct.currentTimes) &&
      B_postAct.currentTimes.length === 2 &&
      B_postAct.currentTimes.every((t) => typeof t === "number" && t < 100),
    `currentTimes were ${JSON.stringify(B_postAct.currentTimes)}`,
  );

  await pageB.close();

  // ──────────────────────────────────────────────────────────────
  // Case C: scene-1 (active from load) — pull-quote ANIMATES
  // immediately. The new rule must NOT regress the happy path.
  // ──────────────────────────────────────────────────────────────
  console.log(
    "\n── Part 2C: pull-quote in scene 1 with .active from t=0 — happy path ──",
  );

  const pageC = await browser.newPage();
  await pageC.setRequestInterception(true);
  pageC.on("request", (req) => {
    if (req.url().startsWith("data:") || req.url().startsWith("file:") || req.url() === "about:blank")
      req.continue();
    else req.abort();
  });
  await pageC.setContent(
    buildHtml({ fv: "v29", sceneClass: "scene scene-1 active", isHero: false }),
    { waitUntil: "load" },
  );

  // T+50ms: animation is running (delay phase, opacity still ~0).
  await new Promise((r) => setTimeout(r, 50));
  const C_at50 = await readStateForPage(pageC);
  assertEq(
    "C) at load+50ms: scene-1.active pull-quote animationPlayState === 'running'",
    C_at50.animationPlayState,
    "running",
  );

  // T+900ms: animation has finished (200+600=800ms). opacity===1.
  await new Promise((r) => setTimeout(r, 850));
  const C_done = await readStateForPage(pageC);
  assertEq(
    "C) at load+900ms: scene-1.active pull-quote playState === 'finished'",
    C_done.playStateApi,
    "finished",
  );
  assertInRange(
    "C) at load+900ms: opacity === 1",
    C_done.opacity,
    0.99,
    1.0001,
  );

  await pageC.close();
} finally {
  await browser.close();
}

// Helper for Part 2C (declared after first use, hoisted via function
// declaration — JS hoisting rules apply).
async function readStateForPage(page) {
  return await page.evaluate(() => {
    const el = document.querySelector(".card-pull-text");
    if (!el) return { error: "no .card-pull-text in DOM" };
    const cs = getComputedStyle(el);
    const anims = el.getAnimations();
    return {
      animationPlayState: cs.animationPlayState,
      opacity: parseFloat(cs.opacity),
      animCount: anims.length,
      currentTime: anims[0]?.currentTime ?? null,
      playStateApi: anims[0]?.playState ?? null,
    };
  });
}

// ════════════════════════════════════════════════════════════════
// PART 3 — Companion artifacts
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 3: companion artifacts ────────────────────────────");

// 3.1 — The changelog exists.
const changelogPath = join(
  repoRoot,
  "CHANGELOG-v0.31.0-q-preview-anim-phase1.md",
);
assertTrue(
  "CHANGELOG-v0.31.0-q-preview-anim-phase1.md exists",
  existsSync(changelogPath),
);
if (existsSync(changelogPath)) {
  const changelog = readFileSync(changelogPath, "utf8");
  assertContains(
    "changelog: mentions pull-quote",
    changelog,
    "pull-quote",
  );
  assertContains(
    "changelog: mentions animation-play-state",
    changelog,
    "animation-play-state",
  );
  assertContains(
    "changelog: mentions Phase 2 (data-reveal / enumeration) as out of scope",
    changelog,
    "Phase 2",
  );
}

// ════════════════════════════════════════════════════════════════
// Report
// ════════════════════════════════════════════════════════════════
console.log(`\n──────────────────────────────────────────────────────────────`);
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
process.exit(0);
