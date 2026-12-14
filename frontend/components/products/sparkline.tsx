/**
 * A tiny chart of units sold on each of the last 7 days, oldest first: seven bars the size of a
 * word, to spot at a glance what's moving. Its words (`label`, "Sold in the last 7 days: 12 pcs")
 * are what screen readers hear; a week without sales shows a flat line of dots.
 */
export function Sparkline({ units, label }: { units: number[]; label: string }) {
  const busiest = Math.max(...units, 0);
  return (
    <svg viewBox="0 0 48 16" role="img" aria-label={label} className="h-4 w-12 shrink-0 text-chart-1">
      <title>{label}</title>
      {units.map((n, i) => {
        const height = busiest > 0 && n > 0 ? Math.max(2, (n / busiest) * 16) : 1;
        return <rect key={i} x={i * 7} y={16 - height} width="5" height={height} rx="1" fill="currentColor" opacity={n > 0 ? 1 : 0.35} />;
      })}
    </svg>
  );
}
