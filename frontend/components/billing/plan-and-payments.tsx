"use client";

import { useCallback, useEffect, useState } from "react";
import { CircleAlert, LoaderCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { getMyPayments, sampleSubscription, type Payment } from "@/lib/billing-api";
import type { Plan } from "@/lib/billing";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { fill, formatDate } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { getMe } from "@/lib/me";
import { cn } from "@/lib/utils";

type Strings = Dictionary["billing"];
type State =
  | { step: "loading" }
  | { step: "failed" }
  | { step: "ownerOnly" }
  | { step: "ready"; plan: Plan; paidPlan: Plan; paidUntil: string | null; payments: Payment[] };

async function load(): Promise<State> {
  if (USE_SAMPLE_DATA) return { step: "ready", ...sampleSubscription() };
  const me = await getMe();
  if (me.profile.role !== "owner") return { step: "ownerOnly" };
  const { items } = await getMyPayments();
  return { step: "ready", plan: me.organization.plan, paidPlan: me.organization.paidPlan, paidUntil: me.organization.paidUntil, payments: items };
}

export function formatMoney(lang: Locale, amount: number, currency: string) {
  const locale = lang === "ar" ? "ar-LB-u-nu-latn" : lang === "fr" ? "fr-FR" : "en-US";
  return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: currency === "LBP" ? 0 : 2 }).format(amount);
}

/** Settings > Plan and payments: today's plan, until when it's paid, and every payment (owner only). */
export function PlanAndPayments({ lang, strings }: { lang: Locale; strings: Strings }) {
  const [state, setState] = useState<State>({ step: "loading" });
  const fetchState = useCallback(() => {
    load()
      .then(setState)
      .catch((error) => setState(error instanceof ApiError && error.code === "owner_only" ? { step: "ownerOnly" } : { step: "failed" }));
  }, []);
  useEffect(fetchState, [fetchState]);

  if (state.step === "loading") {
    return (
      <p role="status" className="flex items-center gap-2 text-base text-muted-foreground">
        <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden />
      </p>
    );
  }
  if (state.step === "ownerOnly") return <p className="text-base text-muted-foreground">{strings.ownerOnly}</p>;
  if (state.step === "failed") {
    return (
      <div className="flex flex-col items-start gap-4">
        <p role="alert" className="flex items-start gap-2 text-base font-medium text-danger-solid">
          <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
          {strings.loadFailed}
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setState({ step: "loading" });
            fetchState();
          }}
          className="h-11 rounded-[8px] px-4"
        >
          {strings.retry}
        </Button>
      </div>
    );
  }

  const { plan, paidUntil, payments } = state;
  const paid = plan !== "starter";
  return (
    <>
      <section className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 sm:p-6" aria-labelledby="current-plan">
        <h2 id="current-plan" className="text-sm text-muted-foreground">
          {strings.currentPlan}
        </h2>
        <p className="text-2xl font-semibold text-ink">{strings.plans[plan]}</p>
        {paid ? (
          <p className="text-base text-ink">{paidUntil ? fill(strings.paidUntil, { date: formatDate(lang, paidUntil) }) : strings.noEndDate}</p>
        ) : null}
        <p className="text-sm text-muted-foreground">{paid ? strings.renewNote : strings.starterNote}</p>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="payments">
        <h2 id="payments" className="text-lg font-semibold text-ink">
          {strings.payments}
        </h2>
        {payments.length === 0 ? (
          <p className="text-base text-muted-foreground">{strings.noPayments}</p>
        ) : (
          <ul className="overflow-hidden rounded-lg border border-border bg-surface" data-testid="payments">
            {payments.map((p) => (
              <li key={p.id} className={cn("flex flex-col gap-1 border-t border-border px-4 py-3 first:border-t-0 sm:px-6", p.voided && "opacity-60")}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className={cn("font-medium text-ink tabular-nums", p.voided && "line-through")}>{formatMoney(lang, p.amount, p.currency)}</span>
                  <span className="text-sm text-muted-foreground">{formatDate(lang, p.paidOn)}</span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {strings.plans[p.plan]} · {p.months === 1 ? strings.oneMonth : fill(strings.months, { months: p.months })} · {strings.methods[p.method]}
                  {p.reference ? (
                    <>
                      {" · "}
                      <span dir="ltr">{p.reference}</span>
                    </>
                  ) : null}
                </p>
                <p className="text-sm text-muted-foreground">
                  {p.voided ? strings.voided : fill(strings.period, { from: formatDate(lang, p.periodStart), to: formatDate(lang, p.periodEnd) })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
