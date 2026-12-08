"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";

/*
 * The words the error pages need, in the page's language.
 *
 * Next.js gives error pages (error.tsx) only the error, so they can't be handed the dictionary
 * like other pages. The root layout puts these words here instead, and the error pages read
 * them with useErrorText(). It's only this small part of the
 * dictionary, so every page carries just a few extra lines.
 */

export type ErrorText = {
  lang: Locale;
  brand: string;
  switchLanguage: string;
  text: Dictionary["errorPages"]["error"];
};

const ErrorTextContext = createContext<ErrorText | null>(null);

export function ErrorTextProvider({ value, children }: { value: ErrorText; children: ReactNode }) {
  return <ErrorTextContext value={value}>{children}</ErrorTextContext>;
}

export function useErrorText() {
  const text = useContext(ErrorTextContext);
  if (!text) throw new Error("useErrorText() must be used inside <ErrorTextProvider> (app/[lang]/layout.tsx)");
  return text;
}
