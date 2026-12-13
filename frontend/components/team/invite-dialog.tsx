"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Copy, Mail, MessageCircle } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Modal } from "@/components/app/modal";
import { ChoiceField } from "@/components/app/choice-field";
import { TextField } from "@/components/auth/text-field";
import { Button } from "@/components/ui/button";
import { fill } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import { validateInvite, type InviteFormErrors, type Member, type Role } from "@/lib/team";
import { cn } from "@/lib/utils";

/** An invitation's link, ready to send: shown once, right after it's made. */
export type InviteLinkInfo = { inviteUrl: string; email: string };

/** What inviting resolves to: the link to share, or a problem to show in the form. */
export type InviteOutcome = InviteLinkInfo | { error: "emailTaken" | "roleGone" | "planLimit" | "failed" };

type InviteDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The link to show. Without one the modal shows the invite form; the page sets it once inviting worked. */
  link?: InviteLinkInfo;
  roles: Role[];
  members: Member[];
  /** The business's name, for the message sent with the link. */
  business: string;
  strings: Dictionary["team"];
  closeLabel: string;
  onInvite: (email: string, roleId: string) => Promise<InviteOutcome>;
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * "Invite someone": their email and a role, then the invitation link to send them, by WhatsApp,
 * email or copied into any message. The backend keeps only a hash of the link, so it's shown
 * this once. Also opens straight on a new link for an existing invitation ("Make a new link").
 */
export function InviteDialog({ open, onOpenChange, link, roles, members, business, strings, closeLabel, onInvite, onCloseAutoFocus }: InviteDialogProps) {
  const text = strings.inviteForm;
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={link ? fill(text.linkTitle, { person: link.email }) : text.title}
      description={link ? text.linkLine : text.line}
      closeLabel={closeLabel}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {link ? (
        <InviteLink link={link} business={business} strings={strings} onDone={() => onOpenChange(false)} />
      ) : (
        <InviteForm roles={roles} members={members} strings={strings} onCancel={() => onOpenChange(false)} onInvite={onInvite} />
      )}
    </Modal>
  );
}

function InviteForm({
  roles,
  members,
  strings,
  onInvite,
  onCancel,
}: Pick<InviteDialogProps, "roles" | "members" | "strings" | "onInvite"> & { onCancel: () => void }) {
  const text = strings.inviteForm;
  const [roleId, setRoleId] = useState("");
  const [errors, setErrors] = useState<InviteFormErrors>({});
  // A problem from the server rather than one field: shown under the email, or the role.
  const [serverError, setServerError] = useState<{ field: "email" | "roleId"; message: string }>();
  const saving = useRef(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const roleRef = useRef<HTMLButtonElement>(null);

  function show(next: InviteFormErrors, server?: { field: "email" | "roleId"; message: string }) {
    // Show the errors first, so a screen reader hears them when focus lands on the field.
    flushSync(() => {
      setErrors(next);
      setServerError(server);
    });
    if (next.email || server?.field === "email") emailRef.current?.focus();
    else roleRef.current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const checked = validateInvite({ email: emailRef.current?.value ?? "", roleId }, roles, members);
    if ("errors" in checked) return show(checked.errors);

    saving.current = true;
    try {
      const outcome = await onInvite(checked.email, checked.roleId);
      if ("error" in outcome) {
        if (outcome.error === "roleGone") {
          setRoleId("");
          show({}, { field: "roleId", message: text.errors.roleGone });
        } else {
          show({}, { field: "email", message: outcome.error === "failed" ? text.errors.failed : text.errors[outcome.error] });
        }
      }
    } finally {
      saving.current = false;
    }
  }

  const emailError = errors.email ? text.errors.email[errors.email] : serverError?.field === "email" ? serverError.message : undefined;
  const roleError = errors.roleId ? text.errors.roleRequired : serverError?.field === "roleId" ? serverError.message : undefined;
  const buttonClass = cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6");

  return (
    <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      <TextField
        ref={emailRef}
        type="email"
        label={text.emailLabel}
        name="email"
        placeholder={text.emailPlaceholder}
        autoComplete="off"
        error={emailError}
        onChange={() => {
          setErrors((current) => ({ ...current, email: undefined }));
          setServerError((current) => (current?.field === "email" ? undefined : current));
        }}
      />
      <ChoiceField
        ref={roleRef}
        label={text.roleLabel}
        name="roleId"
        value={roleId}
        placeholder={text.rolePlaceholder}
        options={roles.map((role) => ({ value: role.id, label: role.name }))}
        onValueChange={(next) => {
          setRoleId(next);
          setErrors((current) => ({ ...current, roleId: undefined }));
          setServerError((current) => (current?.field === "roleId" ? undefined : current));
        }}
        hint={roles.length === 0 ? text.noRoles : undefined}
        error={roleError}
      />
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} className={buttonClass}>
          {text.cancel}
        </Button>
        <Button type="submit" className={buttonClass}>
          {text.create}
        </Button>
      </div>
    </form>
  );
}

function InviteLink({ link, business, strings, onDone }: { link: InviteLinkInfo; business: string; strings: Dictionary["team"]; onDone: () => void }) {
  const text = strings.inviteForm;
  const { inviteUrl, email } = link;
  // The message that goes with the link: "Join Buzzy Beans on Daftr: https://…".
  const message = fill(text.shareText, { business, link: inviteUrl });
  const whatsApp = `https://wa.me/?text=${encodeURIComponent(message)}`;
  const mail = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(fill(text.emailSubject, { business }))}&body=${encodeURIComponent(message)}`;
  const buttonClass = cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6");
  const [copyNote, setCopyNote] = useState<{ ok: boolean; text: string }>();
  const linkRef = useRef<HTMLInputElement>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopyNote({ ok: true, text: text.copied });
    } catch {
      // No clipboard (an old browser, or permission refused): select the link so it's easy to copy by hand.
      linkRef.current?.select();
      setCopyNote({ ok: false, text: text.copyFailed });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <TextField
        ref={linkRef}
        label={text.linkLabel}
        name="inviteUrl"
        value={inviteUrl}
        readOnly
        dir="ltr"
        onFocus={(event) => event.target.select()}
        data-i18n-ignore
      />
      <p aria-live="polite" className={cn("min-h-6 text-sm font-medium", copyNote?.ok ? "text-success" : "text-danger-solid")}>
        {copyNote?.text}
      </p>
      {/* Ways to send it: WhatsApp and email open with the message written; Copy works for anything else. */}
      <div className="grid gap-2 sm:grid-cols-2">
        <Button asChild variant="outline" className={buttonClass}>
          <a href={whatsApp} target="_blank" rel="noopener noreferrer">
            <MessageCircle className="size-5" aria-hidden />
            {text.whatsApp}
          </a>
        </Button>
        <Button asChild variant="outline" className={buttonClass}>
          <a href={mail}>
            <Mail className="size-5" aria-hidden />
            {text.email}
          </a>
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button type="button" onClick={copy} className={buttonClass}>
          <Copy className="size-5" aria-hidden />
          {text.copy}
        </Button>
        <Button type="button" variant="outline" onClick={onDone} className={buttonClass}>
          {text.done}
        </Button>
      </div>
    </div>
  );
}
