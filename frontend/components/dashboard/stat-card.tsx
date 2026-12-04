import type { ReactNode } from "react";

import { TextLink } from "@/components/auth/text-link";
import { cn } from "@/lib/utils";

type StatCardProps = {
  id: string;
  /** What the number is: "Total stock value". */
  label: string;
  /** Already formatted: "$1,284". */
  value: string;
  /** Scope and as-of time: "Across 8 products, as of 4 Dec, 10:42". A number without a time can't be trusted. */
  note: string;
  /** The "Sample data" tag while the number is invented. */
  tag?: ReactNode;
  /** The list behind the number, as a visible link. */
  link: { href: string; label: string };
};

/** Ledger StatCard: one headline number, its label, its context, and the way to the list behind it. */
export function StatCard({ id, label, value, note, tag, link }: StatCardProps) {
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
          value.length > 10 ? "text-3xl" : "text-[40px]/[48px]"
        )}
      >
        {value}
      </p>
      <p className="text-sm text-muted-foreground">{note}</p>
      <TextLink href={link.href} className="mt-1 self-start">
        {link.label}
      </TextLink>
    </section>
  );
}
