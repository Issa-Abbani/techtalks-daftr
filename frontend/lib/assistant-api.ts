import { api } from "@/lib/api";
import { onSessionChange } from "@/lib/session";

/*
 * The AI assistant (backend: /api/assistant). The backend runs the model and its tools; the app
 * sends the question with the conversation so far (text only) and shows the answer. Anything it
 * would save comes back as a proposal, saved only when the person presses Confirm.
 *   getAssistantStatus  GET  /api/assistant/status
 *   askAssistant        POST /api/assistant/messages
 *   confirmProposal     POST /api/assistant/proposals/:id/confirm
 *   cancelProposal      POST /api/assistant/proposals/:id/cancel
 */

export type AssistantState = "available" | "not_configured" | "no_permission" | "plan" | "disabled_for_business";

export type ChatMessage = { role: "user" | "assistant"; content: string };

export type SaleSummary = {
  lines: { productId: string; name: string; unit: string; quantity: number; unitPrice: number; lineTotal: number }[];
  total: number;
  currency: "USD" | "LBP";
};
export type ProductSummary = { name: string; price: number; currency: "USD" | "LBP"; unit: string; barcode: string | null; category: string | null; newCategory: boolean };
export type CategorySummary = { name: string };

export type Proposal =
  | { id: string; kind: "record_sale"; summary: SaleSummary; expiresAt: string }
  | { id: string; kind: "create_product"; summary: ProductSummary; expiresAt: string }
  | { id: string; kind: "create_category"; summary: CategorySummary; expiresAt: string };

export type AssistantReply = { reply: string; proposals: Proposal[]; stopped: "refused" | "limit" | null };

type AssistantStatus = { state: AssistantState };

// The last answer about the assistant, so the dashboard doesn't ask again on every visit.
let cachedStatus: Promise<AssistantStatus> | null = null;

// A new log in may be someone else.
if (typeof window !== "undefined") {
  onSessionChange(() => {
    cachedStatus = null;
  });
}

/** Asks the backend, and keeps the answer for rememberedAssistantStatus. */
export function getAssistantStatus(): Promise<AssistantStatus> {
  const asked = api<AssistantStatus>("/api/assistant/status").catch((error) => {
    if (cachedStatus === asked) cachedStatus = null; // a failure isn't kept
    throw error;
  });
  cachedStatus = asked;
  return asked;
}

/** The last answer, or a new one when there's none yet: for the dashboard's link. The assistant's own page asks afresh. */
export function rememberedAssistantStatus() {
  return cachedStatus ?? getAssistantStatus();
}

export function askAssistant(question: string, history: ChatMessage[]) {
  return api<AssistantReply>("/api/assistant/messages", { method: "POST", body: { question, history } });
}

export function confirmProposal(id: string) {
  return api<{ id: string; status: "confirmed"; result: Record<string, unknown> }>(`/api/assistant/proposals/${encodeURIComponent(id)}/confirm`, { method: "POST" });
}

export function cancelProposal(id: string) {
  return api<{ id: string; status: "cancelled" }>(`/api/assistant/proposals/${encodeURIComponent(id)}/cancel`, { method: "POST" });
}

// ---------------------------------------------------------------------------
// Sample builds (NEXT_PUBLIC_DATA_SOURCE=sample): scripted answers, no model.
// A question starting with "Sell" (or بع / Vends) proposes a sale; anything else gets the sample notice.
// ---------------------------------------------------------------------------

export function sampleAssistantStatus() {
  return Promise.resolve({ state: "available" as AssistantState });
}

export function sampleAsk(question: string, sampleReply: string): Promise<AssistantReply> {
  const wantsSale = /^\s*(sell|vends?)\b|^\s*(بِع|بع)\s/i.test(question);
  if (!wantsSale) return Promise.resolve({ reply: sampleReply, proposals: [], stopped: null });
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  return Promise.resolve({
    reply: sampleReply,
    stopped: null,
    proposals: [
      {
        id: `sample-proposal-${Date.now()}`,
        kind: "record_sale",
        expiresAt,
        summary: {
          lines: [{ productId: "sample-water", name: "Water 500 ml", unit: "pcs", quantity: 2, unitPrice: 0.5, lineTotal: 1 }],
          total: 1,
          currency: "USD",
        },
      },
    ],
  });
}

export function sampleConfirm(id: string) {
  return Promise.resolve({ id, status: "confirmed" as const, result: {} });
}

export function sampleCancel(id: string) {
  return Promise.resolve({ id, status: "cancelled" as const });
}
