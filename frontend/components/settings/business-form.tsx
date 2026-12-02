"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";

import { TextField } from "@/components/auth/text-field";
import { BrandColourPicker } from "@/components/settings/brand-colour-picker";
import { TextAreaField } from "@/components/settings/text-area-field";
import { Button } from "@/components/ui/button";
import type { Dictionary } from "@/lib/i18n";

type BusinessFormProps = {
  strings: Dictionary["settings"]["business"];
  /** What's saved now; the fields start with these. */
  name: string;
  description: string;
  /** A brand colour id from lib/brand-colours.json, e.g. "teal". */
  colour: string;
};

/**
 * Settings > Your business, for people allowed to change it: business name, description
 * and brand colour. People without that right see BusinessDetails instead.
 */
export function BusinessForm({ strings, name, description, colour }: BusinessFormProps) {
  const [nameError, setNameError] = useState<string>();
  const nameRef = useRef<HTMLInputElement>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const error = nameRef.current?.value.trim() ? undefined : strings.nameRequired;
    // Render the error first, so a screen reader hears it when focus lands on the field.
    flushSync(() => setNameError(error));
    if (error) {
      nameRef.current?.focus();
      return;
    }
    // Saving is pending the backend: a valid submit does nothing yet.
  }

  return (
    <form
      method="post"
      noValidate
      onSubmit={handleSubmit}
      className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 sm:p-6"
    >
      <TextField
        ref={nameRef}
        label={strings.nameLabel}
        name="businessName"
        autoComplete="organization"
        defaultValue={name}
        hint={strings.nameHint}
        error={nameError}
        onChange={() => setNameError(undefined)}
      />
      <TextAreaField
        label={strings.descriptionLabel}
        optionalLabel={strings.optional}
        name="description"
        defaultValue={description}
        hint={strings.descriptionHint}
      />
      <BrandColourPicker
        label={strings.colourLabel}
        hint={strings.colourHint}
        names={strings.colours}
        name="brandColour"
        defaultValue={colour}
      />
      {/* Ledger: the main button is full width on phones, its natural width from 640px. */}
      <Button
        type="submit"
        className="h-13 w-full rounded-[8px] px-6 text-base font-semibold focus-visible:outline-solid focus-visible:ring-0 sm:w-auto sm:self-start"
      >
        {strings.save}
      </Button>
    </form>
  );
}
