"use client";

import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { CircleCheck, Package, PackagePlus, Plus, ScanBarcode, SearchX } from "lucide-react";

import { BarcodeScanner, useCanScan } from "@/components/app/barcode-scanner";
import { mainButtonClass } from "@/components/app/button-styles";
import { Card } from "@/components/app/card";
import { ConfirmDeleteDialog } from "@/components/app/confirm-delete-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { Pagination } from "@/components/app/pagination";
import { SampleTag } from "@/components/app/sample-tag";
import { ChoiceField } from "@/components/app/choice-field";
import { SelectionBar } from "@/components/app/selection-bar";
import { TextField } from "@/components/auth/text-field";
import { LabelPrintDialog } from "@/components/products/label-print-dialog";
import { ProductFormDialog } from "@/components/products/product-form-dialog";
import { ProductList, type ProductRow } from "@/components/products/product-list";
import { Button } from "@/components/ui/button";
import { fill, plural, type PluralForms } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import {
  ALL_CATEGORIES,
  NO_CATEGORY,
  productStatus,
  sortByName,
  todayIso,
  type Category,
  type CategoryFilter,
  type Product,
  type ProductDetails,
} from "@/lib/products";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { canSeeCosts, useMe } from "@/lib/me";
import { EMPTY_PRODUCT_PAGE, PAGE_SIZE, pageOfProducts, productsApiFor, type ProductPage, type SampleShop } from "@/lib/products-api";
import { stockPath } from "@/lib/routes";
import { sampleAsOf } from "@/lib/sample-dashboard";

type ProductsManagerProps = {
  lang: Locale;
  /** The sample shop, for sample builds (lib/data-source.ts). Real builds pass empty lists and ask the backend. */
  seed: SampleShop;
  strings: Dictionary["products"];
  statusWords: Dictionary["stockStatus"];
  /** "{n} products" in every plural form. */
  countForms: PluralForms;
  sampleLabel: string;
  /** "Stock changes": the link to the Stock changes page. */
  stockLinkLabel: string;
  dataStatus: Dictionary["dataStatus"];
};

/** How long typing has to pause before the search runs, so a real API isn't asked on every key. */
const SEARCH_DELAY_MS = 250;

const noChanges = () => () => {};

/**
 * The Products screen: the shop's products, 10 per page, with search, a category filter,
 * and modals to add, edit and delete them. Categories are managed on their own page, which
 * links back here with ?category=<id> to show one category's products.
 *
 * All data goes through the products API (lib/products-api.ts), one page at a time. For now
 * that's an in-memory stand-in shared with the Categories page, so a reload goes back to the
 * sample products.
 */
export function ProductsManager({ lang, seed, strings, statusWords, countForms, sampleLabel, stockLinkLabel, dataStatus }: ProductsManagerProps) {
  const [api] = useState(() => productsApiFor(seed, lang));
  const me = useMe(!USE_SAMPLE_DATA);
  // Only the owner sees and sets what products cost (the sample shop has no staff).
  const showCost = USE_SAMPLE_DATA || (me !== null && canSeeCosts(me));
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
  // The sample shop's first page is worked out right away, so the list shows with the page instead
  // of after a request. With the backend, the list shows "Loading…" until the first answer.
  const [data, setData] = useState<ProductPage>(() =>
    USE_SAMPLE_DATA ? pageOfProducts(seed.products, { page: 1, search: "", categoryId: ALL_CATEGORIES }, lang) : EMPTY_PRODUCT_PAGE
  );
  const [categories, setCategories] = useState<Category[]>(() => sortByName(seed.categories, lang));
  // How many products have no category (theirs was deleted). The filter offers "No category" only then.
  const [uncategorized, setUncategorized] = useState(0);
  // Bumped after every save or delete, to fetch the page and the categories again.
  const [version, setVersion] = useState(0);
  // The list waits for both the page and the categories, so no row shows "No category" meanwhile.
  const [loaded, setLoaded] = useState(USE_SAMPLE_DATA);
  const [categoriesLoaded, setCategoriesLoaded] = useState(USE_SAMPLE_DATA);
  // The last fetch failed (offline, server down): the list offers Try again.
  const [loadFailed, setLoadFailed] = useState(false);
  // A delete that failed, shown where the success messages go.
  const [problem, setProblem] = useState("");

  // The add/edit modal. `editing` is the product being edited, or undefined when adding.
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product>();

  // The delete confirmation: one product, or the ticked ones. `deleting` stays set while the modal
  // animates closed, so its title doesn't blank.
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState<Product[]>([]);
  // The ticked products, for the list they were ticked in: moving to another page, search or
  // category starts again with none, so nothing out of sight is deleted by surprise.
  const [selection, setSelection] = useState<{ view: string; ids: ReadonlySet<string> }>({ view: "", ids: new Set() });

  // Printing barcode labels. `labelFor` stays set while the modal animates closed.
  const [labelOpen, setLabelOpen] = useState(false);
  const [labelFor, setLabelFor] = useState<{ product: Product; ean: string }>();

  // "Butter croissant added." and similar, announced to screen readers and shown above the list.
  const [message, setMessage] = useState("");
  const messageRef = useRef<HTMLParagraphElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // After a save or delete, focus goes to the message instead of back to the button that opened
  // the modal: that button may be gone (a deleted product's Delete button) or on another page.
  const focusMessageNext = useRef(false);

  // Fetch the page whenever what's asked for changes. A slow answer to an old request is ignored.
  useEffect(() => {
    let stale = false;
    api.listProducts({ page, search, categoryId: categoryFilter }).then((result) => {
      if (stale) return;
      setData(result);
      setLoaded(true);
      setLoadFailed(false);
      if (result.page !== page) setPage(result.page); // e.g. the last page emptied after a delete
    }, () => {
      if (!stale) setLoadFailed(true);
    });
    return () => {
      stale = true;
    };
  }, [api, page, search, categoryFilter, version]);

  useEffect(() => {
    let stale = false;
    Promise.all([api.listCategories(), api.countByCategory()]).then(([result, counts]) => {
      if (stale) return;
      setCategories(result);
      setCategoriesLoaded(true);
      setUncategorized(counts[NO_CATEGORY] ?? 0);
      // A category from the address (?category=) that doesn't exist (any more) shows everything instead.
      setCategoryFilter((current) =>
        current === ALL_CATEGORIES || current === NO_CATEGORY || result.some((category) => category.id === current)
          ? current
          : ALL_CATEGORIES
      );
    }, () => {
      if (!stale) setLoadFailed(true);
    });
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

  // A category in the address (?category=, from the Categories page's links) wins. It also covers
  // coming back to this page: Next.js keeps the page as it was, so the list may still show the
  // category from last time. (An effect event: it reads the filter as it is now.)
  const followAddress = useEffectEvent(() => {
    const fromAddress = new URLSearchParams(window.location.search).get("category");
    if (fromAddress && fromAddress !== categoryFilter) {
      setCategoryFilter(fromAddress);
      setPage(1);
    }
  });

  // On a slow phone, someone can type a search while the page is still loading, before React
  // handles their typing. The browser keeps what they typed, but our state wouldn't know. So read
  // the box once when the page is ready, and also listen to it directly, which catches typing
  // React's own onChange can miss in the moments while it starts up.
  useEffect(() => {
    // The address and the search box are outside React: bring both into the list's state.
    const syncAddress = () => followAddress();
    syncAddress();
    const searchBox = searchRef.current;
    if (!searchBox) return;
    const syncSearch = () => setQuery(searchBox.value);
    syncSearch();
    searchBox.addEventListener("input", syncSearch);
    return () => searchBox.removeEventListener("input", syncSearch);
  }, []);

  // Keep the address in step with the filter, so a reload or a shared link shows the same category.
  useEffect(() => {
    const address = new URL(window.location.href);
    if (categoryFilter === ALL_CATEGORIES) address.searchParams.delete("category");
    else address.searchParams.set("category", categoryFilter);
    if (address.href !== window.location.href) window.history.replaceState(null, "", address);
  }, [categoryFilter]);

  // Ticks belong to the list they were made in: a new page, search or filter clears them, so
  // coming back doesn't bring old ticks back. (Updating state while rendering is React's
  // "adjusting state when a prop changes" pattern: no render with stale ticks.)
  const view = `${data.page}|${search}|${categoryFilter}`;
  if (selection.view !== view && selection.ids.size > 0) setSelection({ view, ids: new Set() });
  // Only products still on screen count.
  const selectedIds: ReadonlySet<string> = new Set(
    selection.view === view ? data.items.filter((product) => selection.ids.has(product.id)).map((product) => product.id) : []
  );

  function toggleProduct(id: string, checked: boolean) {
    const next = new Set(selectedIds);
    if (checked) next.add(id);
    else next.delete(id);
    setSelection({ view, ids: next });
  }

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

  function openDelete(chosen: Product[]) {
    setDeleting(chosen);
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
    if (!result.ok) {
      // A category deleted meanwhile: fetch the list again, so the form offers only real ones.
      if (result.error === "categoryGone") setVersion((current) => current + 1);
      return result.error;
    }

    const { product } = result;
    setProblem("");
    setMessage(fill(editing ? strings.messages.saved : strings.messages.added, { product: product.name }));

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
    if (deleting.length === 0) return;
    setProblem("");
    try {
      await api.deleteProducts(deleting.map((product) => product.id));
    } catch {
      // Some may have gone before the failure: show the list as it is now.
      setMessage("");
      setProblem(dataStatus.saveFailed);
      setVersion((current) => current + 1);
      focusMessageNext.current = true;
      setDeleteOpen(false);
      return;
    }
    setMessage(
      deleting.length === 1
        ? fill(strings.messages.deleted, { product: deleting[0].name })
        : fill(strings.messages.deletedMany, { products: plural(lang, deleting.length, countForms) })
    );
    setSelection({ view: "", ids: new Set() });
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
        {/* Stock changes is a second, quieter way in; "Add product" stays the main button. */}
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Button type="button" onClick={openAdd} className={mainButtonClass}>
            <Plus className="size-5" aria-hidden />
            {strings.add}
          </Button>
          <Button asChild variant="outline" className={mainButtonClass}>
            <Link href={stockPath(lang)}>
              <PackagePlus className="size-5" aria-hidden />
              {stockLinkLabel}
            </Link>
          </Button>
        </div>
      </div>

      <Card id="products" title={strings.listTitle} action={USE_SAMPLE_DATA ? <SampleTag label={sampleLabel} /> : undefined}>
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
          <ChoiceField
            label={strings.categoryFilterLabel}
            name="categoryFilter"
            value={categoryFilter}
            onValueChange={changeCategory}
            options={[
              { value: ALL_CATEGORIES, label: strings.allCategories },
              ...categories.map((category) => ({ value: category.id, label: category.name })),
              ...(uncategorized > 0 || categoryFilter === NO_CATEGORY ? [{ value: NO_CATEGORY, label: strings.noCategory }] : []),
            ]}
          />
        </div>

        {/* Which products are showing: "11–20 of 35 products". Polite live region: screen readers
            hear it after typing pauses or the page changes. */}
        <p aria-live="polite" className="text-sm text-muted-foreground tabular-nums" data-testid="product-count">
          {loaded && categoriesLoaded && !loadFailed ? countText : null}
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
          {problem ? (
            <p
              ref={message ? undefined : messageRef}
              tabIndex={-1}
              className="flex items-start gap-2 rounded-[8px] bg-danger-soft p-3 text-base font-medium text-danger"
            >
              {problem}
            </p>
          ) : null}
        </div>

        {loadFailed ? (
          <div className="flex flex-col items-start gap-4">
            <p role="alert" className="text-base text-danger">
              {dataStatus.loadFailed}
            </p>
            <Button type="button" variant="outline" onClick={() => setVersion((current) => current + 1)} className={mainButtonClass}>
              {dataStatus.retry}
            </Button>
          </div>
        ) : !loaded || !categoriesLoaded ? (
          <p className="text-base text-muted-foreground">{dataStatus.loading}</p>
        ) : data.total === 0 && !isFiltered ? (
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
              title={fill(strings.noneInCategory.title, {
                category: categoryFilter === NO_CATEGORY ? strings.noCategory : (categoryNames[categoryFilter] ?? ""),
              })}
              line={strings.noneInCategory.line}
            />
            <Button type="button" variant="outline" onClick={() => changeCategory(ALL_CATEGORIES)} className={mainButtonClass}>
              {strings.noneInCategory.button}
            </Button>
          </div>
        ) : (
          <>
            <SelectionBar
              total={data.items.length}
              selected={selectedIds.size}
              onSelectAll={(checked) =>
                setSelection({ view, ids: new Set(checked ? data.items.map((product) => product.id) : []) })
              }
              onClear={() => setSelection({ view, ids: new Set() })}
              onDelete={() => openDelete(data.items.filter((product) => selectedIds.has(product.id)))}
              strings={strings}
            />
            <ProductList
              lang={lang}
              rows={rows}
              strings={strings}
              statusWords={statusWords}
              categoryNames={categoryNames}
              onEdit={openEdit}
              onDelete={(product) => openDelete([product])}
              onPrintLabel={openLabel}
              selected={selectedIds}
              onToggle={toggleProduct}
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
        showCost={showCost}
        saveFailedText={dataStatus.saveFailed}
        onCloseAutoFocus={handleModalClosed}
      />
      <ConfirmDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={
          deleting.length > 1
            ? fill(strings.deleteDialog.titleMany, { products: plural(lang, deleting.length, countForms) })
            : fill(strings.deleteDialog.title, { product: deleting[0]?.name ?? "" })
        }
        line={deleting.length > 1 ? strings.deleteDialog.lineMany : strings.deleteDialog.line}
        confirmLabel={deleting.length > 1 ? strings.deleteDialog.confirmMany : strings.deleteDialog.confirm}
        cancelLabel={strings.deleteDialog.cancel}
        closeLabel={strings.close}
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
