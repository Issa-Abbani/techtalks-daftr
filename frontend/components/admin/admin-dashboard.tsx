"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  CircleAlert,
  LoaderCircle,
  MessageCircle,
  Phone,
  Search,
} from "lucide-react";

import { ChoiceField } from "@/components/app/choice-field";
import { Modal } from "@/components/app/modal";
import { Pagination } from "@/components/app/pagination";
import { TextAreaField } from "@/components/settings/text-area-field";
import { Button } from "@/components/ui/button";
import {
  changePlan,
  changeStatus,
  getBusiness,
  isPlatformAdmin,
  listBusinesses,
  PLANS,
  sampleChangePlan,
  sampleChangeStatus,
  sampleGetBusiness,
  sampleListBusinesses,
  whatsAppLink,
  type AdminBusiness,
  type AdminBusinessDetail,
  type BusinessPage,
  type Plan,
  type StatusAction,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import type { BusinessStatus } from "@/lib/applications-api";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { fill, formatDate } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { cn } from "@/lib/utils";

const data = USE_SAMPLE_DATA
  ? {
      list: sampleListBusinesses,
      get: sampleGetBusiness,
      act: sampleChangeStatus,
      plan: sampleChangePlan,
      isAdmin: () => Promise.resolve(true),
    }
  : {
      list: listBusinesses,
      get: getBusiness,
      act: changeStatus,
      plan: changePlan,
      isAdmin: isPlatformAdmin,
    };

// "applying" businesses haven't asked for anything yet, so their tab comes last.
const TABS: BusinessStatus[] = [
  "pending",
  "approved",
  "declined",
  "suspended",
  "applying",
];

type Strings = Dictionary["admin"];
type Labels = {
  admin: Strings;
  apply: Dictionary["apply"];
  pagination: Dictionary["products"]["pagination"];
  close: string;
};

const day = (iso: string) => iso.slice(0, 10);

/**
 * The God dashboard (/admin): every business that applied, by status, with search; one business's
 * details, its application history and the decisions for its status. Platform admins only: the
 * backend answers 404 to anyone else, and so does this page.
 */
export function AdminDashboard({
  lang,
  labels,
}: {
  lang: Locale;
  labels: Labels;
}) {
  const s = labels.admin;
  const [access, setAccess] = useState<"checking" | "yes" | "no" | "failed">(
    "checking",
  );
  const [openForTesting, setOpenForTesting] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const fetchAccess = useCallback(() => {
    data
      .isAdmin()
      .then((yes) => setAccess(yes ? "yes" : "no"))
      .catch(() => setAccess("failed"));
  }, []);
  useEffect(fetchAccess, [fetchAccess]);
  const checkAccess = () => {
    setAccess("checking");
    fetchAccess();
  };

  useEffect(() => {
    if (access !== "yes" || USE_SAMPLE_DATA) return;
    import("@/lib/api").then(({ api }) =>
      api<{ openForTesting: boolean }>("/api/admin/me")
        .then((me) => setOpenForTesting(me.openForTesting))
        .catch(() => {}),
    );
  }, [access]);

  if (access === "checking") return <Loading label={labels.apply.loading} />;
  if (access === "failed")
    return (
      <Failed message={s.loadFailed} retry={s.retry} onRetry={checkAccess} />
    );
  // The same answer as an unknown address: the dashboard's existence isn't revealed.
  if (access === "no")
    return <p className="text-base text-muted-foreground">404</p>;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      {openForTesting ? (
        <p
          role="note"
          className="flex items-start gap-2 rounded-lg border border-border bg-warning-soft p-3 text-sm text-ink"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {s.openForTesting}
        </p>
      ) : null}
      {selected ? (
        <BusinessDetail
          lang={lang}
          id={selected}
          labels={labels}
          onBack={() => setSelected(null)}
        />
      ) : (
        <BusinessList lang={lang} labels={labels} onOpen={setSelected} />
      )}
    </div>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <p
      role="status"
      className="flex items-center gap-2 text-base text-muted-foreground"
    >
      <LoaderCircle
        className="size-5 animate-spin motion-reduce:animate-none"
        aria-hidden
      />
      {label}
    </p>
  );
}

function Failed({
  message,
  retry,
  onRetry,
}: {
  message: string;
  retry: string;
  onRetry: () => void;
}) {
  return (
    <div className="flex flex-col items-start gap-4">
      <p
        role="alert"
        className="flex items-start gap-2 text-base font-medium text-danger-solid"
      >
        <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
        {message}
      </p>
      <Button
        type="button"
        variant="outline"
        onClick={onRetry}
        className="h-11 rounded-[8px] px-4"
      >
        {retry}
      </Button>
    </div>
  );
}

function BusinessList({
  lang,
  labels,
  onOpen,
}: {
  lang: Locale;
  labels: Labels;
  onOpen: (id: string) => void;
}) {
  const s = labels.admin;
  const [status, setStatus] = useState<BusinessStatus>("pending");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<BusinessPage | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Search as you type, once typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let stale = false;
    data
      .list(status, query, page)
      .then((next) => {
        if (stale) return;
        setResult(next);
        setFailed(false);
      })
      .catch(() => {
        if (!stale) setFailed(true);
      });
    return () => {
      stale = true;
    };
  }, [status, query, page, attempt]);

  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">
          {s.heading}
        </h1>
        <p className="text-base text-muted-foreground">{s.subheading}</p>
      </div>

      <div
        role="tablist"
        aria-label={s.status}
        className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1"
      >
        {TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={status === tab}
            onClick={() => {
              setStatus(tab);
              setPage(1);
            }}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-[8px] border px-3 text-sm font-medium whitespace-nowrap",
              status === tab
                ? "border-primary bg-primary-soft text-primary"
                : "border-border bg-surface text-ink hover:border-ink",
            )}
          >
            {s.tabs[tab]}
            <span className="rounded-full bg-canvas px-2 text-xs tabular-nums">
              {result?.counts[tab] ?? "–"}
            </span>
          </button>
        ))}
      </div>

      <label className="relative block">
        <span className="sr-only">{s.searchLabel}</span>
        <Search
          className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={s.searchPlaceholder}
          maxLength={100}
          className="h-13 w-full rounded-[8px] border border-border-strong bg-surface ps-12 pe-4 text-base text-ink placeholder:text-muted-foreground hover:border-ink focus-visible:border-primary"
        />
      </label>

      {failed ? (
        <Failed
          message={s.loadFailed}
          retry={s.retry}
          onRetry={() => {
            setFailed(false);
            setResult(null);
            setAttempt((n) => n + 1);
          }}
        />
      ) : !result ? (
        <Loading label={labels.apply.loading} />
      ) : result.items.length === 0 ? (
        <p className="rounded-lg border border-border bg-surface p-6 text-center text-base text-muted-foreground">
          {query ? fill(s.emptySearch, { search: query }) : s.empty}
        </p>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-border bg-surface">
          {result.items.map((business) => (
            <BusinessRow
              key={business.id}
              lang={lang}
              business={business}
              labels={labels}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}

      {result ? (
        <Pagination
          page={result.page}
          pageCount={result.pageCount}
          onPageChange={setPage}
          labels={labels.pagination}
        />
      ) : null}
    </>
  );
}

function BusinessRow({
  lang,
  business,
  labels,
  onOpen,
}: {
  lang: Locale;
  business: AdminBusiness;
  labels: Labels;
  onOpen: (id: string) => void;
}) {
  const s = labels.admin;
  const app = business.application;
  return (
    <li className="border-t border-border first:border-t-0">
      <button
        type="button"
        onClick={() => onOpen(business.id)}
        className="grid w-full gap-1 px-4 py-3 text-start hover:bg-primary-soft focus-visible:-outline-offset-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_auto_minmax(0,1fr)_auto] sm:items-center sm:gap-4 sm:px-6"
      >
        <span className="min-w-0">
          <span className="block truncate font-medium text-ink">
            {business.name}
          </span>
          <span className="block truncate text-sm text-muted-foreground">
            {app
              ? labels.apply.businessTypes[app.businessType]
              : s.noApplication}
          </span>
        </span>
        <span className="min-w-0 truncate text-sm text-ink">
          {app?.ownerName ?? business.ownerEmail}
        </span>
        <span dir="ltr" className="text-sm text-ink tabular-nums rtl:text-end">
          {app?.phone ?? ""}
        </span>
        <span className="min-w-0 truncate text-sm text-muted-foreground">
          {app?.city ?? ""}
        </span>
        <span className="text-sm text-muted-foreground tabular-nums">
          {formatDate(lang, day(app?.submittedAt ?? business.createdAt))}
        </span>
      </button>
    </li>
  );
}

function BusinessDetail({
  lang,
  id,
  labels,
  onBack,
}: {
  lang: Locale;
  id: string;
  labels: Labels;
  onBack: () => void;
}) {
  const s = labels.admin;
  const [business, setBusiness] = useState<AdminBusinessDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [asking, setAsking] = useState<"decline" | "suspend" | null>(null);

  const load = useCallback(() => {
    data
      .get(id)
      .then((next) => {
        setBusiness(next);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, [id]);
  useEffect(load, [load]);

  async function run(action: () => Promise<AdminBusinessDetail>, ok?: string) {
    setBusy(true);
    setMessage(null);
    try {
      setBusiness(await action());
      if (ok) setMessage({ tone: "ok", text: ok });
    } catch (error) {
      if (error instanceof ApiError && error.code === "status_conflict") {
        setMessage({ tone: "error", text: s.conflict });
        load();
      } else {
        setMessage({ tone: "error", text: s.actionFailed });
      }
    } finally {
      setBusy(false);
    }
  }

  const act = (action: StatusAction, reason?: string) =>
    run(() => data.act(id, action, reason));

  const back = (
    <Button
      type="button"
      variant="ghost"
      onClick={onBack}
      className="h-11 self-start rounded-[8px] px-3"
    >
      <ArrowLeft className="size-5 rtl:-scale-x-100" aria-hidden />
      {s.back}
    </Button>
  );

  if (failed)
    return (
      <>
        {back}
        <Failed
          message={s.loadFailed}
          retry={s.retry}
          onRetry={() => {
            setFailed(false);
            load();
          }}
        />
      </>
    );
  if (!business)
    return (
      <>
        {back}
        <Loading label={labels.apply.loading} />
      </>
    );

  const app = business.application;
  const earlier = business.applications.slice(1);

  return (
    <>
      {back}
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-[-0.02em] break-words text-ink">
          {business.name}
        </h1>
        <p className="text-base text-muted-foreground">
          {s.status}:{" "}
          <span className="font-medium text-ink">
            {s.tabs[business.status]}
          </span>
          {business.status === "suspended" && business.suspendedAt
            ? ` · ${fill(s.suspendedSince, { date: formatDate(lang, day(business.suspendedAt)) })}`
            : ""}
        </p>
        {business.suspendedReason ? (
          <p className="text-base text-ink">
            {fill(labels.apply.suspendedReason, {
              reason: business.suspendedReason,
            })}
          </p>
        ) : null}
      </div>

      {/* The decisions this status allows. */}
      <div className="flex flex-wrap gap-2">
        {business.status === "pending" ? (
          <>
            <Button
              type="button"
              disabled={busy}
              onClick={() => act("approve")}
              className="h-11 rounded-[8px] px-5 font-semibold"
            >
              {s.approve}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setAsking("decline")}
              className="h-11 rounded-[8px] px-5"
            >
              {s.decline}
            </Button>
          </>
        ) : null}
        {business.status === "approved" ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => setAsking("suspend")}
            className="h-11 rounded-[8px] border-danger-solid px-5 text-danger-solid"
          >
            {s.suspend}
          </Button>
        ) : null}
        {business.status === "suspended" ? (
          <Button
            type="button"
            disabled={busy}
            onClick={() => act("unsuspend")}
            className="h-11 rounded-[8px] px-5 font-semibold"
          >
            {s.unsuspend}
          </Button>
        ) : null}
        {business.status === "declined" ? (
          <p className="text-base text-muted-foreground">{s.waitingForOwner}</p>
        ) : null}
        {business.status === "applying" ? (
          <p className="text-base text-muted-foreground">{s.notApplied}</p>
        ) : null}
      </div>
      {message ? (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={cn(
            "text-sm font-medium",
            message.tone === "error" ? "text-danger-solid" : "text-success",
          )}
        >
          {message.text}
        </p>
      ) : null}

      <section className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 sm:p-6">
        <h2 className="text-lg font-semibold text-ink">{s.details}</h2>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Item label={s.columns.owner} value={app?.ownerName} />
          <Item label={s.ownerEmail} value={business.ownerEmail} ltr />
          <Item
            label={s.columns.type}
            value={app ? labels.apply.businessTypes[app.businessType] : null}
          />
          <Item label={s.columns.city} value={app?.city} />
          <Item
            label={s.employees}
            value={
              app?.employees ? labels.apply.employeeRanges[app.employees] : null
            }
          />
          <Item label={s.members} value={String(business.memberCount)} />
          <Item
            label={s.signedUp}
            value={
              business.ownerSignedUpAt
                ? formatDate(lang, day(business.ownerSignedUpAt))
                : null
            }
          />
          <Item
            label={s.columns.applied}
            value={app ? formatDate(lang, day(app.submittedAt)) : null}
          />
        </dl>
        {app?.notes ? (
          <div className="flex flex-col gap-1">
            <p className="text-sm text-muted-foreground">{s.notes}</p>
            <p className="text-base whitespace-pre-wrap text-ink">
              {app.notes}
            </p>
          </div>
        ) : null}
        {app ? (
          <div className="flex flex-wrap items-center gap-2">
            <span
              dir="ltr"
              className="me-2 text-base font-medium text-ink tabular-nums"
            >
              {app.phone}
            </span>
            <a
              href={`tel:${app.phone}`}
              className="inline-flex min-h-11 items-center gap-2 rounded-[8px] border border-border px-4 text-sm font-medium text-ink hover:border-ink"
            >
              <Phone className="size-4" aria-hidden />
              {s.call}
            </a>
            <a
              href={whatsAppLink(app.phone)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-[8px] border border-border px-4 text-sm font-medium text-ink hover:border-ink"
            >
              <MessageCircle className="size-4" aria-hidden />
              {s.whatsapp}
            </a>
          </div>
        ) : null}
        <div className="max-w-xs">
          <ChoiceField
            label={s.plan}
            name="plan"
            value={business.plan}
            options={PLANS.map((plan) => ({
              value: plan,
              label: s.plans[plan],
            }))}
            onValueChange={(plan) => {
              if (plan !== business.plan)
                run(() => data.plan(id, plan as Plan), s.planSaved);
            }}
          />
        </div>
      </section>

      {earlier.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-ink">{s.history}</h2>
          <ul className="flex flex-col gap-2">
            {earlier.map((a) => (
              <li
                key={a.id}
                className="rounded-lg border border-border bg-surface p-4 text-sm"
              >
                <p className="font-medium text-ink">
                  {fill(s.appliedOn, {
                    date: formatDate(lang, day(a.submittedAt)),
                  })}
                </p>
                <p className="text-muted-foreground">
                  {a.decision === "declined"
                    ? a.decisionReason
                      ? fill(s.declinedWith, { reason: a.decisionReason })
                      : s.declinedNoReason
                    : a.decision
                      ? s.tabs.approved
                      : ""}
                </p>
                <p dir="auto" className="text-muted-foreground">
                  {a.ownerName} · <span dir="ltr">{a.phone}</span> · {a.city}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <ReasonModal
        open={asking !== null}
        title={asking === "suspend" ? s.confirmSuspend : s.confirmDecline}
        labels={labels}
        busy={busy}
        onCancel={() => setAsking(null)}
        onConfirm={async (reason) => {
          const action = asking;
          setAsking(null);
          if (action) await act(action, reason);
        }}
      />
    </>
  );
}

function Item({
  label,
  value,
  ltr,
}: {
  label: string;
  value: string | null | undefined;
  ltr?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd
        dir={ltr ? "ltr" : undefined}
        className="truncate text-base text-ink rtl:text-end"
      >
        {value || "–"}
      </dd>
    </div>
  );
}

function ReasonModal({
  open,
  title,
  labels,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  labels: Labels;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const s = labels.admin;
  const [reason, setReason] = useState("");
  // Each time it opens, the box starts empty.
  const cancel = () => {
    setReason("");
    onCancel();
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => !next && cancel()}
      title={title}
      closeLabel={labels.close}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const text = reason.trim();
          setReason("");
          onConfirm(text);
        }}
      >
        <TextAreaField
          label={s.reasonLabel}
          optionalLabel={s.reasonOptional}
          name="reason"
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={cancel}
            className="h-11 rounded-[8px] px-5"
          >
            {s.cancel}
          </Button>
          <Button
            type="submit"
            disabled={busy}
            className="h-11 rounded-[8px] bg-danger-solid px-5 font-semibold text-white hover:bg-danger-solid/90"
          >
            {title}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
