"use client";

import { mainButtonClass } from "@/components/app/button-styles";
import { Button } from "@/components/ui/button";
import type { Dictionary } from "@/lib/i18n";

/** In place of a list that couldn't be loaded (offline, server down), with a button to try again. */
export function LoadFailed({ strings, onRetry }: { strings: Dictionary["dataStatus"]; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-4">
      <p role="alert" className="text-base text-danger">
        {strings.loadFailed}
      </p>
      <Button type="button" variant="outline" onClick={onRetry} className={mainButtonClass}>
        {strings.retry}
      </Button>
    </div>
  );
}
