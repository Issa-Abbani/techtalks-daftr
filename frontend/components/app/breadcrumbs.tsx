import Link from "next/link";
import { ChevronRight } from "lucide-react";

/**
 * Where a page sits: "Products › Whole milk 1L". The steps above are links (44px tall to tap);
 * the last is the page itself, marked as the current one. The arrows flip in Arabic.
 */
export function Breadcrumbs({ label, items, current }: { label: string; items: { label: string; href: string }[]; current: string }) {
  return (
    <nav aria-label={label}>
      <ol className="flex flex-wrap items-center gap-x-1 text-base">
        {items.map((item) => (
          <li key={item.href} className="flex items-center gap-1">
            <Link
              href={item.href}
              className="-mx-1 inline-flex min-h-11 items-center rounded-[8px] px-1 font-medium text-primary underline-offset-4 hover:underline"
            >
              {item.label}
            </Link>
            <ChevronRight className="size-4 text-muted-foreground rtl:-scale-x-100" aria-hidden />
          </li>
        ))}
        <li aria-current="page" className="min-w-0 truncate text-muted-foreground">
          {current}
        </li>
      </ol>
    </nav>
  );
}
