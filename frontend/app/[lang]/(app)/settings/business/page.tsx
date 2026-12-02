import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BusinessDetails } from "@/components/settings/business-details";
import { BusinessForm } from "@/components/settings/business-form";
import { SettingsSubpage } from "@/components/settings/settings-subpage";
import { getDictionary } from "@/lib/i18n";
import { hasLocale } from "@/lib/i18n-config";
import { settingsPath } from "@/lib/routes";

// Whether the person looking can change the business details. Roles come from the backend
// later (NJTH-18); until then everyone is treated as the owner. Set it to false to see the
// read-only view that staff without the right role will get.
const canEdit = true;

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/settings/business">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).settings.business.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: { en: "/en/settings/business", ar: "/ar/settings/business" } },
  };
}

export default async function BusinessSettingsPage({ params }: PageProps<"/[lang]/settings/business">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { settings, appNav } = getDictionary(lang);
  const { business } = settings;

  // Sample details until the backend can tell us which business this is.
  const details = { name: appNav.sampleShopName, description: business.sampleDescription, colour: "teal" };

  return (
    <SettingsSubpage backHref={settingsPath(lang)} backLabel={settings.back} heading={business.title}>
      {canEdit ? (
        <BusinessForm strings={business} {...details} />
      ) : (
        <BusinessDetails strings={business} {...details} />
      )}
    </SettingsSubpage>
  );
}
