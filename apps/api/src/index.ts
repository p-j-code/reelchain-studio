// Reelchain API — Hono on Node (via @hono/node-server).
//
// Wave 1 status: SKELETON ONLY.
//
// The web app uses localStorage for persistence in this scaffold, so the
// API isn't on the critical path yet. It exists so you can:
//   1. Verify routing works locally with `npm run dev`
//   2. Add Mongo + better-auth in v0.4 without restructuring
//   3. Park the Brave Search proxy here when ResearchStep lands (search
//      keys belong on the server, not in the browser)
//
// Run: cd apps/api && npm run dev
// Then: curl http://localhost:8787/health
//
// Originally targeted Bun for fast startup, but switched to Node + tsx
// in v0.2.1 because requiring Bun installation was a setup blocker for
// users who don't have it (Bun isn't yet available in default macOS
// installs and `npm run dev:api` 127'd silently). tsx + the Node Hono
// adapter give us TypeScript hot-reload with no extra system dependencies.

import { Hono } from "hono";
import { serve } from "@hono/node-server";
import type { ContentPiece } from "@reelchain/shared";

const app = new Hono();

// ── Health ───────────────────────────────────────────────────────
app.get("/health", (c) =>
  c.json({
    ok: true,
    service: "reelchain-api",
    version: "0.2.1",
    wave: 1,
    timestamp: new Date().toISOString(),
  }),
);

// ── Pieces (stubs) ───────────────────────────────────────────────
// Replace this in-memory store with a Mongo collection in v0.4.
// The shape stays the same — only the storage swaps.
const piecesMemory = new Map<string, ContentPiece>();

app.get("/api/pieces/:id", (c) => {
  const id = c.req.param("id");
  const piece = piecesMemory.get(id);
  if (!piece) return c.json({ error: "not found" }, 404);
  return c.json({ piece });
});

app.put("/api/pieces/:id", async (c) => {
  const id = c.req.param("id");
  const body = (await c.req.json()) as { piece?: ContentPiece };
  if (!body.piece) return c.json({ error: "missing piece" }, 400);
  piecesMemory.set(id, body.piece);
  return c.json({ ok: true });
});

// ── Brave Search proxy (stub) ────────────────────────────────────
// When ResearchStep lands in v0.3, point it here so the Brave API key
// stays off the client. For now it returns 501 so the call site fails loudly.
app.get("/api/research/brave", (c) =>
  c.json({ error: "not implemented yet — v0.3 work" }, 501),
);

// ── Public shot list (stub) ──────────────────────────────────────
// Wave 1 spec: shareable URL, no auth required.
// Implementation: write a static HTML snapshot to R2 keyed by slug,
// serve through a Cloudflare Worker. The endpoint here is the
// "register a slug → snapshot URL" handshake.
app.post("/api/shotlist/publish", (c) =>
  c.json({ error: "not implemented yet — v0.5 work" }, 501),
);

// ── 404 ──────────────────────────────────────────────────────────
app.notFound((c) => c.json({ error: "route not found" }, 404));

// ── Start ────────────────────────────────────────────────────────
const port = Number(process.env.PORT ?? 8787);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`reelchain-api · listening on http://localhost:${info.port}`);
});
