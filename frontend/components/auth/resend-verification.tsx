"use client";

import { useState } from "react";

import { textLinkClassName } from "@/components/auth/text-link";
import { ApiError, postPublic } from "@/lib/api";
import { pendingEmail } from "@/lib/session";

type ResendVerificationStrings = {
  resendPrompt: string;
  resendButton: string;
  resent: string;
  requestFailed: string;
  tooSoon: string;
};

/**
 * "Send a new link", under "Check your email": sends the sign-up email again (POST
 * /api/auth/resend-verification) to the email from the sign-up or Join page (lib/session.ts,
 * pendingEmail). The link in it confirms the email and signs them in (EmailLinkHandler).
 */
export function ResendVerification({ strings }: { strings: ResendVerificationStrings }) {
  // The answer to "Send a new link": sent, or why not.
  const [note, setNote] = useState<{ tone: "success" | "danger"; text: string }>();

  async function resend() {
    const email = pendingEmail();
    setNote(undefined);
    if (!email) {
      setNote({ tone: "danger", text: strings.requestFailed });
      return;
    }
    try {
      await postPublic("/api/auth/resend-verification", { email });
      setNote({ tone: "success", text: strings.resent });
    } catch (problem) {
      setNote({ tone: "danger", text: problem instanceof ApiError && problem.status === 429 ? strings.tooSoon : strings.requestFailed });
    }
  }

  return (
    <div className="flex flex-col items-start">
      <p className="text-base text-muted-foreground">{strings.resendPrompt}</p>
      <button type="button" onClick={resend} className={textLinkClassName}>
        {strings.resendButton}
      </button>
      {/* Always in the page, so screen readers notice when a message appears in it. */}
      <p role="status" className={note?.tone === "danger" ? "text-sm font-medium text-danger" : "text-sm font-medium text-success"}>
        {note?.text}
      </p>
    </div>
  );
}
