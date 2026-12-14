"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChartColumn, Printer, Trash2 } from "lucide-react";

import { SelectBox } from "@/components/app/select-box";
import { StatusBadge } from "@/components/app/status-badge";
import { SwipeCard } from "@/components/app/swipe-card";
import { PriceCell } from "@/components/products/price-cell";
import { Sparkline } from "@/components/products/sparkline";
import { StockStepper } from "@/components/products/stock-stepper";
import { Button } from "@/components/ui/button";
import { asEan13 } from "@/lib/barcode";
import { fill, formatDate, formatPrice, formatQuantity, plural } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { daysUntil, expiresSoon, type Product } from "@/lib/products";
import { productPath } from "@/lib/routes";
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
  /** Opens the product's edit form: clicking anywhere on its row or card. */
  onEdit: (product: Product) => void;
  onDelete: (product: Product) => void;
  /** Opens label printing. Only offered for products whose barcode can be printed (EAN-13 or UPC-A). */
  onPrintLabel: (product: Product, ean: string) => void;
  /** The ticked products, by id, to delete several together. */
  selected: ReadonlySet<string>;
  onToggle: (id: string, checked: boolean) => void;
  /** Today ("YYYY-MM-DD"), to say how soon a product expires. */
  today: string;
  /** "{n} days" in every plural form. */
  dayForms: Dictionary["dashboard"]["days"];
  /** Units sold each of the last 7 days, oldest first, by product id. Missing until the sales load. */
  weekSold: Record<string, number[]>;
  /** − and + beside the stock: one off, one more. */
  onStep: (product: ProductRow, delta: 1 | -1) => void;
  onPriceSave: (product: ProductRow, price: number) => Promise<void>;
};

/**
 * The products, shown two ways for two screen sizes:
 * - phones (below 768px): one card per product, with Sales and Delete buttons spelled out
 * - tablets and up: a table, one row per product, with icon buttons to save space
 * Clicking a row or card anywhere opens the product's edit form (its name is the button, stretched
 * over the whole row; the tick box and the other buttons sit above it). Each has a tick box at
 * its start, for working on several products together, the last week's sales as a tiny chart,
 * − and + to change its stock by one, and a warning in its last week before expiring. Cards
 * also swipe: one way to the product's page (its sales), the other to delete it. Prices in the table can be
 * changed on the spot.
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
  selected,
  onToggle,
  today,
  dayForms,
  weekSold,
  onStep,
  onPriceSave,
}: ProductListProps) {
  const router = useRouter();
  const quantity = (row: ProductRow, n: number | null) =>
    n === null ? "—" : formatQuantity(lang, n, strings.units[row.unit].amount);
  // Every action button names its product for screen readers: "Edit Butter croissant", not just "Edit".
  const editLabel = (row: ProductRow) => fill(strings.editLabel, { product: row.name });
  const deleteLabel = (row: ProductRow) => fill(strings.deleteLabel, { product: row.name });
  const printLabel = (row: ProductRow) => fill(strings.labels.buttonLabel, { product: row.name });
  const statsLabel = (row: ProductRow) => fill(strings.stats.buttonLabel, { product: row.name });
  // The tick box sits above the row's edit button (`relative z-10`), so ticking doesn't open the form.
  const selectBox = (row: ProductRow, className?: string) => (
    <SelectBox
      checked={selected.has(row.id)}
      onChange={(checked) => onToggle(row.id, checked)}
      label={fill(strings.selectLabel, { product: row.name })}
      className={cn("z-10", className)}
    />
  );
  /**
   * The product's name and details, as the button that edits it. Its ::after stretches over the
   * whole row or card (the nearest `relative` parent), so a click anywhere on it edits the product.
   * Screen readers hear "Edit Butter croissant" and then the details. `where` keeps ids unique
   * between the cards and the table.
   */
  const editButton = (row: ProductRow, where: "card" | "row", className?: string) => (
    <button
      type="button"
      onClick={() => onEdit(row)}
      aria-label={editLabel(row)}
      aria-describedby={`${where}-${row.id}-details`}
      className={cn(
        "group/name block min-h-11 rounded-[8px] text-start after:absolute after:inset-0 after:content-['']",
        className
      )}
    >
      <span data-product-name className="block font-semibold break-words text-ink group-hover/name:underline">
        {row.name}
      </span>
      <span id={`${where}-${row.id}-details`} className="block">
        {details(row)}
      </span>
    </button>
  );
  // Buttons that do something else sit above the edit button.
  const above = "relative z-10";
  const printable = (row: ProductRow) => (row.sku ? asEan13(row.sku) : null);
  const sparkline = (row: ProductRow) => {
    const units = weekSold[row.id];
    if (!units) return <span className="block h-4 w-12" />; // its room, so the list doesn't move when it arrives
    const sold = Math.round(units.reduce((sum, n) => sum + n, 0) * 1000) / 1000;
    return <Sparkline units={units} label={fill(strings.weekSold, { quantity: quantity(row, sold) })} />;
  };
  const stepper = (row: ProductRow) => (
    <StockStepper
      amount={quantity(row, row.quantity)}
      decreaseLabel={fill(strings.quick.decrease, { product: row.name })}
      increaseLabel={fill(strings.quick.increase, { product: row.name })}
      onStep={(delta) => onStep(row, delta)}
    />
  );

  /** "Expires 18 Dec 2026", "Expires in 3 days", "Expires today" or "Expired 2 Dec 2026". */
  const expiryText = (row: ProductRow, date: string) => {
    if (row.status === "expired") return fill(strings.expired, { date: formatDate(lang, date) });
    const days = daysUntil(today, date);
    if (days <= 0) return strings.expiresToday;
    if (expiresSoon(row, today)) return fill(strings.expiresIn, { days: plural(lang, days, dayForms) });
    return fill(strings.expires, { date: formatDate(lang, date) });
  };

  // Under the name: the category and barcode, then the expiry date if it has one.
  const details = (row: ProductRow) => (
    <>
      <span className="block text-sm break-words text-muted-foreground">
        {(row.categoryId && categoryNames[row.categoryId]) || strings.noCategory}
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
            row.status === "expired"
              ? "font-medium text-danger-solid"
              : expiresSoon(row, today)
                ? "font-medium text-warning"
                : "text-muted-foreground"
          )}
        >
          {expiryText(row, row.expiresOn)}
        </span>
      ) : null}
    </>
  );

  return (
    <>
      <ul data-stagger className="flex flex-col gap-3 md:hidden" data-testid="product-cards">
        {rows.map((row) => (
          <li key={row.id}>
            <SwipeCard
              className="rounded-lg"
              toEnd={{
                label: strings.stats.button,
                icon: <ChartColumn className="size-5" aria-hidden />,
                className: "bg-primary text-primary-foreground",
                onAction: () => router.push(productPath(lang, row.id)),
              }}
              toStart={{
                label: strings.deleteButton,
                icon: <Trash2 className="size-5" aria-hidden />,
                className: "bg-danger-solid text-on-danger",
                onAction: () => onDelete(row),
              }}
            >
              <div
                className={cn(
                  "relative flex flex-col gap-3 rounded-lg border p-4 transition-colors",
                  selected.has(row.id) ? "border-primary bg-primary-soft/40" : "border-border hover:bg-primary-soft/30"
                )}
              >
                {/* On the narrowest phones the status badge wraps under the name instead of squeezing it. */}
                <div className="flex flex-wrap items-start gap-1">
                  {/* -ms-3 -mt-2.5 line the tick box up with the name while keeping its 44px tap area. */}
                  {selectBox(row, "-ms-3 -mt-2.5")}
                  {editButton(row, "card", "min-w-32 flex-1")}
                  <StatusBadge status={row.status} label={statusWords[row.status]} />
                </div>

                <dl className="grid grid-cols-3 gap-2 text-sm">
                  <div>
                    <dt className="text-muted-foreground">{strings.columns.week}</dt>
                    <dd className="pt-1">{sparkline(row)}</dd>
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

                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">{strings.columns.inStock}</span>
                  {stepper(row)}
                </div>

                {/* Sales and Delete share the row; a printer button for labels sits at the end when the
                    product has a printable barcode. Each button is at least as wide as its words, so on
                    the narrowest phones (or with longer words, like French) the printer wraps below. */}
                <div className={cn(above, "flex flex-wrap gap-2")}>
                  <Button
                    asChild
                    variant="outline"
                    className="h-11 min-w-fit flex-1 rounded-[8px] text-base font-semibold focus-visible:outline-solid focus-visible:ring-0"
                  >
                    <Link href={productPath(lang, row.id)} aria-label={statsLabel(row)}>
                      <ChartColumn className="size-5" aria-hidden />
                      {strings.stats.button}
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onDelete(row)}
                    aria-label={deleteLabel(row)}
                    className="h-11 min-w-fit flex-1 rounded-[8px] text-base font-semibold text-danger-solid hover:text-danger-solid focus-visible:outline-solid focus-visible:ring-0"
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
              </div>
            </SwipeCard>
          </li>
        ))}
      </ul>

      {/* `relative` keeps anything positioned inside the scroll area from widening the page. */}
      <div className="relative hidden overflow-x-auto md:block" data-testid="product-table">
        <table className="w-full text-base">
          <thead>
            <tr className="border-b border-border text-sm text-muted-foreground">
              {/* The tick boxes' column; "Select all" is in the bar above the list. */}
              <th scope="col" className="w-11 py-3 pe-1">
                <span className="sr-only">{strings.selectAll}</span>
              </th>
              <th scope="col" className="py-3 pe-4 text-start font-medium">
                {strings.columns.product}
              </th>
              <th scope="col" className="hidden px-3 py-3 text-start font-medium xl:table-cell">
                {strings.columns.week}
              </th>
              <th scope="col" className="px-3 py-3 text-center font-medium">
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
          <tbody data-stagger>
            {rows.map((row) => (
              <tr
                key={row.id}
                className={cn(
                  "relative border-b border-border transition-colors last:border-0",
                  selected.has(row.id) ? "bg-primary-soft/40" : "hover:bg-primary-soft/30"
                )}
              >
                <td className="py-3 pe-1">{selectBox(row)}</td>
                <th scope="row" className="py-3 pe-4 text-start font-normal">
                  {editButton(row, "row", "w-full")}
                </th>
                <td className="hidden px-3 py-3 xl:table-cell">{sparkline(row)}</td>
                <td className="px-3 py-3 text-center whitespace-nowrap">{stepper(row)}</td>
                <td className="px-3 py-3 text-end whitespace-nowrap text-muted-foreground tabular-nums">
                  {quantity(row, row.reorderLevel)}
                </td>
                <td className="px-1 py-3 text-end whitespace-nowrap text-ink">
                  <PriceCell
                    price={row.unitPrice}
                    editLabel={fill(strings.inline.editPrice, { product: row.name })}
                    inputLabel={fill(strings.inline.label, { product: row.name })}
                    onSave={(price) => onPriceSave(row, price)}
                  />
                </td>
                <td className="px-3 py-3">
                  <StatusBadge status={row.status} label={statusWords[row.status]} />
                </td>
                <td className="ps-3 py-3">
                  <div className={cn(above, "flex justify-end gap-1")}>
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
                    <Button asChild variant="ghost" size="icon-lg" className="size-11">
                      <Link href={productPath(lang, row.id)} aria-label={statsLabel(row)} title={statsLabel(row)}>
                        <ChartColumn className="size-5" aria-hidden />
                      </Link>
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
