import { useId, type CSSProperties } from "react";
import { Check } from "lucide-react";

import brandColours from "@/lib/brand-colours.json";

type BrandColourPickerProps = {
  /** "Brand colour". */
  label: string;
  hint: string;
  /** Each colour's name by id, e.g. { teal: "Teal" }. */
  names: Record<string, string>;
  /** The form field name the chosen id is sent as. */
  name: string;
  /** The id chosen now. */
  defaultValue: string;
};

/**
 * Pick the business's brand colour from the presets in lib/brand-colours.json.
 * Only presets are offered because each one is tested to stay readable in light and dark
 * (tests/unit/brand-colours.test.mts); Ledger says a business must never pick a colour that
 * hides its own buttons.
 *
 * Built from ordinary radio buttons, so the keyboard (arrow keys) and screen readers work as usual.
 * The chosen one gets a dark edge and a tick, and every swatch has its name, so it never relies on colour alone.
 */
export function BrandColourPicker({ label, hint, names, name, defaultValue }: BrandColourPickerProps) {
  const id = useId();
  const hintId = `${id}-hint`;

  return (
    <fieldset aria-describedby={hintId}>
      <legend className="mb-2 text-sm font-medium text-ink">{label}</legend>
      {/* One under the other on phones, side by side from 640px. */}
      <div className="grid gap-2 sm:grid-cols-3">
        {brandColours.map((colour) => (
          <label
            key={colour.id}
            htmlFor={`${id}-${colour.id}`}
            // The swatch reads its colour from these, switching with the theme.
            style={{ "--swatch-light": colour.light.primary, "--swatch-dark": colour.dark.primary } as CSSProperties}
            className="flex min-h-13 cursor-pointer items-center gap-3 rounded-[8px] border border-border-strong bg-surface px-4 hover:border-ink has-checked:border-ink has-checked:ring-1 has-checked:ring-ink has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary"
          >
            <input
              id={`${id}-${colour.id}`}
              type="radio"
              name={name}
              value={colour.id}
              defaultChecked={colour.id === defaultValue}
              className="peer sr-only"
            />
            <span className="size-6 shrink-0 rounded-full bg-(--swatch-light) dark:bg-(--swatch-dark)" aria-hidden />
            <span className="min-w-0 flex-1 text-base text-ink">{names[colour.id]}</span>
            <Check className="hidden size-5 shrink-0 text-ink peer-checked:block" aria-hidden />
          </label>
        ))}
      </div>
      <p id={hintId} className="mt-2 text-sm text-muted-foreground">
        {hint}
      </p>
    </fieldset>
  );
}
