import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProfileForm } from "@/components/settings/profile-form";
import { SettingsSubpage } from "@/components/settings/settings-subpage";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";
import { settingsPath } from "@/lib/routes";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/settings/profile">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).settings.profile.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/settings/profile") },
  };
}

export default async function ProfileSettingsPage({ params }: PageProps<"/[lang]/settings/profile">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { settings } = getDictionary(lang);
  const { profile } = settings;

  return (
    <SettingsSubpage backHref={settingsPath(lang)} backLabel={settings.back} heading={profile.title}>
      {/* Sample name and email until the backend can tell us who is logged in. */}
      <ProfileForm strings={profile} name={profile.sampleName} email={profile.sampleEmail} />
    </SettingsSubpage>
  );
}
