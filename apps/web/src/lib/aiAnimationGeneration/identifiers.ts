// apps/web/src/lib/aiAnimationGeneration/identifiers.ts
//
// v0.32 Phase A4 — Id minting + metadata stamping + identifier
// rewriting.
//
// Three pure functions, callable from the generation handler and
// from the smoke. No I/O, no React, no zustand.
//
// =================================================================
// WHY REWRITE IDS AT ALL?
// =================================================================
//
// The AI generates the id field itself (per the prompt template's
// instruction: "deterministic hash of the user prompt + your
// provider tag"). Trusting the AI's id introduces two attack
// surfaces:
//
//   1. Collision with a built-in card. CssAnimationDef ids are
//      kebab-case (no underscore prefix), and AiCssAnimationV1 ids
//      are `ai_<12>` so a strict-format check already prevents the
//      registry confusion. But two AI cards generated from
//      different prompts MUST also not collide — and AI-generated
//      ids can collide because the AI doesn't know what other ids
//      already exist in the user's store.
//
//   2. Prompt-hash fingerprinting. The AI's deterministic-hash
//      instruction means "same prompt → same id." If two users
//      share their reelchain stores (e.g. one shares an exported
//      `.reel` bundle), the ids reveal that they prompted the same
//      thing — a small leak, but a free win for an adversary.
//
// Client-side fresh random ids neutralise both. The cost is the
// CSS + HTML rewrite below: every occurrence of the AI's id must
// be replaced with the fresh id before the card lands in the store
// (because the sanitizer's scope-leakage check rejects any rule
// selector that doesn't match the card's own id, and the css-tree
// walker checks selector strings against the post-rewrite id).
//
// Three rewrite sites:
//   a. The top-level `id` field on the JSON object itself.
//   b. The CSS string: every `[data-anim-id="<old-id>"]` selector
//      AND every `@keyframes ai-<old-suffix>-<name>` block AND
//      every `animation-name: ai-<old-suffix>-<name>` declaration
//      AND every `animation:` shorthand that references such a
//      keyframe.
//   c. The HTML string: every `data-anim-id="<old-id>"` attribute
//      value.
//
// The rewrite is conservative — it never touches text content of
// HTML elements, never mutates property values that don't look
// like animation names, never re-parses CSS comments (css-tree
// strips them during walk). Defence-in-depth, not coverage maximization.

import * as cssTree from "css-tree";
import { parseFragment, serialize } from "parse5";

// =================================================================
// freshAiId
// =================================================================

/** Generate a fresh `ai_<12-lowercase-alphanumeric>` id. Uses
 *  crypto.getRandomValues — available in modern browsers and Node
 *  19+. The smoke runs under Node 20+ so the same path serves both
 *  environments without branching.
 *
 *  Why 12 chars: matches the existing convention in
 *  aiAnimationTypes.ts and the A0 fixture ids. Birthday-collision
 *  probability for 36⁶ ≈ 2.2 billion combinations is ~negligible
 *  at the per-user-store scale of "a few hundred animations max"
 *  but the rewrite path doesn't depend on collision-freeness — a
 *  duplicate id would simply overwrite the older entry in the
 *  store, which is the same behaviour as user-initiated
 *  regeneration. */
export function freshAiId(): string {
  // 8 bytes = 16 hex chars; slice to 12. Hex (0-9a-f) is a subset
  // of lowercase alphanumeric, so the result satisfies the type's
  // `/^ai_[a-z0-9]{12}$/` constraint. (We could use full base36 for
  // greater entropy per char but the type's regex is the spec and
  // hex is simpler — `padStart` keeps the leading zeros that a
  // base36 conversion would have dropped on a random small number.)
  const bytes = new Uint8Array(8);
  cryptoGetRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return "ai_" + hex.slice(0, 12);
}

/** Extract the 12-char suffix (the part after `ai_`) from an id.
 *  Throws if the id doesn't match the expected shape — the caller
 *  is responsible for passing a sanitized id (the schema gate
 *  already enforces this; the throw is a defence-in-depth assert). */
function idSuffix(id: string): string {
  if (!/^ai_[a-z0-9]{12}$/.test(id)) {
    throw new Error(`Invalid AI animation id format: "${id}"`);
  }
  return id.slice(3);
}

// =================================================================
// stampMetadata
// =================================================================

export interface StampOptions {
  /** Which path produced this animation. Maps to the schema's
   *  `generatedBy` union. */
  generatedBy: "ai_groq" | "ai_gemini" | "ai_openai" | "manual_paste";
  /** The user's original prompt text. Used to compute promptHash.
   *  For manual-paste flows where there is no user prompt, pass a
   *  short non-empty marker like "manual_paste" so the hash field
   *  stays populated and the schema gate accepts the result. */
  userPrompt: string;
}

/** Overwrite the metadata fields the host controls. Leaves
 *  everything else (id, label, description, supportedLooks,
 *  formatVersions, props, html, css) untouched — the sanitizer's
 *  schema gate validates those.
 *
 *  Note: `id` is NOT touched here — it's rewritten in
 *  rewriteIdentifiers below, which also handles the in-string
 *  occurrences. Stamping happens first because rewriteIdentifiers
 *  needs the stamped object's existing id to do the find-and-
 *  replace.
 *
 *  Returns a new shallow-cloned object — never mutates input. */
export async function stampMetadata(
  parsed: unknown,
  opts: StampOptions,
): Promise<Record<string, unknown>> {
  if (parsed === null || typeof parsed !== "object") {
    // Caller is expected to pass an object — the sanitizer's
    // schema gate would also reject non-objects, but we don't want
    // a hard `as` cast spreading bad data.
    throw new Error("stampMetadata: input is not an object");
  }
  const base = { ...(parsed as Record<string, unknown>) };

  base.schemaVersion = 1;
  base.generatedAt = new Date().toISOString();
  base.generatedBy = opts.generatedBy;
  base.promptHash = await sha256First12(opts.userPrompt);
  base.category = "ai-generated";

  return base;
}

// =================================================================
// rewriteIdentifiers
// =================================================================

/** Rewrite every occurrence of the AI's id (in the top-level
 *  field, in CSS selectors, in CSS keyframe definitions and
 *  references, and in HTML data-anim-id attributes) with a fresh
 *  host-minted id. The fresh id is passed in (not generated here)
 *  so the smoke can use deterministic ids for assertions.
 *
 *  Tolerant of partial input: if `css` is missing or malformed,
 *  the CSS rewrite step is skipped (the sanitizer will reject the
 *  card downstream); if `html` is missing or malformed, the HTML
 *  rewrite step is skipped likewise. The function never throws on
 *  bad input shape — it does the most it can and lets the
 *  sanitizer reject the result. */
export function rewriteIdentifiers(
  stamped: Record<string, unknown>,
  freshId: string,
): Record<string, unknown> {
  if (!/^ai_[a-z0-9]{12}$/.test(freshId)) {
    throw new Error(`rewriteIdentifiers: freshId "${freshId}" is malformed`);
  }

  const out = { ...stamped };
  const oldId = typeof out.id === "string" ? out.id : "";

  // If the AI didn't emit a valid id at all, just stamp the fresh
  // one in place — there's nothing to rewrite in the strings,
  // because they can't have referenced an absent id.
  if (!/^ai_[a-z0-9]{12}$/.test(oldId)) {
    out.id = freshId;
    return out;
  }

  const oldSuffix = idSuffix(oldId);
  const newSuffix = idSuffix(freshId);

  // ── CSS rewrite ────────────────────────────────────────────────
  if (typeof out.css === "string") {
    try {
      out.css = rewriteCss(out.css, oldId, freshId, oldSuffix, newSuffix);
    } catch {
      // Leave the CSS as-is; sanitizer will reject downstream with a
      // css.parse_failed reason that the user sees in the error
      // panel. Swallowing here keeps the rewriter's signature
      // simple — every failure path converges on "sanitizer
      // diagnostics."
    }
  }

  // ── HTML rewrite ───────────────────────────────────────────────
  if (typeof out.html === "string") {
    try {
      out.html = rewriteHtml(out.html, oldId, freshId);
    } catch {
      // Same rationale as CSS: leave as-is, let the sanitizer
      // produce structured reasons.
    }
  }

  // ── Top-level id ───────────────────────────────────────────────
  // Stamped AFTER the in-string rewrites so the rewriters can
  // still see the old id on the object if they needed it (they
  // don't, but ordering matters if a future revision adds a
  // rewriter that consults the object). Semantically: every
  // reference to oldId in the object — top-level included — is now
  // the new id.
  out.id = freshId;

  return out;
}

// =================================================================
// CSS rewriter
// =================================================================

/** Walk the CSS AST and rewrite identifier references:
 *    1. AttributeSelector `[data-anim-id="<oldId>"]` → newId
 *    2. Any Identifier whose name starts with `ai-<oldSuffix>-` →
 *       `ai-<newSuffix>-<rest>`. This single rule catches all three
 *       rewrite sites the spec calls out:
 *         - @keyframes prelude name (Identifier in the prelude)
 *         - animation-name declaration values (Identifier(s))
 *         - animation shorthand keyframe ref (Identifier in the
 *           mixed-token value)
 *       The `ai-<suffix>-` prefix only appears in keyframe contexts
 *       per the prompt's invariant 5; collisions with other CSS
 *       constructs (class names, custom properties, pseudo-classes)
 *       are not possible because those have distinct AST node types.
 *
 *  Other tokens (durations, easings, fill modes, …) are left
 *  byte-identical. css-tree's `generate` re-serialises with
 *  consistent whitespace/punctuation; minor formatting drift vs.
 *  the AI's original output is expected and harmless. */
function rewriteCss(
  css: string,
  oldId: string,
  newId: string,
  oldSuffix: string,
  newSuffix: string,
): string {
  const ast = cssTree.parse(css);
  const oldKeyframePrefix = `ai-${oldSuffix}-`;
  const newKeyframePrefix = `ai-${newSuffix}-`;

  cssTree.walk(ast, (node: cssTree.CssNode) => {
    // 1. [data-anim-id="<oldId>"] selectors.
    if (node.type === "AttributeSelector") {
      const attrName =
        typeof node.name === "object" && node.name && "name" in node.name
          ? (node.name.name as string)
          : "";
      if (attrName.toLowerCase() === "data-anim-id") {
        const v = node.value;
        if (v && typeof v === "object" && "type" in v) {
          if (v.type === "String") {
            // css-tree v3 stores String.value WITHOUT the surrounding
            // quotes (different from v2; the sanitizer's
            // getAttrSelectorValue has a fallback that handles both
            // shapes, and on v3 the no-quote branch is the only one
            // that fires). Match the bare value; the v2-shaped
            // fallback (value === `"oldId"` quote-inclusive) is kept
            // in case the css-tree version is ever pinned back.
            if (v.value === oldId) {
              v.value = newId;
            } else if (
              v.value === `"${oldId}"` ||
              v.value === `'${oldId}'`
            ) {
              v.value = `"${newId}"`;
            }
          } else if (v.type === "Identifier") {
            if (v.name === oldId) v.name = newId;
          }
        }
      }
    }

    // 2. Identifiers matching the keyframe naming convention. This
    //    catches: @keyframes prelude names, animation-name values,
    //    and shorthand animation: keyframe identifiers.
    if (node.type === "Identifier" && node.name.startsWith(oldKeyframePrefix)) {
      node.name = newKeyframePrefix + node.name.slice(oldKeyframePrefix.length);
    }
  });

  return cssTree.generate(ast);
}

// =================================================================
// HTML rewriter
// =================================================================

/** Walk the parse5 fragment tree and rewrite every
 *  `data-anim-id="<oldId>"` attribute value to `<newId>`. Text
 *  content of elements is left untouched: even if the AI happened
 *  to include the old id verbatim in user-visible text (extremely
 *  unlikely — there's no reason a label would mention an id —
 *  defence-in-depth: text-content references are not selector
 *  references and rewriting them would corrupt visible content).
 *
 *  Returns the re-serialised fragment HTML. parse5's serialize()
 *  preserves attribute order and whitespace stably enough for our
 *  purposes; minor formatting drift vs. the AI's original is
 *  expected and harmless. */
function rewriteHtml(html: string, oldId: string, newId: string): string {
  // Hold the typed parse5 reference for serialize() — its argument
  // is a ParentNode and parseFragment returns a DocumentFragment
  // (which extends ParentNode). The walk uses a structural
  // alias for ergonomics: parse5 nodes have `.childNodes` and (on
  // Element) `.attrs` shape that's stable enough to traverse via
  // an interface instead of importing the full tree-adapter union.
  const frag = parseFragment(html);

  type Parse5WalkNode = {
    tagName?: string;
    attrs?: Array<{ name: string; value: string }>;
    childNodes?: Parse5WalkNode[];
  };

  function walk(node: Parse5WalkNode): void {
    for (const child of node.childNodes ?? []) {
      if (child.attrs) {
        for (const attr of child.attrs) {
          if (
            attr.name.toLowerCase() === "data-anim-id" &&
            attr.value === oldId
          ) {
            attr.value = newId;
          }
        }
      }
      walk(child);
    }
  }
  walk(frag as unknown as Parse5WalkNode);

  return serialize(frag);
}

// =================================================================
// Utilities
// =================================================================

/** Compute the first 12 hex chars of SHA-256(text). Used for the
 *  promptHash field. Both browsers and Node 16+ expose Web Crypto
 *  via globalThis.crypto.subtle so the same code path serves both. */
async function sha256First12(text: string): Promise<string> {
  const enc = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", enc);
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < 6; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

/** Indirection so the smoke can shim crypto.getRandomValues if it
 *  needs deterministic ids. Production code never reads through
 *  this seam — the function just delegates to globalThis.crypto. */
function cryptoGetRandomValues(buf: Uint8Array): Uint8Array {
  return globalThis.crypto.getRandomValues(buf);
}
