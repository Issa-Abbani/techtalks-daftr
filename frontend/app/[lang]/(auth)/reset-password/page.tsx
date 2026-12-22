import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { NewPasswordForm } from "@/components/auth/new-password-form";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/reset-password">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).auth.resetPassword.newPasswordMetaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/reset-password") },
  };
}

/** Where the link in the reset email lands (the backend's redirectTo): choose a new password. */
export default async function ResetPasswordPage({ params }: PageProps<"/[lang]/reset-password">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { fields, errors, resetPassword, passwordRules } = getDictionary(lang).auth;

  return (
    <>
      <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{resetPassword.newPasswordHeading}</h1>
      <NewPasswordForm
        lang={lang}
        strings={{
          newPasswordLabel: resetPassword.newPasswordLabel,
          newPasswordPlaceholder: resetPassword.newPasswordPlaceholder,
          showPassword: fields.showPassword,
          hidePassword: fields.hidePassword,
          passwordRequired: errors.passwordRequired,
          passwordWeak: errors.passwordWeak,
          passwordRules,
          submitNewPassword: resetPassword.submitNewPassword,
          done: resetPassword.done,
          backToLogin: resetPassword.backToLogin,
          linkInvalid: resetPassword.linkInvalid,
          newLink: resetPassword.newLink,
          requestFailed: errors.requestFailed,
        }}
      />
    </>
  );
}
