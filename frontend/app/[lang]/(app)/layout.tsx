import { notFound } from "next/navigation";

import { AppRail } from "@/components/app/app-rail";
import { AppTabBar } from "@/components/app/app-tab-bar";
import { AppTopBar } from "@/components/app/app-top-bar";
import { SearchProvider } from "@/components/app/search-everywhere";
import { SessionGate } from "@/components/app/session-gate";
import { ShopName } from "@/components/app/shop-name";
import { SmoothScroll } from "@/components/app/smooth-scroll";
import { ToastProvider } from "@/components/app/toaster";
import { PlanBanner } from "@/components/billing/plan-banner";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { getDictionary } from "@/lib/i18n";
import { hasLocale } from "@/lib/i18n-config";
import {
  businessSettingsPath,
  categoriesPath,
  dashboardPath,
  invitationsSettingsPath,
  newSalePath,
  planSettingsPath,
  productsPath,
  profileSettingsPath,
  salesPath,
  settingsPath,
  stockPath,
  teamSettingsPath,
} from "@/lib/routes";
import { sampleProductData } from "@/lib/sample-products";

// Shared frame for the signed-in app pages: dashboard, products, settings and so on.
// The brackets in the folder name "(app)" make it a route group: it groups these pages
// under one layout without adding "/app" to the URL, so settings lives at /en/settings.
// <html> and <body> come from the root layout in app/[lang]/layout.tsx.
export default async function AppLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);
  const { appNav, billing, brand, common, nav, search, settings } = dict;
  const shop = USE_SAMPLE_DATA ? sampleProductData(dict) : { products: [], categories: [] };

  // What the search offers besides products and categories.
  const actions = [
    { label: dict.sales.record, href: newSalePath(lang) },
    { label: dict.products.add, href: `${productsPath(lang)}?new=1` },
    { label: dict.stock.record, href: `${stockPath(lang)}?new=1` },
  ];
  const pages = [
    { label: appNav.home, href: dashboardPath(lang) },
    { label: appNav.products, href: productsPath(lang) },
    { label: appNav.categories, href: categoriesPath(lang) },
    { label: dict.stock.heading, href: stockPath(lang) },
    { label: appNav.sales, href: salesPath(lang) },
    { label: settings.heading, href: settingsPath(lang) },
    { label: settings.profile.title, href: profileSettingsPath(lang) },
    { label: settings.business.title, href: businessSettingsPath(lang) },
    { label: settings.team.title, href: teamSettingsPath(lang) },
    { label: settings.invitations.title, href: invitationsSettingsPath(lang) },
    { label: billing.title, href: planSettingsPath(lang) },
  ];

  // Phones and tablets show the top bar and bottom tabs; from 1024px (lg) those hide and the
  // side rail shows instead, next to the page. Each component hides itself at the right size.
  return (
    <SearchProvider
      lang={lang}
      seed={shop}
      actions={actions}
      pages={pages}
      strings={search}
      scanner={dict.products.scanner}
      closeLabel={common.close}
    >
      <SessionGate lang={lang} />
      <div className="min-h-dvh bg-canvas lg:flex">
        <AppTopBar
          lang={lang}
          shopName={<ShopName sampleName={appNav.sampleShopName} />}
          switchLanguageLabel={nav.switchLanguage}
          toggleThemeLabel={nav.toggleTheme}
          searchStrings={search}
        />
        <AppRail
          lang={lang}
          labels={appNav}
          brand={brand}
          switchLanguageLabel={nav.switchLanguage}
          toggleThemeLabel={nav.toggleTheme}
          searchStrings={search}
          shop={shop}
        />
        {/* Below 1024px the bottom padding leaves room for the tabs (61px), their gesture-bar gap, and 24px.
            app-main: each page's sections rise in one after another (globals.css, "Motion in the signed-in app"). */}
        <main className="app-main flex min-w-0 flex-1 flex-col gap-6 px-4 pt-6 pb-[calc(85px+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:pb-6">
          {/* Small confirming notes ("Milk deleted. Undo") for every page here. */}
          <ToastProvider closeLabel={common.close}>
            <PlanBanner lang={lang} strings={billing} />
            {children}
          </ToastProvider>
        </main>
        <AppTabBar lang={lang} labels={appNav} shop={shop} />
        <SmoothScroll />
      </div>
    </SearchProvider>
  );
}
