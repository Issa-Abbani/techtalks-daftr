import type { ReactNode } from "react";
import { Check, Minus } from "lucide-react";

import { cn } from "@/lib/utils";

type SelectBoxProps = {
  checked: boolean;
  /** Some but not all rows picked (for "Select all"): shows a dash instead of a tick. */
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
  /** Words for screen readers when there's no visible text, e.g. "Select Dairy". */
  label?: string;
  /** Visible words beside the box, e.g. "Select all". Clicking them ticks the box too. */
  children?: ReactNode;
  className?: string;
};

/**
 * A checkbox for picking rows to act on together (delete several at once). The real checkbox
 * covers the whole 44px tap area (Ledger's minimum) but is invisible; a 20px box drawn beside it
 * shows the tick, or a dash when only some rows are picked.
 */
export function SelectBox({ checked, indeterminate = false, onChange, label, children, className }: SelectBoxProps) {
  const mixed = indeterminate && !checked;
  return (
    <label
      className={cn(
        "relative inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[8px] hover:bg-primary-soft",
        // With words beside it, it may shrink so long words wrap (French "Tout sélectionner sur cette page").
        children ? "min-w-0 shrink px-3 text-sm font-medium text-ink" : null,
        className
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        // `indeterminate` is a property only, never an attribute, so it's set on the element itself.
        ref={(input) => {
          if (input) input.indeterminate = mixed;
        }}
        onChange={(event) => onChange(event.target.checked)}
        aria-label={children ? undefined : label}
        // 16px text so iOS doesn't zoom the page when it's tapped.
        className="absolute inset-0 m-0 size-full cursor-pointer appearance-none rounded-[8px] text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      />
      <span
        aria-hidden
        className={cn(
          "pointer-events-none grid size-5 shrink-0 place-items-center rounded-[4px] border-2 transition-colors",
          checked || mixed ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-surface"
        )}
      >
        {checked ? <Check className="size-3.5" strokeWidth={3} /> : mixed ? <Minus className="size-3.5" strokeWidth={3} /> : null}
      </span>
      {children ? <span className="pointer-events-none">{children}</span> : null}
    </label>
  );
}
