/**
 * Stock Search Guide — Phase 5 v3
 *
 * getStockSearchGuide(scene) returns a structured guide for finding
 * stock imagery / footage on major stock sites. Unlike video prompts,
 * this is a GUIDE (clickable URLs + queries + filter hints), not a
 * prompt to copy.
 *
 * Source tiers (free → paid):
 *   1. Pexels      — free, CC0-like, images + video
 *   2. Unsplash    — free, great photography, images
 *   3. Pixabay     — free, images + video
 *   4. Storyblocks — paid subscription, images + video
 *   5. Artgrid     — paid subscription, premium footage
 *   6. Envato Elements — paid, broad asset library
 *
 * User clicks URL, downloads manually, imports as asset into the slot.
 */

const BRAND_KEYWORDS = [
  "indian jewelry",
  "gold ornament",
  "diamond ring",
  "wedding jewelry india",
  "indian bride jewelry",
  "gold bangle",
  "temple jewelry",
];

// ---------------------------------------------------------------------------
// Query generation
// ---------------------------------------------------------------------------

/**
 * Extract search-worthy nouns/phrases from a scene description.
 * This is a keyword extraction heuristic, not NLP — it splits on common
 * boundaries and keeps distinctive words.
 */
function extractQueries(scene) {
  const text = [
    scene.description || "",
    scene.assetDetails || "",
    scene.textOverlay || "",
  ]
    .join(" ")
    .toLowerCase();

  const queries = new Set();

  // Jewelry-specific phrase detection
  const patterns = [
    /\b(gold|silver|platinum|diamond)\s+(ring|necklace|bangle|earring|pendant|chain|bracelet|mangalsutra)s?\b/g,
    /\bwedding\s+(jewelry|jewellery|set|ornament)s?\b/g,
    /\b(indian|bridal|temple|antique|kundan|polki|meenakari)\s+(jewelry|jewellery|ornament|set|design)s?\b/g,
    /\b(karigar|artisan|craftsman|goldsmith)\b/g,
    /\b(showroom|store|boutique|workshop)\b/g,
    /\b(festival|diwali|dhanteras|akshaya tritiya)\b/g,
  ];

  for (const pattern of patterns) {
    const matches = text.matchAll(pattern);
    for (const m of matches) {
      queries.add(m[0].trim());
    }
  }

  // Fallback: key nouns from description if no pattern matched
  if (queries.size === 0) {
    const words = (scene.description || scene.assetDetails || "")
      .toLowerCase()
      .replace(/[^a-z\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 4);
    words.slice(0, 3).forEach((w) => queries.add(w));
  }

  // Always include at least one brand-relevant default
  if (queries.size === 0) {
    queries.add(BRAND_KEYWORDS[0]);
  }

  return Array.from(queries).slice(0, 5);
}

// ---------------------------------------------------------------------------
// Per-source URL builders
// ---------------------------------------------------------------------------

function buildSourceLinks(queries, kind) {
  const q = queries[0] || BRAND_KEYWORDS[0];
  const qEnc = encodeURIComponent(q);

  const isVideo = kind === "video";

  return [
    {
      name: "Pexels",
      url: isVideo
        ? `https://www.pexels.com/search/videos/${qEnc}/`
        : `https://www.pexels.com/search/${qEnc}/`,
      cost: "Free",
      best: "Broad library, good for Indian/jewelry content. CC0-compatible license.",
    },
    {
      name: "Unsplash",
      url: isVideo
        ? `https://unsplash.com/s/videos/${qEnc}`
        : `https://unsplash.com/s/photos/${qEnc}`,
      cost: "Free",
      best: isVideo
        ? "Limited video but high quality."
        : "Best photography quality; excellent for hero imagery.",
    },
    {
      name: "Pixabay",
      url: isVideo
        ? `https://pixabay.com/videos/search/${qEnc}/`
        : `https://pixabay.com/images/search/${qEnc}/`,
      cost: "Free",
      best: "Large library including Indian subject matter.",
    },
    {
      name: "Storyblocks",
      url: isVideo
        ? `https://www.storyblocks.com/video/search/${qEnc}`
        : `https://www.storyblocks.com/images/search/${qEnc}`,
      cost: "Paid (subscription ~$15/mo)",
      best: "Unlimited downloads; great for volume. Solid B-roll.",
    },
    {
      name: "Artgrid",
      url: `https://artgrid.io/clips?q=${qEnc}`,
      cost: "Paid (~$25/mo Creator)",
      best: "Premium cinematic footage. Worth it for hero brand videos.",
    },
    {
      name: "Envato Elements",
      url: isVideo
        ? `https://elements.envato.com/stock-video/${qEnc}`
        : `https://elements.envato.com/photos/${qEnc}`,
      cost: "Paid (~$16/mo individual)",
      best: "Broadest asset library — stock, music, templates, all-in-one.",
    },
  ];
}

// ---------------------------------------------------------------------------
// Filter hints
// ---------------------------------------------------------------------------

function buildFilterHints(scene, kind) {
  const hints = [];

  // Orientation
  const isPortrait = kind === "video" || true;
  hints.push("Orientation: Portrait (9:16) for Reels/Shorts/TikTok, Landscape (16:9) for YouTube Long");

  // Duration
  if (kind === "video") {
    const duration = scene.durationMs ? Math.round(scene.durationMs / 1000) : 5;
    hints.push(`Duration: ${Math.max(duration, 5)}–15 seconds (trim to ${duration}s on import)`);
  }

  // Color
  hints.push("Color: prefer warm golds, deep teals, rich blacks — matches brand palette");

  // People
  hints.push("People: Indian subjects when possible; otherwise neutral/unidentifiable");

  // License
  hints.push("License: confirm commercial use is permitted before downloading");

  return hints;
}

// ---------------------------------------------------------------------------
// Fallback guidance when queries are weak
// ---------------------------------------------------------------------------

function buildFallback() {
  return [
    "If no close matches: search broader terms like 'luxury jewelry', 'golden light', 'indian wedding'.",
    "Consider shooting the shot yourself — a phone with a good lens is often enough for B-roll.",
    "Commission a friend with basic gear: 30-60 seconds of B-roll costs ~₹500-1500 local.",
  ];
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generate a stock search guide for a scene.
 *
 * @param {object} scene - reads description / assetDetails / textOverlay
 * @param {object} [options]
 * @param {"image"|"video"} [options.kind] - override; otherwise inferred from
 *   scene.assetType (STOCK-VIDEO / B-ROLL / HUMAN-FOOTAGE → video)
 * @returns {{queries: string[], sources: object[], filters: string[], fallback: string[]}}
 */
export function getStockSearchGuide(scene, options = {}) {
  const safeScene = scene && typeof scene === "object" ? scene : {};
  const type = safeScene.assetType || "";
  const inferredKind =
    type === "STOCK-VIDEO" ||
    type === "B-ROLL" ||
    type === "HUMAN-FOOTAGE" ||
    type === "AI-VIDEO"
      ? "video"
      : "image";
  const kind = options.kind || inferredKind;

  const queries = extractQueries(safeScene);
  const sources = buildSourceLinks(queries, kind);
  const filters = buildFilterHints(safeScene, kind);
  const fallback = buildFallback();

  return { queries, sources, filters, fallback, kind };
}
