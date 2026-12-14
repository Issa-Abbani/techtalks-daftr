"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";

import { mainButtonClass } from "@/components/app/button-styles";
import { ChoiceField } from "@/components/app/choice-field";
import { Modal } from "@/components/app/modal";
import { TextField } from "@/components/auth/text-field";
import { Button } from "@/components/ui/button";
import { fill, formatPrice } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import { repriced, type Category, type Product } from "@/lib/products";
import { cn } from "@/lib/utils";

/*
 * Changing several picked products at once, from the bar above the list: moving them to another
 * category, or raising or lowering their prices by a percentage.
 */

type BulkDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The picked products. */
  products: Product[];
  /** "3 products". */
  productsText: string;
  strings: Dictionary["products"];
  onCloseAutoFocus?: (event: Event) => void;
};

const buttonClass = cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6");

function Buttons({ cancel, save, onCancel }: { cancel: string; save: string; onCancel: () => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
      <Button type="button" variant="outline" onClick={onCancel} className={buttonClass}>
        {cancel}
      </Button>
      <Button type="submit" className={buttonClass}>
        {save}
      </Button>
    </div>
  );
}

/** "Move 3 products to another category". */
export function BulkCategoryDialog({
  categories,
  onMove,
  productsText,
  strings,
  ...modal
}: BulkDialogProps & { categories: Category[]; onMove: (category: Category) => Promise<void> }) {
  const text = strings.bulk;
  return (
    <Modal {...modal} title={fill(text.categoryTitle, { products: productsText })} closeLabel={strings.close}>
      <CategoryForm categories={categories} strings={strings} onMove={onMove} onCancel={() => modal.onOpenChange(false)} />
    </Modal>
  );
}

function CategoryForm({
  categories,
  strings,
  onMove,
  onCancel,
}: {
  categories: Category[];
  strings: Dictionary["products"];
  onMove: (category: Category) => Promise<void>;
  onCancel: () => void;
}) {
  const text = strings.bulk;
  const [categoryId, setCategoryId] = useState("");
  const [missing, setMissing] = useState(false);
  const field = useRef<HTMLButtonElement>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const category = categories.find((candidate) => candidate.id === categoryId);
    if (category) return void onMove(category);
    flushSync(() => setMissing(true));
    field.current?.focus();
  }

  return (
    <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      <ChoiceField
        ref={field}
        label={text.categoryLabel}
        name="categoryId"
        value={categoryId}
        placeholder={text.categoryPlaceholder}
        options={categories.map((category) => ({ value: category.id, label: category.name }))}
        onValueChange={(next) => {
          setCategoryId(next);
          setMissing(false);
        }}
        error={missing ? text.categoryRequired : undefined}
      />
      <Buttons cancel={text.cancel} save={text.categorySave} onCancel={onCancel} />
    </form>
  );
}

/** "Change the price of 3 products" by a percentage, with the first products' new prices. */
export function BulkPriceDialog({
  products,
  onReprice,
  productsText,
  strings,
  ...modal
}: BulkDialogProps & { onReprice: (percent: number) => Promise<void> }) {
  const text = strings.bulk;
  return (
    <Modal {...modal} title={fill(text.priceTitle, { products: productsText })} description={text.priceLine} closeLabel={strings.close}>
      <PriceForm products={products} strings={strings} onReprice={onReprice} onCancel={() => modal.onOpenChange(false)} />
    </Modal>
  );
}

/** Reads "10", "-10" or "+5" (also with Arabic digits or a %): a whole percentage, or null. */
function readPercent(raw: string): number | null {
  const text = raw
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) & 0xf))
    .replace(/[%٪\s]/g, "")
    .replace("−", "-");
  if (!/^[+-]?\d{1,3}$/.test(text)) return null;
  const percent = Number(text);
  return percent !== 0 && percent >= -90 && percent <= 500 ? percent : null;
}

function PriceForm({
  products,
  strings,
  onReprice,
  onCancel,
}: {
  products: Product[];
  strings: Dictionary["products"];
  onReprice: (percent: number) => Promise<void>;
  onCancel: () => void;
}) {
  const text = strings.bulk;
  const [raw, setRaw] = useState("");
  const [invalid, setInvalid] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const percent = readPercent(raw);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (percent !== null) return void onReprice(percent);
    flushSync(() => setInvalid(true));
    field.current?.focus();
  }

  return (
    <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      <TextField
        ref={field}
        label={text.percentLabel}
        name="percent"
        value={raw}
        inputMode="text"
        autoComplete="off"
        dir="ltr"
        className="rtl:text-end"
        onChange={(event) => {
          setRaw(event.target.value);
          setInvalid(false);
        }}
        error={invalid ? text.percentInvalid : undefined}
      />
      {percent !== null ? (
        <ul aria-live="polite" className="flex flex-col gap-1 text-sm text-ink">
          {products.slice(0, 3).map((product) => (
            <li key={product.id}>
              {fill(text.preview, {
                product: product.name,
                from: formatPrice(product.unitPrice),
                to: formatPrice(repriced(product.unitPrice, percent)),
              })}
            </li>
          ))}
          {products.length > 3 ? <li className="text-muted-foreground">{fill(text.more, { count: products.length - 3 })}</li> : null}
        </ul>
      ) : null}
      <Buttons cancel={text.cancel} save={text.priceSave} onCancel={onCancel} />
    </form>
  );
}
