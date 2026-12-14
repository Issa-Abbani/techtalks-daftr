import type { ReactNode } from "react";

type CardProps = {
  /** Also an address other links can jump to, e.g. "#running-low". */
  id: string;
  title: string;
  /** At most one item at the end of the title row: a tag, a link or an icon button. */
  action?: ReactNode;
  children: ReactNode;
};

/**
 * Ledger Card: a `surface` box that groups one topic (a list, a form, a chart).
 * 1px border, 12px corners, no shadow; 16px padding on phones, 24px from 640px.
 * Keep the card and its title even when there's nothing to show: put an EmptyState inside.
 */
export function Card({ id, title, action, children }: CardProps) {
  const titleId = `${id}-title`;

  return (
    <section
      id={id}
      aria-labelledby={titleId}
      // Code can send focus here (after deleting a row, whose buttons are gone); it's never a tab stop.
      tabIndex={-1}
      className="flex scroll-mt-6 outline-none! flex-col gap-3 rounded-lg border border-border bg-surface p-4 sm:p-6"
    >
      {/* Wraps when there's no room for both (a long title in a narrow phone), so nothing sticks out. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 id={titleId} className="text-xl font-semibold text-ink">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
