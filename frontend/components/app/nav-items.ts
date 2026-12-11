import { ChartColumn, CircleUser, House, Package, Tags, type LucideIcon } from "lucide-react";

import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { categoriesPath, dashboardPath, productsPath, salesPath, settingsPath } from "@/lib/routes";

/** The navbar's words, from the "appNav" part of the locale files. */
export type AppNavLabels = Dictionary["appNav"];

export type NavItem = {
  href: string;
  label: string;
  Icon: LucideIcon;
};

/**
 * The five destinations the phone tabs and the desktop rail both show, in the same order.
 * Account opens Settings (your profile and your business).
 */
export function mainNavItems(lang: Locale, labels: AppNavLabels): NavItem[] {
  return [
    { href: dashboardPath(lang), label: labels.home, Icon: House },
    { href: categoriesPath(lang), label: labels.categories, Icon: Tags },
    { href: productsPath(lang), label: labels.products, Icon: Package },
    { href: salesPath(lang), label: labels.sales, Icon: ChartColumn },
    { href: settingsPath(lang), label: labels.account, Icon: CircleUser },
  ];
}

/** True when `pathname` is the item's page or a page inside it, like /en/products/12 for Products. */
export function isCurrent(pathname: string, item: NavItem) {
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
