import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SettingsSubpage } from "@/components/settings/settings-subpage";
import { InvitationsManager } from "@/components/team/invitations-manager";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";
import { settingsPath } from "@/lib/routes";
import { sampleTeam } from "@/lib/sample-team";

export async function generateMetadata({ params }: PageProps<"/[lang]/settings/invitations">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).team.invitations.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/settings/invitations") },
  };
}

/**
 * Settings > Invitations: invite people and send them their link to join, and manage the open
 * invitations. Starts from the sample team until the page is connected to the backend.
 */
export default async function InvitationsSettingsPage({ params }: PageProps<"/[lang]/settings/invitations">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);

  return (
    <SettingsSubpage backHref={settingsPath(lang)} backLabel={dict.settings.back} heading={dict.settings.invitations.title}>
      <InvitationsManager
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
