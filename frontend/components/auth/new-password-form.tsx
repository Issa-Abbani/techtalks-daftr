"use client";

import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { flushSync } from "react-dom";

import { PasswordRules, type PasswordRuleStrings } from "@/components/auth/password-rules";
import { TextField } from "@/components/auth/text-field";
import { TextLink } from "@/components/auth/text-link";
import { failedPasswordRules } from "@/components/auth/validation";
import { Button } from "@/components/ui/button";
import { ApiError, postPublic } from "@/lib/api";
import type { Locale } from "@/lib/i18n-config";
import { loginPath } from "@/lib/routes";

type NewPasswordFormStrings = {
  newPasswordLabel: string;
  newPasswordPlaceholder: string;
  showPassword: string;
  hidePassword: string;
  passwordRequired: string;
  passwordWeak: string;
  passwordRules: PasswordRuleStrings & { met: string; notMet: string };
  submitNewPassword: string;
  done: string;
  backToLogin: string;
  linkInvalid: string;
  newLink: string;
  requestFailed: string;
};

// The reset email's link goes to Supabase, which sends the person here with a short-lived session after
// the "#": #access_token=…&type=recovery, or #error_code=… when the link was used already or is too old.
// Read in the browser, as the page is built once for everyone.
function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}
function readRecoveryToken() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  return params.get("type") === "recovery" ? (params.get("access_token") ?? "") : "";
}
const noTokenYet = () => null;

/** Removes the session from the address bar once it has been used. */
function clearHash() {
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
}

/**
 * Choose a new password, from the link in the reset email: PATCH /api/auth/reset-password with the
 * link's session, which the backend then ends. A link that has expired or was used asks for a new one.
 */
export function NewPasswordForm({ lang, strings }: { lang: Locale; strings: NewPasswordFormStrings }) {
  const recoveryToken = useSyncExternalStore(subscribe, readRecoveryToken, noTokenYet);
  const [state, setState] = useState<"form" | "done" | "invalid">("form");
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string>();
  const [requestError, setRequestError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  if (recoveryToken === null) return null; // still on the server: the address isn't known yet

  if (state === "done") {
    return (
      <div className="flex flex-col items-start gap-4">
        <p role="status" className="rounded-[8px] bg-success-soft p-3 text-base font-medium text-success">
          {strings.done}
        </p>
        <TextLink href={loginPath(lang)}>{strings.backToLogin}</TextLink>
      </div>
    );
  }

  if (state === "invalid" || !recoveryToken) {
    return (
      <div className="flex flex-col items-start gap-4">
        <p role="alert" className="text-base font-medium text-danger">
          {strings.linkInvalid}
        </p>
        <TextLink href={`/${lang}/forgot-password`}>{strings.newLink}</TextLink>
      </div>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = !password ? strings.passwordRequired : failedPasswordRules(password).length ? strings.passwordWeak : undefined;
    // Render the error first, so a screen reader hears the message when focus lands on the field.
    flushSync(() => setPasswordError(next));
    if (next) {
      passwordRef.current?.focus();
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setRequestError(undefined);
    try {
      await postPublic("/api/auth/reset-password", { access_token: recoveryToken, newPassword: password }, "PATCH");
      clearHash();
      setState("done");
    } catch (problem) {
      if (problem instanceof ApiError && problem.code === "reset_invalid") setState("invalid");
      else setRequestError(strings.requestFailed);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4" aria-busy={busy}>
      <TextField
        ref={passwordRef}
        label={strings.newPasswordLabel}
        type="password"
        name="newPassword"
        autoComplete="new-password"
        value={password}
        placeholder={strings.newPasswordPlaceholder}
        toggleLabels={{ show: strings.showPassword, hide: strings.hidePassword }}
        error={passwordError}
        onChange={(event) => {
          setPassword(event.target.value);
          setPasswordError(undefined);
        }}
      />
      <PasswordRules password={password} email="" strings={strings.passwordRules} />
      {requestError ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {requestError}
        </p>
      ) : null}
      <Button
        type="submit"
        disabled={busy}
        className="h-13 w-full rounded-[8px] px-6 text-base font-semibold focus-visible:outline-solid focus-visible:ring-0"
      >
        {strings.submitNewPassword}
      </Button>
    </form>
  );
}
