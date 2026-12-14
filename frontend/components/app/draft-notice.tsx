import { Button } from "@/components/ui/button";
import type { Dictionary } from "@/lib/i18n";

type DraftNoticeProps = {
  /** What was left unfinished: "You started adding Oat milk 1L." */
  text: string;
  strings: Dictionary["common"]["draft"];
  onContinue: () => void;
  onDiscard: () => void;
};

/** "Continue where you left off?", above a form someone closed (or reloaded) before finishing. */
export function DraftNotice({ text, strings, onContinue, onDiscard }: DraftNoticeProps) {
  return (
    <div data-testid="draft" className="flex flex-col gap-3 rounded-[8px] bg-primary-soft p-3">
      <p className="text-base text-ink">
        {text} {strings.question}
      </p>
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <Button type="button" onClick={onContinue} className="h-11 rounded-[8px] px-4 text-sm font-semibold">
          {strings.continue}
        </Button>
        <Button type="button" variant="outline" onClick={onDiscard} className="h-11 rounded-[8px] px-4 text-sm font-semibold">
          {strings.discard}
        </Button>
      </div>
    </div>
  );
}
