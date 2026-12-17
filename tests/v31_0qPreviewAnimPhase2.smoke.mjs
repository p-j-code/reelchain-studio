// tests/v31_0qPreviewAnimPhase2.smoke.mjs
//
// v0.31.0-q-preview-anim-phase2 — runtime + static guards for the
// preview-side animation gate on data-reveal and enumeration.
//
// Phase 2 extends the Phase 1 mechanism to two additional v27+ cards
// that share pull-quote's animation pattern. The new CSS block in
// baseStyles.ts adds:
//
//   .scene [data-anim-id="data-reveal"] .card-data-row,
//   .scene.active … .card-data-row                 (base gate)
//   .scene[…] .card-data-row.is-hero (!important)  (composite override)
//   .scene[…] .card-enum-row                       (enumeration gate)
//
// This smoke has THREE runtime scenarios + regression guards:
//
//   A) data-reveal in scene 4 with five non-hero rows: every row's
//      staggered animation is paused at currentTime=0 during the
//      dormant window, and resumes from 0 on activation.
//   B) data-reveal in scene 4 with one hero row: the composite
//      animation (card-data-row-in + hero-emphasize) is paused as
//      a pair before activation and resumes as a pair after, with
//      the hero-emphasize scale-up visibly firing 2s post-activate.
//      This scenario was the empirical trigger for the implementation
//      deviation (adding the .is-hero !important rule).
//   C) enumeration in scene 4 with five rows: same paused/resume
//      invariants, plus a transform check that the translateX(-12px)
//      starting state is mid-animation right after activation.
//
// Regression guards:
//   - Phase 1's pull-quote gate still works (test that the new rules
//     didn't accidentally regress pull-quote).
//   - A v26 piece using `numbered-list` is byte-identical: the new
//     selectors don't match `.anim-numlist-row`.
//   - A v26 piece using `bill-card` is byte-identical: the new
//     selectors don't match `.anim-bill-row`.
//
// Like Phase 1's smoke, this test does NOT call renderPieceHtml. It
// constructs HTML inline whose structure mirrors what the renderer
// emits, and inlines the relevant CSS byte-aligned with baseStyles.ts
// and cssAnimationLibrary.ts. Static checks against baseStyles.ts
// confirm the source-of-truth hasn't drifted.
//
// Run: node tests/v31_0qPreviewAnimPhase2.smoke.mjs
// Exit 0 on all PASS, 1 on any FAIL.

import { readFileSync, existsSync, globSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

// ── Tiny harness, matching Phase 1's style ───────────────────────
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

// Comment-stripped view for selector-counting checks (mirrors the
// Phase 1 smoke's approach).
const baseStylesNoComments = baseStylesSource.replace(
  /\/\*[\s\S]*?\*\//g,
  (m) => m.replace(/[^\n]/g, " "),
);

// 1.1 — the changelog tag is present (greppable provenance).
assertContains(
  "baseStyles: v0.31.0-q-preview-anim-phase2 tag in source",
  baseStylesSource,
  "v0.31.0-q-preview-anim-phase2",
);

// 1.2 — Phase 1's tag is also still present (we didn't accidentally
// blow it away while inserting the Phase 2 block).
assertContains(
  "baseStyles: v0.31.0-q-preview-anim-phase1 tag still in source (Phase 1 intact)",
  baseStylesSource,
  "v0.31.0-q-preview-anim-phase1",
);

// 1.3 — data-reveal selectors present.
assertContains(
  "baseStyles: data-reveal paused selector present",
  baseStylesSource,
  '.scene [data-anim-id="data-reveal"] .card-data-row {',
);
assertContains(
  "baseStyles: data-reveal running selector present",
  baseStylesSource,
  '.scene.active [data-anim-id="data-reveal"] .card-data-row {',
);

// 1.4 — data-reveal is-hero override selectors present (the
// implementation deviation — see baseStyles.ts comment block for
// the specificity-trap rationale).
assertContains(
  "baseStyles: data-reveal is-hero paused override present (!important)",
  baseStylesSource,
  '.scene [data-anim-id="data-reveal"] .card-data-row.is-hero {',
);
assertContains(
  "baseStyles: data-reveal is-hero running override present (!important)",
  baseStylesSource,
  '.scene.active [data-anim-id="data-reveal"] .card-data-row.is-hero {',
);

// 1.5 — enumeration selectors present.
assertContains(
  "baseStyles: enumeration paused selector present",
  baseStylesSource,
  '.scene [data-anim-id="enumeration"] .card-enum-row {',
);
assertContains(
  "baseStyles: enumeration running selector present",
  baseStylesSource,
  '.scene.active [data-anim-id="enumeration"] .card-enum-row {',
);

// 1.6 — Phase 2 selector-count check. The Phase 2 block adds exactly
// 6 selector lines:
//   - data-reveal paused base                (1)
//   - data-reveal running base               (1)
//   - data-reveal is-hero paused override    (1)
//   - data-reveal is-hero running override   (1)
//   - enumeration paused base                (1)
//   - enumeration running base               (1)
// If a later phase adds selectors, this assertion will fail loudly
// and the maintainer must update it intentionally — same convention
// as Phase 1's count check.
{
  const dataRevealLines = baseStylesNoComments
    .split("\n")
    .filter((line) => line.includes('data-anim-id="data-reveal"'));
  assertEq(
    "baseStyles: exactly 4 selector lines reference data-anim-id=data-reveal (2 base + 2 is-hero)",
    dataRevealLines.length,
    4,
  );
  const enumerationLines = baseStylesNoComments
    .split("\n")
    .filter((line) => line.includes('data-anim-id="enumeration"'));
  assertEq(
    "baseStyles: exactly 2 selector lines reference data-anim-id=enumeration",
    enumerationLines.length,
    2,
  );
  // Phase 2 scope check — no v26/v29 card class names have leaked
  // into the new selectors.
  const forbiddenLeaves = [
    "numbered-list",
    "anim-numlist",
    "bill-card",
    "anim-bill",
    "stat-takeover",
    "stamp-verdict",
    "bottom-panel",
    "phone-mockup",
    "timeline-card",
    "z-stack",
    "bill-doc",
    "comparison-chips",
    "solution-card",
    "alert-banner",
    "stamp-reveal",
    "caption-card-bg",
    "letterbox-text-bg",
  ];
  const phase2Lines = [...dataRevealLines, ...enumerationLines];
  for (const line of phase2Lines) {
    for (const f of forbiddenLeaves) {
      assertTrue(
        `baseStyles: phase 2 selector line does not mention "${f}" — ${JSON.stringify(line.trim()).slice(0, 80)}`,
        !line.includes(f),
      );
    }
  }
}

// 1.7 — animation-play-state declaration audit. Every declaration in
// the file must be on an allowlisted selector (sequence precedent,
// pull-quote from Phase 1, data-reveal or enumeration from Phase 2,
// or the v29 cookbook cascade from Phase 3). Same walker as Phase 1's
// check, with the allowlist widened across phases.
{
  const lines = baseStylesNoComments.split("\n");
  let selectorBuffer = "";
  let seenAnimationPlayStateBlocks = 0;
  const dataRevealPausedHits = [];
  const dataRevealRunningHits = [];
  const enumerationPausedHits = [];
  const enumerationRunningHits = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trimEnd().endsWith("{")) {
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
      // Phase 3 v29 cascade selector pattern: contains [data-fv="v29"]
      // AND uses the [data-anim-id] universal descendant pattern.
      const isV29Cascade =
        selectorBuffer.includes('[data-fv="v29"]') &&
        /\[data-anim-id\]\s*\*/.test(selectorBuffer);
      // Phase 4 Block A — PIP entrance gate (base + news override) on
      // .pane.pane-secondary inside [data-comp^="pip_"] scenes scoped to
      // v27/v28/v29.
      const isPipGate = selectorBuffer.includes('[data-comp^="pip_"]');
      // Phase 4 Block B — v28 anchored cascade (base universal selector
      // + nth-child stagger !important override). Either form qualifies.
      const isV28Cascade =
        selectorBuffer.includes('[data-fv="v28"]') &&
        selectorBuffer.includes("[data-anim-id]");
      assertTrue(
        `baseStyles: animation-play-state at line ~${i + 1} is on an allowlisted selector (pull-quote/sequence/data-reveal/enumeration/v29-cascade/pip-gate/v28-cascade)`,
        isPullQuote ||
          isSequence ||
          isDataReveal ||
          isEnumeration ||
          isV29Cascade ||
          isPipGate ||
          isV28Cascade,
        `selector was: ${selectorBuffer.replace(/\s+/g, " ").trim().slice(0, 140)}`,
      );
      if (isDataReveal && line.includes("paused")) dataRevealPausedHits.push(i);
      else if (isDataReveal && line.includes("running"))
        dataRevealRunningHits.push(i);
      else if (isEnumeration && line.includes("paused"))
        enumerationPausedHits.push(i);
      else if (isEnumeration && line.includes("running"))
        enumerationRunningHits.push(i);
    }
  }
  // Two `paused` for data-reveal: base + is-hero override.
  assertEq(
    "baseStyles: exactly two animation-play-state: paused declarations on data-reveal (base + is-hero)",
    dataRevealPausedHits.length,
    2,
  );
  assertEq(
    "baseStyles: exactly two animation-play-state: running declarations on data-reveal (base + is-hero)",
    dataRevealRunningHits.length,
    2,
  );
  assertEq(
    "baseStyles: exactly one animation-play-state: paused declaration on enumeration",
    enumerationPausedHits.length,
    1,
  );
  assertEq(
    "baseStyles: exactly one animation-play-state: running declaration on enumeration",
    enumerationRunningHits.length,
    1,
  );
  // Total: 2 (sequence paused) + 1 (sequence running) + 2 (pull-quote
  // paused base+v27hero) + 2 (pull-quote running base+v27hero) + 2
  // (data-reveal paused base+is-hero) + 2 (data-reveal running
  // base+is-hero) + 1 (enumeration paused) + 1 (enumeration running)
  // + 2 (Phase 3 v29 cascade: 1 paused + 1 running) = 15. We don't
  // pin the exact total (sequence count varies), just assert "at
  // least 11 Phase-1+Phase-2+Phase-3 declarations + sequence".
  assertTrue(
    `baseStyles: total animation-play-state declarations >= 11 (Phase 1+2+3 + sequence) (saw ${seenAnimationPlayStateBlocks})`,
    seenAnimationPlayStateBlocks >= 11,
  );
}

// 1.8 — !important is present on the is-hero override (the deviation
// that closes the specificity trap — see baseStyles.ts comment for
// rationale).
{
  // Find the is-hero declaration lines and verify they end with
  // `!important;` — the deviation rationale relies on this.
  const isHeroDeclMatches = baseStylesNoComments.match(
    /\.scene[^{]*\.card-data-row\.is-hero\s*\{\s*animation-play-state:\s*(paused|running)\s*!important;/g,
  );
  // We expect both the .scene and .scene.active variants → 2 matches.
  assertTrue(
    `baseStyles: is-hero override declarations are marked !important (found ${isHeroDeclMatches ? isHeroDeclMatches.length : 0} of 2)`,
    Array.isArray(isHeroDeclMatches) && isHeroDeclMatches.length === 2,
  );
}

// ════════════════════════════════════════════════════════════════
// PART 2 — RUNTIME checks via puppeteer-core
// ════════════════════════════════════════════════════════════════

// Resolve Chromium binary (same approach as Phase 1 smoke).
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

const { default: puppeteer } = await import("puppeteer-core");

// ── Inline CSS — byte-aligned with the real sources ──────────────
//
// Two ordering rules matter here:
//   (a) baseStyles appears BEFORE cssAnimationLibrary in the
//       rendered HTML's <style> output, so we mirror that order
//       below. The is-hero specificity trap depends on it.
//   (b) The cssAnimationLibrary rules below are simplified
//       versions of the real ones — only the animation: shorthand
//       and the keyframes that the play-state gate has to fight.
//       Everything else (font sizes, padding, mood tokens) is
//       irrelevant to what's being tested.

const sharedCss = `
  .scene {
    position: absolute; inset: 0;
    opacity: 0;
    pointer-events: none;
    transition: opacity 80ms ease;
  }
  .scene.active { opacity: 1; pointer-events: auto; }
  .pane { position: relative; width: 100%; height: 100%; }

  /* ── baseStyles Phase 1 rules (carried over for regression case) ── */
  .scene [data-anim-id="pull-quote"] .card-pull-text,
  .scene [data-anim-id="pull-quote"] .card-pull-attr {
    animation-play-state: paused;
  }
  .scene.active [data-anim-id="pull-quote"] .card-pull-text,
  .scene.active [data-anim-id="pull-quote"] .card-pull-attr {
    animation-play-state: running;
  }
  .scene[data-fv="v27"] [data-anim-id="pull-quote"] .card-pull-text.is-hero {
    animation-play-state: paused !important;
  }
  .scene.active[data-fv="v27"] [data-anim-id="pull-quote"] .card-pull-text.is-hero {
    animation-play-state: running !important;
  }

  /* ── baseStyles Phase 2 rules (UNDER TEST) ── */
  .scene [data-anim-id="data-reveal"] .card-data-row {
    animation-play-state: paused;
  }
  .scene.active [data-anim-id="data-reveal"] .card-data-row {
    animation-play-state: running;
  }
  .scene [data-anim-id="data-reveal"] .card-data-row.is-hero {
    animation-play-state: paused !important;
  }
  .scene.active [data-anim-id="data-reveal"] .card-data-row.is-hero {
    animation-play-state: running !important;
  }
  .scene [data-anim-id="enumeration"] .card-enum-row {
    animation-play-state: paused;
  }
  .scene.active [data-anim-id="enumeration"] .card-enum-row {
    animation-play-state: running;
  }

  /* ── cssAnimationLibrary rules — appended AFTER baseStyles in the
        rendered HTML; the is-hero specificity trap depends on this
        ordering. Mirror it here. ── */

  /* pull-quote (Phase 1 regression — kept minimal) */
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

  /* data-reveal — base row + is-hero composite (specificity 0,3,0 both
     ways → source-order wins → without the !important override, the
     hero row's animation: shorthand would reset play-state to running) */
  [data-anim-id="data-reveal"] .card-data-row {
    display: flex; justify-content: space-between; align-items: baseline;
    padding: 8px 0;
    opacity: 0;
    animation: card-data-row-in 400ms cubic-bezier(0.25, 1.0, 0.3, 1) forwards;
    animation-delay: calc(200ms + var(--i) * 80ms);
  }
  [data-anim-id="data-reveal"] .card-data-row.is-hero {
    animation:
      card-data-row-in 400ms cubic-bezier(0.25, 1.0, 0.3, 1) forwards,
      hero-emphasize 1500ms ease-out 300ms forwards;
    animation-delay: calc(200ms + var(--i) * 80ms), 300ms;
    transform-origin: center center;
  }
  @keyframes card-data-row-in {
    to { opacity: 1; }
  }
  @keyframes hero-emphasize {
    from { transform: scale(1); }
    to   { transform: scale(1.04); }
  }

  /* enumeration — translateX(-12px) starting state */
  [data-anim-id="enumeration"] .card-enum-row {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 8px;
    align-items: baseline;
    opacity: 0; transform: translateX(-12px);
    animation: card-enum-row-in 500ms cubic-bezier(0.25, 1.0, 0.3, 1) forwards;
    animation-delay: calc(var(--i) * 120ms);
  }
  @keyframes card-enum-row-in {
    to { opacity: 1; transform: translateX(0); }
  }

  /* numbered-list (v26 predecessor) — kept for regression check.
     Confirms Phase 2 selectors don't accidentally match this. */
  [data-anim-id="numbered-list"] .anim-numlist-row {
    opacity: 0; transform: translateX(-24px);
    animation: anim-numlist-in 0.45s cubic-bezier(0.25, 1.4, 0.5, 1) forwards;
    animation-delay: calc(var(--i) * 110ms);
  }
  @keyframes anim-numlist-in {
    to { opacity: 1; transform: translateX(0); }
  }

  /* bill-card (v26 predecessor) — same. */
  [data-anim-id="bill-card"] .anim-bill-row {
    opacity: 0;
    animation: anim-bill-row-in 0.55s ease forwards;
    animation-delay: calc(var(--i) * 80ms);
  }
  @keyframes anim-bill-row-in {
    to { opacity: 1; }
  }
`;

// Build HTML for the three primary scenarios (A, B, C). The card type
// is parameterised, items array drives how many rows render.
function buildHtml({ fv, sceneClass, animId, items, heroIndex }) {
  let rowsHtml = "";
  if (animId === "data-reveal") {
    rowsHtml = items
      .map((item, i) => {
        const isHero = typeof heroIndex === "number" && i === heroIndex;
        return `<div class="card-data-row${isHero ? " is-hero" : ""}" style="--i:${i}">
          <span class="card-data-label">${item.label}</span>
          <span class="card-data-value">${item.amount}</span>
        </div>`;
      })
      .join("");
    rowsHtml = `<div class="card-data">${rowsHtml}</div>`;
  } else if (animId === "enumeration") {
    rowsHtml = items
      .map(
        (text, i) => `<div class="card-enum-row" style="--i:${i}">
          <span class="card-enum-num">${i + 1}</span>
          <span class="card-enum-text">${text}</span>
        </div>`,
      )
      .join("");
    rowsHtml = `<div class="card-enum">${rowsHtml}</div>`;
  } else if (animId === "pull-quote") {
    rowsHtml = `<div class="card-pull">
      <div class="card-pull-text">Quote text.</div>
      <div class="card-pull-attr">— Attribution</div>
    </div>`;
  } else if (animId === "numbered-list") {
    rowsHtml = items
      .map(
        (text, i) => `<div class="anim-numlist-row" style="--i:${i}">
          <span class="anim-numlist-num">${i + 1}</span>
          <span class="anim-numlist-text">${text}</span>
        </div>`,
      )
      .join("");
    rowsHtml = `<div class="anim-numlist">${rowsHtml}</div>`;
  } else if (animId === "bill-card") {
    rowsHtml = items
      .map(
        (item, i) => `<div class="anim-bill-row" style="--i:${i}">
          <span>${item.label}</span><span>${item.amount}</span>
        </div>`,
      )
      .join("");
    rowsHtml = `<div class="anim-bill"><div class="anim-bill-card">${rowsHtml}</div></div>`;
  }
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${sharedCss}</style></head>
<body>
  <section class="${sceneClass}" data-fv="${fv}" data-comp="solo">
    <div class="pane pane-primary" data-anim-id="${animId}">${rowsHtml}</div>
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
    "--disable-features=NetworkService",
  ],
});

// Helper to block external requests on every test page.
function attachRequestBlocker(page) {
  return page.setRequestInterception(true).then(() => {
    page.on("request", (req) => {
      if (
        req.url().startsWith("data:") ||
        req.url().startsWith("file:") ||
        req.url() === "about:blank"
      ) {
        req.continue();
      } else {
        req.abort();
      }
    });
  });
}

try {
  // ──────────────────────────────────────────────────────────────
  // Scenario A: data-reveal in scene 4, 5 non-hero rows
  // ──────────────────────────────────────────────────────────────
  console.log(
    "\n── Part 2A: data-reveal in scene 4 (5 non-hero rows, staggered) ──",
  );

  const pageA = await browser.newPage();
  await attachRequestBlocker(pageA);
  await pageA.setContent(
    buildHtml({
      fv: "v29",
      sceneClass: "scene scene-4",
      animId: "data-reveal",
      items: [
        { label: "Row 0", amount: "₹100" },
        { label: "Row 1", amount: "₹200" },
        { label: "Row 2", amount: "₹300" },
        { label: "Row 3", amount: "₹400" },
        { label: "Row 4", amount: "₹500" },
      ],
      // No heroIndex → all rows are non-hero.
    }),
    { waitUntil: "load" },
  );

  // T+1500ms: well past the worst-case finish window (200 + 4*80 + 400
  // = 920ms). Every row should still be paused at currentTime ~0.
  await new Promise((r) => setTimeout(r, 1500));
  const A_dormant = await pageA.evaluate(() => {
    const rows = Array.from(document.querySelectorAll(".card-data-row"));
    return rows.map((row, idx) => {
      const cs = getComputedStyle(row);
      const anims = row.getAnimations();
      return {
        idx,
        computedPlayState: cs.animationPlayState,
        opacity: parseFloat(cs.opacity),
        animCount: anims.length,
        animPlayState: anims[0]?.playState ?? null,
        animCurrentTime: anims[0]?.currentTime ?? null,
      };
    });
  });
  assertEq(
    "A) at load+1500ms: 5 rows rendered",
    A_dormant.length,
    5,
  );
  for (const r of A_dormant) {
    assertEq(
      `A) row ${r.idx} at load+1500ms: computedPlayState === 'paused'`,
      r.computedPlayState,
      "paused",
    );
    assertEq(
      `A) row ${r.idx} at load+1500ms: getAnimations()[0].playState === 'paused'`,
      r.animPlayState,
      "paused",
    );
    assertInRange(
      `A) row ${r.idx} at load+1500ms: currentTime is ~0 (animation has not advanced)`,
      r.animCurrentTime ?? -1,
      -1,
      10,
    );
    assertInRange(
      `A) row ${r.idx} at load+1500ms: opacity is ~0`,
      r.opacity,
      0,
      0.05,
    );
  }

  // Activate scene 4.
  const tActivateA = Date.now();
  await pageA.evaluate(() => {
    document.querySelector(".scene-4").classList.add("active");
  });

  // ~50ms post-activate: every row running, every row currentTime < 100
  // (proves all rows started fresh from 0, not from a finished state).
  await new Promise((r) => setTimeout(r, 50));
  const A_postAct = await pageA.evaluate(() => {
    const rows = Array.from(document.querySelectorAll(".card-data-row"));
    return rows.map((row, idx) => {
      const anims = row.getAnimations();
      return {
        idx,
        animPlayState: anims[0]?.playState ?? null,
        animCurrentTime: anims[0]?.currentTime ?? null,
      };
    });
  });
  const elapsedPostActA = Date.now() - tActivateA;
  for (const r of A_postAct) {
    assertEq(
      `A) row ${r.idx} ~${elapsedPostActA}ms post-activate: playState === 'running'`,
      r.animPlayState,
      "running",
    );
    assertInRange(
      `A) row ${r.idx} ~${elapsedPostActA}ms post-activate: currentTime < 100ms (fresh from 0, not resumed from finished)`,
      r.animCurrentTime ?? -1,
      0,
      100,
    );
  }

  // ~1500ms post-activate: every row should be finished, opacity == 1.
  // Row 4 (highest delay) finishes at 200 + 4*80 + 400 = 920ms;
  // 1500ms gives generous slack.
  await new Promise((r) => setTimeout(r, 1500 - 50));
  const A_done = await pageA.evaluate(() => {
    const rows = Array.from(document.querySelectorAll(".card-data-row"));
    return rows.map((row, idx) => {
      const cs = getComputedStyle(row);
      const anims = row.getAnimations();
      return {
        idx,
        opacity: parseFloat(cs.opacity),
        animPlayState: anims[0]?.playState ?? null,
      };
    });
  });
  for (const r of A_done) {
    assertEq(
      `A) row ${r.idx} ~1500ms post-activate: playState === 'finished'`,
      r.animPlayState,
      "finished",
    );
    assertInRange(
      `A) row ${r.idx} ~1500ms post-activate: opacity === 1 (forwards-filled)`,
      r.opacity,
      0.99,
      1.0001,
    );
  }

  await pageA.close();

  // ──────────────────────────────────────────────────────────────
  // Scenario B: data-reveal in scene 4, ONE hero row (composite
  // animation). This is the case that triggered the implementation
  // deviation (added the .is-hero !important rule).
  // ──────────────────────────────────────────────────────────────
  console.log(
    "\n── Part 2B: data-reveal in scene 4 (one is-hero row, composite) ──",
  );

  const pageB = await browser.newPage();
  await attachRequestBlocker(pageB);
  await pageB.setContent(
    buildHtml({
      fv: "v29",
      sceneClass: "scene scene-4",
      animId: "data-reveal",
      items: [
        { label: "Row 0", amount: "₹100" },
        { label: "Row 1", amount: "₹200" },
        { label: "Row 2 (hero)", amount: "₹300" },
        { label: "Row 3", amount: "₹400" },
        { label: "Row 4", amount: "₹500" },
      ],
      heroIndex: 2,
    }),
    { waitUntil: "load" },
  );

  // T+1500ms BEFORE activation: hero row's composite animation should
  // have BOTH animations paused at currentTime ~0. Without the
  // .is-hero !important override, the cssAnimationLibrary `animation:`
  // shorthand's reset of animation-play-state to running would win at
  // equal specificity by source order, and both would be `running`
  // (and likely `finished` by 1500ms, since neither's delay exceeds
  // ~1000ms).
  await new Promise((r) => setTimeout(r, 1500));
  const B_dormant = await pageB.evaluate(() => {
    const hero = document.querySelector(".card-data-row.is-hero");
    if (!hero) return { error: "no .card-data-row.is-hero" };
    const cs = getComputedStyle(hero);
    const anims = hero.getAnimations();
    return {
      computedPlayState: cs.animationPlayState,
      opacity: parseFloat(cs.opacity),
      animCount: anims.length,
      animPlayStates: anims.map((a) => a.playState),
      animCurrentTimes: anims.map((a) => a.currentTime),
      // Identity matrix is "none" or "matrix(1, 0, 0, 1, 0, 0)" —
      // before any scale-up has fired. The hero-emphasize keyframe
      // moves to scale(1.04) over 1500ms; if it had been running,
      // by 1500ms it would have advanced visibly.
      transform: cs.transform,
    };
  });
  assertEq(
    "B) at load+1500ms: 2 animations on .is-hero (composite shorthand)",
    B_dormant.animCount,
    2,
  );
  assertTrue(
    "B) at load+1500ms: BOTH composite animations have playState === 'paused'",
    Array.isArray(B_dormant.animPlayStates) &&
      B_dormant.animPlayStates.length === 2 &&
      B_dormant.animPlayStates.every((s) => s === "paused"),
    `playStates were ${JSON.stringify(B_dormant.animPlayStates)}`,
  );
  assertTrue(
    "B) at load+1500ms: BOTH composite animations have currentTime ~0 (no advance during dormancy)",
    Array.isArray(B_dormant.animCurrentTimes) &&
      B_dormant.animCurrentTimes.length === 2 &&
      B_dormant.animCurrentTimes.every(
        (t) => typeof t === "number" && t >= 0 && t < 20,
      ),
    `currentTimes were ${JSON.stringify(B_dormant.animCurrentTimes)}`,
  );
  assertInRange(
    "B) at load+1500ms: hero opacity is ~0 (entrance hasn't run)",
    B_dormant.opacity,
    0,
    0.05,
  );
  // Identity transform (or `none`) — hero-emphasize has not animated.
  assertTrue(
    `B) at load+1500ms: hero transform is identity (hero-emphasize hasn't fired) — got ${JSON.stringify(B_dormant.transform)}`,
    B_dormant.transform === "none" ||
      B_dormant.transform === "matrix(1, 0, 0, 1, 0, 0)",
  );

  // Activate scene 4.
  const tActivateB = Date.now();
  await pageB.evaluate(() => {
    document.querySelector(".scene-4").classList.add("active");
  });

  // ~50ms post-activate: both composite animations running, both with
  // currentTime < 100ms (fresh starts from 0, not resumes from finished).
  await new Promise((r) => setTimeout(r, 50));
  const B_postAct = await pageB.evaluate(() => {
    const hero = document.querySelector(".card-data-row.is-hero");
    const anims = hero.getAnimations();
    return {
      animPlayStates: anims.map((a) => a.playState),
      animCurrentTimes: anims.map((a) => a.currentTime),
    };
  });
  const elapsedB = Date.now() - tActivateB;
  assertTrue(
    `B) ~${elapsedB}ms post-activate: BOTH composite animations have playState === 'running'`,
    Array.isArray(B_postAct.animPlayStates) &&
      B_postAct.animPlayStates.length === 2 &&
      B_postAct.animPlayStates.every((s) => s === "running"),
    `playStates were ${JSON.stringify(B_postAct.animPlayStates)}`,
  );
  assertTrue(
    `B) ~${elapsedB}ms post-activate: BOTH composite animations have currentTime < 100ms (fresh from 0)`,
    Array.isArray(B_postAct.animCurrentTimes) &&
      B_postAct.animCurrentTimes.length === 2 &&
      B_postAct.animCurrentTimes.every(
        (t) => typeof t === "number" && t < 100,
      ),
    `currentTimes were ${JSON.stringify(B_postAct.animCurrentTimes)}`,
  );

  // ~2000ms post-activate: hero-emphasize starts at 300ms and runs
  // 1500ms, so by 2000ms it should be ~1700ms into a 1500ms duration
  // → finished, transform settled at scale(1.04). If hero-emphasize
  // had NOT been paused alongside card-data-row-in (the bug we're
  // guarding against), it would have completed during the dormant
  // window and the scale would be visible at activation; if instead
  // both were truly paused-and-resumed-together, the scale-up plays
  // through after activation. Either way, by 2000ms the transform is
  // scale(1.04). The actual signal here is the BEFORE state (transform
  // === identity at load+1500ms before activation), which we asserted
  // above. This check is a sanity confirmation that hero-emphasize
  // actually runs and ends at the expected end-state.
  await new Promise((r) => setTimeout(r, 2000 - 50));
  const B_late = await pageB.evaluate(() => {
    const hero = document.querySelector(".card-data-row.is-hero");
    const cs = getComputedStyle(hero);
    return {
      opacity: parseFloat(cs.opacity),
      transform: cs.transform,
    };
  });
  assertInRange(
    "B) ~2000ms post-activate: hero opacity === 1 (card-data-row-in finished)",
    B_late.opacity,
    0.99,
    1.0001,
  );
  // matrix(1.04, 0, 0, 1.04, 0, 0) → scale(1.04). Parse the first
  // matrix component.
  {
    const m = /matrix\(\s*([0-9.]+)\s*,/.exec(B_late.transform || "");
    const scaleX = m ? parseFloat(m[1]) : NaN;
    assertInRange(
      `B) ~2000ms post-activate: hero transform shows scale(1.04) (hero-emphasize fired after activation) — got ${JSON.stringify(B_late.transform)}`,
      scaleX,
      1.035,
      1.0451,
    );
  }

  await pageB.close();

  // ──────────────────────────────────────────────────────────────
  // Scenario C: enumeration in scene 4, 5 rows
  // ──────────────────────────────────────────────────────────────
  console.log(
    "\n── Part 2C: enumeration in scene 4 (5 rows, staggered translateX) ──",
  );

  const pageC = await browser.newPage();
  await attachRequestBlocker(pageC);
  await pageC.setContent(
    buildHtml({
      fv: "v29",
      sceneClass: "scene scene-4",
      animId: "enumeration",
      items: ["First", "Second", "Third", "Fourth", "Fifth"],
    }),
    { waitUntil: "load" },
  );

  // T+1500ms: dormant — past worst-case finish (4*120 + 500 = 980ms).
  await new Promise((r) => setTimeout(r, 1500));
  const C_dormant = await pageC.evaluate(() => {
    const rows = Array.from(document.querySelectorAll(".card-enum-row"));
    return rows.map((row, idx) => {
      const cs = getComputedStyle(row);
      const anims = row.getAnimations();
      return {
        idx,
        computedPlayState: cs.animationPlayState,
        opacity: parseFloat(cs.opacity),
        animPlayState: anims[0]?.playState ?? null,
        animCurrentTime: anims[0]?.currentTime ?? null,
        transform: cs.transform,
      };
    });
  });
  assertEq(
    "C) at load+1500ms: 5 enumeration rows rendered",
    C_dormant.length,
    5,
  );
  for (const r of C_dormant) {
    assertEq(
      `C) row ${r.idx} at load+1500ms: computedPlayState === 'paused'`,
      r.computedPlayState,
      "paused",
    );
    assertEq(
      `C) row ${r.idx} at load+1500ms: getAnimations()[0].playState === 'paused'`,
      r.animPlayState,
      "paused",
    );
    assertInRange(
      `C) row ${r.idx} at load+1500ms: currentTime ~0`,
      r.animCurrentTime ?? -1,
      -1,
      10,
    );
    assertInRange(
      `C) row ${r.idx} at load+1500ms: opacity ~0`,
      r.opacity,
      0,
      0.05,
    );
  }

  // Activate.
  const tActivateC = Date.now();
  await pageC.evaluate(() => {
    document.querySelector(".scene-4").classList.add("active");
  });

  // ~50ms post-activate: all rows running, fresh starts. Row 0's
  // transform should be close to translateX(-12px) (animation just
  // starting from its keyframe initial state).
  await new Promise((r) => setTimeout(r, 50));
  const C_postAct = await pageC.evaluate(() => {
    const rows = Array.from(document.querySelectorAll(".card-enum-row"));
    return rows.map((row, idx) => {
      const cs = getComputedStyle(row);
      const anims = row.getAnimations();
      return {
        idx,
        animPlayState: anims[0]?.playState ?? null,
        animCurrentTime: anims[0]?.currentTime ?? null,
        transform: cs.transform,
      };
    });
  });
  const elapsedC = Date.now() - tActivateC;
  for (const r of C_postAct) {
    assertEq(
      `C) row ${r.idx} ~${elapsedC}ms post-activate: playState === 'running'`,
      r.animPlayState,
      "running",
    );
    assertInRange(
      `C) row ${r.idx} ~${elapsedC}ms post-activate: currentTime < 100ms (fresh)`,
      r.animCurrentTime ?? -1,
      0,
      100,
    );
  }
  // Row 0 specifically: by ~50ms post-activate, the animation has
  // played ~50ms of its 500ms duration → translateX should be between
  // -12 (start) and roughly halfway to 0. Parse the matrix tx value.
  {
    const row0 = C_postAct[0];
    const m = /matrix\(\s*[0-9.]+\s*,\s*[0-9.]+\s*,\s*[0-9.]+\s*,\s*[0-9.]+\s*,\s*(-?[0-9.]+)\s*,/.exec(
      row0.transform || "",
    );
    const tx = m ? parseFloat(m[1]) : NaN;
    // Pause is released, ease curve has fast start — by ~50ms tx is
    // likely between -12 and ~-4. We assert a tolerant range: tx is
    // in [-12.1, -0.1] which is "somewhere between start and end".
    // This proves the animation is mid-flight and didn't snap to end.
    assertInRange(
      `C) row 0 ~${elapsedC}ms post-activate: transform tx is mid-animation (between -12 and 0) — got ${JSON.stringify(row0.transform)}`,
      tx,
      -12.1,
      -0.1,
    );
  }

  // ~1500ms post-activate: all rows finished, transform settled at
  // translateX(0).
  await new Promise((r) => setTimeout(r, 1500 - 50));
  const C_done = await pageC.evaluate(() => {
    const rows = Array.from(document.querySelectorAll(".card-enum-row"));
    return rows.map((row, idx) => {
      const cs = getComputedStyle(row);
      const anims = row.getAnimations();
      return {
        idx,
        opacity: parseFloat(cs.opacity),
        animPlayState: anims[0]?.playState ?? null,
        transform: cs.transform,
      };
    });
  });
  for (const r of C_done) {
    assertEq(
      `C) row ${r.idx} ~1500ms post-activate: playState === 'finished'`,
      r.animPlayState,
      "finished",
    );
    assertInRange(
      `C) row ${r.idx} ~1500ms post-activate: opacity === 1`,
      r.opacity,
      0.99,
      1.0001,
    );
    // Identity-or-near-identity transform.
    const m = /matrix\(\s*[0-9.]+\s*,\s*[0-9.]+\s*,\s*[0-9.]+\s*,\s*[0-9.]+\s*,\s*(-?[0-9.]+)\s*,/.exec(
      r.transform || "",
    );
    const tx = m ? parseFloat(m[1]) : 0; // "none" → no matrix → treat as 0
    assertInRange(
      `C) row ${r.idx} ~1500ms post-activate: transform tx === 0 (settled)`,
      tx,
      -0.5,
      0.5,
    );
  }

  await pageC.close();

  // ══════════════════════════════════════════════════════════════
  // REGRESSION GUARD 1: pull-quote (Phase 1) still works after the
  // Phase 2 changes. Re-run a compressed version of Phase 1's
  // Case A.
  // ══════════════════════════════════════════════════════════════
  console.log(
    "\n── Part 2D: Regression guard — pull-quote (Phase 1) still gated correctly ──",
  );

  const pageD = await browser.newPage();
  await attachRequestBlocker(pageD);
  await pageD.setContent(
    buildHtml({
      fv: "v29",
      sceneClass: "scene scene-6",
      animId: "pull-quote",
      items: [],
    }),
    { waitUntil: "load" },
  );

  await new Promise((r) => setTimeout(r, 50));
  const D_dormant = await pageD.evaluate(() => {
    const text = document.querySelector(".card-pull-text");
    return {
      computedPlayState: getComputedStyle(text).animationPlayState,
      opacity: parseFloat(getComputedStyle(text).opacity),
    };
  });
  assertEq(
    "D) pull-quote regression: pre-activate text is paused",
    D_dormant.computedPlayState,
    "paused",
  );
  assertInRange(
    "D) pull-quote regression: pre-activate text opacity ~0",
    D_dormant.opacity,
    0,
    0.05,
  );

  await pageD.evaluate(() => {
    document.querySelector(".scene-6").classList.add("active");
  });
  await new Promise((r) => setTimeout(r, 30));
  const D_postAct = await pageD.evaluate(() => {
    const text = document.querySelector(".card-pull-text");
    const anims = text.getAnimations();
    return {
      computedPlayState: getComputedStyle(text).animationPlayState,
      currentTime: anims[0]?.currentTime ?? null,
    };
  });
  assertEq(
    "D) pull-quote regression: post-activate text is running",
    D_postAct.computedPlayState,
    "running",
  );
  assertInRange(
    "D) pull-quote regression: post-activate text currentTime < 80ms (fresh)",
    D_postAct.currentTime ?? -1,
    0,
    80,
  );

  await pageD.close();

  // ══════════════════════════════════════════════════════════════
  // REGRESSION GUARD 2: numbered-list (v26 predecessor). The Phase
  // 2 selectors must NOT match .anim-numlist-row. We test this two
  // ways:
  //   (a) After 1500ms with NO scene .active, the numbered-list
  //       animation should have FINISHED naturally (no gate paused
  //       it).
  //   (b) The Phase 2 selectors don't match — querySelector for
  //       a Phase-2-style match against the numbered-list pane
  //       returns null.
  // ══════════════════════════════════════════════════════════════
  console.log(
    "\n── Part 2E: Regression guard — v26 numbered-list is unaffected ──",
  );

  const pageE = await browser.newPage();
  await attachRequestBlocker(pageE);
  await pageE.setContent(
    buildHtml({
      fv: "v26",
      sceneClass: "scene scene-4",
      animId: "numbered-list",
      items: ["First", "Second", "Third"],
    }),
    { waitUntil: "load" },
  );

  // Wait 1500ms with no .active. The numbered-list animation duration
  // is 450ms; with i*110ms stagger, row 2 finishes at 220 + 450 = 670ms.
  // By 1500ms all rows are 'finished' if not gated. Phase 2's gate
  // must not touch them.
  await new Promise((r) => setTimeout(r, 1500));
  const E_state = await pageE.evaluate(() => {
    const rows = Array.from(document.querySelectorAll(".anim-numlist-row"));
    const phase2NoMatch =
      document.querySelector(
        '.scene [data-anim-id="numbered-list"] .card-data-row',
      ) === null &&
      document.querySelector(
        '.scene [data-anim-id="numbered-list"] .card-enum-row',
      ) === null;
    return {
      rowCount: rows.length,
      states: rows.map((r) => r.getAnimations()[0]?.playState ?? null),
      opacities: rows.map((r) => parseFloat(getComputedStyle(r).opacity)),
      phase2NoMatch,
    };
  });
  assertEq("E) numbered-list rows rendered", E_state.rowCount, 3);
  assertTrue(
    "E) Phase 2 selectors (.card-data-row / .card-enum-row) DO NOT match any numbered-list element",
    E_state.phase2NoMatch,
  );
  // Each numbered-list row's animation should have run to completion
  // (NOT paused by Phase 2's gate) — proves the gate didn't leak.
  for (let i = 0; i < E_state.rowCount; i++) {
    assertEq(
      `E) numbered-list row ${i}: playState === 'finished' (no Phase 2 gate applied)`,
      E_state.states[i],
      "finished",
    );
    assertInRange(
      `E) numbered-list row ${i}: opacity ~= 1 (animated naturally to end-state)`,
      E_state.opacities[i],
      0.99,
      1.0001,
    );
  }

  await pageE.close();

  // ══════════════════════════════════════════════════════════════
  // REGRESSION GUARD 3: bill-card (v26 predecessor). Same shape as
  // Guard 2.
  // ══════════════════════════════════════════════════════════════
  console.log(
    "\n── Part 2F: Regression guard — v26 bill-card is unaffected ──",
  );

  const pageF = await browser.newPage();
  await attachRequestBlocker(pageF);
  await pageF.setContent(
    buildHtml({
      fv: "v26",
      sceneClass: "scene scene-4",
      animId: "bill-card",
      items: [
        { label: "Gold rate", amount: "₹6,420/g" },
        { label: "Making", amount: "12%" },
      ],
    }),
    { waitUntil: "load" },
  );

  await new Promise((r) => setTimeout(r, 1500));
  const F_state = await pageF.evaluate(() => {
    const rows = Array.from(document.querySelectorAll(".anim-bill-row"));
    const phase2NoMatch =
      document.querySelector(
        '.scene [data-anim-id="bill-card"] .card-data-row',
      ) === null &&
      document.querySelector(
        '.scene [data-anim-id="bill-card"] .card-enum-row',
      ) === null;
    return {
      rowCount: rows.length,
      states: rows.map((r) => r.getAnimations()[0]?.playState ?? null),
      opacities: rows.map((r) => parseFloat(getComputedStyle(r).opacity)),
      phase2NoMatch,
    };
  });
  assertEq("F) bill-card rows rendered", F_state.rowCount, 2);
  assertTrue(
    "F) Phase 2 selectors DO NOT match any bill-card element",
    F_state.phase2NoMatch,
  );
  for (let i = 0; i < F_state.rowCount; i++) {
    assertEq(
      `F) bill-card row ${i}: playState === 'finished' (no Phase 2 gate applied)`,
      F_state.states[i],
      "finished",
    );
    assertInRange(
      `F) bill-card row ${i}: opacity ~= 1`,
      F_state.opacities[i],
      0.99,
      1.0001,
    );
  }

  await pageF.close();
} finally {
  await browser.close();
}

// ════════════════════════════════════════════════════════════════
// PART 3 — Companion artifacts
// ════════════════════════════════════════════════════════════════

console.log("\n── Part 3: companion artifacts ────────────────────────────");

const changelogPath = join(
  repoRoot,
  "CHANGELOG-v0.31.0-q-preview-anim-phase2.md",
);
assertTrue(
  "CHANGELOG-v0.31.0-q-preview-anim-phase2.md exists",
  existsSync(changelogPath),
);
if (existsSync(changelogPath)) {
  const changelog = readFileSync(changelogPath, "utf8");
  assertContains(
    "changelog: mentions data-reveal",
    changelog,
    "data-reveal",
  );
  assertContains(
    "changelog: mentions enumeration",
    changelog,
    "enumeration",
  );
  assertContains(
    "changelog: mentions animation-play-state",
    changelog,
    "animation-play-state",
  );
  assertContains(
    "changelog: mentions Phase 3 as out of scope",
    changelog,
    "Phase 3",
  );
  // The is-hero deviation should be called out explicitly in the
  // changelog — same shape as Phase 1's v27-hero deviation note.
  assertContains(
    "changelog: documents the .is-hero override / specificity trap deviation",
    changelog,
    "is-hero",
  );
  assertContains(
    "changelog: documents the !important deviation",
    changelog,
    "!important",
  );
}

// ════════════════════════════════════════════════════════════════
// Report
// ════════════════════════════════════════════════════════════════
console.log(`\n──────────────────────────────────────────────────────────────`);
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
process.exit(0);
