import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BusinessSettings } from "@/components/settings/business-settings";
import { SettingsSubpage } from "@/components/settings/settings-subpage";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/settings/business">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).settings.business.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/settings/business") },
  };
}

export default async function BusinessSettingsPage({ params }: PageProps<"/[lang]/settings/business">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);
  const { business } = dict.settings;

  return (
    <SettingsSubpage lang={lang} dict={dict} heading={business.title}>
      <BusinessSettings
        strings={business}
        saveFailed={dict.dataStatus.saveFailed}
        loadingLabel={dict.settings.loading}
        sample={
          USE_SAMPLE_DATA ? { name: dict.appNav.sampleShopName, description: business.sampleDescription, colour: "teal" } : null
        }
      />
    </SettingsSubpage>
  );
}
