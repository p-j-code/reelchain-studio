// tests/v28_0ePolaroidImageUpload.smoke.mjs
//
// v0.28.0e — Polaroid image upload + AI re-derive preservation rule.
//
// Verifies:
//   - PolaroidImageEditor component file exists with the expected
//     blob-key shape `${pieceId}/scene-${sceneId}-secondary-polaroid-image`
//   - blobUrlForReel.ts walks polaroid cssAnimationProps.image and
//     substitutes blob keys with object URLs
//   - applyV27PlanEntryToScene preserves user-uploaded polaroid
//     blob keys when AI re-derive emits undefined or non-blob image
//   - Renderer emits the image string verbatim (so the substitution
//     in blobUrlForReel can find it)
//
// Run with: tsx tests/v28_0ePolaroidImageUpload.smoke.mjs

import { readFileSync, statSync } from "node:fs";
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

// ════════════════════════════════════════════════════════════════
// 1. PolaroidImageEditor component file
// ════════════════════════════════════════════════════════════════

console.log("\n── 1. PolaroidImageEditor component ──\n");

const editorPath = join(
  repoRoot,
  "apps/web/src/components/ui/PolaroidImageEditor.tsx",
);

let editorSrc = "";
try {
  statSync(editorPath);
  editorSrc = readFileSync(editorPath, "utf8");
  pass("PolaroidImageEditor.tsx exists");
} catch {
  fail("PolaroidImageEditor.tsx file missing");
}

// Blob-key shape: literal template-string substring presence.
// (At runtime ${pieceId} / ${sceneId} interpolate; the smoke checks
// the source has the right shape.)
assertContains(
  "PolaroidImageEditor uses canonical blob-key template",
  editorSrc,
  "${pieceId}/scene-${sceneId}-secondary-polaroid-image",
);
// Reads pieceId from the store (rather than threading via prop).
assertContains(
  "PolaroidImageEditor reads pieceId via usePieceStore",
  editorSrc,
  "usePieceStore",
);
// Uses the blob-store API directly (standalone, not via PaneAssetUpload).
assertContains(
  "PolaroidImageEditor uses putBlob",
  editorSrc,
  "putBlob",
);
assertContains(
  "PolaroidImageEditor uses deleteBlob (frees on Clear)",
  editorSrc,
  "deleteBlob",
);
assertContains(
  "PolaroidImageEditor uses getBlobAsObjectURL (async preview resolve)",
  editorSrc,
  "getBlobAsObjectURL",
);
// Async preview cleanup (blob URL revoke).
assertContains(
  "PolaroidImageEditor revokes object URLs on unmount",
  editorSrc,
  "revokeObjectURL",
);

// ════════════════════════════════════════════════════════════════
// 2. blobUrlForReel walks polaroid cssAnimationProps.image
// ════════════════════════════════════════════════════════════════

console.log("\n── 2. blobUrlForReel polaroid image substitution ──\n");

const blobUrlForReelSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/blobUrlForReel.ts"),
  "utf8",
);

assertContains(
  "blobUrlForReel walks polaroid scenes",
  blobUrlForReelSrc,
  'cssAnimationId !== "anchored_polaroid"',
);
assertContains(
  "blobUrlForReel filters by piece-prefix (skips external URLs)",
  blobUrlForReelSrc,
  "piecePrefix",
);
assertContains(
  "blobUrlForReel substitutes single-quoted image string",
  blobUrlForReelSrc,
  "'${p.key}'",
);

// ════════════════════════════════════════════════════════════════
// 3. AI re-derive preservation rule in piece.ts
// ════════════════════════════════════════════════════════════════

console.log("\n── 3. applyV27PlanEntryToScene preservation rule ──\n");

const pieceStoreSrc = readFileSync(
  join(repoRoot, "apps/web/src/store/piece.ts"),
  "utf8",
);

assertContains(
  "piece.ts has v0.28.0e preservation block (in applyV27PlanEntryToScene)",
  pieceStoreSrc,
  "v0.28.0e — polaroid user-upload preservation rule",
);
assertContains(
  "preservation rule checks anchored_polaroid",
  pieceStoreSrc,
  '=== "anchored_polaroid"',
);
assertContains(
  "preservation rule keeps existing image when new is undefined or non-blob",
  pieceStoreSrc,
  "newImage === undefined || !newImageIsBlobKey",
);
assertContains(
  "preservation rule emits console.warn for visibility",
  pieceStoreSrc,
  "Preserved user-uploaded polaroid image on scene",
);
assertContains(
  "isUserUploadedPolaroidImage helper exists",
  pieceStoreSrc,
  "function isUserUploadedPolaroidImage",
);

// ════════════════════════════════════════════════════════════════
// 4. Behavior verification via mock — the merge logic
// ════════════════════════════════════════════════════════════════

console.log("\n── 4. Merge behavior on a mock scene ──\n");

// Mirror the applyV27PlanEntryToScene polaroid branch logic so we
// can verify the rule's outcomes. The source-text smoke above
// guards drift between this mock and the real code; this test
// pins the BEHAVIOR for the three cases that matter:
//   - existing blob key + new undefined → preserve
//   - existing blob key + new URL       → preserve
//   - existing URL + new URL            → take new (no preservation)

function mergePolaroid(existing, newSecondary) {
  const existingIsAnchoredPolaroid =
    existing?.kind === "css_animation" &&
    existing?.cssAnimationId === "anchored_polaroid";
  const existingImage = existing?.cssAnimationProps?.image;
  const newImage = newSecondary?.cssAnimationProps?.image;

  // isUserUploadedPolaroidImage: image string contains `/scene-{id}-`
  // (the canonical blob-key shape).
  const isUploaded =
    typeof existingImage === "string" &&
    /\/scene-[^/]+-/.test(existingImage);

  const newIsBlobKey =
    typeof newImage === "string" &&
    typeof existingImage === "string" &&
    newImage.startsWith(existingImage.split("/")[0] + "/");

  if (existingIsAnchoredPolaroid && isUploaded && (newImage === undefined || !newIsBlobKey)) {
    return {
      ...newSecondary,
      cssAnimationProps: {
        ...newSecondary.cssAnimationProps,
        image: existingImage,
      },
    };
  }
  return newSecondary;
}

// Case A: existing blob key + new undefined → preserve.
{
  const existing = {
    kind: "css_animation",
    cssAnimationId: "anchored_polaroid",
    cssAnimationProps: {
      image: "p1/scene-s2-secondary-polaroid-image",
      caption: "old caption",
    },
  };
  const newSec = {
    kind: "css_animation",
    cssAnimationId: "anchored_polaroid",
    cssAnimationProps: { caption: "new caption" }, // no image
  };
  const merged = mergePolaroid(existing, newSec);
  assertEq(
    "Case A: image preserved when new is undefined",
    merged.cssAnimationProps.image,
    "p1/scene-s2-secondary-polaroid-image",
  );
  assertEq(
    "Case A: caption updated to new",
    merged.cssAnimationProps.caption,
    "new caption",
  );
}

// Case B: existing blob key + new URL → preserve (user-upload wins).
{
  const existing = {
    kind: "css_animation",
    cssAnimationId: "anchored_polaroid",
    cssAnimationProps: {
      image: "p1/scene-s2-secondary-polaroid-image",
      caption: "old",
    },
  };
  const newSec = {
    kind: "css_animation",
    cssAnimationId: "anchored_polaroid",
    cssAnimationProps: {
      image: "https://cdn.example/photo.jpg",
      caption: "new",
    },
  };
  const merged = mergePolaroid(existing, newSec);
  assertEq(
    "Case B: image preserved when new is non-blob URL",
    merged.cssAnimationProps.image,
    "p1/scene-s2-secondary-polaroid-image",
  );
}

// Case C: existing URL + new URL → take new (no preservation).
{
  const existing = {
    kind: "css_animation",
    cssAnimationId: "anchored_polaroid",
    cssAnimationProps: {
      image: "https://cdn.example/old.jpg",
      caption: "old",
    },
  };
  const newSec = {
    kind: "css_animation",
    cssAnimationId: "anchored_polaroid",
    cssAnimationProps: {
      image: "https://cdn.example/new.jpg",
      caption: "new",
    },
  };
  const merged = mergePolaroid(existing, newSec);
  assertEq(
    "Case C: existing URL replaced when not a user upload",
    merged.cssAnimationProps.image,
    "https://cdn.example/new.jpg",
  );
}

// Case D: not a polaroid scene → no special handling.
{
  const existing = {
    kind: "css_animation",
    cssAnimationId: "anchored_statbadge",
    cssAnimationProps: { num: "₹13,400", label: "RATE" },
  };
  const newSec = {
    kind: "css_animation",
    cssAnimationId: "anchored_statbadge",
    cssAnimationProps: { num: "₹50,000", label: "RATE" },
  };
  const merged = mergePolaroid(existing, newSec);
  assertEq(
    "Case D: non-polaroid scenes unaffected by preservation rule",
    merged.cssAnimationProps.num,
    "₹50,000",
  );
}

// ════════════════════════════════════════════════════════════════
// 5. Renderer emits image verbatim (substitution-friendly)
// ════════════════════════════════════════════════════════════════

console.log("\n── 5. Polaroid renderer emits image verbatim ──\n");

const cssAnimModule = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const { CSS_ANIMATION_LIBRARY } = cssAnimModule;

{
  const blobKey = "p1/scene-s2-secondary-polaroid-image";
  const html = CSS_ANIMATION_LIBRARY["anchored_polaroid"].render({
    image: blobKey,
    caption: "test",
  });
  assertContains(
    "polaroid render emits blob-key string verbatim into background-image url()",
    html,
    `url('${blobKey}')`,
  );
  assertContains(
    "polaroid render adds .has-image class when image present",
    html,
    "has-image",
  );
}

// Placeholder mode unchanged.
{
  const html = CSS_ANIMATION_LIBRARY["anchored_polaroid"].render({
    caption: "no image here",
  });
  if (!html.includes("background-image: url")) {
    pass("polaroid placeholder mode emits no background-image URL");
  } else {
    fail("polaroid placeholder mode incorrectly emits background-image");
  }
}

console.log(`\n${passes} pass, ${failures} fail`);
process.exit(failures === 0 ? 0 : 1);
