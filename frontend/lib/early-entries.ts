/*
 * Barcode scans made while a page is still loading.
 *
 * A USB or Bluetooth scanner types a code and presses Enter. Before React has started on the
 * page, nothing handles that Enter: the browser would submit the form the box is in and reload
 * the page, and the scan would be lost. So the boot script (lib/boot-script.ts) stops forms
 * marked with JS_ONLY_FORM from submitting by themselves, and keeps what was entered in a box
 * marked with KEEPS_EARLY_ENTRIES, clearing the box for the next scan. Once the page has
 * started, the box takes those entries with takeEarlyEntries() and handles them in order.
 */

/** Put on a <form> that only works with JavaScript: the browser never submits it by itself. */
export const JS_ONLY_FORM = { "data-js-only": "" };

/** Put on a text box whose Enter presses before the page has started should be kept. */
export const KEEPS_EARLY_ENTRIES = { "data-keeps-early-entries": "" };

/** Where the boot script keeps the entries: a list of { name, value } on window. */
export const EARLY_ENTRIES_KEY = "__daftrEarlyEntries";

type EarlyEntry = { name: string; value: string };

/** The entries made in the box called `name` before the page started, oldest first. Each is handed out once. */
export function takeEarlyEntries(name: string): string[] {
  const store = window as unknown as Record<string, EarlyEntry[] | undefined>;
  const all = store[EARLY_ENTRIES_KEY] ?? [];
  store[EARLY_ENTRIES_KEY] = all.filter((entry) => entry.name !== name);
  return all.filter((entry) => entry.name === name).map((entry) => entry.value);
}
