import { notFound } from "next/navigation";

import { AppRail } from "@/components/app/app-rail";
import { AppTabBar } from "@/components/app/app-tab-bar";
import { PlanBanner } from "@/components/billing/plan-banner";
import { AppTopBar } from "@/components/app/app-top-bar";
import { SessionGate } from "@/components/app/session-gate";
import { ShopName } from "@/components/app/shop-name";
import { getDictionary } from "@/lib/i18n";
import { hasLocale } from "@/lib/i18n-config";

// Shared frame for the signed-in app pages: dashboard, products, settings and so on.
// The brackets in the folder name "(app)" make it a route group: it groups these pages
// under one layout without adding "/app" to the URL, so settings lives at /en/settings.
// <html> and <body> come from the root layout in app/[lang]/layout.tsx.
export default async function AppLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { appNav, brand, nav, billing } = getDictionary(lang);

  // Phones and tablets show the top bar and bottom tabs; from 1024px (lg) those hide and the
  // side rail shows instead, next to the page. Each component hides itself at the right size.
  return (
    <div className="min-h-dvh bg-canvas lg:flex">
      <SessionGate lang={lang} />
      <AppTopBar
        lang={lang}
        shopName={<ShopName sampleName={appNav.sampleShopName} />}
        switchLanguageLabel={nav.switchLanguage}
        toggleThemeLabel={nav.toggleTheme}
      />
      <AppRail
        lang={lang}
        labels={appNav}
        brand={brand}
        switchLanguageLabel={nav.switchLanguage}
        toggleThemeLabel={nav.toggleTheme}
      />
      {/* Below 1024px the bottom padding leaves room for the tabs (61px), their gesture-bar gap, and 24px. */}
      <main className="flex min-w-0 flex-1 flex-col gap-6 px-4 pt-6 pb-[calc(85px+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:pb-6">
        <PlanBanner lang={lang} strings={billing} />
        {children}
      </main>
      <AppTabBar lang={lang} labels={appNav} />
    </div>
  );
}
