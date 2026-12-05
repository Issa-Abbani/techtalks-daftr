"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";

import { TextField } from "@/components/auth/text-field";
import { mainButtonClass } from "@/components/app/button-styles";
import { ComboField } from "@/components/app/combo-field";
import { Modal } from "@/components/app/modal";
import { SelectField } from "@/components/app/select-field";
import { Button } from "@/components/ui/button";
import { fill } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import {
  CATEGORY_NAME_MAX,
  FORM_FIELD_ORDER,
  PRODUCT_NAME_MAX,
  UNIT_IDS,
  formValuesFor,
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
  /** The shop's categories: suggested in the category field, and matched by name. */
  categories: Category[];
  strings: Dictionary["products"];
  /** Saves the checked details. Resolves to "nameTaken" if another product already has the name. */
  onSave: (details: ProductDetails) => Promise<"nameTaken" | void>;
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * The "Add product" and "Edit product" modal. One form for both: editing just starts
 * with the product's details filled in.
 */
export function ProductFormDialog({
  open,
  onOpenChange,
  product,
  categories,
  strings,
  onSave,
  onCloseAutoFocus,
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
      <ProductForm
        key={product?.id ?? "new"}
        product={product}
        categories={categories}
        strings={strings}
        onSave={onSave}
        onCancel={() => onOpenChange(false)}
      />
    </Modal>
  );
}

type ProductFormProps = Pick<ProductFormDialogProps, "product" | "categories" | "strings" | "onSave"> & {
  onCancel: () => void;
};

// Phones get 44px fields (still Ledger's tap-min) so the whole form fits; 52px from 640px.
const fieldHeight = "h-11 sm:h-13";

function ProductForm({ product, categories, strings, onSave, onCancel }: ProductFormProps) {
  const form = strings.form;
  const start = formValuesFor(product, categories);
  const [errors, setErrors] = useState<ProductFormErrors>({});
  // The name as it was when the form was last checked, for "You already have a product called {product}."
  const [checkedName, setCheckedName] = useState("");
  // Ignores a second tap on Save while the first save is still running.
  const saving = useRef(false);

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
    formElement.querySelector<HTMLElement>(`[name="${firstWrong}"]`)?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const formElement = event.currentTarget;
    const data = new FormData(formElement);
    const values = Object.fromEntries(
      FORM_FIELD_ORDER.map((field) => [field, String(data.get(field) ?? "")])
    ) as ProductFormValues;

    // Duplicate names are checked by the API, which can see every product (this page only has 10).
    const result = validateProductForm(values, { otherNames: [], categories });
    if (result.errors) return showErrors(formElement, result.errors, values.name.trim());

    saving.current = true;
    try {
      if ((await onSave(result.product)) === "nameTaken") showErrors(formElement, { name: "nameTaken" }, result.product.name);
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
    <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-3 sm:gap-4">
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
      <ComboField
        label={form.categoryLabel}
        name="category"
        defaultValue={start.category}
        placeholder={form.categoryPlaceholder}
        hint={form.categoryHint}
        maxLength={CATEGORY_NAME_MAX}
        suggestions={categories.map((category) => category.name)}
        className={fieldHeight}
        error={message("category")}
        onChange={() => clearError("category")}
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
        <SelectField
          label={form.unitLabel}
          name="unit"
          defaultValue={start.unit}
          options={UNIT_IDS.map((id) => ({ value: id, label: strings.units[id].label }))}
          className={fieldHeight}
          // A new unit can make a typed amount valid or not (2.5 kg is fine, 2.5 boxes isn't).
          onChange={() => setErrors((current) => ({ ...current, quantity: undefined, reorderLevel: undefined }))}
        />
      </div>
      <TextField
        {...amountProps}
        label={form.reorderLabel}
        name="reorderLevel"
        defaultValue={start.reorderLevel}
        hint={form.reorderHint}
        error={message("reorderLevel")}
        onChange={() => clearError("reorderLevel")}
      />
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <TextField
          {...amountProps}
          label={form.costLabel}
          name="unitCost"
          defaultValue={start.unitCost}
          error={message("unitCost")}
          onChange={() => clearError("unitCost")}
        />
        <TextField
          {...amountProps}
          label={form.priceLabel}
          name="unitPrice"
          defaultValue={start.unitPrice}
          error={message("unitPrice")}
          onChange={() => clearError("unitPrice")}
        />
      </div>

      {/* Cancel and the main button share a row, the main one at the end (right, or left in Arabic). */}
      <div className="grid grid-cols-2 gap-2 pt-1 sm:flex sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} className={cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6")}>
          {form.cancel}
        </Button>
        <Button type="submit" className={cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6")}>
          {product ? form.submitEdit : form.submitAdd}
        </Button>
      </div>
    </form>
  );
}
