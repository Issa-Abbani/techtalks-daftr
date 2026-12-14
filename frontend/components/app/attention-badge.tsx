"use client";

import { useState } from "react";
import Link from "next/link";

import { followOnSamePage } from "@/components/app/use-address";
import { useAttentionCount } from "@/components/app/use-attention-count";
import { plural } from "@/lib/format";
import type { Locale } from "@/lib/i18n-config";
import type { AppNavLabels } from "@/components/app/nav-items";
import { productsApiFor, type SampleShop } from "@/lib/products-api";
import { productsNeedingAttentionPath } from "@/lib/routes";

type AttentionBadgeProps = { lang: Locale; seed: SampleShop; labels: AppNavLabels };

const numberClass =
  "grid h-5 min-w-5 place-items-center rounded-full bg-danger-solid px-1.5 text-xs font-semibold text-on-danger tabular-nums motion-safe:animate-in motion-safe:zoom-in-50";

function useBadge({ lang, seed, labels }: AttentionBadgeProps) {
  const [api] = useState(() => productsApiFor(seed, lang));
  const count = useAttentionCount(api);
  return count ? { count, label: plural(lang, count, labels.needAttention) } : null;
}

/** How many products need attention, on the phone's Products tab. Part of the tab: too small to tap by itself. */
export function AttentionNumber(props: AttentionBadgeProps) {
  const badge = useBadge(props);
  return badge ? (
    // Over the icon's corner; on the narrowest phones against the tab's edge, so it stays inside.
    <span
      data-testid="attention"
      className={`absolute start-1/2 top-1 ms-1.5 max-[359px]:start-auto max-[359px]:end-0 ${numberClass}`}
    >
      <span aria-hidden>{badge.count}</span>
      <span className="sr-only">{badge.label}</span>
    </span>
  ) : null;
}

/** The same number beside Products in the side rail, where it's a link to just those products. */
export function AttentionLink(props: AttentionBadgeProps) {
  const badge = useBadge(props);
  const href = productsNeedingAttentionPath(props.lang);
  return badge ? (
    <Link
      href={href}
      aria-label={badge.label}
      title={badge.label}
      data-testid="attention"
      onClick={(event) => followOnSamePage(event, href)}
      className="absolute end-0 top-0 grid h-full min-w-11 place-items-center rounded-[8px] hover:opacity-80"
    >
      <span className={numberClass}>{badge.count}</span>
    </Link>
  ) : null;
}
