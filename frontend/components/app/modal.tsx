"use client";

import { useRef, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";

type ModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** One short line under the title, read out with it when the modal opens. */
  description?: string;
  /** Words on the close (X) button for screen readers, e.g. "Close". */
  closeLabel: string;
  /**
   * Runs as the modal closes, before focus goes back to the element that opened it.
   * Call event.preventDefault() to send focus somewhere else instead.
   */
  onCloseAutoFocus?: (event: Event) => void;
  children: ReactNode;
};

/**
 * A dialog over the page, for one task like adding a product or confirming a delete.
 *
 * Built on Radix Dialog, which handles the hard parts: focus moves into the modal and
 * stays there, Escape and the X close it, the page behind is hidden from screen readers
 * and can't scroll. On close, focus goes back to the button that opened it (see returnFocus).
 *
 * Styled like a Ledger card (`surface`, 1px border, 12px corners), floating on a soft shadow
 * (`surface-float`) over a blurred page. Phones get tighter
 * margins and spacing. On short screens (a phone with the keyboard open) the content scrolls inside.
 * Focus starts on the first thing you can tap inside `children`, so put the safe choice first.
 */
export function Modal({ open, onOpenChange, title, description, closeLabel, onCloseAutoFocus, children }: ModalProps) {
  // Radix only returns focus to its own Dialog.Trigger. Our modals open from ordinary buttons,
  // so remember what had focus when the modal opened and give focus back to it on close.
  const openedFrom = useRef<HTMLElement | null>(null);

  function rememberOpener() {
    // Runs just before focus moves into the modal, so this is still the button that opened it.
    openedFrom.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  function returnFocus(event: Event) {
    onCloseAutoFocus?.(event); // the screen may send focus elsewhere (it calls preventDefault)
    if (event.defaultPrevented) return;
    event.preventDefault();
    // The opener may be gone (a deleted product's button); then the browser keeps focus on the page.
    if (openedFrom.current?.isConnected) openedFrom.current.focus();
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        {/* A soft blur behind the dialog keeps the page there but out of the way. */}
        <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim backdrop-blur-[3px] motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0 motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0" />
        <Dialog.Content
          onOpenAutoFocus={rememberOpener}
          onCloseAutoFocus={returnFocus}
          // Without a description, tell Radix there's none on purpose (it warns otherwise).
          {...(description ? {} : { "aria-describedby": undefined })}
          className="fixed inset-x-3 top-1/2 z-50 mx-auto flex max-h-[calc(100dvh-1.5rem)] max-w-lg -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-lg border border-border bg-surface p-4 text-ink surface-float sm:inset-x-4 sm:max-h-[calc(100dvh-2rem)] sm:gap-5 sm:p-6 motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0 motion-safe:data-[state=closed]:zoom-out-95 motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95"
        >
          {/* pe-12 keeps a long title clear of the close button in the corner. */}
          <div className="flex flex-col gap-1 pe-12">
            <Dialog.Title className="text-lg font-semibold text-ink sm:text-xl">{title}</Dialog.Title>
            {description ? (
              <Dialog.Description className="text-sm text-muted-foreground">{description}</Dialog.Description>
            ) : null}
          </div>

          {children}

          {/* Last in the page order, so opening the modal focuses its content rather than this X. */}
          <Dialog.Close
            aria-label={closeLabel}
            title={closeLabel}
            className="absolute end-2 top-2 inline-flex size-11 items-center justify-center rounded-[8px] text-muted-foreground hover:bg-primary-soft hover:text-ink"
          >
            <X className="size-6" aria-hidden />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
