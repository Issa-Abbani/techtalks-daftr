"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { USE_SAMPLE_DATA } from "@/lib/data-source";
import type { Locale } from "@/lib/i18n-config";
import { getMe } from "@/lib/me";
import { applyPath, loginPath } from "@/lib/routes";
import { getSession, onSessionChange } from "@/lib/session";

/**
 * Sends a visitor who isn't signed in (no session in this browser) to the log in page, and
 * anyone whose session ends while they're here. A business that isn't approved yet (applying,
 * waiting, declined or suspended) is sent to /apply, which says where it stands. The signed-in pages render nothing secret
 * themselves: their data comes from the backend, which checks the token on every request.
 * Sample builds need no log in (lib/data-source.ts).
 */
export function SessionGate({ lang }: { lang: Locale }) {
  const router = useRouter();
  useEffect(() => {
    if (USE_SAMPLE_DATA) return;
    let stale = false;
    const check = () => {
      if (!getSession()) {
        router.replace(loginPath(lang));
        return;
      }
      getMe()
        .then((me) => {
          if (!stale && me.organization.status !== "approved") router.replace(applyPath(lang));
        })
        // The page shows its own "try again" when the backend can't be reached.
        .catch(() => {});
    };
    check();
    const stop = onSessionChange(check);
    return () => {
      stale = true;
      stop();
    };
  }, [lang, router]);
  return null;
}
