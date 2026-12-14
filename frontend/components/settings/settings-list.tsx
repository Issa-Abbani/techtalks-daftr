import Link from "next/link";
import { ChevronRight } from "lucide-react";

export type SettingsLink = {
  href: string;
  title: string;
  /** One short line saying what's inside, e.g. "Your name and email". */
  description: string;
};

/**
 * The list of settings sections on /settings. Each row opens its own page with one form,
 * so every screen keeps Ledger's one task and one main button.
 * To add settings for a new feature: add a row here and a page under app/[lang]/(app)/settings/.
 *
 * Looks like a Ledger Card (surface, 1px border, 12px corners) with 60px rows split by hairlines.
 * The whole row is the link, so it's easy to tap with a thumb.
 */
export function SettingsList({ links }: { links: SettingsLink[] }) {
  return (
    <ul data-stagger className="overflow-hidden rounded-lg border border-border bg-surface">
      {links.map(({ href, title, description }) => (
        <li key={href} className="border-t border-border first:border-t-0">
          <Link
            href={href}
            // The focus outline is drawn just inside the row: the list's rounded corners would clip it outside.
            className="flex min-h-15 items-center gap-3 px-4 py-3 hover:bg-primary-soft focus-visible:-outline-offset-3 sm:px-6"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium text-ink">{title}</span>
              <span className="text-sm text-muted-foreground">{description}</span>
            </span>
            {/* Arrows point the other way in Arabic. */}
            <ChevronRight className="size-5 shrink-0 text-muted-foreground rtl:-scale-x-100" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
