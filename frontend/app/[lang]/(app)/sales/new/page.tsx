import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Checkout } from "@/components/sales/checkout";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";
import { sampleProductData } from "@/lib/sample-products";
import { sampleSales } from "@/lib/sample-sales";

export async function generateMetadata({ params }: PageProps<"/[lang]/sales/new">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).sales.checkout.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/sales/new") },
  };
}

/**
 * The New sale page (the Sales page's "Record sale" button): the shop's till. Scan or search
 * each product, check the quantities and prices, then record the sale.
 *
 * Like the Sales page, it starts from the sample shop's sales and products until the screens
 * use the backend; Checkout does the rest in the browser.
 */
export default async function NewSalePage({ params }: PageProps<"/[lang]/sales/new">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <Checkout
        lang={lang}
        seed={{ sales: sampleSales, products: sampleProductData(dict).products }}
        strings={dict.sales}
        scanner={dict.products.scanner}
        units={dict.products.units}
        sampleLabel={dict.dashboard.sampleData}
      />
    </div>
  );
}
