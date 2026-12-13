"use client";

import { useSyncExternalStore } from "react";

import type { Locale } from "@/lib/i18n-config";
import { cn } from "@/lib/utils";

// Lebanese style: day before month in English ("Tuesday 24 November"), and in Arabic the
// Levantine month names with Western digits ("الثلاثاء، 24 تشرين الثاني"), and French as in France.
const dateLocales: Record<Locale, string> = { en: "en-GB", ar: "ar-LB-u-nu-latn", fr: "fr-FR" };

// Today's date never changes while the page is open, so there is nothing to subscribe to.
const subscribe = () => () => {};

/**
 * Today's date, read in the browser rather than on the server, so it is the shop owner's own day
 * (the server may be in another time zone) and the built page doesn't keep the day it was built.
 * While the page loads the line is empty but keeps its height, so nothing jumps.
 */
export function TodayDate({ lang, className }: { lang: Locale; className?: string }) {
  const today = useSyncExternalStore(
    subscribe,
    () =>
      new Intl.DateTimeFormat(dateLocales[lang], {
        weekday: "long",
        day: "numeric",
        month: "long",
      }).format(new Date()),
    // On the server there is no "today" yet.
    () => null
  );

  return <p className={cn("min-h-[18px]", className)}>{today}</p>;
}
