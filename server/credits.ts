// Usage credits: every company has a ledger of account transactions (credits and debits, USD).
// AI features check the company's credit limit first and charge what they use afterwards.
// AI by tokens: the super-admin's Pricing Config (cost per 1,000 input and output tokens, basic
// and advanced tier).
import { storage } from "./storage";

export async function deductCredits(companyId: string, amount: number, description: string, referenceId?: string) {
  try {
    await storage.createAccountTransaction({
      companyId,
      type: "debit",
      description,
      amount: amount.toFixed(2),
      currency: "USD",
      referenceId: referenceId || null,
      status: "completed",
    });
  } catch (e) {
    console.error("Failed to deduct credits:", e);
  }
}

export async function checkCreditLimit(companyId: string): Promise<{ balance: number; limit: number; isOverLimit: boolean }> {
  const [transactions, company] = await Promise.all([
    storage.getAccountTransactions(companyId),
    storage.getCompany(companyId),
  ]);
  const totalCredited = transactions.filter((t: any) => t.type === "credit").reduce((sum: number, t: any) => sum + parseFloat(t.amount || "0"), 0);
  const totalDebited = transactions.filter((t: any) => t.type === "debit").reduce((sum: number, t: any) => sum + Math.abs(parseFloat(t.amount || "0")), 0);
  const balance = totalCredited - totalDebited;
  const limit = parseFloat(company?.creditLimit || "-100");
  return { balance, limit, isOverLimit: balance < limit };
}

/** What AI tokens cost under the Pricing Config (USD), at least one cent when anything was used. */
export async function aiTokenCost(inputTokens: number, outputTokens: number, tier: "basic" | "advanced"): Promise<number> {
  const cfg: any = await storage.getPricingConfig().catch(() => undefined);
  const inRate = Number(tier === "advanced" ? cfg?.costPer1kInputAdvanced ?? 0.01 : cfg?.costPer1kInputBasic ?? 0.001);
  const outRate = Number(tier === "advanced" ? cfg?.costPer1kOutputAdvanced ?? 0.03 : cfg?.costPer1kOutputBasic ?? 0.002);
  const cost = (inputTokens / 1000) * inRate + (outputTokens / 1000) * outRate;
  return inputTokens + outputTokens > 0 ? Math.max(0.01, Math.round(cost * 100) / 100) : 0;
}
