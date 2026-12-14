import Anthropic from "@anthropic-ai/sdk";
import { assistantModelName, LIMITS } from "./config.js";

/*
 * The model behind the assistant, behind a small interface so the tests can swap in a scripted
 * fake (no API key, no cost) with setAssistantModel().
 */

export type ContentBlock = Anthropic.Beta.Messages.BetaContentBlock;
export type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
export type ToolDefinition = Anthropic.Beta.Messages.BetaTool;

export interface ModelRequest {
  system: string;
  tools: ToolDefinition[];
  messages: MessageParam[];
}

export interface ModelResponse {
  content: ContentBlock[];
  /** "end_turn", "tool_use", "max_tokens", "refusal", ... */
  stopReason: string | null;
  usage: { inputTokens: number; outputTokens: number };
}

export interface AssistantModel {
  create(request: ModelRequest): Promise<ModelResponse>;
}

/**
 * Claude through the Messages API. Thinking is adaptive (the model decides how much) at medium
 * effort. If a safety check declines a request, the API retries it on a fallback model by itself
 * ("default" fallbacks); a refusal that still comes back is reported to the person, not retried.
 */
class ClaudeModel implements AssistantModel {
  private client = new Anthropic({ maxRetries: 2, timeout: 60_000 });

  async create({ system, tools, messages }: ModelRequest): Promise<ModelResponse> {
    const response = await this.client.beta.messages.create({
      model: assistantModelName(),
      max_tokens: LIMITS.maxOutputTokens,
      system,
      tools,
      messages,
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    return {
      content: response.content,
      stopReason: response.stop_reason,
      usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
    };
  }
}

let model: AssistantModel | null = null;

export function getAssistantModel(): AssistantModel {
  model ??= new ClaudeModel();
  return model;
}

/** For tests: answer with a scripted model instead of calling the API. */
export function setAssistantModel(next: AssistantModel | null) {
  model = next;
}
