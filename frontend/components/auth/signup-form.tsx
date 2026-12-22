"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";

import { PasswordRules, type PasswordRuleStrings } from "@/components/auth/password-rules";
import { TextField } from "@/components/auth/text-field";
import { failedPasswordRules, isEmail } from "@/components/auth/validation";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/lib/i18n-config";
import { dashboardPath } from "@/lib/routes";
import { rememberPendingEmail, saveSession, type ApiSession } from "@/lib/session";

type SignupResponse = {
  message: string;
  user: { id: string };
  session: ApiSession | null;
};

type SignupFormStrings = {
  businessNameLabel: string;
  businessNameHint: string;
  businessNamePlaceholder: string;
  emailLabel: string;
  emailPlaceholder: string;
  passwordLabel: string;
  passwordRules: PasswordRuleStrings & { met: string; notMet: string };
  showPassword: string;
  hidePassword: string;
  submit: string;
  businessNameRequired: string;
  emailRequired: string;
  emailInvalid: string;
  passwordRequired: string;
  passwordWeak: string;
  requestFailed: string;
};

// "organizationName" is the field key in code; owners see "Business name".
type Field = "organizationName" | "email" | "password";
type Errors = Partial<Record<Field, string>>;

// In screen order, so the first invalid field gets focus.
const FIELDS: Field[] = ["organizationName", "email", "password"];

function validate(field: Field, value: string, strings: SignupFormStrings, email: string) {
  if (field === "organizationName") {
    return value.trim() ? undefined : strings.businessNameRequired;
  }
  if (field === "email") {
    const email = value.trim();
    if (!email) return strings.emailRequired;
    if (!isEmail(email)) return strings.emailInvalid;
    return undefined;
  }
  if (!value) return strings.passwordRequired;
  if (failedPasswordRules(value, email).length) return strings.passwordWeak;
  return undefined;
}

export function SignupForm({ lang, strings }: { lang: Locale; strings: SignupFormStrings }) {
  const router = useRouter();
  const [organizationName, setOrganizationName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [requestError, setRequestError] = useState<string>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const organizationNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const refs = { organizationName: organizationNameRef, email: emailRef, password: passwordRef };

  function handleBlur(field: Field, value: string) {
    // Empty fields are flagged on submit, so tabbing or tapping past a field doesn't nag.
    if (!value.trim()) return;
    setErrors((current) => ({ ...current, [field]: validate(field, value, strings, email) }));
  }

  function clearError(field: Field) {
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    // method="post" keeps the password out of the URL if the form is sent before this code loads.
    event.preventDefault();
    if (submittingRef.current) return;

    const values = { organizationName, email, password };
    const next: Errors = {};
    for (const field of FIELDS) {
      next[field] = validate(field, values[field], strings, email);
    }
    // Render the errors first, so a screen reader hears the message when focus lands on the field.
    flushSync(() => setErrors(next));
    const firstInvalid = FIELDS.find((field) => next[field]);
    if (firstInvalid) refs[firstInvalid].current?.focus();
    if (firstInvalid) return;

    submittingRef.current = true;
    setIsSubmitting(true);
    setRequestError(undefined);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");
      if (!apiUrl) throw new Error();

      const response = await fetch(`${apiUrl}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          organizationName: organizationName.trim(),
        }),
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
        !(
          data.session === null ||
          (typeof data.session === "object" &&
            data.session !== null &&
            "access_token" in data.session &&
            typeof data.session.access_token === "string" &&
            "refresh_token" in data.session &&
            typeof data.session.refresh_token === "string")
        )
      ) {
        throw new Error();
      }

      const result = data as SignupResponse;
      if (
        !result.user.id ||
        (result.session !== null &&
          (!result.session.access_token || !result.session.refresh_token))
      ) {
        throw new Error();
      }
      // Registration can succeed without a session when email confirmation is on: the link in
      // the email confirms it (Check your email says so). With a session, they're in straight away.
      if (result.session) {
        saveSession(result.session);
        router.push(dashboardPath(lang));
      } else {
        rememberPendingEmail(email.trim().toLowerCase());
        router.push(`/${lang}/verify-email`);
      }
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
        ref={organizationNameRef}
        label={strings.businessNameLabel}
        name="organizationName"
        autoComplete="organization"
        value={organizationName}
        placeholder={strings.businessNamePlaceholder}
        hint={strings.businessNameHint}
        error={errors.organizationName}
        onBlur={() => handleBlur("organizationName", organizationName)}
        onChange={(event) => {
          setOrganizationName(event.target.value);
          clearError("organizationName");
          setRequestError(undefined);
        }}
      />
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
        autoComplete="new-password"
        value={password}
        toggleLabels={{ show: strings.showPassword, hide: strings.hidePassword }}
        error={errors.password}
        onBlur={() => handleBlur("password", password)}
        onChange={(event) => {
          setPassword(event.target.value);
          clearError("password");
          setRequestError(undefined);
        }}
      />
      <PasswordRules password={password} email={email} strings={strings.passwordRules} />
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
