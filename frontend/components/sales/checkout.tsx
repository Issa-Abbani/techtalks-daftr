"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { ChevronLeft, CircleCheck, ScanBarcode } from "lucide-react";

import { Card } from "@/components/app/card";
import { EmptyState } from "@/components/app/empty-state";
import { SampleTag } from "@/components/app/sample-tag";
import { TextField } from "@/components/auth/text-field";
import { TextLink, textLinkClassName } from "@/components/auth/text-link";
import { ProductFinder } from "@/components/sales/product-finder";
import { JS_ONLY_FORM } from "@/lib/early-entries";
import { SaleLineList } from "@/components/sales/sale-line-list";
import { Button } from "@/components/ui/button";
import { fill, formatPrice, formatQuantity, plural } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { parseAmount, type Product } from "@/lib/products";
import { salesPath } from "@/lib/routes";
import {
  SALE_LINE_FIELDS,
  addToSale,
  checkSaleTime,
  dateTimeValue,
  saleTotal,
  stepQuantity,
  validateSaleLines,
  type Sale,
  type SaleLineErrors,
  type SaleLineValues,
  type SaleTimeError,
} from "@/lib/sales";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { salesApiFor } from "@/lib/sales-api";
import { cn } from "@/lib/utils";

type CheckoutProps = {
  lang: Locale;
  /** The shop's sales and products to start with (sample data until the screens use the backend). */
  seed: { sales: Sale[]; products: Product[] };
  strings: Dictionary["sales"];
  scanner: Dictionary["products"]["scanner"];
  units: Dictionary["products"]["units"];
  sampleLabel: string;
  dataStatus: Dictionary["dataStatus"];
};

/** "Now" until someone picks another time (for a sale written down later). */
type SaleTime = { mode: "now" } | { mode: "chosen"; value: string; latest: string };

/**
 * The New sale page, built like a shop till: scan or search at the top, one short row per product,
 * and the total with the Record sale button always in reach (stuck above the tabs on phones,
 * beside the list from 1024px). After a sale is recorded it empties, ready for the next customer.
 *
 * What it sends is what the database's record_sale takes: each product's id, quantity and price,
 * and the time. Where the sale happened, who made it and what each unit cost the shop are filled
 * in by the backend.
 */
export function Checkout({ lang, seed, strings, scanner, units, sampleLabel, dataStatus }: CheckoutProps) {
  const t = strings.checkout;
  const [api] = useState(() => salesApiFor(seed, lang));
  const [lines, setLines] = useState<SaleLineValues[]>([]);
  // The lines as of the last change, for handlers that run before React re-renders (two quick scans).
  const latestLines = useRef<SaleLineValues[]>([]);
  // The products in the sale, by id: names, units and stock for the rows.
  const [inSale, setInSale] = useState<Map<string, Product>>(() => new Map());
  const [errors, setErrors] = useState<Record<string, SaleLineErrors>>({});
  const [emptyError, setEmptyError] = useState(false);
  const [time, setTime] = useState<SaleTime>({ mode: "now" });
  const [timeError, setTimeError] = useState<SaleTimeError | null>(null);
  const [added, setAdded] = useState("");
  const [recorded, setRecorded] = useState("");
  // A save or search that failed (offline, server down). The till keeps its lines, to try again.
  const [problem, setProblem] = useState("");
  // The finder's search, with a failure shown here rather than as "no product found".
  const [findProducts] = useState(() => async (search: string) => {
    try {
      const found = await api.findProducts(search);
      setProblem("");
      return found;
    } catch {
      setProblem(dataStatus.loadFailed);
      return [];
    }
  });

  const finderRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLInputElement>(null);
  const changeTimeRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // Ignores a second tap on Record sale while the first is still saving.
  const saving = useRef(false);

  // A shop computer with a USB scanner can scan as soon as the page opens. Touch screens skip
  // this, so the phone's keyboard doesn't jump up over the page.
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) finderRef.current?.focus();
  }, []);

  function updateLines(next: SaleLineValues[]) {
    latestLines.current = next;
    setLines(next);
  }

  function clearErrors(productId: string, fields: string[]) {
    setErrors((current) => {
      const lineErrors = { ...current[productId] };
      for (const field of fields) delete lineErrors[field as keyof SaleLineErrors];
      return { ...current, [productId]: lineErrors };
    });
  }

  function add(product: Product) {
    const next = addToSale(latestLines.current, product);
    updateLines(next);
    setInSale((current) => new Map(current).set(product.id, product));
    clearErrors(product.id, ["quantity"]);
    setEmptyError(false);
    setRecorded(""); // a new sale has started

    const line = next.find((candidate) => candidate.productId === product.id)!;
    const quantity = parseAmount(line.quantity);
    setAdded(
      fill(t.added, {
        product: product.name,
        quantity: quantity === null ? line.quantity : formatQuantity(lang, quantity, units[product.unit].amount),
      })
    );
  }

  function change(productId: string, patch: Partial<SaleLineValues>) {
    updateLines(latestLines.current.map((line) => (line.productId === productId ? { ...line, ...patch } : line)));
    // An error goes away as soon as its field changes.
    clearErrors(productId, Object.keys(patch));
    setAdded(""); // "This sale has 1 pc." would no longer be true
  }

  function step(productId: string, by: 1 | -1) {
    const line = latestLines.current.find((candidate) => candidate.productId === productId);
    if (line) change(productId, { quantity: stepQuantity(line.quantity, by) });
  }

  function remove(productId: string) {
    updateLines(latestLines.current.filter((line) => line.productId !== productId));
    setErrors((current) => {
      const next = { ...current };
      delete next[productId];
      return next;
    });
    setAdded("");
    // Back to the box, ready for the next product (the row and its button are gone).
    finderRef.current?.focus();
  }

  function chooseTime() {
    const now = dateTimeValue(new Date());
    flushSync(() => setTime({ mode: "chosen", value: now, latest: now }));
    timeRef.current?.focus();
  }

  function resetTime() {
    flushSync(() => {
      setTime({ mode: "now" });
      setTimeError(null);
    });
    changeTimeRef.current?.focus();
  }

  // The running total: only lines whose numbers make sense count.
  const total = saleTotal(
    lines.flatMap((line) => {
      const quantity = parseAmount(line.quantity);
      const unitPrice = parseAmount(line.unitPrice);
      return quantity !== null && unitPrice !== null ? [{ quantity, unitPrice }] : [];
    })
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const current = latestLines.current;

    if (current.length === 0) {
      // Show the error first, so a screen reader hears it when focus lands on the box.
      flushSync(() => setEmptyError(true));
      finderRef.current?.focus();
      return;
    }

    const checked = validateSaleLines(current, [...inSale.values()]);
    const timeCheck = time.mode === "chosen" ? checkSaleTime(time.value, new Date()) : null;
    const lineErrors = checked.errors
      ? Object.fromEntries(current.map((line, index) => [line.productId, checked.errors[index]]))
      : null;
    const badTime = timeCheck !== null && timeCheck.error !== null ? timeCheck.error : null;

    if (lineErrors || badTime) {
      flushSync(() => {
        setErrors(lineErrors ?? {});
        setTimeError(badTime);
      });
      // Focus the first problem on the page: the rows come before the time.
      for (const line of current) {
        const field = SALE_LINE_FIELDS.find((name) => lineErrors?.[line.productId]?.[name]);
        if (field) {
          formRef.current?.querySelector<HTMLElement>(`[data-line="${CSS.escape(line.productId)}"] [name="${field}"]`)?.focus();
          return;
        }
      }
      timeRef.current?.focus();
      return;
    }
    if (checked.errors) return; // (already handled above; tells TypeScript the items are there)

    saving.current = true;
    setProblem("");
    try {
      const soldAt = timeCheck && timeCheck.error === null ? timeCheck.soldAt : new Date().toISOString();
      const sale = await api.recordSale(checked.items, soldAt);
      // Empty the till for the next customer.
      updateLines([]);
      setInSale(new Map());
      setErrors({});
      setTime({ mode: "now" });
      setTimeError(null);
      setAdded("");
      setRecorded(fill(strings.messages.recorded, { total: formatPrice(sale.total) }));
      finderRef.current?.focus();
    } catch {
      setProblem(dataStatus.saveFailed);
    } finally {
      saving.current = false;
    }
  }

  return (
    <>
      <div className="flex flex-col items-start gap-2">
        {/* -ms-1 lines the arrow's drawing up with the heading's first letter. */}
        <TextLink href={salesPath(lang)} className="-ms-1 gap-1">
          {/* Arrows point the other way in Arabic. */}
          <ChevronLeft className="size-5 rtl:-scale-x-100" aria-hidden />
          {t.back}
        </TextLink>
        <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{t.heading}</h1>
        <p className="max-w-prose text-base text-muted-foreground">{t.subheading}</p>
      </div>

      {/* Always in the page, so screen readers notice when the message appears in it. */}
      <div role="status">
        {recorded ? (
          <p className="flex items-start gap-2 rounded-[8px] bg-success-soft p-3 text-base font-medium text-success">
            <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
            {recorded}
          </p>
        ) : null}
        {problem ? (
          <p className="flex items-start gap-2 rounded-[8px] bg-danger-soft p-3 text-base font-medium text-danger">
            {problem}
          </p>
        ) : null}
      </div>

      <form
        ref={formRef}
        method="post"
        // Before the page has started, a scanner's Enter must not submit (and reload) the sale.
        {...JS_ONLY_FORM}
        noValidate
        onSubmit={handleSubmit}
        className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start"
      >
        <div className="flex min-w-0 flex-col gap-6">
          <ProductFinder
            lang={lang}
            inputRef={finderRef}
            findProducts={findProducts}
            onPick={add}
            saleError={emptyError ? t.errors.saleEmpty : undefined}
            status={added}
            strings={t}
            scanner={scanner}
            units={units}
            closeLabel={strings.close}
          />

          <Card id="sale-lines" title={t.listTitle} action={USE_SAMPLE_DATA ? <SampleTag label={sampleLabel} /> : undefined}>
            {lines.length === 0 ? (
              <EmptyState Icon={ScanBarcode} title={t.empty.title} line={t.empty.line} />
            ) : (
              <SaleLineList
                lang={lang}
                lines={lines}
                products={inSale}
                errors={errors}
                strings={t}
                units={units}
                onChange={change}
                onStep={step}
                onRemove={remove}
              />
            )}

            {/* When it was sold: now, unless it's being written down later. */}
            <div className="border-t border-border pt-3">
              {time.mode === "now" ? (
                <div className="flex flex-wrap items-center justify-between gap-x-3">
                  <p className="text-base text-ink">{t.timeNow}</p>
                  <button ref={changeTimeRef} type="button" onClick={chooseTime} className={textLinkClassName}>
                    {t.changeTime}
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-4">
                  <div className="sm:w-72">
                    <TextField
                      ref={timeRef}
                      type="datetime-local"
                      label={t.timeLabel}
                      name="soldAt"
                      value={time.value}
                      max={time.latest}
                      onChange={(event) => {
                        setTime({ ...time, value: event.target.value });
                        setTimeError(null);
                      }}
                      hint={t.timeHint}
                      error={timeError ? t.errors[timeError] : undefined}
                    />
                  </div>
                  {/* sm:mt-7 lines the link up with the field, below its label. */}
                  <button type="button" onClick={resetTime} className={cn(textLinkClassName, "self-start sm:mt-7")}>
                    {t.useNow}
                  </button>
                </div>
              )}
            </div>
          </Card>
        </div>

        {/* The total and the page's one main button. Phones and tablets: a bar stuck just above the
            tabs (61px), edge to edge. From 1024px: a card beside the list that stays in view. */}
        <div className="sticky bottom-[calc(61px+env(safe-area-inset-bottom))] z-10 -mx-4 border-t border-border bg-surface px-4 py-3 sm:-mx-6 sm:px-6 lg:top-6 lg:bottom-auto lg:mx-0 lg:rounded-lg lg:border lg:p-6">
          <div className="flex items-center gap-4 lg:flex-col lg:items-stretch">
            {/* Read out politely as it changes. */}
            <p aria-live="polite" className="flex flex-col">
              <span className="flex flex-wrap gap-x-2 text-sm text-muted-foreground">
                <span className="font-medium text-ink">{t.totalLabel}</span>
                <span>{plural(lang, lines.length, t.productCount)}</span>
              </span>
              <span dir="ltr" data-testid="sale-total" className="text-2xl font-semibold tabular-nums text-ink lg:text-4xl rtl:text-end">
                {formatPrice(total)}
              </span>
            </p>
            <Button
              type="submit"
              // Narrower side padding on phones, so a longer label (French) still fits beside the total.
              className="h-13 flex-1 rounded-[8px] px-3 text-base font-semibold focus-visible:outline-solid focus-visible:ring-0 sm:px-6 lg:flex-none"
            >
              {t.submit}
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}
