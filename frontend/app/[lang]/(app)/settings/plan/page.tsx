import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PlanAndPayments } from "@/components/billing/plan-and-payments";
import { SettingsSubpage } from "@/components/settings/settings-subpage";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";
import { settingsPath } from "@/lib/routes";

export async function generateMetadata({ params }: PageProps<"/[lang]/settings/plan">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).billing.metaTitle,
    alternates: { languages: alternateLanguages("/settings/plan") },
  };
}

/** Settings > Plan and payments (owner only): the plan, until when it's paid, past payments. */
export default async function PlanSettingsPage({ params }: PageProps<"/[lang]/settings/plan">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);
  return (
    <SettingsSubpage backHref={settingsPath(lang)} backLabel={dict.settings.back} heading={dict.billing.title}>
      <PlanAndPayments lang={lang} strings={dict.billing} />
    </SettingsSubpage>
  );
}
