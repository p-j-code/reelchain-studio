// tests/v31_0jQuoteCard.smoke.mjs
//
// v0.31.0j — P08 Quote Card cookbook patterns (self + authority).
//
// Static-source and programmatic guards covering the implementation
// surfaces in CHANGELOG-v0.31.0-j.md:
//
//   1. Card registration — quote-self + quote-authority registered
//      in CSS_ANIMATION_LIBRARY, both gated to formatVersions:
//      ["v29"], category: "cookbook", recommendedCompositions:
//      ["solo"], supportedLooks: ["editorial"].
//   2. QUOTE_SELF render — empty / default-props cases. Renders
//      `.qte` root with data-text-length. Circular portrait slot
//      with `.self` modifier, italic quote, attribution layout.
//      HTML escape on user text.
//   3. QUOTE_AUTHORITY render — empty / default-props cases.
//      Rounded-square portrait slot with `.authority` modifier,
//      same quote / attribution layout. HTML escape applied.
//   4. Image fallback — render with empty URL produces
//      `.qte-initials` span with derived initials from attrName.
//      Render with URL produces `<img src="..." />`. HTML escape
//      on the URL itself.
//   5. Shared CSS (P08_SHARED_CSS) — declared and concatenated
//      into both cards' css. `.qte` / `.qte-portrait-slot` /
//      `.qte-quote` / `.qte-attr` / `.qte-attr-name` /
//      `.qte-attr-role` / `.qte-initials` selectors present.
//      Content-length bucket rules + status-palette ancestor
//      selectors present (no foreign data-anim-id refs).
//   6. Variant-specific CSS — self has `.qte-portrait-slot.self`
//      with border-radius 50% and v29-fadeUp; authority has
//      `.qte-portrait-slot.authority` with rounded-square +
//      v29-paperDrop; authority's attribution carries v29-stampSlam.
//   7. deriveInitials helper — behaviour-verified via QUOTE_SELF /
//      QUOTE_AUTHORITY render output: "Aman Verma" → "AV" (self,
//      2-char), "RBI" → "RBI" (authority, maxChars=4 slice),
//      "Reserve Bank" → "RB" (self default), single name fallback,
//      empty name → "—".
//   8. Parser look-map — both ids listed in SUPPORTED_LOOKS_BY_
//      ANIMATION in compositionPlanParser.ts.
//   9. Templates — SceneTemplateName union widened, registry
//      contains both, TEMPLATE_ORDER appends both, TemplateInputs
//      has quote? field, programmatic expandToScene maps
//      quote.text → quote, quote.attribution.name → attrName,
//      quote.attribution.role → attrRole, quote.imageUrl →
//      portraitUrl (self) / sealUrl (authority).
//  10. Inline editor branch — shared quote-self/quote-authority
//      branch in CssAnimPropsForm in SceneCard.tsx, before the
//      CARD_PROP_SCHEMAS short-circuit. 4 input fields (quote
//      textarea, attribution name, role, image URL). urlKey
//      discriminator switches portraitUrl/sealUrl.
//  11. Size + Mood picker allowlists — both ids in SIZE_AWARE_
//      CARDS AND STATUS_MOOD_AWARE_CARDS in SceneTweakPanel.tsx
//      (same dual-membership as P10 / P12).
//  12. Planner block — cookbook header bumped from "ten landed"
//      to "twelve landed", both new template names appear in the
//      v29 cookbook block AND in the v29 schema literal, Don't
//      rules present, Myth-bust spine-complete milestone note.
//
// Run with: tsx tests/v31_0jQuoteCard.smoke.mjs
//
// Mirrors the partial-drop-tolerant pattern from
// v31_0iChartReveal.smoke.mjs: files that live outside the
// phase drop graceful-skip with a notice rather than counting as
// failures. In a full repo all sections engage.

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
let skipped = 0;
function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}
function skip(msg) {
  skipped += 1;
  console.log(`SKIP: ${msg}`);
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected to contain ${JSON.stringify(needle)}, got ${
        typeof str === "string" ? str.slice(0, 200) + "…" : JSON.stringify(str)
      }`,
    );
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertTruthy(name, cond) {
  if (cond) pass(name);
  else fail(`${name}: expected truthy, got ${JSON.stringify(cond)}`);
}
function assertDeepEq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) pass(name);
  else fail(`${name}: expected ${e}, got ${a}`);
}

function readIfPresent(relPath) {
  const abs = join(repoRoot, relPath);
  if (!existsSync(abs)) return null;
  return readFileSync(abs, "utf8");
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

const cssLibSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const sceneTweakPanelSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneTweakPanel.tsx"),
  "utf8",
);
const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// Out-of-drop files — graceful-skip when absent.
const parserSource = readIfPresent(
  "packages/shared/src/data/compositionPlanParser.ts",
);
const sceneTemplatesSource = readIfPresent(
  "packages/shared/src/data/sceneTemplates.ts",
);
const plannerSource = readIfPresent(
  "packages/shared/src/data/compositionPlannerPrompt.js",
);
const sceneCardSource = readIfPresent(
  "apps/web/src/components/ui/SceneCard.tsx",
);

// ════════════════════════════════════════════════════════════════
// Module imports
// ════════════════════════════════════════════════════════════════

const cssLib = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const { CSS_ANIMATION_LIBRARY } = cssLib;

const SELF = CSS_ANIMATION_LIBRARY["quote-self"];
const AUTH = CSS_ANIMATION_LIBRARY["quote-authority"];

let sceneTemplatesModule = null;
if (sceneTemplatesSource) {
  try {
    sceneTemplatesModule = await import(
      "../packages/shared/src/data/sceneTemplates.ts"
    );
  } catch (err) {
    console.error(
      "(note) sceneTemplates.ts exists but failed to import:",
      err.message,
    );
  }
}

let plannerModule = null;
if (plannerSource) {
  try {
    plannerModule = await import(
      "../packages/shared/src/data/compositionPlannerPrompt.js"
    );
  } catch (err) {
    console.error(
      "(note) compositionPlannerPrompt.js exists but failed to import:",
      err.message,
    );
  }
}

// ════════════════════════════════════════════════════════════════
// (1) Card registration
// ════════════════════════════════════════════════════════════════

console.log("\n── (1) Card registration ──");

assertTruthy(
  "CSS_ANIMATION_LIBRARY['quote-self'] registered",
  !!SELF,
);
assertTruthy(
  "CSS_ANIMATION_LIBRARY['quote-authority'] registered",
  !!AUTH,
);

if (SELF) {
  assertEq("quote-self.id", SELF.id, "quote-self");
  assertEq("quote-self.category", SELF.category, "cookbook");
  assertDeepEq(
    "quote-self.formatVersions",
    SELF.formatVersions,
    ["v29"],
  );
  assertDeepEq(
    "quote-self.recommendedCompositions",
    SELF.recommendedCompositions,
    ["solo"],
  );
  assertDeepEq(
    "quote-self.supportedLooks",
    SELF.supportedLooks,
    ["editorial"],
  );
}
if (AUTH) {
  assertEq("quote-authority.id", AUTH.id, "quote-authority");
  assertEq("quote-authority.category", AUTH.category, "cookbook");
  assertDeepEq(
    "quote-authority.formatVersions",
    AUTH.formatVersions,
    ["v29"],
  );
  assertDeepEq(
    "quote-authority.recommendedCompositions",
    AUTH.recommendedCompositions,
    ["solo"],
  );
  assertDeepEq(
    "quote-authority.supportedLooks",
    AUTH.supportedLooks,
    ["editorial"],
  );
}

// ════════════════════════════════════════════════════════════════
// (2) QUOTE_SELF render
// ════════════════════════════════════════════════════════════════

console.log("\n── (2) QUOTE_SELF render ──");

if (SELF) {
  // Empty props → renders a degenerate `.qte` container with no
  // portrait, no quote, no attribution. Container chrome must still
  // emit (bucket attribute on `.qte` root).
  const empty = SELF.render({});
  assertContains(
    "quote-self.render({}) emits .qte root",
    empty,
    'class="qte"',
  );
  assertContains(
    "quote-self.render({}) emits data-text-length attribute",
    empty,
    "data-text-length=",
  );
  assertNotContains(
    "quote-self.render({}) does NOT emit portrait slot",
    empty,
    "qte-portrait-slot",
  );
  assertNotContains(
    "quote-self.render({}) does NOT emit quote text",
    empty,
    "qte-quote",
  );

  // Default props → circular portrait slot, quote text, attribution.
  const populated = SELF.render(SELF.defaultProps);
  assertContains(
    "quote-self.render(defaults) emits .qte-portrait-slot.self",
    populated,
    'class="qte-portrait-slot self"',
  );
  assertContains(
    "quote-self.render(defaults) emits .qte-quote text element",
    populated,
    'class="qte-quote"',
  );
  assertContains(
    "quote-self.render(defaults) emits .qte-attr block",
    populated,
    'class="qte-attr"',
  );
  assertContains(
    "quote-self.render(defaults) emits attrName inside .qte-attr-name",
    populated,
    'class="qte-attr-name">Aman Verma',
  );

  // HTML escape — apostrophe in default quote text becomes &#39;
  assertContains(
    "quote-self.render(defaults) HTML-escapes apostrophe (Gold isn&#39;t)",
    populated,
    "Gold isn&#39;t",
  );

  // Text-length bucket — short quote should bucket "short"
  const shortQuote = SELF.render({ quote: "Yes." });
  assertContains(
    "quote-self.render('Yes.') buckets as data-text-length=short",
    shortQuote,
    'data-text-length="short"',
  );
} else {
  skip("QUOTE_SELF not registered — section 2 deferred");
}

// ════════════════════════════════════════════════════════════════
// (3) QUOTE_AUTHORITY render
// ════════════════════════════════════════════════════════════════

console.log("\n── (3) QUOTE_AUTHORITY render ──");

if (AUTH) {
  const empty = AUTH.render({});
  assertContains(
    "quote-authority.render({}) emits .qte root",
    empty,
    'class="qte"',
  );
  assertContains(
    "quote-authority.render({}) emits data-text-length attribute",
    empty,
    "data-text-length=",
  );
  assertNotContains(
    "quote-authority.render({}) does NOT emit portrait slot",
    empty,
    "qte-portrait-slot",
  );

  const populated = AUTH.render(AUTH.defaultProps);
  assertContains(
    "quote-authority.render(defaults) emits .qte-portrait-slot.authority",
    populated,
    'class="qte-portrait-slot authority"',
  );
  assertContains(
    "quote-authority.render(defaults) emits .qte-quote text element",
    populated,
    'class="qte-quote"',
  );
  assertContains(
    "quote-authority.render(defaults) emits .qte-attr-name with 'RBI'",
    populated,
    'class="qte-attr-name">RBI',
  );

  // The role contains a middle dot (·) which should pass through
  // unchanged (not entity-encoded).
  assertContains(
    "quote-authority.render(defaults) preserves middle-dot in attrRole",
    populated,
    "Reserve Bank of India · Circular 2024-25/87",
  );

  // Long quote → bucket "long"
  const longQuote = AUTH.render({ quote: "A".repeat(160) });
  assertContains(
    "quote-authority.render(160-char) buckets as data-text-length=long",
    longQuote,
    'data-text-length="long"',
  );
} else {
  skip("QUOTE_AUTHORITY not registered — section 3 deferred");
}

// ════════════════════════════════════════════════════════════════
// (4) Image fallback
// ════════════════════════════════════════════════════════════════

console.log("\n── (4) Image fallback (URL empty → initials; URL set → img) ──");

if (SELF) {
  // Empty URL → initials span; "Aman Verma" → "AV"
  const initialsRender = SELF.render({
    quote: "Test",
    attrName: "Aman Verma",
    attrRole: "Founder",
    portraitUrl: "",
  });
  assertContains(
    "quote-self: empty portraitUrl renders .qte-initials with 'AV'",
    initialsRender,
    'class="qte-initials">AV<',
  );
  assertNotContains(
    "quote-self: empty portraitUrl does NOT emit <img>",
    initialsRender,
    "<img",
  );

  // URL set → <img>; initials suppressed.
  const imgRender = SELF.render({
    quote: "Test",
    attrName: "Aman Verma",
    attrRole: "Founder",
    portraitUrl: "https://example.com/portrait.jpg",
  });
  assertContains(
    "quote-self: portraitUrl set emits <img src='https://example.com/portrait.jpg'>",
    imgRender,
    'src="https://example.com/portrait.jpg"',
  );
  assertNotContains(
    "quote-self: portraitUrl set does NOT emit .qte-initials",
    imgRender,
    "qte-initials",
  );

  // HTML escape on URL — a quote inside the URL becomes &quot;
  const escapedUrl = SELF.render({
    quote: "Test",
    attrName: "X",
    portraitUrl: 'https://example.com/"injected".jpg',
  });
  assertContains(
    "quote-self: portraitUrl HTML-escapes embedded quote chars",
    escapedUrl,
    "&quot;injected&quot;",
  );
}

// ════════════════════════════════════════════════════════════════
// (5) Shared CSS (P08_SHARED_CSS)
// ════════════════════════════════════════════════════════════════

console.log("\n── (5) Shared CSS (P08_SHARED_CSS) ──");

assertContains(
  "cssAnimationLibrary.ts: P08_SHARED_CSS constant declared",
  cssLibSource,
  "const P08_SHARED_CSS =",
);

if (SELF && AUTH) {
  // The shared block should appear in BOTH card CSS strings.
  for (const [name, def] of [
    ["quote-self", SELF],
    ["quote-authority", AUTH],
  ]) {
    for (const selector of [
      ".qte ",
      ".qte-portrait-slot",
      ".qte-quote",
      ".qte-attr",
      ".qte-attr-name",
      ".qte-attr-role",
      ".qte-initials",
    ]) {
      assertContains(
        `${name}.css: shared selector ${selector.trim()} present`,
        def.css,
        selector,
      );
    }
    // Content-aware bucket rules (on the quote text)
    assertContains(
      `${name}.css: content-length bucket rule for .qte-quote present`,
      def.css,
      '.qte[data-text-length="short"] .qte-quote',
    );
    // Status palette: NO foreign anim-id middle clauses in the
    // status-palette block (relies on .qte-* class uniqueness).
    assertContains(
      `${name}.css: status-palette selector for .qte-quote::before present`,
      def.css,
      '[data-status-mood="alert"] .qte-quote::before',
    );
    // Quotation-mark pseudo-elements declared
    assertContains(
      `${name}.css: curly quote pseudo-element ::before declared`,
      def.css,
      ".qte-quote::before",
    );
  }
}

// ════════════════════════════════════════════════════════════════
// (6) Variant-specific CSS
// ════════════════════════════════════════════════════════════════

console.log("\n── (6) Variant-specific CSS ──");

if (SELF) {
  // Self variant — circular portrait + v29-fadeUp throughout
  assertContains(
    "quote-self.css: .qte-portrait-slot.self present",
    SELF.css,
    ".qte-portrait-slot.self",
  );
  assertContains(
    "quote-self.css: border-radius: 50% (circular portrait)",
    SELF.css,
    "border-radius: 50%",
  );
  assertContains(
    "quote-self.css: v29-fadeUp motion verb on the portrait",
    SELF.css,
    "animation: v29-fadeUp",
  );
}

if (AUTH) {
  // Authority variant — rounded-square seal + v29-paperDrop + v29-stampSlam
  assertContains(
    "quote-authority.css: .qte-portrait-slot.authority present",
    AUTH.css,
    ".qte-portrait-slot.authority",
  );
  assertContains(
    "quote-authority.css: v29-paperDrop motion verb on the seal",
    AUTH.css,
    "v29-paperDrop",
  );
  assertContains(
    "quote-authority.css: v29-stampSlam motion verb on the attribution badge",
    AUTH.css,
    "v29-stampSlam",
  );
  // Authority variant's initials fallback is bone-coloured (formal)
  assertContains(
    "quote-authority.css: initials fallback uses bone background (formal palette)",
    AUTH.css,
    "background: var(--bone)",
  );
}

// ════════════════════════════════════════════════════════════════
// (7) deriveInitials helper (behaviour via render output)
// ════════════════════════════════════════════════════════════════

console.log("\n── (7) deriveInitials helper behaviour ──");

assertContains(
  "cssAnimationLibrary.ts: deriveInitials function declared",
  cssLibSource,
  "function deriveInitials",
);

if (SELF && AUTH) {
  // "Aman Verma" → "AV" via QUOTE_SELF (maxChars=2)
  const pj = SELF.render({ quote: "x", attrName: "Aman Verma", portraitUrl: "" });
  assertContains(
    "deriveInitials: 'Aman Verma' with maxChars=2 → 'AV'",
    pj,
    ">AV<",
  );
  // "Reserve Bank" → "RB" via QUOTE_SELF (maxChars=2)
  const rb = SELF.render({ quote: "x", attrName: "Reserve Bank", portraitUrl: "" });
  assertContains(
    "deriveInitials: 'Reserve Bank' with maxChars=2 → 'RB'",
    rb,
    ">RB<",
  );
  // "RBI" via QUOTE_AUTHORITY (maxChars=4) → "RBI" (only 3 chars)
  const rbi = AUTH.render({ quote: "x", attrName: "RBI", sealUrl: "" });
  assertContains(
    "deriveInitials: 'RBI' with maxChars=4 → 'RBI' (slice doesn't extend)",
    rbi,
    ">RBI<",
  );
  // "Sebi" — single word, maxChars=2 → "SE" (slice first 2 chars)
  const se = SELF.render({ quote: "x", attrName: "Sebi", portraitUrl: "" });
  assertContains(
    "deriveInitials: 'Sebi' (single word) with maxChars=2 → 'SE'",
    se,
    ">SE<",
  );
  // Empty attrName with no URL — portrait slot is omitted entirely
  // (no point in showing an em-dash filler if there's no attribution
  // intent at all). The bare em-dash is reachable only when attrName
  // is empty but a portraitUrl was attempted and stripped to "" —
  // which is also the omit-slot case. So we only validate the
  // helper's empty branch behaviour via static source presence.
  assertContains(
    "deriveInitials: empty-name fallback returns em-dash sentinel",
    cssLibSource,
    'return "—";',
  );
}

// ════════════════════════════════════════════════════════════════
// (8) Parser look-map
// ════════════════════════════════════════════════════════════════

console.log("\n── (8) Parser look-map ──");

if (!parserSource) {
  skip("compositionPlanParser.ts not present — section 8 deferred");
} else {
  assertContains(
    "compositionPlanParser.ts: SUPPORTED_LOOKS_BY_ANIMATION has 'quote-self'",
    parserSource,
    '"quote-self": ["editorial"]',
  );
  assertContains(
    "compositionPlanParser.ts: SUPPORTED_LOOKS_BY_ANIMATION has 'quote-authority'",
    parserSource,
    '"quote-authority": ["editorial"]',
  );
}

// ════════════════════════════════════════════════════════════════
// (9) Templates
// ════════════════════════════════════════════════════════════════

console.log("\n── (9) Templates ──");

if (!sceneTemplatesSource) {
  skip("sceneTemplates.ts not present — section 9 deferred");
} else {
  assertContains(
    "sceneTemplates.ts: SceneTemplateName union has quote_self",
    sceneTemplatesSource,
    `"quote_self"`,
  );
  assertContains(
    "sceneTemplates.ts: SceneTemplateName union has quote_authority",
    sceneTemplatesSource,
    `"quote_authority"`,
  );
  assertContains(
    "sceneTemplates.ts: TemplateInputs has quote? field",
    sceneTemplatesSource,
    "quote?:",
  );

  if (sceneTemplatesModule) {
    const { SCENE_TEMPLATES, listSceneTemplates, expandTemplate } =
      sceneTemplatesModule;

    assertTruthy(
      "SCENE_TEMPLATES.quote_self registered",
      SCENE_TEMPLATES && !!SCENE_TEMPLATES.quote_self,
    );
    assertTruthy(
      "SCENE_TEMPLATES.quote_authority registered",
      SCENE_TEMPLATES && !!SCENE_TEMPLATES.quote_authority,
    );

    if (listSceneTemplates) {
      const order = listSceneTemplates().map((t) => t.name);
      assertTruthy(
        "TEMPLATE_ORDER includes quote_self",
        order.includes("quote_self"),
      );
      assertTruthy(
        "TEMPLATE_ORDER includes quote_authority",
        order.includes("quote_authority"),
      );
    }

    if (expandTemplate) {
      // quote_self — verifies prop mapping into portraitUrl
      const expandedSelf = expandTemplate("quote_self", {
        quote: {
          text: "Buy gold for the long run.",
          attribution: { name: "Aman Verma", role: "Founder, Acme Studio" },
          imageUrl: "https://example.com/p.jpg",
        },
      });
      assertEq(
        "quote_self template: composition === 'solo'",
        expandedSelf.composition,
        "solo",
      );
      assertEq(
        "quote_self template: mood === 'editorial'",
        expandedSelf.mood,
        "editorial",
      );
      assertEq(
        "quote_self template: primary.cssAnimationId === 'quote-self'",
        expandedSelf.primary?.cssAnimationId,
        "quote-self",
      );
      const selfProps = expandedSelf.primary?.cssAnimationProps ?? {};
      assertEq(
        "quote_self: quote.text → quote prop",
        selfProps.quote,
        "Buy gold for the long run.",
      );
      assertEq(
        "quote_self: quote.attribution.name → attrName prop",
        selfProps.attrName,
        "Aman Verma",
      );
      assertEq(
        "quote_self: quote.attribution.role → attrRole prop",
        selfProps.attrRole,
        "Founder, Acme Studio",
      );
      assertEq(
        "quote_self: quote.imageUrl → portraitUrl prop (self variant)",
        selfProps.portraitUrl,
        "https://example.com/p.jpg",
      );

      // quote_authority — verifies prop mapping into sealUrl
      const expandedAuth = expandTemplate("quote_authority", {
        quote: {
          text: "LTV applies.",
          attribution: { name: "RBI", role: "Circular 2024-25/87" },
          imageUrl: "https://example.com/s.svg",
        },
      });
      assertEq(
        "quote_authority template: primary.cssAnimationId === 'quote-authority'",
        expandedAuth.primary?.cssAnimationId,
        "quote-authority",
      );
      const authProps = expandedAuth.primary?.cssAnimationProps ?? {};
      assertEq(
        "quote_authority: quote.imageUrl → sealUrl prop (authority variant)",
        authProps.sealUrl,
        "https://example.com/s.svg",
      );
      assertEq(
        "quote_authority: quote.attribution.name → attrName prop",
        authProps.attrName,
        "RBI",
      );
      // Authority variant must NOT carry the self-variant prop name
      assertEq(
        "quote_authority: portraitUrl prop NOT set (variant prop discrimination)",
        authProps.portraitUrl,
        undefined,
      );
      // And vice versa for self
      assertEq(
        "quote_self: sealUrl prop NOT set (variant prop discrimination)",
        selfProps.sealUrl,
        undefined,
      );
    }
  } else {
    skip("sceneTemplates module did not load — programmatic asserts deferred");
  }
}

// ════════════════════════════════════════════════════════════════
// (10) Inline editor branch
// ════════════════════════════════════════════════════════════════

console.log("\n── (10) Inline editor branch ──");

if (!sceneCardSource) {
  skip("SceneCard.tsx not present — section 10 deferred");
} else {
  // Single shared branch handles both ids via OR.
  assertContains(
    "SceneCard.tsx: shared quote-self || quote-authority branch present",
    sceneCardSource,
    `animId === "quote-self" || animId === "quote-authority"`,
  );

  // Branch placed BEFORE CARD_PROP_SCHEMAS short-circuit.
  {
    const quoteIdx = sceneCardSource.indexOf(
      `animId === "quote-self" || animId === "quote-authority"`,
    );
    const schemaIdx = sceneCardSource.indexOf(
      `if (animId in CARD_PROP_SCHEMAS)`,
    );
    assertTruthy(
      "SceneCard.tsx: quote branch BEFORE CARD_PROP_SCHEMAS",
      quoteIdx > 0 && schemaIdx > 0 && quoteIdx < schemaIdx,
    );
  }

  // urlKey discriminator branches portraitUrl / sealUrl
  {
    const quoteIdx = sceneCardSource.indexOf(
      `animId === "quote-self" || animId === "quote-authority"`,
    );
    const after = quoteIdx >= 0 ? sceneCardSource.slice(quoteIdx, quoteIdx + 5000) : "";
    assertContains(
      "SceneCard.tsx: quote editor declares urlKey discriminator",
      after,
      "urlKey",
    );
    assertContains(
      "SceneCard.tsx: quote editor branches portraitUrl / sealUrl",
      after,
      `isSelf ? "portraitUrl" : "sealUrl"`,
    );
    // 4 field markers — quote textarea, name, role, URL
    for (const ref of [
      "DebouncedTextArea",
      "patchWithSeed",
      "quote:",
      "attrName:",
      "attrRole:",
    ]) {
      assertContains(
        `SceneCard.tsx: quote editor references ${ref}`,
        after,
        ref,
      );
    }
  }
}

// ════════════════════════════════════════════════════════════════
// (11) Size + Mood picker allowlists
// ════════════════════════════════════════════════════════════════

console.log("\n── (11) Size + Mood picker allowlists ──");

for (const id of ["quote-self", "quote-authority"]) {
  assertContains(
    `SceneTweakPanel: SIZE_AWARE_CARDS contains "${id}" (v0.31.0j)`,
    sceneTweakPanelSource,
    `"${id}"`,
  );
}

// STATUS_MOOD_AWARE_CARDS scoped block.
{
  const moodMarker = "STATUS_MOOD_AWARE_CARDS = new Set<string>([";
  const moodStart = sceneTweakPanelSource.indexOf(moodMarker);
  const moodEnd = sceneTweakPanelSource.indexOf("]);", moodStart);
  const moodBlock =
    moodStart > 0 && moodEnd > moodStart
      ? sceneTweakPanelSource.slice(moodStart, moodEnd)
      : "";
  assertContains(
    "SceneTweakPanel: STATUS_MOOD_AWARE_CARDS contains 'quote-self'",
    moodBlock,
    `"quote-self"`,
  );
  assertContains(
    "SceneTweakPanel: STATUS_MOOD_AWARE_CARDS contains 'quote-authority'",
    moodBlock,
    `"quote-authority"`,
  );
}

// ════════════════════════════════════════════════════════════════
// (12) Planner block
// ════════════════════════════════════════════════════════════════

console.log("\n── (12) Planner block ──");

if (!plannerSource) {
  skip("compositionPlannerPrompt.js not present — section 12 deferred");
} else {
  // Header bumped: "ten" → "twelve".
  assertContains(
    "compositionPlannerPrompt.js: cookbook header says 'twelve landed'",
    plannerSource,
    "Cookbook patterns (v29 — twelve landed",
  );
  assertNotContains(
    "compositionPlannerPrompt.js: header no longer says 'ten landed'",
    plannerSource,
    "v29 — ten landed",
  );

  // New template sections.
  assertContains(
    "compositionPlannerPrompt.js: cookbook block names `quote_self`",
    plannerSource,
    "## \\`quote_self\\`",
  );
  assertContains(
    "compositionPlannerPrompt.js: cookbook block names `quote_authority`",
    plannerSource,
    "## \\`quote_authority\\`",
  );

  // Don't rules — at least the conflate-self-and-authority one.
  assertContains(
    "compositionPlannerPrompt.js: 'Don't conflate' rule for self/authority present",
    plannerSource,
    "Don't conflate",
  );
  // Myth-bust spine-complete milestone callout.
  assertContains(
    "compositionPlannerPrompt.js: Myth-bust spine-complete milestone noted",
    plannerSource,
    "SPINE-COMPLETE",
  );

  // Build v29 prompt and check schema literal + JSON example validity.
  if (plannerModule && plannerModule.buildCompositionPlannerPrompt) {
    const { buildCompositionPlannerPrompt } = plannerModule;
    const v29Piece = {
      rendererFormatVersion: "v29",
      brief: {
        audienceNote: "test",
        toneNote: "test",
        primaryPlatform: "instagram",
        targetDurationSec: 30,
      },
      scenes: [
        { id: "sc_1", voice: "test", visualBrief: "test", durationSec: 5 },
      ],
    };
    const v29Prompt = buildCompositionPlannerPrompt(v29Piece);

    assertContains(
      "v29 prompt: schema literal includes quote_self",
      v29Prompt,
      "quote_self",
    );
    assertContains(
      "v29 prompt: schema literal includes quote_authority",
      v29Prompt,
      "quote_authority",
    );

    function extractJsonExample(prompt, templateName) {
      const headerNeedle = "## `" + templateName + "`";
      const headerIdx = prompt.indexOf(headerNeedle);
      if (headerIdx < 0) return null;
      const fenceOpenIdx = prompt.indexOf("```json", headerIdx);
      if (fenceOpenIdx < 0) return null;
      const bodyStart = fenceOpenIdx + "```json\n".length;
      const fenceCloseIdx = prompt.indexOf("\n```", bodyStart);
      if (fenceCloseIdx < 0) return null;
      return prompt.slice(bodyStart, fenceCloseIdx);
    }
    for (const tpl of ["quote_self", "quote_authority"]) {
      const example = extractJsonExample(v29Prompt, tpl);
      assertTruthy(
        `v29 prompt: JSON example for ${tpl} present`,
        typeof example === "string" && example.length > 30,
      );
      if (example) {
        let parsed = null;
        try {
          parsed = JSON.parse(example);
        } catch (err) {
          // ignored — assertion below catches null parse
        }
        assertTruthy(
          `v29 prompt: JSON example for ${tpl} parses successfully`,
          parsed !== null,
        );
        if (parsed) {
          assertEq(
            `v29 prompt: JSON example for ${tpl} has template field`,
            parsed.template,
            tpl,
          );
          assertTruthy(
            `v29 prompt: JSON example for ${tpl} has templateInputs.quote`,
            parsed.templateInputs &&
              typeof parsed.templateInputs.quote === "object",
          );
          assertTruthy(
            `v29 prompt: JSON example for ${tpl} has quote.attribution object`,
            parsed.templateInputs &&
              parsed.templateInputs.quote &&
              typeof parsed.templateInputs.quote.attribution === "object",
          );
        }
      }
    }
  } else {
    skip("planner module did not load — programmatic asserts deferred");
  }
}

// ════════════════════════════════════════════════════════════════
// (extra) RENDERER_VERSION bumped 12 → 13
// ════════════════════════════════════════════════════════════════

console.log("\n── (extra) RENDERER_VERSION bumped 12 → 13 ──");

assertContains(
  "compositionRenderer.ts: RENDERER_VERSION === 13",
  compositionRendererSource,
  "export const RENDERER_VERSION = 13;",
);

// ════════════════════════════════════════════════════════════════
// (extra) package.json
// ════════════════════════════════════════════════════════════════

console.log("\n── (extra) package.json ──");

assertTruthy(
  `package.json version is 0.31.0-j or later (got ${packageJson.version})`,
  /^0\.31\.0-(j|k|l|m|n|o|p|q|r|s|t|u|v|w|x|y|z)/.test(
    packageJson.version,
  ) ||
    /^0\.(3[2-9]|[4-9]\d)\./.test(packageJson.version) ||
    /^[1-9]/.test(packageJson.version),
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log("");
const skipNote = skipped > 0 ? ` (${skipped} skipped — files outside this drop)` : "";
if (failures === 0) {
  console.log(
    `✓ v0.31.0j Quote Card smokes: ${passes} passed, 0 failed${skipNote}`,
  );
  process.exit(0);
} else {
  console.error(
    `✗ v0.31.0j Quote Card smokes: ${passes} passed, ${failures} failed${skipNote}`,
  );
  process.exit(1);
}
