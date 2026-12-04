import Link from "next/link";
import { CircleUser } from "lucide-react";

import { TodayDate } from "@/components/app/today-date";
import { LanguageSwitcher } from "@/components/home/language-switcher";
import { ThemeToggle } from "@/components/home/theme-toggle";
import type { Locale } from "@/lib/i18n-config";
import { settingsPath } from "@/lib/routes";

type AppTopBarProps = {
  lang: Locale;
  /** The shop's name. A sample for now, until sign-in tells us the real one. */
  shopName: string;
  /** Screen-reader name of the account button, e.g. "Account". */
  accountLabel: string;
  /** Screen-reader name of the language switcher, e.g. "Switch language". */
  switchLanguageLabel: string;
  /** Screen-reader name of the light/dark button, e.g. "Toggle light and dark mode". */
  toggleThemeLabel: string;
};

/**
 * Ledger AppNav top bar, phones and tablets only (hidden from 1024px, where the side rail takes over).
 * No logo or slogan: the owner knows where they are, so it shows their shop and today's date,
 * the language switcher (it keeps you on the same page), the light/dark button, and one account
 * button that opens settings. The shop name shortens with "..." when space runs out, so the bar
 * always stays one row.
 */
export function AppTopBar({ lang, shopName, accountLabel, switchLanguageLabel, toggleThemeLabel }: AppTopBarProps) {
  return (
    <header className="flex min-h-14 items-center gap-2 border-b border-border bg-surface ps-4 pe-2 lg:hidden">
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="truncate text-[17px]/[22px] font-semibold text-ink">{shopName}</p>
        <TodayDate lang={lang} className="truncate text-[13px]/[18px] text-muted-foreground" />
      </div>
      <LanguageSwitcher lang={lang} label={switchLanguageLabel} compact className="shrink-0" />
      <ThemeToggle label={toggleThemeLabel} />
      <Link
        href={settingsPath(lang)}
        aria-label={accountLabel}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-[8px] text-ink hover:bg-primary-soft active:bg-primary-soft"
      >
        <CircleUser className="size-6" aria-hidden />
      </Link>
    </header>
  );
}
