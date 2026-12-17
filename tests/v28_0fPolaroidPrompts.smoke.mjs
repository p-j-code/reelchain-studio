// tests/v28_0fPolaroidPrompts.smoke.mjs
//
// v0.28.0f — Asset-prompt planner sees polaroid image gaps.
//
// Verifies:
//   - buildAssetPromptPlannerPrompt walks empty polaroid scenes and
//     adds them to inputRows with kind: "anchored_polaroid"
//   - polaroidCaption is included in the row when the polaroid card
//     has a caption prop
//   - planner SKIPS polaroids that are "fully done" (image set AND
//     imagePromptSource === "ai")
//   - planner INCLUDES polaroids without an image (refresh case)
//   - non-polaroid css_animation panes (statbadge / sticker / etc.)
//     are NOT included (regression — the gatekeeper still works)
//   - prompt body's editorial rules + output contract reflect the
//     new kind
//   - buildPolaroidPromptForSlot produces a 1-2 sentence prompt with
//     niche-aware lighting, square framing, no-text/watermark clauses
//   - parseAssetPrompts accepts kind: "anchored_polaroid"
//   - parseAssetPrompts still rejects unknown kinds
//   - applyAssetPrompts (via mock) writes cssAnimationProps.imagePrompt
//     for polaroid entries; doesn't touch pane-level imagePrompt
//   - applyAssetPrompts (via mock) still writes pane-level imagePrompt
//     for kind: "ai_image" entries (regression — the new branch
//     didn't take over the existing behavior)
//
// Run with: tsx tests/v28_0fPolaroidPrompts.smoke.mjs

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
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}

// ════════════════════════════════════════════════════════════════
// Imports
// ════════════════════════════════════════════════════════════════

const planner = await import(
  "../packages/shared/src/data/assetPromptPlannerPrompt.js"
);
const { buildAssetPromptPlannerPrompt } = planner;

const builders = await import(
  "../packages/shared/src/data/assetPromptBuilders.js"
);
const { buildPolaroidPromptForSlot, buildPromptForSlot } = builders;

const parser = await import(
  "../packages/shared/src/data/assetPromptsParser.ts"
);
const { parseAssetPrompts } = parser;

// ════════════════════════════════════════════════════════════════
// Fixtures
// ════════════════════════════════════════════════════════════════

function pieceWith(scenes, profile = { nicheId: "jewelry" }) {
  return {
    id: "p1",
    rendererFormatVersion: "v28",
    storyboard: { scenes },
    masterFootage: undefined,
    brief: { audienceNote: "test", toneNote: "test" },
  };
}

const POLAROID_EMPTY = {
  id: "sc_polaroid_empty",
  voice: "A sleek chain with a small pendant.",
  visualBrief: "",
  composition: "anchored_overlay",
  primary: { kind: "master_video" },
  secondary: {
    kind: "css_animation",
    cssAnimationId: "anchored_polaroid",
    cssAnimationProps: { caption: "Sleek chain, small pendant." },
  },
};
const POLAROID_FULLY_DONE = {
  id: "sc_polaroid_done",
  voice: "Mangalsutra reimagined.",
  visualBrief: "",
  composition: "anchored_overlay",
  primary: { kind: "master_video" },
  secondary: {
    kind: "css_animation",
    cssAnimationId: "anchored_polaroid",
    cssAnimationProps: {
      caption: "Reimagined.",
      image: "p1/scene-sc_polaroid_done-secondary-polaroid-image",
      imagePrompt: "Editorial square photo of mangalsutra…",
      imagePromptSource: "ai",
    },
  },
};
const POLAROID_REFRESH = {
  id: "sc_polaroid_refresh",
  voice: "Hand-set diamonds.",
  visualBrief: "",
  composition: "anchored_overlay",
  primary: { kind: "master_video" },
  secondary: {
    kind: "css_animation",
    cssAnimationId: "anchored_polaroid",
    cssAnimationProps: {
      caption: "Hand-set diamonds.",
      // No image yet — needs a prompt.
    },
  },
};
const STATBADGE_SCENE = {
  id: "sc_statbadge",
  voice: "Rate today: 13,400.",
  visualBrief: "",
  composition: "anchored_overlay",
  primary: { kind: "master_video" },
  secondary: {
    kind: "css_animation",
    cssAnimationId: "anchored_statbadge",
    cssAnimationProps: { label: "RATE", num: "₹13,400" },
  },
};
const AI_IMAGE_SCENE = {
  id: "sc_aiimg",
  voice: "Festival tray.",
  visualBrief: "festival tray with bangles",
  composition: "split_horizontal",
  primary: { kind: "master_video" },
  secondary: {
    kind: "ai_image",
    imagePrompt: "old prompt",
  },
};

// ════════════════════════════════════════════════════════════════
// 1. Planner input collection
// ════════════════════════════════════════════════════════════════

console.log("\n── 1. Planner walks polaroid scenes ──\n");

{
  const piece = pieceWith([POLAROID_EMPTY]);
  const prompt = buildAssetPromptPlannerPrompt(piece, { nicheId: "jewelry" });
  assertContains(
    "empty polaroid included with kind: anchored_polaroid",
    prompt,
    '"kind": "anchored_polaroid"',
  );
  assertContains(
    "polaroidCaption surfaced in row JSON",
    prompt,
    "Sleek chain, small pendant.",
  );
  assertContains(
    "sceneId surfaced",
    prompt,
    '"sceneId": "sc_polaroid_empty"',
  );
}

{
  const piece = pieceWith([POLAROID_FULLY_DONE]);
  const prompt = buildAssetPromptPlannerPrompt(piece, { nicheId: "jewelry" });
  // Fully-done polaroid is skipped → "no panes need prompts" branch.
  assertContains(
    "fully-done polaroid is skipped (no panes need prompts)",
    prompt,
    "No panes need prompts on this piece",
  );
  assertNotContains(
    "fully-done polaroid: sceneId NOT in prompt",
    prompt,
    "sc_polaroid_done",
  );
}

{
  const piece = pieceWith([POLAROID_REFRESH]);
  const prompt = buildAssetPromptPlannerPrompt(piece, { nicheId: "jewelry" });
  assertContains(
    "polaroid without image included (refresh case)",
    prompt,
    '"sceneId": "sc_polaroid_refresh"',
  );
  assertContains(
    "polaroid without image has kind: anchored_polaroid",
    prompt,
    '"kind": "anchored_polaroid"',
  );
}

{
  // Regression: non-polaroid css_animation panes still skipped.
  const piece = pieceWith([STATBADGE_SCENE]);
  const prompt = buildAssetPromptPlannerPrompt(piece, { nicheId: "jewelry" });
  assertContains(
    "statbadge scene NOT included (non-polaroid css_animation skipped)",
    prompt,
    "No panes need prompts on this piece",
  );
}

{
  // Regression: ai_image scenes still flow through.
  const piece = pieceWith([AI_IMAGE_SCENE]);
  const prompt = buildAssetPromptPlannerPrompt(piece, { nicheId: "jewelry" });
  assertContains(
    "ai_image scene still included (regression)",
    prompt,
    '"sceneId": "sc_aiimg"',
  );
  assertContains(
    "ai_image scene has kind: ai_image (no kind drift)",
    prompt,
    '"kind": "ai_image"',
  );
}

// ════════════════════════════════════════════════════════════════
// 2. Prompt body editorial rules + output contract
// ════════════════════════════════════════════════════════════════

console.log("\n── 2. Prompt body content ──\n");

{
  const piece = pieceWith([POLAROID_EMPTY]);
  const prompt = buildAssetPromptPlannerPrompt(piece, { nicheId: "jewelry" });
  assertContains(
    "editorial rules include polaroid clause",
    prompt,
    "For anchored_polaroid kinds:",
  );
  assertContains(
    "polaroid clause mentions square framing",
    prompt,
    "1:1 / square",
  );
  assertContains(
    "output contract enum includes anchored_polaroid",
    prompt,
    "ai_image | ai_video | stock_image | stock_video | anchored_polaroid",
  );
}

// ════════════════════════════════════════════════════════════════
// 3. buildPolaroidPromptForSlot heuristic
// ════════════════════════════════════════════════════════════════

console.log("\n── 3. buildPolaroidPromptForSlot ──\n");

{
  const result = buildPolaroidPromptForSlot(
    { voice: "A sleek chain", visualBrief: "" },
    {
      kind: "css_animation",
      cssAnimationId: "anchored_polaroid",
      cssAnimationProps: { caption: "Sleek chain, small pendant." },
    },
    { nicheId: "jewelry" },
  );
  assertContains(
    "jewelry niche → warm gold lighting",
    result,
    "warm gold",
  );
  assertContains("editorial style word present", result, "editorial");
  assertContains("square framing mentioned", result, "square");
  assertContains("no text + no watermarks clauses", result, "no text");
  // Subject precedence: caption used when no visualBrief.
  assertContains(
    "caption used as subject when visualBrief is empty",
    result,
    "Sleek chain, small pendant.",
  );
}

{
  // Niche fallback.
  const result = buildPolaroidPromptForSlot(
    { voice: "test" },
    { cssAnimationProps: { caption: "test" } },
    { nicheId: "fitness" },
  );
  assertContains(
    "fitness niche → cinematic action lighting",
    result,
    "cinematic action",
  );
}

{
  // Generic fallback when niche unknown.
  const result = buildPolaroidPromptForSlot(
    { voice: "test" },
    { cssAnimationProps: { caption: "test" } },
    {},
  );
  assertContains(
    "default niche → editorial lighting",
    result,
    "editorial lighting",
  );
}

// Verify the dispatch routes polaroid kind correctly.
{
  const result = buildPromptForSlot(
    {
      kind: "css_animation",
      cssAnimationId: "anchored_polaroid",
      cssAnimationProps: { caption: "test" },
    },
    { voice: "test" },
    { nicheId: "jewelry" },
  );
  assertContains(
    "buildPromptForSlot routes polaroid via cssAnimationId",
    result,
    "square",
  );
}

{
  // Regression: other css_animation kinds fall through to image
  // builder (not polaroid). The image builder's output doesn't
  // mention "square crop" — polaroid's signature phrase.
  const result = buildPromptForSlot(
    {
      kind: "css_animation",
      cssAnimationId: "anchored_statbadge",
      cssAnimationProps: { label: "RATE", num: "₹13,400" },
    },
    { voice: "Rate today" },
    { nicheId: "jewelry" },
  );
  assertNotContains(
    "non-polaroid css_animation does NOT get polaroid prompt",
    result,
    "square crop",
  );
}

// ════════════════════════════════════════════════════════════════
// 4. Parser accepts new kind
// ════════════════════════════════════════════════════════════════

console.log("\n── 4. parseAssetPrompts kind whitelist ──\n");

{
  const raw = `===ASSET_PROMPTS_JSON===
[
  { "sceneId": "sc_1", "paneSlot": "secondary", "kind": "anchored_polaroid", "prompt": "Editorial square photograph of a sleek 18K gold chain, warm gold lighting, no text." }
]`;
  const result = parseAssetPrompts(raw);
  assertEq("polaroid entry parsed", result.entries.length, 1);
  assertEq(
    "polaroid kind preserved",
    result.entries[0]?.kind,
    "anchored_polaroid",
  );
}

{
  // Regression: unknown kind still rejected.
  const raw = `===ASSET_PROMPTS_JSON===
[
  { "sceneId": "sc_1", "paneSlot": "secondary", "kind": "anchored_statbadge", "prompt": "test" }
]`;
  const result = parseAssetPrompts(raw);
  assertEq("unknown kind rejected", result.entries.length, 0);
  if (result.warnings.some((w) => w.includes("invalid kind"))) {
    pass("unknown kind warning surfaced");
  } else {
    fail(
      `unknown kind warning expected, got: ${JSON.stringify(result.warnings)}`,
    );
  }
}

{
  // Regression: ai_image still works.
  const raw = `===ASSET_PROMPTS_JSON===
[
  { "sceneId": "sc_1", "paneSlot": "secondary", "kind": "ai_image", "prompt": "test" }
]`;
  const result = parseAssetPrompts(raw);
  assertEq("ai_image still parses", result.entries.length, 1);
}

// ════════════════════════════════════════════════════════════════
// 5. applyAssetPrompts behavior — mock the polaroid branch
// ════════════════════════════════════════════════════════════════

console.log("\n── 5. applyAssetPrompts polaroid dispatch ──\n");

// Mirror the v0.28.0f dispatch logic (relaxed kind gate +
// cssAnimationProps write). Source-text smoke (below) guards
// drift; this test pins behavior.

function applyOne(vs, entry) {
  const isPolaroidEntry = entry.kind === "anchored_polaroid";
  if (isPolaroidEntry) {
    if (
      vs.kind !== "css_animation" ||
      vs.cssAnimationId !== "anchored_polaroid"
    ) {
      return vs;
    }
  } else if (vs.kind !== entry.kind) {
    return vs;
  }
  const patched = { ...vs };
  if (entry.kind === "ai_image") {
    patched.imagePrompt = entry.prompt;
    patched.imagePromptSource = "ai";
  } else if (entry.kind === "ai_video") {
    patched.videoPrompt = entry.prompt;
    patched.videoPromptSource = "ai";
  } else if (entry.kind === "anchored_polaroid") {
    patched.cssAnimationProps = {
      ...(vs.cssAnimationProps || {}),
      imagePrompt: entry.prompt,
      imagePromptSource: "ai",
    };
  } else {
    patched.stockSearchQuery = entry.prompt;
    patched.stockSearchQuerySource = "ai";
  }
  return patched;
}

// Polaroid entry → writes to cssAnimationProps.
{
  const vs = {
    kind: "css_animation",
    cssAnimationId: "anchored_polaroid",
    cssAnimationProps: { caption: "Sleek chain, small pendant." },
  };
  const entry = {
    sceneId: "sc_1",
    paneSlot: "secondary",
    kind: "anchored_polaroid",
    prompt: "Editorial square photograph of a sleek chain…",
  };
  const result = applyOne(vs, entry);
  assertEq(
    "polaroid prompt lands in cssAnimationProps.imagePrompt",
    result.cssAnimationProps.imagePrompt,
    "Editorial square photograph of a sleek chain…",
  );
  assertEq(
    "polaroid imagePromptSource flagged 'ai'",
    result.cssAnimationProps.imagePromptSource,
    "ai",
  );
  assertEq(
    "existing caption preserved on polaroid write",
    result.cssAnimationProps.caption,
    "Sleek chain, small pendant.",
  );
  assertEq(
    "pane-level imagePrompt NOT written for polaroid entry",
    result.imagePrompt,
    undefined,
  );
}

// ai_image entry → still writes to pane-level imagePrompt.
{
  const vs = { kind: "ai_image" };
  const entry = {
    sceneId: "sc_1",
    paneSlot: "secondary",
    kind: "ai_image",
    prompt: "Macro studio shot…",
  };
  const result = applyOne(vs, entry);
  assertEq(
    "ai_image entry: pane-level imagePrompt written (regression)",
    result.imagePrompt,
    "Macro studio shot…",
  );
  assertEq(
    "ai_image entry: imagePromptSource flagged 'ai'",
    result.imagePromptSource,
    "ai",
  );
}

// Polaroid entry on a non-polaroid pane → drops the entry.
{
  const vs = {
    kind: "css_animation",
    cssAnimationId: "anchored_statbadge",
  };
  const entry = {
    sceneId: "sc_1",
    paneSlot: "secondary",
    kind: "anchored_polaroid",
    prompt: "test",
  };
  const result = applyOne(vs, entry);
  assertEq(
    "polaroid entry on non-polaroid pane: no mutation",
    result,
    vs,
  );
}

// ════════════════════════════════════════════════════════════════
// 6. Source-text drift guards
// ════════════════════════════════════════════════════════════════

console.log("\n── 6. Source-text drift guards ──\n");

const pieceStoreSrc = readFileSync(
  join(repoRoot, "apps/web/src/store/piece.ts"),
  "utf8",
);

assertContains(
  "applyAssetPrompts has v0.28.0f polaroid-aware kind gate",
  pieceStoreSrc,
  "isPolaroidEntry",
);
assertContains(
  "applyAssetPrompts writes cssAnimationProps for polaroid entries",
  pieceStoreSrc,
  'entry.kind === "anchored_polaroid"',
);

const editorSrc = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/PolaroidImageEditor.tsx"),
  "utf8",
);

assertContains(
  "PolaroidImageEditor accepts imagePrompt prop",
  editorSrc,
  "imagePrompt?: string",
);
assertContains(
  "PolaroidImageEditor renders 'Generate this photo' panel",
  editorSrc,
  "Generate this photo",
);
assertContains(
  "PolaroidImageEditor renders 'Run Stage 2' hint",
  editorSrc,
  "Run Stage 2 in AssembleStep",
);
assertContains(
  "PolaroidImageEditor has Midjourney quick-link",
  editorSrc,
  "midjourney.com/imagine",
);
assertContains(
  "PolaroidImageEditor has DALL·E quick-link",
  editorSrc,
  "chatgpt.com",
);
assertContains(
  "PolaroidImageEditor has Imagen quick-link",
  editorSrc,
  "gemini.google.com",
);
assertContains(
  "PolaroidImageEditor uses copyToClipboard from shared",
  editorSrc,
  "copyToClipboard",
);

// v0.28.0r — AnchoredField (which holds the polaroid sibling-prop
// access logic) was extracted from StoryboardStep into
// components/ui/SceneCard.tsx. Search the union of both files so
// the original behavior contracts still apply.
const storyboardSrc =
  readFileSync(
    join(repoRoot, "apps/web/src/steps/StoryboardStep.tsx"),
    "utf8",
  ) +
  "\n" +
  readFileSync(
    join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
    "utf8",
  );

assertContains(
  "AnchoredField receives allProps for sibling-prop access",
  storyboardSrc,
  "allProps?: Record<string, unknown>",
);
assertContains(
  "image case reads imagePrompt from siblings",
  storyboardSrc,
  "allProps?.imagePrompt",
);

console.log(`\n${passes} pass, ${failures} fail`);
process.exit(failures === 0 ? 0 : 1);
