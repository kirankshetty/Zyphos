import { createAnthropicClient, resolveClaudeModel, firstTextBlock } from "./anthropic-client";

// The App Builder's own AI (planning apps, generating and editing pages and
// agent settings) runs on Claude. Override with APP_BUILDER_MODEL if needed.
// Agents the builder creates still run on OpenAI at execution time (see callAgent).
export const APP_BUILDER_MODEL = resolveClaudeModel(process.env.APP_BUILDER_MODEL || "claude-opus-5-5");

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

// Send a chat-style request (system + user/assistant turns) to Claude and return
// the reply's text. Streams under the hood so long page definitions don't hit
// request timeouts.
export async function appBuilderComplete(opts: { messages: ChatMessage[]; max_tokens: number }): Promise<string> {
  const system = opts.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const messages = opts.messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));

  const client = createAnthropicClient(10 * 60_000);
  const stream = client.messages.stream({
    model: APP_BUILDER_MODEL,
    // Opus 5.5 always thinks, and thinking counts toward max_tokens: leave room for it
    // on top of the answer size each caller asks for.
    max_tokens: opts.max_tokens + 16_000,
    system,
    messages,
  });
  const message = await stream.finalMessage();
  if (message.stop_reason === "refusal") throw new Error("Claude declined to generate this content");
  if (message.stop_reason === "max_tokens") console.warn("[app-builder] Claude reply hit max_tokens; the JSON may be incomplete");
  return firstTextBlock(message);
}

// True for errors that mean the AI account is out of credit or rate-limited.
export function isAiQuotaError(err: any): boolean {
  const msg = String(err?.message || "").toLowerCase();
  return err?.status === 429 || err?.status === 529 || msg.includes("429") || msg.includes("quota")
    || msg.includes("rate limit") || msg.includes("credit balance") || msg.includes("overloaded");
}

// A message for the user that says which problem it is.
export function aiErrorMessage(err: any): string {
  const msg = String(err?.message || "").toLowerCase();
  if (msg.includes("credit balance") || msg.includes("billing")) {
    return "The App Builder's AI (Claude) is unavailable: the Anthropic account is out of credit. Add credit under Plans & Billing in the Anthropic Console, then try again.";
  }
  if (err?.status === 529 || msg.includes("overloaded")) return "Claude is overloaded right now. Wait a minute and send your message again; the work so far is saved.";
  if (err?.status === 429 || msg.includes("rate limit")) {
    return "The Anthropic account hit its rate limit (too many tokens per minute). Wait a minute and send your message again, or raise the limit in the Anthropic Console.";
  }
  return AI_QUOTA_MESSAGE;
}

export const AI_QUOTA_MESSAGE =
  "The App Builder's AI (Claude) is unavailable: the Anthropic account is out of credit or rate-limited. Check Plans & Billing in the Anthropic Console, then try again.";
