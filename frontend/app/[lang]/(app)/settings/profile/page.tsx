import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProfileSettings } from "@/components/settings/profile-settings";
import { SettingsSubpage } from "@/components/settings/settings-subpage";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";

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
  const dict = getDictionary(lang);
  const { settings } = dict;
  const { profile } = settings;

  return (
    <SettingsSubpage lang={lang} dict={dict} heading={profile.title}>
      <ProfileSettings
        strings={profile}
        saveFailed={dict.dataStatus.saveFailed}
        loadingLabel={settings.loading}
        sample={USE_SAMPLE_DATA ? { name: profile.sampleName, email: profile.sampleEmail } : null}
      />
    </SettingsSubpage>
  );
}
