// v0.28.0g — Export pipeline trace helper.
//
// Diagnostic tool for the export pipeline's rasterize / taint / fallback
// chain. Off by default; opt in via:
//
//   - URL: append ?export-trace=1 to claude.ai's app URL before exporting
//   - localStorage: localStorage.setItem("REELCHAIN_EXPORT_TRACE", "1")
//
// Why both: URL flag is convenient one-shot ("share this URL with the
// reproducer"). localStorage is sticky ("debug for the next 30 minutes
// across reloads"). Either trips the same flag.
//
// Why this exists:
//   The export pipeline has a cascading fallback structure —
//   html-to-image rasterize → no-fonts retry → 3-frame-streak taint
//   mode → drawCssAnimationsDirect → final composite. When something
//   goes wrong, the user sees a visually-broken MP4 with no signal
//   about which fallback engaged. The trace surfaces:
//     - which frames rasterized cleanly,
//     - which fell to taint mode,
//     - which animations were drawn directly vs silently dropped
//       (cards without a canvas renderer in
//       cssAnimationCanvasFallback.ts → ANIMATION_CANVAS_RENDERERS),
//     - the first taint exception's message verbatim.
//
//   The user sends the console output; we read the actual failure
//   mode rather than guessing.
//
// Cost when off:
//   - One global flag check on import (memoized)
//   - All trace*() helpers early-return on the flag
//   - No string concatenation inside the helpers when off
//
// The summary printer is the most useful output. It runs once at the
// end of an export and reports counts. Sample:
//
//   [export-trace] Summary
//     Total frames: 1234
//     Rasterized cleanly: 1180 (95.6%)
//     Tainted: 54 (4.4%) — taint mode engaged at frame 23
//     First taint error: "rendered canvas is tainted"
//     Animations drawn directly (canvas fallback):
//       stamp-reveal: 162
//     Animations DROPPED (no canvas renderer registered):
//       anchored_statbadge: 81
//       anchored_polaroid: 110
//       data-reveal: 71
//       pull-quote: 76
//
// The "DROPPED" list is the actionable signal — those are cards the
// fallback registry doesn't know about, so they vanish from the MP4
// the moment taint mode engages.

let cachedFlag: boolean | null = null;

function readFlag(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get("export-trace") === "1") return true;
    if (window.localStorage?.getItem("REELCHAIN_EXPORT_TRACE") === "1")
      return true;
  } catch {
    // Sandbox / SSR — flag stays off.
  }
  return false;
}

export function isExportTraceEnabled(): boolean {
  if (cachedFlag === null) cachedFlag = readFlag();
  return cachedFlag;
}

/** For tests: reset the cached flag so a synthetic flag-set picks up. */
export function _resetExportTraceFlag(): void {
  cachedFlag = null;
}

// ── Force-canvas-fallback flag ───────────────────────────────────
//
// v0.28.0i — Separate flag from the trace mode. Forces the export
// pipeline into stage-taint mode from frame 0 — bypassing the
// rasterize path entirely and exercising the canvas-direct renderers
// (cssAnimationCanvasFallback.ts) for every frame.
//
// Why: even when v0.28.0h's canvas renderers are wired correctly, a
// user whose normal export path doesn't trip the taint detector will
// never see them run — they only fire in degraded mode. That makes
// QA on the fallback renderers awkward ("does this LOOK right?") and
// makes it impossible to confirm the renderers are robust without
// engineering an actual taint failure.
//
// Two flag paths, mirroring isExportTraceEnabled:
//   - URL: ?force-canvas-fallback=1
//   - localStorage: REELCHAIN_FORCE_CANVAS_FALLBACK = "1"
//
// Either flips isForceCanvasFallback() true. The deterministicExport
// pipeline reads this once at export start; if true, sets
// `stageInTaintMode = true` BEFORE the frame loop begins.
//
// Distinct from the trace flag: trace adds console verbosity but
// doesn't change behaviour. Force-fallback DOES change behaviour
// (bypasses rasterize entirely) but doesn't add verbosity. They
// compose — a user can run with both for "force canvas + log
// what happened".

let cachedForceFallbackFlag: boolean | null = null;

function readForceFallbackFlag(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get("force-canvas-fallback") === "1") return true;
    if (
      window.localStorage?.getItem("REELCHAIN_FORCE_CANVAS_FALLBACK") === "1"
    )
      return true;
  } catch {
    // Sandbox / SSR — flag stays off.
  }
  return false;
}

export function isForceCanvasFallback(): boolean {
  if (cachedForceFallbackFlag === null)
    cachedForceFallbackFlag = readForceFallbackFlag();
  return cachedForceFallbackFlag;
}

/** For tests: reset cached flag so a synthetic flag-set picks up. */
export function _resetForceCanvasFallbackFlag(): void {
  cachedForceFallbackFlag = null;
}

/** Lightweight log; gated by flag. */
export function trace(label: string, payload?: unknown): void {
  if (!isExportTraceEnabled()) return;
  if (payload === undefined) {
    // eslint-disable-next-line no-console
    console.log(`[export-trace] ${label}`);
  } else {
    // eslint-disable-next-line no-console
    console.log(`[export-trace] ${label}:`, payload);
  }
}

// ── Counters ────────────────────────────────────────────────────
//
// Aggregate state for the summary at end-of-export. Reset at the
// start of each export run. The accumulators are always-on (cheap
// integer increments); only the printer is gated on the flag.
//
// Why always-on: the printer reads these counters even when the
// flag is off — the per-frame status callback uses them to
// surface "Export degraded — N frames in fallback mode" in the
// AssembleStep UI regardless of the trace flag. The flag controls
// console verbosity, not whether the data is collected.

interface TraceCounters {
  framesTotal: number;
  framesRasterized: number;
  framesTainted: number;
  firstTaintFrame: number | null;
  firstTaintError: string | null;
  taintModeEngaged: boolean;
  taintModeEngagedAtFrame: number | null;
  /** count of times each animation was drawn via the canvas fallback */
  drawnDirectly: Map<string, number>;
  /** count of times each animation was looked up but no renderer existed */
  droppedNoRenderer: Map<string, number>;
  /** v0.31.0p-parity-fix-F — count of times each unknown animation was
   *  routed through `genericCookbookFallback` instead of being silently
   *  dropped. Distinct from `droppedNoRenderer` (which still increments
   *  for every fallback invocation — same animId surfaces in BOTH maps).
   *  The pair lets the trace summary report:
   *    drawnDirectly  — faithful canvas renderer ran (pixel-correct)
   *    drawnByFallback — generic text fallback ran (degraded but visible)
   *    droppedNoRenderer — every event the dispatcher hit the no-renderer
   *                        branch, regardless of whether a fallback ran. */
  drawnByFallback: Map<string, number>;
}

let counters: TraceCounters = makeFreshCounters();

function makeFreshCounters(): TraceCounters {
  return {
    framesTotal: 0,
    framesRasterized: 0,
    framesTainted: 0,
    firstTaintFrame: null,
    firstTaintError: null,
    taintModeEngaged: false,
    taintModeEngagedAtFrame: null,
    drawnDirectly: new Map(),
    droppedNoRenderer: new Map(),
    drawnByFallback: new Map(),
  };
}

export function resetTraceCounters(): void {
  counters = makeFreshCounters();
}

export function recordFrame(): void {
  counters.framesTotal += 1;
}
export function recordRasterized(): void {
  counters.framesRasterized += 1;
}
export function recordTaint(frameIndex: number, errorMessage: string): void {
  counters.framesTainted += 1;
  if (counters.firstTaintFrame === null) {
    counters.firstTaintFrame = frameIndex;
    counters.firstTaintError = errorMessage;
  }
}
export function recordTaintModeEngaged(frameIndex: number): void {
  if (counters.taintModeEngaged) return;
  counters.taintModeEngaged = true;
  counters.taintModeEngagedAtFrame = frameIndex;
}
export function recordAnimDrawnDirectly(animId: string): void {
  counters.drawnDirectly.set(
    animId,
    (counters.drawnDirectly.get(animId) ?? 0) + 1,
  );
}
export function recordAnimDroppedNoRenderer(animId: string): void {
  counters.droppedNoRenderer.set(
    animId,
    (counters.droppedNoRenderer.get(animId) ?? 0) + 1,
  );
}
/**
 * v0.31.0p-parity-fix-F — Increment the fallback counter for an
 * animId that hit the no-faithful-renderer branch but was routed
 * through `genericCookbookFallback`. See TraceCounters.drawnByFallback
 * for the three-state semantics (faithful / fallback / silent-drop —
 * the last is now impossible by construction, but the counter pair
 * preserves the diagnostic).
 */
export function recordAnimDrawnByFallback(animId: string): void {
  counters.drawnByFallback.set(
    animId,
    (counters.drawnByFallback.get(animId) ?? 0) + 1,
  );
}

/**
 * Snapshot the current counters (read-only) for testing or external
 * UI surfacing. Returned as plain objects (Maps converted to
 * Records) so test assertions don't have to deal with Map.entries.
 */
export interface TraceSummary {
  framesTotal: number;
  framesRasterized: number;
  framesTainted: number;
  firstTaintFrame: number | null;
  firstTaintError: string | null;
  taintModeEngaged: boolean;
  taintModeEngagedAtFrame: number | null;
  drawnDirectly: Record<string, number>;
  droppedNoRenderer: Record<string, number>;
  /** v0.31.0p-parity-fix-F — same animId keys as droppedNoRenderer
   *  (every no-renderer event now routes through the generic
   *  fallback). Surfaces in the summary as "Animations rendered by
   *  generic fallback (degraded)". */
  drawnByFallback: Record<string, number>;
}

export function getTraceSummary(): TraceSummary {
  const drawnDirectly: Record<string, number> = {};
  for (const [k, v] of counters.drawnDirectly) drawnDirectly[k] = v;
  const droppedNoRenderer: Record<string, number> = {};
  for (const [k, v] of counters.droppedNoRenderer) droppedNoRenderer[k] = v;
  const drawnByFallback: Record<string, number> = {};
  for (const [k, v] of counters.drawnByFallback) drawnByFallback[k] = v;
  return {
    framesTotal: counters.framesTotal,
    framesRasterized: counters.framesRasterized,
    framesTainted: counters.framesTainted,
    firstTaintFrame: counters.firstTaintFrame,
    firstTaintError: counters.firstTaintError,
    taintModeEngaged: counters.taintModeEngaged,
    taintModeEngagedAtFrame: counters.taintModeEngagedAtFrame,
    drawnDirectly,
    droppedNoRenderer,
    drawnByFallback,
  };
}

/**
 * Print the end-of-export summary. Always runs (regardless of the
 * trace flag) when there's something noteworthy to report — frames
 * tainted, animations dropped — because that signal is the user's
 * only warning that the export degraded. Quiet when everything
 * worked cleanly.
 *
 * Returns the summary object so callers can also surface it in UI.
 */
export function printTraceSummary(): TraceSummary {
  const s = getTraceSummary();
  const noteworthy =
    s.framesTainted > 0 ||
    s.taintModeEngaged ||
    Object.keys(s.droppedNoRenderer).length > 0 ||
    Object.keys(s.drawnByFallback).length > 0;
  if (noteworthy || isExportTraceEnabled()) {
    /* eslint-disable no-console */
    console.log("[export-trace] Summary");
    console.log(`  Total frames: ${s.framesTotal}`);
    if (s.framesTotal > 0) {
      const rasterPct = ((s.framesRasterized / s.framesTotal) * 100).toFixed(1);
      const taintPct = ((s.framesTainted / s.framesTotal) * 100).toFixed(1);
      console.log(
        `  Rasterized cleanly: ${s.framesRasterized} (${rasterPct}%)`,
      );
      console.log(`  Tainted: ${s.framesTainted} (${taintPct}%)`);
    }
    if (s.taintModeEngaged) {
      console.log(
        `  Taint mode engaged at frame ${s.taintModeEngagedAtFrame} ` +
          `(rasterize skipped from this frame onward)`,
      );
    }
    if (s.firstTaintError) {
      console.log(`  First taint error: ${s.firstTaintError}`);
    }
    if (Object.keys(s.drawnDirectly).length > 0) {
      console.log(`  Animations drawn directly (canvas fallback):`);
      for (const [k, v] of Object.entries(s.drawnDirectly)) {
        console.log(`    ${k}: ${v}`);
      }
    }
    if (Object.keys(s.drawnByFallback).length > 0) {
      // v0.31.0p-parity-fix-F — generic fallback engagement. Same
      // animIds as droppedNoRenderer; the pair tells the user
      // "this animId has no faithful renderer; we painted the
      // generic text fallback instead (degraded but visible)."
      console.warn(
        `  Animations rendered by generic fallback (degraded, no faithful renderer):`,
      );
      for (const [k, v] of Object.entries(s.drawnByFallback)) {
        console.warn(`    ${k}: ${v}  ← next renderer to write for pixel parity`);
      }
    }
    if (Object.keys(s.droppedNoRenderer).length > 0) {
      // v0.31.0p-parity-fix-F — Wording updated. Pre-fix-F: every
      // entry here was INVISIBLE in the MP4. Post-fix-F: every
      // entry here was rendered by the generic fallback (see the
      // drawnByFallback block above) so the user knows the cards
      // ARE in the export, just at degraded fidelity. The counter
      // is preserved (not renamed) for trace-format stability;
      // existing consumers continue to read it as "animIds lacking
      // a faithful renderer."
      console.warn(`  Animations lacking a faithful renderer (using fallback):`);
      for (const [k, v] of Object.entries(s.droppedNoRenderer)) {
        console.warn(`    ${k}: ${v}`);
      }
    }
    /* eslint-enable no-console */
  }
  return s;
}

// ── v0.28.0m — Cross-origin asset audit ─────────────────────────
//
// At export start, walk the export-relevant DOM subtrees (iframe
// `.stage` and parent `#export-caption-layer`) and collect every
// resource reference: `<img src>`, SVG `<image href>` /
// `<image xlink:href>`, `<audio src>`, `<video src>`, and computed
// `background-image` URLs. Group by URL protocol prefix so the
// suspicious ones (blob:, https:, http:) stand out from the
// expected ones (data:, relative).
//
// Why this is always-on (not gated on the trace flag): across four
// export rounds the user has been unable to capture console output
// via DevTools — too much friction. The auto-download of
// `reelchain-export-diagnostics.txt` (see buildDiagnosticsReport
// + the AssembleStep download wiring) needs the audit data baked
// in regardless of any flag state. The console.warn at audit time
// is a courtesy for users WHO have DevTools open; the .txt file
// is the one we expect them to upload.
//
// What we're hunting: the canvas-taint detector trips on the first
// few frames of every export. The taintDiagnosticLogged path at
// rasterizeViaBlobUrl already logs the FIRST taint error verbatim,
// but the user hasn't been able to capture it via console alone.
// The audit gives us the URL-shaped ammunition: if the taint
// happens AND the audit shows a `blob:` URL belonging to the
// parent window (polaroid AI generation is the prime suspect) or
// a Google Fonts host that wasn't pre-embedded, we know what to
// fix. Without this audit we've been guessing.
//
// Why we don't strip these here: this module's only job is to
// observe and report. The actual fix (replace parent-window blob
// URLs with iframe-context URLs, base64-inline cross-origin imgs,
// etc.) is up to the caller in deterministicExport.ts where we
// have the option to mutate the DOM safely. We keep observation
// and mutation separate so a future regression in the audit can
// never break an export — at worst the audit returns empty.

export type AssetBucket =
  | "blob:"
  | "https:"
  | "http:"
  | "file:"
  | "data:"
  | "relative"
  | "other";

export type AssetSource =
  | "img.src"
  | "image.href"
  | "image.xlink:href"
  | "audio.src"
  | "video.src"
  | "computed-bg"
  | "inline-bg";

export interface AssetAuditEntry {
  bucket: AssetBucket;
  source: AssetSource;
  /** The actual URL — truncated to 200 chars in the report to keep .txt small. */
  url: string;
  /**
   * A short DOM-locator hint identifying the nearest semantic
   * ancestor. Examples: `[data-anim-id="anchored_polaroid"]`,
   * `.scene[data-composition="anchored_overlay"]`,
   * `<img class="brand-logo">`. Empty string if no ancestor with
   * a recognisable selector is found.
   */
  context: string;
}

export interface AssetAuditReport {
  /** Which DOM tree was scanned. */
  doc: string;
  /** Total references found across all buckets. */
  totalCount: number;
  /** Bucket → number of refs. */
  countsByBucket: Record<string, number>;
  /** Every interesting entry (data: bucket truncated to one sample). */
  entries: AssetAuditEntry[];
}

const audits: AssetAuditReport[] = [];

export function recordAssetAudit(report: AssetAuditReport): void {
  audits.push(report);
}

export function getAssetAudits(): AssetAuditReport[] {
  return audits.slice();
}

/** Reset the audit array. Called at export start alongside resetTraceCounters. */
export function resetAssetAudits(): void {
  audits.length = 0;
}

/**
 * Classify a URL string into a bucket. Pure function; no DOM access.
 * Exported for tests.
 */
export function bucketOfUrl(raw: string): AssetBucket {
  if (!raw) return "other";
  const url = raw.trim();
  if (url.startsWith("blob:")) return "blob:";
  if (url.startsWith("data:")) return "data:";
  if (url.startsWith("https://") || url.startsWith("//")) return "https:";
  if (url.startsWith("http://")) return "http:";
  if (url.startsWith("file:")) return "file:";
  // Scheme-prefixed-but-not-recognised → other (chrome-extension:, mailto:, etc.)
  if (/^[a-z][a-z0-9+.\-]*:/i.test(url)) return "other";
  // No scheme → relative (path/, ./, ../, or bare filename).
  return "relative";
}

/**
 * Extract URL tokens from a CSS background-image value. Handles
 * single/double/unquoted url() forms; returns [] for `none` and
 * for gradient values that contain no url(). Exported for tests.
 */
export function extractUrlsFromCssBg(cssValue: string): string[] {
  if (!cssValue || cssValue === "none") return [];
  const out: string[] = [];
  // Match url(...) — single or double quoted, or unquoted.
  const re = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cssValue)) !== null) {
    const raw = (m[1] ?? m[2] ?? m[3] ?? "").trim();
    if (raw) out.push(raw);
  }
  return out;
}

/**
 * Best-effort short locator string for an element. Walks ancestors
 * looking for `data-anim-id`, then `data-composition`, then falls
 * back to `<tag.class>` of the element itself. Caps total length to
 * 80 chars so the .txt report stays scannable.
 */
function locatorFor(el: Element): string {
  let n: Element | null = el;
  for (let depth = 0; depth < 8 && n; depth += 1) {
    const animId = n.getAttribute?.("data-anim-id");
    if (animId) return `[data-anim-id="${animId}"]`;
    const comp = n.getAttribute?.("data-composition");
    if (comp) return `.scene[data-composition="${comp}"]`;
    n = n.parentElement;
  }
  // Self-selector fallback.
  const tag = (el.tagName || "").toLowerCase();
  const cls = (el.getAttribute?.("class") || "").trim().split(/\s+/)[0] || "";
  const sel = cls ? `<${tag} class="${cls}">` : `<${tag}>`;
  return sel.slice(0, 80);
}

/** Element traversal that's safe under jsdom (no NodeIterator quirks). */
function walkElements(
  root: Element | Document,
  fn: (el: Element) => void,
): void {
  const stack: (Element | Document)[] = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if ((node as Element).tagName) fn(node as Element);
    const kids = (node as Element).children || (node as Document).children;
    if (kids) for (let i = 0; i < kids.length; i += 1) stack.push(kids[i]);
  }
}

/**
 * Walk a DOM subtree and collect every interesting asset reference.
 *
 * Caller responsibilities:
 *   - Pass the actual root element you want scanned (typically the
 *     iframe's `.stage` or the parent's `#export-caption-layer`).
 *     If null/undefined the audit returns an empty report.
 *   - Provide `docLabel` for human-readable output.
 *   - Pass the owner Document of the root if you want computed-style
 *     scanning. We need the Document because `getComputedStyle` lives
 *     on `defaultView` (the window for that document), and across
 *     iframes that's a different window than the parent's.
 *
 * No mutations. No console output. Returns a structured report;
 * `recordAssetAudit` is up to the caller.
 */
export function auditCrossOriginAssets(
  root: Element | null | undefined,
  docLabel: string,
  ownerDocument?: Document | null,
): AssetAuditReport {
  const report: AssetAuditReport = {
    doc: docLabel,
    totalCount: 0,
    countsByBucket: {},
    entries: [],
  };
  if (!root) return report;

  const win = ownerDocument?.defaultView ?? null;
  const seenDataInline = new Set<string>(); // de-duplicate identical inline data: blobs

  const push = (
    bucket: AssetBucket,
    source: AssetSource,
    url: string,
    el: Element,
  ): void => {
    if (!url) return;
    report.totalCount += 1;
    report.countsByBucket[bucket] = (report.countsByBucket[bucket] ?? 0) + 1;

    // For data: URLs we count but don't list every entry — they're
    // expected (sanitizer base64-inlines images) and would balloon
    // the .txt to MB-scale. Keep a representative sample of one.
    if (bucket === "data:") {
      if (seenDataInline.size === 0) {
        report.entries.push({
          bucket,
          source,
          url: truncateUrl(url),
          context: locatorFor(el),
        });
      }
      seenDataInline.add(url.slice(0, 64));
      return;
    }

    report.entries.push({
      bucket,
      source,
      url: truncateUrl(url),
      context: locatorFor(el),
    });
  };

  walkElements(root, (el) => {
    const tag = (el.tagName || "").toLowerCase();

    // <img src>
    if (tag === "img") {
      const src = el.getAttribute?.("src");
      if (src) push(bucketOfUrl(src), "img.src", src, el);
    }

    // <audio src>, <video src>
    if (tag === "audio") {
      const src = el.getAttribute?.("src");
      if (src) push(bucketOfUrl(src), "audio.src", src, el);
    }
    if (tag === "video") {
      const src = el.getAttribute?.("src");
      if (src) push(bucketOfUrl(src), "video.src", src, el);
    }

    // SVG <image href> / <image xlink:href>. Note: under jsdom
    // tagName for SVG elements is uppercase ("IMAGE") — we already
    // lowercase above.
    if (tag === "image") {
      const href = el.getAttribute?.("href");
      if (href) push(bucketOfUrl(href), "image.href", href, el);
      const xhref = el.getAttribute?.("xlink:href");
      if (xhref) push(bucketOfUrl(xhref), "image.xlink:href", xhref, el);
    }

    // Inline style backgroundImage. ALWAYS check this first because
    // jsdom's getComputedStyle returns "" for inline-set backgrounds.
    // In real browsers the computed value mirrors the inline one for
    // these cases, so the duplicate-suppression below de-dupes.
    const inlineBg =
      (el as HTMLElement).style?.backgroundImage ||
      (el.getAttribute?.("style") || "").match(
        /background(?:-image)?\s*:\s*([^;]+)/i,
      )?.[1] ||
      "";
    if (inlineBg) {
      for (const u of extractUrlsFromCssBg(inlineBg)) {
        push(bucketOfUrl(u), "inline-bg", u, el);
      }
    }

    // Computed background-image (CSS-driven, not inline). Only run
    // when we have a defaultView; jsdom may return "" for url-less
    // values which is fine. Wrap in try in case getComputedStyle
    // throws on a detached node.
    if (win && (win as Window).getComputedStyle) {
      try {
        const cs = (win as Window).getComputedStyle(el as Element);
        const bg = cs?.backgroundImage || "";
        if (bg && bg !== "none" && bg !== inlineBg) {
          for (const u of extractUrlsFromCssBg(bg)) {
            push(bucketOfUrl(u), "computed-bg", u, el);
          }
        }
      } catch {
        /* ignore — detached or sandboxed */
      }
    }
  });

  return report;
}

function truncateUrl(url: string): string {
  if (url.length <= 200) return url;
  return `${url.slice(0, 100)}…${url.slice(-80)}`;
}

// ── v0.28.0m — Diagnostics .txt builder ─────────────────────────
//
// Produces a plain-text report combining the trace summary and all
// recorded asset audits. The shape is hand-tuned for paste-into-bug-
// report use:
//   - Single file, plain text, line-oriented.
//   - Sections separated by `===` rules so visual scanning works.
//   - URLs grouped by bucket so the suspicious ones are easy to
//     spot at a glance.
//
// Returns the full string. Caller wraps in a Blob and triggers
// download.

/**
 * Returns true if the export had anything diagnostically interesting:
 * a frame-level taint error, taint-mode engaged for the streak, an
 * animation that hit no canvas-fallback renderer, OR an asset audit
 * that found cross-origin (https/http/blob) refs. The last is a
 * weaker signal — those refs may be benign — but they're the
 * actionable data the user uploads when chasing a taint root cause,
 * so we surface the .txt whenever they're present.
 *
 * Quiet on clean exports (no taint, no drops, no cross-origin
 * refs) so the user isn't bombarded with .txt files for working
 * exports.
 */
export function hasNoteworthyExportEvents(): boolean {
  const s = getTraceSummary();
  if (s.taintModeEngaged) return true;
  if (s.framesTainted > 0) return true;
  if (s.firstTaintError) return true;
  if (Object.keys(s.droppedNoRenderer).length > 0) return true;
  for (const audit of audits) {
    const cob =
      (audit.countsByBucket["blob:"] ?? 0) +
      (audit.countsByBucket["https:"] ?? 0) +
      (audit.countsByBucket["http:"] ?? 0);
    if (cob > 0) return true;
  }
  return false;
}

export interface DiagnosticsReportContext {
  /** Free-form context for the report header — page URL, version, timestamp. */
  pageUrl?: string;
  appVersion?: string;
  timestamp?: string;
  /** Human-readable export filename so the user can correlate .txt with .mp4. */
  exportFilename?: string;
}

export function buildDiagnosticsReport(
  ctx: DiagnosticsReportContext = {},
): string {
  const lines: string[] = [];
  const rule =
    "==================================================================";
  const subRule =
    "------------------------------------------------------------------";

  const ts = ctx.timestamp ?? new Date().toISOString();
  const ver = ctx.appVersion ?? "0.28.0-m";
  const pageUrl = ctx.pageUrl ?? "(unknown)";
  const fn = ctx.exportFilename ?? "(unknown)";

  lines.push(rule);
  lines.push(`Reelchain export diagnostics — generated ${ts}`);
  lines.push(`App version: ${ver}`);
  lines.push(`Page: ${pageUrl}`);
  lines.push(`Export file: ${fn}`);
  lines.push(rule);
  lines.push("");

  // ── Trace summary ────────────────────────────────────────────
  const s = getTraceSummary();
  lines.push("EXPORT TRACE SUMMARY");
  lines.push(subRule);
  lines.push(`Total frames:           ${s.framesTotal}`);
  if (s.framesTotal > 0) {
    const rasterPct = ((s.framesRasterized / s.framesTotal) * 100).toFixed(1);
    const taintPct = ((s.framesTainted / s.framesTotal) * 100).toFixed(1);
    lines.push(`Rasterized cleanly:     ${s.framesRasterized} (${rasterPct}%)`);
    lines.push(`Tainted:                ${s.framesTainted} (${taintPct}%)`);
  } else {
    lines.push(`Rasterized cleanly:     ${s.framesRasterized}`);
    lines.push(`Tainted:                ${s.framesTainted}`);
  }
  lines.push(`Taint mode engaged:     ${s.taintModeEngaged ? "YES" : "no"}`);
  if (s.taintModeEngagedAtFrame !== null) {
    lines.push(`  …at frame:            ${s.taintModeEngagedAtFrame}`);
  }
  if (s.firstTaintFrame !== null) {
    lines.push(`First tainted frame:    ${s.firstTaintFrame}`);
  }
  if (s.firstTaintError) {
    lines.push(`First taint error:`);
    lines.push(`  ${s.firstTaintError}`);
  }
  lines.push("");

  // Drawn directly via canvas-fallback path.
  const drawn = Object.entries(s.drawnDirectly);
  if (drawn.length > 0) {
    lines.push("ANIMATIONS DRAWN DIRECTLY (canvas-fallback path)");
    lines.push(subRule);
    drawn.sort((a, b) => b[1] - a[1]);
    for (const [k, v] of drawn) lines.push(`  ${k}: ${v}`);
    lines.push("");
  }

  // Dropped — no renderer registered.
  // v0.31.0p-parity-fix-F — Wording updated: post-fix-F the generic
  // fallback renders every animId in this list, so they're no longer
  // INVISIBLE — just degraded. The counter is retained for trace-
  // format stability and as the actionable "next renderer to write"
  // list. The fallback engagement section below mirrors the same set.
  const dropped = Object.entries(s.droppedNoRenderer);
  if (dropped.length > 0) {
    lines.push("ANIMATIONS LACKING A FAITHFUL RENDERER");
    lines.push(subRule);
    lines.push(
      "These animation IDs were rendered by the GENERIC FALLBACK in",
    );
    lines.push(
      "cssAnimationCanvasFallback.ts (mood-tinted bg + text stack).",
    );
    lines.push(
      "Pre-fix-F: invisible in MP4. Post-fix-F: visible but degraded.",
    );
    lines.push("Next renderer to write = highest-count animId here.");
    dropped.sort((a, b) => b[1] - a[1]);
    for (const [k, v] of dropped) lines.push(`  ${k}: ${v}`);
    lines.push("");
  }

  // v0.31.0p-parity-fix-F — Generic fallback engagement. Same keys
  // as the dropped section; the explicit fallback counter is useful
  // for tooling that wants the post-fix-F state without inferring
  // it from the dropped list.
  const fallback = Object.entries(s.drawnByFallback);
  if (fallback.length > 0) {
    lines.push("ANIMATIONS RENDERED BY GENERIC FALLBACK");
    lines.push(subRule);
    fallback.sort((a, b) => b[1] - a[1]);
    for (const [k, v] of fallback) lines.push(`  ${k}: ${v}`);
    lines.push("");
  }

  // ── Asset audits ────────────────────────────────────────────
  if (audits.length === 0) {
    lines.push("ASSET AUDIT");
    lines.push(subRule);
    lines.push("No audits recorded. This is a bug — audit should run at export start.");
    lines.push("");
  } else {
    for (const audit of audits) {
      lines.push(`ASSET AUDIT — ${audit.doc}`);
      lines.push(subRule);
      lines.push(`Total references: ${audit.totalCount}`);
      const buckets = Object.entries(audit.countsByBucket).sort(
        (a, b) => b[1] - a[1],
      );
      if (buckets.length === 0) {
        lines.push("  (none)");
      } else {
        lines.push(`Counts by bucket:`);
        for (const [b, n] of buckets) {
          lines.push(`  ${b.padEnd(10)}  ${n}`);
        }
      }
      lines.push("");
      // Group entries by bucket; print each bucket's entries with
      // their source + locator + URL. Skip data: bucket detail —
      // we only kept one representative sample, since data: refs
      // are expected and balloon the report.
      const byBucket: Record<string, AssetAuditEntry[]> = {};
      for (const e of audit.entries) {
        if (!byBucket[e.bucket]) byBucket[e.bucket] = [];
        byBucket[e.bucket].push(e);
      }
      // Print interesting buckets first (the ones we suspect of
      // causing taint), then the rest.
      const order: AssetBucket[] = [
        "blob:",
        "https:",
        "http:",
        "file:",
        "other",
        "relative",
        "data:",
      ];
      for (const b of order) {
        const list = byBucket[b];
        if (!list || list.length === 0) continue;
        lines.push(`  ${b} (${list.length}):`);
        // Cap each bucket to 50 entries; at that point a pattern is
        // already obvious and the .txt stays under a megabyte.
        const cap = 50;
        for (let i = 0; i < Math.min(list.length, cap); i += 1) {
          const e = list[i];
          const ctxStr = e.context ? `  ${e.context}` : "";
          lines.push(`    [${e.source}]${ctxStr}`);
          lines.push(`      ${e.url}`);
        }
        if (list.length > cap) {
          lines.push(`    … and ${list.length - cap} more`);
        }
        lines.push("");
      }
    }
  }

  // ── Footer / next steps ─────────────────────────────────────
  lines.push(rule);
  lines.push("WHAT TO DO WITH THIS FILE");
  lines.push(rule);
  lines.push("Upload this .txt alongside the .mp4 to the bug-report thread.");
  lines.push("The 'first taint error' line + the asset audit's");
  lines.push("blob:/https:/http: buckets are usually the actionable signal.");
  lines.push("");

  return lines.join("\n");
}
