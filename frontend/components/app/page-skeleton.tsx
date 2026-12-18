import { Skeleton, SkeletonRows } from "@/components/app/skeleton";

/**
 * The shape of a page, grey and gently shimmering, while its content is on the way: a heading,
 * four stat cards and a list. `label` ("Loading…") is what screen readers hear; without one
 * (the route's loading screen, built for every language at once) the shapes speak for themselves.
 */
export function PageSkeleton({ label }: { label?: string }) {
  return (
    <div
      {...(label ? { role: "status", "aria-label": label } : {})}
      className="mx-auto flex w-full max-w-6xl flex-col gap-6"
      data-testid="page-skeleton"
    >
      <div className="flex flex-col gap-3">
        <Skeleton className="h-8 w-56 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 sm:p-6">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-10 w-36 max-w-full" />
            <Skeleton className="h-3 w-40 max-w-full" />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 sm:p-6">
        <Skeleton className="h-6 w-44 max-w-full" />
        <SkeletonRows count={5} />
      </div>
    </div>
  );
}
