import { Link, useParams } from "react-router-dom";
import { Card } from "./Card.tsx";

interface Props {
  stepNum: string;
  title: string;
  blurb: string;
  // The corresponding step component in an earlier content-studio prototype.
  // Lifting it here is the next chunk of Wave 1 work.
  liftFrom: string;
  // What to do next — mirrors the IdeationStep pattern.
  nextSlug?: string;
}

export function StepStub({ stepNum, title, blurb, liftFrom, nextSlug }: Props) {
  const params = useParams();
  const pieceId = params.pieceId ?? "current";

  return (
    <div className="animate-fade-in-up space-y-6">
      <header>
        <div className="label-eyebrow">Step {stepNum}</div>
        <h1 className="text-5xl mt-1">{title}</h1>
        <p className="font-editorial italic text-ink/70 mt-3 max-w-2xl">
          {blurb}
        </p>
      </header>

      <Card eyebrow="Not built yet">
        <p className="font-sans text-ink/80 leading-relaxed">
          This step is a stub. To build it out, follow the{" "}
          <code className="font-mono text-sm bg-gold-glow/40 px-1.5 py-0.5">
            IdeationStep.tsx
          </code>{" "}
          pattern: read state from <code className="font-mono text-sm">
            usePieceStore
          </code>
          , build a prompt (reuse from{" "}
          <code className="font-mono text-sm">@reelchain/shared</code>),{" "}
          <code className="font-mono text-sm">runPrompt()</code>, parse, and
          write back to the store.
        </p>
        <div className="mt-4 border-l-4 border-gold pl-4 font-mono text-sm">
          Lift from:{" "}
          <span className="text-gold-deep">{liftFrom}</span>
        </div>
        {nextSlug ? (
          <div className="mt-6">
            <Link
              to={`/piece/${pieceId}/${nextSlug}`}
              className="btn-slam bg-bone text-ink"
            >
              Skip to next step →
            </Link>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
