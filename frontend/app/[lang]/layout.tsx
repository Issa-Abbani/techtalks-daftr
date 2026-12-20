import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ErrorTextProvider } from "@/components/app/error-text";
import { PageLoadingBar } from "@/components/app/page-loading-bar";
import { EmailLinkHandler } from "@/components/auth/email-link-handler";
import { BootScript } from "@/components/boot-script";
import { fontVariables } from "@/lib/fonts";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, getDirection, hasLocale, locales } from "@/lib/i18n-config";
import "../globals.css";

/*
 * The root layout: the <html> and <body> around every page.
 *
 * It lives inside the [lang] folder, so the language is part of the URL
 * (/en, /ar or /fr) and this layout knows which language to set up.
 */

/** Build a page for each language ahead of time: /en, /ar and /fr. */
export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

/** The page title and description that show in the browser tab and in search results. */
export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};

  const dict = getDictionary(lang);
  return {
    title: dict.meta.title,
    description: dict.meta.description,
    // Tells search engines the same page exists in the other languages.
    alternates: { languages: alternateLanguages() },
  };
}

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;

  // Any language we don't support (like /de) shows the 404 page.
  if (!hasLocale(lang)) notFound();

  const dict = getDictionary(lang);

  return (
    // `dir` flips the whole layout for Arabic (right to left).
    // `suppressHydrationWarning` is needed because BootScript adds classes to
    // <html> before React loads, which React would otherwise complain about.
    <html
      lang={lang}
      dir={getDirection(lang)}
      suppressHydrationWarning
      // Smooth scrolling is set in globals.css; this tells Next.js to switch it off while it
      // jumps to the top of a new page, so changing pages doesn't glide.
      data-scroll-behavior="smooth"
      className={`${fontVariables} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <BootScript />
        <PageLoadingBar />
        {/* Supabase's confirmation links land on the site with their result after the "#". */}
        <EmailLinkHandler lang={lang} strings={dict.emailLink} />
        {/* The words for the error pages, which can't be given the dictionary directly. */}
        <ErrorTextProvider
          value={{ lang, brand: dict.brand, switchLanguage: dict.nav.switchLanguage, text: dict.errorPages.error }}
        >
          {children}
        </ErrorTextProvider>
      </body>
    </html>
  );
}
