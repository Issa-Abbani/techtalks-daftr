"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Copy, RefreshCw } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { ChoiceField } from "@/components/app/choice-field";
import { Modal } from "@/components/app/modal";
import { TextField } from "@/components/auth/text-field";
import { failedPasswordRules, isEmail } from "@/components/auth/validation";
import { Button } from "@/components/ui/button";
import type { AdminBusinessDetail, NewBusiness } from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { fill } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { loginPath } from "@/lib/routes";
import { cn } from "@/lib/utils";

type Strings = Dictionary["admin"]["create"];
type Errors = { name?: string; ownerEmail?: string; password?: string };
type Created = { business: AdminBusinessDetail; password: string };

const buttonClass = cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6");

// Without look-alikes (0/O, 1/l/I), since the password may be read out or typed by hand.
const PASSWORD_SETS = ["abcdefghijkmnpqrstuvwxyz", "ABCDEFGHJKLMNPQRSTUVWXYZ", "23456789", "!@#$%-"];

/** A random password that meets the sign-up rules: 16 characters, at least 4 of each kind. */
function strongPassword() {
  const random = (below: number) => crypto.getRandomValues(new Uint32Array(1))[0] % below;
  const characters = Array.from({ length: 16 }, (_, i) => {
    const set = PASSWORD_SETS[i % PASSWORD_SETS.length];
    return set[random(set.length)];
  });
  for (let i = characters.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [characters[i], characters[j]] = [characters[j], characters[i]];
  }
  return characters.join("");
}

/**
 * "New business" in the God dashboard: creates a business and its owner's login in one step, with
 * no confirmation email and no application. Then shows the login details to pass on; the password
 * is never shown again. Closing after that opens the new business (onCreated).
 */
export function NewBusinessDialog({
  lang,
  open,
  strings,
  closeLabel,
  create,
  onClose,
  onCreated,
}: {
  lang: Locale;
  open: boolean;
  strings: Strings;
  closeLabel: string;
  create: (input: NewBusiness) => Promise<AdminBusinessDetail>;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [created, setCreated] = useState<Created | null>(null);
  const close = () => (created ? onCreated(created.business.id) : onClose());
  return (
    <Modal
      open={open}
      onOpenChange={(next) => !next && close()}
      title={created ? fill(strings.doneTitle, { business: created.business.name }) : strings.title}
      description={created ? strings.doneLine : strings.line}
      closeLabel={closeLabel}
    >
      {created ? (
        <LoginDetails lang={lang} created={created} strings={strings} onDone={close} />
      ) : (
        <NewBusinessForm strings={strings} create={create} onCancel={onClose} onCreated={setCreated} />
      )}
    </Modal>
  );
}

function NewBusinessForm({
  strings,
  create,
  onCancel,
  onCreated,
}: {
  strings: Strings;
  create: (input: NewBusiness) => Promise<AdminBusinessDetail>;
  onCancel: () => void;
  onCreated: (created: Created) => void;
}) {
  const [password, setPassword] = useState(strongPassword);
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  function showErrors(next: Errors) {
    // Show the errors first, so a screen reader hears them when focus lands on the field.
    flushSync(() => setErrors(next));
    const first = (["name", "ownerEmail", "password"] as const).find((field) => next[field]);
    formRef.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
  }
  const clear = (field: keyof Errors) => setErrors((current) => ({ ...current, [field]: undefined }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name")).trim();
    const ownerEmail = String(form.get("ownerEmail")).trim().toLowerCase();
    const found: Errors = {
      name: name ? undefined : strings.errors.name,
      ownerEmail: isEmail(ownerEmail) ? undefined : strings.errors.email,
      password: failedPasswordRules(password, ownerEmail).length ? strings.errors.password : undefined,
    };
    setProblem("");
    if (found.name || found.ownerEmail || found.password) return showErrors(found);

    setSaving(true);
    try {
      const currency = form.get("currency") === "LBP" ? "LBP" : "USD";
      onCreated({ business: await create({ name, ownerEmail, password, currency }), password });
    } catch (error) {
      if (error instanceof ApiError && error.code === "already_exists") showErrors({ ownerEmail: strings.errors.emailTaken });
      else setProblem(strings.errors.failed);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form ref={formRef} method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      <TextField label={strings.nameLabel} name="name" maxLength={120} autoComplete="off" error={errors.name} onChange={() => clear("name")} />
      <TextField
        type="email"
        label={strings.emailLabel}
        name="ownerEmail"
        autoComplete="off"
        error={errors.ownerEmail}
        onChange={() => clear("ownerEmail")}
      />
      <TextField
        label={strings.passwordLabel}
        name="password"
        value={password}
        dir="ltr"
        // On the Arabic page the button is on the left, where a left-to-right box starts.
        className="rtl:ps-13 rtl:pe-4 rtl:text-end"
        autoComplete="off"
        spellCheck={false}
        hint={strings.passwordHint}
        error={errors.password}
        onChange={(event) => {
          setPassword(event.target.value);
          clear("password");
        }}
        endAction={
          <button
            type="button"
            aria-label={strings.newPassword}
            title={strings.newPassword}
            onClick={() => {
              setPassword(strongPassword());
              clear("password");
            }}
            className="inline-flex size-11 items-center justify-center rounded-[8px] text-primary hover:bg-primary-soft"
          >
            <RefreshCw className="size-5" aria-hidden />
          </button>
        }
      />
      <ChoiceField
        label={strings.currencyLabel}
        name="currency"
        defaultValue="USD"
        options={[
          { value: "USD", label: strings.currencies.USD },
          { value: "LBP", label: strings.currencies.LBP },
        ]}
      />
      {problem ? (
        <p role="alert" className="text-sm font-medium text-danger-solid">
          {problem}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} className={buttonClass}>
          {strings.cancel}
        </Button>
        <Button type="submit" disabled={saving} className={buttonClass}>
          {strings.submit}
        </Button>
      </div>
    </form>
  );
}

function LoginDetails({ lang, created, strings, onDone }: { lang: Locale; created: Created; strings: Strings; onDone: () => void }) {
  const [copyNote, setCopyNote] = useState<{ ok: boolean; text: string }>();
  const email = created.business.ownerEmail ?? "";

  async function copy() {
    const link = `${window.location.origin}${loginPath(lang)}`;
    try {
      await navigator.clipboard.writeText(`${link}\n${strings.emailLabel}: ${email}\n${strings.passwordLabel}: ${created.password}`);
      setCopyNote({ ok: true, text: strings.copied });
    } catch {
      // No clipboard (an old browser, or permission refused): the details are on screen to copy by hand.
      setCopyNote({ ok: false, text: strings.copyFailed });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <dl className="flex flex-col gap-3 rounded-lg border border-border bg-canvas p-4">
        {[
          [strings.emailLabel, email],
          [strings.passwordLabel, created.password],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd dir="ltr" className="text-base font-medium break-all text-ink select-all rtl:text-end" data-i18n-ignore>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <p aria-live="polite" className={cn("min-h-6 text-sm font-medium", copyNote?.ok ? "text-success" : "text-danger-solid")}>
        {copyNote?.text}
      </p>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button type="button" onClick={copy} className={buttonClass}>
          <Copy className="size-5" aria-hidden />
          {strings.copy}
        </Button>
        <Button type="button" variant="outline" onClick={onDone} className={buttonClass}>
          {strings.done}
        </Button>
      </div>
    </div>
  );
}
