import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProductPageView } from "@/components/products/product-page-view";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale, locales } from "@/lib/i18n-config";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { sampleProductData } from "@/lib/sample-products";
import { sampleSales } from "@/lib/sample-sales";

/** Build the sample shop's product pages ahead of time; products added later are made when asked for. */
export function generateStaticParams() {
  return locales.flatMap((lang) => sampleProductData(getDictionary(lang)).products.map((product) => ({ lang, productId: product.id })));
}

export async function generateMetadata({ params }: PageProps<"/[lang]/products/[productId]">): Promise<Metadata> {
  const { lang, productId } = await params;
  if (!hasLocale(lang)) return {};
  const dict = getDictionary(lang);
  const product = sampleProductData(dict).products.find((candidate) => candidate.id === productId);
  return {
    title: product ? `${product.name} | ${dict.brand}` : dict.products.page.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages(`/products/${productId}`) },
  };
}

/**
 * One product's page, inside Products (its tab stays lit): sales, details and stock changes.
 * ProductPageView finds the product in the browser, so products added in this visit work too.
 */
export default async function ProductPage({ params }: PageProps<"/[lang]/products/[productId]">) {
  const { lang, productId } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <ProductPageView
        lang={lang}
        productId={productId}
        seed={USE_SAMPLE_DATA ? sampleProductData(dict) : { products: [], categories: [] }}
        sales={USE_SAMPLE_DATA ? sampleSales : []}
        strings={dict.products}
        stockStrings={dict.stock}
        statusWords={dict.stockStatus}
        dayForms={dict.dashboard.days}
        cancelledLabel={dict.sales.cancelled}
        common={dict.common}
        sampleLabel={dict.dashboard.sampleData}
        dataStatus={dict.dataStatus}
      />
    </div>
  );
}
