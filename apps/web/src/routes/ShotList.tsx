// Shot List — Wave 1's magic moment.
//
// Three sections:
//   1. Talking-Head Shooting Plan — duration banner, location/wardrobe notes
//   2. Asset Prompt Pack — per-scene cards with copy buttons for AI image,
//      AI video, and stock search prompts (uses lifted shared utilities)
//   3. Caption Prep — script lines pre-formatted for on-video captions
//
// This page is the deliverable that justifies Wave 1 being sellable on
// its own: the user prints/opens-on-phone and goes shoots a reel.
//
// If the user lands here before scenes exist (which will be common while
// the storyboard step is still a stub), we show a demo state so the
// page is presentable. The demo is keyed off `piece.storyboard.scenes`
// being empty — once you build StoryboardStep, the demo path goes dark.

import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  getImagePrompt,
  getVideoPrompt,
  getStockSearchGuide,
  copyToClipboard,
  isSceneAssetReady,
  getRequiredSlotsForScene,
} from "@reelchain/shared";
import type { Scene } from "@reelchain/shared";
import { usePieceStore } from "../store/piece.ts";
import { Card } from "../components/ui/Card.tsx";

export function ShotListRoute() {
  const piece = usePieceStore((s) => s.piece);
  const scenes: Scene[] =
    piece.storyboard.scenes.length > 0 ? piece.storyboard.scenes : DEMO_SCENES;
  const isDemo = piece.storyboard.scenes.length === 0;

  const totalDuration = useMemo(
    () => scenes.reduce((acc, s) => acc + (s.durationSec ?? 0), 0),
    [scenes],
  );

  const assetScenes = scenes.filter((s) => s.assetKind !== "talking_head");
  const talkingHeadScenes = scenes.filter((s) => s.assetKind === "talking_head");

  return (
    <div className="animate-fade-in-up space-y-10 print:space-y-6">
      <header className="border-b-2 border-ink pb-6">
        <div className="label-eyebrow">Wave 1 deliverable</div>
        <h1 className="text-5xl mt-1 lg:text-6xl">The Shot List.</h1>
        <p className="font-editorial italic text-ink/70 mt-3 max-w-2xl">
          Print this. Open on your phone. Use it on set. Every prompt is
          copy-pasteable into Midjourney, Sora, Pexels, or your tool of choice.
        </p>
        {isDemo ? (
          <div className="mt-4 inline-block bg-gold-glow border-2 border-ink px-3 py-1 font-mono text-xs uppercase tracking-wider">
            Demo data · finish step 06 to see your real scenes
          </div>
        ) : null}
        <div className="flex flex-wrap gap-6 mt-6 font-mono text-sm">
          <Stat label="Scenes" value={String(scenes.length)} />
          <Stat label="Duration" value={`${totalDuration}s`} />
          <Stat
            label="Talking head"
            value={`${talkingHeadScenes.length} scene${talkingHeadScenes.length === 1 ? "" : "s"}`}
          />
          <Stat
            label="External assets"
            value={`${assetScenes.length} scene${assetScenes.length === 1 ? "" : "s"}`}
          />
        </div>
        <div className="flex gap-3 mt-6 print:hidden">
          <button onClick={() => window.print()} className="btn-slam bg-ink text-bone">
            Print / Save PDF
          </button>
          <button
            onClick={() => navigator.share?.({ url: window.location.href }) ?? copy(window.location.href)}
            className="btn-slam bg-bone text-ink"
          >
            Share link
          </button>
        </div>
      </header>

      {/* ── 1. Talking-Head Shooting Plan ─────────────────────────────── */}
      <section>
        <SectionHeader index="01" title="Talking-Head Plan" />
        <Card>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <Field label="Wardrobe">
              Solid colors. Avoid logos and stripes (moiré on camera).
            </Field>
            <Field label="Location vibe">
              Soft window light, plain backdrop, minimal clutter.
            </Field>
            <Field label="Camera">
              9:16 vertical. Lock exposure + white balance between scenes.
            </Field>
          </div>
          {talkingHeadScenes.length > 0 ? (
            <div className="mt-8">
              <div className="label-eyebrow mb-3">Teleprompter — what to say</div>
              <ol className="space-y-4">
                {talkingHeadScenes.map((scene, i) => (
                  <li
                    key={scene.id}
                    className="border-l-4 border-gold pl-5 py-1"
                  >
                    <div className="font-mono text-xs text-ink/60 mb-1">
                      Scene {scene.index ?? i + 1} · {scene.durationSec}s
                    </div>
                    <div className="font-display uppercase tracking-wide text-xl leading-tight">
                      {scene.voice}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </Card>
      </section>

      {/* ── 2. Asset Prompt Pack ──────────────────────────────────────── */}
      <section>
        <SectionHeader
          index="02"
          title="Asset Prompt Pack"
          subtitle={`${assetScenes.length} scene${assetScenes.length === 1 ? "" : "s"} need an external asset`}
        />
        {assetScenes.length === 0 ? (
          <Card>
            <p className="font-editorial italic text-ink/70">
              No external assets needed. This is a pure talking-head reel.
            </p>
          </Card>
        ) : (
          <div className="space-y-6">
            {assetScenes.map((scene) => (
              <SceneCard
                key={scene.id}
                scene={scene}
                pieceId={piece.id}
                isDemo={isDemo}
              />
            ))}
          </div>
        )}
      </section>

      {/* ── 3. Caption Prep ───────────────────────────────────────────── */}
      <section>
        <SectionHeader
          index="03"
          title="Caption Prep"
          subtitle="On-video captions, ready for Submagic / CapCut import"
        />
        <CaptionExport scenes={scenes} />
      </section>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────

function SectionHeader({
  index,
  title,
  subtitle,
}: {
  index: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="mb-4">
      <div className="flex items-baseline gap-3">
        <span className="font-mono text-sm text-ink/40">{index}</span>
        <h2 className="text-3xl">{title}</h2>
      </div>
      {subtitle ? (
        <p className="font-editorial italic text-sm text-ink/60 mt-1">
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-2 border-ink px-3 py-2 bg-bone shadow-hard-sm">
      <div className="font-mono text-[10px] uppercase tracking-widest text-ink/60">
        {label}
      </div>
      <div className="font-display text-xl">{value}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="label-eyebrow mb-1">{label}</div>
      <div className="font-sans text-ink/80 leading-relaxed">{children}</div>
    </div>
  );
}

function SceneCard({
  scene,
  pieceId,
  isDemo,
}: {
  scene: Scene;
  pieceId: string;
  isDemo: boolean;
}) {
  // Build the three prompts. The lifted helpers each accept a `scene`
  // object; their exact return shape varies (some return a string, some
  // return { prompt, ... }), so we normalize here.
  const { imagePrompt, videoPrompt, stockQuery } = useMemo(() => {
    return {
      imagePrompt: safeText(() => getImagePrompt(scene as any), scene.imagePrompt),
      videoPrompt: safeText(() => getVideoPrompt(scene as any), scene.videoPrompt),
      stockQuery: safeText(
        () => getStockSearchGuide(scene as any),
        scene.stockSearchQuery,
      ),
    };
  }, [scene]);

  // v0.6 status: how many of this scene's required slots are filled
  // (or explicitly skipped). Hidden in demo mode — the demo scenes
  // don't carry assetSlots so the badge would always read "0/0 missing".
  const assetStatus = useMemo(() => {
    if (isDemo) return null;
    const required = getRequiredSlotsForScene(scene);
    if (required.length === 0) return null;
    const filledOrSkipped = (scene.assetSlots ?? []).filter(
      (s) => s.skipped || s.fileRef,
    ).length;
    const missing = required.length - filledOrSkipped;
    const ready = isSceneAssetReady(scene);
    return { ready, missing, total: required.length };
  }, [scene, isDemo]);

  return (
    <Card eyebrow={`Scene ${scene.index} · ${scene.treatment} · ${scene.durationSec}s`}>
      <div className="flex items-start justify-between gap-3 mb-1">
        <div className="font-display uppercase tracking-wide text-xl">
          {scene.voice || "—"}
        </div>
        {assetStatus ? (
          assetStatus.ready ? (
            <span className="shrink-0 bg-ink text-bone px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest border-2 border-ink whitespace-nowrap print:hidden">
              ✓ assets
            </span>
          ) : (
            <Link
              to={`/piece/${pieceId}/assets`}
              className="shrink-0 bg-gold-glow text-ink px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest border-2 border-ink whitespace-nowrap hover:bg-gold print:hidden"
            >
              ⚠ {assetStatus.missing} missing
            </Link>
          )
        ) : null}
      </div>
      {scene.visualBrief ? (
        <p className="font-editorial italic text-ink/70 mb-4">
          {scene.visualBrief}
        </p>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <PromptBlock kind="AI Image" body={imagePrompt} hint="Midjourney v7 / DALL-E" />
        <PromptBlock kind="AI Video" body={videoPrompt} hint="Sora / Runway / Pika" />
        <PromptBlock kind="Stock Search" body={stockQuery} hint="Pexels / Storyblocks" />
      </div>
    </Card>
  );
}

function PromptBlock({
  kind,
  body,
  hint,
}: {
  kind: string;
  body: string;
  hint: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="border-2 border-ink bg-bone p-3 flex flex-col">
      <div className="flex items-baseline justify-between mb-2">
        <div className="font-display uppercase tracking-wide text-sm">
          {kind}
        </div>
        <button
          onClick={() => {
            copy(body);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
          className="font-mono text-[10px] uppercase tracking-widest border border-ink px-2 py-0.5 hover:bg-gold transition-colors print:hidden"
        >
          {copied ? "✓ copied" : "copy"}
        </button>
      </div>
      <div className="font-mono text-xs text-ink/40 mb-1">→ {hint}</div>
      <pre className="font-mono text-xs whitespace-pre-wrap break-words flex-1 text-ink/90 leading-relaxed">
        {body || "(none)"}
      </pre>
    </div>
  );
}

function CaptionExport({ scenes }: { scenes: Scene[] }) {
  const captionText = useMemo(() => {
    let cursor = 0;
    return scenes
      .map((s) => {
        const line = `${cursor},${s.voice ?? ""}`;
        cursor += s.durationSec ?? 0;
        return line;
      })
      .join("\n");
  }, [scenes]);

  const [copied, setCopied] = useState(false);

  return (
    <Card>
      <div className="flex items-baseline justify-between mb-3">
        <div className="label-eyebrow">seconds,text format</div>
        <button
          onClick={() => {
            copy(captionText);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
          className="font-mono text-[10px] uppercase tracking-widest border-2 border-ink px-2 py-1 hover:bg-gold transition-colors print:hidden"
        >
          {copied ? "✓ copied" : "copy all"}
        </button>
      </div>
      <pre className="font-mono text-sm whitespace-pre-wrap bg-ink text-bone p-4 leading-relaxed overflow-x-auto">
        {captionText || "(no scenes)"}
      </pre>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────

function copy(text: string) {
  // Uses shared/utils/parsers.js copyToClipboard with execCommand fallback
  // for non-secure contexts (LAN IPs, older browsers).
  return copyToClipboard(text);
}

// Some lifted helpers throw on partial scenes — wrap in a safe net so
// the page renders even when the storyboard step hasn't been built yet.
function safeText(
  build: () => unknown,
  fallback: string | undefined,
): string {
  try {
    const out = build();
    if (typeof out === "string") return out;
    if (out && typeof out === "object") {
      const obj = out as Record<string, unknown>;
      const candidate =
        obj.prompt ?? obj.query ?? obj.text ?? obj.markdown ?? null;
      if (typeof candidate === "string") return candidate;
      return JSON.stringify(out, null, 2);
    }
    return fallback ?? "";
  } catch {
    return fallback ?? "";
  }
}

// ─────────────────────────────────────────────────────────────────
// Demo data — shown when no real scenes exist yet.
// ─────────────────────────────────────────────────────────────────

const DEMO_SCENES: Scene[] = [
  {
    id: "demo-1",
    index: 1,
    treatment: "hook",
    voice: "99% logo ko ye nahi pata gold ki purity kaise check karte hain",
    visualBrief: "Tight face shot, looking direct to camera, gold ring in hand",
    durationSec: 3,
    assetKind: "talking_head",
  },
  {
    id: "demo-2",
    index: 2,
    treatment: "list",
    voice: "Pehla — BIS hallmark ka 6-digit code dekho",
    visualBrief: "Macro of a hallmarked ring; arrow + 6-digit code highlight",
    durationSec: 6,
    assetKind: "ai_image",
  },
  {
    id: "demo-3",
    index: 3,
    treatment: "split",
    voice: "Doosra — purity 916 = 22 carat, 750 = 18 carat",
    visualBrief: "Split screen: 22K vs 18K rings, side-by-side comparison",
    durationSec: 6,
    assetKind: "stock",
  },
  {
    id: "demo-4",
    index: 4,
    treatment: "fullbg",
    voice: "Teesra — making charge alag se puchho",
    visualBrief: "Slow zoom on a price tag with making-charge breakdown",
    durationSec: 6,
    assetKind: "ai_video",
  },
  {
    id: "demo-5",
    index: 5,
    treatment: "cta",
    voice: "Save kar lo for next jewellery visit. Aur bhi tips chahiye? Follow.",
    visualBrief: "Talking-head, smiling, gesture to follow icon",
    durationSec: 4,
    assetKind: "talking_head",
  },
];
