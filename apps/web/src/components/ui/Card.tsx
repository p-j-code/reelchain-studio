import type { HTMLAttributes, ReactNode } from "react";

interface Props extends HTMLAttributes<HTMLDivElement> {
  eyebrow?: string;
  children: ReactNode;
}

// Editorial card — use sparingly. The hard shadow is a strong signal;
// when every element is "hard" the screen feels noisy. Pair with
// negative space and quieter siblings.
export function Card({ eyebrow, className = "", children, ...rest }: Props) {
  return (
    <div {...rest} className={`card-hard ${className}`}>
      {eyebrow ? <div className="label-eyebrow mb-3">{eyebrow}</div> : null}
      {children}
    </div>
  );
}
