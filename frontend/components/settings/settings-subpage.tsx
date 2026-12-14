import type { ReactNode } from "react";

import { Breadcrumbs } from "@/components/app/breadcrumbs";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { settingsPath } from "@/lib/routes";

type SettingsSubpageProps = {
  lang: Locale;
  dict: Dictionary;
  /** The page's one heading, the same words as its row in the settings list. */
  heading: string;
  /** The page's content: one form, or for Team its lists. */
  children: ReactNode;
};

/**
 * The frame every settings page shares (Your profile, Your business, and any added later):
 * where it sits ("Settings › Team", a link back to the list), the heading, then the page's form.
 */
export function SettingsSubpage({ lang, dict, heading, children }: SettingsSubpageProps) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <div className="flex flex-col items-start gap-2">
        <Breadcrumbs
          label={dict.common.breadcrumb}
          items={[{ label: dict.settings.heading, href: settingsPath(lang) }]}
          current={heading}
        />
        <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{heading}</h1>
      </div>
      {children}
    </div>
  );
}
