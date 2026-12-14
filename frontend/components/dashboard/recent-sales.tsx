import type { ReactNode } from "react";
import { Receipt, Undo2 } from "lucide-react";

import { Card } from "@/components/app/card";
import { EmptyState } from "@/components/app/empty-state";
import { TextLink } from "@/components/auth/text-link";
import { cn } from "@/lib/utils";

export type RecentSaleRow = {
  id: string;
  /** "4 Dec, 10:29". */
  time: string;
  /** What was sold: "Butter croissant (2 pcs) and Whole milk 1L (1 pc)". */
  items: string;
  /** "$6.50". */
  total: string;
  cancelled: boolean;
};

type RecentSalesProps = {
  id: string;
  title: string;
  tag?: ReactNode;
  /** Newest first. */
  rows: RecentSaleRow[];
  cancelledLabel: string;
  /** The Sales screen, as a visible link. */
  link: { href: string; label: string };
  empty: { title: string; line: string };
};

/** The last few sales on the dashboard, with the way to all of them on the Sales screen. */
export function RecentSales({ id, title, tag, rows, cancelledLabel, link, empty }: RecentSalesProps) {
  return (
    <Card id={id} title={title} action={tag}>
      {rows.length === 0 ? (
        <EmptyState Icon={Receipt} {...empty} />
      ) : (
        <ul data-stagger>
          {rows.map((row) => (
            <li key={row.id} className="flex min-h-15 items-center justify-between gap-3 border-t border-border py-2">
              <div className="min-w-0">
                <p className="font-medium text-ink tabular-nums">{row.time}</p>
                <p className="text-sm break-words text-muted-foreground">{row.items}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {/* Prices read left to right even on the Arabic page. */}
                <span dir="ltr" className={cn("font-semibold text-ink tabular-nums", row.cancelled && "text-muted-foreground line-through")}>
                  {row.total}
                </span>
                {row.cancelled ? (
                  <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-muted-foreground">
                    <Undo2 className="size-4" aria-hidden />
                    {cancelledLabel}
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      <TextLink href={link.href} className="self-start">
        {link.label}
      </TextLink>
    </Card>
  );
}
