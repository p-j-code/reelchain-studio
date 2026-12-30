// v0.32 Phase A3 — AI animation sanitizer (THE SECURITY BOUNDARY).
//
// Every ingress point for AI-generated animation JSON MUST call
// validateAndSanitize() before adding to aiAnimationsStore:
//   - A4 generation handler (raw output from the AI provider)
//   - A7 library import (user-uploaded JSON file or pasted text)
//   - B1 vault restore (JSON read from disk — no trust)
//
// Four gates run in sequence; the schema gate is short-circuit
// (its failure prevents other gates from running meaningfully).
// Gates 2–4 collect ALL their reasons before returning so the
// manual-paste flow gets full diagnostics per round-trip.
//
// Pure function. No I/O. No mutation of input. Synchronous.
//
// The store's add() method stays trusting — the sanitizer is the
// boundary at every ingress, not inside the store. Do NOT inline
// this check into store.add() (it would add redundant work for
// callers that have already validated, and would couple the data
// layer to validation logic).
//
// SCOPE NOTE — what this gate does NOT enforce, and why:
//   - Color-token allowlist (invariant 1 of PROMPT_TEMPLATE.md)
//   - Font-token allowlist (invariant 2)
//   - `px`-only-for-borders carve-out (invariant 3)
//   These three are aesthetic, not security-critical: a leaked
//   `#ff0000` or a stray `font-family: Arial` looks wrong but
//   doesn't escape scope or fetch a remote resource. They are
//   already enforced at the artifact-quality layer by
//   tests/aiAnimationContract.smoke.mjs (cases 5, 6, and unit
//   filter in case 8). The A3 sanitizer focuses on the security-
//   critical subset: scope leakage, code execution paths, external
//   resources, worker-correctness animation invariants, and
//   cross-field consistency.
//
// AUDIT NOTES (defence-in-depth, lessons from the v0.31 Fix-G era):
//   - Every gate fails closed: unknown → reject, not allow.
//   - Tokeniser-then-walk only. No regex on HTML or CSS structure.
//   - Comments stripped by the parsers before any rule fires
//     (css-tree skips comment nodes during walk; parse5 emits
//     them as separate CommentNode that we don't recurse into).
//   - Inline-style position is stricter than stylesheet position:
//     the stylesheet check catches `position: fixed`; the inline
//     check rejects both `fixed` and `absolute` because inline
//     `style="..."` bypasses the selector scope check entirely.

import { z, type ZodIssue } from "zod";
import * as cssTree from "css-tree";
import { parseFragment } from "parse5";
import type { AiCssAnimationV1 } from "./aiAnimationTypes.js";

// =================================================================
// Public types
// =================================================================

export type ValidationGate =
  | "schema"
  | "html"
  | "css"
  | "self_consistency";

export interface ValidationReason {
  /** Which gate fired. Used for UI grouping. */
  gate: ValidationGate;
  /** Stable machine-readable code. SNAKE_CASE within a gate. Used
   *  by tests and by future telemetry. Format: "<gate>.<rule>". */
  code: string;
  /** Human-readable detail. May include offsets, property names,
   *  bad values. Shown to the user in A4's error panel. */
  detail: string;
  /** Optional location string for the UI's "show where" affordance. */
  location?: string;
}

export type SanitizerResult =
  | { ok: true; value: AiCssAnimationV1 }
  | { ok: false; reasons: ValidationReason[] };

// =================================================================
// Allowlists / denylists / constants
// =================================================================

const HTML_TAG_ALLOWLIST = new Set([
  "div", "span",
  "h1", "h2", "h3",
  "p", "br",
  "ol", "ul", "li",
  "strong", "em", "b", "i",
]);

/** Attributes that may carry external-URL values. Disallowed
 *  outright in `html` — the host owns asset loading. */
const HTML_URL_ATTRS = new Set([
  "src", "srcset", "href", "formaction", "action", "background",
]);

/** Namespace attributes. SVG/XML namespacing has no business in
 *  a div-only allowlist; rejecting these closes a gateway to
 *  `xlink:href` payloads. */
const HTML_NS_ATTRS = new Set([
  "xmlns", "xlink:href", "xlink:show", "xlink:role", "xlink:type",
]);

const VIEWPORT_UNITS = new Set([
  "vw", "vh", "vmin", "vmax",
  "svw", "lvw", "dvw",
  "svh", "lvh", "dvh",
]);

const DISALLOWED_AT_RULES = new Set([
  "import", "font-face", "charset", "namespace",
]);

/** Properties forbidden anywhere. `behavior` and `-moz-binding`
 *  are legacy code-execution vectors (IE/Mozilla XBL); `position`
 *  is property-conditional and handled separately. */
const DISALLOWED_PROPERTIES = new Set([
  "behavior", "-moz-binding",
]);

/** The ONLY CSS functions permitted in a declaration value. This is
 *  an allowlist, not a denylist: any function not named here is
 *  rejected (fail-closed). Covers transform/geometry, color, math,
 *  animation-timing, and the safe filter subset — plus `var()` for
 *  the design-token custom properties the shipped fixtures rely on.
 *  Notably absent (and therefore rejected): image-set, cross-fade,
 *  -webkit-image-set, paint, env, url-as-function, expression. */
const ALLOWED_CSS_FUNCTIONS = new Set([
  // css custom properties (design tokens: var(--bone), var(--gold), ...)
  "var",
  // transform / geometry
  "translatex", "translatey", "translatez", "translate", "translate3d",
  "rotatex", "rotatey", "rotatez", "rotate", "rotate3d",
  "scalex", "scaley", "scalez", "scale", "scale3d",
  "skewx", "skewy", "skew",
  "matrix", "matrix3d",
  "perspective",
  // color
  "rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklch", "oklab",
  "color", "color-mix",
  // math
  "calc", "min", "max", "clamp", "round", "mod", "rem",
  "sin", "cos", "tan", "asin", "acos", "atan", "atan2",
  "pow", "sqrt", "hypot", "log", "exp", "abs", "sign",
  // animation timing
  "cubic-bezier", "steps", "linear",
  // filter (safe subset)
  "blur", "brightness", "contrast", "drop-shadow", "grayscale",
  "hue-rotate", "invert", "opacity", "saturate", "sepia",
]);

/** Worker-correctness budget: every animation's
 *  `duration + max(0, delay)` must fit under this. */
const ANIMATION_BUDGET_S = 1.2;

// =================================================================
// Gate 1: schema (zod)
// =================================================================

const SchemaPropEntry = z
  .object({
    name: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/),
    type: z.enum(["string", "string[]", "number", "boolean"]),
    required: z.boolean(),
    maxLen: z.number().int().nonnegative().optional(),
    minLen: z.number().int().nonnegative().optional(),
    defaultValue: z.unknown().optional(),
  })
  .strict();

const SchemaShape = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().regex(/^ai_[a-z0-9]{12}$/),
    label: z.string().min(1).max(40),
    description: z.string().min(1).max(120),
    generatedAt: z.string().datetime({ offset: true }),
    generatedBy: z.enum(["ai_groq", "ai_gemini", "ai_openai", "manual_paste"]),
    promptHash: z.string().regex(/^[a-f0-9]{12}$/),
    category: z.literal("ai-generated"),
    supportedLooks: z
      .array(
        z.enum(["editorial", "poster", "mono-card", "dark-frame", "soft-grain"]),
      )
      .min(1),
    formatVersions: z.array(z.enum(["v27", "v28", "v29"])).min(1),
    // Composition is a string union in shared/types.ts; we accept any
    // string here. Picker-side filtering enforces real compositions —
    // a junk composition value can't compromise security.
    recommendedCompositions: z.array(z.string()).optional(),
    props: z
      .object({
        schema: z.array(SchemaPropEntry).max(10),
        default: z.record(z.string(), z.unknown()),
      })
      .strict(),
    html: z.string().max(5000),
    css: z.string().max(10000),
  })
  .strict();

/** Walks `result.error.issues` from the zod parse and maps each one
 *  to the table of codes in the v0.32 A3 spec. Order is preserved
 *  so the UI shows errors in field-order. */
function mapSchemaIssue(issue: ZodIssue): ValidationReason {
  const path = issue.path;
  const p0 = path[0];
  const detail = issue.message;
  const location = `schema.${path.join(".")}`;

  // Top-level field dispatch.
  if (p0 === "schemaVersion") {
    return { gate: "schema", code: "schema.unsupported_version", detail, location };
  }
  if (p0 === "id") {
    return { gate: "schema", code: "schema.id_format", detail, location };
  }
  if (p0 === "label") {
    return { gate: "schema", code: "schema.label_length", detail, location };
  }
  if (p0 === "description") {
    return { gate: "schema", code: "schema.description_length", detail, location };
  }
  if (p0 === "generatedAt") {
    return { gate: "schema", code: "schema.generatedAt_format", detail, location };
  }
  if (p0 === "generatedBy") {
    return { gate: "schema", code: "schema.generatedBy_unknown", detail, location };
  }
  if (p0 === "promptHash") {
    return { gate: "schema", code: "schema.promptHash_format", detail, location };
  }
  if (p0 === "category") {
    return { gate: "schema", code: "schema.category_invalid", detail, location };
  }
  if (p0 === "supportedLooks") {
    // Empty array → too_small at path length 1.
    // Unknown member → invalid_enum_value at path length 2.
    if (path.length === 1) {
      return { gate: "schema", code: "schema.supportedLooks_empty", detail, location };
    }
    return { gate: "schema", code: "schema.supportedLooks_unknown", detail, location };
  }
  if (p0 === "formatVersions") {
    if (path.length === 1) {
      return { gate: "schema", code: "schema.formatVersions_empty", detail, location };
    }
    return { gate: "schema", code: "schema.formatVersions_unknown", detail, location };
  }
  if (p0 === "props") {
    if (path[1] === "schema") {
      // schema array itself: too_big = too many props.
      if (path.length === 2 && issue.code === "too_big") {
        return { gate: "schema", code: "schema.too_many_props", detail, location };
      }
      // schema[i].name → prop_name_format
      if (path[3] === "name") {
        return { gate: "schema", code: "schema.prop_name_format", detail, location };
      }
      // schema[i].type → prop_type_unknown
      if (path[3] === "type") {
        return { gate: "schema", code: "schema.prop_type_unknown", detail, location };
      }
      // Fall through: any other shape failure inside an entry.
      return { gate: "schema", code: "schema.default_shape", detail, location };
    }
    if (path[1] === "default") {
      return { gate: "schema", code: "schema.default_shape", detail, location };
    }
    // props itself bad shape.
    return { gate: "schema", code: "schema.default_shape", detail, location };
  }
  if (p0 === "html") {
    return { gate: "schema", code: "schema.html_too_long", detail, location };
  }
  if (p0 === "css") {
    return { gate: "schema", code: "schema.css_too_long", detail, location };
  }

  // Anything else: an unrecognized top-level field caught by .strict(),
  // or a path we don't have a specific code for. Use a generic code.
  if (issue.code === "unrecognized_keys") {
    return { gate: "schema", code: "schema.unknown_field", detail, location };
  }
  return { gate: "schema", code: "schema.invalid", detail, location };
}

function runSchemaGate(parsed: unknown):
  | { ok: true; value: AiCssAnimationV1 }
  | { ok: false; reasons: ValidationReason[] } {
  const result = SchemaShape.safeParse(parsed);
  if (result.success) {
    return { ok: true, value: result.data as unknown as AiCssAnimationV1 };
  }
  const reasons = result.error.issues.map(mapSchemaIssue);
  return { ok: false, reasons };
}

// =================================================================
// Mustache-lite tokeniser (shared by HTML gate strip + consistency
// gate var extraction). Mirrors aiTemplateEvaluator.ts whitespace
// tolerance: `{{ name }}` is the same token as `{{name}}`.
// =================================================================

/** Strip all `{{...}}` placeholders from the template, leaving only
 *  the static HTML for DOM parsing. `{{#x}}…{{/x}}` blocks are
 *  removed wholesale (their loop body would be unparseable in the
 *  general case — the body may contain partial tags whose closers
 *  live in the schema, etc.). Scalar `{{var}}` and `{{.}}` are
 *  replaced with empty string. */
function stripPlaceholders(html: string): string {
  const out: string[] = [];
  let i = 0;
  const len = html.length;
  while (i < len) {
    const open = html.indexOf("{{", i);
    if (open === -1) {
      out.push(html.slice(i));
      break;
    }
    out.push(html.slice(i, open));
    const close = html.indexOf("}}", open + 2);
    if (close === -1) {
      // Unclosed brace: surface the residue so parse5 sees a stray
      // `{{...` and either fails or produces text nodes the walker
      // doesn't care about.
      out.push(html.slice(open));
      break;
    }
    const token = html.slice(open + 2, close).trim();
    if (token.startsWith("#")) {
      // Opener: find matching closer `{{/name}}` (no whitespace in
      // the closer, matching the evaluator's indexOf-based lookup).
      const name = token.slice(1).trim();
      const closeTag = `{{/${name}}}`;
      const endIdx = html.indexOf(closeTag, close + 2);
      if (endIdx === -1) {
        // Unmatched opener: advance past the opener and keep
        // scanning; the HTML gate will see whatever is left and
        // either parse it or surface html.parse_failed.
        i = close + 2;
        continue;
      }
      i = endIdx + closeTag.length;
      continue;
    }
    // Scalar var, `{{.}}`, or a stray `{{/x}}` — drop.
    i = close + 2;
  }
  return out.join("");
}

/** Extract variable names from a template. Returns scalars
 *  (`{{name}}`) and arrays (`{{#name}}`) separately so the
 *  consistency gate can match them against `props.schema`
 *  positionally. `{{.}}` and `{{/x}}` are not variable references
 *  — `.` is a loop-item reference, `/x` is a closer. */
function extractVarNames(html: string): { scalars: Set<string>; arrays: Set<string> } {
  const scalars = new Set<string>();
  const arrays = new Set<string>();
  let i = 0;
  const len = html.length;
  while (i < len) {
    const open = html.indexOf("{{", i);
    if (open === -1) break;
    const close = html.indexOf("}}", open + 2);
    if (close === -1) break;
    const token = html.slice(open + 2, close).trim();
    if (token === "" || token === "." || token.startsWith("/")) {
      // skip
    } else if (token.startsWith("#")) {
      const name = token.slice(1).trim();
      if (name) arrays.add(name);
    } else {
      scalars.add(token);
    }
    i = close + 2;
  }
  return { scalars, arrays };
}

// =================================================================
// Gate 2: HTML
// =================================================================

type Parse5Node = {
  nodeName: string;
  tagName?: string;
  attrs?: Array<{ name: string; value: string }>;
  childNodes?: Parse5Node[];
};

function runHtmlGate(value: AiCssAnimationV1, reasons: ValidationReason[]): void {
  const stripped = stripPlaceholders(value.html);
  let frag: Parse5Node;
  try {
    frag = parseFragment(stripped) as unknown as Parse5Node;
  } catch (err) {
    reasons.push({
      gate: "html",
      code: "html.parse_failed",
      detail: `parse5 failed: ${(err as Error).message}`,
    });
    return;
  }
  walkHtmlNodes(frag, reasons, "html");
}

function walkHtmlNodes(
  node: Parse5Node,
  reasons: ValidationReason[],
  path: string,
): void {
  const children = node.childNodes ?? [];
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    const cpath = `${path}.children[${i}]`;
    // Text + comment nodes have nodeName like '#text' / '#comment'.
    // They cannot carry attributes; recursing into them is pointless.
    if (!child.tagName) continue;

    const tagName = child.tagName.toLowerCase();
    if (!HTML_TAG_ALLOWLIST.has(tagName)) {
      reasons.push({
        gate: "html",
        code: "html.disallowed_tag",
        detail: `tag <${tagName}> is not in the allowlist`,
        location: cpath,
      });
      // Don't recurse into a rejected tag — its descendants are
      // unreachable in the final DOM (the parent tag is being
      // rejected, so descendants would never render).
      continue;
    }

    for (const attr of child.attrs ?? []) {
      checkHtmlAttribute(attr, reasons, `${cpath}.attr[${attr.name}]`);
    }
    walkHtmlNodes(child, reasons, cpath);
  }
}

function checkHtmlAttribute(
  attr: { name: string; value: string },
  reasons: ValidationReason[],
  loc: string,
): void {
  // parse5 lower-cases attribute names per HTML spec, but we
  // normalise defensively in case a non-default tree adapter is
  // ever swapped in.
  const name = attr.name.toLowerCase();

  // Event handler — onclick, onload, onerror, onmouseover, ...
  if (name.startsWith("on")) {
    reasons.push({
      gate: "html",
      code: "html.event_handler_attr",
      detail: `event handler attribute "${attr.name}"`,
      location: loc,
    });
    return;
  }

  if (HTML_URL_ATTRS.has(name)) {
    reasons.push({
      gate: "html",
      code: "html.url_attr",
      detail: `URL-bearing attribute "${attr.name}" is forbidden`,
      location: loc,
    });
    return;
  }

  if (
    HTML_NS_ATTRS.has(name) ||
    name.startsWith("xlink:") ||
    name.startsWith("xmlns:")
  ) {
    reasons.push({
      gate: "html",
      code: "html.namespace_attr",
      detail: `namespace attribute "${attr.name}"`,
      location: loc,
    });
    return;
  }

  // HTML id attribute. Distinct from the top-level `id` field; an
  // HTML id would let an external rule target this element and
  // escape `[data-anim-id]` scope.
  if (name === "id") {
    reasons.push({
      gate: "html",
      code: "html.html_id_attr",
      detail: `HTML id="..." attribute is forbidden (would escape data-anim-id scope)`,
      location: loc,
    });
    return;
  }

  // Allowed attrs: class, data-anim-id, data-look, data-slot,
  // data-ai-*. Style is allowed but its value is gated separately.
  if (name === "class") return;
  if (name === "data-anim-id") return;
  if (name === "data-look") return;
  if (name === "data-slot") return;
  if (name.startsWith("data-ai-")) return;

  if (name === "style") {
    checkInlineStyle(attr.value, reasons, loc);
    return;
  }

  reasons.push({
    gate: "html",
    code: "html.disallowed_attr",
    detail: `attribute "${attr.name}" is not in the allowlist`,
    location: loc,
  });
}

/** Inline-style validator. Stricter than the stylesheet position
 *  rule: rejects both `fixed` AND `absolute` because inline style
 *  bypasses the [data-anim-id] selector scope entirely. Any
 *  `url(...)` is rejected outright — stylesheet is the only place
 *  url() may appear, and only for tiny data:image/svg+xml payloads. */
function checkInlineStyle(
  styleValue: string,
  reasons: ValidationReason[],
  loc: string,
): void {
  let ast: cssTree.CssNode;
  try {
    ast = cssTree.parse(styleValue, { context: "declarationList" });
  } catch (err) {
    reasons.push({
      gate: "html",
      code: "html.disallowed_inline_style",
      detail: `inline style failed to parse: ${(err as Error).message}`,
      location: loc,
    });
    return;
  }

  let bad: string | null = null;
  cssTree.walk(ast, (node) => {
    if (bad) return;
    if (node.type === "Declaration") {
      const prop = node.property.toLowerCase();
      if (prop === "position") {
        const valStr = cssTree.generate(node.value).toLowerCase().trim();
        // Match whole-keyword `fixed`/`absolute`. `position: sticky` /
        // `relative` / `static` remain allowed inline.
        if (/\b(fixed|absolute)\b/.test(valStr)) {
          bad = `position: ${valStr}`;
        }
      }
    }
    if (node.type === "Url") {
      bad = `url(${String(node.value).slice(0, 60)})`;
    }
  });

  if (bad) {
    reasons.push({
      gate: "html",
      code: "html.disallowed_inline_style",
      detail: `inline style contains forbidden ${bad}`,
      location: loc,
    });
  }
}

// =================================================================
// Gate 3: CSS
// =================================================================

function runCssGate(value: AiCssAnimationV1, reasons: ValidationReason[]): void {
  let ast: cssTree.CssNode;
  try {
    ast = cssTree.parse(value.css, { positions: true });
  } catch (err) {
    reasons.push({
      gate: "css",
      code: "css.parse_failed",
      detail: `css-tree failed: ${(err as Error).message}`,
    });
    return;
  }

  const idSuffix = value.id.slice(3); // strip "ai_" prefix.
  const keyframeNameRe = new RegExp(
    `^ai-${escapeRegex(idSuffix)}-[a-zA-Z][a-zA-Z0-9_-]*$`,
  );
  const expectedScopeValue = value.id;

  // Walk top-level only (we recurse manually so we can scope the
  // visitor state). css-tree's `walk` with `enter`/`leave` is
  // tempting but the explicit traversal is easier to audit.
  if (ast.type !== "StyleSheet") return;
  for (const child of ast.children) {
    if (child.type === "Rule") {
      checkRule(child, expectedScopeValue, reasons);
    } else if (child.type === "Atrule") {
      checkAtrule(child, keyframeNameRe, reasons);
    }
    // Anything else at top level (Raw, Comment, etc.) is harmless.
  }
}

function checkAtrule(
  node: cssTree.Atrule,
  keyframeNameRe: RegExp,
  reasons: ValidationReason[],
): void {
  const name = node.name.toLowerCase();
  if (DISALLOWED_AT_RULES.has(name)) {
    reasons.push({
      gate: "css",
      code: "css.disallowed_at_rule",
      detail: `@${node.name} is not allowed`,
      location: locOf(node, "atrule"),
    });
    return;
  }
  if (name === "keyframes" || name === "-webkit-keyframes") {
    // Name check.
    const preludeText = node.prelude ? cssTree.generate(node.prelude).trim() : "";
    if (!keyframeNameRe.test(preludeText)) {
      reasons.push({
        gate: "css",
        code: "css.selector_out_of_scope",
        detail: `@keyframes name "${preludeText}" does not match expected pattern ai-<idSuffix>-<name>`,
        location: locOf(node, "keyframes"),
      });
    }
    // Walk keyframe block decls: reject transform-origin animation,
    // and still apply value-level checks (viewport units, url(),
    // expression()). The animation-budget check does NOT fire inside
    // keyframes because animation-* properties are meaningless there
    // per CSS spec.
    if (node.block) {
      cssTree.walk(node.block, (inner) => {
        if (inner.type === "Declaration") {
          const prop = inner.property.toLowerCase();
          if (prop === "transform-origin") {
            reasons.push({
              gate: "css",
              code: "css.animated_transform_origin",
              detail: `transform-origin animated inside @keyframes (Chrome rendering bug per dev-plan)`,
              location: locOf(inner, "keyframes.decl"),
            });
          }
          checkDeclarationValueOnly(inner, reasons);
        }
      });
    }
  }
  // Other @-rules (e.g. @media, @supports) are not in the spec's
  // allowlist OR denylist. Fail closed: reject anything we don't
  // explicitly recognise.
  if (name !== "keyframes" && name !== "-webkit-keyframes" && !DISALLOWED_AT_RULES.has(name)) {
    reasons.push({
      gate: "css",
      code: "css.disallowed_at_rule",
      detail: `@${node.name} is not in the allowlist (only @keyframes permitted at the top level)`,
      location: locOf(node, "atrule"),
    });
  }
}

function checkRule(
  node: cssTree.Rule,
  expectedScopeValue: string,
  reasons: ValidationReason[],
): void {
  // Reject rules whose prelude is not a SelectorList.
  // css-tree emits a Raw prelude for malformed selectors (error recovery). Accepting
  // such a rule's declarations would bypass the scope gate entirely.
  if (!node.prelude || node.prelude.type !== "SelectorList") {
    reasons.push({
      gate: "css",
      code: "css.invalid_prelude",
      detail: `CSS rule has unexpected prelude type '${node.prelude?.type ?? "none"}'; only SelectorList is accepted`,
      location: locOf(node, "rule"),
    });
    return; // Do NOT walk block — declarations in an unscoped rule are rejected.
  }

  // Selector list scope check. (Prelude is guaranteed SelectorList by the
  // guard above.)
  for (const sel of node.prelude.children) {
    if (sel.type !== "Selector") continue;
    const first = findFirstSignificantChild(sel);
    if (
      !first ||
      first.type !== "AttributeSelector" ||
      first.name?.name?.toLowerCase() !== "data-anim-id" ||
      getAttrSelectorValue(first) !== expectedScopeValue
    ) {
      const selStr = cssTree.generate(sel).trim();
      reasons.push({
        gate: "css",
        code: "css.selector_out_of_scope",
        detail: `selector "${selStr}" does not start with [data-anim-id="${expectedScopeValue}"]`,
        location: locOf(node, "selector"),
      });
    }
  }

  // Walk block declarations once, building two parallel pieces of
  // state: (a) the per-declaration value-level checks (viewport
  // units, url(), expression(), denied properties); (b) a collected
  // list of animation-related declarations to feed the budget check.
  //
  // Per A3 spec: "For every selector with at least one of animation,
  // animation-name, animation-duration" — those three are the
  // trigger. Rules that declare ONLY animation-delay,
  // animation-fill-mode, or animation-iteration-count (like the
  // :nth-child(N) selectors in slide-stat-trio that only set
  // animation-delay) are NOT subject to the budget check because the
  // surrounding rule with name+duration carries the budget. Adding
  // delay-only rules to the trigger would force authors to repeat
  // fill-mode on every per-child rule, which the fixtures don't.
  const animDecls: cssTree.Declaration[] = [];
  let hasBudgetTrigger = false;
  if (node.block) {
    for (const child of node.block.children) {
      if (child.type !== "Declaration") continue;
      const prop = child.property.toLowerCase();
      checkDeclarationProperty(child, reasons);
      checkDeclarationValueOnly(child, reasons);
      if (
        prop === "animation" ||
        prop === "animation-name" ||
        prop === "animation-duration" ||
        prop === "animation-delay" ||
        prop === "animation-iteration-count" ||
        prop === "animation-fill-mode"
      ) {
        animDecls.push(child);
      }
      if (
        prop === "animation" ||
        prop === "animation-name" ||
        prop === "animation-duration"
      ) {
        hasBudgetTrigger = true;
      }
    }
  }
  if (hasBudgetTrigger) {
    checkAnimationBudget(animDecls, reasons, locOf(node, "rule"));
  }
}

/** Property-level denials (anywhere they appear, including inside
 *  keyframe blocks — but checkDeclarationValueOnly is the only one
 *  invoked from inside keyframes since animation-* isn't valid there).
 *  Currently: behavior, -moz-binding, and the conditional position:fixed. */
function checkDeclarationProperty(
  decl: cssTree.Declaration,
  reasons: ValidationReason[],
): void {
  const prop = decl.property.toLowerCase();

  if (DISALLOWED_PROPERTIES.has(prop)) {
    reasons.push({
      gate: "css",
      code: "css.disallowed_property",
      detail: `property "${decl.property}" is denied`,
      location: locOf(decl, "decl"),
    });
  }

  if (prop === "position") {
    const valStr = cssTree.generate(decl.value).toLowerCase().trim();
    if (/\bfixed\b/.test(valStr)) {
      reasons.push({
        gate: "css",
        code: "css.disallowed_property",
        detail: `position: fixed is forbidden in stylesheet rules`,
        location: locOf(decl, "decl"),
      });
    }
  }
}

/** Value-level denials: unparseable (Raw) values, viewport units,
 *  url() with disallowed scheme, and any CSS function outside the
 *  explicit allowlist. Called for every Declaration in both top-level
 *  rules AND keyframe blocks. Fail-closed: unknown function → reject. */
function checkDeclarationValueOnly(
  decl: cssTree.Declaration,
  reasons: ValidationReason[],
): void {
  cssTree.walk(decl.value, (node) => {
    // Reject Raw value nodes — css-tree emits these for syntax it cannot
    // parse. Unknown/unparseable CSS values must not be accepted.
    if (node.type === "Raw") {
      reasons.push({
        gate: "css",
        code: "css.raw_value",
        detail: `unparseable CSS value in property "${decl.property}"; only known CSS syntax is accepted`,
        location: locOf(decl, "decl"),
      });
      return;
    }

    if (node.type === "Dimension") {
      const unit = node.unit.toLowerCase();
      if (VIEWPORT_UNITS.has(unit)) {
        reasons.push({
          gate: "css",
          code: "css.viewport_unit",
          detail: `viewport unit "${unit}" in property "${decl.property}"`,
          location: locOf(decl, "decl"),
        });
      }
    }

    if (node.type === "Url") {
      validateUrl(node.value, decl.property, reasons, locOf(decl, "decl"));
    }

    if (node.type === "Function") {
      const name = node.name.toLowerCase();
      // Allowlist, not denylist: any function not explicitly permitted
      // is rejected. `expression(...)` and image-loading functions
      // (image-set, cross-fade, -webkit-image-set, paint, env, ...) all
      // fall through to this rejection because they aren't listed.
      if (!ALLOWED_CSS_FUNCTIONS.has(name)) {
        reasons.push({
          gate: "css",
          code: "css.disallowed_function",
          detail: `CSS function "${node.name}" is not in the allowed function list (property "${decl.property}")`,
          location: locOf(decl, "decl"),
        });
      }
      // Do NOT return early — walk into function args so Url nodes
      // nested inside (e.g. image-set(url(...))) are still checked.
    }
  });
}

function validateUrl(
  rawUrl: string,
  prop: string,
  reasons: ValidationReason[],
  loc: string,
): void {
  // No url() form is accepted. The former carve-out for
  // data:image/svg+xml was dropped (D3): the SVG body was never
  // parsed, so an attacker could embed <image href='https://...'>,
  // <use href='external'>, <script>, or <foreignObject> and trigger
  // an external fetch / code path on render. Length alone is not a
  // safe gate, and no shipped animation relies on url() — so the only
  // safe posture is to reject every url(), regardless of scheme.
  const trimmed = rawUrl.trim();
  reasons.push({
    gate: "css",
    code: "css.disallowed_url",
    detail: `url() is not allowed in "${prop}": ${trimmed.slice(0, 80)}`,
    location: loc,
  });
}

// -----------------------------------------------------------------
// Animation budget — per-rule
// -----------------------------------------------------------------
//
// Known limitation (per A3 spec): we only check rules that declare
// animation, animation-name, OR animation-duration. A rule that
// declares ONLY animation-delay slips past — but the spec is explicit
// about this scope: "For every selector with at least one of
// animation, animation-name, animation-duration". An attacker could
// in principle split anim props across two rules to evade the
// check; future work could merge per-selector decls across rules.
// For Phase A3 the per-rule check is sufficient and matches the spec.
//
// Multi-animation lists (animation: a 0.3s, b 0.5s) are checked
// per item independently.

interface AnimItem {
  duration?: number; // seconds
  delay?: number;    // seconds (may be negative)
  iteration?: string; // raw text — "1", "infinite", "2.5", ...
  fillMode?: string;  // lowercased ident — "both", "forwards", ...
}

function checkAnimationBudget(
  decls: cssTree.Declaration[],
  reasons: ValidationReason[],
  loc: string,
): void {
  // First pass: classify decls into shorthand and longhand pieces.
  let shorthand: AnimItem[] | null = null;
  const longhand = {
    durations: undefined as number[] | undefined,
    delays: undefined as number[] | undefined,
    iterations: undefined as string[] | undefined,
    fillModes: undefined as string[] | undefined,
    names: undefined as string[] | undefined,
  };

  for (const decl of decls) {
    const prop = decl.property.toLowerCase();
    if (prop === "animation") {
      shorthand = parseAnimationShorthand(decl.value);
    } else if (prop === "animation-name") {
      longhand.names = parseListOfIdents(decl.value);
    } else if (prop === "animation-duration") {
      longhand.durations = parseListOfTimes(decl.value);
    } else if (prop === "animation-delay") {
      longhand.delays = parseListOfTimes(decl.value);
    } else if (prop === "animation-iteration-count") {
      longhand.iterations = parseListOfRaw(decl.value);
    } else if (prop === "animation-fill-mode") {
      longhand.fillModes = parseListOfIdents(decl.value).map((s) =>
        s.toLowerCase(),
      );
    }
  }

  // Determine animation count from whichever list is longest.
  const counts: number[] = [];
  if (shorthand) counts.push(shorthand.length);
  if (longhand.names) counts.push(longhand.names.length);
  if (longhand.durations) counts.push(longhand.durations.length);
  if (longhand.delays) counts.push(longhand.delays.length);
  if (longhand.iterations) counts.push(longhand.iterations.length);
  if (longhand.fillModes) counts.push(longhand.fillModes.length);
  const itemCount = counts.length === 0 ? 1 : Math.max(...counts);

  for (let i = 0; i < itemCount; i++) {
    const shItem = shorthand ? shorthand[i % shorthand.length] : undefined;
    const duration =
      pickByIndex(longhand.durations, i) ?? shItem?.duration ?? null;
    const delay = pickByIndex(longhand.delays, i) ?? shItem?.delay ?? null;
    const iteration =
      pickByIndex(longhand.iterations, i) ?? shItem?.iteration ?? null;
    const fillMode =
      pickByIndex(longhand.fillModes, i) ?? shItem?.fillMode ?? null;

    // 1. duration + max(0, delay) ≤ 1.2s
    if (duration !== null && Number.isFinite(duration)) {
      const positiveDelay = Math.max(0, delay ?? 0);
      const total = duration + positiveDelay;
      if (total > ANIMATION_BUDGET_S + 1e-9) {
        reasons.push({
          gate: "css",
          code: "css.animation_too_long",
          detail: `animation[${i}] duration ${duration}s + delay ${positiveDelay}s = ${total.toFixed(3)}s exceeds ${ANIMATION_BUDGET_S}s budget`,
          location: loc,
        });
      }
    }

    // 2. iteration-count must be 1 or absent.
    if (iteration !== null) {
      const v = iteration.trim().toLowerCase();
      if (v !== "1") {
        reasons.push({
          gate: "css",
          code: "css.bad_iteration_count",
          detail: `animation[${i}] iteration-count "${iteration}" must be exactly 1`,
          location: loc,
        });
      }
    }

    // 3. fill-mode must be both | forwards.
    const fm = fillMode === null ? null : fillMode.trim().toLowerCase();
    if (fm !== "both" && fm !== "forwards") {
      reasons.push({
        gate: "css",
        code: "css.missing_fill_mode",
        detail: `animation[${i}] fill-mode "${fm ?? "absent"}" must be both or forwards`,
        location: loc,
      });
    }
  }
}

function pickByIndex<T>(arr: T[] | undefined, i: number): T | null {
  if (!arr || arr.length === 0) return null;
  return arr[i % arr.length];
}

function parseListOfTimes(value: cssTree.CssNode): number[] {
  if (value.type !== "Value") return [];
  const items: number[] = [];
  let current: number | null = null;
  for (const child of value.children) {
    if (child.type === "Operator" && child.value === ",") {
      items.push(current ?? 0);
      current = null;
      continue;
    }
    if (child.type === "Dimension") {
      const v = Number(child.value);
      if (!Number.isFinite(v)) continue;
      const unit = child.unit.toLowerCase();
      if (unit === "s") current = v;
      else if (unit === "ms") current = v / 1000;
    } else if (child.type === "Number") {
      // animation-duration: 0 — unitless zero is valid CSS.
      const v = Number(child.value);
      if (v === 0) current = 0;
    }
  }
  if (current !== null) items.push(current);
  return items;
}

function parseListOfIdents(value: cssTree.CssNode): string[] {
  if (value.type !== "Value") return [];
  const items: string[] = [];
  let current: string | null = null;
  for (const child of value.children) {
    if (child.type === "Operator" && child.value === ",") {
      items.push(current ?? "");
      current = null;
      continue;
    }
    if (child.type === "Identifier") {
      current = child.name;
    }
  }
  if (current !== null) items.push(current);
  return items;
}

function parseListOfRaw(value: cssTree.CssNode): string[] {
  if (value.type !== "Value") return [];
  const items: string[] = [];
  let parts: string[] = [];
  for (const child of value.children) {
    if (child.type === "Operator" && child.value === ",") {
      items.push(parts.join("").trim());
      parts = [];
      continue;
    }
    if (child.type === "WhiteSpace") {
      parts.push(" ");
      continue;
    }
    parts.push(cssTree.generate(child));
  }
  items.push(parts.join("").trim());
  return items;
}

function parseAnimationShorthand(value: cssTree.CssNode): AnimItem[] {
  if (value.type !== "Value") return [];
  // Split children by Operator(",") into per-animation groups.
  const groups: cssTree.CssNode[][] = [[]];
  for (const child of value.children) {
    if (child.type === "Operator" && child.value === ",") {
      groups.push([]);
      continue;
    }
    groups[groups.length - 1].push(child);
  }

  return groups.map((group) => {
    const item: AnimItem = {};
    let timeCount = 0;
    for (const node of group) {
      if (node.type === "WhiteSpace") continue;
      if (node.type === "Dimension") {
        const v = Number(node.value);
        if (!Number.isFinite(v)) continue;
        const unit = node.unit.toLowerCase();
        const seconds = unit === "ms" ? v / 1000 : unit === "s" ? v : null;
        if (seconds === null) continue;
        if (timeCount === 0) item.duration = seconds;
        else if (timeCount === 1) item.delay = seconds;
        timeCount++;
      } else if (node.type === "Number") {
        // Per CSS spec, a bare number in `animation:` is iteration-count.
        item.iteration = String(node.value);
      } else if (node.type === "Identifier") {
        const lower = node.name.toLowerCase();
        if (lower === "infinite") {
          item.iteration = "infinite";
        } else if (
          lower === "none" ||
          lower === "forwards" ||
          lower === "backwards" ||
          lower === "both"
        ) {
          item.fillMode = lower;
        }
        // Other idents (timing-function, direction, play-state, name)
        // don't feed the budget check — silently absorbed.
      }
      // Function nodes (cubic-bezier, steps) are timing-functions; ignore.
    }
    return item;
  });
}

// -----------------------------------------------------------------
// CSS AST helpers
// -----------------------------------------------------------------

function findFirstSignificantChild(sel: cssTree.Selector): cssTree.CssNode | null {
  for (const child of sel.children) {
    if (child.type === "WhiteSpace") continue;
    return child;
  }
  return null;
}

function getAttrSelectorValue(node: cssTree.AttributeSelector): string {
  if (!node.value) return "";
  if (node.value.type === "String") {
    const raw = node.value.value;
    // css-tree's StringNode keeps the surrounding quotes in `value`.
    if (
      raw.length >= 2 &&
      (raw[0] === '"' || raw[0] === "'") &&
      raw[raw.length - 1] === raw[0]
    ) {
      return raw.slice(1, -1);
    }
    return raw;
  }
  if (node.value.type === "Identifier") return node.value.name;
  return "";
}

function locOf(node: cssTree.CssNode, hint: string): string {
  const loc = (node as { loc?: cssTree.CssLocation }).loc;
  if (loc?.start) return `css.${hint}.line${loc.start.line}`;
  return `css.${hint}`;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// =================================================================
// Gate 4: self-consistency
// =================================================================

function runConsistencyGate(
  value: AiCssAnimationV1,
  reasons: ValidationReason[],
): void {
  // (1) HTML data-anim-id mismatch.
  const stripped = stripPlaceholders(value.html);
  let frag: Parse5Node | null = null;
  try {
    frag = parseFragment(stripped) as unknown as Parse5Node;
  } catch {
    // The HTML gate already reported parse_failed; skip the
    // consistency walk so we don't double-report.
  }
  if (frag) walkForAnimIdConsistency(frag, value.id, reasons);

  // (2) Template variable declarations.
  const { scalars, arrays } = extractVarNames(value.html);
  const schemaByName = new Map(
    value.props.schema.map((s) => [s.name, s] as const),
  );

  for (const name of scalars) {
    if (!schemaByName.has(name)) {
      reasons.push({
        gate: "self_consistency",
        code: "consistency.undeclared_var",
        detail: `template variable "{{${name}}}" not in props.schema`,
        location: `html.var[${name}]`,
      });
    }
  }
  for (const name of arrays) {
    if (!schemaByName.has(name)) {
      reasons.push({
        gate: "self_consistency",
        code: "consistency.undeclared_var",
        detail: `template variable "{{#${name}}}" not in props.schema`,
        location: `html.var[${name}]`,
      });
    }
  }

  // (3) Every required schema entry must be referenced (orphan reject).
  for (let i = 0; i < value.props.schema.length; i++) {
    const entry = value.props.schema[i];
    if (!entry.required) continue;
    if (!scalars.has(entry.name) && !arrays.has(entry.name)) {
      reasons.push({
        gate: "self_consistency",
        code: "consistency.orphan_required_prop",
        detail: `required prop "${entry.name}" is not referenced in html`,
        location: `props.schema[${i}].name`,
      });
    }
  }

  // (4) props.default + schema.defaultValue cover required entries
  // AND satisfy type + length constraints.
  const defaults = value.props.default ?? {};
  for (let i = 0; i < value.props.schema.length; i++) {
    const entry = value.props.schema[i];
    if (!entry.required) continue;
    const hasUserDefault = Object.prototype.hasOwnProperty.call(
      defaults,
      entry.name,
    );
    const hasFieldDefault = entry.defaultValue !== undefined;
    if (!hasUserDefault && !hasFieldDefault) {
      reasons.push({
        gate: "self_consistency",
        code: "consistency.no_default_for_required",
        detail: `required prop "${entry.name}" has no default in props.default or props.schema[].defaultValue`,
        location: `props.schema[${i}].name`,
      });
      continue;
    }
    // If either is present, both (where present) must be valid.
    const candidates: Array<{ source: string; value: unknown }> = [];
    if (hasUserDefault) {
      candidates.push({ source: "props.default", value: defaults[entry.name] });
    }
    if (hasFieldDefault) {
      candidates.push({ source: "schema.defaultValue", value: entry.defaultValue });
    }
    for (const c of candidates) {
      if (!validateDefaultValue(c.value, entry)) {
        reasons.push({
          gate: "self_consistency",
          code: "consistency.default_invalid",
          detail: `${c.source} for "${entry.name}" violates type or length constraints`,
          location: `props.schema[${i}].name`,
        });
        break;
      }
    }
  }
}

function validateDefaultValue(
  value: unknown,
  entry: AiCssAnimationV1["props"]["schema"][number],
): boolean {
  if (entry.type === "string") {
    if (typeof value !== "string") return false;
    if (entry.minLen !== undefined && value.length < entry.minLen) return false;
    if (entry.maxLen !== undefined && value.length > entry.maxLen) return false;
    return true;
  }
  if (entry.type === "string[]") {
    if (!Array.isArray(value)) return false;
    if (!value.every((v) => typeof v === "string")) return false;
    if (entry.minLen !== undefined && value.length < entry.minLen) return false;
    if (entry.maxLen !== undefined && value.length > entry.maxLen) return false;
    return true;
  }
  if (entry.type === "number") {
    return typeof value === "number" && Number.isFinite(value);
  }
  if (entry.type === "boolean") {
    return typeof value === "boolean";
  }
  return false;
}

function walkForAnimIdConsistency(
  node: Parse5Node,
  expectedId: string,
  reasons: ValidationReason[],
): void {
  if (node.attrs) {
    for (const attr of node.attrs) {
      if (
        attr.name.toLowerCase() === "data-anim-id" &&
        attr.value !== expectedId
      ) {
        reasons.push({
          gate: "self_consistency",
          code: "consistency.html_id_mismatch",
          detail: `data-anim-id="${attr.value}" does not match top-level id "${expectedId}"`,
          location: "html.attr[data-anim-id]",
        });
      }
    }
  }
  for (const child of node.childNodes ?? []) {
    if (child.tagName) walkForAnimIdConsistency(child, expectedId, reasons);
  }
}

// =================================================================
// Public entry
// =================================================================

/** Validate and sanitize an AI animation candidate. Returns either
 *  the typed AiCssAnimationV1 (on success) or a structured list of
 *  reasons (on rejection). Pure. No side effects.
 *
 *  Input is `unknown` because the caller has just JSON.parsed
 *  arbitrary text. */
export function validateAndSanitize(parsed: unknown): SanitizerResult {
  // Gate 1 — schema. Short-circuit on failure: the other gates
  // type-assume an AiCssAnimationV1 value and can't run meaningfully
  // without it.
  const schemaResult = runSchemaGate(parsed);
  if (!schemaResult.ok) return schemaResult;

  const value = schemaResult.value;
  const reasons: ValidationReason[] = [];

  // Gates 2-4 — independent. Each collects ALL its reasons; the
  // final result aggregates so a manual-paste author sees the
  // complete diagnostic set per round-trip.
  runHtmlGate(value, reasons);
  runCssGate(value, reasons);
  // No injection gate for label/description: these fields are HTML-escaped at render.
  // Context-correct escaping is the security control; a substring denylist here
  // provides no additional protection and risks false positives.
  runConsistencyGate(value, reasons);

  if (reasons.length > 0) return { ok: false, reasons };
  return { ok: true, value };
}
