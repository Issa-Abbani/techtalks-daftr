"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";

import { TextField } from "@/components/auth/text-field";
import { useToast } from "@/components/app/toaster";
import { Button } from "@/components/ui/button";
import type { Dictionary } from "@/lib/i18n";
import { PERSON_NAME_MAX } from "@/lib/settings-api";

type ProfileFormProps = {
  strings: Dictionary["settings"]["profile"];
  /** "That didn't save…", shown when saving fails. */
  saveFailed: string;
  /** The name saved now; the field starts with it. */
  name: string;
  /** The email the owner logs in with. Shown, not editable here. */
  email: string;
  /** Saves the name; rejects when that fails. */
  onSave: (name: string) => Promise<void>;
};

/**
 * Settings > Your profile: change your name. Your email is shown for reference.
 * It sits on a card (`surface`) because Ledger says inputs read best on cards.
 */
export function ProfileForm({ strings, saveFailed, name, email, onSave }: ProfileFormProps) {
  const [nameError, setNameError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = nameRef.current?.value.trim() ?? "";
    const error = value ? undefined : strings.nameRequired;
    // Render the error first, so a screen reader hears it when focus lands on the field.
    flushSync(() => setNameError(error));
    if (error) {
      nameRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      await onSave(value);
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
        name="name"
        autoComplete="name"
        defaultValue={name}
        maxLength={PERSON_NAME_MAX}
        hint={strings.nameHint}
        error={nameError}
        // The error goes away as soon as the owner starts fixing it.
        onChange={() => setNameError(undefined)}
      />
      <dl className="flex flex-col gap-1">
        <dt className="text-sm font-medium text-ink">{strings.emailLabel}</dt>
        {/* Emails read left to right, even on the Arabic page; text-end keeps it under its label. */}
        <dd dir="ltr" className="text-base text-ink rtl:text-end">
          {email}
        </dd>
        <dd className="text-sm text-muted-foreground">{strings.emailHint}</dd>
      </dl>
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
