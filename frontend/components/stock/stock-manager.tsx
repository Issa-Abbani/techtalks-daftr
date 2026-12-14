"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck, PackagePlus, Plus, SearchX } from "lucide-react";

import { Breadcrumbs } from "@/components/app/breadcrumbs";
import { mainButtonClass } from "@/components/app/button-styles";
import { Card } from "@/components/app/card";
import { EmptyState } from "@/components/app/empty-state";
import { Pagination } from "@/components/app/pagination";
import { SkeletonRows } from "@/components/app/skeleton";
import { useSlowLoading } from "@/components/app/use-slow-loading";
import { dropFromAddress, pageFrom, useAddress } from "@/components/app/use-address";
import { usePageTurn } from "@/components/app/use-page-turn";
import { LoadFailed } from "@/components/app/load-failed";
import { SampleTag } from "@/components/app/sample-tag";
import { ChoiceField } from "@/components/app/choice-field";
import { TextField } from "@/components/auth/text-field";
import { StockChangeDialog } from "@/components/stock/stock-change-dialog";
import { StockChangeRow } from "@/components/stock/stock-change-row";
import { Button } from "@/components/ui/button";
import { fill, formatQuantity, plural } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { sortByName, type Product } from "@/lib/products";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { EMPTY_STOCK_PAGE, PAGE_SIZE, lastDelivery, pageOfStockChanges, productsApiFor, type SampleShop, type StockPage } from "@/lib/products-api";
import { productsPath } from "@/lib/routes";
import { ALL_TYPES, STOCK_CHANGE_TYPES, type NewStockChange, type StockTypeFilter } from "@/lib/stock";

type StockManagerProps = {
  lang: Locale;
  /** The sample shop, for sample builds (lib/data-source.ts). Real builds pass empty lists and ask the backend. */
  seed: SampleShop;
  strings: Dictionary["stock"];
  /** Unit names and the Products page's words this page shares (pagination, Close). */
  productStrings: Dictionary["products"];
  common: Dictionary["common"];
  sampleLabel: string;
  dataStatus: Dictionary["dataStatus"];
};

const SEARCH_DELAY_MS = 250;

/**
 * The Stock changes page (inside Products): record a delivery, waste or a shelf count, and see
 * the history, newest first, 10 to a page, searchable by product and filtered by type.
 *
 * It uses the same products API as the Products page (productsApiFor): the backend, or in a
 * sample build the shared in-memory shop, so a delivery recorded here shows in the product's stock there.
 */
export function StockManager({ lang, seed, strings, productStrings, common, sampleLabel, dataStatus }: StockManagerProps) {
  const [api] = useState(() => productsApiFor(seed, lang));
  const [products, setProducts] = useState<Product[]>(() => sortByName(seed.products, lang));
  // `query` is what's in the search box; `search` is what the list was last fetched for.
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [type, setType] = useState<StockTypeFilter>(ALL_TYPES);
  const [page, setPage] = useState(1);
  // The sample shop's first page is worked out right away, so the list shows with the page instead
  // of after a request. With the backend, the list shows its skeleton until the first answer.
  const [data, setData] = useState<StockPage>(() =>
    USE_SAMPLE_DATA ? pageOfStockChanges(seed.stockChanges ?? [], seed.products, { page: 1, search: "", type: ALL_TYPES }) : EMPTY_STOCK_PAGE
  );
  // The history waits for the products too: a row shows its product's name and unit.
  const [historyLoaded, setHistoryLoaded] = useState(USE_SAMPLE_DATA);
  const [productsLoaded, setProductsLoaded] = useState(USE_SAMPLE_DATA);
  const [loadFailed, setLoadFailed] = useState(false);
  const loaded = historyLoaded && productsLoaded;
  // Bumped after every change, to fetch the history and the products again.
  const [version, setVersion] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  // What the form opens with: nothing, or a product (and quantity) from a link.
  const [start, setStart] = useState<{ productId: string; quantity: string }>();

  // "Milk 1L: stock is now 54 pcs.", announced to screen readers and focused after saving.
  const [message, setMessage] = useState("");
  const messageRef = useRef<HTMLParagraphElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusMessageNext = useRef(false);

  // What the list on screen is for, and what's asked for now: they differ while a request runs,
  // and if that takes a while the list shows its skeleton (useSlowLoading).
  const wantedKey = `${page}|${search}|${type}|${version}`;
  const [shownKey, setShownKey] = useState(wantedKey);
  const slow = useSlowLoading(wantedKey, shownKey);

  useEffect(() => {
    let stale = false;
    api.listStockChanges({ page, search, type }).then(
      (result) => {
        if (stale) return;
        setData(result);
        setShownKey(wantedKey);
        setHistoryLoaded(true);
        setLoadFailed(false);
        if (result.page !== page) setPage(result.page);
      },
      () => {
        if (!stale) setLoadFailed(true);
      }
    );
    return () => {
      stale = true;
    };
  }, [api, page, search, type, version, wantedKey]);

  useEffect(() => {
    let stale = false;
    api.listAllProducts().then(
      (result) => {
        if (stale) return;
        setProducts(result);
        setProductsLoaded(true);
      },
      () => {
        if (!stale) setLoadFailed(true);
      }
    );
    return () => {
      stale = true;
    };
  }, [api, version]);

  // The search, type and page are in the address too. A link with ?product= (the dashboard's
  // Restock, a product's page) opens the form on that product, with ?quantity= filled in;
  // ?new=1 (the search's "Record a stock change") opens it empty.
  useAddress(
    { q: search, type: type === ALL_TYPES ? "" : type, page: page > 1 ? String(page) : "" },
    (get, asked) => {
      const productId = get("product");
      if (productId) {
        setStart({ productId, quantity: get("quantity") ?? "" });
        setFormOpen(true);
        dropFromAddress("product", "quantity");
        return;
      }
      if (get("new")) {
        setStart(undefined);
        setFormOpen(true);
        dropFromAddress("new");
        return;
      }
      const filterType = get("type");
      if (!asked && !get("q") && !filterType && !get("page")) return; // the list stays as it was left
      setQuery(get("q") ?? "");
      setSearch(get("q") ?? "");
      setType(STOCK_CHANGE_TYPES.find((value) => value === filterType) ?? ALL_TYPES);
      setPage(pageFrom(get("page")));
    }
  );

  // On a slow phone, someone can type a search while the page is still loading, before React
  // handles it: the browser keeps it, but the list wouldn't know. So read the box once the page
  // is ready, and listen to it directly too (like the Products page).
  useEffect(() => {
    const searchBox = searchRef.current;
    if (!searchBox) return;
    const syncSearch = () => setQuery(searchBox.value);
    if (searchBox.value) syncSearch();
    searchBox.addEventListener("input", syncSearch);
    return () => searchBox.removeEventListener("input", syncSearch);
  }, []);

  // Run the search once typing pauses, from the first page.
  useEffect(() => {
    if (query === search) return;
    const timer = setTimeout(() => {
      setSearch(query);
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query, search]);

  const productOf = new Map(products.map((product) => [product.id, product]));
  const amount = (product: Product, n: number) => formatQuantity(lang, n, productStrings.units[product.unit].amount);

  async function saveChange(change: NewStockChange) {
    const result = await api.adjustStock(change);
    setVersion((current) => current + 1);
    if (!result.ok) return result;

    setMessage(fill(strings.saved, { product: result.product.name, quantity: amount(result.product, result.product.quantity) }));
    // Show the newest changes, so the one just recorded is first in the list.
    setQuery("");
    setSearch("");
    setType(ALL_TYPES);
    setPage(1);
    focusMessageNext.current = true;
    setFormOpen(false);
    return result;
  }

  function handleModalClosed(event: Event) {
    if (!focusMessageNext.current) return; // cancelled: focus goes back to the button that opened it
    event.preventDefault();
    focusMessageNext.current = false;
    messageRef.current?.focus();
  }

  function showAll() {
    setQuery("");
    setSearch("");
    setType(ALL_TYPES);
    setPage(1);
    searchRef.current?.focus();
  }

  const turnTo = usePageTurn(data.page);

  function goToPage(next: number) {
    // The list slides to the next page (or back) once it has loaded.
    turnTo(next, setPage);
    // On a phone the Next button is far down; bring the top of the list back into view.
    const list = document.getElementById("stock-history");
    if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: "start" });
  }

  function openForm() {
    setStart(undefined);
    setFormOpen(true);
  }

  const isFiltered = search.trim() !== "" || type !== ALL_TYPES;
  const first = (data.page - 1) * PAGE_SIZE + 1;
  const countText =
    data.total === 0
      ? plural(lang, 0, strings.count)
      : fill(strings.range, { from: first, to: first + data.items.length - 1, changes: plural(lang, data.total, strings.count) });

  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col items-start gap-1">
          <Breadcrumbs
            label={common.breadcrumb}
            items={[{ label: productStrings.heading, href: productsPath(lang) }]}
            current={strings.heading}
          />
          <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{strings.heading}</h1>
          <p className="text-base text-muted-foreground">{strings.subheading}</p>
        </div>
        <Button
          type="button"
          onClick={openForm}
          className={mainButtonClass}
        >
          <Plus className="size-5" aria-hidden />
          {strings.record}
        </Button>
      </div>

      <Card id="stock-history" title={strings.historyTitle} action={USE_SAMPLE_DATA ? <SampleTag label={sampleLabel} /> : undefined}>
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
          <ChoiceField
            label={strings.typeFilterLabel}
            name="type"
            value={type}
            onValueChange={(next) => {
              setType(next as StockTypeFilter);
              setPage(1);
            }}
            options={[
              { value: ALL_TYPES, label: strings.allTypes },
              ...STOCK_CHANGE_TYPES.map((value) => ({ value, label: strings.types[value] })),
            ]}
          />
        </div>

        {/* "1–10 of 12 changes", read out after typing pauses or the page changes. */}
        <p aria-live="polite" className="text-sm text-muted-foreground tabular-nums" data-testid="stock-count">
          {loaded && !loadFailed ? countText : null}
        </p>

        {/* Always in the page, so screen readers notice when a message appears in it. */}
        <div role="status">
          {message ? (
            <p
              ref={messageRef}
              tabIndex={-1}
              key={message}
              className="flex items-start gap-2 rounded-[8px] bg-success-soft p-3 text-base font-medium text-success motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-2 motion-safe:duration-300"
            >
              <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
              {message}
            </p>
          ) : null}
        </div>

        {loadFailed ? (
          <LoadFailed strings={dataStatus} onRetry={() => setVersion((current) => current + 1)} />
        ) : slow || !loaded ? (
          <SkeletonRows count={PAGE_SIZE} label={strings.loading} />
        ) : data.total === 0 && !isFiltered ? (
          <EmptyState Icon={PackagePlus} title={strings.empty.title} line={strings.empty.line} example>
            <Button type="button" variant="outline" onClick={openForm} className={mainButtonClass}>
              {strings.record}
            </Button>
          </EmptyState>
        ) : data.total === 0 ? (
          <EmptyState Icon={SearchX} title={strings.noMatch.title} line={strings.noMatch.line}>
            <Button type="button" variant="outline" onClick={showAll} className={mainButtonClass}>
              {strings.noMatch.button}
            </Button>
          </EmptyState>
        ) : (
          <>
            <ul data-stagger className="page-list flex flex-col divide-y divide-border" data-testid="stock-rows">
              {data.items.map((change) => {
                const product = productOf.get(change.productId);
                return product ? (
                  <StockChangeRow key={change.id} lang={lang} change={change} product={product} strings={strings} units={productStrings.units} />
                ) : null;
              })}
            </ul>
            <Pagination page={data.page} pageCount={data.pageCount} onPageChange={goToPage} labels={productStrings.pagination} />
          </>
        )}
      </Card>

      <StockChangeDialog
        // Once the products are there to choose from: a link can open it with the page.
        open={formOpen && productsLoaded}
        onOpenChange={setFormOpen}
        start={start}
        lang={lang}
        products={products}
        strings={strings}
        units={productStrings.units}
        closeLabel={productStrings.close}
        onSave={saveChange}
        onLastDelivery={(productId) => lastDelivery(api, productId)}
        draftStrings={common.draft}
        onCloseAutoFocus={handleModalClosed}
      />
    </>
  );
}
