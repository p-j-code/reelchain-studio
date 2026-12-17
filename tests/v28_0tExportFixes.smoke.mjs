// tests/v28_0tExportFixes.smoke.mjs
//
// v0.28.0-t — Export-pipeline + composition fixes for the v28
// reel the user shipped in their first end-to-end production run.
// Four narrow problems, four narrow fixes:
//
//   Fix 1 — rgba fallbacks before every color-mix() background.
//
//     v0.28.0o used `background: color-mix(in srgb, … 80%, transparent)`
//     on three card surfaces (stamp-reveal poster, stamp-reveal
//     dark-frame, data-reveal .card-data, pull-quote .card-pull).
//     Modern browsers (Chrome 111+ / Firefox 113+ / Safari 16.2+)
//     resolve color-mix() correctly; older parsers — including
//     some export-pipeline Chromium pinnings, jsdom in test
//     harnesses, and headless renderers — drop the entire
//     declaration as invalid. With no other background declared,
//     the element falls back to transparent and the user sees only
//     master video where the card surface should have been.
//
//     The user-reported symptoms:
//       Scene 2  (HIGH FASHION, stamp-reveal poster): preview shows
//                80% gold panel; export shows no panel.
//       Scene 3  (split_vertical, two stamp-reveals): right side has
//                gold panel in preview; both panes lose panel in
//                export.
//       Scene 13 (data-reveal solo, editorial mood): only master
//                shows in BOTH preview and export — the .card-data
//                surface is missing entirely.
//
//     v0.28.0-t adds an rgba fallback BEFORE each color-mix() line.
//     CSS spec semantics: when a parser encounters two declarations
//     for the same property in the same rule, it keeps the LAST
//     valid one. If color-mix parses, the second declaration wins
//     and v0.28.0o's 80% mix is preserved exactly. If color-mix
//     fails to parse, that line is dropped and the rgba(…, 0.8)
//     fallback remains in effect — full alpha 0.8 over master, which
//     is the closest we can get to the v0.28.0o intent without
//     color-mix support.
//
//     Hardcoded RGB values in the fallback match each token's
//     resolved srgb color:
//       gold #E8B41B  →  rgba(232, 180, 27, 0.8)
//       ink  #0A0A0A  →  rgba(10,  10,  10, 0.8)
//       bone #FAF7F0  →  rgba(250, 247, 240, 0.8)
//
//     For data-reveal and pull-quote dark-frame look (where the
//     mood-surface flips from bone to ink) we add a SECOND rgba
//     fallback override on the [data-look="dark-frame"] selector
//     so the pre-color-mix paint is ink, not the inherited bone.
//
//   Fix 2 — Stamp-reveal pane-transparent rule scoped to look variants.
//
//     v0.28.0o landed `.pane[data-anim-id="stamp-reveal"] {
//     background: transparent; }` UNCONDITIONALLY. Reasoning at the
//     time was "let master show through behind the 80% wrapper."
//     But editorial-look stamps don't paint a wrapper bg — they're
//     a transparent .anim-stamp wrapper around a bordered text
//     mark. Combined with a transparent pane, an editorial stamp
//     in a split layout where the OTHER pane is master ends up
//     letting the page-level <video id="master"> at z-index 0
//     bleed through the transparent pane.
//
//     User-reported symptom: scene 3 is split_vertical with two
//     stamp-reveals. Left pane is editorial-look (no data-look),
//     right pane is poster-look. The user said "I see bg for right
//     side in preview and no bg in left one (should have some bg
//     like black)." Left pane = master leak; right pane = gold
//     panel.
//
//     v0.28.0-t tightens the selector to only the looks that
//     paint their own wrapper bg:
//
//       .pane[data-anim-id="stamp-reveal"][data-look="poster"],
//       .pane[data-anim-id="stamp-reveal"][data-look="dark-frame"] {
//         background: transparent;
//       }
//
//     Editorial-look stamps (no data-look attribute emitted)
//     fall through to the .pane base rule's #000 background —
//     restoring the pre-v0.28.0o behaviour for that case.
//
//     Byte-identical impact: poster + dark-frame stamp-reveal
//     panes are byte-identical to v0.28.0-s. Editorial stamp-
//     reveal panes change from `background: transparent` to
//     `background: #000` (the .pane base rule). v0.28.0o's
//     "byte-identical" claim was always scoped to "pieces that
//     don't use stamp-reveal at all" — pieces using editorial
//     stamp-reveal got an unintended transparent shift in
//     v0.28.0o that v0.28.0-t reverts.
//
//   Fix 3 — anchored_overlay pane-secondary transparent in baseStyles.
//
//     The `anchored_overlay` composition lays out master video as
//     primary (inset:0) and the .ovr card as a child of secondary
//     (also inset:0, with --hand-x / --hand-y positioning the
//     card itself). The pane-secondary inherits the .pane base
//     rule's `background: #000`, which OPAQUELY covers the
//     primary master at z-index 0 inside .stage — leaving only
//     the floating .ovr card visible against pure black.
//
//     User-reported symptoms:
//       Scene 9  (anchored_sticker HOLLOW): card not visible.
//       Scene 10 (anchored_infocard WEIGHT VS LOOK): only master.
//       Scene 14 (anchored_stamp HUID): text at top, no styling.
//       Scene 15 (anchored_miniphone BIS CARE): only master.
//
//     Diagnosis: the v0.28.0a CSS established `position: absolute;
//     inset: 0; pointer-events: none` for pane-secondary in
//     anchored_overlay but NEVER overrode the .pane base rule's
//     `background: #000`. Pane-secondary at inset:0 with #000 bg
//     covers everything underneath, hiding the master video clone
//     in pane-primary. The .ovr card sits on top of this black
//     surface, so it appears to "float on black" instead of "float
//     over speaker."
//
//     v0.28.0-t adds `background: transparent` to the
//     `.scene[data-composition="anchored_overlay"] .pane-secondary`
//     rule in baseStyles.ts. Master is now visible behind the
//     floating card.
//
//     Byte-identical impact: anchored_overlay is v28-only (it
//     was introduced in v0.28.0a). v26 / v27 pieces don't use
//     this composition, so the new rule never matches their
//     scenes. Byte-identical contract holds for v26 / v27.
//
//   Fix 4 — Version bumped to 0.28.0-t.
//
//     Letter sequence: v0.28.0-{a..s} were used; v0.28.0-h was
//     "Canvas renderers for v27/v28 cards" (different content).
//     Next available letter is t.
//
// Run: tsx tests/v28_0tExportFixes.smoke.mjs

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
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected to contain ${JSON.stringify(needle).slice(0, 200)}`,
    );
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}

const libSrc = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const baseSrc = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);
const pkgSrc = readFileSync(join(repoRoot, "package.json"), "utf8");

// ── Fix 1: rgba fallbacks before color-mix expressions ──────────

// stamp-reveal poster: rgba(232, 180, 27, 0.8) appears AND is
// followed by the color-mix line for the same property.
assertContains(
  "Fix 1a — stamp-reveal poster: rgba gold fallback present",
  libSrc,
  "background: rgba(232, 180, 27, 0.8);",
);
{
  // Verify the cascade order: rgba line precedes color-mix line in
  // the same rule. Find the .anim-stamp poster opening and check
  // the next two background declarations.
  const blockStart = libSrc.indexOf(
    '[data-anim-id="stamp-reveal"][data-look="poster"] .anim-stamp {',
  );
  if (blockStart < 0) {
    fail("Fix 1a — stamp-reveal poster: .anim-stamp opening not found");
  } else {
    const block = libSrc.slice(blockStart, blockStart + 1500);
    const rgbaIdx = block.indexOf("rgba(232, 180, 27, 0.8)");
    const colorMixIdx = block.indexOf(
      "color-mix(in srgb, var(--gold, #c9a23b) 80%, transparent)",
    );
    if (rgbaIdx > 0 && colorMixIdx > 0 && rgbaIdx < colorMixIdx) {
      pass(
        "Fix 1a — stamp-reveal poster: rgba precedes color-mix in cascade",
      );
    } else {
      fail(
        `Fix 1a — stamp-reveal poster: cascade order wrong (rgba=${rgbaIdx}, color-mix=${colorMixIdx})`,
      );
    }
  }
}

// stamp-reveal dark-frame: rgba(10, 10, 10, 0.8) before color-mix.
{
  const blockStart = libSrc.indexOf(
    '[data-anim-id="stamp-reveal"][data-look="dark-frame"] .anim-stamp {',
  );
  if (blockStart < 0) {
    fail("Fix 1b — stamp-reveal dark-frame: .anim-stamp opening not found");
  } else {
    const block = libSrc.slice(blockStart, blockStart + 800);
    const rgbaIdx = block.indexOf("rgba(10, 10, 10, 0.8)");
    const colorMixIdx = block.indexOf(
      "color-mix(in srgb, var(--ink, #111) 80%, transparent)",
    );
    if (rgbaIdx > 0 && colorMixIdx > 0 && rgbaIdx < colorMixIdx) {
      pass(
        "Fix 1b — stamp-reveal dark-frame: rgba precedes color-mix in cascade",
      );
    } else {
      fail(
        `Fix 1b — stamp-reveal dark-frame: cascade order wrong (rgba=${rgbaIdx}, color-mix=${colorMixIdx})`,
      );
    }
  }
}

// data-reveal .card-data: rgba(250, 247, 240, 0.8) before color-mix.
{
  const blockStart = libSrc.indexOf('[data-anim-id="data-reveal"] .card-data {');
  if (blockStart < 0) {
    fail("Fix 1c — data-reveal: .card-data opening not found");
  } else {
    const block = libSrc.slice(blockStart, blockStart + 2500);
    const rgbaIdx = block.indexOf("rgba(250, 247, 240, 0.8)");
    const colorMixIdx = block.indexOf(
      "color-mix(in srgb, var(--mood-surface, var(--bone, #f4ede4)) 80%, transparent)",
    );
    if (rgbaIdx > 0 && colorMixIdx > 0 && rgbaIdx < colorMixIdx) {
      pass(
        "Fix 1c — data-reveal: bone rgba precedes color-mix in cascade",
      );
    } else {
      fail(
        `Fix 1c — data-reveal: cascade order wrong (rgba=${rgbaIdx}, color-mix=${colorMixIdx})`,
      );
    }
  }
}

// pull-quote .card-pull: rgba(250, 247, 240, 0.8) before color-mix.
{
  const blockStart = libSrc.indexOf('[data-anim-id="pull-quote"] .card-pull {');
  if (blockStart < 0) {
    fail("Fix 1d — pull-quote: .card-pull opening not found");
  } else {
    const block = libSrc.slice(blockStart, blockStart + 1200);
    const rgbaIdx = block.indexOf("rgba(250, 247, 240, 0.8)");
    const colorMixIdx = block.indexOf(
      "color-mix(in srgb, var(--mood-surface, var(--bone, #f4ede4)) 80%, transparent)",
    );
    if (rgbaIdx > 0 && colorMixIdx > 0 && rgbaIdx < colorMixIdx) {
      pass(
        "Fix 1d — pull-quote: bone rgba precedes color-mix in cascade",
      );
    } else {
      fail(
        `Fix 1d — pull-quote: cascade order wrong (rgba=${rgbaIdx}, color-mix=${colorMixIdx})`,
      );
    }
  }
}

// data-reveal dark-frame: rgba(10, 10, 10, 0.8) override.
{
  const blockStart = libSrc.indexOf(
    '[data-anim-id="data-reveal"][data-look="dark-frame"] .card-data {',
  );
  if (blockStart < 0) {
    fail(
      "Fix 1e — data-reveal dark-frame: override block opening not found",
    );
  } else {
    const block = libSrc.slice(blockStart, blockStart + 1200);
    const rgbaIdx = block.indexOf("rgba(10, 10, 10, 0.8)");
    const colorMixIdx = block.indexOf(
      "color-mix(in srgb, var(--mood-surface",
    );
    if (rgbaIdx > 0 && colorMixIdx > 0 && rgbaIdx < colorMixIdx) {
      pass(
        "Fix 1e — data-reveal dark-frame: ink rgba override precedes color-mix",
      );
    } else {
      fail(
        `Fix 1e — data-reveal dark-frame: cascade order wrong (rgba=${rgbaIdx}, color-mix=${colorMixIdx})`,
      );
    }
  }
}

// pull-quote dark-frame: rgba(10, 10, 10, 0.8) override.
{
  const blockStart = libSrc.indexOf(
    '[data-anim-id="pull-quote"][data-look="dark-frame"] .card-pull {',
  );
  if (blockStart < 0) {
    fail(
      "Fix 1f — pull-quote dark-frame: override block opening not found",
    );
  } else {
    const block = libSrc.slice(blockStart, blockStart + 1200);
    const rgbaIdx = block.indexOf("rgba(10, 10, 10, 0.8)");
    const colorMixIdx = block.indexOf(
      "color-mix(in srgb, var(--mood-surface",
    );
    if (rgbaIdx > 0 && colorMixIdx > 0 && rgbaIdx < colorMixIdx) {
      pass(
        "Fix 1f — pull-quote dark-frame: ink rgba override precedes color-mix",
      );
    } else {
      fail(
        `Fix 1f — pull-quote dark-frame: cascade order wrong (rgba=${rgbaIdx}, color-mix=${colorMixIdx})`,
      );
    }
  }
}

// Total rgba fallback count: should be at least 6 (poster, dark-
// frame, data-reveal default, pull-quote default, data-reveal
// dark-frame, pull-quote dark-frame). The exact count guards
// against an edit accidentally removing one.
{
  const rgbaPattern =
    /background: rgba\(\s*(?:232, 180, 27|10, 10, 10|250, 247, 240),\s*0\.8\s*\)/g;
  const matches = libSrc.match(rgbaPattern) ?? [];
  if (matches.length >= 6) {
    pass(
      `Fix 1 total — rgba fallback count >= 6 (got ${matches.length})`,
    );
  } else {
    fail(
      `Fix 1 total — rgba fallback count < 6 (got ${matches.length}); expected at least 6 (4 base + 2 dark-frame overrides)`,
    );
  }
}

// ── Fix 2: stamp-reveal pane-transparent scoped to look ─────────

// v0.28.0-v extended the selector list with :not([data-look]) so
// editorial stamps also get the transparent pane. Accept either the
// v0.28.0-t form OR the v0.28.0-v form.
{
  const v0_28_0t = '.pane[data-anim-id="stamp-reveal"][data-look="poster"],\n.pane[data-anim-id="stamp-reveal"][data-look="dark-frame"] {\n  background: transparent;\n}';
  const v0_28_0v = '.pane[data-anim-id="stamp-reveal"][data-look="poster"],\n.pane[data-anim-id="stamp-reveal"][data-look="dark-frame"],\n.pane[data-anim-id="stamp-reveal"]:not([data-look]) {\n  background: transparent;\n}';
  if (libSrc.includes(v0_28_0t) || libSrc.includes(v0_28_0v)) {
    pass("Fix 2 — stamp-reveal pane-transparent: poster + dark-frame selectors present (v0.28.0-t or v0.28.0-v form)");
  } else {
    fail("Fix 2 — stamp-reveal pane-transparent: neither v0.28.0-t nor v0.28.0-v form found");
  }
}

// And the OLD unconditional form is GONE — guards against a
// future edit reverting the scoping.
assertNotContains(
  "Fix 2 — old unconditional stamp-reveal pane-transparent rule is removed",
  libSrc,
  '\n.pane[data-anim-id="stamp-reveal"] {\n  background: transparent;\n}',
);

// ── Fix 3: anchored_overlay pane-secondary transparent ──────────

assertContains(
  "Fix 3 — anchored_overlay pane-secondary has background: transparent",
  baseSrc,
  '.scene[data-composition="anchored_overlay"] .pane-secondary {',
);
{
  const blockStart = baseSrc.indexOf(
    '.scene[data-composition="anchored_overlay"] .pane-secondary {',
  );
  if (blockStart < 0) {
    fail(
      "Fix 3 — anchored_overlay .pane-secondary block not found in baseStyles",
    );
  } else {
    // The next closing brace AFTER the opening must contain
    // `background: transparent`. Look in the next ~1500 chars for
    // a line starting with `  background:` and `}` after it.
    const block = baseSrc.slice(blockStart, blockStart + 1800);
    const closeIdx = block.indexOf("\n}");
    const ruleBody = closeIdx > 0 ? block.slice(0, closeIdx) : block;
    if (ruleBody.includes("background: transparent")) {
      pass(
        "Fix 3 — anchored_overlay .pane-secondary rule includes background: transparent",
      );
    } else {
      fail(
        "Fix 3 — anchored_overlay .pane-secondary rule MISSING background: transparent inside the rule body",
      );
    }
  }
}

// ── Fix 4: version bumped ────────────────────────────────────────

// v0.28.0-t shipped at version "0.28.0-t". v0.28.0-u (renderer-
// marker invalidation) keeps the v0.28.0-t fixes in source — only
// the version string moves forward. Accept any post-t letter so
// this smoke stays green across subsequent letter bumps.
{
  const versionMatch = pkgSrc.match(/"version":\s*"(0\.28\.0-[a-z]|0\.28\.\d+|0\.29\.0-[a-z]|0\.29\.\d+|0\.[3-9]\d?\.\d+(?:-[a-z]+)?)"/);
  const verStr = versionMatch?.[1] ?? "";
  const letterPart = verStr.match(/^0\.28\.0-([a-z])$/)?.[1];
  const minorPart = verStr.match(/^0\.28\.(\d+)$/)?.[1];
  const newerPhase = /^0\.(29|[3-9]\d?)\./.test(verStr);
  // v0.28.1 (minor bump) accepted as "newer than any letter"; v0.28.0-X
  // accepted if X >= required letter; v0.29+ accepted as "newer phase"
  // (the bump from 0.28.x to 0.29.x is unconditionally past any letter).
  if (newerPhase || minorPart !== undefined || (letterPart && letterPart >= "t")) {
    const display = newerPhase
      ? verStr
      : minorPart !== undefined
        ? `0.28.${minorPart}`
        : verStr;
    void display;
    const letter = newerPhase ? "newer-phase" : letterPart || "minor-bump";
    pass(`Fix 4 — package.json version is ${verStr} (>= 0.28.0-t)`);
    void letter;
  } else {
    fail(`Fix 4 — package.json version expected 0.28.0-t or later (or 0.29+); got ${versionMatch?.[0] ?? "(no match)"}`);
  }
}

// ── Compile-level checks via renderPieceHtml ───────────────────

// Render a v28 piece that exercises every fixed surface and check
// the inlined CSS contains all six rgba fallbacks plus the new
// scoped selector and the anchored_overlay pane-secondary rule.
const render = await import(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts")
);
const { renderPieceHtml } = render;

const v28Piece = {
  id: "v28t",
  rendererFormatVersion: "v28",
  storyboard: {
    scenes: [
      {
        id: "s1",
        composition: "solo",
        primary: {
          kind: "css_animation",
          cssAnimationId: "stamp-reveal",
          cssAnimationProps: { text: "POSTER" },
        },
        durationSec: 2,
        mood: "poster",
      },
      {
        id: "s2",
        composition: "solo",
        primary: {
          kind: "css_animation",
          cssAnimationId: "stamp-reveal",
          cssAnimationProps: { text: "DARK" },
        },
        durationSec: 2,
        mood: "darkroom",
      },
      {
        id: "s3",
        composition: "solo",
        primary: {
          kind: "css_animation",
          cssAnimationId: "data-reveal",
          cssAnimationProps: {
            lines: [
              { label: "x", amount: "1" },
              { label: "y", amount: "2" },
            ],
            heroIndex: 0,
          },
        },
        durationSec: 2,
      },
      {
        id: "s4",
        composition: "solo",
        primary: {
          kind: "css_animation",
          cssAnimationId: "pull-quote",
          cssAnimationProps: { text: "Hi.", attribution: "— T" },
        },
        durationSec: 2,
      },
      {
        id: "s5",
        composition: "anchored_overlay",
        primary: { kind: "master_video" },
        secondary: {
          kind: "css_animation",
          cssAnimationId: "anchored_sticker",
          cssAnimationProps: { text: "HOLLOW", sub: "CHAIN" },
        },
        durationSec: 2,
      },
    ],
  },
};

const ctx = {
  assetUrls: {},
  masterVideoUrl: "./footage.mp4",
  rendererFormatVersion: "v28",
  theme: {
    id: "gold-on-ink",
    name: "Gold on Ink",
    ink: "#0a0a0a",
    bone: "#faf7f0",
    accent: "#e8b41b",
    accentDeep: "#b8860b",
    accentGlow: "#ffd96b",
    captionText: "#0a0a0a",
    captionBg: "#faf7f0",
  },
  style: {
    id: "brutalist",
    displayFont: "Anton",
    bodyFont: "Manrope",
    monoFont: "JetBrains Mono",
    serifFont: "Fraunces",
  },
};

const v28Html = renderPieceHtml(v28Piece, ctx);

assertContains(
  "compile — v28 inlined CSS contains gold rgba fallback",
  v28Html,
  "rgba(232, 180, 27, 0.8)",
);
assertContains(
  "compile — v28 inlined CSS contains ink rgba fallback",
  v28Html,
  "rgba(10, 10, 10, 0.8)",
);
assertContains(
  "compile — v28 inlined CSS contains bone rgba fallback",
  v28Html,
  "rgba(250, 247, 240, 0.8)",
);
assertContains(
  "compile — v28 inlined CSS contains color-mix gold expression",
  v28Html,
  "color-mix(in srgb, var(--gold, #c9a23b) 80%, transparent)",
);
assertContains(
  "compile — v28 inlined CSS contains stamp-reveal scoped pane-transparent",
  v28Html,
  '.pane[data-anim-id="stamp-reveal"][data-look="poster"]',
);
assertContains(
  "compile — v28 inlined CSS contains anchored_overlay pane-secondary transparent",
  v28Html,
  '.scene[data-composition="anchored_overlay"] .pane-secondary {',
);

// ── v26 byte-identical scope check ─────────────────────────────

// A v26 piece using ONLY editorial stamp-reveal (no poster, no
// dark-frame, no anchored, no data-reveal, no pull-quote) should
// have NEITHER the scoped selectors NOR the color-mix lines NOR
// the rgba fallbacks in its inlined CSS — because resolveCssAnim-
// ationId only includes used cards' CSS via the usedAnimIds set.
const v26EditorialPiece = {
  id: "v26ed",
  rendererFormatVersion: "v26",
  storyboard: {
    scenes: [
      {
        id: "a",
        composition: "solo",
        primary: {
          kind: "css_animation",
          cssAnimationId: "stamp-reveal",
          cssAnimationProps: { text: "ALPHA" },
        },
        durationSec: 2,
      },
    ],
  },
};
const v26Html = renderPieceHtml(v26EditorialPiece, {
  ...ctx,
  rendererFormatVersion: "v26",
});

// Stamp-reveal CSS IS included (the piece uses it) — but only
// the parts that always shipped, plus the new scoped pane rule.
// Editorial-look stamps never trigger the pane-transparent rule
// (no data-look attribute on the pane), so even though the rule
// is in the stylesheet, it doesn't affect the editorial pane.
assertContains(
  "compile — v26 piece using stamp-reveal: scoped pane-transparent rule shipped (but doesn't match editorial pane at runtime)",
  v26Html,
  '.pane[data-anim-id="stamp-reveal"][data-look="poster"]',
);
// The pane element itself does NOT carry data-look because mood
// is editorial (default). Check by isolating the scene markup
// from the CSS — the CSS will reference data-look in selectors,
// but the rendered element should not carry the attribute.
{
  const headEnd = v26Html.indexOf("</head>");
  const bodyOnly = headEnd > 0 ? v26Html.slice(headEnd) : v26Html;
  // Look for the attribute on a pane element (the only place it
  // could attach in a piece's body). Search for `data-look="…"` in
  // an HTML attribute context, not in a CSS selector.
  if (!bodyOnly.includes('data-look="poster"') &&
      !bodyOnly.includes('data-look="dark-frame"')) {
    pass("compile — v26 editorial stamp-reveal pane: no data-look attribute on the pane element");
  } else {
    fail("compile — v26 editorial stamp-reveal pane: unexpectedly carries data-look attribute");
  }
}

// ── Summary ─────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
