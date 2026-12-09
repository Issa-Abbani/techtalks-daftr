"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck, Plus, Receipt, SearchX } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Card } from "@/components/app/card";
import { EmptyState } from "@/components/app/empty-state";
import { Pagination } from "@/components/app/pagination";
import { SampleTag } from "@/components/app/sample-tag";
import { SelectField } from "@/components/app/select-field";
import { TextField } from "@/components/auth/text-field";
import { CancelSaleDialog } from "@/components/sales/cancel-sale-dialog";
import { RecordSaleDialog } from "@/components/sales/record-sale-dialog";
import { SaleList } from "@/components/sales/sale-list";
import { Button } from "@/components/ui/button";
import { fill, formatAsOf, formatDay, formatPrice, plural } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import type { Product } from "@/lib/products";
import { ALL_DAYS, daysWithSales, type DayFilter, type NewSaleItem, type Sale } from "@/lib/sales";
import { SALES_PAGE_SIZE, createSampleSalesApi, pageOfSales, type SalePage } from "@/lib/sales-api";

type SalesManagerProps = {
  lang: Locale;
  /** The shop's sales and products to start with (sample data until the backend sends real ones). */
  seed: { sales: Sale[]; products: Product[] };
  strings: Dictionary["sales"];
  /** Unit names and plural forms, from the Products screen's words. */
  units: Dictionary["products"]["units"];
  sampleLabel: string;
};

/** How long typing has to pause before the search runs, so a real API isn't asked on every key. */
const SEARCH_DELAY_MS = 250;

const namesOf = (products: Product[]) =>
  Object.fromEntries(products.map((product) => [product.id, product.name]));

/**
 * The Sales screen: the shop's sales, newest first, 10 per page, with search (by product), a day
 * filter, a modal to record a sale and one to cancel a sale. Built the same way as the Products
 * screen (components/products/products-manager.tsx).
 *
 * All data goes through the sales API (lib/sales-api.ts), one page at a time. For now that's an
 * in-memory stand-in, so a reload goes back to the sample sales.
 */
export function SalesManager({ lang, seed, strings, units, sampleLabel }: SalesManagerProps) {
  const [api] = useState(() => createSampleSalesApi(seed));

  // `query` is what's in the search box; `search` is what the list was last fetched for.
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [dayFilter, setDayFilter] = useState<DayFilter>(ALL_DAYS);
  const [page, setPage] = useState(1);
  // The first page is worked out right away, so the list shows with the page instead of after a request.
  const [data, setData] = useState<SalePage>(() =>
    pageOfSales(seed.sales, { page: 1, search: "", day: ALL_DAYS }, namesOf(seed.products))
  );
  const [days, setDays] = useState<string[]>(() => daysWithSales(seed.sales));
  // Kept up to date after each sale, so the form shows what's in stock now.
  const [products, setProducts] = useState<Product[]>(seed.products);
  // Bumped after every sale or cancellation, to fetch the page, the days and the products again.
  const [version, setVersion] = useState(0);

  const [recordOpen, setRecordOpen] = useState(false);
  // The cancel confirmation. `cancelling` stays set while the modal animates closed, so its title doesn't blank.
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState<Sale>();

  // "Sale recorded: $12.50." and similar, announced to screen readers and shown above the list.
  const [message, setMessage] = useState("");
  const messageRef = useRef<HTMLParagraphElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const dayRef = useRef<HTMLSelectElement>(null);
  // After a sale is recorded or cancelled, focus goes to the message instead of back to the
  // button that opened the modal: that button may be gone (a cancelled sale has no Cancel button).
  const focusMessageNext = useRef(false);

  // Fetch the page whenever what's asked for changes. A slow answer to an old request is ignored.
  useEffect(() => {
    let stale = false;
    api.listSales({ page, search, day: dayFilter }).then((result) => {
      if (stale) return;
      setData(result);
      if (result.page !== page) setPage(result.page);
    });
    return () => {
      stale = true;
    };
  }, [api, page, search, dayFilter, version]);

  useEffect(() => {
    let stale = false;
    Promise.all([api.listDays(), api.listProducts()]).then(([nextDays, nextProducts]) => {
      if (stale) return;
      setDays(nextDays);
      setProducts(nextProducts);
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

  // As on the Products screen: on a slow phone someone can type or pick a day before React starts
  // listening, so read the boxes once when the page is ready and listen to them directly too.
  useEffect(() => {
    const searchBox = searchRef.current;
    const dayList = dayRef.current;
    if (!searchBox || !dayList) return;

    const syncSearch = () => setQuery(searchBox.value);
    const syncDay = () => {
      setDayFilter(dayList.value);
      setPage(1);
    };
    syncSearch();
    if (dayList.value !== ALL_DAYS) syncDay();
    searchBox.addEventListener("input", syncSearch);
    dayList.addEventListener("change", syncDay);
    return () => {
      searchBox.removeEventListener("input", syncSearch);
      dayList.removeEventListener("change", syncDay);
    };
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

  function goToPage(next: number) {
    setPage(next);
    // On a phone the Next button is far down; bring the top of the list back into view.
    const list = document.getElementById("sales");
    if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: "start" });
  }

  async function recordSale(items: NewSaleItem[]) {
    const sale = await api.recordSale(items, new Date().toISOString());
    setMessage(fill(strings.messages.recorded, { total: formatPrice(sale.total) }));

    // Show the page the new sale is on. If the search or day filter would hide it, clear them.
    let filters = { search: query, day: dayFilter };
    let salePage = await api.pageOf(sale.id, filters);
    if (salePage === null) {
      filters = { search: "", day: ALL_DAYS };
      salePage = await api.pageOf(sale.id, filters);
    }
    setQuery(filters.search);
    setSearch(filters.search);
    setDayFilter(filters.day);
    setPage(salePage ?? 1);
    setVersion((current) => current + 1);

    focusMessageNext.current = true;
    setRecordOpen(false);
  }

  async function confirmCancel(reason: string) {
    if (!cancelling) return;
    await api.cancelSale(cancelling.id, reason);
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
        <Button type="button" onClick={() => setRecordOpen(true)} className={mainButtonClass}>
          <Plus className="size-5" aria-hidden />
          {strings.record}
        </Button>
      </div>

      <Card id="sales" title={strings.listTitle} action={<SampleTag label={sampleLabel} />}>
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
          <SelectField
            ref={dayRef}
            label={strings.dayFilterLabel}
            name="dayFilter"
            value={dayFilter}
            onChange={(event) => changeDay(event.target.value)}
            options={[
              { value: ALL_DAYS, label: strings.allDays },
              ...days.map((day) => ({ value: day, label: formatDay(lang, day) })),
            ]}
          />
        </div>

        {/* Which sales are showing: "11–20 of 205 sales". Polite live region, as on the Products screen. */}
        <p aria-live="polite" className="text-sm text-muted-foreground tabular-nums" data-testid="sale-count">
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
            <EmptyState Icon={Receipt} title={strings.empty.title} line={strings.empty.line} />
            <Button type="button" variant="outline" onClick={() => setRecordOpen(true)} className={mainButtonClass}>
              {strings.record}
            </Button>
          </div>
        ) : data.total === 0 ? (
          <div className="flex flex-col items-start gap-4">
            <EmptyState Icon={SearchX} title={fill(strings.noMatch.title, { query: search.trim() })} line={strings.noMatch.line} />
            <Button type="button" variant="outline" onClick={clearSearch} className={mainButtonClass}>
              {strings.noMatch.button}
            </Button>
          </div>
        ) : (
          <>
            <SaleList
              lang={lang}
              sales={data.items}
              products={productInfo}
              strings={strings}
              units={units}
              onCancel={openCancel}
            />
            <Pagination page={data.page} pageCount={data.pageCount} onPageChange={goToPage} labels={strings.pagination} />
          </>
        )}
      </Card>

      <RecordSaleDialog
        open={recordOpen}
        onOpenChange={setRecordOpen}
        lang={lang}
        products={products}
        strings={strings}
        units={units}
        onSave={recordSale}
        onCloseAutoFocus={handleModalClosed}
      />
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
