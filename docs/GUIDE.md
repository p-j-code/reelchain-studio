# ReelChain usage guide

This guide walks through one reel from first idea to exported MP4. It
takes about 30 minutes the first time, most of it thinking about your
content rather than learning the tool.

- [1. Install and run](#1-install-and-run)
- [2. Set up your creator profile](#2-set-up-your-creator-profile)
- [3. Choose how the AI steps run](#3-choose-how-the-ai-steps-run)
- [4. Plan the reel (steps 01–06)](#4-plan-the-reel-steps-0106)
- [5. Shoot, then gather assets (step 07)](#5-shoot-then-gather-assets-step-07)
- [6. Assemble and export (step 08)](#6-assemble-and-export-step-08)
- [7. Optional: the export worker](#7-optional-the-export-worker)
- [8. Your data: library, backup and folder sync](#8-your-data-library-backup-and-folder-sync)
- [9. Customising prompts and defaults](#9-customising-prompts-and-defaults)
- [10. Troubleshooting](#10-troubleshooting)

---

## 1. Install and run

You need **Node.js 20 or newer** (22 recommended). Chrome, Edge, Brave or
Arc give the best results. Export and folder sync rely on Chromium APIs.

```bash
git clone https://github.com/p-j-code/reelchain-studio.git
cd reelchain-studio
npm install
npm run setup
npm run dev
```

- The app opens at **<http://localhost:5317>**.
- The API runs at <http://localhost:8787>. The app works without it for
  local use. To run the web app alone, use `npm run dev:web`.

Your reels are stored in the browser for that exact address, so always open
the same URL (`localhost:5317`) or your library will look empty.

## 2. Set up your creator profile

Click **+ Start — set up & go** on the home page. You'll answer a short
profile form:

1. **Niche**, such as Tech & Gadgets, Personal Finance, Food & Cooking, or
   Other / Custom with your own description
2. **Sub-niche**, to narrow it down
3. **Audience**: a sensible default per niche, which you can override
4. **Voice**: professional, casual, playful, educational, contrarian or warm
5. **Goal**: educate, entertain, sell, build authority or drive traffic
6. **Language**: English, Hinglish, Hindi and several regional languages
7. **Primary platform**: Instagram Reels, YouTube Shorts, LinkedIn or TikTok
8. **Visual defaults** (optional): theme and fonts for new reels

Every prompt ReelChain writes is built from this profile, so the more
specific you are, the better the output. You can change it any time under
**Profile** in the header.

## 3. Choose how the AI steps run

Every AI step supports two modes, and you can switch per step.

**Copy and paste (no setup, free).** The step shows the full prompt. Copy
it into Claude, ChatGPT or Gemini in another tab, then paste the answer
back. The free tiers of those chat apps are enough.

**One-click (paste an API key).** Open **AI Setup** in the header and add
a key for one of these providers:

| Provider | Notes |
|---|---|
| Groq | Generous free tier. Start here. Also used for one-click transcription. |
| Google Gemini | Free tier with daily caps. |
| OpenRouter | Free models available, rate-limited. |
| Anthropic | Paid. Highest quality output. |

Keys are stored in your browser only and sent directly to the provider.
They never pass through the ReelChain API. Even with a key configured,
each step keeps an **"or do it by hand"** option for when a provider errors
or you want a different model.

## 4. Plan the reel (steps 01–06)

The left sidebar shows every step. You can jump around freely, and each
step tells you if it needs something from an earlier one.

**01 · Research.** Type a one-sentence topic. Specific beats broad:
"gold buying tips for first-time buyers" beats "gold tips". ReelChain
writes a research prompt tuned to your profile. Run it, paste the result
back, or click **Skip research** if you already know the subject.

**02 · Ideation.** ReelChain generates 5–10 distinct angles on the topic.
Pick the one you'd actually want to watch, since it sets the direction for
everything after. You can also pick a **cookbook blueprint** manually, a
proven reel structure with pre-planned beats.

**03 · Brief.** Set the constraints later steps respect:
- **Duration**: 15s (hook only), 30s (default), 60s (educational) or 90s
- **Platform**: sets the format and pacing
- **Content pillar**: sets the tone of every prompt

**04 · Hook.** Pick one of 12 hook templates, write your opening line and
watch it score live. Aim for **70 or higher**: below that it probably won't
stop the scroll. The bundled templates are Hinglish examples; see
[section 9](#9-customising-prompts-and-defaults) to add your own.

**05 · Script.** The script has three columns: what you say, what's on
screen, and how many seconds each line takes. Click **★ Draft script with
AI** for a first pass, then edit inline. The total sums automatically. Aim
to land within ±5 seconds of your target duration.

**06 · Storyboard.** Each script line becomes a scene. For each one, pick
a **composition** (full-frame talking head, split screen,
picture-in-picture, overlays and more) and choose what fills each pane.
Layouts render deterministically, with no AI involved. Pick colours and
fonts here too.

**★ Shot List.** Click **★ Generate shot list** to get a printable
production sheet. Every scene appears with its timing and a ready-to-paste
prompt for any visuals you need (Midjourney, Sora, ChatGPT, Gemini, Pexels
or whatever you use). Open it on your phone while you shoot.

## 5. Shoot, then gather assets (step 07)

Record **one continuous talking-head take** of your script, vertical
(9:16) if possible. You don't need to cut it. ReelChain lines scenes up
against your recording.

In **07 · Assets**:

- **A · Master footage**: drop your recording (up to 500 MB in the
  browser). Phone footage, including HEVC and HDR from iPhones, is
  normalised automatically.
- **Per-scene panes**: for every scene that needs an image or clip, either
  drop in a file or copy the generated prompt, make the visual in your
  preferred tool, and drop the result back in. With a Gemini key you can
  also generate variations of an image in-app ("Generate next from this").

You can leave and come back; your choices are saved.

> **Shortcut: Quick Start.** If you already have a recording and don't
> need the planning steps, open **✨ Quick start** from the home page.
> Upload the video, transcribe it, and land straight in Assemble with
> scenes built from your transcript.

## 6. Assemble and export (step 08)

1. **Transcribe** the master. With a Groq key it's one click. Without one,
   ReelChain shows a prompt and lists chat apps that accept video uploads
   (Google AI Studio works on the free tier). Upload your video there,
   paste the prompt, and paste the JSON answer back.
2. **Run the pipeline.** Use **Run all stages**, or run each stage
   separately (**Plan compositions**, **Plan asset prompts**, captions).
   This matches scenes to your transcript timing, chooses layouts and
   proposes a caption track.
3. **Review and tweak.** Edit scenes in place, adjust captions for the
   whole reel, add sound effects, change theme and fonts. Changing a
   control marks the generated reel as out of date.
4. **Generate the reel.** This builds a self-contained player and shows
   the live preview.
5. **Export.** Click **⤓ Download MP4** (H.264, plays everywhere) or **⤓
   Download WebM** (VP9 + Opus). Export renders frame by frame, so expect it
   to take longer than the reel's length. Keep the tab in the foreground.

## 7. Optional: the export worker

In-browser export is fine for short reels. For long reels, 4K masters or
batch exports, run the headless export worker on any machine with Docker,
such as a home server, NAS or cloud VM. It renders in headless Chrome and
muxes with native ffmpeg.

**1. Start Redis and the worker.** Full instructions are in
[`apps/export-worker/README.md`](../apps/export-worker/README.md). In
short:

```bash
docker run -d --name reelchain-redis -p 6379:6379 redis:7

cd apps/export-worker
npm install && npm run build
docker build -t reelchain-export-worker .
docker run -d --name reelchain-export-worker --shm-size=1g -p 8080:8080 \
  -e REDIS_URL=redis://host.docker.internal:6379 \
  -e REELCHAIN_WORKER_SECRET=change-me \
  -e CORS_ORIGIN=http://localhost:5317 \
  -e CHROME_CHANNEL=chrome \
  reelchain-export-worker
```

**2. Point the app at it.** In `apps/web/.env`:

```bash
VITE_EXPORT_WORKER_URL=http://localhost:8080
VITE_REELCHAIN_WORKER_SECRET=change-me
```

Restart `npm run dev` after changing `.env`.

**3. Switch exports to the worker.** Open Assemble with `?exporter=worker`
added to the URL, or run this once in the browser console:

```js
localStorage.setItem("reelchain.exporter", "worker")
```

MP4 downloads then go through the worker. To switch back, run
`localStorage.removeItem("reelchain.exporter")`.

Notes:
- `--shm-size=1g` is required, or Chrome crashes on 1080×1920 frames.
- `CHROME_CHANNEL=chrome` is required for H.264 decoding. Bundled Chromium
  renders H.264 masters as black.
- The worker rejects every request unless `REELCHAIN_WORKER_SECRET` is set
  (or `REELCHAIN_WORKER_ALLOW_NO_AUTH=1` for local experiments). Don't expose
  it to the public internet.

## 8. Your data: library, backup and folder sync

- **Reels** in the header lists every piece. Plan several in parallel, and
  use a card's **⋯** menu to rename, duplicate (handy as a template) or
  delete a reel.
- Everything is stored **in your browser** (localStorage plus IndexedDB for
  media). Clearing site data deletes it.
- **Backup** (`/settings/backup`) exports and restores your whole library.
  Make a backup before clearing your browser or switching machines.
- **Folder sync** (Chromium only) mirrors your library to a folder on disk.
  The header badge shows its status.

## 9. Customising prompts and defaults

ReelChain grew out of making Hinglish reels about gold and jewellery for
Indian audiences, and some defaults still show that. Everything is plain
data you can edit:

| What | Where |
|---|---|
| Brand name, colours, audience used in prompts | `packages/shared/src/data/brand.js` |
| Niches and sub-niches in the profile form | `packages/shared/src/data/creatorNiches.js` |
| Content pillars (tone presets in the Brief) | `packages/shared/src/data/consumerPillars.js` |
| Hook templates and their scoring | `packages/shared/src/data/hookTemplates.js`, `packages/shared/src/utils/hookScore.js` |
| Scene and caption templates | `packages/shared/src/data/sceneTemplates.ts`, `captionTemplates.js` |
| Design tokens (colours, shadows) | `apps/web/src/styles/tokens.css` |

After editing, the dev server reloads automatically.

## 10. Troubleshooting

**My reels disappeared.** You're probably on a different address. Reels
are stored per origin, so `localhost:5317` and `127.0.0.1:5317` are
different libraries. Use the same URL every time, and keep backups.

**The MP4 button is missing or disabled.** In-browser MP4 needs
cross-origin isolation (the `Cross-Origin-Opener-Policy` and
`Cross-Origin-Embedder-Policy` headers). The dev server sends them. If you
host the web app yourself, copy the headers from `vercel.json` or
`apps/web/public/_headers`.

**Export is slow.** Export renders every frame, so a 60-second reel at 30
fps is 1,800 frames. Keep the tab focused, close heavy tabs, or use the
[export worker](#7-optional-the-export-worker).

**An AI step returned something unusable.** Re-run it, try another
provider, or use "or do it by hand" with a stronger model in a chat app.
The parsers accept any answer that matches the requested format.

**The worker returns 401 or CORS errors.** Check that
`VITE_REELCHAIN_WORKER_SECRET` matches `REELCHAIN_WORKER_SECRET`, and that
`CORS_ORIGIN` on the worker matches the app's address exactly.

Found a bug? Please [open an issue](https://github.com/p-j-code/reelchain-studio/issues)
with your browser, OS and the steps to reproduce.
