"use client";

import { mainButtonClass } from "@/components/app/button-styles";
import { Modal } from "@/components/app/modal";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ConfirmDeleteDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "Delete Butter croissant?" or "Delete 3 products?" */
  title: string;
  /** What deleting does, e.g. "You can't undo this." */
  line: string;
  /** The red button: "Delete product". */
  confirmLabel: string;
  cancelLabel: string;
  closeLabel: string;
  onConfirm: () => void;
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * Asks before deleting something, one thing or several (Ledger: "Deleting something for good:
 * Button, danger, after a confirm"). Cancel comes first, so it's the button focus lands on:
 * pressing Enter by reflex doesn't delete.
 */
export function ConfirmDeleteDialog({
  open,
  onOpenChange,
  title,
  line,
  confirmLabel,
  cancelLabel,
  closeLabel,
  onConfirm,
  onCloseAutoFocus,
}: ConfirmDeleteDialogProps) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={line}
      closeLabel={closeLabel}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {/* Phones: Cancel on top, the destructive button below it. From 640px: side by side at the end. */}
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className={mainButtonClass}>
          {cancelLabel}
        </Button>
        <Button
          type="button"
          onClick={onConfirm}
          className={cn(mainButtonClass, "bg-danger-solid text-on-danger hover:bg-danger")}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
