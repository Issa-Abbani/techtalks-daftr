import type { Locale } from "@/lib/i18n-config";

/*
 * Number, money, time and plural formatting for the app, in one place so every screen agrees.
 * Arabic pages use Western digits (1, 2, 3), like the rest of the site.
 */

// Lebanese style: day before month in English, Levantine month names in Arabic, and French as in France.
const formatLocales: Record<Locale, string> = { en: "en-GB", ar: "ar-LB-u-nu-latn", fr: "fr-FR" };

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

const priceFormat = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/**
 * A single product's price, with cents only when it has them: "$30", "$2.50".
 * (formatMoney rounds to whole dollars, which suits totals but would turn $2.50 into "$3".)
 */
export function formatPrice(amount: number) {
  return Number.isInteger(amount) ? formatMoney(amount) : priceFormat.format(amount);
}

const quantityFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

/**
 * An amount with its unit, in the right plural form, with thousands separators:
 * "1,200 pcs", "2.5 kg", "قطعتان". Like plural(), but formats the number first.
 */
export function formatQuantity(lang: Locale, n: number, forms: PluralForms) {
  return fill(forms[new Intl.PluralRules(formatLocales[lang]).select(n)], { n: quantityFormat.format(n) });
}

/**
 * A calendar day, given as "2026-11-28": "Saturday 28 November" (long) or "Sat 28 Nov" (short).
 * Arabic has no short forms, so both read "السبت، 28 تشرين الثاني".
 */
export function formatDay(lang: Locale, day: string, style: "long" | "short" = "long") {
  const [year, month, date] = day.split("-").map(Number);
  return new Intl.DateTimeFormat(formatLocales[lang], {
    weekday: style,
    day: "numeric",
    month: style,
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, date)));
}

/** Just the day of the week, short, for narrow chart columns: "Sat" / "السبت" / "sam.". */
export function formatWeekday(lang: Locale, day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return new Intl.DateTimeFormat(formatLocales[lang], { weekday: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, date))
  );
}

/** A calendar date ("YYYY-MM-DD"), such as an expiry date: "18 Dec 2026" / "18 كانون الأول 2026". */
export function formatDate(lang: Locale, isoDate: string) {
  return new Intl.DateTimeFormat(formatLocales[lang], {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC", // the date as written, wherever the device is
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

/** A list the way the language writes it: "Tea, milk and sugar" / "شاي وحليب وسكر". */
export function formatList(lang: Locale, items: string[]) {
  return new Intl.ListFormat(formatLocales[lang], { type: "conjunction" }).format(items);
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
