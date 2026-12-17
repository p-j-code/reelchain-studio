// apps/web/src/steps/assemble/hooks/useResolvedVisualIdentity.ts
//
// v0.38-phaseD2 step 2.9 — bundles the four resolved-identity memos
// from AssembleStep.tsx L680–713 into a single hook returning a
// struct.
//
// Consumers: ColorsAndFontsPanel, PreviewSection, useInAppExport.
// Each calls this hook independently; the result is referentially
// stable on (piece, profile) so memo-based downstream consumers
// behave the same as they did pre-D2.

import { useMemo } from "react";
import {
  getStylePreset,
  getColorTheme,
  resolvePieceStyleId,
  resolvePieceThemeId,
  resolvePieceDisplayFont,
  resolvePieceBodyFont,
} from "@reelchain/shared";
import { usePieceStore } from "../../../store/piece.ts";
import { useProfileStore } from "../../../store/profile.ts";

export interface ResolvedStyle {
  id: string;
  name: string;
  description: string;
  caption: Record<string, unknown>;
  animation: { entrance: string; emphasis: string };
  fonts: { display: string; body: string };
}

export interface ResolvedTheme {
  id: string;
  name: string;
  description: string;
  ink: string;
  bone: string;
  accent: string;
  accentDeep: string;
  accentGlow: string;
  captionText: string;
  captionBg: string;
}

export interface ResolvedVisualIdentity {
  style: ResolvedStyle;
  theme: ResolvedTheme;
  displayFont: string;
  bodyFont: string;
}

// v0.9 — Resolve the piece's actual visual identity for display in
// the panel summary + preview tile. Same fallback chain the prompt
// builder + canvas exporter use: piece → profile → preset default.
// Casts are needed because the resolvers come from .js source whose
// JSDoc declares `@returns {object}` — TS infers plain `object`. The
// shape contract is enforced by the jsdoc + smoke test.
export function useResolvedVisualIdentity(): ResolvedVisualIdentity {
  const piece = usePieceStore((s) => s.piece);
  const profile = useProfileStore((s) => s.profile);

  const style = useMemo(
    () =>
      getStylePreset(resolvePieceStyleId(piece, profile)) as unknown as ResolvedStyle,
    [piece, profile],
  );
  const theme = useMemo(
    () =>
      getColorTheme(resolvePieceThemeId(piece, profile)) as unknown as ResolvedTheme,
    [piece, profile],
  );
  const displayFont = resolvePieceDisplayFont(piece, profile, style);
  const bodyFont = resolvePieceBodyFont(piece, profile, style);

  return { style, theme, displayFont, bodyFont };
}
