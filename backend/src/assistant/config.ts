/*
 * The assistant's switches and limits, in one place. Every number here is a guardrail:
 * see docs/superpowers/specs/2026-12-14-ai-assistant-design.md.
 */

/** Off unless there's an API key, and ASSISTANT_ENABLED=false turns it off everywhere (the global kill switch). */
export function assistantConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY) && process.env.ASSISTANT_ENABLED !== "false";
}

/** The Claude model. ASSISTANT_MODEL=claude-haiku-5-5 is the cheaper choice. */
export function assistantModelName() {
  return process.env.ASSISTANT_MODEL || "claude-opus-5-5";
}

/** Plans that include the assistant (today's plan, so an expired plan loses it). */
export const ASSISTANT_PLANS = ["business", "plus"] as const;

export const LIMITS = {
  /** One question, in characters. */
  questionChars: 2_000,
  /** Earlier messages sent along for context, and their total size. */
  historyMessages: 20,
  historyChars: 20_000,
  /** Rounds of tool calls per question, and tool calls in one round. */
  toolRounds: 6,
  toolCallsPerRound: 5,
  /** The model's longest answer, in tokens. */
  maxOutputTokens: 2_048,
  /** Longest answer shown, in characters (anything longer is cut). */
  answerChars: 4_000,
  /** Questions per person per hour, and per business per day. */
  questionsPerUserHour: 30,
  questionsPerBusinessDay: 300,
  /** Tokens (in and out) per business and per person each calendar month (UTC). */
  tokensPerBusinessMonth: 3_000_000,
  tokensPerUserMonth: 1_000_000,
  /** What a proposal may contain. */
  saleLines: 20,
  quantityPerLine: 1_000,
  productPrice: 1_000_000_000,
  /** Minutes a proposal can be confirmed in. Must match the database default (15 minutes). */
  proposalMinutes: 15,
  /** Rows a read tool returns at most. */
  toolRows: 25,
} as const;
