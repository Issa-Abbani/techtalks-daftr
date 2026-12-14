import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProductsManager } from "@/components/products/products-manager";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { sampleProductData } from "@/lib/sample-products";
import { sampleSales } from "@/lib/sample-sales";

export async function generateMetadata({ params }: PageProps<"/[lang]/products">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).products.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/products") },
  };
}

/**
 * The Products screen (the navbar's Products tab): what's on the shelves, 10 products per
 * page, with search, a category filter, and adding, editing and deleting products.
 *
 * Its products come from the backend (lib/products-api.ts), or from the sample shop in a sample
 * build (lib/data-source.ts); ProductsManager does the rest in the browser.
 */
export default async function ProductsPage({ params }: PageProps<"/[lang]/products">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <ProductsManager
        lang={lang}
        seed={USE_SAMPLE_DATA ? sampleProductData(dict) : { products: [], categories: [] }}
        strings={dict.products}
        statusWords={dict.stockStatus}
        countForms={dict.dashboard.products}
        sampleLabel={dict.dashboard.sampleData}
        stockLinkLabel={dict.stock.link}
        dataStatus={dict.dataStatus}
        // Each row's tiny chart: the product's sales over the last 7 days.
        sales={USE_SAMPLE_DATA ? sampleSales : []}
        dayForms={dict.dashboard.days}
        common={dict.common}
        attentionForms={dict.appNav.needAttention}
      />
    </div>
  );
}
