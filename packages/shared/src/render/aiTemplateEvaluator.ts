/** v0.32 Phase A2 — Mustache-lite template evaluator for AI-generated
 *  animations.
 *
 *  Grammar (locked at v0.32; future changes require a schemaVersion bump):
 *    {{name}}             — variable interpolation, HTML-escaped
 *    {{ name }}           — whitespace tolerated inside braces
 *    {{#name}}…{{/name}}  — array iteration
 *    {{.}}                — current item inside an iteration block
 *
 *  Not supported (parser throws):
 *    - Nested iteration
 *    - Unclosed tags / loops / mismatched closers
 *
 *  Prop resolution:
 *    - Each schema entry resolves against userProps with type + length
 *      validation; failure falls back to schema.defaultValue then to
 *      the type's zero value, with a one-shot console.warn.
 *    - String / string[] maxLen clamps silently; minLen warns but
 *      still renders.
 *    - Props passed in userProps but absent from schema are ignored.
 *
 *  Pure function. No mutation of inputs. No I/O. No side effects
 *  other than the bounded set of console.warn calls described above.
 *  Safe to call from both browser (web app) and Node (smoke tests). */

import type { AiCssAnimationV1 } from "./aiAnimationTypes.js";

type Schema = AiCssAnimationV1["props"]["schema"];
type SchemaEntry = Schema[number];
type SchemaType = SchemaEntry["type"];

const TAG_OPEN = "{{";
const TAG_CLOSE = "}}";

/** HTML-escape every interpolated value. Matches the built-in esc()
 *  at cssAnimationLibrary.ts:72 so AI cards and hand-authored cards
 *  share the same escaping contract. Fast-path returns the source
 *  untouched when no entity chars are present (the common case),
 *  skipping five regex passes. */
function esc(s: unknown): string {
  const str = String(s ?? "");
  if (!/[&<>"']/.test(str)) return str;
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function typeMatches(value: unknown, type: SchemaType): boolean {
  if (type === "string") return typeof value === "string";
  if (type === "string[]") return Array.isArray(value) && value.every((i) => typeof i === "string");
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  return typeof value === "boolean";
}

function zeroValue(type: SchemaType): unknown {
  if (type === "string") return "";
  if (type === "string[]") return [];
  if (type === "number") return 0;
  return false;
}

function filterStrings(arr: unknown[]): string[] {
  return arr.filter((i): i is string => typeof i === "string");
}

/** Apply maxLen clamp to string / string[]. Silent (no warn) per spec. */
function clampMaxLen(value: unknown, entry: SchemaEntry): unknown {
  const m = entry.maxLen;
  if (typeof m !== "number") return value;
  if (entry.type === "string" && typeof value === "string" && value.length > m) return value.slice(0, m);
  if (entry.type === "string[]" && Array.isArray(value) && value.length > m) return value.slice(0, m);
  return value;
}

function resolveProps(
  userProps: Record<string, unknown>,
  schema: Schema,
  warnings: Set<string>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const entry of schema) {
    const { name, type } = entry;
    const raw = userProps[name];
    let value: unknown;

    if (typeMatches(raw, type)) {
      value = raw;
    } else if (type === "string[]" && Array.isArray(raw)) {
      // Mixed-type array: filter to strings, no warn (spec carve-out).
      value = filterStrings(raw);
    } else {
      // Type mismatch or absent: fall back through defaultValue → zero.
      const dv = entry.defaultValue;
      let kind: "default" | "zero";
      if (typeMatches(dv, type)) {
        value = dv;
        kind = "default";
      } else if (type === "string[]" && Array.isArray(dv)) {
        value = filterStrings(dv);
        kind = "default";
      } else {
        value = zeroValue(type);
        kind = "zero";
      }
      warnings.add(`[aiTemplateEvaluator] prop "${name}" missing/invalid, using ${kind}`);
    }

    value = clampMaxLen(value, entry);

    // minLen check on string[] only (spec is silent on string minLen).
    if (entry.type === "string[]" && typeof entry.minLen === "number" &&
        Array.isArray(value) && value.length < entry.minLen) {
      const dv = entry.defaultValue;
      let swapped = false;
      if (Array.isArray(dv)) {
        const dvClamped = clampMaxLen(filterStrings(dv), entry) as string[];
        if (dvClamped.length >= entry.minLen) { value = dvClamped; swapped = true; }
      }
      if (!swapped) {
        warnings.add(`[aiTemplateEvaluator] prop "${name}" below minLen, rendering anyway`);
      }
    }

    out[name] = value;
  }
  return out;
}

function walk(
  template: string,
  props: Record<string, unknown>,
  out: string[],
  warnings: Set<string>,
  loopItem: unknown,
): void {
  let i = 0;
  const len = template.length;
  while (i < len) {
    const open = template.indexOf(TAG_OPEN, i);
    if (open === -1) {
      out.push(template.slice(i));
      return;
    }
    if (open > i) out.push(template.slice(i, open));
    const close = template.indexOf(TAG_CLOSE, open + 2);
    if (close === -1) throw new Error(`unclosed template tag at offset ${open}`);
    const token = template.slice(open + 2, close).trim();
    const head = token.charAt(0);

    if (token === ".") {
      if (loopItem === undefined) {
        warnings.add('[aiTemplateEvaluator] {{.}} used outside loop, rendering empty');
      } else {
        out.push(esc(loopItem));
      }
    } else if (head === "#") {
      if (loopItem !== undefined) throw new Error("nested loops not supported");
      const name = token.slice(1).trim();
      const closeTag = `{{/${name}}}`;
      const closeIdx = template.indexOf(closeTag, close + 2);
      if (closeIdx === -1) throw new Error(`unclosed loop: ${name}`);
      const inner = template.slice(close + 2, closeIdx);
      const value = props[name];
      if (Array.isArray(value)) {
        for (const item of value) walk(inner, props, out, warnings, item);
      } else if (!(name in props)) {
        warnings.add(`[aiTemplateEvaluator] loop var "${name}" undeclared, rendering empty`);
      } else {
        warnings.add(`[aiTemplateEvaluator] loop var "${name}" is not an array, rendering empty`);
      }
      i = closeIdx + closeTag.length;
      continue;
    } else if (head === "/") {
      throw new Error(`unexpected closing tag: ${token.slice(1).trim()}`);
    } else if (token in props) {
      out.push(esc(props[token]));
    } else {
      warnings.add(`[aiTemplateEvaluator] unknown var "${token}", rendering empty`);
    }
    i = close + 2;
  }
}

export function evaluateTemplate(
  template: string,
  props: Record<string, unknown>,
  schema: AiCssAnimationV1["props"]["schema"],
): string {
  const warnings = new Set<string>();
  const resolved = resolveProps(props, schema, warnings);
  const out: string[] = [];
  walk(template, resolved, out, warnings, undefined);
  for (const w of warnings) console.warn(w);
  return out.join("");
}
