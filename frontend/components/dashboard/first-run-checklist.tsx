"use client";

import Link from "next/link";
import { Circle, CircleCheck, X } from "lucide-react";

import { Card } from "@/components/app/card";
import { fill } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import { CHECKLIST_HIDDEN_CLASS, keepSaved } from "@/lib/on-device";

export type ChecklistStep = { label: string; href: string; done: boolean };

type FirstRunChecklistProps = {
  steps: ChecklistStep[];
  strings: Dictionary["dashboard"]["checklist"];
};

/**
 * "Set up your shop": the few things a new shop does first, each a link to where it's done,
 * ticked once it is. The dashboard leaves it out when everything's done. The X hides it on this
 * device: the boot script puts a class on <html> before the page is drawn, so it never flashes.
 */
export function FirstRunChecklist({ steps, strings }: FirstRunChecklistProps) {
  function hide() {
    keepSaved("hidden:checklist", { hidden: true });
    document.documentElement.classList.add(CHECKLIST_HIDDEN_CLASS);
    document.getElementById("dashboard-title")?.focus(); // this button is gone now
  }

  return (
    <div className="first-run">
      <Card
        id="checklist"
        title={strings.title}
        action={
          <button
            type="button"
            aria-label={strings.hide}
            title={strings.hide}
            onClick={hide}
            className="-me-2 inline-flex size-11 items-center justify-center rounded-[8px] text-muted-foreground hover:bg-primary-soft hover:text-ink"
          >
            <X className="size-5" aria-hidden />
          </button>
        }
      >
        <p className="text-sm text-muted-foreground">
          {fill(strings.progress, { done: steps.filter((step) => step.done).length, total: steps.length })}
        </p>
        <ul className="grid gap-x-6 sm:grid-cols-2">
          {steps.map((step) => (
            <li key={step.href} className="flex min-h-11 items-center gap-3">
              {step.done ? (
                <>
                  <CircleCheck className="size-5 shrink-0 text-success" aria-hidden />
                  <span className="text-muted-foreground">
                    <span className="sr-only">{strings.done} </span>
                    {step.label}
                  </span>
                </>
              ) : (
                <>
                  <Circle className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                  <Link href={step.href} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline">
                    {step.label}
                  </Link>
                </>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
