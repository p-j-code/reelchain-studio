// tests/bakeCaptionCssEscaping.smoke.mjs
// Smoke tests for CSS-context validators in bakeCaptionsForWorker.ts
// Groups E (assertCssColor), F (assertCssDimension), G (safePx), H (integration)

import assert from "node:assert/strict";

const { assertCssColor, assertCssDimension, safePx } = await import(
  "../apps/web/src/lib/bakeCaptionsForWorker.ts"
);

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`PASS: ${name}`);
    passed++;
  } catch (e) {
    console.error(`FAIL: ${name} — ${e.message}`);
    failed++;
  }
}

// ── Group E: assertCssColor ───────────────────────────────────────────
test("E1: #rrggbb passes unchanged", () => {
  assert.equal(assertCssColor("#d4af37", "#000"), "#d4af37");
});

test("E2: #RGB (3-digit) passes unchanged", () => {
  assert.equal(assertCssColor("#abc", "#000"), "#abc");
});

test("E3: rgb(255,0,0) passes unchanged", () => {
  assert.equal(assertCssColor("rgb(255,0,0)", "#000"), "rgb(255,0,0)");
});

test("E4: rgba(255,0,0,0.5) passes unchanged", () => {
  assert.equal(assertCssColor("rgba(255,0,0,0.5)", "#000"), "rgba(255,0,0,0.5)");
});

test("E5: valid hex with uppercase letters passes", () => {
  assert.equal(assertCssColor("#D4AF37", "#000"), "#D4AF37");
});

test("E6: brace-injection returns fallback", () => {
  const result = assertCssColor("red} body{color:red}", "#fallback");
  assert.equal(result, "#fallback");
});

test("E7: semicolon injection returns fallback", () => {
  const result = assertCssColor("red;font-size:999px", "#fallback");
  assert.equal(result, "#fallback");
});

test("E8: url injection returns fallback", () => {
  const result = assertCssColor("url(https://evil.example/x)", "#fallback");
  assert.equal(result, "#fallback");
});

test("E9: empty string returns fallback", () => {
  assert.equal(assertCssColor("", "#fallback"), "#fallback");
});

test("E10: null returns fallback", () => {
  assert.equal(assertCssColor(null, "#fallback"), "#fallback");
});

// ── Group F: assertCssDimension ───────────────────────────────────────
test("F1: 0.03em passes unchanged", () => {
  assert.equal(assertCssDimension("0.03em", "0em"), "0.03em");
});

test("F2: -0.01em passes unchanged", () => {
  assert.equal(assertCssDimension("-0.01em", "0em"), "-0.01em");
});

test("F3: bare zero passes unchanged", () => {
  assert.equal(assertCssDimension("0", "0em"), "0");
});

test("F4: 16px passes unchanged", () => {
  assert.equal(assertCssDimension("16px", "0em"), "16px");
});

test("F5: 0.5rem passes unchanged", () => {
  assert.equal(assertCssDimension("0.5rem", "0em"), "0.5rem");
});

test("F6: brace-injection returns fallback", () => {
  const result = assertCssDimension("0em} body{color:red}", "0em");
  assert.equal(result, "0em");
});

test("F7: NaN returns fallback", () => {
  assert.equal(assertCssDimension("NaN", "0em"), "0em");
});

test("F8: empty string returns fallback", () => {
  assert.equal(assertCssDimension("", "0em"), "0em");
});

test("F9: 1vw returns fallback (not in allowed units)", () => {
  assert.equal(assertCssDimension("1vw", "0em"), "0em");
});

// ── Group G: safePx ───────────────────────────────────────────────────
test("G1: integer 4 → 4px", () => {
  assert.equal(safePx(4), "4px");
});

test("G2: float 1.5 → 1.5px", () => {
  assert.equal(safePx(1.5), "1.5px");
});

test("G3: 0 → 0px", () => {
  assert.equal(safePx(0), "0px");
});

test("G4: NaN → 0px", () => {
  assert.equal(safePx(NaN), "0px");
});

test("G5: injection string coerces to NaN → 0px", () => {
  assert.equal(safePx("1} body{color:red}"), "0px");
});

test("G6: Infinity → 0px", () => {
  assert.equal(safePx(Infinity), "0px");
});

// ── Group H: integration ─────────────────────────────────────────────
// bakeCaptionsForWorker loaded successfully above; run an integration check.
const { bakeCaptionsForWorker } = await import(
  "../apps/web/src/lib/bakeCaptionsForWorker.ts"
);

test("H1: crafted emphasisColor injection does not appear in CSS output", () => {
  const injectedColor = "red}body{color:red}";
  const piece = {
    captionTrack: {
      blocks: [
        {
          sceneIndex: 1,
          treatment: "overlay",
          words: [
            { text: "hello", startSec: 0, endSec: 1, emphasis: true },
          ],
        },
      ],
    },
    storyboard: {
      scenes: [
        { durationSec: 3, composition: "single" },
      ],
    },
    captionPreset: "minimal",
    captionOverrides: {
      emphasisColor: injectedColor,
    },
  };
  const result = bakeCaptionsForWorker(piece);
  // If result is null (no usable template), the injection never happens — pass.
  if (result === null) return;
  const combined = result.css + result.scenes.map((s) => s.html).join("");
  assert.ok(
    !combined.includes("body{color:red}"),
    `Injection payload found in CSS output: ${combined.slice(0, 200)}`,
  );
});

// ── Summary ───────────────────────────────────────────────────────────
console.log(
  `\nGroup E: ${passed <= 10 ? passed : "?"}; Group F: see above; Group G: see above; Group H: see above`,
);
console.log(`TOTAL: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
