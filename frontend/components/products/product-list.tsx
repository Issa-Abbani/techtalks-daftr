"use client";

import { Pencil, Trash2 } from "lucide-react";

import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { fill, formatPrice, formatQuantity } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import type { Product } from "@/lib/products";
import type { StockStatus } from "@/lib/stock-status";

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
};

/**
 * The products, shown two ways for two screen sizes:
 * - phones (below 768px): one card per product, with Edit and Delete buttons spelled out
 * - tablets and up: a table, one row per product, with icon buttons to save space
 * Only one is visible at a time (the other is display: none, so screen readers skip it too).
 */
export function ProductList({ lang, rows, strings, statusWords, categoryNames, onEdit, onDelete }: ProductListProps) {
  const quantity = (row: ProductRow, n: number) => formatQuantity(lang, n, strings.units[row.unit].amount);
  // Every action button names its product for screen readers: "Edit Butter croissant", not just "Edit".
  const editLabel = (row: ProductRow) => fill(strings.editLabel, { product: row.name });
  const deleteLabel = (row: ProductRow) => fill(strings.deleteLabel, { product: row.name });

  return (
    <>
      <ul className="flex flex-col gap-3 md:hidden" data-testid="product-cards">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-col gap-3 rounded-lg border border-border p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold break-words text-ink">{row.name}</p>
                <p className="text-sm break-words text-muted-foreground">{categoryNames[row.categoryId]}</p>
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

            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onEdit(row)}
                aria-label={editLabel(row)}
                className="h-11 rounded-[8px] text-base font-semibold focus-visible:outline-solid focus-visible:ring-0"
              >
                <Pencil className="size-5" aria-hidden />
                {strings.editButton}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => onDelete(row)}
                aria-label={deleteLabel(row)}
                className="h-11 rounded-[8px] text-base font-semibold text-danger-solid hover:text-danger-solid focus-visible:outline-solid focus-visible:ring-0"
              >
                <Trash2 className="size-5" aria-hidden />
                {strings.deleteButton}
              </Button>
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
                  <span className="block text-sm break-words text-muted-foreground">{categoryNames[row.categoryId]}</span>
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
