import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SettingsSubpage } from "@/components/settings/settings-subpage";
import { TeamManager } from "@/components/team/team-manager";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";
import { settingsPath } from "@/lib/routes";
import { sampleTeam } from "@/lib/sample-team";

export async function generateMetadata({ params }: PageProps<"/[lang]/settings/team">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).team.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/settings/team") },
  };
}

/**
 * Settings > Team: the people in the business, open invitations and roles.
 * It starts from a sample team until the page is connected to the backend's team endpoints.
 */
export default async function TeamSettingsPage({ params }: PageProps<"/[lang]/settings/team">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);

  return (
    <SettingsSubpage backHref={settingsPath(lang)} backLabel={dict.settings.back} heading={dict.settings.team.title}>
      <TeamManager
        lang={lang}
        seed={sampleTeam(dict)}
        business={dict.appNav.sampleShopName}
        strings={dict.team}
        closeLabel={dict.products.close}
        sampleLabel={dict.dashboard.sampleData}
      />
    </SettingsSubpage>
  );
}
