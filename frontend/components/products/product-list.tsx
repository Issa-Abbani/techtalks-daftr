"use client";

import { Pencil, Printer, Trash2 } from "lucide-react";

import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { asEan13 } from "@/lib/barcode";
import { fill, formatDate, formatPrice, formatQuantity } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import type { Product } from "@/lib/products";
import type { StockStatus } from "@/lib/stock-status";
import { cn } from "@/lib/utils";

/** A product plus the stock status worked out for it, ready to show. */
export type ProductRow = Product & { status: StockStatus };

type ProductListProps = {
  lang: Locale;
  rows: ProductRow[];
  strings: Dictionary["products"];
  statusWords: Dictionary["stockStatus"];
  /** The shop's category names by id. */
  categoryNames: Record<string, string>;
  onEdit: (product: Product) => void;
  onDelete: (product: Product) => void;
  /** Opens label printing. Only offered for products whose barcode can be printed (EAN-13 or UPC-A). */
  onPrintLabel: (product: Product, ean: string) => void;
};

/**
 * The products, shown two ways for two screen sizes:
 * - phones (below 768px): one card per product, with Edit and Delete buttons spelled out
 * - tablets and up: a table, one row per product, with icon buttons to save space
 * Only one is visible at a time (the other is display: none, so screen readers skip it too).
 */
export function ProductList({
  lang,
  rows,
  strings,
  statusWords,
  categoryNames,
  onEdit,
  onDelete,
  onPrintLabel,
}: ProductListProps) {
  const quantity = (row: ProductRow, n: number | null) =>
    n === null ? "—" : formatQuantity(lang, n, strings.units[row.unit].amount);
  // Every action button names its product for screen readers: "Edit Butter croissant", not just "Edit".
  const editLabel = (row: ProductRow) => fill(strings.editLabel, { product: row.name });
  const deleteLabel = (row: ProductRow) => fill(strings.deleteLabel, { product: row.name });
  const printLabel = (row: ProductRow) => fill(strings.labels.buttonLabel, { product: row.name });
  const printable = (row: ProductRow) => (row.sku ? asEan13(row.sku) : null);

  // Under the name: the category and barcode, then the expiry date if it has one.
  const details = (row: ProductRow) => (
    <>
      <span className="block text-sm break-words text-muted-foreground">
        {categoryNames[row.categoryId]}
        {row.sku ? (
          <>
            {" · "}
            <span dir="ltr" className="tabular-nums">
              {row.sku}
            </span>
          </>
        ) : null}
      </span>
      {row.expiresOn ? (
        <span
          className={cn(
            "block text-sm",
            row.status === "expired" ? "font-medium text-danger-solid" : "text-muted-foreground"
          )}
        >
          {fill(row.status === "expired" ? strings.expired : strings.expires, { date: formatDate(lang, row.expiresOn) })}
        </span>
      ) : null}
    </>
  );

  return (
    <>
      <ul className="flex flex-col gap-3 md:hidden" data-testid="product-cards">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-col gap-3 rounded-lg border border-border p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold break-words text-ink">{row.name}</p>
                {details(row)}
              </div>
              <StatusBadge status={row.status} label={statusWords[row.status]} />
            </div>

            <dl className="grid grid-cols-3 gap-2 text-sm">
              <div>
                <dt className="text-muted-foreground">{strings.columns.inStock}</dt>
                <dd className="font-medium text-ink tabular-nums">{quantity(row, row.quantity)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{strings.columns.reorderAt}</dt>
                <dd className="font-medium text-ink tabular-nums">{quantity(row, row.reorderLevel)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{strings.columns.price}</dt>
                {/* Prices read left to right ($2.50) even on the Arabic page. */}
                <dd className="font-medium text-ink tabular-nums">
                  <span dir="ltr">{formatPrice(row.unitPrice)}</span>
                </dd>
              </div>
            </dl>

            {/* Edit and Delete share the row; a printer button for labels sits at the end when the
                product has a printable barcode. On the narrowest phones it wraps below. */}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onEdit(row)}
                aria-label={editLabel(row)}
                className="h-11 min-w-25 flex-1 rounded-[8px] text-base font-semibold focus-visible:outline-solid focus-visible:ring-0"
              >
                <Pencil className="size-5" aria-hidden />
                {strings.editButton}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => onDelete(row)}
                aria-label={deleteLabel(row)}
                className="h-11 min-w-25 flex-1 rounded-[8px] text-base font-semibold text-danger-solid hover:text-danger-solid focus-visible:outline-solid focus-visible:ring-0"
              >
                <Trash2 className="size-5" aria-hidden />
                {strings.deleteButton}
              </Button>
              {printable(row) ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onPrintLabel(row, printable(row)!)}
                  aria-label={printLabel(row)}
                  title={printLabel(row)}
                  className="size-11 shrink-0 rounded-[8px] focus-visible:outline-solid focus-visible:ring-0"
                >
                  <Printer className="size-5" aria-hidden />
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      {/* `relative` keeps anything positioned inside the scroll area from widening the page. */}
      <div className="relative hidden overflow-x-auto md:block" data-testid="product-table">
        <table className="w-full text-base">
          <thead>
            <tr className="border-b border-border text-sm text-muted-foreground">
              <th scope="col" className="py-3 pe-4 text-start font-medium">
                {strings.columns.product}
              </th>
              <th scope="col" className="px-3 py-3 text-end font-medium">
                {strings.columns.inStock}
              </th>
              <th scope="col" className="px-3 py-3 text-end font-medium">
                {strings.columns.reorderAt}
              </th>
              <th scope="col" className="px-3 py-3 text-end font-medium">
                {strings.columns.price}
              </th>
              <th scope="col" className="px-3 py-3 text-start font-medium">
                {strings.columns.status}
              </th>
              <th scope="col" className="ps-3 py-3 text-end font-medium">
                <span className="sr-only">{strings.columns.actions}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-border last:border-0">
                <th scope="row" className="py-3 pe-4 text-start font-normal">
                  <span className="block font-semibold break-words text-ink">{row.name}</span>
                  {details(row)}
                </th>
                <td className="px-3 py-3 text-end whitespace-nowrap text-ink tabular-nums">
                  {quantity(row, row.quantity)}
                </td>
                <td className="px-3 py-3 text-end whitespace-nowrap text-muted-foreground tabular-nums">
                  {quantity(row, row.reorderLevel)}
                </td>
                <td className="px-3 py-3 text-end whitespace-nowrap text-ink tabular-nums">
                  <span dir="ltr">{formatPrice(row.unitPrice)}</span>
                </td>
                <td className="px-3 py-3">
                  <StatusBadge status={row.status} label={statusWords[row.status]} />
                </td>
                <td className="ps-3 py-3">
                  <div className="flex justify-end gap-1">
                    {printable(row) ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-lg"
                        onClick={() => onPrintLabel(row, printable(row)!)}
                        aria-label={printLabel(row)}
                        title={printLabel(row)}
                        className="size-11"
                      >
                        <Printer className="size-5" aria-hidden />
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-lg"
                      onClick={() => onEdit(row)}
                      aria-label={editLabel(row)}
                      title={editLabel(row)}
                      className="size-11"
                    >
                      <Pencil className="size-5" aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-lg"
                      onClick={() => onDelete(row)}
                      aria-label={deleteLabel(row)}
                      title={deleteLabel(row)}
                      className="size-11 text-danger-solid hover:text-danger-solid"
                    >
                      <Trash2 className="size-5" aria-hidden />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
