import { CalendarX, CircleCheck, CircleX, TriangleAlert } from "lucide-react";

import type { StockStatus } from "@/lib/stock-status";
import { cn } from "@/lib/utils";

// Out of stock and Expired share colours on purpose (both mean "you can't sell this");
// the icon and the word tell them apart.
const styles = {
  healthy: { Icon: CircleCheck, className: "bg-success-soft text-success" },
  low: { Icon: TriangleAlert, className: "bg-warning-soft text-warning" },
  out: { Icon: CircleX, className: "bg-danger-soft text-danger" },
  expired: { Icon: CalendarX, className: "bg-danger-soft text-danger" },
};

/**
 * Ledger StatusBadge: a product's stock status as an icon and a word, never colour alone.
 * Work out the status with stockStatus() in lib/stock-status.ts; the word comes from the
 * locale files ("stockStatus").
 */
export function StatusBadge({ status, label }: { status: StockStatus; label: string }) {
  const { Icon, className } = styles[status];

  return (
    <span
      className={cn(
        "inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-full ps-2 pe-2.5 text-[13px] font-semibold whitespace-nowrap",
        className
      )}
    >
      <Icon className="size-4" aria-hidden />
      {label}
    </span>
  );
}
