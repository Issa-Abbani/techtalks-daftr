"use client";

import { useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { CircleCheck, ScanBarcode } from "lucide-react";

import { BarcodeScanner, useCanScan } from "@/components/app/barcode-scanner";
import { TextField } from "@/components/auth/text-field";
import { KEEPS_EARLY_ENTRIES, takeEarlyEntries } from "@/lib/early-entries";
import { fill, formatPrice, formatQuantity } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import type { Product } from "@/lib/products";
import { productWithCode } from "@/lib/sales";

type ProductFinderProps = {
  lang: Locale;
  /** The box itself, so the page can put the cursor back in it after a sale. */
  inputRef: Ref<HTMLInputElement>;
  /** The shop's products whose name or barcode contains the text (the sales API's findProducts). */
  findProducts: (search: string) => Promise<Product[]>;
  /** Adds one of the product to the sale. */
  onPick: (product: Product) => void;
  /** An error about the sale as a whole, shown under the box: "Add at least one product". */
  saleError?: string;
  /** "Whole milk 1L added. This sale has 2 pcs.", after each product added. */
  status: string;
  strings: Dictionary["sales"]["checkout"];
  scanner: Dictionary["products"]["scanner"];
  units: Dictionary["products"]["units"];
  closeLabel: string;
};

/** How long typing has to pause before the search runs. Short: a till has to feel instant. */
const SEARCH_DELAY_MS = 150;

type FinderError = { code: "noProduct"; query: string } | { code: "pickOne" };

/**
 * The checkout's "Scan or search a product" box. Only the shop's own products can come out of
 * it, so a sale never includes something that isn't in your products.
 *
 * - A barcode scanner (USB or Bluetooth) types the code and presses Enter: the product with that
 *   barcode is added straight away. Scanning it again adds one more.
 * - Typing a name lists the matching products under the box (a combo box: arrow keys move through
 *   the list, Enter or a tap adds one). Enter with only one match adds it.
 * - On phones, the camera button reads the barcode instead (components/app/barcode-scanner.tsx).
 * Enter never records the sale, because scanners press it after every code.
 * Scans made while the page is still loading aren't lost: they're added once it has started.
 */
export function ProductFinder({
  lang,
  inputRef,
  findProducts,
  onPick,
  saleError,
  status,
  strings,
  scanner,
  units,
  closeLabel,
}: ProductFinderProps) {
  const listId = useId();
  const canScan = useCanScan();
  const [scanning, setScanning] = useState(false);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Product[]>([]);
  const [open, setOpen] = useState(false);
  // The highlighted match (arrow keys), or -1 for none.
  const [active, setActive] = useState(-1);
  const [error, setError] = useState<FinderError | null>(null);
  const ownInput = useRef<HTMLInputElement | null>(null);

  // Search once typing pauses. A slow answer to an older search is ignored.
  useEffect(() => {
    const text = query.trim();
    if (text === "") return;
    let stale = false;
    const timer = setTimeout(() => {
      void findProducts(text).then((found) => {
        if (stale) return;
        setMatches(found);
        setActive(-1);
        setOpen(true);
      });
    }, SEARCH_DELAY_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, findProducts]);

  // Catch up on what happened while the page was loading: scans (code + Enter) kept by the boot
  // script are added in order, and text typed without Enter becomes the search.
  const catchUp = useEffectEvent(async () => {
    const box = ownInput.current;
    const typed = box?.value ?? "";
    for (const code of takeEarlyEntries("find")) await lookUp(code);
    if (typed.trim()) changeText(typed);
  });

  useEffect(() => {
    void catchUp();
  }, []);

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function changeText(text: string) {
    setQuery(text);
    setError(null);
    if (text.trim() === "") {
      setMatches([]);
      close();
    }
  }

  function pick(product: Product) {
    onPick(product);
    setQuery("");
    setMatches([]);
    setError(null);
    close();
  }

  /** What Enter or a camera scan does with the text: find its product and add it. */
  async function lookUp(text: string) {
    const wanted = text.trim();
    if (wanted === "") return;
    // Empty the box at once, so a scanner's next code starts clean while this one is looked up.
    setQuery("");
    setMatches([]);
    close();

    const found = await findProducts(wanted);
    // A whole barcode wins; a name that only one product matches is just as clear.
    const product = productWithCode(found, wanted) ?? (found.length === 1 ? found[0] : undefined);
    if (product) return pick(product);

    // Give the text back to fix, unless something new was typed meanwhile.
    setQuery((current) => (current === "" ? wanted : current));
    if (found.length === 0) {
      setError({ code: "noProduct", query: wanted });
    } else {
      setMatches(found);
      setOpen(true);
      setError({ code: "pickOne" });
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!open || matches.length === 0) return;
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) =>
        current === -1 ? (step === 1 ? 0 : matches.length - 1) : (current + step + matches.length) % matches.length
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (open && matches[active]) pick(matches[active]);
      else void lookUp(query);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      close();
    }
  }

  const showList = open && matches.length > 0;
  const message = error
    ? error.code === "noProduct"
      ? fill(strings.errors.noProduct, { query: error.query })
      : strings.errors.pickOne
    : saleError;

  return (
    <div className="flex flex-col gap-2">
      <TextField
        ref={(node) => {
          ownInput.current = node;
          if (typeof inputRef === "function") inputRef(node);
          else if (inputRef) inputRef.current = node;
        }}
        {...KEEPS_EARLY_ENTRIES}
        label={strings.finderLabel}
        name="find"
        value={query}
        onChange={(event) => changeText(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={close}
        onFocus={() => matches.length > 0 && setOpen(true)}
        placeholder={strings.finderPlaceholder}
        hint={showList ? undefined : strings.finderHint}
        error={message}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="enter"
        endAction={
          canScan ? (
            <button
              type="button"
              aria-label={scanner.button}
              title={scanner.button}
              onClick={() => setScanning(true)}
              className="inline-flex size-11 items-center justify-center rounded-[8px] text-primary hover:bg-primary-soft"
            >
              <ScanBarcode className="size-6" aria-hidden />
            </button>
          ) : null
        }
      />

      {/* In the page's flow rather than floating over it, so nothing is hidden behind it on a phone. */}
      <ul
        id={listId}
        role="listbox"
        aria-label={strings.matchesLabel}
        hidden={!showList}
        className="overflow-hidden rounded-[8px] border border-border-strong bg-surface"
      >
        {matches.map((product, index) => (
          <li
            key={product.id}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === active}
            // Keeps the cursor in the box, so the next product can be scanned or typed right away.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(product)}
            className="flex min-h-14 cursor-pointer items-center justify-between gap-3 border-b border-border px-3 py-2 last:border-b-0 hover:bg-primary-soft aria-selected:bg-primary-soft"
          >
            <span className="flex min-w-0 flex-col">
              <span className="font-medium break-words text-ink">{product.name}</span>
              <span className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
                {product.sku ? (
                  <span dir="ltr" className="tabular-nums">
                    {product.sku}
                  </span>
                ) : null}
                <span>{fill(strings.inStock, { quantity: formatQuantity(lang, product.quantity, units[product.unit].amount) })}</span>
              </span>
            </span>
            <span dir="ltr" className="shrink-0 font-semibold tabular-nums text-ink">
              {formatPrice(product.unitPrice)}
            </span>
          </li>
        ))}
      </ul>
      {open && matches.length === 0 && !error ? (
        <p className="text-sm text-muted-foreground">{fill(strings.noMatches, { query: query.trim() })}</p>
      ) : null}

      {/* Always in the page (a live region that appears later may not be read out). */}
      <p role="status" className="flex items-start gap-2 text-sm font-medium text-success">
        {status ? (
          <>
            <CircleCheck className="mt-px size-[18px] shrink-0" aria-hidden />
            {status}
          </>
        ) : null}
      </p>

      <BarcodeScanner
        open={scanning}
        onOpenChange={setScanning}
        onDetected={(code) => void lookUp(code)}
        strings={scanner}
        closeLabel={closeLabel}
      />
    </div>
  );
}
