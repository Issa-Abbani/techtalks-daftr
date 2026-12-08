"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Plus, X } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Modal } from "@/components/app/modal";
import { SelectField } from "@/components/app/select-field";
import { TextField } from "@/components/auth/text-field";
import { Button } from "@/components/ui/button";
import { fill, formatPrice, formatQuantity } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { parseAmount, sortByName, type Product } from "@/lib/products";
import {
  SALE_LINE_FIELDS,
  saleTotal,
  validateSaleLines,
  type NewSaleItem,
  type SaleLineErrors,
  type SaleLineField,
  type SaleLineValues,
} from "@/lib/sales";
import { cn } from "@/lib/utils";

type RecordSaleDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lang: Locale;
  /** The products you can sell, with what's in stock now. */
  products: Product[];
  strings: Dictionary["sales"];
  units: Dictionary["products"]["units"];
  /** Records the checked items. */
  onSave: (items: NewSaleItem[]) => Promise<void>;
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * The "Record sale" modal: one line per product sold, each with how many and the price per unit.
 * Picking a product fills in its price (from the product) and a quantity of 1; both can be changed,
 * for a discount for example. "Add another product" adds a line; the total updates as you type.
 */
export function RecordSaleDialog({ open, onOpenChange, lang, products, strings, units, onSave, onCloseAutoFocus }: RecordSaleDialogProps) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={strings.form.title}
      description={strings.form.line}
      closeLabel={strings.close}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {/* Only in the page while the modal is open, so every sale starts with one empty line. */}
      <RecordSaleForm
        lang={lang}
        products={products}
        strings={strings}
        units={units}
        onSave={onSave}
        onCancel={() => onOpenChange(false)}
      />
    </Modal>
  );
}

type Line = SaleLineValues & { key: number };

const emptyLine = (key: number): Line => ({ key, productId: "", quantity: "", unitPrice: "" });

// Phones get 44px fields (still Ledger's tap-min) so more lines fit; 52px from 640px. Same as the product form.
const fieldHeight = "h-11 sm:h-13";

function RecordSaleForm({
  lang,
  products,
  strings,
  units,
  onSave,
  onCancel,
}: Omit<RecordSaleDialogProps, "open" | "onOpenChange" | "onCloseAutoFocus"> & { onCancel: () => void }) {
  const form = strings.form;
  const [lines, setLines] = useState<Line[]>(() => [emptyLine(0)]);
  const [errors, setErrors] = useState<Record<number, SaleLineErrors>>({});
  const nextKey = useRef(1);
  const formRef = useRef<HTMLFormElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  // Where focus goes after a line is added (its product list) or removed (the Add button).
  const focusNext = useRef<number | "add" | null>(null);
  // Ignores a second tap on Record sale while the first is still saving.
  const saving = useRef(false);

  const sortedProducts = useMemo(() => sortByName(products, lang), [products, lang]);
  const productById = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);

  useEffect(() => {
    if (focusNext.current === "add") addButtonRef.current?.focus();
    else if (focusNext.current !== null)
      formRef.current?.querySelector<HTMLElement>(`[data-line="${focusNext.current}"] [name="productId"]`)?.focus();
    focusNext.current = null;
  }, [lines]);

  function message(key: number, field: SaleLineField) {
    const code = errors[key]?.[field];
    return code ? form.errors[code] : undefined;
  }

  function change(key: number, patch: Partial<SaleLineValues>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
    // The error goes away as soon as the owner changes that field.
    setErrors((current) => {
      const lineErrors = { ...current[key] };
      for (const field of Object.keys(patch) as SaleLineField[]) delete lineErrors[field];
      return { ...current, [key]: lineErrors };
    });
  }

  function chooseProduct(line: Line, productId: string) {
    const product = productById.get(productId);
    change(line.key, {
      productId,
      // Written the way prices are: "2.50", not "2.5".
      unitPrice: product ? (Number.isInteger(product.unitPrice) ? String(product.unitPrice) : product.unitPrice.toFixed(2)) : "",
      quantity: line.quantity || "1",
    });
  }

  function addLine() {
    const key = nextKey.current++;
    focusNext.current = key;
    setLines((current) => [...current, emptyLine(key)]);
  }

  function removeLine(key: number) {
    focusNext.current = "add";
    setLines((current) => current.filter((line) => line.key !== key));
  }

  // The running total: only lines with a product and numbers that make sense count.
  const total = saleTotal(
    lines
      .filter((line) => productById.has(line.productId))
      .map((line) => ({ quantity: parseAmount(line.quantity) ?? 0, unitPrice: parseAmount(line.unitPrice) ?? 0 }))
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;

    const result = validateSaleLines(lines, products);
    if (result.errors) {
      const byKey = Object.fromEntries(lines.map((line, i) => [line.key, result.errors[i]]));
      // Show the errors first, so a screen reader hears the message when focus lands on the field.
      flushSync(() => setErrors(byKey));
      for (const line of lines) {
        const field = SALE_LINE_FIELDS.find((name) => byKey[line.key]?.[name]);
        if (field) {
          formRef.current?.querySelector<HTMLElement>(`[data-line="${line.key}"] [name="${field}"]`)?.focus();
          break;
        }
      }
      return;
    }

    saving.current = true;
    try {
      await onSave(result.items);
    } finally {
      saving.current = false;
    }
  }

  const amountProps = {
    // Opens the number keyboard on phones; "decimal" allows a decimal point for kg and litres.
    inputMode: "decimal" as const,
    autoComplete: "off",
    // Numbers read left to right even on the Arabic page; text-end keeps them under their label.
    dir: "ltr",
    className: cn(fieldHeight, "tabular-nums rtl:text-end"),
  };

  return (
    <form ref={formRef} method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-3 sm:gap-4">
      {lines.map((line, index) => {
        const product = productById.get(line.productId);
        return (
          <fieldset key={line.key} data-line={line.key} className="flex flex-col gap-3 rounded-lg border border-border p-3 sm:p-4">
            <legend className="sr-only">{fill(form.lineLabel, { n: index + 1 })}</legend>
            <SelectField
              label={form.productLabel}
              name="productId"
              value={line.productId}
              placeholder={form.productPlaceholder}
              options={sortedProducts.map((option) => ({ value: option.id, label: option.name }))}
              onChange={(event) => chooseProduct(line, event.target.value)}
              className={fieldHeight}
              error={message(line.key, "productId")}
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                {...amountProps}
                label={form.quantityLabel}
                name="quantity"
                value={line.quantity}
                onChange={(event) => change(line.key, { quantity: event.target.value })}
                hint={
                  product
                    ? fill(form.inStock, { quantity: formatQuantity(lang, product.quantity, units[product.unit].amount) })
                    : undefined
                }
                error={message(line.key, "quantity")}
              />
              <TextField
                {...amountProps}
                label={form.priceLabel}
                name="unitPrice"
                value={line.unitPrice}
                onChange={(event) => change(line.key, { unitPrice: event.target.value })}
                error={message(line.key, "unitPrice")}
              />
            </div>
            {lines.length > 1 ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => removeLine(line.key)}
                aria-label={fill(form.removeLabel, { n: index + 1 })}
                className="h-11 self-start rounded-[8px] px-3 text-base font-semibold text-danger-solid hover:text-danger-solid focus-visible:outline-solid focus-visible:ring-0"
              >
                <X className="size-5" aria-hidden />
                {form.remove}
              </Button>
            ) : null}
          </fieldset>
        );
      })}

      <Button
        ref={addButtonRef}
        type="button"
        variant="outline"
        onClick={addLine}
        className="h-11 self-start rounded-[8px] px-4 text-base font-semibold focus-visible:outline-solid focus-visible:ring-0"
      >
        <Plus className="size-5" aria-hidden />
        {form.addLine}
      </Button>

      {/* The total, read out politely as it changes. */}
      <p aria-live="polite" className="flex items-baseline justify-between gap-3 border-t border-border pt-3 text-ink">
        <span className="font-medium">{form.totalLabel}</span>
        <span dir="ltr" className="text-xl font-semibold tabular-nums">
          {formatPrice(total)}
        </span>
      </p>

      {/* Cancel and the main button share a row, the main one at the end (right, or left in Arabic). */}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} className={cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6")}>
          {form.cancel}
        </Button>
        <Button type="submit" className={cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6")}>
          {form.submit}
        </Button>
      </div>
    </form>
  );
}
