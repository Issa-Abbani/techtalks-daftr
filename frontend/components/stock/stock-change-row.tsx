import { ClipboardCheck, Package, PackagePlus, Trash2, type LucideIcon } from "lucide-react";

import { fill, formatAsOf, formatQuantity } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import type { Product } from "@/lib/products";
import type { StockChange, StockChangeType } from "@/lib/stock";
import { cn } from "@/lib/utils";

// Each type's icon and colour. Waste is the only one in danger colours: stock that's lost.
const typeStyles: Record<StockChangeType, { Icon: LucideIcon; className: string }> = {
  restock: { Icon: PackagePlus, className: "bg-success-soft text-success" },
  waste: { Icon: Trash2, className: "bg-danger-soft text-danger" },
  adjustment: { Icon: ClipboardCheck, className: "bg-primary-soft text-primary" },
  initial: { Icon: Package, className: "bg-primary-soft text-primary" },
};

/** One stock change in a list: what happened, to which product, how much, when and why. */
export function StockChangeRow({
  lang,
  change,
  product,
  strings,
  units,
}: {
  lang: Locale;
  change: StockChange;
  product: Product;
  strings: Dictionary["stock"];
  units: Dictionary["products"]["units"];
}) {
  const { Icon, className } = typeStyles[change.type];
  const quantity = formatQuantity(lang, Math.abs(change.quantityDelta), units[product.unit].amount);
  return (
    <li className="flex items-start gap-3 py-3">
      <span className={cn("mt-0.5 grid size-10 shrink-0 place-items-center rounded-[8px]", className)}>
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p className="min-w-0 font-semibold break-words text-ink">{product.name}</p>
          {/* +24 pcs in green, −3 pcs in red; the sign says it too, not just the colour. */}
          <p
            className={cn(
              "shrink-0 font-semibold tabular-nums",
              change.quantityDelta > 0 ? "text-success" : "text-danger"
            )}
          >
            <bdi>{fill(change.quantityDelta > 0 ? strings.added : strings.removed, { quantity })}</bdi>
          </p>
        </div>
        <p className="text-sm text-muted-foreground">
          {strings.types[change.type]} · {formatAsOf(lang, new Date(change.at))}
        </p>
        {change.reason ? <p className="text-sm break-words text-ink">{change.reason}</p> : null}
      </div>
    </li>
  );
}
