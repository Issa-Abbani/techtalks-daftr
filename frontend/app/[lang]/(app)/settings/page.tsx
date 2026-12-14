import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AdminSettingsLink } from "@/components/admin/admin-settings-link";
import { LogOutButton } from "@/components/settings/log-out-button";
import { SettingsList } from "@/components/settings/settings-list";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";
import { adminPath, businessSettingsPath, planSettingsPath, invitationsSettingsPath, profileSettingsPath, teamSettingsPath } from "@/lib/routes";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/settings">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const dict = getDictionary(lang);
  return {
    title: dict.settings.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/settings") },
  };
}

export default async function SettingsPage({ params }: PageProps<"/[lang]/settings">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { settings, admin, billing } = getDictionary(lang);

  return (
    // Settings is a column of forms, so it stays narrow even on wide screens.
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{settings.heading}</h1>
      <SettingsList
        links={[
          { href: profileSettingsPath(lang), ...settings.profile },
          { href: businessSettingsPath(lang), ...settings.business },
          { href: teamSettingsPath(lang), ...settings.team },
          { href: invitationsSettingsPath(lang), ...settings.invitations },
          { href: planSettingsPath(lang), title: billing.title, description: billing.description },
        ]}
      />
      <AdminSettingsLink link={{ href: adminPath(lang), title: admin.linkTitle, description: admin.linkDescription }} />
      <LogOutButton lang={lang} label={settings.logout} />
    </div>
  );
}
