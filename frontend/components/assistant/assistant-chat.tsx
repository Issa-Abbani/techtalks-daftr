"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleAlert, LoaderCircle, Send, Sparkles } from "lucide-react";

import { formatMoney } from "@/components/billing/plan-and-payments";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  askAssistant,
  cancelProposal,
  confirmProposal,
  getAssistantStatus,
  sampleAsk,
  sampleAssistantStatus,
  sampleCancel,
  sampleConfirm,
  type AssistantState,
  type ChatMessage,
  type Proposal,
} from "@/lib/assistant-api";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { fill } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { cn } from "@/lib/utils";

type Strings = Dictionary["assistant"];

const MAX_QUESTION = 2000;

type Entry =
  | { id: number; role: "user"; text: string }
  | { id: number; role: "assistant"; text: string; tone?: "error" | "muted"; proposals: Proposal[] };

type Decision = "confirmed" | "cancelled" | "expired" | { failed: string };

/**
 * The assistant: a conversation that lives on this page (it isn't saved; reloading starts over).
 * Answers come from the backend; a proposal shows as a card with Confirm and Cancel, and nothing
 * is saved until Confirm. The model only ever sees the text of the conversation.
 */
export function AssistantChat({ lang, strings }: { lang: Locale; strings: Strings }) {
  const [state, setState] = useState<AssistantState | "loading" | "failed">("loading");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const nextId = useRef(1);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    (USE_SAMPLE_DATA ? sampleAssistantStatus() : getAssistantStatus())
      .then((status) => setState(status.state))
      .catch(() => setState("failed"));
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [entries, busy]);

  if (state === "loading") {
    return (
      <p role="status" className="flex items-center gap-2 text-base text-muted-foreground">
        <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden />
        {strings.loading}
      </p>
    );
  }
  if (state === "failed") {
    return (
      <p role="alert" className="flex items-start gap-2 text-base font-medium text-danger-solid">
        <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
        {strings.failed}
      </p>
    );
  }
  if (state !== "available") {
    return <p className="rounded-lg border border-border bg-surface p-4 text-base text-ink">{strings.unavailable[state]}</p>;
  }

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    // The conversation so far, as plain text (proposals aren't sent back).
    const history: ChatMessage[] = entries
      .filter((e) => !(e.role === "assistant" && e.tone))
      .map((e) => ({ role: e.role, content: e.text }))
      .filter((m) => m.content);
    const userEntry: Entry = { id: nextId.current++, role: "user", text: trimmed };
    setEntries((current) => [...current, userEntry]);
    setQuestion("");
    setBusy(true);
    try {
      const answer = USE_SAMPLE_DATA ? await sampleAsk(trimmed, strings.sample) : await askAssistant(trimmed, history);
      const text = answer.stopped === "refused" ? strings.refused : answer.stopped === "limit" ? strings.limit : answer.reply;
      setEntries((current) => [
        ...current,
        { id: nextId.current++, role: "assistant", text, tone: answer.stopped ? "muted" : undefined, proposals: answer.proposals },
      ]);
    } catch (error) {
      const message = error instanceof ApiError && error.status === 429 ? strings.rateLimited : error instanceof ApiError && error.status < 500 && error.status !== 0 ? error.message : strings.failed;
      setEntries((current) => [...current, { id: nextId.current++, role: "assistant", text: message, tone: "error", proposals: [] }]);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  async function decide(proposal: Proposal, action: "confirm" | "cancel") {
    setDecisions((d) => ({ ...d, [proposal.id]: action === "confirm" ? "confirmed" : "cancelled" }));
    try {
      if (action === "confirm") await (USE_SAMPLE_DATA ? sampleConfirm(proposal.id) : confirmProposal(proposal.id));
      else await (USE_SAMPLE_DATA ? sampleCancel(proposal.id) : cancelProposal(proposal.id));
    } catch (error) {
      const decision: Decision = error instanceof ApiError && error.code === "proposal_expired" ? "expired" : { failed: error instanceof ApiError ? error.message : strings.failed };
      setDecisions((d) => ({ ...d, [proposal.id]: decision }));
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void send(question);
  }

  return (
    <div className="flex flex-col gap-4">
      {entries.length === 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">{strings.examplesLabel}</p>
          <div className="flex flex-wrap gap-2">
            {strings.examples.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => send(example)}
                className="inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 text-sm text-ink hover:border-ink"
              >
                {example}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <ol className="flex flex-col gap-3" aria-live="polite" data-testid="conversation">
        {entries.map((entry) => (
          <li key={entry.id} className={cn("flex flex-col gap-2", entry.role === "user" ? "items-end" : "items-start")}>
            <span className="sr-only">{entry.role === "user" ? strings.you : strings.assistant}</span>
            {entry.text ? (
              <p
                dir="auto"
                className={cn(
                  "max-w-[85%] rounded-lg px-4 py-3 text-base whitespace-pre-wrap",
                  entry.role === "user" ? "bg-primary text-primary-foreground" : "border border-border bg-surface text-ink",
                  entry.role === "assistant" && entry.tone === "error" && "border-danger-solid text-danger-solid",
                  entry.role === "assistant" && entry.tone === "muted" && "text-muted-foreground"
                )}
              >
                {entry.text}
              </p>
            ) : null}
            {entry.role === "assistant"
              ? entry.proposals.map((proposal) => (
                  <ProposalCard key={proposal.id} lang={lang} strings={strings} proposal={proposal} decision={decisions[proposal.id]} onDecide={decide} />
                ))
              : null}
          </li>
        ))}
        {busy ? (
          <li className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
            {strings.sending}
          </li>
        ) : null}
      </ol>
      <div ref={endRef} />

      <form onSubmit={onSubmit} className="flex items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="sr-only">{strings.inputLabel}</span>
          <textarea
            ref={inputRef}
            rows={2}
            dir="auto"
            value={question}
            maxLength={MAX_QUESTION}
            placeholder={strings.placeholder}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              // Enter sends; Shift+Enter starts a new line.
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send(question);
              }
            }}
            className="min-h-13 w-full resize-none rounded-[8px] border border-border-strong bg-surface px-4 py-3 text-base text-ink placeholder:text-muted-foreground hover:border-ink focus-visible:border-primary"
          />
        </label>
        <Button type="submit" disabled={busy || !question.trim()} className="h-13 shrink-0 rounded-[8px] px-4 font-semibold" aria-label={strings.send}>
          <Send className="size-5 rtl:-scale-x-100" aria-hidden />
          <span className="max-sm:sr-only">{strings.send}</span>
        </Button>
      </form>
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
        {strings.disclaimer}
      </p>
    </div>
  );
}

function ProposalCard({
  lang,
  strings,
  proposal,
  decision,
  onDecide,
}: {
  lang: Locale;
  strings: Strings;
  proposal: Proposal;
  decision: Decision | undefined;
  onDecide: (proposal: Proposal, action: "confirm" | "cancel") => void;
}) {
  const title =
    proposal.kind === "record_sale" ? strings.proposalSale : proposal.kind === "create_product" ? strings.proposalProduct : strings.proposalCategory;
  return (
    <section aria-label={title} data-testid="proposal" className="w-full max-w-md rounded-lg border-2 border-primary bg-surface p-4">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      <div className="mt-2 text-sm text-ink">
        {proposal.kind === "record_sale" ? (
          <>
            <ul className="flex flex-col gap-1">
              {proposal.summary.lines.map((line) => (
                <li key={line.productId} className="flex justify-between gap-3">
                  <bdi className="min-w-0 truncate">
                    {line.quantity} × {line.name}
                  </bdi>
                  <span className="tabular-nums">{formatMoney(lang, line.lineTotal, proposal.summary.currency)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 flex justify-between gap-3 border-t border-border pt-2 font-semibold">
              <span>{strings.total}</span>
              <span className="tabular-nums">{formatMoney(lang, proposal.summary.total, proposal.summary.currency)}</span>
            </p>
          </>
        ) : proposal.kind === "create_product" ? (
          <>
          <p className="font-semibold">
            <bdi>{proposal.summary.name}</bdi>
          </p>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">{strings.price}</dt>
            <dd className="tabular-nums">{formatMoney(lang, proposal.summary.price, proposal.summary.currency)}</dd>
            <dt className="text-muted-foreground">{strings.unit}</dt>
            <dd>{proposal.summary.unit}</dd>
            {proposal.summary.category ? (
              <>
                <dt className="text-muted-foreground">{strings.category}</dt>
                <dd>
                  <bdi>{proposal.summary.category}</bdi>
                  {proposal.summary.newCategory ? ` (${strings.newCategory})` : ""}
                </dd>
              </>
            ) : null}
            {proposal.summary.barcode ? (
              <>
                <dt className="text-muted-foreground">{strings.barcode}</dt>
                <dd dir="ltr" className="rtl:text-end">
                  {proposal.summary.barcode}
                </dd>
              </>
            ) : null}
          </dl>
          </>
        ) : (
          <p className="font-semibold">
            <bdi>{proposal.summary.name}</bdi>
          </p>
        )}
      </div>
      <div className="mt-3">
        {decision === undefined ? (
          <div className="flex gap-2">
            <Button type="button" onClick={() => onDecide(proposal, "confirm")} className="h-11 rounded-[8px] px-5 font-semibold">
              {strings.confirm}
            </Button>
            <Button type="button" variant="outline" onClick={() => onDecide(proposal, "cancel")} className="h-11 rounded-[8px] px-5">
              {strings.cancel}
            </Button>
          </div>
        ) : (
          <p role="status" className={cn("text-sm font-medium", typeof decision === "object" || decision === "expired" ? "text-danger-solid" : decision === "confirmed" ? "text-success" : "text-muted-foreground")}>
            {decision === "confirmed"
              ? strings.confirmed
              : decision === "cancelled"
                ? strings.cancelled
                : decision === "expired"
                  ? strings.expired
                  : fill(strings.confirmFailed, { reason: decision.failed })}
          </p>
        )}
      </div>
    </section>
  );
}
