"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";

import { TextField } from "@/components/auth/text-field";
import { mainButtonClass } from "@/components/app/button-styles";
import { Modal } from "@/components/app/modal";
import { ChoiceField } from "@/components/app/choice-field";
import { BarcodeLabel, type LabelSize } from "@/components/products/barcode-label";
import { Button } from "@/components/ui/button";
import { fill } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import { parseAmount, type Product } from "@/lib/products";
import { cn } from "@/lib/utils";

type LabelPrintDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The products to print labels for, each with its barcode as an EAN-13: one, or several picked together. */
  labels: ProductLabel[];
  strings: Dictionary["products"];
};

export type ProductLabel = { product: Product; ean: string };

const MAX_COPIES = 100;

// What each size prints on. A label printer takes one 40x30 mm label per page; an A4 sticker
// sheet has 3 columns of 8 labels, each 70x37 mm, edge to edge.
const PAGE: Record<LabelSize, string> = {
  label: "@page { size: 40mm 30mm; margin: 0; }",
  sheet: "@page { size: A4; margin: 0; }",
};

/**
 * Prints barcode labels for one product, or several at once (so many of each), through the
 * browser's print dialog, so any printer works: a thermal label printer or an office printer
 * with sticker sheets.
 */
export function LabelPrintDialog({ open, onOpenChange, labels, strings }: LabelPrintDialogProps) {
  const text = strings.labels;

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={text.title} description={text.line} closeLabel={strings.close}>
      {/* Starts fresh (1 label of each) for each product or selection. */}
      {labels.length > 0 ? (
        <LabelForm key={labels.map((label) => label.product.id).join()} labels={labels} strings={strings} onCancel={() => onOpenChange(false)} />
      ) : null}
    </Modal>
  );
}

function LabelForm({
  labels,
  strings,
  onCancel,
}: {
  labels: ProductLabel[];
  strings: Dictionary["products"];
  onCancel: () => void;
}) {
  const text = strings.labels;
  const [copiesText, setCopiesText] = useState("1");
  const [size, setSize] = useState<LabelSize>("label");
  const [showError, setShowError] = useState(false);

  const copies = parseAmount(copiesText);
  const copiesValid = copies !== null && Number.isInteger(copies) && copies >= 1 && copies <= MAX_COPIES;
  const { product, ean } = labels[0];

  function print() {
    if (!copiesValid) return setShowError(true);
    window.print();
  }

  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      {/* What one label looks like, at about its printed size. */}
      <figure aria-label={text.preview} className="mx-auto w-full max-w-60 rounded-[8px] border border-border p-2">
        <div className="aspect-[4/3]">
          <BarcodeLabel name={product.name} price={product.unitPrice} ean={ean} size="label" />
        </div>
      </figure>
      {labels.length > 1 ? (
        <p className="text-center text-sm text-muted-foreground">{fill(strings.bulk.more, { count: labels.length - 1 })}</p>
      ) : null}

      {/* The size names are long, so they get most of the row. */}
      <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 sm:gap-4">
        <TextField
          label={text.copiesLabel}
          name="copies"
          value={copiesText}
          onChange={(event) => {
            setCopiesText(event.target.value);
            setShowError(false);
          }}
          inputMode="numeric"
          autoComplete="off"
          dir="ltr"
          className="h-11 tabular-nums rtl:text-end sm:h-13"
          error={showError ? text.copiesInvalid : undefined}
        />
        <ChoiceField
          label={text.sizeLabel}
          name="size"
          value={size}
          onValueChange={(next) => setSize(next as LabelSize)}
          options={(["label", "sheet"] as const).map((value) => ({ value, label: text.sizes[value] }))}
          className="h-11 sm:h-13"
        />
      </div>

      <div className="grid grid-cols-2 gap-2 pt-1 sm:flex sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} className={cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6")}>
          {text.cancel}
        </Button>
        <Button type="button" onClick={print} className={cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6")}>
          <Printer className="size-5" aria-hidden />
          {text.print}
        </Button>
      </div>

      {/* The labels to print. Hidden on screen; when printing, globals.css prints only these. */}
      {createPortal(
        <div data-print-labels className={cn("hidden print:block", size === "sheet" && "print:grid print:grid-cols-3")}>
          <style>{PAGE[size]}</style>
          {/* All of one product's labels, then the next one's, so they stack together. */}
          {labels.flatMap((label) =>
            Array.from({ length: copiesValid ? copies : 0 }, (_, i) => (
              <div
                key={`${label.product.id}-${i}`}
                className={cn(size === "label" ? "h-[30mm] w-[40mm] break-after-page last:break-after-auto" : "h-[37mm] w-[70mm] break-inside-avoid")}
              >
                <BarcodeLabel name={label.product.name} price={label.product.unitPrice} ean={label.ean} size={size} />
              </div>
            ))
          )}
        </div>,
        document.body
      )}
    </div>
  );
}
