"use client";

import { useRef, useState } from "react";

import { formatPrice } from "@/lib/format";
import { MAX_AMOUNT, parseAmount } from "@/lib/products";

/**
 * A price in the products table that can be changed on the spot, like a spreadsheet cell: click
 * it, type the new price, Enter to save or Escape to leave it as it was (so does clicking away
 * without changing it; clicking away after a change saves). A price that isn't one (letters, below
 * 0) keeps the cell open with a red edge until it's fixed or Escape is pressed.
 */
export function PriceCell({
  price,
  editLabel,
  inputLabel,
  onSave,
}: {
  price: number;
  editLabel: string;
  inputLabel: string;
  onSave: (price: number) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const saving = useRef(false);

  function close() {
    setEditing(false);
    setInvalid(false);
    requestAnimationFrame(() => button.current?.focus());
  }

  async function save(leaving = false) {
    if (saving.current) return;
    const next = parseAmount(input.current?.value ?? "");
    // At most 2 decimals (cents), compared after rounding: 2.3 * 100 isn't exactly 230 in a computer.
    if (next === null || Number(next.toFixed(2)) !== next || next >= MAX_AMOUNT) {
      if (leaving) return close(); // clicked away from something that isn't a price: leave it as it was
      return setInvalid(true);
    }
    if (next === price) return close();
    saving.current = true;
    try {
      await onSave(next);
    } finally {
      saving.current = false;
    }
    close();
  }

  if (!editing) {
    return (
      <button
        ref={button}
        type="button"
        onClick={() => setEditing(true)}
        aria-label={editLabel}
        title={editLabel}
        className="relative z-10 -my-2 inline-flex min-h-11 min-w-11 items-center justify-end rounded-[8px] px-2 tabular-nums decoration-dotted underline-offset-4 hover:bg-primary-soft hover:underline"
      >
        <span dir="ltr">{formatPrice(price)}</span>
      </button>
    );
  }
  return (
    <span className="relative z-10 inline-flex items-center gap-1" dir="ltr">
      <span aria-hidden className="text-muted-foreground">$</span>
      <input
        ref={input}
        // Focused on purpose: the person just clicked this cell to type in it.
        autoFocus
        defaultValue={String(price)}
        inputMode="decimal"
        aria-label={inputLabel}
        aria-invalid={invalid || undefined}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={() => save(true)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            save();
          }
          if (event.key === "Escape") close();
        }}
        onChange={() => setInvalid(false)}
        className="h-11 w-24 rounded-[8px] border border-border-strong bg-surface px-2 text-end text-base tabular-nums focus-visible:border-primary aria-invalid:border-2 aria-invalid:border-danger-solid"
      />
    </span>
  );
}
