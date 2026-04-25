// Payment webhook handler stub.
// Replace this when integrating a payment provider (e.g. Stripe, PayPal, Razorpay).

export class WebhookHandlers {
  static async processWebhook(_payload: Buffer, _signature: string): Promise<void> {
    throw new Error("No payment gateway configured");
  }
}
