import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProductsManager } from "@/components/products/products-manager";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";
import { sampleProductData } from "@/lib/sample-products";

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
 * It starts from the sample shop (the dashboard's shop, plus more products) until the backend
 * has a products API; ProductsManager does the rest in the browser.
 */
export default async function ProductsPage({ params }: PageProps<"/[lang]/products">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <ProductsManager
        lang={lang}
        seed={sampleProductData(dict)}
        strings={dict.products}
        statusWords={dict.stockStatus}
        countForms={dict.dashboard.products}
        sampleLabel={dict.dashboard.sampleData}
        stockLinkLabel={dict.stock.link}
      />
    </div>
  );
}
