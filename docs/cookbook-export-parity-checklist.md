# Cookbook Export Parity — Per-Card Verification Checklist

**Phase:** v0.31.0p-parity
**Purpose:** Defines what "passes verification" means for each of the 23 cookbook-parity lab cells. The checklist is the contract the parity report fills in.

## How to use this doc

1. Open the lab at `/lab/cookbook-parity` (DEV builds only).
2. For each row:
   a. Look at the live preview iframe on the left. Let it auto-play through one cycle.
   b. Click **Probe export**. Wait ~3–5 seconds for the probe to capture the 5 inspection frames.
   c. Compare each captured PNG against what the live preview looks like at the same logical timestamp.
3. Classify the cell per the table at the bottom: PASS / FAIL (cosmetic) / FAIL (structural).
4. Fill in the per-card row in the parity report (`docs/cookbook-export-parity-report-v1.md`).

## The 5 inspection frames

Every cell is probed at frames **9, 27, 36, 60, 81** (at 30fps in a 3.0s scene = 90 frames total):

| Frame | Time | What it's looking for, generically |
|-------|------|------------------------------------|
| 9     | 0.30s | Pre-entrance — most cards still composed but pre-animation (delays haven't fired). |
| 27    | 0.90s | Mid-entrance — entrance keyframes are mid-flight. THE most-likely failure window. |
| 36    | 1.20s | Just past entrance — most entrances have settled or are within tail. |
| 60    | 2.00s | Fully settled — entrance is over, only infinite loops continue. |
| 81    | 2.70s | Late scene — any infinite loops have cycled at least once. |

The frame indices were chosen so that for the v29 motion verb spread (entrance keyframes between 0.5–1.5s + delays 0–1.0s + tail of 0.5–1.0s), at least one frame in the set catches each card mid-entrance. They are NOT special per-card — the same indices apply to every cell.

## Pass/fail classification

| Outcome | Definition |
|---------|------------|
| **PASS** | All 5 captured frames visually match the live preview at the same timestamps. Minor sub-pixel differences from anti-aliasing are acceptable. |
| **FAIL (cosmetic)** | Visible difference but not load-bearing. Examples: a subtle color shift in a gradient stop, a slightly different font weight rendering, the news-variant grain texture rendering at lower contrast. The card still communicates its meaning. |
| **FAIL (structural)** | An element is missing, rendered fundamentally wrong, or has lost its semantic content. Examples: the chart_line polyline is INVISIBLE at frame 60 (the entrance was supposed to be complete); the zstack_picks cards are stacked but the entrance reveal didn't apply; the news-variant grain overlay is entirely absent. |

---

## Risk-prioritized per-card checklists

Cards are ordered by RISK level — HIGH first, since that's where Fix A (and any subsequent Fix B/C) needs to demonstrate it works. Cosmetic / structural failure modes are flagged per card so the report can classify them mechanically.

---

### `cb-p10-chart-line` (P10) — **HIGH**

This is the PRIMARY target for Fix A (SVG attribute mirroring for `stroke-dashoffset`).

- **Frame 9 (0.30s):** Container + tag ("LAST 6 MONTHS") + title ("GOLD RATE TREND") visible. SVG is present but the polyline should be invisible (stroke-dashoffset = full path length, the line is "drawn off-screen"). Dots NOT yet present. No value badge.
- **Frame 27 (0.90s):** Polyline still invisible — the v29-draw animation has a delay before kicking in. Container/title/sub fully faded in. Dots NOT YET visible.
- **Frame 36 (1.20s):** Polyline starts drawing. Should be visible from roughly x=18 (point 1) to somewhere between x=30 and x=50. Line incomplete. First 1-2 dots may be popping in.
- **Frame 60 (2.00s):** Polyline complete (all 6 points connected). All 6 dot circles visible. Leader dot (AUG, point 6, value 53600) has the accent ring treatment. Value badge "₹53,600" visible above leader dot.
- **Frame 81 (2.70s):** Same as frame 60 + leader-pulse may have advanced one cycle (subtle ring expansion if visible at all — easy to miss).
- **FAILURE A (structural):** Polyline INVISIBLE at frame 60 → `stroke-dashoffset` animation didn't freeze correctly. This is the canonical failure mode that Fix A is meant to prevent. If this fails, Fix A did NOT work and we need Fix B (clip-path-based reveal substitution) or a different attribute-serialization approach.
- **FAILURE B (structural):** Polyline VISIBLE at frame 9 → line drew instantly without the entrance delay. Means `animation-delay` propagation broke.
- **FAILURE C (cosmetic):** Polyline at frame 60 has a visible "tail" of dashed pattern → `stroke-dasharray` mirrored correctly but `stroke-dashoffset` slightly off. Probably still PASS but worth a note.
- **FAILURE D (structural):** Dots missing at frame 60 → `animation-delay` cascade for dot pops broken.
- **FAILURE E (cosmetic):** Value badge present but at wrong position → CSS transform calc not landing the same in export. Probably PASS but flag.

### `cb-p09-timeline-years` (P09) — **HIGH**

Same risk class as chart_line: SVG line with animated `stroke-dashoffset` via v29-draw. Fix A target.

- **Frame 9 (0.30s):** Tag + title visible. SVG present, line invisible.
- **Frame 27 (0.90s):** Eyebrow + title settled. Line still invisible (waiting for draw delay).
- **Frame 36 (1.20s):** Line drawing in progress — visible from x=18 to roughly x=40 of the 100-unit viewBox.
- **Frame 60 (2.00s):** Line complete, all 3 dots visible (small filled gold). Year labels above dots (Anton font, large), italic captions below.
- **Frame 81 (2.70s):** Same as frame 60.
- **FAILURE (structural):** Line invisible at frame 60. Fix A failed for the same reason as chart_line.

### `cb-p09-timeline-process` (P09) — **HIGH**

Same as timeline_years but with ring dots (gold stroke + ink fill), step names (Anton) above, descriptions (Manrope) below, and triangle arrow polygons at x=34, x=66 between dots.

- **Frame 9 (0.30s):** Eyebrow + title visible, SVG present, no line.
- **Frame 27 (0.90s):** Pre-draw, eyebrow/title settled.
- **Frame 36 (1.20s):** Line drawing in progress.
- **Frame 60 (2.00s):** Line complete, 3 ring dots visible, 2 arrow polygons at x=34 and x=66 (small filled triangles).
- **Frame 81 (2.70s):** Same as frame 60.
- **FAILURE (structural):** Line invisible at frame 60 OR arrows missing → same Fix A root cause OR a separate polygon-serialization issue (less likely, polygons are static).

### `cb-p10-chart-bar` (P10) — **HIGH**

Uses `clip-path` (animated `inset()`) for bar reveal. Fix A does NOT cover clip-path — that's Fix B's territory. EXPECTED TO FAIL until Fix B ships.

- **Frame 9 (0.30s):** Eyebrow + title visible. Bars present in DOM but clipped to 0 height (invisible).
- **Frame 27 (0.90s):** Bars starting to reveal upward (clip-path inset shrinking from 100% to 0).
- **Frame 36 (1.20s):** Bars partially or fully revealed. Value labels not yet visible.
- **Frame 60 (2.00s):** All bars at full height, value labels visible above each.
- **Frame 81 (2.70s):** Same as frame 60.
- **FAILURE A (structural):** Bars never visible (clip-path serialization dropped) → Fix B needed.
- **FAILURE B (cosmetic):** Bars visible at full height at frame 9 (entrance bypassed) → clip-path animation skipped, frozen at end-state. Different fix path than A.

### `cb-p05-zstack-picks` (P05) — **HIGH**

Multi-keyframe composition: v29-barReveal (clip-path) PLUS v29-leader-pulse on the leader pick. Both clip-path AND infinite loop risks.

- **Frame 9 (0.30s):** Stack container visible, picks may be in DOM but clipped.
- **Frame 27 (0.90s):** Picks revealing in z-order from bottom to top via clip-path bar wipe.
- **Frame 36 (1.20s):** Entrance settling, most picks visible.
- **Frame 60 (2.00s):** All picks fully visible. Leader pick has a subtle pulse loop running.
- **Frame 81 (2.70s):** Same as frame 60 — pulse may be at a different cycle position.
- **FAILURE (structural):** Picks not revealed at frame 60 → clip-path failed (Fix B).
- **FAILURE (cosmetic):** Picks visible but leader pulse not running → infinite-loop freezing issue (separate concern, low severity).

### `cb-p05-zstack-calendar` (P05) — **HIGH**

Same clip-path + multi-keyframe risk as zstack_picks. Calendar variant — dates instead of pick text.

- **Frames 9–81:** Same expectations as zstack_picks, with calendar dates replacing pick text in each card.
- **FAILURE modes:** Same as zstack_picks.

### `cb-p03-pip-master-news` (P03) — **HIGH**

`mix-blend-mode: multiply` on the grain overlay. The canonical mix-blend test case. Fix C territory (deferred — pragmatic ship is feature-flag-disable).

- **Frame 9 (0.30s):** Master video playing in main frame. PIP corner image visible in top-right with newspaper-clipping treatment beginning.
- **Frame 27 (0.90s):** PIP fully settled. Should show: sepia desaturation on the image, grain overlay visible (the multiply blend should give a paper-fibre texture), hard ink border (~3px black), slight rotation (~-2deg).
- **Frame 36 (1.20s):** Same as 27.
- **Frame 60 (2.00s):** Same — fully settled state.
- **Frame 81 (2.70s):** Same.
- **FAILURE A (structural):** Grain overlay completely missing in export → `mix-blend-mode` was dropped during clone serialization. Fix C needed.
- **FAILURE B (cosmetic):** Grain visible but at full opacity (no multiply blend, just an opaque overlay) → blend-mode stripped but the overlay div survived. Means the grain is BLOCKING the image instead of multiplying with it.
- **FAILURE C (cosmetic):** Sepia/saturation filter not applied → `filter:` property serialization issue, separate from blend-mode.
- **FAILURE D (cosmetic):** Rotation not applied → CSS transform serialization.

---

### `cb-p12-solution-price` (P12) — **MEDIUM**

`::after` element with `v29-shimmer` infinite animation. Infinite loops can't be frozen the way bounded entrances can.

- **Frame 9 (0.30s):** Price hero number entering (fade-up still in progress).
- **Frame 27 (0.90s):** Price hero settled.
- **Frame 36 (1.20s):** Price hero settled. Shimmer may be visible SOMEWHERE on the number.
- **Frame 60 (2.00s):** Price hero settled. Shimmer at a different cycle position.
- **Frame 81 (2.70s):** Price hero settled. Shimmer at yet another cycle position.
- **PASS criterion (relaxed):** Shimmer renders SOMEWHERE on the number in at least one captured frame. The EXACT shimmer phase between live and export is allowed to differ — the infinite loop's phase isn't deterministic across the two pipelines.
- **FAILURE (structural):** Shimmer entirely absent in all 3 settled frames (36, 60, 81) → `::after` not surviving clone serialization OR infinite animation completely paused at frame 0.

### `cb-p07-doc-drop` (P07) — **MEDIUM**

`<mark>` elements with `linear-gradient` background.

- **Frame 9 (0.30s):** Document paper entering from top (paperDrop verb).
- **Frame 27 (0.90s):** Paper settled. Body text visible.
- **Frame 36 (1.20s):** Same as 27.
- **Frame 60 (2.00s):** Same as 27. Any `<mark>` spans should have linear-gradient highlight backgrounds.
- **Frame 81 (2.70s):** Same.
- **FAILURE (structural):** `<mark>` spans render as plain text (no highlight background) → gradient backgrounds dropped from inline styles in serialization.
- **FAILURE (cosmetic):** Gradient renders but with the wrong colors / direction.

### `cb-p06-phone-app` (P06) — **LOW–MEDIUM**

`aspect-ratio` CSS on phone outer wrap + `::before` for the notch. Static clip-path on the notch element.

- **Frame 9 (0.30s):** Phone frame in DOM, status bar visible.
- **Frame 27 (0.90s):** App rows beginning to fade up inside the screen.
- **Frame 36 (1.20s):** Most rows visible, value column tabular-aligned.
- **Frame 60 (2.00s):** All rows visible, CTA button visible at bottom.
- **Frame 81 (2.70s):** Same as 60.
- **FAILURE (structural):** Phone frame not rendering as a phone shape (no rounded corners, no notch) → `aspect-ratio` not applied OR `::before` notch element dropped.
- **FAILURE (cosmetic):** Value column not tabular-aligned (digits don't line up vertically) → `font-variant-numeric: tabular-nums` not applied in export.

### `cb-p06-phone-chat` (P06) — **LOW–MEDIUM**

Same aspect-ratio + notch risks as phone_app. Chat bubbles slide in from alternating sides.

- **Frames 9–81:** Same as phone_app expectations, with chat bubbles instead of app rows.

---

### Remaining LOW-risk cards (expected PASS)

These cards use only standard CSS features that have been stable in the export pipeline since v0.29. Run the probe and confirm visual match; classify as PASS unless something jumps out.

#### `cb-p01-bigstat-takeover`
Frame 60: Big stat numeral fills the canvas, stamp-slam complete, eyebrow/sub settled.

#### `cb-p02-bottom-panel-math`
Frame 60: Math rows stacked in bottom panel, equals row visible at the bottom.

#### `cb-p02-bottom-panel-bullets`
Frame 60: Bullet rows stacked, all visible.

#### `cb-p03-pip-master-festival`
Frame 60: Master video playing, PIP corner has warm saturation, gold border with clip-path triangle corner accents (these are STATIC clip-paths, not animated — they should serialize fine), inner glow visible.

#### `cb-p03-pip-master-lifestyle`
Frame 60: PIP corner has clean bone border, soft drop shadow, no filter, no rotation.

#### `cb-p04-sidebyside-numbers`
Frame 60: Two number panels side by side, both faded in.

#### `cb-p04-sidebyside-proscons`
Frame 60: Pros (left column) and cons (right column) rows visible.

#### `cb-p07-bill-drop`
Frame 60: Bill paper at rest, stamp slammed at the bottom right, all line items visible with tabular-aligned amounts.

#### `cb-p08-quote-self`
Frame 60: Quote text in italic, self-attribution underneath.

#### `cb-p08-quote-authority`
Frame 60: Authority avatar circle visible, quote text, authority name + role line.

#### `cb-p11-stamp-verdict`
Frame 60: Verdict stamp landed center-frame with rotation, verdict text inside the stamp shape.

#### `cb-p12-solution-date`
Frame 60: Date rendered large, stamp slammed alongside, eyebrow + sub settled.

---

## Failure mode index (quick reference for the report)

When a cell fails, classify the root cause to drive the next fix phase:

| Symbol | Root cause | Fix path |
|--------|------------|----------|
| **A** | `stroke-dashoffset` invisible in export | Fix A. If Fix A is already shipped and this still fails, investigate the SVG mirror function (computed style returning empty? defaultView access blocked?). |
| **B** | `clip-path` animation not applied | Fix B (clip-path serialization fallback) OR replace clip-path reveal with overflow:hidden + sliding mask. |
| **C** | `mix-blend-mode` flat or missing | Fix C (feature-flag disable in export) — pragmatic, accepts loss of grain in export. |
| **D** | `::after` / `::before` pseudo-element missing | Investigate html-to-image clone-walk; pseudo-elements should be inlined as real DOM children at clone time. May need pre-export pass. |
| **E** | `<mark>` gradient background lost | Investigate inline-style serialization on inline elements. Likely fixable via cloneFilter pre-export. |
| **F** | `aspect-ratio` CSS ignored | Probably fine in modern Chromium; if not, replace with explicit width/height computed at mount. |
| **G** | `font-variant-numeric: tabular-nums` not applied | Font-feature-settings serialization issue; needs explicit `font-feature-settings: "tnum"` fallback in the card's CSS. |
| **H** | Infinite animation frozen at frame 0 | Acceptable for solution_price's shimmer; flag if it affects a load-bearing card. |
| **OTHER** | Anything that doesn't fit A–H | Open a new fix spec; document in the report's "Unknown failure modes" section. |
