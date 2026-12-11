"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Ellipsis } from "lucide-react";

import { isCurrent, mainNavItems, type AppNavLabels, type NavItem } from "@/components/app/nav-items";
import type { Locale } from "@/lib/i18n-config";
import { morePath, settingsPath } from "@/lib/routes";
import { cn } from "@/lib/utils";

/**
 * Ledger AppNav bottom tabs, phones and tablets only (hidden from 1024px, where the side rail takes over).
 * Always the same five tabs, each an icon over a word. The current one is teal with a soft pill
 * behind its icon, and screen readers hear it as the current page.
 *
 * It's a Client Component ("use client") because it reads the address bar with usePathname,
 * which only works in the browser.
 */
export function AppTabBar({ lang, labels }: { lang: Locale; labels: AppNavLabels }) {
  const pathname = usePathname();
  const tabs: NavItem[] = [
    ...mainNavItems(lang, labels),
    // Settings, help and log out live under More, so More stays lit on the settings page.
    { href: morePath(lang), label: labels.more, Icon: Ellipsis, currentOn: [settingsPath(lang)] },
  ];

  return (
    <nav
      aria-label={labels.label}
      // The bottom padding keeps the tabs above the phone's gesture bar.
      className="fixed inset-x-0 bottom-0 grid grid-cols-5 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {tabs.map((tab) => {
        const { href, label, Icon } = tab;
        const current = isCurrent(pathname, tab);
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? "page" : undefined}
            className={cn(
              // The focus outline is drawn just inside the tab: outside it would fall off the bottom of the screen.
              // Under 320px (folding phones) five tabs are 56px each: tighter letters keep "Categories" inside.
              "flex min-h-15 flex-col items-center justify-center gap-0.5 px-1 text-center text-xs focus-visible:-outline-offset-3 max-[319px]:tracking-tighter",
              current ? "font-semibold text-primary" : "font-medium text-muted-foreground"
            )}
          >
            <span className={cn("grid h-7.5 w-14 place-items-center rounded-full", current && "bg-primary-soft")}>
              <Icon className="size-6" aria-hidden />
            </span>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
