// apps/web/src/steps/assemble/utils.ts
//
// Pure helpers extracted from AssembleStep.tsx (v0.38-phaseD2 step 2.1).
// No React, no hooks, no state. Re-exported for OutputPanel, the export
// hooks, and any other future consumer.

import { defaultAssetPath, type VisualSource } from "@reelchain/shared";
import type { usePieceStore } from "../../store/piece.ts";

/**
 * Strip markdown fences if present. The assembler prompt explicitly tells
 * the AI not to add them, but defensive cleanup is cheap and avoids a
 * frustrating "why is my reel showing literal ```html" moment.
 */
export function stripFences(html: string): string {
  const trimmed = html.trim();
  // Match ```html ... ``` or ``` ... ```
  const fenced = trimmed.match(/^```(?:html|HTML)?\s*\n([\s\S]+?)\n```\s*$/);
  if (fenced) return fenced[1].trim();
  return trimmed;
}

export function triggerDownload(url: string, filename: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function guessExt(mime: string, fallback: string): string {
  if (mime === "video/mp4") return "mp4";
  if (mime === "video/webm") return "webm";
  if (mime === "video/quicktime") return "mov";
  if (mime === "video/x-matroska") return "mkv";
  return fallback;
}

/** Render the per-scene asset paths as a tree fragment for the diagram. */
export function assetsPathTree(
  piece: ReturnType<typeof usePieceStore.getState>["piece"],
): string {
  const lines: string[] = [];
  const scenes = piece.storyboard.scenes;
  scenes.forEach((scene, i) => {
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
      if (!vs || vs.skipped) continue;
      const ref = vs.imageRef ?? vs.videoRef;
      if (!ref) continue;
      const file = defaultAssetPath(vs, sceneIndex, slot).replace(
        /^\.\/assets\//,
        "",
      );
      lines.push(`    ├── ${file}`);
    }
  });
  if (lines.length === 0) return "    └── (no assets needed)";
  lines[lines.length - 1] = lines[lines.length - 1].replace("├──", "└──");
  return lines.join("\n");
}

export function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return "just now";
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} min ago`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)} hr ago`;
  return `${Math.floor(ms / 86_400_000)} d ago`;
}
