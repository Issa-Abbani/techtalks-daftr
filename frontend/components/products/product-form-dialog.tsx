"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { ScanBarcode, WandSparkles } from "lucide-react";

import { TextField } from "@/components/auth/text-field";
import { DraftNotice } from "@/components/app/draft-notice";
import { BarcodeScanner, useCanScan } from "@/components/app/barcode-scanner";
import { mainButtonClass } from "@/components/app/button-styles";
import { Modal } from "@/components/app/modal";
import { ChoiceField } from "@/components/app/choice-field";
import { Button } from "@/components/ui/button";
import { fill, formatPrice } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import { keepSaved, readSaved } from "@/lib/on-device";
import {
  FORM_FIELD_ORDER,
  PRODUCT_NAME_MAX,
  SKU_MAX,
  UNIT_IDS,
  formValuesFor,
  parseAmount,
  validateProductForm,
  type Category,
  type Product,
  type ProductDetails,
  type ProductFormErrors,
  type ProductFormField,
  type ProductFormValues,
} from "@/lib/products";
import { cn } from "@/lib/utils";

type ProductFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The product being edited, or undefined to add a new one. */
  product?: Product;
  /** The shop's categories: the category list to pick from. */
  categories: Category[];
  strings: Dictionary["products"];
  draftStrings: Dictionary["common"]["draft"];
  /**
   * Saves the checked details. Resolves to "nameTaken" or "skuTaken" if another product already
   * has the name or code, or "categoryGone" if the picked category was deleted meanwhile.
   */
  onSave: (details: ProductDetails) => Promise<"nameTaken" | "skuTaken" | "categoryGone" | void>;
  /** Hands out one of the shop's own barcodes, for a product that has none. */
  onNewBarcode: () => Promise<string>;
  /** False hides the cost field: only the owner sees and sets what products cost. */
  showCost: boolean;
  /** Shown when a save fails for another reason, like a lost connection. */
  saveFailedText: string;
  /** A price for this cost at the shop's usual margin, or null without enough to go by. */
  onSuggestPrice: (categoryId: string, unitCost: number) => Promise<number | null>;
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * The "Add product" and "Edit product" modal. One form for both: editing just starts
 * with the product's details filled in. A new product starts with the category and unit of the
 * last one added. What's typed is kept on the device until it's saved or cancelled, so closing
 * the window by accident (or a reload) loses nothing: the next time, it offers to continue.
 */
export function ProductFormDialog({
  open,
  onOpenChange,
  product,
  categories,
  strings,
  onCloseAutoFocus,
  ...formProps
}: ProductFormDialogProps) {
  const isEditing = product !== undefined;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={isEditing ? strings.form.editTitle : strings.form.addTitle}
      description={isEditing ? strings.form.editLine : strings.form.addLine}
      closeLabel={strings.close}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {/* A new key for each product (or a new product) starts the form fresh, errors and all. */}
      <ProductFormStart
        key={product?.id ?? "new"}
        product={product}
        categories={categories}
        strings={strings}
        onCancel={() => onOpenChange(false)}
        {...formProps}
      />
    </Modal>
  );
}

type ProductFormProps = Pick<
  ProductFormDialogProps,
  "product" | "categories" | "strings" | "onSave" | "onNewBarcode" | "onSuggestPrice" | "showCost" | "saveFailedText"
> & {
  /** What the fields start with. */
  start: ProductFormValues;
  /** Runs on every change, with what's in the fields now. */
  onEdit: (values: ProductFormValues) => void;
  onCancel: () => void;
};

const formValues = (form: HTMLFormElement) => {
  const data = new FormData(form);
  return Object.fromEntries(FORM_FIELD_ORDER.map((field) => [field, String(data.get(field) ?? "")])) as ProductFormValues;
};

/** Decides what the form starts with: the product's details, the last choices, or an unfinished one. */
function ProductFormStart({
  draftStrings,
  ...props
}: Omit<ProductFormProps, "start" | "onEdit"> & Pick<ProductFormDialogProps, "draftStrings">) {
  const { product, categories, strings, onSave, onCancel } = props;
  // The window opens on the device (never on the server), so what's kept there can be read right away.
  const [draft, setDraft] = useState(() => (product ? null : readSaved<ProductFormValues>("draft:product")));
  const [continued, setContinued] = useState<ProductFormValues>();
  const formBox = useRef<HTMLDivElement>(null);
  const [fresh] = useState(() => {
    const last = product ? null : readSaved<Pick<ProductFormValues, "category" | "unit">>("last:product");
    const values = formValuesFor(product, categories);
    if (last && categories.some((category) => category.id === last.category)) values.category = last.category;
    if (last) values.unit = last.unit;
    return values;
  });

  function leaveDraft(next?: ProductFormValues) {
    flushSync(() => {
      setDraft(null);
      setContinued(next);
    });
    if (!next) keepSaved("draft:product", null);
    formBox.current?.querySelector("input")?.focus();
  }

  return (
    <>
      {draft ? (
        <DraftNotice
          text={draft.name.trim() ? fill(strings.form.draft, { product: draft.name.trim() }) : strings.form.draftNoName}
          strings={draftStrings}
          onContinue={() => leaveDraft(draft)}
          onDiscard={() => leaveDraft()}
        />
      ) : null}
      <div ref={formBox}>
        <ProductForm
          {...props}
          key={continued ? "continued" : "fresh"}
          start={continued ?? fresh}
          onEdit={(values) => {
            if (product) return;
            // Typing a new one answers the question: the old draft is replaced.
            setDraft(null);
            const started = FORM_FIELD_ORDER.some((field) => field !== "category" && field !== "unit" && values[field].trim());
            keepSaved("draft:product", started ? values : null);
          }}
          onSave={async (details) => {
            const refused = await onSave(details);
            if (!refused && !product) {
              keepSaved("draft:product", null);
              keepSaved("last:product", { category: details.categoryId, unit: details.unit });
            }
            return refused;
          }}
          onCancel={() => {
            if (!product && !draft) keepSaved("draft:product", null);
            onCancel();
          }}
        />
      </div>
    </>
  );
}

// Phones get 44px fields (still Ledger's tap-min) so the whole form fits; 52px from 640px.
const fieldHeight = "h-11 sm:h-13";

function ProductForm({
  product,
  categories,
  strings,
  start,
  onEdit,
  onSave,
  onNewBarcode,
  onSuggestPrice,
  showCost,
  saveFailedText,
  onCancel,
}: ProductFormProps) {
  const form = strings.form;
  const [errors, setErrors] = useState<ProductFormErrors>({});
  // A save that failed for a reason the form can't point to (offline, the server down).
  const [failed, setFailed] = useState(false);
  // The name as it was when the form was last checked, for "You already have a product called {product}."
  const [checkedName, setCheckedName] = useState("");
  // Ignores a second tap on Save while the first save is still running.
  const saving = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const skuInput = useRef<HTMLInputElement>(null);
  const priceInput = useRef<HTMLInputElement>(null);
  // A price to offer once the cost is typed, until it's used or another price is.
  const [suggestion, setSuggestion] = useState<number | null>(null);
  const canScan = useCanScan();
  const [scanning, setScanning] = useState(false);

  // An error is a code like "wholeNumber"; this turns it into a sentence in the page's language.
  function message(field: ProductFormField) {
    const code = errors[field];
    return code ? fill(form.errors[code], { product: checkedName }) : undefined;
  }

  function clearError(field: ProductFormField) {
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  }

  function showErrors(formElement: HTMLFormElement, found: ProductFormErrors, name: string) {
    // Show the errors first, so a screen reader hears the message when focus lands on the field.
    flushSync(() => {
      setErrors(found);
      setCheckedName(name);
    });
    const firstWrong = FORM_FIELD_ORDER.find((field) => found[field]);
    // Dropdowns (ChoiceField) are found by data-field-name: their [name] is a hidden copy for the form.
    formElement
      .querySelector<HTMLElement>(`[data-field-name="${firstWrong}"], [name="${firstWrong}"]:not([aria-hidden="true"])`)
      ?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const formElement = event.currentTarget;
    const values = formValues(formElement);

    // Duplicate names and codes are checked by the API, which can see every product (this page only has 10).
    const result = validateProductForm(values, { otherNames: [], categories, withCost: showCost });
    if (result.errors) return showErrors(formElement, result.errors, values.name.trim());

    saving.current = true;
    setFailed(false);
    try {
      const refused = await onSave(result.product);
      if (refused === "nameTaken") showErrors(formElement, { name: "nameTaken" }, result.product.name);
      if (refused === "skuTaken") showErrors(formElement, { sku: "skuTaken" }, result.product.name);
      if (refused === "categoryGone") showErrors(formElement, { category: "categoryGone" }, result.product.name);
    } catch {
      setFailed(true);
    } finally {
      saving.current = false;
    }
  }

  function setSku(code: string) {
    if (skuInput.current) skuInput.current.value = code;
    clearError("sku");
    if (formRef.current) onEdit(formValues(formRef.current));
  }

  async function suggest(form: HTMLFormElement) {
    const { category, unitCost, unitPrice } = formValues(form);
    const cost = parseAmount(unitCost);
    const price = cost === null ? null : await onSuggestPrice(category, cost);
    setSuggestion(price !== null && price !== parseAmount(unitPrice) ? price : null);
  }

  function applySuggestion(price: number) {
    if (!priceInput.current || !formRef.current) return;
    priceInput.current.value = String(price);
    clearError("unitPrice");
    setSuggestion(null);
    onEdit(formValues(formRef.current));
    priceInput.current.focus();
  }

  const iconButtonClass = "inline-flex size-11 items-center justify-center rounded-[8px] text-primary hover:bg-primary-soft";

  const amountProps = {
    // Opens the number keyboard on phones; "decimal" allows a decimal point for kg and litres.
    inputMode: "decimal" as const,
    autoComplete: "off",
    // Numbers read left to right even on the Arabic page; text-end keeps them under their label.
    dir: "ltr",
    className: cn(fieldHeight, "tabular-nums rtl:text-end"),
  };

  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={handleSubmit}
      onChange={(event) => onEdit(formValues(event.currentTarget))}
      className="flex flex-col gap-3 sm:gap-4"
    >
      <TextField
        label={form.nameLabel}
        name="name"
        defaultValue={start.name}
        placeholder={form.namePlaceholder}
        autoComplete="off"
        maxLength={PRODUCT_NAME_MAX}
        className={fieldHeight}
        error={message("name")}
        onChange={() => clearError("name")}
      />
      <TextField
        ref={skuInput}
        label={form.skuLabel}
        name="sku"
        defaultValue={start.sku}
        placeholder={form.skuPlaceholder}
        hint={form.skuHint}
        autoComplete="off"
        maxLength={SKU_MAX}
        // Codes read left to right even on the Arabic page.
        dir="ltr"
        // Room at the end for the buttons inside the field (one or two, 44px each).
        className={cn(fieldHeight, "rtl:text-end", canScan && "pe-24")}
        error={message("sku")}
        onChange={() => clearError("sku")}
        // USB and Bluetooth scanners type the code and then press Enter. Don't let that save the form.
        onKeyDown={(event) => {
          if (event.key === "Enter") event.preventDefault();
        }}
        endAction={
          <>
            <button
              type="button"
              aria-label={strings.scanner.generate}
              title={strings.scanner.generate}
              onClick={async () => setSku(await onNewBarcode())}
              className={iconButtonClass}
            >
              <WandSparkles className="size-5" aria-hidden />
            </button>
            {canScan ? (
              <button
                type="button"
                aria-label={strings.scanner.button}
                title={strings.scanner.button}
                onClick={() => setScanning(true)}
                className={iconButtonClass}
              >
                <ScanBarcode className="size-6" aria-hidden />
              </button>
            ) : null}
          </>
        }
      />
      {/* Only the shop's own categories: they're added, renamed and deleted on the Categories page. */}
      <ChoiceField
        label={form.categoryLabel}
        name="category"
        defaultValue={start.category}
        placeholder={form.categoryPlaceholder}
        options={categories.map((category) => ({ value: category.id, label: category.name }))}
        hint={form.categoryHint}
        className={fieldHeight}
        error={message("category")}
        onValueChange={() => clearError("category")}
      />

      {/* Side by side even on phones, to keep the form short: "In stock: 12" next to "Counted in: Pieces". */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <TextField
          {...amountProps}
          label={form.quantityLabel}
          name="quantity"
          defaultValue={start.quantity}
          error={message("quantity")}
          onChange={() => clearError("quantity")}
        />
        <ChoiceField
          label={form.unitLabel}
          name="unit"
          defaultValue={start.unit}
          options={UNIT_IDS.map((id) => ({ value: id, label: strings.units[id].label }))}
          className={fieldHeight}
          // A new unit can make a typed amount valid or not (2.5 kg is fine, 2.5 boxes isn't).
          onValueChange={() => setErrors((current) => ({ ...current, quantity: undefined, reorderLevel: undefined }))}
        />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <TextField
          {...amountProps}
          label={form.reorderLabel}
          name="reorderLevel"
          defaultValue={start.reorderLevel}
          hint={form.reorderHint}
          error={message("reorderLevel")}
          onChange={() => clearError("reorderLevel")}
        />
        <TextField
          type="date"
          label={form.expiryLabel}
          name="expiresOn"
          defaultValue={start.expiresOn}
          dir="ltr"
          className={cn(fieldHeight, "rtl:text-end")}
          error={message("expiresOn")}
          onChange={() => clearError("expiresOn")}
        />
      </div>
      <div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          {/* Only the owner sees what products cost; staff get the price alone. */}
          {showCost ? (
            <TextField
              {...amountProps}
              label={form.costLabel}
              name="unitCost"
              defaultValue={start.unitCost}
              error={message("unitCost")}
              onChange={(event) => {
                clearError("unitCost");
                void suggest(event.target.form!);
              }}
            />
          ) : null}
          <TextField
            {...amountProps}
            ref={priceInput}
            label={form.priceLabel}
            name="unitPrice"
            defaultValue={start.unitPrice}
            error={message("unitPrice")}
            onChange={() => {
              clearError("unitPrice");
              setSuggestion(null);
            }}
          />
        </div>
        {/* Read out when it appears. */}
        <div aria-live="polite">
          {suggestion !== null ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => applySuggestion(suggestion)}
              className="mt-3 h-auto min-h-11 w-full rounded-[8px] px-4 py-2 text-sm font-semibold whitespace-normal text-primary"
            >
              {fill(form.suggestPrice, { price: formatPrice(suggestion) })}
            </Button>
          ) : null}
        </div>
      </div>

      {failed ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {saveFailedText}
        </p>
      ) : null}

      {/* Cancel and the main button share a row, the main one at the end (right, or left in Arabic). */}
      <div className="grid grid-cols-2 gap-2 pt-1 sm:flex sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} className={cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6")}>
          {form.cancel}
        </Button>
        <Button type="submit" className={cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6")}>
          {product ? form.submitEdit : form.submitAdd}
        </Button>
      </div>

      <BarcodeScanner
        open={scanning}
        onOpenChange={setScanning}
        strings={strings.scanner}
        closeLabel={strings.close}
        onDetected={setSku}
      />
    </form>
  );
}
