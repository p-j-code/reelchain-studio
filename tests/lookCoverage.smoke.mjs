// tests/lookCoverage.smoke.mjs
//
// v0.26 (Phase 1) — guards the look-axis contract end-to-end.
//
// The cssAnimationLibrary now declares per-card `supportedLooks`; the
// renderer's wrapPane reads vs.cssAnimationLook and emits data-look;
// the parser's resolveLookId mirrors the per-card support list out of
// SUPPORTED_LOOKS_BY_ANIMATION; the picker UI reads each option's
// supportedLooks. Five separate places have to agree, and a
// single-place edit is the most tempting kind of regression.
//
// This smoke test asserts the contract from three angles:
//
//   (A) Internal consistency. Every card with a non-default look in
//       its supportedLooks declares matching CSS rules selecting on
//       [data-anim-id="…"][data-look="…"]. If supportedLooks lists a
//       look the CSS forgot to style, the render is silently wrong
//       (data-look attribute present, no styles fire — looks like
//       editorial without warning).
//
//   (B) Parser-library agreement. The SUPPORTED_LOOKS_BY_ANIMATION
//       map in compositionPlanParser.ts must match the library's
//       per-card supportedLooks exactly. Divergence means the parser
//       could either reject looks the renderer would accept, or
//       accept looks the renderer can't render. Both are bugs.
//
//   (C) Render smoke. For every (card, look) pair, calling render()
//       on the card's defaultProps must produce non-empty HTML
//       (proves the render function isn't accidentally dispatched
//       on look in some weird way) and the card's CSS must be a
//       non-empty string. Catches the case where someone deletes a
//       card's CSS block while leaving its supportedLooks list
//       intact.
//
// Run with: node --experimental-strip-types tests/lookCoverage.smoke.mjs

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

const lib = await import(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts")
);

// ── (A) Internal consistency: declared looks have matching CSS ──

for (const def of Object.values(lib.CSS_ANIMATION_LIBRARY)) {
  const defaultLook = def.supportedLooks[0];
  if (defaultLook !== "editorial") {
    fail(
      `${def.id}: first supportedLooks entry is "${defaultLook}", expected "editorial" (the universal default)`,
    );
  } else {
    pass(`${def.id}: defaults to editorial`);
  }

  // Every non-default look must have at least one CSS rule scoped
  // under [data-look="<look>"] in this card's CSS block.
  for (const look of def.supportedLooks) {
    if (look === defaultLook) continue; // editorial styles live in the base block
    const expected = `[data-anim-id="${def.id}"][data-look="${look}"]`;
    if (def.css.includes(expected)) {
      pass(`${def.id}: CSS declares ${expected}`);
    } else {
      fail(
        `${def.id}: supportedLooks lists "${look}" but no CSS selector found for ${expected}`,
      );
    }
  }
}

// ── (B) Parser-library agreement ─────────────────────────────────

// The parser's SUPPORTED_LOOKS_BY_ANIMATION is a private const, so
// we read the file as text and parse it out via a tiny regex. This
// is fragile against formatting changes but the file format is
// stable and the failure mode (regex doesn't match) is loud, not
// silent. Alternative would be exporting the map, but we deliberately
// keep it private to keep the parser library-import-free.
const parserSrc = readFileSync(
  join(repoRoot, "packages/shared/src/data/compositionPlanParser.ts"),
  "utf8",
);

// Match the const SUPPORTED_LOOKS_BY_ANIMATION = { ... }; block.
const supportedLooksMatch = parserSrc.match(
  /const SUPPORTED_LOOKS_BY_ANIMATION[^=]*=\s*\{([\s\S]*?)\};/,
);
if (!supportedLooksMatch) {
  fail(
    "Could not locate SUPPORTED_LOOKS_BY_ANIMATION in compositionPlanParser.ts (regex failed — formatting change?)",
  );
} else {
  const block = supportedLooksMatch[1];
  // Pull each "card-id": [...] entry. v0.27 card ids are kebab-case;
  // v0.28.0a's anchored_overlay variants (anchored_statbadge,
  // anchored_sticker, anchored_stamp) use snake_case. The regex
  // accepts both.
  const entryRegex = /"([a-z][a-z0-9_-]*)"\s*:\s*\[([^\]]*)\]/g;
  const parserMap = new Map();
  let m;
  while ((m = entryRegex.exec(block)) !== null) {
    const cardId = m[1];
    const looks = [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    parserMap.set(cardId, looks);
  }

  // Every library card must have a parser entry…
  for (const def of Object.values(lib.CSS_ANIMATION_LIBRARY)) {
    const parserLooks = parserMap.get(def.id);
    if (!parserLooks) {
      fail(
        `parser SUPPORTED_LOOKS_BY_ANIMATION missing entry for "${def.id}"`,
      );
      continue;
    }
    // …and the lists must match exactly (same order, same entries).
    const libLooks = def.supportedLooks;
    const sameLength = parserLooks.length === libLooks.length;
    const sameOrder = sameLength && parserLooks.every((l, i) => l === libLooks[i]);
    if (sameOrder) {
      pass(
        `parser/library agreement on ${def.id}: [${libLooks.join(", ")}]`,
      );
    } else {
      fail(
        `parser/library disagree on ${def.id}: parser=[${parserLooks.join(", ")}] vs library=[${libLooks.join(", ")}]`,
      );
    }
  }

  // And no parser entries that aren't in the library (catches a
  // stale entry left after removing a card from the library).
  for (const cardId of parserMap.keys()) {
    if (!lib.CSS_ANIMATION_LIBRARY[cardId]) {
      fail(
        `parser has SUPPORTED_LOOKS_BY_ANIMATION entry for "${cardId}" but library does not — stale entry?`,
      );
    }
  }
}

// ── (C) Render smoke for every (card, look) pair ────────────────

const pairs = lib.listAnimationLookPairs();
console.log(`\nWalking ${pairs.length} (card, look) pairs...\n`);

for (const { animId, look } of pairs) {
  const def = lib.CSS_ANIMATION_LIBRARY[animId];
  if (!def) {
    fail(`pair { animId: "${animId}", look: "${look}" }: animId not in library`);
    continue;
  }
  // resolveLook agrees with what listAnimationLookPairs handed back:
  const resolved = lib.resolveLook(look, def.supportedLooks);
  if (resolved !== look) {
    fail(
      `pair (${animId}, ${look}): resolveLook returned "${resolved}" — listAnimationLookPairs disagrees with resolveLook`,
    );
    continue;
  }
  // Render produces non-empty HTML on default props:
  const html = def.render(def.defaultProps);
  if (typeof html !== "string" || html.length === 0) {
    fail(`pair (${animId}, ${look}): render(defaultProps) returned empty/non-string`);
    continue;
  }
  // CSS is a non-empty string:
  if (typeof def.css !== "string" || def.css.length === 0) {
    fail(`pair (${animId}, ${look}): card CSS is empty`);
    continue;
  }
  pass(`pair (${animId}, ${look}) renders cleanly`);
}

// ── Selector-collision check ─────────────────────────────────────
//
// Quick sanity check: each card's CSS only references its own
// data-anim-id. If a card's CSS accidentally references another
// card's id, edits to one card silently affect another.

for (const def of Object.values(lib.CSS_ANIMATION_LIBRARY)) {
  const otherIds = Object.keys(lib.CSS_ANIMATION_LIBRARY).filter(
    (id) => id !== def.id,
  );
  for (const other of otherIds) {
    if (def.css.includes(`[data-anim-id="${other}"]`)) {
      fail(
        `${def.id} CSS references foreign animation id "${other}" — selector collision risk`,
      );
    }
  }
  pass(`${def.id}: CSS references no foreign data-anim-id selectors`);
}

// ── Summary ──────────────────────────────────────────────────────

console.log(`\n${passes} checks passed, ${failures} failed.\n`);
process.exit(failures === 0 ? 0 : 1);
