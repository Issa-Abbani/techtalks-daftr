import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";

import { TextLink } from "@/components/auth/text-link";

type SettingsSubpageProps = {
  /** Where the back link goes: the settings list. */
  backHref: string;
  /** "Back to settings". */
  backLabel: string;
  /** The page's one heading, the same words as its row in the settings list. */
  heading: string;
  /** The page's content: one form, or for Team its lists. */
  children: ReactNode;
};

/**
 * The frame every settings page shares (Your profile, Your business, and any added later):
 * a link back to the settings list, the heading, then the page's form.
 */
export function SettingsSubpage({ backHref, backLabel, heading, children }: SettingsSubpageProps) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <div className="flex flex-col items-start gap-2">
        {/* -ms-1 lines the arrow's drawing up with the heading's first letter. */}
        <TextLink href={backHref} className="-ms-1 gap-1">
          {/* Arrows point the other way in Arabic. */}
          <ChevronLeft className="size-5 rtl:-scale-x-100" aria-hidden />
          {backLabel}
        </TextLink>
        <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{heading}</h1>
      </div>
      {children}
    </div>
  );
}
