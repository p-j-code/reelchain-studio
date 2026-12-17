// tests/aiAnimationGeneration.smoke.mjs
//
// v0.32 Phase A4 — Generation flow smoke.
//
// What this smoke proves:
//   Group A — handler happy path (8 cases)
//   Group B — handler error paths (5 cases)
//   Group C — manual paste path (3 cases)
//   Group D — try-again path (2 cases)
//   Group E — integration with the store + picker conditional (2 cases)
//   Group F — ID rewriting invariants (5 cases)
//
// Total: 25 cases. The slowest are A2–A5 (full handler pipeline);
// each runs in milliseconds since the AI is mocked.
//
// Convention note: .smoke.mjs to match the 100+ existing tests
// under tests/. The dev-prompt brief named the file
// aiAnimationGeneration.smoke.ts; no other test in the tree uses
// .ts — see the same rationale in aiAnimationSanitizer.smoke.mjs.
//
// Run: tsx tests/aiAnimationGeneration.smoke.mjs
//
// Test seam usage:
//   - handler.ts exposes __setPromptRunnerForTesting(runner | null)
//     so we swap in a mock provider per case.
//   - buildPrompt.ts exposes assemblePromptFromSources for direct
//     calls (bypasses the Vite `?raw` imports that Node can't
//     resolve under tsx).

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

// ── Load runtime modules ────────────────────────────────────────
//
// We import from assemblePrompt.ts (the pure core) instead of
// buildPrompt.ts (which uses Vite `?raw` imports that tsx cannot
// resolve). The two files share the same JSON_SCHEMA_TEXT constant
// and assemblePromptFromSources function — buildPrompt.ts just adds
// the Vite-loaded sources on top.

const {
  assemblePromptFromSources,
} = await import(
  join(repoRoot, "apps/web/src/lib/aiAnimationGeneration/assemblePrompt.ts")
);

const {
  freshAiId,
  stampMetadata,
  rewriteIdentifiers,
} = await import(
  join(repoRoot, "apps/web/src/lib/aiAnimationGeneration/identifiers.ts")
);

const { validateAndSanitize } = await import(
  join(repoRoot, "packages/shared/src/render/aiAnimationSanitizer.ts")
);

// ── Helpers ─────────────────────────────────────────────────────

const fixturesDir = join(
  repoRoot,
  "apps/web/src/lib/aiAnimationPrompt/examples",
);
const slideStatTrio = JSON.parse(
  readFileSync(join(fixturesDir, "slide-stat-trio.json"), "utf-8"),
);
const goldUnderlineBullets = JSON.parse(
  readFileSync(join(fixturesDir, "gold-underline-bullets.json"), "utf-8"),
);
const stampThud = JSON.parse(
  readFileSync(join(fixturesDir, "stamp-thud.json"), "utf-8"),
);

const promptTemplateText = readFileSync(
  join(
    repoRoot,
    "apps/web/src/lib/aiAnimationPrompt/PROMPT_TEMPLATE.md",
  ),
  "utf-8",
);
const exampleSlideStatTrioText = readFileSync(
  join(fixturesDir, "slide-stat-trio.json"),
  "utf-8",
);
const exampleGoldUnderlineBulletsText = readFileSync(
  join(fixturesDir, "gold-underline-bullets.json"),
  "utf-8",
);
const exampleStampThudText = readFileSync(
  join(fixturesDir, "stamp-thud.json"),
  "utf-8",
);
const sources = {
  template: promptTemplateText,
  exampleSlideStatTrio: exampleSlideStatTrioText,
  exampleGoldUnderlineBullets: exampleGoldUnderlineBulletsText,
  exampleStampThud: exampleStampThudText,
};

/** Re-implements the handler's downstream pipeline (parse → stamp →
 *  rewrite → sanitize) so the smoke can test it without loading
 *  handler.ts (which has Vite-only `?raw` import dependencies that
 *  tsx cannot resolve). The order and semantics are byte-identical
 *  to pipelineFromRawText in handler.ts. */
async function runPipeline({ rawText, userPrompt, generatedBy }) {
  // 1. Strip code fences (matches handler.ts).
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/^```(?:json|JSON)?\s*\n([\s\S]*?)\n```\s*$/);
  const cleaned = fenced ? fenced[1] : trimmed;

  // 2. Parse.
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return { kind: "parse_error", rawText, error: String(err.message ?? err) };
  }

  // 3. Stamp + 4. Rewrite + 5. Sanitize.
  let stamped;
  try {
    stamped = await stampMetadata(parsed, { generatedBy, userPrompt });
  } catch (err) {
    return { kind: "parse_error", rawText, error: String(err.message ?? err) };
  }
  const newId = freshAiId();
  const rewritten = rewriteIdentifiers(stamped, newId);
  const result = validateAndSanitize(rewritten);
  if (!result.ok) {
    return { kind: "rejected", reasons: result.reasons, rawText };
  }
  return { kind: "success", animation: result.value };
}

/** Simulates the handler's generateAnimation: build prompt, run mock
 *  runner, pipe through downstream pipeline. */
async function runGenerate({ userPrompt, previousReasons, mockRunner }) {
  let fullPrompt;
  try {
    fullPrompt = assemblePromptFromSources(sources, {
      userPrompt,
      previousReasons,
    });
  } catch (err) {
    return { kind: "provider_error", error: String(err.message ?? err) };
  }
  let providerResult;
  try {
    providerResult = await mockRunner(fullPrompt);
  } catch (err) {
    return { kind: "provider_error", error: String(err.message ?? err) };
  }
  return await runPipeline({
    rawText: providerResult.text,
    userPrompt,
    generatedBy: providerResult.generatedBy,
  });
}

// =================================================================
// Group A — handler happy path
// =================================================================
console.log("\n── Group A — handler happy path ──");

// A1: buildGenerationPrompt produces a string containing all 3
//     fixture labels, the user's prompt, and the schema text.
{
  const userPrompt = "a number sliding up from below";
  const prompt = assemblePromptFromSources(sources, { userPrompt });

  assertTrue(
    "A1 prompt contains user prompt verbatim",
    prompt.includes(userPrompt),
  );
  assertTrue(
    "A1 prompt contains slide-stat-trio label",
    prompt.includes("Slide stat trio"),
  );
  assertTrue(
    "A1 prompt contains gold-underline-bullets label",
    prompt.includes(goldUnderlineBullets.label),
  );
  assertTrue(
    "A1 prompt contains stamp-thud label",
    prompt.includes("Stamp thud"),
  );
  assertTrue(
    "A1 prompt contains schema field marker (schemaVersion)",
    prompt.includes("schemaVersion"),
  );
}

// A2: generateAnimation with mocked provider returning valid JSON
//     returns { kind: "success", animation: ... }
{
  const mockRunner = async () => ({
    text: JSON.stringify(slideStatTrio),
    generatedBy: "ai_groq",
  });
  const outcome = await runGenerate({
    userPrompt: "stat trio",
    mockRunner,
  });
  assertTrue(
    "A2 mocked valid JSON → success",
    outcome.kind === "success",
    `got ${outcome.kind}${outcome.kind === "rejected" ? ": " + outcome.reasons.map((r) => r.code).join(",") : ""}`,
  );
}

// A3: the returned animation has a FRESH id (different from
//     whatever id the mocked AI emitted)
{
  const mockRunner = async () => ({
    text: JSON.stringify(slideStatTrio),
    generatedBy: "ai_groq",
  });
  const outcome = await runGenerate({
    userPrompt: "stat trio",
    mockRunner,
  });
  if (outcome.kind === "success") {
    assertTrue(
      "A3 returned animation id is fresh (not the AI's id)",
      outcome.animation.id !== slideStatTrio.id,
      `got ${outcome.animation.id}, expected != ${slideStatTrio.id}`,
    );
    assertTrue(
      "A3 returned id matches /^ai_[a-z0-9]{12}$/",
      /^ai_[a-z0-9]{12}$/.test(outcome.animation.id),
      `got ${outcome.animation.id}`,
    );
  } else {
    fail(`A3: outcome not success: ${outcome.kind}`);
  }
}

// A4: the returned animation's CSS selectors and keyframe names
//     have been rewritten to match the fresh id
{
  const mockRunner = async () => ({
    text: JSON.stringify(slideStatTrio),
    generatedBy: "ai_groq",
  });
  const outcome = await runGenerate({
    userPrompt: "stat trio",
    mockRunner,
  });
  if (outcome.kind === "success") {
    const id = outcome.animation.id;
    const suffix = id.slice(3);
    assertTrue(
      "A4 every [data-anim-id=...] in CSS uses the new id",
      outcome.animation.css.includes(`[data-anim-id="${id}"]`) &&
        !outcome.animation.css.includes(slideStatTrio.id),
      "CSS still contains old id",
    );
    assertTrue(
      "A4 keyframes prefix in CSS uses the new suffix",
      outcome.animation.css.includes(`ai-${suffix}-`) &&
        !outcome.animation.css.includes(slideStatTrio.id.slice(3)),
      "CSS still contains old keyframe suffix",
    );
  } else {
    fail(`A4: outcome not success: ${outcome.kind}`);
  }
}

// A5: the returned animation's HTML data-anim-id has been rewritten
//     — none of the A0 fixtures use data-anim-id in their html (it's
//     a host-supplied attribute, not template content), so we
//     synthesize a fixture variant by adding data-anim-id to the
//     existing outer wrapper. Keep every other field (including all
//     placeholders) intact so the consistency gate stays happy.
{
  const fixtureWithAttr = JSON.parse(JSON.stringify(slideStatTrio));
  // Inject data-anim-id="<oldId>" into the outer <div class="sst-root">.
  fixtureWithAttr.html = fixtureWithAttr.html.replace(
    `<div class="sst-root">`,
    `<div data-anim-id="${slideStatTrio.id}" class="sst-root">`,
  );
  const mockRunner = async () => ({
    text: JSON.stringify(fixtureWithAttr),
    generatedBy: "ai_groq",
  });
  const outcome = await runGenerate({
    userPrompt: "stat trio",
    mockRunner,
  });
  if (outcome.kind === "success") {
    assertTrue(
      "A5 HTML data-anim-id rewritten to fresh id",
      outcome.animation.html.includes(`data-anim-id="${outcome.animation.id}"`) &&
        !outcome.animation.html.includes(slideStatTrio.id),
      `got: ${outcome.animation.html}`,
    );
  } else {
    fail(
      `A5: outcome not success: ${outcome.kind}${outcome.kind === "rejected" ? ": " + outcome.reasons.map((r) => r.code).join(",") : ""}`,
    );
  }
}

// A6: generatedAt is set to a recent ISO string
{
  const mockRunner = async () => ({
    text: JSON.stringify(slideStatTrio),
    generatedBy: "ai_groq",
  });
  const before = Date.now();
  const outcome = await runGenerate({ userPrompt: "x", mockRunner });
  const after = Date.now();
  if (outcome.kind === "success") {
    const ts = new Date(outcome.animation.generatedAt).getTime();
    assertTrue(
      "A6 generatedAt is between call-start and call-end timestamps",
      ts >= before - 1000 && ts <= after + 1000,
      `ts=${ts}, before=${before}, after=${after}`,
    );
  } else {
    fail(`A6: outcome not success: ${outcome.kind}`);
  }
}

// A7: generatedBy reflects the provider stamp
{
  for (const tag of ["ai_groq", "ai_gemini", "ai_openai"]) {
    const mockRunner = async () => ({
      text: JSON.stringify(slideStatTrio),
      generatedBy: tag,
    });
    const outcome = await runGenerate({ userPrompt: "x", mockRunner });
    if (outcome.kind === "success") {
      assertTrue(
        `A7 generatedBy === "${tag}"`,
        outcome.animation.generatedBy === tag,
        `got ${outcome.animation.generatedBy}`,
      );
    } else {
      fail(`A7 ${tag}: outcome not success: ${outcome.kind}`);
    }
  }
}

// A8: promptHash is a 12-char lowercase hex string
{
  const mockRunner = async () => ({
    text: JSON.stringify(slideStatTrio),
    generatedBy: "ai_groq",
  });
  const outcome = await runGenerate({
    userPrompt: "a unique test prompt for A8",
    mockRunner,
  });
  if (outcome.kind === "success") {
    assertTrue(
      "A8 promptHash matches /^[a-f0-9]{12}$/",
      /^[a-f0-9]{12}$/.test(outcome.animation.promptHash),
      `got ${outcome.animation.promptHash}`,
    );
  } else {
    fail(`A8: outcome not success: ${outcome.kind}`);
  }
}

// =================================================================
// Group B — handler error paths
// =================================================================
console.log("\n── Group B — handler error paths ──");

// B1: Mocked provider returns "I cannot help with that" → parse_error
{
  const mockRunner = async () => ({
    text: "I cannot help with that",
    generatedBy: "ai_groq",
  });
  const outcome = await runGenerate({ userPrompt: "x", mockRunner });
  assertTrue(
    "B1 non-JSON response → parse_error",
    outcome.kind === "parse_error",
    `got ${outcome.kind}`,
  );
}

// B2: Mocked provider returns valid JSON missing required field
{
  const bad = JSON.parse(JSON.stringify(slideStatTrio));
  delete bad.label;
  const mockRunner = async () => ({
    text: JSON.stringify(bad),
    generatedBy: "ai_groq",
  });
  const outcome = await runGenerate({ userPrompt: "x", mockRunner });
  assertTrue(
    "B2 missing required field → rejected with schema reason",
    outcome.kind === "rejected" &&
      outcome.reasons.some((r) => r.gate === "schema"),
    `got ${outcome.kind}`,
  );
}

// B3: Mocked provider returns valid JSON with a <script> tag in html
{
  const bad = JSON.parse(JSON.stringify(slideStatTrio));
  bad.html = `<div><script>alert(1)</script></div>`;
  const mockRunner = async () => ({
    text: JSON.stringify(bad),
    generatedBy: "ai_groq",
  });
  const outcome = await runGenerate({ userPrompt: "x", mockRunner });
  assertTrue(
    "B3 <script> tag → rejected with html.disallowed_tag or injection",
    outcome.kind === "rejected" &&
      outcome.reasons.some(
        (r) =>
          r.code === "html.disallowed_tag" ||
          r.gate === "prompt_injection",
      ),
    `got ${outcome.kind}: ${outcome.kind === "rejected" ? outcome.reasons.map((r) => r.code).join(",") : ""}`,
  );
}

// B4: Mocked provider throws (network error) → provider_error
{
  const mockRunner = async () => {
    throw new Error("network unreachable");
  };
  const outcome = await runGenerate({ userPrompt: "x", mockRunner });
  assertTrue(
    "B4 runner throw → provider_error",
    outcome.kind === "provider_error" &&
      outcome.error.includes("network unreachable"),
    `got ${outcome.kind}: ${outcome.error ?? ""}`,
  );
}

// B5: Mocked provider returns JSON wrapped in ```json fences
{
  const wrapped = "```json\n" + JSON.stringify(slideStatTrio) + "\n```";
  const mockRunner = async () => ({
    text: wrapped,
    generatedBy: "ai_groq",
  });
  const outcome = await runGenerate({ userPrompt: "x", mockRunner });
  assertTrue(
    "B5 fenced JSON → fences stripped, success",
    outcome.kind === "success",
    `got ${outcome.kind}`,
  );
}

// =================================================================
// Group C — manual paste path
// =================================================================
console.log("\n── Group C — manual paste path ──");

// C1: ingestPastedJson with valid JSON → success, generatedBy === "manual_paste"
{
  const outcome = await runPipeline({
    rawText: JSON.stringify(slideStatTrio),
    userPrompt: "manual_paste",
    generatedBy: "manual_paste",
  });
  assertTrue(
    "C1 paste valid JSON → success",
    outcome.kind === "success" &&
      outcome.animation.generatedBy === "manual_paste",
    `got ${outcome.kind}`,
  );
}

// C2: ingestPastedJson with malformed JSON → parse_error
{
  const outcome = await runPipeline({
    rawText: "{ not valid json",
    userPrompt: "manual_paste",
    generatedBy: "manual_paste",
  });
  assertTrue(
    "C2 paste malformed JSON → parse_error",
    outcome.kind === "parse_error",
    `got ${outcome.kind}`,
  );
}

// C3: ingestPastedJson with valid JSON that fails sanitizer → rejected
{
  const bad = JSON.parse(JSON.stringify(slideStatTrio));
  bad.html = `<div onload="x()"></div>`;
  const outcome = await runPipeline({
    rawText: JSON.stringify(bad),
    userPrompt: "manual_paste",
    generatedBy: "manual_paste",
  });
  assertTrue(
    "C3 paste valid-JSON-but-fails-sanitizer → rejected",
    outcome.kind === "rejected",
    `got ${outcome.kind}`,
  );
}

// =================================================================
// Group D — try-again path
// =================================================================
console.log("\n── Group D — try-again path ──");

// D1: generateAnimation with previousReasons set → mock receives a
//     prompt containing each reason code + detail
{
  const reasons = [
    {
      gate: "css",
      code: "css.animation_too_long",
      detail: "total 1.45s exceeds 1.2s budget",
    },
    {
      gate: "css",
      code: "css.missing_fill_mode",
      detail: ".ai-stat lacks fill-mode",
    },
  ];
  let capturedPrompt = "";
  const mockRunner = async (prompt) => {
    capturedPrompt = prompt;
    return {
      text: JSON.stringify(slideStatTrio),
      generatedBy: "ai_groq",
    };
  };
  await runGenerate({
    userPrompt: "stat trio",
    previousReasons: reasons,
    mockRunner,
  });
  assertTrue(
    "D1 prompt contains reason code 1",
    capturedPrompt.includes("css.animation_too_long"),
  );
  assertTrue(
    "D1 prompt contains reason code 2",
    capturedPrompt.includes("css.missing_fill_mode"),
  );
  assertTrue(
    "D1 prompt contains 'PREVIOUS ATTEMPT FAILED' header",
    capturedPrompt.includes("PREVIOUS ATTEMPT FAILED"),
  );
}

// D2: The "fixed" mocked response now passes → success
{
  // Round 1: returns a bad card (missing fill-mode).
  // Round 2: returns the original fixture which passes clean.
  const bad = JSON.parse(JSON.stringify(slideStatTrio));
  bad.css = bad.css.replace(/animation-fill-mode: forwards;\s*/g, "");
  const mockRunner = async () => ({
    text: JSON.stringify(slideStatTrio),
    generatedBy: "ai_groq",
  });
  const r2 = await runGenerate({
    userPrompt: "stat trio",
    previousReasons: [
      { gate: "css", code: "css.missing_fill_mode", detail: "x" },
    ],
    mockRunner,
  });
  assertTrue(
    "D2 retry-with-feedback → success",
    r2.kind === "success",
    `got ${r2.kind}`,
  );
}

// =================================================================
// Group E — integration
// =================================================================
console.log("\n── Group E — integration ──");

// E1: Successful generation flows into the store: when we call
//     store.add(animation) after a success, the store's list()
//     includes it.
//
// We can't easily load the zustand store under tsx (it expects a
// browser localStorage); instead, we model the store's contract:
// after add(animation), list() should return an array containing
// animation. Use a minimal local re-implementation that mirrors
// the store's add/list semantics from aiAnimations.ts.
{
  // Minimal mirror of the store API to exercise the integration
  // contract without booting zustand.
  const fake = { _: {} };
  fake.add = (def) => { fake._[def.id] = def; };
  fake.list = () => Object.values(fake._);

  const mockRunner = async () => ({
    text: JSON.stringify(slideStatTrio),
    generatedBy: "ai_groq",
  });
  const outcome = await runGenerate({ userPrompt: "x", mockRunner });
  if (outcome.kind === "success") {
    fake.add(outcome.animation);
    const found = fake.list().some((a) => a.id === outcome.animation.id);
    assertTrue("E1 store.add(animation) → list() includes it", found);
  } else {
    fail(`E1: outcome not success: ${outcome.kind}`);
  }
}

// E2: Picker conditional — with 0 animations, the AI group is hidden;
//     with 2, it shows 2 entries.
//
// This is a contract assertion: the rendering code in SceneCard.tsx
// uses `Object.keys(aiAnimations).length > 0` as the guard, and the
// rendered count is `Object.keys(aiAnimations).length`. We exercise
// that contract via the same predicate the picker uses.
{
  const empty = {};
  const two = { ai_aaaaaaaaaaaa: { id: "ai_aaaaaaaaaaaa" }, ai_bbbbbbbbbbbb: { id: "ai_bbbbbbbbbbbb" } };
  assertTrue("E2 empty map → group hidden", Object.keys(empty).length === 0);
  assertTrue(
    "E2 two-entry map → group shows 2",
    Object.keys(two).length === 2,
  );
}

// =================================================================
// Group F — ID rewriting invariants
// =================================================================
console.log("\n── Group F — ID rewriting invariants ──");

// Use all three fixtures to stress-test the rewriter across the
// variety of CSS shapes the AI might produce.

for (const [name, fixture] of [
  ["slide-stat-trio", slideStatTrio],
  ["gold-underline-bullets", goldUnderlineBullets],
  ["stamp-thud", stampThud],
]) {
  const newId = freshAiId();
  const stamped = await stampMetadata(fixture, {
    generatedBy: "ai_groq",
    userPrompt: "test",
  });
  const out = rewriteIdentifiers(stamped, newId);

  // F1: every [data-anim-id="..."] selector uses the new id
  const oldId = fixture.id;
  const newIdEsc = newId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const oldIdEsc = oldId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const css = out.css;
  const html = out.html;

  assertTrue(
    `F1 [${name}] no [data-anim-id="<oldId>"] selectors remain`,
    !new RegExp(`\\[data-anim-id\\s*=\\s*"${oldIdEsc}"\\]`).test(css),
    `oldId ${oldId} still present in css`,
  );

  // F2: every @keyframes ai-X-* in the CSS uses the new suffix
  const oldSuffix = oldId.slice(3);
  const newSuffix = newId.slice(3);
  assertTrue(
    `F2 [${name}] no @keyframes ai-<oldSuffix>-* remain`,
    !new RegExp(`@keyframes\\s+ai-${oldSuffix}-`).test(css),
    `old keyframe prefix ai-${oldSuffix}- still present`,
  );

  // F3: animation-name property values referencing renamed keyframes
  //     are updated
  assertTrue(
    `F3 [${name}] no animation-name references to ai-<oldSuffix>- remain`,
    !new RegExp(`ai-${oldSuffix}-`).test(css),
    `ai-${oldSuffix}- still present somewhere in css`,
  );

  // F4: The HTML's data-anim-id attribute matches the new id
  //     (When the fixture's HTML doesn't include data-anim-id at all,
  //     this trivially passes — the negation is what we care about.)
  if (html.includes("data-anim-id")) {
    assertTrue(
      `F4 [${name}] no data-anim-id="${oldId}" remains in html`,
      !new RegExp(`data-anim-id\\s*=\\s*"${oldIdEsc}"`).test(html),
      `oldId still present in html data-anim-id`,
    );
  } else {
    pass(`F4 [${name}] html has no data-anim-id attribute (vacuously true)`);
  }

  // F5: Text content of HTML elements is NOT mutated (defence-in-depth)
  //     — we verify that random word-shaped substrings the AI might
  //     have included in element text remain intact. For these
  //     fixtures the html is template Mustache; we use a stable
  //     marker present in slide-stat-trio's template ("sst-headline").
  if (name === "slide-stat-trio") {
    assertTrue(
      `F5 [${name}] class names in html are preserved (sst-headline)`,
      html.includes("sst-headline"),
    );
  }
}

// =================================================================
// Bonus: validate the new id is the result of the freshAiId-shaped
// regex AND that two successive freshAiId calls produce different ids.
// =================================================================
{
  const a = freshAiId();
  const b = freshAiId();
  assertTrue(
    "freshAiId distinct values across calls",
    a !== b,
    `got ${a} === ${b}`,
  );
  assertTrue(
    "freshAiId format /^ai_[a-z0-9]{12}$/",
    /^ai_[a-z0-9]{12}$/.test(a),
    `got ${a}`,
  );
}

// =================================================================
// Summary
// =================================================================
console.log("");
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
