"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";

import { CODE_LENGTH, CodeInput } from "@/components/auth/code-input";
import { textLinkClassName } from "@/components/auth/text-link";
import { Button } from "@/components/ui/button";
import { ApiError, postPublic } from "@/lib/api";
import type { Locale } from "@/lib/i18n-config";
import { dashboardPath } from "@/lib/routes";
import { forgetPendingEmail, pendingEmail, saveSession, type ApiSession } from "@/lib/session";

type VerifyEmailFormStrings = {
  codeLabel: string;
  digitLabels: string[];
  submit: string;
  codeIncomplete: string;
  codeInvalid: string;
  requestFailed: string;
  resendPrompt: string;
  resendButton: string;
  resent: string;
  tooSoon: string;
};

/**
 * The 6-digit code from the sign-up email (Supabase Auth, through POST /api/auth/verify-email).
 * A right code confirms the email and signs the person in. The email comes from the sign-up or
 * Join page (lib/session.ts, pendingEmail).
 */
export function VerifyEmailForm({ lang, strings }: { lang: Locale; strings: VerifyEmailFormStrings }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  // The answer to "Send a new code": sent, or why not.
  const [resendNote, setResendNote] = useState<{ tone: "success" | "danger"; text: string }>();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const codeRef = useRef<HTMLDivElement>(null);

  function showError(message: string, focusIndex = 0) {
    // Render the error first, so a screen reader hears it when focus lands on the box.
    flushSync(() => setError(message));
    codeRef.current?.querySelectorAll("input")[focusIndex]?.focus();
  }

  async function verify(value: string) {
    if (value.length < CODE_LENGTH) {
      showError(strings.codeIncomplete, value.length); // the first empty box
      return;
    }
    if (busyRef.current) return;
    const email = pendingEmail();
    if (!email) {
      showError(strings.requestFailed);
      return;
    }

    busyRef.current = true;
    setBusy(true);
    setResendNote(undefined);
    try {
      const { session } = await postPublic<{ session: ApiSession }>("/api/auth/verify-email", { email, code: value });
      saveSession(session);
      forgetPendingEmail();
      router.push(dashboardPath(lang));
    } catch (problem) {
      showError(problem instanceof ApiError && problem.code === "code_invalid" ? strings.codeInvalid : strings.requestFailed);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function resend() {
    const email = pendingEmail();
    setResendNote(undefined);
    if (!email) {
      setResendNote({ tone: "danger", text: strings.requestFailed });
      return;
    }
    try {
      await postPublic("/api/auth/resend-verification", { email });
      setResendNote({ tone: "success", text: strings.resent });
    } catch (problem) {
      setResendNote({ tone: "danger", text: problem instanceof ApiError && problem.status === 429 ? strings.tooSoon : strings.requestFailed });
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void verify(code);
  }

  return (
    <>
      <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4" aria-busy={busy}>
        <div ref={codeRef}>
          <CodeInput
            legend={strings.codeLabel}
            digitLabels={strings.digitLabels}
            value={code}
            onChange={(value) => {
              setCode(value);
              setError(undefined);
            }}
            // Ledger: the code is checked as soon as the sixth digit arrives.
            onComplete={(value) => void verify(value)}
            error={error}
          />
        </div>
        <Button
          type="submit"
          disabled={busy}
          className="h-13 w-full rounded-[8px] px-6 text-base font-semibold focus-visible:outline-solid focus-visible:ring-0"
        >
          {strings.submit}
        </Button>
      </form>
      <div className="flex flex-col items-start">
        <p className="text-base text-muted-foreground">{strings.resendPrompt}</p>
        <button type="button" onClick={resend} className={textLinkClassName}>
          {strings.resendButton}
        </button>
        {/* Always in the page, so screen readers notice when a message appears in it. */}
        <p role="status" className={resendNote?.tone === "danger" ? "text-sm font-medium text-danger" : "text-sm font-medium text-success"}>
          {resendNote?.text}
        </p>
      </div>
    </>
  );
}
