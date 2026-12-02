import { useId, type ComponentProps } from "react";

import { cn } from "@/lib/utils";

type TextAreaFieldProps = Omit<ComponentProps<"textarea">, "id"> & {
  label: string;
  /** Muted words after the label, e.g. "(optional)". */
  optionalLabel?: string;
  /** Help text below the box. */
  hint?: string;
};

// A labelled multi-line box for longer text, like a business description.
// Same look as the Ledger TextField (border, hover, focus, 16px text, hint below).
// Only used inside client forms, so it runs on the client through their import.
export function TextAreaField({ label, optionalLabel, hint, className, ...textareaProps }: TextAreaFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
        {optionalLabel ? <span className="font-normal text-muted-foreground"> {optionalLabel}</span> : null}
      </label>
      <textarea
        rows={3}
        {...textareaProps}
        id={id}
        aria-describedby={hint ? hintId : undefined}
        className={cn(
          "w-full rounded-[8px] border border-border-strong bg-surface px-4 py-3 text-base text-ink placeholder:text-muted-foreground hover:border-ink focus-visible:border-primary",
          className
        )}
      />
      {hint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
