// Payment provider: real Stripe, and a keyless mock with the same interface so the
// app runs and the tests pass without any keys. Card data is entered in Stripe's
// iframe (Payment Element) and never reaches this server.
const crypto = require("node:crypto");
const TIMEOUT_MS = 10000;

function realStripe({ secretKey, webhookSecret }) {
  if (!secretKey) throw new Error("STRIPE_SECRET_KEY is required");
  if (!webhookSecret) throw new Error("STRIPE_WEBHOOK_SECRET is required");
  const stripe = require("stripe")(secretKey, { timeout: TIMEOUT_MS, maxNetworkRetries: 1 });
  return {
    mode: "stripe",
    // Amount, currency and description come from the server, never from the client.
    async createIntent({ amount, currency, orderId, description }) {
      const intent = await stripe.paymentIntents.create({
        amount,
        currency,
        description,
        metadata: { orderId },
        // Dynamic payment methods, managed in the Stripe Dashboard. allow_redirects:"never"
        // keeps only methods that complete on the page (card, wallets) — no redirect flow.
        automatic_payment_methods: { enabled: true, allow_redirects: "never" },
      });
      return { intentId: intent.id, clientSecret: intent.client_secret };
    },
    // Verifies Stripe's signature and returns the event. Throws if the signature is wrong.
    constructEvent(rawBody, signature) {
      return stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
    },
  };
}

// In-memory mock. The page shows a simulated panel (no real card fields) instead of the
// Stripe Element, so everything can be exercised without keys.
function mockStripe() {
  const intents = new Map();
  return {
    mode: "mock",
    async createIntent({ amount, currency, orderId, description }) {
      const intentId = "pi_mock" + crypto.randomBytes(10).toString("hex");
      intents.set(intentId, {
        id: intentId,
        status: "requires_payment_method",
        amount,
        currency,
        description,
        metadata: { orderId },
      });
      return { intentId, clientSecret: intentId + "_secret_mock" };
    },
    get(intentId) {
      return intents.get(intentId);
    },
    setStatus(intentId, status) {
      intents.get(intentId).status = status;
    },
  };
}

module.exports = { realStripe, mockStripe };
