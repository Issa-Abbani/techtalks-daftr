"use client";

import { useEffect, useState } from "react";

import { needsAttention, todayIso } from "@/lib/products";
import type { ProductsApi } from "@/lib/products-api";
import { shopNow } from "@/lib/sales-api";

/**
 * How many products need attention now: low, out of stock, expired or about to expire. Follows
 * every change made to the products. Null until it has been counted.
 */
export function useAttentionCount(api: ProductsApi) {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let stale = false;
    const recount = () =>
      void api.listAllProducts().then(
        (products) => {
          const today = todayIso(shopNow());
          if (!stale) setCount(products.filter((product) => needsAttention(product, today)).length);
        },
        () => {} // no number rather than a wrong one
      );
    recount();
    const stopListening = api.onStockChange(recount);
    return () => {
      stale = true;
      stopListening();
    };
  }, [api]);

  return count;
}
