import type { ReactNode } from "react";
import Link from "next/link";
import { CircleCheck } from "lucide-react";

import { Card } from "@/components/app/card";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import type { StockStatus } from "@/lib/stock-status";

export type RunningLowRow = {
  id: string;
  name: string;
  /** "3 left, reorder at 6". */
  detail: string;
  status: StockStatus;
  statusLabel: string;
  /** The product's own page. */
  href: string;
  /** "Restock 9": the Stock changes form, filled in with a delivery that gets it well above its reorder level.
   * Left out for people who can't change stock. */
  restock?: { label: string; spokenLabel: string; href: string };
  /** Start a sale with it, when there's any left to sell (and they may sell). */
  sell?: { label: string; spokenLabel: string; href: string };
};

type RunningLowListProps = {
  id: string;
  title: string;
  tag?: ReactNode;
  /** Most urgent first. */
  rows: RunningLowRow[];
  empty: { title: string; line: string };
};

/**
 * Products to reorder, as a list rather than a chart (Ledger: owners act on names, not shapes).
 * Each row: the name (opens the product's page), what's left and the reorder level, the status,
 * and what to do about it: Restock, or Sell while some is left.
 */
export function RunningLowList({ id, title, tag, rows, empty }: RunningLowListProps) {
  return (
    <Card id={id} title={title} action={tag}>
      {rows.length === 0 ? (
        <EmptyState Icon={CircleCheck} {...empty} />
      ) : (
        <ul data-stagger>
          {rows.map((row) => (
            <li key={row.id} className="flex min-h-15 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border py-2">
              <div className="min-w-0 flex-1">
                <Link href={row.href} className="inline-flex min-h-11 items-center font-medium text-ink underline-offset-4 hover:underline lg:min-h-0">
                  {row.name}
                </Link>
                <p className="text-sm text-muted-foreground tabular-nums">{row.detail}</p>
              </div>
              <StatusBadge status={row.status} label={row.statusLabel} />
              <div className="flex w-full gap-2 empty:hidden sm:w-auto">
                {[row.restock, row.sell].filter((action) => action !== undefined).map((action) => (
                  <Button key={action.href} asChild variant="outline" className="h-11 min-w-11 flex-1 rounded-[8px] px-3 text-sm font-semibold sm:flex-none">
                    <Link href={action.href} aria-label={action.spokenLabel}>
                      {action.label}
                    </Link>
                  </Button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
