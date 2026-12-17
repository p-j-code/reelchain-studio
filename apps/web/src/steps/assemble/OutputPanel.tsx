// apps/web/src/steps/assemble/OutputPanel.tsx
//
// v0.38-phaseD2 step 2.13 — extracted from AssembleStep.tsx:
//   - JSX L1982–2044 (the Output Card)
//   - downloadHtml (L1015–1021)
//   - downloadZip (L1023–1105)
//   - zipping / zipError state (L365–366)
//
// Renders the Output Card with HTML + zip download buttons +
// "Re-generate HTML" scroll-back button. Owns zip-bundling
// state; subscribes directly to `piece.assembledReel`.

import { useState, type RefObject } from "react";
import { defaultAssetPath, type VisualSource } from "@reelchain/shared";
import { Card } from "../../components/ui/Card.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { formatBytes, getBlob } from "../../lib/blobStore.ts";
import { usePieceStore } from "../../store/piece.ts";
import {
  assetsPathTree,
  guessExt,
  timeAgo,
  triggerDownload,
} from "./utils.ts";

interface OutputPanelProps {
  promptCardRef: RefObject<HTMLDivElement>;
}

export function OutputPanel({ promptCardRef }: OutputPanelProps) {
  const piece = usePieceStore((s) => s.piece);

  const [zipping, setZipping] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);

  if (!piece.assembledReel) return null;

  function downloadHtml() {
    if (!piece.assembledReel) return;
    const blob = new Blob([piece.assembledReel.html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, "reel.html");
    URL.revokeObjectURL(url);
  }

  async function downloadZip() {
    if (!piece.assembledReel) return;
    setZipping(true);
    setZipError(null);
    try {
      // Lazy-load jszip so the rest of the app doesn't pay for it.
      const JSZipMod = await import("jszip");
      const JSZip = JSZipMod.default;
      const zip = new JSZip();

      // 1. reel.html at the root
      zip.file("reel.html", piece.assembledReel.html);

      // 2. Master footage as ./footage.{ext}
      if (piece.masterFootage) {
        const blob = await getBlob(piece.masterFootage.fileRef);
        if (blob) {
          // v0.36-phase-B10.8 — guard against missing fileMeta (same
          // recovery-state scenario AssetsStep handles inline). When
          // fileMeta is undefined, fall back to mp4 — guessExt's
          // second arg is the fallback, the file content is still
          // valid even if the metadata's name/type is lost.
          const ext = guessExt(
            piece.masterFootage.fileMeta?.type ?? "video/mp4",
            "mp4",
          );
          // The HTML hard-codes ./footage.mp4 — to keep playback working
          // when the source is webm/mov we add the file at footage.<ext>
          // AND a copy at footage.mp4. Trade-off: doubles the size for
          // non-mp4 sources but the user gets a working out-of-box reel.
          zip.file(`footage.${ext}`, blob);
          if (ext !== "mp4") {
            zip.file("footage.mp4", blob);
          }
        }
      }

      // 3. Per-scene asset files at ./assets/scene-N-{slot}.{ext}.
      //    v0.15: walk VisualSources (primary / secondary / tertiary)
      //    instead of the legacy assetSlots; paths line up with the
      //    deterministic compositionRenderer output.
      const scenes = piece.storyboard.scenes;
      for (let i = 0; i < scenes.length; i++) {
        const scene = scenes[i];
        const sceneIndex = i + 1;
        const slots: Array<{
          slot: "primary" | "secondary" | "tertiary";
          vs: VisualSource | undefined;
        }> = [
          { slot: "primary", vs: scene.primary },
          { slot: "secondary", vs: scene.secondary },
          { slot: "tertiary", vs: scene.tertiary },
        ];
        for (const { slot, vs } of slots) {
          if (!vs) continue;
          if (vs.skipped) continue;
          const ref = vs.imageRef ?? vs.videoRef;
          if (!ref) continue;
          const blob = await getBlob(ref);
          if (!blob) continue;
          const path = defaultAssetPath(vs, sceneIndex, slot).replace(
            /^\.\//,
            "",
          );
          zip.file(path, blob);
        }
      }

      const zipBlob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(zipBlob);
      const fileName =
        (piece.label ?? piece.research.topic ?? "reel")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 50) || "reel";
      triggerDownload(url, `${fileName}.zip`);
      URL.revokeObjectURL(url);
    } catch (e) {
      setZipError(e instanceof Error ? e.message : "Zip generation failed.");
    } finally {
      setZipping(false);
    }
  }

  return (
    <Card eyebrow="Output">
      <div className="flex items-baseline justify-between gap-3 mb-4">
        <div>
          <div className="font-display text-2xl uppercase tracking-tight">
            reel.html
          </div>
          <div className="font-mono text-[11px] text-ink/60 mt-0.5">
            {formatBytes(piece.assembledReel.html.length)} · generated{" "}
            {timeAgo(piece.assembledReel.generatedAt)}
          </div>
        </div>
        <span className="bg-ink text-bone px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest border-2 border-ink">
          ✓ ready
        </span>
      </div>

      <div className="flex flex-wrap gap-3 mb-5">
        <Button variant="ink" onClick={downloadHtml}>
          Download reel.html
        </Button>
        <Button variant="gold" onClick={downloadZip} disabled={zipping}>
          {zipping ? "Bundling…" : "Download all (zip)"}
        </Button>
        <Button
          variant="bone"
          onClick={() => {
            promptCardRef.current?.scrollIntoView({
              behavior: "smooth",
              block: "start",
            });
          }}
          title="Re-run the assembler — useful if the first output had stale captions or weak treatments"
        >
          ↻ Re-generate HTML
        </Button>
      </div>

      {zipError ? (
        <div className="px-3 py-2 bg-alert/10 border-2 border-alert/40 font-mono text-xs text-alert mb-4">
          {zipError}
        </div>
      ) : null}

      {/* Folder structure diagram */}
      <div className="border-2 border-ink/10 bg-ink/[0.02] p-4">
        <div className="label-eyebrow text-[11px] mb-2">Folder layout</div>
        <pre className="font-mono text-xs text-ink/80 whitespace-pre leading-relaxed">
          {`my-reel/
├── reel.html
├── footage.mp4
└── assets/
${assetsPathTree(piece)}`}
        </pre>
        <p className="font-editorial italic text-xs text-ink/60 mt-3">
          Open <code className="font-mono bg-ink/5 px-1">reel.html</code> in
          any browser to play. Or use the in-app preview below to play it
          without leaving Reelchain.
        </p>
      </div>
    </Card>
  );
}
