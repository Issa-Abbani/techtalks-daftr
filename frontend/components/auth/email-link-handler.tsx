"use client";

import { useEffect, useReducer, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CircleAlert, X } from "lucide-react";

import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { dashboardPath, loginPath, resetPasswordPath } from "@/lib/routes";
import { forgetPendingEmail, saveSession } from "@/lib/session";

type Strings = Dictionary["emailLink"];

/*
 * The link in Supabase's confirmation email (the only way to confirm one) goes to Supabase, which confirms the email and sends the visitor back to the site with
 * the result after the "#":
 *   #access_token=…&refresh_token=…&type=signup   it worked: sign them in and open the app
 *   #error=access_denied&error_code=otp_expired…  the link was used already or is too old
 * The reset email's link comes back the same way with type=recovery: that session belongs to the
 * Choose a new password page, so it's passed on there (if Supabase sent it elsewhere) and never
 * signs anyone in. That page shows its own message for a used or expired link.
 */

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}
const readHash = () => window.location.hash;
const serverHash = () => "";

/** Removes the "#…" from the address bar so a reload doesn't repeat it. */
function clearHash() {
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
}

export function EmailLinkHandler({ lang, strings }: { lang: Locale; strings: Strings }) {
  const router = useRouter();
  const pathname = usePathname();
  const onResetPage = pathname === resetPasswordPath(lang);
  const hash = useSyncExternalStore(subscribe, readHash, serverHash);
  // Moving to another page changes the address without a "hashchange" event, so read the "#…"
  // again once each page change is done (or an old one would show here on the next page).
  const [, readAgain] = useReducer((count: number) => count + 1, 0);
  useEffect(() => readAgain(), [pathname]);
  const [dismissed, setDismissed] = useState(false);
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  const type = params.get("type");
  const errorCode = params.get("error_code") ?? params.get("error");
  const signsIn = Boolean(accessToken && refreshToken && type !== "recovery");

  useEffect(() => {
    if (!signsIn || !accessToken || !refreshToken) return;
    const expiresAt = Number(params.get("expires_at")) || undefined;
    const expiresIn = Number(params.get("expires_in")) || undefined;
    saveSession({ access_token: accessToken, refresh_token: refreshToken, expires_at: expiresAt, expires_in: expiresIn });
    forgetPendingEmail();
    clearHash();
    // The app sends a business that isn't approved yet to its application form.
    router.replace(dashboardPath(lang));
    // params is derived from hash, which the other values already cover.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signsIn, accessToken, refreshToken, lang, router]);

  // A reset session that landed on another page goes on to Choose a new password. The address is
  // read here, not from `hash`, which can still be the last page's right after a page change.
  useEffect(() => {
    if (onResetPage) return;
    const current = new URLSearchParams(window.location.hash.slice(1));
    if (current.get("type") === "recovery" && current.get("access_token")) {
      router.replace(resetPasswordPath(lang) + window.location.hash);
    }
  }, [onResetPage, hash, lang, router]);

  if (!errorCode || dismissed || onResetPage) return null;

  const expired = errorCode === "otp_expired" || errorCode === "access_denied";
  return (
    <div className="fixed inset-x-0 top-20 z-[80] flex justify-center px-4" data-testid="email-link-error">
      <div role="alert" className="flex w-full max-w-md items-start gap-3 rounded-lg border-2 border-danger-solid bg-surface p-4 shadow-lg">
        <CircleAlert className="mt-0.5 size-5 shrink-0 text-danger-solid" aria-hidden />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="text-base font-semibold text-ink">{expired ? strings.expiredTitle : strings.failedTitle}</p>
          <p className="text-sm text-ink">{expired ? strings.expiredBody : strings.failedBody}</p>
          <Link
            href={loginPath(lang)}
            onClick={() => {
              clearHash();
              setDismissed(true);
            }}
            className="inline-flex min-h-11 items-center self-start rounded-[8px] bg-primary px-4 text-sm font-semibold text-primary-foreground"
          >
            {strings.login}
          </Link>
        </div>
        <button
          type="button"
          aria-label={strings.close}
          onClick={() => {
            clearHash();
            setDismissed(true);
          }}
          className="-m-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-ink"
        >
          <X className="size-5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
