import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SalesManager } from "@/components/sales/sales-manager";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";
import { sampleProductData } from "@/lib/sample-products";
import { sampleSales } from "@/lib/sample-sales";
import { USE_SAMPLE_DATA } from "@/lib/data-source";

export async function generateMetadata({ params }: PageProps<"/[lang]/sales">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).sales.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/sales") },
  };
}

/**
 * The Sales screen (the navbar's Sales tab): every sale, newest first, 10 per page, with search,
 * a day filter, recording a sale and cancelling one.
 *
 * Its sales come from the backend (lib/sales-api.ts), or from the sample shop's sales (the same
 * ones the dashboard adds up) in a sample build; SalesManager does the rest in the browser.
 */
export default async function SalesPage({ params }: PageProps<"/[lang]/sales">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <SalesManager
        lang={lang}
        seed={USE_SAMPLE_DATA ? { sales: sampleSales, products: sampleProductData(dict).products } : { sales: [], products: [] }}
        strings={dict.sales}
        units={dict.products.units}
        sampleLabel={dict.dashboard.sampleData}
        dataStatus={dict.dataStatus}
      />
    </div>
  );
}
