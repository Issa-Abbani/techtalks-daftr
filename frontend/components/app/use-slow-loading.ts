"use client";

import { useEffect, useState } from "react";

/** How long a request may take before its skeleton shows. Quicker answers just appear. */
const SKELETON_DELAY_MS = 200;

/**
 * Whether to show a list's skeleton: only when what's asked for (`wanted`, e.g. "page 2,
 * search milk") still isn't what's on screen (`shown`) after a moment. Fast answers never flash
 * a skeleton; slow ones (a phone on a weak connection) show one until the data arrives.
 */
export function useSlowLoading(wanted: string, shown: string) {
  // The request the delay ran out for.
  const [slow, setSlow] = useState<string>();

  useEffect(() => {
    if (wanted === shown) return;
    const timer = setTimeout(() => setSlow(wanted), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [wanted, shown]);

  return wanted !== shown && slow === wanted;
}
