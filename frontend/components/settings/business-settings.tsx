"use client";

import { LoaderCircle } from "lucide-react";

import { BusinessDetails } from "@/components/settings/business-details";
import { BusinessForm, type BusinessDetailsValues } from "@/components/settings/business-form";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import type { Dictionary } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { colourIdOf, saveBusiness } from "@/lib/settings-api";

type BusinessSettingsProps = {
  strings: Dictionary["settings"]["business"];
  saveFailed: string;
  loadingLabel: string;
  /** The sample shop's details in a sample build; null otherwise. */
  sample: BusinessDetailsValues | null;
};

// The sample shop keeps nothing: saving there only checks the form.
const keepNothing = async () => {};

/**
 * Settings > Your business: the business's details from the backend, as a form for people with
 * settings.manage and as text for everyone else. A sample build shows the sample shop's.
 */
export function BusinessSettings({ strings, saveFailed, loadingLabel, sample }: BusinessSettingsProps) {
  const me = useMe(!USE_SAMPLE_DATA);

  if (sample) return <BusinessForm strings={strings} saveFailed={saveFailed} {...sample} onSave={keepNothing} />;
  if (!me) {
    return (
      <p role="status" aria-label={loadingLabel} className="flex items-center gap-2 text-base text-muted-foreground">
        <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden />
      </p>
    );
  }

  const details = {
    name: me.organization.name,
    description: me.organization.description ?? "",
    colour: colourIdOf(me.organization.brandColor),
  };
  return me.permissions.includes("settings.manage") ? (
    <BusinessForm strings={strings} saveFailed={saveFailed} {...details} onSave={saveBusiness} />
  ) : (
    <BusinessDetails strings={strings} {...details} />
  );
}
