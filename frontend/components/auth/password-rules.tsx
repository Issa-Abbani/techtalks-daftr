import { Check, Circle } from "lucide-react";

import { PASSWORD_RULES, passesRule, type PasswordRule } from "@/components/auth/validation";
import { cn } from "@/lib/utils";

export type PasswordRuleStrings = { heading: string } & Record<PasswordRule, string>;

/**
 * The password rules as a checklist under a "new password" field. Each rule turns green with a
 * tick as soon as it's met, so people fix the password while typing instead of after submitting.
 * Screen readers hear the list once; the ticks are read as "met" / "not met" on demand,
 * not announced on every key press.
 */
export function PasswordRules({
  password,
  email,
  strings,
  id,
}: {
  password: string;
  email?: string;
  strings: PasswordRuleStrings & { met: string; notMet: string };
  id?: string;
}) {
  return (
    <div id={id} className="flex flex-col gap-1.5 text-sm">
      <p className="text-muted-foreground">{strings.heading}</p>
      <ul className="grid gap-1">
        {PASSWORD_RULES.map((rule) => {
          const met = passesRule(rule, password, email);
          return (
            <li
              key={rule}
              className={cn("flex items-start gap-2", met ? "text-success" : "text-muted-foreground")}
            >
              {met ? (
                <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
              ) : (
                <Circle className="mt-0.5 size-4 shrink-0" aria-hidden />
              )}
              <span>
                {strings[rule]}
                <span className="sr-only">: {met ? strings.met : strings.notMet}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
