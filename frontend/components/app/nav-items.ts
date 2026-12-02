import { ChartColumn, House, Package, type LucideIcon } from "lucide-react";

import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { dashboardPath, productsPath, salesPath } from "@/lib/routes";

/** The navbar's words, from the "appNav" part of the locale files. */
export type AppNavLabels = Dictionary["appNav"];

export type NavItem = {
  href: string;
  label: string;
  Icon: LucideIcon;
  /** Other pages where this item also counts as the current one, e.g. settings sits under More. */
  currentOn?: string[];
};

/**
 * The destinations the phone tabs and the desktop rail both show, in Ledger's order.
 * Each adds its own last item: More on phones, Account on the rail.
 */
export function mainNavItems(lang: Locale, labels: AppNavLabels): NavItem[] {
  return [
    { href: dashboardPath(lang), label: labels.home, Icon: House },
    { href: productsPath(lang), label: labels.products, Icon: Package },
    { href: salesPath(lang), label: labels.sales, Icon: ChartColumn },
  ];
}

/** True when `pathname` is the item's page or a page inside it, like /en/products/12 for Products. */
export function isCurrent(pathname: string, item: NavItem) {
  return [item.href, ...(item.currentOn ?? [])].some(
    (path) => pathname === path || pathname.startsWith(`${path}/`)
  );
}
