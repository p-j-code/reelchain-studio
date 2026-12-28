# ReelChain Studio

**Plan, script, storyboard and assemble short-form video in one guided workspace.**

**[Try it live](https://reelchain-studio.premjethwa.workers.dev)**: no account needed. Click "See a
finished reel" to open a complete sample, then export it as an MP4. Works best in Chrome on a
computer.

ReelChain takes a creator from "I have an idea" to a finished vertical reel:
research a topic, pick an angle, shape the hook and script, plan scenes,
add supporting visuals, then assemble, preview and export an MP4, all in
the browser.

It runs locally, keeps your work in your own browser (with optional folder
sync), and **works without any API key**. Every AI step shows you the exact
prompt, so you can paste it into Claude, ChatGPT or Gemini and paste the
answer back. Add a free API key later if you want one-click runs.

<p align="center">
  <img src="docs/media/research-step.webp" width="49%" alt="Research step: profile-driven research prompt" />
  <img src="docs/media/brief-step.webp" width="49%" alt="Brief step: duration and platform controls" />
</p>

<p align="center">
  <img src="docs/media/example-reel.webp" width="260" alt="Frame from a finished reel made with ReelChain" /><br/>
  <sub>A frame from a real 80-second reel made with ReelChain: talking-head recording, AI-planned supporting visual, styled captions.</sub>
</p>

---

## Why it exists

Making one good reel means juggling a chatbot for research, a notes app for
the script, a design tool for visuals and an editor for captions and export.
ReelChain puts that whole chain in one place, with each step feeding the
next:

```
Research → Ideation → Brief → Hook → Script → Storyboard → Assets → Assemble → Export
                                                                    ★ Shot List (printable)
```

A few deliberate choices:

- **Bring your own AI, or none at all.** Copy and paste works with any chatbot's
  free tier. API keys (Groq, Gemini, OpenRouter, Anthropic) stay in your
  browser and never touch a server.
- **Generate images with tools you already use.** ReelChain writes the
  image prompt for each scene. Paste it into Midjourney, ChatGPT, Gemini or a
  stock site, then drop the result back in. You don't need yet another
  image-generation subscription.
- **What you preview is what you export.** Captions are structured data
  rendered over the preview, and the same render path drives the MP4 export.
- **Local-first.** Pieces live in your browser, with backup/restore and
  optional sync to a folder on disk (Chromium browsers).

## Quickstart

Requirements: **Node.js 20+** (22 recommended) and a Chromium-based browser for
the smoothest export.

```bash
git clone https://github.com/p-j-code/reelchain-studio.git
cd reelchain-studio
npm install
npm run setup   # copies .env.example files, checks your Node version
npm run dev     # web on http://localhost:5317, api on http://localhost:8787
```

Open <http://localhost:5317>, click **+ New idea**, and follow the steps.

**New here? Read the [usage guide](docs/GUIDE.md).** It walks through a
full reel, from first idea to exported MP4.

### Have a recording already?

Use **Quick Start** (`/quick-start`): upload your talking-head video,
transcribe it, and jump straight to Assemble with scenes built from the
transcript.

## What's in the box

| Workspace | What it does |
|---|---|
| `apps/web` | The app: React 18, Vite, Zustand, Tailwind, ffmpeg.wasm. All steps, preview and in-browser export. |
| `apps/api` | Small Hono server (health check plus stubs for future sync and sharing). Optional for local use. |
| `apps/export-worker` | Optional headless-Chrome export worker (Fastify, BullMQ, Playwright, ffmpeg) for faster, higher-fidelity MP4s on a server or NAS. |
| `packages/shared` | Prompt builders, scene and caption templates, render engine, CSS animation sanitizer, shared types. |
| `tests/` | Node smoke tests (`*.smoke.mjs`). |

## Exporting

Out of the box, ReelChain exports **in the browser**: WebM, plus MP4 through
ffmpeg.wasm. MP4 needs cross-origin isolation headers, which the dev server
already sets. If you host the web app yourself, `vercel.json` (Vercel) and
`wrangler.jsonc` with `apps/web/public/_headers` (Cloudflare) set them too.

For long reels or 4K masters, run the optional **export worker**
(`apps/export-worker`, Docker) and switch the app to it. Setup is in the
[guide](docs/GUIDE.md#7-optional-the-export-worker), the
[worker README](apps/export-worker/README.md) and the architecture notes
in [`docs/architecture/export-strategy.md`](docs/architecture/export-strategy.md).

## Making it yours

The default prompts, niches and content pillars come from the project's
origin: Hinglish and English reels for Indian creators, with gold and
jewellery as the worked example niche. You can change all of it:

- **Your creator profile** (niche, voice, language, platform, goal) is set in
  the app under **Profile** and drives every prompt.
- **Brand defaults** (name, colours, audience) live in
  `packages/shared/src/data/brand.js`.
- **Content pillars and niches** live in
  `packages/shared/src/data/consumerPillars.js` and `creatorNiches.js`.
- **Design tokens** live in `apps/web/src/styles/tokens.css`.

## Development

```bash
npm run typecheck   # all workspaces
npm test            # core smoke-test suite
npm run build       # production build of the web app
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the test layout and conventions.

## Status

ReelChain is a working personal tool that is now open source. I use it to
make real reels, but it hasn't been hardened for every setup. Expect rough
edges, especially around export on non-Chromium browsers and very large
source videos. Issues and pull requests are welcome.

## License

[MIT](LICENSE) © 2026 Prem Jethwa
