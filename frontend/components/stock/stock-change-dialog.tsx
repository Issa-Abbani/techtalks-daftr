"use client";

import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";

import { mainButtonClass } from "@/components/app/button-styles";
import { DraftNotice } from "@/components/app/draft-notice";
import { Modal } from "@/components/app/modal";
import { ChoiceField } from "@/components/app/choice-field";
import { TextField } from "@/components/auth/text-field";
import { TextAreaField } from "@/components/settings/text-area-field";
import { Button } from "@/components/ui/button";
import { fill, formatQuantity } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { keepSaved, readSaved } from "@/lib/on-device";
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
  type StockFormValues,
} from "@/lib/stock";
import { cn } from "@/lib/utils";

type StockChangeDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opens with this product and quantity filled in, as a delivery. */
  start?: { productId: string; quantity: string };
  lang: Locale;
  /** Every product, by name, with what's in stock now. */
  products: Product[];
  strings: Dictionary["stock"];
  units: Dictionary["products"]["units"];
  closeLabel: string;
  draftStrings: Dictionary["common"]["draft"];
  onSave: (change: NewStockChange) => Promise<StockResult>;
  /** How many came in with a product's last delivery, or null. */
  onLastDelivery: (productId: string) => Promise<number | null>;
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * "Record a stock change": which product, what happened (a delivery, waste or a correction
 * after counting the shelf), how many, and why. Shows what the stock will become before saving.
 * A delivery offers the last one's quantity in one tap. An unfinished change is kept on the
 * device until it's saved or cancelled (not when a link opened the form: that one can be opened again).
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

type StockFormProps = Pick<StockChangeDialogProps, "lang" | "products" | "strings" | "units" | "onSave" | "onLastDelivery" | "start" | "draftStrings"> & {
  onCancel: () => void;
};

function StockForm({ lang, products, strings, units, onSave, onLastDelivery, onCancel, start, draftStrings }: StockFormProps) {
  const text = strings.form;
  const [productId, setProductId] = useState(start && products.some((product) => product.id === start.productId) ? start.productId : "");
  const [kind, setKind] = useState<StockChangeKind>("restock");
  const [quantity, setQuantity] = useState(start?.quantity ?? "");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<StockFormErrors>({});
  // A problem from saving that isn't about one field: the product was deleted, or the connection failed.
  const [saveError, setSaveError] = useState<string>();
  const saving = useRef(false);
  const productRef = useRef<HTMLButtonElement>(null);
  const quantityRef = useRef<HTMLInputElement>(null);

  // An unfinished change from before, to offer. The form opens on the device, never on the server.
  const [draft, setDraft] = useState(() => (start ? null : readSaved<StockFormValues>("draft:stock")));
  const [last, setLast] = useState<{ productId: string; quantity: number } | null>(null);

  const findLastDelivery = useEffectEvent(onLastDelivery);
  useEffect(() => {
    if (!productId) return;
    let stale = false;
    findLastDelivery(productId).then((delivered) => {
      if (!stale) setLast(delivered === null ? null : { productId, quantity: delivered });
    });
    return () => {
      stale = true;
    };
  }, [productId]);

  /** Keeps what's in the form now on the device, with the change being made. */
  function keepDraft(patch: Partial<StockFormValues>) {
    setDraft(null); // a new change replaces the old one
    const values = { productId, kind, quantity, reason, ...patch };
    if (!start) keepSaved("draft:stock", values.productId || values.quantity || values.reason ? values : null);
  }

  function continueDraft(values: StockFormValues) {
    flushSync(() => {
      setDraft(null);
      setProductId(products.some((candidate) => candidate.id === values.productId) ? values.productId : "");
      setKind(values.kind);
      setQuantity(values.quantity);
      setReason(values.reason);
    });
    quantityRef.current?.focus();
  }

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
      } else if (!start) {
        keepSaved("draft:stock", null);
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
      {draft ? (
        <DraftNotice
          text={text.draft}
          strings={draftStrings}
          onContinue={() => continueDraft(draft)}
          onDiscard={() => {
            flushSync(() => setDraft(null));
            keepSaved("draft:stock", null);
            productRef.current?.focus();
          }}
        />
      ) : null}
      <ChoiceField
        ref={productRef}
        label={text.productLabel}
        name="productId"
        value={productId}
        placeholder={text.productPlaceholder}
        options={products.map((candidate) => ({ value: candidate.id, label: candidate.name }))}
        onValueChange={(next) => {
          setProductId(next);
          keepDraft({ productId: next });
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
          keepDraft({ kind: next as StockChangeKind });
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
          keepDraft({ quantity: event.target.value });
          setErrors((current) => ({ ...current, quantity: undefined }));
        }}
        error={errors.quantity && text.errors[errors.quantity]}
      />
      {product && kind === "restock" && last?.productId === productId && quantity !== String(last.quantity) ? (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setQuantity(String(last.quantity));
            keepDraft({ quantity: String(last.quantity) });
            setErrors((current) => ({ ...current, quantity: undefined }));
            quantityRef.current?.focus(); // this button is gone now
          }}
          className="h-11 self-start rounded-[8px] px-4 text-sm font-semibold text-primary"
        >
          {fill(text.sameAsLast, { quantity: amount(last.quantity) })}
        </Button>
      ) : null}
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
        onChange={(event) => {
          setReason(event.target.value);
          keepDraft({ reason: event.target.value });
        }}
        className="resize-none"
      />
      {saveError && saveError !== text.errors.productGone ? (
        <p role="alert" className="text-sm font-medium text-danger-solid">
          {saveError}
        </p>
      ) : null}
      {/* Cancel and the main button share a row, the main one at the end (right, or left in Arabic). */}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            if (!start && !draft) keepSaved("draft:stock", null);
            onCancel();
          }}
          className={buttonClass}
        >
          {text.cancel}
        </Button>
        <Button type="submit" className={buttonClass}>
          {text.save}
        </Button>
      </div>
    </form>
  );
}
