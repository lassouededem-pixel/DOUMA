require("dotenv").config({ quiet: true });
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const { invoice: invoiceConfig, checkInvoice } = require("./config");
const { realStripe, mockStripe } = require("./stripe");
const { TEXT, invoicePage, messagePage } = require("./pages");

function createApp(env = process.env, invoiceData = invoiceConfig) {
  const invoice = checkInvoice(invoiceData); // refuses to start on a bad invoice or card amount
  const production = env.NODE_ENV === "production";
  const baseUrl = (env.BASE_URL || "").replace(/\/+$/, "");

  if (!baseUrl) throw new Error("BASE_URL is required");
  if (production && !baseUrl.startsWith("https://")) throw new Error("BASE_URL must use https in production");

  const card = invoice.paymentMethod === "card";
  const ctx = card ? setupCard(env, invoice) : null;

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  if (production) {
    app.use((req, res, next) => {
      if (req.secure || req.path === "/health") return next();
      res.redirect(301, baseUrl + req.originalUrl);
    });
  }

  // The Stripe webhook needs the raw body for signature verification, so it is registered
  // with its own body parser before the form parser below.
  if (card) app.post("/stripe-webhook", express.raw({ type: "*/*" }), (req, res) => ctx.webhook(req, res));

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "default-src": ["'self'"],
          "script-src": ["'self'", "https://js.stripe.com"],
          "frame-src": ["https://js.stripe.com", "https://hooks.stripe.com"],
          "connect-src": ["'self'", "https://api.stripe.com"],
          "img-src": ["'self'", "data:"],
          "style-src": ["'self'", "'unsafe-inline'"],
          "form-action": ["'self'"],
        },
      },
    })
  );
  app.use(express.urlencoded({ extended: false, limit: "8kb" }));
  app.use(express.static(path.join(__dirname, "public"), { index: false, maxAge: "1h" }));

  app.get("/health", (req, res) => res.status(200).send("ok"));
  app.get("/", (req, res) =>
    res.send(invoicePage(invoice, card ? { mock: ctx.mock, publishableKey: ctx.publishableKey } : null))
  );

  if (card) ctx.routes(app, baseUrl);

  app.use((req, res) => res.status(404).send(messagePage(TEXT.notFoundTitle, "", true)));
  app.use((err, req, res, next) => {
    console.error("error:", err.message);
    res.status(err.status && err.status < 500 ? err.status : 500).send(messagePage(TEXT.errorTitle, "", true));
  });

  return app;
}

function setupCard(env, invoice) {
  const mode = env.PAYMENT_MODE || "mock";
  if (mode !== "mock" && mode !== "stripe") throw new Error("PAYMENT_MODE must be mock or stripe");
  if (env.NODE_ENV === "production" && mode === "mock") throw new Error("PAYMENT_MODE=mock is not allowed in production");

  const gateway =
    mode === "stripe"
      ? realStripe({ secretKey: env.STRIPE_SECRET_KEY, webhookSecret: env.STRIPE_WEBHOOK_SECRET })
      : mockStripe();
  const publishableKey = mode === "stripe" ? env.STRIPE_PUBLISHABLE_KEY || "" : "";
  if (mode === "stripe" && !publishableKey) throw new Error("STRIPE_PUBLISHABLE_KEY is required");

  const logFile = env.PAYMENTS_LOG || path.join(__dirname, "payments.log");
  const ordersFile = env.ORDERS_LOG || path.join(__dirname, "orders.log");
  const currency = invoice.currency.toLowerCase();
  const description = `Deposit for invoice ${invoice.invoiceNumber}`;
  const orderIdRe = new RegExp(`^${invoice.invoiceNumber}-\\d{1,20}$`);

  // Results already in payments.log, so a repeated webhook does not add a line.
  const recorded = new Set();
  if (fs.existsSync(logFile)) {
    for (const line of fs.readFileSync(logFile, "utf8").split("\n")) {
      try {
        const e = JSON.parse(line);
        recorded.add(`${e.intentId}:${e.result}`);
      } catch {}
    }
  }

  function record(intent, result) {
    const key = `${intent.id}:${result}`;
    if (recorded.has(key)) return;
    recorded.add(key);
    const entry = {
      time: new Date().toISOString(),
      intentId: intent.id,
      result,
      status: intent.status,
      amount: intent.amount,
      currency: intent.currency,
      orderId: intent.metadata && intent.metadata.orderId,
    };
    fs.appendFileSync(logFile, JSON.stringify(entry) + "\n");
    console.log(`webhook: ${intent.id} ${result}`);
  }

  // Turns a Stripe event into a recorded result. Ignores event types we do not handle.
  function handleEvent(event) {
    if (!event || !event.type || !event.data) return;
    const intent = event.data.object;
    if (event.type === "payment_intent.succeeded") record(intent, checkPayment(intent, invoice, currency));
    else if (event.type === "payment_intent.payment_failed") record(intent, "not_paid");
  }

  const newOrderId = () => `${invoice.invoiceNumber}-${Date.now()}`;
  const intentArgs = (orderId) => ({ amount: invoice.amountMinor, currency, orderId, description });

  function webhook(req, res) {
    let event;
    if (mode === "stripe") {
      try {
        event = gateway.constructEvent(req.body, req.headers["stripe-signature"]);
      } catch {
        console.error("webhook: signature verification failed");
        return res.status(400).send("bad signature");
      }
    } else {
      try {
        event = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "{}");
      } catch {
        return res.status(400).end();
      }
    }
    try {
      handleEvent(event);
    } catch (err) {
      console.error("webhook:", err.message);
    }
    res.json({ received: true });
  }

  function routes(app, baseUrl) {
    const limit = (max) =>
      rateLimit({ windowMs: 60 * 1000, limit: max, standardHeaders: "draft-8", legacyHeaders: false });

    app.get("/merci", (req, res) => res.send(messagePage(TEXT.thanksTitle, TEXT.thanksBody, false)));
    app.get("/echec", (req, res) => res.send(messagePage(TEXT.failTitle, TEXT.failBody, true)));

    if (mode === "stripe") {
      // Creates the PaymentIntent. Amount and currency come from config, never from the body.
      app.post("/pay", limit(10), async (req, res) => {
        const orderId = newOrderId();
        try {
          const { clientSecret } = await gateway.createIntent(intentArgs(orderId));
          res.json({ clientSecret, orderId });
        } catch (err) {
          console.error("pay: create intent failed:", err.message);
          res.status(502).json({ error: "init_failed" });
        }
      });

      // Stores the buyer's billing details for the seller, keyed by orderId. No card data here.
      app.post("/order", limit(20), (req, res) => {
        const orderId = String(req.body.orderId || "");
        if (!orderIdRe.test(orderId)) return res.status(400).end();
        recordOrder(ordersFile, orderId, readBuyer(req.body));
        res.status(204).end();
      });
    }

    if (mode === "mock") {
      // Simulated card payment: create an intent, mark it, record it via the same event path.
      app.post("/mock-confirm", limit(10), async (req, res) => {
        const ok = req.body.result === "success";
        const orderId = newOrderId();
        const { intentId } = await gateway.createIntent(intentArgs(orderId));
        gateway.setStatus(intentId, ok ? "succeeded" : "canceled");
        recordOrder(ordersFile, orderId, readBuyer(req.body));
        handleEvent({
          type: ok ? "payment_intent.succeeded" : "payment_intent.payment_failed",
          data: { object: { ...gateway.get(intentId) } },
        });
        res.redirect(303, ok ? "/merci" : "/echec");
      });
    }
  }

  return { mock: mode === "mock", publishableKey, webhook, routes };
}

// Reads the buyer's contact and billing details from the form body. Trims, strips control
// characters and caps the length of every field. Never reads an amount from the client.
function readBuyer(body = {}) {
  const clean = (v, max) =>
    String(v ?? "")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .trim()
      .slice(0, max);
  const email = clean(body.email, 254);
  return {
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "",
    firstName: clean(body.firstName, 100),
    lastName: clean(body.lastName, 100),
    company: clean(body.company, 150),
    country: clean(body.country, 60),
    address: clean(body.address, 200),
    address2: clean(body.address2, 200),
    city: clean(body.city, 100),
    postalCode: clean(body.postalCode, 20),
    phone: clean(body.phone, 30),
  };
}

function recordOrder(file, orderId, buyer) {
  fs.appendFileSync(file, JSON.stringify({ time: new Date().toISOString(), orderId, ...buyer }) + "\n");
}

// "paid" only if Stripe says succeeded and the amount (cardAmount), currency and order match config.
function checkPayment(intent, invoice, currency = invoice.currency.toLowerCase()) {
  if (intent.status !== "succeeded") return "not_paid";
  const ok =
    intent.amount === invoice.amountMinor &&
    intent.currency === currency &&
    intent.metadata &&
    typeof intent.metadata.orderId === "string" &&
    intent.metadata.orderId.startsWith(`${invoice.invoiceNumber}-`);
  return ok ? "paid" : "rejected";
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const server = createApp().listen(port, () => console.log(`Listening on port ${port}`));
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
}

module.exports = { createApp, checkPayment, readBuyer };
