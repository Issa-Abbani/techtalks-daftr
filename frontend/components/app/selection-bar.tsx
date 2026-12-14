import type { ReactNode } from "react";
import { Trash2 } from "lucide-react";

import { SelectBox } from "@/components/app/select-box";
import { Button } from "@/components/ui/button";
import { fill } from "@/lib/format";
import { cn } from "@/lib/utils";

type SelectionBarProps = {
  /** How many rows can be picked here. */
  total: number;
  /** How many are picked. */
  selected: number;
  onSelectAll: (checked: boolean) => void;
  onClear: () => void;
  onDelete: () => void;
  /** More things to do with the picked rows, before "Delete selected". */
  actions?: ReactNode;
  strings: { selectAll: string; selected: string; clearSelection: string; deleteSelected: string };
};

/**
 * The bar above a list whose rows can be picked: "Select all", and once something is picked,
 * how many, Clear, and "Delete selected" (which asks before deleting). Wraps onto two lines
 * on narrow phones.
 */
export function SelectionBar({ total, selected, onSelectAll, onClear, onDelete, actions, strings }: SelectionBarProps) {
  const some = selected > 0;
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[8px] border px-1 py-1 transition-colors",
        some ? "border-primary bg-primary-soft" : "border-border"
      )}
    >
      <SelectBox
        checked={total > 0 && selected === total}
        indeterminate={some && selected < total}
        onChange={onSelectAll}
      >
        {strings.selectAll}
      </SelectBox>
      {/* Read out as the count changes. */}
      <span aria-live="polite" className="text-sm font-medium text-ink tabular-nums">
        {some ? fill(strings.selected, { n: selected }) : null}
      </span>
      {some ? (
        <div className="ms-auto flex flex-wrap items-center justify-end gap-1 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200">
          {actions}
          <Button type="button" variant="ghost" onClick={onClear} className="h-11 rounded-[8px] px-3 text-sm font-semibold">
            {strings.clearSelection}
          </Button>
          <Button
            type="button"
            onClick={onDelete}
            className="h-11 rounded-[8px] bg-danger-solid px-3 text-sm font-semibold text-on-danger hover:bg-danger"
          >
            <Trash2 className="size-4" aria-hidden />
            {strings.deleteSelected}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
