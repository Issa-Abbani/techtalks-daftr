"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { CircleAlert, Clock, LoaderCircle, Lock, XCircle } from "lucide-react";

import { TextField } from "@/components/auth/text-field";
import { ChoiceField } from "@/components/app/choice-field";
import { TextAreaField } from "@/components/settings/text-area-field";
import { LogOutButton } from "@/components/settings/log-out-button";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  BUSINESS_TYPES,
  EMPLOYEE_RANGES,
  getMyApplication,
  isPhone,
  sampleGetMyApplication,
  sampleSubmitApplication,
  submitApplication,
  tidyPhone,
  type Application,
  type ApplicationInput,
  type BusinessType,
  type EmployeeRange,
  type MyApplication,
} from "@/lib/applications-api";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { fill } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { forgetMe } from "@/lib/me";
import { dashboardPath, loginPath } from "@/lib/routes";
import { getSession } from "@/lib/session";

type Strings = Dictionary["apply"];

const load = USE_SAMPLE_DATA ? sampleGetMyApplication : getMyApplication;
const send = USE_SAMPLE_DATA ? sampleSubmitApplication : submitApplication;

type State =
  | { step: "loading" }
  | { step: "failed" }
  | { step: "ready"; mine: MyApplication };

/**
 * /apply: where a business that isn't approved yet stands, and the application form.
 *   applying  -> the form
 *   pending   -> "being reviewed"
 *   declined  -> the reason, and the form filled in with the last answers, to send again
 *   suspended -> "suspended, contact us" (owner and staff)
 *   approved  -> straight to the dashboard
 * Staff of a business that isn't approved see a note to ask the owner.
 * The backend decides all of this (GET /api/applications/mine); this page only shows it.
 */
export function ApplyFlow({
  lang,
  strings,
  logoutLabel,
}: {
  lang: Locale;
  strings: Strings;
  logoutLabel: string;
}) {
  const router = useRouter();
  const [state, setState] = useState<State>({ step: "loading" });

  const fetchState = useCallback(() => {
    if (!USE_SAMPLE_DATA && !getSession()) {
      router.replace(loginPath(lang));
      return;
    }
    load()
      .then((mine) => setState({ step: "ready", mine }))
      .catch(() => setState({ step: "failed" }));
  }, [lang, router]);

  useEffect(fetchState, [fetchState]);

  const refresh = useCallback(() => {
    setState({ step: "loading" });
    fetchState();
  }, [fetchState]);

  useEffect(() => {
    if (state.step === "ready" && state.mine.status === "approved") {
      // The app's pages read the business's status from the cached "me"; it's out of date now.
      forgetMe();
      router.replace(dashboardPath(lang));
    }
  }, [state, lang, router]);

  if (
    state.step === "loading" ||
    (state.step === "ready" && state.mine.status === "approved")
  ) {
    return (
      <p
        role="status"
        className="flex items-center gap-2 text-base text-muted-foreground"
      >
        <LoaderCircle
          className="size-5 animate-spin motion-reduce:animate-none"
          aria-hidden
        />
        {strings.loading}
      </p>
    );
  }

  if (state.step === "failed") {
    return (
      <div className="flex flex-col items-start gap-4">
        <p
          role="alert"
          className="flex items-start gap-2 text-base font-medium text-danger-solid"
        >
          <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
          {strings.loadFailed}
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={refresh}
          className="h-11 rounded-[8px] px-4"
        >
          {strings.retry}
        </Button>
      </div>
    );
  }

  const { mine } = state;
  const logOut = <LogOutButton lang={lang} label={logoutLabel} />;

  if (mine.status === "suspended") {
    return (
      <Notice
        icon={<Lock className="size-6" aria-hidden />}
        heading={strings.suspendedHeading}
        tone="danger"
      >
        <p>{strings.suspendedBody}</p>
        {mine.suspendedReason ? (
          <p className="font-medium text-ink">
            {fill(strings.suspendedReason, { reason: mine.suspendedReason })}
          </p>
        ) : null}
        {logOut}
      </Notice>
    );
  }

  if (!mine.isOwner) {
    return (
      <Notice
        icon={<Clock className="size-6" aria-hidden />}
        heading={strings.staffHeading}
      >
        <p>{strings.staffBody}</p>
        <Button
          type="button"
          variant="outline"
          onClick={refresh}
          className="h-11 self-start rounded-[8px] px-4"
        >
          {strings.checkAgain}
        </Button>
        {logOut}
      </Notice>
    );
  }

  if (mine.status === "pending") {
    return (
      <Notice
        icon={<Clock className="size-6" aria-hidden />}
        heading={strings.pendingHeading}
      >
        <p>
          {fill(strings.pendingBody, {
            name: mine.application?.ownerName ?? "",
          })}
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={refresh}
          className="h-11 self-start rounded-[8px] px-4"
        >
          {strings.checkAgain}
        </Button>
        {logOut}
      </Notice>
    );
  }

  const declined = mine.status === "declined";
  return (
    <>
      {declined ? (
        <Notice
          icon={<XCircle className="size-6" aria-hidden />}
          heading={strings.declinedHeading}
          tone="danger"
        >
          {mine.application?.decisionReason ? (
            <p className="font-medium text-ink">
              {fill(strings.declinedReason, {
                reason: mine.application.decisionReason,
              })}
            </p>
          ) : null}
          <p>{strings.declinedBody}</p>
        </Notice>
      ) : (
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">
            {strings.heading}
          </h1>
          <p className="text-base text-muted-foreground">
            {strings.subheading}
          </p>
        </div>
      )}
      <ApplicationForm
        // A new form when the answers to start from change.
        key={mine.application?.id ?? "new"}
        strings={strings}
        initial={declined ? mine.application : null}
        submitLabel={declined ? strings.resubmit : strings.submit}
        onSent={(next) => setState({ step: "ready", mine: next })}
        onConflict={refresh}
      />
      {logOut}
    </>
  );
}

function Notice({
  icon,
  heading,
  tone = "neutral",
  children,
}: {
  icon: React.ReactNode;
  heading: string;
  tone?: "neutral" | "danger";
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      <span
        className={
          tone === "danger"
            ? "grid size-12 place-items-center rounded-lg bg-danger-soft text-danger-solid"
            : "grid size-12 place-items-center rounded-lg bg-primary-soft text-primary"
        }
      >
        {icon}
      </span>
      <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">
        {heading}
      </h1>
      <div className="flex flex-col gap-4 text-base text-muted-foreground">
        {children}
      </div>
    </div>
  );
}

type Field = "ownerName" | "phone" | "businessType" | "city" | "notes";
type Errors = Partial<Record<Field, string>>;
const FIELDS: Field[] = ["ownerName", "phone", "businessType", "city", "notes"];

function validate(
  values: Record<Field, string>,
  errors: Strings["errors"],
): Errors {
  return {
    ownerName: values.ownerName.trim() ? undefined : errors.ownerNameRequired,
    phone: !values.phone.trim()
      ? errors.phoneRequired
      : isPhone(values.phone)
        ? undefined
        : errors.phoneInvalid,
    businessType: values.businessType ? undefined : errors.businessTypeRequired,
    city: values.city.trim() ? undefined : errors.cityRequired,
    notes: values.notes.length > 1000 ? errors.notesTooLong : undefined,
  };
}

function ApplicationForm({
  strings,
  initial,
  submitLabel,
  onSent,
  onConflict,
}: {
  strings: Strings;
  initial: Application | null;
  submitLabel: string;
  onSent: (mine: MyApplication) => void;
  onConflict: () => void;
}) {
  const [values, setValues] = useState<Record<Field, string>>({
    ownerName: initial?.ownerName ?? "",
    phone: initial?.phone ?? "",
    businessType: initial?.businessType ?? "",
    city: initial?.city ?? "",
    notes: initial?.notes ?? "",
  });
  const [employees, setEmployees] = useState<string>(initial?.employees ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const [requestError, setRequestError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  function set(field: Field, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) =>
      current[field] ? { ...current, [field]: undefined } : current,
    );
    setRequestError(undefined);
  }

  function focusField(field: Field) {
    formRef.current
      ?.querySelector<HTMLElement>(
        `[name="${field}"], [data-field-name="${field}"]`,
      )
      ?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const next = validate(values, strings.errors);
    flushSync(() => setErrors(next));
    const firstInvalid = FIELDS.find((field) => next[field]);
    if (firstInvalid) {
      focusField(firstInvalid);
      return;
    }

    const input: ApplicationInput = {
      ownerName: values.ownerName.trim(),
      phone: tidyPhone(values.phone),
      businessType: values.businessType as BusinessType,
      city: values.city.trim(),
      employees: (employees || null) as EmployeeRange | null,
      notes: values.notes.trim() || null,
    };
    setBusy(true);
    setRequestError(undefined);
    try {
      onSent(await send(input));
    } catch (error) {
      if (error instanceof ApiError && error.code === "status_conflict") {
        onConflict();
        return;
      }
      if (
        error instanceof ApiError &&
        error.code === "validation_error" &&
        Array.isArray(error.details)
      ) {
        // The backend's own message for each field, in case its rules and ours ever differ.
        const fromServer: Errors = {};
        for (const issue of error.details as {
          field: string;
          message: string;
        }[]) {
          if (FIELDS.includes(issue.field as Field))
            fromServer[issue.field as Field] ??= issue.message;
        }
        flushSync(() => setErrors(fromServer));
        const first = FIELDS.find((field) => fromServer[field]);
        if (first) {
          focusField(first);
          return;
        }
      }
      setRequestError(strings.errors.requestFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={handleSubmit}
      className="flex flex-col gap-4"
      aria-busy={busy}
    >
      <TextField
        label={strings.ownerNameLabel}
        name="ownerName"
        autoComplete="name"
        maxLength={120}
        value={values.ownerName}
        error={errors.ownerName}
        onChange={(event) => set("ownerName", event.target.value)}
      />
      <TextField
        label={strings.phoneLabel}
        name="phone"
        type="text"
        inputMode="tel"
        autoComplete="tel"
        dir="ltr"
        maxLength={24}
        placeholder="+961 70 123 456"
        hint={strings.phoneHint}
        value={values.phone}
        error={errors.phone}
        className="rtl:text-end"
        onChange={(event) => set("phone", event.target.value)}
      />
      <ChoiceField
        label={strings.businessTypeLabel}
        name="businessType"
        placeholder={strings.businessTypePlaceholder}
        options={BUSINESS_TYPES.map((value) => ({
          value,
          label: strings.businessTypes[value],
        }))}
        value={values.businessType}
        error={errors.businessType}
        onValueChange={(value) => set("businessType", value)}
      />
      <TextField
        label={strings.cityLabel}
        name="city"
        autoComplete="address-level2"
        maxLength={200}
        placeholder={strings.cityPlaceholder}
        value={values.city}
        error={errors.city}
        onChange={(event) => set("city", event.target.value)}
      />
      <ChoiceField
        label={`${strings.employeesLabel} ${strings.optional}`}
        name="employees"
        placeholder={strings.employeesPlaceholder}
        options={EMPLOYEE_RANGES.map((value) => ({
          value,
          label: strings.employeeRanges[value],
        }))}
        value={employees}
        onValueChange={setEmployees}
      />
      <div className="flex flex-col gap-2">
        <TextAreaField
          label={strings.notesLabel}
          optionalLabel={strings.optional}
          name="notes"
          maxLength={1000}
          value={values.notes}
          onChange={(event) => set("notes", event.target.value)}
        />
        {errors.notes ? (
          <p className="flex items-start gap-2 text-sm font-medium text-danger-solid">
            <CircleAlert className="mt-px size-[18px] shrink-0" aria-hidden />
            {errors.notes}
          </p>
        ) : null}
      </div>
      {requestError ? (
        <p role="alert" className="text-sm font-medium text-danger-solid">
          {requestError}
        </p>
      ) : null}
      <Button
        type="submit"
        disabled={busy}
        className="h-13 w-full rounded-[8px] px-6 text-base font-semibold focus-visible:outline-solid focus-visible:ring-0"
      >
        {submitLabel}
      </Button>
    </form>
  );
}
