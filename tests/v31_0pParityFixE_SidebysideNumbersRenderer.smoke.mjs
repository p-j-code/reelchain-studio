#!/usr/bin/env node
// v0.31.0p-parity-fix-E — Smoke test for sidebyside-numbers canvas
// renderer.
//
// Static-analysis verification that the fix-E additions are in place:
//
//   1. apps/web/src/lib/cssAnimationCanvasFallback.ts contains the
//      `sidebysideNumbersRenderer` symbol and registers it in
//      ANIMATION_CANVAS_RENDERERS under the key "sidebyside-numbers".
//
//   2. The renderer reads the props the dispatcher provides:
//      tag, label, num, sub, mood, winner + the dispatcher-supplied
//      _sizeMult, _slot. These are the same prop names the
//      compositionRenderer's defaultProps + dispatcher-forwarded
//      pseudo-props use.
//
//   3. The renderer handles both moods (alert/success/neutral) and
//      the winner=true verdict overlay. The mood branching uses
//      theme.alertGlow / theme.successGlow so the legacy
//      AnimationTheme contract is honoured.
//
//   4. apps/web/src/lib/deterministicExport.ts's drawCssAnimationsDirect
//      now forwards `_slot` via `props._slot` based on
//      `pane.classList.contains("pane-secondary"/"pane-tertiary")`.
//      Without this the renderer falls back to primary timing for
//      both panes (acceptable but slightly off).
//
//   5. The v0.31.0p-parity-fix-D opacity force is still in place —
//      Fix E adds on top of Fix D, doesn't replace it. The Fix D
//      smoke still passes (run separately).
//
// What this canNOT verify:
//   - That the renderer actually renders correctly when invoked.
//     That's a visual-parity test which needs a real browser canvas
//     and a baseline image; out of scope for a Node smoke.
//   - That taint mode actually engages for the user's piece. The
//     diagnostic instrumentation patches (docs/fix-E-instrumentation.
//     patch) handle that.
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

console.log("── v0.31.0p-parity-fix-E smoke: sidebyside-numbers canvas renderer ──");

if (!fs.existsSync(FALLBACK)) {
  console.log(`  [FAIL] cssAnimationCanvasFallback.ts not found at ${FALLBACK}`);
  process.exit(1);
}
if (!fs.existsSync(DET_EXPORT)) {
  console.log(`  [FAIL] deterministicExport.ts not found at ${DET_EXPORT}`);
  process.exit(1);
}

const fallbackSrc = fs.readFileSync(FALLBACK, "utf8");
const detSrc = fs.readFileSync(DET_EXPORT, "utf8");

// ── 1. Renderer declared ─────────────────────────────────────────
check(
  "sidebysideNumbersRenderer is declared as const",
  () => /const sidebysideNumbersRenderer:\s*AnimationRenderer\s*=/.test(fallbackSrc),
  "expected `const sidebysideNumbersRenderer: AnimationRenderer = (…) => {…}` in cssAnimationCanvasFallback.ts",
);

// ── 2. Registry entry ─────────────────────────────────────────────
check(
  'ANIMATION_CANVAS_RENDERERS registers "sidebyside-numbers"',
  () => /"sidebyside-numbers":\s*sidebysideNumbersRenderer/.test(fallbackSrc),
  'expected `"sidebyside-numbers": sidebysideNumbersRenderer` in the registry block',
);

// ── 3. Reads the props the dispatcher provides ───────────────────
for (const propKey of ["tag", "label", "num", "sub", "mood", "winner"]) {
  check(
    `renderer reads props.${propKey}`,
    () => new RegExp(`props\\.${propKey}\\b`).test(fallbackSrc),
    `expected the renderer body to read props.${propKey}`,
  );
}

// ── 4. Handles mood variants ─────────────────────────────────────
check(
  'renderer branches on mood === "alert"',
  () => /mood\s*===\s*"alert"/.test(fallbackSrc),
);
check(
  'renderer branches on mood === "success"',
  () => /mood\s*===\s*"success"/.test(fallbackSrc),
);
check(
  "renderer uses theme.alertGlow for alert mood text",
  () => /theme\.alertGlow/.test(fallbackSrc),
);
check(
  "renderer uses theme.successGlow for success mood text",
  () => /theme\.successGlow/.test(fallbackSrc),
);

// ── 5. Verdict checkmark for winner ──────────────────────────────
check(
  "renderer draws ✓ verdict when winner is true",
  () => /if\s*\(winner\)/.test(fallbackSrc) && /"✓"/.test(fallbackSrc),
);

// ── 6. Slot detection via _slot ──────────────────────────────────
check(
  "renderer reads props._slot via readSlot helper",
  () => /function readSlot\b/.test(fallbackSrc) && /readSlot\(props\)/.test(fallbackSrc),
);
check(
  'renderer applies per-pane delay offsets ("secondary" → +0.15s container)',
  () => /slot\s*===\s*"secondary"\s*\?\s*0\.45\s*:\s*0\.3/.test(fallbackSrc),
);

// ── 7. Content-aware hero number sizing buckets ──────────────────
check(
  "renderer uses bucketSbsTextLength helper",
  () => /function bucketSbsTextLength\b/.test(fallbackSrc),
);
check(
  'short bucket maps to 9.0cqw, long maps to 5.0cqw, medium to 7.04cqw',
  () => /"short"\s*\?\s*9\.0/.test(fallbackSrc) && /"long"\s*\?\s*5\.0/.test(fallbackSrc) && /7\.04/.test(fallbackSrc),
);

// ── 8. Dispatcher forwards _slot prop ────────────────────────────
check(
  'drawCssAnimationsDirect dispatcher writes props._slot = "primary"',
  () => /props\._slot\s*=\s*"primary"/.test(detSrc),
);
check(
  'drawCssAnimationsDirect dispatcher writes props._slot = "secondary"',
  () => /props\._slot\s*=\s*"secondary"/.test(detSrc),
);
check(
  'drawCssAnimationsDirect dispatcher writes props._slot = "tertiary"',
  () => /props\._slot\s*=\s*"tertiary"/.test(detSrc),
);
check(
  "dispatcher detects pane-secondary via classList.contains",
  () => /classList\.contains\("pane-secondary"\)/.test(detSrc),
);

// ── 9. Fix D opacity force is preserved (sanity — Fix E does NOT
//      replace Fix D) ────────────────────────────────────────────
check(
  "Fix D KEYFRAMES_ANIMATING_OPACITY set is still declared",
  () => /const KEYFRAMES_ANIMATING_OPACITY:\s*ReadonlySet<string>/.test(detSrc),
);
check(
  "Fix D generalized force loop still iterates `originals`",
  () => /for \(const \[el, original\] of originals\)/.test(detSrc),
);

console.log();
if (failures === 0) {
  console.log("PASS — all assertions matched.");
  process.exit(0);
} else {
  console.log(`FAIL — ${failures} assertion(s) failed.`);
  process.exit(1);
}
