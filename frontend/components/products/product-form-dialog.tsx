"use client";

import { useState, type FormEvent } from "react";
import { flushSync } from "react-dom";

import { TextField } from "@/components/auth/text-field";
import { mainButtonClass } from "@/components/app/button-styles";
import { Modal } from "@/components/app/modal";
import { SelectField } from "@/components/app/select-field";
import { Button } from "@/components/ui/button";
import { fill } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import {
  CATEGORY_IDS,
  FORM_FIELD_ORDER,
  UNIT_IDS,
  formValuesFor,
  validateProductForm,
  type Product,
  type ProductFormErrors,
  type ProductFormField,
  type ProductFormValues,
} from "@/lib/products";

type ProductFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The product being edited, or undefined to add a new one. */
  product?: Product;
  /** Names of every other product, so two products can't share a name. */
  otherNames: string[];
  strings: Dictionary["products"];
  /** Called with the checked details when the form is valid. */
  onSave: (details: Omit<Product, "id">) => void;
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
  otherNames,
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
        otherNames={otherNames}
        strings={strings}
        onSave={onSave}
        onCancel={() => onOpenChange(false)}
      />
    </Modal>
  );
}

type ProductFormProps = Pick<ProductFormDialogProps, "product" | "otherNames" | "strings" | "onSave"> & {
  onCancel: () => void;
};

function ProductForm({ product, otherNames, strings, onSave, onCancel }: ProductFormProps) {
  const form = strings.form;
  const start = formValuesFor(product);
  const [errors, setErrors] = useState<ProductFormErrors>({});
  // The name as it was when the form was last checked, for "You already have a product called {product}."
  const [checkedName, setCheckedName] = useState("");

  // An error is a code like "wholeNumber"; this turns it into a sentence in the page's language.
  function message(field: ProductFormField) {
    const code = errors[field];
    return code ? fill(form.errors[code], { product: checkedName }) : undefined;
  }

  function clearError(field: ProductFormField) {
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const values = Object.fromEntries(
      FORM_FIELD_ORDER.map((field) => [field, String(data.get(field) ?? "")])
    ) as ProductFormValues;

    const result = validateProductForm(values, otherNames);
    if (result.errors) {
      // Show the errors first, so a screen reader hears the message when focus lands on the field.
      flushSync(() => {
        setErrors(result.errors);
        setCheckedName(values.name.trim());
      });
      const firstWrong = FORM_FIELD_ORDER.find((field) => result.errors[field]);
      event.currentTarget.querySelector<HTMLElement>(`[name="${firstWrong}"]`)?.focus();
      return;
    }
    onSave(result.product);
  }

  const amountProps = {
    // Opens the number keyboard on phones; "decimal" allows a decimal point for kg and litres.
    inputMode: "decimal" as const,
    autoComplete: "off",
    // Numbers read left to right even on the Arabic page; text-end keeps them under their label.
    dir: "ltr",
    className: "tabular-nums rtl:text-end",
  };

  return (
    <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      <TextField
        label={form.nameLabel}
        name="name"
        defaultValue={start.name}
        placeholder={form.namePlaceholder}
        autoComplete="off"
        error={message("name")}
        onChange={() => clearError("name")}
      />
      <SelectField
        label={form.categoryLabel}
        name="category"
        defaultValue={start.category}
        placeholder={form.categoryPlaceholder}
        options={CATEGORY_IDS.map((id) => ({ value: id, label: strings.categories[id] }))}
        error={message("category")}
        onChange={() => clearError("category")}
      />

      {/* Amount and unit side by side from 640px: "In stock: 12" next to "Counted in: Pieces". */}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          {...amountProps}
          label={form.quantityLabel}
          name="quantity"
          defaultValue={start.quantity}
          hint={form.quantityHint}
          error={message("quantity")}
          onChange={() => clearError("quantity")}
        />
        <SelectField
          label={form.unitLabel}
          name="unit"
          defaultValue={start.unit}
          options={UNIT_IDS.map((id) => ({ value: id, label: strings.units[id].label }))}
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
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          {...amountProps}
          label={form.costLabel}
          name="unitCost"
          defaultValue={start.unitCost}
          hint={form.costHint}
          error={message("unitCost")}
          onChange={() => clearError("unitCost")}
        />
        <TextField
          {...amountProps}
          label={form.priceLabel}
          name="unitPrice"
          defaultValue={start.unitPrice}
          hint={form.priceHint}
          error={message("unitPrice")}
          onChange={() => clearError("unitPrice")}
        />
      </div>

      {/* Ledger: one main button, full width on phones. Cancel comes after it on phones (thumb
          reaches the main action first) and before it from 640px, where buttons sit at the end. */}
      <div className="flex flex-col gap-2 pt-1 sm:flex-row-reverse sm:justify-start">
        <Button
          type="submit"
          className={mainButtonClass}
        >
          {product ? form.submitEdit : form.submitAdd}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          className={mainButtonClass}
        >
          {form.cancel}
        </Button>
      </div>
    </form>
  );
}
