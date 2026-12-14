import type { ReactNode } from "react";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";

import { TextLink } from "@/components/auth/text-link";
import { CountUp } from "@/components/dashboard/count-up";
import { Sparkline } from "@/components/products/sparkline";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

type StatCardProps = {
  id: string;
  /** What the number is: "Total stock value". */
  label: string;
  /** The number: counted up when the page opens. */
  value: number;
  /** "money" shows it as "$1,284"; "number" as a plain count. */
  format: "money" | "number";
  /** Scope and as-of time: "Across 8 products, as of 4 Dec, 10:42". A number without a time can't be trusted. */
  note: string;
  /** The "Sample data" tag while the number is invented. */
  tag?: ReactNode;
  /** The list behind the number, as a visible link. */
  link: { href: string; label: string };
  /** How it compares with the week before: "12% more than the week before". */
  trend?: { direction: "up" | "down" | "same"; text: string };
  /** Each of the last 7 days as a tiny chart; `label` says what it shows. */
  days?: { values: number[]; label: string };
};

const trendStyles = {
  up: { Icon: TrendingUp, className: "text-success" },
  down: { Icon: TrendingDown, className: "text-danger" },
  same: { Icon: Minus, className: "text-muted-foreground" },
};

/** Ledger StatCard: one headline number, its label, its context, and the way to the list behind it. */
export function StatCard({ id, label, value, format, note, tag, link, trend, days }: StatCardProps) {
  const TrendIcon = trend && trendStyles[trend.direction].Icon;
  const finalText = format === "money" ? formatMoney(value) : String(value);
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-4 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <h2 id={id} className="text-sm font-medium text-muted-foreground">
          {label}
        </h2>
        {tag}
      </div>
      {/* Ledger: big display size, stepping down once the number is longer than 10 characters. */}
      <p
        className={cn(
          "font-semibold tracking-[-0.02em] text-ink tabular-nums",
          finalText.length > 10 ? "text-3xl" : "text-[40px]/[48px]"
        )}
      >
        <CountUp value={value} format={format} />
      </p>
      {trend && TrendIcon ? (
        <p className={cn("flex items-center gap-1.5 text-sm font-medium", trendStyles[trend.direction].className)}>
          <TrendIcon className="size-4 shrink-0" aria-hidden />
          {trend.text}
        </p>
      ) : null}
      {days ? (
        <div className="py-1">
          <Sparkline units={days.values} label={days.label} />
        </div>
      ) : null}
      <p className="text-sm text-muted-foreground">{note}</p>
      <TextLink href={link.href} className="mt-1 self-start">
        {link.label}
      </TextLink>
    </section>
  );
}
