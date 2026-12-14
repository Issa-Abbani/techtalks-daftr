import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CategoriesOverview } from "@/components/products/categories-overview";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { sampleProductData } from "@/lib/sample-products";

export async function generateMetadata({ params }: PageProps<"/[lang]/categories">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).products.categories.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/categories") },
  };
}

/**
 * The Categories page (the navbar's Categories tab): every category and how many products it
 * has, with adding, renaming and deleting (one or several). A category opens the Products page
 * filtered to it.
 *
 * Like the Products page, its data comes from the backend, or the sample shop in a sample build;
 * CategoriesOverview does the rest in the browser.
 */
export default async function CategoriesPage({ params }: PageProps<"/[lang]/categories">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <CategoriesOverview
        lang={lang}
        seed={USE_SAMPLE_DATA ? sampleProductData(dict) : { products: [], categories: [] }}
        strings={dict.products}
        countForms={dict.dashboard.products}
        sampleLabel={dict.dashboard.sampleData}
        undoLabel={dict.common.undo}
        dataStatus={dict.dataStatus}
      />
    </div>
  );
}
