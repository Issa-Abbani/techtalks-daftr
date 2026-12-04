import type { Locale } from "@/lib/i18n-config";

/*
 * Number, money, time and plural formatting for the app, in one place so every screen agrees.
 * Arabic pages use Western digits (1, 2, 3), like the rest of the site.
 */

// Lebanese style: day before month in English, Levantine month names in Arabic.
const formatLocales: Record<Locale, string> = { en: "en-GB", ar: "ar-LB-u-nu-latn" };

/**
 * Puts values into a phrase from the locale files, so sentences are never glued together:
 * fill("{qty} left", { qty: 4 }) -> "4 left".
 */
export function fill(template: string, values: Record<string, string | number>) {
  return template.replace(/\{(\w+)\}/g, (placeholder, key: string) =>
    key in values ? String(values[key]) : placeholder
  );
}

/**
 * One phrase in every plural form a language needs. Arabic uses all six
 * (يوم واحد، يومان، 3 أيام، 11 يومًا ...); English only needs "one" and "other".
 */
export type PluralForms = Record<Intl.LDMLPluralRule, string>;

/** Picks the right plural form for n and puts n in it: "1 day", "3 days", "يومان". */
export function plural(lang: Locale, n: number, forms: PluralForms) {
  return fill(forms[new Intl.PluralRules(formatLocales[lang]).select(n)], { n });
}

const moneyFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

/** US dollars with thousands separators and no cents, the way Lebanese shops price: "$1,284". */
export function formatMoney(amount: number) {
  return moneyFormat.format(amount);
}

/** When numbers were true, in Lebanon's time zone: "4 Dec, 10:42" / "4 كانون الأول، 10:42". */
export function formatAsOf(lang: Locale, date: Date) {
  return new Intl.DateTimeFormat(formatLocales[lang], {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Asia/Beirut",
  }).format(date);
}
