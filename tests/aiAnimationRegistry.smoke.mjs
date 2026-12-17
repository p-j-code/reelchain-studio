// tests/aiAnimationRegistry.smoke.mjs
//
// v0.32 Phase A1 — AI CSS Animation registry / adapter / renderer
// integration smoke.
//
// What this smoke proves:
//   - Built-in ids unchanged: getCssAnimation("stamp-reveal") still
//     returns the built-in def, byte-for-byte. Phase A1 widening
//     does not perturb the existing call path.
//   - "ai_" ids resolve via the new registry: an empty registry
//     returns null; a populated registry returns the adapted def
//     and the adapter wires `render(props)` → evaluated HTML.
//   - renderPieceHtml inlines AI CSS into the stage HTML's <style>
//     block via the migrated CSS-collection step (compositionRenderer
//     line 1553, now getCssAnimation(id)?.css).
//   - Missing "ai_" ids fall back gracefully through the existing
//     resolveCssAnimationId path (caption-card-bg). No exception.
//
// Convention: matches the Phase A0 smoke and the 100+ other smokes
// under tests/ — `.smoke.mjs` filename, plain `node`-style assertions,
// `await import("...ts")` for TS modules (via the tsx runner).
// The v0.32 Phase A1 dev-prompt brief named this file
// aiAnimationRegistry.smoke.ts; no other test in the tree uses the
// .ts extension, so the .mjs path keeps the existing runner config
// untouched. Same rationale as the Phase A0 smoke (see the comment
// at the top of aiAnimationContract.smoke.mjs).
//
// Run: tsx tests/aiAnimationRegistry.smoke.mjs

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
function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? " (" + hint + ")" : ""}`);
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
  else
    fail(
      `${name}: expected to contain ${JSON.stringify(needle).slice(0, 120)}`,
    );
}

// ── Load fixtures ──────────────────────────────────────────────
const fixtureDir = join(
  repoRoot,
  "apps/web/src/lib/aiAnimationPrompt/examples",
);
function loadFixture(name) {
  return JSON.parse(readFileSync(join(fixtureDir, `${name}.json`), "utf8"));
}
const slideStatTrio = loadFixture("slide-stat-trio");
const goldUnderlineBullets = loadFixture("gold-underline-bullets");

// ── Load runtime modules (TS via tsx) ──────────────────────────
const { getCssAnimation } = await import(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts")
);
const {
  setAiAnimations,
  getAiAnimation,
  listAiAnimationIds,
  _resetAiAnimationsForTesting,
} = await import(
  join(repoRoot, "packages/shared/src/render/aiAnimationsRegistry.ts")
);
const { adaptAiToDef } = await import(
  join(repoRoot, "packages/shared/src/render/aiAnimationAdapter.ts")
);
const { renderPieceHtml } = await import(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts")
);

// Shared render ctx for the renderPieceHtml-based tests below.
// Mirrors the shape used by the existing v28_0o / v28_0t smokes.
const baseCtx = {
  assetUrls: {},
  masterVideoUrl: "./footage.mp4",
  style: { id: "brutalist", displayFontId: "anton", bodyFontId: "manrope" },
  theme: {
    id: "gold-on-ink",
    accent: "#e8b41b",
    ink: "#0a0a0a",
    bone: "#faf7f0",
  },
  displayFontId: "anton",
  bodyFontId: "manrope",
};

// ── Test 1 — Empty registry returns null for ai_ ids ───────────
_resetAiAnimationsForTesting();
assertTrue(
  "Test 1a empty registry: listAiAnimationIds() is empty",
  listAiAnimationIds().length === 0,
);
assertEq(
  "Test 1b empty registry: getCssAnimation('ai_xxxxxxxxxxxx') returns null",
  getCssAnimation("ai_xxxxxxxxxxxx"),
  null,
);
assertEq(
  "Test 1c empty registry: getAiAnimation direct also null",
  getAiAnimation("ai_xxxxxxxxxxxx"),
  null,
);

// ── Test 2 — Built-in lookups unaffected by Phase A1 ───────────
{
  const stampReveal = getCssAnimation("stamp-reveal");
  assertTrue(
    "Test 2a getCssAnimation('stamp-reveal') returns a def",
    stampReveal !== null,
  );
  assertEq(
    "Test 2b stamp-reveal def has expected id",
    stampReveal?.id,
    "stamp-reveal",
  );
  assertTrue(
    "Test 2c stamp-reveal def has a render function",
    typeof stampReveal?.render === "function",
  );
  const bigstat = getCssAnimation("bigstat-takeover");
  assertTrue(
    "Test 2d getCssAnimation('bigstat-takeover') returns a def",
    bigstat !== null,
  );
  assertEq(
    "Test 2e bigstat-takeover def has expected id",
    bigstat?.id,
    "bigstat-takeover",
  );
  assertEq(
    "Test 2f unknown built-in id returns null (unchanged behaviour)",
    getCssAnimation("definitely-not-a-real-card-id"),
    null,
  );
  // The undefined-id guard at the top of getCssAnimation must not
  // have been broken by the ai_ branch.
  assertEq(
    "Test 2g getCssAnimation(undefined) returns null",
    getCssAnimation(undefined),
    null,
  );
}

// ── Test 3 — Registry merge: adapted def round-trips ──────────
_resetAiAnimationsForTesting();
{
  const adapted = adaptAiToDef(slideStatTrio);
  setAiAnimations({ [slideStatTrio.id]: adapted });

  const resolved = getCssAnimation(slideStatTrio.id);
  assertTrue(
    "Test 3a getCssAnimation(ai id) returns non-null after setAiAnimations",
    resolved !== null,
  );
  assertEq(
    "Test 3b resolved def id matches fixture id",
    resolved?.id,
    slideStatTrio.id,
  );
  assertEq(
    "Test 3c resolved def category is 'ai-generated'",
    resolved?.category,
    "ai-generated",
  );
  assertEq(
    "Test 3d resolved def css byte-identical to fixture css",
    resolved?.css,
    slideStatTrio.css,
  );

  // The adapter must wire render() through the evaluator.
  const renderedInner = resolved?.render(slideStatTrio.props.default);
  assertTrue(
    "Test 3e adapted def render() returns a non-empty string",
    typeof renderedInner === "string" && renderedInner.length > 0,
  );
  // slide-stat-trio's html contains an <h2> and the .sst-card class.
  // Both should appear in the evaluated output.
  assertContains(
    "Test 3f rendered inner HTML contains <h2 (headline element)",
    renderedInner,
    "<h2",
  );
  assertContains(
    "Test 3g rendered inner HTML contains the .sst-card class",
    renderedInner,
    "sst-card",
  );
  // Default headline text should appear interpolated (HTML-escaped).
  assertContains(
    "Test 3h rendered inner HTML contains interpolated headline",
    renderedInner,
    "Quarter at a glance",
  );

  // listAiAnimationIds should now report the registered id.
  const ids = listAiAnimationIds();
  assertEq("Test 3i listAiAnimationIds() reports exactly one id", ids.length, 1);
  assertEq("Test 3j the listed id matches the fixture", ids[0], slideStatTrio.id);
}

// ── Test 4 — renderPieceHtml inlines AI CSS into <style> ───────
_resetAiAnimationsForTesting();
{
  setAiAnimations({ [slideStatTrio.id]: adaptAiToDef(slideStatTrio) });

  const piece = {
    id: "pc_a1_smoke",
    rendererFormatVersion: "v29",
    storyboard: {
      scenes: [
        {
          id: "s1",
          index: 1,
          composition: "solo",
          durationSec: 3.0,
          mood: "editorial",
          primary: {
            kind: "css_animation",
            cssAnimationId: slideStatTrio.id,
            cssAnimationProps: slideStatTrio.props.default,
          },
        },
      ],
    },
  };

  const html = renderPieceHtml(piece, baseCtx);

  // The data-anim-id-scoped block from slideStatTrio.css must reach
  // the inlined <style> block.
  assertContains(
    "Test 4a piece HTML contains [data-anim-id=\"<ai id>\"] CSS selector",
    html,
    `[data-anim-id="${slideStatTrio.id}"]`,
  );
  // The keyframe name (ai-<hash>-rise) from slideStatTrio.css must
  // also be present — this confirms the @keyframes block survived
  // the collection step, not just the .sst-card rules.
  const expectedKeyframe = `ai-${slideStatTrio.id.slice(3)}-rise`;
  assertContains(
    "Test 4b piece HTML contains the AI card's @keyframes block",
    html,
    `@keyframes ${expectedKeyframe}`,
  );
  // The pane itself should carry data-anim-id="<ai id>" so the CSS
  // selector above actually targets something at paint time.
  assertContains(
    "Test 4c piece HTML pane carries data-anim-id=\"<ai id>\"",
    html,
    `data-anim-id="${slideStatTrio.id}"`,
  );
  // The scene wrapper convention is `<section class="scene scene-1...`
  // — see compositionRenderer.ts. The AI pane lives inside it.
  assertContains(
    "Test 4d piece HTML emits <section class=\"scene scene-1...\">",
    html,
    `<section class="scene scene-1`,
  );
  // The evaluated inner template (headline + a stat card) should
  // appear inside the scene.
  assertContains(
    "Test 4e piece HTML contains the evaluated headline text",
    html,
    "Quarter at a glance",
  );
}

// ── Test 5 — Unknown ai_ id falls back gracefully ──────────────
_resetAiAnimationsForTesting();
{
  const piece = {
    id: "pc_a1_smoke_missing",
    rendererFormatVersion: "v29",
    storyboard: {
      scenes: [
        {
          id: "s1",
          index: 1,
          composition: "solo",
          durationSec: 3.0,
          mood: "editorial",
          primary: {
            kind: "css_animation",
            cssAnimationId: "ai_doesnotexist1",
            // No props — exercises the fallback def's defaultProps
            // path too.
            cssAnimationProps: undefined,
          },
        },
      ],
    },
  };

  let html = null;
  let threw = null;
  try {
    html = renderPieceHtml(piece, baseCtx);
  } catch (err) {
    threw = err;
  }
  assertTrue(
    "Test 5a renderPieceHtml does not throw for unregistered ai_ id",
    threw === null,
    threw ? String(threw?.message ?? threw) : "",
  );
  assertTrue("Test 5b renderPieceHtml returned a string", typeof html === "string");
  // resolveCssAnimationId's universal default is "caption-card-bg".
  // The fallback should engage cleanly.
  assertContains(
    "Test 5c piece HTML contains the documented fallback data-anim-id=\"caption-card-bg\"",
    html ?? "",
    'data-anim-id="caption-card-bg"',
  );
}

// ── Test 6 — data-anim-props serialization picks up AI defaults
//             (covers the line-588 migration: ensures AI cards
//             without explicit props on the scene get their
//             props.default value baked into the rendered HTML's
//             data-anim-props attribute, not an empty object). ──
_resetAiAnimationsForTesting();
{
  setAiAnimations({ [slideStatTrio.id]: adaptAiToDef(slideStatTrio) });

  const piece = {
    id: "pc_a1_smoke_defaults",
    rendererFormatVersion: "v29",
    storyboard: {
      scenes: [
        {
          id: "s1",
          index: 1,
          composition: "solo",
          durationSec: 3.0,
          mood: "editorial",
          primary: {
            kind: "css_animation",
            cssAnimationId: slideStatTrio.id,
            // NO cssAnimationProps — the renderer should fall
            // through to def.defaultProps. For an AI card, def
            // comes from the runtime registry via getCssAnimation,
            // not from CSS_ANIMATION_LIBRARY[…] (which would have
            // been undefined pre-Phase A1 line-588 migration and
            // serialized "{}" instead).
            cssAnimationProps: undefined,
          },
        },
      ],
    },
  };

  const html = renderPieceHtml(piece, baseCtx);

  // The fixture's default headline ("Quarter at a glance") MUST
  // appear in the HTML-escaped JSON inside data-anim-props.
  // Without the migration, this assertion would fail (data-anim-
  // props would be "{}" because CSS_ANIMATION_LIBRARY["ai_..."]
  // returned undefined and def?.defaultProps short-circuited to
  // an empty object).
  assertContains(
    "Test 6a data-anim-props contains AI card's default headline",
    html,
    "Quarter at a glance",
  );
  // Belt-and-braces: the attribute literal itself appears and is
  // NOT the empty-object sentinel "{}".
  const animPropsAttrRe =
    /data-anim-props="\{[^"]*&quot;headline&quot;[^"]*\}"/;
  assertTrue(
    "Test 6b data-anim-props is a non-empty JSON object referencing 'headline'",
    animPropsAttrRe.test(html),
  );
}

// ── Bonus: confirm the cssAnimationLibrary imports the registry
//          (guards against future refactors that accidentally drop
//          the consult). ─────────────────────────────────────────
{
  const libSrc = readFileSync(
    join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
    "utf8",
  );
  assertContains(
    "cssAnimationLibrary imports getAiAnimation from registry module",
    libSrc,
    `from "./aiAnimationsRegistry.js"`,
  );
  assertContains(
    "cssAnimationLibrary's getCssAnimation routes ai_ ids to the registry",
    libSrc,
    `id.startsWith("ai_")`,
  );
}

// ── Bonus: confirm compositionRenderer uses getCssAnimation, not
//          direct map access, in the inlined-CSS collection step. ─
{
  const rendererSrc = readFileSync(
    join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
    "utf8",
  );
  assertContains(
    "compositionRenderer collects animCss via getCssAnimation()",
    rendererSrc,
    ".map((id) => getCssAnimation(id)?.css ?? \"\")",
  );
}

// ── Summary ────────────────────────────────────────────────────
console.log("");
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
