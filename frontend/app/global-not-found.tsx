import { Languages } from "lucide-react";

import { NotFoundContent } from "@/components/app/error-screen";
import { Button } from "@/components/ui/button";
import { BOOT_SCRIPT } from "@/lib/boot-script";
import { fontVariables } from "@/lib/fonts";
import { getDictionary } from "@/lib/i18n";
import { localeNames, locales, type Locale } from "@/lib/i18n-config";
import "./globals.css";

/*
 * The 404 page for any address that matches no page, like /en/sales or /ar/typo
 * (Next.js "global-not-found", switched on in next.config.ts).
 *
 * Why not app/[lang]/not-found.tsx: our root layout sits inside [lang], and Next.js can't
 * build a not-found page there for addresses it has never seen; it sent its own plain English
 * page instead. This file is a whole document of its own, built once, with a real 404 status.
 *
 * Being built once, it can't know the language from the address in advance. So it holds the
 * page in both languages, and a tiny script picks one from the address before anything is
 * drawn (globals.css hides the other). Without JavaScript the English one shows.
 */

/**
 * Runs before the page is drawn: the usual theme setup (lib/boot-script.ts), then the language
 * from the address (/ar/... is Arabic) and the tab title in it, and the language links pointed at
 * this same address in the other language, so a 404 stays a 404 there.
 * (The title is set here rather than with `metadata`, which would put the English one back.)
 */
const LANGUAGE_SCRIPT = `
(function () {
  var html = document.documentElement;
  var parts = location.pathname.split("/");
  var lang = parts[1] === "ar" ? "ar" : "en";
  html.lang = lang;
  html.dir = lang === "ar" ? "rtl" : "ltr";
  document.title = ${JSON.stringify({ en: getDictionary("en").errorPages.notFound.metaTitle, ar: getDictionary("ar").errorPages.notFound.metaTitle })}[lang];

  var rest = parts[1] === "en" || parts[1] === "ar" ? parts.slice(2).join("/") : parts.slice(1).join("/");
  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("a[data-switch-to]").forEach(function (link) {
      link.href = "/" + link.getAttribute("data-switch-to") + (rest ? "/" + rest : "");
    });
  });
})();
`;

export default function GlobalNotFound() {
  return (
    // The script above changes lang and dir before React loads, hence suppressHydrationWarning.
    <html lang="en" dir="ltr" suppressHydrationWarning className={`${fontVariables} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT + LANGUAGE_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        {locales.map((lang) => (
          <div key={lang} data-page-lang={lang} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
            <NotFoundContent
              lang={lang}
              text={getDictionary(lang).errorPages.notFound}
              brand={getDictionary(lang).brand}
              switcher={<SwitchLanguage from={lang} label={getDictionary(lang).nav.switchLanguage} />}
            />
          </div>
        ))}
      </body>
    </html>
  );
}

/**
 * Looks like the site's language switcher (components/home/language-switcher.tsx), but as a
 * plain link: that one reads the address while rendering, which this page can't (it's built
 * once). The script above sets the address.
 */
function SwitchLanguage({ from, label }: { from: Locale; label: string }) {
  const to = locales.find((lang) => lang !== from) as Locale;
  return (
    <Button variant="ghost" size="lg" className="-me-3 h-11 min-w-11 gap-2 px-3" asChild>
      <a href={`/${to}`} hrefLang={to} lang={to} data-switch-to={to} aria-label={label} title={label}>
        <Languages />
        <span data-i18n-ignore className="font-sans">
          {localeNames[to]}
        </span>
      </a>
    </Button>
  );
}
