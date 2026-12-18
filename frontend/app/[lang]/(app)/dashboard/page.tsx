import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DashboardView } from "@/components/dashboard/dashboard-view";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";
import { sampleProductData } from "@/lib/sample-products";
import { sampleSales } from "@/lib/sample-sales";
import { sampleTeam } from "@/lib/sample-team";
import { EMPTY_TEAM } from "@/lib/team-api";

export async function generateMetadata({ params }: PageProps<"/[lang]/dashboard">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).dashboard.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/dashboard") },
  };
}

/**
 * The dashboard (the navbar's Home tab). Its numbers are the shop's own, loaded in the browser
 * (DashboardView); a sample build shows the sample shop's instead, from the start.
 */
export default async function DashboardPage({ params }: PageProps<"/[lang]/dashboard">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);

  return (
    <DashboardView
      lang={lang}
      seed={
        USE_SAMPLE_DATA
          ? { shop: sampleProductData(dict), sales: sampleSales, team: sampleTeam(dict), name: dict.settings.profile.sampleName }
          : { shop: { products: [], categories: [] }, sales: [], team: EMPTY_TEAM, name: null }
      }
      strings={dict.dashboard}
      statusWords={dict.stockStatus}
      saleWords={{
        item: dict.sales.item,
        unknownProduct: dict.sales.unknownProduct,
        count: dict.sales.count,
        cancelled: dict.sales.cancelled,
      }}
      units={dict.products.units}
      assistantLabel={dict.assistant.openLink}
      dataStatus={dict.dataStatus}
      loadingLabel={dict.dashboard.loading}
    />
  );
}
