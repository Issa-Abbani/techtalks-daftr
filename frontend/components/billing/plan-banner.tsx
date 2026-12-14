"use client";

import Link from "next/link";
import { CalendarClock } from "lucide-react";

import { planReminder, todayIso } from "@/lib/billing";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { fill, formatDate } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { useMe } from "@/lib/me";
import { planSettingsPath } from "@/lib/routes";

/**
 * Reminds the owner, on every signed-in page, that their paid plan ends within 7 days, and for
 * 30 days after it ended that they're on Starter. Payments are made outside the app, so this
 * is the reminder (there's no email yet). Staff don't see it.
 */
export function PlanBanner({ lang, strings }: { lang: Locale; strings: Dictionary["billing"] }) {
  const me = useMe(!USE_SAMPLE_DATA);
  if (!me || me.profile.role !== "owner") return null;
  const { paidPlan, paidUntil } = me.organization;
  const reminder = planReminder(paidPlan, paidUntil, todayIso());
  if (!reminder || !paidUntil) return null;
  const text = fill(reminder === "ending" ? strings.bannerEnding : strings.bannerEnded, {
    plan: strings.plans[paidPlan],
    date: formatDate(lang, paidUntil),
  });
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-warning-soft px-4 py-3 text-sm text-ink">
      <CalendarClock className="size-5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{text}</span>
      <Link href={planSettingsPath(lang)} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
        {strings.bannerLink}
      </Link>
    </div>
  );
}
