import { cn } from "@/lib/utils";

/*
 * Skeletons: grey placeholders shaped like the content that's loading, so the page keeps its
 * layout and people can see something is coming. They shimmer gently (globals.css, "Skeletons"),
 * or stay still for people who asked their device for reduced motion. Hidden from screen readers:
 * the list's own loading message is what they hear.
 */

/** One grey block. Give it a size: `<Skeleton className="h-4 w-32" />`. */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn("skeleton block rounded-[6px]", className)} />;
}

/**
 * Placeholder rows for a list: a name line, a detail line, and a small block at the end.
 * `label` ("Loading products…") is what screen readers hear; without one the rows are decorative.
 */
export function SkeletonRows({ count, label }: { count: number; label?: string }) {
  return (
    <div
      {...(label ? { role: "status", "aria-label": label } : { "aria-hidden": true })}
      data-testid="skeleton-rows"
      className="flex flex-col divide-y divide-border"
    >
      {Array.from({ length: count }, (_, index) => (
        <div key={index} aria-hidden className="flex items-center gap-3 py-3">
          <Skeleton className="size-10 shrink-0 rounded-[8px]" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {/* Slightly different widths, so it reads as a list of real things. */}
            <Skeleton className={cn("h-4", ["w-2/3", "w-1/2", "w-3/5", "w-2/5"][index % 4])} />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-6 w-16 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}
