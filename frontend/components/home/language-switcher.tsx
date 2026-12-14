"use client";

import { useState, type MouseEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";

import { Flag } from "@/components/flags/flag";
import { Button } from "@/components/ui/button";
import { localeNames, locales, type Locale } from "@/lib/i18n-config";
import { cn } from "@/lib/utils";

/** The longest a language change waits for the new page before showing whatever is there. */
const SWITCH_TIMEOUT_MS = 4000;

/**
 * Opens `href`, the same page in `locale`, inside the app (no reload), and:
 *
 * - Keeps the classes on <html>. React writes <html>'s attributes afresh for the new language,
 *   which drops the ones added in the browser: "dark" (the theme) and "js". They go back as soon
 *   as <html lang> changes, before the new page is drawn.
 * - Fades from one language to the other: a View Transition, like the theme toggle's. The
 *   browser keeps a picture of the old page; once the new one is in place the old picture fades
 *   and blurs out and the new one fades in, rising a little (the blur hides the layout flipping
 *   sides for Arabic). Browsers without View Transitions, and people who asked their device for
 *   reduced motion, just see the new page.
 */
function useSwitchLanguage() {
  const router = useRouter();
  return (event: MouseEvent<HTMLAnchorElement>, href: string, locale: Locale) => {
    // A new tab or window (Ctrl/Cmd/Shift-click, middle click) is left to the browser.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();

    const html = document.documentElement;
    const classes = [...html.classList];
    const newPageShown = new Promise<void>((resolve) => {
      const done = () => {
        observer.disconnect();
        clearTimeout(timer);
        html.classList.add(...classes);
        resolve();
      };
      const observer = new MutationObserver(() => {
        if (html.lang === locale) done();
      });
      observer.observe(html, { attributes: true, attributeFilter: ["lang"] });
      // Never leave the page frozen: if the new one is slow, carry on with whatever is there.
      const timer = setTimeout(done, SWITCH_TIMEOUT_MS);
    });

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduceMotion) {
      router.push(href);
      return;
    }

    const transition = document.startViewTransition(() => {
      router.push(href);
      return newPageShown;
    });
    transition.ready
      .then(() => {
        html.animate(
          { opacity: [1, 0], filter: ["blur(0)", "blur(6px)"] },
          { duration: 220, easing: "ease-in", fill: "both", pseudoElement: "::view-transition-old(root)" }
        );
        html.animate(
          { opacity: [0, 1], filter: ["blur(6px)", "blur(0)"], transform: ["translateY(8px)", "none"] },
          { duration: 320, delay: 60, easing: "ease-out", fill: "both", pseudoElement: "::view-transition-new(root)" }
        );
      })
      .catch(() => {
        // The browser skipped the animation (e.g. another one started): the language still changed.
      });
  };
}

type LanguageSwitcherProps = {
  /** The language of the page we're on. */
  lang: Locale;
  /** Text for screen readers, e.g. "Switch language". */
  label: string;
  /**
   * Below 400px wide, show only the flag (the button still has its spoken name).
   * For tight spots like the app's top bar on small phones.
   */
  compact?: boolean;
  /** Show only the flag at every width, e.g. in the homepage's busy header. The menu names every language. */
  flagOnly?: boolean;
  /** Which way the menu lines up with the button: "end" (default) or "start". */
  align?: "start" | "end";
  className?: string;
};

/**
 * The language menu: a button with the current language's flag and name, opening a list of every
 * language, each a link to this same page in that language (/en/login -> /fr/login). Flags: the
 * United States for English, Lebanon for Arabic, France for French.
 *
 * Changing language plays a short fade (useSwitchLanguage above), unless the visitor asked for
 * less motion. It's a client component because it needs the current address.
 */
export function LanguageSwitcher({ lang, label, compact = false, flagOnly = false, align = "end", className }: LanguageSwitcherProps) {
  const switchLanguage = useSwitchLanguage();
  const [open, setOpen] = useState(false);
  // Swap the language at the start of the address and keep the rest of it. Any language is
  // taken off, not just `lang`: during a change this menu briefly sees the new page's address.
  const currentPath = usePathname() ?? `/${lang}`;
  const restOfPath = currentPath.replace(new RegExp(`^/(${locales.join("|")})(?=/|$)`), "");

  return (
    <DropdownMenu.Root modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger asChild>
        <Button
          variant="ghost"
          size="lg"
          aria-label={label}
          title={label}
          data-testid="language-switcher"
          className={cn("h-11 min-w-11 gap-2 px-3", className)}
        >
          <Flag locale={lang} />
          {/*
            The language name is written in that language on purpose ("العربية", not "Arabic"),
            so people who read it can find it. `data-i18n-ignore` tells our translation tests
            this is expected; `lang` makes it use that language's font.
          */}
          <span data-i18n-ignore lang={lang} className={cn("font-sans", compact && "max-[399px]:sr-only", flagOnly && "sr-only")}>
            {localeNames[lang]}
          </span>
          <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={6}
          collisionPadding={8}
          // It opens with a short zoom but closes at once: choosing a language changes the page
          // straight away, and a menu still fading out would be left behind on the old page.
          className="surface-float z-50 min-w-48 rounded-lg border border-border bg-surface p-1 text-ink motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95"
        >
          {locales.map((locale) => {
            const current = locale === lang;
            return (
              <DropdownMenu.Item key={locale} asChild>
                <Link
                  href={`/${locale}${restOfPath}`}
                  hrefLang={locale}
                  lang={locale}
                  aria-current={current ? "true" : undefined}
                  onClick={(event) => {
                    // Close straight away: the page fades to the new language without the menu on top.
                    setOpen(false);
                    if (!current) switchLanguage(event, `/${locale}${restOfPath}`, locale);
                  }}
                  data-testid={`language-option-${locale}`}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-3 rounded-[8px] px-3 text-base outline-none data-[highlighted]:bg-primary-soft",
                    current ? "font-semibold" : "font-medium"
                  )}
                >
                  <Flag locale={locale} />
                  <span data-i18n-ignore className="flex-1 font-sans">
                    {localeNames[locale]}
                  </span>
                  {current ? <Check className="size-4 text-primary" aria-hidden /> : null}
                </Link>
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
