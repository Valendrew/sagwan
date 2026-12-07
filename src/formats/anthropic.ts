// Claude Haiku as the format learner's model (Q168). The only file that talks to an LLM
// (R-MEM-06): another provider, or a model on this machine, is another file like this one.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { FormatError, type FormatModel } from "./learn.js";
import { formatSchema } from "./schema.js";

const MODEL = "claude-haiku-5-5";
const MAX_TOKENS = 16_000;
const TIMEOUT_MS = 120_000;

export function anthropicModel(apiKey: string, fetch?: typeof globalThis.fetch): FormatModel {
  const client = new Anthropic({
    apiKey,
    // Set, so that the SDK's own ANTHROPIC_* variables never redirect the user's files.
    authToken: null,
    baseURL: "https://api.anthropic.com",
    timeout: TIMEOUT_MS,
    ...(fetch ? { fetch } : {}),
  });
  return async ({ system, prompt }) => {
    let reply: Anthropic.Message;
    try {
      reply = await client.messages.create({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        thinking: { type: "adaptive" },
        output_config: { effort: "high", format: zodOutputFormat(formatSchema) },
        system,
        messages: [{ role: "user", content: prompt }],
      });
    } catch (err) {
      throw new FormatError("MODEL_FAILED", reason(err));
    }
    if (reply.stop_reason !== "end_turn")
      throw new FormatError(
        "MODEL_FAILED",
        `Claude stopped before finishing (${reply.stop_reason ?? "no reason given"})`,
      );
    const text = reply.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new FormatError("MODEL_FAILED", "Claude's answer was not valid JSON");
    }
  };
}

function reason(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError)
    return "Anthropic refused SAGWAN_LLM_API_KEY; check it in .env";
  if (err instanceof Anthropic.RateLimitError)
    return "Anthropic's rate limit was reached; try again in a minute";
  if (err instanceof Anthropic.APIConnectionError) return "Anthropic could not be reached";
  if (err instanceof Anthropic.APIError) return `Anthropic answered: ${err.message}`;
  throw err;
}
