# Architecture decisions — v0.27 redesign (RATIFIED)

Three architectural choices needed to be made before Phase 3 (scene
templates) landed. They were deferred for five releases (v0.27.0
through v0.27.5). v0.27.6a ratifies all three. The original "Phase 2
can ship on either side" framing held — Phase 2 cards landed in
v0.27.0–v0.27.5 without these answers, and Phase 3's planner work
(this release) confirms which fork the renderer plumbing took.

This document records the calls and links each to the release where
the corresponding code shipped. Each Decision line below is the
ratified answer, no longer a placeholder.

---

## Decision 1 — Templates as a field on `Scene`, or as a planner-side preset name?

The Phase 3 prompt as written adds `template?: SceneTemplate` to the
`Scene` interface, gives the renderer a `resolveTemplate()` helper,
and routes scenes through one of two modes (template-set vs.
template-undefined-with-inference). This means every scene in the
store has TWO ways to be specified — by template OR by raw
composition + card — and the renderer has to handle both.

The alternative is simpler: templates are a **planner-side preset
name** that the planner expands into the existing `composition` +
`primary` + `secondary` + `cssAnimationId` shape before the plan
ever reaches the renderer. The Scene type doesn't grow. The
renderer doesn't change. Templates exist only as named tuples in
the planner's vocabulary.

### Option A — `template` field on Scene (current Phase 3 prompt)

**For:**
- Scene templates are first-class data; the editor UI can ask
  "what template is this scene?" and round-trip the answer.
- Inference from legacy compositions is centralised in one helper
  that the renderer calls.
- A future "edit template" UX (change a scene's template without
  touching its content) is straightforward — flip the field.

**Against:**
- Two coexisting modes in the renderer. Every code path that reads
  `scene.composition` now has to also consider `scene.template`,
  or the inference layer has to normalise. Easy to introduce
  drift.
- Inference becomes the spec. The mapping from
  `(composition, primary.kind, secondary.cssAnimationId, ...)` to
  one of five templates is non-trivial and doesn't exist yet — it
  has to be invented during Phase 3 implementation, which means
  the agent writes the spec.
- The renderer's deterministic guarantee is harder to reason
  about: same scene JSON can produce different output depending
  on whether `template` is set or inferred.

### Option B — template as planner-only preset (recommended)

**For:**
- Renderer is unchanged. Same `composition` + `primary` +
  `secondary` shape it has today. Phase 3 becomes a planner-and-
  editor change, not a renderer change.
- One mode. A scene that came from `HERO_STATEMENT` and a scene
  that came from "raw composition picker" are indistinguishable
  in the store, and the renderer treats them identically.
- No inference on legacy pieces. Old pieces are already in the
  expanded form — that's how they were stored.

**Against:**
- "Which template was this scene?" is no longer derivable from
  the stored data. If we want template editing in the UI, we'd
  need to either re-derive (heuristic, may be wrong) or add the
  field anyway, which collapses to Option A.
- The editor UX needs more thought: clicking "edit template"
  means re-running the planner with the chosen template, which
  is a different mental model than mutating a single field.

### Recommendation

Go with **B**. The cost of A is real (renderer complexity,
inference-as-spec) and the benefit of A (template-as-first-class)
can be retrofitted later by adding the field as PURE METADATA — a
hint for the editor — without making the renderer branch on it.
Pure-metadata `template` is the best of both: editor knows what
the scene "is," renderer doesn't care.

If we go with B, Phase 3's prompt needs a rewrite:
- Scene type unchanged.
- New `expandTemplate()` util in the planner that takes
  `(templateName, content)` and returns a `Scene` shape.
- Editor's template picker calls `expandTemplate()` at scene
  creation; the result is a regular Scene in the store.
- AI planner prompt reframed: "pick a template, then I'll fill it
  in" → planner outputs `template: "DATA_REVEAL", content: {...}`
  → planner-side expander produces the standard Scene fields
  before the plan ever hits the renderer.

**Decision:** **B — planner-only preset.**

Ratified in v0.27.6a. The renderer stays unaware of templates;
they expand to standard Scene shapes (composition + primary +
secondary + mood + captionPosition) inside the auto-derive
classifier before the renderer ever sees them. The Scene
interface gains `mood?: SceneMood` (Task 1 of v0.27.6a) but does
NOT gain a `template` field. v0.27.6b will apply the same
template-first thinking to the AI planner prompt without changing
the wire format.

Implementation: `packages/shared/src/data/sceneTemplates.ts`
defines the five templates with `expandToScene(inputs)` pure
functions. `apps/web/src/steps/StoryboardStep.tsx`'s
`pickCompositionForScene` v27 path delegates to the classifier +
template registry; v26 path is byte-identical to v0.27.4 baseline.

The visual system spec drops PIP for text-heavy cards because the
40%-of-frame corner box is bad geometry for receipts and lists.
That's right. But there's a legitimate use case the spec drops
along with it: **small data callouts in the corner over a master
video** — price tickers, certification badges, hallmark stamps,
LIVE indicators. Tanishq, Joyalukkas, and the high-performing
Indian jewellery Reels do use this pattern. The geometry is more
"lower-third badge" than "card."

### Option A — Drop PIP-text entirely (current spec)

**For:**
- Five templates is genuinely simpler than six.
- Forces the planner to choose `LOWER_THIRD` for any
  text-over-master beat, which produces a more cinematic frame.
- The current four PIP compositions (`pip_top_left/right`,
  `pip_bottom_left/right`) become image-only, and their geometry
  can be retuned for that specifically.

**Against:**
- "Price ticker over the talking head" is a real use case that
  doesn't fit any of the five templates as written. `LOWER_THIRD`
  reserves 25% of the bottom for a caption strip — too much real
  estate for a 4-character price.
- Creators will reinvent the badge as a one-off (CSS animation in
  the script template, custom sticker overlay) and we'll be back
  to per-card PIP overrides in three months.

### Option B — Add `pip_badge` composition (recommended)

A sixth composition: `pip_badge_{tl,tr,bl,br}` — small (~22%
width), no card chrome, body-tier text only. Distinct from
existing PIPs (which become image-only). Phase 3's planner prompt
explicitly chooses between:

- `pip_*` (image PIP — talking head selfie, B-roll close-up)
- `pip_badge_*` (text badge — price, hallmark, ticker)
- `LOWER_THIRD` template (caption strip — narration + words)

**For:**
- Covers the legitimate badge use case without polluting the
  card library (a badge is a composition, not a card).
- Existing PIP behaviour for image content stays clean.
- Planner has clearer language: "you want a price tag in the
  corner? that's `pip_badge_top_right`."

**Against:**
- One more composition to maintain. If unused, dead code; if
  used, becomes another surface area for bugs.
- The card-vs-composition distinction is sometimes fuzzy. A
  badge with a stamp animation is a card-in-a-composition; not
  obviously different from a card-in-a-PIP.

### Recommendation

Go with **B**. The cost is low (one new composition, ~30 lines of
CSS, one planner-prompt entry) and the use case is real. The risk
of A is that we'll discover the missing capability after Phase 3
ships and have to add `pip_badge` retroactively, which is the
same code change but with backwards-compat baggage.

If A is preferred (simplicity over coverage), we should
explicitly document in the planner prompt that "small text in a
corner over master video" maps to `LOWER_THIRD` with a short
caption — and accept the visual cost of the 25%-strip overhead.

**Decision:** **B — `pip_badge_*` shipped.**

Ratified retroactively. `pip_badge_top_left/top_right/bottom_left/bottom_right`
shipped in v0.27.1 with smaller geometry (~22% × 12%) than the
v0.15-era `pip_top_*` family (~33% × 33%). Two releases of
production use confirmed the use case: ambient indicators that
read as graphic chips (price tickers, KPI flashes, status
stamps) over a master-video bed. The smaller box is correct
geometry for chip-shaped content; the original `pip_top_*`
family stays for round PIP and avatar-style insets.

The risk that A's framing flagged ("we'll need pip_badge
retroactively and have backwards-compat baggage") never materialised
because v0.27.1 added the four new compositions cleanly without
touching `pip_top_*`. Both families coexist.

Today there's a `look` axis on cards (5 values: `editorial`,
`poster`, `mono-card`, `dark-frame`, `soft-grain`) declared as
`data-look="..."` on the pane and used by per-card CSS rules.

The spec's `mood` concept is similar but different:
- 5 moods: `editorial`, `poster`, `darkroom`, `transparent`,
  `editorial-grain` (different list)
- Mood is scene-level, not card-level — all cards in a scene use
  the same mood.
- Mood drives CSS variables (`--mood-surface`, `--mood-text`,
  `--mood-accent`), not direct card rules.

If both ship:
- Cards have BOTH `data-look` AND access to mood tokens.
- Cartesian product is bigger than today.
- Two concepts that are 80% the same with no clear delineation.

### Option A — Keep both (current Phase 3 prompt direction)

**For:**
- No migration of existing pieces.
- Looks have been tested across the eight cards; some look
  variants (e.g., `mono-card` for receipts) are well-tuned.

**Against:**
- Conceptual debt. Two systems doing similar things with subtly
  different scopes will confuse anyone (creator, planner AI,
  future contributor) trying to understand which to reach for.
- Cards now have to define both look variants AND mood-token
  responses. More CSS, more places for drift.

### Option B — Replace looks with moods, explicit migration (recommended)

The look system is renamed to mood with a defined mapping:

| Old `look` | New `mood` |
|---|---|
| `editorial` | `editorial` (same name, same intent) |
| `poster` | `poster` (same) |
| `dark-frame` | `darkroom` |
| `mono-card` | `editorial` (mono-card was a mostly-bill-card thing; bill-card's redesign uses display fonts uniformly) |
| `soft-grain` | `editorial-grain` |

**For:**
- One concept. `mood` is the system. Cards consume mood tokens
  (`var(--mood-surface)` etc.) and that's it.
- Smaller cartesian product. The 5 looks × 8 cards × subset
  matrix collapses to "cards just use the mood tokens."
- Brand alignment work in Phase 4 has one place to land
  (`--mood-accent` re-tunes from `#e8b41b` to `#D4AF37`).

**Against:**
- Migration. Pieces with `cssAnimationLook: "mono-card"` need to
  be remapped to `mood: "editorial"`. Most stored pieces don't
  set `cssAnimationLook` explicitly, so the migration affects a
  small subset, but it's still a stored-data change.
- The `mono-card` look loses its specificity. The receipt
  aesthetic gets folded into bill-card's `editorial` mood. If
  the Phase 2 redesign of bill-card doesn't capture the
  monospace receipt feel, we lose something.

### Option C — Keep looks, drop the mood concept

Don't add `--mood-*` tokens at all. Looks stay. Brand alignment
gets handled by re-tuning the existing `--gold` token; "scene mood"
becomes a planner-prompt convention rather than a code construct.

**For:**
- Smallest change. No migration, no new tokens (beyond what
  v0.26.3 already declared).

**Against:**
- The spec's mood-as-scene-token framing is genuinely a good
  idea. Editorial guidance "all panes in a scene use the same
  mood" can't be enforced without mood as a real concept.
- `--mood-*` tokens are already declared in v0.26.3 (with
  editorial defaults, unused). Reverting them is a fourth
  decision.

### Recommendation

Go with **B**. The conceptual cleanup is worth the migration cost
(small — most pieces don't override look). The `mono-card` loss
is mitigated by Phase 2's bill-card redesign, which abandons the
receipt-mockup framing anyway (per spec Part 7 — the data IS the
visual, no monospace, no dotted lines).

If B feels like too much migration risk, fall back to **C** and
delete the `--mood-*` declarations from `baseStyles.ts`. Option A
(both systems coexisting) is the worst of three.

**Decision:** **A — looks coexist with mood tokens via the bridge.**

Ratified in v0.27.6a. Diverges from this document's own
recommendation of B (which suggested replacing looks with moods).
Three releases of production use have shown the look-bridge holds
cleanly: the v0.27.0 work made `--mood-surface` / `--mood-text` /
`--mood-grain` drive the bridged cards' visuals, and the
`data-look` attribute became the selector that picks which mood
variant a card paints. Tearing out `look` for a mood-only world
would be churn for churn's sake.

v0.27.6a adds `Scene.mood?: SceneMood` as a typed union ("editorial"
| "poster" | "darkroom" | "transparent" | "editorial-grain"), used
by templates to declare scene-level intent. The renderer reads
`scene.mood` and derives `cssAnimationLook` for any pane whose
VisualSource has no explicit `cssAnimationLook` set — "poster" mood
→ `data-look="poster"`, "darkroom" mood → `data-look="dark-frame"`,
others fall through to the card's default. Explicit
`vs.cssAnimationLook` always wins over the mood-derived value.

This means templates stay declarative ("I am a poster scene")
without repeating the look token on every VisualSource, AND
authored scenes that pin a specific look continue to work
unchanged. The `--mood-*` tokens declared in v0.26.3 stay; they're
read by the bridged cards' CSS via `data-look` selectors.

**Reference for v0.27.6a:** `Scene.mood` typed in `types.ts`;
mood→look bridge implemented in `compositionRenderer.ts` (per-pane
preprocessing in `renderSceneHtml` before `wrapPane` is called).

## Decision 4 — Anchored overlays: extend `pip_badge` or new composition?

**Question.** v0.28's in-hand overlay system needs a continuous
2D anchor (`--hand-x` / `--hand-y` per scene, set by the user
clicking on the preview thumbnail) so overlays land at the
speaker's hand instead of in a corner. Two options:

  **A.** New composition `anchored_overlay` with `--hand-x` /
        `--hand-y` CSS variables read by the overlay card's
        `top` / `left` properties.

  **B.** Extend the existing `pip_badge_*` family (already 4
        compositions: `pip_badge_top_left`, `pip_badge_top_right`,
        `pip_badge_bottom_left`, `pip_badge_bottom_right`) by
        adding a fifth `pip_badge_anchored` mode that carries
        the anchor coords.

**Decision.** **A — new composition (`anchored_overlay`).**

**Rationale.**

  1. `pip_badge_*` has hardcoded corner positions baked into its
     CSS (`.scene[data-comp="pip_badge_top_left"] .pane-secondary {
     top: 4%; left: 4%; … }`). The geometry is *discrete*: four
     corners, picked by the composition value. v0.28 anchors are
     *continuous*: the card position is interpolated from a 2D
     percentage pair the user drags. Bolting a continuous anchor
     onto a discrete-position composition family confuses both
     callers (which corner does `pip_badge_anchored` collapse to
     when `handX/handY` are unset?) and CSS authors (which
     `[data-comp]` rule wins?).

  2. Format-version gating is cleaner with a new composition.
     v0.27.6d shipped with `pip_badge_*` carrying its own
     production CSS, baked into v27 reels in storage. Reusing
     the family for v28 anchored overlays would force every CSS
     rule on `pip_badge_*` to branch on `data-fv` to avoid a
     visual regression on v27 pieces. With a separate
     `anchored_overlay` composition, the v27 CSS stays untouched
     and `anchored_overlay` rules apply only where they're meant
     to.

  3. The card is the anchored element, not the pane. In
     `pip_badge_*`, `pane-secondary` carries `top` / `left` and
     the card fills the pane. In `anchored_overlay`,
     `pane-secondary` is a transparent passthrough and the
     card itself reads `--hand-x` / `--hand-y` and self-positions.
     Mixing those two ownership models inside a single
     composition family is an invitation for the wrong layer to
     drift back into geometry concerns.

  4. v0.29's cookbook patterns (`z_stack`, `phone_mockup`,
     `doc_drop`) are already projected to reuse `anchored_overlay`
     as a primitive — a foreground card positioned by user-set
     2D anchor over a master-video background is the shared
     shape. Establishing it as a first-class composition now
     means those v0.29 patterns can ride on the same primitive
     instead of re-litigating geometry per pattern.

**Tradeoff accepted.** One more value in the `Composition`
union (now 16, was 15). The rendererSwitch in
`compositionRenderer.ts` gets one more branch. Worth it for
the layering clarity.

**Reference for v0.28.0a:** `anchored_overlay` added to the
`Composition` union in `types.ts`; layout CSS in `baseStyles.ts`
under `.scene[data-composition="anchored_overlay"]` (note: the
existing renderer emits `data-comp`; the v28 spec's selector is
`data-composition` as written in the prompt, so the renderer
also emits a duplicate `data-composition` attribute on
`anchored_overlay` scenes for spec parity); 3 cards
(`anchored_statbadge`, `anchored_sticker`, `anchored_stamp`) in
`cssAnimationLibrary.ts` carrying spec-verbatim CSS; 3
templates in `sceneTemplates.ts`; classifier branch on
`formatVersion === "v28"` in `templateClassifier.ts`;
drag-to-anchor UI in `StoryboardStep.tsx`.

| # | Question | Decision | Released |
|---|---|---|---|
| 1 | Template field on Scene, or planner-only preset? | **B — planner-only preset** | v0.27.6a |
| 2 | `pip_badge` composition, or drop PIP-text entirely? | **B — `pip_badge_*` shipped** | v0.27.1 |
| 3 | Replace looks with moods, keep both, or drop moods? | **A — looks coexist with mood tokens** | v0.27.0 (bridge); v0.27.6a (`Scene.mood`) |
| 4 | Anchored overlays: extend `pip_badge` or new composition? | **A — new composition `anchored_overlay`** | v0.28.0a |

The Phase 3 prompt rewrite in `compositionPlannerPrompt.js` is
deferred to v0.27.6b — the v0.27.6a release lands the templates
module and the auto-derive classifier first so the Scene-shape
contract is locked before the AI prompt is rewritten against it.

The AI planner v28 prompt rewrite (teaching the planner about
`anchored_overlay` and the in-hand variants) is deferred to
v0.28.0c. v0.28.0a / v0.28.0b ship the rendering primitive and
the variant set; the planner integration follows once the
variant set is complete.
