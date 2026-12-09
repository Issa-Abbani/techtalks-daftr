import type { ReactNode } from "react";
import Link from "next/link";
import { MapPinOff, type LucideIcon } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Logo } from "@/components/home/logo";
import { Button } from "@/components/ui/button";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { dashboardPath } from "@/lib/routes";

/*
 * The look of the 404 page and the "Something went wrong" pages. No hooks here, so the 404
 * document (app/global-not-found.tsx, a server component) can use it as well as the error pages
 * (components/app/error-views.tsx).
 */

type ErrorScreenProps = {
  Icon: LucideIcon;
  /** Small line above the title, such as "Error 404". */
  eyebrow?: string;
  title: string;
  line: string;
  /** The buttons. The first is the main one. */
  actions: ReactNode;
  /** Small print under the buttons, such as an error code. */
  footnote?: ReactNode;
  /**
   * The logo and a language switcher across the top, for pages outside the app. Inside the app
   * the navbar is already there, so leave it out.
   */
  header?: { lang: Locale; brand: string; switcher: ReactNode };
};

/** Icon, title, one line, and ways forward. Laid out like the auth pages. */
export function ErrorScreen({ Icon, eyebrow, title, line, actions, footnote, header }: ErrorScreenProps) {
  const content = (
    <div className="flex flex-col items-start gap-6">
      <span className="grid size-12 place-items-center rounded-lg bg-primary-soft text-primary">
        <Icon className="size-6" aria-hidden />
      </span>
      <div className="flex flex-col gap-2">
        {eyebrow ? <p className="text-sm font-semibold text-primary tabular-nums">{eyebrow}</p> : null}
        <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{title}</h1>
        <p className="text-base text-muted-foreground">{line}</p>
      </div>
      <div className="flex w-full flex-col gap-2 sm:flex-row">{actions}</div>
      {footnote}
    </div>
  );

  if (!header) return <div className="mx-auto w-full max-w-lg py-6">{content}</div>;

  return (
    <div className="min-h-dvh bg-canvas px-4 py-8 sm:px-6">
      <div className="mx-auto flex w-full max-w-lg flex-col gap-12">
        <div className="flex items-center justify-between gap-4">
          <Logo name={header.brand} href={`/${header.lang}`} />
          {header.switcher}
        </div>
        <main className="sm:rounded-lg sm:border sm:border-border sm:bg-surface sm:p-8">{content}</main>
      </div>
    </div>
  );
}

type NotFoundContentProps = {
  lang: Locale;
  text: Dictionary["errorPages"]["notFound"];
  brand: string;
  /** The language switcher for the top bar; it should keep the address, so a 404 stays a 404. */
  switcher: ReactNode;
};

/** "We can't find that page", with links to the homepage and the dashboard. */
export function NotFoundContent({ lang, text, brand, switcher }: NotFoundContentProps) {
  return (
    <ErrorScreen
      header={{ lang, brand, switcher }}
      Icon={MapPinOff}
      eyebrow={text.code}
      title={text.title}
      line={text.line}
      actions={
        <>
          <Button asChild className={mainButtonClass}>
            <Link href={`/${lang}`}>{text.home}</Link>
          </Button>
          <Button asChild variant="outline" className={mainButtonClass}>
            <Link href={dashboardPath(lang)}>{text.dashboard}</Link>
          </Button>
        </>
      }
    />
  );
}
