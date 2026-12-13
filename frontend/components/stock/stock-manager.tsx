"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, CircleCheck, ClipboardCheck, Package, PackagePlus, Plus, SearchX, Trash2, type LucideIcon } from "lucide-react";

import { TextLink } from "@/components/auth/text-link";
import { mainButtonClass } from "@/components/app/button-styles";
import { Card } from "@/components/app/card";
import { EmptyState } from "@/components/app/empty-state";
import { Pagination } from "@/components/app/pagination";
import { SampleTag } from "@/components/app/sample-tag";
import { ChoiceField } from "@/components/app/choice-field";
import { TextField } from "@/components/auth/text-field";
import { StockChangeDialog } from "@/components/stock/stock-change-dialog";
import { Button } from "@/components/ui/button";
import { fill, formatAsOf, formatQuantity, plural } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { sortByName, type Product } from "@/lib/products";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { EMPTY_STOCK_PAGE, PAGE_SIZE, pageOfStockChanges, productsApiFor, type SampleShop, type StockPage } from "@/lib/products-api";
import { productsPath } from "@/lib/routes";
import { ALL_TYPES, STOCK_CHANGE_TYPES, type NewStockChange, type StockChangeType, type StockTypeFilter } from "@/lib/stock";
import { cn } from "@/lib/utils";

type StockManagerProps = {
  lang: Locale;
  /** The sample shop, for sample builds (lib/data-source.ts). Real builds pass empty lists and ask the backend. */
  seed: SampleShop;
  strings: Dictionary["stock"];
  /** Unit names and the Products page's words this page shares (pagination, Close). */
  productStrings: Dictionary["products"];
  sampleLabel: string;
  dataStatus: Dictionary["dataStatus"];
};

const SEARCH_DELAY_MS = 250;

// Each type's icon and colour. Waste is the only one in danger colours: stock that's lost.
const typeStyles: Record<StockChangeType, { Icon: LucideIcon; className: string }> = {
  restock: { Icon: PackagePlus, className: "bg-success-soft text-success" },
  waste: { Icon: Trash2, className: "bg-danger-soft text-danger" },
  adjustment: { Icon: ClipboardCheck, className: "bg-primary-soft text-primary" },
  initial: { Icon: Package, className: "bg-primary-soft text-primary" },
};

/**
 * The Stock changes page (inside Products): record a delivery, waste or a shelf count, and see
 * the history, newest first, 10 to a page, searchable by product and filtered by type.
 *
 * It uses the same products API as the Products page (productsApiFor): the backend, or in a
 * sample build the shared in-memory shop, so a delivery recorded here shows in the product's stock there.
 */
export function StockManager({ lang, seed, strings, productStrings, sampleLabel, dataStatus }: StockManagerProps) {
  const [api] = useState(() => productsApiFor(seed, lang));
  const [products, setProducts] = useState<Product[]>(() => sortByName(seed.products, lang));
  // `query` is what's in the search box; `search` is what the list was last fetched for.
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [type, setType] = useState<StockTypeFilter>(ALL_TYPES);
  const [page, setPage] = useState(1);
  // The sample shop's first page is worked out right away, so the list shows with the page instead
  // of after a request. With the backend, the list shows "Loading…" until the first answer.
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

  // "Milk 1L: stock is now 54 pcs.", announced to screen readers and focused after saving.
  const [message, setMessage] = useState("");
  const messageRef = useRef<HTMLParagraphElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusMessageNext = useRef(false);

  useEffect(() => {
    let stale = false;
    api.listStockChanges({ page, search, type }).then(
      (result) => {
        if (stale) return;
        setData(result);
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
  }, [api, page, search, type, version]);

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

  // On a slow phone, someone can type a search while the page is still loading, before React
  // handles it: the browser keeps it, but the list wouldn't know. So read the box once the page
  // is ready, and listen to it directly too (like the Products page).
  useEffect(() => {
    const searchBox = searchRef.current;
    if (!searchBox) return;
    const syncSearch = () => setQuery(searchBox.value);
    syncSearch();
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

  function goToPage(next: number) {
    setPage(next);
    // On a phone the Next button is far down; bring the top of the list back into view.
    const list = document.getElementById("stock-history");
    if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: "start" });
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
          {/* -ms-1 lines the arrow's drawing up with the heading's first letter. */}
          <TextLink href={productsPath(lang)} className="-ms-1 gap-1">
            <ChevronLeft className="size-5 rtl:-scale-x-100" aria-hidden />
            {strings.back}
          </TextLink>
          <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{strings.heading}</h1>
          <p className="text-base text-muted-foreground">{strings.subheading}</p>
        </div>
        <Button type="button" onClick={() => setFormOpen(true)} className={mainButtonClass}>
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
          <div className="flex flex-col items-start gap-4">
            <p role="alert" className="text-base text-danger">
              {dataStatus.loadFailed}
            </p>
            <Button type="button" variant="outline" onClick={() => setVersion((current) => current + 1)} className={mainButtonClass}>
              {dataStatus.retry}
            </Button>
          </div>
        ) : !loaded ? (
          <p className="text-base text-muted-foreground">{dataStatus.loading}</p>
        ) : data.total === 0 && !isFiltered ? (
          <EmptyState Icon={PackagePlus} title={strings.empty.title} line={strings.empty.line} />
        ) : data.total === 0 ? (
          <div className="flex flex-col items-start gap-4">
            <EmptyState Icon={SearchX} title={strings.noMatch.title} line={strings.noMatch.line} />
            <Button type="button" variant="outline" onClick={showAll} className={mainButtonClass}>
              {strings.noMatch.button}
            </Button>
          </div>
        ) : (
          <>
            <ul className="flex flex-col divide-y divide-border" data-testid="stock-rows">
              {data.items.map((change) => {
                const product = productOf.get(change.productId);
                if (!product) return null;
                const { Icon, className } = typeStyles[change.type];
                const quantity = amount(product, Math.abs(change.quantityDelta));
                return (
                  <li key={change.id} className="flex items-start gap-3 py-3">
                    <span className={cn("mt-0.5 grid size-10 shrink-0 place-items-center rounded-[8px]", className)}>
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <p className="min-w-0 font-semibold break-words text-ink">{product.name}</p>
                        {/* +24 pcs in green, −3 pcs in red; the sign says it too, not just the colour. */}
                        <p
                          className={cn(
                            "shrink-0 font-semibold tabular-nums",
                            change.quantityDelta > 0 ? "text-success" : "text-danger"
                          )}
                        >
                          <bdi>{fill(change.quantityDelta > 0 ? strings.added : strings.removed, { quantity })}</bdi>
                        </p>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {strings.types[change.type]} · {formatAsOf(lang, new Date(change.at))}
                      </p>
                      {change.reason ? <p className="text-sm break-words text-ink">{change.reason}</p> : null}
                    </div>
                  </li>
                );
              })}
            </ul>
            <Pagination page={data.page} pageCount={data.pageCount} onPageChange={goToPage} labels={productStrings.pagination} />
          </>
        )}
      </Card>

      <StockChangeDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        lang={lang}
        products={products}
        strings={strings}
        units={productStrings.units}
        closeLabel={productStrings.close}
        onSave={saveChange}
        onCloseAutoFocus={handleModalClosed}
      />
    </>
  );
}
