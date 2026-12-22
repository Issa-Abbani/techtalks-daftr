"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";

import { textLinkClassName } from "@/components/auth/text-link";
import { TextField } from "@/components/auth/text-field";
import { isEmail } from "@/components/auth/validation";
import { Button } from "@/components/ui/button";
import { postPublic } from "@/lib/api";
import { fill } from "@/lib/format";

type ForgotPasswordFormStrings = {
  emailLabel: string;
  emailPlaceholder: string;
  submit: string;
  emailRequired: string;
  emailInvalid: string;
  linkSent: string;
  sendAgain: string;
  requestFailed: string;
};

function validateEmail(value: string, strings: ForgotPasswordFormStrings) {
  const email = value.trim();
  if (!email) return strings.emailRequired;
  if (!isEmail(email)) return strings.emailInvalid;
  return undefined;
}

/**
 * Forgot password: the email, then POST /api/auth/forgot-password sends a link to it. The link
 * opens the Choose a new password page (/reset-password, NewPasswordForm). The answer is the same
 * whether or not the email has an account, so the page doesn't tell strangers who is signed up.
 */
export function ForgotPasswordForm({ strings }: { strings: ForgotPasswordFormStrings }) {
  const [sentTo, setSentTo] = useState<string>();
  const [error, setError] = useState<string>();
  const [requestError, setRequestError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const emailRef = useRef<HTMLInputElement>(null);

  async function send(email: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setRequestError(undefined);
    try {
      await postPublic("/api/auth/forgot-password", { email });
      setSentTo(email);
    } catch {
      setRequestError(strings.requestFailed);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = emailRef.current?.value ?? "";
    const next = validateEmail(value, strings);
    // Render the error first, so a screen reader hears the message when focus lands on the field.
    flushSync(() => setError(next));
    if (next) {
      emailRef.current?.focus();
      return;
    }
    void send(value.trim().toLowerCase());
  }

  const requestErrorText = requestError ? (
    <p role="alert" className="text-sm font-medium text-danger">
      {requestError}
    </p>
  ) : null;

  if (sentTo) {
    return (
      <div className="flex flex-col items-start gap-2" aria-busy={busy}>
        <p role="status" className="rounded-[8px] bg-success-soft p-3 text-base font-medium text-success">
          {fill(strings.linkSent, { email: sentTo })}
        </p>
        <button type="button" disabled={busy} onClick={() => void send(sentTo)} className={textLinkClassName}>
          {strings.sendAgain}
        </button>
        {requestErrorText}
      </div>
    );
  }

  return (
    <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4" aria-busy={busy}>
      <TextField
        ref={emailRef}
        label={strings.emailLabel}
        type="email"
        name="email"
        inputMode="email"
        autoComplete="email"
        placeholder={strings.emailPlaceholder}
        error={error}
        // Empty fields are flagged on submit, so tabbing or tapping past the field doesn't nag.
        onBlur={(event) => {
          if (event.target.value.trim()) setError(validateEmail(event.target.value, strings));
        }}
        onChange={() => setError(undefined)}
      />
      {requestErrorText}
      <Button
        type="submit"
        disabled={busy}
        className="h-13 w-full rounded-[8px] px-6 text-base font-semibold focus-visible:outline-solid focus-visible:ring-0"
      >
        {strings.submit}
      </Button>
    </form>
  );
}
