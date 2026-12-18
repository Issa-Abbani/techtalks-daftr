"use client";

import { LoaderCircle } from "lucide-react";

import { ProfileForm } from "@/components/settings/profile-form";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import type { Dictionary } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { saveMyName } from "@/lib/settings-api";

type ProfileSettingsProps = {
  strings: Dictionary["settings"]["profile"];
  saveFailed: string;
  loadingLabel: string;
  /** The sample owner's name and email in a sample build; null otherwise. */
  sample: { name: string; email: string } | null;
};

// The sample shop keeps nothing: saving there only checks the form.
const keepNothing = async () => {};

/** Settings > Your profile: the signed-in person's name (theirs to change) and the email they log in with. */
export function ProfileSettings({ strings, saveFailed, loadingLabel, sample }: ProfileSettingsProps) {
  const me = useMe(!USE_SAMPLE_DATA);

  if (sample) return <ProfileForm strings={strings} saveFailed={saveFailed} {...sample} onSave={keepNothing} />;
  if (!me) {
    return (
      <p role="status" aria-label={loadingLabel} className="flex items-center gap-2 text-base text-muted-foreground">
        <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden />
      </p>
    );
  }
  return (
    <ProfileForm
      strings={strings}
      saveFailed={saveFailed}
      name={me.profile.name ?? ""}
      email={me.profile.email}
      onSave={saveMyName}
    />
  );
}
