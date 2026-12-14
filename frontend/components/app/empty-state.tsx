import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

type EmptyStateProps = {
  Icon: LucideIcon;
  /** What's missing: "Nothing is running low". */
  title: string;
  /** Why, or how to start: "Every product is above its reorder level." */
  line: string;
  /** Shows faint rows above, like the list will look once there's something in it. */
  example?: boolean;
  /** What to do about it: one button. */
  children?: ReactNode;
};

/**
 * Ledger empty state, shown inside a Card that has nothing to show: icon tile, bold line, muted
 * line, and the button that fixes it. A list that has never had anything in it also shows what
 * it will look like (`example`).
 */
export function EmptyState({ Icon, title, line, example, children }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-start gap-3 py-2">
      {example ? (
        <div aria-hidden data-testid="example-rows" className="flex w-full flex-col gap-2 mask-b-from-20% opacity-60">
          {["w-2/5", "w-1/3", "w-1/2"].map((width) => (
            <div key={width} className="flex items-center gap-3 rounded-[8px] border border-dashed border-border-strong p-3">
              <Icon className="size-5 shrink-0 text-muted-foreground" />
              <span className={cn("h-3 rounded-full bg-border", width)} />
              <span className="ms-auto h-3 w-12 rounded-full bg-border" />
            </div>
          ))}
        </div>
      ) : null}
      <span className="grid size-12 place-items-center rounded-lg bg-primary-soft text-primary">
        <Icon className="size-6" aria-hidden />
      </span>
      <div className="flex flex-col gap-1">
        <p className="font-semibold text-ink">{title}</p>
        <p className="text-sm text-muted-foreground">{line}</p>
      </div>
      {children}
    </div>
  );
}
