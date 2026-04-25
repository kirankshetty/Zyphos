// Payment gateway not configured.
// Replace this file when integrating a payment provider (e.g. Stripe, PayPal, Razorpay).

export async function getUncachableStripeClient(): Promise<never> {
  throw new Error("No payment gateway configured");
}

export async function getStripePublishableKey(): Promise<never> {
  throw new Error("No payment gateway configured");
}

export async function getStripeSecretKey(): Promise<never> {
  throw new Error("No payment gateway configured");
}

export async function getStripeSync(): Promise<never> {
  throw new Error("No payment gateway configured");
}
