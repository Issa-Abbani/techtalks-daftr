import type { Locale } from "@/lib/i18n-config";

/*
 * Addresses of the site's pages, in one place so links don't each spell them out.
 * Every address starts with the language, so following a link keeps the visitor
 * in the language they're reading.
 */

/** The log in page, e.g. "/ar/login". */
export function loginPath(lang: Locale) {
  return `/${lang}/login`;
}

/** The sign up page, e.g. "/en/signup". */
export function signupPath(lang: Locale) {
  return `/${lang}/signup`;
}

/** Choose a new password, where the reset email's link lands, e.g. "/en/reset-password". */
export function resetPasswordPath(lang: Locale) {
  return `/${lang}/reset-password`;
}

/** The application form and its status (before a business is approved), e.g. "/en/apply". */
export function applyPath(lang: Locale) {
  return `/${lang}/apply`;
}

/** The God dashboard, for platform admins only, e.g. "/en/admin". */
export function adminPath(lang: Locale) {
  return `/${lang}/admin`;
}

// Pages inside the signed-in app (the (app) folder).

/** The AI assistant, e.g. "/en/assistant". */
export function assistantPath(lang: Locale) {
  return `/${lang}/assistant`;
}

/** The dashboard, which the navbar's "Home" tab opens, e.g. "/en/dashboard". */
export function dashboardPath(lang: Locale) {
  return `/${lang}/dashboard`;
}

/** The products list, e.g. "/en/products". */
export function productsPath(lang: Locale) {
  return `/${lang}/products`;
}

/** The Categories page, the navbar's tab above Products, e.g. "/en/categories". */
export function categoriesPath(lang: Locale) {
  return `/${lang}/categories`;
}

/** The products in one category: the Products page with its filter set, e.g. "/en/products?category=dairy". */
export function productsInCategoryPath(lang: Locale, categoryId: string) {
  return `/${lang}/products?category=${encodeURIComponent(categoryId)}`;
}

/** The products that are low, out of stock, expired or about to expire: "/en/products?show=attention". */
export function productsNeedingAttentionPath(lang: Locale) {
  return `${productsPath(lang)}?show=attention`;
}

/** One product's own page (its sales, details and stock changes), e.g. "/en/products/milk". */
export function productPath(lang: Locale, productId: string) {
  return `/${lang}/products/${encodeURIComponent(productId)}`;
}

/** The Stock changes form open on a product, ready to record a delivery of `quantity`. */
export function restockPath(lang: Locale, productId: string, quantity: number) {
  return `${stockPath(lang)}?product=${encodeURIComponent(productId)}&quantity=${quantity}`;
}

/** The New sale page with a product already added. */
export function sellPath(lang: Locale, productId: string) {
  return `${newSalePath(lang)}?product=${encodeURIComponent(productId)}`;
}

/** One day's sales: the Sales page with its day filter set ("2026-12-04"). */
export function salesOnDayPath(lang: Locale, day: string) {
  return `${salesPath(lang)}?day=${day}`;
}

/** Stock changes (deliveries, waste, shelf counts), inside Products: "/en/products/stock". */
export function stockPath(lang: Locale) {
  return `/${lang}/products/stock`;
}

/** Sales, e.g. "/en/sales". */
export function salesPath(lang: Locale) {
  return `/${lang}/sales`;
}

/** The checkout where a sale is rung up, e.g. "/en/sales/new". */
export function newSalePath(lang: Locale) {
  return `/${lang}/sales/new`;
}

/** Settings, which the Account tab opens, e.g. "/en/settings". */
export function settingsPath(lang: Locale) {
  return `/${lang}/settings`;
}

/** Settings > Your profile, e.g. "/en/settings/profile". */
export function profileSettingsPath(lang: Locale) {
  return `/${lang}/settings/profile`;
}

/** Settings > Your business, e.g. "/en/settings/business". */
export function businessSettingsPath(lang: Locale) {
  return `/${lang}/settings/business`;
}

/** Settings > Team (people, invitations and roles), e.g. "/en/settings/team". */
export function teamSettingsPath(lang: Locale) {
  return `/${lang}/settings/team`;
}

/** Settings > Plan and payments (owner only), e.g. "/en/settings/plan". */
export function planSettingsPath(lang: Locale) {
  return `/${lang}/settings/plan`;
}

/** Settings > Invitations (invite people, send their links, cancel), e.g. "/en/settings/invitations". */
export function invitationsSettingsPath(lang: Locale) {
  return `/${lang}/settings/invitations`;
}
