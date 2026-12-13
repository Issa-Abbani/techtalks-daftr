"use client";

import { useRef, useState, type ReactNode, type Ref } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";

import type { InviteLinkInfo, InviteOutcome } from "@/components/team/invite-dialog";
import { fill } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { TeamApi } from "@/lib/team-api";
import { cn } from "@/lib/utils";

/*
 * Pieces the Team and Invitations pages share: the message that confirms each change, list rows
 * with icon buttons, email addresses, and inviting someone.
 */

export type Notice = { tone: "success" | "danger"; text: string };

/**
 * The page's one message line ("Karim is now Cashier."). After a change made in a modal, focus
 * goes to the message when the modal closes, rather than back to the button that opened it:
 * that button may be gone (a removed person's Remove button). Pass `handleModalClosed` to each
 * modal's onCloseAutoFocus.
 */
export function useNotice() {
  const [notice, setNotice] = useState<Notice>();
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const focusNext = useRef(false);

  /** Shows a message. `focusNow` focuses it straight away (no modal is closing). */
  function announce(next: Notice, focusNow = false) {
    setNotice(next);
    if (focusNow) requestAnimationFrame(() => noticeRef.current?.focus());
    else focusNext.current = true;
  }

  function handleModalClosed(event: Event) {
    if (!focusNext.current) return; // cancelled: focus goes back to the button that opened it
    event.preventDefault();
    focusNext.current = false;
    noticeRef.current?.focus();
  }

  return { notice, noticeRef, announce, handleModalClosed };
}

/** Where the message shows. Always in the page, so screen readers notice when one appears. */
export function NoticeLine({ notice, noticeRef }: { notice?: Notice; noticeRef: Ref<HTMLParagraphElement> }) {
  return (
    <div role="status">
      {notice ? (
        <p
          ref={noticeRef}
          tabIndex={-1}
          key={`${notice.tone}:${notice.text}`}
          className={cn(
            "flex items-start gap-2 rounded-[8px] p-3 text-base font-medium motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-2 motion-safe:duration-300",
            notice.tone === "success" ? "bg-success-soft text-success" : "bg-danger-soft text-danger"
          )}
        >
          {notice.tone === "success" ? (
            <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
          ) : (
            <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
          )}
          {notice.text}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Inviting someone: the API call, the message, and the link the invite modal shows once.
 * `reissue` makes a new link for an existing invitation (the old one stops working).
 */
export function useInviting(api: TeamApi, strings: Dictionary["team"], announce: (notice: Notice) => void, refresh: () => void) {
  const [link, setLink] = useState<InviteLinkInfo>();

  async function invite(email: string, roleId: string, message = strings.messages.invited): Promise<InviteOutcome> {
    try {
      const result = await api.invite(email, roleId);
      refresh();
      if (!result.ok) return { error: result.error };
      // The message waits under the modal: the link has to be sent first.
      announce({ tone: "success", text: fill(message, { person: email }) });
      const created = { inviteUrl: result.inviteUrl, email };
      setLink(created);
      return created;
    } catch {
      return { error: "failed" };
    }
  }

  return {
    link,
    invite: (email: string, roleId: string) => invite(email, roleId),
    reissue: (email: string, roleId: string) => invite(email, roleId, strings.messages.newLink),
    /** Once the modal has closed: the next opening starts with the form again. */
    clearLink: () => setLink(undefined),
  };
}

/** One row of a list: a bold first line, muted lines under it, and icon buttons at the end. */
export function Row({ title, lines, actions }: { title: ReactNode; lines: ReactNode[]; actions?: ReactNode }) {
  return (
    <li className="flex items-start gap-2 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="font-semibold break-words text-ink">{title}</p>
        {lines.map((line, index) =>
          line ? (
            <p key={index} className="text-sm break-words text-muted-foreground">
              {line}
            </p>
          ) : null
        )}
      </div>
      {actions ? <div className="flex shrink-0 gap-1">{actions}</div> : null}
    </li>
  );
}

const iconButton =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground transition-colors hover:bg-primary-soft hover:text-ink";

export function IconButton({ label, danger = false, onClick, children }: { label: string; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(iconButton, danger && "text-danger-solid hover:bg-danger-soft hover:text-danger")}
    >
      {children}
    </button>
  );
}

/** An email address: always left to right, and not "English left on the Arabic page". */
export function Email({ address }: { address: string }) {
  return (
    <bdi dir="ltr" data-i18n-ignore className="break-all">
      {address}
    </bdi>
  );
}
