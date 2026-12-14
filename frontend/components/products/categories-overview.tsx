"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, CircleAlert, CircleCheck, Pencil, Plus, Tags, Trash2 } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Card } from "@/components/app/card";
import { ConfirmDeleteDialog } from "@/components/app/confirm-delete-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { Pagination } from "@/components/app/pagination";
import { usePageTurn } from "@/components/app/use-page-turn";
import { LoadFailed } from "@/components/app/load-failed";
import { SampleTag } from "@/components/app/sample-tag";
import { SelectBox } from "@/components/app/select-box";
import { SelectionBar } from "@/components/app/selection-bar";
import { SkeletonRows } from "@/components/app/skeleton";
import { useToast } from "@/components/app/toaster";
import { useSlowLoading } from "@/components/app/use-slow-loading";
import { CategoryNameDialog } from "@/components/products/category-name-dialog";
import { Button } from "@/components/ui/button";
import { fill, plural, type PluralForms } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { NO_CATEGORY, sortByName, type Category, type Product } from "@/lib/products";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { PAGE_SIZE, productsApiFor, type CategoryResult, type SampleShop } from "@/lib/products-api";
import { productsInCategoryPath } from "@/lib/routes";
import { cn } from "@/lib/utils";

type CategoriesOverviewProps = {
  lang: Locale;
  /** The sample shop, for sample builds (lib/data-source.ts). Real builds pass empty lists and ask the backend. */
  seed: SampleShop;
  strings: Dictionary["products"];
  /** "{n} products" in every plural form. */
  countForms: PluralForms;
  sampleLabel: string;
  /** "Undo", on the note after deleting a category. */
  undoLabel: string;
  dataStatus: Dictionary["dataStatus"];
};

/** Counts per category from a list of products: what the page shows before the API answers. */
function countsOf(products: Product[]) {
  const counts: Record<string, number> = {};
  for (const product of products) {
    const key = product.categoryId ?? NO_CATEGORY;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

const iconButton =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground transition-colors hover:bg-primary-soft hover:text-ink";

/**
 * The Categories page (the navbar's Categories tab): every category with how many products it
 * has, 10 to a page like Products. A category opens the Products page showing just its products.
 * Each row has Rename and Delete; ticking several rows on a page deletes them together (after
 * asking). "Add category" is the page's main button.
 *
 * It uses the same products API as the Products page (productsApiFor), so a category added
 * here is in the product form's list there.
 */
export function CategoriesOverview({ lang, seed, strings, countForms, sampleLabel, undoLabel, dataStatus }: CategoriesOverviewProps) {
  const text = strings.categories;
  const [api] = useState(() => productsApiFor(seed, lang));
  // A sample build's first render works from the seed, so the list shows with the page instead of
  // after a request. With the backend, the list shows its skeleton until the first answer.
  const [categories, setCategories] = useState<Category[]>(() => sortByName(seed.categories, lang));
  const [counts, setCounts] = useState<Record<string, number>>(() => countsOf(seed.products));
  // Bumped after every change, to fetch the categories and counts again.
  const [version, setVersion] = useState(0);
  const [loaded, setLoaded] = useState(USE_SAMPLE_DATA);
  const [loadFailed, setLoadFailed] = useState(false);
  // The page asked for, starting at 1 (shownPage below keeps it in range after deletes).
  const [page, setPage] = useState(1);
  // The ticked rows on this page, by id.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  // The add/rename modal. `renaming` is the category being renamed, or undefined when adding.
  const [nameOpen, setNameOpen] = useState(false);
  const [renaming, setRenaming] = useState<Category>();
  // The delete confirmation: one category, or the ticked ones. Stays set while the modal animates closed.
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState<Category[]>([]);
  const many = deleting.length > 1;

  const toast = useToast();

  // "Dairy deleted." and similar, announced to screen readers and shown above the list.
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string }>();
  const noticeRef = useRef<HTMLParagraphElement>(null);
  // After a change, focus goes to the message rather than back to the button that opened the
  // modal: that button may be gone (a deleted category's Delete button).
  const focusNoticeNext = useRef(false);
  // Ignores a second tap on Delete while the first delete is still running.
  const busy = useRef(false);

  // Which reload the lists on screen come from: while a reload runs (after a change) and takes a
  // while, the lists show their skeleton.
  const [shownVersion, setShownVersion] = useState(version);
  const slow = useSlowLoading(String(version), String(shownVersion));

  useEffect(() => {
    let stale = false;
    Promise.all([api.listCategories(), api.countByCategory()]).then(([list, byCategory]) => {
      if (stale) return;
      setCategories(list);
      setCounts(byCategory);
      setShownVersion(version);
      setLoaded(true);
      setLoadFailed(false);
    }, () => {
      if (!stale) setLoadFailed(true);
    });
    return () => {
      stale = true;
    };
  }, [api, version]);

  const pageCount = Math.max(1, Math.ceil(categories.length / PAGE_SIZE));
  const shownPage = Math.min(page, pageCount);
  const turnTo = usePageTurn(shownPage);
  const onPage = categories.slice((shownPage - 1) * PAGE_SIZE, shownPage * PAGE_SIZE);
  // Only ticks on categories still on this page count (one may have been deleted meanwhile).
  const selectedIds = onPage.filter((category) => selected.has(category.id)).map((category) => category.id);
  const uncategorized = counts[NO_CATEGORY] ?? 0;
  const countText = (n: number) => plural(lang, n, countForms);

  function openAdd() {
    setRenaming(undefined);
    setNameOpen(true);
  }

  function openRename(category: Category) {
    setRenaming(category);
    setNameOpen(true);
  }

  /** Deletes one category straight away, with a few seconds to undo. Its products stay, uncategorized. */
  async function deleteOne(category: Category) {
    if (busy.current) return;
    busy.current = true;
    try {
      await api.deleteCategories([category.id]);
      setCategories((current) => current.filter((existing) => existing.id !== category.id));
      setSelected((current) => new Set([...current].filter((id) => id !== category.id)));
      const used = counts[category.id] ?? 0;
      const deleted = fill(text.deleted, { category: category.name });
      toast({
        // Where its products went, when it had some.
        text: used > 0 ? `${deleted} ${fill(text.used, { products: countText(used) })}` : deleted,
        action: {
          label: undoLabel,
          onAction: async () => {
            await api.undoDelete?.categories([category.id]);
            setVersion((current) => current + 1);
            toast({ text: fill(text.restored, { category: category.name }) });
          },
        },
      });
      // Its buttons are gone: focus moves to the list's heading area rather than nowhere.
      document.getElementById("categories")?.focus();
    } catch {
      toast({ text: text.errors.failed, tone: "danger" });
    } finally {
      busy.current = false;
    }
    setVersion((current) => current + 1); // its products now count under "No category"
  }

  function openDelete(chosen: Category[]) {
    // One category goes straight away when that can be undone; otherwise, and for several, ask first.
    if (chosen.length === 1 && api.undoDelete) return void deleteOne(chosen[0]);
    setDeleting(chosen);
    setDeleteOpen(true);
  }

  /** Shows another page. Ticks belong to the page they were made on, so they're cleared. */
  function goToPage(next: number) {
    if (next === shownPage) return;
    // The list slides to the next page (or back).
    turnTo(next, (page) => {
      setPage(page);
      setSelected(new Set());
    });
    // On a phone the Next button is far down; bring the top of the list back into view.
    const list = document.getElementById("categories");
    if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: "start" });
  }

  function toggle(id: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function saveCategory(name: string, id?: string): Promise<CategoryResult> {
    const result = await api.saveCategory(name, id);
    // Refetch either way: a "taken" or "not found" answer means the list here is out of date.
    setVersion((current) => current + 1);
    if (!result.ok) return result;

    const { category } = result;
    const next = sortByName(
      id ? categories.map((existing) => (existing.id === id ? category : existing)) : [...categories, category],
      lang
    );
    setCategories(next);
    // Show the page it's on now, so the new or renamed name is in view.
    goToPage(Math.floor(next.findIndex((existing) => existing.id === category.id) / PAGE_SIZE) + 1);
    setNotice({
      tone: "success",
      text: renaming
        ? fill(text.renamed, { old: renaming.name, category: category.name })
        : fill(text.added, { category: category.name }),
    });
    focusNoticeNext.current = true;
    setNameOpen(false);
    return result;
  }

  async function confirmDelete() {
    if (busy.current || deleting.length === 0) return;
    busy.current = true;
    const ids = deleting.map((category) => category.id);
    try {
      await api.deleteCategories(ids);
      setNotice({
        tone: "success",
        text: many
          ? fill(text.deletedMany, { categories: plural(lang, deleting.length, text.count) })
          : fill(text.deleted, { category: deleting[0].name }),
      });
      setCategories((current) => current.filter((category) => !ids.includes(category.id)));
      setSelected((current) => new Set([...current].filter((id) => !ids.includes(id))));
    } catch {
      setNotice({ tone: "danger", text: text.errors.failed });
    } finally {
      busy.current = false;
    }
    setVersion((current) => current + 1); // their products now count under "No category"
    focusNoticeNext.current = true;
    setDeleteOpen(false);
  }

  function handleModalClosed(event: Event) {
    if (!focusNoticeNext.current) return; // cancelled: focus goes back to the button that opened it
    event.preventDefault();
    focusNoticeNext.current = false;
    noticeRef.current?.focus();
  }

  // What the question says before deleting: what goes, and what happens to its products.
  const deletingProducts = deleting.reduce((sum, category) => sum + (counts[category.id] ?? 0), 0);
  const deleteTitle = many
    ? fill(text.deleteTitleMany, { categories: plural(lang, deleting.length, text.count) })
    : fill(text.deleteTitle, { category: deleting[0]?.name ?? "" });
  const deleteLine =
    deletingProducts === 0
      ? many ? text.unusedMany : text.unused
      : fill(many ? text.usedMany : text.used, { products: countText(deletingProducts) });

  return (
    <>
      {/* Heading and the page's one main button. Phones: button full width under the heading. */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{text.heading}</h1>
          <p className="text-base text-muted-foreground">{text.subheading}</p>
        </div>
        <Button type="button" onClick={openAdd} className={mainButtonClass}>
          <Plus className="size-5" aria-hidden />
          {text.add}
        </Button>
      </div>

      <Card id="categories" title={text.listTitle} action={USE_SAMPLE_DATA ? <SampleTag label={sampleLabel} /> : undefined}>
        {/* Always in the page, so screen readers notice when a message appears in it. */}
        <div role="status">
          {notice ? (
            <p
              ref={noticeRef}
              tabIndex={-1}
              // A new key for each message, so a second one animates in too.
              key={`${notice.tone}:${notice.text}`}
              className={cn(
                "flex items-start gap-2 rounded-[8px] p-3 text-base font-medium motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-2 motion-safe:duration-300",
                notice.tone === "success" ? "bg-success-soft text-success" : "bg-danger-soft text-danger"
              )}
            >
              {notice.tone === "success" ? (
                <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
              ) : (
                <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
              )}
              {notice.text}
            </p>
          ) : null}
        </div>

        {loadFailed ? (
          <LoadFailed strings={dataStatus} onRetry={() => setVersion((current) => current + 1)} />
        ) : slow || !loaded ? (
          <SkeletonRows count={Math.min(PAGE_SIZE, Math.max(categories.length, 3))} label={text.loading} />
        ) : categories.length === 0 && uncategorized === 0 ? (
          <EmptyState Icon={Tags} title={text.empty.title} line={text.empty.line} example>
            <Button type="button" variant="outline" onClick={openAdd} className={mainButtonClass}>
              {text.add}
            </Button>
          </EmptyState>
        ) : (
          <>
            {categories.length > 0 ? (
              <SelectionBar
                total={onPage.length}
                selected={selectedIds.length}
                onSelectAll={(checked) => setSelected(new Set(checked ? onPage.map((category) => category.id) : []))}
                onClear={() => setSelected(new Set())}
                onDelete={() => openDelete(categories.filter((category) => selectedIds.includes(category.id)))}
                strings={text}
              />
            ) : null}
            <ul className="page-list flex flex-col divide-y divide-border" data-testid="category-rows">
              {onPage.map((category, index) => (
                <li
                  key={category.id}
                  // Rows slide in one after another (skipped for people who asked for reduced motion).
                  style={{ animationDelay: `${Math.min(index, 10) * 40}ms` }}
                  className="flex items-center gap-1 py-1 motion-safe:animate-in motion-safe:fill-mode-both motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-300"
                >
                  <SelectBox
                    checked={selected.has(category.id)}
                    onChange={(checked) => toggle(category.id, checked)}
                    label={fill(text.selectLabel, { category: category.name })}
                  />
                  <CategoryLink
                    href={productsInCategoryPath(lang, category.id)}
                    name={category.name}
                    count={countText(counts[category.id] ?? 0)}
                    action={text.viewProducts}
                  />
                  <button
                    type="button"
                    aria-label={fill(text.renameLabel, { category: category.name })}
                    title={fill(text.renameLabel, { category: category.name })}
                    onClick={() => openRename(category)}
                    className={iconButton}
                  >
                    <Pencil className="size-5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label={fill(text.deleteLabel, { category: category.name })}
                    title={fill(text.deleteLabel, { category: category.name })}
                    onClick={() => openDelete([category])}
                    className={cn(iconButton, "text-danger-solid hover:bg-danger-soft hover:text-danger")}
                  >
                    <Trash2 className="size-5" aria-hidden />
                  </button>
                </li>
              ))}
              {/* Products whose category was deleted, at the end of the last page. Not a category
                  itself: it can only be opened. */}
              {uncategorized > 0 && shownPage === pageCount ? (
                <li className="flex items-center gap-1 py-1 text-muted-foreground">
                  <span className="size-11 shrink-0" aria-hidden />
                  <CategoryLink
                    href={productsInCategoryPath(lang, NO_CATEGORY)}
                    name={strings.noCategory}
                    count={countText(uncategorized)}
                    action={text.viewProducts}
                    muted
                  />
                </li>
              ) : null}
            </ul>
            <Pagination page={shownPage} pageCount={pageCount} onPageChange={goToPage} labels={strings.pagination} />
          </>
        )}
      </Card>

      <CategoryNameDialog
        open={nameOpen}
        onOpenChange={setNameOpen}
        category={renaming}
        categories={categories}
        strings={strings}
        onSave={saveCategory}
        onCloseAutoFocus={handleModalClosed}
      />
      <ConfirmDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={deleteTitle}
        line={deleteLine}
        confirmLabel={many ? text.confirmDeleteMany : text.confirmDelete}
        cancelLabel={text.cancel}
        closeLabel={strings.close}
        onConfirm={confirmDelete}
        onCloseAutoFocus={handleModalClosed}
      />
    </>
  );
}

type CategoryLinkProps = { href: string; name: string; count: string; action: string; muted?: boolean };

/** A row's main part: the category's name and product count, opening its products. */
function CategoryLink({ href, name, count, action, muted = false }: CategoryLinkProps) {
  return (
    <Link
      href={href}
      // Under 320px (folding phones) the arrow goes and the padding shrinks, to leave room for the name.
      className="group flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-[8px] px-2 py-2 transition-colors hover:bg-primary-soft max-[319px]:px-1"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("text-base font-medium break-words", muted ? "text-muted-foreground" : "text-ink")}>{name}</span>
        <span className="text-sm text-muted-foreground tabular-nums">{count}</span>
      </span>
      {/* "View products": from 640px only, since phones have no room beside the name and the row's buttons. */}
      <span className="hidden shrink-0 text-sm font-medium text-muted-foreground transition-colors group-hover:text-ink sm:inline">
        {action}
      </span>
      {/* Slides a little toward where it leads when hovered. */}
      <ChevronRight
        className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 max-[319px]:hidden rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5"
        aria-hidden
      />
    </Link>
  );
}
