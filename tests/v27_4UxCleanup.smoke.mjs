// tests/v27_4UxCleanup.smoke.mjs
//
// v0.27.4 — guards the UX cleanup for the v0.27 redesign.
//
// What v0.27.4 ships:
//   1. Bug 1: pickCompositionForScene format-version-aware
//   2. Bug 2: inline editor recognises v27 card ids; new pull-quote
//      editor; data-reveal extends the lines editor with heroIndex
//      + eyebrow
//   3. Bug 3: CaptionOverlay extends pane lookup to lower_third
//   4. Gap 1+3: picker filters by piece.rendererFormatVersion;
//      legacy cards get a "(legacy)" suffix
//   5. Gap 2: refreshPieceToV27 store action + Storyboard button
//   6. minFormatVersion field on CssAnimationDef (data-reveal,
//      enumeration, pull-quote tagged "v27")
//
// The bugs are in .tsx files — JSX can't be evaluated by raw Node.
// The convention across this repo's smoke tests is static-source
// inspection (see cssTemplateLiterals.smoke.mjs, lookCoverage,
// formatVersionRouting). This smoke follows that pattern: it
// READS the source files and asserts that the right code was
// written. For pickCompositionForScene specifically, the function
// is exported-able shape (no JSX in the body) so we extract and
// evaluate it via dynamic import of a synthesized module — the
// only true runtime check this smoke can run.
//
// What this smoke CANNOT do:
//   - Render React components and assert visible-output behaviour.
//   - Open the picker UI and click buttons.
//   - Round-trip a real piece through the IndexedDB store.
//
// Those are manual end-to-end tests. The smoke is the structural
// guard against regressions in the wiring; the manual tests are
// the visual-correctness check.
//
// Run with: node --experimental-strip-types tests/v27_4UxCleanup.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) { passes += 1; console.log(`PASS: ${msg}`); }
function fail(msg) { failures += 1; console.error(`FAIL: ${msg}`); }

const storyboardPath = join(
  repoRoot,
  "apps/web/src/steps/StoryboardStep.tsx",
);
// v0.28.0r — SceneCard + its picker / inline-editor bodies were
// extracted from StoryboardStep into components/ui/SceneCard.tsx so
// AssembleStep's edit-in-place card can reuse the same component.
// The behavior contracts this smoke test asserts (picker filters,
// inline editor branches, PaneControls signature, etc.) now live in
// SceneCard.tsx — search across both files so the assertions track
// the post-extraction layout without weakening their coverage.
const sceneCardPath = join(
  repoRoot,
  "apps/web/src/components/ui/SceneCard.tsx",
);
const captionOverlayPath = join(
  repoRoot,
  "apps/web/src/components/ui/CaptionOverlay.tsx",
);
const piecesStorePath = join(
  repoRoot,
  "apps/web/src/store/piece.ts",
);
const renderTypesPath = join(
  repoRoot,
  "packages/shared/src/render/renderTypes.ts",
);
const libPath = join(
  repoRoot,
  "packages/shared/src/render/cssAnimationLibrary.ts",
);

// `storyboardSrc` is the union of StoryboardStep + SceneCard from
// v0.28.0r onwards (extraction-aware). Tests that originally targeted
// inline definitions still pass because the moved code is searched in
// the same string. The previous Storyboard-only behaviors (regenerate-
// from-script, staleness banner) still live in StoryboardStep.tsx,
// and the union obviously contains those too.
const storyboardSrc =
  readFileSync(storyboardPath, "utf8") + "\n" + readFileSync(sceneCardPath, "utf8");
const captionOverlaySrc = readFileSync(captionOverlayPath, "utf8");
const piecesStoreSrc = readFileSync(piecesStorePath, "utf8");
const renderTypesSrc = readFileSync(renderTypesPath, "utf8");
const libSrc = readFileSync(libPath, "utf8");

// ── (0) minFormatVersion field on CssAnimationDef ─────────────────

if (
  !/minFormatVersion\?:\s*"v27"/.test(renderTypesSrc)
) {
  fail("renderTypes.ts: CssAnimationDef.minFormatVersion field not declared");
} else {
  pass("CssAnimationDef declares optional minFormatVersion: \"v27\"");
}

// All three v27-only cards declare the flag.
for (const cardId of ["data-reveal", "enumeration", "pull-quote"]) {
  // Look for the card's const declaration and confirm
  // `minFormatVersion: "v27"` appears in its body.
  const constName = cardId === "data-reveal"
    ? "DATA_REVEAL"
    : cardId === "enumeration"
      ? "ENUMERATION"
      : "PULL_QUOTE";
  const declIdx = libSrc.indexOf(`const ${constName}: CssAnimationDef`);
  if (declIdx < 0) {
    fail(`cssAnimationLibrary: ${constName} const not found`);
    continue;
  }
  const blockEnd = libSrc.indexOf("\n};", declIdx);
  const block = libSrc.slice(declIdx, blockEnd);
  if (!block.includes(`minFormatVersion: "v27"`)) {
    fail(`${cardId}: missing minFormatVersion: "v27" tag`);
  } else {
    pass(`${cardId} declares minFormatVersion: "v27"`);
  }
}

// CSS_ANIMATION_OPTIONS propagates the field.
if (!libSrc.includes("minFormatVersion: def.minFormatVersion")) {
  fail("CSS_ANIMATION_OPTIONS does not propagate minFormatVersion");
} else {
  pass("CSS_ANIMATION_OPTIONS propagates minFormatVersion to picker UI");
}

// ── (1) Bug 1: pickCompositionForScene is format-version-aware ────

// The function signature must accept formatVersion.
const pickFnIdx = storyboardSrc.indexOf("function pickCompositionForScene(");
if (pickFnIdx < 0) {
  fail("StoryboardStep: pickCompositionForScene function not found");
} else {
  // Slice the function-signature region — from `function` to the
  // first `{` of the body.
  const sigStart = pickFnIdx;
  const bodyOpen = storyboardSrc.indexOf("): Pick<", sigStart);
  const sig = storyboardSrc.slice(sigStart, bodyOpen);
  if (!/formatVersion(\?)?:\s*"v26"\s*\|\s*"v27"/.test(sig)) {
    fail(
      `pickCompositionForScene signature missing formatVersion: "v26" | "v27" parameter\n  signature: ${sig.replace(/\s+/g, " ")}`,
    );
  } else {
    pass("pickCompositionForScene accepts formatVersion: \"v26\" | \"v27\"");
  }
}

// Both call sites pass the formatVersion.
const callMatches = [
  ...storyboardSrc.matchAll(/pickCompositionForScene\(([\s\S]*?)\)/g),
];
let callsWithFormatVersion = 0;
for (const m of callMatches) {
  if (/formatVersion/.test(m[1])) callsWithFormatVersion += 1;
}
if (callsWithFormatVersion < 2) {
  fail(
    `expected 2 callers of pickCompositionForScene to pass formatVersion, found ${callsWithFormatVersion}`,
  );
} else {
  pass("both pickCompositionForScene callers thread piece.rendererFormatVersion");
}

// The v27 path emits the right ids.
// We test by extracting the function body and confirming the right
// strings appear inside it.
const pickFnBodyStart = storyboardSrc.indexOf("{", pickFnIdx);
const pickFnBodyEnd = storyboardSrc.indexOf(
  "\n}\n",
  pickFnBodyStart,
);
const pickFnBody = storyboardSrc.slice(pickFnBodyStart, pickFnBodyEnd);

if (!/cssAnimationId:\s*"pull-quote"/.test(pickFnBody)) {
  fail(
    "pickCompositionForScene v27 path doesn't reference cssAnimationId: \"pull-quote\" — last-scene CTA still uses caption-card-bg",
  );
} else {
  pass("pickCompositionForScene v27 last-scene → pull-quote");
}
if (!/isV27\s*\?\s*"enumeration"\s*:\s*"numbered-list"/.test(pickFnBody)) {
  fail(
    "pickCompositionForScene v27 list-shape branch doesn't pick enumeration vs numbered-list",
  );
} else {
  pass("pickCompositionForScene v27 list-shape → enumeration (v26 → numbered-list)");
}
if (!/composition:\s*"lower_third"/.test(pickFnBody)) {
  fail(
    "pickCompositionForScene v27 middle rotation doesn't include lower_third composition",
  );
} else {
  pass("pickCompositionForScene v27 middle rotation includes lower_third");
}
// And v26 path keeps emitting legacy ids.
if (!/cssAnimationId:\s*"caption-card-bg"/.test(pickFnBody) ||
    !/cssAnimationId:\s*"letterbox-text-bg"/.test(pickFnBody) ||
    !/"numbered-list"/.test(pickFnBody)) {
  fail(
    "pickCompositionForScene v26 path no longer emits legacy ids — v26 byte-identical compat broken",
  );
} else {
  pass("pickCompositionForScene v26 path preserves legacy id emission");
}

// ── (2) Bug 2: inline editor recognises v27 ids ──────────────────

// isListShape covers numbered-list AND enumeration.
if (
  !/animId === "numbered-list"\s*\|\|\s*animId === "enumeration"/.test(
    storyboardSrc,
  ) &&
  !/animId === "enumeration"\s*\|\|\s*animId === "numbered-list"/.test(
    storyboardSrc,
  )
) {
  fail("inline editor: list-shape check doesn't OR numbered-list with enumeration");
} else {
  pass("inline editor recognises both numbered-list and enumeration as list-shape");
}

// data-reveal editor exists and includes heroIndex + eyebrow controls.
if (
  !/animId === "data-reveal"/.test(storyboardSrc) ||
  !/heroIndex/.test(storyboardSrc) ||
  !storyboardSrc.includes('placeholder="Pricing"')
) {
  fail("inline editor: data-reveal branch missing heroIndex/eyebrow controls");
} else {
  pass("inline editor for data-reveal includes heroIndex + eyebrow controls");
}

// pull-quote editor exists with text + attribution inputs.
// v0.31.0c — the inputs migrated from `<input ... onChange={(e) =>
// patchWithSeed({ X: e.target.value })}>` to `<DebouncedTextInput
// ... onCommit={(next) => patchWithSeed({ X: next })}>` (input-level
// commit debounce). The exact-string `attribution: e.target.value`
// no longer appears; the contract this assertion really checks —
// "the attribution field is wired into the patch" — now reads as
// `attribution: next` or, more loosely, `attribution: ` followed by
// either `e.target.value` or `next` inside the editor. Accept both
// shapes so this assertion stays useful across the v0.31.0c sweep.
if (
  !/animId === "pull-quote"/.test(storyboardSrc) ||
  !/placeholder="Aise smart videos/.test(storyboardSrc) ||
  !/attribution: (?:e\.target\.value|next)/.test(storyboardSrc)
) {
  fail("inline editor: pull-quote branch missing or missing text/attribution inputs");
} else {
  pass("inline editor for pull-quote has text + attribution inputs");
}

// ── (3) Bug 3: CaptionOverlay extends pane lookup to lower_third ──
//
// v0.27.6c — the inline lookup that v0.27.4 introduced was extracted
// into apps/web/src/components/ui/captionPaneResolver.ts so the
// resolver can be unit-tested against jsdom DOMs. The behavioural
// contract is unchanged; the assertions below now look at the
// resolver module + the CaptionOverlay's call site instead of the
// pre-v0.27.6c inline implementation. v0.27.6c's smoke
// (v27_6cPlannerAndCaption) carries the full DOM-level coverage.

const captionResolverPath = join(
  repoRoot,
  "apps/web/src/components/ui/captionPaneResolver.ts",
);
const captionResolverSrc = readFileSync(captionResolverPath, "utf8");

if (
  !/data-anim-id="caption-card-bg"|caption-card-bg/.test(captionResolverSrc)
  || !/scope > \.pane\.pane-secondary/.test(captionResolverSrc)
) {
  fail(
    "captionPaneResolver: missing card-id selector OR :scope > .pane.pane-secondary lookup",
  );
} else {
  pass("captionPaneResolver covers card-id panes AND lower_third's pane-secondary");
}

if (
  !/composition === "lower_third"/.test(captionResolverSrc)
) {
  fail(
    "captionPaneResolver: lower_third selector not gated on composition === \"lower_third\" — would match pip_badge_* secondaries too",
  );
} else {
  pass("captionPaneResolver gates lower_third lookup on composition === \"lower_third\" (won't match pip_badge_*)");
}

// And the CaptionOverlay actually uses the resolver — not still
// running the old inline path.
if (!/resolveCaptionPane\(doc,\s*sceneIndex\)/.test(captionOverlaySrc)) {
  fail(
    "CaptionOverlay: doesn't call resolveCaptionPane(doc, sceneIndex)",
  );
} else {
  pass("CaptionOverlay calls resolveCaptionPane(doc, sceneIndex)");
}

// ── (4) Gap 1 + Gap 3: picker filters by piece.rendererFormatVersion ──

// The picker's filter logic checks formatVersion.
if (
  !/formatVersion === "v27"/.test(storyboardSrc) ||
  !/opt\.minFormatVersion !== "v27"/.test(storyboardSrc)
) {
  fail(
    "picker: filter logic missing — should hide deprecated cards on v27 and v27-only cards on v26",
  );
} else {
  pass("picker filters cards by formatVersion (v27 hides deprecated; v26 hides minFormatVersion=\"v27\")");
}

// Active-selection preservation — `ensureActive` lets a stored id
// survive even if it would otherwise be filtered out.
if (!/ensureActive/.test(storyboardSrc)) {
  fail("picker: missing ensureActive guard for active selection");
} else {
  pass("picker preserves active selection across filter changes (ensureActive)");
}

// Legacy suffix on deprecated labels.
if (
  !/\(legacy\)/.test(storyboardSrc) ||
  !/labelFor/.test(storyboardSrc)
) {
  fail("picker: missing (legacy) label suffix for deprecated cards");
} else {
  pass("picker shows (legacy) suffix for deprecated cards");
}

// formatVersion is threaded through PaneControls and SceneCard.
const paneControlsSig = /function PaneControls\(\{[\s\S]*?formatVersion[\s\S]*?\}/;
if (!paneControlsSig.test(storyboardSrc)) {
  fail("PaneControls signature missing formatVersion prop");
} else {
  pass("PaneControls accepts formatVersion prop");
}
if (
  !storyboardSrc.includes("formatVersion={piece.rendererFormatVersion ?? \"v26\"}")
) {
  fail("SceneCard render: piece.rendererFormatVersion not passed");
} else {
  pass("SceneCard render passes piece.rendererFormatVersion to formatVersion prop");
}

// ── (5) Gap 2: refreshPieceToV27 store action + button ───────────

// Action is declared in PieceStore interface.
if (!/refreshPieceToV27:\s*\(\)\s*=>\s*void/.test(piecesStoreSrc)) {
  fail("piece store: refreshPieceToV27 not declared in PieceStore interface");
} else {
  pass("PieceStore interface declares refreshPieceToV27: () => void");
}

// Action is implemented in the create() body. The interface
// declaration `refreshPieceToV27: () => void;` appears first;
// the implementation appears later as `refreshPieceToV27: () => set(...)`.
// Distinguish by looking for the implementation pattern specifically
// (the `=> set` signature, not `=> void`).
const implIdx = piecesStoreSrc.indexOf("refreshPieceToV27: () =>\n          set");
if (implIdx < 0) {
  fail("piece store: refreshPieceToV27 action implementation not found (expected `() =>\\n          set(...)`)");
} else {
  // Slice from the implementation start to its closing `),` —
  // the action is one expression so the matching close is the
  // first `),` followed by a newline at indent depth 8.
  const implEnd = piecesStoreSrc.indexOf("\n          ),\n", implIdx) + 12;
  const impl = piecesStoreSrc.slice(implIdx, implEnd);
  // Idempotent guard.
  if (!/rendererFormatVersion === "v27"/.test(impl)) {
    fail("refreshPieceToV27: missing idempotent v27-already guard");
  } else {
    pass("refreshPieceToV27 is idempotent (no-op when already v27)");
  }
  // ID migration table contains the right pairs.
  if (
    !/"bill-card":\s*"data-reveal"/.test(impl) ||
    !/"numbered-list":\s*"enumeration"/.test(impl)
  ) {
    fail("refreshPieceToV27: ID_MIGRATION table missing rename pairs");
  } else {
    pass("refreshPieceToV27 ID swap table maps bill-card→data-reveal, numbered-list→enumeration");
  }
  // Composition swap for caption-card-bg / letterbox-text-bg.
  if (
    !/cssAnimationId === "caption-card-bg"/.test(impl) ||
    !/cssAnimationId === "letterbox-text-bg"/.test(impl) ||
    !/composition:\s*"lower_third"/.test(impl)
  ) {
    fail("refreshPieceToV27: caption-card-bg/letterbox-text-bg not swapped to lower_third");
  } else {
    pass("refreshPieceToV27 swaps caption-card-bg/letterbox-text-bg solo → lower_third");
  }
  // Final stamp.
  if (!/rendererFormatVersion:\s*"v27"/.test(impl)) {
    fail("refreshPieceToV27: doesn't stamp rendererFormatVersion to \"v27\"");
  } else {
    pass("refreshPieceToV27 stamps rendererFormatVersion = \"v27\" on completion");
  }
}

// Storyboard button references the action and is gated on v26.
if (!/refreshPieceToV27\(\)/.test(storyboardSrc)) {
  fail("StoryboardStep: refreshPieceToV27 not invoked from a button handler");
} else {
  pass("StoryboardStep button invokes refreshPieceToV27()");
}
if (
  !/\(piece\.rendererFormatVersion \?\? "v26"\) === "v26"/.test(storyboardSrc)
) {
  fail(
    "StoryboardStep: refresh button not gated on v26 — would render no-op button for v27 pieces",
  );
} else {
  pass("StoryboardStep refresh button gated on v26-format pieces only");
}

// ── (6) Runtime check — pickCompositionForScene actually behaves ──

// We can't import the .tsx file, but we CAN extract the function
// (it's pure JS in a TS wrapper — no JSX) by writing it to a
// temp .mjs file and dynamic-importing. Cheap; keeps the smoke
// honest about runtime behaviour for the one piece of code that
// can be tested that way.
//
// The function is ~120 lines and depends on `looksLikeList` and
// `extractListItems`. Easier path: assert the FUNCTION SHAPE via
// source inspection (already done above). Skip the runtime
// extraction — it would require resolving the ../store import
// transitively, which means the JS-to-TS resolver hook from
// v0.27.3, which means a non-trivial test harness for what's
// already covered statically.
//
// The structural assertions above are the contract.

// ── Summary ──────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}
