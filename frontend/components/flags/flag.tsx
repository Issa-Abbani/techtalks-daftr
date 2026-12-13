import type { ReactElement } from "react";

import type { Locale } from "@/lib/i18n-config";
import { cn } from "@/lib/utils";

/*
 * The flag shown before each language's name in the language menu: the United States for
 * English, Lebanon for Arabic, France for French. Drawn as small SVGs rather than flag emoji,
 * which Windows shows as two letters. A flag's colours are the country's own, so this folder
 * sits outside the Ledger colour check (tests/unit/ledger-colors.test.mts).
 *
 * Decorative: the language's name always comes next to it, so screen readers skip the flag.
 */

function UnitedStates() {
  const stripe = 20 / 13;
  return (
    <>
      <rect width="30" height="20" fill="#FFFFFF" />
      {Array.from({ length: 7 }, (_, i) => (
        <rect key={i} y={i * 2 * stripe} width="30" height={stripe} fill="#B22234" />
      ))}
      <rect width="12" height={stripe * 7} fill="#3C3B6E" />
      {/* At this size the 50 stars read as a few rows of dots. */}
      {[1.6, 4.2, 6.8, 9.4].map((y, row) =>
        [1.5, 3.7, 5.9, 8.1, 10.3].map((x) => (
          <circle key={`${row}-${x}`} cx={row % 2 ? x + 1.1 : x} cy={y} r="0.55" fill="#FFFFFF" />
        ))
      )}
    </>
  );
}

function Lebanon() {
  return (
    <>
      <rect width="30" height="20" fill="#FFFFFF" />
      <rect width="30" height="5" fill="#ED1C24" />
      <rect y="15" width="30" height="5" fill="#ED1C24" />
      {/* The cedar: three tiers of branches on a short trunk. */}
      <path d="M15 5.6 18.6 9h-1.5l2.9 2.7h-2.1l3.1 2.5H9l3.1-2.5H10L12.9 9h-1.5Z" fill="#00A651" />
      <rect x="14.4" y="14.2" width="1.2" height="0.8" fill="#00A651" />
    </>
  );
}

function France() {
  return (
    <>
      <rect width="10" height="20" fill="#002654" />
      <rect x="10" width="10" height="20" fill="#FFFFFF" />
      <rect x="20" width="10" height="20" fill="#CE1126" />
    </>
  );
}

const drawings: Record<Locale, () => ReactElement> = { en: UnitedStates, ar: Lebanon, fr: France };

export function Flag({ locale, className }: { locale: Locale; className?: string }) {
  const Drawing = drawings[locale];
  return (
    <svg
      viewBox="0 0 30 20"
      aria-hidden
      focusable="false"
      data-flag={locale}
      // A hairline border keeps the white parts of a flag visible on a white page.
      className={cn("h-3.5 w-[21px] shrink-0 overflow-hidden rounded-[2px] ring-1 ring-border", className)}
    >
      <Drawing />
    </svg>
  );
}
