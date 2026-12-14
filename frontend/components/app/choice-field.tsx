"use client";

import { useId, type Ref } from "react";
import { Select } from "radix-ui";
import { Check, ChevronDown, CircleAlert } from "lucide-react";

import { cn } from "@/lib/utils";

type ChoiceFieldProps = {
  label: string;
  /** The field's name. Inside a form, the choice is sent with it, like a <select>'s. */
  name: string;
  options: { value: string; label: string }[];
  /** The current choice, when the page keeps it (a filter). "" shows the placeholder. */
  value?: string;
  /** The choice to start with, when the form keeps it; "" (or none) shows the placeholder. */
  defaultValue?: string;
  /** Shown until something is chosen, e.g. "Choose a category". */
  placeholder?: string;
  /** Help text below the field. An error replaces it. */
  hint?: string;
  /** Message shown below the field; also marks it as invalid. */
  error?: string;
  onValueChange?: (value: string) => void;
  /** The button that opens the list, e.g. to focus it. */
  ref?: Ref<HTMLButtonElement>;
  className?: string;
};

/**
 * A dropdown in Ledger's style, for choosing one of a short list: a form's field (a product's
 * category, a person's role) or a list's filter (category, day, type). Every dropdown in the app. Looks like a TextField; opens a list the width of the field, right under
 * it, with the current choice ticked. Unlike the browser's own <select> list, it stays inside
 * the screen and matches the app in light and dark mode. Works with the keyboard (arrows, typing
 * the first letters, Enter, Escape) and screen readers (Radix Select).
 *
 * Forms find it by `data-field-name` to focus it when the choice is missing.
 */
export function ChoiceField({
  label,
  name,
  options,
  value,
  defaultValue,
  placeholder,
  hint,
  error,
  onValueChange,
  ref,
  className,
}: ChoiceFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <Select.Root
        name={name}
        {...(value !== undefined ? { value } : { defaultValue: defaultValue || undefined })}
        onValueChange={onValueChange}
      >
        <Select.Trigger
          ref={ref}
          id={id}
          data-field-name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : hint ? hintId : undefined}
          className={cn(
            "group flex h-13 w-full items-center justify-between gap-2 rounded-[8px] border border-border-strong bg-surface ps-4 pe-3 text-start text-base text-ink transition-colors hover:border-ink focus-visible:border-primary data-[placeholder]:text-muted-foreground data-[state=open]:border-primary aria-invalid:border-2 aria-invalid:border-danger-solid",
            className
          )}
        >
          <span className="min-w-0 truncate">
            <Select.Value placeholder={placeholder} />
          </span>
          <Select.Icon asChild>
            <ChevronDown
              className="size-5 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180"
              aria-hidden
            />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            position="popper"
            sideOffset={6}
            collisionPadding={12}
            className="z-50 max-h-[min(var(--radix-select-content-available-height),20rem)] w-[var(--radix-select-trigger-width)] overflow-hidden rounded-lg border border-border bg-surface text-ink surface-float motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0 motion-safe:data-[state=closed]:zoom-out-95 motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95 motion-safe:data-[side=bottom]:slide-in-from-top-2 motion-safe:data-[side=top]:slide-in-from-bottom-2"
          >
            <Select.Viewport className="p-1">
              {options.map((option) => (
                <Select.Item
                  key={option.value}
                  value={option.value}
                  className="relative flex min-h-11 cursor-pointer items-center rounded-[8px] ps-3 pe-10 text-base outline-none select-none data-[highlighted]:bg-primary-soft data-[state=checked]:font-semibold data-[state=checked]:text-primary"
                >
                  <Select.ItemText>{option.label}</Select.ItemText>
                  <Select.ItemIndicator className="absolute end-3 inline-flex">
                    <Check className="size-4" aria-hidden />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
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
