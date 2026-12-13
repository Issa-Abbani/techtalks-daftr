import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { VerifyEmailForm } from "@/components/auth/verify-email-form";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/verify-email">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const dict = getDictionary(lang);
  return {
    title: dict.auth.verifyEmail.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/verify-email") },
  };
}

export default async function VerifyEmailPage({ params }: PageProps<"/[lang]/verify-email">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { errors, verifyEmail } = getDictionary(lang).auth;

  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{verifyEmail.heading}</h1>
        <p className="text-base text-muted-foreground">{verifyEmail.subheading}</p>
      </div>
      <VerifyEmailForm
        lang={lang}
        strings={{
          codeLabel: verifyEmail.codeLabel,
          digitLabels: verifyEmail.digitLabels,
          submit: verifyEmail.submit,
          codeIncomplete: errors.codeIncomplete,
          codeInvalid: errors.codeInvalid,
          requestFailed: errors.requestFailed,
          resendPrompt: verifyEmail.resendPrompt,
          resendButton: verifyEmail.resendButton,
          resent: verifyEmail.resent,
          tooSoon: errors.tooSoon,
        }}
      />
    </>
  );
}
