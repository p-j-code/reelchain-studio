// apps/export-worker/src/exportReel/parse5Helpers.ts
//
// v0.38-phaseC2 — small, opinionated wrappers around parse5's default
// tree adapter. The exported surface is what stagingHtml.ts and
// stagingMaster.ts need to perform structural HTML mutations without
// reaching for regex.
//
// Why this lives in a sibling file (and not inline in each consumer):
// both stagingHtml.ts and stagingMaster.ts walk the parse5 tree and
// manipulate attributes. Duplicating the helpers across the two files
// would invite drift — one consumer would normalise whitespace in
// hasClass(), the other wouldn't, and a future bug would surface as
// "captions render but clone surgery skips one node" or similar. Single
// definition, single import.
//
// All helpers are pure functions over parse5's plain-object tree.
// `Element`, `Document`, `DocumentFragment`, `Node`, `Attribute` are
// re-exported as named type aliases so consumers don't need to know
// the underlying `DefaultTreeAdapterMap` / `Token.Attribute` paths.

import type { DefaultTreeAdapterMap, Token } from "parse5";

// ── Type aliases ──────────────────────────────────────────────────────

export type Document = DefaultTreeAdapterMap["document"];
export type DocumentFragment = DefaultTreeAdapterMap["documentFragment"];
export type Element = DefaultTreeAdapterMap["element"];
export type Node = DefaultTreeAdapterMap["node"];
export type ChildNode = DefaultTreeAdapterMap["childNode"];
export type ParentNode = DefaultTreeAdapterMap["parentNode"];
export type Attribute = Token.Attribute;

// XHTML namespace constant — every HTML element created by parse5 lives
// in this namespace by default. We hardcode the literal so callers
// don't need to import parse5's NS enum.
const NS_HTML = "http://www.w3.org/1999/xhtml" as Element["namespaceURI"];

// ── Type guards ────────────────────────────────────────────────────────

export function isElement(node: Node | ChildNode | ParentNode): node is Element {
  // Parse5's tree-node objects always carry `nodeName`, but only
  // elements carry `tagName`. The cheapest reliable check is `tagName`
  // being a string — text/comment/doctype nodes have `nodeName` like
  // "#text" but no `tagName` property.
  return typeof (node as { tagName?: unknown }).tagName === "string";
}

function hasChildNodes(
  node: Node | ChildNode | ParentNode,
): node is ParentNode {
  return Array.isArray((node as { childNodes?: unknown }).childNodes);
}

// ── Tree walking ───────────────────────────────────────────────────────

/**
 * Walk every element in the subtree rooted at `node`. `fn` is invoked
 * pre-order (parent before children). To stop early, the caller sets a
 * sentinel inside `fn` and returns; this helper does not provide a
 * native abort mechanism (would complicate the common case for a
 * concern that's easy to handle in the closure).
 */
export function walkElements(
  node: Node | ChildNode | ParentNode,
  fn: (el: Element) => void,
): void {
  if (isElement(node)) fn(node);
  if (hasChildNodes(node)) {
    for (const child of node.childNodes) walkElements(child, fn);
  }
}

/** Return the first element matching `predicate`, or null. */
export function findFirstElement(
  root: Node | ChildNode | ParentNode,
  predicate: (el: Element) => boolean,
): Element | null {
  let found: Element | null = null;
  walkElements(root, (el) => {
    if (found) return;
    if (predicate(el)) found = el;
  });
  return found;
}

/** Return every element matching `predicate`. */
export function findAllElements(
  root: Node | ChildNode | ParentNode,
  predicate: (el: Element) => boolean,
): Element[] {
  const out: Element[] = [];
  walkElements(root, (el) => {
    if (predicate(el)) out.push(el);
  });
  return out;
}

/** First <head> in the document, or null. */
export function findHead(doc: Document): Element | null {
  return findFirstElement(doc, (el) => el.tagName === "head");
}

/** First <body> in the document, or null. */
export function findBody(doc: Document): Element | null {
  return findFirstElement(doc, (el) => el.tagName === "body");
}

// ── Attribute manipulation ─────────────────────────────────────────────

export function getAttr(el: Element, name: string): string | undefined {
  const a = el.attrs.find((x) => x.name === name);
  return a ? a.value : undefined;
}

export function hasAttr(el: Element, name: string): boolean {
  return el.attrs.some((a) => a.name === name);
}

export function setAttr(el: Element, name: string, value: string): void {
  const existing = el.attrs.find((a) => a.name === name);
  if (existing) existing.value = value;
  else el.attrs.push({ name, value });
}

export function removeAttr(el: Element, name: string): void {
  el.attrs = el.attrs.filter((a) => a.name !== name);
}

// ── Class-list manipulation ───────────────────────────────────────────

export function hasClass(el: Element, cls: string): boolean {
  const c = getAttr(el, "class");
  if (!c) return false;
  return c.split(/\s+/).includes(cls);
}

export function addClass(el: Element, cls: string): void {
  if (hasClass(el, cls)) return;
  const c = getAttr(el, "class");
  setAttr(el, "class", c ? `${c} ${cls}` : cls);
}

// ── Node creation & replacement ────────────────────────────────────────

/**
 * Build a fresh Element node with the given tag name and attributes.
 * `parentNode` is intentionally NOT set here — the caller wires it up
 * during insertion via `replaceElement` / `appendChild`. Setting it
 * here would invite use-before-attach bugs.
 */
export function makeElement(
  tagName: string,
  attrs: Attribute[],
): Element {
  return {
    nodeName: tagName,
    tagName,
    attrs: [...attrs],
    namespaceURI: NS_HTML,
    parentNode: null,
    childNodes: [],
  } as Element;
}

/**
 * Replace `oldEl` with `newEl` in its parent's `childNodes`. Wires up
 * `newEl.parentNode`. Returns true on success, false if `oldEl` had no
 * parent (already detached) or wasn't found among its parent's
 * children (would indicate a stale tree).
 */
export function replaceElement(oldEl: Element, newEl: Element): boolean {
  const parent = oldEl.parentNode;
  if (!parent || !hasChildNodes(parent)) return false;
  const idx = parent.childNodes.indexOf(oldEl as ChildNode);
  if (idx < 0) return false;
  parent.childNodes[idx] = newEl as ChildNode;
  newEl.parentNode = parent;
  return true;
}

/**
 * Append `child` to `parent.childNodes`, wiring up `parentNode`.
 * Parse5's tree adapter uses bare object mutation for this — there's no
 * "appendChild" method on the adapter that handles it for us. Doing it
 * in one place avoids forgetting the `parentNode` link on either side.
 */
export function appendChild(parent: ParentNode, child: ChildNode): void {
  parent.childNodes.push(child);
  child.parentNode = parent;
}

/**
 * Append every child node of a `DocumentFragment` (returned by
 * parse5.parseFragment) to `parent`. Wires up `parentNode` for each.
 * The fragment itself becomes empty after this call — its child list
 * is consumed.
 */
export function appendFragmentChildren(
  parent: ParentNode,
  fragment: DocumentFragment,
): void {
  // Snapshot the child list because we'll mutate the fragment as we go
  // (defensive — the spread into `parent.childNodes` doesn't mutate the
  // fragment, but if a future maintainer reaches for `splice` they'll
  // appreciate the snapshot).
  const children = [...fragment.childNodes];
  fragment.childNodes.length = 0;
  for (const c of children) {
    parent.childNodes.push(c);
    c.parentNode = parent;
  }
}
