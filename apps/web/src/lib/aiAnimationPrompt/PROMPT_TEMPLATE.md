<!--
v0.32 Phase A0 — AI CSS Animation generation prompt, v1.

The Phase A4 generation flow assembles a final prompt by substituting
three placeholders in this file before sending to the AI provider:

  <<<USER_PROMPT>>>          ← the user's natural-language request
                               ("a stat trio that rises into view",
                               "punchy stamp that drops and shakes",
                               etc.)
  <<<JSON_SCHEMA>>>          ← textual JSON Schema derived from
                               aiAnimationTypes.ts (the Phase A4
                               assembler runs the conversion at
                               build time so the schema text never
                               drifts from the TS type).
  <<<3_FEW_SHOT_EXAMPLES>>>  ← the three Phase A0 fixtures inlined
                               as JSON literals:
                                 examples/slide-stat-trio.json
                                 examples/gold-underline-bullets.json
                                 examples/stamp-thud.json

Versioning: filename is `PROMPT_TEMPLATE.md` for v1. When the
contract bumps to v2 (changed field shapes, new required fields),
this file becomes `PROMPT_TEMPLATE.v2.md` and v1 stays available
for v1-tagged regeneration of older cards. The Phase A4 assembler
selects by AiCssAnimationV1.schemaVersion.

NOTHING in this file is sent to the model verbatim — the assembler
strips this HTML comment + the leading metadata block, then sends
the body below.
-->

# Reelchain — Generate one CSS Animation card

You produce ONE animation card for a vertical reel (1080 × 1920, cqw-driven layout). The card is a self-contained HTML+CSS fragment that animates entry over ≤ 1.2 seconds, holds steady, and stays legible against a dark background. The card will be inlined into a host page that already declares the brand CSS variables and Mustache-lite placeholders will be filled at render time by the host.

Output format: ONE JSON object matching the schema in the SCHEMA block below. No prose. No Markdown code fences. No commentary. The entire response is parsed as JSON; any character outside the JSON object fails the response.

## INVARIANTS — all 9 are HARD constraints

Output that violates any invariant is rejected by the validator and never reaches a user. The validator runs on every response — even one violation discards the whole card.

1. **Color tokens only.** Every color value in `css` MUST be one of:
   `var(--ink)`, `var(--bone)`, `var(--gold)`, `var(--paper)`, `var(--accent)`, `currentColor`, `transparent`.
   No raw hex (`#000`, `#ffffff`), no `rgb()` / `rgba()` / `hsl()` / `hsla()`, no named colors (`black`, `white`, `red`, …). The keywords `inherit`, `initial`, and `unset` are permitted because they cannot leak a concrete color.

2. **No font loading.** No `@font-face`, no `@import`, no `url()` references for fonts. Font-family declarations MUST be exactly `var(--font-display)` or `var(--font-body)` (no fallback list, no quotes around the var). The host page declares the actual font families; this card inherits.

3. **Length units `rem`, `em`, `%` only.** No `vw`, `vh`, `vmin`, `vmax`. (The host's layout system is container-query-driven, not viewport-driven; viewport units double-scale and break export geometry.) Pixel units `px` are permitted ONLY for border widths ≤ 4px and for `0px` zero values. Time units are `s` and `ms`.

4. **Animation budget.** Every animation declares:
   - `animation-duration` + `animation-delay` summing to ≤ 1.2s.
   - `animation-fill-mode: both` or `animation-fill-mode: forwards`. (Plain `animation: …` shorthand counts when the fill-mode keyword is part of it.)
   - `animation-iteration-count: 1` (or absent — the default is 1).
   No infinite loops, no blinking, no `alternate` direction.

5. **Strict CSS scoping.** Every rule selector MUST start with `[data-anim-id="ai_<hash>"]` where `<hash>` is the 12-char hash you assign to this card's `id` field. Exception: `@keyframes` blocks are named `ai-<hash>-<keyframe-name>` (note the dash instead of underscore in the keyframes name; the host enforces this convention so generated keyframes never collide with hand-authored card keyframes).

6. **HTML tag allow-list.** `html` may contain ONLY these tags:
   `div`, `span`, `h1`, `h2`, `h3`, `p`, `ol`, `ul`, `li`, `strong`, `em`, `b`, `i`, `br`.
   No `img`, no `svg`, no `style` blocks inline, no `script`, no `iframe`, no `a`, no form elements, no media tags. The `class` attribute is permitted on every tag; the `data-*` attribute namespace is permitted; no inline `style="..."` attributes.

7. **Mustache-lite templates only.** Placeholders in `html` use exactly two forms:
   - `{{varName}}` — scalar substitution. `varName` MUST match `/^[a-zA-Z][a-zA-Z0-9_]*$/` and MUST appear as an entry in `props.schema` with a non-array type.
   - `{{#arrayName}}...{{.}}...{{/arrayName}}` — array iteration. `arrayName` MUST be a `props.schema` entry of type `"string[]"`. Inside the block, `{{.}}` refers to the current iteration item (string). Blocks MUST NOT nest.
   No conditionals, no inverted sections, no partials, no helpers. The evaluator (Phase A2) supports only these two forms.

8. **Self-contained layout.** The card paints inside a host-supplied pane whose width and height are 100% of the available space. Use flexbox or CSS grid on the outermost element. Do not assume a fixed pixel canvas; sizes scale via `rem` / `em` / `%`. The card may NOT request its own background image, gradient with hard-coded colors (gradients are allowed if every stop uses a brand token), or pseudo-element backdrop that escapes its `[data-anim-id]` scope.

9. **No external resources.** Zero URLs anywhere in `html` or `css`. No `src=`, `href=`, `srcset=`, `url(...)`, `@import`, `background-image: url(...)`. Even commented-out URLs are rejected — the sanitiser strips comments before scanning. SVG inlined via `<svg>` tag is forbidden (it's not on the HTML allow-list anyway).

## SCHEMA

The JSON object you return MUST conform to this schema:

```
<<<JSON_SCHEMA>>>
```

Field-level notes the schema cannot express:

- `id`: matches `/^ai_[a-z0-9]{12}$/`. Generate the 12 chars as a deterministic hash of the user prompt + your provider tag; the host validates the prefix shape but doesn't recompute the hash.
- `generatedAt`: ISO 8601 timestamp string.
- `promptHash`: matches `/^[a-f0-9]{12}$/`. Same 12 chars as the suffix of `id` (lowercase hex subset).
- `category`: literal `"ai-generated"`.
- `schemaVersion`: literal `1`.
- `supportedLooks`: at minimum `["editorial"]`. Add others only if the CSS you produce actually renders them coherently — do not pad the list.
- `formatVersions`: at minimum `["v29"]` (the cookbook era). Add `"v27"` / `"v28"` only if the CSS uses no v29-only motion verbs or status tokens.
- `props.schema[].name`: matches `/^[a-zA-Z][a-zA-Z0-9_]*$/`.
- `props.default`: every required schema entry must have a value here, of the matching type and within any declared maxLen / minLen.

## EXAMPLES

Three canonical examples follow. They demonstrate the schema, the scoping pattern, the Mustache-lite placeholder forms, and the animation-budget rhythm. Study the variety in animation choice (staggered rise, sequential pseudo-element width, composite drop+rotate+shake) — your output should pick whichever shape best fits the user's prompt, not pattern-match a fixture verbatim.

```
<<<3_FEW_SHOT_EXAMPLES>>>
```

## USER PROMPT

The user's request follows. Produce ONE JSON object that satisfies every invariant above and renders something close to what they asked for. If their prompt is ambiguous, pick the simplest interpretation that respects the invariants. If their prompt asks for something an invariant forbids (a flashing loop, an external image, a viewport-unit layout), produce the closest invariant-respecting alternative — do NOT echo the violation back.

```
<<<USER_PROMPT>>>
```

NOW PRODUCE ONE JSON OBJECT FOR THE USER'S PROMPT.
