"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";

import { CODE_LENGTH, CodeInput } from "@/components/auth/code-input";
import { PasswordRules, type PasswordRuleStrings } from "@/components/auth/password-rules";
import { TextField } from "@/components/auth/text-field";
import { failedPasswordRules, isEmail } from "@/components/auth/validation";
import { Button } from "@/components/ui/button";
import { ApiError, postPublic } from "@/lib/api";
import { fill } from "@/lib/format";

type ResetPasswordFormStrings = {
  emailLabel: string;
  emailPlaceholder: string;
  submit: string;
  emailRequired: string;
  emailInvalid: string;
  codeStep: string;
  codeLabel: string;
  digitLabels: string[];
  codeIncomplete: string;
  codeInvalid: string;
  newPasswordLabel: string;
  newPasswordPlaceholder: string;
  showPassword: string;
  hidePassword: string;
  passwordRequired: string;
  passwordWeak: string;
  passwordRules: PasswordRuleStrings & { met: string; notMet: string };
  submitNewPassword: string;
  done: string;
  requestFailed: string;
};


function validateEmail(value: string, strings: ResetPasswordFormStrings) {
  const email = value.trim();
  if (!email) return strings.emailRequired;
  if (!isEmail(email)) return strings.emailInvalid;
  return undefined;
}

const submitClass =
  "h-13 w-full rounded-[8px] px-6 text-base font-semibold focus-visible:outline-solid focus-visible:ring-0";

/**
 * Forgot password, in two steps (Supabase Auth, through the backend):
 *   1. the email: POST /api/auth/forgot-password sends a 6-digit code to it
 *   2. the code and a new password: PATCH /api/auth/reset-password sets it
 * Then the page says to log in with the new password.
 */
export function ResetPasswordForm({ strings }: { strings: ResetPasswordFormStrings }) {
  const [step, setStep] = useState<"email" | "code" | "done">("email");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [requestError, setRequestError] = useState<string>();

  async function run(task: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setRequestError(undefined);
    try {
      await task();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  if (step === "done") {
    return (
      <p role="status" className="rounded-[8px] bg-success-soft p-3 text-base font-medium text-success">
        {strings.done}
      </p>
    );
  }

  if (step === "code") {
    return (
      <NewPasswordStep
        email={email}
        strings={strings}
        busy={busy}
        requestError={requestError}
        onSubmit={(code, password, showCodeError) =>
          run(async () => {
            try {
              await postPublic("/api/auth/reset-password", { email, code, newPassword: password }, "PATCH");
              setStep("done");
            } catch (problem) {
              if (problem instanceof ApiError && problem.code === "reset_invalid") showCodeError(strings.codeInvalid);
              else setRequestError(strings.requestFailed);
            }
          })
        }
      />
    );
  }

  return (
    <EmailStep
      strings={strings}
      busy={busy}
      requestError={requestError}
      onSubmit={(value) =>
        run(async () => {
          try {
            await postPublic("/api/auth/forgot-password", { email: value });
            setEmail(value);
            setStep("code");
          } catch {
            setRequestError(strings.requestFailed);
          }
        })
      }
    />
  );
}

type StepProps = { strings: ResetPasswordFormStrings; busy: boolean; requestError?: string };

function RequestError({ text }: { text?: string }) {
  return text ? (
    <p role="alert" className="text-sm font-medium text-danger">
      {text}
    </p>
  ) : null;
}

function EmailStep({ strings, busy, requestError, onSubmit }: StepProps & { onSubmit: (email: string) => void }) {
  const [error, setError] = useState<string>();
  const emailRef = useRef<HTMLInputElement>(null);

  function handleBlur(value: string) {
    // Empty fields are flagged on submit, so tabbing or tapping past the field doesn't nag.
    if (!value.trim()) return;
    setError(validateEmail(value, strings));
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
    onSubmit(value.trim().toLowerCase());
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
        onBlur={(event) => handleBlur(event.target.value)}
        onChange={() => setError(undefined)}
      />
      <RequestError text={requestError} />
      <Button type="submit" disabled={busy} className={submitClass}>
        {strings.submit}
      </Button>
    </form>
  );
}

function NewPasswordStep({
  email,
  strings,
  busy,
  requestError,
  onSubmit,
}: StepProps & {
  email: string;
  onSubmit: (code: string, password: string, showCodeError: (message: string) => void) => void;
}) {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [codeError, setCodeError] = useState<string>();
  const [passwordError, setPasswordError] = useState<string>();
  const codeRef = useRef<HTMLDivElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  function focusCode(index: number) {
    codeRef.current?.querySelectorAll("input")[index]?.focus();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextCode = code.length < CODE_LENGTH ? strings.codeIncomplete : undefined;
    const nextPassword = !password
      ? strings.passwordRequired
      : failedPasswordRules(password, email).length
        ? strings.passwordWeak
        : undefined;
    // Render the errors first, so a screen reader hears the message when focus lands on the field.
    flushSync(() => {
      setCodeError(nextCode);
      setPasswordError(nextPassword);
    });
    if (nextCode) focusCode(code.length);
    else if (nextPassword) passwordRef.current?.focus();
    if (nextCode || nextPassword) return;

    onSubmit(code, password, (message) => {
      flushSync(() => setCodeError(message));
      focusCode(0);
    });
  }

  return (
    <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4" aria-busy={busy}>
      <p className="text-base text-muted-foreground">
        {fill(strings.codeStep, { email })}
      </p>
      <div ref={codeRef}>
        <CodeInput
          legend={strings.codeLabel}
          digitLabels={strings.digitLabels}
          value={code}
          onChange={(value) => {
            setCode(value);
            setCodeError(undefined);
          }}
          // The password still has to be typed, so a full code moves on to it.
          onComplete={() => passwordRef.current?.focus()}
          error={codeError}
        />
      </div>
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
      <PasswordRules password={password} email={email} strings={strings.passwordRules} />
      <RequestError text={requestError} />
      <Button type="submit" disabled={busy} className={submitClass}>
        {strings.submitNewPassword}
      </Button>
    </form>
  );
}
