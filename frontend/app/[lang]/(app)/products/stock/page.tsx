import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { StockManager } from "@/components/stock/stock-manager";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { sampleProductData } from "@/lib/sample-products";

export async function generateMetadata({ params }: PageProps<"/[lang]/products/stock">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).stock.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/products/stock") },
  };
}

/**
 * Stock changes, inside Products (the Products tab stays lit): deliveries, waste and shelf
 * counts, each changing a product's stock, and their history.
 *
 * Like the Products page, it asks the backend in the browser (StockManager), or starts from the
 * sample shop in a sample build (lib/data-source.ts).
 */
export default async function StockPage({ params }: PageProps<"/[lang]/products/stock">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <StockManager
        lang={lang}
        seed={USE_SAMPLE_DATA ? sampleProductData(dict) : { products: [], categories: [] }}
        strings={dict.stock}
        productStrings={dict.products}
        common={dict.common}
        sampleLabel={dict.dashboard.sampleData}
        dataStatus={dict.dataStatus}
      />
    </div>
  );
}
