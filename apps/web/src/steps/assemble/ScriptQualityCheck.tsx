// apps/web/src/steps/assemble/ScriptQualityCheck.tsx
//
// v0.38-phaseD2 step 2.5 — extracted from AssembleStep.tsx:
//   - JSX L1630–1677 (the warning Card)
//   - suspiciousLines memo (L644–663)
//   - isScriptLineSuspicious helper (L164–192)
//
// Renders the v0.6.1 quality-check Card when the user's script has
// lines that look like raw CSV leakage. Returns null (no card) when
// the script is clean — same as the original conditional render.

import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Card } from "../../components/ui/Card.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { usePieceStore } from "../../store/piece.ts";

/**
 * Detect script lines that look like raw CSV / table-row leakage —
 * the v0.6 bug class. If the user's piece has any of these, the
 * assembled HTML will literally show "2,\"Talking head, pointing\"..."
 * as the on-screen caption. Surface a warning before they hit Generate.
 *
 * Patterns we flag:
 *   - Starts with a digit-comma-quote: `2,"...`
 *   - Contains a header-row marker `Time,Visual,Voiceover` (case-insensitive)
 *   - Contains a quoted-comma-quoted run `","` 3+ times (CSV cell separators)
 *   - Pipe `|` as a literal character (table-row leakage)
 */
function isScriptLineSuspicious(voice: string): { bad: boolean; why?: string } {
  if (!voice) return { bad: false };
  const v = voice.trim();
  if (/^\d+\s*,\s*["']/.test(v)) {
    return { bad: true, why: 'starts with `digit,"…` — looks like a CSV cell' };
  }
  if (/time\s*,\s*visual\s*,\s*voice/i.test(v)) {
    return { bad: true, why: "contains the literal header row" };
  }
  if (/"\s*,\s*"/.test(v) && (v.match(/"/g) || []).length >= 4) {
    return { bad: true, why: 'contains `","` — looks like CSV separators' };
  }
  if (v.includes("|")) {
    return { bad: true, why: "contains a literal `|` — table-row leakage" };
  }
  return { bad: false };
}

export function ScriptQualityCheck() {
  const navigate = useNavigate();
  const pieceId = usePieceStore((s) => s.piece.id);
  const scriptLines = usePieceStore((s) => s.piece.script.lines);

  // v0.6.1: detect CSV-leak / table-row pollution in voice fields.
  // The v0.6 parser bug let raw CSV rows leak into voice, which then
  // became the caption text. Flag those lines BEFORE the user wastes
  // tokens generating an HTML reel that says `2,"Talking head, pointing"`
  // on screen.
  const suspiciousLines = useMemo(() => {
    const flagged: { lineNum: number; why: string; preview: string }[] = [];
    scriptLines.forEach((line, i) => {
      const result = isScriptLineSuspicious(line.voice);
      if (result.bad) {
        flagged.push({
          lineNum: i + 1,
          why: result.why!,
          preview:
            line.voice.length > 60 ? line.voice.slice(0, 60) + "…" : line.voice,
        });
      }
    });
    return flagged;
  }, [scriptLines]);

  if (suspiciousLines.length === 0) return null;

  return (
    <Card eyebrow="⚠ Script quality check">
      <p className="font-editorial italic text-ink/80">
        <strong className="not-italic font-display uppercase">
          Hold on — {suspiciousLines.length} of your script line
          {suspiciousLines.length === 1 ? "" : "s"} look
          {suspiciousLines.length === 1 ? "s" : ""} like raw CSV.
        </strong>{" "}
        If you Generate now, the assembled HTML will literally show those
        characters as on-screen captions. Re-draft Step 05's script first to
        fix this.
      </p>
      <ul className="mt-3 space-y-1 font-mono text-[11px] text-ink/80">
        {suspiciousLines.slice(0, 4).map((s) => (
          <li
            key={s.lineNum}
            className="border-l-2 border-alert pl-3 py-0.5"
          >
            <span className="text-ink/40">Line {s.lineNum}</span> ·{" "}
            <span className="text-alert/80">{s.why}</span>
            <div className="mt-0.5 text-ink/60 italic font-sans text-xs">
              "{s.preview}"
            </div>
          </li>
        ))}
        {suspiciousLines.length > 4 ? (
          <li className="text-ink/50">
            … and {suspiciousLines.length - 4} more.
          </li>
        ) : null}
      </ul>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button
          variant="ink"
          onClick={() => navigate(`/piece/${pieceId}/script`)}
        >
          ← Open Step 05 (Script)
        </Button>
        <Link
          to={`/piece/${pieceId}/storyboard`}
          className="self-center font-mono text-xs text-ink/60 underline underline-offset-2 hover:text-ink"
        >
          … or jump to Storyboard
        </Link>
      </div>
    </Card>
  );
}
