"use client";

import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { useMe } from "@/lib/me";

/** The signed-in user's business name, from the backend. Sample builds show the sample shop's. */
export function ShopName({ sampleName }: { sampleName: string }) {
  const me = useMe(!USE_SAMPLE_DATA);
  if (USE_SAMPLE_DATA) return sampleName;
  return me?.organization.name ?? "";
}
