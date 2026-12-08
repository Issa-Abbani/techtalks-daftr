"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CircleCheck, Package, Plus, ScanBarcode, SearchX } from "lucide-react";

import { BarcodeScanner, useCanScan } from "@/components/app/barcode-scanner";
import { mainButtonClass } from "@/components/app/button-styles";
import { Card } from "@/components/app/card";
import { EmptyState } from "@/components/app/empty-state";
import { Pagination } from "@/components/app/pagination";
import { SampleTag } from "@/components/app/sample-tag";
import { SelectField } from "@/components/app/select-field";
import { TextField } from "@/components/auth/text-field";
import { DeleteProductDialog } from "@/components/products/delete-product-dialog";
import { LabelPrintDialog } from "@/components/products/label-print-dialog";
import { ProductFormDialog } from "@/components/products/product-form-dialog";
import { ProductList, type ProductRow } from "@/components/products/product-list";
import { Button } from "@/components/ui/button";
import { fill, plural, type PluralForms } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import {
  ALL_CATEGORIES,
  productStatus,
  sortByName,
  todayIso,
  type Category,
  type CategoryFilter,
  type Product,
  type ProductDetails,
} from "@/lib/products";
import { PAGE_SIZE, createSampleProductsApi, pageOfProducts, type ProductPage } from "@/lib/products-api";
import { sampleAsOf } from "@/lib/sample-dashboard";

type ProductsManagerProps = {
  lang: Locale;
  /** The shop's categories and products to start with (sample data until the backend sends real ones). */
  seed: { categories: Category[]; products: Product[] };
  strings: Dictionary["products"];
  statusWords: Dictionary["stockStatus"];
  /** "{n} products" in every plural form. */
  countForms: PluralForms;
  sampleLabel: string;
};

/** How long typing has to pause before the search runs, so a real API isn't asked on every key. */
const SEARCH_DELAY_MS = 250;

const noChanges = () => () => {};

/**
 * The Products screen: the shop's products, 10 per page, with search, a category filter,
 * and modals to add, edit and delete them.
 *
 * All data goes through the products API (lib/products-api.ts), one page at a time. For now
 * that's an in-memory stand-in, so a reload goes back to the sample products.
 */
export function ProductsManager({ lang, seed, strings, statusWords, countForms, sampleLabel }: ProductsManagerProps) {
  const [api] = useState(() => createSampleProductsApi(seed, lang));
  // Today's date on this device, for expiry. The server renders the sample data's date, and the
  // browser switches to its own right after loading.
  const today = useSyncExternalStore(noChanges, () => todayIso(), () => todayIso(sampleAsOf));
  const canScan = useCanScan();
  const [scanning, setScanning] = useState(false);

  // `query` is what's in the search box; `search` is what the list was last fetched for.
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>(ALL_CATEGORIES);
  const [page, setPage] = useState(1);
  // The first page is worked out right away, so the list shows with the page instead of after a request.
  const [data, setData] = useState<ProductPage>(() =>
    pageOfProducts(seed.products, { page: 1, search: "", categoryId: ALL_CATEGORIES }, lang)
  );
  const [categories, setCategories] = useState<Category[]>(() => sortByName(seed.categories, lang));
  // Bumped after every save or delete, to fetch the page and the categories again.
  const [version, setVersion] = useState(0);

  // The add/edit modal. `editing` is the product being edited, or undefined when adding.
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product>();

  // The delete confirmation. `deleting` stays set while the modal animates closed, so its title doesn't blank.
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState<Product>();

  // Printing barcode labels. `labelFor` stays set while the modal animates closed.
  const [labelOpen, setLabelOpen] = useState(false);
  const [labelFor, setLabelFor] = useState<{ product: Product; ean: string }>();

  // "Butter croissant added." and similar, announced to screen readers and shown above the list.
  const [message, setMessage] = useState("");
  const messageRef = useRef<HTMLParagraphElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const categoryRef = useRef<HTMLSelectElement>(null);
  // After a save or delete, focus goes to the message instead of back to the button that opened
  // the modal: that button may be gone (a deleted product's Delete button) or on another page.
  const focusMessageNext = useRef(false);

  // Fetch the page whenever what's asked for changes. A slow answer to an old request is ignored.
  useEffect(() => {
    let stale = false;
    api.listProducts({ page, search, categoryId: categoryFilter }).then((result) => {
      if (stale) return;
      setData(result);
      if (result.page !== page) setPage(result.page); // e.g. the last page emptied after a delete
    });
    return () => {
      stale = true;
    };
  }, [api, page, search, categoryFilter, version]);

  useEffect(() => {
    let stale = false;
    api.listCategories().then((result) => !stale && setCategories(result));
    return () => {
      stale = true;
    };
  }, [api, version]);

  // Run the search once typing pauses, from the first page.
  useEffect(() => {
    if (query === search) return;
    const timer = setTimeout(() => {
      setSearch(query);
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query, search]);

  // On a slow phone, someone can type a search or pick a category while the page is still
  // loading, before React handles their typing. The browser keeps what they did, but our state
  // wouldn't know, and the list would say "Dairy" while still showing every product.
  // So read the boxes once when the page is ready, and also listen to them directly, which
  // catches changes React's own onChange can miss in the moments while it starts up.
  useEffect(() => {
    const searchBox = searchRef.current;
    const categoryList = categoryRef.current;
    if (!searchBox || !categoryList) return;

    const syncSearch = () => setQuery(searchBox.value);
    const syncCategory = () => {
      setCategoryFilter(categoryList.value);
      setPage(1);
    };
    syncSearch();
    if (categoryList.value !== ALL_CATEGORIES) syncCategory();
    searchBox.addEventListener("input", syncSearch);
    categoryList.addEventListener("change", syncCategory);
    return () => {
      searchBox.removeEventListener("input", syncSearch);
      categoryList.removeEventListener("change", syncCategory);
    };
  }, []);

  const rows: ProductRow[] = data.items.map((product) => ({ ...product, status: productStatus(product, today) }));
  const categoryNames = Object.fromEntries(categories.map((category) => [category.id, category.name]));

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

  function openLabel(product: Product, ean: string) {
    setLabelFor({ product, ean });
    setLabelOpen(true);
  }

  function changeCategory(next: CategoryFilter) {
    setCategoryFilter(next);
    setPage(1);
  }

  function goToPage(next: number) {
    setPage(next);
    // On a phone the Next button is far down; bring the top of the list back into view.
    const list = document.getElementById("products");
    if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: "start" });
  }

  async function saveProduct(details: ProductDetails) {
    const result = await api.saveProduct(details, editing?.id);
    if (!result.ok) return result.error;

    const { product, newCategory } = result;
    const template = editing
      ? newCategory ? strings.messages.savedWithCategory : strings.messages.saved
      : newCategory ? strings.messages.addedWithCategory : strings.messages.added;
    setMessage(fill(template, { product: product.name, category: newCategory?.name ?? "" }));

    // Show the page the product is now on. A new product that the search or filter would hide
    // clears them, so it's on screen; an edited one that no longer matches simply leaves the list.
    let filters = { search: query, categoryId: categoryFilter };
    let productPage = await api.pageOf(product.id, filters);
    if (productPage === null && !editing) {
      filters = { search: "", categoryId: ALL_CATEGORIES };
      productPage = await api.pageOf(product.id, filters);
    }
    setQuery(filters.search);
    setSearch(filters.search);
    setCategoryFilter(filters.categoryId);
    if (productPage !== null) setPage(productPage);
    setVersion((current) => current + 1);

    focusMessageNext.current = true;
    setFormOpen(false);
  }

  async function confirmDelete() {
    if (!deleting) return;
    await api.deleteProduct(deleting.id);
    setMessage(fill(strings.messages.deleted, { product: deleting.name }));
    setVersion((current) => current + 1); // the API moves back a page if this one is now empty
    focusMessageNext.current = true;
    setDeleteOpen(false);
  }

  function handleModalClosed(event: Event) {
    if (!focusMessageNext.current) return; // cancelled: focus goes back to the button that opened it
    event.preventDefault();
    focusMessageNext.current = false;
    messageRef.current?.focus();
  }

  // A scanned barcode searches straight away: it's complete, so there's no typing to wait for.
  function searchFor(code: string) {
    setQuery(code);
    setSearch(code);
    setPage(1);
  }

  function clearSearch() {
    setQuery("");
    setSearch("");
    setPage(1);
    searchRef.current?.focus();
  }

  const isFiltered = search.trim() !== "" || categoryFilter !== ALL_CATEGORIES;
  const first = (data.page - 1) * PAGE_SIZE + 1;
  const countText =
    data.total === 0
      ? plural(lang, 0, countForms)
      : fill(strings.pagination.range, {
          from: first,
          to: first + data.items.length - 1,
          products: plural(lang, data.total, countForms),
        });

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
            endAction={
              canScan ? (
                <button
                  type="button"
                  aria-label={strings.scanner.searchButton}
                  title={strings.scanner.searchButton}
                  onClick={() => setScanning(true)}
                  className="inline-flex size-11 items-center justify-center rounded-[8px] text-primary hover:bg-primary-soft"
                >
                  <ScanBarcode className="size-6" aria-hidden />
                </button>
              ) : null
            }
          />
          <SelectField
            ref={categoryRef}
            label={strings.categoryFilterLabel}
            name="categoryFilter"
            value={categoryFilter}
            onChange={(event) => changeCategory(event.target.value)}
            options={[
              { value: ALL_CATEGORIES, label: strings.allCategories },
              ...categories.map((category) => ({ value: category.id, label: category.name })),
            ]}
          />
        </div>

        {/* Which products are showing: "11–20 of 35 products". Polite live region: screen readers
            hear it after typing pauses or the page changes. */}
        <p aria-live="polite" className="text-sm text-muted-foreground tabular-nums" data-testid="product-count">
          {countText}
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

        {data.total === 0 && !isFiltered ? (
          <div className="flex flex-col items-start gap-4">
            <EmptyState Icon={Package} title={strings.empty.title} line={strings.empty.line} />
            <Button type="button" variant="outline" onClick={openAdd} className={mainButtonClass}>
              {strings.add}
            </Button>
          </div>
        ) : data.total === 0 && search.trim() ? (
          <div className="flex flex-col items-start gap-4">
            <EmptyState
              Icon={SearchX}
              title={fill(strings.noMatch.title, { query: search.trim() })}
              line={strings.noMatch.line}
            />
            <Button type="button" variant="outline" onClick={clearSearch} className={mainButtonClass}>
              {strings.noMatch.button}
            </Button>
          </div>
        ) : data.total === 0 ? (
          <div className="flex flex-col items-start gap-4">
            <EmptyState
              Icon={SearchX}
              title={fill(strings.noneInCategory.title, { category: categoryNames[categoryFilter] ?? "" })}
              line={strings.noneInCategory.line}
            />
            <Button type="button" variant="outline" onClick={() => changeCategory(ALL_CATEGORIES)} className={mainButtonClass}>
              {strings.noneInCategory.button}
            </Button>
          </div>
        ) : (
          <>
            <ProductList
              lang={lang}
              rows={rows}
              strings={strings}
              statusWords={statusWords}
              categoryNames={categoryNames}
              onEdit={openEdit}
              onDelete={openDelete}
              onPrintLabel={openLabel}
            />
            <Pagination page={data.page} pageCount={data.pageCount} onPageChange={goToPage} labels={strings.pagination} />
          </>
        )}
      </Card>

      <ProductFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        product={editing}
        categories={categories}
        strings={strings}
        onSave={saveProduct}
        onNewBarcode={() => api.newBarcode()}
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
      <LabelPrintDialog open={labelOpen} onOpenChange={setLabelOpen} label={labelFor} strings={strings} />
      <BarcodeScanner
        open={scanning}
        onOpenChange={setScanning}
        onDetected={searchFor}
        strings={strings.scanner}
        closeLabel={strings.close}
      />
    </>
  );
}
