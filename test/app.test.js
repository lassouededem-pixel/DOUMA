const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const request = require("supertest");
const Stripe = require("stripe");
const { createApp, checkPayment } = require("../server");
const { invoice, checkInvoice } = require("../config");

// Card-mode tests use a 20,000 USD deposit = 2,000,000 cents. The default config is bank_transfer.
// checkInvoice adds amountMinor, as the server does at startup.
const cardInvoice = checkInvoice({ ...invoice, paymentMethod: "card", cardAmount: 20000 });
const bankInvoice = checkInvoice({
  ...invoice,
  paymentMethod: "bank_transfer",
  bankAccounts: [
    { title: "Transfer to (beneficiary)", bank: "WIFAK BANK", iban: "TN5947051000000025910758", swift: "WKIBTNTT", accountName: "SELIM BEN OTHMEN ALOUI" },
  ],
});
const DEPOSIT_CENTS = 2000000;
const WEBHOOK_SECRET = "whsec_test";

const tmpLog = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pay-")), "payments.log");
const ordersFor = (logFile) => path.join(path.dirname(logFile), "orders.log");
const readJsonl = (file) =>
  fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : [];

const bankEnv = (logFile) => ({ BASE_URL: "http://localhost:3000", PAYMENTS_LOG: logFile, ORDERS_LOG: ordersFor(logFile) });
const mockEnv = (logFile) => ({
  PAYMENT_MODE: "mock",
  BASE_URL: "http://localhost:3000",
  PAYMENTS_LOG: logFile,
  ORDERS_LOG: ordersFor(logFile),
});
const stripeEnv = (logFile) => ({
  PAYMENT_MODE: "stripe",
  STRIPE_SECRET_KEY: "sk_test_x",
  STRIPE_PUBLISHABLE_KEY: "pk_test_abc",
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  BASE_URL: "https://pay.example.com",
  PAYMENTS_LOG: logFile,
  ORDERS_LOG: ordersFor(logFile),
});

const goodIntent = () => ({
  id: "pi_123",
  status: "succeeded",
  amount: DEPOSIT_CENTS,
  currency: "usd",
  metadata: { orderId: `${invoice.invoiceNumber}-1700000000000` },
});
const event = (type, object) => ({ type, data: { object } });
const postJson = (app, body) =>
  request(app).post("/stripe-webhook").set("Content-Type", "application/json").send(JSON.stringify(body));

// --- checkPayment (the server-side verification) ---

test("checkPayment accepts a matching succeeded intent and rejects every mismatch", () => {
  assert.strictEqual(checkPayment(goodIntent(), cardInvoice), "paid");
  assert.strictEqual(checkPayment({ ...goodIntent(), amount: 100 }, cardInvoice), "rejected");
  assert.strictEqual(checkPayment({ ...goodIntent(), amount: 800000000 }, cardInvoice), "rejected"); // the full total
  assert.strictEqual(checkPayment({ ...goodIntent(), currency: "eur" }, cardInvoice), "rejected");
  assert.strictEqual(checkPayment({ ...goodIntent(), metadata: { orderId: "OTHER-1" } }, cardInvoice), "rejected");
  assert.strictEqual(checkPayment({ ...goodIntent(), status: "processing" }, cardInvoice), "not_paid");
});

// --- bank_transfer mode (default) ---

test("bank_transfer: shows bank details, no card, needs no keys", async () => {
  const app = createApp(bankEnv(tmpLog()), bankInvoice);
  const res = await request(app).get("/").expect(200);
  assert.match(res.text, /data-copy="TN5947051000000025910758"[^>]*>Copy IBAN</);
  assert.doesNotMatch(res.text, /action="\/pay"|pay-button|payment-element/);
  await request(app).post("/pay").expect(404);
  await request(app).post("/stripe-webhook").expect(404);
});

test("GET /health returns 200", async () => {
  await request(createApp(bankEnv(tmpLog()), bankInvoice)).get("/health").expect(200);
});

// --- card page rendering ---

test("card page (mock): payer form + simulate buttons, NO card-number fields, no Stripe.js", async () => {
  const res = await request(createApp(mockEnv(tmpLog()), cardInvoice)).get("/").expect(200);
  assert.match(res.text, /name="email"/);
  assert.match(res.text, /name="country"/);
  assert.match(res.text, /name="address"/);
  assert.match(res.text, /action="\/mock-confirm"/);
  assert.match(res.text, /Simulate successful payment/);
  assert.doesNotMatch(res.text, /js\.stripe\.com|data-pk/);
  assert.doesNotMatch(res.text, /name="(cardNumber|cvc|cvv|securityCode|expir)/i);
  assert.doesNotMatch(res.text, /card number|security code|expiration date/i);
});

test("card page (stripe): mounts the Stripe element, no raw card fields", async () => {
  const res = await request(createApp(stripeEnv(tmpLog()), cardInvoice)).get("/").expect(200);
  assert.match(res.text, /<div id="payment-element">/);
  assert.match(res.text, /src="https:\/\/js\.stripe\.com\/v3\/"/);
  assert.match(res.text, /data-pk="pk_test_abc"/);
  assert.match(res.text, /name="email"/);
  assert.doesNotMatch(res.text, /name="(cardNumber|cvc|cvv|securityCode|expir)/i);
  const button = res.text.match(/id="pay-btn"[^>]*>([^<]*)</)[1];
  assert.match(button, /^Pay USD\s20,000\.00$/);
});

// --- startup checks ---

test("startup: BASE_URL, payment mode and Stripe keys are required where relevant", () => {
  assert.throws(() => createApp({}, cardInvoice), /BASE_URL/);
  assert.throws(() => createApp({ PAYMENT_MODE: "x", BASE_URL: "http://a" }, cardInvoice), /PAYMENT_MODE/);
  assert.throws(() => createApp({ NODE_ENV: "production", PAYMENT_MODE: "mock", BASE_URL: "https://a" }, cardInvoice), /not allowed in production/);
  assert.throws(() => createApp({ NODE_ENV: "production", PAYMENT_MODE: "stripe", BASE_URL: "http://a" }, cardInvoice), /https/);
  assert.throws(() => createApp({ PAYMENT_MODE: "stripe", BASE_URL: "https://a", STRIPE_WEBHOOK_SECRET: "w", STRIPE_PUBLISHABLE_KEY: "pk" }, cardInvoice), /STRIPE_SECRET_KEY/);
  assert.throws(() => createApp({ PAYMENT_MODE: "stripe", BASE_URL: "https://a", STRIPE_SECRET_KEY: "sk", STRIPE_PUBLISHABLE_KEY: "pk" }, cardInvoice), /STRIPE_WEBHOOK_SECRET/);
  assert.throws(() => createApp({ PAYMENT_MODE: "stripe", BASE_URL: "https://a", STRIPE_SECRET_KEY: "sk", STRIPE_WEBHOOK_SECRET: "w" }, cardInvoice), /STRIPE_PUBLISHABLE_KEY/);
});

test("startup: card mode refuses a cardAmount above the total or above the cap", () => {
  // above the invoice total
  assert.throws(() => createApp(mockEnv(tmpLog()), { ...invoice, paymentMethod: "card", cardAmount: invoice.total + 1 }), /must not exceed/);
  // above Stripe's per-transaction cap (total large enough to pass the total check first)
  assert.throws(() => createApp(mockEnv(tmpLog()), { ...invoice, subtotal: 2000000, insurance: 0, total: 2000000, paymentMethod: "card", cardAmount: 1000000 }), /at most/);
});

// --- mock card flow end to end ---

test("mock flow: success records the deposit (never a client amount) and the billing address", async () => {
  const logFile = tmpLog();
  const app = createApp(mockEnv(logFile), cardInvoice);
  await request(app)
    .post("/mock-confirm")
    .type("form")
    .send({ result: "success", amount: "999999999", email: "b@example.com", firstName: "Omid", lastName: "Khan", country: "Bahrain", address: "12 Market St", city: "Manama" })
    .expect(303)
    .expect("location", "/merci");

  const [pay] = readJsonl(logFile);
  assert.strictEqual(pay.result, "paid");
  assert.strictEqual(pay.amount, DEPOSIT_CENTS); // config amount, not the posted 999999999
  const [order] = readJsonl(ordersFor(logFile));
  assert.strictEqual(order.email, "b@example.com");
  assert.strictEqual(order.city, "Manama");
  assert.match(order.orderId, /^FC26963-\d+$/);
});

test("mock flow: failure is recorded as not paid", async () => {
  const logFile = tmpLog();
  const app = createApp(mockEnv(logFile), cardInvoice);
  await request(app).post("/mock-confirm").type("form").send({ result: "failure" }).expect(303).expect("location", "/echec");
  assert.strictEqual(readJsonl(logFile)[0].result, "not_paid");
});

// --- webhook endpoint (mock mode: no signature, so events can be crafted) ---

test("webhook: a matching succeeded event is recorded as paid", async () => {
  const logFile = tmpLog();
  const app = createApp(mockEnv(logFile), cardInvoice);
  await postJson(app, event("payment_intent.succeeded", goodIntent())).expect(200);
  assert.strictEqual(readJsonl(logFile)[0].result, "paid");
});

for (const [name, change] of [
  ["amount", { amount: 100 }],
  ["the full total", { amount: 800000000 }],
  ["currency", { currency: "eur" }],
  ["orderId", { metadata: { orderId: "OTHER-1" } }],
]) {
  test(`webhook: a succeeded event with the wrong ${name} is rejected`, async () => {
    const logFile = tmpLog();
    const app = createApp(mockEnv(logFile), cardInvoice);
    await postJson(app, event("payment_intent.succeeded", { ...goodIntent(), ...change })).expect(200);
    assert.strictEqual(readJsonl(logFile)[0].result, "rejected");
  });
}

test("webhook: a failed event is not paid, and unknown events are ignored", async () => {
  const logFile = tmpLog();
  const app = createApp(mockEnv(logFile), cardInvoice);
  await postJson(app, event("payment_intent.payment_failed", { ...goodIntent(), status: "canceled" })).expect(200);
  await postJson(app, event("charge.updated", goodIntent())).expect(200);
  const lines = readJsonl(logFile);
  assert.strictEqual(lines.length, 1);
  assert.strictEqual(lines[0].result, "not_paid");
});

test("webhook: the same event is idempotent", async () => {
  const logFile = tmpLog();
  const app = createApp(mockEnv(logFile), cardInvoice);
  await postJson(app, event("payment_intent.succeeded", goodIntent())).expect(200);
  await postJson(app, event("payment_intent.succeeded", goodIntent())).expect(200);
  const restarted = createApp(mockEnv(logFile), cardInvoice);
  await postJson(restarted, event("payment_intent.succeeded", goodIntent())).expect(200);
  assert.strictEqual(readJsonl(logFile).length, 1);
});

// --- webhook signature (stripe mode) ---

test("stripe webhook: rejects a bad signature, accepts a correctly signed event", async () => {
  const logFile = tmpLog();
  const app = createApp(stripeEnv(logFile), cardInvoice);

  await request(app).post("/stripe-webhook").set("Content-Type", "application/json").set("Stripe-Signature", "t=1,v1=bad").send(JSON.stringify(event("payment_intent.succeeded", goodIntent()))).expect(400);
  assert.strictEqual(readJsonl(logFile).length, 0);

  const payload = JSON.stringify(event("payment_intent.succeeded", goodIntent()));
  const header = Stripe("sk_test_x").webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  await request(app).post("/stripe-webhook").set("Content-Type", "application/json").set("Stripe-Signature", header).send(payload).expect(200);
  assert.strictEqual(readJsonl(logFile)[0].result, "paid");
});

// --- /order ---

test("stripe /order stores billing for a well-formed orderId and rejects a bad one", async () => {
  const logFile = tmpLog();
  const app = createApp(stripeEnv(logFile), cardInvoice);
  await request(app).post("/order").type("form").send({ orderId: "FC26963-1700000000000", email: "b@example.com", city: "Manama" }).expect(204);
  await request(app).post("/order").type("form").send({ orderId: "../../etc", city: "x" }).expect(400);
  const orders = readJsonl(ordersFor(logFile));
  assert.strictEqual(orders.length, 1);
  assert.strictEqual(orders[0].city, "Manama");
});

// --- general ---

test("production redirects HTTP to HTTPS, except /health", async () => {
  const app = createApp({ ...stripeEnv(tmpLog()), NODE_ENV: "production" }, cardInvoice);
  await request(app).get("/").expect(301).expect("location", "https://pay.example.com/");
  await request(app).get("/health").expect(200);
});

test("unknown routes return 404", async () => {
  await request(createApp(mockEnv(tmpLog()), cardInvoice)).get("/nope").expect(404);
});
