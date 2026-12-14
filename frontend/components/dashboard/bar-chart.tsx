import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, type LucideIcon } from "lucide-react";

import { Card } from "@/components/app/card";
import { EmptyState } from "@/components/app/empty-state";
import { textLinkClassName } from "@/components/auth/text-link";
import { animationOrder } from "@/lib/motion";
import { cn } from "@/lib/utils";

export type BarChartRow = {
  id: string;
  /** Opens what the bar shows: that day's sales, that product. */
  href: string;
  label: string;
  value: number;
  /** The value as people read it, with its unit: "3 days", "$420". */
  valueText: string;
  /** Shown next to the name, e.g. a "Low stock" badge. Bars themselves never change colour. */
  note?: ReactNode;
};

type BarChartProps = {
  id: string;
  /** The owner's question: "When will each product run out?" */
  title: string;
  /** One sentence: the period, the as-of time and the main finding. Screen readers get it as the description. */
  summary: string;
  /** The "Sample data" tag while the numbers are invented. */
  tag?: ReactNode;
  /** Already sorted by the answer. */
  rows: BarChartRow[];
  /** The axis's unit: "Days", "Sales". */
  axisTitle: string;
  formatTick: (value: number) => string;
  table: { toggle: string; labelHeader: string; valueHeader: string };
  empty: { Icon: LucideIcon; title: string; line: string };
};

/** An axis top and step with round numbers and at most five gaps: 11 -> 0, 5, 10, 15. */
function niceScale(max: number) {
  if (max <= 0) return { top: 1, step: 1 };
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  return { top: Math.ceil(max / step) * step, step };
}

/**
 * Ledger Chart: horizontal bars answering one question, in `chart-1`, one series so no legend.
 * The axis starts at 0 with even steps and names its unit; the value sits after each bar in ink.
 * Each bar links to what it shows, and shows a tooltip on hover or focus, and
 * "Show as table" gives the same numbers as a table. Plain HTML and CSS, no chart library.
 */
export function BarChart({ id, title, summary, tag, rows, axisTitle, formatTick, table, empty }: BarChartProps) {
  if (rows.length === 0) {
    return (
      <Card id={id} title={title} action={tag}>
        <EmptyState {...empty} />
      </Card>
    );
  }

  const { top, step } = niceScale(Math.max(...rows.map((row) => row.value)));
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const summaryId = `${id}-summary`;
  const percent = (value: number) => `${(value / top) * 100}%`;

  return (
    <Card id={id} title={title} action={tag}>
      <p id={summaryId} className="text-sm text-muted-foreground">
        {summary}
      </p>

      <ol aria-describedby={summaryId} data-stagger className="flex flex-col gap-3">
        {rows.map((row, index) => (
          <li key={row.id} className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-[15px] font-medium text-ink">{row.label}</span>
              {row.note}
            </div>
            <Link
              href={row.href}
              aria-label={`${row.label}: ${row.valueText}`}
              className="group relative flex min-h-11 items-center gap-2 rounded-[4px] hover:bg-primary-soft/60 lg:min-h-7"
            >
              <span className="flex-1">
                {/* Square at the baseline, 4px round at the data end; `rounded-e` flips in Arabic. */}
                {/* bar-in: grows from the start edge when the chart appears, after the bar before it. */}
                <span className="bar-in block h-4 rounded-e-[4px] bg-chart-1" style={animationOrder(index, { width: percent(row.value) })} />
              </span>
              <span className="w-20 shrink-0 text-sm text-ink tabular-nums">{row.valueText}</span>
              {/* Repeats what's visible, on hover and on keyboard focus. */}
              <span className="pointer-events-none invisible absolute start-0 bottom-full z-10 mb-1 rounded-[8px] border border-border-strong bg-surface px-2 py-1 text-sm whitespace-nowrap text-ink group-hover:visible group-focus-visible:visible">
                {row.label}: {row.valueText}
              </span>
            </Link>
          </li>
        ))}
      </ol>

      {/* The axis lines up with the bars: same flexible width, same value column after it. */}
      <div aria-hidden className="flex items-start gap-2">
        <div className="relative h-6 flex-1 border-t border-border-strong">
          {ticks.map((tick, i) => (
            <span
              key={tick}
              className={cn(
                "absolute top-1 text-xs text-muted-foreground tabular-nums",
                // First label starts at its tick, last one ends at it, the rest are centred.
                i === ticks.length - 1
                  ? "-translate-x-full rtl:translate-x-full"
                  : i > 0 && "-translate-x-1/2 rtl:translate-x-1/2"
              )}
              style={{ insetInlineStart: percent(tick) }}
            >
              {formatTick(tick)}
            </span>
          ))}
        </div>
        <span className="w-20 shrink-0 pt-1 text-xs text-muted-foreground">{axisTitle}</span>
      </div>

      <details className="group/table">
        <summary className={cn(textLinkClassName, "w-fit cursor-pointer list-none gap-1 [&::-webkit-details-marker]:hidden")}>
          {table.toggle}
          <ChevronDown className="size-5 group-open/table:rotate-180" aria-hidden />
        </summary>
        <table className="mt-2 w-full text-sm">
          <thead>
            <tr className="text-muted-foreground">
              <th scope="col" className="py-2 text-start font-semibold">
                {table.labelHeader}
              </th>
              <th scope="col" className="py-2 text-end font-semibold">
                {table.valueHeader}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="py-2 text-ink">{row.label}</td>
                <td className="py-2 text-end text-ink tabular-nums">{row.valueText}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Card>
  );
}
