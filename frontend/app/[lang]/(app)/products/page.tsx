import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProductsManager } from "@/components/products/products-manager";
import { getDictionary } from "@/lib/i18n";
import { hasLocale } from "@/lib/i18n-config";
import { sampleProductList } from "@/lib/sample-products";

export async function generateMetadata({ params }: PageProps<"/[lang]/products">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).products.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: { en: "/en/products", ar: "/ar/products" } },
  };
}

/**
 * The Products screen (the navbar's Products tab): what's on the shelves, with search,
 * a category filter, and adding, editing and deleting products.
 *
 * It starts from the sample products (the same shop as the dashboard) until the backend
 * sends the shop's real ones; ProductsManager does the rest in the browser.
 */
export default async function ProductsPage({ params }: PageProps<"/[lang]/products">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <ProductsManager
        lang={lang}
        initialProducts={sampleProductList(dict)}
        strings={dict.products}
        statusWords={dict.stockStatus}
        countForms={dict.dashboard.products}
        sampleLabel={dict.dashboard.sampleData}
      />
    </div>
  );
}
