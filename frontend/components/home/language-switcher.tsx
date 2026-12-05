"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Languages } from "lucide-react";

import { Button } from "@/components/ui/button";
import { localeNames, locales, type Locale } from "@/lib/i18n-config";
import { cn } from "@/lib/utils";

type LanguageSwitcherProps = {
  /** The language of the page we're on. */
  lang: Locale;
  /** Text for screen readers, e.g. "Switch language". */
  label: string;
  /**
   * Below 400px wide, show only the icon (the button still has its spoken name).
   * For tight spots like the app's top bar on small phones.
   */
  compact?: boolean;
  className?: string;
};

/**
 * A link to the same page in the other language: /en/login <-> /ar/login.
 * On an English page it says "العربية"; on an Arabic page it says "English".
 *
 * It's a client component because it needs the current address (`usePathname`),
 * which server components can't read.
 */
export function LanguageSwitcher({ lang, label, compact = false, className }: LanguageSwitcherProps) {
  // We only have two languages, so "the other one" is whichever isn't current.
  const otherLanguage = locales.find((locale) => locale !== lang) ?? lang;

  // Swap the language at the start of the address and keep the rest of it.
  const currentPath = usePathname() ?? `/${lang}`;
  const restOfPath = currentPath.replace(new RegExp(`^/${lang}(?=/|$)`), "");
  const href = `/${otherLanguage}${restOfPath}`;

  return (
    <Button variant="ghost" size="lg" className={cn("h-11 min-w-11 gap-2 px-3", className)} asChild>
      <Link
        href={href}
        hrefLang={otherLanguage}
        lang={otherLanguage}
        aria-label={label}
        title={label}
        data-testid="language-switcher"
      >
        <Languages />
        {/*
          The language name is written in that language on purpose ("العربية", not
          "Arabic"), so people who read it can find it. `data-i18n-ignore` tells our
          translation tests this is expected. `font-sans` makes it pick up the font
          for its own language (the link has lang="ar" or lang="en").
        */}
        <span data-i18n-ignore className={cn("font-sans", compact && "max-[399px]:sr-only")}>
          {localeNames[otherLanguage]}
        </span>
      </Link>
    </Button>
  );
}
