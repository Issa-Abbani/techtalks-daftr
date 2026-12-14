"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { CircleCheck, Package, PackagePlus, Plus, ScanBarcode, SearchX, TriangleAlert, X } from "lucide-react";

import { BarcodeScanner, useCanScan } from "@/components/app/barcode-scanner";
import { mainButtonClass } from "@/components/app/button-styles";
import { Card } from "@/components/app/card";
import { ConfirmDeleteDialog } from "@/components/app/confirm-delete-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { Pagination } from "@/components/app/pagination";
import { SkeletonRows } from "@/components/app/skeleton";
import { useSlowLoading } from "@/components/app/use-slow-loading";
import { LoadFailed } from "@/components/app/load-failed";
import { SampleTag } from "@/components/app/sample-tag";
import { ChoiceField } from "@/components/app/choice-field";
import { SelectionBar } from "@/components/app/selection-bar";
import { dropFromAddress, pageFrom, useAddress } from "@/components/app/use-address";
import { useAttentionCount } from "@/components/app/use-attention-count";
import { usePageTurn } from "@/components/app/use-page-turn";
import { TextField } from "@/components/auth/text-field";
import { useToast } from "@/components/app/toaster";
import { LabelPrintDialog, type ProductLabel } from "@/components/products/label-print-dialog";
import { BulkCategoryDialog, BulkPriceDialog } from "@/components/products/product-bulk-dialogs";
import { ProductFormDialog } from "@/components/products/product-form-dialog";
import { ProductList, type ProductRow } from "@/components/products/product-list";
import { Button } from "@/components/ui/button";
import { asEan13 } from "@/lib/barcode";
import { fill, formatPrice, formatQuantity, plural, type PluralForms } from "@/lib/format";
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
  repriced,
  type Product,
  type ProductDetails,
} from "@/lib/products";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { canSeeCosts, useMe } from "@/lib/me";
import {
  EMPTY_PRODUCT_PAGE,
  PAGE_SIZE,
  pageOfProducts,
  productsApiFor,
  type ProductPage,
  type ProductPatch,
  type SampleShop,
} from "@/lib/products-api";
import { stockPath } from "@/lib/routes";
import { dayOf, daysBefore, productWeek, type Sale } from "@/lib/sales";
import { roundQuantity } from "@/lib/stock";
import { salesApiFor, shopNow } from "@/lib/sales-api";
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
  /** The sample shop's sales, for each row's tiny chart of its week. Real builds pass none and ask the backend. */
  sales: Sale[];
  /** "{n} days" in every plural form. */
  dayForms: Dictionary["dashboard"]["days"];
  common: Dictionary["common"];
  /** "{n} products need attention" in every plural form. */
  attentionForms: Dictionary["appNav"]["needAttention"];
};

/** A quiet button in the bar above the list, for the ticked products. */
function BarAction({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button type="button" variant="ghost" onClick={onClick} className="h-11 rounded-[8px] px-3 text-sm font-semibold">
      {children}
    </Button>
  );
}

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
export function ProductsManager({
  lang,
  seed,
  strings,
  statusWords,
  countForms,
  sampleLabel,
  stockLinkLabel,
  dataStatus,
  sales,
  dayForms,
  common,
  attentionForms,
}: ProductsManagerProps) {
  const [api] = useState(() => productsApiFor(seed, lang));
  // The same sales the Sales page shows, so a sale recorded there counts here.
  const [salesApi] = useState(() => salesApiFor({ sales, products: seed.products }, lang));
  const me = useMe(!USE_SAMPLE_DATA);
  // Only the owner sees and sets what products cost (the sample shop has no staff).
  const showCost = USE_SAMPLE_DATA || (me !== null && canSeeCosts(me));
  // Today's date for expiry. The server renders the sample shop's date, and a real shop's
  // browser switches to its own right after loading.
  const today = useSyncExternalStore(noChanges, () => todayIso(shopNow()), () => todayIso(sampleAsOf));
  const canScan = useCanScan();
  const [scanning, setScanning] = useState(false);

  // `query` is what's in the search box; `search` is what the list was last fetched for.
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>(ALL_CATEGORIES);
  // Only the products that need attention (the navbar's number links here with ?show=attention).
  const [attentionOnly, setAttentionOnly] = useState(false);
  const attentionCount = useAttentionCount(api);
  const [page, setPage] = useState(1);
  // The sample shop's first page is worked out right away, so the list shows with the page instead
  // of after a request. With the backend, the list shows its skeleton until the first answer.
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

  // The question before deleting several ticked products (one goes straight away, with Undo).
  // `deleting` stays set while the modal animates closed, so its title doesn't blank.
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState<Product[]>([]);
  // The ticked products, for the list they were ticked in: moving to another page, search or
  // category starts again with none, so nothing out of sight is deleted by surprise.
  const [selection, setSelection] = useState<{ view: string; ids: ReadonlySet<string> }>({ view: "", ids: new Set() });

  // Units sold each of the last 7 days, by product id, for the rows' tiny charts.
  const [weekSold, setWeekSold] = useState<Record<string, number[]>>({});
  // Changing the ticked products together: their category or their prices.
  const [bulk, setBulk] = useState<"category" | "price">();
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkProducts, setBulkProducts] = useState<Product[]>([]);
  const toast = useToast();
  // After deleting a product, the row that takes its place gets focus (its button is gone).
  const focusRowNext = useRef<number | null>(null);

  // Printing barcode labels. `labelsFor` stays set while the modal animates closed.
  const [labelOpen, setLabelOpen] = useState(false);
  const [labelsFor, setLabelsFor] = useState<ProductLabel[]>([]);

  // "Butter croissant added." and similar, announced to screen readers and shown above the list.
  const [message, setMessage] = useState("");
  const messageRef = useRef<HTMLParagraphElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // After a save or delete, focus goes to the message instead of back to the button that opened
  // the modal: that button may be gone (a deleted product's Delete button) or on another page.
  const focusMessageNext = useRef(false);

  // Fetch the page whenever what's asked for changes. A slow answer to an old request is ignored.
  // What the list on screen is for, and what's asked for now: they differ while a request runs,
  // and if that takes a while the list shows its skeleton (useSlowLoading).
  const wantedKey = `${page}|${search}|${categoryFilter}|${attentionOnly}|${version}`;
  const [shownKey, setShownKey] = useState(wantedKey);
  const slow = useSlowLoading(wantedKey, shownKey);

  useEffect(() => {
    let stale = false;
    api.listProducts({ page, search, categoryId: categoryFilter, attentionOn: attentionOnly ? today : undefined }).then((result) => {
      if (stale) return;
      setData(result);
      setShownKey(wantedKey);
      setLoaded(true);
      setLoadFailed(false);
      if (result.page !== page) setPage(result.page); // e.g. the last page emptied after a delete
    }, () => {
      if (!stale) setLoadFailed(true);
    });
    return () => {
      stale = true;
    };
  }, [api, page, search, categoryFilter, attentionOnly, today, version, wantedKey]);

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

  // The search, category and page live in the address too (useAddress). When the page opens or
  // comes back with any of them there, they win: a Categories link shows just that category.
  // ?new=1 (the search's "Add product") opens the form, once.
  useAddress(
    {
      q: search,
      category: categoryFilter === ALL_CATEGORIES ? "" : categoryFilter,
      show: attentionOnly ? "attention" : "",
      page: page > 1 ? String(page) : "",
    },
    (get, asked) => {
      if (get("new")) {
        openAdd();
        dropFromAddress("new");
        return;
      }
      if (!asked && !get("q") && !get("category") && !get("show") && !get("page")) return; // the list stays as it was left
      setQuery(get("q") ?? "");
      setSearch(get("q") ?? "");
      setCategoryFilter(get("category") ?? ALL_CATEGORIES);
      setAttentionOnly(get("show") === "attention");
      setPage(pageFrom(get("page")));
    }
  );

  // On a slow phone, someone can type a search while the page is still loading, before React
  // handles their typing. The browser keeps what they typed, but our state wouldn't know. So read
  // the box once when the page is ready, and also listen to it directly, which catches typing
  // React's own onChange can miss in the moments while it starts up.
  useEffect(() => {
    const searchBox = searchRef.current;
    if (!searchBox) return;
    const syncSearch = () => setQuery(searchBox.value);
    if (searchBox.value) syncSearch();
    searchBox.addEventListener("input", syncSearch);
    return () => searchBox.removeEventListener("input", syncSearch);
  }, []);

  // Ticks belong to the list they were made in: a new page, search or filter clears them, so
  // coming back doesn't bring old ticks back. (Updating state while rendering is React's
  // "adjusting state when a prop changes" pattern: no render with stale ticks.)
  const view = `${data.page}|${search}|${categoryFilter}|${attentionOnly}`;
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

  const turnTo = usePageTurn(data.page);

  function openAdd() {
    setEditing(undefined);
    setFormOpen(true);
  }

  function openEdit(product: Product) {
    setEditing(product);
    setFormOpen(true);
  }

  // The rows' tiny charts: each visible product's last 7 days, from the same sales as the Sales page.
  useEffect(() => {
    if (data.items.length === 0) return;
    let stale = false;
    const asOf = shopNow();
    salesApi.listSalesSince(daysBefore(dayOf(asOf), 6)).then(
      (week) => {
        if (stale) return;
        setWeekSold(
          Object.fromEntries(data.items.map(({ id }) => [id, productWeek(week, id, asOf).byDay.map((day) => day.units)]))
        );
      },
      () => {} // the list works without its tiny charts
    );
    return () => {
      stale = true;
    };
  }, [data.items, salesApi]);

  // After a delete, focus the row that moved into its place, once the list has refreshed.
  useEffect(() => {
    if (focusRowNext.current === null) return;
    const names = document.querySelectorAll<HTMLElement>("[data-product-name]");
    const visible = [...names].filter((name) => name.offsetParent !== null);
    visible[Math.min(focusRowNext.current, visible.length - 1)]?.closest("button")?.focus();
    focusRowNext.current = null;
  }, [data.items]);

  /** A change that didn't reach the backend: say so, and show the list as it is there. */
  function saveFailed() {
    toast({ text: dataStatus.saveFailed, tone: "danger" });
    setVersion((current) => current + 1);
  }

  /** − or + beside a product's stock: shows at once, saved as a stock correction. */
  async function stepStock(product: ProductRow, delta: 1 | -1) {
    setData((current) => ({
      ...current,
      items: current.items.map((item) => (item.id === product.id ? { ...item, quantity: roundQuantity(item.quantity + delta) } : item)),
    }));
    const result = await api.adjustStock({ productId: product.id, type: "adjustment", quantityDelta: delta, reason: null }).catch(() => null);
    if (!result) saveFailed();
    else toast(
      result.ok
        ? {
            text: fill(strings.quick.changed, {
              product: product.name,
              quantity: formatQuantity(lang, result.product.quantity, strings.units[product.unit].amount),
            }),
          }
        : { text: fill(strings.quick.failed, { product: product.name }), tone: "danger" }
    );
    setVersion((current) => current + 1);
  }

  async function savePrice(product: ProductRow, price: number) {
    let changed: number;
    try {
      changed = await api.updateProducts([{ id: product.id, unitPrice: price }]);
    } catch {
      return saveFailed();
    }
    toast(
      changed === 1
        ? { text: fill(strings.inline.saved, { product: product.name, price: formatPrice(price) }) }
        : { text: strings.bulk.failed, tone: "danger" }
    );
    setVersion((current) => current + 1);
  }

  /** Deletes one product straight away, with a few seconds to undo. */
  async function deleteOne(product: Product, undo: (ids: string[]) => Promise<void>) {
    focusRowNext.current = data.items.findIndex((item) => item.id === product.id);
    await api.deleteProducts([product.id]);
    setVersion((current) => current + 1);
    toast({
      text: fill(strings.messages.deleted, { product: product.name }),
      action: {
        label: common.undo,
        onAction: async () => {
          await undo([product.id]);
          setVersion((current) => current + 1);
          toast({ text: fill(strings.restored, { product: product.name }) });
        },
      },
    });
  }

  function openBulk(kind: "category" | "price") {
    setBulk(kind);
    setBulkProducts(data.items.filter((product) => selectedIds.has(product.id)));
    setBulkOpen(true);
  }

  async function changeSelected(changes: ProductPatch[], done: string) {
    const changed = await api.updateProducts(changes).catch(() => null);
    setBulkOpen(false);
    if (changed === null) return saveFailed();
    setSelection({ view: "", ids: new Set() });
    setVersion((current) => current + 1);
    toast(changed === changes.length ? { text: done } : { text: strings.bulk.failed, tone: "danger" });
  }

  function openLabels(products: Product[]) {
    const labels = products.flatMap((product) => {
      const ean = product.sku ? asEan13(product.sku) : null;
      return ean ? [{ product, ean }] : [];
    });
    if (labels.length === 0) return toast({ text: strings.bulk.noLabels, tone: "danger" });
    setLabelsFor(labels);
    setLabelOpen(true);
  }

  function openDelete(chosen: Product[]) {
    // One product goes straight away when that can be undone; otherwise, and for several, ask first.
    if (chosen.length === 1 && api.undoDelete) return void deleteOne(chosen[0], api.undoDelete.products);
    setDeleting(chosen);
    setDeleteOpen(true);
  }

  function openLabel(product: Product, ean: string) {
    setLabelsFor([{ product, ean }]);
    setLabelOpen(true);
  }

  function changeCategory(next: CategoryFilter) {
    setCategoryFilter(next);
    setPage(1);
  }

  function goToPage(next: number) {
    // The list slides to the next page (or back) once it has loaded.
    turnTo(next, setPage);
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
    let filters = { search: query, categoryId: categoryFilter, attentionOn: attentionOnly ? today : undefined };
    let productPage = await api.pageOf(product.id, filters);
    if (productPage === null && !editing) {
      filters = { search: "", categoryId: ALL_CATEGORIES, attentionOn: undefined };
      productPage = await api.pageOf(product.id, filters);
    }
    setQuery(filters.search);
    setSearch(filters.search);
    setCategoryFilter(filters.categoryId);
    setAttentionOnly(filters.attentionOn !== undefined);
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

  function showAttention(only: boolean) {
    setAttentionOnly(only);
    setPage(1);
  }

  function clearSearch() {
    setQuery("");
    setSearch("");
    setPage(1);
    searchRef.current?.focus();
  }

  const isFiltered = search.trim() !== "" || categoryFilter !== ALL_CATEGORIES || attentionOnly;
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

        {/* Turns the list into just the products that need attention, and back. */}
        {attentionCount || attentionOnly ? (
          <button
            type="button"
            aria-pressed={attentionOnly}
            onClick={() => showAttention(!attentionOnly)}
            className="inline-flex min-h-11 items-center gap-2 self-start rounded-full border border-border-strong px-4 text-start text-sm font-semibold text-ink hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary-soft aria-pressed:text-primary"
          >
            <TriangleAlert className="size-4 shrink-0" aria-hidden />
            {plural(lang, attentionCount ?? 0, attentionForms)}
            {attentionOnly ? <X className="size-4 shrink-0" aria-hidden /> : null}
          </button>
        ) : attentionCount === null ? (
          <div className="h-11" /> // its room while counting, so the list below doesn't move
        ) : null}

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
          <LoadFailed strings={dataStatus} onRetry={() => setVersion((current) => current + 1)} />
        ) : slow || !loaded || !categoriesLoaded ? (
          <SkeletonRows count={PAGE_SIZE} label={strings.loading} />
        ) : data.total === 0 && !isFiltered ? (
          <EmptyState Icon={Package} title={strings.empty.title} line={strings.empty.line} example>
            <Button type="button" variant="outline" onClick={openAdd} className={mainButtonClass}>
              {strings.add}
            </Button>
          </EmptyState>
        ) : data.total === 0 && search.trim() ? (
          <EmptyState
            Icon={SearchX}
            title={fill(strings.noMatch.title, { query: search.trim() })}
            line={strings.noMatch.line}
          >
            <Button type="button" variant="outline" onClick={clearSearch} className={mainButtonClass}>
              {strings.noMatch.button}
            </Button>
          </EmptyState>
        ) : data.total === 0 && attentionOnly ? (
          <EmptyState Icon={CircleCheck} title={strings.allGood.title} line={strings.allGood.line}>
            <Button type="button" variant="outline" onClick={() => showAttention(false)} className={mainButtonClass}>
              {strings.allGood.button}
            </Button>
          </EmptyState>
        ) : data.total === 0 ? (
          <EmptyState
            Icon={SearchX}
            title={fill(strings.noneInCategory.title, {
              category: categoryFilter === NO_CATEGORY ? strings.noCategory : (categoryNames[categoryFilter] ?? ""),
            })}
            line={strings.noneInCategory.line}
          >
            <Button type="button" variant="outline" onClick={() => changeCategory(ALL_CATEGORIES)} className={mainButtonClass}>
              {strings.noneInCategory.button}
            </Button>
          </EmptyState>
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
              actions={
                <>
                  <BarAction onClick={() => openBulk("category")}>{strings.bulk.category}</BarAction>
                  <BarAction onClick={() => openBulk("price")}>{strings.bulk.price}</BarAction>
                  <BarAction onClick={() => openLabels(data.items.filter((product) => selectedIds.has(product.id)))}>
                    {strings.bulk.labels}
                  </BarAction>
                </>
              }
              strings={strings}
            />
            <div className="page-list">
              <ProductList
                lang={lang}
                rows={rows}
                strings={strings}
                statusWords={statusWords}
                categoryNames={categoryNames}
                onEdit={openEdit}
                today={today}
                dayForms={dayForms}
                weekSold={weekSold}
                onStep={stepStock}
                onPriceSave={savePrice}
                onDelete={(product) => openDelete([product])}
                onPrintLabel={openLabel}
                selected={selectedIds}
                onToggle={toggleProduct}
              />
            </div>
            <Pagination page={data.page} pageCount={data.pageCount} onPageChange={goToPage} labels={strings.pagination} />
          </>
        )}
      </Card>

      <ProductFormDialog
        // Once the categories are there to choose from: a link can open it with the page.
        open={formOpen && categoriesLoaded}
        onOpenChange={setFormOpen}
        product={editing}
        categories={categories}
        strings={strings}
        onSave={saveProduct}
        onNewBarcode={() => api.newBarcode()}
        showCost={showCost}
        saveFailedText={dataStatus.saveFailed}
        onSuggestPrice={api.suggestPrice}
        draftStrings={common.draft}
        onCloseAutoFocus={handleModalClosed}
      />
      <BulkCategoryDialog
        open={bulkOpen && bulk === "category"}
        onOpenChange={setBulkOpen}
        products={bulkProducts}
        productsText={plural(lang, bulkProducts.length, countForms)}
        categories={categories}
        strings={strings}
        onMove={(category) =>
          changeSelected(
            bulkProducts.map((product) => ({ id: product.id, categoryId: category.id })),
            fill(strings.bulk.moved, { products: plural(lang, bulkProducts.length, countForms), category: category.name })
          )
        }
      />
      <BulkPriceDialog
        open={bulkOpen && bulk === "price"}
        onOpenChange={setBulkOpen}
        products={bulkProducts}
        productsText={plural(lang, bulkProducts.length, countForms)}
        strings={strings}
        onReprice={(percent) =>
          changeSelected(
            bulkProducts.map((product) => ({ id: product.id, unitPrice: repriced(product.unitPrice, percent) })),
            fill(strings.bulk.repriced, { products: plural(lang, bulkProducts.length, countForms), percent })
          )
        }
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
      <LabelPrintDialog open={labelOpen} onOpenChange={setLabelOpen} labels={labelsFor} strings={strings} />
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
