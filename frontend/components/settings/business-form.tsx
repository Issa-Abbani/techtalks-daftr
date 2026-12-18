"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";

import { TextField } from "@/components/auth/text-field";
import { useToast } from "@/components/app/toaster";
import { BrandColourPicker } from "@/components/settings/brand-colour-picker";
import { TextAreaField } from "@/components/settings/text-area-field";
import { Button } from "@/components/ui/button";
import type { Dictionary } from "@/lib/i18n";
import { BUSINESS_DESCRIPTION_MAX, BUSINESS_NAME_MAX } from "@/lib/settings-api";

export type BusinessDetailsValues = { name: string; description: string; colour: string };

type BusinessFormProps = {
  strings: Dictionary["settings"]["business"];
  /** "That didn't save…", shown when saving fails. */
  saveFailed: string;
  /** What's saved now; the fields start with these. */
  name: string;
  description: string;
  /** A brand colour id from lib/brand-colours.json, e.g. "teal". */
  colour: string;
  /** Saves the details; rejects when that fails. */
  onSave: (details: BusinessDetailsValues) => Promise<void>;
};

/**
 * Settings > Your business, for people allowed to change it: business name, description
 * and brand colour. People without that right see BusinessDetails instead.
 */
export function BusinessForm({ strings, saveFailed, name, description, colour, onSave }: BusinessFormProps) {
  const [nameError, setNameError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = {
      name: String(form.get("businessName") ?? "").trim(),
      description: String(form.get("description") ?? "").trim(),
      colour: String(form.get("brandColour") ?? colour),
    };
    const error = values.name ? undefined : strings.nameRequired;
    // Render the error first, so a screen reader hears it when focus lands on the field.
    flushSync(() => setNameError(error));
    if (error) {
      nameRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      await onSave(values);
      toast({ text: strings.saved });
    } catch {
      toast({ text: saveFailed, tone: "danger" });
    } finally {
      setSaving(false);
    }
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
        maxLength={BUSINESS_NAME_MAX}
        hint={strings.nameHint}
        error={nameError}
        onChange={() => setNameError(undefined)}
      />
      <TextAreaField
        label={strings.descriptionLabel}
        optionalLabel={strings.optional}
        name="description"
        defaultValue={description}
        maxLength={BUSINESS_DESCRIPTION_MAX}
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
        disabled={saving}
        className="h-13 w-full rounded-[8px] px-6 text-base font-semibold focus-visible:outline-solid focus-visible:ring-0 sm:w-auto sm:self-start"
      >
        {strings.save}
      </Button>
    </form>
  );
}
