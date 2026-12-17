// apps/web/src/steps/assemble/ColorsAndFontsPanel.tsx
//
// v0.38-phaseD2 step 2.10 — extracted from AssembleStep.tsx:
//   - JSX L1886–1958 (the Colors & fonts Card)
//   - styleCustomizeOpen state (L371)
//
// Wraps VisualStyleControls with the Customize toggle and the resolved-
// identity summary. Calls useResolvedVisualIdentity for the four
// derived values.

import { useState } from "react";
import { Card } from "../../components/ui/Card.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { usePieceStore } from "../../store/piece.ts";
import { useProfileStore } from "../../store/profile.ts";
import { VisualStyleControls } from "./VisualStyleControls.tsx";
import { useResolvedVisualIdentity } from "./hooks/useResolvedVisualIdentity.ts";

export function ColorsAndFontsPanel() {
  const piece = usePieceStore((s) => s.piece);
  const profile = useProfileStore((s) => s.profile);
  const patchProfile = useProfileStore((s) => s.patchProfile);
  const setPieceVisualIdentity = usePieceStore((s) => s.setPieceVisualIdentity);

  // v0.9 — controls the expand/collapse of the Visual style panel.
  // Default closed: most users will accept the inherited defaults; the
  // compact summary already tells them what they'll get.
  const [styleCustomizeOpen, setStyleCustomizeOpen] = useState(false);

  const { style, theme, displayFont, bodyFont } = useResolvedVisualIdentity();

  return (
    // v0.30 Phase 4d — renamed from "Visual style". The v0.9 Style
    // dropdown (brutalist/cinematic/broadcast/glitch) and the
    // companion CaptionPreviewTile have been removed; the v0.30
    // CaptionStudioPanel now owns caption identity, and the
    // remaining three controls (Theme + Display font + Body font)
    // drive colour + typography only. `piece.styleId` and
    // `profile.defaultStyleId` remain in the schema so legacy
    // pieces continue to resolve through the font-fallback chain
    // (piece.displayFont → profile.defaultDisplayFont →
    // style.fonts.display → "Anton") inside useRebuildAssembledReel
    // / runFullDerivation — only the UI surface to the first link
    // is reshaped.
    <Card eyebrow="Colors & fonts">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <div className="font-editorial italic text-ink/80 text-sm leading-snug">
          <strong className="not-italic font-display uppercase tracking-tight text-ink">
            {theme.name}
          </strong>{" "}
          · {displayFont} + {bodyFont}
          {!piece.themeId && !piece.displayFont && !piece.bodyFont ? (
            <span className="block text-xs text-ink/60 mt-1 not-italic font-mono">
              Inherited from your profile defaults.
            </span>
          ) : (
            <span className="block text-xs text-ink/60 mt-1 not-italic font-mono">
              Custom for this reel.
            </span>
          )}
        </div>
        <Button
          variant="bone"
          onClick={() => setStyleCustomizeOpen((o) => !o)}
        >
          {styleCustomizeOpen ? "Done customizing" : "Customize"}
        </Button>
      </div>

      {styleCustomizeOpen ? (
        <div className="mt-5 space-y-5">
          <VisualStyleControls
            piece={piece}
            profile={profile}
            resolvedStyle={style}
            resolvedTheme={theme}
            resolvedDisplayFont={displayFont}
            resolvedBodyFont={bodyFont}
            onChange={setPieceVisualIdentity}
            onSaveAsDefaults={() => {
              patchProfile({
                defaultStyleId: style.id,
                defaultThemeId: theme.id,
                defaultDisplayFont: displayFont,
                defaultBodyFont: bodyFont,
              });
            }}
            onResetToProfile={() => {
              setPieceVisualIdentity({
                styleId: undefined,
                themeId: undefined,
                displayFont: undefined,
                bodyFont: undefined,
              });
            }}
          />
        </div>
      ) : null}
    </Card>
  );
}
