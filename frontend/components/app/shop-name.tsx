"use client";

import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { useMe } from "@/lib/me";

/** The signed-in user's business name, from the backend ("" until it has loaded). Sample builds use the sample shop's. */
export function useShopName(sampleName: string) {
  const me = useMe(!USE_SAMPLE_DATA);
  return USE_SAMPLE_DATA ? sampleName : (me?.organization.name ?? "");
}

export function ShopName({ sampleName }: { sampleName: string }) {
  return useShopName(sampleName);
}
