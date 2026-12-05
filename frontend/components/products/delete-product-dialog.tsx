"use client";

import { mainButtonClass } from "@/components/app/button-styles";
import { Modal } from "@/components/app/modal";
import { Button } from "@/components/ui/button";
import { fill } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type DeleteProductDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Name of the product about to be deleted. */
  productName: string;
  strings: Dictionary["products"];
  onConfirm: () => void;
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * Asks before deleting a product (Ledger: "Deleting something for good: Button, danger, after a confirm").
 * Cancel comes first, so it's the button focus lands on: pressing Enter by reflex doesn't delete.
 */
export function DeleteProductDialog({
  open,
  onOpenChange,
  productName,
  strings,
  onConfirm,
  onCloseAutoFocus,
}: DeleteProductDialogProps) {
  const text = strings.deleteDialog;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={fill(text.title, { product: productName })}
      description={text.line}
      closeLabel={strings.close}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {/* Phones: Cancel on top, the destructive button below it. From 640px: side by side at the end. */}
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
          className={mainButtonClass}
        >
          {text.cancel}
        </Button>
        <Button
          type="button"
          onClick={onConfirm}
          className={cn(mainButtonClass, "bg-danger-solid text-on-danger hover:bg-danger")}
        >
          {text.confirm}
        </Button>
      </div>
    </Modal>
  );
}
