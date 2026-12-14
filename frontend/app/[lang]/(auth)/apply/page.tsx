import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ApplyFlow } from "@/components/apply/apply-flow";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/apply">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).apply.metaTitle,
    alternates: { languages: alternateLanguages("/apply") },
    // Personal to the signed-in owner: nothing for search engines.
    robots: { index: false },
  };
}

// After sign-up, a new business lands here until a platform admin approves it.
export default async function ApplyPage({
  params,
}: PageProps<"/[lang]/apply">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);
  return (
    <ApplyFlow
      lang={lang}
      strings={dict.apply}
      logoutLabel={dict.apply.logout}
    />
  );
}
