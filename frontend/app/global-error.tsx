"use client"; // Error pages must be client components: they catch errors while the page runs.

import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { CircleAlert, RotateCw } from "lucide-react";

import type { Dictionary } from "@/lib/i18n";
import { getDirection, hasLocale, type Locale } from "@/lib/i18n-config";
import "./globals.css";

/*
 * The last resort: shown only if the root layout (app/[lang]/layout.tsx) itself fails, so it
 * replaces the whole document and has to bring its own <html>, <body> and styles. It can't
 * use the layout's fonts, words or theme, so it works them out here, as simply as possible.
 * Errors in ordinary pages never reach this; they go to the error.tsx files instead.
 *
 * Its words are loaded only when it's shown: importing the locale files directly would add
 * every whole dictionary to every page's JavaScript, for a page that almost never appears.
 */

type Words = Dictionary["errorPages"]["global"];

// Each language's words, fetched only when this page is shown.
const loaders: Record<Locale, () => Promise<{ default: Dictionary }>> = {
  en: () => import("@/locales/en.json"),
  ar: () => import("@/locales/ar.json"),
  fr: () => import("@/locales/fr.json"),
};

const noChanges = () => () => {};

/** Dark mode, as the theme toggle saved it or as the device prefers (like components/boot-script.tsx). */
function prefersDark() {
  try {
    const saved = localStorage.getItem("theme");
    return saved ? saved === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

export default function GlobalError({ error }: { error: unknown; retry: () => void }) {
  // The language is the first part of the address (/ar/..., /fr/...); anything else is English.
  const first = usePathname()?.split("/")[1] ?? "";
  const lang: Locale = hasLocale(first) ? first : "en";
  const [words, setWords] = useState<Words>();
  const dark = useSyncExternalStore(noChanges, prefersDark, () => false);

  useEffect(() => {
    console.error(error);
  }, [error]);

  useEffect(() => {
    const load = loaders[lang]();
    load.then((dictionary) => setWords(dictionary.default.errorPages.global)).catch(() => {});
  }, [lang]);

  return (
    <html lang={lang} dir={getDirection(lang)} className={dark ? "dark" : undefined}>
      <body className="grid min-h-dvh place-items-center bg-canvas px-4 py-8 text-ink">
        {words ? <title>{words.title}</title> : null}
        <main className="flex w-full max-w-md flex-col items-start gap-6">
          <span className="grid size-12 place-items-center rounded-lg bg-danger-soft text-danger-solid">
            <CircleAlert className="size-6" aria-hidden />
          </span>
          {words ? (
            <div className="flex flex-col gap-2">
              <h1 className="text-3xl font-semibold tracking-[-0.02em]">{words.title}</h1>
              <p className="text-base text-muted-foreground">{words.line}</p>
            </div>
          ) : null}
          {/* A full reload, not retry(): the layout that failed has to load again from scratch. */}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-13 w-full items-center justify-center gap-2 rounded-[8px] bg-primary px-6 text-base font-semibold text-primary-foreground hover:bg-primary/90 sm:w-auto"
          >
            <RotateCw className="size-5" aria-hidden />
            {/* If the words couldn't load (offline), the reload icon still works on its own. */}
            {words?.retry}
          </button>
        </main>
      </body>
    </html>
  );
}
