"use client";

import { useId } from "react";
import { CircleAlert, Minus, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { fill, formatPrice, formatQuantity } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { parseAmount, type Product } from "@/lib/products";
import { saleTotal, type SaleLineErrors, type SaleLineValues } from "@/lib/sales";
import { cn } from "@/lib/utils";

type Strings = Dictionary["sales"]["checkout"];

type SaleLineListProps = {
  lang: Locale;
  lines: SaleLineValues[];
  /** The products in the sale, by id: their names, units and stock. */
  products: Map<string, Product>;
  errors: Record<string, SaleLineErrors>;
  strings: Strings;
  units: Dictionary["products"]["units"];
  onChange: (productId: string, patch: Partial<SaleLineValues>) => void;
  onStep: (productId: string, step: 1 | -1) => void;
  onRemove: (productId: string) => void;
};

// The columns of a row once the list is wide enough for one line per product:
// name and stock, quantity (− box +), price, amount, remove.
const wideColumns = "@lg:grid-cols-[minmax(0,1fr)_9rem_7rem_5.5rem_2.75rem]";

/**
 * The products in the sale being rung up, like the lines of a receipt: one short row each.
 * Narrow (a phone, or beside the total on a laptop): the name on top, then "− 2 + × 1.50  $3.00"
 * (on a fold phone, "× 1.50  $3.00" goes on a line of its own).
 * Wide: one line per product under column headings. It's a container query (@container), so it
 * follows the list's own width rather than the screen's.
 */
export function SaleLineList({ lang, lines, products, errors, strings, units, onChange, onStep, onRemove }: SaleLineListProps) {
  return (
    <div className="@container">
      {/* The inputs carry these names themselves (with the product's name), so this row is only for sighted people. */}
      <div
        aria-hidden
        className={cn("hidden gap-x-2 border-b border-border pb-2 text-sm font-medium text-muted-foreground @lg:grid", wideColumns)}
      >
        <span>{strings.columns.product}</span>
        <span className="text-center">{strings.columns.quantity}</span>
        <span>{strings.columns.price}</span>
        <span className="text-end">{strings.columns.amount}</span>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {lines.map((line) => {
          const product = products.get(line.productId);
          return product ? (
            <SaleLineRow
              key={line.productId}
              lang={lang}
              line={line}
              product={product}
              errors={errors[line.productId] ?? {}}
              strings={strings}
              units={units}
              onChange={(patch) => onChange(line.productId, patch)}
              onStep={(step) => onStep(line.productId, step)}
              onRemove={() => onRemove(line.productId)}
            />
          ) : null;
        })}
      </ul>
    </div>
  );
}

type SaleLineRowProps = {
  lang: Locale;
  line: SaleLineValues;
  product: Product;
  errors: SaleLineErrors;
  strings: Strings;
  units: Dictionary["products"]["units"];
  onChange: (patch: Partial<SaleLineValues>) => void;
  onStep: (step: 1 | -1) => void;
  onRemove: () => void;
};

// Ledger's input look (as in TextField), at 44px so rows stay short; 16px text so iPhones don't zoom.
const inputClass =
  "h-11 w-full min-w-0 rounded-[8px] border border-border-strong bg-surface px-2 text-base text-ink tabular-nums hover:border-ink focus-visible:border-primary aria-invalid:border-2 aria-invalid:border-danger-solid";
const squareButtonClass = "size-11 rounded-[8px] p-0 focus-visible:outline-solid focus-visible:ring-0";

function SaleLineRow({ lang, line, product, errors, strings, units, onChange, onStep, onRemove }: SaleLineRowProps) {
  const id = useId();
  const name = product.name;
  const quantity = parseAmount(line.quantity);
  const price = parseAmount(line.unitPrice);
  const amount = quantity !== null && price !== null ? saleTotal([{ quantity, unitPrice: price }]) : null;
  // − stays focusable at 1 (aria-disabled rather than disabled), so keyboard focus isn't lost.
  const atLeast = quantity === null || quantity <= 1;
  const errorIds = { quantity: `${id}-quantity-error`, unitPrice: `${id}-price-error` };

  return (
    <li
      data-line={line.productId}
      className={cn("grid grid-cols-[minmax(0,1fr)_2.75rem] items-center gap-x-2 gap-y-2 py-3", wideColumns)}
    >
      <div className="col-start-1 row-start-1 flex min-w-0 flex-col">
        <span className="font-medium break-words text-ink">{name}</span>
        <span className="text-sm text-muted-foreground">
          {fill(strings.inStock, { quantity: formatQuantity(lang, product.quantity, units[product.unit].amount) })}
        </span>
      </div>

      {/* Narrow: its own line under the name (two lines on a fold phone, under 18rem). Wide: "contents"
          lets its three parts sit in the row's own columns. */}
      <div className="col-span-2 row-start-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 @2xs:grid-cols-[9rem_minmax(0,1fr)_auto] @lg:contents">
        <div className="col-span-2 flex max-w-36 items-center gap-1 @2xs:col-span-1 @lg:col-start-2 @lg:row-start-1">
          <Button
            type="button"
            variant="outline"
            aria-label={fill(strings.decrease, { product: name })}
            aria-disabled={atLeast}
            onClick={() => !atLeast && onStep(-1)}
            className={cn(squareButtonClass, "aria-disabled:opacity-50 aria-disabled:hover:bg-surface")}
          >
            <Minus className="size-5" aria-hidden />
          </Button>
          <input
            name="quantity"
            value={line.quantity}
            onChange={(event) => onChange({ quantity: event.target.value })}
            aria-label={fill(strings.quantityLabel, { product: name })}
            aria-invalid={errors.quantity ? true : undefined}
            aria-describedby={errors.quantity ? errorIds.quantity : undefined}
            // The number keyboard on phones; "decimal" allows 1.5 kg.
            inputMode="decimal"
            autoComplete="off"
            dir="ltr"
            className={cn(inputClass, "text-center")}
          />
          <Button
            type="button"
            variant="outline"
            aria-label={fill(strings.increase, { product: name })}
            onClick={() => onStep(1)}
            className={squareButtonClass}
          >
            <Plus className="size-5" aria-hidden />
          </Button>
        </div>

        <div className="flex items-center gap-2 @lg:col-start-3 @lg:row-start-1">
          {/* "2 × 1.50", like a receipt. Wide rows have a column heading instead. */}
          <span aria-hidden className="text-muted-foreground @lg:hidden">
            ×
          </span>
          <input
            name="unitPrice"
            value={line.unitPrice}
            onChange={(event) => onChange({ unitPrice: event.target.value })}
            aria-label={fill(strings.priceLabel, { product: name })}
            aria-invalid={errors.unitPrice ? true : undefined}
            aria-describedby={errors.unitPrice ? errorIds.unitPrice : undefined}
            inputMode="decimal"
            autoComplete="off"
            dir="ltr"
            className={cn(inputClass, "rtl:text-end")}
            disabled={true}
          />
        </div>

        <span dir="ltr" className="min-w-16 text-end font-semibold tabular-nums text-ink @lg:col-start-4 @lg:row-start-1 rtl:text-start">
          {amount === null ? "" : formatPrice(amount)}
        </span>
      </div>

      <Button
        type="button"
        variant="ghost"
        aria-label={fill(strings.remove, { product: name })}
        title={fill(strings.remove, { product: name })}
        onClick={onRemove}
        className={cn(squareButtonClass, "col-start-2 row-start-1 justify-self-end text-muted-foreground hover:text-ink @lg:col-start-5")}
      >
        <X className="size-5" aria-hidden />
      </Button>

      {errors.quantity || errors.unitPrice ? (
        <div className="col-span-full flex flex-col gap-1">
          {(["quantity", "unitPrice"] as const).map((field) => {
            const code = errors[field];
            return code ? (
              <p key={field} id={errorIds[field]} className="flex items-start gap-2 text-sm font-medium text-danger-solid">
                <CircleAlert className="mt-px size-[18px] shrink-0" aria-hidden />
                {strings.errors[code]}
              </p>
            ) : null;
          })}
        </div>
      ) : null}
    </li>
  );
}
