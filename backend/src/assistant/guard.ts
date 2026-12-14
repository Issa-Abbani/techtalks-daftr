import { supabase } from "../config/supabase.js";
import type { RequestContext } from "../lib/context.js";
import { HttpError } from "../lib/http-error.js";
import { ASSISTANT_PLANS, assistantConfigured, LIMITS } from "./config.js";

/*
 * Who may use the assistant right now, how much they've used, and the log of what it did.
 * The log and the counts use the backend's secret-key client: the signed-in app can't read or
 * write them (see the assistant migration).
 */

export type Availability =
  | "available"
  | "not_configured" // no API key, or ASSISTANT_ENABLED=false
  | "no_permission" // the person's role doesn't have assistant.use
  | "plan" // Starter (or a paid plan that ended)
  | "disabled_for_business"; // a platform admin turned it off

/** Whether this person can use the assistant, and if not, why. */
export async function availability(context: RequestContext): Promise<Availability> {
  if (!assistantConfigured()) return "not_configured";
  if (!context.permissions.includes("assistant.use")) return "no_permission";
  if (!(ASSISTANT_PLANS as readonly string[]).includes(context.organization.plan)) return "plan";
  const { data, error } = await supabase.from("organization").select("assistant_enabled").eq("id", context.organization.id).single();
  if (error) throw new HttpError(500, "Couldn't check the assistant.", "assistant_unavailable");
  return data.assistant_enabled ? "available" : "disabled_for_business";
}

const MESSAGES: Record<Exclude<Availability, "available">, [number, string]> = {
  not_configured: [503, "The assistant isn't switched on."],
  no_permission: [403, "Your role doesn't include the assistant. Ask the owner."],
  plan: [402, "The assistant comes with the Business and Plus plans."],
  disabled_for_business: [403, "The assistant is turned off for this business."],
};

export async function requireAvailable(context: RequestContext) {
  const state = await availability(context);
  if (state !== "available") {
    const [status, message] = MESSAGES[state];
    throw new HttpError(status, message, `assistant_${state}`);
  }
}

async function count(column: "org_id" | "user_id", id: string, since: Date) {
  const { count: n, error } = await supabase
    .from("assistant_event")
    .select("id", { count: "exact", head: true })
    .eq(column, id)
    .eq("kind", "question")
    .gte("created_at", since.toISOString());
  if (error) throw new HttpError(500, "Couldn't check the assistant's limits.", "assistant_unavailable");
  return n ?? 0;
}

async function tokens(column: "org_id" | "user_id", id: string, since: Date) {
  const { data, error } = await supabase
    .from("assistant_event")
    .select("input_tokens, output_tokens")
    .eq(column, id)
    .gt("input_tokens", 0)
    .gte("created_at", since.toISOString());
  if (error) throw new HttpError(500, "Couldn't check the assistant's limits.", "assistant_unavailable");
  return (data ?? []).reduce((sum, row) => sum + row.input_tokens + row.output_tokens, 0);
}

export interface Usage {
  questionsThisHour: number;
  questionsToday: number;
  tokensThisMonth: { business: number; you: number };
  limits: { questionsPerHour: number; questionsPerDay: number; tokensPerBusinessMonth: number; tokensPerUserMonth: number };
}

export async function usage(context: RequestContext): Promise<Usage> {
  const now = new Date();
  const hourAgo = new Date(now.getTime() - 3_600_000);
  const dayAgo = new Date(now.getTime() - 86_400_000);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [questionsThisHour, questionsToday, business, you] = await Promise.all([
    count("user_id", context.profile.id, hourAgo),
    count("org_id", context.organization.id, dayAgo),
    tokens("org_id", context.organization.id, monthStart),
    tokens("user_id", context.profile.id, monthStart),
  ]);
  return {
    questionsThisHour,
    questionsToday,
    tokensThisMonth: { business, you },
    limits: {
      questionsPerHour: LIMITS.questionsPerUserHour,
      questionsPerDay: LIMITS.questionsPerBusinessDay,
      tokensPerBusinessMonth: LIMITS.tokensPerBusinessMonth,
      tokensPerUserMonth: LIMITS.tokensPerUserMonth,
    },
  };
}

/** 429 when this person or business has used its share. */
export async function requireWithinLimits(context: RequestContext) {
  const u = await usage(context);
  const over =
    u.questionsThisHour >= LIMITS.questionsPerUserHour
      ? "You've asked a lot in the last hour. Try again later."
      : u.questionsToday >= LIMITS.questionsPerBusinessDay
        ? "This business has asked a lot today. Try again tomorrow."
        : u.tokensThisMonth.business >= LIMITS.tokensPerBusinessMonth || u.tokensThisMonth.you >= LIMITS.tokensPerUserMonth
          ? "The assistant's monthly allowance is used up. It resets on the 1st."
          : null;
  if (over) throw new HttpError(429, over, "assistant_limit");
}

export type EventKind = "question" | "answer" | "tool" | "proposal" | "confirmed" | "cancelled" | "refused" | "error";

/** Adds a line to the assistant's log. Best effort: a failed log line doesn't fail the request. */
export async function logEvent(
  context: RequestContext,
  kind: EventKind,
  detail: Record<string, unknown> = {},
  extra: { tool?: string; inputTokens?: number; outputTokens?: number } = {}
) {
  const text = JSON.stringify(detail);
  const { error } = await supabase.from("assistant_event").insert({
    org_id: context.organization.id,
    user_id: context.profile.id,
    kind,
    tool: extra.tool ?? null,
    // Kept well under the column's size check.
    detail: text.length > 8_000 ? { truncated: text.slice(0, 8_000) } : detail,
    input_tokens: extra.inputTokens ?? 0,
    output_tokens: extra.outputTokens ?? 0,
  });
  if (error) console.error("assistant log failed:", error.message);
}
