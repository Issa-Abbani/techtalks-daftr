import { Card } from "@/components/app/card";
import { formatPrice } from "@/lib/format";
import type { Product } from "@/lib/products";
import type { SaleLineValues } from "@/lib/sales";

type BestSellersProps = {
  title: string;
  /** What the shop sells most, best first. */
  products: Product[];
  /** The sale so far: a product already in it shows how many. */
  lines: SaleLineValues[];
  onPick: (product: Product) => void;
  /** After a mouse click: puts the cursor back in the scan box (a scanner's Enter would press the button again). */
  onClicked: () => void;
};

/** One-tap buttons for what the shop sells all day: each tap adds one, like scanning it. */
export function BestSellers({ title, products, lines, onPick, onClicked }: BestSellersProps) {
  return (
    <Card id="best-sellers" title={title}>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {products.map((product) => {
          const quantity = lines.find((line) => line.productId === product.id)?.quantity;
          return (
            <li key={product.id} className="flex">
              <button
                type="button"
                onClick={(event) => {
                  onPick(product);
                  // `detail` is 0 for the keyboard, where focus should stay put.
                  if (event.detail > 0) onClicked();
                }}
                className="flex min-h-16 w-full min-w-0 flex-col justify-between gap-1 rounded-[8px] border border-border-strong bg-surface px-3 py-2 text-start hover:border-primary hover:bg-primary-soft active:scale-[0.98]"
              >
                <span className="w-full text-sm font-medium break-words text-ink">{product.name}</span>
                <span className="flex w-full items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span dir="ltr" className="tabular-nums">
                    {formatPrice(product.unitPrice)}
                  </span>
                  {quantity ? (
                    <span dir="ltr" className="rounded-full bg-primary px-2 text-xs/5 font-semibold text-primary-foreground tabular-nums">
                      ×{quantity}
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
