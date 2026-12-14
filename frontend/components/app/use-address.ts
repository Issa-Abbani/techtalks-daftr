"use client";

import { useEffect, useEffectEvent, type MouseEvent } from "react";

const ADDRESS_EVENT = "daftr:address";

/**
 * Keeps a list's search, filters and page in the address (/products?q=milk&page=2), so a reload,
 * the Back button or a shared link shows the same view. `values` is what the list shows now;
 * a "" leaves that name out. `follow` runs when the page opens (or comes back, or followAddress is
 * called) with the address's values, to show them. `asked` says it was a
 * link followed on the page itself, so an address without values means "show everything" rather
 * than "as it was left". Names not in `values` are left alone.
 */
export function useAddress(values: Record<string, string>, follow: (get: (name: string) => string | null, asked: boolean) => void) {
  const show = useEffectEvent((asked: boolean) => {
    const params = new URLSearchParams(window.location.search);
    follow((name) => params.get(name), asked);
  });

  // The address is outside React: bring it into the list's state.
  useEffect(() => {
    const sync = (asked: boolean) => show(asked);
    sync(false);
    const listen = () => sync(true);
    window.addEventListener(ADDRESS_EVENT, listen);
    return () => window.removeEventListener(ADDRESS_EVENT, listen);
  }, []);

  const key = JSON.stringify(values);
  useEffect(() => {
    const address = new URL(window.location.href);
    for (const [name, value] of Object.entries(JSON.parse(key) as Record<string, string>)) {
      if (value) address.searchParams.set(name, value);
      else address.searchParams.delete(name);
    }
    if (address.href !== window.location.href) window.history.replaceState(null, "", address);
  }, [key]);
}

/** Shows another view of the page you're already on, e.g. one category's products: its address, followed. */
export function followAddress(href: string) {
  window.history.replaceState(null, "", href);
  window.dispatchEvent(new Event(ADDRESS_EVENT));
}

/** For a link's onClick: on the page it belongs to, follows the address instead of loading the page again. */
export function followOnSamePage(event: MouseEvent, href: string) {
  const opensElsewhere = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  if (opensElsewhere || new URL(href, window.location.href).pathname !== window.location.pathname) return;
  event.preventDefault();
  followAddress(href);
}

/** Drops one-time names (?new=1, ?product=milk) from the address, so a reload doesn't repeat them. */
export function dropFromAddress(...names: string[]) {
  const address = new URL(window.location.href);
  for (const name of names) address.searchParams.delete(name);
  window.history.replaceState(null, "", address);
}

/** A page number from the address: 2 for "2"; 1 for anything else. */
export function pageFrom(value: string | null) {
  const page = Number(value);
  return Number.isInteger(page) && page > 0 ? page : 1;
}
