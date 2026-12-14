import type { Request, Response } from "express";
import { z } from "zod";
import { assistantModelName, LIMITS } from "../assistant/config.js";
import { availability, requireAvailable, requireWithinLimits, usage } from "../assistant/guard.js";
import { cancelProposal, confirmProposal } from "../assistant/proposals.js";
import { ask } from "../assistant/run.js";
import { idParams, parse } from "../lib/validate.js";

const messageBody = z.object({
  question: z
    .string({ error: "Ask a question." })
    .trim()
    .min(1, { error: "Ask a question." })
    .max(LIMITS.questionChars, { error: `Use ${LIMITS.questionChars} characters or fewer.` }),
  // Earlier messages, text only: the app can't send tool calls or results.
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(LIMITS.answerChars),
      }).strict()
    )
    .max(50)
    .default([]),
});

const proposalParams = idParams("proposalId");

// GET /api/assistant/status: whether this person can use it, and how much has been used.
export async function getStatus(_req: Request, res: Response) {
  const context = res.locals.context;
  const state = await availability(context);
  res.json({
    state,
    model: state === "available" ? assistantModelName() : null,
    usage: state === "available" ? await usage(context) : null,
  });
}

// POST /api/assistant/messages  { question, history? } -> { reply, proposals, stopped }
export async function postMessage(req: Request, res: Response) {
  const context = res.locals.context;
  const { question, history } = parse(messageBody, req.body);
  await requireAvailable(context);
  await requireWithinLimits(context);
  res.json(await ask(res.locals.db, context, history, question));
}

// POST /api/assistant/proposals/:proposalId/confirm
export async function postConfirm(req: Request, res: Response) {
  const { proposalId } = parse(proposalParams, req.params) as { proposalId: string };
  await requireAvailable(res.locals.context);
  res.json(await confirmProposal(res.locals.db, res.locals.context, proposalId));
}

// POST /api/assistant/proposals/:proposalId/cancel
export async function postCancel(req: Request, res: Response) {
  const { proposalId } = parse(proposalParams, req.params) as { proposalId: string };
  res.json(await cancelProposal(res.locals.context, proposalId));
}
