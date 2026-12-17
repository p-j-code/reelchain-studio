// Tiny relative-time formatter — saves us pulling in dayjs for handful of usages.
// "Just now" / "Xs ago" / "Xm ago" / "Xh ago" / "yesterday" / "Xd ago" / dd MMM.
//
// Used by: AppShell header ("saved X ago"), PieceCard ("updated X ago").
export function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  const now = Date.now();
  const s = Math.floor((now - then) / 1000);
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d === 1) return "yesterday";
  if (d < 30) return `${d}d ago`;
  const dt = new Date(iso);
  return `${dt.getDate()} ${dt.toLocaleString("en", { month: "short" })}`;
}
