import Anthropic from "@anthropic-ai/sdk";

// Single place that decides how to reach Claude.
// - ANTHROPIC_API_KEY set: call Anthropic directly (SDK default base URL).
// - Otherwise: fall back to Replit's AI Integrations proxy vars, so the app
//   keeps working on Replit.
export function createAnthropicClient(timeoutMs?: number): Anthropic {
  const directKey = process.env.ANTHROPIC_API_KEY;
  return new Anthropic({
    apiKey: directKey || process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY,
    baseURL: directKey ? undefined : process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL,
    ...(timeoutMs !== undefined ? { timeout: timeoutMs } : {}),
  });
}

// Model IDs that Anthropic has retired (or is about to), mapped to a current
// replacement. Saved settings (agents, scheduled insights, browser state) may
// still hold the old IDs, so user-selected models go through resolveClaudeModel().
const RETIRED_CLAUDE_MODELS: Record<string, string> = {
  "claude-opus-4-5": "claude-opus-4-7",            // deprecated, retires 2027-01-22
  "claude-opus-4-5-20251101": "claude-opus-4-7",
  "claude-sonnet-4-5": "claude-sonnet-5-5",        // retired 2026-11-30
  "claude-sonnet-4-5-20250929": "claude-sonnet-5-5",
  "claude-3-7-sonnet-20250219": "claude-sonnet-5-5",
  "claude-3-5-sonnet-20241022": "claude-sonnet-5-5",
  "claude-3-5-sonnet-20240620": "claude-sonnet-5-5",
  "claude-3-5-haiku-20241022": "claude-haiku-5-5",
  "claude-3-opus-20240229": "claude-opus-4-7",
};

export function resolveClaudeModel(model: string): string {
  return RETIRED_CLAUDE_MODELS[model] ?? model;
}

// Claude 5.x models think by default, so content[0] may be a thinking block.
// Return the text of the first text block instead of assuming its position.
export function firstTextBlock(message: Anthropic.Message): string {
  for (const block of message.content) {
    if (block.type === "text") return block.text;
  }
  return "";
}
