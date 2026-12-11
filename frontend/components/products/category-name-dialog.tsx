"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";

import { mainButtonClass } from "@/components/app/button-styles";
import { Modal } from "@/components/app/modal";
import { TextField } from "@/components/auth/text-field";
import { Button } from "@/components/ui/button";
import { fill } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import { CATEGORY_NAME_MAX, validateCategoryName, type Category } from "@/lib/products";
import type { CategoryResult } from "@/lib/products-api";
import { cn } from "@/lib/utils";

type CategoryNameDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The category being renamed, or undefined to add a new one. */
  category?: Category;
  /** The shop's categories, to warn about a name that's already taken. */
  categories: Category[];
  strings: Dictionary["products"];
  /** Adds the category, or renames the one with `id`. */
  onSave: (name: string, id?: string) => Promise<CategoryResult>;
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * The "Add category" and "Rename {category}" modal: one name field. A name another category
 * already has (ignoring case, accents and spacing) gets a warning that names it, as you type
 * and again on saving, and isn't saved.
 */
export function CategoryNameDialog({ open, onOpenChange, category, categories, strings, onSave, onCloseAutoFocus }: CategoryNameDialogProps) {
  const text = strings.categories;
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={category ? fill(text.renameTitle, { category: category.name }) : text.add}
      description={category ? text.renameLine : text.addLine}
      closeLabel={strings.close}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {/* A new key for each category (or a new one) starts the form fresh, errors and all. */}
      <NameForm
        key={category?.id ?? "new"}
        category={category}
        categories={categories}
        strings={strings}
        onSave={onSave}
        onCancel={() => onOpenChange(false)}
      />
    </Modal>
  );
}

type NameFormProps = Pick<CategoryNameDialogProps, "category" | "categories" | "strings" | "onSave"> & {
  onCancel: () => void;
};

function NameForm({ category, categories, strings, onSave, onCancel }: NameFormProps) {
  const text = strings.categories;
  // The error's sentence, already filled in ("This category already exists: Dairy. ...").
  const [error, setError] = useState<string>();
  // Ignores a second tap on Save while the first save is still running.
  const saving = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  /** Why this name can't be used, or the tidied name. */
  function check(value: string) {
    const result = validateCategoryName(value, categories, category?.id);
    if ("name" in result) return result;
    return { error: fill(text.errors[result.error], { category: result.existing?.name ?? "" }) };
  }

  /** As you type, only "already exists" shows: an empty or half-typed name is normal. */
  function warnIfTaken(value: string) {
    const result = validateCategoryName(value, categories, category?.id);
    setError(
      "error" in result && result.error === "taken"
        ? fill(text.errors.taken, { category: result.existing?.name ?? "" })
        : undefined
    );
  }

  function showError(message: string) {
    // Show the error first, so a screen reader hears it when focus lands on the field.
    flushSync(() => setError(message));
    input.current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const checked = check(input.current?.value ?? "");
    if ("error" in checked) return showError(checked.error);
    // Keeping the same name is just closing the modal.
    if (category && checked.name === category.name) return onCancel();

    saving.current = true;
    try {
      const result = await onSave(checked.name, category?.id);
      if (!result.ok) {
        showError(
          result.error === "categoryTaken"
            ? fill(text.errors.taken, { category: result.existing.name })
            : text.errors.notFound
        );
      }
    } catch {
      showError(text.errors.failed);
    } finally {
      saving.current = false;
    }
  }

  const buttonClass = cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6");

  return (
    <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      <TextField
        ref={input}
        label={text.nameLabel}
        name="name"
        defaultValue={category?.name ?? ""}
        placeholder={text.namePlaceholder}
        autoComplete="off"
        maxLength={CATEGORY_NAME_MAX}
        className="h-11 sm:h-13"
        error={error}
        onChange={(event) => warnIfTaken(event.target.value)}
      />
      {/* Cancel and the main button share a row, the main one at the end (right, or left in Arabic). */}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} className={buttonClass}>
          {text.cancel}
        </Button>
        <Button type="submit" className={buttonClass}>
          {category ? text.save : text.add}
        </Button>
      </div>
    </form>
  );
}
