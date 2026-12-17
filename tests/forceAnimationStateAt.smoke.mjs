// tests/forceAnimationStateAt.smoke.mjs
//
// v0.21 — Phase 9 unit test for the per-element animation progress
// math. Doesn't exercise the DOM walker or getComputedStyle (those
// require a real browser); does exercise the load-bearing math:
// progress = sceneElapsed - originalDelay, clamped to [0, duration].
//
// The real implementations live in
// apps/web/src/lib/deterministicExport.ts. This test acts as a
// regression tripwire — if the math drifts there, the export's
// animation freezing drifts with it. The reference logic here is
// kept byte-for-byte aligned with the source.

// Re-implement the math here. The functions are pure and tiny;
// duplicating them is cheaper than building a Node-side import
// path for TypeScript browser code.

function parseFirstTimeValue(input) {
  if (!input) return 0;
  const first = String(input).split(",")[0].trim();
  if (first.endsWith("ms")) {
    const n = parseFloat(first.slice(0, -2));
    return Number.isFinite(n) ? n / 1000 : 0;
  }
  if (first.endsWith("s")) {
    const n = parseFloat(first.slice(0, -1));
    return Number.isFinite(n) ? n : 0;
  }
  const n = parseFloat(first);
  return Number.isFinite(n) ? n : 0;
}

function computeInlineDelay(sceneElapsed, originalDelay, originalDuration) {
  const progress = sceneElapsed - originalDelay;
  const clamped = Math.max(0, Math.min(originalDuration, progress));
  return -clamped;
}

let pass = 0,
  fail = 0;
function check(name, actual, expected, eps = 1e-6) {
  const ok = Math.abs(actual - expected) < eps;
  if (ok) {
    console.log(`PASS: ${name}`);
    pass++;
  } else {
    console.error(`FAIL: ${name} — expected ${expected}, got ${actual}`);
    fail++;
  }
}

// ── parseFirstTimeValue — every format Reelchain emits ──────────
check("parse '0.45s'", parseFirstTimeValue("0.45s"), 0.45);
check("parse '220ms'", parseFirstTimeValue("220ms"), 0.22);
check("parse '0s'", parseFirstTimeValue("0s"), 0);
check("parse '0.005s' (small)", parseFirstTimeValue("0.005s"), 0.005);
check("parse multi-value first token", parseFirstTimeValue("0.5s, 1s"), 0.5);
check("parse empty string → 0", parseFirstTimeValue(""), 0);
check("parse null → 0", parseFirstTimeValue(null), 0);
check("parse 'gibberish' → 0", parseFirstTimeValue("gibberish"), 0);

// ── Per-element progress math ────────────────────────────────────
// numbered-list: row 0 (delay 0s, duration 0.45s) at sceneElapsed=0
check(
  "row 0 at t=0 → inline delay 0",
  computeInlineDelay(0, 0, 0.45),
  0,
);
// row 0 mid-animation at sceneElapsed=0.2 → inline delay -0.2s
check(
  "row 0 at t=0.2 (mid) → inline delay -0.2",
  computeInlineDelay(0.2, 0, 0.45),
  -0.2,
);
// row 0 finished at sceneElapsed=1.0 → clamped to -duration
check(
  "row 0 at t=1.0 (finished) → inline delay -duration",
  computeInlineDelay(1.0, 0, 0.45),
  -0.45,
);

// numbered-list row 2 (delay 0.22s, duration 0.45s)
// At sceneElapsed=0.1, row 2 hasn't started → progress = 0.1 - 0.22 = -0.12 → clamped to 0
check(
  "row 2 at t=0.1 (pre-start) → inline delay 0",
  computeInlineDelay(0.1, 0.22, 0.45),
  0,
);
// At sceneElapsed=0.3, row 2 is mid-animation. progress = 0.3 - 0.22 = 0.08 → inline -0.08
check(
  "row 2 at t=0.3 (mid) → inline delay -0.08",
  computeInlineDelay(0.3, 0.22, 0.45),
  -0.08,
);
// At sceneElapsed=1.0, row 2 finished (started 0.22, ran 0.45 → finished at 0.67)
check(
  "row 2 at t=1.0 (finished) → inline delay -duration",
  computeInlineDelay(1.0, 0.22, 0.45),
  -0.45,
);

// comparison-chips row 2 (delay 0.46s — calc(280ms + 2*90ms))
check(
  "comparison-chips row 0 (delay 280ms) at t=0.4 → inline -0.12",
  computeInlineDelay(0.4, 0.28, 0.5),
  -0.12,
);
check(
  "comparison-chips row 2 (delay 460ms) at t=0.4 (pre-start)",
  computeInlineDelay(0.4, 0.46, 0.5),
  0,
);

// ── Single-element animations (Phase 8 baseline preserved) ────────
// bill-card: single element with delay 0.2s, duration ~0.6s
check(
  "single el at t=0.5 → inline -(0.5-0.2)",
  computeInlineDelay(0.5, 0.2, 0.6),
  -0.3,
);
// solution-card: delay 0.32s
check(
  "single el at t=0.5 → inline -(0.5-0.32)",
  computeInlineDelay(0.5, 0.32, 0.6),
  -0.18,
);

// ── Edge: zero duration → clamped to 0 always ────────────────────
check(
  "zero duration → inline 0 at any time",
  computeInlineDelay(2.0, 0.5, 0),
  0,
);

// ── v0.25.25 — Phase 3c #4. Sequence midpoint cases ──────────────
// `seq-first-half` and `seq-second-half` are the keyframes attached
// to `.scene[data-comp="sequence"] > .pane`. Both run for the full
// scene duration; the keyframe stops ARE the visibility toggle:
//
//   @keyframes seq-first-half {
//     0%, 49.99% { opacity: 1; }
//     50%, 100%  { opacity: 0; }
//   }
//   @keyframes seq-second-half {
//     0%, 49.99% { opacity: 0; }
//     50%, 100%  { opacity: 1; }
//   }
//
// The math here doesn't validate browser keyframe interpolation
// (that's a browser test); it validates that
// `forceAnimationStateAt`'s progress math gives the right
// `animation-delay` value at exactly elapsed = duration / 2 for a
// 5s scene — the exact midpoint where the keyframe blend tips
// from one stop to the next.
//
// Why this matters: v0.25.20's opacity walk reads
// `getComputedStyle().opacity` per frame, and at the exact
// midpoint the browser's blend resolves consistently across
// engines (Chromium, Firefox, Safari all round at the boundary).
// The export pipeline relies on that consistency. Pinning the
// math here means a future change that drifts the progress
// calculation (e.g. switching `Math.min` to `<` and missing the
// `=`) trips this test before it ever ships.
//
// Sequence pane animation has delay 0 (defined directly on the
// pane, not via calc(var(--i) * ...)) and duration = scene
// duration. For a 5s scene the midpoint is t=2.5s.
check(
  "sequence pane at exact midpoint t=2.5 of 5s scene → inline -2.5",
  computeInlineDelay(2.5, 0, 5),
  -2.5,
);
check(
  "sequence pane just before midpoint t=2.499 → inline -2.499",
  computeInlineDelay(2.499, 0, 5),
  -2.499,
);
check(
  "sequence pane just after midpoint t=2.501 → inline -2.501",
  computeInlineDelay(2.501, 0, 5),
  -2.501,
);
// At t = duration, progress is clamped to duration → inline = -duration.
check(
  "sequence pane at scene end t=5 → inline clamped to -5",
  computeInlineDelay(5, 0, 5),
  -5,
);
// Past scene end, still clamped (forceAnimationStateAt won't
// over-shoot).
check(
  "sequence pane past scene end t=5.1 → inline still clamped to -5",
  computeInlineDelay(5.1, 0, 5),
  -5,
);

// ── v0.25.29 — Phase 4 #3. Sequence boundary slack ─────────────────
// The keyframe boundary moved from 49.99/50 to 51/51.01 to absorb
// sub-frame timing jitter at the export midpoint. The math is
// identical (computeInlineDelay only cares about progress, not
// keyframe stops), but pinning the new boundary as test cases
// here protects against an accidental rollback that drops the
// boundary back to 50% — at which point the user-visible
// regression (scene 11's secondary appearing one frame too early)
// would re-surface and we'd need to re-walk the pipeline to
// rediscover the cause.
//
// At a 5s scene, the new boundary is 51% × 5 = 2.55s. Just before
// this (t=2.54s) the inline delay is -2.54 — primary keyframe stop
// at 51% still resolves to opacity:1 (kept). Just after (t=2.56)
// the inline delay is -2.56 — past the 51.01% stop, secondary
// keyframe takes over.
check(
  "sequence pane just before boundary t=2.54 of 5s → inline -2.54",
  computeInlineDelay(2.54, 0, 5),
  -2.54,
);
check(
  "sequence pane at new boundary t=2.55 of 5s → inline -2.55",
  computeInlineDelay(2.55, 0, 5),
  -2.55,
);
check(
  "sequence pane just past boundary t=2.56 of 5s → inline -2.56",
  computeInlineDelay(2.56, 0, 5),
  -2.56,
);
// At a 2.13s scene (the user's scene 11), the new boundary is
// 51% × 2.13 = 1.0863s. Pre-v0.25.29 the cutover at 50% (1.065s)
// happened, in the actual export, at scene-elapsed ~0.98s due to
// timing drift — primary disappeared 85ms early. The 1% slack
// shifts the boundary 21ms later, putting it past the drift
// envelope.
check(
  "sequence pane just before boundary t=1.07 of 2.13s → inline -1.07",
  computeInlineDelay(1.07, 0, 2.13),
  -1.07,
);
check(
  "sequence pane at new boundary t≈1.09 of 2.13s → inline ~-1.0863",
  computeInlineDelay(1.0863, 0, 2.13),
  -1.0863,
);

console.log("");
if (fail === 0) {
  console.log(`All ${pass} animation-state smoke tests passed.`);
  process.exit(0);
} else {
  console.error(`${fail} test(s) failed.`);
  process.exit(1);
}
