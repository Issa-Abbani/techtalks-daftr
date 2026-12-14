"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { PackageX, Pencil, Plus } from "lucide-react";

import { Breadcrumbs } from "@/components/app/breadcrumbs";
import { mainButtonClass } from "@/components/app/button-styles";
import { Card } from "@/components/app/card";
import { EmptyState } from "@/components/app/empty-state";
import { LoadFailed } from "@/components/app/load-failed";
import { SampleTag } from "@/components/app/sample-tag";
import { SkeletonRows } from "@/components/app/skeleton";
import { StatusBadge } from "@/components/app/status-badge";
import { useToast } from "@/components/app/toaster";
import { TextLink } from "@/components/auth/text-link";
import { ProductFormDialog } from "@/components/products/product-form-dialog";
import { ProductStats } from "@/components/products/product-stats";
import { StockChangeDialog } from "@/components/stock/stock-change-dialog";
import { StockChangeRow } from "@/components/stock/stock-change-row";
import { Button } from "@/components/ui/button";
import { fill, formatDate, formatPrice, formatQuantity } from "@/lib/format";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { canSeeCosts, useMe } from "@/lib/me";
import { productStatus, sortByName, todayIso, type Category, type Product, type ProductDetails } from "@/lib/products";
import { lastDelivery, pageOfStockChanges, productsApiFor, type SampleShop } from "@/lib/products-api";
import { productsPath, stockPath } from "@/lib/routes";
import { sampleAsOf } from "@/lib/sample-dashboard";
import type { Sale } from "@/lib/sales";
import { salesApiFor, shopNow } from "@/lib/sales-api";
import { ALL_TYPES, type NewStockChange, type StockChange } from "@/lib/stock";
import { cn } from "@/lib/utils";

/** How many of the product's latest stock changes show here; the rest are on the Stock changes page. */
const RECENT_CHANGES = 5;

type ProductPageViewProps = {
  lang: Locale;
  productId: string;
  /** The sample shop and its sales, for sample builds (lib/data-source.ts). Real builds pass empty lists and ask the backend. */
  seed: SampleShop;
  sales: Sale[];
  strings: Dictionary["products"];
  stockStrings: Dictionary["stock"];
  statusWords: Dictionary["stockStatus"];
  dayForms: Dictionary["dashboard"]["days"];
  cancelledLabel: string;
  common: Dictionary["common"];
  sampleLabel: string;
  dataStatus: Dictionary["dataStatus"];
};

const noChanges = () => () => {};

/**
 * One product's own page (/products/milk): its sales over the dashboard's 7 days, its details,
 * and its latest stock changes, with Edit and Record a stock change. Opened from its Sales
 * button, a chart on the dashboard, or a shared link. It shares the shop with the Products page
 * (productsApiFor), so changes on one show on the other.
 */
export function ProductPageView(props: ProductPageViewProps) {
  const { lang, productId, seed, sales, strings, stockStrings, statusWords, common, sampleLabel, dataStatus } = props;
  const text = strings.page;
  const [api] = useState(() => productsApiFor(seed, lang));
  const [salesApi] = useState(() => salesApiFor({ sales, products: seed.products }, lang));
  const today = useSyncExternalStore(noChanges, () => todayIso(shopNow()), () => todayIso(sampleAsOf));
  // The first render works from the seed, so the page shows with its address instead of after a request.
  const [product, setProduct] = useState<Product | undefined>(() => seed.products.find((candidate) => candidate.id === productId));
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const me = useMe(!USE_SAMPLE_DATA);
  // Only the owner sees and sets what products cost (the sample shop has no staff).
  const showCost = USE_SAMPLE_DATA || (me !== null && canSeeCosts(me));
  const [categories, setCategories] = useState<Category[]>(() => sortByName(seed.categories, lang));
  const [changes, setChanges] = useState<StockChange[]>(
    () => pageOfStockChanges(seed.stockChanges ?? [], seed.products, { page: 1, search: "", type: ALL_TYPES, productId }).items
  );
  const [version, setVersion] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [stockOpen, setStockOpen] = useState(false);
  const toast = useToast();

  useEffect(() => {
    let stale = false;
    const load = async () => {
      const [products, nextCategories] = await Promise.all([api.listAllProducts(), api.listCategories()]);
      const found = products.find((candidate) => candidate.id === productId);
      const history = found ? await api.listStockChanges({ page: 1, search: "", type: ALL_TYPES, productId }) : null;
      if (stale) return;
      setProduct(found);
      setCategories(nextCategories);
      setChanges(history?.items ?? []);
      setLoaded(true);
      setLoadFailed(false);
    };
    load().catch(() => {
      if (!stale) setLoadFailed(true);
    });
    return () => {
      stale = true;
    };
  }, [api, productId, version]);

  const breadcrumbs = (current: string) => (
    <Breadcrumbs label={common.breadcrumb} items={[{ label: strings.heading, href: productsPath(lang) }]} current={current} />
  );

  if (!product) {
    // A product added in this visit isn't in the seed: say it's gone only once the shop has answered.
    if (!loaded) {
      return (
        <>
          {breadcrumbs("…")}
          {loadFailed ? (
            <LoadFailed strings={dataStatus} onRetry={() => setVersion((current) => current + 1)} />
          ) : (
            <SkeletonRows count={4} label={strings.loading} />
          )}
        </>
      );
    }
    return (
      <>
        {breadcrumbs(text.goneTitle)}
        <Card id="product-gone" title={text.goneTitle}>
          <EmptyState Icon={PackageX} title={text.goneTitle} line={text.goneLine} />
          <Button asChild variant="outline" className={cn(mainButtonClass, "self-start")}>
            <Link href={productsPath(lang)}>{text.goneButton}</Link>
          </Button>
        </Card>
      </>
    );
  }

  const row = { ...product, status: productStatus(product, today) };
  const amount = (n: number) => formatQuantity(lang, n, strings.units[product.unit].amount);
  const category = categories.find((candidate) => candidate.id === product.categoryId)?.name ?? strings.noCategory;

  async function saveProduct(details: ProductDetails) {
    const result = await api.saveProduct(details, productId);
    setVersion((current) => current + 1);
    if (!result.ok) return result.error;
    setFormOpen(false);
    toast({ text: fill(strings.messages.saved, { product: result.product.name }) });
  }

  async function recordChange(change: NewStockChange) {
    const result = await api.adjustStock(change);
    setVersion((current) => current + 1);
    if (!result.ok) return result;
    setStockOpen(false);
    toast({
      text: fill(stockStrings.saved, {
        product: result.product.name,
        quantity: formatQuantity(lang, result.product.quantity, strings.units[result.product.unit].amount),
      }),
    });
    return result;
  }

  // Barcodes read left to right even on the Arabic page.
  const facts = [
    { label: text.price, value: <span dir="ltr">{formatPrice(product.unitPrice)}</span> },
    ...(product.unitCost === null ? [] : [{ label: text.cost, value: <span dir="ltr">{formatPrice(product.unitCost)}</span> }]),
    { label: text.reorder, value: product.reorderLevel === null ? text.none : amount(product.reorderLevel) },
    { label: text.expiry, value: product.expiresOn ? formatDate(lang, product.expiresOn) : text.none },
    { label: text.barcode, value: product.sku ? <span dir="ltr">{product.sku}</span> : text.none },
  ];

  return (
    <>
      <div className="flex flex-col gap-4">
        {breadcrumbs(product.name)}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex min-w-0 flex-col items-start gap-2">
            <h1 className="text-3xl font-semibold tracking-[-0.02em] break-words text-ink">{product.name}</h1>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={row.status} label={statusWords[row.status]} />
              <span className="text-base text-muted-foreground">
                {category} · {fill(strings.stats.inStock, { quantity: amount(product.quantity) })}
              </span>
            </div>
          </div>
          {/* Recording stock is the everyday job here, so it's the main button. */}
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            {/* Wraps on narrow phones, where the French label doesn't fit on one line. */}
            <Button
              type="button"
              onClick={() => setStockOpen(true)}
              className={cn(mainButtonClass, "h-auto min-h-13 py-2 whitespace-normal")}
            >
              <Plus className="size-5" aria-hidden />
              {text.restock}
            </Button>
            <Button type="button" variant="outline" onClick={() => setFormOpen(true)} className={mainButtonClass}>
              <Pencil className="size-5" aria-hidden />
              {text.edit}
            </Button>
          </div>
        </div>
      </div>

      {/* One column until 1280px; from there the sales beside the details and stock changes. */}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card id="product-sales" title={text.sales} action={USE_SAMPLE_DATA ? <SampleTag label={sampleLabel} /> : undefined}>
          <ProductStats
            lang={lang}
            product={row}
            salesApi={salesApi}
            showCost={showCost}
            dataStatus={dataStatus}
            strings={strings}
            dayForms={props.dayForms}
            cancelledLabel={props.cancelledLabel}
          />
        </Card>
        <div className="flex flex-col gap-6">
          <Card id="product-facts" title={text.facts}>
            <dl className="flex flex-col divide-y divide-border">
              {facts.map((fact) => (
                <div key={fact.label} className="flex items-baseline justify-between gap-3 py-2 text-base">
                  <dt className="text-muted-foreground">{fact.label}</dt>
                  <dd className="text-end font-medium break-words text-ink tabular-nums">{fact.value}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card id="product-stock" title={text.stockTitle}>
            {changes.length === 0 ? (
              <p className="text-base text-muted-foreground">{text.noStock}</p>
            ) : (
              <ul data-stagger className="flex flex-col divide-y divide-border" data-testid="product-stock">
                {changes.slice(0, RECENT_CHANGES).map((change) => (
                  <StockChangeRow key={change.id} lang={lang} change={change} product={product} strings={stockStrings} units={strings.units} />
                ))}
              </ul>
            )}
            <TextLink href={`${stockPath(lang)}?q=${encodeURIComponent(product.name)}`} className="self-start">
              {text.stockAll}
            </TextLink>
          </Card>
        </div>
      </div>

      <ProductFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        product={product}
        categories={categories}
        strings={strings}
        onSave={saveProduct}
        onNewBarcode={() => api.newBarcode()}
        showCost={showCost}
        saveFailedText={dataStatus.saveFailed}
        onSuggestPrice={api.suggestPrice}
        draftStrings={common.draft}
      />
      <StockChangeDialog
        open={stockOpen}
        onOpenChange={setStockOpen}
        start={{ productId: product.id, quantity: "" }}
        lang={lang}
        products={[product]}
        strings={stockStrings}
        units={strings.units}
        closeLabel={strings.close}
        onSave={recordChange}
        onLastDelivery={(id) => lastDelivery(api, id)}
        draftStrings={common.draft}
      />
    </>
  );
}
