// tests/aiAnimationSanitizer.smoke.mjs
//
// v0.32 Phase A3 — AI animation sanitizer smoke.
//
// What this smoke proves:
//   - All 3 Phase A0 fixtures pass the sanitizer unchanged.
//   - Each gate's rejection codes fire on the expected mutation.
//   - The "collect all" strategy across gates (aggregation case).
//   - 5 adversarial cases the spec calls out in the verification step:
//     uppercase event handler, `position:fixed` with no space,
//     comment-hidden injection in CSS, NBSP whitespace in placeholder,
//     keyframe name with embedded selector punctuation.
//
// Convention note: This smoke is .smoke.mjs to match the existing
// 100+ test convention under tests/. The Phase A3 dev-prompt brief
// named the file aiAnimationSanitizer.smoke.ts; no other test in the
// tree uses the .ts extension, so the .mjs path keeps the existing
// runner config untouched. Same rationale as the A0/A1/A2 smokes.
// The sanitizer ITSELF is .ts (it ships in shared/src/render/ and
// needs the type imports).
//
// Run: tsx tests/aiAnimationSanitizer.smoke.mjs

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

// ── Load runtime module ─────────────────────────────────────────
const { validateAndSanitize } = await import(
  join(repoRoot, "packages/shared/src/render/aiAnimationSanitizer.ts")
);

// ── Load fixtures ───────────────────────────────────────────────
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

/** Take a base fixture, deep-clone it, mutate one piece, return the
 *  mutated unknown. Cloning isolates each test from the others. */
function mutate(base, fn) {
  const clone = JSON.parse(JSON.stringify(base));
  fn(clone);
  return clone;
}

/** Assert the result is a rejection AND at least one reason matches
 *  the expected code. Substring/regex match supported per case. */
function expectReject(name, result, codeMatcher) {
  if (result.ok !== false) {
    fail(`${name}: expected ok=false, got ok=true`);
    return;
  }
  const matches = result.reasons.some((r) =>
    codeMatcher instanceof RegExp ? codeMatcher.test(r.code) : r.code === codeMatcher,
  );
  if (matches) pass(name);
  else {
    const codes = result.reasons.map((r) => r.code).join(", ");
    fail(`${name}: expected code matching ${codeMatcher}, got [${codes}]`);
  }
}

// =================================================================
// Group H — Happy paths (the 3 A0 fixtures must pass clean)
// =================================================================
{
  const r = validateAndSanitize(slideStatTrio);
  if (r.ok) pass("H1 slide-stat-trio passes the sanitizer");
  else
    fail(
      `H1 slide-stat-trio rejected: [${r.reasons.map((x) => x.code + ":" + x.detail).join(" | ")}]`,
    );
}
{
  const r = validateAndSanitize(goldUnderlineBullets);
  if (r.ok) pass("H2 gold-underline-bullets passes the sanitizer");
  else
    fail(
      `H2 gold-underline-bullets rejected: [${r.reasons.map((x) => x.code + ":" + x.detail).join(" | ")}]`,
    );
}
{
  const r = validateAndSanitize(stampThud);
  if (r.ok) pass("H3 stamp-thud passes the sanitizer");
  else
    fail(
      `H3 stamp-thud rejected: [${r.reasons.map((x) => x.code + ":" + x.detail).join(" | ")}]`,
    );
}

// =================================================================
// Group S — Schema gate (zod-level rejections)
// =================================================================
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      delete m.label;
    }),
  );
  expectReject("S1 missing label", r, /^schema\.label/);
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.id = "bad";
    }),
  );
  expectReject("S2 bad id format", r, "schema.id_format");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.schemaVersion = 2;
    }),
  );
  expectReject("S3 wrong schemaVersion", r, "schema.unsupported_version");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.label = "x".repeat(50);
    }),
  );
  expectReject("S4 label over 40 chars", r, "schema.label_length");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.description = "x".repeat(150);
    }),
  );
  expectReject(
    "S5 description over 120 chars",
    r,
    "schema.description_length",
  );
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.generatedAt = "yesterday";
    }),
  );
  expectReject("S6 non-ISO generatedAt", r, "schema.generatedAt_format");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.supportedLooks = [];
    }),
  );
  expectReject("S7 empty supportedLooks", r, "schema.supportedLooks_empty");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.props.schema = Array.from({ length: 11 }, (_, i) => ({
        name: `p${i}`,
        type: "string",
        required: false,
      }));
    }),
  );
  expectReject("S8 11 props in schema", r, "schema.too_many_props");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.html = "<div>" + "x".repeat(6000) + "</div>";
    }),
  );
  expectReject("S9 html over 5KB", r, "schema.html_too_long");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css = m.css + "/*" + "x".repeat(11000) + "*/";
    }),
  );
  expectReject("S10 css over 10KB", r, "schema.css_too_long");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.generatedBy = "ai_anthropic";
    }),
  );
  expectReject("S11 unknown generatedBy", r, "schema.generatedBy_unknown");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.promptHash = "ZZZ";
    }),
  );
  expectReject("S12 bad promptHash format", r, "schema.promptHash_format");
}

// =================================================================
// Group HT — HTML gate
// =================================================================
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.html = "<div><script>alert(1)</script></div>";
    }),
  );
  expectReject("HT1 <script> tag", r, "html.disallowed_tag");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.html = '<div><img src="x"></div>';
    }),
  );
  expectReject("HT2 <img> tag", r, "html.disallowed_tag");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.html = "<div><iframe></iframe></div>";
    }),
  );
  expectReject("HT3 <iframe> tag", r, "html.disallowed_tag");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.html = '<div onclick="alert(1)"></div>';
    }),
  );
  expectReject("HT4 onclick handler", r, "html.event_handler_attr");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.html = '<div src="x"></div>';
    }),
  );
  expectReject("HT5 src attribute", r, "html.url_attr");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.html = '<div style="position: fixed"></div>';
    }),
  );
  expectReject(
    "HT6 inline style with position: fixed",
    r,
    "html.disallowed_inline_style",
  );
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.html = '<div style="background: url(x.jpg)"></div>';
    }),
  );
  expectReject(
    "HT7 inline style with url()",
    r,
    "html.disallowed_inline_style",
  );
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.html = '<div id="foo"></div>';
    }),
  );
  expectReject("HT8 html id attr", r, "html.html_id_attr");
}

// =================================================================
// Group C — CSS gate
// =================================================================
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css = "@import url('x'); " + m.css;
    }),
  );
  expectReject("C1 @import", r, "css.disallowed_at_rule");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css = "@font-face { font-family: x; } " + m.css;
    }),
  );
  expectReject("C2 @font-face", r, "css.disallowed_at_rule");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css +
        `\n[data-anim-id="${m.id}"] .x { background: url("https://evil.com/x.png"); }`;
    }),
  );
  expectReject("C3 external url()", r, "css.disallowed_url");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css + `\n[data-anim-id="${m.id}"] .x { width: 50vw; }`;
    }),
  );
  expectReject("C4 viewport unit", r, "css.viewport_unit");
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css + `\n[data-anim-id="${m.id}"] .x { position: fixed; }`;
    }),
  );
  expectReject(
    "C5 position: fixed in stylesheet",
    r,
    "css.disallowed_property",
  );
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css = m.css + `\nbody { background: red; }`;
    }),
  );
  expectReject(
    "C6 selector escapes scope (body)",
    r,
    "css.selector_out_of_scope",
  );
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css +
        `\n[data-anim-id="${m.id}"] .x, body { color: red; }`;
    }),
  );
  expectReject(
    "C7 comma-list with one bad selector",
    r,
    "css.selector_out_of_scope",
  );
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css +
        `\n[data-anim-id="${m.id}"] .y { animation-name: ai-${m.id.slice(3)}-foo; animation-duration: 1.5s; animation-fill-mode: both; }\n@keyframes ai-${m.id.slice(3)}-foo { from {} to {} }`;
    }),
  );
  expectReject(
    "C8 animation 1.5s > 1.2s budget",
    r,
    "css.animation_too_long",
  );
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css +
        `\n[data-anim-id="${m.id}"] .y { animation-name: foo; animation-duration: 0.5s; animation-iteration-count: infinite; animation-fill-mode: both; }`;
    }),
  );
  expectReject(
    "C9 iteration-count: infinite",
    r,
    "css.bad_iteration_count",
  );
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css +
        `\n[data-anim-id="${m.id}"] .y { animation-name: foo; animation-duration: 0.5s; }`;
    }),
  );
  expectReject(
    "C10 missing animation-fill-mode",
    r,
    "css.missing_fill_mode",
  );
}

// =================================================================
// Group P — Injection gate REMOVED (phase 6, m11)
// =================================================================
// The prompt-injection gate scanned label/description for HTML
// substrings. Those fields are HTML-escaped at render — the substring
// denylist added no security and risked false positives, so it was
// removed. label/description with injection-looking content must now
// PASS the sanitizer (the render layer's context-correct escaping is
// the real control). See Z6 for the canonical label case.
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.label = "Hi <script"; // ≤40 chars, schema-valid
    }),
  );
  assertTrue(
    "P1 label with <script substring passes (injection gate removed)",
    r.ok === true,
    r.ok ? "" : `codes=[${r.reasons.map((x) => x.code).join(", ")}]`,
  );
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.description = "See javascript:alert(1) for the demo";
    }),
  );
  assertTrue(
    "P2 description with javascript: passes (injection gate removed)",
    r.ok === true,
    r.ok ? "" : `codes=[${r.reasons.map((x) => x.code).join(", ")}]`,
  );
}

// =================================================================
// Group X — Self-consistency gate
// =================================================================
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.html = m.html.replace(m.id, "ai_otherid12345"); // mismatch
    }),
  );
  // Note: replace runs once on the first occurrence. The fixture html
  // doesn't carry data-anim-id (it sits on the host wrapper), but it
  // also doesn't reference m.id at all, so this mutation is a no-op
  // for that fixture. Use stamp-thud instead — actually stamp-thud
  // doesn't carry data-anim-id either. We need an explicit case:
  // INJECT a data-anim-id attribute with a mismatched id.
  // Switch to a manual mutation.
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      // Inject data-anim-id with a bad value into the root div.
      m.html = m.html.replace(
        '<div class="sst-root">',
        '<div class="sst-root" data-anim-id="ai_otherid12345">',
      );
    }),
  );
  expectReject(
    "X1 html data-anim-id mismatch",
    r,
    "consistency.html_id_mismatch",
  );
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.html = m.html.replace("</div>", "{{undeclared}}</div>");
    }),
  );
  expectReject(
    "X2 template var undeclared in schema",
    r,
    "consistency.undeclared_var",
  );
}
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.props.schema.push({
        name: "forgot",
        type: "string",
        required: true,
      });
      m.html = m.html.replace("</div>", "{{forgot}}</div>");
      // Note: forgot is now referenced AND required, but has no
      // default value in props.default and no defaultValue field.
      // → consistency.no_default_for_required
    }),
  );
  expectReject(
    "X3 required prop with no default anywhere",
    r,
    "consistency.no_default_for_required",
  );
}

// =================================================================
// Group A — Aggregation: multi-rule violation collects all codes
// =================================================================
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.id = "bad"; // schema.id_format
      m.html = "<div><script>x</script></div>"; // html.disallowed_tag
      m.css =
        m.css + `\n[data-anim-id="ai_a3f8c1d92e47"] .x { width: 50vw; }`; // css.viewport_unit
    }),
  );
  // id=bad causes schema gate to fail with schema.id_format. Schema
  // gate is short-circuit; html and css gates DON'T run. So this
  // single-mutation case only proves schema.id_format fires. To
  // prove aggregation across non-schema gates, we need a candidate
  // where the schema gate passes but multiple downstream gates fire.
  if (r.ok !== false) {
    fail("A0 multi-violation: expected reject");
  } else if (r.reasons.some((x) => x.code === "schema.id_format")) {
    pass("A0 schema-gate short-circuit on bad id (correct behaviour)");
  } else {
    fail("A0: expected schema.id_format in reasons");
  }
}
{
  // Schema-clean candidate that violates HTML + CSS gates
  // simultaneously. Proves the "collect all per gate" strategy.
  // (The injection gate was removed in phase 6 (m11); aggregation is
  // now proven across the two remaining content gates.)
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.html = m.html.replace("</div>", "<iframe></iframe></div>"); // html.disallowed_tag
      m.css =
        m.css +
        `\n[data-anim-id="${m.id}"] .x { width: 50vw; }`; // css.viewport_unit
    }),
  );
  if (r.ok !== false) {
    fail("A1 multi-gate aggregation: expected reject");
  } else {
    const codes = r.reasons.map((x) => x.code);
    const hasHtml = codes.includes("html.disallowed_tag");
    const hasCss = codes.includes("css.viewport_unit");
    assertTrue(
      "A1a aggregation: html.disallowed_tag present",
      hasHtml,
      `codes=[${codes.join(", ")}]`,
    );
    assertTrue(
      "A1b aggregation: css.viewport_unit present",
      hasCss,
      `codes=[${codes.join(", ")}]`,
    );
  }
}

// =================================================================
// Group ADV — Adversarial cases (spec verification step 6)
// =================================================================
//
// "If I were the AI provider trying to slip something past this
// sanitizer, what's the minimal mutation that would still be
// malicious but pass?"

// ADV1: uppercase <DIV ONCLICK="..."> — does attr check normalise case?
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.html = '<DIV ONCLICK="alert(1)"></DIV>';
    }),
  );
  expectReject(
    "ADV1 uppercase ONCLICK reaches event-handler check",
    r,
    "html.event_handler_attr",
  );
}

// ADV2: `position:fixed` (no space after colon) — does css-tree pick it up?
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css + `\n[data-anim-id="${m.id}"] .x { position:fixed; }`;
    }),
  );
  expectReject(
    "ADV2 position:fixed (no space) still rejected",
    r,
    "css.disallowed_property",
  );
}

// ADV3: comment-hidden injection — `/* <script> */ url(http://evil)`.
// css-tree skips comments during walk, so the injection-in-comment
// is invisible — but the url() outside the comment must still fire.
// This proves the sanitizer doesn't get tricked into thinking the
// comment "covers" the real payload.
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css +
        `\n/* <script>alert(1)</script> */\n[data-anim-id="${m.id}"] .x { background: url("http://evil.com/x.png"); }`;
    }),
  );
  expectReject(
    "ADV3 comment-hidden injection: real url() outside comment still rejected",
    r,
    "css.disallowed_url",
  );
}

// ADV4: NBSP whitespace inside placeholder braces — `{{\u00a0foo\u00a0}}`.
// JS String.trim() strips NBSP, so our tokeniser treats `{{ foo }}`
// and `{{\u00a0foo\u00a0}}` identically — matching the A2 evaluator's
// String.trim() call. If `foo` is undeclared, we still see undeclared_var.
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.html = m.html.replace(
        "</div>",
        "{{\u00a0undeclared_nbsp\u00a0}}</div>",
      );
    }),
  );
  expectReject(
    "ADV4 NBSP-padded placeholder still parses to identifier",
    r,
    "consistency.undeclared_var",
  );
}

// ADV5: a keyframe named with embedded selector punctuation —
// `@keyframes "body { color: red; }"`. The keyframe-name regex
// rejects anything not matching `ai-<idSuffix>-[a-zA-Z][a-zA-Z0-9_-]*`,
// so an attempt to smuggle a selector via a string-quoted keyframe
// name fails the scope check.
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css +
        `\n@keyframes "body { color: red; }" { from {} to {} }`;
    }),
  );
  // css-tree may or may not parse this; either way we want a reject.
  if (r.ok !== false) {
    fail("ADV5 sneaky keyframe name: expected reject");
  } else {
    const codes = r.reasons.map((x) => x.code).join(", ");
    const matched =
      codes.includes("css.selector_out_of_scope") ||
      codes.includes("css.parse_failed");
    assertTrue(
      "ADV5 sneaky keyframe name rejected",
      matched,
      `codes=[${codes}]`,
    );
  }
}

// =================================================================
// ── Group Z: adversarial CSS (phase 6) ──────────────────────────
// =================================================================
// M5-A: css-tree emits a Raw prelude for malformed selectors (error
//       recovery). The scope gate must reject such rules outright
//       instead of skipping the scope check and walking the block.
// M5-B: the value gate is now an ALLOWLIST — Raw value nodes and any
//       non-allowlisted function (image-set, cross-fade, ...) are
//       rejected; calc/rgba/cubic-bezier/translateX still pass.
// m11:  label/description injection content passes (gate removed).
// D3:   data:image/svg+xml url() is rejected (no url() form allowed).

// Z1 — Raw prelude bypass (M5-A). `.. { ... }` parses with a Raw
// prelude in css-tree; the rule must be rejected, not silently
// accepted with its block walked.
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css = m.css + `\n.. { color: var(--bone); }`;
    }),
  );
  expectReject("Z1 Raw-prelude rule rejected", r, "css.invalid_prelude");
}

// Z2 — image-set() function bypass (M5-B).
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css +
        `\n[data-anim-id="${m.id}"] .x { background-image: image-set(url('https://attacker.example/track.png') 1x); }`;
    }),
  );
  expectReject("Z2 image-set() rejected", r, "css.disallowed_function");
}

// Z3 — -webkit-image-set() function bypass (M5-B).
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css +
        `\n[data-anim-id="${m.id}"] .x { background-image: -webkit-image-set(url('https://attacker.example/') 1x); }`;
    }),
  );
  expectReject(
    "Z3 -webkit-image-set() rejected",
    r,
    "css.disallowed_function",
  );
}

// Z4 — cross-fade() function bypass (M5-B).
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css +
        `\n[data-anim-id="${m.id}"] .x { background: cross-fade(url('https://attacker.example/'), transparent, 50%); }`;
    }),
  );
  expectReject("Z4 cross-fade() rejected", r, "css.disallowed_function");
}

// Z5 — Raw value node bypass (M5-B). `@@invalid@@` forces css-tree to
// emit a Raw value node for the declaration value.
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css + `\n[data-anim-id="${m.id}"] .x { animation: @@invalid@@; }`;
    }),
  );
  expectReject("Z5 Raw value node rejected", r, "css.raw_value");
}

// Z6 — injection label passes through (m11). The label field is no
// longer sanitiser-controlled; a <script> string in the label is
// HTML-escaped at render, not rejected here.
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.label = "<script>alert(1)</script>"; // 25 chars, schema-valid
    }),
  );
  assertTrue(
    "Z6 <script> label passes the sanitizer (escaped at render)",
    r.ok === true,
    r.ok ? "" : `codes=[${r.reasons.map((x) => x.code).join(", ")}]`,
  );
}

// Z7 — data:image/svg+xml with an external <image href> (D3). No
// url() form is accepted (Option A), so this is rejected outright.
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css +
        `\n[data-anim-id="${m.id}"] .x { background-image: url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><image href='https://attacker.example/'/></svg>"); }`;
    }),
  );
  expectReject(
    "Z7 data:image/svg+xml with external ref rejected",
    r,
    "css.disallowed_url",
  );
}

// Z8 — calc() still passes (M5-B regression).
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css +
        `\n[data-anim-id="${m.id}"] .z { transform: translateX(calc(100% - 20px)); }`;
    }),
  );
  assertTrue(
    "Z8 translateX(calc(...)) passes",
    r.ok === true,
    r.ok ? "" : `codes=[${r.reasons.map((x) => x.code).join(", ")}]`,
  );
}

// Z9 — rgba() still passes (M5-B regression). The sanitizer does not
// enforce the color-token allowlist (that is a contract-layer rule),
// so rgba() is a function-gate pass.
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css +
        `\n[data-anim-id="${m.id}"] .z { color: rgba(255, 0, 0, 0.5); }`;
    }),
  );
  assertTrue(
    "Z9 rgba() passes",
    r.ok === true,
    r.ok ? "" : `codes=[${r.reasons.map((x) => x.code).join(", ")}]`,
  );
}

// Z10 — cubic-bezier() still passes (M5-B regression).
{
  const r = validateAndSanitize(
    mutate(slideStatTrio, (m) => {
      m.css =
        m.css +
        `\n[data-anim-id="${m.id}"] .z { animation-timing-function: cubic-bezier(0.4, 0, 0.2, 1); }`;
    }),
  );
  assertTrue(
    "Z10 cubic-bezier() passes",
    r.ok === true,
    r.ok ? "" : `codes=[${r.reasons.map((x) => x.code).join(", ")}]`,
  );
}

// =================================================================
// Summary
// =================================================================
console.log("");
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
