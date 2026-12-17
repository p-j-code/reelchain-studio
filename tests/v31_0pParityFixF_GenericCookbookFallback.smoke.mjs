#!/usr/bin/env node
// v0.31.0p-parity-fix-F — Smoke test for the generic cookbook
// fallback renderer.
//
// Static-analysis verification that the fix-F additions are in place:
//
//   1. apps/web/src/lib/cssAnimationCanvasFallback.ts exports
//      `genericCookbookFallback` typed as `AnimationRenderer`.
//
//   2. The fallback reads props by convention-based key names —
//      tag/eyebrow, label/headline/title/quote, stat/hero/num/amount,
//      sub/subtitle/caption, attrName/attribution, attrRole/role,
//      items/rows — so every cookbook card's schema maps onto at
//      least the visible tiers.
//
//   3. The fallback paints a mood-driven background (alert / success /
//      neutral) BEFORE the entrance fade, so even at sceneElapsed=0
//      the card is visible as a colored block.
//
//   4. apps/web/src/lib/deterministicExport.ts's drawCssAnimationsDirect
//      replaces the legacy silent-drop branch with a fallback route:
//      `recordAnimDroppedNoRenderer(animId)` + `recordAnimDrawnByFallback(animId)` +
//      `resolvedRenderer = genericCookbookFallback`, and invokes
//      `resolvedRenderer` at the same call site as the registered
//      renderers (NO `continue` after the no-renderer branch).
//
//   5. exportTrace.ts gains a `drawnByFallback` counter + a
//      `recordAnimDrawnByFallback` function and surfaces both in
//      the trace summary.
//
//   6. Fix D opacity force and Fix E sidebyside-numbers renderer
//      remain in place — Fix F adds, doesn't replace.
//
// What this canNOT verify:
//   - That the generic fallback renders correctly when invoked.
//     Visual quality is "degraded but visible" by design; visual
//     parity is not the goal.
//   - That taint mode actually engages for the user's piece. The
//     diagnostic instrumentation (docs/fix-E-instrumentation.patch)
//     handles that.
//
// Exit code: 0 on success, 1 on any failure.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const FALLBACK = path.join(
  ROOT,
  "apps",
  "web",
  "src",
  "lib",
  "cssAnimationCanvasFallback.ts",
);
const DET_EXPORT = path.join(
  ROOT,
  "apps",
  "web",
  "src",
  "lib",
  "deterministicExport.ts",
);
const TRACE = path.join(
  ROOT,
  "apps",
  "web",
  "src",
  "lib",
  "exportTrace.ts",
);

let failures = 0;
function check(name, predicate, diagnose = "") {
  let pass = false;
  try {
    pass = !!predicate();
  } catch (err) {
    pass = false;
    diagnose = `${diagnose}\n    threw: ${err && err.message}`;
  }
  const status = pass ? "PASS" : "FAIL";
  console.log(`  [${status}] ${name}`);
  if (!pass) {
    failures += 1;
    if (diagnose) console.log(`         ${diagnose}`);
  }
}

console.log("── v0.31.0p-parity-fix-F smoke: generic cookbook fallback renderer ──");

for (const [name, p] of [
  ["cssAnimationCanvasFallback.ts", FALLBACK],
  ["deterministicExport.ts", DET_EXPORT],
  ["exportTrace.ts", TRACE],
]) {
  if (!fs.existsSync(p)) {
    console.log(`  [FAIL] ${name} not found at ${p}`);
    process.exit(1);
  }
}

const fallbackSrc = fs.readFileSync(FALLBACK, "utf8");
const detSrc = fs.readFileSync(DET_EXPORT, "utf8");
const traceSrc = fs.readFileSync(TRACE, "utf8");

// ── 1. Fallback declared as named export ─────────────────────────
check(
  "genericCookbookFallback declared as exported const AnimationRenderer",
  () =>
    /export const genericCookbookFallback:\s*AnimationRenderer\s*=/.test(
      fallbackSrc,
    ),
  "expected `export const genericCookbookFallback: AnimationRenderer = (…) => {…}` in cssAnimationCanvasFallback.ts",
);

// ── 2. Convention-based prop extraction ──────────────────────────
//
// The fallback uses helper functions pickStringProp and
// pickStringListProp; verify they exist and that the renderer
// reads the conventional cookbook prop names through them.
check(
  "pickStringProp helper declared",
  () => /function pickStringProp\b/.test(fallbackSrc),
);
check(
  "pickStringListProp helper declared",
  () => /function pickStringListProp\b/.test(fallbackSrc),
);

// Tier 1 (eyebrow): tag / eyebrow / kicker
check(
  'fallback extracts eyebrow via pickStringProp(props, "tag", ...)',
  () =>
    /pickStringProp\(props,\s*"tag",\s*"eyebrow",\s*"kicker"\)/.test(
      fallbackSrc,
    ),
);
// Tier 2 (headline): label / headline / title / name / header / quote
check(
  'fallback extracts headline including "quote" key (quote-* cards)',
  () =>
    /pickStringProp\(\s*props,\s*"label",[\s\S]*?"quote"\s*,?\s*\)/.test(
      fallbackSrc,
    ),
);
// Tier 3 (hero): stat / hero / num / amount / value / price
check(
  'fallback extracts hero via stat/hero/num/amount/value/price keys',
  () =>
    /"stat"[\s,]*"hero"[\s,]*"num"[\s,]*"amount"[\s,]*"value"[\s,]*"price"/.test(
      fallbackSrc,
    ),
);
// Tier 4 (sub): sub / subtitle / caption / footnote
check(
  'fallback extracts sub via sub/subtitle/caption/footnote keys',
  () =>
    /pickStringProp\(props,\s*"sub",\s*"subtitle",\s*"caption",\s*"footnote"\)/.test(
      fallbackSrc,
    ),
);
// Attribution for quote cards
check(
  'fallback extracts attribution (attrName/attribution/author)',
  () =>
    /"attrName"[\s,]*"attribution"[\s,]*"author"/.test(fallbackSrc),
);
check(
  'fallback extracts role (attrRole/role) for quote cards',
  () =>
    /pickStringProp\(props,\s*"attrRole",\s*"role"\)/.test(fallbackSrc),
);
// Items for list cards (zstack, timeline, bullets)
check(
  'fallback extracts items array (items/rows/events/bullets)',
  () =>
    /pickStringListProp\([\s\S]*?"items"[\s\S]*?"rows"[\s\S]*?"events"[\s\S]*?"bullets"/.test(
      fallbackSrc,
    ),
);

// ── 3. Mood-driven background and glow ───────────────────────────
check(
  'paintMoodBackground helper declared',
  () => /function paintMoodBackground\b/.test(fallbackSrc),
);
check(
  'moodGlowColor helper declared',
  () => /function moodGlowColor\b/.test(fallbackSrc),
);
check(
  'fallback branches on mood === "alert"',
  () => /mood\s*===\s*"alert"/.test(fallbackSrc),
);
check(
  'fallback branches on mood === "success"',
  () => /mood\s*===\s*"success"/.test(fallbackSrc),
);
check(
  'paintMoodBackground uses dark red (#2a0a0a) for alert',
  () => /"#2a0a0a"/.test(fallbackSrc),
);
check(
  'paintMoodBackground uses dark green (#0a1f0a) for success',
  () => /"#0a1f0a"/.test(fallbackSrc),
);

// ── 4. Entrance animation ────────────────────────────────────────
//
// Background paints from frame 0 (full opacity); content fades
// in over [0.3s, 0.9s]. Match the progressOf call shape used by
// other renderers.
check(
  "fallback fades content via progressOf(sceneElapsed, 0.3, 0.6)",
  () =>
    /progressOf\(sceneElapsed,\s*0\.3,\s*0\.6\)/.test(fallbackSrc),
);
check(
  "fallback paints background BEFORE the containerOpacity gate",
  () => {
    // Find the index of paintMoodBackground call inside the renderer
    // and the index of the early-return on containerOpacity. The
    // background call must precede the gate so an opacity-zero
    // moment still shows a colored block.
    const fnStart = fallbackSrc.indexOf(
      "export const genericCookbookFallback",
    );
    if (fnStart < 0) return false;
    // Search the function body up to the closing `};`.
    const fnTail = fallbackSrc.indexOf("\n};", fnStart);
    const fnBody = fallbackSrc.slice(fnStart, fnTail);
    const bgCallIdx = fnBody.indexOf("paintMoodBackground(ctx, rect, mood, theme)");
    const gateIdx = fnBody.indexOf("if (containerOpacity <= 0)");
    return bgCallIdx >= 0 && gateIdx >= 0 && bgCallIdx < gateIdx;
  },
);

// ── 5. Dispatcher routes missing renderer through the fallback ──
check(
  "dispatcher imports genericCookbookFallback",
  () =>
    /import \{[\s\S]*?genericCookbookFallback[\s\S]*?\} from "\.\/cssAnimationCanvasFallback\.ts"/.test(
      detSrc,
    ),
);
check(
  "dispatcher records both droppedNoRenderer AND drawnByFallback for unknown animIds",
  () => {
    // Inside the `if (!renderer)` branch we expect BOTH calls
    // followed by an assignment of resolvedRenderer to the
    // generic fallback (no early `continue`).
    const branchStart = detSrc.indexOf("if (!renderer) {");
    if (branchStart < 0) return false;
    const branchEnd = detSrc.indexOf("} else {", branchStart);
    if (branchEnd < 0) return false;
    const branchBody = detSrc.slice(branchStart, branchEnd);
    return (
      /recordAnimDroppedNoRenderer\(animId\)/.test(branchBody) &&
      /recordAnimDrawnByFallback\(animId\)/.test(branchBody) &&
      /resolvedRenderer\s*=\s*genericCookbookFallback/.test(branchBody) &&
      !/\bcontinue\b/.test(branchBody)
    );
  },
  "the if(!renderer) branch must record BOTH counters, set resolvedRenderer = genericCookbookFallback, and NOT continue",
);
check(
  "dispatcher invokes resolvedRenderer (not renderer) at the draw site",
  () =>
    /resolvedRenderer\(ctx,\s*rect,\s*props,\s*sceneElapsed,\s*themeTokens\)/.test(
      detSrc,
    ),
);

// ── 6. exportTrace.ts: fallback counter API ──────────────────────
check(
  "exportTrace adds drawnByFallback to TraceCounters interface",
  () =>
    /drawnByFallback:\s*Map<string,\s*number>/.test(traceSrc),
);
check(
  "exportTrace adds drawnByFallback to TraceSummary interface",
  () =>
    /drawnByFallback:\s*Record<string,\s*number>/.test(traceSrc),
);
check(
  "exportTrace exports recordAnimDrawnByFallback",
  () =>
    /export function recordAnimDrawnByFallback\(animId:\s*string\)/.test(
      traceSrc,
    ),
);
check(
  "makeFreshCounters initializes drawnByFallback as empty Map",
  () => {
    // Look for the new field in makeFreshCounters's return object.
    const mkStart = traceSrc.indexOf("function makeFreshCounters");
    if (mkStart < 0) return false;
    const mkEnd = traceSrc.indexOf("}\n}", mkStart);
    const body = traceSrc.slice(mkStart, mkEnd + 3);
    return /drawnByFallback:\s*new Map\(\)/.test(body);
  },
);
check(
  "getTraceSummary copies counters.drawnByFallback into the summary",
  () =>
    /for \(const \[k, v\] of counters\.drawnByFallback\) drawnByFallback\[k\] = v/.test(
      traceSrc,
    ),
);
check(
  "printTraceSummary's noteworthy condition includes drawnByFallback",
  () => {
    // Search the noteworthy expression. Must include all three
    // event types so a fallback-only export still prints the summary.
    const m = traceSrc.match(/const noteworthy =[\s\S]{0,400};/);
    if (!m) return false;
    return /drawnByFallback/.test(m[0]);
  },
);

// ── 7. Fix D + Fix E still in place (Fix F adds, doesn't replace) ─
check(
  "Fix D KEYFRAMES_ANIMATING_OPACITY set is still declared",
  () =>
    /const KEYFRAMES_ANIMATING_OPACITY:\s*ReadonlySet<string>/.test(
      detSrc,
    ),
);
check(
  "Fix D generalized force loop still iterates `originals`",
  () => /for \(const \[el, original\] of originals\)/.test(detSrc),
);
check(
  "Fix E sidebysideNumbersRenderer is still declared",
  () =>
    /const sidebysideNumbersRenderer:\s*AnimationRenderer\s*=/.test(
      fallbackSrc,
    ),
);
check(
  'Fix E registry entry for "sidebyside-numbers" is preserved',
  () => /"sidebyside-numbers":\s*sidebysideNumbersRenderer/.test(fallbackSrc),
);
check(
  "Fix E dispatcher writes props._slot is preserved",
  () => /props\._slot\s*=\s*"primary"/.test(detSrc),
);

// ── 8. Fix-F semantics on counter pair ───────────────────────────
//
// Post-fix-F, every animId that triggers `recordAnimDroppedNoRenderer`
// ALSO triggers `recordAnimDrawnByFallback` (because the fallback
// always runs in that branch — there's no `continue`). Verify by
// counting call sites and ensuring they're paired inside the
// same branch.
check(
  'recordAnimDroppedNoRenderer is called exactly once in the dispatcher',
  () => {
    const matches = detSrc.match(/recordAnimDroppedNoRenderer\(/g) || [];
    // 1 in imports doesn't count (it's an identifier reference in the
    // import statement, but the regex above with `(` excludes it).
    return matches.length === 1;
  },
);
check(
  'recordAnimDrawnByFallback is called exactly once in the dispatcher',
  () => {
    const matches = detSrc.match(/recordAnimDrawnByFallback\(/g) || [];
    return matches.length === 1;
  },
);

console.log();
if (failures === 0) {
  console.log("PASS — all assertions matched.");
  process.exit(0);
} else {
  console.log(`FAIL — ${failures} assertion(s) failed.`);
  process.exit(1);
}
