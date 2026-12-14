"use client";

import { TextField } from "@/components/auth/text-field";
import { fill, formatPrice } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import { changeFor, likelyPayments } from "@/lib/sales";
import { cn } from "@/lib/utils";

type ChangeCalculatorProps = {
  total: number;
  /** What's typed in the box. */
  paid: string;
  onChange: (paid: string) => void;
  strings: Dictionary["sales"]["checkout"]["change"];
};

/**
 * "Customer paid $20: give back $11.50". Optional, so it never stops a sale: type the amount, or
 * tap one of the notes they're likely to hand over.
 */
export function ChangeCalculator({ total, paid, onChange, strings }: ChangeCalculatorProps) {
  const change = changeFor(paid, total);
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-full sm:w-48">
          <TextField
            label={strings.label}
            name="paid"
            inputMode="decimal"
            autoComplete="off"
            value={paid}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
        {likelyPayments(total).map((amount) => (
          <button
            key={amount}
            type="button"
            aria-label={fill(strings.paidLabel, { amount: formatPrice(amount) })}
            aria-pressed={paid === String(amount)}
            onClick={() => onChange(String(amount))}
            className="h-13 flex-1 rounded-[8px] border border-border-strong px-4 font-semibold text-ink tabular-nums hover:border-primary hover:bg-primary-soft aria-pressed:border-primary aria-pressed:bg-primary-soft sm:flex-none"
          >
            <span dir="ltr">{formatPrice(amount)}</span>
          </button>
        ))}
      </div>
      {/* Read out as it changes. */}
      <p role="status" data-testid="change" className={cn("text-lg font-semibold", change !== null && change < 0 ? "text-danger-solid" : "text-ink")}>
        {change === null ? "" : fill(change < 0 ? strings.short : strings.give, { amount: formatPrice(Math.abs(change)) })}
      </p>
    </div>
  );
}
