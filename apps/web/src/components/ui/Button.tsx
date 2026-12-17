import type { ButtonHTMLAttributes, ReactNode } from "react";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "ink" | "gold" | "bone";
  children: ReactNode;
}

// Slam-button — see /styles/index.css `.btn-slam` for the base,
// here we just pick the colorway. Three variants:
//   ink   — primary CTA, ink background bone text
//   gold  — destructive-but-cheerful, gold on ink (used for "Generate")
//   bone  — secondary, bone background ink text
export function Button({
  variant = "ink",
  className = "",
  children,
  ...rest
}: Props) {
  const v =
    variant === "ink"
      ? "bg-ink text-bone hover:bg-ink"
      : variant === "gold"
        ? "bg-gold text-ink hover:bg-gold-glow"
        : "bg-bone text-ink hover:bg-gold-glow";
  return (
    <button {...rest} className={`btn-slam ${v} ${className}`}>
      {children}
    </button>
  );
}
