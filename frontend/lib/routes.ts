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
