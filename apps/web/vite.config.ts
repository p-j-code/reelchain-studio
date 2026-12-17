import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@reelchain/shared": path.resolve(__dirname, "../../packages/shared/src"),
    },
  },
  server: {
    // Reelchain owns port 5317 (not the Vite default 5173) so its
    // browser origin — http://localhost:5317 — is unique. Browser
    // localStorage is scoped per origin, so a dedicated port keeps the
    // Zustand persist store isolated from any other Vite project that
    // would otherwise share localhost:5173.
    port: 5317,
    // Fail loudly if 5317 is taken rather than silently incrementing to
    // 5318 — a different port means a different origin, which would lose
    // the persisted store and reintroduce the cross-project collision.
    strictPort: true,
    host: true,
    // v0.11 — Cross-origin isolation for local dev. ffmpeg.wasm needs
    // SharedArrayBuffer, which browsers expose only on pages with
    // these two headers. Mirrors the production headers in
    // /vercel.json so MP4 transcode behaves identically in dev and
    // prod. Without these, `npm run dev` would silently disable the
    // MP4 button (WebM still works) and the local-vs-prod parity
    // would only break in dev — confusing.
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  preview: {
    // Pin the preview origin too (Vite default 4173 is also shared).
    port: 5318,
    strictPort: true,
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
});
