"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleUser } from "lucide-react";

import { isCurrent, mainNavItems, type AppNavLabels, type NavItem } from "@/components/app/nav-items";
import { LanguageSwitcher } from "@/components/home/language-switcher";
import { Logo } from "@/components/home/logo";
import { ThemeToggle } from "@/components/home/theme-toggle";
import type { Locale } from "@/lib/i18n-config";
import { dashboardPath, settingsPath } from "@/lib/routes";
import { cn } from "@/lib/utils";

type AppRailProps = {
  lang: Locale;
  labels: AppNavLabels;
  /** "Daftr" or "دفتر", for the logo. */
  brand: string;
  /** Screen-reader name of the language switcher, e.g. "Switch language". */
  switchLanguageLabel: string;
  /** Screen-reader name of the light/dark button, e.g. "Toggle light and dark mode". */
  toggleThemeLabel: string;
};

/**
 * Ledger AppNav side rail, from 1024px up (phones and tablets get the top bar and bottom tabs instead).
 * Logo at the top, then the same destinations as the tabs, with Account last instead of More.
 * The language switcher and the light/dark button sit at the bottom, out of the way of the destinations.
 * It stays in place while the page scrolls, and sits on the right in Arabic.
 */
export function AppRail({ lang, labels, brand, switchLanguageLabel, toggleThemeLabel }: AppRailProps) {
  const pathname = usePathname();
  const items: NavItem[] = [
    ...mainNavItems(lang, labels),
    { href: settingsPath(lang), label: labels.account, Icon: CircleUser },
  ];

  return (
    <nav
      aria-label={labels.label}
      className="sticky top-0 hidden h-dvh w-58 shrink-0 flex-col gap-1 overflow-y-auto border-e border-border bg-surface px-3 py-4 lg:flex"
    >
      <div className="px-3 pt-1 pb-4">
        <Logo name={brand} href={dashboardPath(lang)} />
      </div>
      {items.map((item) => {
        const { href, label, Icon } = item;
        const current = isCurrent(pathname, item);
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? "page" : undefined}
            className={cn(
              "flex min-h-11 items-center gap-3 rounded-[8px] px-3 hover:bg-primary-soft",
              current ? "bg-primary-soft font-semibold text-primary" : "font-medium text-ink"
            )}
          >
            <Icon className="size-5 shrink-0" aria-hidden />
            {label}
          </Link>
        );
      })}
      {/* mt-auto pushes these to the bottom of the rail. */}
      <div className="mt-auto flex items-center justify-between gap-1 pt-4">
        <LanguageSwitcher lang={lang} label={switchLanguageLabel} className="min-w-0 flex-1 justify-start" />
        <ThemeToggle label={toggleThemeLabel} />
      </div>
    </nav>
  );
}
