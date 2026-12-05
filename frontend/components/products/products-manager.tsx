"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck, Package, Plus, SearchX } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Card } from "@/components/app/card";
import { EmptyState } from "@/components/app/empty-state";
import { SampleTag } from "@/components/app/sample-tag";
import { SelectField } from "@/components/app/select-field";
import { TextField } from "@/components/auth/text-field";
import { DeleteProductDialog } from "@/components/products/delete-product-dialog";
import { ProductFormDialog } from "@/components/products/product-form-dialog";
import { ProductList, type ProductRow } from "@/components/products/product-list";
import { Button } from "@/components/ui/button";
import { fill, plural, type PluralForms } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import {
  ALL_CATEGORIES,
  CATEGORY_IDS,
  filterProducts,
  sortByName,
  type CategoryFilter,
  type Product,
} from "@/lib/products";
import { sampleAsOf } from "@/lib/sample-dashboard";
import { stockStatus } from "@/lib/stock-status";

type ProductsManagerProps = {
  lang: Locale;
  /** The products to start with (sample products until the backend sends the shop's own). */
  initialProducts: Product[];
  strings: Dictionary["products"];
  statusWords: Dictionary["stockStatus"];
  /** "{n} products" in every plural form. */
  countForms: PluralForms;
  sampleLabel: string;
};

/**
 * The Products screen: the shop's products with search, a category filter, and modals
 * to add, edit and delete them.
 *
 * Changes are kept in the page for now: saving to the backend comes later, so a reload
 * goes back to the sample products.
 */
export function ProductsManager({ lang, initialProducts, strings, statusWords, countForms, sampleLabel }: ProductsManagerProps) {
  const [products, setProducts] = useState(initialProducts);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryFilter>(ALL_CATEGORIES);

  // The add/edit modal. `editing` is the product being edited, or undefined when adding.
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product>();

  // The delete confirmation. `deleting` stays set while the modal animates closed, so its title doesn't blank.
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState<Product>();

  // "Butter croissant added." and similar, announced to screen readers and shown above the list.
  const [message, setMessage] = useState("");
  const messageRef = useRef<HTMLParagraphElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const categoryRef = useRef<HTMLSelectElement>(null);
  // After a save or delete, focus goes to the message instead of back to the button that opened
  // the modal: that button may be gone (a deleted product's Delete button) or filtered out.
  const focusMessageNext = useRef(false);
  const nextId = useRef(1);

  // On a slow phone, someone can type a search or pick a category while the page is still
  // loading, before React handles their typing. The browser keeps what they did, but our state
  // wouldn't know, and the list would say "Dairy" while still showing every product.
  // So read the boxes once when the page is ready, and also listen to them directly, which
  // catches changes React's own onChange can miss in the moments while it starts up.
  useEffect(() => {
    const search = searchRef.current;
    const categoryList = categoryRef.current;
    if (!search || !categoryList) return;

    const syncFromPage = () => {
      setQuery(search.value);
      setCategory(categoryList.value as CategoryFilter);
    };
    syncFromPage();
    search.addEventListener("input", syncFromPage);
    categoryList.addEventListener("change", syncFromPage);
    return () => {
      search.removeEventListener("input", syncFromPage);
      categoryList.removeEventListener("change", syncFromPage);
    };
  }, []);

  const rows: ProductRow[] = sortByName(filterProducts(products, query, category), lang).map((product) => ({
    ...product,
    status: stockStatus(product, sampleAsOf),
  }));

  function openAdd() {
    setEditing(undefined);
    setFormOpen(true);
  }

  function openEdit(product: Product) {
    setEditing(product);
    setFormOpen(true);
  }

  function openDelete(product: Product) {
    setDeleting(product);
    setDeleteOpen(true);
  }

  function saveProduct(details: Omit<Product, "id">) {
    if (editing) {
      setProducts((current) => current.map((product) => (product.id === editing.id ? { ...details, id: editing.id } : product)));
      setMessage(fill(strings.messages.saved, { product: details.name }));
    } else {
      const added: Product = { ...details, id: `new-${nextId.current++}` };
      setProducts((current) => [...current, added]);
      setMessage(fill(strings.messages.added, { product: details.name }));
      // Make sure the new product is on screen: drop a search or filter it doesn't match.
      if (filterProducts([added], query, category).length === 0) {
        setQuery("");
        setCategory(ALL_CATEGORIES);
      }
    }
    focusMessageNext.current = true;
    setFormOpen(false);
  }

  function confirmDelete() {
    if (!deleting) return;
    setProducts((current) => current.filter((product) => product.id !== deleting.id));
    setMessage(fill(strings.messages.deleted, { product: deleting.name }));
    focusMessageNext.current = true;
    setDeleteOpen(false);
  }

  function handleModalClosed(event: Event) {
    if (!focusMessageNext.current) return; // cancelled: focus goes back to the button that opened it
    event.preventDefault();
    focusMessageNext.current = false;
    messageRef.current?.focus();
  }

  function clearSearch() {
    setQuery("");
    searchRef.current?.focus();
  }

  const categoryName = category === ALL_CATEGORIES ? "" : strings.categories[category];

  return (
    <>
      {/* Heading and the screen's one main button. Phones: button full width under the heading. */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{strings.heading}</h1>
          <p className="text-base text-muted-foreground">{strings.subheading}</p>
        </div>
        <Button type="button" onClick={openAdd} className={mainButtonClass}>
          <Plus className="size-5" aria-hidden />
          {strings.add}
        </Button>
      </div>

      <Card id="products" title={strings.listTitle} action={<SampleTag label={sampleLabel} />}>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
          <TextField
            ref={searchRef}
            label={strings.searchLabel}
            name="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={strings.searchPlaceholder}
            autoComplete="off"
            enterKeyHint="search"
          />
          <SelectField
            ref={categoryRef}
            label={strings.categoryFilterLabel}
            name="categoryFilter"
            value={category}
            onChange={(event) => setCategory(event.target.value as CategoryFilter)}
            options={[
              { value: ALL_CATEGORIES, label: strings.allCategories },
              ...CATEGORY_IDS.map((id) => ({ value: id, label: strings.categories[id] })),
            ]}
          />
        </div>

        {/* How many products are showing. Polite live region: screen readers hear it after typing pauses. */}
        <p aria-live="polite" className="text-sm text-muted-foreground" data-testid="product-count">
          {plural(lang, rows.length, countForms)}
        </p>

        {/* Always in the page, so screen readers notice when a message appears in it. */}
        <div role="status">
          {message ? (
            <p
              ref={messageRef}
              tabIndex={-1}
              className="flex items-start gap-2 rounded-[8px] bg-success-soft p-3 text-base font-medium text-success"
            >
              <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
              {message}
            </p>
          ) : null}
        </div>

        {products.length === 0 ? (
          <div className="flex flex-col items-start gap-4">
            <EmptyState Icon={Package} title={strings.empty.title} line={strings.empty.line} />
            <Button type="button" variant="outline" onClick={openAdd} className={mainButtonClass}>
              {strings.add}
            </Button>
          </div>
        ) : rows.length === 0 && query.trim() ? (
          <div className="flex flex-col items-start gap-4">
            <EmptyState
              Icon={SearchX}
              title={fill(strings.noMatch.title, { query: query.trim() })}
              line={strings.noMatch.line}
            />
            <Button type="button" variant="outline" onClick={clearSearch} className={mainButtonClass}>
              {strings.noMatch.button}
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-start gap-4">
            <EmptyState
              Icon={SearchX}
              title={fill(strings.noneInCategory.title, { category: categoryName })}
              line={strings.noneInCategory.line}
            />
            <Button type="button" variant="outline" onClick={() => setCategory(ALL_CATEGORIES)} className={mainButtonClass}>
              {strings.noneInCategory.button}
            </Button>
          </div>
        ) : (
          <ProductList
            lang={lang}
            rows={rows}
            strings={strings}
            statusWords={statusWords}
            onEdit={openEdit}
            onDelete={openDelete}
          />
        )}
      </Card>

      <ProductFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        product={editing}
        otherNames={products.filter((product) => product.id !== editing?.id).map((product) => product.name)}
        strings={strings}
        onSave={saveProduct}
        onCloseAutoFocus={handleModalClosed}
      />
      <DeleteProductDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        productName={deleting?.name ?? ""}
        strings={strings}
        onConfirm={confirmDelete}
        onCloseAutoFocus={handleModalClosed}
      />
    </>
  );
}
