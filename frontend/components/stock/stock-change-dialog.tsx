"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";

import { mainButtonClass } from "@/components/app/button-styles";
import { Modal } from "@/components/app/modal";
import { ChoiceField } from "@/components/app/choice-field";
import { TextField } from "@/components/auth/text-field";
import { TextAreaField } from "@/components/settings/text-area-field";
import { Button } from "@/components/ui/button";
import { fill, formatQuantity } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import type { Product } from "@/lib/products";
import type { StockResult } from "@/lib/products-api";
import {
  STOCK_CHANGE_KINDS,
  STOCK_REASON_MAX,
  roundQuantity,
  validateStockChange,
  type NewStockChange,
  type StockChangeKind,
  type StockFormErrors,
} from "@/lib/stock";
import { cn } from "@/lib/utils";

type StockChangeDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lang: Locale;
  /** Every product, by name, with what's in stock now. */
  products: Product[];
  strings: Dictionary["stock"];
  units: Dictionary["products"]["units"];
  closeLabel: string;
  onSave: (change: NewStockChange) => Promise<StockResult>;
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * "Record a stock change": which product, what happened (a delivery, waste or a correction
 * after counting the shelf), how many, and why. Shows what the stock will become before saving.
 */
export function StockChangeDialog({ open, onOpenChange, strings, closeLabel, onCloseAutoFocus, ...formProps }: StockChangeDialogProps) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={strings.form.title}
      description={strings.form.line}
      closeLabel={closeLabel}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {/* The modal's content leaves the page when it closes, so each opening starts with an empty form. */}
      <StockForm strings={strings} onCancel={() => onOpenChange(false)} {...formProps} />
    </Modal>
  );
}

type StockFormProps = Pick<StockChangeDialogProps, "lang" | "products" | "strings" | "units" | "onSave"> & {
  onCancel: () => void;
};

function StockForm({ lang, products, strings, units, onSave, onCancel }: StockFormProps) {
  const text = strings.form;
  const [productId, setProductId] = useState("");
  const [kind, setKind] = useState<StockChangeKind>("restock");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<StockFormErrors>({});
  // A problem from saving that isn't about one field: the product was deleted, or the connection failed.
  const [saveError, setSaveError] = useState<string>();
  const saving = useRef(false);
  const productRef = useRef<HTMLButtonElement>(null);
  const quantityRef = useRef<HTMLInputElement>(null);

  const product = products.find((candidate) => candidate.id === productId);
  const amount = (n: number) => (product ? formatQuantity(lang, n, units[product.unit].amount) : String(n));
  const checked = validateStockChange({ productId, kind, quantity, reason }, products);
  // "Stock goes from 12 to 36 pcs", once the numbers make sense.
  const preview =
    product && "change" in checked
      ? fill(text.after, { from: amount(product.quantity), to: amount(roundQuantity(product.quantity + checked.change.quantityDelta)) })
      : "";

  function showErrors(next: StockFormErrors) {
    // Show the errors first, so a screen reader hears them when focus lands on the field.
    flushSync(() => setErrors(next));
    if (next.productId) productRef.current?.focus();
    else if (next.quantity) quantityRef.current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    setSaveError(undefined);
    if ("errors" in checked) return showErrors(checked.errors);

    saving.current = true;
    try {
      const result = await onSave(checked.change);
      if (!result.ok) {
        setProductId("");
        setSaveError(text.errors.productGone);
        productRef.current?.focus();
      }
    } catch {
      setSaveError(text.errors.failed);
    } finally {
      saving.current = false;
    }
  }

  const buttonClass = cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6");

  return (
    <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      <ChoiceField
        ref={productRef}
        label={text.productLabel}
        name="productId"
        value={productId}
        placeholder={text.productPlaceholder}
        options={products.map((candidate) => ({ value: candidate.id, label: candidate.name }))}
        onValueChange={(next) => {
          setProductId(next);
          setErrors((current) => ({ ...current, productId: undefined }));
          setSaveError(undefined);
        }}
        hint={product ? fill(text.inStock, { quantity: amount(product.quantity) }) : undefined}
        error={saveError === text.errors.productGone ? saveError : errors.productId && text.errors[errors.productId]}
      />
      <ChoiceField
        label={text.kindLabel}
        name="kind"
        value={kind}
        options={STOCK_CHANGE_KINDS.map((value) => ({ value, label: text.kinds[value] }))}
        onValueChange={(next) => {
          setKind(next as StockChangeKind);
          setErrors((current) => ({ ...current, quantity: undefined }));
        }}
      />
      <TextField
        ref={quantityRef}
        label={text.quantityLabels[kind]}
        name="quantity"
        value={quantity}
        inputMode="decimal"
        autoComplete="off"
        onChange={(event) => {
          setQuantity(event.target.value);
          setErrors((current) => ({ ...current, quantity: undefined }));
        }}
        error={errors.quantity && text.errors[errors.quantity]}
      />
      {/* Read out as it changes, after typing pauses. */}
      <p aria-live="polite" className="min-h-6 text-base font-medium text-ink">
        {preview}
      </p>
      <TextAreaField
        label={text.reasonLabel}
        optionalLabel={text.optional}
        name="reason"
        value={reason}
        rows={2}
        maxLength={STOCK_REASON_MAX}
        placeholder={text.reasonPlaceholder}
        onChange={(event) => setReason(event.target.value)}
        className="resize-none"
      />
      {saveError && saveError !== text.errors.productGone ? (
        <p role="alert" className="text-sm font-medium text-danger-solid">
          {saveError}
        </p>
      ) : null}
      {/* Cancel and the main button share a row, the main one at the end (right, or left in Arabic). */}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} className={buttonClass}>
          {text.cancel}
        </Button>
        <Button type="submit" className={buttonClass}>
          {text.save}
        </Button>
      </div>
    </form>
  );
}
