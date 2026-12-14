"use client";

import { Undo2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { fill, formatAsOf, formatPrice, formatQuantity } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import type { Product } from "@/lib/products";
import type { Sale } from "@/lib/sales";
import { cn } from "@/lib/utils";

type SaleListProps = {
  lang: Locale;
  sales: Sale[];
  /** The shop's products by id, for the names and units of what was sold. */
  products: Record<string, Pick<Product, "name" | "unit">>;
  strings: Dictionary["sales"];
  units: Dictionary["products"]["units"];
  onCancel: (sale: Sale) => void;
};

/**
 * The sales, shown two ways for two screen sizes, like the products list:
 * - phones (below 768px): one card per sale, with "Cancel sale" spelled out
 * - tablets and up: a table, one row per sale, with an icon button to save space
 * Only one is visible at a time (the other is display: none, so screen readers skip it too).
 *
 * A cancelled sale stays in the list: its total is struck through and it says "Cancelled",
 * never colour alone.
 */
export function SaleList({ lang, sales, products, strings, units, onCancel }: SaleListProps) {
  const time = (sale: Sale) => formatAsOf(lang, new Date(sale.soldAt));
  const items = (sale: Sale) =>
    sale.items.map((item) => {
      const product =
        products[item.productId] ?? (item.productName ? { name: item.productName, unit: item.unit ?? "pcs" } : undefined);
      return fill(strings.item, {
        product: product?.name ?? strings.unknownProduct,
        quantity: product ? formatQuantity(lang, item.quantity, units[product.unit].amount) : item.quantity,
      });
    });
  // The button names its sale for screen readers: "Cancel the sale from 4 Dec, 10:31".
  const cancelLabel = (sale: Sale) => fill(strings.cancelLabel, { time: time(sale) });
  const isCancelled = (sale: Sale) => sale.status === "void";

  const status = (sale: Sale) =>
    isCancelled(sale) ? (
      <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-border-strong ps-2 pe-2.5 text-[13px] font-semibold whitespace-nowrap text-muted-foreground">
        <Undo2 className="size-4" aria-hidden />
        {strings.cancelled}
      </span>
    ) : (
      <span className="text-sm text-muted-foreground">{strings.completed}</span>
    );

  const total = (sale: Sale) => (
    // Prices read left to right ($2.50) even on the Arabic page.
    <span dir="ltr" className={cn(isCancelled(sale) && "text-muted-foreground line-through")}>
      {formatPrice(sale.total)}
    </span>
  );

  const reason = (sale: Sale) =>
    sale.voidReason ? (
      <p className="text-sm break-words text-muted-foreground">{fill(strings.reason, { reason: sale.voidReason })}</p>
    ) : null;

  return (
    <>
      <ul data-stagger className="flex flex-col gap-3 md:hidden" data-testid="sale-cards">
        {sales.map((sale) => (
          <li key={sale.id} className="flex flex-col gap-3 rounded-lg border border-border p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-col items-start gap-1">
                <p className="font-semibold text-ink tabular-nums">{time(sale)}</p>
                {status(sale)}
              </div>
              <p className="text-lg font-semibold text-ink tabular-nums">{total(sale)}</p>
            </div>
            <ul className="flex flex-col gap-1 text-sm text-ink">
              {items(sale).map((item, i) => (
                <li key={i} className="break-words">
                  {item}
                </li>
              ))}
            </ul>
            {reason(sale)}
            {isCancelled(sale) ? null : (
              <Button
                type="button"
                variant="outline"
                onClick={() => onCancel(sale)}
                aria-label={cancelLabel(sale)}
                className="h-11 rounded-[8px] text-base font-semibold text-danger-solid hover:text-danger-solid focus-visible:outline-solid focus-visible:ring-0"
              >
                <Undo2 className="size-5" aria-hidden />
                {strings.cancelButton}
              </Button>
            )}
          </li>
        ))}
      </ul>

      {/* `relative` keeps anything positioned inside the scroll area from widening the page. */}
      <div className="relative hidden overflow-x-auto md:block" data-testid="sale-table">
        <table className="w-full text-base">
          <thead>
            <tr className="border-b border-border text-sm text-muted-foreground">
              <th scope="col" className="py-3 pe-4 text-start font-medium">
                {strings.columns.time}
              </th>
              <th scope="col" className="px-3 py-3 text-start font-medium">
                {strings.columns.products}
              </th>
              <th scope="col" className="px-3 py-3 text-end font-medium">
                {strings.columns.total}
              </th>
              <th scope="col" className="px-3 py-3 text-start font-medium">
                {strings.columns.status}
              </th>
              <th scope="col" className="ps-3 py-3 text-end font-medium">
                <span className="sr-only">{strings.columns.actions}</span>
              </th>
            </tr>
          </thead>
          <tbody data-stagger>
            {sales.map((sale) => (
              <tr key={sale.id} className="border-b border-border align-top last:border-0">
                <th scope="row" className="py-3 pe-4 text-start font-semibold whitespace-nowrap text-ink tabular-nums">
                  {time(sale)}
                </th>
                <td className="px-3 py-3">
                  <ul className="flex flex-col gap-0.5 text-ink">
                    {items(sale).map((item, i) => (
                      <li key={i} className="break-words">
                        {item}
                      </li>
                    ))}
                  </ul>
                  {reason(sale)}
                </td>
                <td className="px-3 py-3 text-end font-semibold whitespace-nowrap text-ink tabular-nums">{total(sale)}</td>
                <td className="px-3 py-3">{status(sale)}</td>
                <td className="ps-3 py-2">
                  {isCancelled(sale) ? null : (
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-lg"
                        onClick={() => onCancel(sale)}
                        aria-label={cancelLabel(sale)}
                        title={cancelLabel(sale)}
                        className="size-11 text-danger-solid hover:text-danger-solid"
                      >
                        <Undo2 className="size-5" aria-hidden />
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
