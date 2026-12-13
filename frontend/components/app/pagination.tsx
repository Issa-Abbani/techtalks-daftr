import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { fill } from "@/lib/format";
import { cn } from "@/lib/utils";

type PaginationProps = {
  /** The page showing, starting at 1. */
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  /** Words from the locale files: "Pages", "Previous", "Next", "Page {page} of {pages}". */
  labels: { label: string; previous: string; next: string; pageOf: string };
};

// Ledger tap-min height, and a quieter look when there's no page that way.
const buttonStyles =
  "h-11 gap-1.5 rounded-[8px] px-3 text-base font-semibold max-[319px]:gap-1 max-[319px]:px-2 focus-visible:outline-solid focus-visible:ring-0 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-surface";

/**
 * Previous / "Page 2 of 4" / Next, under a list that comes in pages. Hidden when there's one page.
 * Phones put "Page 2 of 4" on its own row with the two buttons sharing the row below, so the
 * words never get squeezed (Arabic button labels are wider); from 640px it's all one row.
 *
 * At the first or last page the button is marked aria-disabled instead of disabled: a disabled
 * button drops keyboard focus the moment you reach the end, this way focus stays where it was.
 * The arrows point the reading direction, so they flip in Arabic.
 */
export function Pagination({ page, pageCount, onPageChange, labels }: PaginationProps) {
  if (pageCount <= 1) return null;
  const isFirst = page <= 1;
  const isLast = page >= pageCount;

  return (
    <nav aria-label={labels.label} className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
      <Button
        type="button"
        variant="outline"
        aria-disabled={isFirst}
        onClick={() => !isFirst && onPageChange(page - 1)}
        className={cn(buttonStyles, "sm:col-start-1 sm:row-start-1")}
      >
        <ChevronLeft className="size-5 rtl:-scale-x-100" aria-hidden />
        {labels.previous}
      </Button>
      <p className="col-span-2 row-start-1 text-center text-sm text-muted-foreground tabular-nums sm:col-span-1 sm:col-start-2">
        {fill(labels.pageOf, { page, pages: pageCount })}
      </p>
      <Button
        type="button"
        variant="outline"
        aria-disabled={isLast}
        onClick={() => !isLast && onPageChange(page + 1)}
        className={cn(buttonStyles, "sm:col-start-3 sm:row-start-1")}
      >
        {labels.next}
        <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden />
      </Button>
    </nav>
  );
}
