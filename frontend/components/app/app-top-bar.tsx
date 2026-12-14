import type { ReactNode } from "react";

import { HidingHeader } from "@/components/app/hiding-header";
import { SearchButton } from "@/components/app/search-everywhere";
import { TodayDate } from "@/components/app/today-date";
import { LanguageSwitcher } from "@/components/home/language-switcher";
import { ThemeToggle } from "@/components/home/theme-toggle";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";

type AppTopBarProps = {
  lang: Locale;
  /** The shop's name (components/app/shop-name.tsx). */
  shopName: ReactNode;
  /** Screen-reader name of the language switcher, e.g. "Switch language". */
  switchLanguageLabel: string;
  /** Screen-reader name of the light/dark button, e.g. "Toggle light and dark mode". */
  toggleThemeLabel: string;
  searchStrings: Dictionary["search"];
};

/**
 * Ledger AppNav top bar, phones and tablets only (hidden from 1024px, where the side rail takes over).
 * No logo or slogan: the owner knows where they are, so it shows their shop and today's date,
 * then the search for everything, the language switcher (it keeps you on the same page) and the light/dark button. Account
 * is the last bottom tab. The shop name shortens with "..." when space runs out, so the bar
 * always stays one row. It slides away while you read down the page (HidingHeader).
 */
export function AppTopBar({ lang, shopName, switchLanguageLabel, toggleThemeLabel, searchStrings }: AppTopBarProps) {
  return (
    <HidingHeader className="flex min-h-14 items-center gap-1 border-b border-border bg-surface ps-4 pe-2">
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="truncate text-[17px]/[22px] font-semibold text-ink">{shopName}</p>
        <TodayDate lang={lang} className="truncate text-[13px]/[18px] text-muted-foreground" />
      </div>
      <SearchButton strings={searchStrings} compact />
      <LanguageSwitcher lang={lang} label={switchLanguageLabel} compact className="shrink-0" />
      <ThemeToggle label={toggleThemeLabel} />
    </HidingHeader>
  );
}
