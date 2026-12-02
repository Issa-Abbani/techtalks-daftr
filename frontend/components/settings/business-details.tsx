import type { CSSProperties } from "react";
import { Info } from "lucide-react";

import brandColours from "@/lib/brand-colours.json";
import type { Dictionary } from "@/lib/i18n";

type BusinessDetailsProps = {
  strings: Dictionary["settings"]["business"];
  name: string;
  description: string;
  /** A brand colour id from lib/brand-colours.json, e.g. "teal". */
  colour: string;
};

/**
 * Settings > Your business, for people who can't change it: the same details as text,
 * with a Ledger info alert at the top saying why there's nothing to edit and who to ask.
 */
export function BusinessDetails({ strings, name, description, colour }: BusinessDetailsProps) {
  const preset = brandColours.find((c) => c.id === colour) ?? brandColours[0];
  const colourName = strings.colours[preset.id as keyof typeof strings.colours];

  return (
    <div className="flex flex-col gap-4">
      <div role="status" className="flex items-start gap-3 rounded-lg bg-primary-soft px-4 py-3 text-ink">
        <Info className="mt-[3px] size-5 shrink-0 text-primary" aria-hidden />
        <div className="flex flex-col gap-0.5 py-0.5">
          <p className="font-semibold">{strings.readOnlyTitle}</p>
          <p className="text-[15px]/[22px]">{strings.readOnlyLine}</p>
        </div>
      </div>
      <dl className="flex flex-col rounded-lg border border-border bg-surface px-4 sm:px-6">
        <div className="flex flex-col gap-1 py-4">
          <dt className="text-sm font-medium text-ink">{strings.nameLabel}</dt>
          <dd className="text-base text-ink">{name}</dd>
        </div>
        {description ? (
          <div className="flex flex-col gap-1 border-t border-border py-4">
            <dt className="text-sm font-medium text-ink">{strings.descriptionLabel}</dt>
            <dd className="text-base text-ink">{description}</dd>
          </div>
        ) : null}
        <div className="flex flex-col gap-1 border-t border-border py-4">
          <dt className="text-sm font-medium text-ink">{strings.colourLabel}</dt>
          <dd
            style={{ "--swatch-light": preset.light.primary, "--swatch-dark": preset.dark.primary } as CSSProperties}
            className="flex items-center gap-3 text-base text-ink"
          >
            <span className="size-6 shrink-0 rounded-full bg-(--swatch-light) dark:bg-(--swatch-dark)" aria-hidden />
            {colourName}
          </dd>
        </div>
      </dl>
    </div>
  );
}
