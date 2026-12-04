import type { ReactNode } from "react";
import { CircleCheck } from "lucide-react";

import { Card } from "@/components/app/card";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import type { StockStatus } from "@/lib/stock-status";

export type RunningLowRow = {
  id: string;
  name: string;
  /** "3 left, reorder at 6". */
  detail: string;
  status: StockStatus;
  statusLabel: string;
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
 * Each row: name, what's left and the reorder level, then the status badge at the end.
 */
export function RunningLowList({ id, title, tag, rows, empty }: RunningLowListProps) {
  return (
    <Card id={id} title={title} action={tag}>
      {rows.length === 0 ? (
        <EmptyState Icon={CircleCheck} {...empty} />
      ) : (
        <ul>
          {rows.map((row) => (
            <li key={row.id} className="flex min-h-15 items-center justify-between gap-3 border-t border-border py-2">
              <div className="min-w-0">
                <p className="font-medium text-ink">{row.name}</p>
                <p className="text-sm text-muted-foreground tabular-nums">{row.detail}</p>
              </div>
              <StatusBadge status={row.status} label={row.statusLabel} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
