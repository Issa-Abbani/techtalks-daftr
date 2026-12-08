"use client";

import { useEffect } from "react";
import Link from "next/link";
import { CircleAlert, RotateCw } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { ErrorScreen } from "@/components/app/error-screen";
import { useErrorText } from "@/components/app/error-text";
import { LanguageSwitcher } from "@/components/home/language-switcher";
import { Button } from "@/components/ui/button";
import { dashboardPath } from "@/lib/routes";

/*
 * The "Something went wrong" page, shown inside the root layout in the page's language
 * (app/[lang]/error.tsx and app/[lang]/(app)/error.tsx).
 */

type ErrorViewProps = {
  /** What was thrown. Errors from the server arrive with a `digest` that matches the server logs. */
  error: unknown;
  /** Loads the page again; the problem may have been brief (a dropped connection, say). */
  retry: () => void;
  /** Inside the app: no logo bar (the navbar is there), and the way out is the dashboard. */
  inApp?: boolean;
};

/** "Something went wrong", with Try again, a way out, and the error code to report if there is one. */
export function ErrorView({ error, retry, inApp }: ErrorViewProps) {
  const { lang, brand, switchLanguage, text } = useErrorText();
  // In production, server errors only carry this code, never the message (it might hold private details).
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : undefined;

  useEffect(() => {
    // Shows in the browser console; an error reporting service would be called here too.
    console.error(error);
  }, [error]);

  return (
    <>
      <title>{text.metaTitle}</title>
      <ErrorScreen
        header={
          inApp
            ? undefined
            : { lang, brand, switcher: <LanguageSwitcher lang={lang} label={switchLanguage} className="-me-3" /> }
        }
        Icon={CircleAlert}
        title={text.title}
        line={text.line}
        actions={
          <>
            <Button type="button" onClick={() => retry()} className={mainButtonClass}>
              <RotateCw className="size-5" aria-hidden />
              {text.retry}
            </Button>
            <Button asChild variant="outline" className={mainButtonClass}>
              {inApp ? <Link href={dashboardPath(lang)}>{text.dashboard}</Link> : <Link href={`/${lang}`}>{text.home}</Link>}
            </Button>
          </>
        }
        footnote={
          digest ? (
            <p className="text-sm text-muted-foreground">
              {text.codeLabel}{" "}
              {/* Codes read left to right on the Arabic page too. */}
              <span dir="ltr" className="font-mono select-all">
                {digest}
              </span>
            </p>
          ) : null
        }
      />
    </>
  );
}
