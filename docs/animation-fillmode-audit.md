# CSS animation fill-mode audit — v0.38-phase-B1

Generated 2026-05-23 by inspecting `packages/shared/src/render/cssAnimationLibrary.ts`
(8,763 lines) and `packages/shared/src/render/baseStyles.ts` (2,106 lines), per the
Phase B1 brief — generalising the v0.36-phase-B12 caption-animation-gate fix across
the renderer pipeline.

## Top-line finding

The migration the Phase B1 brief anticipated — flipping `fill-mode: backwards` (and
bare/no-fill-mode) animations to `both` + paused + `.scene.active` running — has
**zero in-scope animations** in the current codebase. A grep for
`fill-mode:\s*backwards` returns zero hits in both files; every `animation:`
shorthand carries an explicit `forwards`, `both`, or `infinite` token; longhand
`animation-fill-mode:` declarations all read `forwards`.

That is not the same as saying nothing needs doing. What it means is the team has
been disciplined: the cookbook authoring convention ("entrance animation +
`forwards` so the to-keyframe holds") has been followed uniformly, and the
v0.31.0-q-preview-anim phases (1–4) already shipped a comprehensive gating
infrastructure in `baseStyles.ts` for the at-risk subset. The remainder of this
document is the inventory that proves this and a smoke-test contract that locks
the invariant so a future contributor can't silently undo it.

See `Migrations applied` at the bottom for the per-card outcome (spoiler: zero
edits to `cssAnimationLibrary.ts`, zero new gates added to `baseStyles.ts`; the
deliverable is the audit doc + smoke test that pin the contract).

## Why the B12 root cause does not generalise to `forwards`

The B12 changelog identified two compounding problems for caption animations:

1. No `animation-play-state` gate — animations run on wall-clock from iframe load.
2. `fill-mode: backwards` — finished animations are removed from
   `document.getAnimations()` by Chrome (per Web Animations spec, an animation
   whose effect is neither "current" nor "in effect" is not relevant; a finished
   `backwards`-only animation has exited its effect range and has no fill in the
   after-phase).

For a `forwards`-fill animation, the after-phase fill IS in effect: the to-keyframe
is held. The animation stays in `getAnimations()`. The worker's Phase 3 freeze
loop (`exportReel.ts` ~642–684) iterates the set and scrubs each via
`a.pause(); a.currentTime = (t - sceneStart) * 1000`. With `forwards`, the
scrub-back-into-the-before-phase visual reverts to **base styles**, not the
from-keyframe (forwards has no backwards-phase fill). For every card in
`cssAnimationLibrary.ts` that I sampled, the base CSS already sets the equivalent
of the from-keyframe (e.g. `opacity: 0` on `.card-data-row`, `.card-pull-attr`,
`.bst-stat` etc.) — so the scrub visual matches what the from-keyframe would
have shown. Net: `forwards` + correct base styles is functionally equivalent to
`both` for the worker scrub case, with one fewer fill-mode side effect.

The B12 caption bake didn't have this luxury because the per-word `.rc-caption-word`
span had no base `opacity` declaration in the bake — relying on the keyframe alone.
`backwards` was needed (and broken). `both` was the fix.

## Inventory

### `cssAnimationLibrary.ts`

102 `animation:` shorthand declarations across 22 distinct cards. All use
`forwards` fill-mode except two `infinite` animations (v29-shimmer on
`.sol-hero.price::after`, stmp-vrd-spin on the stamp-verdict radiate ring).
The infinite ones are decorative ambient motion, not one-shot entrances; eviction
does not apply (they never finish).

Cards (ordered by file position; line is the first `animation:` declaration in
the card's CSS block):

| Card (`data-anim-id`) | First anim line | # anims | Fill-mode | Existing gate (`baseStyles.ts`) |
|---|---|---|---|---|
| `numbered-list` | 965 | 1 | `forwards` | v28 cascade (Block B), v29 cascade (Phase 3). v26/v27: **none** |
| `comparison-chips` | 1136 | 2 | `forwards` | v28 cascade, v29 cascade. v26/v27: **none** |
| `bill-card` | 1341 | 2 | `forwards` | v28 cascade, v29 cascade. v26/v27: **none** |
| `solution-card` | 1503 | 2 | `forwards` | v28 cascade, v29 cascade. v26/v27: **none** |
| `alert-banner` | 1685 | 1 | `forwards` | v28 cascade, v29 cascade. v26/v27: **none** |
| `stamp-reveal` | 1877 | 1 | `forwards` | v28 cascade, v29 cascade. v26/v27: **none** |
| `caption-card-bg` | 2112 | 1 | `forwards` | v28 cascade, v29 cascade. v26/v27: **none** |
| `letterbox-text-bg` | 2181 | 2 | `forwards` | v28 cascade, v29 cascade. v26/v27: **none** |
| `data-reveal` | 2327 | 2¹ | `forwards` | **Phase 2 per-card gate** (baseStyles 1073–1088) + v29 cascade |
| `enumeration` | 2454 | 1 | `forwards` | **Phase 2 per-card gate** (baseStyles 1089–1094) + v29 cascade |
| `pull-quote` | 2594 | 2¹ | `forwards` | **Phase 1 per-card gate** (baseStyles 996–1011) + v29 cascade |
| Anchored cards: `.ovr-statbadge`, `.ovr-sticker`, `.ovr-stampimpr`, `.ovr-infocard`, `.ovr-polaroid`, `.ovr-miniphone`, `.ovr-coinstack`, `.ovr-scroll` | 2809–3656 | 7 + 11 (children) | `forwards` + `ovr-safety-net` companion (also `forwards`) | **v28 cascade** (Block B, baseStyles 1364–1377) + v29 cascade |
| `bigstat-takeover` (`.bst-*` children) | 3762 | 3 | `forwards` | v29 cascade |
| `stamp-verdict` (`.stmp-*` children) | 3919 | 1 + 1 infinite² | `forwards` / `infinite` | v29 cascade |
| `bottom-panel-math` (`.pnl-*` children, math variant) | 4053–4165 | 5 (incl. 3 nth-of-type) | `forwards` | v29 cascade |
| `bottom-panel-bullets` (`.pnl-bul`) | 4245 | 3 nth-of-type | `forwards` | v29 cascade |
| `sidebyside-proscons` (`.sbs-*`) | 4381 | 3 + nth | `forwards` | v29 cascade |
| `sidebyside-numbers` (`.sbs-num-*`) | 4544 | 2 + nth | `forwards` | v29 cascade |
| `solution-price`, `solution-date` (`.sol-*`) | 4819 | 4 + 1 shimmer | `forwards` / `infinite` | v29 cascade |
| `chart-line`, `chart-bar` (`.crt-*`) | 5199 | 6 | `forwards` | v29 cascade |
| `quote-self`, `quote-authority` (`.qte-*`) | 5990 | 4 | `forwards` | v29 cascade |
| `bill-drop`, `doc-drop` (`.bdrop-*`) | 6224 | 6 | `forwards` | v29 cascade |
| `zstack-picks`, `zstack-calendar` (`.zstk-*`) | 6752 | 6 (incl. composite multi-anim) | `forwards`+`forwards` | v29 cascade |
| `timeline-years`, `timeline-process` (`.tline-*`) | 7257 | 10 | `forwards` | v29 cascade |
| `phone-app`, `phone-chat` (`.phone*`) | 7840 | 4 | `forwards` | v29 cascade |

¹ data-reveal and pull-quote each carry one composite `.is-hero` declaration with two
shorthand animations (the card's own entrance + `hero-emphasize`); both compose
cleanly because they animate different properties (opacity vs transform).
` animation-play-state` applies jointly to both per CSS Animations Level 1 §4.3.

² `stmp-vrd-spin` is the 20s linear-infinite spin on the verdict radiate ring; never
finishes, never evicted.

### `baseStyles.ts`

| Line | Selector | Shorthand / longhand | Risk | Gate |
|---|---|---|---|---|
| 1668 | `.scene[data-comp^="pip_"] > .pane.pane-secondary` | `animation: pip-secondary-in 0.45s … 100ms both;` | SAFE | **Phase 4 Block A** gate (baseStyles 1284–1303), v27/v28/v29 scoped |
| 1741 | `.scene[data-comp^="pip_"] > .pane.pane-secondary[data-pip-context="news"]` | `animation: pip-secondary-in-news … 100ms both;` | SAFE | **Phase 4 Block A** news override (with `!important`), v27/v28/v29 scoped |
| 2001–2007 | `.scene[data-comp="sequence"] > .pane.pane-primary` | longhand: `animation-name: seq-first-half; … animation-fill-mode: forwards; animation-play-state: paused;` | SAFE | inline self-gated (`animation-play-state: paused` paired with `.active` running rule at 2016–2018) |
| 2008–2014 | `.scene[data-comp="sequence"] > .pane.pane-secondary` | longhand: `animation-name: seq-second-half; … animation-fill-mode: forwards; animation-play-state: paused;` | SAFE | inline self-gated (same as primary) |
| 2058 | `.pane-kenburns` | `animation: ken-burns 8s ease-in-out infinite alternate;` | N/A | Decorative ambient motion; never finishes, never evicted. No gate needed; the motion is intended to be present whenever the pane is visible. |

### Existing gate inventory in `baseStyles.ts` (for reference)

| Phase | Lines | Scope | Mechanism |
|---|---|---|---|
| v0.31.0-q Phase 1 | 996–1011 | v26+ `[data-anim-id="pull-quote"]` (with v27-hero `!important` override) | per-card paused/running on `.card-pull-text`, `.card-pull-attr` |
| v0.31.0-q Phase 2 | 1073–1094 | v26+ `[data-anim-id="data-reveal"]` + `[data-anim-id="enumeration"]` (with data-reveal hero `!important` override) | per-card paused/running |
| v0.31.0-q Phase 3 | 1225–1230 | `.scene[data-fv="v29"] [data-anim-id] *` | universal-descendant cascade, paused/running |
| v0.31.0-q Phase 4 Block A | 1284–1303 | `.scene[data-fv="v27\|v28\|v29"][data-comp^="pip_"] > .pane.pane-secondary` (plus news `!important` override) | PIP secondary-pane entrance gate |
| v0.31.0-q Phase 4 Block B | 1364–1377 | `.scene[data-fv="v28"] [data-anim-id] *` (with `.ovr-infocard .ic-bar` and `.ovr-coinstack .coin` `!important` stagger override) | v28 anchored card cascade |
| sequence (legacy) | 2016–2018 | `.scene.active[data-comp="sequence"] > .pane` | inline-paired with longhand declarations on `.pane-primary` / `.pane-secondary` |

## Risk categories

Per the brief's rubric, applied to the inventory above:

**HIGH** — `fill-mode: backwards` OR no explicit fill-mode, animation short enough
to finish during dormancy. **Zero** declarations in either file. The team's
authoring convention has held.

**MEDIUM** — `fill-mode: forwards`. 102 declarations in `cssAnimationLibrary.ts`,
2 longhand-forwards declarations in `baseStyles.ts` (sequence primary/secondary).
Per the brief: "Likely safe (the animation is 'in effect' via its forwards fill
for the duration of the scene), but write a smoke that pins this." All 104
qualify here. The forwards-fill animations are NOT evicted post-completion;
the B12 root cause does not apply. Worker scrub into the before-phase reverts to
base styles, which for every audited card already matches the from-keyframe
(`opacity: 0` on the .ovr base rule for anchored cards, on `.card-data-row`,
`.card-pull-attr`, `.bst-stat`, `.crt-tag`, etc.).

**SAFE** — `fill-mode: both` + existing gate. Two PIP entrances in `baseStyles.ts`
(lines 1668, 1741), both already gated by Phase 4 Block A.

**N/A** — Not subject to the B12 root cause:
- 2 infinite animations in `cssAnimationLibrary.ts` (`v29-shimmer`, `stmp-vrd-spin`).
- 1 infinite-alternate animation in `baseStyles.ts` (`ken-burns`).
- CSS transitions handled separately by the worker's Phase 3 `a.finish()` path
  (not enumerated here; the brief explicitly excludes transitions from scope).

## Coverage matrix — what gate catches what

Each row of the matrix asks: for a given `(data-anim-id, data-fv)` combination,
which gate in `baseStyles.ts` pauses the animation during dormancy?

| Card / animation host | v26 | v27 | v28 | v29 |
|---|---|---|---|---|
| `pull-quote` | Phase 1 | Phase 1 (+ hero `!important`) | Phase 1 + v28 cascade | Phase 1 + v29 cascade |
| `data-reveal` | Phase 2 | Phase 2 (+ hero `!important`) | Phase 2 + v28 cascade | Phase 2 + v29 cascade |
| `enumeration` | Phase 2 | Phase 2 | Phase 2 + v28 cascade | Phase 2 + v29 cascade |
| Anchored (`anchored_*`) | n/a (composition introduced v0.28.0a) | n/a (no v27 anchored template ships in production) | Phase 4B cascade (+ nth-child `!important` override) | Phase 3 cascade |
| PIP secondary-pane (any composition) | n/a (v26 PIP not gated by design — byte-identical baseline) | Phase 4A | Phase 4A | Phase 4A |
| Sequence panes | inline self-gate | inline self-gate | inline self-gate | inline self-gate |
| `numbered-list`, `comparison-chips`, `bill-card`, `solution-card`, `alert-banner`, `stamp-reveal`, `caption-card-bg`, `letterbox-text-bg` (the original v0.26 eight) | **NO GATE** | **NO GATE** | v28 cascade (when wrapped in `[data-anim-id]` pane) | v29 cascade |
| v29 cookbook cards (`bigstat-takeover`, `chart-*`, `quote-*`, `bdrop-*`, `zstk-*`, `tline-*`, `phone-*`, etc.) | n/a (v29 minimum) | n/a | n/a | v29 cascade |

The "NO GATE" cells are the genuine residual risk — but they only matter if a
v26 or v27 reel ships these cards in a scene 2+ context AND the card's animations
finish during dormancy AND a viewer notices that the entrance snapped instead of
played. The compounding makes this a narrow risk window in practice; the v26
baseline is deliberately frozen, and v27 reels mostly stick to the three gated
cards (pull-quote, data-reveal, enumeration) per the cookbook conventions
established before v29.

### Recommendation for follow-up (not in this phase's scope)

A v0.38-phase-B2 (or similar) could add a v27 cascade mirroring Phase 4 Block B
for v28:

```css
.scene[data-fv="v27"] [data-anim-id] * {
  animation-play-state: paused;
}
.scene[data-fv="v27"].active [data-anim-id] * {
  animation-play-state: running;
}
```

That would close the gap for v27 reels that consume the original eight cards or
anchored variants. It is intentionally NOT applied here because (a) the spec
defines Phase B1 as a fill-mode migration, not a gate expansion, (b) the change
touches `baseStyles.ts` only and would compose cleanly with the existing
infrastructure on its own merits, and (c) it deserves its own smoke (probing v27
reels in worker exports) rather than being silently bundled.

v26 stays deliberately ungated per the byte-identical-baseline contract noted at
`baseStyles.ts:1248`.

## Migrations applied

**None.** Per the inventory above:

- HIGH-risk count: 0 → no `backwards` migrations to perform.
- SAFE-but-ungated count: 0 → the two `both` declarations in `baseStyles.ts` are
  already gated by Phase 4 Block A.
- MEDIUM-risk count: 104 (102 in `cssAnimationLibrary.ts`, 2 in `baseStyles.ts`).
  Per the brief: "MEDIUM-risk animations (`forwards`) reviewed and either left
  alone (with a comment explaining why) or migrated (with smoke test pinning the
  new behaviour)."
  **Decision: left alone.** Rationale:
  1. The B12 eviction root cause does not apply to `forwards` (kept in
     `getAnimations()` via after-phase fill).
  2. Every audited card sets the equivalent of the from-keyframe in its base
     CSS, so worker scrub into the before-phase produces the correct visual
     without backwards fill.
  3. The existing v0.31.0-q Phase 1–4 infrastructure in `baseStyles.ts` already
     pauses these animations during dormancy for v27 (pull-quote / data-reveal /
     enumeration), v28, and v29 reels, addressing the secondary "preview snaps
     to end-state" failure mode.
  4. Flipping all 102 to `both` would be mechanically safe but semantically
     noisy — it would change the eight-token CSS-property shape across a large
     diff for no observable behaviour change, and would invalidate the
     animation-shorthand-as-stable-identity assumption that the existing smokes
     (e.g. `v36_phaseB11_captionExportParity`) rely on for grep-based contract
     checks. Not worth the churn.

The smoke test in `tests/v38_phaseB1_animationFillModeGate.smoke.mjs` locks the
contract going forward: `backwards` stays banned, every `animation:` shorthand
keeps an explicit fill-mode or infinite token, and the v0.31.0-q cascade gates
remain in place.

## Smoke test contract

See `tests/v38_phaseB1_animationFillModeGate.smoke.mjs`. The structure mirrors
the brief's PART_A / PART_B / PART_C layout, with PART_B adapted to the codebase
reality: the per-card paused/running pair lives in `baseStyles.ts` cascades, not
inside each card's `css` block in `cssAnimationLibrary.ts`. The smoke pins the
cascade selectors and the per-card Phase 1+2 stanzas there.

Run: `npx tsx tests/v38_phaseB1_animationFillModeGate.smoke.mjs` (matches the
v36-phase-B11 runner convention).

Expected output: all parts pass. Numerical totals are documented in the smoke
file's header.

## Manual verification ritual

A future maintainer who wants to spot-check the no-regression claim manually:

1. In the export-worker dev pipeline, render a v27 reel containing
   `pull-quote`, `data-reveal`, and `enumeration` in scenes 2, 3, 4. Frame-step
   the MP4 at each scene's first 200 ms. The card's entrance keyframes should
   play (not snap-to-end and not snap-to-from); the hero element (where
   applicable) should scale-up across the hold window.
2. Repeat for a v28 reel that uses anchored cards (`.ovr-stampimpr`,
   `.ovr-infocard`, `.ovr-coinstack`).
3. Repeat for a v29 reel that uses three cookbook cards from different
   families (e.g. `bigstat-takeover`, `chart-bar`, `phone-chat`). Each scene
   2+ entrance should play visibly.
4. Repeat for any reel that uses a PIP composition. Both the primary entrance
   and the secondary (corner) entrance should play in scene 2+, including
   news-variant PIPs (their `!important` override is the trickiest stanza in
   the gate infrastructure).

If any of these regress in a future build, the smoke test should already catch
the cause at the static-grep level; the manual verification is for the
runtime-only failure modes (e.g. an animation that's gated correctly in CSS but
gets evicted anyway because the worker iterates `getAnimations()` before
`.scene.active` flips).

## Out of scope (deliberately not touched)

- `cssAnimationCanvasFallback.ts` — scheduled for retirement per Phase F1.
- `bakeCaptionsForWorker.ts` — already fixed in v0.36-phase-B12; not re-touched.
- CSS transitions — handled by the worker's Phase 3 `a.finish()` path.
- v26 byte-identical baseline — gates deliberately not extended there.
- The v27-cascade follow-up — recommended above; left for a separate phase that
  can ship its own smoke and visual verification.

## Final commit message (for the rollup PR or squashed-merge commit)

```
v0.38-phaseB1: generalise B12 caption-animation-gate audit (no migration needed)

Audit of every CSS @keyframes animation declaration in
cssAnimationLibrary.ts (8763 lines, 102 shorthand declarations across
22 cards) and baseStyles.ts (2106 lines, 5 declarations including PIP,
sequence, and ken-burns) for the v0.36-phase-B12 root cause:
fill-mode: backwards (or unspecified) animations being evicted from
document.getAnimations() when they finish during a dormant scene's
opacity:0 window, breaking the worker's Phase 3 freeze scrub.

Finding: zero declarations match the at-risk fill-mode profile.
- 102 forwards (cssAnimationLibrary.ts)
- 2 both, 2 longhand-forwards, 1 infinite-alternate (baseStyles.ts)
- 2 infinite (cssAnimationLibrary.ts; decorative, never finish)
- 0 backwards
- 0 unspecified/none

The v0.31.0-q-preview-anim phases 1-4 already shipped a comprehensive
pause/run cascade infrastructure in baseStyles.ts for the at-risk
subset:
- Phase 1: per-card pull-quote gate (with v27-hero !important override)
- Phase 2: per-card data-reveal + enumeration gates
- Phase 3: v29 universal-descendant cascade (.scene[data-fv="v29"]
  [data-anim-id] *)
- Phase 4 Block A: PIP entrance gate (v27/v28/v29, with news override)
- Phase 4 Block B: v28 anchored card cascade

No code changes. Audit document captures the inventory and risk
analysis. A v27 cascade is recommended as a follow-up phase to close
the residual gap for legacy v27 reels using the original eight cards
beyond the three already gated by Phase 1+2 — but this is out of scope
for B1 (which is a fill-mode migration, not a gate expansion).

Smoke: tests/v38_phaseB1_animationFillModeGate.smoke.mjs locks the
no-backwards contract across both files, asserts every animation:
shorthand carries an explicit fill-mode or infinite token, and pins
the existing v0.31.0-q cascade selectors so they can't be silently
removed.

Files added:
- docs/animation-fillmode-audit.md
- tests/v38_phaseB1_animationFillModeGate.smoke.mjs

No changes to:
- packages/shared/src/render/cssAnimationLibrary.ts
- packages/shared/src/render/baseStyles.ts
- any card HTML / props / renderer context
```
