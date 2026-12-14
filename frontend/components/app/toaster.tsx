"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CircleAlert, CircleCheck, X } from "lucide-react";

/** How long a note stays. Longer with an action (Undo), so there's time to reach it. */
const SHOWN_MS = 4_000;
const WITH_ACTION_MS = 6_000;

export type Toast = {
  text: string;
  tone?: "success" | "danger";
  /** A button on the note, like Undo. Pressing it runs `onAction` and closes the note. */
  action?: { label: string; onAction: () => void };
};

type ToastContext = (toast: Toast) => void;

const Context = createContext<ToastContext>(() => {});

/** Shows a note: `const toast = useToast(); toast({ text: "Milk deleted.", action: { label: "Undo", ... } })`. */
export function useToast() {
  return useContext(Context);
}

/**
 * Small notes that confirm what just happened, at the bottom of the screen (above the phone tabs),
 * leaving on their own after a few seconds. Only the newest shows: a new one replaces it, as the
 * older message is already out of date. Pointing at a note keeps it there, so there's time to
 * reach its button; the keyboard can reach it too. Screen readers hear it politely.
 *
 * `closeLabel` is the close button's spoken name ("Close").
 */
export function ToastProvider({ closeLabel, children }: { closeLabel: string; children: ReactNode }) {
  const [toast, setToast] = useState<(Toast & { id: number }) | null>(null);
  const nextId = useRef(1);
  const [paused, setPaused] = useState(false);

  const show = useCallback((next: Toast) => {
    setPaused(false);
    setToast({ ...next, id: nextId.current++ });
  }, []);

  useEffect(() => {
    if (!toast || paused) return;
    const timer = setTimeout(() => setToast(null), toast.action ? WITH_ACTION_MS : SHOWN_MS);
    return () => clearTimeout(timer);
  }, [toast, paused]);

  const danger = toast?.tone === "danger";
  return (
    <Context.Provider value={show}>
      {children}
      {/* Above the phone's bottom tabs (61px); on wide screens at the bottom end of the page. */}
      <div
        // A polite live region rather than role="status": each page already has one of those.
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(77px+env(safe-area-inset-bottom))] z-[70] flex justify-center px-4 lg:bottom-6 lg:justify-end lg:px-6"
      >
        {toast ? (
          <div
            key={toast.id}
            data-testid="toast"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocus={() => setPaused(true)}
            onBlur={() => setPaused(false)}
            className="surface-float pointer-events-auto flex max-w-md items-center gap-3 rounded-lg border border-border bg-surface py-1.5 ps-4 pe-1.5 text-ink motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-4 motion-safe:duration-300"
          >
            {danger ? (
              <CircleAlert className="size-5 shrink-0 text-danger-solid" aria-hidden />
            ) : (
              <CircleCheck className="size-5 shrink-0 text-success" aria-hidden />
            )}
            <p className="min-w-0 flex-1 py-2 text-base font-medium break-words">{toast.text}</p>
            {toast.action ? (
              <button
                type="button"
                onClick={() => {
                  toast.action!.onAction();
                  setToast(null);
                }}
                className="inline-flex min-h-11 shrink-0 items-center rounded-[8px] px-3 text-base font-semibold text-primary hover:bg-primary-soft"
              >
                {toast.action.label}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label={closeLabel}
              title={closeLabel}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground hover:bg-primary-soft hover:text-ink"
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>
        ) : null}
      </div>
    </Context.Provider>
  );
}
