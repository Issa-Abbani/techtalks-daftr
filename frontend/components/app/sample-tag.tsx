/**
 * Ledger's "Sample data" tag. Any number that isn't the owner's own data yet carries it,
 * so nobody mistakes demo figures for real ones.
 */
export function SampleTag({ label }: { label: string }) {
  return (
    <span className="inline-flex min-h-6 shrink-0 items-center rounded-full border border-border-strong bg-surface px-2.5 text-xs font-medium text-muted-foreground">
      {label}
    </span>
  );
}
