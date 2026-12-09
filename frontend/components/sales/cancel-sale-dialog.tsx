"use client";

import { useState } from "react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Modal } from "@/components/app/modal";
import { TextField } from "@/components/auth/text-field";
import { Button } from "@/components/ui/button";
import { fill } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Longest reason the database keeps (sale.void_reason). */
const REASON_MAX = 300;

type CancelSaleDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When the sale was, as shown in the list: "4 Dec, 10:31". */
  saleTime: string;
  /** What it came to: "$12.50". */
  saleTotal: string;
  strings: Dictionary["sales"];
  onConfirm: (reason: string) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * Asks before cancelling a sale (the database's "void"). Cancelling can't be undone, so the
 * destructive button is red and comes last; "Keep sale" comes before it.
 * There's no form here on purpose: pressing Enter in the reason box doesn't cancel the sale.
 */
export function CancelSaleDialog({
  open,
  onOpenChange,
  saleTime,
  saleTotal,
  strings,
  onConfirm,
  onCloseAutoFocus,
}: CancelSaleDialogProps) {
  const text = strings.cancelDialog;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={fill(text.title, { time: saleTime })}
      description={fill(text.line, { total: saleTotal })}
      closeLabel={strings.close}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {/* Only in the page while the modal is open, so the reason starts empty every time. */}
      <CancelSaleChoice strings={strings} onKeep={() => onOpenChange(false)} onConfirm={onConfirm} />
    </Modal>
  );
}

function CancelSaleChoice({
  strings,
  onKeep,
  onConfirm,
}: {
  strings: Dictionary["sales"];
  onKeep: () => void;
  onConfirm: (reason: string) => void;
}) {
  const text = strings.cancelDialog;
  const [reason, setReason] = useState("");

  return (
    <>
      <TextField
        label={text.reasonLabel}
        name="reason"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        placeholder={text.reasonPlaceholder}
        maxLength={REASON_MAX}
        autoComplete="off"
      />
      {/* Phones: Keep sale on top, the destructive button below it. From 640px: side by side at the end. */}
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onKeep} className={mainButtonClass}>
          {text.keep}
        </Button>
        <Button
          type="button"
          onClick={() => onConfirm(reason)}
          className={cn(mainButtonClass, "bg-danger-solid text-on-danger hover:bg-danger")}
        >
          {text.confirm}
        </Button>
      </div>
    </>
  );
}
