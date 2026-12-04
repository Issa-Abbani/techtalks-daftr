import { useId, type ComponentProps } from "react";
import { ChevronDown, CircleAlert } from "lucide-react";

import { cn } from "@/lib/utils";

type SelectFieldProps = Omit<ComponentProps<"select">, "id" | "children"> & {
  label: string;
  options: { value: string; label: string }[];
  /** A first "Choose..." option with no value, for fields that start empty. */
  placeholder?: string;
  /** Help text below the list. An error replaces it. */
  hint?: string;
  /** Message shown below the list; also marks it as invalid. */
  error?: string;
};

/**
 * A dropdown list styled like Ledger's TextField: visible label, 52px tall, hint or error below.
 *
 * It's the browser's own <select> on purpose: on phones it opens the system picker, which is
 * big, familiar and works with screen readers, and it needs no JavaScript.
 */
export function SelectField({ label, options, placeholder, hint, error, className, ...selectProps }: SelectFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <div className="relative">
        <select
          {...selectProps}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : hint ? hintId : undefined}
          className={cn(
            // appearance-none hides the browser's own arrow; ours sits at the end (left in Arabic).
            "h-13 w-full appearance-none rounded-[8px] border border-border-strong bg-surface ps-4 pe-11 text-base text-ink hover:border-ink focus-visible:border-primary aria-invalid:border-2 aria-invalid:border-danger-solid",
            className
          )}
        >
          {placeholder ? (
            <option value="" disabled>
              {placeholder}
            </option>
          ) : null}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
      </div>
      {error ? (
        <p id={errorId} className="flex items-start gap-2 text-sm font-medium text-danger-solid">
          <CircleAlert className="mt-px size-[18px] shrink-0" aria-hidden />
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
