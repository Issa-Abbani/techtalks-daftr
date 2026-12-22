"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { CircleAlert, LoaderCircle, Users } from "lucide-react";

import { Skeleton } from "@/components/app/skeleton";
import { PasswordRules } from "@/components/auth/password-rules";
import { TextField } from "@/components/auth/text-field";
import { failedPasswordRules } from "@/components/auth/validation";
import { TextLink } from "@/components/auth/text-link";
import { Button } from "@/components/ui/button";
import { fill, formatDate } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { joinWithInvitation, lookupInvitation, type InvitationDetails } from "@/lib/invitations-api";
import { dashboardPath, signupPath } from "@/lib/routes";
import { rememberPendingEmail, saveSession } from "@/lib/session";

type JoinFormProps = {
  lang: Locale;
  strings: Dictionary["join"];
  auth: Dictionary["auth"];
};

type State =
  | { step: "checking" }
  | { step: "missing" | "invalid" | "failed" }
  | { step: "ready"; token: string; invitation: InvitationDetails };

/** The invitation token from the address (?invite=...), or "" when there is none. */
function tokenFromAddress() {
  return new URLSearchParams(window.location.search).get("invite")?.trim() ?? "";
}

/**
 * Accepting an invitation (/[lang]/join?invite=<token>, where invite links lead): checks the
 * link with the backend, then shows which business and role it's for, with the email it was sent
 * to filled in and fixed. Choosing a password creates the login and joins that business.
 * A link that's missing, unknown, expired or used says so, with a way forward.
 */
export function JoinForm({ lang, strings, auth }: JoinFormProps) {
  const [state, setState] = useState<State>({ step: "checking" });
  // Bumped by "Try again" after a failed check.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false;
    const token = tokenFromAddress();
    const check = token
      ? lookupInvitation(token).then((result): State => (result.ok ? { step: "ready", token, invitation: result.invitation } : { step: result.error }))
      : Promise.resolve<State>({ step: "missing" });
    check.then((next) => {
      if (!stale) setState(next);
    });
    return () => {
      stale = true;
    };
  }, [attempt]);

  if (state.step === "checking") {
    return (
      <>
        <p role="status" className="flex items-center gap-2 text-base text-muted-foreground">
          <LoaderCircle className="size-5 shrink-0 motion-safe:animate-spin" aria-hidden />
          {strings.checking}
        </p>
        {/* The shape of the join form, so the page doesn't jump when it arrives. */}
        <div aria-hidden className="flex flex-col gap-4">
          <Skeleton className="h-9 w-3/4" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="mt-2 h-13 w-full rounded-[8px]" />
          <Skeleton className="h-13 w-full rounded-[8px]" />
          <Skeleton className="h-13 w-full rounded-[8px]" />
        </div>
      </>
    );
  }

  if (state.step !== "ready") {
    const text = strings[state.step];
    return (
      <div className="flex flex-col items-start gap-4">
        <span className="grid size-12 place-items-center rounded-lg bg-danger-soft text-danger-solid">
          <CircleAlert className="size-6" aria-hidden />
        </span>
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{text.title}</h1>
          <p className="text-base text-muted-foreground">{text.line}</p>
        </div>
        {state.step === "failed" ? (
          <Button
            type="button"
            onClick={() => {
              setState({ step: "checking" });
              setAttempt((current) => current + 1);
            }}
            className="h-13 w-full rounded-[8px] px-6 text-base font-semibold focus-visible:outline-solid focus-visible:ring-0"
          >
            {strings.failed.retry}
          </Button>
        ) : null}
        <OwnBusiness lang={lang} strings={strings} />
      </div>
    );
  }

  return <ReadyForm lang={lang} strings={strings} auth={auth} token={state.token} invitation={state.invitation} />;
}

function ReadyForm({ lang, strings, auth, token, invitation }: JoinFormProps & { token: string; invitation: InvitationDetails }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [requestError, setRequestError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const business = invitation.organizationName ?? "Daftr";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    // method="post" keeps the password out of the address if the form is sent before this code loads.
    event.preventDefault();
    if (submittingRef.current) return;
    const problem = !password
      ? auth.errors.passwordRequired
      : failedPasswordRules(password, invitation.email).length
        ? auth.errors.passwordWeak
        : undefined;
    // Show the error first, so a screen reader hears it when focus lands on the field.
    flushSync(() => setError(problem));
    if (problem) {
      passwordRef.current?.focus();
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setRequestError(undefined);
    const result = await joinWithInvitation({ email: invitation.email, password, token });
    submittingRef.current = false;
    setSubmitting(false);
    if (!result.ok) {
      setRequestError(result.message ?? auth.errors.requestFailed);
    } else if (result.session) {
      // Email confirmation is off: they're in straight away.
      saveSession(result.session);
      router.push(dashboardPath(lang));
    } else {
      // Like signing up: the new login confirms its email next, with the link it was sent.
      rememberPendingEmail(invitation.email);
      router.push(`/${lang}/verify-email`);
    }
  }

  return (
    <>
      <div className="flex flex-col items-start gap-3">
        <span className="grid size-12 place-items-center rounded-lg bg-primary-soft text-primary">
          <Users className="size-6" aria-hidden />
        </span>
        <h1 className="text-3xl font-semibold tracking-[-0.02em] break-words text-ink">{fill(strings.heading, { business })}</h1>
        <p className="text-base text-muted-foreground">
          {invitation.roleName ? fill(strings.line, { role: invitation.roleName }) : strings.lineNoRole}
        </p>
      </div>
      <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4" aria-busy={submitting}>
        <TextField
          label={auth.fields.emailLabel}
          type="email"
          name="email"
          value={invitation.email}
          readOnly
          dir="ltr"
          hint={strings.emailHint}
          autoComplete="username"
        />
        <TextField
          ref={passwordRef}
          label={auth.fields.passwordLabel}
          type="password"
          name="password"
          autoComplete="new-password"
          value={password}
          toggleLabels={{ show: auth.fields.showPassword, hide: auth.fields.hidePassword }}
          error={error}
          onChange={(event) => {
            setPassword(event.target.value);
            setError(undefined);
            setRequestError(undefined);
          }}
        />
        <PasswordRules password={password} email={invitation.email} strings={auth.passwordRules} />
        {requestError ? (
          <p role="alert" className="text-sm font-medium text-danger-solid">
            {requestError}
          </p>
        ) : null}
        <Button
          type="submit"
          disabled={submitting}
          className="h-13 w-full rounded-[8px] px-6 text-base font-semibold focus-visible:outline-solid focus-visible:ring-0"
        >
          {fill(strings.submit, { business })}
        </Button>
        <p className="text-sm text-muted-foreground">
          {fill(strings.expires, { date: formatDate(lang, invitation.expiresAt.slice(0, 10)) })}
        </p>
      </form>
      <OwnBusiness lang={lang} strings={strings} />
    </>
  );
}

/** For someone who'd rather start their own shop: the normal sign-up. */
function OwnBusiness({ lang, strings }: { lang: Locale; strings: Dictionary["join"] }) {
  return (
    <div className="flex flex-col items-start">
      <p className="text-base text-muted-foreground">{strings.ownBusinessPrompt}</p>
      <TextLink href={signupPath(lang)}>{strings.ownBusinessLink}</TextLink>
    </div>
  );
}
