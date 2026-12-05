import { useId, type ComponentProps } from "react";

import { TextField } from "@/components/auth/text-field";

type ComboFieldProps = Omit<ComponentProps<typeof TextField>, "list" | "type"> & {
  /** Values to suggest as the owner types, e.g. the shop's category names. */
  suggestions: string[];
};

/**
 * A text field that suggests values as you type, and still lets you type a new one:
 * pick "Drinks" from the list, or type "Frozen food" to add it.
 *
 * It's the browser's own <input list> + <datalist>: screen readers announce it as a combo box,
 * phones show the suggestions above the keyboard, and it needs no JavaScript of its own.
 */
export function ComboField({ suggestions, ...fieldProps }: ComboFieldProps) {
  const listId = useId();

  return (
    <>
      <TextField {...fieldProps} list={listId} autoComplete="off" />
      <datalist id={listId}>
        {suggestions.map((suggestion) => (
          <option key={suggestion} value={suggestion} />
        ))}
      </datalist>
    </>
  );
}
