import { Check, ChevronDown } from "lucide-react";

import { NotFoundContent } from "@/components/app/error-screen";
import { Flag } from "@/components/flags/flag";
import { BOOT_SCRIPT } from "@/lib/boot-script";
import { fontVariables } from "@/lib/fonts";
import { getDictionary } from "@/lib/i18n";
import { getDirection, localeNames, locales, type Locale } from "@/lib/i18n-config";
import "./globals.css";

/*
 * The 404 page for any address that matches no page, like /en/more or /ar/typo
 * (Next.js "global-not-found", switched on in next.config.ts).
 *
 * Why not app/[lang]/not-found.tsx: our root layout sits inside [lang], and Next.js can't
 * build a not-found page there for addresses it has never seen; it sent its own plain English
 * page instead. This file is a whole document of its own, built once, with a real 404 status.
 *
 * Being built once, it can't know the language from the address in advance. So it holds the
 * page in every language, and a tiny script picks one from the address before anything is
 * drawn (globals.css hides the others). Without JavaScript the English one shows.
 */

/**
 * Runs before the page is drawn: the usual theme setup (lib/boot-script.ts), then the language
 * from the address (/ar/... is Arabic, /fr/... French) and the tab title in it, and the language
 * links pointed at this same address in their language, so a 404 stays a 404 there.
 * (The title is set here rather than with `metadata`, which would put the English one back.)
 */
const LANGUAGES = JSON.stringify(
  Object.fromEntries(
    locales.map((lang) => [lang, { dir: getDirection(lang), title: getDictionary(lang).errorPages.notFound.metaTitle }])
  )
);

const LANGUAGE_SCRIPT = `
(function () {
  var languages = ${LANGUAGES};
  var html = document.documentElement;
  var parts = location.pathname.split("/");
  var known = Object.prototype.hasOwnProperty.call(languages, parts[1]);
  var lang = known ? parts[1] : "en";
  html.lang = lang;
  html.dir = languages[lang].dir;
  document.title = languages[lang].title;

  var rest = known ? parts.slice(2).join("/") : parts.slice(1).join("/");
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
          <div key={lang} data-page-lang={lang} lang={lang} dir={getDirection(lang)}>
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
 * Looks like the site's language menu (components/home/language-switcher.tsx), but built from
 * <details>, so it opens without JavaScript: that one reads the address while rendering, which
 * this page can't (it's built once). The script above points each link at this address.
 */
function SwitchLanguage({ from, label }: { from: Locale; label: string }) {
  return (
    <details className="group relative -me-3">
      <summary
        aria-label={label}
        title={label}
        className="flex h-11 min-w-11 cursor-pointer list-none items-center gap-2 rounded-md px-3 text-sm font-medium hover:bg-muted [&::-webkit-details-marker]:hidden"
      >
        <Flag locale={from} />
        <span data-i18n-ignore className="font-sans">
          {localeNames[from]}
        </span>
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ul className="surface-float absolute end-0 top-12 z-50 flex min-w-48 flex-col rounded-lg border border-border bg-surface p-1">
        {locales.map((to) => (
          <li key={to}>
            <a
              href={`/${to}`}
              hrefLang={to}
              lang={to}
              data-switch-to={to}
              aria-current={to === from ? "true" : undefined}
              className="flex min-h-11 items-center gap-3 rounded-[8px] px-3 text-base font-medium text-ink hover:bg-primary-soft"
            >
              <Flag locale={to} />
              <span data-i18n-ignore className="flex-1 font-sans">
                {localeNames[to]}
              </span>
              {to === from ? <Check className="size-4 text-primary" aria-hidden /> : null}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}
