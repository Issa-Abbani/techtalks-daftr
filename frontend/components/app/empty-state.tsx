import type { LucideIcon } from "lucide-react";

type EmptyStateProps = {
  Icon: LucideIcon;
  /** What's missing: "Nothing is running low". */
  title: string;
  /** Why, or how to start: "Every product is above its reorder level." */
  line: string;
};

/** Ledger empty state, shown inside a Card that has nothing to show: icon tile, bold line, muted line. */
export function EmptyState({ Icon, title, line }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-start gap-3 py-2">
      <span className="grid size-12 place-items-center rounded-lg bg-primary-soft text-primary">
        <Icon className="size-6" aria-hidden />
      </span>
      <div className="flex flex-col gap-1">
        <p className="font-semibold text-ink">{title}</p>
        <p className="text-sm text-muted-foreground">{line}</p>
      </div>
    </div>
  );
}
