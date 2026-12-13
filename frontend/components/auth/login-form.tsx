"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";

import { TextField } from "@/components/auth/text-field";
import { TextLink } from "@/components/auth/text-link";
import { isEmail } from "@/components/auth/validation";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/lib/i18n-config";
import { dashboardPath } from "@/lib/routes";
import { saveSession, type ApiSession } from "@/lib/session";

type LoginResponse = {
  message: string;
  user: { id: string };
  session: ApiSession;
};

type LoginFormStrings = {
  emailLabel: string;
  emailPlaceholder: string;
  passwordLabel: string;
  passwordPlaceholder: string;
  showPassword: string;
  hidePassword: string;
  submit: string;
  forgotPassword: string;
  emailRequired: string;
  emailInvalid: string;
  passwordRequired: string;
  requestFailed: string;
};

type Field = "email" | "password";
type Errors = Partial<Record<Field, string>>;

function validate(field: Field, value: string, strings: LoginFormStrings) {
  if (field === "email") {
    const email = value.trim();
    if (!email) return strings.emailRequired;
    if (!isEmail(email)) return strings.emailInvalid;
    return undefined;
  }
  // Log in only checks that a password was typed; the length rule belongs to sign up.
  return value ? undefined : strings.passwordRequired;
}

export function LoginForm({
  lang,
  strings,
}: {
  lang: Locale;
  strings: LoginFormStrings;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [requestError, setRequestError] = useState<string>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  function handleBlur(field: Field, value: string) {
    // Empty fields are flagged on submit, so tabbing or tapping past a field doesn't nag.
    if (!value.trim()) return;
    setErrors((current) => ({
      ...current,
      [field]: validate(field, value, strings),
    }));
  }

  function clearError(field: Field) {
    setErrors((current) =>
      current[field] ? { ...current, [field]: undefined } : current,
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    // method="post" keeps the password out of the URL if the form is sent before this code loads.
    event.preventDefault();
    if (submittingRef.current) return;

    const next: Errors = {
      email: validate("email", email, strings),
      password: validate("password", password, strings),
    };
    // Render the errors first, so a screen reader hears the message when focus lands on the field.
    flushSync(() => setErrors(next));
    if (next.email) emailRef.current?.focus();
    else if (next.password) passwordRef.current?.focus();
    if (next.email || next.password) return;

    submittingRef.current = true;
    setIsSubmitting(true);
    setRequestError(undefined);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");
      if (!apiUrl) throw new Error();

      const response = await fetch(`${apiUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data: unknown = await response.json();

      if (!response.ok) {
        const message =
          typeof data === "object" &&
          data !== null &&
          "message" in data &&
          typeof data.message === "string"
            ? data.message
            : strings.requestFailed;
        setRequestError(message);
        return;
      }

      if (
        typeof data !== "object" ||
        data === null ||
        !("message" in data) ||
        typeof data.message !== "string" ||
        !("user" in data) ||
        typeof data.user !== "object" ||
        data.user === null ||
        !("id" in data.user) ||
        typeof data.user.id !== "string" ||
        !("session" in data) ||
        typeof data.session !== "object" ||
        data.session === null ||
        !("access_token" in data.session) ||
        typeof data.session.access_token !== "string" ||
        !("refresh_token" in data.session) ||
        typeof data.session.refresh_token !== "string"
      ) {
        throw new Error();
      }

      const result = data as LoginResponse;
      if (
        !result.user.id ||
        !result.session.access_token ||
        !result.session.refresh_token
      ) {
        throw new Error();
      }
      // Kept in this browser, so the app's pages can call the backend as this user.
      saveSession(result.session);
      router.push(dashboardPath(lang));
    } catch {
      setRequestError(strings.requestFailed);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <form
      method="post"
      noValidate
      onSubmit={handleSubmit}
      className="flex flex-col gap-4"
      aria-busy={isSubmitting}
    >
      <TextField
        ref={emailRef}
        label={strings.emailLabel}
        type="email"
        name="email"
        inputMode="email"
        autoComplete="email"
        value={email}
        placeholder={strings.emailPlaceholder}
        error={errors.email}
        onBlur={() => handleBlur("email", email)}
        onChange={(event) => {
          setEmail(event.target.value);
          clearError("email");
          setRequestError(undefined);
        }}
      />
      <TextField
        ref={passwordRef}
        label={strings.passwordLabel}
        type="password"
        name="password"
        autoComplete="current-password"
        value={password}
        placeholder={strings.passwordPlaceholder}
        toggleLabels={{
          show: strings.showPassword,
          hide: strings.hidePassword,
        }}
        error={errors.password}
        onBlur={() => handleBlur("password", password)}
        onChange={(event) => {
          setPassword(event.target.value);
          clearError("password");
          setRequestError(undefined);
        }}
      />
      <TextLink href={`/${lang}/forgot-password`} className="self-start">
        {strings.forgotPassword}
      </TextLink>
      {requestError && (
        <p role="alert" className="text-sm text-destructive">
          {requestError}
        </p>
      )}
      <Button
        type="submit"
        disabled={isSubmitting}
        className="h-13 w-full rounded-[8px] px-6 text-base font-semibold focus-visible:outline-solid focus-visible:ring-0"
      >
        {strings.submit}
      </Button>
    </form>
  );
}
