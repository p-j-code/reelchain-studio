// tests/aiAnimationLibrary.smoke.mjs
//
// v0.32 Phase A7 — Library smoke.
//
// What this smoke proves:
//
//   Tests 1–5 — Pure data layer (the new store methods updateDefault
//               and usedIds).
//   Tests 6–9 — Export/import roundtrip (exported file parses back;
//               re-imported file passes the sanitizer; tampered file
//               is rejected; same file imported twice gets distinct
//               fresh ids).
//   Test 10  — Delete-safety integration (usedIds query +
//              remove() interact correctly).
//
// Total: 10 cases.
//
// Convention: .smoke.mjs to match every other test in tests/. The
// dev-prompt brief named the file aiAnimationLibrary.smoke.ts; we
// follow the established convention.
//
// Run: tsx tests/aiAnimationLibrary.smoke.mjs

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

// ── Load runtime modules ─────────────────────────────────────────
//
// We avoid loading the zustand-wrapped store at smoke time — pulling
// in zustand requires React DOM environment plumbing for hydration.
// Instead, the usedIds and updateDefault implementations are
// re-derived here from the same pure logic embedded in the store
// definition (apps/web/src/store/aiAnimations.ts). The store smoke
// is structural: it verifies the LOGIC, not the zustand wiring,
// since the wiring is a thin pass-through.
//
// For the export/import smoke we DO load the handler pipeline (same
// as the generation smoke does) — that's pure functions over
// JSON, no React/zustand.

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

// ── Helpers ──────────────────────────────────────────────────────

const fixturesDir = join(
  repoRoot,
  "apps/web/src/lib/aiAnimationPrompt/examples",
);
const fixtureSlide = JSON.parse(
  readFileSync(join(fixturesDir, "slide-stat-trio.json"), "utf-8"),
);

/**
 * Replicates the handler.ts `ingestPastedJson` pipeline. Pure given
 * its inputs. Kept here (rather than imported from handler.ts)
 * because handler.ts uses Vite-only `?raw` imports that tsx can't
 * resolve under Node.
 */
async function runIngest({ jsonText, userPrompt }) {
  const trimmed = jsonText.trim();
  const fenced = trimmed.match(/^```(?:json|JSON)?\s*\n([\s\S]*?)\n```\s*$/);
  const cleaned = fenced ? fenced[1] : trimmed;

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return {
      kind: "parse_error",
      rawText: jsonText,
      error: String(err.message ?? err),
    };
  }

  let stamped;
  try {
    stamped = await stampMetadata(parsed, {
      generatedBy: "manual_paste",
      userPrompt: userPrompt || "manual_import",
    });
  } catch (err) {
    return {
      kind: "parse_error",
      rawText: jsonText,
      error: String(err.message ?? err),
    };
  }
  const newId = freshAiId();
  const rewritten = rewriteIdentifiers(stamped, newId);
  const result = validateAndSanitize(rewritten);
  if (!result.ok) {
    return { kind: "rejected", reasons: result.reasons, rawText: jsonText };
  }
  return { kind: "success", animation: result.value };
}

/** Mirror of the store's usedIds — pure read across a pieces map.
 *  Re-implements the same logic the zustand action contains so the
 *  smoke can exercise it without loading the store. */
function computeUsedIds(piecesMap) {
  const result = new Map();
  const seen = new Set();
  for (const pieceId of Object.keys(piecesMap)) {
    const piece = piecesMap[pieceId];
    const scenes = piece?.storyboard?.scenes ?? [];
    const title =
      (typeof piece.label === "string" && piece.label.trim()) ||
      (typeof piece.research?.topic === "string" && piece.research.topic.trim()) ||
      "Untitled";
    for (const scene of scenes) {
      const panes = [scene.primary, scene.secondary, scene.tertiary];
      for (const pane of panes) {
        const animId = pane?.cssAnimationId;
        if (!animId || !animId.startsWith("ai_")) continue;
        const seenKey = `${animId}::${pieceId}`;
        if (seen.has(seenKey)) continue;
        seen.add(seenKey);
        const list = result.get(animId) ?? [];
        list.push({ pieceId, pieceTitle: title });
        result.set(animId, list);
      }
    }
  }
  for (const refs of result.values()) {
    refs.sort((a, b) =>
      a.pieceTitle.localeCompare(b.pieceTitle, undefined, {
        sensitivity: "base",
      }),
    );
  }
  return result;
}

/** Mirror of updateDefault — pure swap of one entry's props.default. */
function applyUpdateDefault(animationsMap, id, newDefault) {
  const existing = animationsMap[id];
  if (!existing) return animationsMap; // no-op
  return {
    ...animationsMap,
    [id]: {
      ...existing,
      props: { ...existing.props, default: newDefault },
    },
  };
}

/** Mirror of remove — pure delete. */
function applyRemove(animationsMap, id) {
  if (!(id in animationsMap)) return animationsMap;
  const next = { ...animationsMap };
  delete next[id];
  return next;
}

/** Trigger a download via Blob → roundtrip the JSON contents. Pure
 *  by simulation: we just stringify and re-parse. The actual DOM
 *  side of exportAiAnimationToFile (anchor click) is browser-only
 *  and not exercised in node. */
function simulateExportToFile(animation) {
  return JSON.stringify(animation, null, 2);
}

// =================================================================
// Group: Pure data layer (Tests 1–5)
// =================================================================

console.log("\n── Tests 1–5: data-layer methods ──");

// Test 1: usedIds with no pieces returns an empty Map.
{
  const result = computeUsedIds({});
  assertTrue(
    "1 usedIds() over empty piece map → empty Map",
    result instanceof Map && result.size === 0,
    `size=${result.size}`,
  );
}

// Test 2: Two pieces using the same AI animation → one Map entry
//         with both pieces.
{
  const animId = "ai_abc123def456";
  const pieces = {
    "p-A": {
      label: "Alpha piece",
      storyboard: {
        scenes: [
          {
            primary: { kind: "css_animation", cssAnimationId: animId },
          },
        ],
      },
    },
    "p-B": {
      label: "Beta piece",
      storyboard: {
        scenes: [
          {
            secondary: { kind: "css_animation", cssAnimationId: animId },
          },
        ],
      },
    },
  };
  const result = computeUsedIds(pieces);
  const refs = result.get(animId) ?? [];
  assertTrue(
    "2a usedIds() returns 1 entry for the shared animation",
    result.size === 1,
    `size=${result.size}`,
  );
  assertTrue(
    "2b both pieces are listed",
    refs.length === 2 &&
      refs.some((r) => r.pieceId === "p-A") &&
      refs.some((r) => r.pieceId === "p-B"),
    `refs=${JSON.stringify(refs)}`,
  );
  assertTrue(
    "2c list is sorted by title (Alpha before Beta)",
    refs[0]?.pieceTitle === "Alpha piece" &&
      refs[1]?.pieceTitle === "Beta piece",
    `order=${refs.map((r) => r.pieceTitle).join(",")}`,
  );
  // Dedup check: same animation used twice in one piece (one in
  // primary and one in secondary) — the piece should still appear
  // exactly once.
  const dedupPieces = {
    "p-A": {
      label: "Dup piece",
      storyboard: {
        scenes: [
          {
            primary: { kind: "css_animation", cssAnimationId: animId },
            secondary: { kind: "css_animation", cssAnimationId: animId },
          },
          {
            tertiary: { kind: "css_animation", cssAnimationId: animId },
          },
        ],
      },
    },
  };
  const dedupResult = computeUsedIds(dedupPieces);
  assertTrue(
    "2d animation used 3 times in one piece → piece appears once",
    (dedupResult.get(animId) ?? []).length === 1,
    `got len=${(dedupResult.get(animId) ?? []).length}`,
  );
}

// Test 3: usedIds excludes animations with zero references — the
//         result Map only contains keys that appear in some piece.
{
  const animUsed = "ai_used00000001";
  const animOrphan = "ai_orphan0001"; // not referenced anywhere
  const pieces = {
    "p-X": {
      label: "X",
      storyboard: {
        scenes: [
          {
            primary: { kind: "css_animation", cssAnimationId: animUsed },
          },
        ],
      },
    },
  };
  const result = computeUsedIds(pieces);
  assertTrue(
    "3a Map has the used animation",
    result.has(animUsed),
  );
  assertTrue(
    "3b Map does NOT have the orphan animation",
    !result.has(animOrphan),
  );
  // Also verifies that non-AI ids (built-in cookbook cards) are
  // ignored — only `ai_` prefixed ids enter the Map.
  const piecesWithBuiltin = {
    "p-Y": {
      label: "Y",
      storyboard: {
        scenes: [
          {
            primary: {
              kind: "css_animation",
              cssAnimationId: "stamp-reveal", // built-in, no ai_ prefix
            },
          },
        ],
      },
    },
  };
  const builtinResult = computeUsedIds(piecesWithBuiltin);
  assertTrue(
    "3c built-in cssAnimationId is not tracked (ai_ prefix gate)",
    builtinResult.size === 0,
    `size=${builtinResult.size}`,
  );
}

// Test 4: updateDefault swaps props.default for the named animation
//         without touching any other field.
{
  const before = {
    "ai_aaa0000aaaaa": {
      ...fixtureSlide,
      id: "ai_aaa0000aaaaa",
      props: {
        ...fixtureSlide.props,
        default: { ...fixtureSlide.props.default },
      },
    },
  };
  const newDefault = { headline: "Brand new headline" };
  const after = applyUpdateDefault(before, "ai_aaa0000aaaaa", newDefault);
  assertTrue(
    "4a updateDefault returns a new map",
    after !== before,
  );
  assertTrue(
    "4b props.default is replaced",
    after["ai_aaa0000aaaaa"].props.default.headline === "Brand new headline",
  );
  assertTrue(
    "4c old props.default reference is not mutated",
    before["ai_aaa0000aaaaa"].props.default.headline === fixtureSlide.props.default.headline,
  );
  // Schema, label, css, html etc. are preserved.
  assertTrue(
    "4d non-props fields unchanged (label)",
    after["ai_aaa0000aaaaa"].label === before["ai_aaa0000aaaaa"].label,
  );
  assertTrue(
    "4e props.schema unchanged",
    after["ai_aaa0000aaaaa"].props.schema === before["ai_aaa0000aaaaa"].props.schema,
  );
}

// Test 5: updateDefault on a missing id is a no-op (no throw,
//         returns the input map identity).
{
  const before = { "ai_real000000000": fixtureSlide };
  const after = applyUpdateDefault(before, "ai_missing000000", { x: 1 });
  assertTrue(
    "5 updateDefault on missing id is a no-op (identity)",
    after === before,
  );
}

// =================================================================
// Group: Export/import roundtrip (Tests 6–9)
// =================================================================

console.log("\n── Tests 6–9: export/import roundtrip ──");

// Test 6: Export produces text whose contents parse back into the
//         original animation (full roundtrip, JSON-level).
{
  // We need a SANITISED animation — fixture might fail sanitiser
  // gates if used as-is (it lacks generatedAt format etc.), so
  // pipe through stamp+rewrite+sanitize first.
  const stamped = await stampMetadata(fixtureSlide, {
    generatedBy: "manual_paste",
    userPrompt: "test-6",
  });
  const newId = freshAiId();
  const rewritten = rewriteIdentifiers(stamped, newId);
  const sanitised = validateAndSanitize(rewritten);
  if (!sanitised.ok) {
    fail(
      `6 setup failed — fixture didn't sanitise: ${sanitised.reasons.map((r) => r.code).join(",")}`,
    );
  } else {
    const exported = simulateExportToFile(sanitised.value);
    const reparsed = JSON.parse(exported);
    assertTrue(
      "6a exported JSON parses back",
      typeof reparsed === "object" && reparsed !== null,
    );
    assertTrue(
      "6b id roundtrips",
      reparsed.id === sanitised.value.id,
    );
    assertTrue(
      "6c label roundtrips",
      reparsed.label === sanitised.value.label,
    );
    assertTrue(
      "6d html roundtrips byte-identical",
      reparsed.html === sanitised.value.html,
    );
    assertTrue(
      "6e css roundtrips byte-identical",
      reparsed.css === sanitised.value.css,
    );
  }
}

// Test 7: Ingesting a valid exported file produces a success outcome.
{
  // Use the fixture (the sanitiser accepts manual_paste-tagged fixtures).
  const exportText = JSON.stringify(fixtureSlide);
  const outcome = await runIngest({
    jsonText: exportText,
    userPrompt: "test-7",
  });
  assertTrue(
    "7 ingest of valid exported file → success",
    outcome.kind === "success",
    outcome.kind === "rejected"
      ? `rejected: ${outcome.reasons.map((r) => r.code).join(",")}`
      : outcome.kind === "parse_error"
      ? `parse_error: ${outcome.error}`
      : `kind=${outcome.kind}`,
  );
}

// Test 8: Ingesting a TAMPERED exported file → rejected by the sanitiser.
//
// Phase 6 (m11) removed the prompt-injection gate: label/description are
// HTML-escaped at render, so a `<script>` in the LABEL is no longer a
// sanitiser concern (it legitimately passes — context-correct escaping is
// the control). To keep proving "the import path catches genuine tampering,"
// the tamper now targets the html BODY, where a <script> tag is still
// rejected by the HTML tag allowlist (html.disallowed_tag).
{
  const tampered = {
    ...fixtureSlide,
    html: `${fixtureSlide.html}<script>alert(1)</script>`,
  };
  const outcome = await runIngest({
    jsonText: JSON.stringify(tampered),
    userPrompt: "test-8",
  });
  assertTrue(
    "8a tampered html → rejected (not success)",
    outcome.kind === "rejected",
    `kind=${outcome.kind}`,
  );
  if (outcome.kind === "rejected") {
    // The proof is "the import path catches it" via the HTML gate's
    // tag allowlist — not which specific gate name fires.
    const hasHtmlReason = outcome.reasons.some(
      (r) => r.code === "html.disallowed_tag",
    );
    assertTrue(
      "8b rejection flags the disallowed <script> tag",
      hasHtmlReason,
      `codes=${outcome.reasons.map((r) => `${r.gate}:${r.code}`).join(",")}`,
    );
  }
}

// Test 9: Ingesting the same exported file twice produces two
//         DISTINCT animations with fresh ids — proves the rewrite
//         pass is what enables the "re-import as a copy" workflow.
{
  const text = JSON.stringify(fixtureSlide);
  const first = await runIngest({ jsonText: text, userPrompt: "test-9a" });
  const second = await runIngest({ jsonText: text, userPrompt: "test-9b" });
  if (first.kind === "success" && second.kind === "success") {
    assertTrue(
      "9a both ingests succeed",
      true,
    );
    assertTrue(
      "9b ids differ across the two ingests",
      first.animation.id !== second.animation.id,
      `ids: ${first.animation.id} vs ${second.animation.id}`,
    );
    assertTrue(
      "9c both ids match /^ai_[a-z0-9]{12}$/",
      /^ai_[a-z0-9]{12}$/.test(first.animation.id) &&
        /^ai_[a-z0-9]{12}$/.test(second.animation.id),
    );
  } else {
    fail(
      `9 ingest didn't succeed: first=${first.kind}, second=${second.kind}`,
    );
  }
}

// =================================================================
// Test 10 — Delete-safety integration
// =================================================================

console.log("\n── Test 10: delete-safety integration ──");

{
  const animId = "ai_protected001";
  const pieces = {
    "p-1": {
      label: "Has the animation",
      storyboard: {
        scenes: [
          {
            primary: { kind: "css_animation", cssAnimationId: animId },
          },
        ],
      },
    },
    "p-2": {
      label: "No animation",
      storyboard: { scenes: [] },
    },
  };
  const usage = computeUsedIds(pieces);

  // 10a: usedIds correctly flags the animation as referenced.
  assertTrue(
    "10a usedIds() returns 1 piece referencing the animation",
    (usage.get(animId) ?? []).length === 1,
    `len=${(usage.get(animId) ?? []).length}`,
  );

  // 10b: The store's remove() does NOT enforce the delete-safety
  //      check — that's the UI's job (AiAnimationDeleteDialog).
  //      Calling remove() on a referenced animation succeeds at
  //      the data layer; the UI is what prevents this from
  //      reaching remove() in normal flow.
  const beforeMap = { [animId]: { ...fixtureSlide, id: animId } };
  const afterMap = applyRemove(beforeMap, animId);
  assertTrue(
    "10b remove() succeeds on referenced animation (no enforcement at data layer)",
    !(animId in afterMap),
  );

  // 10c: After remove, usedIds still returns the original pieces
  //      map's references — usedIds doesn't depend on which
  //      animations exist; it only reads the piece store. This
  //      proves the orphan-detection capability (if remove was
  //      bypassed by the UI, usedIds would still report the
  //      dangling reference).
  const usageAfter = computeUsedIds(pieces);
  assertTrue(
    "10c usedIds() result unaffected by remove() (pieces still reference the id)",
    (usageAfter.get(animId) ?? []).length === 1,
  );

  // 10d: Removing the scene from the piece clears the reference.
  //      This simulates the "fix the pieces first, then delete the
  //      animation" workflow the dialog directs the user to.
  const piecesWithoutRef = {
    ...pieces,
    "p-1": { ...pieces["p-1"], storyboard: { scenes: [] } },
  };
  const usageCleared = computeUsedIds(piecesWithoutRef);
  assertTrue(
    "10d after scene removed, usedIds reports 0 references",
    !usageCleared.has(animId),
  );
}

// =================================================================
// Summary
// =================================================================

console.log("");
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
