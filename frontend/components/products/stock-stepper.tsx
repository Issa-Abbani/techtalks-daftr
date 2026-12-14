"use client";

import { Minus, Plus } from "lucide-react";

/**
 * A product's stock with − and + beside it: the everyday "one sold off the books" or "found one
 * more" without opening a form. Each tap is saved as a stock correction. Bigger changes
 * (a delivery) go through Stock changes. 44px buttons on touch screens, smaller from 1024px.
 */
export function StockStepper({
  amount,
  decreaseLabel,
  increaseLabel,
  onStep,
}: {
  /** The stock as text: "24 pcs". */
  amount: string;
  decreaseLabel: string;
  increaseLabel: string;
  onStep: (delta: 1 | -1) => void;
}) {
  const button =
    "inline-flex size-11 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground transition-colors hover:bg-primary-soft hover:text-ink active:scale-95 lg:size-8";
  return (
    <span className="relative z-10 inline-flex items-center gap-0.5">
      <button type="button" onClick={() => onStep(-1)} aria-label={decreaseLabel} title={decreaseLabel} className={button}>
        <Minus className="size-4" aria-hidden />
      </button>
      <span className="min-w-14 text-center whitespace-nowrap text-ink tabular-nums">{amount}</span>
      <button type="button" onClick={() => onStep(1)} aria-label={increaseLabel} title={increaseLabel} className={button}>
        <Plus className="size-4" aria-hidden />
      </button>
    </span>
  );
}
