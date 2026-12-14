"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CircleCheck, Plus, Receipt, SearchX } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Card } from "@/components/app/card";
import { EmptyState } from "@/components/app/empty-state";
import { Pagination } from "@/components/app/pagination";
import { SkeletonRows } from "@/components/app/skeleton";
import { useSlowLoading } from "@/components/app/use-slow-loading";
import { pageFrom, useAddress } from "@/components/app/use-address";
import { usePageTurn } from "@/components/app/use-page-turn";
import { LoadFailed } from "@/components/app/load-failed";
import { SampleTag } from "@/components/app/sample-tag";
import { ChoiceField } from "@/components/app/choice-field";
import { TextField } from "@/components/auth/text-field";
import { CancelSaleDialog } from "@/components/sales/cancel-sale-dialog";
import { SaleList } from "@/components/sales/sale-list";
import { Button } from "@/components/ui/button";
import { fill, formatAsOf, formatDay, formatPrice, plural } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import type { Product } from "@/lib/products";
import { newSalePath } from "@/lib/routes";
import { ALL_DAYS, daysWithSales, type DayFilter, type Sale } from "@/lib/sales";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { EMPTY_SALE_PAGE, SALES_PAGE_SIZE, pageOfSales, salesApiFor, type SalePage } from "@/lib/sales-api";

type SalesManagerProps = {
  lang: Locale;
  /** The sample shop, for sample builds (lib/data-source.ts). Real builds pass empty lists and ask the backend. */
  seed: { sales: Sale[]; products: Product[] };
  strings: Dictionary["sales"];
  /** Unit names and plural forms, from the Products screen's words. */
  units: Dictionary["products"]["units"];
  sampleLabel: string;
  dataStatus: Dictionary["dataStatus"];
};

/** How long typing has to pause before the search runs, so a real API isn't asked on every key. */
const SEARCH_DELAY_MS = 250;

const namesOf = (products: Product[]) =>
  Object.fromEntries(products.map((product) => [product.id, product.name]));

/**
 * The Sales screen: the shop's sales, newest first, 10 per page, with search (by product), a day
 * filter and a modal to cancel a sale. "Record sale" opens the New sale page (the checkout).
 * Built the same way as the Products screen (components/products/products-manager.tsx).
 *
 * All data goes through the sales API (lib/sales-api.ts), one page at a time: the backend, or
 * the in-memory sample shop (shared with the New sale page) in a sample build.
 */
export function SalesManager({ lang, seed, strings, units, sampleLabel, dataStatus }: SalesManagerProps) {
  const [api] = useState(() => salesApiFor(seed, lang));

  // `query` is what's in the search box; `search` is what the list was last fetched for.
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [dayFilter, setDayFilter] = useState<DayFilter>(ALL_DAYS);
  const [page, setPage] = useState(1);
  // The sample shop's first page is worked out right away, so the list shows with the page instead
  // of after a request. With the backend, the list shows its skeleton until the first answer.
  const [data, setData] = useState<SalePage>(() =>
    USE_SAMPLE_DATA
      ? pageOfSales(seed.sales, { page: 1, search: "", day: ALL_DAYS }, namesOf(seed.products))
      : EMPTY_SALE_PAGE
  );
  const [days, setDays] = useState<string[]>(() => daysWithSales(seed.sales));
  // Kept up to date after each sale, so the form shows what's in stock now.
  const [products, setProducts] = useState<Product[]>(seed.products);
  // Bumped after every sale or cancellation, to fetch the page, the days and the products again.
  const [version, setVersion] = useState(0);
  const [loaded, setLoaded] = useState(USE_SAMPLE_DATA);
  const [loadFailed, setLoadFailed] = useState(false);
  // A cancellation that failed, shown where the success messages go.
  const [problem, setProblem] = useState("");

  // The cancel confirmation. `cancelling` stays set while the modal animates closed, so its title doesn't blank.
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState<Sale>();

  // "Sale from 4 Dec, 10:13 cancelled.", announced to screen readers and shown above the list.
  const [message, setMessage] = useState("");
  const messageRef = useRef<HTMLParagraphElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // After a sale is cancelled, focus goes to the message instead of back to the button that
  // opened the modal: that button is gone (a cancelled sale has no Cancel button).
  const focusMessageNext = useRef(false);

  // Fetch the page whenever what's asked for changes. A slow answer to an old request is ignored.
  // What the list on screen is for, and what's asked for now: they differ while a request runs,
  // and if that takes a while the list shows its skeleton (useSlowLoading).
  const wantedKey = `${page}|${search}|${dayFilter}|${version}`;
  const [shownKey, setShownKey] = useState(wantedKey);
  const slow = useSlowLoading(wantedKey, shownKey);

  useEffect(() => {
    let stale = false;
    api.listSales({ page, search, day: dayFilter }).then((result) => {
      if (stale) return;
      setData(result);
      setShownKey(wantedKey);
      setLoaded(true);
      setLoadFailed(false);
      if (result.page !== page) setPage(result.page);
    }, () => {
      if (!stale) setLoadFailed(true);
    });
    return () => {
      stale = true;
    };
  }, [api, page, search, dayFilter, version, wantedKey]);

  useEffect(() => {
    let stale = false;
    Promise.all([api.listDays(), api.listProducts()]).then(([nextDays, nextProducts]) => {
      if (stale) return;
      setDays(nextDays);
      setProducts(nextProducts);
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

  // The search, day and page are in the address too: a bar of the dashboard's chart opens its day.
  useAddress(
    { q: search, day: dayFilter === ALL_DAYS ? "" : dayFilter, page: page > 1 ? String(page) : "" },
    (get, asked) => {
      if (!asked && !get("q") && !get("day") && !get("page")) return; // the list stays as it was left
      setQuery(get("q") ?? "");
      setSearch(get("q") ?? "");
      setDayFilter(get("day") ?? ALL_DAYS);
      setPage(pageFrom(get("page")));
    }
  );

  // As on the Products screen: on a slow phone someone can type before React starts listening,
  // so read the search box once when the page is ready and listen to it directly too.
  useEffect(() => {
    const searchBox = searchRef.current;
    if (!searchBox) return;
    const syncSearch = () => setQuery(searchBox.value);
    if (searchBox.value) syncSearch();
    searchBox.addEventListener("input", syncSearch);
    return () => searchBox.removeEventListener("input", syncSearch);
  }, []);

  const productInfo = Object.fromEntries(products.map((product) => [product.id, product]));
  const saleTime = (sale: Sale) => formatAsOf(lang, new Date(sale.soldAt));

  function openCancel(sale: Sale) {
    setCancelling(sale);
    setCancelOpen(true);
  }

  function changeDay(next: DayFilter) {
    setDayFilter(next);
    setPage(1);
  }

  const turnTo = usePageTurn(data.page);

  function goToPage(next: number) {
    // The list slides to the next page (or back) once it has loaded.
    turnTo(next, setPage);
    // On a phone the Next button is far down; bring the top of the list back into view.
    const list = document.getElementById("sales");
    if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: "start" });
  }

  async function confirmCancel(reason: string) {
    if (!cancelling) return;
    setProblem("");
    try {
      await api.cancelSale(cancelling.id, reason);
    } catch {
      setMessage("");
      setProblem(dataStatus.saveFailed);
      setVersion((current) => current + 1);
      focusMessageNext.current = true;
      setCancelOpen(false);
      return;
    }
    setMessage(fill(strings.messages.cancelled, { time: saleTime(cancelling) }));
    setVersion((current) => current + 1);
    focusMessageNext.current = true;
    setCancelOpen(false);
  }

  function handleModalClosed(event: Event) {
    if (!focusMessageNext.current) return; // closed without saving: focus goes back to the button that opened it
    event.preventDefault();
    focusMessageNext.current = false;
    messageRef.current?.focus();
  }

  function clearSearch() {
    setQuery("");
    setSearch("");
    setPage(1);
    searchRef.current?.focus();
  }

  const isFiltered = search.trim() !== "" || dayFilter !== ALL_DAYS;
  const first = (data.page - 1) * SALES_PAGE_SIZE + 1;
  const countText =
    data.total === 0
      ? plural(lang, 0, strings.count)
      : fill(strings.pagination.range, {
          from: first,
          to: first + data.items.length - 1,
          sales: plural(lang, data.total, strings.count),
        });

  return (
    <>
      {/* Heading and the screen's one main button. Phones: button full width under the heading. */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{strings.heading}</h1>
          <p className="text-base text-muted-foreground">{strings.subheading}</p>
        </div>
        <Button asChild className={mainButtonClass}>
          <Link href={newSalePath(lang)}>
            <Plus className="size-5" aria-hidden />
            {strings.record}
          </Link>
        </Button>
      </div>

      <Card id="sales" title={strings.listTitle} action={USE_SAMPLE_DATA ? <SampleTag label={sampleLabel} /> : undefined}>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_16rem]">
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
            label={strings.dayFilterLabel}
            name="dayFilter"
            value={dayFilter}
            onValueChange={changeDay}
            options={[
              { value: ALL_DAYS, label: strings.allDays },
              ...days.map((day) => ({ value: day, label: formatDay(lang, day) })),
            ]}
          />
        </div>

        {/* Which sales are showing: "11–20 of 205 sales". Polite live region, as on the Products screen. */}
        <p aria-live="polite" className="text-sm text-muted-foreground tabular-nums" data-testid="sale-count">
          {loaded && !loadFailed ? countText : null}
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
        ) : slow || !loaded ? (
          <SkeletonRows count={SALES_PAGE_SIZE} label={strings.loading} />
        ) : data.total === 0 && !isFiltered ? (
          <EmptyState Icon={Receipt} title={strings.empty.title} line={strings.empty.line} example>
            <Button asChild variant="outline" className={mainButtonClass}>
              <Link href={newSalePath(lang)}>{strings.record}</Link>
            </Button>
          </EmptyState>
        ) : data.total === 0 ? (
          <EmptyState Icon={SearchX} title={fill(strings.noMatch.title, { query: search.trim() })} line={strings.noMatch.line}>
            <Button type="button" variant="outline" onClick={clearSearch} className={mainButtonClass}>
              {strings.noMatch.button}
            </Button>
          </EmptyState>
        ) : (
          <>
            <div className="page-list">
              <SaleList
                lang={lang}
                sales={data.items}
                products={productInfo}
                strings={strings}
                units={units}
                onCancel={openCancel}
              />
            </div>
            <Pagination page={data.page} pageCount={data.pageCount} onPageChange={goToPage} labels={strings.pagination} />
          </>
        )}
      </Card>

      <CancelSaleDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        saleTime={cancelling ? saleTime(cancelling) : ""}
        saleTotal={cancelling ? formatPrice(cancelling.total) : ""}
        strings={strings}
        onConfirm={confirmCancel}
        onCloseAutoFocus={handleModalClosed}
      />
    </>
  );
}
