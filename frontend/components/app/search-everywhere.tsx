"use client";

import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { ArrowRight, Package, Plus, ScanBarcode, Search, Tags, X, type LucideIcon } from "lucide-react";

import { BarcodeScanner, useCanScan } from "@/components/app/barcode-scanner";
import { followAddress } from "@/components/app/use-address";
import { fill, formatPrice } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { ALL_CATEGORIES, normalizeForSearch } from "@/lib/products";
import { productsApiFor, type ProductsApi, type SampleShop } from "@/lib/products-api";
import { productPath, productsInCategoryPath } from "@/lib/routes";
import { productWithCode } from "@/lib/sales";
import { cn } from "@/lib/utils";

/** Somewhere to go: a page, or an action's form. */
export type SearchLink = { label: string; href: string };

type SearchStrings = Dictionary["search"];

type SearchProviderProps = {
  lang: Locale;
  seed: SampleShop;
  /** "Record sale", "Add product"…: shown first, before anything is typed. */
  actions: SearchLink[];
  /** Every page of the app, by name. */
  pages: SearchLink[];
  strings: SearchStrings;
  scanner: Dictionary["products"]["scanner"];
  closeLabel: string;
  children: ReactNode;
};

type Result = SearchLink & { id: string; detail?: string; Icon: LucideIcon };
type Group = { title: string; results: Result[] };

/** How many products and categories show at once: enough to pick from, short enough to take in. */
const MAX_RESULTS = 5;
const SEARCH_DELAY_MS = 150;

const OpenSearch = createContext<() => void>(() => {});

/**
 * One search for everything: products (by name or barcode), categories, pages and actions.
 * Opens from the search button (SearchButton: an icon in the phone's top bar, a box in the side
 * rail) or with Ctrl+K (⌘K on a Mac) from anywhere in the app. Arrow keys move, Enter opens; a
 * scanned barcode opens its product.
 */
export function SearchProvider({ children, ...searchProps }: SearchProviderProps) {
  const [open, setOpen] = useState(false);
  const openedFrom = useRef<HTMLElement | null>(null);

  useEffect(() => {
    function listen(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      event.preventDefault(); // the browser's own Ctrl+K
      // Not over another window, which may hold unsaved typing.
      if (!document.querySelector('[role="dialog"]')) setOpen(true);
    }
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  }, []);

  return (
    <OpenSearch.Provider value={() => setOpen(true)}>
      {children}
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim backdrop-blur-[3px] motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0 motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0" />
          <Dialog.Content
            aria-describedby={undefined}
            onOpenAutoFocus={() => {
              openedFrom.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (openedFrom.current?.isConnected) openedFrom.current.focus();
            }}
            // Near the top, so the results have room above a phone's keyboard.
            className="fixed inset-x-3 top-3 z-50 mx-auto flex max-h-[calc(100dvh-1.5rem)] max-w-xl flex-col overflow-hidden rounded-lg border border-border bg-surface text-ink surface-float sm:top-[12vh] sm:max-h-[70vh] motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0 motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:slide-in-from-top-2"
          >
            <Dialog.Title className="sr-only">{searchProps.strings.title}</Dialog.Title>
            <SearchBox {...searchProps} onDone={() => setOpen(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </OpenSearch.Provider>
  );
}

/** Opens the search: an icon for the phone's top bar, or a box with its shortcut for the side rail. */
export function SearchButton({ strings, compact = false }: { strings: SearchStrings; compact?: boolean }) {
  const openSearch = useContext(OpenSearch);
  return compact ? (
    <button
      type="button"
      aria-label={strings.title}
      onClick={openSearch}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-[8px] text-ink hover:bg-primary-soft"
    >
      <Search className="size-5" aria-hidden />
    </button>
  ) : (
    <button
      type="button"
      aria-label={strings.title}
      aria-keyshortcuts="Control+K Meta+K"
      onClick={openSearch}
      className="mb-2 flex min-h-11 items-center gap-3 rounded-[8px] border border-border-strong px-3 text-muted-foreground hover:border-ink"
    >
      <Search className="size-5 shrink-0" aria-hidden />
      <span className="flex-1 text-start">{strings.button}</span>
      <kbd data-i18n-ignore dir="ltr" className="rounded-[4px] border border-border px-1.5 font-sans text-xs">
        {strings.shortcut}
      </kbd>
    </button>
  );
}

async function findEverything(api: ProductsApi, text: string, { lang, actions, pages, strings }: Omit<SearchProviderProps, "children">): Promise<Group[]> {
  const wanted = normalizeForSearch(text);
  const matches = (link: SearchLink) => normalizeForSearch(link.label).includes(wanted);
  const links = (from: SearchLink[], Icon: LucideIcon): Result[] => from.filter(matches).map((link) => ({ ...link, id: link.href, Icon }));
  if (!wanted) {
    return [
      { title: strings.actions, results: links(actions, Plus) },
      { title: strings.pages, results: links(pages, ArrowRight) },
    ];
  }

  // When the shop can't be reached, pages and actions are still found.
  const [items, categories] = await Promise.all([
    api.listProducts({ page: 1, search: text, categoryId: ALL_CATEGORIES }).then((found) => found.items, () => []),
    api.listCategories().catch(() => []),
  ]);
  // A whole barcode is one product and nothing else.
  const scanned = productWithCode(items, text);
  return [
    {
      title: strings.products,
      results: (scanned ? [scanned] : items.slice(0, MAX_RESULTS)).map((product) => ({
        id: `product-${product.id}`,
        label: product.name,
        detail: formatPrice(product.unitPrice),
        href: productPath(lang, product.id),
        Icon: Package,
      })),
    },
    {
      title: strings.categories,
      results: categories
        .filter((category) => normalizeForSearch(category.name).includes(wanted))
        .slice(0, MAX_RESULTS)
        .map((category) => ({
          id: `category-${category.id}`,
          label: category.name,
          href: productsInCategoryPath(lang, category.id),
          Icon: Tags,
        })),
    },
    { title: strings.actions, results: links(actions, Plus) },
    { title: strings.pages, results: links(pages, ArrowRight) },
  ];
}

function SearchBox({ onDone, ...props }: Omit<SearchProviderProps, "children"> & { onDone: () => void }) {
  const { lang, seed, strings, scanner, closeLabel } = props;
  const router = useRouter();
  const listId = useId();
  const canScan = useCanScan();
  const [api] = useState(() => productsApiFor(seed, lang));
  const [scanning, setScanning] = useState(false);
  const [query, setQuery] = useState("");
  // What was found, and for which text: Enter never opens the results of an older one.
  const [found, setFound] = useState<{ query: string; groups: Group[] }>({ query: "", groups: [] });
  const [active, setActive] = useState(0);

  const find = useEffectEvent(async (text: string) => ({ query: text, groups: await findEverything(api, text, props) }));
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(
      () => {
        void find(query).then((result) => {
          if (stale) return;
          setFound(result);
          setActive(0);
        });
      },
      query ? SEARCH_DELAY_MS : 0
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query]);

  const groups = found.groups.filter((group) => group.results.length > 0);
  const results = groups.flatMap((group) => group.results);

  function open(href: string) {
    onDone();
    // On the page it belongs to, only the address's ?values change; the page follows them.
    if (new URL(href, window.location.href).pathname === window.location.pathname) followAddress(href);
    else router.push(href);
  }

  /** Enter or a scan: opens the highlighted result, searching first if the text is newer than the results. */
  async function openFirst(text: string) {
    if (text === found.query) {
      if (results[active]) open(results[active].href);
      return;
    }
    const [first] = (await findEverything(api, text, props)).flatMap((group) => group.results);
    if (first) open(first.href);
    else setQuery(text);
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length === 0) return;
      const next = (active + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
      setActive(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      void openFirst(query);
    }
  }

  return (
    <>
      <div className="flex items-center gap-1 border-b border-border ps-4 pe-1">
        <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleKeyDown}
          aria-label={strings.title}
          placeholder={strings.placeholder}
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={results.length > 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          className="h-14 min-w-0 flex-1 bg-transparent px-2 text-base text-ink outline-none! placeholder:text-muted-foreground"
        />
        {canScan ? (
          <button
            type="button"
            aria-label={scanner.button}
            title={scanner.button}
            onClick={() => setScanning(true)}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-[8px] text-primary hover:bg-primary-soft"
          >
            <ScanBarcode className="size-6" aria-hidden />
          </button>
        ) : null}
        <Dialog.Close
          aria-label={closeLabel}
          title={closeLabel}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground hover:bg-primary-soft hover:text-ink"
        >
          <X className="size-6" aria-hidden />
        </Dialog.Close>
      </div>

      <div className="overflow-y-auto overscroll-contain p-2">
        <div id={listId} role="listbox" aria-label={strings.title}>
          {groups.map((group, groupIndex) => {
            const before = groups.slice(0, groupIndex).reduce((sum, each) => sum + each.results.length, 0);
            return (
              <div key={group.title} role="group" aria-labelledby={`${listId}-group-${groupIndex}`}>
                <p id={`${listId}-group-${groupIndex}`} className="px-3 pt-2 pb-1 text-sm font-medium text-muted-foreground">
                  {group.title}
                </p>
                {group.results.map((result, i) => {
                  const index = before + i;
                  return (
                    <div
                      key={result.id}
                      id={`${listId}-${index}`}
                      role="option"
                      aria-selected={index === active}
                      onMouseMove={() => setActive(index)}
                      onClick={() => open(result.href)}
                      className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-[8px] px-3 py-2", index === active && "bg-primary-soft")}
                    >
                      <result.Icon
                        className={cn("size-5 shrink-0 text-muted-foreground", result.Icon === ArrowRight && "rtl:-scale-x-100")}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1 break-words">{result.label}</span>
                      {result.detail ? (
                        <span dir="ltr" className="text-sm text-muted-foreground tabular-nums">
                          {result.detail}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
        {/* Always here, so it's read out when it appears. */}
        <p role="status" className={cn("text-base text-muted-foreground", query && found.query === query && results.length === 0 && "px-3 py-4")}>
          {query && found.query === query && results.length === 0 ? fill(strings.none, { query: query.trim() }) : ""}
        </p>
      </div>

      <BarcodeScanner open={scanning} onOpenChange={setScanning} strings={scanner} closeLabel={closeLabel} onDetected={(code) => void openFirst(code)} />
    </>
  );
}
