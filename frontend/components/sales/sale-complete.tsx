"use client";

import { useEffect, useRef } from "react";
import { MessageCircle, Plus, Undo2 } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Button } from "@/components/ui/button";
import { fill, formatAsOf, formatPrice, formatQuantity } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import type { Product } from "@/lib/products";
import { saleTotal, type Sale } from "@/lib/sales";

type SaleCompleteProps = {
  lang: Locale;
  sale: Sale;
  /** The products in the sale, by id. */
  products: Map<string, Product>;
  /** What to give back, when the customer's payment was typed in. */
  change: number | null;
  /** On top of the receipt. */
  shopName: string;
  strings: Dictionary["sales"];
  units: Dictionary["products"]["units"];
  onNewSale: () => void;
  /** Left out for people who may not cancel sales. */
  onUndo?: () => void;
};

/**
 * What the till shows once a sale is recorded: the change to give, what was sold, and what's next.
 * New sale has the focus, so Enter starts the next one; so does scanning its first product
 * (Checkout listens for that). The receipt opens WhatsApp with the text written.
 */
export function SaleComplete({ lang, sale, products, change, shopName, strings, units, onNewSale, onUndo }: SaleCompleteProps) {
  const text = strings.checkout.complete;
  const newSaleRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    newSaleRef.current?.focus();
  }, []);

  const lines = sale.items.map((item) => {
    const product = products.get(item.productId)!;
    return {
      id: item.productId,
      text: fill(strings.item, { product: product.name, quantity: formatQuantity(lang, item.quantity, units[product.unit].amount) }),
      amount: formatPrice(saleTotal([item])),
    };
  });
  const receipt = [
    shopName,
    formatAsOf(lang, new Date(sale.soldAt)),
    "",
    ...lines.map((line) => `${line.text}: ${line.amount}`),
    fill(text.receiptTotal, { total: formatPrice(sale.total) }),
    "",
    text.receiptThanks,
  ].join("\n");

  return (
    <>
      {change !== null && change >= 0 ? (
        <p className="flex flex-col">
          <span className="text-sm font-medium text-muted-foreground">{text.change}</span>
          <span dir="ltr" data-testid="change-due" className="text-[40px]/[48px] font-semibold text-ink tabular-nums rtl:text-end">
            {formatPrice(change)}
          </span>
        </p>
      ) : null}
      <ul data-stagger className="flex flex-col divide-y divide-border border-y border-border">
        {lines.map((line) => (
          <li key={line.id} className="flex items-baseline justify-between gap-3 py-2 text-base">
            <span className="min-w-0 break-words text-ink">{line.text}</span>
            <span dir="ltr" className="shrink-0 font-medium text-ink tabular-nums">
              {line.amount}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button ref={newSaleRef} type="button" onClick={onNewSale} className={mainButtonClass}>
          <Plus className="size-5" aria-hidden />
          {text.newSale}
        </Button>
        <Button asChild variant="outline" className={mainButtonClass}>
          <a href={`https://wa.me/?text=${encodeURIComponent(receipt)}`} target="_blank" rel="noopener noreferrer">
            <MessageCircle className="size-5" aria-hidden />
            {text.share}
          </a>
        </Button>
        {onUndo ? (
          <Button type="button" variant="outline" onClick={onUndo} className={mainButtonClass}>
            <Undo2 className="size-5 rtl:-scale-x-100" aria-hidden />
            {text.undo}
          </Button>
        ) : null}
      </div>
    </>
  );
}
