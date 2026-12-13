import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { JoinForm } from "@/components/auth/join-form";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";

export async function generateMetadata({ params }: PageProps<"/[lang]/join">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).join.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/join") },
  };
}

/**
 * Accepting an invitation to join a team: invite links (/signup?invite=<token>, made by the
 * backend) come here, see proxy.ts. JoinForm reads the token and checks it in the browser.
 */
export default async function JoinPage({ params }: PageProps<"/[lang]/join">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);
  return <JoinForm lang={lang} strings={dict.join} auth={dict.auth} />;
}
