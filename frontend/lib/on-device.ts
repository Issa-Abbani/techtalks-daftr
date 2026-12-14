/*
 * Small things kept in this browser (localStorage): unfinished forms, so a closed window or a
 * reload doesn't lose typing, and the last choices made, to start the next form with.
 * Reading or saving can fail (private windows, full storage); the app then works without it.
 */

/** What's kept, by name. */
type SavedName = "draft:product" | "draft:stock" | "draft:sale" | "last:product" | "hidden:checklist";

/** On <html> when the first-run checklist was hidden; set by the boot script before the page is drawn. */
export const CHECKLIST_HIDDEN_CLASS = "hide-checklist";

/** The name it has in localStorage (the boot script reads one too). */
export const keyOf = (name: SavedName) => `daftr:${name}`;

/** What was kept under a name, or null when there's nothing (or it can't be read). */
export function readSaved<T>(name: SavedName): T | null {
  try {
    return JSON.parse(localStorage.getItem(keyOf(name)) ?? "null") as T | null;
  } catch {
    return null;
  }
}

/** Forgets unfinished forms, when someone logs out: the next person here shouldn't see them. */
export function forgetDrafts() {
  keepSaved("draft:product", null);
  keepSaved("draft:stock", null);
  keepSaved("draft:sale", null);
  keepSaved("last:product", null);
}

/** Keeps a value under a name; null removes it. */
export function keepSaved(name: SavedName, value: object | null) {
  try {
    if (value === null) localStorage.removeItem(keyOf(name));
    else localStorage.setItem(keyOf(name), JSON.stringify(value));
  } catch {
    // Not kept; nothing else depends on it.
  }
}
