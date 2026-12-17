// tests/aiTemplateEvaluator.smoke.mjs
//
// v0.32 Phase A2 — Mustache-lite template evaluator smoke.
//
// What this smoke proves:
//   - Grammar happy paths: {{var}}, {{ var }}, {{#arr}}…{{.}}…{{/arr}},
//     number/boolean coercion, multi-{{.}} inside one iteration block.
//   - HTML escaping: all five entity replacements, applied inside
//     loops, and static template text NOT escaped.
//   - Prop resolution per schema: defaultValue fallback, zero-value
//     fallback, type-mismatch handling, maxLen silent clamp,
//     string[] minLen "render anyway + warn", undeclared props
//     silently ignored.
//   - The four spec'd throw paths: nested loops, unclosed loop,
//     mismatched closing tag, unclosed brace.
//   - Edge cases: empty template, no-placeholder template, {{.}}
//     outside loop, loop var that is not an array, undeclared
//     loop var, single-item loop, warn dedup per render.
//   - Real fixtures (slide-stat-trio, gold-underline-bullets,
//     stamp-thud) render their defaults cleanly with no warns, and
//     still produce structurally-valid HTML when called with empty
//     props.
//   - Perf bench: 1000 iterations of slide-stat-trio in < 5ms.
//
// Convention note: This smoke is .smoke.mjs to match the existing
// 100+ test convention under tests/. The v0.32 Phase A2 dev-prompt
// brief named the file aiTemplateEvaluator.smoke.ts; no other test
// in the tree uses the .ts extension, so the .mjs path keeps the
// existing runner config untouched. Same rationale as the Phase A0
// and Phase A1 smoke headers.
//
// Run: tsx tests/aiTemplateEvaluator.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";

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
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}
function assertThrows(name, fn, pattern) {
  let threw = false;
  let msg = "";
  try {
    fn();
  } catch (err) {
    threw = true;
    msg = String(err?.message ?? err);
  }
  if (!threw) {
    fail(`${name}: expected to throw, did not throw`);
    return;
  }
  const matches =
    pattern instanceof RegExp ? pattern.test(msg) : msg.includes(pattern);
  if (matches) pass(name);
  else fail(`${name}: threw "${msg}" — expected to match ${pattern}`);
}

// Capture console.warn output across one call. Restores the real
// console.warn even if fn throws. Returns the function's result and
// the array of captured warn strings (one per console.warn call).
function captureWith(fn) {
  const realWarn = console.warn;
  const captured = [];
  console.warn = (...args) =>
    captured.push(args.map((a) => String(a)).join(" "));
  let result;
  try {
    result = fn();
  } finally {
    console.warn = realWarn;
  }
  return { result, captured };
}

// ── Load runtime module ─────────────────────────────────────────
const { evaluateTemplate } = await import(
  join(repoRoot, "packages/shared/src/render/aiTemplateEvaluator.ts")
);

// =================================================================
// Group A — Grammar happy paths
// =================================================================
{
  const sch = [{ name: "title", type: "string", required: true }];
  const r = evaluateTemplate("{{title}}", { title: "Hi" }, sch);
  assertEq("A1 simple var interpolation", r, "Hi");
}
{
  const sch = [{ name: "title", type: "string", required: true }];
  assertEq(
    "A2a whitespace tolerance inside braces",
    evaluateTemplate("{{ title }}", { title: "Hi" }, sch),
    "Hi",
  );
  assertEq(
    "A2b extra-whitespace tolerance",
    evaluateTemplate("{{   title   }}", { title: "Hi" }, sch),
    "Hi",
  );
}
{
  const sch = [
    { name: "a", type: "string", required: true },
    { name: "b", type: "string", required: true },
  ];
  const r = evaluateTemplate("{{a}}/{{b}}", { a: "x", b: "y" }, sch);
  assertEq("A3 multiple vars", r, "x/y");
}
{
  const sch = [{ name: "n", type: "number", required: true }];
  const r = evaluateTemplate("{{n}}", { n: 42 }, sch);
  assertEq("A4 number coerces to string", r, "42");
}
{
  const sch = [{ name: "b", type: "boolean", required: true }];
  const r = evaluateTemplate("{{b}}", { b: true }, sch);
  assertEq("A5 boolean coerces to string", r, "true");
}
{
  const sch = [{ name: "xs", type: "string[]", required: true }];
  const r = evaluateTemplate(
    "{{#xs}}<i>{{.}}</i>{{/xs}}",
    { xs: ["a", "b", "c"] },
    sch,
  );
  assertEq("A6 array iteration", r, "<i>a</i><i>b</i><i>c</i>");
}
{
  const sch = [{ name: "xs", type: "string[]", required: true }];
  const { result, captured } = captureWith(() =>
    evaluateTemplate("{{#xs}}[{{.}}]{{/xs}}", { xs: [] }, sch),
  );
  assertEq("A7a empty array → empty block", result, "");
  assertEq("A7b empty array → no warn", captured.length, 0);
}
{
  const sch = [{ name: "xs", type: "string[]", required: true }];
  const r = evaluateTemplate(
    "BEGIN{{#xs}}-pre-{{.}}-mid-{{.}}-post-{{/xs}}END",
    { xs: ["A", "B"] },
    sch,
  );
  assertEq(
    "A8 iteration block with literal text + multiple {{.}} per item",
    r,
    "BEGIN-pre-A-mid-A-post--pre-B-mid-B-post-END",
  );
}

// =================================================================
// Group B — HTML escaping
// =================================================================
{
  const sch = [{ name: "s", type: "string", required: true }];
  assertEq(
    "B1 <script> escapes inside interpolation",
    evaluateTemplate("{{s}}", { s: "<script>" }, sch),
    "&lt;script&gt;",
  );
}
{
  const sch = [{ name: "s", type: "string", required: true }];
  assertEq(
    "B2 all five entity chars escape",
    evaluateTemplate("{{s}}", { s: `&<>"'` }, sch),
    `&amp;&lt;&gt;&quot;&#39;`,
  );
}
{
  const sch = [{ name: "xs", type: "string[]", required: true }];
  assertEq(
    "B3 escaping applies inside loops via {{.}}",
    evaluateTemplate("{{#xs}}<i>{{.}}</i>{{/xs}}", { xs: ["<a>", "<b>"] }, sch),
    "<i>&lt;a&gt;</i><i>&lt;b&gt;</i>",
  );
}
{
  const sch = [{ name: "s", type: "string", required: true }];
  // Static '<' and '>' in template MUST NOT be escaped — only the
  // value interpolated through {{s}} is.
  assertEq(
    "B4 static template '<','>' pass through unescaped",
    evaluateTemplate("<div>{{s}}</div>", { s: "x" }, sch),
    "<div>x</div>",
  );
}

// =================================================================
// Group C — Prop resolution + schema
// =================================================================
{
  const sch = [
    {
      name: "title",
      type: "string",
      required: true,
      defaultValue: "FromDefault",
    },
  ];
  const { result, captured } = captureWith(() =>
    evaluateTemplate("{{title}}", {}, sch),
  );
  assertEq(
    "C1a missing required prop with defaultValue → uses defaultValue",
    result,
    "FromDefault",
  );
  // Per spec: warn IS emitted even when using default ("using default").
  assertEq("C1b uses-default still emits one warn", captured.length, 1);
  assertContains("C1c warn says 'using default'", captured[0], "using default");
}
{
  const sch = [{ name: "title", type: "string", required: true }];
  const { result, captured } = captureWith(() =>
    evaluateTemplate("[{{title}}]", {}, sch),
  );
  assertEq("C2a missing without defaultValue → zero value ''", result, "[]");
  assertEq("C2b zero-value fallback emits one warn", captured.length, 1);
  assertContains("C2c warn says 'using zero'", captured[0], "using zero");
}
{
  const sch = [
    {
      name: "xs",
      type: "string[]",
      required: true,
      defaultValue: ["alpha", "beta"],
    },
  ];
  const { result, captured } = captureWith(() =>
    evaluateTemplate("{{#xs}}{{.}}|{{/xs}}", { xs: "not-an-array" }, sch),
  );
  assertEq(
    "C3a type mismatch falls back to defaultValue",
    result,
    "alpha|beta|",
  );
  assertEq("C3b type-mismatch fallback emits one warn", captured.length, 1);
  assertContains("C3c warn says 'using default'", captured[0], "using default");
}
{
  const sch = [{ name: "title", type: "string", required: true, maxLen: 5 }];
  const { result, captured } = captureWith(() =>
    evaluateTemplate("{{title}}", { title: "abcdefghij" }, sch),
  );
  assertEq("C4a string maxLen clamps to first N chars", result, "abcde");
  assertEq("C4b maxLen clamp is silent (no warn)", captured.length, 0);
}
{
  const sch = [{ name: "xs", type: "string[]", required: true, maxLen: 2 }];
  const { result, captured } = captureWith(() =>
    evaluateTemplate("{{#xs}}{{.}}|{{/xs}}", { xs: ["a", "b", "c", "d"] }, sch),
  );
  assertEq("C5a string[] maxLen clamps to first N items", result, "a|b|");
  assertEq("C5b string[] maxLen clamp is silent", captured.length, 0);
}
{
  const sch = [{ name: "xs", type: "string[]", required: true, minLen: 3 }];
  const { result, captured } = captureWith(() =>
    evaluateTemplate("{{#xs}}[{{.}}]{{/xs}}", { xs: ["only-one"] }, sch),
  );
  assertEq(
    "C6a string[] minLen violation still renders (no exception)",
    result,
    "[only-one]",
  );
  assertEq("C6b minLen violation emits one warn", captured.length, 1);
  assertContains("C6c warn says 'below minLen'", captured[0], "below minLen");
}
{
  // C6 follow-up: minLen with defaultValue that satisfies it → SWAP
  // and emit only the (no) warn (defaultValue swap is silent — only
  // the unsuccessful-swap path warns).
  const sch = [
    {
      name: "xs",
      type: "string[]",
      required: true,
      minLen: 2,
      defaultValue: ["d1", "d2", "d3"],
    },
  ];
  const { result, captured } = captureWith(() =>
    evaluateTemplate("{{#xs}}{{.}}|{{/xs}}", { xs: ["one"] }, sch),
  );
  assertEq(
    "C6d minLen swap to satisfying defaultValue replaces user value",
    result,
    "d1|d2|d3|",
  );
  // (No warn assertion: swap may legitimately be silent; spec only
  // mandates the "render anyway" warn when swap fails. This sub-test
  // documents the swap-success path's actual behaviour.)
  assertTrue(
    "C6e minLen swap-success emits at most one warn (info-only)",
    captured.length <= 1,
  );
}
{
  const sch = [{ name: "title", type: "string", required: true }];
  const { result, captured } = captureWith(() =>
    evaluateTemplate("{{title}}|{{xyz}}", { title: "T", xyz: "ignored" }, sch),
  );
  assertEq(
    "C7a undeclared key in userProps never reaches template",
    result,
    "T|",
  );
  assertEq(
    "C7b template ref to undeclared key emits one unknown-var warn",
    captured.length,
    1,
  );
  assertContains("C7c warn says 'unknown var'", captured[0], `unknown var "xyz"`);
}

// =================================================================
// Group D — Error throws
// =================================================================
{
  const sch = [
    { name: "a", type: "string[]", required: true },
    { name: "b", type: "string[]", required: true },
  ];
  assertThrows(
    "D1 nested loops throw cleanly",
    () =>
      evaluateTemplate(
        "{{#a}}{{#b}}{{.}}{{/b}}{{/a}}",
        { a: ["x"], b: ["y"] },
        sch,
      ),
    /nested loops not supported/,
  );
}
{
  const sch = [{ name: "a", type: "string[]", required: true }];
  assertThrows(
    "D2 unclosed loop throws with loop name",
    () => evaluateTemplate("{{#a}}hello", { a: ["x"] }, sch),
    /unclosed loop: a/,
  );
}
{
  assertThrows(
    "D3 mismatched closing tag throws with name",
    () => evaluateTemplate("text {{/a}} more", {}, []),
    /unexpected closing tag: a/,
  );
}
{
  const sch = [{ name: "name", type: "string", required: true }];
  assertThrows(
    "D4 unclosed brace throws with offset",
    () => evaluateTemplate("before {{name no-close-here", { name: "x" }, sch),
    /unclosed template tag at offset/,
  );
}

// =================================================================
// Group E — Edge cases
// =================================================================
{
  assertEq("E1 empty template → empty string", evaluateTemplate("", {}, []), "");
}
{
  assertEq(
    "E2 template with no placeholders returns input unchanged",
    evaluateTemplate("<div>no placeholders</div>", {}, []),
    "<div>no placeholders</div>",
  );
}
{
  const { result, captured } = captureWith(() =>
    evaluateTemplate("a-{{.}}-b", {}, []),
  );
  assertEq("E3a {{.}} outside loop → empty interpolation", result, "a--b");
  assertEq("E3b {{.}} outside loop emits one warn", captured.length, 1);
  assertContains("E3c warn says 'outside loop'", captured[0], "outside loop");
}
{
  // Schema declares xs as STRING (not array); template uses {{#xs}}.
  // Resolved value is a string ⇒ walker hits "is not an array" branch.
  // (This is the closest equivalent to the spec's "resolves to null"
  // case my resolver can produce, since the resolver never yields
  // null/undefined for a declared key.)
  const sch = [{ name: "xs", type: "string", required: true }];
  const { result, captured } = captureWith(() =>
    evaluateTemplate("a{{#xs}}item{{/xs}}b", { xs: "literal" }, sch),
  );
  assertEq("E4a declared-as-non-array loop var → empty block", result, "ab");
  assertEq("E4b declared-as-non-array → one warn", captured.length, 1);
  assertContains("E4c warn says 'is not an array'", captured[0], "is not an array");
}
{
  // Undeclared loop var (the equivalent of the spec's "resolves to
  // undefined" case — my resolver only puts schema-declared names in
  // resolvedProps, so undeclared names are `undefined` at walk time).
  const { result, captured } = captureWith(() =>
    evaluateTemplate("a{{#ys}}item{{/ys}}b", { ys: null }, []),
  );
  assertEq("E5a undeclared loop var → empty block", result, "ab");
  assertEq("E5b undeclared loop var → one warn", captured.length, 1);
  assertContains("E5c warn says 'undeclared'", captured[0], "undeclared");
}
{
  const sch = [{ name: "xs", type: "string[]", required: true }];
  const r = evaluateTemplate(
    "{{#xs}}<li>{{.}}</li>{{/xs}}",
    { xs: ["only"] },
    sch,
  );
  assertEq("E6 loop with a single item works", r, "<li>only</li>");
}
{
  // Same missing var used 3 times: dedupe → one warn, not three.
  const { captured: c1 } = captureWith(() =>
    evaluateTemplate("{{missing}}|{{missing}}|{{missing}}", {}, []),
  );
  assertEq("E7a same unknown var × 3 dedups to one warn", c1.length, 1);
  // Three DIFFERENT unknown vars → three warns (different keys).
  const { captured: c2 } = captureWith(() =>
    evaluateTemplate("{{a}}|{{b}}|{{c}}", {}, []),
  );
  assertEq("E7b three distinct unknown vars emit three warns", c2.length, 3);
}

// =================================================================
// Group F — Real fixtures
// =================================================================
const fixtureDir = join(repoRoot, "apps/web/src/lib/aiAnimationPrompt/examples");
function loadFixture(name) {
  return JSON.parse(readFileSync(join(fixtureDir, `${name}.json`), "utf8"));
}
const slideStatTrio = loadFixture("slide-stat-trio");
const goldUnderlineBullets = loadFixture("gold-underline-bullets");
const stampThud = loadFixture("stamp-thud");

{
  const { result, captured } = captureWith(() =>
    evaluateTemplate(
      slideStatTrio.html,
      slideStatTrio.props.default,
      slideStatTrio.props.schema,
    ),
  );
  assertEq(
    "F1a slide-stat-trio with defaults: zero warns",
    captured.length,
    0,
  );
  for (const [k, v] of Object.entries(slideStatTrio.props.default)) {
    assertContains(`F1b contains default '${k}' value`, result, String(v));
  }
  // None of the defaults contain &<>"' — so no escaping should have
  // fired. Belt-and-braces: confirm we didn't double-escape.
  assertNotContains("F1c no double-escaped ampersand", result, "&amp;amp;");
  assertContains("F1d retains structural <h2 element", result, "<h2");
  assertContains("F1e retains structural .sst-card class", result, "sst-card");
}
{
  const { result, captured } = captureWith(() =>
    evaluateTemplate(
      goldUnderlineBullets.html,
      goldUnderlineBullets.props.default,
      goldUnderlineBullets.props.schema,
    ),
  );
  assertEq(
    "F2a gold-underline-bullets with defaults: zero warns",
    captured.length,
    0,
  );
  assertContains(
    "F2b contains the title",
    result,
    goldUnderlineBullets.props.default.title,
  );
  for (const item of goldUnderlineBullets.props.default.items) {
    assertContains(`F2c contains item: ${item.slice(0, 32)}…`, result, item);
  }
  const liCount = (result.match(/<li/g) || []).length;
  assertEq(
    "F2d emits one <li> per item",
    liCount,
    goldUnderlineBullets.props.default.items.length,
  );
}
{
  const { result, captured } = captureWith(() =>
    evaluateTemplate(
      stampThud.html,
      stampThud.props.default,
      stampThud.props.schema,
    ),
  );
  assertEq("F3a stamp-thud with defaults: zero warns", captured.length, 0);
  assertContains(
    "F3b contains the word",
    result,
    stampThud.props.default.word,
  );
  assertContains("F3c retains .stt-word class", result, "stt-word");
}
{
  // Empty props on each fixture. None of the fixtures declare per-entry
  // defaultValue at present (their defaults live in props.default, which
  // we deliberately bypass here), so the evaluator falls back to zero
  // values + warns. The structural HTML (tags, classes) MUST still
  // render — never produce garbage.
  for (const [name, fx] of [
    ["slide-stat-trio", slideStatTrio],
    ["gold-underline-bullets", goldUnderlineBullets],
    ["stamp-thud", stampThud],
  ]) {
    const { result } = captureWith(() =>
      evaluateTemplate(fx.html, {}, fx.props.schema),
    );
    assertTrue(
      `F4 ${name} renders non-empty HTML with empty props`,
      typeof result === "string" && result.length > 0,
    );
  }
  // Spot-check: slide-stat-trio's structural class survives empty input.
  const { result } = captureWith(() =>
    evaluateTemplate(slideStatTrio.html, {}, slideStatTrio.props.schema),
  );
  assertContains(
    "F4b slide-stat-trio retains .sst-card on empty props",
    result,
    "sst-card",
  );
}

// =================================================================
// Group G — Performance bench
// =================================================================
{
  const sch = slideStatTrio.props.schema;
  const tmpl = slideStatTrio.html;
  const props = slideStatTrio.props.default;
  // Warmup so the JIT has compiled the hot path before we time it.
  // (V8 needs ~1k-2k iterations before evaluateTemplate stabilises;
  // 200 was enough to verify correctness but understated steady-state
  // throughput.) The bench is measuring evaluator performance, not
  // V8 startup latency.
  for (let i = 0; i < 3000; i++) evaluateTemplate(tmpl, props, sch);
  const t0 = performance.now();
  for (let i = 0; i < 1000; i++) evaluateTemplate(tmpl, props, sch);
  const elapsed = performance.now() - t0;
  console.log(
    `BENCH G1: 1000 × evaluateTemplate(slide-stat-trio) = ${elapsed.toFixed(2)}ms`,
  );
  assertTrue(
    "G1 1000 iterations of slide-stat-trio under 5ms budget",
    elapsed < 5,
    `actual ${elapsed.toFixed(2)}ms`,
  );
}

// =================================================================
// Summary
// =================================================================
console.log("");
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
